package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.InputFilter;
import android.text.InputType;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.content.res.ResourcesCompat;

import com.almezo.servers.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 💬 رأيك يهمنا — ملاحظات العملاء (الزر الوردي بجانب زر اللغة، و"أبلغ عن المشكلة" عند تعذّر التشغيل).
 *
 * نفس محتوى نافذة الموقع وبرنامج الكمبيوتر (MizoFeedback في splayer.js): ستة أنواع، لكل نوع
 * خيارات جاهزة وخانة كتابة بمثال، والإرسال إلى دالة submitFeedback (السيرفر يحفظ ويُنبّه المدير).
 * الخيار يُرسل للمدير بالعربية دائماً، والعرض بلغة المشغل. كل العناصر تعمل بالريموت.
 */
public final class FeedbackDialog {

    private static final String FUNCTION_URL = "https://us-central1-almez0-servers.cloudfunctions.net/submitFeedback";
    static final String INTRO_KEY = "fb_btn_intro_count";

    private static final int C_TEXT = 0xFFF1F5F9;
    private static final int C_MUTED = 0xFF94A3B8;
    private static final int C_PINK = 0xFFEC4899;
    private static final int C_PINK_DARK = 0xFFBE185D;
    private static final int C_LABEL = 0xFFF9A8D4;

    /** آخر ما شوهد (يسجّله PlayerActivity) — يُرفق مع البلاغ إن وافق العميل. */
    static volatile String lastContent = "";

    public static void noteWatching(boolean live, boolean series, String title) {
        if (title == null || title.trim().isEmpty()) return;
        lastContent = (live ? "live: " : series ? "series: " : "movie: ") + title.trim();
    }

    /** تعبئة مسبقة (زر "أبلغ عن المشكلة" في المشغل). */
    public static final class Prefill {
        public String category = "stream";
        public String contentType = "";
        public String contentName = "";
        public String issue = "";
        /** تفاصيل جاهزة في صندوق الرسالة (اسم شركة الإنترنت مثلاً)، يستطيع العميل تعديلها. */
        public String note = "";
    }

    // ------------------------------------------------------------------ المحتوى

    private static final String[][] WHEN = {{"الآن", "Right now"}, {"اليوم", "Today"}, {"منذ أيام", "For a few days"}, {"دائماً", "Always"}};

    private static final class Group {
        final String key, ar, en;
        final String[][] opts; // {ar, en} أو {value, ar, en}
        final boolean multi;
        Group(String key, String ar, String en, boolean multi, String[][] opts) {
            this.key = key; this.ar = ar; this.en = en; this.multi = multi; this.opts = opts;
        }
    }

    private static final class Cat {
        final String key, icon, ar, en, subAr, subEn, phAr, phEn;
        final int color;
        final List<Group> groups = new ArrayList<>();
        boolean stars, name, nameRequired, year, when, diag, server;
        String nameHintAr = "", nameHintEn = "";
        Cat(String key, String icon, int color, String ar, String en, String subAr, String subEn, String phAr, String phEn) {
            this.key = key; this.icon = icon; this.color = color; this.ar = ar; this.en = en;
            this.subAr = subAr; this.subEn = subEn; this.phAr = phAr; this.phEn = phEn;
        }
    }

    private static final List<Cat> CATS = new ArrayList<>();

    static {
        Cat bug = new Cat("bug", "🐞", 0xFFEF4444, "مشكلة واجهتني", "I had a problem",
                "شيء لا يعمل كما يجب", "Something isn't working right",
                "اشرح لنا ماذا حدث بالضبط… مثال: عند فتح قناة beIN 1 تتوقف الصورة بعد دقيقة",
                "Tell us exactly what happened… e.g. beIN 1 freezes after a minute");
        bug.groups.add(new Group("area", "أين حدثت المشكلة؟", "Where did it happen?", false, new String[][]{
                {"البث المباشر", "Live TV"}, {"الأفلام", "Movies"}, {"المسلسلات", "Series"}, {"التحميلات", "Downloads"},
                {"تسجيل الدخول", "Login"}, {"المشغل عموماً", "The player in general"}}));
        bug.groups.add(new Group("issues", "ماذا حدث؟ (اختر ما ينطبق)", "What happened? (pick all that apply)", true, new String[][]{
                {"التشغيل يتقطع", "Playback stutters"}, {"لا يعمل نهائيًا", "Doesn't play at all"}, {"صورة بدون صوت", "Picture, no sound"},
                {"صوت بدون صورة", "Sound, no picture"}, {"الترجمة لا تظهر", "Subtitles missing"}, {"بطء في فتح الصفحات", "Pages load slowly"},
                {"البرنامج يغلق وحده", "App closes by itself"}, {"البحث لا يجد شيئاً", "Search finds nothing"}, {"شيء آخر", "Something else"}}));
        bug.when = true;
        bug.diag = true;
        bug.server = true;
        CATS.add(bug);

        Cat stream = new Cat("stream", "📡", 0xFF06B6D4, "مشكلة في السيرفر أو البث", "Server or stream issue",
                "قناة أو فيلم أو حلقة لا تعمل", "A channel, movie or episode won't work",
                "أي تفاصيل إضافية… مثال: المشكلة تحدث في المساء فقط",
                "Any extra details… e.g. it only happens in the evening");
        stream.groups.add(new Group("ctype", "ما نوعه؟", "What is it?", false, new String[][]{
                {"live", "قناة مباشرة", "Live channel"}, {"movie", "فيلم", "Movie"}, {"series", "مسلسل", "Series"}}));
        stream.name = true;
        stream.nameHintAr = "اسم القناة أو الفيلم أو المسلسل";
        stream.nameHintEn = "Channel, movie or series name";
        stream.groups.add(new Group("issues", "ما المشكلة؟", "What's wrong?", true, new String[][]{
                {"لا تفتح", "Won't open"}, {"السيرفر يرفض شبكتي", "Server refuses my network"},
                {"تقطيع مستمر", "Keeps buffering"}, {"جودة ضعيفة", "Poor quality"},
                {"الصوت متأخر عن الصورة", "Audio out of sync"}, {"بدون صوت", "No sound"}, {"ترجمة خاطئة", "Wrong subtitles"},
                {"حلقة ناقصة أو خطأ", "Missing or wrong episode"}}));
        stream.when = true;
        stream.diag = true;
        stream.server = true;
        CATS.add(stream);

        Cat req = new Cat("request", "🎬", 0xFFF59E0B, "أطلب فيلماً أو مسلسلاً أو قناة", "Request a movie, series or channel",
                "شيء تريد أن نضيفه", "Something you'd like us to add",
                "ملاحظة إضافية (اختياري)…", "Anything else? (optional)…");
        req.groups.add(new Group("ctype", "ماذا تطلب؟", "What are you requesting?", false, new String[][]{
                {"movie", "فيلم", "Movie"}, {"series", "مسلسل", "Series"}, {"live", "قناة", "Channel"}, {"league", "دوري أو بطولة", "League / tournament"}}));
        req.name = true;
        req.nameRequired = true;
        req.year = true;
        req.server = true;
        req.nameHintAr = "مثال: Interstellar أو مسلسل الحشاشين";
        req.nameHintEn = "e.g. Interstellar";
        req.groups.add(new Group("issues", "تفضيلات (اختياري)", "Preferences (optional)", true, new String[][]{
                {"مترجم عربي", "Arabic subtitles"}, {"مدبلج عربي", "Arabic dub"}, {"جودة 4K", "4K quality"}, {"كل المواسم", "All seasons"}}));
        CATS.add(req);

        Cat imp = new Cat("improve", "✨", 0xFF8B5CF6, "تحسين في المشغل", "Improve the player",
                "شيء يمكن أن يكون أفضل", "Something that could be better",
                "ما الذي تريد أن نحسّنه؟ مثال: أتمنى إضافة قائمة مفضلة للقنوات",
                "What would you like improved? e.g. a favourites list for channels");
        imp.groups.add(new Group("issues", "ماذا نحسّن؟", "What should we improve?", true, new String[][]{
                {"التصميم والألوان", "Design & colors"}, {"سرعة البرنامج", "App speed"}, {"البحث", "Search"}, {"الترجمة", "Subtitles"},
                {"التحكم بالريموت", "Remote control"}, {"قائمة القنوات", "Channel list"}, {"صفحات الأفلام والمسلسلات", "Movie & series pages"},
                {"التحميلات", "Downloads"}, {"الإشعارات", "Notifications"}}));
        CATS.add(imp);

        Cat idea = new Cat("idea", "💡", 0xFFFACC15, "فكرة جديدة", "A new idea",
                "كل الأفكار مرحّب بها", "All ideas are welcome",
                "اكتب فكرتك بحرية… مثال: إضافة ملف خاص لكل فرد في العائلة",
                "Write your idea freely… e.g. a separate profile for each family member");
        idea.groups.add(new Group("issues", "أفكار سريعة (اختياري)", "Quick ideas (optional)", true, new String[][]{
                {"قائمة المفضلة", "Favourites list"}, {"ملف لكل فرد في العائلة", "Family profiles"}, {"تذكير بالمباريات", "Match reminders"},
                {"وضع الأطفال", "Kids mode"}, {"متابعة المشاهدة على أكثر من جهاز", "Continue watching across devices"}}));
        CATS.add(idea);

        Cat rating = new Cat("rating", "⭐", 0xFFEC4899, "تقييمي للمشغل", "Rate the player",
                "رأيك بالنجوم", "Your opinion in stars",
                "كلمة أخيرة لنا؟ (اختياري)", "Any last words? (optional)");
        rating.stars = true;
        rating.groups.add(new Group("liked", "ما الذي أعجبك؟", "What did you like?", true, new String[][]{
                {"سهولة الاستخدام", "Easy to use"}, {"سرعة التشغيل", "Fast playback"}, {"كثرة المحتوى", "Lots of content"},
                {"جودة الصورة", "Picture quality"}, {"التصميم", "Design"}, {"مساعد الميزو", "ALmEz0 assistant"}, {"جدول المباريات", "Match schedule"}}));
        rating.groups.add(new Group("disliked", "ما الذي لم يعجبك؟", "What didn't you like?", true, new String[][]{
                {"التقطيع", "Buffering"}, {"البطء", "Slowness"}, {"صعوبة البحث", "Hard to search"}, {"نقص المحتوى", "Missing content"},
                {"كثرة الإشعارات", "Too many notifications"}, {"التصميم", "Design"}}));
        CATS.add(rating);
    }

