package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Outline;
import android.graphics.Paint;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.almezo.servers.R;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * نافذة VPN: زر تشغيل كبير، وقائمة الدول بأعلامها وسرعة كل منها. اختيار دولة يتصل بها فوراً.
 * النصوص والترتيب نفسها في player-vpn.js بمشغل الكمبيوتر.
 */
public final class VpnDialog {

    private final Activity a;
    private final boolean en;
    private final float d;
    private final NatDialog dialog;
    private final VpnPowerView power;
    private final TextView title, hint, atName;
    private final ImageView atFlag;
    private final View at;
    private final LinearLayout list;
    /** صفوف الدول برقم الخادم، والأول الاختيار التلقائي. */
    private final Map<String, Row> rows = new LinkedHashMap<>();
    private boolean loading = true, failed;

    private static final class Row {
        LinearLayout box;
        TextView name, sub, ping;
        Bars bars;
    }

    /** زر VPN في أي شاشة: يظهر متى أضاف المدير دولاً تعمل، ولونه حالة الاتصال. يعيد ما يُنادى عند إغلاق الشاشة. */
    static Runnable bind(Activity a, View button, ImageView icon, int offColor) {
        final ColorStateList off = icon.getImageTintList() != null ? icon.getImageTintList() : ColorStateList.valueOf(offColor);
        final Runnable paint = () -> {
            button.setVisibility(Vpn.available() ? View.VISIBLE : View.GONE);
            int s = Vpn.state();
            icon.setImageTintList(s == Vpn.OFF ? off : ColorStateList.valueOf(s == Vpn.ON ? 0xFF22C55E : s == Vpn.LOST ? 0xFFF87171 : 0xFFF59E0B));
            boolean e = Lang.isEnglish(a);
            button.setContentDescription(s == Vpn.ON ? (e ? "VPN, connected to " : "VPN متصل بخادم ") + Vpn.where() : "VPN");
        };
        button.setOnClickListener(v -> show(a));
        Vpn.start(a);
        Vpn.watch(paint);
        paint.run();
        return () -> Vpn.unwatch(paint);
    }

    public static void show(Activity a) {
        if (a == null || a.isFinishing() || a.isDestroyed()) return;
        new VpnDialog(a).open();
    }

