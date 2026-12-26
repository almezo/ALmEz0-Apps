package com.almezo.servers.nat;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.Dialog;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.media.tv.TvContract;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.almezo.servers.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * صفوف الميزو في شاشة التلفزيون الرئيسية (برا البرنامج)، 2026-12-24:
 * - «كمّل المشاهدة» (Watch Next): الفيلم أو المسلسل اللي وقف فيه العميل، بشريط التقدم. يطلع في أغلب
 *   شاشات أندرويد TV وGoogle TV.
 * - «جديد الميزو»: آخر الأفلام والمسلسلات المضافة في سيرفر العميل (قناة معاينة، Android TV 8+).
 * - «مباريات اليوم»: مباريات اليوم المهمة من جدولنا (مش من سيرفر IPTV).
 *
 * القواعد: أندرويد TV 8 وفوق بس (البوكسات القديمة مثل TX9 ما فيهاش الصفوف هذي، والكود ما يشتغلش عليها)؛
 * القوائم من ذاكرة الجهاز فقط (ولا طلب زايد للوحات Xtream)؛ الأقسام والأسماء اللي فيها محتوى للكبار
 * ما تطلعش؛ كل صف ينطفي من الإعدادات (خصوصية)، والصفوف تنمسح لما ما فيش حساب مفعّل أو الاشتراك خالص.
 * الضغط على أي بطاقة يفتح صفحة العمل في البرنامج (ContentLink) بنفس قواعد الإشعارات.
 */
public final class TvHome {

    private static final String TAG = "TvHome";
    private static final String PREFS = "mz_tv_home";
    public static final String WATCH_NEXT = "watch_next";
    public static final String NEW_ROW = "new_row";
    public static final String MATCHES_ROW = "matches_row";

    private static final long NEW_EVERY_MS = 6L * 60 * 60 * 1000;
    private static final long MATCHES_EVERY_MS = 30L * 60 * 1000;
    private static final long PROGRESS_EVERY_MS = 45_000L;
    private static final int NEW_MOVIES = 12, NEW_SERIES = 8, MATCHES_MAX = 12;
    private static final long PENDING_MAX_MS = 5 * 60_000L;

