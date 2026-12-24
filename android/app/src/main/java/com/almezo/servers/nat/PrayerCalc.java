package com.almezo.servers.nat;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.Reader;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * حساب مواقيت الصلاة فقط (بدون شاشات)، نسخة طبق الأصل من player-extras.js في برنامج الكمبيوتر: أي تعديل هنا يتعدّل هناك.
 *
 * ليبيا: الجداول الرسمية للهيئة العامة للأوقاف والشؤون الإسلامية لأقرب مدينة من 122 (assets/prayer-ly.txt،
 * CC BY 4.0 عن dhikr.ly). الحساب الفلكي ما يطابقهاش (فروق 3-20 دقيقة في بعض المدن)، فالجدول هو المرجع.
 * برّا ليبيا: طريقة كل دولة (METHODS)، وفوق خط عرض عالي قاعدة الزاوية (الفجر والعشاء ما يختفوش صيفاً).
 * اليوم = تاريخ المدينة نفسها (منطقتها الزمنية)، مش تاريخ الجهاز.
 */
final class PrayerCalc {
    private PrayerCalc() {}

    static final long NONE = Long.MIN_VALUE;
    static final int[] ADHAN = {0, 2, 3, 4, 5};

    /** f/i = زاوية الفجر/العشاء، im = العشاء بعد المغرب بالدقائق (ram في رمضان)، o = دقائق تعديل [فجر، شروق، ظهر، عصر، مغرب، عشاء]، h = عصر حنفي */
    static final class Method {
        final String ar, en;
        final double f, i;
        final int im, ram;
        final int[] o;
        final boolean h;

        Method(String ar, String en, double f, double i, int im, int ram, int[] o, boolean h) {
            this.ar = ar; this.en = en; this.f = f; this.i = i; this.im = im; this.ram = ram;
            this.o = o == null ? new int[6] : o; this.h = h;
        }
    }

    private static Method m(String ar, String en, double f, double i) { return new Method(ar, en, f, i, 0, 0, null, false); }
    private static Method m(String ar, String en, double f, double i, int[] o) { return new Method(ar, en, f, i, 0, 0, o, false); }

    static final Map<String, Method> METHODS = new HashMap<>();
    static final Map<String, String> COUNTRY_METHOD = new HashMap<>();
    static {
        METHODS.put("MWL", m("رابطة العالم الإسلامي", "Muslim World League", 18, 17));
        METHODS.put("EG", m("الهيئة المصرية العامة للمساحة", "Egyptian General Authority of Survey", 19.5, 17.5, new int[]{0, 0, 1, 0, 0, 0}));
        METHODS.put("UQ", new Method("تقويم أم القرى", "Umm al-Qura", 18.5, 0, 90, 120, null, false));
        METHODS.put("AE", m("الهيئة العامة للشؤون الإسلامية والأوقاف", "UAE Awqaf", 18.2, 18.2, new int[]{0, -3, 3, 3, 3, 0}));
        METHODS.put("QA", new Method("وزارة الأوقاف القطرية", "Qatar Awqaf", 18, 0, 90, 0, null, false));
        METHODS.put("KW", m("وزارة الأوقاف الكويتية", "Kuwait Awqaf", 18, 17.5));
        METHODS.put("BH", m("التقويم البحريني", "Bahrain calendar", 18, 18));
        METHODS.put("OM", m("وزارة الأوقاف العمانية", "Oman Awqaf", 18, 18, new int[]{0, 0, 5, 5, 5, 0}));
        METHODS.put("JO", m("وزارة الأوقاف الأردنية", "Jordan Awqaf", 18, 18, new int[]{0, 0, 0, 0, 5, 0}));
        METHODS.put("TN", m("وزارة الشؤون الدينية التونسية", "Tunisia", 18, 18));
        METHODS.put("DZ", m("وزارة الشؤون الدينية الجزائرية", "Algeria", 18, 17, new int[]{0, 0, 0, 0, 3, 0}));
        METHODS.put("MA", m("وزارة الأوقاف المغربية", "Morocco Habous", 19, 17, new int[]{0, -3, 5, 0, 5, 0}));
        METHODS.put("TR", m("رئاسة الشؤون الدينية التركية", "Diyanet", 18, 17, new int[]{0, -7, 5, 4, 7, 0}));
        METHODS.put("NA", m("الجمعية الإسلامية لأمريكا الشمالية", "ISNA", 15, 15));
        METHODS.put("FR", m("اتحاد مسلمي فرنسا", "Musulmans de France", 12, 12));
        METHODS.put("EU", m("ديانت أوروبا", "Diyanet Europe", 18, 16));
        METHODS.put("SA_ASIA", new Method("جامعة العلوم الإسلامية بكراتشي", "Karachi", 18, 18, 0, 0, null, true));
        METHODS.put("SEA", m("هيئة الشؤون الإسلامية", "JAKIM / MUIS", 20, 18));
        String[][] cm = {{"EG", "EG"}, {"SD", "EG"}, {"SA", "UQ"}, {"YE", "UQ"}, {"AE", "AE"}, {"QA", "QA"}, {"KW", "KW"}, {"BH", "BH"},
                {"OM", "OM"}, {"JO", "JO"}, {"TN", "TN"}, {"DZ", "DZ"}, {"MA", "MA"}, {"TR", "TR"}, {"US", "NA"}, {"CA", "NA"}, {"FR", "FR"},
                {"DE", "EU"}, {"AT", "EU"}, {"CH", "EU"}, {"SE", "EU"}, {"NO", "EU"}, {"DK", "EU"}, {"FI", "EU"},
                {"PK", "SA_ASIA"}, {"AF", "SA_ASIA"}, {"IN", "SA_ASIA"}, {"BD", "SA_ASIA"}, {"MY", "SEA"}, {"SG", "SEA"}, {"ID", "SEA"}, {"BN", "SEA"}};
        for (String[] x : cm) COUNTRY_METHOD.put(x[0], x[1]);
    }

