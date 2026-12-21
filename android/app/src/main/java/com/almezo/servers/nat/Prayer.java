package com.almezo.servers.nat;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.almezo.servers.R;

import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.function.Consumer;

/**
 * مواقيت الصلاة لموقع الزبون (مدينة الطقس)، وتنبيهات داخل المشغل فقط: قبل الأذان بربع ساعة ووقت الأذان.
 *
 * الحساب فلكي (نفس معادلات PrayTimes.org). ليبيا: طريقة الهيئة المصرية العامة للمساحة (الفجر 19.5°، العشاء 17.5°)،
 * والعصر بظل مثل الشيء (المالكي والجمهور)، والظهر بعد الزوال بدقيقة. قارنّاها بجداول طرابلس المنشورة ليوم
 * 21/12/2026: الفجر 06:30، الشروق 08:06، الظهر 13:06، العصر 15:47، المغرب 18:05، العشاء 19:31 — نفس الدقيقة.
 * خارج ليبيا: رابطة العالم الإسلامي (18° / 17°)، والسعودية أم القرى (18.5° والعشاء بعد المغرب بساعة ونص).
 * نفس الحساب في برنامج الكمبيوتر (player-extras.js).
 */
public final class Prayer {
    private Prayer() {}

    static final String[] AR = {"الفجر", "الشروق", "الظهر", "العصر", "المغرب", "العشاء"};
    static final String[] EN = {"Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"};
    /** الصلوات اللي لها أذان (الشروق لا) */
    static final int[] ADHAN = {0, 2, 3, 4, 5};
    static final long PRE_MS = 15 * 60_000L;

    // ------------------------------------------------------------------ الحساب
    private static double rad(double d) { return d * Math.PI / 180; }
    private static double deg(double r) { return r * 180 / Math.PI; }
    private static double fix(double a, double b) { a = a - b * Math.floor(a / b); return a < 0 ? a + b : a; }

