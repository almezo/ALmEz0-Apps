package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.InputFilter;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.content.res.ResourcesCompat;

import com.almezo.servers.PlayerActivity;
import com.almezo.servers.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * «لحظاتي»: زر ⭐ في المشغل يحفظ دقيقة من فيلم أو حلقة (مع ملاحظة اختيارية)، والقائمة (قسم «⭐ لحظاتي»
 * في الأفلام والمسلسلات) ترجّع العميل لنفس الثانية. محفوظة على الجهاز لكل حساب، بلا أي طلب للسيرفر
 * غير تشغيل المحتوى نفسه. نفس فكرة MizoMoments في مشغل الويب والكمبيوتر.
 */
public final class Moments {

    private static final String PREFS = "almezo_moments";
    private static final int MAX = 60;

    private static final int C_TEXT = 0xFFF1F5F9, C_MUTED = 0xFF94A3B8, C_GOLD = 0xFFFBBF24, C_GOLD_LT = 0xFFFDE68A;

    private Moments() { }

    public static final class Item {
        public String id, type, sid, contentKey, ext, title, poster, note;
        public long posMs, at;

        JSONObject toJson() throws Exception {
            return new JSONObject().put("id", id).put("type", type).put("sid", sid).put("contentKey", contentKey)
                    .put("ext", ext).put("title", title).put("poster", poster).put("note", note)
                    .put("posMs", posMs).put("at", at);
        }

        static Item of(JSONObject o) {
            if (o == null) return null;
            Item i = new Item();
            i.id = o.optString("id");
            i.type = o.optString("type");
            i.sid = o.optString("sid");
            i.contentKey = o.optString("contentKey");
            i.ext = o.optString("ext", "mp4");
            i.title = o.optString("title");
            i.poster = o.optString("poster");
            i.note = o.optString("note");
            i.posMs = o.optLong("posMs");
            i.at = o.optLong("at");
            return i.id.isEmpty() || i.sid.isEmpty() ? null : i;
        }
    }

    // ------------------------------------------------------------------ التخزين

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String accId(Context c) {
        try {
            Models.Account a = new Store(c).active();
            return a != null && a.id != null ? a.id : "";
        } catch (Throwable t) {
            return "";
        }
    }

