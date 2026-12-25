// =============================================
// ملف تكامل واتساب - (Phase 4 - Secure)
// يحتوي على:
// 1. استدعاء Cloud Function آمن لإرسال إشعار للمدير عبر واتساب
//    (بدلاً من استدعاء CallMeBot مباشرةً من المتصفح - يُخفي مفاتيح API)
// 2. تحويل المستخدم لواتساب مع رسالة جاهزة
//
// === تغيير أمني مهم ===
// في النسخة السابقة: كانت CALLMEBOT_API_KEY مكشوفة في ملف JS على المتصفح
// في هذه النسخة: المفتاح موجود حصراً داخل بيئة Cloud Function (الخادم)
// والمتصفح يستدعي فقط دالة آمنة عبر Firebase Functions SDK
// =============================================

// === رقم واتساب المدير (Admin) - مرئي للعميل بشكل مقصود (ليس سراً) ===
const ADMIN = "218945772649";

// =============================================
// تهيئة مرجع Cloud Function القابل للاستدعاء
// المفاتيح والمنطق الحساس موجودان على الخادم فقط
// =============================================

// 'functions' معرَّف في firebase-config.js عبر firebase.functions()
const sendWhatsAppCallable = (typeof functions !== 'undefined' && functions)
    ? functions.httpsCallable('sendWhatsAppNotification')
    : function () { return Promise.reject(new Error('خدمة السيرفر غير متاحة')); };

// =============================================
// دالة مشتركة: إرسال رسالة واتساب للمدير عبر Cloud Function
// =============================================

/**
 * إرسال رسالة واتساب للمدير عبر Firebase Cloud Function
 * الكود يرسل نص الرسالة فقط إلى الخادم؛ مفتاح API وبيانات CallMeBot
 * محفوظة بأمان داخل بيئة Cloud Functions بعيداً عن المتصفح.
 *
 * @param {string} message - نص الرسالة المراد إرسالها
 * @returns {Promise<void>}
 */
async function fireCallMeBotRequest(message) {
    try {
        await sendWhatsAppCallable({ message: message });
        console.log('✅ Cloud Function: تم إرسال إشعار واتساب بنجاح');
    } catch (err) {
        // خطأ في Cloud Function (مثلاً: غير مسجّل الدخول، أو خطأ شبكة)
        // هذا الخطأ لا يمنع تجربة المستخدم - يُسجَّل فقط في وحدة التحكم
        console.warn('⚠️ Cloud Function: فشل إرسال الإشعار:', err.code, err.message);
    }
}

function getFormattedCurrentDateTime() {
    var now = new Date();
    var day = String(now.getDate()).padStart(2, '0');
    var month = String(now.getMonth() + 1).padStart(2, '0');
    var year = now.getFullYear();
    var time = now.toLocaleTimeString('ar-LY', { hour: '2-digit', minute: '2-digit' });
    return day + '/' + month + '/' + year + ' - ' + time;
}

// =============================================
// العملية الخفية: إرسال إشعار للمدير عند تسجيل مستخدم جديد
// =============================================

/**
 * إرسال إشعار فوري للمدير عند إنشاء حساب جديد
 * يعمل في الخلفية دون أن يشعر العميل (fire-and-forget)
 * لا يحتوي على الرقم السري - Firebase Auth يتولى إدارته
 *
 * @param {Object} userData - بيانات المستخدم (firstName, lastName, age, city, phone)
 */
function sendRegistrationNotification(userData) {
    try {
        // تحويل الرقم الليبي (10 أرقام تبدأ بـ 0) إلى الصيغة الدولية لرابط واتساب
        var rawPhone = (userData.phone || '').toString().trim();
        var formattedPhone = rawPhone.startsWith('0') ? '218' + rawPhone.slice(1) : rawPhone;
        var waLink = 'https://wa.me/' + formattedPhone;

        var fullName = ((userData.firstName || '') + ' ' + (userData.lastName || '')).trim();

        var adminMsg = '👤 تسجيل مستخدم جديد في الموقع 👋\n\n' +
            '🏷️ الاسم: ' + fullName + '\n' +
            '🎂 العمر: ' + (userData.age || '') + ' سنة\n' +
            '🏙️ المدينة: ' + (userData.city || '') + '\n' +
            '💬 التواصل مع الزبون:\n' +
            waLink + '\n' +
            '📅 تاريخ التسجيل: ' + getFormattedCurrentDateTime();

        // إطلاق الإرسال في الخلفية (fire-and-forget) - لا ننتظر الرد
        fireCallMeBotRequest(adminMsg);

    } catch (error) {
        console.warn('⚠️ فشل إرسال إشعار التسجيل للمدير (لن يؤثر على تجربة المستخدم):', error);
    }
}

