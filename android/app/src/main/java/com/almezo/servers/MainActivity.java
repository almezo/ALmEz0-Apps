package com.almezo.servers;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.Nullable;

import com.almezo.servers.nat.AiClient;
import com.almezo.servers.nat.BaseActivity;
import com.almezo.servers.nat.ContentLink;
import com.almezo.servers.nat.IntroActivity;
import com.almezo.servers.nat.NotificationsDialog;
import com.almezo.servers.nat.Store;
import com.almezo.servers.nat.TvHome;
import com.almezo.servers.nat.UpdateDialog;
import com.bumptech.glide.Glide;
import com.bumptech.glide.load.DecodeFormat;
import com.bumptech.glide.load.engine.DiskCacheStrategy;

/**
 * شاشة البداية (طلب المالك 2026-12-26): أول ما يفتح العميل البرنامج يختار بين مشغل الميزو ومتجر الميزو.
 *
 * شاشة أصلية بلا متصفح: تظهر فوراً حتى على الأجهزة الضعيفة. ومن سجّل الدخول من قبل يفتح له المشغل دون المرور
 * بمتصفح الجهاز إطلاقاً، وكان المتصفح القديم في بعض الأجهزة يُغلق البرنامج عند الانتقال أو ينسى الدخول.
 * الاسم يبقى MainActivity: اختصارات الشاشة الرئيسية للأجهزة مربوطة به، وهو قاعدة مهمة البرنامج.
 */
public class MainActivity extends BaseActivity {

    /** زر المتجر في المشغل ومساعد الميزو (IntroActivity.showHome / showSitePage): افتح المتجر مباشرة. */
    public static final String EXTRA_OPEN_SITE = "almezo_open_site";
    public static final String EXTRA_SITE_PAGE = "almezo_site_page";

    /** العميل داخل بحساب الموقع (تكتبه صفحات الموقع مع كل حفظ لذاكرتها). */
    private static final String SIGNED_IN = "site_signed_in";
    /** ضغطة على إشعار تنتظر المشغل: تفتحه مرة واحدة، فلا يعلق العميل إن رجع من شاشة الدخول. */
    private static long pendingHandled;

    private View root, brand, player, store;
    private LinearLayout cards;
    private ImageView photo;
    private String photoName = "";
    private int shownW, shownH;

    /** شاشة البداية ليست من شاشات المشغل: لا تفتح المحتوى المنتظر بنفسها، ولا تُحسب حضوراً في المشغل. */
    @Override protected boolean opensContentLinks() { return false; }
    @Override protected boolean insidePlayer() { return false; }

    // ---------------------------------------------------------------- الدخول إلى المشغل

    static void rememberSignedIn(Context c, boolean in) {
        Store s = new Store(c);
        String v = in ? "1" : "";
        if (!v.equals(s.getString(SIGNED_IN, ""))) s.putString(SIGNED_IN, v);
    }

    /** كل ما يحتاجه المشغل موجود على الجهاز: دخول الموقع، ونقل الحسابات القديمة، وجلسة لم يرفضها السيرفر. */
    private static boolean knownCustomer(Context c) {
        Store s = new Store(c);
        return "1".equals(s.getString(SIGNED_IN, "")) && "1".equals(s.getString("migrated_from_web", "0"))
                && new AiClient(c).hasSession();
    }

    /** عميل معروف: المشغل مباشرة. غيره: تسجيل الدخول بحساب الموقع أولاً، ثم يفتح المشغل وحده. */
    static void openPlayer(Activity a) {
        if (!knownCustomer(a)) {
            SiteActivity.openForPlayer(a);
            return;
        }
        a.startActivity(new Intent(a, IntroActivity.class));
        a.overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        if (a instanceof SiteActivity) ((SiteActivity) a).playerOpened();
    }

    /** ضغط العميل إشعار فيلم أو رد أو مباراة: المشغل يفتحه، سواء كان في شاشة البداية أو في المتجر. */
    static boolean openPendingInPlayer(Activity a) {
        long at = Math.max(ContentLink.pendingAt(a), Math.max(NotificationsDialog.pendingAt(a), TvHome.pendingAt(a)));
        if (at == 0 || at == pendingHandled) return false;
        pendingHandled = at;
        if (System.currentTimeMillis() - at > 10 * 60_000L) return false;
        openPlayer(a);
        return true;
    }

