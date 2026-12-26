package com.almezo.servers.nat;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.ImageButton;
import android.widget.TextView;

import androidx.annotation.Nullable;

import com.almezo.servers.R;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * شاشة الملف الشخصي ومعلومات الحساب (#profile-screen):
 * مطابقة 100% لتصميم الويب الأصلي ببطاقة المعلومات الزجاجية وشارة "متصل" والفوتر الاجتماعي.
 */
public class ProfileActivity extends BaseActivity {

    private NavBar nav;
    private Models.Account acc;

    private TextView tvUsername, tvStatus, tvServer, tvType, tvMaxConn, tvActiveConn, tvCreatedAt, tvExpAt;

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        acc = new Store(this).active();
        if (acc == null) { finish(); return; }

        setContentView(R.layout.nat_activity_profile);
        nav = new NavBar(this).backOnly(this);
        nav.device.setVisibility(View.VISIBLE);
        nav.device.setContentDescription("نمط الجهاز ونظام التحكم");
        nav.device.setImageResource(DeviceModeDialog.iconFor(this));
        nav.device.setOnClickListener(v -> DeviceModeDialog.show(this));

        tvUsername = findViewById(R.id.prof_username);
        tvStatus = findViewById(R.id.prof_status);
        tvServer = findViewById(R.id.prof_server);
        tvType = findViewById(R.id.prof_type);
        tvMaxConn = findViewById(R.id.prof_max_conn);
        tvActiveConn = findViewById(R.id.prof_active_conn);
        tvCreatedAt = findViewById(R.id.prof_created_at);
        tvExpAt = findViewById(R.id.prof_exp_at);

        ImageButton sCall = findViewById(R.id.prof_social_call);
        ImageButton sFb = findViewById(R.id.prof_social_fb);
        ImageButton sWa = findViewById(R.id.prof_social_wa);

        for (View v : new View[]{sCall, sFb, sWa}) {
            if (v != null) applyFocusScale(v, 1.12f);
        }

        if (sCall != null) sCall.setOnClickListener(v -> openUrl("tel:0945772649"));
        if (sFb != null) sFb.setOnClickListener(v -> openUrl("https://facebook.com/ALMEZ0SERVERS"));
        if (sWa != null) sWa.setOnClickListener(v -> openUrl("https://wa.me/218945772649"));

        // «إعادة جولة المشغل»: نرجعو للرئيسية والجولة تبدا من أولها
        View replay = findViewById(R.id.prof_replay_tour);
        if (replay != null) {
            applyFocusScale(replay, 1.06f);
            replay.setOnClickListener(v -> { PlayerTour.requestReplay(this); finish(); });
        }
        // «صفوف شاشة التلفزيون»: مفاتيح «كمّل المشاهدة» و«جديد الميزو» و«مباريات اليوم» (أندرويد TV 8+ بس)
        View tvRows = findViewById(R.id.prof_tv_rows);
        if (tvRows != null && TvHome.supported(this)) {
            tvRows.setVisibility(View.VISIBLE);
            applyFocusScale(tvRows, 1.06f);
            tvRows.setOnClickListener(v -> TvHome.showSettings(this));
        }

        render(parse(acc.userInfoJson));
        // أول قراءة حيّة تبدأ من onResume مع حلقة التحديث، فلا حاجة لطلب إضافي هنا.
    }

    /**
     * عدد الاتصالات النشطة يتغيّر لحظياً حين يفتح جهاز آخر نفس الحساب، فنعيد سؤال السيرفر كل
     * دقيقة ما دامت الشاشة ظاهرة. كانت كل 10 ثوانٍ، وهي 6 طلبات في الدقيقة قد تُحسب إساءة.
     */
    private static final long REFRESH_MS = 60_000L;

    private final Runnable refreshLoop = new Runnable() {
        @Override
        public void run() {
            if (!PanelGuard.resting(acc.host)) fetchAccountInfo();
            ui.postDelayed(this, REFRESH_MS);
        }
    };

    private void fetchAccountInfo() {
        Xtream.IO.execute(() -> {
            try {
                JSONObject fresh = new Xtream(this, acc).accountInfo().optJSONObject("user_info");
                // auth=0: السيرفر لم يتعرف على الحساب، ورده ليس بيانات اشتراك. كان يُحفظ فوق السليم وتظهر الحالة «متصل»
                if (fresh != null && fresh.optInt("auth", 1) == 0) {
                    ui.post(() -> {
                        if (isFinishing() || tvStatus == null) return;
                        tvStatus.setText("غير معروف للسيرفر");
                        tvStatus.setTextColor(0xFFE50914);
                        if (tvType != null) { tvType.setText("حساب غير نشط"); tvType.setTextColor(0xFFE50914); }
                    });
                } else if (fresh != null) {
                    // التاريخ المحفوظ يُحدَّث (تجديد أو إيقاف): يعتمد عليه شريط قرب الانتهاء وصفحة مستخدمي المشغل
                    new Store(ProfileActivity.this).updateUserInfo(acc.id, fresh.toString());
                    ui.post(() -> { if (!isFinishing()) render(fresh); });
                }
            } catch (Exception ignored) { }
        });
    }

    private void openUrl(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) { }
    }

    private static JSONObject parse(String s) {
        try { return new JSONObject(s == null ? "{}" : s); } catch (Exception e) { return new JSONObject(); }
    }

    private void render(JSONObject u) {
        Servers.Server s = Servers.find(acc.serverCode);
        if (tvServer != null) tvServer.setText(s != null ? s.name : acc.serverCode);

        String username = u.optString("username", acc.username);
        if (tvUsername != null) tvUsername.setText(username != null && !username.isEmpty() ? username : "--");

        // نفس كلمات renderProfileFields في splayer.js. حساب منتهٍ كان يظهر «Expired» وتحته «حساب نشط ✓»
        String status = u.optString("status", "Active").trim();
        if (status.isEmpty() || "null".equals(status)) status = "Active";
        boolean isActive = "Active".equalsIgnoreCase(status);
        boolean isExpired = "Expired".equalsIgnoreCase(status);
        if (tvStatus != null) {
            tvStatus.setText(isActive ? "متصل" : isExpired ? "منتهي" : "Banned".equalsIgnoreCase(status) ? "محظور"
                    : "Disabled".equalsIgnoreCase(status) ? "موقوف" : status);
            tvStatus.setTextColor(isActive ? 0xFF22C55E : 0xFFE50914);
        }

        boolean isTrial = "1".equals(u.optString("is_trial", "0"));
        if (tvType != null) {
            tvType.setText(isExpired ? "حساب منتهي الصلاحية" : !isActive ? "حساب غير نشط" : isTrial ? "حساب تجريبي" : "حساب نشط ✓");
            tvType.setTextColor(!isActive ? 0xFFE50914 : isTrial ? 0xFFF59E0B : 0xFF22C55E);
        }

        if (tvMaxConn != null) tvMaxConn.setText(u.optString("max_connections", "1"));
        if (tvActiveConn != null) {
            // الرقم الحقيقي من السيرفر بلا حدّ أدنى مصطنع: 0 حين لا يشغّل أحد شيئاً، ويصير 1
            // عند فتح بث على جهاز، و2 عند جهازين، وهكذا — فيكشف مشاركة الحساب بين الأجهزة.
            // كان يُفرض الحد الأدنى 1 فيظهر 1 دائماً ولا يفرّق بين جهاز وجهازين.
            String act = u.optString("active_cons", "");
            if (act.isEmpty()) act = u.optString("active_connections", "");
            int activeVal;
            try {
                activeVal = Math.max(0, Integer.parseInt(act.trim()));
            } catch (Exception e) {
                activeVal = 0;
            }
            tvActiveConn.setText(String.valueOf(activeVal));
        }

        // بلا تاريخ إنشاء: كان يظهر «غير محدود (دائم)» كأنه تاريخ انتهاء
        String created = u.optString("created_at", "").trim();
        if (tvCreatedAt != null) tvCreatedAt.setText(created.isEmpty() || "null".equals(created) || "0".equals(created) ? "غير متوفر" : formatDate(created));
        if (tvExpAt != null) tvExpAt.setText(formatDate(u.optString("exp_date", "")));
    }

    private static String formatDate(String raw) {
        if (raw == null || raw.isEmpty() || "null".equals(raw) || "0".equals(raw)) return "غير محدود (دائم)";
        try {
            long secs = Long.parseLong(raw.trim());
            if (secs <= 0) return "غير محدود (دائم)";
            return new SimpleDateFormat("dd/MM/yyyy", Locale.US).format(new Date(secs > 1e11 ? secs : secs * 1000L));
        } catch (Exception e) {
            return raw;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (nav != null) nav.start();
        if (acc != null) {
            ui.removeCallbacks(refreshLoop);
            ui.post(refreshLoop);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (nav != null) nav.stop();
        ui.removeCallbacks(refreshLoop);
    }
}
