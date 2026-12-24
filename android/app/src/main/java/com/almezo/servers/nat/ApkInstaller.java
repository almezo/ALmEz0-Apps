package com.almezo.servers.nat;

import android.app.Activity;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;

import com.almezo.servers.R;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * تثبيت التحديث من داخل البرنامج بجلسة PackageInstaller (الطريقة التي يوصي بها أندرويد).
 *
 * الطريقة القديمة (فتح ملف APK بـ ACTION_VIEW) كانت تُظهر بعد التثبيت شاشة "App installed" باسم
 * الحزمة com.almezo.servers وأيقونة أندرويد الافتراضية: أندرويد يُغلق البرنامج أثناء تحديثه، فلا يجد
 * المثبّت (خصوصاً في سامسونج) ملف التحديث ليقرأ منه الاسم والشعار. بالجلسة:
 *  - شاشة التأكيد ("تحديث هذا التطبيق؟") تُعرض باسم مشغل الميزو وشعاره من البرنامج المثبّت نفسه.
 *  - لا شاشة "App installed" بعد التثبيت؛ بدلها إشعار "تم تحديث مشغل الميزو" باسمه وشعاره (Updated أدناه).
 *  - شاشة تأكيد أندرويد تطلع دايماً (USER_ACTION_REQUIRED). كانت USER_ACTION_NOT_REQUIRED، فأندرويد 12+
 *    يثبّت بصمت بلا أي شاشة والبرنامج يتسكّر فجأة، والعملاء يحتاروا (طلب المدير 18/12/2026). وبعد ما
 *    العميل يضغط «تحديث» صندوقنا يوري «جاري التثبيت… استنى» (STATE_WORKING) لين البرنامج يتسكّر.
 *  - بعد التحديث البرنامج يحاول يفتح وحده (Updated)، وإلا إشعار «تم التحديث — اضغط لفتح».
 * أي فشل في الجلسة نفسها يرجع للطريقة القديمة حتى لا يتعطل التحديث أبداً.
 */
public final class ApkInstaller {

    private static final String TAG = "ApkInstaller";
    static final String ACTION_RESULT = "com.almezo.servers.INSTALL_RESULT";

    private ApkInstaller() { }

    /**
     * حالة التثبيت لصندوق التحديث (على الخيط الرئيسي). كان الصندوق يكتب "جاري فتح شاشة التثبيت" ثم لا
     * يتغير شيء: في أندرويد 12+ التحديث يتم بصمت بلا أي شاشة، فيُغلق البرنامج فجأة والعميل يحتار.
     */
    public interface Listener { void onState(String state, String text); }

    public static final String STATE_INSTALLING = "installing";
    public static final String STATE_CONFIRM = "confirm";
    /** العميل ضغط «تحديث» في شاشة أندرويد ورجع للبرنامج: التثبيت جاري، البرنامج حيتسكّر بعد ثواني */
    public static final String STATE_WORKING = "working";
    public static final String STATE_MANUAL = "manual";
    public static final String STATE_SLOW = "slow";
    public static final String STATE_CANCELLED = "cancelled";
    public static final String STATE_FAILED = "failed";
    /** الملف المنزّل ناقص أو خربان وانمسح: الصندوق ينزّله من جديد (أزرار التثبيت بلا فايدة عليه) */
    public static final String STATE_REDOWNLOAD = "redownload";
    public static final String REDOWNLOAD_TEXT = "وصل ملف التحديث ناقصًا أو تالفًا (غالبًا بسبب انقطاع الإنترنت). جارٍ تنزيله من جديد…";
    /** وصل خربان مرة ثانية بعد التنزيل الجديد: ما نعيدوش وحدنا */
    public static final String BROKEN_AGAIN_TEXT = "وصل ملف التحديث تالفًا مرة أخرى. اضغط «إعادة المحاولة»، أو نزّله عبر المتصفح.";

