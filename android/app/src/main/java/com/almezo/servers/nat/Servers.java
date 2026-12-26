package com.almezo.servers.nat;

import com.almezo.servers.R;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * خريطة أكواد السيرفرات، منقولة حرفياً من handleServerCode في splayer.js (وهي
 * الخريطة التي
 * يستخدمها المشغل فعلياً). ملاحظة: servers.json يذكر هوستاً مختلفاً للكود 002،
 * والمعتمد هنا
 * هو ما يستخدمه المشغل الحالي.
 */
public final class Servers {

    public static final class Server {
        public final String code;
        public final String host;
        public final String name;
        public final int logoRes;

        Server(String code, String host, String name, int logoRes) {
            this.code = code;
            this.host = host;
            this.name = name;
            this.logoRes = logoRes;
        }
    }

    private static final Map<String, Server> MAP = new LinkedHashMap<>();

    static {
        add("001", "http://cafott.com", "سيرفر اكس", R.drawable.srv_x);
        add("002", "http://nv2egy.com:80", "سيرفر نوفا", R.drawable.srv_nova);
        add("003", "http://mar22.sbs", "سيرفر مارفل", R.drawable.srv_marvel);
        add("004", "http://pk8dkz.mvten.net", "سيرفر مافين", R.drawable.srv_maven);
        add("005", "http://mgtv.pro", "سيرفر ميجا", R.drawable.srv_mega);
        add("006", "http://n1.new2027.xyz:80", "سيرفر نينجا", R.drawable.srv_ninja);
        add("007", "http://24.mhpro1.xyz:80", "سيرفر MH", R.drawable.srv_mh);

        // سيرفر الاختبار المحلي: يوجد صنفه في مجلد debug فقط، فلا يظهر هذا الكود في
        // نسخة الإصدار
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            String[] t = (String[]) dbg.getMethod("testServer").invoke(null);
            if (t != null)
                add(t[0], t[1], t[2], R.drawable.almezo_logo);
        } catch (Throwable ignored) {
        }
    }

    private static void add(String code, String host, String name, int logo) {
        MAP.put(code, new Server(code, host, name, logo));
    }

    private Servers() {
    }

    /** يقبل الأرقام العربية الهندية (٠٠١) كما في الويب. */
    public static String normalizeCode(String raw) {
        if (raw == null)
            return "";
        StringBuilder sb = new StringBuilder();
        for (char c : raw.trim().toCharArray()) {
            if (c >= '٠' && c <= '٩')
                sb.append((char) ('0' + (c - '٠')));
            else
                sb.append(c);
        }
        return sb.toString();
    }

    /** السيرفر بكوده، بهوسته الحالي (من قائمة المدير إن وُجدت فيها). */
    public static Server find(String code) {
        Server s = MAP.get(normalizeCode(code));
        if (s == null) return null;
        String live = LIVE.get(s.code);
        return live == null || live.equals(s.host) ? s : new Server(s.code, live, s.name, s.logoRes);
    }

    // ---------------------------------------------------------------- هوستات المدير
    //
    // المدير العام يغيّر هوست أي سيرفر من "مركز العملاء" في الموقع (وثيقة server_hosts/current،
    // قراءتها عامة). آخر قائمة وصلت تُحفظ في الجهاز، والحساب المحفوظ يأخذ هوست كوده منها عند كل
    // قراءة (Store.accounts) فلا يعيد العميل تسجيل الدخول. الهوستات المكتوبة أعلاه احتياط فقط.

    private static final String DOC_URL =
            "https://firestore.googleapis.com/v1/projects/almez0-servers/databases/(default)/documents/server_hosts/current";
    private static final String PREFS = "almezo_server_hosts";
    private static final java.util.regex.Pattern HOST_RE =
            java.util.regex.Pattern.compile("^https?://[A-Za-z0-9.-]+(:\\d{1,5})?$");

    private static volatile Map<String, String> LIVE = new java.util.HashMap<>();
    private static volatile boolean loaded = false;
    private static volatile long lastFetch = 0;
    private static final java.util.concurrent.atomic.AtomicBoolean fetching =
            new java.util.concurrent.atomic.AtomicBoolean(false);

    /** هوست صالح فقط (http(s)://اسم[:منفذ] بلا مسار)، وإلا null: قيمة تالفة لا تكسر المشغل. */
    static String cleanHost(String h) {
        if (h == null) return null;
        h = h.trim();
        while (h.endsWith("/")) h = h.substring(0, h.length() - 1);
        return HOST_RE.matcher(h).matches() ? h : null;
    }

    private static volatile android.content.Context appCtx;

    /** فشل طلب للوحة IPTV: جلب قائمة المدير إن مضت دقيقة على آخر جلب. */
    static void onPanelFailure() {
        android.content.Context c = appCtx;
        if (c != null) refresh(c, 60L * 1000, null);
    }

    /** تحميل آخر قائمة محفوظة في الجهاز (مرة واحدة في عمر العملية). */
    public static void load(android.content.Context ctx) {
        if (ctx != null && appCtx == null) appCtx = ctx.getApplicationContext();
        if (loaded || ctx == null) return;
        synchronized (Servers.class) {
            if (loaded) return;
            try {
                String raw = ctx.getApplicationContext()
                        .getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE)
                        .getString("hosts", null);
                if (raw != null) LIVE = parse(new org.json.JSONObject(raw));
                names = null;
            } catch (Throwable ignored) { }
            loaded = true;
        }
    }

    private static Map<String, String> parse(org.json.JSONObject o) {
        Map<String, String> out = new java.util.HashMap<>();
        java.util.Iterator<String> it = o.keys();
        while (it.hasNext()) {
            String code = it.next();
            String h = cleanHost(o.optString(code, null));
            if (code.matches("\\d{3}") && h != null) out.put(code, h);
        }
        return out;
    }

    /** هوست الحساب الآن: قائمة المدير، ثم المحفوظ مع الحساب، ثم المكتوب هنا. */
    public static String hostFor(String code, String stored) {
        String c = normalizeCode(code);
        String live = LIVE.get(c);
        if (live != null) return live;
        if (stored != null && !stored.isEmpty()) return stored;
        Server s = MAP.get(c);
        return s != null ? s.host : "";
    }

    /**
     * جلب قائمة المدير في الخلفية (وثيقة واحدة، لا يمس سيرفرات IPTV). لا يتكرر قبل minGapMs.
     * onChanged يُنادى على الخيط الرئيسي فقط إن تغيّر هوست أي سيرفر.
     */
    public static void refresh(android.content.Context ctx, long minGapMs, Runnable onChanged) {
        if (ctx == null) return;
        final android.content.Context app = ctx.getApplicationContext();
        load(app);
        if (System.currentTimeMillis() - lastFetch < minGapMs) return;
        new Thread(() -> fetch(app, onChanged), "server-hosts").start();
    }

    /** من خيط خلفي، قبل الحكم بأن السيرفر لا يعمل: أحدث قائمة (مرة في الدقيقة على الأكثر). */
    static void refreshNow(android.content.Context app) {
        load(app);
        if (System.currentTimeMillis() - lastFetch >= 60_000L) { fetch(app, null); return; }
        // جلب بدأه فشل آخر قبل لحظات: ننتظر نتيجته بدل الحكم قبلها
        for (int i = 0; i < 40 && fetching.get(); i++) {
            try { Thread.sleep(100); } catch (InterruptedException e) { return; }
        }
    }

    private static void fetch(android.content.Context app, Runnable onChanged) {
        if (!fetching.compareAndSet(false, true)) return;
        lastFetch = System.currentTimeMillis();
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) java.net.URI.create(docUrl()).toURL().openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(12000);
            c.setUseCaches(false);
            if (c.getResponseCode() != 200) return; // لا وثيقة بعد (لم يحفظ المدير شيئاً) = لا تغيير
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            try (java.io.InputStream in = c.getInputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
            }
            org.json.JSONObject doc = new org.json.JSONObject(
                    new String(bos.toByteArray(), java.nio.charset.StandardCharsets.UTF_8)).getJSONObject("fields");
            Vpn.setReady(app, vpnCount(doc));
            org.json.JSONObject f = doc.getJSONObject("hosts").getJSONObject("mapValue").optJSONObject("fields");
            if (f == null) return;
            org.json.JSONObject flat = new org.json.JSONObject();
            java.util.Iterator<String> it = f.keys();
            while (it.hasNext()) {
                String code = it.next();
                org.json.JSONObject v = f.optJSONObject(code);
                if (v != null) flat.put(code, v.optString("stringValue", ""));
            }
            Map<String, String> next = parse(flat);
            if (next.isEmpty()) return;
            boolean changed = !next.equals(LIVE);
            LIVE = next;
            names = null;
            app.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE)
                    .edit().putString("hosts", new org.json.JSONObject(next).toString()).apply();
            if (changed && onChanged != null) {
                new android.os.Handler(android.os.Looper.getMainLooper()).post(onChanged);
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) c.disconnect();
            fetching.set(false);
        }
    }

    /** عدد دول VPN الجاهزة، تكتبه دالة الموقع في الوثيقة نفسها (vpn.n). */
    private static int vpnCount(org.json.JSONObject fields) {
        try {
            return Integer.parseInt(fields.getJSONObject("vpn").getJSONObject("mapValue").getJSONObject("fields")
                    .getJSONObject("n").getString("integerValue"));
        } catch (Exception none) {
            return 0;
        }
    }

    private static volatile java.util.Set<String> names;

    /** هل هذا المضيف أحد سيرفرات الاشتراكات (من قائمة المدير أو المكتوبة هنا)؟ */
    static boolean isPanel(String host) {
        java.util.Set<String> s = names;
        if (s == null) {
            s = new java.util.HashSet<>();
            for (Server x : MAP.values()) s.add(name(x.host));
            for (String x : LIVE.values()) s.add(name(x));
            names = s;
        }
        return s.contains(host);
    }

    private static String name(String url) {
        return url.replaceFirst("^https?://", "").replaceFirst("[:/].*$", "").toLowerCase(java.util.Locale.ROOT);
    }

    /** نسخة التطوير وحدها تقرأ القائمة من سيرفر الاختبار المحلي (المحاكي بلا إنترنت). */
    private static String docUrl() {
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            Object u = dbg.getMethod("serverHostsUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return DOC_URL;
    }
}
