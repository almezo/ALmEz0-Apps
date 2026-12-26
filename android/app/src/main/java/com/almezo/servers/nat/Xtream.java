package com.almezo.servers.nat;

import android.content.Context;
import android.util.JsonReader;
import android.util.JsonToken;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * عميل Xtream Codes (player_api.php) للمشغل الأصلي.
 * - كاش دائم على القرص لمدة 12 ساعة (يبقى بعد إغلاق التطبيق) + كاش ذاكرة للجلسة.
 * - قراءة JSON بالتدفق (JsonReader) بدل تحميل الاستجابة كاملة ككائنات، لأن قوائم الأفلام
 *   قد تتجاوز 20 ألف عنصر، وتحويلها كلها إلى JSONObject يستهلك ذاكرة كبيرة على الأجهزة الضعيفة.
 */
public final class Xtream {

    /**
     * خيطان فقط للطلبات: ثلاثة طلبات ثقيلة متوازية على نفس اللوحة (قوائم قد تتجاوز 20 ألف
     * عنصر) تجعل بعض السيرفرات الحسّاسة تحظر الـIP بعد فتحتين أو ثلاث.
     */
    public static final ExecutorService IO = Executors.newFixedThreadPool(2);
    /**
     * هوية المتصفح التي تقبلها سيرفرات Xtream. تُستعمل أيضاً عند تحميل الشعارات والملصقات بـ Glide،
     * لأن هويته الافتراضية (Dalvik/…) ترفضها كثير من سيرفرات الصور فتعيد 403 ويبقى الشعار الافتراضي.
     */
    public static final String USER_AGENT = "Mozilla/5.0 (Linux; Android) ALmEz0/Native";
    private static final long DISK_TTL_MS = 12L * 60 * 60 * 1000;
    private static final Map<String, List<Models.Item>> MEM_STREAMS = Collections.synchronizedMap(new HashMap<>());
    private static final Map<String, List<Models.Category>> MEM_CATS = Collections.synchronizedMap(new HashMap<>());

    private final Context app;
    private final Models.Account acc;

    public Xtream(Context ctx, Models.Account account) {
        this.app = ctx.getApplicationContext();
        this.acc = account;
        Vpn.start(app); // قبل أي طلب: إن كان VPN يعمل فمنه يمر
    }

    /** السيرفر رفض طلباً على هذه الشبكة قبل قليل: ما لم يطلبه المشاهد ينتظر (PanelGuard). */
    public boolean resting() { return PanelGuard.resting(acc.host); }

    // ---------------------------------------------------------------- روابط

    static String enc(String s) {
        try { return URLEncoder.encode(s == null ? "" : s, "UTF-8"); } catch (Exception e) { return s; }
    }

    static String trimHost(String host) {
        String h = host == null ? "" : host.trim();
        while (h.endsWith("/")) h = h.substring(0, h.length() - 1);
        return h;
    }

    private String api(String action, String extra) {
        return trimHost(acc.host) + "/player_api.php?username=" + enc(acc.username)
                + "&password=" + enc(acc.password)
                + (action != null ? "&action=" + action : "")
                + (extra != null ? extra : "");
    }

    /**
     * الصيغة الوحيدة التي يسمح بها الاشتراك للقنوات كما أعلنها السيرفر (ts أو m3u8)، أو فارغ إن سمح بالاثنتين أو
     * لم يذكرها. طلب الصيغة الممنوعة رفض مؤكد مع كل قناة، وكثرة الرفض تحظر الشبكة.
     */
    public static String liveOnly(Models.Account a) {
        try {
            org.json.JSONArray f = new org.json.JSONObject(a.userInfoJson).optJSONArray("allowed_output_formats");
            boolean ts = false, hls = false;
            for (int i = 0; f != null && i < f.length(); i++) {
                String x = f.optString(i).trim().toLowerCase(java.util.Locale.ROOT);
                ts |= "ts".equals(x);
                hls |= "m3u8".equals(x);
            }
            return ts == hls ? "" : ts ? "ts" : "m3u8";
        } catch (Throwable t) {
            return "";
        }
    }