    private static final ExecutorService IO = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "mz-tvhome");
        t.setPriority(Thread.MIN_PRIORITY);
        return t;
    });

    private TvHome() { }

    // ------------------------------------------------------------------ الدعم والإعدادات

    /** شاشة أندرويد TV 8 وفوق (فيها مزوّد الصفوف). */
    private static Boolean supportedCache;

    public static boolean supported(Context c) {
        if (c == null || Build.VERSION.SDK_INT < 26) return false;
        if (supportedCache != null) return supportedCache;
        boolean ok;
        try {
            PackageManager pm = c.getPackageManager();
            ok = pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        } catch (Throwable t) {
            ok = false;
        }
        supportedCache = ok;
        return ok;
    }

    private static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static boolean enabled(Context c, String key) {
        return sp(c).getBoolean("on_" + key, true);
    }

    private static void setEnabled(Activity a, String key, boolean on) {
        sp(a).edit().putBoolean("on_" + key, on).putLong("at_" + key, 0).apply();
        final Context app = a.getApplicationContext();
        if (!on) {
            IO.execute(() -> {
                if (WATCH_NEXT.equals(key)) clearWatchNext(app);
                else dropChannel(app, key);
            });
        } else {
            refresh(a);
        }
    }

    // ------------------------------------------------------------------ «كمّل المشاهدة»

    /**
     * قبل فتح المشغل من صفحة فيلم أو مسلسل: منين جا اللي بيتشغّل (الاسم والصورة والرقم). المشغل ما يعرفش
     * اسم المسلسل (يشوف الحلقة بس)، فنحفظوه هنا ونربطوا بيه تقدم الحلقات.
     */
    public static void remember(Context c, String type, String id, String name, String cover, String year) {
        if (!supported(c) || id == null || name == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("type", type);
            o.put("id", id);
            o.put("name", name);
            o.put("cover", cover == null ? "" : cover);
            o.put("year", year == null ? "" : year);
            sp(c).edit().putString("ctx", o.toString()).apply();
        } catch (Exception ignored) { }
    }

    /**
     * تقدم المشاهدة من المشغل (كل ما يحفظ مكان التوقف). contentKey: «vod:رقم» أو «ep:رقم الحلقة».
     * ended = الفيلم خلص (يتشال من الصف). force = حفظ عند الخروج (بلا تقطير).
     */
    public static void progress(Context c, String contentKey, String episodeTitle, long pos, long dur, boolean ended, boolean force) {
        if (contentKey == null || !supported(c) || !enabled(c, WATCH_NEXT)) return;
        final Context app = c.getApplicationContext();
        JSONObject ctx;
        try { ctx = new JSONObject(sp(app).getString("ctx", "{}")); } catch (Exception e) { return; }
        String type = ctx.optString("type"), id = ctx.optString("id");
        boolean vod = Models.VOD.equals(type) && contentKey.equals("vod:" + id);
        boolean series = Models.SERIES.equals(type) && contentKey.startsWith("ep:");
        if (!vod && !series) return;
        final String key = (vod ? "vod:" : "series:") + id;
        if (vod && ended) {
            IO.execute(() -> removeWatchNext(app, key));
            return;
        }
        if (dur <= 0 || pos < 10_000) return;
        long now = System.currentTimeMillis();
        if (!force && now - sp(app).getLong("wn_at_" + key, 0) < PROGRESS_EVERY_MS) return;
        sp(app).edit().putLong("wn_at_" + key, now).apply();
        final String name = ctx.optString("name"), cover = ctx.optString("cover"), year = ctx.optString("year");
        String ep = series ? episodeTitle : null;
        // المشغل يكتب «اسم المسلسل - الحلقة 3»: في البطاقة الاسم فوق والحلقة تحته
        if (ep != null && !name.isEmpty() && ep.startsWith(name + " - ")) ep = ep.substring(name.length() + 3);
        final String epTitle = ep;
        IO.execute(() -> upsertWatchNext(app, key, vod, id, name, cover, year, epTitle, pos, dur));
    }

    /** العميل شال العمل من «متابعة المشاهدة» في البرنامج: يتشال من الشاشة الرئيسية كمان. */
    public static void forget(Context c, String type, String id) {
        if (!supported(c) || id == null) return;
        final Context app = c.getApplicationContext();
        final String key = (Models.SERIES.equals(type) ? "series:" : "vod:") + id;
        IO.execute(() -> removeWatchNext(app, key));
    }

    @TargetApi(26)
    private static void upsertWatchNext(Context c, String key, boolean vod, String id, String name, String cover,
                                        String year, String episode, long pos, long dur) {
        try {
            ContentResolver cr = c.getContentResolver();
            ContentValues v = new ContentValues();
            v.put(TvContract.WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, TvContract.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE);
            v.put(TvContract.WatchNextPrograms.COLUMN_TYPE, vod ? TvContract.PreviewPrograms.TYPE_MOVIE : TvContract.PreviewPrograms.TYPE_TV_SERIES);
            v.put(TvContract.WatchNextPrograms.COLUMN_TITLE, name);
            if (episode != null && !episode.isEmpty()) v.put(TvContract.WatchNextPrograms.COLUMN_EPISODE_TITLE, episode);
            v.put(TvContract.WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, System.currentTimeMillis());
            v.put(TvContract.WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, (int) Math.min(Integer.MAX_VALUE, pos));
            v.put(TvContract.WatchNextPrograms.COLUMN_DURATION_MILLIS, (int) Math.min(Integer.MAX_VALUE, dur));
            if (cover != null && cover.startsWith("http")) {
                v.put(TvContract.WatchNextPrograms.COLUMN_POSTER_ART_URI, cover);
                v.put(TvContract.WatchNextPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, TvContract.PreviewPrograms.ASPECT_RATIO_2_3);
            }
            v.put(TvContract.WatchNextPrograms.COLUMN_INTENT_URI, openIntent(c, vod ? "movie" : "series", name, year, id));
            v.put(TvContract.WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, key);
            long pid = sp(c).getLong("wn_" + key, -1);
            int n = 0;
            if (pid > 0) {
                // العميل شاله بنفسه من الشاشة الرئيسية (يتخبّى، ما يتمسحش) ورجع يتفرج: بطاقة جديدة ظاهرة
                Uri row = TvContract.buildWatchNextProgramUri(pid);
                boolean hidden = false;
                try (Cursor cur = cr.query(row, new String[]{TvContract.WatchNextPrograms.COLUMN_BROWSABLE}, null, null, null)) {
                    if (cur != null && cur.moveToFirst()) hidden = cur.getInt(0) == 0;
                }
                if (hidden) cr.delete(row, null, null);
                else n = cr.update(row, v, null, null);
            }
            if (n <= 0) {
                // أول مرة، أو العميل شاله من الشاشة الرئيسية ورجع يتفرج فيه: نضيفوه من جديد
                Uri u = cr.insert(TvContract.WatchNextPrograms.CONTENT_URI, v);
                if (u != null) {
                    pid = ContentUris.parseId(u);
                    sp(c).edit().putLong("wn_" + key, pid).putStringSet("wn_keys", addTo(sp(c).getStringSet("wn_keys", null), key)).apply();
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "watch next update failed", t);
        }
    }

    @TargetApi(26)
    private static void removeWatchNext(Context c, String key) {
        long pid = sp(c).getLong("wn_" + key, -1);
        if (pid <= 0) return;
        try {
            c.getContentResolver().delete(TvContract.buildWatchNextProgramUri(pid), null, null);
        } catch (Throwable t) {
            Log.w(TAG, "watch next delete failed", t);
        }
        Set<String> keys = new HashSet<>(sp(c).getStringSet("wn_keys", Collections.emptySet()));
        keys.remove(key);
        sp(c).edit().remove("wn_" + key).remove("wn_at_" + key).putStringSet("wn_keys", keys).apply();
    }

    private static void clearWatchNext(Context c) {
        for (String key : new ArrayList<>(sp(c).getStringSet("wn_keys", Collections.emptySet()))) removeWatchNext(c, key);
    }

    private static Set<String> addTo(Set<String> old, String k) {
        Set<String> s = old == null ? new HashSet<>() : new HashSet<>(old);
        s.add(k);
        return s;
    }

    // ------------------------------------------------------------------ التحديث من الرئيسية

    /**
     * من الشاشة الرئيسية للبرنامج (onResume): يتأكد من الحساب، ويجدد «جديد الميزو» كل 6 ساعات و«مباريات
     * اليوم» كل نص ساعة. ما فيش حساب مفعّل أو الاشتراك خالص = كل صفوف العميل تنمسح.
     */
    public static void refresh(Activity a) {
        if (!supported(a)) return;
        final Context app = a.getApplicationContext();
        IO.execute(() -> update(app, MATCHES_EVERY_MS));
        // الشاشة تظهر أول صف للبرنامج وحدها، والثاني يحتاج موافقة العميل: نسألوه مرة وحدة بس لكل صف
        // (نافذة النظام نفسه)، ولو رفض يقدر يفعّله بعدين من «صفوف شاشة التلفزيون» في صفحة الحساب.
        IO.execute(() -> askedNow = false);
        for (String key : new String[]{NEW_ROW, MATCHES_ROW}) {
            if (enabled(app, key) && !sp(app).getBoolean("asked_" + key, false)) askBrowsableLater(a, key, true);
        }
    }

    /**
     * من الفحص الدوري (BroadcastJobService، كل ربع ساعة تقريباً والبرنامج مسكّر): التلفزيون ممكن يقعد
     * أيام بلا ما يتفتح البرنامج، فمباريات البارح ما تقعدش في الصف. جدول المباريات يتقرا مرة كل 3 ساعات
     * بس (أو أول ما يتبدل اليوم)، عشان ما نكثروش القراءات من Firebase.
     */
    public static void background(Context c) {
        if (!supported(c)) return;
        try {
            IO.submit(() -> update(c.getApplicationContext(), 3L * 60 * 60 * 1000)).get();
        } catch (Throwable ignored) { }
    }

    private static void update(Context app, long matchesEvery) {
        Models.Account acc = new Store(app).active();
        boolean valid = acc != null && !expired(acc);
        // حساب ثاني (تبديل من نافذة الحسابات): صفوف الحساب القديم تنمسح و«جديد الميزو» يتجدد من سيرفره
        String was = sp(app).getString("acc", "");
        String nowId = acc == null ? "" : acc.id;
        if (!was.equals(nowId)) {
            if (!was.isEmpty()) clearWatchNext(app);
            sp(app).edit().putString("acc", nowId).putLong("at_" + NEW_ROW, 0).apply();
        }
        if (!valid) {
            clearWatchNext(app);
            dropChannel(app, NEW_ROW);
        } else if (enabled(app, NEW_ROW) && due(app, NEW_ROW, NEW_EVERY_MS)) {
            fillNewRow(app, acc);
        }
        if (enabled(app, MATCHES_ROW)) {
            String today = MatchesDialog.libyaDay(System.currentTimeMillis());
            boolean newDay = !today.equals(sp(app).getString("matches_day", ""));
            if (newDay || due(app, MATCHES_ROW, matchesEvery)) fillMatchesRow(app);
        }
    }

    /** خروج من الحساب أو حذف السيرفر: صفوف العميل الشخصية تنمسح فوراً. */
    public static void clearAccount(Context c) {
        if (!supported(c)) return;
        final Context app = c.getApplicationContext();
        IO.execute(() -> {
            clearWatchNext(app);
            dropChannel(app, NEW_ROW);
        });
    }

    private static boolean due(Context c, String key, long every) {
        long at = sp(c).getLong("at_" + key, 0);
        return System.currentTimeMillis() - at >= every;
    }

    private static boolean expired(Models.Account acc) {
        try {
            String raw = new JSONObject(acc.userInfoJson == null ? "{}" : acc.userInfoJson).optString("exp_date", "").trim();
            if (raw.isEmpty() || "null".equals(raw)) return false;
            long secs = Long.parseLong(raw);
            if (secs <= 0) return false;
            long ms = secs > 1e11 ? secs : secs * 1000L;
            return ms < System.currentTimeMillis();
        } catch (Exception e) {
            return false;
        }
    }

    // ------------------------------------------------------------------ «جديد الميزو»

    private static void fillNewRow(Context c, Models.Account acc) {
        List<Program> out = new ArrayList<>();
        Xtream x = new Xtream(c, acc).cacheOnly();
        boolean en = Lang.isEnglish(c);
        for (String type : new String[]{Models.VOD, Models.SERIES}) {
            List<Models.Item> items;
            Set<String> adultCats = new HashSet<>();
            try {
                items = x.streams(type, false);
            } catch (Throwable t) {
                continue; // ما تحمّلتش قبل على الجهاز: نستنوا لين العميل يفتح القائمة بنفسه
            }
            try {
                for (Models.Category cat : x.categories(type, false)) if (adult(cat.name)) adultCats.add(cat.id);
            } catch (Throwable ignored) { }
            List<Models.Item> fresh = new ArrayList<>();
            for (Models.Item it : items) {
                if (it == null || it.id == null || it.name == null || it.added <= 0) continue;
                if (it.inAny(adultCats) || adult(it.name)) continue;
                if (it.icon == null || !it.icon.startsWith("http")) continue;
                fresh.add(it);
            }
            Collections.sort(fresh, (p, q) -> Long.compare(q.added, p.added));
            int max = Models.VOD.equals(type) ? NEW_MOVIES : NEW_SERIES;
            for (int i = 0; i < fresh.size() && i < max; i++) {
                Models.Item it = fresh.get(i);
                Program p = new Program();
                p.vod = Models.VOD.equals(type);
                p.title = it.safeName();
                // المسلسل يطلع هنا كمان لما تنزل له حلقة جديدة (تاريخ آخر تعديل)، فما نكتبوش «جديد»
                p.desc = p.vod ? (en ? "Movie" : "فيلم") : (en ? "Series" : "مسلسل");
                if (it.rating > 0) p.desc += " · ⭐ " + String.format(Locale.US, "%.1f", it.rating);
                p.poster = it.icon;
                p.aspect = TvContract.PreviewPrograms.ASPECT_RATIO_2_3;
                p.intent = openIntent(c, p.vod ? "movie" : "series", it.safeName(), "", it.id);
                p.key = (p.vod ? "vod:" : "series:") + it.id;
                p.added = it.added;
                out.add(p);
            }
        }
        if (out.isEmpty()) return;
        // أفلام ومسلسلات مخلوطين من الأحدث
        Collections.sort(out, (p, q) -> Long.compare(q.added, p.added));
        String name = en ? "New on Almezo" : "جديد الميزو";
        if (writeChannel(c, NEW_ROW, name, out)) sp(c).edit().putLong("at_" + NEW_ROW, System.currentTimeMillis()).apply();
    }

    /** قسم أو اسم فيه محتوى للكبار: ما يطلعش في شاشة البيت (يشوفها كل العيلة). */
    static boolean adult(String s) {
        if (s == null) return false;
        String n = s.toLowerCase(Locale.ROOT);
        return n.contains("xxx") || n.contains("adult") || n.contains("18+") || n.contains("+18") || n.contains("porn")
                || n.contains("sex") || n.contains("erotic") || n.contains("للكبار") || n.contains("كبار فقط") || n.contains("بالغين");
    }

    // ------------------------------------------------------------------ «مباريات اليوم»

    private static void fillMatchesRow(Context c) {
        boolean en = Lang.isEnglish(c);
        List<Program> out = new ArrayList<>();
        try {
            JSONObject s = MatchesDialog.load(false);
            JSONObject days = s.optJSONObject("days");
            JSONArray arr = days == null ? null : days.optJSONArray(MatchesDialog.libyaDay(System.currentTimeMillis()));
            List<JSONObject> list = new ArrayList<>();
            if (arr != null) for (int i = 0; i < arr.length(); i++) {
                JSONObject m = arr.optJSONObject(i);
                if (m == null || "post".equals(m.optString("st")) || m.optInt("imp") < 7) continue;
                list.add(m);
            }
            Collections.sort(list, (p, q) -> Long.compare(p.optLong("ko"), q.optLong("ko")));
            for (int i = 0; i < list.size() && i < MATCHES_MAX; i++) {
                JSONObject m = list.get(i);
                JSONObject h = m.optJSONObject("h"), aw = m.optJSONObject("a");
                if (h == null || aw == null) continue;
                Program p = new Program();
                p.title = team(h, en) + " × " + team(aw, en);
                boolean live = "in".equals(m.optString("st"));
                String league = en ? m.optString("lg") : m.optString("lgAr", m.optString("lg"));
                String ch = m.optString("ch");
                p.desc = (live ? (en ? "🔴 Live now" : "🔴 مباشر الآن") : MatchesDialog.hhmm(m.optLong("ko")))
                        + (league.isEmpty() ? "" : " · " + league) + (ch.isEmpty() ? "" : " · " + ch);
                String logo = h.optString("logo");
                p.poster = logo.startsWith("http") ? logo : null;
                p.aspect = TvContract.PreviewPrograms.ASPECT_RATIO_1_1;
                p.event = true;
                Intent i2 = new Intent(c, TvRowOpenActivity.class).putExtra(TvRowOpenActivity.EXTRA_OPEN, "matches");
                p.intent = i2.toUri(Intent.URI_INTENT_SCHEME);
                p.key = "match:" + m.optString("id", String.valueOf(i));
                out.add(p);
            }
        } catch (Throwable t) {
            Log.w(TAG, "matches row failed", t);
            return;
        }
        String name = en ? "Today's matches" : "مباريات اليوم";
        // يوم بلا مباريات مهمة: الصف يتفضّى (مش مباريات البارح)
        if (writeChannel(c, MATCHES_ROW, name, out)) sp(c).edit().putLong("at_" + MATCHES_ROW, System.currentTimeMillis())
                .putString("matches_day", MatchesDialog.libyaDay(System.currentTimeMillis())).apply();
    }

    private static String team(JSONObject t, boolean en) {
        String ar = t.optString("ar"), n = t.optString("n");
        return en ? (n.isEmpty() ? ar : n) : (ar.isEmpty() ? n : ar);
    }

    // ------------------------------------------------------------------ قنوات المعاينة

    private static final class Program {
        String title, desc, poster, intent, key;
        int aspect;
        boolean vod, event;
        long added;
    }

    @TargetApi(26)
    private static boolean writeChannel(Context c, String key, String name, List<Program> programs) {
        try {
            // يوم بلا مباريات وما فيش صف من قبل: ما نعملوش صف فاضي
            if (programs.isEmpty() && sp(c).getLong("ch_" + key, -1) <= 0) return true;
            long ch = ensureChannel(c, key, name);
            if (ch <= 0) return false;
            ContentResolver cr = c.getContentResolver();
            cr.delete(TvContract.buildPreviewProgramsUriForChannel(ch), null, null);
            int weight = programs.size();
            List<ContentValues> rows = new ArrayList<>();
            for (Program p : programs) {
                ContentValues v = new ContentValues();
                v.put(TvContract.PreviewPrograms.COLUMN_CHANNEL_ID, ch);
                v.put(TvContract.PreviewPrograms.COLUMN_TYPE, p.event ? TvContract.PreviewPrograms.TYPE_EVENT
                        : (p.vod ? TvContract.PreviewPrograms.TYPE_MOVIE : TvContract.PreviewPrograms.TYPE_TV_SERIES));
                v.put(TvContract.PreviewPrograms.COLUMN_TITLE, p.title);
                if (p.desc != null) v.put(TvContract.PreviewPrograms.COLUMN_SHORT_DESCRIPTION, p.desc);
                if (p.poster != null) {
                    v.put(TvContract.PreviewPrograms.COLUMN_POSTER_ART_URI, p.poster);
                    v.put(TvContract.PreviewPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, p.aspect);
                }
                v.put(TvContract.PreviewPrograms.COLUMN_INTENT_URI, p.intent);
                v.put(TvContract.PreviewPrograms.COLUMN_INTERNAL_PROVIDER_ID, p.key);
                v.put(TvContract.PreviewPrograms.COLUMN_WEIGHT, weight--);
                rows.add(v);
            }
            if (!rows.isEmpty()) cr.bulkInsert(TvContract.PreviewPrograms.CONTENT_URI, rows.toArray(new ContentValues[0]));
            Log.i(TAG, key + " row: " + rows.size() + " cards");
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "channel write failed " + key, t);
            return false;
        }
    }

    @TargetApi(26)
    private static long ensureChannel(Context c, String key, String name) {
        ContentResolver cr = c.getContentResolver();
        long id = sp(c).getLong("ch_" + key, -1);
        if (id > 0) {
            try (Cursor cur = cr.query(TvContract.buildChannelUri(id), new String[]{TvContract.Channels._ID}, null, null, null)) {
                if (cur != null && cur.moveToFirst()) {
                    ContentValues v = new ContentValues();
                    v.put(TvContract.Channels.COLUMN_DISPLAY_NAME, name); // لغة البرنامج تتبدل
                    cr.update(TvContract.buildChannelUri(id), v, null, null);
                    return id;
                }
            } catch (Throwable ignored) { }
        }
        ContentValues v = new ContentValues();
        v.put(TvContract.Channels.COLUMN_TYPE, TvContract.Channels.TYPE_PREVIEW);
        v.put(TvContract.Channels.COLUMN_DISPLAY_NAME, name);
        v.put(TvContract.Channels.COLUMN_INTERNAL_PROVIDER_ID, key);
        Intent app = c.getPackageManager().getLeanbackLaunchIntentForPackage(c.getPackageName());
        if (app == null) app = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (app != null) v.put(TvContract.Channels.COLUMN_APP_LINK_INTENT_URI, app.toUri(Intent.URI_INTENT_SCHEME));
        Uri u = cr.insert(TvContract.Channels.CONTENT_URI, v);
        if (u == null) return -1;
        id = ContentUris.parseId(u);
        sp(c).edit().putLong("ch_" + key, id).apply();
        writeLogo(c, id);
        // أول قناة للبرنامج تطلع وحدها؛ الثانية الشاشة تسأل العميل (من الإعدادات، showSettings)
        try { TvContract.requestChannelBrowsable(c, id); } catch (Throwable ignored) { }
        return id;
    }

    @TargetApi(26)
    private static void dropChannel(Context c, String key) {
        long id = sp(c).getLong("ch_" + key, -1);
        if (id <= 0) return;
        try { c.getContentResolver().delete(TvContract.buildChannelUri(id), null, null); } catch (Throwable ignored) { }
        sp(c).edit().remove("ch_" + key).remove("at_" + key).apply();
    }

    @TargetApi(26)
    private static boolean browsable(Context c, String key) {
        long id = sp(c).getLong("ch_" + key, -1);
        if (id <= 0) return false;
        try (Cursor cur = c.getContentResolver().query(TvContract.buildChannelUri(id),
                new String[]{TvContract.Channels.COLUMN_BROWSABLE}, null, null, null)) {
            return cur != null && cur.moveToFirst() && cur.getInt(0) == 1;
        } catch (Throwable t) {
            return false;
        }
    }

    @TargetApi(26)
    private static void writeLogo(Context c, long channelId) {
        try {
            Drawable d = c.getPackageManager().getApplicationIcon(c.getPackageName());
            int size = 256;
            Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            d.setBounds(0, 0, size, size);
            d.draw(cv);
            try (OutputStream os = c.getContentResolver().openOutputStream(TvContract.buildChannelLogoUri(channelId))) {
                if (os != null) b.compress(Bitmap.CompressFormat.PNG, 100, os);
            }
        } catch (Throwable t) {
            Log.w(TAG, "channel logo failed", t);
        }
    }

    // ------------------------------------------------------------------ الفتح

    private static String openIntent(Context c, String type, String name, String year, String id) {
        Intent i = new Intent(c, TvRowOpenActivity.class);
        i.putExtra("contentType", type);
        i.putExtra("contentName", name);
        i.putExtra("contentYear", year == null ? "" : year);
        i.putExtra("contentId", id == null ? "" : id);
        return i.toUri(Intent.URI_INTENT_SCHEME);
    }

    /** ضغطة على بطاقة مباراة: أول شاشة للبرنامج تظهر تفتح جدول المباريات. */
    static void setPendingMatches(Context c) {
        sp(c).edit().putLong("pending_matches", System.currentTimeMillis()).apply();
    }

    public static long pendingAt(Context c) { return sp(c).getLong("pending_matches", 0); }

    static boolean takePendingMatches(Context c) {
        long at = sp(c).getLong("pending_matches", 0);
        if (at == 0) return false;
        sp(c).edit().remove("pending_matches").apply();
        return System.currentTimeMillis() - at < PENDING_MAX_MS;
    }

    // ------------------------------------------------------------------ نافذة الإعدادات

    /** «صفوف شاشة التلفزيون» من صفحة الحساب: مفتاح لكل صف، يتحفظ ويطبّق فوراً. */
    public static void showSettings(final Activity a) {
        if (a == null || a.isFinishing() || !supported(a)) return;
        float dp = a.getResources().getDisplayMetrics().density;
        final Dialog d = new NatDialog(a);
        ScrollView scroll = new ScrollView(a);
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setLayoutDirection(Lang.direction(a));
        int pad = Math.round(22 * dp);
        box.setPadding(pad, pad, pad, pad);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(20 * dp);
        bg.setColor(0xF2111827);
        bg.setStroke(Math.round(1 * dp), 0x33FFFFFF);
        box.setBackground(bg);
        scroll.addView(box);

        TextView head = new TextView(a);
        head.setText(Lang.t(a, "صفوف الميزو في شاشة التلفزيون"));
        head.setTextColor(0xFFFFFFFF);
        head.setTextSize(19);
        head.setTypeface(head.getTypeface(), Typeface.BOLD);
        box.addView(head);
        TextView sub = new TextView(a);
        sub.setText(Lang.t(a, "تظهر في الشاشة الرئيسية للتلفزيون خارج البرنامج. الضغط على أي بطاقة يفتحها في الميزو."));
        sub.setTextColor(0xFF94A3B8);
        sub.setTextSize(14);
        sub.setPadding(0, Math.round(6 * dp), 0, Math.round(14 * dp));
        box.addView(sub);

        Object[][] rows = {
                {WATCH_NEXT, R.drawable.fa_clock_rotate_left, "متابعة المشاهدة", "الفيلم أو المسلسل الذي توقفت عنده، ليُفتح وتكمل من حيث توقفت"},
                {NEW_ROW, R.drawable.fa_film, "جديد الميزو", "آخر الأفلام والمسلسلات في سيرفرك"},
                {MATCHES_ROW, R.drawable.fa_futbol, "مباريات اليوم", "المباريات المهمة اليوم ووقتها والقناة"}
        };
        View first = null;
        for (Object[] r : rows) {
            View v = row(a, d, (String) r[0], (Integer) r[1], (String) r[2], (String) r[3]);
            if (first == null) first = v;
            box.addView(v);
        }
        TextView note = new TextView(a);
        note.setText(Lang.t(a, "إن لم يظهر صف: من الشاشة الرئيسية للتلفزيون ← «تخصيص القنوات» وفعّل صفوف الميزو. بعض شاشات البوكسات لا تدعم هذه الصفوف."));
        note.setTextColor(0xFF94A3B8);
        note.setTextSize(13);
        note.setPadding(0, Math.round(8 * dp), 0, 0);
        box.addView(note);

        d.setContentView(scroll);
        Fx.install(d.getWindow());
        if (d.getWindow() != null) {
            int w = Math.min(Math.round(640 * dp), a.getResources().getDisplayMetrics().widthPixels - Math.round(32 * dp));
            d.getWindow().setLayout(w, ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        d.show();
        if (first != null) first.requestFocus();
    }

    private static View row(final Activity a, final Dialog d, final String key, int icon, String label, String hint) {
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
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Math.round(10 * dp);
        row.setLayoutParams(lp);

        android.widget.ImageView ic = new android.widget.ImageView(a);
        ic.setImageResource(icon);
        ic.setColorFilter(0xFF4ADE80);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(Math.round(22 * dp), Math.round(22 * dp));
        ilp.setMarginEnd(Math.round(12 * dp));
        row.addView(ic, ilp);

        LinearLayout texts = new LinearLayout(a);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView t = new TextView(a);
        t.setText(Lang.t(a, label));
        t.setTextColor(0xFFFFFFFF);
        t.setTextSize(16);
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        texts.addView(t);
        TextView h = new TextView(a);
        h.setText(Lang.t(a, hint));
        h.setTextColor(0xFF94A3B8);
        h.setTextSize(13);
        texts.addView(h);
        row.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        final TextView state = new TextView(a);
        state.setTextSize(13);
        state.setTypeface(state.getTypeface(), Typeface.BOLD);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.setMarginEnd(Math.round(10 * dp));
        row.addView(state, slp);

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
            boolean on = enabled(a, key);
            trackBg.setColor(on ? 0xFF22C55E : 0xFF475569);
            klp.gravity = Gravity.CENTER_VERTICAL | (on ? Gravity.END : Gravity.START);
            knob.setLayoutParams(klp);
            state.setText(Lang.t(a, on ? "مفعّل" : "متوقف"));
            state.setTextColor(on ? 0xFF4ADE80 : 0xFF94A3B8);
            row.setContentDescription(Lang.t(a, label) + " - " + state.getText());
        };
        paint.run();
        row.setOnClickListener(v -> {
            boolean on = !enabled(a, key);
            setEnabled(a, key, on);
            paint.run();
            // صف ثاني غير الأول: الشاشة تحتاج موافقة العميل باش يطلع (نافذة من النظام نفسه)
            if (on && !WATCH_NEXT.equals(key)) askBrowsableLater(a, key, false);
        });
        BaseActivity.applyFocusScale(row, 1.02f);
        return row;
    }

    private static volatile boolean askedNow;

    /** بعد ما القناة تتعمل (التحديث في الخلفية): لو مش ظاهرة، نطلبوا من الشاشة تسأل العميل. */
    private static void askBrowsableLater(final Activity a, final String key, final boolean onceOnly) {
        final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
        IO.execute(() -> {
            if (Build.VERSION.SDK_INT < 26) return;
            long id = sp(a).getLong("ch_" + key, -1);
            if (id <= 0) return; // الصف ما تعملش بعد (ما فيش قوائم أو مباريات): نسألوا لما يتعمل
            if (browsable(a, key)) {
                sp(a).edit().putBoolean("asked_" + key, true).apply();
                return;
            }
            if (onceOnly) {
                // سؤال واحد في كل مرة (لو الصفين جداد، الثاني ينسأل لما العميل يرجع للرئيسية)
                if (sp(a).getBoolean("asked_" + key, false) || askedNow) return;
                askedNow = true;
                sp(a).edit().putBoolean("asked_" + key, true).apply();
            }
            final long chId = id;
            ui.post(() -> {
                if (a.isFinishing() || a.isDestroyed()) return;
                try {
                    Intent i = new Intent(TvContract.ACTION_REQUEST_CHANNEL_BROWSABLE);
                    i.putExtra(TvContract.EXTRA_CHANNEL_ID, chId);
                    a.startActivityForResult(i, 7731);
                } catch (Throwable ignored) { }
            });
        });
    }
}
