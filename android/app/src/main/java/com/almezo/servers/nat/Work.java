package com.almezo.servers.nat;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * خيوط الأعمال التي لا تخص سيرفر المشترك: المباريات والإشعارات وترجمة القصة ومساعد الميزو.
 *
 * كانت تعمل على Xtream.IO (خيطان فقط، عمداً، حتى لا تُتعب اللوحة)؛ وطلب واحد بطيء منها (جوجل محجوبة في
 * بعض الشبكات: حتى 36 ثانية للترجمة و60 للمساعد) كان يوقف فتح القوائم وصفحات الأفلام خلفه.
 */
public final class Work {

    /** خمسة خيوط تُفتح عند الحاجة وتُغلق بعد 20 ثانية بلا عمل. */
    public static final ExecutorService NET = pool(5, "mz-net");
    /**
     * أسئلة ينتظرها المشاهد الآن (لماذا لم يعمل هذا المحتوى؟). مسار خاص: عند فتح البرنامج على شبكة سيئة تنشغل
     * خيوط NET كلها بمهلات المواقع الأخرى، وكان السؤال عن الحساب يتأخر خلفها سبع ثوانٍ.
     */
    public static final ExecutorService ASK = pool(3, "mz-ask");

    private Work() { }

    /** هل الجهاز متصل بشبكة الآن؟ (بلا أي طلب؛ يُستعمل لاختيار الرسالة ولإعادة المحاولة عند عودة الشبكة) */
    public static boolean online(android.content.Context c) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager)
                    c.getApplicationContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            if (cm == null || cm.getActiveNetwork() != null) return true;
            // أجهزة تلفاز رخيصة لا تسجّل شبكة السلك في أندرويد مع أن الإنترنت يعمل: نسأل بطاقات الشبكة نفسها
            for (java.net.NetworkInterface n : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (java.net.InetAddress a : java.util.Collections.list(n.getInetAddresses())) {
                    if (a instanceof java.net.Inet4Address && !a.isLoopbackAddress() && !a.isLinkLocalAddress()) return true;
                }
            }
            return false;
        } catch (Throwable t) {
            return true;
        }
    }

    private static ExecutorService pool(int threads, String name) {
        ThreadPoolExecutor p = new ThreadPoolExecutor(threads, threads, 20, TimeUnit.SECONDS, new LinkedBlockingQueue<>(), r -> {
            Thread t = new Thread(r, name);
            t.setPriority(Thread.NORM_PRIORITY - 1);
            return t;
        });
        p.allowCoreThreadTimeOut(true);
        return p;
    }
}