    private String liveExt;
    /** صيغة رابط القناة المعتادة لهذا الاشتراك. */
    public String liveExt() {
        if (liveExt == null) liveExt = "ts".equals(liveOnly(acc)) ? "ts" : "m3u8";
        return liveExt;
    }

    /** أول رابط القنوات المباشرة (بلا رقم القناة): يُرمَّز مرة واحدة حين تُبنى قائمة من آلاف القنوات. */
    public String liveBase() {
        return trimHost(acc.host) + "/live/" + enc(acc.username) + "/" + enc(acc.password) + "/";
    }

    /** نفس صيغ الروابط في playStream بمشغل الويب. */
    public String streamUrl(String type, String id, String ext) {
        String base = trimHost(acc.host);
        String u = enc(acc.username), p = enc(acc.password);
        if (Models.LIVE.equals(type)) {
            String e = "ts".equalsIgnoreCase(ext) ? "ts" : liveExt();
            return base + "/live/" + u + "/" + p + "/" + id + "." + e;
        }
        String e = (ext == null || ext.isEmpty()) ? "mp4" : ext.toLowerCase(java.util.Locale.ROOT);
        if (Models.SERIES.equals(type)) return base + "/series/" + u + "/" + p + "/" + id + "." + e;
        return base + "/movie/" + u + "/" + p + "/" + id + "." + e;
    }

    // ---------------------------------------------------------------- شبكة

    /**
     * بوابة واحدة لكل طلبات لوحة السيرفر مهما كانت الشاشة التي تطلبها.
     *
     * لوحات Xtream تحظر الـIP عند رشقات الطلبات، وكانت في التطبيق ثلاثة مصادر رشق:
     * صفحة الفيلم تطلب معلومات عشرات الأفلام الأخرى لشريط «الرائجة» (64 ثم 32 طلباً، والآن صفر: Related)،
     * والضغط المطوّل على زر تبديل القناة يفتح بثاً جديداً عشرات المرات في الثانية،
     * والتحميل المسبق للصور يصطف بمئات الطلبات.
     *
     * الحد هنا: اتصالان متزامنان كحد أقصى، وربع ثانية على الأقل بين بداية طلب وآخر
     * (أي أربعة طلبات في الثانية كحد أقصى للتطبيق كله). هذا سقف لا يمكن تجاوزه من أي شاشة.
     */
    private static final java.util.concurrent.Semaphore PANEL_GATE = new java.util.concurrent.Semaphore(2, true);
    private static final Object PACE_LOCK = new Object();
    private static final long MIN_REQUEST_GAP_MS = 250;
    private static long lastRequestAt = 0;
    /** آخر لحظة وصل فيها شيء من السيرفر، لأي طلب. */
    private static volatile long lastDataAt = 0;

    private static void pace() throws IOException {
        synchronized (PACE_LOCK) {
            long now = android.os.SystemClock.elapsedRealtime();
            long wait = lastRequestAt + MIN_REQUEST_GAP_MS - now;
            if (wait > 0) {
                try {
                    Thread.sleep(wait);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IOException("interrupted");
                }
            }
            lastRequestAt = android.os.SystemClock.elapsedRealtime();
        }
    }

    /** رد السيرفر برمز خطأ (الرمز في code). */
    static final class HttpCode extends IOException {
        final int code;
        HttpCode(int code) { super("HTTP " + code); this.code = code; }
    }