    private static final String PREFS = "almezo_update_install";
    private static final long SLOW_MS = 30_000L;
    /**
     * بعد ما يرجع للبرنامج من شاشة أندرويد: لو البرنامج ما تسكّرش في 45 ثانية، شي غلط. كانت دقيقة ونص:
     * العميل اللي يضغط زر الرئيسية بدل «تحديث» (الشاشة تتسكّر بلا نتيجة) كان يشوف «جاري التثبيت… استنى»
     * دقيقة ونص والتثبيت أصلاً ما بداش. التثبيت الحقيقي ياخذ ثواني حتى على البوكسات.
     */
    private static final long WORKING_SLOW_MS = 45_000L;
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static volatile Listener listener;
    /** رقم المحاولة الحالية: نتيجة أو مهلة من محاولة سابقة لا تغيّر رسالة المحاولة الجديدة. */
    private static volatile int attempt = 0;
    private static volatile int answered = -1;
    /** المحاولة اللي شاشة تأكيدها مفتوحة الآن (-1 = لا شي) */
    private static volatile int confirmGen = -1;
    /** يزيد مع كل نتيجة من النظام: مهلة «جاري التثبيت» ما تكتبش فوق نتيجة وصلت بعدها */
    private static volatile int resultSeq = 0;
    private static boolean lifecycleHooked;
    /**
     * كل جلسة تثبيت ورقم محاولتها: نتيجة جلسة من محاولة قديمة (مثلاً «أُلغيت» لما نسكّروها) ما تغيّرش حالة
     * الصندوق. جلسة مش معروفة وفيه محاولة في هذا التشغيل = جلسة من تشغيل سابق سكّرناها: نتجاهلوها كذلك.
     */
    private static final java.util.concurrent.ConcurrentHashMap<Integer, Integer> sessionGen = new java.util.concurrent.ConcurrentHashMap<>();
    /** جلستين ما يتجهزوش مع بعض (محاولة قديمة ما زالت تنسخ الملف لما بدت الجديدة) */
    private static final Object SESSION_LOCK = new Object();
    /** نص «رجع من غير ما يجاوب»: الصندوق يكتب فوقه «نستنى نتيجة التثبيت» مش «جاري التثبيت» */
    public static final String LEFT_WAIT_TEXT = "إن ضغطت «تحديث» فانتظر قليلًا. وإن لم تضغط، فسيظهر لك زر «تثبيت الآن» بعد ثوانٍ.";
    /** ملف المحاولة الحالية: لو أندرويد رفضه نمسحوه هو بس (مش ملف الصندوق الثاني) */
    private static volatile File currentFile;
    /** شاشة التأكيد وصلت والبرنامج في الخلفية: تنفتح أول ما يرجع العميل للبرنامج */
    private static volatile Intent pendingConfirm;
    private static volatile int pendingGen = -1;
    /** برنامجنا راح للخلفية بعد فتح شاشة التأكيد (يعني الشاشة طلعت فعلاً) */
    private static volatile boolean pausedSinceConfirm;
    /**
     * برنامجنا اتسكّر تماماً (onStop) بعد فتح شاشة التأكيد: شاشة أندرويد صغيرة فوق برنامجنا، فلو العميل
     * ضغط «تحديث» أو «إلغاء» برنامجنا يتوقف مؤقتاً بس (pause). الـ stop معناه غالباً إنه خرج للشاشة الرئيسية.
     */
    private static volatile boolean stoppedSinceConfirm;
    /** رجع بعد ما خرج من البرنامج (مش بعد ما جاوب): الأزرار تطلع بعد 15 ثانية بدل 45 */
    private static final long LEFT_SLOW_MS = 15_000L;
    /** فتحنا شاشة التأكيد وبرنامجنا ما راحش للخلفية خلال هذي المدة = الشاشة ما طلعتش */
    private static final long CONFIRM_SHOW_MS = 15_000L;

    public static void install(final Activity a, final File apk) {
        install(a, apk, null);
    }

    /**
     * هل الملف المنزّل فعلاً تحديث لبرنامجنا وأحدث من المثبّت؟ null = سليم، وإلا سبب الرفض.
     * كان ملف ناقص أو خربان (أو صفحة بدل الملف) يوصل لأندرويد فيرفضه برسالة «مشكلة في تحليل الحزمة»،
     * وزر «ثبّت يدوياً» يفتح نفس الملف الخربان مرة ثانية، فالعميل يعلق ويضطر يمسح البرنامج (بلاغ 21/12/2026).
     */
    public static String problem(Context c, File apk) {
        if (apk == null || !apk.exists() || apk.length() < 1_000_000L) return "short";
        try {
            PackageManager pm = c.getPackageManager();
            android.content.pm.PackageInfo info = pm.getPackageArchiveInfo(apk.getPath(), 0);
            if (info == null) return "broken";
            if (!c.getPackageName().equals(info.packageName)) return "other";
            // نفس النسخة المثبّتة أو أقدم: مش تحديث (غالباً السيرفر لسه ما بدّلش الملف بالجديد)
            if (versionCode(info) <= versionCode(pm.getPackageInfo(c.getPackageName(), 0))) return "old";
            return null;
        } catch (Throwable t) {
            return "broken";
        }
    }

    /** نص صحيح لكل سبب رفض (العميل لازم يعرف السبب الحقيقي). */
    static String problemText(String why) {
        if ("old".equals(why)) return "الملف الذي نُزّل هو نسختك نفسها أو أقدم منها (التحديث الجديد لم يصل إلى سيرفر التنزيل بعد). جرّب بعد دقائق.";
        if ("other".equals(why)) return "الملف الذي نُزّل ليس ملف مشغل الميزو. جرّب مرة أخرى، أو نزّل التحديث من موقع almezo.store.";
        return REDOWNLOAD_TEXT;
    }

    /** يفحص الملف؛ لو فيه مشكلة يمسحه (التنزيل الجاي يبدا من الصفر) ويرجع السبب، وإلا null. */
    static String reject(Context c, File apk) {
        String why = problem(c, apk);
        if (why == null) return null;
        Log.w(TAG, "downloaded apk rejected: " + why + " size=" + (apk == null ? -1 : apk.length()));
        if (apk != null) apk.delete();
        return why;
    }

