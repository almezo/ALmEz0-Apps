package com.almezo.servers.nat;

import android.content.Context;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * التقييم العالمي وسنة الإصدار والقصة العربية من TMDB عبر دالة السيرفر contentMeta
 * (ذاكرة مشتركة لكل العملاء في Firestore، والمفتاح عند السيرفر فقط). نفس mzContentMeta في splayer.js.
 * طلبات قليلة: صفحة العمل حين ينقصها تقييم أو قصة عربية، وأول 20 بطاقة ناقصة في القسم المفتوح
 * (مرة واحدة لكل عمل في الجلسة). خيط خاص بها حتى لا تؤخر طلبات السيرفر (Xtream.IO).
 */
public final class ContentMeta {
    private static final String URL = "https://us-central1-almez0-servers.cloudfunctions.net/contentMeta";
    private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();
    private static final Set<String> ASKED = new HashSet<>();
    /** بعد فشل الطلب (نت مقطوع أو خدمة متوقفة): لا محاولة جديدة قبل دقيقة. */
    private static volatile long failedAt;
    /** علامة على صندوق القصة: القصة جاءت من TMDB فلا تكتب الترجمة الآلية فوقها. */
    static final String PLOT_TAG = "mz_meta_plot";

    public static final class Meta {
        public float r;
        public int y;
        public String p = "";
        /** نوع العمل بالإنجليزية («Action, Drama») وبلده («United States») لشريط «الرائجة». */
        public String g = "", c = "";
    }

    public interface Done {
        void on(Map<String, Meta> out);
    }

    private ContentMeta() { }

