package com.almezo.servers.nat;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.View;

/** Graphics only. Does not change the selected input method, stream or decoder. */
final class DisplayPolicy {
    private static final String AUTO = "auto";
    private static final String LITE = "lite";
    private static final String FULL = "full";
    private static String override;
    private static long slowUntil;
    private static int failures;
    private static long lastSample = -6000;
    private static boolean sampling;

    private static SharedPreferences preferences(Context ctx) {
        return ctx.getSharedPreferences("display_policy", Context.MODE_PRIVATE);
    }

    static boolean lite(Context ctx) {
        if (override == null) {
            SharedPreferences prefs = preferences(ctx);
            slowUntil = prefs.getLong("until", 0);
            override = prefs.getString("mode", AUTO);
        }
        if (LITE.equals(override)) return true;
        if (FULL.equals(override)) return false;
        return BaseActivity.isTvDevice(ctx) || slowUntil > System.currentTimeMillis();
    }

    // No background timer. Inspect only short bursts of UI activity outside playback.
    static void interaction(Activity activity) {
        long now = SystemClock.uptimeMillis();
        if (sampling || now - lastSample < 6000 || lite(activity) || !AUTO.equals(override)) return;
        if (!(activity instanceof DashboardActivity || activity instanceof BrowseActivity ||
              activity instanceof ProfileActivity)) return;
        sampling = true;
        lastSample = now;
        Choreographer clock = Choreographer.getInstance();
        clock.postFrameCallback(new Choreographer.FrameCallback() {
            long previous;
            int count, late;
            @Override public void doFrame(long time) {
                if (!activity.hasWindowFocus() || activity.isFinishing() || !AUTO.equals(override)
                        || (previous != 0 && time - previous > 250_000_000L)) {
                    sampling = false;
                    return;
                }
                if (previous != 0 && time - previous > 48_000_000L) late++;
                previous = time;
                if (++count < 16) {
                    clock.postFrameCallback(this);
                    return;
                }
                sampling = false;
                failures = late >= 6 ? failures + 1 : 0;
                if (failures >= 3) {
                    slowUntil = System.currentTimeMillis() + 86_400_000L;
                    preferences(activity).edit().putLong("until", slowUntil).apply();
                    failures = 0;
                }
            }
        });
    }

    static void installSupport(Activity activity, View brand) {
        if (brand == null) return;
        brand.setFocusable(true);
        brand.setOnClickListener(new View.OnClickListener() {
            int count;
            long last;
            @Override public void onClick(View view) {
                long now = SystemClock.uptimeMillis();
                count = now - last > 1400 ? 1 : count + 1;
                last = now;
                if (count != 5) return;
                count = 0;
                boolean light = lite(activity);
                boolean tv = BaseActivity.isTvDevice(activity);
                String reason = !AUTO.equals(override) ? "اختيار محلي من الدعم" :
                    tv ? "خصائص التلفزيون أو الرسيفر" : light ? "تكرّر بطء حركة الواجهة" : "جهاز لمس أو جهاز عادي";
                String title = "تشخيص الواجهة\n" + (tv ? "شاشة أو رسيفر" : "هاتف أو تابلت") +
                        (light ? " · أداء خفيف" : " · جودة كاملة") + "\n" + reason;
                new AlertDialog.Builder(activity).setTitle(title)
                    .setItems(new String[]{"استعادة الكشف التلقائي", "أداء خفيف", "جودة كاملة"}, (dialog, which) -> {
                        override = new String[]{AUTO, LITE, FULL}[which];
                        failures = 0;
                        slowUntil = 0;
                        preferences(activity).edit().putString("mode", override).remove("until").apply();
                        Ui.toast(activity, lite(activity) ? "أداء خفيف" : "جودة كاملة");
                    }).setNegativeButton("إغلاق", null).show();
            }
        });
    }

    private DisplayPolicy() {}
}
