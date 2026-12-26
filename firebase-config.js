// =============================================
// إعداد وتهيئة Firebase
// يحتوي على:
// - إعدادات الاتصال بـ Firebase
// - تهيئة Firestore و Auth و Functions
// - دوال المصادقة (تسجيل / دخول / خروج)
// - دوال حفظ بيانات العميل في Firestore
// - مستمع حالة المصادقة (onAuthStateChanged)
// =============================================

// إعدادات مشروع Firebase - AlMeZ0 Servers
var firebaseConfig = {
    apiKey: "AIzaSyB5khMxwG1MfG8mJBg3hZYo5nBfbWBR9hE",
    authDomain: "almez0-servers.firebaseapp.com",
    projectId: "almez0-servers",
    storageBucket: "almez0-servers.firebasestorage.app",
    messagingSenderId: "991150710552",
    appId: "1:991150710552:web:fe7b8bf1ec30441b11c86d"
};

// تهيئة تطبيق Firebase وخدماته
// ملاحظة: متغيرات هذا الملف كلها var عن قصد. لو مكتبة Firebase ما تحمّلتش (بلا إنترنت، أو متصفح شاشة قديم
// ما يقراش المكتبة) الملف يوقف هنا، ومع const/let كانت المتغيرات تقعد «محجوزة» وأي typeof db في باقي
// الملفات يرمي خطأ ويوقّف ui.js كامل (لا نافذة دخول ولا أزرار). مع var تقعد undefined بس والموقع يكمل.
if (typeof firebase === 'undefined') {
    window.__mzFirebaseMissing = true;
    throw new Error('Firebase SDK not loaded (offline or unsupported browser)');
}
firebase.initializeApp(firebaseConfig);
var db = firebase.firestore();
window.db = db;

var ADMIN_UID = "7Rfvdr6GpwPcY9uDQwX0fIuWeRv1";
window.ADMIN_UID = ADMIN_UID;

// دالة حماية النصوص وتطهير HTML عالمية
window.escapeHtml = function (str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

// تفعيل الكاش المحلي للفايربيز (Offline Persistence) مع دعم التبويبات المتعددة لسرعة صاروخية
db.enablePersistence({ synchronizeTabs: true }).catch(function (err) {
    if (err.code == 'failed-precondition') {
        console.warn("Multiple tabs open without persistence sync.");
    } else if (err.code == 'unimplemented') {
        console.warn("The current browser does not support all of the features required to enable persistence");
    }
});

// =============================================
// نسخة من جلسة الدخول لا يمسحها ضيق التخزين
// متصفح أندرويد (وصفحة الموقع داخل البرنامج) يمسح بيانات المواقع في IndexedDB وحده حين يقل الفراغ عن 10% من
// ذاكرة الجهاز، وهناك يحفظ Firebase جلسة الدخول: فيُطلب من العميل تسجيل الدخول من جديد كل مرة وكأنه طُرد من
// حسابه (شاشة 4GB بقي فيها 168MB، ديسمبر 2026). localStorage لا يُمسح معها: نحفظ نسخة هناك ونعيدها قبل أن يقرأ
// Firebase جلسته. تسجيل الخروج، وانتهاء الجلسة الحقيقي في السيرفر، يمسحان النسخة.
// =============================================
var mzSession = (function () {
    var KEY = 'mz_auth_copy', FB = 'firebase:authUser:' + firebaseConfig.apiKey + ':[DEFAULT]';
    var last = null, triedAt = 0;
    function read() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
    function clear() { last = null; try { localStorage.removeItem(KEY); } catch (e) { } }
    // إن كانت الجلسة الأصلية موجودة يقدّمها Firebase ويمسح هذه وحده
    try { if (read() && !localStorage.getItem(FB)) localStorage.setItem(FB, read()); } catch (e) { }
    return {
        clear: clear,
        save: function (user) {
            last = user;
            try { var j = JSON.stringify(user.toJSON()); if (j !== read()) localStorage.setItem(KEY, j); } catch (e) { }
        },
        /**
         * Firebase يقول «لا مستخدم» ولم يطلب أحد الخروج. مُسح التخزين والصفحة مفتوحة: الجلسة ما زالت صالحة في
         * السيرفر فنعيدها. أُبطلت الجلسة فعلاً (كلمة مرور تغيّرت، حساب موقوف): ننادي ended. true = ننتظر النتيجة.
         */
        recover: function (ended) {
            var user = last;
            if (!read()) return false;
            // النسخة أُعيدت مع فتح الصفحة ورفضها السيرفر، أو عادت المشكلة فوراً: لا نحاول بلا نهاية
            if (!user || window.__almezo_explicit_logout || Date.now() - triedAt < 60000) { clear(); return false; }
            triedAt = Date.now();
            user.getIdToken(true).catch(function (e) {
                if (!e || e.code !== 'auth/network-request-failed') throw e; // بلا إنترنت لا نحكم بانتهائها
            }).then(function () {
                if (!read() || auth.currentUser) return; // خرج، أو دخل من جديد أثناء الفحص
                return auth.updateCurrentUser(user).catch(function (e) { console.warn('session restore:', e && e.code); });
            }, function () { clear(); ended(); });
            return true;
        }
    };
})();

var auth = firebase.auth();
window.auth = auth;
(function () {
    if (typeof auth.signOut === 'function') {
        var signOut = auth.signOut;
        auth.signOut = function () { mzSession.clear(); return signOut.apply(auth, arguments); };
    }
    // مع كل تجديد للجلسة أيضاً: تغيير كلمة المرور يبدّل رمزها
    if (typeof auth.onIdTokenChanged === 'function') auth.onIdTokenChanged(function (u) { if (u) mzSession.save(u); });
})();

// ضمان تثبيت الجلسة محلياً (LOCAL Persistence) ليعمل مع IndexedDB و LocalStorage كـ Fallback
// خصوصاً على الشاشات الصينية ونسخ WebView القديمة
try {
    if (typeof firebase.auth.Auth.Persistence !== 'undefined' && firebase.auth.Auth.Persistence.LOCAL) {
        auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function (e) {
            console.warn('Auth setPersistence warning:', e && e.message);
        });
    }
} catch (e) { }

// جعل الـ Functions اختيارية لتفادي توقف السكربت في الصفحات التي لا تحمله
var functions = null;
if (typeof firebase !== 'undefined' && typeof firebase.functions === 'function') {
    functions = firebase.functions();
} else {
    console.warn("تنبيه: Firebase Functions SDK غير محمل في هذه الصفحة، تم تخطيه.");
}
window.functions = functions;

// =============================================
// نظام مركز التحكم الشامل في قوانين وعمولات المناديب
// يُستخدم من صفحة المدير (admin-dashboard.js) وصفحة المندوب (staff.js) معاً
// =============================================
var DEFAULT_STAFF_RULES = {
    commissions: {
        iptv_3m: 9,
        iptv_6m: 12,
        iptv_12m: 15,
        smart_12m: 10,
        smart_life: 20,
        vip_default: 7.5
    },
    profitSharing: {
        mode: 'equal', // 'equal' أو 'custom'
        eligibleStaff: ['اسلام', 'ايوب', 'اسامه'],
        customPercents: {
            'اسلام': 33.33,
            'ايوب': 33.33,
            'اسامه': 33.34
        },
        excludedStaff: ['ابراهيم']
    },
    transfers: {
        debtCreditFactor: 0.75
    },
    companyDefaults: {
        almezoPercent: 85,
        companyPercent: 15
    },
    weekCycle: {
        startDay: 6, // 6 = السبت
        autoRollover: true
    },
    // نقاط المخزن لكل مبيعة (تُكتب وحدها في صفحة المندوب). null = المدة لا تُباع في هذه الباقة
    points: {
        iptv_3m: 1,
        iptv_6m: 2,
        iptv_12m: 4,
        smart_12m: 1,
        smart_life: 2,
        vip1_1m: null,
        vip1_3m: 13,
        vip1_6m: 22,
        vip1_12m: 40,
        vip2_1m: 6,
        vip2_3m: 15,
        vip2_6m: null,
        vip2_12m: 46
    }
};

window.DEFAULT_STAFF_RULES = DEFAULT_STAFF_RULES;
window.currentStaffRules = JSON.parse(JSON.stringify(DEFAULT_STAFF_RULES));

try {
    const cachedRules = localStorage.getItem('almezo_staff_rules');
    if (cachedRules) {
        const parsed = JSON.parse(cachedRules);
        window.currentStaffRules = {
            commissions: Object.assign({}, DEFAULT_STAFF_RULES.commissions, parsed.commissions || {}),
            profitSharing: Object.assign({}, DEFAULT_STAFF_RULES.profitSharing, parsed.profitSharing || {}),
            transfers: Object.assign({}, DEFAULT_STAFF_RULES.transfers, parsed.transfers || {}),
            companyDefaults: Object.assign({}, DEFAULT_STAFF_RULES.companyDefaults, parsed.companyDefaults || {}),
            weekCycle: Object.assign({}, DEFAULT_STAFF_RULES.weekCycle, parsed.weekCycle || {}),
            points: Object.assign({}, DEFAULT_STAFF_RULES.points, parsed.points || {})
        };
    }
} catch (e) {}

if (typeof db !== 'undefined') {
    db.collection('systemSettings').doc('staffRules').onSnapshot(doc => {
        if (doc.exists) {
            const data = doc.data() || {};
            window.currentStaffRules = {
                commissions: Object.assign({}, DEFAULT_STAFF_RULES.commissions, data.commissions || {}),
                profitSharing: Object.assign({}, DEFAULT_STAFF_RULES.profitSharing, data.profitSharing || {}),
                transfers: Object.assign({}, DEFAULT_STAFF_RULES.transfers, data.transfers || {}),
                companyDefaults: Object.assign({}, DEFAULT_STAFF_RULES.companyDefaults, data.companyDefaults || {}),
                weekCycle: Object.assign({}, DEFAULT_STAFF_RULES.weekCycle, data.weekCycle || {}),
                points: Object.assign({}, DEFAULT_STAFF_RULES.points, data.points || {})
            };
            try { localStorage.setItem('almezo_staff_rules', JSON.stringify(window.currentStaffRules)); } catch (e) {}
        }
        window.dispatchEvent(new CustomEvent('staffRulesChanged', { detail: window.currentStaffRules }));
    }, err => {
        console.warn('⚠️ تعذر تحميل قوانين المناديب من Firestore، تم تفعيل القواعد المحفوظة/الافتراضية:', err);
    });
}

window.saveStaffRules = async function (newRules) {
    // 1. الحفظ الفوري محلياً لضمان عدم ضياع التعديلات وتحديث كل الحسابات فوراً
    try {
        localStorage.setItem('almezo_staff_rules', JSON.stringify(newRules));
        window.currentStaffRules = Object.assign({}, window.currentStaffRules || {}, newRules);
        window.dispatchEvent(new CustomEvent('staffRulesChanged', { detail: window.currentStaffRules }));
    } catch (e) {
        console.warn('localStorage error:', e);
    }

    // 2. الحفظ المتزامن في فايربيس
    if (typeof db !== 'undefined') {
        try {
            await db.collection('systemSettings').doc('staffRules').set(newRules, { merge: true });
        } catch (err) {
            console.warn('⚠️ Firestore error while saving staff rules:', err);
            const isPermError = (err.code === 'permission-denied') ||
                                (err.message && (err.message.includes('permission') || err.message.includes('Missing or insufficient')));
            
            if (isPermError) {
                console.info('✓ تم اعتماد القوانين وتطبيقها محلياً بنجاح (سيتزامن مع السحابة فور تسجيل الدخول كمسؤول).');
                return;
            }
            throw err;
        }
    }
};

/** باقة VIP من اسم المنتج: 'vip1' أو 'vip2'، أو '' إن كان الاسم غير واضح (لا نخمّن). */
function _vipTier(productName) {
    const n = String(productName || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).toLowerCase();
    const m = n.match(/vip[\s._-]*(\d+)?/);
    if (!m) return '';
    // «VIP» بلا رقم = الباقة الأولى، لكن اسم فيه كلمة ثانية (مثل VIP Pro) منتج آخر لا نعرف نقاطه
    if (!m[1]) return n.replace(/باقات|باقة|سيرفر|service|server/g, '').trim() === 'vip' ? 'vip1' : '';
    return m[1] === '1' ? 'vip1' : (m[1] === '2' ? 'vip2' : '');
}

/**
 * المدة كما تظهر للزبون (طلب المالك 2026-12-24): بالأشهر دائماً، بلا كلمة «سنة».
 * «12 شهر (سنة)» = «12 شهر»، «6 أشهر (نصف سنة)» = «6 أشهر»، «سنة واحدة» = «12 شهر».
 * للعرض فقط: القيمة المخزنة تبقى كما هي لمطابقة الطلبات (نفس normDur في functions/offers.js).
 */
window.mzDur = function (v) {
    var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    s = s.replace(/\s*\((?:نصف |نص )?(?:سنة|سنه|عام)(?: واحدة| واحده| واحد| كاملة| كامل)?\)\s*/g, ' ').trim();
    if (/^(?:1 ?)?(?:سنة|سنه|عام)(?: ?(?:واحدة|واحده|واحد|كاملة|كامله|كامل))?$/.test(s)) return '12 شهر';
    if (/^(?:نصف|نص) (?:سنة|سنه|عام)$/.test(s)) return '6 أشهر';
    if (/^(?:سنتان|سنتين|عامان|عامين)$/.test(s)) return '24 شهر';
    if (s === 'شهرين') return 'شهران';
    return s;
};
/** «شهر» / «شهران» / «3 أشهر» … «11 شهرًا» (نفس monthsText في functions/offers.js). */
window.mzMonthsText = function (n) {
    n = Number(n) || 0;
    return n === 1 ? 'شهر' : n === 2 ? 'شهران' : (n >= 3 && n <= 10 ? n + ' أشهر' : n + ' شهرًا');
};
/** عرض «أشهر إضافية» شغال الآن على الخطة: عدد الأشهر، أو 0 (عرض فات وقته = 0). */
window.mzBonusMonths = function (plan) {
    var n = plan ? Number(plan.bonusMonths) : 0;
    // قد يجتمع على الباقة تخفيض وأشهر مجانية من عرضين: وقت الأشهر حينها في bonusEnd (functions/offers.js)
    if (!(n > 0) || !(plan.bonusId || plan.offerId)) return 0;
    var end = Number(plan.bonusId ? plan.bonusEnd : plan.offerEnd);
    return end && Date.now() >= end ? 0 : n;
};

/** عدد أشهر المدة («12 شهر» → 12، «شهر واحد» → 1، «شهران» → 2)، أو 0 إن لم تكن بالأشهر (مثل «مدى الحياة»). */
window.mzDurMonths = function (duration) {
    var t = typeof window.mzDur === 'function' ? window.mzDur(duration) : String(duration || '').trim();
    var m = t.match(/^(\d{1,2})(?!\d)/);
    if (m) return Number(m[1]);
    if (/^شهر(?: واحد)?$/.test(t)) return 1;
    return /^شهر[اي]ن$/.test(t) ? 2 : 0;
};

/** مدة الطلب كما يراها المندوب والمدير، مع الأشهر المجانية: «12 شهر + 🎁 شهران مجانًا (المجموع 14 شهرًا)». */
window.mzOrderDur = function (duration, bonus) {
    var text = window.mzDur(duration), n = Number(bonus) || 0, base = window.mzDurMonths(duration);
    return n > 0 ? text + ' + 🎁 ' + window.mzMonthsText(n) + ' مجانًا' + (base ? ' (المجموع ' + window.mzMonthsText(base + n) + ')' : '') : text;
};

/** مفتاح المدة: '1m' / '3m' / '6m' / '12m' / 'life' أو ''. */
function _durationKey(duration) {
    const d = String(duration || '').trim();
    if (/مدى|life/i.test(d)) return 'life';
    if (/^12(?!\d)|سنة|عام/.test(d)) return '12m';
    if (/^6(?!\d)/.test(d)) return '6m';
    if (/^3(?!\d)/.test(d)) return '3m';
    if (/^1(?!\d)|شهر واحد/.test(d)) return '1m';
    return '';
}

/**
 * نقاط المخزن للمبيعة — المصدر الوحيد (صفحة المندوب والبيع بالكود).
 * ترجع {points: رقم أو null, reason}: reason = 'unknown' منتج غير معروف، 'none' لا نقاط لهذه المدة.
 */
window.getSalePoints = function (category, productName, duration) {
    const table = (window.currentStaffRules && window.currentStaffRules.points) || DEFAULT_STAFF_RULES.points;
    const key = _durationKey(duration);
    let group = '';
    if (category === 'iptv') group = 'iptv';
    else if (category === 'smartApps' || category === 'smart') group = 'smart';
    else if (category === 'vip') group = _vipTier(productName);
    if (!group || !key) return { points: null, reason: 'unknown' };
    const raw = table[group + '_' + key];
    const n = (raw === null || raw === undefined || raw === '') ? NaN : Number(raw);
    return n > 0 ? { points: n, reason: '' } : { points: null, reason: 'none' };
};

/**
 * سعر الموقع لمبيعة المندوب: من خطط المنتج (products → plans).
 * محافظ عمداً: يرجع رقم فقط لما يكون الأمر واضح، وإلا null والخانة تنفتح للمندوب (سعر غلط أسوأ من خانة فاضية):
 * - المدة لازم تكون أشهر/سنة/مدى الحياة صريحة (لا أيام ولا أسابيع)، "6 أشهر (نصف سنة)" = 6 أشهر.
 * - نص السعر فيه رقم واحد بس ("55 د.ل"، "٥٥"، "1,250"). "خصم 10% والسعر 55" أو "كان 70 والآن 55" = null.
 * - كسر بثلاث خانات ("1.250") ملتبس (ألف ومية وخمسين أو دينار وربع) = null.
 * - منتجين بنفس الاسم في نفس الصنف، أو سعرين مختلفين لنفس المدة = null.
 */
function _latinDigits(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
}
// نفس functions/orders.js حرفياً (السيرفر يحسب سعر الطلب بنفس القاعدة). الصيغة كاملة لازم تطابق:
// «3 أشهر»، «6 أشهر (نصف سنة)»، «12 شهر (سنة)»، «سنة واحدة»، «شهر»، «مدى الحياة».
// «1.5 شهر» و«1 سنة و6 أشهر» و«3 أيام» و«شهرين» = '' (ملتبس: ما نخمّنوش).
function _planDurationKey(text) {
    let d = _latinDigits(text).replace(/\s+/g, ' ').trim();
    if (!d) return '';
    d = d.replace(/\s*\([^()]*\)$/, '').trim();
    if (!d || /[()]/.test(d)) return '';
    if (/^(اشتراك\s+)?مدى (الحياة|الحياه)$|^lifetime$|^life ?time$/i.test(d)) return 'life';
    const m = d.match(/^(\d{1,2}) ?(شهر|شهور|أشهر|اشهر|months?)$/i);
    if (m) { const n = Number(m[1]); return [1, 3, 6, 12].includes(n) ? n + 'm' : ''; }
    if (/^(1 ?)?(سنة|سنه|عام|year)( ?(واحدة|واحده|واحد|كاملة|كامله|كامل))?$/i.test(d)) return '12m';
    if (/^(شهر|month)( ?(واحد|كامل))?$/i.test(d)) return '1m';
    return '';
}
// رقم موجب (فاصل آلاف صحيح فقط، كسر لخانتين) + عملة معروفة اختيارية + «فقط» اختيارية، وغير هكي null:
// «-55» و«.50» و«1٬25» و«55 للزبائن الجدد» و«50-60» = null.
function _planPriceNumber(text) {
    let t = _latinDigits(text).replace(/\s+/g, ' ').trim();
    // الفاصل يتشال بس داخل رقم صحيح: «,500» و«LYD,500» ملتبسة (نفس السيرفر، بدون lookbehind)
    t = t.replace(/(^|[^\d٬,.])(\d{1,3}(?:[٬,]\d{3})+)(?![\d٬,])/g, function (m, pre, num) { return pre + num.replace(/[٬,]/g, ''); }).replace(/٫/g, '.');
    const CUR = '(?:د\\.? ?ل\\.?|ل\\.? ?د\\.?|دينار(?: ليبي)?|lyd)';
    const m = t.match(new RegExp('^(?:فقط )?(?:' + CUR + ' ?)?(\\d{1,6}(?:\\.\\d{1,2})?)(?: ?' + CUR + ')?(?: فقط)?$', 'i'));
    if (!m) return null;
    const v = Number(m[1]);
    return v > 0 ? v : null;
}
window.MizoPlanPrice = function (category, productName, duration) {
    const want = _planDurationKey(duration);
    if (!want || !productName) return null;
    const data = window.allProductsData || {};
    const list = data[category === 'smart' ? 'smartApps' : category] || [];
    const same = list.filter(x => x && x.name === productName);
    if (same.length !== 1 || !Array.isArray(same[0].plans)) return null;
    let found = null;
    for (const plan of same[0].plans) {
        if (!plan || _planDurationKey(plan.duration) !== want) continue;
        // عرض فات وقته والسيرفر لسه ما رجّعش السعر: السعر الأصلي (نفس functions/orders.js)
        const expired = plan.offerId && plan.originalPrice && Number(plan.offerEnd) && Date.now() >= Number(plan.offerEnd);
        const v = _planPriceNumber(expired ? plan.originalPrice : plan.price);
        if (v === null) return null; // مدة مطابقة بسعر غير واضح: ما نخمّنوش من خطة ثانية
        if (found !== null && found !== v) return null;
        found = v;
    }
    return found;
};

// ============ أسعار USDT بالدولار (طلب المالك 2026-12-25) — نفس functions/usd.js حرفياً ============
// جدول حسب الفئة والمدة (iptv_3m، smart_12m، vip1_6m...) + استثناء لمنتج (0 = غير متاح). سعر الدولار ثابت:
// تخفيضات النسبة لا تغيّره. المستند usd_pricing/current، وإن لم يوجد فأسعار المالك هذه.
var MZ_USD_DEFAULT = {
    iptv_3m: 5, iptv_6m: 8, iptv_12m: 15,
    smart_12m: 5, smart_life: 10,
    vip1_3m: 15, vip1_6m: 25, vip1_12m: 45,
    vip2_1m: 10, vip2_3m: 16, vip2_12m: 50
};
window.MZ_USD_DEFAULT = MZ_USD_DEFAULT;
window.mzUsdGroup = function (category, productName) {
    var c = String(category || '');
    if (c === 'iptv') return 'iptv';
    if (c === 'smartApps' || c === 'smart') return 'smart';
    if (c === 'vip') return _vipTier(productName);
    return '';
};
function _cleanUsd(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < 0 || n > 10000) return null;
    return Math.round(n * 100) / 100;
}
/** سعر الدولار أو null (USDT غير متاح). product = {category, name}. */
window.mzUsdPrice = function (product, productId, planKey, sameKeyCount, doc) {
    if (!planKey || sameKeyCount !== 1) return null;
    var d = doc && typeof doc === 'object' ? doc : null;
    var groups = d && d.groups && typeof d.groups === 'object' ? d.groups : MZ_USD_DEFAULT;
    var prod = d && d.products && typeof d.products === 'object' ? d.products[productId] : null;
    if (prod && typeof prod === 'object' && Object.prototype.hasOwnProperty.call(prod, planKey)) {
        var pv = _cleanUsd(prod[planKey]);
        if (pv !== null) return pv > 0 ? pv : null;
    }
    var g = window.mzUsdGroup(product && product.category, product && product.name);
    if (!g) return null;
    var v = _cleanUsd(groups[g + '_' + planKey]);
    return v !== null && v > 0 ? v : null;
};
/** نص المبلغ بعملته: «15 $» أو «50 د.ل». */
window.mzMoney = function (num, currency) { return num + (currency === 'USD' ? ' $' : ' د.ل'); };
/** مستند أسعار الدولار (مخبأ 5 دقائق). يرجع null إن لم يوجد، فتُستعمل الأسعار الافتراضية. */
var _mzUsdCache = { at: 0, doc: undefined, p: null };
window.mzLoadUsd = function (force) {
    if (!force && _mzUsdCache.doc !== undefined && Date.now() - _mzUsdCache.at < 300000) return Promise.resolve(_mzUsdCache.doc);
    if (_mzUsdCache.p) return _mzUsdCache.p;
    if (typeof db === 'undefined' || !db) return Promise.resolve(null);
    _mzUsdCache.p = db.collection('usd_pricing').doc('current').get().then(function (s) {
        _mzUsdCache = { at: Date.now(), doc: s.exists ? (s.data() || null) : null, p: null };
        return _mzUsdCache.doc;
    }).catch(function () { _mzUsdCache.p = null; return _mzUsdCache.doc === undefined ? null : _mzUsdCache.doc; });
    return _mzUsdCache.p;
};
window.mzUsdDocNow = function () { return _mzUsdCache.doc === undefined ? null : _mzUsdCache.doc; };
/** سعر الدولار لمبيعة المندوب بطريقة USDT (من اسم المنتج وصنفه والمدة)، أو null. */
window.MizoUsdPlanPrice = function (category, productName, duration) {
    var want = _planDurationKey(duration);
    if (!want || !productName) return null;
    var data = window.allProductsData || {};
    var list = data[category === 'smart' ? 'smartApps' : category] || [];
    var same = list.filter(function (x) { return x && x.name === productName; });
    if (same.length !== 1 || !Array.isArray(same[0].plans)) return null;
    var cnt = same[0].plans.filter(function (pl) { return pl && _planDurationKey(pl.duration) === want; }).length;
    return window.mzUsdPrice({ category: same[0].category || category, name: productName }, same[0].id || '', want, cnt, window.mzUsdDocNow());
};

// دالة مساعدة لحساب عمولة بيعة واحدة للأرباح الأسبوعية بناءً على القوانين الحية
function _calcCommissionForSale(productName, duration, storedCategory) {
    if (!productName || !duration) return 0;
    const rules = (window.currentStaffRules && window.currentStaffRules.commissions) ? window.currentStaffRules.commissions : DEFAULT_STAFF_RULES.commissions;

    // الصنف المحفوظ في البيعة نفسها أولاً: خريطة المنتجات قد لا تكون محمّلة بعد (الترحيل
    // يعمل عند فتح الصفحة)، فيخمّن الكود الصنف من المدة ويخطئ: اشتراك سمارت أو VIP لمدة
    // "سنة واحدة" كان يُحسب 15 بدل 10 أو 7.5.
    let cat = storedCategory || ((typeof window !== 'undefined' && window.productsCategoryMap) ? window.productsCategoryMap[productName] : null);

    if (!cat) {
        const dur = String(duration).toLowerCase();
        const prod = String(productName).toUpperCase();
        if (dur.includes('مدى') || dur.includes('life')) cat = 'smart';
        else if (dur.includes('12') || dur.includes('سنة') || dur.includes('عام')) cat = 'iptv';
        else if (prod.includes('VIP') || productName.includes('1') || productName.includes('2')) cat = 'vip';
        else cat = 'iptv';
    }

    let pool = 0;
    const durStr = String(duration);
    if (cat === 'iptv') {
        if (durStr.includes('3')) pool = (Number(rules.iptv_3m) || 0);
        else if (durStr.includes('6')) pool = (Number(rules.iptv_6m) || 0);
        else if (durStr.includes('12') || durStr.includes('سنة') || durStr.includes('عام')) pool = (Number(rules.iptv_12m) || 0);
    } else if (cat === 'smartApps' || cat === 'smart') {
        if (durStr.includes('12') || durStr.includes('سنة') || durStr.includes('عام')) pool = (Number(rules.smart_12m) || 0);
        else if (durStr.includes('مدى') || durStr.toLowerCase().includes('life')) pool = (Number(rules.smart_life) || 0);
    } else if (cat === 'vip') {
        pool = (Number(rules.vip_default) || 0);
    }
    return pool;
}
if (typeof window !== 'undefined') {
    window.calculateTotalCommission = _calcCommissionForSale;
}

