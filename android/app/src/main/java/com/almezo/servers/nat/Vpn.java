package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * VPN الميزو: طلبات سيرفر الاشتراك وحدها (القوائم والبث) تمر باتصال مشفّر إلى خادم للميزو في دولة أخرى
 * (vpn/relay.js)، فتصل إلى السيرفر من عنوان ذلك الخادم. ينفع حين تحجب شركة الإنترنت السيرفر، أو يحظر السيرفر
 * عنوان العميل.
 *
 * لا يحتاج إذن VPN من أندرويد ولا يمس بقية التطبيقات: باب محلي (127.0.0.1) داخل البرنامج، يأخذ إليه ProxySelector
 * طلبات HttpURLConnection وExoPlayer وGlide الخاصة بالسيرفر، وكل اتصال يُمرَّر كما هو داخل TLS.
 *
 * فشل الخادم نفسه لا يظهر رداً من سيرفر الاشتراك: يُقطع الاتصال المحلي، فتعمل قواعد انقطاع الشبكة الموجودة في
 * المشغل والقوائم والتنزيلات كما هي، والسبب محفوظ في trouble().
 *
 * نفس القواعد في electron/vpn.js بمشغل الكمبيوتر.
 */
public final class Vpn {

    public static final int OFF = 0, CONNECTING = 1, ON = 2, LOST = 3;
    /** أسرع دولة، والانتقال إلى غيرها وحده إذا توقفت. */
    public static final String AUTO = "auto";

    private static final String TAG = "MZVPN", PREFS = "almezo_vpn";
    private static final String TICKET_URL = "https://us-central1-almez0-servers.cloudfunctions.net/vpnTicket";
    /** مدة التصريح ثلاثة أيام، ونجدده قبل نهايته بنصف يوم. */
    private static final long RENEW_MS = 12 * 3600_000L;
    private static final long SPARE_MS = 55_000L;
    private static final int CONNECT_MS = 5000;

    /** خادم خروج كما وصفه الموقع، ومعه تصريح هذا الجهاز عليه. */
    public static final class Exit {
        public final String id, name, country, city;
        final String host, fp, ticket;
        final int port, load;
        final boolean up;
        /** زمن الوصول إليه بالميلي ثانية. 0 لم يُقس بعد، و-1 لا يرد. */
        public volatile int ping;
        /** حتى متى نتجنبه في الاختيار التلقائي: لم يرد، أو لا يقبله سيرفر الاشتراك. */
        volatile long avoid;
        /** آخر مرة فشل فيها اتصال به مع أنه يرد على القياس. */
        volatile long flaky;
        private volatile SSLSocketFactory tls;

        Exit(JSONObject o) {
            id = o.optString("id", "");
            name = o.optString("name", "");
            country = o.optString("country", "").toUpperCase(Locale.ROOT);
            city = o.optString("city", "");
            host = o.optString("host", "");
            fp = o.optString("fp", "").toLowerCase(Locale.ROOT);
            ticket = o.optString("ticket", "");
            port = o.optInt("port", 443);
            load = o.optInt("load", 0);
            up = o.optBoolean("up", true);
        }

        boolean valid() { return !id.isEmpty() && IPV4.matcher(host).matches() && port > 0 && port < 65536 && fp.length() == 64 && !ticket.isEmpty(); }

        int score() { return Math.max(1, ping) + load * 2 + (up ? 0 : 400); }

        InetSocketAddress address() throws IOException {
            String[] p = host.split("\\.");
            byte[] b = new byte[4];
            for (int i = 0; i < 4; i++) b[i] = (byte) Integer.parseInt(p[i]);
            return new InetSocketAddress(InetAddress.getByAddress(b), port);
        }

