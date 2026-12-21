package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.util.Log;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlaybackException;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.exoplayer.RendererCapabilities;
import androidx.media3.exoplayer.audio.AudioRendererEventListener;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;

/**
 * فك الصوت برمجياً (FFmpeg) لما مفكك الجهاز ما يقدرش، وتحويل الصوت المحيطي (5.1 / 7.1) لستيريو.
 *
 * السبب: بوكس K55 يشغّل حلقات صوتها AAC ستيريو، والحلقات اللي صوتها AAC 5.1 (6 قنوات) ما تشتغلش
 * (Game of Thrones من الحلقة 3، بلاغ المالك 21/12/2026). أجهزة رخيصة كثيرة مفككها أو مخرج صوتها
 * ما يقبلش 6 قنوات، وأخرى ما عندهاش ترخيص Dolby/DTS أصلاً.
 *
 * الترتيب: مفكك الجهاز أولاً دايماً (أخف على البوكسات الضعيفة)، وFFmpeg يمسك أي صيغة صوت الجهاز
 * يقول إنه ما يدعمهاش (AC3، EAC3، DTS، TrueHD، MP2...). ولو مفكك الجهاز قال «نقدر» وطاح أثناء
 * التشغيل، المشغل يشغّل {@link #useSoftware} و{@link #useStereo} ويعاود من نفس المكان (PlayerActivity).
 * الجهاز اللي احتاج هذا مرة، يتذكره: الصوت المحيطي فيه يمشي برمجي وستيريو من الأول.
 */
public final class AudioFallback {
    private static final String TAG = "AudioFallback";
    private static final String PREFS = "almezo_audio_fallback";

    /** كل الصوت برمجي (FFmpeg) لهذا المشغل */
    private volatile boolean softAll;
    /** الصوت المحيطي بس (أكثر من قناتين) برمجي — محفوظ للجهاز بعد أول مرة احتاجه */
    private volatile boolean softMulti;
    /** تحويل الصوت المحيطي لستيريو قبل مخرج الصوت */
    private volatile boolean stereo;
    /** المحفوظ للجهاز: كل محتوى جديد يبدأ منه */
    private boolean savedStereo;
    /** قرار ينتظر التأكيد: نحفظوه للجهاز بس بعد ما الصوت يمشي فعلاً (confirmWorking) */
    private volatile boolean pendingMulti;
    /** مفكك FFmpeg انبنى فعلاً في هذا المشغل */
    private volatile boolean ffmpegReady;
    private final Context app;

    public AudioFallback(Context c) {
        app = c.getApplicationContext();
        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        softMulti = p.getBoolean("soft_multi", false);
        stereo = savedStereo = p.getBoolean("stereo", false);
    }

    /** المكتبة البرمجية موجودة ومحمّلة في هذي النسخة (لو ناقصة على جهاز غريب: نرجعوا لمفكك الجهاز بس) */
    public static boolean available() {
        try {
            return androidx.media3.decoder.ffmpeg.FfmpegLibrary.isAvailable();
        } catch (Throwable t) {
            return false;
        }
    }

    public boolean usingSoftware() { return softAll || softMulti; }

    public boolean usingStereo() { return stereo; }

    /** جرّبنا فعلاً الفك البرمجي (المكتبة موجودة وانبنت): الرسالة تقدر تقول «حتى بالطريقة البرمجية» */
    public boolean triedSoftware() { return softAll && ffmpegReady; }

    /**
     * أول فشل في الصوت: فك برمجي + ستيريو. false = جرّبناهم قبل (أو المكتبة مش موجودة): ما فيش حل ثاني.
     * @param multi الصوت اللي طاح محيطي: الجهاز يتذكر الحل للصوت المحيطي في كل المرات الجاية
     */
    public boolean useSoftware(boolean multi) {
        if (!available()) {
            if (stereo) return false;
            stereo = true; // على الأقل نحوّلوه ستيريو (ممكن العيب في مخرج الصوت مش في المفكك)
            pendingMulti = multi;
            return true;
        }
        if (softAll && stereo) return false;
        softAll = true;
        stereo = true;
        pendingMulti = multi;
        return true;
    }

    /**
     * الصوت يمشي فعلاً بعد المحاولة (موضع مخرج الصوت يتقدم): وقتها بس نحفظوا الحل للجهاز. ملف تالف أو
     * فصل HDMI مؤقت ما يخليش الجهاز على البرمجي والستيريو للأبد.
     */
    public void confirmWorking() {
        if (!pendingMulti) return;
        pendingMulti = false;
        softMulti = softAll && ffmpegReady;
        savedStereo = true;
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean("soft_multi", softMulti).putBoolean("stereo", true).apply();
    }

