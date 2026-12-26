/**
 * خوادم VPN لمشغل الميزو (مركز العملاء ← «خوادم VPN»).
 *
 * الخادم نفسه برنامج صغير (vpn/relay.js) يُركَّب بأمر واحد على سيرفر يستأجره المالك في بلد لا يمنع البث.
 *
 * - vpnTicket: المشغل (أندرويد وكمبيوتر) يطلب قائمة الدول، ومع كل دولة تصريح موقّع مدته ثلاثة أيام لا يفتح إلا
 *   سيرفرات الميزو. بلا اسم مستخدم ولا رقم: معرّف جهاز عشوائي للحد من الاستعمال فقط.
 * - vpnHello: كل خادم يخبر الموقع كل عشر دقائق أنه يعمل (برسالة موقّعة)، ومنها يُعرف عنوانه وبصمة شهادته.
 * - vpnAdmin: المالك وحده: إضافة وتعديل وحذف وفحص، وأمر التركيب.
 *
 * vpn_servers مغلقة أمام كل الأجهزة (فيها المفاتيح السرية): القراءة والكتابة من هنا فقط. وعدد الدول الجاهزة وحده
 * يُكتب في server_hosts/current (vpn.n) ليُظهر المشغل الزر أو يخفيه بلا طلب إضافي.
 */
const crypto = require("crypto");
const tls = require("tls");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const TICKET_SEC = 3 * 86400;
const FRESH_MS = 35 * 60 * 1000; // ثلاث رسائل فائتة: الخادم لا يرد غالباً
const GONE_MS = 3 * 3600 * 1000;
const DEVICE_DAILY = 60;
const IP_DAILY = 3000; // شبكات الهاتف تجمع آلاف العملاء خلف عنوان واحد
const MAX_SERVERS = 20;
const DEFAULT_HOSTS = {
    "001": "http://cafott.com", "002": "http://nv2egy.com:80", "003": "http://mar22.sbs", "004": "http://pk8dkz.mvten.net",
    "005": "http://mgtv.pro", "006": "http://n1.new2027.xyz:80", "007": "http://24.mhpro1.xyz:80"
};
const HELLO_URL = "https://us-central1-almez0-servers.cloudfunctions.net/vpnHello";

