package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import com.almezo.servers.R;

import java.util.ArrayList;
import java.util.List;

/**
 * لوحة «لماذا لم يعمل؟» فوق المشغل بعد فشل نهائي: السبب الحقيقي (PlayDoctor) وما يفعله العميل، وأزرار
 * يصلها الريموت واللمس. كانت رسالة عابرة تقول دائماً إن السيرفر مشغول بالحلقة السابقة، ولو كان فيلماً أول
 * ما يُفتح. النصوص نفسها في mzFailText بمشغل الكمبيوتر (splayer.js).
 */
public final class FailPanel {

    /** أسباب يعرفها المشغل وحده، إضافة إلى أسباب PlayDoctor. */
    public static final String STOPPED = "stopped";
    /** نوع خاص بشاشة تسجيل الدخول بدل live وmovie وseries. */
    static final String LOGIN = "login";
    /** قائمة أو تفاصيل لم تصل: السبب نص في شاشة بلا أزرار. */
    static final String LIST = "list";

    public interface Host {
        void retry();
        /** الحلقة أو القناة التالية. */
        void next();
        void report(String issue, String note);
        /** تجديد الاشتراك أو التواصل معنا عبر واتساب. */
        void contact(boolean renew);
        void close();
    }

    private final Activity a;
    private final Host host;
    private final boolean en;
    private final float d;
    private final FrameLayout layer;
    private final LinearLayout box, row;
    private final FrameLayout badge;
    private final ImageView icon;
    private final ProgressBar busy;
    private final TextView title, name, text, code;
    private String kind = "movie";
    private boolean hasNext, compact;
    /** آخر سبب عُرض: نعود إليه إن لم ينجح تشغيل VPN. */
    private PlayDoctor.Result shown;
    private String shownName, shownExtra;
    private boolean vpnBusy;

