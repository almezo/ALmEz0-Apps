package com.almezo.servers.nat;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.almezo.servers.R;

import org.json.JSONObject;

import java.util.List;

/**
 * صندوق الإشعارات داخل المشغل (زر الجرس بجانب مساعد الميزو): نفس إشعارات المدير العامة التي
 * تظهر في الصفحة الرئيسية للموقع، حتى لا يحتاج العميل الخروج إلى الرئيسية (صارت اختيارية) ليراها.
 * فتح الصندوق يُعلِّم الكل مقروءاً (store: notif_inbox_seen_ts) فتختفي شارة العدد.
 */
public final class NotificationsDialog {

    static final String SEEN_KEY = "notif_inbox_seen_ts";
    /** الصندوق: أحدث 10 فقط، والأقدم يختفي تلقائياً مع وصول الجديد. */
    static final int MAX_ITEMS = 10;

    /**
     * محتوى الصندوق: الإشعارات العامة + بطاقة اشتراك هذا الجهاز (ExpiryReminder.inboxItem) مرتبة
     * بالأحدث، أحدث 10 فقط. pub = null (تعذّر الاتصال) يبقى null إن لم توجد بطاقة اشتراك.
     */
    static List<JSONObject> inbox(android.content.Context c, List<JSONObject> pub) {
        JSONObject exp = ExpiryReminder.inboxItem(c);
        if (pub == null && exp == null) return null;
        // بطاقة الاشتراك تبقى في الصندوق ما دامت قائمة (لا تزيحها الإشعارات الأحدث، فالعميل المنتهي
        // اشتراكه يجدها دائماً)، وتُحسب من العشرة: معها 9 إشعارات عامة فقط.
        List<JSONObject> all = new java.util.ArrayList<>();
        if (pub != null) all.addAll(pub);
        java.util.Collections.sort(all, (x, y) -> Long.compare(y.optLong("ts"), x.optLong("ts")));
        int room = exp != null ? MAX_ITEMS - 1 : MAX_ITEMS;
        if (all.size() > room) all = new java.util.ArrayList<>(all.subList(0, room));
        if (exp != null) {
            all.add(exp);
            java.util.Collections.sort(all, (x, y) -> Long.compare(y.optLong("ts"), x.optLong("ts")));
        }
        return all;
    }

    /**
     * الإشعارات العامة + الشخصية لهذا الحساب (ردود الإدارة). null = تعذّر جلب العامة ولا شخصية.
     * من خيط خلفي فقط.
     */
    /** آخر fetchAll كان ناقص (العامة أو الشخصية ما وصلتش). */
    static volatile boolean lastFetchPartial = false;

    static List<JSONObject> fetchAll(android.content.Context c) {
        List<JSONObject> pub = null;
        try { pub = BroadcastNotifier.fetchRecent(20); } catch (Throwable ignored) { }
        List<JSONObject> mine = BroadcastNotifier.fetchPersonal(c, 20);
        lastFetchPartial = pub == null || BroadcastNotifier.lastPersonalFailed;
        if (mine.isEmpty()) return pub;
        List<JSONObject> all = new java.util.ArrayList<>(mine);
        if (pub != null) all.addAll(pub);
        return all;
    }

    private static final String PENDING_PREFS = "almezo_inbox_open";

    /** ضغطة على إشعار ردّ الإدارة في شريط الهاتف: أول شاشة للمشغل تظهر تفتح الصندوق (خلال 10 دقائق). */
    static void setPendingOpen(android.content.Context c) {
        c.getApplicationContext().getSharedPreferences(PENDING_PREFS, android.content.Context.MODE_PRIVATE)
                .edit().putLong("at", System.currentTimeMillis()).apply();
    }

    public static long pendingAt(android.content.Context c) {
        return c.getApplicationContext().getSharedPreferences(PENDING_PREFS, android.content.Context.MODE_PRIVATE).getLong("at", 0);
    }

