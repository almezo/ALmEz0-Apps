package com.almezo.servers;

import android.net.Uri;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.TransferListener;

import java.io.File;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Map;
import java.util.TreeMap;

/**
 * التنزيل المسبق على ذاكرة الجهاز (وضع الإنترنت الضعيف، الأفلام والحلقات).
 *
 * المشكلة: مخزن المشغل في الرام صغير (دقيقة تقريباً، والبوكسات ذاكرتها قليلة)، فلما النت يهبط دقيقتين
 * الفيلم يقطّع حتى لو النت في المتوسط يكفي. هنا اتصال واحد بالسيرفر (نفس اتصال المشاهدة، اللوحة تسمح
 * باتصال واحد) يسحب الفيلم بأقصى سرعة النت ويكتبه في ملفات صغيرة على الجهاز، والمشغل يقرا منها. فالفيلم
 * يسبق المشاهدة بدقائق كثيرة، وأي هبوط في النت ياكل من الاحتياطي اللي على الجهاز مش من الصورة.
 *
 * - التقديم داخل اللي تنزّل: فوري بلا اتصال جديد. لبرّا: نسكّروا الاتصال ونفتحوا من المكان الجديد.
 * - السيرفر يرفض لأنه لسه يحسب الاتصال القديم (403/429/5xx): انتظارات هادئة متباعدة (نفس سياسة المشغل).
 * - مساحة محدودة: اللي فات من زمان ينمسح، وما نسبقوش أكثر من حد المساحة.
 * - نفس الفكرة في برنامج الكمبيوتر (electron/readahead.js).
 */
final class ReadAhead {
    private static final String TAG = "MZRA";
    private static final int CHUNK = 4 << 20;
    /** القراءة في مكان قدام القارئ بأقل من هذا: نستنوه يوصل بدل ما نفتحوا اتصال جديد. */
    private static final long JUMP_TOL = 3L << 20;
    /** نحتفظوا بهذا القدر وراء مكان المشاهدة (ترجيع قصير بلا اتصال جديد). */
    private static final long BACK_KEEP = 64L << 20;
    /** القارئ موقّف (سبق بزاف) أكثر من هذا: نسكّروا الاتصال (السيرفر يقفل الاتصال الساكت) ونفتحوا بعدين. */
    private static final long IDLE_CLOSE_MS = 20_000;
    private static final long[] BUSY_DELAYS_MS = {1500, 3000, 4500, 6000, 6000, 8000};
    private static final long OPEN_WAIT_MS = 45_000;

    private static final class Chunk {
        final long idx;
        final File file;
        RandomAccessFile raf;
        int from, to;

        Chunk(long idx, File file) { this.idx = idx; this.file = file; }
    }

    private final DataSource.Factory upstreamFactory;
    private final File dir;
    private final Object lock = new Object();

    // ---- تحت lock ----
    private String url;
    private long total = C.LENGTH_UNSET;
    private final TreeMap<Long, Chunk> chunks = new TreeMap<>();
    private long stored;
    private long readerFrom = -1, readerPos = -1;
    private long wantPos;
    private long restartTo = -1;
    private IOException fatal;
    private boolean closed;
    private Thread thread;
    @Nullable private DataSource up;
    private long diskCap, aheadCap;
    private boolean paused;
    /** بعد ما تسكّر اتصال قديم (فيلم/حلقة ثانية): ما نفتحوش جديد قبل المهلة (اللوحة تسمح باتصال واحد). */
    private long openNotBefore;
    private static final long SWITCH_GAP_MS = 1500;

    // ---- قياس السرعة (من خيط القارئ) ----
    private final long[] winBytes = new long[12], winMs = new long[12];
    private int winN, winHead;
    private long accBytes, accMs;
    private volatile float netBps = -1f;
    /** بايتات لكل ثانية فيديو (حجم الملف ÷ مدته)، يحددها المشغل لما يعرف المدة. */
    private volatile double byteRate;
    private volatile boolean enabled;

