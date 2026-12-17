package com.almezo.servers.nat;

import android.content.Context;
import android.os.Build;
import android.util.DisplayMetrics;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * حركات المشغل الأصلي في «الرادار الأمني» (دالة logEvent نفسها التي يستعملها الموقع والكمبيوتر).
 * كان المشغل الأصلي لا يظهر في سجل الحركات إطلاقاً، فلا يُعرف ماذا شاهد عميل أندرويد ولا متى.
 * يُرسل بحساب العميل (رمز الدخول) إن وُجد، فيظهر باسمه في الرادار بدل «زائر».
 * لا يُرسل شيء من نسخة التطوير إلا لسيرفر الاختبار المحلي (حتى لا تصل حركات وهمية للرادار الحقيقي).
 */
public final class ActivityLog {

    private static final String URL = "https://us-central1-almez0-servers.cloudfunctions.net/logEvent";

    private ActivityLog() { }

    /** نسخة التطوير: سيرفر الاختبار وحده؛ إن لم يوجد لا يُرسل شيء. */
    private static String logUrl() {
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            try {
                Object u = dbg.getMethod("logEventUrl").invoke(null);
                if (u instanceof String && !((String) u).isEmpty()) return (String) u;
            } catch (NoSuchMethodException ignored) { }
            return "";
        } catch (Throwable ignored) { }
        return URL;
    }

    /** نوع الجهاز من العتاد والشاشة، لا من نمط التحكم المختار. */
    static String realKind(Context app) {
        try {
            if (BaseActivity.isTvDevice(app)) return "شاشة / TV Box (تطبيق أندرويد)";
            int sw = app.getResources().getConfiguration().smallestScreenWidthDp;
            if (sw >= 600) return "تابلت أندرويد (تطبيق ALmEz0)";
        } catch (Throwable ignored) { }
        return "هاتف أندرويد (تطبيق ALmEz0)";
    }

    private static int send(String url, JSONObject body, String token) throws Exception {
        HttpURLConnection h = (HttpURLConnection) URI.create(url).toURL().openConnection();
        try {
            h.setConnectTimeout(8000);
            h.setReadTimeout(10000);
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (token != null && !token.isEmpty()) h.setRequestProperty("Authorization", "Bearer " + token);
            try (OutputStream os = h.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            return h.getResponseCode();
        } finally {
            h.disconnect();
        }
    }

    public static void log(Context ctx, String action, String category, String title, JSONObject details) {
        if (ctx == null) return;
        final Context app = ctx.getApplicationContext();
        final String url = logUrl();
        if (url.isEmpty()) return;
        new Thread(() -> {
            try {
                String token = "";
                try { token = new AiClient(app).tokenOrEmpty(); } catch (Throwable ignored) { }

                // نوع الجهاز الحقيقي (من العتاد) منفصل عن نمط التحكم الذي اختاره العميل: تابلت بنمط
                // الريموت يبقى «تابلت»، وتلفون بنمط الريموت يبقى «هاتف»، والنمط يُكتب في خانة مستقلة
                JSONObject device = new JSONObject();
                boolean remoteMode = Store.isTvMode(app);
                String kind = realKind(app);
                device.put("os", "Android " + Build.VERSION.RELEASE);
                device.put("browser", "تطبيق أندرويد (المشغل الأصلي) · نمط التحكم: " + (remoteMode ? "ريموت" : "لمس"));
                device.put("type", kind);
                device.put("appPlatform", "android_app");
                try {
                    DisplayMetrics m = app.getResources().getDisplayMetrics();
                    device.put("screen", m.widthPixels + "x" + m.heightPixels);
                } catch (Throwable ignored) { }
                String id = "";
                try { id = DeviceId.get(app); } catch (Throwable ignored) { }
                device.put("hardwareFingerprint", id);
                device.put("visitorId", id);
                String ver = "";
                try { ver = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName; } catch (Throwable ignored) { }
                device.put("userAgent", "ALmEz0-Android-Native/" + ver + " (" + Build.MANUFACTURER + " " + Build.MODEL
                        + "; Android " + Build.VERSION.RELEASE + "; " + (remoteMode ? "mode=remote" : "mode=touch") + ")");

                JSONObject data = new JSONObject();
                data.put("action", action);
                data.put("category", category);
                data.put("severity", "info");
                data.put("title", title);
                data.put("details", details == null ? new JSONObject() : details);
                data.put("device", device);
                data.put("page", "native_player");
                data.put("clientTime", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date()));
                JSONObject body = new JSONObject();
                body.put("data", data);

                int code = send(url, body, token);
                // رمز منتهي أو مرفوض: الحركة تُسجَّل بدونه بدل أن تضيع
                if ((code == 401 || code == 403) && token != null && !token.isEmpty()) send(url, body, "");
            } catch (Throwable ignored) {
                // بلا إنترنت: الحركة تضيع، ولا نعيد المحاولة (السجل ليس أهم من المشاهدة)
            }
        }, "almezo-activity-log").start();
    }
}
