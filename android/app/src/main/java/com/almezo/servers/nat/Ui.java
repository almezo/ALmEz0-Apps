package com.almezo.servers.nat;

import android.app.Dialog;
import android.content.Context;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;

import com.almezo.servers.R;
import com.bumptech.glide.Glide;
import com.bumptech.glide.GlideBuilder;
import com.bumptech.glide.Priority;
import com.bumptech.glide.load.DecodeFormat;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.bumptech.glide.load.engine.cache.InternalCacheDiskCacheFactory;
import com.bumptech.glide.load.engine.executor.GlideExecutor;
import com.bumptech.glide.load.model.GlideUrl;
import com.bumptech.glide.load.model.LazyHeaders;
import com.bumptech.glide.request.RequestOptions;

import java.util.Calendar;
import java.util.Locale;

/** أدوات واجهة مشتركة: نصوص الوقت بنفس صياغة الويب، وتحميل الصور. */
public final class Ui {

    private Ui() { }

    /** خط البرنامج للنصوص المبنية من الكود: أندرويد 7 ما يقراش @font من الستايل إلا من ملفات الشاشات. */
    public static void font(android.widget.TextView v, int font) {
        try { v.setTypeface(androidx.core.content.res.ResourcesCompat.getFont(v.getContext(), font)); } catch (Throwable ignored) { }
    }

    /** نفس ساعة الترويسة في player.html: "08:47 مساءً" */
    public static String clockText() {
        return clockText(null);
    }

    /** صيغة الوقت تتبع لغة المشغل: مساءً/صباحاً بالعربية وPM/AM بالإنجليزية. */
    public static String clockText(android.content.Context ctx) {
        Calendar c = Calendar.getInstance();
        int h = c.get(Calendar.HOUR_OF_DAY);
        boolean en = ctx != null && Lang.isEnglish(ctx);
        String period = h >= 12 ? (en ? "PM" : "مساءً") : (en ? "AM" : "صباحاً");
        h = h % 12;
        if (h == 0) h = 12;
        return String.format(Locale.US, "%02d:%02d %s", h, c.get(Calendar.MINUTE), period);
    }

    /** وقت قصير بصيغة 12 ساعة: «9:30 م» وبالإنجليزية "9:30 PM" (دليل القنوات)، بتوقيت الجهاز. */
    public static String clock12(long ms) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(ms);
        return clock12(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
    }

    static String clock12(int h, int min) {
        boolean en = Lang.englishNow();
        int h12 = h % 12 == 0 ? 12 : h % 12;
        return String.format(Locale.US, "%d:%02d", h12, min) + (h < 12 ? (en ? " AM" : " ص") : (en ? " PM" : " م"));
    }

    /** "18/09/2026" */
    public static String dateText() {
        Calendar c = Calendar.getInstance();
        return String.format(Locale.US, "%02d/%02d/%d",
                c.get(Calendar.DAY_OF_MONTH), c.get(Calendar.MONTH) + 1, c.get(Calendar.YEAR));
    }

    /**
     * العدد مع معدوده كما في الفصحى (نفس mzArCount في splayer.js): 1 ← one، 2 ← two، 3–10 ← few (جمع)،
     * 11–99 ← many (مفرد منصوب)، 100 و101 و200 ← مفرد. مثال: arCount(n, "يوم", "يومان", "أيام", "يوماً").
     */
    public static String arCount(long n, String one, String two, String few, String many) {
        if (n == 1) return one;
        if (n == 2) return two;
        long r = Math.abs(n) % 100;
        if (n == 0 || (r >= 3 && r <= 10)) return n + " " + few;
        // بعد المئة والمئتين: مفرد مجرور («100 يوم») أي صيغة many بلا تنوينها
        return n + " " + (r >= 11 ? many : many.replace("ًا", "").replace("اً", ""));
    }

