/**
 * لوحة المدير ← قسم «طلبات الموقع» (#mzoDock، panel-sections.js). صفحة بلا القسم: زر ونافذة كما كانت.
 *
 * تبويبان (تنظيم طلبه المالك 2026-12-25):
 *   1. «الطلبات» (كل المدراء): تنبيهات واتساب التي لم تصل، بحث برقم الطلب، تصفية بالحالة، وبطاقة لكل طلب
 *      (30 في الصفحة + «المزيد»)، ومفتاح تشغيل النظام (systemSettings/orders.enabled؛ متوقف = الموقع بالطريقة القديمة).
 *   2. «الأسعار» (المالك وحده): جدول واحد لكل منتج فيه سعر كل مدة بكل طريقة دفع ومعها USDT، ثم سعر USDT العام لكل قسم.
 *
 * - الطلب المربوط بمبيعة يبقى «تم» (يرجع وحده إن حُذفت المبيعة)، وتفاصيل المبيعة تُقرأ وقت العرض.
 * - مهلة الدفع 5 دقائق (payBy، طلب المالك 2026-12-25): طلب لم يُدفع يختفي من القائمة حين تنتهي، ويحذفه السيرفر.
 * - ربط يدوي لمبيعة مسجلة بلا رقم (من نسخة قديمة مثلاً) عن طريق السيرفر (adminLinkOrderSale).
 * - سعر كل طريقة دفع: المدير يكتب السعر النهائي، ويُحفظ فرقاً عن السعر الأساسي (product_pricing/{رقم المنتج}.deltas)،
 *   فإن تغيّر السعر الأساسي أو بدأ عرض تحركت الطرق كلها معه. وسعر USDT بالدولار ثابت مستقل (usd_pricing/current).
 */