    private static Cat cat(String key) {
        for (Cat c : CATS) if (c.key.equals(key)) return c;
        return null;
    }

    // ------------------------------------------------------------------ الحالة

    private static final class Chip {
        final TextView view;
        final String value, ar;
        boolean on;
        Chip(TextView v, String value, String ar) { this.view = v; this.value = value; this.ar = ar; }
    }

    /**
     * مسودة لكل نوع: زر الرجوع بالريموت أو الإغلاق بالخطأ كان يمحو كل ما كتبه العميل. تبقى 30 دقيقة
     * طالما البرنامج مفتوح، وتُمسح بعد الإرسال الناجح.
     */
    private static final class Draft {
        final java.util.Map<String, java.util.Set<String>> chips = new java.util.HashMap<>();
        int rating;
        String name = "", year = "", text = "";
        boolean contact, attachDiag = true;
        long at;
    }

    private static final java.util.Map<String, Draft> DRAFTS = new java.util.HashMap<>();
    private static final long DRAFT_MS = 30 * 60 * 1000L;

    private static final class State {
        Activity a;
        NatDialog d;
        boolean en, wide, sending, sent, mine;
        int mineGen;
        TextView contactView, diagView;
        LinearLayout body;
        ScrollView scroll;
        Cat cat;
        int rating;
        final java.util.Map<String, List<Chip>> groups = new java.util.HashMap<>();
        final List<TextView> stars = new ArrayList<>();
        TextView starLabel, error, sendBtn;
        EditText name, year, text;
        boolean contact, attachDiag = true;
        Typeface fBold, fExtra;
        /** فُتحت على نموذج بعينه (بلاغ من المشغل، أو «طلباتي»): الرجوع يغلقها بدل فتح قائمة الأنواع. */
        boolean direct;
    }

    private FeedbackDialog() { }

    public static void show(Activity a) {
        show(a, null);
    }

    /** يفتح «طلباتي» مباشرة. */
    public static void showMine(Activity a) {
        show(a, MINE_PREFILL);
    }

    private static final Prefill MINE_PREFILL = new Prefill();

