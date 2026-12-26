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

    /** الاستراحة وحدها: STATUS_FIRST_HALF وSTATUS_SECOND_HALF هما اللعب نفسه رغم وجود كلمة HALF فيهما. */
    private static boolean isHalfTime(JSONObject m) {
        String stn = m.optString("stn");
        return stn.contains("HALFTIME") || stn.contains("HALF_TIME") || "HT".equals(m.optString("det"));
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
        Work.NET.execute(() -> {
            int n = 0;
            boolean live = false;
            try {
                JSONObject s = load(false);
                MatchReminder.sync(a, s);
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

    // ------------------------------------------------------------------ مركز المباراة داخل المشغل
    // زر ⚽ في شريط المشغل العلوي لما القناة المفتوحة تنقل مباراة معروفة. النتيجة مخفية حتى يضغط
    // العميل «إظهار النتيجة»: تتحدث كل 5 دقائق والبث (خصوصاً وضع الإنترنت الضعيف) ممكن يكون متأخر،
    // فما نحرقوش عليه هدف. بلا تغيير قناة تلقائي. نفس مركز المباراة في الويب (matches.js).

    /** من خيط خلفي فقط: رقم المباراة اللي تنقلها هالقناة الآن، أو null. */
    public static String matchIdForChannel(String channelName) throws Exception {
        JSONObject s = load(false);
        long now = System.currentTimeMillis();
        String today = libyaDay(now);
        List<JSONObject> pool = new ArrayList<>(day(s, today));
        pool.addAll(day(s, addDays(today, -1)));
        JSONObject best = null;
        int bestRank = 99;
        for (JSONObject m : pool) {
            String ch = m.optString("ch");
            if (ch.isEmpty() || m.optJSONObject("h") == null || m.optJSONObject("a") == null) continue;
            String st = m.optString("st");
            long ko = m.optLong("ko");
            int rank = "in".equals(st) ? 0
                    : ("pre".equals(st) && ko - now < 3600_000L && ko - now > -3 * 3600_000L) ? 1
                    : ("post".equals(st) && now - ko < 3 * 3600_000L + 1800_000L) ? 2 : 99;
            if (rank >= bestRank) continue;
            if (!ChannelMatch.same(channelName, ch)) continue;
            best = m;
            bestRank = rank;
        }
        return best == null ? null : best.optString("id", null);
    }

    private static JSONObject byId(JSONObject s, String id) {
        JSONObject days = s == null ? null : s.optJSONObject("days");
        if (days == null || id == null) return null;
        java.util.Iterator<String> it = days.keys();
        while (it.hasNext()) {
            JSONArray arr = days.optJSONArray(it.next());
            if (arr == null) continue;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject m = arr.optJSONObject(i);
                if (m != null && id.equals(m.optString("id"))) return m;
            }
        }
        return null;
    }

    private static String agoText(long ms, boolean en) {
        long min = Math.max(0, Math.round((System.currentTimeMillis() - ms) / 60000.0));
        if (min < 1) return en ? "just now" : "الآن";
        if (en) return min + " min ago";
        return min == 1 ? "قبل دقيقة" : min == 2 ? "قبل دقيقتين" : "قبل " + min + (min <= 10 ? " دقائق" : " دقيقة");
    }

    public static void showCenter(Activity a, String matchId) {
        if (a == null || a.isFinishing() || matchId == null) return;
        final boolean en = Lang.isEnglish(a);
        final NatDialog d = new NatDialog(a);
        final LinearLayout card = new LinearLayout(a);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(a, 16), dp(a, 14), dp(a, 16), dp(a, 16));
        card.setBackground(rounded(a, 18, 0xF50A1E16, 0x7322C55E, 1.5f));
        card.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        final boolean[] showScore = {false};
        final Runnable[] paint = new Runnable[1];
        paint[0] = () -> {
            JSONObject m = byId(cache, matchId);
            card.removeAllViews();
            if (m == null) { d.dismiss(); return; }
            buildCenter(a, d, card, m, en, showScore, paint);
        };
        // Phones in landscape are short: once the score is shown the card can outgrow the screen,
        // so the whole card scrolls (header included) instead of cutting the last lines.
        android.widget.ScrollView sv = new android.widget.ScrollView(a);
        sv.setVerticalScrollBarEnabled(false);
        sv.addView(card, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        d.setContentView(sv);
        Fx.install(d.getWindow());
        android.util.DisplayMetrics dm = a.getResources().getDisplayMetrics();
        if (d.getWindow() != null) {
            d.getWindow().setLayout(Math.min(Ui.screenW(a) - dp(a, 32), dp(a, 460)), ViewGroup.LayoutParams.WRAP_CONTENT);
            d.getWindow().setDimAmount(0.35f);
        }
        d.show();
        paint[0].run();
    }

    private static void buildCenter(Activity a, NatDialog d, LinearLayout card, JSONObject m, boolean en,
                                    boolean[] showScore, Runnable[] paint) {
        long now = System.currentTimeMillis();
        String st = m.optString("st"), stn = m.optString("stn");
        long ko = m.optLong("ko");
        JSONObject h = m.optJSONObject("h"), aw = m.optJSONObject("a");
        if (h == null) h = new JSONObject();
        if (aw == null) aw = new JSONObject();

        LinearLayout head = new LinearLayout(a);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = label(a, "⚽  " + (en ? "Match Center" : "مركز المباراة"), 16, C_TEXT, true);
        head.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView close = label(a, "✕", 15, 0xFFE2E8F0, true);
        close.setGravity(Gravity.CENTER);
        close.setFocusable(true);
        close.setClickable(true);
        close.setBackground(withFocus(a, rounded(a, 999, 0x14FFFFFF, 0x26FFFFFF, 1f)));
        close.setOnClickListener(v -> d.dismiss());
        head.addView(close, new LinearLayout.LayoutParams(dp(a, 36), dp(a, 36)));
        card.addView(head, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        String lg = m.optString("lgAr");
        if (!lg.isEmpty()) {
            TextView l = label(a, lg, 13, C_GREEN_LT, true);
            l.setPadding(0, dp(a, 6), 0, 0);
            card.addView(l);
        }

        LinearLayout teams = new LinearLayout(a);
        teams.setOrientation(LinearLayout.HORIZONTAL);
        teams.setGravity(Gravity.CENTER_VERTICAL);
        teams.setPadding(0, dp(a, 12), 0, 0);
        teams.addView(team(a, h, en, true, false, C_TEXT), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        teams.addView(label(a, "🆚", 20, C_TEXT, false));
        teams.addView(team(a, aw, en, false, false, C_TEXT), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        card.addView(teams, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        String status;
        int stColor = 0xFFCBD5E1;
        if (stn.contains("POSTPONED")) status = en ? "⏸ Postponed" : "⏸ المباراة مؤجلة";
        else if (stn.contains("CANCEL") || stn.contains("ABANDON")) status = en ? "✖ Cancelled" : "✖ المباراة ألغيت";
        else if ("in".equals(st)) {
            boolean ht = isHalfTime(m);
            status = "🔴 " + (ht ? (en ? "Half time" : "استراحة بين الشوطين") : (en ? "Match in progress" : "المباراة جارية"));
            stColor = 0xFFFCA5A5;
        } else if ("post".equals(st)) status = en ? "✅ Full time" : "✅ المباراة انتهت";
        else {
            long left = ko - now;
            status = "⏰ " + (en ? "Kick-off at " : "تبدأ الساعة ") + hhmm(ko)
                    + (left > 0 ? " (" + (en ? "in " : "بعد ") + ((left + 59_999) / 60_000) + (en ? " min" : " د") + ")" : "");
        }
        TextView stv = label(a, status, 13.5f, stColor, true);
        stv.setPadding(0, dp(a, 10), 0, 0);
        card.addView(stv);

        View firstFocus = close;
        if ("in".equals(st) || "post".equals(st)) {
            LinearLayout box = new LinearLayout(a);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setGravity(Gravity.CENTER_HORIZONTAL);
            box.setPadding(dp(a, 10), dp(a, 10), dp(a, 10), dp(a, 10));
            box.setBackground(rounded(a, 14, 0x40000000, 0, 0));
            if (showScore[0]) {
                String hs = h.optString("s", "0"), as = aw.optString("s", "0");
                if (hs.isEmpty()) hs = "0";
                if (as.isEmpty()) as = "0";
                TextView sc = label(a, en ? hs + "  -  " + as : as + "  -  " + hs, 32, C_TEXT, true);
                sc.setTextDirection(View.TEXT_DIRECTION_LTR);
                box.addView(sc);
                String clk = m.optString("clk");
                if ("in".equals(st) && !clk.isEmpty()) box.addView(label(a, "⏱ " + clk, 13, 0xFFFCD34D, true));
                long upd = cache != null ? cache.optLong("updatedAt", cacheAt) : cacheAt;
                if (upd <= 0) upd = cacheAt;
                TextView u = label(a, (en ? "Score updated: " : "آخر تحديث للنتيجة: ") + hhmm(upd) + " (" + agoText(upd, en) + ")"
                        + ("in".equals(st) ? "\n" + (en ? "The stream may be slightly behind the score." : "قد يكون البث متأخرًا قليلًا عن النتيجة.") : ""), 12, C_MUTED, false);
                u.setPadding(0, dp(a, 6), 0, 0);
                box.addView(u);
                TextView hide = centerBtn(a, "🙈  " + (en ? "Hide score" : "إخفاء النتيجة"), false);
                hide.setOnClickListener(v -> { showScore[0] = false; paint[0].run(); });
                box.addView(hide, btnLp(a));
                firstFocus = hide;
            } else {
                TextView reveal = centerBtn(a, "👁  " + (en ? "Show score" : "إظهار النتيجة"), false);
                reveal.setOnClickListener(v -> {
                    showScore[0] = true;
                    // أحدث نتيجة قبل العرض (وثيقة عامة صغيرة، مرة في الدقيقة كحد أقصى)
                    final Handler ui = new Handler(Looper.getMainLooper());
                    Work.NET.execute(() -> {
                        try { load(System.currentTimeMillis() - cacheAt > 60_000L); } catch (Throwable ignored) { }
                        ui.post(() -> { if (d.isShowing()) paint[0].run(); });
                    });
                });
                box.addView(reveal, btnLp(a));
                TextView hint = label(a, en ? "Hidden so a late stream doesn't spoil a goal." : "مخفية حتى لا تُفسد عليك هدفًا إن كان البث متأخرًا.", 12, C_MUTED, false);
                hint.setPadding(0, dp(a, 6), 0, 0);
                box.addView(hint);
                firstFocus = reveal;
            }
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.topMargin = dp(a, 12);
            card.addView(box, lp);
        }

        String ch = m.optString("ch");
        if (!ch.isEmpty()) {
            TextView c = label(a, "📺 " + (en ? "Channel: " : "القناة الناقلة: ") + ch, 13, 0xFFE2E8F0, false);
            c.setPadding(0, dp(a, 10), 0, 0);
            card.addView(c);
        }
        if ("pre".equals(st) && ko - now > MatchReminder.BEFORE_MS) {
            boolean on = MatchReminder.isSet(a, m.optString("id"));
            TextView rem = centerBtn(a, "🔔  " + (on ? (en ? "Reminder set ✓" : "سيتم تذكيرك ✓") : (en ? "Remind me before kick-off" : "ذكّرني قبل البداية")), on);
            final JSONObject fm = m;
            rem.setOnClickListener(v -> {
                if (MatchReminder.toggle(a, fm, en) && remindersMuted(a)) Ui.toast(a, mutedText(en));
                paint[0].run();
            });
            card.addView(rem, btnLp(a));
            if (firstFocus == close) firstFocus = rem;
        }
        Fx.setFocusScale(close, 1.1f);
        final View ff = firstFocus;
        card.post(ff::requestFocus);
    }

    private static TextView label(Activity a, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(t.getTypeface(), Typeface.BOLD);
        return t;
    }

    private static TextView centerBtn(Activity a, String s, boolean on) {
        TextView b = label(a, s, 14.5f, C_TEXT, true);
        b.setPadding(dp(a, 10), dp(a, 10), dp(a, 10), dp(a, 10));
        b.setFocusable(true);
        b.setClickable(true);
        b.setBackground(withFocus(a, rounded(a, 12, on ? 0x5222C55E : 0x2922C55E, 0x8022C55E, 1.5f)));
        Fx.setFocusScale(b, 1.04f);
        return b;
    }

    private static LinearLayout.LayoutParams btnLp(Activity a) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(a, 10);
        return lp;
    }

    // ------------------------------------------------------------------ الواجهة

    private static final int C_TEXT = 0xFFFFFFFF, C_MUTED = 0xFF94A3B8, C_DIM = 0xFF64748B;
    private static final int C_GREEN = 0xFF16A34A, C_GREEN_LT = 0xFF4ADE80, C_RED = 0xFFEF4444, C_GOLD = 0xFFF59E0B;
    private static final String[] WEEK_AR = {"الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"};
    private static final String[] WEEK_EN = {"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"};

    private static final class State {
        String day;
        boolean onlyStar = true;
        JSONObject data;
        boolean wide;
    }

    private static boolean isStar(JSONObject m) { return m.optInt("imp") >= 7; }
    private static boolean isLive(JSONObject m) { return "in".equals(m.optString("st")); }

    public static void show(Activity a) {
        if (a == null || a.isFinishing()) return;
        final boolean en = Lang.isEnglish(a);
        final Dialog d = new NatDialog(a);
        d.setContentView(R.layout.nat_dialog_matches);
        // مقاس ثابت يملأ الشاشة تقريباً: قائمة أطول بدل بطاقتين فقط على الهاتف
        android.util.DisplayMetrics dm = a.getResources().getDisplayMetrics();
        int w = Math.min(Ui.screenW(a) - dp(a, 28), dp(a, 1100));
        int h = Math.min(Ui.screenH(a) - dp(a, 24), dp(a, 760));
        if (d.getWindow() != null) d.getWindow().setLayout(w, h);
        final State st = new State();
        st.wide = w >= dp(a, 600);

        View root = d.findViewById(R.id.mzm_root);
        root.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        ((TextView) d.findViewById(R.id.mzm_title)).setText(en ? "Match schedule" : "جدول المباريات");
        ((TextView) d.findViewById(R.id.mzm_subtitle)).setText(en ? "Libya time (UTC+2)" : "بتوقيت ليبيا");
        View close = d.findViewById(R.id.mzm_btn_close);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(close, 1.1f);
        close.setOnClickListener(v -> d.dismiss());
        final TextView liveChip = d.findViewById(R.id.mzm_live_chip);

        final String today = libyaDay(System.currentTimeMillis());
        st.day = today;
        final LinearLayout tabs = d.findViewById(R.id.mzm_tabs);
        GradientDrawable tabsBg = new GradientDrawable();
        tabsBg.setCornerRadius(dp(a, 14));
        tabsBg.setColor(0x0DFFFFFF);
        tabsBg.setStroke(dp(a, 1), 0x14FFFFFF);
        tabs.setBackground(tabsBg);
        final LinearLayout filters = d.findViewById(R.id.mzm_filters);
        if (!st.wide) {
            // الهاتف بالطول: الأيام سطر والتصفية سطر تحته
            LinearLayout bar = d.findViewById(R.id.mzm_bar);
            bar.setOrientation(LinearLayout.VERTICAL);
            bar.setGravity(Gravity.CENTER_HORIZONTAL);
            d.findViewById(R.id.mzm_bar_gap).setVisibility(View.GONE);
            ((LinearLayout.LayoutParams) filters.getLayoutParams()).topMargin = dp(a, 8);
        }
        final List<TextView> dayTabs = new ArrayList<>();
        final Runnable[] render = new Runnable[1];
        // شارة "مباشر الآن": تعرض كل مباريات اليوم المباشرة (بعضها قد يكون خارج "المهمة")
        liveChip.setFocusable(true);
        liveChip.setClickable(true);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(liveChip, 1.08f);
        liveChip.setOnClickListener(v -> { st.day = today; st.onlyStar = false; render[0].run(); });

        String[][] defs = {
                {addDays(today, -1), en ? "Yesterday" : "أمس"},
                {today, en ? "Today" : "اليوم"},
                {addDays(today, 1), en ? "Tomorrow" : "غداً"}
        };
        for (String[] def : defs) {
            TextView t = segment(a, def[1] + "\n" + dayLabel(def[0], en));
            t.setTag(def[0]);
            t.setOnClickListener(v -> { st.day = (String) v.getTag(); render[0].run(); });
            tabs.addView(t);
            dayTabs.add(t);
        }
        // زرّان منفصلان: المهمة فقط / كل المباريات
        final TextView fStar = filterBtn(a);
        final TextView fAll = filterBtn(a);
        fStar.setOnClickListener(v -> { st.onlyStar = true; render[0].run(); });
        fAll.setOnClickListener(v -> { st.onlyStar = false; render[0].run(); });
        filters.addView(fStar);
        filters.addView(fAll);

        final View progress = d.findViewById(R.id.mzm_progress);
        final View emptyBox = d.findViewById(R.id.mzm_empty_box);
        final TextView empty = d.findViewById(R.id.mzm_empty);
        final View scroll = d.findViewById(R.id.mzm_scroll);
        final LinearLayout list = d.findViewById(R.id.mzm_list);

        render[0] = () -> {
            for (TextView t : dayTabs) styleSegment(a, t, t.getTag().equals(st.day));
            List<JSONObject> all = day(st.data, st.day);
            int nStar = 0, nLiveToday = 0;
            for (JSONObject m : all) if (isStar(m)) nStar++;
            for (JSONObject m : day(st.data, today)) if (isLive(m)) nLiveToday++;
            fStar.setText((en ? "⭐  Top matches" : "⭐  المهمة") + (st.data == null ? "" : "   " + nStar));
            fAll.setText((en ? "📋  All matches" : "📋  كل المباريات") + (st.data == null ? "" : "   " + all.size()));
            styleFilter(a, fStar, st.onlyStar, true);
            styleFilter(a, fAll, !st.onlyStar, false);
            if (nLiveToday > 0) {
                liveChip.setVisibility(View.VISIBLE);
                liveChip.setText((en ? "●  " + nLiveToday + " live now" : "●  " + nLiveToday + " مباشر الآن"));
                liveChip.setBackground(withFocus(a, rounded(a, 999, 0x33EF4444, 0x99EF4444, 1)));
                liveChip.setTextColor(0xFFFCA5A5);
            } else {
                liveChip.setVisibility(View.GONE);
            }
            if (st.data == null) return;
            list.removeAllViews();
            scroll.scrollTo(0, 0);
            List<JSONObject> shown = new ArrayList<>();
            for (JSONObject m : all) if (!st.onlyStar || isStar(m)) shown.add(m);
            progress.setVisibility(View.GONE);
            if (shown.isEmpty()) {
                scroll.setVisibility(View.GONE);
                emptyBox.setVisibility(View.VISIBLE);
                empty.setText(!all.isEmpty() && st.onlyStar
                        ? (en ? "No top matches on this day.\nPick \"All matches\" to see every game." : "لا توجد مباريات مهمة في هذا اليوم.\nاختر «كل المباريات» لعرض جميع المباريات.")
                        : (en ? "No matches on this day" : "لا توجد مباريات في هذا اليوم"));
                return;
            }
            emptyBox.setVisibility(View.GONE);
            scroll.setVisibility(View.VISIBLE);
            // المباشر أولاً، ثم كل بطولة مجتمعة بترتيب أول مبارياتها
            List<JSONObject> live = new ArrayList<>();
            java.util.LinkedHashMap<String, List<JSONObject>> groups = new java.util.LinkedHashMap<>();
            List<JSONObject> byTime = new ArrayList<>(shown);
            Collections.sort(byTime, (x, y) -> Long.compare(x.optLong("ko"), y.optLong("ko")));
            for (JSONObject m : byTime) {
                if (isLive(m)) { live.add(m); continue; }
                String key = m.optString("lg") + "|" + m.optString("lgAr");
                List<JSONObject> g = groups.get(key);
                if (g == null) { g = new ArrayList<>(); groups.put(key, g); }
                g.add(m);
            }
            JSONObject leagues = st.data.optJSONObject("leagues");
            if (!live.isEmpty()) {
                list.addView(leagueHeader(a, en ? "Live now" : "مباشر الآن", "", live.size(), true, en));
                for (JSONObject m : live) list.addView(card(a, d, m, en, st.wide));
            }
            for (List<JSONObject> g : groups.values()) {
                JSONObject m0 = g.get(0);
                String lg = m0.optString("lg");
                String logo = leagues != null && leagues.optJSONObject(lg) != null ? leagues.optJSONObject(lg).optString("logo") : "";
                String name = en && !"ai".equals(lg) ? lg.toUpperCase(Locale.US) : m0.optString("lgAr");
                list.addView(leagueHeader(a, name, logo, g.size(), false, en));
                for (JSONObject m : g) list.addView(card(a, d, m, en, st.wide));
            }
        };

        d.show();
        dayTabs.get(1).requestFocus();
        render[0].run();

        final Handler ui = new Handler(Looper.getMainLooper());
        final Runnable[] fetch = new Runnable[1];
        fetch[0] = () -> Work.NET.execute(() -> {
            JSONObject s;
            try { s = load(false); MatchReminder.sync(a, s); } catch (Throwable t) { s = recent(); }
            final JSONObject fs = s;
            ui.post(() -> {
                if (!d.isShowing()) return;
                if (fs == null) {
                    progress.setVisibility(View.GONE);
                    emptyBox.setVisibility(View.VISIBLE);
                    empty.setText(en ? "Could not load the schedule, check your connection.\nPress here to try again"
                            : "تعذر تحميل جدول المباريات، تحقق من الاتصال.\nاضغط هنا للمحاولة مرة أخرى");
                    emptyBox.setPadding(dp(a, 16), dp(a, 16), dp(a, 16), dp(a, 16));
                    emptyBox.setBackground(withFocus(a, rounded(a, 14, 0x0AFFFFFF, 0x1AFFFFFF, 1.5f)));
                    emptyBox.setFocusable(true);
                    emptyBox.setOnClickListener(v -> {
                        emptyBox.setOnClickListener(null);
                        emptyBox.setClickable(false);
                        emptyBox.setFocusable(false);
                        emptyBox.setBackground(null);
                        emptyBox.setVisibility(View.GONE);
                        progress.setVisibility(View.VISIBLE);
                        dayTabs.get(1).requestFocus();
                        fetch[0].run();
                    });
                    emptyBox.requestFocus();
                    return;
                }
                st.data = fs;
                // اليوم بلا مباريات مهمة: نعرض الكل بدل شاشة فارغة
                boolean anyStar = false;
                for (JSONObject m : day(fs, st.day)) if (isStar(m)) { anyStar = true; break; }
                if (!anyStar) st.onlyStar = false;
                render[0].run();
            });
        });
        fetch[0].run();
    }

    /** آخر نسخة محمّلة إن لم يمض عليها يوم: المواعيد نادراً ما تتغير، وهي أنفع من رسالة خطأ. */
    private static synchronized JSONObject recent() {
        return cache != null && System.currentTimeMillis() - cacheAt < 24 * 3600_000L ? cache : null;
    }

    /** إشعارات البرنامج مقفلة في الجهاز: التذكير لن يصل والمشغل مغلق، فنقولها الآن بدل أن يفوت الموعد. */
    private static boolean remindersMuted(Activity a) {
        try {
            android.app.NotificationManager m = (android.app.NotificationManager)
                    a.getSystemService(android.content.Context.NOTIFICATION_SERVICE);
            if (m == null || m.areNotificationsEnabled()) return false;
            if (android.os.Build.VERSION.SDK_INT >= 33) a.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 102);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    private static String mutedText(boolean en) {
        return en ? "Reminder saved, but Almezo notifications are off in the device settings: turn them on to get it"
                : "حُفظ التذكير، لكن إشعارات الميزو مقفلة في إعدادات الجهاز: فعّلها ليصلك";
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

    /** "الأربعاء 9/12" تحت اسم اليوم */
    private static String dayLabel(String day, boolean en) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            java.util.Calendar c = java.util.Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            c.setTime(f.parse(day));
            int wd = c.get(java.util.Calendar.DAY_OF_WEEK) - 1;
            return (en ? WEEK_EN[wd] : WEEK_AR[wd]) + " " + c.get(java.util.Calendar.DAY_OF_MONTH) + "/" + (c.get(java.util.Calendar.MONTH) + 1);
        } catch (Exception e) {
            return "";
        }
    }

    private static int dp(Activity a, float v) {
        return Math.round(v * a.getResources().getDisplayMetrics().density);
    }

    private static GradientDrawable rounded(Activity a, float radiusDp, int color, int strokeColor, float strokeDp) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(a, radiusDp));
        g.setColor(color);
        if (strokeColor != 0) g.setStroke(dp(a, strokeDp), strokeColor);
        return g;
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

    private static TextView segment(Activity a, String text) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(14);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setLineSpacing(0, 0.95f);
        t.setPadding(dp(a, 16), dp(a, 5), dp(a, 16), dp(a, 5));
        t.setMinWidth(dp(a, 92));
        t.setFocusable(true);
        t.setClickable(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(a, 2), 0, dp(a, 2), 0);
        t.setLayoutParams(lp);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(t, 1.06f);
        return t;
    }

    private static void styleSegment(Activity a, TextView t, boolean active) {
        String txt = t.getText().toString();
        int nl = txt.indexOf('\n');
        android.text.SpannableString sp = new android.text.SpannableString(txt);
        if (nl > 0) {
            sp.setSpan(new android.text.style.RelativeSizeSpan(0.78f), nl + 1, txt.length(), 0);
            sp.setSpan(new android.text.style.ForegroundColorSpan(active ? 0xE6FFFFFF : C_DIM), nl + 1, txt.length(), 0);
        }
        t.setText(sp);
        t.setTextColor(active ? C_TEXT : 0xFFCBD5E1);
        t.setBackground(withFocus(a, rounded(a, 11, active ? C_GREEN : 0x00000000, 0, 0)));
    }

    private static TextView filterBtn(Activity a) {
        TextView t = new TextView(a);
        t.setTextSize(14);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(a, 16), dp(a, 10), dp(a, 16), dp(a, 10));
        t.setFocusable(true);
        t.setClickable(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(a, 5), 0, dp(a, 5), 0);
        t.setLayoutParams(lp);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(t, 1.06f);
        return t;
    }

    private static void styleFilter(Activity a, TextView t, boolean active, boolean gold) {
        int on = gold ? C_GOLD : C_GREEN;
        t.setTextColor(active ? (gold ? 0xFF1A1205 : C_TEXT) : 0xFFCBD5E1);
        t.setBackground(withFocus(a, rounded(a, 12, active ? on : 0x0DFFFFFF, active ? on : 0x1FFFFFFF, 1.5f)));
    }

    private static View leagueHeader(Activity a, String name, String logo, int count, boolean live, boolean en) {
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(a, 12), dp(a, 7), dp(a, 12), dp(a, 7));
        row.setBackground(rounded(a, 10, live ? 0x1FEF4444 : 0x0AFFFFFF, 0, 0));
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rlp.setMargins(0, dp(a, 12), 0, dp(a, 6));
        row.setLayoutParams(rlp);
        if (live) {
            View dot = new View(a);
            GradientDrawable dg = new GradientDrawable();
            dg.setShape(GradientDrawable.OVAL);
            dg.setColor(C_RED);
            dot.setBackground(dg);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(a, 10), dp(a, 10));
            lp.setMarginEnd(dp(a, 10));
            row.addView(dot, lp);
            final android.animation.ObjectAnimator p = android.animation.ObjectAnimator.ofFloat(dot, "alpha", 1f, 0.2f);
            p.setDuration(700);
            p.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            p.setRepeatMode(android.animation.ValueAnimator.REVERSE);
            // نبض لا نهائي: يعمل فقط والنقطة معروضة، ويتوقف عند إعادة رسم القائمة أو إغلاق النافذة
            // (وإلا بقي يعمل ويمسك النافذة في الذاكرة بعد كل تحديث)
            dot.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
                @Override public void onViewAttachedToWindow(View v) { if (!p.isStarted()) p.start(); }
                @Override public void onViewDetachedFromWindow(View v) { p.cancel(); }
            });
            if (dot.isAttachedToWindow()) p.start();
        } else if (!logo.isEmpty()) {
            // دائرة بيضاء خلف شعار البطولة: شعارات مثل دوري الأبطال داكنة وتختفي على الخلفية الداكنة
            ImageView iv = new ImageView(a);
            GradientDrawable wb = new GradientDrawable();
            wb.setShape(GradientDrawable.OVAL);
            wb.setColor(0xF2FFFFFF);
            iv.setBackground(wb);
            iv.setPadding(dp(a, 3), dp(a, 3), dp(a, 3), dp(a, 3));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(a, 26), dp(a, 26));
            lp.setMarginEnd(dp(a, 10));
            row.addView(iv, lp);
            try { com.bumptech.glide.Glide.with(a).load(logo).into(iv); } catch (Throwable ignored) { }
        } else {
            ImageView iv = new ImageView(a);
            iv.setImageResource(R.drawable.fa_futbol);
            iv.setColorFilter(C_GOLD);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(a, 18), dp(a, 18));
            lp.setMarginEnd(dp(a, 10));
            row.addView(iv, lp);
        }
        TextView t = new TextView(a);
        t.setText(name);
        t.setTextSize(15);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setTextColor(live ? 0xFFFCA5A5 : 0xFFE2E8F0);
        t.setSingleLine(true);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView c = new TextView(a);
        c.setText(en ? count + (count == 1 ? " match" : " matches") : Ui.arCount(count, "مباراة واحدة", "مباراتان", "مباريات", "مباراة"));
        c.setTextSize(12);
        c.setTextColor(C_MUTED);
        c.setTypeface(c.getTypeface(), Typeface.BOLD);
        row.addView(c);
        return row;
    }

    /** فريق: الشعار ملاصق للنتيجة في الوسط، والاسم للخارج (نفس الشكل بالعربي والإنجليزي). */
    private static View team(Activity a, JSONObject t, boolean en, boolean home, boolean wide, int nameColor) {
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        box.setGravity(wide ? ((home ? Gravity.END : Gravity.START) | Gravity.CENTER_VERTICAL) : Gravity.CENTER_HORIZONTAL);
        ImageView iv = new ImageView(a);
        String logo = t.optString("logo");
        if (logo.isEmpty()) {
            iv.setImageResource(R.drawable.fa_futbol);
            iv.setColorFilter(0xFF475569);
            iv.setPadding(dp(a, 6), dp(a, 6), dp(a, 6), dp(a, 6));
        } else {
            try { com.bumptech.glide.Glide.with(a).load(logo).into(iv); } catch (Throwable ignored) { }
        }
        int ls = wide ? 38 : 40;
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(dp(a, ls), dp(a, ls));
        TextView n = new TextView(a);
        String ar = t.optString("ar"), name = t.optString("n");
        n.setText(en ? (name.isEmpty() ? ar : name) : (ar.isEmpty() ? name : ar));
        n.setTextColor(nameColor);
        n.setTextSize(wide ? 16 : 14);
        n.setTypeface(n.getTypeface(), Typeface.BOLD);
        n.setMaxLines(2);
        n.setEllipsize(android.text.TextUtils.TruncateAt.END);
        if (wide) {
            n.setGravity((home ? Gravity.END : Gravity.START) | Gravity.CENTER_VERTICAL);
            LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            if (home) {
                ilp.setMarginStart(dp(a, 10));
                box.addView(n, nlp);
                box.addView(iv, ilp);
            } else {
                ilp.setMarginEnd(dp(a, 10));
                box.addView(iv, ilp);
                box.addView(n, nlp);
            }
        } else {
            n.setGravity(Gravity.CENTER);
            n.setPadding(0, dp(a, 4), 0, 0);
            box.addView(iv, ilp);
            box.addView(n);
        }
        return box;
    }

    private static TextView pillLabel(Activity a, String text, int fg, int bg) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(12);
        t.setTextColor(fg);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(a, 9), dp(a, 2), dp(a, 9), dp(a, 2));
        if (bg != 0) t.setBackground(rounded(a, 999, bg, 0, 0));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(a, 3);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        t.setLayoutParams(lp);
        return t;
    }

    private static View card(Activity a, Dialog d, JSONObject m, boolean en, boolean wide) {
        long now = System.currentTimeMillis();
        long ko = m.optLong("ko");
        String stt = m.optString("st");
        String stn = m.optString("stn");
        String ch = m.optString("ch");
        int imp = m.optInt("imp");
        boolean live = "in".equals(stt);
        boolean post = "post".equals(stt);
        boolean hot = imp >= 9;

        JSONObject h = m.optJSONObject("h"), aw = m.optJSONObject("a");
        if (h == null) h = new JSONObject();
        if (aw == null) aw = new JSONObject();
        String hs = h.optString("s", "0"), as = aw.optString("s", "0");
        if (hs.isEmpty()) hs = "0";
        if (as.isEmpty()) as = "0";
        // المنتهية: الفائز أبيض والخاسر باهت
        int hc = C_TEXT, ac = C_TEXT;
        if (post) {
            try {
                int hi = Integer.parseInt(hs.trim()), ai = Integer.parseInt(as.trim());
                if (hi > ai) ac = C_DIM; else if (ai > hi) hc = C_DIM;
            } catch (NumberFormatException ignored) { }
        }

        LinearLayout box = new LinearLayout(a);
        box.setOrientation(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(dp(a, 14), dp(a, 10), dp(a, 14), dp(a, 10));
        GradientDrawable bg;
        if (live) bg = rounded(a, 14, 0x17EF4444, 0x80EF4444, 1.5f);
        else if (hot) bg = rounded(a, 14, 0x10F59E0B, 0x66F59E0B, 1.5f);
        else bg = rounded(a, 14, 0x0AFFFFFF, 0x14FFFFFF, 1f);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.bottomMargin = dp(a, 8);
        box.setLayoutParams(blp);

        // الصف: صاحب الأرض | النتيجة أو الوقت | الضيف
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.addView(team(a, h, en, true, wide, hc), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout mid = new LinearLayout(a);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setGravity(Gravity.CENTER);
        TextView big = new TextView(a);
        big.setTextColor(C_TEXT);
        big.setTypeface(big.getTypeface(), Typeface.BOLD);
        big.setGravity(Gravity.CENTER);
        big.setTextDirection(View.TEXT_DIRECTION_LTR);
        // النتيجة مكتوبة من اليسار لليمين: في العربي صاحب الأرض على اليمين فنتيجته يميناً
        String score = en ? hs + "  -  " + as : as + "  -  " + hs;
        TextView status = null;
        if (stn.contains("POSTPONED")) {
            big.setText(en ? "Postponed" : "مؤجلة"); big.setTextSize(17); big.setTextColor(0xFFFDE68A);
        } else if (stn.contains("CANCEL") || stn.contains("ABANDON")) {
            big.setText(en ? "Cancelled" : "ألغيت"); big.setTextSize(17); big.setTextColor(0xFFFCA5A5);
        } else if (live) {
            big.setText(score); big.setTextSize(26);
            String clk = isHalfTime(m) ? (en ? "HT" : "استراحة") : m.optString("clk");
            status = pillLabel(a, "● " + (clk.isEmpty() ? (en ? "LIVE" : "مباشر") : clk), C_TEXT, C_RED);
        } else if (post) {
            big.setText(score); big.setTextSize(24); big.setTextColor(0xFFCBD5E1);
            status = pillLabel(a, en ? "Full time" : "انتهت", C_MUTED, 0x1AFFFFFF);
        } else {
            big.setText(hhmm(ko)); big.setTextSize(24);
            long left = ko - now;
            if (left > 0 && left < 12 * 3600 * 1000L) {
                long hh = left / 3600000, mm = (left % 3600000) / 60000;
                status = pillLabel(a, en ? "in " + (hh > 0 ? hh + "h " : "") + mm + "m" : "بعد " + (hh > 0 ? hh + "س " : "") + mm + "د", C_GREEN_LT, 0x1A22C55E);
            } else if (left <= 0) {
                status = pillLabel(a, en ? "Starting" : "تبدأ الآن", C_GREEN_LT, 0x1A22C55E);
            }
        }
        mid.addView(big);
        if (status != null) mid.addView(status);
        LinearLayout.LayoutParams mlp = new LinearLayout.LayoutParams(dp(a, wide ? 128 : 112), ViewGroup.LayoutParams.WRAP_CONTENT);
        mlp.setMargins(dp(a, 8), 0, dp(a, 8), 0);
        row.addView(mid, mlp);
        row.addView(team(a, aw, en, false, wide, ac), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (wide) box.addView(row, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        else box.addView(row);

        // الجانب: القناة + قمة + الأزرار
        LinearLayout side = new LinearLayout(a);
        side.setOrientation(LinearLayout.VERTICAL);
        side.setGravity(Gravity.CENTER);
        StringBuilder meta = new StringBuilder();
        if (hot) meta.append(en ? "🔥 Big match" : "🔥 قمة");
        if (!ch.isEmpty()) meta.append(meta.length() > 0 ? "  ·  " : "").append("📺 ").append(ch);
        if (meta.length() > 0) {
            TextView mt = new TextView(a);
            mt.setText(meta.toString());
            mt.setTextColor(hot ? 0xFFFDE68A : C_MUTED);
            mt.setTextSize(12.5f);
            mt.setTypeface(mt.getTypeface(), Typeface.BOLD);
            mt.setGravity(Gravity.CENTER);
            mt.setMaxLines(2);
            mt.setEllipsize(android.text.TextUtils.TruncateAt.END);
            side.addView(mt);
        }
        boolean canWatch = !ch.isEmpty() && (live || ("pre".equals(stt) && ko - now < 60 * 60 * 1000L));
        boolean canRemind = "pre".equals(stt) && ko - now > MatchReminder.BEFORE_MS;
        LinearLayout actions = new LinearLayout(a);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER);
        if (canWatch) {
            TextView w = actionBtn(a, en ? "▶  Watch" : "▶  شاهد الآن", C_GREEN, C_TEXT, 0);
            w.setOnClickListener(v -> watch(a, d, ch));
            actions.addView(w);
        }
        if (canRemind) {
            final String id = m.optString("id");
            boolean on = MatchReminder.isSet(a, id);
            TextView r = actionBtn(a, remindText(on, en), on ? 0x2EF59E0B : 0x14FFFFFF, on ? 0xFFFDE68A : 0xFFE2E8F0, on ? 0x80F59E0B : 0x29FFFFFF);
            final JSONObject fm = m;
            r.setOnClickListener(v -> {
                boolean nowOn = MatchReminder.toggle(a, fm, en);
                Ui.toast(a, nowOn && remindersMuted(a) ? mutedText(en)
                        : nowOn ? (en ? "We'll remind you 15 minutes before kick-off ⏰" : "سنذكّرك قبل المباراة بـ15 دقيقة ⏰")
                        : (en ? "Reminder removed" : "أُلغي التذكير"));
                ((TextView) v).setText(remindText(nowOn, en));
                v.setBackground(withFocus(a, rounded(a, 10, nowOn ? 0x2EF59E0B : 0x14FFFFFF, nowOn ? 0x80F59E0B : 0x29FFFFFF, 1.5f)));
                ((TextView) v).setTextColor(nowOn ? 0xFFFDE68A : 0xFFE2E8F0);
            });
            actions.addView(r);
        }
        boolean hasActions = actions.getChildCount() > 0;
        if (hasActions) {
            LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            alp.topMargin = side.getChildCount() > 0 ? dp(a, 7) : 0;
            side.addView(actions, alp);
        }
        if (side.getChildCount() > 0) {
            if (wide) {
                View div = new View(a);
                div.setBackgroundColor(0x14FFFFFF);
                LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(dp(a, 1), dp(a, 52));
                dlp.setMargins(dp(a, 12), 0, dp(a, 12), 0);
                box.addView(div, dlp);
                box.addView(side, new LinearLayout.LayoutParams(dp(a, 262), ViewGroup.LayoutParams.WRAP_CONTENT));
            } else {
                LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                slp.topMargin = dp(a, 8);
                box.addView(side, slp);
            }
        } else if (wide) {
            // بلا قناة ولا أزرار: نترك نفس المساحة حتى تبقى النتائج في عمود واحد
            box.addView(new View(a), new LinearLayout.LayoutParams(dp(a, 287), 1));
        }
        if (!hasActions) {
            // بلا أزرار: البطاقة نفسها قابلة للتركيز حتى يتنقل الريموت عبر القائمة كلها
            box.setFocusable(true);
            box.setBackground(withFocus(a, bg));
        } else {
            box.setBackground(bg);
        }
        return box;
    }

    private static String remindText(boolean on, boolean en) {
        return on ? (en ? "🔔 Reminder set ✓" : "🔔 سيتم تذكيرك ✓") : (en ? "🔔 Remind me" : "🔔 ذكّرني");
    }

    private static TextView actionBtn(Activity a, String text, int bgColor, int fg, int stroke) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(14);
        t.setTextColor(fg);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(a, 14), dp(a, 7), dp(a, 14), dp(a, 7));
        t.setSingleLine(true);
        t.setFocusable(true);
        t.setClickable(true);
        t.setBackground(withFocus(a, rounded(a, 10, bgColor, stroke, 1.5f)));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(a, 4), 0, dp(a, 4), 0);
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
                    i.putExtra("isTv", Store.isTvMode(a));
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
