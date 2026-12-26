package com.almezo.servers.nat;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.Html;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * صندوق التحديث داخل المشغل الأصلي (أندرويد)، مطابق لصندوق الموقع (showInAppUpdateBanner في app-bridge.js):
 * نفس النصوص، والتنزيل داخل التطبيق بشريط تقدم (نسبة وحجم وسرعة، إيقاف واستئناف)، ثم فتح شاشة التثبيت
 * تلقائياً. نفس ملف التنزيل ومساره (ALmEz0.apk في مجلد التنزيلات الخاص بالتطبيق) ونفس شرط الرابط الموثوق.
 */
public final class UpdateDialog {

    private static final String[] SOURCES = {
            "https://almezo.store/version.json",
            "https://raw.githubusercontent.com/almezo/ALmEz0-Downloads/main/version.json"
    };
    private static final String DEFAULT_APK = "https://github.com/almezo/ALmEz0-Downloads/releases/latest/download/ALmEz0.apk";
    private static final long CHECK_GAP_MS = 30 * 60 * 1000L;

    private static long lastCheckAt = 0L;
    private static Dialog showing;
    private static String dismissedVersion = "";

    // حالة التنزيل
    private static volatile boolean dlRunning, dlPaused, dlCancelled;
    /** يزيد مع الإلغاء: طلب تنزيل مؤجَّل (500ms) من قبل الإلغاء ما يبداش التنزيل من جديد */
    private static volatile int dlGen;

    private UpdateDialog() { }