    /** دقائق بالعربي العادي: «دقيقة»، «دقيقتين»، «5 دقائق»، «20 دقيقة» (نفس mzArMinutes في splayer.js). */
    public static String arMinutes(long sec) {
        long m = Math.max(1, Math.round(sec / 60.0));
        if (Lang.englishNow()) {
            if (m >= 60) { long h = m / 60, mm = m % 60; return h + " h" + (mm < 5 ? "" : " " + mm + " min"); }
            return m + " min";
        }
        if (m >= 60) {
            long h = m / 60, mm = m % 60;
            String hs = arCount(h, "ساعة", "ساعتين", "ساعات", "ساعة");
            return mm < 5 ? hs : hs + " و" + arCount(mm, "دقيقة", "دقيقتين", "دقائق", "دقيقة");
        }
        return arCount(m, "دقيقة", "دقيقتين", "دقائق", "دقيقة");
    }

    /** مدة قصيرة بالعربي: «40 ثانية»، «دقيقة و20 ثانية»، «3 دقائق» (نفس mzArDuration في splayer.js). */
    /**
     * بالإنجليزية: نص المدة العربي المختصر («1 س 40 د»، «45 دقيقة»، «حلقة كاملة») بصيغة
     * المشغل في الكمبيوتر («1 h 40 min»). بالعربية يرجع كما هو.
     */
    public static String enDuration(String s) {
        if (s == null || s.isEmpty() || !Lang.englishNow()) return s;
        return s.replace("حلقة كاملة", "Full episode").replace("دقيقتان", "2 min").replace(" دقائق", " min")
                .replace("دقيقة واحدة", "1 min").replace("ساعة واحدة", "1 h").replace("ساعتان", "2 h").replace(" ساعات", " h")
                .replace(" دقيقة", " min").replace(" ساعة", " h")
                .replace(" س", " h").replace(" د", " min");
    }

    /** مدة عمل بالدقائق وحدها: «45 دقيقة»، «5 دقائق»، «دقيقتان». */
    static String arMin(int m) { return arCount(m, "دقيقة واحدة", "دقيقتان", "دقائق", "دقيقة"); }

    static String arHours(int h) { return arCount(h, "ساعة واحدة", "ساعتان", "ساعات", "ساعة"); }

    /** بالإنجليزية: النوع كما يرسله السيرفر (Drama، Action...) بدل الترجمة العربية. */
    public static String enGenre(String raw, String fallback) {
        if (raw == null || raw.trim().isEmpty() || "null".equalsIgnoreCase(raw.trim())) return fallback;
        StringBuilder sb = new StringBuilder();
        for (String p : raw.split("[,|/]")) {
            String t = p.trim();
            if (t.isEmpty()) continue;
            if (sb.length() > 0) sb.append(", ");
            sb.append(t);
        }
        return sb.length() > 0 ? sb.toString() : fallback;
    }

    public static String arDuration(long sec) {
        sec = Math.max(1, sec);
        if (Lang.englishNow()) {
            if (sec < 60) return (sec < 10 ? sec : (sec + 4) / 5 * 5) + " s";
            long em = sec / 60, es = (sec % 60 + 5) / 10 * 10;
            if (es >= 60) { em++; es = 0; }
            return em + " min" + (es == 0 ? "" : " " + es + " s");
        }
        if (sec < 60) return arCount(sec < 10 ? sec : (sec + 4) / 5 * 5, "ثانية", "ثانيتين", "ثوانٍ", "ثانية");
        long m = sec / 60, s = (sec % 60 + 5) / 10 * 10;
        if (s >= 60) { m++; s = 0; }
        String ms = arCount(m, "دقيقة", "دقيقتين", "دقائق", "دقيقة");
        return s == 0 ? ms : ms + " و" + arCount(s, "ثانية", "ثانيتين", "ثوانٍ", "ثانية");
    }

