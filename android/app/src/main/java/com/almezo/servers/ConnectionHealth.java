package com.almezo.servers;

import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.TransferListener;

import java.util.ArrayDeque;
import java.util.Iterator;

/**
 * مؤشر صحة الاتصال داخل المشغل.
 *
 * السرعة تُقاس من بايتات الفيديو نفسه أثناء التحميل الفعلي فقط (بلا أي اتصال إضافي باللوحة
 * ذات الاتصال الواحد). وحين يمتلئ المخزن يتوقف التحميل، فلا نحسب ذلك الوقت كي لا تظهر السرعة صفراً.
 *
 * في البث المباشر السيرفر يبعت قد ما تحتاج القناة في الثانية بس، فالسرعة المقاسة هنا = سرعة وصول
 * القناة، مش أقصى سرعة النت (قياس السرعة في الرئيسية يقيس هذاك). لهذا نقيس كمان "نسبة الوصول":
 * كم ثانية فيديو توصل في كل ثانية. أقل من 1 = النت (أو الطريق للسيرفر) ما يلحقش القناة.
 *
 * الحكم لحظي ومبني على التقطيع الحقيقي أولاً: التحميل بعد ما كان يشتغل، أو صورة واقفة والمشغل
 * يقول إنه يشتغل (لوحات تبعت بيانات ناقصة للعميل البطيء)، وبعدين على الاحتياطي ونسبة الوصول.
 */
final class ConnectionHealth implements TransferListener {

    static final int GOOD = 0, FAIR = 1, POOR = 2;

    private static final String TAG = "MZNET";
    /** نافذة نسبة الوصول وسرعة القناة. */
    private static final int ARRIVAL_WINDOW = 6;
    /** تاريخ التقطيع الطويل: يخص النت مش القناة، فيبقى حتى بعد تغيير القناة. */
    private static final long HISTORY_MS = 15 * 60_000L;

    // ---- قياس البايتات (يُستدعى من خيط التحميل) ----
    private long bytes;
    private int active;
    private long activeSince;
    private long activeMs;

    // ---- نوافذ القياس (الخيط الرئيسي) ----
    private final ArrayDeque<long[]> samples = new ArrayDeque<>(); // {bytes, activeMs}
    private float lastMbps = -1f;
    /** {bytes, arrivedMediaMs, wallMs, valid(1/0)} لكل ثانية. */
    private final ArrayDeque<long[]> arrivals = new ArrayDeque<>();
    private long prevBuffered = -1;
    private long prevTickAt;
    private long lastTickBytes;

    // ---- التقطيع ----
    /** حلقات التقطيع {بداية، نهاية أو 0 لو مازال} — آخر 15 دقيقة. */
    private final ArrayDeque<long[]> episodes = new ArrayDeque<>();
    private boolean wasReady;
    private long lastSeekAt;
    private long bufferingSince;
    private long lastStallEnd;
    /** صورة واقفة والمشغل في وضع التشغيل. */
    private long lastRendered = -1;
    private long frozenSince;
    private boolean freezeOpen;

    @Override
    public synchronized void onTransferStart(DataSource source, DataSpec dataSpec, boolean isNetwork) {
        if (!isNetwork) return;
        if (active++ == 0) activeSince = SystemClock.elapsedRealtime();
    }

    @Override
    public synchronized void onBytesTransferred(DataSource source, DataSpec dataSpec, boolean isNetwork, int n) {
        if (isNetwork) bytes += n;
    }

    @Override
    public synchronized void onTransferEnd(DataSource source, DataSpec dataSpec, boolean isNetwork) {
        if (!isNetwork || active == 0) return;
        if (--active == 0) activeMs += SystemClock.elapsedRealtime() - activeSince;
    }

    @Override
    public void onTransferInitializing(DataSource source, DataSpec dataSpec, boolean isNetwork) { }

    /** يُستدعى كل ثانية: يأخذ ما تجمّع منذ آخر مرة ويحدّث متوسط آخر 5 ثوانٍ. */
    void tick() {
        long b, ms;
        synchronized (this) {
            long now = SystemClock.elapsedRealtime();
            if (active > 0) { activeMs += now - activeSince; activeSince = now; }
            b = bytes; ms = activeMs;
            bytes = 0; activeMs = 0;
        }
        lastTickBytes = b;
        samples.addLast(new long[]{b, ms});
        while (samples.size() > 5) samples.removeFirst();
        long sb = 0, sms = 0;
        for (long[] s : samples) { sb += s[0]; sms += s[1]; }
        // أقل من ربع ثانية تحميل = المخزن ممتلئ والتحميل متوقف؛ نُبقي آخر قياس صحيح
        if (sms >= 250) lastMbps = sb * 8f / sms / 1000f;
    }

