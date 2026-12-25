/**
 * طلبات الشراء من الموقع (رقم طلب، رقم منتج، سعر رقمي) — المرحلة 1 من خطة صفحات البيع.
 *
 * - الزبون يضغط «تأكيد» → createOrder: السيرفر يقرأ المنتج والسعر وبيانات الزبون بنفسه داخل معاملة واحدة
 *   (لا يثق في الجهاز)، يحجز رقم طلب عشوائي فريد (MZ-7K4P9X) ويرجّعه. الضغط مرتين أو انقطاع النت لا
 *   يكرر الطلب (مفتاح ثابت لكل محاولة شراء، مربوط بالمنتج والمدة والطريقة). تنبيه المدير (CallMeBot) يُكتب
 *   في صندوق صادر ويُرسل من trigger، ولو فشل يعاود المجدول بمهلة متزايدة، مع حجز (lease) يمنع إرسالين معاً.
 * - السعر الأساسي = نص السعر في المنتج نفسه (المحرر والاستوديو والعروض كلها تكتبه)، وفرق طريقة الدفع في
 *   product_pricing/{productId}.deltas[planKey][method] بالدينار (+ أو -). فالعرض يحرّك كل الطرق معاً.
 *   الحساب بالقروش (أعداد صحيحة). سعر ملتبس أو نهائي ≤ 0 = بلا سعر رقمي («السعر يحتاج تأكيد»).
 * - المندوب يكتب رقم الطلب في لوحته → lookupOrderByRef يعبّي المنتج والمدة والسعر (بيانات الزبون مخفية
 *   جزئياً). تسجيل المبيعة وقفل الطلب في معاملة وحدة من لوحة المندوب، والقوانين (firestore.rules) تضمن
 *   أن الطلب ينقفل مرة وحدة مع مبيعة جديدة لنفس المندوب. حذف المبيعة يرجّع الطلب (orderUnlinkOnSaleDelete).
 * - adminLinkOrderSale: إصلاح يدوي للمدير (ربط مبيعة موجودة، مثلاً من نسخة قديمة، بطلب).
 * - مفتاح تشغيل/إيقاف: systemSettings/orders.enabled (المدير). مطفي = الموقع يرجع للطريقة القديمة.
 * - مهلة الدفع 5 دقائق لطلبات صندوق الدفع (payBy، طلب المالك 2026-12-25): الحذف والتنبيه المؤجل في payments.js.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");
const { bonusLive, monthsText, normDur } = require("./offers");
const { usdPrice, moneyText } = require("./usd");

const ORDERS = "orders";
const KEYS = "order_keys";
const USAGE = "order_usage";
const LOOKUP_RATE = "order_lookup_rate";
const OUTBOX = "wa_outbox";
const PRICING = "product_pricing";
const USD_PRICING = "usd_pricing";
const ADMIN_PHONE = "218945772649";

const ORDER_MIN_GAP_MS = 15 * 1000;  // طلب واحد كل 15 ثانية للحساب
const ORDER_DAILY_MAX = 15;          // في اليوم الليبي
const LOOKUP_WINDOW_MS = 60 * 60 * 1000;
const LOOKUP_MAX = 40;               // بحث المندوب برقم الطلب في الساعة
const ALERT_MAX_TRIES = 5;
const ALERT_BACKOFF_MIN = [2, 5, 15, 60]; // دقائق بين المحاولات
const ALERT_LEASE_MS = 90 * 1000;
const KEY_KEEP_MS = 7 * 86400000;
const PRICE_MAX_CENTS = 100000 * 100; // نفس حد قوانين المبيعات (100000 د.ل)
const LAPSED = "orders_lapsed";      // نسخة مخفية ليوم واحد من طلب حُذف لانتهاء مهلته (payments.js)
// مهلة الدفع (طلب المالك 2026-12-25): طلب لم يُدفع خلالها يُحذف من حساب العميل ومن لوحة المدير (payments.js)
const PAY_WINDOW_MS = 5 * 60 * 1000;

/** طرق الدفع الخمس كما يراها الزبون في الموقع (نفس الترتيب والأسماء). VIP يخفي «تحويل رصيد / كروت». */
const METHODS = {
    cards: { label: "تحويل رصيد / كروت", vip: false },
    sadad: { label: "سداد", vip: true },
    onepay: { label: "وان باي (OnePay)", vip: true },
    lypay: { label: "لي باي (LYPay)", vip: true },
    usdt: { label: "USDT", vip: true }
};
const METHOD_KEYS = Object.keys(METHODS);
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // بدون 0/O و1/I/L

// ------------------------------------------------------------------ تسعير (نفس firebase-config.js حرفياً)

function latinDigits(v) {
    return String(v === null || v === undefined ? "" : v)
        .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
        .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
}

/**
 * مفتاح المدة الصارم: '1m' / '3m' / '6m' / '12m' / 'life' أو '' (ملتبس = بلا سعر خاص بالطريقة).
 * الصيغة كاملة لازم تطابق (مع تعليق بين قوسين في الآخر مسموح): «3 أشهر»، «6 أشهر (نصف سنة)»،
 * «12 شهر (سنة)»، «سنة واحدة»، «شهر»، «مدى الحياة». «1.5 شهر» و«1 سنة و6 أشهر» و«3 أيام» = ''.
 */