    /** محتوى جديد (قناة/حلقة ثانية): نرجعوا للمحفوظ للجهاز (مفكك الجهاز للستيريو) */
    public void resetForNewContent() {
        softAll = false;
        stereo = savedStereo;
        pendingMulti = false;
    }

    private boolean forceSoft(Format f) {
        return softAll || (softMulti && f != null && f.channelCount > 2);
    }

    /** المصنع اللي يبني المفككات: مفكك الجهاز (يتسكّر لما نبوا البرمجي) ثم FFmpeg، ومخرج صوت فيه التحويل لستيريو. */
    public DefaultRenderersFactory factory(Context c) {
        DefaultRenderersFactory f = new DefaultRenderersFactory(c) {
            @Override
            protected void buildAudioRenderers(Context context, int extensionRendererMode, MediaCodecSelector selector,
                                               boolean enableDecoderFallback, AudioSink audioSink, Handler eventHandler,
                                               AudioRendererEventListener eventListener, ArrayList<Renderer> out) {
                out.add(new GatedAudioRenderer(context, selector, enableDecoderFallback, eventHandler, eventListener, audioSink));
                if (!available()) return;
                try {
                    out.add(new androidx.media3.decoder.ffmpeg.FfmpegAudioRenderer(eventHandler, eventListener, audioSink));
                    ffmpegReady = true;
                } catch (Throwable t) {
                    Log.w(TAG, "ffmpeg audio renderer unavailable", t);
                }
            }

            @Override
            protected AudioSink buildAudioSink(Context context, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                return new DefaultAudioSink.Builder(context)
                        // التحويل لستيريو يشتغل على 16-bit؛ الصوت العائم يتحوّل له قبله تلقائياً
                        .setEnableFloatOutput(false)
                        .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                        .setAudioProcessors(new AudioProcessor[]{new StereoDownmix()})
                        .build();
            }
        };
        return f.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
                .setEnableDecoderFallback(true);
    }

    private static boolean ffmpegSupports(String mime) {
        try {
            return androidx.media3.decoder.ffmpeg.FfmpegLibrary.supportsFormat(mime);
        } catch (Throwable t) {
            return false;
        }
    }

    /** مفكك الجهاز، إلا لو قررنا البرمجي لهذي الصيغة: يقول «ما نقدرش» فيمسكها FFmpeg. */
    private final class GatedAudioRenderer extends MediaCodecAudioRenderer {
        GatedAudioRenderer(Context c, MediaCodecSelector s, boolean fallback, Handler h,
                           AudioRendererEventListener l, AudioSink sink) {
            super(c, s, fallback, h, l, sink);
        }

        @Override
        protected int supportsFormat(MediaCodecSelector selector, Format format) throws MediaCodecUtil.DecoderQueryException {
            // نسكّروا مفكك الجهاز بس لو FFmpeg فعلاً يقدر على نفس الصيغة (AC4 أو صوت مشفّر DRM يبقوا للجهاز)
            if (forceSoft(format) && ffmpegReady && format.sampleMimeType != null && MimeTypes.isAudio(format.sampleMimeType)
                    && !MimeTypes.AUDIO_RAW.equals(format.sampleMimeType) && format.cryptoType == C.CRYPTO_TYPE_NONE
                    && ffmpegSupports(format.sampleMimeType)) {
                return RendererCapabilities.create(C.FORMAT_UNSUPPORTED_SUBTYPE);
            }
            return super.supportsFormat(selector, format);
        }
    }

    /**
     * صوت محيطي (16-bit) → ستيريو. يشتغل بس لما {@link #stereo} مفعّل وفيه أكثر من قناتين.
     * ترتيب قنوات أندرويد: FL FR FC LFE BL BR (SL SR). الوسط (الحوار) يتوزّع على الجهتين، والخلفي
     * والجانبي بنسبة أقل؛ والكل مقسوم على مجموع النسب باش الصوت ما يتقطعش (clipping).
     */
    private final class StereoDownmix extends BaseAudioProcessor {
        @Override
        protected AudioFormat onConfigure(AudioFormat f) throws UnhandledAudioFormatException {
            if (!stereo || f.channelCount <= 2) return AudioFormat.NOT_SET;
            if (f.encoding != C.ENCODING_PCM_16BIT) throw new UnhandledAudioFormatException(f);
            return new AudioFormat(f.sampleRate, 2, C.ENCODING_PCM_16BIT);
        }