    static boolean takePendingOpen(android.content.Context c) {
        android.content.SharedPreferences p = c.getApplicationContext()
                .getSharedPreferences(PENDING_PREFS, android.content.Context.MODE_PRIVATE);
        long at = p.getLong("at", 0);
        if (at == 0) return false;
        p.edit().remove("at").apply();
        return System.currentTimeMillis() - at < 10 * 60 * 1000L;
    }

    public interface CountCallback { void onCount(int unread); }

    // «مقروء» للحساب مش للجهاز (طلب المالك 2026-12-22): نسخة محلية مربوطة بالحساب + user_state/{uid} في السحابة،
    // والمستعمل = الأكبر. بطاقة الاشتراك المحلية (local) ما تتحسبش في السحابة لأنها تخص هذا الجهاز.
    private static String uidNow(android.content.Context c) {
        return BroadcastNotifier.uidOf(new AiClient(c).tokenOrEmpty());
    }

    private static String localKey(String uid) { return uid.isEmpty() ? SEEN_KEY : SEEN_KEY + ":" + uid; }

    private static long localSeen(Store store, String uid) {
        String k = localKey(uid), v = store.getString(k, null);
        if (v == null && !uid.isEmpty()) {
            // أول مرة بعد التحديث: القيمة القديمة (بدون حساب) تنتقل للحساب الحالي
            v = store.getString(SEEN_KEY, null);
            if (v != null) store.putString(k, v);
        }
        return parseLong(v == null ? "0" : v);
    }

    /** من خيط خلفي: [المقروء الفعلي، قيمة السحابة (-1 = غير معروفة)]. */
    private static long[] seenNow(android.content.Context c, Store store, String uid) {
        long local = localSeen(store, uid);
        long cloud = uid.isEmpty() ? -1 : BroadcastNotifier.fetchSeenAt(c);
        return new long[]{Math.max(local, cloud), cloud};
    }

    private NotificationsDialog() { }

    /** عدد الإشعارات غير المقروءة (للشارة)، يُعاد على الخيط الرئيسي. صفر عند تعذر الاتصال. */
    public static void unreadCount(Activity a, CountCallback cb) {
        final Store store = new Store(a);
        final Handler ui = new Handler(Looper.getMainLooper());
        Work.NET.execute(() -> {
            int n = 0;
            try {
                long seen = seenNow(a, store, uidNow(a))[0];
                List<JSONObject> box = inbox(a, fetchAll(a));
                if (box != null) for (JSONObject o : box) if (o.optLong("ts") > seen) n++;
            } catch (Throwable ignored) { }
            final int fn = n;
            ui.post(() -> { if (!a.isFinishing()) cb.onCount(fn); });
        });
    }

