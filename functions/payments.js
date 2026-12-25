"use strict";
/**
 * الدفع اليدوي والمناوبات (ورقة التصميم المتفق عليها مع المالك 2026-12-24).
 *
 * - لا شركة دفع: العميل يحوّل لرقم المناوب (ليبيانا/المدار) أو لأرقام المدير (سداد، وان باي، لي باي، USDT)،
 *   والمندوب يتأكد بعينه ثم يؤكد في النظام.
 * - أكثر من مندوب في الخدمة في الوقت نفسه (duty/current.on، طلب المالك 2026-12-25)، وتظهر للعميل أرقامهم كلها.
 *   البدء بالرقم السري (PIN) يُتحقق منه هنا فقط.
 * - الطلب يحفظ كل رقم ظهر للعميل (payTo.list / payTo.old)، وعند «دفعت» يصير payTo.uid صاحب الرقم الذي
 *   حوّل إليه العميل: الفلوس في هاتف ذلك المندوب.
 * - مهلة الدفع 5 دقائق (payBy، طلب المالك 2026-12-25): طلب لم يُدفع خلالها يُحذف من حساب العميل ومن لوحة
 *   المدير. تبقى منه نسخة مخفية يوماً واحداً (orders_lapsed) لمن دفع فعلاً وتأخر في ضغط «دفعت»: يعود طلبه.
 * - الحالة الأصلية للطلب (new/paid/done/cancelled) وقواعد ربط المبيعة لا تتغير؛ حالة الدفع في حقل pay.
 * - لا كتابة على transactions أبداً (onTransactionWritten القديمة تحسب الأرصدة من كل كتابة).
 * كل هذا خلف systemSettings/orders.payBox (مطفي = الطريقة الحالية كما هي).
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");
const { PAY_WINDOW_MS, LAPSED, OUTBOX, USAGE, orderLapsed, adminAlertText } = require("./orders");

const CONFIG = "pay_config";            // current: الأرقام والمناوبات والساعات (المدير يقرأ، الكتابة من هنا فقط)
const PINS = "staff_pins";              // {uid}: الرقم السري مشفّراً (لا وصول من الأجهزة)
const DUTY = "duty";                    // current: من في الخدمة الآن (المناديب والمدير يقرؤون)
const DUTY_LOG = "duty_log";            // سجل الحضور (المدير يقرأ)
const NUM_OFF = "pay_numbers_off";      // {uid}: أرقام موقّفة مؤقتاً (حد التحويل اليومي)
const FEED = "staff_order_feed";        // {ref}: نسخة آمنة من الطلبات اللي فيها شغل للمناديب
const SALE_DUTY = "sale_duty";          // {saleId}: هل المبيعة انسجلت وصاحبها في الخدمة
const TXN = "pay_txn";                  // {method_txn}: رقم عملية مستعمل (يمنع تكراره)
const FLAGS = "pay_flags";              // {uid}: عميل رفع إثباتاً مزوّراً
const ALERTS = "duty_alerts";           // مفاتيح منع تكرار التنبيهات
const ORDERS = "orders";

const LIBYA_OFFSET_MS = 2 * 3600 * 1000;
const CLAIM_MS = 15 * 60 * 1000;        // «ماسكه» يتحرر بعدها
const ESC_SUP_MS = 10 * 60 * 1000;      // «دفعت» بلا ماسك → المشرف
const ESC_ADMIN_MS = 20 * 60 * 1000;    // → المدير
const NOSTAFF_ADMIN_MS = 10 * 60 * 1000;
const SHIFT_LATE_MS = 15 * 60 * 1000;
const AUTO_OFF_GRACE_MIN = 15;          // خروج تلقائي بعد نهاية الساعات بربع ساعة
const PAY_HOLD_MS = 24 * 3600 * 1000;   // طلب ينتظر مندوباً، أو يُكمل صاحبه الدفع في الواتساب
const LAPSED_KEEP_MS = 24 * 3600 * 1000;
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const MARK_PAID_MAX = 6;                // محاولات «دفعت» للطلب الواحد

const MANAGER_METHODS = ["sadad", "onepay", "lypay", "usdt"];
const NETS = { libyana: "ليبيانا", madar: "المدار" };
const REJECT_REASONS = {
    "not-received": "لم يصل المبلغ",
    "short": "المبلغ ناقص",
    "unclear": "الصورة غير واضحة",
    "bad-txn": "رقم العملية غير صحيح",
    "fake": "إثبات الدفع غير صحيح"
};
const CONFIRM_HOW = { mine: "شاهد الرصيد بنفسه", manager: "اتصل بالمدير وأكد", owner: "اتصل بصاحب الرقم وأكد" };
// طريقة الموقع ← طريقة صفحة المبيعات (staff.html #saleMethod)
const SALE_METHOD = { sadad: "سداد", onepay: "تحويلات مصرفية", lypay: "تحويلات مصرفية", usdt: "USDT" };
// عنوانا محفظة المالك لـ USDT (أرسلهما المالك 2026-12-25 ليظهرا للعملاء). يُستعملان ما لم يحفظ المالك غيرهما
// في «المناوبات والدفع» (حقل فارغ محفوظ = لا يظهر).
const DEFAULT_WALLETS = { usdtBep20: "0x100d1277779d629ba80d878f60990625c5152f8b", usdtTrc20: "TAcz7JU15Q2avtHUXDdNdK6Kc6NagN8dhm" };
// الحساب المصرفي لوان باي ولي باي (أرسله المالك 2026-12-25 ليتأكد منه العميل قبل التحويل). يظهر دائماً:
// حقل فارغ أو إعدادات محفوظة قبل الحقلين = هذا الافتراضي
const DEFAULT_BANK = { bank: "مصرف الصحاري", holder: "ابراهيم المزوغي" };
const MAX_NUMBERS = 5;                  // أرقام المندوب الواحد في الشبكة الواحدة
// شبكات USDT التي يختارها العميل عند «دفعت»
const USDT_NETS = { binance: "Binance Pay", bep20: "BNB (BEP20)", trc20: "TRX (TRC20)" };
// ما يكتبه العميل عند «دفعت» في طرق المدير (طلب المالك 2026-12-25)
const SENDER_LABEL = { sadad: "رقم المدار", onepay: "رقم الحساب", lypay: "رقم حساب لي باي", usdt: "المرسل" };

// ------------------------------------------------------------------ أدوات بلا قاعدة بيانات (تُختبر وحدها)

function libyaMinutes(ms) {
    const d = new Date((ms || Date.now()) + LIBYA_OFFSET_MS);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
}
function libyaDay(ms) { return new Date((ms || Date.now()) + LIBYA_OFFSET_MS).toISOString().slice(0, 10); }
/** منتصف الليل القادم بتوقيت ليبيا (ms) */
function nextLibyaMidnight(ms) {
    const now = ms || Date.now();
    const d = new Date(now + LIBYA_OFFSET_MS);
    d.setUTCHours(24, 0, 0, 0);
    return d.getTime() - LIBYA_OFFSET_MS;
}
function hm(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || "").trim());
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
}
/** داخل [start, end) مع الالتفاف بعد نص الليل (09:00 ← 02:00) */
function inRange(min, start, end) {
    if (start === null || end === null || start === end) return false;
    return start < end ? (min >= start && min < end) : (min >= start || min < end);
}
function inHours(cfg, ms) {
    const h = (cfg && cfg.hours) || {};
    return inRange(libyaMinutes(ms), hm(h.start), hm(h.end));
}
function line(v, max) { return String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").trim().slice(0, max); }
function latin(v) {
    return String(v == null ? "" : v)
        .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
        .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
}
/** رقم ليبي: 09XXXXXXXX أو 2189XXXXXXXX → 09XXXXXXXX */
function libyanMobile(v) {
    let s = latin(v).replace(/[\s\-()+]/g, "");
    if (/^002189\d{8}$/.test(s)) s = "0" + s.slice(5);
    else if (/^2189\d{8}$/.test(s)) s = "0" + s.slice(3);
    else if (/^9\d{8}$/.test(s)) s = "0" + s;
    return /^09\d{8}$/.test(s) ? s : "";
}
function money(o) { return o && o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + (o.currency === "USD" ? " $" : " د.ل") : ((o && o.priceText) || ""); }
/** ما يكتبه العميل كمرسل في طرق المدير: رقم المدار لسداد، رقم الحساب لوان باي ولي باي، معرّف باينانس أو عنوان المحفظة لـ USDT */
function senderFor(method, v) {
    if (method === "sadad") return libyanMobile(v);
    const s = latin(v).replace(/\s+/g, "");
    if (method === "onepay" || method === "lypay") return /^[A-Za-z0-9\-]{4,34}$/.test(s) ? s : "";
    if (method === "usdt") return /^[A-Za-z0-9]{4,64}$/.test(s) ? s : "";
    return "";
}
function maskTail(v) { const s = String(v || ""); return s.length > 4 ? "•••" + s.slice(-3) : s; }
function cleanNumberList(v, max) {
    const out = [];
    (Array.isArray(v) ? v : []).forEach((x) => {
        const n = libyanMobile(x);
        if (n && out.indexOf(n) === -1 && out.length < (max || 5)) out.push(n);
    });
    return out;
}
function hashPin(pin, salt) { return crypto.scryptSync(String(pin), String(salt), 32).toString("hex"); }
function safeEq(a, b) {
    const x = Buffer.from(String(a), "hex"), y = Buffer.from(String(b), "hex");
    return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

/** يتحقق من إعدادات المدير ويرجّع نسخة نظيفة (يرمي invalid-argument برسالة واضحة) */
function normalizeConfig(raw) {
    const r = raw || {};
    const bad = (m) => { throw new HttpsError("invalid-argument", m); };
    const start = hm(r.hours && r.hours.start), end = hm(r.hours && r.hours.end);
    if (start === null || end === null || start === end) bad("ساعات العمل غير صحيحة");
    const staff = [];
    const seen = {};
    (Array.isArray(r.staff) ? r.staff : []).slice(0, 12).forEach((s) => {
        const uid = String((s && s.uid) || "");
        if (!/^[A-Za-z0-9]{6,64}$/.test(uid) || seen[uid]) return;
        seen[uid] = true;
        staff.push({
            uid: uid,
            name: line(s.name, 40) || "مندوب",
            libyana: cleanNumberList(s.libyana, MAX_NUMBERS),
            madar: cleanNumberList(s.madar, MAX_NUMBERS)
        });
    });
    const supervisorUid = String(r.supervisorUid || "");
    if (supervisorUid && !seen[supervisorUid]) bad("يجب اختيار المشرف من قائمة المناديب");
    const mg = r.manager || {};
    // سداد يعمل برقم المدار فقط (طلب المالك 2026-12-25)
    const sadad = String(mg.sadad || "").trim() ? libyanMobile(mg.sadad) : "";
    if (String(mg.sadad || "").trim() && !sadad) bad("رقم سداد يجب أن يكون رقم مدار صحيحاً (09XXXXXXXX)");
    const bep = line(mg.usdtBep20, 80), trc = line(mg.usdtTrc20, 80);
    if (bep && !/^0x[0-9a-fA-F]{40}$/.test(bep)) bad("عنوان محفظة BEP20 غير صحيح (يبدأ بـ 0x ثم 40 حرفاً)");
    if (trc && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trc)) bad("عنوان محفظة TRC20 غير صحيح (يبدأ بحرف T و34 حرفاً)");
    const usdtUid = String(r.usdtUid || "");
    if (usdtUid && !seen[usdtUid]) bad("يجب اختيار مستلم USDT من قائمة المناديب");
    const manager = {
        sadad: sadad,
        onepay: line(latin(mg.onepay), 40),
        lypay: line(latin(mg.lypay), 40),
        usdt: line(latin(mg.usdt), 80),
        usdtBep20: bep,
        usdtTrc20: trc,
        // وان باي ولي باي (تحويل مصرفي): اسم المصرف وصاحب الحساب يظهران للعميل
        bank: line(mg.bank, 60),
        holder: line(mg.holder, 60)
    };
    const shifts = [];
    (Array.isArray(r.shifts) ? r.shifts : []).slice(0, 8).forEach((s) => {
        const a = hm(s && s.start), b = hm(s && s.end);
        if (a === null || b === null || a === b) bad("وقت مناوبة غير صحيح");
        const uids = (Array.isArray(s.uids) ? s.uids : []).map(String).filter((u) => seen[u]).slice(0, 6);
        shifts.push({ start: String(s.start).trim(), end: String(s.end).trim(), uids: uids });
    });
    return {
        hours: { start: String(r.hours.start).trim(), end: String(r.hours.end).trim() },
        supervisorUid: supervisorUid,
        // مستلم طلبات USDT (المندوب إبراهيم، طلب المالك 2026-12-25): تصله طلبات USDT مباشرة، ويسجّل مبيعاتها في أي وقت
        usdtUid: usdtUid,
        staff: staff,
        manager: manager,
        shifts: shifts,
        // منع البيع خارج الخدمة (طلب المالك 2026-12-25): المندوب لا يسجّل مبيعة إلا وهو في الخدمة.
        // المدير والمشرف مستثنيان. تقرؤه firestore.rules (transactions) و codes.js (redeemCompanyCode).
        saleNeedsDuty: r.saleNeedsDuty === true
    };
}

// ------------------------------------------------------------------ المناوبون (أكثر من مندوب في الوقت نفسه)

/** من في الخدمة الآن من مستند duty/current، الأقدم أولاً. مستند بالشكل القديم (مناوب واحد) يُقرأ أيضاً. */
function dutyList(d) {
    const x = d || {};
    const on = x.on && typeof x.on === "object" ? x.on : (x.uid ? { [x.uid]: { name: x.name, since: x.since, logId: x.logId } } : {});
    return Object.keys(on)
        .map((uid) => ({ uid: uid, name: (on[uid] || {}).name || "", since: (on[uid] || {}).since || 0, logId: (on[uid] || {}).logId || "" }))
        .sort((a, b) => a.since - b.since || (a.uid < b.uid ? -1 : 1));
}
function dutyNames(list) { return list.map((x) => x.name).filter(Boolean).join(" و"); }
/** مستند duty/current. uid/name/since/logId لنسخ الصفحات القديمة داخل التطبيقات: أقدم مناوب، وأسماء الجميع. */
function dutyDoc(list, rot, extra) {
    const on = {};
    list.forEach((x) => { on[x.uid] = { name: x.name || "", since: x.since || 0, logId: x.logId || "" }; });
    const first = dutyList({ on: on })[0] || { uid: "", since: 0, logId: "" };
    return Object.assign({ on: on, uid: first.uid, name: dutyNames(dutyList({ on: on })), since: first.since, logId: first.logId, rot: rot || {} }, extra || {});
}
/** أرقام كل من في الخدمة (بلا الموقوفة لليوم): ليبيانا ثم المدار، ويتبدّل أول رقم بين الطلبات حتى يتوزّع التحويل */
function payNumbers(cfg, onDuty, offMaps, rot, now) {
    const out = [];
    Object.keys(NETS).forEach((net) => {
        const rows = [];
        onDuty.forEach((x) => {
            const st = ((cfg && cfg.staff) || []).find((s) => s.uid === x.uid);
            const off = (offMaps || {})[x.uid] || {};
            ((st && st[net]) || []).forEach((n) => {
                if (off[n] > now || rows.some((r) => r.number === n)) return;
                rows.push({ uid: x.uid, name: st.name || x.name || "", net: net, number: n });
            });
        });
        const k = rows.length ? Math.abs(Number((rot || {})[net]) || 0) % rows.length : 0;
        rows.slice(k).concat(rows.slice(0, k)).forEach((r) => out.push(r));
    });
    return out.slice(0, 40);
}
/** أرقام المناديب التي تظهر للعميل في هذا الطلب. الطلبات الأقدم من تعدد المناوبين بلا list */
function payList(p) {
    if (!p || p.kind !== "staff") return [];
    if (Array.isArray(p.list)) return p.list;
    return Object.keys(NETS).filter((n) => p[n]).map((n) => ({ uid: p.uid || "", name: p.name || "", net: n, number: p[n] }));
}
function sameNumber(a, b) { return a.net === b.net && a.number === b.number; }
/** من يعنيه دفع الطلب: صاحب الرقم (أو كل من في الخدمة للكروت وطرق المدير)، ومن يتحقق منه الآن، والمشرف */
function payTargets(o, cfg) {
    const t = (o && o.payTo) || {}, p = (o && o.pay) || {};
    const out = [];
    (Array.isArray(t.uids) && t.uids.length ? t.uids : [t.uid]).concat([p.claimBy, cfg && cfg.supervisorUid])
        .forEach((u) => { if (u && out.indexOf(u) === -1) out.push(u); });
    return out;
}

module.exports = function (deps) {
    const { AI_ADMIN_UID, logger } = deps;
    const db = () => getFirestore();
    const nowMs = () => (deps.now ? deps.now() : Date.now());

    async function whoIs(request) {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        const uid = request.auth.uid;
        const fs = db();
        const [adminSnap, custSnap, ban] = await Promise.all([
            uid === AI_ADMIN_UID ? null : fs.collection("admins").doc(uid).get(),
            fs.collection("customers").doc(uid).get(),
            fs.collection("banned_accounts").doc(uid).get()
        ]);
        const c = custSnap.exists ? custSnap.data() || {} : {};
        return {
            uid,
            isAdmin: uid === AI_ADMIN_UID || !!(adminSnap && adminSnap.exists),
            isStaff: c.role === "staff" && !ban.exists,
            banned: ban.exists,
            name: line(c.firstName || String(c.name || "").split(" ")[0], 40)
        };
    }

    async function readConfig(tx) {
        const ref = db().collection(CONFIG).doc("current");
        const s = tx ? await tx.get(ref) : await ref.get();
        if (!s.exists) return null;
        const c = s.data() || {};
        // إعدادات محفوظة قبل حقلي المحفظة: عنوانا المالك الافتراضيان
        const mg = Object.assign({}, c.manager || {});
        Object.keys(DEFAULT_WALLETS).forEach((k) => { if (mg[k] === undefined) mg[k] = DEFAULT_WALLETS[k]; });
        Object.keys(DEFAULT_BANK).forEach((k) => { if (!mg[k]) mg[k] = DEFAULT_BANK[k]; });
        return Object.assign({}, c, { manager: mg });
    }
    function usdtReady(cfg) {
        const mg = (cfg && cfg.manager) || {};
        return !!(mg.usdt || mg.usdtBep20 || mg.usdtTrc20);
    }
    function staffEntry(cfg, uid) {
        return ((cfg && cfg.staff) || []).find((s) => s.uid === uid) || null;
    }
    async function payBoxOn() {
        const s = await db().collection("systemSettings").doc("orders").get();
        const d = s.exists ? s.data() || {} : {};
        return d.enabled === true && d.payBox === true;
    }

    /** تنبيه شخصي: صندوق الإشعارات + Push فوري (pushBroadcastNotification في notifications.js) */
    async function notify(uid, title, message, kind, actionUrl) {
        if (!uid) return;
        if (deps.notifyOverride) return deps.notifyOverride(uid, title, message, kind); // اختبارات المحاكي
        const now = nowMs();
        try {
            await db().collection("broadcast_notifications").add({
                type: "general", title: line(title, 120), message: String(message || "").slice(0, 400),
                actionUrl: actionUrl || "", image: "", timestamp: now, createdAt: FieldValue.serverTimestamp(),
                senderUid: "system", active: true, pending: false, scheduledFor: 0,
                targetUid: uid, kind: kind || "pay_alert"
            });
        } catch (e) {
            logger.warn("pay notify failed", { kind: kind, err: String((e && e.message) || e).slice(0, 120) });
        }
    }
    /** تنبيه مرة واحدة لكل مفتاح (منع التكرار بين الدوال والمجدول) */
    async function notifyOnce(key, uid, title, message, kind, actionUrl) {
        if (!uid) return false;
        const ref = db().collection(ALERTS).doc(key);
        const first = await db().runTransaction(async (tx) => {
            const s = await tx.get(ref);
            if (s.exists) return false;
            tx.set(ref, { at: nowMs(), purgeAt: nowMs() + 3 * 86400000 });
            return true;
        });
        if (first) await notify(uid, title, message, kind, actionUrl);
        return first;
    }

    /** سطر في سجل النشاط بلا إشعار */
    async function logLine(action, title, details, uid, name) {
        try {
            await db().collection("activity_logs").add(Object.assign({
                action: action, category: "admin", severity: "info", title: title, details: details,
                user: { uid: uid, name: name, phone: "", role: "staff" }, page: "server",
                createdAt: Date.now(), timestamp: FieldValue.serverTimestamp()
            }, deps.logPurgeAt ? { purgeAt: deps.logPurgeAt({ action: action, category: "admin" }) } : {}));
        } catch (e) {
            logger.warn("pay log failed", { action: action, err: String((e && e.message) || e).slice(0, 120) });
        }
    }

    // ------------------------------------------------------------------ المدير: الإعدادات والرقم السري

    // أرقام الدفع والأرقام السرية = وين تمشي الفلوس: للمالك وحده (نفس قرار أسعار الطرق والاستوديو)
    const payConfigSave = onCall(async (request) => {
        const who = await whoIs(request);
        if (who.uid !== AI_ADMIN_UID) throw new HttpsError("permission-denied", "هذه العملية للمالك فقط.");
        const cfg = normalizeConfig(request.data && request.data.config);
        // كل مندوب في القائمة لازم يكون حساب مندوب فعلاً
        const snaps = await Promise.all(cfg.staff.map((s) => db().collection("customers").doc(s.uid).get()));
        snaps.forEach((s, i) => {
            if (!s.exists || (s.data() || {}).role !== "staff") throw new HttpsError("invalid-argument", "«" + cfg.staff[i].name + "» ليس حساب مندوب");
        });
        // غيّر مندوب رقمه بنفسه بعد أن فتح المالك اللوحة (staffSetNumber): الحفظ بنسخة قديمة كان سيمسح رقمه
        // الجديد. اللوحة تدمج التغيير وتعيد الحفظ (admin-pay.js). لوحة أقدم لا ترسل loadedAt: كما كان.
        const loadedAt = request.data && request.data.loadedAt;
        const cfgRef = db().collection(CONFIG).doc("current");
        await db().runTransaction(async (tx) => {
            const cur = await tx.get(cfgRef);
            if (loadedAt !== undefined && cur.exists && ((cur.data() || {}).updatedAt || 0) !== loadedAt) throw new HttpsError("failed-precondition", "stale");
            tx.set(cfgRef, Object.assign({}, cfg, { updatedAt: nowMs(), updatedBy: who.uid }));
        });
        return { ok: true };
    });

    const adminSetStaffPin = onCall(async (request) => {
        const who = await whoIs(request);
        if (who.uid !== AI_ADMIN_UID) throw new HttpsError("permission-denied", "هذه العملية للمالك فقط.");
        const uid = String((request.data && request.data.uid) || "");
        const pin = latin(request.data && request.data.pin);
        const clear = !!(request.data && request.data.clear === true);
        if (!/^[A-Za-z0-9]{6,64}$/.test(uid)) throw new HttpsError("invalid-argument", "bad-uid");
        const ref = db().collection(PINS).doc(uid);
        // اللوحة تعرف مين عنده رقم سري (بدون الرقم نفسه): pay_config/pins (المدير يقرأ)
        const pinsRef = db().collection(CONFIG).doc("pins");
        if (clear) {
            await ref.delete();
            await pinsRef.set({ [uid]: FieldValue.delete() }, { merge: true });
            return { ok: true, cleared: true };
        }
        if (!/^\d{4}$/.test(pin)) throw new HttpsError("invalid-argument", "الرقم السري 4 أرقام");
        const st = await db().collection("customers").doc(uid).get();
        if (!st.exists || (st.data() || {}).role !== "staff") throw new HttpsError("failed-precondition", "not-staff");
        const salt = crypto.randomBytes(16).toString("hex");
        await ref.set({ hash: hashPin(pin, salt), salt: salt, setAt: nowMs(), setBy: who.uid, fails: 0, lockedUntil: 0 });
        await pinsRef.set({ [uid]: nowMs() }, { merge: true });
        return { ok: true };
    });

    /** يتحقق من PIN مع عدّاد الأخطاء والقفل. يرجّع true أو يرمي خطأ مفهوم. */
    async function checkPin(uid, pin, staffName) {
        const ref = db().collection(PINS).doc(uid);
        const now = nowMs();
        const res = await db().runTransaction(async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists) return { err: "no-pin" };
            const p = s.data() || {};
            if ((p.lockedUntil || 0) > now) return { err: "locked", until: p.lockedUntil };
            if (/^\d{4}$/.test(pin) && safeEq(hashPin(pin, p.salt), p.hash)) {
                if (p.fails) tx.update(ref, { fails: 0 });
                return { ok: true };
            }
            const fails = (p.fails || 0) + 1;
            const lock = fails >= PIN_MAX_FAILS;
            tx.update(ref, { fails: lock ? 0 : fails, lockedUntil: lock ? now + PIN_LOCK_MS : 0 });
            return { err: "wrong", left: lock ? 0 : PIN_MAX_FAILS - fails, locked: lock };
        });
        if (res.ok) return true;
        if (res.err === "no-pin") throw new HttpsError("failed-precondition", "no-pin");
        if (res.err === "locked") throw new HttpsError("resource-exhausted", "locked", { until: res.until });
        if (res.locked) {
            await notify(AI_ADMIN_UID, "🔐 محاولات خاطئة للرقم السري",
                "حساب المندوب «" + staffName + "» أدخل الرقم السري خطأ " + PIN_MAX_FAILS + " مرات، وتم قفل زر الخدمة 15 دقيقة.", "pay_alert", "admin-dashboard.html#duty");
            throw new HttpsError("resource-exhausted", "locked", { until: now + PIN_LOCK_MS });
        }
        throw new HttpsError("permission-denied", "wrong-pin", { left: res.left });
    }

    const staffChangePin = onCall(async (request) => {
        const who = await whoIs(request);
        if (!who.isStaff) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const oldPin = latin(request.data && request.data.oldPin), newPin = latin(request.data && request.data.newPin);
        if (!/^\d{4}$/.test(newPin)) throw new HttpsError("invalid-argument", "الرقم السري 4 أرقام");
        await checkPin(who.uid, oldPin, who.name);
        const salt = crypto.randomBytes(16).toString("hex");
        await db().collection(PINS).doc(who.uid).update({ hash: hashPin(newPin, salt), salt: salt, setAt: nowMs(), setBy: who.uid, fails: 0, lockedUntil: 0 });
        return { ok: true };
    });

    // ------------------------------------------------------------------ الخدمة (المناوبة)

    /** يُخرج مندوباً من الخدمة ويُبقي زملاءه (list = dutyList لنفس المستند) */
    function leaveDutyTx(tx, dutyRef, cur, list, person, reason, now) {
        if (person.logId) tx.set(db().collection(DUTY_LOG).doc(person.logId), { end: now, endReason: reason }, { merge: true });
        tx.set(dutyRef, dutyDoc(list.filter((x) => x.uid !== person.uid), cur.rot, { lastUid: person.uid, lastName: person.name, lastEnd: now }));
    }

    /**
     * طلبات مدفوعة تنتظر هذا المندوب (تنبيه قبل إيقاف الخدمة): ما حُوّل إلى أرقامه هو.
     * المشترك بين المناوبين (كروت وطرق المدير) يُحسب فقط إن كان آخر من في الخدمة.
     */
    async function openOnNumbersOf(uid, othersOn) {
        const s = await db().collection(FEED).where("payTo.uids", "array-contains", uid).limit(50).get();
        return s.docs.map((d) => d.data() || {}).filter((f) => f.pay && (f.pay.state === "verifying" || f.pay.state === "confirmed") &&
            (!othersOn || f.payTo.uids.length === 1)).length;
    }

    const staffDuty = onCall(async (request) => {
        const who = await whoIs(request);
        const action = String((request.data && request.data.action) || "");
        if (["start", "stop", "status"].indexOf(action) === -1) throw new HttpsError("invalid-argument", "bad-action");
        if (!who.isStaff && !who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const cfg = await readConfig();
        const me = staffEntry(cfg, who.uid);
        const dutyRef = db().collection(DUTY).doc("current");
        const now = nowMs();

        if (action === "status") {
            const [cur, pinSnap, offSnap] = await Promise.all([
                dutyRef.get(), db().collection(PINS).doc(who.uid).get(), db().collection(NUM_OFF).doc(who.uid).get()
            ]);
            const list = dutyList(cur.exists ? cur.data() : null);
            const mine = list.find((x) => x.uid === who.uid) || null;
            const open = me && mine ? await openOnNumbersOf(who.uid, list.length > 1) : 0;
            const off = offSnap.exists ? (offSnap.data() || {}).off || {} : {};
            const pub = (x) => ({ uid: x.uid, name: x.name, since: x.since });
            return {
                enabled: !!cfg, canServe: !!me, hasPin: pinSnap.exists,
                isSupervisor: !!cfg && cfg.supervisorUid === who.uid,
                saleNeedsDuty: !!(cfg && cfg.saleNeedsDuty),
                saleExempt: !!who.isAdmin || (!!cfg && cfg.supervisorUid === who.uid),
                usdtExempt: !!cfg && !!cfg.usdtUid && cfg.usdtUid === who.uid,
                onList: list.map(pub),
                // للنسخ القديمة من الصفحة (مناوب واحد): أنا إن كنت في الخدمة، وإلا أقدم مناوب
                onDuty: list.length ? pub(mine || list[0]) : null,
                inHours: inHours(cfg, now),
                myNumbers: me ? {
                    libyana: me.libyana.map((n) => ({ n: n, off: (off[n] || 0) > now })),
                    madar: me.madar.map((n) => ({ n: n, off: (off[n] || 0) > now }))
                } : null,
                openOnMine: open
            };
        }

        if (action === "start") {
            if (!me) throw new HttpsError("failed-precondition", "not-in-list");
            await checkPin(who.uid, latin(request.data && request.data.pin), me.name);
            // يدخل مع زملائه (طلب المالك 2026-12-25): لا أحد يخرج بدخول غيره
            const res = await db().runTransaction(async (tx) => {
                const s = await tx.get(dutyRef);
                const cur = s.exists ? s.data() || {} : {};
                const list = dutyList(cur);
                const others = list.filter((x) => x.uid !== who.uid);
                if (others.length < list.length) return { same: true, others: others };
                const logRef = db().collection(DUTY_LOG).doc();
                tx.set(logRef, { uid: who.uid, name: me.name, start: now, end: null, day: libyaDay(now), inHours: inHours(cfg, now) });
                tx.set(dutyRef, dutyDoc(others.concat([{ uid: who.uid, name: me.name, since: now, logId: logRef.id }]), cur.rot));
                return { others: others };
            });
            if (!res.same) {
                // تبديل المناوبة: من انتهى وقته ونسي الخروج تبقى أرقامه ظاهرة للعملاء، فنذكّره لحظة دخول زميله
                for (const x of res.others) {
                    await notify(x.uid, "👥 بدأ «" + me.name + "» الخدمة معك",
                        "تظهر للعملاء أرقام كل من في الخدمة. إن انتهت مناوبتك فاضغط «إيقاف الخدمة» حتى لا يحوّل العملاء إلى رقمك.", "duty", "staff.html");
                }
                await afterDutyStart(who.uid, me.name);
            }
            return { ok: true, same: !!res.same, prevName: "", others: res.others.map((x) => x.name) };
        }

        // stop: نفسه، أو من يختاره المدير (uid). لوحة قديمة لا ترسل uid: أقدم مناوب كما تعرضه هي
        const wantUid = who.isAdmin ? String((request.data && request.data.uid) || "") : "";
        const res = await db().runTransaction(async (tx) => {
            const s = await tx.get(dutyRef);
            const cur = s.exists ? s.data() || {} : {};
            const list = dutyList(cur);
            if (!list.length) return { none: true };
            const person = list.find((x) => x.uid === (wantUid || who.uid)) || (who.isAdmin && !wantUid ? list[0] : null);
            if (!person) {
                if (who.isAdmin) return { none: true };
                throw new HttpsError("failed-precondition", "not-on-duty");
            }
            leaveDutyTx(tx, dutyRef, cur, list, person, person.uid === who.uid ? "manual" : "admin", now);
            return { ok: true };
        });
        return { ok: true, none: !!res.none };
    });

    /** مندوب بدأ: تنبيهات «لا يوجد مندوب» تنتهي، والعملاء اللي استنوا يعرفوا */
    async function afterDutyStart(uid, name) {
        const fs = db();
        await fs.collection(ALERTS).doc("nostaff").delete().catch(() => { });
        const since = nowMs() - PAY_HOLD_MS;
        const w = await fs.collection(ORDERS).where("waiting.open", "==", true).limit(100).get();
        for (const d of w.docs) {
            const o = d.data() || {};
            await d.ref.update(Object.assign({ "waiting.open": false, "waiting.servedAt": nowMs() }, o.payBy ? { payBy: nowMs() + PAY_HOLD_MS } : {}));
            if ((o.createdAt || 0) < since || o.status !== "new" || o.payTo) continue;
            await notify(o.uid, "✅ يوجد مندوب متاح الآن", "يمكنك الآن إكمال دفع طلبك " + o.ref + " من زر السلة 🛒 أسفل الشاشة.", "pay_customer", "index.html");
        }
    }

    /**
     * المندوب يغيّر رقمه في ليبيانا أو المدار من نافذة الخدمة، أو يضيف رقماً، أو يحذف رقماً زائداً (طلب المالك
     * 2026-12-25، بدل «إيقاف لليوم»). بالرقم السري لأن العملاء يحوّلون إليه، ويُسجَّل باسمه في سجل النشاط.
     * طلب ظهر فيه الرقم القديم ولم يُدفع: يبقى القديم محفوظاً فيه (payTo.old) لو حوّل العميل إليه.
     */
    const staffSetNumber = onCall(async (request) => {
        const who = await whoIs(request);
        if (!who.isStaff) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const d = request.data || {};
        const net = String(d.net || ""), remove = d.remove === true;
        const oldN = d.old ? libyanMobile(d.old) : "", newN = remove ? "" : libyanMobile(d.number);
        if (!Object.prototype.hasOwnProperty.call(NETS, net)) throw new HttpsError("invalid-argument", "bad-net");
        if ((remove ? !oldN : !newN) || (d.old && !oldN)) throw new HttpsError("invalid-argument", "bad-number");
        await checkPin(who.uid, latin(d.pin), who.name);
        const now = nowMs();
        const cfgRef = db().collection(CONFIG).doc("current");
        const name = await db().runTransaction(async (tx) => {
            const s = await tx.get(cfgRef);
            const staff = ((s.exists && (s.data() || {}).staff) || []).map((x) => Object.assign({}, x));
            const me = staff.find((x) => x.uid === who.uid);
            if (!me) throw new HttpsError("failed-precondition", "not-in-list");
            const list = (me[net] || []).slice(), i = oldN ? list.indexOf(oldN) : -1;
            if (oldN && i === -1) throw new HttpsError("failed-precondition", "changed");
            const all = (x) => (x.libyana || []).concat(x.madar || []);
            if (remove) {
                if (all(me).length <= 1) throw new HttpsError("failed-precondition", "last-number");
                list.splice(i, 1);
            } else {
                // الرقم الواحد لمندوب واحد: به يُعرف عند من وصل الرصيد
                if (staff.some((x) => x.uid !== who.uid && all(x).indexOf(newN) !== -1)) throw new HttpsError("already-exists", "taken");
                if (newN !== oldN && all(me).indexOf(newN) !== -1) throw new HttpsError("already-exists", "mine");
                if (i === -1 && list.length >= MAX_NUMBERS) throw new HttpsError("failed-precondition", "too-many");
                if (i === -1) list.push(newN); else list[i] = newN;
            }
            me[net] = list;
            me.selfAt = now;                                    // يظهر للمالك في «الأرقام والإعدادات»
            tx.update(cfgRef, { staff: staff, updatedAt: now, updatedBy: who.uid });
            if (newN) tx.set(db().collection(NUM_OFF).doc(who.uid), { off: { [newN]: 0 } }, { merge: true });
            return me.name;
        });
        await logLine("staff_number_changed", (remove ? "حذف" : oldN ? "غيّر" : "أضاف") + " «" + name + "» رقمه في " + NETS[net] + ": " +
            (remove ? oldN : oldN ? oldN + " ← " + newN : newN), { net: net, old: oldN, number: newN }, who.uid, name);
        return { ok: true };
    });

    /** المندوب يوقّف رقماً وصل حد التحويل اليومي (يرجع وحده منتصف الليل). زره أُلغي في بيتا 2.3.6؛ تبقى للنسخ الأقدم. */
    const staffNumberOff = onCall(async (request) => {
        const who = await whoIs(request);
        if (!who.isStaff) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const cfg = await readConfig();
        const me = staffEntry(cfg, who.uid);
        const n = libyanMobile(request.data && request.data.number);
        const off = !!(request.data && request.data.off);
        if (!me || !n || (me.libyana.indexOf(n) === -1 && me.madar.indexOf(n) === -1)) throw new HttpsError("invalid-argument", "bad-number");
        await db().collection(NUM_OFF).doc(who.uid).set({ off: { [n]: off ? nextLibyaMidnight(nowMs()) : 0 } }, { merge: true });
        return { ok: true };
    });

    // ------------------------------------------------------------------ العميل: صندوق الدفع

    async function loadOwnOrder(uid, refRaw) {
        const ref = String(refRaw || "").toUpperCase().replace(/[^A-Z0-9-]/g, "");
        if (!/^MZ-[A-Z0-9]{6}$/.test(ref)) throw new HttpsError("invalid-argument", "bad-ref");
        const docRef = db().collection(ORDERS).doc(ref);
        let s = await docRef.get();
        if (!s.exists) s = await db().collection(LAPSED).doc(ref).get();
        if (!s.exists || (s.data() || {}).uid !== uid) throw new HttpsError("not-found", "no-order");
        return { docRef, o: s.data() || {} };
    }
    /** الطلب، أو نسخته المخفية إن حُذف لانتهاء مهلته: { o, late: مرجع النسخة } */
    async function readOrderTx(tx, docRef) {
        const s = await tx.get(docRef);
        if (s.exists) return { o: s.data() || {}, late: null };
        const lateRef = db().collection(LAPSED).doc(docRef.id);
        const l = await tx.get(lateRef);
        return { o: l.exists ? l.data() || {} : null, late: l.exists ? lateRef : null };
    }
    /** يحدّث الطلب، ويعيده إلى مكانه أولاً إن كان محذوفاً لانتهاء مهلته */
    function saveOrderTx(tx, docRef, x, patch) {
        if (x.late) {
            const back = Object.assign({}, x.o, { restoredAt: nowMs() });
            delete back.lapsedAt;
            delete back.purgeAt;
            tx.set(docRef, back);
            tx.delete(x.late);
        }
        tx.update(docRef, patch);
    }
    /**
     * تنبيه المدير على الواتساب لطلب من صندوق الدفع: لا يُكتب وقت الطلب (createOrder)، بل حين يبدأ العميل الدفع أو
     * ينتظر مندوباً، فلا يصله شيء عن طلب متروك. مرة واحدة (box = قراءة الصندوق الصادر في المعاملة نفسها).
     */
    function alertAdminTx(tx, box, o, note) {
        if (box.exists) return;
        const now = nowMs();
        tx.set(box.ref, {
            kind: "order", ref: o.ref, text: adminAlertText(o, o.createdAt) + "\n💳 الدفع: " + note, status: "pending", tries: 0,
            createdAt: now, nextAttemptAt: now, leaseUntil: 0
        });
    }

    function publicPayTo(p) {
        if (!p) return null;
        // list: أرقام كل من في الخدمة. old: أرقام ظهرت له قبل ذلك وخرج أصحابها (قد يكون حوّل إلى أحدها).
        // libyana/madar: للنسخ القديمة من الصفحة (أول رقم في كل شبكة).
        const pub = (x) => ({ name: x.name || "", net: x.net, number: x.number });
        return {
            kind: p.kind, name: p.kind === "staff" ? p.name : "", libyana: p.libyana || null, madar: p.madar || null, number: p.number || null,
            list: payList(p).map(pub), old: (p.old || []).map(pub)
        };
    }
    const BANK_METHODS = ["onepay", "lypay"];
    /** التحويل المصرفي: اسم المصرف وصاحب الحساب من الإعدادات الحالية (يتحدث لو المدير بدّلهم) */
    async function withBank(res, method) {
        if (res.payTo && res.payTo.kind === "manager" && BANK_METHODS.indexOf(method) !== -1) {
            const mg = ((await readConfig()) || {}).manager || {};
            res.payTo.bank = mg.bank || "";
            res.payTo.holder = mg.holder || "";
        }
        // USDT: معرّف باينانس وعنوانا المحفظة من الإعدادات الحالية
        if (res.payTo && res.payTo.kind === "manager" && method === "usdt") {
            const mg = ((await readConfig()) || {}).manager || {};
            res.payTo.number = mg.usdt || "";
            res.payTo.bep20 = mg.usdtBep20 || "";
            res.payTo.trc20 = mg.usdtTrc20 || "";
        }
        return res;
    }
    function publicPay(pay) {
        const p = pay || {};
        return {
            state: p.state || "none", net: p.net || "", kind: p.kind || "",
            rejectReason: p.rejectReason || "", rejectText: p.rejectReason ? (REJECT_REASONS[p.rejectReason] || "") : ""
        };
    }

    const orderPayInfo = onCall({ timeoutSeconds: 20 }, async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        if (!(await payBoxOn())) throw new HttpsError("failed-precondition", "paybox-off");
        const uid = request.auth.uid;
        const { docRef, o } = await loadOwnOrder(uid, request.data && request.data.ref);
        const base = {
            ref: o.ref, priceNum: o.priceNum === undefined ? null : o.priceNum, priceText: o.priceText || "",
            currency: o.currency === "USD" ? "USD" : "LYD",
            method: o.method, methodLabel: o.methodLabel,
            productName: o.productName || "", duration: o.duration || "", bonusMonths: o.bonusMonths || 0,
            payBy: o.payBy || 0, now: nowMs()               // العدّاد في الصندوق بساعة السيرفر لا ساعة الجهاز
        };
        if (request.data && request.data.wa === true) return holdForWa(docRef, uid);
        // انتهت المهلة: الطلب محذوف. الأرقام التي ظهرت له ترجع معه ليقول «دفعت بالفعل» إن كان قد دفع
        if (o.lapsedAt || orderLapsed(o, nowMs())) return withBank(Object.assign(base, { available: false, reason: "lapsed", lapsed: true, held: !!(o.waAt || o.waiting), payTo: publicPayTo(o.payTo), pay: publicPay(null), status: "new" }), o.method);
        if (o.status === "cancelled") return Object.assign(base, { available: false, reason: "cancelled" });
        if (o.status === "done" || o.status === "paid") return withBank(Object.assign(base, { available: true, payTo: publicPayTo(o.payTo), pay: publicPay(o.pay), status: o.status }), o.method);
        // ما دام العميل لم يدفع (أو رُفض دفعه) نُحدّث الأرقام: تظهر له أرقام من في الخدمة الآن لا من كان فيها
        const canRefresh = (x) => {
            const s = (x.pay && x.pay.state) || "none";
            return x.status === "new" && x.payTo.kind === "staff" && (s === "none" || s === "rejected");
        };
        if (o.payTo && !canRefresh(o)) return withBank(Object.assign(base, { available: true, payTo: publicPayTo(o.payTo), pay: publicPay(o.pay), status: o.status }), o.method);

        const now = nowMs();
        const fs = db();
        const dutyRef = fs.collection(DUTY).doc("current");
        const out = await fs.runTransaction(async (tx) => {
            const [cfg, dSnap, oSnap, box] = await Promise.all([readConfig(tx), tx.get(dutyRef), tx.get(docRef), tx.get(fs.collection(OUTBOX).doc(o.ref))]);
            if (!oSnap.exists) throw new HttpsError("not-found", "no-order");
            const cur = oSnap.data() || {};
            const prev = cur.payTo || null;
            const keep = { payTo: prev, pay: cur.pay, status: cur.status, payBy: cur.payBy };
            if (prev && !canRefresh(cur)) return keep;
            // طلب انتظر مندوباً: دقائقه الخمس تبدأ الآن، حين تظهر له الأرقام
            const clock = cur.payBy && cur.waiting ? { payBy: now + PAY_WINDOW_MS } : {};
            const payBy = clock.payBy || cur.payBy;
            // لا يستطيع الدفع الآن (لا مندوب أو لا رقم): لا يُحذف بعد 5 دقائق، ويصل تنبيهه إلى المدير
            const cannotPay = (reason, note, patch) => {
                if (cur.payBy) alertAdminTx(tx, box, cur, note);
                const upd = Object.assign({}, patch || {}, cur.payBy ? { payBy: now + PAY_HOLD_MS } : {});
                if (Object.keys(upd).length) tx.update(docRef, upd);
                return { unavailable: reason, cfg: cfg };
            };
            const duty = dSnap.exists ? dSnap.data() || {} : {};
            const onDuty = dutyList(duty);
            const open = inHours(cfg, now);
            // USDT يذهب لمستلمه (المندوب إبراهيم) مباشرة، ولو لم يكن أحد في الخدمة
            const usdtTo = o.method === "usdt" && cfg && cfg.usdtUid ? staffEntry(cfg, cfg.usdtUid) : null;
            if (usdtTo) {
                if (!usdtReady(cfg)) return cannotPay("no-number", "⚠️ لا يوجد رقم متاح لهذه الطريقة، والعميل ينتظر.");
                const payTo = { kind: "manager", uid: usdtTo.uid, uids: [usdtTo.uid], name: usdtTo.name || "", number: (cfg.manager || {}).usdt || "", at: now, direct: true };
                tx.update(docRef, Object.assign({ payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() }, clock));
                return { payTo: payTo, payBy: payBy };
            }
            if (!cfg || !onDuty.length) {
                if (prev) return keep;                          // لا أحد الآن: تبقى الأرقام التي ظهرت له
                return cannotPay(open ? "no-staff" : "closed", open ? "🚨 لا مندوب في الخدمة، والعميل ينتظر ليدفع." : "🌙 خارج أوقات العمل، والعميل ينتظر ليدفع.",
                    { waiting: { open: true, reason: open ? "no-staff" : "closed", at: now } });
            }
            const uids = onDuty.map((x) => x.uid);
            if (MANAGER_METHODS.indexOf(o.method) !== -1) {
                const number = ((cfg.manager || {})[o.method] || "").trim();
                if (o.method === "usdt" ? !usdtReady(cfg) : !number) return cannotPay("no-number", "⚠️ لا يوجد رقم متاح لهذه الطريقة، والعميل ينتظر.");
                const payTo = { kind: "manager", uid: uids[0], uids: uids, name: onDuty[0].name, number: number, at: now };
                tx.update(docRef, Object.assign({ payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() }, clock));
                return { payTo: payTo, payBy: payBy };
            }
            // رصيد وكروت: أرقام كل من في الخدمة (طلب المالك 2026-12-25)
            const offSnaps = await Promise.all(uids.map((u) => tx.get(fs.collection(NUM_OFF).doc(u))));
            const offMaps = {};
            offSnaps.forEach((s, i) => { offMaps[uids[i]] = s.exists ? (s.data() || {}).off || {} : {}; });
            const rot = duty.rot || {};
            const list = payNumbers(cfg, onDuty, offMaps, rot, now);
            if (!list.length) return prev ? keep : cannotPay("no-number", "⚠️ لا يوجد رقم متاح لهذه الطريقة، والعميل ينتظر.");
            const seen = payList(prev);
            if (prev && seen.length === list.length && list.every((x) => seen.some((y) => sameNumber(x, y)))) return keep;
            const firstOf = (net) => (list.find((x) => x.net === net) || {}).number || null;
            const payTo = {
                kind: "staff", uid: list[0].uid, uids: uids, name: list[0].name, list: list,
                old: seen.concat((prev && prev.old) || []).filter((x, i, a) => !list.some((y) => sameNumber(x, y)) && a.findIndex((y) => sameNumber(x, y)) === i).slice(0, 20),
                libyana: firstOf("libyana"), madar: firstOf("madar"), at: (prev && prev.at) || now
            };
            if (prev) {
                tx.update(docRef, { payTo: payTo });
                return { payTo: payTo, pay: cur.pay, status: cur.status, payBy: payBy };
            }
            tx.update(dutyRef, { rot: { libyana: (Number(rot.libyana) || 0) + 1, madar: (Number(rot.madar) || 0) + 1 } });
            tx.update(docRef, Object.assign({ payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() }, clock));
            return { payTo: payTo, payBy: payBy };
        });

        if (out.unavailable) {
            const sup = out.cfg && out.cfg.supervisorUid;
            const day = libyaDay(now);
            if (out.unavailable === "no-number") {
                await notifyOnce("nonumber_" + day + "_" + (o.method || ""), AI_ADMIN_UID, "⚠️ لا توجد أرقام دفع",
                    "عميل حاول الدفع بطريقة «" + (o.methodLabel || o.method) + "» ولا يوجد رقم متاح لها. راجع قسم «المناوبات والدفع» في لوحة المدير.", "pay_alert", "admin-dashboard.html#duty");
            } else {
                // تنبيه واحد للمشرف لكل فترة بلا مناوب (يتصفّر أول ما يبدأ أحد الخدمة)
                const first = await notifyOnce("nostaff", sup || AI_ADMIN_UID, out.unavailable === "closed" ? "🌙 عميل يطلب خارج أوقات العمل" : "🚨 لا يوجد مندوب في الخدمة",
                    "الطلب " + o.ref + " (" + (o.productName || "") + ") ينتظر مندوباً. ابدأ الخدمة أو تواصل مع المندوب.", "pay_alert", "staff.html");
                if (first) await db().collection(ALERTS).doc("nostaff").set({ since: now, sup: sup || "" }, { merge: true });
            }
            const h = (out.cfg && out.cfg.hours) || {};
            return Object.assign(base, { available: false, reason: out.unavailable, payBy: 0, hours: { start: h.start || "", end: h.end || "" } });
        }
        return withBank(Object.assign(base, { available: true, payTo: publicPayTo(out.payTo), pay: publicPay(out.pay), status: out.status || "new", payBy: out.payBy || 0 }), o.method);
    });
    /** «الدفع عبر الواتساب»: يُكمل العميل الدفع في المحادثة، ورقم الطلب في رسالته، فيبقى يوماً ليجده المندوب */
    async function holdForWa(docRef, uid) {
        await db().runTransaction(async (tx) => {
            const x = await readOrderTx(tx, docRef);
            if (!x.o || x.o.uid !== uid) throw new HttpsError("not-found", "no-order");
            const box = await tx.get(db().collection(OUTBOX).doc(docRef.id));
            const st = (x.o.pay && x.o.pay.state) || "none";
            if (!x.o.payBy || x.o.status !== "new" || st !== "none") return;
            saveOrderTx(tx, docRef, x, { waAt: nowMs(), payBy: nowMs() + PAY_HOLD_MS });
            alertAdminTx(tx, box, x.o, "💬 اختار العميل الدفع عبر الواتساب.");
        });
        return { ok: true };
    }

    const orderMarkPaid = onCall({ timeoutSeconds: 20 }, async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        if (!(await payBoxOn())) throw new HttpsError("failed-precondition", "paybox-off");
        const uid = request.auth.uid;
        const d = request.data || {};
        const { docRef, o } = await loadOwnOrder(uid, d.ref);
        if (!o.payTo) throw new HttpsError("failed-precondition", "no-payto");
        if (o.status !== "new") throw new HttpsError("failed-precondition", "bad-status");
        const isManager = o.payTo.kind === "manager";
        let net = "", kind = "", sender = "", txn = "";
        if (!isManager) {
            net = String(d.net || "");
            kind = String(d.kind || "");
            if (["transfer", "cards"].indexOf(kind) === -1) throw new HttpsError("invalid-argument", "bad-kind");
            // الكروت تتبعت صورها لواتساب الصفحة (مش لرقم المندوب): الشبكة بس لنوع الكرت
            if (!NETS[net] || (kind === "transfer" && !paidTo(o.payTo, net, d.to))) throw new HttpsError("invalid-argument", "bad-net");
            if (kind === "transfer") {
                sender = libyanMobile(d.sender);
                if (!sender) throw new HttpsError("invalid-argument", "bad-sender");
            }
        } else {
            // طرق المدير: العميل يكتب من أين دفع (طلب المالك 2026-12-25)، ولـ USDT الشبكة أيضاً
            if (o.method === "usdt") {
                kind = String(d.kind || "");
                if (!USDT_NETS[kind]) throw new HttpsError("invalid-argument", "bad-kind");
            }
            sender = senderFor(o.method, d.sender);
            if (!sender) throw new HttpsError("invalid-argument", "bad-sender");
            txn = latin(d.txn).replace(/\s+/g, "").slice(0, 100);
            if (txn && !/^[A-Za-z0-9_\-./]{3,100}$/.test(txn)) throw new HttpsError("invalid-argument", "bad-txn");
        }
        const now = nowMs();
        const fs = db();
        const [flagSnap, dutySnap] = await Promise.all([fs.collection(FLAGS).doc(uid).get(), fs.collection(DUTY).doc("current").get()]);
        const onNow = dutyList(dutySnap.exists ? dutySnap.data() : null).map((x) => x.uid);
        const paid = await fs.runTransaction(async (tx) => {
            // دفع ثم ضغط «دفعت» بعد انتهاء المهلة: يعود طلبه «قيد التحقق» (المبلغ وصل فعلاً أو يتحقق منه المندوب)
            const x = await readOrderTx(tx, docRef);
            if (!x.o || x.o.uid !== uid) throw new HttpsError("not-found", "no-order");
            const box = await tx.get(fs.collection(OUTBOX).doc(docRef.id));
            const cur = x.o;
            const st = (cur.pay && cur.pay.state) || "none";
            if (cur.status !== "new") throw new HttpsError("failed-precondition", "bad-status");
            if (st === "verifying") return { same: true };     // ضغطتين: نفس الحالة، ولا تنبيه ثانٍ
            if (st !== "none" && st !== "rejected") throw new HttpsError("failed-precondition", "bad-state");
            const rounds = ((cur.pay && cur.pay.rounds) || 0) + 1;
            if (rounds > MARK_PAID_MAX) throw new HttpsError("resource-exhausted", "too-many");
            // الرصيد عند صاحب الرقم الذي حُوّل إليه؛ الكروت وطرق المدير لكل من في الخدمة الآن (USDT لمستلمه)
            let payTo = cur.payTo || {};
            if (kind === "transfer") {
                const to = paidTo(payTo, net, d.to);
                if (!to) throw new HttpsError("invalid-argument", "bad-net");
                payTo = Object.assign({}, payTo, { uid: to.uid, uids: [to.uid], name: to.name, [net]: to.number });
            } else if (!payTo.direct) {
                const uids = onNow.length ? onNow : (payTo.uids || [payTo.uid]).filter(Boolean);
                payTo = Object.assign({}, payTo, { uid: uids[0] || "", uids: uids });
            }
            if (txn) {
                const tRef = txnRef(o.method, txn);
                const t = await tx.get(tRef);
                if (t.exists && (t.data() || {}).ref !== o.ref) throw new HttpsError("already-exists", "txn-used");
                tx.set(tRef, { ref: o.ref, uid: uid, at: now });
            }
            saveOrderTx(tx, docRef, x, {
                payTo: payTo, payBy: FieldValue.delete(),
                pay: {
                    state: "verifying", net: net, kind: kind, sender: sender, txn: txn, at: now, rounds: rounds,
                    warn: flagSnap.exists ? (flagSnap.data() || {}).count || 1 : 0
                }
            });
            alertAdminTx(tx, box, cur, "✅ ضغط العميل «دفعت»، والطلب قيد التحقق.");
            return { payTo: payTo };
        });
        if (paid.same) return { ok: true };

        // تنبيه فوري: صاحب الرقم (أو كل من في الخدمة في الكروت وطرق المدير) + المشرف
        const cfg = await readConfig();
        const what = isManager ? (o.methodLabel || o.method) + (USDT_NETS[kind] ? " — " + USDT_NETS[kind] : "") : (NETS[net] + " — " + (kind === "cards" ? "كروت" : "تحويل رصيد"));
        const msg = "📦 " + (o.productName || "") + " — " + (o.duration || "") + "\n💵 " + money(o) +
            "\n💳 " + what + (sender ? (isManager ? " — " + (SENDER_LABEL[o.method] || "المرسل") + " " : " من الرقم ") + maskTail(sender) : "") + (txn ? " — رقم العملية " + maskTail(txn) : "") +
            (flagSnap.exists ? "\n⚠️ هذا العميل رفع إثباتاً غير صحيح سابقاً" : "") +
            "\nتصل الصورة إلى واتساب الصفحة.";
        for (const t of payTargets({ payTo: paid.payTo }, cfg)) await notify(t, "💳 عميل دفع — " + o.ref, msg, "pay_alert", "staff.html#payorders");
        return { ok: true };
    });
    /** الرقم الذي حوّل إليه العميل، من الأرقام التي ظهرت له. نسخة قديمة لا ترسل to: الرقم الوحيد الذي رأته في الشبكة */
    function paidTo(p, net, to) {
        const n = to === undefined || to === null || to === "" ? (p || {})[net] : libyanMobile(to);
        return (n && payList(p).concat((p && p.old) || []).find((x) => x.net === net && x.number === n)) || null;
    }
    /** حجز رقم العملية (يمنع استعماله في طلبين) */
    function txnRef(method, txn) { return db().collection(TXN).doc((method + "_" + txn).replace(/[/]/g, "_").slice(0, 120)); }

    // ------------------------------------------------------------------ المندوب: ماسكه / تأكيد / رفض

    const orderStaffAction = onCall({ timeoutSeconds: 20 }, async (request) => {
        const who = await whoIs(request);
        if (!who.isStaff && !who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const d = request.data || {};
        const ref = String(d.ref || "").toUpperCase();
        if (!/^MZ-[A-Z0-9]{6}$/.test(ref)) throw new HttpsError("invalid-argument", "bad-ref");
        const action = String(d.action || "");
        if (["claim", "release", "confirm", "reject"].indexOf(action) === -1) throw new HttpsError("invalid-argument", "bad-action");
        const cfg = await readConfig();
        const myName = (staffEntry(cfg, who.uid) || {}).name || who.name || (who.isAdmin ? "المدير" : "مندوب");
        const fs = db();
        const docRef = fs.collection(ORDERS).doc(ref);
        const now = nowMs();
        let how = "", viaUid = "", viaName = "", reason = "";
        if (action === "confirm") {
            how = String(d.how || "");
            if (!CONFIRM_HOW[how]) throw new HttpsError("invalid-argument", "bad-how");
            if (how === "owner") {
                viaUid = String(d.viaUid || "");
                const via = staffEntry(cfg, viaUid);
                if (!via) throw new HttpsError("invalid-argument", "bad-via");
                viaName = via.name;
            }
        }
        if (action === "reject") {
            reason = String(d.reason || "");
            if (!REJECT_REASONS[reason]) throw new HttpsError("invalid-argument", "bad-reason");
        }

        const result = await fs.runTransaction(async (tx) => {
            const s = await tx.get(docRef);
            if (!s.exists) throw new HttpsError("not-found", "no-order");
            const o = s.data() || {};
            const pay = Object.assign({}, o.pay || {});
            const claimedByOther = pay.claimBy && pay.claimBy !== who.uid && (pay.claimAt || 0) > now - CLAIM_MS;
            if (action === "claim") {
                // الطلب الملغى (حذفه العميل أو المدير) يبقى فيه pay.state كما كان
                if (pay.state !== "verifying" || o.status !== "new") throw new HttpsError("failed-precondition", "bad-state");
                if (claimedByOther) throw new HttpsError("already-exists", "claimed", { by: pay.claimName || "" });
                tx.update(docRef, { "pay.claimBy": who.uid, "pay.claimName": myName, "pay.claimAt": now });
                return { o };
            }
            if (action === "release") {
                if (pay.claimBy !== who.uid && !who.isAdmin) throw new HttpsError("failed-precondition", "not-yours");
                tx.update(docRef, { "pay.claimBy": FieldValue.delete(), "pay.claimName": FieldValue.delete(), "pay.claimAt": FieldValue.delete() });
                return { o };
            }
            if (pay.state !== "verifying") throw new HttpsError("failed-precondition", "bad-state");
            if (o.status !== "new") throw new HttpsError("failed-precondition", "bad-status");
            if (claimedByOther && !who.isAdmin) throw new HttpsError("already-exists", "claimed", { by: pay.claimName || "" });
            if (action === "confirm") {
                tx.update(docRef, {
                    status: "paid", updatedAt: now, updatedBy: who.uid,
                    "pay.state": "confirmed", "pay.confirmBy": who.uid, "pay.confirmName": myName, "pay.confirmHow": how,
                    "pay.confirmViaUid": viaUid, "pay.confirmViaName": viaName, "pay.confirmAt": now,
                    "pay.claimBy": FieldValue.delete(), "pay.claimName": FieldValue.delete(), "pay.claimAt": FieldValue.delete()
                });
                return { o };
            }
            // reject
            tx.update(docRef, {
                "pay.state": "rejected", "pay.rejectReason": reason, "pay.rejectBy": who.uid, "pay.rejectName": myName, "pay.rejectAt": now,
                "pay.claimBy": FieldValue.delete(), "pay.claimName": FieldValue.delete(), "pay.claimAt": FieldValue.delete()
            });
            if (reason === "fake") tx.set(fs.collection(FLAGS).doc(o.uid), { count: FieldValue.increment(1), lastRef: ref, lastAt: now }, { merge: true });
            return { o };
        });

        const o = result.o;
        if (action === "confirm") {
            await notify(o.uid, "✅ تم تأكيد دفع طلبك " + ref, "استلمنا قيمة طلبك، وسيصلك المنتج على الواتساب.", "pay_customer", "index.html");
            if (how === "manager") {
                await notify(AI_ADMIN_UID, "ℹ️ تأكيد دفع بالاتصال بك — " + ref,
                    "«" + myName + "» أكد دفع " + (o.priceNum != null ? money(o) : "") + " بطريقة «" + (o.methodLabel || "") + "» بعد الاتصال بك.", "pay_alert", "admin-dashboard.html#orders");
            }
        } else if (action === "reject") {
            await notify(o.uid, "⚠️ تعذّر تأكيد دفع طلبك " + ref, "السبب: " + REJECT_REASONS[reason] + ". اضغط زر السلة 🛒 أسفل الشاشة لإعادة المحاولة، أو تواصل معنا عبر الواتساب.", "pay_customer", "index.html");
        }
        return { ok: true };
    });

    // ------------------------------------------------------------------ نسخة المناديب من الطلبات (FEED)

    function feedPayTo(p) {
        if (!p) return null;
        const out = Object.assign({}, p, { uids: Array.isArray(p.uids) && p.uids.length ? p.uids : [p.uid].filter(Boolean) });
        delete out.list;
        delete out.old;
        return out;
    }
    function feedDoc(o) {
        const cust = o.customer || {};
        return {
            ref: o.ref, uid: o.uid, status: o.status, productId: o.productId || "", productName: o.productName || "",
            duration: o.duration || "", bonusMonths: o.bonusMonths || 0, planKey: o.planKey || "",
            priceNum: o.priceNum === undefined ? null : o.priceNum, priceText: o.priceText || "",
            currency: o.currency === "USD" ? "USD" : "LYD",
            method: o.method || "", methodLabel: o.methodLabel || "",
            saleMethod: o.method === "cards" ? (o.pay && o.pay.net === "madar" ? "المدار" : "ليبيانا") : (SALE_METHOD[o.method] || ""),
            customerName: String(cust.name || "").split(" ")[0],
            // بلا قائمة الأرقام التي ظهرت للعميل: يهم المندوب من دُفع له (uid)، ومن يعنيه الطلب (uids)
            payTo: feedPayTo(o.payTo),
            pay: o.pay || null,
            createdAt: o.createdAt || 0,
            updatedAt: nowMs()
        };
    }

    // كل كتابة على طلب: الطلبات اللي فيها شغل للمناديب (دفعت / تأكد ولسه ما تربطش بمبيعة) تبان لهم، والباقي يختفي
    const payFeedSync = onDocumentWritten({ document: ORDERS + "/{ref}" }, async (event) => {
        const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
        const feedRef = db().collection(FEED).doc(event.params.ref);
        const st = after && after.pay && after.pay.state;
        const keep = after && after.status !== "done" && after.status !== "cancelled" && (st === "verifying" || st === "confirmed");
        if (keep) await feedRef.set(feedDoc(after));
        else await feedRef.delete().catch(() => { });
    });

    // ------------------------------------------------------------------ مبيعة خارج الخدمة (للمدير، بدون لمس المبيعة)

    const saleDutyMark = onDocumentCreated({ document: "transactions/{id}" }, async (event) => {
        const t = event.data ? event.data.data() : null;
        if (!t || t.type !== "sale" || !t.staffId) return;
        const fs = db();
        const [dSnap, cfg] = await Promise.all([fs.collection(DUTY).doc("current").get(), readConfig()]);
        if (!cfg) return;                                       // النظام لسه ما تفعّلش
        const list = dutyList(dSnap.exists ? dSnap.data() : null);
        const onDuty = list.some((x) => x.uid === t.staffId);
        const exempt = cfg.supervisorUid === t.staffId || (t.method === "USDT" && !!cfg.usdtUid && cfg.usdtUid === t.staffId);
        await fs.collection(SALE_DUTY).doc(event.params.id).set({
            staffId: t.staffId, onDuty: onDuty, exempt: exempt, dutyUid: list.length ? list[0].uid : "", dutyName: dutyNames(list),
            at: nowMs(), day: libyaDay(nowMs())
        });
    });

    // ------------------------------------------------------------------ المراقب

    /**
     * كل دقيقة: طلب انتهت مهلته ولم يُدفع يُحذف مع تنبيهه (لا يبقى في حساب العميل ولا عند المدير). شاشات العميل
     * والمدير تخفيه لحظة انتهاء المهلة، وهذا يمسحه خلال دقيقة.
     */
    async function lapseTick() {
        const fs = db();
        const now = nowMs();
        const due = await fs.collection(ORDERS).where("payBy", "<=", now).limit(100).get();
        if (due.empty) return 0;
        const boxOn = await payBoxOn();
        let gone = 0;
        for (const d of due.docs) {
            const removed = await fs.runTransaction(async (tx) => {
                const s = await tx.get(d.ref);
                const box = await tx.get(fs.collection(OUTBOX).doc(d.id));
                const o = s.exists ? s.data() || {} : {};
                if (!o.payBy || o.payBy > now) return false;    // دُفع أو تمدّدت مهلته بعد الاستعلام
                // دُفع أو أُلغي أو رُبط بمبيعة، أو كتب عليه المدير ملاحظة، أو أُوقف صندوق الدفع أثناء المهلة
                // (يُكمل العميل عبر الواتساب ورقم الطلب في رسالته): يبقى بلا مهلة
                if (!orderLapsed(o, now) || o.saleId || o.adminNote || !boxOn) {
                    tx.update(d.ref, { payBy: FieldValue.delete() });
                    if (!boxOn && o.status === "new") alertAdminTx(tx, box, o, "صندوق الدفع متوقف، ويُكمل العميل عبر الواتساب.");
                    return false;
                }
                // النسخة المخفية لمن ظهرت له أرقام الدفع فقط (قد يكون حوّل إليها)
                if (o.payTo) tx.set(fs.collection(LAPSED).doc(d.id), Object.assign({}, o, { lapsedAt: now, purgeAt: now + LAPSED_KEEP_MS }));
                tx.delete(d.ref);
                if (box.exists) tx.delete(box.ref);
                return true;
            });
            if (removed) gone++;
        }
        return gone;
    }

    async function watchTick() {
        const fs = db();
        const now = nowMs();
        const cfg = await readConfig();
        if (!cfg) return { skipped: true };
        const sup = cfg.supervisorUid || "";
        const stats = { released: 0, escSup: 0, escAdmin: 0, expired: 0, autoOff: 0 };

        // 1) «دفعت» بلا ماسك: المشرف بعد 10 د والمدير بعد 20 د؛ ماسك قديم يتحرر
        const feed = await fs.collection(FEED).where("pay.state", "==", "verifying").limit(200).get();
        for (const f of feed.docs) {
            const x = f.data() || {};
            const p = x.pay || {};
            const ref = x.ref || f.id;
            if (p.claimBy && (p.claimAt || 0) <= now - CLAIM_MS) {
                await fs.collection(ORDERS).doc(ref).update({ "pay.claimBy": FieldValue.delete(), "pay.claimName": FieldValue.delete(), "pay.claimAt": FieldValue.delete() }).catch(() => { });
                stats.released++;
                continue;
            }
            if (p.claimBy) continue;
            const age = now - (p.at || now);
            if (age >= ESC_ADMIN_MS && await notifyOnce("esc2_" + ref + "_" + (p.rounds || 1), AI_ADMIN_UID, "⏰ دفع ينتظر منذ 20 دقيقة — " + ref,
                "ضغط عميل «دفعت» ولم يتولَّ أحدٌ طلبه بعد.", "pay_alert", "staff.html#payorders")) stats.escAdmin++;
            else if (age >= ESC_SUP_MS && sup && await notifyOnce("esc1_" + ref + "_" + (p.rounds || 1), sup, "⏰ دفع ينتظر منذ 10 دقائق — " + ref,
                "ضغط عميل «دفعت» ولم يتولَّ أحدٌ طلبه بعد.", "pay_alert", "staff.html#payorders")) stats.escSup++;
        }

        // 2) لا مناوب داخل الساعات: المدير بعد 10 د من تنبيه المشرف
        const dSnap = await fs.collection(DUTY).doc("current").get();
        const onDuty = dutyList(dSnap.exists ? dSnap.data() : null);
        const ns = await fs.collection(ALERTS).doc("nostaff").get();
        if (!onDuty.length && ns.exists && (ns.data() || {}).since && now - ns.data().since >= NOSTAFF_ADMIN_MS) {
            await notifyOnce("nostaff_admin_" + ns.data().since, AI_ADMIN_UID, "🚨 لا يوجد مندوب منذ 10 دقائق",
                "عملاء ينتظرون الدفع ولا أحد في الخدمة.", "pay_alert", "admin-dashboard.html#duty");
        }

        // 3) مناوب ما بدأش مناوبته بعد ربع ساعة من موعدها (حسب الجدول)
        const nowMin = libyaMinutes(now);
        for (let i = 0; i < (cfg.shifts || []).length; i++) {
            const sh = cfg.shifts[i];
            const st = hm(sh.start);
            if (st === null || !(sh.uids || []).length) continue;
            const late = (nowMin - st + 1440) % 1440;
            if (late * 60000 < SHIFT_LATE_MS || late * 60000 > SHIFT_LATE_MS + 30 * 60000) continue;
            if (onDuty.length) continue;                        // فيه مناوب (هو أو بديله)
            const names = sh.uids.map((u) => (staffEntry(cfg, u) || {}).name || "").filter(Boolean).join(" أو ");
            await notifyOnce("late_" + libyaDay(now) + "_" + i, sup || AI_ADMIN_UID, "⏰ المناوبة لم تبدأ",
                "مناوبة " + sh.start + " (" + names + ") لم يبدأها أحد بعد ربع ساعة.", "pay_alert", "staff.html");
        }

        // 4) خروج تلقائي (كل مندوب وحده): بعد نهاية الساعات بربع ساعة لمن بدأ داخل الساعات ونسي. اللي بدأ
        //    عمداً بعد النهاية (مثلاً 3 الصبح) يبقى، إلا لو طوّل أكثر من 14 ساعة (نسي أكيد).
        const endMin = hm(cfg.hours && cfg.hours.end), startMin = hm(cfg.hours && cfg.hours.start);
        for (const x of onDuty) {
            if (!x.since || endMin === null) continue;
            const pastEnd = (nowMin - endMin + 1440) % 1440;
            const forgotAfterHours = !inHours(cfg, now) && pastEnd >= AUTO_OFF_GRACE_MIN && inRange(libyaMinutes(x.since), startMin, endMin);
            const tooLong = now - x.since > 14 * 3600 * 1000;
            if (!forgotAfterHours && !tooLong) continue;
            const ended = await fs.runTransaction(async (tx) => {
                const s = await tx.get(fs.collection(DUTY).doc("current"));
                const cur = s.data() || {};
                const list = dutyList(cur);
                const person = list.find((y) => y.uid === x.uid && y.since === x.since);
                if (!person) return false;
                leaveDutyTx(tx, s.ref, cur, list, person, "auto", now);
                return true;
            });
            if (ended) {
                await notify(x.uid, "🌙 تم إيقاف خدمتك تلقائياً", "انتهت ساعات العمل ولم تضغط «إيقاف الخدمة».", "duty", "staff.html");
                stats.autoOff++;
            }
        }

        // 5) طلب من صفحة قديمة (بلا مهلة 5 دقائق) لم يُدفع خلال 24 ساعة: تنتهي مهلته الآن ويحذفه lapseTick
        for (const st of ["none", "expired"]) {
            const stale = await fs.collection(ORDERS).where("status", "==", "new").where("pay.state", "==", st).limit(200).get();
            for (const d of stale.docs) {
                const o = d.data() || {};
                if (o.payBy || ((o.payTo && o.payTo.at) || o.createdAt || now) > now - PAY_HOLD_MS) continue;
                await d.ref.update({ payBy: now });
                stats.expired++;
            }
        }

        // 6) تنظيف مفاتيح التنبيهات القديمة، والنسخ المخفية بعد يوم
        for (const coll of [ALERTS, LAPSED]) {
            const old = await fs.collection(coll).where("purgeAt", "<=", now).limit(200).get();
            if (!old.empty) { const b = fs.batch(); old.docs.forEach((x) => b.delete(x.ref)); await b.commit(); }
        }
        return stats;
    }

    // ------------------------------------------------------------------ مسح / إلغاء طلب
    // الزبون: طلب في مهلته لم يضغط فيه «دفعت» (أو رجع ليختار طريقة أخرى) يُحذف بلا أثر، مثل ما تنتهي مهلته.
    //         دفعه مرفوض، أو اختار الواتساب، أو طلب قديم بلا مهلة: يُلغى ويختفي من سلته. تم أو ملغى: يختفي فقط.
    //         «دفعت» قيد التحقق: يحذفه إن أقرّ بأنه لم يدفع (notPaid)، ويصل تنبيه لمن كان يتحقق منه.
    //         مدفوع (تأكد دفعه): لا (الفلوس لازم تتتبع) — يتواصل معانا.
    // المندوب: يلغي طلب ما فيهوش دفع (العميل طلب منه)، والعميل يوصله إشعار.
    // المدير: يلغي أي طلب مش مربوط بمبيعة، أو يحذفه نهائياً (hard).
    const UNPAID = ["none", "rejected", "expired"];
    const orderRemove = onCall({ timeoutSeconds: 20 }, async (request) => {
        const who = await whoIs(request);
        const d = request.data || {};
        const ref = String(d.ref || "").toUpperCase();
        if (!/^MZ-[A-Z0-9]{6}$/.test(ref)) throw new HttpsError("invalid-argument", "bad-ref");
        const hard = d.hard === true;
        const cfg = await readConfig();
        const myName = (staffEntry(cfg, who.uid) || {}).name || who.name || (who.isAdmin ? "المدير" : "مندوب");
        const docRef = db().collection(ORDERS).doc(ref);
        const now = nowMs();
        const res = await db().runTransaction(async (tx) => {
            const boxRef = db().collection(OUTBOX).doc(ref);
            const s = await tx.get(docRef);
            if (!s.exists) throw new HttpsError("not-found", "no-order");
            const o = s.data() || {};
            const st = (o.pay && o.pay.state) || "none";
            const unpaid = o.status === "new" && UNPAID.indexOf(st) !== -1;
            const own = !!o.uid && o.uid === who.uid;
            // رقم العملية المحجوز لطلب لم يتأكد دفعه يتحرر بإلغائه (ليستعمله العميل في طلب جديد)
            const tRef = o.pay && o.pay.txn && st !== "confirmed" ? txnRef(o.method, o.pay.txn) : null;
            const tSnap = tRef ? await tx.get(tRef) : null;
            const freeTxn = () => { if (tSnap && tSnap.exists && (tSnap.data() || {}).ref === ref) tx.delete(tRef); };
            const cancel = (by, extra) => Object.assign({
                status: "cancelled", cancelledBy: by, cancelledByUid: who.uid, cancelledByName: by === "customer" ? "" : myName,
                cancelledAt: now, updatedAt: now, updatedBy: who.uid
            }, extra || {});
            if (hard) {
                if (!who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمدير فقط.");
                if (o.saleId) throw new HttpsError("failed-precondition", "linked");
                freeTxn();
                tx.delete(docRef);
                tx.delete(boxRef);
                return { o, deleted: true };
            }
            if (own && !(who.isAdmin && d.asAdmin === true)) {
                if (o.status === "done" || o.status === "cancelled") {
                    tx.update(docRef, { hiddenForCustomer: true, hiddenAt: now });
                    return { o, hidden: true };
                }
                // «قيد التحقق» (طلب المالك 2026-12-25: عميل كان يجرّب الموقع بلا نية شراء): يحذفه العميل بعد أن
                // يقرّ بأنه لم يدفع (notPaid). بلا الإقرار (نسخة قديمة أو صفحة لم تتحدث) نرفض حتى لا يضيع دفع حقيقي.
                const saysNotPaid = o.status === "new" && st === "verifying" && d.notPaid === true;
                if (!unpaid && !saysNotPaid) throw new HttpsError("failed-precondition", st === "verifying" ? "verifying" : "paid");
                if (unpaid && st === "none" && o.payBy && !o.waAt && !o.saleId) {
                    tx.delete(docRef);
                    tx.delete(boxRef);
                    // رجع ليختار طريقة أخرى: لا ينتظر مهلة الـ15 ثانية بين طلبين (الحد اليومي يبقى)
                    tx.set(db().collection(USAGE).doc(who.uid), { uid: who.uid, lastAt: 0 }, { merge: true });
                    return { o, cancelled: true, hidden: true, deleted: true };
                }
                freeTxn();
                tx.update(docRef, cancel("customer", Object.assign({ hiddenForCustomer: true, hiddenAt: now },
                    saysNotPaid ? { cancelReason: "قال العميل إنه لم يدفع", cancelPayState: "verifying" } : {})));
                return { o, cancelled: true, hidden: true, tellStaff: saysNotPaid };
            }
            if (who.isAdmin) {
                if (o.saleId) throw new HttpsError("failed-precondition", "linked");
                if (o.status === "cancelled") return { o, same: true };
                freeTxn();
                tx.update(docRef, cancel("admin"));
                return { o, cancelled: true, tell: true };
            }
            if (who.isStaff) {
                if (o.saleId) throw new HttpsError("failed-precondition", "linked");
                if (unpaid) {
                    freeTxn();
                    tx.update(docRef, cancel("staff"));
                    return { o, cancelled: true, tell: true };
                }
                // طلب ضغط فيه العميل «دفعت» أو تأكد دفعه (طلب المالك 2026-12-25: أخطاء يتفق عليها المناديب شفهياً):
                // يُلغى بسبب إجباري، ويبقى عند المدير في «طلبات الموقع» مع الاسم والسبب، بلا إشعار له (طلبه في
                // اليوم نفسه). لا يُبلَّغ العميل هنا: قد يكون استلم خدمته بمبيعة أخرى.
                if (o.status === "done" || o.status === "cancelled") throw new HttpsError("failed-precondition", "not-unpaid");
                const reason = line(d.reason, 200);
                if (reason.length < 3) throw new HttpsError("failed-precondition", "need-reason");
                freeTxn();
                tx.update(docRef, cancel("staff", { cancelReason: reason, cancelPayState: st }));
                return { o, cancelled: true };
            }
            throw new HttpsError("permission-denied", "not-yours");
        });
        if (res.tell && res.o.uid) {
            await notify(res.o.uid, "تم إلغاء طلبك " + ref, "أُلغي طلبك «" + (res.o.productName || "") + "». إن كان هذا خطأ فتواصل معنا عبر الواتساب.", "pay_customer", "index.html");
        }
        if (res.tellStaff) {
            for (const t of payTargets(res.o, cfg)) {
                await notify(t, "🗑️ حذف العميل طلبه — " + ref,
                    "📦 " + (res.o.productName || "") + " — " + money(res.o) + "\nكان قد ضغط «دفعت»، ثم قال إنه لم يدفع وحذف الطلب. لا تتابعه، إلا إن وصل المبلغ فعلاً فأبلغ المدير.",
                    "pay_alert", "staff.html#payorders");
            }
        }
        return { ok: true, deleted: !!res.deleted, hidden: !!res.hidden, cancelled: !!res.cancelled };
    });

    // كل دقيقة لمهلة الدفع، وبقية المراقبة كل 5 دقائق كما كانت
    const payWatch = onSchedule({ schedule: "every 1 minutes", timeZone: "Africa/Tripoli", timeoutSeconds: 120 }, async (event) => {
        const lapsed = await lapseTick();
        const minute = Math.floor((Date.parse((event && event.scheduleTime) || "") || Date.now()) / 60000);
        if (minute % 5 === 0) logger.info("payWatch", Object.assign({ lapsed: lapsed }, await watchTick()));
        else if (lapsed) logger.info("payWatch", { lapsed: lapsed });
    });

    return {
        functions: {
            payConfigSave, adminSetStaffPin, staffChangePin, staffDuty, staffSetNumber, staffNumberOff,
            orderPayInfo, orderMarkPaid, orderStaffAction, orderRemove, payFeedSync, saleDutyMark, payWatch
        },
        _test: { senderFor, money, DEFAULT_WALLETS, DEFAULT_BANK, lapseTick, libyaMinutes, nextLibyaMidnight, hm, inRange, inHours, libyanMobile, normalizeConfig, dutyList, dutyDoc, payNumbers, payList, hashPin, watchTick, feedDoc, REJECT_REASONS, CONFIRM_HOW }
    };
};
