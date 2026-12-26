package com.almezo.servers;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.view.GestureDetector;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackGroup;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;


import com.almezo.servers.nat.Fx;
import com.almezo.servers.nat.Models;
import com.almezo.servers.nat.PlayQueue;
import com.almezo.servers.nat.Store;
import com.almezo.servers.nat.Ui;
import com.almezo.servers.nat.Xtream;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;

public class PlayerActivity extends AppCompatActivity {

    private static final String TAG = "PlayerActivity";

    private PlayerView playerView;
    private ExoPlayer player;
    private View controlsOverlay;
    private ProgressBar pbBuffering;
    private ImageButton btnPlayPause;
    private ImageButton btnRewind10;
    private ImageButton btnForward10;
    private ImageButton btnBack;
    private ImageButton btnCast;
    private ImageButton btnLock;
    private ImageButton btnMoment, btnMatchCenter;
    private String matchCenterId;
    private int matchLookupGen;
    private boolean momentApplied;
    private ImageButton btnUnlockScreen;
    private ImageButton btnSettings;
    private ImageButton btnCloseSettings;
    private TextView tvTitle;
    private TextView tvPosition;
    private TextView tvDuration;
    private SeekBar seekBar;
    private View layoutSeekbarRow;

    // Aspect & Speed
    private View btnAspect;
    private TextView tvAspectText;
    private View btnSpeed;
    private TextView tvSpeedText;
    private int currentAspectIndex = 0; // 0: Fit, 1: 16:9, 2: 4:3, 3: Fill, 4: Zoom
    private float[] playbackSpeeds = {1.0f, 1.25f, 1.5f, 2.0f, 0.5f, 0.75f};
    private int currentSpeedIndex = 0;

    // Vertical Visual Sliders (Matching Image 3)
    private View layoutBrightnessSlider;
    private View barBrightnessFill;
    private View layoutVolumeSlider;
    private View barVolumeFill;
    private TextView tvSeekFeedback;
    private TextView badgeLiveIndicator;
    private boolean isLiveStream = false;
    private String videoUrl = null;

    // Settings Drawer (Matching Image 4)
    private View settingsDrawerOverlay;
    private View settingsDrawer;
    private RadioGroup rgVideoTracks;
    private RadioGroup rgAudioTracks;
    private RadioGroup rgWatchMode;
    /** وضع المشاهدة (عادي / نت ضعيف): يتبدل أثناء التشغيل بدون فتح الرابط من جديد. */
    private WatchModeLoadControl loadControl;
    /** اقتراح وضع الإنترنت الضعيف يظهر مرة وحدة فقط في كل تشغيلة للتطبيق. */
    private RadioGroup rgSubtitleTracks;
    private TextView tvNoSubtitles;

    private AudioManager audioManager;
    private int maxVolume = 15;
    private float currentBrightness = 0.5f;
    private float currentVolumePercent = 0.5f;
    private boolean isScreenLocked = false;
    private boolean isUserSeeking = false;
    private boolean isRetried = false;
    /** إعادة الاتصال التلقائية عند انقطاع الشبكة: محاولات متباعدة (3، 6، 12، 20 ثانية) باتصال واحد في كل مرة. */
    private int reconnectAttempts = 0;
    /** القناة السابقة (للتبديل بين قناتين بزر واحد: زر "آخر قناة" أو الصفر في الريموت). */
    private int prevChannelIndex = -1;
    /** مؤقت النوم: وقت الإيقاف (0 = متوقف). ثابت فيبقى عند تبديل القناة أو الحلقة. */
    private static long sleepAtMs = 0L;
    private static int sleepMinutes = 0;
    private final Runnable sleepTick = new Runnable() {
        @Override public void run() { checkSleepTimer(); }
    };
    private static final long[] RECONNECT_DELAYS_MS = {3000, 6000, 12000, 20000};
    /**
     * بعد المحاولات السريعة: محاولة هادئة كل نصف دقيقة حتى عشر دقائق من بداية الانقطاع (لمحتوى كان يعمل).
     * كان المشغل يستسلم بعد دقيقة تقريباً، فمن انقطع عنه الإنترنت دقيقتين يعود ليجد شاشة متوقفة.
     * نفس الأرقام في مشغل الكمبيوتر (splayer.js).
     */
    private static final long RECONNECT_SLOW_MS = 30_000L, RECONNECT_GIVE_UP_MS = 10 * 60_000L;
    private long dropAt;
    /** توقفنا عن المحاولة لأن الإنترنت لم يعد: نعيد التشغيل وحدنا لحظة رجوع الشبكة. */
    private boolean netFailed;
    /** ثواني التشغيل المتواصل الآن: العدّادات تعود للصفر بعد استقرار حقيقي، لا بمجرد «جاهز». */
    private int stableSecs;
    /** قناة مباشرة أنهى السيرفر اتصالها بلا خطأ (إعادة تشغيل القناة مثلاً): نفتحها من جديد بهدوء. */
    private static final long[] LIVE_END_DELAYS_MS = {1500, 3000, 6000, 12000, 20000};
    private static final int LIVE_END_MAX = 10;
    private int liveEndCount;
    /** امتدادات الأفلام والحلقات التي نجرّبها بالترتيب عند فشل التشغيل. */
    private static final String[] VOD_EXTENSIONS = {"mkv", "mp4", "avi", "ts"};
    private int vodExtTried = 0;
    /**
     * المحتوى الحالي اشتغل فعلاً مرة على الأقل، وبأي رابط. بعدها أي خطأ اتصال هو انقطاع إنترنت لا
     * امتداد خاطئ: كان المشغل يجرّب mkv/mp4/avi/ts وسط الفيلم فيعيده من الصفر.
     */
    private boolean everReady = false;
    private String lastGoodUrl = null;
    /** محاولة إعادة اتصال مؤجلة: تُلغى عند تغيير القناة/الحلقة، أو خروج المشغل للخلفية، أو الإعادة اليدوية. */
    private boolean reconnectPending = false;
    private final Runnable reconnectRunnable = new Runnable() {
        @Override public void run() {
            if (!started) return; // المشغل مخفي: يبقى معلّقاً ويُستأنف عند الرجوع (onStart)
            reconnectPending = false;
            if (isFinishing() || player == null) return;
            if (player.getPlaybackState() != Player.STATE_IDLE) return; // عاد وحده أو فُتح محتوى آخر
            // البث المباشر يكمل من اللحظة الحالية، والفيلم من موضعه
            if (isLiveStream) player.seekToDefaultPosition();
            player.prepare();
            player.setPlayWhenReady(mayPlay()); // أوقفه المشاهد بنفسه: يرجع الاتصال ويبقى موقوفاً
        }
    };
    /** رابط الفيلم/الحلقة كما جاء من اللوحة، قبل أي تجربة لامتداد بديل. */
    private String originalUrl = null;
    /**
     * مهلة بين إغلاق الحلقة الحالية وفتح التالية. اللوحة تسمح باتصال واحد للاشتراك، وكان فتح التالية
     * فوراً يسبق إغلاق السابقة (ثلاثة اتصالات معاً في المحاكي) فترفضها اللوحة بـ 403.
     */
    private static final long SWITCH_GAP_MS = 1500;
    /**
     * القنوات: تُفتح بعد آخر ضغطة بهذه المهلة (نفس الكمبيوتر). من يمرّ على عشر قنوات بسرعة كان يرسل عشرة
     * طلبات بث، وهذا مما يحظر عليه السيرفر شبكته. والمهلة تكفي ليُغلق اتصال القناة السابقة.
     */
    private static final long ZAP_GAP_MS = 600;
    /** القناة التي كان يشاهدها قبل التنقل السريع، و«آخر قناة» قبلها (-1 = لا تنقّل جارٍ). */
    private int zapFrom = -1, zapPrev = -1;
    private final Runnable openPendingItem = this::openCurrentItem;
    private boolean switchPending = false;
    private boolean isTvDevice = false;
    /** آخر استعمال كان بالريموت/لوحة المفاتيح (يتغير مع كل لمسة أو ضغطة)؛ للتركيز ومهلة الإخفاء فقط */
    private boolean usingRemote = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private GestureDetector gestureDetector;

    // قائمة التشغيل (قنوات القسم أو حلقات الموسم)، والاستئناف، والطبقات العائمة
    private List<PlayQueue.Entry> queue;
    private String contentKey;
    private boolean resumeChecked = false;
    private int saveTick = 0;
    private Store store;
    /** بعد فشل نهائي: لوحة السبب، والفحص الذي يحدده (null ما دام لا رفض)، وبصمة الشبكة التي رفضها السيرفر. */
    private com.almezo.servers.nat.FailPanel failPanel;
    private volatile com.almezo.servers.nat.PlayDoctor doctor;
    private String failNet;
    /** الفحص وجد بقية المحتوى يعمل فأعدنا المحاولة وحدنا مرة: لا نكررها. */
    private volatile boolean itemRetried;
    private View osdChannel, resumeChip, nextPanel, btnNextItem, btnPrevItem;
    private ImageView osdLogo;
    private TextView osdNumber, osdName, osdNow, osdNext, resumeText, btnRestart, nextTitle, btnNextNow, btnNextCancel, tvNextItem, tvPrevItem;
    private int nextCountdown = 0;
    private boolean silentAspect = false;

    private final Runnable hideOsdRunnable = () -> { if (osdChannel != null) fade(osdChannel, false); };
    private final Runnable hideResumeRunnable = () -> { if (resumeChip != null) fade(resumeChip, false); };
    private final Runnable nextCountdownRunnable = new Runnable() {
        @Override
        public void run() {
            if (nextPanel == null || nextPanel.getVisibility() != View.VISIBLE) return;
            if (nextCountdown <= 0) {
                playNext();
                return;
            }
            if (btnNextNow != null) btnNextNow.setText(tr("تشغيل الآن (", "Play now (") + nextCountdown + ")");
            nextCountdown--;
            handler.postDelayed(this, 1000);
        }
    };

    // مؤشر صحة الاتصال: القياس مستمر كل ثانية، والعرض فقط وطبقة الأدوات ظاهرة
    private final ConnectionHealth connHealth = new ConnectionHealth();
    private TextView tvConnHealth;
    /** ملاحظة تحت علامة التحميل في الوضع الضعيف: "نجمعوا احتياطي…" مع النسبة. */
    private TextView tvBufferNote;
    /** إبطاء خفيف في الوضع الضعيف لما النت أبطأ من الفيلم/القناة (الصوت بنفس طبقته، ما ينحسش تقريباً). */
    private boolean autoSlow;
    private static final float WEAK_SLOW_SPEED = 0.92f;
    /** التنزيل المسبق على ذاكرة الجهاز للأفلام والحلقات في الوضع الضعيف (ReadAhead). */
    private ReadAhead readAhead;
    /**
     * الحساب الذكي للوضع الضعيف (نفس الأرقام في مشغل الكمبيوتر): لما النت أبطأ من الفيلم/القناة، بدل وقفات
     * صغيرة كل شوية نجمّعوا مرة وحدة قد ما يلزم باش الفرجة تطول (نص ساعة للأفلام، 20 دقيقة للمباشر)، بحد
     * أقصى للانتظار (5 دقائق للأفلام، 3 للمباشر)، والعرض يبطأ شوية (0.92) يطوّل الاحتياطي. مجموع الانتظار
     * نفسه في الحالتين (قانون: النت أبطأ = لازم وقت تجميع)، بس وقفة وحدة طويلة واضحة أحسن من عشر قصيرة.
     * الحساب ياخذ النت أقل بـ 7% من المقاس (هامش لو هبط شوية بعد الحساب، وإلا ترجع وقفة قبل وقتها).
     */
    private static final int PLAN_PLAY_VOD_S = 30 * 60, PLAN_PLAY_LIVE_S = 20 * 60;
    private static final int PLAN_WAIT_VOD_S = 300, PLAN_WAIT_LIVE_S = 180;
    /*
     * انتظار متدرج (ملاحظة المجرّبين 2026-12-24: «يعطّل هلبا من البداية»): الوقفة الأولى قصيرة، الثانية أطول،
     * ومن الثالثة الحساب الكامل أعلاه. يرجع للأولى لما النت يكفي دقيقتين متواصلتين أو يتبدل المحتوى.
     * كل صف: {فرجة أفلام، فرجة مباشر، أقصى انتظار أفلام، أقصى انتظار مباشر} بالثواني. نفس PLAN_STEPS في splayer.js.
     */
    private static final int[][] PLAN_STEPS = {
            {3 * 60, 2 * 60, 60, 45},
            {8 * 60, 6 * 60, 150, 90},
            {PLAN_PLAY_VOD_S, PLAN_PLAY_LIVE_S, PLAN_WAIT_VOD_S, PLAN_WAIT_LIVE_S}
    };
    private static final long PLAN_STEP_RESET_MS = 120_000L;
    private int planStep;
    private long planOkSince;
    private static final double PLAN_SAFETY = 0.93;
    /** نسبة النت للمحتوى (1 = قده بالضبط) مهدّية على حوالي 10 ثواني، -1 قبل القياس. */
    private float planRatio = -1f;
    private double planTargetS, planWaitS, planPlayS, planAheadS, planRemainS = -1;
    private boolean planFrozen;
    /** بداية وقفة الخطة الحالية، والانتظار المحسوب وقتها، وهل استسلمنا (النت وقف خالص مثلاً). */
    private long planStallAt;
    private double planWait0;
    private boolean planGaveUp;
    private static long lowNetDownloadHintAt;
    /**
     * المباشر m3u8: التبطيء يوقّف لحاق المشغل بالمباشر (المحرك ما يعدّلش السرعة إلا لو هي 1x)، فالتأخير
     * يكبر لين نطيحوا برا قائمة البث. نبطّؤوا بس لو باقي على أول القائمة أكثر من هذا، ونرجعوا عادي تحته.
     */
    private static final long SLOW_MIN_ROOM_MS = 16_000, SLOW_STOP_ROOM_MS = 12_000;
    private static final long TS_SLOW_ON_MS = 30_000, TS_SLOW_OFF_MS = 45_000;
    /** آخر قفزة صامتة لآخر البث بعد التأخر عن قائمته (لتباعد التكرار السريع). */
    private long lastLiveResyncAt;
    /**
     * الوضع الضعيف في المباشر يشتغل بالبث المتواصل (.ts): الاحتياطي يتخزن في الجهاز ويوصل دقيقتين، عكس
     * m3u8 اللي السيرفر يمسح قطعه بعد نص دقيقة. لو السيرفر رفض .ts لهذا الحساب نكملوا بـ m3u8 للجلسة.
     */
    private boolean tsRefused;
    /** رُفض .ts في هذه القناة ولم تعمل بـ m3u8 بعد: إن فشلت هي أيضاً فالعيب في القناة لا في الصيغة. */
    private boolean tsTrial;
    /** الصيغة الوحيدة التي يسمح بها الاشتراك للقنوات (ts أو m3u8)، أو فارغ. */
    private String liveOnly = "";
    /** صيغة هذه القناة المعتادة لا تعمل: الثانية تبقى لها في كل إعادة اتصال (كانت تعود إلى الأولى فلا تعمل أبداً). */
    private boolean liveAlt;
    private PanelErrorPolicy errorPolicy;
    /** بين إغلاق الرابط القديم وفتح الجديد عند تبديل وضع المشاهدة (اللوحة تسمح باتصال واحد). */
    private static final long MODE_SWITCH_GAP_MS = 3000;
    // اقتراح الوضع الضعيف: يرجع يطلع لو التقطيع استمر، بفواصل تكبر (فوراً، 3، 6، 10 دقائق)
    private static long weakSuggestAt;
    private static int weakSuggestCount;
    private static long slowNetHintAt;
    private static final long[] SUGGEST_COOLDOWN_MS = {0L, 3 * 60_000L, 6 * 60_000L, 10 * 60_000L};

    private final Runnable connHealthRunnable = new Runnable() {
        @Override
        public void run() {
            try {
                connHealth.tick(player != null && player.isLoading());
                if (player != null) {
                    boolean playingReady = player.getPlaybackState() == Player.STATE_READY && player.getPlayWhenReady();
                    connHealth.sample(player.getTotalBufferedDuration(), playingReady,
                            player.getPlaybackParameters().speed, player.isLoading());
                    connHealth.onFrames(renderedFrames(), playingReady);
                    // محتوى بلا صورة (صوت بس، أو «بدون صورة»): القياس يبدا لما يشتغل
                    if (playingReady && (codec != null && !codec.hasVideo || videoTurnedOff())) connHealth.started();
                    // أرقام جودة البث الحقيقية (مركز العملاء ← جودة البث)
                    com.almezo.servers.nat.StreamStats.content(PlayerActivity.this, statsKind(), currentTitle());
                    com.almezo.servers.nat.StreamStats.tick(playingReady, isWeakMode(),
                            isLiveStream && videoUrl != null && videoUrl.endsWith(".ts"), connHealth.arrivalRatio());
                    checkPicture(playingReady);
                    manageWeakMode();
                    if (isInPipNow()) updatePipActions(false);
                    presenceAndBanTick(playingReady);
                    stableTick(playingReady);
                    if (everReady && player.getPlaybackState() != Player.STATE_IDLE) com.almezo.servers.nat.PanelGuard.streaming(videoUrl);
                    openTick();
                    holdScreenTick();
                }
                // الدرجة تنحسب كل ثانية حتى والأزرار مخفية: لما العميل يفتحها يلقى الحالة الحالية مش قديمة
                if (controlsOverlay != null && controlsOverlay.getVisibility() == View.VISIBLE) {
                    renderConnHealth();
                    syncVolumeSlider();
                } else connVerdict();
                maybeSuggestWeakMode();
            } catch (Throwable t) {
                Log.w(TAG, "connHealth error", t);
            }
            if (!isFinishing() && !isDestroyed() && started) handler.postDelayed(this, 1000);
        }
    };

    /** ثوانٍ من الفتح بلا أي بايت من السيرفر. */
    private int silentSecs;
    private static final int SILENT_ASK_SECS = 8;

    /**
     * الفتح بلا أي رد (حجب عند شركة الإنترنت غالباً): نسأل السيرفر سؤالاً صغيراً بدل انتظار مهلات الاتصال
     * كلها. كان المشاهد يبقى أمام علامة التحميل حتى عشر دقائق قبل أي رسالة.
     */
    private void openTick() {
        if (everReady || videoUrl == null || videoUrl.startsWith("file:")
                || player.getPlaybackState() != Player.STATE_BUFFERING || connHealth.gotBytes()) {
            silentSecs = 0;
            return;
        }
        if (++silentSecs == SILENT_ASK_SECS) doctor().onSilence();
        if (silentSecs >= SILENT_ASK_SECS && doctor != null && doctor.cutOff()) {
            silentSecs = 0;
            player.stop();
            playbackFailed("net", 0);
        }
    }

    /** بعد 10 ثوانٍ تشغيل متواصل يُعدّ الانقطاع منتهياً، وبعد دقيقة تُنسى نهايات القناة السابقة. */
    private void stableTick(boolean playingReady) {
        if (!playingReady) { stableSecs = 0; return; }
        stableSecs++;
        if (stableSecs == 10) reconnectAttempts = 0;
        if (stableSecs == 60) liveEndCount = 0;
    }

    /**
     * الشاشة تبقى مضاءة أثناء المشاهدة، وخمس دقائق بعد الإيقاف المؤقت أو الفشل، ثم يُترك الأمر للجهاز
     * (إطفاء أو حافظة شاشة). كانت تبقى مضاءة بصورة ثابتة ما دام المشغل مفتوحاً، ولو نام المشاهد.
     */
    private static final int SCREEN_HOLD_IDLE_SECS = 5 * 60;
    private int screenIdleSecs;
    private boolean screenHeld = true;

