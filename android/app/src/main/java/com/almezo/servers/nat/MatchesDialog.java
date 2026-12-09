package com.almezo.servers.nat;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.almezo.servers.PlayerActivity;
import com.almezo.servers.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * جدول المباريات (زر ⚽ بجانب مساعد الميزو والإشعارات).
 * البيانات: وثيقة عامة واحدة sports/schedule يكتبها السيرفر من ESPN (functions/sports.js).
 * "شاهد الآن" يشغّل القناة الناقلة من اشتراك العميل نفسه إن وُجدت بيقين (نفس العلامة والرقم)،
 * وإلا يفتح البث المباشر مع البحث باسم القناة — لا نشغّل قناة خاطئة أبداً.
 * "ذكّرني" إشعار قبل المباراة بـ15 دقيقة (MatchReminder).
 */
public final class MatchesDialog {

    private static final String DOC_URL =
            "https://firestore.googleapis.com/v1/projects/almez0-servers/databases/(default)/documents/sports/schedule";
    private static final long LIBYA_OFFSET = 2L * 3600 * 1000;
    private static final long CACHE_MS = 4L * 60 * 1000;

    private static volatile JSONObject cache;
    private static volatile long cacheAt;

    public interface Stats { void on(int important, boolean live); }

    private MatchesDialog() { }

    // ------------------------------------------------------------------ البيانات

