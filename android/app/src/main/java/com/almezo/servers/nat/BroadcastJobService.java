package com.almezo.servers.nat;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** الفحص الدوري لإشعارات المدير وتذكير انتهاء الاشتراك والتطبيق مغلق (BroadcastNotifier، ExpiryReminder). */
public class BroadcastJobService extends JobService {

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            BroadcastNotifier.checkNow(getApplicationContext());
            ExpiryReminder.checkNow(getApplicationContext()); // تذكير يومي بتجديد الاشتراك المنتهي
            MatchReminder.checkDue(getApplicationContext()); // احتياط "ذكّرني" لو مُسح المنبّه (إعادة تشغيل الجهاز)
            TvHome.background(getApplicationContext()); // صفوف شاشة التلفزيون: مباريات اليوم مش البارح، وحساب منتهي = تنمسح
            jobFinished(params, false);
        }, "broadcast-job").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