    // ---------------------------------------------------------------- الشاشة

    @Override
    protected void onCreate(@Nullable Bundle saved) {
        super.onCreate(saved);
        Intent in = getIntent();
        // بعض مشغّلات الشاشة (خصوصاً صناديق التلفاز) تفتح نسخة جديدة فوق المشغل بدل إحضاره:
        // البرنامج مفتوح أصلاً، فنُغلق النسخة الزائدة ويبقى العميل في مكانه
        if (!isTaskRoot() && in != null && Intent.ACTION_MAIN.equals(in.getAction())
                && (in.hasCategory(Intent.CATEGORY_LAUNCHER) || in.hasCategory(Intent.CATEGORY_LEANBACK_LAUNCHER))) {
            finish();
            return;
        }
        setContentView(R.layout.nat_activity_start);
        root = findViewById(R.id.start_root);
        photo = findViewById(R.id.start_photo);
        brand = findViewById(R.id.start_brand);
        cards = findViewById(R.id.start_cards);
        player = findViewById(R.id.start_player);
        store = findViewById(R.id.start_store);
        card(player, R.drawable.nat_start_player, R.drawable.fa_play, "فتح مشغل الميزو", "القنوات المباشرة والأفلام والمسلسلات");
        card(store, R.drawable.nat_start_store, R.drawable.fa_cart_shopping, "فتح متجر الميزو", "اشتراكات السيرفرات وتطبيقات الشاشات والعروض");
        player.setOnClickListener(v -> openPlayer(this));
        store.setOnClickListener(v -> SiteActivity.openStore(this, null));

        // جهاز لم يُفتح عليه المشغل قط: ما ينتظره بعد الضغط
        if (!"1".equals(new Store(this).getString("migrated_from_web", "0"))) findViewById(R.id.start_note).setVisibility(View.VISIBLE);
        TextView version = findViewById(R.id.start_version);
        try {
            version.setText("ALmEz0 " + getPackageManager().getPackageInfo(getPackageName(), 0).versionName);
        } catch (Throwable ignored) { }

        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> arrange(r - l, b - t));
        player.requestFocus();