    /** نفس formatRelativeTimeArabic في splayer.js حرفياً. */
    public static String relativeArabic(long ts) {
        if (ts <= 0) return "لم يتم بعد"; // كانت «الآن» لباقة لم تُحمَّل قط
        long diff = System.currentTimeMillis() - ts;
        if (diff < 5000) return "الآن";
        long seconds = diff / 1000;
        if (seconds < 60) return "منذ ثوانٍ";
        long minutes = diff / 60000;
        if (minutes < 60) return "قبل " + arCount(minutes, "دقيقة", "دقيقتين", "دقائق", "دقيقة");
        long hours = minutes / 60;
        if (hours < 24) return "قبل " + arCount(hours, "ساعة", "ساعتين", "ساعات", "ساعة");
        return "قبل " + arCount(hours / 24, "يوم", "يومين", "أيام", "يوماً");
    }

    private static volatile boolean imageLoaderReady = false;

    static boolean limitedMemory(Context ctx) {
        android.app.ActivityManager am = (android.app.ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
        return am != null && (am.isLowRamDevice() || am.getMemoryClass() <= 128);
    }

    /**
     * إعداد محمّل الصور مرة واحدة قبل أول استخدام. الإعداد الافتراضي لـ Glide يحمّل 4 صور فقط في
     * نفس الوقت، وشعارات القنوات تأتي من عشرات السيرفرات المختلفة،
     * بعضها بطيء أو متوقف، فكانت تحجز الخيوط الأربعة وتتأخر بقية الشعارات الحقيقية طويلاً
     * وتبقى البطاقات على الشعار الافتراضي. هنا نسمح بتحميل متوازٍ أوسع وكاش قرص أكبر.
     */
    public static void initImageLoader(Context ctx) {
        if (imageLoaderReady) return;
        synchronized (Ui.class) {
            if (imageLoaderReady) return;
            imageLoaderReady = true;
            try {
                Context app = ctx.getApplicationContext();
                // 4 اتصالات فقط: لوحات Xtream تعتبر أكثر من ذلك من نفس الـIP هجوماً
                // وتحظره، وشعارات القنوات تأتي غالباً من سيرفر العميل نفسه.
                int threads = limitedMemory(app) ? 3 : 4;
                GlideBuilder builder = new GlideBuilder()
                        .setSourceExecutor(GlideExecutor.newSourceBuilder().setThreadCount(threads).build())
                        .setDiskCache(new InternalCacheDiskCacheFactory(app, 400L * 1024 * 1024));
                Glide.init(app, builder);
            } catch (Throwable ignored) { }
        }
    }

    /** مهلة أطول من الافتراضي (2.5 ثانية) لأن سيرفرات الشعارات البطيئة كانت تفشل وتبقى على الشعار الافتراضي. */
    /** مهلة صور الأفلام والمسلسلات 10 ثوانٍ لضمان جودة الملصقات العالية. */
    private static final int IMAGE_TIMEOUT_MS = 10000;
    /**
     * مهلة شعارات القنوات 10 ثوانٍ مثل الملصقات. كانت 3.5 ثانية فقط، وسيرفرات Xtream تقدّم
     * الشعارات ببطء، فكانت كل القنوات تقريباً تنتهي مهلتها وتظهر بالشعار الافتراضي.
     */
    private static final int CHANNEL_LOGO_TIMEOUT_MS = 10000;

    /**
     * صندوق نص لا يفتح لوحة المفاتيح بمجرد مرور تركيز الريموت عليه، بل عند ضغط المستخدم عليه
     * فقط (لمساً أو بزر OK). كانت اللوحة تقفز تلقائياً وتغطي الشاشة أثناء التنقل بالريموت.
     * لا يمنع فتحها يدوياً من الكود (زر البحث مثلاً يفتحها عمداً).
     */
    public static void keyboardOnPressOnly(final android.widget.EditText field) {
        if (field == null) return;
        try {
            field.setShowSoftInputOnFocus(false);
        } catch (Throwable ignored) { }
        field.setOnClickListener(v -> showKeyboard(field));
        // أول لمسة على صندوق مش مركّز عليه تعطيه التركيز بس وأندرويد ما يعتبرهاش «ضغطة»، فكان
        // الزبون يلمس الصندوق وما يطلعش كيبورد لين يلمسه مرة ثانية. اللمسة نفسها تفتحه الحين.
        field.setOnTouchListener((v, ev) -> {
            if (ev.getActionMasked() == android.view.MotionEvent.ACTION_UP
                    && ev.getX() >= 0 && ev.getY() >= 0 && ev.getX() <= v.getWidth() && ev.getY() <= v.getHeight()) {
                v.post(() -> { if (field.isEnabled() && field.hasFocus()) showKeyboard(field); });
            }
            return false;                         // اللمسة تكمل عادي (المؤشر، التحديد، الضغطة)
        });
    }

    /**
     * فتح لوحة المفاتيح على صندوق نص بطلب صريح من المستخدم.
     * طلب «صريح» (0) مش SHOW_IMPLICIT: الطلب الضمني ترفضه كيبوردات كثيرة لما الشاشة بالعرض
     * (وضع الكيبورد الكامل)، فالزبون يضغط على الصندوق وما يطلعش كيبورد أصلاً.
     * لو النافذة لسّا ما ربطتش الصندوق بالكيبورد (أول فتح لنافذة)، نعاودوا بعد لحظة.
     */
    public static void showKeyboard(final android.widget.EditText field) {
        if (field == null) return;
        field.requestFocus();
        try {
            final android.view.inputmethod.InputMethodManager imm = (android.view.inputmethod.InputMethodManager)
                    field.getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null && !imm.showSoftInput(field, 0)) {
                field.postDelayed(() -> {
                    try { if (field.hasFocus()) imm.showSoftInput(field, 0); } catch (Throwable ignored) { }
                }, 150);
            }
        } catch (Throwable ignored) { }
    }