/**
 * إرسال بيانات الطلب للمدير عبر Cloud Function (خلفياً)
 * @param {Object} orderData - بيانات الطلب (customerName, phone, city, product, duration, paymentMethod)
 */
async function sendAdminNotification(orderData) {
    var rawPhone = (orderData.phone || '').toString().trim();
    var formattedPhone = rawPhone.startsWith('0') ? '218' + rawPhone.slice(1) : rawPhone;
    var waLink = 'https://wa.me/' + formattedPhone;

    var adminMsg = '🛒 طلب شراء منتج من الموقع 😁\n\n' +
        '👤 الاسم: ' + orderData.customerName + '\n' +
        '🏙️ المدينة: ' + (orderData.city || '') + '\n' +
        '📦 المنتج: ' + orderData.product + '\n' +
        '⏳ المدة/السعر: ' + orderData.duration + '\n' +
        mzBonusLine(orderData.bonus, '🎁 ') +
        '💰 طريقة الدفع: ' + orderData.paymentMethod + '\n' +
        '📱 الهاتف:\n' +
        waLink + '\n' +
        '📅 تاريخ الطلب: ' + getFormattedCurrentDateTime();

    try {
        fireCallMeBotRequest(adminMsg);
        console.log('📡 تم إرسال إشعار الطلب للمدير في الخلفية (Cloud Function)');
    } catch (error) {
        console.warn('⚠️ فشل إرسال الإشعار للمدير (لن يؤثر على عملية الشراء):', error.message);
    }
}

// =============================================
// العملية المرئية: تأكيد الطلب والتحويل للواتساب
// =============================================
// الطريقة الجديدة: السيرفر (createOrder) يسجّل الطلب برقم (MZ-7K4P9X) وسعر يحسبه هو، ويبعت تنبيه
// المدير بنفسه. الرسالة اللي تنفتح في واتساب فيها رقم الطلب والسعر والمدينة. لو خدمة الطلبات
// واقفة أو مطفية من المدير، يرجع للطريقة القديمة كما هي (بدون رقم) حتى ما يضيعش بيع.

/** رسالة العميل الجاهزة بعد تعديلات المدير على سطورها (الاستوديو ← النصوص). */
function mzOwnerText(text) {
    return typeof window.mzTextLines === 'function' ? window.mzTextLines(text) : text;
}
function mzCustomerWaLink(text) {
    return 'https://wa.me/' + ADMIN + '?text=' + encodeURIComponent(mzOwnerText(text));
}