    public static void show(Activity a, Runnable onSeen) {
        if (a == null || a.isFinishing()) return;
        final NatDialog d = new NatDialog(a);
        d.setContentView(R.layout.nat_dialog_notifications);
        if (d.getWindow() != null) {
            d.getWindow().setLayout(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        TextView title = d.findViewById(R.id.notif_title);
        title.setText(Lang.t(a, "الإشعارات"));
        View close = d.findViewById(R.id.notif_btn_close);
        View progress = d.findViewById(R.id.notif_progress);
        TextView empty = d.findViewById(R.id.notif_empty);
        empty.setText(Lang.t(a, "لا توجد إشعارات حالياً"));
        View scroll = d.findViewById(R.id.notif_scroll);
        LinearLayout list = d.findViewById(R.id.notif_list);
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(close, 1.1f);
        close.setOnClickListener(v -> d.dismiss());
        // إعدادات الإشعارات: مفاتيح داخل النافذة نفسها (نفس جرس الموقع). كان الزر يفتح إعدادات
        // النظام، وهي غير موجودة في أغلب صناديق التلفاز فلا يفتح شيء، ومخفي تماماً قبل أندرويد 8.
        final ImageView settings = d.findViewById(R.id.notif_btn_settings);
        final LinearLayout prefs = d.findViewById(R.id.notif_prefs);
        final View body = d.findViewById(R.id.notif_body);
        final boolean[] prefsOpen = {false};
        final Runnable togglePrefs = () -> {
            prefsOpen[0] = !prefsOpen[0];
            if (prefsOpen[0]) {
                buildPrefs(a, prefs);
                body.setVisibility(View.GONE);
                prefs.setVisibility(View.VISIBLE);
                title.setText(Lang.t(a, "إعدادات الإشعارات"));
                settings.setColorFilter(0xFF4ADE80);
                View first = prefs.findViewWithTag("pref_first");
                if (first != null) first.requestFocus();
            } else {
                prefs.setVisibility(View.GONE);
                body.setVisibility(View.VISIBLE);
                title.setText(Lang.t(a, "الإشعارات"));
                settings.setColorFilter(0xFF94A3B8);
                settings.requestFocus();
            }
        };
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(settings, 1.1f);
        settings.setOnClickListener(v -> togglePrefs.run());
        // رجوع والإعدادات مفتوحة: العودة لقائمة الإشعارات لا إغلاق النافذة
        d.setKeyInterceptor(ev -> {
            if (!prefsOpen[0]) return false;
            int k = ev.getKeyCode();
            if (k != KeyEvent.KEYCODE_BACK && k != KeyEvent.KEYCODE_ESCAPE) return false;
            if (ev.getAction() == KeyEvent.ACTION_UP) togglePrefs.run();
            return true;
        });
        d.show();
        close.requestFocus();

        final Store store = new Store(a);
        final Handler ui = new Handler(Looper.getMainLooper());
        Work.NET.execute(() -> {
            final String uid = uidNow(a);
            final List<JSONObject> all = fetchAll(a);
            // جلب ناقص (العامة أو الشخصية ما وصلتش): ما نقدموش وقت الحساب
            final boolean partial = all == null || lastFetchPartial;
            final List<JSONObject> fi = inbox(a, all);
            final long[] sn = seenNow(a, store, uid);
            ui.post(() -> {
                if (!d.isShowing()) return;
                progress.setVisibility(View.GONE);
                if (fi == null || fi.isEmpty()) {
                    if (fi == null) empty.setText(Lang.t(a, "تعذر تحميل الإشعارات، تحقق من الاتصال"));
                    empty.setVisibility(View.VISIBLE);
                    return;
                }
                long newest = 0, newestCloud = 0;
                long seen = sn[0];
                for (JSONObject o : fi) {
                    list.addView(row(a, d, o, o.optLong("ts") > seen));
                    newest = Math.max(newest, o.optLong("ts"));
                    if (!o.optBoolean("local")) newestCloud = Math.max(newestCloud, o.optLong("ts"));
                }
                scroll.setVisibility(View.VISIBLE);
                store.putString(localKey(uid), String.valueOf(Math.max(seen, newest)));
                final long up = newestCloud;
                if (!uid.isEmpty() && !partial && up > Math.max(0, sn[1])) Work.NET.execute(() -> BroadcastNotifier.saveSeenAt(a, up));
                if (onSeen != null) onSeen.run();
            });
        });
    }

    private static View row(Activity a, NatDialog d, JSONObject o, boolean unread) {
        float dp = a.getResources().getDisplayMetrics().density;
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = Math.round(16 * dp);
        box.setPadding(p, Math.round(12 * dp), p, Math.round(12 * dp));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(14 * dp);
        bg.setColor(unread ? 0x2223C55E : 0x14FFFFFF);
        bg.setStroke(Math.round(1 * dp), unread ? 0x6622C55E : 0x22FFFFFF);
        box.setBackground(bg);
        box.setFocusable(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Math.round(10 * dp);
        box.setLayoutParams(lp);

        TextView t = new TextView(a);
        t.setText(o.optString("title"));
        t.setTextColor(0xFFFFFFFF);
        t.setTextSize(17);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        box.addView(t);

        String msg = o.optString("message");
        if (!msg.isEmpty()) {
            TextView m = new TextView(a);
            m.setText(msg);
            m.setTextColor(0xFFCBD5E1);
            m.setTextSize(15);
            m.setPadding(0, Math.round(4 * dp), 0, 0);
            box.addView(m);
        }
        String img = o.optString("image", "").trim();
        if (!img.isEmpty()) {
            // الصورة كاملة بلا قص (كانت تُقص لتملأ 150dp): بعرض البطاقة وبنسبتها الأصلية، بحد أقصى 260dp
            android.widget.ImageView pic = new android.widget.ImageView(a);
            pic.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
            pic.setAdjustViewBounds(true);
            pic.setMaxHeight(Math.round(260 * dp));
            pic.setClipToOutline(true);
            GradientDrawable rb = new GradientDrawable();
            rb.setCornerRadius(10 * dp);
            pic.setBackground(rb);
            LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            plp.topMargin = Math.round(8 * dp);
            box.addView(pic, plp);
            try { com.bumptech.glide.Glide.with(a).load(img).into(pic); } catch (Throwable ignored) { }
        }
        TextView when = new TextView(a);
        when.setText(relTime(a, o.optLong("ts")));
        when.setTextColor(0xFF94A3B8);
        when.setTextSize(12);
        when.setPadding(0, Math.round(6 * dp), 0, 0);
        box.addView(when);
        // الضغط على إشعار فيه رابط يفتحه (ويُحسب ضغطة)
        final String url = o.optString("url", "").trim();
        final String nid = o.optString("id", "");
        final boolean hasLink = url.matches("(?i)^https?://\\S+$");
        if (hasLink) {
            TextView open = new TextView(a);
            open.setText(o.has("linkText") ? o.optString("linkText") : Lang.t(a, "فتح الرابط ←"));
            open.setTextColor(0xFF4ADE80);
            open.setTextSize(13);
            open.setTypeface(open.getTypeface(), Typeface.BOLD);
            open.setPadding(0, Math.round(6 * dp), 0, 0);
            box.addView(open);
        }
        // إشعار فيلم/مسلسل: صفحته في المشغل (غير موجود في سيرفر العميل = لا شيء)
        final ContentLink content = hasLink ? null : ContentLink.fromJson(o);
        box.setOnClickListener(v -> {
            if (!o.optBoolean("local")) NotifTracker.click(a, nid); // بطاقة الاشتراك محلية: لا تُحسب
            if (content != null) {
                ContentLink.open(a, content, null, d::dismiss);
                return;
            }
            if (!hasLink) return;
            try {
                a.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url)));
            } catch (Throwable ignored) { }
        });
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(box, 1.02f);
        return box;
    }