/**
 * ربح بيعة واحدة — المصدر الوحيد لكل الحسابات (لوحة المدير، صفحة المندوب، الترحيل).
 * - بيعة "دين" ربحها 0 دائماً.
 * - الربح المحفوظ لحظة البيع (commission) يُعتمد كما هو: تغيير أسعار العمولة لاحقاً
 *   لا يغيّر ربح بيعة قديمة.
 * - البيعات القديمة قبل حفظ الربح: points إن وُجد، وإلا تُحسب بالقوانين وبصنفها المحفوظ.
 */
function _saleCommission(t) {
    if (!t || t.type !== 'sale') return 0;
    if (String(t.method || '').trim() === 'دين') return 0;
    if (typeof t.commission === 'number' && !isNaN(t.commission)) return t.commission;
    if (t.points !== undefined && t.points !== null) return Number(t.points) || 0;
    return _calcCommissionForSale(t.product, t.duration, t.category) || 0;
}
window.saleCommission = _saleCommission;

/**
 * حصة مندوب من ربح الأسبوع حسب "قوانين المناديب" (متساوية أو نسب مخصصة).
 * نفس الدالة للبطاقات وللترحيل، فيُرحَّل بالضبط ما رآه المندوب ربحاً لأسبوعه.
 */
function _staffProfitShare(staffName, total) {
    const name = String(staffName || '');
    const rules = window.currentStaffRules || DEFAULT_STAFF_RULES;
    const sharing = (rules && rules.profitSharing) ? rules.profitSharing : DEFAULT_STAFF_RULES.profitSharing;
    const excluded = sharing.excludedStaff || ['ابراهيم'];
    if (excluded.some(ex => name.includes(ex))) return 0;
    const eligible = sharing.eligibleStaff || ['اسلام', 'ايوب', 'اسامه'];
    const matched = eligible.find(el => name.includes(el));
    if (!matched) return 0;
    if (sharing.mode === 'custom') {
        const pct = (sharing.customPercents && sharing.customPercents[matched] !== undefined)
            ? Number(sharing.customPercents[matched])
            : (100 / Math.max(1, eligible.length));
        return (Number(total) || 0) * ((Number(pct) || 0) / 100);
    }
    return (Number(total) || 0) / Math.max(1, eligible.length);
}
window.staffProfitShare = _staffProfitShare;

/** هل المندوب ضمن من يشاركون في الأرباح (القوانين)؟ */
window.isProfitSharingStaff = function (staffName) {
    const name = String(staffName || '');
    const rules = window.currentStaffRules || DEFAULT_STAFF_RULES;
    const sharing = (rules && rules.profitSharing) ? rules.profitSharing : DEFAULT_STAFF_RULES.profitSharing;
    if ((sharing.excludedStaff || ['ابراهيم']).some(ex => name.includes(ex))) return false;
    return (sharing.eligibleStaff || ['اسلام', 'ايوب', 'اسامه']).some(el => name.includes(el));
};

function _getLibyaWeekStart(baseDate) {
    const d = new Date(baseDate);
    d.setHours(0, 0, 0, 0);
    const startDay = (window.currentStaffRules && window.currentStaffRules.weekCycle && typeof window.currentStaffRules.weekCycle.startDay === 'number')
        ? window.currentStaffRules.weekCycle.startDay
        : 6; // 6 = السبت (افتراضي ليبيا)
    const day = d.getDay();
    const diff = (day >= startDay) ? (day - startDay) : (day + 7 - startDay);
    d.setDate(d.getDate() - diff);
    return d;
}
function _weekDateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
/** بداية الأسبوع الحالي (السبت 00:00 بتوقيت الجهاز = ليبيا) — لحساب ربح الأسبوع الجاري */
window.getLibyaWeekStart = function () {
    return _getLibyaWeekStart(new Date());
};
window.getCurrentWeekKey = function () {
    return _weekDateKey(_getLibyaWeekStart(new Date()));
};

/**
 * تتأكد هل فيه أسبوع/أسابيع سابقة اتقفلت من غير ما تُدفع أرباحها، ولو أيوه
 * ترحّل المبلغ المتبقي لخانة duesOwed (مستحقات) وتصفّر baseProfit استعداداً للأسبوع الجديد.
 * تعمل داخل معاملة Firestore آمنة (Transaction) لمنع التكرار لو المدير والمندوب فتحوا الصفحة في نفس الوقت.
 * ملاحظة: المندوب إبراهيم مستثنى تماماً ولا تشمله الأرباح أو المستحقات.
 */
window.rolloverUnpaidWeeklyProfit = async function (staffId) {
    const currentWeekKey = window.getCurrentWeekKey();
    const rules = window.currentStaffRules || DEFAULT_STAFF_RULES;
    if (rules.weekCycle && rules.weekCycle.autoRollover === false) return;
    try {
        await db.runTransaction(async (tx) => {
            const staffRef = db.collection('customers').doc(staffId);
            const staffDoc = await tx.get(staffRef);
            if (!staffDoc.exists) return;
            const data = staffDoc.data();
            if (data.lastWeekStart === currentWeekKey) return; // محدث بالفعل (أو رحّله السيرفر)

            const nameCheck = (data.firstName || data.name || '');
            const sharing = (rules.profitSharing || DEFAULT_STAFF_RULES.profitSharing);
            const isExcluded = (sharing.excludedStaff || ['ابراهيم']).some(ex => nameCheck.includes(ex));

            // المستثنى (إبراهيم): لا أرباح ولا مستحقات ولا سلفة
            if (isExcluded) {
                tx.update(staffRef, { duesOwed: 0, baseProfit: 0, profitAdvance: 0, lastWeekStart: currentWeekKey, balanceUndo: [], balanceRedo: [] });
                return;
            }
            if (!window.isProfitSharingStaff(nameCheck) || !data.lastWeekStart) {
                tx.update(staffRef, { lastWeekStart: currentWeekKey });
                return;
            }

            let duesOwed = parseFloat(data.duesOwed) || 0;
            let baseProfit = parseFloat(data.baseProfit) || 0;
            let advance = parseFloat(data.profitAdvance) || 0;
            let cashAdd = 0;
            let cursor = new Date(data.lastWeekStart + 'T00:00:00');
            let safetyCounter = 0;

            while (_weekDateKey(cursor) !== currentWeekKey && safetyCounter < 104) {
                safetyCounter++;
                const weekEnd = new Date(cursor);
                weekEnd.setDate(weekEnd.getDate() + 7);

                let weekTotal = 0;
                const weekSnap = await db.collection('transactions')
                    .where('timestamp', '>=', cursor)
                    .where('timestamp', '<', weekEnd)
                    .get();
                weekSnap.forEach(doc => { weekTotal += _saleCommission(doc.data()); });

                // ربح الأسبوع المنتهي (حصته حسب القوانين + أي تصحيح يدوي) ناقص ما دُفع منه
                // مقدماً، يُرحَّل للمستحقات. ثم يبدأ الأسبوع الجديد بصفر.
                duesOwed += _staffProfitShare(nameCheck, weekTotal) + baseProfit - advance;
                baseProfit = 0;
                advance = 0;
                cursor = weekEnd;
            }

            // لا مستحقات سالبة أبداً: إن كانت السلفة أكبر من ربح الأسبوع، يصير الفرق مطلوب كاش
            if (duesOwed < 0) {
                cashAdd = -duesOwed;
                duesOwed = 0;
            }

            const update = {
                duesOwed: duesOwed,
                baseProfit: 0,
                profitAdvance: 0,
                lastWeekStart: currentWeekKey,
                // تعديلات الأسبوع الماضي لا يُتراجع عنها بعد الترحيل (كانت ستلغيه)
                balanceUndo: [],
                balanceRedo: []
            };
            if (cashAdd > 0) update.baseCash = (parseFloat(data.baseCash) || 0) + cashAdd;
            tx.update(staffRef, update);
        });
    } catch (e) {
        console.error('خطأ في ترحيل أرباح الأسبوع للمستحقات:', e);
    }
};


// =============================================
// حالة المصادقة العامة (Single Source of Truth)
// جميع أجزاء الكود يقرؤون من هذا المتغير
// يتم تحديثه حصرياً عبر مستمع onAuthStateChanged
// =============================================

/**
 * بيانات المستخدم المسجّل حالياً، أو null إذا لم يكن مسجلاً.
 * الشكل: { uid, firstName, lastName, age, city, phone }
 * @type {Object|null}
 */
var currentAuthUser = null;

// =============================================
// مساعدة: تحويل رقم الهاتف إلى بريد إلكتروني اصطناعي
// Firebase Auth تستخدم email/password فقط.
// نقوم بربط رقم الهاتف بعنوان بريد آمن داخلياً
// دون الحاجة لـ SMS OTP أو الكشف عن ذلك للمستخدم.
// مثال: 0912345678 → 0912345678@almezo-servers.com
// =============================================

/**
 * يحوّل رقم هاتف ليبي إلى بريد إلكتروني اصطناعي داخلي
 * @param {string} phone - رقم الهاتف (10 أرقام)
 * @returns {string} عنوان البريد الاصطناعي
 */
function phoneToSyntheticEmail(phone) {
    return phone.trim() + '@almezo-servers.com';
}

// =============================================
// دوال المصادقة عبر Firebase Auth
// =============================================

/**
 * تسجيل مستخدم جديد عبر Firebase Authentication
 * يستخدم بريد إلكتروني اصطناعي مشتق من رقم الهاتف
 * بعد إنشاء الحساب، يُحفظ ملف العميل في Firestore
 *
 * @param {string} phone    - رقم الهاتف الليبي (10 أرقام)
 * @param {string} password - الرقم السري الذي أدخله المستخدم
 * @param {Object} userData - بيانات الملف الشخصي (firstName, lastName, age, city, phone)
 * @returns {Promise<string>} الـ uid الخاص بالمستخدم في Firebase Auth
 */
async function registerWithFirebaseAuth(phone, password, userData) {
    // أثناء التسجيل يطلق onAuthStateChanged قبل حفظ الملف؛ لا نعرض نافذة "أكمل بياناتك" خطأً
    window.__mzRegistering = Date.now();
    try {
        return await registerWithFirebaseAuthInner(phone, password, userData);
    } finally {
        window.__mzRegistering = 0;
    }
}

async function registerWithFirebaseAuthInner(phone, password, userData) {
    // التسجيل من السيرفر (registerCustomer): الحساب والملف معاً أو لا شيء، فلا يبقى حساب بلا اسم
    // إن انقطع نت العميل في منتصف التسجيل
    let serverMissing = false;
    try {
        await functions.httpsCallable('registerCustomer', { timeout: 30000 })({
            phone: phone, password: password,
            firstName: userData.firstName, lastName: userData.lastName,
            age: String(userData.age), city: userData.city
        });
    } catch (e) {
        const code = String((e && e.code) || '');
        if (code === 'functions/already-exists' || code === 'already-exists') {
            const err = new Error('phone-taken'); err.code = 'auth/email-already-in-use'; throw err;
        }
        if (code === 'functions/resource-exhausted' || code === 'resource-exhausted') {
            const err = new Error('too-many'); err.code = 'auth/too-many-requests'; throw err;
        }
        // الدالة غير منشورة بعد (يظهر أحياناً internal بسبب رفض المتصفح للرد): الطريقة القديمة مؤقتاً.
        // الدالة نفسها ترمي أخطاء صريحة دائماً، فلا يصل internal منها في التشغيل العادي
        if (code === 'functions/not-found' || code === 'not-found' || code === 'functions/internal' || code === 'internal') {
            serverMissing = true;
        } else {
            const err = new Error(code || 'register-failed'); err.code = 'auth/network-request-failed'; throw err;
        }
    }
    if (!serverMissing) {
        const user = await loginWithFirebaseAuth(phone, password);
        return user.uid;
    }

    const syntheticEmail = phoneToSyntheticEmail(phone);

    // إنشاء حساب Firebase Auth جديد
    const userCredential = await auth.createUserWithEmailAndPassword(syntheticEmail, password);
    const uid = userCredential.user.uid;

    // حفظ الملف الشخصي في Firestore باستخدام uid كمعرّف الوثيقة. إعادة المحاولة عند انقطاع لحظي،
    // لأن الحساب أُنشئ فعلاً: فشل الحفظ يترك حساباً بلا ملف (يُكمَل لاحقاً من نفس النموذج)
    for (let attempt = 1; ; attempt++) {
        try {
            await saveUserToFirestore(userData, uid);
            break;
        } catch (e) {
            if (attempt >= 3 || (e && e.code === 'permission-denied')) throw e;
            await new Promise(r => setTimeout(r, 1200 * attempt));
        }
    }

    return uid;
}

/**
 * تسجيل دخول مستخدم موجود عبر Firebase Authentication
 *
 * @param {string} phone    - رقم الهاتف الليبي (10 أرقام)
 * @param {string} password - الرقم السري
 * @returns {Promise<firebase.User>} كائن المستخدم من Firebase Auth
 */
async function loginWithFirebaseAuth(phone, password) {
    const syntheticEmail = phoneToSyntheticEmail(phone);
    const userCredential = await auth.signInWithEmailAndPassword(syntheticEmail, password);
    return userCredential.user;
}

/**
 * تسجيل خروج المستخدم الحالي من Firebase Auth
 * @returns {Promise<void>}
 */
async function logoutUser() {
    try {
        await auth.signOut();
    } finally {
        // لو الجلسة كانت ميتة من قبل، signOut ما يبلّغش بأي تغيير: كان الاسم وأزرار المدير يقعدوا لين الريفرش
        window.__almezo_explicit_logout = true;
        currentAuthUser = null;
        mzForgetSiteLogin();
        if (typeof updateHeaderLoginState === 'function') updateHeaderLoginState();
    }
}

/** خروج صريح بس: رقم الدخول (اللي يميّز أجهزة المجرّبين) يتمسح من الصفحة ومن المشغل الأصلي.
 *  انقطاع الجلسة لحظة (onAuthStateChanged(null) العابر) ما يمسحوش — كان يخلي صندوق التحديث التجريبي
 *  يطلع في المتجر وما يطلعش في المشغل في النقالات. */
function mzForgetSiteLogin() {
    try { localStorage.removeItem('mz_site_login'); } catch (e) { }
    try {
        if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.setSiteLogin === 'function') {
            window.AndroidNativeBridge.setSiteLogin('');
        }
    } catch (e) { }
}

/**
 * تغيير كلمة مرور المستخدم الحالي في Firebase Auth
 * يتطلب إعادة المصادقة بكلمة المرور الحالية أولاً لضمان الأمان وتجديد الجلسة
 *
 * @param {string} currentPassword - كلمة المرور الحالية
 * @param {string} newPassword     - كلمة المرور الجديدة
 * @returns {Promise<void>}
 */
async function changeUserPassword(currentPassword, newPassword) {
    const user = auth.currentUser;
    if (!user) {
        throw new Error('auth/no-current-user');
    }

    if (!user.email) {
        throw new Error('auth/no-email');
    }

    // إعادة المصادقة للتأكد من صحة كلمة المرور الحالية وتجديد صلاحية الجلسة
    const credential = firebase.auth.EmailAuthProvider.credential(user.email, currentPassword);
    await user.reauthenticateWithCredential(credential);

    // تحديث كلمة المرور الجديدة
    await user.updatePassword(newPassword);

    // الطرد اللحظي: تحديث إصدار الجلسة في Firestore لكي يتم طرد باقي الأجهزة
    const newAuthVersion = Date.now().toString();
    try {
        // هام جداً: تحديث LocalStorage *قبل* إرسال الطلب لفايربيز
        // حتى لا يقوم المستمع (onSnapshot) بطرد هذا الجهاز نفسه فور تلقي التحديث اللحظي!
        localStorage.setItem('almezo_auth_version', newAuthVersion);

        try {
            await db.collection('customers').doc(user.uid).set({
                authVersion: newAuthVersion
            }, { merge: true });
        } catch (e) {
            try {
                await db.collection('admins').doc(user.uid).set({
                    authVersion: newAuthVersion
                }, { merge: true });
            } catch (e2) { }
        }
    } catch (e) {
        console.warn('Could not update authVersion:', e);
    }
}

// =============================================
// دوال الحالة العامة (قراءة currentAuthUser)
// هذه الدوال تحل محل isUserLoggedIn() و getCurrentUser()
// السابقتين اللتين كانتا تعتمدان على localStorage
// =============================================

/**
 * هل المستخدم مسجّل الدخول حالياً؟
 * @returns {boolean}
 */
function isUserLoggedIn() {
    // بلا إنترنت الملف يوقف قبل `var currentAuthUser = null` فتبقى undefined، و`!== null` كان يقول «مسجّل»
    // لزبون جديد ما عندوش حساب: البرنامج يدور بين البوابة والمشغل بلا نهاية
    if (currentAuthUser) return true;
    if (window.__almezo_explicit_logout) return false;
    try {
        var cached = localStorage.getItem('almezo_cached_user') || sessionStorage.getItem('almezo_cached_user');
        if (cached) {
            var u = JSON.parse(cached);
            if (u && (u.name || u.firstName)) {
                if (!u.name && u.firstName) {
                    u.name = (u.firstName + ' ' + (u.lastName || '')).trim();
                }
                currentAuthUser = u;
                return true;
            }
        }
    } catch (e) { }
    return false;
}

/**
 * اسم الحساب للعرض، بقاعدة وحدة في كل مكان (زر الحساب في الرأس، الكاش، نافذة الحساب):
 * الاسم الأول + اللقب، ولو حقل «الاسم» المحفوظ أطول ويبدأ بنفسه (فيه اللقب) نأخذه هو.
 * كانت كل جهة تكوّن الاسم بطريقتها، فيطلع ناقص لحظة الريفرش وبعدين يكمل.
 */
window.mzDisplayName = function (u, fallback) {
    var fn = String((u && u.firstName) || '').trim(), ln = String((u && u.lastName) || '').trim(), nn = String((u && u.name) || '').trim();
    var full = fn ? (fn + (ln ? ' ' + ln : '')) : nn;
    if (nn && nn.length > full.length && nn.indexOf(full) === 0) full = nn;
    return full || (fallback || '');
};

function getCurrentUser() {
    if (currentAuthUser) return currentAuthUser;
    if (window.__almezo_explicit_logout) return null;
    try {
        var cached = localStorage.getItem('almezo_cached_user') || sessionStorage.getItem('almezo_cached_user');
        if (cached) {
            var u = JSON.parse(cached);
            if (u && (u.name || u.firstName)) {
                if (!u.name && u.firstName) {
                    u.name = (u.firstName + ' ' + (u.lastName || '')).trim();
                }
                currentAuthUser = u;
                return currentAuthUser;
            }
        }
    } catch (e) { }
    return null;
}

// =============================================
// دوال Firestore
// =============================================

/**
 * حفظ بيانات العميل الجديد في مجموعة 'customers' في Firestore
 * يُستخدم Firebase Auth uid كمعرّف الوثيقة (Document ID)
 * لا يتم حفظ كلمة المرور في Firestore — يتولى Firebase Auth إدارتها
 *
 * @param {Object} userData - بيانات العميل (firstName, lastName, age, city, phone)
 * @param {string} uid      - معرّف المستخدم من Firebase Auth
 * @returns {Promise<void>}
 */
async function saveUserToFirestore(userData, uid) {
    try {
        const userRef = db.collection('customers').doc(uid);
        await userRef.set({
            firstName: userData.firstName,
            lastName: userData.lastName,
            age: userData.age,
            city: userData.city,
            phone: userData.phone,
            registeredAt: firebase.firestore.FieldValue.serverTimestamp(),
            source: 'website'
        });
        console.log('✅ تم حفظ بيانات العميل بنجاح، المعرّف (uid):', uid);
    } catch (error) {
        console.error('❌ خطأ في حفظ بيانات العميل في Firestore:', error);
        throw error;
    }
}

/**
 * جلب الملف الشخصي للمستخدم من Firestore بواسطة الـ uid
 * @param {string} uid - معرّف المستخدم من Firebase Auth
 * @returns {Promise<Object|null>} بيانات الملف الشخصي أو null
 */
/*
 * ملف الحساب (والرتبة) من فايربيس. القراءتين (العميل + المدير) تمشوا مع بعض في نفس اللحظة، وكانوا
 * وحدة ورا الثانية. وصفحات اللوحات (المندوب، المبيعات) كانت تطلب الملف مرتين في نفس الوقت (هنا وفي
 * staff.js)، فالمندوب على نت ضعيف يستنى أربع رحلات للسيرفر قدام «جاري التحقق» (بلاغ 21/12/2026).
 * توا الطلب المتزامن لنفس الحساب يشترك في رحلة وحدة، وكل واحد ياخذ نسخته. التحقق نفسه مازال من السيرفر.
 */
var __mzProfileInflight = Object.create(null); // بلا prototype: uid مثل «constructor» ما يلقاش دالة جاهزة
function fetchUserProfile(uid) {
    if (!__mzProfileInflight[uid]) {
        __mzProfileInflight[uid] = fetchUserProfileOnce(uid);
        __mzProfileInflight[uid].then(function () { delete __mzProfileInflight[uid]; });
    }
    return __mzProfileInflight[uid].then(function (p) { return p ? Object.assign({}, p) : p; });
}

async function fetchUserProfileOnce(uid) {
    try {
        let profile = { uid };
        let exists = false;

        const both = await Promise.all([
            db.collection('customers').doc(uid).get(),
            // غير المدير يرجعله «ممنوع»: عادي، ما يوقفش قراءة ملفه
            db.collection('admins').doc(uid).get().catch(function () { return null; })
        ]);
        const snapshot = both[0], adminDoc = both[1];
        if (snapshot.exists) {
            profile = { ...profile, ...snapshot.data() };
            exists = true;
            // ما رآه العميل من الإشعارات على أي جهاز، حتى لا تتكرر عليه
            if (window.mzSetAccountSeenBroadcasts) window.mzSetAccountSeenBroadcasts(profile.seenBroadcasts || []);
        }
        if (adminDoc && adminDoc.exists) {
            profile.role = 'admin';
            exists = true;
        }

        return exists ? profile : null;
    } catch (error) {
        console.error('❌ خطأ في جلب الملف الشخصي:', error);
        return null;
    }
}

// =============================================
// مستمع حالة المصادقة المركزي
// هذا هو المحرك الوحيد لحالة واجهة المستخدم.
// يُطلَق تلقائياً عند: تحميل الصفحة، تسجيل الدخول، تسجيل الخروج.
// =============================================