    public static void install(final Activity a, final File apk, final Listener l) {
        if (a == null || apk == null) return;
        final Context app = a.getApplicationContext();
        appCtx = app;
        listener = l;
        watch(a);
        final int gen = ++attempt;
        currentFile = apk;
        new Thread(() -> {
            // الفحص هنا مش في خيط الواجهة: قراءة ملف 20MB تعلّق البوكسات الضعيفة لحظة
            final String why = reject(app, apk);
            if (why != null) {
                if (gen != attempt) return; // محاولة أحدث بدت
                answered = gen;
                UI.post(() -> { if (gen == attempt) report(STATE_REDOWNLOAD, problemText(why)); });
                return;
            }
            if (gen != attempt) return;
            recordTarget(app, apk);
            try {
                if (!commitSession(app, apk, gen)) return; // محاولة أحدث بدت أثناء التجهيز
                final String text = "جارٍ تجهيز التثبيت… ستظهر لك شاشة أندرويد، فاضغط فيها «تحديث».";
                // نتيجة الجلسة قد تصل قبل هذا السطر (شاشة التأكيد ظهرت فعلاً): لا نكتب فوقها
                UI.post(() -> { if (gen == attempt && answered != gen) report(STATE_INSTALLING, text); });
                // لا نتيجة بعد 30 ثانية (لا شاشة ولا إغلاق): زر «ثبّت يدوياً» يفتح المثبّت العادي
                UI.postDelayed(() -> {
                    if (gen == attempt && answered != gen) {
                        report(STATE_SLOW, "استغرق التثبيت وقتًا أطول. إن لم تظهر لك شاشة التثبيت، فاضغط «تثبيت الآن» أو «ثبّت يدوياً».");
                    }
                }, SLOW_MS);
            } catch (Throwable t) {
                Log.w(TAG, "session install failed, falling back", t);
                if (gen != attempt) return;
                answered = gen;
                UI.post(() -> {
                    if (gen != attempt) return;
                    if (legacyInstall(a, apk)) report(STATE_MANUAL, "ظهرت لك شاشة التثبيت العادية، فاضغط فيها «تثبيت».");
                    else report(STATE_FAILED, NO_INSTALLER_TEXT);
                });
            }
        }, "apk-install").start();
    }

    static final String NO_INSTALLER_TEXT = "لم يفتح جهازك شاشة تثبيت التطبيقات. نزّل التحديث عبر المتصفح أو من موقع almezo.store وثبّته فوق البرنامج (دون حذفه).";

    /** «ثبّت يدوياً»: المثبّت العادي للملف المنزّل نفسه (بلا تنزيل جديد). false = الملف خربان (انمسح) أو المثبّت ما انفتحش. */
    public static boolean installManually(Context c, File apk) {
        if (c == null || reject(c, apk) != null) return false;
        answered = attempt;
        return legacyInstall(c, apk);
    }

    private static void report(final String state, final String text) {
        final int g = attempt;
        UI.post(() -> {
            if (g != attempt) return; // نتيجة محاولة قديمة كانت في الطابور لما بدت محاولة جديدة
            Listener l = listener;
            if (l != null) {
                try { l.onState(state, text); } catch (Throwable ignored) { }
            } else if (!STATE_INSTALLING.equals(state) && !STATE_CONFIRM.equals(state)) {
                // لا صندوق مفتوح يعرض الحالة (أُغلق الصندوق، أو أندرويد سكّر البرنامج وفتحه من جديد): نصوص الصندوق
                // تقول «اضغط تثبيت الآن» والزر مش موجود. رسالة بلا أزرار، وفحص تحديث جديد باش الصندوق يطلع مرة ثانية
                String t;
                if (STATE_WORKING.equals(state)) {
                    t = "إن ضغطت «تحديث» فانتظر قليلًا، سيُغلق البرنامج ويتحدّث تلقائيًا.";
                } else if (STATE_MANUAL.equals(state)) {
                    t = text; // شاشة التثبيت العادية انفتحت فعلاً: نصها صحيح بلا أزرار
                } else {
                    UpdateDialog.recheckSoon();
                    t = STATE_CANCELLED.equals(state)
                            ? "ألغيت تثبيت التحديث. ستظهر لك نافذة التحديث مرة أخرى في الشاشة الرئيسية للمشغل."
                            : "لم يُثبَّت التحديث. ستظهر لك نافذة التحديث مرة أخرى في الشاشة الرئيسية للمشغل لتعيد المحاولة.";
                }
                Context c = appCtx;
                if (c != null) try { Toast.makeText(c, t, Toast.LENGTH_LONG).show(); } catch (Throwable ignored) { }
            }
        });
    }

    private static volatile Context appCtx;

    /** الصندوق تسكّر: ما نمسكوش شاشته في الذاكرة، ولا نبعتوا له نتائج متأخرة. */
    public static void detach(Listener l) {
        if (l != null && listener == l) listener = null;
    }