    private VpnDialog(Activity a) {
        this.a = a;
        en = Lang.isEnglish(a);
        d = a.getResources().getDisplayMetrics().density;
        dialog = new NatDialog(a);
        dialog.setContentView(R.layout.nat_dialog_vpn);
        if (dialog.getWindow() != null) dialog.getWindow().setLayout(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        Ui.widenDialogCard(dialog, R.id.dialog_vpn_card, 780);
        power = dialog.findViewById(R.id.vpn_power);
        title = dialog.findViewById(R.id.vpn_state);
        hint = dialog.findViewById(R.id.vpn_hint);
        at = dialog.findViewById(R.id.vpn_at);
        atFlag = dialog.findViewById(R.id.vpn_at_flag);
        atName = dialog.findViewById(R.id.vpn_at_name);
        list = dialog.findViewById(R.id.vpn_list);
        round(atFlag, 4);

        // الشاشات القصيرة (الهاتف بالعرض): الجسم يأخذ ما بقي بعد الترويسة والسطر الأخير
        View body = dialog.findViewById(R.id.vpn_body);
        ViewGroup.LayoutParams lp = body.getLayoutParams();
        lp.height = Math.max(dp(232), Math.min(dp(340), Ui.screenH(a) - dp(178)));
        body.setLayoutParams(lp);
        if (lp.height < dp(290)) { // زر أصغر يترك مكاناً للنص
            ViewGroup.LayoutParams p = power.getLayoutParams();
            p.width = p.height = dp(108);
            power.setLayoutParams(p);
        }
    }

    private void open() {
        View close = dialog.findViewById(R.id.vpn_close);
        BaseActivity.applyFocusScale(close, 1.1f);
        BaseActivity.applyFocusScale(power, 1.05f);
        Fx.noRing(power);
        close.setOnClickListener(v -> dialog.dismiss());
        power.setOnClickListener(v -> {
            if (Vpn.state() == Vpn.OFF) Vpn.connect(a, Vpn.pick());
            else Vpn.disconnect(a);
        });
        final Runnable watch = this::refresh;
        dialog.setOnDismissListener(x -> Vpn.unwatch(watch));
        Vpn.watch(watch);
        load();
        refresh();
        dialog.show();
        power.requestFocus();
    }

    private void load() {
        loading = true;
        failed = false;
        Vpn.look(a, () -> {
            loading = false;
            failed = Vpn.exits().isEmpty();
            if (dialog.isShowing()) refresh();
        });
    }

    // ------------------------------------------------------------------ الرسم

    private void refresh() {
        if (a.isFinishing() || a.isDestroyed()) return;
        int s = Vpn.state();
        Vpn.Exit e = Vpn.current();
        String note = Vpn.note();
        power.setState(s);
        power.setContentDescription(s == Vpn.OFF ? tr("تشغيل VPN", "Turn on VPN") : tr("إيقاف VPN", "Turn off VPN"));
        title.setText(s == Vpn.ON ? tr("متصل", "Connected") : s == Vpn.CONNECTING ? tr("جارٍ الاتصال…", "Connecting…")
                : s == Vpn.LOST ? tr("انقطع الاتصال", "Connection lost") : tr("غير متصل", "Not connected"));
        title.setTextColor(s == Vpn.ON ? 0xFF4ADE80 : s == Vpn.CONNECTING ? 0xFFFCD34D : s == Vpn.LOST ? 0xFFFCA5A5 : 0xFFFFFFFF);
        boolean show = (s == Vpn.ON || s == Vpn.LOST) && e != null;
        at.setVisibility(show ? View.VISIBLE : View.GONE);
        if (show) {
            flag(atFlag, e.country);
            atName.setText(Vpn.where(e));
        }
        String text;
        if (s == Vpn.CONNECTING) text = Vpn.step();
        else if (!note.isEmpty()) text = note;
        else if (s == Vpn.ON) text = tr("قوائم سيرفرك وبثه تمر الآن من هناك.", "Your server's lists and streams now go through there.");
        else if (Vpn.AUTO.equals(Vpn.pick())) text = tr("اضغط زر التشغيل، ونختار لك أسرع دولة.", "Press the power button and we pick the fastest country for you.");
        else text = tr("اضغط زر التشغيل للاتصال، أو اختر دولة أخرى.", "Press the power button to connect, or choose another country.");
        hint.setText(text);
        hint.setTextColor(!note.isEmpty() && s != Vpn.CONNECTING ? 0xFFFCD34D : 0xFF94A3B8);
        rows();
    }

    private void rows() {
        List<Vpn.Exit> all = Vpn.exits();
        StringBuilder want = new StringBuilder(all.isEmpty() ? (failed ? "!" : "?") : Vpn.AUTO), have = new StringBuilder();
        for (Vpn.Exit e : all) want.append(',').append(e.id);
        for (String id : rows.keySet()) have.append(have.length() == 0 ? "" : ",").append(id);
        if (!want.toString().equals(have.toString())) build(all);
        if (all.isEmpty()) return;

        int s = Vpn.state();
        Vpn.Exit cur = Vpn.current();
        boolean auto = Vpn.AUTO.equals(Vpn.pick());
        Row first = rows.get(Vpn.AUTO);
        if (first != null) {
            first.box.setActivated(auto && s != Vpn.OFF);
            first.ping.setText(auto && s == Vpn.ON ? tr("متصل", "On") : "");
        }
        for (Vpn.Exit e : all) {
            Row r = rows.get(e.id);
            if (r == null) continue;
            boolean here = cur != null && cur.id.equals(e.id) && (s == Vpn.ON || s == Vpn.LOST);
            r.box.setActivated(here || !auto && s == Vpn.CONNECTING && e.id.equals(Vpn.pick()));
            r.ping.setText(e.ping > 0 ? "\u2066" + e.ping + " ms\u2069" : e.ping < 0 ? tr("لا يرد", "No answer") : "");
            r.ping.setTextColor(e.ping < 0 ? 0xFFFCA5A5 : 0xFF94A3B8);
            r.bars.set(e.ping <= 0 ? 0 : e.ping < 90 ? 4 : e.ping < 160 ? 3 : e.ping < 280 ? 2 : 1);
            String sub = here && s == Vpn.ON ? tr("متصل الآن", "Connected now") : e.city.isEmpty() ? e.name : e.city;
            r.sub.setText(sub);
            r.sub.setTextColor(here && s == Vpn.ON ? 0xFF86EFAC : 0xFF94A3B8);
            r.sub.setVisibility(sub.isEmpty() ? View.GONE : View.VISIBLE);
        }
    }

    private void build(List<Vpn.Exit> all) {
        View f = dialog.getCurrentFocus();
        boolean inside = f != null && f.getParent() == list;
        Object had = inside ? f.getTag() : null;
        list.removeAllViews();
        rows.clear();
        if (all.isEmpty()) {
            Row r = row(failed ? "!" : "?", null, failed ? tr("تعذر تحميل قائمة الدول", "Could not load the countries") : tr("جارٍ تحميل الدول…", "Loading the countries…"),
                    failed ? tr("اضغط هنا للمحاولة من جديد", "Press here to try again") : "", v -> { if (!loading) { load(); refresh(); } });
            r.bars.setVisibility(View.GONE);
        } else {
            Row first = row(Vpn.AUTO, null, tr("الأسرع تلقائيًا", "Fastest (automatic)"), tr("ينتقل وحده إلى دولة أخرى إذا توقفت", "Moves to another country by itself if one stops"),
                    v -> Vpn.connect(a, Vpn.AUTO));
            first.bars.setVisibility(View.GONE);
            first.ping.setTextColor(0xFF86EFAC);
            for (Vpn.Exit e : all) row(e.id, e, Vpn.where(e), "", v -> {
                Vpn.Exit cur = Vpn.current();
                if (Vpn.state() == Vpn.ON && Vpn.accepted() && cur != null && cur.id.equals(e.id) && e.id.equals(Vpn.pick())) return;
                Vpn.connect(a, e.id);
            });
        }
        if (inside) {
            View again = had == null ? null : list.findViewWithTag(had);
            (again != null ? again : list.getChildAt(0)).requestFocus();
        }
    }

    private Row row(String id, Vpn.Exit e, String name, String sub, View.OnClickListener click) {
        Row r = new Row();
        r.box = new LinearLayout(a);
        r.box.setTag(id);
        r.box.setGravity(Gravity.CENTER_VERTICAL);
        r.box.setBackgroundResource(R.drawable.nat_vpn_row);
        r.box.setPadding(dp(14), dp(8), dp(14), dp(8));
        r.box.setMinimumHeight(dp(56));
        r.box.setFocusable(true);
        r.box.setClickable(true);
        r.box.setOnClickListener(click);

        ImageView icon = new ImageView(a);
        LinearLayout.LayoutParams ip;
        if (e != null) {
            flag(icon, e.country);
            icon.setScaleType(ImageView.ScaleType.FIT_XY);
            round(icon, 5);
            ip = new LinearLayout.LayoutParams(dp(40), dp(30));
        } else {
            icon.setImageResource("!".equals(id) ? R.drawable.fa_rotate_right : R.drawable.fa_bolt);
            icon.setImageTintList(ColorStateList.valueOf(0xFFFBBF24));
            icon.setPadding(dp(8), dp(3), dp(8), dp(3));
            ip = new LinearLayout.LayoutParams(dp(40), dp(30));
        }
        ip.setMarginEnd(dp(14));
        r.box.addView(icon, ip);

        LinearLayout text = new LinearLayout(a);
        text.setOrientation(LinearLayout.VERTICAL);
        r.name = label(16.5f, 0xFFFFFFFF, R.font.tajawal_extrabold);
        r.name.setText(name);
        text.addView(r.name);
        r.sub = label(12.5f, 0xFF94A3B8, R.font.tajawal_medium);
        r.sub.setText(sub);
        if (sub.isEmpty()) r.sub.setVisibility(View.GONE);
        text.addView(r.sub);
        r.box.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        r.ping = label(12.5f, 0xFF94A3B8, R.font.tajawal_bold);
        LinearLayout.LayoutParams pp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        pp.setMarginStart(dp(8));
        r.box.addView(r.ping, pp);
        r.bars = new Bars(a);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(dp(20), dp(16));
        bp.setMarginStart(dp(9));
        r.box.addView(r.bars, bp);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        if (list.getChildCount() > 0) lp.topMargin = dp(8);
        list.addView(r.box, lp);
        BaseActivity.applyFocusScale(r.box, 1.02f);
        rows.put(id, r);
        return r;
    }

    private TextView label(float sp, int color, int font) {
        TextView t = new TextView(a);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setSingleLine(true);
        t.setEllipsize(TextUtils.TruncateAt.END);
        Ui.font(t, font);
        return t;
    }

    /** قوة الاتصال بأربعة أعمدة، مثل إشارة الهاتف. */
    private static final class Bars extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private int level;

        Bars(Context c) { super(c); }

        void set(int n) { if (n != level) { level = n; invalidate(); } }

        @Override
        protected void onDraw(Canvas c) {
            float w = getWidth() / 7f, h = getHeight();
            for (int i = 0; i < 4; i++) {
                p.setColor(i < level ? (level >= 3 ? 0xFF22C55E : level == 2 ? 0xFFFBBF24 : 0xFFF87171) : 0x33FFFFFF);
                float x = i * 2 * w;
                c.drawRoundRect(x, h * (0.72f - i * 0.24f), x + w * 1.1f, h, w * 0.4f, w * 0.4f, p);
            }
        }
    }

    private void flag(ImageView v, String country) {
        int id = a.getResources().getIdentifier("flag_" + country.toLowerCase(Locale.ROOT), "drawable", a.getPackageName());
        v.setImageTintList(null);
        v.setImageResource(id != 0 ? id : R.drawable.fa_shield_halved);
    }

    private void round(View v, int radius) {
        final float r = dp(radius);
        v.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View x, Outline o) { o.setRoundRect(0, 0, x.getWidth(), x.getHeight(), r); }
        });
        v.setClipToOutline(true);
    }

    private int dp(float v) { return Math.round(v * d); }

    private String tr(String ar, String english) { return en ? english : ar; }
}
