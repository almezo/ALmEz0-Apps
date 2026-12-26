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

    /** أرقام جودة البث إلى سيرفر الاختبار بدل playerStats الحقيقي. */
    public static String statsUrl() {
        return "http://127.0.0.1:8765/playerStats";
    }

    /** حركات المشغل الأصلي (الرادار) إلى سيرفر الاختبار بدل logEvent الحقيقي. */
    public static String logEventUrl() {
        return "http://10.0.2.2:8765/logEvent";
    }

    /** ملاحظات العملاء (رأيك يهمنا) إلى سيرفر الاختبار بدل submitFeedback الحقيقي (فلا يصل شيء للمدير). */
    public static String feedbackUrl() {
        return "http://10.0.2.2:8765/submitFeedback";
    }

    /** ملف الإصدار من سيرفر الاختبار (المحاكي بلا إنترنت) لتجربة صندوق التحديث. */
    public static String versionUrl() {
        return "http://127.0.0.1:8765/version.json";
    }

    /** ملف تحديث APK من سيرفر الاختبار المحلي (لتجربة التثبيت بجلسة PackageInstaller على المحاكي). */
    public static boolean allowApkUrl(String url) {
        return url != null && url.startsWith("http://127.0.0.1:8765/");
    }

    /** قائمة هوستات المدير من سيرفر الاختبار بدل وثيقة server_hosts/current الحقيقية. */
    public static String serverHostsUrl() {
        return "http://127.0.0.1:8765/server_hosts";
    }

    /** «هل الإنترنت يعمل؟» و«ما شركة الإنترنت؟» في فاحص السبب (المحاكي بلا إنترنت). */
    public static String internetUrl() {
        return "http://10.0.2.2:8765/generate_204";
    }

    public static String ispUrl() {
        return "http://10.0.2.2:8765/isp";
    }

    /** دول VPN من سيرفر الاختبار: تصاريح لخوادم خروج محلية (player-lab/vpn). */
    public static String vpnTicketUrl() {
        return "http://10.0.2.2:8765/vpnTicket";
    }

    public static String[] testServer() {
        return new String[]{"999", "http://10.0.2.2:8765", "سيرفر تجريبي"};
    }
}
