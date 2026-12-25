package com.almezo.servers.nat;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * استقبال إشعارات المدير فوراً عبر FCM، حتى والتطبيق مغلق.
 *
 * دالة pushBroadcastNotification في functions/index.js ترسل كل إشعار جديد إلى موضوع
 * "broadcast" كرسالة بيانات (data) لا رسالة عرض، فيصل إلى هنا في كل الحالات ونعرضه نحن:
 * بنفس القناة والشكل، وبنفس سجل المعروض المشترك مع الفحص الدوري وصفحة الويب
 * (BroadcastNotifier.markSeen)، فلا يظهر الإشعار مرتين مهما وصل من أكثر من طريق.
 */
public class PushService extends FirebaseMessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> d = message.getData();
        String title = null;
        String body = null;
        String id = null;
        String actionUrl = null;
        String type = "";
        String image = "";
        long ts = 0;

        if (d != null && !d.isEmpty()) {
            id = d.get("id");
            title = d.get("title");
            body = d.get("message");
            actionUrl = d.get("actionUrl");
            if (d.get("type") != null) type = d.get("type");
            // صورة https تصل في الرسالة؛ المرفوعة من الجهاز أكبر من حد FCM فتُجلب من وثيقة الإشعار
            if (d.get("image") != null) image = d.get("image");
            else if ("1".equals(d.get("hasImage"))) image = "#doc";
            try { ts = Long.parseLong(d.get("ts")); } catch (Exception ignored) { }
            // ردّ الإدارة على ملاحظة العميل: الإشعار يقول «لديك رد» فقط (لا نص الرد في رسالة Push)،
            // والضغط عليه يفتح صندوق الإشعارات، وفيه الرد كاملاً بعد التحقق من الحساب.
            if ("feedback_reply".equals(d.get("kind")) && (actionUrl == null || actionUrl.isEmpty())) {
                actionUrl = BroadcastNotifier.OPEN_INBOX_URL;
            }
        }
        if (message.getNotification() != null) {
            RemoteMessage.Notification n = message.getNotification();
            if (title == null || title.isEmpty()) title = n.getTitle();
            if (body == null || body.isEmpty()) body = n.getBody();
        }
        if (id == null || id.isEmpty()) {
            id = "alert_" + (ts > 0 ? ts : System.currentTimeMillis());
        }
        if (BroadcastNotifier.isAppForeground() && !InAppBanner.hasNativeScreen()) {
            // داخل صفحة الويب في التطبيق: هي تعرض مربعها بنفسها. نسجل الإشعار كمرئي فقط.
            // (داخل شاشات المشغل الأصلي كان الإشعار يُسجَّل هنا ولا يظهر أي شيء: لا مربع ولا شريط.)
            BroadcastNotifier.markSeen(this, id, ts);
            return;
        }
        // نوع أطفأه العميل من إعدادات الإشعارات داخل المشغل: يبقى في صندوق الإشعارات فقط
        if (BroadcastNotifier.markSeen(this, id, ts) && NotifPrefs.wants(this, type)) {
            // صورة مرفوعة من لوحة المدير (أكبر من حد FCM): تُجلب مرة واحدة هنا (خيط خلفي) لتظهر في المربع والشريط معاً
            if ("#doc".equals(image)) image = BroadcastNotifier.docImage(id);
            // تذكير الخدمة للمناديب يُعاد كل نصف ساعة: لا يبقى في الشريط إلا آخره
            if (d != null && "duty_remind".equals(d.get("kind"))) BroadcastNotifier.replacePrevious(this, "duty_remind", id);
            InAppBanner.setNextImage(image);
            BroadcastNotifier.show(this, id, title, body, actionUrl, type, image, ContentLink.fromMap(d));
        }
    }

    @Override
    public void onNewToken(@NonNull String token) {
        // لا نحتاج الرمز: الإرسال عبر موضوع "broadcast" لا إلى أجهزة بعينها
        BroadcastNotifier.subscribePush(this);
    }
}
