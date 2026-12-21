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
import java.util.function.Consumer;

/**
 * مواقيت الصلاة لموقع الزبون (مدينة الطقس)، وتنبيهات داخل المشغل فقط: قبل الأذان بربع ساعة ووقت الأذان.
 * الحساب نفسه في PrayerCalc (ليبيا: جداول الأوقاف الرسمية، برّا ليبيا: طريقة كل دولة)، طبق الأصل من player-extras.js.
 */
public final class Prayer {
    private Prayer() {}

    static final String[] AR = {"الفجر", "الشروق", "الظهر", "العصر", "المغرب", "العشاء"};
    static final String[] EN = {"Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"};
    /** الصلوات اللي لها أذان (الشروق لا) */
    static final int[] ADHAN = PrayerCalc.ADHAN;
    static final long PRE_MS = 15 * 60_000L;

    // ------------------------------------------------------------------ الحساب (PrayerCalc)
    private static volatile PrayerCalc.LyData ly;
    private static volatile boolean lyFailed;

    /** جداول ليبيا من assets (مرة وحدة، حوالي 270 كيلو). لو فشلت نرجعو للحساب الفلكي بدل ما تختفي المواقيت */
    static PrayerCalc.LyData ly(android.content.Context a) {
        PrayerCalc.LyData d = ly;
        if (d != null || lyFailed || a == null) return d;
        synchronized (Prayer.class) {
            if (ly == null && !lyFailed) {
                try (java.io.Reader r = new java.io.InputStreamReader(a.getApplicationContext().getAssets().open("prayer-ly.txt"), java.nio.charset.StandardCharsets.UTF_8)) {
                    ly = PrayerCalc.parse(r);
                } catch (Throwable t) {
                    lyFailed = true;
                    android.util.Log.w("Prayer", "Libya table failed", t);
                }
            }
            return ly;
        }
    }

    private static boolean libya(JSONObject c) { return "LY".equals(PrayerCalc.code(c.optString("country"))); }

    /** المواقيت الستة ليوم المدينة ymd (NONE = ما فيش، عروض قطبية) */
    static long[] times(android.content.Context a, JSONObject c, int[] ymd) {
        return PrayerCalc.times(libya(c) ? ly(a) : null, c.optDouble("lat"), c.optDouble("lon"), c.optString("country"), c.optString("zone"), ymd);
    }

    /** مواقيت اليوم بتاريخ المدينة */
    static long[] today(android.content.Context a, JSONObject c, long now) {
        return times(a, c, PrayerCalc.cityDay(c.optString("zone"), now));
    }

    /** {رقم الصلاة، وقتها} لأول أذان بعد now، أو null */
    static long[] next(android.content.Context a, JSONObject c, long now) {
        return PrayerCalc.next(libya(c) ? ly(a) : null, c.optDouble("lat"), c.optDouble("lon"), c.optString("country"), c.optString("zone"), now);
    }

    /** مرجع المواقيت المعروض تحتها (ليبيا: اسم المدينة اللي جدولها مستعمل، والنسب كامل حسب رخصة CC BY 4.0) */
    static String source(android.content.Context a, JSONObject c, boolean en) {
        PrayerCalc.LyData d = libya(c) ? ly(a) : null;
        if (d != null) {
            String[] n = d.names.get(PrayerCalc.nearest(d, c.optDouble("lat"), c.optDouble("lon")));
            return en ? "Times for " + n[2] + " from the Libyan General Authority of Awqaf and Islamic Affairs, via Dhikr · dhikr.ly/prayer-times, CC BY 4.0 (creativecommons.org/licenses/by/4.0). Reformatted, times unchanged."
                    : "مواقيت " + n[1] + " من الهيئة العامة للأوقاف والشؤون الإسلامية، عن موقع «ذكر»، أُعيد تنسيقها بدون تغيير المواقيت · dhikr.ly/prayer-times · CC BY 4.0 creativecommons.org/licenses/by/4.0";
        }
        PrayerCalc.Method m = PrayerCalc.methodOf(c.optString("country"));
        return en ? "Calculated with the " + m.en + " method" : "محسوبة بطريقة " + m.ar;
    }

    /**
     * المكان في مفتاح التنبيه: تبديل المدينة في نفس اليوم ما يمنعش أذان المدينة الجديدة. ليبيا = اسم جدول الأوقاف،
     * وغيرها خانة عشرية وحدة (حوالي 11 كم)، باش تحديث بسيط لموقع الجهاز ما يعاودش نفس التكبير
     */
    static String place(android.content.Context a, JSONObject c) {
        PrayerCalc.LyData d = libya(c) ? ly(a) : null;
        if (d != null) return d.names.get(PrayerCalc.nearest(d, c.optDouble("lat"), c.optDouble("lon")))[0];
        return Math.round(c.optDouble("lat") * 10) / 10d + "," + Math.round(c.optDouble("lon") * 10) / 10d;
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
        if (ly == null && !lyFailed) { // الجدول يتحمّل في الخلفية قبل ما تحتاجه الشاشة
            android.content.Context app = a.getApplicationContext();
            new Thread(() -> ly(app), "prayer-ly").start();
        }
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
        boolean en = Lang.isEnglish(a);
        int[] today = PrayerCalc.cityDay(c.optString("zone"), now);
        // أمس واليوم وبكرة (بتاريخ المدينة): عشاء بعد نص الليل (عروض عالية صيفاً) وفجر قريب من منتصف الليل ما يضيعوش
        for (int off = -1; off <= 1; off++) {
            int[] ymd = PrayerCalc.addDay(today, off);
            long[] t = times(a, c, ymd);
            String day = PrayerCalc.ymdKey(ymd);
            for (int i : ADHAN) {
                if (t[i] == Long.MIN_VALUE) continue;
                for (int kind = 0; kind < 2; kind++) {
                    long at = kind == 0 ? t[i] - PRE_MS : t[i];
                    // نافذة 3 دقايق (دقيقتين للأذان): اللي فتح البرنامج بعد الوقت بكثير ما يطلعلوش تنبيه قديم
                    if (now < at || now >= at + (kind == 0 ? 180_000L : 120_000L)) continue;
                    String where = "." + place(a, c);
                    String key = day + "." + i + "." + kind + where;
                    if (seen.getBoolean(key, false)) continue;
                    // كل مفاتيح اليوم تتخلى (تداخل نافذتين ما يرجّعش تنبيه قديم)؛ القديم أكثر من يومين ينمسح
                    SharedPreferences.Editor e = seen.edit();
                    String keep = PrayerCalc.ymdKey(PrayerCalc.addDay(today, -2));
                    for (String k : seen.getAll().keySet()) if (k.length() < 8 || k.substring(0, 8).compareTo(keep) < 0) e.remove(k);
                    e.putBoolean(key, true).putBoolean(day + "." + i + ".0" + where, true).apply();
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
