/**
 * لوحة المدير ← قسم «المناوبات والدفع» (#mzpDock، panel-sections.js) — functions/payments.js.
 * صفحة بلا القسم: زر ونافذة كما كانت.
 *
 * تبويب «الإعدادات» (المالك وحده — هذي وين تمشي الفلوس):
 *   - مفتاح صندوق الدفع للعملاء (systemSettings/orders.payBox؛ يحتاج نظام رقم الطلب شغّال)
 *   - ساعات العمل، المشرف، المناديب وأرقامهم (ليبيانا / المدار، تقليب بين أكثر من رقم)،
 *     أرقام المدير (سداد / وان باي / لي باي / USDT)، المناوبات (للتنبيه لو تأخر المندوب)
 *   - الرقم السري لكل مندوب (4 أرقام، يتحفظ مشفّراً؛ اللوحة تعرف بس «محدد / غير محدد»)
 * تبويب «سجل الخدمة» (كل المدراء): من في الخدمة الآن + إيقاف أي منهم، سجل الدخول والخروج، مبيعات خارج الخدمة.
 */
(function () {
    'use strict';
    if (typeof db === 'undefined' || !db) return;

    var MANAGER = [
        // طلب المالك 2026-12-25: سداد برقم المدار فقط، وان باي برقم الحساب، لي باي برقم حساب لي باي،
        // USDT بمعرّف باينانس أو بعنوان المحفظة (BEP20 / TRC20)
        { key: 'sadad', label: 'سداد — رقم المدار (09XXXXXXXX)' },
        { key: 'onepay', label: 'وان باي — رقم الحساب' },
        { key: 'lypay', label: 'لي باي — رقم حساب لي باي' },
        { key: 'usdt', label: 'USDT — معرّف باينانس (Binance ID)' },
        { key: 'usdtBep20', label: 'USDT — عنوان محفظة BNB (BEP20)', wallet: '0x100d1277779d629ba80d878f60990625c5152f8b' },
        { key: 'usdtTrc20', label: 'USDT — عنوان محفظة TRX (TRC20)', wallet: 'TAcz7JU15Q2avtHUXDdNdK6Kc6NagN8dhm' },
        // يظهران للعميل تحت رقم وان باي ولي باي ليتأكد منهما قبل التحويل (حقل فارغ = الافتراضي)
        { key: 'holder', label: 'اسم الحساب (وان باي ولي باي)', def: 'ابراهيم المزوغي' },
        { key: 'bank', label: 'المصرف (وان باي ولي باي)', def: 'مصرف الصحاري' }
    ];
    var END_REASON = { takeover: 'استلمها مندوب آخر', manual: 'أوقفها بنفسه', admin: 'أوقفها المدير', auto: 'خروج تلقائي' };
    var st = { staff: [], cfg: null, pins: {}, shifts: [] };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function toast(msg, type) { if (typeof showToast === 'function') showToast(msg, type || 'info'); else alert(msg); }
    function uid() { return auth && auth.currentUser ? auth.currentUser.uid : ''; }
    function isOwner() { return !!(window.ADMIN_UID && uid() === window.ADMIN_UID); }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function libyaTime(ms, withDay) {
        if (!ms) return '—';
        var d = new Date(ms + 2 * 3600 * 1000);
        return (withDay ? pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + ' ' : '') + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    }
    // الوقت داخل نص عربي: يتقلب بدون عزل الاتجاه
    function tm(ms, withDay) { return '<bdi dir="ltr">' + esc(libyaTime(ms, withDay)) + '</bdi>'; }
    function dur(a, b) {
        if (!a || !b) return '';
        var m = Math.round((b - a) / 60000);
        return Math.floor(m / 60) + ' ساعة و' + (m % 60) + ' د';
    }
    function latin(v) { return String(v || '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }); }
    function nums(text) {
        return latin(text).split(/[\s,،;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    function fnErr(e) {
        var m = String((e && e.message) || '');
        if (/permission|المالك/.test(m) || String(e && e.code).indexOf('permission') !== -1) return 'هذه العملية للمالك فقط.';
        if (m === 'not-staff') return 'الحساب ليس حساب مندوب.';
        if (m === 'internal' || String(e && e.code).indexOf('not-found') !== -1) return 'دوال الدفع غير منشورة على السيرفر بعد.';
        return m || 'تعذّر الاتصال.';
    }

    // ------------------------------------------------------------------ النافذة

    var SEC = 'duty';
    function dock() { return document.getElementById('mzpDock'); }

    function ensureModal() {
        if (document.getElementById('mzPayAdminModal')) return;
        var host = dock();
        var inner =
            '    <div class="staff-rules-tabs-nav">' +
            '      <button type="button" class="staff-rules-tab-btn" data-mzp-tab="log"><i class="fas fa-history"></i> سجل الخدمة</button>' +
            '      <button type="button" class="staff-rules-tab-btn" data-mzp-tab="cfg"><i class="fas fa-cog"></i> الأرقام والإعدادات</button>' +
            '    </div>' +
            '    <div class="mzo-body">' +
            '      <div class="mzo-pane" data-mzp-pane="log">' +
            '        <div class="mzo-flag" id="mzpNow"></div>' +
            '        <h4 class="mzp-h">سجل الدخول والخروج (آخر 60)</h4><div id="mzpLog"></div>' +
            '        <h4 class="mzp-h">مبيعات سُجّلت خارج الخدمة (آخر 100 مبيعة)</h4>' +
            '        <p class="mzo-help">مبيعة سُجّلت وصاحبها ليس في الخدمة وقتها. المشرف مستثنى. هذا تنبيه للمراجعة فقط، ولا تُعدَّل المبيعة نفسها.</p>' +
            '        <div id="mzpOff"></div>' +
            '      </div>' +
            '      <div class="mzo-pane" data-mzp-pane="cfg" hidden><div id="mzpCfg"></div></div>' +
            '    </div>';
        var html = host
            ? '<div id="mzPayAdminModal" class="mzo-docked"><h3 class="mzs-title"><i class="fas fa-user-clock"></i> المناوبات والدفع</h3>' + inner + '</div>'
            : '<div id="mzPayAdminModal" class="modal">' +
            '  <div class="modal-content staff-rules-modal-content mzo-modal">' +
            '    <div class="modal-header staff-rules-modal-header">' +
            '      <h2 class="staff-rules-modal-title"><i class="fas fa-user-clock icon-sky"></i> المناوبات والدفع</h2>' +
            '      <span class="close-modal edit-balances-modal-close" id="mzpClose">&times;</span>' +
            '    </div>' + inner +
            '  </div>' +
            '</div>';
        var wrap = document.createElement('div');
        wrap.innerHTML = html;
        (host || document.body).appendChild(wrap.firstChild);
        var modal = document.getElementById('mzPayAdminModal');
        if (!host) {
            document.getElementById('mzpClose').addEventListener('click', close);
            modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
        }
        // إعدادات كُتبت ولم تُحفظ بعد: الذهاب إلى «سجل الخدمة» أو إلى قسم آخر ثم العودة لا يمسحها
        var cfgBox = document.getElementById('mzpCfg');
        ['input', 'change'].forEach(function (ev) { cfgBox.addEventListener(ev, function () { st.dirty = true; }); });
        modal.querySelectorAll('[data-mzp-tab]').forEach(function (b) {
            b.addEventListener('click', function () { switchTab(b.getAttribute('data-mzp-tab')); });
        });
    }
    function switchTab(tab) {
        var modal = document.getElementById('mzPayAdminModal');
        if (tab === 'cfg' && !isOwner()) tab = 'log';
        var cfgTab = modal.querySelector('[data-mzp-tab="cfg"]');
        if (cfgTab) cfgTab.hidden = !isOwner();
        modal.querySelectorAll('[data-mzp-tab]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mzp-tab') === tab); });
        modal.querySelectorAll('[data-mzp-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-mzp-pane') !== tab; });
        if (tab === 'cfg') { if (!st.dirty) loadConfig(); }
        else { st.logAt = Date.now(); loadLog(); }
    }

    /** ظهر قسم «المناوبات والدفع»: أول مرة على «سجل الخدمة» (من في الخدمة الآن)، وبعدها يتجدد المعروض إن مضت دقيقة */
    function show() {
        ensureModal();
        if (!st.logAt) { switchTab('log'); return; }
        var onLog = !document.querySelector('#mzPayAdminModal [data-mzp-pane="log"]').hidden;
        if (Date.now() - (onLog ? st.logAt : st.cfgAt || 0) < 60000) return;
        switchTab(onLog ? 'log' : 'cfg');       // إعدادات لم تُحفظ بعد لا تُمسح (st.dirty)
    }

    function open() {
        if (dock()) { if (window.mzSections) window.mzSections.open(SEC); show(); return; }
        ensureModal();
        document.getElementById('mzPayAdminModal').style.display = 'flex';
        switchTab(isOwner() ? 'cfg' : 'log');
    }
    function close() {
        var m = document.getElementById('mzPayAdminModal');
        if (m && !dock()) m.style.display = 'none';
    }
    window.openPayAdminModal = open;

    function loadStaff() {
        return db.collection('customers').where('role', '==', 'staff').get().then(function (s) {
            st.staff = s.docs.map(function (d) {
                var x = d.data() || {};
                return { uid: d.id, name: (x.firstName || String(x.name || '').split(' ')[0] || 'مندوب').trim() };
            });
            return st.staff;
        });
    }
    function nameOf(u) {
        var f = st.staff.filter(function (x) { return x.uid === u; })[0];
        if (f) return f.name;
        var c = st.cfg && (st.cfg.staff || []).filter(function (x) { return x.uid === u; })[0];
        return c ? c.name : (u ? u.slice(0, 6) + '…' : '—');
    }

    // ------------------------------------------------------------------ سجل الخدمة

    /** من في الخدمة الآن، الأقدم أولاً (duty/current.on؛ والمستند القديم فيه مناوب واحد) */
    function onDutyList(d) {
        if (d.on) return Object.keys(d.on).map(function (u) { return { uid: u, name: d.on[u].name || '', since: d.on[u].since || 0 }; })
            .sort(function (a, b) { return a.since - b.since; });
        return d.uid ? [{ uid: d.uid, name: d.name || '', since: d.since || 0 }] : [];
    }

    function loadLog() {
        var now = document.getElementById('mzpNow');
        now.innerHTML = '<span class="mzo-muted">جاري التحميل...</span>';
        Promise.all([
            loadStaff().catch(function () { return []; }),
            db.collection('duty').doc('current').get(),
            db.collection('duty_log').orderBy('start', 'desc').limit(60).get(),
            db.collection('sale_duty').orderBy('at', 'desc').limit(100).get(),
            db.collection('pay_config').doc('current').get()
        ]).then(function (r) {
            st.cfg = r[4].exists ? r[4].data() : null;
            var on = onDutyList(r[1].exists ? r[1].data() || {} : {});
            now.innerHTML = '<div class="mzo-flag-text"><b>في الخدمة الآن' + (on.length > 1 ? ' (' + on.length + ')' : '') + ': ' + (on.length ? '' : '<span class="mzo-off">لا أحد</span>') + '</b>' +
                on.map(function (x, i) {
                    return '<div class="mzp-on-row"><span><span class="mzo-on">' + esc(x.name) + '</span> منذ ' + tm(x.since, true) + '</span>' +
                        '<button type="button" class="mzo-btn danger sm" data-stop="' + i + '">إيقاف خدمته</button></div>';
                }).join('') +
                '<span class="mzo-muted">' + (st.cfg ? 'ساعات العمل: ' + esc(st.cfg.hours.start) + ' ← ' + esc(st.cfg.hours.end) : 'النظام لم يُضبط بعد (تبويب الأرقام والإعدادات).') + '</span></div>';
            now.querySelectorAll('[data-stop]').forEach(function (stop) {
                stop.addEventListener('click', function () {
                    var x = on[Number(stop.getAttribute('data-stop'))];
                    if (!confirm('إيقاف خدمة «' + x.name + '» الآن؟ ستختفي أرقامه من صندوق الدفع.')) return;
                    stop.disabled = true;
                    functions.httpsCallable('staffDuty', { timeout: 15000 })({ action: 'stop', uid: x.uid }).then(function () {
                        toast('تم إيقاف خدمة ' + x.name, 'success');
                        loadLog();
                    }).catch(function (e) { stop.disabled = false; toast(fnErr(e), 'error'); });
                });
            });

            var rows = r[2].docs.map(function (x) { return x.data() || {}; });
            document.getElementById('mzpLog').innerHTML = rows.length ? '<table class="mzo-table"><thead><tr><th>المندوب</th><th>دخول</th><th>خروج</th><th>المدة</th><th>كيف خرج</th></tr></thead><tbody>' +
                rows.map(function (x) {
                    var how = x.end ? (END_REASON[x.endReason] || '') + (x.takenByName ? ' (' + esc(x.takenByName) + ')' : '') : '<span class="mzo-on">في الخدمة</span>';
                    return '<tr><td>' + esc(x.name) + (x.inHours === false ? ' <small class="mzo-muted">(بدأ خارج الساعات)</small>' : '') + '</td><td>' + tm(x.start, true) +
                        '</td><td>' + (x.end ? tm(x.end, true) : '—') + '</td><td>' + dur(x.start, x.end) + '</td><td>' + how + '</td></tr>';
                }).join('') + '</tbody></table>' : '<p class="mzo-muted">لا يوجد سجل بعد.</p>';

            var off = r[3].docs.map(function (x) { var o = x.data() || {}; o.id = x.id; return o; }).filter(function (o) { return !o.onDuty && !o.exempt; });
            document.getElementById('mzpOff').innerHTML = off.length ? '<table class="mzo-table"><thead><tr><th>المندوب</th><th>الوقت</th><th>من كان في الخدمة</th></tr></thead><tbody>' +
                off.map(function (o) {
                    return '<tr><td>' + esc(nameOf(o.staffId)) + '</td><td>' + tm(o.at, true) + '</td><td>' + esc(o.dutyName || 'لا أحد') + '</td></tr>';
                }).join('') + '</tbody></table>' : '<p class="mzo-muted">لا توجد مبيعات خارج الخدمة.</p>';
        }).catch(function (e) {
            now.innerHTML = '<span class="mzo-off">تعذّر التحميل: ' + esc((e && e.message) || '') + '</span>';
        });
    }

    // ------------------------------------------------------------------ الإعدادات (المالك)

    function loadConfig() {
        st.dirty = false;
        st.cfgAt = Date.now();
        var box = document.getElementById('mzpCfg');
        box.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        Promise.all([
            loadStaff(),
            db.collection('pay_config').doc('current').get(),
            db.collection('pay_config').doc('pins').get(),
            db.collection('systemSettings').doc('orders').get()
        ]).then(function (r) {
            st.cfg = r[1].exists ? r[1].data() : null;
            st.pins = r[2].exists ? r[2].data() || {} : {};
            var flags = r[3].exists ? r[3].data() || {} : {};
            st.shifts = ((st.cfg && st.cfg.shifts) || [
                { start: '09:00', end: '15:00', uids: [] }, { start: '15:00', end: '21:00', uids: [] }, { start: '21:00', end: '02:00', uids: [] }
            ]).map(function (s) { return { start: s.start, end: s.end, uids: (s.uids || []).slice() }; });
            renderConfig(box, flags);
        }).catch(function (e) { box.innerHTML = '<p class="mzo-off">تعذّر التحميل: ' + esc((e && e.message) || '') + '</p>'; });
    }

    function renderConfig(box, flags) {
        var cfg = st.cfg || {};
        var hours = cfg.hours || { start: '09:00', end: '02:00' };
        var inList = {};
        (cfg.staff || []).forEach(function (s) { inList[s.uid] = s; });
        var payOn = flags.enabled === true && flags.payBox === true;
        var h = '';
        h += '<div class="mzo-flag"><div class="mzo-flag-text"><b>صندوق الدفع للعملاء: ' + (payOn ? '<span class="mzo-on">يعمل</span>' : '<span class="mzo-off">متوقف</span>') + '</b>' +
            '<span class="mzo-muted">' + (flags.enabled !== true ? 'فعّل «نظام رقم الطلب» من «طلبات الموقع» أولاً.' :
                payOn ? 'يرى العميل «ادفع الآن» بأرقام من في الخدمة ثم يضغط «دفعت». الطلب الذي لا يُدفع خلال 5 دقائق يُحذف تلقائياً.' : 'يُكمل العميل عبر واتساب بالطريقة الحالية.') + '</span></div>' +
            '<button type="button" class="mzo-btn ' + (payOn ? 'danger' : '') + '" id="mzpPayBox"' + (flags.enabled !== true && !payOn ? ' disabled' : '') + '>' + (payOn ? 'إيقاف' : 'تشغيل') + '</button></div>';

        h += '<h4 class="mzp-h">ساعات العمل (توقيت ليبيا)</h4><div class="mzo-tools">' +
            '<label class="mzp-inline">من <input type="text" class="staff-input mzp-time" id="mzpStart" dir="ltr" maxlength="5" value="' + esc(hours.start) + '"></label>' +
            '<label class="mzp-inline">إلى <input type="text" class="staff-input mzp-time" id="mzpEnd" dir="ltr" maxlength="5" value="' + esc(hours.end) + '"></label>' +
            '<span class="mzo-muted">مثال: 09:00 ← 02:00 (يُسمح بما بعد منتصف الليل)</span></div>';

        h += '<h4 class="mzp-h">المناديب وأرقامهم</h4><p class="mzo-help">حدّد المناديب الذين يدخلون الخدمة، واكتب أرقامهم (افصل بين الأرقام بفاصلة أو سطر جديد). يستطيع أكثر من مندوب أن يكونوا في الخدمة معاً، وتظهر للعميل أرقامهم كلها، ويتبدّل ترتيبها بين الطلبات. ويستطيع كل مندوب أن يغيّر رقمه من نافذة الخدمة برقمه السري، ويظهر تغييره هنا. يصل إلى المشرف كل تنبيه وكل تأخير، ولا تُعلَّم مبيعاته «خارج الخدمة».</p>';
        h += '<div class="mzp-staff">';
        st.staff.forEach(function (s) {
            var c = inList[s.uid];
            var pin = st.pins[s.uid];
            h += '<div class="mzp-card' + (c ? ' on' : '') + '" data-uid="' + esc(s.uid) + '">' +
                '<div class="mzp-card-head"><label><input type="checkbox" class="mzp-in"' + (c ? ' checked' : '') + '> <b>' + esc(s.name) + '</b></label>' +
                '<label class="mzp-sup"><input type="radio" name="mzpSup" value="' + esc(s.uid) + '"' + (cfg.supervisorUid === s.uid ? ' checked' : '') + '> مشرف</label></div>' +
                '<label class="mzp-lab">الاسم الظاهر</label><input type="text" class="staff-input mzp-name" maxlength="40" value="' + esc(c ? c.name : s.name) + '">' +
                (c && c.selfAt ? '<p class="mzp-self"><i class="fas fa-sync-alt"></i> غيّر رقمه بنفسه: ' + tm(c.selfAt, true) + '</p>' : '') +
                '<label class="mzp-lab">أرقام ليبيانا</label><textarea class="staff-input mzp-lib" dir="ltr" rows="2" placeholder="09XXXXXXXX">' + esc(c ? (c.libyana || []).join('\n') : '') + '</textarea>' +
                '<label class="mzp-lab">أرقام المدار</label><textarea class="staff-input mzp-mad" dir="ltr" rows="2" placeholder="09XXXXXXXX">' + esc(c ? (c.madar || []).join('\n') : '') + '</textarea>' +
                '<div class="mzp-pin"><span>الرقم السري: ' + (pin ? '<span class="mzo-on">محدد (' + tm(pin, true) + ')</span>' : '<span class="mzo-off">غير محدد</span>') + '</span>' +
                '<input type="password" inputmode="numeric" maxlength="4" class="staff-input mzp-pin-in" dir="ltr" placeholder="4 أرقام" autocomplete="off">' +
                '<button type="button" class="mzo-btn mzp-pin-set">' + (pin ? 'تغيير' : 'تحديد') + '</button>' +
                (pin ? '<button type="button" class="mzo-btn ghost mzp-pin-clear">مسح</button>' : '') + '</div>' +
                '</div>';
        });
        if (!st.staff.length) h += '<p class="mzo-off">لا توجد حسابات مناديب.</p>';
        h += '</div><label class="mzp-inline"><input type="radio" name="mzpSup" value=""' + (!cfg.supervisorUid ? ' checked' : '') + '> بدون مشرف (تصلك التنبيهات أنت)</label>';

        // منع البيع خارج الخدمة (طلب المالك 2026-12-25): الخادم يمنع (firestore.rules و redeemCompanyCode)
        h += '<h4 class="mzp-h">منع البيع خارج الخدمة</h4>' +
            '<label class="mzp-inline"><input type="checkbox" id="mzpSaleDuty"' + (cfg.saleNeedsDuty === true ? ' checked' : '') + '> لا يسجّل المندوب أي مبيعة إلا وهو في الخدمة</label>' +
            '<p class="mzo-help">أنت والمشرف مستثنيان. المندوب غير المحدد في القائمة أعلاه لا يستطيع البيع ما دام المنع مفعّلاً. ' +
            'وإن كان أكثر من مندوب في الخدمة فكلهم يبيعون. إن تعطّل هاتف مندوب أو انقطع عنه الإنترنت فأطفئ المنع مؤقتاً واضغط «حفظ».</p>';

        h += '<h4 class="mzp-h">أرقام المدير (الطرق الأخرى)</h4><div class="mzp-grid">';
        MANAGER.forEach(function (m) {
            var mg = cfg.manager || {};
            // عنوانا المحفظة: الافتراضي يظهر ما لم يُحفظ غيره (حقل فارغ محفوظ = لا يظهر للعميل)
            var val = m.wallet ? (mg[m.key] === undefined ? m.wallet : mg[m.key]) : (mg[m.key] || m.def || '');
            h += '<label class="mzp-lab">' + esc(m.label) + '<input type="text" class="staff-input mzp-mg" data-k="' + m.key + '" dir="' + (m.def ? 'rtl' : 'ltr') + '" maxlength="' + (m.key.indexOf('usdt') === 0 ? 80 : m.def ? 60 : 40) + '" value="' + esc(val) + '"></label>';
        });
        h += '</div><p class="mzo-help">الطريقة التي ليس لها رقم: يرى العميل «لا يوجد رقم متاح» ويصلك تنبيه. لـ USDT يكفي واحد من الثلاثة (المعرّف أو أحد العنوانين).</p>';

        // مستلم USDT (طلب المالك 2026-12-25): طلبات USDT تصله مباشرة بدل المناوب، ويسجّل مبيعاتها في أي وقت
        var usdtUid = cfg.usdtUid;
        if (usdtUid === undefined) {
            var ibr = st.staff.filter(function (x) { return /[اإأ]براهيم/.test(String(x.name || '')); })[0];
            usdtUid = ibr ? ibr.uid : '';
        }
        h += '<h4 class="mzp-h">مستلم طلبات USDT</h4><label class="mzp-lab">المندوب الذي تصله طلبات USDT ويؤكّدها<select class="staff-input" id="mzpUsdtUid">' +
            '<option value="">من في الخدمة (مثل باقي طرق المدير)</option>';
        st.staff.forEach(function (x) { h += '<option value="' + esc(x.uid) + '"' + (x.uid === usdtUid ? ' selected' : '') + '>' + esc(x.name) + '</option>'; });
        h += '</select></label><p class="mzo-help">يجب أن يكون محدداً في قائمة المناديب أعلاه. تصله طلبات USDT ولو لم يكن أحد في الخدمة، وتُحسب مبيعاتها في صندوق «الدولار» عنده.' +
            (cfg.usdtUid === undefined && usdtUid ? ' <b>(اختيار مقترح — اضغط «حفظ» لاعتماده)</b>' : '') + '</p>';

        h += '<h4 class="mzp-h">المناوبات (للتنبيه فقط)</h4><p class="mzo-help">إذا بدأت مناوبة ولم يدخل أحد الخدمة خلال ربع ساعة، يصل تنبيه إلى المشرف. ويستطيع أي مندوب في القائمة دخول الخدمة في أي وقت، مع زميله أو بدلاً منه.</p><div id="mzpShifts"></div>' +
            '<button type="button" class="mzo-btn ghost" id="mzpAddShift"><i class="fas fa-plus"></i> مناوبة</button>';

        h += '<div class="mzp-save"><button type="button" class="mzo-btn" id="mzpSave"><i class="fas fa-save"></i> حفظ الإعدادات</button></div>';
        box.innerHTML = h;
        renderShifts();

        box.querySelectorAll('.mzp-in').forEach(function (c) {
            c.addEventListener('change', function () { c.closest('.mzp-card').classList.toggle('on', c.checked); renderShifts(true); });
        });
        box.querySelectorAll('.mzp-pin-set').forEach(function (b) {
            b.addEventListener('click', function () {
                var card = b.closest('.mzp-card');
                var v = latin(card.querySelector('.mzp-pin-in').value).trim();
                if (!/^\d{4}$/.test(v)) { toast('الرقم السري 4 أرقام', 'error'); return; }
                setPin(card.getAttribute('data-uid'), { pin: v }, b);
            });
        });
        box.querySelectorAll('.mzp-pin-clear').forEach(function (b) {
            b.addEventListener('click', function () {
                if (!confirm('مسح الرقم السري؟ لن يستطيع المندوب دخول الخدمة حتى تحدد له رقماً جديداً.')) return;
                setPin(b.closest('.mzp-card').getAttribute('data-uid'), { clear: true }, b);
            });
        });
        document.getElementById('mzpAddShift').addEventListener('click', function () {
            collectShifts();
            st.shifts.push({ start: '', end: '', uids: [] });
            renderShifts();
        });
        document.getElementById('mzpSave').addEventListener('click', save);
        var pb = document.getElementById('mzpPayBox');
        if (pb) pb.addEventListener('click', function () {
            if (!payOn && !st.cfg) { toast('احفظ الأرقام والإعدادات أولاً', 'error'); return; }
            pb.disabled = true;
            db.collection('systemSettings').doc('orders').set({ payBox: !payOn, updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: uid() }, { merge: true })
                .then(function () {
                    toast(payOn ? 'تم إيقاف صندوق الدفع — يُكمل العملاء عبر واتساب' : 'تم تشغيل صندوق الدفع', 'success');
                    if (typeof logActivity === 'function') logActivity({ action: 'paybox_flag', category: 'admin', severity: 'warning', title: payOn ? 'إيقاف صندوق الدفع' : 'تشغيل صندوق الدفع', details: {} });
                    loadConfig();
                }).catch(function (e) { pb.disabled = false; toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error'); });
        });
    }

    function checkedStaff() {
        var out = [];
        document.querySelectorAll('#mzpCfg .mzp-card').forEach(function (c) {
            if (c.querySelector('.mzp-in').checked) out.push({ uid: c.getAttribute('data-uid'), name: c.querySelector('.mzp-name').value.trim() });
        });
        return out;
    }

    function collectShifts() {
        var rows = document.querySelectorAll('#mzpShifts .mzp-shift');
        if (!rows.length) return;
        st.shifts = [];
        rows.forEach(function (r) {
            var uids = [];
            r.querySelectorAll('input[type=checkbox]:checked').forEach(function (c) { uids.push(c.value); });
            st.shifts.push({ start: latin(r.querySelector('.mzp-s').value).trim(), end: latin(r.querySelector('.mzp-e').value).trim(), uids: uids });
        });
    }

    function renderShifts(keep) {
        if (keep) collectShifts();
        var people = checkedStaff();
        var box = document.getElementById('mzpShifts');
        box.innerHTML = st.shifts.map(function (s, i) {
            return '<div class="mzp-shift" data-i="' + i + '">' +
                '<input type="text" class="staff-input mzp-time mzp-s" dir="ltr" maxlength="5" placeholder="09:00" value="' + esc(s.start) + '"> ← ' +
                '<input type="text" class="staff-input mzp-time mzp-e" dir="ltr" maxlength="5" placeholder="15:00" value="' + esc(s.end) + '">' +
                '<span class="mzp-who">' + (people.length ? people.map(function (p) {
                    return '<label><input type="checkbox" value="' + esc(p.uid) + '"' + (s.uids.indexOf(p.uid) !== -1 ? ' checked' : '') + '> ' + esc(p.name) + '</label>';
                }).join('') : '<small class="mzo-muted">حدّد المناديب في الأعلى أولاً</small>') + '</span>' +
                '<button type="button" class="mzo-btn ghost mzp-del" title="حذف"><i class="fas fa-trash"></i></button></div>';
        }).join('');
        box.querySelectorAll('.mzp-del').forEach(function (b) {
            b.addEventListener('click', function () {
                collectShifts();
                st.shifts.splice(Number(b.closest('.mzp-shift').getAttribute('data-i')), 1);
                renderShifts();
            });
        });
    }

    function setPin(staffUid, data, btn) {
        if (!isOwner()) { toast('الرقم السري يحدده المالك فقط', 'error'); return; }
        btn.disabled = true;
        data.uid = staffUid;
        functions.httpsCallable('adminSetStaffPin', { timeout: 15000 })(data).then(function () {
            toast(data.clear ? 'تم مسح الرقم السري' : 'تم حفظ الرقم السري (مشفّراً) — أبلغه للمندوب بنفسك', 'success');
            if (typeof logActivity === 'function') logActivity({ action: data.clear ? 'staff_pin_cleared' : 'staff_pin_set', category: 'admin', severity: 'info', title: (data.clear ? 'مسح' : 'تحديد') + ' الرقم السري لـ ' + nameOf(staffUid), details: { staffUid: staffUid } });
            // تغييرات لسه ما تحفظتش في الإعدادات تبقى: نحدّث سطر الرقم بس
            db.collection('pay_config').doc('pins').get().then(function (s) {
                st.pins = s.exists ? s.data() || {} : {};
                var card = document.querySelector('#mzpCfg .mzp-card[data-uid="' + staffUid + '"] .mzp-pin span');
                var p = st.pins[staffUid];
                if (card) card.innerHTML = 'الرقم السري: ' + (p ? '<span class="mzo-on">محدد (' + tm(p, true) + ')</span>' : '<span class="mzo-off">غير محدد</span>');
                var inp = document.querySelector('#mzpCfg .mzp-card[data-uid="' + staffUid + '"] .mzp-pin-in');
                if (inp) inp.value = '';
            });
        }).catch(function (e) { toast(fnErr(e), 'error'); }).then(function () { btn.disabled = false; });
    }

    /**
     * غيّر مندوب رقمه بنفسه (staffSetNumber) والصفحة مفتوحة: نأخذ رقمه الجديد في كل خانة لم يعدّلها المالك،
     * ثم نعيد الحفظ، فلا يمسح الحفظُ رقمه الجديد.
     */
    function mergeSelfNumbers() {
        return db.collection('pay_config').doc('current').get().then(function (s) {
            var fresh = s.exists ? s.data() : null;
            var was = {}, now = {}, names = [];
            ((st.cfg && st.cfg.staff) || []).forEach(function (x) { was[x.uid] = x; });
            ((fresh && fresh.staff) || []).forEach(function (x) { now[x.uid] = x; });
            document.querySelectorAll('#mzpCfg .mzp-card').forEach(function (c) {
                var u = c.getAttribute('data-uid');
                if (!was[u] || !now[u]) return;
                [['.mzp-lib', 'libyana'], ['.mzp-mad', 'madar']].forEach(function (f) {
                    var box = c.querySelector(f[0]), old = (was[u][f[1]] || []).join(), cur = now[u][f[1]] || [];
                    if (old === cur.join() || nums(box.value).join() !== old) return;
                    box.value = cur.join('\n');
                    if (names.indexOf(now[u].name) === -1) names.push(now[u].name);
                });
            });
            st.cfg = fresh;
            return names;
        });
    }

    // merged: أسماء من غيّروا أرقامهم أثناء فتح الصفحة (إعادة الحفظ بعد الدمج)
    function save(ev, merged) {
        if (!isOwner()) { toast('لا يعدّل أرقام الدفع إلا المالك', 'error'); return; }
        collectShifts();
        var bad = '';
        var staff = [];
        document.querySelectorAll('#mzpCfg .mzp-card').forEach(function (c) {
            if (!c.querySelector('.mzp-in').checked) return;
            var name = c.querySelector('.mzp-name').value.trim();
            var lib = nums(c.querySelector('.mzp-lib').value), mad = nums(c.querySelector('.mzp-mad').value);
            lib.concat(mad).forEach(function (n) { if (!/^(\+?218|0)?9\d{8}$/.test(n.replace(/[\s\-]/g, ''))) bad = bad || ('رقم غير صحيح عند ' + name + ': ' + n); });
            staff.push({ uid: c.getAttribute('data-uid'), name: name, libyana: lib, madar: mad });
        });
        if (bad) { toast(bad, 'error'); return; }
        var supEl = document.querySelector('#mzpCfg input[name="mzpSup"]:checked');
        var sup = supEl ? supEl.value : '';
        if (sup && !staff.some(function (s) { return s.uid === sup; })) { toast('يجب أن يكون المشرف محدداً في قائمة المناديب', 'error'); return; }
        var manager = {};
        document.querySelectorAll('#mzpCfg .mzp-mg').forEach(function (i) { manager[i.getAttribute('data-k')] = i.value.trim(); });
        var re = /^\d{1,2}:\d{2}$/;
        var start = latin(document.getElementById('mzpStart').value).trim(), end = latin(document.getElementById('mzpEnd').value).trim();
        if (!re.test(start) || !re.test(end)) { toast('ساعات العمل بالشكل 09:00', 'error'); return; }
        var shifts = st.shifts.filter(function (s) { return s.start || s.end; });
        if (shifts.some(function (s) { return !re.test(s.start) || !re.test(s.end); })) { toast('وقت مناوبة غير صحيح (بالشكل 09:00)', 'error'); return; }
        var saleDutyEl = document.getElementById('mzpSaleDuty');
        var usdtEl = document.getElementById('mzpUsdtUid');
        var usdtUid = usdtEl ? usdtEl.value : '';
        if (usdtUid && !staff.some(function (s) { return s.uid === usdtUid; })) { toast('مستلم USDT يجب أن يكون محدداً في قائمة المناديب', 'error'); return; }
        var cfg = { hours: { start: start, end: end }, supervisorUid: sup, staff: staff, manager: manager, shifts: shifts, saleNeedsDuty: !!(saleDutyEl && saleDutyEl.checked), usdtUid: usdtUid };
        var btn = document.getElementById('mzpSave');
        btn.disabled = true;
        functions.httpsCallable('payConfigSave', { timeout: 20000 })({ config: cfg, loadedAt: (st.cfg && st.cfg.updatedAt) || 0 }).then(function () {
            toast('تم حفظ أرقام الدفع والمناوبات' + (merged && merged.length ? '، ومعها الرقم الجديد الذي غيّره ' + merged.join(' و') + ' قبل قليل' : ''), 'success');
            if (typeof logActivity === 'function') logActivity({ action: 'pay_config_saved', category: 'admin', severity: 'warning', title: 'تعديل أرقام الدفع والمناوبات', details: { staff: staff.length } });
            loadConfig();
        }).catch(function (e) {
            if (String((e && e.message) || '') === 'stale' && !merged) return mergeSelfNumbers().then(function (names) { save(null, names); return true; });
            toast('تعذّر الحفظ: ' + (String((e && e.message) || '') === 'stale' ? 'تغيّرت الإعدادات قبل قليل من جهاز آخر. حدّث الصفحة ثم أعد التعديل والحفظ.' : fnErr(e)), 'error');
        }).then(function (again) { if (again !== true) btn.disabled = false; });
    }

    function start() {
        if (!dock()) { addButton(); return; }
        document.addEventListener('mz:section', function (e) { if (e.detail && e.detail.name === SEC) show(); });
        // فُتحت الصفحة على هذا القسم مباشرة (#duty)، أو لم يُحمَّل شريط الأقسام: نحمّل بعد معرفة الجلسة
        firebase.auth().onAuthStateChanged(function (u) {
            if (u && (!window.mzSections || window.mzSections.current() === SEC)) show();
        });
    }

    // بلا قسم في الصفحة: زر في أعلى لوحة المدير (بعد «طلبات الموقع») يفتح النافذة
    function addButton() {
        var bar = document.querySelector('.admin-top-action-buttons');
        if (!bar || document.getElementById('btnPayAdmin')) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'btnPayAdmin';
        b.className = 'custom-staff-btn';
        b.title = 'أرقام الدفع، المناوبات، الرقم السري للمناديب وسجل الخدمة';
        b.innerHTML = '<i class="fas fa-user-clock"></i> المناوبات والدفع';
        b.addEventListener('click', open);
        var orders = document.getElementById('btnSiteOrders');
        if (orders && orders.nextSibling) bar.insertBefore(b, orders.nextSibling);
        else bar.appendChild(b);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
