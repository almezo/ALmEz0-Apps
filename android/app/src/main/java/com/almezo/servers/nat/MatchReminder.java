package com.almezo.servers.nat;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Iterator;
import java.util.Map;

/**
 * "ذكّرني" في جدول المباريات: إشعار قبل المباراة بـ15 دقيقة، للعميل وحده.
 * المنبّه (AlarmManager) هو الأساس، والفحص الدوري كل 15 دقيقة (BroadcastJobService) احتياط
 * لو أُعيد تشغيل الجهاز (المنبهات تُمسح عند إعادة التشغيل). كل تذكير يُرسل مرة واحدة فقط.
 */
public final class MatchReminder {

    static final long BEFORE_MS = 15L * 60 * 1000;
    private static final String PREFS = "almezo_match_reminders";

    private MatchReminder() { }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean isSet(Context c, String id) {
        return id != null && !id.isEmpty() && prefs(c).contains(id);
    }

    /** تبديل التذكير؛ يعيد الحالة الجديدة. */
    static boolean toggle(Context c, JSONObject m, boolean en) {
        String id = m.optString("id");
        if (id.isEmpty()) return false;
        if (isSet(c, id)) {
            prefs(c).edit().remove(id).apply();
            cancelAlarm(c, id);
            return false;
        }
        JSONObject h = m.optJSONObject("h"), a = m.optJSONObject("a");
        String hn = name(h, en), an = name(a, en);
        try {
            JSONObject x = new JSONObject();
            x.put("ko", m.optLong("ko"));
            x.put("h", hn);
            x.put("a", an);
            x.put("ch", m.optString("ch"));
            x.put("en", en);
            prefs(c).edit().putString(id, x.toString()).apply();
        } catch (Exception e) {
            return false;
        }
        setAlarm(c, id, m.optLong("ko") - BEFORE_MS);
        return true;
    }

    private static String name(JSONObject t, boolean en) {
        if (t == null) return "";
        String ar = t.optString("ar"), n = t.optString("n");
        return en ? (n.isEmpty() ? ar : n) : (ar.isEmpty() ? n : ar);
    }

    private static PendingIntent pi(Context c, String id) {
        Intent i = new Intent(c, Receiver.class);
        i.putExtra("id", id);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getBroadcast(c, ("mzm" + id).hashCode(), i, flags);
    }