    private static String cleanUrl(String url) {
        if (url == null) return null;
        String u = url.trim();
        if (u.length() < 5 || "null".equals(u)) return null;
        return u.replace(" ", "%20");
    }

    /**
     * رابط صورة بهوية متصفح. Glide يرسل افتراضياً هوية النظام (Dalvik/…) وكثير من سيرفرات
     * الشعارات والملصقات ترفضها بـ 403، بينما تقبل نفس الهوية التي نستعملها في طلبات player_api.
     * مفتاح الكاش في GlideUrl هو نص الرابط وحده، فالصور المخزّنة مسبقاً تبقى صالحة.
     */
    private static GlideUrl imageUrl(String url) {
        return new GlideUrl(url, new LazyHeaders.Builder()
                .addHeader("User-Agent", Xtream.USER_AGENT)
                .build());
    }

    /**
     * تحميل بوسترات الأفلام والمسلسلات: جودة كاملة مع مهلة 10 ثوانٍ وإعادة محاولة للأعمال الفنية.
     */
    public static void loadImage(ImageView view, String url, int placeholderRes) {
        Context ctx = view.getContext();
        String u = cleanUrl(url);
        if (u == null) {
            Glide.with(ctx).clear(view);
            view.setImageResource(placeholderRes);
            return;
        }
        RequestOptions opts = new RequestOptions()
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .format(DecodeFormat.PREFER_ARGB_8888)
                .timeout(IMAGE_TIMEOUT_MS)
                .priority(Priority.HIGH)
                .placeholder(placeholderRes)
                .error(placeholderRes)
                .dontAnimate();
        Glide.with(ctx).load(imageUrl(u)).apply(opts)
                .error(Glide.with(ctx).load(imageUrl(u)).apply(opts))
                .into(view);
    }