    ReadAhead(DataSource.Factory upstreamFactory, File dir) {
        this.upstreamFactory = upstreamFactory;
        this.dir = dir;
        // بقايا مشغل قديم تسكّر فجأة (التطبيق انقتل): نمسحوها باش ما تاخذش مساحة الجهاز
        new Thread(() -> {
            File[] old = dir.listFiles();
            if (old == null) return;
            synchronized (lock) {
                if (url != null) return; // بدا يخدم قبل ما نوصلوا: dropAll يتكفل
                for (File f : old) if (f.getName().startsWith("ra_")) //noinspection ResultOfMethodCallIgnored
                    f.delete();
            }
        }, "mz-readahead-clean").start();
    }

    /** شغال للأفلام والحلقات في الوضع الضعيف بس (المشغل يعيد فتح الرابط لما يتبدل). */
    void setEnabled(boolean on) { enabled = on; }

    boolean isEnabled() { return enabled; }

    DataSource.Factory factory() { return Source::new; }

    /** مدة الفيلم بالمللي ثانية (من المشغل): منها نعرفوا قداش ثانية فيديو في كل بايت. */
    void setDurationMs(long ms) {
        long t = snapTotal;
        if (ms > 0 && t > 0) byteRate = t * 1000.0 / ms;
    }

    /** سرعة التحميل الفعلية من السيرفر (بايت/ثانية) وقت ما القارئ يسحب، أو -1. */
    float netBytesPerSec() { return netBps; }

    double byteRate() { return byteRate; }

    /** النسبة: كم ثانية فيديو تنزل في كل ثانية (1 = النت قد الفيلم بالضبط)، أو -1. */
    float ratio() {
        double br = byteRate;
        float n = netBps;
        return br > 0 && n > 0 ? (float) (n / br) : -1f;
    }

    /*
     * نسخة جاهزة من الأرقام للشاشة والمشغل: الكتابة على ذاكرة الجهاز البطيئة (البوكسات) تمسك القفل
     * لين 0.7 ثانية، والشاشة ما تستناش القفل أبداً (كان يعلّق الواجهة، مقيس على المحاكي 24/12/2026).
     * تتحدّث تحت القفل بعد كل تغيير.
     */
    private volatile long snapTotal = C.LENGTH_UNSET, snapAhead;
    private volatile boolean snapComplete, snapCanHold;

    /** تحت lock. */
    private void updSnap() {
        snapTotal = total;
        if (url == null || closed) {
            snapAhead = 0;
            snapComplete = false;
            snapCanHold = false;
            return;
        }
        long ce = contiguousEnd(wantPos);
        snapAhead = Math.max(0, ce - wantPos);
        snapComplete = total > 0 && ce >= total;
        snapCanHold = fatal == null && total > 0 && ce < total && ce - wantPos < aheadCap - 2L * CHUNK;
    }

    /** الجاهز على الجهاز قدام آخر مكان قراه المشغل (بايت). */
    long aheadBytes() { return snapAhead; }

    /** نفس اللي فوق بالثواني (حسب معدل الفيلم)، أو 0 لو مش معروف. */
    double aheadSec() {
        double br = byteRate;
        return br > 0 ? aheadBytes() / br : 0;
    }

    /**
     * بوابة التجميع: وقت وقفة الخطة، لما ذاكرة المشغل تتعبّى (دقيقة) والاحتياطي على الجهاز لسه ما كملش،
     * المشغل يبدا يشغّل وحده (ExoPlayer يعتبر «ما فيش تحميل» = جاهز). فنخلّوه «يحمّل» لكن القراءة توقف
     * هنا: الذاكرة ما تكبرش، والتنزيل على الجهاز يكمل، والمشغل يستنى قرار الخطة (shouldStartPlayback).
     */
    private volatile boolean hold;

    void setHold(boolean on) {
        if (hold == on) return;
        synchronized (lock) {
            hold = on;
            lock.notifyAll();
        }
        Log.d(TAG, on ? "hold on" : "hold off");
    }

    /** البوابة تنفع: فيه مكان قدام على الجهاز، والفيلم لسه ما نزلش كله، وما فيش فشل. */
    boolean canHold() { return snapCanHold; }

