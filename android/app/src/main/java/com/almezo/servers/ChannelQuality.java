package com.almezo.servers;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * جودة القناة من اسمها، باش نلقوا نسخة أخف من نفس القناة في القائمة (beIN SPORTS 1 FHD ← HD ← SD).
 * نفس القواعد حرفياً في مشغل الكمبيوتر (mzChannelBase / mzChannelRank في splayer.js).
 */
final class ChannelQuality {
    private ChannelQuality() { }

    /** حروف الجودة الصغيرة اللي تحطها اللوحات فوق السطر (ᴴᴰ ᶠᴴᴰ ˢᴰ ⁴ᴷ ...) → حروف عادية. */
    private static final String SUP_FROM = "ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁᵂᵃᵇᵈᵉᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶠᶜᶻ⁰¹²³⁴⁵⁶⁷⁸⁹";
    private static final String SUP_TO = "abdeghijklmnoprtuwabdeghijklmnoprstuvwxyfcz0123456789";

    private static final Pattern Q_TOKENS = Pattern.compile(
            "\\b(4k|8k|uhd|2160p?|fhd|full\\s*hd|1080[pi]?|hd|720p?|sd|576p?|480p?|360p?|240p?|low|lq|hq|"
                    + "hevc|h\\s?265|h\\s?264|x265|x264|50\\s*fps|60\\s*fps|fps|raw|backup)\\b");
    // بعد norm النقطة تولي فراغ: «H.265» تجي «h 265»
    private static final Pattern R5 = Pattern.compile("\\b(4k|8k|uhd|2160p?)\\b");
    private static final Pattern R4 = Pattern.compile("\\b(fhd|full\\s*hd|1080[pi]?)\\b");
    private static final Pattern R1 = Pattern.compile("\\b(sd|576p?|480p?|360p?|240p?|low|lq)\\b");
    private static final Pattern HEVC = Pattern.compile("\\b(hevc|h\\s?265|x265)\\b");
    private static final Pattern SPACES = Pattern.compile("\\s+");
    private static final Pattern NOISE = Pattern.compile("[^\\p{L}\\p{N}]+");

    static String norm(String title) {
        if (title == null) return "";
        StringBuilder b = new StringBuilder(title.length());
        for (int i = 0; i < title.length(); i++) {
            char c = title.charAt(i);
            int k = SUP_FROM.indexOf(c);
            b.append(k >= 0 ? SUP_TO.charAt(k) : c);
        }
        String s = Normalizer.normalize(b.toString(), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
        // «HD» ملصوقة في الاسم (beINSPORTS1HD نادرة) ما نلمسوهاش: الكلمات المنفصلة بس
        return " " + NOISE.matcher(s).replaceAll(" ").trim() + " ";
    }

    /** اسم القناة بلا علامات الجودة (للمقارنة بين النسخ). */
    static String base(String title) {
        String s = Q_TOKENS.matcher(norm(title)).replaceAll(" ");
        return SPACES.matcher(s).replaceAll(" ").trim();
    }

    /** ترتيب الجودة: 5 = 4K، 4 = FHD، 3 = HD (أو بلا علامة)، 1 = SD/منخفضة. */
    static int rank(String title) {
        String s = norm(title);
        if (R5.matcher(s).find()) return 5;
        if (R4.matcher(s).find()) return 4;
        if (R1.matcher(s).find()) return 1;
        return 3;
    }

    static boolean hevc(String title) {
        return HEVC.matcher(norm(title)).find();
    }
}
