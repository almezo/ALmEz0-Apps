package com.almezo.servers.nat;

import android.app.Activity;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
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
 *  - أندرويد 12+: بعد أول تحديث بهذه الطريقة يصبح البرنامج "مثبّت" نفسه، فالتحديثات التالية تتم
 *    بدون نافذة تأكيد (USER_ACTION_NOT_REQUIRED) حيث يسمح النظام بذلك.
 * أي فشل في الجلسة نفسها يرجع للطريقة القديمة حتى لا يتعطل التحديث أبداً.
 */
public final class ApkInstaller {

    private static final String TAG = "ApkInstaller";
    static final String ACTION_RESULT = "com.almezo.servers.INSTALL_RESULT";

    private ApkInstaller() { }

    public static void install(final Activity a, final File apk) {
        if (a == null || apk == null || !apk.exists()) return;
        final Context app = a.getApplicationContext();
        new Thread(() -> {
            try {
                commitSession(app, apk);
            } catch (Throwable t) {
                Log.w(TAG, "session install failed, falling back", t);
                new Handler(Looper.getMainLooper()).post(() -> legacyInstall(a, apk));
            }
        }, "apk-install").start();
    }

    private static void commitSession(Context ctx, File apk) throws Exception {
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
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

    /** نتيجة الجلسة: عرض نافذة التأكيد إن طلبها النظام، أو رسالة واضحة عند الفشل. */
    public static final class Result extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) {
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    try { ctx.startActivity(confirm); } catch (Throwable t) { Log.w(TAG, "confirm failed", t); }
                }
                return;
            }
            if (status == PackageInstaller.STATUS_SUCCESS) return;   // البرنامج يُغلق ويُستبدل؛ الإشعار من Updated
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            Log.w(TAG, "install status " + status + " " + msg);
            if (status == PackageInstaller.STATUS_FAILURE_ABORTED) return;   // العميل ضغط إلغاء
            String text;
            if (status == PackageInstaller.STATUS_FAILURE_STORAGE) text = "تعذّر تثبيت التحديث: لا توجد مساحة كافية في الجهاز.";
            else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE)
                text = "تعذّر تثبيت التحديث على هذا الجهاز. نزّله من موقع almezo.store وثبّته يدوياً.";
            else if (status == PackageInstaller.STATUS_FAILURE_BLOCKED) text = "منع الجهاز تثبيت التحديث. اسمح بتثبيت التطبيقات من مشغل الميزو ثم أعد المحاولة.";
            else text = "تعذّر تثبيت التحديث، حاول مرة أخرى.";
            try { Toast.makeText(ctx, text, Toast.LENGTH_LONG).show(); } catch (Throwable ignored) { }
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
                        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                        .setSilent(true)
                        .setAutoCancel(true)
                        .setContentIntent(pi);
                nm.notify(0x5550, b.build());
            } catch (Throwable t) {
                Log.w(TAG, "updated notification failed", t);
            }
        }
    }
}
