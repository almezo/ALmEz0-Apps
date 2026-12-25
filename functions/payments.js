"use strict";
/**
 * الدفع اليدوي والمناوبات (ورقة التصميم المتفق عليها مع المالك 2026-12-24).
 *
 * - لا شركة دفع: العميل يحوّل لرقم المناوب (ليبيانا/المدار) أو لأرقام المدير (سداد، وان باي، لي باي، USDT)،
 *   والمندوب يتأكد بعينه ثم يؤكد في النظام.
 * - أكثر من مندوب في الخدمة في الوقت نفسه (duty/current.on، طلب المالك 2026-12-25)، وتظهر للعميل أرقامهم كلها.
 *   البدء بالرقم السري (PIN) يُتحقق منه هنا فقط.
 * - المشرف لا يسجّل دخول الخدمة (طلب المالك 2026-12-25): يتابع المناديب، ويذكّر من لم يبدأ، ويوقف من نسي. وتظهر
 *   أرقامه للعميل كلما لم يكن أحد في الخدمة، ليلاً ونهاراً (standby)، وتختفي بمجرد أن يبدأ أي مندوب.
 * - مواعيد المناوبات (dutyTick، طلب المالك 2026-12-25): تذكير لمن لم يعمل اليوم في بداية كل مناوبة، ويتكرر كل نصف
 *   ساعة حتى يبدأ أحدهم. ومن انتهت مناوبته ولم يوقف خدمته تتوقف وحدها بعد نصف ساعة. الأوقات من لوحة المدير.
 * - سجل الخدمة ليوم العمل الحالي وحده.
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
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");
const { PAY_WINDOW_MS, LAPSED, OUTBOX, USAGE, orderLapsed, adminAlertText } = require("./orders");

const CONFIG = "pay_config";            // current: الأرقام والمناوبات والساعات (المدير يقرأ، الكتابة من هنا فقط)
const PINS = "staff_pins";              // {uid}: الرقم السري مشفّراً (لا وصول من الأجهزة)
const DUTY = "duty";                    // current: من في الخدمة الآن (المناديب والمدير يقرؤون)
const DUTY_LOG = "duty_log";            // سجل الحضور (المدير يقرأ)
const NUM_OFF = "pay_numbers_off";      // {uid}: أرقام موقّفة مؤقتاً (حد التحويل اليومي)
const FEED = "staff_order_feed";        // {ref}: نسخة آمنة من الطلبات اللي فيها شغل للمناديب
const SALE_DUTY = "sale_duty";          // بقايا قسم «مبيعات خارج الخدمة» الذي ألغاه المالك (2.3.7): watchTick يمسحها
const TXN = "pay_txn";                  // {method_txn}: رقم عملية مستعمل (يمنع تكراره)
const FLAGS = "pay_flags";              // {uid}: عميل رفع إثباتاً مزوّراً
const ALERTS = "duty_alerts";           // مفاتيح منع تكرار التنبيهات
const ORDERS = "orders";

const LIBYA_OFFSET_MS = 2 * 3600 * 1000;
const CLAIM_MS = 15 * 60 * 1000;        // «ماسكه» يتحرر بعدها
const ESC_SUP_MS = 10 * 60 * 1000;      // «دفعت» بلا ماسك → المشرف
const ESC_ADMIN_MS = 20 * 60 * 1000;    // → المدير
const NOSTAFF_ADMIN_MS = 10 * 60 * 1000;
// مواعيد المناوبات (طلب المالك 2026-12-25)
const REMIND_EVERY_MS = 30 * 60 * 1000; // تذكير المناديب: في بداية المناوبة، ثم كل نصف ساعة حتى يبدأ أحدهم
const REMIND_LATE_MS = 5 * 60 * 1000;   // تذكير فات موعده بأكثر من ذلك ينتظر نصف الساعة التالية
const SHIFT_GRACE_MS = 30 * 60 * 1000;  // انتهت مناوبته ولم يوقف خدمته: تتوقف وحدها بعد نصف ساعة
const EARLY_MS = 60 * 60 * 1000;        // من بدأ قبل المناوبة بساعة أو أقل فخدمته لها
const SERVED_MS = 60 * 60 * 1000;       // «عمل اليوم» = ساعة على الأقل (ضغطة خاطئة أو دقائق لا تُحسب)
const MAX_DUTY_MS = 14 * 3600 * 1000;   // نسي أكيد، مهما كانت المواعيد
const PAY_HOLD_MS = 24 * 3600 * 1000;   // طلب ينتظر مندوباً، أو يُكمل صاحبه الدفع في الواتساب
const LAPSED_KEEP_MS = 24 * 3600 * 1000;
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const MARK_PAID_MAX = 6;                // محاولات «دفعت» للطلب الواحد
const REMIND_GAP_MS = 5 * 60 * 1000;    // تذكير المشرف للمندوب نفسه: مرة كل 5 دقائق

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
/**
 * المناوبات بالدقائق [{ a: البداية, b: النهاية }]، من أول مناوبة في يوم العمل: التي قبلها أطول فراغ (الليل). بلا فراغ:
 * أول ما كتبه المدير. إعدادات بلا مناوبات: ساعات العمل كلها مناوبة واحدة.
 */