function planDurationKey(text) {
    let d = latinDigits(text).replace(/\s+/g, " ").trim();
    if (!d) return "";
    d = d.replace(/\s*\([^()]*\)$/, "").trim();          // تعليق في الآخر: (نصف سنة)
    if (!d || /[()]/.test(d)) return "";
    if (/^(اشتراك\s+)?مدى (الحياة|الحياه)$|^lifetime$|^life ?time$/i.test(d)) return "life";
    let m = d.match(/^(\d{1,2}) ?(شهر|شهور|أشهر|اشهر|months?)$/i);
    if (m) { const n = Number(m[1]); return [1, 3, 6, 12].includes(n) ? n + "m" : ""; }
    if (/^(1 ?)?(سنة|سنه|عام|year)( ?(واحدة|واحده|واحد|كاملة|كامله|كامل))?$/i.test(d)) return "12m";
    if (/^(شهر|month)( ?(واحد|كامل))?$/i.test(d)) return "1m";
    return "";
}

/**
 * رقم السعر من نصه ('55 د.ل' → 55) أو null لو النص ملتبس. الصيغة كاملة لازم تطابق:
 * رقم موجب (فاصل آلاف صحيح فقط، كسر لخانتين) + عملة معروفة اختيارية + «فقط» اختيارية.
 */
function planPriceNumber(text) {
    let t = latinDigits(text).replace(/\s+/g, " ").trim();
    // 1,250 أو 1٬250 = ألف ومتين وخمسين. الفاصل يتشال بس داخل رقم صحيح (رقم قبله، 3 أرقام بعده):
    // «,500» و«LYD,500» تبقى ملتبسة (null). بدون lookbehind: متصفحات قديمة ما تعرفهاش.
    t = t.replace(/(^|[^\d٬,.])(\d{1,3}(?:[٬,]\d{3})+)(?![\d٬,])/g, function (m, pre, num) { return pre + num.replace(/[٬,]/g, ""); });
    t = t.replace(/٫/g, ".");
    const CUR = "(?:د\\.? ?ل\\.?|ل\\.? ?د\\.?|دينار(?: ليبي)?|lyd)";
    const re = new RegExp("^(?:فقط )?(?:" + CUR + " ?)?(\\d{1,6}(?:\\.\\d{1,2})?)(?: ?" + CUR + ")?(?: فقط)?$", "i");
    const m = t.match(re);
    if (!m) return null;
    const v = Number(m[1]);
    return v > 0 ? v : null;
}

function toCents(v) { return Math.round(Number(v) * 100); }

/** VIP بنفس قاعدة نافذة الشراء في الموقع (ui.js openModal): صنف vip، أو اسم فيه vip / مانجو / mango. */
function isVipProduct(p) {
    const n = String(p.name || "");
    return p.category === "vip" || /vip|mango/i.test(n) || n.indexOf("مانجو") !== -1;
}

/**
 * سعر الطريقة: الأساسي + الفرق، بالقروش. يرجع null لو السعر الأساسي ملتبس أو الناتج ≤ 0 أو فوق الحد.
 * لو خطتين مختلفتين في نفس المنتج لهم نفس مفتاح المدة، الفرق ما يتطبقش (يبقى الأساسي) لين المدير يوضّح.
 */
function computePrice(product, plan, pricing, method) {
    // عرض فات وقته (offers.js يرجّع السعر خلال 5 دقائق): الطلب ياخذ السعر الأصلي من الآن
    const expired = plan.offerId && plan.originalPrice && Number(plan.offerEnd) && Date.now() >= Number(plan.offerEnd);
    const base = planPriceNumber(expired ? plan.originalPrice : plan.price);
    if (base === null) return { priceNum: null, planKey: planDurationKey(plan.duration) };
    const planKey = planDurationKey(plan.duration);
    let deltaCents = 0;
    if (planKey) {
        const sameKey = (product.plans || []).filter((x) => x && planDurationKey(x.duration) === planKey);
        const row = pricing && pricing.deltas ? pricing.deltas[planKey] : null;
        const raw = row ? Number(row[method]) : 0;
        if (sameKey.length === 1 && Number.isFinite(raw)) deltaCents = toCents(raw);
    }
    const cents = toCents(base) + deltaCents;
    if (cents <= 0 || cents > PRICE_MAX_CENTS) return { priceNum: null, planKey: planKey, bad: true };
    return { priceNum: cents / 100, planKey: planKey };
}

// ------------------------------------------------------------------ أدوات