    private static void setAlarm(Context c, String id, long at) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            // غير دقيق بالثانية (لا يحتاج صلاحية المنبهات الدقيقة)، ويعمل والجهاز في وضع السكون
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c, id));
            else am.set(AlarmManager.RTC_WAKEUP, at, pi(c, id));
        } catch (Throwable ignored) { }
    }

    private static void cancelAlarm(Context c, String id) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.cancel(pi(c, id));
        } catch (Throwable ignored) { }
    }

    /**
     * التذكير يتبع الجدول الحالي: قد يتغيّر موعد المباراة أو قناتها بعد ضبطه، أو تؤجَّل أو تُلغى.
     * (نفس syncReminders في matches.js)
     */
    static synchronized void sync(Context c, JSONObject schedule) {
        SharedPreferences p = prefs(c);
        Map<String, ?> all = p.getAll();
        JSONObject days = schedule == null ? null : schedule.optJSONObject("days");
        if (all.isEmpty() || days == null) return;
        SharedPreferences.Editor ed = p.edit();
        boolean changed = false;
        for (Iterator<String> it = days.keys(); it.hasNext(); ) {
            JSONArray list = days.optJSONArray(it.next());
            for (int i = 0; list != null && i < list.length(); i++) {
                JSONObject m = list.optJSONObject(i);
                String id = m == null ? "" : m.optString("id");
                if (id.isEmpty() || !all.containsKey(id)) continue;
                try {
                    String state = m.optString("stn");
                    if (state.contains("POSTPONED") || state.contains("CANCEL") || state.contains("ABANDON")) {
                        ed.remove(id);
                        cancelAlarm(c, id);
                        changed = true;
                        continue;
                    }
                    JSONObject x = new JSONObject(String.valueOf(all.get(id)));
                    long ko = m.optLong("ko");
                    String ch = m.optString("ch");
                    boolean moved = ko > 0 && ko != x.optLong("ko");
                    if (!moved && (ch.isEmpty() || ch.equals(x.optString("ch")))) continue;
                    if (moved) x.put("ko", ko);
                    if (!ch.isEmpty()) x.put("ch", ch);
                    ed.putString(id, x.toString());
                    if (moved) setAlarm(c, id, ko - BEFORE_MS);
                    changed = true;
                } catch (Exception ignored) { }
            }
        }
        if (changed) ed.apply();
    }

    /** تذكير حان وقته الآن؟ */
    private static boolean anyDue(SharedPreferences p, long now) {
        for (Object v : p.getAll().values()) {
            try {
                long ko = new JSONObject(String.valueOf(v)).optLong("ko");
                if (ko > 0 && now >= ko - BEFORE_MS - 60_000L && now <= ko + 30 * 60 * 1000L) return true;
            } catch (Exception ignored) { }
        }
        return false;
    }

    /** الجدول الحالي قبل إرسال التذكير، بانتظار ثماني ثوانٍ على الأكثر (بلا إنترنت يُرسل بالموعد المحفوظ). */
    private static JSONObject freshSchedule() {
        final JSONObject[] got = {null};
        Thread t = new Thread(() -> {
            try { got[0] = MatchesDialog.load(false); } catch (Throwable ignored) { }
        }, "match-schedule");
        t.start();
        try { t.join(8000); } catch (InterruptedException ignored) { }
        return got[0];
    }

    /** يرسل التذكيرات التي حان وقتها (من المنبّه أو من الفحص الدوري) ويحذف القديمة. */
    static synchronized void checkDue(Context c) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis();
        if (anyDue(p, now)) sync(c, freshSchedule());
        SharedPreferences.Editor ed = p.edit();
        boolean changed = false;
        Iterator<String> it = p.getAll().keySet().iterator();
        while (it.hasNext()) {
            String id = it.next();
            try {
                JSONObject x = new JSONObject(String.valueOf(p.getAll().get(id)));
                long ko = x.optLong("ko");
                if (ko <= 0 || now > ko + 30 * 60 * 1000L) { ed.remove(id); changed = true; continue; }
                if (now >= ko - BEFORE_MS - 60_000L) {
                    ed.remove(id);
                    changed = true;
                    fire(c, x);
                }
            } catch (Exception e) {
                ed.remove(id);
                changed = true;
            }
        }
        if (changed) ed.apply();
    }

    private static void fire(Context c, JSONObject x) {
        boolean en = x.optBoolean("en");
        String time = MatchesDialog.hhmm(x.optLong("ko"));
        String ch = x.optString("ch");
        String title = reminderTitle(en, x.optLong("ko") - System.currentTimeMillis());
        String msg = x.optString("h") + " × " + x.optString("a") + (en ? " — at " : " — الساعة ") + time +
                (ch.isEmpty() ? "" : (en ? " on " : " على ") + ch);
        BroadcastNotifier.show(c, null, title, msg, "", "match", "");
    }

    /** العنوان يُحسب لحظة الإرسال: المنبّه قد يتأخر (وضع السكون)، فما نقولوش "بعد 15 دقيقة" والماتش بدا. */
    static String reminderTitle(boolean en, long leftMs) {
        long min = (leftMs + 59_999L) / 60_000L;
        if (leftMs <= 0) return en ? "⚽ The match has kicked off" : "⚽ المباراة بدأت";
        if (min <= 1) return en ? "⚽ Kick-off in a minute" : "⚽ المباراة تبدأ بعد دقيقة";
        if (min == 2) return en ? "⚽ Kick-off in 2 minutes" : "⚽ المباراة تبدأ بعد دقيقتين";
        if (en) return "⚽ Kick-off in " + min + " minutes";
        return "⚽ المباراة تبدأ بعد " + min + (min <= 10 ? " دقائق" : " دقيقة");
    }

    public static final class Receiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            final PendingResult pr = goAsync();
            new Thread(() -> {
                try { checkDue(context); } catch (Throwable ignored) { }
                pr.finish();
            }, "match-reminder").start();
        }
    }
}
