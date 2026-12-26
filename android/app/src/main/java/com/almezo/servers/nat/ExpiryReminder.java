package com.almezo.servers.nat;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import com.almezo.servers.R;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * تذكير يومي بتجديد الاشتراك المنتهي، في شريط إشعارات الجهاز نفسه.
 *
 * يعمل على الجهاز وحده (من الفحص الدوري BroadcastJobService كل 15 دقيقة)، فلا يصل إلا لصاحب
 * الحساب المنتهي: لا إرسال من السيرفر ولا قوائم عملاء. الضغط على الإشعار يفتح واتساب مباشرة
 * برسالة جاهزة فيها اسم المستخدم واسم السيرفر.
 *
 * قبل كل تذكير يُسأل سيرفر الاشتراك نفسه (طلب واحد): التاريخ المحفوظ في الجهاز قد يكون من قبل
 * التجديد، فلا يصل تذكير لعميل جدّد. وإن تعذر الاتصال لا يُرسل شيء ذلك اليوم.
 */
public final class ExpiryReminder {

    private static final String TAG = "ExpiryReminder";
    private static final String PREFS = "almezo_expiry_reminder";
    private static final String KEY_LAST_DAY = "last_day";        // آخر يوم أُرسل فيه تذكير (yyyyMMdd|accountId)
    private static final String KEY_LAST_CHECK = "last_check_ms"; // آخر سؤال لسيرفر الاشتراك
    private static final int NOTIF_ID = 0x45585052;
    private static final String WHATSAPP = "218945772649";
    /** ساعات التذكير: لا إزعاج ليلاً */
    private static final int FROM_HOUR = 11, TO_HOUR = 22;
    /** سؤال السيرفر مرة كل 3 ساعات كحد أقصى (حدود الاتصال في اللوحات) */
    private static final long CHECK_GAP_MS = 3L * 60 * 60 * 1000;
    /** بعد هذه المدة من الانتهاء يتوقف التذكير (عميل ترك الخدمة لا يُزعج للأبد) */
    private static final long STOP_AFTER_MS = 30L * 24 * 60 * 60 * 1000;

    private ExpiryReminder() { }

