package com.almezo.servers.nat;

import android.content.Context;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;

/**
 * حضور مستخدمي المشغل الأصلي في "مركز العملاء ← مستخدمو المشغل" (دالة playerPing):
 * السيرفر يحفظ وثيقة واحدة لكل يوزرنيم مع آخر استخدام وتاريخ الانتهاء واسم السيرفر.
 * يُنادى من شاشات المشغل عند الظهور؛ لا يُرسل أكثر من مرة كل 3 دقائق إلا عند تغيّر المحتوى أو الخروج.
 */
public final class PlayerPresence {

    private static final String URL = "https://us-central1-almez0-servers.cloudfunctions.net/playerPing";
    private static final long MIN_INTERVAL_MS = 3 * 60 * 1000L;

    private static volatile long lastAt = 0L;
    private static volatile String lastKey = "";

    private PlayerPresence() { }

    /** نسخة التطوير وحدها توجَّه لسيرفر اختبار محلي (DebugServers في مجلد debug فقط). */
    private static String presenceUrl() {
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            Object u = dbg.getMethod("presenceUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return URL;
    }

    private static int send(JSONObject body, String token) throws Exception {
        HttpURLConnection h = (HttpURLConnection) URI.create(presenceUrl()).toURL().openConnection();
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

    public static void ping(Context ctx, boolean active, String content) {
        if (ctx == null) return;
        final Context app = ctx.getApplicationContext();
        final Models.Account acc;
        try {
            acc = new Store(app).active();
        } catch (Throwable t) {
            return;
        }
        if (acc == null || acc.username == null || acc.username.isEmpty()) return;

        String c = content == null ? "" : content;
        // رمز السيرفر ضمن المفتاح: نفس اليوزرنيم على سيرفر ثاني يُبلَّغ فوراً لا بعد 3 دقائق
        String key = acc.username + "|" + acc.serverCode + "|" + active + "|" + c;
        long now = SystemClock.elapsedRealtime();
        if (active && key.equals(lastKey) && lastAt != 0L && now - lastAt < MIN_INTERVAL_MS) return;
        lastKey = key;
        lastAt = now;

        new Thread(() -> {
            try {
                Servers.Server srv = Servers.find(acc.serverCode);
                Object exp = "";
                try {
                    JSONObject ui = new JSONObject(acc.userInfoJson == null ? "{}" : acc.userInfoJson);
                    if (ui.has("exp_date")) {
                        String e = ui.isNull("exp_date") ? "" : ui.optString("exp_date", "");
                        exp = (e.isEmpty() || "null".equals(e)) ? "unlimited" : e;
                    }
                } catch (Throwable ignored) { }

                JSONObject data = new JSONObject();
                data.put("username", acc.username);
                data.put("server", srv != null ? srv.name : (acc.serverCode == null ? "" : acc.serverCode));
                data.put("serverCode", acc.serverCode == null ? "" : acc.serverCode);
                data.put("expDate", exp);
                data.put("platform", "android");
                data.put("active", active);
                data.put("content", c);
                JSONObject body = new JSONObject();
                body.put("data", data);

                // رمز دخول العميل (إن كان مسجلاً): يربط حساب المشغل بحسابه، فيظهر في بطاقته عند المدير.
                // رمز منتهي أو مرفوض لا يُفشل الحضور: نعيد الإرسال بدونه.
                String token = "";
                try { token = new AiClient(app).tokenOrEmpty(); } catch (Throwable ignored) { }
                int code = send(body, token);
                if ((code == 401 || code == 403) && token != null && !token.isEmpty()) send(body, "");
            } catch (Throwable ignored) {
                // بلا إنترنت: لا شيء، تُعاد المحاولة عند الظهور التالي
            }
        }, "almezo-player-presence").start();
    }
}