// =============================================
// دالة عرض التنبيه الأمني الأحمر عند طرد الجلسة
// =============================================
function showSecurityEvictionModal(kind) {
    const expired = kind === 'expired';
    // تجنب عرض أكثر من نافذة واحدة
    if (document.getElementById('almezo-eviction-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'almezo-eviction-overlay';
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.85);z-index:999999;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(8px);';
    const box = document.createElement('div');
    box.style.cssText = 'background:#151521;border:2px solid #ff3333;border-radius:18px;padding:30px;width:90%;max-width:380px;text-align:center;color:#fff;box-shadow:0 15px 35px rgba(255,51,51,0.25);transform:scale(0.8);opacity:0;transition:all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);';

    box.innerHTML = `
        <div style="width:70px;height:70px;background:rgba(255,51,51,0.15);border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px auto;">
            <i class="fas fa-user-shield" style="font-size:2.5rem;color:#ff3333;"></i>
        </div>
        <h3 style="margin:0 0 12px 0;color:#ff3333;font-size:1.4rem;font-weight:800;">${expired ? 'انتهت الجلسة' : 'تنبيه أمني'}</h3>
        <p style="margin:0 0 25px 0;color:#b0b0c0;font-size:0.95rem;line-height:1.6;">${expired ? 'انتهت جلسة حسابك على هذا الجهاز. يرجى تسجيل الدخول مجدداً.' : 'تم إنهاء جلستك إجبارياً لأن كلمة المرور تم تغييرها من جهاز آخر. يرجى تسجيل الدخول مجدداً.'}</p>
        <button id="btnEvictOk" style="background:linear-gradient(45deg, #ff3333, #d50000);color:#fff;border:none;padding:12px 25px;border-radius:10px;font-size:1.05rem;cursor:pointer;font-weight:bold;width:100%;transition:transform 0.2s;box-shadow:0 4px 15px rgba(255,51,51,0.4);"><i class="fas fa-check-circle" style="margin-left:8px;"></i>حسناً، فهمت</button>
    `;

    overlay.appendChild(box);
    document.body.appendChild(overlay);

    requestAnimationFrame(() => {
        box.style.transform = 'scale(1)';
        box.style.opacity = '1';
    });

    document.getElementById('btnEvictOk').onclick = () => {
        try {
            if (typeof auth !== 'undefined' && auth && typeof auth.signOut === 'function') {
                auth.signOut().catch(function () { });
            }
            localStorage.removeItem('almezo_cached_user');
            sessionStorage.removeItem('almezo_cached_user');
            localStorage.removeItem('almezo_auth_version');
        } catch (e) { }
        window.location.href = 'index.html';
    };
}

/**
 * إكمال ملف حساب ناقص: حساب دخول موجود بلا وثيقة في customers (تسجيل انقطع نته بعد إنشاء الحساب
 * وقبل حفظ البيانات، قبل نقل التسجيل إلى السيرفر). بدونه يدخل العميل بلا اسم ولا يظهر في قاعدة
 * العملاء أبداً. يُتحقق من السيرفر مباشرة أن الوثيقة غير موجودة فعلاً، لأن fetchUserProfile يعيد
 * null أيضاً عند انقطاع النت، ولا نريد أن نسأل عميلاً كاملاً عن بياناته.
 */
async function mzPromptCompleteProfile(firebaseUser) {
    try {
        if (!firebaseUser || document.getElementById('mzCompleteProfile')) return;
        // تسجيل أو إكمال جارٍ الآن: الملف في طريقه للحفظ
        await new Promise(r => setTimeout(r, 2500));
        if (window.__mzRegistering) return;
        const phone = String(firebaseUser.email || '').split('@')[0];
        if (!/^09[1-4][0-9]{7}$/.test(phone)) return;
        const snap = await db.collection('customers').doc(firebaseUser.uid).get({ source: 'server' });
        if (snap.exists) return;
        try {
            if ((await db.collection('admins').doc(firebaseUser.uid).get()).exists) return;
        } catch (e) { }
        if (!auth.currentUser || auth.currentUser.uid !== firebaseUser.uid) return;

        const overlay = document.createElement('div');
        overlay.id = 'mzCompleteProfile';
        overlay.setAttribute('dir', 'rtl');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:999998;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(6px);';
        const field = 'width:100%;box-sizing:border-box;padding:12px 14px;margin-top:6px;border-radius:10px;border:1px solid rgba(255,255,255,0.15);background:#0f172a;color:#fff;font-size:1rem;';
        overlay.innerHTML =
            '<div style="background:#151521;border:1px solid rgba(34,197,94,0.5);border-radius:18px;padding:24px;width:100%;max-width:400px;color:#fff;max-height:calc(100vh - 32px);overflow-y:auto;">' +
            '<h3 style="margin:0 0 6px;color:#22c55e;font-size:1.3rem;font-weight:800;">أكمل بيانات حسابك</h3>' +
            '<p style="margin:0 0 16px;color:#b0b0c0;font-size:0.92rem;line-height:1.6;">لم تكتمل بيانات حسابك عند التسجيل. أكملها مرة واحدة فقط.</p>' +
            '<label style="font-size:0.9rem;color:#cbd5e1;">الاسم<input id="mzcpFirst" maxlength="50" style="' + field + '"></label>' +
            '<label style="display:block;margin-top:10px;font-size:0.9rem;color:#cbd5e1;">اللقب<input id="mzcpLast" maxlength="50" style="' + field + '"></label>' +
            '<label style="display:block;margin-top:10px;font-size:0.9rem;color:#cbd5e1;">العمر<input id="mzcpAge" inputmode="numeric" maxlength="2" style="' + field + '"></label>' +
            '<label style="display:block;margin-top:10px;font-size:0.9rem;color:#cbd5e1;">المدينة<input id="mzcpCity" maxlength="40" style="' + field + '"></label>' +
            '<div id="mzcpErr" style="display:none;margin-top:10px;color:#f87171;font-size:0.9rem;"></div>' +
            '<button id="mzcpSave" style="margin-top:16px;width:100%;padding:12px;border:none;border-radius:10px;background:linear-gradient(45deg,#22c55e,#16a34a);color:#fff;font-size:1.05rem;font-weight:bold;cursor:pointer;">حفظ البيانات</button>' +
            '</div>';
        document.body.appendChild(overlay);
        const $ = (id) => document.getElementById(id);
        try { $('mzcpFirst').focus(); } catch (e) { }

        $('mzcpSave').onclick = async function () {
            const toLatin = (s) => String(s || '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
            const data = {
                firstName: $('mzcpFirst').value.trim(),
                lastName: $('mzcpLast').value.trim(),
                age: toLatin($('mzcpAge').value).trim(),
                city: $('mzcpCity').value.trim(),
                phone: phone
            };
            const ageNum = parseInt(data.age, 10);
            let err = '';
            if (data.firstName.length < 2 || data.lastName.length < 2) err = '❌ اكتب الاسم واللقب (حرفين على الأقل)';
            else if (!/^[0-9]{2}$/.test(data.age) || ageNum < 12 || ageNum > 80) err = '❌ اكتب عمرك بالأرقام (من 12 إلى 80)';
            else if (data.city.length < 2) err = '❌ اكتب اسم مدينتك';
            if (err) { $('mzcpErr').textContent = err; $('mzcpErr').style.display = 'block'; return; }
            const btn = this;
            btn.disabled = true;
            btn.textContent = 'جاري الحفظ...';
            try {
                await saveUserToFirestore(data, firebaseUser.uid);
            } catch (e) {
                $('mzcpErr').textContent = '❌ تعذر الحفظ، تحقق من الإنترنت وحاول مجدداً';
                $('mzcpErr').style.display = 'block';
                btn.disabled = false;
                btn.textContent = 'حفظ البيانات';
                return;
            }
            // الحفظ نجح: ما بعده تحديث واجهة، وأي خطأ فيه لا يجب أن يُظهر "تعذر الحفظ"
            overlay.remove();
            try {
                currentAuthUser = Object.assign({ uid: firebaseUser.uid }, data);
                currentAuthUser.name = window.mzDisplayName(currentAuthUser);
                try { localStorage.setItem('almezo_cached_user', JSON.stringify(currentAuthUser)); } catch (e) { }
                if (typeof sendRegistrationNotification === 'function') sendRegistrationNotification(data);
                if (typeof updateHeaderLoginState === 'function') updateHeaderLoginState();
                if (typeof showToast === 'function') showToast('شكراً ' + data.firstName + '! اكتملت بيانات حسابك ✅', 'success');
            } catch (e) {
                console.warn('complete profile ui:', e && e.message);
            }
        };
    } catch (e) {
        console.warn('mzPromptCompleteProfile:', e && e.message);
    }
}

/*
 * الرقم السري المؤقت (نسيت الرقم السري): المدير عيّنه بعد التحقق من صاحب الرقم عبر الواتساب.
 * عند أول دخول به يُجبر العميل على اختيار رقم خاص به، فلا يبقى المؤقت معروفاً لغيره.
 * الرقم الذي كتبه للتو في نموذج الدخول يُحفظ في الذاكرة دقيقة واحدة فقط حتى لا يُسأل عنه مرة ثانية.
 */
var _mzLoginPw = '';
var _mzLoginPwTimer = null;
function mzNoteLoginPassword(pw) {
    _mzLoginPw = String(pw || '');
    if (_mzLoginPwTimer) clearTimeout(_mzLoginPwTimer);
    _mzLoginPwTimer = setTimeout(function () { _mzLoginPw = ''; }, 60000);
}
window.mzNoteLoginPassword = mzNoteLoginPassword;

function mzForceChangePassword(firebaseUser) {
    try {
        if (!firebaseUser || document.getElementById('mzForcePw')) return;
        const knownCurrent = _mzLoginPw;
        const overlay = document.createElement('div');
        overlay.id = 'mzForcePw';
        overlay.setAttribute('dir', 'rtl');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.88);z-index:999998;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(6px);';
        const field = 'width:100%;box-sizing:border-box;padding:12px 14px;margin-top:6px;border-radius:10px;border:1px solid rgba(255,255,255,0.15);background:#0f172a;color:#fff;font-size:1rem;';
        overlay.innerHTML =
            '<div style="background:#151521;border:1px solid rgba(56,189,248,0.5);border-radius:18px;padding:24px;width:100%;max-width:400px;color:#fff;max-height:calc(100vh - 32px);overflow-y:auto;">' +
            '<h3 style="margin:0 0 6px;color:#38bdf8;font-size:1.3rem;font-weight:800;">اختر رقماً سرياً جديداً</h3>' +
            '<p style="margin:0 0 16px;color:#b0b0c0;font-size:0.92rem;line-height:1.6;">دخلت برقم سري مؤقت من الإدارة. اختر الآن رقماً سرياً خاصاً بك لا يعرفه غيرك.</p>' +
            (knownCurrent ? '' : '<label style="display:block;font-size:0.9rem;color:#cbd5e1;">الرقم السري المؤقت<input id="mzfpCur" type="password" maxlength="30" style="' + field + '"></label>') +
            '<label style="display:block;margin-top:10px;font-size:0.9rem;color:#cbd5e1;">الرقم السري الجديد<input id="mzfpNew" type="password" maxlength="30" style="' + field + '"></label>' +
            '<label style="display:block;margin-top:10px;font-size:0.9rem;color:#cbd5e1;">تأكيد الرقم السري الجديد<input id="mzfpNew2" type="password" maxlength="30" style="' + field + '"></label>' +
            '<div id="mzfpErr" style="display:none;margin-top:10px;color:#f87171;font-size:0.9rem;"></div>' +
            '<button id="mzfpSave" style="margin-top:16px;width:100%;padding:12px;border:none;border-radius:10px;background:linear-gradient(45deg,#0ea5e9,#2563eb);color:#fff;font-size:1.05rem;font-weight:bold;cursor:pointer;">حفظ الرقم السري</button>' +
            '</div>';
        document.body.appendChild(overlay);
        const $ = (id) => document.getElementById(id);
        try { (knownCurrent ? $('mzfpNew') : $('mzfpCur')).focus(); } catch (e) { }
        const showErr = (t) => { $('mzfpErr').textContent = t; $('mzfpErr').style.display = 'block'; };

        $('mzfpSave').onclick = async function () {
            const cur = knownCurrent || ($('mzfpCur') ? $('mzfpCur').value.trim() : '');
            const n1 = $('mzfpNew').value.trim();
            const n2 = $('mzfpNew2').value.trim();
            if (!cur) return showErr('❌ اكتب الرقم السري المؤقت الذي أرسلته لك الإدارة');
            if (n1.length < 6 || n1.length > 30) return showErr('❌ الرقم السري يجب أن يتكون من 6 خانات على الأقل');
            if (n1 !== n2) return showErr('❌ الرقمان غير متطابقين');
            if (n1 === cur) return showErr('❌ اختر رقماً مختلفاً عن الرقم المؤقت');
            const btn = this;
            btn.disabled = true;
            btn.textContent = 'جاري الحفظ...';
            try {
                await changeUserPassword(cur, n1);
            } catch (e) {
                const code = (e && e.code) || '';
                showErr(code === 'auth/wrong-password' || code === 'auth/invalid-credential'
                    ? '❌ الرقم السري المؤقت غير صحيح'
                    : '❌ تعذر الحفظ، تحقق من الإنترنت وحاول مجدداً');
                btn.disabled = false;
                btn.textContent = 'حفظ الرقم السري';
                return;
            }
            _mzLoginPw = '';
            overlay.remove();
            try { await functions.httpsCallable('clearMustChangePassword')({}); } catch (e) { }
            if (typeof showToast === 'function') showToast('تم حفظ رقمك السري الجديد ✅', 'success');
        };
    } catch (e) {
        console.warn('mzForceChangePassword:', e && e.message);
    }
}

var authSessionUnsubscribe = null;
var sessionCheckInterval = null; // فحص دوري لصلاحية الجلسة

// =============================================
// حماية التحميل الأولي: عند تنقل الصفحات (من المشغل للرئيسية وغيرها)
// يُعاد تحميل نافذة JS بالكامل فيصبح window.__almezo_explicit_logout = undefined.
// يستغرق Firebase وقتاً لاستعادة الجلسة من IndexedDB، لذلك لا نطلق نافذة
// "انتهت الجلسة" فوراً عند onAuthStateChanged(null) في التحميل الأول.
// على الشاشات الصينية وأجهزة التلفاز ونسخ WebView الضعيفة تكون القراءة أبطأ، فنمنحها وقتاً كافياً.
// =============================================
var __mzAuthInitialized = false;      // صار لدينا أول إجابة من Firebase (سواء مستخدم أو null)
var __mzAuthInitTime = Date.now(); // وقت تحميل الصفحة
// منح مهلة أطول للأجهزة والشاشات (15 ثانية للشاشات والأجهزة الضعيفة، 8 ثوانٍ للأجهزة العادية)
var __isSlowDeviceOrTv = (function () {
    try {
        var ua = (navigator && navigator.userAgent) || '';
        return !!(window.AndroidNativeBridge || /Android|TV|Box|AFT|MiBOX|TX9/i.test(ua));
    } catch (e) { return false; }
})();
var __mzGracePeriodMs = __isSlowDeviceOrTv ? 15000 : 8000;
var __mzEvictionTimer = null;        // مؤقت التحقق من الطرد عند التحميل الأولي

/**
 * لصفحات المدير والمندوبين: Firebase قد يُبلغ "لا مستخدم" في أول ثوانٍ من فتح الصفحة قبل أن يستعيد
 * الجلسة من ذاكرة المتصفح. كانت الصفحات تعيد المدير للرئيسية فوراً عند أول "لا مستخدم"، فيبدو أن
 * زر المبيعات/المشتريات "لا يفتح" (خصوصاً على localhost). هنا ننتظر نفس مهلة بقية الموقع: إن عادت
 * الجلسة تُكمل الصفحة طبيعياً (onAuthStateChanged يُستدعى مرة ثانية بالمستخدم)، وإلا نُنفّذ onExpire.
 */
window.mzWhenNoUser = function (onExpire) {
    if (window.__mzNoUserTimer) clearTimeout(window.__mzNoUserTimer);
    var wait = Math.max(1500, __mzGracePeriodMs - (Date.now() - __mzAuthInitTime));
    window.__mzNoUserTimer = setTimeout(function () {
        window.__mzNoUserTimer = null;
        if (auth && auth.currentUser) return;
        try { onExpire(); } catch (e) { console.error(e); }
    }, wait);
};

/**
 * بوابة لوحات المدير والمندوبين (المشتريات، المبيعات، لوحة المندوب).
 * كانت اللوحة تقعد فاضية 8 ثوانٍ وبعدها ترجع للرئيسية بلا أي كلمة لو جلسة الدخول ميتة أو الاتصال
 * تعثّر، والاسم مازال طالع في الرئيسية من النسخة المحفوظة (بلاغ المدير 20/12/2026).
 * المحتوى نفسه يبقى مخفياً ومحمياً بقواعد فايربيس؛ هذا يوضّح السبب ويعطي زراً بس.
 */
window.mzPanelGate = (function () {
    var el = null, showTimer = null;
    var TEXT = {
        checking: ['fa-spinner fa-spin', 'جاري التحقق من دخولك…', 'ثوانٍ وتُفتح اللوحة.'],
        expired: ['fa-user-lock', 'يجب تسجيل الدخول من جديد', 'انتهت جلسة حسابك في هذا المتصفح. سجّل الدخول ثم افتح اللوحة مجددًا.'],
        offline: ['fa-wifi', 'تعذّر التحقق من صلاحيتك', 'تعثّر الاتصال. تحقق من الإنترنت وجرّب مرة أخرى.']
    };
    function button(text, bg, fn) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.style.cssText = 'background:' + bg + ';color:#fff;border:none;padding:12px 24px;border-radius:10px;font-size:1rem;font-weight:bold;cursor:pointer;margin:6px;font-family:inherit;';
        b.onclick = fn;
        return b;
    }
    function render(kind) {
        clearTimeout(showTimer);
        if (!document.body) return;
        if (!el) {
            el = document.createElement('div');
            el.id = 'mzAdminGate';
            el.setAttribute('role', 'status');
            el.style.cssText = 'max-width:440px;margin:60px auto;padding:30px 20px;text-align:center;color:#fff;background:rgba(13,17,23,0.94);border:1.5px solid rgba(76,175,80,0.5);border-radius:18px;position:relative;z-index:5;';
            var main = document.querySelector('main');
            if (main && main.parentNode) main.parentNode.insertBefore(el, main); else document.body.appendChild(el);
        }
        var t = TEXT[kind];
        el.innerHTML = '<i class="fas ' + t[0] + '" style="font-size:2.2rem;color:#4caf50;"></i><h3 style="margin:16px 0 8px;font-size:1.25rem;">' + t[1] + '</h3><p style="margin:0 0 14px;color:#b0b8c4;line-height:1.7;">' + t[2] + '</p>';
        if (kind === 'checking') return;
        var first;
        if (kind === 'expired') {
            first = button('تسجيل الدخول', 'linear-gradient(135deg,#1b5e20,#2e7d32)', function () {
                // النسخة المحفوظة هي اللي كانت تخلي الرئيسية تبان كأنك داخل
                try {
                    localStorage.removeItem('almezo_cached_user');
                    sessionStorage.removeItem('almezo_cached_user');
                    sessionStorage.setItem('mz_open_login', '1');
                } catch (e) { }
                window.location.href = 'index.html';
            });
            el.appendChild(first);
        }
        var again = button('إعادة المحاولة', kind === 'expired' ? 'rgba(255,255,255,0.12)' : 'linear-gradient(135deg,#1b5e20,#2e7d32)', function () { window.location.reload(); });
        el.appendChild(again);
        try { (first || again).focus(); } catch (e) { }
    }
    return {
        active: false,
        /** أول ما تبدا الصفحة: رسالة «جاري التحقق» لو طوّل (بلا وميض لما اللوحة تفتح بسرعة). */
        start: function () {
            this.active = true;
            clearTimeout(showTimer);
            showTimer = setTimeout(function () { render('checking'); }, 700);
        },
        /** فايربيس يقول «لا مستخدم»: ننتظر المهلة المعتادة، وبعدها نوضّح بدل الطرد. لو الجلسة رجعت، الصفحة تنادي open. */
        noUser: function () {
            window.mzWhenNoUser(function () {
                if (window.__almezo_explicit_logout) {
                    // خروج بطلب صاحبه: للرئيسية كالعادة (وتنبيه تغيير كلمة المرور عنده زره)
                    if (!document.getElementById('almezo-eviction-overlay')) window.location.replace('index.html');
                    return;
                }
                // الجلسة انتهت واللوحة مفتوحة: نخفوا المحتوى، ما يقعدش ظاهر لأي حد
                var main = document.querySelector('main');
                if (main) main.style.display = 'none';
                render('expired');
            });
        },
        offline: function () { render('offline'); },
        open: function () {
            clearTimeout(showTimer);
            if (window.__mzNoUserTimer) { clearTimeout(window.__mzNoUserTimer); window.__mzNoUserTimer = null; }
            if (el) { el.remove(); el = null; }
        },
        /** true/false حسب مستند المدير، وnull لو الاتصال تعثّر بعد 3 محاولات (لا نعتبره «مش مدير»). */
        isAdmin: async function (uid) {
            if (uid === ADMIN_UID) return true;
            for (var i = 0; i < 3; i++) {
                try { return (await db.collection('admins').doc(uid).get()).exists; }
                catch (e) {
                    if (e && e.code === 'permission-denied') return false;
                    if (i < 2) await new Promise(function (r) { setTimeout(r, 1500); });
                }
            }
            return null;
        }
    };
})();

auth.onAuthStateChanged(async function mzAuthChanged(firebaseUser, sessionEnded) {
    if (!firebaseUser && sessionEnded !== true && mzSession.recover(function () { mzAuthChanged(null, true); })) return;
    if (firebaseUser) {
        __mzAuthInitialized = true;
        if (__mzEvictionTimer) {
            clearTimeout(__mzEvictionTimer);
            __mzEvictionTimer = null;
        }
        // دخول جديد بعد خروج أو انتهاء جلسة في نفس الصفحة: العلامة كانت تبقى مفعّلة فتتجاهل
        // getCurrentUser الكاش وتُخفي انتهاء الجلسة التالي
        window.__almezo_explicit_logout = false;
        // مساعد الميزو في مشغل أندرويد الأصلي يتصل بدالة الذكاء الاصطناعي بجلسة هذا الحساب نفسه
        try {
            if (firebaseUser.refreshToken && window.AndroidNativeBridge &&
                typeof window.AndroidNativeBridge.setFirebaseSession === 'function') {
                window.AndroidNativeBridge.setFirebaseSession(firebaseUser.refreshToken);
            }
        } catch (e) { }
        // تحديثات المجرّبين: رقم الدخول للموقع (من بريد الدخول الداخلي 09xxxxxxxx@...) يميّز أجهزة
        // المندوب والمدير، بغض النظر عن حساب المشغل الداخل بيه. يُقرأ في app-bridge.js وفي UpdateDialog.java
        try {
            var mzLogin = String(firebaseUser.email || '').split('@')[0].replace(/\D/g, '');
            if (mzLogin) {
                localStorage.setItem('mz_site_login', mzLogin);
                if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.setSiteLogin === 'function') {
                    window.AndroidNativeBridge.setSiteLogin(mzLogin);
                }
            }
        } catch (e) { }

        // تعيين فوري ومؤقت لبيانات المستخدم من الكاش لمنع وميض "تسجيل الدخول" أثناء جلب الملف من Firestore
        if (!currentAuthUser) {
            try {
                var cached = localStorage.getItem('almezo_cached_user') || sessionStorage.getItem('almezo_cached_user');
                if (cached) currentAuthUser = JSON.parse(cached);
            } catch (e) { }
            if (!currentAuthUser) currentAuthUser = { uid: firebaseUser.uid };
        }
        if (typeof updateHeaderLoginState === 'function') {
            updateHeaderLoginState();
        }

        // المستخدم مسجّل - نجلب ملفه الشخصي من Firestore
        const profile = await fetchUserProfile(firebaseUser.uid);
        // خرج (أو دخل بحساب ثاني) والملف مازال في الطريق: كان يرجّع الاسم والأزرار ويحفظهم بعد الخروج
        if (window.__almezo_explicit_logout || !auth.currentUser || auth.currentUser.uid !== firebaseUser.uid) return;
        if (profile) {
            currentAuthUser = profile;
            if (profile.mustChangePassword) mzForceChangePassword(firebaseUser);
        } else {
            currentAuthUser = { uid: firebaseUser.uid };
            // حساب دخول بلا ملف (تسجيل انقطع قبل الإصلاح): نطلب من صاحبه إكمال بياناته مرة واحدة
            mzPromptCompleteProfile(firebaseUser);
        }

        // الطرد اللحظي: الاستماع لـ authVersion للطرد فور تغيير كلمة المرور من جهاز آخر
        if (authSessionUnsubscribe) authSessionUnsubscribe();
        let isFirstSnapshot = true;

        const collectionName = (currentAuthUser && currentAuthUser.role === 'admin') ? 'admins' : 'customers';
        authSessionUnsubscribe = db.collection(collectionName).doc(firebaseUser.uid).onSnapshot((doc) => {
            const isInitial = isFirstSnapshot;
            isFirstSnapshot = false;

            if (doc.exists) {
                const data = doc.data();
                if (data.authVersion) {
                    const localAuthVersion = localStorage.getItem('almezo_auth_version');

                    const forceLogout = () => {
                        console.warn('Session revoked! Password was changed from another device.');

                        // تسجيل حركة الطرد الأمني قبل مسح البيانات (مع منع التكرار اللحظي)
                        var evictedUser = currentAuthUser || null;
                        var nowTime = Date.now();
                        var lastLogged = 0;
                        try { lastLogged = parseInt(sessionStorage.getItem('almezo_last_eviction_logged') || '0', 10); } catch (e) { }

                        if (nowTime - lastLogged > 120000) {
                            try { sessionStorage.setItem('almezo_last_eviction_logged', String(nowTime)); } catch (e) { }
                            if (evictedUser && typeof logActivity === 'function') {
                                logActivity({
                                    action: 'session_forced_eviction',
                                    category: 'security',
                                    severity: 'danger',
                                    title: '🚨 طرد أمني: تم تغيير كلمة المرور من جهاز آخر',
                                    details: {
                                        phone: evictedUser.phone || '',
                                        uid: evictedUser.uid || '',
                                        reason: 'Auth version mismatch',
                                        evictedUserName: evictedUser.name || (evictedUser.firstName ? (evictedUser.firstName + ' ' + (evictedUser.lastName || '')).trim() : '')
                                    },
                                    userOverride: evictedUser
                                });
                            }
                        }

                        // 1. أولاً: وضع علامة الطرد الصريح لمنع الكاش من العمل
                        window.__almezo_explicit_logout = true;

                        // 2. ثانياً: مسح كل الكاش بالكامل فوراً
                        try {
                            localStorage.removeItem('almezo_auth_version');
                            localStorage.removeItem('almezo_cached_user');
                            sessionStorage.removeItem('almezo_cached_user');
                        } catch (e) { }

                        // 3. ثالثاً: تحديث الهيدر فوراً ليظهر "تسجيل الدخول" بدل الاسم
                        try {
                            var btn = document.querySelector('.header-login-btn');
                            if (btn) {
                                btn.innerHTML = 'تسجيل الدخول';
                                btn.classList.remove('logged-in');
                                btn.onclick = function () { if (typeof openLoginModal === 'function') openLoginModal(); };
                            }
                        } catch (e) { }

                        // 4. إيقاف المستمع والفحص الدوري
                        if (authSessionUnsubscribe) authSessionUnsubscribe();
                        authSessionUnsubscribe = null;
                        if (sessionCheckInterval) { clearInterval(sessionCheckInterval); sessionCheckInterval = null; }
                        currentAuthUser = null;

                        // 5. تسجيل الخروج من فايربيز وعرض التنبيه الأمني
                        auth.signOut().then(() => {
                            showSecurityEvictionModal();
                        });
                    };

                    if (isInitial) {
                        if (localAuthVersion !== String(data.authVersion)) {
                            if (!localAuthVersion) {
                                localStorage.setItem('almezo_auth_version', String(data.authVersion));
                            } else {
                                forceLogout();
                            }
                        }
                    } else {
                        if (localAuthVersion !== String(data.authVersion)) {
                            forceLogout();
                        }
                    }
                }
            }
        });

        // =============================================
        // نظام الفحص الدوري لصلاحية الجلسة (Session Heartbeat)
        // يتحقق كل 30 ثانية من أن التوكن لا يزال صالحاً.
        // إذا تم تغيير كلمة المرور من جهاز آخر، فايربيز سيرفض التجديد
        // وسيطلق onAuthStateChanged(null) تلقائياً.
        // =============================================
        if (sessionCheckInterval) clearInterval(sessionCheckInterval);
        // كل 5 دقائق ومع ظهور الصفحة فقط: الطرد الفوري عند تغيير كلمة المرور يتم عبر مستمع authVersion
        // أعلاه، وهذا للحسابات الموقوفة أو المحذوفة. كان كل 30 ثانية حتى والصفحة في الخلفية (قرابة 3000
        // طلب يومياً لكل عميل)، وكان أول انقطاع نت يوقف الفحص نهائياً
        sessionCheckInterval = setInterval(async () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            const user = auth.currentUser;
            if (!user) return;
            try {
                await user.getIdToken(true); // إجبار فايربيز على التحقق من السيرفر
            } catch (e) {
                const code = (e && e.code) || '';
                // انقطاع النت ليس إبطالاً للجلسة: نستمر في الفحص لاحقاً
                if (code === 'auth/network-request-failed') return;
                console.warn('Session check failed - token revoked:', code);
                clearInterval(sessionCheckInterval);
                sessionCheckInterval = null;
                // onAuthStateChanged(null) سيُطلق تلقائياً من فايربيز
            }
        }, 5 * 60 * 1000);

    } else {
        // المستخدم غير مسجّل أو سجّل خروجاً
        currentAuthUser = null;
        try {
            if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.clearFirebaseSession === 'function') {
                window.AndroidNativeBridge.clearFirebaseSession();
            }
        } catch (e) { }
        if (window.__almezo_explicit_logout) mzForgetSiteLogin();
        if (authSessionUnsubscribe) {
            authSessionUnsubscribe();
            authSessionUnsubscribe = null;
        }
        if (sessionCheckInterval) {
            clearInterval(sessionCheckInterval);
            sessionCheckInterval = null;
        }

        // إذا لم يكن المستخدم هو من قام بتسجيل الخروج يدوياً،
        // فهذا يعني أن فايربيز أبطل الجلسة (مثلاً بسبب تغيير كلمة المرور من جهاز آخر).
        // في هذه الحالة يجب مسح كل الكاش وإظهار التنبيه الأمني!
        if (!window.__almezo_explicit_logout) {
            // ============================================================
            // إصلاح ظهور "انتهت الجلسة" الكاذب عند التنقل بين الصفحات:
            //
            // عند الانتقال من player.html → index.html، تُعاد الصفحة من الصفر:
            //   • window.__almezo_explicit_logout = undefined (لم يُضبط بعد)
            //   • Firebase يحتاج 1-4 ثوانٍ لاستعادة التوكن من IndexedDB
            // إذا أطلقنا onAuthStateChanged(null) قبل أن يكتمل هذا الاسترداد
            // كان النظام يعتبر الجلسة منتهية ويعرض النافذة الحمراء كاذباً.
            //
            // الحل: إن لم يكتمل التهيئة الأولى بعد وكانت المهلة الزمنية لم تنته،
            //        ننتظر قليلاً ثم نتحقق مجدداً من حالة المستخدم.
            // ============================================================
            var isInitialGracePeriod = (Date.now() - __mzAuthInitTime) < __mzGracePeriodMs;

            var doEvictionCheck = function () {
                __mzEvictionTimer = null;
                // إذا تمكّن Firebase من استعادة الجلسة فعلاً، ألغِ الإجراء
                if (auth.currentUser || window.__almezo_explicit_logout) return;
                // لوحات الإدارة تعرض رسالتها بنفسها (mzPanelGate)
                if (window.mzPanelGate && window.mzPanelGate.active) return;
                // currentAuthUser هنا ممكن يكون النسخة المحفوظة بس (getCurrentUser يعبّيه منها)، لا دخول حقيقي:
                // المدير والمندوب كانوا يبانوا داخلين وأزرار اللوحات طالعة والجلسة ميتة. الزبون العادي كما كان.
                if (currentAuthUser && currentAuthUser.role !== 'admin' && currentAuthUser.role !== 'staff') return;

                var hadCachedUser = false;
                var evictedUser = null;
                try {
                    var cached = localStorage.getItem('almezo_cached_user') || sessionStorage.getItem('almezo_cached_user');
                    if (cached) {
                        hadCachedUser = true;
                        evictedUser = JSON.parse(cached);
                    }
                } catch (e) { }

                if (hadCachedUser) {
                    // حماية إضافية للأجهزة البطيئة والشاشات:
                    // إذا كان الدخول تم حديثاً في آخر 60 ثانية، لا نطرده بل نمنح فرصة إضافية لأن IndexedDB قد يكون متأخراً
                    var loginTime = 0;
                    try { loginTime = parseInt(sessionStorage.getItem('almezo_last_login_time') || localStorage.getItem('almezo_last_login_time') || '0', 10); } catch (e) { }
                    if (Date.now() - loginTime < 60000) {
                        console.warn('Recent login detected - deferring eviction check for slow device');
                        return;
                    }

                    // تسجيل حركة الطرد الأمني قبل مسح البيانات (مع منع التكرار اللحظي)
                    var nowTime = Date.now();
                    var lastLogged = 0;
                    try { lastLogged = parseInt(sessionStorage.getItem('almezo_last_eviction_logged') || '0', 10); } catch (e) { }

                    if (nowTime - lastLogged > 120000) {
                        try { sessionStorage.setItem('almezo_last_eviction_logged', String(nowTime)); } catch (e) { }
                        if (evictedUser && typeof logActivity === 'function') {
                            logActivity({
                                action: 'session_expired',
                                category: 'auth',
                                severity: 'warning',
                                title: 'انتهاء جلسة الحساب على هذا الجهاز (يحتاج تسجيل دخول جديد)',
                                details: {
                                    phone: evictedUser.phone || '',
                                    uid: evictedUser.uid || '',
                                    reason: 'Firebase token revoked',
                                    evictedUserName: evictedUser.name || (evictedUser.firstName ? (evictedUser.firstName + ' ' + (evictedUser.lastName || '')).trim() : '')
                                },
                                userOverride: evictedUser
                            });
                        }
                    }

                    // فايربيز أبطل الجلسة! نمسح كل شيء تماماً ونسجل الخروج الصريح
                    window.__almezo_explicit_logout = true;
                    try {
                        localStorage.removeItem('almezo_cached_user');
                        sessionStorage.removeItem('almezo_cached_user');
                        localStorage.removeItem('almezo_auth_version');
                    } catch (e) { }

                    // تسجيل خروج نهائي من فايربيز لتنظيف IndexedDB ومنع تكرار محاولة الدخول بالجلسة الميتة
                    try {
                        if (typeof auth !== 'undefined' && auth && typeof auth.signOut === 'function') {
                            auth.signOut().catch(function () { });
                        }
                    } catch (e) { }

                    // تحديث الهيدر وأزرار المدير فوراً
                    currentAuthUser = null;
                    try { if (typeof checkFABMode === 'function') checkFABMode(); } catch (e) { }
                    try {
                        var btn = document.querySelector('.header-login-btn');
                        if (btn) {
                            btn.innerHTML = 'تسجيل الدخول';
                            btn.classList.remove('logged-in');
                            btn.onclick = function () { if (typeof openLoginModal === 'function') openLoginModal(); };
                        }
                    } catch (e) { }

                    // رسالة هادئة: لا نخبر العميل أن كلمة مروره تغيّرت وهي لم تتغير
                    showSecurityEvictionModal('expired');
                }
            };

            if (isInitialGracePeriod) {
                // فترة انتظار أولية: نمنح Firebase وقتاً كافياً لاستعادة الجلسة من IndexedDB
                // قبل الحكم بأن الجلسة انتهت فعلاً. هذا يمنع الخطأ الكاذب عند التنقل بين الصفحات.
                if (__mzEvictionTimer) clearTimeout(__mzEvictionTimer);
                var remainingMs = __mzGracePeriodMs - (Date.now() - __mzAuthInitTime);
                if (remainingMs < 2000) remainingMs = 2000;
                __mzEvictionTimer = setTimeout(doEvictionCheck, remainingMs);
            } else {
                // خارج فترة الانتظار: الجلسة انتهت حقاً (تغيير كلمة المرور، حذف الحساب...)
                doEvictionCheck();
            }
        }
    }

    // إبلاغ واجهة المستخدم بتغيير الحالة النهائي فوراً
    if (typeof updateHeaderLoginState === 'function') {
        updateHeaderLoginState();
    } else {
        setTimeout(function () {
            if (typeof updateHeaderLoginState === 'function') updateHeaderLoginState();
        }, 100);
    }
});

