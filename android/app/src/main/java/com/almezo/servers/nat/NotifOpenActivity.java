package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.almezo.servers.MainActivity;

/**
 * الضغط على إشعار في شريط الإشعارات. كان رابط الإشعار يُمرَّر للتطبيق ولا يقرؤه أحد، فإشعار
 * فيه رابط (واتساب، صفحة التحديث، عرض) كان يفتح التطبيق فقط. هنا: يُحسب الضغط، ثم يُفتح الرابط
 * إن وُجد (واتساب يفتح الرابط بنفسه)، وإلا يفتح التطبيق. شاشة بلا واجهة تُغلق فوراً.
 */
public class NotifOpenActivity extends Activity {

    public static final String EXTRA_ID = "notifId";
    public static final String EXTRA_URL = "actionUrl";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        String id = in != null ? in.getStringExtra(EXTRA_ID) : null;
        String url = in != null ? in.getStringExtra(EXTRA_URL) : null;
        NotifTracker.click(this, id);

        boolean opened = false;
        if (BroadcastNotifier.OPEN_INBOX_URL.equals(url)) {
            NotificationsDialog.setPendingOpen(this);
            url = null;
        }
        if (url != null && url.matches("(?i)^https?://\\S+$")) {
            try {
                Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
                view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(view);
                opened = true;
            } catch (Exception ignored) { }
        }
        // فيلم/مسلسل: تفتحه أول شاشة للمشغل تظهر بحساب مفعّل (BaseActivity.onResume)
        ContentLink link = opened ? null : ContentLink.fromIntent(in);
        if (link != null) ContentLink.setPending(this, link);
        if (!opened && !bringAppToFront(this)) {
            // البرنامج غير مفتوح: شاشة البداية، وهي تفتح المشغل مباشرة إن كانت ضغطة تنتظره
            Intent main = new Intent(this, MainActivity.class);
            main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(main);
        }
        finish();
        overridePendingTransition(0, 0);
    }

    /**
     * إحضار البرنامج كما تركه العميل (المشغل غالباً). أي تشغيل لـMainActivity (singleTask) كان يغلق
     * كل شاشات المشغل فوقها ويكشف صفحة البوابة، فنُقدّم مهمة البرنامج الموجودة نفسها بدل ذلك.
     */
    static boolean bringAppToFront(Activity a) {
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) a.getSystemService(ACTIVITY_SERVICE);
            if (am == null) return false;
            for (android.app.ActivityManager.AppTask t : am.getAppTasks()) {
                android.app.ActivityManager.RecentTaskInfo info = t.getTaskInfo();
                android.content.ComponentName base = info != null && info.baseIntent != null ? info.baseIntent.getComponent() : null;
                // مهمة فارغة (بعد الخروج بالرجوع مرتين) تبقى في القائمة بلا شاشات: تقديمها لا يُظهر شيئاً
                boolean alive = android.os.Build.VERSION.SDK_INT >= 29
                        ? info != null && info.numActivities > 0
                        : info != null && info.id != -1;
                if (alive && base != null && MainActivity.class.getName().equals(base.getClassName())) {
                    t.moveToFront();
                    return true;
                }
            }
        } catch (Throwable ignored) { }
        return false;
    }
}