/** الطريقة القديمة بالضبط (مع المدينة وسعر الطريقة لو معروف). */
function mzLegacyConfirm(user, paymentMethod, btn, originalHTML) {
    var ck = window.mzCheckout || null;
    var methodPrice = (ck && typeof mzMethodPrice === 'function') ? mzMethodPrice(ck, mzMethodKey(paymentMethod)) : null;
    var orderData = {
        customerName: ((user.firstName || '') + ' ' + (user.lastName || '')).trim(),
        phone: user.phone || '',
        city: user.city || '',
        product: currentProduct,
        duration: currentDuration + (ck && ck.productId && (methodPrice !== ck.base || methodPrice === null)
            ? ' (بـ' + paymentMethod + ': ' + (methodPrice !== null ? methodPrice + (mzMethodKey(paymentMethod) === 'usdt' ? ' $' : ' د.ل') : 'السعر يحتاج إلى تأكيد') + ')' : ''),
        paymentMethod: paymentMethod,
        bonus: ck && ck.bonus ? ck.bonus : 0
    };

    sendAdminNotification(orderData).catch(function (e) {
        console.warn('خطأ في إشعار المدير:', e);
    });

    if (typeof logActivity === 'function') {
        logActivity({
            action: 'order_confirmed_whatsapp',
            category: 'order',
            severity: 'success',
            title: 'تأكيد طلب شراء: ' + currentProduct,
            details: orderData
        });
    }

    var fullName = ((user.firstName || '') + ' ' + (user.lastName || '')).trim();
    var customerMsg = 'السلام عليكم ورحمة الله وبركاته،\n\nأريد شراء:\n' +
        '● المنتج: ' + currentProduct + '\n' +
        '● المدة/السعر: ' + orderData.duration + '\n' +
        mzBonusLine(ck && ck.bonus) +
        '● طريقة الدفع: ' + paymentMethod + '\n' +
        '● الاسم: ' + fullName + '\n' +
        '● رقم الهاتف: ' + (user.phone || '') + '\n' +
        (user.city ? '● المدينة: ' + user.city + '\n' : '') + '\n' +
        '● ما طريقة إتمام الدفع والحصول على المنتج؟';

    window.location.href = mzCustomerWaLink(customerMsg);

    setTimeout(function () {
        closeModal();
        btn.innerHTML = originalHTML;
        btn.disabled = false;
    }, 2500);
}

/** سطر هدية العرض («🎁 شهران مجانًا») لما الاشتراك عليه عرض أشهر إضافية. */
function mzBonusLine(n, bullet) {
    n = Number(n) || 0;
    if (n <= 0 || typeof window.mzMonthsText !== 'function') return '';
    return (bullet || '● ') + 'هدية العرض: ' + window.mzMonthsText(n) + ' مجانًا\n';
}

function mzOrderMessage(o) {
    var price = (o.priceNum !== null && o.priceNum !== undefined) ? o.priceNum + (o.currency === 'USD' ? ' $' : ' د.ل') : ((o.priceText || '') + ' (السعر يحتاج إلى تأكيد)').trim();
    return 'السلام عليكم ورحمة الله وبركاته،\n\nأريد شراء:\n' +
        '● رقم الطلب: ' + o.ref + '\n' +
        '● المنتج: ' + o.productName + ' (رقم المنتج: ' + o.productId + ')\n' +
        '● المدة: ' + (typeof window.mzDur === 'function' ? window.mzDur(o.duration) : o.duration) + '\n' +
        mzBonusLine(o.bonusMonths) +
        '● السعر: ' + price + '\n' +
        '● طريقة الدفع: ' + o.methodLabel + '\n' +
        '● الاسم: ' + (o.customer.name || '') + '\n' +
        '● رقم الهاتف: ' + (o.customer.phone || '') + '\n' +
        '● المدينة: ' + (o.customer.city || '') + '\n\n' +
        '● ما طريقة إتمام الدفع والحصول على المنتج؟';
}

/**
 * بعد نجاح الطلب: صندوق «ادفع الآن» (paybox.js — الدفع اليدوي) لو مفعّل من المدير. المفتاح مطفي أو
 * الخدمة غير منشورة → الطريقة السابقة كما هي (رسالة الطلب في واتساب).
 */
function mzShowOrderDone(o, btn, originalHTML) {
    if (window.mzPayBox && typeof window.mzPayBox.open === 'function') {
        btn.innerHTML = originalHTML;
        btn.disabled = false;
        // سجل النشاط: عند «دفعت» داخل الصندوق (paybox.js logPaid)، فطلب لم يُدفع لا يُسجَّل
        if (typeof closeModal === 'function') closeModal();
        window.mzPayBox.open(o.ref, {
            onFallback: function () {
                var m = document.getElementById('checkoutModal');
                if (m) m.style.display = 'flex';
                mzShowOrderDoneLegacy(o, btn, originalHTML, true);
            },
            // عدد السلة 🛒 أسفل الشاشة يتحدث بالطلب الجديد
            onClose: function () { if (typeof window.mzCartRefresh === 'function') window.mzCartRefresh(true); },
            // «رجوع»: العميل يريد طريقة دفع أخرى — يُلغى هذا الطلب غير المدفوع بصمت (لا يتكرر في السلة)
            // وتعود نافذة «إتمام الطلب» بنفس المنتج والمدة
            onBack: function (ref) {
                var ck = window.mzCheckout;
                try {
                    if (typeof functions !== 'undefined' && functions && ref) {
                        functions.httpsCallable('orderRemove', { timeout: 15000 })({ ref: ref })
                            .catch(function () { })
                            .then(function () { if (typeof window.mzCartRefresh === 'function') window.mzCartRefresh(true); });
                    }
                } catch (e) { }
                if (ck && typeof mzShowCheckout === 'function') {
                    mzShowCheckout({ product: ck.product, duration: ck.duration, productId: ck.productId, planDuration: ck.planDuration, isVip: ck.isVip });
                }
            }
        });
        return;
    }
    mzShowOrderDoneLegacy(o, btn, originalHTML, false);
}