    /**
     * تحميل شعارات قنوات البث المباشر: مهلة 10 ثوانٍ وإعادة محاولة واحدة مثل الملصقات، مع فك ترميز
     * RGB_565 خفيف وموفّر للذاكرة لأن الشعارات صغيرة ولا تحتاج جودة الملصقات الكاملة.
     */
    public static void loadChannelLogo(ImageView view, String url, int placeholderRes) {
        Context ctx = view.getContext();
        String u = cleanUrl(url);
        if (u == null) {
            Glide.with(ctx).clear(view);
            view.setImageResource(placeholderRes);
            return;
        }
        RequestOptions opts = new RequestOptions()
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .format(DecodeFormat.PREFER_RGB_565)
                .timeout(CHANNEL_LOGO_TIMEOUT_MS)
                .priority(Priority.HIGH)
                .placeholder(placeholderRes)
                .error(placeholderRes)
                .dontAnimate();
        Glide.with(ctx).load(imageUrl(u)).apply(opts)
                .error(Glide.with(ctx).load(imageUrl(u)).apply(opts))
                .into(view);
    }

    /** Low-priority, activity-scoped disk request. The owning list cancels it when hidden. */
    static com.bumptech.glide.request.target.Target<java.io.File> prefetch(
            android.app.Activity owner, String url, boolean live) {
        String u = cleanUrl(url);
        if (u == null || owner.isDestroyed() || owner.isFinishing()) return null;
        return Glide.with(owner).downloadOnly().load(imageUrl(u))
                .apply(new RequestOptions().timeout(live ? CHANNEL_LOGO_TIMEOUT_MS : IMAGE_TIMEOUT_MS)
                        .priority(Priority.LOW))
                .preload();
    }

    /** "★ 7.5" أو "★ 8" من تقييم العمل. */
    public static String ratingText(float rating) {
        String r = (rating == (int) rating)
                ? String.valueOf((int) rating)
                : String.format(Locale.US, "%.1f", rating);
        return "★ " + r;
    }

    /**
     * في نمط الهاتف تُعرض النوافذ المنبثقة (تسجيل الخروج، نمط الجهاز، السيرفرات) بعرض أكبر من
     * عرضها على التلفاز، حتى لا تبدو صغيرة وسط شاشة الهاتف. لا تتجاوز عرض الشاشة أبداً.
     */
    /**
     * عرض الشاشة الفعلي بالبكسل. على أندرويد 7 (صندوق TX9 Pro ومحاكي التلفزيون) DisplayMetrics.widthPixels
     * في سياق الكثافة المعدّلة (AppScale) يرجع أكبر من الشاشة (2488 بدل 1920)، فالنوافذ والبطاقات المحسوبة
     * منه تطلع برا الشاشة. screenWidthDp مضبوط في AppScale من المقاس الحقيقي، فنعتمدوا عليه.
     */
    public static int screenW(Context ctx) {
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        int dp = ctx.getResources().getConfiguration().screenWidthDp;
        if (dp <= 0) return dm.widthPixels;
        return Math.min(dm.widthPixels, Math.round(dp * dm.density));
    }

    /** طول الشاشة الفعلي بالبكسل (نفس مشكلة widthPixels على أندرويد 7). */
    public static int screenH(Context ctx) {
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        int dp = ctx.getResources().getConfiguration().screenHeightDp;
        if (dp <= 0) return dm.heightPixels;
        return Math.min(dm.heightPixels, Math.round(dp * dm.density));
    }

    public static void widenDialogCard(Dialog d, int cardId, int touchWidthDp) {
        View card = d.findViewById(cardId);
        if (card == null || !AppScale.isTouchMode(card.getContext())) return;
        DisplayMetrics dm = card.getResources().getDisplayMetrics();
        int max = screenW(card.getContext()) - Math.round(64 * dm.density);
        ViewGroup.LayoutParams lp = card.getLayoutParams();
        lp.width = Math.min(max, Math.round(touchWidthDp * dm.density));
        card.setLayoutParams(lp);
    }

    /** رسالة منبثقة بتصميم المشغل: كبسولة داكنة زجاجية بإطار ذهبي خفيف أسفل الشاشة. */
    public static void toast(Context ctx, String msg) {
        toast(ctx, msg, false);
    }

