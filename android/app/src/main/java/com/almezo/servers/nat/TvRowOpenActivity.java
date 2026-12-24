package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

import com.almezo.servers.MainActivity;

/**
 * الضغط على بطاقة من صفوف الميزو في شاشة التلفزيون الرئيسية (TvHome). شاشة بلا واجهة تُغلق فوراً:
 * الفيلم/المسلسل يُحفظ كضغطة منتظرة (ContentLink، نفس طريق الإشعارات) وتفتحه أول شاشة للمشغل تظهر
 * بحساب مفعّل؛ بطاقة مباراة تفتح جدول المباريات. لازم تكون exported لأن شاشة التلفزيون هي اللي تفتحها،
 * ولذلك ما تثقش في أي شيء غير نوع العمل واسمه (البحث يصير في سيرفر العميل نفسه، ولا رابط خارجي يفتح).
 */
public class TvRowOpenActivity extends Activity {

    static final String EXTRA_OPEN = "tvOpen";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        try {
            if (in != null && "matches".equals(in.getStringExtra(EXTRA_OPEN))) {
                TvHome.setPendingMatches(this);
            } else {
                ContentLink link = ContentLink.fromIntent(in);
                if (link != null) ContentLink.setPending(this, link);
            }
        } catch (Throwable ignored) { }
        if (!NotifOpenActivity.bringAppToFront(this)) {
            Intent main = new Intent(this, MainActivity.class);
            main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(main);
        }
        finish();
        overridePendingTransition(0, 0);
    }
}
