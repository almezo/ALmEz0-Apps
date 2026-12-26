package com.almezo.servers.nat;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.function.Consumer;

/**
 * لماذا لم يعمل هذا المحتوى؟ السبب الحقيقي بدل التخمين.
 *
 * السيرفر يرفض بالرمز نفسه (403 غالباً) لأسباب لا علاقة بينها: الاشتراك مفتوح على جهاز آخر، أو انتهى، أو
 * أوقفه السيرفر، أو أن السيرفر حظر شبكة الإنترنت كلها. كانت كلها تظهر للعميل «السيرفر ما زال مشغولاً
 * بالحلقة السابقة». الفحص سؤال واحد عن الحساب، ثم (فقط لحساب سليم) أول بايتات من محتوى آخر:
 * - المحتوى الآخر يفتح: المشكلة في هذا الملف وحده.
 * - يُرفض هو أيضاً: السيرفر يرفض هذه الشبكة، والحل شبكة أخرى لا انتظار.
 *
 * نفس القواعد والأسماء في mzDiagnose بمشغل الكمبيوتر (splayer.js).
 */
public final class PlayDoctor {

    public static final String OFFLINE = "offline", UNREACH = "unreach", BLOCKED = "blocked", VPN = "vpn", INUSE = "inuse",
            EXPIRED = "expired", DISABLED = "disabled", WRONG = "wrong", SERVER = "server", ITEM = "item", MISSING = "missing",
            FILE = "file", BUSY = "busy", OK = "ok", MOVED = "moved", EXIT = "exit";

    /** هوية المشغل نفسها عند طلب البث: بعض السيرفرات تقبل هوية وترفض أخرى. */
    public static final String STREAM_AGENT =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 ALmEz0/1.0";

    public static final class Result {
        public final String why;
        /** رمز السيرفر، أو 0. */
        public final int code;
        /** شركة الإنترنت (للحظر وتعذر الوصول)، أو فارغ. */
        public String isp = "";
        /** عدد الأجهزة المسموح بها في الاشتراك (inuse)، أو 0. */
        public int devices;
        /** السيرفر نفسه أكد أن الاشتراك فعّال (الرفض للبث وحده). */
        public boolean accountOk;
        /** عنوان السيرفر الجديد (moved). */
        public String host = "";
        /** محتوى آخر من السيرفر نفسه يفتح على هذه الشبكة. */
        public boolean othersOpen;
        /** كان هذا الجهاز نفسه يشاهد قبل قليل: السيرفر قد يحسب ذلك الاتصال بعد (inuse). */
        public boolean recent;
        /** دولة VPN الميزو إن كان يعمل وقتها: الرفض أو الصمت من طريقه، لا من شبكة العميل. */
        public String exit = "";
        /** بيانات الاشتراك كما أرسلها السيرفر، إن تعرّف على الحساب. */
        JSONObject info;

        public Result(String why, int code) { this.why = why; this.code = code; }

        /** المشكلة من الشبكة لا من الاشتراك ولا من الملف: شبكة أخرى تحلها. */
        public boolean network() { return BLOCKED.equals(why) || UNREACH.equals(why) || VPN.equals(why); }
    }

    private static final Handler UI = new Handler(Looper.getMainLooper());

    private final Context app;
    private final String url;
    /** live أو movie أو series. */
    private final String kind;
    /** لم يكن أي بث مفتوحاً على هذا الجهاز قبل هذا المحتوى: الرفض ليس بسبب اتصال سابق لنا. */
    private final boolean cold;
    private volatile Result account;
    private volatile long accountAt;
    private volatile boolean asked, cancelled;

    public PlayDoctor(Context ctx, String url, String kind) {
        this.app = ctx.getApplicationContext();
        this.url = url == null ? "" : url;
        this.kind = kind == null ? "" : kind;
        this.cold = PanelGuard.idleMs(this.url) > 40_000L;
    }

    public void cancel() { cancelled = true; }

    /**
     * رفض أثناء محاولات الفتح (من سياسة إعادة المحاولة): نسأل عن الحساب في الخلفية، بلا أي طلب بث، فلا يُحسب
     * علينا اتصال ثانٍ. الرفض الأول بعد مشاهدة قريبة عادي ويزول وحده، فننتظر الثاني.
     */
    public void onRefused(int count, int code) {
        if (PanelGuard.refusal(code) && (count >= 2 || cold)) ask();
    }