    /** مفاتيح الإعدادات: صف قابل للتركيز لكل نوع، OK أو اللمس يقلب المفتاح ويُحفظ فوراً. */
    private static void buildPrefs(Activity a, LinearLayout box) {
        box.removeAllViews();
        float dp = a.getResources().getDisplayMetrics().density;
        TextView head = new TextView(a);
        head.setText(Lang.t(a, "اختر الإشعارات التي تصلك:"));
        head.setTextColor(0xFFE2E8F0);
        head.setTextSize(16);
        head.setTypeface(head.getTypeface(), Typeface.BOLD);
        head.setPadding(0, 0, 0, Math.round(10 * dp));
        box.addView(head);
        Object[][] rows = {
                {NotifPrefs.MATCH, R.drawable.fa_futbol, "المباريات القوية"},
                {NotifPrefs.CONTENT, R.drawable.fa_film, "أفلام ومسلسلات جديدة"},
                {NotifPrefs.PROMO, R.drawable.fa_fire, "العروض والتخفيضات"},
                {NotifPrefs.SOUND, R.drawable.ic_player_volume, "صوت الإشعار"}
        };
        for (int i = 0; i < rows.length; i++) {
            box.addView(prefRow(a, (String) rows[i][0], (Integer) rows[i][1], (String) rows[i][2], i == 0));
        }
        TextView note = new TextView(a);
        note.setText(Lang.t(a, "التحديثات والتنبيهات المهمة وتذكيرات المباريات التي طلبتها تصلك دائماً. الإشعارات المطفأة تبقى في هذه القائمة."));
        note.setTextColor(0xFF94A3B8);
        note.setTextSize(13);
        note.setPadding(0, Math.round(6 * dp), 0, 0);
        box.addView(note);
    }

