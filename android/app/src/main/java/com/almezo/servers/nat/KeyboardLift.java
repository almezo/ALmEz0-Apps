package com.almezo.servers.nat;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.EditText;

/**
 * صندوق الكتابة يبقى فوق الكيبورد دايماً، في كل شاشة ونافذة في البرنامج.
 *
 * السبب: شاشات المشغل ملء الشاشة (immersive / edge-to-edge، و targetSdk 35 يفرضه على أندرويد 15).
 * في هذا الوضع أندرويد ما يصغّرش النافذة للكيبورد بشكل ثابت (adjustResize يشتغل في أجهزة ونسخ
 * وما يشتغلش في أخرى)، ونافذة مساعد الميزو طولها ثابت 95% من الشاشة فما تقدرش تتصغّر.
 * النتيجة كانت: الصندوق مرات فوق الكيبورد ومرات تحته.
 *
 * الحل هنا ما يعتمدش على النظام: نقيسوا مكان الكيبورد بأنفسنا، ونقيسوا مكان الصندوق الحقيقي:
 * - الشاشات (Activity): نزيدوا مساحة تحت المحتوى قد الجزء المغطّى بس (نفس adjustResize)، والصندوق
 *   داخل التمرير يتجاب للعين. الموقع داخل البرنامج (WebView) يتصغّر بنفس الطريقة فيشتغل keyboard-fit.js.
 * - النوافذ المنبثقة (NatDialog): لو الصندوق تحت الكيبورد نطلّعوا النافذة فوقه، ولو ما فيش مكان
 *   نقصّروها لين تقعد فوقه بالضبط، ونرجّعوها كيف كانت لما يتسكّر الكيبورد.
 * الحساب مغلق: كل مرة نقيسوا المكان الحقيقي بعد التعديل، فما فيش تكرار ولا قفز.
 */
public final class KeyboardLift {

    private static final int TICK_MS = 140;       // وقت ظهور الكيبورد وحركته
    private static final int IDLE_MS = 450;       // والصندوق مفتوح بلا تغيير

    private final Window window;
    private final View decor;
    private final boolean dialog;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final float density;

    private boolean attached;
    private boolean running;
    private long burstUntil;                      // بعد التركيز: نستنّوا الكيبورد يطلع (حركته تاخذ وقت)
    private int maxFrameBottom;                   // أكبر حد سفلي ظاهر شفناه (بدون كيبورد)
    private int frameWidth;
    private int lastKbTop = -1;

    // الشاشات: المساحة المضافة تحت المحتوى
    private View padView;
    private int padBase, padNow;

    // النوافذ: مقاسها ومكانها الأصلي
    private boolean lifted;
    private int saveGravity, saveX, saveY, saveW, saveH;
    private int yBias;                            // فرق إحداثيات النافذة عن الشاشة (شريط الحالة مثلاً)
    private boolean biasKnown;

    private KeyboardLift(Window w, boolean dialog) {
        this.window = w;
        this.decor = w.getDecorView();
        this.dialog = dialog;
        this.density = decor.getResources().getDisplayMetrics().density;
    }

    // ------------------------------------------------------------------ التركيب

    /** للشاشات: بعد setContentView (onPostCreate). */
    public static KeyboardLift attach(Activity a) {
        if (a == null || a.getWindow() == null) return null;
        KeyboardLift k = new KeyboardLift(a.getWindow(), false);
        k.start();
        return k;
    }

    /** للنوافذ المنبثقة: عند ظهورها (onStart)، وdetach عند اختفائها. */
    public static KeyboardLift attach(Dialog d) {
        if (d == null || d.getWindow() == null) return null;
        KeyboardLift k = new KeyboardLift(d.getWindow(), true);
        k.start();
        return k;
    }

    private final ViewTreeObserver.OnGlobalFocusChangeListener focusListener = (o, n) -> kick();
    private final ViewTreeObserver.OnGlobalLayoutListener layoutListener = this::kickSoft;

    private void start() {
        if (attached) return;
        attached = true;
        try {
            ViewTreeObserver vto = decor.getViewTreeObserver();
            vto.addOnGlobalFocusChangeListener(focusListener);
            vto.addOnGlobalLayoutListener(layoutListener);
        } catch (Throwable ignored) { }
        // لمسة على الصندوق وهو أصلاً مركّز عليه (الكيبورد كان مسكّر) ما تغيّرش التركيز: نعاودوا القياس
        decor.post(this::kick);
    }

