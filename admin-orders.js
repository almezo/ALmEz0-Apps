/**
 * لوحة المدير ← قسم «طلبات الموقع» (#mzoDock، panel-sections.js). صفحة بلا القسم: زر ونافذة كما كانت.
 *
 * - مفتاح تشغيل/إيقاف نظام الطلبات (systemSettings/orders.enabled). مطفي = الموقع يرجع للطريقة القديمة.
 * - قائمة الطلبات (30 في الصفحة + «المزيد»)، بحث برقم الطلب، تغيير الحالة (جديد / مدفوع / تم / ملغي) مع
 *   ملاحظة. الطلب المربوط بمبيعة يبقى «تم» (يرجع وحده لو تنحذف المبيعة)، وتفاصيل المبيعة تنقرا وقت العرض.
 * - مهلة الدفع 5 دقائق (payBy، طلب المالك 2026-12-25): طلب لم يُدفع يختفي من القائمة حين تنتهي، ويحذفه السيرفر.
 * - ربط يدوي لمبيعة مسجلة بدون رقم (من نسخة قديمة مثلاً) عن طريق السيرفر (adminLinkOrderSale).
 * - سعر كل طريقة دفع لكل منتج ومدة: المدير يكتب السعر النهائي، ويتحفظ كفرق عن السعر الأساسي
 *   (product_pricing/{رقم المنتج}.deltas)، فلو تغيّر السعر الأساسي أو بدا عرض، كل الطرق تتحرك معاه.
 */
