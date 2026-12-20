package com.almezo.servers.nat;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.ImageButton;
import android.widget.TextView;

import com.almezo.servers.R;

/** يربط الترويسة المشتركة: ساعة حية تتحدث كل دقيقة، وأزرار الترويسة بتأثير التركيز الموحّد. */
public final class NavBar {

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final WeatherPanel weather;
    private final TextView clock;
    private final TextView date;
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            weather.render();
            handler.postDelayed(this, 60100 - System.currentTimeMillis() % 60000);
        }
    };

    public final ImageButton home, accounts, device, profile, logout, back, downloads;

    public NavBar(Activity a) {
        clock = a.findViewById(R.id.nav_clock);
        date = a.findViewById(R.id.nav_date);
        weather = new WeatherPanel(a, clock, date);
        View time = a.findViewById(R.id.nav_time);
        time.setBackground(PlayerPanel.outline(0x12101B25));
        time.setOnClickListener(v -> weather.show());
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