    public void detach() {
        if (!attached) return;
        attached = false;
        running = false;
        h.removeCallbacksAndMessages(null);
        try {
            ViewTreeObserver vto = decor.getViewTreeObserver();
            vto.removeOnGlobalFocusChangeListener(focusListener);
            vto.removeOnGlobalLayoutListener(layoutListener);
        } catch (Throwable ignored) { }
        restore();
    }

    /** يبدأ القياس فوراً (تركيز جديد، لمسة، ضغطة OK). */
    public void kick() {
        if (!attached) return;
        burstUntil = android.os.SystemClock.uptimeMillis() + 1600;
        h.removeCallbacks(tick);
        running = true;
        h.post(tick);
    }

    /**
     * لمسة أو ضغطة OK من الشاشة/النافذة: لو الصندوق أصلاً مركّز عليه والكيبورد كان مسكّر، اللمسة
     * ترجّعه بدون ما يتغيّر التركيز، فنبدأ القياس من هنا.
     */
    public void onInput(android.view.MotionEvent ev) {
        if (ev != null && ev.getActionMasked() == android.view.MotionEvent.ACTION_UP && editing() != null) kick();
    }

    public void onKey(android.view.KeyEvent e) {
        if (e == null || e.getAction() != android.view.KeyEvent.ACTION_UP) return;
        int c = e.getKeyCode();
        if ((c == android.view.KeyEvent.KEYCODE_DPAD_CENTER || c == android.view.KeyEvent.KEYCODE_ENTER
                || c == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER) && editing() != null) kick();
    }

    /** أي إعادة ترتيب للنافذة (الكيبورد طلع أو تسكّر يسبّبها): نقيسوا لو فيه صندوق مركّز عليه. */
    private void kickSoft() {
        if (attached && !running && editing() != null) {
            running = true;
            h.removeCallbacks(tick);
            h.post(tick);
        }
    }

