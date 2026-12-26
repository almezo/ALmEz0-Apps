package com.almezo.servers.nat;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import com.almezo.servers.MainActivity;
import com.almezo.servers.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * إشعارات المدير (broadcast_notifications) في شريط إشعارات أندرويد.
 *
 * كان المستمع الوحيد لها في صفحة الويب داخل التطبيق، فلا يصل الإشعار إلا إن كانت تلك
 * الصفحة تعمل لحظة الإرسال: لا شيء والمستخدم داخل المشغل الأصلي، ولا شيء والتطبيق مغلق.
 * هنا يجلب التطبيق نفسه آخر الإشعارات من واجهة Firestore العامة (المجموعة مقروءة للجميع في
 * firestore.rules) عند فتح أي شاشة، وكل 15 دقيقة عبر JobScheduler حتى والتطبيق مغلق —
 * بلا FCM وبلا أي مكتبة إضافية.
 *
 * كل إشعار يُعرض مرة واحدة فقط مهما وصل إليه: الويب والفحص الأصلي يتشاركان سجلاً واحداً
 * للمعرّفات المعروضة (markSeen).
 */
public final class BroadcastNotifier {

    private static final String TAG = "BroadcastNotifier";
    /**
     * قنوات الإشعارات حسب النوع، كلها بصوت سيرفرات الميزو الخاص (res/raw/almezo_notify).
     * قناة مستقلة لكل نوع: العميل يكتم المباريات أو الأفلام وحدها من إعدادات الجهاز دون أن يخسر
     * باقي الإشعارات. صوت القناة لا يتغير بعد إنشائها في أندرويد، لذلك معرّفات جديدة (v2)
     * وحذف القناة القديمة بلا صوت خاص.
     */
    public static final String CHANNEL_ID = "almezo_alerts_v2";
    public static final String CHANNEL_MATCHES = "almezo_matches_v2";
    public static final String CHANNEL_CONTENT = "almezo_content_v2";
    private static final String OLD_CHANNEL_ID = "almezo_broadcast_channel";
    private static final String PREFS = "almezo_broadcast";
    private static final String KEY_SEEN = "seen_ids";
    private static final String KEY_LAST_TS = "last_ts";
    private static final int JOB_ID = 0x4D5A;
    private static final long WINDOW_MS = 48L * 60 * 60 * 1000;
    private static final long MIN_CHECK_GAP_MS = 60_000;
    private static final String QUERY_URL =
            "https://firestore.googleapis.com/v1/projects/almez0-servers/databases/(default)/documents:runQuery";

    private static volatile long lastCheckAt = 0;
    private static volatile boolean scheduled = false;
    private static volatile boolean appForeground = false;

    public static void setAppForeground(boolean foreground) {
        appForeground = foreground;
    }

    public static boolean isAppForeground() {
        return appForeground;
    }

    private BroadcastNotifier() { }

    /** فحص في الخلفية عند فتح شاشة، بحد أدنى دقيقة بين فحص وآخر. */
    public static void checkAsync(Context context) {
        final Context app = context.getApplicationContext();
        long now = System.currentTimeMillis();
        if (now - lastCheckAt < MIN_CHECK_GAP_MS) return;
        lastCheckAt = now;
        new Thread(() -> checkNow(app), "broadcast-check").start();
    }