    public static byte[] httpGet(String url) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        httpGetTo(url, bos);
        return bos.toByteArray();
    }

    /** نفس httpGet لكن يكتب الاستجابة مباشرة في وجهة (ملف الكاش) دون نسخة كاملة في الذاكرة. */
    private static void httpGetTo(String url, java.io.OutputStream sink) throws IOException {
        pace();
        try {
            PANEL_GATE.acquire();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("interrupted");
        }
        try {
            request(url, sink);
            PanelGuard.apiOk(url);
        } catch (IOException e) {
            if (e instanceof HttpCode && PanelGuard.refusal(((HttpCode) e).code)) PanelGuard.apiRefused(url);
            // تعذّر الوصول للسيرفر: ربما غيّر المدير هوسته للتو، فنجلب قائمته (مرة في الدقيقة)
            if (!"interrupted".equals(e.getMessage())) Servers.onPanelFailure();
            throw e;
        } finally {
            PANEL_GATE.release();
        }
    }

    private static void request(String url, java.io.OutputStream sink) throws IOException {
        String current = url;
        for (int redirects = 0; redirects < 6; redirects++) {
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(45000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", USER_AGENT);
            /*
             * لا نضع Accept-Encoding بأنفسنا: حينها يطلب النظام الضغط (gzip) ويفكّه تلقائياً.
             * كان هنا "identity" منذ أول نسخة أصلية، فيُلغي الضغط تماماً — وقوائم الأفلام
             * والمسلسلات JSON بعشرات الميجابايت تنضغط عادةً أضعافاً، فكان كل تحديث للباقات
             * ينزّل البيانات كاملة بلا ضغط. اللوحة التي لا تدعم الضغط تُرسل كما كانت.
             */
            int code = c.getResponseCode();
            lastDataAt = android.os.SystemClock.elapsedRealtime();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.isEmpty()) throw new IOException("Redirect without location");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            if (code != 200) {
                c.disconnect();
                throw new HttpCode(code);
            }
            try (InputStream in = new BufferedInputStream(c.getInputStream(), 65536)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) != -1) {
                    lastDataAt = android.os.SystemClock.elapsedRealtime();
                    sink.write(buf, 0, n);
                }
                return;
            } finally {
                c.disconnect();
            }
        }
        throw new IOException("Too many redirects");
    }

    /** نتيجة سؤال قصير: رمز الرد ونوعه وأول بايتات منه. code = 0 حين لا يصل أي رد. */
    static final class Reply {
        int code;
        String type = "";
        byte[] head = new byte[0];

        /** صفحة ويب بدل المطلوب (صفحة منع من شركة الإنترنت أو من السيرفر). */
        boolean html() {
            String h = new String(head, 0, Math.min(head.length, 200), StandardCharsets.UTF_8)
                    .replace("\uFEFF", "").trim().toLowerCase(java.util.Locale.ROOT);
            return h.startsWith("<!doctype html") || h.startsWith("<html") || h.startsWith("<head")
                    || (h.startsWith("<") && type.toLowerCase(java.util.Locale.ROOT).startsWith("text/html"));
        }

        /** السيرفر قبل الطلب وبدأ يرسل المحتوى. */
        boolean opens() { return (code == 200 || code == 206) && head.length > 0 && !html(); }
    }

    /**
     * سؤال واحد لمعرفة سبب التعذر (PlayDoctor): يقرأ أول max بايت ويغلق، عبر البوابة نفسها. غياب الرد
     * نتيجة مفيدة هنا، فلا يرمي خطأ.
     */
    static Reply probe(String url, String agent, int max, boolean firstBytesOnly) {
        Reply r = new Reply();
        try {
            pace();
            // الدور مشغول بطلبات قوائم لا يرد عليها السيرفر منذ سبع ثوانٍ: هذا نفسه جواب، فلا ننتظر انتهاء مهلاتها
            long asked = android.os.SystemClock.elapsedRealtime();
            while (!PANEL_GATE.tryAcquire(400, java.util.concurrent.TimeUnit.MILLISECONDS)) {
                if (android.os.SystemClock.elapsedRealtime() - Math.max(asked, lastDataAt) > 7000L) return r;
            }
        } catch (InterruptedException | IOException e) {
            Thread.currentThread().interrupt();
            return r;
        }
        HttpURLConnection c = null;
        try {
            String current = url;
            for (int i = 0; i < 6; i++) {
                c = (HttpURLConnection) new URL(current).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(9000);
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setRequestProperty("User-Agent", agent);
                if (firstBytesOnly) c.setRequestProperty("Range", "bytes=0-" + (max - 1));
                int code = c.getResponseCode();
                lastDataAt = android.os.SystemClock.elapsedRealtime();
                String loc = code >= 300 && code < 400 ? c.getHeaderField("Location") : null;
                if (loc != null && !loc.isEmpty()) {
                    c.disconnect();
                    current = new URL(new URL(current), loc).toString();
                    continue;
                }
                r.code = code;
                r.type = String.valueOf(c.getContentType());
                InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                while (in != null && bos.size() < max && (n = in.read(buf, 0, Math.min(buf.length, max - bos.size()))) > 0) bos.write(buf, 0, n);
                r.head = bos.toByteArray();
                break;
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) try { c.disconnect(); } catch (Exception ignored) { }
            PANEL_GATE.release();
        }
        return r;
    }

    static String accountUrl(String host, String user, String pass) {
        return trimHost(host) + "/player_api.php?username=" + enc(user) + "&password=" + enc(pass);
    }

    /** تسجيل الدخول: يعيد user_info عند النجاح أو null عند بيانات خاطئة. */
    public static JSONObject authenticate(String host, String user, String pass) throws Exception {
        String url = accountUrl(host, user, pass);
        JSONObject root = new JSONObject(new String(httpGet(url), StandardCharsets.UTF_8));
        JSONObject info = root.optJSONObject("user_info");
        if (info != null && info.optInt("auth", 0) == 1) return info;
        return null;
    }

    // ---------------------------------------------------------------- كاش القرص

    private File cacheFile(String key) {
        File dir = new File(app.getCacheDir(), "xtream");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, md5(acc.id + "|" + key) + ".json");
    }

    private static String md5(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(s.hashCode());
        }
    }

    /**
     * صفوف شاشة التلفزيون (TvHome): القوائم من ذاكرة الجهاز بس، ولا طلب واحد للسيرفر (لوحات Xtream
     * تحظر على الطلبات الزايدة). الملف القديم مقبول، وما يتحطش في ذاكرة البرنامج باش التصفح العادي
     * يجدّده في وقته كالعادة.
     */
    private boolean cacheOnly;

    public Xtream cacheOnly() { cacheOnly = true; return this; }

    /** قفل لكل ملف: شاشتان تطلبان القائمة نفسها (التحديث الهادئ وفتح القسم) تحمّلانها مرة واحدة. */
    private static final java.util.concurrent.ConcurrentHashMap<String, Object> FILE_LOCKS = new java.util.concurrent.ConcurrentHashMap<>();

    /** يعيد ملف الاستجابة: من الكاش إن كان صالحاً، وإلا يحمّله من السيرفر ويحفظه. */
    private File fetchToCache(String key, String url, boolean force) throws IOException {
        File f = cacheFile(key);
        if (cacheOnly) {
            if (usable(f)) return f;
            throw new IOException("not cached");
        }
        /*
         * التصفح العادي يفتح فوراً من المحفوظ مهما كان عمره، ولا ينتظر السيرفر: كانت القائمة الأقدم من
         * 12 ساعة تنتظر الشبكة (حتى 45 ثانية مع سيرفر متوقف) ثم تفشل مع أن نسختها على الجهاز. التجديد
         * شغل الرئيسية (تحديث الفتح والتحديث الهادئ) وشاشة التصفح (savedIsOld).
         */
        if (!force && usable(f)) return f;
        long asked = System.currentTimeMillis();
        Object lock = FILE_LOCKS.get(f.getName());
        if (lock == null) {
            Object mine = new Object();
            Object other = FILE_LOCKS.putIfAbsent(f.getName(), mine);
            lock = other != null ? other : mine;
        }
        synchronized (lock) {
            // حمّلها خيط آخر ونحن ننتظر: هي أحدث من طلبنا
            if (usable(f) && (!force || f.lastModified() >= asked - 1000)) return f;
            File tmp = new File(f.getPath() + ".tmp");
            try {
                download(url, tmp);
                /*
                 * بعض اللوحات ترد 200 بصفحة خطأ أو برد مقطوع. كان يحل محل القائمة السليمة ويُعدّ «حديثاً»
                 * 12 ساعة، فتختفي كل القنوات أو الأفلام حتى يحدّثها العميل بيده.
                 */
                if (!looksLikeList(tmp)) {
                    if (f.length() > 1024 || !emptyAnswer(tmp)) throw new IOException("bad list");
                    writeEmpty(tmp); // سيرفر بلا هذا النوع يرد {} أو null: قسم فارغ، لا خطأ
                }
                // لوحة تعيد بناء ذاكرتها ترد [] لحظات: لا نمحو بها قائمة سليمة (وتُقبل بعد 3 أيام من الثبات)
                else if (tmp.length() < 16 && f.length() > 1024
                        && System.currentTimeMillis() - f.lastModified() < 3 * 24L * 60 * 60 * 1000) {
                    throw new IOException("empty list");
                }
            } catch (IOException e) {
                tmp.delete();
                throw e;
            }
            if (f.exists()) f.delete();
            if (!tmp.renameTo(f)) throw new IOException("cache write failed");
            return f;
        }
    }

    private void download(String url, File tmp) throws IOException {
        for (int attempt = 0; ; attempt++) {
            try (java.io.OutputStream out = new java.io.BufferedOutputStream(new FileOutputStream(tmp), 65536)) {
                httpGetTo(url, out);
                return;
            } catch (IOException e) {
                tmp.delete();
                // ذاكرة الجهاز ممتلئة (كثير في أجهزة التلفاز): نفرّغ كاش الصور ونعيد مرة واحدة بدل قائمة فارغة
                if (attempt > 0 || app.getCacheDir().getUsableSpace() > 40L * 1024 * 1024) throw e;
                try { com.bumptech.glide.Glide.get(app).clearDiskCache(); } catch (Throwable ignored) { }
            }
        }
    }

    private static boolean usable(File f) { return f.exists() && f.length() > 1; }

    /** هل يوجد على الجهاز قائمة محفوظة لهذا النوع (مهما كان عمرها)؟ */
    public boolean hasSaved(String type) {
        return usable(cacheFile("streams_" + type)) && usable(cacheFile("cats_" + type));
    }

    /** القائمة المحفوظة أقدم من 12 ساعة: تُعرض، ثم تُجدَّد بهدوء. */
    public boolean savedIsOld(String type) { return savedOlderThan(type, DISK_TTL_MS); }

    public boolean savedOlderThan(String type, long ms) {
        File f = cacheFile("streams_" + type);
        return usable(f) && System.currentTimeMillis() - f.lastModified() > ms;
    }

    /** تعذّر الوصول للسيرفر نفسه (بلا رد)، بخلاف رد خطأ أو رد تالف. */
    public static boolean unreachable(Throwable e) {
        return e instanceof java.net.UnknownHostException || e instanceof java.net.SocketException
                || e instanceof java.net.SocketTimeoutException || e instanceof javax.net.ssl.SSLException;
    }

    /** السيرفر لا يرد، أو يرفض هذه الشبكة، أو معطل: بقية الباقات لا تُطلب الآن، فكل طلب مرفوض يطيل الحظر. */
    public static boolean down(Throwable e) {
        return unreachable(e) || e instanceof HttpCode && (PanelGuard.refusal(((HttpCode) e).code) || ((HttpCode) e).code >= 500);
    }

    /** رد صغير يعني «لا شيء» عند بعض اللوحات: {} أو null أو false. */
    private static boolean emptyAnswer(File f) {
        if (f.length() > 64) return false;
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] b = new byte[64];
            int n = in.read(b);
            String s = n <= 0 ? "" : new String(b, 0, n, StandardCharsets.UTF_8).trim();
            return "{}".equals(s) || "null".equals(s) || "false".equals(s);
        } catch (IOException e) {
            return false;
        }
    }

    private static void writeEmpty(File f) throws IOException {
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write('[');
            out.write(']');
        }
    }

    /**
     * قائمة JSON كاملة: تبدأ بـ [ وتنتهي بـ ] (الرد المقطوع أو صفحة الخطأ لا يحققان ذلك). لوحات تضيف
     * نصاً بعد القائمة (تنبيه PHP) كانت تعمل، فتُقرأ حتى آخرها للتأكد بدل رفضها.
     */
    private static boolean looksLikeList(File f) {
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "r")) {
            long len = r.length();
            if (len < 2) return false;
            byte[] head = new byte[(int) Math.min(64, len)], tail = new byte[(int) Math.min(64, len)];
            r.readFully(head);
            r.seek(len - tail.length);
            r.readFully(tail);
            int a = 0, b = tail.length - 1;
            // علامة ترميز UTF-8 في أول الملف (بعض اللوحات)، ثم الفراغات
            if (head.length > 3 && (head[0] & 0xFF) == 0xEF && (head[1] & 0xFF) == 0xBB && (head[2] & 0xFF) == 0xBF) a = 3;
            while (a < head.length && head[a] <= ' ' && head[a] >= 0) a++;
            while (b >= 0 && tail[b] <= ' ' && tail[b] >= 0) b--;
            if (a >= head.length || head[a] != '[') return false;
            if (b >= 0 && tail[b] == ']') return true;
        } catch (IOException e) {
            return false;
        }
        try (JsonReader r = new JsonReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            r.setLenient(true);
            r.beginArray();
            while (r.hasNext()) r.skipValue();
            r.endArray();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public void clearCache(String type) {
        MEM_STREAMS.remove(acc.id + "|" + type);
        MEM_CATS.remove(acc.id + "|" + type);
        cacheFile("streams_" + type).delete();
        cacheFile("cats_" + type).delete();
    }

    public static void clearAll(Context ctx) {
        MEM_STREAMS.clear();
        MEM_CATS.clear();
        File dir = new File(ctx.getCacheDir(), "xtream");
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) f.delete();
    }

    // ---------------------------------------------------------------- الأقسام والقوائم

    private static String actionFor(String type, boolean categories) {
        if (Models.LIVE.equals(type)) return categories ? "get_live_categories" : "get_live_streams";
        if (Models.SERIES.equals(type)) return categories ? "get_series_categories" : "get_series";
        return categories ? "get_vod_categories" : "get_vod_streams";
    }

    public List<Models.Category> categories(String type, boolean force) throws IOException {
        String memKey = acc.id + "|" + type;
        if (!force) {
            List<Models.Category> m = MEM_CATS.get(memKey);
            if (m != null) return m;
        }
        File f = fetchToCache("cats_" + type, api(actionFor(type, true), null), force);
        List<Models.Category> out = new ArrayList<>();
        try (JsonReader r = new JsonReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            r.setLenient(true);
            if (r.peek() != JsonToken.BEGIN_ARRAY) { r.skipValue(); return out; }
            r.beginArray();
            while (r.hasNext()) {
                if (r.peek() != JsonToken.BEGIN_OBJECT) { r.skipValue(); continue; }
                String id = null, name = null;
                r.beginObject();
                while (r.hasNext()) {
                    String k = r.nextName();
                    if ("category_id".equals(k)) id = loose(r);
                    else if ("category_name".equals(k)) name = loose(r);
                    else r.skipValue();
                }
                r.endObject();
                if (id == null) continue;
                String upper = name == null ? "" : name.trim().toUpperCase(java.util.Locale.ROOT);
                // نفس الويب: "المضافة حديثاً" قسم خاص ثابت، فلا نكرّره من السيرفر
                if ("LAST ADDED".equals(upper) || "المضافة حديثاً".equals(name) || "المضاف حديثا".equals(name)) continue;
                out.add(new Models.Category(id, name == null ? "" : name.trim(), 0, false));
            }
            r.endArray();
        } catch (Exception e) {
            throw damaged(f, e);
        }
        if (!cacheOnly) MEM_CATS.put(memKey, out);
        return out;
    }

    /** ملف محفوظ لا يُقرأ: يُحذف حتى يُحمَّل من جديد في الفتح التالي بدل أن يفشل كل مرة. */
    private IOException damaged(File f, Exception e) {
        if (!cacheOnly) f.delete();
        return e instanceof IOException ? (IOException) e : new IOException("bad list", e);
    }

    public List<Models.Item> streams(String type, boolean force) throws IOException {
        String memKey = acc.id + "|" + type;
        if (!force) {
            List<Models.Item> m = MEM_STREAMS.get(memKey);
            if (m != null) return m;
        }
        File f = fetchToCache("streams_" + type, api(actionFor(type, false), null), force);
        List<Models.Item> out = new ArrayList<>();
        try (JsonReader r = new JsonReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            r.setLenient(true);
            if (r.peek() != JsonToken.BEGIN_ARRAY) { r.skipValue(); return out; }
            r.beginArray();
            while (r.hasNext()) {
                if (r.peek() != JsonToken.BEGIN_OBJECT) { r.skipValue(); continue; }
                Models.Item it = new Models.Item();
                String rating = null, rating5 = null, added = null, modified = null, year = null;
                List<String> cats = null;
                r.beginObject();
                while (r.hasNext()) {
                    String k = r.nextName();
                    switch (k) {
                        case "stream_id":
                        case "series_id":
                            it.id = loose(r); break;
                        case "name": it.name = loose(r); break;
                        case "stream_icon":
                        case "cover":
                            String ic = loose(r);
                            if (ic != null && !ic.isEmpty()) it.icon = ic;
                            break;
                        case "category_id": it.categoryId = loose(r); break;
                        case "category_ids":
                            if (r.peek() != JsonToken.BEGIN_ARRAY) { r.skipValue(); break; }
                            r.beginArray();
                            while (r.hasNext()) {
                                String c = loose(r);
                                if (c == null || c.isEmpty()) continue;
                                if (cats == null) cats = new ArrayList<>(2);
                                cats.add(c);
                            }
                            r.endArray();
                            break;
                        case "container_extension": it.extension = loose(r); break;
                        case "rating":
                        case "vote_average":
                        case "rating_imdb":
                        case "imdb_rating":
                        case "tmdb_rating":
                        case "score":
                            if (rating == null || rating.isEmpty() || "0".equals(rating)) rating = loose(r);
                            else r.skipValue();
                            break;
                        case "genre": it.genre = loose(r); break;
                        case "year":
                        case "releaseDate":
                        case "release_date":
                        case "releasedate":
                            if (year == null || MetaCache.validYear(year) == 0) year = loose(r);
                            else r.skipValue();
                            break;
                        case "rating_5based": rating5 = loose(r); break;
                        case "added": added = loose(r); break;
                        case "last_modified": modified = loose(r); break;
                        default: r.skipValue();
                    }
                }
                r.endObject();
                if (it.id == null) continue;
                if (cats != null) it.setMoreCats(cats);
                it.rating = parseFloat(rating);
                if (it.rating <= 0) {
                    float r5 = parseFloat(rating5);
                    if (r5 > 0) {
                        it.rating = r5 <= 5.0f ? r5 * 2f : r5;
                    }
                }
                it.added = parseLong(added != null ? added : modified);
                it.year = MetaCache.validYear(year);
                if (it.year == 0) it.year = MetaCache.nameYear(it.name);
                out.add(it);
            }
            r.endArray();
        } catch (Exception e) {
            throw damaged(f, e);
        }
        if (!cacheOnly) MEM_STREAMS.put(memKey, out);
        return out;
    }

    public JSONObject vodInfo(String id) throws Exception {
        return new JSONObject(new String(httpGet(api("get_vod_info", "&vod_id=" + enc(id))), StandardCharsets.UTF_8));
    }

    public JSONObject seriesInfo(String id) throws Exception {
        return new JSONObject(new String(httpGet(api("get_series_info", "&series_id=" + enc(id))), StandardCharsets.UTF_8));
    }

    /** برنامج الآن والتالي لقناة مباشرة (دليل البرامج المختصر). */
    public JSONObject shortEpg(String streamId) throws Exception {
        return new JSONObject(new String(httpGet(api("get_short_epg", "&stream_id=" + enc(streamId) + "&limit=2")), StandardCharsets.UTF_8));
    }

    public JSONObject accountInfo() throws Exception {
        return new JSONObject(new String(httpGet(api(null, null)), StandardCharsets.UTF_8));
    }

    // ---------------------------------------------------------------- أدوات

    /** يقرأ أي قيمة (نص/رقم/منطقي/null) كنص، ويتخطى المصفوفات والكائنات. */
    private static String loose(JsonReader r) throws IOException {
        JsonToken t = r.peek();
        if (t == JsonToken.STRING || t == JsonToken.NUMBER) return r.nextString();
        if (t == JsonToken.BOOLEAN) return String.valueOf(r.nextBoolean());
        if (t == JsonToken.NULL) { r.nextNull(); return null; }
        r.skipValue();
        return null;
    }

    private static float parseFloat(String s) {
        if (s == null) return 0f;
        try { return Float.parseFloat(s.trim()); } catch (Exception e) { return 0f; }
    }

    private static long parseLong(String s) {
        if (s == null) return 0L;
        try {
            long v = Long.parseLong(s.trim());
            return v < 100000000000L ? v * 1000L : v;
        } catch (Exception e) {
            return 0L;
        }
    }
}