    /** ثوانٍ من الفتح بلا أي رد: هل يصل الجهاز إلى السيرفر أصلاً؟ (الحجب عند شركة الإنترنت يكون صمتاً لا رفضاً) */
    public void onSilence() { ask(); }

    private void ask() {
        if (asked) return;
        asked = true;
        Work.ASK.execute(() -> {
            Result r = askAccount(app, url);
            if (cancelled) return;
            accountAt = android.os.SystemClock.elapsedRealtime();
            account = r;
        });
    }

    private boolean toldInUse;

    /** السيرفر نفسه يقول إن جهازاً آخر يستعمل الاشتراك الآن: يُقال للمشاهد مرة واحدة بدل «لم يقبل السيرفر التشغيل». */
    public boolean sayInUse() {
        Result a = account;
        // بعد مشاهدة قريبة على هذا الجهاز قد يكون الاتصال المحسوب اتصالنا نحن
        if (toldInUse || !cold || a == null || !INUSE.equals(a.why)) return false;
        toldInUse = true;
        return true;
    }

    /** السيرفر لا يرد على هذا الجهاز بأي طلب، أو لا إنترنت: لا فائدة من انتظار بقية المهلات. */
    public boolean cutOff() {
        Result a = account;
        return a != null && (UNREACH.equals(a.why) || OFFLINE.equals(a.why));
    }

    /**
     * الانتظار لن يفيد: الاشتراك انتهى أو أُوقف، أو هو سليم ولا جهاز يستعمله ومع ذلك يُرفض. نتوقف عن
     * التكرار بدل 21 ثانية من الطلبات المرفوضة على شبكة محظورة.
     *
     * @param count عدد مرات الرفض المتتالية
     */
    public boolean hopeless(int count) {
        if (count >= 2 && PanelGuard.isStreamBlocked(url)) return true;
        Result a = account;
        if (a == null) return false;
        if (OK.equals(a.why)) return cold && count >= 3;
        return EXPIRED.equals(a.why) || DISABLED.equals(a.why) || WRONG.equals(a.why) || BLOCKED.equals(a.why);
    }

    /**
     * بعد الفشل النهائي، والمشغل متوقف (لا اتصال بث مفتوح).
     *
     * @param code    آخر رمز من السيرفر، أو 0 إن لم يصل رد
     * @param badFile وصل رد لكنه ليس فيديو يُقرأ
     */
    public void diagnose(int code, boolean badFile, Consumer<Result> done) {
        Work.ASK.execute(() -> {
            Result r;
            try {
                r = find(code, badFile);
            } catch (Throwable t) {
                r = fallback(code, badFile);
            }
            final Result out = r;
            UI.post(() -> { if (!cancelled) done.accept(out); });
        });
    }

    private static Result fallback(int code, boolean badFile) {
        return new Result(code == 0 ? (badFile ? FILE : UNREACH) : code >= 500 && code < 600 ? SERVER
                : code == 404 || code == 410 ? MISSING : PanelGuard.refusal(code) ? BUSY : SERVER, code);
    }

    private Result find(int code, boolean badFile) {
        Result r = look(code, badFile);
        if (r.network() || SERVER.equals(r.why)) {
            // ربما غيّر المدير عنوان السيرفر والمحتوى مفتوح بالعنوان القديم: نكمل بالجديد بلا رسالة
            Servers.refreshNow(app);
            String to = movedTo();
            if (to != null) {
                Result m = new Result(MOVED, code);
                m.host = to;
                return m;
            }
        }
        return r;
    }

    private String movedTo() {
        Models.Account acc = new Store(app).active();
        if (acc == null || acc.username == null || acc.username.isEmpty() || !url.startsWith("http")) return null;
        String mine = "/" + Xtream.enc(acc.username) + "/", now = Xtream.trimHost(acc.host);
        return now.isEmpty() || !url.contains(mine) || url.startsWith(now + "/") ? null : now;
    }