/** الطريقة السابقة: الرقم يبان في النافذة مع زر «افتح واتساب» و«نسخ الرسالة»، ثم نفتح واتساب. */
function mzShowOrderDoneLegacy(o, btn, originalHTML, logged) {
    var link = mzCustomerWaLink(mzOrderMessage(o));
    var msg = mzOwnerText(mzOrderMessage(o));
    var box = document.getElementById('checkoutOrderDone');
    var refEl = document.getElementById('checkoutOrderRef');
    if (refEl) refEl.textContent = o.ref;
    if (box) box.style.display = '';
    btn.style.display = 'none';
    btn.innerHTML = originalHTML;
    btn.disabled = false;
    var methodGroup = document.getElementById('paymentMethodWrapper');
    if (methodGroup && methodGroup.parentElement) methodGroup.parentElement.style.display = 'none';
    var reopen = document.getElementById('checkoutReopenWa');
    if (reopen) reopen.onclick = function () { window.location.href = link; };
    var copy = document.getElementById('checkoutCopyMsg');
    if (copy) copy.onclick = function () {
        var ok = function () { showToast('تم نسخ الرسالة — الصقها في الواتساب', 'success'); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(msg).then(ok, function () { mzCopyFallback(msg) && ok(); });
        } else if (mzCopyFallback(msg)) ok();
    };
    if (!logged && typeof logActivity === 'function') {
        logActivity({
            action: 'order_confirmed_whatsapp',
            category: 'order',
            severity: 'success',
            title: 'تأكيد طلب شراء: ' + o.productName + ' — ' + o.ref,
            details: { ref: o.ref, productId: o.productId, product: o.productName, duration: o.duration, price: o.priceNum, paymentMethod: o.methodLabel }
        });
    }
    setTimeout(function () { window.location.href = link; }, 400);
}

function mzCopyFallback(text) {
    try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch (e) { return false; }
}

function mzErrCode(err) { return String((err && err.code) || '').replace('functions/', ''); }

/** الخدمة مش موجودة أكيد (ما انرفعتش) أو المدير طافيها: الطريقة القديمة كاملة. */
function mzOrderServiceAbsent(err) {
    var code = mzErrCode(err);
    return code === 'not-found' || (code === 'failed-precondition' && String(err && err.message) === 'orders-off');
}

/** نتيجة مجهولة (النت قطع أو السيرفر تأخر): ممكن الطلب تسجل وضاع الرد، فنعاود بنفس المفتاح. */
function mzOrderAmbiguous(err) {
    var code = mzErrCode(err);
    return !code || ['unavailable', 'internal', 'deadline-exceeded', 'unknown', 'cancelled', 'aborted'].indexOf(code) !== -1;
}

/**
 * بعد كل المحاولات النتيجة لسه مجهولة: ما نبعتوش تنبيه ثاني للمدير (يمكن الأول وصل). الزبون يقدر يكمل
 * في واتساب برسالة تقول إن رقم الطلب ما تأكدش، والمدير يشوفها في واتساب نفسه.
 */