function shiftTimes(cfg) {
    const read = (s) => ({ a: hm(s && s.start), b: hm(s && s.end) });
    const ok = (s) => s.a !== null && s.b !== null && s.a !== s.b;
    let list = ((cfg && cfg.shifts) || []).map(read).filter(ok);
    if (!list.length) list = [read(cfg && cfg.hours)].filter(ok);
    if (!list.length) return [];
    const busy = {};
    list.forEach((s) => { for (let m = s.a; m !== s.b; m = (m + 1) % 1440) busy[m] = true; });
    const gap = (s) => { let n = 0; while (n < 1440 && !busy[(s.a - 1 - n + 2880) % 1440]) n++; return n; };
    const first = list.reduce((best, s) => (gap(s) > gap(best) ? s : best), list[0]);
    const from = (s) => (s.a - first.a + 1440) % 1440;
    return list.sort((x, y) => from(x) - from(y));
}
function inHours(cfg, ms) { return shiftTimes(cfg).some((s) => inRange(libyaMinutes(ms), s.a, s.b)); }
/** «09:00» و«02:00»: من أول مناوبة إلى نهاية آخرها (تتساويان إن غطّت المناوبات اليوم كله). null = لا مواعيد */
function dayHours(cfg) {
    const list = shiftTimes(cfg);
    if (!list.length) return null;
    const a = list[0].a, two = (n) => String(n).padStart(2, "0"), text = (m) => two(Math.floor(m / 60)) + ":" + two(m % 60);
    const len = Math.max(...list.map((s) => (s.b - a + 1440) % 1440 || 1440));
    return { start: text(a), end: text((a + len) % 1440) };
}
/** 900 ← «3:00 مساءً» (كما تعرضها لوحة المدير) */
function hourText(min) {
    const h = Math.floor(min / 60);
    return (h % 12 || 12) + ":" + String(min % 60).padStart(2, "0") + " " + (h < 5 ? "ليلاً" : h < 12 ? "صباحاً" : h === 12 ? "ظهراً" : "مساءً");
}
/** المناوبات الفعلية أمس واليوم وغداً، بالترتيب: [{ a, from, to }] (ms) */
function shiftRuns(cfg, ms) {
    const midnight = Math.floor((ms + LIBYA_OFFSET_MS) / 86400000) * 86400000 - LIBYA_OFFSET_MS;
    const out = [];
    [-1, 0, 1].forEach((d) => shiftTimes(cfg).forEach((s) => {
        const from = midnight + d * 86400000 + s.a * 60000;
        out.push({ a: s.a, from: from, to: from + ((s.b - s.a + 1440) % 1440) * 60000 });
    }));
    return out.sort((x, y) => x.from - y.from);
}
/** المناوبة الجارية (آخر ما بدأ منها)، أو null خارج المناوبات */
function currentShift(cfg, ms) { return shiftRuns(cfg, ms).filter((r) => r.from <= ms && ms < r.to).pop() || null; }
/**
 * متى تتوقف وحدها خدمة من بدأ في since: بعد نصف ساعة من نهاية مناوبته (إسلام بدأ 9:00 ← 3:30). ومن بدأ خارج المناوبات:
 * بعد نصف ساعة من بداية المناوبة التالية.
 */
function autoOffAt(cfg, since) {
    const runs = shiftRuns(cfg, since);
    const mine = runs.filter((r) => r.from <= since + EARLY_MS && r.to > since).pop();
    const next = runs.find((r) => r.from > since + EARLY_MS);
    return Math.min(since + MAX_DUTY_MS, mine ? mine.to + SHIFT_GRACE_MS : next ? next.from + SHIFT_GRACE_MS : Infinity);
}
/** مدة خدمته بين وقتين (ms)، من سجل الخدمة. خدمة لم تنته تُحسب إلى آخر المدة */
function servedMs(log, uid, from, to) {
    return log.filter((x) => x.uid === uid).reduce((n, x) => n + Math.max(0, Math.min(x.end || to, to) - Math.max(x.start || 0, from)), 0);
}
/**
 * من يصله التذكير (طلب المالك): الصباح للثلاثة، والعصر لمن لم يعمل صباحاً، والليل لمن بقي. إن عملوا جميعاً: من لم يعمل في
 * المناوبة السابقة، وإلا فالجميع. المشرف ومن في الخدمة الآن لا يُذكَّرون.
 */
