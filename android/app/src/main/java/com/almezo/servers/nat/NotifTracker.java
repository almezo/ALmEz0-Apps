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

    /** طلبات جارية الآن (حتى ما يتكررش نفس الحدث وهو في الطريق). */
    private static final java.util.Set<String> INFLIGHT =
            java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    /** انتظار قبل كل إعادة محاولة لو النت ضعيف أو مقطوع. */
    private static final long[] RETRY_WAIT_MS = {5_000L, 30_000L, 120_000L};

    private static void send(Context ctx, final String id, final String event) {
        if (ctx == null || id == null || !id.matches("[A-Za-z0-9_-]{4,60}")) return;
        final Context app = ctx.getApplicationContext();
        // لا داعي لتكرار الطلب لنفس الحدث (السيرفر يتجاهل المكرر أصلاً)
        final SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        final String key = event + ":" + id;
        if (p.getBoolean(key, false) || !INFLIGHT.add(key)) return;

        new Thread(() -> {
            try {
                for (int attempt = 0; ; attempt++) {
                    if (post(app, id, event)) {
                        // يُحفظ «اتبعت» بعد ما السيرفر يستقبله فقط (كان يُحفظ قبل الإرسال فيضيع مع النت الضعيف)
                        if (p.getAll().size() > 300) p.edit().clear().apply();
                        p.edit().putBoolean(key, true).apply();
                        return;
                    }
                    if (attempt >= RETRY_WAIT_MS.length) return;
                    try { Thread.sleep(RETRY_WAIT_MS[attempt]); } catch (InterruptedException e) { return; }
                }
            } finally {
                INFLIGHT.remove(key);
            }
        }, "notif-track").start();
    }

    /** true = السيرفر استقبل الطلب (2xx، أو 4xx = طلب مرفوض ما ينفعش يتعاد). */
    private static boolean post(Context app, String id, String event) {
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
            int code = c.getResponseCode();
            return code >= 200 && code < 500 && code != 408 && code != 429;
        } catch (Throwable t) {
            Log.w(TAG, "track failed", t);
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
