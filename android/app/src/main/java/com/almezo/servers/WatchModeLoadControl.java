package com.almezo.servers;

import androidx.media3.common.C;
import androidx.media3.common.Timeline;
import androidx.media3.common.util.Util;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.upstream.DefaultAllocator;

/**
 * مخزن المشغل بوضعين يتبدلان أثناء المشاهدة بدون فتح الرابط من جديد (اللوحات ذات الاتصال الواحد
 * ترفض الفتح الثاني القريب بـ403، فلا نعيد بناء المشغل لتغيير الوضع).
 *
 * - عادي: نفس أرقام المشغل القديمة بالضبط (يتولاها DefaultLoadControl نفسه).
 * - نت ضعيف: يجمع أكثر قبل أن يبدأ، وينتظر أطول بعد كل تقطيع، ويحتفظ باحتياطي أكبر.
 *   في البث المباشر هذا معناه أن المشاهد يتأخر ثواني عن البث، وهذا مكتوب له في الإعدادات.
 *   الاحتياطي بعد التقطيع يكبر مع تكرار التقطيع (8 ← 14 ← 20 ← 28 ث): لما النت أبطأ من القناة
 *   نفسها ما فيش احتياطي ثابت يكفي، فنخلي الوقفات أقل بكثير (وأطول شوية) بدل وقفة كل ربع دقيقة.
 *   المستوى يحدده المشغل من تاريخ التقطيع (setRebufferLevel) ويرجع ينزل وحده لما النت يتحسن.
 */
final class WatchModeLoadControl extends DefaultLoadControl {

    // نت ضعيف: بالمللي ثانية
    private static final int LIVE_MIN = 20_000, LIVE_MAX = 35_000, LIVE_START = 4_000;
    private static final int VOD_MIN = 25_000, VOD_MAX = 60_000, VOD_START = 3_000;
    /** سقف الذاكرة في الوضع الضعيف بعد تجاوز الحد الأدنى (أجهزة التي في بوكس ذاكرتها قليلة). */
    private static final long WEAK_MAX_BYTES = 96L * 1024 * 1024;

    /** الانتظار بعد التقطيع حسب عدد مرات التقطيع الأخيرة (المستوى 0..3). */
    private static final int[] REBUF_STEPS_MS = {8_000, 14_000, 20_000, 28_000};
    /**
     * البث المتواصل (.ts) في الوضع الضعيف: الاحتياطي في الجهاز مش محدود بقائمة السيرفر، والتأخير عن
     * المباشر مش مهم في الوضع هذا (المهم القناة تمشي)، فالانتظار يكبر أسرع وأبعد، والمخزن يوصل دقيقتين.
     * نفس أرقام مشغل الكمبيوتر (TS_REBUF_STEPS في splayer.js).
     */
    private static final int[] TS_REBUF_STEPS_MS = {10_000, 25_000, 45_000, 60_000};
    private static final long TS_MAX_US = 120_000_000L;

    private final long wMinUs, wMaxUs, wStartUs;
    private volatile boolean weak;
    private volatile int rebufLevel;
    private volatile boolean tsLive;
    private boolean weakLoading;