    private static final int HIDDEN = 0, STABLE = 1, CHANGED = 2;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!attached) return;
            View f = editing();
            if (f == null) {
                restore();
                running = false;                 // يرجع يشتغل مع أول تركيز على صندوق
                return;
            }
            int st = update(f);
            if (st == HIDDEN && android.os.SystemClock.uptimeMillis() > burstUntil) {
                // الكيبورد مسكّر: نوقفوا القياس لين يطلع (إعادة الترتيب أو لمسة ترجّعه)
                running = false;
                return;
            }
            h.postDelayed(this, st == CHANGED ? TICK_MS : IDLE_MS);
        }
    };

    // ------------------------------------------------------------------ القياس

    /** العنصر اللي فيه الكتابة توّا: صندوق كتابة أصلي، أو صفحة الموقع (WebView) داخل البرنامج. */
    private View editing() {
        View f = decor.findFocus();
        if (f == null || !f.isShown()) return null;
        if (f instanceof EditText) return f;
        if (f instanceof WebView) return f;
        return null;
    }

    private int dp(int v) { return Math.round(v * density); }

    /**
     * أعلى الكيبورد بإحداثيات الشاشة: -1 = مسكّر، MAX_VALUE = ظاهر بس ما يغطيش هذي النافذة.
     * مصدران مع بعض: WindowInsets (أندرويد 11+) والمساحة الظاهرة للنافذة (كل النسخ).
     */
    private int keyboardTop() {
        int[] loc = new int[2];
        decor.getLocationOnScreen(loc);
        int winBottom = loc[1] + decor.getHeight();
        boolean visible = false;
        int top = Integer.MAX_VALUE;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                WindowInsets in = decor.getRootWindowInsets();
                if (in != null && in.isVisible(WindowInsets.Type.ime())) {
                    visible = true;
                    int b = in.getInsets(WindowInsets.Type.ime()).bottom;
                    if (b > 0) top = Math.min(top, winBottom - b);
                }
            } catch (Throwable ignored) { }
        }

        Rect r = new Rect();
        decor.getWindowVisibleDisplayFrame(r);
        if (r.width() != frameWidth) {           // تدوير أو تغيير مقاس: نبدأ القياس من جديد
            frameWidth = r.width();
            maxFrameBottom = 0;
        }
        if (r.bottom > maxFrameBottom) maxFrameBottom = r.bottom;
        int covered = maxFrameBottom - r.bottom;
        // أقل من 12% = شريط تنقل أو اقتراحات، مش كيبورد
        if (covered > maxFrameBottom * 0.12f) {
            visible = true;
            top = Math.min(top, r.bottom);
        }
        if (!visible) return -1;
        return top;
    }

    /** ما تغطيه لوحة المفاتيح من أسفل النافذة بالبكسل، أو 0 حين تكون مغلقة. للرسائل: ما تحتها لا يراه أحد. */
    static int cover(View decor) {
        try {
            int[] loc = new int[2];
            decor.getLocationOnScreen(loc);
            int bottom = loc[1] + decor.getHeight(), covered = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsets in = decor.getRootWindowInsets();
                if (in != null && in.isVisible(WindowInsets.Type.ime())) covered = in.getInsets(WindowInsets.Type.ime()).bottom;
            }
            Rect r = new Rect();
            decor.getWindowVisibleDisplayFrame(r);
            covered = Math.max(covered, bottom - r.bottom);
            // أقل من 12% = شريط التنقل
            return covered > decor.getHeight() * 0.12f && covered < decor.getHeight() * 0.85f ? covered : 0;
        } catch (Throwable t) {
            return 0;
        }
    }

    /** تُغلق لوحة المفاتيح بعد الإرسال: كانت تغطي النتيجة. */
    static void hide(Activity a) {
        try {
            View f = a.getCurrentFocus();
            android.view.inputmethod.InputMethodManager imm = (android.view.inputmethod.InputMethodManager)
                    a.getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.hideSoftInputFromWindow((f != null ? f : a.getWindow().getDecorView()).getWindowToken(), 0);
        } catch (Throwable ignored) { }
    }

    /** يعدّل الشاشة أو النافذة: HIDDEN = الكيبورد مسكّر، CHANGED = تغيّر شي (نعاودوا القياس بسرعة). */
    private int update(View f) {
        int kbTop = keyboardTop();
        if (kbTop < 0) {
            lastKbTop = -1;
            return restore() ? CHANGED : HIDDEN;
        }
        if (kbTop == Integer.MAX_VALUE) {
            // ظاهر وما يغطيش النافذة: إن كنا رفعناها نخلّوها (الكيبورد ما زال مفتوح)
            if (!dialog && padNow > 0 && lastKbTop > 0) kbTop = lastKbTop;
            else return STABLE;
        }
        // كيبورد ملء الشاشة (الهاتف بالعرض): النص يظهر داخل الكيبورد نفسه
        if (kbTop < dp(110)) return STABLE;
        boolean moved = Math.abs(kbTop - lastKbTop) > 2;
        lastKbTop = kbTop;
        boolean ch = dialog ? liftDialog(f, kbTop) : padActivity(f, kbTop);
        return ch || moved ? CHANGED : STABLE;
    }

    // ------------------------------------------------------------------ الشاشات

    private boolean padActivity(View f, int kbTop) {
        View content = decor.findViewById(android.R.id.content);
        if (content == null) return false;
        if (padView != content) {
            restorePad();
            padView = content;
            padBase = content.getPaddingBottom();
            padNow = 0;
        }
        // صفحة الموقع: نقيسوا الـ WebView نفسه (ممكن يكون مرفوع من قبل)، وإلا المحتوى كله.
        // + padNow: القياس بدون أثر تعديلنا، وإلا يتذبذب (نزيد ← يطلع ← ننقص ← ينزل).
        View m = f instanceof WebView ? f : content;
        int[] l = new int[2];
        m.getLocationOnScreen(l);
        int bottom = l[1] + m.getHeight() + (m == content ? 0 : padNow);
        int need = Math.max(0, bottom - kbTop);
        boolean changed = false;
        if (Math.abs(need - padNow) > 2) {
            padNow = need;
            content.setPadding(content.getPaddingLeft(), content.getPaddingTop(), content.getPaddingRight(), padBase + need);
            changed = true;
        }
        if (f instanceof EditText) revealField(f, kbTop);
        return changed;
    }

    private boolean restorePad() {
        if (padView == null || padNow == 0) { padNow = 0; return false; }
        padView.setPadding(padView.getPaddingLeft(), padView.getPaddingTop(), padView.getPaddingRight(), padBase);
        padNow = 0;
        return true;
    }

    /** الصندوق داخل تمرير: يتجاب لين يبان فوق الكيبورد. */
    private void revealField(View f, int kbTop) {
        int[] l = new int[2];
        f.getLocationOnScreen(l);
        int gap = dp(12);
        if (l[1] + f.getHeight() + gap <= kbTop && l[1] >= 0) return;
        Rect rr = new Rect(0, -gap, f.getWidth(), f.getHeight() + gap);
        f.requestRectangleOnScreen(rr, false);
    }

    // ------------------------------------------------------------------ النوافذ المنبثقة

    private boolean liftDialog(View f, int kbTop) {
        int gap = dp(10);
        int[] fl = new int[2];
        f.getLocationOnScreen(fl);
        int fBottom = fl[1] + f.getHeight();
        if (fBottom + gap <= kbTop) {
            // ظاهر. لو داخل تمرير وطالع من فوق نجيبوه
            if (fl[1] < 0) revealField(f, kbTop);
            return false;
        }
        WindowManager.LayoutParams lp = window.getAttributes();
        int[] wl = new int[2];
        decor.getLocationOnScreen(wl);
        int winTop = wl[1], winH = decor.getHeight(), winBottom = winTop + winH;
        if (!lifted) {
            lifted = true;
            saveGravity = lp.gravity; saveX = lp.x; saveY = lp.y; saveW = lp.width; saveH = lp.height;
            biasKnown = false;
        } else if ((lp.gravity & Gravity.VERTICAL_GRAVITY_MASK) == Gravity.TOP) {
            // المسافة الحقيقية بين y والشاشة (شريط الحالة / حدود النافذة الأم)
            yBias = winTop - lp.y;
            biasKnown = true;
        }
        int topLimit = Math.max(dp(8), statusGuard());
        int targetBottom = kbTop - gap;
        int newTop, newH = winH;
        int full = winBottom - targetBottom;          // النافذة كاملة فوق الكيبورد (والأزرار تحت الصندوق)
        int part = fBottom + gap - kbTop;             // الصندوق بس فوق الكيبورد
        if (winTop - full >= topLimit) newTop = winTop - full;
        else if (winTop - part >= topLimit) newTop = winTop - part;
        else {
            // ما فيش مكان: النافذة تقصر وتقعد بين أعلى الشاشة والكيبورد (المحادثة تتصغّر وصندوقها تحتها)
            newTop = topLimit;
            newH = Math.min(winH, Math.max(dp(120), targetBottom - topLimit));
        }
        lp.gravity = Gravity.TOP | (saveGravity & Gravity.HORIZONTAL_GRAVITY_MASK);
        if ((lp.gravity & Gravity.HORIZONTAL_GRAVITY_MASK) == 0) lp.gravity |= Gravity.CENTER_HORIZONTAL;
        lp.y = newTop - (biasKnown ? yBias : 0);
        if (newH != winH) lp.height = newH;
        window.setAttributes(lp);
        // بعد ما النافذة تقصر، الصندوق داخل التمرير يتجاب
        decor.post(() -> { if (attached) revealField(f, kbTop); });
        return true;
    }

    /** أعلى الشاشة اللي ما نحطوش فيه النافذة: شريط الحالة لو ظاهر. */
    private int statusGuard() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                WindowInsets in = decor.getRootWindowInsets();
                if (in != null) return in.getInsets(WindowInsets.Type.statusBars()).top;
            } catch (Throwable ignored) { }
        }
        return 0;
    }

    private boolean restoreDialog() {
        if (!lifted) return false;
        lifted = false;
        biasKnown = false;
        try {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.gravity = saveGravity; lp.x = saveX; lp.y = saveY; lp.width = saveW; lp.height = saveH;
            window.setAttributes(lp);
        } catch (Throwable ignored) { }
        return true;
    }

    private boolean restore() {
        return dialog ? restoreDialog() : restorePad();
    }
}
