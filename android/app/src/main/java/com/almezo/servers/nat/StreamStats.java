package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;

/**
 * أرقام جودة البث الحقيقية (دالة playerStats ← مركز العملاء «جودة البث»).
 *
 * ملخص لكل مشاهدة (قناة أو فيلم أو حلقة): قداش اتفرج، كم مرة قطّع وقداش وقف، وقت الفتح، فشل التشغيل،
 * وكم ثانية كان البث يوصل أبطأ من القناة (يفرّق بين «النت/السيرفر ما يلحقش» و«الجهاز نفسه»).
 * ولو صارت مشكلة: صيغة الفيديو والصوت وسببها (الجهاز، الملف، السيرفر، النت) وموديل الجهاز.
 * بلا يوزرنيم ولا رابط ولا أي بيانات شخصية.
 *
 * التقليب السريع (أقل من 20 ثانية) ما ينحسبش إلا لو فشل التشغيل. الملخصات تتجمع في ذاكرة الجهاز
 * وتنبعت دفعة وحدة (لما يتسكّر المشغل أو تتجمع 8)، فما فيش طلب مع كل قناة.
 * كل الدوال من الخيط الرئيسي (المشغل)، والإرسال في خيط خلفي.
 */
public final class StreamStats {

    private static final String URL = "https://us-central1-almez0-servers.cloudfunctions.net/playerStats";
    private static final String PREFS = "almezo_stream_stats";
    private static final int FLUSH_AT = 8;
    private static final int KEEP_MAX = 40;
    private static final int MIN_PLAY_SEC = 20;
    /** بلا أول صورة بعد كذا = فشل تشغيل (لو المشترك ما خرجش قبلها) */
    private static final long STUCK_MS = 15_000L;

    private static final class Session {
        String kind, title;
        long startedAt, firstFrameAt;
        int playSec, stalls, lowArr, arrSec, weakSec, reconn;
        long stallMs;
        boolean ts, failed, busy, weakAny;
        String vc = "", ac = "", why = "", isp = "";
        int code;
        boolean noPic, noSound;
    }

    private static Session cur;
    private static volatile boolean sending;

    private StreamStats() { }

    private static Session ensure(String kind, String title) {
        String k = kind == null ? "" : kind, t = title == null ? "" : title;
        if (cur != null && cur.kind.equals(k) && cur.title.equals(t)) return cur;
        return null;
    }

    /** المحتوى المعروض الآن: لو تغيّر، نسكّروا ملخص اللي قبله ونبداو جديد. */
    public static void content(Context c, String kind, String title) {
        if (ensure(kind, title) != null) return;
        end(c, false);
        Session s = new Session();
        s.kind = kind == null ? "" : kind;
        s.title = title == null ? "" : title;
        s.startedAt = SystemClock.elapsedRealtime();
        cur = s;
    }

    /** كل ثانية من المشغل. */
    public static void tick(boolean playingReady, boolean weak, boolean ts, float arrivalRatio) {
        Session s = cur;
        if (s == null) return;
        if (playingReady) s.playSec++;
        if (weak) { s.weakSec++; s.weakAny = true; }
        if (ts && playingReady) s.ts = true;
        if (playingReady && arrivalRatio >= 0) {
            s.arrSec++;
            if (arrivalRatio < 0.9f) s.lowArr++;
        }
    }

    public static void firstFrame() {
        Session s = cur;
        if (s != null && s.firstFrameAt == 0) s.firstFrameAt = SystemClock.elapsedRealtime();
    }

    /** تقطيعة حقيقية انتهت (من ConnectionHealth). */
    public static void stall(long ms) {
        Session s = cur;
        if (s == null || ms <= 0) return;
        s.stalls++;
        s.stallMs += ms;
    }

    public static void reconnect() {
        if (cur != null) cur.reconn++;
    }

    /** صيغة الفيديو والصوت في الملف المفتوح (من CodecInfo). */
    public static void format(String video, String audio) {
        Session s = cur;
        if (s == null) return;
        if (video != null && !video.isEmpty()) s.vc = video;
        if (audio != null && !audio.isEmpty()) s.ac = audio;
    }

    /**
     * التشغيل فشل نهائياً (رسالة الخطأ طلعت للمشترك).
     * why: device (الجهاز ما يفكّش الصيغة)، file (الملف خربان)، missing (مش موجود)، busy (اللوحة رفضت)،
     * server، net. ثم يدقّقه الفحص في reason.
     */
    public static void failed(String why) {
        Session s = cur;
        if (s == null) return;
        if (s.firstFrameAt == 0) s.failed = true;
        if ("busy".equals(why)) s.busy = true;
        if (s.why.isEmpty()) s.why = why == null ? "" : why;
    }