        // أندرويد 13 فما فوق يحجب كل الإشعارات بصمت ما لم يوافق المستخدم صراحةً
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 102); } catch (Throwable ignored) { }
        }
        if (saved == null && !openSiteIfAsked(in)) enter();
    }

    private void card(View card, int background, int icon, String title, String sub) {
        card.setBackgroundResource(background);
        ((ImageView) card.findViewById(R.id.start_card_icon)).setImageResource(icon);
        ((ImageView) card.findViewById(R.id.start_card_mark)).setImageResource(icon);
        ((TextView) card.findViewById(R.id.start_card_title)).setText(title);
        ((TextView) card.findViewById(R.id.start_card_sub)).setText(sub);
        applyFocusScale(card, 1.045f);
    }

    /**
     * البطاقتان جنباً إلى جنب على الشاشات العريضة، وفوق بعضهما على الهاتف والتابلت بالطول. كل المقاسات من مساحة
     * الشاشة الفعلية: تصلح للتلفاز والهاتف والشاشة المقسومة بلا تمرير.
     */
    private void arrange(int w, int h) {
        if (w <= 0 || h <= 0 || (w == shownW && h == shownH)) return;
        shownW = w;
        shownH = h;
        float d = getResources().getDisplayMetrics().density;
        boolean wide = w > h * 1.1f, small = h < (wide ? 470 : 760) * d;
        int side = Math.round((wide ? 48 : 34) * d), gap = Math.round((wide ? 30 : 22) * d);
        int logo = Math.round((small ? 64 : wide ? 92 : 128) * d);
        // ما يبقى للبطاقتين بعد الشعار والعنوان والتذييل
        int rest = h - logo - Math.round((small ? 128 : wide ? 205 : 300) * d);
        int cardW = wide ? Math.min((w - 2 * side - gap) / 2, Math.round(520 * d)) : Math.min(w - 2 * side, Math.round(560 * d));
        int cardH = wide ? rest : (rest - gap) / 2;
        cardH = Math.max(Math.round((small ? 116 : 150) * d), Math.min(cardH, Math.round((wide ? 290 : 250) * d)));
        final int cw = cardW, ch = cardH;
        // أثناء توزيع الشاشة لا يُقبل طلب توزيع جديد: بعده مباشرة
        root.post(() -> {
            size(findViewById(R.id.start_logo), logo, logo);
            findViewById(R.id.start_sub).setVisibility(small ? View.GONE : View.VISIBLE);
            cards.setOrientation(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
            size(player, cw, ch);
            size(findViewById(R.id.start_gap), gap, gap);
            size(store, cw, ch);
            background(wide, w / (float) h);
        });
    }

    private static void size(View v, int w, int h) {
        ViewGroup.LayoutParams lp = v.getLayoutParams();
        lp.width = w;
        lp.height = h;
        v.setLayoutParams(lp);
    }

    /** صورة البوسترات نفسها التي في صفحات المتجر، بالنسخة المناسبة لشكل الشاشة. */
    private void background(boolean wide, float ratio) {
        String name = wide ? (ratio >= 1.62f ? "bg-wide" : "bg-tablet-wide") : (ratio <= 0.63f ? "bg-phone" : "bg-tablet");
        if (name.equals(photoName) || isFinishing() || isDestroyed()) return;
        photoName = name;
        Glide.with(this).load("file:///android_asset/public/photo/" + name + ".webp").format(DecodeFormat.PREFER_RGB_565)
                .diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate().centerCrop().into(photo);
    }

    /** ظهور هادئ مرة واحدة عند فتح البرنامج. */
    private void enter() {
        float d = getResources().getDisplayMetrics().density;
        int at = 0;
        // الحاوية لا البطاقة نفسها: حركة البطاقة تخص إطار الريموت (Fx)
        for (View v : new View[]{brand, cards}) {
            v.setAlpha(0f);
            v.setTranslationY(18 * d);
            v.animate().alpha(1f).translationY(0f).setStartDelay(60 + 70L * at++).setDuration(320)
                    .setInterpolator(new DecelerateInterpolator(1.6f)).start();
        }
    }

    // ---------------------------------------------------------------- طلبات الشاشات الأخرى

    @Override
    protected void onNewIntent(Intent in) {
        super.onNewIntent(in);
        setIntent(in);
        openSiteIfAsked(in);
    }

    /** CLEAR_TOP أغلقت شاشات المشغل فوقنا: المتجر يُفتح فوق شاشة البداية، والرجوع منه إليها. */
    private boolean openSiteIfAsked(Intent in) {
        if (in == null || !in.getBooleanExtra(EXTRA_OPEN_SITE, false)) return false;
        String page = in.getStringExtra(EXTRA_SITE_PAGE);
        in.removeExtra(EXTRA_OPEN_SITE);
        in.removeExtra(EXTRA_SITE_PAGE);
        SiteActivity.openStore(this, page);
        return true;
    }

    @Override
    protected void onStart() {
        super.onStart();
        // الصورة تُفرَّغ من الذاكرة خلف المشغل وتعود مع الشاشة
        if (photo != null && shownW > 0 && photoName.isEmpty()) background(shownW > shownH * 1.1f, shownW / (float) shownH);
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (photo == null || isDestroyed()) return;
        photoName = "";
        Glide.with(this).clear(photo);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (root == null || isFinishing()) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancelAll();
        } catch (Throwable ignored) { }
        if (openPendingInPlayer(this)) return;
        // بعد تثبيت نسخة جديدة يفتح البرنامج هنا: «تم تحديث الميزو بنجاح». صندوقه عريض، فالهاتف بالطول يراه في المشغل
        if (getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE) UpdateDialog.showUpdatedIfNeeded(this);
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        shownW = 0; // تدوير الجهاز: التوزيع من جديد بمقاس الشاشة الجديد
    }

    @Override
    protected void onDestroy() {
        UpdateDialog.hostDestroyed(this);
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        exitOnDoubleBack();
    }
}
