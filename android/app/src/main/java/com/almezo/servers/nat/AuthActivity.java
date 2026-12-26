package com.almezo.servers.nat;

import android.content.Intent;
import android.os.Bundle;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.Nullable;

import com.almezo.servers.R;

import org.json.JSONObject;

/**
 * نقطة دخول المشغل الأصلي: كود السيرفر ثم اسم المستخدم وكلمة المرور، بنفس منطق
 * handleServerCode و handleLogin في مشغل الويب. إن وُجد حساب نشط محفوظ يُفتح لوحة التحكم مباشرة.
 */
public class AuthActivity extends BaseActivity {

    /** شاشة عابرة: إشعار فيلم/مسلسل ينتظر شاشة المشغل التالية (بعد الدخول). */
    @Override protected boolean opensContentLinks() { return false; }


    public static final String EXTRA_ADD_ACCOUNT = "add_account";

    private Store store;
    private Servers.Server server;
    private View stepCode, stepLogin;
    /** إضافة حساب من نافذة الحسابات: الشاشة فوق لوحة المشغل، فالرجوع يعود إليها لا يغلق البرنامج. */
    private boolean addingAccount = false;
    private EditText code, user, pass;
    private ImageView logo;
    private TextView title;
    private ProgressBar progress;
    private boolean passVisible = false;

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new Store(this);
        // أحدث هوستات السيرفرات من المدير قبل إدخال الكود (مرة في الدقيقة على الأكثر)
        Servers.refresh(this, 60L * 1000, null);

        addingAccount = getIntent().getBooleanExtra(EXTRA_ADD_ACCOUNT, false);
        if (!addingAccount && store.active() != null) {
            // حساب محفوظ ونشط: فتح عادي، لا تبديل، فلا نفرض تحديثاً إن كانت الباقات حديثة
            openDashboard(false);
            return;
        }

        setContentView(R.layout.nat_activity_auth);
        ThemeGallery.apply(this);
        stepCode = findViewById(R.id.auth_step_code);
        stepLogin = findViewById(R.id.auth_step_login);
        code = findViewById(R.id.auth_code);
        user = findViewById(R.id.auth_user);
        pass = findViewById(R.id.auth_pass);
        // لوحة المفاتيح لا تُفتح بمرور تركيز الريموت على الحقول، بل بضغط المستخدم عليها
        Ui.keyboardOnPressOnly(code);
        Ui.keyboardOnPressOnly(user);
        Ui.keyboardOnPressOnly(pass);
        logo = findViewById(R.id.auth_logo);
        title = findViewById(R.id.auth_title);
        progress = findViewById(R.id.auth_progress);

        Button connect = findViewById(R.id.auth_btn_connect);
        Button login = findViewById(R.id.auth_btn_login);
        ImageButton back = findViewById(R.id.auth_btn_back);
        ImageButton toggle = findViewById(R.id.auth_toggle_pass);

        applyFocusScale(connect, 1.03f);
        applyFocusScale(login, 1.03f);
        applyFocusScale(back, 1.1f);
        applyFocusScale(toggle, 1.1f);

        connect.setOnClickListener(v -> handleServerCode());
        login.setOnClickListener(v -> handleLogin());
        // الزر للرجوع من خطوة الدخول لخطوة الكود فقط (مخفي في خطوة الكود: لا صفحة رئيسية للموقع)
        back.setOnClickListener(v -> {
            if (stepLogin.getVisibility() == View.VISIBLE) showCodeStep();
            else if (addingAccount) finish();
            else IntroActivity.showHome(this); // زر الهوم: يفتح الموقع للتصفح
        });
        toggle.setOnClickListener(v -> {
            passVisible = !passVisible;
            pass.setInputType(InputType.TYPE_CLASS_TEXT | (passVisible
                    ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                    : InputType.TYPE_TEXT_VARIATION_PASSWORD));
            pass.setSelection(pass.getText().length());
            toggle.setImageResource(passVisible ? R.drawable.fa_eye_slash : R.drawable.fa_eye);
        });