function remindList(cfg, onDuty, log, run, now) {
    const free = (cfg.staff || []).filter((s) => s.uid !== cfg.supervisorUid && !onDuty.some((x) => x.uid === s.uid));
    const rested = (from, to) => free.filter((s) => servedMs(log, s.uid, from, to) < SERVED_MS);
    const today = rested(workDayStart(cfg, now) - EARLY_MS, now);
    if (today.length) return today;
    const prev = shiftRuns(cfg, now).filter((r) => r.from < run.from).pop();
    const list = prev ? rested(prev.from, Math.min(prev.to, run.from)) : [];
    return list.length ? list : free;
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
        // بلا أسماء: يُذكَّر من لم يعمل اليوم، أياً كان (طلب المالك 2026-12-25). uids فارغة للوحات الأقدم
        shifts.push({ start: String(s.start).trim(), end: String(s.end).trim(), uids: [] });
    });
    // ساعات العمل تتبع المناوبات، فيغيّر المدير الأوقات في مكان واحد (رمضان مثلاً)
    const hours = dayHours({ shifts: shifts, hours: r.hours });
    if (!hours) bad("أوقات المناوبات غير صحيحة");
    return {
        hours: hours,
        // تذكير المناديب في مواعيد المناوبات: يعمل ما لم يوقفه المدير
        remind: r.remind !== false,
        supervisorUid: supervisorUid,
        // مستلم طلبات USDT (المندوب إبراهيم، طلب المالك 2026-12-25): تصله طلبات USDT مباشرة، ويسجّل مبيعاتها في أي وقت
        usdtUid: usdtUid,
        staff: staff,
        manager: manager,
        shifts: shifts,
        // اختار المالك المشرف (أو «بلا مشرف») من الصفحة الجديدة: لا يُعيَّن إبراهيم تلقائياً بعدها (ensureSupervisor)
        supervisorSet: r.supervisorSet === true,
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
/** من في الخدمة بلا المشرف: لا يسجّل دخوله، ودخول قديم له لا يُحسب */
function onShift(cfg, duty) {
    const sup = (cfg && cfg.supervisorUid) || "";
    return dutyList(duty).filter((x) => x.uid !== sup);
}
/**
 * من يدفع له العميل الآن: من في الخدمة. وإن لم يكن فيها أحد فالمشرف (standby)، ليلاً ونهاراً وخارج ساعات العمل أيضاً،
 * حتى يبدأ أحد المناديب (طلب المالك 2026-12-25).
 */
function serving(cfg, duty) {
    const list = onShift(cfg, duty);
    const sup = list.length ? null : ((cfg && cfg.staff) || []).find((s) => s.uid === cfg.supervisorUid);
    return sup ? { list: [{ uid: sup.uid, name: sup.name || "", since: 0, logId: "" }], standby: true } : { list: list, standby: false };
}
/** بداية يوم العمل الحالي (ms): آخر مرة حلّت فيها ساعة البدء. من أوقف خدمته 01:30 ليلاً أوقفها في يوم العمل نفسه. */
function workDayStart(cfg, ms) {
    const first = shiftTimes(cfg)[0];
    return Math.floor(ms / 60000) * 60000 - ((libyaMinutes(ms) - (first ? first.a : 0) + 1440) % 1440) * 60000;
}
/** إبراهيم هو المشرف (طلب المالك 2026-12-25) ما لم يختر المالك مشرفاً آخر أو «بلا مشرف». null = لا يلزم شيء */
function defaultSupervisor(cfg) {
    if (!cfg || cfg.supervisorUid || cfg.supervisorSet === true) return null;
    const ibr = (cfg.staff || []).filter((s) => /[اإأ]براهيم/.test(s.name || ""));
    return ibr.length === 1 ? ibr[0] : null;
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
/** اسم المندوب كما تعرضه لوحة المدير (ledger.js: staffNameOf) */
function staffFirstName(c) {
    return String(c.firstName || "").trim() || String(c.name || "").trim().split(" ")[0] || String(c.phone || "");
}
/** اسمان يختلطان في الديون والأرصدة: أحدهما داخل الآخر، بلا فرق بين «أ» و«ا» و«إ» */
function sameFirstName(a, b) {
    const n = (v) => String(v || "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
    const x = n(a), y = n(b);
    return !!x && !!y && (x.indexOf(y) !== -1 || y.indexOf(x) !== -1);
}
/**
 * من يعنيه دفع الطلب: صاحب الرقم (أو كل من في الخدمة للكروت وطرق المدير)، ومن يتحقق منه الآن، والمشرف.
 * من أُلغيت صلاحيته بعد أن ظهر رقمه للعميل لا يصله شيء عن العملاء (خرج من قائمة المناديب).
 */
function payTargets(o, cfg) {
    const t = (o && o.payTo) || {}, p = (o && o.pay) || {};
    const known = (u) => !cfg || !Array.isArray(cfg.staff) || cfg.staff.some((s) => s.uid === u);
    const out = [];
    (Array.isArray(t.uids) && t.uids.length ? t.uids : [t.uid]).concat([p.claimBy, cfg && cfg.supervisorUid])
        .forEach((u) => { if (u && out.indexOf(u) === -1 && known(u)) out.push(u); });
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
        if (!uid) return "";
        if (deps.notifyOverride) return deps.notifyOverride(uid, title, message, kind); // اختبارات المحاكي
        const now = nowMs();
        try {
            const ref = await db().collection("broadcast_notifications").add({
                type: "general", title: line(title, 120), message: String(message || "").slice(0, 400),
                actionUrl: actionUrl || "", image: "", timestamp: now, createdAt: FieldValue.serverTimestamp(),
                senderUid: "system", active: true, pending: false, scheduledFor: 0,
                targetUid: uid, kind: kind || "pay_alert"
            });
            return ref.id;
        } catch (e) {
            logger.warn("pay notify failed", { kind: kind, err: String((e && e.message) || e).slice(0, 120) });
            return "";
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
            // لوحة أقدم لا تعرف مفتاح التذكير: يبقى كما اختاره المدير
            if (cur.exists && (request.data.config || {}).remind === undefined) cfg.remind = (cur.data() || {}).remind !== false;
            tx.set(cfgRef, Object.assign({}, cfg, { updatedAt: nowMs(), updatedBy: who.uid }));
        });
        await dropSupervisor(cfg).catch(() => { });             // وإلا فالمراقب خلال 5 دقائق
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

    /** من يتابع دخول المناديب وخروجهم: المشرف، وإن لم يُحدَّد مشرف فالمندوب إبراهيم (طلب المالك 2026-12-25) */
    function dutyWatcher(cfg) {
        if (!cfg) return "";
        if (cfg.supervisorUid) return cfg.supervisorUid;
        const ibr = (cfg.staff || []).find((s) => /[اإأ]براهيم/.test(s.name || ""));
        return ibr ? ibr.uid : "";
    }
    /** سطر واحد بلا شرح ولا رابط: «اسلام بدأ الخدمة» أو «اسلام أوقف الخدمة». لا يصل المتابِع شيء عن نفسه. */
    async function tellWatcher(cfg, uid, title) {
        const w = dutyWatcher(cfg);
        if (w && w !== uid) await notify(w, title, "", "duty", "");
    }

    /** يُخرج مندوباً من الخدمة ويُبقي زملاءه (list = dutyList لنفس المستند) */
    function leaveDutyTx(tx, dutyRef, cur, list, person, reason, now) {
        if (person.logId) tx.set(db().collection(DUTY_LOG).doc(person.logId), { end: now, endReason: reason }, { merge: true });
        tx.set(dutyRef, dutyDoc(list.filter((x) => x.uid !== person.uid), cur.rot, { lastUid: person.uid, lastName: person.name, lastEnd: now }));
    }

    /** المشرف لا يسجّل دخوله: دخول سابق له (قبل بيتا 2.3.7، أو قبل أن يصير مشرفاً) ينتهي وحده */
    async function dropSupervisor(cfg) {
        const sup = cfg && cfg.supervisorUid;
        if (!sup) return false;
        const dutyRef = db().collection(DUTY).doc("current");
        return db().runTransaction(async (tx) => {
            const s = await tx.get(dutyRef);
            const cur = s.exists ? s.data() || {} : {};
            const list = dutyList(cur);
            const person = list.find((x) => x.uid === sup);
            if (!person) return false;
            leaveDutyTx(tx, dutyRef, cur, list, person, "auto", nowMs());
            return true;
        });
    }

    /** يكتب إبراهيم مشرفاً في الإعدادات مرة واحدة (defaultSupervisor)، ويعيد الإعدادات كما صارت */
    async function ensureSupervisor(cfg) {
        if (!defaultSupervisor(cfg)) return cfg;
        const cfgRef = db().collection(CONFIG).doc("current");
        await db().runTransaction(async (tx) => {
            const s = await tx.get(cfgRef);
            const c = s.exists ? s.data() || {} : null;
            const pick = defaultSupervisor(c);
            // updatedAt كما هو: لوحة مفتوحة عند المالك تحفظ بلا «تغيّرت الإعدادات»
            if (pick) tx.update(cfgRef, { supervisorUid: pick.uid, supervisorSet: true });
        });
        return readConfig();
    }

    /** لا أحد في الخدمة: اسم المشرف الذي تظهر أرقامه للعملاء الآن (تعرضه نافذة المندوب)، أو "" إن لم يكن له رقم ظاهر */
    async function coverNameOf(cfg, duty, now) {
        const c = serving(cfg, duty), sup = c.standby ? c.list[0] : null;
        if (!sup) return "";
        const s = await db().collection(NUM_OFF).doc(sup.uid).get();
        const off = s.exists ? (s.data() || {}).off || {} : {};
        return payNumbers(cfg, c.list, { [sup.uid]: off }, {}, now).length ? sup.name : "";
    }

    /** ما يراه المشرف في «متابعة الخدمة»: حال كل مندوب اليوم، والدفع الذي ينتظر التحقق، وهل تظهر أرقامه للعملاء الآن */
    async function supervisorView(cfg, me, list, off, now) {
        const fs = db();
        const who = (x) => ({ uid: x.uid, name: x.name });
        const inCfg = cfg.staff.filter((s) => s.uid !== me.uid);
        // من أزاله المالك من القائمة وهو في الخدمة: يظهر ليستطيع المشرف إيقافه
        const team = inCfg.map(who).concat(list.filter((x) => !inCfg.some((s) => s.uid === x.uid)).map(who));
        const dayStart = workDayStart(cfg, now);
        const [logs, feed, reminds] = await Promise.all([
            fs.collection(DUTY_LOG).where("day", "in", [libyaDay(now), libyaDay(now - 86400000)]).get(),
            fs.collection(FEED).where("pay.state", "==", "verifying").limit(50).get(),
            Promise.all(team.map((s) => fs.collection(ALERTS).doc("remind_" + s.uid).get()))
        ]);
        const lastEnd = {};
        logs.docs.forEach((d) => {
            const x = d.data() || {};
            if (x.end >= dayStart && x.end > (lastEnd[x.uid] || 0)) lastEnd[x.uid] = x.end;
        });
        const paidAt = feed.docs.map((d) => ((d.data() || {}).pay || {}).at || now);
        const hasNumber = payNumbers(cfg, [who(me)], { [me.uid]: off }, {}, now).length > 0;
        return {
            team: team.map((s, i) => {
                const on = list.find((x) => x.uid === s.uid);
                const at = reminds[i].exists ? (reminds[i].data() || {}).at || 0 : 0;
                return { uid: s.uid, name: s.name, since: on ? on.since : 0, lastEnd: on ? 0 : lastEnd[s.uid] || 0, remindedAt: at > now - REMIND_GAP_MS ? at : 0 };
            }),
            waiting: { n: paidAt.length, at: paidAt.length ? Math.min(...paidAt) : 0 },
            live: hasNumber && !list.length,
            hours: dayHours(cfg) || {}
        };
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
        if (["start", "stop", "status", "remind"].indexOf(action) === -1) throw new HttpsError("invalid-argument", "bad-action");
        if (!who.isStaff && !who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const saved = await readConfig();
        const cfg = await ensureSupervisor(saved).catch((e) => {
            logger.warn("default supervisor", { err: String((e && e.message) || e).slice(0, 120) });
            return saved;
        });
        const me = staffEntry(cfg, who.uid);
        const isSup = !!me && cfg.supervisorUid === who.uid;
        const dutyRef = db().collection(DUTY).doc("current");
        const now = nowMs();

        if (action === "status") {
            const [cur, pinSnap, offSnap] = await Promise.all([
                dutyRef.get(), db().collection(PINS).doc(who.uid).get(), db().collection(NUM_OFF).doc(who.uid).get()
            ]);
            const duty = cur.exists ? cur.data() : null;
            const list = onShift(cfg, duty);
            if (isSup && dutyList(duty).length > list.length) await dropSupervisor(cfg).catch(() => { });
            const mine = list.find((x) => x.uid === who.uid) || null;
            const open = me && mine ? await openOnNumbersOf(who.uid, list.length > 1) : 0;
            const off = offSnap.exists ? (offSnap.data() || {}).off || {} : {};
            const pub = (x) => ({ uid: x.uid, name: x.name, since: x.since });
            return {
                enabled: !!cfg, canServe: !!me, hasPin: pinSnap.exists,
                isSupervisor: isSup,
                saleNeedsDuty: !!(cfg && cfg.saleNeedsDuty),
                saleExempt: !!who.isAdmin || isSup,
                usdtExempt: !!cfg && !!cfg.usdtUid && cfg.usdtUid === who.uid,
                onList: list.map(pub),
                // للنسخ القديمة من الصفحة (مناوب واحد): أنا إن كنت في الخدمة، وإلا أقدم مناوب
                onDuty: list.length ? pub(mine || list[0]) : null,
                inHours: inHours(cfg, now),
                coverName: await coverNameOf(cfg, duty, now),
                myNumbers: me ? {
                    libyana: me.libyana.map((n) => ({ n: n, off: (off[n] || 0) > now })),
                    madar: me.madar.map((n) => ({ n: n, off: (off[n] || 0) > now }))
                } : null,
                openOnMine: open,
                now: now,
                supervisor: isSup ? await supervisorView(cfg, me, list, off, now) : null
            };
        }

        // المشرف يذكّر مندوباً لم يبدأ (زر «تذكير»): سطر واحد، ومرة كل 5 دقائق للمندوب نفسه
        if (action === "remind") {
            if (!isSup) throw new HttpsError("permission-denied", "هذه العملية للمشرف فقط.");
            const person = staffEntry(cfg, String((request.data && request.data.uid) || ""));
            if (!person || person.uid === who.uid) throw new HttpsError("invalid-argument", "bad-uid");
            const cur = await dutyRef.get();
            if (onShift(cfg, cur.exists ? cur.data() : null).some((x) => x.uid === person.uid)) return { ok: true, on: true };
            const ref = db().collection(ALERTS).doc("remind_" + person.uid);
            const res = await db().runTransaction(async (tx) => {
                const s = await tx.get(ref);
                const at = s.exists ? (s.data() || {}).at || 0 : 0;
                if (at > now - REMIND_GAP_MS) return { sent: false, at: at };
                tx.set(ref, { at: now, purgeAt: now + 86400000 });
                return { sent: true, at: now };
            });
            if (res.sent) await notify(person.uid, "🔔 المشرف يطلب منك بدء الخدمة", "", "duty", "staff.html");
            return { ok: true, sent: res.sent, at: res.at };
        }

        if (action === "start") {
            if (!me) throw new HttpsError("failed-precondition", "not-in-list");
            if (isSup) throw new HttpsError("permission-denied", "supervisor");     // يتابع ولا يسجّل دخوله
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
                await tellWatcher(cfg, who.uid, "✅ " + me.name + " بدأ الخدمة");
                const watcher = dutyWatcher(cfg);               // يكفيه السطر أعلاه، بلا جملة التذكير (طلب المالك)
                for (const x of res.others) {
                    if (x.uid === watcher) continue;
                    await notify(x.uid, "👥 بدأ «" + me.name + "» الخدمة معك",
                        "تظهر للعملاء أرقام كل من في الخدمة. إن انتهت مناوبتك فاضغط «إيقاف الخدمة» حتى لا يحوّل العملاء إلى رقمك.", "duty", "staff.html");
                }
                await afterDutyStart(who.uid, me.name);
            }
            return { ok: true, same: !!res.same, prevName: "", others: res.others.filter((x) => x.uid !== cfg.supervisorUid).map((x) => x.name) };
        }

        // stop: نفسه، أو من يختاره المدير أو المشرف (uid). لوحة قديمة لا ترسل uid: أقدم مناوب كما تعرضه هي
        const wantUid = who.isAdmin || isSup ? String((request.data && request.data.uid) || "") : "";
        const res = await db().runTransaction(async (tx) => {
            const s = await tx.get(dutyRef);
            const cur = s.exists ? s.data() || {} : {};
            const list = dutyList(cur);
            if (!list.length) return { none: true };
            const person = list.find((x) => x.uid === (wantUid || who.uid)) || (who.isAdmin && !wantUid ? list[0] : null);
            if (!person) {
                if (who.isAdmin || wantUid) return { none: true };
                throw new HttpsError("failed-precondition", "not-on-duty");
            }
            const by = person.uid === who.uid ? "manual" : isSup ? "supervisor" : "admin";
            leaveDutyTx(tx, dutyRef, cur, list, person, by, now);
            return { ok: true, left: person, by: by };
        });
        if (res.left) {
            const x = res.left;
            if (res.by === "manual") await tellWatcher(cfg, x.uid, "🔴 " + x.name + " أوقف الخدمة");
            else await notify(x.uid, res.by === "supervisor" ? "🔴 أوقف المشرف خدمتك" : "🔴 أوقف المدير خدمتك", "", "duty", "staff.html");
            if (res.by === "admin") await tellWatcher(cfg, x.uid, "🔴 أوقف المدير خدمة " + x.name);
        }
        return { ok: true, none: !!res.none };
    });

    /** مندوب بدأ: تنبيهات «لا يوجد مندوب» تنتهي، والعملاء اللي استنوا يعرفوا */
    async function afterDutyStart(uid, name) {
        const fs = db();
        const day = libyaDay(nowMs());
        await Promise.all(["nostaff", "standby_" + day, "standby_n_" + day].map((k) => fs.collection(ALERTS).doc(k).delete().catch(() => { })));
        await forgetReminders().catch(() => { });               // بدأ أحدهم: يختفي التذكير من صناديق زملائه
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

    // ------------------------------------------------------------------ إدارة الموظفين (admin-staff.js)

    /**
     * يُخرج شخصاً من كل ما يخص المناديب: خدمته الآن، وأرقامه، وصفة المشرف ومستلم USDT.
     * keepNumbers: حسابه موقوف (حظر) لا ملغى الصلاحية، فتبقى أرقامه محفوظة إن رُفع الإيقاف.
     * قراءات ثم كتابات في معاملة المستدعي؛ يعيد ما تغيّر فعلاً.
     */
    async function readForDrop(tx) {
        const dutyRef = db().collection(DUTY).doc("current"), cfgRef = db().collection(CONFIG).doc("current");
        const [d, c] = [await tx.get(dutyRef), await tx.get(cfgRef)];
        return { dutyRef, cfgRef, duty: d.exists ? d.data() || {} : {}, cfg: c.exists ? c.data() || {} : null };
    }
    function dropStaffTx(tx, x, uid, by, keepNumbers) {
        const now = nowMs();
        const out = { offDuty: false, supervisor: false, usdt: false, numbers: false };
        const list = dutyList(x.duty);
        const person = list.find((y) => y.uid === uid);
        if (person) {
            leaveDutyTx(tx, x.dutyRef, x.duty, list, person, "removed", now);
            out.offDuty = true;
        }
        const c = x.cfg;
        if (c) {
            const patch = {};
            if (c.supervisorUid === uid) { patch.supervisorUid = ""; patch.supervisorSet = true; out.supervisor = true; }
            if (c.usdtUid === uid) { patch.usdtUid = ""; out.usdt = true; }
            if (!keepNumbers) {
                if ((c.staff || []).some((s) => s.uid === uid)) { patch.staff = c.staff.filter((s) => s.uid !== uid); out.numbers = true; }
            }
            // updatedAt جديد: لوحة مفتوحة بنسخة أقدم لا تُرجعه بالخطأ (payConfigSave يرفضها ويعيد القراءة)
            if (Object.keys(patch).length) tx.update(x.cfgRef, Object.assign(patch, { updatedAt: now, updatedBy: by }));
        }
        if (!keepNumbers) {
            tx.delete(db().collection(PINS).doc(uid));
            tx.set(db().collection(CONFIG).doc("pins"), { [uid]: FieldValue.delete() }, { merge: true });
            tx.delete(db().collection(NUM_OFF).doc(uid));
        }
        return out;
    }

    /**
     * ترقية حساب إلى مندوب، أو إلغاء صلاحيته من القائمة (طلب المالك 2026-12-25). الإلغاء يشمل كل شيء دفعة واحدة:
     * الدور، وخدمته الجارية، وأرقامه التي يدفع إليها العملاء، ورقمه السري. أرصدته ومبيعاته القديمة لا تُمس.
     */
    const adminStaffRole = onCall(async (request) => {
        const who = await whoIs(request);
        if (!who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمدير فقط.");
        const d = request.data || {};
        const uid = String(d.uid || ""), role = String(d.role || "");
        if (!/^[A-Za-z0-9]{6,64}$/.test(uid)) throw new HttpsError("invalid-argument", "bad-uid");
        if (role !== "staff" && role !== "customer") throw new HttpsError("invalid-argument", "bad-role");
        const fs = db();
        const ref = fs.collection("customers").doc(uid);
        const newName = line(d.firstName, 40);
        return fs.runTransaction(async (tx) => {
            const s = await tx.get(ref);
            const adm = uid === AI_ADMIN_UID ? { exists: true } : await tx.get(fs.collection("admins").doc(uid));
            const ban = await tx.get(fs.collection("banned_accounts").doc(uid));
            if (!s.exists) throw new HttpsError("not-found", "no-account");
            if (adm.exists) throw new HttpsError("failed-precondition", "is-admin");
            const c = s.data() || {};
            const name = line(c.firstName || String(c.name || "").split(" ")[0], 40);
            if (role === "staff") {
                if (ban.exists) throw new HttpsError("failed-precondition", "banned");
                const patch = {};
                if (c.role !== "staff") patch.role = "staff";
                // الديون والأرصدة تُنسب بالاسم الأول، فلا يصح أن يتشابه اسمان
                if (newName.length >= 2 && newName !== c.firstName) patch.firstName = newName;
                const finalName = patch.firstName || name;
                const team = await tx.get(fs.collection("customers").where("role", "==", "staff"));
                const clash = team.docs.find((x) => x.id !== uid && sameFirstName(staffFirstName(x.data() || {}), finalName));
                if (clash && patch.role) throw new HttpsError("already-exists", "name-taken", { name: staffFirstName(clash.data() || {}) });
                if (Object.keys(patch).length) tx.update(ref, patch);
                return { ok: true, name: finalName, same: !patch.role };
            }
            const x = await readForDrop(tx);
            const was = c.role === "staff";
            const out = dropStaffTx(tx, x, uid, who.uid, false);
            // wasStaff: إقفال الحساب وإلغاء عملية قديمة يعرفان أن له أرصدة محفوظة (ledger.js)
            if (was || c.role !== "customer") tx.update(ref, Object.assign({ role: "customer" }, was ? { wasStaff: true } : {}));
            return Object.assign({ ok: true, name: name, same: !was }, out);
        });
    });

    /** تغيّر الدور أو أُوقف الحساب من مكان آخر (نسخة قديمة، أو مركز العملاء): لا يبقى في الخدمة ولا يظهر رقمه */
    async function dropLostStaff(cfg, duty) {
        const uids = dutyList(duty).map((x) => x.uid).concat([cfg.supervisorUid, cfg.usdtUid]).filter((u, i, a) => u && a.indexOf(u) === i);
        let n = 0;
        for (const uid of uids) {
            const [c, ban] = await Promise.all([db().collection("customers").doc(uid).get(), db().collection("banned_accounts").doc(uid).get()]);
            const staff = c.exists && (c.data() || {}).role === "staff";
            if (staff && !ban.exists) continue;
            await db().runTransaction(async (tx) => { dropStaffTx(tx, await readForDrop(tx), uid, "system", staff); });
            n++;
        }
        return n;
    }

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
            // من في الخدمة، وإن لم يكن أحد فالمشرف (standby)
            const serve = serving(cfg, duty);
            const onDuty = serve.list;
            const mark = serve.standby ? { standby: true } : {};
            const open = inHours(cfg, now);
            // USDT يذهب لمستلمه (المندوب إبراهيم) مباشرة، ولو لم يكن أحد في الخدمة
            const usdtTo = o.method === "usdt" && cfg && cfg.usdtUid ? staffEntry(cfg, cfg.usdtUid) : null;
            if (usdtTo) {
                if (!usdtReady(cfg)) return cannotPay("no-number", "⚠️ لا يوجد رقم متاح لهذه الطريقة، والعميل ينتظر.");
                const payTo = { kind: "manager", uid: usdtTo.uid, uids: [usdtTo.uid], name: usdtTo.name || "", number: (cfg.manager || {}).usdt || "", at: now, direct: true };
                tx.update(docRef, Object.assign({ payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() }, clock));
                return { payTo: payTo, payBy: payBy };
            }
            const noStaff = () => {
                if (prev) return keep;                          // لا أحد الآن: تبقى الأرقام التي ظهرت له
                return cannotPay(open ? "no-staff" : "closed", open ? "🚨 لا مندوب في الخدمة، والعميل ينتظر ليدفع." : "🌙 خارج أوقات العمل، والعميل ينتظر ليدفع.",
                    { waiting: { open: true, reason: open ? "no-staff" : "closed", at: now } });
            };
            if (!cfg || !onDuty.length) return noStaff();
            const uids = onDuty.map((x) => x.uid);
            if (MANAGER_METHODS.indexOf(o.method) !== -1) {
                const number = ((cfg.manager || {})[o.method] || "").trim();
                if (o.method === "usdt" ? !usdtReady(cfg) : !number) return cannotPay("no-number", "⚠️ لا يوجد رقم متاح لهذه الطريقة، والعميل ينتظر.");
                const payTo = Object.assign({ kind: "manager", uid: uids[0], uids: uids, name: onDuty[0].name, number: number, at: now }, mark);
                tx.update(docRef, Object.assign({ payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() }, clock));
                return { payTo: payTo, payBy: payBy, standby: serve.standby, open: open };
            }
            // رصيد وكروت: أرقام كل من في الخدمة (طلب المالك 2026-12-25)
            const offSnaps = await Promise.all(uids.map((u) => tx.get(fs.collection(NUM_OFF).doc(u))));
            const offMaps = {};
            offSnaps.forEach((s, i) => { offMaps[uids[i]] = s.exists ? (s.data() || {}).off || {} : {}; });
            const rot = duty.rot || {};
            const list = payNumbers(cfg, onDuty, offMaps, rot, now);
            // المشرف بلا رقم = لا أحد في الخدمة. أما مناوب بلا رقم فخطأ في الإعدادات
            if (!list.length) return serve.standby ? noStaff() : prev ? keep : cannotPay("no-number", "⚠️ لا يوجد رقم متاح لهذه الطريقة، والعميل ينتظر.");
            const seen = payList(prev);
            if (prev && seen.length === list.length && list.every((x) => seen.some((y) => sameNumber(x, y)))) return keep;
            const firstOf = (net) => (list.find((x) => x.net === net) || {}).number || null;
            const payTo = Object.assign({
                kind: "staff", uid: list[0].uid, uids: uids, name: list[0].name, list: list,
                old: seen.concat((prev && prev.old) || []).filter((x, i, a) => !list.some((y) => sameNumber(x, y)) && a.findIndex((y) => sameNumber(x, y)) === i).slice(0, 20),
                libyana: firstOf("libyana"), madar: firstOf("madar"), at: (prev && prev.at) || now
            }, mark);
            if (prev) {
                tx.update(docRef, { payTo: payTo });
                return { payTo: payTo, pay: cur.pay, status: cur.status, payBy: payBy, standby: serve.standby, open: open };
            }
            // merge لا update: قد لا يكون المستند موجوداً بعد (لم يبدأ أحد الخدمة قط، وأرقام المشرف تظهر)
            tx.set(dutyRef, { rot: { libyana: (Number(rot.libyana) || 0) + 1, madar: (Number(rot.madar) || 0) + 1 } }, { merge: true });
            tx.update(docRef, Object.assign({ payTo: payTo, pay: { state: "none" }, waiting: FieldValue.delete() }, clock));
            return { payTo: payTo, payBy: payBy, standby: serve.standby, open: open };
        });

        // ظهرت للعميل أرقام المشرف: سطر واحد للمشرف في كل فترة بلا مناوب (يتصفّر حين يبدأ أحد الخدمة)
        if (out.standby) {
            await notifyOnce("standby_" + (out.open ? "" : "n_") + libyaDay(now), out.payTo.uid,
                out.open ? "🚨 لا أحد في الخدمة، وعميل يريد الدفع الآن" : "🌙 عميل يريد الدفع الآن، وتظهر له أرقامك", "", "pay_alert", "staff.html").catch(() => { });
        }
        if (out.unavailable) {
            const sup = out.cfg && out.cfg.supervisorUid;
            const day = libyaDay(now);
            if (out.unavailable === "no-number") {
                await notifyOnce("nonumber_" + day + "_" + (o.method || ""), AI_ADMIN_UID, "⚠️ لا توجد أرقام دفع",
                    "عميل حاول الدفع بطريقة «" + (o.methodLabel || o.method) + "» ولا يوجد رقم متاح لها. راجع قسم «المناوبات والدفع» في لوحة المدير.", "pay_alert", "admin-dashboard.html#duty");
            } else if (out.unavailable === "closed") {
                // مفتاح وحده: طلب آخر الليل لا يمنع تنبيه النهار، ولا يصل بسببه إلى المدير «لا يوجد مندوب منذ 10 دقائق»
                await notifyOnce("closed_" + day, sup || AI_ADMIN_UID, "🌙 عميل يطلب خارج أوقات العمل",
                    "الطلب " + o.ref + " (" + (o.productName || "") + ") ينتظر مندوباً.", "pay_alert", "staff.html");
            } else {
                // تنبيه واحد للمشرف لكل فترة بلا مناوب (يتصفّر أول ما يبدأ أحد الخدمة)
                const first = await notifyOnce("nostaff", sup || AI_ADMIN_UID, "🚨 لا يوجد مندوب في الخدمة",
                    "الطلب " + o.ref + " (" + (o.productName || "") + ") ينتظر مندوباً. ذكّر أحد المناديب ليبدأ الخدمة.", "pay_alert", "staff.html");
                if (first) await db().collection(ALERTS).doc("nostaff").set({ since: now, sup: sup || "" }, { merge: true });
            }
            const h = dayHours(out.cfg) || {};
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
        const [flagSnap, dutySnap, cfg] = await Promise.all([fs.collection(FLAGS).doc(uid).get(), fs.collection(DUTY).doc("current").get(), readConfig()]);
        const serve = serving(cfg, dutySnap.exists ? dutySnap.data() : null);
        const onNow = serve.list.map((x) => x.uid);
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
                if (onNow.length) { if (serve.standby) payTo.standby = true; else delete payTo.standby; }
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

    // ------------------------------------------------------------------ مواعيد المناوبات: التذكير والخروج التلقائي

    const remindRef = () => db().collection(ALERTS).doc("duty_remind");       // { key: المناوبة ونصف الساعة، ids: { uid: إشعاره } }

    /** يحذف آخر تذكير من صناديق الإشعارات: بدأ أحدهم، أو جاء تذكير أحدث، أو انتهت المناوبة. last: قراءة سابقة إن وُجدت */
    async function forgetReminders(last) {
        const s = last ? null : await remindRef().get();
        const ids = Object.values(((last || (s.exists && s.data())) || {}).ids || {}).filter(Boolean);
        if (!ids.length) return;
        const b = db().batch();
        ids.forEach((id) => b.delete(db().collection("broadcast_notifications").doc(id)));
        b.update(remindRef(), { ids: {} });
        await b.commit();
    }

    /** من انتهت مناوبته قبل نصف ساعة ولم يوقف خدمته يخرج وحده، ولو بدأ زميله. يعيد من بقي في الخدمة ومن خرج */
    async function autoOffTick(cfg, list, now) {
        const stay = [], ended = [];
        for (const x of list) {
            const gone = !!x.since && autoOffAt(cfg, x.since) <= now && await db().runTransaction(async (tx) => {
                const ref = db().collection(DUTY).doc("current");
                const s = await tx.get(ref);
                const cur = s.exists ? s.data() || {} : {};
                const all = dutyList(cur);
                const person = all.find((y) => y.uid === x.uid && y.since === x.since);
                if (!person) return false;                      // أوقفها هو، أو بدأ من جديد، في هذه اللحظة
                leaveDutyTx(tx, ref, cur, all, person, "auto", now);
                return true;
            });
            (gone ? ended : stay).push(x);
        }
        for (const x of ended) await notify(x.uid, "⏹️ انتهت مناوبتك، وتوقفت خدمتك", "إن كنت ستكمل العمل فابدأ الخدمة من جديد.", "duty", "staff.html");
        const w = dutyWatcher(cfg);
        if (ended.length && w && !ended.some((x) => x.uid === w)) {
            await notify(w, "⏹️ توقفت خدمة " + dutyNames(ended) + " تلقائياً" + (!stay.length && inHours(cfg, now) ? "، ولا أحد في الخدمة الآن" : ""), "", "duty", "");
        }
        return { stay: stay, ended: ended };
    }

    /**
     * تذكير المناديب (طلب المالك 2026-12-25): في بداية كل مناوبة، ثم كل نصف ساعة حتى يبدأ أحدهم. من بقي في الخدمة من
     * المناوبة السابقة لا يوقف التذكير. ومن عمل في هذه المناوبة ثم أوقف: لا يُطلب من غيره أن يكملها.
     */
    async function remindTick(cfg, list, now, supKnows) {
        const s = await remindRef().get();
        const last = s.exists ? s.data() || {} : {};
        const run = currentShift(cfg, now);
        if (!run || cfg.remind === false || list.some((x) => x.since >= run.from - EARLY_MS)) { await forgetReminders(last); return 0; }
        const slot = Math.floor((now - run.from) / REMIND_EVERY_MS), key = run.from + "_" + slot;
        if (last.key === key || (now - run.from) % REMIND_EVERY_MS >= REMIND_LATE_MS) return 0;
        const snap = await db().collection(DUTY_LOG).where("start", ">=", workDayStart(cfg, now) - EARLY_MS - MAX_DUTY_MS).get();
        // خدمة بلا نهاية تُحسب لمن هو في الخدمة الآن فقط
        const log = snap.docs.filter((d) => (d.data() || {}).end || list.some((x) => x.logId === d.id)).map((d) => d.data());
        const own = log.filter((x) => x.start >= run.from - EARLY_MS);
        if ((cfg.staff || []).some((x) => x.uid !== cfg.supervisorUid && servedMs(own, x.uid, 0, now) >= SERVED_MS)) { await forgetReminders(last); return 0; }
        // حجز نصف الساعة هذه: تشغيلان في اللحظة نفسها لا يرسلان مرتين
        const mine = await db().runTransaction(async (tx) => {
            const c = await tx.get(remindRef());
            if (c.exists && (c.data() || {}).key === key) return false;
            tx.set(remindRef(), { key: key, purgeAt: now + 86400000 }, { merge: true });
            return true;
        });
        if (!mine) return 0;
        await forgetReminders(last);
        const who = remindList(cfg, list, log, run, now), hour = hourText(run.a), ids = {};
        for (const x of who) {
            const id = await notify(x.uid, slot ? "⏰ لم يبدأ أحد مناوبة " + hour : "⏰ حان موعد الخدمة: " + hour,
                "إن كانت هذه مناوبتك فابدأ الخدمة الآن.", "duty_remind", "staff.html");
            if (id) ids[x.uid] = id;
        }
        if (Object.keys(ids).length) await remindRef().update({ ids: ids });
        // بعد أول نصف ساعة: سطر واحد للمشرف في كل مناوبة (ويغني عنه سطر «توقفت خدمة … ولا أحد في الخدمة الآن»)
        if (slot && who.length) {
            const lateKey = "late_" + run.from;
            if (supKnows) await db().collection(ALERTS).doc(lateKey).set({ at: now, purgeAt: now + 86400000 });
            else await notifyOnce(lateKey, cfg.supervisorUid || AI_ADMIN_UID, "⏰ لم يبدأ أحد مناوبة " + hour, "", "duty", "staff.html");
        }
        return who.length;
    }

    /** كل دقيقة، فتصل التذكيرات ويخرج المندوب في الدقيقة نفسها التي حددها المدير */
    async function dutyTick() {
        const now = nowMs();
        const saved = await readConfig();
        if (!saved) return { skipped: true };
        const cfg = await ensureSupervisor(saved).catch(() => saved);
        const d = await db().collection(DUTY).doc("current").get();
        const r = await autoOffTick(cfg, onShift(cfg, d.exists ? d.data() : null), now);
        const reminded = await remindTick(cfg, r.stay, now, r.ended.length > 0 && !r.stay.length);
        return { autoOff: r.ended.length, reminded: reminded };
    }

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

    async function wipe(query, keepIf) {
        const old = (await query.limit(200).get()).docs.filter(keepIf || (() => true));
        if (!old.length) return;
        const b = db().batch();
        old.forEach((x) => b.delete(x.ref));
        await b.commit();
    }

    async function watchTick() {
        const fs = db();
        const now = nowMs();
        const saved = await readConfig();
        if (!saved) return { skipped: true };
        const stats = { released: 0, escSup: 0, escAdmin: 0, expired: 0 };

        // 0) من فقد صلاحيته أو أُوقف حسابه لا يبقى في الخدمة، وإبراهيم مشرف ما لم يختر المالك غيره
        const first = await fs.collection(DUTY).doc("current").get();
        const lost = await dropLostStaff(saved, first.exists ? first.data() : null).catch((e) => {
            logger.warn("lost staff", { err: String((e && e.message) || e).slice(0, 120) });
            return 0;
        });
        if (lost) stats.lost = lost;
        const base = lost ? await readConfig() : saved;
        const cfg = await ensureSupervisor(base).catch(() => base);
        const sup = cfg.supervisorUid || "";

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
        const duty = dSnap.exists ? dSnap.data() : null;
        const onDuty = onShift(cfg, duty);
        if (dutyList(duty).length > onDuty.length) await dropSupervisor(cfg).catch(() => { });
        const ns = await fs.collection(ALERTS).doc("nostaff").get();
        if (!onDuty.length && inHours(cfg, now) && ns.exists && (ns.data() || {}).since && now - ns.data().since >= NOSTAFF_ADMIN_MS) {
            await notifyOnce("nostaff_admin_" + ns.data().since, AI_ADMIN_UID, "🚨 لا يوجد مندوب منذ 10 دقائق",
                "عملاء ينتظرون الدفع ولا أحد في الخدمة.", "pay_alert", "admin-dashboard.html#duty");
        }

        // 3) طلب من صفحة قديمة (بلا مهلة 5 دقائق) لم يُدفع خلال 24 ساعة: تنتهي مهلته الآن ويحذفه lapseTick
        for (const st of ["none", "expired"]) {
            const stale = await fs.collection(ORDERS).where("status", "==", "new").where("pay.state", "==", st).limit(200).get();
            for (const d of stale.docs) {
                const o = d.data() || {};
                if (o.payBy || ((o.payTo && o.payTo.at) || o.createdAt || now) > now - PAY_HOLD_MS) continue;
                await d.ref.update({ payBy: now });
                stats.expired++;
            }
        }

        // 4) سجل الخدمة يومي (طلب المالك 2026-12-25): مع بداية يوم العمل يُمسح ما قبله، إلا خدمة لم تنته بعد
        const running = dutyList(duty).map((x) => x.logId);
        await wipe(fs.collection(DUTY_LOG).where("start", "<", workDayStart(cfg, now) - EARLY_MS), (x) => running.indexOf(x.id) === -1);

        // 5) تنظيف مفاتيح التنبيهات القديمة، والنسخ المخفية بعد يوم، وبقايا القسم الملغى
        for (const coll of [ALERTS, LAPSED]) await wipe(fs.collection(coll).where("purgeAt", "<=", now));
        await wipe(fs.collection(SALE_DUTY));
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

    // كل دقيقة: مهلة الدفع ومواعيد المناوبات. وبقية المراقبة كل 5 دقائق
    const payWatch = onSchedule({ schedule: "every 1 minutes", timeZone: "Africa/Tripoli", timeoutSeconds: 120 }, async (event) => {
        const lapsed = await lapseTick();
        const duty = await dutyTick().catch((e) => ({ dutyError: String((e && e.message) || e).slice(0, 160) }));
        const minute = Math.floor((Date.parse((event && event.scheduleTime) || "") || Date.now()) / 60000);
        if (minute % 5 === 0) logger.info("payWatch", Object.assign({ lapsed: lapsed }, duty, await watchTick()));
        else if (lapsed || duty.autoOff || duty.reminded || duty.dutyError) logger.info("payWatch", Object.assign({ lapsed: lapsed }, duty));
    });

    return {
        functions: {
            payConfigSave, adminSetStaffPin, staffChangePin, staffDuty, staffSetNumber, staffNumberOff, adminStaffRole,
            orderPayInfo, orderMarkPaid, orderStaffAction, orderRemove, payFeedSync, payWatch
        },
        _test: { senderFor, money, DEFAULT_WALLETS, DEFAULT_BANK, lapseTick, libyaMinutes, nextLibyaMidnight, hm, inRange, inHours, libyanMobile, normalizeConfig, dutyList, dutyDoc, onShift, serving, workDayStart, defaultSupervisor, sameFirstName, payNumbers, payList, hashPin, watchTick, dutyTick, shiftTimes, dayHours, hourText, currentShift, autoOffAt, remindList, feedDoc, REJECT_REASONS, CONFIRM_HOW }
    };
};