    private Result look(int code, boolean badFile) {
        if (!Work.online(app)) return new Result(OFFLINE, 0);
        boolean refused = PanelGuard.refusal(code);
        if (refused && PanelGuard.isStreamBlocked(url)) {
            Result r = new Result(otherVpn() ? VPN : BLOCKED, code);
            r.isp = PanelGuard.blockedIsp(url);
            r.accountOk = true;
            return withIsp(r);
        }

        // إجابة أثناء المحاولات قد تكون تغيّرت: جهاز آخر أغلق، أو أفرج السيرفر عن اتصالنا السابق
        Result a = account;
        boolean fresh = a != null && android.os.SystemClock.elapsedRealtime() - accountAt < 20_000L;
        if (!fresh || INUSE.equals(a.why)) a = askAccount(app, url);
        if (INUSE.equals(a.why)) a.recent = !cold;
        if (EXIT.equals(a.why)) return withIsp(a);
        // انتهى أو أُوقف أو لا رد أو عطل عام: هذا هو السبب مهما كان رمز الملف
        if (!OK.equals(a.why) && !(INUSE.equals(a.why) && !refused)) return withIsp(a);
        if (code >= 500 && code < 600) return new Result(SERVER, code);

        if (badFile) {
            // رد وصل وليس فيديو: صفحة منع من شركة الإنترنت أو من السيرفر، أو ملف تالف فعلاً
            Xtream.Reply own = Xtream.probe(url, STREAM_AGENT, 1024, true);
            if (own.html()) return blocked(own.code);
            if (!PanelGuard.refusal(own.code)) return new Result(FILE, own.code);
            code = own.code;
            refused = true;
        }

        // محتوى آخر من السيرفر نفسه: يفتح = المشكلة في هذا وحده، ويُرفض = السيرفر يرفض هذه الشبكة. نتوقف عند أول
        // رد حاسم؛ «غير موجود» لا يحسم وحده (قناة متوقفة أو فيلم محذوف)، لكن بعض اللوحات تُخفي الرفض خلفه
        boolean missing = code == 404 || code == 410;
        // محاولتنا الثانية للمحتوى نفسه رُفضت، وغيره فُتح قبل لحظات: الجواب معروف، فلا طلب جديد
        if (refused && bare(url).equals(othersOpenFor) && android.os.SystemClock.elapsedRealtime() - othersOpenAt < 60_000L) return itemOnly(ITEM, code);
        int gone = 0;
        long t0 = android.os.SystemClock.elapsedRealtime();
        java.util.HashSet<String> seen = new java.util.HashSet<>();
        // القناة تُقارن بفيلم أولاً: اشتراك يمنع صيغة واحدة للقنوات يرفض القناة المجاورة أيضاً، والشبكة سليمة
        for (int from : "movie".equals(kind) ? new int[]{FILM, CHANNEL, FILM}
                : "live".equals(kind) ? new int[]{FILM, NEXT, CHANNEL} : new int[]{NEXT, FILM, CHANNEL}) {
            if (cancelled || gone >= 2 || android.os.SystemClock.elapsedRealtime() - t0 > 15_000L) break;
            String other = other(from, seen);
            if (other == null) continue;
            Xtream.Reply r = Xtream.probe(other, STREAM_AGENT, 1024, true);
            if (r.opens()) {
                PanelGuard.streamOk(url);
                PanelGuard.streaming(url); // السيرفر يحسب اتصال الفحص نفسه ثواني، فالرفض بعده مباشرة متوقع
                othersOpenFor = bare(url);
                othersOpenAt = android.os.SystemClock.elapsedRealtime();
                return itemOnly(refused ? ITEM : missing ? MISSING : SERVER, code);
            }
            if (r.code >= 500 && r.code < 600) return new Result(SERVER, r.code);
            if (r.html() || PanelGuard.refusal(r.code)) return blocked(refused ? code : r.code);
            if (r.code != 0) gone++;
            else if (code == 0) break;
        }
        if (code == 0) return gone > 0 ? new Result(SERVER, 0) : withIsp(new Result(UNREACH, 0));
        return missing && gone >= 2 ? blocked(code) : fallback(code, false);
    }

    /** آخر محتوى رُفض وفتح السيرفر غيره، ومتى. */
    private static volatile String othersOpenFor = "";
    private static volatile long othersOpenAt;

    private static Result itemOnly(String why, int code) {
        Result r = new Result(why, code);
        r.othersOpen = true;
        return r;
    }

    private Result blocked(int code) {
        Result r = withIsp(new Result(otherVpn() ? VPN : BLOCKED, code));
        r.accountOk = true;
        PanelGuard.streamBlocked(url, r.isp);
        return r;
    }

