package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * التقييم وسنة الإصدار للبطاقات والترتيب (نفس mzMeta* في splayer.js على الكمبيوتر).
 *
 * المصدر بالترتيب: قائمة السيرفر نفسها (rating / year / releaseDate)، ثم السنة من الاسم «Title (2024)»،
 * ثم ما حُفظ هنا من صفحة العمل بعد فتحها (get_vod_info / get_series_info) أو من بيانات TMDB المشتركة.
 * لكل حساب سيرفر على حدة، بسقف {@link #MAX} عمل (الأقدم يُحذف).
 */
public final class MetaCache {

    private static final String PREFS = "almezo_meta";
    private static final int MAX = 8000;
    private static final Pattern YEAR = Pattern.compile("(?<!\\d)(19[2-9]\\d|20\\d\\d)(?!\\d)");
    private static final Pattern NAME_YEAR_BRACKET = Pattern.compile("[(\\[]\\s*(19[2-9]\\d|20\\d\\d)\\s*[)\\]]");
    private static final Pattern NAME_YEAR_DASH = Pattern.compile("[-–|]\\s*(19[2-9]\\d|20\\d\\d)\\s*$");
    private static SharedPreferences sp;
    private static int saves;

    private MetaCache() { }

    private static synchronized SharedPreferences sp(Context c) {
        if (sp == null) sp = c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return sp;
    }

    private static String key(String acc, String type, String id) {
        return (acc == null || acc.isEmpty() ? "none" : acc) + "_" + (Models.SERIES.equals(type) ? "s" : "v") + "_" + id;
    }

    /** سنة صالحة (1920 حتى السنة القادمة) من نص مثل «2024-05-01» أو «2024»، وإلا 0. */
    public static int validYear(String v) {
        if (v == null) return 0;
        Matcher m = YEAR.matcher(v);
        if (!m.find()) return 0;
        int y = Integer.parseInt(m.group(1));
        return y <= Calendar.getInstance().get(Calendar.YEAR) + 1 ? y : 0;
    }

    /** السنة من اسم العمل فقط بين قوسين أو بعد شرطة في آخره: «Title (2024)»، «Title - 2024». */
    public static int nameYear(String name) {
        if (name == null) return 0;
        Matcher m = NAME_YEAR_BRACKET.matcher(name);
        if (m.find()) return validYear(m.group(1));
        m = NAME_YEAR_DASH.matcher(name);
        return m.find() ? validYear(m.group(1)) : 0;
    }

    /** {التقييم×10، السنة} أو null. */
    public static int[] get(Context c, String acc, String type, String id) {
        if (c == null || id == null) return null;
        return parse(sp(c).getString(key(acc, type, id), null));
    }

    private static int[] parse(String v) {
        if (v == null) return null;
        String[] p = v.split("\\|");
        try {
            return new int[]{Integer.parseInt(p[0]), p.length > 1 ? Integer.parseInt(p[1]) : 0};
        } catch (Exception e) {
            return null;
        }
    }

    /** يحفظ ما عُرف من التقييم (0–10) والسنة، ويكمل القديم بدل أن يمسحه. */
    public static void save(Context c, String acc, String type, String id, float rating, int year) {
        if (c == null) return;
        SharedPreferences.Editor e = sp(c).edit();
        if (put(e, c, acc, type, id, rating, year)) e.apply();
        if (saves >= 50) { saves = 0; prune(c); }
    }

    /** دفعة كاملة (بطاقات القسم) في كتابة واحدة: كل كتابة تعيد حفظ الملف كله، وكانت عشرين كتابة متتالية. */
    static void saveAll(Context c, String acc, String type, Map<String, ContentMeta.Meta> found) {
        if (c == null || found == null || found.isEmpty()) return;
        SharedPreferences.Editor e = sp(c).edit();
        boolean any = false;
        for (Map.Entry<String, ContentMeta.Meta> m : found.entrySet()) {
            any |= put(e, c, acc, type, m.getKey(), m.getValue().r, m.getValue().y);
        }
        if (any) e.apply();
        if (saves >= 50) { saves = 0; prune(c); }
    }

    private static boolean put(SharedPreferences.Editor e, Context c, String acc, String type, String id, float rating, int year) {
        if (id == null || id.isEmpty()) return false;
        int r = rating > 0 && rating <= 10 ? Math.round(rating * 10) : 0;
        int y = year >= 1920 && year <= Calendar.getInstance().get(Calendar.YEAR) + 1 ? year : 0;
        if (r == 0 && y == 0) return false;
        int[] old = get(c, acc, type, id);
        if (old != null) {
            if (r == 0) r = old[0];
            if (y == 0) y = old[1];
            if (old[0] == r && old[1] == y) return false;
        }
        e.putString(key(acc, type, id), r + "|" + y + "|" + System.currentTimeMillis());
        saves++;
        return true;
    }

    /** يكمل التقييم والسنة الناقصة في عناصر القائمة من المحفوظ (سريع: قراءة من الذاكرة). */
    public static void fill(Context c, String acc, String type, List<Models.Item> items) {
        if (c == null || items == null || Models.LIVE.equals(type)) return;
        // السنة من الاسم حُسبت مرة عند قراءة القائمة (Xtream.streams): كانت تُحسب هنا من جديد لكل
        // عناصر «الكل» (عشرات الآلاف) على خيط الواجهة مع كل فتح للقسم أو ترتيب
        SharedPreferences saved = sp(c);
        String head = key(acc, type, "");
        for (Models.Item it : items) {
            if (it == null || it.id == null) continue;
            if (it.rating > 0 && it.year > 0) continue;
            int[] m = parse(saved.getString(head + it.id, null));
            if (m == null) continue;
            if (it.rating <= 0 && m[0] > 0) it.rating = m[0] / 10f;
            if (it.year <= 0 && m[1] > 0) it.year = m[1];
        }
    }

    private static void prune(Context c) {
        Map<String, ?> all = sp(c).getAll();
        if (all.size() <= MAX) return;
        List<Map.Entry<String, ?>> list = new ArrayList<>(all.entrySet());
        java.util.Collections.sort(list, (a, b) -> Long.compare(stamp(a.getValue()), stamp(b.getValue())));
        SharedPreferences.Editor e = sp(c).edit();
        for (int i = 0; i < list.size() - MAX; i++) e.remove(list.get(i).getKey());
        e.apply();
    }

    private static long stamp(Object v) {
        try {
            String[] p = String.valueOf(v).split("\\|");
            return p.length > 2 ? Long.parseLong(p[2]) : 0L;
        } catch (Exception e) {
            return 0L;
        }
    }
}
