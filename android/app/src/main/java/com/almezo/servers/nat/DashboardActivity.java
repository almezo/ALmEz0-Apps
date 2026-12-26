package com.almezo.servers.nat;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.annotation.Nullable;
import androidx.appcompat.app.AlertDialog;

import com.almezo.servers.R;

import java.util.List;

/** لوحة التحكم (#dashboard-screen): البث المباشر، الأفلام، المسلسلات. */
public class DashboardActivity extends BaseActivity {

    /** المشغل فُتح للتو من البرنامج (وليس رجوعاً من شاشة داخلية): تحديث إجباري للباقات. */
    public static final String EXTRA_FRESH_OPEN = "fresh_open";
    /** دخول حساب جديد أو تبديل حساب: تحديث إجباري دائماً مهما كان عمر الكاش. */
    public static final String EXTRA_ACCOUNT_CHANGED = "account_changed";
    /** فتح عادي للمشغل: لا نرهق السيرفر بتحديث إجباري إن كانت الباقات حديثة. */
    private static final long OPEN_REFRESH_AFTER_MS = 2L * 60 * 60 * 1000;
    /**
     * خيط واحد لتحديث الباقات (واحدة تلو الأخرى، فلا نرهق لوحة السيرفر بطلبات متوازية)، ومستقل عن خيوط
     * التصفح. الانتقال لحساب آخر يترك طابور الحساب القديم: كان الحساب الجديد ينتظر مهلة سيرفر متوقف.
     */
    private static java.util.concurrent.ExecutorService openRefresh;
    private static String openRefreshAcc;

    private static synchronized java.util.concurrent.ExecutorService refresher(String accId) {
        if (openRefresh == null || !accId.equals(openRefreshAcc)) {
            if (openRefresh != null) openRefresh.shutdownNow();
            openRefresh = java.util.concurrent.Executors.newSingleThreadExecutor();
            openRefreshAcc = accId;
        }
        return openRefresh;
    }

    private Store store;
    private Models.Account account;
    private NavBar nav;
    private View cardLive, cardMovies, cardSeries;
    /** الباقات الجاري تحديثها الآن (حتى لا يكتب مؤقّت الحالة فوق "جاري التحديث...") */
    private final java.util.Set<String> refreshing = new java.util.HashSet<>();
    /** بعد هذه المدة من التحديث تُفتح البطاقة بالنسخة المحفوظة بدل أن ينتظر العميل سيرفراً بطيئاً. */
    private static final long SLOW_REFRESH_MS = 8000;
    private final java.util.Map<String, Long> refreshFrom = new java.util.HashMap<>();
    /** باقات فشل تحديثها: نصها يبقى حتى ينجح تحديث (كان يُستبدل فوراً بوقت آخر تحديث)، وتُعاد بهدوء. */
    private final java.util.Map<String, String> failed = new java.util.HashMap<>();
    private long quietRetryAt;
    private boolean sawOffline;

    private final Runnable statusTicker = new Runnable() {
        @Override
        public void run() {
            updateStatuses();
            retryFailed();
            ui.postDelayed(this, 15000);
        }
    };

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new Store(this);
        account = store.active();
        if (account == null) {
            startActivity(new Intent(this, AuthActivity.class));
            finish();
            return;
        }
        setContentView(R.layout.nat_activity_dashboard);

        nav = new NavBar(this);
        WeatherPanel.askOnce(this); // مدينة الطقس والأذان من موقع الجهاز، مش من خط النت
        DisplayPolicy.installSupport(this, findViewById(R.id.nav_brand));
        // زر الهوم: يفتح الموقع للتصفح فقط حين يضغطه العميل. زر الرجوع لا يذهب للموقع (ضغطتان للخروج).
        if (nav.home != null) {
            nav.home.setVisibility(View.VISIBLE);
            nav.home.setOnClickListener(v -> IntroActivity.showHome(this));
        }
        nav.accounts.setOnClickListener(v -> AccountsDialog.show(this));
        nav.profile.setOnClickListener(v -> startActivity(new Intent(this, ProfileActivity.class)));
        nav.logout.setOnClickListener(v -> confirmLogout());
        // التنزيلات: تفتح بلا إنترنت، وما بقي في الطابور يكمل عند فتح المشغل
        nav.downloads.setVisibility(View.VISIBLE);
        nav.downloads.setOnClickListener(v -> startActivity(new Intent(this, DownloadsActivity.class)));
        Downloads.get(this).resumePending();