    // ------------------------------------------------------------------ الحساب

    /** حالة الاشتراك من السيرفر نفسه بطلب واحد صغير. OK = فعّال، ولا جهاز آخر يستعمله. */
    private static Result askAccount(Context app, String url) {
        Store store = new Store(app);
        Models.Account acc = store.active();
        if (acc == null || acc.host == null || acc.host.isEmpty()) return new Result(OK, 0);
        return askAccount(app, store, acc.id, acc.host, acc.username, acc.password, acc.userInfoJson);
    }

    /**
     * سبب تعذر تسجيل الدخول أو التشغيل على مستوى الحساب.
     *
     * @param id    معرّف الحساب المحفوظ لتحديث بياناته، أو null أثناء تسجيل دخول جديد
     * @param saved آخر بيانات محفوظة للاشتراك، أو null
     */
    static Result askAccount(Context app, Store store, String id, String host, String user, String pass, String saved) {
        Vpn.start(app);
        Xtream.Reply r = Xtream.probe(Xtream.accountUrl(host, user, pass), Xtream.USER_AGENT, 65536, false);
        // مع VPN: السيرفر صامت، أو خادم VPN نفسه لا يرد
        if (r.code == 0) return new Result(!internet() ? OFFLINE : "exit".equals(Vpn.trouble()) ? EXIT : UNREACH, 0);
        JSONObject info = null;
        boolean json = false;
        if (r.code == 200) {
            String body = new String(r.head, StandardCharsets.UTF_8).trim();
            try {
                JSONObject root = new JSONObject(body);
                json = true;
                info = root.optJSONObject("user_info");
            } catch (Exception e) {
                json = body.isEmpty() || "[]".equals(body) || "null".equals(body) || "false".equals(body);
            }
        }
        long now = System.currentTimeMillis();
        if (info == null) {
            if (r.code >= 500 && r.code < 600) return new Result(SERVER, r.code);
            if (over(saved, now)) return new Result(EXPIRED, r.code);
            if (json) return new Result(WRONG, r.code);
            // رفض صريح، أو صفحة منع بدل الرد: الباب مغلق أمام هذه الشبكة كلها
            if (PanelGuard.refusal(r.code) || r.html()) {
                PanelGuard.apiRefused(host);
                return new Result(BLOCKED, r.code);
            }
            return new Result(SERVER, r.code == 200 ? 0 : r.code);
        }
        PanelGuard.apiOk(host);
        boolean known = info.has("auth") ? info.optInt("auth", 0) == 1 : !info.optString("username", "").isEmpty();
        if (!known) return new Result(over(saved, now) ? EXPIRED : WRONG, r.code);
        if (id != null) store.updateUserInfo(id, info.toString());
        String status = info.optString("status", "Active").trim();
        int max = number(info, "max_connections"), active = number(info, "active_cons");
        Result res = new Result("Expired".equalsIgnoreCase(status) || over(info.toString(), now) ? EXPIRED
                : "Banned".equalsIgnoreCase(status) || "Disabled".equalsIgnoreCase(status) ? DISABLED
                : max > 0 && active >= max ? INUSE : OK, r.code);
        if (INUSE.equals(res.why)) res.devices = max;
        res.info = info;
        return res;
    }

    /** لماذا تعذر تسجيل الدخول؟ مع اسم شركة الإنترنت إن كانت المشكلة من الشبكة. */
    static Result askLogin(Context ctx, Store store, String host, String user, String pass) {
        return new PlayDoctor(ctx, host, "").withIsp(askAccount(ctx.getApplicationContext(), store, null, host, user, pass, null));
    }

    /** هل يرد سيرفر الاشتراك من دولة VPN التي اتصلنا بها الآن؟ null = لا يوجد حساب محفوظ نسأل عنه. */
    static Result server(Context app) {
        Models.Account acc = new Store(app).active();
        return acc == null || acc.host == null || acc.host.isEmpty() ? null : askAccount(app, acc.host);
    }

    private static boolean over(String info, long now) {
        long exp = ExpiryReminder.expMs(info);
        return exp > 0 && exp < now;
    }

    private static int number(JSONObject o, String key) {
        try { return Integer.parseInt(o.optString(key, "0").trim()); } catch (Exception e) { return 0; }
    }

