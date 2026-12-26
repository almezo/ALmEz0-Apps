package com.almezo.servers.nat;

import android.os.SystemClock;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.util.Collections;
import java.util.Locale;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;

/**
 * ذاكرة رفض سيرفر الـ IPTV (لهذه الجلسة، لكل سيرفر وشبكة).
 *
 * السيرفرات تحظر عنوان الشبكة عند كثرة الطلبات، وتكرار الطلب أثناء الحظر يطيله. لذلك بعد الرفض:
 * - طلبات لم يطلبها المشاهد (تحديث هادئ، تأكيد التاريخ، دليل القناة) تتوقف عشر دقائق.
 * - سيرفر تأكد أنه يرفض الشبكة كلها (PlayDoctor): التشغيل التالي يُجرَّب مرتين بدل ست.
 * أي نجاح أو انتقال لشبكة أخرى يمحو ذلك فوراً، وضغطة المشاهد نفسه لا تُمنع أبداً.
 */
public final class PanelGuard {

    private static final long REST_MS = 10 * 60_000L;

    private static final class Mark {
        final long at = SystemClock.elapsedRealtime();
        final String net = network();
        final String note;
        Mark(String note) { this.note = note == null ? "" : note; }
        boolean valid() { return SystemClock.elapsedRealtime() - at < REST_MS && net.equals(network()); }
    }

    /** رفض طلبات المعلومات، ورفض البث نفسه: لوحات كثيرة تقبل الأول وترفض الثاني. */
    private static final ConcurrentHashMap<String, Mark> API = new ConcurrentHashMap<>(), STREAM = new ConcurrentHashMap<>();

    private PanelGuard() { }

    /**
     * رفض صريح: حد اتصالات أو حظر أو ضغط، لا ملف مفقود (404) ولا عطل (5xx). بعض اللوحات لها رموز خاصة
     * خارج المعروف (456 و458 و884 مثلاً).
     */
    public static boolean refusal(int code) {
        return code == 401 || code == 403 || code == 405 || code == 406 || code == 409 || code == 423 || code == 429
                || (code >= 450 && code <= 499) || (code >= 600 && code <= 999);
    }

    /** رد يستحق انتظاراً هادئاً ثم المحاولة من جديد. 405 و406 تخص صيغة الرابط، فتُجرَّب الصيغة الأخرى. */
    public static boolean busy(int code) {
        return code != 405 && code != 406 && (refusal(code) || (code >= 500 && code < 600));
    }

    static void apiRefused(String url) { put(API, url, null); }

    static void apiOk(String url) { drop(API, url); }

    /** السيرفر رفض طلباً على هذه الشبكة قبل قليل: الطلب الخفي ينتظر. */
    public static boolean resting(String url) { return find(API, url) != null; }

    /** تأكد أن السيرفر يرفض البث على هذه الشبكة كلها. isp = اسم شركة الإنترنت إن عُرف. */
    static void streamBlocked(String url, String isp) { put(STREAM, url, isp); }

    /** اشتغل بث من هذا السيرفر: لا حظر. */
    public static void streamOk(String url) { drop(STREAM, url); }

    public static boolean isStreamBlocked(String url) { return find(STREAM, url) != null; }

    /** اسم الشركة المحفوظ مع الحظر، أو فارغ. */
    static String blockedIsp(String url) {
        Mark m = find(STREAM, url);
        return m == null ? "" : m.note;
    }

    /**
     * آخر لحظة كان فيها بث من هذا السيرفر مفتوحاً على هذا الجهاز. السيرفر يبقى يحسب الاتصال المغلق ثواني بعدها،
     * فالرفض وقتها عادي ويزول بالانتظار؛ أما رفض جهاز لم يشاهد شيئاً منذ دقيقة فسببه غير ذلك.
     */
    private static final ConcurrentHashMap<String, Long> LAST_STREAM = new ConcurrentHashMap<>();

    public static void streaming(String url) {
        String k = key(url);
        if (!k.isEmpty()) LAST_STREAM.put(k, SystemClock.elapsedRealtime());
    }

    static long idleMs(String url) {
        Long at = LAST_STREAM.get(key(url));
        return at == null ? Long.MAX_VALUE : SystemClock.elapsedRealtime() - at;
    }

    // ------------------------------------------------------------------

    private static void put(ConcurrentHashMap<String, Mark> map, String url, String note) {
        String k = key(url);
        if (!k.isEmpty()) map.put(k, new Mark(note));
    }

    private static void drop(ConcurrentHashMap<String, Mark> map, String url) {
        if (!map.isEmpty()) map.remove(key(url));
    }

    private static Mark find(ConcurrentHashMap<String, Mark> map, String url) {
        if (map.isEmpty()) return null;
        String k = key(url);
        Mark m = map.get(k);
        if (m == null) return null;
        if (m.valid()) return m;
        map.remove(k, m);
        return null;
    }

    private static String key(String url) {
        try {
            URL u = new URL(url);
            return (u.getHost() + ":" + (u.getPort() > 0 ? u.getPort() : u.getDefaultPort())).toLowerCase(Locale.ROOT);
        } catch (Throwable t) {
            return "";
        }
    }

    /** انقطعت الشبكة: بعد إعادة تشغيل الراوتر يكون العنوان أمام السيرفر جديداً ولو بقي عنوان الجهاز نفسه. */
    public static void forget() {
        API.clear();
        STREAM.clear();
    }

    /** بصمة الشبكة الحالية: عناوين الجهاز فيها (تتغير بين الواي فاي وبيانات الهاتف وVPN). */
    public static String network() {
        try {
            TreeSet<String> ips = new TreeSet<>();
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (a instanceof Inet4Address && !a.isLinkLocalAddress()) ips.add(a.getHostAddress());
                }
            }
            return ips + Vpn.tag();
        } catch (Throwable t) {
            return "";
        }
    }
}