    /**
     * السبب بعد الفحص (PlayDoctor) بدل التخمين الأول. الحظر وتعذر الوصول معهما اسم شركة الإنترنت، فيعرف المدير
     * أي شبكة يحجبها أي سيرفر ويطلب من صاحبه فتحها.
     */
    public static void reason(String why, int code, String isp) {
        Session s = cur;
        if (s == null || why == null || why.isEmpty() || s.why.isEmpty()) return;
        s.why = why;
        s.code = code;
        s.isp = isp == null ? "" : isp;
    }

    /** الملف واصل والوقت يمشي (أو التحميل ما يوقفش) بلا ولا صورة (الجهاز ما يفكّش الفيديو): فشل حتى لو الصوت شغال. */
    public static void noPicture() {
        Session s = cur;
        if (s == null) return;
        s.noPic = true;
        if (s.why.isEmpty()) s.why = "device";
    }

    /** الصورة طلعت بعد ما شكّينا في الجهاز: كان تأخير بس، فنسحبوا التشخيص. */
    public static void pictureArrived() {
        Session s = cur;
        if (s == null || !s.noPic) return;
        s.noPic = false;
        if ("device".equals(s.why)) s.why = "";
    }

    /** الصورة تمشي لكن ما فيش مفكك للصوت. */
    public static void noSound() {
        if (cur != null) cur.noSound = true;
    }