    // ------------------------------------------------------------------ القوائم والتفاصيل

    private static volatile Result listWhy;
    private static volatile long listWhyAt;
    private static volatile String listWhyFor = "";

    /**
     * لماذا لم تصل قائمة أو تفاصيل؟ سؤال صغير واحد عن الحساب، ونتيجته صالحة دقيقة لكل الشاشات. لا يُستدعى
     * done إن كان السيرفر يرد والاشتراك سليماً: المشكلة عندها في ذلك الطلب وحده، ورسالته العامة تكفي.
     */
    static void explain(Context ctx, Consumer<Result> done) {
        final Context app = ctx.getApplicationContext();
        Work.ASK.execute(() -> {
            try {
                Models.Account acc = new Store(app).active();
                if (acc == null || acc.host == null || acc.host.isEmpty()) return;
                String of = acc.id + "|" + acc.host + "|" + PanelGuard.network();
                Result r = listWhy;
                long now = android.os.SystemClock.elapsedRealtime();
                if (r == null || OFFLINE.equals(r.why) || !of.equals(listWhyFor) || now - listWhyAt > 60_000L) {
                    r = new PlayDoctor(app, acc.host, "").withIsp(askAccount(app, acc.host));
                    listWhy = r;
                    listWhyAt = android.os.SystemClock.elapsedRealtime();
                    listWhyFor = of;
                }
                final Result out = r;
                if (!OK.equals(r.why) && !INUSE.equals(r.why)) UI.post(() -> done.accept(out));
            } catch (Throwable ignored) { }
        });
    }

    // ------------------------------------------------------------------ محتوى آخر للمقارنة

    /** الحلقة أو القناة المجاورة، أو فيلم، أو قناة. */
    private static final int NEXT = 0, FILM = 1, CHANNEL = 2;

    /** رابط لمحتوى آخر من السيرفر نفسه لم نجرّبه، من المحفوظ في الجهاز فقط (لا طلب للسيرفر)، أو null. */
    private String other(int from, java.util.Set<String> seen) {
        try {
            if (from == NEXT) {
                List<PlayQueue.Entry> q = PlayQueue.entries();
                int at = PlayQueue.index();
                for (int i : new int[]{at + 1, at - 1}) {
                    String u = q == null || i < 0 || i >= q.size() ? null : otherFormat(q.get(i).url);
                    if (usable(u) && seen.add(u)) return u;
                }
                return null;
            }
            Models.Account acc = new Store(app).active();
            if (acc == null) return null;
            String type = from == FILM ? Models.VOD : Models.LIVE;
            Xtream api = new Xtream(app, acc).cacheOnly();
            if (!api.hasSaved(type)) return null;
            List<Models.Item> all = api.streams(type, false);
            // بعد محاولة لم تحسم: من وسط القائمة، فالمتجاورات قد تُحذف معاً
            for (int i = seen.isEmpty() ? 0 : all.size() / 2; i < all.size(); i++) {
                Models.Item it = all.get(i);
                String u = it.id == null || heading(it.safeName()) ? null : otherFormat(api.streamUrl(type, it.id, it.extension));
                if (usable(u) && seen.add(u)) return u;
            }
        } catch (Throwable ignored) { }
        return null;
    }

    /**
     * قناة للمقارنة بقناة رُفضت: تُسأل بالصيغة الثانية. رفض الصيغة نفسها لا يقول أهي الشبكة محظورة أم الصيغة
     * ممنوعة لهذا الاشتراك. واشتراك أعلن صيغة واحدة يُسأل بها.
     */
    private String otherFormat(String u) {
        if (u == null || !"live".equals(kind) || !u.contains("/live/") || !Xtream.liveOnly(new Store(app).active()).isEmpty()) return u;
        return bare(u) + (url.endsWith(".ts") ? ".m3u8" : ".ts");
    }

    private static final java.util.regex.Pattern HEADING = java.util.regex.Pattern.compile("^\\s*$|^\\s*[#=*~_\u25AC\u2550\u2022-]{2}|[#=*~_\u25AC\u2550\u2022-]{3}");

    /** عناوين الأقسام داخل القوائم («#### الرياضة ####») أسماء بلا بث. */
    public static boolean heading(String name) { return HEADING.matcher(name == null ? "" : name).find(); }