    /** سرعة التحميل وقت ما يكون شغال (ميجابت)، أو -1 قبل أول قياس. في الأفلام = سرعة الوصول من السيرفر. */
    float mbps() { return lastMbps; }

    /**
     * بعد tick() مباشرة: كم ثانية فيديو وصلت في الثانية هذي (نمو الاحتياطي + اللي انعرض منه).
     * loading=false (المخزن مليان والتحميل واقف) يخلي العيّنة غير صالحة للحكم على النت.
     */
    void sample(long totalBufferedMs, boolean playing, float speed, boolean loading) {
        long now = SystemClock.elapsedRealtime();
        if (prevBuffered >= 0 && prevTickAt > 0 && now - lastSeekAt > 2000) {
            long wall = now - prevTickAt;
            long played = playing ? (long) (wall * speed) : 0;
            long arrived = Math.max(0, totalBufferedMs - prevBuffered + played);
            arrivals.addLast(new long[]{lastTickBytes, arrived, wall, loading ? 1 : 0});
            while (arrivals.size() > ARRIVAL_WINDOW) arrivals.removeFirst();
        } else {
            arrivals.clear();
        }
        prevBuffered = totalBufferedMs;
        prevTickAt = now;
    }

    /** نسبة الوصول على آخر 6 ثوانٍ (1.0 = النت يلحق القناة بالضبط)، أو -1 لو القياس غير صالح. */
    float arrivalRatio() {
        if (arrivals.size() < 4) return -1f;
        long a = 0, w = 0;
        for (long[] s : arrivals) { if (s[3] == 0) return -1f; a += s[1]; w += s[2]; }
        return w > 0 ? (float) a / w : -1f;
    }

    /** سرعة وصول البايتات على نفس النافذة (ميجابت)، أو -1. */
    float arrivalMbps() {
        if (arrivals.size() < 4) return -1f;
        long b = 0, w = 0;
        for (long[] s : arrivals) { b += s[0]; w += s[2]; }
        return w > 0 ? b * 8f / w / 1000f : -1f;
    }

    /** قداش تحتاج القناة (ميجابت) = البايتات ÷ ثواني الفيديو اللي وصلت، أو -1. */
    float neededMbps() {
        if (arrivals.size() < 4) return -1f;
        long b = 0, a = 0;
        for (long[] s : arrivals) { b += s[0]; a += s[1]; }
        return a >= 2000 ? b * 8f / a / 1000f : -1f;
    }

    /**
     * فحص الصورة الواقفة: العدّاد ما زادش والمشغل يقول إنه يشتغل. أكثر من ثانية ونص = تقطيع،
     * حتى لو المشغل ما دخلش حالة التحميل (بيانات ناقصة من اللوحة، أو مفكك تعبان).
     */
    void onFrames(long renderedFrames, boolean playingReady) {
        long now = SystemClock.elapsedRealtime();
        if (!playingReady || renderedFrames < 0 || now - lastSeekAt < 3000) {
            lastRendered = renderedFrames;
            frozenSince = 0;
            if (freezeOpen) {
                freezeOpen = false;
                // لو دخل في تحميل، نفس الحلقة تكمل وتتسكّر لما يرجع يشتغل (onState)
                if (bufferingSince == 0) closeEpisode(now, "freeze end (not playing)");
            }
            return;
        }
        if (renderedFrames != lastRendered) {
            lastRendered = renderedFrames;
            frozenSince = 0;
            if (freezeOpen) { freezeOpen = false; closeEpisode(now, "freeze end"); }
            return;
        }
        if (frozenSince == 0) frozenSince = now;
        if (!freezeOpen && now - frozenSince >= 1500) {
            freezeOpen = true;
            openEpisode(frozenSince, "freeze start");
        }
    }

    /** تقديم أو تغيير حلقة: التحميل الذي يليه ليس تقطيعاً. */
    void onSeek() {
        lastSeekAt = SystemClock.elapsedRealtime();
        arrivals.clear();
        prevBuffered = -1;
    }

    /** فيديو جديد: القياسات السابقة لا تخص هذا الرابط. تاريخ التقطيع يبقى (يخص النت). */
    void reset() {
        synchronized (this) { bytes = 0; activeMs = 0; if (active > 0) activeSince = SystemClock.elapsedRealtime(); }
        samples.clear();
        arrivals.clear();
        prevBuffered = -1;
        lastMbps = -1f;
        wasReady = false;
        bufferingSince = 0;
        lastRendered = -1;
        frozenSince = 0;
        if (freezeOpen || openEpisodeStart() > 0) closeEpisode(SystemClock.elapsedRealtime(), "reset");
        freezeOpen = false;
    }

