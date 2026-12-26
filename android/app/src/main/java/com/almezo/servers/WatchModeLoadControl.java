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
    /**
     * سقف الذاكرة في الوضع الضعيف: ثلث ذاكرة البرنامج المسموحة، بين 64 و160 ميجا (البوكسات ذاكرتها قليلة،
     * والتلفونات الجديدة تقدر أكثر). كان ثابت 96.
     */
    private static final long WEAK_MAX_BYTES = Math.max(64L << 20, Math.min(160L << 20, Runtime.getRuntime().maxMemory() / 3));

    /**
     * سقف الذاكرة في الوضع العادي: خُمسا ذاكرة البرنامج المسموحة وبحد أقصى 144 ميجا (رقم المحرك الأصلي).
     * صناديق التلفاز تعطي البرنامج 96–192 ميجا فقط، وفيلم 4K كان يحجز 144 ميجا فينفد ما بقي للتطبيق ويُغلق.
     */
    private static final int NORMAL_MAX_BYTES = (int) Math.max(36L << 20,
            Math.min(144L << 20, Runtime.getRuntime().maxMemory() / 5 * 2));

    /** الانتظار بعد التقطيع حسب عدد مرات التقطيع الأخيرة (المستوى 0..3). */
    private static final int[] REBUF_STEPS_MS = {8_000, 14_000, 20_000, 28_000};
    /**
     * البث المتواصل (.ts) في الوضع الضعيف: الاحتياطي في الجهاز مش محدود بقائمة السيرفر، والتأخير عن
     * المباشر مش مهم في الوضع هذا (المهم القناة تمشي)، فالانتظار يكبر أسرع وأبعد، والمخزن يوصل دقيقتين.
     * نفس أرقام مشغل الكمبيوتر (TS_REBUF_STEPS في splayer.js).
     */
    private static final int[] TS_REBUF_STEPS_MS = {10_000, 25_000, 45_000, 60_000};
    /** البث المتواصل: الاحتياطي يوصل 4 دقائق (الحساب الذكي يطلب أكثر من دقيقتين لما النت أبطأ من القناة). */
    private static final long TS_MAX_US = 240_000_000L;

    private final long wMinUs, wMaxUs, wStartUs;
    /**
     * الحساب الذكي (المشغل يحدّثه كل ثانية): قداش لازم يتجمع بعد التقطيع باش الفرجة تطول دون توقف، حسب
     * سرعة النت الحقيقية مقارنة بالفيلم/القناة. 0 = ما فيش حساب (نرجعوا للدرجات).
     */
    private volatile long planNeedUs;
    /** الاحتياطي الجاهز على ذاكرة الجهاز (التنزيل المسبق) زيادة على مخزن المشغل، بالمايكرو ثانية. */
    private volatile long diskAheadUs;
    private volatile boolean weak;
    private volatile int rebufLevel;
    private volatile boolean tsLive;
    private boolean weakLoading;

    /** بوابة التنزيل المسبق (ReadAhead): توقف قراءة المشغل وقت التجميع بدل ما يبدا قبل الخطة. */
    interface Gate { boolean canHold(); void setHold(boolean on); }
    @androidx.annotation.Nullable private volatile Gate gate;
    /**
     * وقت آخر سؤال «نبدوا؟» بعد تقطيع قال «لسه» والخطة تحسب اللي على الجهاز (0 = ما فيش). المشغل يسأل
     * كل 10 مللي ثانية وهو واقف، فلو الوقت قديم (أكثر من ثانية) معناها راهو يشغّل والبوابة ما تتسكرش.
     */
    private volatile long gatherAtMs;
    private long holdCheckAtMs;
    private boolean holdPossible = true;

    void setGate(@androidx.annotation.Nullable Gate g) { gate = g; }

    /** المشغل يطلق البوابة (تقديم/تأخير، تشغيل من العميل، الخطة اتلغت). */
    void releaseHold() {
        gatherAtMs = 0;
        setHolding(false);
    }

    /** دايماً نبلّغوا البوابة (هي تتجاهل نفس الحالة): ما فيش نسخة ثانية للحالة ممكن تختلف عنها. */
    private void setHolding(boolean on) {
        Gate g = gate;
        if (g != null) g.setHold(on);
    }

    WatchModeLoadControl(boolean live, boolean weak) {
        super(new DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE),
                live ? 8000 : 15000,
                live ? 25000 : 50000,
                1000,
                2500,
                NORMAL_MAX_BYTES,
                false, // السقف مُلزم حتى لو لم يكتمل الحد الأدنى بالثواني (المحرك يبدأ التشغيل بما وصل)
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

    void setPlanNeedMs(long ms) { planNeedUs = Math.max(0, ms) * 1000L; }

    void setDiskAheadMs(long ms) { diskAheadUs = Math.max(0, ms) * 1000L; }

    /**
     * التنزيل المسبق شغال على الفيلم هذا. منفصل عن «قداش على الجهاز»: وقت التجميع المشغل ياخذ كل اللي
     * ينزل على طول، فاللي على الجهاز يبقى صفر لين ذاكرة المشغل تتعبّى، والبوابة لازم تكون جاهزة قبلها.
     */
    private volatile boolean diskMode;

    void setDiskMode(boolean on) { diskMode = on; }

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
        if (weak && planNeedUs > 0 && liveWindowUs == C.TIME_UNSET) return planNeedUs / 1000;
        if (isTsLive()) return TS_REBUF_STEPS_MS[rebufLevel];
        long need = Math.min(REBUF_STEPS_MS[rebufLevel] * 1000L, liveCapUs(lastLiveTargetUs));
        return Math.max(1, need / 1000);
    }

    boolean isWeak() { return weak; }

    @Override
    public void onPrepared() { super.onPrepared(); weakLoading = false; releaseHold(); }

    @Override
    public void onStopped() { super.onStopped(); weakLoading = false; releaseHold(); }

    @Override
    public void onReleased() { super.onReleased(); weakLoading = false; releaseHold(); }

    @Override
    public boolean shouldContinueLoading(long playbackPositionUs, long bufferedDurationUs, float playbackSpeed) {
        // الأصل يُستدعى دائماً حتى تبقى حالته الداخلية صحيحة عند الرجوع للوضع العادي
        boolean normal = super.shouldContinueLoading(playbackPositionUs, bufferedDurationUs, playbackSpeed);
        if (!weak) { releaseHold(); return normal; }
        long bytes = getAllocator().getTotalBytesAllocated();
        if (tsLive) {
            releaseHold();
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
        boolean full = bufferedDurationUs >= wMaxUs || bytes >= WEAK_MAX_BYTES;
        if (bufferedDurationUs < min) {
            weakLoading = true;
        } else if (full) {
            weakLoading = false;
        }
        /*
         * وقفة الخطة والذاكرة تعبّت قبل ما يكمل الاحتياطي على الجهاز: لو نقولوا «وقف التحميل» المشغل يبدا
         * وحده (ExoPlayer ما يسألش shouldStartPlayback لما التحميل واقف) فيشغّل دقيقة ويرجع يقطّع.
         * نقولوا «كمّل» والبوابة توقف القراءة، فالذاكرة ثابتة والقرار يرجع للخطة. مقيس على المحاكي 24/12/2026.
         */
        Gate g = gate;
        long ga = gatherAtMs;
        boolean gathering = ga > 0 && android.os.SystemClock.elapsedRealtime() - ga < 1000;
        boolean hold = full && gathering && planNeedUs > 0 && diskMode && g != null && g.canHold();
        setHolding(hold);
        if (hold) return true;
        return weakLoading || normal;
    }

    @Override
    public boolean shouldStartPlayback(Timeline timeline, MediaSource.MediaPeriodId mediaPeriodId,
                                       long bufferedDurationUs, float playbackSpeed, boolean rebuffering,
                                       long targetLiveOffsetUs) {
        lastLiveTargetUs = targetLiveOffsetUs;
        if (!weak) {
            releaseHold();
            return super.shouldStartPlayback(timeline, mediaPeriodId, bufferedDurationUs, playbackSpeed, rebuffering, targetLiveOffsetUs);
        }
        if (tsLive && getAllocator().getTotalBytesAllocated() >= WEAK_MAX_BYTES / 20 * 19) return true; // ما يتسعش أكثر
        long need = rebuffering ? (tsLive ? TS_REBUF_STEPS_MS[rebufLevel] : REBUF_STEPS_MS[rebufLevel]) * 1000L : wStartUs;
        // الحساب الذكي بعد التقطيع (البث المتواصل والأفلام، مش m3u8 المحدود بقائمة السيرفر)
        long plan = planNeedUs;
        if (rebuffering && plan > 0 && liveWindowUs == C.TIME_UNSET) need = plan;
        if (tsLive) need = Math.min(need, TS_MAX_US - 15_000_000L);
        // روابط m3u8 المباشرة: ما نطلبش أكثر من نصف المسافة المسموحة عن البث (نفس قاعدة الأصل)،
        // أو ثلث القائمة لو المسافة مش معروفة، وإلا نرجعوا لآخر القائمة ونطيحوا برّاها
        need = Math.min(need, liveCapUs(targetLiveOffsetUs));
        long buffered = Util.getPlayoutDurationForMediaDuration(bufferedDurationUs, playbackSpeed);
        // الأفلام مع التنزيل المسبق: اللي على الجهاز يتحسب، بشرط المخزن فيه شوية يبدا بيهم
        long disk = diskAheadUs;
        if (diskMode && !tsLive) {
            long minMem = Math.min(need, 2_500_000L);
            boolean ok = need <= 0 || (buffered >= minMem && buffered + disk >= need);
            if (ok || !rebuffering || plan <= 0) releaseHold();
            else {
                long now = android.os.SystemClock.elapsedRealtime();
                // البوابة مسكّرة والتنزيل وقف (الجهاز تعبّى، أو فشل): نطلقوها باش المشغل يكمل باللي عنده
                Gate g = gate;
                if (now - holdCheckAtMs >= 500) {
                    holdCheckAtMs = now;
                    holdPossible = g != null && g.canHold();
                }
                if (holdPossible) gatherAtMs = now;
                else releaseHold();
            }
            return ok;
        }
        releaseHold();
        return need <= 0 || buffered >= need;
    }
}