    private void holdScreenTick() {
        int st = player == null ? Player.STATE_IDLE : player.getPlaybackState();
        boolean busy = player != null && player.getPlayWhenReady()
                && (st == Player.STATE_READY || st == Player.STATE_BUFFERING || reconnectPending || switchPending);
        if (busy) {
            screenIdleSecs = 0;
            if (!screenHeld) {
                screenHeld = true;
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        } else if (screenHeld && ++screenIdleSecs >= SCREEN_HOLD_IDLE_SECS) {
            screenHeld = false;
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    /** العدّادان (كل ثانية، وكل نصف ثانية للشريط) يعملان والمشغل ظاهر فقط. */
    private void startTickers() {
        stopTickers();
        if (player == null) return;
        if (!isLiveStream) handler.post(updateProgressRunnable);
        handler.postDelayed(connHealthRunnable, 1000);
    }

    private void stopTickers() {
        handler.removeCallbacks(updateProgressRunnable);
        handler.removeCallbacks(connHealthRunnable);
    }

    private int presenceTicks = 0;
    private long lastPlayingAt = 0L;
    /** المحتوى اللي اشتغل عند lastPlayingAt: تشغيل قناة سابقة ما يُحسبش للقناة الجديدة. */
    private String lastPlayingKey = "";
    private String presenceWatchKey = "";
    private String playLogKey = "";
    private String playLoggedKey = "";
    private int playLogSecs = 0;

    /**
     * كل دقيقة أثناء وجود المشغل: نبضة حضور (يشاهد الآن + اسم المحتوى، أو يتصفح لو موقوف مؤقتاً)
     * حتى لا يظهر العميل "غير نشط" في مركز العملاء وهو يتفرج، وفحص حظر الجهاز حتى لا يكمل
     * جهاز محظور مشاهدته داخل المشغل. الإرسال الفعلي محدود داخلياً (الحضور 3 دقائق، الحظر 5).
     */
    private void presenceAndBanTick(boolean playingReady) {
        if (com.almezo.servers.nat.DeviceBan.isBanned() && player != null && player.getPlayWhenReady()) {
            isUserPaused = true;
            player.pause();
        }
        logPlayIfSettled(playingReady);
        if (playingReady) {
            lastPlayingAt = android.os.SystemClock.elapsedRealtime();
            lastPlayingKey = playingContentKey();
            // أول تشغيل فعلي لهذا المحتوى: «يشاهد» فوراً بدل انتظار النبضة الدورية
            try {
                String t = currentTitle();
                if (!t.equals(presenceWatchKey)) {
                    presenceWatchKey = t;
                    com.almezo.servers.nat.PlayerPresence.ping(this, true, t);
                }
            } catch (Throwable ignored) { }
        }
        if (++presenceTicks % 60 != 0) return;
        try {
            // «يشاهد» = الفيديو اشتغل فعلاً خلال آخر دقيقة؛ عالق في التحميل طول الدقيقة أو موقوف = يتصفح
            // وللمحتوى الحالي نفسه: لو قلب لقناة ما اشتغلتش، تشغيل القناة السابقة ما يخليه «يشاهد» الجديدة
            boolean watching = player != null && player.getPlayWhenReady() && !isUserPaused
                    && lastPlayingAt != 0L && android.os.SystemClock.elapsedRealtime() - lastPlayingAt < 60_000L
                    && playingContentKey().equals(lastPlayingKey);
            com.almezo.servers.nat.PlayerPresence.ping(this, true, watching ? currentTitle() : "");
        } catch (Throwable ignored) { }
        try {
            com.almezo.servers.nat.DeviceBan.checkAsync(this);
        } catch (Throwable ignored) { }
    }

    /**
     * حركة «يشاهد كذا» في الرادار بعد 20 ثانية تشغيل فعلي لنفس المحتوى (لا لكل قناة يمرّ عليها
     * وهو يقلّب)، ومرة واحدة لكل محتوى في هذا المشغل.
     */
    private void logPlayIfSettled(boolean playingReady) {
        try {
            if (videoUrl == null || videoUrl.startsWith("file:")) return;
            String title = currentTitle();
            String key = (isLiveStream ? "L|" : "V|") + title;
            if (!key.equals(playLogKey)) { playLogKey = key; playLogSecs = 0; }
            if (!playingReady || key.equals(playLoggedKey)) return;
            if (++playLogSecs < 20) return;
            playLoggedKey = key;
            boolean series = videoUrl.contains("/series/");
            String action = isLiveStream ? "player_play_live" : (series ? "player_play_series" : "player_play_movie");
            String what = isLiveStream ? "قناة" : (series ? "حلقة مسلسل" : "فيلم");
            org.json.JSONObject det = new org.json.JSONObject();
            det.put(isLiveStream ? "channel" : (series ? "series" : "movie"), title);
            det.put("type", isLiveStream ? "بث مباشر" : (series ? "مسلسلات" : "أفلام VOD"));
            try {
                Models.Account acc = new Store(this).active();
                if (acc != null) {
                    det.put("username", acc.username == null ? "" : acc.username);
                    com.almezo.servers.nat.Servers.Server srv = com.almezo.servers.nat.Servers.find(acc.serverCode);
                    det.put("server", srv != null ? srv.name : (acc.serverCode == null ? "" : acc.serverCode));
                }
            } catch (Throwable ignored) { }
            det.put("watchMode", isWeakMode() ? "weak" : "normal");
            det.put("source", "android_native");
            com.almezo.servers.nat.ActivityLog.log(this, action, "iptv", "مشاهدة " + what + ": " + title, det);
        } catch (Throwable ignored) { }
    }

    /** الأفلام مع التنزيل المسبق: السرعة الحقيقية من المحرك نفسه (مخزن المشغل يقرا من الجهاز مش من النت). */
    private boolean readAheadActive() {
        return readAhead != null && readAhead.isEnabled() && !isLiveStream && readAhead.netBytesPerSec() > 0;
    }

    private int connVerdict() {
        if (player == null) return ConnectionHealth.OPENING;
        int bitrate = 0;
        long ahead = player.getTotalBufferedDuration();
        if (readAheadActive()) {
            connHealth.external(readAhead.netBytesPerSec() * 8f / 1e6f);
            double br = readAhead.byteRate();
            if (br > 0) bitrate = (int) Math.min(Integer.MAX_VALUE, br * 8);
            ahead += (long) (readAhead.aheadSec() * 1000);
        } else {
            connHealth.external(-1f);
            try {
                androidx.media3.common.Format f = player.getVideoFormat();
                if (f != null && f.bitrate > 0) bitrate = f.bitrate;
            } catch (Throwable ignored) { }
        }
        return connHealth.verdict(ahead, player.getPlayWhenReady(), bitrate, isLiveStream,
                player.getPlaybackParameters().speed);
    }

    /** الرقم اللي يطلع جنب الحالة (ميجا)، أو -1. */
    private float shownMbps() {
        if (isLiveStream) {
            float got = connHealth.arrivalMbps();
            float need = connHealth.neededMbps();
            // المباشر يوصل قد القناة بالضبط لما النت يكفي: نوروا قداش توصل (ما يتعداش اللي تحتاجه بالدفعات)
            return got > 0 && need > 0 ? Math.min(got, need * 1.05f) : got;
        }
        if (readAheadActive()) return readAhead.netBytesPerSec() * 8f / 1e6f;
        return connHealth.mbps();
    }

    /** قداش يحتاج المحتوى (ميجا)، أو -1. */
    private float neededMbpsNow() {
        if (!isLiveStream && readAhead != null && readAhead.isEnabled() && readAhead.byteRate() > 0) {
            return (float) (readAhead.byteRate() * 8 / 1e6);
        }
        try {
            androidx.media3.common.Format f = player != null ? player.getVideoFormat() : null;
            if (f != null && f.bitrate > 0) return f.bitrate / 1e6f;
        } catch (Throwable ignored) { }
        return connHealth.neededMbps();
    }

    /**
     * المؤشر (طلب المالك 24/12/2026): رقم واحد بالميجا وجنبه الحالة، بلا رقمين يلخبطوا.
     * قبل الصورة «جاري الفتح»، وأول ثواني «جاري قياس السرعة»، وبعدين مثلاً «● 4.2 ميجا · ممتاز».
     */
    private void renderConnHealth() {
        if (tvConnHealth == null) return;
        // ملف منزّل على الجهاز: لا يوجد اتصال نقيسه
        if (player == null || videoUrl == null || videoUrl.startsWith("file:")) {
            tvConnHealth.setVisibility(View.GONE);
            return;
        }
        int v = connVerdict();
        String text;
        float mbps = shownMbps();
        if (v < ConnectionHealth.GOOD || !connHealth.measured() || v == ConnectionHealth.STALL || mbps <= 0) {
            text = "● " + com.almezo.servers.nat.Lang.t(this, ConnectionHealth.label(v));
        } else {
            text = "● ⁦" + ConnectionHealth.num(mbps) + "⁩ " + tr("ميجا", "Mbps") + " · " + com.almezo.servers.nat.Lang.t(this, ConnectionHealth.label(v));
        }
        android.text.SpannableString s = new android.text.SpannableString(text);
        s.setSpan(new android.text.style.ForegroundColorSpan(ConnectionHealth.color(v)), 0, 1, 0);
        tvConnHealth.setText(s);
        tvConnHealth.setVisibility(View.VISIBLE);
    }

    /** الشرح لما العميل يضغط على المؤشر: الرقم شنو، والكلمة شنو معناها، بأرقام الفيلم/القناة الحالية. */
    private String connExplainText() {
        String what = isLiveStream ? "القناة" : (videoUrl != null && videoUrl.contains("/series/") ? "الحلقة" : "الفيلم");
        float got = shownMbps(), need = neededMbpsNow();
        StringBuilder b = new StringBuilder("ℹ️  ");
        if (com.almezo.servers.nat.Lang.isEnglish(this)) {
            String w = isLiveStream ? "the channel" : ("الحلقة".equals(what) ? "the episode" : "the movie");
            if (got > 0) b.append("⁦").append(ConnectionHealth.num(got)).append("⁩ Mbps = ").append(isLiveStream ? "the speed the channel arrives at now" : "the speed " + w + " arrives from the server now");
            else b.append("The number appears a few seconds after playback starts");
            if (need > 0) b.append(", and ").append(w).append(" needs about ⁦").append(ConnectionHealth.num(need)).append("⁩ Mbps");
            b.append(".\n• Excellent: your internet is comfortably faster than ").append(w).append(" needs.")
                    .append("\n• Fair: enough, but with a small margin.")
                    .append("\n• Unstable: the speed goes up and down, so it may pause for moments.")
                    .append("\n• Weak: your internet is slower than ").append(w).append(" needs — turn on weak internet mode from ⚙️.");
            b.append(isLiveStream
                    ? "\nOn live TV the server sends only what the channel needs, so the number does not reach the speed test result on the home screen (that measures your maximum speed)."
                    : "\nThe speed test on the home screen measures your maximum speed to a nearby server, so its number is usually higher.");
            return b.toString();
        }
        if (got > 0) b.append("⁦").append(ConnectionHealth.num(got)).append("⁩ ميجا = ").append(isLiveStream ? "السرعة التي تصل بها القناة الآن" : "سرعة وصول " + what + " من السيرفر الآن");
        else b.append("يظهر الرقم بعد ثوانٍ من بدء التشغيل");
        if (need > 0) b.append("، و").append(what).append(isLiveStream ? " تحتاج" : " يحتاج").append(" حوالي ⁦").append(ConnectionHealth.num(need)).append("⁩ ميجا");
        b.append(".\n• ممتاز: الإنترنت أسرع مما يحتاجه ").append(what).append(" بفرق مريح.")
                .append("\n• متوسط: يكفي، لكن الفرق صغير.")
                .append("\n• متذبذب: السرعة ترتفع وتنخفض، فقد يتوقف لحظات.")
                .append("\n• ضعيف: الإنترنت أبطأ مما يحتاجه ").append(what).append(" — فعّل وضع الإنترنت الضعيف من ⚙️.");
        b.append(isLiveStream
                ? "\nفي البث المباشر يرسل السيرفر ما تحتاجه القناة فقط، لذا لا يبلغ الرقم نتيجة قياس السرعة في الرئيسية (فذلك يقيس أقصى سرعة لاتصالك)."
                : "\nقياس السرعة في الرئيسية يقيس أقصى سرعة لاتصالك مع سيرفر قريب، لذا يكون رقمه عادةً أعلى.");
        return b.toString();
    }

    // Keep progress persistence on its normal cadence, even in PiP. Draw only visible controls.
    private void renderProgress(long duration, long position) {
        if (duration > 0 && tvDuration != null) {
            String label = formatTime(duration);
            if (!label.contentEquals(tvDuration.getText())) tvDuration.setText(label);
        }
        // أثناء تجميع ضغطات التقديم بالريموت: الشريط يعرض الوجهة لا الموضع القديم، فلا يرتد ذهاباً وإياباً
        if (isUserSeeking || pendingSeekDeltaMs != 0) return;
        if (duration > 0 && seekBar != null) {
            int progress = (int) Math.min(1000, Math.max(0, position * 1000 / duration));
            if (seekBar.getProgress() != progress) seekBar.setProgress(progress);
        }
        if ((duration > 0 || position > 0) && tvPosition != null) {
            String label = formatTime(position);
            if (!label.contentEquals(tvPosition.getText())) tvPosition.setText(label);
        }
    }

    private final Runnable updateProgressRunnable = new Runnable() {
        @Override
        public void run() {
            try {
                if (isLiveStream) return;
                if (player != null && !isFinishing() && !isDestroyed()) {
                    long dur = player.getDuration();
                    if (controlsOverlay != null && controlsOverlay.isShown()) {
                        renderProgress(dur, player.getCurrentPosition());
                    }
                    if (dur > 0 && ++saveTick >= 20) {
                        saveTick = 0;
                        savePosition();
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "updateProgress error", t);
            }

            try {
                if (!isFinishing() && !isDestroyed() && started) {
                    handler.postDelayed(this, 500);
                }
            } catch (Throwable ignored) { }
        }
    };

    /**
     * آخر زر كان عليه تركيز الريموت داخل طبقة التحكم. بدونه كان التركيز يعود إلى زر التشغيل
     * في كل مرة تظهر فيها الطبقة، فيضطر المستخدم لإعادة التنقل من البداية بعد كل ضغطة.
     */
    private View lastFocusedControl;

    private final Runnable hideControlsRunnable = new Runnable() {
        @Override
        public void run() {
            try {
                // أثناء الإيقاف المؤقت تبقى طبقة التحكم ظاهرة، فالمستخدم يكون واقفاً يتصفح
                // الأزرار بالريموت، وإخفاؤها كان يضيّع التركيز ويجبره على البدء من جديد.
                if (player != null && !player.isPlaying()) {
                    if (controlsOverlay != null && controlsOverlay.getVisibility() == View.VISIBLE) {
                        resetControlsHideTimer();
                    }
                    return;
                }
                hideControls();
            } catch (Throwable t) {
                Log.w(TAG, "hideControls runnable error", t);
            }
        }
    };

    private final Runnable hideSlidersRunnable = new Runnable() {
        @Override
        public void run() {
            // Intentionally keep sliders visible whenever controls overlay is active
        }
    };

    private final Runnable hideSeekFeedbackRunnable = new Runnable() {
        @Override
        public void run() {
            if (tvSeekFeedback != null) {
                tvSeekFeedback.setVisibility(View.GONE);
            }
        }
    };

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // مشغل واحد بس في نفس الوقت: لو فيه مشغل قديم شغال في النافذة الصغيرة (صورة داخل صورة) والمشترك
        // فتح قناة ثانية، نسكّروا القديم ونقطعوا اتصاله قبل ما يفتح الجديد (اتصالين باللوحة = حظر)
        PlayerActivity prev = current != null ? current.get() : null;
        if (prev != null && prev != this && !prev.isDestroyed()) {
            prev.closeForNewPlayer();
            replacedOldPlayer = true;
        }
        current = new java.lang.ref.WeakReference<>(this);

        com.almezo.servers.nat.CrashGuard.install();

        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            setContentView(R.layout.activity_player);
            Fx.install(getWindow());
            // شاشة التشغيل ليست BaseActivity: بدون هذا تبقى أزرارها ورسائلها عربية في الإنجليزية
            com.almezo.servers.nat.Lang.install(getWindow().getDecorView());
            store = new Store(this);
            com.almezo.servers.nat.Vpn.start(this); // المشغل قد يُبنى وحده بعد إغلاق النظام للبرنامج
            liveOnly = com.almezo.servers.nat.Xtream.liveOnly(store.active());
            tsRefused = "m3u8".equals(liveOnly);
            // تقليل إعادة الرسم (Overdraw): الثيم يرسم خلفية نافذة سوداء كاملة، ثم يرسم الـ layout
            // الجذري (player_root) خلفية سوداء كاملة أخرى فوقها مباشرة في كل إطار. إزالة خلفية النافذة
            // توفّر طبقة رسم كاملة بحجم الشاشة دون أي تغيير مرئي، لأن الجذر يغطي الشاشة بنفس اللون.
            getWindow().setBackgroundDrawable(null);

            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null) {
                maxVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                int currentVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                currentVolumePercent = (float) currentVol / Math.max(1, maxVolume);
            }

            // Init brightness
            try {
                int sysBrightness = Settings.System.getInt(getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128);
                currentBrightness = Math.max(0.05f, Math.min(1f, sysBrightness / (float) systemBrightnessMax()));
            } catch (Throwable ignored) {
                currentBrightness = 0.5f;
            }

            isTvDevice = checkIsTvDevice();
            usingRemote = isTvDevice;

            enableImmersiveFullscreen();
            optimizeDisplayRefreshRate();
            initViews();
            setupGestures();
            setupPlayer();
        } catch (Throwable t) {
            Log.e(TAG, "Critical error during PlayerActivity onCreate", t);
            com.almezo.servers.nat.Ui.toast(this, "تعذر تشغيل الفيديو: " + t.getMessage());
            // الرسالة مرسومة داخل نافذة المشغل: نغلقه بعد أن تُقرأ لا فوراً
            handler.postDelayed(this::finish, 1800);
        }
    }

    /** أعلى رقم إضاءة في هذا الجهاز: 255 غالباً، وبعض الهواتف 1023 أو 2047 فكانت الإضاءة تقفز للحد الأقصى بأول لمسة. */
    private static int systemBrightnessMax() {
        try {
            android.content.res.Resources sys = android.content.res.Resources.getSystem();
            int id = sys.getIdentifier("config_screenBrightnessSettingMaximum", "integer", "android");
            if (id != 0) return Math.max(1, sys.getInteger(id));
        } catch (Throwable ignored) { }
        return 255;
    }

    /**
     * نمط التلفاز في المشغل = نفس «نمط الجهاز» الذي اختاره المستخدم في التطبيق (لمس أو ريموت)،
     * وإلا الكشف التلقائي نفسه المستعمل في بقية الشاشات. كان المشغل يكشف بقائمة مختلفة، فيفتح
     * التطبيق بنمط والمشغل بنمط آخر على بعض الأجهزة.
     */
    private boolean checkIsTvDevice() {
        try {
            if (Store.hasChosenDeviceMode(this)) return Store.isTvMode(this);
            if (getIntent().hasExtra("isTv")) return getIntent().getBooleanExtra("isTv", false);
            return com.almezo.servers.nat.BaseActivity.isTvDevice(this);
        } catch (Throwable ignored) { }
        return false;
    }

    /** أعلى معدل تحديث متاح بنفس دقة الشاشة الحالية (الدقة ما تتغيرش أبداً). */
    private void optimizeDisplayRefreshRate() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // نفس دقة الشاشة دايماً، التردد بس: كان يختار أول وضع 60Hz (غالباً 480p) فتنزل
                // شاشة البوكس لـ 480p أول ما تفتح قناة (Mi Box S على شاشة سامسونج)
                com.almezo.servers.nat.DisplayModes.preferHighRefreshSameResolution(this);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (com.almezo.servers.nat.BaseActivity.isTvDevice(this)) return;  // التلفاز: ما نلمسوش وضع الشاشة
                WindowManager.LayoutParams params = getWindow().getAttributes();
                params.preferredRefreshRate = 120.0f;
                getWindow().setAttributes(params);
            }
        } catch (Throwable t) {
            Log.w(TAG, "optimizeDisplayRefreshRate error", t);
        }
    }

    private void enableImmersiveFullscreen() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                getWindow().setDecorFitsSystemWindows(false);
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                View decorView = getWindow().getDecorView();
                if (decorView != null) {
                    decorView.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                    );
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "enableImmersiveFullscreen warning", t);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveFullscreen();
        }
    }

    private void initViews() {
        playerView = findViewById(R.id.player_view);
        controlsOverlay = findViewById(R.id.controls_overlay);
        pbBuffering = findViewById(R.id.pb_buffering);
        btnPlayPause = findViewById(R.id.btn_play_pause);
        btnRewind10 = findViewById(R.id.btn_rewind_10);
        btnForward10 = findViewById(R.id.btn_forward_10);
        btnBack = findViewById(R.id.btn_back);
        btnCast = findViewById(R.id.btn_cast);
        btnLock = findViewById(R.id.btn_lock);
        btnPip = findViewById(R.id.btn_pip);
        btnMoment = findViewById(R.id.btn_moment);
        btnMatchCenter = findViewById(R.id.btn_match_center);
        btnUnlockScreen = findViewById(R.id.btn_unlock_screen);
        btnSettings = findViewById(R.id.btn_settings);
        btnCloseSettings = findViewById(R.id.btn_close_settings);
        tvTitle = findViewById(R.id.tv_title);
        tvConnHealth = findViewById(R.id.tv_conn_health);
        tvBufferNote = findViewById(R.id.tv_buffer_note);
        if (tvBufferNote != null) tvBufferNote.setOnClickListener(v -> playNowSkipWait());
        if (tvConnHealth != null) {
            // شرح الأرقام: علاش رقم المشغل غير رقم قياس السرعة في الرئيسية
            tvConnHealth.setOnClickListener(v -> {
                showActionChip(connExplainText(), new int[]{0xF21F2937, 0xF2111827}, () -> { });
                resetControlsHideTimer();
            });
        }
        tvPosition = findViewById(R.id.tv_position);
        tvDuration = findViewById(R.id.tv_duration);
        seekBar = findViewById(R.id.seek_bar);
        layoutSeekbarRow = findViewById(R.id.layout_seekbar_row);

        btnAspect = findViewById(R.id.btn_aspect);
        tvAspectText = findViewById(R.id.tv_aspect_text);
        btnSpeed = findViewById(R.id.btn_speed);
        tvSpeedText = findViewById(R.id.tv_speed_text);

        layoutBrightnessSlider = findViewById(R.id.layout_brightness_slider);
        barBrightnessFill = findViewById(R.id.bar_brightness_fill);
        layoutVolumeSlider = findViewById(R.id.layout_volume_slider);
        barVolumeFill = findViewById(R.id.bar_volume_fill);
        tvSeekFeedback = findViewById(R.id.tv_seek_feedback);
        badgeLiveIndicator = findViewById(R.id.badge_live_indicator);

        // Pre-fill initial slider levels so they are immediately accurate on launch
        // الأبعاد الافتراضية في كل الأجهزة: الصورة تعبّي الشاشة كاملة (تمديد) بلا فراغات سوداء
        // (طلب المالك 18/12/2026). لو العميل اختار أبعاد بنفسه تنحفظ وترجع (player_aspect تحت).
        if (playerView != null) {
            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FILL);
            currentAspectIndex = 3;
            if (tvAspectText != null) tvAspectText.setText(tr("تمديد", "Stretch"));
        }
        if (isTvDevice) {
            if (btnLock != null) btnLock.setVisibility(View.GONE);
            if (layoutBrightnessSlider != null) layoutBrightnessSlider.setVisibility(View.GONE);
            if (layoutVolumeSlider != null) layoutVolumeSlider.setVisibility(View.GONE);
        } else {
            updateVerticalSlider(layoutBrightnessSlider, barBrightnessFill, currentBrightness);
            updateVerticalSlider(layoutVolumeSlider, barVolumeFill, currentVolumePercent);
        }

        settingsDrawerOverlay = findViewById(R.id.settings_drawer_overlay);
        settingsDrawer = findViewById(R.id.settings_drawer);
        rgVideoTracks = findViewById(R.id.rg_video_tracks);
        rgAudioTracks = findViewById(R.id.rg_audio_tracks);
        rgWatchMode = findViewById(R.id.rg_watch_mode);
        rgSubtitleTracks = findViewById(R.id.rg_subtitle_tracks);
        tvNoSubtitles = findViewById(R.id.tv_no_subtitles);

        osdChannel = findViewById(R.id.osd_channel);
        osdLogo = findViewById(R.id.osd_logo);
        osdNumber = findViewById(R.id.osd_number);
        osdName = findViewById(R.id.osd_name);
        osdNow = findViewById(R.id.osd_now);
        osdNext = findViewById(R.id.osd_next);
        resumeChip = findViewById(R.id.resume_chip);
        resumeText = findViewById(R.id.resume_text);
        btnRestart = findViewById(R.id.btn_restart);
        nextPanel = findViewById(R.id.next_panel);
        nextTitle = findViewById(R.id.next_title);
        btnNextNow = findViewById(R.id.btn_next_now);
        btnNextCancel = findViewById(R.id.btn_next_cancel);
        btnNextItem = findViewById(R.id.btn_next_item);
        btnPrevItem = findViewById(R.id.btn_prev_item);
        tvPrevItem = findViewById(R.id.tv_prev_item);
        tvNextItem = findViewById(R.id.tv_next_item);

        if (btnRestart != null) btnRestart.setOnClickListener(v -> {
            if (player != null) player.seekTo(0);
            handler.removeCallbacks(hideResumeRunnable);
            fade(resumeChip, false);
        });
        if (btnNextNow != null) btnNextNow.setOnClickListener(v -> playNext());
        if (btnNextCancel != null) btnNextCancel.setOnClickListener(v -> {
            handler.removeCallbacks(nextCountdownRunnable);
            fade(nextPanel, false);
            showControls();
        });
        if (btnNextItem != null) btnNextItem.setOnClickListener(v -> playNext());
        if (btnPrevItem != null) btnPrevItem.setOnClickListener(v -> playPrevious());
        View btnLast = findViewById(R.id.btn_last_channel);
        if (btnLast != null) btnLast.setOnClickListener(v -> switchToPreviousChannel());

        String title = getIntent().getStringExtra("title");
        if (title != null && !title.isEmpty()) com.almezo.servers.nat.Lang.title(tvTitle, title);

        if (btnBack != null) {
            btnBack.setOnClickListener(v -> finish());
        }

        if (btnCast != null) {
            btnCast.setOnClickListener(v -> {
                com.almezo.servers.nat.Ui.toast(this, "جاري البحث عن أجهزة البث المتاحة...");
            });
        }

        if (btnPlayPause != null) {
            btnPlayPause.setOnClickListener(v -> {
                togglePlayPause();
                resetControlsHideTimer();
            });
        }

        if (btnRewind10 != null) {
            btnRewind10.setOnClickListener(v -> {
                seekRelative(-10000);
                showSeekFeedback("-10s");
                resetControlsHideTimer();
            });
        }

        if (btnForward10 != null) {
            btnForward10.setOnClickListener(v -> {
                seekRelative(10000);
                showSeekFeedback("+10s");
                resetControlsHideTimer();
            });
        }

        if (btnLock != null) {
            btnLock.setOnClickListener(v -> lockControls());
        }
        if (btnPip != null) {
            btnPip.setVisibility(pipSupported() ? View.VISIBLE : View.GONE);
            btnPip.setOnClickListener(v -> enterPip());
        }
        if (btnMoment != null) btnMoment.setOnClickListener(v -> saveMoment());
        if (btnMatchCenter != null) btnMatchCenter.setOnClickListener(v -> {
            if (matchCenterId != null) com.almezo.servers.nat.MatchesDialog.showCenter(this, matchCenterId);
        });

        if (btnUnlockScreen != null) {
            btnUnlockScreen.setOnClickListener(v -> unlockControls());
        }

        if (btnSettings != null) {
            btnSettings.setOnClickListener(v -> openSettingsDrawer());
        }

        if (btnCloseSettings != null) {
            btnCloseSettings.setOnClickListener(v -> closeSettingsDrawer());
        }

        if (settingsDrawerOverlay != null) {
            settingsDrawerOverlay.setOnClickListener(v -> closeSettingsDrawer());
        }

        if (btnAspect != null && playerView != null) {
            btnAspect.setOnClickListener(v -> {
                try {
                    currentAspectIndex = (currentAspectIndex + 1) % 5;
                    AspectRatioFrameLayout contentFrame = playerView.findViewById(androidx.media3.ui.R.id.exo_content_frame);
                    String toastMsg = "";
                    switch (currentAspectIndex) {
                        case 0: // 0: تناسب أصلي (Fit)
                            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
                            if (contentFrame != null) contentFrame.setAspectRatio(0);
                            toastMsg = "الأبعاد: أصلي (تناسب)";
                            if (tvAspectText != null) tvAspectText.setText(tr("أصلي", "Original"));
                            break;
                        case 1: // 1: 16:9
                            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
                            if (contentFrame != null) contentFrame.setAspectRatio(16.0f / 9.0f);
                            toastMsg = "الأبعاد: 16:9 (عريضة)";
                            if (tvAspectText != null) tvAspectText.setText("16:9");
                            break;
                        case 2: // 2: 4:3
                            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
                            if (contentFrame != null) contentFrame.setAspectRatio(4.0f / 3.0f);
                            toastMsg = "الأبعاد: 4:3 (تلفزيون)";
                            if (tvAspectText != null) tvAspectText.setText("4:3");
                            break;
                        case 3: // 3: تمديد كامل (Fill)
                            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FILL);
                            toastMsg = "الأبعاد: تمديد كامل (Fill)";
                            if (tvAspectText != null) tvAspectText.setText(tr("تمديد", "Stretch"));
                            break;
                        case 4: // 4: تكبير وقص (Zoom)
                            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_ZOOM);
                            toastMsg = "الأبعاد: تكبير وقص (Zoom)";
                            if (tvAspectText != null) tvAspectText.setText(tr("تكبير", "Zoom"));
                            break;
                    }
                    if (!silentAspect) com.almezo.servers.nat.Ui.toast(this, toastMsg);
                    if (store != null) store.putString("player_aspect", String.valueOf(currentAspectIndex));
                } catch (Throwable t) {
                    Log.w(TAG, "aspect change error", t);
                }
                resetControlsHideTimer();
            });
        }

        if (btnSpeed != null) {
            btnSpeed.setOnClickListener(v -> {
                try {
                    currentSpeedIndex = (currentSpeedIndex + 1) % playbackSpeeds.length;
                    float speed = playbackSpeeds[currentSpeedIndex];
                    autoSlow = false; // اختيار المستخدم يغلب الإبطاء التلقائي
                    if (player != null) {
                        player.setPlaybackParameters(new PlaybackParameters(speed));
                    }
                    if (tvSpeedText != null) {
                        tvSpeedText.setText(tr("السرعة (", "Speed (") + (speed == (int) speed ? (int) speed + "x" : speed + "x") + ")");
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "speed change error", t);
                }
                resetControlsHideTimer();
            });
        }

        if (seekBar != null) {
            seekBar.setMax(1000);
            seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                @Override
                public void onProgressChanged(SeekBar sb, int progress, boolean fromUser) {
                    if (fromUser && player != null) {
                        try {
                            long dur = player.getDuration();
                            if (dur > 0) {
                                long target = (dur * progress) / 1000;
                                if (tvPosition != null) tvPosition.setText(formatTime(target));
                            }
                        } catch (Throwable ignored) { }
                    }
                }

                @Override
                public void onStartTrackingTouch(SeekBar sb) {
                    isUserSeeking = true;
                    handler.removeCallbacks(hideControlsRunnable);
                }

                @Override
                public void onStopTrackingTouch(SeekBar sb) {
                    if (player != null) {
                        try {
                            long dur = player.getDuration();
                            if (dur > 0) {
                                long target = (dur * sb.getProgress()) / 1000;
                                player.seekTo(target);
                            }
                        } catch (Throwable t) {
                            Log.w(TAG, "seek error", t);
                        }
                    }
                    isUserSeeking = false;
                    resetControlsHideTimer();
                }
            });

            // تمكين التحكم بشريط التقدم عبر أسهم الريموت (يمين/يسار). كان شريط التقدم
            // focusable فعلاً في XML لكن لا يوجد أي كود يربط تحريكه بالريموت بتشغيل الفيديو
            // الفعلي؛ ضبط progress بالمفاتيح لا يُطلق onStartTrackingTouch/onStopTrackingTouch
            // (خاصتان باللمس والسحب فقط)، فكان الشريط يتحرك بصرياً بلا أي تأثير حقيقي على التشغيل.
            seekBar.setOnKeyListener((v, keyCode, event) -> {
                if (event.getAction() != KeyEvent.ACTION_DOWN) return false;
                if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER
                        || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                    togglePlayPause();
                    resetControlsHideTimer();
                    return true;
                }
                if (keyCode != KeyEvent.KEYCODE_DPAD_LEFT && keyCode != KeyEvent.KEYCODE_DPAD_RIGHT) {
                    return false;
                }
                if (isLiveStream || player == null) return true; // استهلاك المفتاح فقط دون تنفيذ أي شيء
                remoteSeek(keyCode == KeyEvent.KEYCODE_DPAD_RIGHT, event.getRepeatCount());
                return true;
            });
        }

        setupFocusEffects();
    }

    // تأثير تركيز خفيف وموحّد لكل أزرار المشغل الدائرية بدل المربع الأخضر الافتراضي
    // ---------------------------------------------------------
    // بداية من Android O، يرسم النظام تلقائياً "توهيج تركيز افتراضي" (Default Focus Highlight)
    // فوق أي View قابل للتركيز باستخدام لون الواجهة الأساسي (colorAccent الأخضر #4caf50 هنا)،
    // وهو مستطيل شفاف يغطي حدود الـ View المستطيلة بالكامل بغض النظر عن شكلها الفعلي (دائري هنا)،
    // فيظهر كمربع أخضر بشع فوق الأزرار المستديرة. نعطّله ونستبدله بتكبير خفيف جداً للزر نفسه
    // (تحريك transform عبر RenderNode، مُسرَّع بالعتاد تماماً ودون أي تكلفة حسابية أو رسومية)
    // مع الاعتماد على توهج bg_circle_button/bg_pill_button الدائري الموجود أصلاً لحالة التركيز.
    private void setupFocusEffects() {
        View[] buttons = new View[] {
            btnBack, btnLock, btnMoment, btnMatchCenter, btnUnlockScreen, btnSettings, btnCloseSettings,
            btnPlayPause, btnRewind10, btnForward10, btnAspect, btnSpeed, btnNextItem,
            btnRestart, btnNextNow, btnNextCancel
        };
        for (View v : buttons) {
            if (v != null) Fx.setFocusScale(v, v == btnPlayPause ? 1.14f : 1.1f);
        }
        if (seekBar != null) {
            // التركيز على شريط الوقت يظهر بتكبير مقبضه وتوهجه، دون تكبير الشريط كله أو رسم إطار حوله
            Fx.setFocusScale(seekBar, 1f);
            Fx.noRing(seekBar);
        }
    }

    private void setupGestures() {
        gestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onSingleTapConfirmed(MotionEvent e) {
                // أثناء القفل: اللمسة تعيد إظهار زر فتح القفل مؤقتاً ولا تفعل شيئاً آخر
                if (isScreenLocked) { showUnlockButton(); return true; }
                if (settingsDrawerOverlay != null && settingsDrawerOverlay.getVisibility() == View.VISIBLE) {
                    closeSettingsDrawer();
                    return true;
                }
                if (controlsOverlay != null) {
                    if (controlsOverlay.getVisibility() == View.VISIBLE) {
                        hideControls();
                    } else {
                        showControls();
                    }
                }
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent e) {
                if (isScreenLocked) return true;
                int screenWidth = getResources().getDisplayMetrics().widthPixels;
                float x = e.getX();

                // البث المباشر لا يُقدَّم ولا يُؤخَّر: كانت اللمسة المزدوجة على الجانبين تقفز داخل
                // المخزون فتتأخر القناة أو تتوقف لتحمّل من جديد. الجانبان يُظهران الأزرار فقط.
                if (isLiveStream) {
                    if (x < screenWidth * 0.4f || x > screenWidth * 0.6f) showControls();
                    else togglePlayPause();
                    return true;
                }
                if (x < screenWidth * 0.4f) {
                    seekRelative(-10000);
                    showSeekFeedback("-10s");
                } else if (x > screenWidth * 0.6f) {
                    seekRelative(10000);
                    showSeekFeedback("+10s");
                } else {
                    togglePlayPause();
                }
                return true;
            }
        });

        View playerRoot = findViewById(R.id.player_root);
        if (playerRoot != null) {
            playerRoot.setOnTouchListener(new View.OnTouchListener() {
                private float startY = 0;
                private float startX = 0;
                private boolean isVerticalDrag = false;
                private boolean isVolumeGesture = false;

                @Override
                public boolean onTouch(View v, MotionEvent event) {
                    if (isScreenLocked || isTvDevice) {
                        // نستهلك الحدث دائماً: onTouchEvent تُرجع false عند ACTION_DOWN
                        // (onDown في SimpleOnGestureListener)، فيتوقف النظام عن تسليم بقية
                        // اللمسة لهذا العرض ولا تصل onSingleTapConfirmed أبداً — وكان أثره
                        // أن زر فتح القفل لا يعود للظهور عند لمس الشاشة بعد اختفائه.
                        gestureDetector.onTouchEvent(event);
                        return true;
                    }

                    if (gestureDetector.onTouchEvent(event)) {
                        return true;
                    }

                    int screenWidth = getResources().getDisplayMetrics().widthPixels;
                    int screenHeight = getResources().getDisplayMetrics().heightPixels;

                    switch (event.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            startY = event.getY();
                            startX = event.getX();
                            syncVolumeSlider(); // أزرار الهاتف ربما غيّرت الصوت منذ آخر سحبة
                            isVerticalDrag = false;
                            isVolumeGesture = startX > screenWidth * 0.5f;
                            break;

                        case MotionEvent.ACTION_MOVE:
                            float deltaY = startY - event.getY();
                            float deltaX = Math.abs(event.getX() - startX);

                            if (!isVerticalDrag && Math.abs(deltaY) > 30 && Math.abs(deltaY) > deltaX) {
                                isVerticalDrag = true;
                            }

                            if (isVerticalDrag) {
                                float percentDelta = deltaY / (screenHeight * 0.5f);
                                if (isVolumeGesture) {
                                    adjustVolume(percentDelta);
                                } else {
                                    adjustBrightness(percentDelta);
                                }
                                startY = event.getY();
                            }
                            break;

                        case MotionEvent.ACTION_UP:
                        case MotionEvent.ACTION_CANCEL:
                            // Sliders remain visible with controls overlay
                            break;
                    }
                    return true;
                }
            });
        }
    }

    private void adjustVolume(float delta) {
        if (isTvDevice || audioManager == null) return;
        try {
            // Smooth float-based volume tracking on every single pixel of touch
            currentVolumePercent = Math.max(0.0f, Math.min(1.0f, currentVolumePercent + delta));
            int target = Math.round(currentVolumePercent * maxVolume);
            int current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            if (target != current) {
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
            }
            updateVerticalSlider(layoutVolumeSlider, barVolumeFill, currentVolumePercent);
        } catch (Throwable t) {
            Log.w(TAG, "adjustVolume error", t);
        }
    }

    /** شريط الصوت يتبع صوت الجهاز الفعلي (أزرار الهاتف والسماعة تغيّره خارج المشغل). */
    private void syncVolumeSlider() {
        if (isTvDevice || audioManager == null) return;
        try {
            int cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            if (Math.round(currentVolumePercent * maxVolume) == cur) return;
            currentVolumePercent = cur / (float) Math.max(1, maxVolume);
            fillSlider(barVolumeFill, currentVolumePercent);
        } catch (Throwable ignored) { }
    }

    private void fillSlider(View fillBar, float percent) {
        if (fillBar == null) return;
        int totalHeightPx = (int) (170 * getResources().getDisplayMetrics().density);
        ViewGroup.LayoutParams lp = fillBar.getLayoutParams();
        lp.height = Math.max(4, (int) (totalHeightPx * percent));
        fillBar.setLayoutParams(lp);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            handler.postDelayed(this::syncVolumeSlider, 60);
        }
        return super.onKeyUp(keyCode, event);
    }

    private void adjustBrightness(float delta) {
        if (isTvDevice) return;
        try {
            currentBrightness = Math.max(0.05f, Math.min(1.0f, currentBrightness + delta));
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.screenBrightness = currentBrightness;
            getWindow().setAttributes(lp);

            updateVerticalSlider(layoutBrightnessSlider, barBrightnessFill, currentBrightness);
        } catch (Throwable t) {
            Log.w(TAG, "adjustBrightness error", t);
        }
    }

    private void updateVerticalSlider(View layout, View fillBar, float percent) {
        if (isTvDevice) {
            if (layout != null) layout.setVisibility(View.GONE);
            return;
        }
        try {
            handler.removeCallbacks(hideSlidersRunnable);
            if (layout != null) {
                layout.setVisibility(View.VISIBLE);
            }
            fillSlider(fillBar, percent);
        } catch (Throwable ignored) { }
    }

    private void showSeekFeedback(String text) {
        try {
            handler.removeCallbacks(hideSeekFeedbackRunnable);
            if (tvSeekFeedback != null) {
                tvSeekFeedback.setText(text);
                tvSeekFeedback.setVisibility(View.VISIBLE);
                handler.postDelayed(hideSeekFeedbackRunnable, 800);
            }
        } catch (Throwable ignored) { }
    }

    // يتتبّع ما إذا كان المستخدم قد أوقف التشغيل يدوياً (بالضغط على زر التشغيل/الإيقاف)،
    // للتفريق بينه وبين الإيقاف التلقائي المؤقت الذي يفرضه نظام أندرويد نفسه (onPause)
    // عند فقد النافذة تركيزها لحظياً أثناء انتقال الشاشة، دون أن يطلب المستخدم ذلك فعلياً.
    private boolean isUserPaused = false;

    private void togglePlayPause() {
        if (player == null) return;
        try {
            int st = player.getPlaybackState();
            // بعد خطأ يتوقف المشغل كلياً (IDLE) ولا يفعل play() شيئاً: زر التشغيل يصبح "أعد المحاولة"
            if (st == Player.STATE_IDLE && videoUrl != null) {
                if (switchPending) return; // الحلقة التالية ستُفتح وحدها بعد إغلاق السابقة
                retryNow();
                return;
            }
            // انتهى الفيلم: play() هنا لا يفعل شيئاً، فالزر يعيده من البداية
            if (st == Player.STATE_ENDED) {
                handler.removeCallbacks(nextCountdownRunnable);
                if (nextPanel != null) nextPanel.setVisibility(View.GONE);
                isUserPaused = false;
                if (isLiveStream) player.seekToDefaultPosition(); else player.seekTo(0);
                player.setPlayWhenReady(true);
                refreshPlayUi();
                return;
            }
            /*
             * نتبع رغبة المشاهد لا حالة العرض اللحظية: isPlaying() يكون false أثناء التحميل، فكانت ضغطة
             * «إيقاف» وقت التقطيع لا تفعل شيئاً، ثم يكمل الفيديو وحده.
             */
            if (wantsToPlay()) {
                player.pause();
                isUserPaused = true;
            } else {
                player.play();
                isUserPaused = false;
            }
        } catch (Throwable t) {
            Log.w(TAG, "togglePlayPause error", t);
        }
    }

    /** المشاهد يريد التشغيل، ولم يوقفه الجهاز مؤقتاً (مكالمة أو تطبيق آخر أخذ الصوت). */
    private boolean wantsToPlay() {
        return player != null && player.getPlayWhenReady()
                && player.getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE;
    }

    /** ما تعرضه أيقونة الزر: «إيقاف» لو المحتوى يعمل أو سيعمل وحده، و«تشغيل» لو توقف أو انتهى أو فشل. */
    private boolean showsPlaying() {
        if (player == null) return false;
        int st = player.getPlaybackState();
        if (st == Player.STATE_ENDED) return false;
        if (st == Player.STATE_IDLE && !switchPending && !reconnectPending) return false;
        return wantsToPlay();
    }

    /** إعادة المحاولة للمحتوى الحالي: زر التشغيل بعد فشل، أو رجوع الإنترنت بعد توقفنا عن المحاولة. */
    private void retryNow() {
        cancelReconnect();
        reconnectAttempts = 0;
        liveEndCount = 0;
        netFailed = false;
        vodExtTried = 0;
        isRetried = false;
        resumeChecked = false;
        resetPictureCheck();
        clearFailure();
        if (errorPolicy != null) errorPolicy.setOpened(false);
        isUserPaused = false;
        // كان يعمل في هذه الجلسة: يكمل من ثانيته نفسها (الموضع المحفوظ يتجاهل أول 30 ثانية وآخر 90)
        forcedStartMs = !isLiveStream && everReady ? Math.max(0, player.getCurrentPosition()) : -1;
        openCurrentItem();
    }

    /** تشغيل أو إيقاف صريح (أزرار الريموت والسماعة والمساعد الصوتي). */
    private void userPlay(boolean play) {
        if (player == null) return;
        int st = player.getPlaybackState();
        if (!play) {
            isUserPaused = true;
            player.pause();
        } else if (st == Player.STATE_IDLE || st == Player.STATE_ENDED) {
            togglePlayPause();
        } else {
            isUserPaused = false;
            player.play();
        }
        refreshPlayUi();
    }

    /** الشاشة ظاهرة (بين onStart و onStop، ومنها النافذة الصغيرة)، وفي المقدمة (بين onResume و onPause). */
    private boolean started = true, resumed = true;

    /** هل يجوز أن يشتغل الصوت الآن؟ كان الفتح المؤجل (مهلة تبديل القنوات) يشغّل الصوت بعد خروج المشاهد. */
    private boolean mayPlay() {
        return !isUserPaused && started && (resumed || isInPipNow() || inSplitScreen());
    }

    /** الشاشة المقسومة: أندرويد القديم يعتبر النافذة «موقوفة» وهي ظاهرة أمام المشاهد. */
    private boolean inSplitScreen() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInMultiWindowMode() && !isInPictureInPictureMode();
    }

    /** علامة التحميل وزر التشغيل وأيقونته: من حالة المشغل الفعلية، في مكان واحد. */
    private void refreshPlayUi() {
        if (player == null) return;
        int st = player.getPlaybackState();
        // مهلة تبديل الحلقة أو انتظار إعادة الاتصال: المشغل متوقف (IDLE) لكنه سيكمل وحده، فالعلامة تبقى
        boolean waiting = st == Player.STATE_BUFFERING
                || (st == Player.STATE_IDLE && (switchPending || reconnectPending));
        if (pbBuffering != null) pbBuffering.setVisibility(waiting ? View.VISIBLE : View.GONE);
        if (st != Player.STATE_BUFFERING && tvBufferNote != null) tvBufferNote.setVisibility(View.GONE);
        if (btnPlayPause != null) {
            // بالريموت يبقى الزر في مكانه شفافاً: إخفاؤه كان يرمي التركيز على زر آخر مع كل تحميل
            boolean remote = isTvDevice || usingRemote;
            btnPlayPause.setVisibility(waiting && !remote ? View.INVISIBLE : View.VISIBLE);
            btnPlayPause.setAlpha(waiting && remote ? 0f : 1f);
            btnPlayPause.setImageResource(showsPlaying() ? R.drawable.ic_player_pause : R.drawable.ic_player_play);
            btnPlayPause.setColorFilter(Color.WHITE);
        }
        updateMediaSession();
        if (isInPipNow()) updatePipActions(false);
    }

    private void seekRelative(long deltaMs) {
        if (player != null) {
            try {
                long dur = player.getDuration();
                long cur = player.getCurrentPosition();
                long target = (dur > 0) ? Math.min(dur, Math.max(0, cur + deltaMs)) : Math.max(0, cur + deltaMs);
                player.seekTo(target);
            } catch (Throwable t) {
                Log.w(TAG, "seekRelative error", t);
            }
        }
    }

    // تجميع (Debounce) طلبات التقديم/التأخير المتكررة من الريموت: الضغط المطوَّل على السهم
    // يرسل عشرات ضغطات onKeyDown في الثانية، وكل استدعاء مباشر لـ player.seekTo() على جهاز
    // ضعيف يفرض إعادة تموضع فك الترميز (قد يُجمِّد الصورة لحظياً)، فيتراكم التقطيع مع الاستمرار
    // بالضغط. الآن تتجمّع كل الضغطات المتتالية في فرق زمني واحد، ويُنفَّذ seekTo() الفعلي مرة
    // واحدة فقط بعد توقف قصير عن الضغط، مع تحديث فوري للنص وشريط التقدم كتغذية راجعة بصرية.
    private long pendingSeekDeltaMs = 0;
    private final Runnable seekDebounceRunnable = () -> {
        long delta = pendingSeekDeltaMs;
        pendingSeekDeltaMs = 0;
        if (delta != 0) {
            seekRelative(delta);
        }
    };

    private void seekRelativeDebounced(long deltaMs) {
        if (player == null) return;
        pendingSeekDeltaMs += deltaMs;
        handler.removeCallbacks(seekDebounceRunnable);
        handler.postDelayed(seekDebounceRunnable, 220);

        try {
            long dur = player.getDuration();
            long cur = player.getCurrentPosition();
            long shown = Math.max(0, cur + pendingSeekDeltaMs);
            if (dur > 0) {
                shown = Math.min(dur, shown);
                if (seekBar != null) {
                    int progress = (int) Math.min(1000, Math.max(0, (shown * 1000) / dur));
                    seekBar.setProgress(progress);
                }
            }
            if (tvPosition != null) tvPosition.setText(formatTime(shown));
        } catch (Throwable ignored) { }
    }

    /** إخفاء زر فتح القفل بعد ثوانٍ، فلا يبقى معلّقاً فوق الفيديو طوال المشاهدة. */
    private final Runnable hideUnlockRunnable = new Runnable() {
        @Override
        public void run() {
            if (btnUnlockScreen != null && isScreenLocked) btnUnlockScreen.setVisibility(View.GONE);
        }
    };

    private void lockControls() {
        isScreenLocked = true;
        hideControls();
        showUnlockButton();
        com.almezo.servers.nat.Ui.toast(this, "تم قفل الشاشة");
    }

    /**
     * إظهار زر فتح القفل مؤقتاً (3 ثوانٍ). كان يظهر عند القفل ويبقى إلى الأبد فوق الفيديو،
     * وهو ما يناقض الغرض من القفل أصلاً. أي لمسة على الشاشة أثناء القفل تعيده للظهور.
     */
    private void showUnlockButton() {
        if (btnUnlockScreen == null) return;
        btnUnlockScreen.setVisibility(View.VISIBLE);
        handler.removeCallbacks(hideUnlockRunnable);
        handler.postDelayed(hideUnlockRunnable, 3000);
    }

    private void unlockControls() {
        isScreenLocked = false;
        handler.removeCallbacks(hideUnlockRunnable);
        if (btnUnlockScreen != null) {
            btnUnlockScreen.setVisibility(View.GONE);
        }
        showControls();
        com.almezo.servers.nat.Ui.toast(this, "تم فتح قفل الشاشة");
    }

    // ==========================================
    // SETTINGS DRAWER (Matching Image 4 Exactly)
    // ==========================================
    private void openSettingsDrawer() {
        if (settingsDrawerOverlay != null) {
            populateSettingsTracks();
            populateWatchMode();
            populateSleepTimer();
            settingsDrawerOverlay.setVisibility(View.VISIBLE);
            handler.removeCallbacks(hideControlsRunnable);
            if (btnCloseSettings != null) {
                btnCloseSettings.requestFocus();
            }
        }
    }

    private void populateSleepTimer() {
        RadioGroup g = findViewById(R.id.rg_sleep_timer);
        if (g == null) return;
        g.removeAllViews();
        android.widget.TextView title = findViewById(R.id.tv_sleep_title);
        long left = sleepAtMs > 0 ? sleepAtMs - System.currentTimeMillis() : 0;
        if (title != null) title.setText(left > 0 ? tr("مؤقت النوم (يتبقى " + Ui.arMinutes(left / 1000) + ")", "Sleep timer (" + Ui.arMinutes(left / 1000) + " left)") : tr("مؤقت النوم", "Sleep timer"));
        int[] opts = {0, 30, 60, 90, 120};
        for (int m : opts) {
            final int mins = m;
            boolean checked = (sleepAtMs <= 0 && m == 0) || (sleepAtMs > 0 && m == sleepMinutes);
            addRadioButton(g, m == 0 ? tr("إيقاف", "Off") : (m == 60 ? tr("ساعة", "1 hour") : (m == 120 ? tr("ساعتان", "2 hours") : m + tr(" دقيقة", " minutes"))), checked, (b, isChecked) -> {
                if (!isChecked) return;
                setSleepTimer(mins);
            });
        }
    }

    private void setSleepTimer(int minutes) {
        handler.removeCallbacks(sleepTick);
        sleepMinutes = minutes;
        sleepAtMs = minutes > 0 ? System.currentTimeMillis() + minutes * 60_000L : 0L;
        if (minutes > 0) {
            com.almezo.servers.nat.Ui.toast(this, tr("سيتوقف المشغل بعد " + (minutes == 60 ? "ساعة" : minutes == 120 ? "ساعتين" : minutes + " دقيقة"),
                    "The player will stop in " + (minutes == 60 ? "1 hour" : minutes == 120 ? "2 hours" : minutes + " minutes")), true);
            handler.postDelayed(sleepTick, 30_000L);
        } else {
            com.almezo.servers.nat.Ui.toast(this, "تم إيقاف مؤقت النوم");
        }
    }

    /** يُفحص كل 30 ثانية: تنبيه قبل دقيقة، ثم إيقاف التشغيل وإغلاق المشغل. */
    private void checkSleepTimer() {
        if (sleepAtMs <= 0 || isFinishing()) return;
        long left = sleepAtMs - System.currentTimeMillis();
        if (left <= 0) {
            sleepAtMs = 0L;
            sleepMinutes = 0;
            try { if (player != null) player.pause(); } catch (Throwable ignored) { }
            savePosition();
            com.almezo.servers.nat.Ui.toast(this, "تم إيقاف المشغل (مؤقت النوم) 🌙");
            finish();
            return;
        }
        if (left <= 60_000L && left > 30_000L) {
            com.almezo.servers.nat.Ui.toast(this, "سيتوقف المشغل خلال دقيقة (مؤقت النوم)");
        }
        handler.postDelayed(sleepTick, Math.min(30_000L, Math.max(1_000L, left)));
    }

    private void closeSettingsDrawer() {
        if (settingsDrawerOverlay != null) {
            settingsDrawerOverlay.setVisibility(View.GONE);
            resetControlsHideTimer();
            if (failVisible()) {
                if (isTvDevice || usingRemote) failPanel.focus();
            } else if (btnSettings != null) {
                btnSettings.requestFocus();
            }
        }
    }


    /**
     * أسماء المسارات كما يفهمها المشاهد. كانت تقنية بالإنجليزية ("1, AUDIO, mp4a, N/A, 48000, und")
     * فلا يعرف العميل أي خيار هو العربي أو الإنجليزي أو الأعلى جودة.
     */
    private static String videoQualityLabel(Format f, int index) {
        if (f.height > 0) {
            String q = f.height >= 2160 ? "4K" : f.height >= 1080 ? "1080p (FHD)" : f.height >= 720 ? "720p (HD)" : f.height + "p";
            return "الجودة " + q;
        }
        return "الجودة " + index;
    }

    private static String audioLabel(Format f, int index) {
        String name = f.label != null && !f.label.trim().isEmpty() ? f.label
                : (f.language != null ? languageName(f.language) : "الصوت " + index);
        if (f.channelCount >= 6) name += " (5.1)";
        else if (f.channelCount == 2) name += " (ستيريو)";
        return name;
    }

    private static String languageName(String code) {
        if (code == null || code.isEmpty() || "und".equalsIgnoreCase(code)) return "غير محددة";
        try {
            String n = new Locale(code).getDisplayLanguage(new Locale("ar"));
            return n == null || n.isEmpty() || n.equalsIgnoreCase(code) ? code : n;
        } catch (Throwable t) {
            return code;
        }
    }

    private static String trackLanguage(Format f) {
        return f == null || f.language == null || f.language.isEmpty() || "und".equalsIgnoreCase(f.language) ? null : f.language;
    }

    /** لغة الصوت والترجمة التي اختارها المشاهد آخر مرة: كانت تضيع مع كل حلقة فيختارها من جديد. */
    private void applyTrackPrefs() {
        if (player == null || store == null) return;
        try {
            String audio = store.getString("player_audio_lang", ""), sub = store.getString("player_sub_lang", "");
            if (audio.isEmpty() && sub.isEmpty()) return;
            TrackSelectionParameters.Builder b = player.getTrackSelectionParameters().buildUpon();
            if (!audio.isEmpty()) b.setPreferredAudioLanguage(audio);
            if ("off".equals(sub)) b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
            else if (!sub.isEmpty()) b.setPreferredTextLanguage(sub);
            player.setTrackSelectionParameters(b.build());
        } catch (Throwable t) {
            Log.w(TAG, "track prefs", t);
        }
    }

    private void populateSettingsTracks() {
        if (player == null) return;
        try {
            Tracks tracks = player.getCurrentTracks();

            // 1. VIDEO TRACKS
            if (rgVideoTracks != null) {
                rgVideoTracks.removeAllViews();
                /*
                 * "تلقائي": المحرك يختار الجودة حسب سرعة النت (لو القناة فيها أكثر من جودة). كان اختيار
                 * جودة بعينها يثبّتها ولا يوجد طريق للرجوع للتلقائي إلا بإعادة فتح المشغل.
                 */
                TrackSelectionParameters cur = player.getTrackSelectionParameters();
                boolean videoOff = cur.disabledTrackTypes.contains(C.TRACK_TYPE_VIDEO);
                boolean pinned = false;
                for (TrackSelectionOverride o : cur.overrides.values()) {
                    if (o.getType() == C.TRACK_TYPE_VIDEO) { pinned = true; break; }
                }
                final boolean autoVideo = !videoOff && !pinned;
                addRadioButton(rgVideoTracks, "تلقائي (حسب سرعة الإنترنت)", autoVideo, (buttonView, isChecked) -> {
                    if (isChecked) {
                        TrackSelectionParameters params = player.getTrackSelectionParameters()
                                .buildUpon()
                                .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
                                .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                                .build();
                        player.setTrackSelectionParameters(params);
                    }
                });
                addRadioButton(rgVideoTracks, "بدون صورة", videoOff, (buttonView, isChecked) -> {
                    if (isChecked) {
                        TrackSelectionParameters params = player.getTrackSelectionParameters()
                                .buildUpon()
                                .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true)
                                .build();
                        player.setTrackSelectionParameters(params);
                    }
                });

                int videoIndex = 0;
                for (Tracks.Group group : tracks.getGroups()) {
                    if (group.getType() == C.TRACK_TYPE_VIDEO) {
                        TrackGroup tg = group.getMediaTrackGroup();
                        for (int i = 0; i < tg.length; i++) {
                            Format f = tg.getFormat(i);
                            String res = (f.width > 0 && f.height > 0) ? (f.width + " x " + f.height) : "Default";
                            String codec = f.sampleMimeType != null ? f.sampleMimeType.replace("video/", "") : "h264";
                            String label = videoQualityLabel(f, videoIndex);
                            // في الوضع التلقائي لا تُعلَّم جودة بعينها (الاختيار الواحد في المجموعة هو "تلقائي")
                            boolean isSelected = !autoVideo && !videoOff && group.isTrackSelected(i);

                            final int finalIndex = i;
                            final TrackGroup finalTg = tg;
                            addRadioButton(rgVideoTracks, label, isSelected, (buttonView, isChecked) -> {
                                if (isChecked) {
                                    TrackSelectionParameters params = player.getTrackSelectionParameters()
                                            .buildUpon()
                                            .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
                                            .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                                            .addOverride(new TrackSelectionOverride(finalTg, finalIndex))
                                            .build();
                                    player.setTrackSelectionParameters(params);
                                }
                            });
                            videoIndex++;
                        }
                    }
                }
                // جودة وحدة: نوضح إن "تلقائي" ما يقدرش يخفف الاستهلاك في هذي القناة
                if (videoIndex == 1) {
                    android.widget.TextView note = new android.widget.TextView(this);
                    note.setText(tr("جودة واحدة ثابتة من السيرفر", "One fixed quality from the server"));
                    note.setTextColor(0xFF9CA3AF);
                    note.setTextSize(12f);
                    note.setPadding(12, 4, 12, 6);
                    rgVideoTracks.addView(note);
                }
            }

            // 2. AUDIO TRACKS
            if (rgAudioTracks != null) {
                rgAudioTracks.removeAllViews();
                final boolean audioOff = audioTurnedOff();
                addRadioButton(rgAudioTracks, "كتم الصوت", audioOff, (buttonView, isChecked) -> {
                    if (isChecked) {
                        TrackSelectionParameters params = player.getTrackSelectionParameters()
                                .buildUpon()
                                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                                .build();
                        player.setTrackSelectionParameters(params);
                    }
                });

                int audioIndex = 1;
                for (Tracks.Group group : tracks.getGroups()) {
                    if (group.getType() == C.TRACK_TYPE_AUDIO) {
                        TrackGroup tg = group.getMediaTrackGroup();
                        for (int i = 0; i < tg.length; i++) {
                            Format f = tg.getFormat(i);
                            String codec = f.sampleMimeType != null ? f.sampleMimeType.replace("audio/", "") : "aac";
                            String lang = f.language != null ? f.language : "und";
                            String sampleRate = f.sampleRate > 0 ? (f.sampleRate + " Hz") : "48000 Hz";
                            String label = audioLabel(f, audioIndex);
                            boolean isSelected = !audioOff && group.isTrackSelected(i);
                            final String trackLang = trackLanguage(f);

                            final int finalIndex = i;
                            final TrackGroup finalTg = tg;
                            addRadioButton(rgAudioTracks, label, isSelected, (buttonView, isChecked) -> {
                                if (isChecked) {
                                    TrackSelectionParameters params = player.getTrackSelectionParameters()
                                            .buildUpon()
                                            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
                                            .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
                                            .addOverride(new TrackSelectionOverride(finalTg, finalIndex))
                                            .setPreferredAudioLanguage(trackLang)
                                            .build();
                                    player.setTrackSelectionParameters(params);
                                    // الحلقة التالية والفيلم القادم يبدآن باللغة نفسها إن وُجدت
                                    if (store != null) store.putString("player_audio_lang", trackLang == null ? "" : trackLang);
                                }
                            });
                            audioIndex++;
                        }
                    }
                }
            }

            // 3. SUBTITLE TRACKS
            if (rgSubtitleTracks != null) {
                rgSubtitleTracks.removeAllViews();
                int subCount = 0;
                final boolean textOff = player.getTrackSelectionParameters().disabledTrackTypes.contains(C.TRACK_TYPE_TEXT);
                boolean anySub = false;

                for (Tracks.Group group : tracks.getGroups()) {
                    if (group.getType() == C.TRACK_TYPE_TEXT) {
                        TrackGroup tg = group.getMediaTrackGroup();
                        for (int i = 0; i < tg.length; i++) {
                            Format f = tg.getFormat(i);
                            String label = f.label != null && !f.label.trim().isEmpty() ? f.label
                                    : (f.language != null ? languageName(f.language) : ("ترجمة " + (subCount + 1)));
                            boolean isSelected = !textOff && group.isTrackSelected(i);
                            if (isSelected) anySub = true;
                            final String trackLang = trackLanguage(f);

                            final int finalIndex = i;
                            final TrackGroup finalTg = tg;
                            addRadioButton(rgSubtitleTracks, label, isSelected, (buttonView, isChecked) -> {
                                if (isChecked) {
                                    TrackSelectionParameters params = player.getTrackSelectionParameters()
                                            .buildUpon()
                                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                                            .addOverride(new TrackSelectionOverride(finalTg, finalIndex))
                                            .setPreferredTextLanguage(trackLang)
                                            .build();
                                    player.setTrackSelectionParameters(params);
                                    if (store != null) store.putString("player_sub_lang", trackLang == null ? "" : trackLang);
                                }
                            });
                            subCount++;
                        }
                    }
                }

                if (subCount == 0) {
                    if (tvNoSubtitles != null) tvNoSubtitles.setVisibility(View.VISIBLE);
                } else {
                    if (tvNoSubtitles != null) tvNoSubtitles.setVisibility(View.GONE);
                    addRadioButton(rgSubtitleTracks, "بدون ترجمة", !anySub, (buttonView, isChecked) -> {
                        if (isChecked) {
                            TrackSelectionParameters params = player.getTrackSelectionParameters()
                                    .buildUpon()
                                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                    .build();
                            player.setTrackSelectionParameters(params);
                            if (store != null) store.putString("player_sub_lang", "off");
                        }
                    });
                }
            }
        } catch (Throwable t) {
            Log.e(TAG, "populateSettingsTracks error", t);
        }
    }

    /*
     * وضع الإنترنت الضعيف لهذي المشاهدة بس: ما يتحفظش. كل فتحة جديدة للمشغل تبدا بالوضع العادي (تبديل
     * القنوات والحلقات داخل نفس المشغل يحافظ عليه)، باش المشترك ما يبقاش طول عمره متأخر عن المباشر
     * لأنه فعّله مرة وحدة في يوم النت فيه ضعيف. وكمان لو النت استقر 10 دقائق كاملة (بلا تقطيع وبلا
     * تبطيء) نرجعوه للعادي وحدنا ونقولوله، مرة وحدة في الجلسة، وبزر يرجّعه لو يبي.
     */
    private boolean weakSession;
    private long weakSince;
    private long weakLastTroubleAt;
    private boolean weakAutoRevertDone;
    private boolean autoReverting;
    private static final long WEAK_AUTO_REVERT_MS = 10 * 60_000L;

    private boolean isWeakMode() {
        return weakSession;
    }

    private void setWeakMode(boolean on) {
        weakSession = on;
        long now = android.os.SystemClock.elapsedRealtime();
        weakSince = on ? now : 0L;
        weakLastTroubleAt = on ? now : 0L;
        if (loadControl != null) loadControl.setWeak(on);
        if (rgWatchMode != null && settingsDrawerOverlay != null && settingsDrawerOverlay.getVisibility() == View.VISIBLE) {
            try { populateWatchMode(); } catch (Throwable ignored) { }
        }
        planRatio = -1f;
        planTargetS = 0;
        planFrozen = false;
        planStep = 0;
        planOkSince = 0;
        if (loadControl != null) { loadControl.setPlanNeedMs(0); loadControl.setDiskAheadMs(0); loadControl.setDiskMode(false); }
        // المباشر: الوضع الضعيف بالبث المتواصل والعادي بـ m3u8، فالتبديل يحتاج فتح الرابط من جديد
        String want = liveUrlForMode(videoUrl);
        if (player != null && want != null && !want.equals(videoUrl)) { reopenForMode(want); return; }
        // الأفلام والحلقات: التنزيل المسبق يشتغل/يوقف بفتح الرابط من جديد من نفس الدقيقة. الرجوع التلقائي
        // للعادي (النت استقر) ما يوقفوش: الفتح من جديد يرمي اللي نزل على الجهاز، وهو ما يضرش في العادي
        boolean ra = readAheadWanted();
        if (autoReverting && !on) return;
        if (readAhead != null && ra != readAhead.isEnabled()) {
            readAhead.setEnabled(ra);
            if (!ra) readAhead.reset(); // اتصال المحرك يتسكّر قبل ما المشغل يفتح اتصاله المباشر
            if (player != null && everReady) reopenVodHere();
        }
    }

    /** التنزيل المسبق: أفلام وحلقات من السيرفر في الوضع الضعيف بس (الملفات المنزّلة والمباشر لا). */
    private boolean readAheadWanted() {
        return isWeakMode() && !isLiveStream && videoUrl != null && videoUrl.startsWith("http");
    }

    /** نفتحوا الفيلم/الحلقة من جديد من نفس الدقيقة (اتصال واحد: نسكّروا القديم ونستنوا مهلة الإغلاق). */
    private void reopenVodHere() {
        // تبديل ثانٍ قبل اكتمال الأول: المشغل فارغ الآن وموضعه صفر، فنُبقي الدقيقة الأصلية
        final long at = pendingVodPos >= 0 ? pendingVodPos : Math.max(0, player.getCurrentPosition());
        savePosition();
        cancelReconnect();
        handler.removeCallbacks(openPendingItem);
        handler.removeCallbacks(reopenVodRunnable);
        pendingVodPos = at;
        try {
            player.stop();
            player.clearMediaItems();
        } catch (Throwable t) {
            Log.w(TAG, "reopenVodHere stop error", t);
        }
        setAutoSlow(false);
        android.util.Log.d("MZNET", "vod reopen readAhead=" + (readAhead != null && readAhead.isEnabled()) + " at " + at);
        switchPending = true;
        refreshPlayUi();
        handler.postDelayed(reopenVodRunnable, SWITCH_GAP_MS);
    }

    /** موضع الفيلم بين إغلاقه وفتحه من جديد (تبديل وضع المشاهدة)، أو -1. */
    private long pendingVodPos = -1;
    private final Runnable reopenVodRunnable = this::openVodAtPendingPos;

    private void openVodAtPendingPos() {
        if (deferIfHidden(reopenVodRunnable)) return;
        final long at = Math.max(0, pendingVodPos);
        pendingVodPos = -1;
        switchPending = false;
        if (player == null || isFinishing() || videoUrl == null) return;
        try {
            player.setMediaItem(buildMediaItem(videoUrl), at);
            player.prepare();
            player.setPlayWhenReady(mayPlay()); // كان موقوفاً: يبقى موقوفاً على اللقطة نفسها
        } catch (Throwable t) {
            Log.w(TAG, "reopenVodHere open error", t);
        }
    }

    /** فتح مؤجل حان موعده والمشغل مخفي: يُفتح عند الرجوع، لا من خلفية الجهاز. */
    private Runnable openOnReturn;

    private boolean deferIfHidden(Runnable open) {
        if (started) return false;
        openOnReturn = open;
        return true;
    }

    /** رابط المباشر حسب الوضع: الضعيف = .ts (لو السيرفر يقبله)، العادي = صيغة الرابط الأصلي (m3u8 غالباً). */
    private String liveUrlForMode(String url) {
        if (url == null || !isLiveStream || !url.startsWith("http")) return url;
        // الاشتراك يسمح بصيغة واحدة: تُطلب هي مهما كان الرابط الذي وصل للمشغل
        if (!liveOnly.isEmpty()) return liveFormat(url, "ts".equals(liveOnly));
        String own = originalUrl != null ? originalUrl : url;
        return liveFormat(url, isWeakMode() && !tsRefused || own.endsWith(".ts") != liveAlt);
    }

    /** رابط القناة نفسها بالصيغة المطلوبة. رابط بلا هاتين الصيغتين يبقى كما هو. */
    private static String liveFormat(String url, boolean ts) {
        if (ts && url.endsWith(".m3u8")) return url.substring(0, url.length() - 5) + ".ts";
        if (!ts && url.endsWith(".ts")) return url.substring(0, url.length() - 3) + ".m3u8";
        return url;
    }

    /** انتهت تجربة هذه القناة بلا نجاح: رفض .ts فيها كان لعطل القناة نفسها، فيبقى الوضع الضعيف على صيغته للبقية. */
    private void endTsTrial() {
        if (tsTrial) tsRefused = false;
        tsTrial = false;
    }

    /** نسكّروا الرابط الحالي ونفتحوا رابط الوضع الجديد بعد مهلة (بلا اتصالين في نفس اللحظة). */
    private void reopenForMode(String url) {
        cancelReconnect();
        handler.removeCallbacks(openPendingItem);
        try {
            player.stop();
            player.clearMediaItems();
        } catch (Throwable t) {
            Log.w(TAG, "reopenForMode stop error", t);
        }
        setAutoSlow(false);
        videoUrl = url;
        everReady = false;
        lastGoodUrl = null;
        isRetried = false;
        reconnectAttempts = 0;
        android.util.Log.d("MZNET", "mode reopen -> " + (url.endsWith(".ts") ? "ts" : "m3u8"));
        switchPending = true;
        refreshPlayUi();
        handler.postDelayed(openPendingItem, MODE_SWITCH_GAP_MS);
    }

    /** النت استقر 10 دقائق في الوضع الضعيف: نرجعوا للعادي (مرة وحدة في الجلسة). */
    private void maybeAutoRevertWeak(boolean playingReady) {
        if (!weakSession || weakAutoRevertDone) return;
        // المباشر ما يرجعش للعادي وحده: الرجوع يرمي الاحتياطي كله ويفتح الرابط من جديد، والوضع هذا
        // اختاره المشترك باش القناة تمشي بلا تقطيع (يرجع عادي لما يطلع من المشغل أو بإيده)
        if (isLiveStream) return;
        long now = android.os.SystemClock.elapsedRealtime();
        // آخر لحظة مشكلة فعلية (تقطيع أو تبطيء): العشر دقائق تُحسب منها هي. كان أي تقطيع داخل آخر
        // عشر دقائق يعيد العدّ كل ثانية، فيصير الانتظار الفعلي حتى عشرين دقيقة. ويُسجَّل قبل شرط
        // «التشغيل جاهز» لأن التقطيع نفسه يحدث والمشغل غير جاهز.
        if (autoSlow || connHealth.stallingNow()) weakLastTroubleAt = now;
        if (!playingReady) return;
        if (now - weakSince < WEAK_AUTO_REVERT_MS || now - weakLastTroubleAt < WEAK_AUTO_REVERT_MS) return;
        weakAutoRevertDone = true;
        autoReverting = true;
        try { setWeakMode(false); } finally { autoReverting = false; }
        android.util.Log.d("MZNET", "weak auto-revert");
        if (reportChip != null && reportChip.getVisibility() == View.VISIBLE) return;
        showActionChip("✅  استقر الإنترنت — أعدناك إلى الوضع العادي. اضغط هنا إن أردت العودة إلى وضع الإنترنت الضعيف",
                new int[]{0xF216A34A, 0xF2166534}, () -> setWeakMode(true));
    }

    private void populateWatchMode() {
        if (rgWatchMode == null) return;
        rgWatchMode.removeAllViews();
        boolean weak = isWeakMode();
        addRadioButton(rgWatchMode, "عادي — مناسب للمشاهدة اليومية", !weak, (b, isChecked) -> {
            if (isChecked && isWeakMode()) setWeakMode(false);
        });
        // الأفلام والحلقات ما فيهاش "مباشر": الفرق الوحيد عندها انتظار أطول قبل التشغيل وبعد التقطيع
        addRadioButton(rgWatchMode, isLiveStream ? "إنترنت ضعيف — مخزون احتياطي كبير لتعمل القناة دون تقطيع (متأخرة عن البث المباشر)"
                : "إنترنت ضعيف — يجمع مخزونًا احتياطيًا على الجهاز ويستمر دون توقف قدر الإمكان", weak, (b, isChecked) -> {
            if (isChecked && !isWeakMode()) setWeakMode(true);
        });
    }

    /**
     * يُفحص كل ثانية. وقفة وحدة أو نت ضعف شوية ورجع: ما نقولوش شي. تقطيع مستمر ومزعج (3 مرات في
     * دقيقتين، أو وقفتين طولهم مع بعض 10 ثواني فأكثر): نقترح الوضع الضعيف، ولو استمر نرجع نقترحه
     * بعد 3 ثم 6 ثم 10 دقائق (بدون فرض). ولو الوضع الضعيف شغال والقناة نفسها أكبر من النت على طول،
     * نقولوها بصراحة: جرّب نسخة أقل جودة.
     */
    private void maybeSuggestWeakMode() {
        if (!everReady || player == null || failVisible()) return;
        if (videoUrl == null || videoUrl.startsWith("file:")) return;
        if (reportChip != null && reportChip.getVisibility() == View.VISIBLE) return;
        long now = android.os.SystemClock.elapsedRealtime();
        if (!isWeakMode()) {
            int stalls = connHealth.stallsWithin(120_000);
            boolean bad = stalls >= 3 || (stalls >= 2 && connHealth.stalledMsWithin(120_000) >= 10_000);
            if (!bad) return;
            long cool = SUGGEST_COOLDOWN_MS[Math.min(weakSuggestCount, SUGGEST_COOLDOWN_MS.length - 1)];
            if (weakSuggestCount > 0 && now - weakSuggestAt < cool) return;
            weakSuggestAt = now;
            weakSuggestCount++;
            android.util.Log.d("MZNET", "suggest weak #" + weakSuggestCount);
            showActionChip("📶  هل يتقطع البث؟ اضغط هنا لتفعيل وضع الإنترنت الضعيف",
                    new int[]{0xF20EA5E9, 0xF20369A1}, () -> {
                        setWeakMode(true);
                        com.almezo.servers.nat.Ui.toast(this, "تم تفعيل وضع الإنترنت الضعيف لهذه المشاهدة — يعود إلى الوضع العادي تلقائيًا عند الخروج من المشغل", true);
                    });
        } else if (isLiveStream) {
            /*
             * النت أبطأ من القناة نفسها حتى بعد الوضع الضعيف: الحل الجذري نسخة أخف من نفس القناة (SD بدل HD)
             * لو السيرفر فيه. نحوّلوا وحدنا (اتصال واحد، نفس تبديل القناة العادي) ونقولوها بزر يرجّع للأصلية.
             */
            float r = planRatio >= 0 ? planRatio : connHealth.arrivalRatio();
            long inWeak = weakSince > 0 ? now - weakSince : 0;
            boolean slowerThanChannel = inWeak >= 45_000 && r >= 0
                    && (r < 0.88f || (r < 0.97f && connHealth.stallsWithin(Math.min(5 * 60_000L, inWeak)) >= 2));
            if (!slowerThanChannel) return;
            if (lighterSwitchAt > 0 && now - lighterSwitchAt < 3 * 60_000L) return;
            String curTitle = currentTitle();
            int idx = lighterRefused.contains(ChannelQuality.base(curTitle)) ? -1 : lighterSibling();
            if (idx >= 0) {
                final int back = PlayQueue.index();
                final String fromTitle = curTitle;
                lighterSwitchAt = now;
                java.util.List<PlayQueue.Entry> list = PlayQueue.entries();
                String toTitle = list.get(idx).title;
                android.util.Log.d("MZNET", "lighter copy " + fromTitle + " -> " + toTitle + " r=" + r);
                playIndex(idx);
                showActionChip(tr("📉  اتصالك لا يكفي لجودة هذه القناة، فحوّلناك إلى نسخة أخف منها (" + toTitle + ") لتعمل دون تقطيع. اضغط هنا إن أردت العودة إلى الأصلية",
                        "📉  Your connection is not enough for this channel's quality, so we switched you to a lighter copy (" + toTitle + ") so it plays without cuts. Tap here to go back to the original"),
                        new int[]{0xF20EA5E9, 0xF20369A1}, () -> {
                            lighterRefused.add(ChannelQuality.base(fromTitle));
                            playIndex(back);
                        });
                return;
            }
            if (slowNetHintAt > 0 && now - slowNetHintAt < 10 * 60_000L) return;
            slowNetHintAt = now;
            android.util.Log.d("MZNET", "hint slower than channel");
            showActionChip(tr("📶  سرعة اتصالك نحو ⁦" + pct5(r) + "%⁩ فقط مما تحتاجه هذه القناة. يجمع المشغل مخزونًا ويبطئ قليلًا ليقلل التوقفات، وأفضل حل أن تختار نسخة أقل جودة منها (SD) إن وُجدت في القائمة",
                    "📶  Your connection is only about ⁦" + pct5(r) + "%⁩ of what this channel needs. The player builds a buffer and slows down a little to reduce stops; the best fix is to choose a lower-quality copy (SD) if the list has one"),
                    new int[]{0xF2F59E0B, 0xF2B45309}, () -> { });
        } else if (readAheadActive() && planRatio >= 0 && planRatio < 0.5f && everReady
                && (lowNetDownloadHintAt == 0 || now - lowNetDownloadHintAt > 30 * 60_000L)) {
            // الفيلم أكبر من النت بزاف (أقل من النص): الصراحة أحسن، نقترحوا التنزيل
            lowNetDownloadHintAt = now;
            String what = videoUrl != null && videoUrl.contains("/series/") ? "الحلقة" : "الفيلم";
            showActionChip(tr("📶  سرعة اتصالك نحو ⁦" + pct5(planRatio) + "%⁩ فقط مما يحتاجه " + what + "، لذا سيتوقف كل فترة ليجمع مخزونًا. الأفضل أن تنزّله من زر التنزيل وتشاهده بعد اكتمال تنزيله",
                    "📶  Your connection is only about ⁦" + pct5(planRatio) + "%⁩ of what " + ("الحلقة".equals(what) ? "the episode" : "the movie") + " needs, so it will stop now and then to build a buffer. Better: download it with the download button and watch it when the download finishes"),
                    new int[]{0xF2F59E0B, 0xF2B45309}, () -> { });
        }
    }

    // ---- النسخة الأخف من نفس القناة ----
    private static long lighterSwitchAt;
    /** قنوات رجّعها المشترك للأصلية بنفسه: ما نحوّلوهاش وحدنا مرة ثانية في الجلسة. */
    private static final java.util.HashSet<String> lighterRefused = new java.util.HashSet<>();

    /** أقرب نسخة أقل جودة من القناة الحالية في نفس القائمة، أو -1. */
    private int lighterSibling() {
        java.util.List<PlayQueue.Entry> list = PlayQueue.entries();
        int cur = PlayQueue.index();
        if (list == null || cur < 0 || cur >= list.size()) return -1;
        String title = list.get(cur).title;
        String base = ChannelQuality.base(title);
        if (base.length() < 3) return -1;
        int rank = ChannelQuality.rank(title);
        boolean curHevc = ChannelQuality.hevc(title);
        int best = -1, bestRank = -1;
        for (int i = 0; i < list.size(); i++) {
            if (i == cur) continue;
            String t = list.get(i).title;
            if (t == null || !base.equals(ChannelQuality.base(t))) continue;
            if (ChannelQuality.hevc(t) && !curHevc) continue; // HEVC ما يشتغلش على كل الأجهزة
            int q = ChannelQuality.rank(t);
            if (q < rank && q > bestRank) { best = i; bestRank = q; }
        }
        return best;
    }

    /** عدد الإطارات اللي انعرضت فعلاً (لكشف الصورة الواقفة)، أو -1 لو ما فيش فيديو. */
    private long renderedFrames() {
        try {
            if (player == null || player.getVideoFormat() == null) return -1;
            androidx.media3.exoplayer.DecoderCounters c = player.getVideoDecoderCounters();
            if (c == null) return -1;
            c.ensureUpdated();
            return c.renderedOutputBufferCount;
        } catch (Throwable t) {
            return -1;
        }
    }

    /**
     * كل ثانية: (1) الاحتياطي بعد التقطيع يكبر مع تكرار التقطيع ويرجع ينزل لما النت يتحسن.
     * (2) في المباشر على الوضع الضعيف، لو القناة توصل أبطأ مما تنعرض والاحتياطي قليل، نبطّأ
     * العرض شوية (0.93x، الصوت بنفس طبقته) فالاحتياطي يعيش أطول وما يقطعش؛ يرجع عادي لما النت يلحق.
     * (3) ملاحظة "نجمعوا احتياطي" مع النسبة أثناء الانتظار.
     */
    private void manageWeakMode() {
        if (player == null || loadControl == null) return;
        boolean weak = isWeakMode();
        // البث المتواصل: الدرجات تُحسب من تقطيع ما بعد تفعيل الوضع بس (تقطيع الوضع العادي قبله ما يبداش بانتظار 45 ثانية)
        long histMs = 15 * 60_000L;
        if (loadControl.isTsLive() && weakSince > 0) histMs = Math.max(1, Math.min(histMs, android.os.SystemClock.elapsedRealtime() - weakSince));
        loadControl.setRebufferLevel(connHealth.stallsWithin(histMs) - 1);
        long winMs = isLiveStream ? liveWindowMs() : C.TIME_UNSET;
        loadControl.setLiveWindowMs(winMs);
        syncTsLive();

        float userSpeed = playbackSpeeds[currentSpeedIndex];
        boolean playingReady = player.getPlaybackState() == Player.STATE_READY && player.getPlayWhenReady();
        long buf = player.getTotalBufferedDuration();
        float r = connHealth.arrivalRatio();
        boolean ra = readAhead != null && readAhead.isEnabled() && !isLiveStream;
        if (ra) {
            long dur = player.getDuration();
            if (dur > 0) readAhead.setDurationMs(dur);
        }
        updatePlan(weak, ra, buf);
        /*
         * m3u8 المباشر واقف يحمّل، وآخر ما تحمّل قرّب يطيح برا القائمة (القطع القديمة تنمسح من السيرفر):
         * الانتظار هنا ما يجيبش احتياطي، يجيب "تأخرنا عن القائمة" بعد ثواني. نقفزوا لآخر البث بصمت
         * من الآن (نفس اللي يديره مشغل الكمبيوتر). كان الوضع الضعيف يستنى 20-30 ثانية هنا والقائمة
         * ماشية، فيطيح برّاها كل دقيقة أو دقيقتين وتطلع "انقطع الاتصال" (مقيس 17/12/2026).
         */
        if (winMs != C.TIME_UNSET && player.getPlaybackState() == Player.STATE_BUFFERING && player.getPlayWhenReady()) {
            long loaderRoom = player.getBufferedPosition();
            long margin = Math.min(10_000L, winMs / 4);
            long nowR = android.os.SystemClock.elapsedRealtime();
            if (loaderRoom < margin && nowR - lastLiveResyncAt > 10_000) {
                lastLiveResyncAt = nowR;
                android.util.Log.d("MZNET", "edge guard -> jump live loaderRoom=" + loaderRoom + " win=" + winMs);
                player.seekToDefaultPosition();
            }
        }
        long room = isLiveStream ? liveWindowRoomMs() : Long.MAX_VALUE;
        // في قائمة قصيرة الحدود تكبر معاها: نبطّؤوا بس لو قدامنا أكثر من نصفها، ونوقفوا تحت الثلث
        long slowMinRoom = winMs == C.TIME_UNSET ? 0 : Math.max(SLOW_MIN_ROOM_MS, winMs / 2);
        long slowStopRoom = winMs == C.TIME_UNSET ? 0 : Math.max(SLOW_STOP_ROOM_MS, winMs / 3);
        if (!weak || userSpeed != 1f) {
            setAutoSlow(false);
        } else if (loadControl.isTsLive() || ra) {
            /*
             * البث المتواصل والأفلام مع التنزيل المسبق: النت أبطأ من المحتوى = العرض يبطأ شوية على طول
             * (0.92 يغطي نقص 8% بلا أي وقفة، والأكبر منه يطوّل الفرجة بين الوقفات). يرجع عادي لما النت
             * يلحق، أو الفيلم كله نزل على الجهاز.
             */
            float pr = planRatio;
            boolean done = ra && readAhead.completeAhead();
            if (!autoSlow) {
                if (playingReady && pr >= 0 && pr < 0.99f && !done) setAutoSlow(true);
            } else if (pr >= 1.03f || done || (pr < 0 && buf >= TS_SLOW_OFF_MS)) {
                setAutoSlow(false);
            }
        } else if (!isLiveStream) {
            setAutoSlow(false);
        } else if (!autoSlow) {
            if (playingReady && r >= 0 && r < 0.97f && buf < 15_000 && room > slowMinRoom) setAutoSlow(true);
        } else if ((r >= 1.03f && buf >= 6_000) || buf >= 20_000 || room < slowStopRoom) {
            setAutoSlow(false);
        }
        maybeAutoRevertWeak(playingReady);

        if (tvBufferNote != null) {
            boolean show = weak && player.getPlaybackState() == Player.STATE_BUFFERING && player.getPlayWhenReady()
                    && connHealth.stallingNow();
            if (show) {
                tvBufferNote.setText(bufferNoteText(buf));
                tvBufferNote.setVisibility(View.VISIBLE);
            } else if (tvBufferNote.getVisibility() != View.GONE) {
                tvBufferNote.setVisibility(View.GONE);
            }
        }
    }

    /**
     * الحساب الذكي كل ثانية: نسبة النت للمحتوى (r)، والاحتياطي الحالي، وقداش لازم يتجمع لو صار تقطيع.
     * r أقل من 1 = كل ثانية فرجة تاكل من الاحتياطي (1 - r) ثانية. باش نتفرجوا H ثانية دون توقف نحتاجوا
     * احتياطي H × (السرعة - r)، وجمعه ياخذ (المطلوب - الموجود) ÷ r. نختاروا أكبر فرجة ممكنة بشرط الانتظار
     * ما يتعداش 3 دقائق (أفلام) أو دقيقتين (مباشر)، ولا يتعدى سعة الاحتياطي.
     */
    private void updatePlan(boolean weak, boolean ra, long bufMs) {
        boolean ts = loadControl.isTsLive();
        if (!weak || (!ts && !ra)) {
            planRatio = -1f;
            planTargetS = 0;
            planFrozen = false;
            loadControl.setPlanNeedMs(0);
            loadControl.setDiskAheadMs(0);
            loadControl.setDiskMode(false);
            return;
        }
        loadControl.setDiskMode(ra);
        float rawR;
        double aheadS, capS, remainS = -1;
        if (ra) {
            rawR = readAhead.ratio();
            double disk = readAhead.aheadSec();
            loadControl.setDiskAheadMs((long) (disk * 1000));
            aheadS = bufMs / 1000.0 + disk;
            double br = readAhead.byteRate();
            capS = 3600;
            long dur = player.getDuration();
            if (dur > 0) remainS = Math.max(0, (dur - player.getCurrentPosition()) / 1000.0);
            if (br <= 0) rawR = -1f;
        } else {
            rawR = connHealth.arrivalRatio();
            aheadS = bufMs / 1000.0;
            float need = connHealth.neededMbps();
            capS = 225;
            if (need > 0) capS = Math.min(capS, Runtime.getRuntime().maxMemory() / 3.0 / (need * 125_000.0) * 0.85);
        }
        // تهدئة على حوالي 10 ثواني: قراءة وحدة غريبة ما تقلبش الحساب
        if (rawR >= 0) planRatio = planRatio < 0 ? rawR : planRatio * 0.9f + rawR * 0.1f;
        planAheadS = aheadS;
        float r = planRatio;
        if (r >= 1.02f) {
            // النت يكفي دقيقتين متواصلتين: الوقفة الجاية (لو صارت) ترجع قصيرة
            long nowMs = android.os.SystemClock.elapsedRealtime();
            if (planOkSince == 0) planOkSince = nowMs;
            else if (nowMs - planOkSince > PLAN_STEP_RESET_MS) planStep = 0;
        } else if (r >= 0) {
            planOkSince = 0;
        }
        if (r < 0 || r >= 1.02f) {
            // النت يكفي (أو لسه ما انقاسش): التقطيع لو صار = هبوط مؤقت، الدرجات العادية تكفي
            planTargetS = 0;
            planFrozen = false;
            loadControl.setPlanNeedMs(0);
            return;
        }
        double sp = WEAK_SLOW_SPEED;
        double d = Math.max(0.02, sp - r * PLAN_SAFETY);
        planRemainS = remainS;
        boolean stalled = everReady && player.getPlaybackState() == Player.STATE_BUFFERING && player.getPlayWhenReady();
        if (stalled && planFrozen && planTargetS > 0) {
            // طول الوقفة الهدف ثابت: لو يكبر مع الاحتياطي اللي يتجمع، الانتظار يتأخر وما يخلصش
            planPlayS = planTargetS / d;
            planWaitS = Math.max(0, (planTargetS - aheadS) / Math.max(0.05, r));
            /*
             * الانتظار طوّل بزاف على المحسوب (النت وقف خالص، أو السيرفر بطّأ فجأة): ما نخلّوش العميل
             * يستنى للأبد، نشغّلوا باللي جاهز ونعاودوا الحساب في الوقفة الجاية. نفس حد الكمبيوتر.
             */
            long lim = (long) (Math.max(60, planWait0 * 1.6 + 30) * 1000);
            if (!planGaveUp && android.os.SystemClock.elapsedRealtime() - planStallAt > lim) {
                planGaveUp = true;
                android.util.Log.d("MZNET", String.format(java.util.Locale.US,
                        "plan give up after %ds ahead=%.0fs target=%.0fs", lim / 1000, aheadS, planTargetS));
            }
            if (planGaveUp) { loadControl.setPlanNeedMs(0); loadControl.releaseHold(); }
            else loadControl.setPlanNeedMs((long) (planTargetS * 1000));
            return;
        }
        boolean freezeNow = stalled && !planFrozen;
        planFrozen = stalled;
        if (!stalled) planGaveUp = false;
        int[] stepP = PLAN_STEPS[Math.min(planStep, PLAN_STEPS.length - 1)];
        double playS = isLiveStream ? stepP[1] : stepP[0];
        double waitS = isLiveStream ? stepP[3] : stepP[2];
        double target = Math.min(playS * d, Math.min(aheadS + waitS * Math.max(0.05, r), capS));
        if (remainS >= 0) target = Math.min(target, remainS * d / sp + 3);
        target = Math.max(10, Math.min(target, capS));
        planTargetS = target;
        planPlayS = target / d;
        planWaitS = Math.max(0, (target - aheadS) / Math.max(0.05, r));
        loadControl.setPlanNeedMs((long) (target * 1000));
        if (freezeNow) { planStallAt = android.os.SystemClock.elapsedRealtime(); planWait0 = planWaitS; planGaveUp = false; }
        if (freezeNow) planStep = Math.min(planStep + 1, PLAN_STEPS.length - 1);
        if (freezeNow) android.util.Log.d("MZNET", String.format(java.util.Locale.US,
                "plan step=" + planStep + " r=%.2f ahead=%.0fs target=%.0fs wait=%.0fs play=%.0fs", r, aheadS, target, planWaitS, planPlayS));
    }

    /** نسبة النت للمحتوى لأقرب 5% (نفس الرقم في كل رسالة، وما يرقصش كل ثانية). */
    private static int pct5(float r) {
        return Math.max(5, Math.round(r * 20) * 5);
    }

    /** الكلام تحت علامة التحميل في الوضع الضعيف: شنو يصير، قداش باقي، وقداش بنتفرجوا بعدها. */
    private CharSequence bufferNoteText(long bufMs) {
        String what = isLiveStream ? "القناة" : (videoUrl != null && videoUrl.contains("/series/") ? "الحلقة" : "الفيلم");
        long target = loadControl.rebufferTargetMs();
        double ahead = planTargetS > 0 ? planAheadS : bufMs / 1000.0;
        int pct = (int) Math.max(0, Math.min(99, ahead * 1000 * 100 / Math.max(1, target)));
        if (planTargetS > 0 && planRatio >= 0) {
            int rp = pct5(planRatio);
            int stalls = connHealth.stallsWithin(Math.max(1, android.os.SystemClock.elapsedRealtime() - weakSince));
            String l1 = tr("⏳ نجمع مخزونًا احتياطيًا · يتبقى نحو ", "⏳ Building a buffer · about ") + Ui.arDuration((long) Math.ceil(planWaitS)) + tr("", " left") + " · ⁦" + pct + "%⁩";
            String enW = isLiveStream ? "the channel" : ("الحلقة".equals(what) ? "the episode" : "the movie");
            String l2 = com.almezo.servers.nat.Lang.isEnglish(this) ? ((stalls >= 2
                    ? "The previous buffer ran out because your internet is slower than " + enW + " needs (it gets ⁦" + rp + "%⁩ of it)"
                    : "Your internet gives about ⁦" + rp + "%⁩ of what " + enW + " needs")
                    + (planRemainS >= 0 && planPlayS * WEAK_SLOW_SPEED >= planRemainS - 5
                    ? " — after that it plays to the end of " + enW + " without stopping"
                    : " — after that you can watch about " + Ui.arMinutes((long) planPlayS) + " without stopping")) : (stalls >= 2
                    ? "نفد المخزون الاحتياطي السابق لأن الإنترنت أبطأ مما يحتاجه " + what + " (يصل ⁦" + rp + "%⁩ مما يحتاجه)"
                    : "يوفّر الإنترنت نحو ⁦" + rp + "%⁩ مما " + (isLiveStream ? "تحتاجه " : "يحتاجه ") + what)
                    + (planRemainS >= 0 && planPlayS * WEAK_SLOW_SPEED >= planRemainS - 5
                    ? " — بعدها يستمر حتى نهاية " + what + " دون توقف"
                    : " — بعدها تشاهد نحو " + Ui.arMinutes((long) planPlayS) + " دون توقف");
            // «شغّل الآن»: العميل اللي ما يبيش يستنى يكمل باللي تجمّع (الوقفة الجاية تنحسب من جديد)
            String l3 = planFrozen && !planGaveUp
                    ? "\n" + (isTvDevice || usingRemote ? tr("▶ اضغط OK للمشاهدة الآن", "▶ Press OK to watch now") : tr("▶ اضغط هنا للمشاهدة الآن", "▶ Tap here to watch now")) : "";
            return l1 + "\n" + l2 + l3;
        }
        return tr("⏳ انخفضت سرعة الإنترنت قليلًا · نجمع مخزونًا احتياطيًا صغيرًا (", "⏳ Your internet slowed a little · building a small buffer (")
                + Ui.arDuration(Math.max(1, target / 1000)) + tr(") ثم نكمل · ⁦", ") then we continue · ⁦") + pct + "%⁩";
    }

    /** «شغّل الآن» في انتظار الوضع الضعيف: نشغّلوا باللي جاهز (نفس مهلة «طوّل بزاف» لكن بطلب العميل). */
    private boolean playNowSkipWait() {
        if (loadControl == null || !(planTargetS > 0 && planFrozen) || planGaveUp) return false;
        if (tvBufferNote == null || tvBufferNote.getVisibility() != View.VISIBLE) return false;
        planGaveUp = true;
        loadControl.setPlanNeedMs(0);
        loadControl.releaseHold();
        android.util.Log.d("MZNET", "plan play now (customer skipped the wait)");
        return true;
    }

    private void setAutoSlow(boolean on) {
        if (autoSlow == on || player == null) return;
        autoSlow = on;
        player.setPlaybackParameters(new PlaybackParameters(on ? WEAK_SLOW_SPEED : playbackSpeeds[currentSpeedIndex]));
        android.util.Log.d("MZNET", (on ? "slow on" : "slow off") + " room=" + liveWindowRoomMs());
    }

    private void addRadioButton(RadioGroup group, String text, boolean isChecked, RadioButton.OnCheckedChangeListener listener) {
        RadioButton rb = new RadioButton(this);
        // معرّف قبل الإضافة: بدونه RadioGroup ما يعرفش الخيار المعلَّم أصلاً، فيبقى معلَّماً مع الخيار
        // الجديد (خياران مختاران معاً في الجودة/الصوت/المؤقت/وضع المشاهدة)
        rb.setId(View.generateViewId());
        rb.setText(text);
        rb.setTextColor(Color.WHITE);
        rb.setTextSize(13.5f);
        rb.setChecked(isChecked);
        rb.setPadding(12, 10, 12, 10);
        rb.setButtonTintList(ColorStateList.valueOf(Color.parseColor("#5240d8")));
        // الريموت يصلها بالأسهم؛ باللمس تتفعّل من أول ضغطة (كانت الضغطة الأولى تعطي التركيز فقط)
        rb.setFocusable(true);
        rb.setOnCheckedChangeListener(listener);
        group.addView(rb);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        if (ev != null && ev.getActionMasked() == MotionEvent.ACTION_DOWN && usingRemote && !isTvDevice) usingRemote = false;
        return super.dispatchTouchEvent(ev);
    }

    /** وقت آخر «رجوع» والشاشة مقفلة (الثانية خلال 3 ثوانٍ تخرج). */
    private long lockedBackAt;

    // ==========================================
    // D-PAD & ANDROID TV REMOTE SUPPORT
    // ==========================================
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_DPAD_UP ||
            keyCode == KeyEvent.KEYCODE_DPAD_DOWN || keyCode == KeyEvent.KEYCODE_DPAD_LEFT ||
            keyCode == KeyEvent.KEYCODE_DPAD_RIGHT || keyCode == KeyEvent.KEYCODE_ENTER ||
            keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER || keyCode == KeyEvent.KEYCODE_CHANNEL_UP ||
            keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN || keyCode == KeyEvent.KEYCODE_MENU) {
            // كان يقلب الجهاز لنمط التلفاز نهائياً بأول ضغطة (تلفون بلوحة مفاتيح أو ريموت بلوتوث)
            // فتختفي أشرطة الإضاءة والصوت والقفل وزر صورة داخل صورة حتى الخروج. الآن مؤقت حتى أول لمسة.
            usingRemote = true;
            if (layoutBrightnessSlider != null) layoutBrightnessSlider.setVisibility(View.GONE);
            if (layoutVolumeSlider != null) layoutVolumeSlider.setVisibility(View.GONE);
        }

        if (settingsDrawerOverlay != null && settingsDrawerOverlay.getVisibility() == View.VISIBLE) {
            if (keyCode == KeyEvent.KEYCODE_BACK || keyCode == KeyEvent.KEYCODE_ESCAPE) {
                closeSettingsDrawer();
                return true;
            }
            // الأسهم تبقى داخل نافذة الإعدادات: كان البحث العادي يخرج إلى أزرار المشغل خلفها
            if (isArrowKey(keyCode)) {
                View in = getCurrentFocus();
                if (in == null || !Fx.move(settingsDrawer != null ? settingsDrawer : settingsDrawerOverlay, in, Fx.directionOf(keyCode))) {
                    if (in == null && btnCloseSettings != null) btnCloseSettings.requestFocus();
                }
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                View focused = getCurrentFocus();
                if (focused != null) {
                    focused.performClick();
                    return true;
                }
            }
            return super.onKeyDown(keyCode, event);
        }

        if (isScreenLocked) {
            if (keyCode != KeyEvent.KEYCODE_BACK && keyCode != KeyEvent.KEYCODE_ESCAPE) return super.onKeyDown(keyCode, event);
            // القفل يحمي من اللمس بالخطأ، ومنه سحبة الرجوع من طرف الشاشة: كانت تغلق المشغل من أول مرة
            long now = android.os.SystemClock.elapsedRealtime();
            if (now - lockedBackAt < 3000) { finish(); return true; }
            lockedBackAt = now;
            showUnlockButton();
            com.almezo.servers.nat.Ui.toast(this, tr("الشاشة مقفلة — اضغط زر القفل لفتحها، أو اضغط رجوع مرة أخرى للخروج",
                    "The screen is locked — press the lock button to unlock it, or press back again to exit"));
            return true;
        }

        // لوحة سبب التعذر: الأسهم وOK بين أزرارها، و«رجوع» يغلق المشغل. أزرار القنوات والتشغيل تكمل كالعادة
        if (failPanel != null && failPanel.key(keyCode)) return true;

        // لوحة «الحلقة التالية»: السهمان ينقلان بين «تشغيل الآن» و«إلغاء». كان السهم يقدّم أو يؤخّر الحلقة المنتهية
        if (isArrowKey(keyCode) && nextPanel != null && nextPanel.getVisibility() == View.VISIBLE) {
            View in = getCurrentFocus();
            if (in == btnNextNow || in == btnNextCancel) Fx.move(nextPanel, in, Fx.directionOf(keyCode));
            else if (btnNextNow != null) btnNextNow.requestFocus();
            return true;
        }

        // «من البداية» في بطاقة الاستئناف: سهم أعلى أو أسفل يصل إليها والأزرار مخفية
        if ((keyCode == KeyEvent.KEYCODE_DPAD_UP || keyCode == KeyEvent.KEYCODE_DPAD_DOWN) && resumeChip != null
                && resumeChip.getVisibility() == View.VISIBLE && btnRestart != null && !btnRestart.isFocused()
                && (controlsOverlay == null || controlsOverlay.getVisibility() != View.VISIBLE) && btnRestart.requestFocus()) {
            handler.removeCallbacks(hideResumeRunnable);
            handler.postDelayed(hideResumeRunnable, 8000);
            return true;
        }

        // زر "أبلغنا بالمشكلة" (يظهر أعلى الشاشة بعد فشل التشغيل): سهم أعلى يصل إليه، OK يفتحه، أسفل يعود للأزرار
        if (reportChip != null && reportChip.getVisibility() == View.VISIBLE) {
            if (reportChip.isFocused()) {
                if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                    reportChip.performClick();
                    return true;
                }
                if (keyCode == KeyEvent.KEYCODE_DPAD_DOWN) {
                    showControls();
                    if (btnPlayPause != null) btnPlayPause.requestFocus();
                    return true;
                }
                if (keyCode == KeyEvent.KEYCODE_DPAD_UP || keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) return true;
            } else if (keyCode == KeyEvent.KEYCODE_DPAD_UP && reportChip.requestFocus()) {
                return true;
            }
        }

        /*
         * الطبقة ظاهرة لكن لا زر عليه التركيز: يحدث هذا عند فتح المشغل على صناديق
         * أندرويد التي لا تعرّف نفسها كتلفاز، فلا يُعرف أنها بريموت إلا مع أول ضغطة —
         * وكانت تلك الضغطة (وما بعدها) تضيع، فلا يتحكم المستخدم بالأزرار حتى تختفي
         * الطبقة ويعيد إظهارها. أول سهم الآن يضع التركيز على الأزرار مباشرة.
         */
        if (isArrowKey(keyCode) && controlsOverlay != null && controlsOverlay.getVisibility() == View.VISIBLE
                && (nextPanel == null || nextPanel.getVisibility() != View.VISIBLE) && !controlsFocused()) {
            View target = lastFocusedControl != null && lastFocusedControl.isShown() ? lastFocusedControl : btnPlayPause;
            if (target != null && target.requestFocus()) {
                resetControlsHideTimer();
                return true;
            }
        }

        // Only move among visible controls. Keep seeking, report, lock and drawer shortcuts.
        if (isArrowKey(keyCode) && controlsOverlay != null && controlsOverlay.isShown()
                && controlsFocused() && (nextPanel == null || !nextPanel.isShown())) {
            View control = getCurrentFocus();
            boolean seeking = control == seekBar &&
                    (keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT);
            // بطاقة «تم الاستئناف… من البداية» خارج طبقة الأزرار: تدخل في التنقل ما دامت ظاهرة
            View area = resumeChip != null && resumeChip.isShown() ? findViewById(R.id.player_root) : controlsOverlay;
            if (!seeking && control != controlsOverlay && !(control instanceof android.widget.EditText)
                    && Fx.move(area != null ? area : controlsOverlay, control, Fx.directionOf(keyCode))) {
                resetControlsHideTimer();
                return true;
            }
        }

        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                // انتظار الوضع الضعيف ظاهر والتحكم مخفي: OK = «شغّل الآن»
                if (controlsOverlay != null && controlsOverlay.getVisibility() != View.VISIBLE && playNowSkipWait()) return true;
                if (controlsOverlay != null && controlsOverlay.getVisibility() != View.VISIBLE) {
                    showControls();
                    return true;
                }
                View focused = getCurrentFocus();
                if (focused != null && focused != playerView && focused != controlsOverlay && focused.getId() != R.id.player_root) {
                    focused.performClick();
                    resetControlsHideTimer();
                    return true;
                }
                togglePlayPause();
                showControls();
                return true;

            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                if (controlsOverlay != null && controlsOverlay.getVisibility() != View.VISIBLE) {
                    showControls();
                }
                togglePlayPause();
                return true;

            case KeyEvent.KEYCODE_MEDIA_PLAY:
                userPlay(true);
                showControls();
                return true;

            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                userPlay(false);
                showControls();
                return true;

            case KeyEvent.KEYCODE_MENU:
                openSettingsDrawer();
                return true;

            case KeyEvent.KEYCODE_LAST_CHANNEL:
            case KeyEvent.KEYCODE_0:
            case KeyEvent.KEYCODE_NUMPAD_0:
                // الرجوع للقناة السابقة (والعودة بنفس الزر): مثلاً بين مباراة وقناة أخبار
                if (isLiveStream) { switchToPreviousChannel(); return true; }
                break;

            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                if (controlsOverlay != null && controlsOverlay.getVisibility() == View.VISIBLE) {
                    // التحكم ظاهر: الأسهم تنقل التركيز بين الأزرار حسب مكانها على الشاشة
                    resetControlsHideTimer();
                    break;
                }
                if (!isLiveStream) {
                    // التحكم مخفي: التقديم/التأخير مباشرة، ثم يظهر شريط الوقت والتركيز عليه ليكمل المستخدم بالأسهم
                    remoteSeek(keyCode == KeyEvent.KEYCODE_DPAD_RIGHT, event.getRepeatCount());
                    showControls(seekBar);
                } else {
                    showControls();
                }
                return true;

            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_MEDIA_STEP_FORWARD:
                if (!isLiveStream) {
                    boolean fwd = keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD || keyCode == KeyEvent.KEYCODE_MEDIA_STEP_FORWARD;
                    remoteSeek(fwd, event.getRepeatCount());
                    showControls(seekBar);
                }
                return true;

            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
                if (controlsOverlay != null && controlsOverlay.getVisibility() != View.VISIBLE) {
                    /*
                     * كان الأعلى/الأسفل في البث المباشر يبدّل القناة دائماً، فلا يصل المستخدم إلى
                     * أزرار التحكم إلا بإيقاف البث. الآن أول ضغطة تُظهر التحكم ويظهر مؤشر التركيز،
                     * والتبديل بين القنوات صار عبر زرّي القناة السابقة والتالية في الشريط، وأزرار
                     * القنوات في الريموت (CHANNEL_UP/DOWN و MEDIA_NEXT/PREVIOUS) كما هي.
                     */
                    showControls();
                    return true;
                }
                resetControlsHideTimer();
                break;

            case KeyEvent.KEYCODE_CHANNEL_UP:
            case KeyEvent.KEYCODE_PAGE_UP:
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                if (queue != null && queue.size() > 1) {
                    if (isLiveStream) zap(1); else playNext();
                    return true;
                }
                break;

            case KeyEvent.KEYCODE_CHANNEL_DOWN:
            case KeyEvent.KEYCODE_PAGE_DOWN:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                if (queue != null && queue.size() > 1) {
                    if (isLiveStream) zap(-1); else playPrevious();
                    return true;
                }
                break;

            case KeyEvent.KEYCODE_MEDIA_STOP:
                finish();
                return true;

            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE:
                if (nextPanel != null && nextPanel.getVisibility() == View.VISIBLE) {
                    handler.removeCallbacks(nextCountdownRunnable);
                    fade(nextPanel, false);
                    return true;
                }
                if (controlsOverlay != null && controlsOverlay.getVisibility() == View.VISIBLE) {
                    hideControls();
                    return true;
                }
                finish();
                return true;
        }

        return super.onKeyDown(keyCode, event);
    }

    private void setupPlayer() {
        videoUrl = getIntent().getStringExtra("videoUrl");
        if (videoUrl == null || videoUrl.trim().isEmpty()) {
            com.almezo.servers.nat.Ui.toast(this, "رابط الفيديو غير صالح");
            // الرسالة مرسومة داخل نافذة المشغل: نغلقه بعد أن تُقرأ لا فوراً
            handler.postDelayed(this::finish, 1800);
            return;
        }

        videoUrl = videoUrl.trim();
        String asked = videoUrl;
        isLiveStream = getIntent().getBooleanExtra("isLive", false) ||
                       asked.contains("/live/") ||
                       (asked.contains(".m3u8") && !asked.contains("/movie/") && !asked.contains("/series/"));
        originalUrl = videoUrl = liveUrlForMode(asked); // بعد معرفة النوع: الصيغة المسموحة للقنوات من أول طلب
        connHealth.content(originalUrl); // مؤشر الاتصال: جلسة المحتوى تبدا من هنا
        // يوقف أي تنزيل ويغلق اتصاله قبل أن يفتح المشغل اتصاله بالسيرفر
        if (!countedOpen) { countedOpen = true; openPlayers++; }
        playerVisible = true;
        // تنزيل جارٍ قُطع الآن: ننتظر مهلة الإغلاق قبل فتح اتصال المشاهدة (اتصال واحد لكل اشتراك)
        boolean cutDownload = syncDownloadPause();

        PlayQueue.Entry cur = PlayQueue.current();
        if (getIntent().getBooleanExtra("queue", false) && cur != null && asked.equals(cur.url)) {
            queue = PlayQueue.entries();
            contentKey = cur.key;
        } else {
            contentKey = getIntent().getStringExtra("contentKey");
        }

        if (btnMoment != null) btnMoment.setVisibility(isLiveStream || contentKey == null ? View.GONE : View.VISIBLE);
        if (isLiveStream) refreshMatchCenter(getIntent().getStringExtra("title"));
        if (isLiveStream) {
            if (badgeLiveIndicator != null) badgeLiveIndicator.setVisibility(View.VISIBLE);
            if (btnRewind10 != null) btnRewind10.setVisibility(View.GONE);
            if (btnForward10 != null) btnForward10.setVisibility(View.GONE);
            if (layoutSeekbarRow != null) layoutSeekbarRow.setVisibility(View.GONE);
            if (seekBar != null) seekBar.setVisibility(View.GONE);
            if (tvDuration != null) tvDuration.setVisibility(View.GONE);
            if (tvPosition != null) tvPosition.setVisibility(View.GONE);
            if (btnSpeed != null) btnSpeed.setVisibility(View.GONE); // السرعة لا معنى لها في البث المباشر
            handler.removeCallbacks(updateProgressRunnable);
        } else {
            if (layoutSeekbarRow != null) layoutSeekbarRow.setVisibility(View.VISIBLE);
            if (seekBar != null) seekBar.setVisibility(View.VISIBLE);
            if (tvDuration != null) tvDuration.setVisibility(View.VISIBLE);
            if (tvPosition != null) tvPosition.setVisibility(View.VISIBLE);
        }

        try {
            DefaultHttpDataSource.Factory httpDataSourceFactory = new DefaultHttpDataSource.Factory()
                    .setUserAgent("Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 ALmEz0/1.0")
                    .setAllowCrossProtocolRedirects(true)
                    .setConnectTimeoutMs(12000)
                    .setReadTimeoutMs(25000)
                    .setTransferListener(connHealth);

            // DefaultDataSource: الروابط تمر عبر مصدر HTTP نفسه، والملفات المنزّلة (file://) تُقرأ من الجهاز
            // الأفلام والحلقات في الوضع الضعيف: المصدر يمر بالتنزيل المسبق (اتصال واحد يسبق المشاهدة على ذاكرة
            // الجهاز)؛ غير ذلك يمر مباشرة لمصدر HTTP نفسه كيف قبل
            readAhead = new ReadAhead(httpDataSourceFactory, new java.io.File(getCacheDir(), "readahead"));
            readAhead.setEnabled(readAheadWanted());
            DefaultMediaSourceFactory mediaSourceFactory = new DefaultMediaSourceFactory(this)
                    .setDataSourceFactory(new androidx.media3.datasource.DefaultDataSource.Factory(this, readAhead.factory()));
            // البث المباشر أيضاً: تبديل القناة يلقى نفس رفض "مشغول" من اللوحة ذات الاتصال الواحد
            errorPolicy = new PanelErrorPolicy(!isLiveStream, new PanelErrorPolicy.Watch() {
                @Override
                public void refused(int count, int code) {
                    handler.post(() -> onRefusedWhileOpening(count, code));
                }

                @Override
                public boolean giveUp(int count) {
                    com.almezo.servers.nat.PlayDoctor dr = doctor;
                    return (itemRetried && count >= 4) || (dr != null && dr.hopeless(count));
                }
            });
            mediaSourceFactory.setLoadErrorHandlingPolicy(errorPolicy);

            // مخزن مؤقت واحد لكل الأجهزة بلا تفرقة بين ضعيف وقوي. الوضع العادي = نفس الأرقام القديمة
            // (حي 8/25 ث، أفلام 15/50 ث، بدء بعد 1 ث، استئناف بعد 2.5 ث)؛ "نت ضعيف" يختاره المشترك بنفسه
            loadControl = new WatchModeLoadControl(isLiveStream, isWeakMode());
            final ReadAhead ra = readAhead;
            loadControl.setGate(new WatchModeLoadControl.Gate() {
                @Override public boolean canHold() { return ra.isEnabled() && ra.canHold(); }
                @Override public void setHold(boolean on) { ra.setHold(on); }
            });

            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .build();

            // فك التشفير العتادي: ExoPlayer يستخدم افتراضياً مُفكّكات MediaCodec العتادية (وليس
            // البرمجية) ما دامت الإضافات البرمجية معطلة، وهذا مثبت هنا صراحة. نضيف "الرجوع لمُفكك
            // آخر" حتى إن فشل المفكك العتادي الأساسي في التهيئة (شائع مع HEVC/H265 على شرائح
            // Amlogic الاقتصادية مثل TX9 Pro) يُجرَّب مفكك عتادي بديل بدل ظهور خطأ تشغيل.
            // الصوت: مفكك الجهاز أولاً، وFFmpeg لأي صيغة صوت ما يقدرش عليها (AC3/EAC3/DTS، أو AAC 5.1 على
            // بوكسات زي K55)، والتحويل لستيريو لما مخرج الصوت ما يقبلش الصوت المحيطي (nat.AudioFallback).
            // الفيديو يبقى على مفككات الجهاز العتادية (البرمجي أبطأ من اللازم على البوكسات)
            audioFallback = new com.almezo.servers.nat.AudioFallback(this);
            androidx.media3.exoplayer.DefaultRenderersFactory renderersFactory = audioFallback.factory(this);

            player = new ExoPlayer.Builder(this, renderersFactory)
                    .setMediaSourceFactory(mediaSourceFactory)
                    .setLoadControl(loadControl)
                    .setAudioAttributes(audioAttributes, true)
                    .setHandleAudioBecomingNoisy(true)
                    .setSeekForwardIncrementMs(10000)
                    .setSeekBackIncrementMs(10000)
                    .build();
            // الصوت يمشي فعلاً بعد محاولة برمجي/ستيريو: وقتها بس الجهاز يتذكر الحل
            player.addAnalyticsListener(new androidx.media3.exoplayer.analytics.AnalyticsListener() {
                @Override
                public void onAudioPositionAdvancing(EventTime t, long playoutStartSystemTimeMs) {
                    if (audioFallback != null) audioFallback.confirmWorking();
                }
            });

            // بلا أي سقف للدقة أو البت ريت: كل جهاز يشغّل أعلى جودة يوفرها السيرفر
            if (playerView != null) {
                playerView.setPlayer(player);
            }

            // آخر أبعاد اختارها المستخدم
            try {
                int savedAspect = Integer.parseInt(store.getString("player_aspect", "-1"));
                if (savedAspect >= 0 && btnAspect != null) {
                    currentAspectIndex = (savedAspect + 4) % 5;
                    silentAspect = true;
                    btnAspect.performClick();
                    silentAspect = false;
                }
            } catch (Throwable ignored) { }

            applyTrackPrefs();
            // بداية المشاهدة من لحظة فتح الرابط (وقت الفتح الحقيقي لين أول صورة)
            com.almezo.servers.nat.StreamStats.content(this, statsKind(), currentTitle());
            setItem(buildMediaItem(videoUrl));
            if ((replacedOldPlayer || cutDownload) && !videoUrl.startsWith("file:")) {
                // مشغل قديم كان في النافذة الصغيرة، أو تنزيل جارٍ، أُغلق الآن: ننتظر مهلة الإغلاق (نفس
                // تبديل الحلقات) قبل فتح الاتصال الجديد، فلا ترى اللوحة اتصالين في اللحظة نفسها
                com.almezo.servers.nat.PanelGuard.streaming(videoUrl);
                replacedOldPlayer = false;
                switchPending = true;
                handler.postDelayed(firstOpen, SWITCH_GAP_MS);
            } else {
                player.prepare();
                player.setPlayWhenReady(mayPlay());
            }

            player.addListener(new Player.Listener() {
                @Override
                public void onIsLoadingChanged(boolean isLoading) {
                    connHealth.onLoading(isLoading); // سرعة التحميل من وقت التحميل الفعلي
                }

                @Override
                public void onPlaybackStateChanged(int playbackState) {
                    try {
                        boolean buffering = playbackState == Player.STATE_BUFFERING;
                        if (player != null) {
                            connHealth.onState(playbackState == Player.STATE_READY, buffering,
                                    playbackState == Player.STATE_IDLE || playbackState == Player.STATE_ENDED,
                                    player.getPlayWhenReady());
                            if (controlsOverlay != null && controlsOverlay.getVisibility() == View.VISIBLE) renderConnHealth();
                        }
                        // بطء الإنترنت: علامة التحميل وحدها، وزر التشغيل يختفي في هذه اللحظة فقط
                        refreshPlayUi();

                        if (playbackState == Player.STATE_READY && player != null) {
                            everReady = true;
                            netFailed = false;
                            itemRetried = false;
                            tsTrial = false;
                            errorPolicy.setOpened(true);
                            clearFailure();
                            com.almezo.servers.nat.PanelGuard.streamOk(videoUrl);
                            com.almezo.servers.nat.StreamStats.content(PlayerActivity.this, statsKind(), currentTitle());
                            noteFormat();
                            // «جاهز» ما تعنيش إن الصورة طلعت: وقت الفتح ينحسب من أول صورة فعلية
                            // (onRenderedFirstFrame)، إلا المحتوى الصوتي أو لو العميل اختار «بدون صورة»
                            if (codec != null && !codec.hasVideo || videoTurnedOff()) com.almezo.servers.nat.StreamStats.firstFrame();
                            lastGoodUrl = videoUrl;
                            long dur = player.getDuration();
                            if (dur > 0 && tvDuration != null) {
                                tvDuration.setText(formatTime(dur));
                            }
                            maybeResume();
                        }
                        if (playbackState == Player.STATE_ENDED) {
                            if (isLiveStream) onLiveEnded();
                            else if (!restartIfBeyondEnd()) onPlaybackEnded();
                        }
                    } catch (Throwable t) {
                        Log.w(TAG, "playbackStateChanged error", t);
                    }
                }

                @Override
                public void onTracksChanged(@androidx.annotation.NonNull Tracks tracks) {
                    if (tracks.isEmpty()) return; // بعد stop/خطأ: نحتفظوا بآخر صيغة معروفة
                    codec = com.almezo.servers.nat.CodecInfo.of(tracks);
                    noteFormat();
                }

                @Override
                public void onRenderedFirstFrame() {
                    connHealth.started(); // القياس يبدا مع أول صورة، مش وقت الفتح
                    onPicture();
                    com.almezo.servers.nat.StreamStats.firstFrame();
                }

                @Override
                public void onPositionDiscontinuity(Player.PositionInfo oldPos, Player.PositionInfo newPos, int reason) {
                    if (reason == Player.DISCONTINUITY_REASON_SEEK) connHealth.onSeek();
                }

                @Override
                public void onMediaItemTransition(@androidx.annotation.Nullable MediaItem item, int reason) {
                    connHealth.reset();
                    connHealth.onSeek();
                }

                @Override
                public void onIsPlayingChanged(boolean isPlaying) {
                    try {
                        if (player == null) return;
                        refreshPlayUi();
                        if (isPlaying) {
                            resetControlsHideTimer();
                        } else if (!player.getPlayWhenReady() && player.getPlaybackState() != Player.STATE_ENDED) {
                            // إيقاف فعلي من المستخدم فقط؛ التوقف بسبب بطء الإنترنت لا يُظهر أزرار التحكم
                            showControls();
                        }
                    } catch (Throwable t) {
                        Log.w(TAG, "isPlayingChanged error", t);
                    }
                }

                // الإيقاف أثناء التحميل لا يمر بـ onIsPlayingChanged (لم يكن يعمل أصلاً): الأيقونة تتبع الرغبة هنا
                @Override
                public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                    refreshPlayUi();
                }

                @Override
                public void onPlaybackSuppressionReasonChanged(int reason) {
                    refreshPlayUi();
                }

                @Override
                public void onPlayerError(PlaybackException error) {
                    try {
                        Log.e(TAG, "ExoPlayer error: " + error.getMessage(), error);
                        final int code = httpCode(error);
                        boolean busy = com.almezo.servers.nat.PanelGuard.busy(code);
                        errorPolicy.setOpened(false); // المحاولات التالية فتحٌ من جديد
                        // الملف وصل والجهاز هو اللي ما فكّش الصيغة: لا امتداد ثاني ولا رابط ثاني يصلحها
                        boolean device = !busy && com.almezo.servers.nat.CodecInfo.isDeviceError(error);
                        // الصوت اللي تعالج (برمجي/ستيريو) ما يتسجلش سبب أول للفشل
                        if (handleAudioFailure(error)) return;
                        if (firstWhy.isEmpty()) {
                            firstWhy = failureReason(error, busy, device);
                            firstCode = code;
                        }
                        if (device && retryDecoderOnce()) return;

                        /*
                         * المباشر (m3u8) تأخر عن قائمة البث: القطع اللي كنا بنحمّلوها انمسحت من السيرفر.
                         * هذا مش انقطاع: الاتصال شغال، بس نقفزوا لآخر البث ونكملوا بصمت. كان يُعامل
                         * كانقطاع فتطلع "انقطع الاتصال، جاري إعادة الاتصال" مع انتظار 3 ثواني وتكرر
                         * كل دقيقة أو دقيقتين في النت الضعيف (مقيس على المحاكي 17/12/2026).
                         * لو تكرر بسرعة (أقل من 20 ثانية) نستنوا ثانيتين بس، باش ما نضغطوش على اللوحة.
                         */
                        if (isLiveStream && isBehindLiveWindow(error) && videoUrl != null && !videoUrl.startsWith("file:")) {
                            long now = android.os.SystemClock.elapsedRealtime();
                            long delay = now - lastLiveResyncAt < 20_000 ? 2000 : 0;
                            lastLiveResyncAt = now;
                            android.util.Log.d("MZNET", "behind live window -> resync delay=" + delay);
                            if (everReady && lastGoodUrl != null) videoUrl = lastGoodUrl;
                            handler.removeCallbacks(reconnectRunnable);
                            reconnectPending = true;
                            if (delay == 0) reconnectRunnable.run();
                            else handler.postDelayed(reconnectRunnable, delay);
                            return;
                        }

                        /*
                         * الأفلام والحلقات: لوحات Xtream ترسل container_extension أحياناً ناقصاً أو
                         * خاطئاً، فيُبنى الرابط بامتداد mp4 افتراضاً ويفشل من أول مرة، ثم ينجح في
                         * المحاولة الثانية بعد وصول بيانات الفيلم. لم تكن هناك أي إعادة محاولة لغير
                         * البث المباشر، فنجرّب بقية الامتدادات المعروفة بصمت قبل إظهار أي خطأ.
                         *
                         * إلا إن رفضت اللوحة لأنها مشغولة (403 وأخواتها): الملف موجود والاتصال السابق
                         * ما زال محسوباً، وتجربة امتدادات أخرى كانت تضاعف الطلبات المرفوضة حتى 20 طلباً
                         * في 19 ثانية لملفات غير موجودة، وهذا ما يجعل اللوحة تحظر الـIP.
                         */
                        boolean connLoss = !busy && (isNetworkError(error)
                                || (everReady && httpCode(error) == 0 && error.errorCode == PlaybackException.ERROR_CODE_IO_UNSPECIFIED));
                        // الامتداد البديل فقط لملف لم يشتغل بعد ورد عليه السيرفر (لا لانقطاع الإنترنت)
                        if (!busy && !connLoss && !device && !everReady && !isLiveStream && videoUrl != null && !videoUrl.startsWith("file:") && vodExtTried < VOD_EXTENSIONS.length) {
                            int dot = videoUrl.lastIndexOf('.');
                            int slash = videoUrl.lastIndexOf('/');
                            if (dot > slash && slash > 0) {
                                String current = videoUrl.substring(dot + 1).toLowerCase(java.util.Locale.ROOT);
                                String next = null;
                                while (vodExtTried < VOD_EXTENSIONS.length) {
                                    String cand = VOD_EXTENSIONS[vodExtTried++];
                                    // لا الامتداد الحالي ولا الأصلي: الاثنين جرّبناهم وفشلوا، وإعادتهم طلب ضايع على السيرفر
                                    if (!cand.equals(current) && !(originalUrl != null && originalUrl.toLowerCase(java.util.Locale.ROOT).endsWith("." + cand))) { next = cand; break; }
                                }
                                if (next != null) {
                                    videoUrl = videoUrl.substring(0, dot + 1) + next;
                                    Log.w(TAG, "VOD retry with ." + next);
                                    setItem(new MediaItem.Builder().setUri(Uri.parse(videoUrl)).build());
                                    player.prepare();
                                    player.setPlayWhenReady(mayPlay());
                                    return;
                                }
                            }
                        }

                        /*
                         * الوضع الضعيف فتح .ts وما اشتغلش من الأول (السيرفر رفضه حتى بعد انتظارات "مشغول"
                         * الهادئة، أو ما يقبلش الصيغة هذي): نكملوا الجلسة بـ m3u8 بعد مهلة، بلا رسالة خطأ.
                         */
                        if (!device && !everReady && isLiveStream && isWeakMode() && !tsRefused && videoUrl != null && videoUrl.endsWith(".ts")
                                && originalUrl != null && originalUrl.endsWith(".m3u8")) {
                            tsRefused = tsTrial = true;
                            android.util.Log.d("MZNET", "ts refused (" + httpCode(error) + ") -> m3u8");
                            reopenForMode(originalUrl);
                            return;
                        }

                        // Automatic fallback for IPTV live streams: if .m3u8 fails, retry with .ts and vice-versa
                        // (إلا عند رفض "مشغول": الصيغة سليمة والاتصال السابق ما زال محسوباً)
                        // وبلا صيغة لا يسمح بها الاشتراك، ولا .ts رُفض قبل لحظة في الوضع الضعيف
                        if (!busy && !connLoss && !device && !everReady && isLiveStream && videoUrl != null && !isRetried
                                && liveOnly.isEmpty() && !tsTrial) {
                            isRetried = true;
                            String fallbackUrl = liveFormat(videoUrl, !videoUrl.endsWith(".ts"));
                            if (!fallbackUrl.equals(videoUrl)) {
                                liveAlt = originalUrl != null && fallbackUrl.endsWith(".ts") != originalUrl.endsWith(".ts");
                                videoUrl = fallbackUrl;
                                syncTsLive(); // قواعد الصيغة الجديدة من أول طلب، لا بعد ثانية (كان يُرسل طلباً زائداً فوراً)
                                Log.i(TAG, "Retrying live stream with fallback: ." + (videoUrl.endsWith(".ts") ? "ts" : "m3u8"));
                                MediaItem fallbackItem = new MediaItem.Builder()
                                        .setUri(Uri.parse(videoUrl))
                                        .build();
                                player.setMediaItem(fallbackItem);
                                player.prepare();
                                player.setPlayWhenReady(mayPlay());
                                return;
                            }
                        }

                        /*
                         * عطل عابر في السيرفر لمحتوى كان يعمل (إعادة تشغيل القناة: 404 أو 5xx لثوانٍ): يُعامل
                         * كانقطاع، وكان يوقف القناة نهائياً برسالة فشل. إلا الرفض الصريح (401/403/429):
                         * الاشتراك مستعمل في مكان آخر أو انتهى، والتكرار ينازع الجهاز الآخر على الاتصال.
                         */
                        boolean refused = com.almezo.servers.nat.PanelGuard.refusal(code);
                        boolean serverHiccup = everReady && !device && !connLoss && !refused && (isLiveStream || code >= 500);

                        // إعادة اتصال تلقائية متباعدة من آخر موضع، بدل أن يتوقف المشغل وينتظر ضغطة العميل
                        if ((connLoss || serverHiccup) && videoUrl != null && !videoUrl.startsWith("file:")) {
                            long nowMs = android.os.SystemClock.elapsedRealtime();
                            if (reconnectAttempts == 0) dropAt = nowMs;
                            boolean fast = reconnectAttempts < RECONNECT_DELAYS_MS.length;
                            // بعد المحاولات السريعة نكمل بهدوء (الإنترنت قد يغيب دقائق ثم يعود). لمحتوى كان يعمل
                            // فقط؛ الذي لم يفتح أصلاً يُفحص سببه فوراً بدل دقائق أمام علامة التحميل
                            if (everReady && (fast || nowMs - dropAt < RECONNECT_GIVE_UP_MS)) {
                                videoUrl = lastGoodUrl != null ? lastGoodUrl : videoUrl;
                                savePosition(); // لو أغلق المشغل أثناء الانتظار يستأنف من نفس الدقيقة
                                long delay = fast ? RECONNECT_DELAYS_MS[reconnectAttempts] : RECONNECT_SLOW_MS;
                                reconnectAttempts++;
                                if (fast) com.almezo.servers.nat.StreamStats.reconnect();
                                if (reconnectAttempts == 1) {
                                    com.almezo.servers.nat.Ui.toast(PlayerActivity.this, connLoss
                                            ? "انقطع الاتصال، جاري إعادة الاتصال تلقائياً..."
                                            : tr("توقف البث من السيرفر، جاري إعادة تشغيله تلقائيًا...", "The server stopped the stream, restarting it automatically..."));
                                } else if (reconnectAttempts == RECONNECT_DELAYS_MS.length + 1) {
                                    com.almezo.servers.nat.Ui.toast(PlayerActivity.this, connLoss
                                            ? tr("ما زال الإنترنت منقطعًا — يكمل المشغل وحده فور عودته", "The internet is still down — the player continues by itself when it is back")
                                            : tr("ما زال البث متوقفًا من السيرفر — نواصل المحاولة", "The server has not restarted the stream yet — still trying"), true);
                                }
                                handler.removeCallbacks(reconnectRunnable);
                                reconnectPending = true;
                                handler.postDelayed(reconnectRunnable, delay);
                                return;
                            }
                        }

                        // زر التشغيل يعيد المحاولة بالرابط الذي اشتغل فعلاً، وإلا بالأصلي (لا بآخر امتداد مجرَّب)
                        if (!isLiveStream) {
                            savePosition();
                            if (lastGoodUrl != null) videoUrl = lastGoodUrl;
                            else if (originalUrl != null) videoUrl = originalUrl;
                        }
                        String why = device ? "device" : busy ? "busy" : connLoss ? "net"
                                : firstWhy.isEmpty() ? "server" : firstWhy;
                        playbackFailed(why, busy || connLoss ? code : firstCode);
                    } catch (Throwable t) {
                        Log.w(TAG, "onPlayerError error", t);
                    }
                }
            });

            startTickers();
            startMediaSession();
            refreshPlayUi();
            resetControlsHideTimer();
            setupQueueUi();

        } catch (Throwable t) {
            Log.e(TAG, "Error initializing ExoPlayer", t);
            com.almezo.servers.nat.Ui.toast(this, "خطأ في تشغيل الوسائط: " + t.getMessage());
            finish();
        }
    }

    /** فتح مؤجل للمحتوى الموجود في المشغل: بعد إغلاق مشغل قديم أو تنزيل جارٍ، أو عند الرجوع من الخلفية. */
    private final Runnable firstOpen = this::openLoadedItem;

    private void openLoadedItem() {
        if (deferIfHidden(firstOpen)) return;
        switchPending = false;
        if (player == null || isFinishing()) return;
        if (isLiveStream) player.seekToDefaultPosition(); // المباشر من لحظته، والفيلم من موضعه
        player.prepare();
        player.setPlayWhenReady(mayPlay());
    }

    /**
     * موضع فتح الفيلم/الحلقة: لحظة من «لحظاتي»، أو آخر دقيقة وصل إليها، أو 0. يُعطى للمشغل مع الرابط
     * نفسه، فيفتح من مكانه مباشرة؛ كان يعرض أول الفيلم ثم يقفز (اتصال زائد وثوانٍ ضائعة في النت الضعيف).
     */
    private long startPositionMs() {
        if (isLiveStream) return 0;
        if (forcedStartMs >= 0) return forcedStartMs;
        long moment = getIntent() != null ? getIntent().getLongExtra("momentMs", -1) : -1;
        if (moment >= 0 && !momentApplied) return moment;
        if (contentKey == null || store == null) return 0;
        long[] saved = store.position(contentKey);
        if (saved == null) return 0;
        long pos = saved[0], dur = saved.length > 1 ? saved[1] : 0;
        return pos < 30000 || (dur > 0 && pos > dur - 90000) ? 0 : pos;
    }

    /** موضع مفروض لإعادة فتح المحتوى نفسه في الجلسة (-1 = لا يوجد)، والموضع الذي فُتح به المحتوى الحالي. */
    private long forcedStartMs = -1, openedAtMs = 0;

    private void setItem(MediaItem item) {
        openedAtMs = startPositionMs();
        if (openedAtMs > 0) player.setMediaItem(item, openedAtMs);
        else player.setMediaItem(item);
    }

    /** الملف على السيرفر صار أقصر من الموضع المحفوظ: ينتهي فور فتحه، فنبدأه من أوله بدل الانتقال للحلقة التالية. */
    private boolean restartIfBeyondEnd() {
        long dur = player != null ? player.getDuration() : C.TIME_UNSET;
        if (openedAtMs <= 0 || dur <= 0 || openedAtMs < dur - 5000 || stableSecs > 3) return false;
        openedAtMs = 0;
        resumeChecked = true;
        player.seekTo(0);
        return true;
    }

    /**
     * قناة مباشرة وصلت إلى «النهاية»: السيرفر أغلق الاتصال بلا خطأ (إعادة تشغيل القناة، أو قائمة منتهية).
     * كانت الصورة تتجمد وزر التشغيل لا يفعل شيئاً. نفتحها من جديد بمهلات متباعدة.
     */
    private void onLiveEnded() {
        if (player == null) return;
        android.util.Log.d("MZNET", "live ended #" + (liveEndCount + 1));
        if (liveEndCount == 0) com.almezo.servers.nat.StreamStats.reconnect();
        handler.removeCallbacks(reconnectRunnable);
        if (liveEndCount >= (everReady ? LIVE_END_MAX : 3)) {
            player.stop();
            playbackFailed("stopped", 0);
            return;
        }
        long delay = LIVE_END_DELAYS_MS[Math.min(liveEndCount, LIVE_END_DELAYS_MS.length - 1)];
        liveEndCount++;
        reconnectPending = true;
        player.stop();
        handler.postDelayed(reconnectRunnable, delay);
        refreshPlayUi();
    }

    // ==========================================
    // رجوع الإنترنت أثناء الانتظار
    // ==========================================
    private android.net.ConnectivityManager.NetworkCallback netCallback;
    private volatile boolean netValidated, netDropped;
    private final Runnable netBackRunnable = this::onNetworkBack;

    private void watchNetwork(boolean on) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager)
                    getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            if (on && netCallback == null) {
                android.net.ConnectivityManager.NetworkCallback cb = new android.net.ConnectivityManager.NetworkCallback() {
                    @Override
                    public void onAvailable(@androidx.annotation.NonNull android.net.Network n) {
                        handler.removeCallbacks(netBackRunnable);
                        handler.post(netBackRunnable);
                    }

                    @Override
                    public void onCapabilitiesChanged(@androidx.annotation.NonNull android.net.Network n,
                                                      @androidx.annotation.NonNull android.net.NetworkCapabilities caps) {
                        // الواي فاي متصل لكن الإنترنت كان مقطوعاً خلفه ثم عاد
                        boolean ok = caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                        if (ok && !netValidated) {
                            handler.removeCallbacks(netBackRunnable);
                            handler.post(netBackRunnable);
                        }
                        netValidated = ok;
                    }

                    @Override
                    public void onLost(@androidx.annotation.NonNull android.net.Network n) {
                        netValidated = false;
                        netDropped = true;
                        com.almezo.servers.nat.PanelGuard.forget();
                    }
                };
                cm.registerDefaultNetworkCallback(cb);
                netCallback = cb;
            } else if (!on && netCallback != null) {
                android.net.ConnectivityManager.NetworkCallback cb = netCallback;
                netCallback = null;
                cm.unregisterNetworkCallback(cb);
            }
        } catch (Throwable t) {
            Log.w(TAG, "network watch", t);
        }
    }

    /** الشبكة رجعت: لا داعي لانتظار موعد المحاولة التالية، ولا لضغطة من المشاهد لو كنا توقفنا. */
    private void onNetworkBack() {
        if (player == null || isFinishing() || !started || player.getPlaybackState() != Player.STATE_IDLE) return;
        if (reconnectPending) {
            android.util.Log.d("MZNET", "network back -> reconnect now");
            handler.removeCallbacks(reconnectRunnable);
            handler.postDelayed(reconnectRunnable, 800);
        } else if (!switchPending && !isUserPaused && (netFailed
                || (failNet != null && (netDropped || !failNet.equals(com.almezo.servers.nat.PanelGuard.network()))))) {
            // رجع الإنترنت، أو انتقل الجهاز إلى شبكة غير التي رفضها السيرفر (بيانات الهاتف أو VPN أو راوتر أُعيد تشغيله)
            android.util.Log.d("MZNET", "network back -> retry");
            retryNow();
        }
    }

    // ==========================================
    // أزرار سماعة البلوتوث والسيارة والمساعد الصوتي (تشغيل، إيقاف، التالي، السابق)
    // ==========================================
    private android.media.session.MediaSession mediaSession;
    private String sessionTitle;

    @SuppressWarnings("deprecation") // الراية مطلوبة على أندرويد 7 فقط، وما بعده يتجاهلها
    private void startMediaSession() {
        try {
            if (mediaSession == null) {
                mediaSession = new android.media.session.MediaSession(this, "ALmEz0Player");
                mediaSession.setFlags(android.media.session.MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                        | android.media.session.MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
                mediaSession.setCallback(new android.media.session.MediaSession.Callback() {
                    @Override public void onPlay() { if (sessionReady()) userPlay(true); }
                    @Override public void onPause() { if (sessionReady()) userPlay(false); }
                    @Override public void onStop() { if (sessionReady()) userPlay(false); }
                    @Override public void onSkipToNext() { if (sessionReady()) sessionSkip(1); }
                    @Override public void onSkipToPrevious() { if (sessionReady()) sessionSkip(-1); }
                    @Override public void onFastForward() { if (sessionReady() && !isLiveStream) seekRelative(10000); }
                    @Override public void onRewind() { if (sessionReady() && !isLiveStream) seekRelative(-10000); }
                    @Override public void onSeekTo(long pos) { if (sessionReady() && !isLiveStream) player.seekTo(Math.max(0, pos)); }
                }, handler);
            }
            mediaSession.setActive(started);
            updateMediaSession();
        } catch (Throwable t) {
            Log.w(TAG, "media session", t);
        }
    }

    /** المشغل مخفي: زر السماعة لا يشغّل صوتاً بلا صورة من خلفية الجهاز. */
    private boolean sessionReady() { return player != null && started && !isFinishing(); }

    private void sessionSkip(int dir) {
        if (queue == null || queue.size() < 2) return;
        if (isLiveStream) zap(dir);
        else if (dir > 0) playNext();
        else playPrevious();
    }

    private void updateMediaSession() {
        if (mediaSession == null || player == null) return;
        try {
            long actions = android.media.session.PlaybackState.ACTION_PLAY | android.media.session.PlaybackState.ACTION_PAUSE
                    | android.media.session.PlaybackState.ACTION_PLAY_PAUSE | android.media.session.PlaybackState.ACTION_STOP;
            if (!isLiveStream) actions |= android.media.session.PlaybackState.ACTION_SEEK_TO
                    | android.media.session.PlaybackState.ACTION_FAST_FORWARD | android.media.session.PlaybackState.ACTION_REWIND;
            if (queue != null && queue.size() > 1) actions |= android.media.session.PlaybackState.ACTION_SKIP_TO_NEXT
                    | android.media.session.PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            boolean playing = showsPlaying();
            mediaSession.setPlaybackState(new android.media.session.PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? android.media.session.PlaybackState.STATE_PLAYING : android.media.session.PlaybackState.STATE_PAUSED,
                            isLiveStream ? android.media.session.PlaybackState.PLAYBACK_POSITION_UNKNOWN : Math.max(0, player.getCurrentPosition()),
                            playing ? player.getPlaybackParameters().speed : 0f)
                    .build());
            String t = currentTitle();
            if (!t.equals(sessionTitle)) {
                sessionTitle = t;
                mediaSession.setMetadata(new android.media.MediaMetadata.Builder()
                        .putString(android.media.MediaMetadata.METADATA_KEY_TITLE, t).build());
            }
        } catch (Throwable t) {
            Log.w(TAG, "media session state", t);
        }
    }

    /** بلا وجهة محدّدة: يعود التركيز إلى آخر زر كان عليه المستخدم، لا إلى زر التشغيل دائماً. */
    private void showControls() {
        showControls(null);
    }

    private void showControls(View focusTarget) {
        if (isScreenLocked || isInPipNow() || failVisible()) return;
        try {
            if (controlsOverlay != null) {
                boolean reveal = controlsOverlay.getVisibility() != View.VISIBLE;
                controlsOverlay.setVisibility(View.VISIBLE);
                if (reveal && !isLiveStream && player != null) {
                    renderProgress(player.getDuration(), player.getCurrentPosition());
                }
            }
            try { renderConnHealth(); } catch (Throwable ignored) { }
            syncVolumeSlider();
            if (!isTvDevice && !usingRemote) {
                if (btnLock != null) btnLock.setVisibility(View.VISIBLE);
                if (layoutBrightnessSlider != null) {
                    layoutBrightnessSlider.setVisibility(View.VISIBLE);
                }
                if (layoutVolumeSlider != null) {
                    layoutVolumeSlider.setVisibility(View.VISIBLE);
                }
            } else {
                if (btnLock != null) btnLock.setVisibility(View.GONE);
                if (layoutBrightnessSlider != null) {
                    layoutBrightnessSlider.setVisibility(View.GONE);
                }
                if (layoutVolumeSlider != null) {
                    layoutVolumeSlider.setVisibility(View.GONE);
                }
            }

            if (isLiveStream) {
                if (layoutSeekbarRow != null) layoutSeekbarRow.setVisibility(View.GONE);
                if (seekBar != null) seekBar.setVisibility(View.GONE);
                if (tvDuration != null) tvDuration.setVisibility(View.GONE);
                if (tvPosition != null) tvPosition.setVisibility(View.GONE);
                if (btnRewind10 != null) btnRewind10.setVisibility(View.GONE);
                if (btnForward10 != null) btnForward10.setVisibility(View.GONE);
                if (btnSpeed != null) btnSpeed.setVisibility(View.GONE);
                if (badgeLiveIndicator != null) badgeLiveIndicator.setVisibility(View.VISIBLE);
            } else {
                if (layoutSeekbarRow != null) layoutSeekbarRow.setVisibility(View.VISIBLE);
                if (seekBar != null) seekBar.setVisibility(View.VISIBLE);
                if (tvDuration != null) tvDuration.setVisibility(View.VISIBLE);
                if (tvPosition != null) tvPosition.setVisibility(View.VISIBLE);
                if (btnRewind10 != null) btnRewind10.setVisibility(View.VISIBLE);
                if (btnForward10 != null) btnForward10.setVisibility(View.VISIBLE);
            }

            resetControlsHideTimer();
            if (isTvDevice || usingRemote) {
                View preferred = focusTarget != null ? focusTarget : lastFocusedControl;
                View target = preferred != null && preferred.getVisibility() == View.VISIBLE ? preferred : btnPlayPause;
                // وجهة صريحة (شريط التقديم مثلاً) تُحترم دائماً، وإلا لا ننقل التركيز إن كان داخل الطبقة أصلاً
                if (target != null && (focusTarget != null || !controlsFocused())) target.requestFocus();
            }
        } catch (Throwable t) {
            Log.w(TAG, "showControls error", t);
        }
    }

    private void hideControls() {
        try {
            if (player != null && !isUserSeeking) {
                if (settingsDrawerOverlay != null && settingsDrawerOverlay.getVisibility() == View.VISIBLE) {
                    return; // Don't hide while settings drawer is open
                }
                if (controlsOverlay != null) {
                    // نحفظ موضع التركيز قبل الإخفاء ليعود إليه المستخدم عند ظهور الطبقة مجدداً
                    View focused = getCurrentFocus();
                    if (focused != null && controlsFocused()) lastFocusedControl = focused;
                    controlsOverlay.setVisibility(View.GONE);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "hideControls error", t);
        }
    }

    private void resetControlsHideTimer() {
        try {
            handler.removeCallbacks(hideControlsRunnable);
            // على التلفاز التنقل بالريموت أبطأ من اللمس (زر لكل خطوة)، و4.5 ثانية كانت تُخفي
            // الطبقة في منتصف تنقل المستخدم بين الأزرار.
            handler.postDelayed(hideControlsRunnable, (isTvDevice || usingRemote) ? 8000 : 4500);
        } catch (Throwable ignored) { }
    }

    // ==========================================
    // فشل التشغيل: السبب الحقيقي وما يفعله المشاهد
    // ==========================================
    /** زر عابر أعلى الشاشة: اقتراح الوضع الضعيف، أو ملاحظة عن صيغة لا يعرضها الجهاز. */
    private android.widget.TextView reportChip;
    private final Runnable hideReportChipRunnable = this::hideReportChip;

    /** فاحص المحتوى الحالي، يُنشأ مع أول رفض. */
    private com.almezo.servers.nat.PlayDoctor doctor() {
        if (doctor == null) doctor = new com.almezo.servers.nat.PlayDoctor(this, videoUrl, statsKind());
        return doctor;
    }

    private boolean failVisible() { return failPanel != null && failPanel.visible(); }

    /** محتوى آخر أو محاولة جديدة: نتيجة الفحص السابق لم تعد تعنينا. */
    private void clearFailure() {
        if (doctor != null) {
            doctor.cancel();
            doctor = null;
        }
        failNet = null;
        netFailed = false;
        silentSecs = 0;
        handler.removeCallbacks(offlineWatch);
        if (failPanel != null) failPanel.hide();
    }

    /**
     * لا إنترنت: طلب صغير كل 10 ثوانٍ (لا يذهب إلى سيرفر الاشتراك) ثم نكمل وحدنا. أجهزة كثيرة لا تُبلغ
     * التطبيق حين يعود الإنترنت خلف واي فاي بقي متصلاً.
     */
    private final Runnable offlineWatch = this::checkInternet;

    private void checkInternet() {
        if (!netFailed || !failVisible() || !started || isFinishing()) return;
        com.almezo.servers.nat.Work.NET.execute(() -> {
            boolean ok = com.almezo.servers.nat.PlayDoctor.internet();
            handler.post(() -> {
                if (!netFailed || !failVisible() || player == null) return;
                if (ok) onNetworkBack();
                else handler.postDelayed(offlineWatch, 10_000L);
            });
        });
    }

    /** السيرفر رفض محاولة من محاولات الفتح (تتكرر وحدها بهدوء): نسأل في الخلفية هل الانتظار مفيد. */
    private void onRefusedWhileOpening(int count, int code) {
        if (player == null || isFinishing() || failVisible()) return;
        doctor().onRefused(count, code);
        if (everReady || itemRetried) return;
        if (count >= 2 && doctor.sayInUse()) {
            com.almezo.servers.nat.Ui.toast(this, tr("اشتراكك مفتوح على جهاز آخر، ننتظر إغلاقه...",
                    "Your subscription is open on another device, waiting for it to close..."));
        } else if (count == 2) {
            com.almezo.servers.nat.Ui.toast(this, code >= 500 && code < 600
                    ? tr("في السيرفر عطل مؤقت (" + code + ")، نعيد المحاولة تلقائيًا...", "Temporary server problem (" + code + "), trying again automatically...")
                    : tr("لم يقبل السيرفر التشغيل بعد، نعيد المحاولة تلقائيًا...", "The server has not accepted playback yet, trying again automatically..."));
        }
    }

    /**
     * فشل نهائي: المشغل متوقف الآن ولا اتصال مفتوح. لوحة السبب تظهر فوراً وتكتمل بعد الفحص (ثانية أو اثنتان).
     *
     * @param why  التصنيف الأول: device أو stopped أو net أو busy أو missing أو file أو server
     * @param code رمز السيرفر، أو 0
     */
    private void playbackFailed(String why, int code) {
        com.almezo.servers.nat.StreamStats.content(this, statsKind(), currentTitle());
        com.almezo.servers.nat.StreamStats.failed("stopped".equals(why) ? "server" : why);
        endTsTrial();
        refreshPlayUi();
        final boolean local = videoUrl == null || videoUrl.startsWith("file:");
        final String title = currentTitle(), kind = isLiveStream ? "live" : isSeriesNow() ? "series" : "movie";
        final boolean hasNext = queue != null && queue.size() > 1 && (isLiveStream || PlayQueue.index() < queue.size() - 1);
        openFailPanel();
        if ("device".equals(why)) {
            String[] w = deviceFailText();
            failPanel.showDevice(w[0], w[1], title, kind, hasNext, failMark(codec == null ? "" : formatName(codec.video).replaceAll("[()]", "")));
        } else if (local) {
            failPanel.showDevice(tr("تعذر فتح الملف المنزّل", "Cannot open the downloaded file"),
                    tr("ربما نُقل الملف أو حُذف من جهازك. احذفه من صفحة التنزيلات، ثم نزّله من جديد.",
                            "The file may have been moved or deleted. Remove it from Downloads, then download it again."),
                    title, kind, hasNext, failMark(""));
        } else if ("stopped".equals(why)) {
            showFailure(new com.almezo.servers.nat.PlayDoctor.Result(com.almezo.servers.nat.FailPanel.STOPPED, 0), title, kind, hasNext);
        } else {
            failPanel.checking(title, kind, hasNext);
            doctor().diagnose(code, "file".equals(why), r -> {
                if (player == null || isFinishing() || !failVisible()) return;
                if (com.almezo.servers.nat.PlayDoctor.MOVED.equals(r.why)) {
                    followServer(r.host);
                } else if (r.othersOpen && !itemRetried && code != 404 && code != 410) {
                    // بقية المحتوى يفتح: الرفض كان عابراً على الأغلب، فمحاولة أخيرة وحدنا بعد مهلة إغلاق اتصال الفحص
                    itemRetried = true;
                    // والقناة بصيغتها الثانية: ربما يمنع السيرفر الأولى لهذا الاشتراك
                    if (isLiveStream && liveOnly.isEmpty() && !isWeakMode()) liveAlt = !liveAlt;
                    switchPending = true;
                    clearFailure();
                    refreshPlayUi();
                    handler.removeCallbacks(retryRunnable);
                    handler.postDelayed(retryRunnable, SWITCH_GAP_MS);
                } else {
                    showFailure(r, title, kind, hasNext);
                }
            });
        }
        if (isTvDevice || usingRemote) failPanel.focus();
    }

    private final Runnable retryRunnable = () -> {
        switchPending = false;
        if (player != null && !isFinishing()) retryNow();
    };

    private void showFailure(com.almezo.servers.nat.PlayDoctor.Result r, String title, String kind, boolean hasNext) {
        com.almezo.servers.nat.StreamStats.reason(r.why, r.code, r.isp);
        android.util.Log.d("MZNET", "failed: " + r.why + " " + r.code);
        netFailed = com.almezo.servers.nat.PlayDoctor.OFFLINE.equals(r.why);
        failNet = r.network() ? com.almezo.servers.nat.PanelGuard.network() : null;
        netDropped = false;
        handler.removeCallbacks(offlineWatch);
        if (netFailed) handler.postDelayed(offlineWatch, 10_000L);
        failPanel.show(r, title, kind, hasNext, failMark(""));
        if (isTvDevice || usingRemote) failPanel.focus();
    }

    /** السطر الصغير أسفل اللوحة: من يصوّر الشاشة لنا نعرف منه السيرفر والنسخة. */
    private String failMark(String first) {
        String server = "";
        try {
            Models.Account acc = store != null ? store.active() : null;
            com.almezo.servers.nat.Servers.Server srv = acc == null ? null : com.almezo.servers.nat.Servers.find(acc.serverCode);
            if (srv != null) server = srv.name;
        } catch (Throwable ignored) { }
        StringBuilder b = new StringBuilder();
        String version = "";
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Throwable ignored) { }
        for (String s : new String[]{first == null || first.isEmpty() ? "" : "\u2068" + first + "\u2069", server, version}) {
            if (s != null && !s.isEmpty()) b.append(b.length() == 0 ? "" : " · ").append(s);
        }
        return b.toString();
    }

    private void openFailPanel() {
        if (failPanel == null) {
            failPanel = new com.almezo.servers.nat.FailPanel(this, findViewById(R.id.player_root), settingsDrawerOverlay,
                    new com.almezo.servers.nat.FailPanel.Host() {
                        @Override public void retry() { itemRetried = liveAlt = false; if (player != null) retryNow(); }
                        @Override public void next() { playNext(); }
                        @Override public void report(String issue, String note) { openFailureReport(issue, note); }
                        @Override public void contact(boolean renew) { contactUs(renew); }
                        @Override public void close() { finish(); }
                    });
        }
        // القفل كان يترك المشاهد أمام شاشة سوداء بلا أزرار
        isScreenLocked = false;
        handler.removeCallbacks(hideUnlockRunnable);
        if (btnUnlockScreen != null) btnUnlockScreen.setVisibility(View.GONE);
        handler.removeCallbacks(hideOsdRunnable);
        handler.removeCallbacks(hideResumeRunnable);
        for (View v : new View[]{controlsOverlay, tvBufferNote, osdChannel, resumeChip, tvSeekFeedback, reportChip}) {
            if (v != null) v.setVisibility(View.GONE);
        }
        failPanel.compact(isInPipNow());
    }

    /** غيّر المدير عنوان السيرفر والمحتوى مفتوح بالعنوان القديم: نكمل بالجديد بلا رسالة. */
    private void followServer(String host) {
        for (String u : new String[]{videoUrl, originalUrl, lastGoodUrl}) {
            int at = u == null ? -1 : u.indexOf('/', u.indexOf("://") + 3);
            if (at <= 0) continue;
            String old = u.substring(0, at), now = host + u.substring(at);
            PlayQueue.rehost(old, host);
            if (u.equals(videoUrl)) videoUrl = now;
            if (u.equals(originalUrl)) originalUrl = now;
            if (u.equals(lastGoodUrl)) lastGoodUrl = now;
        }
        if (queue != null) queue = PlayQueue.entries();
        connHealth.content(originalUrl);
        android.util.Log.d("MZNET", "server moved -> retry on the new address");
        retryNow();
    }

    private void openFailureReport(String issue, String note) {
        com.almezo.servers.nat.FeedbackDialog.Prefill p = new com.almezo.servers.nat.FeedbackDialog.Prefill();
        p.category = "stream";
        p.contentType = isLiveStream ? "live" : isSeriesNow() ? "series" : "movie";
        p.contentName = currentTitle();
        p.issue = issue;
        p.note = note;
        com.almezo.servers.nat.FeedbackDialog.show(this, p);
    }

    /** تجديد الاشتراك أو السؤال عنه عبر واتساب، برسالة جاهزة كل معلومة فيها في سطر. */
    private void contactUs(boolean renew) {
        Models.Account acc = store != null ? store.active() : null;
        com.almezo.servers.nat.Servers.Server srv = acc == null ? null : com.almezo.servers.nat.Servers.find(acc.serverCode);
        String server = srv != null ? srv.name : "IPTV", user = acc == null || acc.username == null ? "" : acc.username;
        String msg = renew ? com.almezo.servers.nat.ExpiryReminder.renewMessage(server, user, true)
                : "السلام عليكم ورحمة الله وبركاته،\nاشتراكي لا يعمل، وأحتاج إلى مساعدتكم.\nالسيرفر: " + server + "\nاسم المستخدم: " + user;
        try {
            startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                    Uri.parse("https://wa.me/218945772649?text=" + Uri.encode(msg))));
        } catch (Throwable t) {
            // أجهزة التلفاز بلا واتساب ولا متصفح
            com.almezo.servers.nat.Ui.toast(this, tr("لا يمكن فتح واتساب على هذا الجهاز — راسلنا من هاتفك على الرقم \u20660945772649\u2069",
                    "WhatsApp cannot be opened on this device — message us from your phone on \u20660945772649\u2069"), true);
        }
    }

    // ---------------------------------------------------------------- صيغة لا يدعمها الجهاز

    /** صيغة المحتوى المفتوح وهل الجهاز يدعمها (null قبل ما تنقرا المسارات). */
    private com.almezo.servers.nat.CodecInfo codec;
    /** طلعت صورة فعلية للمحتوى الحالي. */
    private boolean sawFrame;
    /** سبب أول فشل ورمزه: تجربة امتدادات ثانية تنتهي ديما بـ404 وتغطّي السبب الأصلي. */
    private String firstWhy = "";
    private int firstCode;
    private boolean decoderRetried, pictureNoted, soundNoted;
    private com.almezo.servers.nat.AudioFallback audioFallback;
    /** وقت التكبير: صوت الفيلم ينزل للربع ويرجع بعده لنفس مستواه */
    private float volumeBeforeDuck = -1f;
    private final java.util.function.Consumer<Boolean> prayerDuck = on -> {
        if (player == null) return;
        if (on && volumeBeforeDuck < 0) { volumeBeforeDuck = player.getVolume(); player.setVolume(volumeBeforeDuck * 0.25f); }
        else if (!on && volumeBeforeDuck >= 0) { player.setVolume(volumeBeforeDuck); volumeBeforeDuck = -1f; }
    };
    /** حنا اللي طفّينا الصوت (ما في حتى طريقة تشغّله): يرجع مع المحتوى الجاي */
    private boolean audioOffByUs;
    private int noFrameSecs, playedSecs;
    /** بلا ولا صورة والملف واصل كذا ثانية = الجهاز ما يعرضش الفيديو (أطول لو الجهاز يعلن إنه يدعم الصيغة). */
    private static final int NO_PICTURE_SECS = 6, NO_PICTURE_SURE_SECS = 15;

    private void resetPictureCheck() {
        codec = null;
        sawFrame = false;
        firstWhy = "";
        firstCode = 0;
        decoderRetried = pictureNoted = soundNoted = false;
        noFrameSecs = playedSecs = 0;
        if (audioFallback != null) audioFallback.resetForNewContent();
        if (audioOffByUs && player != null) {
            audioOffByUs = false;
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false).build());
        }
        hideReportChip(); // رسالة المحتوى اللي قبله
    }

    private String tr(String ar, String en) {
        return com.almezo.servers.nat.Lang.isEnglish(this) ? en : ar;
    }

    /** حلقة مسلسل، من السيرفر أو من الجهاز. */
    private boolean isSeriesNow() {
        return (contentKey != null && contentKey.startsWith("ep:")) || (videoUrl != null && videoUrl.contains("/series/"));
    }

    private String whatItIs() {
        if (isLiveStream) return "هذه القناة";
        return isSeriesNow() ? "هذه الحلقة" : "هذا الفيلم";
    }

    /** طلعت صورة. لو كنا شكّينا في الجهاز فكان تأخير بس: نشيلوا الرسالة والتشخيص من الإحصائيات. */
    private void onPicture() {
        sawFrame = true;
        if (!pictureNoted) return;
        pictureNoted = false;
        com.almezo.servers.nat.StreamStats.pictureArrived();
        hideReportChip();
    }

    private void noteFormat() {
        if (codec != null) com.almezo.servers.nat.StreamStats.format(codec.video, codec.audio);
    }

    private boolean videoTurnedOff() {
        return player != null && player.getTrackSelectionParameters().disabledTrackTypes.contains(C.TRACK_TYPE_VIDEO);
    }

    private boolean audioTurnedOff() {
        return player != null && player.getTrackSelectionParameters().disabledTrackTypes.contains(C.TRACK_TYPE_AUDIO);
    }

    private static String failureReason(PlaybackException e, boolean busy, boolean device) {
        if (device) return "device";
        if (busy) return "busy";
        int http = httpCode(e);
        if (http == 404 || http == 410) return "missing";
        if (com.almezo.servers.nat.CodecInfo.isFileError(e)) return "file";
        return isNetworkError(e) ? "net" : "server";
    }

    /**
     * المفكك وقف والجهاز يقول إنه يدعم الصيغة (أو الصورة كانت شغالة): خلل عابر (مفكك مشغول ببرنامج ثاني
     * مثلاً)، فنعاودوا نفس الرابط مرة وحدة من نفس المكان. صيغة مش مدعومة من الأساس: لا إعادة.
     */
    private boolean retryDecoderOnce() {
        if (decoderRetried || player == null || !(sawFrame || (codec != null && !codec.videoDoubtful()))) return false;
        decoderRetried = true;
        handler.removeCallbacks(reconnectRunnable);
        reconnectPending = true;
        handler.postDelayed(reconnectRunnable, 700);
        return true;
    }

    /**
     * الصوت طاح (مفكك الجهاز أو مخرج الصوت): نعاودوا من نفس المكان بفك برمجي + ستيريو، بلا أي طلب
     * زايد على السيرفر غير إعادة الفتح العادية. لو طاح حتى البرمجي: الصورة تكمل بلا صوت ورسالة بالسبب.
     */
    private boolean handleAudioFailure(PlaybackException error) {
        if (audioFallback == null || player == null || audioTurnedOff()
                || !com.almezo.servers.nat.AudioFallback.isAudioFailure(error)) return false;
        Format af = com.almezo.servers.nat.AudioFallback.failedFormat(error);
        boolean multi = af != null && af.channelCount > 2;
        String what = com.almezo.servers.nat.AudioFallback.describe(af);
        if (audioFallback.useSoftware(multi)) {
            Log.w(TAG, "audio failed (" + what + ", " + error.getErrorCodeName() + ") -> software audio + stereo");
            if (!isLiveStream) savePosition();
            handler.removeCallbacks(reconnectRunnable);
            reconnectPending = true;
            // نفس مهلة تبديل الروابط: السيرفر يلحق يسكّر الاتصال القديم (اشتراك بخط واحد ما يطلعش «مشغول»)
            handler.postDelayed(reconnectRunnable, videoUrl != null && videoUrl.startsWith("file:") ? 300 : SWITCH_GAP_MS);
            return true;
        }
        // جرّبنا كل شي: الصورة تكمل بلا صوت، والعميل يعرف السبب الحقيقي
        Log.w(TAG, "audio failed even in software (" + what + ") -> picture only");
        audioOffByUs = true;
        soundNoted = true;
        com.almezo.servers.nat.StreamStats.noSound();
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true).build());
        handler.removeCallbacks(reconnectRunnable);
        reconnectPending = true;
        handler.postDelayed(reconnectRunnable, 300);
        String f = what.isEmpty() ? "" : " \u2068(" + what + ")\u2069";
        // «حتى بالطريقة البرمجية» بس لو جرّبناها فعلاً
        boolean soft = audioFallback.triedSoftware();
        showDeviceChip(tr("🔇  صوت " + whatItIs() + f + " لم يتمكن جهازك من تشغيله" + (soft ? " حتى بالطريقة البرمجية" : "") + " — تستمر الصورة دون صوت",
                "🔇  Your device could not play this audio" + f + (soft ? " even in software" : "") + " — picture continues without sound"));
        return true;
    }

    private String formatName(String f) {
        return f == null || f.isEmpty() ? "" : "(" + f.toUpperCase(java.util.Locale.ROOT).replace("10BIT", "10-bit") + ")";
    }

    private String unsupportedVideoText() {
        String f = formatName(codec != null ? codec.video : "");
        boolean series = videoUrl != null && videoUrl.contains("/series/");
        String what = isLiveStream ? "هذه القناة" : series ? "هذه الحلقة" : "هذا الفيلم";
        // الجهاز نفسه يعلن إن الصيغة فوق قدرته وما طلعتش صورة: نقولوها. غير هكي ممكن الملف تالف أو المفكك علّق
        if (codec != null && codec.videoDoubtful()) {
            return tr("⚠️  يبدو أن جهازك لا يدعم صيغة " + what + " \u2068" + f + "\u2069 — جرّب على جهاز آخر، أو اضغط هنا وأبلغنا",
                    "⚠️  Your device does not seem to support this video format " + f + " — try another device, or tap here to tell us");
        }
        return tr("⚠️  تعذّر عرض الصورة على جهازك — اخرج وجرّب مرة أخرى، وإن تكرر ذلك فاضغط هنا وأبلغنا",
                "⚠️  We could not show the picture on your device — go back and try again, or tap here to tell us");
    }

    /** {العنوان، الشرح} حين يتوقف التشغيل نفسه بسبب مفكك الجهاز. */
    private String[] deviceFailText() {
        if (sawFrame) return new String[]{tr("حدث خلل في عرض الفيديو على جهازك", "Your device had a problem showing this video"),
                tr("أعد المحاولة لتكمل من الموضع نفسه.", "Try again to continue from the same position.")};
        if (codec != null && codec.videoDoubtful()) {
            String f = formatName(codec.video);
            return new String[]{tr("لا يدعم جهازك صيغة " + whatItIs(), "Your device does not support this video format"),
                    tr("صيغة الفيديو \u2068" + f + "\u2069 أعلى من قدرة هذا الجهاز. شاهده على جهاز آخر، أو جرّب نسخة أخرى منه إن وُجدت في السيرفر.",
                            "The video format " + f + " is beyond what this device can play. Watch it on another device, or try another copy of it if the server has one.")};
        }
        return new String[]{tr("تعذر عرض الفيديو على جهازك", "Your device could not show this video"),
                tr("أغلق التطبيقات الأخرى ثم أعد المحاولة. إن تكرر ذلك فأبلغنا بالمشكلة.",
                        "Close other apps, then try again. If it keeps happening, report the problem to us.")};
    }

    /** ملاحظة عن الجهاز نفسه والتشغيل مستمر (صورة بلا صوت مثلاً): تبقى 20 ثانية، والضغط عليها يفتح البلاغ. */
    private void showDeviceChip(String text) {
        showActionChip(text, new int[]{0xF2B45309, 0xF2783A06}, () -> openFailureReport("لا تفتح", ""));
    }

    /**
     * كل ثانية: هل الصورة طالعة فعلاً؟ الجهاز اللي ما يفكّش الفيديو كان يعطي شاشة سودا والوقت يمشي، أو
     * علامة تحميل بلا نهاية والملف قاعد يوصل (مثبتين على محاكي أندرويد 7)، بلا أي رسالة وبلا سبب مسجَّل.
     */
    private void checkPicture(boolean playingReady) {
        if (codec == null || player == null || !playerVisible || isFinishing() || !player.getPlayWhenReady()) return;
        if (!sawFrame && renderedFrames() > 0) onPicture();
        if (codec.hasVideo && !sawFrame && !pictureNoted && !videoTurnedOff()) {
            // الملف وصل منه ما يكفي للتشغيل وما طلعتش صورة: التأخير من الجهاز لا من النت
            boolean fed = playingReady || (player.getPlaybackState() == Player.STATE_BUFFERING
                    && player.getTotalBufferedDuration() >= (isWeakMode() ? 10_000 : 3_000));
            noFrameSecs = fed ? noFrameSecs + 1 : 0;
            int limit = codec.videoImpossible() ? 2 : codec.videoDoubtful() ? NO_PICTURE_SECS : NO_PICTURE_SURE_SECS;
            // المباشر: أول صورة كاملة ممكن تتأخر، فنحكموا فيه بعدم الدعم الصريح فقط
            if (noFrameSecs >= limit && (!isLiveStream || codec.videoDoubtful())) {
                pictureNoted = true;
                com.almezo.servers.nat.StreamStats.noPicture();
                showDeviceChip(unsupportedVideoText());
            }
        }
        if (!playingReady) return;
        playedSecs++;
        if (codec.audioImpossible() && !audioTurnedOff() && !soundNoted && !pictureNoted && playedSecs >= 2) {
            soundNoted = true;
            com.almezo.servers.nat.StreamStats.noSound();
            String f = formatName(codec.audio);
            showDeviceChip(tr("🔇  جهازك لا يدعم صيغة الصوت هنا \u2068" + f + "\u2069 — تعمل الصورة دون صوت",
                    "🔇  Your device does not support this audio format " + f + " — picture only, no sound"));
        }
    }

    /** زر صغير أعلى الشاشة (يصله الريموت بسهم أعلى): بلاغ عن مشكلة، أو اقتراح وضع الإنترنت الضعيف. يختفي وحده بعد 20 ثانية. */
    private void showActionChip(String text, int[] colors, Runnable action) {
        try {
            if (isFinishing() || isInPipNow() || failVisible()) return;
            if (reportChip == null) {
                float d = getResources().getDisplayMetrics().density;
                android.widget.TextView chip = new android.widget.TextView(this);
                chip.setTextColor(Color.WHITE);
                chip.setTextSize(15);
                chip.setGravity(android.view.Gravity.CENTER);
                chip.setMaxWidth(Math.round(getResources().getDisplayMetrics().widthPixels * 0.8f));
                try { chip.setTypeface(androidx.core.content.res.ResourcesCompat.getFont(this, R.font.tajawal_extrabold)); } catch (Throwable ignored) { }
                chip.setPadding(Math.round(18 * d), Math.round(10 * d), Math.round(18 * d), Math.round(10 * d));
                chip.setFocusable(true);
                chip.setClickable(true);
                chip.setElevation(8 * d);
                android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                        android.view.Gravity.TOP | android.view.Gravity.CENTER_HORIZONTAL);
                lp.topMargin = Math.round(72 * d);
                ((ViewGroup) findViewById(android.R.id.content)).addView(chip, lp);
                reportChip = chip;
            }
            float d = getResources().getDisplayMetrics().density;
            reportChip.setText(text);
            android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable(
                    android.graphics.drawable.GradientDrawable.Orientation.TL_BR, colors);
            bg.setCornerRadius(999 * d);
            bg.setStroke(Math.round(1.5f * d), 0x99FFFFFF);
            android.graphics.drawable.GradientDrawable focused = (android.graphics.drawable.GradientDrawable) bg.getConstantState().newDrawable().mutate();
            focused.setStroke(Math.round(3 * d), Color.WHITE);
            android.graphics.drawable.StateListDrawable sl = new android.graphics.drawable.StateListDrawable();
            sl.addState(new int[]{android.R.attr.state_focused}, focused);
            sl.addState(new int[]{android.R.attr.state_pressed}, focused);
            sl.addState(new int[]{}, bg);
            reportChip.setBackground(sl);
            reportChip.setOnClickListener(v -> {
                hideReportChip();
                action.run();
            });
            reportChip.setVisibility(View.VISIBLE);
            reportChip.setAlpha(0f);
            reportChip.animate().alpha(1f).setDuration(250).start();
            handler.removeCallbacks(hideReportChipRunnable);
            handler.postDelayed(hideReportChipRunnable, 20_000L);
        } catch (Throwable t) {
            Log.w(TAG, "report chip error", t);
        }
    }

    private void hideReportChip() {
        handler.removeCallbacks(hideReportChipRunnable);
        if (reportChip != null && reportChip.getVisibility() == View.VISIBLE) {
            boolean hadFocus = reportChip.isFocused();
            reportChip.setVisibility(View.GONE);
            if (hadFocus && btnPlayPause != null) btnPlayPause.requestFocus();
        }
    }

    private static boolean isArrowKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_DPAD_UP || keyCode == KeyEvent.KEYCODE_DPAD_DOWN
                || keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT;
    }

    /** هل التركيز حالياً على أحد عناصر طبقة التحكم؟ (فلا ننقله للزر الرئيسي عند كل ضغطة) */
    private boolean controlsFocused() {
        View f = getCurrentFocus();
        while (f != null) {
            if (f == controlsOverlay) return true;
            f = f.getParent() instanceof View ? (View) f.getParent() : null;
        }
        return false;
    }

    /**
     * التقديم والتأخير بالريموت مع تسريع تدريجي عند الضغط المطوّل على السهم:
     * ضغطة عادية 10 ثوانٍ، ثم 30 ثانية، ثم دقيقة، ثم دقيقتان، حتى يمكن الوصول لأي نقطة في الفيلم بسرعة.
     */
    private void remoteSeek(boolean forward, int repeat) {
        long step = repeat < 4 ? 10000 : repeat < 12 ? 30000 : repeat < 24 ? 60000 : 120000;
        long delta = forward ? step : -step;
        seekRelativeDebounced(delta);
        long total = pendingSeekDeltaMs;
        showSeekFeedback((total >= 0 ? "+" : "-") + formatTime(Math.abs(total)));
        resetControlsHideTimer();
    }

    private MediaItem buildMediaItem(String url) {
        MediaItem.Builder b = new MediaItem.Builder().setUri(Uri.parse(url));
        if (isLiveStream || url.contains(".m3u8") || url.contains("/live/")) {
            if (!url.contains(".ts") && !url.contains(".mp4") && !url.contains(".mkv")) {
                b.setMimeType(androidx.media3.common.MimeTypes.APPLICATION_M3U8);
                // نقطة البداية نفسها في الوضعين (3 قطع وراء المباشر، قاعدة المحرك). كانت 20 ثانية في الوضع
                // الضعيف، وفي قوائم Xtream القصيرة هذا يعني أول القائمة بلا أي هامش فأول ضعف يطيّحنا برّاها
                // (نفس اللي انقاس على الكمبيوتر). الاحتياطي يتبني بعد البداية بالانتظار بعد التقطيع.
            }
        }
        return b.build();
    }

    private void fade(View v, boolean show) {
        if (v == null) return;
        if (show) {
            if (v.getVisibility() != View.VISIBLE) {
                v.setAlpha(0f);
                v.setTranslationY(24f * getResources().getDisplayMetrics().density);
                v.setVisibility(View.VISIBLE);
            }
            v.animate().alpha(1f).translationY(0).setDuration(220).start();
        } else if (v.getVisibility() == View.VISIBLE) {
            v.animate().alpha(0f).setDuration(200).withEndAction(() -> v.setVisibility(View.GONE)).start();
        }
    }

    // ---------------------------------------------------------------- قائمة التشغيل

    private void setupQueueUi() {
        boolean hasNext = queue != null && queue.size() > 1;
        if (btnNextItem != null) btnNextItem.setVisibility(hasNext ? View.VISIBLE : View.GONE);
        if (tvNextItem != null) tvNextItem.setText(isLiveStream ? tr("القناة التالية", "Next channel") : tr("الحلقة التالية", "Next episode"));
        if (btnPrevItem != null) btnPrevItem.setVisibility(hasNext ? View.VISIBLE : View.GONE);
        if (tvPrevItem != null) tvPrevItem.setText(isLiveStream ? tr("القناة السابقة", "Previous channel") : tr("الحلقة السابقة", "Previous episode"));
        if (isLiveStream && queue != null) showChannelOsd();
    }

    private void playNext() {
        if (queue == null || queue.size() < 2) return;
        if (!isLiveStream && PlayQueue.index() >= queue.size() - 1) {
            com.almezo.servers.nat.Ui.toast(this, "هذه آخر حلقة في الموسم");
            return;
        }
        playIndex(isLiveStream ? channelStep(1) : PlayQueue.index() + 1);
    }

    /** القناة التالية أو السابقة. عناوين الأقسام داخل القائمة («#### الرياضة ####») أسماء بلا بث فنتخطاها. */
    private int channelStep(int delta) {
        int n = queue.size(), at = PlayQueue.index();
        for (int k = 1; k < n; k++) {
            int i = (((at + delta * k) % n) + n) % n;
            if (!com.almezo.servers.nat.PlayDoctor.heading(queue.get(i).title)) return i;
        }
        return at;
    }

    /** الحلقة أو القناة السابقة: نفس منطق التالي بالاتجاه المعاكس. */
    private void playPrevious() {
        if (queue == null || queue.size() < 2) return;
        if (!isLiveStream && PlayQueue.index() <= 0) {
            com.almezo.servers.nat.Ui.toast(this, "هذه أول حلقة في الموسم");
            return;
        }
        playIndex(isLiveStream ? channelStep(-1) : PlayQueue.index() - 1);
    }

    private long lastZapAt = 0;

    /**
     * تبديل القناة من الريموت أو السماعة. الضغط المطوّل يرسل عشرات الضغطات في الثانية: نعرض قناة كل
     * خُمس ثانية، ولا يُفتح إلا آخر ما وقف عليه (ZAP_GAP_MS).
     */
    private void zap(int delta) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (queue == null || queue.size() < 2 || now - lastZapAt < 200) return;
        lastZapAt = now;
        playIndex(channelStep(delta));
    }

    /** تشغيل عنصر آخر من القائمة (قناة أو حلقة) داخل نفس المشغل دون إغلاقه. */
    private void playIndex(int i) {
        if (queue == null || queue.isEmpty() || player == null) return;
        if (!isLiveStream && (i < 0 || i >= queue.size())) return;
        savePosition();
        if (isLiveStream) {
            // «آخر قناة» هي التي كان يشاهدها، لا التي مرّ عليها
            if (zapFrom < 0) {
                zapFrom = PlayQueue.index();
                zapPrev = prevChannelIndex;
            }
            prevChannelIndex = i == zapFrom ? zapPrev : zapFrom;
        }
        updateLastChannelButton();
        reconnectAttempts = 0;
        liveEndCount = 0;
        netFailed = false;
        itemRetried = false;
        liveAlt = false;
        endTsTrial();
        clearFailure();
        if (errorPolicy != null) errorPolicy.setOpened(false);
        cancelReconnect();
        handler.removeCallbacks(retryRunnable);
        handler.removeCallbacks(reopenVodRunnable);
        handler.removeCallbacks(firstOpen);
        pendingVodPos = -1;
        forcedStartMs = -1;
        openOnReturn = null;
        momentApplied = true; // «لحظة» الفتح تخص أول محتوى فقط
        isUserPaused = false;
        everReady = false;
        lastGoodUrl = null;
        lastPlayingAt = 0L; // محتوى جديد: ما اشتغلش بعد
        lastPlayingKey = "";
        PlayQueue.setIndex(i);
        PlayQueue.Entry e = PlayQueue.current();
        if (e == null) return;
        planRatio = -1f; // نسبة النت للمحتوى تخص القناة/الحلقة اللي فاتت
        planTargetS = 0;
        planFrozen = false;
        planStep = 0;
        planOkSince = 0;
        // التنزيل المسبق للحلقة اللي فاتت يوقف فوراً (اتصاله يتسكّر قبل اتصال الجديدة)
        if (readAhead != null) {
            readAhead.reset();
            readAhead.setEnabled(isWeakMode() && !isLiveStream && e.url.startsWith("http"));
        }
        handler.removeCallbacks(nextCountdownRunnable);
        handler.removeCallbacks(openPendingItem);
        if (nextPanel != null) nextPanel.setVisibility(View.GONE);
        if (resumeChip != null) resumeChip.setVisibility(View.GONE);
        videoUrl = e.url;
        originalUrl = e.url;
        connHealth.content(originalUrl);
        contentKey = e.key;
        syncDownloadPause();
        resumeChecked = false;
        isRetried = false;
        resetPictureCheck();
        vodExtTried = 0; // كان يتراكم عبر الحلقات فتقل محاولات كل حلقة تالية حتى تنعدم
        com.almezo.servers.nat.Lang.title(tvTitle, e.title);
        if (btnMoment != null) btnMoment.setVisibility(isLiveStream || contentKey == null ? View.GONE : View.VISIBLE);
        if (isLiveStream) refreshMatchCenter(null); // زر مباراة القناة السابقة يختفي حتى تُفتح الجديدة
        if (!e.url.startsWith("file:")) {
            /*
             * الحلقة من السيرفر: نغلق اتصال الحالية أولاً ثم نفتح التالية بعد مهلة. كان setMediaItem
             * على نفس المشغل يفتح التالية وتحميل الحالية ما زال جارياً (مثبت في المحاكي 30/9/2026:
             * ثلاثة اتصالات معاً)، فترفض اللوحة ذات الاتصال الواحد بـ 403. الضغط المتكرر يلغي
             * الفتح السابق المؤجل فلا يُفتح إلا آخر حلقة اختارها المستخدم.
             */
            try {
                player.stop();
                player.clearMediaItems();
            } catch (Throwable t) {
                Log.w(TAG, "playIndex stop error", t);
            }
            resetProgressUi();
            switchPending = true;
            refreshPlayUi();
            handler.postDelayed(openPendingItem, isLiveStream ? ZAP_GAP_MS : SWITCH_GAP_MS);
        } else {
            openCurrentItem();
        }
        if (isLiveStream) {
            showChannelOsd();
        } else {
            showControls();
        }
    }

    /** يفتح videoUrl في المشغل (فوراً، أو بعد مهلة الإغلاق في playIndex). */
    private void openCurrentItem() {
        if (deferIfHidden(openPendingItem)) return;
        switchPending = false;
        if (player == null || videoUrl == null) return;
        if (zapFrom >= 0) { // وقف على قناة: الآن فقط تُحسب مشاهدة
            zapFrom = -1;
            PlayQueue.Entry e = PlayQueue.current();
            if (isLiveStream && e != null) {
                refreshMatchCenter(e.title);
                try { if (store != null) store.recordContinueWatching(Models.LIVE, e.streamId); } catch (Throwable ignored) { }
            }
        }
        try {
            videoUrl = liveUrlForMode(videoUrl);
            syncTsLive();
            com.almezo.servers.nat.StreamStats.content(this, statsKind(), currentTitle());
            setItem(buildMediaItem(videoUrl));
            player.prepare();
            player.setPlayWhenReady(mayPlay());
        } catch (Throwable t) {
            Log.w(TAG, "openCurrentItem error", t);
        }
    }

    /**
     * الشريط والوقت لا يتحدثان حتى تُعرف مدة الحلقة الجديدة، فكانا يبقيان على وقت الحلقة السابقة
     * ويبدو أن التبديل لم يحدث. نصفّرهما فور اختيار الحلقة.
     */
    private void resetProgressUi() {
        if (seekBar != null) {
            seekBar.setProgress(0);
            seekBar.setSecondaryProgress(0);
        }
        if (tvPosition != null) tvPosition.setText(formatTime(0));
        if (tvDuration != null) tvDuration.setText(formatTime(0));
    }

    /** رمز HTTP في سلسلة أسباب الخطأ، أو 0 إن لم يكن رد HTTP. */
    private static int httpCode(Throwable t) {
        for (int i = 0; t != null && i < 8; i++, t = t.getCause()) {
            if (t instanceof androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) {
                return ((androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) t).responseCode;
            }
        }
        return 0;
    }

    private void cancelReconnect() {
        handler.removeCallbacks(reconnectRunnable);
        reconnectPending = false;
    }

    /** اسم القناة/الحلقة المعروضة الآن (تتغير بالتنقل داخل المشغل)، لا اسم ما فُتح أولاً. */
    /** هوية المحتوى الحالي للحضور: رابطه الأصلي (ثابت مع إعادة الاتصال) + اسمه. */
    private String playingContentKey() {
        return String.valueOf(originalUrl) + "|" + currentTitle();
    }

    /** نوع المحتوى لأرقام جودة البث: live/movie/series، وفارغ للملفات المنزّلة (ما تنحسبش). */
    private String statsKind() {
        if (videoUrl == null || videoUrl.startsWith("file:")) return "";
        if (isLiveStream) return "live";
        return videoUrl.contains("/series/") ? "series" : "movie";
    }

    private String currentTitle() {
        CharSequence shown = tvTitle != null ? tvTitle.getText() : null;
        if (shown != null && shown.length() > 0) return shown.toString();
        String t = getIntent() != null ? getIntent().getStringExtra("title") : null;
        return t == null ? "" : t;
    }

    /**
     * سياسة إعادة المحاولة.
     *
     * لوحات Xtream تسمح باتصال واحد للاشتراك، وتبقى تحسب الاتصال المغلق مفتوحاً بضع ثوانٍ. إعادات
     * ExoPlayer الافتراضية (بعد 0 ثم 1 ثم 2 ثانية) تنتهي قبل أن تُفرج اللوحة عن الاتصال. هنا ينتظر
     * رفض "مشغول" بهدوء (1.5 ثم 3 ثم 4.5 ثم 6 ثم 6 ثوانٍ = 21 ثانية، ستة طلبات)، إلا إن أكد الفحص
     * (PlayDoctor) أن الانتظار لن يفيد: ثلاثة طلبات بدل ستة على شبكة يرفضها السيرفر، فلا يطول حظرها.
     */
    private static final class PanelErrorPolicy extends androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy {
        /** يُستدعى من خيط التحميل. */
        interface Watch {
            void refused(int count, int code);
            boolean giveUp(int count);
        }

        private static final long[] BUSY_DELAYS_MS = {1500, 3000, 4500, 6000, 6000};
        private final Watch watch;
        /**
         * الأفلام والحلقات: الملف المفقود لا يُعاد (يُجرَّب الامتداد التالي). البث المباشر يُبقي
         * سلوك ExoPlayer الافتراضي لـ404، فمقاطع HLS تختفي من القائمة وتعود طبيعياً.
         */
        private volatile boolean failFastOnMissing;
        /** المحتوى يعمل الآن، والرابط بث متصل (ts) لا قائمة مقاطع. */
        private volatile boolean opened, direct;
        /** بداية سلسلة الأخطاء الحالية أثناء الفتح. */
        private long troubleAt;

        PanelErrorPolicy(boolean failFastOnMissing, Watch watch) {
            this.failFastOnMissing = failFastOnMissing;
            this.watch = watch;
        }

        /** الوضع الضعيف يجرب .ts: لو السيرفر قال "مش موجود" نرجعوا لـ m3u8 من أول رد، بلا تكرار الطلب. */
        void setFailFastOnMissing(boolean on) { failFastOnMissing = on; }

        void setOpened(boolean on) { opened = on; }

        void setDirect(boolean on) { direct = on; }

        @Override
        public long getRetryDelayMsFor(LoadErrorInfo info) {
            int code = httpCode(info.exception);
            if (code == 404 || code == 410) {
                if (failFastOnMissing) return C.TIME_UNSET;
                // قناة لم تفتح: إعادة واحدة تكفي. كانت القناة المتوقفة تأخذ 12 طلباً في 20 ثانية (6 لكل صيغة)
                if (!opened && (direct || info.mediaLoadData.dataType == C.DATA_TYPE_MANIFEST)) {
                    return info.errorCount < 2 ? 1500 : C.TIME_UNSET;
                }
            }
            if (com.almezo.servers.nat.PanelGuard.busy(code)) {
                watch.refused(info.errorCount, code);
                if (com.almezo.servers.nat.PanelGuard.refusal(code) && watch.giveUp(info.errorCount)) return C.TIME_UNSET;
                int i = info.errorCount - 1;
                return i >= 0 && i < BUSY_DELAYS_MS.length ? BUSY_DELAYS_MS[i] : C.TIME_UNSET;
            }
            long delay = super.getRetryDelayMsFor(info);
            if (code == 0 && !opened && delay != C.TIME_UNSET) {
                // لا رد أثناء الفتح: أربع محاولات أو عشرون ثانية، ثم يُفحص السبب
                long now = android.os.SystemClock.elapsedRealtime();
                if (info.errorCount <= 1) troubleAt = now - (info.loadEventInfo.bytesLoaded == 0 ? info.loadEventInfo.loadDurationMs : 0);
                if (info.errorCount >= 4 || now - troubleAt > 20_000L) return C.TIME_UNSET;
            }
            return delay;
        }

        @Override
        public int getMinimumLoadableRetryCount(int dataType) {
            // لا يظهر الخطأ للمستخدم قبل أن تنتهي الانتظارات أعلاه
            return Math.max(BUSY_DELAYS_MS.length, super.getMinimumLoadableRetryCount(dataType));
        }
    }

    /** زر "آخر قناة" يظهر في البث المباشر بعد أول تبديل، ويحمل اسم القناة التي سيعود إليها. */
    private void updateLastChannelButton() {
        View b = findViewById(R.id.btn_last_channel);
        if (b == null) return;
        java.util.List<PlayQueue.Entry> list = PlayQueue.entries();
        boolean show = isLiveStream && list != null && prevChannelIndex >= 0 && prevChannelIndex < list.size();
        b.setVisibility(show ? View.VISIBLE : View.GONE);
        android.widget.TextView t = findViewById(R.id.tv_last_channel);
        if (show && t != null) t.setText(tr("آخر قناة: ", "Last channel: ") + list.get(prevChannelIndex).title);
    }

    private void switchToPreviousChannel() {
        if (queue == null || prevChannelIndex < 0 || prevChannelIndex >= queue.size()) {
            com.almezo.servers.nat.Ui.toast(this, "لا توجد قناة سابقة بعد");
            return;
        }
        playIndex(prevChannelIndex);
    }

    /** أخطاء الشبكة (انقطاع، مهلة، تغيّر الشبكة)، لا أخطاء السيرفر أو الملف. */
    private static boolean isNetworkError(PlaybackException e) {
        if (e == null) return false;
        int c = e.errorCode;
        return c == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                || c == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
                || c == PlaybackException.ERROR_CODE_TIMEOUT
                || c == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW;
    }

    /** المباشر تأخر عن قائمة البث (القطع المطلوبة انمسحت من السيرفر)، مش انقطاع اتصال. */
    private static boolean isBehindLiveWindow(PlaybackException e) {
        if (e == null) return false;
        if (e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) return true;
        for (Throwable t = e.getCause(); t != null; t = t.getCause()) {
            if (t instanceof androidx.media3.exoplayer.source.BehindLiveWindowException) return true;
        }
        return false;
    }

    /** يقول للمخزن إن الوضع الضعيف شغال على البث المتواصل (.ts) فيسمح باحتياطي كبير. */
    private void syncTsLive() {
        boolean ts = isLiveStream && videoUrl != null && videoUrl.endsWith(".ts");
        if (loadControl != null) loadControl.setTsLive(ts);
        if (errorPolicy != null) {
            errorPolicy.setDirect(ts);
            errorPolicy.setFailFastOnMissing(!isLiveStream || (ts && isWeakMode() && !tsRefused));
        }
    }

    /** m3u8 مباشر: طول قائمة البث الحالية بالمللي ثانية، أو C.TIME_UNSET (روابط ts ما عندهاش قائمة). */
    private long liveWindowMs() {
        try {
            if (player == null) return C.TIME_UNSET;
            androidx.media3.common.Timeline tl = player.getCurrentTimeline();
            if (tl.isEmpty()) return C.TIME_UNSET;
            androidx.media3.common.Timeline.Window w = tl.getWindow(player.getCurrentMediaItemIndex(), new androidx.media3.common.Timeline.Window());
            if (!w.isDynamic || !w.isLive()) return C.TIME_UNSET;
            long d = w.getDurationMs();
            return d > 0 ? d : C.TIME_UNSET;
        } catch (Throwable t) {
            return C.TIME_UNSET;
        }
    }

    /**
     * m3u8 مباشر: كم باقي (مللي ثانية) بين موضع العرض وأول قائمة البث، يعني قبل ما نطيحوا برّاها.
     * موضع العرض في المباشر محسوب من أول القائمة، فهو نفسه المسافة. (getCurrentLiveOffset ما ينفعش:
     * قوائم Xtream ما فيهاش وقت البث فيرجع TIME_UNSET.) Long.MAX_VALUE لغير m3u8 المباشر.
     */
    private long liveWindowRoomMs() {
        if (liveWindowMs() == C.TIME_UNSET) return Long.MAX_VALUE;
        return Math.max(0, player.getCurrentPosition());
    }

    /** بطاقة القناة: الرقم والاسم والشعار، ثم برنامج الآن/التالي من دليل البرامج إن توفر. */
    private void showChannelOsd() {
        final PlayQueue.Entry e = PlayQueue.current();
        if (osdChannel == null || e == null) return;
        if (osdNumber != null) osdNumber.setText(String.valueOf(PlayQueue.index() + 1));
        com.almezo.servers.nat.Lang.title(osdName, e.title);
        if (osdLogo != null) Ui.loadChannelLogo(osdLogo, e.logo(), R.drawable.almezo_logo);
        if (osdNow != null) osdNow.setVisibility(View.GONE);
        if (osdNext != null) osdNext.setVisibility(View.GONE);
        fade(osdChannel, true);
        handler.removeCallbacks(hideOsdRunnable);
        handler.postDelayed(hideOsdRunnable, 5000);

        handler.removeCallbacks(guideRunnable);
        Guide known = guides.get(e.streamId);
        if (known != null && known.until > System.currentTimeMillis()) showGuide(known);
        else handler.postDelayed(guideRunnable, 1000);
    }

    /** برنامج الآن والتالي لقناة: يبقى صالحاً عشر دقائق، أو حتى ينتهي البرنامج الجاري. */
    private static final class Guide { long until; String now, next; }
    private final java.util.Map<String, Guide> guides = new java.util.HashMap<>();
    /** بعد ثانية على القناة نفسها: التنقل السريع لا يرسل طلباً للسيرفر عن كل قناة مرّ عليها العميل. */
    private final Runnable guideRunnable = this::loadGuide;

    private void loadGuide() {
        final PlayQueue.Entry e = PlayQueue.current();
        final Models.Account acc = store != null ? store.active() : null;
        if (!isLiveStream || acc == null || e == null || e.streamId == null || isFinishing()
                || com.almezo.servers.nat.PanelGuard.resting(acc.host)) return;
        Xtream.IO.execute(() -> {
            final Guide g = new Guide();
            try {
                JSONArray list = new Xtream(this, acc).shortEpg(e.streamId).optJSONArray("epg_listings");
                JSONObject a = list != null ? list.optJSONObject(0) : null;
                g.now = epgLine(a);
                g.next = epgLine(list != null ? list.optJSONObject(1) : null);
                long t = System.currentTimeMillis();
                long end = a != null ? a.optLong("stop_timestamp", a.optLong("end_timestamp", 0)) * 1000 : 0;
                g.until = end > t ? Math.min(end, t + 600_000L) : t + 600_000L;
            } catch (Throwable failed) {
                return;
            }
            runOnUiThread(() -> {
                guides.put(e.streamId, g);
                if (!isFinishing() && PlayQueue.current() == e) showGuide(g);
            });
        });
    }

    private void showGuide(Guide g) {
        if (g.now != null && osdNow != null) {
            osdNow.setText(tr("الآن: ", "Now: ") + g.now);
            osdNow.setVisibility(View.VISIBLE);
        }
        if (g.next != null && osdNext != null) {
            osdNext.setText(tr("التالي: ", "Next: ") + g.next);
            osdNext.setVisibility(View.VISIBLE);
        }
        // وقت يكفي لقراءة البرنامج إن وصل متأخراً والبطاقة ما زالت ظاهرة
        if (g.now != null && osdChannel != null && osdChannel.getVisibility() == View.VISIBLE) {
            handler.removeCallbacks(hideOsdRunnable);
            handler.postDelayed(hideOsdRunnable, 4500);
        }
    }

    private static String epgLine(JSONObject o) {
        if (o == null) return null;
        String title = o.optString("title", "");
        try {
            title = new String(android.util.Base64.decode(title, android.util.Base64.DEFAULT), StandardCharsets.UTF_8).trim();
        } catch (Throwable ignored) { }
        if (title.isEmpty()) return null;
        long start = o.optLong("start_timestamp", 0), end = o.optLong("stop_timestamp", o.optLong("end_timestamp", 0));
        if (start > 0 && end > 0) {
            return title + "  (" + Ui.clock12(start * 1000) + " - " + Ui.clock12(end * 1000) + ")";
        }
        return title;
    }

    // ---------------------------------------------------------------- الاستئناف والحلقة التالية

    /** يستأنف الفيلم/الحلقة من آخر نقطة توقف، مع زر "من البداية" لبضع ثوانٍ. */
    private void maybeResume() {
        if (resumeChecked || isLiveStream || player == null) return;
        resumeChecked = true;
        // فُتح من موضعه أصلاً (setItem): هنا الرسالة فقط. من «لحظاتي» مرة واحدة، لا للحلقات التي بعدها
        boolean moment = !momentApplied && getIntent() != null && getIntent().getLongExtra("momentMs", -1) >= 0;
        momentApplied = true;
        boolean forced = forcedStartMs >= 0;
        forcedStartMs = -1;
        if (openedAtMs <= 0 || forced) return;
        long dur = player.getDuration();
        if (!moment && dur > 0 && openedAtMs > dur - 90000) {
            // المدة الحقيقية أقصر مما حُفظ: الموضع في الخاتمة، فنبدأ من الأول
            openedAtMs = 0;
            player.seekTo(0);
            return;
        }
        if (resumeText != null) resumeText.setText((moment ? tr("⭐ أعدناك إلى لحظتك ", "⭐ Back to your moment at ")
                : tr("تم الاستئناف من ", "Resumed from ")) + formatTime(openedAtMs));
        fade(resumeChip, true);
        handler.removeCallbacks(hideResumeRunnable);
        handler.postDelayed(hideResumeRunnable, 8000);
    }

    // ---------------------------------------------------------------- «لحظاتي» ومركز المباراة

    /** زر ⭐: يوقف الفيديو، ياخذ ملاحظة اختيارية، ويحفظ اللحظة في «لحظاتي». */
    private void saveMoment() {
        if (player == null || isLiveStream || contentKey == null) return;
        final long pos = player.getCurrentPosition();
        if (pos < 1000) {
            com.almezo.servers.nat.Ui.toast(this, "شغّل الفيديو أولًا لتحفظ اللحظة");
            return;
        }
        final boolean wasPlaying = player.getPlayWhenReady();
        player.pause();
        String type = contentKey.startsWith("ep:") ? com.almezo.servers.nat.Models.SERIES : com.almezo.servers.nat.Models.VOD;
        String sid = contentKey.substring(contentKey.indexOf(':') + 1);
        String title = tvTitle != null ? String.valueOf(tvTitle.getText()) : "";
        String poster = getIntent().getStringExtra("posterUrl");
        PlayQueue.Entry cur = queue != null ? PlayQueue.current() : null;
        if (cur != null && contentKey.equals(cur.key)) {
            if (cur.streamId != null && !cur.streamId.isEmpty()) sid = cur.streamId;
            String logo = cur.logo();
            if (logo != null && !logo.isEmpty()) poster = logo;
        }
        String ext = "mp4";
        try {
            String path = Uri.parse(videoUrl).getLastPathSegment();
            int dot = path == null ? -1 : path.lastIndexOf('.');
            if (dot > 0 && dot < path.length() - 1) ext = path.substring(dot + 1);
        } catch (Throwable ignored) { }
        final String fType = type, fSid = sid, fTitle = title, fPoster = poster, fExt = ext;
        handler.removeCallbacks(hideControlsRunnable);
        com.almezo.servers.nat.Moments.askNote(this, pos, note -> {
            if (note != null) {
                com.almezo.servers.nat.Moments.Item m = com.almezo.servers.nat.Moments.add(this, fType, fSid, contentKey, fExt, fTitle, fPoster, pos, note);
                if (m != null) com.almezo.servers.nat.Ui.toast(this, "⭐ حُفظت في لحظاتي — الدقيقة " + com.almezo.servers.nat.Moments.clock(pos), true);
            }
            if (wasPlaying && player != null) player.play();
            resetControlsHideTimer();
            if (btnMoment != null) btnMoment.requestFocus();
        });
    }

    /** زر ⚽ يظهر بس لما القناة تنقل مباراة معروفة (جارية، أو تبدأ خلال ساعة، أو انتهت من قريب). */
    private void refreshMatchCenter(String channelTitle) {
        final int gen = ++matchLookupGen;
        matchCenterId = null;
        if (btnMatchCenter != null) btnMatchCenter.setVisibility(View.GONE);
        if (channelTitle == null || channelTitle.trim().isEmpty()) return;
        final String ch = channelTitle;
        com.almezo.servers.nat.Work.NET.execute(() -> {
            String id = null;
            try { id = com.almezo.servers.nat.MatchesDialog.matchIdForChannel(ch); } catch (Throwable ignored) { }
            final String fid = id;
            handler.post(() -> {
                if (gen != matchLookupGen || isFinishing() || !isLiveStream) return;
                matchCenterId = fid;
                if (btnMatchCenter != null) btnMatchCenter.setVisibility(fid != null ? View.VISIBLE : View.GONE);
            });
        });
    }

    private void savePosition() {
        if (isLiveStream || contentKey == null || store == null || player == null) return;
        try {
            long pos = player.getCurrentPosition(), dur = player.getDuration();
            if (dur <= 0) return;
            if (pos > dur - 60000) store.clearPosition(contentKey);
            else if (pos > 10000) store.savePosition(contentKey, pos, dur);
            noteEpisode(pos > dur - 60000);
            // «كمّل المشاهدة» في شاشة التلفزيون الرئيسية (كل 45 ثانية، وفوراً عند الخروج أو الإيقاف)
            com.almezo.servers.nat.TvHome.progress(this, contentKey, currentTitle(), pos, dur,
                    pos > dur - 60000, isFinishing() || !player.getPlayWhenReady());
        } catch (Throwable ignored) { }
    }

    private String notedEpisode = "";

    /** آخر حلقة وصل إليها العميل في المسلسل، وبعد نهايتها التي تليها: يفتح المسلسل عليها في المرة القادمة. */
    private void noteEpisode(boolean finished) {
        String series = PlayQueue.seriesId();
        if (series == null || store == null || queue == null || contentKey == null || !contentKey.startsWith("ep:")) return;
        int i = PlayQueue.index();
        boolean last = i >= queue.size() - 1;
        PlayQueue.Entry e = queue.get(finished && !last ? i + 1 : Math.min(i, queue.size() - 1));
        String mark = e.streamId + (finished && last ? "|1" : "");
        if (mark.equals(notedEpisode)) return;
        notedEpisode = mark;
        store.rememberEpisode(series, PlayQueue.season(), e.streamId, finished && last);
    }

    private void onPlaybackEnded() {
        if (store != null && contentKey != null) store.clearPosition(contentKey);
        noteEpisode(true);
        if (contentKey != null) com.almezo.servers.nat.TvHome.progress(this, contentKey, null, 1, 1, true, true);
        boolean hasNext = !isLiveStream && queue != null && PlayQueue.index() < queue.size() - 1;
        if (!hasNext) {
            showControls();
            return;
        }
        // النافذة الصغيرة بلا أزرار: الحلقة التالية تبدأ مباشرة
        if (isInPipNow()) { playNext(); return; }
        PlayQueue.Entry next = queue.get(PlayQueue.index() + 1);
        com.almezo.servers.nat.Lang.title(nextTitle, next.title);
        nextCountdown = 8;
        fade(nextPanel, true);
        if (btnNextNow != null) btnNextNow.requestFocus();
        handler.removeCallbacks(nextCountdownRunnable);
        handler.post(nextCountdownRunnable);
    }

    // FIXED: Exactly matches Image 3 formatting and prevents MissingFormatArgumentException
    private String formatTime(long ms) {
        if (ms <= 0) return "00:00";
        long totalSeconds = ms / 1000;
        long seconds = totalSeconds % 60;
        long minutes = (totalSeconds / 60) % 60;
        long hours = totalSeconds / 3600;
        if (hours > 0) {
            return String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds);
        } else {
            return String.format(Locale.US, "%02d:%02d", minutes, seconds);
        }
    }

    // ==========================================
    // صورة داخل صورة (Picture in Picture): زر في المشغل يصغّره لنافذة عائمة، والمشترك يتصفح
    // فيسبوك أو فايبر وهو يتفرج، بلا ما يسكّر القناة ويرجع يفتحها. اختياري بالزر بس.
    // ==========================================
    private ImageButton btnPip;
    private static java.lang.ref.WeakReference<PlayerActivity> current;
    /** دخلنا النافذة الصغيرة ومازلنا ما رجعناش لملء الشاشة. */
    private boolean pipUsed;
    /** استعملها مرة في هذي الجلسة (عشان الرجوع للتطبيق بعد الإغلاق). */
    private boolean pipEverUsed;
    /** المشترك سكّر النافذة الصغيرة بنفسه: ما نرجعوش نفتحوا التطبيق فوق شغله. */
    private boolean pipDismissed;
    private boolean pausedByPipStop;
    /** انفتح هذا المشغل وقديم لسه شغال (في النافذة الصغيرة) فسكّرناه: نأخروا أول اتصال شوية. */
    private boolean replacedOldPlayer;
    private Boolean pipShownPlaying;
    private android.content.BroadcastReceiver pipReceiver;
    private static final String ACTION_PIP_TOGGLE = "com.almezo.servers.PIP_TOGGLE";

    private boolean pipSupported() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isTvDevice) return false;
        try {
            return getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
        } catch (Throwable t) {
            return false;
        }
    }

    private boolean isInPipNow() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode();
    }

    private void enterPip() {
        if (!pipSupported() || player == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            if (settingsDrawerOverlay != null && settingsDrawerOverlay.getVisibility() == View.VISIBLE) closeSettingsDrawer();
            if (pipReceiver == null) {
                pipReceiver = new android.content.BroadcastReceiver() {
                    @Override
                    public void onReceive(Context c, android.content.Intent i) {
                        if (player == null) return;
                        togglePlayPause();
                        updatePipActions(true);
                    }
                };
                androidx.core.content.ContextCompat.registerReceiver(this, pipReceiver,
                        new android.content.IntentFilter(ACTION_PIP_TOGGLE), androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
            }
            pipUsed = true;
            pipShownPlaying = null;
            if (!enterPictureInPictureMode(buildPipParams())) {
                pipUsed = false;
                com.almezo.servers.nat.Ui.toast(this, "النافذة الصغيرة معطّلة في إعدادات جهازك لهذا التطبيق");
            } else {
                pipEverUsed = true;
                pipDismissed = false;
            }
        } catch (Throwable t) {
            pipUsed = false;
            Log.w(TAG, "enter PiP failed", t);
            com.almezo.servers.nat.Ui.toast(this, "جهازك لا يدعم النافذة الصغيرة");
        }
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.O)
    private android.app.PictureInPictureParams buildPipParams() {
        android.app.PictureInPictureParams.Builder b = new android.app.PictureInPictureParams.Builder();
        int w = 16, h = 9;
        try {
            androidx.media3.common.VideoSize vs = player != null ? player.getVideoSize() : null;
            if (vs != null && vs.width > 0 && vs.height > 0) {
                w = Math.max(1, Math.round(vs.width * (vs.pixelWidthHeightRatio > 0 ? vs.pixelWidthHeightRatio : 1f)));
                h = vs.height;
            }
        } catch (Throwable ignored) { }
        float ar = (float) w / h; // أندرويد يرفض أعرض من 2.39 أو أطول من 1/2.39
        if (ar > 2.39f) { w = 239; h = 100; } else if (ar < 0.42f) { w = 100; h = 239; }
        b.setAspectRatio(new android.util.Rational(w, h));
        boolean playing = showsPlaying();
        pipShownPlaying = playing;
        android.content.Intent i = new android.content.Intent(ACTION_PIP_TOGGLE).setPackage(getPackageName());
        android.app.PendingIntent pi = android.app.PendingIntent.getBroadcast(this, 7301, i,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE);
        String label = playing ? tr("إيقاف مؤقت", "Pause") : tr("تشغيل", "Play");
        android.app.RemoteAction a = new android.app.RemoteAction(
                android.graphics.drawable.Icon.createWithResource(this, playing ? R.drawable.ic_player_pause : R.drawable.ic_player_play),
                label, label, pi);
        b.setActions(java.util.Collections.singletonList(a));
        try {
            if (playerView != null) {
                android.graphics.Rect r = new android.graphics.Rect();
                if (playerView.getGlobalVisibleRect(r)) b.setSourceRectHint(r);
            }
        } catch (Throwable ignored) { }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setAutoEnterEnabled(false);
            b.setSeamlessResizeEnabled(true);
        }
        return b.build();
    }

    /** يحدّث زر تشغيل/إيقاف في النافذة الصغيرة لما تتغير الحالة. */
    private void updatePipActions(boolean force) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || player == null) return;
        boolean playing = showsPlaying();
        if (!force && pipShownPlaying != null && pipShownPlaying == playing) return;
        try { setPictureInPictureParams(buildPipParams()); } catch (Throwable ignored) { }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, android.content.res.Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        try {
            if (inPip) {
                handler.removeCallbacks(hideControlsRunnable);
                if (controlsOverlay != null) controlsOverlay.setVisibility(View.GONE);
                hideReportChip();
                if (failPanel != null) failPanel.compact(true);
                // عدّاد الحلقة التالية كان يتوقف مع اختفاء لوحته فتبقى النافذة على آخر لقطة
                if (nextPanel != null && nextPanel.getVisibility() == View.VISIBLE) handler.post(this::playNext);
                for (View v : new View[]{tvBufferNote, osdChannel, resumeChip, nextPanel, tvSeekFeedback,
                        layoutBrightnessSlider, layoutVolumeSlider, btnUnlockScreen}) {
                    if (v != null) v.setVisibility(View.GONE);
                }
                if (playerView != null) playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
            } else {
                // سكّر النافذة الصغيرة (✕ أو سحبها لبرا): في بعض نسخ أندرويد الخبر هذا يجي بعد onStop،
                // والشاشة متوقفة؛ نسكّروا المشغل ونقطعوا الاتصال بدل ما يقعد يبث مخفي
                if (pipUsed && !getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) {
                    pipDismissed = true;
                    finish();
                    return;
                }
                if (failPanel != null) failPanel.compact(false);
                if (playerView != null) {
                    playerView.setResizeMode(currentAspectIndex == 3 ? AspectRatioFrameLayout.RESIZE_MODE_FILL
                            : currentAspectIndex == 4 ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM : AspectRatioFrameLayout.RESIZE_MODE_FIT);
                }
                if (isScreenLocked && btnUnlockScreen != null) btnUnlockScreen.setVisibility(View.VISIBLE);
            }
        } catch (Throwable t) {
            Log.w(TAG, "PiP ui error", t);
        }
    }

    /** مشغل جديد انفتح وهذا لسه شغال (في النافذة الصغيرة): نقطعوا اتصاله فوراً ونسكّروه. */
    private void closeForNewPlayer() {
        pipDismissed = true;
        try {
            handler.removeCallbacksAndMessages(null);
            clearFailure();
            cancelReconnect();
            savePosition();
            if (player != null) {
                player.stop();
                player.release();
                player = null;
            }
            if (readAhead != null) readAhead.release();
        } catch (Throwable t) {
            Log.w(TAG, "closeForNewPlayer", t);
        }
        if (!isFinishing()) finish();
    }

    @Override
    public void finish() {
        // بعد النافذة الصغيرة صار المشغل في مهمة لحاله، فالرجوع منه كان يطلّع المشترك للشاشة الرئيسية
        // للجهاز. نرجّعوه لقائمة القنوات/الأفلام اللي جا منها، إلا لو هو اللي سكّر النافذة الصغيرة.
        boolean backToApp = pipEverUsed && !pipDismissed && isTaskRoot();
        super.finish();
        if (backToApp) {
            try {
                android.content.Intent i = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (i != null) {
                    i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK | android.content.Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    startActivity(i);
                }
            } catch (Throwable ignored) { }
        }
    }

    /**
     * أثناء البث من السيرفر يتوقف التنزيل حتى لا يصبح للعميل اتصالان باللوحة (تحظر الـIP)،
     * ويكمل بعد إغلاق المشغل. تشغيل ملف منزّل لا يتصل بالسيرفر فلا يوقف شيئاً.
     */
    private boolean playerVisible;
    /** عدد المشغلات المفتوحة: التنزيل لا يكمل ما دام أي مشغل يبث من السيرفر. */
    private static int openPlayers;
    private boolean countedOpen;

    /** @return true لو قُطع الآن تنزيل جارٍ (على الفتح أن ينتظر مهلة الإغلاق). */
    private boolean syncDownloadPause() {
        boolean streaming = playerVisible && videoUrl != null && !videoUrl.startsWith("file:");
        return com.almezo.servers.nat.Downloads.get(this).setPlaybackActive(streaming);
    }

    /**
     * خرج المشاهد للشاشة الرئيسية وترك المشغل مفتوحاً: نمهله قليلاً ثم نقطع الاتصال بالسيرفر. كان يبقى
     * متصلاً ما دام التطبيق في الخلفية، فيظهر الاشتراك «مشغولاً» على أي جهاز آخر وتبقى التنزيلات متوقفة.
     */
    private static final long BG_STOP_LIVE_MS = 10_000L, BG_STOP_VOD_MS = 30_000L, BG_STOP_SCREEN_OFF_MS = 4_000L;
    private boolean bgStopped;
    private final Runnable backgroundStop = this::stopInBackground;
    private final Runnable releaseDownloads = () -> {
        if (!started && current != null && current.get() == this && !isDestroyed()) {
            com.almezo.servers.nat.Downloads.get(this).setPlaybackActive(false);
        }
    };

    private void stopInBackground() {
        if (started || isFinishing() || player == null || videoUrl == null || videoUrl.startsWith("file:")) return;
        int st = player.getPlaybackState();
        android.util.Log.d("MZNET", "background stop, state=" + st);
        if (st == Player.STATE_READY || st == Player.STATE_BUFFERING) {
            savePosition();
            bgStopped = true;
            player.stop();
        }
        if (readAhead != null) readAhead.suspend(true);
        playerVisible = false;
        handler.postDelayed(releaseDownloads, SWITCH_GAP_MS);
    }

    /** الرجوع للمشغل: نفتح الاتصال من جديد إن قُطع، من آخر البث أو من الدقيقة نفسها. */
    private void returnFromBackground(boolean cutDownload) {
        connHealth.onSeek(); // الغياب ليس تقطيعاً، ولا يدخل في قياس السرعة
        if (readAhead != null) readAhead.suspend(false);
        Runnable open = openOnReturn;
        openOnReturn = null;
        if (player == null) return;
        if (open != null) {
            handler.removeCallbacks(open);
            handler.postDelayed(open, cutDownload ? SWITCH_GAP_MS : 0);
        } else if (bgStopped && player.getPlaybackState() == Player.STATE_IDLE && !switchPending) {
            switchPending = true;
            handler.removeCallbacks(firstOpen);
            handler.postDelayed(firstOpen, cutDownload ? SWITCH_GAP_MS : 0);
            refreshPlayUi();
        } else if (reconnectPending) {
            handler.removeCallbacks(reconnectRunnable);
            handler.postDelayed(reconnectRunnable, 500);
        }
        bgStopped = false;
    }

    @Override
    protected void onStart() {
        super.onStart();
        boolean wasHidden = !started;
        started = true;
        handler.removeCallbacks(backgroundStop);
        handler.removeCallbacks(releaseDownloads);
        playerVisible = true;
        boolean cut = syncDownloadPause();
        if (wasHidden) returnFromBackground(cut);
        startTickers();
        watchNetwork(true);
        if (mediaSession != null) startMediaSession();
        if (pausedByPipStop) {
            pausedByPipStop = false;
            if (player != null && !isUserPaused) try { player.play(); } catch (Throwable ignored) { }
        }
    }

    /**
     * فُتح محتوى آخر والمشغل نفسه في الأعلى (إشعار، أو صف الشاشة الرئيسية في التلفاز): كان الطلب يضيع
     * بلا أثر. نغلق هذا ونفتح مشغلاً جديداً بالمحتوى المطلوب (بمهلة إغلاق الاتصال نفسها).
     */
    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        String url = intent != null ? intent.getStringExtra("videoUrl") : null;
        if (url == null || url.trim().isEmpty()) return;
        if (url.trim().equals(originalUrl)) {
            // ضغطة مزدوجة على الزر نفسه؛ أو طلب جديد للمحتوى نفسه ولوحة التعذر ظاهرة: نعيد المحاولة
            if (failVisible() && player != null) retryNow();
            return;
        }
        android.content.Intent fresh = new android.content.Intent(intent);
        fresh.setClass(this, PlayerActivity.class);
        fresh.setFlags(0);
        closeForNewPlayer();
        startActivity(fresh);
    }

    @Override
    protected void onStop() {
        // لا نستأنف التنزيل هنا: اتصال المشغل بالسيرفر يبقى مفتوحاً حتى release() في onDestroy،
        // والاستئناف قبله يجعل للعميل اتصالين في نفس اللحظة (stopInBackground يقطع الأول ثم يستأنفه)
        super.onStop();
        started = false;
        stopTickers();
        watchNetwork(false);
        if (mediaSession != null) try { mediaSession.setActive(false); } catch (Throwable ignored) { }
        if (pipUsed && !isInPipNow()) {
            // المشترك سكّر النافذة الصغيرة (سحبها لبرا أو ضغط ✕): نسكّروا المشغل ونقطعوا الاتصال
            pipDismissed = true;
            finish();
            return;
        }
        if (isInPipNow() && player != null && player.getPlayWhenReady()) {
            // الشاشة طفت والنافذة الصغيرة ظاهرة: نوقفوا مؤقتاً ونكملوا لما ترجع
            try { player.pause(); } catch (Throwable ignored) { }
            pausedByPipStop = true;
        } else if (player != null && player.getPlayWhenReady()) {
            try { player.pause(); } catch (Throwable ignored) { } // الشاشة المقسومة: onPause تركه يعمل
        }
        if (isFinishing()) return;
        handler.removeCallbacks(backgroundStop);
        handler.postDelayed(backgroundStop, screenOff() ? BG_STOP_SCREEN_OFF_MS : isLiveStream ? BG_STOP_LIVE_MS : BG_STOP_VOD_MS);
    }

    /** الشاشة أُطفئت: الجهاز ينام بعد ثوانٍ ولا يعمل المؤقت الطويل، فنقطع الاتصال قبلها. */
    private boolean screenOff() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm != null && !pm.isInteractive();
        } catch (Throwable t) {
            return false;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        com.almezo.servers.nat.InAppBanner.detach(this);
        com.almezo.servers.nat.Prayer.detach(this);
        if (com.almezo.servers.nat.Prayer.ducker == prayerDuck) com.almezo.servers.nat.Prayer.ducker = null;
        prayerDuck.accept(false);
        if (pipUsed || isInPipNow()) {
            // صورة داخل صورة: الفيديو يكمل في النافذة الصغيرة والمشترك يتصفح تطبيقات ثانية
            savePosition();
            return;
        }
        if (inSplitScreen() && !isFinishing()) {
            // الشاشة المقسومة: الفيديو ظاهر أمام المشاهد فيكمل؛ onStop يوقفه لو اختفى
            savePosition();
            return;
        }
        // عدّاد الحلقة التالية يتوقف مع خروج المشاهد: كان يفتحها ويشغّل صوتها من الخلفية
        handler.removeCallbacks(nextCountdownRunnable);
        // إعادة الاتصال المؤجلة لا تشتغل والمشغل في الخلفية؛ تُعاد عند الرجوع
        boolean hadReconnect = reconnectPending;
        handler.removeCallbacks(reconnectRunnable);
        reconnectPending = hadReconnect;
        savePosition();
        if (player != null) {
            try {
                player.pause();
            } catch (Throwable ignored) { }
        }
    }

    // إصلاح مهم: لم يكن هناك onResume() مقابل لـ onPause() إطلاقاً. بعض أجهزة أندرويد تي في
    // تستدعي onPause() لحظياً فور فتح الشاشة (أثناء انتقال الواجهة أو تراكب مؤقت من النظام)
    // دون أي تدخل من المستخدم، وبما أن onPause() كانت توقف المشغل دائماً بلا أي استئناف تلقائي
    // لاحق، كانت قنوات البث المباشر تُفتح ثم تتجمد فوراً في وضع الإيقاف المؤقت، فيضطر المستخدم
    // للضغط يدوياً على زر التشغيل رغم أن الكود الأصلي كان يطلب التشغيل التلقائي بالفعل.
    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        pipUsed = false; // رجع لملء الشاشة
        if (nextPanel != null && nextPanel.getVisibility() == View.VISIBLE) {
            handler.removeCallbacks(nextCountdownRunnable);
            handler.post(nextCountdownRunnable);
        }
        com.almezo.servers.nat.InAppBanner.attach(this);
        com.almezo.servers.nat.Prayer.ducker = prayerDuck;
        com.almezo.servers.nat.Prayer.attach(this);
        // مؤقت النوم يستمر عبر القنوات والحلقات؛ إن انتهى والمشغل مغلق لا يُغلق المشغل عند فتحه من جديد
        handler.removeCallbacks(sleepTick);
        if (sleepAtMs > 0) {
            if (System.currentTimeMillis() >= sleepAtMs) { sleepAtMs = 0L; sleepMinutes = 0; }
            else handler.postDelayed(sleepTick, 1_000L);
        }
        try {
            String t = currentTitle();
            // عند الدخول: «في المشغل» فقط؛ «يشاهد + الاسم» يُرسل أول ما يشتغل الفيديو فعلاً (presenceAndBanTick)
            presenceWatchKey = "";
            com.almezo.servers.nat.PlayerPresence.ping(this, true, "");
            // الحظر الإداري للجهاز كان يُفحص في شاشات التطبيق فقط، لا داخل المشغل
            com.almezo.servers.nat.DeviceBan.checkAsync(this);
            com.almezo.servers.nat.FeedbackDialog.noteWatching(isLiveStream, videoUrl != null && videoUrl.contains("/series/"), t);
        } catch (Throwable ignored) { }
        if (reconnectPending) {
            handler.removeCallbacks(reconnectRunnable);
            handler.postDelayed(reconnectRunnable, 500);
        }
        if (player != null && !isUserPaused) {
            try {
                player.play();
            } catch (Throwable ignored) { }
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        // ملخص آخر مشاهدة + إرسال المتجمّع (بخيط خلفي)
        com.almezo.servers.nat.StreamStats.end(this, true);
        if (current != null && current.get() == this) current = null;
        if (pipReceiver != null) {
            try { unregisterReceiver(pipReceiver); } catch (Throwable ignored) { }
            pipReceiver = null;
        }
        handler.removeCallbacks(sleepTick);
        clearFailure();
        cancelReconnect();
        watchNetwork(false);
        if (mediaSession != null) {
            try { mediaSession.release(); } catch (Throwable ignored) { }
            mediaSession = null;
        }
        try {
            handler.removeCallbacksAndMessages(null);
            if (player != null) {
                player.release();
                player = null;
            }
            if (readAhead != null) readAhead.release();
        } catch (Throwable t) {
            Log.w(TAG, "Error during onDestroy", t);
        }
        // بعد تحرير المشغل وإغلاق اتصاله: يكمل التنزيل بعد مهلة قصيرة
        playerVisible = false;
        final android.content.Context app = getApplicationContext();
        if (countedOpen) { countedOpen = false; openPlayers--; }
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
            if (openPlayers == 0) com.almezo.servers.nat.Downloads.get(app).setPlaybackActive(false);
        }, 1000);
    }
}