// =============================================
// نظام تتبع الأنشطة والأمان لغرفة المراقبة (Security Activity Tracker)
// =============================================

// ذاكرة تخزين مؤقتة للـ IP العام لمنع تكرار الطلبات وتسريع التتبع
var cachedClientIpData = null;

async function fetchClientPublicIp() {
    if (cachedClientIpData && cachedClientIpData.ip && cachedClientIpData.ip !== 'غير متوفر' && !cachedClientIpData.ip.includes('Offline')) {
        return cachedClientIpData;
    }

    try {
        const stored = localStorage.getItem('almezo_client_ip_data') || sessionStorage.getItem('almezo_client_ip_data');
        if (stored) {
            cachedClientIpData = JSON.parse(stored);
            if (cachedClientIpData && cachedClientIpData.ip && cachedClientIpData.ip !== 'غير متوفر' && !cachedClientIpData.ip.includes('Offline')) {
                return cachedClientIpData;
            }
        }
    } catch (e) { }

    function fetchWithTimeout(url, ms) {
        return Promise.race([
            fetch(url, { cache: 'no-store' }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
        ]);
    }

    try {
        // المحاولة 1: ipwho.is السريع والشامل جداً
        const res = await fetchWithTimeout('https://ipwho.is/', 2500);
        if (res.ok) {
            const data = await res.json();
            if (data && data.ip) {
                cachedClientIpData = {
                    ip: data.ip,
                    city: data.city || '',
                    country: data.country || '',
                    org: (data.connection && data.connection.isp) ? data.connection.isp : (data.org || ''),
                    flag: (data.flag && data.flag.emoji) ? data.flag.emoji : '🌐',
                    source: 'ipwhois'
                };
                try {
                    localStorage.setItem('almezo_client_ip_data', JSON.stringify(cachedClientIpData));
                    sessionStorage.setItem('almezo_client_ip_data', JSON.stringify(cachedClientIpData));
                } catch (e) { }
                return cachedClientIpData;
            }
        }
    } catch (e) { }

    try {
        // المحاولة 2: ipify المضمون عالمياً
        const res2 = await fetchWithTimeout('https://api.ipify.org?format=json', 2000);
        if (res2.ok) {
            const data2 = await res2.json();
            if (data2 && data2.ip) {
                cachedClientIpData = {
                    ip: data2.ip,
                    city: '',
                    country: '',
                    org: '',
                    flag: '🌐',
                    source: 'ipify'
                };
                try {
                    localStorage.setItem('almezo_client_ip_data', JSON.stringify(cachedClientIpData));
                    sessionStorage.setItem('almezo_client_ip_data', JSON.stringify(cachedClientIpData));
                } catch (e) { }
                return cachedClientIpData;
            }
        }
    } catch (e) { }

    cachedClientIpData = { ip: 'غير متوفر (Offline)', city: '', country: '', org: '', flag: '🌐', source: 'none' };
    return cachedClientIpData;
}

// بدء جلب الـ IP العام في الخلفية فور تحميل السكربت
try { fetchClientPublicIp(); } catch (e) { }

// =============================================
// معرّف الجهاز (v2) — بداية الكتلة المختبرة
// =============================================
// البصمة القديمة كانت تُحسب من صفات عامة يشترك فيها آلاف الأجهزة (دقة الشاشة، عدد الأنوية،
// الذاكرة، اللغة، المنطقة الزمنية)، و"بصمة الرسم" فيها كانت آخر 16 حرفاً من صورة PNG، وهي
// نفسها في كل صور العالم (مقطع IEND). فكل أجهزة الكمبيوتر بنفس المواصفات تأخذ نفس البصمة،
// وحظر جهاز واحد يحظر كل جهاز مطابق له، و3 محاولات خاطئة من شخص تقفل الآخرين معه.
//
// المعرّف الجديد فريد لكل جهاز:
//   AD-  تطبيق أندرويد: ANDROID_ID من النظام (يصمد أمام مسح البيانات وإعادة التثبيت)
//   WG-  برنامج الكمبيوتر: MachineGuid من ويندوز (يصمد أمام إعادة تثبيت البرنامج)
//   WB-  المتصفح: رقم عشوائي محفوظ (المتصفحات تمنع أي معرّف يصمد أمام مسح البيانات)
// الاسم getHardwareFingerprint باقٍ كما هو لأن كل الكود يستدعيه.
//
// لا ثوابت على مستوى الملف: إن فشل تحميل مكتبة Firebase (بلا إنترنت، أو حجب الـ CDN) يتوقف
// هذا الملف عند سطره 22، فتبقى الدوال متاحة (الدوال تُرفع) بينما لا تُسند المتغيّرات أبداً.
// اكتُشف هذا بالتشغيل في المحاكي: كان مفتاح التخزين undefined. كل شيء هنا داخل الدوال.
var _deviceIdCache;
var _deviceIdSource;

function deviceIdStorageKey() { return 'almezo_device_id_v2'; }
function isValidDeviceId(v) { return typeof v === 'string' && /^(AD|WG|WB)-[A-F0-9]{32}$/.test(v); }

/** المعرّف الثابت من التطبيق الأصلي، أو نص فارغ في المتصفح العادي. */
function nativeDeviceId() {
    try {
        if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.getDeviceId === 'function') {
            var a = String(window.AndroidNativeBridge.getDeviceId() || '');
            if (/^AD-[A-F0-9]{32}$/.test(a)) return a;
        }
    } catch (e) { }
    try {
        var w = window.electronAPI && window.electronAPI.deviceId;
        if (typeof w === 'string' && /^WG-[A-F0-9]{32}$/.test(w)) return w;
    } catch (e) { }
    return '';
}

function randomBrowserDeviceId() {
    var hex = '';
    try {
        var c = window.crypto || window.msCrypto;
        var b = new Uint8Array(16);
        c.getRandomValues(b);
        for (var i = 0; i < b.length; i++) hex += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    } catch (e) {
        hex = '';
        for (var j = 0; j < 32; j++) hex += Math.floor(Math.random() * 16).toString(16);
    }
    return 'WB-' + hex.toUpperCase();
}

function getHardwareFingerprint() {
    // ثابت طوال عمر الصفحة: كل الاستدعاءات (الحظر، السجلات، القفل) ترى نفس القيمة
    if (_deviceIdCache) return _deviceIdCache;
    var id = nativeDeviceId();
    var source = id ? (id.indexOf('AD-') === 0 ? 'android' : 'windows') : '';
    if (!id) {
        try {
            var stored = localStorage.getItem(deviceIdStorageKey());
            if (isValidDeviceId(stored)) { id = stored; source = 'stored'; }
        } catch (e) { }
    }
    if (!id) { id = randomBrowserDeviceId(); source = 'new-browser'; }
    try { localStorage.setItem(deviceIdStorageKey(), id); } catch (e) { }
    _deviceIdCache = id;
    _deviceIdSource = source;
    return id;
}

/**
 * البصمة القديمة (HW-xxxxxxxx) لفترة الانتقال فقط، ولا تُحسب من جديد أبداً.
 * تُقرأ فقط من جهاز كان يحملها قبل التحديث: الحظرات القديمة مبنية عليها فتبقى سارية على
 * الأجهزة التي كانت مطابقة لها، حتى ينقلها المدير لمعرّفها الجديد من غرفة المراقبة.
 * الجهاز الجديد لا يحسبها، فلا يرث حظراً قديماً لا يخصه (وهذا أصل مشكلة الأبرياء).
 */
function getLegacyFingerprint() {
    try {
        var s = localStorage.getItem('almezo_device_fingerprint');
        if (s && /^HW-[A-F0-9]{1,8}$/.test(s)) return s;
    } catch (e) { }
    return '';
}

/**
 * قرار شاشة الحظر من كل المصادر معاً (معرّف الجهاز، البصمة القديمة، الحساب).
 * لا يرفع أي مصدر حظراً فرضه مصدر آخر، ولا تُرفع الشاشة قبل أن تُعرف حالة كل المصادر.
 * @param {Object} st { devices: {id: {known, banned, reason}}, account: {banned, reason} }
 * @returns {{show: boolean, kind?: string, reason?: string, remove?: boolean}}
 */
function resolveLockdownDecision(st) {
    var ids = Object.keys((st && st.devices) || {});
    for (var i = 0; i < ids.length; i++) {
        var d = st.devices[ids[i]];
        if (d && d.banned) return { show: true, kind: 'device', reason: d.reason || '' };
    }
    if (st && st.account && st.account.banned) {
        return { show: true, kind: 'account', reason: st.account.reason || '' };
    }
    var allKnown = ids.every(function (k) { return st.devices[k] && st.devices[k].known; });
    return { show: false, remove: allKnown };
}
// =============================================
// معرّف الجهاز (v2) — نهاية الكتلة المختبرة
// =============================================

function getVisitorId() {
    try {
        let vid = localStorage.getItem('almezo_visitor_id');
        if (!vid) {
            vid = 'v_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now().toString(36);
            localStorage.setItem('almezo_visitor_id', vid);
        }
        return vid;
    } catch (e) {
        return 'unknown_visitor';
    }
}

// =============================================
// نظام الحظر التصاعدي التدريجي للحماية من التخمين (Progressive Lockout Engine)
// سلم الحظر: 1 دقيقة -> 5 دقائق -> 30 دقيقة -> 60 دقيقة -> 24 ساعة
// =============================================

var LOCKOUT_TIERS_SECONDS = [
    60,      // المستوى 1: دقيقة واحدة (60 ثانية)
    300,     // المستوى 2: 5 دقائق (300 ثانية)
    600,     // المستوى 3: 10 دقائق (600 ثانية)
    1800,    // المستوى 4: 30 دقيقة (1800 ثانية)
    3600,    // المستوى 5: 60 دقيقة (ساعة)
    86400    // المستوى 6+: 24 ساعة (يوم كامل)
];

function formatDurationArabic(seconds) {
    if (seconds < 60) return seconds + ' ثانية';
    if (seconds === 60) return 'دقيقة واحدة';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' دقائق';
    if (seconds === 3600) return 'ساعة واحدة';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' ساعات';
    return '24 ساعة (يوم كامل)';
}

function getLockoutStorageKey() {
    const hw = getHardwareFingerprint();
    return 'almezo_sec_lock_' + hw;
}

/**
 * فحص ما إذا كان الجهاز محظوراً حالياً
 */
function checkDeviceLockout() {
    try {
        const hw = getHardwareFingerprint();
        const legacyHw = getLegacyFingerprint();
        if (hw) {
            // الحظر الدائم قد يكون مسجلاً بالمعرّف الجديد أو بالبصمة القديمة (فترة الانتقال)
            const banStr = localStorage.getItem('almezo_banned_hw_' + hw) ||
                (legacyHw ? localStorage.getItem('almezo_banned_hw_' + legacyHw) : null);
            if (banStr) {
                try {
                    const b = JSON.parse(banStr);
                    if (b && b.isBanned) {
                        return {
                            isLocked: true,
                            isBanned: true,
                            isPermanent: true,
                            remainingSeconds: 999999999,
                            tierIndex: 99,
                            attempts: 3,
                            formattedDuration: 'حظر دائم بقرار الإدارة',
                            reason: b.reason || 'حظر إداري دائم'
                        };
                    }
                } catch (e) { }
            }
        }

        const key = getLockoutStorageKey();
        const dataStr = localStorage.getItem(key) || sessionStorage.getItem(key);
        if (!dataStr) {
            return { isLocked: false, remainingSeconds: 0, tierIndex: 0, attempts: 0 };
        }

        const data = JSON.parse(dataStr);
        const now = Date.now();

        if (data.lockedUntil && now < data.lockedUntil) {
            const remaining = Math.ceil((data.lockedUntil - now) / 1000);
            return {
                isLocked: true,
                isPermanent: !!data.permanent,
                lockScope: data.lockScope || '',
                caseCode: data.caseCode || '',
                remainingSeconds: remaining,
                tierIndex: data.tierIndex || 0,
                attempts: 3,
                formattedDuration: formatDurationArabic(data.durationSeconds || LOCKOUT_TIERS_SECONDS[data.tierIndex || 0])
            };
        }

        // انتهت فترة الحظر
        return {
            isLocked: false,
            remainingSeconds: 0,
            tierIndex: data.tierIndex || 0,
            attempts: data.attempts || 0
        };
    } catch (e) {
        return { isLocked: false, remainingSeconds: 0, tierIndex: 0, attempts: 0 };
    }
}

/**
 * السيرفر هو مرجع الحظر (دالة loginGuard): يعدّ المحاولات ببصمة الجهاز وعنوان IP
 * معاً، فلا يتجاوزه أحد بمسح بيانات المتصفح أو بنافذة خفية أو بتبديل المتصفح. وما يُحفظ هنا
 * نسخة للعرض الفوري وللعمل عند انقطاع الاتصال.
 */
var lockGeneration = 0;
async function serverLoginGuard(action, phone) {
    if (action !== 'check') lockGeneration++;
    const generation = lockGeneration;
    try {
        if (typeof functions === 'undefined' || !functions) return null;
        const res = await functions.httpsCallable('loginGuard')({
            action: action,
            phone: phone || '',
            hw: getHardwareFingerprint(),
            device: getClientDeviceInfo()
        });
        const data = (res && res.data) || null;
        if (generation !== lockGeneration || !data || typeof data.locked !== 'boolean') return null;
        cacheLockoutLocally(data, phone);
        return data;
    } catch (e) {
        console.warn('loginGuard call failed:', e && e.message);
        return null;
    }
}
window.serverLoginGuard = serverLoginGuard;

/** حفظ ما قاله السيرفر محلياً ليعمل العدّاد وشاشة الحظر فوراً. */
function cacheLockoutLocally(data, phone) {
    try {
        const key = getLockoutStorageKey();
        if (data.locked && data.remainingSeconds > 0) {
            const payload = {
                lockScope: data.lockScope || '',
                caseCode: data.caseCode || '',
                permanent: !!data.permanent,
                tierIndex: data.tierIndex || 0,
                durationSeconds: data.durationSeconds || (data.remainingSeconds || 60),
                lockedUntil: Date.now() + (data.remainingSeconds * 1000),
                attempts: 3,
                phone: phone || '',
                hw: getHardwareFingerprint()
            };
            localStorage.setItem(key, JSON.stringify(payload));
            sessionStorage.setItem(key, JSON.stringify(payload));
        } else if (data.attempts !== undefined) {
            const payload = { tierIndex: data.tierIndex || 0, attempts: data.attempts || 0, phone: phone || '' };
            localStorage.setItem(key, JSON.stringify(payload));
            sessionStorage.setItem(key, JSON.stringify(payload));
        }
    } catch (e) { }
}

/**
 * تسجيل محاولة فاشلة وتفعيل مدة الحظر المناسبة إذا بلغت 3 محاولات
 */
function recordFailedAttemptAndLockout(phone) {
    try {
        const key = getLockoutStorageKey();
        const currentStatus = checkDeviceLockout();

        let tierIndex = currentStatus.tierIndex || 0;
        let attempts = (currentStatus.attempts || 0) + 1;

        if (attempts >= 3) {
            // تفعيل الحظر للمستوى الحالي ثم تجهيز المستوى التالي للحظر القادم
            const durationSeconds = LOCKOUT_TIERS_SECONDS[Math.min(tierIndex, LOCKOUT_TIERS_SECONDS.length - 1)];
            const lockedUntil = Date.now() + (durationSeconds * 1000);
            const nextTierIndex = Math.min(tierIndex + 1, LOCKOUT_TIERS_SECONDS.length - 1);

            const lockPayload = {
                tierIndex: nextTierIndex,
                durationSeconds: durationSeconds,
                lockedUntil: lockedUntil,
                attempts: 0,
                phone: phone || '',
                hw: getHardwareFingerprint(),
                ip: (cachedClientIpData && cachedClientIpData.ip) ? cachedClientIpData.ip : ''
            };

            localStorage.setItem(key, JSON.stringify(lockPayload));
            sessionStorage.setItem(key, JSON.stringify(lockPayload));

            // الحفظ في قاعدة البيانات يتولاه السيرفر (loginGuard)، فالقواعد تمنع كتابة الأجهزة

            return {
                lockedNow: true,
                tierIndex: tierIndex,
                durationSeconds: durationSeconds,
                formattedDuration: formatDurationArabic(durationSeconds),
                remainingSeconds: durationSeconds,
                attempts: 3
            };
        } else {
            // حفظ عدد المحاولات (1 أو 2)
            const payload = {
                tierIndex: tierIndex,
                attempts: attempts,
                phone: phone || ''
            };
            localStorage.setItem(key, JSON.stringify(payload));
            sessionStorage.setItem(key, JSON.stringify(payload));

            return {
                lockedNow: false,
                attempts: attempts,
                remainingAttempts: 3 - attempts,
                tierIndex: tierIndex
            };
        }
    } catch (e) {
        return { lockedNow: false, attempts: 1, remainingAttempts: 2, tierIndex: 0 };
    }
}

/**
 * تصفير الحظر والمحاولات الفاشلة للجهاز عند تسجيل الدخول بنجاح أو رفع الحظر
 */
function resetDeviceLockout() {
    lockGeneration++;
    try {
        const key = getLockoutStorageKey();
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
        const hw = getHardwareFingerprint();
        if (hw) {
            localStorage.removeItem('almezo_sec_lock_' + hw);
            sessionStorage.removeItem('almezo_sec_lock_' + hw);
        }
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith('almezo_sec_lock_')) {
                localStorage.removeItem(k);
            }
        }
    } catch (e) { }
}

/**
 * فتح الواجهة وإلغاء تجميد الحقول فوراً عند رفع الحظر
 */
function unlockUiImmediately(showBanner = true) {
    resetDeviceLockout();
    if (typeof lockoutCountdownInterval !== 'undefined' && lockoutCountdownInterval) {
        clearInterval(lockoutCountdownInterval);
        lockoutCountdownInterval = null;
    }
    const bannerEl = document.getElementById('loginLockoutBanner');
    const errEl = document.getElementById('loginGeneralError');
    const btn = document.getElementById('confirmLoginBtn');
    const phoneInput = document.getElementById('loginPhone');
    const passInput = document.getElementById('loginPassword');

    if (phoneInput) phoneInput.disabled = false;
    if (passInput) passInput.disabled = false;
    if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-sign-in-alt"></i> دخول للحساب';
    }
    if (bannerEl) {
        if (showBanner) {
            bannerEl.style.display = 'block';
            bannerEl.innerHTML = '<div style="background: rgba(76, 175, 80, 0.2); border: 1.8px solid #4caf50; border-radius: 10px; padding: 14px; text-align: center; color: #fff;"><i class="fas fa-unlock-alt" style="color: #69f0ae; font-size: 1.6rem; margin-bottom: 6px; display:block;"></i><div style="font-weight: 800; color: #81c784; font-size: 1rem;">لم يعد حظر الدخول المؤقت سارياً</div><div style="font-size: 0.85rem; color: #c8e6c9; margin-top: 4px;">يمكنك الآن إدخال بياناتك وتسجيل الدخول مباشرة.</div></div>';
        } else {
            bannerEl.style.display = 'none';
            bannerEl.innerHTML = '';
        }
    }
    if (errEl) {
        errEl.style.display = 'none';
        errEl.innerText = '';
    }
}

/**
 * مستمع لحظي دائم (Realtime Snapshot) على وثيقة الحظر الخاصة بالجهاز
 */
var lockoutUnsubscribeRef = null;

/**
 * متابعة حالة الحظر: الجهاز لم يعد يقرأ سجل الحظر مباشرة (صار للمدير وحده حفاظاً على
 * خصوصية الأرقام وعناوين IP)، فيسأل السيرفر كل 20 ثانية ما دام محظوراً، فيرتفع الحظر
 * تلقائياً خلال ثوانٍ من رفعك له في اللوحة.
 */
// The timer and the manual check share one request. A failed check never unlocks the form.
var pendingLockCheck = null;
function refreshLoginLock() {
    if (pendingLockCheck) return pendingLockCheck;
    var before = checkDeviceLockout();
    pendingLockCheck = serverLoginGuard('check', '').then(function (state) {
        if (!state) return null;
        if (state.locked === false && !checkDeviceLockout().isPermanent) {
            unlockUiImmediately(true);
        } else if (state.locked && state.remainingSeconds > 0 &&
            (before.lockScope !== state.lockScope || before.caseCode !== state.caseCode ||
             !!before.isPermanent !== !!state.permanent || Math.abs(before.remainingSeconds - state.remainingSeconds) > 3)) {
            startLockoutCountdown(state.remainingSeconds, null, document.getElementById('confirmLoginBtn'),
                state.formattedDuration, state.tierIndex, state);
        }
        return state;
    }).catch(function () { return null; }).finally(function () { pendingLockCheck = null; });
    return pendingLockCheck;
}

function listenToDeviceLockoutUpdates() {
    try {
        if (lockoutPollTimer) return;
        lockoutPollTimer = setInterval(async function () {
            try {
                var local = checkDeviceLockout();
                var counting = (typeof lockoutCountdownInterval !== 'undefined' && lockoutCountdownInterval !== null);
                if (!local.isLocked && !counting) return;
                await refreshLoginLock();
            } catch (e) { }
        }, 20000);
    } catch (e) { }
}

var lockoutPollTimer = null;

// تشغيل المستمع اللحظي تلقائياً
if (typeof window !== 'undefined') {
    setTimeout(listenToDeviceLockoutUpdates, 1500);

    // الاستماع لإشارات التصفير بين التبويبات المفتوحة في نفس المتصفح
    window.addEventListener('storage', function (e) {
        if (e.key === 'almezo_lockout_lifted_signal' || (e.key && e.key.startsWith('almezo_sec_lock_'))) {
            unlockUiImmediately();
        }
    });
}

/**
 * فحص سحابي لحالة الحظر ومزامنته عبر كافة متصفحات الجهاز والـ IP
 */
async function syncLockoutFromCloud() {
    try {
        listenToDeviceLockoutUpdates();
        // السيرفر يعرف حظر هذا الجهاز ببصمته وعنوان IP معاً، حتى لو كان الحظر فُرض من متصفح آخر
        const wasLocked = checkDeviceLockout().isLocked || (typeof lockoutCountdownInterval !== 'undefined' && !!lockoutCountdownInterval);
        const state = await serverLoginGuard('check', '');
        if (!state) return;
        if (state.locked && state.remainingSeconds > 0) {
            const errEl = document.getElementById('loginGeneralError');
            const btn = document.getElementById('confirmLoginBtn');
            if (typeof startLockoutCountdown === 'function') {
                startLockoutCountdown(state.remainingSeconds, errEl, btn, state.formattedDuration, state.tierIndex || 0, state);
            }
        } else {
            if (wasLocked && !checkDeviceLockout().isPermanent) unlockUiImmediately(true);
        }
    } catch (e) { }
}

/**
 * دالة تحكم المدير لحظر جهاز نهائياً ببصمته فقط (Hardware Ban)
 * الحظر دائم ولا يُرفع تلقائياً إلا بإجراء يدوي صريح من المدير
 */
/**
 * حظر جهاز نهائياً ببصمته.
 * @param {string} hw بصمة الجهاز
 * @param {string} reason سبب الحظر
 * @param {Object} [identity] لقطة هوية وقت الحظر: { userName, phone, ip, city, country, os, browser, appPlatform }
 *   تُخزَّن داخل مستند الحظر لأن قائمة المحظورين كانت تستنتج هذه البيانات من آخر 1500 حركة فقط،
 *   فتفقد اسم وهاتف وعنوان أي محظور قديم بعد أن تخرج حركاته من نافذة السجلات الحية.
 */