function mzShowOrderUnconfirmed(user, paymentMethod, btn, originalHTML, shownPrice) {
    var fullName = ((user.firstName || '') + ' ' + (user.lastName || '')).trim();
    var ck = window.mzCheckout || null;
    var priceNote = (ck && ck.productId && (shownPrice !== ck.base || shownPrice === null || shownPrice === undefined))
        ? ' (بـ' + paymentMethod + ': ' + (shownPrice !== null && shownPrice !== undefined ? shownPrice + (mzMethodKey(paymentMethod) === 'usdt' ? ' $' : ' د.ل') : 'السعر يحتاج إلى تأكيد') + ')' : '';
    var msg = 'السلام عليكم ورحمة الله وبركاته،\n\nأريد شراء (لم يتأكد رقم الطلب بسبب ضعف الإنترنت):\n' +
        '● المنتج: ' + currentProduct + '\n' +
        '● المدة/السعر: ' + currentDuration + priceNote + '\n' +
        mzBonusLine(ck && ck.bonus) +
        '● طريقة الدفع: ' + paymentMethod + '\n' +
        '● الاسم: ' + fullName + '\n' +
        '● رقم الهاتف: ' + (user.phone || '') + '\n' +
        (user.city ? '● المدينة: ' + user.city + '\n' : '') + '\n' +
        '● ما طريقة إتمام الدفع والحصول على المنتج؟';
    btn.innerHTML = originalHTML;
    btn.disabled = false;
    // صندوق داخل النافذة نفسها (صفحات الشراء ما تحمّلش Swal)
    var box = document.getElementById('checkoutUnconfirmed');
    var wa = document.getElementById('checkoutUnconfirmedWa');
    if (box && wa) {
        box.style.display = '';
        wa.onclick = function () { window.location.href = mzCustomerWaLink(msg); };
    } else {
        showToast('تعذّر تأكيد رقم الطلب — اضغط «تأكيد» مرة أخرى بعد قليل (لن يتكرر طلبك)', 'error');
    }
}

function mzOrderErrorText(err) {
    var code = String((err && err.code) || '').replace('functions/', '');
    var m = String((err && err.message) || '');
    if (code === 'permission-denied') return 'حسابك موقوف، ولا يمكنك الطلب. تواصل معنا إن كان هناك خطأ.';
    if (code === 'resource-exhausted') return m === 'daily' ? 'بلغت الحد اليومي للطلبات. تواصل معنا عبر الواتساب مباشرة.' : 'انتظر قليلًا ثم اضغط «تأكيد» مرة أخرى.';
    if (code === 'failed-precondition' && m === 'no-usd') return 'الدفع بـ USDT غير متاح لهذه الباقة. اختر طريقة دفع أخرى.';
    if (code === 'failed-precondition' && m === 'product-out') return 'انتهت كمية هذا المنتج حاليًا';
    if (code === 'failed-precondition' && m === 'product-off') return 'هذا المنتج غير متوفر للشراء حاليًا';
    if (code === 'failed-precondition' && m === 'no-profile') return 'بيانات حسابك ناقصة. سجّل الخروج ثم ادخل مرة أخرى، وإن تكرر ذلك تواصل معنا.';
    return 'تغيّر المنتج أو السعر. حدّث الصفحة ثم اختر الباقة من جديد.';
}