        // الترويسة شفافة هنا فقط (فوق صورة الثيم)، وتبقى مصمتة في بقية الشاشات
        View navbarView = findViewById(R.id.nat_navbar);
        if (navbarView != null) navbarView.setBackground(null);

        cardLive = findViewById(R.id.card_live);
        cardMovies = findViewById(R.id.card_movies);
        cardSeries = findViewById(R.id.card_series);
        setupCard(cardLive, Models.LIVE, R.drawable.fa_desktop, "البث المباشر", "شاهد القنوات مباشرة");
        setupCard(cardMovies, Models.VOD, R.drawable.fa_r_circle_play, "الأفلام", "تصفح جميع الأفلام");
        setupCard(cardSeries, Models.SERIES, R.drawable.fa_video, "المسلسلات", "تصفح المسلسلات والحلقات");

        View aiBtn = findViewById(R.id.dash_btn_ai);
        if (aiBtn != null) {
            applyFocusScale(aiBtn, 1.08f);
            aiBtn.setOnClickListener(v -> AiAssistantDialog.show(this));
        }

        // زر الإشعارات بجانب المساعد: الصفحة الرئيسية للموقع صارت اختيارية، فالإشعارات هنا أيضاً
        View notifBtn = findViewById(R.id.dash_btn_notif);
        if (notifBtn != null) {
            applyFocusScale(notifBtn, 1.1f);
            notifBtn.setOnClickListener(v -> NotificationsDialog.show(this, () -> setNotifBadge(0)));
        }

        // جدول المباريات ⚽ بجانب الإشعارات: شارة بعدد مباريات اليوم المهمة، وأحمر نابض أثناء مباراة مهمة مباشرة
        View matchesBtn = findViewById(R.id.dash_btn_matches);
        if (matchesBtn != null) {
            applyFocusScale(matchesBtn, 1.1f);
            matchesBtn.setOnClickListener(v -> MatchesDialog.show(this));
        }

        // زر VPN: يظهر حين يضيف المدير دولاً تعمل
        View vpnBtn = findViewById(R.id.dash_btn_vpn);
        applyFocusScale(vpnBtn, 1.08f);
        vpnUnbind = VpnDialog.bind(this, vpnBtn, findViewById(R.id.dash_vpn_icon), 0xFFFFFFFF);
        vpnWas = Vpn.state();
        Vpn.watch(vpnWatch);
        View.OnLayoutChangeListener fit = (v, l, t, r, b, ol, ot, or, ob) -> fitFoot();
        for (View v : new View[]{findViewById(R.id.dash_rights), (View) vpnBtn.getParent(), (View) findViewById(R.id.dash_btn_ai).getParent()}) v.addOnLayoutChangeListener(fit);

        // زر قياس سرعة الإنترنت (Speed Test)
        View speedBtn = findViewById(R.id.dash_btn_speed);
        if (speedBtn != null) {
            applyFocusScale(speedBtn, 1.08f);
            android.widget.TextView speedLabel = findViewById(R.id.dash_speed_label);
            if (speedLabel != null) speedLabel.setText(Lang.isEnglish(this) ? "Speed Test" : "قياس السرعة");
            speedBtn.setOnClickListener(v -> SpeedTestDialog.show(this));
        }

        // زر تغيير اللغة (عربي / إنجليزي): افتتاحية المشغل ثم إعادة فتحه باللغة الجديدة
        View langBtn = findViewById(R.id.dash_btn_lang);
        if (langBtn != null) {
            applyFocusScale(langBtn, 1.08f);
            // زر دائري بحجم الجرس والكرة: حرفان فقط
            android.widget.TextView langLabel = findViewById(R.id.dash_lang_label);
            if (langLabel != null) langLabel.setText(Lang.isEnglish(this) ? "ع" : "EN");
            langBtn.setContentDescription(Lang.isEnglish(this) ? "التبديل إلى العربية" : "Switch to English");
            langBtn.setOnClickListener(v -> {
                Lang.setEnglish(this, !Lang.isEnglish(this));
                IntroActivity.showPlayer(this);
                finish();
            });
        }

        // 💬 رأيك يهمنا (ملاحظات العملاء): وردي بين قياس السرعة واللغة، وينبض أول 3 فتحات
        View feedbackBtn = findViewById(R.id.dash_btn_feedback);
        if (feedbackBtn != null) {
            applyFocusScale(feedbackBtn, 1.1f);
            feedbackBtn.setContentDescription(Lang.isEnglish(this) ? "Your feedback" : "رأيك يهمنا");
            feedbackBtn.setOnClickListener(v -> FeedbackDialog.show(this));
            if (savedInstanceState == null) FeedbackDialog.introPulse(this, feedbackBtn);
        }