    /**
     * @param green كبسولة خضراء (للتنبيهات الإيجابية مثل "اضغط مرة أخرى للخروج")
     */
    /** آخر نافذة منبثقة ظاهرة (NatDialog): الرسالة تُعرض فوقها لا خلفها. */
    private static java.lang.ref.WeakReference<android.app.Dialog> topDialog;

    static void setTopDialog(android.app.Dialog d, boolean showing) {
        if (showing) topDialog = new java.lang.ref.WeakReference<>(d);
        else if (topDialog != null && topDialog.get() == d) topDialog = null;
    }

    /**
     * النافذة المنبثقة ظاهرة فعلاً. isShowing وحدها تكذب: لو النظام سكّر الشاشة اللي فتحتها (ذاكرة قليلة في
     * البوكسات، تبديل حساب، نافذة من الجهاز قطعت) بدون dismiss، تبقى true للأبد ما دام البرنامج شغال، وكان
     * صندوق التحديث ما يرجعش يطلع والرسائل («تم تحديث باقة...») تترسم في نافذة ميتة فما تبانش.
     */
    static boolean dialogLive(android.app.Dialog d) {
        if (d == null || !d.isShowing()) return false;
        android.app.Activity owner = activityOf(d.getContext());
        return owner == null || (!owner.isFinishing() && !owner.isDestroyed());
    }

    /** النافذة اللي فوق: النافذة المنبثقة الظاهرة لو فيه (لوحة الطقس، الثيمات...) وإلا نافذة الشاشة */
    static android.view.Window topWindow(android.app.Activity a) {
        android.app.Dialog dlg = topDialog != null ? topDialog.get() : null;
        if (dialogLive(dlg) && dlg.getWindow() != null) return dlg.getWindow();
        return a.getWindow();
    }

    private static android.app.Activity activityOf(Context ctx) {
        while (ctx instanceof android.content.ContextWrapper) {
            if (ctx instanceof android.app.Activity) return (android.app.Activity) ctx;
            ctx = ((android.content.ContextWrapper) ctx).getBaseContext();
        }
        return null;
    }