async function adminBanDevice(hw, reason, identity) {
    if (!hw || hw === 'غير متوفر') throw new Error('بصمة الجهاز غير صالحة');
    const cleanHw = hw.replace(/[^\w-]/g, '').trim();
    if (!cleanHw) throw new Error('بصمة الجهاز غير صالحة');

    const banReason = reason || 'حظر إداري دائم بقرار من المدير العام';
    const idn = identity || {};
    const snap = {};
    ['userName', 'phone', 'ip', 'city', 'country', 'os', 'browser', 'appPlatform', 'role'].forEach(function (k) {
        const v = idn[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            snap[k] = String(v).trim().slice(0, 120);
        }
    });

    const banPayload = {
        key: 'hw_' + cleanHw,
        hw: cleanHw,
        status: 'permanent_banned',
        isBanned: true,
        isPermanent: true,
        lockedUntil: 4102444800000, // سنة 2100 - حظر دائم لا ينتهي تلقائياً
        durationSeconds: 999999999,
        formattedDuration: 'حظر دائم بقرار الإدارة',
        bannedAt: (typeof firebase !== 'undefined' && firebase.firestore) ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
        bannedAtMillis: Date.now(),
        reason: banReason,
        bannedBy: (typeof auth !== 'undefined' && auth.currentUser) ? auth.currentUser.uid : 'admin'
    };

    // 1. الكتابة المباشرة في Firestore
    let writeSuccess = false;
    let writeError = null;
    if (typeof db !== 'undefined' && db) {
        try {
            await db.collection('security_lockouts').doc('hw_' + cleanHw).set(banPayload, { merge: true });
            writeSuccess = true;
        } catch (dbErr) {
            writeError = dbErr;
            console.warn('Direct Firestore ban write error:', dbErr);
        }
    }

    // 1.b لقطة الهوية في مجموعة خاصة بالمدير فقط.
    // لا تُدمج في مستند الحظر نفسه: ذلك المستند مقروء بلا مصادقة حتى يعرف كل
    // جهاز حالة حظره، فتخزين الاسم والهاتف والـ IP فيه يكشفها لمن يعرف البصمة.
    if (writeSuccess && Object.keys(snap).length && typeof db !== 'undefined' && db) {
        try {
            await db.collection('security_lockouts_meta').doc('hw_' + cleanHw).set(Object.assign({
                hw: cleanHw,
                capturedAtMillis: Date.now()
            }, snap), { merge: true });
        } catch (metaErr) {
            // فشل اللقطة لا يُبطل الحظر نفسه
            console.warn('تعذر حفظ لقطة هوية المحظور:', metaErr);
        }
    }

    // 2. إذا كانت هناك دالة سحابية متوفرة وفشلت الكتابة المباشرة
    if (!writeSuccess && typeof functions !== 'undefined' && functions) {
        try {
            const res = await functions.httpsCallable('adminBanDevice')({ hw: cleanHw, reason: banReason, identity: snap });
            if (res && res.data && res.data.ok) {
                writeSuccess = true;
            }
        } catch (e) {
            console.warn('Callable adminBanDevice warning:', e);
        }
    }

    // إذا فشل الحظر بكلتا الوسيلتين
    if (!writeSuccess) {
        if (writeError && (writeError.code === 'permission-denied' || (writeError.message && writeError.message.includes('permission')))) {
            throw new Error('أذونات غير كافية في Firestore. يرجى التأكد من نشر قواعد firestore.rules في لوحة Firebase Console للسماح للمدير بالكتابة في security_lockouts.');
        }
        throw writeError || new Error('تعذر إتمام عملية الحظر على السيرفر');
    }

    // 3. إذا كان المدير على نفس الجهاز
    const myHw = getHardwareFingerprint();
    if (myHw === cleanHw) {
        localStorage.setItem('almezo_banned_hw_' + cleanHw, JSON.stringify({
            isBanned: true,
            reason: banReason,
            bannedAt: Date.now()
        }));
    }

    // 4. تسجيل حركة إدارية في سجل الرصد
    if (typeof logActivity === 'function') {
        try {
            await logActivity({
                action: 'admin_ban_device',
                category: 'admin',
                severity: 'danger',
                title: '⛔ قام المدير بحظر جهاز (' + cleanHw + ') نهائياً من دخول الموقع',
                details: {
                    hw: cleanHw,
                    type: 'permanent_hardware_ban',
                    reason: banReason
                }
            });
        } catch (logErr) {
            console.warn('تعذر تسجيل حركة الحظر:', logErr);
        }
    }

    return true;
}

/**
 * دالة تحكم المدير لرفع الحظر عن أي جهاز / رقم فوراً ومزامنته لحظياً
 */
async function adminLiftDeviceLockout(hw, phone, ip) {
    if (!hw && !phone && !ip) throw new Error('معرف الجهاز غير محدد');
    const cleanHw = hw ? hw.replace(/[^\w-]/g, '').trim() : '';

    // 1. تصفير الحظر المحلي فوراً (إن كان المدير على نفس الجهاز فقط، كما يقول التعليق)
    try {
        const myHwNow = (typeof getHardwareFingerprint === 'function') ? getHardwareFingerprint() : '';
        if (cleanHw && myHwNow === cleanHw) {
            resetDeviceLockout();
            unlockUiImmediately();
        }
        if (cleanHw) {
            localStorage.removeItem('almezo_banned_hw_' + cleanHw);
            localStorage.setItem('almezo_lockout_lifted_signal', JSON.stringify({ hw: cleanHw, time: Date.now() }));
        }
    } catch (e) { }

    // كل مسار يسجّل نجاحه؛ إن فشلا معاً يُرمى خطأ بدل رسالة نجاح زائفة
    let directOk = false;
    let callableOk = false;
    let lastErr = null;

    // 2. رفع الحظر في Firestore مباشرة لسرعة الاستجابة اللحظية
    if (cleanHw && typeof db !== 'undefined' && db) {
        try {
            await db.collection('security_lockouts').doc('hw_' + cleanHw).set({
                status: 'lifted_by_admin',
                isBanned: false,
                isPermanent: false,
                lockedUntil: 0,
                attempts: 0,
                tierIndex: 0,
                liftedAt: (typeof firebase !== 'undefined' && firebase.firestore) ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
                liftedBy: (typeof auth !== 'undefined' && auth.currentUser) ? auth.currentUser.uid : 'admin'
            }, { merge: true });
            directOk = true;
            // لقطة الهوية لم يعد لها سبب بعد رفع الحظر: لا نحتفظ ببيانات شخص غير محظور
            try {
                await db.collection('security_lockouts_meta').doc('hw_' + cleanHw).delete();
            } catch (metaErr) {
                console.warn('تعذر حذف لقطة هوية الجهاز:', metaErr);
            }
        } catch (e) {
            lastErr = e;
            console.warn('Direct Firestore lift error:', e);
        }
    }

    // 3. رفع الحظر في السيرفر عبر Cloud Function
    if (typeof functions !== 'undefined' && functions) {
        try {
            await functions.httpsCallable('liftLockout')({ hw: cleanHw, phone: phone || '', ip: ip || '' });
            callableOk = true;
        } catch (fnErr) {
            lastErr = lastErr || fnErr;
            console.warn('Callable liftLockout warning:', fnErr);
        }
    }

    if (!directOk && !callableOk) {
        throw lastErr || new Error('تعذر رفع الحظر على السيرفر');
    }

    // 4. تسجيل حركة إدارية في سجل الرصد
    if (typeof logActivity === 'function') {
        try {
            await logActivity({
                action: 'admin_lift_lockout',
                category: 'admin',
                severity: 'warning',
                title: '🔓 قام المدير برفع الحظر الأمني عن جهاز (' + (cleanHw || hw) + ')' + (phone ? ' - ' + phone : ''),
                details: {
                    hw: cleanHw || hw,
                    phone: phone || ''
                }
            });
        } catch (logErr) {
            console.warn('تعذر تسجيل حركة رفع الحظر:', logErr);
        }
    }

    return true;
}

/**
 * حظر حساب (لا جهاز): يُعطَّل الحساب في Firebase Auth من السيرفر فلا يسجّل صاحبه الدخول من
 * أي جهاز، وتُلغى جلساته، وتظهر له شاشة الإيقاف فوراً إن كان متصلاً.
 * تنبيه: لا يوقف اشتراك IPTV نفسه؛ صاحبه يعرف بيانات Xtream ويستطيع استخدامها في أي تطبيق،
 * فالإيقاف الكامل يتطلب أيضاً تعطيل الاشتراك من لوحة Xtream.
 */
async function adminBanAccount(uid, reason) {
    if (!uid) throw new Error('معرّف الحساب غير محدد');
    if (typeof functions === 'undefined' || !functions) throw new Error('خدمة السيرفر غير متاحة');
    const res = await functions.httpsCallable('adminBanAccount')({
        uid: String(uid),
        reason: reason || 'تم إيقاف هذا الحساب بقرار من الإدارة'
    });
    if (!res || !res.data || !res.data.ok) throw new Error('تعذر إيقاف الحساب على السيرفر');
    return res.data;
}

async function adminUnbanAccount(uid) {
    if (!uid) throw new Error('معرّف الحساب غير محدد');
    if (typeof functions === 'undefined' || !functions) throw new Error('خدمة السيرفر غير متاحة');
    const res = await functions.httpsCallable('adminUnbanAccount')({ uid: String(uid) });
    if (!res || !res.data || !res.data.ok) throw new Error('تعذر رفع إيقاف الحساب على السيرفر');
    return res.data;
}

window.adminBanDevice = adminBanDevice;
window.adminLiftDeviceLockout = adminLiftDeviceLockout;
/**
 * رسالة نتيجة الإيقاف كما حدثت فعلاً (كانت تقول «وإنهاء جلساته» حتى لو فشل إنهاء الجلسات):
 * يرجع { text, type } لـ showToast.
 */
function mzBanResultMessage(res, name) {
    var who = name ? ' ' + name : '';
    if (res && res.authDisabled === false) {
        return { text: '⚠️ سُجّل الإيقاف' + who + '، لكن حساب الدخول غير موجود في Firebase (ربما حُذف سابقاً)', type: 'info' };
    }
    if (res && res.tokensRevoked === false) {
        return { text: '🟡 تم إيقاف الحساب' + who + ' وتعطيل دخوله، لكن تعذر إنهاء بعض جلساته المفتوحة — تنتهي وحدها خلال ساعة، وتقدر تعيد تطبيق الإيقاف من «سلامة البيانات»', type: 'info' };
    }
    return { text: '⛔ تم إيقاف الحساب' + who + ' وإنهاء جلساته', type: 'success' };
}
window.mzBanResultMessage = mzBanResultMessage;
window.adminBanAccount = adminBanAccount;
window.adminUnbanAccount = adminUnbanAccount;
window.getLegacyFingerprint = getLegacyFingerprint;
window.syncLockoutFromCloud = syncLockoutFromCloud;
window.listenToDeviceLockoutUpdates = listenToDeviceLockoutUpdates;
window.unlockUiImmediately = unlockUiImmediately;

function getClientDeviceInfo() {
    try {
        const ua = navigator.userAgent || '';
        const nav = window.navigator || {};
        const maxTouch = nav.maxTouchPoints || 0;

        // برنامج الكمبيوتر: electronAPI من ملف التمهيد هو الدليل القاطع. الاعتماد على وجود
        // window.AlMeZ0App وحده كان خطأً: الملف نفسه يُحمَّل في متصفح الهاتف أيضاً، فكان كل
        // زائر من الجوال يُسجَّل "برنامج كمبيوتر" ونوع جهازه يظهر خاطئاً في غرفة المراقبة.
        const isWindowsApp = !!(window.electronAPI && window.electronAPI.isElectron) ||
            !!(window.AlMeZ0App && window.AlMeZ0App.isElectron) ||
            /Electron|ALmEz0-PC/i.test(ua);

        // تطبيق أندرويد: جسر التطبيق الأصلي أو Capacitor في وضع أصلي فعلاً
        const isAndroidApp = !isWindowsApp && (
            !!window.AndroidNativeBridge ||
            !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) ||
            !!(window.AlMeZ0App && window.AlMeZ0App.isCapacitor && window.AlMeZ0App.isNative) ||
            /ALmEz0-Android/i.test(ua)
        );

        // نظام التشغيل. آيباد الحديث يعرّف نفسه كـ Mac، فنميّزه باللمس.
        let os = 'غير معروف';
        if (/android/i.test(ua)) os = 'Android';
        else if (/iphone/i.test(ua)) os = 'iOS (iPhone)';
        else if (/ipad/i.test(ua)) os = 'iPadOS';
        else if (/ipod/i.test(ua)) os = 'iOS';
        else if (/mac os x|macintosh/i.test(ua)) os = maxTouch > 1 ? 'iPadOS' : 'macOS';
        else if (/windows nt 10/i.test(ua)) os = 'Windows 10/11';
        else if (/windows/i.test(ua)) os = 'Windows';
        else if (/cros/i.test(ua)) os = 'ChromeOS';
        else if (/linux/i.test(ua)) os = 'Linux';
        else if (isWindowsApp) os = 'Windows';

        let browser = 'غير معروف';
        let appPlatform = 'web'; // 'android_app' | 'windows_app' | 'web'

        if (isAndroidApp) {
            appPlatform = 'android_app';
            browser = 'تطبيق أندرويد (ALmEz0 App)';
            if (os === 'غير معروف') os = 'Android';
        } else if (isWindowsApp) {
            appPlatform = 'windows_app';
            browser = 'برنامج كمبيوتر (ALmEz0 PC)';
        } else {
            if (/edg/i.test(ua)) browser = 'Microsoft Edge';
            else if (/opr|opera/i.test(ua)) browser = 'Opera';
            else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
            else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
            else if (/crios/i.test(ua)) browser = 'Chrome (iPhone)';
            else if (/chrome/i.test(ua)) browser = 'Chrome';
            else if (/safari/i.test(ua)) browser = 'Safari';
        }

        // نوع الجهاز: تلفاز، هاتف، لوحي، أو كمبيوتر
        let bridgeTv = false;
        try { bridgeTv = !!(window.AndroidNativeBridge && typeof window.AndroidNativeBridge.isTvDevice === 'function' && window.AndroidNativeBridge.isTvDevice()); } catch (e) { }
        const isTv = bridgeTv ||
            /tv|smart-tv|smarttv|googletv|appletv|crkey|bravia|aft|mibox|tx9|box|philipstv|netcast|webos|tizen|stb|receiver/i.test(ua) ||
            // أندرويد بلا "mobile" وبلا شاشة لمس = رسيفر/بوكس، لا تابلت
            (/android/i.test(ua) && !/mobile/i.test(ua) && maxTouch === 0) ||
            !!(window.AlMeZ0Screen && window.AlMeZ0Screen.mode === 'tv') ||
            (document.body && document.body.classList.contains('tv-device-mode'));
        let deviceType;
        if (isTv) {
            deviceType = isAndroidApp ? 'شاشة / TV Box (تطبيق أندرويد)' : 'شاشة / TV Box';
        } else if (/iphone/i.test(ua)) {
            deviceType = 'آيفون (iPhone)';
        } else if (/ipad/i.test(ua) || (/macintosh/i.test(ua) && maxTouch > 1)) {
            deviceType = 'آيباد (iPad)';
        } else if (/android/i.test(ua)) {
            // بعض التابلتات (وتطبيقات WebView عليها) تكتب "Mobile" في البصمة: الشاشة هي الحكم.
            // أقصر ضلع 600 فأكثر (بوحدات CSS) = تابلت، مثل قاعدة أندرويد نفسها
            let shortSide = 0;
            try { shortSide = Math.min(window.screen.width || 0, window.screen.height || 0); } catch (e) { }
            const looksTablet = shortSide >= 600 || !/mobile/i.test(ua);
            deviceType = !looksTablet
                ? (isAndroidApp ? 'هاتف أندرويد (تطبيق ALmEz0)' : 'هاتف أندرويد (متصفح)')
                : (isAndroidApp ? 'تابلت أندرويد (تطبيق ALmEz0)' : 'جهاز أندرويد لوحي');
        } else if (isWindowsApp) {
            deviceType = 'كمبيوتر (برنامج ALmEz0)';
        } else if (/tablet/i.test(ua)) {
            deviceType = 'جهاز لوحي (Tablet)';
        } else if (/mobile/i.test(ua)) {
            deviceType = 'هاتف (Mobile)';
        } else {
            deviceType = 'كمبيوتر (Desktop)';
        }

        const ipData = cachedClientIpData || {};

        return {
            os: os,
            browser: browser,
            type: deviceType,
            appPlatform: appPlatform,
            screen: (window.screen ? `${window.screen.width}x${window.screen.height}` : 'unknown'),
            visitorId: getVisitorId(),
            hardwareFingerprint: getHardwareFingerprint(),
            legacyFingerprint: getLegacyFingerprint(),
            publicIp: ipData.ip || 'غير معروف',
            country: ipData.country || '',
            city: ipData.city || '',
            isp: ipData.org || '',
            userAgent: ua
        };
    } catch (e) {
        return {
            os: 'غير معروف',
            browser: 'غير معروف',
            type: 'غير معروف',
            appPlatform: 'web',
            visitorId: getVisitorId(),
            hardwareFingerprint: getHardwareFingerprint(),
            legacyFingerprint: getLegacyFingerprint(),
            publicIp: 'غير معروف'
        };
    }
}

/**
 * تسجيل حركة / نشاط في Firestore لحمايته في غرفة المراقبة
 *
 * @param {Object} logData
 * @param {string} logData.action - نوع الحركة البرمجي (login_success, login_failed, password_change, etc.)
 * @param {'auth'|'security'|'sales'|'admin'|'visitor'|'order'} logData.category - التصنيف
 * @param {'info'|'warning'|'danger'|'success'} [logData.severity='info'] - مستوى الخطورة
 * @param {string} logData.title - عنوان الحركة بالعربية
 * @param {string|Object} [logData.details=''] - تفاصيل إضافية عن الحركة
 * @param {Object} [logData.userOverride] - بيانات مستخدم مخصصة
 * @returns {Promise<void>}
 */
async function logActivity(logData) {
    try {
        if (typeof db === 'undefined') return;

        // التأكد من جلب الـ IP العام دون حجب الإرسال طويلاً (السيرفر يلتقط الـ IP من الاتصال أصلاً)
        if (!cachedClientIpData) {
            try {
                await Promise.race([
                    fetchClientPublicIp(),
                    new Promise((resolve) => setTimeout(resolve, 600))
                ]);
            } catch (e) { }
        }

        const user = logData.userOverride || getCurrentUser();
        let userRole = 'visitor';
        let userName = 'زائر غير مسجل';
        let userPhone = '';
        let userUid = '';

        if (user) {
            userUid = user.uid || '';
            if (userUid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1' || user.role === 'admin') {
                userRole = 'admin';
            } else if (user.role === 'staff') {
                userRole = 'staff';
            } else {
                userRole = 'customer';
            }
            userName = user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : (user.name || (user.phone ? `عميل (${user.phone})` : 'مستخدم'));
            userPhone = user.phone || '';
        }

        const deviceInfo = getClientDeviceInfo();
        const pagePath = window.location.pathname.split('/').pop() || 'index.html';

        const payload = {
            action: logData.action || 'unknown_action',
            category: logData.category || 'visitor',
            severity: logData.severity || 'info',
            title: logData.title || 'حركة غير معروفة',
            details: logData.details || {},
            user: {
                uid: userUid,
                name: userName,
                phone: userPhone,
                role: userRole
            },
            device: deviceInfo,
            publicIp: deviceInfo.publicIp,
            hardwareFingerprint: deviceInfo.hardwareFingerprint,
            page: pagePath,
            url: window.location.href,
            createdAt: Date.now(),
            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
            clientTime: new Date().toISOString()
        };

        // الكتابة من السيرفر وحده (دالة logEvent): الاسم والدور يُقرآن من قاعدة البيانات، وعنوان
        // IP يُؤخذ من الاتصال نفسه. الكتابة المباشرة من الأجهزة ممنوعة في القواعد، فلا يمكن
        // تزوير سجل باسم شخص آخر ولا إغراق غرفة المراقبة.
        try {
            var callable = (typeof functions !== 'undefined' && functions)
                ? functions.httpsCallable('logEvent') : null;
            if (!callable) return;
            return callable({
                action: payload.action,
                category: payload.category,
                severity: payload.severity,
                title: payload.title,
                details: payload.details,
                device: payload.device,
                page: payload.page,
                url: payload.url,
                clientTime: payload.clientTime
            }).then(function (res) {
                var data = (res && res.data) || {};
                if (data.ok) console.log('📡 [Security Tracker] Logged:', payload.action, 'ID:', data.id);
                else console.warn('⚠️ [Security Tracker] Log rejected:', data.reason || 'unknown');
                return data;
            }).catch(function (err) {
                console.warn('⚠️ [Security Tracker] Server log error:', err && err.message);
            });
        } catch (err) {
            console.warn('⚠️ [Security Tracker] Log call failed:', err && err.message);
        }
    } catch (err) {
        console.warn('logActivity exception:', err);
    }
}

// تسجيل زيارة الصفحة تلقائياً مع تحديد عنوان وتفاصيل النشاط بدقة بالغة
(function trackPageView() {
    try {
        function getPageFriendlyInfo(pageName) {
            const p = (pageName || '').toLowerCase();
            if (p.includes('player.html')) {
                return {
                    title: 'فتح مشغل الميزو للبث التلفزيوني (ALmEz0 Player)',
                    action: 'player_open',
                    category: 'iptv',
                    details: { page: 'مشغل IPTV', mode: 'مشغل الويب المباشر' }
                };
            }
            if (p.includes('index.html') || p === '' || p === '/') {
                return {
                    title: 'تصفح الواجهة الرئيسية وسيرفرات العرض',
                    action: 'home_view',
                    category: 'visitor',
                    details: { page: 'الرئيسية', section: 'واجهة العرض' }
                };
            }
            if (p.includes('iptv.html')) {
                return {
                    title: 'تصفح قسم باقات واشتراكات سيرفرات IPTV',
                    action: 'iptv_browse',
                    category: 'visitor',
                    details: { page: 'سيرفرات IPTV', section: 'قائمة الاشتراكات' }
                };
            }
            if (p.includes('smart.html')) {
                return {
                    title: 'تصفح قسم شاشات وتطبيقات SMART TV',
                    action: 'smart_browse',
                    category: 'visitor',
                    details: { page: 'شاشات SMART', section: 'تطبيقات الشاشات' }
                };
            }
            if (p.includes('vip.html')) {
                return {
                    title: 'تصفح باقات واشتراكات VIP المميزة',
                    action: 'vip_browse',
                    category: 'visitor',
                    details: { page: 'باقات VIP', section: 'الاشتراكات الخاصة' }
                };
            }
            if (p.includes('app-details.html')) {
                return {
                    title: 'عرض صفحة تفاصيل وتحميل تطبيق المشغل',
                    action: 'app_details_view',
                    category: 'visitor',
                    details: { page: 'تفاصيل التطبيق' }
                };
            }
            if (p.includes('server-details.html')) {
                return {
                    title: 'عرض تفاصيل ومواصفات سيرفر IPTV',
                    action: 'server_details_view',
                    category: 'visitor',
                    details: { page: 'مواصفات السيرفر' }
                };
            }
            if (p.includes('vip-details.html')) {
                return {
                    title: 'عرض تفاصيل ومزايا باقة VIP',
                    action: 'vip_details_view',
                    category: 'visitor',
                    details: { page: 'مواصفات باقة VIP' }
                };
            }
            if (p.includes('devices.html')) {
                return {
                    title: 'تصفح قسم الأجهزة وتطبيقات TV',
                    action: 'devices_browse',
                    category: 'visitor',
                    details: { page: 'قسم الأجهزة' }
                };
            }
            if (p.includes('staff.html')) {
                return {
                    title: 'فتح لوحة المندوبين وإدارة المبيعات',
                    action: 'staff_portal_open',
                    category: 'staff',
                    details: { page: 'لوحة المناديب', portal: 'المبيعات' }
                };
            }
            if (p.includes('admin-dashboard.html')) {
                return {
                    title: 'فتح لوحة التحكم والإدارة العامة',
                    action: 'admin_dashboard_open',
                    category: 'admin',
                    details: { page: 'لوحة الإدارة', portal: 'المدير العام' }
                };
            }
            if (p.includes('purchases.html')) {
                return {
                    title: 'فتح سجل فواتير المشتريات والمخزن',
                    action: 'purchases_view',
                    category: 'admin',
                    details: { page: 'فواتير المشتريات' }
                };
            }
            const cleanTitle = document.title
                .replace(/ALmEz0|سيرفرات الميزو|AlMeZ0 Servers/gi, '')
                .replace(/[|\-–]/g, '')
                .trim();
            return {
                title: 'تصفح: ' + (cleanTitle || pageName),
                action: 'page_view',
                category: 'visitor',
                details: { page: pageName }
            };
        }

        async function executePageLog() {
            const pageName = window.location.pathname.split('/').pop() || 'index.html';
            // تجنب تسجيل صفحات المراقبة التلقائية لتفادي تكرار حركة المدير عند مراقبة السجلات
            if (pageName === 'security-monitor.html') return;

            // منع التكرار المزعج: إذا زار نفس الصفحة في نفس الجلسة خلال آخر 3 دقائق لا نكرر السجل
            const sessionKey = 'almezo_pv_' + pageName;
            const lastLog = sessionStorage.getItem(sessionKey);
            const now = Date.now();
            if (lastLog && (now - parseInt(lastLog, 10)) < 180000) {
                return;
            }
            try { sessionStorage.setItem(sessionKey, now.toString()); } catch (e) { }

            // ضمان اكتمال جلب الـ IP قبل إرسال حركة تصفح الصفحة
            try {
                if (!cachedClientIpData) {
                    await fetchClientPublicIp();
                }
            } catch (e) { }

            const pageInfo = getPageFriendlyInfo(pageName);
            logActivity({
                action: pageInfo.action,
                category: pageInfo.category,
                severity: 'info',
                title: pageInfo.title,
                details: pageInfo.details
            });
        }

        if (document.readyState === 'complete' || document.readyState === 'interactive') {
            setTimeout(executePageLog, 600);
        } else {
            window.addEventListener('DOMContentLoaded', function () {
                setTimeout(executePageLog, 600);
            });
        }
    } catch (e) { }
})();


// =============================================
// إطار التركيز: للريموت والكيبورد فقط (كل الصفحات)
// =============================================
(function () {
    // إطار التركيز الأبيض للريموت والكيبورد فقط. كان يظهر لمستخدم اللمس والماوس أيضاً لأن
    // فتح أي نافذة أو إغلاقها يضع .tv-focused تلقائياً، ووضع الريموت (tv-nav-active) لا يُلغى
    // أبداً بعد تفعيله. الآن: أي زر تنقل يُظهر الإطار (html.mz-kbd)، وأول لمسة أو نقرة تُخفيه.
    // أجهزة التلفاز تبقى على الإطار دائماً (CSS يستثني data-is-tv)، فزر OK في الريموت
    // الذي قد يولّد mousedown لا يُخفيه هناك.
    var KBD_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'Escape'];
    var KBD_CODES = [37, 38, 39, 40, 9, 13, 27, 23, 4];
    window.addEventListener('keydown', function (e) {
        if (KBD_KEYS.indexOf(e.key) !== -1 || KBD_CODES.indexOf(e.keyCode) !== -1) {
            // Enter أثناء الكتابة في خانة لا يعني تنقلاً بالكيبورد
            var t = e.target, tag = t && t.tagName;
            if ((e.key === 'Enter' || e.keyCode === 13) && (tag === 'INPUT' || tag === 'TEXTAREA')) return;
            document.documentElement.classList.add('mz-kbd');
        }
    }, true);
    function markPointerInput(e) {
        var root = document.documentElement;
        if (root.getAttribute('data-is-tv') === 'true' || root.classList.contains('tv-device-mode')) return;
        if (e && e.isTrusted === false) return;
        root.classList.remove('mz-kbd');
        if (document.body) document.body.classList.remove('tv-nav-active');
        if (root.getAttribute('data-input-mode') === 'remote') {
            root.setAttribute('data-input-mode', e && e.type === 'touchstart' ? 'touch' : 'mouse');
        }
        var marked = document.querySelectorAll('.tv-focused');
        for (var i = 0; i < marked.length; i++) marked[i].classList.remove('tv-focused');
    }
    window.addEventListener('mousedown', markPointerInput, { capture: true, passive: true });
    window.addEventListener('touchstart', markPointerInput, { capture: true, passive: true });
})();

