package com.almezo.servers.nat;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

/**
 * صندوق التحديث داخل المشغل الأصلي (أندرويد). كان فحص التحديث موجوداً في صفحة الموقع الرئيسية فقط،
 * والبرنامج صار يفتح المشغل مباشرة فلم يكن العميل يراه. يقرأ version.json (نفس مصادر الموقع)، ويقارن
 * قسم android بالنسخة المثبتة. التحديث الإجباري (minSupportedVersion أو mandatory) لا يُغلق.
 */
public final class UpdateDialog {

    private static final String[] SOURCES = {
            "https://almezo.store/version.json",
            "https://raw.githubusercontent.com/almezo/ALmEz0-Downloads/main/version.json"
    };
    private static final String DEFAULT_APK = "https://github.com/almezo/ALmEz0-Downloads/releases/latest/download/ALmEz0.apk";
    private static final long CHECK_GAP_MS = 30 * 60 * 1000L;

    private static long lastCheckAt = 0L;
    private static Dialog showing;
    private static String dismissedVersion = "";

    private UpdateDialog() { }

    /** يُنادى من onResume للشاشة الرئيسية للمشغل. فحص كل 30 دقيقة، وفوراً إن كان هناك تحديث إجباري معلّق. */
    public static void check(final Activity a) {
        if (a == null || a.isFinishing()) return;
        if (showing != null && showing.isShowing()) return;
        long now = System.currentTimeMillis();
        if (lastCheckAt != 0L && now - lastCheckAt < CHECK_GAP_MS) return;
        lastCheckAt = now;
        final Handler ui = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            JSONObject info = null;
            String[] sources = SOURCES;
            try {  // نسخة التطوير وحدها: ملف الإصدار من سيرفر الاختبار (DebugServers في مجلد debug فقط)
                Object u = Class.forName("com.almezo.servers.nat.DebugServers").getMethod("versionUrl").invoke(null);
                if (u instanceof String && !((String) u).isEmpty()) sources = new String[]{(String) u};
            } catch (Throwable ignored) { }
            for (String src : sources) {
                try {
                    byte[] b = Xtream.httpGet(src + "?t=" + System.currentTimeMillis());
                    JSONObject o = new JSONObject(new String(b, StandardCharsets.UTF_8));
                    if (o.has("version")) { info = o; break; }
                } catch (Throwable ignored) { }
            }
            if (info == null) { lastCheckAt = 0L; return; }
            final JSONObject fi = info;
            ui.post(() -> { if (!a.isFinishing()) evaluate(a, fi); });
        }, "update-check").start();
    }

    private static void evaluate(Activity a, JSONObject info) {
        String installed;
        try { installed = a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName; }
        catch (Throwable t) { return; }
        JSONObject and = info.optJSONObject("android");
        String latest = and != null && and.has("version") ? and.optString("version") : info.optString("version");
        String minSup = and != null && and.has("minSupportedVersion") ? and.optString("minSupportedVersion") : info.optString("minSupportedVersion", "1.0.0");
        if (compare(latest, installed) <= 0) return;
        boolean mandatory = compare(minSup, installed) > 0 || info.optBoolean("mandatory", false)
                || (and != null && and.optBoolean("mandatory", false));
        if (!mandatory && latest.equals(dismissedVersion)) return;
        String title = and != null && and.has("title") ? and.optString("title") : info.optString("title", "تحديث جديد");
        String notes = and != null && and.has("notes") ? and.optString("notes") : info.optString("notes", "");
        JSONObject urls = info.optJSONObject("downloadUrls");
        String apk = urls != null ? urls.optString("android", DEFAULT_APK) : DEFAULT_APK;
        show(a, latest, title, notes, apk, mandatory);
        if (mandatory) lastCheckAt = 0L; // يظهر مجدداً عند كل عودة للمشغل حتى يُحدَّث
    }

    private static void show(final Activity a, final String version, String title, String notes, final String apk, final boolean mandatory) {
        float dp = a.getResources().getDisplayMetrics().density;
        final Dialog d = new NatDialog(a);
        d.setCancelable(!mandatory);
        d.setCanceledOnTouchOutside(!mandatory);

        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setLayoutDirection(android.view.View.LAYOUT_DIRECTION_RTL);
        int p = Math.round(26 * dp);
        box.setPadding(p, p, p, p);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(22 * dp);
        bg.setColor(0xFF111723);
        bg.setStroke(Math.round(1.5f * dp), mandatory ? 0x88EF4444 : 0x8822C55E);
        box.setBackground(bg);

        TextView icon = new TextView(a);
        icon.setText("🚀");
        icon.setTextSize(40);
        icon.setGravity(Gravity.CENTER);
        box.addView(icon);

        TextView t = new TextView(a);
        t.setText(title + (mandatory ? "  (إلزامي)" : ""));
        t.setTextColor(0xFFFFFFFF);
        t.setTextSize(20);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, Math.round(8 * dp), 0, Math.round(8 * dp));
        box.addView(t);

        if (notes != null && !notes.trim().isEmpty()) {
            TextView n = new TextView(a);
            n.setText(notes);
            n.setTextColor(0xFFCBD5E1);
            n.setTextSize(15);
            n.setGravity(Gravity.CENTER);
            box.addView(n);
        }
        if (mandatory) {
            TextView m = new TextView(a);
            m.setText("هذا التحديث ضروري لمتابعة استخدام المشغل.");
            m.setTextColor(0xFFFCA5A5);
            m.setTextSize(13.5f);
            m.setGravity(Gravity.CENTER);
            m.setPadding(0, Math.round(8 * dp), 0, 0);
            box.addView(m);
        }

        TextView update = button(a, "تحديث الآن", 0xFF16A34A, dp);
        LinearLayout.LayoutParams ulp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.round(52 * dp));
        ulp.topMargin = Math.round(20 * dp);
        box.addView(update, ulp);
        update.setOnClickListener(v -> {
            try { a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apk))); } catch (Throwable ignored) { }
            Ui.toast(a, "جاري تنزيل التحديث... افتح الملف بعد اكتماله لتثبيته", true);
            // الإجباري يبقى ظاهراً حتى يُثبَّت التحديث فعلاً
            if (!mandatory) d.dismiss();
        });

        if (!mandatory) {
            TextView later = button(a, "لاحقاً", 0x22FFFFFF, dp);
            LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.round(46 * dp));
            llp.topMargin = Math.round(10 * dp);
            box.addView(later, llp);
            later.setOnClickListener(v -> { dismissedVersion = version; d.dismiss(); });
        }

        d.setContentView(box);
        if (d.getWindow() != null) {
            d.getWindow().setLayout(Math.round(460 * dp), ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        d.setOnDismissListener(x -> { if (showing == d) showing = null; });
        showing = d;
        d.show();
        update.requestFocus();
    }

    private static TextView button(Activity a, String text, int color, float dp) {
        TextView b = new TextView(a);
        b.setText(text);
        b.setTextColor(0xFFFFFFFF);
        b.setTextSize(16);
        b.setTypeface(b.getTypeface(), Typeface.BOLD);
        b.setGravity(Gravity.CENTER);
        b.setFocusable(true);
        b.setClickable(true);
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(14 * dp);
        g.setColor(color);
        b.setBackground(g);
        b.setOnFocusChangeListener((v, has) -> {
            g.setStroke(has ? Math.round(3 * dp) : 0, 0xFFFFFFFF);
        });
        return b;
    }

    /** مقارنة نسخ بصيغة 1.8.5: موجب إن كانت x أحدث من y. */
    static int compare(String x, String y) {
        String[] a = (x == null ? "0" : x).trim().split("\\.");
        String[] b = (y == null ? "0" : y).trim().split("\\.");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int p = i < a.length ? parse(a[i]) : 0, q = i < b.length ? parse(b[i]) : 0;
            if (p != q) return Integer.compare(p, q);
        }
        return 0;
    }

    private static int parse(String s) {
        try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); } catch (Exception e) { return 0; }
    }
}
