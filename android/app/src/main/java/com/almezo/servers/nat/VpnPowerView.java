package com.almezo.servers.nat;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

/** زر تشغيل VPN الدائري: رمادي متوقف، وكهرماني يدور أثناء الاتصال، وأخضر متوهج عند الاتصال، وأحمر عند الانقطاع. */
public final class VpnPowerView extends View {

    private static final int GREY = 0xFF64748B, AMBER = 0xFFFBBF24, GREEN = 0xFF22C55E, RED = 0xFFF87171;

    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF box = new RectF();
    private int state = Vpn.OFF, glowFor;
    private float glowSize;

    public VpnPowerView(Context c, AttributeSet a) {
        super(c, a);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
    }

    void setState(int s) {
        if (s == state) return;
        state = s;
        invalidate();
    }

    private int color() { return state == Vpn.ON ? GREEN : state == Vpn.CONNECTING ? AMBER : state == Vpn.LOST ? RED : GREY; }

    private static int alpha(int color, int a) { return color & 0xFFFFFF | a << 24; }

    @Override
    protected void drawableStateChanged() {
        super.drawableStateChanged();
        invalidate(); // التركيز والضغط
    }

    @Override
    protected void onDraw(Canvas c) {
        float w = Math.min(getWidth(), getHeight()), cx = getWidth() / 2f, cy = getHeight() / 2f, d = getResources().getDisplayMetrics().density;
        int color = color();
        boolean on = state != Vpn.OFF, focus = isFocused() && !isInTouchMode(), press = isPressed();

        if (on) {
            if (glowFor != color || glowSize != w) {
                glow.setShader(new RadialGradient(cx, cy, w / 2f, new int[]{alpha(color, 90), alpha(color, 46), 0}, new float[]{0.45f, 0.72f, 1f}, Shader.TileMode.CLAMP));
                glowFor = color;
                glowSize = w;
            }
            c.drawCircle(cx, cy, w / 2f, glow);
        }

        float r = w * 0.37f;
        fill.setColor(press ? 0xFF1E293B : 0xFF0F172A);
        c.drawCircle(cx, cy, r, fill);
        line.setStrokeWidth(4f * d);
        line.setColor(alpha(color, state == Vpn.CONNECTING ? 60 : 255));
        c.drawCircle(cx, cy, r, line);
        if (state == Vpn.CONNECTING) {
            line.setColor(color);
            box.set(cx - r, cy - r, cx + r, cy + r);
            c.drawArc(box, SystemClock.uptimeMillis() % 1200L * 0.3f - 90f, 100f, false, line);
            postInvalidateDelayed(33);
        }
        if (focus) {
            line.setStrokeWidth(3f * d);
            line.setColor(0xFFFFFFFF);
            c.drawCircle(cx, cy, r + 7f * d, line);
        }

        // رمز التشغيل
        float p = r * 0.42f;
        line.setStrokeWidth(5f * d);
        line.setColor(state == Vpn.OFF ? 0xFFE2E8F0 : color);
        box.set(cx - p, cy - p + p * 0.12f, cx + p, cy + p + p * 0.12f);
        c.drawArc(box, -52f, 284f, false, line);
        c.drawLine(cx, cy - p * 1.12f, cx, cy - p * 0.05f, line);
    }
}
