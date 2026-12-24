"use strict";
/**
 * الدفع اليدوي والمناوبات (ورقة التصميم المتفق عليها مع المالك 2026-12-24).
 *
 * - لا شركة دفع: العميل يحوّل لرقم المناوب (ليبيانا/المدار) أو لأرقام المدير (سداد، وان باي، لي باي، USDT)،
 *   والمندوب يتأكد بعينه ثم يؤكد في النظام.
 * - مناوب واحد في كل لحظة (duty/current). البدء بالرقم السري (PIN) يُتحقق منه هنا فقط.
 * - الطلب يحفظ من طلع رقمه للعميل (payTo) ولا يتغير بعدها: الفلوس في هاتف ذلك المندوب.
 * - الحالة الأصلية للطلب (new/paid/done/cancelled) وقواعد ربط المبيعة لا تتغير؛ حالة الدفع في حقل pay.
 * - لا كتابة على transactions أبداً (onTransactionWritten القديمة تحسب الأرصدة من كل كتابة).
 * كل هذا خلف systemSettings/orders.payBox (مطفي = الطريقة الحالية كما هي).
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

const CONFIG = "pay_config";            // current: الأرقام والمناوبات والساعات (المدير يقرأ، الكتابة من هنا فقط)
const PINS = "staff_pins";              // {uid}: الرقم السري مشفّراً (لا وصول من الأجهزة)
const DUTY = "duty";                    // current: المناوب الحالي (المناديب والمدير يقرؤون)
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
const PAY_EXPIRE_MS = 24 * 3600 * 1000;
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
            libyana: cleanNumberList(s.libyana, 5),
            madar: cleanNumberList(s.madar, 5)
        });
    });
    const supervisorUid = String(r.supervisorUid || "");
    if (supervisorUid && !seen[supervisorUid]) bad("المشرف لازم يكون من قائمة المناديب");
    const mg = r.manager || {};
    const manager = {
        sadad: line(latin(mg.sadad), 40),
        onepay: line(latin(mg.onepay), 40),
        lypay: line(latin(mg.lypay), 40),
        usdt: line(mg.usdt, 80)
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
        staff: staff,
        manager: manager,
        shifts: shifts
    };
}

/** يختار رقماً من القائمة بالتقليب (بدون الموقّف) */
function pickNumber(list, offMap, counter, now) {
    const active = (list || []).filter((n) => !((offMap || {})[n] > now));
    if (!active.length) return null;
    return active[Math.abs(Number(counter) || 0) % active.length];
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
        return s.exists ? (s.data() || {}) : null;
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
        await db().collection(CONFIG).doc("current").set(Object.assign({}, cfg, { updatedAt: nowMs(), updatedBy: who.uid }));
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
                "حساب المندوب «" + staffName + "» أدخل الرقم السري خطأ " + PIN_MAX_FAILS + " مرات، وتم قفل زر الخدمة 15 دقيقة.", "pay_alert", "admin-dashboard.html");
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

    async function endDutyTx(tx, cur, reason, takenBy, now) {
        if (cur.logId) {
            tx.set(db().collection(DUTY_LOG).doc(cur.logId), {
                end: now, endReason: reason, takenByUid: takenBy ? takenBy.uid : "", takenByName: takenBy ? takenBy.name : ""
            }, { merge: true });
        }
    }

    /** الطلبات المدفوعة على أرقام مندوب ولسه ما تكمّلتش (تنبيه قبل إيقاف الخدمة) */
    async function openOnNumbersOf(uid) {
        const s = await db().collection(FEED).where("payTo.uid", "==", uid).limit(50).get();
        return s.docs.map((d) => d.data() || {}).filter((f) => f.pay && (f.pay.state === "verifying" || f.pay.state === "confirmed")).length;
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
            const [cur, pinSnap, offSnap, open] = await Promise.all([
                dutyRef.get(), db().collection(PINS).doc(who.uid).get(),
                db().collection(NUM_OFF).doc(who.uid).get(), me ? openOnNumbersOf(who.uid) : 0
            ]);
            const c = cur.exists ? cur.data() || {} : {};
            const off = offSnap.exists ? (offSnap.data() || {}).off || {} : {};
            return {
                enabled: !!cfg, canServe: !!me, hasPin: pinSnap.exists,
                isSupervisor: !!cfg && cfg.supervisorUid === who.uid,
                onDuty: c.uid ? { uid: c.uid, name: c.name, since: c.since } : null,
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
            const prev = await db().runTransaction(async (tx) => {
                const s = await tx.get(dutyRef);
                const cur = s.exists ? s.data() || {} : {};
                if (cur.uid === who.uid) return { same: true };
                if (cur.uid) await endDutyTx(tx, cur, "takeover", { uid: who.uid, name: me.name }, now);
                const logRef = db().collection(DUTY_LOG).doc();
                tx.set(logRef, { uid: who.uid, name: me.name, start: now, end: null, day: libyaDay(now), inHours: inHours(cfg, now) });
                tx.set(dutyRef, { uid: who.uid, name: me.name, since: now, logId: logRef.id, rot: cur.rot || {} });
                return { prevUid: cur.uid || "", prevName: cur.name || "" };
            });
            if (prev.prevUid) {
                await notify(prev.prevUid, "🔄 تم استلام الخدمة منك", "«" + me.name + "» بدأ الخدمة الآن، وتم إيقاف خدمتك تلقائياً.", "duty", "staff.html");
            }
            if (!prev.same) await afterDutyStart(who.uid, me.name);
            return { ok: true, same: !!prev.same, prevName: prev.prevName || "" };
        }

        // stop
        const res = await db().runTransaction(async (tx) => {
            const s = await tx.get(dutyRef);
            const cur = s.exists ? s.data() || {} : {};
            if (!cur.uid) return { none: true };
            if (cur.uid !== who.uid && !who.isAdmin) throw new HttpsError("failed-precondition", "not-on-duty");
            await endDutyTx(tx, cur, cur.uid === who.uid ? "manual" : "admin", null, now);
            tx.set(dutyRef, { uid: "", name: "", since: 0, logId: "", lastUid: cur.uid, lastName: cur.name || "", lastEnd: now, rot: cur.rot || {} });
            return { ok: true };
        });
        return { ok: true, none: !!res.none };
    });

    /** مندوب بدأ: تنبيهات «لا يوجد مندوب» تنتهي، والعملاء اللي استنوا يعرفوا */
    async function afterDutyStart(uid, name) {
        const fs = db();
        await fs.collection(ALERTS).doc("nostaff").delete().catch(() => { });
        const since = nowMs() - PAY_EXPIRE_MS;
        const w = await fs.collection(ORDERS).where("waiting.open", "==", true).limit(100).get();
        for (const d of w.docs) {
            const o = d.data() || {};
            await d.ref.update({ "waiting.open": false, "waiting.servedAt": nowMs() });
            if ((o.createdAt || 0) < since || o.status !== "new" || o.payTo) continue;
            await notify(o.uid, "✅ يوجد مندوب متاح الآن", "يمكنك الآن إكمال دفع طلبك " + o.ref + " من «طلباتي» في حسابك.", "pay_customer", "index.html");
        }
    }

    /** المندوب يوقّف رقماً وصل حد التحويل اليومي (يرجع وحده منتصف الليل) */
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
        const s = await docRef.get();
        if (!s.exists || (s.data() || {}).uid !== uid) throw new HttpsError("not-found", "no-order");
        return { docRef, o: s.data() || {} };
    }

    function publicPayTo(p) {
        if (!p) return null;
        return { kind: p.kind, name: p.kind === "staff" ? p.name : "", libyana: p.libyana || null, madar: p.madar || null, number: p.number || null };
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
            method: o.method, methodLabel: o.methodLabel,
            productName: o.productName || "", duration: o.duration || "", bonusMonths: o.bonusMonths || 0
        };
        if (o.status === "cancelled") return Object.assign(base, { available: false, reason: "cancelled" });
        if (o.status === "done" || o.status === "paid") return Object.assign(base, { available: true, payTo: publicPayTo(o.payTo), pay: publicPay(o.pay), status: o.status });
        if (o.payTo) return Object.assign(base, { available: true, payTo: publicPayTo(o.payTo), pay: publicPay(o.pay), status: o.status });

        const now = nowMs();
        const fs = db();
        const dutyRef = fs.collection(DUTY).doc("current");
        const out = await fs.runTransaction(async (tx) => {
            const [cfg, dSnap, oSnap] = await Promise.all([readConfig(tx), tx.get(dutyRef), tx.get(docRef)]);
            const cur = oSnap.data() || {};
            if (cur.payTo) return { payTo: cur.payTo };
            const duty = dSnap.exists ? dSnap.data() || {} : {};
            const open = inHours(cfg, now);
            if (!cfg || !duty.uid) {
                tx.update(docRef, { waiting: { open: true, reason: open ? "no-staff" : "closed", at: now } });
                return { unavailable: open ? "no-staff" : "closed", cfg: cfg };
            }
            let payTo;
            if (MANAGER_METHODS.indexOf(o.method) !== -1) {
                const number = ((cfg.manager || {})[o.method] || "").trim();
                if (!number) return { unavailable: "no-number", cfg: cfg };
                payTo = { kind: "manager", uid: duty.uid, name: duty.name || "", number: number, at: now };
            } else {
                const st = staffEntry(cfg, duty.uid);
                const offSnap = await tx.get(fs.collection(NUM_OFF).doc(duty.uid));
                const off = offSnap.exists ? (offSnap.data() || {}).off || {} : {};
                const rot = duty.rot || {};
                const lib = st ? pickNumber(st.libyana, off, rot.libyana, now) : null;
                const mad = st ? pickNumber(st.madar, off, rot.madar, now) : null;
                if (!lib && !mad) return { unavailable: "no-number", cfg: cfg };
                payTo = { kind: "staff", uid: duty.uid, name: (st && st.name) || duty.name || "", libyana: lib, madar: mad, at: now };
                tx.update(dutyRef, { rot: { libyana: (Number(rot.libyana) || 0) + 1, madar: (Number(rot.madar) || 0) + 1 } });
            }
            tx.update(docRef, { payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() });
            return { payTo: payTo };
        });

        if (out.unavailable) {
            const sup = out.cfg && out.cfg.supervisorUid;
            const day = libyaDay(now);
            if (out.unavailable === "no-number") {
                await notifyOnce("nonumber_" + day + "_" + (o.method || ""), AI_ADMIN_UID, "⚠️ لا توجد أرقام دفع",
                    "عميل حاول الدفع بطريقة «" + (o.methodLabel || o.method) + "» ولا يوجد رقم متاح لها. راجع «أرقام الدفع والمناوبات».", "pay_alert", "admin-dashboard.html");
            } else {
                // تنبيه واحد للمشرف لكل فترة بلا مناوب (يتصفّر أول ما يبدأ أحد الخدمة)
                const first = await notifyOnce("nostaff", sup || AI_ADMIN_UID, out.unavailable === "closed" ? "🌙 عميل يطلب خارج أوقات العمل" : "🚨 لا يوجد مندوب في الخدمة",
                    "الطلب " + o.ref + " (" + (o.productName || "") + ") ينتظر مندوباً. ابدأ الخدمة أو كلّم المندوب.", "pay_alert", "staff.html");
                if (first) await db().collection(ALERTS).doc("nostaff").set({ since: now, sup: sup || "" }, { merge: true });
            }
            const h = (out.cfg && out.cfg.hours) || {};
            return Object.assign(base, { available: false, reason: out.unavailable, hours: { start: h.start || "", end: h.end || "" } });
        }
        return Object.assign(base, { available: true, payTo: publicPayTo(out.payTo), pay: { state: "none" }, status: "new" });
    });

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
            if (!NETS[net] || !o.payTo[net]) throw new HttpsError("invalid-argument", "bad-net");
            if (["transfer", "cards"].indexOf(kind) === -1) throw new HttpsError("invalid-argument", "bad-kind");
            if (kind === "transfer") {
                sender = libyanMobile(d.sender);
                if (!sender) throw new HttpsError("invalid-argument", "bad-sender");
            }
        } else {
            txn = latin(d.txn).replace(/\s+/g, "").slice(0, 60);
            if (txn && !/^[A-Za-z0-9_\-./]{3,60}$/.test(txn)) throw new HttpsError("invalid-argument", "bad-txn");
        }
        const now = nowMs();
        const fs = db();
        const flagSnap = await fs.collection(FLAGS).doc(uid).get();
        await fs.runTransaction(async (tx) => {
            const s = await tx.get(docRef);
            const cur = s.data() || {};
            const st = (cur.pay && cur.pay.state) || "none";
            if (cur.status !== "new") throw new HttpsError("failed-precondition", "bad-status");
            if (st === "verifying") return;                    // ضغطتين: نفس الحالة
            if (st !== "none" && st !== "rejected") throw new HttpsError("failed-precondition", "bad-state");
            const rounds = ((cur.pay && cur.pay.rounds) || 0) + 1;
            if (rounds > MARK_PAID_MAX) throw new HttpsError("resource-exhausted", "too-many");
            if (txn) {
                const tRef = fs.collection(TXN).doc((o.method + "_" + txn).replace(/[/]/g, "_").slice(0, 120));
                const t = await tx.get(tRef);
                if (t.exists && (t.data() || {}).ref !== o.ref) throw new HttpsError("already-exists", "txn-used");
                tx.set(tRef, { ref: o.ref, uid: uid, at: now });
            }
            tx.update(docRef, {
                pay: {
                    state: "verifying", net: net, kind: kind, sender: sender, txn: txn, at: now, rounds: rounds,
                    warn: flagSnap.exists ? (flagSnap.data() || {}).count || 1 : 0
                }
            });
        });

        // تنبيه فوري: صاحب الرقم (أو المناوب في طرق المدير) + المشرف
        const cfg = await readConfig();
        const what = isManager ? (o.methodLabel || o.method) : (NETS[net] + " — " + (kind === "cards" ? "كروت" : "تحويل رصيد"));
        const msg = "📦 " + (o.productName || "") + " — " + (o.duration || "") + "\n💵 " + (o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + " د.ل" : (o.priceText || "")) +
            "\n💳 " + what + (sender ? " من الرقم " + maskTail(sender) : "") + (txn ? " — رقم العملية " + maskTail(txn) : "") +
            (flagSnap.exists ? "\n⚠️ هذا العميل رفع إثباتاً غير صحيح سابقاً" : "") +
            "\nالصورة تصل على واتساب الصفحة.";
        const targets = [];
        if (o.payTo.uid) targets.push(o.payTo.uid);
        if (cfg && cfg.supervisorUid && targets.indexOf(cfg.supervisorUid) === -1) targets.push(cfg.supervisorUid);
        for (const t of targets) await notify(t, "💳 عميل دفع — " + o.ref, msg, "pay_alert", "staff.html#payorders");
        return { ok: true };
    });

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
                if (pay.state !== "verifying") throw new HttpsError("failed-precondition", "bad-state");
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
            await notify(o.uid, "✅ تم تأكيد دفع طلبك " + ref, "استلمنا قيمة طلبك، وسيصلك المنتج على واتساب.", "pay_customer", "index.html");
            if (how === "manager") {
                await notify(AI_ADMIN_UID, "ℹ️ تأكيد دفع بالاتصال بك — " + ref,
                    "«" + myName + "» أكد دفع " + (o.priceNum != null ? o.priceNum + " د.ل" : "") + " بطريقة «" + (o.methodLabel || "") + "» بعد الاتصال بك.", "pay_alert", "admin-dashboard.html");
            }
        } else if (action === "reject") {
            await notify(o.uid, "⚠️ تعذّر تأكيد دفع طلبك " + ref, "السبب: " + REJECT_REASONS[reason] + ". افتح «طلباتي» لإعادة المحاولة أو تواصل معنا على واتساب.", "pay_customer", "index.html");
        }
        return { ok: true };
    });

    // ------------------------------------------------------------------ نسخة المناديب من الطلبات (FEED)

    function feedDoc(o) {
        const cust = o.customer || {};
        return {
            ref: o.ref, uid: o.uid, status: o.status, productId: o.productId || "", productName: o.productName || "",
            duration: o.duration || "", bonusMonths: o.bonusMonths || 0, planKey: o.planKey || "",
            priceNum: o.priceNum === undefined ? null : o.priceNum, priceText: o.priceText || "",
            method: o.method || "", methodLabel: o.methodLabel || "",
            saleMethod: o.method === "cards" ? (o.pay && o.pay.net === "madar" ? "المدار" : "ليبيانا") : (SALE_METHOD[o.method] || ""),
            customerName: String(cust.name || "").split(" ")[0],
            payTo: o.payTo || null,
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
        const duty = dSnap.exists ? dSnap.data() || {} : {};
        const onDuty = duty.uid === t.staffId;
        const exempt = cfg.supervisorUid === t.staffId;
        await fs.collection(SALE_DUTY).doc(event.params.id).set({
            staffId: t.staffId, onDuty: onDuty, exempt: exempt, dutyUid: duty.uid || "", dutyName: duty.name || "",
            at: nowMs(), day: libyaDay(nowMs())
        });
    });

    // ------------------------------------------------------------------ المراقب (كل 5 دقائق)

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
                "عميل ضغط «دفعت» ولم يمسك أحد طلبه بعد.", "pay_alert", "staff.html#payorders")) stats.escAdmin++;
            else if (age >= ESC_SUP_MS && sup && await notifyOnce("esc1_" + ref + "_" + (p.rounds || 1), sup, "⏰ دفع ينتظر منذ 10 دقائق — " + ref,
                "عميل ضغط «دفعت» ولم يمسك أحد طلبه بعد.", "pay_alert", "staff.html#payorders")) stats.escSup++;
        }

        // 2) لا مناوب داخل الساعات: المدير بعد 10 د من تنبيه المشرف
        const dSnap = await fs.collection(DUTY).doc("current").get();
        const duty = dSnap.exists ? dSnap.data() || {} : {};
        const ns = await fs.collection(ALERTS).doc("nostaff").get();
        if (!duty.uid && ns.exists && (ns.data() || {}).since && now - ns.data().since >= NOSTAFF_ADMIN_MS) {
            await notifyOnce("nostaff_admin_" + ns.data().since, AI_ADMIN_UID, "🚨 لا يوجد مندوب منذ 10 دقائق",
                "عملاء ينتظرون الدفع ولا أحد في الخدمة.", "pay_alert", "admin-dashboard.html");
        }

        // 3) مناوب ما بدأش مناوبته بعد ربع ساعة من موعدها (حسب الجدول)
        const nowMin = libyaMinutes(now);
        for (let i = 0; i < (cfg.shifts || []).length; i++) {
            const sh = cfg.shifts[i];
            const st = hm(sh.start);
            if (st === null || !(sh.uids || []).length) continue;
            const late = (nowMin - st + 1440) % 1440;
            if (late * 60000 < SHIFT_LATE_MS || late * 60000 > SHIFT_LATE_MS + 30 * 60000) continue;
            if (duty.uid) continue;                             // فيه مناوب (هو أو بديله)
            const names = sh.uids.map((u) => (staffEntry(cfg, u) || {}).name || "").filter(Boolean).join(" أو ");
            await notifyOnce("late_" + libyaDay(now) + "_" + i, sup || AI_ADMIN_UID, "⏰ المناوبة لم تبدأ",
                "مناوبة " + sh.start + " (" + names + ") لم يبدأها أحد بعد ربع ساعة.", "pay_alert", "staff.html");
        }

        // 4) خروج تلقائي: بعد نهاية الساعات بربع ساعة لمن بدأ داخل الساعات ونسي. اللي بدأ عمداً بعد
        //    النهاية (مثلاً 3 الصبح) يبقى، إلا لو طوّل أكثر من 14 ساعة (نسي أكيد).
        const endMin = hm(cfg.hours && cfg.hours.end), startMin = hm(cfg.hours && cfg.hours.start);
        if (duty.uid && duty.since && endMin !== null) {
            const pastEnd = (nowMin - endMin + 1440) % 1440;
            const forgotAfterHours = !inHours(cfg, now) && pastEnd >= AUTO_OFF_GRACE_MIN && inRange(libyaMinutes(duty.since), startMin, endMin);
            const tooLong = now - duty.since > 14 * 3600 * 1000;
            if (forgotAfterHours || tooLong) {
                const ended = await fs.runTransaction(async (tx) => {
                    const s = await tx.get(fs.collection(DUTY).doc("current"));
                    const cur = s.data() || {};
                    if (cur.uid !== duty.uid || cur.since !== duty.since) return false;
                    await endDutyTx(tx, cur, "auto", null, now);
                    tx.set(s.ref, { uid: "", name: "", since: 0, logId: "", lastUid: cur.uid, lastName: cur.name || "", lastEnd: now, rot: cur.rot || {} });
                    return true;
                });
                if (ended) {
                    await notify(duty.uid, "🌙 تم إيقاف خدمتك تلقائياً", "انتهت ساعات العمل ولم تضغط «إيقاف الخدمة».", "duty", "staff.html");
                    stats.autoOff++;
                }
            }
        }

        // 5) طلب بلا «دفعت» 24 ساعة: يُغلق للعميل (يبقى «جديد» فيقدر مندوب يربطه لو دفع فعلاً)
        const stale = await fs.collection(ORDERS).where("pay.state", "==", "none").limit(200).get();
        for (const d of stale.docs) {
            const o = d.data() || {};
            if (o.status !== "new" || ((o.payTo && o.payTo.at) || o.createdAt || now) > now - PAY_EXPIRE_MS) continue;
            await d.ref.update({ "pay.state": "expired", "pay.expiredAt": now });
            stats.expired++;
        }

        // 6) تنظيف مفاتيح التنبيهات القديمة
        const old = await fs.collection(ALERTS).where("purgeAt", "<=", now).limit(200).get();
        if (!old.empty) { const b = fs.batch(); old.docs.forEach((x) => b.delete(x.ref)); await b.commit(); }
        return stats;
    }

    const payWatch = onSchedule({ schedule: "every 5 minutes", timeZone: "Africa/Tripoli", timeoutSeconds: 120 }, async () => {
        const s = await watchTick();
        logger.info("payWatch", s);
    });

    return {
        functions: {
            payConfigSave, adminSetStaffPin, staffChangePin, staffDuty, staffNumberOff,
            orderPayInfo, orderMarkPaid, orderStaffAction, payFeedSync, saleDutyMark, payWatch
        },
        _test: { libyaMinutes, nextLibyaMidnight, hm, inRange, inHours, libyanMobile, normalizeConfig, pickNumber, hashPin, watchTick, feedDoc, REJECT_REASONS, CONFIRM_HOW }
    };
};