    /** الفيلم كله نزل لين آخره من مكان المشاهدة (ما فيش نت مطلوب بعد). */
    boolean completeAhead() { return snapComplete; }

    /**
     * المشغل بيفتح حاجة ثانية (حلقة، أو رجع للوضع العادي): نسكّروا اتصال القارئ فوراً ونمسحوا الملفات،
     * والقارئ يستنى لين يطلب المشغل فيلم جديد. بدونها الاتصال القديم يبقى يسحب والمشغل يفتح اتصال ثاني.
     */
    void reset() {
        synchronized (lock) {
            if (up != null || readerPos >= 0) openNotBefore = SystemClock.elapsedRealtime() + SWITCH_GAP_MS;
            closeUpQuietly();
            dropAll();
            url = null;
            total = C.LENGTH_UNSET;
            readerFrom = readerPos = -1;
            restartTo = -1;
            fatal = null;
            byteRate = 0;
            netBps = -1f;
            hold = false;
            updSnap();
            lock.notifyAll();
        }
    }

    /**
     * المشغل في الخلفية: نغلق الاتصال بالسيرفر ونُبقي ما نزل على الجهاز، ثم نكمل من المكان نفسه عند
     * الرجوع. بدونها كان السحب يستمر والمشاهد خارج التطبيق فيبقى اشتراكه محجوزاً.
     */
    void suspend(boolean on) {
        synchronized (lock) {
            if (suspended == on) return;
            suspended = on;
            if (on && up != null) openNotBefore = SystemClock.elapsedRealtime() + SWITCH_GAP_MS;
            if (on) closeUpQuietly();
            lock.notifyAll();
        }
        Log.d(TAG, on ? "suspend" : "resume");
    }

    /** تحت lock. */
    private boolean suspended;

    /** المشغل تسكّر: نوقفوا القارئ ونمسحوا الملفات. */
    void release() {
        Thread t;
        synchronized (lock) {
            closed = true;
            t = thread;
            thread = null;
            closeUpQuietly();
            dropAll();
            updSnap();
            lock.notifyAll();
        }
        if (t != null) t.interrupt();
    }

    // =====================================================================
    // المشغل يقرا
    // =====================================================================

    private long attach(String u, long pos) throws IOException {
        synchronized (lock) {
            if (closed) throw new IOException("closed");
            if (!u.equals(url)) {
                if (up != null) openNotBefore = SystemClock.elapsedRealtime() + SWITCH_GAP_MS;
                closeUpQuietly();
                dropAll();
                url = u;
                total = C.LENGTH_UNSET;
                readerFrom = readerPos = -1;
                restartTo = -1;
                fatal = null;
                byteRate = 0;
                netBps = -1f;
                winN = 0; winHead = 0; accBytes = 0; accMs = 0;
                computeCaps();
            }
            wantPos = pos;
            if (fatal != null) { fatal = null; restartTo = pos; }
            updSnap();
            if (available(pos) <= 0 && !near(pos)) requestRestart(pos);
            ensureThread();
            long deadline = SystemClock.elapsedRealtime() + OPEN_WAIT_MS;
            // نستنوا لين نعرفوا طول الملف (أول رد من السيرفر) باش المشغل يعرف الحجم
            while (total == C.LENGTH_UNSET && fatal == null && !closed) {
                long left = deadline - SystemClock.elapsedRealtime();
                if (left <= 0) break;
                waitLock(Math.min(left, 250));
            }
            if (fatal != null) throw fatal;
            if (closed) throw new IOException("closed");
            return total;
        }
    }

    private int read(long pos, byte[] buf, int off, int len) throws IOException {
        synchronized (lock) {
            while (true) {
                if (closed) throw new IOException("closed");
                if (wantPos != pos) { wantPos = pos; updSnap(); }
                if (total != C.LENGTH_UNSET && pos >= total) return C.RESULT_END_OF_INPUT;
                if (hold && fatal == null) { waitLock(250); continue; } // التجميع لسه ما كملش (setHold)
                int avail = available(pos);
                if (avail > 0) {
                    lock.notifyAll(); // القارئ يمكن موقّف لأنه سبق: مكان المشاهدة تحرك
                    return readChunk(pos, buf, off, Math.min(len, avail));
                }
                if (fatal != null) throw fatal;
                if (!near(pos)) requestRestart(pos);
                waitLock(250);
            }
        }
    }