    /** يُستدعى من خيط خلفي فقط. */
    static void checkNow(Context context) {
        try {
            Context app = context.getApplicationContext();
            Calendar cal = Calendar.getInstance();
            int hour = cal.get(Calendar.HOUR_OF_DAY);
            if (hour < FROM_HOUR || hour >= TO_HOUR) return;

            Store store = new Store(app);
            Models.Account acc = store.active();
            if (acc == null) {
                // خرج من الحساب: آخر حساب استعمله إن وُجد
                java.util.List<Models.Account> all = store.accounts();
                if (all.isEmpty()) return;
                acc = all.get(0);
            }
            if (acc.username == null || acc.username.isEmpty()) return;

            String today = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date()) + "|" + acc.id;
            SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (today.equals(p.getString(KEY_LAST_DAY, ""))) return; // ذُكّر اليوم

            long expMs = expMs(acc.userInfoJson);
            long now = System.currentTimeMillis();
            // غير منتهٍ حسب المحفوظ (أو بلا تاريخ / غير محدود): لا شيء ولا طلب للسيرفر
            if (expMs <= 0 || expMs > now) return;
            if (now - expMs > STOP_AFTER_MS) return;

            // تأكيد من السيرفر قبل الإزعاج
            if (now - p.getLong(KEY_LAST_CHECK, 0) < CHECK_GAP_MS || PanelGuard.resting(acc.host)) return;
            p.edit().putLong(KEY_LAST_CHECK, now).apply();
            JSONObject fresh;
            try {
                fresh = Xtream.authenticate(acc.host, acc.username, acc.password);
            } catch (Exception netErr) {
                Log.i(TAG, "server unreachable, skip today: " + netErr);
                return; // بلا اتصال: لا تذكير غير مؤكد
            }
            if (fresh != null) {
                store.updateUserInfo(acc.id, fresh.toString());
                long freshExp = expMs(fresh.toString());
                if (freshExp <= 0 || freshExp > now) { Log.i(TAG, "renewed, no reminder"); return; } // جُدّد أو صار غير محدود
            }
            // fresh == null: السيرفر رفض الدخول، وهو ما تفعله أغلب اللوحات مع الحساب المنتهي

            if (BroadcastNotifier.isAppForeground()) { Log.i(TAG, "app in foreground, skip"); return; } // داخل التطبيق: شريط الانتهاء في الرئيسية يكفي
            show(app, acc);
            Log.i(TAG, "expiry reminder shown for " + acc.serverCode);
            p.edit().putString(KEY_LAST_DAY, today).apply();
        } catch (Throwable t) {
            Log.w(TAG, "expiry check failed", t);
        }
    }

    /** رسالة التجديد في واتساب: كل معلومة في سطر، بنفس صيغة رسائل الموقع التلقائية. */
    public static String renewMessage(String serverName, String username, boolean expired) {
        return "السلام عليكم ورحمة الله وبركاته،\n"
                + "أريد تجديد اشتراكي" + (expired ? " المنتهي" : "") + ".\n"
                + "السيرفر: " + serverName + "\n"
                + "اسم المستخدم: " + username;
    }

    private static final long DAY_MS = 24L * 60 * 60 * 1000;

    /**
     * بطاقة الاشتراك في صندوق الإشعارات: لصاحب الحساب على هذا الجهاز فقط، من التاريخ المحفوظ (بلا أي
     * طلب للسيرفر). تظهر قبل الانتهاء بـ7 أيام (وتتجدد عند 3 ثم يوم واحد) وبعد الانتهاء حتى 30 يوماً.
     * اشتراك ساري لأكثر من 7 أيام أو غير محدود = لا بطاقة.
     */
    static JSONObject inboxItem(Context context) {
        try {
            Context app = context.getApplicationContext();
            Store store = new Store(app);
            Models.Account acc = store.active();
            if (acc == null || acc.username == null || acc.username.isEmpty()) return null;
            long exp = expMs(acc.userInfoJson);
            if (exp <= 0) return null;
            long now = System.currentTimeMillis();
            Servers.Server srv = Servers.find(acc.serverCode);
            String serverName = srv != null ? srv.name : "IPTV";
            boolean en = Lang.isEnglish(app);
            boolean expired = exp <= now;
            String title, body, stageKey;
            long ts;
            if (!expired) {
                long left = exp - now;
                if (left > 7 * DAY_MS) return null;
                int days = (int) Math.ceil(left / (double) DAY_MS);
                int stage = days <= 1 ? 1 : days <= 3 ? 3 : 7;
                ts = Math.min(now, exp - stage * DAY_MS);
                stageKey = "d" + stage;
                if (en) {
                    title = "⏳ Your " + serverName + " subscription ends in " + days + (days == 1 ? " day" : " days");
                } else if (days <= 1) {
                    title = "⏳ اشتراكك في " + serverName + " ينتهي خلال يوم";
                } else {
                    title = "⏳ متبقي " + (days == 2 ? "يومان" : days + " أيام") + " على انتهاء اشتراكك في " + serverName;
                }
                body = en ? "Renew now via WhatsApp so the player doesn't stop (username: " + acc.username + ")"
                        : "جدّد الآن عبر واتساب حتى لا يتوقف المشغل — اسم المستخدم: " + acc.username;
            } else {
                if (now - exp > STOP_AFTER_MS) return null;
                ts = exp;
                stageKey = "exp";
                title = en ? "Your " + serverName + " subscription has expired" : "انتهى اشتراكك في " + serverName + " ⏰";
                body = en ? "Tap to renew via WhatsApp (username: " + acc.username + ")"
                        : "اضغط هنا لتجديد اشتراكك عبر واتساب — اسم المستخدم: " + acc.username;
            }
            String msg = renewMessage(serverName, acc.username, expired);
            JSONObject o = new JSONObject();
            o.put("id", "local_exp_" + acc.id + "_" + stageKey + "_" + (exp / 1000));
            o.put("ts", ts);
            o.put("title", title);
            o.put("message", body);
            o.put("url", "https://wa.me/" + WHATSAPP + "?text=" + Uri.encode(msg));
            o.put("linkText", en ? "Renew via WhatsApp ←" : "جدّد عبر واتساب ←");
            o.put("type", "expiry");
            o.put("local", true);
            return o;
        } catch (Throwable t) {
            return null;
        }
    }

    static long expMs(String userInfoJson) {
        try {
            String raw = new JSONObject(userInfoJson == null ? "{}" : userInfoJson).optString("exp_date", "").trim();
            if (raw.isEmpty() || "null".equals(raw)) return 0;
            long sec = Long.parseLong(raw);
            return sec > 0 ? sec * 1000L : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static void show(Context context, Models.Account acc) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        BroadcastNotifier.ensureChannel(manager, context);

        Servers.Server srv = Servers.find(acc.serverCode);
        String serverName = srv != null ? srv.name : "IPTV";
        String msg = renewMessage(serverName, acc.username, true);
        Intent wa = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + WHATSAPP + "?text=" + Uri.encode(msg)));
        wa.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getActivity(context, NOTIF_ID, wa, flags);

        boolean en = Lang.isEnglish(context);
        String title = en ? "Your " + serverName + " subscription has expired" : "انتهى اشتراكك في " + serverName + " ⏰";
        String body = en
                ? "Tap to renew via WhatsApp (username: " + acc.username + ")"
                : "اضغط هنا لتجديد اشتراكك عبر واتساب — اسم المستخدم: " + acc.username;
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, BroadcastNotifier.CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_almezo)
                .setLargeIcon(BroadcastNotifier.appLogo(context))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSound(BroadcastNotifier.soundUri(context))
                .setColor(0xFF22C55E)
                .setAutoCancel(true)
                .setContentIntent(pi);
        manager.notify(NOTIF_ID, b.build());
    }
}