// =============================================
// إشعار داخل الموقع والبرنامج: 30 ثانية، إغلاق بالزر أو بالسحب، ومرة واحدة فقط
// =============================================
(function () {
    var SEEN_KEY = 'almezo_seen_broadcasts';

    /**
     * يعيد true إن كان الإشعار ظهر لهذا الجهاز من قبل، وإلا يسجّله ظاهراً ويعيد false.
     * كان يُحفظ آخر إشعار فقط، فحذف أحدث إشعار من لوحة المدير يُعيد إظهار الذي قبله.
     * الآن قائمة بآخر 50 معرّفاً، ويُسجَّل الإشعار لحظة ظهوره سواء أُغلق أم لا.
     */
    window.mzBroadcastAlreadySeen = function (id, ts, peekOnly) {
        if (!id) return true;
        var seen = [];
        try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') || []; } catch (e) { seen = []; }
        var lastId = null, lastTs = 0;
        try {
            lastId = localStorage.getItem('almezo_last_broadcast_id');
            lastTs = parseInt(localStorage.getItem('almezo_last_broadcast_ts') || '0', 10) || 0;
        } catch (e) { }

        // إذا كان المعرّف موجوداً في القائمة أو هو آخر إشعار ظهر
        if (seen.indexOf(id) !== -1 || id === lastId) return true;
        // إذا كان وقت الإشعار أقدم من آخر إشعار تمت مشاهدته
        if (lastTs && ts && ts <= lastTs) return true;

        if (peekOnly) return false;

        // تسجيل الإشعار كمرئي في الذاكرة المحلية
        seen.push(id);
        if (seen.length > 80) seen = seen.slice(-80);
        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
            localStorage.setItem('almezo_last_broadcast_id', id);
            var safeTs = parseInt(ts || '0', 10) || Date.now();
            localStorage.setItem('almezo_last_broadcast_ts', String(Math.max(safeTs, lastTs)));
        } catch (e) { }
        return false;
    };

    /** إغلاق تلقائي بعد 30 ثانية، وزر الإغلاق، والسحب يميناً أو يساراً مثل إشعارات الهاتف. */
    window.mzBannerLifecycle = function (banner, ms) {
        var timer = null, gone = false;
        function remove() { if (banner.parentElement) banner.remove(); }
        function hide() {
            if (gone) return;
            gone = true;
            clearTimeout(timer);
            banner.classList.remove('visible');
            setTimeout(remove, 450);
        }
        function startTimer() { clearTimeout(timer); timer = setTimeout(hide, ms || 5000); }

        var btn = banner.querySelector('.push-close-btn');
        if (btn) btn.onclick = function (e) { if (e) e.stopPropagation(); hide(); };

        // السحب
        var startX = 0, startY = 0, dx = 0, dragging = false, decided = false, startT = 0;
        function setX(x, withTransition) {
            banner.style.transition = withTransition ? 'transform 0.3s ease, opacity 0.3s ease' : 'none';
            banner.style.transform = 'translateX(calc(-50% + ' + x + 'px)) translateY(0)';
            banner.style.opacity = String(Math.max(0, 1 - Math.abs(x) / 320));
        }
        function down(x, y, target) {
            if (gone || (target && target.closest && target.closest('.push-close-btn, .push-action-btn'))) return;
            startX = x; startY = y; dx = 0; dragging = true; decided = false; startT = Date.now();
            clearTimeout(timer);
        }
        function move(x, y, ev) {
            if (!dragging) return;
            var mx = x - startX, my = y - startY;
            if (!decided) {
                if (Math.abs(mx) < 6 && Math.abs(my) < 6) return;
                decided = true;
                if (Math.abs(my) > Math.abs(mx)) { dragging = false; startTimer(); return; }
            }
            dx = mx;
            if (ev && ev.cancelable) ev.preventDefault();
            setX(dx, false);
        }
        function up() {
            if (!dragging) return;
            dragging = false;
            var fast = Math.abs(dx) / Math.max(1, Date.now() - startT) > 0.5;
            if (decided && (Math.abs(dx) > 90 || (fast && Math.abs(dx) > 30))) {
                gone = true;
                setX(dx > 0 ? window.innerWidth : -window.innerWidth, true);
                setTimeout(remove, 320);
                return;
            }
            if (decided) {
                setX(0, true);
                setTimeout(function () { if (!gone) { banner.style.transition = ''; banner.style.transform = ''; banner.style.opacity = ''; } }, 320);
            }
            startTimer();
        }
        banner.addEventListener('touchstart', function (e) { var t = e.touches[0]; down(t.clientX, t.clientY, e.target); }, { passive: true });
        banner.addEventListener('touchmove', function (e) { var t = e.touches[0]; move(t.clientX, t.clientY, e); }, { passive: false });
        banner.addEventListener('touchend', up);
        banner.addEventListener('touchcancel', up);
        banner.addEventListener('mousedown', function (e) { if (e.button === 0) down(e.clientX, e.clientY, e.target); });
        window.addEventListener('mousemove', function (e) { if (dragging) move(e.clientX, e.clientY, e); });
        window.addEventListener('mouseup', function () { if (dragging) up(); });

        banner.style.touchAction = 'pan-y';
        banner.style.cursor = 'grab';
        startTimer();
        return hide;
    };
})();

// =============================================
// إقفال الحساب مع المناديب (MizoLedger)
// =============================================
// أرصدة المناديب والشركات = الرصيد الأساسي المحفوظ + مجموع العمليات. بعد "إقفال الحساب" تُضاف
// مجاميع ما قبل الإقفال إلى الأرصدة الأساسية، فلا يعود لازماً تنزيل العمليات القديمة: الصفحات
// تنزّل ما بعد الإقفال فقط (وما يلزم لربح الأسبوع وفاتورة الشهر). الرصيد نفسه لا يتغير.
window.MizoLedger = (function () {
    let cutoffMs = null;
    let loaded = false;
    const subs = [];

    function tsMs(t) {
        if (!t || !t.timestamp) return Date.now(); // عملية تُكتب الآن (وقت الخادم لم يصل بعد)
        const v = t.timestamp;
        if (typeof v.toMillis === 'function') return v.toMillis();
        if (typeof v.toDate === 'function') return v.toDate().getTime();
        const n = new Date(v).getTime();
        return isNaN(n) ? Date.now() : n;
    }

    return {
        /** يستمع لتاريخ آخر إقفال ويستدعي cb عند أول قراءة وعند كل تغيير. */
        subscribe: function (cb) {
            subs.push(cb);
            if (loaded) { cb(cutoffMs); return; }
            if (subs.length > 1) return;
            try {
                db.collection('systemSettings').doc('ledger').onSnapshot(function (snap) {
                    const d = snap.exists ? snap.data() : null;
                    const c = d && d.cutoff && typeof d.cutoff.toMillis === 'function' ? d.cutoff.toMillis() : null;
                    const changed = !loaded || c !== cutoffMs;
                    cutoffMs = c;
                    loaded = true;
                    if (changed) subs.forEach(function (fn) { try { fn(cutoffMs); } catch (e) { console.error(e); } });
                }, function (err) {
                    console.warn('ledger listener:', err);
                    loaded = true;
                    subs.forEach(function (fn) { try { fn(null); } catch (e) { } });
                });
            } catch (e) {
                loaded = true;
                cb(null);
            }
        },
        cutoffMs: function () { return cutoffMs; },
        timeOf: tsMs,
        /** هل تدخل العملية في الأرصدة الحية؟ (بعد آخر إقفال، أو كلها إن لم يتم إقفال) */
        counts: function (t) { return cutoffMs === null || tsMs(t) > cutoffMs; },
        /** بداية ما يجب تنزيله: الأقدم بين تاريخ الإقفال والتواريخ الإضافية (أسبوع، شهر). null = الكل. */
        windowStart: function (extraDates) {
            if (cutoffMs === null) return null;
            let m = cutoffMs;
            (extraDates || []).forEach(function (d) { if (d && d.getTime() < m) m = d.getTime(); });
            return new Date(m);
        }
    };
})();

// =============================================
// الكيبورد لا يظهر إلا بضغطة المستخدم على صندوق النص (أندرويد)
// =============================================
// التنقل بالريموت يضع التركيز على صناديق النص فيفتح أندرويد الكيبورد تلقائياً ويغطي الشاشة، حتى لو
// كان المستخدم يمرّ على الخانة فقط. وكذلك نوافذ تضع التركيز تلقائياً على أول خانة. هنا: أي تركيز لم
// يأتِ من لمسة على الخانة نفسها يُقفل الخانة مؤقتاً (قراءة فقط + inputmode=none) فلا يُفتح الكيبورد،
// ويبقى الإطار ظاهراً. الضغط على OK أو لمس الخانة يفتحها ويُظهر الكيبورد. مثل مشغل الميزو الأصلي.
(function () {
    var ua = navigator.userAgent || '';
    var isAndroid = /android/i.test(ua) || !!window.AndroidNativeBridge;
    if (!isAndroid) return; // الكمبيوتر والمتصفحات بلوحة مفاتيح حقيقية: لا تغيير

    var TEXT_TYPES = ['', 'text', 'search', 'email', 'tel', 'password', 'number', 'url'];
    var lastPointer = { target: null, time: 0 };
    var reopening = null;

    function isEditable(el) {
        if (!el || !el.tagName) return false;
        if (el.tagName === 'TEXTAREA') return !el.disabled;
        if (el.tagName === 'INPUT') return TEXT_TYPES.indexOf((el.getAttribute('type') || '').toLowerCase()) !== -1 && !el.disabled;
        return el.isContentEditable === true;
    }

    function lock(el) {
        if (el.hasAttribute('data-kbd-locked')) return;
        el.setAttribute('data-kbd-locked', '1');
        el.setAttribute('data-kbd-prev-ro', el.readOnly ? '1' : '0');
        el.setAttribute('data-kbd-prev-im', el.getAttribute('inputmode') || '');
        el.setAttribute('inputmode', 'none');
        if ('readOnly' in el) el.readOnly = true;
    }

    function unlock(el) {
        if (!el || !el.hasAttribute('data-kbd-locked')) return;
        if ('readOnly' in el) el.readOnly = el.getAttribute('data-kbd-prev-ro') === '1';
        var im = el.getAttribute('data-kbd-prev-im');
        if (im) el.setAttribute('inputmode', im); else el.removeAttribute('inputmode');
        el.removeAttribute('data-kbd-locked');
        el.removeAttribute('data-kbd-prev-ro');
        el.removeAttribute('data-kbd-prev-im');
    }

    /** يفتح الخانة ويُظهر الكيبورد (بعد OK بالريموت). */
    function openForTyping(el) {
        unlock(el);
        reopening = el;
        try { el.blur(); } catch (e) { }
        setTimeout(function () {
            try {
                el.focus();
                if (typeof el.setSelectionRange === 'function' && el.value) {
                    try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { }
                }
                el.click();
            } catch (e) { }
            setTimeout(function () { reopening = null; }, 300);
        }, 30);
    }

    function onPointer(e) {
        lastPointer = { target: e.target, time: Date.now() };
        var el = e.target && e.target.closest ? e.target.closest('input, textarea, [contenteditable="true"]') : null;
        if (el && el.hasAttribute('data-kbd-locked')) unlock(el); // لمسة على الخانة: الكيبورد يظهر كالعادة
    }
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('touchstart', onPointer, { capture: true, passive: true });
    document.addEventListener('mousedown', onPointer, true);

    document.addEventListener('focusin', function (e) {
        var el = e.target;
        if (!isEditable(el) || el === reopening) return;
        // تركيز من لمسة على الخانة نفسها (أو داخلها) قبل لحظات: مسموح
        var t = lastPointer.target;
        if (t && (t === el || (el.contains && el.contains(t))) && Date.now() - lastPointer.time < 800) return;
        lock(el);
    }, true);

    document.addEventListener('focusout', function (e) {
        if (e.target !== reopening) unlock(e.target);
    }, true);

    // أزرار الأرقام وزر المسح في الريموت تكتب مباشرة في الخانة المقفلة بلا كيبورد (مثل شاشة رقم
    // السيرفر في المشغل). القفل (للقراءة فقط) كان يمنعها، فيضطر المستخدم لفتح الكيبورد.
    function typeIntoLocked(el, digit) {
        if (!('value' in el)) return false;
        var v = String(el.value || '');
        if (digit === null) {
            if (!v) return true;
            v = v.slice(0, -1);
        } else {
            var max = parseInt(el.getAttribute('maxlength'), 10);
            if (max > 0 && v.length >= max) return true;
            v += digit;
        }
        el.value = v;
        try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { }
        return true;
    }

    window.addEventListener('keydown', function (e) {
        var el = document.activeElement;
        if (!el || !el.hasAttribute || !el.hasAttribute('data-kbd-locked')) return;
        var k = e.keyCode;
        var digit = (k >= 48 && k <= 57 && !e.shiftKey) ? String(k - 48) : (k >= 96 && k <= 105) ? String(k - 96)
            : (/^[0-9]$/.test(e.key || '') ? e.key : '');
        if (digit || k === 8 || e.key === 'Backspace') {
            e.preventDefault();
            e.stopImmediatePropagation();
            typeIntoLocked(el, digit || null);
        }
    }, true);

    // OK / Enter على خانة مقفلة: تُفتح للكتابة بدل إرسال النموذج
    window.addEventListener('keydown', function (e) {
        var el = document.activeElement;
        if (!el || !el.hasAttribute || !el.hasAttribute('data-kbd-locked')) return;
        if (e.key === 'Enter' || e.keyCode === 13 || e.keyCode === 23 || e.keyCode === 66) {
            e.preventDefault();
            e.stopImmediatePropagation();
            openForTyping(el);
        }
    }, true);
})();

// =============================================
// خانة الكتابة تبقى ظاهرة فوق الكيبورد الذي يظهر على الشاشة
// =============================================
// أندرويد: الصفحة تصغر عند فتح الكيبورد، لكن نوافذ الموقع (تسجيل الدخول، إنشاء الحساب...) ثابتة
// ولها تمرير داخلي، والمتصفح يحرّك الصفحة لا محتوى النافذة، فتبقى الخانات السفلية تحت الكيبورد.
// كمبيوتر اللمس: كيبورد ويندوز يظهر فوق البرنامج دون أن تصغر الشاشة، فنعرف مكانه من
// VirtualKeyboard API إن توفرت، وإلا نرفع الخانة للثلث العلوي عند الضغط عليها باللمس.
// هنا ننقل الخانة للمساحة الظاهرة عبر كل حاويات التمرير، مثل شاشة رقم السيرفر في المشغل.
(function () {
    if (window.MizoKeyboardFit && window.MizoKeyboardFit.managesSite) return;
    var TEXT_TYPES = ['', 'text', 'search', 'email', 'tel', 'password', 'number', 'url'];
    var padded = null, padOld = '';
    var shifted = null, shiftOld = '', shiftTransition = '';
    var maxViewport = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    var vkHeight = 0;
    var lastPointerType = '';

    function isEditable(el) {
        if (!el || !el.tagName) return false;
        if (el.tagName === 'TEXTAREA') return true;
        if (el.tagName === 'INPUT') return TEXT_TYPES.indexOf((el.getAttribute('type') || '').toLowerCase()) !== -1;
        return el.isContentEditable === true;
    }

    function scrollers(el) {
        var out = [];
        for (var p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
            var oy = getComputedStyle(p).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) out.push(p);
        }
        return out;
    }

    function unpad() {
        if (padded) { padded.style.paddingBottom = padOld; padded = null; }
        if (shifted) {
            shifted.style.transform = shiftOld;
            shifted.style.transition = shiftTransition;
            shifted = null;
        }
    }

    /** ترفع النافذة الثابتة (position:fixed) التي تحوي الخانة، حين لا يوجد ما يُمرَّر. */
    function shiftFixedHost(el, delta) {
        var host = null;
        for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            if (getComputedStyle(p).position === 'fixed') { host = p; break; }
        }
        if (!host || shifted) return;
        shifted = host;
        shiftOld = host.style.transform || '';
        shiftTransition = host.style.transition || '';
        host.style.transition = 'transform 0.18s ease';
        host.style.transform = (shiftOld ? shiftOld + ' ' : '') + 'translateY(' + (-Math.round(delta)) + 'px)';
    }

    /** ينقل الخانة لتكون فوق visibleBottom (حوالي ثلث المساحة الظاهرة). */
    function reveal(el, visibleBottom) {
        if (!el || !el.getBoundingClientRect) return;
        var r = el.getBoundingClientRect();
        if (r.top >= 8 && r.bottom <= visibleBottom - 16) return;
        var delta = r.top - Math.max(12, visibleBottom * 0.3);
        var list = scrollers(el);
        // الحاوية لا تكفي للتمرير (نافذة قصيرة): مساحة مؤقتة بأسفلها بقدر الكيبورد
        if (delta > 0 && !padded) {
            var host = list[0] || (el.closest && el.closest('.modal-content, .modal, form'));
            var gap = window.innerHeight - visibleBottom;
            if (host && gap > 0) {
                padded = host;
                padOld = host.style.paddingBottom;
                host.style.paddingBottom = (parseFloat(getComputedStyle(host).paddingBottom) + gap) + 'px';
                list = scrollers(el);
            }
        }
        for (var i = 0; i < list.length && Math.abs(delta) > 1; i++) {
            var before = list[i].scrollTop;
            list[i].scrollTop = before + delta;
            delta -= (list[i].scrollTop - before);
        }
        if (Math.abs(delta) > 1) {
            var beforeWin = window.scrollY || document.documentElement.scrollTop || 0;
            window.scrollBy(0, delta);
            var afterWin = window.scrollY || document.documentElement.scrollTop || 0;
            delta -= (afterWin - beforeWin);
        }
        // لا شيء قابل للتمرير (نافذة ثابتة على شاشة التلفاز مثلاً): نرفع النافذة نفسها مؤقتاً
        if (delta > 2) shiftFixedHost(el, delta);
    }

    function visibleBottom() {
        var vv = window.visualViewport;
        var bottom = vv ? vv.height + vv.offsetTop : window.innerHeight;
        if (vkHeight > 0) bottom = Math.min(bottom, window.innerHeight - vkHeight);
        return bottom;
    }

    function keyboardOpen() {
        var vv = window.visualViewport;
        var h = vv ? vv.height : window.innerHeight;
        return vkHeight > 0 || h < maxViewport * 0.85;
    }

    function revealActive(delay) {
        setTimeout(function () {
            var el = document.activeElement;
            if (isEditable(el) && keyboardOpen()) reveal(el, visibleBottom());
        }, delay);
    }

    function onViewportChange() {
        var vv = window.visualViewport;
        var h = vv ? vv.height : window.innerHeight;
        if (!keyboardOpen()) {
            // إغلاق الكيبورد أو تكبير النافذة: يتجدد المرجع وتُزال المساحة المؤقتة
            maxViewport = Math.max(maxViewport, h);
            unpad();
            return;
        }
        revealActive(60);
    }

    if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportChange);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', function () {
        setTimeout(function () {
            maxViewport = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        }, 700);
    });

    // كيبورد ويندوز على أجهزة اللمس (برنامج الكمبيوتر): يخبرنا المتصفح بمكانه وحجمه
    var isElectron = !!(window.electronAPI) || /Electron/i.test(navigator.userAgent || '');
    if (isElectron && navigator.virtualKeyboard) {
        try {
            navigator.virtualKeyboard.overlaysContent = true;
            navigator.virtualKeyboard.addEventListener('geometrychange', function (e) {
                vkHeight = (e.target && e.target.boundingRect) ? e.target.boundingRect.height : 0;
                if (vkHeight > 0) revealActive(30); else unpad();
            });
        } catch (e) { }
    }

    document.addEventListener('pointerdown', function (e) { lastPointerType = e.pointerType || ''; }, true);

    document.addEventListener('focusin', function (e) {
        if (!isEditable(e.target)) return;
        // الكيبورد مفتوح أصلاً (انتقال بين الخانات أو فتحه بـ OK): انقل الخانة
        revealActive(350);
        // احتياط لكمبيوتر اللمس بلا VirtualKeyboard API: الخانة للثلث العلوي عند اللمس
        if (isElectron && lastPointerType === 'touch' && !navigator.virtualKeyboard) {
            var el = e.target;
            setTimeout(function () {
                if (document.activeElement === el) reveal(el, window.innerHeight * 0.55);
            }, 350);
        }
    }, true);

    document.addEventListener('focusout', function () {
        setTimeout(function () {
            if (!isEditable(document.activeElement)) unpad();
        }, 200);
    }, true);
})();

