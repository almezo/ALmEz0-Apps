package com.almezo.servers.nat;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageButton;

import com.almezo.servers.R;

/** يربط الترويسة المشتركة: ساعة حية تتحدث كل دقيقة، وأزرار الترويسة بتأثير التركيز الموحّد. */
public final class NavBar {

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final WeatherPanel weather;
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            weather.render();
            handler.postDelayed(this, 60100 - System.currentTimeMillis() % 60000);
        }
    };

    public final ImageButton home, accounts, device, profile, logout, back, downloads;

    public NavBar(Activity a) {
        weather = new WeatherPanel(a);
        View time = a.findViewById(R.id.nav_time);
        BaseActivity.applyFocusScale(time, 1.03f);
        time.setOnClickListener(v -> weather.show());
        View bar = a.findViewById(R.id.nat_navbar);
        if (bar != null) bar.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> fit(a, time));
        home = a.findViewById(R.id.nav_btn_home);
        accounts = a.findViewById(R.id.nav_btn_accounts);
        device = a.findViewById(R.id.nav_btn_device);
        profile = a.findViewById(R.id.nav_btn_profile);
        logout = a.findViewById(R.id.nav_btn_logout);
        back = a.findViewById(R.id.nav_btn_back);
        downloads = a.findViewById(R.id.nav_btn_downloads);
        for (View v : new View[]{home, accounts, device, profile, logout, back, downloads}) {
            if (v != null) BaseActivity.applyFocusScale(v, 1.12f);
        }
        if (device != null) {
            device.setImageResource(R.drawable.mz_palette);
            device.setOnClickListener(v -> ThemeGallery.open(a));
        }
        ThemeGallery.paintButtons(a); // الكلاسيكي بس: كل زر بلونه القديم
    }

    /** أصغر حجم للساعة مع الصلاة (أقل من هكي الصلاة تختفي أحسن من ساعة صغيرة) */
    private static final float MIN_SCALE = 0.7f;

    /**
     * الساعة في نص الشريط، وبجنبها الطقس والصلاة الجاية: لو ما فيش مكان بين الشعار والأزرار نزحزحوها
     * للجهة الفاضية، ولو برضو ما وسعتش مع الصلاة تصغر شوية (لين MIN_SCALE، شاشات الرسيفر 1920×1080 تحتاج حوالي 0.75)، وإلا الصلاة تختفي
     * (ما تغطيش الأزرار ولا الاسم). يتعاود مع كل تخطيط (العدّاد يتبدل كل دقيقة، الشاشة تدور).
     * التصغير على الغلاف الداخلي nav_time_in، لأن تكبير التركيز (Fx) يحط مقاس الصندوق نفسه.
     */
    private void fit(Activity a, View time) {
        View prayer = a.findViewById(R.id.nav_prayer), inner = a.findViewById(R.id.nav_time_in);
        if (time == null || inner == null || !(time.getParent() instanceof ViewGroup) || time.getWidth() == 0) return;
        ViewGroup bar = (ViewGroup) time.getParent();
        int gap = Math.round(10 * a.getResources().getDisplayMetrics().density);
        int lo = 0, hi = bar.getWidth();
        for (int i = 0; i < bar.getChildCount(); i++) {
            View c = bar.getChildAt(i);
            if (c == time || c.getVisibility() != View.VISIBLE || c.getWidth() == 0) continue;
            if (c.getLeft() + c.getWidth() / 2 < bar.getWidth() / 2) lo = Math.max(lo, c.getRight() + gap);
            else hi = Math.min(hi, c.getLeft() - gap);
        }
        int innerW = inner.getWidth(), pad = time.getPaddingLeft() + time.getPaddingRight(), room = hi - lo;
        boolean shown = prayer != null && prayer.getVisibility() == View.VISIBLE;
        if (prayer != null && weather.prayerWanted) {
            int pw;
            if (shown) pw = prayer.getWidth();
            else {
                prayer.measure(View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
                pw = prayer.getMeasuredWidth();
            }
            int full = innerW - (shown ? pw : 0) + pw; // المحتوى مع الصلاة بالحجم الكامل
            boolean fits = pad + full * MIN_SCALE <= room;
            weather.prayerRoom = fits;
            if (fits != shown) {
                prayer.setVisibility(fits ? View.VISIBLE : View.GONE); // التخطيط الجاي يعاود fit
                return;
            }
        }
        // بدون صلاة: نفس الحجم دايماً (كيف قبل). مع الصلاة: يصغر بس قد ما يلزم.
        // الحساب من المقاس الكامل للمحتوى (innerW ما يتأثرش بالهوامش)، فالنتيجة ثابتة من تخطيط للي بعده
        float s = shown && pad + innerW > room ? Math.max(MIN_SCALE, (room - pad) / (float) innerW) : 1f;
        if (inner.getScaleX() != s) {
            inner.setPivotX(innerW / 2f);
            inner.setPivotY(inner.getHeight() / 2f);
            inner.setScaleX(s);
            inner.setScaleY(s);
        }
        // هوامش سالبة قد اللي صغر: الصندوق نفسه (وإطار التركيز الأبيض) يضيق على المحتوى وما يغطيش زر الرئيسية
        int m = -(int) Math.ceil(innerW * (1 - s) / 2); // للأعلى: الصندوق ما يزيدش ولا بكسل عن المكان
        ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) inner.getLayoutParams();
        if (lp.leftMargin != m || lp.rightMargin != m) {
            lp.setMargins(m, lp.topMargin, m, lp.bottomMargin);
            inner.setLayoutParams(lp); // التخطيط الجاي يعاود fit بالعرض الجديد
            return;
        }
        int w = time.getWidth(), natural = time.getLeft();
        int x = Math.max(lo, Math.min(natural, hi - w));
        float shift = x >= lo && x + w <= hi ? x - natural : 0;
        if (time.getTranslationX() != shift) time.setTranslationX(shift);
    }

    /** وضع الشاشات الداخلية: زر رجوع واحد بدل أزرار لوحة التحكم، كما في ترويسة شاشة البث بالويب. */
    public NavBar backOnly(Activity a) {
        if (home != null) home.setVisibility(View.GONE);
        if (accounts != null) accounts.setVisibility(View.GONE);
        if (device != null) device.setVisibility(View.GONE);
        if (profile != null) profile.setVisibility(View.GONE);
        if (logout != null) logout.setVisibility(View.GONE);
        if (back != null) {
            back.setVisibility(View.VISIBLE);
            back.setOnClickListener(v -> a.finish());
        }
        return this;
    }

    public void start() {
        handler.removeCallbacks(tick);
        weather.start();
        handler.post(tick);
    }

    public void stop() {
        weather.stop();
        handler.removeCallbacks(tick);
    }
}