        fitCardsWidth();
        setupFooter();
        cardLive.requestFocus();
        Fx.enter(cardLive, cardMovies, cardSeries, aiBtn, vpnBtn, speedBtn, feedbackBtn, langBtn);
        boolean accountChanged = savedInstanceState == null && getIntent().getBooleanExtra(EXTRA_ACCOUNT_CHANGED, false);
        boolean freshOpen = savedInstanceState == null && getIntent().getBooleanExtra(EXTRA_FRESH_OPEN, false);
        if (accountChanged || (freshOpen && packagesStale())) refreshAllOnOpen();
        else prefetchAll(quietRefreshStale());
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == AiAssistantDialog.REQ_CODE_SPEECH && resultCode == RESULT_OK && data != null) {
            java.util.ArrayList<String> matches = data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty()) {
                AiAssistantDialog.handleSpeechResult(matches.get(0));
            }
        }
    }

    /**
     * نفس .dash-cards-wrapper: عرض أقصى 1480 (+ الحشوات)، وإلا يملأ الشاشة.
     * البطاقات تملأ الارتفاع المتاح بين الترويسة والتذييل (مهم في نمط الهاتف المكبّر)،
     * ولا تتجاوز ارتفاعها الأصلي 445 على الشاشات الكبيرة.
     */
    private void fitCardsWidth() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        View wrapper = findViewById(R.id.dash_cards);
        // العرض يتحسب من عرض المساحة الفعلي بعد الرسم، مش من DisplayMetrics: على أندرويد 7 (صندوق TX9
        // ومحاكي التلفزيون) widthPixels في سياق الكثافة المعدّلة كان يرجع أكبر من الشاشة، فيطلع الصف
        // بعرض 1540 كامل (2377 بكسل على شاشة 1920) والبطاقات الثلاثة مقصوصة من اليمين واليسار.
        wrapper.post(() -> {
            View area = (View) wrapper.getParent();
            ViewGroup.LayoutParams p = wrapper.getLayoutParams();
            boolean changed = false;
            int maxWidth = Math.round(1540 * dm.density);
            int targetWidth = area.getWidth() > maxWidth ? maxWidth : ViewGroup.LayoutParams.MATCH_PARENT;
            if (p.width != targetWidth) { p.width = targetWidth; changed = true; }
            int maxCard = Math.round(445 * dm.density);
            int pads = wrapper.getPaddingTop() + wrapper.getPaddingBottom();
            if (area.getHeight() - pads > maxCard) {
                p.height = maxCard + pads;
                changed = true;
            }
            if (changed) wrapper.setLayoutParams(p);
        });
    }

    private void setupCard(View card, String type, int icon, String title, String subtitle) {
        ((ImageView) card.findViewById(R.id.card_icon)).setImageResource(icon);
        ((TextView) card.findViewById(R.id.card_title)).setText(title);
        ((TextView) card.findViewById(R.id.card_subtitle)).setText(subtitle);
        applyFocusScale(card, 1.035f);
        card.setOnClickListener(v -> {
            if (refreshing.contains(type) && !savedReady(type)) {
                toast("جاري تحديث باقة " + title + "، يرجى الانتظار...");
                return;
            }
            Intent i = new Intent(this, BrowseActivity.class);
            i.putExtra(BrowseActivity.EXTRA_TYPE, type);
            startActivity(i);
        });
        View refresh = card.findViewById(R.id.card_refresh);
        applyFocusScale(refresh, 1.15f);
        refresh.setOnClickListener(v -> {
            if (refreshing.contains(type)) return;
            refreshType(card, type, title);
        });
    }

    private View cardFor(String type) {
        if (Models.LIVE.equals(type)) return cardLive;
        if (Models.VOD.equals(type)) return cardMovies;
        return cardSeries;
    }

    private void updateStatuses() {
        for (String t : new String[]{Models.LIVE, Models.VOD, Models.SERIES}) {
            View card = cardFor(t);
            TextView status = card.findViewById(R.id.card_status);
            if (refreshing.contains(t)) continue;
            String bad = failed.get(t);
            status.setText(bad != null ? bad : "آخر تحديث: " + Ui.relativeArabic(store.lastUpdated(t)));
        }
    }

    /** طال التحديث وعلى الجهاز نسخة محفوظة: البطاقة تفتح بها، والتحديث يكمل وراءها. */
    private boolean savedReady(String type) {
        Long from = refreshFrom.get(type);
        return from != null && android.os.SystemClock.elapsedRealtime() - from >= SLOW_REFRESH_MS
                && new Xtream(this, account).hasSaved(type);
    }

    /**
     * بعد فشل التحديث (الجهاز اشتغل قبل الشبكة، أو تعطل السيرفر دقائق): محاولة هادئة بلا حجب للبطاقات،
     * فور عودة الشبكة ثم كل 3 دقائق.
     */
    private void retryFailed() {
        if (failed.isEmpty() || !refreshing.isEmpty()) return;
        if (!Work.online(this)) { sawOffline = true; return; }
        long now = android.os.SystemClock.elapsedRealtime();
        if (!sawOffline && now - quietRetryAt < 3 * 60_000L) return;
        sawOffline = false;
        quietRetryAt = now;
        quietRefresh(new java.util.HashSet<>(failed.keySet()));
    }

    /**
     * أيقونات التواصل وسطر الحقوق في وسط الشاشة ما دام السطر لا يلمس أزرار الجانبين. مع زر VPN يضيق الفراغ:
     * يتوسطه السطر، ويصغر بقدر ما يلزم.
     */
    private void fitFoot() {
        View foot = findViewById(R.id.dash_foot), rights = findViewById(R.id.dash_rights);
        View a = (View) findViewById(R.id.dash_btn_ai).getParent(), b = (View) findViewById(R.id.dash_btn_vpn).getParent();
        if (foot.getWidth() == 0 || rights.getWidth() == 0 || a.getWidth() == 0 || b.getWidth() == 0) return;
        View left = a.getLeft() < b.getLeft() ? a : b, right = left == a ? b : a;
        float space = 14 * getResources().getDisplayMetrics().density, from = left.getRight() + space, to = right.getLeft() - space;
        float s = Math.max(0.6f, Math.min(1f, (to - from) / rights.getWidth())), half = rights.getWidth() * s / 2, mid = foot.getWidth() / 2f;
        float at = Math.max(from + half, Math.min(to - half, mid));
        rights.setScaleX(s);
        rights.setScaleY(s);
        foot.setTranslationX(at - mid);
    }

    private Runnable vpnUnbind;
    private int vpnWas;
    /** تغيّر الطريق إلى السيرفر: الباقات التي لم تصل تُطلب الآن، لا بعد ثلاث دقائق. */
    private final Runnable vpnWatch = () -> {
        int s = Vpn.state();
        if (s == vpnWas) return;
        vpnWas = s;
        if (s != Vpn.ON && s != Vpn.OFF || isFinishing()) return;
        sawOffline = true;
        retryFailed();
    };

    private void refreshType(View card, String type, String name) { refreshType(card, type, name, null); }

    /**
     * تحديث فعلي من السيرفر (تجاوز الكاش) للأقسام والقوائم معاً، مع حجب البطاقة وعرض مؤشر التحميل والتنبيه بعد الانتهاء.
     * @param down مشترك بين باقات الفتح الثلاث: السيرفر الذي لا يرد على الأولى لا يُنتظر مرتين أخريين.
     */
    private void refreshType(View card, String type, String name, @Nullable java.util.concurrent.atomic.AtomicBoolean down) {
        final View overlay = card.findViewById(R.id.card_overlay);
        final View icon = card.findViewById(R.id.card_refresh);
        final TextView status = card.findViewById(R.id.card_status);
        if (overlay != null) overlay.setVisibility(View.VISIBLE);
        refreshing.add(type);
        refreshFrom.put(type, android.os.SystemClock.elapsedRealtime());
        if (status != null) status.setText("جاري تحديث الباقة...");
        ui.postDelayed(() -> {
            if (isFinishing() || isDestroyed() || status == null || !refreshing.contains(type) || !savedReady(type)) return;
            status.setText("التحديث مستمر — اضغط لفتح النسخة المحفوظة");
        }, SLOW_REFRESH_MS + 50);
        if (icon != null) {
            icon.animate().rotationBy(360f * 40).setDuration(40_000).setInterpolator(new android.view.animation.LinearInterpolator()).start();
        }
        final Xtream api = new Xtream(this, account);
        refresher(account.id).execute(() -> {
            int count = -1;
            final boolean skipped = down != null && down.get();
            if (!skipped) {
                try {
                    api.categories(type, true);
                    List<Models.Item> items = api.streams(type, true);
                    count = items.size();
                    store.setLastUpdated(type, System.currentTimeMillis()); // يُسجَّل حتى لو أُغلقت الشاشة قبل نهاية التحديث
                } catch (Exception e) {
                    if (down != null && Xtream.down(e)) down.set(true);
                }
            }
            final int finalCount = count;
            final String failText = count >= 0 ? null : api.hasSaved(type)
                    ? "تعذر التحديث - تُعرض آخر نسخة محفوظة" : "تعذر التحديث - اضغط زر التحديث للمحاولة";
            ui.post(() -> {
                if (isFinishing() || isDestroyed()) return;
                refreshing.remove(type);
                refreshFrom.remove(type);
                if (icon != null) {
                    icon.animate().cancel();
                    icon.animate().rotation(0).setDuration(250).start();
                }
                if (overlay != null) overlay.setVisibility(View.GONE);
                if (finalCount >= 0) {
                    failed.remove(type);
                    toast("تم تحديث باقة " + name + " بنجاح (" + finalCount + " عنصر)");
                } else {
                    failed.put(type, failText);
                    quietRetryAt = android.os.SystemClock.elapsedRealtime();
                    if (!Work.online(this)) sawOffline = true;
                    if (!skipped) {
                        toast("تعذر تحديث باقة " + name);
                        explainFailure();
                    }
                }
                updateStatuses();
            });
        });
    }

    private long explainedAt;

    /** سبب فشل التحديث في رسالة واحدة (رفض الشبكة أو سيرفر متوقف أو اشتراك منتهٍ)، لا رسالة لكل باقة. */
    private void explainFailure() {
        final long now = android.os.SystemClock.elapsedRealtime();
        if (explainedAt != 0 && now - explainedAt < 60_000L) return;
        explainedAt = now;
        PlayDoctor.explain(this, r -> {
            if (!isFinishing() && !isDestroyed()) Ui.toast(this, FailPanel.words(r, FailPanel.LOGIN, Lang.isEnglish(this))[0]);
        });
    }

    /**
     * عند فتح المشغل من البرنامج: تحديث فعلي للباقات الثلاث بحجب البطاقات وطبقة التحميل الداكنة،
     * وإظهار تنبيه اكتمال التحديث مع عدد المحتويات لكل باقة بالضبط كما في التحديث اليدوي.
     */
    /** هل مرّت ساعتان على آخر تحديث لإحدى الباقات؟ (وإلا نكتفي بالكاش عند الفتح العادي) */
    private boolean packagesStale() {
        long now = System.currentTimeMillis();
        for (String t : new String[]{Models.LIVE, Models.VOD, Models.SERIES}) {
            long last = store.lastUpdated(t);
            if (last <= 0 || now - last > OPEN_REFRESH_AFTER_MS) return true;
        }
        return false;
    }

    private void refreshAllOnOpen() {
        final java.util.concurrent.atomic.AtomicBoolean down = new java.util.concurrent.atomic.AtomicBoolean();
        for (String t : new String[]{Models.LIVE, Models.VOD, Models.SERIES}) {
            View card = cardFor(t);
            TextView tv = card.findViewById(R.id.card_title);
            String title = tv != null ? tv.getText().toString() : "";
            refreshType(card, t, title, down);
        }
    }

    /** عمر الباقة الذي يُحدَّث بعده بهدوء في الخلفية (بلا طبقة تحميل ولا حجب للبطاقات). */
    private static final long QUIET_REFRESH_AFTER_MS = 12L * 60 * 60 * 1000;

    /**
     * تحديث هادئ في الخلفية للباقات الأقدم من 12 ساعة، حين لا يمر العميل بالتحديث الكامل عند الفتح
     * (رجوع من الرئيسية، أو بقاء البرنامج مفتوحاً أياماً). متسلسل على refresher بخيط واحد، فلا يزيد
     * الاتصالات المتوازية بلوحة السيرفر عن الحد المتفق عليه.
     */
    private java.util.Set<String> quietRefreshStale() {
        final java.util.Set<String> scheduled = new java.util.HashSet<>();
        final long now = System.currentTimeMillis();
        for (final String t : new String[]{Models.LIVE, Models.VOD, Models.SERIES}) {
            long last = store.lastUpdated(t);
            if (last > 0 && now - last < QUIET_REFRESH_AFTER_MS) continue;
            if (refreshing.contains(t)) continue;
            scheduled.add(t);
        }
        quietRefresh(scheduled);
        return scheduled;
    }

    private void quietRefresh(java.util.Set<String> types) {
        final Xtream api = new Xtream(this, account);
        if (api.resting()) return; // السيرفر رفض هذه الشبكة قبل قليل: التكرار يطيل الحظر
        final java.util.concurrent.atomic.AtomicBoolean down = new java.util.concurrent.atomic.AtomicBoolean();
        for (final String t : new String[]{Models.LIVE, Models.VOD, Models.SERIES}) {
            if (!types.contains(t)) continue;
            refresher(account.id).execute(() -> {
                if (down.get()) return;
                try {
                    api.categories(t, true);
                    api.streams(t, true);
                    store.setLastUpdated(t, System.currentTimeMillis());
                } catch (Exception e) {
                    if (Xtream.down(e)) down.set(true);
                    return;
                }
                ui.post(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    failed.remove(t);
                    updateStatuses();
                });
            });
        }
    }

    /** تحميل مسبق هادئ للقوائم الثلاث (من الكاش إن كان صالحاً) لتُفتح الشاشات فوراً. */
    private void prefetchAll() { prefetchAll(java.util.Collections.emptySet()); }

    /** @param skip باقات يتولاها التحديث الهادئ، فلا تُطلب مرتين بالتوازي. */
    private void prefetchAll(final java.util.Set<String> skip) {
        final Xtream api = new Xtream(this, account);
        Xtream.IO.execute(() -> {
            for (String t : new String[]{Models.LIVE, Models.VOD, Models.SERIES}) {
                if (skip.contains(t)) continue;
                try {
                    api.categories(t, false);
                    api.streams(t, false);
                    if (store.lastUpdated(t) == 0) store.setLastUpdated(t, System.currentTimeMillis());
                } catch (Exception ignored) { }
            }
            ui.post(this::updateStatuses);
        });
    }

    private void setupFooter() {
        View call = findViewById(R.id.foot_call);
        View fb = findViewById(R.id.foot_facebook);
        View wa = findViewById(R.id.foot_whatsapp);
        for (View v : new View[]{call, fb, wa}) applyFocusScale(v, 1.15f);
        call.setOnClickListener(v -> open("tel:0945772649"));
        fb.setOnClickListener(v -> open("https://facebook.com/ALMEZ0SERVERS"));
        wa.setOnClickListener(v -> open("https://wa.me/218945772649"));
    }

    /** يعيد حساب رقم الجرس من السيرفر (عند وصول إشعار جديد أو بعد فتح الصندوق). */

    /** شارة كرة الجدول: عدد المباريات المهمة اليوم (برتقالية)، وحمراء أثناء مباراة مهمة مباشرة.
     *  الكرة نفسها تبقى بيضاء وسوداء دائماً حتى لا تشبه زر الإشعارات الأحمر. */
    void refreshMatchesBadge() {
        MatchesDialog.stats(this, (n, live) -> {
            TextView badge = findViewById(R.id.dash_matches_badge);
            if (badge == null) return;
            badge.setText(n > 9 ? "9+" : String.valueOf(Math.max(n, 1)));
            badge.setBackgroundResource(live ? R.drawable.nat_badge_live : R.drawable.nat_badge_red);
            badge.setTextColor(live ? 0xFFFFFFFF : 0xFF111111);
            badge.setVisibility(live || n > 0 ? View.VISIBLE : View.GONE);
            // A steady red badge keeps the live signal without a permanent redraw loop.
            badge.setAlpha(1f);
        });
    }

    void refreshNotifBadge() {
        NotificationsDialog.unreadCount(this, this::setNotifBadge);
    }

    /** شارة عدد الإشعارات غير المقروءة على زر الجرس. */
    private void setNotifBadge(int n) {
        android.widget.TextView badge = findViewById(R.id.dash_notif_badge);
        if (badge == null) return;
        if (n <= 0) { badge.setVisibility(View.GONE); return; }
        badge.setText(n > 9 ? "9+" : String.valueOf(n));
        badge.setVisibility(View.VISIBLE);
    }

    /**
     * شريط قرب انتهاء الاشتراك: يظهر قبل الانتهاء بـ 7 أيام فأقل (وبعد الانتهاء)، مع زر تجديد يفتح واتساب
     * برسالة جاهزة فيها اسم المستخدم والسيرفر. الاشتراك غير المحدود أو بلا تاريخ لا يُظهر شيئاً.
     */
    /** آخر تحديث لبيانات الاشتراك من السيرفر في هذه الجلسة (التاريخ المحفوظ قد يكون من قبل التجديد). */
    private static long expiryInfoCheckedAt = 0L, expiryInfoFailedAt = 0L;
    private static String expiryInfoAccId = "";

    private void updateExpiryBar() {
        View bar = findViewById(R.id.dash_expiry_bar);
        if (bar == null) return;
        Models.Account acc = store.active();
        // التاريخ المحفوظ قد يكون قديماً (قبل تجديد الاشتراك) فيظهر "انتهى اشتراكك" خطأً: يُؤكَّد من السيرفر
        // بطلب واحد كل 30 دقيقة قبل إظهار الشريط
        if (acc != null && (!acc.id.equals(expiryInfoAccId) || System.currentTimeMillis() - expiryInfoCheckedAt > 30 * 60_000L)) {
            bar.setVisibility(View.GONE);
            if (acc.id.equals(expiryInfoAccId) && System.currentTimeMillis() - expiryInfoFailedAt < 2 * 60_000L) return;
            final Models.Account target = acc;
            expiryInfoAccId = acc.id;
            expiryInfoCheckedAt = System.currentTimeMillis();
            Xtream.IO.execute(() -> {
                try {
                    org.json.JSONObject fresh = new Xtream(this, target).accountInfo().optJSONObject("user_info");
                    // رد «غير معروف» (auth=0) ليس بيانات اشتراك: كان يمسح التاريخ السليم المحفوظ
                    if (fresh != null && fresh.optInt("auth", 1) != 0) store.updateUserInfo(target.id, fresh.toString());
                } catch (Exception e) {
                    // بلا اتصال: لا يظهر شريط غير مؤكد، ويُعاد التأكد بعد دقيقتين (لا مع كل رجوع للرئيسية)
                    expiryInfoCheckedAt = 0L;
                    expiryInfoFailedAt = System.currentTimeMillis();
                    return;
                }
                ui.post(() -> { if (!isFinishing()) updateExpiryBar(); });
            });
            return;
        }
        long expSec = 0;
        try {
            if (acc != null) expSec = Long.parseLong(new org.json.JSONObject(acc.userInfoJson == null ? "{}" : acc.userInfoJson).optString("exp_date", "0").trim());
        } catch (Exception ignored) { }
        if (acc == null || expSec <= 0) { bar.setVisibility(View.GONE); return; }
        long msLeft = expSec * 1000L - System.currentTimeMillis();
        long days = (long) Math.ceil(msLeft / 86400000.0);
        if (days > 7) { bar.setVisibility(View.GONE); return; }

        Servers.Server srv = Servers.find(acc.serverCode);
        String serverName = srv != null ? srv.name : "IPTV";
        boolean en = Lang.isEnglish(this);
        String text;
        if (msLeft <= 0) text = en ? "Your " + serverName + " subscription has expired" : "انتهى اشتراكك في " + serverName;
        else if (days <= 1) text = en ? "Your " + serverName + " subscription ends within a day" : "اشتراكك في " + serverName + " ينتهي خلال يوم";
        else text = en ? "Your " + serverName + " subscription ends in " + days + " days" : "اشتراكك في " + serverName + " ينتهي بعد " + Ui.arCount(days, "يوم", "يومين", "أيام", "يوماً");
        ((android.widget.TextView) findViewById(R.id.dash_expiry_text)).setText(text);
        ((android.widget.TextView) findViewById(R.id.dash_expiry_renew_label)).setText(en ? "Renew" : "تجديد الاشتراك");

        View renew = findViewById(R.id.dash_expiry_renew);
        applyFocusScale(renew, 1.06f);
        final String msg = ExpiryReminder.renewMessage(serverName, acc.username, msLeft <= 0);
        renew.setOnClickListener(v -> open("https://wa.me/218945772649?text=" + Uri.encode(msg)));
        bar.setVisibility(View.VISIBLE);
    }

    private void open(String uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(uri)));
        } catch (Exception e) {
            toast("تعذر فتح الرابط");
        }
    }

    private void confirmLogout() {
        android.app.Dialog dialog = new NatDialog(this);
        dialog.setContentView(R.layout.nat_dialog_logout);
        if (dialog.getWindow() != null) {
            dialog.getWindow().setLayout(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        Ui.widenDialogCard(dialog, R.id.dialog_logout_card, 600);
        View confirm = dialog.findViewById(R.id.dialog_btn_confirm);
        View cancel = dialog.findViewById(R.id.dialog_btn_cancel);
        applyFocusScale(confirm, 1.08f);
        applyFocusScale(cancel, 1.08f);
        confirm.setOnClickListener(v -> {
            dialog.dismiss();
            PlayerPresence.ping(this, false, "");
            TvHome.clearAccount(this);
            store.logout();
            Intent i = new Intent(this, AuthActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(i);
            finish();
        });
        cancel.setOnClickListener(v -> dialog.dismiss());
        dialog.show();
        confirm.requestFocus();
    }

    /** الرجوع من لوحة المشغل: ضغطتان للخروج من البرنامج. الموقع يُفتح بزر الهوم فقط، لا بالرجوع. */
    @Override
    public void onBackPressed() {
        if (PlayerTour.handleBack(this)) return; // الرجوع وجولة المشغل مفتوحة = تخطي
        exitOnDoubleBack();
    }

    /** جولة المشغل: تستنى شوية بعد ما الرئيسية تاخذ التركيز (بعد أي نافذة فوقها تتسكر). */
    private final Runnable tourStart = () -> PlayerTour.maybeStart(this);

    private void scheduleTour() {
        ui.removeCallbacks(tourStart);
        ui.postDelayed(tourStart, 1200);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) scheduleTour(); else ui.removeCallbacks(tourStart);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (nav != null) nav.start();
        ThemeGallery.apply(this);
        ui.removeCallbacks(statusTicker);
        ui.post(statusTicker);
        Models.Account now = store.active();
        if (account != null && (now == null || !now.id.equals(account.id))) {
            // تم تبديل الحساب من نافذة الحسابات: إعادة فتح اللوحة بالحساب الجديد
            recreate();
            return;
        }
        // هوستات السيرفرات من المدير: الحساب المفتوح يتبع أي تغيير فوراً (بلا إعادة دخول)
        if (account != null) account.host = Servers.hostFor(account.serverCode, account.host);
        Servers.refresh(this, 2L * 60 * 1000, () -> {
            if (account != null) account.host = Servers.hostFor(account.serverCode, account.host);
        });
        updateExpiryBar();
        NotificationsDialog.unreadCount(this, this::setNotifBadge);
        refreshMatchesBadge();
        // صفوف الميزو في شاشة التلفزيون الرئيسية (أندرويد TV 8+ بس، من ذاكرة الجهاز)
        TvHome.refresh(this);
        // بعد تثبيت نسخة جديدة: «تم تحديث الميزو بنجاح» مرة واحدة، وإلا صندوق التحديث داخل المشغل
        if (!UpdateDialog.showUpdatedIfNeeded(this)) UpdateDialog.check(this);
        scheduleTour();
        ui.removeCallbacks(updateTicker);
        ui.postDelayed(updateTicker, UPDATE_TICK_MS);
    }

    /**
     * صندوق التحديث وانت قاعد في الرئيسية (طلب المالك 2026-12-22): كان يفحص بس عند الدخول للرئيسية، فلازم
     * تخش لشاشة وترجع باش يطلع. توا كل دقيقة نسألو check — هو بروحه ما يطلبش ملف الإصدار إلا كل 30 دقيقة،
     * أو فوراً لو رقم دخول المجرّب وصل بعد الفحص الأول (saveSiteLogin يصفّر المهلة).
     * ما يطلعش فوق جولة المشغل ولا فوق نافذة مفتوحة.
     */
    private static final long UPDATE_TICK_MS = 60_000L;
    private final Runnable updateTicker = new Runnable() {
        @Override public void run() {
            if (isFinishing()) return;
            if (hasWindowFocus() && !UpdateDialog.busy() && !PlayerTour.isShowing(DashboardActivity.this)) {
                UpdateDialog.check(DashboardActivity.this);
            }
            ui.postDelayed(this, UPDATE_TICK_MS);
        }
    };

    @Override
    protected void onPause() {
        super.onPause();
        ui.removeCallbacks(tourStart);
        ui.removeCallbacks(updateTicker);
        if (nav != null) nav.stop();
        ui.removeCallbacks(statusTicker);
    }

    @Override
    protected void onDestroy() {
        // صندوق التحديث مفتوح والنظام سكّر الشاشة: يتسكر معاها ويرجع يطلع في الشاشة الجديدة (كان يقعد «مفتوح» للأبد)
        UpdateDialog.hostDestroyed(this);
        if (vpnUnbind != null) vpnUnbind.run();
        Vpn.unwatch(vpnWatch);
        super.onDestroy();
    }



    @Override
    public void onRequestPermissionsResult(int code, @androidx.annotation.NonNull String[] perms, @androidx.annotation.NonNull int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == WeatherPanel.LOCATION_REQUEST && results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED)
            WeatherPanel.granted(this);
    }
}