const sign = (secret, text) => crypto.createHmac("sha256", secret).update(text).digest("base64url");
const sameText = (a, b) => {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const clean = (v, max) => String(v == null ? "" : v).replace(/[<>"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const isIp = (v) => /^\d{1,3}(\.\d{1,3}){3}$/.test(v) && v.split(".").every((n) => +n <= 255);

/** تصريح جهاز على خادم: مدته والسيرفرات المسموحة، بتوقيع مفتاح ذلك الخادم. */
function makeTicket(secret, device, hosts, exp) {
    const body = Buffer.from(JSON.stringify({ e: exp, d: device, h: hosts })).toString("base64url");
    return body + "." + sign(secret, body);
}

/** اسم المضيف وحده من كل هوست، بلا تكرار. */
function hostNames(map) {
    const out = [];
    for (const v of Object.values(map)) {
        const m = /^https?:\/\/([a-z0-9.-]+)(?::\d{1,5})?$/i.exec(String(v || "").trim().replace(/\/+$/, ""));
        if (m && !out.includes(m[1].toLowerCase())) out.push(m[1].toLowerCase());
    }
    return out;
}

/** ما يراه العميل من الخادم. */
function publicServer(s, now) {
    return {
        id: s.id, name: s.name || "", country: s.country || "", city: s.city || "", host: s.host, port: s.port || 443, fp: s.fp,
        load: Math.min(100, Math.round(((s.stats && s.stats.load) || 0) * 100)), up: now - (s.lastSeen || 0) < FRESH_MS
    };
}
const usable = (s, now) => s.active !== false && !!s.host && !!s.fp && now - (s.lastSeen || 0) < GONE_MS;

module.exports = ({ AI_ADMIN_UID, logger, logClientIp, logEnforceQuota }) => {
    const db = () => getFirestore();
    const col = () => db().collection("vpn_servers");

    // ------------------------------------------------------------------ القراءة (مع ذاكرة دقيقة)
    let cache = null, cacheAt = 0;
    async function servers(fresh) {
        if (!fresh && cache && Date.now() - cacheAt < 60000) return cache;
        const snap = await col().get();
        cache = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }))
            .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0));
        cacheAt = Date.now();
        return cache;
    }

    let hostsCache = null, hostsAt = 0, publishedN = -1;
    async function hosts() {
        if (hostsCache && Date.now() - hostsAt < 5 * 60000) return hostsCache;
        const map = Object.assign({}, DEFAULT_HOSTS);
        try {
            const snap = await db().collection("server_hosts").doc("current").get();
            const d = (snap.exists && snap.data()) || {};
            for (const [k, v] of Object.entries(d.hosts || {})) if (/^\d{3}$/.test(k) && v) map[k] = String(v);
            publishedN = d.vpn && typeof d.vpn.n === "number" ? d.vpn.n : 0;
        } catch (e) {
            logger.warn("vpn: hosts read failed", { err: String(e && e.message || e) });
        }
        hostsCache = map;
        hostsAt = Date.now();
        return map;
    }

    /** عدد الدول الجاهزة في وثيقة الهوستات العامة، يُكتب عند تغيّره فقط (والمدير قد يعيد كتابة الوثيقة من نسخة قديمة). */
    async function publish(force) {
        const now = Date.now(), n = (await servers(force)).filter((s) => usable(s, now)).length;
        if (force) hostsAt = 0;
        await hosts();
        if (n === publishedN) return n;
        await db().collection("server_hosts").doc("current").set({ vpn: { n, v: now } }, { merge: true });
        publishedN = n;
        return n;
    }

    // ------------------------------------------------------------------ المشغل
    const vpnTicket = onCall({ timeoutSeconds: 20, maxInstances: 20 }, async (request) => {
        const d = request.data || {};
        const device = String(d.device || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
        if (device.length < 8) throw new HttpsError("invalid-argument", "طلب غير صحيح.");
        const ip = logClientIp(request);
        const [devOk, ipOk] = await Promise.all([
            logEnforceQuota("vpnd_" + device, DEVICE_DAILY),
            ip ? logEnforceQuota("vpni_" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 24), IP_DAILY) : true
        ]);
        if (!devOk || !ipOk) throw new HttpsError("resource-exhausted", "طلبات كثيرة اليوم. حاول لاحقاً.");
        const now = Date.now(), exp = Math.floor(now / 1000) + TICKET_SEC, names = hostNames(await hosts());
        const list = (await servers()).filter((s) => usable(s, now)).map((s) => Object.assign(publicServer(s, now), { ticket: makeTicket(s.secret, device, names, exp) }));
        try { await publish(false); } catch (e) { /* العدد وحده: لا يمنع التصريح */ }
        return { ok: true, now, exp, servers: list };
    });

    // ------------------------------------------------------------------ الخادم يخبر أنه يعمل
    const vpnHello = onRequest({ timeoutSeconds: 20, maxInstances: 5, cors: false }, async (req, res) => {
        try {
            const raw = req.rawBody || Buffer.alloc(0);
            if (req.method !== "POST" || !raw.length || raw.length > 4096) { res.status(400).json({ ok: false }); return; }
            let b;
            try { b = JSON.parse(raw.toString("utf8")); } catch (e) { res.status(400).json({ ok: false }); return; }
            const id = String((b && b.id) || "");
            if (!/^s[a-z0-9]{6,12}$/.test(id)) { res.status(400).json({ ok: false }); return; }
            const ref = col().doc(id), snap = await ref.get(), s = snap.exists ? snap.data() : null;
            if (!s || !sameText(sign(s.secret, raw), req.get("x-mz-sig") || "")) { res.status(403).json({ ok: false }); return; }
            const now = Date.now();
            if (Math.abs(now - Number(b.t || 0)) > 3600 * 1000) { res.status(400).json({ ok: false, why: "clock" }); return; }
            const ip = logClientIp({ rawRequest: req }), port = Math.round(Number(b.port)) || 443, st = b.stats || {}, n = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
            const up = {
                lastSeen: now, fp: /^[0-9a-f]{64}$/.test(b.fp || "") ? b.fp : s.fp || "", port: port > 0 && port < 65536 ? port : 443,
                stats: { v: n(st.v, 1e6), devices: n(st.devices, 1e6), sockets: n(st.sockets, 1e6), dayBytes: n(st.dayBytes, 1e15), dayDevices: n(st.dayDevices, 1e7), load: n(st.load, 100), up: n(st.up, 1e10) }
            };
            if (isIp(ip)) up.host = ip;
            const news = up.host !== s.host || up.fp !== s.fp || up.port !== s.port || !usable(Object.assign({ active: true }, s), now);
            await ref.set(up, { merge: true });
            if (news) { cache = null; logger.info("vpn server online", { id, country: s.country || "" }); }
            await publish(news);
            res.json({ ok: true, name: s.name || "" });
        } catch (e) {
            logger.error("vpnHello failed", { err: String(e && e.message || e) });
            res.status(500).json({ ok: false });
        }
    });

    // ------------------------------------------------------------------ الفحص من لوحة المدير
    /** طلب واحد عبر الخادم بالطريقة نفسها التي يستعملها المشغل. */
    function through(s, ticket, url, ms) {
        return new Promise((resolve) => {
            const t0 = Date.now(), chunks = [];
            let size = 0, done = false;
            const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { sock.destroy(); } catch (e) { } resolve(Object.assign({ ms: Date.now() - t0 }, r)); };
            const timer = setTimeout(() => finish({ err: "slow" }), ms);
            const sock = tls.connect({ host: s.host, port: s.port || 443, rejectUnauthorized: false, ALPNProtocols: ["http/1.1"] }, () => {
                const cert = sock.getPeerCertificate(), fp = cert && cert.raw ? crypto.createHash("sha256").update(cert.raw).digest("hex") : "";
                if (fp !== s.fp) return finish({ err: "cert" });
                const u = new URL(url);
                sock.write("MZ1 " + ticket + "\nGET " + url + " HTTP/1.1\r\nHost: " + u.host + "\r\nUser-Agent: Mozilla/5.0 ALmEz0-HostCheck\r\nConnection: close\r\n\r\n");
            });
            sock.on("data", (d) => { size += d.length; if (size <= 65536) chunks.push(d); else parse(); });
            sock.on("end", () => parse());
            sock.on("error", (e) => finish({ err: "conn", code: e && e.code }));
            const parse = () => {
                const text = Buffer.concat(chunks).toString("utf8"), i = text.indexOf("\r\n\r\n"), head = text.slice(0, i < 0 ? 0 : i), m = /^HTTP\/1\.\d (\d{3})/.exec(head);
                if (!m) return finish({ err: "conn" });
                const why = /\r\nx-mz: *(\S+)/i.exec(head);
                finish({ status: +m[1], why: why ? why[1] : "", body: text.slice(i + 4, i + 4 + 3000) });
            };
        });
    }

    async function testServer(s) {
        if (!s.host || !s.fp) return { ok: false, message: "لم يتصل هذا الخادم بالموقع بعد. ركّبه بالأمر أولاً.", at: Date.now() };
        const map = await hosts(), exp = Math.floor(Date.now() / 1000) + 600, ticket = makeTicket(s.secret, "admin-test", hostNames(map), exp);
        const ping = await through(s, ticket, "http://mz.ping/", 9000);
        if (ping.err || ping.status !== 200) {
            const why = ping.err === "cert" ? "شهادة الخادم تغيّرت. انتظر عشر دقائق ليرسل الجديدة، أو أعد تركيبه."
                : ping.why === "ticket" ? "المفتاح في الخادم قديم. أعد تركيبه بالأمر الحالي."
                    : "الخادم لا يرد. تأكد أنه يعمل وأن المنفذ " + (s.port || 443) + " مفتوح عند الشركة المؤجرة.";
            return { ok: false, message: why, at: Date.now() };
        }
        const sites = await Promise.all(Object.entries(map).map(async ([code, h]) => {
            const r = await through(s, ticket, String(h).replace(/\/+$/, "") + "/player_api.php", 12000);
            const xtream = /user_info|server_info|"auth"\s*:/i.test(r.body || "");
            const state = r.err || r.why ? "down" : xtream ? "ok" : r.status === 401 ? "ok" : r.status === 403 ? "blocked" : r.status >= 500 ? "down" : "odd";
            return { code, state, status: r.status || 0, ms: r.ms };
        }));
        return { ok: true, ms: ping.ms, sites, at: Date.now() };
    }

    // ------------------------------------------------------------------ لوحة المدير
    const token = (s) => Buffer.from(JSON.stringify({ id: s.id, secret: s.secret, hello: HELLO_URL })).toString("base64url");
    const forAdmin = (s, now) => ({
        id: s.id, name: s.name || "", country: s.country || "", city: s.city || "", active: s.active !== false, host: s.host || "", port: s.port || 443,
        lastSeen: s.lastSeen || 0, up: !!s.host && now - (s.lastSeen || 0) < FRESH_MS, stats: s.stats || null, test: s.test || null, createdAt: s.createdAt || 0, order: s.order || 0
    });
    const testedAt = new Map();

    const vpnAdmin = onCall({ timeoutSeconds: 60 }, async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "غير مصرح.");
        if (request.auth.uid !== AI_ADMIN_UID) throw new HttpsError("permission-denied", "هذه العملية للمدير العام فقط.");
        const d = request.data || {}, act = String(d.action || "list"), id = String(d.id || ""), now = Date.now();
        const country = String(d.country || "").toUpperCase();
        const one = async () => {
            if (!/^s[a-z0-9]{6,12}$/.test(id)) throw new HttpsError("invalid-argument", "الخادم غير معروف.");
            const s = await col().doc(id).get();
            if (!s.exists) throw new HttpsError("not-found", "هذا الخادم حُذف.");
            return Object.assign({}, s.data(), { id });
        };
        const changed = async () => { cache = null; const n = await publish(true); return { ok: true, ready: n, servers: (await servers()).map((s) => forAdmin(s, now)) }; };

        if (act === "list") return { ok: true, now, servers: (await servers(true)).map((s) => forAdmin(s, now)) };
        if (act === "add") {
            if (!/^[A-Z]{2}$/.test(country)) throw new HttpsError("invalid-argument", "اختر الدولة.");
            const all = await servers(true);
            if (all.length >= MAX_SERVERS) throw new HttpsError("failed-precondition", "وصلت إلى أقصى عدد من الخوادم (" + MAX_SERVERS + ").");
            const s = {
                id: "s" + crypto.randomBytes(5).toString("hex").slice(0, 8), secret: crypto.randomBytes(32).toString("base64url"),
                name: clean(d.name, 40), country, city: clean(d.city, 40), active: true, port: 443, host: "", fp: "", lastSeen: 0, createdAt: now,
                order: all.reduce((m, x) => Math.max(m, x.order || 0), 0) + 1
            };
            await col().doc(s.id).set(s);
            return Object.assign(await changed(), { id: s.id, token: token(s) });
        }
        if (act === "token") return { ok: true, token: token(await one()) };
        if (act === "edit") {
            const s = await one(), up = {};
            if ("name" in d) up.name = clean(d.name, 40);
            if ("city" in d) up.city = clean(d.city, 40);
            if ("country" in d) { if (!/^[A-Z]{2}$/.test(country)) throw new HttpsError("invalid-argument", "اختر الدولة."); up.country = country; }
            if ("active" in d) up.active = d.active === true;
            if ("order" in d) up.order = Math.max(0, Math.min(1000, Math.round(Number(d.order)) || 0));
            if (Object.keys(up).length) await col().doc(s.id).set(up, { merge: true });
            return changed();
        }
        if (act === "rotate") { // مفتاح جديد: التصاريح القديمة تتوقف، والخادم يُركَّب من جديد بالأمر الجديد
            const s = await one(), secret = crypto.randomBytes(32).toString("base64url");
            await col().doc(s.id).set({ secret, lastSeen: 0, test: FieldValue.delete() }, { merge: true });
            return Object.assign(await changed(), { id: s.id, token: token({ id: s.id, secret }) });
        }
        if (act === "remove") {
            const s = await one();
            await col().doc(s.id).delete();
            return changed();
        }
        if (act === "test") {
            const s = await one(), last = testedAt.get(s.id) || 0;
            // طلب لكل سيرفر IPTV في كل فحص: لا نكرره بسرعة حتى لا يُحظر عنوان الخادم
            if (now - last < 30000) throw new HttpsError("resource-exhausted", "فُحص قبل لحظات. انتظر نصف دقيقة.");
            testedAt.set(s.id, now);
            const test = await testServer(s);
            await col().doc(s.id).set({ test }, { merge: true });
            cache = null;
            return { ok: true, test };
        }
        throw new HttpsError("invalid-argument", "طلب غير معروف.");
    });

    return { functions: { vpnTicket, vpnHello, vpnAdmin }, _test: { makeTicket, hostNames, publicServer, usable, through } };
};
