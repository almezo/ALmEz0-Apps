package com.almezo.servers.nat;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.almezo.servers.R;

import java.lang.ref.WeakReference;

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

    /** إشعار وصل أثناء تبديل الشاشات (أو والمشغل في الخلفية): يُعرض فور ظهور الشاشة التالية، خلال دقيقتين. */
    private static String pendingTitle, pendingMessage, pendingImage, pendingId;
    private static ContentLink pendingLink;
    private static long pendingAt;

    /** تُنادى من onResume لشاشات المشغل. */
    public static void attach(Activity a) {
        // شاشات عابرة (الافتتاحيات وشاشة الدخول) تُغلق نفسها بعد لحظات: لا يُعرض عليها المربع،
        // فيبقى منتظراً ويظهر على أول شاشة حقيقية من شاشات المشغل
        String n = a.getClass().getSimpleName();
        if (n.contains("Intro") || n.equals("AuthActivity")) { current = new WeakReference<>(null); return; }
        current = new WeakReference<>(a);
        if (pendingTitle != null && android.os.SystemClock.uptimeMillis() - pendingAt < 120_000L) {
            final String t = pendingTitle, m = pendingMessage, img = pendingImage;
            pendingTitle = null;
            nextImage = img == null ? "" : img;
            nextLink = pendingLink;
            nextId = pendingId;
            // بعد اكتمال رسم الشاشة الجديدة
            UI.postDelayed(() -> show(t, m), 600);
        } else {
            pendingTitle = null;
        }
    }

    /** هل إحدى شاشات المشغل الأصلي ظاهرة الآن (لا صفحة الويب)؟ */
    public static boolean hasNativeScreen() {
        Activity a = current.get();
        return a != null && !a.isFinishing();
    }

    /** تُنادى من onPause. */
    public static void detach(Activity a) { if (current.get() == a) current = new WeakReference<>(null); }

    /** يعرض المربع إن كانت إحدى شاشات المشغل ظاهرة الآن؛ يُنادى من أي خيط. */
    public static void show(final String title, final String message) {
        final String image = nextImage;
        nextImage = "";
        final ContentLink link = nextLink;
        nextLink = null;
        final String notifId = nextId;
        nextId = null;
        // مهلة قصيرة: الإشعار قد يصل وشاشة عابرة (الافتتاحية/الدخول) على وشك الإغلاق، فيُعرض على الشاشة الباقية
        UI.postDelayed(() -> {
            if (title == null || title.trim().isEmpty()) return;
            final Activity a = current.get();
            // جولة المشغل مفتوحة: المربع يستنى لين تكمل (ما يغطيش فقاعة الجولة ولا ياخذ تركيز الريموت)
            if (a != null && !a.isFinishing() && !a.isDestroyed() && PlayerTour.isShowing(a)) {
                if (tourQueue.size() < 5) tourQueue.add(new Object[]{title, message, image, link, notifId, android.os.SystemClock.uptimeMillis()});
                waitForTour(a);
                return;
            }
            if (a == null || a.isFinishing() || a.isDestroyed()) {
                pendingTitle = title;
                pendingMessage = message;
                pendingImage = image;
                pendingLink = link;
                pendingId = notifId;
                pendingAt = android.os.SystemClock.uptimeMillis();
                return;
            }
            try {
                display(a, title, message, image, link);
                if (notifId != null) NotifTracker.seen(a, notifId); // ظهر فعلاً قدام العميل
                playSound(a);
                if (a instanceof DashboardActivity) ((DashboardActivity) a).refreshNotifBadge();
            } catch (Throwable t) { android.util.Log.w("InAppBanner", "display failed", t); }
        }, 1200);
    }

    /** إشعارات وصلت والجولة مفتوحة: تطلع كلها بالترتيب بعد ما تسكّر (كل وحدة خلال دقيقتين من وصولها). */
    private static final java.util.ArrayList<Object[]> tourQueue = new java.util.ArrayList<>();
    private static boolean tourWaiting = false;

    private static void waitForTour(final Activity a) {
        if (tourWaiting) return;
        tourWaiting = true;
        UI.postDelayed(new Runnable() {
            @Override public void run() {
                if (tourQueue.isEmpty()) { tourWaiting = false; return; }
                Activity cur = current.get();
                if (cur == null || cur.isFinishing() || cur.isDestroyed() || PlayerTour.isShowing(cur)) { UI.postDelayed(this, 1500); return; }
                Object[] n = tourQueue.remove(0);
                if (android.os.SystemClock.uptimeMillis() - (Long) n[5] < 120_000L) {
                    nextImage = n[2] == null ? "" : (String) n[2];
                    nextLink = (ContentLink) n[3];
                    nextId = (String) n[4];
                    show((String) n[0], (String) n[1]);
                    UI.postDelayed(this, SHOW_MS + 1800);   // اللي بعده يستنى لين يخلص هذا
                } else {
                    UI.post(this);
                }
            }
        }, 1500);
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
