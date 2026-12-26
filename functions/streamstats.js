/**
 * أرقام جودة البث الحقيقية (مركز العملاء ← «جودة البث»).
 *
 * - playerStats: المشغل (أندرويد وكمبيوتر) يبعت ملخص كل مشاهدة بعد ما تخلص: النوع (مباشر/فيلم/مسلسل)،
 *   الوضع (عادي/نت ضعيف)، قداش اتفرج، كم مرة قطّع وقداش وقف، وقت الفتح، فشل التشغيل، وكم ثانية كان
 *   البث يوصل أبطأ من القناة. بلا يوزرنيم ولا رقم ولا IP محفوظ: السيرفر يجمّعها في عدّادات يومية لكل
 *   سيرفر (وثيقة واحدة لكل يوم وسيرفر في player_stats)، والـ IP يُستعمل لحد الاستخدام فقط.
 *   لو صارت مشكلة (فشل، شاشة سودا، بلا صوت) ينحسب معاها السبب والصيغة وموديل الجهاز، بلا أي رابط.
 * - adminStreamStats: للمدير وحده، يقرأ عدّادات آخر أيام ويرجّع الملخص جاهز للعرض.
 *
 * player_stats مغلقة أمام الأجهزة (لا قراءة ولا كتابة في firestore.rules): الكتابة والقراءة من هنا فقط.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const KINDS = ["live", "movie", "series"];
const DEVICES = ["phone", "tv", "desktop", "web"];
const NETS = ["wifi", "eth", "cell", "other"];
const MAX_SESSIONS = 20;
const IP_DAILY_LIMIT = 400;
/** أقل من كذا ثانية مشاهدة = تقليب قنوات، ما ينحسبش (إلا لو فشل التشغيل) */
const MIN_PLAY_SEC = 20;
/**
 * أسباب المشاكل. device: الجهاز لا يدعم الصيغة، stuck: طال الفتح بلا صورة، file: ملف تالف، missing: غير موجود،
 * stopped: السيرفر أنهى البث. والباقي من فاحص السبب في المشغلين (PlayDoctor في أندرويد وmzDiagnose في الكمبيوتر).
 */
const WHYS = ["device", "file", "missing", "busy", "server", "net", "stuck", "stopped", "item",
    "offline", "unreach", "blocked", "vpn", "exit", "inuse", "expired", "disabled", "wrong"];
/** سببها عند العميل أو في اشتراكه: تظهر في «لماذا لم يعمل؟» ولا تُحسب فشلاً على السيرفر. */
const CUSTOMER_SIDE = ["offline", "vpn", "exit", "inuse", "expired", "disabled", "wrong"];
/**
 * بين شبكة العميل والسيرفر: يُحفظ معها اسم شركة الإنترنت (اسم الشركة وحده، بلا عنوان ولا عميل)، أو «VPN DE» لمن
 * يمر عبر خادم VPN الميزو (رمز دولته). exit: خادم VPN نفسه لا يعمل.
 */
const NETWORK = ["blocked", "unreach", "vpn", "exit"];