    private static String url() {
        try {
            Object u = Class.forName("com.almezo.servers.nat.DebugServers").getMethod("metaUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return URL;
    }

    /** items: كل عنصر {id, t:"movie"|"tv", tid, n, y}. يُستدعى done في خيط الخلفية (null عند الفشل). */
    private static void request(JSONArray items, Done done) {
        EXEC.execute(() -> {
            Map<String, Meta> out = call(items);
            try {
                done.on(out);
            } catch (Throwable ignored) { }
        });
    }

    /** نفس الطلب لكن في الخيط الحالي (خيط خلفي فقط): لشريط «الرائجة» في Related. null عند الفشل. */
    static Map<String, Meta> fetchSync(JSONArray items) {
        return items == null || items.length() == 0 ? null : call(items);
    }

    static JSONObject itemJson(String id, boolean series, String tid, String name, int year) {
        try {
            return item(id, series, tid, name, year);
        } catch (Exception e) {
            return null;
        }
    }

    private static Map<String, Meta> call(JSONArray items) {
            Map<String, Meta> out = null;
            try {
                JSONObject body = new JSONObject().put("data", new JSONObject().put("items", items));
                HttpURLConnection h = (HttpURLConnection) URI.create(url()).toURL().openConnection();
                try {
                    h.setConnectTimeout(8000);
                    h.setReadTimeout(30000);
                    h.setRequestMethod("POST");
                    h.setDoOutput(true);
                    h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    try (OutputStream os = h.getOutputStream()) {
                        os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                    }
                    if (h.getResponseCode() == 200) {
                        JSONObject res = new JSONObject(read(h.getInputStream()));
                        JSONObject result = res.optJSONObject("result");
                        JSONArray arr = result != null ? result.optJSONArray("items") : null;
                        out = new HashMap<>();
                        if (arr != null) {
                            for (int i = 0; i < arr.length(); i++) {
                                JSONObject x = arr.optJSONObject(i);
                                if (x == null || x.optString("id").isEmpty()) continue;
                                Meta m = new Meta();
                                double r = x.optDouble("r", 0);
                                m.r = r > 0 && r <= 10 ? (float) r : 0f;
                                m.y = x.optInt("y", 0);
                                m.p = x.optString("p", "").trim();
                                m.g = x.optString("g", "").trim();
                                m.c = x.optString("c", "").trim();
                                out.put(x.optString("id"), m);
                            }
                        }
                    }
                } finally {
                    h.disconnect();
                }
            } catch (Throwable ignored) {
                out = null;
            }
            return out;
    }

    private static String read(InputStream in) throws Exception {
        try (InputStream is = in; ByteArrayOutputStream bo = new ByteArrayOutputStream()) {
            byte[] b = new byte[8192];
            int n;
            while ((n = is.read(b)) > 0) {
                bo.write(b, 0, n);
                if (bo.size() > 512 * 1024) break;
            }
            return bo.toString("UTF-8");
        }
    }

    private static JSONObject item(String id, boolean series, String tid, String name, int year) throws Exception {
        JSONObject o = new JSONObject().put("id", id).put("t", series ? "tv" : "movie").put("n", name == null ? "" : name);
        if (tid != null && !tid.trim().isEmpty() && !"null".equalsIgnoreCase(tid.trim())) o.put("tid", tid.trim());
        if (year > 0) o.put("y", year);
        return o;
    }

    static String fmt(float r) {
        return r == (int) r ? String.valueOf((int) r) : String.format(Locale.US, "%.1f", r);
    }

    /**
     * صفحة الفيلم/المسلسل: ما ينقص (التقييم، أو القصة بالعربية) يُكمل من TMDB ويُذكر المصدر.
     * القصة العربية من TMDB تُقدَّم على الترجمة الآلية (PLOT_TAG).
     */
    public static void enrichDetails(BaseActivity a, String acc, String type, String id, String name, String tid, int year,
                                     String rating, String rawPlot, TextView ratingView, TextView plotView) {
        if (a == null || id == null || id.isEmpty()) return;
        final boolean needRating = MovieDetailsActivity.ratingNumber(rating) <= 0;
        final String plot = rawPlot == null ? "" : rawPlot.trim();
        final boolean needPlot = plot.isEmpty() || "null".equalsIgnoreCase(plot) || Translate.needsArabic(plot);
        if (!needRating && !needPlot) return;
        final boolean series = Models.SERIES.equals(type);
        JSONArray items = new JSONArray();
        try {
            items.put(item(id, series, tid, name, year > 0 ? year : MetaCache.nameYear(name)));
        } catch (Exception e) {
            return;
        }
        final Context app = a.getApplicationContext();
        request(items, out -> {
            final Meta m = out != null ? out.get(id) : null;
            if (m == null) return;
            MetaCache.save(app, acc, type, id, m.r, m.y);
            a.ui.post(() -> {
                if (a.isFinishing()) return;
                String src = Lang.t(a, "المصدر: TMDB");
                boolean plotDone = false;
                if (needPlot && !m.p.isEmpty() && plotView != null) {
                    plotView.setTag(PLOT_TAG);
                    plotView.setText(m.p + "\n\n" + src);
                    plotDone = true;
                }
                if (needRating && m.r > 0 && ratingView != null) {
                    ratingView.setText("★  التقييم: " + fmt(m.r) + (plotDone ? "" : "  ·  TMDB"));
                    ratingView.setVisibility(android.view.View.VISIBLE);
                }
            });
        });
    }

    /**
     * البطاقات: أول 20 عملاً بلا تقييم أو بلا سنة في القائمة المعروضة (مرة لكل عمل في الجلسة).
     * done (في خيط الواجهة) حين وصل جديد، لإعادة رسم البطاقات.
     */
    public static void enrichCards(BaseActivity a, String acc, String type, List<Models.Item> list, Runnable done) {
        if (a == null || list == null || Models.LIVE.equals(type)) return;
        if (failedAt != 0 && android.os.SystemClock.elapsedRealtime() - failedAt < 60_000L) return;
        final boolean series = Models.SERIES.equals(type);
        final List<Models.Item> want = new ArrayList<>();
        final List<String> asked = new ArrayList<>();
        JSONArray items = new JSONArray();
        synchronized (ASKED) {
            for (Models.Item it : list) {
                if (want.size() >= 20) break;
                if (it == null || it.id == null || it.id.isEmpty()) continue;
                if (it.rating > 0 && it.year > 0) continue;
                String k = (acc == null ? "" : acc) + "|" + type + "|" + it.id;
                if (!ASKED.add(k)) continue;
                asked.add(k);
                try {
                    items.put(item(it.id, series, null, it.name, it.year));
                    want.add(it);
                } catch (Exception ignored) { }
            }
        }
        if (want.isEmpty()) return;
        final Context app = a.getApplicationContext();
        request(items, out -> {
            if (out == null) {
                // لم يصل رد: هذه الأعمال لم تُسأل فعلاً، فتُطلب من جديد في الفتح التالي (كانت تبقى بلا تقييم طول الجلسة)
                failedAt = android.os.SystemClock.elapsedRealtime();
                synchronized (ASKED) { ASKED.removeAll(asked); }
                return;
            }
            boolean any = false;
            for (Meta m : out.values()) if (m.r > 0 || m.y > 0) { any = true; break; }
            if (!any) return;
            MetaCache.saveAll(app, acc, type, out);
            a.ui.post(() -> {
                if (a.isFinishing()) return;
                MetaCache.fill(app, acc, type, want);
                if (done != null) done.run();
            });
        });
    }
}
