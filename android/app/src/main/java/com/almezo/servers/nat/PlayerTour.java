package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.almezo.servers.R;

import java.util.ArrayList;
import java.util.List;

/**
 * جولة المشغل (2026-12-22، قرار المالك): مرة وحدة في الشاشة الرئيسية بعد كل تحديث للبرنامج، وترجع تطلع
 * لما تتبدل خطواتها (STEPS_VERSION). في نفس النسخة ما ترجعش إلا من زر «عاود الجولة» في الملف الشخصي.
 *
 * - الشاشة تغمق، والجزء المشروح يبان منور بإطار أخضر، وجنبه فقاعة فيها الشرح وزرين «التالي» و«تخطي».
 * - الريموت: الشاشة اللي ورا الجولة مقفولة على التركيز (FOCUS_BLOCK_DESCENDANTS)، فـ Fx.move ما يلقى إلا
 *   زرّي الفقاعة؛ الرجوع = تخطي. اللمس على الجزء المغمق ما يوصلش للأزرار اللي تحته.
 * - الخطوة اللي جزءها مش ظاهر عند الزبون (شريط الاشتراك، التنزيلات...) تتخطى وحدها، والعداد يحسب الظاهر بس.
 * - نفس الخطوات والكلام في برنامج الكمبيوتر (player-tour.js). أي تعديل هنا يتعدل هناك.
 */
public final class PlayerTour extends FrameLayout {

    private static final String PREFS = "mz_player_tour";
    /** قرار المالك (2026-12-22): الجولة تطلع مرة وحدة بعد كل تحديث للبرنامج، وترجع تطلع لما تتبدل خطواتها.
     *  أي تعديل في الخطوات أو كلامها = زيد STEPS_VERSION هنا وفي player-tour.js (نفس الرقم). */
    private static final int STEPS_VERSION = 1;
    private static final String KEY_DONE_FOR = "done_for";

    /** الضغط على «عاود الجولة» في الملف الشخصي: الرئيسية تبداها أول ما ترجع. */
    private static boolean replayRequested = false;

    /** «رقم النسخة:رقم الخطوات» — لو تبدل واحد منهم الجولة تطلع مرة ثانية. */
    private static String doneStamp(Context c) {
        String ver = "";
        try { ver = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Throwable ignored) { }
        return (ver == null ? "" : ver) + ":" + STEPS_VERSION;
    }

