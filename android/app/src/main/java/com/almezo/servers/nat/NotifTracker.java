package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;

/**
 * يُبلغ السيرفر بمشاهدة الإشعار أو الضغط عليه (دالة trackNotification)، مرة واحدة لكل جهاز.
 * كان تطبيق أندرويد الأصلي لا يُحسب أبداً في "شاهدوه / ضغطوا" في لوحة المدير.
 */
public final class NotifTracker {

    private static final String TAG = "NotifTracker";
    private static final String URL =
            "https://us-central1-almez0-servers.cloudfunctions.net/trackNotification";
    private static final String PREFS = "almezo_notif_tracked";

    private NotifTracker() { }

    public static void seen(Context ctx, String id) { send(ctx, id, "seen"); }

    public static void click(Context ctx, String id) { send(ctx, id, "click"); }

    private static void send(Context ctx, final String id, final String event) {
        if (ctx == null || id == null || !id.matches("[A-Za-z0-9_-]{4,60}")) return;
        final Context app = ctx.getApplicationContext();
        // لا داعي لتكرار الطلب لنفس الحدث (السيرفر يتجاهل المكرر أصلاً)
        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String key = event + ":" + id;
        if (p.getBoolean(key, false)) return;
        p.edit().putBoolean(key, true).apply();
        if (p.getAll().size() > 300) p.edit().clear().putBoolean(key, true).apply();

        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                JSONObject data = new JSONObject();
                data.put("id", id);
                data.put("event", event);
                data.put("device", DeviceId.get(app));
                data.put("platform", "android");
                byte[] body = new JSONObject().put("data", data).toString().getBytes(StandardCharsets.UTF_8);
                c = (HttpURLConnection) URI.create(URL).toURL().openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(20000);
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream os = c.getOutputStream()) { os.write(body); }
                c.getResponseCode();
            } catch (Throwable t) {
                Log.w(TAG, "track failed", t);
            } finally {
                if (c != null) c.disconnect();
            }
        }, "notif-track").start();
    }
}