    /** @param under العنصر الذي تُرسم اللوحة تحته (درج الإعدادات)، أو null لتكون الأعلى. */
    public FailPanel(Activity a, ViewGroup root, View under, Host host) {
        this.a = a;
        this.host = host;
        this.en = Lang.isEnglish(a);
        this.d = a.getResources().getDisplayMetrics().density;

        layer = new FrameLayout(a);
        layer.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xF50F172A, 0xF5020617}));
        layer.setClickable(true); // اللمس لا يمر إلى المشغل خلفها
        layer.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        layer.setVisibility(View.GONE);

        ScrollView scroll = new ScrollView(a); // النافذة المقسومة قصيرة: كل الأزرار تبقى قابلة للوصول
        scroll.setFillViewport(true);
        scroll.setFocusable(false);
        box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(24), dp(16), dp(24), dp(16));
        scroll.addView(box, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        layer.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        badge = new FrameLayout(a);
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(0x1FFBBF24);
        ring.setStroke(dp(1.5f), 0x66FBBF24);
        badge.setBackground(ring);
        icon = new ImageView(a);
        icon.setImageTintList(ColorStateList.valueOf(0xFFFBBF24));
        badge.addView(icon, new FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER));
        busy = new ProgressBar(a);
        busy.setIndeterminateTintList(ColorStateList.valueOf(0xFFFBBF24));
        badge.addView(busy, new FrameLayout.LayoutParams(dp(34), dp(34), Gravity.CENTER));
        box.addView(badge, new LinearLayout.LayoutParams(dp(64), dp(64)));

        title = label(21, Color.WHITE, R.font.tajawal_extrabold, 10);
        name = label(15, 0xFFFCD34D, R.font.tajawal_bold, 2);
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        text = label(16, 0xFFCBD5E1, R.font.tajawal_medium, 6);
        text.setLineSpacing(0, 1.25f);
        text.setMaxWidth(dp(600));

        row = new LinearLayout(a);
        row.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rlp.topMargin = dp(16);
        box.addView(row, rlp);

        code = label(12, 0xFF64748B, R.font.tajawal_medium, 14);

        int at = under != null ? root.indexOfChild(under) : -1;
        root.addView(layer, at < 0 ? root.getChildCount() : at,
                new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private int dp(float v) { return Math.round(v * d); }

    private TextView label(float sp, int color, int font, int top) {
        TextView t = new TextView(a);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        Ui.font(t, font);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(top);
        box.addView(t, lp);
        return t;
    }

    public boolean visible() { return layer.getVisibility() == View.VISIBLE; }

    /** أثناء الفحص (ثانية أو اثنتان): الأزرار تعمل من الآن، فلا ينتظر من يريد الإعادة أو الخروج. */
    public void checking(String itemName, String kind, boolean hasNext) {
        this.kind = kind;
        this.hasNext = hasNext;
        vpnBusy = false;
        fill(0, tr("تعذر التشغيل", "Playback failed"), itemName, tr("نتحقق من السبب…", "Checking the reason…"), "");
        buttons("", "", false, null, null);
        open();
    }

    /** @param extra سطر صغير لمن يصوّر الشاشة ويرسلها لنا: السيرفر والنسخة. */
    public void show(PlayDoctor.Result r, String itemName, String kind, boolean hasNext, String extra) {
        this.kind = kind;
        this.hasNext = hasNext;
        shown = r;
        shownName = itemName;
        shownExtra = extra;
        vpnBusy = false;
        String[] w = words(r, kind, en);
        String mark = (r.code > 0 ? r.why + "-" + r.code : r.why) + (r.exit.isEmpty() ? "" : " " + r.isp);
        fill(iconOf(r.why), w[0], itemName, w[1], tr("رمز المشكلة: ", "Problem code: ") + "\u2066" + mark + "\u2069"
                + (extra == null || extra.isEmpty() ? "" : " · " + extra));
        boolean renew = PlayDoctor.EXPIRED.equals(r.why);
        boolean contact = renew || PlayDoctor.DISABLED.equals(r.why) || PlayDoctor.WRONG.equals(r.why);
        boolean mine = LOGIN.equals(kind) || contact || PlayDoctor.OFFLINE.equals(r.why) || PlayDoctor.INUSE.equals(r.why) || PlayDoctor.VPN.equals(r.why);
        String note = r.isp.isEmpty() ? "" : tr("شركة الإنترنت: ", "Internet company: ") + r.isp;
        boolean off = !Vpn.on() && Vpn.available() && (PlayDoctor.BLOCKED.equals(r.why) || PlayDoctor.UNREACH.equals(r.why));
        // السبب من طريق VPN: دولة أخرى أو إيقافه، ولا شيء يُبلَّغ عنه
        boolean through = !r.exit.isEmpty() && Vpn.on();
        buttons(contact ? (renew ? "renew" : "contact") : "", off ? "on" : !through ? "" : Vpn.others() ? "other" : "off", !mine && !through,
                PlayDoctor.BLOCKED.equals(r.why) || PlayDoctor.UNREACH.equals(r.why) ? "السيرفر يرفض شبكتي" : "لا تفتح", note);
        open();
    }

    /** سبب يعرفه المشغل نفسه (صيغة لا يدعمها الجهاز) بنصه الجاهز. */
    public void showDevice(String heading, String body, String itemName, String kind, boolean hasNext, String extra) {
        this.kind = kind;
        this.hasNext = hasNext;
        vpnBusy = false;
        fill(R.drawable.fa_tv, heading, itemName, body, extra == null ? "" : extra);
        buttons("", "", true, "لا تفتح", "");
        open();
    }

    // ------------------------------------------------------------------ VPN من اللوحة نفسها

    private final Runnable vpnWatch = this::vpnStep;

    /** on: تشغيل VPN، وother: أسرع دولة غير الحالية، ثم إعادة المحاولة وحدها عند نجاح الاتصال. */
    private void vpn(String what) {
        if ("off".equals(what)) {
            Vpn.disconnect(a);
            host.retry();
            return;
        }
        vpnBusy = true;
        fill(0, tr("جارٍ تشغيل VPN", "Starting the VPN"), shownName, tr("لحظات من فضلك…", "One moment please…"), "");
        row.removeAllViews();
        row.setOrientation(LinearLayout.HORIZONTAL);
        TextView close = button("close", tr("إغلاق", "Close"), false, v -> host.close());
        row.addView(close, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)));
        if (!a.getWindow().getDecorView().isInTouchMode()) close.requestFocus();
        Vpn.watch(vpnWatch);
        if ("other".equals(what)) Vpn.another(a); else Vpn.connect(a, Vpn.pick());
    }

    private void vpnStep() {
        if (!vpnBusy || !visible() || a.isFinishing() || a.isDestroyed()) {
            Vpn.unwatch(vpnWatch);
            return;
        }
        int s = Vpn.state();
        if (s == Vpn.CONNECTING) {
            if (!Vpn.step().isEmpty()) text.setText(Vpn.step());
            return;
        }
        vpnBusy = false;
        Vpn.unwatch(vpnWatch);
        if (s == Vpn.ON && Vpn.accepted()) { host.retry(); return; }
        if (shown == null) { host.close(); return; }
        PlayDoctor.Result r = shown;
        if (s == Vpn.ON) { // اتصل، والسيرفر لا يرد عبره
            r = new PlayDoctor.Result(PlayDoctor.UNREACH, 0);
            r.exit = Vpn.where();
            r.isp = "VPN " + (Vpn.current() == null ? "" : Vpn.current().country);
        }
        boolean remote = inside(a.getCurrentFocus());
        show(r, shownName, kind, hasNext, shownExtra);
        if (!Vpn.note().isEmpty()) text.setText(Vpn.note());
        if (remote) row.getChildAt(0).requestFocus();
    }

    private void fill(int iconRes, String t, String n, String b, String mark) {
        boolean checking = iconRes == 0;
        busy.setVisibility(checking ? View.VISIBLE : View.GONE);
        icon.setVisibility(checking ? View.GONE : View.VISIBLE);
        if (!checking) icon.setImageResource(iconRes);
        title.setText(t);
        Lang.title(name, n == null ? "" : n);
        name.setMaxWidth(Math.max(dp(200), a.getResources().getDisplayMetrics().widthPixels - dp(120)));
        text.setText(b);
        code.setText(mark);
        applyCompact();
    }

    // ------------------------------------------------------------------ الأزرار

    private void buttons(String extra, String vpn, boolean report, String issue, String note) {
        // التركيز يبقى على الزر نفسه حين تصل نتيجة الفحص والمشاهد واقف عليه
        View f = a.getCurrentFocus();
        Object had = f != null && f.getParent() == row ? f.getTag() : null;
        row.removeAllViews();
        List<TextView> all = new ArrayList<>();
        if ("renew".equals(extra)) all.add(button("contact", tr("تجديد الاشتراك", "Renew subscription"), true, v -> host.contact(true)));
        else if ("contact".equals(extra)) all.add(button("contact", tr("تواصل معنا", "Contact us"), true, v -> host.contact(false)));
        if ("on".equals(vpn)) all.add(button("vpn", tr("شغّل VPN", "Turn on VPN"), true, v -> vpn("on")));
        else if ("other".equals(vpn)) all.add(button("vpn", tr("جرّب دولة أخرى", "Try another country"), true, v -> vpn("other")));
        else if ("off".equals(vpn)) all.add(button("vpn", tr("إيقاف VPN", "Turn off VPN"), true, v -> vpn("off")));
        all.add(button("retry", tr("إعادة المحاولة", "Try again"), all.isEmpty(), v -> host.retry()));
        if (hasNext) all.add(button("next", "live".equals(kind) ? tr("القناة التالية", "Next channel") : tr("الحلقة التالية", "Next episode"), false, v -> host.next()));
        if ("other".equals(vpn)) all.add(button("vpnoff", tr("إيقاف VPN", "Turn off VPN"), false, v -> vpn("off")));
        if (report) all.add(button("report", tr("أبلغنا بالمشكلة", "Report the problem"), false, v -> host.report(issue, note)));
        all.add(button("close", tr("إغلاق", "Close"), false, v -> host.close()));

        int width = 0;
        for (TextView b : all) {
            b.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED);
            width += b.getMeasuredWidth() + dp(10);
        }
        View root = (View) layer.getParent();
        int room = (root != null && root.getWidth() > 0 ? root.getWidth() : a.getResources().getDisplayMetrics().widthPixels) - dp(48);
        boolean stacked = width > room;
        row.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        for (int i = 0; i < all.size(); i++) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    stacked ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, dp(44));
            if (i > 0) { if (stacked) lp.topMargin = dp(8); else lp.setMarginStart(dp(10)); }
            row.addView(all.get(i), lp);
            if (had != null && had.equals(all.get(i).getTag())) all.get(i).requestFocus();
        }
    }

    private TextView button(String tag, String label, boolean main, View.OnClickListener click) {
        TextView b = new TextView(a);
        b.setTag(tag);
        b.setText(label);
        b.setTextSize(15);
        b.setTextColor(main ? 0xFF111827 : Color.WHITE);
        b.setGravity(Gravity.CENTER);
        b.setSingleLine(true);
        b.setPadding(dp(20), 0, dp(20), 0);
        b.setMinWidth(dp(96));
        b.setFocusable(true);
        b.setClickable(true);
        Ui.font(b, R.font.tajawal_extrabold);
        StateListDrawable s = new StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused}, shape(main ? 0xFFFCD34D : 0x40FFFFFF, Color.WHITE, 3));
        s.addState(new int[]{android.R.attr.state_pressed}, shape(main ? 0xFFFCD34D : 0x40FFFFFF, Color.WHITE, 2));
        s.addState(new int[]{}, shape(main ? 0xFFFBBF24 : 0x1AFFFFFF, main ? 0xFFFBBF24 : 0x47FFFFFF, 1.2f));
        b.setBackground(s);
        b.setOnClickListener(click);
        return b;
    }

    private GradientDrawable shape(int fill, int stroke, float w) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(22));
        g.setStroke(dp(w), stroke);
        return g;
    }

    // ------------------------------------------------------------------ الإظهار والريموت

    private void open() {
        if (visible()) return;
        layer.animate().cancel();
        layer.setAlpha(0f);
        layer.setVisibility(View.VISIBLE);
        layer.animate().alpha(1f).setDuration(180).start();
        ((ScrollView) layer.getChildAt(0)).scrollTo(0, 0);
    }

    /** بالريموت: التركيز على الزر الرئيسي. باللمس لا يظهر إطار تركيز. */
    public void focus() {
        if (visible() && row.getChildCount() > 0 && !inside(a.getCurrentFocus())) row.getChildAt(0).requestFocus();
    }

    public void hide() {
        if (!visible()) return;
        vpnBusy = false;
        Vpn.unwatch(vpnWatch);
        layer.animate().cancel();
        layer.setVisibility(View.GONE);
        row.removeAllViews();
    }

    /** النافذة الصغيرة: الأيقونة والعنوان فقط. */
    public void compact(boolean on) {
        compact = on;
        applyCompact();
    }

    private void applyCompact() {
        int rest = compact ? View.GONE : View.VISIBLE;
        name.setVisibility(compact || name.getText().length() == 0 ? View.GONE : View.VISIBLE);
        text.setVisibility(rest);
        row.setVisibility(rest);
        code.setVisibility(compact || code.getText().length() == 0 ? View.GONE : View.VISIBLE);
        title.setTextSize(compact ? 13 : 21);
        ViewGroup.LayoutParams lp = badge.getLayoutParams();
        lp.width = lp.height = dp(compact ? 40 : 64);
        badge.setLayoutParams(lp);
    }

    private boolean inside(View v) {
        for (; v != null; v = v.getParent() instanceof View ? (View) v.getParent() : null) if (v == layer) return true;
        return false;
    }

    /** true = عالجت اللوحة الزر. أزرار القنوات والتشغيل في الريموت تكمل طريقها للمشغل. */
    public boolean key(int keyCode) {
        if (!visible() || compact) return false;
        View f = a.getCurrentFocus();
        switch (keyCode) {
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE:
                host.close();
                return true;
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
                if (inside(f)) Fx.move(layer, f, Fx.directionOf(keyCode));
                else focus();
                return true;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (inside(f)) f.performClick();
                else focus();
                return true;
            default:
                return false;
        }
    }

    // ------------------------------------------------------------------ النصوص

    private String tr(String ar, String english) { return en ? english : ar; }

    private static int iconOf(String why) {
        switch (why) {
            case PlayDoctor.OFFLINE: return R.drawable.fa_wifi;
            case PlayDoctor.UNREACH: return R.drawable.fa_plug_circle_xmark;
            case PlayDoctor.BLOCKED:
            case PlayDoctor.EXIT:
            case PlayDoctor.VPN: return R.drawable.fa_shield_halved;
            case PlayDoctor.INUSE: return R.drawable.fa_user_lock;
            case PlayDoctor.EXPIRED: return R.drawable.fa_calendar_xmark;
            case PlayDoctor.DISABLED:
            case PlayDoctor.WRONG: return R.drawable.fa_user_slash;
            case PlayDoctor.SERVER: return R.drawable.fa_server;
            case PlayDoctor.ITEM: return R.drawable.fa_ban;
            case PlayDoctor.MISSING: return R.drawable.fa_file_circle_xmark;
            case PlayDoctor.FILE: return R.drawable.fa_file_circle_exclamation;
            case STOPPED: return R.drawable.fa_tower_broadcast;
            default: return R.drawable.fa_hourglass_half;
        }
    }

    /** {العنوان، الشرح} لكل سبب: ما حدث فعلاً، ثم ما يفعله العميل. */
    static String[] words(PlayDoctor.Result r, String kind, boolean en) {
        boolean live = "live".equals(kind), series = "series".equals(kind), list = LIST.equals(kind), login = LOGIN.equals(kind) || list;
        if (!r.exit.isEmpty()) return exitWords(r, list, en);
        // زر VPN جاهز: نعرضه حلاً أول. في القوائم لا زر على الشاشة نفسها، فنذكر مكانه
        boolean vpn = Vpn.available() && !Vpn.on();
        String where = list ? (en ? " from the home screen" : " من الصفحة الرئيسية") : "";
        // مسافات اسم الشركة لا ينقطع السطر عندها، وإلا انقلب القوسان بين سطرين
        String isp = r.isp.isEmpty() ? "" : " \u2068(" + r.isp.replace(' ', '\u00A0') + ")\u2069";
        String other = live ? "قناة أخرى" : series ? "حلقة أخرى" : "فيلمًا آخر";
        String thing = live ? "channel" : series ? "episode" : "movie";
        switch (r.why) {
            case PlayDoctor.OFFLINE:
                return en ? new String[]{"No internet connection", "Check your Wi-Fi or mobile data" + (login ? ", then try again." : ". The player continues by itself when the internet is back.")}
                        : new String[]{"لا يوجد اتصال بالإنترنت", "تحقق من الواي فاي أو بيانات الهاتف" + (login ? "، ثم أعد المحاولة." : ". يكمل المشغل وحده فور عودة الإنترنت.")};
            case PlayDoctor.UNREACH:
                if (vpn) return en ? new String[]{"Cannot reach the server", "Your internet works, but the server does not answer on your network" + isp
                        + ". Your internet company may be blocking it: turn on the VPN" + where + " to open the server on your network. If it still does not answer, the server may be down for a while."}
                        : new String[]{"تعذر الوصول إلى السيرفر", "الإنترنت يعمل عندك، لكن السيرفر لا يرد على شبكتك" + isp
                        + ". قد تكون شركة الإنترنت تحجبه: شغّل VPN" + where + " ليفتح السيرفر على شبكتك. إن بقي لا يرد فهو متوقف مؤقتًا."};
                return en ? new String[]{"Cannot reach the server", "Your internet works, but the server does not answer on your network" + isp
                        + ". It may be down for a while, or your internet company may be blocking it. Try again later, or use another network such as mobile data."}
                        : new String[]{"تعذر الوصول إلى السيرفر", "الإنترنت يعمل عندك، لكن السيرفر لا يرد على شبكتك" + isp
                        + ". قد يكون متوقفًا مؤقتًا، أو أن شركة الإنترنت تحجبه. أعد المحاولة بعد قليل، أو جرّب شبكة أخرى مثل بيانات الهاتف."};
            case PlayDoctor.BLOCKED:
                if (vpn) return en ? new String[]{"The server refuses this internet network", (r.accountOk ? "Your subscription is fine, but the server refuses connections from your current network"
                        : "The server refuses every connection from your current network") + isp
                        + ". Turn on the VPN" + where + " to open the server on your network, or try another network such as mobile data."}
                        : new String[]{"السيرفر لا يقبل شبكة الإنترنت هذه", (r.accountOk ? "اشتراكك سليم، لكن السيرفر يرفض الاتصال من شبكتك الحالية"
                        : "يرفض السيرفر أي اتصال من شبكتك الحالية") + isp
                        + ". شغّل VPN" + where + " ليفتح السيرفر على شبكتك، أو جرّب شبكة أخرى مثل بيانات الهاتف."};
                return en ? new String[]{"The server refuses this internet network", (r.accountOk ? "Your subscription is fine, but the server refuses connections from your current network"
                        : "The server refuses every connection from your current network") + isp
                        + ". Try another network such as mobile data, or switch your router off for a minute and on again."}
                        : new String[]{"السيرفر لا يقبل شبكة الإنترنت هذه", (r.accountOk ? "اشتراكك سليم، لكن السيرفر يرفض الاتصال من شبكتك الحالية"
                        : "يرفض السيرفر أي اتصال من شبكتك الحالية") + isp
                        + ". جرّب شبكة أخرى مثل بيانات الهاتف، أو أطفئ الراوتر دقيقة ثم شغّله."};
            case PlayDoctor.VPN:
                return en ? new String[]{"The server refuses the VPN on your device", "Turn the VPN off, or choose another country in it, then try again."}
                        : new String[]{"السيرفر لا يقبل برنامج VPN الذي يعمل على جهازك", "أوقف برنامج VPN، أو غيّر الدولة فيه، ثم أعد المحاولة."};
            case PlayDoctor.INUSE:
                if (r.recent) return en ? new String[]{"The server still counts your subscription as in use", "It has not closed what you were watching a moment ago yet, or your subscription is open on another device. Wait a minute, then try again."}
                        : new String[]{"ما زال السيرفر يحسب اشتراكك قيد الاستعمال", "لم يُغلق بعد ما كنت تشاهده قبل قليل، أو أن اشتراكك مفتوح على جهاز آخر. انتظر دقيقة، ثم أعد المحاولة."};
                if (en) return new String[]{"Your subscription is playing on another device", r.devices <= 1
                        ? "Your subscription allows one device at a time. Close it on the other device, then try again."
                        : "Your subscription allows " + r.devices + " devices at a time, and all of them are in use. Close one, then try again."};
                return new String[]{"اشتراكك يعمل الآن على جهاز آخر", r.devices <= 1
                        ? "يسمح اشتراكك بجهاز واحد في الوقت نفسه. أغلقه على الجهاز الآخر، ثم أعد المحاولة."
                        : r.devices == 2 ? "يسمح اشتراكك بجهازين في الوقت نفسه، وكلاهما يعمل الآن. أغلق أحدهما، ثم أعد المحاولة."
                        : "يسمح اشتراكك بعدد " + Ui.arCount(r.devices, "جهاز", "جهازين", "أجهزة", "جهازًا") + " في الوقت نفسه، وكلها تعمل الآن. أغلق أحدها، ثم أعد المحاولة."};
            case PlayDoctor.EXPIRED:
                return en ? new String[]{"Your subscription on this server has ended", "Renew your subscription, then " + (login ? "try" : "play") + " again."}
                        : new String[]{"انتهى اشتراكك في هذا السيرفر", "جدّد اشتراكك، ثم أعد " + (login ? "المحاولة." : "التشغيل.")};
            case PlayDoctor.DISABLED:
                return en ? new String[]{"The server has suspended your subscription", "Contact us to find out why and get it working again."}
                        : new String[]{"أوقف السيرفر اشتراكك", "تواصل معنا لمعرفة السبب وإعادة تشغيله."};
            case PlayDoctor.WRONG:
                return en ? new String[]{"The server does not recognise your account", "The password may have changed, or the account was removed. Contact us, or sign in with your new details."}
                        : new String[]{"السيرفر لم يتعرف على حسابك", "ربما تغيّرت كلمة المرور أو حُذف الحساب. تواصل معنا، أو سجّل الدخول ببياناتك الجديدة."};
            case PlayDoctor.SERVER: {
                String n = r.code >= 400 ? " \u2068(" + r.code + ")\u2069" : "";
                return en ? new String[]{"Temporary server problem" + n, "The problem is on the server, not your device or your internet. Try again in a little while."}
                        : new String[]{"في السيرفر عطل مؤقت" + n, "المشكلة من السيرفر نفسه، لا من جهازك ولا من الإنترنت عندك. أعد المحاولة بعد قليل."};
            }
            case PlayDoctor.ITEM:
                return en ? new String[]{"The server refuses to play this " + thing, "Your subscription is fine and other content works. Try another one, and report this to us so we can fix it."}
                        : new String[]{"السيرفر يرفض تشغيل " + (live ? "هذه القناة" : series ? "هذه الحلقة" : "هذا الفيلم"),
                        "اشتراكك سليم، وبقية المحتوى يعمل. جرّب " + other + "، وأبلغنا لنصلح المشكلة."};
            case PlayDoctor.MISSING:
                if (live) return en ? new String[]{"This channel is not working now", "The server is not sending it right now. Try another channel, or come back later."}
                        : new String[]{"هذه القناة لا تعمل الآن", "لا يرسل السيرفر بثها الآن. جرّب قناة أخرى، أو عُد إليها بعد قليل."};
                return en ? new String[]{"This " + thing + " is not on the server right now", "The file was removed from the server or has not been uploaded yet. Try another one, or report the problem to us."}
                        : new String[]{(series ? "ملف هذه الحلقة" : "هذا الفيلم") + " غير موجود على السيرفر الآن",
                        "حُذف الملف من السيرفر، أو لم يُرفع بعد. جرّب " + other + "، أو أبلغنا بالمشكلة."};
            case PlayDoctor.FILE:
                if (live) return en ? new String[]{"This channel's stream is damaged", "The server is sending a stream that cannot be read. Try another channel, or report the problem to us."}
                        : new String[]{"بث هذه القناة فيه مشكلة", "يرسل السيرفر بثًا لا يمكن قراءته. جرّب قناة أخرى، أو أبلغنا بالمشكلة."};
                return en ? new String[]{"The file on the server is damaged", "This " + thing + " cannot be read. Try again later, or report the problem to us."}
                        : new String[]{"الملف على السيرفر فيه مشكلة", "لا يمكن قراءة " + (series ? "هذه الحلقة" : "هذا الفيلم") + ". أعد المحاولة بعد قليل، أو أبلغنا بالمشكلة."};
            case STOPPED:
                return en ? new String[]{live ? "The server stopped this channel" : "The server stopped the stream", live ? "Try another channel, or try again in a moment." : "Try again in a moment to continue from the same position."}
                        : new String[]{live ? "توقفت القناة من السيرفر" : "توقف البث من السيرفر", live ? "جرّب قناة أخرى، أو أعد المحاولة بعد قليل." : "أعد المحاولة بعد قليل لتكمل من الموضع نفسه."};
            default:
                return en ? new String[]{"The server is refusing playback right now", "Try again in a moment. If it keeps happening, try another internet network, or report the problem to us."}
                        : new String[]{"السيرفر يرفض التشغيل الآن", "أعد المحاولة بعد لحظات. إن تكرر ذلك فجرّب شبكة إنترنت أخرى، أو أبلغنا بالمشكلة."};
        }
    }

    /** VPN الميزو كان يعمل: السبب من طريقه، والحل دولة أخرى أو إيقافه. */
    private static String[] exitWords(PlayDoctor.Result r, boolean list, boolean en) {
        String where = list ? (en ? " from the VPN button on the home screen" : " من زر VPN في الصفحة الرئيسية") : "";
        if (PlayDoctor.EXIT.equals(r.why)) return en
                ? new String[]{"The VPN server is not answering", "The connection to " + r.exit + " stopped. Try another country, or turn the VPN off" + where + "."}
                : new String[]{"خادم VPN لا يرد", "توقف الاتصال بخادم " + r.exit + ". جرّب دولة أخرى، أو أوقف VPN" + where + "."};
        if (PlayDoctor.UNREACH.equals(r.why)) return en
                ? new String[]{"The server does not answer through the VPN", "The VPN is connected to " + r.exit + ", but the server does not answer from there. It may be down for a while. Try another country, or turn the VPN off" + where + "."}
                : new String[]{"السيرفر لا يرد عبر VPN", "اتصل VPN بخادم " + r.exit + "، لكن السيرفر لا يرد من هناك. قد يكون متوقفًا مؤقتًا. جرّب دولة أخرى، أو أوقف VPN" + where + "."};
        return en
                ? new String[]{"The server refuses the VPN country", (r.accountOk ? "Your subscription is fine, but the server" : "The server") + " does not accept connections from " + r.exit + ". Try another country, or turn the VPN off" + where + "."}
                : new String[]{"السيرفر لا يقبل دولة VPN هذه", (r.accountOk ? "اشتراكك سليم، لكن السيرفر" : "السيرفر") + " لا يقبل الاتصال من خادم " + r.exit + ". جرّب دولة أخرى، أو أوقف VPN" + where + "."};
    }

    /** السبب نفسه مكان قائمة أو حلقات لم تصل: العنوان في سطر، وما يفعله العميل تحته. */
    static String lines(Context c, PlayDoctor.Result r) {
        String[] w = words(r, LIST, Lang.isEnglish(c));
        return w[0] + "\n" + w[1];
    }
}