    private boolean usable(String u) { return u != null && u.startsWith("http") && !sameItem(u, url); }

    /** المحتوى نفسه مهما اختلف الامتداد (ts وm3u8). */
    private static boolean sameItem(String a, String b) { return bare(a).equals(bare(b)); }

    private static String bare(String u) {
        int slash = u.lastIndexOf('/'), dot = u.lastIndexOf('.');
        return dot > slash && slash > 0 ? u.substring(0, dot) : u;
    }

    // ------------------------------------------------------------------ الشبكة

    private Result withIsp(Result r) {
        if (Vpn.on()) {
            // شبكة العميل لم تُسأل: ما يهم هنا وفي أرقام المدير هو خادم VPN الذي رُفض
            if (r.network() || EXIT.equals(r.why)) {
                Vpn.Exit e = Vpn.current();
                r.exit = e == null ? "VPN" : Vpn.where(e);
                r.isp = "VPN " + (e == null ? "" : e.country); // رمز الدولة: اسمها يختلف باختلاف لغة الجهاز
            }
            return r;
        }
        if ((BLOCKED.equals(r.why) || UNREACH.equals(r.why)) && r.isp.isEmpty()) r.isp = isp();
        if (BLOCKED.equals(r.why) && otherVpn()) {
            Result v = new Result(VPN, r.code);
            v.isp = r.isp;
            return v;
        }
        return r;
    }

    /** VPN من تطبيق آخر يعمل في الجهاز: سيرفرات كثيرة ترفض عناوينه. (ومع VPN الميزو نحن الطريق، فلا يُسأل عنه) */
    private boolean otherVpn() {
        if (Vpn.on()) return false;
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkCapabilities nc = cm == null ? null : cm.getNetworkCapabilities(cm.getActiveNetwork());
            return nc != null && nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN);
        } catch (Throwable t) {
            return false;
        }
    }

    /** هل الإنترنت نفسه يعمل؟ (الجهاز متصل بالراوتر، والراوتر بلا إنترنت، حالة شائعة) */
    public static boolean internet() {
        for (String u : new String[]{debug("internetUrl", "http://connectivitycheck.gstatic.com/generate_204"), "https://almezo.store/version.json"}) {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(u).openConnection();
                c.setConnectTimeout(5000);
                c.setReadTimeout(5000);
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                int code = c.getResponseCode();
                if (u.endsWith("204") ? code == 204 : code == 200) return true;
            } catch (Throwable ignored) {
            } finally {
                if (c != null) c.disconnect();
            }
        }
        return false;
    }

    private static volatile String lastIsp = "", lastIspNet = "";

    /** اسم شركة الإنترنت (الخدمة نفسها التي تحدد مدينة الطقس، بلا أي بيانات عن العميل). فارغ إن تعذر. */
    static String isp() {
        String net = PanelGuard.network();
        if (!lastIsp.isEmpty() && net.equals(lastIspNet)) return lastIsp;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(debug("ispUrl", "https://api.ipapi.is/")).openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            if (c.getResponseCode() != 200) return "";
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            try (java.io.InputStream in = c.getInputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1 && bos.size() < 64000) bos.write(buf, 0, n);
            }
            JSONObject o = new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8));
            String name = named(o.opt("company"), "name");
            if (name.isEmpty()) name = named(o.opt("asn"), "org");
            name = name.replaceAll("^AS\\d+\\s+", "").replaceAll("[\\p{Cntrl}<>\"]", "").trim();
            if (name.length() > 40) name = name.substring(0, 40).trim();
            lastIsp = name;
            lastIspNet = net;
            return name;
        } catch (Throwable t) {
            return "";
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String named(Object v, String key) {
        String s = v instanceof JSONObject ? ((JSONObject) v).optString(key, "") : v instanceof String ? (String) v : "";
        return "null".equals(s) ? "" : s.trim();
    }

    /** نسخة التطوير وحدها توجَّه لسيرفر اختبار محلي (DebugServers في مجلد debug فقط). */
    private static String debug(String method, String real) {
        try {
            Object u = Class.forName("com.almezo.servers.nat.DebugServers").getMethod(method).invoke(null);
            if (u instanceof String && !((String) u).isEmpty()) return (String) u;
        } catch (Throwable ignored) { }
        return real;
    }
}
