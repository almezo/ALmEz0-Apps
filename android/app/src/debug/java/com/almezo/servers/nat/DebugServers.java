package com.almezo.servers.nat;

/**
 * سيرفر اختبار محلي — موجود في نسخة التطوير (debug) فقط، ولا يُضمَّن أبداً في نسخة الإصدار.
 * يسمح باختبار كل شاشات المشغل الأصلي في المحاكي (10.0.2.2 = جهاز الكمبيوتر المضيف).
 */
public final class DebugServers {
    private DebugServers() { }

    /** إشعارات المدير من سيرفر الاختبار بدل Firestore الحقيقي (فلا يُرسَل شيء للعملاء). */
    /** جدول المباريات من سيرفر اختبار محلي (scratchpad/sports_mock.py) بدل وثيقة sports/schedule. */
    public static String sportsScheduleUrl() {
        return "http://10.0.2.2:8766/sports/schedule";
    }

    public static String broadcastQueryUrl() {
        return "http://10.0.2.2:8765/firestore:runQuery";
    }

    /** فحص الحظر في المشغل الأصلي من سيرفر الاختبار بدل loginGuard الحقيقي. */
    public static String guardUrl() {
        return "http://10.0.2.2:8765/loginGuard";
    }

    /** حضور مستخدمي المشغل إلى سيرفر الاختبار بدل playerPing الحقيقي. */
    public static String presenceUrl() {
        return "http://10.0.2.2:8765/playerPing";
    }

    /** ملف الإصدار من سيرفر الاختبار (المحاكي بلا إنترنت) لتجربة صندوق التحديث. */
    public static String versionUrl() {
        return "http://127.0.0.1:8765/version.json";
    }

    public static String[] testServer() {
        return new String[]{"999", "http://10.0.2.2:8765", "سيرفر تجريبي"};
    }
}