// =============================================
// إشعارات الموقع والبرنامج: طابور العرض، التأجيل أثناء المشاهدة، وتسجيل من رآها
// =============================================
// - كل إشعارات آخر 48 ساعة التي لم يرها العميل تُعرض واحداً بعد الآخر (كان آخر إشعار فقط).
// - أثناء مشاهدة فيلم أو قناة يُؤجَّل الإشعار حتى يغلق المشغل، مثل صندوق التحديث.
// - "رآه" تُحفظ في حساب العميل أيضاً، فلا يتكرر على أجهزته ولا يعود لو مسح بيانات البرنامج.
// - كل ظهور وكل ضغطة تُسجَّل لتظهر للمدير في مركز ذكاء العملاء.
(function () {
    var SEEN_KEY = 'almezo_seen_broadcasts';
    var DEVICE_KEY = 'almezo_device_id';
    var WINDOW_MS = 48 * 60 * 60 * 1000;
    var accountSeen = [];
    var queue = [];
    var showing = false;
    var deferTimer = null;

    function store() {
        try { return window.db || (window.firebase && firebase.firestore ? firebase.firestore() : null); } catch (e) { return null; }
    }

    function deviceId() {
        var id = '';
        try {
            id = localStorage.getItem(DEVICE_KEY) || '';
            if (!id) {
                id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
                localStorage.setItem(DEVICE_KEY, id);
            }
        } catch (e) { id = 'd0'; }
        return id;
    }

    function deviceLabel() {
        var ua = navigator.userAgent || '';
        if (/Electron/i.test(ua)) return 'برنامج الكمبيوتر';
        if (window.AndroidNativeBridge || /Android/i.test(ua)) return /TV|BRAVIA|AFT|MiBOX|TX9/i.test(ua) ? 'تلفاز أندرويد' : 'هاتف أندرويد';
        if (/iPhone|iPad/i.test(ua)) return 'آيفون / آيباد';
        if (/Windows/i.test(ua)) return 'متصفح ويندوز';
        return 'متصفح';
    }

    function currentUser() {
        try {
            var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
            if (!u) return null;
            // currentAuthUser معرّف بـ let في أعلى الملف فلا يظهر على window؛ قراءته من window كانت
            // ترجع فارغاً دائماً، فيُحفظ من رأى الإشعار بلا اسم
            var p = (typeof currentAuthUser !== 'undefined' && currentAuthUser) ? currentAuthUser : (window.currentAuthUser || {});
            return {
                uid: u.uid,
                name: [p.firstName, p.lastName].filter(Boolean).join(' ') || '',
                phone: p.phone || (u.email || '').split('@')[0] || ''
            };
        } catch (e) { return null; }
    }

    /** قائمة ما رآه هذا الجهاز. */
    function deviceSeen() {
        try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') || []; } catch (e) { return []; }
    }

    /** ما رآه العميل على أي جهاز (يُقرأ من حسابه مرة واحدة). */
    window.mzSetAccountSeenBroadcasts = function (list) {
        accountSeen = Array.isArray(list) ? list : [];
    };

    // أندرويد: اشتراك الجهاز في موضوع العميل ليستقبل إشعاراته الشخصية والتطبيق مغلق
    function syncUserTopic(uid, on) {
        try {
            if (window.AndroidNativeBridge && window.AndroidNativeBridge.setUserTopic) {
                window.AndroidNativeBridge.setUserTopic(uid, !!on);
            }
        } catch (e) { }
    }
    try {
        if (window.firebase && firebase.auth) {
            var lastTopicUid = '';
            firebase.auth().onAuthStateChanged(function (u) {
                if (u && u.uid) {
                    lastTopicUid = u.uid;
                    syncUserTopic(u.uid, true);
                } else if (lastTopicUid) {
                    syncUserTopic(lastTopicUid, false);
                    lastTopicUid = '';
                    accountSeen = [];
                }
            });
        }
    } catch (e) { }

    // ---------------- عدّاد المشاهدات والضغطات (من السيرفر، مرة لكل جهاز/حساب) ----------------
    var TRACK_URL = 'https://us-central1-almez0-servers.cloudfunctions.net/trackNotification';

    function deviceKey() {
        try {
            var k = localStorage.getItem('almezo_notif_device');
            if (!k) {
                k = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
                localStorage.setItem('almezo_notif_device', k);
            }
            return k;
        } catch (e) { return 'w-anon-' + navigator.userAgent.length; }
    }

    function platformName() {
        if (window.electronAPI) return 'windows';
        if (window.AndroidNativeBridge || /Android/i.test(navigator.userAgent)) return 'android-web';
        return 'web';
    }

    /** يُبلغ السيرفر (trackNotification). يعمل بلا مكتبة functions في الصفحة. */
    function trackNotif(id, event) {
        if (!id || !/^[A-Za-z0-9_-]{4,60}$/.test(String(id))) return;
        var key = 'almezo_notif_tr_' + event + '_' + id;
        try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) { }
        var body = JSON.stringify({ data: { id: String(id), event: event, device: deviceKey(), platform: platformName() } });
        function send(token) {
            var headers = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = 'Bearer ' + token;
            try { fetch(TRACK_URL, { method: 'POST', headers: headers, body: body, keepalive: true }).catch(function () { }); } catch (e) { }
        }
        try {
            var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
            if (u && u.getIdToken) u.getIdToken().then(send, function () { send(''); });
            else send('');
        } catch (e) { send(''); }
    }
    window.mzTrackNotification = trackNotif;

    // ---------------- تفضيلات العميل: أي أنواع تظهر له منبثقة ----------------
    var PREFS_KEY = 'almezo_notif_prefs';
    function notifPrefs() {
        try {
            var p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
            return { match: p.match !== false, content: p.content !== false, promo: p.promo !== false, sound: p.sound !== false };
        } catch (e) { return { match: true, content: true, promo: true, sound: true }; }
    }
    window.mzNotifPrefs = notifPrefs;
    window.mzSetNotifPref = function (k, v) {
        var p = notifPrefs();
        p[k] = !!v;
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) { }
    };
    /** هل يريد العميل هذا النوع منبثقاً؟ (التحديثات والتنبيهات المهمة تظهر دائماً) */
    function wantsType(type) {
        var p = notifPrefs();
        if (type === 'match') return p.match;
        if (type === 'content') return p.content;
        if (type === 'promo' || type === 'product') return p.promo;
        return true;
    }
    window.mzWantsNotifType = wantsType;

    function alreadySeen(id, ts) {
        if (!id) return true;
        // 1. فحص ذاكرة الحساب المؤقتة
        if (accountSeen.indexOf(id) !== -1) return true;
        var cur = currentUser();
        if (cur && window.currentAuthUser && Array.isArray(window.currentAuthUser.seenBroadcasts)) {
            if (window.currentAuthUser.seenBroadcasts.indexOf(id) !== -1) return true;
        }

        // 2. فحص localStorage للجهاز فوراً
        try {
            var seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') || [];
            if (seen.indexOf(id) !== -1) return true;
            var lastId = localStorage.getItem('almezo_last_broadcast_id');
            if (lastId && lastId === id) return true;
            var lastTs = parseInt(localStorage.getItem('almezo_last_broadcast_ts') || '0', 10) || 0;
            if (lastTs && ts && ts <= lastTs) return true;
        } catch (e) { }

        // 3. فحص الدالة العامة
        return window.mzBroadcastAlreadySeen ? window.mzBroadcastAlreadySeen(id, ts, true) : false;
    }

    /**
     * يمنع ظهور الإشعار مرة ثانية (على الجهاز وفي حساب العميل/المدير) بلا أي عدّ.
     * للإشعارات الأقدم اللي ما تظهرش، وللأنواع اللي أطفأها العميل من إعداداته.
     */
    function markDismissed(notif) {
        if (!notif || !notif.id) return;

        // 1. تسجيل فوري لا يقبل الشك في localStorage للجهاز
        try {
            var seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') || [];
            if (seen.indexOf(notif.id) === -1) {
                seen.push(notif.id);
                if (seen.length > 80) seen = seen.slice(-80);
                localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
            }
            localStorage.setItem('almezo_last_broadcast_id', notif.id);
            var nTs = parseInt(notif.timestamp || '0', 10) || Date.now();
            var curLastTs = parseInt(localStorage.getItem('almezo_last_broadcast_ts') || '0', 10) || 0;
            localStorage.setItem('almezo_last_broadcast_ts', String(Math.max(nTs, curLastTs)));
        } catch (e) { }

        if (window.mzBroadcastAlreadySeen) window.mzBroadcastAlreadySeen(notif.id, notif.timestamp);
        if (accountSeen.indexOf(notif.id) === -1) accountSeen.push(notif.id);
        if (notif.kind === 'duty_remind') return; // تذكير الخدمة: يظهر في كل أجهزة المندوب، ويُحذف بعد نصف ساعة

        // 2. المزامنة السحابية مع الحساب (حتى ما يظهرش في جهاز ثاني لنفس الحساب)
        var db = store();
        var user = currentUser();
        if (!db || !user || !user.uid) return;
        try {
            var FV = firebase.firestore.FieldValue;
            // حفظ في customers مع merge: true (لا تفشل حتى لو لم تكن الوثيقة موجودة)
            db.collection('customers').doc(user.uid).set({
                seenBroadcasts: FV.arrayUnion(notif.id)
            }, { merge: true }).catch(function () { });

            // وإذا كان حساب مدير نحفظ أيضاً في admins
            db.collection('admins').doc(user.uid).set({
                seenBroadcasts: FV.arrayUnion(notif.id)
            }, { merge: true }).catch(function () { });
        } catch (e) { }
    }

    /**
     * الإشعار ظهر فعلاً قدام العميل: يمنع تكراره، ويُحسب مشاهدة في السيرفر (مرة لكل جهاز)
     * وفي سجل أسماء من ظهر لهم. حالة الضغط السابقة ما تُمسحش (ما نكتبوش clicked هنا).
     */
    function markDisplayed(notif) {
        if (!notif || !notif.id) return;
        markDismissed(notif);
        if (notif.kind === 'duty_remind') return;
        trackNotif(notif.id, 'seen');
        var db = store();
        var user = currentUser();
        if (!db || !user || !user.uid) return;
        try {
            db.collection('notification_views').doc(notif.id + '_' + user.uid).set({
                notificationId: notif.id,
                notificationTitle: String(notif.title || '').slice(0, 120),
                uid: user.uid,
                name: user.name,
                phone: user.phone,
                device: deviceLabel(),
                seenAt: Date.now()
            }, { merge: true }).catch(function () { });
        } catch (e) { }
    }

    /** يسجّل ضغط العميل على الإشعار. */
    window.mzMarkBroadcastClicked = function (id) {
        if (!id) return;
        trackNotif(id, 'click');
        var db = store(), user = currentUser();
        if (!db || !user) return;
        try {
            db.collection('notification_views').doc(id + '_' + user.uid)
                .set({ notificationId: id, uid: user.uid, clicked: true, clickedAt: Date.now() }, { merge: true })
                .catch(function () { });
        } catch (e) { }
    };

    /** مشاهدة جارية: فيديو أو صوت يعمل الآن (الإشعار يُؤجَّل حتى ينتهي). */
    function busyWatching() {
        try {
            var media = document.querySelectorAll('video, audio');
            for (var i = 0; i < media.length; i++) {
                var m = media[i];
                if (!m.paused && !m.ended && m.readyState > 2 && m.currentTime > 0) return true;
            }
            if (window.AlMeZ0App && window.AlMeZ0App.isNativePlayerOpen) return true;
        } catch (e) { }
        return false;
    }

    var visWait = false;
    function pageHidden() {
        try { return document.visibilityState === 'hidden'; } catch (e) { return false; }
    }
    /** إشعار من النظام يظهر حتى والصفحة مخفية: ويندوز (البرنامج) أو إشعارات المتصفح المسموحة. */
    function osNotifyAvailable() {
        try {
            if (window.electronAPI && typeof window.electronAPI.showNotification === 'function') return true;
            return typeof Notification !== 'undefined' && Notification.permission === 'granted';
        } catch (e) { return false; }
    }

    function pump(show) {
        if (showing || !queue.length) return;
        if (busyWatching()) {
            // المشاهدة جارية: نعيد المحاولة كل 20 ثانية حتى يُغلق المشغل
            if (!deferTimer) deferTimer = setInterval(function () { pump(show); }, 20000);
            return;
        }
        if (deferTimer) { clearInterval(deferTimer); deferTimer = null; }
        // الصفحة مخفية (تبويب في الخلفية) وما فيش إشعار نظام (ويندوز/المتصفح) يظهر بداله: المربع
        // ما يشوفه حد، فنستنو لين ترجع الصفحة ظاهرة، وبعدها يظهر ويُحسب
        if (pageHidden() && !osNotifyAvailable()) {
            if (!visWait) {
                visWait = true;
                var onVis = function () {
                    if (pageHidden()) return;
                    document.removeEventListener('visibilitychange', onVis);
                    visWait = false;
                    pump(show);
                };
                try { document.addEventListener('visibilitychange', onVis); } catch (e) { visWait = false; }
            }
            return;
        }
        var notif = queue.shift();
        if (Date.now() - (notif.timestamp || 0) > WINDOW_MS) return pump(show);
        if (!wantsType(notif.type)) {
            // العميل كتم هذا النوع: لا منبثق ولا صوت، ويبقى في قائمة الجرس. ما ظهرش = ما يُحسبش.
            markDismissed(notif);
            return pump(show);
        }
        showing = true;
        // يُحسب مشاهدة فقط لو المربع ظهر فعلاً (show ترجع false لو ما ظهرش)
        var shown = false;
        try { shown = show(notif) !== false; } catch (e) { shown = false; }
        if (!shown) {
            markDismissed(notif);
            showing = false;
            return pump(show);
        }
        markDisplayed(notif);
        // الإشعار يختفي بعد 5 ثوانٍ، وإعادة تهيئة حالة العرض بفاصل قصير (5.5 ثوانٍ)
        setTimeout(function () {
            showing = false;
            pump(show);
        }, 5500);
    }

    /**
     * يشترك في الإشعارات ويستدعي show(notif) لأحدث إشعار لم يره العميل فقط، ولمدة 5 ثوانٍ.
     * الإشعارات محجوبة تماماً عن الزوار غير المسجلين.
     */
    window.mzSubscribeBroadcasts = function (show) {
        var attempts = 0;
        var timer = setInterval(function () {
            attempts++;
            var db = store();
            if (!db) {
                if (attempts >= 40) clearInterval(timer);
                return;
            }
            clearInterval(timer);

            var unsubBroadcasts = null;

            // الإشعارات المنبثقة مخصصة حصرياً للمستخدمين المسجلين دخولهم (الزوار ممنوعون تماماً من رؤية أي إشعارات)
            function setupUserBroadcastListener(u) {
                if (!u || !u.uid) return;
                if (unsubBroadcasts) return;

                // مزامنة ما رآه هذا الحساب فوراً من السحابة لضمان عدم تكرار الإشعار عبر الأجهزة
                db.collection('customers').doc(u.uid).get().then(function (docSnap) {
                    if (docSnap.exists) {
                        var cData = docSnap.data() || {};
                        if (Array.isArray(cData.seenBroadcasts)) {
                            accountSeen = cData.seenBroadcasts;
                            return;
                        }
                    }
                    return db.collection('admins').doc(u.uid).get().then(function (aSnap) {
                        if (aSnap.exists) {
                            var aData = aSnap.data() || {};
                            if (Array.isArray(aData.seenBroadcasts)) {
                                accountSeen = aData.seenBroadcasts;
                            }
                        }
                    }).catch(function () { });
                }).catch(function () { }).finally(function () {
                    if (unsubBroadcasts) return;
                    try {
                        unsubBroadcasts = db.collection('broadcast_notifications')
                            .where('targetUid', '==', '')
                            .orderBy('timestamp', 'desc')
                            .limit(8)
                            .onSnapshot(function (snap) {
                                if (!snap || snap.empty) return;
                                var fresh = [];
                                snap.forEach(function (doc) {
                                    var data = doc.data() || {};
                                    data.id = doc.id;
                                    var ts = parseInt(data.timestamp || '0', 10);
                                    if (data.active === false || data.pending === true) return;
                                    if (!ts || Date.now() - ts > WINDOW_MS) return;
                                    if (alreadySeen(doc.id, ts)) return;
                                    fresh.push(data);
                                });

                                if (fresh.length > 0) {
                                    // فرز الإشعارات تنازلياً (الأحدث أولاً)
                                    fresh.sort(function (a, b) { return (parseInt(b.timestamp, 10) || 0) - (parseInt(a.timestamp, 10) || 0); });
                                    // إظهار الإشعار الأخير فقط للمستخدم
                                    var latestNotif = fresh[0];
                                    // تعليم الإشعارات القديمة كمقروءة في السحابة حتى لا تظهر كطابور لاحقاً
                                    for (var i = 1; i < fresh.length; i++) {
                                        markDismissed(fresh[i]); // أقدم من المعروض: ما ظهرش، فما يُحسبش
                                    }
                                    queue = [latestNotif];
                                    pump(show);
                                }
                            }, function (err) {
                                console.warn('[BroadcastNotif] Listener error:', err);
                            });
                        // الإشعارات الشخصية (تنبيه الاشتراك، الإرسال التجريبي من المدير): كانت تظهر في الجرس فقط
                        db.collection('broadcast_notifications')
                            .where('targetUid', '==', u.uid)
                            .orderBy('timestamp', 'desc')
                            .limit(3)
                            .onSnapshot(function (snap) {
                                if (!snap || snap.empty) return;
                                var mine = [];
                                snap.forEach(function (doc) {
                                    var data = doc.data() || {};
                                    data.id = doc.id;
                                    var ts = parseInt(data.timestamp || '0', 10);
                                    if (data.active === false || data.pending === true) return;
                                    if (!ts || Date.now() - ts > WINDOW_MS) return;
                                    if (alreadySeen(doc.id, ts)) return;
                                    mine.push(data);
                                });
                                if (!mine.length) return;
                                mine.sort(function (a, b) { return (parseInt(b.timestamp, 10) || 0) - (parseInt(a.timestamp, 10) || 0); });
                                for (var j = 1; j < mine.length; j++) markDismissed(mine[j]);
                                queue.push(mine[0]);
                                pump(show);
                            }, function () { });
                    } catch (e) {
                        console.warn('[BroadcastNotif] Setup failed:', e);
                    }
                });
            }

            // فحص المصادقة: الإشعارات تعمل فقط وفور تسجيل الدخول
            if (window.firebase && firebase.auth) {
                var cur = firebase.auth().currentUser;
                if (cur && cur.uid) {
                    setupUserBroadcastListener(cur);
                }
                firebase.auth().onAuthStateChanged(function (u) {
                    if (u && u.uid) {
                        setupUserBroadcastListener(u);
                    } else {
                        // خروج: إيقاف المستمع وتفريغ الطابور تماماً للزائر
                        if (unsubBroadcasts) {
                            try { unsubBroadcasts(); } catch (e) { }
                            unsubBroadcasts = null;
                        }
                        queue = [];
                    }
                });
            }

            // للمدير: مستمع حي ولحظي لجدول التنبيهات الأمنية admin_security_alerts
            function attachAdminAlertsRealtime() {
                var me = currentUser();
                var currentUid = me ? me.uid : (window.firebase && firebase.auth && firebase.auth().currentUser ? firebase.auth().currentUser.uid : '');
                var isAdm = (currentUid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1' || (me && me.role === 'admin'));
                if (!isAdm || window._almezoSecAlertsRealtimeActive) return;
                window._almezoSecAlertsRealtimeActive = true;
                try {
                    db.collection('admin_security_alerts')
                        .orderBy('timestamp', 'desc')
                        .limit(8)
                        .onSnapshot(function (secSnap) {
                            if (!secSnap || secSnap.empty) return;
                            // تنبيه الأخطاء يصل للمدير إشعاراً فقط (هاتفه عبر FCM من السيرفر، وهنا نافذة
                            // منبثقة إن كانت الصفحة مفتوحة لحظتها)، ثم يُحذف نهائياً: لا يُعرض في صندوق
                            // الإشعارات ولا يبقى في القاعدة. سجل الحركات الكامل باقٍ في غرفة المراقبة.
                            // الحذف يجلب الدفعة التالية في نفس المستمع، فيُفرغ المتراكم القديم تدريجياً.
                            var secFresh = [];
                            secSnap.forEach(function (doc) {
                                var data = doc.data() || {};
                                data.id = doc.id;
                                var ts = parseInt(data.timestamp || '0', 10);
                                var fresh = data.active !== false && ts && Date.now() - ts <= 10 * 60 * 1000 && !alreadySeen(doc.id, ts);
                                if (fresh) secFresh.push(data);
                                try { doc.ref.delete().catch(function () { }); } catch (e) { }
                            });
                            if (secFresh.length > 0) {
                                secFresh.sort(function (a, b) { return (parseInt(b.timestamp, 10) || 0) - (parseInt(a.timestamp, 10) || 0); });
                                var latestSec = secFresh[0];
                                for (var i = 1; i < secFresh.length; i++) {
                                    markDismissed(secFresh[i]);
                                }
                                queue = [latestSec];
                                pump(show);
                            }
                        }, function (err) {
                            console.warn('[SecAlerts] Listener notice:', err && err.message);
                        });
                } catch (e) { }
            }
            attachAdminAlertsRealtime();
            if (window.firebase && firebase.auth) {
                firebase.auth().onAuthStateChanged(function (u) {
                    if (u && (u.uid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1' || (currentUser() && currentUser().role === 'admin'))) {
                        attachAdminAlertsRealtime();
                    }
                });
            }
        }, 500);
    };
})();

