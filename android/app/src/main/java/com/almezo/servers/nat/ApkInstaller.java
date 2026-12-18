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

    private static final String PREFS = "almezo_update_install";
    private static final long SLOW_MS = 30_000L;
    /** بعد الضغط على «تحديث»: لو البرنامج ما تسكّرش في دقيقة ونص، شي غلط */
    private static final long WORKING_SLOW_MS = 90_000L;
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

    public static void install(final Activity a, final File apk) {
        install(a, apk, null);
    }

    public static void install(final Activity a, final File apk, final Listener l) {
        if (a == null || apk == null || !apk.exists()) return;
        final Context app = a.getApplicationContext();
        listener = l;
        final int gen = ++attempt;
        recordTarget(app, apk);
        new Thread(() -> {
            try {
                commitSession(app, apk);
                final String text = "جاري تجهيز التثبيت… حتطلعلك شاشة أندرويد، اضغط فيها «تحديث».";
                // نتيجة الجلسة قد تصل قبل هذا السطر (شاشة التأكيد ظهرت فعلاً): لا نكتب فوقها
                UI.post(() -> { if (gen == attempt && answered != gen) report(STATE_INSTALLING, text); });
                // لا نتيجة بعد 30 ثانية (لا شاشة ولا إغلاق): زر «ثبّت يدوياً» يفتح المثبّت العادي
                UI.postDelayed(() -> {
                    if (gen == attempt && answered != gen) {
                        report(STATE_SLOW, "التثبيت طوّل شوية. لو ما طلعتلكش شاشة التثبيت، اضغط «ثبّت يدوياً».");
                    }
                }, SLOW_MS);
            } catch (Throwable t) {
                Log.w(TAG, "session install failed, falling back", t);
                answered = gen;
                UI.post(() -> {
                    legacyInstall(a, apk);
                    report(STATE_MANUAL, "طلعتلك شاشة التثبيت العادية، اضغط فيها «تثبيت».");
                });
            }
        }, "apk-install").start();
    }

    /** «ثبّت يدوياً»: المثبّت العادي للملف المنزّل نفسه (بلا تنزيل جديد). */
    public static boolean installManually(Context c, File apk) {
        if (c == null || apk == null || !apk.exists() || apk.length() == 0) return false;
        answered = attempt;
        legacyInstall(c, apk);
        return true;
    }

    private static void report(final String state, final String text) {
        UI.post(() -> {
            Listener l = listener;
            if (l != null) {
                try { l.onState(state, text); } catch (Throwable ignored) { }
            } else if (!STATE_INSTALLING.equals(state) && !STATE_CONFIRM.equals(state)) {
                // لا صندوق مفتوح يعرض الحالة (أُغلق البرنامج أو الشاشة): رسالة قصيرة على الأقل
                Context c = appCtx;
                if (c != null) try { Toast.makeText(c, text, Toast.LENGTH_LONG).show(); } catch (Throwable ignored) { }
            }
        });
    }

    private static volatile Context appCtx;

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

    private static void commitSession(Context ctx, File apk) throws Exception {
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // شاشة أندرويد دايماً، حتى لو النظام يسمح بالتثبيت الصامت: العميل يشوف إن التحديث يتثبت
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        }
        int id = pi.createSession(params);
        PackageInstaller.Session s = pi.openSession(id);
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
            s.commit(pin.getIntentSender());
        } catch (Throwable t) {
            try { s.abandon(); } catch (Throwable ignored) { }
            throw t;
        } finally {
            s.close();
        }
    }

    /** الطريقة القديمة (احتياط فقط). */
    static void legacyInstall(Context c, File apk) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Uri uri = androidx.core.content.FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", apk);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            c.startActivity(i);
        } catch (Throwable t) {
            Log.w(TAG, "legacy install failed", t);
        }
    }

    /**
     * شاشة التأكيد مفتوحة: أول ما برنامجنا يرجع للواجهة (العميل ضغط «تحديث» أو «إلغاء») نعرضوا
     * «جاري التثبيت». الإلغاء يوصل بعدها كنتيجة ABORTED ويرجّع زر «تثبيت الآن»، فما يضيعش شي.
     */
    private static void watchConfirm(Context ctx, int gen) {
        confirmGen = gen;
        if (lifecycleHooked) return;
        Context app = ctx.getApplicationContext();
        if (!(app instanceof android.app.Application)) return;
        lifecycleHooked = true;
        ((android.app.Application) app).registerActivityLifecycleCallbacks(new android.app.Application.ActivityLifecycleCallbacks() {
            @Override public void onActivityResumed(Activity activity) {
                if (confirmGen < 0 || confirmGen != attempt) return;
                final int g = confirmGen;
                confirmGen = -1;
                final int seq = resultSeq;
                // يرجع يفتح وحده: أندرويد 9 وأقدم دايماً، و10+ لو إذن «الظهور فوق التطبيقات» مفعّل. غير هذا: الإشعار
                report(STATE_WORKING, canReopenItself(activity)
                        ? "استنى شوية ولا تسكّر البرنامج. حيتسكّر وحده بعد ثواني ويرجع يفتح بالنسخة الجديدة."
                        : "استنى شوية ولا تسكّر البرنامج. حيتسكّر وحده بعد ثواني، وبعدها اضغط على إشعار «تم التحديث» اللي يطلع فوق باش يفتح.");
                UI.postDelayed(() -> {
                    if (g == attempt && seq == resultSeq) {
                        report(STATE_SLOW, "التثبيت طوّل شوية. لو ما تحدّثش البرنامج، اضغط «ثبّت يدوياً».");
                    }
                }, WORKING_SLOW_MS);
            }
            @Override public void onActivityCreated(Activity activity, android.os.Bundle b) { }
            @Override public void onActivityStarted(Activity activity) { }
            @Override public void onActivityPaused(Activity activity) { }
            @Override public void onActivityStopped(Activity activity) { }
            @Override public void onActivitySaveInstanceState(Activity activity, android.os.Bundle b) { }
            @Override public void onActivityDestroyed(Activity activity) { }
        });
    }

    /** نتيجة الجلسة: عرض نافذة التأكيد إن طلبها النظام، أو رسالة واضحة عند الفشل. */
    public static final class Result extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (appCtx == null) appCtx = ctx.getApplicationContext();
            answered = attempt;
            resultSeq++;
            confirmGen = -1;
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                boolean shown = false;
                if (confirm != null) {
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    watchConfirm(ctx, attempt);
                    try { ctx.startActivity(confirm); shown = true; } catch (Throwable t) { Log.w(TAG, "confirm failed", t); }
                }
                if (shown) {
                    report(STATE_CONFIRM, "اضغط «تحديث» في شاشة أندرويد اللي طلعتلك.");
                } else {
                    confirmGen = -1;
                    // شاشة التأكيد لم تُفتح (بعض الأجهزة تمنعها والبرنامج في الخلفية): المثبّت العادي بدلها
                    report(STATE_SLOW, "ما قدرناش نفتحوا شاشة التثبيت. اضغط «ثبّت يدوياً».");
                }
                return;
            }
            if (status == PackageInstaller.STATUS_SUCCESS) return;   // البرنامج يُغلق ويُستبدل؛ الإشعار من Updated
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            Log.w(TAG, "install status " + status + " " + msg);
            if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                // العميل ضغط إلغاء: الملف المنزّل باقٍ، فزر «تثبيت الآن» يكمل بلا تنزيل جديد
                report(STATE_CANCELLED, "لغيت التثبيت. اضغط «تثبيت الآن» باش تكمل التحديث.");
                return;
            }
            String text;
            if (status == PackageInstaller.STATUS_FAILURE_STORAGE) text = "تعذّر تثبيت التحديث: ما فيش مساحة كافية في الجهاز. فضّي شوية مساحة وجرّب مرة ثانية.";
            else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE)
                text = "تعذّر تثبيت التحديث على هذا الجهاز. اضغط «ثبّت يدوياً»، أو نزّله من موقع almezo.store.";
            else if (status == PackageInstaller.STATUS_FAILURE_BLOCKED) text = "الجهاز منع تثبيت التحديث. اسمح بتثبيت التطبيقات من مشغل الميزو، ثم اضغط «ثبّت يدوياً».";
            else text = "تعذّر تثبيت التحديث. اضغط «ثبّت يدوياً» أو جرّب مرة ثانية.";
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
            try {
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;
                BroadcastNotifier.ensureChannel(nm, ctx);
                String ver = "";
                try { ver = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName; } catch (Throwable ignored) { }
                Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
                if (open == null) return;
                open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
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
                // التحديث بدأ من داخل البرنامج (العميل كان يستعمله): نرجّعوه مفتوح وحده.
                // أندرويد 10+ يسمح بهذا بس لو إذن «الظهور فوق التطبيقات» مفعّل؛ غير هذا يبقى الإشعار فوق (اضغط لفتح).
                if (startedHere(ctx)) {
                    try { ctx.startActivity(open); } catch (Throwable t) { Log.w(TAG, "auto reopen blocked", t); }
                }
            } catch (Throwable t) {
                Log.w(TAG, "updated notification failed", t);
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