function libyaDay(ms) { return new Date((ms || Date.now()) + 2 * 3600 * 1000).toISOString().slice(0, 10); }
function line(v, max) { return String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").trim().slice(0, max); }

function newRef() {
    const bytes = crypto.randomBytes(6);
    let s = "";
    for (let i = 0; i < 6; i++) s += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
    return "MZ-" + s;
}

/** أي كتابة من المندوب ('mz7k4p9x' أو '7K4P9X' أو 'MZ - 7K4P9X') → 'MZ-7K4P9X' أو ''. */
function normalizeRef(v) {
    let s = latinDigits(v).toUpperCase().replace(/[\s\-_.·]/g, "");
    if (s.length === 8 && s.startsWith("MZ")) s = s.slice(2); // الجزء العشوائي نفسه ممكن يبدا بـ MZ
    if (!/^[A-Z0-9]{6}$/.test(s)) return "";
    return "MZ-" + s;
}

function maskPhone(p) {
    const s = String(p || "");
    return s.length >= 7 ? s.slice(0, 3) + "****" + s.slice(-3) : (s ? "****" : "");
}

function waLink(phone) {
    const raw = String(phone || "").trim();
    return "https://wa.me/" + (raw.startsWith("0") ? "218" + raw.slice(1) : raw);
}

function libyaDateTime(ms) {
    const d = new Date((ms || Date.now()) + 2 * 3600 * 1000);
    const p = (n) => String(n).padStart(2, "0");
    return p(d.getUTCDate()) + "/" + p(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear() + " - " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}

function priceLabel(order) {
    return order.priceNum !== null && order.priceNum !== undefined ? moneyText(order.priceNum, order.currency) : ((order.priceText || "") + " (السعر يحتاج تأكيد)").trim();
}

/** نص تنبيه المدير: نفس رسالة الموقع القديمة + رقم الطلب ورقم المنتج والسعر. */
function adminAlertText(o, at) {
    return "🛒 طلب شراء منتج من الموقع 😁\n\n" +
        "🧾 رقم الطلب: " + o.ref + "\n" +
        "👤 الاسم: " + o.customer.name + "\n" +
        "🏙️ المدينة: " + (o.customer.city || "") + "\n" +
        "📦 المنتج: " + o.productName + " (رقم المنتج: " + o.productId + ")\n" +
        "⏳ المدة: " + normDur(o.duration) + (o.bonusMonths ? " + 🎁 " + monthsText(o.bonusMonths) + " مجانًا (عرض)" : "") + "\n" +
        "💵 السعر: " + priceLabel(o) + "\n" +
        "💰 طريقة الدفع: " + o.methodLabel + "\n" +
        "📱 الهاتف:\n" + waLink(o.customer.phone) + "\n" +
        "📅 التاريخ الطلب: " + libyaDateTime(at);
}

/** ما يرجع للزبون صاحب الطلب. */
function publicOrder(o) {
    return {
        ref: o.ref, productId: o.productId, productName: o.productName, duration: o.duration, bonusMonths: o.bonusMonths || 0,
        priceNum: o.priceNum === undefined ? null : o.priceNum, priceText: o.priceText || "",
        currency: o.currency === "USD" ? "USD" : "LYD",
        method: o.method, methodLabel: o.methodLabel, payBy: o.payBy || 0,
        customer: { name: o.customer.name, phone: o.customer.phone, city: o.customer.city }
    };
}

/** انتهت مهلة دفعه (payBy) ولم يُدفع: يُعامل كأنه محذوف إلى أن يمسحه المراقب خلال دقيقة (payments.js) */
function orderLapsed(o, now) {
    const st = (o.pay && o.pay.state) || "none";
    return !!o.payBy && o.payBy <= now && o.status === "new" && (st === "none" || st === "expired");
}

function samePrice(a, b) {
    if (a === null || b === null) return a === b;
    return toCents(a) === toCents(b);
}

module.exports = function (deps) {
    const { AI_ADMIN_UID, logger, CALLMEBOT_KEY } = deps;
    const db = () => getFirestore();

    async function whoIs(request) {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        const uid = request.auth.uid;
        const [adminSnap, custSnap] = await Promise.all([
            uid === AI_ADMIN_UID ? null : db().collection("admins").doc(uid).get(),
            db().collection("customers").doc(uid).get()
        ]);
        const c = custSnap.exists ? custSnap.data() || {} : {};
        const isAdmin = uid === AI_ADMIN_UID || !!(adminSnap && adminSnap.exists);
        return { uid, isAdmin, isStaff: c.role === "staff", profile: custSnap.exists ? c : null };
    }

    async function sendCallMeBot(text) {
        if (deps.sendOverride) return deps.sendOverride(text); // اختبارات المحاكي فقط
        const key = CALLMEBOT_KEY.value();
        if (!key) throw new Error("no-key");
        const url = "https://api.callmebot.com/whatsapp.php?phone=" + ADMIN_PHONE +
            "&text=" + encodeURIComponent(text) + "&apikey=" + key;
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error("http-" + res.status);
    }

    /**
     * يحجز رسالة الصندوق (lease + claimId داخل معاملة) ويرسلها. الـtrigger ممكن يشتغل أكثر من مرة،
     * والمجدول ممكن يلقاها في نفس الوقت: الحجز يمنع إرسالين معاً. يرجع true لو انبعتت.
     */
    async function deliver(ref) {
        const fs = db();
        const claimId = crypto.randomBytes(8).toString("hex");
        const claimed = await fs.runTransaction(async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists) return null;
            const m = s.data() || {};
            const now = Date.now();
            if (m.status === "sent" || m.status === "dead" || m.status === "expired") return null;
            if (!m.text) {                                         // نصه تمسح (حساب الزبون انحذف): ما نبعتوش
                tx.update(ref, { status: "expired", nextAttemptAt: FieldValue.delete() });
                return null;
            }
            if ((m.leaseUntil || 0) > now) return null;           // حد ثاني ماسكها توا
            if ((m.nextAttemptAt || 0) > now) return null;
            if ((m.tries || 0) >= ALERT_MAX_TRIES) {
                tx.update(ref, { status: "dead", nextAttemptAt: FieldValue.delete() });
                return null;
            }
            tx.update(ref, { status: "sending", leaseUntil: now + ALERT_LEASE_MS, claimId: claimId, tries: (m.tries || 0) + 1 });
            return m;
        });
        if (!claimed) return false;
        let error = "";
        try {
            await sendCallMeBot(String(claimed.text || "").slice(0, 1500));
        } catch (e) {
            error = String((e && e.message) || e).slice(0, 120);
            logger.warn("order alert failed", { id: ref.id, err: error });
        }
        await fs.runTransaction(async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists || (s.data() || {}).claimId !== claimId) return; // الحجز انتهى وحد ثاني خذاها
            const tries = (s.data() || {}).tries || 1;
            if ((s.data() || {}).customerDeleted && error) {         // الحساب انحذف أثناء الإرسال: ما نعاودوش
                tx.update(ref, { status: "expired", lastError: error, leaseUntil: 0, nextAttemptAt: FieldValue.delete() });
            } else if (!error) {
                tx.update(ref, { status: "sent", sentAt: Date.now(), leaseUntil: 0, nextAttemptAt: FieldValue.delete() });
            } else if (tries >= ALERT_MAX_TRIES) {
                tx.update(ref, { status: "dead", lastError: error, leaseUntil: 0, nextAttemptAt: FieldValue.delete() });
            } else {
                const wait = ALERT_BACKOFF_MIN[Math.min(tries - 1, ALERT_BACKOFF_MIN.length - 1)] * 60000;
                tx.update(ref, { status: "failed", lastError: error, leaseUntil: 0, nextAttemptAt: Date.now() + wait });
            }
        });
        return !error;
    }

    // ------------------------------------------------------------------ الزبون: إنشاء طلب

    const createOrder = onCall({ timeoutSeconds: 30 }, async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        const uid = request.auth.uid;
        const d = request.data || {};
        const productId = String(d.productId || "");
        const duration = String(d.duration || "");
        const method = String(d.method || "");
        const key = String(d.key || "");
        const shown = d.shownPrice === null || d.shownPrice === undefined || d.shownPrice === "" ? null : Number(d.shownPrice);

        if (!/^[\w-]{1,150}$/.test(productId) || !duration.trim() || duration.length > 120) throw new HttpsError("invalid-argument", "bad-product");
        if (METHOD_KEYS.indexOf(method) === -1) throw new HttpsError("invalid-argument", "bad-method");
        if (!/^[A-Za-z0-9]{16,40}$/.test(key)) throw new HttpsError("invalid-argument", "bad-key");
        if (shown !== null && !Number.isFinite(shown)) throw new HttpsError("invalid-argument", "bad-price");

        const fs = db();
        const fingerprint = productId + "|" + duration.trim() + "|" + method;
        const keyRef = fs.collection(KEYS).doc(uid + "_" + key);
        const now = Date.now();
        const day = libyaDay(now);
        const dayRef = fs.collection(USAGE).doc(uid + "_" + day);
        const gapRef = fs.collection(USAGE).doc(uid);

        const result = await fs.runTransaction(async (tx) => {
            // 1) نفس المحاولة (ضغطتين أو انقطاع): نرجّع نفس الطلب حتى لو المفتاح طُفي بعدها
            const [k, ban] = await Promise.all([tx.get(keyRef), tx.get(fs.collection("banned_accounts").doc(uid))]);
            if (ban.exists) throw new HttpsError("permission-denied", "banned");
            if (k.exists) {
                const kd = k.data() || {};
                if (kd.fp && kd.fp !== fingerprint) throw new HttpsError("invalid-argument", "key-reuse");
                const o = await tx.get(fs.collection(ORDERS).doc(kd.ref));
                if (o.exists && !orderLapsed(o.data(), now)) return { order: o.data(), repeated: true };
            }
            // 2) كل القراءات المؤثرة داخل المعاملة: عرض ينشر أثناء الطلب ما يخليش سعر قديم يتسجل
            const [flag, cust, prod, pricingSnap, daySnap, gapSnap, usdSnap] = await Promise.all([
                tx.get(fs.collection("systemSettings").doc("orders")),
                tx.get(fs.collection("customers").doc(uid)),
                tx.get(fs.collection("products").doc(productId)),
                tx.get(fs.collection(PRICING).doc(productId)),
                tx.get(dayRef),
                tx.get(gapRef),
                method === "usdt" ? tx.get(fs.collection(USD_PRICING).doc("current")) : null
            ]);
            if (!(flag.exists && (flag.data() || {}).enabled === true)) throw new HttpsError("failed-precondition", "orders-off");
            if (!cust.exists) throw new HttpsError("failed-precondition", "no-profile");
            if (!prod.exists) throw new HttpsError("failed-precondition", "no-product");
            const p = prod.data() || {};
            // الحالة يختارها المدير بيده من الاستوديو (بلا علاقة بالمخزن): لا طلب جديد لمنتج متوقف
            if (p.state === "out") throw new HttpsError("failed-precondition", "product-out");
            if (p.state === "off" || p.state === "hide") throw new HttpsError("failed-precondition", "product-off");
            const plans = Array.isArray(p.plans) ? p.plans : [];
            const matches = plans.filter((x) => x && String(x.duration || "").trim() === duration.trim());
            if (matches.length !== 1) throw new HttpsError("failed-precondition", "no-plan");
            if (isVipProduct(p) && !METHODS[method].vip) throw new HttpsError("invalid-argument", "bad-method");
            const plan = matches[0];
            // USDT بالدولار من جدول المالك (usd.js) — لا علاقة له بسعر الدينار ولا بتخفيضات النسبة
            const isUsd = method === "usdt";
            let priced;
            if (isUsd) {
                const k = planDurationKey(plan.duration);
                const same = plans.filter((x) => x && planDurationKey(x.duration) === k).length;
                const v = usdPrice(p, productId, k, same, usdSnap && usdSnap.exists ? usdSnap.data() : null);
                if (v === null) throw new HttpsError("failed-precondition", "no-usd");
                priced = { priceNum: v, planKey: k };
            } else {
                priced = computePrice(p, plan, pricingSnap.exists ? pricingSnap.data() : null, method);
            }
            const currency = isUsd ? "USD" : "LYD";
            const priceText = isUsd ? moneyText(priced.priceNum, "USD") : line(plan.price, 40);

            // 3) السعر تغيّر من وقت ما فتح الزبون الصفحة (أو صار/بطّل ملتبس): نطلب تأكيد على الجديد
            if (!samePrice(shown, priced.priceNum)) return { priceChanged: true, priceNum: priced.priceNum, priceText: priceText, currency: currency };

            if (uid !== AI_ADMIN_UID) {
                if (((daySnap.exists ? daySnap.data().count : 0) || 0) >= ORDER_DAILY_MAX) throw new HttpsError("resource-exhausted", "daily");
                const lastAt = gapSnap.exists ? (gapSnap.data().lastAt || 0) : 0;
                if (now - lastAt < ORDER_MIN_GAP_MS) throw new HttpsError("resource-exhausted", "too-fast");
            }

            let ref = "", orderRef = null;
            for (let i = 0; i < 6 && !orderRef; i++) {
                const candidate = newRef();
                const r = fs.collection(ORDERS).doc(candidate);
                if (!(await tx.get(r)).exists) { ref = candidate; orderRef = r; }
            }
            if (!orderRef) throw new HttpsError("unavailable", "ref-busy");

            const c = cust.data() || {};
            const order = {
                ref: ref,
                uid: uid,
                customer: {
                    name: line([c.firstName, c.lastName].filter(Boolean).join(" ") || c.name || "", 80),
                    phone: line(c.phone, 15),
                    city: line(c.city, 40)
                },
                productId: productId,
                productName: line(p.name, 120),
                category: line(p.category, 20),
                duration: line(plan.duration, 60),
                // عرض «أشهر إضافية» شغال وقت الطلب (offers.js): المندوب يفعّل المدة + الأشهر الإضافية
                bonusMonths: bonusLive(plan, now),
                planKey: priced.planKey,
                priceNum: priced.priceNum,
                priceText: priceText,
                currency: currency,
                method: method,
                methodLabel: METHODS[method].label,
                status: "new",
                source: "site",
                createdAt: now,
                day: day
            };
            // صندوق الدفع مفعّل والصفحة تفتحه (box، من بيتا 2.3.6): للطلب مهلة دفع، ولا يصل تنبيهه إلى المدير إلا حين
            // يبدأ العميل الدفع أو ينتظر مندوباً (payments.js)، فالطلب المتروك لا يترك أثراً. صفحة أقدم تنتقل
            // إلى الواتساب مباشرة: بلا مهلة، والتنبيه فوري كما كان.
            const timed = d.box === 1 && (flag.data() || {}).payBox === true;
            if (timed) order.payBy = now + PAY_WINDOW_MS;
            tx.create(orderRef, order);
            tx.set(keyRef, { ref: ref, uid: uid, fp: fingerprint, createdAt: now, purgeAt: now + KEY_KEEP_MS });
            tx.set(dayRef, { uid: uid, day: day, count: FieldValue.increment(1), purgeAt: now + 3 * 86400000 }, { merge: true });
            tx.set(gapRef, { uid: uid, lastAt: now });
            if (!timed) tx.create(fs.collection(OUTBOX).doc(ref), {
                kind: "order", ref: ref, text: adminAlertText(order, now), status: "pending", tries: 0,
                createdAt: now, nextAttemptAt: now, leaseUntil: 0
            });
            return { order: order, repeated: false };
        });

        if (result.priceChanged) return { ok: false, priceChanged: true, priceNum: result.priceNum, priceText: result.priceText, currency: result.currency };
        if (!result.repeated) logger.info("order created", { ref: result.order.ref, productId: productId, method: method });
        return { ok: true, repeated: !!result.repeated, order: publicOrder(result.order) };
    });

    // ------------------------------------------------------------------ تنبيه المدير (صندوق صادر)

    const orderAlertSend = onDocumentCreated({ document: OUTBOX + "/{id}", secrets: [CALLMEBOT_KEY] }, async (event) => {
        if (!event.data) return;
        await deliver(event.data.ref);
    });

    // كل 10 دقائق: يعاود التنبيهات الفاشلة أو العالقة (مهلة متزايدة، 5 محاولات ثم «dead»)، وينظف
    // مفاتيح منع التكرار وعدّادات الحد القديمة. الاستعلام على nextAttemptAt وحده (فهرس تلقائي):
    // الرسائل المنتهية (sent/dead) ما عندهاش الحقل، فما تسدش الطابور على الجديدة.
    // 30 رسالة × 10 ثواني مهلة = 300 ثانية لو بالتتابع: نبعتوا 5 مع بعض ومهلة الدالة 5 دقائق
    const orderAlertRetry = onSchedule({ schedule: "every 10 minutes", timeZone: "Africa/Tripoli", secrets: [CALLMEBOT_KEY], timeoutSeconds: 300 }, async () => {
        const fs = db();
        const now = Date.now();
        const due = await fs.collection(OUTBOX).where("nextAttemptAt", "<=", now).orderBy("nextAttemptAt").limit(30).get();
        const work = [];
        for (const doc of due.docs) {
            const m = doc.data() || {};
            if (now - (m.createdAt || 0) > 2 * 86400000) {        // أقدم من يومين: ما عادش ينفع
                await doc.ref.update({ status: "expired", nextAttemptAt: FieldValue.delete() });
                continue;
            }
            if (m.status === "pending" && now - (m.createdAt || 0) < 60 * 1000) continue; // الـtrigger لسه شغال عليها
            work.push(doc.ref);
        }
        for (let i = 0; i < work.length; i += 5) {
            await Promise.all(work.slice(i, i + 5).map((r) => deliver(r).catch((e) => {
                logger.warn("order alert retry error", { id: r.id, err: String((e && e.message) || e).slice(0, 120) });
            })));
        }
        for (const coll of [KEYS, USAGE]) {
            const old = await fs.collection(coll).where("purgeAt", "<=", now).limit(300).get();
            if (old.empty) continue;
            const b = fs.batch();
            old.docs.forEach((x) => b.delete(x.ref));
            await b.commit();
        }
    });

    // ------------------------------------------------------------------ المندوب: البحث برقم الطلب

    const lookupOrderByRef = onCall(async (request) => {
        const who = await whoIs(request);
        if (!who.isAdmin && !who.isStaff) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        const ref = normalizeRef(request.data && request.data.ref);
        if (!ref) throw new HttpsError("invalid-argument", "bad-ref");
        const fs = db();
        if (!who.isAdmin) {
            // مندوب موقوف: الدور ممكن يبقى staff والجلسة صالحة لين تنتهي — الإيقاف يكفي
            if ((await fs.collection("banned_accounts").doc(who.uid).get()).exists) throw new HttpsError("permission-denied", "banned");
            const rateRef = fs.collection(LOOKUP_RATE).doc(who.uid);
            const now = Date.now();
            const ok = await fs.runTransaction(async (tx) => {
                const s = await tx.get(rateRef);
                const r = s.exists ? s.data() || {} : {};
                const fresh = !r.windowStart || now - r.windowStart > LOOKUP_WINDOW_MS;
                const count = fresh ? 0 : (r.count || 0);
                if (count >= LOOKUP_MAX) return false;
                tx.set(rateRef, { windowStart: fresh ? now : r.windowStart, count: count + 1 });
                return true;
            });
            if (!ok) throw new HttpsError("resource-exhausted", "lookup-limit");
        }
        const snap = await fs.collection(ORDERS).doc(ref).get();
        if (!snap.exists) throw new HttpsError("not-found", "no-order");
        const o = snap.data() || {};
        const cust = o.customer || {};
        return {
            ref: o.ref, status: o.status, productId: o.productId, productName: o.productName, category: o.category,
            duration: o.duration, bonusMonths: o.bonusMonths || 0, planKey: o.planKey || "", priceNum: o.priceNum === undefined ? null : o.priceNum,
            priceText: o.priceText || "", currency: o.currency === "USD" ? "USD" : "LYD",
            method: o.method, methodLabel: o.methodLabel, createdAt: o.createdAt,
            linked: !!o.saleId,
            customer: {
                name: who.isAdmin ? cust.name : String(cust.name || "").split(" ")[0],
                phone: who.isAdmin ? cust.phone : maskPhone(cust.phone)
            }
        };
    });

    // ------------------------------------------------------------------ الزبون: «طلباتي»
    // الزبون ما يقراش مجموعة الطلبات مباشرة (فيها ملاحظة المدير ورقم المندوب)، فالسيرفر يرجّعله طلباته
    // هو بس، آخر MY_ORDERS_MAX، وبالحقول اللي تخصه. الترتيب يحتاج فهرس (uid + createdAt)؛ لو لسه
    // ما انبناش نجيبوا أول 300 ونرتبوهم هنا حتى ما تطيحش الصفحة.

    const MY_ORDERS_MAX = 30;
    const toMs = (t) => (t && typeof t.toMillis === "function") ? t.toMillis() : (typeof t === "number" ? t : null);

    const myOrders = onCall({ timeoutSeconds: 20 }, async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        const uid = request.auth.uid;
        const col = db().collection(ORDERS);
        let docs;
        try {
            // طلبات مسحها الزبون (hiddenForCustomer) تنحسب في الحد: نجيبوا زيادة ونقصّوا بعد التصفية
            docs = (await col.where("uid", "==", uid).orderBy("createdAt", "desc").limit(MY_ORDERS_MAX * 2).get()).docs;
        } catch (e) {
            if (!(e && (e.code === 9 || /index/i.test(String(e.message || ""))))) throw e;
            logger.warn("myOrders: index (uid, createdAt) missing, using fallback");
            docs = (await col.where("uid", "==", uid).limit(300).get()).docs
                .sort((a, b) => ((b.get("createdAt") || 0) - (a.get("createdAt") || 0)))
                .slice(0, MY_ORDERS_MAX * 2);
        }
        const now = Date.now();
        const orders = docs.filter((d) => !d.get("hiddenForCustomer") && !orderLapsed(d.data() || {}, now)).slice(0, MY_ORDERS_MAX).map((d) => {
            const o = d.data() || {};
            const cust = o.customer || {};
            return {
                ref: o.ref || d.id, status: ["new", "paid", "done", "cancelled"].indexOf(o.status) === -1 ? "new" : o.status,
                productId: o.productId || "", productName: o.productName || "", duration: o.duration || "",
                bonusMonths: o.bonusMonths || 0,
                priceNum: o.priceNum === undefined ? null : o.priceNum, priceText: o.priceText || "",
                currency: o.currency === "USD" ? "USD" : "LYD",
                method: o.method || "", methodLabel: o.methodLabel || "",
                createdAt: toMs(o.createdAt), updatedAt: toMs(o.linkedAt) || toMs(o.updatedAt),
                // الدفع اليدوي (payments.js): حالة «دفعت» وسبب الرفض، بدون أرقام أو بيانات المندوب
                payState: (o.pay && o.pay.state) || "", rejectReason: (o.pay && o.pay.rejectReason) || "",
                hasPayTo: !!o.payTo, waiting: !!(o.waiting && o.waiting.open),
                // مهلة الدفع: العدّاد في السلة. wa: اختار الدفع عبر الواتساب
                payBy: o.payBy || 0, wa: !!o.waAt,
                customer: { name: cust.name || "", phone: cust.phone || "", city: cust.city || "" }
            };
        });
        return { orders: orders, now: now };
    });

    // ------------------------------------------------------------------ المدير: ربط يدوي (إصلاح)

    // مبيعة مسجلة بدون رقم الطلب (نسخة قديمة، أو المندوب نسي): المدير يربطها. تتسجل في المبيعة والطلب معاً.
    const adminLinkOrderSale = onCall(async (request) => {
        const who = await whoIs(request);
        if (!who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمدير فقط.");
        const ref = normalizeRef(request.data && request.data.ref);
        const saleId = String((request.data && request.data.saleId) || "");
        const force = !!(request.data && request.data.force === true);
        if (!ref || !/^[\w-]{6,80}$/.test(saleId)) throw new HttpsError("invalid-argument", "bad-args");
        const fs = db();
        const orderDoc = fs.collection(ORDERS).doc(ref);
        const saleDoc = fs.collection("transactions").doc(saleId);
        return fs.runTransaction(async (tx) => {
            const [o, s] = await Promise.all([tx.get(orderDoc), tx.get(saleDoc)]);
            if (!o.exists) throw new HttpsError("not-found", "no-order");
            if (!s.exists) throw new HttpsError("not-found", "no-sale");
            const order = o.data() || {}, sale = s.data() || {};
            if (sale.type !== "sale") throw new HttpsError("failed-precondition", "not-a-sale");
            if (order.saleId === saleId) return { ok: true, repeated: true };
            if (order.saleId) throw new HttpsError("already-exists", "order-used");
            if (sale.orderRef && sale.orderRef !== ref) throw new HttpsError("already-exists", "sale-used");
            if (["new", "paid"].indexOf(order.status) === -1) throw new HttpsError("failed-precondition", "bad-status");
            // مبيعة بكود شركة لها حسابها (حرق الكود ونسبة الشركة): ما تتربطش بطلب موقع
            if (sale.companyCode || sale.companyCodeId) throw new HttpsError("failed-precondition", "code-sale");
            // منتج أو مدة مختلفة: المدير لازم يأكد صراحة (force) — ممكن الزبون بدّل رأيه مع المندوب
            const sameProduct = String(sale.product || "") === String(order.productName || "");
            const samePlan = !!order.planKey && planDurationKey(sale.duration) === order.planKey;
            if (!(sameProduct && samePlan) && !force) {
                throw new HttpsError("failed-precondition", "mismatch", {
                    saleProduct: line(sale.product, 120), saleDuration: line(sale.duration, 60),
                    orderProduct: order.productName || "", orderDuration: order.duration || ""
                });
            }
            tx.update(orderDoc, {
                status: "done", statusBeforeDone: order.status, saleId: saleId, staffId: sale.staffId || "",
                linkedAt: Date.now(), linkedBy: who.uid
            });
            tx.update(saleDoc, { orderRef: ref, orderProductId: order.productId || "", orderPlanKey: order.planKey || "" });
            return { ok: true, repeated: false };
        });
    });

    // حذف مبيعة مربوطة بطلب: الطلب يرجع لحالته قبل التسجيل (جديد/مدفوع)، ويقدر مندوب يربطه من جديد
    // retry: فشل مؤقت بعد حذف المبيعة كان يخلي الطلب «تم» للأبد. بعد يوم نوقف المحاولات.
    const orderUnlinkOnSaleDelete = onDocumentDeleted({ document: "transactions/{transactionId}", retry: true }, async (event) => {
        const data = event.data ? event.data.data() : null;
        const ref = data && typeof data.orderRef === "string" ? normalizeRef(data.orderRef) : "";
        if (!ref) return;
        const age = Date.now() - Date.parse(event.time || "");
        if (age > 86400000) { logger.error("order unlink gave up", { ref: ref }); return; }
        const fs = db();
        const orderDoc = fs.collection(ORDERS).doc(ref);
        const saleDoc = fs.collection("transactions").doc(event.params.transactionId);
        await fs.runTransaction(async (tx) => {
            const [o, s] = await Promise.all([tx.get(orderDoc), tx.get(saleDoc)]);
            if (!o.exists || s.exists) return;                   // المبيعة رجعت (نفس المعرّف): ما نفكّوش الربط
            const order = o.data() || {};
            if (order.saleId !== event.params.transactionId) return;
            tx.update(orderDoc, {
                status: order.statusBeforeDone === "paid" ? "paid" : "new",
                saleId: FieldValue.delete(), staffId: FieldValue.delete(), linkedAt: FieldValue.delete(),
                linkedBy: FieldValue.delete(), statusBeforeDone: FieldValue.delete(),
                unlinkedAt: Date.now()
            });
        });
    });

    /**
     * حذف حساب زبون (deleteCustomer): طلباته تبقى للحسابات بدون اسمه ورقمه ومدينته، وتنبيه المدير اللي
     * لسه ما انبعتش ينطفي ونصه (فيه نفس البيانات) يتمسح. صفحات بترتيب ثابت (startAfter): تحديث
     * customerDeleted ما يغيرش شرط البحث، فالطريقة القديمة كانت ترجع لنفس الصفحة الأولى وتوقف.
     * يرمي الخطأ للي ناداها (تبان للمدير في نتيجة الحذف).
     */
    async function anonymizeCustomerOrders(target) {
        const fs = db();
        let cleared = 0, last = null, finished = false;
        for (let round = 0; round < 100; round++) {
            let q = fs.collection(ORDERS).where("uid", "==", target).orderBy("__name__").limit(200);
            if (last) q = q.startAfter(last);
            const page = await q.get();
            if (page.empty) { finished = true; break; }
            last = page.docs[page.docs.length - 1];
            const outs = await fs.getAll(...page.docs.map((d) => fs.collection(OUTBOX).doc(d.id)));
            const b = fs.batch();
            page.docs.forEach((d) => {
                if ((d.data() || {}).customerDeleted) return;
                b.update(d.ref, { customer: { name: "حساب محذوف", phone: "", city: "" }, customerDeleted: true });
                cleared++;
            });
            outs.forEach((o) => {
                if (!o.exists) return;
                const st = (o.data() || {}).status;
                const upd = { text: "", customerDeleted: true };
                if (st !== "sent" && st !== "dead") { upd.status = "expired"; upd.nextAttemptAt = FieldValue.delete(); }
                b.update(o.ref, upd);
            });
            await b.commit();
            if (page.size < 200) { finished = true; break; }
        }
        // نسخ مخفية من طلبات انتهت مهلتها (تُمسح وحدها بعد يوم): لا تبقى فيها بياناته
        const late = await fs.collection(LAPSED).where("uid", "==", target).limit(300).get();
        if (!late.empty) { const b = fs.batch(); late.docs.forEach((x) => b.delete(x.ref)); await b.commit(); }
        // أكثر من 20000 طلب: ما نقولوش «تم» وفي طلبات باقية ببياناته (يبان للمدير في نتيجة الحذف)
        if (!finished && last) throw new Error("incomplete after " + cleared + " orders");
        return cleared;
    }

    return {
        anonymizeCustomerOrders,
        functions: { createOrder, orderAlertSend, orderAlertRetry, lookupOrderByRef, myOrders, adminLinkOrderSale, orderUnlinkOnSaleDelete },
        _test: { deliver, planDurationKey, planPriceNumber, computePrice, normalizeRef, maskPhone, isVipProduct, newRef, adminAlertText, samePrice }
    };
};
// يستعملها payments.js (المهلة، والتنبيه المؤجل)
Object.assign(module.exports, { PAY_WINDOW_MS, LAPSED, OUTBOX, USAGE, orderLapsed, adminAlertText });
