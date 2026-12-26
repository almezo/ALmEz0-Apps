package com.almezo.servers.nat;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.almezo.servers.R;

import java.lang.ref.WeakReference;
import java.util.ArrayDeque;

/**
 * مربع إشعار داخل المشغل لمدة 5 ثوانٍ عند وصول إشعار جديد من المدير (مثل مربع الموقع وبرنامج الكمبيوتر)،
 * فوق أي شاشة من شاشات المشغل الأصلي بما فيها التشغيل. الضغط عليه يفتح صندوق الإشعارات، ويُحدَّث رقم
 * الجرس في الشاشة الرئيسية فوراً.
 */
public final class InAppBanner {

    private static final long SHOW_MS = 5000;
    private static WeakReference<Activity> current = new WeakReference<>(null);
    private static final Handler UI = new Handler(Looper.getMainLooper());

    private InAppBanner() { }

    /** صورة الإشعار التالي (إن وُجدت): رابط أو بيانات data:image من نافذة إرسال الإشعارات. */
    private static volatile String nextImage = "";
    public static void setNextImage(String img) { nextImage = img == null ? "" : img; }

    /** فيلم/مسلسل الإشعار التالي: الضغط على المربع يفتح صفحته بدل صندوق الإشعارات. */
    private static volatile ContentLink nextLink = null;
    public static void setNextLink(ContentLink l) { nextLink = l; }

    /** معرّف إشعار المدير للمربع القادم: يُحسب «ظهر» في لوحة المدير فقط بعد ما يظهر المربع فعلاً. */
    private static volatile String nextId = null;
    public static void setNextId(String id) { nextId = id; }

    /** إشعار ينتظر دوره: مربع آخر ظاهر، أو جولة المشغل مفتوحة، أو لا شاشة من شاشات المشغل الآن. */
    private static final class Waiting {
        final String title, message, image, id;
        final ContentLink link;
        final long at = SystemClock.uptimeMillis();

        Waiting(String title, String message, String image, ContentLink link, String id) {
            this.title = title;
            this.message = message;
            this.image = image;
            this.link = link;
            this.id = id;
        }
    }

    /** ينتظر الإشعار دقيقتين على الأكثر، وثلاثة إشعارات على الأكثر (الأقدم يُترك: كلها في صندوق الإشعارات). */
    private static final long KEEP_MS = 120_000L;
    private static final int MAX_WAITING = 3;
    private static final ArrayDeque<Waiting> QUEUE = new ArrayDeque<>(); // من الخيط الرئيسي فقط
    private static boolean polling = false;
    /** نهاية عرض المربع الحالي. إشعاران في لحظة واحدة كانا يظهران فوق بعضهما فلا يُقرأ الأول. */
    private static long busyUntil = 0;

    /** تُنادى من onResume لشاشات المشغل. */
    public static void attach(Activity a) {
        // شاشات عابرة (الافتتاحيات وشاشة الدخول) تُغلق نفسها بعد لحظات: لا يُعرض عليها المربع،
        // فيبقى منتظراً ويظهر على أول شاشة حقيقية من شاشات المشغل
        String n = a.getClass().getSimpleName();
        if (n.contains("Intro") || n.equals("AuthActivity")) { current = new WeakReference<>(null); return; }
        current = new WeakReference<>(a);
        // ما وصل أثناء تبديل الشاشات أو والمشغل في الخلفية: يظهر بعد اكتمال رسم الشاشة الجديدة
        if (!QUEUE.isEmpty()) poll(600);
    }

    private static boolean alive(Activity a) { return a != null && !a.isFinishing() && !a.isDestroyed(); }

    private static void poll(long delay) {
        if (polling) return;
        polling = true;
        UI.postDelayed(NEXT, delay);
    }

    private static final Runnable NEXT = new Runnable() {
        @Override
        public void run() {
            long now = SystemClock.uptimeMillis();
            while (!QUEUE.isEmpty() && now - QUEUE.peek().at > KEEP_MS) QUEUE.poll();
            Activity a = current.get();
            // لا شاشة الآن: attach يكمل عند ظهور الشاشة التالية، بلا دوران في الخلفية
            if (QUEUE.isEmpty() || !alive(a)) { polling = false; return; }
            // جولة المشغل: المربع ما يغطيش فقاعتها ولا ياخذ تركيز الريموت
            if (now >= busyUntil && !PlayerTour.isShowing(a)) present(a, QUEUE.poll());
            UI.postDelayed(this, 700);
        }
    };

    private static void present(Activity a, Waiting w) {
        try {
            display(a, w.title, w.message, w.image, w.link);
            busyUntil = SystemClock.uptimeMillis() + SHOW_MS + 500;
            if (w.id != null) NotifTracker.seen(a, w.id); // ظهر فعلاً أمام العميل
            playSound(a);
            if (a instanceof DashboardActivity) ((DashboardActivity) a).refreshNotifBadge();
        } catch (Throwable t) { android.util.Log.w("InAppBanner", "display failed", t); }
    }

    /** هل إحدى شاشات المشغل الأصلي ظاهرة الآن (لا صفحة الويب)؟ */
    public static boolean hasNativeScreen() {
        Activity a = current.get();
        return a != null && !a.isFinishing();
    }

    /** تُنادى من onPause. */
    public static void detach(Activity a) { if (current.get() == a) current = new WeakReference<>(null); }

