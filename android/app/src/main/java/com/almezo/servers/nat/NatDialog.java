package com.almezo.servers.nat;

import android.content.Context;
import android.view.MotionEvent;
import android.view.Window;

import androidx.annotation.NonNull;

import com.almezo.servers.R;

/**
 * أساس كل النوافذ المنبثقة في المشغل: بدون عنوان وبخلفية شفافة، تظهر بتكبير وتلاشٍ ناعم
 * وتختفي بعكسهما، مع نفس مؤثرات التركيز بالريموت والضغط باللمس المستخدمة في الشاشات.
 */
public class NatDialog extends android.app.Dialog {

    public NatDialog(@NonNull Context context) {
        super(context);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window w = getWindow();
        if (w != null) {
            w.setBackgroundDrawableResource(android.R.color.transparent);
            w.setWindowAnimations(R.style.NatDialogAnim);
            w.setDimAmount(0.72f);
        }
    }

    /** صندوق الكتابة في أي نافذة يبقى فوق الكيبورد (KeyboardLift). */
    private KeyboardLift kbLift;
    /** النوافذ المنبثقة لها نافذة مستقلة لا تمر بـBaseActivity: اللغة تُركَّب عليها هنا مرة واحدة. */
    private boolean langInstalled;

    @Override
    protected void onStart() {
        super.onStart();
        Ui.setTopDialog(this, true);
        if (kbLift == null) kbLift = KeyboardLift.attach(this);
        if (!langInstalled && getWindow() != null) {
            langInstalled = true;
            Lang.install(getWindow().getDecorView());
        }
    }

    @Override
    protected void onStop() {
        Ui.setTopDialog(this, false);
        if (kbLift != null) { kbLift.detach(); kbLift = null; }
        super.onStop();
    }

    @Override
    public void setContentView(int layoutResID) {
        super.setContentView(layoutResID);
        Fx.install(getWindow());
    }

    /**
     * نفس محرك التنقل الهندسي المستعمل في الشاشات. النوافذ المنبثقة لها نافذة مستقلة لا
     * تمرّ بـBaseActivity، فكان التنقل فيها يتبع خوارزمية أندرويد وحدها: الضغط يساراً على
     * بطاقة سيرفر لا يحرّك شيئاً، ولا يمكن الوصول لزر الحذف داخلها إلا بدورة طويلة.
     */
    /** معالجة خاصة لنافذة بعينها تسبق التنقل الهندسي (true = تكفّلت بالضغطة). */
    public interface KeyInterceptor {
        boolean onKey(@NonNull android.view.KeyEvent event);
    }

    private KeyInterceptor keyInterceptor;

    /**
     * التنقل الهندسي أدناه يسبق مستمعي المفاتيح في العناصر (OnKeyListener)، فكل منطق ريموت
     * خاص يُكتب على العنصر نفسه لا يعمل أبداً ما دام Fx وجد هدفاً. النوافذ التي تحتاج سلوكاً
     * خاصاً (حصر التركيز في درج، تمرير نص طويل) تمرّره من هنا.
     */
    public void setKeyInterceptor(KeyInterceptor k) {
        keyInterceptor = k;
    }

    @Override
    public boolean dispatchKeyEvent(@NonNull android.view.KeyEvent event) {
        if (kbLift != null) kbLift.onKey(event);
        if (keyInterceptor != null && keyInterceptor.onKey(event)) return true;
        if (event.getAction() == android.view.KeyEvent.ACTION_DOWN && getWindow() != null) {
            int dir = Fx.directionOf(event.getKeyCode());
            android.view.View focused = getCurrentFocus();
            if (dir != 0 && focused != null && !(focused instanceof android.widget.EditText)
                    && Fx.move(getWindow().getDecorView(), focused, dir)) {
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public boolean dispatchTouchEvent(@NonNull MotionEvent ev) {
        if (getWindow() != null) Fx.onTouch(getWindow().getDecorView(), ev);
        if (kbLift != null) kbLift.onInput(ev);
        return super.dispatchTouchEvent(ev);
    }
}
