package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * إشعار فيلم أو مسلسل جديد يفتح صفحته في المشغل مباشرة.
 *
 * الإشعار يُكتب من سيرفر المدير المصدر، والعميل قد يكون على سيرفر آخر بأرقام مختلفة، فالبحث
 * بالاسم (بعد تنظيفه) في قائمة سيرفر العميل نفسه، والرقم والسنة للترجيح فقط بين المتشابهات.
 * غير موجود عند العميل، أو لا حساب مفعّل: لا شيء يحدث، ويبقى المشغل مفتوحاً كالعادة.
 */
public final class ContentLink {

    private static final String PREFS = "almezo_content_link";
    /** ضغطة قديمة لا تفتح شيئاً فجأة لاحقاً (مثلاً بعد ساعة من التسجيل) */
    private static final long PENDING_MAX_MS = 5 * 60_000L;
    private static final Handler UI = new Handler(Looper.getMainLooper());

    public final String type;  // Models.VOD أو Models.SERIES
    public final String name;
    public final String year;
    public final String id;

    private ContentLink(String type, String name, String year, String id) {
        this.type = type;
        this.name = name;
        this.year = year;
        this.id = id;
    }

    /** contentType من الإشعار: movie أو series (الحلقة الجديدة تفتح صفحة مسلسلها). */
    public static ContentLink of(String contentType, String name, String year, String id) {
        String t = contentType == null ? "" : contentType.trim().toLowerCase(Locale.ROOT);
        String type = "movie".equals(t) ? Models.VOD : ("series".equals(t) || "episode".equals(t)) ? Models.SERIES : null;
        if (type == null || name == null || norm(name).isEmpty()) return null;
        return new ContentLink(type, name.trim(), year == null ? "" : year.trim(), id == null ? "" : id.trim());
    }

    // ---------------------------------------------------------------- النقل بين الطرق

    public static ContentLink fromMap(java.util.Map<String, String> d) {
        if (d == null) return null;
        return of(d.get("contentType"), d.get("contentName"), d.get("contentYear"), d.get("contentId"));
    }

    public static ContentLink fromJson(JSONObject o) {
        if (o == null) return null;
        return of(o.optString("contentType", ""), o.optString("contentName", ""), o.optString("contentYear", ""), o.optString("contentId", ""));
    }

    public void putInto(JSONObject o) {
        try {
            o.put("contentType", Models.VOD.equals(type) ? "movie" : "series");
            o.put("contentName", name);
            o.put("contentYear", year);
            o.put("contentId", id);
        } catch (Exception ignored) { }
    }

    public void putInto(Intent i) {
        i.putExtra("contentType", Models.VOD.equals(type) ? "movie" : "series");
        i.putExtra("contentName", name);
        i.putExtra("contentYear", year);
        i.putExtra("contentId", id);
    }

    public static ContentLink fromIntent(Intent i) {
        if (i == null) return null;
        return of(i.getStringExtra("contentType"), i.getStringExtra("contentName"), i.getStringExtra("contentYear"), i.getStringExtra("contentId"));
    }

    // ---------------------------------------------------------------- الضغطة المنتظرة

    /**
     * ضغطة على إشعار والبرنامج مغلق أو خلف شاشة أخرى: تُحفظ، وتفتحها أول شاشة للمشغل تظهر
     * بحساب مفعّل (البوابة وشاشة الدخول تنتظران حتى يكتمل الدخول).
     */
    public static void setPending(Context c, ContentLink l) {
        JSONObject o = new JSONObject();
        l.putInto(o);
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("link", o.toString()).putLong("at", System.currentTimeMillis()).apply();
    }

    public static ContentLink takePending(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String raw = p.getString("link", null);
        if (raw == null) return null;
        long at = p.getLong("at", 0);
        p.edit().clear().apply();
        if (System.currentTimeMillis() - at > PENDING_MAX_MS) return null;
        try { return fromJson(new JSONObject(raw)); } catch (Exception e) { return null; }
    }

    /** وقت الضغطة المنتظرة (0 = لا شيء): شاشة البداية والمتجر يفتحان المشغل لأجلها. */
    public static long pendingAt(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return p.contains("link") ? p.getLong("at", 0) : 0;
    }