    /** من onPlaybackStateChanged. */
    void onState(boolean ready, boolean buffering, boolean idle, boolean playWhenReady) {
        long now = SystemClock.elapsedRealtime();
        if (idle) {
            wasReady = false; bufferingSince = 0;
            if (openEpisodeStart() > 0) closeEpisode(now, "stall end (idle)");
            return;
        }
        if (buffering) {
            if (bufferingSince == 0) bufferingSince = now;
            // توقف بعد أن كان الفيديو يعمل، وليس بسبب تقديم من المستخدم = تقطيع حقيقي
            if (wasReady && playWhenReady && now - lastSeekAt > 2000 && openEpisodeStart() == 0) {
                openEpisode(now, "stall start");
            }
            wasReady = false;
        } else {
            bufferingSince = 0;
            if (ready) {
                wasReady = true;
                if (openEpisodeStart() > 0 && !freezeOpen) closeEpisode(now, "stall end");
            }
        }
    }

    private void openEpisode(long at, String why) {
        episodes.addLast(new long[]{at, 0});
        Log.d(TAG, why);
    }

    private void closeEpisode(long at, String why) {
        long[] last = episodes.peekLast();
        if (last != null && last[1] == 0) {
            last[1] = Math.max(at, last[0] + 1);
            lastStallEnd = at;
            com.almezo.servers.nat.StreamStats.stall(last[1] - last[0]);
            Log.d(TAG, why + " ms=" + (last[1] - last[0]));
        }
    }

    private long openEpisodeStart() {
        long[] last = episodes.peekLast();
        return last != null && last[1] == 0 ? last[0] : 0;
    }

    private void prune(long now) {
        while (!episodes.isEmpty() && episodes.peekFirst()[1] != 0 && now - episodes.peekFirst()[1] > HISTORY_MS) {
            episodes.removeFirst();
        }
    }

    /** الصورة واقفة الآن بسبب تقطيع (مش أول تحميل بعد الفتح). */
    boolean stallingNow() {
        return openEpisodeStart() > 0;
    }

    /** الحالة الحالية: لحظية، تتغير خلال ثواني من تغيّر النت. */
    int verdict(long bufferedAheadMs, boolean playWhenReady, int videoBitrate, boolean live) {
        long now = SystemClock.elapsedRealtime();
        prune(now);
        if (stallingNow()) return POOR;
        // أول تحميل بعد الفتح/التقديم: مش تقطيع، بس مازال ما وصلش
        boolean loadingNow = playWhenReady && bufferingSince > 0 && now - bufferingSince > 700 && now - lastSeekAt > 2000;
        if (lastStallEnd > 0 && now - lastStallEnd < 5000) return POOR;
        if (stallsWithin(60_000) >= 3) return POOR;
        if (loadingNow) return FAIR;
        if (lastStallEnd > 0 && now - lastStallEnd < 30_000) return FAIR;
        if (playWhenReady && wasReady && bufferedAheadMs >= 0 && bufferedAheadMs < 2000) return FAIR;
        float r = arrivalRatio();
        if (live && r >= 0 && r < 0.9f && bufferedAheadMs < 8000) return FAIR;
        if (!live && videoBitrate > 0 && lastMbps > 0 && lastMbps * 1_000_000f < videoBitrate * 1.2f) return FAIR;
        return GOOD;
    }

    /**
     * عدد مرات التقطيع الحقيقي في آخر windowMs. لا يحسب تحميل الفتح الأول ولا ما بعد
     * التقديم/الترجيع اليدوي، فهذول مستثنين من التسجيل أصلاً.
     */
    int stallsWithin(long windowMs) {
        long now = SystemClock.elapsedRealtime();
        int n = 0;
        for (long[] e : episodes) if (now - e[0] <= windowMs) n++;
        return n;
    }

    /** مجموع وقت الصورة الواقفة في آخر windowMs (يشمل التقطيع الجاري). */
    long stalledMsWithin(long windowMs) {
        long now = SystemClock.elapsedRealtime();
        long from = now - windowMs, sum = 0;
        for (Iterator<long[]> it = episodes.iterator(); it.hasNext(); ) {
            long[] e = it.next();
            long end = e[1] == 0 ? now : e[1];
            if (end <= from) continue;
            sum += end - Math.max(e[0], from);
        }
        return sum;
    }

    static String label(int v) {
        switch (v) {
            case POOR: return "ضعيف · تقطيع";
            case FAIR: return "متذبذب";
            default: return "ممتاز";
        }
    }

    static int color(int v) {
        switch (v) {
            case POOR: return 0xFFEF4444;
            case FAIR: return 0xFFEAB308;
            default: return 0xFF22C55E;
        }
    }

    @Nullable
    static String mbpsText(float m) {
        if (m < 0) return null;
        return String.format(java.util.Locale.US, m >= 10 ? "%.0f Mbps" : "%.1f Mbps", m);
    }

    static String num(float m) {
        return String.format(java.util.Locale.US, m >= 10 ? "%.0f" : "%.1f", m);
    }
}