const codecName = (v) => String(v == null ? "" : v).toLowerCase().replace(/[^a-z0-9 .+-]/g, "").trim().slice(0, 20);
const label = (v, max) => String(v == null ? "" : v).replace(/[^A-Za-z0-9 ._()+-]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

const ispName = (v) => String(v == null ? "" : v).replace(/[^\p{L}\p{N} .,&_()+-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);

function libyaDay(ms) {
    return new Date(ms + 2 * 3600 * 1000).toISOString().slice(0, 10);
}

function num(v, max) {
    const n = Number(v);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.min(Math.round(n), max);
}

/** مفتاح ثابت لاسم القناة/الفيلم داخل الوثيقة (FNV-1a) */
function titleKey(t) {
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) {
        h ^= t.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return "c" + h.toString(36);
}

/** ملخص مشاهدة واحدة بعد التنظيف، أو null لو ما تنحسبش */
function cleanSession(s) {
    if (!s || typeof s !== "object") return null;
    const kind = KINDS.includes(s.kind) ? s.kind : null;
    if (!kind) return null;
    const play = num(s.play, 6 * 3600);
    // noPic: الصوت شغال والوقت يمشي بلا ولا صورة، فهو فشل مهما طال
    const failed = s.failed === true && (play < MIN_PLAY_SEC || s.noPic === true);
    // بلا صوت وطلع العميل بسرعة: نسجّلوا السبب بس، وما تنحسبش مشاهدة (soundOnly)
    const soundOnly = !failed && play < MIN_PLAY_SEC && play >= 2 && s.noSound === true;
    if (play < MIN_PLAY_SEC && !failed && !soundOnly) return null;
    const title = String(s.title == null ? "" : s.title).replace(/\s+/g, " ").trim().slice(0, 80);
    const stallMs = num(s.stallMs, play * 1000 + 10 * 60 * 1000);
    let why = "";
    if (failed) why = WHYS.includes(s.why) ? s.why : (s.busy === true ? "busy" : "unknown");
    else if (s.noSound === true) why = "nosound";
    return {
        kind,
        mode: s.mode === "weak" ? "weak" : "normal",
        title,
        play,
        failed,
        // السبب وحده يُسجَّل، ولا تُحسب مشاهدة
        reasonOnly: soundOnly || (failed && CUSTOMER_SIDE.includes(why)),
        why,
        code: why ? num(s.code, 999) : 0,
        isp: NETWORK.includes(why) ? ispName(s.isp) : "",
        vc: codecName(s.vc),
        ac: codecName(s.ac),
        busy: s.busy === true,
        // مستحيل أكثر من تقطيعة كل 3 ثواني: سقف يحمي الأرقام من جهاز خربان أو عابث
        stalls: num(s.stalls, Math.min(2000, Math.floor(play / 3) + 5)),
        stallSec: Math.round(stallMs / 1000),
        startMs: s.startMs > 0 ? num(s.startMs, 120000) : 0,
        lowArr: num(s.lowArr, play + 600),
        arrSec: num(s.arrSec, play + 600),
        reconn: num(s.reconn, 200),
        weakSec: num(s.weakSec, play + 600),
        ts: s.ts === true
    };
}

module.exports = function (deps) {
    const { AI_ADMIN_UID, logger, logClientIp, logEnforceQuota } = deps;

    const playerStats = onCall(async (request) => {
        const d = request.data || {};
        const list = Array.isArray(d.sessions) ? d.sessions.slice(0, MAX_SESSIONS) : [];
        const sessions = list.map(cleanSession).filter(Boolean);
        if (!sessions.length) return { ok: true, kept: 0 };

        const ip = logClientIp(request);
        if (ip && !(await logEnforceQuota("ps_" + ip.replace(/[.:]/g, "_"), IP_DAILY_LIMIT))) {
            return { ok: false, reason: "quota" };
        }

        const srvCode = String(d.serverCode || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || "unknown";
        const srvName = String(d.server || "").replace(/\s+/g, " ").trim().slice(0, 60);
        const device = DEVICES.includes(d.device) ? d.device : "web";
        const net = NETS.includes(d.net) ? d.net : "other";
        const ver = String(d.appVersion || "").replace(/[^0-9.]/g, "").slice(0, 12).replace(/\./g, "_") || "0";
        const model = label(d.model, 40);
        const os = label(d.os, 12);
        const day = libyaDay(Date.now());
        const inc = FieldValue.increment;

        // نجمّعوا الدفعة كاملة في الذاكرة، ثم كتابة وحدة بزيادات (بلا قراءة)
        const b = {}, ch = {}, nets = {}, vers = {}, fail = {};
        const add = (o, k, v) => { if (v) o[k] = (o[k] || 0) + v; };
        for (const s of sessions) {
            if (s.why) {
                // مشكلة الشبكة لا علاقة لها بالجهاز ولا بالصيغة: صف واحد لكل شركة إنترنت
                const row = NETWORK.includes(s.why) ? { why: s.why, isp: s.isp } : { why: s.why, vc: s.vc, ac: s.ac, model, os };
                if (s.code) row.code = String(s.code);
                const fk = titleKey(Object.values(row).join("|"));
                add(fail[fk] || (fail[fk] = row), "n", 1);
            }
            if (s.reasonOnly) continue;
            const bk = s.kind + "_" + s.mode + "_" + device;
            const t = b[bk] || (b[bk] = {});
            add(t, "n", 1);
            add(t, "play", s.play);
            add(t, "stalls", s.stalls);
            add(t, "stallSec", s.stallSec);
            add(t, "failed", s.failed ? 1 : 0);
            add(t, "busy", s.busy ? 1 : 0);
            if (s.startMs) { add(t, "startN", 1); add(t, "startSum", s.startMs); }
            add(t, "lowArr", s.lowArr);
            add(t, "arrSec", s.arrSec);
            add(t, "reconn", s.reconn);
            add(t, "weakSec", s.weakSec);
            add(t, "ts", s.ts ? 1 : 0);

            if (s.title) {
                const ck = titleKey(s.kind + ":" + s.title.toLowerCase());
                const c = ch[ck] || (ch[ck] = { name: s.title, kind: s.kind });
                add(c, "n", 1);
                add(c, "play", s.play);
                add(c, "stalls", s.stalls);
                add(c, "stallSec", s.stallSec);
                add(c, "failed", s.failed ? 1 : 0);
                add(c, "lowArr", s.lowArr);
                add(c, "arrSec", s.arrSec);
            }
            const nt = nets[net] || (nets[net] = {});
            add(nt, "n", 1);
            add(nt, "play", s.play);
            add(nt, "stalls", s.stalls);
            add(vers, ver, 1);
        }

        const toInc = (o) => {
            const r = {};
            for (const k of Object.keys(o)) r[k] = typeof o[k] === "number" ? inc(o[k]) : o[k];
            return r;
        };
        const doc = {
            day, serverCode: srvCode, updatedAt: FieldValue.serverTimestamp(),
            b: {}, ch: {}, net: {}, ver: {}, fail: {}
        };
        if (srvName) doc.server = srvName;
        for (const k of Object.keys(b)) doc.b[k] = toInc(b[k]);
        for (const k of Object.keys(ch)) doc.ch[k] = toInc(ch[k]);
        for (const k of Object.keys(fail)) doc.fail[k] = toInc(fail[k]);
        for (const k of Object.keys(nets)) doc.net[k] = toInc(nets[k]);
        for (const k of Object.keys(vers)) doc.ver[k] = inc(vers[k]);

        // خريطة فارغة مع merge ما «تندمجش»: Firestore يحط {} مكان اللي محفوظ، فكانت مشاهدة ناجحة (بلا
        // أسباب) تمسح أسباب اليوم كله، ومشاهدة بلا اسم تمسح أسماء القنوات
        for (const k of ["b", "ch", "net", "ver", "fail"]) if (!Object.keys(doc[k]).length) delete doc[k];

        const ref = getFirestore().collection("player_stats").doc(day + "__" + srvCode + "__" + device);
        try {
            await ref.set(doc, { merge: true });
        } catch (e) {
            // الوثيقة اليومية وصلت حدها (1 ميجا) من كثرة أسماء القنوات: العدّادات العامة أهم من القائمة
            logger.warn("playerStats write failed, retrying without channels", { err: String(e && e.message || e) });
            delete doc.ch;
            delete doc.fail;
            await ref.set(doc, { merge: true });
        }
        return { ok: true, kept: sessions.length };
    });

    const adminStreamStats = onCall({ timeoutSeconds: 60 }, async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "غير مصرح.");
        const db = getFirestore();
        const uid = request.auth.uid;
        const isAdmin = uid === AI_ADMIN_UID || (await db.collection("admins").doc(uid).get()).exists;
        if (!isAdmin) throw new HttpsError("permission-denied", "هذه الصفحة للمدير فقط.");

        const days = Math.max(1, Math.min(30, Number((request.data || {}).days) || 7));
        const from = libyaDay(Date.now() - (days - 1) * 86400000);
        const snap = await db.collection("player_stats").where("day", ">=", from).get();

        const FIELDS = ["n", "play", "stalls", "stallSec", "failed", "busy", "startN", "startSum", "lowArr", "arrSec", "reconn", "weakSec", "ts"];
        const zero = () => { const z = {}; for (const k of FIELDS) z[k] = 0; return z; };
        // الأرقام بس (code/name/kind... نصوص ما تنجمعش)
        const sum = (into, o) => { for (const k of FIELDS) into[k] += Number(o && o[k]) || 0; };
        const total = zero();
        const servers = {}, buckets = {}, channels = {}, nets = {}, vers = {}, perDay = {}, problems = {}, whys = {}, isps = {};
        snap.forEach((docSnap) => {
            const v = docSnap.data() || {};
            const sk = v.serverCode || "unknown";
            const srv = servers[sk] || (servers[sk] = Object.assign({ code: sk, name: v.server || "", normal: zero(), weak: zero() }, zero()));
            if (v.server) srv.name = v.server;
            const dayRow = perDay[v.day] || (perDay[v.day] = zero());
            for (const [bk, t] of Object.entries(v.b || {})) {
                const [kind, mode, device] = bk.split("_");
                sum(total, t);
                sum(srv, t);
                sum(mode === "weak" ? srv.weak : srv.normal, t);
                sum(dayRow, t);
                const key = kind + "_" + mode + "_" + device;
                sum(buckets[key] || (buckets[key] = Object.assign({ kind, mode, device }, zero())), t);
            }
            for (const [ck, c] of Object.entries(v.ch || {})) {
                const row = channels[ck] || (channels[ck] = { name: c.name || "", kind: c.kind || "", servers: {}, n: 0, play: 0, stalls: 0, stallSec: 0, failed: 0, lowArr: 0, arrSec: 0 });
                if (c.name) row.name = c.name;
                row.servers[sk] = 1;
                for (const k of ["n", "play", "stalls", "stallSec", "failed", "lowArr", "arrSec"]) row[k] += Number(c[k]) || 0;
            }
            for (const [fk, f] of Object.entries(v.fail || {})) {
                const n = Number(f && f.n) || 0;
                if (!n) continue;
                const why = f.why || "unknown";
                whys[why] = (whys[why] || 0) + n;
                if (NETWORK.includes(why)) {
                    const ik = (f.isp || "") + "|" + sk;
                    const net = isps[ik] || (isps[ik] = { isp: f.isp || "", server: sk, blocked: 0, unreach: 0, vpn: 0, exit: 0, n: 0 });
                    net[why] += n;
                    net.n += n;
                    continue;
                }
                const dev = String(docSnap.id).split("__").pop();
                const pk = fk + "|" + dev;
                const row = problems[pk] || (problems[pk] = { why, code: f.code || "", vc: f.vc || "", ac: f.ac || "", model: f.model || "", os: f.os || "", device: dev, servers: {}, n: 0 });
                row.n += n;
                row.servers[sk] = 1;
            }
            for (const [nk, t] of Object.entries(v.net || {})) {
                const row = nets[nk] || (nets[nk] = { n: 0, play: 0, stalls: 0 });
                for (const k of ["n", "play", "stalls"]) row[k] += Number(t[k]) || 0;
            }
            for (const [vk, n] of Object.entries(v.ver || {})) vers[vk.replace(/_/g, ".")] = (vers[vk.replace(/_/g, ".")] || 0) + (Number(n) || 0);
        });

        // أسوأ القنوات/الأفلام: اللي اتفرج عليها 10 دقائق على الأقل، مرتبة بالتقطيع في الساعة
        const chList = Object.values(channels).map((c) => Object.assign(c, { servers: Object.keys(c.servers) }));
        const worst = chList.filter((c) => c.play >= 600)
            .sort((a, b) => (b.stalls / b.play) - (a.stalls / a.play)).slice(0, 25);
        const failing = chList.filter((c) => c.failed > 0)
            .sort((a, b) => b.failed - a.failed).slice(0, 25);
        const problemList = Object.values(problems).map((p) => Object.assign(p, { servers: Object.keys(p.servers) }))
            .sort((a, b) => b.n - a.n).slice(0, 40);
        logger.info("adminStreamStats", { uid, days, docs: snap.size });
        return {
            days, from, docs: snap.size, total,
            servers: Object.values(servers), buckets: Object.values(buckets),
            perDay, nets, vers, worst, failing, whys, problems: problemList,
            isps: Object.values(isps).sort((a, b) => b.n - a.n).slice(0, 40)
        };
    });

    return { functions: { playerStats, adminStreamStats } };
};
