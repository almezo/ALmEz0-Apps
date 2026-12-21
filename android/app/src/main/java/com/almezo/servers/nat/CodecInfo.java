package com.almezo.servers.nat;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Tracks;

import java.util.Locale;

/**
 * صيغة الفيديو والصوت في الملف المفتوح، وهل الجهاز هذا يدعمها.
 *
 * كان أي فشل يطلع للمشترك «تعذر استكمال البث من السيرفر» حتى لو الملف وصل سليم والجهاز هو اللي ما يفكّش
 * صيغته (مثبت 20/12/2026: نفس الملف H.264 10-bit أسود على بوكس أندرويد 7 ويخدم على موبايل أندرويد 11).
 */
public final class CodecInfo {
    public final boolean hasVideo, hasAudio;
    /** صيغة قصيرة ثابتة للعرض والإحصائيات: "hevc 10bit"، "eac3"... وفارغة لو غير معروفة. */
    public final String video, audio;
    /** أعلى دعم يعلنه الجهاز لأي مسار (C.FORMAT_HANDLED = مدعوم بالكامل). */
    public final int videoSupport, audioSupport;

    private CodecInfo(boolean hasVideo, boolean hasAudio, String video, String audio, int vs, int as) {
        this.hasVideo = hasVideo;
        this.hasAudio = hasAudio;
        this.video = video;
        this.audio = audio;
        this.videoSupport = vs;
        this.audioSupport = as;
    }

    public static CodecInfo of(Tracks tracks) {
        Format v = null, a = null;
        int vs = C.FORMAT_UNSUPPORTED_TYPE, as = C.FORMAT_UNSUPPORTED_TYPE;
        boolean vSel = false, aSel = false;
        for (Tracks.Group g : tracks.getGroups()) {
            int type = g.getType();
            if (type != C.TRACK_TYPE_VIDEO && type != C.TRACK_TYPE_AUDIO) continue;
            for (int i = 0; i < g.length; i++) {
                boolean sel = g.isTrackSelected(i);
                int sup = g.getTrackSupport(i);
                if (type == C.TRACK_TYPE_VIDEO) {
                    if (v == null || (sel && !vSel)) v = g.getTrackFormat(i);
                    vSel |= sel;
                    vs = Math.max(vs, sup);
                } else {
                    if (a == null || (sel && !aSel)) a = g.getTrackFormat(i);
                    aSel |= sel;
                    as = Math.max(as, sup);
                }
            }
        }
        return new CodecInfo(v != null, a != null, name(v), name(a), vs, as);
    }

    /** الجهاز يقول صراحة إنه ما يدعمش الصيغة كاملة (بعضهم يشغّلها رغم ذلك، فما نحكموش بيه وحده). */
    public boolean videoDoubtful() {
        return hasVideo && videoSupport < C.FORMAT_HANDLED;
    }

    /** لا مفكك للفيديو إطلاقاً: المشغل ما يختارش مسار الصورة. */
    public boolean videoImpossible() {
        return hasVideo && videoSupport < C.FORMAT_EXCEEDS_CAPABILITIES;
    }

    /** لا مفكك للصوت إطلاقاً (مثل Dolby على بوكس بلا ترخيص): الصورة تمشي بلا صوت. */
    public boolean audioImpossible() {
        return hasAudio && audioSupport < C.FORMAT_EXCEEDS_CAPABILITIES;
    }

    /** خطأ من فك التشفير داخل الجهاز (لا من السيرفر ولا من النت). */
    public static boolean isDeviceError(PlaybackException e) {
        if (e == null) return false;
        switch (e.errorCode) {
            case PlaybackException.ERROR_CODE_DECODER_INIT_FAILED:
            case PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED:
            case PlaybackException.ERROR_CODE_DECODING_FAILED:
            case PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES:
            case PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED:
            // مخرج الصوت في الجهاز رفض الصوت (مثلاً 6 قنوات): كان يتحسب خطأ سيرفر ويجرّب امتدادات ثانية
            case PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED:
            case PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED:
            case 5003: // AUDIO_TRACK_OFFLOAD_WRITE_FAILED
                return true;
            default:
                return false;
        }
    }

    /** الملف وصل لكن ما ينقراش (خربان أو نوعه غير معروف). */
    public static boolean isFileError(PlaybackException e) {
        if (e == null) return false;
        return e.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED
                || e.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED;
    }

    static String name(Format f) {
        if (f == null || f.sampleMimeType == null) return "";
        String m = f.sampleMimeType.toLowerCase(Locale.ROOT);
        String c = f.codecs == null ? "" : f.codecs.toLowerCase(Locale.ROOT);
        switch (m) {
            case "video/hevc": return c.matches("h(vc|ev)1\\.[a-c]?2\\..*") ? "hevc 10bit" : "hevc";
            case "video/avc": return c.matches("avc[13]\\.6e.*") ? "h264 10bit" : "h264";
            case "video/dolby-vision": return "dolby vision";
            case "video/av01": return "av1";
            case "video/x-vnd.on2.vp9": return c.startsWith("vp09.02") ? "vp9 10bit" : "vp9";
            case "video/mp4v-es": return "mpeg4";
            case "audio/mp4a-latm": return "aac";
            case "audio/mpeg": return "mp3";
            case "audio/eac3-joc": return "eac3 atmos";
            case "audio/vnd.dts": return "dts";
            case "audio/vnd.dts.hd": return "dts hd";
            case "audio/true-hd": return "truehd";
            default:
                String s = m.substring(m.indexOf('/') + 1).replaceAll("[^a-z0-9.+-]", "");
                return s.length() > 20 ? s.substring(0, 20) : s;
        }
    }
}
