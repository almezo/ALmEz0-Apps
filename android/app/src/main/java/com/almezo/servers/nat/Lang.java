package com.almezo.servers.nat;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import com.almezo.servers.R;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * لغة مشغل الميزو الأصلي: عربي (الافتراضي) أو إنجليزي.
 *
 * بدل تعديل مئات المواضع في الكود، الترجمة تعمل على شجرة العناصر بعد بنائها: كل نص أو تلميح
 * موجود في القاموس يُستبدل بالإنجليزية، وما ليس في القاموس (أسماء الأفلام والقنوات والأقسام
 * القادمة من سيرفر العميل) يبقى كما هو. ومع الإنجليزية ينقلب اتجاه الشاشات إلى LTR.
 */
public final class Lang {

    private static final String PREFS = "almezo_native_player";
    private static final String KEY = "app_lang";
    private static Boolean cachedEn = null;

    private Lang() { }

    // ------------------------------------------------------------------ الحالة

    public static boolean isEnglish(Context c) {
        if (cachedEn != null) return cachedEn;
        try {
            SharedPreferences p = c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            cachedEn = "en".equals(p.getString(KEY, "ar"));
        } catch (Throwable t) {
            cachedEn = Boolean.FALSE;
        }
        return cachedEn;
    }

    /** للمساعدات الثابتة بلا Context (المدد في Ui): آخر لغة قُرئت. */
    public static boolean englishNow() { return Boolean.TRUE.equals(cachedEn); }

    public static void setEnglish(Context c, boolean en) {
        cachedEn = en;
        try {
            c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putString(KEY, en ? "en" : "ar").apply();
        } catch (Throwable ignored) { }
    }

    /** اتجاه الشاشة الموافق للغة: LTR للإنجليزية وRTL للعربية. */
    public static int direction(Context c) {
        return isEnglish(c) ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL;
    }

    // ------------------------------------------------------------------ الترجمة

    /** يترجم نصاً واحداً، ويعيده كما هو إن لم يكن في القاموس. */
    public static String t(Context c, String text) {
        if (text == null || text.length() == 0 || !isEnglish(c)) return text;
        return translate(text);
    }