    /** فحص متزامن: يُستدعى من خيط خلفي فقط. */
    /**
     * آخر الإشعارات العامة لصندوق الإشعارات داخل المشغل (الأحدث أولاً): {id, ts, title, message, url}.
     * نفس شروط العرض في checkNow (لا مجدول قبل موعده ولا موقوف)، بلا حد نافذة الـ48 ساعة.
     * يُستدعى من خيط خلفي فقط.
     */
    public static List<JSONObject> fetchRecent(int limit) throws Exception {
        JSONArray rows = new JSONArray(post(queryUrl(),
                "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"broadcast_notifications\"}],"
                        + "\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"targetUid\"},"
                        + "\"op\":\"EQUAL\",\"value\":{\"stringValue\":\"\"}}},"
                        + "\"orderBy\":[{\"field\":{\"fieldPath\":\"timestamp\"},\"direction\":\"DESCENDING\"}],"
                        + "\"limit\":" + Math.max(1, Math.min(50, limit)) + "}}"));
        List<JSONObject> out = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject doc = rows.getJSONObject(i).optJSONObject("document");
            if (doc == null) continue;
            JSONObject f = doc.optJSONObject("fields");
            if (f == null) continue;
            long ts = longField(f, "timestamp");
            if (ts <= 0 || ts > now + 60_000L) continue;
            if (f.has("pending") && f.getJSONObject("pending").optBoolean("booleanValue", false)) continue;
            if (f.has("active") && !f.getJSONObject("active").optBoolean("booleanValue", true)) continue;
            String name = doc.optString("name");
            JSONObject item = new JSONObject();
            item.put("id", name.substring(name.lastIndexOf('/') + 1));
            item.put("ts", ts);
            item.put("title", stringField(f, "title"));
            item.put("message", stringField(f, "message"));
            item.put("url", stringField(f, "actionUrl"));
            item.put("image", stringField(f, "image"));
            item.put("type", stringField(f, "type"));
            putContent(item, f);
            out.add(item);
        }
        return out;
    }

    /**
     * إشعارات هذا الحساب الشخصية (ردّ الإدارة على ملاحظة العميل مثلاً) لصندوق الإشعارات، الأحدث أولاً.
     * كانت تصل شريطاً فقط ولا تُحفظ، فيختفي الرد من الصندوق. القراءة باسم الحساب (جلسة الموقع
     * المحفوظة في AiClient)، وقواعد قاعدة البيانات لا تعطي أي حساب إلا إشعاراته هو.
     * بلا جلسة أو عند أي خطأ: قائمة فارغة (الصندوق يعرض العامة وحدها). من خيط خلفي فقط.
     */
    /** آخر جلب للإشعارات الشخصية فشل (الصندوق ما يسجّلش «قريت» في الحساب وهو ناقص). */
    static volatile boolean lastPersonalFailed = false;

    public static List<JSONObject> fetchPersonal(Context context, int limit) {
        List<JSONObject> out = new ArrayList<>();
        lastPersonalFailed = false;
        try {
            String token = new AiClient(context).tokenOrEmpty();
            String uid = uidOf(token);
            if (uid.isEmpty()) return out;
            JSONArray rows = new JSONArray(post(queryUrl(),
                    "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"broadcast_notifications\"}],"
                            + "\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"targetUid\"},"
                            + "\"op\":\"EQUAL\",\"value\":{\"stringValue\":" + JSONObject.quote(uid) + "}}},"
                            + "\"orderBy\":[{\"field\":{\"fieldPath\":\"timestamp\"},\"direction\":\"DESCENDING\"}],"
                            + "\"limit\":" + Math.max(1, Math.min(50, limit)) + "}}", token));
            long now = System.currentTimeMillis();
            for (int i = 0; i < rows.length(); i++) {
                JSONObject doc = rows.getJSONObject(i).optJSONObject("document");
                if (doc == null) continue;
                JSONObject f = doc.optJSONObject("fields");
                if (f == null) continue;
                String kind = stringField(f, "kind");
                // بطاقة الاشتراك في المشغل تُحسب من الجهاز نفسه (ExpiryReminder): لا نكررها.
                // التنبيهات الأمنية للمدير تُعرض لحظتها ثم تُحذف، ومكانها غرفة المراقبة.
                if ("subscription_expiry".equals(kind) || "security_alert".equals(kind)) continue;
                long ts = longField(f, "timestamp");
                if (ts <= 0 || ts > now + 60_000L) continue;
                if (f.has("pending") && f.getJSONObject("pending").optBoolean("booleanValue", false)) continue;
                if (f.has("active") && !f.getJSONObject("active").optBoolean("booleanValue", true)) continue;
                String name = doc.optString("name");
                JSONObject item = new JSONObject();
                item.put("id", name.substring(name.lastIndexOf('/') + 1));
                item.put("ts", ts);
                item.put("title", stringField(f, "title"));
                item.put("message", stringField(f, "message"));
                item.put("url", stringField(f, "actionUrl"));
                item.put("image", stringField(f, "image"));
                item.put("type", stringField(f, "type"));
                item.put("kind", kind);
                out.add(item);
            }
        } catch (Throwable t) {
            lastPersonalFailed = true;
            Log.w(TAG, "personal fetch failed", t);
        }
        return out;
    }

    // ------------------------------------------------ «مقروء» صندوق الإشعارات للحساب (user_state/{uid})
    // نفس اللي في الموقع (firebase-config.js): المقروء يتحسب للحساب مش للجهاز. من خيط خلفي فقط.

    private static String docsBase() {
        String q = queryUrl();
        return q.endsWith(":runQuery") ? q.substring(0, q.length() - ":runQuery".length()) : q;
    }

    /** آخر وقت قرا فيه الحساب صندوقه على أي جهاز؛ -1 = ما فيش حساب أو تعذّر. */
    static long fetchSeenAt(Context context) {
        try {
            String token = new AiClient(context).tokenOrEmpty();
            String uid = uidOf(token);
            if (uid.isEmpty()) return -1;
            HttpURLConnection c = (HttpURLConnection) URI.create(docsBase() + "/user_state/" + uid).toURL().openConnection();
            try {
                c.setConnectTimeout(15000);
                c.setReadTimeout(20000);
                c.setRequestProperty("Authorization", "Bearer " + token);
                int code = c.getResponseCode();
                if (code == 404) return 0;
                if (code != 200) return -1;
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
                    JSONObject f = new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8)).optJSONObject("fields");
                    return f == null ? 0 : Math.max(0, longField(f, "notifSeenAt"));
                }
            } finally {
                c.disconnect();
            }
        } catch (Throwable t) {
            return -1;
        }
    }

    /** يحفظ «قريت لين هنا» في الحساب. السيرفر ياخذ الأكبر (maximum) فجهاز متأخر ما يرجّعهاش لورا. */
    static void saveSeenAt(Context context, long ts) {
        try {
            String token = new AiClient(context).tokenOrEmpty();
            String uid = uidOf(token);
            if (uid.isEmpty() || ts <= 0) return;
            String base = docsBase();
            String name = base.substring(base.indexOf("projects/")) + "/user_state/" + uid;
            String body = "{\"writes\":[{\"update\":{\"name\":" + JSONObject.quote(name) + ",\"fields\":{}},"
                    + "\"updateMask\":{\"fieldPaths\":[]},"
                    + "\"updateTransforms\":[{\"fieldPath\":\"notifSeenAt\",\"maximum\":{\"integerValue\":\"" + ts + "\"}}]}]}";
            post(base + ":commit", body, token);
        } catch (Throwable t) {
            Log.w(TAG, "save seen failed", t);
        }
    }

    /** معرّف الحساب من رمز الدخول نفسه (لا من إعداد محفوظ)، فيطابق ما تفحصه قواعد قاعدة البيانات. */
    static String uidOf(String idToken) {
        try {
            if (idToken == null) return "";
            String[] parts = idToken.split("\\.");
            if (parts.length < 2) return "";
            byte[] raw = android.util.Base64.decode(parts[1],
                    android.util.Base64.URL_SAFE | android.util.Base64.NO_PADDING | android.util.Base64.NO_WRAP);
            JSONObject claims = new JSONObject(new String(raw, StandardCharsets.UTF_8));
            String uid = claims.optString("user_id", claims.optString("sub", ""));
            return uid.matches("[A-Za-z0-9]{6,128}") ? uid : "";
        } catch (Throwable t) {
            return "";
        }
    }

    /** ضغطة على إشعار ردّ الإدارة: يفتح صندوق الإشعارات (فيه نص الرد كاملاً). */
    public static final String OPEN_INBOX_URL = "#inbox";

    static void checkNow(Context context) {
        try {
            // الإشعارات العامة فقط (targetUid فارغ). بدون هذا المرشّح كان الفحص الدوري يعرض
            // الإشعارات الشخصية لعملاء آخرين (تنبيه انتهاء اشتراك، تنبيه أمني للمدير)، كما أن
            // قواعد قاعدة البيانات ترفض الآن أي استعلام قد يشمل إشعاراً شخصياً لغير صاحبه.
            JSONArray rows = new JSONArray(post(queryUrl(),
                    "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"broadcast_notifications\"}],"
                            + "\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"targetUid\"},"
                            + "\"op\":\"EQUAL\",\"value\":{\"stringValue\":\"\"}}},"
                            + "\"orderBy\":[{\"field\":{\"fieldPath\":\"timestamp\"},\"direction\":\"DESCENDING\"}],"
                            + "\"limit\":5}}"));
            List<JSONObject> fresh = new ArrayList<>();
            long now = System.currentTimeMillis();
            for (int i = 0; i < rows.length(); i++) {
                JSONObject doc = rows.getJSONObject(i).optJSONObject("document");
                if (doc == null) continue;
                JSONObject f = doc.optJSONObject("fields");
                if (f == null) continue;
                long ts = longField(f, "timestamp");
                if (ts <= 0 || now - ts > WINDOW_MS) continue;
                // إشعار مجدول لم يحن وقته بعد: لا يُعرض قبل موعده
                if (ts > now + 60_000L) continue;
                if (f.has("pending") && f.getJSONObject("pending").optBoolean("booleanValue", false)) continue;
                if (f.has("active") && !f.getJSONObject("active").optBoolean("booleanValue", true)) continue;
                String name = doc.optString("name");
                String id = name.substring(name.lastIndexOf('/') + 1);
                JSONObject item = new JSONObject();
                item.put("id", id);
                item.put("ts", ts);
                item.put("title", stringField(f, "title"));
                item.put("message", stringField(f, "message"));
                item.put("url", stringField(f, "actionUrl"));
                item.put("image", stringField(f, "image"));
                item.put("type", stringField(f, "type"));
                putContent(item, f);
                fresh.add(item);
            }
            // من الأقدم للأحدث، فيظهر آخر إشعار في أعلى الشريط
            Collections.reverse(fresh);
            // أول فحص بعد التثبيت: أحدث إشعار وحده يظهر، وما قبله في صندوق الإشعارات (كانت تصل خمسة دفعة واحدة)
            final boolean first = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST_TS, 0) == 0;
            for (int i = 0; i < fresh.size(); i++) {
                JSONObject n = fresh.get(i);
                // نوع أطفأه العميل من إعدادات الإشعارات: يُسجَّل معروضاً (يبقى في صندوق الإشعارات) ولا يظهر
                if (markSeen(context, n.getString("id"), n.getLong("ts"))
                        && (!first || i == fresh.size() - 1)
                        && NotifPrefs.wants(context, n.optString("type", ""))) {
                    InAppBanner.setNextImage(n.optString("image", ""));
                    show(context, n.getString("id"), n.getString("title"), n.getString("message"), n.getString("url"),
                            n.optString("type", ""), n.optString("image", ""), ContentLink.fromJson(n));
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "broadcast check failed", t);
        }
    }

    /**
     * يسجّل الإشعار معروضاً، ويعيد true إن لم يُعرض من قبل. إشعار أقدم من آخر معروض يُعدّ
     * معروضاً أيضاً، حتى لا تظهر الإشعارات القديمة من جديد بعد مسح السجل.
     */
    public static synchronized boolean markSeen(Context context, String id, long ts) {
        if (id == null || id.isEmpty()) return false;
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String seen = p.getString(KEY_SEEN, "");
        if (("," + seen + ",").contains("," + id + ",")) return false;
        long lastTs = p.getLong(KEY_LAST_TS, 0);
        String updated = seen.isEmpty() ? id : seen + "," + id;
        // آخر 30 معرّفاً تكفي: النافذة 48 ساعة
        String[] parts = updated.split(",");
        if (parts.length > 30) {
            StringBuilder sb = new StringBuilder();
            for (int i = parts.length - 30; i < parts.length; i++) {
                if (sb.length() > 0) sb.append(',');
                sb.append(parts[i]);
            }
            updated = sb.toString();
        }
        p.edit().putString(KEY_SEEN, updated).putLong(KEY_LAST_TS, Math.max(lastTs, ts)).apply();
        return lastTs == 0 || ts >= lastTs;
    }

    /** إشعار متكرر من نوع واحد: يزيل السابق من شريط الإشعارات قبل عرض الجديد. */
    static void replacePrevious(Context context, String kind, String id) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String prev = p.getString("tray_" + kind, "");
        p.edit().putString("tray_" + kind, id).apply();
        NotificationManager m = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (m != null && !prev.isEmpty()) m.cancel(prev.hashCode());
    }

    public static void show(Context context, String id, String title, String message, String actionUrl) {
        show(context, id, title, message, actionUrl, "", "");
    }

    /**
     * يعرض الإشعار: مربع داخل المشغل إن كان ظاهراً، وإلا في شريط الإشعارات بقناة نوعه وصورته.
     * image: رابط https، أو صورة مضمّنة (data:)، أو "#doc" = تُجلب من وثيقة الإشعار (أكبر من حد FCM).
     */
    public static void show(final Context context, final String id, final String title, final String message,
                            final String actionUrl, final String type, final String image) {
        show(context, id, title, message, actionUrl, type, image, null);
    }

    /** link: فيلم/مسلسل الإشعار، يفتح صفحته في المشغل عند الضغط (null = يفتح المشغل فقط). */
    public static void show(final Context context, final String id, final String title, final String message,
                            final String actionUrl, final String type, final String image, final ContentLink link) {
        // مربع داخل المشغل لمدة 5 ثوانٍ إن كانت إحدى شاشاته ظاهرة (إضافة لإشعار شريط الحالة)
        InAppBanner.setNextLink(link);
        InAppBanner.setNextId(id);
        InAppBanner.show(title, message); // يُحسب «ظهر» داخل المربع نفسه بعد ما يظهر فعلاً
        if (appForeground) {
            // المستخدم داخل التطبيق بالفعل والواجهة تعرض البانر الداخلي: لا داعي لتكرار الإشعار في شريط الحالة
            return;
        }
        // تحميل الصورة شبكة: لا على الخيط الرئيسي أبداً
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            new Thread(() -> post(context, id, title, message, actionUrl, type, image, link), "notif-post").start();
        } else {
            post(context, id, title, message, actionUrl, type, image, link);
        }
    }

    private static void post(Context context, String id, String title, String message,
                             String actionUrl, String type, String image, ContentLink link) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            ensureChannel(manager, context);
            Intent intent = new Intent(context, NotifOpenActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            intent.putExtra(NotifOpenActivity.EXTRA_ID, id);
            if (actionUrl != null && !actionUrl.trim().isEmpty()) intent.putExtra(NotifOpenActivity.EXTRA_URL, actionUrl.trim());
            if (link != null) link.putInto(intent);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            int code = id != null ? id.hashCode() : (int) System.currentTimeMillis();
            PendingIntent pi = PendingIntent.getActivity(context, code, intent, flags);
            String body = message != null ? message : "";
            NotificationCompat.Builder b = new NotificationCompat.Builder(context, channelFor(type))
                    .setSmallIcon(R.drawable.ic_stat_almezo)
                    .setLargeIcon(appLogo(context))
                    .setContentTitle(title != null && !title.isEmpty() ? title : (Lang.isEnglish(context) ? "ALmEz0 Servers" : "سيرفرات الميزو"))
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
                    .setColor(0xFF22C55E)
                    .setSound(soundUri(context))
                    .setVibrate(new long[]{0, 120, 80, 120})
                    .setLights(0xFF22C55E, 800, 2000)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            // العميل أطفأ صوت الإشعارات: يصل الإشعار بلا صوت ولا اهتزاز (صوت القناة لا يتغير بعد إنشائها)
            if (!NotifPrefs.sound(context)) b.setSilent(true);
            android.graphics.Bitmap pic = scaleDown(loadImage(id, image), 720);
            if (pic != null) {
                // BigPictureStyle يعرض سطراً واحداً من النص تحت الصورة فيضيع باقي الإشعار. هنا عند فتح الإشعار:
                // العنوان والنص كاملين ثم الصورة كاملة (fitCenter بلا قص). مغلقاً يبقى الشكل العادي بصورة مصغّرة.
                b.setLargeIcon(pic);
                android.widget.RemoteViews big = new android.widget.RemoteViews(context.getPackageName(), R.layout.nat_notif_big);
                big.setTextViewText(R.id.nb_title, title != null && !title.isEmpty() ? title : "سيرفرات الميزو");
                big.setTextViewText(R.id.nb_body, body);
                big.setViewVisibility(R.id.nb_body, body.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
                big.setImageViewBitmap(R.id.nb_image, pic);
                b.setStyle(new NotificationCompat.DecoratedCustomViewStyle());
                b.setCustomBigContentView(big);
            }
            manager.notify(code, b.build());
            // «ظهر» في شريط الهاتف: فقط لو الإشعارات مسموحة للتطبيق ولقناة هذا النوع (وإلا ما يظهرش شي)
            if (id != null && systemNotifVisible(context, manager, channelFor(type))) NotifTracker.seen(context, id);
        } catch (Throwable t) {
            Log.w(TAG, "show failed", t);
        }
    }

    private static boolean systemNotifVisible(Context context, NotificationManager manager, String channelId) {
        try {
            if (!androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = manager.getNotificationChannel(channelId);
                if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
            }
            return true;
        } catch (Throwable t) {
            return true;
        }
    }

    /** شعار التطبيق كأيقونة كبيرة (الأيقونة الصغيرة يجب أن تكون شفافة وإلا ظهرت مربعاً). */
    public static android.graphics.Bitmap appLogo(Context context) {
        try {
            android.graphics.drawable.Drawable d = androidx.core.content.ContextCompat.getDrawable(context, R.mipmap.ic_launcher);
            if (d == null) return null;
            int px = (int) (64 * context.getResources().getDisplayMetrics().density);
            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(px, px, android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas c = new android.graphics.Canvas(bmp);
            d.setBounds(0, 0, px, px);
            d.draw(c);
            return bmp;
        } catch (Throwable t) {
            return null;
        }
    }

    private static String channelFor(String type) {
        if ("match".equals(type)) return CHANNEL_MATCHES;
        if ("content".equals(type)) return CHANNEL_CONTENT;
        return CHANNEL_ID;
    }

    public static android.net.Uri soundUri(Context context) {
        return android.net.Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.almezo_notify);
    }

    /** صورة بعرض أقصى maxW (صورة 1920 كاملة = 8 ميجابايت تُرسل لواجهة النظام مع كل إشعار). */
    static android.graphics.Bitmap scaleDown(android.graphics.Bitmap src, int maxW) {
        if (src == null || src.getWidth() <= maxW) return src;
        int h = Math.max(1, Math.round(src.getHeight() * (maxW / (float) src.getWidth())));
        try {
            return android.graphics.Bitmap.createScaledBitmap(src, maxW, h, true);
        } catch (Throwable t) {
            return src;
        }
    }

    /** صورة الإشعار مصغّرة (حتى 1080 عرضاً)، أو null. */
    private static android.graphics.Bitmap loadImage(String id, String image) {
        try {
            if (image == null || image.isEmpty()) return null;
            byte[] bytes;
            if ("#doc".equals(image)) {
                // صورة مرفوعة من لوحة المدير: محفوظة داخل وثيقة الإشعار (أكبر من حد رسالة FCM)
                if (id == null || !id.matches("[A-Za-z0-9_-]{4,60}")) return null;
                JSONObject doc = new JSONObject(new String(get(docUrl(id)), StandardCharsets.UTF_8));
                JSONObject f = doc.optJSONObject("fields");
                return f == null ? null : loadImage(null, stringField(f, "image"));
            } else if (image.startsWith("data:")) {
                int comma = image.indexOf(',');
                if (comma < 0) return null;
                bytes = android.util.Base64.decode(image.substring(comma + 1), android.util.Base64.DEFAULT);
            } else if (image.matches("(?i)^https?://\\S+$")) {
                bytes = get(image);
            } else {
                return null;
            }
            android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
            int sample = 1;
            while (o.outWidth / (sample * 2) >= 1080) sample *= 2;
            o.inJustDecodeBounds = false;
            o.inSampleSize = sample;
            return android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
        } catch (Throwable t) {
            Log.w(TAG, "notification image failed", t);
            return null;
        }
    }

    /** صورة الإشعار المحفوظة داخل وثيقته (data: أو https)، أو "". من خيط خلفي فقط. */
    public static String docImage(String id) {
        try {
            if (id == null || !id.matches("[A-Za-z0-9_-]{4,60}")) return "";
            JSONObject doc = new JSONObject(new String(get(docUrl(id)), StandardCharsets.UTF_8));
            JSONObject f = doc.optJSONObject("fields");
            return f == null ? "" : stringField(f, "image");
        } catch (Throwable t) {
            Log.w(TAG, "doc image failed", t);
            return "";
        }
    }

    private static String docUrl(String id) {
        String q = queryUrl();
        String base = q.endsWith(":runQuery") ? q.substring(0, q.length() - ":runQuery".length()) : q;
        return base + "/broadcast_notifications/" + id;
    }

    private static byte[] get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        try {
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setInstanceFollowRedirects(true);
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    bos.write(buf, 0, n);
                    if (bos.size() > 4 * 1024 * 1024) throw new Exception("image too large");
                }
                return bos.toByteArray();
            }
        } finally {
            c.disconnect();
        }
    }

    public static void ensureChannel(NotificationManager manager) {
        ensureChannel(manager, null);
    }

    public static void ensureChannel(NotificationManager manager, Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || manager == null) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null
                && manager.getNotificationChannel(CHANNEL_MATCHES) != null
                && manager.getNotificationChannel(CHANNEL_CONTENT) != null) return;
        Context ctx = context != null ? context : appContext;
        android.media.AudioAttributes attrs = new android.media.AudioAttributes.Builder()
                .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        String[][] defs = {
                {CHANNEL_ID, "📢 العروض والتنبيهات", "عروض سيرفرات الميزو وتحديثات التطبيق والتنبيهات المهمة"},
                {CHANNEL_MATCHES, "⚽ المباريات القوية", "تنبيه قبل المباريات الكبرى بالقناة والتوقيت"},
                {CHANNEL_CONTENT, "🎬 أفلام ومسلسلات جديدة", "أقوى الأفلام والمسلسلات المضافة حديثاً"}
        };
        for (String[] d : defs) {
            if (manager.getNotificationChannel(d[0]) != null) continue;
            NotificationChannel ch = new NotificationChannel(d[0], d[1], NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription(d[2]);
            ch.enableLights(true);
            ch.setLightColor(0xFF22C55E);
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 120, 80, 120});
            if (ctx != null) ch.setSound(soundUri(ctx), attrs);
            manager.createNotificationChannel(ch);
        }
        try { manager.deleteNotificationChannel(OLD_CHANNEL_ID); } catch (Throwable ignored) { }
    }

    private static volatile Context appContext;

    /**
     * الاشتراك في موضوع FCM "broadcast": الإشعار يصل فوراً عبر PushService. الفحص الدوري
     * أدناه يبقى احتياطاً للأجهزة بلا خدمات Google Play (صناديق TV كثيرة) أو إن تعذّر FCM.
     */
    public static void subscribePush(Context context) {
        try {
            if (com.google.firebase.FirebaseApp.getApps(context).isEmpty()) {
                com.google.firebase.FirebaseApp.initializeApp(context);
            }
            com.google.firebase.messaging.FirebaseMessaging.getInstance().subscribeToTopic("broadcast")
                    .addOnFailureListener(e -> Log.w(TAG, "FCM subscribe failed", e));

            // إعادة تأكيد اشتراك موضوع العميل أو المدير الخاص إن كان مسجّلاً
            try {
                SharedPreferences sp = context.getSharedPreferences("almezo_user_topic", Context.MODE_PRIVATE);
                String savedUid = sp.getString("active_uid", "");
                if (savedUid != null && !savedUid.isEmpty()) {
                    com.google.firebase.messaging.FirebaseMessaging.getInstance().subscribeToTopic("u_" + savedUid);
                }
            } catch (Throwable ignored) { }
        } catch (Throwable t) {
            // بلا خدمات Google Play أو بلا إعداد فايربيز: يكفي الفحص الدوري
            Log.w(TAG, "FCM unavailable", t);
        }
    }

    /** فحص دوري كل 15 دقيقة (أقل مدة يسمح بها النظام) حتى والتطبيق مغلق. */
    public static void schedule(Context context) {
        if (context != null) appContext = context.getApplicationContext();
        if (scheduled) return;
        scheduled = true;
        subscribePush(context);
        // إنشاء القنوات مبكراً ليظهر للعميل في إعدادات الهاتف كتم المباريات/الأفلام كلٌّ على حدة.
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) ensureChannel(nm, context);
        } catch (Throwable ignored) { }
        try {
            JobScheduler js = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == JOB_ID) return;
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(context, BroadcastJobService.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(15 * 60 * 1000L);
            if (context.checkCallingOrSelfPermission(android.Manifest.permission.RECEIVE_BOOT_COMPLETED)
                    == PackageManager.PERMISSION_GRANTED) {
                b.setPersisted(true);
            }
            js.schedule(b.build());
        } catch (Throwable t) {
            Log.w(TAG, "schedule failed", t);
        }
    }

    /** نسخة التطوير وحدها توجَّه لسيرفر اختبار محلي (DebugServers في مجلد debug فقط). */
    private static String queryUrl() {
        try {
            Class<?> dbg = Class.forName("com.almezo.servers.nat.DebugServers");
            Object u = dbg.getMethod("broadcastQueryUrl").invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return QUERY_URL;
    }

    private static String post(String url, String body) throws Exception {
        return post(url, body, null);
    }

    private static String post(String url, String body, String idToken) throws Exception {
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            if (idToken != null && !idToken.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + idToken);
            try (OutputStream os = c.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
                return new String(bos.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    /** فيلم/مسلسل الإشعار (إشعارات المحتوى الآلية فقط) لفتح صفحته عند الضغط. */
    private static void putContent(JSONObject item, JSONObject f) throws org.json.JSONException {
        String ct = stringField(f, "contentType");
        if (ct.isEmpty()) return;
        item.put("contentType", ct);
        item.put("contentName", stringField(f, "contentName"));
        item.put("contentYear", stringField(f, "contentYear"));
        item.put("contentId", stringField(f, "contentId"));
    }

    private static String stringField(JSONObject f, String key) {
        JSONObject v = f.optJSONObject(key);
        return v == null ? "" : v.optString("stringValue", "");
    }

    private static long longField(JSONObject f, String key) {
        JSONObject v = f.optJSONObject(key);
        if (v == null) return 0;
        if (v.has("integerValue")) {
            try { return Long.parseLong(v.optString("integerValue", "0")); } catch (Exception e) { return 0; }
        }
        if (v.has("doubleValue")) return (long) v.optDouble("doubleValue", 0);
        return 0;
    }
}