    /** يُنادى من onResume للشاشة الرئيسية للمشغل: فحص كل 30 دقيقة، والإجباري يُعاد عرضه عند كل عودة. */
    public static void check(final Activity a) {
        if (a == null || a.isFinishing()) return;
        if (boxOpen()) return;
        long now = System.currentTimeMillis();
        if (lastCheckAt != 0L && now - lastCheckAt < CHECK_GAP_MS) return;
        lastCheckAt = now;
        // الفحص شغّال: جولة المشغل تستنى نتيجته (لو فيه تحديث، صندوقه يطلع قبلها)
        checkInFlight = true;
        final Handler ui = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            try {
                JSONObject info = fetchInfo();
                if (info == null) { lastCheckAt = 0L; ui.post(() -> checkInFlight = false); return; }
                final JSONObject fi = info;
                final boolean tester = isBetaTester(a, info.optJSONObject("beta"));  // PBKDF2 خارج خيط الواجهة
                ui.post(() -> {
                    try { if (!a.isFinishing()) evaluate(a, fi, tester); }
                    finally { checkInFlight = false; }
                });
            } catch (Throwable t) {
                ui.post(() -> checkInFlight = false);
            }
        }, "update-check").start();
    }

    /** التثبيت ما كملش والصندوق مسكّر: فحص جديد أول ما يرجع للشاشة الرئيسية، باش الصندوق يطلع مرة ثانية. */
    static void recheckSoon() {
        lastCheckAt = 0L;
    }

    /** ملف الإصدار (version.json) من أول مصدر يرد، أو null. يُنادى خارج خيط الواجهة. */
    private static JSONObject fetchInfo() {
        String[] sources = SOURCES;
        try {  // نسخة التطوير وحدها: ملف الإصدار من سيرفر الاختبار (DebugServers في مجلد debug فقط)
            Object u = Class.forName("com.almezo.servers.nat.DebugServers").getMethod("versionUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) sources = new String[]{(String) u};
        } catch (Throwable ignored) { }
        for (String src : sources) {
            try {
                byte[] b = Xtream.httpGet(src + "?t=" + System.currentTimeMillis());
                JSONObject o = new JSONObject(new String(b, StandardCharsets.UTF_8));
                if (o.has("version")) return o;
            } catch (Throwable ignored) { }
        }
        return null;
    }

    // ------------------------------------------------------------------ «تم تحديث الميزو بنجاح» (نفس صندوق الكمبيوتر)

    private static final String SEEN_PREFS = "almezo_update_seen";
    private static boolean welcomeBusy = false;

    /** «تم تحديث الميزو» يتجهز (يستنى النت) أو صندوق تحديث مفتوح: جولة المشغل تستنى. */
    private static volatile boolean checkInFlight = false;
    static boolean busy() {
        return welcomeBusy || checkInFlight || boxOpen();
    }

    /**
     * الصندوق مفتوح فعلاً. لو النظام سكّر الشاشة الرئيسية وهو مفتوح (ذاكرة قليلة في البوكسات، نافذة من الجهاز،
     * تبديل حساب) كان showing يبقى «مفتوح» للأبد ما دام البرنامج شغال: الصندوق ما يرجعش يطلع في المشغل حتى بعد
     * الخروج والدخول، والرسائل تترسم فيه فما تبانش. توا نعتبروه مسكّر ونفحصو من جديد فوراً.
     */
    private static boolean boxOpen() {
        if (showing == null) return false;
        if (Ui.dialogLive(showing)) return true;
        dropStale();
        return false;
    }

    private static void dropStale() {
        Dialog d = showing;
        showing = null;
        lastCheckAt = 0L;
        if (dlRunning) { dlPaused = true; dlGen++; }  // التنزيل يوقف ويكمّل من نفس المكان في الصندوق الجديد
        try { if (d != null) d.dismiss(); } catch (Throwable ignored) { }
    }

    /** الشاشة الرئيسية تتسكر (onDestroy): الصندوق اللي فوقها يتسكر معاها ويرجع يطلع في الشاشة الجديدة. */
    public static void hostDestroyed(Activity a) {
        if (showing == null || a == null) return;
        Activity owner = null;
        android.content.Context c = showing.getContext();
        while (c instanceof android.content.ContextWrapper) {
            if (c instanceof Activity) { owner = (Activity) c; break; }
            c = ((android.content.ContextWrapper) c).getBaseContext();
        }
        if (owner == a) dropStale();
    }

    /**
     * أول فتح للشاشة الرئيسية بعد تثبيت نسخة أحدث: صندوق «تم تحديث الميزو بنجاح» مع «ما الجديد»، مرة واحدة.
     * يعمل مهما كانت طريقة التحديث (من داخل المشغل، من الموقع، أو تثبيت يدوي). التثبيت الجديد لا يُعرض له شيء.
     * يرجع true إن كان سيعرضه، فيُؤجَّل فحص التحديثات لهذه المرة (لا صندوقان فوق بعض).
     * ملاحظة: صفحة الموقع في أندرويد مخفية خلف المشغل، فهي لا تعرض صندوقها (showsUpdateNotice في MainActivity).
     */
    public static boolean showUpdatedIfNeeded(final Activity a) {
        if (welcomeBusy) return true;
        if (a == null || a.isFinishing()) return false;
        ApkInstaller.clearUpdatedNotice(a);
        final String name;
        final long code;
        final boolean recentUpdate;
        try {
            android.content.pm.PackageInfo pi = a.getPackageManager().getPackageInfo(a.getPackageName(), 0);
            name = pi.versionName == null ? "" : pi.versionName;
            code = versionCodeOf(pi);
            // أول نسخة فيها الميزة: لا سجل سابق، فنعرف التحديث من وقت تثبيت الحزمة (تحديث خلال آخر 7 أيام)
            recentUpdate = pi.lastUpdateTime - pi.firstInstallTime > 60_000L
                    && System.currentTimeMillis() - pi.lastUpdateTime < 7L * 24 * 60 * 60 * 1000;
        } catch (Throwable t) {
            return false;
        }
        final android.content.SharedPreferences p = a.getSharedPreferences(SEEN_PREFS, android.content.Context.MODE_PRIVATE);
        long seen = p.getLong("seen_code", -1L);
        boolean show = seen >= 0 ? code > seen : recentUpdate;
        if (!show) {
            if (seen != code) p.edit().putLong("seen_code", code).apply();
            return false;
        }
        welcomeBusy = true;
        // التحديث تم: ملف التنزيل (حوالي 20 ميجا) ما عادش له لزوم، والبوكسات مساحتها قليلة. كان يتمسح بس من
        // صفحة الموقع (takeUpdateResult)، والمشغل الأصلي يفتح بدونها فالملف يقعد للأبد
        if (!dlRunning) ApkInstaller.deleteDownloads(a);
        final String saved = name.equals(p.getString("pend_ver", "")) ? p.getString("pend_notes", "") : "";
        new Thread(() -> {
            String notes = notesFor(fetchInfo(), name);
            if (notes.trim().isEmpty()) notes = saved;  // بلا نت: ما حفظناه عند بدء التنزيل
            final String fn = notes;
            new Handler(Looper.getMainLooper()).post(() -> {
                welcomeBusy = false;
                if (a.isFinishing() || a.isDestroyed()) return;  // يُعاد المحاولة عند الرجوع للشاشة
                // شاشة البداية والعميل فتح المشغل منها: لا يُعرض خلفه، بل في رئيسية المشغل
                if (a instanceof com.almezo.servers.MainActivity && !a.hasWindowFocus()) return;
                p.edit().putLong("seen_code", code).remove("pend_ver").remove("pend_notes").apply();
                showUpdated(a, name, fn);
            });
        }, "update-welcome").start();
        return true;
    }

    /** «ما الجديد» للنسخة المثبتة: من قسم المجرّبين إن كانت نسختهم، وإلا من قسم أندرويد أو العام. */
    private static String notesFor(JSONObject info, String ver) {
        if (info == null || ver == null || ver.isEmpty()) return "";
        JSONObject beta = info.optJSONObject("beta");
        if (beta != null && beta.has("notes") && compare(beta.optString("version", "0"), ver) == 0) return beta.optString("notes", "");
        JSONObject and = info.optJSONObject("android");
        if (and != null && and.has("notes") && compare(and.optString("version", "0"), ver) == 0) return and.optString("notes", "");
        if (compare(info.optString("version", "0"), ver) == 0) return info.optString("notes", "");
        return "";
    }

    @SuppressWarnings("deprecation")
    private static long versionCodeOf(android.content.pm.PackageInfo pi) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pi.getLongVersionCode() : pi.versionCode;
    }

    private static void showUpdated(final Activity a, String version, String notes) {
        if (boxOpen()) return;
        final float dp = a.getResources().getDisplayMetrics().density;
        final Dialog d = new NatDialog(a);
        d.setCancelable(true);
        d.setCanceledOnTouchOutside(false);

        FrameLayout frame = new FrameLayout(a) {
            @Override
            protected void onMeasure(int widthSpec, int heightSpec) {
                int cap = Ui.screenH(a) - Math.round(28 * dp);
                int size = View.MeasureSpec.getSize(heightSpec);
                int lim = View.MeasureSpec.getMode(heightSpec) == View.MeasureSpec.UNSPECIFIED ? cap : Math.min(size, cap);
                super.onMeasure(widthSpec, View.MeasureSpec.makeMeasureSpec(Math.max(lim, Math.round(200 * dp)), View.MeasureSpec.AT_MOST));
            }
        };
        final boolean shortScreen = Ui.screenH(a) / dp < 600;
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setLayoutDirection(Lang.isEnglish(a) ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        int p = Math.round((shortScreen ? 20 : 26) * dp);
        box.setPadding(p, Math.round((shortScreen ? 16 : 24) * dp), p, Math.round((shortScreen ? 16 : 24) * dp));
        box.setBackground(round(0xFF111723, 24 * dp, Math.round(1.5f * dp), 0x6622C55E));
        frame.addView(box);

        TextView badge = new TextView(a);
        badge.setText("✅  v" + version);
        badge.setTextColor(0xFF4ADE80);
        badge.setTextSize(13);
        badge.setTypeface(badge.getTypeface(), Typeface.BOLD);
        int bp = Math.round(14 * dp);
        badge.setPadding(bp, Math.round(5 * dp), bp, Math.round(5 * dp));
        badge.setBackground(round(0x2622C55E, 20 * dp, Math.round(1 * dp), 0x6622C55E));
        box.addView(badge, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView title = text(a, "🎉 تم تحديث الميزو بنجاح", 21, 0xFFFFFFFF, true);
        title.setPadding(0, Math.round(12 * dp), 0, Math.round(4 * dp));
        box.addView(title);

        TextView desc = text(a, "", 14.5f, 0xFFCBD5E1, false);
        desc.setText(Html.fromHtml("أنت تستخدم الآن النسخة <b>v" + escHtml(version) + "</b>"));
        box.addView(desc);

        final android.widget.ScrollView mid = new android.widget.ScrollView(a);
        mid.setVerticalFadingEdgeEnabled(true);
        mid.setFadingEdgeLength(Math.round(22 * dp));
        mid.setScrollbarFadingEnabled(false);
        mid.setFocusable(false);
        if (notes != null && !notes.trim().isEmpty()) {
            LinearLayout nb = new LinearLayout(a);
            nb.setOrientation(LinearLayout.VERTICAL);
            int np = Math.round(14 * dp);
            nb.setPadding(np, Math.round(10 * dp), np, Math.round(12 * dp));
            nb.setBackground(round(0x0DFFFFFF, 14 * dp, Math.round(1 * dp), 0x1AFFFFFF));
            TextView nt = text(a, "✨  ما الجديد", 14, 0xFFFBBF24, true);
            nt.setGravity(Gravity.START);
            nb.addView(nt);
            // كل ميزة في سطرها: أسهل للقراءة من فقرة واحدة طويلة
            TextView nv = text(a, notes.trim().replace(" • ", "\n• "), 14, 0xFFE2E8F0, false);
            nv.setGravity(Gravity.START);
            nv.setLineSpacing(0, 1.2f);
            nv.setPadding(0, Math.round(6 * dp), 0, 0);
            nb.addView(nv);
            mid.addView(nb, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            LinearLayout.LayoutParams mlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
            mlp.topMargin = Math.round(14 * dp);
            box.addView(mid, mlp);
        }

        final TextView ok = button(a, "متابعة", 0xFF16A34A, dp);
        box.addView(ok, btnLp(dp, 52, shortScreen ? 12 : 18));
        ok.setOnClickListener(v -> d.dismiss());

        // الريموت: فوق/تحت على زر «متابعة» تمرّر «ما الجديد»
        ((NatDialog) d).setKeyInterceptor(ev -> {
            int k = ev.getKeyCode();
            if (k != android.view.KeyEvent.KEYCODE_DPAD_UP && k != android.view.KeyEvent.KEYCODE_DPAD_DOWN) return false;
            int dir = k == android.view.KeyEvent.KEYCODE_DPAD_DOWN ? 1 : -1;
            if (mid.getParent() == null || !mid.canScrollVertically(dir)) return false;
            if (ev.getAction() == android.view.KeyEvent.ACTION_DOWN) mid.smoothScrollBy(0, dir * Math.round(mid.getHeight() * 0.6f));
            return true;
        });

        d.setContentView(frame);
        if (d.getWindow() != null) {
            int maxW = Ui.screenW(a) - Math.round(24 * dp);
            d.getWindow().setLayout(Math.min(Math.round(520 * dp), maxW), ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        d.setOnDismissListener(x -> { if (showing == d) showing = null; });
        showing = d;
        d.show();
        ok.requestFocus();
    }

    private static String escHtml(String s) {
        return android.text.TextUtils.htmlEncode(s == null ? "" : s);
    }

    private static void evaluate(Activity a, JSONObject info, boolean tester) {
        String installed;
        try { installed = a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName; }
        catch (Throwable t) { return; }
        JSONObject and = info.optJSONObject("android");
        String latest = and != null && and.has("version") ? and.optString("version") : info.optString("version");
        String minSup = and != null && and.has("minSupportedVersion") ? and.optString("minSupportedVersion") : info.optString("minSupportedVersion", "1.0.0");
        String notes = and != null && and.has("notes") ? and.optString("notes") : info.optString("notes", "");
        JSONObject urls = info.optJSONObject("downloadUrls");
        // النسخة التجريبية: للمجرّبين فقط، واختيارية دائماً، وبرابط تحميلها الخاص
        JSONObject beta = info.optJSONObject("beta");
        boolean isBeta = false;
        if (tester && beta != null) {
            String bv = beta.optString("version", "");
            if (!bv.isEmpty() && compare(bv, latest) > 0 && compare(bv, installed) > 0) {
                isBeta = true;
                latest = bv;
                if (beta.has("notes")) notes = beta.optString("notes");
                if (beta.optJSONObject("downloadUrls") != null) urls = beta.optJSONObject("downloadUrls");
            }
        }
        if (compare(latest, installed) <= 0) return;
        boolean mandatory = !isBeta && (compare(minSup, installed) > 0 || info.optBoolean("mandatory", false)
                || (and != null && and.optBoolean("mandatory", false)));
        if (!mandatory && latest.equals(dismissedVersion)) return;
        String apk = urls != null ? urls.optString("android", DEFAULT_APK) : DEFAULT_APK;
        if (!isTrustedApkUrl(apk)) apk = DEFAULT_APK;
        show(a, latest, notes, apk, mandatory);
        if (mandatory) lastCheckAt = 0L;
    }

    // ------------------------------------------------------------------ الواجهة (نفس صندوق الموقع)

    private static void show(final Activity a, final String version, String notes, final String apk, final boolean mandatory) {
        final float dp = a.getResources().getDisplayMetrics().density;
        final Dialog d = new NatDialog(a);
        d.setCancelable(!mandatory);
        d.setCanceledOnTouchOutside(false);

        // الصندوق لا يتجاوز طول الشاشة أبداً: الوصف الطويل كان يدفع زر التحديث خارجها فلا يمكن
        // الوصول إليه. الوسط (الشرح + ما الجديد) يُمرَّر، والأزرار ثابتة في الأسفل ظاهرة دائماً.
        FrameLayout frame = new FrameLayout(a) {
            @Override
            protected void onMeasure(int widthSpec, int heightSpec) {
                int cap = Ui.screenH(a) - Math.round(28 * dp);
                int size = View.MeasureSpec.getSize(heightSpec);
                int lim = View.MeasureSpec.getMode(heightSpec) == View.MeasureSpec.UNSPECIFIED ? cap : Math.min(size, cap);
                super.onMeasure(widthSpec, View.MeasureSpec.makeMeasureSpec(Math.max(lim, Math.round(200 * dp)), View.MeasureSpec.AT_MOST));
            }
        };
        final boolean shortScreen = Ui.screenH(a) / dp < 600;
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setLayoutDirection(Lang.isEnglish(a) ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        int p = Math.round((shortScreen ? 20 : 26) * dp);
        box.setPadding(p, Math.round((shortScreen ? 16 : 24) * dp), p, Math.round((shortScreen ? 16 : 26) * dp));
        box.setBackground(round(0xFF111723, 24 * dp, Math.round(1.5f * dp), 0x33FFFFFF));
        frame.addView(box);

        // أيقونة السهم بتوهج
        TextView icon = new TextView(a);
        icon.setText("⬇");
        icon.setTextColor(0xFF4ADE80);
        icon.setTextSize(30);
        icon.setGravity(Gravity.CENTER);
        icon.setBackground(round(0x2622C55E, 40 * dp, Math.round(2 * dp), 0x6622C55E));
        // الشاشات القصيرة (هاتف بالعرض / تلفاز): الأيقونة الكبيرة تأخذ مساحة الوصف والأزرار
        if (!shortScreen) box.addView(icon, new LinearLayout.LayoutParams(Math.round(72 * dp), Math.round(72 * dp)));

        // شارة النسخة
        TextView badge = new TextView(a);
        badge.setText(mandatory ? "🛡  تحديث إلزامي v" + version : "✨  تحديث جديد متاح v" + version);
        badge.setTextColor(mandatory ? 0xFFFCA5A5 : 0xFF4ADE80);
        badge.setTextSize(13);
        badge.setTypeface(badge.getTypeface(), Typeface.BOLD);
        int bp = Math.round(12 * dp);
        badge.setPadding(bp, Math.round(5 * dp), bp, Math.round(5 * dp));
        badge.setBackground(round(mandatory ? 0x26EF4444 : 0x2622C55E, 20 * dp, Math.round(1 * dp), mandatory ? 0x66EF4444 : 0x6622C55E));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.topMargin = Math.round((shortScreen ? 0 : 14) * dp);
        box.addView(badge, blp);

        TextView title = text(a, mandatory ? "يتوفر إصدار جديد ومطلوب للبرنامج" : "يتوفر إصدار جديد للبرنامج", 21, 0xFFFFFFFF, true);
        title.setPadding(0, Math.round(10 * dp), 0, Math.round(6 * dp));
        box.addView(title);

        // الوسط القابل للتمرير: ارتفاعه 0 بوزن 1، فيأخذ ما يلزمه إن اتسعت الشاشة، ويتقلص (ويُمرَّر)
        // إن لم تتسع، فتبقى الأزرار تحته داخل الشاشة
        final android.widget.ScrollView mid = new android.widget.ScrollView(a);
        mid.setFillViewport(false);
        mid.setVerticalFadingEdgeEnabled(true);
        mid.setFadingEdgeLength(Math.round(22 * dp));
        mid.setScrollbarFadingEnabled(false);
        mid.setFocusable(false);
        LinearLayout midBox = new LinearLayout(a);
        midBox.setOrientation(LinearLayout.VERTICAL);
        midBox.setGravity(Gravity.CENTER_HORIZONTAL);
        mid.addView(midBox, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        box.addView(mid, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        TextView desc = text(a, "", 14.5f, 0xFFCBD5E1, false);
        desc.setText(Html.fromHtml(mandatory
                ? "يجب تثبيت الإصدار الجديد <b>v" + version + "</b> للمتابعة، لضمان استقرار المشغل وتحديث السيرفرات وجودة البث."
                : "يتوفر الإصدار الجديد <b>v" + version + "</b> متضمناً تحسينات وميزات جديدة. يمكنك التحديث الآن أو الاستمرار في الاستخدام والتحديث لاحقاً."));
        midBox.addView(desc);

        if (notes != null && !notes.trim().isEmpty()) {
            LinearLayout nb = new LinearLayout(a);
            nb.setOrientation(LinearLayout.VERTICAL);
            int np = Math.round(14 * dp);
            nb.setPadding(np, Math.round(10 * dp), np, Math.round(10 * dp));
            nb.setBackground(round(0x0DFFFFFF, 14 * dp, Math.round(1 * dp), 0x1AFFFFFF));
            TextView nt = text(a, "☑  ما الجديد في هذا الإصدار", 13.5f, 0xFF94A3B8, true);
            nt.setGravity(Gravity.START);
            nb.addView(nt);
            TextView nv = text(a, notes, 14, 0xFFE2E8F0, false);
            nv.setGravity(Gravity.START);
            nv.setPadding(0, Math.round(4 * dp), 0, 0);
            nb.addView(nv);
            LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            nlp.topMargin = Math.round(14 * dp);
            midBox.addView(nb, nlp);
        }

        final TextView start = button(a, "⬇  تنزيل وتثبيت التحديث الآن", 0xFF16A34A, dp);
        box.addView(start, btnLp(dp, 52, shortScreen ? 12 : 18));

        final TextView later = button(a, "🕒  المتابعة والتحديث لاحقاً", 0x0FFFFFFF, dp);
        if (!mandatory) box.addView(later, btnLp(dp, 46, 10));

        // صندوق التقدم
        final LinearLayout prog = new LinearLayout(a);
        prog.setOrientation(LinearLayout.VERTICAL);
        prog.setVisibility(View.GONE);
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        final TextView status = text(a, "جاري تنزيل التحديث داخلياً...", 14, 0xFFE2E8F0, true);
        status.setGravity(Gravity.START);
        row.addView(status, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        final TextView pct = text(a, "0%", 15, 0xFF4ADE80, true);
        row.addView(pct);
        prog.addView(row);
        FrameLayout track = new FrameLayout(a);
        track.setBackground(round(0x1AFFFFFF, 6 * dp, 0, 0));
        final View fill = new View(a);
        fill.setBackground(round(0xFF22C55E, 6 * dp, 0, 0));
        track.addView(fill, new FrameLayout.LayoutParams(0, Math.round(10 * dp), Gravity.START));
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.round(10 * dp));
        tlp.topMargin = Math.round(8 * dp);
        prog.addView(track, tlp);
        LinearLayout sub = new LinearLayout(a);
        sub.setOrientation(LinearLayout.HORIZONTAL);
        sub.setGravity(Gravity.CENTER_VERTICAL);
        final TextView bytes = text(a, "جاري الاتصال بالسيرفر...", 12.5f, 0xFF94A3B8, false);
        bytes.setGravity(Gravity.START);
        sub.addView(bytes, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        final TextView pause = button(a, "⏸  إيقاف مؤقت", 0x14FFFFFF, dp);
        pause.setTextSize(13);
        sub.addView(pause, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, Math.round(34 * dp)));
        final TextView cancel = button(a, "✕  إلغاء", 0x14FFFFFF, dp);
        cancel.setTextSize(13);
        cancel.setTextColor(0xFFF87171);
        if (!mandatory) {
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, Math.round(34 * dp));
            clp.setMarginStart(Math.round(8 * dp));
            sub.addView(cancel, clp);
        }
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.topMargin = Math.round(8 * dp);
        prog.addView(sub, slp);
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        plp.topMargin = Math.round(18 * dp);
        box.addView(prog, plp);

        final TextView installNow = button(a, "📦  تثبيت الآن", 0xFF16A34A, dp);
        installNow.setVisibility(View.GONE);
        box.addView(installNow, btnLp(dp, 52, 12));
        // يظهر عند الحاجة فقط (لم تظهر شاشة التثبيت، أو فشل التثبيت): لا تثبيتان في نفس الوقت
        final TextView manual = button(a, "🛠  ثبّت يدوياً", 0x14FFFFFF, dp);
        manual.setVisibility(View.GONE);
        box.addView(manual, btnLp(dp, 46, 8));
        // «جاري التثبيت» بعد ما العميل يضغط «تحديث» في شاشة أندرويد: علامة تدور وكلام واضح لين البرنامج يتسكّر
        final LinearLayout working = new LinearLayout(a);
        working.setOrientation(LinearLayout.VERTICAL);
        working.setGravity(Gravity.CENTER_HORIZONTAL);
        working.setVisibility(View.GONE);
        int wp = Math.round(14 * dp);
        working.setPadding(wp, wp, wp, wp);
        working.setBackground(round(0x1422C55E, 16 * dp, Math.round(1 * dp), 0x5522C55E));
        // علامة تدور مرسومة بنفسنا: ProgressBar العادية ما تبانش في أندرويد 7 (البوكسات) بثيم الصندوق
        final View spin = new View(a) {
            final android.graphics.Paint pt = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            final android.graphics.RectF r = new android.graphics.RectF();
            @Override protected void onDraw(android.graphics.Canvas c) {
                float w = 4.5f * dp;
                pt.setStyle(android.graphics.Paint.Style.STROKE);
                pt.setStrokeWidth(w);
                pt.setStrokeCap(android.graphics.Paint.Cap.ROUND);
                r.set(w, w, getWidth() - w, getHeight() - w);
                pt.setColor(0x334ADE80);
                c.drawArc(r, 0, 360, false, pt);
                pt.setColor(0xFF4ADE80);
                c.drawArc(r, -90, 100, false, pt);
            }
        };
        android.view.animation.RotateAnimation turn = new android.view.animation.RotateAnimation(0, 360,
                android.view.animation.Animation.RELATIVE_TO_SELF, 0.5f, android.view.animation.Animation.RELATIVE_TO_SELF, 0.5f);
        turn.setDuration(900);
        turn.setRepeatCount(android.view.animation.Animation.INFINITE);
        turn.setInterpolator(new android.view.animation.LinearInterpolator());
        working.addView(spin, new LinearLayout.LayoutParams(Math.round(46 * dp), Math.round(46 * dp)));
        final TextView wTitle = text(a, "جاري تثبيت التحديث…", 18, 0xFFFFFFFF, true);
        wTitle.setPadding(0, Math.round(10 * dp), 0, Math.round(4 * dp));
        working.addView(wTitle);
        final TextView wText = text(a, "", 14, 0xFFCBD5E1, false);
        working.addView(wText);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        wlp.topMargin = Math.round(16 * dp);
        box.addView(working, wlp);

        // الملف وصل خربان: تنزيل جديد وحده مرة وحدة، وبعدها صندوق الخطأ (إعادة المحاولة / المتصفح)
        final Runnable[] redownload = {null};
        final String[] redoText = {ApkInstaller.REDOWNLOAD_TEXT};
        final ApkInstaller.Listener installState = (state, text) -> {
            boolean busy = ApkInstaller.STATE_WORKING.equals(state);
            working.setVisibility(busy ? View.VISIBLE : View.GONE);
            if (busy) spin.startAnimation(turn); else spin.clearAnimation();
            prog.setVisibility(busy ? View.GONE : View.VISIBLE);
            if (busy) {
                // رجع من غير ما نعرفوا لو وافق: ما نقولوش «جاري التثبيت» (ممكن ما ضغطش «تحديث»)
                wTitle.setText(ApkInstaller.LEFT_WAIT_TEXT.equals(text) ? "بانتظار نتيجة التثبيت…" : "جاري تثبيت التحديث…");
                wText.setText(text);
                d.setCancelable(false); // ما يتسكّرش بالرجوع وسط التثبيت
            } else {
                d.setCancelable(!mandatory);
            }
            status.setText(text);
            if (ApkInstaller.STATE_REDOWNLOAD.equals(state)) {
                installNow.setVisibility(View.GONE);
                manual.setVisibility(View.GONE);
                redoText[0] = text;
                if (redownload[0] != null) redownload[0].run();
                return;
            }
            boolean again = ApkInstaller.STATE_CANCELLED.equals(state) || ApkInstaller.STATE_FAILED.equals(state)
                    || ApkInstaller.STATE_SLOW.equals(state);
            boolean man = ApkInstaller.STATE_SLOW.equals(state) || ApkInstaller.STATE_FAILED.equals(state)
                    || ApkInstaller.STATE_MANUAL.equals(state);
            installNow.setVisibility(again ? View.VISIBLE : View.GONE);
            manual.setVisibility(man ? View.VISIBLE : View.GONE);
            if (again) installNow.requestFocus();
            else if (man) manual.requestFocus();
        };

        // صندوق الخطأ
        final LinearLayout err = new LinearLayout(a);
        err.setOrientation(LinearLayout.VERTICAL);
        err.setVisibility(View.GONE);
        final TextView em = text(a, "⚠  تعذر إكمال التنزيل التلقائي، يرجى التأكد من اتصال الإنترنت.", 13.5f, 0xFFFCA5A5, false);
        err.addView(em);
        final TextView retry = button(a, "↻  إعادة المحاولة", 0xFF16A34A, dp);
        err.addView(retry, btnLp(dp, 44, 10));
        final TextView browser = button(a, "🌐  تنزيل عبر المتصفح", 0x14FFFFFF, dp);
        err.addView(browser, btnLp(dp, 44, 8));
        LinearLayout.LayoutParams elp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        elp.topMargin = Math.round(14 * dp);
        box.addView(err, elp);

        final Handler ui = new Handler(Looper.getMainLooper());
        final long[] speedRef = {0, 0}; // {time, bytes}
        final Listener listener = new Listener() {
            @Override public void progress(long have, long total) {
                ui.post(() -> {
                    int pc = total > 0 ? (int) (have * 100 / total) : 0;
                    pct.setText(pc + "%");
                    int w = track.getWidth();
                    ViewGroup.LayoutParams lp = fill.getLayoutParams();
                    lp.width = Math.round(w * pc / 100f);
                    fill.setLayoutParams(lp);
                    long now = System.currentTimeMillis();
                    String sp = "";
                    if (speedRef[0] > 0 && now > speedRef[0]) {
                        double mbs = (have - speedRef[1]) / 1048576.0 / ((now - speedRef[0]) / 1000.0);
                        if (mbs >= 0) sp = String.format(Locale.US, "  ·  ⬇ %.1f MB/s", mbs);
                    }
                    if (now - speedRef[0] > 900) { speedRef[0] = now; speedRef[1] = have; }
                    bytes.setText(String.format(Locale.US, "%.1f / %.1f MB", have / 1048576.0, total / 1048576.0) + sp);
                });
            }
            @Override public void done(File apkFile) {
                ui.post(() -> {
                    // الصندوق تسكّر (رجوع) والتنزيل كمّل في نفس اللحظة: ما نفتحوش التثبيت لصندوق مسكّر
                    if (!d.isShowing() || a.isFinishing()) return;
                    pct.setText("100%");
                    status.setText("✅ اكتمل التنزيل");
                    pause.setVisibility(View.GONE);
                    cancel.setVisibility(View.GONE);
                    installNow.setVisibility(View.GONE);
                    manual.setVisibility(View.GONE);
                    status.setText("✅ اكتمل التنزيل — جاري تثبيت التحديث…");
                    ApkInstaller.install(a, apkFile, installState);
                });
            }
            @Override public void failed(String why) {
                ui.post(() -> {
                    installNow.setVisibility(View.GONE);
                    manual.setVisibility(View.GONE);
                    em.setText("space".equals(why)
                            ? "⚠  لا توجد مساحة كافية في الجهاز لتنزيل التحديث (يحتاج نحو 50 ميجابايت). أفرغ بعض المساحة واضغط «إعادة المحاولة»."
                            : "⚠  تعذر إكمال التنزيل التلقائي، يرجى التأكد من اتصال الإنترنت.");
                    prog.setVisibility(View.GONE); err.setVisibility(View.VISIBLE); start.setVisibility(View.GONE);
                });
            }
        };

        final boolean[] redownloaded = {false};
        redownload[0] = () -> {
            // الملف «ناقص/خربان»: تنزيل جديد مرة وحدة. «نفس نسختك» أو «مش ملفنا»: تنزيل ثاني ما يفيدش، السبب على طول
            if (redownloaded[0] || !ApkInstaller.REDOWNLOAD_TEXT.equals(redoText[0])) {
                em.setText("⚠  " + (ApkInstaller.REDOWNLOAD_TEXT.equals(redoText[0]) ? ApkInstaller.BROKEN_AGAIN_TEXT : redoText[0]));
                installNow.setVisibility(View.GONE);
                manual.setVisibility(View.GONE);
                prog.setVisibility(View.GONE);
                err.setVisibility(View.VISIBLE);
                return;
            }
            redownloaded[0] = true;
            pause.setVisibility(View.VISIBLE);
            cancel.setVisibility(View.VISIBLE);
            speedRef[0] = 0;
            download(a, apk, true, listener);
        };

        final String notesText = notes == null ? "" : notes;
        final Runnable beginDownload = () -> {
            // «ما الجديد» محفوظ لصندوق «تم التحديث بنجاح» بعد التثبيت (لو فُتح البرنامج بلا نت)
            a.getSharedPreferences(SEEN_PREFS, android.content.Context.MODE_PRIVATE).edit()
                    .putString("pend_ver", version).putString("pend_notes", notesText).apply();
            start.setVisibility(View.GONE);
            later.setVisibility(View.GONE);
            err.setVisibility(View.GONE);
            prog.setVisibility(View.VISIBLE);
            speedRef[0] = 0;
            download(a, apk, true, listener);
            pause.requestFocus();
        };

        // خطوة قبل التنزيل (أندرويد 10+ بلا الإذن): «باش البرنامج يرجع يفتح وحده بعد التحديث فعّل الإذن»
        final LinearLayout ask = new LinearLayout(a);
        ask.setOrientation(LinearLayout.VERTICAL);
        ask.setVisibility(View.GONE);
        int ap = Math.round(14 * dp);
        ask.setPadding(ap, ap, ap, ap);
        ask.setBackground(round(0x1438BDF8, 16 * dp, Math.round(1 * dp), 0x5538BDF8));
        TextView askTitle = text(a, "🔄 اجعل البرنامج يُفتح تلقائيًا بعد التحديث", 16, 0xFFFFFFFF, true);
        ask.addView(askTitle);
        TextView askText = text(a, "يمنع أندرويد أي برنامج من الفتح تلقائيًا بعد تحديثه، إلا إذا فعّلت له «الظهور فوق التطبيقات الأخرى». "
                + "اضغط «تفعيل»، واختر «مشغل الميزو» (ALmEz0 Player) وفعّل الزر، ثم عُد بزر الرجوع — سيبدأ التحديث تلقائيًا. (مرة واحدة فقط)", 13.5f, 0xFFCBD5E1, false);
        askText.setPadding(0, Math.round(6 * dp), 0, 0);
        ask.addView(askText);
        final TextView askYes = button(a, "✅  تفعيل", 0xFF0EA5E9, dp);
        ask.addView(askYes, btnLp(dp, 48, 12));
        final TextView askSkip = button(a, "تخطٍّ وأكمل التحديث", 0x14FFFFFF, dp);
        ask.addView(askSkip, btnLp(dp, 42, 8));
        LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        alp.topMargin = Math.round(14 * dp);
        box.addView(ask, alp);
        final boolean[] waitingPerm = {false};
        // رجع من شاشة الإذن (فعّله ولا لا): نكمّلوا التحديث
        frame.getViewTreeObserver().addOnWindowFocusChangeListener(hasFocus -> {
            if (!hasFocus || !waitingPerm[0]) return;
            waitingPerm[0] = false;
            ask.setVisibility(View.GONE);
            if (ApkInstaller.canReopenItself(a)) Ui.toast(a, "✅ تم! سيُفتح البرنامج تلقائيًا بعد التحديث");
            beginDownload.run();
        });
        askYes.setOnClickListener(v -> {
            Intent pi = ApkInstaller.reopenPermissionIntent(a);
            if (pi == null) { ask.setVisibility(View.GONE); beginDownload.run(); return; }
            try {
                waitingPerm[0] = true;
                a.startActivity(pi);
            } catch (Throwable t) {
                waitingPerm[0] = false;
                ask.setVisibility(View.GONE);
                beginDownload.run();
            }
        });
        askSkip.setOnClickListener(v -> { ask.setVisibility(View.GONE); beginDownload.run(); });

        start.setOnClickListener(v -> {
            if (ApkInstaller.shouldAskReopenPermission(a)) {
                start.setVisibility(View.GONE);
                later.setVisibility(View.GONE);
                ask.setVisibility(View.VISIBLE);
                askYes.requestFocus();
                return;
            }
            beginDownload.run();
        });
        // الإيقاف حسب اختيار العميل (مش حسب الخيط): ضغط «إيقاف ← استئناف ← إيقاف» بسرعة والخيط القديم لسه
        // يسكّر اتصاله كان يخلّي استئناف مؤجَّل يكمّل التنزيل والصندوق مكتوب فيه «متوقف» (مراجعة GPT الثانية)
        final boolean[] userPaused = {false};
        retry.setOnClickListener(v -> {
            userPaused[0] = false;
            pause.setText("⏸  إيقاف مؤقت");
            err.setVisibility(View.GONE);
            installNow.setVisibility(View.GONE);
            manual.setVisibility(View.GONE);
            prog.setVisibility(View.VISIBLE);
            pause.setVisibility(View.VISIBLE);
            cancel.setVisibility(View.VISIBLE);
            status.setText("جاري تنزيل التحديث داخلياً...");
            download(a, apk, false, listener);
        });
        browser.setOnClickListener(v -> {
            try {
                a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apk)));
            } catch (Throwable t) {
                // بعض البوكسات والريسيفرات ما فيهاش متصفح: كان الزر ما يدير شي
                em.setText("⚠  لم نجد متصفحًا في جهازك يفتح رابط التحديث. اضغط «إعادة المحاولة»، أو ثبّت متصفحًا ونزّل التحديث من موقع almezo.store وثبّته فوق البرنامج (دون حذفه).");
            }
        });
        pause.setOnClickListener(v -> {
            if (!userPaused[0]) {
                userPaused[0] = true;
                dlPaused = true;
                dlGen++; // استئناف مؤجَّل من قبل ما يبداش
                pause.setText("▶  استئناف");
                status.setText("⏸ التنزيل متوقف مؤقتاً");
            } else {
                userPaused[0] = false;
                pause.setText("⏸  إيقاف مؤقت");
                status.setText("جاري تنزيل التحديث داخلياً...");
                download(a, apk, false, listener);
            }
        });
        cancel.setOnClickListener(v -> { dlCancelled = true; dlGen++; d.dismiss(); });
        later.setOnClickListener(v -> { dismissedVersion = version; d.dismiss(); });
        installNow.setOnClickListener(v -> {
            installNow.setVisibility(View.GONE);
            manual.setVisibility(View.GONE);
            status.setText("جاري تثبيت التحديث…");
            ApkInstaller.install(a, apkFile(a), installState);
        });
        manual.setOnClickListener(v -> {
            File f = apkFile(a);
            boolean had = f.exists();
            if (!ApkInstaller.installManually(a, f)) {
                // الملف انمسح لأنه خربان، أو جهازك ما فتحش المثبّت: نقولوا السبب الصحيح
                em.setText("⚠  " + (had && f.exists() ? ApkInstaller.NO_INSTALLER_TEXT
                        : "ملف التحديث تالف فحُذف. اضغط «إعادة المحاولة» ليُنزَّل من جديد."));
                installNow.setVisibility(View.GONE);
                manual.setVisibility(View.GONE);
                prog.setVisibility(View.GONE);
                err.setVisibility(View.VISIBLE);
            }
        });

        // الريموت: الأسهم فوق/تحت على زر التحديث تمرّر "ما الجديد" أولاً، وعند نهايته تنتقل للزر التالي كالعادة
        ((NatDialog) d).setKeyInterceptor(ev -> {
            int k = ev.getKeyCode();
            if (k != android.view.KeyEvent.KEYCODE_DPAD_UP && k != android.view.KeyEvent.KEYCODE_DPAD_DOWN) return false;
            if (d.getCurrentFocus() != start || start.getVisibility() != View.VISIBLE) return false;
            int dir = k == android.view.KeyEvent.KEYCODE_DPAD_DOWN ? 1 : -1;
            if (!mid.canScrollVertically(dir)) return false;
            if (ev.getAction() == android.view.KeyEvent.ACTION_DOWN) mid.smoothScrollBy(0, dir * Math.round(mid.getHeight() * 0.6f));
            return true;
        });

        d.setContentView(frame);
        if (d.getWindow() != null) {
            int maxW = Ui.screenW(a) - Math.round(24 * dp);
            d.getWindow().setLayout(Math.min(Math.round(520 * dp), maxW), ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        d.setOnDismissListener(x -> { if (showing == d) showing = null; ApkInstaller.detach(installState); });
        // الرجوع يسكّر الصندوق (التحديث الاختياري): نفس «إلغاء»، كان التنزيل يكمّل في الخلفية ويفتح التثبيت بعدين
        d.setOnCancelListener(x -> { dlCancelled = true; dlGen++; });
        showing = d;
        ApkInstaller.watch(a); // نعرفوا لو العميل خرج من البرنامج أثناء التنزيل
        d.show();
        start.requestFocus();
    }

    // ------------------------------------------------------------------ التنزيل والتثبيت (نفس منطق MainActivity)

    private interface Listener {
        void progress(long have, long total);
        void done(File apk);
        void failed(String why);
    }

    private static File apkDir(Activity a) {
        File d = a.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
        return d != null ? d : a.getFilesDir();
    }

    /*
     * اسم خاص بهذا الصندوق: صندوق التحديث في صفحة الموقع داخل البرنامج (MainActivity) ينزّل في ALmEz0.apk.
     * كانوا نفس الاسم، فلو العميل بدا التحديث من الاثنين، الخيطين يكتبوا في نفس الملف ويخربوه.
     */
    private static File apkFile(Activity a) { return new File(apkDir(a), "ALmEz0-update.apk"); }

    private static File apkPart(Activity a) { return new File(apkDir(a), "ALmEz0-update.apk.part"); }

    /** مهلة قبل كل استئناف تلقائي بعد انقطاع (التنزيل يكمل من حيث وقف). */
    private static final long[] AUTO_RESUME_MS = {2000, 4000, 8000, 15000, 30000};

    private static void download(final Activity a, final String url, final boolean fresh, final Listener l) {
        if (dlRunning) {
            // خيط سابق ما زال يغلق اتصاله بعد الإيقاف: إعادة المحاولة بعد لحظة (إلا لو العميل لغى في الأثناء)
            final int g = dlGen;
            new Handler(Looper.getMainLooper()).postDelayed(() -> { if (g == dlGen) download(a, url, fresh, l); }, 500);
            return;
        }
        dlRunning = true;
        dlPaused = false;
        dlCancelled = false;
        if (fresh) { apkPart(a).delete(); apkFile(a).delete(); }
        new Thread(() -> {
            try {
                /*
                 * انقطاع لحظي في النت (شائع في البوكسات والواي فاي الضعيف) كان يوقف التنزيل ويطلع صندوق خطأ،
                 * والعميل يحسب التحديث علق. توا نكمّلوا وحدنا من حيث وقف حتى 5 مرات، وبعدها بس نطلّعوا الخطأ.
                 */
                for (int tries = 0; ; tries++) {
                    try {
                        File apk = fetchOnce(a, url, l);
                        if (apk == null) return; // إيقاف مؤقت أو إلغاء
                        l.progress(apk.length(), apk.length());
                        l.done(apk);
                        return;
                    } catch (Throwable t) {
                        android.util.Log.w("UpdateDialog", "APK download try " + tries + " failed", t);
                        if (dlPaused || dlCancelled) return;
                        if (noSpace(t)) { l.failed("space"); return; } // إعادة المحاولة ما تفيدش
                        if (tries >= AUTO_RESUME_MS.length) throw t;
                        // انتظار على دفعات: الإيقاف أو الإلغاء يوقفه على طول (كان الخيط ينام 30 ثانية والتنزيل الجديد يستنى)
                        for (long w = 0; w < AUTO_RESUME_MS[tries] && !dlPaused && !dlCancelled; w += 250) Thread.sleep(250);
                        if (dlPaused || dlCancelled) return;
                    }
                }
            } catch (Throwable t) {
                android.util.Log.w("UpdateDialog", "APK download failed", t);
                if (!dlPaused && !dlCancelled) l.failed("net");
            } finally {
                dlRunning = false;
            }
        }, "update-download").start();
    }

    /** «bytes 100-199/200» → 100، و-1 لو ما فيش. */
    public static long rangeStart(String range) {
        if (range == null) return -1;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("bytes\\s+(\\d+)-").matcher(range);
        return m.find() ? Long.parseLong(m.group(1)) : -1;
    }

    /** ما فيش مساحة للتنزيل (+ نسخة التثبيت اللي أندرويد ياخذها في الذاكرة الداخلية). */
    public static final class NoSpace extends java.io.IOException {
        NoSpace() { super("no space"); }
    }

    public static void ensureSpace(File dir, long need) throws NoSpace {
        if (dir == null || need <= 0) return;
        long margin = 5L * 1024 * 1024;
        if (dir.getUsableSpace() < need + margin) throw new NoSpace();
    }

    public static boolean noSpace(Throwable t) {
        if (t instanceof NoSpace) return true;
        String m = String.valueOf(t.getMessage());
        return m.contains("ENOSPC") || m.contains("No space left");
    }

    /** محاولة وحدة: تكمل الملف الجزئي. ترجع الملف الكامل، أو null لو العميل وقّف/لغى. */
    private static File fetchOnce(Activity a, String url, Listener l) throws Exception {
        java.net.HttpURLConnection conn = null;
        try {
            File part = apkPart(a);
            long have = part.exists() ? part.length() : 0;
            String cur = url;
            int code = -1;
            for (int r = 0; r < 8; r++) {
                conn = (java.net.HttpURLConnection) new java.net.URL(cur).openConnection();
                conn.setRequestProperty("User-Agent", "ALmEz0-Android-App");
                conn.setRequestProperty("Accept-Encoding", "identity");
                if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(30000);
                code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null || loc.isEmpty()) throw new java.io.IOException("redirect");
                    cur = new java.net.URL(new java.net.URL(cur), loc).toString();
                    continue;
                }
                break;
            }
            if (conn == null) throw new java.io.IOException("too many redirects");
            if (code == 416) {
                // الجزء المحفوظ أكبر من الملف أو مكتمل وما انحفظش: كان يرجع نفس الخطأ مع كل «إعادة المحاولة»
                part.delete();
                throw new java.io.IOException("HTTP 416");
            }
            long total;
            boolean append;
            if (code == java.net.HttpURLConnection.HTTP_PARTIAL && have > 0) {
                String range = conn.getHeaderField("Content-Range");
                total = have + conn.getContentLengthLong();
                if (range != null && range.lastIndexOf('/') >= 0) {
                    try { total = Long.parseLong(range.substring(range.lastIndexOf('/') + 1).trim()); } catch (Exception ignored) { }
                }
                if (rangeStart(range) != have) {
                    // السيرفر بعث من مكان غير اللي طلبناه: نكمّلوا عليه يخرب الملف. من الصفر
                    part.delete();
                    throw new java.io.IOException("range mismatch " + range);
                }
                append = true;
            } else if (code == java.net.HttpURLConnection.HTTP_OK) {
                total = conn.getContentLengthLong();
                have = 0;
                append = false;
                // السيرفر بعث الملف من الأول: الجزء القديم ما ينفعش، ومساحته ترجع قبل فحص المساحة
                // (كان 15MB قديمة + 18MB فاضية يطلع «ما فيش مساحة» لتحديث 20MB)
                part.delete();
            } else {
                throw new java.io.IOException("HTTP " + code);
            }
            ensureSpace(part.getParentFile(), total > 0 ? total - have : 0);
            long lastReport = 0;
            try (java.io.InputStream in = conn.getInputStream();
                 java.io.FileOutputStream out = new java.io.FileOutputStream(part, append)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    have += n;
                    long now = System.currentTimeMillis();
                    if (now - lastReport > 250) { lastReport = now; l.progress(have, total); }
                    if (dlPaused || dlCancelled) break;
                }
            }
            if (dlCancelled) { part.delete(); return null; }
            if (dlPaused) return null;
            if (total > 0 && part.length() < total) throw new java.io.IOException("incomplete");
            File apk = apkFile(a);
            apk.delete();
            if (!part.renameTo(apk)) throw new java.io.IOException("save failed");
            return apk;
        } finally {
            if (conn != null) try { conn.disconnect(); } catch (Throwable ignored) { }
        }
    }

    // ------------------------------------------------------------------ المجرّبون (نفس حساب app-bridge.js)

    private static final String BETA_SALT = "almezo-beta-v1";
    /** المجرّب برقم دخوله للموقع (المندوب أو المدير): ملح مختلف عن يوزر الاشتراك — نفس app-bridge.js */
    private static final String BETA_LOGIN_SALT = "almezo-beta-login-v1";
    private static final int BETA_ITER = 100000;
    private static final String SITE_PREFS = "almezo_beta";
    private static final String SITE_LOGIN_KEY = "site_login";

    /** يحفظه الموقع (firebase-config.js عبر MainActivity.setSiteLogin) ويمسحه عند الخروج (null). */
    public static void saveSiteLogin(android.content.Context c, String login) {
        try {
            String v = login == null ? "" : login.replaceAll("[^0-9]", "");
            android.content.SharedPreferences sp = c.getSharedPreferences(SITE_PREFS, android.content.Context.MODE_PRIVATE);
            String before = sp.getString(SITE_LOGIN_KEY, "");
            if (v.length() >= 6 && v.length() <= 15) sp.edit().putString(SITE_LOGIN_KEY, v).apply();
            else { sp.edit().remove(SITE_LOGIN_KEY).apply(); v = ""; }
            // الرقم وصل بعد ما الفحص صار (الصفحة تسجّل الدخول بعد ما المشغل يفتح): فحص جديد أول رجوع للرئيسية
            // بدل ما يستنى 30 دقيقة
            if (!v.equals(before)) lastCheckAt = 0L;
        } catch (Throwable ignored) { }
    }

    /** هل أحد الحسابات المحفوظة على الجهاز (يوزر الاشتراك أو رقم الدخول للموقع) ضمن المجرّبين؟ أي فشل = لا. */
    private static boolean isBetaTester(Activity a, JSONObject beta) {
        try {
            if (beta == null) return false;
            org.json.JSONArray logins = beta.optJSONArray("testerLogins");
            if (logins != null && logins.length() > 0) {
                String mine = a.getSharedPreferences(SITE_PREFS, android.content.Context.MODE_PRIVATE).getString(SITE_LOGIN_KEY, "");
                if (mine != null && !mine.isEmpty()) {
                    String fp = betaFingerprint(mine, BETA_LOGIN_SALT);
                    for (int i = 0; i < logins.length(); i++) if (fp.equalsIgnoreCase(logins.optString(i, ""))) return true;
                }
            }
            org.json.JSONArray list = beta.optJSONArray("testers");
            if (list == null || list.length() == 0) return false;
            java.util.HashSet<String> testers = new java.util.HashSet<>();
            for (int i = 0; i < list.length(); i++) testers.add(list.optString(i, "").toLowerCase(Locale.ROOT));
            for (Models.Account acc : new Store(a).accounts()) {
                if (acc == null || acc.username == null) continue;
                String u = acc.username.trim().toLowerCase(Locale.ROOT);
                if (!u.isEmpty() && testers.contains(betaFingerprint(u))) return true;
            }
        } catch (Throwable ignored) { }
        return false;
    }

    /** PBKDF2-HMAC-SHA256 بكتلة واحدة (16 بايت) — يعمل على كل إصدارات أندرويد (minSdk 24). */
    static String betaFingerprint(String username) throws Exception {
        return betaFingerprint(username, BETA_SALT);
    }

    static String betaFingerprint(String username, String saltText) throws Exception {
        javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
        mac.init(new javax.crypto.spec.SecretKeySpec(username.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] salt = saltText.getBytes(StandardCharsets.UTF_8);
        byte[] first = new byte[salt.length + 4];
        System.arraycopy(salt, 0, first, 0, salt.length);
        first[salt.length + 3] = 1;
        byte[] u = mac.doFinal(first);
        byte[] t = u.clone();
        for (int i = 1; i < BETA_ITER; i++) {
            u = mac.doFinal(u);
            for (int j = 0; j < t.length; j++) t[j] ^= u[j];
        }
        StringBuilder sb = new StringBuilder();
        for (int j = 0; j < 16; j++) sb.append(String.format(Locale.ROOT, "%02x", t[j]));
        return sb.toString();
    }

    private static boolean isTrustedApkUrl(String url) {
        try {
            Uri u = Uri.parse(url);
            String path = u.getPath() == null ? "" : u.getPath();
            try {  // نسخة التطوير وحدها: ملف التحديث من سيرفر الاختبار المحلي (DebugServers في مجلد debug فقط)
                Object ok = Class.forName("com.almezo.servers.nat.DebugServers").getMethod("allowApkUrl", String.class).invoke(null, url);
                if (Boolean.TRUE.equals(ok)) return true;
            } catch (Throwable ignored) { }
            return "https".equalsIgnoreCase(u.getScheme()) && "github.com".equalsIgnoreCase(u.getHost())
                    && path.toLowerCase(Locale.ROOT).startsWith("/almezo/almez0-downloads/releases/") && !path.contains("..");
        } catch (Exception e) { return false; }
    }

    // ------------------------------------------------------------------ أدوات

    private static GradientDrawable round(int color, float radius, int strokeW, int strokeColor) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radius);
        if (strokeW > 0) g.setStroke(strokeW, strokeColor);
        return g;
    }

    private static TextView text(Activity a, String s, float size, int color, boolean bold) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(t.getTypeface(), Typeface.BOLD);
        return t;
    }

    private static LinearLayout.LayoutParams btnLp(float dp, int h, int top) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.round(h * dp));
        lp.topMargin = Math.round(top * dp);
        return lp;
    }

    private static TextView button(Activity a, String label, int color, float dp) {
        TextView b = new TextView(a);
        b.setText(label);
        b.setTextColor(0xFFFFFFFF);
        b.setTextSize(15.5f);
        b.setTypeface(b.getTypeface(), Typeface.BOLD);
        b.setGravity(Gravity.CENTER);
        b.setPadding(Math.round(14 * dp), 0, Math.round(14 * dp), 0);
        b.setFocusable(true);
        b.setClickable(true);
        final GradientDrawable g = round(color, 14 * dp, 0, 0);
        b.setBackground(g);
        b.setOnFocusChangeListener((v, has) -> g.setStroke(has ? Math.round(3 * dp) : 0, 0xFFFFFFFF));
        return b;
    }

    /** مقارنة نسخ بصيغة 1.8.5: موجب إن كانت x أحدث من y. */
    static int compare(String x, String y) {
        String[] p = (x == null ? "0" : x).trim().split("\\.");
        String[] q = (y == null ? "0" : y).trim().split("\\.");
        for (int i = 0; i < Math.max(p.length, q.length); i++) {
            int m = i < p.length ? num(p[i]) : 0, n = i < q.length ? num(q[i]) : 0;
            if (m != n) return Integer.compare(m, n);
        }
        return 0;
    }

    private static int num(String s) {
        try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); } catch (Exception e) { return 0; }
    }
}
