package com.almezo.servers.nat;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * قائمة التشغيل الحالية للمشغل: قنوات القسم المفتوح (للتنقل بين القنوات بالريموت) أو حلقات
 * الموسم (للحلقة التالية). تُحفظ في الذاكرة بدل تمريرها داخل الـ Intent، لأن قسماً واحداً قد يضم
 * آلاف القنوات ويتجاوز حد حجم بيانات الـ Intent.
 */
public final class PlayQueue {

    public static final class Entry {
        public final String url, title, icon, key, streamId, type;

        public Entry(String url, String title, String icon, String key, String streamId, String type) {
            this.url = url;
            this.title = title;
            this.icon = icon;
            this.key = key;
            this.streamId = streamId;
            this.type = type;
        }

        /**
         * شعار القناة: من السيرفر، وإلا من الفهرس المدمج باسمها. يُحسب للقناة المعروضة فقط؛ كان يُحسب
         * لكل قنوات القسم (آلاف) على خيط الواجهة لحظة فتح القناة.
         */
        public String logo() {
            if (icon != null && !icon.trim().isEmpty()) return icon;
            return Models.LIVE.equals(type) ? ChannelLogos.logoFor(title) : icon;
        }
    }

    private static List<Entry> entries = Collections.emptyList();
    private static int index = 0;
    /** المسلسل والموسم اللذان منهما قائمة الحلقات (null لغيرها): لحفظ آخر حلقة وصل إليها العميل. */
    private static String seriesId, season;

    private PlayQueue() { }

    public static synchronized void set(List<Entry> list, int start) {
        entries = new ArrayList<>(list);
        index = Math.max(0, Math.min(start, entries.size() - 1));
        seriesId = null;
        season = null;
    }

    /** تغيّر عنوان السيرفر والقائمة مفتوحة: كل روابطها تنتقل للعنوان الجديد. */
    public static synchronized void rehost(String from, String to) {
        List<Entry> out = new ArrayList<>(entries.size());
        for (Entry e : entries) {
            out.add(e.url != null && e.url.startsWith(from + "/")
                    ? new Entry(to + e.url.substring(from.length()), e.title, e.icon, e.key, e.streamId, e.type) : e);
        }
        entries = out;
    }

    /** يُستدعى بعد set لقائمة حلقات. */
    static synchronized void ofSeries(String id, String seasonKey) {
        seriesId = id;
        season = seasonKey;
    }

    public static synchronized String seriesId() { return seriesId; }

    public static synchronized String season() { return season; }

    public static synchronized void single(Entry e) {
        List<Entry> l = new ArrayList<>();
        l.add(e);
        set(l, 0);
    }

    public static synchronized List<Entry> entries() {
        return entries;
    }

    public static synchronized int index() {
        return index;
    }

    public static synchronized void setIndex(int i) {
        if (!entries.isEmpty()) index = ((i % entries.size()) + entries.size()) % entries.size();
    }

    public static synchronized Entry current() {
        return entries.isEmpty() ? null : entries.get(index);
    }
}