    /** يعرض المربع إن كانت إحدى شاشات المشغل ظاهرة الآن، وإلا فعند ظهور التالية؛ يُنادى من أي خيط. */
    public static void show(final String title, final String message) {
        final String image = nextImage;
        nextImage = "";
        final ContentLink link = nextLink;
        nextLink = null;
        final String notifId = nextId;
        nextId = null;
        if (title == null || title.trim().isEmpty()) return;
        final Waiting w = new Waiting(title, message, image, link, notifId);
        // مهلة قصيرة: الإشعار قد يصل وشاشة عابرة (الافتتاحية/الدخول) على وشك الإغلاق، فيُعرض على الشاشة الباقية
        UI.postDelayed(() -> {
            while (QUEUE.size() >= MAX_WAITING) QUEUE.poll();
            QUEUE.add(w);
            poll(0);
        }, 1200);
    }

    /** صوت سيرفرات الميزو مع المربع، إلا أثناء مشاهدة فيديو (لا نقاطع صوت المشاهدة). */
    private static void playSound(Activity a) {
        if (a instanceof com.almezo.servers.PlayerActivity) return;
        if (!NotifPrefs.sound(a)) return;
        try {
            android.media.AudioManager am = (android.media.AudioManager) a.getSystemService(android.content.Context.AUDIO_SERVICE);
            if (am != null && am.getRingerMode() != android.media.AudioManager.RINGER_MODE_NORMAL) return;
            android.media.MediaPlayer mp = android.media.MediaPlayer.create(a.getApplicationContext(), R.raw.almezo_notify);
            if (mp == null) return;
            mp.setOnCompletionListener(android.media.MediaPlayer::release);
            mp.start();
        } catch (Throwable ignored) { }
    }

    private static void display(final Activity a, String title, String message, String image, final ContentLink link) {
        final ViewGroup root = a.findViewById(android.R.id.content);
        if (root == null) return;
        float dp = a.getResources().getDisplayMetrics().density;

        LinearLayout card = new LinearLayout(a);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setLayoutDirection(Lang.isEnglish(a) ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        int p = Math.round(14 * dp);
        card.setPadding(p, Math.round(12 * dp), p, Math.round(12 * dp));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(16 * dp);
        bg.setColor(0xFF141A26);
        bg.setStroke(Math.round(1.5f * dp), 0x66F59E0B);
        card.setBackground(bg);
        card.setElevation(20 * dp);
        card.setClickable(true);

        ImageView icon = new ImageView(a);
        icon.setImageResource(R.drawable.fa_bell);
        icon.setColorFilter(0xFFFBBF24);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(Math.round(24 * dp), Math.round(24 * dp));
        ilp.setMarginEnd(Math.round(12 * dp));
        card.addView(icon, ilp);

        LinearLayout texts = new LinearLayout(a);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView t = new TextView(a);
        t.setText(title);
        t.setTextColor(0xFFFFFFFF);
        t.setTextSize(16);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        // العنوان والنص كاملين (كانا سطراً وسطرين فقط فيضيع آخر الإشعار). حد احتياطي للنصوص اليدوية الطويلة جداً.
        t.setMaxLines(3);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(t);
        if (message != null && !message.trim().isEmpty()) {
            TextView m = new TextView(a);
            m.setText(message);
            m.setTextColor(0xFFCBD5E1);
            m.setTextSize(13.5f);
            m.setMaxLines(9);
            m.setEllipsize(android.text.TextUtils.TruncateAt.END);
            m.setLineSpacing(2 * dp, 1f);
            texts.addView(m);
        }
        if (image != null && !image.trim().isEmpty()) {
            // الصورة كاملة بلا قص (كانت تُقص لتملأ 120dp): بعرض المربع وبنسبتها الأصلية، بحد أقصى
            // 40% من ارتفاع الشاشة حتى يبقى النص ظاهراً على الهاتف بالعرض وأثناء الفيديو
            ImageView pic = new ImageView(a);
            pic.setScaleType(ImageView.ScaleType.FIT_CENTER);
            pic.setAdjustViewBounds(true);
            int screenH = root.getHeight() > 0 ? root.getHeight() : a.getResources().getDisplayMetrics().heightPixels;
            pic.setMaxHeight(Math.max(Math.round(90 * dp), Math.min(Math.round(220 * dp), Math.round(screenH * 0.4f))));
            pic.setClipToOutline(true);
            GradientDrawable rb = new GradientDrawable();
            rb.setCornerRadius(10 * dp);
            pic.setBackground(rb);
            LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            plp.topMargin = Math.round(8 * dp);
            texts.addView(pic, plp);
            try { com.bumptech.glide.Glide.with(a).load(image.trim()).into(pic); } catch (Throwable ignored) { }
        }
        card.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Math.round(560 * dp), ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        lp.topMargin = Math.round(18 * dp);
        int maxW = root.getWidth() > 0 ? root.getWidth() - Math.round(32 * dp) : lp.width;
        if (lp.width > maxW) lp.width = maxW;

        final Runnable remove = () -> card.animate().alpha(0f).translationY(-40 * dp).setDuration(300)
                .withEndAction(() -> { if (card.getParent() != null) root.removeView(card); }).start();
        card.setOnClickListener(v -> {
            UI.removeCallbacksAndMessages(card);
            remove.run();
            final Runnable box = () -> {
                if (a instanceof DashboardActivity) {
                    NotificationsDialog.show(a, ((DashboardActivity) a)::refreshNotifBadge);
                } else {
                    NotificationsDialog.show(a, null);
                }
            };
            // فيلم/مسلسل: صفحته مباشرة؛ غير موجود في سيرفر العميل = صندوق الإشعارات كالعادة
            if (link != null) ContentLink.open(a, link, box);
            else box.run();
        });

        card.setAlpha(0f);
        card.setTranslationY(-40 * dp);
        root.addView(card, lp);
        card.animate().alpha(1f).translationY(0f).setDuration(300).start();
        UI.postAtTime(remove, card, android.os.SystemClock.uptimeMillis() + SHOW_MS);
    }
}
