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
        if (url != null && url.matches("(?i)^https?://\\S+$")) {
            try {
                Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
                view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(view);
                opened = true;
            } catch (Exception ignored) { }
        }
        if (!opened) {
            Intent main = new Intent(this, MainActivity.class);
            main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(main);
        }
        finish();
        overridePendingTransition(0, 0);
    }
}
