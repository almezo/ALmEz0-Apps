package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * اختيارات العميل للإشعارات داخل المشغل (نفس مفاتيح جرس الموقع في firebase-config.js):
 * المباريات القوية، الأفلام والمسلسلات الجديدة، العروض والتخفيضات، وصوت الإشعار.
 * كان زر الإعدادات يفتح إعدادات النظام، وهي غير موجودة في أغلب صناديق التلفاز.
 * التحديثات والتنبيهات المهمة تصل دائماً، وكذلك تذكيرات المباريات التي طلبها العميل بنفسه.
 */
public final class NotifPrefs {

    public static final String MATCH = "match";
    public static final String CONTENT = "content";
    public static final String PROMO = "promo";
    public static final String SOUND = "sound";

    private static final String PREFS = "almezo_notif_prefs";

    private NotifPrefs() { }

    private static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static boolean get(Context c, String key) {
        try { return sp(c).getBoolean(key, true); } catch (Throwable t) { return true; }
    }

    public static void set(Context c, String key, boolean on) {
        try { sp(c).edit().putBoolean(key, on).apply(); } catch (Throwable ignored) { }
    }

    /** هل يريد العميل إشعارات المدير من هذا النوع؟ (أي نوع آخر يصل دائماً) */
    public static boolean wants(Context c, String type) {
        if (c == null || type == null) return true;
        switch (type) {
            case "match": return get(c, MATCH);
            case "content": return get(c, CONTENT);
            case "promo":
            case "product": return get(c, PROMO);
            default: return true;
        }
    }

    public static boolean sound(Context c) {
        return c == null || get(c, SOUND);
    }
}
