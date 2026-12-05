package com.almezo.servers.nat;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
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

    public interface CountCallback { void onCount(int unread); }

    private NotificationsDialog() { }

    /** عدد الإشعارات غير المقروءة (للشارة)، يُعاد على الخيط الرئيسي. صفر عند تعذر الاتصال. */
    public static void unreadCount(Activity a, CountCallback cb) {
        final Store store = new Store(a);
        final Handler ui = new Handler(Looper.getMainLooper());
        Xtream.IO.execute(() -> {
            int n = 0;
            try {
                long seen = parseLong(store.getString(SEEN_KEY, "0"));
                for (JSONObject o : BroadcastNotifier.fetchRecent(20)) if (o.optLong("ts") > seen) n++;
            } catch (Throwable ignored) { }
            final int fn = n;
            ui.post(() -> { if (!a.isFinishing()) cb.onCount(fn); });
        });
    }

    public static void show(Activity a, Runnable onSeen) {
        if (a == null || a.isFinishing()) return;
        final Dialog d = new NatDialog(a);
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
        d.show();
        close.requestFocus();

        final Store store = new Store(a);
        final Handler ui = new Handler(Looper.getMainLooper());
        Xtream.IO.execute(() -> {
            List<JSONObject> items = null;
            try { items = BroadcastNotifier.fetchRecent(20); } catch (Throwable ignored) { }
            final List<JSONObject> fi = items;
            ui.post(() -> {
                if (!d.isShowing()) return;
                progress.setVisibility(View.GONE);
                if (fi == null || fi.isEmpty()) {
                    if (fi == null) empty.setText(Lang.t(a, "تعذر تحميل الإشعارات، تحقق من الاتصال"));
                    empty.setVisibility(View.VISIBLE);
                    return;
                }
                long newest = 0;
                long seen = parseLong(store.getString(SEEN_KEY, "0"));
                for (JSONObject o : fi) {
                    list.addView(row(a, o, o.optLong("ts") > seen));
                    newest = Math.max(newest, o.optLong("ts"));
                }
                scroll.setVisibility(View.VISIBLE);
                store.putString(SEEN_KEY, String.valueOf(Math.max(seen, newest)));
                if (onSeen != null) onSeen.run();
            });
        });
    }

    private static View row(Activity a, JSONObject o, boolean unread) {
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
            android.widget.ImageView pic = new android.widget.ImageView(a);
            pic.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
            pic.setClipToOutline(true);
            GradientDrawable rb = new GradientDrawable();
            rb.setCornerRadius(10 * dp);
            pic.setBackground(rb);
            LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.round(150 * dp));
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
        if (a instanceof BaseActivity) ((BaseActivity) a).applyFocusScale(box, 1.02f);
        return box;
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
        if (m < 60) return "منذ " + m + " دقيقة";
        long h = m / 60;
        if (m < 1440) return h == 1 ? "منذ ساعة" : (h == 2 ? "منذ ساعتين" : "منذ " + h + (h <= 10 ? " ساعات" : " ساعة"));
        long d = m / 1440;
        return d == 1 ? "منذ يوم" : (d == 2 ? "منذ يومين" : "منذ " + d + (d <= 10 ? " أيام" : " يوماً"));
    }

    private static long parseLong(String s) {
        try { return Long.parseLong(s); } catch (Exception e) { return 0L; }
    }
}