    /** يُستدعى من خيط خلفي فقط. */
    static synchronized JSONObject load(boolean force) throws Exception {
        if (!force && cache != null && System.currentTimeMillis() - cacheAt < CACHE_MS) return cache;
        HttpURLConnection c = (HttpURLConnection) URI.create(docUrl()).toURL().openConnection();
        try {
            c.setConnectTimeout(12000);
            c.setReadTimeout(15000);
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
            }
            JSONObject doc = new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8));
            String raw = doc.getJSONObject("fields").getJSONObject("json").getString("stringValue");
            JSONObject s = new JSONObject(raw);
            cache = s;
            cacheAt = System.currentTimeMillis();
            return s;
        } finally {
            c.disconnect();
        }
    }

    /** نسخة التطوير وحدها توجَّه لسيرفر اختبار محلي (DebugServers في مجلد debug فقط). */
    private static String docUrl() {
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            Object u = dbg.getMethod("sportsScheduleUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return DOC_URL;
    }

    static String libyaDay(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms + LIBYA_OFFSET));
    }

    static String hhmm(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("HH:mm", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms + LIBYA_OFFSET));
    }

    private static List<JSONObject> day(JSONObject s, String key) {
        List<JSONObject> out = new ArrayList<>();
        if (s == null) return out;
        JSONObject days = s.optJSONObject("days");
        JSONArray arr = days == null ? null : days.optJSONArray(key);
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject m = arr.optJSONObject(i);
            if (m != null) out.add(m);
        }
        return out;
    }

    /** شارة الزر: عدد مباريات اليوم المهمة التي لم تنتهِ، وهل إحداها مباشرة الآن. */
    public static void stats(Activity a, Stats cb) {
        final Handler ui = new Handler(Looper.getMainLooper());
        Xtream.IO.execute(() -> {
            int n = 0;
            boolean live = false;
            try {
                JSONObject s = load(false);
                for (JSONObject m : day(s, libyaDay(System.currentTimeMillis()))) {
                    if (m.optInt("imp") < 7 || "post".equals(m.optString("st"))) continue;
                    n++;
                    if ("in".equals(m.optString("st"))) live = true;
                }
            } catch (Throwable ignored) { }
            final int fn = n;
            final boolean fl = live;
            ui.post(() -> { if (!a.isFinishing()) cb.on(fn, fl); });
        });
    }

    // ------------------------------------------------------------------ الواجهة

    private static final class State {
        String day;
        boolean onlyStar = true;
        JSONObject data;
    }

    public static void show(Activity a) {
        if (a == null || a.isFinishing()) return;
        final boolean en = Lang.isEnglish(a);
        final Dialog d = new NatDialog(a);
        d.setContentView(R.layout.nat_dialog_matches);
        if (d.getWindow() != null) {
            d.getWindow().setLayout(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        View root = d.findViewById(R.id.mzm_root);
        root.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        ((TextView) d.findViewById(R.id.mzm_title)).setText(en ? "Match schedule" : "جدول المباريات");
        ((TextView) d.findViewById(R.id.mzm_subtitle)).setText(en ? "Libya time (UTC+2)" : "بتوقيت ليبيا");
        View close = d.findViewById(R.id.mzm_btn_close);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(close, 1.1f);
        close.setOnClickListener(v -> d.dismiss());

        final State st = new State();
        final String today = libyaDay(System.currentTimeMillis());
        st.day = today;
        final LinearLayout tabs = d.findViewById(R.id.mzm_tabs);
        final List<TextView> dayTabs = new ArrayList<>();
        final TextView[] starBtn = new TextView[1];
        final Runnable[] render = new Runnable[1];

        String[][] defs = {
                {addDays(today, -1), en ? "Yesterday" : "أمس"},
                {today, en ? "Today" : "اليوم"},
                {addDays(today, 1), en ? "Tomorrow" : "غداً"}
        };
        for (String[] def : defs) {
            TextView t = pill(a, def[1]);
            t.setTag(def[0]);
            t.setOnClickListener(v -> { st.day = (String) v.getTag(); render[0].run(); });
            tabs.addView(t);
            dayTabs.add(t);
        }
        View spacer = new View(a);
        tabs.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));
        TextView star = pill(a, "");
        star.setOnClickListener(v -> { st.onlyStar = !st.onlyStar; render[0].run(); });
        tabs.addView(star);
        starBtn[0] = star;

        final View progress = d.findViewById(R.id.mzm_progress);
        final TextView empty = d.findViewById(R.id.mzm_empty);
        final View scroll = d.findViewById(R.id.mzm_scroll);
        final LinearLayout list = d.findViewById(R.id.mzm_list);

        render[0] = () -> {
            for (TextView t : dayTabs) stylePill(a, t, t.getTag().equals(st.day), false);
            starBtn[0].setText(st.onlyStar ? (en ? "⭐ Top matches" : "⭐ المهمة فقط") : (en ? "📋 All matches" : "📋 كل المباريات"));
            stylePill(a, starBtn[0], st.onlyStar, true);
            if (st.data == null) return;
            list.removeAllViews();
            List<JSONObject> all = day(st.data, st.day);
            List<JSONObject> shown = new ArrayList<>();
            for (JSONObject m : all) if (!st.onlyStar || m.optInt("imp") >= 7) shown.add(m);
            // المباشر أولاً ثم بالترتيب الزمني
            Collections.sort(shown, (x, y) -> {
                int lx = "in".equals(x.optString("st")) ? 0 : 1, ly = "in".equals(y.optString("st")) ? 0 : 1;
                if (lx != ly) return lx - ly;
                return Long.compare(x.optLong("ko"), y.optLong("ko"));
            });
            progress.setVisibility(View.GONE);
            if (shown.isEmpty()) {
                scroll.setVisibility(View.GONE);
                empty.setVisibility(View.VISIBLE);
                empty.setText(!all.isEmpty() && st.onlyStar
                        ? (en ? "No top matches — switch to all matches" : "لا توجد مباريات قوية في هذا اليوم — اضغط \"المهمة فقط\" لعرض الكل")
                        : (en ? "No matches on this day" : "لا توجد مباريات في هذا اليوم"));
                return;
            }
            empty.setVisibility(View.GONE);
            scroll.setVisibility(View.VISIBLE);
            String lastLg = null;
            JSONObject leagues = st.data.optJSONObject("leagues");
            for (JSONObject m : shown) {
                boolean live = "in".equals(m.optString("st"));
                String key = live ? "__live" : m.optString("lg") + "|" + m.optString("lgAr");
                if (!key.equals(lastLg)) {
                    lastLg = key;
                    String logo = "";
                    if (!live && leagues != null && leagues.optJSONObject(m.optString("lg")) != null) {
                        logo = leagues.optJSONObject(m.optString("lg")).optString("logo");
                    }
                    String name = live ? (en ? "🔴 Live now" : "🔴 مباشر الآن")
                            : (en && !"ai".equals(m.optString("lg")) ? m.optString("lg").toUpperCase(Locale.US) : m.optString("lgAr"));
                    list.addView(leagueHeader(a, name, logo, live));
                }
                list.addView(card(a, d, m, en, render[0]));
            }
        };

        d.show();
        dayTabs.get(1).requestFocus();
        render[0].run();

        final Handler ui = new Handler(Looper.getMainLooper());
        Xtream.IO.execute(() -> {
            JSONObject s = null;
            try { s = load(false); } catch (Throwable ignored) { }
            final JSONObject fs = s;
            ui.post(() -> {
                if (!d.isShowing()) return;
                if (fs == null) {
                    progress.setVisibility(View.GONE);
                    empty.setVisibility(View.VISIBLE);
                    empty.setText(en ? "Could not load the schedule, check your connection" : "تعذر تحميل الجدول، تحقق من الاتصال");
                    return;
                }
                st.data = fs;
                // اليوم بلا مباريات قوية: نعرض الكل بدل شاشة فارغة
                boolean anyStar = false;
                for (JSONObject m : day(fs, st.day)) if (m.optInt("imp") >= 7) { anyStar = true; break; }
                if (!anyStar) st.onlyStar = false;
                render[0].run();
            });
        });
    }

    private static String addDays(String day, int n) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            return f.format(new Date(f.parse(day).getTime() + n * 86400000L));
        } catch (Exception e) {
            return day;
        }
    }

    private static int dp(Activity a, float v) {
        return Math.round(v * a.getResources().getDisplayMetrics().density);
    }

    private static TextView pill(Activity a, String text) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(15);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(a, 18), dp(a, 8), dp(a, 18), dp(a, 8));
        t.setFocusable(true);
        t.setClickable(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMarginEnd(dp(a, 8));
        t.setLayoutParams(lp);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(t, 1.08f);
        return t;
    }

    private static void stylePill(Activity a, TextView t, boolean active, boolean gold) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(a, 999));
        if (gold) {
            bg.setColor(active ? 0x29F59E0B : 0x0FFFFFFF);
            bg.setStroke(dp(a, 1.5f), 0x73F59E0B);
            t.setTextColor(0xFFFDE68A);
        } else {
            bg.setColor(active ? 0xFF16A34A : 0x0FFFFFFF);
            bg.setStroke(dp(a, 1.5f), active ? 0xFF22C55E : 0x1FFFFFFF);
            t.setTextColor(active ? 0xFFFFFFFF : 0xFFCBD5E1);
        }
        t.setBackground(withFocus(a, bg));
    }

    /** إطار أبيض عند تركيز الريموت (نفس بقية شاشات المشغل). */
    private static android.graphics.drawable.Drawable withFocus(Activity a, GradientDrawable normal) {
        GradientDrawable focused;
        try {
            focused = (GradientDrawable) normal.getConstantState().newDrawable().mutate();
        } catch (Throwable t) {
            return normal;
        }
        focused.setStroke(dp(a, 3), 0xFFFFFFFF);
        android.graphics.drawable.StateListDrawable s = new android.graphics.drawable.StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused}, focused);
        s.addState(new int[]{}, normal);
        return s;
    }

    private static View leagueHeader(Activity a, String name, String logo, boolean live) {
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(a, 4), dp(a, 12), dp(a, 4), dp(a, 8));
        if (!logo.isEmpty()) {
            ImageView iv = new ImageView(a);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(a, 22), dp(a, 22));
            lp.setMarginEnd(dp(a, 8));
            row.addView(iv, lp);
            try { com.bumptech.glide.Glide.with(a).load(logo).into(iv); } catch (Throwable ignored) { }
        }
        TextView t = new TextView(a);
        t.setText(name);
        t.setTextSize(15);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setTextColor(live ? 0xFFFCA5A5 : 0xFFA7F3D0);
        row.addView(t);
        return row;
    }

    private static View team(Activity a, JSONObject t, boolean en) {
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        ImageView iv = new ImageView(a);
        String logo = t.optString("logo");
        if (logo.isEmpty()) {
            iv.setImageResource(R.drawable.fa_futbol);
            iv.setColorFilter(0xFF475569);
            iv.setPadding(dp(a, 8), dp(a, 8), dp(a, 8), dp(a, 8));
        } else {
            try { com.bumptech.glide.Glide.with(a).load(logo).into(iv); } catch (Throwable ignored) { }
        }
        box.addView(iv, new LinearLayout.LayoutParams(dp(a, 46), dp(a, 46)));
        TextView n = new TextView(a);
        String ar = t.optString("ar"), name = t.optString("n");
        n.setText(en ? (name.isEmpty() ? ar : name) : (ar.isEmpty() ? name : ar));
        n.setTextColor(0xFFFFFFFF);
        n.setTextSize(15);
        n.setTypeface(n.getTypeface(), Typeface.BOLD);
        n.setGravity(Gravity.CENTER);
        n.setMaxLines(2);
        n.setPadding(0, dp(a, 6), 0, 0);
        box.addView(n);
        return box;
    }

    private static View card(Activity a, Dialog d, JSONObject m, boolean en, Runnable rerender) {
        long now = System.currentTimeMillis();
        long ko = m.optLong("ko");
        String stt = m.optString("st");
        String stn = m.optString("stn");
        String ch = m.optString("ch");
        int imp = m.optInt("imp");
        boolean live = "in".equals(stt);

        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(a, 14), dp(a, 12), dp(a, 14), dp(a, 12));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(a, 16));
        if (live) { bg.setColor(0x14EF4444); bg.setStroke(dp(a, 1.5f), 0x99EF4444); }
        else if (imp >= 9) { bg.setColor(0x12F59E0B); bg.setStroke(dp(a, 1.5f), 0x73F59E0B); }
        else { bg.setColor(0x0BFFFFFF); bg.setStroke(dp(a, 1.5f), 0x17FFFFFF); }
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.bottomMargin = dp(a, 10);
        box.setLayoutParams(blp);

        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        JSONObject h = m.optJSONObject("h"), aw = m.optJSONObject("a");
        if (h == null) h = new JSONObject();
        if (aw == null) aw = new JSONObject();
        row.addView(team(a, h, en), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout mid = new LinearLayout(a);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setGravity(Gravity.CENTER);
        TextView big = new TextView(a);
        big.setTextColor(0xFFFFFFFF);
        big.setTypeface(big.getTypeface(), Typeface.BOLD);
        big.setGravity(Gravity.CENTER);
        big.setTextDirection(View.TEXT_DIRECTION_LTR);
        TextView sub = new TextView(a);
        sub.setTextSize(13);
        sub.setGravity(Gravity.CENTER);
        sub.setTypeface(sub.getTypeface(), Typeface.BOLD);
        sub.setTextColor(0xFF94A3B8);
        String hs = h.optString("s", "0"), as = aw.optString("s", "0");
        if (hs.isEmpty()) hs = "0";
        if (as.isEmpty()) as = "0";
        // النتيجة مكتوبة من اليسار لليمين: في العربي صاحب الأرض على اليمين فنتيجته يميناً
        String score = en ? hs + " - " + as : as + " - " + hs;
        if (stn.contains("POSTPONED")) {
            big.setText(en ? "Postponed" : "مؤجلة"); big.setTextSize(20);
        } else if (stn.contains("CANCEL") || stn.contains("ABANDON")) {
            big.setText(en ? "Cancelled" : "ألغيت"); big.setTextSize(20);
        } else if (live) {
            big.setText(score); big.setTextSize(28);
            String clk = stn.contains("HALF") || "HT".equals(m.optString("det")) ? (en ? "HT" : "استراحة") : m.optString("clk");
            sub.setText((en ? "● LIVE " : "● مباشر ") + clk);
            sub.setTextColor(0xFFFCA5A5);
        } else if ("post".equals(stt)) {
            big.setText(score); big.setTextSize(28);
            sub.setText(en ? "FT" : "انتهت");
        } else {
            big.setText(hhmm(ko)); big.setTextSize(24);
            long left = ko - now;
            if (left > 0 && left < 12 * 3600 * 1000L) {
                long hh = left / 3600000, mm = (left % 3600000) / 60000;
                sub.setText(en ? "in " + (hh > 0 ? hh + "h " : "") + mm + "m" : "بعد " + (hh > 0 ? hh + "س " : "") + mm + "د");
            } else if (left <= 0) {
                sub.setText(en ? "Starting" : "تبدأ الآن");
            }
        }
        mid.addView(big);
        if (sub.getText().length() > 0) mid.addView(sub);
        row.addView(mid, new LinearLayout.LayoutParams(dp(a, 130), ViewGroup.LayoutParams.WRAP_CONTENT));
        row.addView(team(a, aw, en), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        box.addView(row);

        StringBuilder meta = new StringBuilder();
        String lg = m.optString("lgAr");
        if (!en && !lg.isEmpty()) meta.append("🏆 ").append(lg);
        if (!ch.isEmpty()) meta.append(meta.length() > 0 ? "     " : "").append("📺 ").append(ch);
        if (imp >= 9) meta.append(meta.length() > 0 ? "     " : "").append(en ? "🔥 Big match" : "🔥 قمة");
        if (meta.length() > 0) {
            TextView mt = new TextView(a);
            mt.setText(meta.toString());
            mt.setTextColor(0xFF94A3B8);
            mt.setTextSize(13);
            mt.setGravity(Gravity.CENTER);
            mt.setPadding(0, dp(a, 10), 0, 0);
            box.addView(mt);
        }

        boolean canWatch = !ch.isEmpty() && (live || ("pre".equals(stt) && ko - now < 60 * 60 * 1000L));
        boolean canRemind = "pre".equals(stt) && ko - now > MatchReminder.BEFORE_MS;
        if (canWatch || canRemind) {
            LinearLayout actions = new LinearLayout(a);
            actions.setOrientation(LinearLayout.HORIZONTAL);
            actions.setGravity(Gravity.CENTER);
            actions.setPadding(0, dp(a, 10), 0, 0);
            if (canWatch) {
                TextView w = actionBtn(a, en ? "▶  Watch now" : "▶  شاهد الآن", 0xFF16A34A, 0xFFFFFFFF, 0x00000000);
                w.setOnClickListener(v -> watch(a, d, ch));
                actions.addView(w);
            }
            if (canRemind) {
                final String id = m.optString("id");
                boolean on = MatchReminder.isSet(a, id);
                TextView r = actionBtn(a, on ? (en ? "🔔 Reminder set ✓" : "🔔 سيتم تذكيرك ✓") : (en ? "🔔 Remind me" : "🔔 ذكّرني"),
                        on ? 0x2EF59E0B : 0x14FFFFFF, on ? 0xFFFDE68A : 0xFFE2E8F0, on ? 0x80F59E0B : 0x29FFFFFF);
                final JSONObject fm = m;
                r.setOnClickListener(v -> {
                    boolean nowOn = MatchReminder.toggle(a, fm, en);
                    Ui.toast(a, nowOn ? (en ? "We'll remind you 15 minutes before kick-off ⏰" : "سنذكّرك قبل المباراة بـ15 دقيقة ⏰")
                            : (en ? "Reminder removed" : "أُلغي التذكير"));
                    ((TextView) v).setText(nowOn ? (en ? "🔔 Reminder set ✓" : "🔔 سيتم تذكيرك ✓") : (en ? "🔔 Remind me" : "🔔 ذكّرني"));
                    GradientDrawable nb = new GradientDrawable();
                    nb.setCornerRadius(dp(a, 12));
                    nb.setColor(nowOn ? 0x2EF59E0B : 0x14FFFFFF);
                    nb.setStroke(dp(a, 1.5f), nowOn ? 0x80F59E0B : 0x29FFFFFF);
                    v.setBackground(withFocus(a, nb));
                    ((TextView) v).setTextColor(nowOn ? 0xFFFDE68A : 0xFFE2E8F0);
                });
                actions.addView(r);
            }
            box.addView(actions);
        } else {
            // بلا أزرار: البطاقة نفسها قابلة للتركيز حتى يتنقل الريموت عبر القائمة كلها
            box.setFocusable(true);
            GradientDrawable fb = (GradientDrawable) bg.getConstantState().newDrawable().mutate();
            fb.setStroke(dp(a, 2), 0xFFFFFFFF);
            android.graphics.drawable.StateListDrawable s = new android.graphics.drawable.StateListDrawable();
            s.addState(new int[]{android.R.attr.state_focused}, fb);
            s.addState(new int[]{}, bg);
            box.setBackground(s);
            return box;
        }
        box.setBackground(bg);
        return box;
    }

    private static TextView actionBtn(Activity a, String text, int bgColor, int fg, int stroke) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(15);
        t.setTextColor(fg);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(a, 18), dp(a, 9), dp(a, 18), dp(a, 9));
        t.setFocusable(true);
        t.setClickable(true);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(a, 12));
        bg.setColor(bgColor);
        if (stroke != 0) bg.setStroke(dp(a, 1.5f), stroke);
        t.setBackground(withFocus(a, bg));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(a, 6), 0, dp(a, 6), 0);
        t.setLayoutParams(lp);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(t, 1.06f);
        return t;
    }

    // ------------------------------------------------------------------ شاهد الآن

    private static void watch(Activity a, Dialog d, String ch) {
        final boolean en = Lang.isEnglish(a);
        Models.Account acc = new Store(a).active();
        if (acc == null) return;
        Ui.toast(a, (en ? "Looking for " : "جاري البحث عن ") + ch + "...");
        final Xtream api = new Xtream(a, acc);
        final Handler ui = new Handler(Looper.getMainLooper());
        Xtream.IO.execute(() -> {
            Models.Item found = null;
            try {
                List<Models.Item> live = api.streams(Models.LIVE, false);
                found = ChannelMatch.find(live, ch);
            } catch (Throwable ignored) { }
            final Models.Item c = found;
            ui.post(() -> {
                if (a.isFinishing()) return;
                d.dismiss();
                if (c != null) {
                    String icon = c.icon;
                    if (icon == null || icon.trim().isEmpty()) icon = ChannelLogos.logoFor(c.safeName());
                    String url = api.streamUrl(Models.LIVE, c.id, "m3u8");
                    PlayQueue.single(new PlayQueue.Entry(url, c.safeName(), icon, "live:" + c.id, c.id, Models.LIVE));
                    Intent i = new Intent(a, PlayerActivity.class);
                    i.putExtra("videoUrl", url);
                    i.putExtra("title", c.safeName());
                    i.putExtra("posterUrl", c.icon == null ? "" : c.icon);
                    i.putExtra("isLive", true);
                    i.putExtra("isTv", BaseActivity.isTvDevice(a));
                    i.putExtra("queue", true);
                    a.startActivity(i);
                    return;
                }
                // لا تطابق مؤكد: البث المباشر مع البحث، والعميل يختار
                Ui.toast(a, (en ? "Pick " : "اختر ") + ch + (en ? " from the results" : " من نتائج البحث"));
                Intent i = new Intent(a, BrowseActivity.class);
                i.putExtra(BrowseActivity.EXTRA_TYPE, Models.LIVE);
                i.putExtra(BrowseActivity.EXTRA_SEARCH, ChannelMatch.brand(ch));
                a.startActivity(i);
            });
        });
    }
}