    public static void show(Activity a, Prefill prefill) {
        if (a == null || a.isFinishing()) return;
        final State st = new State();
        st.a = a;
        st.en = Lang.isEnglish(a);
        try {
            st.fBold = ResourcesCompat.getFont(a, R.font.tajawal_bold);
            st.fExtra = ResourcesCompat.getFont(a, R.font.tajawal_extrabold);
        } catch (Throwable ignored) { }
        final NatDialog d = new NatDialog(a);
        st.d = d;
        d.setContentView(R.layout.nat_dialog_feedback);
        DisplayMetrics dm = a.getResources().getDisplayMetrics();
        int w = Math.min(Ui.screenW(a) - dp(a, 28), dp(a, 820));
        int h = Math.min(Ui.screenH(a) - dp(a, 24), dp(a, 720));
        if (d.getWindow() != null) {
            d.getWindow().setLayout(w, h);
            // لوحة المفاتيح تُصغّر النافذة بدل أن تغطي خانة الكتابة
            d.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        st.wide = w >= dp(a, 600);

        View root = d.findViewById(R.id.fb_root);
        root.setLayoutDirection(st.en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        ((TextView) d.findViewById(R.id.fb_title)).setText(st.en ? "We value your opinion" : "رأيك يهمنا");
        ((TextView) d.findViewById(R.id.fb_subtitle)).setText(st.en
                ? "Help us improve the ALmEz0 player — every message reaches the team directly"
                : "ساعدنا على تطوير مشغل الميزو — كل رسالة تصل إلى الإدارة مباشرة");
        View close = d.findViewById(R.id.fb_btn_close);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(close, 1.1f);
        close.setOnClickListener(v -> d.dismiss());
        st.body = d.findViewById(R.id.fb_body);
        st.scroll = d.findViewById(R.id.fb_scroll);

        // القصّ يبقى مفعّلاً على إطار النافذة: تكبير زر الإغلاق عند التركيز كان يُلغيه، فيُرسم
        // المحتوى الممرَّر فوق العنوان. نعيده بعد كل تغيّر في التركيز (نفس حل نافذة المساعد).
        final View fbRoot = d.findViewById(R.id.fb_root);
        if (fbRoot instanceof ViewGroup) {
            final ViewGroup rootGroup = (ViewGroup) fbRoot;
            final Runnable reclip = () -> rootGroup.setClipChildren(true);
            fbRoot.getViewTreeObserver().addOnGlobalFocusChangeListener((o, n) -> { reclip.run(); fbRoot.post(reclip); });
        }

        // زر الرجوع داخل النموذج: يعود لاختيار النوع بدل إغلاق النافذة
        d.setKeyInterceptor(ev -> {
            if (ev.getKeyCode() != KeyEvent.KEYCODE_BACK && ev.getKeyCode() != KeyEvent.KEYCODE_ESCAPE) return false;
            if (st.direct || (st.cat == null && !st.mine) || st.sending) return false;
            if (ev.getAction() == KeyEvent.ACTION_UP) { saveDraft(st); renderPick(st); }
            return true;
        });

        d.setOnDismissListener(x -> saveDraft(st));

        markIntroSeen(a);
        st.direct = prefill != null;
        if (prefill == MINE_PREFILL) renderMine(st);
        else if (prefill != null && cat(prefill.category) != null) renderForm(st, cat(prefill.category), prefill);
        else renderPick(st);
        d.show();
    }

    // ------------------------------------------------------------------ الشاشات

    private static void renderPick(State st) {
        st.direct = false;
        st.cat = null;
        st.mine = false;
        st.mineGen++;
        st.body.removeAllViews();
        Activity a = st.a;
        TextView q = text(st, st.en ? "What would you like to tell us?" : "ماذا تريد أن تخبرنا؟", 16, C_TEXT, true);
        q.setPadding(0, dp(a, 10), 0, dp(a, 10));
        st.body.addView(q);
        int cols = st.wide ? 3 : 2;
        LinearLayout row = null;
        View first = null;
        for (int i = 0; i < CATS.size(); i++) {
            if (i % cols == 0) {
                row = new LinearLayout(a);
                row.setOrientation(LinearLayout.HORIZONTAL);
                st.body.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            }
            final Cat c = CATS.get(i);
            LinearLayout card = new LinearLayout(a);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setGravity(Gravity.CENTER);
            card.setPadding(dp(a, 10), dp(a, 14), dp(a, 10), dp(a, 12));
            card.setFocusable(true);
            card.setClickable(true);
            card.setBackground(withFocus(a, rounded(a, 16, 0x0AFFFFFF, (c.color & 0x00FFFFFF) | 0x73000000, 1.5f)));
            TextView ico = new TextView(a);
            ico.setText(c.icon);
            ico.setTextSize(30);
            ico.setGravity(Gravity.CENTER);
            card.addView(ico);
            TextView t = text(st, st.en ? c.en : c.ar, 14.5f, C_TEXT, true);
            t.setGravity(Gravity.CENTER);
            t.setPadding(0, dp(a, 4), 0, 0);
            card.addView(t);
            TextView s = text(st, st.en ? c.subEn : c.subAr, 11.5f, C_MUTED, false);
            s.setGravity(Gravity.CENTER);
            s.setPadding(0, dp(a, 3), 0, 0);
            card.addView(s);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
            lp.setMargins(dp(a, 5), dp(a, 5), dp(a, 5), dp(a, 5));
            row.addView(card, lp);
            if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(card, 1.05f);
            card.setOnClickListener(v -> renderForm(st, c, null));
            if (first == null) first = card;
        }
        // «طلباتي»: رسائل العميل وحالتها وردود الإدارة
        TextView mine = text(st, "📋  " + (st.en ? "My requests & replies" : "طلباتي وردود الإدارة"), 15, 0xFFFBCFE8, true);
        mine.setGravity(Gravity.CENTER);
        mine.setPadding(dp(a, 12), dp(a, 12), dp(a, 12), dp(a, 12));
        mine.setFocusable(true);
        mine.setClickable(true);
        mine.setBackground(withFocus(a, rounded(a, 14, 0x1AEC4899, 0x8CEC4899, 1.5f)));
        LinearLayout.LayoutParams mlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mlp.setMargins(dp(a, 5), dp(a, 12), dp(a, 5), dp(a, 6));
        st.body.addView(mine, mlp);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(mine, 1.03f);
        mine.setOnClickListener(v -> renderMine(st));
        focusLater(st, first);
    }

    // ------------------------------------------------------------------ «طلباتي»

    private static String mineStatus(State st, String status) {
        switch (status) {
            case "progress": return st.en ? "🔧 In progress" : "🔧 قيد المتابعة";
            case "done": return st.en ? "✅ Done" : "✅ تمت";
            case "archived": return st.en ? "📁 Closed" : "📁 مغلقة";
            default: return st.en ? "📨 Received" : "📨 وصلت للإدارة";
        }
    }

    private static int mineStatusColor(String status) {
        switch (status) {
            case "progress": return 0xFFFCD34D;
            case "done": return 0xFF86EFAC;
            case "archived": return 0xFFCBD5E1;
            default: return 0xFF93C5FD;
        }
    }

    private static String mineDate(State st, long ms) {
        if (ms <= 0) return "";
        try {
            return new java.text.SimpleDateFormat("d/M/yyyy  ", java.util.Locale.ENGLISH /* Western digits like the rest of the app */)
                    .format(new java.util.Date(ms)) + Ui.clock12(ms);
        } catch (Throwable t) { return ""; }
    }

    private static void mineHeader(State st) {
        Activity a = st.a;
        LinearLayout crumb = new LinearLayout(a);
        crumb.setOrientation(LinearLayout.HORIZONTAL);
        crumb.setGravity(Gravity.CENTER_VERTICAL);
        crumb.setPadding(0, dp(a, 8), 0, dp(a, 6));
        TextView back = pill(st, st.en ? "← Back" : "→ رجوع", false);
        back.setOnClickListener(v -> renderPick(st));
        crumb.addView(back);
        TextView ct = text(st, "📋  " + (st.en ? "My requests" : "طلباتي"), 16, C_TEXT, true);
        ct.setPadding(dp(a, 12), 0, dp(a, 12), 0);
        crumb.addView(ct);
        st.body.addView(crumb);
        focusLater(st, back);
    }

    private static void mineNote(State st, String msg) {
        TextView t = text(st, msg, 14, 0xFFCBD5E1, false);
        t.setGravity(Gravity.CENTER);
        t.setLineSpacing(0, 1.3f);
        t.setPadding(dp(st.a, 10), dp(st.a, 26), dp(st.a, 10), dp(st.a, 10));
        st.body.addView(t);
    }

    private static void renderMine(State st) {
        st.cat = null;
        st.mine = true;
        final int gen = ++st.mineGen;
        st.body.removeAllViews();
        mineHeader(st);
        mineNote(st, st.en ? "Loading your requests…" : "جاري جلب طلباتك…");
        final Handler ui = new Handler(Looper.getMainLooper());
        final Context app = st.a.getApplicationContext();
        new Thread(() -> {
            JSONArray items = null;
            String err = null;
            try {
                String token = new AiClient(app).tokenOrEmpty();
                if (token == null || token.isEmpty()) throw new AiClient.AuthRequiredException();
                JSONObject r = post(mineUrl(), new JSONObject(), token);
                items = r.optJSONArray("items");
                if (items == null) items = new JSONArray();
            } catch (AiClient.AuthRequiredException e) {
                err = st.en ? "Sign in to your site account to see your requests and replies."
                        : "سجّل الدخول بحسابك في الموقع لتشاهد طلباتك وردود الإدارة.";
            } catch (ServerMessage m) {
                err = m.getMessage();
            } catch (Throwable t) {
                err = st.en ? "Couldn't load your requests, check your internet and try again"
                        : "تعذّر جلب طلباتك، تحقق من الإنترنت وحاول مجدداً";
            }
            final JSONArray fi = items;
            final String fe = err;
            ui.post(() -> {
                // العميل رجع أو قفل أثناء الانتظار
                if (st.a.isFinishing() || !st.d.isShowing() || !st.mine || st.mineGen != gen) return;
                st.body.removeAllViews();
                mineHeader(st);
                if (fe != null) {
                    mineNote(st, fe);
                    TextView retry = bigButton(st, st.en ? "Try again" : "حاول مرة أخرى");
                    retry.setOnClickListener(v -> renderMine(st));
                    st.body.addView(retry);
                    focusLater(st, retry);
                    return;
                }
                if (fi.length() == 0) {
                    mineNote(st, st.en ? "You have no requests yet. Anything you send from \"Your feedback\" shows up here with the team's reply."
                            : "لا توجد لديك طلبات حتى الآن. أي رسالة ترسلها من «رأيك يهمنا» تظهر هنا مع رد الإدارة.");
                    return;
                }
                View first = null;
                for (int i = 0; i < fi.length(); i++) {
                    JSONObject it = fi.optJSONObject(i);
                    if (it == null) continue;
                    View card = mineCard(st, it);
                    if (first == null) first = card;
                }
                if (first != null) focusLater(st, first);
            });
        }, "almezo-feedback-mine").start();
    }

    private static View mineCard(State st, JSONObject it) {
        Activity a = st.a;
        LinearLayout card = new LinearLayout(a);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(a, 14), dp(a, 12), dp(a, 14), dp(a, 12));
        card.setFocusable(true);
        card.setBackground(withFocus(a, rounded(a, 14, 0x0AFFFFFF, 0x1AFFFFFF, 1.5f)));
        Cat c = cat(it.optString("category"));
        String status = it.optString("status", "new");

        LinearLayout top = new LinearLayout(a);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = text(st, (c != null ? c.icon + "  " + (st.en ? c.en : c.ar) : "💬"), 14, C_TEXT, true);
        top.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView badge = text(st, mineStatus(st, status), 12, mineStatusColor(status), true);
        badge.setPadding(dp(a, 10), dp(a, 3), dp(a, 10), dp(a, 3));
        badge.setBackground(rounded(a, 999, (mineStatusColor(status) & 0x00FFFFFF) | 0x2E000000, 0, 0));
        top.addView(badge);
        card.addView(top);

        String sum = it.optString("summary", "");
        if (!sum.isEmpty()) {
            TextView s = text(st, sum, 13.5f, 0xFFE2E8F0, false);
            s.setLineSpacing(0, 1.25f);
            s.setPadding(0, dp(a, 6), 0, 0);
            card.addView(s);
        }
        TextView date = text(st, mineDate(st, it.optLong("createdAt")), 11.5f, 0xFF64748B, false);
        date.setPadding(0, dp(a, 4), 0, 0);
        card.addView(date);

        JSONArray replies = it.optJSONArray("replies");
        int n = replies == null ? 0 : replies.length();
        for (int i = 0; i < n; i++) {
            JSONObject r = replies.optJSONObject(i);
            if (r == null || r.optString("text").isEmpty()) continue;
            LinearLayout box = new LinearLayout(a);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setPadding(dp(a, 12), dp(a, 9), dp(a, 12), dp(a, 9));
            box.setBackground(rounded(a, 12, 0x1422C55E, 0x5922C55E, 1f));
            String when = mineDate(st, r.optLong("at"));
            box.addView(text(st, "💬 " + (st.en ? "Team reply" : "رد الإدارة") + (when.isEmpty() ? "" : " · " + when), 12, 0xFF86EFAC, true));
            TextView rt = text(st, r.optString("text"), 14, 0xFFF1F5F9, false);
            rt.setLineSpacing(0, 1.3f);
            rt.setPadding(0, dp(a, 4), 0, 0);
            box.addView(rt);
            LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            blp.topMargin = dp(a, 10);
            card.addView(box, blp);
        }
        if (n == 0 && ("new".equals(status) || "progress".equals(status))) {
            TextView w = text(st, st.en ? "When the team replies you'll get a notification and see it here."
                    : "عندما ترد الإدارة يصلك إشعار ويظهر الرد هنا.", 12, C_MUTED, false);
            w.setPadding(0, dp(a, 8), 0, 0);
            card.addView(w);
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, dp(a, 6), 0, dp(a, 4));
        st.body.addView(card, lp);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(card, 1.02f);
        return card;
    }

    private static void renderForm(State st, Cat c, Prefill prefill) {
        Activity a = st.a;
        st.cat = c;
        st.rating = 0;
        st.groups.clear();
        st.stars.clear();
        st.name = st.year = st.text = null;
        st.contact = false;
        st.attachDiag = true;
        st.body.removeAllViews();

        // رجوع + اسم النوع
        LinearLayout crumb = new LinearLayout(a);
        crumb.setOrientation(LinearLayout.HORIZONTAL);
        crumb.setGravity(Gravity.CENTER_VERTICAL);
        crumb.setPadding(0, dp(a, 8), 0, dp(a, 2));
        TextView back = pill(st, st.en ? "← Back" : "→ رجوع", false);
        back.setOnClickListener(v -> { saveDraft(st); renderPick(st); });
        crumb.addView(back);
        TextView ct = text(st, c.icon + "  " + (st.en ? c.en : c.ar), 16, C_TEXT, true);
        ct.setPadding(dp(a, 12), 0, dp(a, 12), 0);
        crumb.addView(ct);
        st.body.addView(crumb);
        View firstFocus = null;

        if (c.stars) {
            label(st, st.en ? "How many stars for the ALmEz0 player?" : "كم نجمة تعطي مشغل الميزو؟");
            LinearLayout row = new LinearLayout(a);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER);
            row.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
            for (int n = 1; n <= 5; n++) {
                final int val = n;
                TextView s = new TextView(a);
                s.setText("★");
                s.setTextSize(38);
                s.setTextColor(0xFF475569);
                s.setGravity(Gravity.CENTER);
                s.setPadding(dp(a, 8), 0, dp(a, 8), dp(a, 2));
                s.setFocusable(true);
                s.setClickable(true);
                s.setBackground(withFocus(a, rounded(a, 12, 0x00000000, 0, 0)));
                if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(s, 1.15f);
                s.setOnClickListener(v -> setStars(st, val));
                row.addView(s);
                st.stars.add(s);
            }
            st.body.addView(row);
            st.starLabel = text(st, "", 14, 0xFFFDE68A, true);
            st.starLabel.setGravity(Gravity.CENTER);
            st.starLabel.setMinHeight(dp(a, 20));
            st.body.addView(st.starLabel, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            firstFocus = st.stars.get(4);
        }

        for (Group g : c.groups) {
            if (g.key.equals("ctype")) {
                addGroup(st, g);
                if (firstFocus == null) firstFocus = st.groups.get(g.key).get(0).view;
                if (c.name) addName(st, c);
            }
        }
        if (c.server) addServer(st);
        for (Group g : c.groups) {
            if (g.key.equals("ctype")) continue;
            addGroup(st, g);
            if (firstFocus == null) firstFocus = st.groups.get(g.key).get(0).view;
        }
        if (c.when) addGroup(st, new Group("when", "متى؟", "When?", false, WHEN));

        label(st, st.en ? "Your message" : "رسالتك");
        st.text = input(st, st.en ? c.phEn : c.phAr, 1500, true);
        st.body.addView(st.text, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        if (firstFocus == null) firstFocus = st.text;

        final TextView contact = toggle(st, st.en ? "I want the support team to contact me" : "أريد أن يتواصل معي فريق الدعم", false);
        st.contactView = contact;
        st.diagView = null;
        contact.setOnClickListener(v -> { st.contact = !st.contact; setToggle(st, contact, st.contact); });
        st.body.addView(contact);
        if (c.diag) {
            final TextView diag = toggle(st, st.en
                    ? "Attach my device info automatically (device model, last watched, last speed test) — helps us fix it faster"
                    : "أرفق معلومات جهازي تلقائياً (نوع الجهاز، آخر ما شاهدته، آخر قياس سرعة) — تساعدنا على حل المشكلة أسرع", true);
            diag.setOnClickListener(v -> { st.attachDiag = !st.attachDiag; setToggle(st, diag, st.attachDiag); });
            st.diagView = diag;
            st.body.addView(diag);
        }

        st.error = text(st, "", 13.5f, 0xFFFECACA, true);
        st.error.setBackground(rounded(a, 10, 0x24EF4444, 0x73EF4444, 1));
        st.error.setPadding(dp(a, 12), dp(a, 9), dp(a, 12), dp(a, 9));
        st.error.setVisibility(View.GONE);
        LinearLayout.LayoutParams elp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        elp.topMargin = dp(a, 12);
        st.body.addView(st.error, elp);

        st.sendBtn = bigButton(st, st.en ? "Send ➤" : "إرسال");
        st.sendBtn.setOnClickListener(v -> send(st));
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.topMargin = dp(a, 14);
        slp.bottomMargin = dp(a, 6);
        st.body.addView(st.sendBtn, slp);
        TextView foot = text(st, st.en ? "Your server name and app version are sent with your message."
                : "يصل مع رسالتك اسم سيرفرك ونسخة البرنامج.", 11.5f, C_MUTED, false);
        foot.setGravity(Gravity.CENTER);
        foot.setPadding(0, dp(a, 2), 0, dp(a, 4));
        st.body.addView(foot, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if (prefill != null) {
            List<Chip> types = st.groups.get("ctype");
            if (types != null && prefill.contentType != null) {
                for (Chip ch : types) if (ch.value.equals(prefill.contentType)) setChip(st, ch, true);
            }
            if (st.name != null && prefill.contentName != null) st.name.setText(clip(prefill.contentName, 120));
            List<Chip> iss = st.groups.get("issues");
            if (iss != null && prefill.issue != null) {
                for (Chip ch : iss) if (ch.ar.equals(prefill.issue)) setChip(st, ch, true);
            }
            if (st.text != null && prefill.note != null && !prefill.note.isEmpty()) st.text.setText(prefill.note);
            List<Chip> when = st.groups.get("when");
            if (when != null && !when.isEmpty()) setChip(st, when.get(0), true);
            // كل شيء جاهز: التركيز على زر الإرسال مباشرة (والكتابة اختيارية)
            firstFocus = st.sendBtn;
        } else {
            restoreDraft(st, c);
        }
        st.scroll.scrollTo(0, 0);
        focusLater(st, firstFocus);
    }

    private static void renderDone(State st, boolean canReply) {
        Activity a = st.a;
        st.cat = null;
        st.body.removeAllViews();
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(dp(a, 8), dp(a, 24), dp(a, 8), dp(a, 8));
        TextView heart = new TextView(a);
        heart.setText("💚");
        heart.setTextSize(54);
        heart.setGravity(Gravity.CENTER);
        box.addView(heart);
        heart.setScaleX(0.4f);
        heart.setScaleY(0.4f);
        heart.setAlpha(0f);
        heart.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(450).start();
        TextView t = text(st, st.en ? "Thank you! Your message was sent" : "شكراً لك! وصلت رسالتك", 20, C_TEXT, true);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(a, 10), 0, 0);
        box.addView(t);
        TextView s = text(st, canReply
                ? (st.en ? "The team will read it soon, and you'll get a notification when we reply." : "ستقرأها الإدارة قريباً، وسيصلك إشعار عندما نرد عليك.")
                : (st.en ? "The team will read it soon. Sign in to your site account to get our reply as a notification."
                : "ستقرأها الإدارة قريباً. سجّل الدخول بحسابك في الموقع ليصلك ردّنا كإشعار."), 14, 0xFFCBD5E1, false);
        s.setGravity(Gravity.CENTER);
        s.setLineSpacing(0, 1.25f);
        s.setPadding(0, dp(a, 8), 0, 0);
        box.addView(s);
        TextView done = bigButton(st, st.en ? "Done" : "تم");
        done.setOnClickListener(v -> st.d.dismiss());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(a, 20);
        box.addView(done, lp);
        st.body.addView(box);
        focusLater(st, done);
    }

    // ------------------------------------------------------------------ عناصر النموذج

    private static void addGroup(State st, Group g) {
        label(st, st.en ? g.en : g.ar);
        Flow flow = new Flow(st.a, dp(st.a, 8));
        List<Chip> chips = new ArrayList<>();
        for (String[] o : g.opts) {
            String value = o.length == 3 ? o[0] : o[0];
            String ar = o.length == 3 ? o[1] : o[0];
            String en = o.length == 3 ? o[2] : o[1];
            TextView v = pill(st, st.en ? en : ar, false);
            final Chip ch = new Chip(v, value, ar);
            v.setOnClickListener(x -> {
                if (!g.multi) for (Chip other : chips) if (other != ch && other.on) setChip(st, other, false);
                setChip(st, ch, !ch.on);
                if (st.error != null) st.error.setVisibility(View.GONE);
            });
            chips.add(ch);
            flow.addView(v);
        }
        st.groups.put(g.key, chips);
        st.body.addView(flow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    // ------------------------------------------------------------------ السيرفر

    /**
     * سيرفرات العميل من حساباته المحفوظة، بلا تكرار والنشط أولاً. كان اسم السيرفر يُرسل مع بلاغات المشاكل وحدها،
     * فيصل «طلب فيلم» إلى الإدارة بلا سيرفر ولا يمكن تنفيذه (طلب المالك 2026-12-25).
     */
    private static List<Servers.Server> myServers(Context a) {
        List<Servers.Server> out = new ArrayList<>();
        try {
            Store store = new Store(a);
            List<Models.Account> all = new ArrayList<>();
            Models.Account act = store.active();
            if (act != null) all.add(act);
            all.addAll(store.accounts());
            for (Models.Account acc : all) {
                Servers.Server s = Servers.find(acc.serverCode);
                if (s == null) continue;
                boolean dup = false;
                for (Servers.Server x : out) if (x.code.equals(s.code)) { dup = true; break; }
                if (!dup) out.add(s);
            }
        } catch (Throwable ignored) { }
        return out;
    }

    /** سيرفر واحد: سطر يقرؤه العميل بلا سؤال. أكثر من واحد: النشط محدد وله أن يختار غيره. */
    private static void addServer(State st) {
        List<Servers.Server> mine = myServers(st.a);
        if (mine.isEmpty()) return;
        if (mine.size() == 1) {
            label(st, st.en ? "Your server" : "سيرفرك");
            TextView v = text(st, "📡  " + Lang.t(st.a, mine.get(0).name), 14.5f, C_TEXT, true);
            v.setPadding(dp(st.a, 4), 0, dp(st.a, 4), 0);
            st.body.addView(v);
            return;
        }
        String[][] opts = new String[mine.size()][];
        for (int i = 0; i < opts.length; i++) {
            Servers.Server s = mine.get(i);
            opts[i] = new String[]{s.code, s.name, Lang.t(st.a, s.name)};
        }
        addGroup(st, new Group("server", "على أي سيرفر؟", "On which server?", false, opts));
        setChip(st, st.groups.get("server").get(0), true);
    }

    private static void addName(State st, Cat c) {
        Activity a = st.a;
        label(st, (st.en ? "Name" : "الاسم") + (c.nameRequired ? " *" : ""));
        // الشاشات الضيقة: السنة تحت الاسم (بجانبه كانت تقص مثال الاسم)
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(st.wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        st.name = input(st, st.en ? c.nameHintEn : c.nameHintAr, 120, false);
        row.addView(st.name, st.wide
                ? new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                : new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        if (c.year) {
            st.year = input(st, st.en ? "Year" : "السنة", 4, false);
            st.year.setInputType(InputType.TYPE_CLASS_NUMBER);
            st.year.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams ylp = new LinearLayout.LayoutParams(dp(a, st.wide ? 96 : 130), ViewGroup.LayoutParams.WRAP_CONTENT);
            if (st.wide) ylp.setMarginStart(dp(a, 8)); else ylp.topMargin = dp(a, 8);
            row.addView(st.year, ylp);
        }
        st.body.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    /** يحفظ ما في النموذج المفتوح كمسودة لنوعه (أو يمسحها إن كان فارغاً). */
    private static void saveDraft(State st) {
        if (st.cat == null || st.sent) return;
        Draft d = new Draft();
        for (java.util.Map.Entry<String, List<Chip>> e : st.groups.entrySet()) {
            java.util.Set<String> on = new java.util.LinkedHashSet<>();
            for (Chip ch : e.getValue()) if (ch.on) on.add(ch.value);
            if (!on.isEmpty()) d.chips.put(e.getKey(), on);
        }
        d.rating = st.rating;
        d.name = st.name != null ? st.name.getText().toString() : "";
        d.year = st.year != null ? st.year.getText().toString() : "";
        d.text = st.text != null ? st.text.getText().toString() : "";
        d.contact = st.contact;
        d.attachDiag = st.attachDiag;
        d.at = System.currentTimeMillis();
        // السيرفر محدد مسبقاً: وحده لا يُعدّ كتابة
        boolean noChips = d.chips.isEmpty() || (d.chips.size() == 1 && d.chips.containsKey("server"));
        boolean empty = noChips && d.rating == 0 && d.name.trim().isEmpty() && d.year.trim().isEmpty()
                && d.text.trim().isEmpty() && !d.contact;
        if (empty) DRAFTS.remove(st.cat.key); else DRAFTS.put(st.cat.key, d);
    }

    private static void restoreDraft(State st, Cat c) {
        Draft d = DRAFTS.get(c.key);
        if (d == null) return;
        if (System.currentTimeMillis() - d.at > DRAFT_MS) { DRAFTS.remove(c.key); return; }
        for (java.util.Map.Entry<String, java.util.Set<String>> e : d.chips.entrySet()) {
            List<Chip> chips = st.groups.get(e.getKey());
            if (chips != null && e.getKey().equals("server")) for (Chip ch : chips) if (ch.on) setChip(st, ch, false);
            if (chips != null) for (Chip ch : chips) if (e.getValue().contains(ch.value)) setChip(st, ch, true);
        }
        if (d.rating > 0 && !st.stars.isEmpty()) setStars(st, d.rating);
        if (st.name != null && !d.name.isEmpty()) st.name.setText(d.name);
        if (st.year != null && !d.year.isEmpty()) st.year.setText(d.year);
        if (st.text != null && !d.text.isEmpty()) st.text.setText(d.text);
        st.contact = d.contact;
        if (st.contactView != null) setToggle(st, st.contactView, st.contact);
        st.attachDiag = d.attachDiag;
        if (st.diagView != null) setToggle(st, st.diagView, st.attachDiag);
    }

    private static void setStars(State st, int n) {
        st.rating = n;
        for (int i = 0; i < st.stars.size(); i++) st.stars.get(i).setTextColor(i < n ? 0xFFFBBF24 : 0xFF475569);
        String[][] words = {{"", ""}, {"سيئ 😞", "Bad 😞"}, {"مقبول 😐", "Okay 😐"}, {"جيد 🙂", "Good 🙂"}, {"ممتاز 😃", "Great 😃"}, {"رائع جداً 🤩", "Amazing 🤩"}};
        if (st.starLabel != null) st.starLabel.setText(st.en ? words[n][1] : words[n][0]);
        if (st.error != null) st.error.setVisibility(View.GONE);
    }

    private static void setChip(State st, Chip ch, boolean on) {
        ch.on = on;
        Activity a = st.a;
        String base = ch.view.getTag() instanceof String ? (String) ch.view.getTag() : ch.view.getText().toString();
        if (!(ch.view.getTag() instanceof String)) ch.view.setTag(base);
        ch.view.setText(on ? "✓ " + base : base);
        ch.view.setTextColor(on ? 0xFFFFFFFF : 0xFFE2E8F0);
        ch.view.setBackground(withFocus(a, on
                ? gradient(a, 999, C_PINK, C_PINK_DARK, 0xFFF9A8D4)
                : rounded(a, 999, 0x0DFFFFFF, 0x24FFFFFF, 1.5f)));
    }

    private static void setToggle(State st, TextView t, boolean on) {
        String base = (String) t.getTag();
        t.setText((on ? "☑  " : "☐  ") + base);
        t.setTextColor(on ? 0xFFF1F5F9 : 0xFFCBD5E1);
    }

    // ------------------------------------------------------------------ الإرسال

    private static List<String> picked(State st, String group, boolean values) {
        List<String> out = new ArrayList<>();
        List<Chip> chips = st.groups.get(group);
        if (chips != null) for (Chip c : chips) if (c.on) out.add(values ? c.value : c.ar);
        return out;
    }

    private static void fail(State st, String msg) {
        if (st.error == null) return;
        st.error.setText(msg);
        st.error.setVisibility(View.VISIBLE);
        st.scroll.post(() -> st.scroll.smoothScrollTo(0, Math.max(0, st.error.getBottom() - st.scroll.getHeight() / 2)));
    }

    private static void send(State st) {
        if (st.sending || st.cat == null) return;
        final Cat c = st.cat;
        final JSONObject payload = new JSONObject();
        try {
            List<String> ctype = picked(st, "ctype", true);
            List<String> area = picked(st, "area", false);
            List<String> when = picked(st, "when", false);
            List<String> server = picked(st, "server", true);
            String name = st.name != null ? st.name.getText().toString().trim() : "";
            String year = st.year != null ? st.year.getText().toString().replaceAll("\\D", "") : "";
            String msg = st.text != null ? st.text.getText().toString().trim() : "";
            List<String> issues = picked(st, "issues", false);
            List<String> liked = picked(st, "liked", false);
            List<String> disliked = picked(st, "disliked", false);
            payload.put("category", c.key);
            payload.put("area", area.isEmpty() ? "" : area.get(0));
            payload.put("issues", new JSONArray(issues));
            payload.put("when", when.isEmpty() ? "" : when.get(0));
            payload.put("contentType", ctype.isEmpty() ? "" : ctype.get(0));
            payload.put("contentName", name);
            payload.put("contentYear", year.length() > 4 ? year.substring(0, 4) : year);
            payload.put("rating", st.rating);
            payload.put("liked", new JSONArray(liked));
            payload.put("disliked", new JSONArray(disliked));
            payload.put("text", msg);
            payload.put("wantsContact", st.contact);
            payload.put("diag", diag(st.a, c.diag && st.attachDiag, server.isEmpty() ? "" : server.get(0)));

            if (c.stars && st.rating == 0) { fail(st, st.en ? "Pick a star rating first ⭐" : "اختر عدد النجوم أولاً ⭐"); return; }
            if (c.nameRequired && name.isEmpty()) {
                fail(st, st.en ? "Type the name of what you want" : "اكتب اسم ما تريد طلبه");
                if (st.name != null) st.name.requestFocus();
                return;
            }
            boolean meaningful = msg.length() >= 3 || !issues.isEmpty() || st.rating > 0 || !name.isEmpty() || !liked.isEmpty() || !disliked.isEmpty();
            if (!meaningful) { fail(st, st.en ? "Pick an option or write your message first" : "اختر خياراً أو اكتب رسالتك أولاً"); return; }
        } catch (Exception e) {
            fail(st, st.en ? "Something went wrong" : "حدث خطأ غير متوقع");
            return;
        }

        st.sending = true;
        if (st.sendBtn != null) { st.sendBtn.setEnabled(false); st.sendBtn.setAlpha(0.7f); st.sendBtn.setText(st.en ? "Sending…" : "جاري الإرسال…"); }
        final Handler ui = new Handler(Looper.getMainLooper());
        final Context app = st.a.getApplicationContext();
        new Thread(() -> {
            String err = null;
            boolean canReply = false;
            try {
                JSONObject r = call(app, payload);
                canReply = r.optBoolean("canReply", false);
            } catch (ServerMessage m) {
                err = m.getMessage();
            } catch (Throwable t) {
                err = st.en ? "Couldn't send, check your internet and try again" : "تعذّر الإرسال، تحقق من الإنترنت وحاول مجدداً";
            }
            final String fe = err;
            final boolean fr = canReply;
            ui.post(() -> {
                st.sending = false;
                // قبل أي شرط: من أغلق النافذة أثناء الإرسال كان يجد رسالته «مسودة» وقد وصلت فعلاً، فيرسلها مرتين
                if (fe == null) { DRAFTS.remove(c.key); st.sent = true; }
                if (st.a.isFinishing()) return;
                if (!st.d.isShowing()) {
                    Ui.toast(st.a, fe != null ? fe : st.en ? "Thank you! Your message was sent" : "شكراً لك! وصلت رسالتك");
                    return;
                }
                if (fe == null) {
                    renderDone(st, fr);
                } else {
                    if (st.sendBtn != null) { st.sendBtn.setEnabled(true); st.sendBtn.setAlpha(1f); st.sendBtn.setText(st.en ? "Send ➤" : "إرسال"); }
                    fail(st, fe);
                }
            });
        }, "almezo-feedback").start();
    }

    /** رسالة من السيرفر تُعرض للعميل كما هي (الحد اليومي، أو خانة ناقصة). */
    private static final class ServerMessage extends Exception {
        ServerMessage(String m) { super(m); }
    }

    private static String functionUrl() {
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            Object u = dbg.getMethod("feedbackUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return FUNCTION_URL;
    }

    /** نفس عنوان submitFeedback (أو سيرفر الاختبار) لكن لدالة myFeedback. */
    private static String mineUrl() {
        return functionUrl().replace("submitFeedback", "myFeedback");
    }

    private static JSONObject call(Context app, JSONObject payload) throws Exception {
        // باسم حساب العميل إن وُجدت جلسة الموقع (يصله الرد إشعاراً)، وإلا كزائر (حد أقل)
        String token = new AiClient(app).tokenOrEmpty();
        JSONObject r;
        try {
            r = post(payload, token);
        } catch (AiClient.AuthRequiredException e) {
            r = post(payload, "");
        }
        return r;
    }

    private static JSONObject post(JSONObject payload, String token) throws Exception {
        return post(functionUrl(), payload, token);
    }

    private static JSONObject post(String url, JSONObject payload, String token) throws Exception {
        JSONObject body = new JSONObject();
        body.put("data", payload);
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(25000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (token != null && !token.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + token);
            byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(data.length);
            try (OutputStream os = c.getOutputStream()) { os.write(data); }
            int code = c.getResponseCode();
            String resp = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            JSONObject root = resp.isEmpty() ? new JSONObject() : new JSONObject(resp);
            JSONObject err = root.optJSONObject("error");
            if (err != null || code != 200) {
                String status = err != null ? err.optString("status", "") : "";
                if (code == 401 || "UNAUTHENTICATED".equals(status)) throw new AiClient.AuthRequiredException();
                if ("RESOURCE_EXHAUSTED".equals(status) || "INVALID_ARGUMENT".equals(status)) {
                    String m = err.optString("message", "");
                    if (!m.isEmpty()) throw new ServerMessage(m);
                }
                throw new Exception("feedback HTTP " + code);
            }
            JSONObject result = root.optJSONObject("result");
            return result != null ? result : new JSONObject();
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        try (InputStream is = in) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /** معلومات الجهاز: كاملة إن وافق العميل، وإلا نسخة البرنامج والمنصة والسيرفر (السيرفر مع كل رسالة دائماً). */
    private static JSONObject diag(Activity a, boolean full, String serverCode) {
        JSONObject d = new JSONObject();
        try {
            String ver = "";
            try { ver = a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName; } catch (Throwable ignored) { }
            d.put("app", ver == null ? "" : ver);
            String mode = "";
            try { mode = Store.deviceMode(a); } catch (Throwable ignored) { }
            d.put("platform", "android" + (mode != null && !mode.isEmpty() ? " (" + mode + ")" : ""));
            Models.Account acc = null;
            try {
                Store store = new Store(a);
                acc = store.active();
                // اختار سيرفراً غير النشط: حسابه على ذلك السيرفر
                if (serverCode != null && !serverCode.isEmpty() && (acc == null || !serverCode.equals(Servers.normalizeCode(acc.serverCode)))) {
                    for (Models.Account x : store.accounts()) if (serverCode.equals(Servers.normalizeCode(x.serverCode))) { acc = x; break; }
                }
                if (acc != null) {
                    Servers.Server srv = Servers.find(acc.serverCode);
                    d.put("server", srv != null ? srv.name : (acc.serverCode == null ? "" : acc.serverCode));
                    d.put("serverCode", srv != null ? srv.code : "");
                }
            } catch (Throwable ignored) { }
            if (!full) return d;
            d.put("device", clip((Build.MANUFACTURER == null ? "" : Build.MANUFACTURER) + " " + (Build.MODEL == null ? "" : Build.MODEL), 90));
            d.put("os", "Android " + Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")");
            DisplayMetrics dm = a.getResources().getDisplayMetrics();
            d.put("screen", dm.widthPixels + "x" + dm.heightPixels);
            d.put("lang", Lang.isEnglish(a) ? "en" : "ar");
            if (acc != null && acc.username != null) d.put("username", acc.username);
            if (lastContent != null && !lastContent.isEmpty()) d.put("lastContent", clip(lastContent, 100));
            try {
                JSONArray hist = new JSONArray(new Store(a).getString("speed_test_history", "[]"));
                if (hist.length() > 0) {
                    JSONObject h = hist.getJSONObject(0);
                    long hoursAgo = Math.round((System.currentTimeMillis() - h.optLong("t")) / 3600000.0);
                    long ping = h.optLong("p", -1);
                    d.put("speed", h.optDouble("s") + " Mbps" + (ping >= 0 ? " / ping " + ping + "ms" : "") + " (" + hoursAgo + "h ago)");
                }
            } catch (Throwable ignored) { }
            try {
                android.net.ConnectivityManager cm = (android.net.ConnectivityManager) a.getSystemService(Context.CONNECTIVITY_SERVICE);
                android.net.NetworkCapabilities nc = cm != null ? cm.getNetworkCapabilities(cm.getActiveNetwork()) : null;
                if (nc != null) {
                    String net = nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET) ? "ethernet"
                            : nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) ? "wifi"
                            : nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) ? "mobile" : "other";
                    d.put("net", net);
                }
            } catch (Throwable ignored) { }
        } catch (Throwable ignored) { }
        return d;
    }

    // ------------------------------------------------------------------ زر اللوحة: تعريف أول 3 مرات

    /** أول 3 فتحات للوحة: نبضة خفيفة وكلمة "رأيك يهمنا" فوق الزر، ثم يهدأ نهائياً. */
    public static void introPulse(Activity a, View btn) {
        if (a == null || btn == null) return;
        Store store = new Store(a);
        int n;
        try { n = Integer.parseInt(store.getString(INTRO_KEY, "0")); } catch (Exception e) { n = 0; }
        if (n >= 3) return;
        store.putString(INTRO_KEY, String.valueOf(n + 1));
        final boolean en = Lang.isEnglish(a);
        btn.postDelayed(() -> {
            if (a.isFinishing() || !btn.isAttachedToWindow()) return;
            android.animation.ObjectAnimator sx = android.animation.ObjectAnimator.ofFloat(btn, "scaleX", 1f, 1.16f, 1f);
            android.animation.ObjectAnimator sy = android.animation.ObjectAnimator.ofFloat(btn, "scaleY", 1f, 1.16f, 1f);
            for (android.animation.ObjectAnimator o : new android.animation.ObjectAnimator[]{sx, sy}) {
                o.setDuration(900);
                o.setRepeatCount(4);
                o.start();
            }
            // الكلمة فوق الزر: داخل نافذة الشاشة نفسها، تختفي بعد 7 ثوانٍ أو عند فتح النافذة
            ViewGroup decor = (ViewGroup) a.getWindow().getDecorView();
            TextView tip = new TextView(a);
            tip.setText(en ? "Your feedback 💬" : "رأيك يهمنا 💬");
            tip.setTextColor(0xFFFFFFFF);
            tip.setTextSize(13);
            try { tip.setTypeface(ResourcesCompat.getFont(a, R.font.tajawal_extrabold)); } catch (Throwable ignored) { }
            tip.setPadding(dp(a, 12), dp(a, 6), dp(a, 12), dp(a, 6));
            tip.setBackground(rounded(a, 10, C_PINK_DARK, 0x66FFFFFF, 1));
            tip.setElevation(dp(a, 6));
            tip.setAlpha(0f);
            tip.setTag("fb_intro_tip");
            decor.addView(tip, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            tip.post(() -> {
                int[] loc = new int[2];
                btn.getLocationInWindow(loc);
                tip.setX(loc[0] + btn.getWidth() / 2f - tip.getWidth() / 2f);
                tip.setY(loc[1] - tip.getHeight() - dp(a, 10));
                tip.animate().alpha(1f).setDuration(300).start();
            });
            tip.postDelayed(() -> tip.animate().alpha(0f).setDuration(300).withEndAction(() -> decor.removeView(tip)).start(), 7000);
        }, 900);
    }

    private static void markIntroSeen(Activity a) {
        try {
            new Store(a).putString(INTRO_KEY, "99");
            ViewGroup decor = (ViewGroup) a.getWindow().getDecorView();
            View tip = decor.findViewWithTag("fb_intro_tip");
            if (tip != null) decor.removeView(tip);
        } catch (Throwable ignored) { }
    }

    // ------------------------------------------------------------------ أدوات الرسم

    private static TextView text(State st, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(st.a);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        Typeface f = bold ? st.fExtra : st.fBold;
        if (f != null) t.setTypeface(f);
        else if (bold) t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        return t;
    }

    private static void label(State st, String s) {
        TextView t = text(st, s, 13.5f, C_LABEL, true);
        t.setPadding(0, dp(st.a, 14), 0, dp(st.a, 8));
        st.body.addView(t);
    }

    private static TextView pill(State st, String s, boolean on) {
        Activity a = st.a;
        TextView t = text(st, s, 13.5f, 0xFFE2E8F0, true);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(a, 14), dp(a, 8), dp(a, 14), dp(a, 8));
        t.setFocusable(true);
        t.setClickable(true);
        t.setBackground(withFocus(a, rounded(a, 999, 0x0DFFFFFF, 0x24FFFFFF, 1.5f)));
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(t, 1.06f);
        return t;
    }

    private static TextView toggle(State st, String s, boolean on) {
        Activity a = st.a;
        TextView t = text(st, "", 13f, 0xFFCBD5E1, false);
        t.setTag(s);
        t.setLineSpacing(0, 1.2f);
        t.setPadding(dp(a, 8), dp(a, 8), dp(a, 8), dp(a, 8));
        t.setFocusable(true);
        t.setClickable(true);
        t.setBackground(withFocus(a, rounded(a, 10, 0x00000000, 0, 0)));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(a, 8);
        t.setLayoutParams(lp);
        setToggle(st, t, on);
        return t;
    }

    private static EditText input(State st, String hint, int max, boolean multi) {
        Activity a = st.a;
        EditText e = new EditText(a);
        e.setHint(hint);
        e.setHintTextColor(0xFF64748B);
        e.setTextColor(0xFFFFFFFF);
        e.setTextSize(14);
        if (st.fBold != null) e.setTypeface(st.fBold);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        e.setPadding(dp(a, 12), dp(a, 10), dp(a, 12), dp(a, 10));
        e.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        if (multi) {
            e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
            e.setMinLines(3);
            e.setMaxLines(7);
            e.setGravity(Gravity.TOP | Gravity.START);
        } else {
            e.setSingleLine(true);
            e.setInputType(InputType.TYPE_CLASS_TEXT);
        }
        GradientDrawable normal = rounded(a, 12, 0x4D000000, 0x29FFFFFF, 1.5f);
        GradientDrawable focused = rounded(a, 12, 0x4D000000, C_PINK, 2f);
        StateListDrawable s = new StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused}, focused);
        s.addState(new int[]{}, normal);
        e.setBackground(s);
        // التلفاز: لوحة المفاتيح لا تقفز بمجرد مرور تركيز الريموت، بل عند الضغط
        Ui.keyboardOnPressOnly(e);
        return e;
    }

    private static TextView bigButton(State st, String s) {
        Activity a = st.a;
        TextView b = text(st, s, 16, 0xFFFFFFFF, true);
        b.setGravity(Gravity.CENTER);
        b.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        b.setPadding(dp(a, 16), dp(a, 13), dp(a, 16), dp(a, 13));
        b.setFocusable(true);
        b.setClickable(true);
        b.setBackground(withFocus(a, gradient(a, 14, C_PINK, C_PINK_DARK, 0)));
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(b, 1.03f);
        return b;
    }

    private static void focusLater(State st, View v) {
        if (v == null) return;
        v.postDelayed(() -> {
            if (!st.d.isShowing()) return;
            // لا نطلب التركيز على خانة كتابة في الهاتف حتى لا تقفز لوحة المفاتيح
            v.requestFocus();
        }, 60);
    }

    private static int dp(Context a, float v) {
        return Math.round(v * a.getResources().getDisplayMetrics().density);
    }

    private static String clip(String s, int n) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > n ? s.substring(0, n) : s;
    }

    private static GradientDrawable rounded(Context a, float radiusDp, int color, int strokeColor, float strokeDp) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(a, radiusDp));
        g.setColor(color);
        if (strokeColor != 0) g.setStroke(dp(a, strokeDp), strokeColor);
        return g;
    }

    private static GradientDrawable gradient(Context a, float radiusDp, int from, int to, int strokeColor) {
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{from, to});
        g.setCornerRadius(dp(a, radiusDp));
        if (strokeColor != 0) g.setStroke(dp(a, 1.5f), strokeColor);
        return g;
    }

    /** إطار أبيض عند تركيز الريموت (نفس بقية شاشات المشغل). */
    private static Drawable withFocus(Context a, GradientDrawable normal) {
        GradientDrawable focused;
        try {
            focused = (GradientDrawable) normal.getConstantState().newDrawable().mutate();
        } catch (Throwable t) {
            return normal;
        }
        focused.setStroke(dp(a, 3), 0xFFFFFFFF);
        StateListDrawable s = new StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused}, focused);
        s.addState(new int[]{android.R.attr.state_pressed}, focused);
        s.addState(new int[]{}, normal);
        return s;
    }

    /** صف يلتف تلقائياً (خيارات بطول مختلف)، ويحترم اتجاه الكتابة (يبدأ من اليمين في العربية). */
    private static final class Flow extends ViewGroup {
        private final int gap;

        Flow(Context c, int gap) {
            super(c);
            this.gap = gap;
        }

        @Override
        protected void onMeasure(int widthSpec, int heightSpec) {
            int maxW = MeasureSpec.getSize(widthSpec) - getPaddingLeft() - getPaddingRight();
            int x = 0, y = 0, rowH = 0;
            for (int i = 0; i < getChildCount(); i++) {
                View ch = getChildAt(i);
                if (ch.getVisibility() == GONE) continue;
                ch.measure(MeasureSpec.makeMeasureSpec(maxW, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                int w = ch.getMeasuredWidth(), h = ch.getMeasuredHeight();
                if (x > 0 && x + w > maxW) { x = 0; y += rowH + gap; rowH = 0; }
                x += w + gap;
                rowH = Math.max(rowH, h);
            }
            setMeasuredDimension(MeasureSpec.getSize(widthSpec), y + rowH + getPaddingTop() + getPaddingBottom());
        }

        @Override
        protected void onLayout(boolean changed, int l, int t, int r, int b) {
            int maxW = r - l - getPaddingLeft() - getPaddingRight();
            boolean rtl = getLayoutDirection() == LAYOUT_DIRECTION_RTL;
            int x = 0, y = getPaddingTop(), rowH = 0;
            for (int i = 0; i < getChildCount(); i++) {
                View ch = getChildAt(i);
                if (ch.getVisibility() == GONE) continue;
                int w = ch.getMeasuredWidth(), h = ch.getMeasuredHeight();
                if (x > 0 && x + w > maxW) { x = 0; y += rowH + gap; rowH = 0; }
                int left = rtl ? (r - l - getPaddingRight() - x - w) : (getPaddingLeft() + x);
                ch.layout(left, y, left + w, y + h);
                x += w + gap;
                rowH = Math.max(rowH, h);
            }
        }
    }
}