    private void waitLock(long ms) throws InterruptedIOException {
        try {
            lock.wait(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new InterruptedIOException("interrupted");
        }
    }

    /** القارئ ماشي لهذا المكان وبيوصله قريب (ما يحتاجش اتصال جديد). */
    private boolean near(long pos) {
        if (readerPos < 0 || restartTo >= 0) return restartTo >= 0 && restartTo <= pos && pos <= restartTo + JUMP_TOL;
        return pos >= readerFrom && pos <= readerPos + JUMP_TOL;
    }

    private void requestRestart(long pos) {
        if (restartTo == pos) return;
        restartTo = pos;
        Log.d(TAG, "restart at " + pos);
        closeUpQuietly(); // يفك القارئ لو كان واقف يستنى السيرفر
        lock.notifyAll();
    }

    // =====================================================================
    // الملفات
    // =====================================================================

    private int available(long pos) {
        Chunk c = chunks.get(pos / CHUNK);
        if (c == null) return 0;
        int o = (int) (pos % CHUNK);
        return o >= c.from && o < c.to ? c.to - o : 0;
    }

    /** آخر بايت متواصل من pos (pos نفسه لو مش موجود). */
    private long contiguousEnd(long pos) {
        long p = pos;
        while (true) {
            Chunk c = chunks.get(p / CHUNK);
            if (c == null) return p;
            int o = (int) (p % CHUNK);
            if (o < c.from || o >= c.to) return p;
            p = c.idx * CHUNK + c.to;
            if (c.to < CHUNK) return p;
        }
    }

    private int readChunk(long pos, byte[] buf, int off, int n) throws IOException {
        Chunk c = chunks.get(pos / CHUNK);
        if (c == null || c.raf == null) throw new IOException("chunk gone");
        c.raf.seek(pos % CHUNK);
        c.raf.readFully(buf, off, n);
        return n;
    }

    private void write(long pos, byte[] buf, int n) throws IOException {
        int done = 0;
        while (done < n) {
            long p = pos + done;
            long idx = p / CHUNK;
            int o = (int) (p % CHUNK);
            int k = Math.min(n - done, CHUNK - o);
            Chunk c = chunks.get(idx);
            if (c == null) {
                evictFor(k);
                c = new Chunk(idx, new File(dir, "ra_" + idx + ".bin"));
                c.raf = new RandomAccessFile(c.file, "rw");
                c.from = c.to = o;
                chunks.put(idx, c);
            } else if (o != c.to) {
                // كتابة مش متواصلة مع اللي في الملف (قفزة): نبداو الملف هذا من جديد
                stored -= c.to - c.from;
                c.from = c.to = o;
            }
            c.raf.seek(o);
            c.raf.write(buf, done, k);
            c.to += k;
            stored += k;
            done += k;
        }
    }

    /** المساحة: نمسحوا الأبعد ورا مكان المشاهدة أولاً، وبعدين الأبعد قدّامه. */
    private void evictFor(int need) {
        if (stored + CHUNK <= diskCap) return;
        long playIdx = wantPos / CHUNK;
        ArrayList<Chunk> order = new ArrayList<>(chunks.values());
        order.sort((a, b) -> {
            long da = a.idx < playIdx ? (playIdx - a.idx) * 4 : (a.idx - playIdx);
            long db = b.idx < playIdx ? (playIdx - b.idx) * 4 : (b.idx - playIdx);
            return Long.compare(db, da);
        });
        for (Chunk c : order) {
            if (stored + CHUNK <= diskCap) break;
            long start = c.idx * CHUNK;
            if (start + CHUNK > wantPos - BACK_KEEP && start <= wantPos + CHUNK) continue; // اللي حوالين المشاهدة يبقى
            removeChunk(c);
        }
    }

    private void removeChunk(Chunk c) {
        chunks.remove(c.idx);
        stored -= c.to - c.from;
        try { if (c.raf != null) c.raf.close(); } catch (IOException ignored) { }
        //noinspection ResultOfMethodCallIgnored
        c.file.delete();
    }

    private void dropAll() {
        for (Iterator<Map.Entry<Long, Chunk>> it = chunks.entrySet().iterator(); it.hasNext(); ) {
            Chunk c = it.next().getValue();
            try { if (c.raf != null) c.raf.close(); } catch (IOException ignored) { }
            //noinspection ResultOfMethodCallIgnored
            c.file.delete();
            it.remove();
        }
        stored = 0;
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (f.getName().startsWith("ra_")) //noinspection ResultOfMethodCallIgnored
            f.delete();
    }

    private void computeCaps() {
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        long free = dir.getUsableSpace();
        // نص المساحة الفاضية بس، وبحد أقصى 1.5 جيجا (البوكسات مساحتها صغيرة)
        diskCap = Math.max(256L << 20, Math.min(1536L << 20, (long) (free * 0.45)));
        if (free < (400L << 20)) diskCap = Math.max(96L << 20, free / 3);
        aheadCap = Math.max(32L << 20, diskCap - BACK_KEEP - 2L * CHUNK);
        Log.d(TAG, "caps disk=" + (diskCap >> 20) + "MB ahead=" + (aheadCap >> 20) + "MB free=" + (free >> 20) + "MB");
    }

    // =====================================================================
    // القارئ: اتصال واحد بالسيرفر
    // =====================================================================

    private void ensureThread() {
        if (thread != null) return;
        thread = new Thread(this::run, "mz-readahead");
        thread.setPriority(Thread.NORM_PRIORITY);
        thread.start();
    }

    private void closeUpQuietly() {
        DataSource d = up;
        up = null;
        if (d != null) try { d.close(); } catch (Throwable ignored) { }
    }

    private void run() {
        byte[] buf = new byte[64 * 1024];
        int busyTry = 0;
        long pausedSince = 0;
        DataSource src = null;
        long srcPos = -1;
        String srcUrl = null;
        while (true) {
            long start;
            String u;
            synchronized (lock) {
                if (closed) break;
                if (suspended) {
                    src = null;
                    try { lock.wait(500); } catch (InterruptedException e) { break; }
                    continue;
                }
                if (restartTo >= 0) {
                    if (src != null && src == up) closeUpQuietly();
                    src = null;
                    readerFrom = readerPos = restartTo;
                    restartTo = -1;
                    fatal = null;
                    busyTry = 0;
                }
                if (url == null) { try { lock.wait(300); } catch (InterruptedException e) { break; } continue; }
                if (readerPos < 0) { readerFrom = readerPos = wantPos; }
                // المشغل رجع لمكان قبل القارئ وبينهم فراغ قريب: نكمّلوا الفراغ أولاً (وإلا يقطّع لما يوصله)
                long ce = contiguousEnd(wantPos);
                double br = byteRate;
                long soon = Math.max(16L << 20, (long) (br > 0 ? br * 90 : 0));
                if (ce < readerFrom && ce - wantPos < soon && (total == C.LENGTH_UNSET || ce < total)) {
                    if (src != null) { closeUpQuietly(); src = null; }
                    readerFrom = readerPos = ce;
                    Log.d(TAG, "fill gap at " + ce);
                }
                // اللي عندنا أصلاً ما نعاودوش ننزلوه
                long have = contiguousEnd(readerPos);
                if (have > readerPos) {
                    if (src != null) { closeUpQuietly(); src = null; }
                    readerPos = have;
                    if (readerFrom > readerPos) readerFrom = readerPos;
                }
                if (total != C.LENGTH_UNSET && readerPos >= total) {
                    // وصلنا لآخر الملف: لو فيه فراغ بين المشاهدة والآخر نكملوه، وإلا نرتاحوا
                    if (src != null) { closeUpQuietly(); src = null; }
                    long gap = contiguousEnd(wantPos);
                    if (gap < total) { readerFrom = readerPos = gap; }
                    else { try { lock.wait(500); } catch (InterruptedException e) { break; } continue; }
                }
                long ahead = readerPos - wantPos;
                if (fatal != null || ahead > aheadCap) {
                    // سبقنا بزاف (أو فشل نهائي ينتظر طلب جديد): نوقفوا، ولو طال السكوت نسكّروا الاتصال
                    if (!paused) { paused = true; pausedSince = SystemClock.elapsedRealtime(); }
                    if (src != null && SystemClock.elapsedRealtime() - pausedSince > IDLE_CLOSE_MS) {
                        closeUpQuietly();
                        src = null;
                        Log.d(TAG, "idle close at " + readerPos);
                    }
                    try { lock.wait(300); } catch (InterruptedException e) { break; }
                    continue;
                }
                // نرجعوا نسحبوا بس لما ينقص الاحتياطي شوية (ما نفتحوش ونسكّروا كل ثانية)
                if (paused && ahead > aheadCap - (CHUNK * 4L)) {
                    try { lock.wait(300); } catch (InterruptedException e) { break; }
                    continue;
                }
                paused = false;
                long nb = openNotBefore - SystemClock.elapsedRealtime();
                if (src == null && nb > 0) {
                    try { lock.wait(Math.min(nb, 300)); } catch (InterruptedException e) { break; }
                    continue;
                }
                start = readerPos;
                u = url;
            }
            try {
                if (src == null || srcPos != start || !u.equals(srcUrl)) {
                    if (src != null) try { src.close(); } catch (Throwable ignored) { }
                    DataSource d = upstreamFactory.createDataSource();
                    synchronized (lock) {
                        if (closed) break;
                        up = d;
                    }
                    long t0 = SystemClock.elapsedRealtime();
                    long len = d.open(new DataSpec.Builder().setUri(Uri.parse(u)).setPosition(start).build());
                    synchronized (lock) {
                        if (up != d) { try { d.close(); } catch (Throwable ignored) { } continue; } // انلغى أثناء الفتح
                        if (len != C.LENGTH_UNSET && u.equals(url)) total = start + len;
                        updSnap();
                        lock.notifyAll();
                    }
                    Log.d(TAG, "open at " + start + " len=" + len + " in " + (SystemClock.elapsedRealtime() - t0) + "ms");
                    src = d;
                    srcPos = start;
                    srcUrl = u;
                }
                long t0 = SystemClock.elapsedRealtime();
                int n = src.read(buf, 0, buf.length);
                long dt = SystemClock.elapsedRealtime() - t0;
                if (n == C.RESULT_END_OF_INPUT) {
                    boolean early;
                    synchronized (lock) {
                        early = src == up && u.equals(url) && total != C.LENGTH_UNSET && srcPos < total;
                        if (u.equals(url) && total == C.LENGTH_UNSET) total = srcPos;
                        if (src == up) closeUpQuietly();
                        updSnap();
                        lock.notifyAll();
                    }
                    src = null;
                    // السيرفر أنهى الرد قبل آخر الملف: يُعامل كانقطاع (مهلة ثم إعادة فتح)، وكان يُعاد الفتح
                    // فوراً بلا توقف فتمتلئ اللوحة بالطلبات
                    if (early) throw new java.io.EOFException("early end at " + srcPos);
                    continue;
                }
                synchronized (lock) {
                    if (src != up || !u.equals(url)) { src = null; continue; } // انلغى (قفزة أو فيلم ثاني)
                    if (readerPos == srcPos) {
                        write(srcPos, buf, n);
                        readerPos += n;
                    }
                    if (n > 0) busyTry = 0; // عدّاد المحاولات يرجع لأوله بعد وصول بيانات فعلاً، لا بمجرد فتح الاتصال
                    srcPos += n;
                    updSnap();
                    lock.notifyAll();
                }
                measure(n, dt);
            } catch (Throwable t) {
                boolean restart;
                synchronized (lock) {
                    if (closed) break;
                    restart = restartTo >= 0 || suspended; // انلغى عمداً (قفزة أو خلفية): مش خطأ
                    closeUpQuietly(); // ما يفتح اتصالاً إلا هذا الخيط، ومن ألغاه من الخارج صفّره قبلنا
                }
                src = null;
                if (restart) continue;
                int code = httpCode(t);
                Log.w(TAG, "read error code=" + code + " " + t);
                boolean missing = code == 404 || code == 410 || code == 416;
                if (!missing && busyTry < BUSY_DELAYS_MS.length) {
                    long wait = BUSY_DELAYS_MS[busyTry++];
                    synchronized (lock) {
                        long until = SystemClock.elapsedRealtime() + wait;
                        while (!closed && restartTo < 0) {
                            long left = until - SystemClock.elapsedRealtime();
                            if (left <= 0) break;
                            try { lock.wait(left); } catch (InterruptedException e) { break; }
                        }
                    }
                    continue;
                }
                synchronized (lock) {
                    fatal = t instanceof IOException ? (IOException) t : new IOException(t);
                    updSnap();
                    lock.notifyAll();
                }
            }
        }
        synchronized (lock) { closeUpQuietly(); }
    }

    /** السرعة من وقت القراءة الفعلي بس (مش وقت التوقيف لما نسبقوا). */
    private void measure(int n, long dt) {
        accBytes += n;
        accMs += Math.max(1, dt);
        if (accMs < 1000) return;
        winBytes[winHead] = accBytes;
        winMs[winHead] = accMs;
        winHead = (winHead + 1) % winBytes.length;
        if (winN < winBytes.length) winN++;
        accBytes = 0;
        accMs = 0;
        long b = 0, ms = 0;
        for (int i = 0; i < winN; i++) { b += winBytes[i]; ms += winMs[i]; }
        if (ms >= 2000) netBps = b * 1000f / ms;
    }

    private static int httpCode(Throwable t) {
        for (int i = 0; t != null && i < 8; i++, t = t.getCause()) {
            if (t instanceof HttpDataSource.InvalidResponseCodeException) {
                return ((HttpDataSource.InvalidResponseCodeException) t).responseCode;
            }
        }
        return 0;
    }

    // =====================================================================
    // مصدر البيانات اللي يشوفه المشغل
    // =====================================================================

    private final class Source implements DataSource {
        @Nullable private DataSource direct;
        @Nullable private Uri uri;
        private long pos, remaining;
        private final ArrayList<TransferListener> listeners = new ArrayList<>();

        @Override
        public void addTransferListener(TransferListener l) { listeners.add(l); }

        @Override
        public long open(DataSpec spec) throws IOException {
            uri = spec.uri;
            String s = spec.uri.getScheme();
            boolean http = "http".equalsIgnoreCase(s) || "https".equalsIgnoreCase(s);
            if (!enabled || !http) {
                direct = upstreamFactory.createDataSource();
                for (TransferListener l : listeners) direct.addTransferListener(l);
                return direct.open(spec);
            }
            pos = spec.position;
            long t = attach(spec.uri.toString(), pos);
            if (spec.length != C.LENGTH_UNSET) remaining = spec.length;
            else remaining = t == C.LENGTH_UNSET ? C.LENGTH_UNSET : Math.max(0, t - pos);
            return remaining;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (direct != null) return direct.read(buffer, offset, length);
            if (length == 0) return 0;
            if (remaining == 0) return C.RESULT_END_OF_INPUT;
            int want = remaining == C.LENGTH_UNSET ? length : (int) Math.min(length, remaining);
            int n = ReadAhead.this.read(pos, buffer, offset, want);
            if (n == C.RESULT_END_OF_INPUT) return n;
            pos += n;
            if (remaining != C.LENGTH_UNSET) remaining -= n;
            return n;
        }

        @Nullable
        @Override
        public Uri getUri() { return direct != null ? direct.getUri() : uri; }

        @Override
        public void close() throws IOException {
            if (direct != null) {
                DataSource d = direct;
                direct = null;
                d.close();
            }
        }
    }
}
