package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * تنزيل الأفلام والحلقات للمشاهدة بدون إنترنت.
 *
 * قواعد ثابتة بسبب لوحات Xtream (تحظر الـIP عند كثرة الاتصالات، انظر xtream-panel-rate-limits):
 * - تنزيل واحد فقط في كل وقت، والباقي في طابور.
 * - اتصال واحد لكل ملف: لا تقسيم للملف إلى أجزاء متوازية.
 * - أثناء مشاهدة بث من السيرفر يتوقف التنزيل ويكمل تلقائياً بعد إغلاق المشغل، فلا يصبح
 *   للعميل اتصالان في نفس اللحظة.
 * الاستئناف بطلب Range من حيث توقف الملف الجزئي (.part)، فانقطاع النت أو إغلاق البرنامج لا
 * يعيد التنزيل من الصفر. معلومات كل ملف (الاسم والصورة) تُحفظ معه، فصفحة التنزيلات تعمل بلا نت.
 */
public final class Downloads {

    public static final String QUEUED = "queued";
    public static final String RUNNING = "running";
    public static final String PAUSED = "paused";
    public static final String DONE = "done";
    public static final String FAILED = "failed";

    private static final int BUFFER = 64 * 1024;
    private static final long SPACE_MARGIN = 50L * 1024 * 1024;
    /**
     * محاولات متتالية بلا أي تقدّم قبل إعلان الفشل: 10 لتعذّر الوصول (نحو 20 دقيقة)، و24 لرفض «مشغول»
     * (الاشتراك مفتوح على جهاز آخر: نحو ساعتين). كانت 3 محاولات خلال نصف دقيقة، فانقطاع قصير للنت أثناء
     * تنزيل موسم يُفشل كل حلقاته، ويلزم استئناف كل واحدة باليد. نفس القيم في electron/downloads.js.
     */
    private static final int MAX_NET_RETRIES = 10, MAX_BUSY_RETRIES = 24;
    private static final int[] RETRY_SECONDS = {5, 10, 20, 40, 60, 120, 180, 300};
    /** بلا إنترنت: انتظار بلا حد (ليس فشلاً)، ومحاولة كل دقيقتين احتياطاً لو أخطأ النظام في حالة الشبكة. */
    private static final long OFFLINE_TRY_MS = 120_000;
    private static final long NEXT_GAP_MS = 1500;
    private static final String OFFLINE = "بانتظار عودة الإنترنت — يكمل وحده من حيث توقف";

    public static final class Item {
        public String id, kind, title, subtitle, poster, url, ext, contentKey, seriesId, accountId;
        public String file, posterFile, state = QUEUED, error = "";
        public long total, done, speed, createdAt;
        public int season, episode, dirIndex;
        transient int retries;
        /** لا يُعاد قبل هذا الوقت (elapsedRealtime) بعد محاولة فاشلة. */
        transient long notBefore;

        public boolean isActive() {
            return QUEUED.equals(state) || RUNNING.equals(state);
        }

        public int percent() {
            return total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
        }

        JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id).put("kind", kind).put("title", title).put("subtitle", subtitle)
                        .put("poster", poster).put("url", url).put("ext", ext).put("contentKey", contentKey)
                        .put("seriesId", seriesId).put("accountId", accountId).put("file", file)
                        .put("posterFile", posterFile).put("state", state).put("error", error)
                        .put("total", total).put("done", done).put("createdAt", createdAt)
                        .put("season", season).put("episode", episode).put("dirIndex", dirIndex);
            } catch (Exception ignored) { }
            return o;
        }

        static Item fromJson(JSONObject o) {
            Item i = new Item();
            i.id = o.optString("id");
            i.kind = o.optString("kind");
            i.title = o.optString("title");
            i.subtitle = o.optString("subtitle");
            i.poster = o.optString("poster");
            i.url = o.optString("url");
            i.ext = o.optString("ext", "mp4");
            i.contentKey = o.optString("contentKey");
            i.seriesId = o.optString("seriesId");
            i.accountId = o.optString("accountId");
            i.file = o.optString("file");
            i.posterFile = o.optString("posterFile");
            i.state = o.optString("state", QUEUED);
            i.error = o.optString("error");
            i.total = o.optLong("total");
            i.done = o.optLong("done");
            i.createdAt = o.optLong("createdAt");
            i.season = o.optInt("season");
            i.episode = o.optInt("episode");
            i.dirIndex = o.optInt("dirIndex");
            return i;
        }
    }

    public interface Listener {
        void onDownloadsChanged();
    }

    private static Downloads instance;

    public static synchronized Downloads get(Context ctx) {
        if (instance == null) instance = new Downloads(ctx.getApplicationContext());
        return instance;
    }

    private final Context app;
    private final SharedPreferences prefs;
    private final Object lock = new Object();
    private final List<Item> items = new ArrayList<>();
    private final List<Listener> listeners = new CopyOnWriteArrayList<>();
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean playbackActive;
    private volatile HttpURLConnection activeConn;
    private volatile boolean offline;
    private Item current;
    private Thread worker;
    private long lastNotify;
    private boolean notifyPosted;

    private Downloads(Context app) {
        this.app = app;
        this.prefs = app.getSharedPreferences("almezo_downloads", Context.MODE_PRIVATE);
        Vpn.start(app);
        load();
    }

    /** VPN اشتغل أو توقف أو غيّر الدولة: الملف الذي ينتظر مهلته يجرّب الطريق الجديد الآن. */
    static void routeChanged() {
        Downloads d = instance;
        if (d == null) return;
        synchronized (d.lock) {
            for (Item i : d.items) if (QUEUED.equals(i.state)) i.notBefore = 0;
            d.lock.notifyAll();
        }
    }

    // ------------------------------------------------------------------ الحفظ

    private void load() {
        try {
            JSONArray arr = new JSONArray(prefs.getString("items", "[]"));
            for (int n = 0; n < arr.length(); n++) {
                Item i = Item.fromJson(arr.getJSONObject(n));
                // التنزيلات القديمة كانت تُعرَّف برقم الفيلم وحده (vod:125)، فيختلط فيلمان بنفس الرقم
                // من سيرفرين. نضيف لها الحساب المحفوظ معها فتبقى ظاهرة لحسابها فقط.
                if (i.id.indexOf('@') < 0 && i.accountId != null && !i.accountId.isEmpty()) {
                    i.id = scopedId(i.id, i.accountId);
                }
                // التنزيل الذي كان يعمل عند إغلاق البرنامج يعود للطابور ويكمل من ملفه الجزئي
                if (RUNNING.equals(i.state)) i.state = QUEUED;
                File part = new File(i.file + ".part");
                if (!DONE.equals(i.state) && part.exists()) i.done = part.length();
                // حُذف من خارج البرنامج: يخرج من القائمة. أما بطاقة ذاكرة منزوعة الآن فملفاتها باقية عليها (كانت تختفي من القائمة للأبد)
                if (DONE.equals(i.state) && !new File(i.file).exists() && !onMissingCard(i)) continue;
                items.add(i);
            }
        } catch (Exception ignored) { }
    }

    /** الملف على بطاقة ذاكرة خارجية ليست في الجهاز الآن. */
    static boolean onMissingCard(Item i) {
        File dir = i.dirIndex > 0 && i.file != null ? new File(i.file).getParentFile() : null;
        return dir != null && !dir.exists();
    }

    private void save() {
        JSONArray arr = new JSONArray();
        synchronized (lock) {
            for (Item i : items) arr.put(i.toJson());
        }
        prefs.edit().putString("items", arr.toString()).apply();
    }

    // ------------------------------------------------------------------ أماكن الحفظ

    /** أماكن الحفظ المتاحة: الذاكرة الداخلية ثم أي بطاقة SD (مجلدات البرنامج، بلا أذونات). */
    public List<File> storageDirs() {
        List<File> out = new ArrayList<>();
        File[] dirs = ContextCompat.getExternalFilesDirs(app, null);
        if (dirs != null) {
            for (File d : dirs) {
                if (d == null) continue;
                File dl = new File(d, "Downloads");
                if (dl.exists() || dl.mkdirs()) out.add(dl);
            }
        }
        if (out.isEmpty()) {
            File dl = new File(app.getFilesDir(), "Downloads");
            dl.mkdirs();
            out.add(dl);
        }
        return out;
    }

    public int storageIndex() {
        int i = prefs.getInt("dir", 0);
        return i < storageDirs().size() ? i : 0;
    }

    public void setStorageIndex(int i) {
        prefs.edit().putInt("dir", i).apply();
        notifyChanged(true);
    }

    /** نص بلغة المشغل الحالية (للنصوص التي تتحدّث كل ثانية، فلا تومض بالعربي قبل الترجمة). */
    static String tr(String ar, String en) { return Lang.englishNow() ? en : ar; }

    public static String storageLabel(int index) {
        return index == 0 ? tr("ذاكرة الجهاز", "Device storage") : tr("بطاقة الذاكرة الخارجية (SD)", "External memory card (SD)");
    }

    public static long freeBytes(File dir) {
        try {
            return new StatFs(dir.getPath()).getAvailableBytes();
        } catch (Exception e) {
            return dir.getUsableSpace();
        }
    }

    // ------------------------------------------------------------------ القراءة

    public List<Item> all() {
        synchronized (lock) {
            return new ArrayList<>(items);
        }
    }

    public Item find(String id) {
        synchronized (lock) {
            for (Item i : items) if (i.id.equals(id)) return i;
        }
        return null;
    }

    /** معرّف التنزيل: نوع المحتوى ورقمه والحساب (السيرفر + المستخدم)، فلا يلتقي فيلمان من سيرفرين. */
    public static String scopedId(String base, String accountId) {
        return (accountId == null || accountId.isEmpty()) ? base : base + "@" + accountId;
    }

    /** تنزيل هذا المحتوى لهذا الحساب (أو تنزيل قديم بلا حساب محفوظ). */
    public Item findFor(String base, String accountId) {
        Item i = find(scopedId(base, accountId));
        if (i != null) return i;
        Item legacy = find(base);
        return legacy != null && (legacy.accountId == null || legacy.accountId.isEmpty()) ? legacy : null;
    }

    /** مسار الملف المحلي لهذا المحتوى في هذا الحساب، وإلا null. */
    public String localFileFor(String base, String accountId) {
        Item i = findFor(base, accountId);
        return i == null ? null : localFile(i.id);
    }

    public Item current() {
        return current;
    }

    /** مسار الملف المحلي إن كان التنزيل مكتملاً وموجوداً، وإلا null. */
    public String localFile(String id) {
        Item i = find(id);
        if (i == null || !DONE.equals(i.state)) return null;
        File f = new File(i.file);
        return f.exists() ? f.getAbsolutePath() : null;
    }

    public boolean isPlaybackActive() {
        return playbackActive;
    }

    public boolean isOffline() {
        return offline;
    }

    public boolean hasActiveWork() {
        synchronized (lock) {
            for (Item i : items) if (i.isActive()) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ الأوامر

    /** يضيف للطابور ويعيد العنصر (أو الموجود إن كان مضافاً مسبقاً). */
    public Item enqueue(Item req) {
        synchronized (lock) {
            Item existing = find(req.id);
            if (existing != null) {
                if (FAILED.equals(existing.state) || PAUSED.equals(existing.state)) {
                    existing.state = QUEUED;
                    existing.error = "";
                    existing.retries = 0;
                    existing.notBefore = 0;
                    existing.url = req.url; // قد يتغير الهوست أو كلمة المرور
                }
                save();
                startWork();
                return existing;
            }
            int dirIndex = storageIndex();
            File dir = storageDirs().get(dirIndex);
            req.dirIndex = dirIndex;
            req.file = uniqueFile(dir, fileBase(req), req.ext).getAbsolutePath();
            req.posterFile = new File(dir, ".posters/" + safeName(req.id) + ".jpg").getAbsolutePath();
            req.state = QUEUED;
            req.createdAt = System.currentTimeMillis();
            items.add(req);
        }
        save();
        startWork();
        return req;
    }

    public void pause(String id) {
        synchronized (lock) {
            Item i = find(id);
            if (i != null && i.isActive()) {
                i.state = PAUSED;
                i.speed = 0;
            }
            lock.notifyAll();
        }
        save();
        notifyChanged(true);
    }

    public void resume(String id) {
        synchronized (lock) {
            Item i = find(id);
            if (i != null && (PAUSED.equals(i.state) || FAILED.equals(i.state))) {
                i.state = QUEUED;
                i.error = "";
                i.retries = 0;
                i.notBefore = 0;
            }
        }
        save();
        startWork();
    }

    /** إلغاء تنزيل أو حذف ملف منزّل: يزيل الملف والجزئي والصورة والعنصر. */
    public void remove(String id) {
        Item i;
        synchronized (lock) {
            i = find(id);
            if (i == null) return;
            items.remove(i);
            lock.notifyAll();
        }
        // العامل يلاحظ الإزالة ويتوقف؛ نحذف بعد لحظة حتى لا يكتب في ملف محذوف
        final Item gone = i;
        main.postDelayed(() -> {
            new File(gone.file + ".part").delete();
            new File(gone.file).delete();
            if (gone.posterFile != null) new File(gone.posterFile).delete();
        }, 600);
        save();
        notifyChanged(true);
    }

    /** المشغل يبث من السيرفر: يتوقف التنزيل حتى لا يصبح للعميل اتصالان بالسيرفر. */
    /**
     * @return true لو كان هناك تنزيل جارٍ وقُطع اتصاله الآن: على المشغل أن ينتظر مهلة الإغلاق (ثانية ونصف)
     * قبل أن يفتح اتصاله، فلا يلتقي اتصالان باللوحة.
     */
    public boolean setPlaybackActive(boolean active) {
        synchronized (lock) {
            if (playbackActive == active) return false;
            playbackActive = active;
            lock.notifyAll();
        }
        // قطع اتصال التنزيل فوراً. كان انتظار إغلاقه هنا يجمّد الواجهة حتى 1.1 ثانية عند فتح المشغل؛
        // الآن يعرف المشغل من القيمة المرتجعة أن عليه تأخير اتصاله، والواجهة تبقى حية.
        final HttpURLConnection conn = activeConn;
        boolean cut = active && conn != null;
        if (cut) new Thread(conn::disconnect, "almezo-dl-abort").start();
        notifyChanged(true);
        if (!active) startWork();
        return cut;
    }

    /** بعد فتح البرنامج: ما بقي في الطابور يكمل (يُستدعى من الشاشات عند فتحها). */
    public void resumePending() {
        if (hasActiveWork()) startWork();
    }

    // ------------------------------------------------------------------ المستمعون

    public void addListener(Listener l) {
        listeners.add(l);
    }

    public void removeListener(Listener l) {
        listeners.remove(l);
    }

    /** إشعار الواجهة: التغييرات الكبيرة فوراً، والتقدّم مرتين في الثانية على الأكثر. */
    private void notifyChanged(boolean immediate) {
        long now = System.currentTimeMillis();
        if (!immediate && now - lastNotify < 500) return;
        lastNotify = now;
        if (notifyPosted && !immediate) return;
        notifyPosted = true;
        main.post(() -> {
            notifyPosted = false;
            for (Listener l : listeners) l.onDownloadsChanged();
        });
    }

    // ------------------------------------------------------------------ العامل

    private void startWork() {
        synchronized (lock) {
            lock.notifyAll();
            if (worker == null || !worker.isAlive()) {
                worker = new Thread(this::loop, "almezo-downloads");
                worker.setPriority(Thread.MIN_PRIORITY + 1);
                worker.start();
            }
        }
        if (hasActiveWork()) DownloadService.start(app);
        notifyChanged(true);
    }

    /** أول ملف في الطابور حان وقته: المتعثر ينتظر مهلته ولا يوقف ما بعده إن كان من سيرفر آخر. */
    private Item pickNext() {
        long now = android.os.SystemClock.elapsedRealtime();
        for (Item i : items) if (QUEUED.equals(i.state) && i.notBefore <= now) return i;
        return null;
    }

    /** كم ننتظر حتى يحين أقرب ملف في الطابور. */
    private long nextWait() {
        long now = android.os.SystemClock.elapsedRealtime(), best = 60_000;
        for (Item i : items) if (QUEUED.equals(i.state)) best = Math.min(best, i.notBefore - now);
        return Math.max(50, best);
    }

    private long offlineTryAt;

    /** هل ننتظر عودة الشبكة الآن؟ يُستدعى داخل القفل، ويحدّث نص الطابور عند تغيّر الحالة. */
    private boolean waitForNetwork() {
        long now = android.os.SystemClock.elapsedRealtime();
        boolean off = !Work.online(app);
        if (off != offline) {
            offline = off;
            if (off) offlineTryAt = now + OFFLINE_TRY_MS;
            for (Item i : items) {
                if (!QUEUED.equals(i.state)) continue;
                if (off) i.error = OFFLINE;
                else { if (OFFLINE.equals(i.error)) i.error = ""; i.notBefore = 0; } // عادت الشبكة: لا ننتظر بقية المهلة
            }
            notifyChanged(true);
        }
        if (!off) return false;
        if (now < offlineTryAt) return true;
        offlineTryAt = now + OFFLINE_TRY_MS;
        return false;
    }

    private void loop() {
        while (true) {
            Item next;
            synchronized (lock) {
                while (true) {
                    if (!hasActiveWork()) {
                        worker = null;
                        current = null;
                        offline = false;
                        notifyChanged(true);
                        return; // لا عمل: الخدمة تتوقف من نفسها عند الإشعار
                    }
                    long wait;
                    if (playbackActive) wait = 60_000;
                    else if (waitForNetwork()) wait = 5_000;
                    else {
                        next = pickNext();
                        if (next != null) break;
                        wait = nextWait();
                    }
                    try { lock.wait(wait); } catch (InterruptedException e) { worker = null; return; }
                }
                next.state = RUNNING;
                next.error = "";
                current = next;
            }
            save();
            notifyChanged(true);
            try {
                download(next);
            } catch (Throwable t) {
                android.util.Log.w("AlmezoDL", "download error: " + next.id, t);
                synchronized (lock) {
                    if (items.contains(next) && RUNNING.equals(next.state) && playbackActive) {
                        next.state = QUEUED; // قُطع عمداً لأن المشاهدة بدأت: يكمل بعدها بلا عدّ محاولة
                        next.speed = 0;
                    } else if (items.contains(next) && RUNNING.equals(next.state)) {
                        next.speed = 0;
                        // رفض "مشغول" (403 وأخواتها) مؤقت: التنزيل يُستأنف بعد ثانية من إغلاق المشغل، واللوحة ذات
                        // الاتصال الواحد تبقى تحسب اتصال المشغل ثوانيَ، فكان يُعلَّم فاشلاً نهائياً برسالة مضلِّلة
                        int code = t instanceof HttpException ? ((HttpException) t).code : 0;
                        boolean busy = isBusyCode(code) || t instanceof NotVideoException;
                        boolean net = !busy && code == 0 && !(t instanceof SpaceException) && !(t instanceof DiskException);
                        if (net && !Work.online(app)) {
                            next.state = QUEUED; // انقطع الإنترنت كله: ليست محاولة فاشلة، والحلقة تنتظر عودته
                            next.error = OFFLINE;
                        } else {
                            next.retries++;
                            boolean over = (code == 401 || code == 403) && subscriptionOver(next);
                            if (!over && next.retries <= (busy ? MAX_BUSY_RETRIES : net ? MAX_NET_RETRIES : 0)) {
                                next.state = QUEUED; // انقطاع مؤقت: نعيد المحاولة من حيث توقف
                                next.error = busy ? "السيرفر مشغول، إعادة المحاولة…" : "انقطع الاتصال، إعادة المحاولة…";
                                holdBack(next);
                            } else {
                                next.state = FAILED;
                                next.error = over ? "انتهى اشتراك هذا الحساب — جدّده ثم اضغط استئناف" : friendlyError(t);
                            }
                        }
                    }
                }
                save();
                notifyChanged(true);
            }
            synchronized (lock) {
                current = null;
                if (DONE.equals(next.state)) spaceOut(next);
            }
        }
    }

    /** اللوحة تبقى تحسب الاتصال المنتهي لحظات، والطلب الملاصق له يُرفض «مشغول»: مهلة قصيرة قبل الملف التالي من الحساب نفسه. */
    private void spaceOut(Item i) {
        long until = android.os.SystemClock.elapsedRealtime() + NEXT_GAP_MS;
        for (Item o : items) {
            if (QUEUED.equals(o.state) && i.accountId != null && i.accountId.equals(o.accountId)) o.notBefore = Math.max(o.notBefore, until);
        }
    }

    /** مهلة متزايدة للملف المتعثر ولكل ما ينتظر من الحساب نفسه: السيرفر المتوقف لا يُسأل عن كل حلقة على حدة. */
    private void holdBack(Item i) {
        long until = android.os.SystemClock.elapsedRealtime()
                + RETRY_SECONDS[Math.min(i.retries, RETRY_SECONDS.length) - 1] * 1000L;
        for (Item o : items) {
            if (o == i || (QUEUED.equals(o.state) && i.accountId != null && i.accountId.equals(o.accountId))) {
                o.notBefore = Math.max(o.notBefore, until);
            }
        }
    }

    private Models.Account accountOf(Item i) {
        if (i.accountId == null || i.accountId.isEmpty()) return null;
        for (Models.Account a : new Store(app).accounts()) if (i.accountId.equals(a.id)) return a;
        return null;
    }

    private boolean subscriptionOver(Item i) {
        try {
            Models.Account a = accountOf(i);
            long exp = a == null ? 0 : ExpiryReminder.expMs(a.userInfoJson);
            return exp > 0 && exp < System.currentTimeMillis();
        } catch (Throwable t) {
            return false;
        }
    }

    /** رابط الملف بالهوست وكلمة المرور الحاليين: التنزيل قد ينتظر أياماً، والمدير يغيّر هوست السيرفر. */
    private String freshUrl(Item i) {
        try {
            Models.Account a = accountOf(i);
            int at = i.contentKey == null ? -1 : i.contentKey.indexOf(':');
            if (a == null || at < 0) return i.url;
            i.url = new Xtream(app, a).streamUrl("episode".equals(i.kind) ? Models.SERIES : Models.VOD,
                    i.contentKey.substring(at + 1), i.ext);
        } catch (Throwable ignored) { }
        return i.url;
    }

    private android.os.PowerManager.WakeLock wake;
    private android.net.wifi.WifiManager.WifiLock wifi;
    private long awakeAt;

    /** أثناء التنزيل فقط: كان الجهاز ينام والشاشة مطفأة فيقف التنزيل أو يزحف. */
    private void keepAwake(boolean on) {
        try {
            if (!on) {
                if (wake != null && wake.isHeld()) wake.release();
                if (wifi != null && wifi.isHeld()) wifi.release();
                return;
            }
            awakeAt = android.os.SystemClock.elapsedRealtime();
            if (wake == null) {
                android.os.PowerManager pm = (android.os.PowerManager) app.getSystemService(Context.POWER_SERVICE);
                wake = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "almezo:download");
                wake.setReferenceCounted(false);
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) app.getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    wifi = wm.createWifiLock(android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF, "almezo:download");
                    wifi.setReferenceCounted(false);
                }
            }
            wake.acquire(30 * 60_000L); // تتجدد كل 10 دقائق ما دام التنزيل يتقدّم
            if (wifi != null && !wifi.isHeld()) wifi.acquire();
        } catch (Throwable ignored) { }
    }

    /** السيرفر رد بصفحة أو رسالة بدل الفيديو (لوحات ترد 200 حين يكون الاشتراك مشغولاً): كانت تُحفظ «فيلماً» لا يعمل. */
    private static final class NotVideoException extends IOException {
        NotVideoException() { super("not video"); }
    }

    private static final class SpaceException extends IOException {
        SpaceException() { super("space"); }
    }

    /** فشل الكتابة على الذاكرة (امتلأت، أو أُخرجت بطاقة SD، أو لا صلاحية) — ليس انقطاع إنترنت. */
    private static final class DiskException extends IOException {
        DiskException(Throwable cause) { super("disk", cause); }
    }

    private static final class HttpException extends IOException {
        final int code;
        HttpException(int code) { super("HTTP " + code); this.code = code; }
    }

    private static boolean isBusyCode(int c) {
        return c == 401 || c == 403 || c == 429 || (c >= 500 && c < 600);
    }

    private static String friendlyError(Throwable t) {
        if (t instanceof SpaceException) return "المساحة غير كافية على الجهاز";
        if (t instanceof NotVideoException) return "السيرفر أرسل رسالة بدل الفيديو — حاول لاحقاً";
        if (t instanceof DiskException) {
            String m = String.valueOf(t.getCause() != null ? t.getCause().getMessage() : "");
            if (m.contains("ENOSPC")) return "امتلأت الذاكرة — احذف ملفات ثم اضغط استئناف، وما تم تنزيله محفوظ";
            if (m.contains("EACCES") || m.contains("EROFS") || m.contains("EPERM")) return "لا يمكن الكتابة في مكان الحفظ — غيّر مكان التنزيل";
            return "تعذّرت الكتابة في مكان الحفظ (هل أُخرجت بطاقة الذاكرة؟) — ما تم تنزيله محفوظ";
        }
        if (t instanceof HttpException) {
            int c = ((HttpException) t).code;
            if (c == 401 || c == 403) return "السيرفر رفض التنزيل (" + c + ") — قد يكون مشغولاً باتصال آخر أو انتهى الاشتراك";
            if (c == 404) return "الملف غير موجود على السيرفر";
            return "خطأ من السيرفر (" + c + ")";
        }
        return "تعذّر الاتصال بالسيرفر";
    }

    private boolean shouldStop(Item i) {
        synchronized (lock) {
            return !items.contains(i) || !RUNNING.equals(i.state) || playbackActive;
        }
    }

    private void download(Item i) throws IOException {
        keepAwake(true);
        try {
            downloadNow(i);
        } finally {
            activeConn = null;
            keepAwake(false);
        }
    }

    private void downloadNow(Item i) throws IOException {
        File target = new File(i.file);
        File part = new File(i.file + ".part");
        File parent = target.getParentFile();
        if (parent != null) parent.mkdirs();
        long have = part.exists() ? part.length() : 0;

        synchronized (lock) {
            if (playbackActive) { i.state = QUEUED; return; } // بدأت المشاهدة قبل الاتصال
        }
        HttpURLConnection c = open(freshUrl(i), have, true);
        int code = c.getResponseCode();
        String range = c.getHeaderField("Content-Range");
        if (code == 416 && have > 0) {
            // «تجاوزت آخر الملف»: إما اكتمل، أو تغيّر على السيرفر وصار أصغر. كان بلا حجم معروف يدور إلى ما لا نهاية
            long real = totalFromContentRange(range, i.total);
            c.disconnect();
            if (real > 0 && have == real) { i.total = real; finish(i, part, target); return; }
            restart(i, part);
        }
        long total;
        boolean append;
        if (code == HttpURLConnection.HTTP_PARTIAL && have > 0) {
            total = totalFromContentRange(range, have + c.getContentLengthLong());
            append = true;
            // جزء لا يبدأ من حيث توقفنا، أو ملف تغيّر حجمه على السيرفر: خلط الجزأين يُفسد الفيديو
            long start = rangeStart(range);
            if ((start >= 0 && start != have) || (i.total > 0 && total > 0 && total != i.total)) {
                c.disconnect();
                restart(i, part);
            }
        } else if (code == HttpURLConnection.HTTP_OK) {
            total = c.getContentLengthLong(); // السيرفر تجاهل Range: نبدأ من الصفر
            have = 0;
            append = false;
        } else {
            c.disconnect();
            throw new HttpException(code);
        }

        String kind = String.valueOf(c.getContentType()).toLowerCase(Locale.ROOT);
        if (total < 1024 * 1024 && (kind.contains("html") || kind.contains("json") || (kind.startsWith("text/") && total > 0))) {
            c.disconnect();
            throw new NotVideoException();
        }

        long needed = total > 0 ? total - have : 0;
        if (needed > 0 && freeBytes(parent) < needed + SPACE_MARGIN) {
            c.disconnect();
            throw new SpaceException();
        }

        synchronized (lock) {
            i.total = total;
            i.done = have;
        }
        byte[] buf = new byte[BUFFER];
        long windowStart = System.currentTimeMillis(), windowBytes = 0, lastSave = windowStart;
        OutputStream fileOut;
        try {
            fileOut = new FileOutputStream(part, append);
        } catch (IOException e) {
            activeConn = null;
            c.disconnect();
            throw new DiskException(e);
        }
        try (InputStream in = c.getInputStream(); OutputStream out = fileOut) {
            int n;
            while ((n = in.read(buf)) != -1) {
                try {
                    out.write(buf, 0, n);
                } catch (IOException e) {
                    throw new DiskException(e);
                }
                have += n;
                windowBytes += n;
                long now = System.currentTimeMillis();
                synchronized (lock) {
                    i.done = have;
                    if (now - windowStart >= 1000) {
                        i.speed = windowBytes * 1000 / (now - windowStart);
                        windowStart = now;
                        windowBytes = 0;
                        i.retries = 0; // يتقدّم: انقطاع لاحق يستحق محاولات جديدة
                    }
                }
                if (now - lastSave > 5000) {
                    save();
                    lastSave = now;
                    if (android.os.SystemClock.elapsedRealtime() - awakeAt > 10 * 60_000L) keepAwake(true);
                }
                notifyChanged(false);
                if (shouldStop(i)) break;
            }
        } finally {
            activeConn = null;
            c.disconnect();
        }

        synchronized (lock) {
            i.speed = 0;
            if (!items.contains(i)) return; // أُلغي
            if (!RUNNING.equals(i.state)) { save(); notifyChanged(true); return; } // أُوقف مؤقتاً
            if (playbackActive) { i.state = QUEUED; save(); notifyChanged(true); return; } // يكمل بعد المشاهدة
        }
        if (total > 0 && have < total) throw new IOException("incomplete");
        finish(i, part, target);
    }

    /** يبدأ الملف من أوله في المحاولة التالية (اتصال واحد في كل مرة، فلا نفتح الثاني هنا). */
    private void restart(Item i, File part) throws IOException {
        part.delete();
        synchronized (lock) { i.total = 0; i.done = 0; }
        throw new IOException("restart");
    }

    private void finish(Item i, File part, File target) {
        if (target.exists()) {
            boolean owned;
            synchronized (lock) { owned = pathTaken(target.getPath(), i); }
            if (owned) {
                // الاسم لملف تنزيل آخر (من نسخة سابقة كانت تكرر الأسماء): لا نحذفه، نحفظ باسم جديد
                File parent = target.getParentFile();
                String name = target.getName();
                int dot = name.lastIndexOf('.');
                synchronized (lock) {
                    target = uniqueFile(parent, dot > 0 ? name.substring(0, dot) : name, dot > 0 ? name.substring(dot + 1) : i.ext);
                    i.file = target.getAbsolutePath();
                }
            } else {
                target.delete();
            }
        }
        if (!part.renameTo(target)) {
            synchronized (lock) {
                i.state = FAILED;
                i.error = "تعذّر حفظ الملف";
            }
            save();
            notifyChanged(true);
            return;
        }
        synchronized (lock) {
            i.state = DONE;
            i.done = target.length();
            if (i.total <= 0) i.total = i.done;
            i.error = "";
        }
        savePoster(i);
        save();
        notifyChanged(true);
    }

    /** نسخة محلية من الصورة لتظهر في صفحة التنزيلات بلا نت. */
    private void savePoster(Item i) {
        if (i.poster == null || i.poster.isEmpty() || i.posterFile == null) return;
        File f = new File(i.posterFile);
        if (f.exists()) return;
        File dir = f.getParentFile();
        if (dir != null) dir.mkdirs();
        HttpURLConnection c = null;
        try {
            c = open(i.poster, 0, false);
            if (c.getResponseCode() != HttpURLConnection.HTTP_OK) return;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(f)) {
                byte[] buf = new byte[16 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
        } catch (Exception e) {
            f.delete();
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /**
     * اتصال واحد، مع تتبّع التحويلات يدوياً (http↔https لا يتبعها أندرويد تلقائياً).
     * @param track اتصال ملف: يُسجَّل قبل أن يبدأ، فيقطعه فتح المشغل حتى لو كان السيرفر لم يرد بعد. كان يُسجَّل بعد
     *              وصول الرد، ففتح المشغل في تلك الثواني يترك اتصالين باللوحة.
     */
    private HttpURLConnection open(String url, long from, boolean track) throws IOException {
        String u = url;
        for (int hop = 0; hop < 5; hop++) {
            HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
            if (track) {
                activeConn = c;
                synchronized (lock) { if (playbackActive) throw new IOException("playback"); }
            }
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20_000);
            c.setReadTimeout(30_000);
            c.setRequestProperty("User-Agent", Xtream.USER_AGENT);
            c.setRequestProperty("Accept-Encoding", "identity");
            if (from > 0) c.setRequestProperty("Range", "bytes=" + from + "-");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) throw new HttpException(code);
                u = new URL(new URL(u), loc).toString();
                continue;
            }
            return c;
        }
        throw new IOException("too many redirects");
    }

    /** أول بايت في الجزء المُرسل («bytes 100-200/300» ← 100)، أو -1. */
    private static long rangeStart(String header) {
        if (header == null) return -1;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+)\\s*-").matcher(header);
        try { return m.find() ? Long.parseLong(m.group(1)) : -1; } catch (Exception e) { return -1; }
    }

    private static long totalFromContentRange(String header, long fallback) {
        if (header != null) {
            int slash = header.lastIndexOf('/');
            if (slash >= 0) {
                try { return Long.parseLong(header.substring(slash + 1).trim()); } catch (Exception ignored) { }
            }
        }
        return fallback;
    }

    // ------------------------------------------------------------------ أدوات

    static String safeName(String s) {
        String n = s == null ? "" : s.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").replaceAll("\\s+", " ").trim();
        if (n.length() > 80) n = n.substring(0, 80).trim();
        return n.isEmpty() ? "ALmEz0" : n;
    }

    /**
     * اسم الملف: الحلقة تحمل رقم الموسم والحلقة (Show - الحلقة 1 - S02E01). كان الاسم بلا موسم،
     * فتأخذ الحلقة 1 من الموسمين الاسم نفسه ويحذف آخرهما اكتمالاً ملف الأول.
     */
    private static String fileBase(Item req) {
        String t = req.title;
        if ("episode".equals(req.kind) && (req.season > 0 || req.episode > 0)) {
            t = t + String.format(Locale.US, " - S%02dE%02d", Math.max(0, req.season), Math.max(0, req.episode));
        }
        return t;
    }

    /** الاسم محجوز إن كان على القرص أو لعنصر آخر في القائمة (ولو لم يبدأ تنزيله بعد). */
    private boolean pathTaken(String path, Item except) {
        for (Item o : items) {
            if (o != except && o.file != null && o.file.equalsIgnoreCase(path)) return true;
        }
        return false;
    }

    private File uniqueFile(File dir, String title, String ext) {
        String e = (ext == null || ext.isEmpty()) ? "mp4" : ext.replaceAll("[^A-Za-z0-9]", "");
        String base = safeName(title);
        File f = new File(dir, base + "." + e);
        int n = 2;
        while (f.exists() || new File(f.getPath() + ".part").exists() || pathTaken(f.getPath(), null)) {
            f = new File(dir, base + " (" + n++ + ")." + e);
        }
        return f;
    }

    /** يعزل قيمة إنجليزية (أرقام ووحدات) داخل نص عربي حتى لا تتبعثر حول الكلمات. */
    public static String ltr(String s) {
        return "⁦" + s + "⁩";
    }

    public static String formatBytes(long b) {
        if (b <= 0) return "0 MB";
        if (b >= 1024L * 1024 * 1024) return String.format(Locale.US, "%.2f GB", b / (1024.0 * 1024 * 1024));
        return String.format(Locale.US, "%.1f MB", b / (1024.0 * 1024));
    }

    public static String formatSpeed(long bps) {
        if (bps <= 0) return "—";
        if (bps >= 1024 * 1024) return String.format(Locale.US, "%.1f MB/s", bps / (1024.0 * 1024));
        return String.format(Locale.US, "%d KB/s", bps / 1024);
    }

    public static String formatEta(Item i) {
        if (i.speed <= 0 || i.total <= 0) return "—";
        long sec = (i.total - i.done) / i.speed;
        if (Lang.englishNow()) {
            if (sec >= 3600) return String.format(Locale.US, "%dh %dm", sec / 3600, (sec % 3600) / 60);
            if (sec >= 60) return String.format(Locale.US, "%dm %ds", sec / 60, sec % 60);
            return sec + "s";
        }
        if (sec >= 3600) return String.format(Locale.US, "%d س %d د", sec / 3600, (sec % 3600) / 60);
        if (sec >= 60) return String.format(Locale.US, "%d د %d ث", sec / 60, sec % 60);
        return sec + " ث";
    }

    /** وصف الحالة بالعربية للواجهة. */
    public String statusText(Item i) {
        switch (i.state) {
            case RUNNING: return "جاري التنزيل";
            case QUEUED:
                if (playbackActive) return "متوقف أثناء المشاهدة — يُستكمل بعد إغلاق المشغل";
                if (i.error != null && !i.error.isEmpty()) return i.error;
                return "في قائمة الانتظار";
            case PAUSED: return "متوقف مؤقتاً";
            case DONE: return onMissingCard(i) ? "بطاقة الذاكرة غير موصولة — الملف محفوظ عليها" : "تم التنزيل — جاهز للمشاهدة بدون إنترنت";
            case FAILED: return "فشل: " + i.error;
            default: return "";
        }
    }
}