    /**
     * الرسالة تُرسم داخل نافذة التطبيق نفسها لا كـ Toast مخصص: أندرويد 11+ يقيّد Toast
     * بواجهة مخصصة (setView) فيقتلها أحياناً قبل الظهور ("Toast already killed" في سجل
     * النظام)، وحينها لا تظهر أي رسالة. رسم الكبسولة في النافذة لا يخضع لأي قيد.
     * رسالة النظام الافتراضية تبقى فقط حين لا توجد أي نافذة للتطبيق.
     */
    public static void toast(Context ctx, String rawMsg, boolean green) {
        if (ctx == null || rawMsg == null) return;
        final String msg = Lang.t(ctx, rawMsg); // الرسائل لا تمر بشجرة الشاشة: تُترجم هنا
        final Context app = ctx.getApplicationContext();
        final android.app.Activity activity = activityOf(ctx);
        // النافذة تُختار في الدورة التالية لا الآن: كثيراً ما تُغلق النافذة المنبثقة مباشرة بعد
        // الرسالة ("تم تفعيل الحساب" ثم dismiss)، فلو رُسمت فيها لاختفت معها فوراً.
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            android.app.Dialog dlg = topDialog != null ? topDialog.get() : null;
            android.view.Window win = null;
            if (dialogLive(dlg)) win = dlg.getWindow();
            else if (dlg != null) topDialog = null;  // نافذة شاشة تسكرت: ما نرسموش فيها
            if (win == null && activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
                win = activity.getWindow();
            }
            if (win == null) {
                android.widget.Toast.makeText(app, msg, android.widget.Toast.LENGTH_SHORT).show();
                return;
            }
            showInWindow(win, msg, green);
        });
    }

    private static void showInWindow(android.view.Window win, String msg, boolean green) {
        try {
            if (!(win.getDecorView() instanceof android.view.ViewGroup)) return;
            android.view.ViewGroup decor = (android.view.ViewGroup) win.getDecorView();
            Context ctx = decor.getContext();
            View old = decor.findViewWithTag(TOAST_TAG);
            if (old != null) decor.removeView(old);

            float d = ctx.getResources().getDisplayMetrics().density;
            android.widget.TextView tv = new android.widget.TextView(ctx);
            tv.setTag(TOAST_TAG);
            tv.setText(msg);
            tv.setTextColor(0xFFFFFFFF);
            tv.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 16);
            tv.setGravity(android.view.Gravity.CENTER);
            tv.setMaxWidth(Math.round(screenW(ctx) * 0.8f));
            try {
                tv.setTypeface(androidx.core.content.res.ResourcesCompat.getFont(ctx, R.font.tajawal_extrabold));
            } catch (Throwable ignored) { }
            int padH = Math.round(24 * d), padV = Math.round(13 * d);
            tv.setPadding(padH, padV, padH, padV);
            android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
            bg.setCornerRadius(40 * d);
            if (green) {
                bg.setColors(new int[]{0xF222C55E, 0xF215803D});
                bg.setOrientation(android.graphics.drawable.GradientDrawable.Orientation.LEFT_RIGHT);
                bg.setStroke(Math.round(1.5f * d), 0x80BBF7D0);
            } else {
                bg.setColor(0xF2111827);
                bg.setStroke(Math.round(1.5f * d), 0x80F59E0B);
            }
            tv.setBackground(bg);
            tv.setElevation(24 * d);
            tv.setClickable(false);
            tv.setFocusable(false);

            android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(
                    android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                    android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL);
            int keyboard = KeyboardLift.cover(decor);
            lp.bottomMargin = keyboard > 0 ? keyboard + Math.round(12 * d) : Math.round(48 * d);
            decor.addView(tv, lp);

            tv.setAlpha(0f);
            tv.setTranslationY(16 * d);
            tv.animate().alpha(1f).translationY(0).setDuration(180).start();
            tv.postDelayed(() -> tv.animate().alpha(0f).setDuration(220)
                    .withEndAction(() -> { if (tv.getParent() == decor) decor.removeView(tv); }).start(), 2400);
        } catch (Throwable e) {
            android.widget.Toast.makeText(win.getContext().getApplicationContext(), msg, android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    private static final String TOAST_TAG = "mizo_toast";

    public static int logoPlaceholder() {
        return R.drawable.almezo_logo;
    }

    /** نافذة تأكيد بتصميم المشغل: عنوان ورسالة وزر تنفيذ أحمر وزر تراجع. */
    public static void confirm(android.app.Activity a, String title, String message, String yesText, Runnable onYes) {
        NatDialog dialog = new NatDialog(a);
        dialog.setContentView(R.layout.nat_dialog_confirm);
        if (dialog.getWindow() != null) {
            dialog.getWindow().setLayout(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        widenDialogCard(dialog, R.id.confirm_card, 600);
        ((android.widget.TextView) dialog.findViewById(R.id.confirm_title)).setText(title);
        ((android.widget.TextView) dialog.findViewById(R.id.confirm_message)).setText(message);
        ((android.widget.TextView) dialog.findViewById(R.id.confirm_btn_yes_text)).setText(yesText);
        View yes = dialog.findViewById(R.id.confirm_btn_yes);
        View no = dialog.findViewById(R.id.confirm_btn_no);
        BaseActivity.applyFocusScale(yes, 1.08f);
        BaseActivity.applyFocusScale(no, 1.08f);
        yes.setOnClickListener(v -> {
            dialog.dismiss();
            onYes.run();
        });
        no.setOnClickListener(v -> dialog.dismiss());
        dialog.show();
        no.requestFocus();
    }
}
