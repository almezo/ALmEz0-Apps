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

    /**
     * درجات المؤشر (طلب المالك 21/12/2026: القياس يبدا مع الحلقة/الفيلم/القناة نفسها، والوصف صحيح):
     * قبل أول صورة «جاري الفتح»، وأول 4 ثواني بعدها «جاري القياس»، وبعدين خمس درجات.
     */
    static final int OPENING = -2, MEASURING = -1, GOOD = 0, OK = 1, SHAKY = 2, POOR = 3, STALL = 4;
    /** ثواني القياس بعد أول صورة قبل ما نحكموا ونوروا رقم. */
    private static final long MEASURE_MS = 4000;
    /** الحالة تتحسن على الشاشة بس لو الدرجة الأحسن ثبتت المدة هذي (ما ترمشش)، وتسوء فوراً. */
    private static final long RAISE_AFTER_MS = 8000;

    private static final String TAG = "MZNET";
    /** نافذة نسبة الوصول وسرعة القناة. */
    private static final int ARRIVAL_WINDOW = 6;
    /** تاريخ التقطيع الطويل: يخص النت مش القناة، فيبقى حتى بعد تغيير القناة. */
    private static final long HISTORY_MS = 15 * 60_000L;

    // ---- قياس البايتات (يُستدعى من خيط التحميل) ----
    private long bytes;

    // ---- نوافذ القياس (الخيط الرئيسي) ----
    /**
     * {bytes, ms} لكل ثانية كان المشغل فيها يحمّل من أولها لآخرها. الاتصال يقعد مفتوح والمخزن مليان
     * (التحميل واقف)، فحساب «وقت الاتصال المفتوح» كان يطلّع السرعة أقل من الحقيقة: نحسبوا بس الثواني
     * اللي التحميل فيها شغال، وهذي البايتات فيها = سرعة الوصول من السيرفر فعلاً.
     */
    private final ArrayDeque<long[]> samples = new ArrayDeque<>();
    private static final int SPEED_WINDOW = 10;
    private float lastMbps = -1f;
    /** وقت التحميل الفعلي من انتقالات onIsLoadingChanged (مش فحص أول الثانية وآخرها بس). */
    private boolean loadingNow;
    private long loadingSince, loadingAccum;
    private long prevTickWall;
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

    // ---- جلسة المحتوى الحالي: الحكم على الشاشة يخص الحلقة/القناة هذي بس ----
    private String contentId;
    /** وقت اختيار المحتوى: التقطيع قبله (في قناة ثانية) ما يدخلش في حكمها. */
    private long sessionFrom;
    /** أول صورة فعلية (0 = لسه يفتح). إعادة الاتصال لنفس المحتوى ما تصفّرهاش. */
    private long startedAt;
    private int shown = OPENING, better = OPENING;
    private long betterSince;

    @Override
    public void onTransferStart(DataSource source, DataSpec dataSpec, boolean isNetwork) { }

    @Override
    public synchronized void onBytesTransferred(DataSource source, DataSpec dataSpec, boolean isNetwork, int n) {
        if (isNetwork) bytes += n;
    }

    @Override
    public void onTransferEnd(DataSource source, DataSpec dataSpec, boolean isNetwork) { }

    @Override
    public void onTransferInitializing(DataSource source, DataSpec dataSpec, boolean isNetwork) { }

    /** وصل شيء من السيرفر خلال الثانية الأخيرة. */
    boolean gotBytes() { return lastTickBytes > 0; }

    /** من onIsLoadingChanged: نجمعوا وقت التحميل الفعلي بالملّي ثانية. */
    void onLoading(boolean loading) {
        long now = SystemClock.elapsedRealtime();
        if (loadingNow && !loading) loadingAccum += now - loadingSince;
        if (!loadingNow && loading) loadingSince = now;
        loadingNow = loading;
    }

    /**
     * يُستدعى كل ثانية: البايتات منذ آخر مرة ÷ الوقت اللي المشغل كان يحمّل فيه فعلاً في الثانية هذي
     * (البايتات ما توصلش إلا وقت التحميل). بعد أول صورة بس (بيانات الفتح ما تدخلش).
     * السرعة = آخر 10 عيّنات، ومن ثانيتين تحميل فما فوق.
     */
    void tick(boolean loadingCheck) {
        // احتياط: لو فاتنا حدث (مشغل جديد بعد إعادة الاتصال) الحالة الحقيقية تصلّحها
        if (loadingCheck != loadingNow) onLoading(loadingCheck);
        long b;
        synchronized (this) { b = bytes; bytes = 0; }
        long now = SystemClock.elapsedRealtime();
        lastTickBytes = b;
        long wall = prevTickWall > 0 ? now - prevTickWall : 0;
        long busy = loadingAccum + (loadingNow ? now - loadingSince : 0);
        loadingAccum = 0;
        if (loadingNow) loadingSince = now;
        if (startedAt > 0 && wall > 0 && wall < 3000 && busy >= 100 && b > 0) {
            samples.addLast(new long[]{b, Math.min(busy, wall)});
            while (samples.size() > SPEED_WINDOW) samples.removeFirst();
            long sb = 0, sms = 0;
            for (long[] s : samples) { sb += s[0]; sms += s[1]; }
            if (sms >= 2000) lastMbps = sb * 8f / sms / 1000f;
        }
        prevTickWall = now;
    }

    /** سرعة التحميل وقت ما يكون شغال (ميجابت)، أو -1 قبل أول قياس. في الأفلام = سرعة الوصول من السيرفر. */
    float mbps() { return externalMbps > 0 ? externalMbps : lastMbps; }

    /**
     * الأفلام مع التنزيل المسبق: مخزن المشغل يقرا من الجهاز، فالسرعة الحقيقية تجي من المحرك نفسه.
     * -1 = نرجعوا لقياسنا العادي.
     */
    void external(float mbps) { externalMbps = mbps; }

    private float externalMbps = -1f;

    /**
     * السرعة تطلع وتهبط بزاف (الفرق بين ثانية وثانية كبير مقارنة بالمتوسط): «متذبذب» حتى لو المتوسط
     * يكفي. من عيّنات التحميل الفعلي في الأفلام (المباشر يوصل دفعات فالحساب هذا ما ينفعش له).
     */
    private boolean unsteady() {
        if (externalMbps > 0 || samples.size() < 6) return false;
        double sum = 0, sq = 0;
        int n = 0;
        for (long[] x : samples) {
            if (x[1] <= 0) continue;
            double m = x[0] * 8.0 / x[1] / 1000.0;
            sum += m; sq += m * m; n++;
        }
        if (n < 6) return false;
        double mean = sum / n;
        double sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
        return mean > 0 && sd / mean > 0.55;
    }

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
    /**
     * المباشر: التحميل وقف في النافذة (المشغل لحق آخر البث وينتظر القطعة الجاية) = النت أسرع من القناة.
     * هذا دليل إيجابي، ونسبة الوصول وقتها -1 لأن العيّنات فيها وقت بلا تحميل.
     */
    private boolean idleInWindow() {
        if (arrivals.size() < 4) return false;
        for (long[] s : arrivals) if (s[3] == 0) return true;
        return false;
    }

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

    /**
     * المحتوى المعروض (رابط الحلقة/القناة الأصلي). محتوى جديد = جلسة جديدة: «جاري الفتح» لين أول صورة،
     * والتقطيع اللي صار قبل ما يدخلش في حكمه. نفس المحتوى (إعادة اتصال) يكمل نفس الجلسة.
     */
    void content(String id) {
        if (id == null || id.equals(contentId)) return;
        contentId = id;
        sessionFrom = SystemClock.elapsedRealtime();
        startedAt = 0;
        shown = better = OPENING;
        betterSince = 0;
    }

    /** أول صورة طلعت (أو صوت يشتغل لمحتوى بلا صورة): من هنا يبدا القياس، وقياسات الفتح تنمسح. */
    void started() {
        if (startedAt != 0) return;
        startedAt = SystemClock.elapsedRealtime();
        samples.clear();
        arrivals.clear();
        lastMbps = -1f;
        prevBuffered = -1;
        loadingAccum = 0;
        if (loadingNow) loadingSince = SystemClock.elapsedRealtime();
    }

    /** القياس شغال من 4 ثواني على الأقل بعد أول صورة: الرقم يبان. */
    boolean measured() {
        return startedAt > 0 && SystemClock.elapsedRealtime() - startedAt >= MEASURE_MS;
    }

    /** فيديو جديد: القياسات السابقة لا تخص هذا الرابط. تاريخ التقطيع يبقى (يخص النت). */
    void reset() {
        synchronized (this) { bytes = 0; }
        loadingAccum = 0;
        if (loadingNow) loadingSince = SystemClock.elapsedRealtime();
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

    /**
     * الدرجة على الشاشة: تسوء فوراً وتتحسن بس لما الأحسن يثبت 8 ثواني (ما ترمشش بين كلمتين).
     * videoBitrate = معدل الصيغة لو معروف (0 لو لا)، وإلا نحسبوه من البايتات وثواني الفيديو اللي وصلت.
     */
    int verdict(long bufferedAheadMs, boolean playWhenReady, int videoBitrate, boolean live, float speed) {
        int now = rawVerdict(bufferedAheadMs, playWhenReady, videoBitrate, live, speed);
        long t = SystemClock.elapsedRealtime();
        // «يقطّع الآن» تختفي أول ما الصورة ترجع تمشي، و«جاري الفتح/القياس» كذلك
        if (now < GOOD || shown < GOOD || shown == STALL || now >= shown) {
            shown = better = now;
            betterSince = t;
        } else {
            if (now != better) { better = now; betterSince = t; }
            if (t - betterSince >= RAISE_AFTER_MS) shown = now;
        }
        return shown;
    }

    private int rawVerdict(long bufferedAheadMs, boolean playWhenReady, int videoBitrate, boolean live, float speed) {
        long now = SystemClock.elapsedRealtime();
        prune(now);
        if (stallingNow() && startedAt > 0) return STALL;
        if (startedAt == 0) return OPENING;
        if (now - startedAt < MEASURE_MS) return MEASURING;
        int recent = sessionStalls(120_000);
        boolean justEnded = lastStallEnd > sessionFrom && now - lastStallEnd < 5000;
        if (recent >= 3) return POOR;
        // أبطأ من اللي يحتاجه المحتوى والاحتياطي ما يكفيش = بيقطّع قريب
        float r = arrivalRatio();
        // التشغيل الأسرع (×1.5، ×2) يحتاج نت أكثر بنفس النسبة
        float need = (videoBitrate > 0 ? videoBitrate / 1e6f : neededMbps()) * Math.max(1f, speed);
        if (live && r >= 0 && r < 0.9f && bufferedAheadMs < 8000) return POOR;
        float sp = mbps();
        // الكلمة توصف النت نفسه (طلب المالك 24/12/2026): أبطأ من اللي يحتاجه الفيلم = «ضعيف» حتى لو
        // الاحتياطي الكبير (الوضع الضعيف) مخلّيه يمشي دون توقف
        if (!live && need > 0 && sp > 0 && sp < need) return POOR;
        if (recent >= 1 || justEnded) return SHAKY;
        if (!live && unsteady() && bufferedAheadMs < 60_000) return SHAKY;
        // يمشي بلا تقطيع، لكن الفرق صغير: أي هبوط في النت يبان. «ممتاز» يحتاج دليل: احتياطي مريّح
        // (الأفلام 8 ثواني فما فوق) والسرعة فوق الحاجة بمرة ونص، أو المباشر يوصل بسرعة القناة (0.97 لأن HLS دفعات)
        if (playWhenReady && bufferedAheadMs >= 0 && bufferedAheadMs < 2000) return OK;
        if (live && r >= 0 && r < 0.97f) return OK;
        // المباشر بلا دليل (لا نسبة وصول صالحة ولا تحميل واقف لأنه لاحق البث): ما نعطوش «ممتاز»
        if (live && r < 0 && !idleInWindow()) {
            if (shown >= GOOD && shown < STALL) return shown;
            if (now - startedAt < 20_000) return MEASURING;
            return bufferedAheadMs >= 8000 ? GOOD : OK;
        }
        if (!live && bufferedAheadMs >= 0 && bufferedAheadMs < 8000) return OK;
        if (!live && need > 0 && sp > 0 && sp < need * 1.5f) return OK;
        return GOOD;
    }

    /** تقطيعات الجلسة الحالية في آخر windowMs (التقطيع في محتوى قبلها ما يتحسبش). */
    private int sessionStalls(long windowMs) {
        long from = Math.max(SystemClock.elapsedRealtime() - windowMs, sessionFrom);
        int n = 0;
        for (long[] e : episodes) if (e[0] >= from) n++;
        return n;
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
            case OPENING: return "جاري قياس السرعة…"; // طلب المالك 24/12/2026: من أول ما يفتح
            case MEASURING: return "جاري قياس السرعة…";
            case STALL: return "يقطّع الآن";
            case POOR: return "ضعيف";
            case SHAKY: return "متذبذب";
            case OK: return "متوسط";
            default: return "ممتاز";
        }
    }

    static int color(int v) {
        switch (v) {
            case OPENING: case MEASURING: return 0xFF94A3B8;
            case STALL: return 0xFFEF4444;
            case POOR: return 0xFFF97316;
            case SHAKY: return 0xFFEAB308;
            case OK: return 0xFFA3E635;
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
