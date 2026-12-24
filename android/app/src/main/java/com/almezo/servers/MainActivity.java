package com.almezo.servers;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean isImmersive = false;

    /**
     * زر الهوم في المشغل الأصلي (IntroActivity.showHome): يفتح الموقع للتصفح في هذه الصفحة.
     * يصل بـ CLEAR_TOP فتُغلق شاشات المشغل فوقنا، ثم افتتاحية "سيرفرات الميزو" والموقع خلفها.
     * الرجوع من الصفحة الرئيسية للموقع يعيد العميل للمشغل (app-bridge.js)، لا يغلق البرنامج.
     */
    public static final String EXTRA_OPEN_SITE = "almezo_open_site";
    /** صفحة منتج بعد دخول الموقع (مساعد الميزو). مسموح بصفحات المنتجات فقط (index.html يتحقق مرة ثانية) */
    public static final String EXTRA_SITE_PAGE = "almezo_site_page";

    /** BridgeActivity تناديها أيضاً أثناء الإنشاء بنية التشغيل نفسها، فتغطي الحالتين. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openSiteIfAsked(intent);
    }

    private void openSiteIfAsked(Intent in) {
        if (in == null || !in.getBooleanExtra(EXTRA_OPEN_SITE, false)) return;
        // صفحة الويب ماتت وهي مخفية (WebRescue): تُبنى من جديد بنفس الطلب فتفتح الموقع أو صفحة المنتج
        if (webRendererGone) {
            setIntent(new Intent(in));
            rebuildWebPage(false);
            return;
        }
        webParked = false;
        nativePlayerOpened = false;
        siteOpenedOnCreate = true;
        in.removeExtra(EXTRA_OPEN_SITE);
        String page = in.getStringExtra(EXTRA_SITE_PAGE);
        in.removeExtra(EXTRA_SITE_PAGE);
        String go = page != null && com.almezo.servers.nat.AiBrain.PRODUCT_PAGE.matcher(page).matches() ? "&go=" + android.net.Uri.encode(page) : "";
        try {
            Intent intro = new Intent(this, com.almezo.servers.nat.HomeIntroActivity.class);
            intro.putExtra(com.almezo.servers.nat.IntroActivity.EXTRA_MODE, com.almezo.servers.nat.IntroActivity.MODE_HOME);
            startActivity(intro);
            overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        } catch (Throwable ignored) { }
        try {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().loadUrl(bridge.getLocalUrl() + "/index.html?site=1" + go);
            }
        } catch (Throwable t) {
            android.util.Log.w("MainActivity", "open site failed", t);
        }
    }

    /**
     * افتتاحية "سيرفرات الميزو" الأصلية تظهر مرة واحدة في الجلسة عند فتح التطبيق، بديلاً عن
     * افتتاحية HTML القديمة. المتغيّر ثابت (static) فيصفّر تلقائياً عند إغلاق التطبيق كلياً.
     */
    private static boolean launchIntroShown = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // بعض مشغّلات الشاشة (خصوصاً صناديق التلفاز) تفتح نسخة جديدة فوق المشغل بدل إحضاره:
        // البرنامج مفتوح أصلاً، فنُغلق النسخة الزائدة ويبقى العميل في مكانه
        if (!isTaskRoot() && getIntent() != null && Intent.ACTION_MAIN.equals(getIntent().getAction())
                && (getIntent().hasCategory(Intent.CATEGORY_LAUNCHER) || getIntent().hasCategory(Intent.CATEGORY_LEANBACK_LAUNCHER))) {
            finish();
            return;
        }
        optimizeDisplayRefreshRate();

        // البرنامج مشغل الميزو فقط: index.html هنا بوابة (تسجيل الدخول أو إنشاء حساب) ثم المشغل الأصلي
        // مباشرة، بلا صفحة رئيسية للموقع ولا افتتاحية "سيرفرات الميزو".
        launchIntroShown = true;

        // Inject Native Bridge to enable immersive fullscreen and ExoPlayer playback
        if (bridge != null && bridge.getWebView() != null) {
            android.webkit.WebView webView = bridge.getWebView();
            webView.addJavascriptInterface(new NativePlayerBridge(), "AndroidNativeBridge");

            // Disable text zoom and external zoom to preserve pixel-perfect 1650x750 scaling
            android.webkit.WebSettings settings = webView.getSettings();
            settings.setTextZoom(100);
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setLoadsImagesAutomatically(true);
            settings.setBlockNetworkImage(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setCacheMode(android.webkit.WebSettings.LOAD_DEFAULT);
            settings.setMediaPlaybackRequiresUserGesture(false);

            // Enable explicit Hardware Acceleration on the WebView layer for TV Box & Receiver 60fps
            try {
                webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            } catch (Throwable ignored) { }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                settings.setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            }

            // موت صفحة الويب لا يُغلق البرنامج: كاباسيتور يرجع false فيقتل أندرويد البرنامج كله لو مات
            // محرّك الصفحة. الشاشات الصينية وأجهزة الذاكرة القليلة تقتل محرّك الصفحة المخفية خلف المشغل
            // الأصلي لتوفير الذاكرة، فكان البرنامج يُغلق ويُفتح من جديد على تسجيل الدخول للموقع (حلقة).
            bridge.addWebViewListener(new com.getcapacitor.WebViewListener() {
                @Override
                public boolean onRenderProcessGone(android.webkit.WebView view, android.webkit.RenderProcessGoneDetail detail) {
                    onWebRendererGone(view);
                    return true;
                }
            });

            // بناء الصفحة من جديد بعد موت محرّكها والمشغل الأصلي فوقها: البوابة بزر «فتح المشغل» (لا فتح تلقائي)
            Intent start = getIntent();
            if (start != null && start.getBooleanExtra(EXTRA_WEB_REOPEN, false)) {
                start.removeExtra(EXTRA_WEB_REOPEN);
                if (!siteOpenedOnCreate) webView.loadUrl(bridge.getLocalUrl() + "/index.html?native=1");
            }
        }

        installBackHandler();

        // أندرويد 13 فما فوق يحجب كل الإشعارات بصمت ما لم يوافق المستخدم صراحةً، وكان
        // الإذن مُعلَناً في الملف فقط دون أن يُطلب أبداً — فلا يظهر أي إشعار للمدير.
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 102); } catch (Throwable ignored) { }
        }
        com.almezo.servers.nat.BroadcastNotifier.schedule(this);
        com.almezo.servers.nat.BroadcastNotifier.checkAsync(this);

        try {
            if (new NativePlayerBridge().isTvDevice()) {
                getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
                getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
                enableImmersiveFullscreen();
            }
        } catch (Throwable ignored) { }
        // صفحات الموقع داخل البرنامج: الصفحة تتصغّر فوق الكيبورد حتى وهي ملء الشاشة
        kbLift = com.almezo.servers.nat.KeyboardLift.attach(this);
    }

    private com.almezo.servers.nat.KeyboardLift kbLift;

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
        if (kbLift != null) kbLift.onInput(ev);
        return super.dispatchTouchEvent(ev);
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        if (kbLift != null) kbLift.onKey(event);
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onResume() {
        super.onResume();
        activityResumed = true;
        com.almezo.servers.nat.BroadcastNotifier.setAppForeground(true);
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancelAll();
            }
        } catch (Throwable ignored) { }
        optimizeDisplayRefreshRate();
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().addJavascriptInterface(new NativePlayerBridge(), "AndroidNativeBridge");
        }
        if (isImmersive) {
            enableImmersiveFullscreen();
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        activityResumed = false;
        com.almezo.servers.nat.BroadcastNotifier.setAppForeground(false);
    }

    // ===================== صفحة الويب خلف المشغل الأصلي =====================
    /** بعد إعادة البناء: افتح البوابة (index.html?native=1) بدل الفتح التلقائي للمشغل */
    private static final String EXTRA_WEB_REOPEN = "almezo_web_reopen";
    /** فُتح المشغل الأصلي من هذه الصفحة (openNativePlayer) */
    private boolean nativePlayerOpened = false;
    /** الصفحة المخفية فُرّغت لتوفير الذاكرة، وتُفتح البوابة من جديد عند الرجوع لها */
    private boolean webParked = false;
    /** محرّك الصفحة مات: هذا الـ WebView لا يُستعمل ثانية، والشاشة تُبنى من جديد عند الرجوع لها */
    private boolean webRendererGone = false;
    private boolean webRebuildQueued = false;
    /** openSiteIfAsked حمّلت صفحة أثناء الإنشاء (BridgeActivity.load تناديها قبل بقية onCreate) */
    private boolean siteOpenedOnCreate = false;
    private boolean activityResumed = false;

    @Override
    public void onStart() {
        super.onStart();
        if (webRendererGone) {
            rebuildWebPage(true);
        } else if (webParked) {
            // بعد onNewIntent (زر الهوم أو صفحة منتج) إن وصلت معها: هي تلغي الإعادة وتحمّل صفحتها
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                if (!webParked || webRendererGone || isFinishing()) return;
                webParked = false;
                nativePlayerOpened = false;
                try {
                    if (bridge != null && bridge.getWebView() != null) {
                        bridge.getWebView().loadUrl(bridge.getLocalUrl() + "/index.html?native=1");
                    }
                } catch (Throwable t) {
                    android.util.Log.w("MainActivity", "gate reload failed", t);
                }
            });
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        // المشغل الأصلي فوقنا: صفحة الموقع الكاملة (فايربيز وصورها) تأكل ذاكرة الأجهزة الضعيفة وهي مخفية،
        // فنفرّغها لصفحة سوداء فارغة. الرجوع لها يفتح البوابة من جديد كما كانت تظهر (index.html?native=1).
        if (nativePlayerOpened && !webParked && !webRendererGone && !isFinishing() && !isChangingConfigurations()) {
            try {
                if (bridge != null && bridge.getWebView() != null) {
                    android.webkit.WebView wv = bridge.getWebView();
                    wv.stopLoading();
                    wv.loadDataWithBaseURL(null, "<html><body style=\"background:#0a0d12\"></body></html>", "text/html", "utf-8", null);
                    webParked = true;
                }
            } catch (Throwable t) {
                android.util.Log.w("MainActivity", "park page failed", t);
            }
        }
    }

    private void onWebRendererGone(android.webkit.WebView view) {
        android.util.Log.w("MainActivity", "web renderer gone: page will be rebuilt");
        webRendererGone = true;
        webParked = false;
        try {
            android.view.ViewParent p = view.getParent();
            if (p instanceof android.view.ViewGroup) ((android.view.ViewGroup) p).removeView(view);
        } catch (Throwable ignored) { }
        try { view.destroy(); } catch (Throwable ignored) { }
        // الصفحة ظاهرة الآن: تُبنى فوراً. مخفية خلف المشغل: تُبنى عند الرجوع لها (onStart / openSiteIfAsked)
        if (activityResumed) rebuildWebPage(false);
    }

    /** إعادة إنشاء الشاشة بـ WebView جديد. gate=true: البوابة بزر الفتح لأن العميل راجع من المشغل */
    private void rebuildWebPage(boolean gate) {
        if (webRebuildQueued || isFinishing()) return;
        webRebuildQueued = true;
        if (gate) {
            Intent in = getIntent() != null ? getIntent() : new Intent(this, MainActivity.class);
            in.putExtra(EXTRA_WEB_REOPEN, true);
            setIntent(in);
        }
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            if (isFinishing()) return;
            try {
                recreate();
            } catch (Throwable t) {
                // آخر حل: شاشة جديدة بنفس الطلب (أفضل من شاشة فارغة)
                try {
                    Intent fresh = new Intent(getIntent());
                    fresh.setClass(this, MainActivity.class);
                    finish();
                    startActivity(fresh);
                } catch (Throwable ignored) { }
            }
        });
    }

    private long lastBackPressAt = 0;

    /**
     * زر الرجوع: الصفحة تتولى أولاً إغلاق النوافذ والرجوع من الصفحات الداخلية (window.__almezoBack)،
     * وفي الصفحة الرئيسية للبرنامج يظهر تنبيه أخضر "اضغط مرة أخرى للخروج" ثم يُغلق البرنامج
     * بالضغطة الثانية خلال ثانيتين. يعمل أصلياً دون الاعتماد على مستمع backButton في كاباسيتور.
     */
    private void installBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                final androidx.activity.OnBackPressedCallback self = this;
                android.webkit.WebView wv = bridge != null ? bridge.getWebView() : null;
                if (wv == null) {
                    passBack(self);
                    return;
                }
                wv.evaluateJavascript(
                        "(function(){try{return window.__almezoBack?window.__almezoBack():'legacy';}catch(e){return 'legacy';}})()",
                        result -> {
                            String r = result == null ? "" : result.replace("\"", "");
                            if ("exit".equals(r)) confirmExit();
                            else if (!"handled".equals(r)) passBack(self);
                        });
            }
        });
    }

    private void passBack(androidx.activity.OnBackPressedCallback self) {
        self.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        self.setEnabled(true);
    }

    private void confirmExit() {
        long now = android.os.SystemClock.elapsedRealtime();
        if (now - lastBackPressAt < 2000) {
            finishAffinity();
            return;
        }
        lastBackPressAt = now;
        com.almezo.servers.nat.Ui.toast(this, "اضغط مرة أخرى للخروج من التطبيق", true);
    }

    public void enableImmersiveFullscreen() {
        isImmersive = true;
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                getWindow().setDecorFitsSystemWindows(false);
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                View decorView = getWindow().getDecorView();
                decorView.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                );
            }
        });
    }

    public void disableImmersiveFullscreen() {
        isImmersive = false;
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                getWindow().setDecorFitsSystemWindows(true);
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) {
                    controller.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                }
            } else {
                View decorView = getWindow().getDecorView();
                decorView.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
        });
    }

    private void optimizeDisplayRefreshRate() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // نفس دقة الشاشة دايماً، التردد بس: كان يختار أول وضع 60Hz (غالباً 480p) فتنزل
                // شاشة البوكس لـ 480p أول ما تفتح قناة (Mi Box S على شاشة سامسونج)
                com.almezo.servers.nat.DisplayModes.preferHighRefreshSameResolution(this);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                // التلفاز/البوكس: وضع الشاشة يقرره النظام والمستخدم، ما نطلبوش تردد
                if (com.almezo.servers.nat.BaseActivity.isTvDevice(this)) return;
                WindowManager.LayoutParams params = getWindow().getAttributes();
                params.preferredRefreshRate = 120.0f;
                getWindow().setAttributes(params);
            }
        } catch (Throwable t) {
            android.util.Log.w("MainActivity", "optimizeDisplayRefreshRate error", t);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && isImmersive) {
            enableImmersiveFullscreen();
        }
    }

    class NativePlayerBridge {
        /**
         * معرّف الجهاز الثابت (ANDROID_ID مجزّأً) لصفحة الويب: يحل محل البصمة القديمة التي
         * كان يشترك فيها كل جهاز مطابق، ويصمد أمام مسح البيانات وإعادة التثبيت.
         * نفس المعرّف يستخدمه فحص الحظر في المشغل الأصلي (DeviceBan).
         */
        @JavascriptInterface
        public String getDeviceId() {
            return com.almezo.servers.nat.DeviceId.get(MainActivity.this);
        }

        @JavascriptInterface
        public boolean hasRecordAudioPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                return checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED;
            }
            return true;
        }

        @JavascriptInterface
        public void requestRecordAudioPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                runOnUiThread(() -> {
                    requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 101);
                });
            }
        }

        @JavascriptInterface
        public void setImmersiveFullscreen(boolean enabled) {
            if (enabled) {
                enableImmersiveFullscreen();
            } else {
                disableImmersiveFullscreen();
            }
        }

        @JavascriptInterface
        public boolean isTvDevice() {
            try {
                // «نمط الجهاز» الذي اختاره المستخدم يغلب الكشف التلقائي (نفس قاعدة المشغل وبقية الشاشات)
                if (com.almezo.servers.nat.Store.hasChosenDeviceMode(MainActivity.this)) {
                    return com.almezo.servers.nat.Store.isTvMode(MainActivity.this);
                }
            } catch (Throwable ignored) {}
            return isPhysicalTv();
        }

        @JavascriptInterface
        public boolean isPhysicalTv() {
            return com.almezo.servers.nat.BaseActivity.isTvDevice(MainActivity.this);
        }

        @JavascriptInterface
        public void playNativeVideo(String videoUrl, String title, String posterUrl) {
            playNativeVideo(videoUrl, title, posterUrl, false, isTvDevice());
        }

        @JavascriptInterface
        public void playNativeVideo(String videoUrl, String title, String posterUrl, boolean isLive) {
            playNativeVideo(videoUrl, title, posterUrl, isLive, isTvDevice());
        }

        @JavascriptInterface
        public void playNativeVideo(String videoUrl, String title, String posterUrl, boolean isLive, boolean isTv) {
            if (videoUrl == null || videoUrl.trim().isEmpty()) return;
            final boolean finalIsTv = isTv || isTvDevice();
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(MainActivity.this, PlayerActivity.class);
                    intent.putExtra("videoUrl", videoUrl.trim());
                    intent.putExtra("title", title != null ? title : "ALmEz0 Video");
                    intent.putExtra("posterUrl", posterUrl != null ? posterUrl : "");
                    intent.putExtra("isLive", isLive);
                    intent.putExtra("isTv", finalIsTv);
                    startActivity(intent);
                } catch (Throwable t) {
                    android.util.Log.e("MainActivity", "Failed to launch PlayerActivity", t);
                }
            });
        }

        /**
         * اشتراك الجهاز في موضوع خاص بالعميل (u_UID) ليستقبل إشعاراته الشخصية، مثل تنبيه قرب
         * انتهاء اشتراكه، حتى والتطبيق مغلق. يُستدعى من الموقع عند تسجيل الدخول والخروج.
         */
        @JavascriptInterface
        public void setUserTopic(String uid, boolean subscribe) {
            try {
                if (uid == null || !uid.matches("[A-Za-z0-9]{6,64}")) return;
                String topic = "u_" + uid;
                android.content.SharedPreferences sp = getSharedPreferences("almezo_user_topic", MODE_PRIVATE);
                if (subscribe) {
                    sp.edit().putString("active_uid", uid).apply();
                    com.google.firebase.messaging.FirebaseMessaging.getInstance().subscribeToTopic(topic);
                } else {
                    sp.edit().remove("active_uid").apply();
                    com.google.firebase.messaging.FirebaseMessaging.getInstance().unsubscribeFromTopic(topic);
                }
            } catch (Throwable t) {
                android.util.Log.w("MainActivity", "setUserTopic failed", t);
            }
        }

        /**
         * جلسة Firebase لحساب الموقع (رمز التحديث)، يرسلها firebase-config.js عند معرفة المستخدم المسجّل،
         * ليتصل بها مساعد الميزو في المشغل الأصلي بدالة الذكاء الاصطناعي الآمنة.
         */
        @JavascriptInterface
        public void setFirebaseSession(String refreshToken) {
            com.almezo.servers.nat.AiClient.saveRefreshToken(MainActivity.this, refreshToken);
        }

        /** خروج المستخدم أو انتهاء جلسته في الموقع: تُمسح جلسة المساعد في المشغل الأصلي.
         *  رقم الدخول للمجرّبين ما يتمسحش هنا (الانقطاع العابر كان يمسحه فصندوق التحديث التجريبي ما يطلعش
         *  في المشغل بالنقالات)؛ الخروج الصريح يمسحه بـ setSiteLogin("") من firebase-config.js. */
        @JavascriptInterface
        public void clearFirebaseSession() {
            com.almezo.servers.nat.AiClient.clearSession(MainActivity.this);
        }

        /** رقم الدخول للموقع (أرقام فقط): يميّز أجهزة المجرّبين في صندوق التحديث الأصلي (UpdateDialog). */
        @JavascriptInterface
        public void setSiteLogin(String login) {
            com.almezo.servers.nat.UpdateDialog.saveSiteLogin(MainActivity.this, login);
        }

        /**
         * يفتح مشغل الميزو الأصلي بدل player.html داخل WebView.
         * @param migrationJson بيانات مشغل الويب (الحسابات، المفضلة، متابعة المشاهدة) لنقلها أول مرة
         */
        @JavascriptInterface
        public void openNativePlayer(String migrationJson) {
            runOnUiThread(() -> {
                try {
                    com.almezo.servers.nat.Migration.importFromWeb(MainActivity.this, migrationJson);
                    // الصفحة خلف المشغل تُفرَّغ عند إخفائها (onStop) لتوفير الذاكرة
                    nativePlayerOpened = true;
                    // المقدمة الافتتاحية ثم المشغل (مع تحديث إجباري للباقات عند كل فتح من البرنامج)
                    Intent intent = new Intent(MainActivity.this, com.almezo.servers.nat.IntroActivity.class);
                    startActivity(intent);
                } catch (Throwable t) {
                    android.util.Log.e("MainActivity", "Failed to open native player", t);
                }
            });
        }

        /**
         * إشعار مدير من صفحة الويب بمعرّفه: يُسجَّل معروضاً في نفس سجل الفحص الأصلي
         * (BroadcastNotifier)، فلا يظهر الإشعار مرتين في الشريط إن وصل من الطريقين.
         */
        @JavascriptInterface
        public void showBroadcastNotification(String id, String ts, String title, String message, String actionUrl) {
            long t = 0;
            try { t = Long.parseLong(ts); } catch (Exception ignored) { }
            // تسجيل الإشعار كمرئي في السجل الأصلي لمنع ظهوره في الخلفية، دون إظهاره في شريط النظام
            com.almezo.servers.nat.BroadcastNotifier.markSeen(MainActivity.this, id, t);
        }

        @JavascriptInterface
        public void showNotification(String title, String message, String actionUrl) {
            if (com.almezo.servers.nat.BroadcastNotifier.isAppForeground()) {
                // المستخدم داخل التطبيق بالفعل والواجهة تعرض البانر الداخلي: لا داعي لتكرار الإشعار في شريط الحالة
                return;
            }
            // نفس قناة وصوت وشكل إشعارات التطبيق (BroadcastNotifier)، والضغط يفتح الرابط فعلاً
            com.almezo.servers.nat.BroadcastNotifier.show(MainActivity.this, null, title, message, actionUrl);
        }

        /*
         * تنزيل تحديث التطبيق (APK) وتثبيته.
         * - لا يُفتح التثبيت إلا إذا اكتمل الملف بحجمه الكامل: كان انقطاع النت يُعدّ اكتمالاً فتظهر
         *   رسالة النظام "حدثت مشكلة أثناء تحليل الحزمة".
         * - الإيقاف يغلق الاتصال (كان يُبقيه معلّقاً فيقطعه السيرفر ويبدأ التنزيل من الصفر)،
         *   والاستئناف وإعادة المحاولة يكملان من حجم الملف الجزئي بطلب Range.
         * - مهلة للاتصال والقراءة بدل التعليق للأبد، وإلغاء، وتثبيت الملف المنزّل دون إعادة تنزيله.
         */
        private volatile boolean isApkDownloadPaused = false;
        private volatile boolean isApkDownloadCancelled = false;
        // يمنع تشغيل خيطي تنزيل متوازيين على نفس الملف
        private volatile boolean isApkDownloadRunning = false;
        private volatile String lastApkUrl = null;
        /** يزيد مع الإلغاء: طلب تنزيل مؤجَّل من قبل الإلغاء ما يبداش التنزيل */
        private volatile int apkGen = 0;
        /** أوامر الإيقاف/الاستئناف/الإلغاء تجي من خيط الصفحة، والاستئناف المؤجَّل من خيط ثاني: نفس القفل */
        private final Object apkLock = new Object();
        private volatile long lastApkTotal = 0;
        private android.os.PowerManager.WakeLock apkWakeLock = null;

        private java.io.File apkDir() {
            java.io.File d = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
            return d != null ? d : getFilesDir();
        }

        private java.io.File apkFile() {
            return new java.io.File(apkDir(), "ALmEz0.apk");
        }

        private java.io.File apkPart() {
            return new java.io.File(apkDir(), "ALmEz0.apk.part");
        }

        private void jsUpdate(String js) {
            runOnUiThread(() -> {
                if (bridge != null && bridge.getWebView() != null) bridge.getWebView().evaluateJavascript(js, null);
            });
        }

        @JavascriptInterface
        public void pauseUpdateDownload() {
            synchronized (apkLock) {
                isApkDownloadPaused = true; // الخيط يغلق الاتصال ويخرج
                // استئناف مؤجَّل (الخيط القديم لسه يسكّر اتصاله) ما يبداش بعد هذا الإيقاف (مراجعة GPT الثانية)
                apkGen++;
            }
        }

        @JavascriptInterface
        public void resumeUpdateDownload() {
            if (lastApkUrl != null) startApkDownload(lastApkUrl, false);
        }

        @JavascriptInterface
        public void cancelUpdateDownload() {
            synchronized (apkLock) {
                isApkDownloadCancelled = true;
                apkGen++;
            }
            new Thread(() -> {
                try { Thread.sleep(400); } catch (InterruptedException ignored) { }
                if (!isApkDownloadRunning) apkPart().delete();
            }).start();
        }

        /** يفتح شاشة التثبيت للملف المنزّل (بعد إلغائها أو بعد السماح بالتثبيت من الإعدادات). */
        @JavascriptInterface
        public boolean installDownloadedUpdate() {
            java.io.File f = apkFile();
            if (!f.exists() || f.length() == 0) return false;
            runOnUiThread(() -> installDownloadedApk(f));
            return true;
        }

        /** «ثبّت يدوياً»: المثبّت العادي للملف المنزّل (إن لم تظهر شاشة التثبيت أو فشل التثبيت). */
        @JavascriptInterface
        public boolean installUpdateManually() {
            return com.almezo.servers.nat.ApkInstaller.installManually(MainActivity.this, apkFile());
        }

        /** بعد فتح البرنامج: {"updated":true,"version":"x"} إن ثُبّت التحديث الذي بدأه (مرة واحدة)، وإلا "". */
        @JavascriptInterface
        public String takeUpdateResult() {
            org.json.JSONObject o = com.almezo.servers.nat.ApkInstaller.takeResult(MainActivity.this);
            return o == null ? "" : o.toString();
        }

        /** صندوق «تم تحديث الميزو بنجاح» يعرضه المشغل الأصلي (UpdateDialog.showUpdatedIfNeeded): الصفحة لا تكرره. */
        @JavascriptInterface
        public boolean showsUpdateNotice() {
            return true;
        }

        @JavascriptInterface
        public void downloadAndInstallApk(String apkUrl) {
            if (apkUrl == null || apkUrl.trim().isEmpty()) return;
            // يُقبل فقط رابط إصدارات الميزو في GitHub: الصفحة لا تستطيع تنزيل APK من أي مكان آخر
            if (!isTrustedApkUrl(apkUrl.trim())) {
                android.util.Log.w("MainActivity", "Rejected untrusted update URL");
                return;
            }
            // نعرفوا لو العميل خرج من البرنامج أثناء التنزيل (شاشة التثبيت تستنى رجوعه)
            runOnUiThread(() -> com.almezo.servers.nat.ApkInstaller.watch(MainActivity.this));
            startApkDownload(apkUrl.trim(), true);
        }

        private boolean isTrustedApkUrl(String url) {
            try {
                android.net.Uri u = android.net.Uri.parse(url);
                String path = u.getPath() == null ? "" : u.getPath();
                return "https".equalsIgnoreCase(u.getScheme())
                        && "github.com".equalsIgnoreCase(u.getHost())
                        && path.toLowerCase(java.util.Locale.ROOT).startsWith("/almezo/almez0-downloads/releases/")
                        && !path.contains("..");
            } catch (Exception e) {
                return false;
            }
        }

        private void startApkDownload(String apkUrl, boolean fresh) {
            startApkDownload(apkUrl, fresh, -1);
        }

        /** expectGen: طلب مؤجَّل يبدا بس لو ما صارش إيقاف أو إلغاء من وقتها (-1 = طلب من العميل الآن). */
        private void startApkDownload(String apkUrl, boolean fresh, int expectGen) {
          synchronized (apkLock) {
            if (expectGen != -1 && expectGen != apkGen) return; // العميل وقّف أو لغى في الأثناء
            if (isApkDownloadRunning) {
                // خيط سابق ما زال يُغلق اتصاله بعد الإيقاف أو الإلغاء: نعيد المحاولة بعد لحظة
                // (كان بعد الإلغاء يتجاهل التنزيل الجديد، والصندوق يستنى تنزيل ما بداش)
                if (isApkDownloadPaused || isApkDownloadCancelled) {
                    final int g = apkGen;
                    new Thread(() -> {
                        try { Thread.sleep(500); } catch (InterruptedException ignored) { }
                        startApkDownload(apkUrl, fresh, g); // العميل وقّف أو لغى في الأثناء: لا (الفحص داخل القفل)
                    }).start();
                }
                return;
            }
            isApkDownloadRunning = true;
            isApkDownloadPaused = false;
            isApkDownloadCancelled = false;
            lastApkUrl = apkUrl;
            if (fresh) {
                apkPart().delete();
                apkFile().delete();
                lastApkTotal = 0;
            }
          }

            new Thread(() -> {
                try {
                    try {
                        android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                        if (pm != null) {
                            if (apkWakeLock != null && apkWakeLock.isHeld()) apkWakeLock.release();
                            apkWakeLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "ALmEz0:UpdateDownload");
                            apkWakeLock.acquire(20 * 60 * 1000L);
                        }
                    } catch (Throwable ignored) { }

                    // انقطاع لحظي: نكمّلوا وحدنا من حيث وقف (حتى 5 مرات) قبل ما نطلّعوا «انقطع التنزيل»
                    java.io.File apk = null;
                    for (int tries = 0; ; tries++) {
                        try {
                            apk = fetchApkOnce(apkUrl);
                            break;
                        } catch (Throwable t) {
                            android.util.Log.w("MainActivity", "APK download try " + tries + " failed", t);
                            if (isApkDownloadPaused || isApkDownloadCancelled) return;
                            if (com.almezo.servers.nat.UpdateDialog.noSpace(t)) throw t; // إعادة المحاولة ما تفيدش
                            if (tries >= APK_AUTO_RESUME_MS.length) throw t;
                            // انتظار على دفعات: الإيقاف أو الإلغاء يوقفه على طول
                            for (long w = 0; w < APK_AUTO_RESUME_MS[tries] && !isApkDownloadPaused && !isApkDownloadCancelled; w += 250) Thread.sleep(250);
                            if (isApkDownloadPaused || isApkDownloadCancelled) return;
                        }
                    }
                    if (apk == null) return; // إيقاف مؤقت أو إلغاء

                    final long finalBytes = apk.length();
                    final java.io.File done = apk;
                    jsUpdate("if (typeof window.onAndroidUpdateProgress === 'function') window.onAndroidUpdateProgress({ percent: 100, downloadedBytes: " + finalBytes + ", totalBytes: " + finalBytes + " });"
                            + "if (typeof window.onAndroidUpdateComplete === 'function') window.onAndroidUpdateComplete();");
                    runOnUiThread(() -> installDownloadedApk(done));

                } catch (Throwable t) {
                    android.util.Log.e("MainActivity", "APK download failed", t);
                    if (isApkDownloadPaused || isApkDownloadCancelled) return;
                    final String msg = com.almezo.servers.nat.UpdateDialog.noSpace(t) ? "NOSPACE"
                            : t.getMessage() != null ? t.getMessage() : "Download error";
                    // quote: رسالة خطأ فيها سطر جديد (أخطاء الشهادات مثلاً) كانت تكسر الكود والصندوق يقعد معلّق
                    jsUpdate("if (typeof window.onAndroidUpdateError === 'function') window.onAndroidUpdateError("
                            + org.json.JSONObject.quote(msg) + ");");
                } finally {
                    isApkDownloadRunning = false;
                    try {
                        if (apkWakeLock != null && apkWakeLock.isHeld()) {
                            apkWakeLock.release();
                            apkWakeLock = null;
                        }
                    } catch (Throwable ignored) { }
                }
            }).start();
        }

        private final long[] APK_AUTO_RESUME_MS = {2000, 4000, 8000, 15000, 30000};

        /** محاولة وحدة تكمل الملف الجزئي: ترجع الملف الكامل، أو null لو العميل وقّف/لغى. */
        private java.io.File fetchApkOnce(String apkUrl) throws Exception {
            java.net.HttpURLConnection conn = null;
            try {
                for (int restart = 0; ; restart++) {
                    java.io.File part = apkPart();
                    long have = part.exists() ? part.length() : 0;

                    String currentUrl = apkUrl;
                    int code = -1;
                    for (int redirects = 0; redirects < 8; redirects++) {
                        conn = (java.net.HttpURLConnection) new java.net.URL(currentUrl).openConnection();
                        conn.setRequestProperty("User-Agent", "ALmEz0-Android-App");
                        conn.setRequestProperty("Accept-Encoding", "identity");
                        if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(30000);
                        code = conn.getResponseCode();
                        if (code >= 300 && code < 400) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (loc == null || loc.isEmpty()) throw new java.io.IOException("redirect without location");
                            currentUrl = new java.net.URL(new java.net.URL(currentUrl), loc).toString();
                            continue;
                        }
                        break;
                    }
                    if (conn == null) throw new java.io.IOException("too many redirects");
                    if (code == 416) {
                        // الجزء المحفوظ مكتمل أو أكبر من الملف: كان يرجع نفس الخطأ مع كل «إعادة المحاولة»
                        part.delete();
                        throw new java.io.IOException("HTTP 416");
                    }

                    long total;
                    boolean append;
                    if (code == java.net.HttpURLConnection.HTTP_PARTIAL && have > 0) {
                        String range = conn.getHeaderField("Content-Range");
                        long t = have + conn.getContentLengthLong();
                        if (range != null && range.lastIndexOf('/') >= 0) {
                            try { t = Long.parseLong(range.substring(range.lastIndexOf('/') + 1).trim()); } catch (Exception ignored) { }
                        }
                        if (com.almezo.servers.nat.UpdateDialog.rangeStart(range) != have) {
                            // السيرفر بعث من مكان غير اللي طلبناه: نكمّلوا عليه يخرب الملف. من الصفر
                            part.delete();
                            throw new java.io.IOException("range mismatch");
                        }
                        if (lastApkTotal > 0 && t != lastApkTotal && restart == 0) {
                            // الملف الجزئي من إصدار آخر: من الصفر
                            conn.disconnect();
                            conn = null;
                            part.delete();
                            lastApkTotal = 0;
                            continue;
                        }
                        total = t;
                        append = true;
                    } else if (code == java.net.HttpURLConnection.HTTP_OK) {
                        total = conn.getContentLengthLong();
                        // التنزيل يبدا من الصفر (أول مرة، أو السيرفر ما يكمّلش من النص، أو الجزء انمسح):
                        // النسبة في الصندوق لازم ترجع، كانت تقعد على القديمة (مثلاً 100% والتنزيل الجديد 2%)
                        jsUpdate("if (typeof window.onAndroidUpdateRestart === 'function') window.onAndroidUpdateRestart();");
                        have = 0;
                        append = false;
                        // الجزء القديم ما ينفعش: مساحته ترجع قبل فحص المساحة
                        part.delete();
                    } else {
                        throw new java.io.IOException("HTTP error: " + code);
                    }
                    lastApkTotal = total;
                    com.almezo.servers.nat.UpdateDialog.ensureSpace(part.getParentFile(), total > 0 ? total - have : 0);

                    try (java.io.InputStream in = conn.getInputStream();
                         java.io.FileOutputStream out = new java.io.FileOutputStream(part, append)) {
                        byte[] buffer = new byte[32768];
                        int len;
                        long lastReportTime = 0;
                        while ((len = in.read(buffer)) != -1) {
                            out.write(buffer, 0, len);
                            have += len;
                            long now = System.currentTimeMillis();
                            if (now - lastReportTime > 250) {
                                lastReportTime = now;
                                int pct = total > 0 ? (int) ((have * 100) / total) : -1;
                                jsUpdate("if (typeof window.onAndroidUpdateProgress === 'function') window.onAndroidUpdateProgress({ percent: " + pct + ", downloadedBytes: " + have + ", totalBytes: " + total + " });");
                            }
                            if (isApkDownloadPaused || isApkDownloadCancelled) break;
                        }
                    }

                    if (isApkDownloadCancelled) {
                        part.delete();
                        return null;
                    }
                    if (isApkDownloadPaused) return null; // الاستئناف يكمل من حجم الملف الجزئي

                    if (total > 0 && part.length() < total) throw new java.io.IOException("incomplete");

                    java.io.File apk = apkFile();
                    apk.delete();
                    if (!part.renameTo(apk)) throw new java.io.IOException("save failed");
                    return apk;
                }
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) { }
                }
            }
        }

        private void installDownloadedApk(java.io.File apkFile) {
            try {
                if (apkFile == null || !apkFile.exists()) {
                    // الملف اختفى بين نهاية التنزيل والتثبيت: الصندوق كان يقعد على 100% بلا أي زر.
                    // نص «ناقص أو خربان»: الصفحة تنزّله من جديد وحدها مرة وحدة
                    jsUpdate("if (typeof window.onAndroidInstallState === 'function') window.onAndroidInstallState('redownload',"
                            + org.json.JSONObject.quote(com.almezo.servers.nat.ApkInstaller.REDOWNLOAD_TEXT) + ");");
                    return;
                }
                // التثبيت بجلسة PackageInstaller: الاسم والشعار صحيحان بدل com.almezo.servers وأيقونة أندرويد.
                // كل تغيّر في حالة التثبيت يصل لصندوق التحديث في الصفحة (onAndroidInstallState).
                com.almezo.servers.nat.ApkInstaller.install(MainActivity.this, apkFile, (state, text) ->
                        jsUpdate("if (typeof window.onAndroidInstallState === 'function') window.onAndroidInstallState("
                                + org.json.JSONObject.quote(state) + "," + org.json.JSONObject.quote(text) + ");"));
            } catch (Throwable t) {
                android.util.Log.e("MainActivity", "Install APK failed", t);
                jsUpdate("if (typeof window.onAndroidInstallState === 'function') window.onAndroidInstallState('failed',"
                        + org.json.JSONObject.quote("تعذّر تثبيت التحديث. اضغط «ثبّت يدوياً» أو نزّله عبر المتصفح.") + ");");
            }
        }
    }
}