        @Override
        public void queueInput(ByteBuffer input) {
            // عدد القنوات من الإعداد الفعّال (يتبدّل عند flush)، مش من آخر onConfigure
            int in = inputAudioFormat.channelCount;
            if (in <= 2) { input.position(input.limit()); return; }
            int frames = input.remaining() / (2 * in);
            ByteBuffer out = replaceOutputBuffer(frames * 4);
            input.order(ByteOrder.nativeOrder());
            for (int i = 0; i < frames; i++) {
                int base = input.position();
                float l, r;
                if (in >= 6) {
                    float fl = input.getShort(base), fr = input.getShort(base + 2), fc = input.getShort(base + 4);
                    float bl = input.getShort(base + 8), br = input.getShort(base + 10);
                    float sl = 0, sr = 0;
                    if (in >= 8) { sl = input.getShort(base + 12); sr = input.getShort(base + 14); }
                    float k = in >= 8 ? 1f / (1f + 0.7071f + 0.5f + 0.5f) : 1f / (1f + 0.7071f + 0.7071f);
                    float back = in >= 8 ? 0.5f : 0.7071f;
                    l = (fl + 0.7071f * fc + back * bl + (in >= 8 ? 0.5f * sl : 0f)) * k;
                    r = (fr + 0.7071f * fc + back * br + (in >= 8 ? 0.5f * sr : 0f)) * k;
                } else {
                    // 3–5 قنوات: الأماميتين + الباقي بالتساوي على الجهتين
                    float fl = input.getShort(base), fr = input.getShort(base + 2), rest = 0;
                    for (int ch = 2; ch < in; ch++) rest += input.getShort(base + ch * 2);
                    float k = 1f / (1f + 0.5f * (in - 2));
                    l = (fl + 0.5f * rest) * k;
                    r = (fr + 0.5f * rest) * k;
                }
                out.putShort(clip(l));
                out.putShort(clip(r));
                input.position(base + in * 2);
            }
            input.position(input.limit()); // بقايا frame ناقص (نادر): ما نخلوهاش تعلّق مخرج الصوت
            out.flip();
        }

        private short clip(float v) {
            return (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, Math.round(v)));
        }
    }

    // ------------------------------------------------------------------ تشخيص صحيح

    /** الفشل من الصوت (مفكك الصوت أو مخرج الصوت)، مش من الصورة ولا السيرفر. */
    public static boolean isAudioFailure(PlaybackException e) {
        if (e == null) return false;
        if (e.errorCode == PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED
                || e.errorCode == PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED
                || e.errorCode == 5003 /* AUDIO_TRACK_OFFLOAD_WRITE_FAILED */) return true;
        Format f = failedFormat(e);
        return f != null && MimeTypes.isAudio(f.sampleMimeType) && CodecInfo.isDeviceError(e);
    }

    /** صيغة المسار اللي طاح (لو الخطأ من مفكك) */
    public static Format failedFormat(PlaybackException e) {
        if (e instanceof ExoPlaybackException) {
            ExoPlaybackException x = (ExoPlaybackException) e;
            if (x.type == ExoPlaybackException.TYPE_RENDERER) return x.rendererFormat;
        }
        return null;
    }

    /** «AAC 5.1»، «AC3 ستيريو»... للرسالة؛ فارغ لو الصيغة مش معروفة */
    public static String describe(Format f) {
        String n = CodecInfo.name(f).toUpperCase(java.util.Locale.ROOT);
        if (n.isEmpty()) return "";
        int ch = f.channelCount;
        String layout = ch == 6 ? "5.1" : ch == 8 ? "7.1" : ch == 2 ? "stereo" : ch == 1 ? "mono" : ch > 0 ? ch + "ch" : "";
        return layout.isEmpty() ? n : n + " " + layout;
    }

    /** المفكك اللي طاح هو FFmpeg نفسه */
    public static boolean failedInSoftware(PlaybackException e) {
        if (e instanceof ExoPlaybackException) {
            String n = ((ExoPlaybackException) e).rendererName;
            return n != null && n.toLowerCase(java.util.Locale.ROOT).contains("ffmpeg");
        }
        return false;
    }
}