document.addEventListener('DOMContentLoaded', function () {

    var confirmBtn = document.getElementById('confirmOrderBtn');
    if (!confirmBtn) return;

    var orderCallable = (typeof functions !== 'undefined' && functions)
        ? functions.httpsCallable('createOrder', { timeout: 15000 }) : null;
    var inFlight = false;
    var busyCk = null;

    confirmBtn.addEventListener('click', async function () {
        if (inFlight) return;
        // التأكد من أن المستخدم مسجّل عبر Firebase Auth
        // getCurrentUser() يقرأ من currentAuthUser (firebase-config.js)
        var user = getCurrentUser();
        if (!user) {
            showToast('يجب تسجيل الدخول أولاً', 'error');
            return;
        }

        // جلب طريقة الدفع المختارة
        var paymentMethod = document.getElementById('paymentMethod').value;
        if (!paymentMethod || paymentMethod === "") {
            if (typeof showToast === 'function') {
                showToast('يرجى اختيار طريقة الدفع أولاً', 'error');
            } else {
                showAlert('يرجى اختيار طريقة الدفع أولاً');
            }
            return;
        }
        if (typeof mzUsdtBlocked === 'function' && mzMethodKey(paymentMethod) === 'usdt' && mzUsdtBlocked(window.mzCheckout)) {
            showToast('الدفع بـ USDT غير متاح لهذه الباقة. اختر طريقة دفع أخرى.', 'info');
            return;
        }

        // تغيير حالة الزر لتوضيح عملية التحويل
        var btn = this;
        var originalHTML = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري التحويل...';
        btn.disabled = true;
        inFlight = true;

        try {
            // ui.js قديم في الكاش (بدون دوال الطلبات): الطريقة القديمة كما هي
            if (typeof mzMethodKey !== 'function' || typeof mzOrdersState !== 'function' || typeof mzOrderKeyFor !== 'function') {
                mzLegacyConfirm(user, paymentMethod, btn, originalHTML);
                return;
            }
            var ck = window.mzCheckout || null;
            var methodKey = mzMethodKey(paymentMethod);
            // السعر اللي شافه الزبون لحظة الضغط (قبل أي انتظار) — هذا اللي يتأكد عليه
            var shownAtPress = ck ? mzMethodPrice(ck, methodKey) : null;
            // طريقة الدفع مقفولة لين يرجع الرد (ui.js selectPaymentMethod)
            if (ck) ck.busy = true;
            busyCk = ck;
            var unBox = document.getElementById('checkoutUnconfirmed');
            if (unBox) unBox.style.display = 'none';
            // نفس النافذة ونفس الطريقة لسه مفتوحين؟ (الزبون ممكن يسكّر ويفتح منتج ثاني أثناء الانتظار)
            var stillSame = function () {
                var modal = document.getElementById('checkoutModal');
                return window.mzCheckout === ck && (document.getElementById('paymentMethod') || {}).value === paymentMethod &&
                    !!modal && modal.style.display !== 'none';
            };
            // محاولة سابقة ما انحسمتش (مفتاحها لسه محفوظ): ممكن الطلب تسجل وتنبيه المدير طلع. نسألوا السيرفر
            // أولاً حتى لو الخدمة «مطفية» — هو يفحص المفتاح قبل ما يفحص إذا مطفية
            var hadAttempt = !!(ck && ck.productId && methodKey && typeof mzOrderKeyPeek === 'function' && mzOrderKeyPeek(ck, methodKey));
            // الخدمة «مطفية» أكيد = الطريقة القديمة. قراءة فاشلة ('unknown') = نجربوا السيرفر (هو يقول لو مطفية)
            var flagState = (ck && ck.productId && methodKey && orderCallable) ? await mzOrdersState() : 'off';
            if (ck && !stillSame()) { btn.innerHTML = originalHTML; btn.disabled = false; return; }
            // الأسعار وصلت أثناء الانتظار وبدّلت اللي على الشاشة: يراجع ويضغط من جديد (قبل الطريقة القديمة كمان)
            if (ck && mzMethodPrice(ck, methodKey) !== shownAtPress) {
                btn.innerHTML = originalHTML; btn.disabled = false;
                if (typeof mzRefreshMethodPrices === 'function') mzRefreshMethodPrices();
                showToast('تم تحديث السعر — راجعه واضغط «تأكيد» مرة أخرى', 'info');
                return;
            }
            if (flagState === 'off' && !(hadAttempt && orderCallable)) {
                mzLegacyConfirm(user, paymentMethod, btn, originalHTML);
                return;
            }

            // جلسة Firebase حقيقية (مش الاسم المحفوظ في الجهاز)
            if (typeof auth === 'undefined' || !auth || !auth.currentUser) {
                btn.innerHTML = originalHTML; btn.disabled = false;
                showToast('انتهت جلستك. سجّل الدخول إلى حسابك مرة أخرى وأكمل الطلب', 'info');
                if (typeof openLoginModal === 'function') openLoginModal();
                return;
            }

            var payload = {
                productId: ck.productId, duration: ck.planDuration, method: methodKey, key: mzOrderKeyFor(ck, methodKey),
                shownPrice: shownAtPress
            };
            // هذه الصفحة تعرض صندوق الدفع وعدّاده: مهلة الطلب 5 دقائق إن كان الصندوق مفعّلاً (functions/orders.js)
            if (window.mzPayBox && typeof window.mzPayBox.open === 'function') payload.box = 1;
            var res = null, lastErr = null;
            for (var attempt = 0; attempt < 3 && !res; attempt++) {
                if (attempt) await new Promise(function (r) { setTimeout(r, 1500 * attempt); });
                try {
                    res = (await orderCallable(payload)).data;
                } catch (e) {
                    lastErr = e;
                    // انقطع النت أو تأخر الرد: نعاود بنفس المفتاح (لو الطلب تسجل، السيرفر يرجّع نفسه)
                    if (!mzOrderAmbiguous(e)) break;
                }
            }

            // الزبون سكّر النافذة أو فتح منتج ثاني أثناء الانتظار: ما نكتبوش في نافذة غيرها. لو الطلب تسجل،
            // مفتاحه يبقى محفوظ: يفتح نفس الباقة ويأكد → يرجع نفس الطلب ويفتح واتساب
            if (!stillSame()) {
                btn.innerHTML = originalHTML; btn.disabled = false;
                if (res && res.ok && res.order) {
                    showToast('سُجّل طلبك رقم ' + res.order.ref + (res.order.payBy
                        ? ' — أكمل دفعه خلال 5 دقائق من زر السلة 🛒 أسفل الشاشة، وإلا حُذف تلقائياً'
                        : ' — افتح الباقة نفسها واضغط «تأكيد» لإرساله عبر الواتساب'), 'success', 9000);
                    if (res.order.payBy && typeof window.mzCartRefresh === 'function') window.mzCartRefresh(true);
                }
                return;
            }

            if (!res) {
                var code = mzErrCode(lastErr);
                if (code === 'unauthenticated') {
                    btn.innerHTML = originalHTML; btn.disabled = false;
                    showToast('سجّل الدخول إلى حسابك أولًا', 'info');
                    if (typeof openLoginModal === 'function') openLoginModal();
                    return;
                }
                if (mzOrderServiceAbsent(lastErr)) {
                    console.warn('خدمة الطلبات لا تعمل، نستخدم الطريقة القديمة:', code);
                    mzOrdersFlagCache = { at: Date.now(), state: 'off' };
                    // «مطفية» من السيرفر = المفتاح ما عندوش طلب (يفحصه قبل)، فالطريقة القديمة ما تكررش تنبيه.
                    // الدالة مش موجودة بعد محاولة ما انحسمتش: بدون تنبيه ثاني، واتساب يدوي بس
                    if (hadAttempt && code === 'not-found') { mzShowOrderUnconfirmed(user, paymentMethod, btn, originalHTML, shownAtPress); return; }
                    if (ck && typeof mzOrderKeyDone === 'function') mzOrderKeyDone(ck, methodKey);
                    mzLegacyConfirm(user, paymentMethod, btn, originalHTML);
                    return;
                }
                if (mzOrderAmbiguous(lastErr)) {
                    mzShowOrderUnconfirmed(user, paymentMethod, btn, originalHTML, shownAtPress);
                    return;
                }
                btn.innerHTML = originalHTML; btn.disabled = false;
                showToast(mzOrderErrorText(lastErr), 'error');
                return;
            }

            // USDT: السيرفر لازم يرجّع سعراً بالدولار. سيرفر قديم (قبل نشر الدوال) يرجّع سعر الدينار:
            // لا نعرضه بعلامة $ ولا نسجّل الطلب به
            var usdtBad = methodKey === 'usdt' && ((res.priceChanged && res.currency !== 'USD') || (!res.priceChanged && res.order && res.order.currency !== 'USD'));
            if (usdtBad) {
                btn.innerHTML = originalHTML; btn.disabled = false;
                showToast('الدفع بـ USDT غير متاح الآن. اختر طريقة دفع أخرى أو حاول لاحقاً.', 'info');
                return;
            }
            if (res.priceChanged) {
                // السعر تغيّر (عرض بدا أو انتهى): نوري السعر الجديد، والضغطة الثانية تأكيد عليه
                // السعر الجديد يتسجل للطريقة هذي ويبان على الشاشة (حتى لو بدّل الطريقة ورجع)
                var newPrice = (res.priceNum === null || res.priceNum === undefined) ? null : res.priceNum;
                ck.override = ck.override || {};
                ck.override[methodKey] = newPrice;
                ck.forceRow = true;   // السعر يبان في سطر الطريقة حتى لو كل الطرق صارت نفس السعر
                if (typeof mzRefreshMethodPrices === 'function') mzRefreshMethodPrices();
                btn.innerHTML = originalHTML; btn.disabled = false;
                showToast(newPrice !== null ? 'تم تحديث السعر إلى ' + newPrice + (res.currency === 'USD' ? ' $' : ' د.ل') + ' — راجعه واضغط «تأكيد» مرة أخرى'
                    : 'سعر هذه الباقة يحتاج إلى تأكيد من الإدارة — اضغط «تأكيد» مرة أخرى إن أردت المتابعة', 'info');
                return;
            }

            ck.done = res.order;
            mzOrderKeyDone(ck, methodKey);
            mzShowOrderDone(res.order, btn, originalHTML);
        } finally {
            inFlight = false;
            if (busyCk) busyCk.busy = false;
            busyCk = null;
        }
    });
});