        code.setOnEditorActionListener((v, actionId, e) -> {
            if (actionId == EditorInfo.IME_ACTION_GO || isEnter(e)) { handleServerCode(); return true; }
            return false;
        });
        user.setOnEditorActionListener((v, actionId, e) -> {
            if (actionId == EditorInfo.IME_ACTION_NEXT || isEnter(e)) { pass.requestFocus(); return true; }
            return false;
        });
        pass.setOnEditorActionListener((v, actionId, e) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE || isEnter(e)) { handleLogin(); return true; }
            return false;
        });

        View btnSaved = findViewById(R.id.auth_btn_saved_accounts);
        View btnDevice = findViewById(R.id.auth_btn_device);
        TextView badge = findViewById(R.id.auth_saved_badge);
        View sCall = findViewById(R.id.auth_social_call);
        View sFb = findViewById(R.id.auth_social_fb);
        View sWa = findViewById(R.id.auth_social_wa);

        for (View v : new View[]{btnSaved, btnDevice, sCall, sFb, sWa}) {
            if (v != null) applyFocusScale(v, 1.12f);
        }

        if (btnSaved != null) btnSaved.setOnClickListener(v -> AccountsDialog.show(this));
        if (btnDevice instanceof ImageButton) ((ImageButton) btnDevice).setImageResource(R.drawable.mz_palette);
        if (btnDevice != null) btnDevice.setOnClickListener(v -> ThemeGallery.open(this));

        View btnVpn = findViewById(R.id.auth_btn_vpn);
        applyFocusScale(btnVpn, 1.08f);
        vpnUnbind = VpnDialog.bind(this, btnVpn, findViewById(R.id.auth_vpn_icon), 0xFFCBD5E1);

        if (sCall != null) sCall.setOnClickListener(v -> openUrl("tel:0945772649"));
        if (sFb != null) sFb.setOnClickListener(v -> openUrl("https://facebook.com/ALMEZ0SERVERS"));
        if (sWa != null) sWa.setOnClickListener(v -> openUrl("https://wa.me/218945772649"));

        int savedCount = store.accounts().size();
        if (badge != null) {
            badge.setText(String.valueOf(savedCount));
            badge.setVisibility(savedCount > 0 ? View.VISIBLE : View.GONE);
        }

        String lastCode = store.getString("last_server_code", "");
        if (!lastCode.isEmpty()) code.setText(lastCode);
        showCodeStep();
    }

    /** الرجوع: من خطوة الدخول إلى خطوة الكود، ومن خطوة الكود إلى شاشة البداية (المشغل أو المتجر). */
    @Override
    public void onBackPressed() {
        if (stepLogin != null && stepLogin.getVisibility() == View.VISIBLE) {
            showCodeStep();
            return;
        }
        if (addingAccount) {
            finish();
            return;
        }
        backToStart();
    }

    private void openUrl(String url) {
        try {
            startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url)));
        } catch (Exception ignored) { }
    }

    private static boolean isEnter(KeyEvent e) {
        return e != null && e.getAction() == KeyEvent.ACTION_DOWN && e.getKeyCode() == KeyEvent.KEYCODE_ENTER;
    }

    private void setBackButton(int icon, String description) {
        ImageButton back = findViewById(R.id.auth_btn_back);
        if (back == null) return;
        // icon=0: لا زر (خطوة الكود هي الشاشة الأولى للبرنامج، ولا صفحة رئيسية للموقع يرجع إليها)
        back.setVisibility(icon == 0 ? View.GONE : View.VISIBLE);
        if (icon == 0) return;
        back.setImageResource(icon);
        back.setContentDescription(description);
        // زر المتجر أبيض، وسهم الرجوع يبقى أخضر
        boolean store = icon == R.drawable.fa_cart_shopping;
        back.setBackgroundResource(store ? R.drawable.nat_btn_store_circle : R.drawable.nat_btn_back_circle);
        androidx.core.widget.ImageViewCompat.setImageTintList(back, android.content.res.ColorStateList.valueOf(
                store ? 0xFFFFFFFF : getResources().getColor(R.color.nat_nav_home)));
    }

    private void showCodeStep() {
        stepLogin.setVisibility(View.GONE);
        stepCode.setVisibility(View.VISIBLE);
        // خطوة الكود هي أولى شاشات المشغل: زر المتجر يفتح الموقع للتصفح. عند إضافة حساب من لوحة المشغل
        // يبقى سهم الرجوع إليها.
        if (addingAccount) setBackButton(R.drawable.fa_arrow_right, "الرجوع للمشغل");
        else setBackButton(R.drawable.fa_cart_shopping, "المتجر");
        logo.setImageResource(R.drawable.almezo_logo);
        title.setText("مشغل الميزو - ALmEz0");
        // لا نفتح لوحة المفاتيح تلقائياً: التركيز على الزر، والحقل يُفتح عند اختيار المستخدم له
        findViewById(R.id.auth_btn_connect).requestFocus();
    }

    private void showLoginStep() {
        stepCode.setVisibility(View.GONE);
        stepLogin.setVisibility(View.VISIBLE);
        setBackButton(R.drawable.fa_arrow_right, "الرجوع لكود السيرفر");
        logo.setImageResource(server.logoRes);
        title.setText(server.name);
        // التركيز على زر الدخول لا على حقل الاسم، فلا تقفز لوحة المفاتيح فور ظهور الشاشة
        findViewById(R.id.auth_btn_login).requestFocus();
    }

    private void handleServerCode() {
        String c = Servers.normalizeCode(code.getText().toString());
        code.setText(c);
        if (c.isEmpty()) { toast("يرجى إدخال كود السيرفر للمتابعة"); return; }
        Servers.Server s = Servers.find(c);
        if (s == null) { toast("كود السيرفر غير صحيح، يرجى التأكد من الكود والمحاولة مجدداً."); return; }
        server = s;
        store.putString("last_server_code", c);
        KeyboardLift.hide(this);
        showLoginStep();
    }

    private void handleLogin() {
        final String u = user.getText().toString().trim();
        final String p = pass.getText().toString().trim();
        if (u.isEmpty() || p.isEmpty()) { toast("يرجى إدخال اسم المستخدم وكلمة المرور"); return; }
        if (server == null) { showCodeStep(); return; }

        KeyboardLift.hide(this);
        setBusy(true);
        final String typed = server.code;
        Xtream.IO.execute(() -> {
            Servers.Server srv = server;
            JSONObject info = null;
            PlayDoctor.Result why = null;
            for (int i = 0; i < 2; i++) {
                why = null;
                try {
                    info = Xtream.authenticate(srv.host, u, p);
                } catch (Exception e) {
                    why = PlayDoctor.askLogin(this, store, srv.host, u, p);
                    info = why.info;
                }
                if (why == null || info != null || Work.online(this) == false) break;
                // ربما غيّر المدير عنوان هذا السيرفر قبل قليل: نحاول بالجديد قبل أي رسالة
                String old = srv.host;
                Servers.refreshNow(this);
                Servers.Server now = Servers.find(typed);
                if (now == null || now.host.equals(old)) break;
                srv = now;
            }
            final Servers.Server s = srv;
            final JSONObject finalInfo = info;
            final PlayDoctor.Result failed = why;
            ui.post(() -> {
                if (isFinishing()) return;
                setBusy(false);
                if (finalInfo == null && failed != null && !PlayDoctor.WRONG.equals(failed.why)) { showWhy(failed); return; }
                if (finalInfo == null) { toast("بيانات الدخول غير صحيحة، يرجى التحقق من اسم المستخدم وكلمة المرور"); return; }

                Models.Account acc = new Models.Account();
                acc.id = "acc_" + s.code + "_" + u.toLowerCase(java.util.Locale.ROOT);
                acc.serverCode = s.code;
                acc.host = s.host;
                acc.username = u;
                acc.password = p;
                acc.userInfoJson = finalInfo.toString();
                acc.savedAt = System.currentTimeMillis();
                store.saveAndActivate(acc);
                openDashboard(true);
                // نفس شاشة الاتصال بشعار السيرفر بعد نجاح تسجيل الدخول
                IntroActivity.showServer(this, s.code);
            });
        });
    }

    // ---------------------------------------------------------------- لماذا تعذر الدخول؟

    private FailPanel failPanel;
    private Runnable vpnUnbind;

    @Override
    protected void onDestroy() {
        if (vpnUnbind != null) vpnUnbind.run();
        super.onDestroy();
    }

    /** السبب الحقيقي (لا إنترنت، أو السيرفر محجوب عن هذه الشبكة، أو متوقف) بدل «تأكد من الاتصال أو البيانات». */
    private void showWhy(PlayDoctor.Result r) {
        if (failPanel == null) {
            failPanel = new FailPanel(this, (android.view.ViewGroup) findViewById(android.R.id.content), null, new FailPanel.Host() {
                @Override public void retry() { closeWhy(); handleLogin(); }
                @Override public void next() { }
                @Override public void report(String issue, String note) { }
                @Override public void contact(boolean renew) { openUrl("https://wa.me/218945772649"); }
                @Override public void close() { closeWhy(); }
            });
        }
        failPanel.show(r, server == null ? "" : server.name, FailPanel.LOGIN, false, "");
        failPanel.focus();
    }

    private void closeWhy() {
        failPanel.hide();
        findViewById(R.id.auth_btn_login).requestFocus();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (failPanel != null && failPanel.visible()) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && failPanel.key(event.getKeyCode())) return true;
            int k = event.getKeyCode();
            // رفع الزر نفسه لا يصل إلى الحقول خلف اللوحة
            if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER || Fx.directionOf(k) != 0) return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void setBusy(boolean busy) {
        progress.setVisibility(busy ? View.VISIBLE : View.GONE);
        findViewById(R.id.auth_btn_login).setEnabled(!busy);
        findViewById(R.id.auth_btn_connect).setEnabled(!busy);
    }

    private void openDashboard(boolean accountChanged) {
        Intent i = new Intent(this, DashboardActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        // الدخول بحساب جديد = محتوى مختلف كلياً: تحديث إجباري دائماً.
        // أما الفتح بحساب محفوظ فيُمرَّر كفتح عادي، ولوحة التحكم تقرر حسب عمر الكاش.
        if (accountChanged) i.putExtra(DashboardActivity.EXTRA_ACCOUNT_CHANGED, true);
        i.putExtra(DashboardActivity.EXTRA_FRESH_OPEN,
                getIntent().getBooleanExtra(DashboardActivity.EXTRA_FRESH_OPEN, false));
        startActivity(i);
        finish();
    }
}
