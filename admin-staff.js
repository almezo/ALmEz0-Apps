/**
 * لوحة المدير ← زر «إدارة الموظفين» (طلب المالك 2026-12-25، بدل نافذة كانت خانة رقم هاتف فقط):
 *   • قائمة المناديب، ومع كل واحد صلاحياته كلها، وهل هو في الخدمة الآن.
 *   • «إلغاء الصلاحية» من بطاقة المندوب نفسها بلا كتابة رقم، ويظهر أثرها قبل التأكيد (خدمته، أرقامه، أرصدته).
 *   • إضافة مندوب برقم هاتفه: يظهر صاحب الحساب أولاً، ولا يتشابه اسمان (الديون تُنسب بالاسم الأول).
 * الترقية والإلغاء من السيرفر دفعة واحدة: window.mzSetStaffRole (ui.js) ← functions/payments.js: adminStaffRole.
 * الأرقام والدور في الخدمة من «المناوبات والدفع»، ونسبة الأرباح من «قوانين ونسب المناديب».
 */
(function () {
    'use strict';
    if (typeof db === 'undefined' || !db) return;

    // أرصدة المندوب في لوحة المدير: الأساسي في حسابه + ما بعد آخر إقفال (window.staffLive)
    var WALLETS = [
        ['baseLibyana', 'netLibyana', 'ليبيانا', 'د.ل'], ['baseAlmadar', 'netAlmadar', 'المدار', 'د.ل'], ['baseCash', 'netCash', 'كاش', 'د.ل'],
        ['baseBank', 'netBank', 'مصرف الصحاري', 'د.ل'], ['baseBankNorth', 'netBankNorth', 'مصرف الشمال', 'د.ل'], ['baseSadad', 'netSadad', 'سداد', 'د.ل'],
        ['baseSavings', 'netSavings', 'المدخرات', 'د.ل'], ['baseUsdt', 'netUsdt', 'USDT', '$'], ['baseUsd', 'netUsd', 'دولار نقدي', '$']
    ];
    var ID = 'staffManagementModal';        // معروف لزر الرجوع في تطبيق الأندرويد (app-bridge.js)
    var st = fresh();

    function fresh() { return { staff: null, cfg: null, cfgErr: false, pins: {}, duty: null, subs: [], ask: '', busy: '', phone: '', found: null, note: null, names: {} }; }
    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function el(id) { return document.getElementById(id); }
    function toast(msg, type) { if (typeof showToast === 'function') showToast(msg, type || 'info'); }
    function isOwner() { return !!(window.ADMIN_UID && auth && auth.currentUser && auth.currentUser.uid === window.ADMIN_UID); }
    function latin(v) { return String(v || '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }); }
    /** ٠٩١-٢٣٤٥٦٧٨ أو +218 91 234 5678 ← 0912345678، وإلا '' */
    function phoneOf(v) {
        var s = latin(v).replace(/\D/g, '').replace(/^00/, '').replace(/^218/, '');
        if (s && s.charAt(0) !== '0') s = '0' + s;
        return /^09\d{8}$/.test(s) ? s : '';
    }
    function firstName(d) { return String(d.firstName || '').trim() || String(d.name || '').trim().split(' ')[0] || 'بلا اسم'; }
    /** أحد الاسمين داخل الآخر (نفس قاعدة السيرفر: sameFirstName) */
    function sameName(a, b) {
        function n(v) { return String(v || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim(); }
        var x = n(a), y = n(b);
        return !!x && !!y && (x.indexOf(y) !== -1 || y.indexOf(x) !== -1);
    }
    function clashOf(uid, name) {
        return (st.staff || []).filter(function (p) { return p.uid !== uid && sameName(p.name, name); })[0] || null;
    }
    function clock(ms) {
        var d = new Date(ms + 2 * 3600 * 1000), h = d.getUTCHours(), m = d.getUTCMinutes();
        return '<bdi>' + (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'ص' : 'م') + '</bdi>';
    }
    function money(n) { return '<bdi>' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '') + '</bdi>'; }

    // ------------------------------------------------------------------ صلاحيات المندوب

    function inCfg(uid) { return ((st.cfg && st.cfg.staff) || []).filter(function (x) { return x.uid === uid; })[0] || null; }
    function sinceOf(uid) {
        var d = st.duty || {};
        if (d.on) return d.on[uid] ? d.on[uid].since || 1 : 0;
        return d.uid === uid ? d.since || 1 : 0;        // مستند قديم: مناوب واحد
    }
    /** [مسموح؟، الصلاحية، ملاحظة صغيرة] — القائمة نفسها لكل المناديب حتى تُقارن بنظرة */
    function perms(p) {
        var c = st.cfg, e = inCfg(p.uid), sup = !!c && c.supervisorUid === p.uid;
        var hasNum = !!e && ((e.libyana || []).length + (e.madar || []).length) > 0;
        var ibr = p.name.indexOf('ابراهيم') !== -1;     // نفس شرط صفحة المندوب (staff.js)
        var share = typeof window.isProfitSharingStaff === 'function' && window.isProfitSharingStaff(p.name);
        var pct = share && typeof window.staffProfitShare === 'function' ? window.staffProfitShare(p.name, 100) : 0;
        var serve = sup ? [hasNum, 'استلام دفع العملاء', hasNum ? 'حين لا يكون أحد في الخدمة' : 'بلا رقم دفع']
            : [!!e && hasNum && !!st.pins[p.uid], 'دخول الخدمة واستلام دفع العملاء', !e ? 'لا يشارك في الخدمة' : !hasNum ? 'ينقصه رقم دفع' : !st.pins[p.uid] ? 'ينقصه الرقم السري' : ''];
        return [
            [true, 'تسجيل المبيعات والسحب', c && c.saleNeedsDuty && !sup ? 'أثناء الخدمة فقط' : ''],
            serve,
            [sup, 'متابعة المناديب وإيقاف خدمتهم', ''],
            [!!c && c.usdtUid === p.uid, 'استلام طلبات USDT', ''],
            [ibr, 'تسجيل مبلغ من دون منتج', ''],
            [share, 'نصيب من أرباح الأسبوع', share ? (Math.round(pct * 10) / 10) + '%' : '']
        ];
    }
    function balances(p) {
        var live = (window.staffLive || {})[p.uid] || {};
        var out = WALLETS.map(function (w) { return [w[2], (parseFloat(p.data[w[0]]) || 0) + (live[w[1]] || 0), w[3]]; })
            .concat([['مستحقات له', parseFloat(p.data.duesOwed) || 0, 'د.ل']]);
        return out.filter(function (x) { return Math.abs(x[1]) >= 0.005; });
    }

    // ------------------------------------------------------------------ الرسم

    function box(icon, title, hint, body) {
        return '<section class="mza-box"><div class="mza-box-head"><div><h4 class="mza-box-title"><i class="fas ' + icon + '"></i> ' + title + '</h4>' +
            (hint ? '<p class="mza-hint">' + hint + '</p>' : '') + '</div></div>' + body + '</section>';
    }
    function card(p) {
        var c = st.cfg, sup = !!c && c.supervisorUid === p.uid, since = sinceOf(p.uid);
        var state = sup ? '' : since ? '<span class="mzst-state is-on"><i class="fas fa-circle"></i> في الخدمة منذ ' + clock(since) + '</span>'
            : '<span class="mzst-state"><i class="fas fa-circle"></i> خارج الخدمة</span>';
        return '<article class="mzst-card' + (sup ? ' is-sup' : '') + '" data-uid="' + esc(p.uid) + '">' +
            '<div class="mzst-head"><div class="mzst-who"><b>' + esc(p.full) + '</b><small><bdi dir="ltr">' + esc(p.phone || '') + '</bdi>' + (p.city ? ' — ' + esc(p.city) : '') + '</small></div>' +
            '<div class="mzst-tags"><span class="mzst-role">' + (sup ? '<i class="fas fa-user-shield"></i> مشرف' : '<i class="fas fa-user-tie"></i> مندوب') + '</span>' + state + '</div></div>' +
            '<ul class="mzst-perms">' + perms(p).map(function (x) {
                return '<li class="' + (x[0] ? 'is-yes' : 'is-no') + '"><i class="fas ' + (x[0] ? 'fa-check' : 'fa-times') + '" aria-hidden="true"></i><span>' + x[1] +
                    (x[2] ? ' <small>(' + x[2] + ')</small>' : '') + '<span class="mzst-sr">' + (x[0] ? ' — مسموح' : ' — غير مسموح') + '</span></span></li>';
            }).join('') + '</ul>' +
            (st.ask === p.uid ? askPanel(p) :
                '<div class="mzst-foot">' + (isOwner() ? '<button type="button" class="mzo-btn ghost sm" data-go="duty"><i class="fas fa-user-clock"></i> دوره وأرقامه</button>' : '') +
                '<button type="button" class="mzo-btn ghost sm" data-go="rules"><i class="fas fa-percentage"></i> نسبة أرباحه</button>' +
                '<button type="button" class="mzo-btn ghost danger sm" data-ask><i class="fas fa-user-minus"></i> إلغاء الصلاحية</button></div>') +
            '</article>';
    }
    /** ماذا يحدث لو أُلغيت صلاحيته الآن، وما الذي يجب تسويته قبلها */
    function askPanel(p) {
        var c = st.cfg, bal = balances(p), busy = st.busy === p.uid;
        var list = ['يعود حسابه حساب عميل عادي، ولا يفتح صفحة المناديب ولا يسجّل مبيعات.'];
        if (sinceOf(p.uid)) list.push('هو في الخدمة الآن: تتوقف خدمته، ولا تظهر أرقامه للعملاء بعدها.');
        if (inCfg(p.uid)) list.push('تُحذف أرقام الدفع التي تخصه ورقمه السري من «المناوبات والدفع».');
        if (c && c.supervisorUid === p.uid) list.push('هو المشرف: لا مشرف بعدها حتى تختار غيره.');
        if (c && c.usdtUid === p.uid) list.push('هو مستلم طلبات USDT: اختر مستلماً غيره من «أرقام الدفع».');
        if (typeof window.isProfitSharingStaff === 'function' && window.isProfitSharingStaff(p.name)) list.push('يبقى نصيبه محسوباً في تقسيم أرباح الأسبوع حتى تزيل اسمه من «قوانين ونسب المناديب».');
        list.push('تبقى مبيعاته القديمة في السجل والتقارير.');
        return '<div class="mzst-ask" role="alertdialog" aria-label="تأكيد إلغاء الصلاحية"><h5>إلغاء صلاحية «' + esc(p.name) + '»؟</h5>' +
            (bal.length ? '<p class="mzst-warn"><i class="fas fa-exclamation-triangle"></i> <span>لم تُسوَّ أرصدته بعد: ' + bal.map(function (x) { return x[0] + ' <b>' + money(x[1]) + ' ' + x[2] + '</b>'; }).join('، ') +
                '. سوِّها قبل الإلغاء، لأن بطاقته لا تظهر بعده في «أرصدة المناديب».</span></p>' : '') +
            '<ul>' + list.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
            '<div class="mzst-foot"><button type="button" class="mzo-btn danger" data-revoke' + (busy ? ' disabled' : '') + '>' +
            (busy ? '<i class="fas fa-spinner fa-spin"></i> جاري الإلغاء...' : 'نعم، ألغِ الصلاحية') + '</button>' +
            '<button type="button" class="mzo-btn ghost" data-back' + (busy ? ' disabled' : '') + '>تراجع</button></div></div>';
    }
    function renderList() {
        var host = el('mzstList');
        if (!host) return;
        if (!st.staff) { host.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>'; return; }
        el('mzstCount').textContent = st.staff.length ? '(' + st.staff.length + ')' : '';
        host.innerHTML = (st.cfgErr ? '<p class="mzo-muted">تعذّر تحميل إعدادات الخدمة. قد لا تكون صلاحيات الخدمة أدناه دقيقة.</p>' : '') +
            (st.staff.length ? '<div class="mzst-list">' + st.staff.map(card).join('') + '</div>' : '<p class="mzo-muted">لا يوجد مناديب بعد. أضف أول مندوب من الصندوق أدناه.</p>');
    }
    function renderFound() {
        var host = el('mzstFound');
        if (!host) return;
        if (st.note) {
            host.innerHTML = '<div class="mzst-note is-' + st.note.type + '"><i class="fas ' + (st.note.type === 'ok' ? 'fa-check-circle' : 'fa-info-circle') + '"></i><span>' + st.note.html + '</span></div>';
            return;
        }
        if (!st.found) { host.innerHTML = ''; return; }
        host.innerHTML = st.found.map(function (p) {
            var clash = p.role === 'staff' ? null : clashOf(p.uid, p.name), busy = st.busy === p.uid;
            var typed = st.names[p.uid] !== undefined ? st.names[p.uid] : (p.last && !clashOf(p.uid, p.last) ? p.last : '');
            var body;
            if (p.role === 'staff') body = '<p class="mzo-muted">هو مندوب بالفعل، وبطاقته في القائمة أعلاه.</p>';
            else if (p.banned) body = '<p class="mzo-off">حسابه موقوف. ارفع الإيقاف من «مركز العملاء» أولاً.</p>';
            else {
                body = (clash ? '<label class="mza-field">يوجد مندوب اسمه «' + esc(clash.name) + '». اكتب للمندوب الجديد اسماً مختلفاً (لقبه مثلاً) حتى لا تختلط ديونهما وأرصدتهما:' +
                    '<input type="text" class="staff-input" id="mzstName" maxlength="40" value="' + esc(typed) + '" data-uid="' + esc(p.uid) + '"></label>' : '') +
                    '<button type="button" class="mzo-btn" data-promote="' + esc(p.uid) + '"' + (busy ? ' disabled' : '') + '>' +
                    (busy ? '<i class="fas fa-spinner fa-spin"></i> جاري الترقية...' : '<i class="fas fa-user-plus"></i> ترقية إلى مندوب') + '</button>';
            }
            return '<div class="mzst-found"><div class="mzst-who"><b>' + esc(p.full) + '</b><small><bdi dir="ltr">' + esc(p.phone) + '</bdi>' + (p.city ? ' — ' + esc(p.city) : '') +
                (p.since ? ' — سجّل في الموقع <bdi>' + p.since + '</bdi>' : '') + '</small></div>' + body + '</div>';
        }).join('');
    }

    // ------------------------------------------------------------------ الأفعال

    function person(d) {
        var x = d.data() || {}, at = x.registeredAt, ms = at && typeof at.toMillis === 'function' ? at.toMillis() : 0;
        var full = [x.firstName, x.lastName].filter(Boolean).join(' ').trim() || String(x.name || '').trim() || 'بلا اسم';
        return {
            uid: d.id, name: firstName(x), last: String(x.lastName || '').trim(), full: full, phone: String(x.phone || ''), city: String(x.city || ''), role: x.role || '',
            since: ms ? new Date(ms).toLocaleDateString('en-GB') : '', data: x
        };
    }
    function search() {
        var n = phoneOf(el('mzstPhone').value), btn = el('mzstFind');
        st.phone = el('mzstPhone').value;
        st.found = null; st.note = null; st.names = {};
        if (!n) { st.note = { type: 'info', html: 'اكتب رقم الهاتف كاملاً، مثل <bdi dir="ltr">0912345678</bdi>.' }; renderFound(); el('mzstPhone').focus(); return; }
        btn.disabled = true;
        db.collection('customers').where('phone', '==', n).limit(3).get().then(function (s) {
            return Promise.all(s.docs.map(function (d) {
                var p = person(d);
                return db.collection('banned_accounts').doc(p.uid).get().then(function (b) { p.banned = b.exists; return p; }, function () { return p; });
            }));
        }).then(function (list) {
            if (list.length) st.found = list;
            else st.note = { type: 'info', html: 'لا يوجد حساب بالرقم <bdi dir="ltr">' + esc(n) + '</bdi>. يجب أن ينشئ صاحبه حساباً في الموقع أولاً.' };
        }).catch(function () {
            st.note = { type: 'info', html: 'تعذّر البحث. تحقق من الاتصال وأعد المحاولة.' };
        }).then(function () { btn.disabled = false; renderFound(); showFound(); });
    }
    function showFound() { var f = el('mzstFound'); if (f && f.lastElementChild) f.lastElementChild.scrollIntoView({ block: 'nearest' }); }
    function setRole(p, role, name) {
        if (st.busy) return;
        st.busy = p.uid;
        renderList(); renderFound();
        window.mzSetStaffRole(p.uid, role, name).then(function (r) {
            st.busy = '';
            var shown = (r && r.name) || name || p.name;
            if (typeof logActivity === 'function') logActivity({
                action: 'admin_change_staff_role', category: 'admin', severity: role === 'staff' ? 'success' : 'warning',
                title: 'تغيير صلاحيات الحساب: ' + shown + ' ➔ ' + (role === 'staff' ? 'ترقية إلى مندوب' : 'إلغاء صلاحية مندوب'),
                details: { targetUid: p.uid, targetPhone: p.phone, newRole: role, targetName: shown }
            });
            if (role === 'staff') {
                st.found = null; st.phone = ''; el('mzstPhone').value = '';
                st.note = { type: 'ok', html: 'أصبح «' + esc(shown) + '» مندوباً.' + (isOwner() ? ' ليستلم دفع العملاء <button type="button" class="mzst-link" data-go="duty">أضف أرقامه ورقمه السري</button>، وليأخذ نصيباً من الأرباح <button type="button" class="mzst-link" data-go="rules">حدّد نسبته</button>.' : '') };
            } else {
                st.ask = '';
                toast('أُلغيت صلاحية «' + shown + '»' + (r && r.offDuty ? '، وتوقفت خدمته' : ''), 'success');
            }
            refreshPins();
            renderList(); renderFound();
            if (role === 'staff') showFound();
        }).catch(function (e) {
            st.busy = '';
            renderList(); renderFound();
            toast((e && e.message) || 'تعذّر تغيير الصلاحية. أعد المحاولة.', 'error');
        });
    }
    function go(where) {
        close();
        if (where === 'rules' && typeof window.openStaffRulesModal === 'function') window.openStaffRulesModal('tabStaffRules');
        if (where === 'duty' && typeof window.openPayAdminModal === 'function') window.openPayAdminModal('staff');
    }
    function onClick(e) {
        var t = e.target.closest ? e.target : null;
        if (!t) return;
        if (t === el(ID) || t.closest('#mzstClose')) { close(); return; }
        var b = t.closest('button');
        if (!b || b.disabled) return;
        var c = t.closest('[data-uid]'), uid = c ? c.getAttribute('data-uid') : '';
        var p = (st.staff || []).filter(function (x) { return x.uid === uid; })[0];
        if (b.id === 'mzstFind') search();
        else if (b.hasAttribute('data-go')) go(b.getAttribute('data-go'));
        else if (b.hasAttribute('data-ask')) {
            st.ask = uid;
            renderList();
            var panel = document.querySelector('.mzst-card[data-uid="' + uid + '"] .mzst-ask');
            if (panel) { panel.scrollIntoView({ block: 'nearest' }); panel.querySelector('[data-back]').focus({ preventScroll: true }); }
        }
        else if (b.hasAttribute('data-back')) { st.ask = ''; renderList(); }
        else if (b.hasAttribute('data-revoke') && p) setRole(p, 'customer');
        else if (b.hasAttribute('data-promote')) {
            var f = (st.found || []).filter(function (x) { return x.uid === b.getAttribute('data-promote'); })[0];
            if (!f) return;
            var inp = el('mzstName'), name = inp ? inp.value.trim() : '', other = inp && clashOf(f.uid, name);
            if (inp && (name.length < 2 || other)) {
                toast(name.length < 2 ? 'اكتب الاسم الذي سيظهر في المبيعات والديون' : 'ما زال الاسم يشبه «' + other.name + '». اختر اسماً مختلفاً تماماً', 'error');
                inp.focus();
                return;
            }
            setRole(f, 'staff', name);
        }
    }

    // ------------------------------------------------------------------ الفتح والإغلاق

    function refreshPins() {
        return db.collection('pay_config').doc('pins').get().then(function (s) { st.pins = s.exists ? s.data() || {} : {}; renderList(); }, function () { });
    }
    /** تحديث حي للقائمة؛ التأكيد المفتوح وما كُتب في الخانات يبقيان */
    function listen() {
        st.subs.push(db.collection('customers').where('role', '==', 'staff').onSnapshot(function (s) {
            var list = [];
            s.forEach(function (d) { list.push(person(d)); });
            list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
            st.staff = list;
            if (st.ask && !list.some(function (p) { return p.uid === st.ask; })) st.ask = '';
            renderList();
            if (st.found && document.activeElement !== el('mzstName')) renderFound();
        }, function () { st.staff = st.staff || []; renderList(); }));
        st.subs.push(db.collection('pay_config').doc('current').onSnapshot(function (s) { st.cfg = s.exists ? s.data() || {} : null; st.cfgErr = false; renderList(); }, function () { st.cfgErr = true; renderList(); }));
        st.subs.push(db.collection('duty').doc('current').onSnapshot(function (s) { st.duty = s.exists ? s.data() || {} : null; renderList(); }, function () { }));
        refreshPins();
    }
    function close() {
        st.subs.forEach(function (off) { try { off(); } catch (e) { } });
        st = fresh();
        var m = el(ID);
        if (m) m.parentNode.removeChild(m);
        document.removeEventListener('keydown', onKey);
    }
    /** Esc وزر الرجوع في التطبيق: التأكيد المفتوح يُلغى أولاً، ثم تُغلق النافذة */
    function back() { if (st.ask && !st.busy) { st.ask = ''; renderList(); } else close(); }
    function onKey(e) { if (e.key === 'Escape' && el(ID)) back(); }
    window.openStaffManagementModal = function () {
        close();
        var wrap = document.createElement('div');
        wrap.innerHTML =
            '<div id="' + ID + '" class="modal" style="display:flex" role="dialog" aria-modal="true" aria-labelledby="mzstTitle">' +
            '<div class="modal-content staff-rules-modal-content mzo-modal">' +
            '<div class="modal-header staff-rules-modal-header"><h2 class="staff-rules-modal-title" id="mzstTitle"><i class="fas fa-users-cog icon-sky"></i> إدارة الموظفين</h2>' +
            '<button type="button" class="mzst-x" id="mzstClose" aria-label="إغلاق">&times;</button></div>' +
            '<div class="mzo-body">' +
            box('fa-users', 'المناديب <span id="mzstCount"></span>', '', '<div id="mzstList"></div>') +
            box('fa-user-plus', 'إضافة مندوب', 'اكتب رقم الهاتف الذي سجّل به حسابه في الموقع.',
                '<form class="mzst-add" id="mzstForm"><input type="tel" class="staff-input" id="mzstPhone" dir="ltr" inputmode="tel" autocomplete="off" placeholder="09XXXXXXXX" aria-label="رقم هاتف المندوب الجديد">' +
                '<button type="submit" class="mzo-btn ghost" id="mzstFind"><i class="fas fa-search"></i> بحث</button></form><div id="mzstFound" aria-live="polite"></div>') +
            '</div></div></div>';
        document.body.appendChild(wrap.firstChild);
        el(ID).addEventListener('click', onClick);
        el(ID).mzBack = back;
        el('mzstForm').addEventListener('submit', function (e) { e.preventDefault(); });
        el('mzstFound').addEventListener('input', function (e) { if (e.target.id === 'mzstName') st.names[e.target.getAttribute('data-uid')] = e.target.value; });
        document.addEventListener('keydown', onKey);
        renderList();
        listen();
    };
})();