    public static boolean isDone(Context c) {
        String saved = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DONE_FOR, null);
        return doneStamp(c).equals(saved);
    }

    private static void markDone(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(KEY_DONE_FOR, doneStamp(c)).remove("done_v1").apply();
    }

    /** زر «عاود الجولة»: الجولة تطلع مرة ثانية أول ما الزبون يرجع للرئيسية. */
    public static void requestReplay(Context c) {
        replayRequested = true;
    }

    private static final class Step {
        final int[] ids;
        final String ar, en;
        Step(int[] ids, String ar, String en) { this.ids = ids; this.ar = ar; this.en = en; }
    }

    private static List<Step> steps() {
        List<Step> s = new ArrayList<>();
        s.add(new Step(new int[0],
                "أهلًا بك في مشغل الميزو 👋\nدعنا نُريك مكان كل شيء في أقل من دقيقة.",
                "Welcome to the Almezo player 👋\nLet us show you where everything is, in under a minute."));
        s.add(new Step(new int[]{R.id.dash_cards},
                "هنا البث المباشر والأفلام والمسلسلات.\nوالسهم الدائري في كل بطاقة يحدّث القائمة إن كان فيها جديد.",
                "Live TV, movies and series are here.\nThe round arrow on each card refreshes its list when something new is added."));
        s.add(new Step(new int[]{R.id.dash_expiry_bar},
                "هنا ترى المدة المتبقية في اشتراكك، وزر التجديد يرسل إلينا رسالة واتساب جاهزة.",
                "See how long your subscription has left. The renew button sends us a ready WhatsApp message."));
        s.add(new Step(new int[]{R.id.nav_btn_accounts},
                "قوائم التشغيل: للتبديل بين سيرفراتك أو إضافة سيرفر جديد.",
                "Playlists: switch between your servers or add a new one."));
        s.add(new Step(new int[]{R.id.nav_btn_downloads},
                "التنزيلات: شاهد الأفلام والحلقات التي نزّلتها حتى دون إنترنت.",
                "Downloads: watch the movies and episodes you saved, even without internet."));
        s.add(new Step(new int[]{R.id.nav_btn_device},
                "الثيمات: غيّر شكل المشغل، ويمكنك وضع صورتك الخاصة.",
                "Themes: change the player's look, or use your own photo."));
        s.add(new Step(new int[]{R.id.nav_time},
                "الوقت والطقس ومواعيد الصلاة في مدينتك.\nاضغط عليها لترى التفاصيل.",
                "Time, weather and prayer times for your city.\nTap them to see the details."));
        s.add(new Step(new int[]{R.id.dash_btn_matches, R.id.dash_btn_notif},
                "كرة القدم: مواعيد المباريات وتذكير قبل بدايتها.\nوالجرس: إشعارات الميزو وأخبارها.",
                "The ball: match times and a reminder before kick-off.\nThe bell: Almezo notifications and news."));
        s.add(new Step(new int[]{R.id.dash_btn_speed},
                "قياس السرعة: اعرف سرعة الإنترنت لديك قبل المشاهدة.",
                "Speed test: check your internet speed before you watch."));
        // المساعد والرسالة في طرفين من الشريط اللي تحت: كل واحد خطوة (مع بعض كان الضوء ياخذ الشريط كله)
        s.add(new Step(new int[]{R.id.dash_btn_ai},
                "المساعد الذكي: اسأله عن فيلم أو عن أي مشكلة.",
                "The smart assistant: ask it about a movie or any problem."));
        s.add(new Step(new int[]{R.id.dash_btn_feedback},
                "زر الرسالة: أرسل رأيك أو بلّغ عن مشكلة، وتصلنا فورًا.\nويمكنك إعادة الجولة من الملف الشخصي.",
                "The message button: send your feedback or report a problem straight to us.\nYou can replay this tour from your profile."));
        return s;
    }

    /**
     * يبدا الجولة لو لازم وكل شي جاهز. ينادوه onResume و onWindowFocusChanged(true): لو في نافذة فوق
     * الرئيسية («تم تحديث الميزو»، إذن الموقع، صندوق إشعار...) النشاط ما عندهش التركيز، فنستنو لين تتسكر.
     */
    public static void maybeStart(Activity a) {
        if (a == null || a.isFinishing()) return;
        if (!replayRequested && isDone(a)) return;
        if (!a.hasWindowFocus()) return;
        if (UpdateDialog.busy()) {   // «تم تحديث الميزو» لسه يتجهز: نعاودو بعد شوية
            a.getWindow().getDecorView().postDelayed(() -> maybeStart(a), 1500);
            return;
        }
        ViewGroup content = a.findViewById(android.R.id.content);
        if (content == null || content.getChildCount() == 0) return;
        for (int i = 0; i < content.getChildCount(); i++) if (content.getChildAt(i) instanceof PlayerTour) return;
        View cards = a.findViewById(R.id.dash_cards);
        if (cards == null || cards.getWidth() == 0) return;
        replayRequested = false;
        PlayerTour tour = new PlayerTour(a, content);
        content.addView(tour, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        tour.go(0);
    }

    /** هل الجولة ظاهرة الآن على هذه الشاشة؟ (مربع الإشعارات يستنى لين تكمل) */
    public static boolean isShowing(Activity a) {
        if (a == null) return false;
        ViewGroup content = a.findViewById(android.R.id.content);
        if (content == null) return false;
        for (int i = 0; i < content.getChildCount(); i++) if (content.getChildAt(i) instanceof PlayerTour) return true;
        return false;
    }

    /** زر الرجوع وهي مفتوحة = تخطي. يرجع true لو الجولة كانت مفتوحة. */
    public static boolean handleBack(Activity a) {
        ViewGroup content = a.findViewById(android.R.id.content);
        if (content == null) return false;
        for (int i = 0; i < content.getChildCount(); i++) {
            View v = content.getChildAt(i);
            if (v instanceof PlayerTour) { ((PlayerTour) v).finish(); return true; }
        }
        return false;
    }

    // ------------------------------------------------------------------ العرض

    private final Activity act;
    private final ViewGroup content;
    private final View page;
    private final int pageFocusability;
    private final boolean en;
    private final List<Step> all = steps();
    private final List<Integer> shown = new ArrayList<>();
    private int pos = 0;

    private final Paint dim = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path hole = new Path();
    private final RectF holeRect = new RectF();
    private boolean hasHole = false;

    private final LinearLayout bubble;
    private final TextView counter, message, next, skip;

    private PlayerTour(Activity a, ViewGroup content) {
        super(a);
        this.act = a;
        this.content = content;
        this.en = Lang.isEnglish(a);
        this.page = content.getChildAt(0);
        if (page instanceof ViewGroup) {
            pageFocusability = ((ViewGroup) page).getDescendantFocusability();
            ((ViewGroup) page).setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        } else pageFocusability = ViewGroup.FOCUS_BEFORE_DESCENDANTS;
        if (page != null) page.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);

        setWillNotDraw(false);
        setClickable(true);       // اللمس على الجزء المغمق ما يوصلش للي تحته
        setFocusable(false);
        dim.setColor(0xC4000000);
        dim.setStyle(Paint.Style.FILL);
        ring.setColor(0xFF22C55E);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(dp(3));

        for (int i = 0; i < all.size(); i++) if (visibleTarget(all.get(i)) || all.get(i).ids.length == 0) shown.add(i);

        bubble = new LinearLayout(a);
        bubble.setOrientation(LinearLayout.VERTICAL);
        bubble.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        int pad = dp(18);
        bubble.setPadding(pad, dp(14), pad, dp(16));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF141A22);
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(2), 0xFF22C55E);
        bubble.setBackground(bg);
        bubble.setElevation(dp(12));
        bubble.setClickable(true);
        bubble.setFocusable(false);   // أندرويد 8+ يخلي أي حاجة clickable تاخذ تركيز الريموت: التركيز للزرين بس

        counter = new TextView(a);
        counter.setTextColor(0xFF94A3B8);
        counter.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        Ui.font(counter, R.font.tajawal_bold);
        counter.setGravity(en ? Gravity.LEFT : Gravity.RIGHT);
        bubble.addView(counter);

        message = new TextView(a);
        message.setTextColor(0xFFFFFFFF);
        message.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        message.setLineSpacing(dp(4), 1f);
        Ui.font(message, R.font.tajawal_bold);
        message.setGravity(en ? Gravity.LEFT : Gravity.RIGHT);
        message.setTextDirection(en ? View.TEXT_DIRECTION_LTR : View.TEXT_DIRECTION_RTL);
        LinearLayout.LayoutParams mlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mlp.topMargin = dp(6);
        bubble.addView(message, mlp);

        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rlp.topMargin = dp(16);
        bubble.addView(row, rlp);

        next = button(R.drawable.nat_tour_next);
        skip = button(R.drawable.nat_tour_skip);
        skip.setText(en ? "Skip" : "تخطٍّ");
        LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(0, dp(48), 1.4f);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(0, dp(48), 1f);
        slp.setMarginStart(dp(12));
        row.addView(next, nlp);
        row.addView(skip, slp);
        next.setOnClickListener(v -> go(pos + 1));
        skip.setOnClickListener(v -> finish());

        // موضع الفقاعة من اليسار دايماً (translationX)؛ بدون LEFT صريحة الشاشة العربية (RTL) تحطها على اليمين وتطلع برا
        addView(bubble, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.LEFT));
        setAlpha(0f);
        animate().alpha(1f).setDuration(220).start();
    }

    private TextView button(int bgRes) {
        TextView b = new TextView(act);
        b.setBackgroundResource(bgRes);
        b.setTextColor(0xFFFFFFFF);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        Ui.font(b, R.font.tajawal_extrabold);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(12), 0, dp(12), 0);
        b.setFocusable(true);
        b.setClickable(true);
        b.setSingleLine(true);
        return b;
    }

    private boolean visibleTarget(Step s) {
        for (int id : s.ids) {
            View v = act.findViewById(id);
            if (v != null && v.isShown() && v.getWidth() > 0 && v.getHeight() > 0) return true;
        }
        return false;
    }

    private void go(int p) {
        // جزء اختفى من وقت ما بدينا (شريط الاشتراك مثلاً): نتخطاه
        while (p < shown.size() && p > 0 && !visibleTarget(all.get(shown.get(p)))) p++;
        if (p >= shown.size()) { finish(); return; }
        pos = p;
        Step s = all.get(shown.get(p));
        boolean last = p == shown.size() - 1;
        counter.setText(en ? (p + 1) + " of " + shown.size() : (p + 1) + " من " + shown.size());
        message.setText(en ? s.en : s.ar);
        next.setText(p == 0 ? (en ? "Start the tour" : "ابدأ الجولة") : last ? (en ? "Got it, enjoy!" : "حسنًا، استمتع!") : (en ? "Next" : "التالي"));
        skip.setVisibility(last ? View.GONE : View.VISIBLE);
        place();
        next.requestFocus();
    }

    /** الثقب على الجزء المشروح، والفقاعة تحته أو فوقه (أو في النص لو الجزء كبير ياسر). */
    private void place() {
        if (getWidth() == 0) { post(this::place); return; }
        Step s = all.get(shown.get(pos));
        int[] me = new int[2];
        getLocationInWindow(me);
        hasHole = false;
        RectF r = new RectF();
        for (int id : s.ids) {
            View v = act.findViewById(id);
            if (v == null || !v.isShown() || v.getWidth() == 0) continue;
            int[] at = new int[2];
            v.getLocationInWindow(at);
            RectF one = new RectF(at[0] - me[0], at[1] - me[1], at[0] - me[0] + v.getWidth(), at[1] - me[1] + v.getHeight());
            if (!hasHole) r.set(one); else r.union(one);
            hasHole = true;
        }
        int w = getWidth(), h = getHeight(), margin = dp(14), gap = dp(14);
        if (hasHole) {
            float inset = dp(8);
            holeRect.set(Math.max(r.left - inset, dp(4)), Math.max(r.top - inset, dp(4)),
                    Math.min(r.right + inset, w - dp(4)), Math.min(r.bottom + inset, h - dp(4)));
        }
        hole.reset();
        hole.setFillType(Path.FillType.EVEN_ODD);
        hole.addRect(0, 0, w, h, Path.Direction.CW);
        if (hasHole) hole.addRoundRect(holeRect, dp(16), dp(16), Path.Direction.CW);
        invalidate();

        int bw = Math.min(w - 2 * margin, dp(460));
        bubble.measure(MeasureSpec.makeMeasureSpec(bw, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.AT_MOST));
        int bh = bubble.getMeasuredHeight();
        float x, y;
        if (!hasHole) {
            x = (w - bw) / 2f;
            y = (h - bh) / 2f;
        } else {
            x = holeRect.centerX() - bw / 2f;
            x = Math.max(margin, Math.min(x, w - margin - bw));
            if (holeRect.bottom + gap + bh <= h - margin) y = holeRect.bottom + gap;
            else if (holeRect.top - gap - bh >= margin) y = holeRect.top - gap - bh;
            else y = Math.max(margin, Math.min(holeRect.bottom - bh - gap, h - margin - bh)); // جزء كبير: الفقاعة فوقه من تحت
        }
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) bubble.getLayoutParams();
        lp.width = bw;
        bubble.setLayoutParams(lp);
        bubble.setTranslationX(x);
        bubble.setTranslationY(y);
    }

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        super.onSizeChanged(w, h, ow, oh);
        if (ow != 0 || oh != 0) post(this::place);   // تدوير الشاشة أو تغيير المقاس
    }

    @Override
    protected void onDraw(Canvas c) {
        c.drawPath(hole, dim);
        if (hasHole) c.drawRoundRect(holeRect, dp(16), dp(16), ring);
    }

    private void finish() {
        markDone(act);
        if (page instanceof ViewGroup) ((ViewGroup) page).setDescendantFocusability(pageFocusability);
        if (page != null) page.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        animate().alpha(0f).setDuration(180).withEndAction(() -> {
            content.removeView(this);
            View first = act.findViewById(R.id.card_live);
            if (first != null) first.requestFocus();
        }).start();
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }
}
