package com.almezo.servers.nat;

import android.os.Looper;
import android.util.Log;

/**
 * حارس واحد للأعطال غير المتوقعة، يُركَّب مرة واحدة لكل عمر التطبيق.
 *
 * - خطأ في خيط خلفي (تحميل قائمة، صورة، ترجمة…): يُسجَّل فقط ولا يُغلق التطبيق كله على المشاهد.
 * - خطأ في خيط الواجهة: يُترك لمعالج النظام. ابتلاعه يترك شاشة متجمدة لا تستجيب (الخيط نفسه انتهى)،
 *   وهذا أسوأ من إغلاق التطبيق وإعادة فتحه.
 *
 * كان المشغل يركّب معالجاً خاصاً به يبتلع أخطاء الواجهة أيضاً، ثم يعيد القديم عند إغلاقه؛ وبقية
 * الشاشات بلا حماية، فأي خطأ عابر في خيط خلفي كان يغلق التطبيق.
 */
public final class CrashGuard {

    private static final String TAG = "MZCrashGuard";
    private static boolean installed;

    private CrashGuard() { }

    public static synchronized void install() {
        if (installed) return;
        installed = true;
        final Thread.UncaughtExceptionHandler system = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            boolean uiThread = thread == Looper.getMainLooper().getThread();
            Log.e(TAG, "uncaught on " + thread.getName() + (uiThread ? " (ui)" : ""), error);
            if (uiThread && system != null) system.uncaughtException(thread, error);
        });
    }
}