    private static View prefRow(final Activity a, final String key, int icon, String label, boolean first) {
        float dp = a.getResources().getDisplayMetrics().density;
        final LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        int p = Math.round(16 * dp);
        row.setPadding(p, Math.round(12 * dp), p, Math.round(12 * dp));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(14 * dp);
        bg.setColor(0x14FFFFFF);
        bg.setStroke(Math.round(1 * dp), 0x22FFFFFF);
        row.setBackground(bg);
        row.setFocusable(true);
        row.setClickable(true);
        if (first) row.setTag("pref_first");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Math.round(10 * dp);
        row.setLayoutParams(lp);

        ImageView ic = new ImageView(a);
        ic.setImageResource(icon);
        ic.setColorFilter(0xFF4ADE80);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(Math.round(22 * dp), Math.round(22 * dp));
        ilp.setMarginEnd(Math.round(12 * dp));
        row.addView(ic, ilp);

        TextView t = new TextView(a);
        t.setText(Lang.t(a, label));
        t.setTextColor(0xFFFFFFFF);
        t.setTextSize(16);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        final TextView state = new TextView(a);
        state.setTextSize(13);
        state.setTypeface(state.getTypeface(), Typeface.BOLD);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.setMarginEnd(Math.round(10 * dp));
        row.addView(state, slp);

        // مفتاح بشكل زر التبديل: مسار ودائرة، الدائرة في جهة "مفعّل" عند التشغيل
        final FrameLayout track = new FrameLayout(a);
        final GradientDrawable trackBg = new GradientDrawable();
        trackBg.setCornerRadius(13 * dp);
        track.setBackground(trackBg);
        final View knob = new View(a);
        GradientDrawable kb = new GradientDrawable();
        kb.setShape(GradientDrawable.OVAL);
        kb.setColor(0xFFFFFFFF);
        knob.setBackground(kb);
        final FrameLayout.LayoutParams klp = new FrameLayout.LayoutParams(Math.round(20 * dp), Math.round(20 * dp));
        klp.setMargins(Math.round(3 * dp), Math.round(3 * dp), Math.round(3 * dp), Math.round(3 * dp));
        track.addView(knob, klp);
        row.addView(track, new LinearLayout.LayoutParams(Math.round(48 * dp), Math.round(26 * dp)));

        final Runnable paint = () -> {
            boolean on = NotifPrefs.get(a, key);
            trackBg.setColor(on ? 0xFF22C55E : 0xFF475569);
            // الصف من اليمين لليسار: البداية يمين، فالتشغيل = الطرف الأيسر (النهاية)
            klp.gravity = Gravity.CENTER_VERTICAL | (on ? Gravity.END : Gravity.START);
            knob.setLayoutParams(klp);
            state.setText(Lang.t(a, on ? "مفعّل" : "متوقف"));
            state.setTextColor(on ? 0xFF4ADE80 : 0xFF94A3B8);
            row.setContentDescription(Lang.t(a, label) + " - " + state.getText());
        };
        paint.run();
        row.setOnClickListener(v -> {
            NotifPrefs.set(a, key, !NotifPrefs.get(a, key));
            paint.run();
        });
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(row, 1.02f);
        return row;
    }

    /** الوقت النسبي بلغة التطبيق (لا بلغة الجهاز): "منذ ساعتين" / "2 hours ago". */
    private static String relTime(Activity a, long ts) {
        long m = Math.max(0, (System.currentTimeMillis() - ts) / 60000);
        if (Lang.isEnglish(a)) {
            if (m < 1) return "Just now";
            if (m < 60) return m + " min ago";
            if (m < 1440) return (m / 60) + " h ago";
            return (m / 1440) + " d ago";
        }
        if (m < 1) return "الآن";
        if (m < 60) return "منذ " + Ui.arCount(m, "دقيقة", "دقيقتين", "دقائق", "دقيقة");
        if (m < 1440) return "منذ " + Ui.arCount(m / 60, "ساعة", "ساعتين", "ساعات", "ساعة");
        return "منذ " + Ui.arCount(m / 1440, "يوم", "يومين", "أيام", "يوماً");
    }

    private static long parseLong(String s) {
        try { return Long.parseLong(s); } catch (Exception e) { return 0L; }
    }
}
