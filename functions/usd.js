'use strict';
/**
 * أسعار الدفع بـ USDT بالدولار (طلب المالك 2026-12-25).
 * سعر USDT ليس تحويلاً من الدينار، بل جدول خاص:
 * - حسب الفئة والمدة: iptv_3m، smart_12m، vip1_6m... (نفس مجموعات جدول النقاط في firebase-config.js)
 * - واستثناء لمنتج بعينه: products[رقم المنتج][مفتاح المدة]. القيمة 0 = USDT غير متاح لهذه المدة.
 * - سعر الدولار ثابت: تخفيضات الاستوديو بالنسبة لا تغيّره، وعروض «الأشهر الإضافية» تبقى كما هي.
 * - المستند usd_pricing/current (المالك فقط يكتبه). إن لم يوجد تُستعمل أسعار المالك الافتراضية أدناه.
 * نسخة العميل في firebase-config.js (window.mzUsdPrice) — يجب أن تبقى مطابقة حرفياً.
 */
const DEFAULT_USD = {
    iptv_3m: 5, iptv_6m: 8, iptv_12m: 15,
    smart_12m: 5, smart_life: 10,
    vip1_3m: 15, vip1_6m: 25, vip1_12m: 45,
    vip2_1m: 10, vip2_3m: 16, vip2_12m: 50
};
const USD_GROUPS = ["iptv", "smart", "vip1", "vip2"];
const USD_KEYS = ["1m", "3m", "6m", "12m", "life"];
const USD_MAX = 10000;

/** «VIP 1» → vip1، «باقة VIP 2» → vip2 (نفس _vipTier في firebase-config.js). */
function vipTier(productName) {
    const n = String(productName || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).toLowerCase();
    const m = n.match(/vip[\s._-]*(\d+)?/);
    if (!m) return "";
    if (!m[1]) return n.replace(/باقات|باقة|سيرفر|service|server/g, "").trim() === "vip" ? "vip1" : "";
    return m[1] === "1" ? "vip1" : (m[1] === "2" ? "vip2" : "");
}

/** مجموعة المنتج في جدول الدولار: iptv / smart / vip1 / vip2 أو '' (قسم جديد = استثناء المنتج فقط). */
function usdGroup(product) {
    const c = String((product && product.category) || "");
    if (c === "iptv") return "iptv";
    if (c === "smartApps" || c === "smart") return "smart";
    if (c === "vip") return vipTier(product && product.name);
    return "";
}

function cleanUsd(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > USD_MAX) return null;
    return Math.round(n * 100) / 100;
}

/**
 * سعر الدولار للخطة، أو null (غير متاح بـ USDT).
 * planKey: مفتاح المدة الصارم (planDurationKey). sameKeyCount: عدد خطط المنتج بنفس المفتاح (لازم 1).
 */
function usdPrice(product, productId, planKey, sameKeyCount, doc) {
    if (!planKey || sameKeyCount !== 1) return null;
    const d = doc && typeof doc === "object" ? doc : null;
    const groups = d && d.groups && typeof d.groups === "object" ? d.groups : DEFAULT_USD;
    const prod = d && d.products && typeof d.products === "object" ? d.products[productId] : null;
    if (prod && typeof prod === "object" && Object.prototype.hasOwnProperty.call(prod, planKey)) {
        const v = cleanUsd(prod[planKey]);
        if (v !== null) return v > 0 ? v : null;            // 0 = غير متاح لهذا المنتج
    }
    const g = usdGroup(product);
    if (!g) return null;
    const v = cleanUsd(groups[g + "_" + planKey]);
    return v !== null && v > 0 ? v : null;
}

/** نص المبلغ بعملة الطلب: «15 $» أو «50 د.ل». */
function moneyText(num, currency) {
    return num + (currency === "USD" ? " $" : " د.ل");
}

module.exports = { DEFAULT_USD, USD_GROUPS, USD_KEYS, USD_MAX, vipTier, usdGroup, usdPrice, cleanUsd, moneyText };