    WatchModeLoadControl(boolean live, boolean weak) {
        super(new DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE),
                live ? 8000 : 15000,
                live ? 25000 : 50000,
                1000,
                2500,
                C.LENGTH_UNSET,
                true,
                0,
                false);
        this.weak = weak;
        wMinUs = (live ? LIVE_MIN : VOD_MIN) * 1000L;
        wMaxUs = (live ? LIVE_MAX : VOD_MAX) * 1000L;
        wStartUs = (live ? LIVE_START : VOD_START) * 1000L;
    }

    void setWeak(boolean on) { weak = on; }

    /** المشغل فاتح البث المتواصل (.ts) لقناة مباشرة. */
    void setTsLive(boolean on) { tsLive = on; }

    /** الوضع الضعيف شغال على البث المتواصل (احتياطي كبير). */
    boolean isTsLive() { return weak && tsLive; }

    void setRebufferLevel(int level) { rebufLevel = Math.max(0, Math.min(REBUF_STEPS_MS.length - 1, level)); }

    /** آخر مسافة مطلوبة عن المباشر (m3u8) كما أعطاها المحرك، أو TIME_UNSET. */
    private volatile long lastLiveTargetUs = C.TIME_UNSET;
    /** طول قائمة المباشر الحالية (m3u8) بالمايكرو ثانية، يحدّثه المشغل كل ثانية؛ TIME_UNSET لغير m3u8. */
    private volatile long liveWindowUs = C.TIME_UNSET;

    void setLiveWindowMs(long ms) { liveWindowUs = ms == C.TIME_UNSET || ms <= 0 ? C.TIME_UNSET : ms * 1000L; }

    /**
     * سقف الانتظار بعد التقطيع في m3u8 المباشر. قوائم Xtream ما فيهاش وقت البث، فالمحرك ما يعطيش
     * targetLiveOffsetUs (يجي TIME_UNSET) والسقف القديم ما كانش يشتغل أبداً: كنا نستنوا 28 ثانية
     * احتياطي في قائمة طولها كله ~36 ثانية، فيصير العرض في آخر القائمة وأول ضعف في النت يطيّحه برا
     * ("انقطع الاتصال" كل دقيقتين، ووقفات 30 ثانية؛ مقيس على المحاكي 17/12/2026).
     * القاعدة: نصف المسافة المطلوبة عن المباشر لو معروفة، وإلا ثلث طول القائمة.
     */
    private long liveCapUs(long targetLiveOffsetUs) {
        if (targetLiveOffsetUs != C.TIME_UNSET) return targetLiveOffsetUs / 2;
        long w = liveWindowUs;
        if (w != C.TIME_UNSET) return Math.max(2_000_000L, w / 3);
        return Long.MAX_VALUE;
    }

    /** الاحتياطي المطلوب بعد التقطيع حالياً (للعرض على الشاشة)، بنفس سقف m3u8 اللي في shouldStartPlayback. */
    long rebufferTargetMs() {
        if (isTsLive()) return TS_REBUF_STEPS_MS[rebufLevel];
        long need = Math.min(REBUF_STEPS_MS[rebufLevel] * 1000L, liveCapUs(lastLiveTargetUs));
        return Math.max(1, need / 1000);
    }

    boolean isWeak() { return weak; }

    @Override
    public void onPrepared() { super.onPrepared(); weakLoading = false; }

    @Override
    public void onStopped() { super.onStopped(); weakLoading = false; }

    @Override
    public void onReleased() { super.onReleased(); weakLoading = false; }

    @Override
    public boolean shouldContinueLoading(long playbackPositionUs, long bufferedDurationUs, float playbackSpeed) {
        // الأصل يُستدعى دائماً حتى تبقى حالته الداخلية صحيحة عند الرجوع للوضع العادي
        boolean normal = super.shouldContinueLoading(playbackPositionUs, bufferedDurationUs, playbackSpeed);
        if (!weak) return normal;
        long bytes = getAllocator().getTotalBytesAllocated();
        if (tsLive) {
            /*
             * البث المتواصل: نقروا من الاتصال على طول، وما نوقفوش إلا لو المخزن تعبّى (دقيقتين أو سقف
             * الذاكرة)، ونرجعوا بعد 5 ثواني بس. توقيف القراءة مدة طويلة يخلي السيرفر يقفل الاتصال.
             */
            if (bufferedDurationUs >= TS_MAX_US || bytes >= WEAK_MAX_BYTES) {
                weakLoading = false;
            } else if (bufferedDurationUs < TS_MAX_US - 5_000_000L && bytes < WEAK_MAX_BYTES / 10 * 9) {
                weakLoading = true;
            }
            return weakLoading;
        }
        long min = wMinUs;
        if (playbackSpeed > 1f) min = Math.min(Util.getMediaDurationForPlayoutDuration(min, playbackSpeed), wMaxUs);
        min = Math.max(min, 500_000);
        if (bufferedDurationUs < min) {
            weakLoading = true;
        } else if (bufferedDurationUs >= wMaxUs || bytes >= WEAK_MAX_BYTES) {
            weakLoading = false;
        }
        return weakLoading || normal;
    }

    @Override
    public boolean shouldStartPlayback(Timeline timeline, MediaSource.MediaPeriodId mediaPeriodId,
                                       long bufferedDurationUs, float playbackSpeed, boolean rebuffering,
                                       long targetLiveOffsetUs) {
        lastLiveTargetUs = targetLiveOffsetUs;
        if (!weak) {
            return super.shouldStartPlayback(timeline, mediaPeriodId, bufferedDurationUs, playbackSpeed, rebuffering, targetLiveOffsetUs);
        }
        if (tsLive && getAllocator().getTotalBytesAllocated() >= WEAK_MAX_BYTES / 20 * 19) return true; // ما يتسعش أكثر
        long need = rebuffering ? (tsLive ? TS_REBUF_STEPS_MS[rebufLevel] : REBUF_STEPS_MS[rebufLevel]) * 1000L : wStartUs;
        // روابط m3u8 المباشرة: ما نطلبش أكثر من نصف المسافة المسموحة عن البث (نفس قاعدة الأصل)،
        // أو ثلث القائمة لو المسافة مش معروفة، وإلا نرجعوا لآخر القائمة ونطيحوا برّاها
        need = Math.min(need, liveCapUs(targetLiveOffsetUs));
        long buffered = Util.getPlayoutDurationForMediaDuration(bufferedDurationUs, playbackSpeed);
        return need <= 0 || buffered >= need;
    }
}
