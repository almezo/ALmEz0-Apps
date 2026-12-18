package com.almezo.servers.nat;

import android.app.Activity;
import android.os.Build;
import android.view.Display;
import android.view.WindowManager;

/**
 * اختيار وضع الشاشة (أعلى تردد متاح) بدون ما نغيّر دقة الشاشة أبداً.
 *
 * كان الكود يختار «أعلى تردد» من كل أوضاع الشاشة بلا ما يشوف الدقة: في البوكسات (Mi Box S وغيرها)
 * كل الأوضاع 60Hz، فيرجع أول وضع في القائمة، وهو غالباً 480p@60 — فالشاشة تنزل لـ 480p
 * وتسوّد لحظة أول ما تفتح قناة، وترجع 1080p لما تطلع من المشغل. توا: نفس الدقة الحالية دايماً،
 * والتردد بس هو اللي يتبدّل (النقال 120Hz مثلاً)، ولو ما فيش أعلى من الحالي ما نطلبوا شي.
 */
public final class DisplayModes {
    private DisplayModes() { }

    /**
     * فهرس الوضع المطلوب من القائمة، أو -1 = لا تغيير.
     * widths/heights/rates: أوضاع الشاشة المدعومة. curW/curH/curRate: الوضع الحالي.
     */
    public static int pickSameResolution(int[] widths, int[] heights, float[] rates, int curW, int curH, float curRate) {
        int best = -1;
        float bestRate = curRate + 0.5f;  // لازم يكون أعلى من الحالي فعلاً
        for (int i = 0; i < rates.length; i++) {
            if (widths[i] != curW || heights[i] != curH) continue;  // الدقة ما تتغيرش أبداً
            if (rates[i] >= bestRate) {
                best = i;
                bestRate = rates[i];
            }
        }
        return best;
    }

    /**
     * أعلى تردد بنفس دقة الشاشة الحالية (أندرويد 11+، نقال وتابلت بس).
     * التلفاز والبوكس والرسيفر: ما نلمسوش وضع الشاشة أبداً (حتى 50→60Hz يسوّد الشاشة ويهزّ الصورة).
     */
    public static void preferHighRefreshSameResolution(Activity a) {
        if (a == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        if (BaseActivity.isTvDevice(a)) return;
        try {
            Display display = a.getDisplay();
            if (display == null) return;
            Display.Mode cur = display.getMode();
            Display.Mode[] modes = display.getSupportedModes();
            if (cur == null || modes == null || modes.length == 0) return;
            int n = modes.length;
            int[] w = new int[n], h = new int[n];
            float[] r = new float[n];
            for (int i = 0; i < n; i++) {
                w[i] = modes[i].getPhysicalWidth();
                h[i] = modes[i].getPhysicalHeight();
                r[i] = modes[i].getRefreshRate();
            }
            int pick = pickSameResolution(w, h, r, cur.getPhysicalWidth(), cur.getPhysicalHeight(), cur.getRefreshRate());
            if (pick < 0) return;
            WindowManager.LayoutParams p = a.getWindow().getAttributes();
            p.preferredDisplayModeId = modes[pick].getModeId();
            a.getWindow().setAttributes(p);
        } catch (Throwable ignored) { }
    }
}