    /** {الميل، معادلة الزمن} للشمس في اليوم اليولياني jd */
    private static double[] sun(double jd) {
        double d = jd - 2451545.0;
        double g = fix(357.529 + 0.98560028 * d, 360), q = fix(280.459 + 0.98564736 * d, 360);
        double l = fix(q + 1.915 * Math.sin(rad(g)) + 0.020 * Math.sin(rad(2 * g)), 360);
        double e = 23.439 - 0.00000036 * d;
        double ra = fix(deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(l)), Math.cos(rad(l)))) / 15, 24);
        return new double[]{deg(Math.asin(Math.sin(rad(e)) * Math.sin(rad(l)))), q / 15 - ra};
    }

    /**
     * المواقيت الستة (الفجر، الشروق، الظهر، العصر، المغرب، العشاء) بالمللي ثانية لليوم المحلي اللي فيه dayMs
     * (حسب منطقة الجهاز). NaN = ما فيش وقت (عروض قطبية).
     */
    public static long[] times(double lat, double lon, String country, long dayMs) {
        Calendar c = Calendar.getInstance(TimeZone.getDefault());
        c.setTimeInMillis(dayMs);
        int y = c.get(Calendar.YEAR), m = c.get(Calendar.MONTH) + 1, d = c.get(Calendar.DAY_OF_MONTH);
        // نفس التاريخ المحلي كبداية يوم UTC (مش منتصف الليل المحلي + فرق الظهر): يوم تغيير الساعة الصيفية يبقى مضبوط
        Calendar u = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        u.clear(); u.set(y, m - 1, d);
        long utc0 = u.getTimeInMillis();
        country = code(country);
        double fajrAngle = 18, ishaAngle = 17, ishaAfter = 0;
        if ("LY".equalsIgnoreCase(country) || "EG".equalsIgnoreCase(country)) { fajrAngle = 19.5; ishaAngle = 17.5; }
        else if ("SA".equalsIgnoreCase(country)) { fajrAngle = 18.5; ishaAfter = 90; }
        int yy = m <= 2 ? y - 1 : y, mm = m <= 2 ? m + 12 : m;
        int a = yy / 100, b = 2 - a + a / 4;
        double jd = Math.floor(365.25 * (yy + 4716)) + Math.floor(30.6001 * (mm + 1)) + d + b - 1524.5 - lon / (15 * 24);
        double[] t = {5 / 24.0, 6 / 24.0, 12 / 24.0, 13 / 24.0, 18 / 24.0, 18 / 24.0};
        for (int i = 0; i < 2; i++) {
            t = new double[]{
                    angle(jd, lat, fajrAngle, t[0], true) / 24, angle(jd, lat, 0.833, t[1], true) / 24, noon(jd, t[2]) / 24,
                    asr(jd, lat, t[3]) / 24, angle(jd, lat, 0.833, t[4], false) / 24, angle(jd, lat, ishaAngle, t[5], false) / 24};
        }
        long[] out = new long[6];
        for (int i = 0; i < 6; i++) {
            double utcHours = t[i] * 24 - lon / 15;
            if (Double.isNaN(utcHours)) { out[i] = Long.MIN_VALUE; continue; }
            // ساعات UTC من بداية اليوم → وقت فعلي؛ الظهر دقيقة بعد الزوال. تقريب واحد لأقرب دقيقة (نفس JS)
            double ms = utc0 + utcHours * 3600_000.0 + (i == 2 ? 60_000 : 0);
            out[i] = Math.round(ms / 60_000.0) * 60_000L;
        }
        if (ishaAfter > 0 && out[4] != Long.MIN_VALUE) out[5] = out[4] + Math.round(ishaAfter * 60_000L);
        return out;
    }

    /** رمز الدولة؛ مدينة محفوظة من نسخة قديمة فيها اسم الدولة («Libya») من رد ipapi المجاني */
    static String code(String country) {
        String c = country == null ? "" : country.trim();
        if (c.length() == 2) return c.toUpperCase(Locale.US);
        switch (c.toLowerCase(Locale.US)) {
            case "libya": return "LY";
            case "egypt": return "EG";
            case "saudi arabia": return "SA";
            default: return c;
        }
    }

    /** نفس الساعة بعد/قبل days أيام بالتقويم (مش 24 ساعة ثابتة: أيام تغيير الساعة) */
    static long shift(long ms, int days) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(ms);
        c.add(Calendar.DAY_OF_MONTH, days);
        return c.getTimeInMillis();
    }

    /** {رقم الصلاة، وقتها} لأول أذان بعد now (اليوم أو بكرة)، أو null لو ما فيش (عروض قطبية) */
    static long[] next(double lat, double lon, String country, long now) {
        for (int day = 0; day < 2; day++) {
            long[] t = times(lat, lon, country, shift(now, day));
            for (int i : ADHAN) if (t[i] != Long.MIN_VALUE && t[i] > now) return new long[]{i, t[i]};
        }
        return null;
    }

    private static double noon(double jd, double t) { return fix(12 - sun(jd + t)[1], 24); }

    private static double angle(double jd, double lat, double a, double t, boolean before) {
        double decl = sun(jd + t)[0];
        double v = (-Math.sin(rad(a)) - Math.sin(rad(decl)) * Math.sin(rad(lat))) / (Math.cos(rad(decl)) * Math.cos(rad(lat)));
        if (v < -1 || v > 1) return Double.NaN;
        double h = deg(Math.acos(v)) / 15;
        return noon(jd, t) + (before ? -h : h);
    }

    private static double asr(double jd, double lat, double t) {
        double decl = sun(jd + t)[0];
        return angle(jd, lat, -deg(Math.atan(1 / (1 + Math.tan(rad(Math.abs(lat - decl)))))), t, false);
    }

    /** مواقيت مدينة الطقس المحفوظة، أو null لو ما فيش مدينة */
    static long[] today(Activity a, long now) {
        JSONObject c = city(a);
        if (c == null) return null;
        return times(c.optDouble("lat"), c.optDouble("lon"), c.optString("country"), now);
    }

    static JSONObject city(android.content.Context a) {
        try {
            JSONObject c = new JSONObject(a.getSharedPreferences("player-weather", 0).getString("city", ""));
            double lat = c.optDouble("lat", 999), lon = c.optDouble("lon", 999);
            return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? c : null;
        } catch (Exception e) { return null; }
    }

    /** نوع التنبيه: takbir (افتراضي) / text / off */
    static String mode(android.content.Context a) {
        return a.getSharedPreferences("player-weather", 0).getString("adhan", "takbir");
    }

    static void setMode(android.content.Context a, String m) {
        a.getSharedPreferences("player-weather", 0).edit().putString("adhan", m).apply();
    }

    // ------------------------------------------------------------------ التنبيهات داخل المشغل
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static WeakReference<Activity> current = new WeakReference<>(null);
    /** شاشة الفيديو تخفّض صوت الفيلم وقت التكبير وترجّعه بعده */
    public static volatile Consumer<Boolean> ducker;
    private static MediaPlayer takbir;
    private static WeakReference<View> shown = new WeakReference<>(null);
    private static final Runnable TICK = new Runnable() {
        @Override public void run() {
            UI.removeCallbacks(this);
            Activity a = current.get();
            if (a == null) return;
            try { check(a); } catch (Throwable t) { android.util.Log.w("Prayer", "check failed", t); }
            UI.postDelayed(this, 15_000L);
        }
    };

    /** من onResume لكل شاشات المشغل (والفيديو) */
    public static void attach(Activity a) {
        String n = a.getClass().getSimpleName();
        if (n.contains("Intro")) return;
        current = new WeakReference<>(a);
        UI.postDelayed(TICK, 1500);
    }

    /** من onPause */
    public static void detach(Activity a) {
        if (current.get() == a) { current = new WeakReference<>(null); UI.removeCallbacks(TICK); }
        // طلع من البرنامج (مش تنقل بين شاشتين): التكبير يوقف
        UI.postDelayed(() -> { if (current.get() == null) stopTakbir(); }, 1500);
    }

    private static void check(Activity a) {
        if (a.isFinishing() || a.isDestroyed()) return;
        if (android.os.Build.VERSION.SDK_INT >= 24 && a.isInPictureInPictureMode()) return; // النافذة الصغيرة ما تتسعش
        String mode = mode(a);
        if ("off".equals(mode)) return;
        long now = System.currentTimeMillis();
        JSONObject c = city(a);
        if (c == null) return;
        SharedPreferences seen = a.getSharedPreferences("prayer-alerts", 0);
        SimpleDateFormat fmt = new SimpleDateFormat("yyyyMMdd", Locale.US);
        boolean en = Lang.isEnglish(a);
        // أمس واليوم وبكرة: عشاء بعد نص الليل (عروض عالية صيفاً) وفجر قريب من منتصف الليل ما يضيعوش
        for (int off = -1; off <= 1; off++) {
            long dayMs = shift(now, off);
            long[] t = times(c.optDouble("lat"), c.optDouble("lon"), c.optString("country"), dayMs);
            String day = fmt.format(new Date(dayMs));
            for (int i : ADHAN) {
                if (t[i] == Long.MIN_VALUE) continue;
                for (int kind = 0; kind < 2; kind++) {
                    long at = kind == 0 ? t[i] - PRE_MS : t[i];
                    // نافذة 3 دقايق (دقيقتين للأذان): اللي فتح البرنامج بعد الوقت بكثير ما يطلعلوش تنبيه قديم
                    if (now < at || now >= at + (kind == 0 ? 180_000L : 120_000L)) continue;
                    String key = day + "." + i + "." + kind;
                    if (seen.getBoolean(key, false)) continue;
                    // كل مفاتيح اليوم تتخلى (تداخل نافذتين ما يرجّعش تنبيه قديم)؛ القديم أكثر من يومين ينمسح
                    SharedPreferences.Editor e = seen.edit();
                    String keep = fmt.format(new Date(shift(now, -2)));
                    for (String k : seen.getAll().keySet()) if (k.length() < 8 || k.substring(0, 8).compareTo(keep) < 0) e.remove(k);
                    e.putBoolean(key, true).putBoolean(day + "." + i + ".0", true).apply();
                    String name = en ? EN[i] : AR[i];
                    long left = Math.max(1, (t[i] - now + 59_999L) / 60_000L);
                    String text = kind == 0
                            ? (en ? left + " minutes until the " + name + " adhan" : "باقي " + left + " دقيقة على أذان " + name)
                            : (en ? "It is time for the " + name + " adhan" : "حان موعد أذان " + name);
                    show(a, text);
                    // التكبير في أول دقيقة بس: ما يطلعش متأخر
                    if (kind == 1 && "takbir".equals(mode) && now < t[i] + 60_000L) playTakbir(a);
                    return;
                }
            }
        }
    }

    private static void show(Activity a, String text) {
        // فوق أي نافذة منبثقة مفتوحة (لوحة الطقس/الثيمات)، مش خلفها
        View old = shown.get();
        if (old != null && old.getParent() instanceof ViewGroup) ((ViewGroup) old.getParent()).removeView(old);
        ViewGroup root = (ViewGroup) Ui.topWindow(a).getDecorView();
        float dp = a.getResources().getDisplayMetrics().density;
        TextView v = new TextView(a);
        v.setTag("mz-prayer");
        shown = new WeakReference<>(v);
        v.setText("🕌  " + text);
        v.setTextColor(Color.WHITE);
        v.setTextSize(TypedValue.COMPLEX_UNIT_PX, 22 * dp);
        Ui.font(v, R.font.tajawal_extrabold);
        v.setGravity(Gravity.CENTER);
        v.setTextDirection(Lang.isEnglish(a) ? View.TEXT_DIRECTION_LTR : View.TEXT_DIRECTION_RTL);
        int ph = Math.round(28 * dp), pv = Math.round(14 * dp);
        v.setPadding(ph, pv, ph, pv);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[]{0xF20B5D3B, 0xF2127A4E});
        bg.setCornerRadius(40 * dp);
        bg.setStroke(Math.round(1.5f * dp), 0x8CFFFFFF);
        v.setBackground(bg);
        v.setElevation(12 * dp);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        p.topMargin = Math.round(28 * dp);
        root.addView(v, p);
        v.setAlpha(0f);
        v.setTranslationY(-20 * dp);
        v.animate().alpha(1f).translationY(0).setDuration(260).start();
        // 5 ثواني بالضبط على الشاشة، ثم يختفي وحده
        v.postDelayed(() -> v.animate().alpha(0f).setDuration(260).withEndAction(() -> {
            if (v.getParent() == root) root.removeView(v);
        }).start(), 5000);
    }

    private static final Runnable STOP = Prayer::stopTakbir;

    private static void playTakbir(Activity a) {
        stopTakbir();
        try {
            MediaPlayer mp = MediaPlayer.create(a.getApplicationContext(), R.raw.mz_takbir,
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(), 0);
            if (mp == null) return;
            takbir = mp;
            Consumer<Boolean> d = ducker;
            if (d != null) d.accept(true); // صوت الفيلم ينزل وقت التكبير
            mp.setOnCompletionListener(x -> stopTakbir());
            mp.setOnErrorListener((x, w, e) -> { stopTakbir(); return true; });
            mp.start();
            UI.postDelayed(STOP, 15_000L); // احتياط لو ما جاش completion: الصوت ما يتعلقش منخفض
        } catch (Throwable t) { stopTakbir(); }
    }

    /** على الـmain thread دايماً (MediaPlayer callbacks و Handler). يرجّع صوت الفيلم بس لو كان فيه تكبير شغال */
    static void stopTakbir() {
        UI.removeCallbacks(STOP);
        MediaPlayer mp = takbir;
        takbir = null;
        if (mp == null) return;
        try { mp.release(); } catch (Throwable ignored) {}
        Consumer<Boolean> d = ducker;
        if (d != null) d.accept(false);
    }
}