    /** ذاكرة صغيرة للنتائج: نفس النص (اسم قناة عربي مثلاً) لا يُعاد فحصه مع كل رسم. */
    private static final int CACHE_MAX = 1500;
    private static final Map<String, String> CACHE = new LinkedHashMap<String, String>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> e) { return size() > CACHE_MAX; }
    };

    private static String translate(String raw) {
        synchronized (CACHE) {
            String c = CACHE.get(raw);
            if (c != null) return c;
        }
        String out = translateNow(raw, 0);
        synchronized (CACHE) { CACHE.put(raw, out); }
        return out;
    }

    private static String translateNow(String raw, int depth) {
        String s = raw.trim().replaceAll("\\s+", " ");
        if (s.isEmpty()) return raw;
        String hit = MAP.get(s);
        if (hit != null) return hit;
        // قوالب فيها متغيرات: {n} رقم و{s} نص (اسم قناة أو سيرفر)، والنص المتغير يُترجم هو نفسه
        if (depth < 2) {
            for (Template tp : TEMPLATES) {
                Matcher m = tp.re.matcher(s);
                if (!m.matches()) continue;
                StringBuilder b = new StringBuilder();
                Matcher o = SLOT.matcher(tp.out);
                int last = 0, g = 1;
                while (o.find()) {
                    b.append(tp.out, last, o.start());
                    String v = g <= m.groupCount() ? m.group(g) : "";
                    g++;
                    b.append(v == null ? "" : translateNow(v, depth + 1));
                    last = o.end();
                }
                b.append(tp.out.substring(last));
                return b.toString();
            }
        }

        // نص طويل ليس في القاموس: قصة فيلم أو ردّ المساعد، لا عبارة من المشغل
        if (s.length() > 160) return raw;

        // نص يبدأ بعبارة معروفة ثم قيمة متغيّرة: "تم الاستئناف من 00:12". العبارة الأطول هي الأدق
        String best = null;
        for (String k : MAP.keySet()) {
            if (k.length() >= 6 && (best == null || k.length() > best.length()) && s.startsWith(k)
                    && isPhraseEnd(s, k)) best = k;
        }
        if (best != null) return MAP.get(best) + s.substring(best.length());

        // عبارات زمنية وقصيرة تظهر داخل نصوص مركّبة. إن بقي في الناتج كلام عربي فالنص اسم أو جملة لا
        // نعرفها: «ساعة ونص» كانت تصير «hour ونص»
        String sub = s;
        for (String k : INLINE) {
            if (sub.contains(k)) sub = sub.replace(k, MAP.get(k));
        }
        if (!sub.equals(s) && !hasArabic(sub)) return sub;

        // "5 حلقات" أو "3 مواسم"
        int sp = s.indexOf(' ');
        if (sp > 0) {
            String head = s.substring(0, sp);
            String tail = MAP.get(s.substring(sp + 1));
            if (tail != null && head.matches("[0-9٠-٩]+")) return head + " " + tail;
        }
        return raw;
    }

    /**
     * هل العبارة k كاملة في أول النص؟ «كوميديا» لا تبدأ بعبارة «كوميدي»، و«مغامرة في الصحراء» اسم
     * فيلم لا عبارة «مغامرة» يتبعها متغير.
     */
    private static boolean isPhraseEnd(String s, String k) {
        if (s.length() == k.length()) return true;
        char last = k.charAt(k.length() - 1), next = s.charAt(k.length());
        if (Character.isLetterOrDigit(last) && (Character.isLetter(next) || (next >= 0x064B && next <= 0x0652))) return false;
        return k.indexOf(' ') >= 0 || last == ':' || !hasArabic(s.substring(k.length()));
    }

    /** نص جاء من السيرفر (اسم فيلم أو قناة أو قسم): لا يُترجم حتى لو طابق كلمة في القاموس («حرب»). */
    public static void keep(TextView v, boolean on) {
        if (v != null) v.setTag(R.id.mz_keep_text, on ? Boolean.TRUE : null);
    }

    /** يعرض اسماً من السيرفر كما هو؛ وفي «المسلسل - الحلقة 5» تُترجم كلمة الحلقة وحدها. */
    public static void title(TextView v, String name) {
        if (v == null) return;
        keep(v, true);
        v.setText(title(v.getContext(), name));
    }

    public static String title(Context c, String name) {
        if (name == null || !isEnglish(c)) return name;
        return name.replaceFirst(" - الحلقة ([0-9]+)$", " - Episode $1");
    }

    /** يطبّق اللغة على شجرة عناصر: النصوص والتلميحات والاتجاه. */
    public static void apply(View root) {
        if (root == null) return;
        Context c = root.getContext();
        if (c == null) return;
        root.setLayoutDirection(direction(c));
        if (!isEnglish(c)) return;
        walk(root);
    }

    public static void apply(Activity a) {
        if (a != null) apply(a.getWindow() != null ? a.getWindow().getDecorView() : null);
    }

    public static void apply(Dialog d) {
        if (d != null && d.getWindow() != null) apply(d.getWindow().getDecorView());
    }

    private static void walk(View v) {
        // كثير من التصاميم تضع layoutDirection="rtl" صراحةً، وهي تتغلب على اتجاه الأب،
        // فنعيد ضبط الاتجاه على كل عنصر حتى تنقلب الشاشة كاملة في الإنجليزية.
        v.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        if (v instanceof TextView) {
            TextView tv = (TextView) v;
            // اتجاه نص عربي مفروض في التصميم (textDirection="rtl" أو علامة RLM في أول السطر) كان
            // يصفّ السطر الإنجليزي على اليمين: في الإنجليزية يتبع النص أول حرف فيه
            if (tv.getTextDirection() == View.TEXT_DIRECTION_RTL) tv.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG);
            CharSequence txt0 = tv.getText();
            if (txt0 instanceof String && txt0.length() > 1 && txt0.charAt(0) == '\u200F') tv.setText(txt0.toString().substring(1));
            CharSequence txt = tv.getText();
            if (txt != null && txt.length() > 0 && tv.getTag(R.id.mz_keep_text) == null && hasArabic(txt)) {
                String out = translate(txt.toString());
                if (!out.equals(txt.toString())) tv.setText(out);
            }
            CharSequence hint = tv.getHint();
            if (hint != null && hint.length() > 0 && hasArabic(hint)) {
                String out = translate(hint.toString());
                if (!out.equals(hint.toString())) tv.setHint(out);
            }
        }
        CharSequence cd = v.getContentDescription();
        if (cd != null && cd.length() > 0 && hasArabic(cd)) {
            String out = translate(cd.toString());
            if (!out.equals(cd.toString())) v.setContentDescription(out);
        }
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) walk(g.getChildAt(i));
        }
    }

    private static boolean hasArabic(CharSequence s) {
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= 0x0600 && ch <= 0x06FF) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ القاموس
    private static final Map<String, String> MAP = new HashMap<>();

    private static final class Template {
        final Pattern re; final String out;
        Template(Pattern re, String out) { this.re = re; this.out = out; }
    }
    private static final Pattern SLOT = Pattern.compile("\\{(n|s)\\}");
    private static final List<Template> TEMPLATES = new ArrayList<>();

    private static void put(String ar, String en) {
        ar = ar.trim().replaceAll("\\s+", " "); // النص المترجَم يُطبَّع بنفس الطريقة (مسافتان بعد الرمز مثلاً)
        if (!ar.contains("{n}") && !ar.contains("{s}")) { MAP.put(ar, en); return; }
        StringBuilder re = new StringBuilder("^");
        Matcher m = SLOT.matcher(ar);
        int last = 0;
        while (m.find()) {
            if (m.start() > last) re.append(Pattern.quote(ar.substring(last, m.start())));
            re.append("n".equals(m.group(1)) ? "([0-9٠-٩][0-9٠-٩.,:/]*)" : "(.+?)");
            last = m.end();
        }
        if (last < ar.length()) re.append(Pattern.quote(ar.substring(last)));
        re.append("$");
        TEMPLATES.add(new Template(Pattern.compile(re.toString()), en));
        // القوالب الأطول أولاً حتى لا يلتقط قالب عام جملة لها قالب أدق
        java.util.Collections.sort(TEMPLATES, (a, b) -> b.re.pattern().length() - a.re.pattern().length());
    }

    /**
     * ترجمة دائمة لشجرة عناصر (شاشة أو نافذة منبثقة): الآن، ثم مع كل تغيّر في التخطيط بفاصل
     * بسيط، لأن الصفوف والرسائل تُبنى بعد الفتح. بالعربية لا يُركَّب شيء إطلاقاً.
     */
    public static void install(final View root) {
        if (root == null) return;
        apply(root);
        if (!isEnglish(root.getContext())) return;
        root.getViewTreeObserver().addOnGlobalLayoutListener(new android.view.ViewTreeObserver.OnGlobalLayoutListener() {
            private long last = 0;
            private boolean trailing = false;
            @Override
            public void onGlobalLayout() {
                long now = System.currentTimeMillis();
                if (now - last < 120) {
                    // تغيّر داخل الفاصل كان يضيع حتى التخطيط التالي: مرور أخير بعده
                    if (!trailing) { trailing = true; root.postDelayed(() -> { trailing = false; last = System.currentTimeMillis(); apply(root); }, 130); }
                    return;
                }
                last = now;
                apply(root);
            }
        });
        root.postDelayed(() -> apply(root), 400);
        root.postDelayed(() -> apply(root), 1200);
        root.postDelayed(() -> apply(root), 2500);
        // نص يتغيّر بنفس الحجم (آخر تحديث، العدّاد، حالة التنزيل) لا يسبب تخطيطاً جديداً فكان يبقى
        // عربياً: مرور خفيف كل ثانية ما دامت الشاشة ظاهرة (النتائج محفوظة في CACHE فالكلفة صغيرة)
        final Runnable[] tick = new Runnable[1];
        tick[0] = () -> {
            if (!root.isAttachedToWindow()) return;
            if (root.getWindowVisibility() == View.VISIBLE) apply(root);
            root.postDelayed(tick[0], 1000);
        };
        root.postDelayed(tick[0], 1000);
    }

    /** عبارات تُستبدل أينما وردت داخل النص، لا في أوله فقط (الأطول أولاً). */
    private static final String[] INLINE = {
            "قبل دقيقتين", "قبل دقيقة", "قبل ساعتين", "قبل ساعة", "قبل يومين", "قبل يوم",
            "منذ ثوانٍ", "دقائق", "دقيقة", "ساعات", "ساعة", "يوماً", "أيام", "قبل", "الآن",
            "مساءً", "صباحاً"
    };

    static {
        // الشاشات والتنقل
        put("مشغل الميزو", "ALmEz0 Player");
        put("مشغل الميزو - ALmEz0", "ALmEz0 Player");
        put("سيرفرات الميزو", "ALmEz0 Servers");
        // شاشة البداية
        put("أهلاً بك في الميزو", "Welcome to ALmEz0");
        put("اختر ما تريد فتحه", "Choose what to open");
        put("فتح مشغل الميزو", "Open ALmEz0 Player");
        put("القنوات المباشرة والأفلام والمسلسلات", "Live channels, movies and series");
        put("فتح متجر الميزو", "Open ALmEz0 Store");
        put("اشتراكات السيرفرات وتطبيقات الشاشات والعروض", "Server subscriptions, smart TV apps and offers");
        put("أول مرة؟ سجّل الدخول بحسابك أو أنشئ حسابًا جديدًا، ثم يفتح المشغل مباشرة.", "First time? Sign in or create an account, then the player opens right away.");
        // نافذة الإشعارات وإعداداتها
        put("الإشعارات", "Notifications");
        put("إعدادات الإشعارات", "Notification settings");
        put("لا توجد إشعارات حالياً", "No notifications yet");
        put("اختر الإشعارات التي تصلك:", "Choose which notifications you get:");
        put("المباريات القوية", "Big matches");
        put("أفلام ومسلسلات جديدة", "New movies & series");
        put("العروض والتخفيضات", "Offers & discounts");
        put("صوت الإشعار", "Notification sound");
        put("مفعّل", "On");
        put("متوقف", "Off");
        put("صفوف شاشة التلفزيون", "TV home screen rows");
        put("صفوف الميزو في شاشة التلفزيون", "Almezo rows on the TV home screen");
        put("تظهر في الشاشة الرئيسية للتلفزيون خارج البرنامج. الضغط على أي بطاقة يفتحها في الميزو.",
                "They show on the TV home screen outside the app. Pressing any card opens it in Almezo.");
        put("متابعة المشاهدة", "Continue watching");
        put("الفيلم أو المسلسل الذي توقفت عنده، ليُفتح وتكمل من حيث توقفت", "The movie or series you stopped; it opens so you carry on where you left off");
        put("جديد الميزو", "New on Almezo");
        put("آخر الأفلام والمسلسلات في سيرفرك", "The latest movies and series on your server");
        put("مباريات اليوم", "Today's matches");
        put("المباريات المهمة اليوم ووقتها والقناة", "Today's big matches, their time and channel");
        put("إن لم يظهر صف: من الشاشة الرئيسية للتلفزيون ← «تخصيص القنوات» وفعّل صفوف الميزو. بعض شاشات البوكسات لا تدعم هذه الصفوف.",
                "If a row doesn't show: on the TV home screen open \"Customize channels\" and turn on the Almezo rows. Some box home screens don't have these rows.");
        put("التحديثات والتنبيهات المهمة وتذكيرات المباريات التي طلبتها تصلك دائماً. الإشعارات المطفأة تبقى في هذه القائمة.",
                "Updates, important alerts and match reminders you asked for always reach you. Turned-off notifications stay in this list.");
        put("سيرفرات الميزو - ALmEz0", "ALmEz0 Servers");
        put("الأفلام", "Movies");
        put("المسلسلات", "Series");
        put("البث المباشر", "Live TV");
        put("الأقسام", "Categories");
        put("المفضلة", "Favorites");
        put("المضافة حديثاً", "Recently added");
        put("المضاف حديثا", "Recently added");
        put("متابعة المشاهدة", "Continue watching");
        put("الكل", "All");
        put("بحث", "Search");
        put("نتائج البحث", "Search results");
        put("مسح البحث", "Clear search");
        put("عرض الكل", "View all");
        put("الرجوع", "Back");
        put("رجوع", "Back");
        put("الرجوع للرئيسية", "Back to home");
        put("المتجر", "Store");
        put("الرجوع لكود السيرفر", "Back to server code");
        put("الصعود للأعلى", "Back to top");
        put("إغلاق", "Close");
        put("إلغاء", "Cancel");
        put("حفظ وتطبيق", "Save and apply");
        put("تراجع", "Go back"); // زر الرجوع في نوافذ التأكيد (لا يعني التراجع عن عملية تمت)
        put("خيارات", "Options");
        put("الإعدادات", "Settings");
        put("تحديث", "Refresh");
        put("إعادة المحاولة", "Retry");
        put("إرسال", "Send");
        put("حذف", "Delete");
        put("حذف من متابعة المشاهدة", "Remove from Continue watching");
        put("تم الحذف من متابعة المشاهدة", "Removed from Continue watching");
        put("تحذير", "Warning");
        put("نعم، خروج", "Yes, sign out");

        // الدخول والحساب
        put("تسجيل الدخول", "Sign in");
        put("تسجيل الخروج", "Sign out");
        put("اسم المستخدم", "Username");
        put("اسم المستخدم:", "Username:");
        put("اسم المستخدم: user123", "Username: user123");
        put("كلمة المرور", "Password");
        put("إظهار/إخفاء كلمة المرور", "Show / hide password");
        put("أدخل كود السيرفر للمتابعة", "Enter the server code to continue");
        put("مثال: 123", "Example: 123");
        put("إضافة سيرفر جديد", "Add a new server");
        put("السيرفر", "Server");
        put("الاتصال بالسيرفر", "Connecting to server");
        put("جارٍ الاتصال بالسيرفر", "Connecting to the server");
        put("قوائم التشغيل وتبديل السيرفر", "Playlists and switch server");
        put("قوائم التشغيل وسيرفراتي", "My playlists and servers");
        put("سيرفرات محفوظة", "saved servers");
        put("{n} سيرفرات محفوظة", "{n} saved servers");
        put("سيرفر واحد محفوظ", "1 saved server");
        put("سيرفران محفوظان", "2 saved servers");
        put("{n} سيرفراً محفوظاً", "{n} saved servers");
        put("منتهي", "Expired");
        put("حساب منتهي الصلاحية", "Expired account");
        put("محظور", "Banned");
        put("موقوف", "Suspended");
        put("حساب غير نشط", "Inactive account");
        put("غير معروف للسيرفر", "Unknown to the server");
        put("غير متوفر", "Not available");
        put("سيرفر مارفل", "Marvel Server");
        put("تفعيل الحساب", "Activate account");
        put("حساب تجريبي", "Trial account");
        put("حساب نشط ✓", "Active account ✓");
        put("✓ الحساب النشط حالياً", "✓ Currently active account");
        put("تم حذف الحساب", "Account deleted");
        put("معلومات الحساب", "Account information");
        put("إعادة جولة المشغل", "Replay the player tour");
        put("حالة الحساب", "Account status");
        put("الملف الشخصي", "Profile");
        put("متصل", "Online");
        put("الحد الأقصى للاتصالات", "Maximum connections");
        put("الاتصالات النشطة حالياً", "Active connections");
        put("تاريخ بدء الاشتراك", "Subscription start date");
        put("تاريخ انتهاء الاشتراك", "Subscription end date");
        put("غير محدود (دائم)", "Unlimited (permanent)");
        put("غير معروف", "Unknown");
        put("يرجى إدخال اسم المستخدم وكلمة المرور", "Please enter your username and password");
        put("يرجى إدخال كود السيرفر للمتابعة", "Please enter the server code to continue");
        put("بيانات الدخول غير صحيحة، يرجى التحقق من اسم المستخدم وكلمة المرور",
                "Incorrect sign-in details. Please check your username and password");
        put("كود السيرفر غير صحيح، يرجى التأكد من الكود والمحاولة مجدداً.",
                "Incorrect server code. Please check it and try again.");
        put("هل أنت متأكد أنك تريد تسجيل الخروج من السيرفر الحالي؟",
                "Are you sure you want to sign out of the current server?");
        put("اضغط مرة أخرى للخروج من التطبيق", "Press back again to exit");

        // المحتوى والتفاصيل
        put("القصة", "Storyline");
        put("المخرج:", "Director: ");
        put("الممثلون:", "Cast: ");
        put("★ التقييم:", "★ Rating:");
        put("الحلقات والمواسم", "Episodes and seasons");
        put("الحلقة", "Episode");
        put("· الحلقة", "· Episode");
        put("حلقة", "episode");
        put("حلقة كاملة", "full episode");
        put("الموسم", "Season");
        put("موسم", "season");
        put("موسم 1", "Season 1");
        put("الحلقة التالية", "Next episode");
        put("الحلقة السابقة", "Previous episode");
        put("هذه آخر حلقة في الموسم", "This is the last episode of the season");
        put("هذه أول حلقة في الموسم", "This is the first episode of the season");
        put("كل حلقات الموسم", "All episodes of the season");
        put("فيلم", "Movie");
        put("مسلسل", "Series");
        put("قناة مباشرة", "Live channel");
        put("صفحة الفيلم", "Movie page");
        put("صفحة المسلسل", "Series page");
        put("شاهد الآن", "Watch now");
        put("مشاهدة", "Watch");
        put("▶ تشغيل القناة", "▶ Play channel");
        put("مشاهدة الإعلان الترويجي", "Watch trailer");
        put("شاهد القنوات مباشرة", "Watch channels live");
        put("تصفح جميع الأفلام", "Browse all movies");
        put("تصفح المسلسلات والحلقات", "Browse series and episodes");
        put("أفلام رائجة للمشاهدة الآن", "Trending movies to watch now");
        put("مسلسلات رائجة للمشاهدة الآن", "Trending series to watch now");
        put("الأفلام الأكثر مشاهدة واختياراً", "Most watched movies");
        put("الأفلام الأكثر متابعة وتقييماً", "Top rated movies");
        put("المسلسلات الأكثر متابعة وتقييماً", "Top rated series");
        put("المسلسلات الأكثر مشاهدة واختياراً", "Most watched series");
        put("آخر القنوات المشاهدة", "Recently watched channels");
        put("اختيار نمط الجهاز ونظام التحكم", "Choose device mode and controls");
        put("لا يوجد وصف متاح لهذا الفيلم.", "No description available for this movie.");
        put("لا يوجد وصف متاح لهذا المسلسل.", "No description available for this series.");
        put("لا توجد عناصر في هذا القسم", "No items in this category");
        put("لا توجد نتائج مطابقة لبحثك", "No results match your search");
        put("جاري تحميل تفاصيل القصة...", "Loading storyline...");
        put("جاري تعريب القصة...", "Translating the storyline...");
        put("ابحث في جميع الأفلام والمسلسلات (الكل)...", "Search all movies and series...");
        put("ابحث في جميع القنوات...", "Search all channels...");
        put("LIVE مباشر", "LIVE");
        put("تمت الإضافة إلى المفضلة", "Added to favorites");
        put("تمت الإزالة من المفضلة", "Removed from favorites");

        // الترتيب والعرض
        put("الترتيب والعرض", "Sort and display");
        put("الترتيب الافتراضي", "Default order");
        put("الاسم (أ - ي)", "Name (A - Z)");
        put("الأعلى تقييماً", "Highest rated");
        put("المصدر: TMDB", "Source: TMDB");
        put("الأحدث إصداراً", "Newest release");
        put("تعذّرت ترجمة القصة إلى العربية الآن.", "The story could not be translated right now.");
        put("الاسم (ي - أ)", "Name (Z - A)");
        put("أُضيفت", "Added");
        put("+ جديدة", "+ new");
        put("إخفاء أسماء القنوات والأفلام من الملصقات", "Hide channel and movie names on posters");

        // المشغل
        put("جودة الفيديو", "Video quality");
        put("الصوت واللغة", "Audio and language");
        put("الترجمة", "Subtitles");
        put("الأبعاد", "Aspect ratio");
        put("الأبعاد: 16:9 (عريضة)", "Aspect ratio: 16:9 (wide)");
        put("الأبعاد: 4:3 (تلفزيون)", "Aspect ratio: 4:3 (TV)");
        put("الأبعاد: أصلي (تناسب)", "Aspect ratio: original (fit)");
        put("الأبعاد: تكبير وقص (Zoom)", "Aspect ratio: zoom and crop");
        put("الأبعاد: تمديد كامل (Fill)", "Aspect ratio: fill");
        put("أصلي", "Original");
        put("تكبير", "Zoom");
        put("تمديد", "Stretch");
        put("السرعة (1x)", "Speed (1x)");
        put("السرعة (", "Speed (");
        put("· السرعة:", "· Speed:");
        put("من البداية ↺", "From the start ↺");
        put("تم الاستئناف من", "Resumed from");
        put("القناة التالية", "Next channel");
        put("القناة السابقة", "Previous channel");
        put("التالي:", "Next:");
        put("الآن:", "Now:");
        put("الآن", "Now");
        put("متوقف مؤقتاً", "Paused");
        put("انقطع الاتصال، إعادة المحاولة…", "Connection lost, retrying…");
        put("تم قفل الشاشة", "Screen locked");
        put("تم فتح قفل الشاشة", "Screen unlocked");
        put("لا توجد ترجمة لهذا الفيديو", "No subtitles for this video");
        put("رابط الفيديو غير صالح", "Invalid video link");
        put("خطأ في تشغيل الوسائط:", "Media playback error:");
        put("تعذر تشغيل الفيديو:", "Could not play the video:");
        put("تعذر فتح الرابط", "Could not open the link");
        put("تعذر فتح المصدر", "Could not open the source");
        put("لا يوجد تطبيق لتشغيل الإعلان على هذا الجهاز", "No app on this device can play the trailer");
        put("جاري البحث عن أجهزة البث المتاحة...", "Searching for available cast devices...");

        // التنزيلات
        put("التنزيل", "Download");
        put("تنزيل", "Download");
        put("التنزيلات", "Downloads");
        put("كل التنزيلات", "All downloads");
        put("تنزيل الحلقة", "Download episode");
        put("تنزيل الموسم", "Download season");
        put("تنزيل الموسم (", "Download season (");
        put("تقدّم تنزيل الأفلام والحلقات", "Movie and episode download progress");
        put("جاري التنزيل", "Downloading");
        put("تم التنزيل", "Downloaded");
        put("تم التنزيل — جاهز للمشاهدة بدون إنترنت", "Downloaded — ready to watch offline");
        put("في قائمة الانتظار", "Queued");
        put("في قائمة الانتظار بعده:", "Queued after it:");
        put("قيد التنزيل أو الانتظار", "Downloading or queued");
        put("منزّلة أو في قائمة التنزيل", "Downloaded or queued");
        put("الموسم منزّل بالكامل ✓", "Season fully downloaded ✓");
        put("الحلقة {n}", "Episode {n}");
        put("موسم {n}", "Season {n}");
        put("أُضيفت {n} حلقة إلى التنزيل — تُنزَّل واحدة تلو الأخرى", "{n} episodes added to downloads — they download one after another");
        put("الموسم {n}", "Season {n}");
        put("الموسم {n} · الحلقة {n}", "Season {n} · Episode {n}");
        put("تنزيل الموسم {n}", "Download season {n}");
        put("كل حلقات الموسم {n} منزّلة أو في قائمة التنزيل", "All episodes of season {n} are downloaded or in the download list");
        put("إيقاف مؤقت", "Pause");
        put("استئناف", "Resume");
        put("إلغاء التنزيل", "Cancel download");
        put("حذف الملف", "Delete file");
        put("مكان الحفظ:", "Saved to:");
        put("التنزيلات الجديدة ستُحفظ في:", "New downloads will be saved to:");
        put("ذاكرة الجهاز", "Device storage");
        put("بطاقة الذاكرة الخارجية (SD)", "External SD card");
        put("· المساحة المتاحة:", "· Free space:");
        put("· المتبقي:", "· Remaining:");
        put("· متاح", "· available");
        put("الحجم:", "Size:");
        put("لا توجد تنزيلات بعد", "No downloads yet");
        put("اضغط زر التنزيل في صفحة أي فيلم أو حلقة لتشاهدها لاحقاً بدون إنترنت",
                "Press the download button on any movie or episode to watch it later offline");
        put("يستمر التنزيل في الخلفية حتى لو أغلقت هذه النافذة أو البرنامج",
                "The download continues in the background even if you close this window or the app");
        put("إخفاء — يستمر في الخلفية", "Hide — continues in the background");
        put("متوقف أثناء المشاهدة", "Paused while watching");
        put("· متوقف أثناء المشاهدة", "· paused while watching");
        put("متوقف أثناء المشاهدة — يُستكمل بعد إغلاق المشغل",
                "Paused while watching — resumes after the player closes");
        put("المساحة غير كافية على الجهاز", "Not enough space on the device");
        put("الملف غير موجود على الجهاز", "The file is not on the device");
        put("الملف غير موجود على السيرفر", "The file is not on the server");
        put("تعذّر حفظ الملف", "Could not save the file");
        put("ملف جاهز للمشاهدة بدون إنترنت (", "File ready to watch offline (");
        put("حلقة إلى التنزيل — تُنزَّل واحدة تلو الأخرى", "episodes queued — downloaded one after another");
        put("— تنزيل واحد في كل مرة حتى لا يحظر السيرفر الاتصال",
                "— one download at a time so the server does not block the connection");

        // أخطاء الاتصال
        put("تعذّر الاتصال بالسيرفر", "Could not connect to the server");
        put("تعذر تحميل المحتوى من السيرفر، أعد المحاولة بعد قليل",
                "Could not load the content from the server. Try again in a little while");
        put("تعذر تحميل حلقات المسلسل", "Could not load the series episodes");
        put("تعذر التحديث - تُعرض آخر نسخة محفوظة", "Could not refresh — showing the last saved copy");
        put("تعذر تحديث باقة", "Could not refresh");
        put("تم تحديث باقة", "Updated");
        put("جاري تحديث الباقة...", "Refreshing...");
        put("جاري تحديث باقة", "Refreshing");
        put("، يرجى الانتظار...", ", please wait...");
        put("آخر تحديث:", "Last update:");
        put("لم يتم بعد", "not yet");
        put("تعذر التحديث - اضغط زر التحديث للمحاولة", "Could not refresh — press the refresh button to try again");
        put("التحديث مستمر — اضغط لفتح النسخة المحفوظة", "Still refreshing — press to open the saved copy");
        put("لا يوجد اتصال بالإنترنت — يُعاد التحميل وحده فور عودته", "No internet connection — it reloads by itself when it is back");
        put("لا يوجد اتصال بالإنترنت", "No internet connection");
        put("تعذر تحميل حلقات المسلسل من السيرفر", "Could not load the episodes from the server");
        put("لا توجد حلقات لهذا المسلسل في السيرفر حتى الآن", "This series has no episodes on the server yet");
        put("تعذر تحميل تفاصيل المسلسل الآن.", "Could not load the series details right now.");
        put("تعذر تحميل تفاصيل الفيلم الآن، ويمكنك مشاهدته مباشرة.", "Could not load the movie details right now. You can still watch it.");
        put("بانتظار عودة الإنترنت — يكمل وحده من حيث توقف", "Waiting for the internet — it continues from where it stopped");
        put("بطاقة الذاكرة غير موصولة — الملف محفوظ عليها", "The memory card is not connected — the file is saved on it");
        put("السيرفر أرسل رسالة بدل الفيديو — حاول لاحقاً", "The server sent a message instead of the video — try again later");
        put("انتهى اشتراك هذا الحساب — جدّده ثم اضغط استئناف", "This account's subscription has ended — renew it, then press Resume");
        put("السيرفر رفض التنزيل (", "The server refused the download (");
        put("خطأ من السيرفر (", "Server error (");
        put("فشل:", "Failed:");
        put("بنجاح (", "successfully (");

        // نمط الجهاز
        put("نمط الجهاز ونظام التحكم", "Device mode and controls");
        put("شاشة أندرويد / رسيفر", "Android TV / receiver");
        put("ريموت كنترول", "Remote control");
        put("شاشة لمس", "Touch screen");
        put("هاتف أو تابلت", "Phone or tablet");
        put("تفعيل النمط", "Apply mode");
        put("تم تفعيل", "Enabled");
        put("تم تفعيل نمط التلفزيون (ريموت كنترول)", "TV mode enabled (remote control)");
        put("تم تفعيل نمط اللمس (هاتف / تابلت)", "Touch mode enabled (phone / tablet)");
        put("✓ مفعّل حالياً", "✓ Currently active");

        // المساعد
        put("مساعد الميزو", "AI Assistant");
        put("مساعد الميزو الذكي ✨", "ALmEz0 AI Assistant ✨");
        put("يعرف محتوى سيرفرك ويبحث لك في الإنترنت عن المباريات والمعلومات",
                "Knows your server's content and searches the web for matches and information");
        put("اكتب سؤالك أو اضغط على الميكروفون للتحدث...", "Type your question or tap the microphone...");
        put("تحدث الآن واسأل مساعد الميزو...", "Speak now and ask the assistant...");
        put("تحدث بالصوت", "Voice input");
        put("سجل المحادثات", "Chat history");
        put("محادثة", "Conversation");
        put("مسح المحادثة", "Clear chat");
        put("حذف المحادثة", "Delete chat");
        put("لا توجد محادثات سابقة محفوظة", "No saved conversations");
        put("محادثة فارغة. كيف يمكنني مساعدتك؟ ✨", "Empty conversation. How can I help you? ✨");
        put("تم مسح المحادثة. كيف يمكنني مساعدتك الآن؟ ✨", "Chat cleared. How can I help you now? ✨");
        put("بدأنا محادثة جديدة! 🎬⚽ تفضل بسؤالي عن أي فيلم، مسلسل، أو مواعيد المباريات.",
                "New chat started! 🎬⚽ Ask me about any movie, series, or match schedule.");
        put("المصادر:", "Sources:");
        put("عذراً، تعذر الوصول إلى المساعد الآن. تحقق من اتصال الإنترنت وحاول مجدداً.",
                "Sorry, the assistant is unreachable right now. Check your internet and try again.");
        put("لم يصلني رد مكتمل هذه المرة. جرّب إعادة صياغة السؤال أو أعد إرساله.",
                "I did not get a complete reply this time. Try rephrasing or send it again.");
        put("مساعد الميزو وصل للحد المسموح من الطلبات حالياً. أعد المحاولة بعد قليل. 🙏",
                "The assistant has reached its request limit right now. Please try again shortly. 🙏");
        put("ميزة الإدخال الصوتي غير مدعومة على هذا الجهاز", "Voice input is not supported on this device");
        put("اقترح لي أفضل فيلم سهرة أكشن...", "Suggest a great action movie for tonight...");
        put("اقترح لي فيلم سهرة ممتاز متوفر في سيرفري", "Suggest a great movie available on my server");
        put("ما هي أحدث المسلسلات المتوفرة في سيرفري؟", "What are the newest series on my server?");
        put("ما هي القنوات الرياضية المتوفرة في سيرفري؟", "Which sports channels are on my server?");
        put("ما هي أهم مباريات اليوم ومواعيدها والقنوات الناقلة لها؟",
                "What are today's key matches, their times and channels?");
        put("• متى مباراة ريال مدريد القادمة وعلى أي قناة؟", "• When is Real Madrid's next match and on which channel?");
        put("🎬 فيلم سهرة", "🎬 Movie night");
        put("⚽ مباريات الليلة", "⚽ Tonight's matches");
        put("🏆 القنوات الرياضية", "🏆 Sports channels");
        put("📺 أحدث المسلسلات", "📺 Newest series");

        // الإشعارات والوقت
        put("إشعارات وتحديثات سيرفرات الميزو", "ALmEz0 Servers notifications and updates");
        put("تنبيهات سيرفرات الميزو", "ALmEz0 Servers alerts");
        put("منذ ثوانٍ", "seconds ago");
        put("قبل دقيقة", "a minute ago");
        put("قبل دقيقتين", "two minutes ago");
        put("قبل ساعة", "an hour ago");
        put("قبل ساعتين", "two hours ago");
        put("قبل يوم", "a day ago");
        put("قبل يومين", "two days ago");
        put("قبل", "ago");
        put("قبل {n} دقائق", "{n} minutes ago");
        put("تعذر تحميل الإشعارات، تحقق من الاتصال", "Could not load notifications. Check your connection");
        put("فتح الرابط ←", "Open link →");
        put("قبل {n} دقيقة", "{n} minutes ago");
        put("قبل {n} ساعات", "{n} hours ago");
        put("قبل {n} ساعة", "{n} hours ago");
        put("قبل {n} أيام", "{n} days ago");
        put("قبل {n} يوماً", "{n} days ago");
        put("دقيقة", "minute");
        put("دقائق", "minutes");
        put("ساعة", "hour");
        put("ساعات", "hours");
        put("أيام", "days");
        put("يوماً", "days");
        put("من", "of");
        put("صباحاً", "AM");
        put("مساءً", "PM");
        put("جميع الحقوق محفوظة © 2026", "All rights reserved © 2026");
        put("واتساب", "WhatsApp");
        put("فيسبوك", "Facebook");
        put("اتصال", "Call");

        // ---- إضافات 2.3.4: كل النصوص الظاهرة في المشغل والنوافذ (القوالب: {n} رقم، {s} نص)
        put("تشغيل الآن ({n})", "Play now ({n})");
        put("تشغيل الآن", "Play now");
        put("تعذر تشغيل الفيديو: {s}", "Could not play the video: {s}");
        put("خطأ في تشغيل الوسائط: {s}", "Playback error: {s}");
        put("السرعة ({s})", "Speed ({s})");
        put("مؤقت النوم", "Sleep timer");
        put("مؤقت النوم (يتبقى {n} دقيقة)", "Sleep timer ({n} min left)");
        put("تم إيقاف مؤقت النوم", "Sleep timer turned off");
        put("تم إيقاف المشغل (مؤقت النوم) 🌙", "The player was stopped (sleep timer) 🌙");
        put("سيتوقف المشغل خلال دقيقة (مؤقت النوم)", "The player will stop within a minute (sleep timer)");
        put("الجودة {s}", "Quality {s}");
        put("الصوت {n}", "Audio {n}");
        put("{s} (ستيريو)", "{s} (stereo)");
        put("غير محددة", "Unknown");
        put("تلقائي (حسب سرعة الإنترنت)", "Auto (based on internet speed)");
        put("بدون صورة", "No picture");
        put("جودة واحدة ثابتة من السيرفر", "One fixed quality from the server");
        put("كتم الصوت", "Mute");
        put("ترجمة {n}", "Subtitle {n}");
        put("بدون ترجمة", "No subtitles");
        put("✅  استقر الإنترنت — أعدناك إلى الوضع العادي. اضغط هنا إن أردت العودة إلى وضع الإنترنت الضعيف", "✅  Your internet is stable again — you are back in normal mode. Tap here to return to weak internet mode");
        put("عادي — مناسب للمشاهدة اليومية", "Normal — for everyday viewing");
        put("إنترنت ضعيف — مخزون احتياطي كبير لتعمل القناة دون تقطيع (متأخرة عن البث المباشر)", "Weak internet — a large buffer so the channel plays without cuts (behind live)");
        put("إنترنت ضعيف — يجمع مخزونًا احتياطيًا على الجهاز ويستمر دون توقف قدر الإمكان", "Weak internet — builds a buffer on the device and keeps playing without stops as much as possible");
        put("📶  هل يتقطع البث؟ اضغط هنا لتفعيل وضع الإنترنت الضعيف", "📶  Is the stream cutting out? Tap here to turn on weak internet mode");
        put("تم تفعيل وضع الإنترنت الضعيف لهذه المشاهدة — يعود إلى الوضع العادي تلقائيًا عند الخروج من المشغل", "Weak internet mode is on for this viewing — it goes back to normal when you leave the player");
        put("انقطع الاتصال، جاري إعادة الاتصال تلقائياً...", "Connection lost, reconnecting automatically...");
        put("⚠️  تعذّر التشغيل؟ أبلغنا بالمشكلة", "⚠️  Could not play? Tell us about the problem");
        put("انتهى اشتراكك في هذا السيرفر — جدّده ثم أعد التشغيل", "Your subscription on this server has ended — renew it, then play again");
        put("في السيرفر عطل مؤقت ({n})، جرّب بعد قليل", "The server has a temporary fault ({n}), try again shortly");
        put("آخر قناة: {s}", "Last channel: {s}");
        put("آخر قناة", "Last channel");
        put("لا توجد قناة سابقة بعد", "No previous channel yet");
        put("الآن: {s}", "Now: {s}");
        put("التالي: {s}", "Next: {s}");
        put("⭐ أعدناك إلى لحظتك {s}", "⭐ Back to your moment {s}");
        put("تم الاستئناف من {s}", "Resumed from {s}");
        put("شغّل الفيديو أولًا لتحفظ اللحظة", "Play the video first to save the moment");
        put("⭐ حُفظت في لحظاتي — الدقيقة {s}", "⭐ Saved to My moments — {s}");
        put("النافذة الصغيرة معطّلة في إعدادات جهازك لهذا التطبيق", "Picture-in-picture is turned off for this app in your device settings");
        put("جهازك لا يدعم النافذة الصغيرة", "Your device does not support picture-in-picture");
        put("تشغيل", "Play");
        put("مركز المباراة", "Match center");
        put("احفظ اللحظة", "Save this moment");
        put("تصغير المشغل", "Shrink the player");
        put("📶 وضع المشاهدة", "📶 Viewing mode");
        put("ممتاز", "Excellent");
        put("متوسط", "Fair");
        put("متذبذب", "Unstable");
        put("ضعيف", "Weak");
        put("يقطّع الآن", "Buffering now");
        put("جاري قياس السرعة…", "Measuring speed…");
        put("جاري تحديث باقة {s}، يرجى الانتظار...", "Updating the {s} list, please wait...");
        put("آخر تحديث: {s}", "Last update: {s}");
        put("تم تحديث باقة {s} بنجاح ({n} عنصر)", "{s} list updated ({n} items)");
        put("تعذر تحديث باقة {s}", "Could not update the {s} list");
        put("تجديد الاشتراك", "Renew subscription");
        put("جدول المباريات", "Match schedule");
        put("قياس السرعة", "Speed test");
        put("VPN الميزو", "ALmEz0 VPN");
        put("يفتح سيرفرك في البلدان وعلى الشبكات التي تمنعه", "Opens your server in countries and on networks that block it");
        put("غير متصل", "Not connected");
        put("اختر الدولة", "Choose a country");
        put("يمر عبر VPN سيرفر اشتراكك وحده، ولا يتغير شيء في بقية تطبيقات جهازك.", "Only your subscription server goes through the VPN. Nothing changes in the other apps on your device.");
        put("رأيك يهمنا", "Your feedback");
        put("تغيير اللغة", "Change language");
        put("الثيمات", "Themes");
        put("بحث بالصوت", "Voice search");
        put("قل اسم القناة...", "Say the channel name...");
        put("قل اسم الفيلم أو المسلسل...", "Say the movie or series name...");
        put("سيرفر ({s})", "Server ({s})");
        put("سيرفر اكس", "X Server");
        put("سيرفر نوفا", "Nova Server");
        put("سيرفر مافين", "Maven Server");
        put("سيرفر ميجا", "Mega Server");
        put("سيرفر نينجا", "Ninja Server");
        put("سيرفر MH", "MH Server");
        put("✓ تلقائي حسب الجهاز", "✓ Automatic for this device");
        put("التعرّف التلقائي على الجهاز", "Automatic device detection");
        put("بتوقيت ليبيا", "Libya time");
        put("إدارة سيرفرات IPTV المحفوظة والتبديل بينها بنقرة واحدة دون إعادة كتابة البيانات", "Manage your saved IPTV servers and switch between them with one tap, without typing your details again");
        put("ساعدنا على تطوير مشغل الميزو — كل رسالة تصل إلى الإدارة مباشرة", "Help us improve the ALmEz0 player — every message reaches the team directly");
        put("اسم القناة أو الفيلم أو المسلسل", "Channel, movie or series name");
        put("مثال: Interstellar أو مسلسل الحشاشين", "Example: Interstellar or a series name");
        put("لا توجد لديك طلبات حتى الآن. أي رسالة ترسلها من «رأيك يهمنا» تظهر هنا مع رد الإدارة.", "You have no requests yet. Any message you send from «Your feedback» appears here with the team's reply.");
        put("صورتي", "My photo");
        put("ثيم من صورتك، محفوظ في جهازك فقط", "A theme from your own photo, saved only on your device");
        put("الكلاسيكي", "Classic");
        put("ألوان الميزو الأولى: بطاقات ملوّنة وخلفية البوسترات", "The original ALmEz0 colours: coloured cards and a poster background");
        put("فشل التنزيل — اضغط للتفاصيل", "Download failed — tap for details");
        put("في قائمة التنزيل", "In the download queue");
        put("تم منع هذا الجهاز من استخدام سيرفرات الميزو بقرار من الإدارة.", "This device has been blocked from using ALmEz0 servers by the management.");
        put("للتواصل مع الإدارة أرسل لهم معرّف الجهاز:", "To contact the management, send them the device ID:");
        put("ذكّرني", "Remind me");
        put("⚽ المباراة تبدأ بعد {s}", "⚽ The match starts in {s}");
        put("منذ {n} دقيقة", "{n} min ago");
        put("منذ ساعة", "An hour ago");
        put("منذ ساعتين", "2 hours ago");
        put("منذ {n} ساعات", "{n} hours ago");
        put("منذ {n} ساعة", "{n} hours ago");
        put("منذ يوم", "A day ago");
        put("منذ يومين", "2 days ago");
        put("منذ {n} أيام", "{n} days ago");
        put("منذ {n} يوماً", "{n} days ago");
        put("السيرفر مشغول، إعادة المحاولة…", "The server is busy, retrying…");
        put("امتلأت الذاكرة — احذف ملفات ثم اضغط استئناف، وما تم تنزيله محفوظ", "Storage is full — delete some files, then press resume; what was downloaded is kept");
        put("لا يمكن الكتابة في مكان الحفظ — غيّر مكان التنزيل", "Cannot write to the save location — change the download location");
        put("تعذّرت الكتابة في مكان الحفظ (هل أُخرجت بطاقة الذاكرة؟) — ما تم تنزيله محفوظ", "Could not write to the save location (was the memory card removed?) — what was downloaded is kept");
        put("السيرفر رفض التنزيل ({n}) — قد يكون مشغولاً باتصال آخر أو انتهى الاشتراك", "The server refused the download ({n}) — it may be busy with another connection, or the subscription ended");
        put("خطأ من السيرفر ({n})", "Server error ({n})");
        put("فشل: {s}", "Failed: {s}");
        put("سيُحذف \"{s}\" من الجهاز.", "\"{s}\" will be deleted from this device.");
        put("سيتوقف تنزيل \"{s}\" ويُحذف ما تم تنزيله منه.", "The download of \"{s}\" will stop and the downloaded part will be deleted.");
        put("الملفات تُحفظ في ذاكرة الجهاز داخل البرنامج (متاح {s}). لا توجد بطاقة ذاكرة خارجية.", "Files are saved in the device storage inside the app ({s} free). There is no external memory card.");
        put("أهلاً بك في مساعد الميزو ✨", "Welcome to the ALmEz0 assistant ✨");
        put("أعرف كل ما في سيرفرك الحالي من أفلام ومسلسلات وقنوات، وأبحث لك في الإنترنت عن مواعيد المباريات والقنوات الناقلة. جرّب مثلاً:", "I know every movie, series and channel on your current server, and I search the internet for match times and the channels showing them. For example, try:");
        put("• اقترح لي فيلم أكشن للسهرة", "• Suggest an action movie for tonight");
        put("• هل فيلم Inception متوفر؟", "• Is Inception available?");
        put("انتظر حتى يكتمل الرد السابق", "Please wait for the previous reply to finish");
        put("جديدة", "New");
        put("لتفعيل مساعد الميزو افتح المشغل من داخل موقع الميزو بعد تسجيل الدخول في الموقع، ثم أعد السؤال.", "To use the ALmEz0 assistant, open the player from inside the ALmEz0 website after signing in there, then ask again.");
        put("منتج في موقع الميزو", "Product on the ALmEz0 website");
        put("صفحة المنتج", "Product page");
        put("قياس سرعة الإنترنت", "Internet speed test");
        put("فحص سرعة الاتصال وتحديد جودة البث الموصى بها", "Check your connection speed and the recommended stream quality");
        put("جاهز لبدء الفحص", "Ready to start");
        put("● الاستجابة", "● Ping");
        put("● التحميل", "● Download");
        put("● الثبات", "● Stability");
        put("التحميل", "Download");
        put("الاستجابة", "Ping");
        put("التقلب", "Jitter");
        put("📺 في انتظار الفحص...", "📺 Waiting for the test...");
        put("اضغط على زر الفحص لمعرفة جودة البث الأنسب لسرعتك الحالية.", "Press the test button to find the best stream quality for your current speed.");
        put("بدء الفحص", "Start test");
        put("🎉 تم تحديث الميزو بنجاح", "🎉 ALmEz0 was updated");
        put("أنت تستخدم الآن النسخة v{s}", "You are now using version v{s}");
        put("✨ ما الجديد", "✨ What's new");
        put("متابعة", "Continue");
        put("🛡 تحديث إلزامي v{s}", "🛡 Required update v{s}");
        put("✨ تحديث جديد متاح v{s}", "✨ New update available v{s}");
        put("يتوفر إصدار جديد ومطلوب للبرنامج", "A new required version of the app is available");
        put("يتوفر إصدار جديد للبرنامج", "A new version of the app is available");
        put("يجب تثبيت الإصدار الجديد v{s} للمتابعة، لضمان استقرار المشغل وتحديث السيرفرات وجودة البث.", "You need to install the new version v{s} to continue, for a stable player, updated servers and better streaming.");
        put("يتوفر الإصدار الجديد v{s} متضمناً تحسينات وميزات جديدة. يمكنك التحديث الآن أو الاستمرار في الاستخدام والتحديث لاحقاً.", "Version v{s} is available with improvements and new features. You can update now, or keep using the app and update later.");
        put("☑ ما الجديد في هذا الإصدار", "☑ What's new in this version");
        put("⬇ تنزيل وتثبيت التحديث الآن", "⬇ Download and install the update now");
        put("🕒 المتابعة والتحديث لاحقاً", "🕒 Continue and update later");
        put("جاري تنزيل التحديث داخلياً...", "Downloading the update...");
        put("جاري الاتصال بالسيرفر...", "Connecting to the server...");
        put("⏸ إيقاف مؤقت", "⏸ Pause");
        put("✕ إلغاء", "✕ Cancel");
        put("📦 تثبيت الآن", "📦 Install now");
        put("🛠 ثبّت يدوياً", "🛠 Install manually");
        put("جاري تثبيت التحديث…", "Installing the update…");
        put("بانتظار نتيجة التثبيت…", "Waiting for the installation result…");
        put("⚠ تعذر إكمال التنزيل التلقائي، يرجى التأكد من اتصال الإنترنت.", "⚠ The automatic download could not finish. Please check your internet connection.");
        put("↻ إعادة المحاولة", "↻ Retry");
        put("🌐 تنزيل عبر المتصفح", "🌐 Download in the browser");
        put("✅ اكتمل التنزيل", "✅ Download complete");
        put("✅ اكتمل التنزيل — جاري تثبيت التحديث…", "✅ Download complete — installing the update…");
        put("⚠ لا توجد مساحة كافية في الجهاز لتنزيل التحديث (يحتاج نحو 50 ميجابايت). أفرغ بعض المساحة واضغط «إعادة المحاولة».", "⚠ Not enough space to download the update (it needs about 50 MB). Free some space and press «Retry».");
        put("🔄 اجعل البرنامج يُفتح تلقائيًا بعد التحديث", "🔄 Let the app reopen by itself after updating");
        put("يمنع أندرويد أي برنامج من الفتح تلقائيًا بعد تحديثه، إلا إذا فعّلت له «الظهور فوق التطبيقات الأخرى».", "Android does not let an app reopen by itself after an update unless you allow it to «Display over other apps».");
        put("اضغط «تفعيل»، واختر «مشغل الميزو» (ALmEz0 Player) وفعّل الزر، ثم عُد بزر الرجوع — سيبدأ التحديث تلقائيًا. (مرة واحدة فقط)", "Press «Enable», choose «ALmEz0 Player» and turn the switch on, then come back with the back button — the update starts by itself. (Only once)");
        put("✅ تفعيل", "✅ Enable");
        put("تخطٍّ وأكمل التحديث", "Skip and continue the update");
        put("✅ تم! سيُفتح البرنامج تلقائيًا بعد التحديث", "✅ Done! The app will reopen by itself after the update");
        put("⚠ لم نجد متصفحًا في جهازك يفتح رابط التحديث. اضغط «إعادة المحاولة»، أو ثبّت متصفحًا ونزّل التحديث من موقع almezo.store وثبّته فوق البرنامج (دون حذفه).", "⚠ No browser was found to open the update link. Press «Retry», or install a browser, download the update from almezo.store and install it over the app (without removing it).");
        put("▶ استئناف", "▶ Resume");
        put("⏸ التنزيل متوقف مؤقتاً", "⏸ Download paused");
        put("ملف التحديث تالف فحُذف. اضغط «إعادة المحاولة» ليُنزَّل من جديد.", "The update file was damaged and was deleted. Press «Retry» to download it again.");
        put("وصل ملف التحديث ناقصًا أو تالفًا (غالبًا بسبب انقطاع الإنترنت). جارٍ تنزيله من جديد…", "The update file arrived incomplete or damaged (usually because the internet dropped). Downloading it again…");
        put("وصل ملف التحديث تالفًا مرة أخرى. اضغط «إعادة المحاولة»، أو نزّله عبر المتصفح.", "The update file arrived damaged again. Press «Retry», or download it in the browser.");
        put("إن ضغطت «تحديث» فانتظر قليلًا. وإن لم تضغط، فسيظهر لك زر «تثبيت الآن» بعد ثوانٍ.", "If you pressed «Update», please wait a little. If not, an «Install now» button will appear in a few seconds.");
        put("الملف الذي نُزّل هو نسختك نفسها أو أقدم منها (التحديث الجديد لم يصل إلى سيرفر التنزيل بعد). جرّب بعد دقائق.", "The downloaded file is your current version or older (the new update has not reached the download server yet). Try again in a few minutes.");
        put("الملف الذي نُزّل ليس ملف مشغل الميزو. جرّب مرة أخرى، أو نزّل التحديث من موقع almezo.store.", "The downloaded file is not the ALmEz0 player. Try again, or download the update from almezo.store.");
        put("جارٍ تجهيز التثبيت… ستظهر لك شاشة أندرويد، فاضغط فيها «تحديث».", "Preparing the installation… An Android screen will appear; press «Update» there.");
        put("استغرق التثبيت وقتًا أطول. إن لم تظهر لك شاشة التثبيت، فاضغط «تثبيت الآن» أو «ثبّت يدوياً».", "The installation is taking longer. If the install screen did not appear, press «Install now» or «Install manually».");
        put("ظهرت لك شاشة التثبيت العادية، فاضغط فيها «تثبيت».", "The normal install screen appeared; press «Install» there.");
        put("لم يفتح جهازك شاشة تثبيت التطبيقات. نزّل التحديث عبر المتصفح أو من موقع almezo.store وثبّته فوق البرنامج (دون حذفه).", "Your device did not open the app installer. Download the update in the browser or from almezo.store and install it over the app (without removing it).");
        put("إن ضغطت «تحديث» فانتظر قليلًا، سيُغلق البرنامج ويتحدّث تلقائيًا.", "If you pressed «Update», please wait; the app will close and update by itself.");
        put("ألغيت تثبيت التحديث. ستظهر لك نافذة التحديث مرة أخرى في الشاشة الرئيسية للمشغل.", "You cancelled the update. The update window will appear again on the player home screen.");
        put("لم يُثبَّت التحديث. ستظهر لك نافذة التحديث مرة أخرى في الشاشة الرئيسية للمشغل لتعيد المحاولة.", "The update was not installed. The update window will appear again on the player home screen so you can retry.");
        put("انتظر قليلًا ولا تغلق البرنامج. سيُغلق تلقائيًا بعد ثوانٍ ثم يُفتح بالنسخة الجديدة.", "Please wait and do not close the app. It will close in a few seconds and reopen with the new version.");
        put("انتظر قليلًا ولا تغلق البرنامج. سيُغلق تلقائيًا بعد ثوانٍ، ثم اضغط على إشعار «تم التحديث» الذي يظهر في الأعلى لفتحه.", "Please wait and do not close the app. It will close in a few seconds; then tap the «Updated» notification at the top to open it.");
        put("انتظر قليلًا ولا تغلق البرنامج. سيُغلق تلقائيًا بعد ثوانٍ، ثم افتحه من أيقونته.", "Please wait and do not close the app. It will close in a few seconds; then open it from its icon.");
        put("لم يكتمل التثبيت. اضغط «تثبيت الآن» ثم اضغط «تحديث» في شاشة أندرويد، أو اضغط «ثبّت يدوياً».", "The installation did not finish. Press «Install now», then «Update» on the Android screen, or press «Install manually».");
        put("تعذّر فتح شاشة التثبيت. اضغط «تثبيت الآن»، وإن تكرر ذلك فاضغط «ثبّت يدوياً».", "Could not open the install screen. Press «Install now»; if it happens again, press «Install manually».");
        put("اضغط «تحديث» في شاشة أندرويد التي ظهرت لك.", "Press «Update» on the Android screen that appeared.");
        put("لم تظهر شاشة التثبيت. اضغط «تثبيت الآن»، وإن لم تظهر فاضغط «ثبّت يدوياً».", "The install screen did not appear. Press «Install now»; if it still does not appear, press «Install manually».");
        put("التحديث جاهز. ستظهر لك شاشة أندرويد، فاضغط فيها «تحديث».", "The update is ready. An Android screen will appear; press «Update» there.");
        put("ألغيت التثبيت. اضغط «تثبيت الآن» لتكمل التحديث.", "You cancelled the installation. Press «Install now» to finish the update.");
        put("تعذّر تثبيت التحديث: لا توجد مساحة كافية في الجهاز. أفرغ بعض المساحة وجرّب مرة أخرى.", "Could not install the update: not enough space. Free some space and try again.");
        put("تعذّر تثبيت التحديث على هذا الجهاز. اضغط «ثبّت يدوياً»، أو نزّله من موقع almezo.store.", "Could not install the update on this device. Press «Install manually», or download it from almezo.store.");
        put("الجهاز منع تثبيت التحديث. اسمح بتثبيت التطبيقات من مشغل الميزو، ثم اضغط «ثبّت يدوياً».", "The device blocked the update. Allow installing apps from the ALmEz0 player, then press «Install manually».");
        put("تعذّر تثبيت التحديث. اضغط «ثبّت يدوياً» أو جرّب مرة أخرى.", "Could not install the update. Press «Install manually» or try again.");
        put("تعذّر تثبيت التحديث. اضغط «ثبّت يدوياً» أو نزّله عبر المتصفح.", "Could not install the update. Press «Install manually» or download it in the browser.");

        // التصنيفات
        put("أكشن", "Action");
        put("مغامرة", "Adventure");
        put("كوميدي", "Comedy");
        put("دراما", "Drama");
        put("رعب", "Horror");
        put("إثارة وتشويق", "Thriller");
        put("جريمة", "Crime");
        put("غموض", "Mystery");
        put("رومانسي", "Romance");
        put("خيال علمي", "Sci-Fi");
        put("فانتازيا", "Fantasy");
        put("رسوم متحركة", "Animation");
        put("أنمي", "Anime");
        put("عائلي", "Family");
        put("وثائقي", "Documentary");
        put("تاريخي", "History");
        put("حرب", "War");
        put("غرب أمريكي", "Western");
        put("موسيقى", "Music");
        put("موسيقي", "Musical");
        put("رياضة", "Sport");
        put("سيرة ذاتية", "Biography");
        put("واقعي", "Reality");
        put("أخبار", "News");
        put("برنامج حواري", "Talk show");
        put("قصير", "Short");
    }
}