(function () {
    'use strict';
    if (typeof db === 'undefined' || !db) return;

    var METHODS = [
        { key: 'cards', label: 'تحويل رصيد / كروت' },
        { key: 'sadad', label: 'سداد' },
        { key: 'onepay', label: 'وان باي' },
        { key: 'lypay', label: 'لي باي' }
        // USDT له جدول خاص بالدولار (تبويب «أسعار USDT بالدولار») — لا فرق بالدينار
    ];
    var STATUS = {
        new: { label: 'جديد', cls: 'st-new' },
        paid: { label: 'مدفوع', cls: 'st-paid' },
        done: { label: 'تم', cls: 'st-done' },
        cancelled: { label: 'ملغى', cls: 'st-cancel' }
    };
    var PAGE = 30;
    var state = { orders: [], last: null, more: false, loading: false, filter: '' };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function toast(msg, type) {
        if (typeof showToast === 'function') showToast(msg, type || 'info');
        else alert(msg);
    }
    function libyaTime(ms) {
        if (!ms) return '';
        var d = new Date(ms + 2 * 3600 * 1000);
        var p = function (n) { return String(n).padStart(2, '0'); };
        return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
    }
    function waLink(phone) {
        var raw = String(phone || '').trim();
        return 'https://wa.me/' + (raw.charAt(0) === '0' ? '218' + raw.slice(1) : raw);
    }
    function uid() { return auth && auth.currentUser ? auth.currentUser.uid : ''; }
    function FV() { return firebase.firestore.FieldValue; }

    // ------------------------------------------------------------------ الواجهة

    var SEC = 'orders';
    function dock() { return document.getElementById('mzoDock'); }

    function ensureModal() {
        if (document.getElementById('mzOrdersModal')) return;
        var host = dock();
        var inner =
            '    <div class="staff-rules-tabs-nav">' +
            '      <button type="button" class="staff-rules-tab-btn active" data-mzo-tab="list"><i class="fas fa-list"></i> الطلبات</button>' +
            '      <button type="button" class="staff-rules-tab-btn" data-mzo-tab="prices"><i class="fas fa-tags"></i> سعر كل طريقة دفع</button>' +
            '      <button type="button" class="staff-rules-tab-btn" data-mzo-tab="usd"><i class="fas fa-dollar-sign"></i> أسعار USDT بالدولار</button>' +
            '    </div>' +
            '    <div class="mzo-body">' +
            '      <div class="mzo-pane" data-mzo-pane="list">' +
            '        <div class="mzo-flag" id="mzoFlag"></div>' +
            '        <div class="mzo-alerts" id="mzoAlerts" hidden></div>' +
            '        <div class="mzo-tools">' +
            '          <input type="text" id="mzoSearch" class="staff-input" dir="ltr" placeholder="رقم الطلب: MZ-7K4P9X" maxlength="14">' +
            '          <button type="button" class="mzo-btn" id="mzoSearchBtn"><i class="fas fa-search"></i> بحث</button>' +
            '          <select id="mzoFilter" class="staff-input" title="الحالة">' +
            '            <option value="">كل الحالات</option><option value="new">جديد</option><option value="paid">مدفوع</option>' +
            '            <option value="done">تم</option><option value="cancelled">ملغى</option>' +
            '          </select>' +
            '          <button type="button" class="mzo-btn ghost" id="mzoReload"><i class="fas fa-sync"></i> تحديث</button>' +
            '        </div>' +
            '        <div id="mzoList" class="mzo-list"></div>' +
            '        <button type="button" class="mzo-btn ghost mzo-more" id="mzoMore" hidden>المزيد</button>' +
            '      </div>' +
            '      <div class="mzo-pane" data-mzo-pane="prices" hidden>' +
            '        <p class="mzo-help">اختر المنتج، واكتب سعر كل طريقة دفع. الخانة الفارغة = السعر الأساسي نفسه. يُحفظ السعر فرقاً عن الأساسي، فإن غيّرت السعر الأساسي أو أضفت عرضاً من الاستوديو تغيّرت أسعار الطرق معه بالفرق نفسه.</p>' +
            '        <select id="mzoProduct" class="staff-input" title="المنتج"></select>' +
            '        <div id="mzoPriceTable"></div>' +
            '        <button type="button" class="mzo-btn" id="mzoPriceSave" hidden><i class="fas fa-save"></i> حفظ أسعار الطرق</button>' +
            '      </div>' +
            '      <div class="mzo-pane" data-mzo-pane="usd" hidden>' +
            '        <p class="mzo-help">سعر الدفع بـ USDT بالدولار، مستقل عن سعر الدينار. التخفيضات بالنسبة من الاستوديو لا تغيّره، وعروض «الأشهر الإضافية» تبقى كما هي. الخانة الفارغة = USDT غير متاح لهذه المدة.</p>' +
            '        <div id="mzoUsdBox"></div>' +
            '        <button type="button" class="mzo-btn" id="mzoUsdSave" hidden><i class="fas fa-save"></i> حفظ أسعار الدولار</button>' +
            '      </div>' +
            '    </div>';
        var html = host
            ? '<div id="mzOrdersModal" class="mzo-docked"><h3 class="mzs-title"><i class="fas fa-receipt"></i> طلبات الموقع</h3>' + inner + '</div>'
            : '<div id="mzOrdersModal" class="modal">' +
            '  <div class="modal-content staff-rules-modal-content mzo-modal">' +
            '    <div class="modal-header staff-rules-modal-header">' +
            '      <h2 class="staff-rules-modal-title"><i class="fas fa-receipt icon-sky"></i> طلبات الموقع</h2>' +
            '      <span class="close-modal edit-balances-modal-close" id="mzoClose">&times;</span>' +
            '    </div>' + inner +
            '  </div>' +
            '</div>';
        var wrap = document.createElement('div');
        wrap.innerHTML = html;
        (host || document.body).appendChild(wrap.firstChild);
        var modal = document.getElementById('mzOrdersModal');
        if (!host) {
            document.getElementById('mzoClose').addEventListener('click', close);
            modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
        }
        modal.querySelectorAll('[data-mzo-tab]').forEach(function (b) {
            b.addEventListener('click', function () { switchTab(b.getAttribute('data-mzo-tab')); });
        });
        document.getElementById('mzoSearchBtn').addEventListener('click', search);
        document.getElementById('mzoSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') search(); });
        document.getElementById('mzoReload').addEventListener('click', function () { loadOrders(true); });
        document.getElementById('mzoMore').addEventListener('click', function () { loadOrders(false); });
        document.getElementById('mzoFilter').addEventListener('change', function () { state.filter = this.value; renderList(); });
        document.getElementById('mzoProduct').addEventListener('change', renderPriceTable);
        document.getElementById('mzoPriceSave').addEventListener('click', savePrices);
        document.getElementById('mzoUsdSave').addEventListener('click', saveUsd);
        document.getElementById('mzoList').addEventListener('click', onListClick);
        // أسعار كُتبت ولم تُحفظ بعد: التنقل بين التبويبات لا يعيد رسم جدولها
        document.getElementById('mzoPriceTable').addEventListener('input', function () { dirty.prices = true; });
        document.getElementById('mzoUsdBox').addEventListener('input', function () { dirty.usd = true; });
    }
    var dirty = { prices: false, usd: false };

    // سعر كل طريقة دفع للمالك بس (طلبه 2026-12-22، نفس قواعد Firestore)؛ بقية المدراء يشوفوا الطلبات بس
    function isOwner() { return !!(window.ADMIN_UID && uid() === window.ADMIN_UID); }

    function switchTab(tab) {
        var modal = document.getElementById('mzOrdersModal');
        if ((tab === 'prices' || tab === 'usd') && !isOwner()) tab = 'list';
        var priceTab = modal.querySelector('[data-mzo-tab="prices"]');
        if (priceTab) priceTab.hidden = !isOwner();
        var usdTab = modal.querySelector('[data-mzo-tab="usd"]');
        if (usdTab) usdTab.hidden = !isOwner();
        if (tab === 'usd' && !dirty.usd) renderUsd();
        modal.querySelectorAll('[data-mzo-tab]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mzo-tab') === tab); });
        modal.querySelectorAll('[data-mzo-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-mzo-pane') !== tab; });
        if (tab === 'prices' && !dirty.prices) fillProducts();
    }

    /**
     * ظهر قسم «طلبات الموقع»: أول مرة نحمّل كل شيء، وبعدها تتجدد القائمة إن مضت دقيقة على تحميلها
     * (إلا إن كان المدير قد بحث عن طلب بعينه). تبويبا الأسعار لا يُلمسان: قد يكون فيهما ما لم يُحفظ.
     */
    var shownAt = 0;
    function show() {
        ensureModal();
        var first = !shownAt;
        if (first) switchTab('list');
        if (first || (Date.now() - shownAt > 60000 && !document.getElementById('mzoSearch').value.trim())) {
            shownAt = Date.now();
            loadFlag();
            loadAlerts();
            loadOrders(true);
        } else startTick();         // العدّاد يتوقف حين يختفي القسم
    }

    function open() {
        if (dock()) { if (window.mzSections) window.mzSections.open(SEC); show(); return; }
        ensureModal();
        document.getElementById('mzOrdersModal').style.display = 'flex';
        switchTab('list');
        loadFlag();
        loadAlerts();
        loadOrders(true);
    }
    function close() {
        var m = document.getElementById('mzOrdersModal');
        if (m && !dock()) m.style.display = 'none';
    }
    window.openSiteOrdersModal = open;

    // ------------------------------------------------------------------ مفتاح التشغيل

    function loadFlag() {
        var box = document.getElementById('mzoFlag');
        box.innerHTML = '<span class="mzo-muted">جاري التحميل...</span>';
        db.collection('systemSettings').doc('orders').get().then(function (s) {
            var on = !!(s.exists && s.data() && s.data().enabled === true);
            box.innerHTML =
                '<div class="mzo-flag-text"><b>نظام رقم الطلب: ' + (on ? '<span class="mzo-on">يعمل</span>' : '<span class="mzo-off">متوقف</span>') + '</b>' +
                '<span class="mzo-muted">' + (on ? 'يأخذ كل طلب من الموقع رقماً وسعراً من السيرفر.' : 'يعمل الموقع بالطريقة القديمة (من دون رقم طلب).') + '</span></div>' +
                '<button type="button" class="mzo-btn ' + (on ? 'danger' : '') + '" id="mzoFlagBtn">' + (on ? 'إيقاف' : 'تشغيل') + '</button>';
            document.getElementById('mzoFlagBtn').addEventListener('click', function () {
                var btn = this;
                btn.disabled = true;
                db.collection('systemSettings').doc('orders').set({ enabled: !on, updatedAt: FV().serverTimestamp(), updatedBy: uid() }, { merge: true })
                    .then(function () {
                        toast(on ? 'تم إيقاف نظام رقم الطلب، وعاد الموقع إلى الطريقة القديمة' : 'تم تشغيل نظام رقم الطلب', 'success');
                        if (typeof logActivity === 'function') logActivity({ action: 'orders_flag', category: 'admin', severity: 'warning', title: on ? 'إيقاف نظام طلبات الموقع' : 'تشغيل نظام طلبات الموقع', details: {} });
                        loadFlag();
                    })
                    .catch(function (e) { btn.disabled = false; toast('تعذّر الحفظ: ' + (e.message || ''), 'error'); });
            });
        }).catch(function () { box.innerHTML = '<span class="mzo-off">تعذّر قراءة الحالة</span>'; });
    }

    // تنبيهات واتساب للمدير اللي فشلت نهائياً (5 محاولات): تبان هنا باش ما يضيعش طلب
    function loadAlerts() {
        var box = document.getElementById('mzoAlerts');
        db.collection('wa_outbox').where('status', '==', 'dead').limit(10).get().then(function (s) {
            if (s.empty) { box.hidden = true; return; }
            var refs = s.docs.map(function (d) { return d.id; });
            box.hidden = false;
            box.innerHTML = '<i class="fas fa-exclamation-triangle"></i> لم تصل تنبيهات واتساب لهذه الطلبات (' + refs.length + '): ' +
                refs.map(function (r) { return '<b dir="ltr">' + esc(r) + '</b>'; }).join('، ') + ' — راجعها في القائمة.';
        }).catch(function () { box.hidden = true; });
    }

    // ------------------------------------------------------------------ القائمة

    function loadOrders(reset) {
        if (state.loading) return;
        state.loading = true;
        if (reset) { state.orders = []; state.last = null; }
        var list = document.getElementById('mzoList');
        if (reset) list.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        var q = db.collection('orders').orderBy('createdAt', 'desc').limit(PAGE);
        if (state.last) q = q.startAfter(state.last);
        q.get().then(function (s) {
            s.docs.forEach(function (d) { state.orders.push(d.data()); });
            state.last = s.docs.length ? s.docs[s.docs.length - 1] : state.last;
            state.more = s.docs.length === PAGE;
            renderList();
        }).catch(function (e) {
            list.innerHTML = '<p class="mzo-off">تعذّر تحميل الطلبات: ' + esc(e.message || '') + '</p>';
        }).then(function () { state.loading = false; });
    }

    function normRef(v) {
        var s = String(v || '').toUpperCase().replace(/[\s\-_.·]/g, '');
        if (s.length === 8 && s.indexOf('MZ') === 0) s = s.slice(2);
        return /^[A-Z0-9]{6}$/.test(s) ? 'MZ-' + s : '';
    }

    function search() {
        var ref = normRef(document.getElementById('mzoSearch').value);
        if (!ref) { toast('اكتب رقم الطلب بهذا الشكل: MZ-7K4P9X', 'error'); return; }
        db.collection('orders').doc(ref).get().then(function (s) {
            if (!s.exists) { toast('لا يوجد طلب بالرقم ' + ref + '. الطلب الذي لا يُدفع خلال 5 دقائق يُحذف تلقائياً.', 'error'); return; }
            var o = s.data();
            state.orders = state.orders.filter(function (x) { return x.ref !== o.ref; });
            state.orders.unshift(o);
            state.filter = '';
            document.getElementById('mzoFilter').value = '';
            renderList(o.ref);
        }).catch(function (e) { toast('تعذّر البحث: ' + (e.message || ''), 'error'); });
    }

    function priceText(o) {
        return o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + (o.currency === 'USD' ? ' $' : ' د.ل') : esc(o.priceText) + ' <span class="mzo-off">(يحتاج إلى تأكيد)</span>';
    }

    // ------------------------------------------------------------------ مهلة الدفع

    /** نهاية مهلة طلب لم يُدفع، أو 0. ملاحظة المدير على الطلب تُبقيه (السيرفر لا يحذفه) */
    function unpaidEnd(o) {
        var st = (o.pay && o.pay.state) || 'none';
        return o.status === 'new' && o.payBy && !o.adminNote && (st === 'none' || st === 'expired') ? o.payBy : 0;
    }
    function lapsed(o) { var end = unpaidEnd(o); return !!end && end <= Date.now(); }
    function leftText(ms) {
        var s = Math.max(0, Math.ceil(ms / 1000));
        return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    }
    function timerLine(o) {
        var end = unpaidEnd(o);
        if (!end) return '';
        if (o.waAt) return '<div class="mzo-pay">💬 اختار العميل الدفع عبر الواتساب (يُحذف بعد 24 ساعة إن لم يُسجَّل بيعه)</div>';
        // أطول من 5 دقائق: طلب ينتظر مندوباً، وسطره في payLine
        if (end - Date.now() > 5 * 60000 + 5000) return '';
        return '<div class="mzo-timer" data-ref="' + esc(o.ref) + '" data-end="' + end + '">⏱️ لم يُدفع بعد، ويُحذف تلقائياً بعد <b dir="ltr">' + leftText(end - Date.now()) + '</b></div>';
    }
    var ticking = null;
    function startTick() {
        if (ticking || !document.querySelector('#mzoList .mzo-timer')) return;
        ticking = setInterval(function () {
            var list = document.getElementById('mzoList');
            var timers = list ? list.querySelectorAll('.mzo-timer') : [];
            if (!list || !list.offsetParent || !timers.length) { clearInterval(ticking); ticking = null; return; }
            Array.prototype.forEach.call(timers, function (t) {
                var left = Number(t.getAttribute('data-end')) - Date.now();
                if (left > 0) { t.querySelector('b').textContent = leftText(left); return; }
                t.className = 'mzo-pay';
                t.textContent = '⏱️ انتهت مهلة الدفع';
                recheck(t.getAttribute('data-ref'));
            });
        }, 1000);
    }
    /** انتهت المهلة على الشاشة: نقرأ الطلب من جديد (قد يكون دُفع)، ونبدّل بطاقته وحدها حتى لا يضيع ما فتحه المدير في غيرها */
    function recheck(ref) {
        db.collection('orders').doc(ref).get().then(function (s) {
            var fresh = s.exists ? s.data() : null;
            replaceOrder(ref, fresh && !lapsed(fresh) ? fresh : null);
        }).catch(function () { });
    }
    /** يبدّل طلباً في القائمة (أو يزيله إن كان fresh فارغاً) */
    function replaceOrder(ref, fresh) {
        state.orders = state.orders.map(function (x) { return x.ref === ref ? fresh : x; }).filter(function (x) { return !!x; });
        var row = document.querySelector('#mzoList .mzo-row[data-ref="' + ref + '"]');
        if (!row) return;
        if (fresh && (!state.filter || fresh.status === state.filter)) {
            row.outerHTML = rowHtml(fresh);
            startTick();
        } else {
            row.parentNode.removeChild(row);
            if (!document.querySelector('#mzoList .mzo-row')) renderList();
        }
    }
    /** حُذف الطلب على السيرفر قبل ضغطة المدير */
    function goneToast(ref) {
        replaceOrder(ref, null);
        toast('حُذف الطلب ' + ref + ' تلقائياً لأنه لم يُدفع خلال مهلته.', 'info');
    }

    function renderList(highlight) {
        var list = document.getElementById('mzoList');
        state.orders = state.orders.filter(function (o) { return o.ref === highlight || !lapsed(o); });
        var rows = state.orders.filter(function (o) { return !state.filter || o.status === state.filter; });
        document.getElementById('mzoMore').hidden = !state.more;
        if (!rows.length) { list.innerHTML = '<p class="mzo-muted">لا توجد طلبات' + (state.filter ? ' بهذه الحالة' : '') + '.</p>'; return; }
        list.innerHTML = rows.map(function (o) { return rowHtml(o, highlight); }).join('');
        startTick();
    }

    function rowHtml(o, highlight) {
        var st = STATUS[o.status] || { label: o.status, cls: '' };
        var c = o.customer || {};
        var actions = '';
        if (o.saleId) {
            actions = '<span class="mzo-muted"><i class="fas fa-link"></i> مربوط بمبيعة</span> <button type="button" class="mzo-btn ghost sm" data-act="sale" data-ref="' + esc(o.ref) + '">تفاصيل المبيعة</button>';
        } else {
            ['new', 'paid', 'done', 'cancelled'].forEach(function (k) {
                if (k !== o.status) actions += '<button type="button" class="mzo-btn ghost sm" data-act="status" data-st="' + k + '" data-ref="' + esc(o.ref) + '">' + STATUS[k].label + '</button>';
            });
            if (o.status === 'new' || o.status === 'paid') actions += '<button type="button" class="mzo-btn ghost sm" data-act="link" data-ref="' + esc(o.ref) + '"><i class="fas fa-link"></i> ربط مبيعة</button>';
        }
        actions += '<button type="button" class="mzo-btn ghost sm" data-act="note" data-ref="' + esc(o.ref) + '"><i class="fas fa-sticky-note"></i> ملاحظة</button>';
        if (!o.saleId) actions += '<button type="button" class="mzo-btn ghost sm danger" data-act="delete" data-ref="' + esc(o.ref) + '"><i class="fas fa-trash-alt"></i> حذف نهائي</button>';
        return '<div class="mzo-row' + (highlight === o.ref ? ' hl' : '') + '" data-ref="' + esc(o.ref) + '">' +
            '<div class="mzo-row-head"><b dir="ltr" class="mzo-ref">' + esc(o.ref) + '</b>' +
            '<span class="mzo-status ' + st.cls + '">' + esc(st.label) + '</span>' +
            '<span class="mzo-muted">' + libyaTime(o.createdAt) + '</span></div>' +
            '<div>👤 ' + esc(c.name) + ' — <a href="' + esc(waLink(c.phone)) + '" target="_blank" rel="noopener" dir="ltr">' + esc(c.phone) + '</a>' + (c.city ? ' — ' + esc(c.city) : '') + '</div>' +
            '<div>📦 ' + esc(o.productName) + ' <span class="mzo-muted">(' + esc(o.productId) + ')</span> — ' + esc(o.duration) + '</div>' +
            '<div>💵 ' + priceText(o) + ' — ' + esc(o.methodLabel) + '</div>' +
            payLine(o) + timerLine(o) +
            (o.adminNote ? '<div class="mzo-note">📝 ' + esc(o.adminNote) + '</div>' : '') +
            '<div class="mzo-sale" data-sale-for="' + esc(o.ref) + '"></div>' +
            '<div class="mzo-actions">' + actions + '</div>' +
            '</div>';
    }

    // صندوق الدفع (payments.js): على رقم مين، «دفعت»، مين أكد أو رفض
    var PAY_STATE = { none: 'لم يضغط «دفعت»', verifying: '⏳ ينتظر تحقق المندوب', confirmed: '✅ تأكد الدفع', rejected: '❌ رُفض', expired: '⌛ انتهى بلا دفع' };
    var PAY_HOW = { mine: 'رأى الرصيد', manager: 'اتصل بك', owner: 'اتصل بصاحب الرقم' };
    var CANCEL_BY = { customer: 'حذفه العميل', staff: 'ألغاه المندوب', admin: 'ألغاه المدير' };
    function payLine(o) {
        var p = o.pay, t = o.payTo;
        var cx = o.status === 'cancelled' && o.cancelledBy ? '<div class="mzo-pay">🚫 ' + esc(CANCEL_BY[o.cancelledBy] || '') + (o.cancelledByName ? ' (' + esc(o.cancelledByName) + ')' : '') + ' — ' + libyaTime(o.cancelledAt) +
            // حذف المندوب لطلب فيه دفع: السبب إجباري ويظهر هنا (2026-12-25)
            (o.cancelReason ? '<br><b>السبب:</b> ' + esc(o.cancelReason) + (o.cancelPayState === 'confirmed' ? ' <span class="mzo-off">(كان الدفع مؤكداً)</span>' : o.cancelPayState === 'verifying' ? ' <span class="mzo-off">(كان العميل قد ضغط «دفعت»)</span>' : '') : '') + '</div>' : '';
        return cx + payLine2(o, p, t);
    }
    function payLine2(o, p, t) {
        if (!p && !(o.waiting && o.waiting.open)) return '';
        var h = '<div class="mzo-pay">💳 ';
        if (!p) return h + '<span class="mzo-off">ينتظر مندوباً (' + (o.waiting.reason === 'closed' ? 'خارج الساعات' : 'لا مناوب') + ')</span></div>';
        h += esc(PAY_STATE[p.state] || p.state || '');
        if (p.kind === 'cards') h += ' — كروت ' + (p.net === 'madar' ? 'المدار' : 'ليبيانا') + ' (الصور على واتساب الصفحة)';
        // قبل «دفعت»: ظهرت له أرقام كل من في الخدمة. بعدها: رقم المندوب الذي حوّل إليه
        else if (t && t.kind === 'staff' && t.list && (p.state === 'none' || p.state === 'expired')) {
            h += ' — ظهرت له أرقام: ' + esc(t.list.map(function (x) { return x.name; }).filter(function (n, i, a) { return n && a.indexOf(n) === i; }).join('، '));
        } else if (t) h += ' — ' + (t.kind === 'manager' ? 'رقمك' : 'على رقم ' + esc(t.name || '')) + (p.net && t[p.net] ? ' <span dir="ltr">' + esc(t[p.net]) + '</span>' : '');
        if (p.sender) h += ' — من <span dir="ltr">' + esc(p.sender) + '</span>';
        if (p.txn) h += ' — عملية <span dir="ltr">' + esc(p.txn) + '</span>';
        if (p.confirmName) h += ' — أكده ' + esc(p.confirmName) + ' (' + esc(PAY_HOW[p.confirmHow] || '') + (p.confirmViaName ? ': ' + esc(p.confirmViaName) : '') + ')';
        if (p.state === 'rejected' && p.rejectName) h += ' — رفضه ' + esc(p.rejectName);
        if (p.warn) h += ' <span class="mzo-off">⚠️ سبق أن رفع إثباتاً مزوّراً (' + esc(p.warn) + ')</span>';
        return h + '</div>';
    }

    function findOrder(ref) {
        for (var i = 0; i < state.orders.length; i++) if (state.orders[i].ref === ref) return state.orders[i];
        return null;
    }

    function onListClick(e) {
        var b = e.target.closest('button[data-act]');
        if (!b) return;
        var o = findOrder(b.getAttribute('data-ref'));
        if (!o) return;
        var act = b.getAttribute('data-act');
        if (act === 'status') setStatus(o, b.getAttribute('data-st'), b);
        else if (act === 'note') editNote(o);
        else if (act === 'sale') showSale(o);
        else if (act === 'link') pickSale(o);
        else if (act === 'delete') deleteOrder(o, b);
    }

    // حذف نهائي من السيرفر (orderRemove hard): الطلب المربوط بمبيعة يترفض؛ نسخة المناديب تنمسح وحدها
    function deleteOrder(o, btn) {
        var q = 'حذف الطلب ' + o.ref + ' نهائياً؟ لا يمكن التراجع.' + (o.pay && (o.pay.state === 'verifying' || o.pay.state === 'confirmed') ? '\n⚠️ العميل ضغط «دفعت» في هذا الطلب!' : '');
        var ask = typeof Swal !== 'undefined' ? Swal.fire({ title: 'حذف نهائي', text: q, icon: 'warning', showCancelButton: true, confirmButtonText: 'احذف', cancelButtonText: 'تراجع', confirmButtonColor: '#d32f2f' })
            .then(function (r) { return !!r.isConfirmed; }) : Promise.resolve(window.confirm(q));
        ask.then(function (yes) {
            if (!yes) return;
            btn.disabled = true;
            functions.httpsCallable('orderRemove', { timeout: 20000 })({ ref: o.ref, hard: true }).then(function () {
                state.orders = state.orders.filter(function (x) { return x.ref !== o.ref; });
                renderList();
                toast('تم حذف الطلب ' + o.ref, 'success');
                if (typeof logActivity === 'function') logActivity({ action: 'order_deleted', category: 'admin', severity: 'warning', title: 'حذف طلب الموقع ' + o.ref, details: { ref: o.ref, product: o.productName || '', status: o.status } });
            }).catch(function (e) {
                btn.disabled = false;
                var m = String((e && e.message) || '');
                if (m === 'no-order') { goneToast(o.ref); return; }
                toast(m === 'linked' ? 'الطلب مربوط بمبيعة — احذف المبيعة أولاً' : 'تعذّر الحذف: ' + m, 'error');
            });
        });
    }

    // الحقول المعدّلة بس: حفظ ملاحظة من نافذة قديمة كان يرجّع الحالة لقيمتها القديمة
    function updateOrder(o, patch) {
        var data = Object.assign({ updatedAt: FV().serverTimestamp(), updatedBy: uid() }, patch);
        return db.collection('orders').doc(o.ref).update(data).then(function () {
            return db.collection('orders').doc(o.ref).get();
        }).then(function (s) {
            var fresh = s.data();
            for (var i = 0; i < state.orders.length; i++) if (state.orders[i].ref === o.ref) state.orders[i] = fresh;
            renderList(o.ref);
        }).catch(function (e) {
            // حُذف الطلب وبطاقته ما زالت على الشاشة
            if (String((e && e.code) || '').indexOf('not-found') !== -1) { goneToast(o.ref); return Promise.reject({ gone: true }); }
            throw e;
        });
    }

    function setStatus(o, st, btn) {
        btn.disabled = true;
        updateOrder(o, { status: st }).then(function () {
            toast('الطلب ' + o.ref + ': ' + STATUS[st].label, 'success');
        }).catch(function (e) {
            if (e && e.gone) return;
            btn.disabled = false;
            toast('تعذّر تغيير الحالة: ' + (e.message || ''), 'error');
        });
    }

    function editNote(o) {
        var current = o.adminNote || '';
        var ask = (typeof Swal !== 'undefined') ? Swal.fire({
            title: 'ملاحظة على الطلب ' + o.ref, input: 'textarea', inputValue: current,
            inputAttributes: { maxlength: 300, dir: 'rtl' }, showCancelButton: true, confirmButtonText: 'حفظ', cancelButtonText: 'إلغاء'
        }).then(function (r) { return r.isConfirmed ? r.value : null; }) : Promise.resolve(window.prompt('ملاحظة على الطلب ' + o.ref, current));
        ask.then(function (val) {
            if (val === null || val === undefined) return;
            updateOrder(o, { adminNote: String(val).slice(0, 300) }).then(function () { toast('تم حفظ الملاحظة', 'success'); })
                .catch(function (e) { if (!(e && e.gone)) toast('تعذّر الحفظ: ' + (e.message || ''), 'error'); });
        });
    }

    // تفاصيل المبيعة تنقرا من المبيعة نفسها (مش نسخة في الطلب): لو المدير عدّلها بعدين تبان صح
    function showSale(o) {
        var box = document.querySelector('.mzo-sale[data-sale-for="' + o.ref + '"]');
        if (!box) return;
        box.innerHTML = '<span class="mzo-muted">جاري التحميل...</span>';
        db.collection('transactions').doc(o.saleId).get().then(function (s) {
            if (!s.exists) { box.innerHTML = '<span class="mzo-off">المبيعة غير موجودة (ربما حُذفت)</span>'; return; }
            var t = s.data();
            var diff = [];
            if (t.product !== o.productName) diff.push('المنتج');
            if (o.priceNum !== null && o.priceNum !== undefined && Math.abs(Number(t.price) - o.priceNum) > 0.001) diff.push('السعر');
            box.innerHTML = '🧾 مبيعة: ' + esc(t.product) + ' — ' + esc(t.duration) + ' — ' + esc(t.price) + ' د.ل — ' + esc(t.method) +
                (t.creditRecipientName ? ' — للرصيد: ' + esc(t.creditRecipientName) : '') +
                (diff.length ? ' <span class="mzo-off">(مختلف عن الطلب في: ' + diff.join(' و') + ')</span>' : '');
        }).catch(function (e) { box.innerHTML = '<span class="mzo-off">' + esc(e.message || '') + '</span>'; });
    }

    // ربط يدوي: مبيعات من يوم قبل الطلب لين 3 أيام بعده، بدون رقم طلب ولا كود شركة، الأقرب لوقت الطلب أولاً
    function pickSale(o) {
        var box = document.querySelector('.mzo-sale[data-sale-for="' + o.ref + '"]');
        if (!box) return;
        box.innerHTML = '<span class="mzo-muted">جاري البحث عن مبيعات قريبة...</span>';
        var at = o.createdAt || Date.now();
        db.collection('transactions').where('timestamp', '>=', new Date(at - 86400000)).where('timestamp', '<=', new Date(at + 3 * 86400000))
            .orderBy('timestamp', 'asc').limit(400).get().then(function (s) {
            var ms = function (d) { var t = d.data().timestamp; return t && t.toMillis ? t.toMillis() : 0; };
            var rows = s.docs.filter(function (d) { var t = d.data(); return t.type === 'sale' && !t.orderRef && !t.companyCode && !t.companyCodeId; })
                .sort(function (a, b) {
                    var sa = a.data().product === o.productName ? 0 : 1, sb = b.data().product === o.productName ? 0 : 1;
                    return sa - sb || Math.abs(ms(a) - at) - Math.abs(ms(b) - at);
                }).slice(0, 25);
            if (!rows.length) { box.innerHTML = '<span class="mzo-muted">لا توجد مبيعات بلا رقم طلب قريبة من وقت الطلب.</span>'; return; }
            box.innerHTML = '<div class="mzo-muted">اختر المبيعة التي تخص هذا الطلب:</div>' + rows.map(function (d) {
                var t = d.data();
                var when = t.timestamp && t.timestamp.toMillis ? libyaTime(t.timestamp.toMillis()) : '';
                var same = t.product === o.productName ? ' mzo-same' : '';
                return '<button type="button" class="mzo-pick' + same + '" data-sale="' + esc(d.id) + '">' + esc(when) + ' — ' + esc(t.product) + ' — ' + esc(t.duration) + ' — ' + esc(t.price) + ' د.ل — ' + esc(t.method) + '</button>';
            }).join('');
            box.querySelectorAll('.mzo-pick').forEach(function (b) {
                b.addEventListener('click', function () { linkSale(o, b.getAttribute('data-sale'), b); });
            });
        }).catch(function (e) { box.innerHTML = '<span class="mzo-off">' + esc(e.message || '') + '</span>'; });
    }

    function linkSale(o, saleId, btn, force) {
        if (typeof functions === 'undefined' || !functions) { toast('خدمة السيرفر غير متاحة', 'error'); return; }
        btn.disabled = true;
        functions.httpsCallable('adminLinkOrderSale', { timeout: 20000 })({ ref: o.ref, saleId: saleId, force: !!force }).then(function () {
            toast('تم ربط المبيعة بالطلب ' + o.ref, 'success');
            return db.collection('orders').doc(o.ref).get();
        }).then(function (s) {
            for (var i = 0; i < state.orders.length; i++) if (state.orders[i].ref === o.ref) state.orders[i] = s.data();
            renderList(o.ref);
        }).catch(function (e) {
            btn.disabled = false;
            var m = String(e.message || '');
            if (m === 'mismatch' && !force) {
                // منتج أو مدة مختلفة عن الطلب: تأكيد صريح من المدير (ممكن الزبون بدّل رأيه مع المندوب)
                var d = e.details || {};
                var q = 'المبيعة مختلفة عن الطلب:\nالطلب: ' + (d.orderProduct || o.productName) + ' — ' + (d.orderDuration || o.duration) +
                    '\nالمبيعة: ' + (d.saleProduct || '') + ' — ' + (d.saleDuration || '') + '\n\nهل تريد ربطهما رغم الاختلاف؟';
                var ask = (typeof Swal !== 'undefined') ? Swal.fire({ icon: 'warning', title: 'منتج أو مدة مختلفة', text: q, showCancelButton: true, confirmButtonText: 'اربط', cancelButtonText: 'إلغاء' })
                    .then(function (r) { return r.isConfirmed; }) : Promise.resolve(window.confirm(q));
                ask.then(function (yes) { if (yes) linkSale(o, saleId, btn, true); });
                return;
            }
            toast(m === 'order-used' ? 'الطلب مربوط بمبيعة من قبل' : m === 'sale-used' ? 'هذه المبيعة مربوطة بطلب آخر'
                : m === 'code-sale' ? 'مبيعة كود الشركة لا تُربط بطلب من الموقع' : m === 'bad-status' ? 'يجب أن تكون حالة الطلب «جديد» أو «مدفوع»'
                : 'تعذّر الربط: ' + m, 'error');
        });
    }

    // ------------------------------------------------------------------ سعر كل طريقة دفع

    function allProducts() {
        var out = [];
        var data = (typeof siteData !== 'undefined' && siteData) ? siteData : (window.allProductsData || {});
        Object.keys(data).forEach(function (cat) {
            (data[cat] || []).forEach(function (p) { if (p && p.id) out.push({ cat: cat, p: p }); });
        });
        return out;
    }

    function isVip(cat, p) {
        var n = String(p.name || '');
        return cat === 'vip' || p.category === 'vip' || /vip|mango/i.test(n) || n.indexOf('مانجو') !== -1;
    }

    function fillProducts() {
        var sel = document.getElementById('mzoProduct');
        var cur = sel.value;
        var items = allProducts();
        var names = { iptv: 'IPTV', smartApps: 'سمارت', vip: 'VIP' };
        sel.innerHTML = '<option value="">اختر المنتج...</option>' + items.map(function (x) {
            return '<option value="' + esc(x.p.id) + '">' + esc((names[x.cat] || (/^sec_/.test(x.cat) ? 'قسم' : x.cat)) + ' — ' + x.p.name) + '</option>';
        }).join('');
        if (cur) sel.value = cur;
        renderPriceTable();
    }

    var priceCtx = null;
    // مقارنة ثابتة للخرائط (ترتيب المفاتيح ما يفرقش)
    function mzoSorted(v) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
        var o = {};
        Object.keys(v).sort().forEach(function (k) { o[k] = mzoSorted(v[k]); });
        return o;
    }
    var priceReq = 0;   // اختيار منتج ثاني قبل ما يرجع الأول: الرد القديم يتجاهل

    function renderPriceTable() {
        dirty.prices = false;
        var id = document.getElementById('mzoProduct').value;
        var box = document.getElementById('mzoPriceTable');
        var save = document.getElementById('mzoPriceSave');
        var req = ++priceReq;
        save.hidden = true;
        priceCtx = null;
        if (!id) { box.innerHTML = ''; return; }
        var found = allProducts().filter(function (x) { return x.p.id === id; })[0];
        if (!found) { box.innerHTML = '<p class="mzo-off">المنتج غير موجود</p>'; return; }
        box.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        // الخطط من وثيقة المنتج نفسها (نفس اللي يتأكد منه الحفظ ونفس اللي يحسب منه السيرفر)
        Promise.all([db.collection('product_pricing').doc(id).get(), db.collection('products').doc(id).get()]).then(function (res) {
            if (req !== priceReq || document.getElementById('mzoProduct').value !== id) return;
            var s = res[0];
            var deltas = (s.exists && s.data() && s.data().deltas) || {};
            if (res[1].exists) found = { cat: found.cat, p: Object.assign({}, found.p, { plans: (res[1].data() || {}).plans || [] }) };
            var vip = isVip(found.cat, found.p);
            var methods = METHODS.filter(function (m) { return !vip || m.key !== 'cards'; });
            var plans = found.p.plans || [];
            var keyCount = {};
            plans.forEach(function (pl) { var k = _planDurationKey(pl.duration); if (k) keyCount[k] = (keyCount[k] || 0) + 1; });
            priceCtx = { id: id, methods: methods, rows: [], keep: deltas };
            var html = '<table class="mzo-table"><thead><tr><th>المدة</th><th>السعر الأساسي</th>' +
                methods.map(function (m) { return '<th>' + esc(m.label) + '</th>'; }).join('') + '</tr></thead><tbody>';
            plans.forEach(function (pl, i) {
                var key = _planDurationKey(pl.duration);
                var base = _planPriceNumber(pl.price);
                var why = !key ? 'المدة غير واضحة (اكتبها مثلاً «3 أشهر» أو «12 شهر»)' :
                    keyCount[key] > 1 ? 'في المنتج مدتان بالمعنى نفسه — أبقِ واحدة فقط' :
                    base === null ? 'السعر الأساسي ليس رقماً واضحاً (اكتبه مثلاً «50 د.ل»)' : '';
                priceCtx.rows.push({ key: key, base: base, ok: !why, duration: pl.duration, priceText: pl.price });
                html += '<tr><td>' + esc(pl.duration) + '</td><td>' + esc(pl.price) + '</td>';
                if (why) {
                    html += '<td colspan="' + methods.length + '" class="mzo-off">' + esc(why) + '</td>';
                } else {
                    methods.forEach(function (m) {
                        var d = deltas[key] && isFinite(Number(deltas[key][m.key])) ? Number(deltas[key][m.key]) : 0;
                        var val = d ? Math.round((base + d) * 100) / 100 : '';
                        html += '<td><input type="number" class="staff-input mzo-price-in" min="0.25" step="0.25" data-row="' + i + '" data-m="' + m.key + '" value="' + val + '" placeholder="' + base + '"></td>';
                    });
                }
                html += '</tr>';
            });
            html += '</tbody></table>';
            box.innerHTML = html;
            save.hidden = !priceCtx.rows.some(function (r) { return r.ok; });
        }).catch(function (e) { if (req === priceReq) box.innerHTML = '<p class="mzo-off">' + esc(e.message || '') + '</p>'; });
    }

    function savePrices() {
        if (!isOwner()) { toast('أسعار طرق الدفع يعدّلها المالك فقط', 'error'); return; }
        if (!priceCtx) return;
        var deltas = {};
        var bad = '';
        document.querySelectorAll('#mzoPriceTable .mzo-price-in').forEach(function (inp) {
            var row = priceCtx.rows[Number(inp.getAttribute('data-row'))];
            if (!row || !row.ok) return;
            var raw = String(inp.value || '').trim();
            if (!raw) return;
            var v = Number(raw);
            if (!isFinite(v) || v <= 0 || v > 100000) { bad = 'سعر غير صحيح: ' + raw; return; }
            var cents = Math.round(v * 100) - Math.round(row.base * 100);
            if (!cents) return;
            (deltas[row.key] = deltas[row.key] || {})[inp.getAttribute('data-m')] = cents / 100;
        });
        if (bad) { toast(bad, 'error'); return; }
        var btn = document.getElementById('mzoPriceSave');
        btn.disabled = true;
        var ctx = priceCtx;
        // الفرق محسوب من السعر الأساسي اللي في الجدول: نتأكدوا داخل معاملة إن المنتج ما تبدلش من وقتها
        db.runTransaction(function (tx) {
            var pricingRef = db.collection('product_pricing').doc(ctx.id);
            return Promise.all([tx.get(db.collection('products').doc(ctx.id)), tx.get(pricingRef)]).then(function (got) {
                var ps = got[0], pr = got[1];
                if (!ps.exists) throw new Error('المنتج غير موجود');
                // مدير ثاني حفظ أسعار الطرق من وقت ما انفتح الجدول: ما نمسحوش شغله
                var nowDeltas = (pr.exists && pr.data() && pr.data().deltas) || {};
                if (JSON.stringify(mzoSorted(nowDeltas)) !== JSON.stringify(mzoSorted(ctx.keep || {}))) throw new Error('stale-base');
                var plans = (ps.data() || {}).plans || [];
                var now = plans.map(function (pl) { return pl ? _planDurationKey(pl.duration) + '|' + _planPriceNumber(pl.price) : ''; });
                var was = ctx.rows.map(function (r) { return r.key + '|' + r.base; });
                if (now.join(',') !== was.join(',')) throw new Error('stale-base');
                tx.set(pricingRef, { deltas: deltas, updatedAt: FV().serverTimestamp(), updatedBy: uid() });
            });
        }).then(function () {
            toast('تم حفظ أسعار طرق الدفع', 'success');
            if (typeof logActivity === 'function') logActivity({ action: 'method_prices_saved', category: 'admin', severity: 'info', title: 'تعديل أسعار طرق الدفع: ' + ctx.id, details: { productId: ctx.id, deltas: deltas } });
            if (priceCtx === ctx) renderPriceTable();
        }).catch(function (e) {
            if (String(e && e.message) === 'stale-base') {
                toast('تغيّر المنتج أو أسعار الطرق بعد أن فتحت الجدول — راجع الجدول الجديد ثم احفظ مرة أخرى', 'error');
                if (priceCtx === ctx) renderPriceTable();
            } else toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error');
        }).then(function () { btn.disabled = false; });
    }

    // ------------------------------------------------------------------ أسعار USDT بالدولار (طلب المالك 2026-12-25)
    // usd_pricing/current = { groups: {iptv_3m: 5, ...}, products: {رقم المنتج: {'3m': 15}} } — نفس functions/usd.js
    var USD_GROUPS = [
        { key: 'iptv', label: 'سيرفرات IPTV' },
        { key: 'smart', label: 'برامج الشاشات الذكية' },
        { key: 'vip1', label: 'VIP 1' },
        { key: 'vip2', label: 'VIP 2' }
    ];
    var USD_KEYS = [['1m', 'شهر'], ['3m', '3 أشهر'], ['6m', '6 أشهر'], ['12m', '12 شهر'], ['life', 'مدى الحياة']];
    var usdCtx = null;
    function usdVal(v) { return v === null || v === undefined || v === '' ? '' : v; }

    function renderUsd() {
        dirty.usd = false;
        var box = document.getElementById('mzoUsdBox');
        var save = document.getElementById('mzoUsdSave');
        save.hidden = true;
        box.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        db.collection('usd_pricing').doc('current').get().then(function (s) {
            var d = s.exists ? (s.data() || {}) : null;
            var groups = d && d.groups ? d.groups : (window.MZ_USD_DEFAULT || {});
            var prods = (d && d.products) || {};
            usdCtx = { saved: !!d };
            var h = '<h4 class="mzp-h">حسب القسم والمدة</h4>' + (d ? '' : '<p class="mzo-help"><b>هذه أسعارك الافتراضية وهي تعمل الآن. اضغط «حفظ» إن عدّلت شيئاً.</b></p>') +
                '<table class="mzo-table"><thead><tr><th>القسم</th>' + USD_KEYS.map(function (k) { return '<th>' + k[1] + '</th>'; }).join('') + '</tr></thead><tbody>';
            USD_GROUPS.forEach(function (g) {
                h += '<tr><td>' + esc(g.label) + '</td>' + USD_KEYS.map(function (k) {
                    return '<td><input type="number" class="staff-input mzo-price-in mzo-usd-g" min="0" step="0.5" dir="ltr" data-k="' + g.key + '_' + k[0] + '" value="' + esc(usdVal(groups[g.key + '_' + k[0]])) + '" placeholder="—"></td>';
                }).join('') + '</tr>';
            });
            h += '</tbody></table>';
            // استثناء لمنتج: سعر خاص، أو 0 = غير متاح لهذا المنتج
            h += '<h4 class="mzp-h">استثناء لمنتج</h4><p class="mzo-help">اكتب سعراً خاصاً لمنتج بعينه. الخانة الفارغة = سعر القسم (الظاهر خفيفاً). اكتب 0 لإيقاف USDT لهذا المنتج في هذه المدة. الأقسام الجديدة من الاستوديو تحتاج سعراً هنا.</p>' +
                '<table class="mzo-table"><thead><tr><th>المنتج</th><th>المدة وسعرها بالدولار</th></tr></thead><tbody>';
            allProducts().forEach(function (x) {
                var plans = (x.p.plans || []).filter(Boolean);
                var cnt = {};
                plans.forEach(function (pl) { var k = _planDurationKey(pl.duration); if (k) cnt[k] = (cnt[k] || 0) + 1; });
                var cells = '';
                plans.forEach(function (pl) {
                    var k = _planDurationKey(pl.duration);
                    if (!k || cnt[k] !== 1) return;
                    var gk = window.mzUsdGroup ? window.mzUsdGroup(x.cat, x.p.name) : '';
                    var gv = gk ? usdVal(groups[gk + '_' + k]) : '';
                    var ov = prods[x.p.id] ? usdVal(prods[x.p.id][k]) : '';
                    cells += '<label class="mzo-usd-cell">' + esc(window.mzDur ? window.mzDur(pl.duration) : pl.duration) +
                        '<input type="number" class="staff-input mzo-price-in mzo-usd-p" min="0" step="0.5" dir="ltr" data-id="' + esc(x.p.id) + '" data-k="' + k + '" value="' + esc(ov) + '" placeholder="' + esc(gv === '' ? 'غير متاح' : gv) + '"></label>';
                });
                if (!cells) return;
                h += '<tr><td>' + esc(x.p.name) + '</td><td><div class="mzo-usd-cells">' + cells + '</div></td></tr>';
            });
            h += '</tbody></table>';
            box.innerHTML = h;
            save.hidden = false;
        }).catch(function (e) { box.innerHTML = '<p class="mzo-off">' + esc((e && e.message) || '') + '</p>'; });
    }

    function saveUsd() {
        if (!isOwner()) { toast('أسعار الدولار يعدّلها المالك فقط', 'error'); return; }
        var groups = {}, products = {}, bad = '';
        var num = function (inp) {
            var raw = String(inp.value || '').trim();
            if (!raw) return null;
            var v = Number(raw);
            if (!isFinite(v) || v < 0 || v > 10000) { bad = bad || ('سعر غير صحيح: ' + raw); return null; }
            return Math.round(v * 100) / 100;
        };
        document.querySelectorAll('#mzoUsdBox .mzo-usd-g').forEach(function (i) {
            var v = num(i);
            if (v !== null && v > 0) groups[i.getAttribute('data-k')] = v;
        });
        document.querySelectorAll('#mzoUsdBox .mzo-usd-p').forEach(function (i) {
            var v = num(i);
            if (v === null) return;
            var id = i.getAttribute('data-id');
            (products[id] = products[id] || {})[i.getAttribute('data-k')] = v;
        });
        if (bad) { toast(bad, 'error'); return; }
        var btn = document.getElementById('mzoUsdSave');
        btn.disabled = true;
        db.collection('usd_pricing').doc('current').set({ groups: groups, products: products, updatedAt: FV().serverTimestamp(), updatedBy: uid() }).then(function () {
            toast('تم حفظ أسعار USDT بالدولار', 'success');
            if (typeof logActivity === 'function') logActivity({ action: 'usd_prices_saved', category: 'admin', severity: 'info', title: 'تعديل أسعار USDT بالدولار', details: { groups: groups, products: products } });
            renderUsd();
        }).catch(function (e) { toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error'); }).then(function () { btn.disabled = false; });
    }

    function start() {
        if (!dock()) { addButton(); return; }
        document.addEventListener('mz:section', function (e) { if (e.detail && e.detail.name === SEC) show(); });
        // فُتحت الصفحة على هذا القسم مباشرة (#orders)، أو لم يُحمَّل شريط الأقسام: نحمّل بعد معرفة الجلسة
        firebase.auth().onAuthStateChanged(function (u) {
            if (u && (!window.mzSections || window.mzSections.current() === SEC)) show();
        });
    }

    // بلا قسم في الصفحة: زر في أعلى لوحة المدير يفتح النافذة
    function addButton() {
        var bar = document.querySelector('.admin-top-action-buttons');
        if (!bar || document.getElementById('btnSiteOrders')) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'btnSiteOrders';
        b.className = 'custom-staff-btn';
        b.title = 'طلبات الشراء من الموقع (رقم الطلب) وسعر كل طريقة دفع';
        b.innerHTML = '<i class="fas fa-receipt"></i> طلبات الموقع';
        b.addEventListener('click', open);
        bar.insertBefore(b, bar.firstChild);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