(function () {
    'use strict';
    if (typeof db === 'undefined' || !db) return;

    var METHODS = [
        { key: 'cards', label: 'رصيد أو كروت' },
        { key: 'sadad', label: 'سداد' },
        { key: 'onepay', label: 'وان باي' },
        { key: 'lypay', label: 'لي باي' }
        // USDT عمود وحده بالدولار: لا فرق بالدينار
    ];
    var STATUS = {
        new: { label: 'جديد', cls: 'st-new' },
        paid: { label: 'مدفوع', cls: 'st-paid' },
        done: { label: 'تم', cls: 'st-done' },
        cancelled: { label: 'ملغى', cls: 'st-cancel' }
    };
    var STATUS_KEYS = ['new', 'paid', 'done', 'cancelled'];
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
    function ask(text, opts) {
        if (typeof window.showConfirm === 'function') return window.showConfirm(text, opts);
        return Promise.resolve(window.confirm(text));
    }
    function each(list, fn) { Array.prototype.forEach.call(list, fn); }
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

    function box(icon, title, hint, body) {
        return '<section class="mza-box"><div class="mza-box-head"><div><h4 class="mza-box-title"><i class="fas ' + icon + '"></i> ' + title + '</h4><p class="mza-hint">' + hint + '</p></div></div>' + body + '</section>';
    }

    function ensureModal() {
        if (document.getElementById('mzOrdersModal')) return;
        var host = dock();
        var inner =
            '<div class="mza-tabs" id="mzoTabs">' +
            '<button type="button" class="mza-tab active" data-mzo-tab="list"><i class="fas fa-list"></i><span>الطلبات</span></button>' +
            '<button type="button" class="mza-tab" data-mzo-tab="prices"><i class="fas fa-tags"></i><span>الأسعار حسب طريقة الدفع</span></button>' +
            '</div>' +
            '<div class="mzo-body">' +
            '<div class="mzo-pane" data-mzo-pane="list">' +
            '<div class="mzo-alerts" id="mzoAlerts" hidden></div>' +
            '<div class="mzo-tools"><div class="mzo-search"><input type="text" id="mzoSearch" class="staff-input" dir="ltr" placeholder="ابحث برقم الطلب: MZ-7K4P9X" maxlength="14">' +
            '<button type="button" id="mzoSearchBtn" title="بحث" aria-label="بحث"><i class="fas fa-search"></i></button></div>' +
            '<button type="button" class="mzo-btn ghost" id="mzoReload"><i class="fas fa-sync"></i> تحديث</button></div>' +
            '<div class="mza-chips" id="mzoChips"></div>' +
            '<div id="mzoList" class="mzo-list"></div>' +
            '<button type="button" class="mzo-btn ghost mzo-more" id="mzoMore" hidden>المزيد</button>' +
            '<div class="mzo-flag" id="mzoFlag"></div>' +
            '</div>' +
            '<div class="mzo-pane" data-mzo-pane="prices" hidden>' +
            box('fa-tags', 'سعر كل منتج بكل طريقة دفع', 'اختر المنتج ثم اكتب أسعاره. الخانة الفارغة تأخذ السعر الظاهر فيها: السعر الأساسي بالدينار، أو سعر القسم في عمود USDT. واكتب 0 في عمود USDT لإيقافه عن تلك المدة.',
                '<div class="mzo-prices"><div class="mzo-plist" id="mzoPlist"></div><div>' +
                '<select id="mzoProduct" class="staff-input mzo-psel" title="المنتج" aria-label="المنتج"></select>' +
                '<div id="mzoPriceTable"></div>' +
                '<div class="mzo-price-foot" id="mzoPriceFoot" hidden><p class="mza-foot">أسعار الدينار تتحرك مع السعر الأساسي ومع العروض بالفرق نفسه، أما سعر الدولار فثابت.</p>' +
                '<button type="button" class="mzo-btn" id="mzoPriceSave"><i class="fas fa-save"></i> حفظ أسعار هذا المنتج</button></div>' +
                '</div></div>') +
            box('fa-dollar-sign', 'سعر USDT العام لكل قسم (بالدولار)', 'يعمل لكل منتجات القسم، إلا منتجاً كتبت له سعر USDT خاصاً في الجدول السابق. ولا يتغيّر مع سعر الدينار ولا مع التخفيضات. الخانة الفارغة: USDT غير متاح لهذه المدة.',
                '<div id="mzoUsdBox"></div><div class="mzo-price-foot"><span></span><button type="button" class="mzo-btn" id="mzoUsdSave" hidden><i class="fas fa-save"></i> حفظ أسعار الأقسام</button></div>') +
            '</div>' +
            '</div>';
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
        document.getElementById('mzoChips').addEventListener('click', function (e) {
            var b = e.target.closest('[data-filter]');
            if (!b) return;
            state.filter = b.getAttribute('data-filter');
            renderList();
        });
        document.getElementById('mzoProduct').addEventListener('change', function () { pickProduct(this.value); });
        document.getElementById('mzoPlist').addEventListener('click', function (e) {
            var b = e.target.closest('[data-id]');
            if (b) pickProduct(b.getAttribute('data-id'));
        });
        document.getElementById('mzoPriceSave').addEventListener('click', savePrices);
        document.getElementById('mzoUsdSave').addEventListener('click', saveUsd);
        document.getElementById('mzoList').addEventListener('click', onListClick);
        // أسعار كُتبت ولم تُحفظ بعد: التنقل بين التبويبات والأقسام لا يعيد رسم جدولها
        document.getElementById('mzoPriceTable').addEventListener('input', function (e) { dirty.prices = true; markSet(e.target); });
        document.getElementById('mzoUsdBox').addEventListener('input', function () { dirty.usd = true; });
    }
    var dirty = { prices: false, usd: false };

    // سعر كل طريقة دفع للمالك بس (طلبه 2026-12-22، نفس قواعد Firestore)؛ بقية المدراء يشوفوا الطلبات بس
    function isOwner() { return !!(window.ADMIN_UID && uid() === window.ADMIN_UID); }

    function switchTab(tab) {
        var modal = document.getElementById('mzOrdersModal');
        if (tab === 'prices' && !isOwner()) tab = 'list';
        document.getElementById('mzoTabs').hidden = !isOwner();     // بقية المدراء لهم الطلبات وحدها
        each(modal.querySelectorAll('[data-mzo-tab]'), function (b) {
            var on = b.getAttribute('data-mzo-tab') === tab;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        each(modal.querySelectorAll('[data-mzo-pane]'), function (p) { p.hidden = p.getAttribute('data-mzo-pane') !== tab; });
        if (tab === 'prices') openPrices();
        else startTick();
    }

    /**
     * ظهر قسم «طلبات الموقع»: أول مرة نحمّل كل شيء، وبعدها تتجدد القائمة إن مضت دقيقة على تحميلها
     * (إلا إن كان المدير قد بحث عن طلب بعينه). تبويب الأسعار لا يُلمس: قد يكون فيه ما لم يُحفظ.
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
            var pane = box.parentNode;
            box.className = 'mzo-flag' + (on ? '' : ' is-off');
            if (on) pane.appendChild(box); else pane.insertBefore(box, pane.firstChild);
            box.innerHTML = '<span><b>نظام رقم الطلب ' + (on ? '<span class="mzo-on">يعمل</span>' : '<span class="mzo-off">متوقف</span>') + '.</b> ' +
                (on ? 'كل طلب من الموقع له رقم وسعر من السيرفر.' : 'يعمل الموقع الآن بالطريقة القديمة، من دون رقم طلب.') + '</span>' +
                '<button type="button" class="mzo-btn ' + (on ? 'ghost danger sm' : '') + '" id="mzoFlagBtn">' + (on ? 'إيقاف' : 'تشغيل') + '</button>';
            document.getElementById('mzoFlagBtn').addEventListener('click', function () {
                var btn = this;
                (on ? ask('إذا أوقفته عاد الموقع إلى الطريقة القديمة: لا رقم للطلب، ولا «ادفع الآن».', { title: 'إيقاف نظام رقم الطلب', okText: 'نعم، أوقفه' }) : Promise.resolve(true)).then(function (yes) {
                if (!yes) return;
                btn.disabled = true;
                db.collection('systemSettings').doc('orders').set({ enabled: !on, updatedAt: FV().serverTimestamp(), updatedBy: uid() }, { merge: true })
                    .then(function () {
                        toast(on ? 'تم إيقاف نظام رقم الطلب، وعاد الموقع إلى الطريقة القديمة' : 'تم تشغيل نظام رقم الطلب', 'success');
                        if (typeof logActivity === 'function') logActivity({ action: 'orders_flag', category: 'admin', severity: 'warning', title: on ? 'إيقاف نظام طلبات الموقع' : 'تشغيل نظام طلبات الموقع', details: {} });
                        loadFlag();
                    })
                    .catch(function (e) { btn.disabled = false; toast('تعذّر الحفظ: ' + (e.message || ''), 'error'); });
                });
            });
        }).catch(function () { box.innerHTML = '<span class="mzo-off">تعذّرت قراءة حالة نظام رقم الطلب</span>'; });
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
        if (o.waAt) return '<span class="mzo-pay">اختار العميل الدفع عبر الواتساب (يُحذف بعد 24 ساعة إن لم يُسجَّل بيعه)</span>';
        // أطول من 5 دقائق: طلب ينتظر مندوباً، وسطره في payText
        if (end - Date.now() > 5 * 60000 + 5000) return '';
        return '<span class="mzo-timer" data-ref="' + esc(o.ref) + '" data-end="' + end + '">لم يُدفع بعد، ويُحذف تلقائياً بعد <b dir="ltr">' + leftText(end - Date.now()) + '</b></span>';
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
                t.textContent = 'انتهت مهلة الدفع';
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
            renderChips();
        } else {
            row.parentNode.removeChild(row);
            if (!document.querySelector('#mzoList .mzo-row')) renderList(); else renderChips();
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
        renderChips();
        if (!rows.length) {
            list.innerHTML = '<p class="mzo-muted">' + (!state.filter ? 'لا توجد طلبات.' : 'لا توجد طلبات بحالة «' + STATUS[state.filter].label + '»' +
                (state.more ? ' في آخر ' + state.orders.length + ' طلباً. اضغط «المزيد» للبحث في الأقدم.' : '.')) + '</p>';
            return;
        }
        list.innerHTML = rows.map(function (o) { return rowHtml(o, highlight); }).join('');
        startTick();
    }

    /** أزرار التصفية ومعها عدد ما حُمّل من كل حالة («+» = توجد طلبات أقدم لم تُحمّل) */
    function renderChips() {
        var more = state.more ? '+' : '';
        document.getElementById('mzoChips').innerHTML = [''].concat(STATUS_KEYS).map(function (k) {
            var n = state.orders.filter(function (o) { return !k || o.status === k; }).length;
            return '<button type="button" class="mza-chip' + (state.filter === k ? ' active' : '') + '" data-filter="' + k + '">' +
                (k ? '<span class="mzo-chip-st ' + STATUS[k].cls + '"></span>' + STATUS[k].label : 'الكل') + '<b>' + n + (n && more) + '</b></button>';
        }).join('');
    }

    /** سطر في البطاقة: اسم المعلومة ثم قيمتها. قيمة فارغة = لا سطر */
    function info(label, html, cls) { return html ? '<div><dt>' + label + '</dt><dd' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</dd></div>' : ''; }

    function rowHtml(o, highlight) {
        var st = STATUS[o.status] || { label: o.status, cls: '' };
        var c = o.customer || {};
        var ref = ' data-ref="' + esc(o.ref) + '"';
        var act = function (name, icon, text, cls) {
            return '<button type="button" class="mzo-btn ghost sm' + (cls || '') + '" data-act="' + name + '"' + ref + '><i class="fas ' + icon + '"></i> ' + text + '</button>';
        };
        // الطلب المربوط بمبيعة حالته من المبيعة نفسها، فلا تتغيّر يدوياً
        var status = o.saleId ? '<span class="mzo-on"><i class="fas fa-link"></i> ' + esc(st.label) + ' — مربوط بمبيعة</span>' :
            '<div class="mza-seg" role="group" aria-label="حالة الطلب">' + STATUS_KEYS.map(function (k) {
                return '<button type="button" data-act="status" data-st="' + k + '"' + ref + ' aria-pressed="' + (k === o.status) + '">' + STATUS[k].label + '</button>';
            }).join('') + '</div>';
        var acts = (o.saleId ? act('sale', 'fa-receipt', 'تفاصيل المبيعة') : o.status === 'new' || o.status === 'paid' ? act('link', 'fa-link', 'ربط بمبيعة') : '') +
            act('note', 'fa-sticky-note', 'ملاحظة') +
            (o.saleId ? '' : act('delete', 'fa-trash-alt', 'حذف', ' danger'));
        return '<div class="mzo-row ' + st.cls + (highlight === o.ref ? ' hl' : '') + '"' + ref + '>' +
            '<div class="mzo-row-head"><b dir="ltr" class="mzo-ref">' + esc(o.ref) + '</b><span class="mzo-muted">' + libyaTime(o.createdAt) + '</span></div>' +
            '<dl class="mzo-info">' +
            info('العميل', esc(c.name) + (c.phone ? ' — <a href="' + esc(waLink(c.phone)) + '" target="_blank" rel="noopener" dir="ltr" title="محادثة واتساب">' + esc(c.phone) + '</a>' : '') + (c.city ? ' — ' + esc(c.city) : '')) +
            info('المنتج', esc(o.productName) + ' — ' + esc((window.mzOrderDur || String)(o.duration, o.bonusMonths))) +
            info('السعر', '<b>' + priceText(o) + '</b> — ' + esc(o.methodLabel)) +
            info('الدفع', [payText(o), timerLine(o)].filter(Boolean).join('<br>')) +
            info('الإلغاء', cancelText(o)) +
            info('ملاحظتك', esc(o.adminNote), 'mzo-note') +
            '</dl>' +
            '<div class="mzo-sale" data-sale-for="' + esc(o.ref) + '"></div>' +
            '<div class="mzo-actions">' + status + '<div class="mzo-acts">' + acts + '</div></div>' +
            '</div>';
    }

    // صندوق الدفع (payments.js): على رقم من، هل ضغط «دفعت»، ومن أكد أو رفض
    var PAY_STATE = {
        none: 'لم يضغط «دفعت»', verifying: '<b class="mzo-off">ينتظر تحقق المندوب</b>', confirmed: '<b class="mzo-on">تأكد الدفع</b>',
        rejected: '<b class="mzo-bad">رُفض</b>', expired: 'انتهى بلا دفع'
    };
    var PAY_HOW = { mine: 'رأى الرصيد', manager: 'اتصل بك', owner: 'اتصل بصاحب الرقم' };
    var CANCEL_BY = { customer: 'حذفه العميل', staff: 'ألغاه المندوب', admin: 'ألغاه المدير' };
    function cancelText(o) {
        if (o.status !== 'cancelled' || !o.cancelledBy) return '';
        return esc(CANCEL_BY[o.cancelledBy] || '') + (o.cancelledByName ? ' (' + esc(o.cancelledByName) + ')' : '') + ' — ' + libyaTime(o.cancelledAt) +
            // حذف المندوب لطلب فيه دفع: السبب إجباري ويظهر هنا (2026-12-25)
            (o.cancelReason ? '<br>السبب: ' + esc(o.cancelReason) + (o.cancelPayState === 'confirmed' ? ' <span class="mzo-off">(كان الدفع مؤكداً)</span>' : o.cancelPayState === 'verifying' ? ' <span class="mzo-off">(كان العميل قد ضغط «دفعت»)</span>' : '') : '');
    }
    function payText(o) {
        var p = o.pay, t = o.payTo;
        if (!p) return o.waiting && o.waiting.open ? '<span class="mzo-off">ينتظر مندوباً (' + (o.waiting.reason === 'closed' ? 'خارج ساعات العمل' : 'لا أحد في الخدمة') + ')</span>' : '';
        var h = PAY_STATE[p.state] || esc(p.state || '');
        if (p.kind === 'cards') h += ' — كروت ' + (p.net === 'madar' ? 'المدار' : 'ليبيانا') + ' (الصور على واتساب الصفحة)';
        // قبل «دفعت»: ظهرت له أرقام كل من في الخدمة. بعدها: رقم المندوب الذي حوّل إليه
        else if (t && t.kind === 'staff' && t.list && (p.state === 'none' || p.state === 'expired')) {
            h += ' — ظهرت له أرقام: ' + esc(t.list.map(function (x) { return x.name; }).filter(function (n, i, a) { return n && a.indexOf(n) === i; }).join('، '));
        } else if (t) h += ' — ' + (t.kind === 'manager' ? 'رقمك' : 'على رقم ' + esc(t.name || '')) + (p.net && t[p.net] ? ' <span dir="ltr">' + esc(t[p.net]) + '</span>' : '');
        if (p.sender) h += ' — من <span dir="ltr">' + esc(p.sender) + '</span>';
        if (p.txn) h += ' — عملية <span dir="ltr">' + esc(p.txn) + '</span>';
        if (p.confirmName) h += ' — أكده ' + esc(p.confirmName) + ' (' + esc(PAY_HOW[p.confirmHow] || '') + (p.confirmViaName ? ': ' + esc(p.confirmViaName) : '') + ')';
        if (p.state === 'rejected' && p.rejectName) h += ' — رفضه ' + esc(p.rejectName);
        if (p.warn) h += '<br><span class="mzo-bad">تنبيه: سبق أن رفع إثباتاً مزوّراً (' + esc(p.warn) + ')</span>';
        return h;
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
        if (o.status === st) return;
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
            box.innerHTML = 'المبيعة: ' + esc(t.product) + ' — ' + esc(t.duration) + ' — ' + esc(t.price) + ' د.ل — ' + esc(t.method) +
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

    var CAT_NAMES = { iptv: 'سيرفرات IPTV', smartApps: 'برامج الشاشات الذكية', vip: 'باقات VIP' };
    var priceDocs = { at: 0, usd: null, usdSaved: false, special: {} };

    /** أسعار الدولار الآن: المحفوظة، أو الافتراضية إن لم تُحفظ بعد */
    function usdDoc(s) {
        var d = s.exists ? (s.data() || {}) : null;
        return { saved: !!d, groups: d && d.groups ? d.groups : (window.MZ_USD_DEFAULT || {}), products: (d && d.products) || {} };
    }

    /** فتح تبويب الأسعار: ما كُتب ولم يُحفظ يبقى كما هو */
    function openPrices() {
        if (dirty.prices || dirty.usd || Date.now() - priceDocs.at < 60000) return;
        reloadPrices();
    }
    function reloadPrices() {
        priceDocs.at = Date.now();
        return Promise.all([
            db.collection('usd_pricing').doc('current').get(),
            db.collection('product_pricing').get().catch(function () { return { docs: [] }; }),
            sectionNames()
        ]).then(function (r) {
            priceDocs.usd = usdDoc(r[0]);
            priceDocs.special = {};
            r[1].docs.forEach(function (d) { if (hasPrices((d.data() || {}).deltas)) priceDocs.special[d.id] = true; });
            Object.keys(priceDocs.usd.products).forEach(function (id) { if (Object.keys(priceDocs.usd.products[id] || {}).length) priceDocs.special[id] = true; });
            fillProducts();
            if (!dirty.usd) renderUsd();
        }).catch(function (e) {
            priceDocs.at = 0;
            document.getElementById('mzoPriceTable').innerHTML = '<p class="mzo-off">تعذّر تحميل الأسعار: ' + esc((e && e.message) || '') + '</p>';
        });
    }
    function hasPrices(deltas) { return Object.keys(deltas || {}).some(function (k) { return Object.keys(deltas[k] || {}).length > 0; }); }

    /** أسماء الأقسام المضافة من الاستوديو (لا تُقرأ إلا إن وُجد منتج فيها) */
    function sectionNames() {
        if (!allProducts().some(function (x) { return !CAT_NAMES[x.cat]; })) return Promise.resolve();
        return db.collection('studioPublished').doc('current').get().then(function (s) {
            var secs = ((s.exists && s.data() && s.data().content) || {}).sections || {};
            Object.keys(secs).forEach(function (k) { if (secs[k] && secs[k].name) CAT_NAMES[k] = secs[k].name; });
        }).catch(function () { });
    }

    /** المنتجات مجمّعة حسب القسم: قائمة بجانب الجدول على الشاشة الكبيرة، وقائمة منسدلة على الهاتف */
    function fillProducts() {
        var sel = document.getElementById('mzoProduct');
        var cur = sel.value;
        var cats = [], by = {};
        allProducts().forEach(function (x) {
            if (!by[x.cat]) { by[x.cat] = []; cats.push(x.cat); }
            by[x.cat].push(x.p);
        });
        var known = ['iptv', 'smartApps', 'vip'];
        cats.sort(function (a, b) { var i = known.indexOf(a), j = known.indexOf(b); return (i < 0 ? 9 : i) - (j < 0 ? 9 : j); });
        var title = function (c) { return esc(CAT_NAMES[c] || (/^sec_/.test(c) ? 'قسم من الاستوديو' : c)); };
        sel.innerHTML = cats.map(function (c) {
            return '<optgroup label="' + title(c) + '">' + by[c].map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</optgroup>';
        }).join('');
        document.getElementById('mzoPlist').innerHTML = cats.map(function (c) {
            return '<h6>' + title(c) + '</h6>' + by[c].map(function (p) {
                return '<button type="button" data-id="' + esc(p.id) + '"><span>' + esc(p.name) + '</span>' + (priceDocs.special[p.id] ? '<small>أسعار خاصة</small>' : '') + '</button>';
            }).join('');
        }).join('');
        if (cur) sel.value = cur;
        if (!sel.value && sel.options.length) sel.selectedIndex = 0;
        if (!sel.options.length) priceDocs.at = 0;      // المنتجات لم تصل بعد: فتح التبويب مرة أخرى يعيد المحاولة
        renderPriceTable();
    }
    function markPicked(id) {
        document.getElementById('mzoProduct').value = id;
        each(document.querySelectorAll('#mzoPlist [data-id]'), function (b) { b.classList.toggle('active', b.getAttribute('data-id') === id); });
    }
    /** اختيار منتج آخر وفي الجدول أسعار لم تُحفظ: نسأل أولاً */
    function pickProduct(id) {
        if (priceCtx && priceCtx.id === id) { markPicked(id); return; }
        (dirty.prices ? ask('كتبت أسعاراً في «' + (priceCtx ? priceCtx.name : '') + '» ولم تحفظها.\nهل تريد تركها والانتقال إلى المنتج الآخر؟', { title: 'أسعار لم تُحفظ', okText: 'نعم، اتركها' }) : Promise.resolve(true)).then(function (yes) {
            if (!yes) { if (priceCtx) markPicked(priceCtx.id); return; }
            markPicked(id);
            renderPriceTable();
        });
    }
    /** سعر خاص مكتوب في الخانة: يُلوَّن ليُميَّز من السعر الذي تأخذه الخانة الفارغة */
    function markSet(inp) { if (inp && inp.classList && inp.classList.contains('mzo-price-in')) inp.classList.toggle('is-set', String(inp.value).trim() !== ''); }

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
        var foot = document.getElementById('mzoPriceFoot');
        var req = ++priceReq;
        foot.hidden = true;
        priceCtx = null;
        markPicked(id);
        if (!id) { box.innerHTML = '<p class="mzo-muted">لا توجد منتجات.</p>'; return; }
        var found = allProducts().filter(function (x) { return x.p.id === id; })[0];
        if (!found) { box.innerHTML = '<p class="mzo-off">المنتج غير موجود</p>'; return; }
        box.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        // الخطط من وثيقة المنتج نفسها (نفس ما يتأكد منه الحفظ ونفس ما يحسب منه السيرفر)
        Promise.all([
            db.collection('product_pricing').doc(id).get(), db.collection('products').doc(id).get(), db.collection('usd_pricing').doc('current').get()
        ]).then(function (res) {
            if (req !== priceReq || document.getElementById('mzoProduct').value !== id) return;
            var s = res[0];
            var deltas = (s.exists && s.data() && s.data().deltas) || {};
            if (res[1].exists) found = { cat: found.cat, p: Object.assign({}, found.p, { plans: (res[1].data() || {}).plans || [] }) };
            var vip = isVip(found.cat, found.p);
            var methods = METHODS.filter(function (m) { return !vip || m.key !== 'cards'; });
            var plans = found.p.plans || [];
            var keyCount = {};
            plans.forEach(function (pl) { var k = _planDurationKey(pl.duration); if (k) keyCount[k] = (keyCount[k] || 0) + 1; });
            var usd = usdDoc(res[2]);
            var usdNow = usd.products[id] || {};
            var group = window.mzUsdGroup ? window.mzUsdGroup(found.cat, found.p.name) : '';
            priceCtx = { id: id, name: found.p.name, methods: methods, rows: [], keep: deltas, usdKeep: usdNow };
            var html = '<h5 class="mzo-ptitle">' + esc(found.p.name) + '</h5><table class="mzo-grid"><thead><tr><th>المدة</th><th>السعر الأساسي</th>' +
                methods.map(function (m) { return '<th>' + esc(m.label) + '</th>'; }).join('') + '<th class="mzo-usd-col">USDT ($)</th></tr></thead><tbody>';
            plans.forEach(function (pl, i) {
                var key = _planDurationKey(pl.duration);
                var base = _planPriceNumber(pl.price);
                var twice = key && keyCount[key] > 1;
                var why = !key ? 'المدة غير واضحة (اكتبها مثلاً «3 أشهر» أو «12 شهر»)' :
                    twice ? 'في المنتج مدتان بالمعنى نفسه. أبقِ واحدة فقط' :
                    base === null ? 'السعر الأساسي ليس رقماً واضحاً (اكتبه مثلاً «50 د.ل»)' : '';
                priceCtx.rows.push({ key: key, base: base, ok: !why, usd: !!key && !twice, duration: pl.duration, priceText: pl.price });
                html += '<tr><td>' + esc(window.mzDur ? window.mzDur(pl.duration) : pl.duration) + '</td><td class="mzo-base" data-th="السعر الأساسي">' + esc(pl.price) + '</td>';
                if (why) {
                    html += '<td colspan="' + (methods.length + (key && !twice ? 0 : 1)) + '" class="mzo-off mzo-wide">' + esc(why) + '</td>';
                } else {
                    methods.forEach(function (m) {
                        var d = deltas[key] && isFinite(Number(deltas[key][m.key])) ? Number(deltas[key][m.key]) : 0;
                        var val = d ? Math.round((base + d) * 100) / 100 : '';
                        html += '<td data-th="' + esc(m.label) + '"><input type="number" class="staff-input mzo-price-in' + (val === '' ? '' : ' is-set') + '" min="0.25" step="0.25" data-row="' + i + '" data-m="' + m.key + '" value="' + val + '" placeholder="' + base + '" aria-label="' + esc(m.label + '، ' + pl.duration) + '"></td>';
                    });
                }
                if (key && !twice) {
                    var own = usdVal(usdNow[key]), gen = group ? usdVal(usd.groups[group + '_' + key]) : '';
                    html += '<td class="mzo-usd-col" data-th="USDT ($)"><input type="number" class="staff-input mzo-price-in mzo-usd-p' + (own === '' ? '' : ' is-set') + '" min="0" step="0.5" dir="ltr" data-k="' + key + '" value="' + esc(own) + '" placeholder="' + esc(gen === '' ? 'غير متاح' : gen) + '" aria-label="' + esc('USDT، ' + pl.duration) + '"></td>';
                }
                html += '</tr>';
            });
            box.innerHTML = plans.length ? html + '</tbody></table>' : '<h5 class="mzo-ptitle">' + esc(found.p.name) + '</h5><p class="mzo-muted">لا توجد باقات لهذا المنتج بعد. أضفها من الاستوديو.</p>';
            foot.hidden = !priceCtx.rows.some(function (r) { return r.ok || r.usd; });
        }).catch(function (e) { if (req === priceReq) box.innerHTML = '<p class="mzo-off">' + esc(e.message || '') + '</p>'; });
    }

    /** سعر الدولار من خانة: فارغ = null، وغير الصحيح يُسجَّل في out.bad */
    function usdNum(inp, out) {
        var raw = String(inp.value || '').trim();
        if (!raw) return null;
        var v = Number(raw);
        if (!isFinite(v) || v < 0 || v > 10000) { out.bad = out.bad || ('سعر غير صحيح: ' + raw); return null; }
        return Math.round(v * 100) / 100;
    }

    /** يحفظ أسعار المنتج كلها معاً: فروق الدينار (product_pricing) واستثناءات الدولار (usd_pricing)، أو لا شيء */
    function savePrices() {
        if (!isOwner()) { toast('أسعار طرق الدفع يعدّلها المالك فقط', 'error'); return; }
        if (!priceCtx) return;
        var deltas = {}, usd = {}, out = { bad: '' };
        each(document.querySelectorAll('#mzoPriceTable .mzo-price-in[data-m]'), function (inp) {
            var row = priceCtx.rows[Number(inp.getAttribute('data-row'))];
            if (!row || !row.ok) return;
            var raw = String(inp.value || '').trim();
            if (!raw) return;
            var v = Number(raw);
            if (!isFinite(v) || v <= 0 || v > 100000) { out.bad = 'سعر غير صحيح: ' + raw; return; }
            var cents = Math.round(v * 100) - Math.round(row.base * 100);
            if (!cents) return;
            (deltas[row.key] = deltas[row.key] || {})[inp.getAttribute('data-m')] = cents / 100;
        });
        each(document.querySelectorAll('#mzoPriceTable .mzo-usd-p'), function (inp) {
            var v = usdNum(inp, out);
            if (v !== null) usd[inp.getAttribute('data-k')] = v;
        });
        if (out.bad) { toast(out.bad, 'error'); return; }
        var ctx = priceCtx;
        // استثناء دولار لمدة ليست في المنتج الآن (مدة حُذفت مؤقتاً): يبقى كما هو
        Object.keys(ctx.usdKeep).forEach(function (k) { if (!ctx.rows.some(function (r) { return r.usd && r.key === k; })) usd[k] = ctx.usdKeep[k]; });
        var same = function (a, b) { return JSON.stringify(mzoSorted(a || {})) === JSON.stringify(mzoSorted(b || {})); };
        var btn = document.getElementById('mzoPriceSave');
        btn.disabled = true;
        // الفرق محسوب من السعر الأساسي الذي في الجدول: نتأكد داخل المعاملة أن شيئاً لم يتغيّر منذ فتحه
        db.runTransaction(function (tx) {
            var pricingRef = db.collection('product_pricing').doc(ctx.id), usdRef = db.collection('usd_pricing').doc('current');
            return Promise.all([tx.get(db.collection('products').doc(ctx.id)), tx.get(pricingRef), tx.get(usdRef)]).then(function (got) {
                var ps = got[0], pr = got[1], now = usdDoc(got[2]);
                if (!ps.exists) throw new Error('المنتج غير موجود');
                // حُفظت أسعار هذا المنتج من جهاز آخر منذ فُتح الجدول: لا نمسحها
                if (!same((pr.exists && pr.data() && pr.data().deltas) || {}, ctx.keep) || !same(now.products[ctx.id], ctx.usdKeep)) throw new Error('stale-base');
                var plans = (ps.data() || {}).plans || [];
                var is = plans.map(function (pl) { return pl ? _planDurationKey(pl.duration) + '|' + _planPriceNumber(pl.price) : ''; });
                var was = ctx.rows.map(function (r) { return r.key + '|' + r.base; });
                if (is.join(',') !== was.join(',')) throw new Error('stale-base');
                if (!same(deltas, ctx.keep)) tx.set(pricingRef, { deltas: deltas, updatedAt: FV().serverTimestamp(), updatedBy: uid() });
                if (!same(usd, ctx.usdKeep)) {
                    if (Object.keys(usd).length) now.products[ctx.id] = usd; else delete now.products[ctx.id];
                    tx.set(usdRef, { groups: now.groups, products: now.products, updatedAt: FV().serverTimestamp(), updatedBy: uid() });
                }
            });
        }).then(function () {
            toast('تم حفظ أسعار «' + ctx.name + '»', 'success');
            if (typeof logActivity === 'function') logActivity({ action: 'method_prices_saved', category: 'admin', severity: 'info', title: 'تعديل أسعار طرق الدفع: ' + ctx.name, details: { productId: ctx.id, deltas: deltas, usd: usd } });
            dirty.prices = false;
            return reloadPrices();
        }).catch(function (e) {
            if (String(e && e.message) === 'stale-base') {
                toast('تغيّر المنتج أو أسعاره بعد أن فتحت الجدول. راجع الجدول الجديد ثم احفظ مرة أخرى', 'error');
                if (priceCtx === ctx) renderPriceTable();
            } else toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error');
        }).then(function () { btn.disabled = false; });
    }

    // ------------------------------------------------------------------ سعر USDT العام لكل قسم (طلب المالك 2026-12-25)
    // usd_pricing/current = { groups: {iptv_3m: 5, ...}, products: {رقم المنتج: {'3m': 15}} } — نفس functions/usd.js
    var USD_GROUPS = [
        { key: 'iptv', label: 'سيرفرات IPTV' },
        { key: 'smart', label: 'برامج الشاشات الذكية' },
        { key: 'vip1', label: 'VIP 1' },
        { key: 'vip2', label: 'VIP 2' }
    ];
    var USD_KEYS = [['1m', 'شهر'], ['3m', '3 أشهر'], ['6m', '6 أشهر'], ['12m', '12 شهر'], ['life', 'مدى الحياة']];
    function usdVal(v) { return v === null || v === undefined || v === '' ? '' : v; }

    function renderUsd() {
        dirty.usd = false;
        var groups = priceDocs.usd.groups;
        document.getElementById('mzoUsdBox').innerHTML = '<table class="mzo-grid"><thead><tr><th>القسم</th>' + USD_KEYS.map(function (k) { return '<th>' + k[1] + '</th>'; }).join('') + '</tr></thead><tbody>' +
            USD_GROUPS.map(function (g) {
                return '<tr><td>' + esc(g.label) + '</td>' + USD_KEYS.map(function (k) {
                    return '<td data-th="' + k[1] + '"><input type="number" class="staff-input mzo-price-in mzo-usd-g" min="0" step="0.5" dir="ltr" data-k="' + g.key + '_' + k[0] + '" value="' + esc(usdVal(groups[g.key + '_' + k[0]])) + '" placeholder="—" aria-label="' + esc(g.label + '، ' + k[1]) + '"></td>';
                }).join('') + '</tr>';
            }).join('') + '</tbody></table>';
        document.getElementById('mzoUsdSave').hidden = false;
    }

    function saveUsd() {
        if (!isOwner()) { toast('أسعار الدولار يعدّلها المالك فقط', 'error'); return; }
        var groups = {}, out = { bad: '' };
        each(document.querySelectorAll('#mzoUsdBox .mzo-usd-g'), function (i) {
            var v = usdNum(i, out);
            if (v !== null && v > 0) groups[i.getAttribute('data-k')] = v;
        });
        if (out.bad) { toast(out.bad, 'error'); return; }
        var btn = document.getElementById('mzoUsdSave');
        btn.disabled = true;
        var ref = db.collection('usd_pricing').doc('current');
        // الأسعار الخاصة للمنتجات في المستند نفسه: تُقرأ داخل المعاملة وتبقى كما هي
        db.runTransaction(function (tx) {
            return tx.get(ref).then(function (s) {
                tx.set(ref, { groups: groups, products: usdDoc(s).products, updatedAt: FV().serverTimestamp(), updatedBy: uid() });
            });
        }).then(function () {
            toast('تم حفظ أسعار USDT للأقسام', 'success');
            if (typeof logActivity === 'function') logActivity({ action: 'usd_prices_saved', category: 'admin', severity: 'info', title: 'تعديل أسعار USDT بالدولار', details: { groups: groups } });
            dirty.usd = false;
            // الخانات الفارغة في جدول المنتج تعرض سعر القسم: تتجدد، إلا إن كان فيه ما لم يُحفظ
            if (!dirty.prices) return reloadPrices();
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