    /** المشغل يتسكّر (أو تبدّل المحتوى): ملخص المشاهدة الحالية للطابور، ونبعتوا لو لزم. */
    public static void end(Context c, boolean flushNow) {
        Session s = cur;
        cur = null;
        if (c == null) return;
        Context app = c.getApplicationContext();
        if (s != null) {
            long now = SystemClock.elapsedRealtime();
            boolean stuck = s.firstFrameAt == 0 && now - s.startedAt >= STUCK_MS;
            boolean failed = s.noPic || ((s.failed || stuck) && s.playSec < MIN_PLAY_SEC);
            // بلا صوت: العميل يطلع بعد ثواني، والسبب لازم يوصل (السيرفر ما يحسبهاش مشاهدة لو أقل من 20 ثانية)
            boolean soundProblem = s.noSound && s.playSec >= 2;
            if ((s.playSec >= MIN_PLAY_SEC || failed || soundProblem) && !s.kind.isEmpty()) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("kind", s.kind);
                    o.put("title", s.title.length() > 80 ? s.title.substring(0, 80) : s.title);
                    o.put("mode", s.weakAny && s.weakSec * 2 >= Math.max(1, s.playSec) ? "weak" : "normal");
                    o.put("play", s.playSec);
                    o.put("stalls", s.stalls);
                    o.put("stallMs", s.stallMs);
                    o.put("startMs", s.firstFrameAt > 0 ? s.firstFrameAt - s.startedAt : 0);
                    o.put("failed", failed);
                    o.put("busy", s.busy);
                    o.put("lowArr", s.lowArr);
                    o.put("arrSec", s.arrSec);
                    o.put("reconn", s.reconn);
                    o.put("weakSec", s.weakSec);
                    o.put("ts", s.ts);
                    if (failed && s.why.isEmpty()) s.why = "stuck";
                    if (!s.vc.isEmpty()) o.put("vc", s.vc);
                    if (!s.ac.isEmpty()) o.put("ac", s.ac);
                    if (!s.why.isEmpty()) o.put("why", s.why);
                    if (s.code > 0) o.put("code", s.code);
                    if (!s.isp.isEmpty()) o.put("isp", s.isp);
                    if (s.noPic) o.put("noPic", true);
                    if (s.noSound) o.put("noSound", true);
                    // السيرفر وقت المشاهدة (لو المشترك بدّل الحساب قبل الإرسال ما تنحسبش على السيرفر الجديد)
                    Models.Account acc = null;
                    try { acc = new Store(app).active(); } catch (Throwable ignored) { }
                    o.put("_srv", acc != null && acc.serverCode != null ? acc.serverCode : "");
                    queue(app, o);
                } catch (Throwable ignored) { }
            }
        }
        if (flushNow || pendingCount(app) >= FLUSH_AT) flush(app);
    }

    // ------------------------------------------------------------------ الطابور والإرسال

    private static synchronized JSONArray read(Context app) {
        try {
            return new JSONArray(app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("q", "[]"));
        } catch (Throwable t) {
            return new JSONArray();
        }
    }

    private static synchronized void write(Context app, JSONArray a) {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("q", a.toString()).apply();
    }

    private static synchronized void queue(Context app, JSONObject o) {
        JSONArray a = read(app);
        a.put(o);
        // بلا نت لمدة طويلة: نخلّوا الأحدث بس
        JSONArray keep = new JSONArray();
        for (int i = Math.max(0, a.length() - KEEP_MAX); i < a.length(); i++) keep.put(a.opt(i));
        write(app, keep);
    }

    private static int pendingCount(Context app) {
        return read(app).length();
    }

    /** نسخة التطوير وحدها توجَّه لسيرفر اختبار محلي (DebugServers في مجلد debug فقط). */
    private static String statsUrl() {
        try {
            Object u = Class.forName("com.almezo.servers.nat.DebugServers").getMethod("statsUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return URL;
    }

    public static void flush(Context c) {
        if (c == null || sending) return;
        final Context app = c.getApplicationContext();
        final JSONArray all = read(app);
        if (all.length() == 0) return;
        sending = true;
        new Thread(() -> {
            boolean more = false;
            try {
                // دفعة وحدة لكل سيرفر (السيرفر يحفظ عدّادات يومية لكل سيرفر)
                JSONObject first = all.optJSONObject(0);
                final String code = first != null ? first.optString("_srv", "") : "";
                JSONArray batch = new JSONArray();
                final java.util.ArrayList<String> sent = new java.util.ArrayList<>();
                for (int i = 0; i < all.length() && batch.length() < 20; i++) {
                    JSONObject o = all.optJSONObject(i);
                    if (o == null || !code.equals(o.optString("_srv", ""))) continue;
                    batch.put(o);
                    sent.add(o.toString());
                }

                JSONObject data = new JSONObject();
                Servers.Server srv = Servers.find(code);
                data.put("serverCode", code);
                data.put("server", srv != null ? srv.name : "");
                data.put("device", BaseActivity.isTvDevice(app) ? "tv" : "phone");
                data.put("net", netType(app));
                data.put("model", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL);
                data.put("os", android.os.Build.VERSION.RELEASE);
                String ver = "";
                try { ver = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName; } catch (Throwable ignored) { }
                data.put("appVersion", ver == null ? "" : ver);
                data.put("sessions", batch);
                JSONObject body = new JSONObject();
                body.put("data", data);

                HttpURLConnection h = (HttpURLConnection) URI.create(statsUrl()).toURL().openConnection();
                int status;
                try {
                    h.setConnectTimeout(8000);
                    h.setReadTimeout(10000);
                    h.setRequestMethod("POST");
                    h.setDoOutput(true);
                    h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    try (OutputStream os = h.getOutputStream()) {
                        os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                    }
                    status = h.getResponseCode();
                } finally {
                    h.disconnect();
                }
                // وصل (أو رُفض نهائياً 4xx): نشيلوا اللي انبعت. عطل مؤقت/بلا نت: يبقى للمرة الجاية
                if (status < 500) {
                    synchronized (StreamStats.class) {
                        JSONArray now = read(app);
                        JSONArray rest = new JSONArray();
                        for (int i = 0; i < now.length(); i++) {
                            Object o = now.opt(i);
                            if (o != null && sent.remove(o.toString())) continue;
                            rest.put(o);
                        }
                        write(app, rest);
                        more = rest.length() > 0;
                    }
                }
            } catch (Throwable ignored) {
                // بلا نت: تبقى في الطابور
            } finally {
                sending = false;
            }
            if (more) flush(app); // سيرفر ثاني في الطابور
        }, "almezo-stream-stats").start();
    }

    @SuppressWarnings("deprecation")
    private static String netType(Context app) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return "other";
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
                if (nc == null) return "other";
                if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) return "eth";
                if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
                if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)) return "cell";
                return "other";
            }
            android.net.NetworkInfo ni = cm.getActiveNetworkInfo();
            if (ni == null) return "other";
            switch (ni.getType()) {
                case android.net.ConnectivityManager.TYPE_ETHERNET: return "eth";
                case android.net.ConnectivityManager.TYPE_WIFI: return "wifi";
                case android.net.ConnectivityManager.TYPE_MOBILE: return "cell";
                default: return "other";
            }
        } catch (Throwable t) {
            return "other";
        }
    }
}