    public static List<Item> list(Context c) {
        List<Item> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("list_" + accId(c), "[]"));
            for (int i = 0; i < arr.length(); i++) {
                Item it = Item.of(arr.optJSONObject(i));
                if (it != null) out.add(it);
            }
        } catch (Exception ignored) { }
        return out;
    }

    private static void save(Context c, List<Item> l) {
        try {
            JSONArray arr = new JSONArray();
            for (int i = 0; i < l.size() && i < MAX; i++) arr.put(l.get(i).toJson());
            prefs(c).edit().putString("list_" + accId(c), arr.toString()).apply();
        } catch (Exception ignored) { }
    }

    /** يحفظ لحظة (نفس المحتوى ونفس الثانية تقريباً: تُحدَّث بدل التكرار). */
    public static Item add(Context c, String type, String sid, String contentKey, String ext, String title,
                           String poster, long posMs, String note) {
        if (sid == null || sid.isEmpty() || !(Models.VOD.equals(type) || Models.SERIES.equals(type))) return null;
        Item m = new Item();
        m.id = "m" + Long.toString(System.currentTimeMillis(), 36);
        m.type = type;
        m.sid = sid;
        m.contentKey = contentKey == null ? "" : contentKey;
        m.ext = ext == null || ext.isEmpty() ? "mp4" : ext;
        m.title = title == null ? "" : (title.length() > 140 ? title.substring(0, 140) : title);
        m.poster = poster == null ? "" : poster;
        m.posMs = Math.max(0, posMs);
        String n = note == null ? "" : note.replaceAll("\\s+", " ").trim();
        m.note = n.length() > 80 ? n.substring(0, 80) : n;
        m.at = System.currentTimeMillis();
        List<Item> l = list(c);
        for (int i = l.size() - 1; i >= 0; i--) {
            Item x = l.get(i);
            if (x.type.equals(m.type) && x.sid.equals(m.sid) && Math.abs(x.posMs - m.posMs) < 5000) l.remove(i);
        }
        l.add(0, m);
        save(c, l);
        return m;
    }

    public static void remove(Context c, String id) {
        List<Item> l = list(c);
        for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).id.equals(id)) l.remove(i);
        save(c, l);
    }

    public static String clock(long ms) {
        long s = Math.max(0, ms / 1000);
        return String.format(Locale.US, "%02d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60);
    }

    /** يشغّل اللحظة: الملف المنزّل إن وُجد، وإلا من السيرفر؛ والمشغل يبدأ من ثانيتها. */
    public static void play(Activity a, Item m) {
        if (a == null || m == null) return;
        Store store = new Store(a);
        Models.Account acc = store.active();
        if (acc == null) return;
        String local = m.contentKey.isEmpty() ? null : Downloads.get(a).localFileFor(m.contentKey, acc.id);
        String url = local != null ? Uri.fromFile(new java.io.File(local)).toString()
                : new Xtream(a, acc).streamUrl(m.type, m.sid, m.ext);
        PlayQueue.single(new PlayQueue.Entry(url, m.title, m.poster, m.contentKey.isEmpty() ? null : m.contentKey, m.sid, m.type));
        Intent i = new Intent(a, PlayerActivity.class);
        i.putExtra("queue", true);
        i.putExtra("videoUrl", url);
        i.putExtra("title", m.title);
        i.putExtra("posterUrl", m.poster == null ? "" : m.poster);
        i.putExtra("isLive", false);
        i.putExtra("isTv", Store.isTvMode(a));
        i.putExtra("momentMs", Math.max(0, m.posMs - 2000));
        a.startActivity(i);
    }

    // ------------------------------------------------------------------ نافذة الحفظ (من المشغل)

    public interface Done { void on(String noteOrNull); }

    /** ملاحظة اختيارية ثم حفظ؛ null عند الإلغاء. */
    public static void askNote(Activity a, long posMs, Done done) {
        final boolean en = Lang.isEnglish(a);
        final NatDialog d = new NatDialog(a);
        LinearLayout card = new LinearLayout(a);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(a, 20), dp(a, 18), dp(a, 20), dp(a, 18));
        card.setBackground(rounded(a, 18, 0xF5141B2B, 0x80FBBF24, 1.5f));
        card.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);

        card.addView(text(a, "⭐ " + (en ? "Save this moment" : "احفظ هذه اللحظة"), 19, C_TEXT, true));
        TextView at = text(a, (en ? "At " : "الدقيقة ") + clock(posMs), 15, C_GOLD_LT, true);
        at.setPadding(0, dp(a, 6), 0, 0);
        card.addView(at);

        final EditText note = new EditText(a);
        note.setHint(en ? "Note (optional) — e.g. my favourite scene" : "ملاحظة (اختياري) — مثلًا: المشهد الذي أعجبني");
        note.setHintTextColor(0xFF64748B);
        note.setTextColor(0xFFFFFFFF);
        note.setTextSize(15);
        note.setSingleLine(true);
        note.setImeOptions(EditorInfo.IME_ACTION_DONE);
        note.setFilters(new InputFilter[]{new InputFilter.LengthFilter(80)});
        note.setPadding(dp(a, 12), dp(a, 10), dp(a, 12), dp(a, 10));
        note.setBackground(rounded(a, 12, 0x59000000, 0x2EFFFFFF, 1.5f));
        LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        nlp.topMargin = dp(a, 14);
        card.addView(note, nlp);

        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        final TextView save = button(a, en ? "Save" : "حفظ", true);
        final TextView cancel = button(a, en ? "Cancel" : "إلغاء", false);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        blp.setMargins(dp(a, 5), 0, dp(a, 5), 0);
        row.addView(save, blp);
        row.addView(cancel, new LinearLayout.LayoutParams(blp));
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rlp.topMargin = dp(a, 16);
        card.addView(row, rlp);

        final boolean[] finished = {false};
        final Runnable ok = () -> {
            if (finished[0]) return;
            finished[0] = true;
            d.dismiss();
            done.on(note.getText().toString());
        };
        save.setOnClickListener(v -> ok.run());
        cancel.setOnClickListener(v -> d.dismiss());
        note.setOnEditorActionListener((v, actionId, ev) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                ok.run();
                return true;
            }
            return false;
        });
        d.setOnDismissListener(x -> {
            if (finished[0]) return;
            finished[0] = true;
            done.on(null);
        });
        d.setContentView(card);
        Fx.install(d.getWindow());
        DisplayMetrics dm = a.getResources().getDisplayMetrics();
        if (d.getWindow() != null) {
            d.getWindow().setLayout(Math.min(Ui.screenW(a) - dp(a, 32), dp(a, 440)), ViewGroup.LayoutParams.WRAP_CONTENT);
            d.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        Fx.setFocusScale(save, 1.06f);
        Fx.setFocusScale(cancel, 1.06f);
        d.show();
        // على التلفاز: التركيز على «حفظ» (الكتابة بالريموت متعبة)؛ على التلفون: خانة الملاحظة
        (Store.isTvMode(a) ? save : note).requestFocus();
    }

    // ------------------------------------------------------------------ القائمة (قسم «⭐ لحظاتي» في الأفلام والمسلسلات)

    public static int count(Context c) {
        return list(c).size();
    }

    public static void show(Activity a) {
        show(a, null);
    }

    /** onClosed: يُستدعى لما تتسكر النافذة (مثلاً لتحديث عدد القسم بعد الحذف). */
    public static void show(Activity a, Runnable onClosed) {
        if (a == null || a.isFinishing()) return;
        final boolean en = Lang.isEnglish(a);
        final NatDialog d = new NatDialog(a);
        LinearLayout root = new LinearLayout(a);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackground(rounded(a, 22, 0xFA151A27, 0x66FBBF24, 1.5f));
        root.setLayoutDirection(en ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        root.setClipToOutline(true);

        LinearLayout head = new LinearLayout(a);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(dp(a, 18), dp(a, 14), dp(a, 18), dp(a, 12));
        TextView ico = text(a, "⭐", 22, 0xFFFFFFFF, false);
        ico.setGravity(Gravity.CENTER);
        ico.setBackground(oval(0xFFF59E0B));
        head.addView(ico, new LinearLayout.LayoutParams(dp(a, 42), dp(a, 42)));
        LinearLayout ht = new LinearLayout(a);
        ht.setOrientation(LinearLayout.VERTICAL);
        ht.setPadding(dp(a, 12), 0, dp(a, 12), 0);
        ht.addView(text(a, en ? "My moments" : "لحظاتي", 20, C_TEXT, true));
        TextView sub = text(a, en ? "Scenes you saved — tap one to jump back to the exact second"
                : "المشاهد التي حفظتها — اضغط على أي منها لتعود إلى الثانية نفسها", 12.5f, 0xFFCBD5E1, false);
        ht.addView(sub);
        head.addView(ht, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        final TextView close = text(a, "✕", 16, 0xFFE2E8F0, true);
        close.setGravity(Gravity.CENTER);
        close.setFocusable(true);
        close.setClickable(true);
        close.setBackground(withFocus(a, ovalStroke(a)));
        close.setOnClickListener(v -> d.dismiss());
        head.addView(close, new LinearLayout.LayoutParams(dp(a, 38), dp(a, 38)));
        root.addView(head);

        View line = new View(a);
        line.setBackgroundColor(0x14FFFFFF);
        root.addView(line, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(a, 1)));

        ScrollView scroll = new ScrollView(a);
        final LinearLayout body = new LinearLayout(a);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(a, 16), dp(a, 12), dp(a, 16), dp(a, 16));
        scroll.addView(body);
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        final Runnable[] paint = new Runnable[1];
        paint[0] = () -> {
            body.removeAllViews();
            List<Item> l = list(a);
            if (l.isEmpty()) {
                TextView e = text(a, en ? "No saved moments yet. While watching a movie or episode, press ⭐ at the top of the player and come back to it here with one tap."
                        : "لا توجد لحظات محفوظة. أثناء مشاهدة فيلم أو حلقة اضغط ⭐ أعلى المشغل، ثم عُد إليها من هنا بضغطة واحدة.", 14, 0xFFCBD5E1, false);
                e.setGravity(Gravity.CENTER);
                e.setLineSpacing(0, 1.3f);
                e.setPadding(dp(a, 10), dp(a, 26), dp(a, 10), dp(a, 26));
                body.addView(e);
                close.requestFocus();
                return;
            }
            View first = null;
            for (final Item m : l) {
                LinearLayout row = new LinearLayout(a);
                row.setOrientation(LinearLayout.HORIZONTAL);
                LinearLayout item = new LinearLayout(a);
                item.setOrientation(LinearLayout.HORIZONTAL);
                item.setGravity(Gravity.CENTER_VERTICAL);
                item.setPadding(dp(a, 10), dp(a, 10), dp(a, 10), dp(a, 10));
                item.setFocusable(true);
                item.setClickable(true);
                item.setBackground(withFocus(a, rounded(a, 14, 0x0AFFFFFF, 0x1AFFFFFF, 1.5f)));
                ImageView cover = new ImageView(a);
                cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
                cover.setBackground(rounded(a, 8, 0x0FFFFFFF, 0, 0));
                cover.setClipToOutline(true);
                if (m.poster != null && !m.poster.isEmpty()) {
                    try { Ui.loadImage(cover, m.poster, Ui.logoPlaceholder()); } catch (Throwable ignored) { }
                } else {
                    cover.setImageResource(R.drawable.fa_star);
                    cover.setColorFilter(C_GOLD);
                    cover.setPadding(dp(a, 14), dp(a, 14), dp(a, 14), dp(a, 14));
                }
                item.addView(cover, new LinearLayout.LayoutParams(dp(a, 54), dp(a, 78)));
                LinearLayout info = new LinearLayout(a);
                info.setOrientation(LinearLayout.VERTICAL);
                info.setPadding(dp(a, 12), 0, dp(a, 8), 0);
                TextView t = text(a, m.title.isEmpty() ? (en ? "Untitled" : "بدون اسم") : Lang.title(a, m.title), 15, C_TEXT, true);
                Lang.keep(t, true);
                t.setMaxLines(1);
                t.setEllipsize(TextUtils.TruncateAt.END);
                info.addView(t);
                String kind = Models.SERIES.equals(m.type) ? (en ? "📺 Episode" : "📺 حلقة") : (en ? "🎬 Movie" : "🎬 فيلم");
                TextView meta = text(a, kind + " · " + (en ? "at " : "الدقيقة ") + "⁦" + clock(m.posMs) + "⁩", 12.5f, 0xFFCBD5E1, false);
                meta.setPadding(0, dp(a, 4), 0, 0);
                info.addView(meta);
                if (!m.note.isEmpty()) {
                    TextView n = text(a, "«" + m.note + "»", 13, C_GOLD, false);
                    n.setMaxLines(1);
                    n.setEllipsize(TextUtils.TruncateAt.END);
                    n.setPadding(0, dp(a, 4), 0, 0);
                    info.addView(n);
                }
                // English titles inside the Arabic list must still start from the right.
                for (int k = 0; k < info.getChildCount(); k++) {
                    View ch = info.getChildAt(k);
                    // App language, not the phone's: an English phone running the Arabic UI must still read RTL.
                    ch.setTextDirection(en ? View.TEXT_DIRECTION_LTR : View.TEXT_DIRECTION_RTL);
                    ch.setTextAlignment(View.TEXT_ALIGNMENT_TEXT_START);
                }
                item.addView(info, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
                item.addView(text(a, "▶", 18, C_GOLD, true));
                item.setOnClickListener(v -> { d.dismiss(); play(a, m); });
                row.addView(item, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));

                TextView del = text(a, "🗑", 18, 0xFFFFFFFF, false);
                del.setGravity(Gravity.CENTER);
                del.setFocusable(true);
                del.setClickable(true);
                del.setContentDescription(en ? "Delete" : "حذف");
                del.setBackground(withFocus(a, rounded(a, 14, 0x14EF4444, 0x4DEF4444, 1.5f)));
                del.setOnClickListener(v -> { remove(a, m.id); paint[0].run(); });
                LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(dp(a, 52), ViewGroup.LayoutParams.MATCH_PARENT);
                dlp.setMarginStart(dp(a, 8));
                row.addView(del, dlp);

                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                lp.bottomMargin = dp(a, 10);
                body.addView(row, lp);
                Fx.setFocusScale(item, 1.02f);
                Fx.setFocusScale(del, 1.06f);
                if (first == null) first = item;
            }
            if (first != null) first.requestFocus();
        };

        d.setContentView(root);
        Fx.install(d.getWindow());
        DisplayMetrics dm = a.getResources().getDisplayMetrics();
        if (d.getWindow() != null) {
            d.getWindow().setLayout(Math.min(Ui.screenW(a) - dp(a, 28), dp(a, 720)), Math.min(Ui.screenH(a) - dp(a, 24), dp(a, 640)));
        }
        Fx.setFocusScale(close, 1.1f);
        if (onClosed != null) d.setOnDismissListener(x -> onClosed.run());
        d.show();
        paint[0].run();
    }

    // ------------------------------------------------------------------ أدوات الرسم

    private static int dp(Context a, float v) {
        return Math.round(v * a.getResources().getDisplayMetrics().density);
    }

    private static TextView text(Context a, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        try {
            Typeface f = ResourcesCompat.getFont(a, bold ? R.font.tajawal_extrabold : R.font.tajawal_bold);
            if (f != null) t.setTypeface(f);
        } catch (Throwable ignored) { }
        return t;
    }

    private static TextView button(Context a, String s, boolean primary) {
        TextView b = text(a, s, 16, primary ? 0xFF111111 : 0xFFFFFFFF, true);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(a, 10), dp(a, 11), dp(a, 10), dp(a, 11));
        b.setFocusable(true);
        b.setClickable(true);
        b.setBackground(withFocus(a, primary ? rounded(a, 12, 0xFFF59E0B, 0xFFFCD34D, 1.5f) : rounded(a, 12, 0x14FFFFFF, 0x2EFFFFFF, 1.5f)));
        return b;
    }

    private static GradientDrawable rounded(Context a, float radiusDp, int color, int strokeColor, float strokeDp) {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.RECTANGLE);
        g.setCornerRadius(dp(a, radiusDp));
        g.setColor(color);
        if (strokeDp > 0) g.setStroke(dp(a, strokeDp), strokeColor);
        return g;
    }

    private static GradientDrawable oval(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(color);
        return g;
    }

    private static GradientDrawable ovalStroke(Context a) {
        GradientDrawable g = oval(0x14FFFFFF);
        g.setStroke(dp(a, 1), 0x26FFFFFF);
        return g;
    }

    /** نفس الشكل مع إطار أبيض عند التركيز بالريموت. */
    private static android.graphics.drawable.Drawable withFocus(Context a, GradientDrawable normal) {
        GradientDrawable focused = (GradientDrawable) normal.getConstantState().newDrawable().mutate();
        focused.setStroke(dp(a, 2.5f), 0xFFFFFFFF);
        android.graphics.drawable.StateListDrawable s = new android.graphics.drawable.StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused}, focused);
        s.addState(new int[]{android.R.attr.state_pressed}, focused);
        s.addState(new int[]{}, normal);
        return s;
    }
}
