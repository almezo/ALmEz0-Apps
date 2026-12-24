/**
 * لوحة المدير ← «طلبات الموقع» (المرحلة 1 من خطة صفحات البيع).
 *
 * - مفتاح تشغيل/إيقاف نظام الطلبات (systemSettings/orders.enabled). مطفي = الموقع يرجع للطريقة القديمة.
 * - قائمة الطلبات (30 في الصفحة + «المزيد»)، بحث برقم الطلب، تغيير الحالة (جديد / مدفوع / تم / ملغي) مع
 *   ملاحظة. الطلب المربوط بمبيعة يبقى «تم» (يرجع وحده لو تنحذف المبيعة)، وتفاصيل المبيعة تنقرا وقت العرض.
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
        { key: 'lypay', label: 'لي باي' },
        { key: 'usdt', label: 'USDT' }
    ];
    var STATUS = {
        new: { label: 'جديد', cls: 'st-new' },
        paid: { label: 'مدفوع', cls: 'st-paid' },
        done: { label: 'تم', cls: 'st-done' },
        cancelled: { label: 'ملغي', cls: 'st-cancel' }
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

    function ensureModal() {
        if (document.getElementById('mzOrdersModal')) return;
        var html =
            '<div id="mzOrdersModal" class="modal">' +
            '  <div class="modal-content staff-rules-modal-content mzo-modal">' +
            '    <div class="modal-header staff-rules-modal-header">' +
            '      <h2 class="staff-rules-modal-title"><i class="fas fa-receipt icon-sky"></i> طلبات الموقع</h2>' +
            '      <span class="close-modal edit-balances-modal-close" id="mzoClose">&times;</span>' +
            '    </div>' +
            '    <div class="staff-rules-tabs-nav">' +
            '      <button type="button" class="staff-rules-tab-btn active" data-mzo-tab="list"><i class="fas fa-list"></i> الطلبات</button>' +
            '      <button type="button" class="staff-rules-tab-btn" data-mzo-tab="prices"><i class="fas fa-tags"></i> سعر كل طريقة دفع</button>' +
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
            '            <option value="done">تم</option><option value="cancelled">ملغي</option>' +
            '          </select>' +
            '          <button type="button" class="mzo-btn ghost" id="mzoReload"><i class="fas fa-sync"></i> تحديث</button>' +
            '        </div>' +
            '        <div id="mzoList" class="mzo-list"></div>' +
            '        <button type="button" class="mzo-btn ghost mzo-more" id="mzoMore" hidden>المزيد</button>' +
            '      </div>' +
            '      <div class="mzo-pane" data-mzo-pane="prices" hidden>' +
            '        <p class="mzo-help">اختار المنتج، واكتب سعر كل طريقة دفع. الخانة الفاضية = نفس السعر الأساسي. السعر يتحفظ كفرق عن الأساسي، فلو بدّلت السعر الأساسي أو درت عرض من الاستوديو، أسعار الطرق تتحرك معاه بنفس الفرق.</p>' +
            '        <select id="mzoProduct" class="staff-input" title="المنتج"></select>' +
            '        <div id="mzoPriceTable"></div>' +
            '        <button type="button" class="mzo-btn" id="mzoPriceSave" hidden><i class="fas fa-save"></i> حفظ أسعار الطرق</button>' +
            '      </div>' +
            '    </div>' +
            '  </div>' +
            '</div>';
        var wrap = document.createElement('div');
        wrap.innerHTML = html;
        document.body.appendChild(wrap.firstChild);
        var modal = document.getElementById('mzOrdersModal');
        document.getElementById('mzoClose').addEventListener('click', close);
        modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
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
        document.getElementById('mzoList').addEventListener('click', onListClick);
    }

    // سعر كل طريقة دفع للمالك بس (طلبه 2026-12-22، نفس قواعد Firestore)؛ بقية المدراء يشوفوا الطلبات بس
    function isOwner() { return !!(window.ADMIN_UID && uid() === window.ADMIN_UID); }

    function switchTab(tab) {
        var modal = document.getElementById('mzOrdersModal');
        if (tab === 'prices' && !isOwner()) tab = 'list';
        var priceTab = modal.querySelector('[data-mzo-tab="prices"]');
        if (priceTab) priceTab.hidden = !isOwner();
        modal.querySelectorAll('[data-mzo-tab]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mzo-tab') === tab); });
        modal.querySelectorAll('[data-mzo-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-mzo-pane') !== tab; });
        if (tab === 'prices') fillProducts();
    }

    function open() {
        ensureModal();
        document.getElementById('mzOrdersModal').style.display = 'flex';
        switchTab('list');
        loadFlag();
        loadAlerts();
        loadOrders(true);
    }
    function close() {
        var m = document.getElementById('mzOrdersModal');
        if (m) m.style.display = 'none';
    }
    window.openSiteOrdersModal = open;

    // ------------------------------------------------------------------ مفتاح التشغيل

    function loadFlag() {
        var box = document.getElementById('mzoFlag');
        box.innerHTML = '<span class="mzo-muted">جاري التحميل...</span>';
        db.collection('systemSettings').doc('orders').get().then(function (s) {
            var on = !!(s.exists && s.data() && s.data().enabled === true);
            box.innerHTML =
                '<div class="mzo-flag-text"><b>نظام رقم الطلب: ' + (on ? '<span class="mzo-on">شغّال</span>' : '<span class="mzo-off">مطفي</span>') + '</b>' +
                '<span class="mzo-muted">' + (on ? 'كل طلب من الموقع ياخذ رقم وسعر من السيرفر.' : 'الموقع يمشي بالطريقة القديمة (بدون رقم طلب).') + '</span></div>' +
                '<button type="button" class="mzo-btn ' + (on ? 'danger' : '') + '" id="mzoFlagBtn">' + (on ? 'إطفاء' : 'تشغيل') + '</button>';
            document.getElementById('mzoFlagBtn').addEventListener('click', function () {
                var btn = this;
                btn.disabled = true;
                db.collection('systemSettings').doc('orders').set({ enabled: !on, updatedAt: FV().serverTimestamp(), updatedBy: uid() }, { merge: true })
                    .then(function () {
                        toast(on ? 'تم إطفاء نظام رقم الطلب — الموقع رجع للطريقة القديمة' : 'تم تشغيل نظام رقم الطلب', 'success');
                        if (typeof logActivity === 'function') logActivity({ action: 'orders_flag', category: 'admin', severity: 'warning', title: on ? 'إطفاء نظام طلبات الموقع' : 'تشغيل نظام طلبات الموقع', details: {} });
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
            box.innerHTML = '<i class="fas fa-exclamation-triangle"></i> تنبيهات واتساب ما وصلتش لـ ' + refs.length + ' طلب: ' +
                refs.map(function (r) { return '<b dir="ltr">' + esc(r) + '</b>'; }).join('، ') + ' — راجعهم في القائمة.';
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
        if (!ref) { toast('رقم الطلب شكله: MZ-7K4P9X', 'error'); return; }
        db.collection('orders').doc(ref).get().then(function (s) {
            if (!s.exists) { toast('ما فيش طلب بالرقم ' + ref, 'error'); return; }
            var o = s.data();
            state.orders = state.orders.filter(function (x) { return x.ref !== o.ref; });
            state.orders.unshift(o);
            state.filter = '';
            document.getElementById('mzoFilter').value = '';
            renderList(o.ref);
        }).catch(function (e) { toast('تعذّر البحث: ' + (e.message || ''), 'error'); });
    }

    function priceText(o) {
        return o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + ' د.ل' : esc(o.priceText) + ' <span class="mzo-off">(يحتاج تأكيد)</span>';
    }

    function renderList(highlight) {
        var list = document.getElementById('mzoList');
        var rows = state.orders.filter(function (o) { return !state.filter || o.status === state.filter; });
        document.getElementById('mzoMore').hidden = !state.more;
        if (!rows.length) { list.innerHTML = '<p class="mzo-muted">ما فيش طلبات' + (state.filter ? ' بالحالة هذي' : '') + '.</p>'; return; }
        list.innerHTML = rows.map(function (o) {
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
            return '<div class="mzo-row' + (highlight === o.ref ? ' hl' : '') + '" data-ref="' + esc(o.ref) + '">' +
                '<div class="mzo-row-head"><b dir="ltr" class="mzo-ref">' + esc(o.ref) + '</b>' +
                '<span class="mzo-status ' + st.cls + '">' + esc(st.label) + '</span>' +
                '<span class="mzo-muted">' + libyaTime(o.createdAt) + '</span></div>' +
                '<div>👤 ' + esc(c.name) + ' — <a href="' + esc(waLink(c.phone)) + '" target="_blank" rel="noopener" dir="ltr">' + esc(c.phone) + '</a>' + (c.city ? ' — ' + esc(c.city) : '') + '</div>' +
                '<div>📦 ' + esc(o.productName) + ' <span class="mzo-muted">(' + esc(o.productId) + ')</span> — ' + esc(o.duration) + '</div>' +
                '<div>💵 ' + priceText(o) + ' — ' + esc(o.methodLabel) + '</div>' +
                payLine(o) +
                (o.adminNote ? '<div class="mzo-note">📝 ' + esc(o.adminNote) + '</div>' : '') +
                '<div class="mzo-sale" data-sale-for="' + esc(o.ref) + '"></div>' +
                '<div class="mzo-actions">' + actions + '</div>' +
                '</div>';
        }).join('');
    }

    // صندوق الدفع (payments.js): على رقم مين، «دفعت»، مين أكد أو رفض
    var PAY_STATE = { none: 'لم يضغط «دفعت»', verifying: '⏳ ينتظر تحقق المندوب', confirmed: '✅ تأكد الدفع', rejected: '❌ رُفض', expired: '⌛ انتهى بلا دفع' };
    var PAY_HOW = { mine: 'شاف الرصيد', manager: 'اتصل بك', owner: 'اتصل بصاحب الرقم' };
    function payLine(o) {
        var p = o.pay, t = o.payTo;
        if (!p && !(o.waiting && o.waiting.open)) return '';
        var h = '<div class="mzo-pay">💳 ';
        if (!p) return h + '<span class="mzo-off">ينتظر مندوباً (' + (o.waiting.reason === 'closed' ? 'خارج الساعات' : 'لا مناوب') + ')</span></div>';
        h += esc(PAY_STATE[p.state] || p.state || '');
        if (t) h += ' — ' + (t.kind === 'manager' ? 'رقمك' : 'على رقم ' + esc(t.name || '')) + (p.net && t[p.net] ? ' <span dir="ltr">' + esc(t[p.net]) + '</span>' : '');
        if (p.sender) h += ' — من <span dir="ltr">' + esc(p.sender) + '</span>';
        if (p.txn) h += ' — عملية <span dir="ltr">' + esc(p.txn) + '</span>';
        if (p.confirmName) h += ' — أكده ' + esc(p.confirmName) + ' (' + esc(PAY_HOW[p.confirmHow] || '') + (p.confirmViaName ? ': ' + esc(p.confirmViaName) : '') + ')';
        if (p.state === 'rejected' && p.rejectName) h += ' — رفضه ' + esc(p.rejectName);
        if (p.warn) h += ' <span class="mzo-off">⚠️ رفع إثباتاً مزوّراً قبل (' + esc(p.warn) + ')</span>';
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
        });
    }

    function setStatus(o, st, btn) {
        btn.disabled = true;
        updateOrder(o, { status: st }).then(function () {
            toast('الطلب ' + o.ref + ': ' + STATUS[st].label, 'success');
        }).catch(function (e) {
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
                .catch(function (e) { toast('تعذّر الحفظ: ' + (e.message || ''), 'error'); });
        });
    }

    // تفاصيل المبيعة تنقرا من المبيعة نفسها (مش نسخة في الطلب): لو المدير عدّلها بعدين تبان صح
    function showSale(o) {
        var box = document.querySelector('.mzo-sale[data-sale-for="' + o.ref + '"]');
        if (!box) return;
        box.innerHTML = '<span class="mzo-muted">جاري التحميل...</span>';
        db.collection('transactions').doc(o.saleId).get().then(function (s) {
            if (!s.exists) { box.innerHTML = '<span class="mzo-off">المبيعة مش موجودة (انحذفت؟)</span>'; return; }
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
            if (!rows.length) { box.innerHTML = '<span class="mzo-muted">ما فيش مبيعات بدون رقم طلب قريبة من وقت الطلب.</span>'; return; }
            box.innerHTML = '<div class="mzo-muted">اختار المبيعة اللي تخص الطلب هذا:</div>' + rows.map(function (d) {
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
                    '\nالمبيعة: ' + (d.saleProduct || '') + ' — ' + (d.saleDuration || '') + '\n\nتربطهم برغم الفرق؟';
                var ask = (typeof Swal !== 'undefined') ? Swal.fire({ icon: 'warning', title: 'منتج أو مدة مختلفة', text: q, showCancelButton: true, confirmButtonText: 'اربط', cancelButtonText: 'إلغاء' })
                    .then(function (r) { return r.isConfirmed; }) : Promise.resolve(window.confirm(q));
                ask.then(function (yes) { if (yes) linkSale(o, saleId, btn, true); });
                return;
            }
            toast(m === 'order-used' ? 'الطلب مربوط بمبيعة من قبل' : m === 'sale-used' ? 'المبيعة هذي مربوطة بطلب ثاني'
                : m === 'code-sale' ? 'مبيعة بكود شركة ما تتربطش بطلب موقع' : m === 'bad-status' ? 'الطلب لازم يكون جديد أو مدفوع'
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
        sel.innerHTML = '<option value="">اختار المنتج...</option>' + items.map(function (x) {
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
        var id = document.getElementById('mzoProduct').value;
        var box = document.getElementById('mzoPriceTable');
        var save = document.getElementById('mzoPriceSave');
        var req = ++priceReq;
        save.hidden = true;
        priceCtx = null;
        if (!id) { box.innerHTML = ''; return; }
        var found = allProducts().filter(function (x) { return x.p.id === id; })[0];
        if (!found) { box.innerHTML = '<p class="mzo-off">المنتج مش موجود</p>'; return; }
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
                var why = !key ? 'المدة مش واضحة (اكتبها مثلاً «3 أشهر» أو «12 شهر»)' :
                    keyCount[key] > 1 ? 'في مدتين بنفس المعنى في المنتج — خلّي وحدة بس' :
                    base === null ? 'السعر الأساسي مش رقم واضح (اكتبه مثلاً «50 د.ل»)' : '';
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
        if (!isOwner()) { toast('أسعار طرق الدفع يبدّلها المالك بس', 'error'); return; }
        if (!priceCtx) return;
        var deltas = {};
        var bad = '';
        document.querySelectorAll('#mzoPriceTable .mzo-price-in').forEach(function (inp) {
            var row = priceCtx.rows[Number(inp.getAttribute('data-row'))];
            if (!row || !row.ok) return;
            var raw = String(inp.value || '').trim();
            if (!raw) return;
            var v = Number(raw);
            if (!isFinite(v) || v <= 0 || v > 100000) { bad = 'سعر غلط: ' + raw; return; }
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
                if (!ps.exists) throw new Error('المنتج مش موجود');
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
                toast('المنتج أو أسعار الطرق تبدلت من وقت ما فتحت الجدول (من هنا أو من مدير ثاني) — راجع الجدول الجديد واحفظ من جديد', 'error');
                if (priceCtx === ctx) renderPriceTable();
            } else toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error');
        }).then(function () { btn.disabled = false; });
    }

    // زر في أعلى لوحة المدير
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
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
    else addButton();
})();