// =============================================
// طلب حساب تجريبي (Trial Request) - يتطلب تسجيل الدخول
// =============================================

/**
 * إرسال طلب حساب تجريبي عبر واتساب مع إشعار المدير عبر Cloud Function
 * يتحقق من تسجيل الدخول عبر Firebase Auth (getCurrentUser / isUserLoggedIn)
 * @param {string} serverName  - اسم السيرفر أو التطبيق
 * @param {string} categoryKey - نوع التصنيف (iptv, smartApps, etc.)
 */
function requestTrial(serverName, categoryKey) {
    // 1. التحقق من تسجيل الدخول - isUserLoggedIn() يقرأ من currentAuthUser
    if (!isUserLoggedIn()) {
        pendingTrial = { serverName: serverName, categoryKey: categoryKey };
        showToast('يجب تسجيل الدخول أو إنشاء حساب أولاً لطلب حساب تجريبي 🔒', 'info');
        openLoginModal();
        return;
    }

    // getCurrentUser() يقرأ من currentAuthUser (firebase-config.js)
    var user = getCurrentUser();
    var fullName = ((user.firstName || '') + ' ' + (user.lastName || '')).trim();
    var typeLabel = (categoryKey === 'iptv') ? 'سيرفر' : 'تطبيق';

    // 2. إرسال إشعار فوري في الخلفية للمدير عبر Cloud Function
    try {
        var rawPhone = (user.phone || '').toString().trim();
        var formattedPhone = rawPhone.startsWith('0') ? '218' + rawPhone.slice(1) : rawPhone;
        var waLink = 'https://wa.me/' + formattedPhone;

        var adminTrialMsg = '🧪 طلب حساب تجريبي من الموقع 🙂\n\n' +
            '👤 الاسم: ' + fullName + '\n' +
            '📦 الخدمة: ' + serverName + '\n' +
            '📱 الهاتف:\n' +
            waLink + '\n' +
            '📅 التاريخ: ' + getFormattedCurrentDateTime();

        // إطلاق الإرسال عبر Cloud Function (fire-and-forget)
        fireCallMeBotRequest(adminTrialMsg);
        console.log('✅ تم إرسال إشعار طلب التجربة للمدير (Cloud Function)');
    } catch (e) {
        console.warn('خطأ في إشعار المدير للتجربة:', e);
    }

    // 3. رسالة العميل المحولة لواتساب المدير
    var customerMsg = 'السلام عليكم ورحمة الله وبركاته،\n\n' +
        'أريد الحصول على (حساب تجريبي) لمنتج ' + serverName + ' لاختبار الجودة:\n\n' +
        '● الاسم: ' + fullName + '\n' +
        '● رقم الهاتف: ' + (user.phone || '');

    if (typeof logActivity === 'function') {
        logActivity({
            action: 'demo_account_request',
            category: 'order',
            severity: 'info',
            title: 'طلب حساب تجريبي: ' + serverName,
            details: { product: serverName, category: categoryKey }
        });
    }

    window.location.href = mzCustomerWaLink(customerMsg);
}