    /**
     * هل البرنامج يقدر يرجع يفتح وحده بعد التحديث؟ أندرويد 10+ يمنع أي برنامج يفتح نفسه من الخلفية،
     * إلا لو عنده إذن «الظهور فوق التطبيقات الأخرى» (مثبت على المحاكي: «allowed because
     * SYSTEM_ALERT_WINDOW permission is granted»). أندرويد 9 وأقدم ما فيه منع.
     */
    public static boolean canReopenItself(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true;
        try { return android.provider.Settings.canDrawOverlays(c); } catch (Throwable t) { return false; }
    }

    /** نطلبوا من العميل يفعّل الإذن؟ لا لو مفعّل، أو الجهاز ما فيه شاشة الإذن (أجهزة Go وبعض الشاشات). */
    public static boolean shouldAskReopenPermission(Context c) {
        if (canReopenItself(c)) return false;
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null && am.isLowRamDevice()) return false; // أندرويد Go: الإذن ممنوع أصلاً
        } catch (Throwable ignored) { }
        return reopenPermissionIntent(c) != null;
    }

    /** شاشة الإذن لبرنامجنا بالذات، أو القائمة العامة لو الجهاز ما يدعمش الفتح المباشر. */
    public static Intent reopenPermissionIntent(Context c) {
        try {
            Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + c.getPackageName()));
            if (i.resolveActivity(c.getPackageManager()) != null) return i;
            Intent g = new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
            if (g.resolveActivity(c.getPackageManager()) != null) return g;
        } catch (Throwable ignored) { }
        return null;
    }

    /** النسخة التي نثبّتها الآن: عند فتح البرنامج بعدها نعرف هل تم التحديث فعلاً (takeResult). */
    private static void recordTarget(Context c, File apk) {
        appCtx = c;
        try {
            android.content.pm.PackageInfo info = c.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
            if (info == null) return;
            c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putString("target_name", info.versionName == null ? "" : info.versionName)
                    .putLong("target_code", versionCode(info))
                    .putLong("at", System.currentTimeMillis())
                    .apply();
        } catch (Throwable t) {
            Log.w(TAG, "record target failed", t);
        }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(android.content.pm.PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    /**
     * بعد فتح البرنامج: {"updated":true,"version":"2.1.9"} إن ثُبّت التحديث الذي بدأناه (مرة واحدة فقط)،
     * وإلا null. السجل الأقدم من يوم يُنسى.
     */
    public static org.json.JSONObject takeResult(Context c) {
        try {
            SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            long target = p.getLong("target_code", 0);
            if (target <= 0) return null;
            long at = p.getLong("at", 0);
            long now = System.currentTimeMillis();
            long cur = versionCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0));
            if (cur >= target) {
                clearUpdatedNotice(c);
                deleteDownloads(c);
                String name = p.getString("target_name", "");
                p.edit().clear().apply();
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("updated", true);
                o.put("version", name);
                return o;
            }
            if (now - at > 24L * 60 * 60 * 1000) p.edit().clear().apply();
        } catch (Throwable t) {
            Log.w(TAG, "take result failed", t);
        }
        return null;
    }

    /** بعد ما التحديث تثبّت: ملفات التنزيل (حوالي 20MB) ما عادش لها لزوم، والبوكسات مساحتها قليلة. */
    static void deleteDownloads(Context c) {
        try {
            long now = System.currentTimeMillis();
            File[] dirs = { c.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS), c.getFilesDir() };
            for (File d : dirs) {
                File[] fs = d == null ? null : d.listFiles();
                if (fs == null) continue;
                for (File f : fs) {
                    String n = f.getName();
                    if (!n.startsWith("ALmEz0")) continue;
                    // تنزيل شغّال (الصندوق الثاني مثلاً) يكتب في الجزء كل لحظة: ما نلمسوهش
                    if (n.endsWith(".apk.part") && now - f.lastModified() > 10 * 60 * 1000L) f.delete();
                    // ملف أحدث من النسخة المثبتة يستنى التثبيت: يبقى. القديم أو الخربان يتمسح
                    else if (n.endsWith(".apk") && problem(c, f) != null) f.delete();
                }
            }
        } catch (Throwable ignored) { }
    }

    /** false = محاولة أحدث بدت (ما عملناش شي، أو سكّرنا الجلسة اللي جهزناها). */
    private static boolean commitSession(Context ctx, File apk, int gen) throws Exception {
        synchronized (SESSION_LOCK) {
        if (gen != attempt) return false;
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        // محاولات سابقة ما كمّلتش (إلغاء، زر الرئيسية، فشل): كل وحدة ماسكة نسخة كاملة من التحديث في ذاكرة
        // الجهاز لأيام، والبوكسات مساحتها قليلة فيفشل التثبيت الجاي بنقص مساحة. نسكّروها قبل الجديدة.
        try {
            for (PackageInstaller.SessionInfo old : pi.getMySessions()) {
                Log.i(TAG, "old session " + old.getSessionId() + " active=" + old.isActive() + " progress=" + old.getProgress());
                // جلسة قاعدة تتثبّت فعلاً (العميل ضغط «تحديث» وضغط «تثبيت الآن» مرة ثانية): ما نقطعوهاش.
                // أندرويد 15 يخلّيها active بعد الموافقة وتقدّمها مازال 0.8، فالاثنين
                if (old.isActive() || old.getProgress() > 0.81f) continue;
                try { pi.abandonSession(old.getSessionId()); } catch (Throwable ignored) { }
            }
        } catch (Throwable ignored) { }
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // شاشة أندرويد دايماً، حتى لو النظام يسمح بالتثبيت الصامت: العميل يشوف إن التحديث يتثبت
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        }
        int id = pi.createSession(params);
        sessionGen.put(id, gen);
        PackageInstaller.Session s;
        try {
            s = pi.openSession(id);
        } catch (Throwable t) {
            try { pi.abandonSession(id); } catch (Throwable ignored) { }
            throw t;
        }
        try {
            try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("base.apk", 0, apk.length())) {
                byte[] buf = new byte[256 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                s.fsync(out);
            }
            Intent cb = new Intent(ctx, Result.class).setAction(ACTION_RESULT).setPackage(ctx.getPackageName());
            // النظام يضيف نتيجة التثبيت لهذا الـIntent، لذا يجب أن يكون قابلاً للتعديل (أندرويد 12+)
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pin = PendingIntent.getBroadcast(ctx, id, cb, flags);
            if (gen != attempt) { // العميل ضغط «تثبيت الآن» مرة ثانية وحنا ننسخوا الملف
                try { s.abandon(); } catch (Throwable ignored) { }
                return false;
            }
            s.commit(pin.getIntentSender());
        } catch (Throwable t) {
            try { s.abandon(); } catch (Throwable ignored) { }
            throw t;
        } finally {
            s.close();
        }
        return true;
        }
    }

    /** الطريقة القديمة (احتياط فقط). false = ما انفتحش (كان يقول «طلعتلك شاشة التثبيت» وهي ما طلعتش). */
    static boolean legacyInstall(Context c, File apk) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Uri uri = androidx.core.content.FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", apk);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            c.startActivity(i);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "legacy install failed", t);
            return false;
        }
    }

    /**
     * متابعة شاشات برنامجنا أثناء التثبيت:
     *  - شاشة التأكيد طلعت (برنامجنا راح للخلفية) ورجع العميل (ضغط «تحديث» أو «إلغاء»): «جاري التثبيت».
     *    الإلغاء يوصل بعدها كنتيجة ABORTED ويرجّع زر «تثبيت الآن»، فما يضيعش شي.
     *  - شاشة التأكيد وصلت والبرنامج في الخلفية (أندرويد 10+ يمنع فتحها، والعميل كان يلقى الصندوق واقف على
     *    100% بلا أي زر): تنفتح أول ما يرجع للبرنامج.
     */
    /**
     * يبدا متابعة شاشات البرنامج من لحظة فتح صندوق التحديث (قبل التنزيل)، باش نعرفوا بدقة لو العميل
     * خرج من البرنامج. فحص «أهمية العملية» من النظام كان يقول «قدام» وهو في الشاشة الرئيسية (مثبت على
     * محاكي أندرويد 7 TV)، فتنفتح شاشة التثبيت فوق الرئيسية والصندوق يكتب «جاري التثبيت» غلط.
     */
    public static void watch(Activity a) {
        if (a == null) return;
        boolean first = !lifecycleHooked;
        hook(a);
        if (first) foreground = true; // الصندوق ينفتح من شاشة قدام العميل
    }

    /** آخر شاشة من شاشاتنا قدام العميل (resumed) */
    private static volatile boolean foreground;

    private static void hook(Context ctx) {
        if (lifecycleHooked) return;
        Context app = ctx.getApplicationContext();
        if (!(app instanceof android.app.Application)) return;
        lifecycleHooked = true;
        ((android.app.Application) app).registerActivityLifecycleCallbacks(new android.app.Application.ActivityLifecycleCallbacks() {
            @Override public void onActivityResumed(Activity activity) {
                foreground = true;
                if (confirmGen >= 0 && confirmGen == attempt && pausedSinceConfirm) {
                    final int g = confirmGen;
                    final boolean left = stoppedSinceConfirm;
                    confirmGen = -1;
                    final int seq = resultSeq;
                    // خرج من البرنامج بدل ما يجاوب: ما نوعدوهش بتثبيت ما وافقش عليه
                    String text;
                    if (left) text = LEFT_WAIT_TEXT;
                    // يرجع يفتح وحده: أندرويد 9 وأقدم دايماً، و10+ لو إذن «الظهور فوق التطبيقات» مفعّل
                    else if (canReopenItself(activity)) text = "انتظر قليلًا ولا تغلق البرنامج. سيُغلق تلقائيًا بعد ثوانٍ ثم يُفتح بالنسخة الجديدة.";
                    // الإشعار نوعدوا بيه بس لو الإشعارات مسموحة (أندرويد 13+ ممكن العميل منعها)
                    else if (notificationsOn(activity)) text = "انتظر قليلًا ولا تغلق البرنامج. سيُغلق تلقائيًا بعد ثوانٍ، ثم اضغط على إشعار «تم التحديث» الذي يظهر في الأعلى لفتحه.";
                    else text = "انتظر قليلًا ولا تغلق البرنامج. سيُغلق تلقائيًا بعد ثوانٍ، ثم افتحه من أيقونته.";
                    report(STATE_WORKING, text);
                    UI.postDelayed(() -> {
                        if (g == attempt && seq == resultSeq) {
                            report(STATE_SLOW, "لم يكتمل التثبيت. اضغط «تثبيت الآن» ثم اضغط «تحديث» في شاشة أندرويد، أو اضغط «ثبّت يدوياً».");
                        }
                    }, left ? LEFT_SLOW_MS : WORKING_SLOW_MS);
                    return;
                }
                Intent waiting = pendingConfirm;
                if (waiting != null && pendingGen == attempt) {
                    pendingConfirm = null;
                    cancelConfirmNotice(activity);
                    showConfirm(activity, waiting, pendingGen);
                }
            }
            @Override public void onActivityPaused(Activity activity) {
                foreground = false;
                if (confirmGen >= 0) pausedSinceConfirm = true;
            }
            @Override public void onActivityCreated(Activity activity, android.os.Bundle b) { }
            @Override public void onActivityStarted(Activity activity) { }
            @Override public void onActivityStopped(Activity activity) {
                // شاشة تتسكّر نهائياً (مثلاً ConfirmOpen بعد ما فتحت شاشة أندرويد) مش معناها إن العميل خرج
                if (activity.isFinishing()) return;
                if (confirmGen >= 0 && pausedSinceConfirm) stoppedSinceConfirm = true;
            }
            @Override public void onActivitySaveInstanceState(Activity activity, android.os.Bundle b) { }
            @Override public void onActivityDestroyed(Activity activity) { }
        });
    }

    /** الإشعارات مسموحة، وقناة إشعاراتنا نفسها مش مقفولة (أندرويد 8+ العميل يقدر يقفل قناة وحدها). */
    private static boolean notificationsOn(Context c) {
        try {
            if (!androidx.core.app.NotificationManagerCompat.from(c).areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
                android.app.NotificationChannel ch = nm == null ? null : nm.getNotificationChannel(BroadcastNotifier.CHANNEL_ID);
                if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
            }
            return true;
        } catch (Throwable t) {
            return true;
        }
    }

    /** برنامجنا قدام العميل الآن؟ (أندرويد 10+ يمنع فتح شاشة من الخلفية بلا أي خطأ) */
    private static boolean inFront() {
        if (lifecycleHooked) return foreground;
        try {
            android.app.ActivityManager.RunningAppProcessInfo i = new android.app.ActivityManager.RunningAppProcessInfo();
            android.app.ActivityManager.getMyMemoryState(i);
            return i.importance == android.app.ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
        } catch (Throwable t) {
            return true;
        }
    }

    private static void showConfirm(Context ctx, Intent confirm, final int gen) {
        /*
         * CLEAR_TASK: لو شاشة تأكيد قديمة قاعدة في الخلفية (العميل ضغط زر الرئيسية بدل «تحديث»)،
         * أندرويد كان يرجّعها هي بدل الجديدة (نفس النوع، يفرق بس رقم الجلسة)، والضغط على «تثبيت»
         * فيها ما يدير شي لأن جلستها انتهت — العميل يعلق. مثبت على محاكي أندرويد 7 TV في 21/12/2026.
         */
        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        confirmGen = gen;
        pausedSinceConfirm = false;
        stoppedSinceConfirm = false;
        try {
            ctx.startActivity(confirm);
        } catch (Throwable t) {
            Log.w(TAG, "confirm failed", t);
            confirmGen = -1;
            report(STATE_SLOW, "تعذّر فتح شاشة التثبيت. اضغط «تثبيت الآن»، وإن تكرر ذلك فاضغط «ثبّت يدوياً».");
            return;
        }
        report(STATE_CONFIRM, "اضغط «تحديث» في شاشة أندرويد التي ظهرت لك.");
        final int seq = resultSeq;
        UI.postDelayed(() -> {
            // برنامجنا ما راحش للخلفية = شاشة أندرويد ما طلعتش (بعض الأجهزة تمنعها بلا أي خطأ)
            if (gen == attempt && confirmGen == gen && !pausedSinceConfirm && seq == resultSeq) {
                confirmGen = -1;
                report(STATE_SLOW, "لم تظهر شاشة التثبيت. اضغط «تثبيت الآن»، وإن لم تظهر فاضغط «ثبّت يدوياً».");
            }
        }, CONFIRM_SHOW_MS);
    }

    private static final int CONFIRM_NOTICE_ID = 0x5551;

    /** البرنامج في الخلفية لما جهز التثبيت: إشعار يرجّع العميل لشاشة التثبيت. */
    private static void postConfirmNotice(Context ctx, Intent confirm) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            BroadcastNotifier.ensureChannel(nm, ctx);
            /*
             * الإشعار يفتح شاشة صغيرة في برنامجنا (ConfirmOpen) مش شاشة أندرويد مباشرة: كانت شاشة التأكيد
             * تنفتح من الإشعار، ولما يرجع العميل للبرنامج تنفتح مرة ثانية (pendingConfirm باقي). هكي تنفتح مرة وحدة.
             * شاشة التأكيد نفسها محطوطة في الإشعار احتياط لو أندرويد سكّر البرنامج في الأثناء.
             */
            Intent c = new Intent(ctx, ConfirmOpen.class).putExtra(EXTRA_CONFIRM, confirm)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(ctx, CONFIRM_NOTICE_ID, c,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, BroadcastNotifier.CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_almezo)
                    .setContentTitle(Lang.isEnglish(ctx) ? "📦 ALmEz0 Player update ready to install" : "📦 تحديث مشغل الميزو جاهز للتثبيت")
                    .setContentText(Lang.isEnglish(ctx) ? "Tap here, then tap \"Update\"." : "اضغط هنا ثم اضغط «تحديث».")
                    .setColor(0xFF22C55E)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            nm.notify(CONFIRM_NOTICE_ID, b.build());
        } catch (Throwable t) {
            Log.w(TAG, "confirm notice failed", t);
        }
    }

    static final String EXTRA_CONFIRM = "mz_install_confirm";

    /** الضغط على إشعار «التحديث جاهز للتثبيت»: يفتح شاشة أندرويد مرة وحدة، وبعد الجواب يرجع العميل لبرنامجنا. */
    public static final class ConfirmOpen extends Activity {
        @Override
        protected void onCreate(android.os.Bundle b) {
            super.onCreate(b);
            appCtx = getApplicationContext(); // بعد ما أندرويد سكّر البرنامج: الرسائل تحتاجه
            hook(this);
            cancelConfirmNotice(this);
            Intent c = null;
            int g = attempt;
            if (pendingConfirm != null) {
                if (pendingGen == attempt) c = pendingConfirm;
                pendingConfirm = null;
            } else if (attempt == 0 && confirmGen < 0) {
                // البرنامج اتسكّر في الأثناء (تشغيل جديد ما فيه أي محاولة): الشاشة اللي في الإشعار
                try { c = getIntent().getParcelableExtra(EXTRA_CONFIRM); } catch (Throwable ignored) { }
            }
            if (c != null) {
                showConfirm(this, c, g);
                // جاي من الإشعار وبرنامجنا في الخلفية: هذي الشاشة تتسكّر قبل ما تظهر، فما نقدروش نعرفوا من شاشاتنا
                // لو شاشة أندرويد طلعت (كانت تكتب «ما طلعتش» وهي طالعة). ولما يرجع للبرنامج ما نعرفوش لو جاوب
                if (confirmGen == g) { pausedSinceConfirm = true; stoppedSinceConfirm = true; }
            } else {
                // الشاشة انفتحت قبل (رجع للبرنامج) أو التثبيت خلص: نفتحوا البرنامج بس
                Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (open != null) {
                    try { startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Throwable ignored) { }
                }
            }
            finish();
            overridePendingTransition(0, 0);
        }
    }

    private static void cancelConfirmNotice(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(CONFIRM_NOTICE_ID);
        } catch (Throwable ignored) { }
    }

    /** نتيجة الجلسة: عرض نافذة التأكيد إن طلبها النظام، أو رسالة واضحة عند الفشل. */
    public static final class Result extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (appCtx == null) appCtx = ctx.getApplicationContext();
            int sid = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
            Integer sg = sid == -1 ? null : sessionGen.get(sid);
            if (sid != -1 && (sg != null ? sg != attempt : attempt > 0)) {
                // محاولة قديمة سكّرناها قبل الجديدة: «أُلغيت» منها كانت تكتب «لغيت التثبيت» فوق المحاولة الجديدة
                Log.i(TAG, "ignore result of old session " + sid + " status " + status);
                return;
            }
            answered = attempt;
            resultSeq++;
            confirmGen = -1;
            pendingConfirm = null;
            if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) cancelConfirmNotice(ctx);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm == null) {
                    report(STATE_SLOW, "تعذّر فتح شاشة التثبيت. اضغط «تثبيت الآن»، وإن تكرر ذلك فاضغط «ثبّت يدوياً».");
                    return;
                }
                if (inFront()) {
                    showConfirm(ctx, confirm, attempt);
                } else {
                    // العميل خرج من البرنامج أثناء التنزيل (أو النظام سكّر البرنامج وفتحه للنتيجة بس):
                    // الشاشة تنفتح أول ما يرجع، وإشعار يرجّعه
                    hook(ctx);
                    pendingConfirm = confirm;
                    pendingGen = attempt;
                    postConfirmNotice(ctx, confirm);
                    report(STATE_CONFIRM, "التحديث جاهز. ستظهر لك شاشة أندرويد، فاضغط فيها «تحديث».");
                }
                return;
            }
            if (status == PackageInstaller.STATUS_SUCCESS) return;   // البرنامج يُغلق ويُستبدل؛ الإشعار من Updated
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            Log.w(TAG, "install status " + status + " " + msg);
            if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                // العميل ضغط إلغاء: الملف المنزّل باقٍ، فزر «تثبيت الآن» يكمل بلا تنزيل جديد
                report(STATE_CANCELLED, "ألغيت التثبيت. اضغط «تثبيت الآن» لتكمل التحديث.");
                return;
            }
            if (status == PackageInstaller.STATUS_FAILURE_INVALID) {
                // أندرويد نفسه رفض الملف (ناقص/خربان): نمسحوه وننزّلوه من جديد بدل زر يفتح نفس الملف
                File f = currentFile;
                if (f != null) f.delete();
                report(STATE_REDOWNLOAD, REDOWNLOAD_TEXT);
                return;
            }
            String text;
            if (status == PackageInstaller.STATUS_FAILURE_STORAGE) text = "تعذّر تثبيت التحديث: لا توجد مساحة كافية في الجهاز. أفرغ بعض المساحة وجرّب مرة أخرى.";
            else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE)
                text = "تعذّر تثبيت التحديث على هذا الجهاز. اضغط «ثبّت يدوياً»، أو نزّله من موقع almezo.store.";
            else if (status == PackageInstaller.STATUS_FAILURE_BLOCKED) text = "الجهاز منع تثبيت التحديث. اسمح بتثبيت التطبيقات من مشغل الميزو، ثم اضغط «ثبّت يدوياً».";
            else text = "تعذّر تثبيت التحديث. اضغط «ثبّت يدوياً» أو جرّب مرة أخرى.";
            report(STATE_FAILED, text);
        }
    }

    /**
     * بعد أي تحديث للبرنامج (من داخله أو من الموقع): إشعار باسم مشغل الميزو وشعاره، والضغط عليه
     * يفتح البرنامج. أندرويد لا يفتح البرنامج تلقائياً بعد تحديث نفسه، فهذا يعرّف العميل أن التحديث تم.
     */
    public static final class Updated extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            if (intent == null || !Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) return;
            Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
            if (open == null) return;
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            try {
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    BroadcastNotifier.ensureChannel(nm, ctx);
                    String ver = "";
                    try { ver = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName; } catch (Throwable ignored) { }
                    PendingIntent pi = PendingIntent.getActivity(ctx, 0x5550, open,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    boolean en = false;
                    try { en = Lang.isEnglish(ctx); } catch (Throwable ignored) { }
                    String name = ctx.getString(R.string.app_name);
                    String title = en ? "✅ " + name + " updated" : "✅ تم تحديث " + name;
                    String body = en ? "Version " + ver + " is ready — tap to open." : "النسخة " + ver + " جاهزة — اضغط لفتح البرنامج.";
                    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, BroadcastNotifier.CHANNEL_ID)
                            .setSmallIcon(R.drawable.ic_stat_almezo)
                            .setLargeIcon(BroadcastNotifier.appLogo(ctx))
                            .setContentTitle(title)
                            .setContentText(body)
                            .setColor(0xFF22C55E)
                            .setPriority(NotificationCompat.PRIORITY_HIGH)
                            .setAutoCancel(true)
                            .setContentIntent(pi);
                    nm.notify(UPDATED_NOTICE_ID, b.build());
                }
            } catch (Throwable t) {
                Log.w(TAG, "updated notification failed", t);
            }
            // التحديث بدأ من داخل البرنامج (العميل كان يستعمله): نرجّعوه مفتوح وحده. منفصل عن الإشعار: لو
            // الإشعار فشل (قناة مقفولة مثلاً) كان الفتح نفسه ما يصيرش. أندرويد 10+ يسمح بالفتح بس لو إذن
            // «الظهور فوق التطبيقات» مفعّل؛ غير هذا يبقى الإشعار فوق (اضغط لفتح).
            if (startedHere(ctx)) {
                try { ctx.startActivity(open); } catch (Throwable t) { Log.w(TAG, "auto reopen blocked", t); }
            }
        }

        /** التحديث اللي تم هو اللي بدأناه من داخل البرنامج في آخر ساعتين (مش تحديث من الموقع أو متجر) */
        private static boolean startedHere(Context c) {
            try {
                SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                long target = p.getLong("target_code", 0);
                long at = p.getLong("at", 0);
                if (target <= 0 || System.currentTimeMillis() - at > 2L * 60 * 60 * 1000) return false;
                return versionCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0)) >= target;
            } catch (Throwable t) {
                return false;
            }
        }
    }

    static final int UPDATED_NOTICE_ID = 0x5550;

    /** البرنامج انفتح بعد التحديث: إشعار «تم التحديث — اضغط لفتح» ما عادش له لزوم. */
    public static void clearUpdatedNotice(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(UPDATED_NOTICE_ID);
        } catch (Throwable ignored) { }
    }
}
