package com.almezo.servers.nat;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * مطابقة اسم القناة الناقلة ("beIN SPORTS 1") بقنوات اشتراك العميل. نفس منطق matches.js في الويب:
 * يجب تطابق العلامة والرقم، وأي كلمة تميّز قناة أخرى (PREMIUM / MAX / English...) ترفض المرشّح.
 * بلا رقم في اسم القناة لا نخمّن (null) — الأفضل فتح البحث من تشغيل قناة خاطئة.
 */
final class ChannelMatch {

    private static final Set<String> QUALITY = new HashSet<>(Arrays.asList(
            "hd", "fhd", "sd", "uhd", "4k", "hevc", "h265", "fullhd", "ar", "arabic", "mena", "me", "live", "tv",
            "channel", "sports", "sport", "vip"));
    private static final Set<String> DISTINCT = new HashSet<>(Arrays.asList(
            "premium", "max", "xtra", "extra", "english", "en", "eng", "fr", "french", "france", "tr", "turkey",
            "usa", "us", "nba", "news", "kids"));
    private static final Pattern PARTS = Pattern.compile("[a-z]+|[0-9]+|[\\u0600-\\u06ff]+");

    private ChannelMatch() { }

    static List<String> tokens(String s) {
        s = String.valueOf(s == null ? "" : s).toLowerCase(Locale.US)
                .replaceAll("بي\\s*[اإ]ن\\s*سبور?ت?س?|بين\\s*سبورت", " bein sports ")
                .replaceAll("اون\\s*تايم|أون\\s*تايم|on\\s*time", " ontime ")
                .replaceAll("abu\\s*dhabi|ابو\\s*ظبي|أبو\\s*ظبي", " ad ")
                .replaceAll("الكاس|al\\s*kass", " alkass ");
        List<String> out = new ArrayList<>();
        for (String t : s.split("[^a-z0-9\\u0600-\\u06ff]+")) {
            if (t.isEmpty()) continue;
            Matcher m = PARTS.matcher(t);
            while (m.find()) {
                String p = m.group();
                if ("beinsports".equals(p)) { out.add("bein"); out.add("sports"); }
                else out.add(p);
            }
        }
        return out;
    }

    private static boolean isNum(String t) { return t.matches("\\d+"); }

    static Models.Item find(List<Models.Item> list, String chName) {
        List<String> want = new ArrayList<>();
        for (String t : tokens(chName)) if (!QUALITY.contains(t)) want.add(t);
        List<String> nums = new ArrayList<>();
        for (String t : want) if (isNum(t)) nums.add(t);
        if (want.isEmpty() || nums.isEmpty() || list == null) return null;
        Models.Item best = null;
        int bestScore = Integer.MIN_VALUE;
        for (Models.Item c : list) {
            List<String> tk = tokens(c.safeName());
            if (!tk.containsAll(want)) continue;
            int cn = 0;
            for (String t : tk) if (isNum(t) && t.length() < 3) cn++;
            if (cn != nums.size()) continue;
            boolean bad = false;
            int extra = 0;
            for (String t : tk) {
                if (want.contains(t) || QUALITY.contains(t)) continue;
                if (DISTINCT.contains(t)) { bad = true; break; }
                extra++;
            }
            if (bad) continue;
            int score = -extra * 2 + (tk.contains("hd") || tk.contains("fhd") ? 2 : 0) + (tk.contains("ar") ? 1 : 0);
            if (score > bestScore) { bestScore = score; best = c; }
        }
        return best;
    }

    /** هل اسم القناة المفتوحة هو القناة الناقلة نفسها؟ (نفس قواعد find: علامة ورقم وبلا كلمة تميّز قناة أخرى) */
    static boolean same(String channelName, String broadcastName) {
        List<String> want = new ArrayList<>();
        for (String t : tokens(broadcastName)) if (!QUALITY.contains(t)) want.add(t);
        int nums = 0;
        for (String t : want) if (isNum(t)) nums++;
        if (want.isEmpty() || nums == 0) return false;
        List<String> tk = tokens(channelName);
        if (!tk.containsAll(want)) return false;
        int cn = 0;
        for (String t : tk) if (isNum(t) && t.length() < 3) cn++;
        if (cn != nums) return false;
        for (String t : tk) {
            if (want.contains(t) || QUALITY.contains(t)) continue;
            if (DISTINCT.contains(t)) return false;
        }
        return true;
    }

    /** كلمة البحث حين لا يوجد تطابق مؤكد ("beIN SPORTS" → "bein"). */
    static String brand(String chName) {
        for (String t : tokens(chName)) if (!QUALITY.contains(t) && !isNum(t)) return t;
        return "";
    }
}