    public static boolean hasPending(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).contains("link");
    }

    // ---------------------------------------------------------------- الفتح

    /** يبحث في سيرفر العميل المفعّل ويفتح الصفحة؛ غير موجود = لا شيء. */
    public static void open(final Activity a, final ContentLink l) { open(a, l, null, null); }

    public static void open(final Activity a, final ContentLink l, final Runnable notFound) { open(a, l, notFound, null); }

    /**
     * notFound: غير موجود في سيرفر العميل أو لا حساب مفعّل. found: قبل فتح الصفحة مباشرة
     * (مثلاً إغلاق صندوق الإشعارات). كلاهما على الخيط الرئيسي.
     */
    public static void open(final Activity a, final ContentLink l, final Runnable notFound, final Runnable found) {
        if (a == null || l == null) return;
        final Models.Account acc = new Store(a).active();
        if (acc == null) { if (notFound != null) notFound.run(); return; }
        final Context app = a.getApplicationContext();
        Xtream.IO.execute(() -> {
            Models.Item hit = null;
            try {
                // القائمة نفسها التي يتصفحها العميل (من الذاكرة أو ملف الكاش غالباً): طلب واحد على الأكثر
                Xtream api = new Xtream(app, acc);
                hit = find(api.streams(l.type, false), l);
                // إشعار «جديد الميزو» عن عمل أُضيف بعد آخر تحديث للقائمة: تُجدَّد مرة ثم يُبحث فيها من جديد
                if (hit == null && api.savedOlderThan(l.type, 2L * 60 * 60 * 1000)) hit = find(api.streams(l.type, true), l);
            } catch (Throwable t) {
                android.util.Log.w("ContentLink", "lookup failed", t);
            }
            android.util.Log.i("ContentLink", l.type + " «" + l.name + "» → " + (hit != null ? hit.id : "not on this server"));
            final Models.Item it = hit;
            UI.post(() -> {
                if (a.isFinishing() || a.isDestroyed()) return;
                if (it == null) { if (notFound != null) notFound.run(); return; }
                if (found != null) { try { found.run(); } catch (Throwable ignored) { } }
                Intent i = new Intent(a, Models.VOD.equals(l.type) ? MovieDetailsActivity.class : SeriesDetailsActivity.class);
                i.putExtra("id", it.id);
                i.putExtra("name", it.safeName());
                i.putExtra("cover", it.icon);
                i.putExtra("rating", it.rating);
                if (Models.VOD.equals(l.type)) i.putExtra("ext", it.extension);
                try { a.startActivity(i); } catch (Throwable ignored) { }
            });
        });
    }

    /** نفس الاسم بعد التنظيف؛ عند التشابه: نفس الرقم (نفس السيرفر) ثم نفس السنة. */
    static Models.Item find(List<Models.Item> items, ContentLink l) {
        if (items == null || items.isEmpty()) return null;
        String want = norm(l.name), wantLoose = norm(l.name, true);
        if (want.isEmpty()) return null;
        String year = l.year.matches("\\d{4}") ? l.year : yearIn(l.name);
        // فحص سريع قبل التنظيف الكامل: قوائم السيرفرات فيها عشرات الآلاف من الأسماء، والتنظيف
        // الكامل لكل اسم بطيء على صناديق التلفاز الضعيفة. كل كلمات الاسم يجب أن تظهر فيه.
        List<String> keys = keyTokens(wantLoose);
        Models.Item best = null;
        int bestScore = -1;
        for (Models.Item it : items) {
            if (it == null || it.name == null) continue;
            if (!keys.isEmpty() && !containsAll(fold(it.name), keys)) continue;
            String itYear = yearIn(it.name);
            if (!want.equals(norm(it.name))) {
                // "Dune - 2026" مقابل "Dune (2026)": يُقبل فقط إن لم تختلف السنتان
                if (!wantLoose.equals(norm(it.name, true))) continue;
                if (!year.isEmpty() && !itYear.isEmpty() && !year.equals(itYear)) continue;
            }
            int score = 0;
            if (!l.id.isEmpty() && l.id.equals(it.id)) score += 2;
            if (!year.isEmpty() && year.equals(itYear)) score += 1;
            if (score > bestScore) { best = it; bestScore = score; }
        }
        return best;
    }

    /** كلمات الاسم المكوّنة من حروف إنجليزية/أرقام أو عربية فقط (يطابقها fold مباشرة). */
    static List<String> keyTokens(String normed) {
        List<String> out = new java.util.ArrayList<>();
        for (String w : normed.split(" ")) {
            if (w.length() < 2) continue;
            boolean plain = true;
            for (int i = 0; i < w.length() && plain; i++) {
                char c = w.charAt(i);
                plain = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || (c >= 'ء' && c <= 'ي');
            }
            if (plain) out.add(w);
        }
        // الأطول أولاً: يُستبعد أغلب الأسماء من أول فحص
        java.util.Collections.sort(out, (x, y) -> y.length() - x.length());
        return out;
    }

    private static boolean containsAll(String hay, List<String> keys) {
        for (String k : keys) if (hay.indexOf(k) < 0) return false;
        return true;
    }

    /** طي خفيف بلا تعابير: أحرف صغيرة، الألف والتاء المربوطة والياء موحّدة، بلا تشكيل ولا تطويل. */
    static String fold(String s) {
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x80 || (c >= 'ء' && c <= 'ي') || (c >= 'ً' && c <= 'ٟ') || c == 'ٰ') {
                foldChar(b, c);
            } else {
                // حرف نادر (لاتيني بعلامة مثل é في "Amélie"، أشكال العرض العربية ﻻ، ...): يُفكّ كما يفعل
                // norm بـNFKD، وإلا اختلف المفتاح ("amelie") عن الاسم المطوي ("amélie") فيُستبعد الفيلم الصحيح
                String d = Normalizer.normalize(String.valueOf(c), Normalizer.Form.NFKD);
                for (int j = 0; j < d.length(); j++) {
                    char x = d.charAt(j);
                    int t = Character.getType(x);
                    if (t == Character.NON_SPACING_MARK || t == Character.ENCLOSING_MARK || t == Character.COMBINING_SPACING_MARK) continue;
                    foldChar(b, x);
                }
            }
        }
        return b.toString();
    }

    private static void foldChar(StringBuilder b, char c) {
        if (c >= 'A' && c <= 'Z') c = (char) (c + 32);
        else if (c == 'أ' || c == 'إ' || c == 'آ' || c == 'ٱ') c = 'ا';
        else if (c == 'ة') c = 'ه';
        else if (c == 'ى' || c == 'ئ') c = 'ي';
        else if (c == 'ؤ') c = 'و';
        else if (c == 'ـ' || (c >= 'ً' && c <= 'ٟ') || c == 'ٰ') return;
        b.append(c);
    }

    private static final Pattern P_YEAR = Pattern.compile("(?:^|\\D)((?:19|20)\\d{2})(?=\\D|$)");
    private static final Pattern P_SPACES = Pattern.compile("\\s+");
    // "EN - " بحروف كبيرة فقط كالسيرفر: "Dune: Part Three" ليست بادئة
    private static final Pattern P_PIPE_PREFIX = Pattern.compile("^\\s*\\|?\\s*[A-Za-z0-9]{2,5}\\s*\\|\\s*");
    private static final Pattern P_DASH_PREFIX = Pattern.compile("^\\s*[A-Z]{2,4}\\s*[:\\-–]\\s+");
    private static final Pattern P_BRACKETS = Pattern.compile("\\[[^\\]]*\\]");
    private static final Pattern P_SUBS = Pattern.compile("\\((?:multi[- ]?sub|dubbed|مدبلج|مترجم|vip)[^)]*\\)");
    private static final Pattern P_QUALITY = Pattern.compile("\\b(4k|uhd|fhd|hd|sd|hevc|h\\.?26[45]|1080p|720p|2160p|multi[- ]?sub|vip)\\b");
    private static final Pattern P_PAREN_YEAR = Pattern.compile("\\(\\s*(?:19|20)\\d{2}\\s*\\)");
    private static final Pattern P_KIND_WORD = Pattern.compile("^\\s*(?:مسلسل|فيلم)\\s+");
    private static final Pattern P_TAIL_YEAR = Pattern.compile("[\\s\\-–:|.]+(?:19|20)\\d{2}\\s*$");
    private static final Pattern P_MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern P_NON_WORD = Pattern.compile("[^\\p{L}\\p{N}]+");

    private static String yearIn(String s) {
        Matcher m = P_YEAR.matcher(s == null ? "" : s);
        String y = "";
        while (m.find()) y = m.group(1);
        return y;
    }

    /**
     * الاسم بلا بادئة اللغة ("AR |" "EN -")، ولا الجودة، ولا السنة بين قوسين، ولا الرموز، وبحروف
     * عربية موحّدة. نفس قواعد cleanName في دالة الإشعارات على السيرفر ومثيلتها في splayer.js.
     */
    static String norm(String raw) { return norm(raw, false); }

    static String norm(String raw, boolean loose) {
        if (raw == null) return "";
        String s = P_SPACES.matcher(raw).replaceAll(" ").trim();
        for (int i = 0; i < 3; i++) {
            s = P_PIPE_PREFIX.matcher(s).replaceFirst("");
            s = P_DASH_PREFIX.matcher(s).replaceFirst("");
        }
        s = s.toLowerCase(Locale.ROOT);
        s = P_BRACKETS.matcher(s).replaceAll(" ");
        s = P_SUBS.matcher(s).replaceAll(" ");
        s = P_QUALITY.matcher(s).replaceAll(" ");
        // السنة بين قوسين أينما كانت. رقم هو الاسم نفسه يبقى ("1917"، "Blade Runner 2049")
        s = P_PAREN_YEAR.matcher(s).replaceAll(" ");
        s = P_KIND_WORD.matcher(s).replaceFirst("");
        if (loose) {
            // "Dune - 2026": يُقبل فقط مع تطابق السنة (find)
            String noTail = P_TAIL_YEAR.matcher(s).replaceFirst("");
            if (!noTail.trim().isEmpty()) s = noTail;
        }
        s = P_MARKS.matcher(Normalizer.normalize(s, Normalizer.Form.NFKD)).replaceAll("");
        s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ٱ', 'ا')
                .replace('ة', 'ه').replace('ى', 'ي').replace("ـ", "");
        return P_NON_WORD.matcher(s).replaceAll(" ").trim();
    }
}