    /** رمز الدولة؛ مدينة محفوظة من نسخة قديمة فيها اسم الدولة («Libya») من رد ipapi المجاني */
    static String code(String country) {
        String c = country == null ? "" : country.trim();
        if (c.length() == 2) return c.toUpperCase(Locale.US);
        switch (c.toLowerCase(Locale.US)) {
            case "libya": return "LY";
            case "egypt": return "EG";
            case "saudi arabia": return "SA";
            default: return c;
        }
    }

    static Method methodOf(String country) {
        Method m = METHODS.get(COUNTRY_METHOD.get(code(country)));
        return m == null ? METHODS.get("MWL") : m;
    }

    /** منطقة المدينة لو معروفة وصحيحة، وإلا الجهاز (getTimeZone يرجّع GMT لاسم غلط بدل ما يفشل) */
    static TimeZone zone(String id) {
        if (id == null || id.isEmpty()) return TimeZone.getDefault();
        TimeZone z = TimeZone.getTimeZone(id);
        return "GMT".equals(z.getID()) && !"GMT".equals(id) ? TimeZone.getDefault() : z;
    }

    /** تاريخ المدينة {سنة، شهر، يوم} في لحظة ms */
    static int[] cityDay(String zoneId, long ms) {
        Calendar c = Calendar.getInstance(zone(zoneId), Locale.US);
        c.setTimeInMillis(ms);
        return new int[]{c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH)};
    }

    private static long utc(int y, int m, int d) {
        Calendar u = Calendar.getInstance(TimeZone.getTimeZone("UTC"), Locale.US);
        u.clear();
        u.set(y, m - 1, d);
        return u.getTimeInMillis();
    }

    static int[] addDay(int[] ymd, int n) {
        Calendar u = Calendar.getInstance(TimeZone.getTimeZone("UTC"), Locale.US);
        u.setTimeInMillis(utc(ymd[0], ymd[1], ymd[2]));
        u.add(Calendar.DAY_OF_MONTH, n);
        return new int[]{u.get(Calendar.YEAR), u.get(Calendar.MONTH) + 1, u.get(Calendar.DAY_OF_MONTH)};
    }

    static String ymdKey(int[] ymd) { return String.format(Locale.US, "%d%02d%02d", ymd[0], ymd[1], ymd[2]); }

    // ------------------------------------------------------------------ ليبيا: جداول الأوقاف
    static final class LyData {
        final List<String[]> names = new ArrayList<>(); // {slug, عربي، إنجليزي}
        double[] lat, lon;
        int[][] first;
        String[] days;
        private final short[][][] decoded;

        LyData(int n) { lat = new double[n]; lon = new double[n]; first = new int[n][]; days = new String[n]; decoded = new short[n][][]; }

        int size() { return days.length; }

        synchronized short[][] table(int i) {
            short[][] t = decoded[i];
            if (t == null) {
                t = new short[6][366];
                String s = days[i];
                for (int p = 0; p < 6; p++) {
                    t[p][0] = (short) first[i][p];
                    for (int k = 1; k < 366; k++) t[p][k] = (short) (t[p][k - 1] + s.charAt(p * 365 + k - 1) - 'f');
                }
                decoded[i] = t;
            }
            return t;
        }
    }

    /** assets/prayer-ly.txt: سطر لكل مدينة، الحقول بينها Tab (scripts/prayer-ly-pack.py) */
    static LyData parse(Reader in) throws IOException {
        BufferedReader r = new BufferedReader(in);
        List<String[]> rows = new ArrayList<>();
        for (String line; (line = r.readLine()) != null; ) if (!line.isEmpty()) rows.add(line.split("\t"));
        LyData d = new LyData(rows.size());
        for (int i = 0; i < rows.size(); i++) {
            String[] x = rows.get(i);
            if (x.length != 7 || x[6].length() != 6 * 365) throw new IOException("bad row " + i);
            d.names.add(new String[]{x[0], x[1], x[2]});
            d.lat[i] = Double.parseDouble(x[3]);
            d.lon[i] = Double.parseDouble(x[4]);
            String[] f = x[5].split(",");
            if (f.length != 6) throw new IOException("bad first " + i);
            d.first[i] = new int[6];
            for (int p = 0; p < 6; p++) d.first[i][p] = Integer.parseInt(f[p]);
            d.days[i] = x[6];
        }
        if (rows.isEmpty()) throw new IOException("empty");
        return d;
    }

    static int nearest(LyData d, double lat, double lon) {
        int best = 0;
        double bd = Double.POSITIVE_INFINITY, k = Math.cos(lat * Math.PI / 180);
        for (int i = 0; i < d.size(); i++) {
            double dy = d.lat[i] - lat, dx = (d.lon[i] - lon) * k, v = dx * dx + dy * dy;
            if (v < bd) { bd = v; best = i; }
        }
        return best;
    }

    private static final int[] LEAP_START = {0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335};

    static long[] lyTimes(LyData d, int i, int[] ymd) {
        short[][] t = d.table(i);
        int k = LEAP_START[ymd[1] - 1] + ymd[2] - 1; // ترتيب سنة كبيسة: السنة العادية تتخطى 29 فبراير
        long base = utc(ymd[0], ymd[1], ymd[2]);
        long[] out = new long[6];
        for (int p = 0; p < 6; p++) out[p] = base + (t[p][k] - 120) * 60_000L; // بتوقيت ليبيا (UTC+2 طول السنة)
        return out;
    }

    // ------------------------------------------------------------------ الحساب الفلكي (معادلات PrayTimes.org)
    private static double rad(double d) { return d * Math.PI / 180; }
    private static double deg(double r) { return r * 180 / Math.PI; }
    private static double fix(double a, double b) { a = a - b * Math.floor(a / b); return a < 0 ? a + b : a; }

    /** {الميل، معادلة الزمن} */
    private static double[] sun(double jd) {
        double d = jd - 2451545.0;
        double g = fix(357.529 + 0.98560028 * d, 360), q = fix(280.459 + 0.98564736 * d, 360);
        double l = fix(q + 1.915 * Math.sin(rad(g)) + 0.020 * Math.sin(rad(2 * g)), 360);
        double e = 23.439 - 0.00000036 * d;
        double ra = fix(deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(l)), Math.cos(rad(l)))) / 15, 24);
        return new double[]{deg(Math.asin(Math.sin(rad(e)) * Math.sin(rad(l)))), q / 15 - ra};
    }

    private static double noon(double jd, double t) { return fix(12 - sun(jd + t)[1], 24); }

    private static double angle(double jd, double lat, double a, double t, boolean before) {
        double decl = sun(jd + t)[0];
        double v = (-Math.sin(rad(a)) - Math.sin(rad(decl)) * Math.sin(rad(lat))) / (Math.cos(rad(decl)) * Math.cos(rad(lat)));
        if (v < -1 || v > 1) return Double.NaN;
        double h = deg(Math.acos(v)) / 15;
        return noon(jd, t) + (before ? -h : h);
    }

    private static double asr(double jd, double lat, double t, boolean hanafi) {
        double decl = sun(jd + t)[0];
        return angle(jd, lat, -deg(Math.atan(1 / ((hanafi ? 2 : 1) + Math.tan(rad(Math.abs(lat - decl)))))), t, false);
    }

    /** الشهر الهجري (أم القرى) ليوم ymd، 0 لو ما نقدروش نعرفوه */
    static int hijriMonth(int[] ymd) {
        try {
            android.icu.util.IslamicCalendar c = new android.icu.util.IslamicCalendar(android.icu.util.TimeZone.getTimeZone("UTC"));
            c.setCalculationType(android.icu.util.IslamicCalendar.CalculationType.ISLAMIC_UMALQURA);
            c.setTimeInMillis(utc(ymd[0], ymd[1], ymd[2]) + 12 * 3600_000L);
            return c.get(android.icu.util.Calendar.MONTH) + 1;
        } catch (Throwable t) { return 0; }
    }

    static long[] calc(double lat, double lon, int[] ymd, Method p) {
        int y = ymd[1] <= 2 ? ymd[0] - 1 : ymd[0], m = ymd[1] <= 2 ? ymd[1] + 12 : ymd[1];
        int a = (int) Math.floor(y / 100.0);
        double jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + ymd[2] + 2 - a + Math.floor(a / 4.0) - 1524.5 - lon / 360;
        double[] t = {5 / 24.0, 6 / 24.0, 12 / 24.0, 13 / 24.0, 18 / 24.0, 18 / 24.0};
        for (int k = 0; k < 2; k++) {
            t = new double[]{
                    angle(jd, lat, p.f, t[0], true) / 24, angle(jd, lat, 0.833, t[1], true) / 24, noon(jd, t[2]) / 24,
                    asr(jd, lat, t[3], p.h) / 24, angle(jd, lat, 0.833, t[4], false) / 24,
                    (p.im > 0 ? Double.NaN : angle(jd, lat, p.i, t[5], false)) / 24};
        }
        double[] h = new double[6];
        for (int k = 0; k < 6; k++) h[k] = t[k] * 24;
        // خط عرض عالي: الفجر/العشاء ما يبعدوش عن الشروق/الغروب أكثر من (الزاوية÷60) من الليل (قاعدة الزاوية)
        if (!Double.isNaN(h[1]) && !Double.isNaN(h[4])) {
            double night = 24 - (h[4] - h[1]);
            double fp = p.f / 60 * night;
            if (Double.isNaN(h[0]) || h[1] - h[0] > fp) h[0] = h[1] - fp;
            if (p.im <= 0) {
                double ip = p.i / 60 * night;
                if (Double.isNaN(h[5]) || h[5] - h[4] > ip) h[5] = h[4] + ip;
            }
        }
        long utc0 = utc(ymd[0], ymd[1], ymd[2]);
        double[] out = new double[6];
        for (int k = 0; k < 6; k++) out[k] = Double.isNaN(h[k]) ? Double.NaN : utc0 + (h[k] - lon / 15) * 3600_000.0 + p.o[k] * 60_000.0;
        if (p.im > 0 && !Double.isNaN(out[4])) out[5] = out[4] + (p.ram > 0 && hijriMonth(ymd) == 9 ? p.ram : p.im) * 60_000.0;
        long[] r = new long[6];
        for (int k = 0; k < 6; k++) r[k] = Double.isNaN(out[k]) ? NONE : Math.round(out[k] / 60_000.0) * 60_000L;
        // يوم قطبي (الشمس ما تشرقش أو ما تغيبش) أو ترتيب مقلوب (عصر بعد المغرب): ما نعرضوش مواقيت غلط، اليوم كله «--»
        boolean bad = r[1] == NONE || r[4] == NONE;
        for (int k = 1; k < 6 && !bad; k++) if (r[k] != NONE && r[k - 1] != NONE && r[k] <= r[k - 1]) bad = true;
        if (bad) java.util.Arrays.fill(r, NONE);
        return r;
    }

    /** المواقيت الستة (وقت فعلي بالملّي ثانية، NONE = ما فيش) ليوم المدينة ymd. ly = جداول ليبيا لو تحمّلت */
    static long[] times(LyData ly, double lat, double lon, String country, String zone, int[] ymd) {
        if (ly != null && "LY".equals(code(country))) return lyTimes(ly, nearest(ly, lat, lon), ymd);
        Method m = methodOf(country);
        long[] t = calc(lat, lon, ymd, m);
        // قرب خط التاريخ الدولي (ساموا، تونغا): يوم الشمس غير يوم الساعة، فنحسبو اليوم اللي يقع فعلاً في تاريخ المدينة
        if (zone != null && !zone.isEmpty() && t[2] != NONE) {
            int[] d = cityDay(zone, t[2]);
            int diff = (int) Math.round((utc(d[0], d[1], d[2]) - utc(ymd[0], ymd[1], ymd[2])) / 86_400_000.0);
            if (diff != 0) t = calc(lat, lon, addDay(ymd, -diff), m);
        }
        return t;
    }

    /** أول أذان بعد now (من أمس لبعد بكرة: عشاء بعد نص الليل ما يضيعش) → {رقم الصلاة، الوقت}، أو null */
    static long[] next(LyData ly, double lat, double lon, String country, String zone, long now) {
        int[] today = cityDay(zone, now);
        long[] best = null;
        for (int off = -1; off <= 2; off++) {
            long[] t = times(ly, lat, lon, country, zone, addDay(today, off));
            for (int i : ADHAN) if (t[i] != NONE && t[i] > now && (best == null || t[i] < best[1])) best = new long[]{i, t[i]};
        }
        return best;
    }
}