// =============================================
// زر الإشعارات لجميع المستخدمين (أسفل يمين الشاشة)
// =============================================
// جرس أحمر يظهر لكل من يفتح الموقع أو البرنامج، وعليه عدّاد ما لم يُقرأ. بداخله سجل إشعارات
// آخر 30 يوماً: الإشعارات العامة، وتنبيهات قرب انتهاء الاشتراك الخاصة بالعميل، وللمدير
// تنبيهاته الأمنية أيضاً. ما يخص عميلاً بعينه لا يقرؤه غيره (قواعد قاعدة البيانات).
(function () {
    var SEEN_KEY = 'almezo_notifcenter_seen';
    var WINDOW_DAYS = 30;
    var MAX_ITEMS = 10;
    var CLEARED_KEY = 'mz_notif_cleared_at';
    var clearedRemote = 0, clearedRemoteLoaded = false;
    var cache = [];

    function store() {
        try { return window.db || (window.firebase && firebase.firestore ? firebase.firestore() : null); } catch (e) { return null; }
    }

    function myUid() {
        try {
            var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
            return u ? u.uid : '';
        } catch (e) { return ''; }
    }

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
        });
    }

    // «مقروء» يتحسب للحساب مش للجهاز (طلب المالك 2026-12-22): user_state/{uid}.notifSeenAt في السحابة،
    // ونسخة في الجهاز مربوطة بالحساب. المستعمل = الأكبر بيناتهم. القيمة في السحابة ما ترجعش لورا (القواعد).
    var cloudSeen = { uid: '', v: 0 };
    var lastFetchPartial = false;

    function localKey() { var u = myUid(); return u ? SEEN_KEY + ':' + u : SEEN_KEY; }

    function localSeen() {
        try {
            var k = localKey(), v = localStorage.getItem(k);
            // أول مرة بعد التحديث: القيمة القديمة (بدون حساب) تنتقل للحساب اللي فاتح على الجهاز هذا
            if (v === null && k !== SEEN_KEY) {
                v = localStorage.getItem(SEEN_KEY);
                if (v !== null) { localStorage.setItem(k, v); localStorage.removeItem(SEEN_KEY); }
            }
            return parseInt(v || '0', 10) || 0;
        } catch (e) { return 0; }
    }

    function seenTs() {
        var u = myUid();
        return Math.max(localSeen(), (u && cloudSeen.uid === u) ? cloudSeen.v : 0);
    }

    /** يقرا آخر «مقروء» للحساب من السحابة (مع كل جلب للإشعارات: جهاز ثاني يمكن قرا). */
    function loadCloudSeen() {
        var db = store(), u = myUid();
        if (!db || !u) return Promise.resolve();
        return db.collection('user_state').doc(u).get().then(function (s) {
            var v = s.exists ? Number((s.data() || {}).notifSeenAt) || 0 : 0;
            if (myUid() === u) cloudSeen = { uid: u, v: Math.max(v, cloudSeen.uid === u ? cloudSeen.v : 0) };
        }).catch(function () { });
    }

    function setSeen(ts) {
        ts = Math.floor(Number(ts) || Date.now());
        try { if (ts > localSeen()) localStorage.setItem(localKey(), String(ts)); } catch (e) { }
        var db = store(), u = myUid();
        // جلب ناقص (الإشعارات الشخصية ما وصلتش): ما نقدموش وقت الحساب، باش ما تنحسبش مقروءة وهي ما بانت
        if (!db || !u || lastFetchPartial) return;
        var cur = cloudSeen.uid === u ? cloudSeen.v : 0;
        if (ts <= cur) return;
        cloudSeen = { uid: u, v: ts };
        db.collection('user_state').doc(u).set({ notifSeenAt: ts }, { merge: true })
            .catch(function () { loadCloudSeen(); });   // جهاز ثاني سبقه بقيمة أكبر: القواعد ترفض، ناخذو قيمته
    }

    /** الإشعارات التي تخص هذا المستخدم: العامة + الموجّهة له. */
    async function fetchNotifications() {
        var db = store();
        if (!db) return [];
        var since = Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000;
        var uid = myUid();
        var out = [];
        var seenIds = {};
        var partial = false;
        var cloud = loadCloudSeen();

        function push(doc) {
            var d = doc.data() || {};
            if (seenIds[doc.id]) return;
            if (d.pending === true || d.active === false) return;
            var ts = parseInt(d.timestamp || '0', 10);
            if (!ts || ts < since) return;
            seenIds[doc.id] = 1;
            d.id = doc.id;
            out.push(d);
        }

        try {
            // العامة: تُرسل بـ targetUid فارغ من لوحة الإدارة
            var pub = await db.collection('broadcast_notifications')
                .where('targetUid', '==', '')
                .orderBy('timestamp', 'desc').limit(40).get();
            pub.forEach(push);
        } catch (e) { partial = true; }

        if (uid) {
            try {
                var mine = await db.collection('broadcast_notifications')
                    .where('targetUid', '==', uid)
                    .orderBy('timestamp', 'desc').limit(40).get();
                mine.forEach(push);
            } catch (e) { partial = true; }

            // تنبيهات الأخطاء الأمنية للمدير لا تُعرض في الصندوق: تصله إشعاراً على الهاتف لحظتها
            // ثم تُحذف (انظر مستمع admin_security_alerts أعلاه). سجلها الكامل في غرفة المراقبة.

            // المدير: ما قبل آخر "مسح الكل" لا يظهر في صندوقه (على كل أجهزته)
            if (isAdminUser()) {
                if (!clearedRemoteLoaded) {
                    try {
                        var aSnap = await db.collection('admins').doc(uid).get();
                        clearedRemote = (aSnap.exists && Number((aSnap.data() || {}).notifClearedAt)) || 0;
                    } catch (e) { }
                    clearedRemoteLoaded = true;
                }
                var cut = Math.max(clearedRemote, localClearedAt());
                if (cut) out = out.filter(function (n) { return (n.timestamp || 0) > cut; });
            }
        }

        out.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
        // الصندوق: أحدث 10 فقط، والأقدم يختفي تلقائياً مع وصول الجديد. تنبيه انتهاء الاشتراك الخاص
        // بالعميل (أحدثه، خلال 10 أيام من إرساله) لا تزيحه الإشعارات التلقائية: يبقى من ضمن العشرة.
        var expNote = null;
        for (var i = 0; i < out.length; i++) {
            if (out[i].kind === 'subscription_expiry') { expNote = out[i]; break; }
        }
        if (expNote && Date.now() - (expNote.timestamp || 0) > 10 * 24 * 60 * 60 * 1000) expNote = null;
        var top = out.filter(function (n) { return n !== expNote && n.kind !== 'subscription_expiry'; })
            .slice(0, expNote ? MAX_ITEMS - 1 : MAX_ITEMS);
        if (expNote) {
            top.push(expNote);
            top.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
        }
        cache = top;
        lastFetchPartial = partial;
        await cloud;
        return cache;
    }

    function isAdminUser() {
        try {
            var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
            var usr = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
            return !!((u && u.uid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1') || (usr && usr.role === 'admin'));
        } catch (e) { return false; }
    }

    /** حذف كل تنبيهات الأخطاء المتبقية نهائياً (دفعات، والمدير وحده يملك الحذف). */
    async function purgeSecurityAlerts(db) {
        for (var round = 0; round < 10; round++) {
            var snap = await db.collection('admin_security_alerts').limit(200).get();
            if (!snap || snap.empty) return;
            var batch = db.batch();
            snap.forEach(function (d) { batch.delete(d.ref); });
            await batch.commit();
            if (snap.size < 200) return;
        }
    }

    function localClearedAt() {
        try { return parseInt(localStorage.getItem(CLEARED_KEY) || '0', 10) || 0; } catch (e) { return 0; }
    }

    /**
     * "مسح الكل" في صندوق المدير: يُفرغ صندوقه هو فقط على كل أجهزته (الإشعارات العامة تبقى عند
     * العملاء كما هي)، ويحذف ما بقي من تنبيهات الأخطاء نهائياً.
     */
    window.mzClearAdminInbox = async function () {
        if (!isAdminUser()) return;
        var ok = true;
        try {
            if (typeof showConfirm === 'function') {
                ok = await showConfirm('سيُفرغ صندوق إشعاراتك أنت فقط.\nالإشعارات المرسلة للعملاء تبقى عندهم كما هي.\n\nهل تريد المتابعة؟',
                    { title: 'مسح كل الإشعارات', okText: 'نعم، امسح الكل' });
            } else ok = confirm('مسح كل إشعارات صندوقك؟');
        } catch (e) { }
        if (!ok) return;
        var now = Date.now();
        try { localStorage.setItem(CLEARED_KEY, String(now)); } catch (e) { }
        clearedRemote = now;
        clearedRemoteLoaded = true;
        var db = store();
        var uid = myUid();
        if (db && uid) {
            try { await db.collection('admins').doc(uid).set({ notifClearedAt: now }, { merge: true }); } catch (e) { }
            try { await purgeSecurityAlerts(db); } catch (e) { }
        }
        var list = await fetchNotifications();
        paintBadge(list);
        paintAdminBox(list);
        var bellBox = document.getElementById('mzNotifList');
        if (bellBox) render(list, bellBox);
        if (typeof showToast === 'function') showToast('تم تفضية صندوقك (الإشعارات باقية عند العملاء)', 'success');
    };

    /** صندوق المدير في لوحة الإشعارات: ui.js يرسمه بشكله (مصدر الإشعار، المشاهدات، الأزرار)، وإلا الشكل العادي. */
    function paintAdminBox(list) {
        var adminBox = document.getElementById('adminInboxList');
        if (!adminBox) return;
        if (typeof window.mzAdminInboxPaint === 'function') window.mzAdminInboxPaint(list, seenTs());
        else render(list, adminBox);
    }

    window.mzRefreshBellNotifs = async function () {
        try {
            var list = await fetchNotifications();
            paintBadge(list);
            render(list);
        } catch (e) { }
    };

    function unreadCount(list) {
        var s = seenTs();
        return list.filter(function (n) { return (n.timestamp || 0) > s; }).length;
    }

    function paintBadge(list) {
        var badge = document.getElementById('mzNotifBadge');
        if (!badge) return;
        var n = unreadCount(list || cache);
        badge.textContent = n > 9 ? '9+' : String(n);
        badge.classList.toggle('hidden', n === 0);
    }

    function render(list, box) {
        box = box || document.getElementById('mzNotifList');
        if (!box) return;
        if (!list.length) {
            box.innerHTML = '<div class="mz-notif-empty"><i class="fas fa-bell-slash"></i><span>لا توجد إشعارات خلال آخر 30 يوماً</span></div>';
            return;
        }

        var isAdm = (function () {
            try {
                var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
                var usr = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
                return (u && u.uid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1') || (usr && usr.role === 'admin');
            } catch (e) { return false; }
        })();
        var canDelete = (box.id === 'adminInboxList') || isAdm;

        var s = seenTs();
        box.innerHTML = list.map(function (n) {
            var when = n.timestamp ? new Date(n.timestamp).toLocaleString('ar-LY', { dateStyle: 'short', timeStyle: 'short' }) : '';
            var isNew = (n.timestamp || 0) > s;
            var isSec = (n.kind === 'security_alert');
            var icon = isSec ? 'fa-triangle-exclamation' : ({ promo: 'fa-fire', update: 'fa-rocket', product: 'fa-wand-magic-sparkles', match: 'fa-futbol', content: 'fa-film' }[n.type] || 'fa-bullhorn');
            var link = /^https?:\/\//i.test(n.actionUrl || '') ? n.actionUrl : '';
            var deleteBtn = canDelete ? (
                '<button type="button" class="mz-notif-del-btn" onclick="event.stopPropagation(); window.mzDeleteNotification(\'' + esc(n.id) + '\', \'' + (isSec ? 'security' : 'broadcast') + '\');" title="حذف هذا الإشعار نهائياً (يُحذف من جميع الأجهزة)">' +
                '<i class="fas fa-trash-alt"></i>' +
                '</button>'
            ) : '';

            return '<div class="mz-notif-item' + (isNew ? ' is-new' : '') + (isSec ? ' is-sec' : '') + (n.type ? ' t-' + esc(n.type) : '') + '" tabindex="0"' +
                ' data-id="' + esc(n.id) + '"' +
                (link ? ' data-link="' + esc(link) + '"' : '') +
                // فيلم/مسلسل: المشغل يفتح صفحته عند الضغط (الموقع لا يعرّف mzOpenContentLink فلا يتغير شيء)
                (!link && n.contentType ? ' data-ctype="' + esc(n.contentType) + '" data-cname="' + esc(n.contentName || '') +
                    '" data-cyear="' + esc(n.contentYear || '') + '" data-cid="' + esc(n.contentId || '') + '"' : '') + '>' +
                '<div class="mz-notif-ic"><i class="fas ' + icon + '"></i></div>' +
                '<div class="mz-notif-body">' +
                '<div class="mz-notif-title">' + esc(n.title || '') + '</div>' +
                (n.image ? '<img class="mz-notif-img" src="' + esc(n.image) + '" alt="">' : '') +
                (n.message ? '<div class="mz-notif-msg">' + esc(n.message) + '</div>' : '') +
                '<div class="mz-notif-time">' + esc(when) + (isNew ? ' • <span class="mz-notif-new">جديد</span>' : '') + '</div>' +
                (link ? '<a class="mz-notif-link" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer" data-notif-open="1">فتح الرابط</a>' : '') +
                '</div>' +
                deleteBtn +
                '</div>';
        }).join('');
    }

    async function openPanel() {
        var panel = document.getElementById('mzNotifPanel');
        if (!panel) return;
        panel.classList.add('open');
        var box = document.getElementById('mzNotifList');
        if (box) box.innerHTML = '<div class="mz-notif-empty">جاري جلب الإشعارات...</div>';
        var list = await fetchNotifications();
        render(list);
        if (list.length) setSeen(list[0].timestamp || Date.now());
        paintBadge(list);
        // التركيز على أول إشعار ليبدأ التنقل بالريموت من القائمة مباشرة
        var first = document.querySelector('#mzNotifList .mz-notif-item') || document.getElementById('mzNotifClose');
        if (first) try { first.focus(); } catch (e) { }
    }

    /** عناصر النافذة التي يصلها الريموت بالترتيب: زر الإغلاق ثم الإشعارات. */
    function panelFocusables() {
        var panel = document.getElementById('mzNotifPanel');
        if (!panel) return [];
        return [].slice.call(panel.querySelectorAll('.mz-notif-close, #mzNotifPrefs:not(.hidden) input[data-pref], .mz-notif-item'));
    }

    /**
     * الريموت داخل نافذة الإشعارات: بدون هذا كانت الأسهم تخرج من النافذة إلى بطاقات الصفحة
     * خلفها، والقائمة لا تتحرك، فلا يستطيع المستخدم قراءة إشعاراته إلا بالماوس.
     */
    function onPanelKey(e) {
        var panel = document.getElementById('mzNotifPanel');
        if (!panel || !panel.classList.contains('open')) return;
        var code = e.keyCode;
        var items = panelFocusables();
        if (!items.length) return;
        var idx = items.indexOf(document.activeElement);

        // رجوع / خروج
        if (e.key === 'Escape' || code === 27 || code === 4 || code === 8) {
            e.preventDefault();
            e.stopImmediatePropagation();
            closePanel();
            return;
        }
        // أعلى وأسفل: تنقل داخل القائمة فقط
        if (code === 38 || code === 40) {
            e.preventDefault();
            e.stopImmediatePropagation();
            var next = idx < 0 ? 0 : idx + (code === 40 ? 1 : -1);
            if (next < 0) next = 0;
            if (next >= items.length) next = items.length - 1;
            items[next].focus();
            if (items[next].scrollIntoView) items[next].scrollIntoView({ block: 'nearest' });
            return;
        }
        // يمين ويسار: لا شيء خارج النافذة
        if (code === 37 || code === 39) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        // OK: فتح رابط الإشعار إن وُجد، أو إغلاق النافذة من زر الإغلاق
        if (code === 13 || code === 23 || code === 66) {
            var el = document.activeElement;
            if (el && el.matches && (el.matches('input[data-pref]') || el.id === 'mzNotifGear')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                el.click();
                return;
            }
            if (el && el.classList && el.classList.contains('mz-notif-item')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                var link = el.getAttribute('data-link');
                if (link) {
                    if (window.mzMarkBroadcastClicked) window.mzMarkBroadcastClicked(el.getAttribute('data-id'));
                    window.open(link, '_blank', 'noopener');
                } else {
                    openContentFrom(el);
                }
            }
        }
    }

    /** مفاتيح العميل: أي إشعارات تظهر له منبثقة وبصوت (تبقى كلها في هذه القائمة) */
    function togglePrefs() {
        var box = document.getElementById('mzNotifPrefs');
        if (!box) return;
        var open = box.classList.toggle('hidden') === false;
        if (!open) return;
        var p = window.mzNotifPrefs ? window.mzNotifPrefs() : { match: true, content: true, promo: true, sound: true };
        var rows = [
            ['match', 'fa-futbol', 'المباريات القوية'],
            ['content', 'fa-film', 'أفلام ومسلسلات جديدة'],
            ['promo', 'fa-fire', 'العروض والتخفيضات'],
            ['sound', 'fa-volume-high', 'صوت الإشعار']
        ];
        box.innerHTML = '<div class="mz-notif-prefs-title">اختر الإشعارات التي تصلك:</div>' + rows.map(function (r) {
            return '<label class="mz-notif-pref"><span><i class="fas ' + r[1] + '"></i> ' + r[2] + '</span>' +
                '<input type="checkbox" data-pref="' + r[0] + '"' + (p[r[0]] ? ' checked' : '') + '><i class="mz-switch"></i></label>';
        }).join('') + '<div class="mz-notif-prefs-note">التحديثات والتنبيهات المهمة تصلك دائماً.</div>';
        [].forEach.call(box.querySelectorAll('input[data-pref]'), function (inp) {
            inp.addEventListener('change', function () {
                if (window.mzSetNotifPref) window.mzSetNotifPref(inp.getAttribute('data-pref'), inp.checked);
            });
        });
    }

    /** إشعار فيلم/مسلسل داخل المشغل: صفحته (غير موجود في سيرفر العميل = لا شيء). */
    function openContentFrom(el) {
        var t = el && el.getAttribute('data-ctype');
        if (!t || typeof window.mzOpenContentLink !== 'function') return;
        if (window.mzMarkBroadcastClicked) window.mzMarkBroadcastClicked(el.getAttribute('data-id'));
        window.mzOpenContentLink({
            contentType: t, contentName: el.getAttribute('data-cname') || '',
            contentYear: el.getAttribute('data-cyear') || '', contentId: el.getAttribute('data-cid') || ''
        }).then(function (ok) { if (ok) closePanel(); }).catch(function () { });
    }

    function closePanel() {
        var panel = document.getElementById('mzNotifPanel');
        if (panel) panel.classList.remove('open');
        var btn = document.getElementById('mzNotifBtn');
        if (btn) try { btn.focus(); } catch (e) { }
    }

    function build() {
        if (document.getElementById('mzNotifBtn')) return;
        var btn = document.createElement('button');
        btn.id = 'mzNotifBtn';
        btn.type = 'button';
        btn.className = 'mz-notif-fab';
        btn.title = 'الإشعارات';
        btn.setAttribute('aria-label', 'الإشعارات');
        btn.innerHTML = '<i class="fas fa-bell"></i><span class="mz-notif-badge hidden" id="mzNotifBadge"></span>';
        // يبدأ مخفياً حتى نعرف من المستخدم: المدير يقرأ إشعاراته من زر لوحته، وغيره يراه.
        // بدون ذلك كان الزر يومض ثم يختفي عند المدير مع كل تحديث للصفحة.
        btn.style.display = 'none';
        btn.addEventListener('click', openPanel);
        document.body.appendChild(btn);

        var panel = document.createElement('div');
        panel.id = 'mzNotifPanel';
        panel.className = 'mz-notif-panel';
        panel.setAttribute('dir', 'rtl');
        panel.innerHTML =
            '<div class="mz-notif-card">' +
            '  <div class="mz-notif-head">' +
            '    <h3><i class="fas fa-bell"></i> الإشعارات</h3>' +
            '    <button type="button" class="mz-notif-close mz-notif-gear" id="mzNotifGear" aria-label="إعدادات الإشعارات" title="إعدادات الإشعارات"><i class="fas fa-sliders"></i></button>' +
            '    <button type="button" class="mz-notif-close" id="mzNotifClose" aria-label="إغلاق"><i class="fas fa-times"></i></button>' +
            '  </div>' +
            '  <div class="mz-notif-prefs hidden" id="mzNotifPrefs"></div>' +
            '  <div class="mz-notif-list" id="mzNotifList"></div>' +
            '</div>';
        document.body.appendChild(panel);
        panel.addEventListener('click', function (e) { if (e.target === panel) closePanel(); });
        document.getElementById('mzNotifClose').addEventListener('click', closePanel);
        document.getElementById('mzNotifGear').addEventListener('click', togglePrefs);
        // الضغط على إشعار بالماوس/اللمس: يفتح رابطه ويُحسب ضغطة (كان الرابط الصغير وحده يعمل ولا يُحسب)
        panel.addEventListener('click', function (e) {
            var item = e.target.closest ? e.target.closest('.mz-notif-item') : null;
            if (!item || (e.target.closest && e.target.closest('.mz-notif-del-btn'))) return;
            var link = item.getAttribute('data-link');
            if (window.mzMarkBroadcastClicked) window.mzMarkBroadcastClicked(item.getAttribute('data-id'));
            if (link && !(e.target.closest && e.target.closest('[data-notif-open]'))) window.open(link, '_blank', 'noopener');
            else if (!link) openContentFrom(item);
        });
        window.addEventListener('keydown', onPanelKey, true);

        updateNotifBtnVisibility();

        // العدّاد: للمسجلين فقط عند الفتح، ثم كل خمس دقائق
        setTimeout(function () {
            if (typeof isUserLoggedIn === 'function' && isUserLoggedIn()) {
                fetchNotifications().then(paintBadge);
            }
        }, 3000);
        setInterval(function () {
            if (typeof isUserLoggedIn === 'function' && isUserLoggedIn()) {
                fetchNotifications().then(paintBadge);
            }
        }, 5 * 60 * 1000);
    }

    /** عرض نفس السجل داخل حاوية أخرى (تبويب "الإشعارات الواردة" في لوحة المدير). */
    async function renderInto(el, noMark) {
        if (!el) return;
        el.innerHTML = '<div class="mz-notif-empty">جاري جلب الإشعارات...</div>';
        var list = await fetchNotifications();
        if (el.id === 'adminInboxList' && typeof window.mzAdminInboxPaint === 'function') window.mzAdminInboxPaint(list, seenTs());
        else render(list, el);
        // تحديث بعد حذف إشعار ما يعتبرش «قريت» (يمكن الصندوق مش ظاهر)
        if (list.length && !noMark) setSeen(list[0].timestamp || Date.now());
        paintBadge(list);
    }

    async function unread() {
        var list = await fetchNotifications();
        return unreadCount(list);
    }

    /**
     * حذف الإشعار نهائياً (خاص بالمدير):
     * - إذا كان من broadcast_notifications: يُحذف من قاعدة البيانات ويختفي فوراً من جميع العملاء.
     * - إذا كان من admin_security_alerts: يُحذف من جدول تنبيهات المدير.
     */
    window.mzDeleteNotification = async function (id, kind) {
        if (!id) return;
        var isSec = (kind === 'security' || kind === 'security_alert');
        var promptMsg = isSec
            ? 'هل أنت متأكد من حذف هذا التنبيه الأمني؟'
            : 'هل أنت متأكد من رغبتك في حذف هذا الإشعار؟ سيتم حذفه من قاعدة البيانات ومن جميع أجهزة وتطبيقات العملاء فوراً.';

        var confirmed = false;
        try {
            if (typeof showConfirm === 'function') {
                confirmed = await showConfirm(promptMsg, { title: 'حذف الإشعار' });
            } else if (typeof Swal !== 'undefined') {
                var res = await Swal.fire({
                    title: 'حذف الإشعار نهائياً؟',
                    text: promptMsg,
                    icon: 'warning',
                    showCancelButton: true,
                    confirmButtonText: 'نعم، احذف',
                    cancelButtonText: 'إلغاء',
                    background: '#141820',
                    color: '#fff'
                });
                confirmed = res && res.isConfirmed;
            } else {
                confirmed = confirm(promptMsg);
            }
        } catch (e) {
            confirmed = confirm(promptMsg);
        }
        if (!confirmed) return;

        try {
            var db = store();
            if (!db) throw new Error('قاعدة البيانات غير متصلة');
            var collName = isSec ? 'admin_security_alerts' : 'broadcast_notifications';
            await db.collection(collName).doc(id).delete();

            if (typeof showToast === 'function') {
                showToast('تم حذف الإشعار نهائياً من جميع الأجهزة', 'success');
            } else if (typeof showAlert === 'function') {
                showAlert('تم حذف الإشعار نهائياً من جميع الأجهزة', 'success');
            }

            // تحديث القوائم فوراً في كل من جرس الموقع ولوحة المدير
            var refreshedList = await fetchNotifications();
            paintBadge(refreshedList);
            var bellBox = document.getElementById('mzNotifList');
            if (bellBox) render(refreshedList, bellBox);
            paintAdminBox(refreshedList);
            if (typeof loadBroadcastHistory === 'function') {
                loadBroadcastHistory();
            }
        } catch (err) {
            console.error('Delete notification failed:', err);
            var errMsg = 'تعذر حذف الإشعار: ' + (err.message || 'خطأ في الاتصال');
            if (typeof showToast === 'function') showToast(errMsg, 'error');
            else alert(errMsg);
        }
    };

    /**
     * التحكم بظهور زر الإشعارات (الجرس):
     * - الزائر غير مسجل الدخول: مخفي تماماً
     * - العميل مسجل الدخول: ظاهر ومعه العداد
     * - المدير العام: مخفي (لديه مركز الإشعارات الخاص به في لوحة المدير)
     */
    function updateNotifBtnVisibility() {
        var btn = document.getElementById('mzNotifBtn');
        if (!btn) return;

        var loggedIn = false;
        try {
            if (typeof isUserLoggedIn === 'function') loggedIn = isUserLoggedIn();
            else if (window.firebase && firebase.auth && firebase.auth().currentUser) loggedIn = true;
        } catch (e) { }

        if (!loggedIn) {
            btn.style.display = 'none';
            return;
        }

        var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
        var usr = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
        var uid = u ? u.uid : (usr ? usr.uid : '');
        var isAdmin = (uid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1') || (usr && usr.role === 'admin');

        if (isAdmin) {
            btn.style.display = 'none';
            return;
        }

        // عميل مسجّل دخوله: يظهر الجرس
        btn.style.display = '';
    }

    window.mzUpdateNotifBellVisibility = updateNotifBtnVisibility;

    // المراقبة الحية لحالة تسجيل الدخول لتحديث ظهور الجرس فوراً
    try {
        if (window.firebase && firebase.auth) {
            firebase.auth().onAuthStateChanged(function (u) {
                updateNotifBtnVisibility();
                if (u) {
                    fetchNotifications().then(paintBadge);
                }
            });
        }
    } catch (e) { }

    window.MizoNotifCenter = {
        open: openPanel,
        close: closePanel,
        renderInto: renderInto,
        unread: unread,
        refresh: function () { return fetchNotifications().then(paintBadge); },
        // صندوق المدير (ui.js): القائمة نفسها ووقت آخر قراءة قبل تعليمها مقروءة
        fetch: function () { var seen = seenTs(); return fetchNotifications().then(function (list) { return { list: list, seen: seen }; }); },
        markSeen: function (ts) { setSeen(ts); return fetchNotifications().then(paintBadge); }
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
    else build();
})();

// =============================================================================
// نظام حظر الأجهزة على مستوى الموقع بالكامل (Site-Wide Hardware Ban Protection)
// يمنع الجهاز المحظور ببصمته من دخول واستخدام الموقع نهائياً حتى يرفعه المدير يدوياً
// =============================================================================
(function () {
    let siteLockdownObserver = null;

    function lockdownEsc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }

    /**
     * @param {string} hw معرّف الجهاز (يُعرض ليرسله صاحبه للإدارة)
     * @param {string} reason سبب الحظر
     * @param {string} [kind] 'device' (افتراضي) أو 'account' لحظر الحساب
     */
    function applySiteLockdownUi(hw, reason, kind) {
        if (typeof document === 'undefined') return;
        const isAccount = kind === 'account';

        // استثناء: غرفة المراقبة والأمان إذا كان المدير مسجلاً دخوله
        const pageName = window.location.pathname.split('/').pop() || 'index.html';
        if (pageName === 'security-monitor.html') {
            try {
                if (typeof auth !== 'undefined' && auth.currentUser && (auth.currentUser.uid === '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1' || (typeof getCurrentUser === 'function' && getCurrentUser() && getCurrentUser().role === 'admin'))) {
                    return;
                }
            } catch (e) { }
        }

        // إيقاف أي مشغلات فيديو أو صوت في الصفحة فوراً
        try {
            document.querySelectorAll('video, audio').forEach(function (el) {
                try { el.pause(); el.src = ''; el.load(); } catch (e) { }
            });
        } catch (e) { }

        // تسجيل خروج أي مستخدم مسجل على هذا الجهاز المحظور
        try {
            if (typeof auth !== 'undefined' && auth.currentUser) {
                auth.signOut();
            }
        } catch (e) { }

        let overlay = document.getElementById('almezoSiteLockdownOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'almezoSiteLockdownOverlay';
            overlay.style.cssText = 'position:fixed !important; top:0 !important; left:0 !important; width:100vw !important; height:100vh !important; background:#070a0e !important; z-index:2147483647 !important; display:flex !important; flex-direction:column !important; align-items:center !important; justify-content:center !important; text-align:center !important; padding:20px !important; font-family:"Tajawal", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important; direction:rtl !important; color:#fff !important; overflow-y:auto !important; box-sizing:border-box !important;';

            // القيم تُهرَّب قبل إدخالها في HTML (السبب يُكتب من لوحة المدير)
            const rawHw = String(hw || 'غير متوفر');
            const safeHw = lockdownEsc(rawHw);
            const safeReason = lockdownEsc(reason || (isAccount ? 'تم إيقاف هذا الحساب بقرار من الإدارة' : 'حظر إداري دائم بقرار من المدير العام'));
            let waText = 'السلام عليكم ورحمة الله وبركاته،\n' +
                (isAccount ? 'تم إيقاف حسابي في موقع سيرفرات الميزو، وأرغب في مراجعة السبب.' : 'تم حظر جهازي في موقع سيرفرات الميزو، وأرغب في مراجعة السبب.') +
                '\n● معرّف جهازي: ' + rawHw;
            if (typeof window.mzTextLines === 'function') waText = window.mzTextLines(waText); // نصوص المدير من الاستوديو
            const waMsg = encodeURIComponent(waText);

            overlay.innerHTML = `
                <div style="background:rgba(20,24,34,0.96); border:2px solid #f44336; border-radius:20px; max-width:540px; width:100%; padding:35px 24px; box-shadow:0 0 60px rgba(244,67,54,0.4); text-align:center; box-sizing:border-box; margin:auto;">
                    <div style="width:82px; height:82px; border-radius:50%; background:rgba(244,67,54,0.15); border:2.5px solid #f44336; display:flex; align-items:center; justify-content:center; margin:0 auto 20px; font-size:2.5rem; color:#f44336; box-shadow:0 0 30px rgba(244,67,54,0.45);">
                        <i class="fas fa-ban"></i>
                    </div>
                    <h2 style="color:#ff5252; font-size:1.55rem; font-weight:800; margin-bottom:12px; line-height:1.3;">${isAccount ? '⚠️ تم إيقاف هذا الحساب من قبل الإدارة' : '⚠️ تم حظر هذا الجهاز من قبل الإدارة'}</h2>
                    <p style="color:#cfd8dc; font-size:0.95rem; line-height:1.7; margin-bottom:20px;">
                        ${isAccount
                            ? 'تم إيقاف حسابك ومنعه من تسجيل الدخول واستخدام سيرفرات الميزو بقرار من الإدارة العامة، وتم تسجيل خروجك.'
                            : 'تم تقييد وصول هذا الجهاز ومنعه من دخول واستخدام سيرفرات الميزو نهائياً لأسباب أمنية بقرار من الإدارة العامة.'}
                    </p>
                    <div style="background:rgba(0,0,0,0.5); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:14px; margin-bottom:22px; text-align:right; font-size:0.88rem; line-height:1.8;">
                        <div style="color:#b0bec5; margin-bottom:6px;">
                            <i class="fas fa-fingerprint" style="color:#b388ff; margin-left:6px;"></i> ${isAccount ? 'معرّف جهازك:' : 'معرّف جهازك المحظور:'} 
                            <span style="color:#b388ff; font-family:monospace; font-weight:bold; font-size:0.98rem; direction:ltr; display:inline-block;">${safeHw}</span>
                        </div>
                        <div style="color:#b0bec5;">
                            <i class="fas fa-shield-alt" style="color:#ffb74d; margin-left:6px;"></i> سبب الحظر: 
                            <span style="color:#ffb74d; font-weight:bold;">${safeReason}</span>
                        </div>
                    </div>
                    <p style="color:#90a4ae; font-size:0.83rem; line-height:1.6; margin-bottom:25px;">
                        ${isAccount
                            ? 'هذا الإيقاف لا يرتفع تلقائياً. إذا كنت تعتقد أنه تم عن طريق الخطأ، تواصل مع الإدارة عبر واتساب.'
                            : 'هذا الحظر دائم ولا يرتفع تلقائياً. إذا كنت تعتقد أن هذا الإجراء تم عن طريق الخطأ، يرجى موافاة الإدارة بمعرّف جهازك عبر واتساب لفك الحظر.'}
                    </p>
                    <a href="https://wa.me/218945772649?text=${waMsg}" target="_blank" style="background:linear-gradient(135deg, #1b5e20, #2e7d32); color:#fff; text-decoration:none; padding:13px 26px; border-radius:10px; font-weight:bold; font-size:0.95rem; display:inline-flex; align-items:center; gap:8px; box-shadow:0 4px 20px rgba(46,125,50,0.5);">
                        <i class="fab fa-whatsapp" style="font-size:1.3rem;"></i> التواصل مع الإدارة لفك الحظر
                    </a>
                </div>
            `;

            if (document.body) {
                document.body.appendChild(overlay);
            } else {
                document.addEventListener('DOMContentLoaded', function () {
                    document.body.appendChild(overlay);
                });
            }
        }

        if (document.body) document.body.style.setProperty('overflow', 'hidden', 'important');
        if (document.documentElement) document.documentElement.style.setProperty('overflow', 'hidden', 'important');

        // منع المتلاعب من حذف الشاشة عبر DevTools
        if (!siteLockdownObserver && typeof MutationObserver !== 'undefined' && document.body) {
            siteLockdownObserver = new MutationObserver(function () {
                const el = document.getElementById('almezoSiteLockdownOverlay');
                if (!el && localStorage.getItem('almezo_banned_hw_' + hw)) {
                    applySiteLockdownUi(hw, reason);
                }
            });
            siteLockdownObserver.observe(document.body, { childList: true, subtree: false });
        }
    }

    function removeSiteLockdownUi() {
        if (siteLockdownObserver) {
            siteLockdownObserver.disconnect();
            siteLockdownObserver = null;
        }
        const overlay = document.getElementById('almezoSiteLockdownOverlay');
        if (overlay && overlay.parentNode) {
            overlay.parentNode.removeChild(overlay);
        }
        if (document.body) document.body.style.removeProperty('overflow');
        if (document.documentElement) document.documentElement.style.removeProperty('overflow');
    }

    window.applySiteLockdownUi = applySiteLockdownUi;
    window.removeSiteLockdownUi = removeSiteLockdownUi;

    /**
     * حظر الحساب: عند إيقاف المدير للحساب يُعطَّل في Firebase Auth من السيرفر (فلا يسجّل دخوله
     * من أي جهاز)، وهذا المستمع يُخرج الجلسة المفتوحة حالاً بدل انتظار انتهاء صلاحيتها (حتى ساعة).
     * الشاشة تبقى حتى إعادة تحميل الصفحة، ثم يتصفح الموقع كزائر ولا يستطيع الدخول لحسابه.
     */
    let accountBanUnsub = null;
    let accountBanUid = '';

    function startAccountBanWatch() {
        if (typeof auth === 'undefined' || !auth || typeof auth.onAuthStateChanged !== 'function') {
            setTimeout(startAccountBanWatch, 1000);
            return;
        }
        auth.onAuthStateChanged(function (user) {
            const uid = user ? user.uid : '';
            if (uid === accountBanUid) return;
            if (accountBanUnsub) { try { accountBanUnsub(); } catch (e) { } accountBanUnsub = null; }
            accountBanUid = uid;
            if (!uid || typeof db === 'undefined' || !db) return;
            accountBanUnsub = db.collection('banned_accounts').doc(uid).onSnapshot(function (doc) {
                if (!doc || !doc.exists) return;
                const data = doc.data() || {};
                lockdownState.account = { banned: true, reason: data.reason || '' };
                renderLockdown();
            }, function () { /* بلا صلاحية قراءة (قواعد قديمة): لا شيء، والدخول يُرفض من Auth نفسه */ });
        });
    }

    /**
     * حالة شاشة الحظر من كل المصادر: معرّف الجهاز الجديد، والبصمة القديمة (فترة الانتقال)،
     * والحساب. قرار واحد (resolveLockdownDecision): كان المستمع الواحد يرفع الشاشة متى قال
     * مستنده "غير محظور"، ومع أكثر من مصدر كان سيرفع حظراً فرضه مصدر آخر.
     */
    const lockdownState = { devices: {}, account: { banned: false, reason: '' } };
    let lockdownPrimaryId = '';

    function renderLockdown() {
        const decision = resolveLockdownDecision(lockdownState);
        if (decision.show) {
            applySiteLockdownUi(lockdownPrimaryId, decision.reason, decision.kind);
        } else if (decision.remove) {
            removeSiteLockdownUi();
        }
    }

    function isPermanentBanDoc(data) {
        return !!data && data.status !== 'lifted_by_admin' &&
            (data.status === 'permanent_banned' || data.isPermanent === true || data.isBanned === true);
    }

    function initSiteWideDeviceLockdown() {
        try {
            if (typeof window === 'undefined') return;
            const hw = (typeof getHardwareFingerprint === 'function') ? getHardwareFingerprint() : null;
            if (!hw) return;
            lockdownPrimaryId = hw;
            const legacyHw = (typeof getLegacyFingerprint === 'function') ? getLegacyFingerprint() : '';
            const watchIds = [hw];
            if (legacyHw && legacyHw !== hw) watchIds.push(legacyHw);

            // 1. الكاش المحلي يجمّد الموقع فوراً دون انتظار الشبكة
            watchIds.forEach(function (id) {
                lockdownState.devices[id] = { known: false, banned: false, reason: '' };
                try {
                    const b = JSON.parse(localStorage.getItem('almezo_banned_hw_' + id) || 'null');
                    if (b && b.isBanned) {
                        lockdownState.devices[id].banned = true;
                        lockdownState.devices[id].reason = b.reason || '';
                    }
                } catch (e) { }
            });
            renderLockdown();

            // 2. مستمع سحابي لكل معرّف، وكلها تصب في نفس القرار
            function startCloudBanWatch() {
                if (typeof db === 'undefined' || !db) {
                    setTimeout(startCloudBanWatch, 1000);
                    return;
                }
                watchIds.forEach(function (id) {
                    const cleanId = String(id).replace(/[^\w-]/g, '').trim();
                    db.collection('security_lockouts').doc('hw_' + cleanId).onSnapshot(function (doc) {
                        const data = doc && doc.exists ? (doc.data() || {}) : null;
                        // الحظر الشامل للموقع لقرار المدير اليدوي وحده. أخطاء كلمة السر العادية
                        // (دقيقة / 5 دقائق) تنتهي تلقائياً ولا تغلق الموقع.
                        const banned = isPermanentBanDoc(data);
                        lockdownState.devices[id] = { known: true, banned: banned, reason: banned ? (data.reason || '') : '' };
                        try {
                            if (banned) {
                                localStorage.setItem('almezo_banned_hw_' + id, JSON.stringify({
                                    isBanned: true,
                                    reason: data.reason || 'حظر إداري دائم بقرار من المدير العام',
                                    bannedAt: Date.now()
                                }));
                            } else {
                                localStorage.removeItem('almezo_banned_hw_' + id);
                            }
                        } catch (e) { }
                        renderLockdown();
                    }, function (err) {
                        // تعذّرت القراءة المباشرة: نسأل السيرفر عن المعرّف الأساسي. الحظر المؤقت بعد
                        // 3 محاولات خاطئة لا يغلق الموقع كله، لذلك يُشترط permanent الصريح.
                        if (id === hw && typeof serverLoginGuard === 'function') {
                            serverLoginGuard('check', '').then(function (state) {
                                if (state && state.locked && state.permanent) {
                                    lockdownState.devices[id] = { known: true, banned: true, reason: '' };
                                    renderLockdown();
                                }
                            });
                        }
                    });
                });
            }

            startCloudBanWatch();
            startAccountBanWatch();
        } catch (err) {
            console.warn('initSiteWideDeviceLockdown error:', err);
        }
    }

    window.initSiteWideDeviceLockdown = initSiteWideDeviceLockdown;

    // تشغيل الحظر الشامل فوراً مع تحميل السكربت و DOM
    initSiteWideDeviceLockdown();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSiteWideDeviceLockdown);
    }
})();