        /** الشهادة ليست من جهة عامة: تُقبل واحدة فقط، بصمتها وصلت مع التصريح من موقع الميزو. */
        SSLSocketFactory tls() throws IOException {
            SSLSocketFactory f = tls;
            if (f != null) return f;
            try {
                X509TrustManager pin = new X509TrustManager() {
                    @Override public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException { throw new CertificateException("client"); }
                    @Override public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
                        if (chain == null || chain.length == 0 || !fp.equals(sha256(chain[0].getEncoded()))) throw new CertificateException("pin");
                    }
                    @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                };
                SSLContext c = SSLContext.getInstance("TLS");
                c.init(null, new TrustManager[]{pin}, null);
                return tls = c.getSocketFactory();
            } catch (java.security.GeneralSecurityException e) {
                throw new IOException("tls", e);
            }
        }
    }

    private static final Pattern IPV4 = Pattern.compile("^\\d{1,3}(\\.\\d{1,3}){3}$");
    private static final Pattern IMAGE = Pattern.compile("\\.(jpe?g|png|webp|gif|ico|svg)$", Pattern.CASE_INSENSITIVE);

    private static volatile Context app;
    private static volatile int state = OFF;
    private static volatile int gen;
    /** المستخدم شغّل VPN: طلبات السيرفر تمر بالباب المحلي ولو كان الخادم متعثراً الآن. */
    private static volatile boolean want;
    private static volatile Exit exit;
    private static volatile String pick = AUTO, step = "", note = "";
    /** سيرفر الاشتراك يرد عبر هذا الخادم. */
    private static volatile boolean accepted = true;
    private static volatile List<Exit> exits = Collections.emptyList();
    private static volatile long until, lastTry = -1;
    private static volatile int ready;

    private Vpn() { }

    // ------------------------------------------------------------------ للشاشات

    /** قراءة المحفوظ مرة واحدة في عمر البرنامج، وتشغيل VPN من جديد إن كان يعمل عند الإغلاق. لا طلب هنا. */
    public static void start(Context c) {
        if (app != null || c == null) return;
        int g = 0;
        synchronized (Vpn.class) {
            if (app != null) return;
            Context a = c.getApplicationContext();
            Lang.isEnglish(a); // النصوص أدناه تُختار بلغة المشغل
            SharedPreferences p = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            ready = p.getInt("n", 0);
            pick = p.getString("pick", AUTO);
            until = p.getLong("until", 0);
            exits = parse(p.getString("list", ""));
            app = a;
            if (!p.getBoolean("on", false)) return;
            Exit e = byId(p.getString("last", ""));
            want = true;
            if (e != null && usable()) { exit = e; state = ON; }
            else { state = CONNECTING; g = ++gen; }
            if (!route()) { want = false; exit = null; state = OFF; return; }
            watchNetwork();
        }
        if (g > 0) dialSoon(g);
        else warm();
    }

    /** المدير أضاف خوادم تعمل، أو VPN شغال الآن. */
    public static boolean available() { return ready > 0 || state != OFF; }

    /** طلبات السيرفر تمر بخادم VPN (يعمل أو يحاول). */
    public static boolean on() { return want; }

    public static int state() { return state; }

    public static Exit current() { return exit; }

    public static String pick() { return pick; }

    public static List<Exit> exits() { return exits; }

    /** ما يجري أثناء الاتصال. */
    public static String step() { return step; }

    /** سبب التعذر أو التنبيه بعد انتهاء المحاولة، أو فارغ. */
    public static String note() { return note; }

    public static boolean accepted() { return accepted; }

    /** هل بقيت دولة أخرى نجربها؟ */
    static boolean others() { return exits.size() > 1; }

    /** اسم الدولة بلغة المشغل. */
    public static String where(Exit e) {
        if (e == null) return "";
        String s = new Locale("", e.country).getDisplayCountry(Lang.englishNow() ? Locale.ENGLISH : new Locale("ar"));
        return s == null || s.isEmpty() ? (e.name.isEmpty() ? e.country : e.name) : s;
    }

    public static String where() { return where(exit); }

    private static final CopyOnWriteArrayList<Runnable> WATCHERS = new CopyOnWriteArrayList<>();
    private static final Handler UI = new Handler(Looper.getMainLooper());

    /** تُنادى على الخيط الرئيسي عند كل تغيّر. */
    public static void watch(Runnable r) { WATCHERS.addIfAbsent(r); }

    public static void unwatch(Runnable r) { WATCHERS.remove(r); }

    private static final Runnable TELL = () -> { for (Runnable r : WATCHERS) r.run(); };

    private static void changed() { UI.removeCallbacks(TELL); UI.post(TELL); }

    /** عدد الدول الجاهزة كما كتبه الموقع في وثيقة الهوستات: الزر يظهر أو يختفي بلا طلب إضافي. */
    static void setReady(Context c, int n) {
        start(c);
        if (n < 0 || n == ready) return;
        ready = n;
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("n", n).apply();
        changed();
    }

    /** اتصال بدولة بعينها أو بالأسرع (AUTO)، ثم التأكد أن سيرفر الاشتراك يرد منها. */
    public static void connect(Context c, String country) {
        start(c);
        int g;
        synchronized (Vpn.class) {
            g = ++gen;
            pick = country == null || country.isEmpty() ? AUTO : country;
            state = CONNECTING;
            note = "";
            step = tr("جارٍ تجهيز الاتصال…", "Getting ready…");
        }
        changed();
        dialSoon(g);
    }

    /** سيرفر الاشتراك أو الخادم نفسه لا يعمل من الدولة الحالية: أسرع دولة غيرها. */
    public static void another(Context c) {
        Exit e = exit;
        if (e != null) e.avoid = now() + 30 * 60_000L;
        connect(c, AUTO);
    }

    public static void disconnect(Context c) {
        start(c);
        synchronized (Vpn.class) {
            gen++;
            want = false;
            exit = null;
            state = OFF;
            accepted = true;
            step = note = "";
            Vpn.class.notifyAll();
            if (ProxySelector.getDefault() instanceof Route) ProxySelector.setDefault(before);
            app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", false).apply();
        }
        PanelGuard.forget();
        IO.execute(() -> { closeAll(null); Downloads.routeChanged(); });
        changed();
    }

    /** قائمة الدول وسرعة كل منها لنافذة VPN. done على الخيط الرئيسي حين تصل القائمة أو يتعذر وصولها. */
    public static void look(Context c, Runnable done) {
        start(c);
        IO.execute(() -> {
            boolean ok = false;
            try { ok = list(false); } finally { UI.post(done); }
            if (!ok) return;
            measure(exits, 2500);
            changed();
        });
    }

    // ------------------------------------------------------------------ لبقية المشغل

    /** يميّز VPN وخادمه في بصمة الشبكة: رفض السيرفر لشبكة العميل لا يعني رفضه لهذه الدولة. */
    static String tag() {
        if (!want) return "";
        Exit e = exit;
        return "|vpn:" + (e == null ? "" : e.id);
    }

    private static volatile String why = "";
    private static volatile long whyAt = -1;

    /** سبب آخر اتصال قطعه الباب المحلي قبل لحظات (exit: خادم VPN نفسه لا يرد)، أو فارغ. */
    static String trouble() { return want && whyAt >= 0 && now() - whyAt < 25_000L ? why : ""; }

    // ------------------------------------------------------------------ الاتصال

    private static void dialSoon(int g) { new Thread(() -> { try { dial(g); } catch (Throwable t) { Log.w(TAG, "dial", t); end(g, unknown()); } }, "mz-vpn-dial").start(); }

    private static boolean stale(int g) { return g != gen; }

    private static void say(int g, String text) { if (!stale(g)) { step = text; changed(); } }

    private static void dial(int g) {
        if (!list(false)) {
            end(g, Work.online(app) ? tr("تعذر الوصول إلى خوادم VPN. أعد المحاولة بعد قليل.", "Could not reach the VPN servers. Try again in a moment.")
                    : tr("لا يوجد اتصال بالإنترنت.", "No internet connection."));
            return;
        }
        if (stale(g)) return;
        boolean auto = AUTO.equals(pick);
        Exit one = auto ? null : byId(pick);
        if (!auto && one == null) { auto = true; pick = AUTO; } // الدولة المحفوظة لم تعد في القائمة
        if (auto) say(g, tr("جارٍ اختيار أسرع دولة…", "Choosing the fastest country…"));
        else say(g, tr("جارٍ الاتصال ب" + where(one) + "…", "Connecting to " + where(one) + "…"));
        List<Exit> plan = plan(auto, one);
        if (plan.isEmpty() && !stale(g) && Work.online(app) && list(true)) { // ربما تغيّر عنوان الخادم عند الشركة المؤجرة
            if (!auto && (one = byId(pick)) == null) auto = true;
            plan = plan(auto, one);
        }
        Exit refused = null;
        for (int i = 0; i < plan.size() && i < 4; i++) {
            if (stale(g)) return;
            Exit e = plan.get(i);
            say(g, tr("جارٍ الاتصال ب" + where(e) + "…", "Connecting to " + where(e) + "…"));
            if (!hello(e)) { e.avoid = now() + 10 * 60_000L; continue; }
            if (!use(g, e)) return;
            say(g, tr("جارٍ التأكد من سيرفر اشتراكك…", "Checking your subscription server…"));
            PlayDoctor.Result r = PlayDoctor.server(app);
            if (stale(g)) return;
            if (r == null || !r.network() && !PlayDoctor.EXIT.equals(r.why)) { done(g, e, true, ""); return; }
            Log.i(TAG, "panel refuses " + e.id + ": " + r.why + " " + r.code);
            e.avoid = now() + 30 * 60_000L;
            if (refused == null) refused = e;
        }
        if (stale(g)) return;
        if (refused != null) {
            // VPN يعمل والسيرفر لا يرد منه: قد يكون السيرفر نفسه متوقفاً، فنبقى متصلين ونقول ما حدث
            if (!use(g, refused)) return;
            done(g, refused, false, !others() || plan.size() > 1
                    ? tr("اتصل VPN، لكن سيرفر اشتراكك لا يرد عبره الآن. قد يكون السيرفر متوقفًا مؤقتًا.", "The VPN is connected, but your subscription server does not answer through it now. The server may be down for a while.")
                    : tr("اتصل VPN، لكن سيرفر اشتراكك لا يقبل خادم " + where(refused) + ". اختر دولة أخرى أو «الأسرع تلقائيًا».",
                    "The VPN is connected, but your subscription server does not accept " + where(refused) + ". Choose another country or “Fastest (automatic)”."));
            return;
        }
        end(g, !Work.online(app) ? tr("لا يوجد اتصال بالإنترنت.", "No internet connection.")
                : auto || one == null ? tr("لا يرد أي خادم VPN الآن. أعد المحاولة بعد قليل.", "No VPN server is answering now. Try again in a moment.")
                : tr("خادم " + where(one) + " لا يرد الآن. اختر دولة أخرى أو «الأسرع تلقائيًا».", where(one) + " is not answering now. Choose another country or “Fastest (automatic)”."));
    }

    private static String unknown() { return tr("تعذر تشغيل VPN. أعد المحاولة بعد قليل.", "Could not start the VPN. Try again in a moment."); }

    /** الخوادم التي ترد الآن بترتيب الأفضلية. */
    private static List<Exit> plan(boolean auto, Exit one) {
        if (!auto && one == null) return new ArrayList<>();
        measure(auto ? exits : Collections.singletonList(one), auto ? 2500 : CONNECT_MS);
        if (!auto) return one.ping > 0 ? new ArrayList<>(Collections.singletonList(one)) : new ArrayList<>();
        return best(null);
    }

    private static List<Exit> best(Exit except) {
        List<Exit> out = new ArrayList<>();
        for (Exit e : exits) if (e.ping > 0 && (except == null || !e.id.equals(except.id))) out.add(e);
        final long t = now();
        Collections.sort(out, (a, b) -> a.avoid > t != b.avoid > t ? (a.avoid > t ? 1 : -1) : Integer.compare(a.score(), b.score()));
        return out;
    }

    /** زمن الوصول إلى كل خادم، بها معاً. */
    private static void measure(List<Exit> list, int ms) {
        final CountDownLatch left = new CountDownLatch(list.size());
        for (Exit e : list) {
            Runnable job = () -> {
                int best = -1;
                try {
                    for (int i = 0; i < 2; i++) {
                        long t0 = now();
                        try (Socket s = new Socket(Proxy.NO_PROXY)) {
                            s.connect(e.address(), ms);
                            int t = (int) Math.max(1, now() - t0);
                            best = best < 0 ? t : Math.min(best, t);
                        }
                    }
                } catch (Throwable ignored) {
                } finally {
                    e.ping = best;
                    left.countDown();
                }
            };
            try { IO.execute(job); } catch (Throwable full) { left.countDown(); }
        }
        try { left.await(ms + 500, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) { }
    }

    /** اتصال كامل بالخادم: الشهادة والتصريح ورد منه هو. */
    private static boolean hello(Exit e) {
        for (int i = 0; i < 2; i++) {
            Link l = null;
            try {
                l = open(e);
                l.raw.setSoTimeout(CONNECT_MS);
                l.out.write("GET http://mz.ping/ HTTP/1.1\r\nHost: mz.ping\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                l.out.flush();
                byte[] b = new byte[512];
                int n = l.in.read(b);
                String r = n > 0 ? reply(b, n) : "exit";
                if (r == null) return new String(b, 0, n, StandardCharsets.ISO_8859_1).startsWith("HTTP/1.1 200");
                if (!"ticket".equals(r) || !renew()) return false;
                Exit fresh = byId(e.id);
                if (fresh == null) return false;
                e = fresh;
            } catch (IOException x) {
                Log.i(TAG, "hello " + e.id + ": " + x);
                // شهادة غير المتوقعة: الخادم رُكّب من جديد، والقائمة الجديدة فيها بصمته
                Exit fresh = i == 0 && x instanceof SSLException && renew() ? byId(e.id) : null;
                if (fresh == null) return false;
                e = fresh;
            } finally {
                if (l != null) l.close();
            }
        }
        return false;
    }

    private static boolean use(int g, Exit e) {
        Exit old;
        synchronized (Vpn.class) {
            if (stale(g)) return false;
            Exit same = byId(e.id); // القائمة قد تتجدد أثناء المحاولة
            if (same != null) e = same;
            old = exit;
            exit = e;
            want = true;
            if (!route()) { want = false; exit = null; end(g, unknown()); return false; }
            Vpn.class.notifyAll();
            watchNetwork();
        }
        if (old != e) { PanelGuard.forget(); closeAll(e); }
        return true;
    }

    private static void done(int g, Exit e, boolean ok, String text) {
        synchronized (Vpn.class) {
            if (stale(g)) return;
            state = ON;
            accepted = ok;
            step = "";
            note = text;
            app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", true).putString("pick", pick).putString("last", e.id).apply();
        }
        Log.i(TAG, "on: " + e.id + " " + e.ping + "ms");
        PanelGuard.forget();
        changed();
        warm();
        Downloads.routeChanged();
    }

    private static void end(int g, String text) {
        synchronized (Vpn.class) {
            if (stale(g)) return;
            boolean was = want && exit != null; // تبديل دولة لم ينجح: السابقة ما زالت تعمل
            if (!was) {
                want = false;
                if (ProxySelector.getDefault() instanceof Route) ProxySelector.setDefault(before);
                app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", false).apply();
            } else if (!AUTO.equals(pick)) pick = exit.id;
            state = was ? ON : OFF;
            step = "";
            note = text;
            Vpn.class.notifyAll();
        }
        Log.i(TAG, "not connected: " + text);
        changed();
    }

    // ------------------------------------------------------------------ قائمة الدول والتصاريح

    private static boolean usable() { return !exits.isEmpty() && until > System.currentTimeMillis(); }

    private static final Object FETCH = new Object();

    /** قائمة صالحة: المحفوظة ما دام تصريحها بعيد النهاية، وإلا من الموقع. */
    private static boolean list(boolean force) {
        synchronized (FETCH) {
            long left = until - System.currentTimeMillis();
            // ساعة أجهزة التلفاز الرخيصة قد تبدأ من 1970: عمر أطول من المعقول لا يُعتمد
            if (!force && !exits.isEmpty() && left > RENEW_MS && left < 4 * 86400_000L) return true;
            return fetch() || usable();
        }
    }

    /** الخادم لم يقبل التصريح أو الشهادة تغيّرت: قائمة جديدة، مرة في الدقيقة على الأكثر. */
    private static boolean renew() {
        synchronized (FETCH) {
            if (lastTry >= 0 && now() - lastTry < 60_000L) return false;
            return fetch();
        }
    }

    private static boolean fetch() {
        lastTry = now();
        HttpURLConnection c = null;
        try {
            byte[] body = ("{\"data\":{\"device\":\"" + device() + "\"}}").getBytes(StandardCharsets.UTF_8);
            c = (HttpURLConnection) new URL(ticketUrl()).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setUseCaches(false);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setFixedLengthStreamingMode(body.length);
            try (OutputStream o = c.getOutputStream()) { o.write(body); }
            if (c.getResponseCode() != 200) return false;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] b = new byte[8192];
                int n;
                while ((n = in.read(b)) != -1 && bos.size() < 512 * 1024) bos.write(b, 0, n);
            }
            JSONObject r = new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8)).getJSONObject("result");
            JSONArray servers = r.getJSONArray("servers");
            List<Exit> fresh = parse(servers.toString());
            long end = System.currentTimeMillis() + r.getLong("exp") * 1000 - r.getLong("now");
            synchronized (Vpn.class) {
                for (Exit e : fresh) {
                    Exit old = byId(e.id);
                    if (old == null) continue;
                    e.ping = old.ping;
                    e.avoid = old.avoid;
                    if (old.fp.equals(e.fp)) e.tls = old.tls;
                }
                exits = fresh;
                until = end;
                ready = fresh.size();
                Exit cur = exit == null ? null : byId(exit.id);
                if (cur != null) exit = cur;
                app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("list", servers.toString()).putLong("until", end).putInt("n", ready).apply();
            }
            return !fresh.isEmpty();
        } catch (Throwable t) {
            Log.i(TAG, "list: " + t);
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static List<Exit> parse(String json) {
        List<Exit> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) {
                Exit e = new Exit(a.getJSONObject(i));
                if (e.valid()) out.add(e);
            }
        } catch (Exception ignored) { }
        return Collections.unmodifiableList(out);
    }

    private static Exit byId(String id) {
        for (Exit e : exits) if (e.id.equals(id)) return e;
        return null;
    }

    /** معرّف عشوائي لهذا الغرض وحده: لا يدل على الجهاز ولا على العميل. */
    private static String device() {
        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String d = p.getString("dev", "");
        if (d.length() >= 16) return d;
        String abc = "abcdefghijklmnopqrstuvwxyz0123456789";
        SecureRandom r = new SecureRandom();
        StringBuilder b = new StringBuilder("a");
        for (int i = 0; i < 23; i++) b.append(abc.charAt(r.nextInt(abc.length())));
        p.edit().putString("dev", b.toString()).apply();
        return b.toString();
    }

    private static String ticketUrl() {
        try {
            Object u = Class.forName("com.almezo.servers.nat.DebugServers").getMethod("vpnTicketUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return TICKET_URL;
    }

    // ------------------------------------------------------------------ أي الطلبات تمر من هنا

    private static ProxySelector before;

    /** كائن جديد عند كل تغيير: اتصالات أندرويد المحفوظة للطريق السابق لا تُستعمل بعده. */
    private static final class Route extends ProxySelector {
        final ProxySelector rest = before;
        final InetSocketAddress door;
        final List<Proxy> via;

        Route(InetSocketAddress door) {
            this.door = door;
            via = Collections.singletonList(new Proxy(Proxy.Type.HTTP, door));
        }

        @Override
        public List<Proxy> select(URI u) {
            if (u != null && want && mine(u)) return via;
            List<Proxy> p = rest == null ? null : rest.select(u);
            return p == null ? Collections.singletonList(Proxy.NO_PROXY) : p;
        }

        @Override
        public void connectFailed(URI u, SocketAddress at, IOException e) {
            if (rest != null && !door.equals(at)) rest.connectFailed(u, at, e);
        }
    }

    /** يُنادى داخل قفل الصنف. */
    private static boolean route() {
        try {
            ProxySelector now = ProxySelector.getDefault();
            if (!(now instanceof Route)) before = now;
            ProxySelector.setDefault(new Route(openDoor()));
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "door", t);
            return false;
        }
    }

    /** سيرفرات الاشتراكات وما تحيل إليه. مواقعنا وصور المواقع الأخرى تبقى على شبكة العميل. */
    private static boolean mine(URI u) {
        String s = u.getScheme();
        boolean tls = "https".equalsIgnoreCase(s);
        if (!tls && !"http".equalsIgnoreCase(s)) return false;
        String h = host(u);
        if (h.isEmpty() || h.equals("localhost") || IPV4.matcher(h).matches() && inside(h)) return false;
        if (Servers.isPanel(h)) return true;
        if (tls || h.endsWith("gstatic.com") || h.endsWith("google.com")) return false;
        String path = u.getRawPath();
        return path == null || !IMAGE.matcher(path).find();
    }

    /** URI يعيد null لاسم فيه شرطة سفلية، وبعض اللوحات كذلك. */
    private static String host(URI u) {
        String h = u.getHost();
        if (h == null) {
            h = u.getRawAuthority();
            if (h == null) return "";
            h = h.substring(h.lastIndexOf('@') + 1);
            int colon = h.lastIndexOf(':');
            if (colon > 0) h = h.substring(0, colon);
        }
        return h.toLowerCase(Locale.ROOT);
    }

    private static boolean inside(String ip) {
        String[] p = ip.split("\\.");
        int a = Integer.parseInt(p[0]), b = Integer.parseInt(p[1]);
        return a == 0 || a == 10 || a == 127 || a == 169 && b == 254 || a == 172 && b >= 16 && b < 32 || a == 192 && b == 168;
    }

    // ------------------------------------------------------------------ الباب المحلي

    /** خيطان لكل اتصال مفتوح؛ تُغلق بعد 15 ثانية بلا عمل. */
    private static final ThreadPoolExecutor IO = new ThreadPoolExecutor(0, 72, 15, TimeUnit.SECONDS, new SynchronousQueue<>(),
            r -> new Thread(null, r, "mz-vpn-io", 256 * 1024));

    private static final Object DOOR = new Object();
    private static ServerSocket door;

    private static InetSocketAddress openDoor() throws IOException {
        synchronized (DOOR) {
            InetAddress self = InetAddress.getByAddress(new byte[]{127, 0, 0, 1});
            if (door == null || door.isClosed()) {
                final ServerSocket s = new ServerSocket(0, 64, self);
                door = s;
                Thread t = new Thread(null, () -> {
                    while (!s.isClosed()) {
                        try {
                            Socket in = s.accept();
                            try { IO.execute(new Pipe(in)); } catch (Throwable full) { reset(in); }
                        } catch (Throwable e) {
                            SystemClock.sleep(200);
                        }
                    }
                }, "mz-vpn-door", 256 * 1024);
                t.setDaemon(true);
                t.start();
            }
            return new InetSocketAddress(self, door.getLocalPort());
        }
    }

    /** اتصال مشفّر مفتوح إلى خادم، قُدّم فيه التصريح. */
    private static final class Link {
        final Exit e;
        final Socket raw;
        final InputStream in;
        final OutputStream out;
        final long at = now();
        private final SSLSocket s;

        Link(Exit e, Socket raw, SSLSocket s) throws IOException {
            this.e = e;
            this.raw = raw;
            this.s = s;
            in = s.getInputStream();
            out = s.getOutputStream();
        }

        /** المقبس الخام أولاً: إغلاق SSLSocket ينتظر قراءة جارية في بعض الإصدارات. */
        void close() {
            quiet(raw);
            quiet(s);
        }

        /** لم يغلقه الخادم ولم يمت مع تبدل الشبكة. */
        boolean alive() {
            try {
                raw.setSoTimeout(1);
                in.read();
                return false; // وصل شيء قبل أي طلب: الخادم يودّع
            } catch (SocketTimeoutException quiet) {
                try { raw.setSoTimeout(0); return true; } catch (IOException e) { return false; }
            } catch (Throwable dead) {
                return false;
            }
        }
    }

    private static Link open(Exit e) throws IOException {
        Socket raw = new Socket(Proxy.NO_PROXY);
        try {
            raw.setTcpNoDelay(true);
            raw.connect(e.address(), CONNECT_MS);
            raw.setSoTimeout(7000);
            SSLSocket s = (SSLSocket) e.tls().createSocket(raw, e.host, e.port, true);
            s.startHandshake();
            Link l = new Link(e, raw, s);
            l.out.write(("MZ1 " + e.ticket + "\n").getBytes(StandardCharsets.US_ASCII));
            l.out.flush();
            raw.setSoTimeout(0);
            return l;
        } catch (IOException | RuntimeException x) {
            quiet(raw);
            throw x instanceof IOException ? (IOException) x : new IOException(x);
        }
    }

    // اتصال جاهز واحد ينتظر الطلب التالي: فتح القناة أو الفيلم لا ينتظر المصافحة
    private static final Object SPARE = new Object();
    private static Link spare;
    private static boolean spareComing;
    private static final Runnable DROP = () -> { try { IO.execute(Vpn::dropSpare); } catch (Throwable ignored) { } };

    private static Link takeSpare(Exit e) {
        Link l;
        synchronized (SPARE) { l = spare; spare = null; }
        if (l == null) return null;
        if (l.e == e && now() - l.at < SPARE_MS && l.alive()) return l;
        l.close();
        return null;
    }

    private static void dropSpare() {
        Link l;
        synchronized (SPARE) { l = spare; spare = null; }
        if (l != null) l.close();
    }

    private static void warm() {
        final Exit e = exit;
        if (e == null || !want) return;
        synchronized (SPARE) {
            if (spareComing || spare != null) return;
            spareComing = true;
        }
        try {
            IO.execute(() -> {
                Link l = null;
                try { l = open(e); } catch (Throwable ignored) { }
                boolean keep;
                synchronized (SPARE) {
                    spareComing = false;
                    keep = l != null && want && exit == e && spare == null;
                    if (keep) spare = l;
                }
                if (l != null && !keep) l.close();
                if (keep) { UI.removeCallbacks(DROP); UI.postDelayed(DROP, SPARE_MS); }
            });
        } catch (Throwable full) {
            synchronized (SPARE) { spareComing = false; }
        }
    }

    /** الخادم الذي نتصل به الآن. أول طلب بعد فتح البرنامج قد يسبق اكتمال الاتصال، فينتظره. */
    private static Exit waitExit(long ms) {
        long end = now() + ms;
        synchronized (Vpn.class) {
            while (want && exit == null) {
                long left = end - now();
                if (left <= 0) return null;
                try { Vpn.class.wait(left); } catch (InterruptedException x) { return null; }
            }
            return want ? exit : null;
        }
    }

    private static Link link() {
        long t0 = now();
        for (int i = 0; i < 5 && now() - t0 < 14_000L; i++) {
            Exit e = waitExit(14_000L);
            if (e == null) return null;
            Link l = takeSpare(e);
            try {
                if (l == null) l = open(e);
                if (state == LOST) back();
                if (until - System.currentTimeMillis() < RENEW_MS) renewSoon();
                return l;
            } catch (IOException x) {
                Log.i(TAG, "open " + e.id + ": " + x);
                if (!recover(e, x)) return null;
            }
        }
        return null;
    }

    private static final Object RECOVER = new Object();
    private static volatile long lostAt;

    /** تعذر فتح اتصال بالخادم. true = جرّب من جديد (الخادم نفسه، أو غيره في الاختيار التلقائي). */
    private static boolean recover(Exit bad, IOException x) {
        synchronized (RECOVER) {
            if (!want) return false;
            Exit cur = exit;
            if (cur != bad) return cur != null;
            if (state == CONNECTING) return false; // محاولة أخرى يشغلها المستخدم الآن
            if (state == LOST && now() - lostAt < 5000L) return false;
            if (!Work.online(app)) return false;
            boolean cert = x instanceof SSLException;
            measure(exits, 3000);
            if (!cert && bad.ping > 0 && now() - bad.flaky > 20_000L) { bad.flaky = now(); return true; } // تعثر عابر
            boolean anyone = false;
            for (Exit e : exits) anyone |= e.ping > 0;
            if ((cert || !anyone || bad.ping <= 0) && renew()) {
                // عنوان الخادم أو شهادته تغيّرا: القائمة الجديدة فيها الصحيح
                Exit fresh = byId(bad.id);
                if (fresh != null && (!fresh.host.equals(bad.host) || !fresh.fp.equals(bad.fp))) return true;
                measure(exits, 3000);
            }
            bad.avoid = now() + 10 * 60_000L;
            if (AUTO.equals(pick)) {
                List<Exit> next = best(bad);
                if (!next.isEmpty()) {
                    final Exit e = next.get(0);
                    synchronized (Vpn.class) {
                        Exit now = exit;
                        if (!want || now == null) return false;
                        if (!now.id.equals(bad.id)) return true;
                        exit = e;
                        state = ON;
                        note = "";
                        route();
                        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("last", e.id).apply();
                    }
                    Log.i(TAG, "moved to " + e.id);
                    PanelGuard.forget();
                    closeAll(e);
                    changed();
                    Ui.toast(app, tr("انتقل VPN تلقائيًا إلى " + where(e), "The VPN moved to " + where(e)));
                    return true;
                }
            }
            lostAt = now();
            if (state != LOST) {
                state = LOST;
                note = tr("انقطع الاتصال بخادم " + where(bad) + ". نعيد المحاولة تلقائيًا.", "Lost the connection to " + where(bad) + ". Trying again automatically.");
                changed();
            }
            UI.removeCallbacks(REVIVE);
            UI.postDelayed(REVIVE, 20_000L);
            return false;
        }
    }

    private static void back() {
        synchronized (Vpn.class) {
            if (state != LOST) return;
            state = ON;
            note = "";
        }
        UI.removeCallbacks(REVIVE);
        changed();
    }

    private static int revived;
    /** بعد انقطاع الخادم: محاولة كل 20 ثانية لعشر دقائق، ثم مع أول طلب. */
    private static final Runnable REVIVE = new Runnable() {
        @Override public void run() {
            if (state != LOST || !want) { revived = 0; return; }
            if (++revived > 30) return;
            try {
                IO.execute(() -> {
                    Link l = link();
                    if (l != null) { l.close(); revived = 0; }
                });
            } catch (Throwable ignored) { }
        }
    };

    private static void renewSoon() {
        if (lastTry >= 0 && now() - lastTry < 10 * 60_000L) return;
        lastTry = now();
        try { IO.execute(() -> { synchronized (FETCH) { fetch(); } }); } catch (Throwable ignored) { }
    }

    private static final Set<Pipe> OPEN = Collections.newSetFromMap(new ConcurrentHashMap<>());

    /** كل ما هو مفتوح عبر خادم آخر: لوحات IPTV تعدّ الاتصالات، فلا يبقى اتصال من الدولة السابقة. */
    private static void closeAll(Exit keep) {
        synchronized (SPARE) { if (spare != null && (keep == null || !spare.e.id.equals(keep.id))) { quiet(spare.raw); spare = null; } }
        for (Pipe p : OPEN) {
            Link l = p.link;
            if (keep == null || l == null || !l.e.id.equals(keep.id)) p.cut();
        }
    }

    /** اتصال واحد من المشغل: طلبه إلى الخادم، والرد إليه، بلا فهم المحتوى. */
    private static final class Pipe implements Runnable {
        final Socket in;
        volatile Link link;
        private volatile boolean closed;
        private boolean answered;
        /** الطلب الأول محفوظ حتى يصل رده: اتصال مات في الانتظار أو تصريح قديم يُعاد بلا علم المشغل. */
        private ByteArrayOutputStream first = new ByteArrayOutputStream(1024);

        Pipe(Socket in) { this.in = in; }

        @Override
        public void run() {
            OPEN.add(this);
            try {
                in.setTcpNoDelay(true);
                Link l = link();
                if (l == null) { fail("exit"); return; }
                link = l;
                IO.execute(this::up);
                warm();
                down();
            } catch (Throwable t) {
                cut();
            } finally {
                OPEN.remove(this);
                close();
            }
        }

        private void up() {
            byte[] b = new byte[8192];
            try {
                InputStream from = in.getInputStream();
                int n;
                while ((n = from.read(b)) > 0) {
                    synchronized (this) {
                        if (!answered && first != null) {
                            first.write(b, 0, n);
                            if (first.size() > 32768) first = null;
                        }
                        try {
                            link.out.write(b, 0, n);
                            link.out.flush();
                        } catch (IOException dead) {
                            if (answered || first == null) throw dead;
                            quiet(link.raw); // يوقظ القراءة في down فيُعاد الطلب من هناك
                        }
                    }
                }
            } catch (Throwable ignored) { }
            close(); // المشغل أغلق: يُغلق اتصال السيرفر في اللحظة نفسها
        }

        private void down() throws IOException {
            byte[] b = new byte[32768];
            OutputStream to = in.getOutputStream();
            boolean again = false;
            while (!closed) {
                int n;
                boolean broken = false;
                try { n = link.in.read(b); } catch (IOException x) { n = -1; broken = true; }
                if (closed) return;
                String r = n > 0 ? reply(b, n) : null;
                if (n > 0 && r == null) {
                    if (!answered) synchronized (this) { answered = true; first = null; }
                    to.write(b, 0, n);
                    continue;
                }
                if (answered) {
                    if (r != null || broken) fail(r == null ? "exit" : r);
                    return; // نهاية طبيعية
                }
                // لم يصل أي رد بعد: اتصال جديد بالطلب نفسه، مرة واحدة
                if (r == null) r = "exit";
                boolean retry = !again && ("exit".equals(r) || ("ticket".equals(r) || "host".equals(r)) && renew());
                again = true;
                Link next = retry ? link() : null;
                synchronized (this) {
                    link.close();
                    if (next == null || first == null || closed) { if (next != null) next.close(); fail(r); return; }
                    link = next;
                    next.out.write(first.toByteArray());
                    next.out.flush();
                }
            }
        }

        private void fail(String r) {
            if (closed) return;
            why = r;
            whyAt = now();
            Log.i(TAG, "cut: " + r);
            cut();
        }

        /** قطع لا إغلاق عادي: يراه المشغل انقطاع شبكة، لا نهاية الملف. */
        void cut() {
            closed = true;
            reset(in);
            Link l = link;
            if (l != null) l.close();
        }

        void close() {
            closed = true;
            quiet(in);
            Link l = link;
            if (l != null) l.close();
        }
    }

    /** رد كتبه خادم VPN نفسه (رأس X-Mz): سببه. null = رد من سيرفر الاشتراك. */
    private static String reply(byte[] b, int n) {
        if (n < 16 || b[0] != 'H' || b[1] != 'T' || b[2] != 'T' || b[3] != 'P') return null;
        String head = new String(b, 0, Math.min(n, 400), StandardCharsets.ISO_8859_1);
        int end = head.indexOf("\r\n\r\n"), at = head.indexOf("\r\nX-Mz: ");
        if (at < 0 || end >= 0 && at > end) return null;
        int to = head.indexOf("\r\n", at + 8);
        return to < 0 ? "exit" : head.substring(at + 8, to).trim();
    }

    // ------------------------------------------------------------------ أدوات

    private static boolean netWatched;

    private static void watchNetwork() {
        if (netWatched) return;
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
            cm.registerDefaultNetworkCallback(new android.net.ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(@androidx.annotation.NonNull android.net.Network n) {
                    DROP.run();
                    if (state == LOST) { UI.removeCallbacks(REVIVE); UI.postDelayed(REVIVE, 1500); }
                }
                @Override public void onLost(@androidx.annotation.NonNull android.net.Network n) { DROP.run(); }
            });
            netWatched = true;
        } catch (Throwable t) {
            Log.w(TAG, "network", t);
        }
    }

    private static long now() { return SystemClock.elapsedRealtime(); }

    private static String tr(String ar, String en) { return Lang.englishNow() ? en : ar; }

    private static void quiet(java.io.Closeable c) { try { c.close(); } catch (Throwable ignored) { } }

    private static void reset(Socket s) {
        try { s.setSoLinger(true, 0); } catch (Throwable ignored) { }
        quiet(s);
    }

    private static String sha256(byte[] b) {
        try {
            StringBuilder s = new StringBuilder(64);
            for (byte x : MessageDigest.getInstance("SHA-256").digest(b)) s.append(String.format("%02x", x));
            return s.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
