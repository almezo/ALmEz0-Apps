/**
 * لوحة المدير ← قسم «المناوبات والدفع» (#mzpDock، panel-sections.js) — functions/payments.js.
 * صفحة بلا القسم: زر ونافذة كما كانت.
 *
 * أربعة تبويبات، وكل موضوع في صندوق وحده (تنظيم طلبه المالك 2026-12-25):
 *   1. «الخدمة والسجل» (كل المدراء): من في الخدمة الآن + إيقاف أي منهم، وسجل خدمة اليوم وحده (يُمسح مع أول مناوبة).
 *   والثلاثة الباقية للمالك وحده (منها يُعرف أين تذهب أموال العملاء):
 *   2. «المناديب وأرقامهم»: دور كل مندوب (مندوب خدمة / مشرف / لا يشارك)، أرقامه (ليبيانا / المدار، ويمكن
 *      أكثر من رقم)، ورقمه السري (4 أرقام، يُحفظ مشفّراً؛ الصفحة تعرف «محدد / غير محدد» فقط).
 *   3. «المواعيد والتذكير»: مواعيد المناوبات (طلب المالك 2026-12-25: يغيّرها متى شاء، في رمضان مثلاً، ويتبعها تذكير
 *      المناديب والإيقاف التلقائي وساعات العمل)، ومفتاح التذكير، ومنع البيع خارج الخدمة.
 *   4. «أرقام الدفع»: مفتاح صندوق الدفع للعملاء (systemSettings/orders.payBox؛ يحتاج نظام رقم الطلب)،
 *      وأرقام المدير: سداد / وان باي / لي باي / USDT ومستلم طلباته.
 * الثلاثة نموذج واحد (pay_config/current): شريط «حفظ» يظهر في أسفلها كلما تغيّر شيء.
 */
(function () {
    'use strict';
    if (typeof db === 'undefined' || !db) return;

    // طلب المالك 2026-12-25: سداد برقم المدار فقط، وان باي برقم الحساب، لي باي برقم حساب لي باي،
    // USDT بمعرّف باينانس أو بعنوان المحفظة (BEP20 / TRC20)
    var MANAGER = [
        { title: 'سداد', icon: 'fa-mobile-alt', fields: [
            { key: 'sadad', label: 'رقم المدار', ph: '09XXXXXXXX' }
        ] },
        { title: 'وان باي ولي باي', icon: 'fa-university', note: 'يظهر اسم الحساب والمصرف للعميل ليتأكد منهما قبل التحويل.', fields: [
            { key: 'onepay', label: 'رقم حساب وان باي' },
            { key: 'lypay', label: 'رقم حساب لي باي' },
            // حقل فارغ = الافتراضي
            { key: 'holder', label: 'اسم الحساب', def: 'ابراهيم المزوغي' },
            { key: 'bank', label: 'المصرف', def: 'مصرف الصحاري' }
        ] },
        { title: 'USDT', icon: 'fa-dollar-sign', note: 'يكفي واحد من الثلاثة: المعرّف أو أحد العنوانين.', fields: [
            { key: 'usdt', label: 'معرّف باينانس (Binance ID)' },
            { key: 'usdtBep20', label: 'عنوان محفظة BNB (BEP20)', wallet: '0x100d1277779d629ba80d878f60990625c5152f8b' },
            { key: 'usdtTrc20', label: 'عنوان محفظة TRX (TRC20)', wallet: 'TAcz7JU15Q2avtHUXDdNdK6Kc6NagN8dhm' }
        ] }
    ];
    var ROLES = [['staff', 'مندوب خدمة'], ['sup', 'مشرف'], ['off', 'لا يشارك']];
    var TABS = [
        ['log', 'fa-user-clock', 'الخدمة والسجل'],
        ['staff', 'fa-users', 'المناديب وأرقامهم'],
        ['time', 'fa-clock', 'المواعيد والتذكير'],
        ['pay', 'fa-money-check-alt', 'أرقام الدفع']
    ];
    var END_REASON = {
        manual: 'أوقفها بنفسه', admin: 'أوقفها المدير', supervisor: 'أوقفها المشرف',
        auto: 'توقفت تلقائياً', removed: 'أُلغيت صلاحيته'
    };
    var DAY_SHIFTS = [{ start: '09:00', end: '15:00' }, { start: '15:00', end: '21:00' }, { start: '21:00', end: '02:00' }];
    var EARLY = 60 * 60000;     // من بدأ قبل أول مناوبة بساعة أو أقل فخدمته ليومها (payments.js)
    var st = { staff: [], cfg: null, pins: {}, shifts: [], log: [], who: '', tab: '' };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function el(id) { return document.getElementById(id); }
    function each(list, fn) { Array.prototype.forEach.call(list, fn); }
    function toast(msg, type) { if (typeof showToast === 'function') showToast(msg, type || 'info'); else alert(msg); }
    function ask(text, opts) {
        if (typeof window.showConfirm === 'function') return window.showConfirm(text, opts);
        return Promise.resolve(window.confirm(text));
    }
    function uid() { return auth && auth.currentUser ? auth.currentUser.uid : ''; }
    function isOwner() { return !!(window.ADMIN_UID && uid() === window.ADMIN_UID); }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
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

    // ------------------------------------------------------------------ الوقت بصيغة يقرؤها المدير

    function libya(ms) { return new Date(ms + 2 * 3600 * 1000); }
    function dayNo(ms) { return Math.floor((ms + 2 * 3600 * 1000) / 86400000); }
    /** 2:20 م — وقت داخل نص عربي: يُعزل حتى لا ينقلب */
    function clock(ms) {
        var d = libya(ms), h = d.getUTCHours();
        return '<bdi>' + (h % 12 || 12) + ':' + pad(d.getUTCMinutes()) + ' ' + (h < 12 ? 'ص' : 'م') + '</bdi>';
    }
    function dayMonth(ms) { var d = libya(ms); return '<bdi dir="ltr">' + pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '</bdi>'; }
    function when(ms) { return (dayNo(ms) === dayNo(Date.now()) ? '' : dayMonth(ms) + ' ') + clock(ms); }
    function count(n, one, two, few, many) { return n === 1 ? one : n === 2 ? two : n + ' ' + (n < 11 ? few : many); }
    function dur(ms) {
        var m = Math.floor(Math.max(0, ms) / 60000), h = Math.floor(m / 60);
        m = m % 60;
        var a = h ? count(h, 'ساعة', 'ساعتان', 'ساعات', 'ساعة') : '', b = m ? count(m, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة') : '';
        return a && b ? a + ' و' + b : a || b || 'أقل من دقيقة';
    }
    function mins(v) { var m = /^(\d{1,2}):(\d{2})$/.exec(v || ''); return m && m[1] < 24 && m[2] < 60 ? m[1] * 60 + Number(m[2]) : -1; }
    /** 09:00 ← «9:00 صباحاً»، 02:00 ← «2:00 ليلاً» (قصيرة حتى لا تنقطع في خانة الهاتف) */
    function hourText(v) {
        var t = mins(v);
        if (t < 0) return v || '—';
        var h = Math.floor(t / 60);
        return (h % 12 || 12) + ':' + pad(t % 60) + ' ' + (h < 5 ? 'ليلاً' : h < 12 ? 'صباحاً' : h === 12 ? 'ظهراً' : 'مساءً');
    }
    /** قائمة أوقات كل نصف ساعة، ومعها القيمة المحفوظة إن كانت غير ذلك (مثل 09:15) */
    function hourOptions(value) {
        var list = [], i, v = mins(value) < 0 ? '' : pad(Math.floor(mins(value) / 60)) + ':' + pad(mins(value) % 60);
        for (i = 0; i < 1440; i += 30) list.push(pad(Math.floor(i / 60)) + ':' + pad(i % 60));
        if (v && list.indexOf(v) === -1) { list.push(v); list.sort(); }
        return (v ? '' : '<option value="">اختر الوقت</option>') + list.map(function (x) {
            return '<option value="' + x + '"' + (x === v ? ' selected' : '') + '>' + hourText(x) + '</option>';
        }).join('');
    }

    // --- المواعيد: نفس حساب الخادم (shiftTimes وdayHours وworkDayStart في payments.js)

    function hm(m) { m = (m + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
    /** المناوبات بالدقائق، من أول مناوبة في يوم العمل: التي قبلها أطول فراغ (الليل). بلا مناوبات: ساعات العمل كلها واحدة */
    function times(shifts, hours) {
        var read = function (s) { return { a: mins(s && s.start), b: mins(s && s.end) }; };
        var ok = function (s) { return s.a >= 0 && s.b >= 0 && s.a !== s.b; };
        var list = (shifts || []).map(read).filter(ok), busy = {}, first = null;
        if (!list.length) list = [read(hours)].filter(ok);
        list.forEach(function (s) { for (var m = s.a; m !== s.b; m = (m + 1) % 1440) busy[m] = true; });
        list.forEach(function (s) {
            s.gap = 0;
            while (s.gap < 1440 && !busy[(s.a - 1 - s.gap + 2880) % 1440]) s.gap++;
            if (!first || s.gap > first.gap) first = s;
        });
        return list.sort(function (x, y) { return (x.a - first.a + 1440) % 1440 - (y.a - first.a + 1440) % 1440; });
    }
    /** من أول مناوبة إلى نهاية آخرها. وقتان متساويان = اليوم كله. null = لا مواعيد */
    function dayHours(list) {
        if (!list.length) return null;
        var a = list[0].a, len = Math.max.apply(null, list.map(function (s) { return (s.b - a + 1440) % 1440 || 1440; }));
        return { start: hm(a), end: hm(a + len), len: len };
    }
    function hoursText(h) { return h.start === h.end ? 'طوال اليوم' : 'من ' + hourText(h.start) + ' إلى ' + hourText(h.end); }
    function nowMins() { var d = libya(Date.now()); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
    function inHours(list) {
        var m = nowMins();
        return list.some(function (s) { return s.a < s.b ? m >= s.a && m < s.b : m >= s.a || m < s.b; });
    }
    /** بداية يوم العمل الحالي (ms): آخر مرة حلّت فيها أول مناوبة */
    function dayStart(list) {
        var back = (nowMins() - (list.length ? list[0].a : 0) + 1440) % 1440;
        return (Math.floor(Date.now() / 60000) - back) * 60000;
    }

    // ------------------------------------------------------------------ الهيكل

    var SEC = 'duty';
    function dock() { return el('mzpDock'); }

    function box(icon, title, hint, body, side) {
        return '<section class="mza-box"><div class="mza-box-head"><div><h4 class="mza-box-title"><i class="fas ' + icon + '"></i> ' + title + '</h4>' +
            (hint ? '<p class="mza-hint">' + hint + '</p>' : '') + '</div>' + (side || '') + '</div>' + body + '</section>';
    }

    function ensureModal() {
        if (el('mzPayAdminModal')) return;
        var host = dock();
        var inner =
            '<div class="mza-tabs" id="mzpTabs">' + TABS.map(function (t) {
                return '<button type="button" class="mza-tab" data-mzp-tab="' + t[0] + '"><i class="fas ' + t[1] + '"></i><span>' + t[2] + '</span></button>';
            }).join('') + '</div>' +
            '<div class="mzo-body">' +
            '<div class="mzo-pane" data-mzp-pane="log">' +
            box('fa-user-check', 'من في الخدمة الآن', '', '<div id="mzpNow"></div>',
                '<button type="button" class="mzo-btn ghost" id="mzpReload"><i class="fas fa-sync"></i> تحديث</button>') +
            box('fa-history', 'سجل خدمة اليوم', '<span id="mzpLogHint"></span>', '<div class="mza-chips" id="mzpWho"></div><div id="mzpLog"></div>') +
            '</div>' +
            '<div id="mzpCfg" hidden></div>' +
            '</div>';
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
        var modal = el('mzPayAdminModal');
        if (!host) {
            el('mzpClose').addEventListener('click', close);
            modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
        }
        // إعدادات كُتبت ولم تُحفظ بعد: الذهاب إلى «السجل» أو إلى قسم آخر ثم العودة لا يمسحها. الرقم السري له زر حفظ وحده
        ['input', 'change'].forEach(function (ev) {
            el('mzpCfg').addEventListener(ev, function (e) { if (!e.target.classList.contains('mzp-pin-in')) touch(); });
        });
        each(modal.querySelectorAll('[data-mzp-tab]'), function (b) {
            b.addEventListener('click', function () { switchTab(b.getAttribute('data-mzp-tab')); });
        });
        el('mzpReload').addEventListener('click', refreshLog);
        el('mzpWho').addEventListener('click', function (e) {
            var b = e.target.closest('[data-who]');
            if (!b) return;
            st.who = b.getAttribute('data-who');
            renderLog();
        });
    }

    function touch() { st.dirty = true; syncBar(); }
    function syncBar() {
        var bar = el('mzpBar');
        if (!bar) return;
        bar.hidden = !st.dirty && !st.suggest;
        el('mzpBarText').textContent = st.dirty ? 'لديك تعديلات لم تُحفظ بعد.' : 'اختيارات مقترحة. اضغط «حفظ» لاعتمادها.';
        el('mzpUndo').hidden = !st.dirty;
    }

    function switchTab(tab) {
        var modal = el('mzPayAdminModal');
        if (tab !== 'log' && !isOwner()) tab = 'log';
        st.tab = tab;
        el('mzpTabs').hidden = !isOwner();          // بقية المدراء لهم التبويب الأول وحده
        each(modal.querySelectorAll('[data-mzp-tab]'), function (b) {
            var on = b.getAttribute('data-mzp-tab') === tab;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        modal.querySelector('[data-mzp-pane="log"]').hidden = tab !== 'log';
        el('mzpCfg').hidden = tab === 'log';
        if (tab === 'log') { if (Date.now() - (st.logAt || 0) > 60000) refreshLog(); return; }
        showPane();
        if (!st.dirty && Date.now() - (st.cfgAt || 0) > 60000) loadConfig();
    }
    function showPane() {
        each(document.querySelectorAll('#mzpCfg [data-mzp-pane]'), function (p) { p.hidden = p.getAttribute('data-mzp-pane') !== st.tab; });
    }
    function refreshLog() { st.logAt = Date.now(); loadLog(); }

    /** ظهر قسم «المناوبات والدفع»: أول مرة على «الخدمة والسجل»، وبعدها يتجدد المعروض إن مضت دقيقة */
    function show() {
        ensureModal();
        switchTab(st.tab || 'log');         // إعدادات لم تُحفظ بعد لا تُمسح (st.dirty)
    }

    /** tab: يفتح تبويباً بعينه (نافذة «إدارة الموظفين» تفتح «المناديب وأرقامهم») */
    function open(tab) {
        var want = typeof tab === 'string' ? tab : '';
        if (dock()) {
            if (window.mzSections) window.mzSections.open(SEC);
            ensureModal();
            if (want) st.tab = want;
            show();
            return;
        }
        ensureModal();
        el('mzPayAdminModal').style.display = 'flex';
        switchTab(want || (isOwner() ? 'staff' : 'log'));
    }
    function close() {
        var m = el('mzPayAdminModal');
        if (m && !dock()) m.style.display = 'none';
    }
    window.openPayAdminModal = open;
    // رُقّي مندوب أو أُلغيت صلاحيته من «إدارة الموظفين»: تخرج بطاقته فوراً، وما كُتب ولم يُحفظ يبقى
    window.addEventListener('mzStaffRole', function (e) {
        var u = e.detail && e.detail.uid, not = function (x) { return x.uid !== u; };
        st.cfgAt = 0;
        st.logAt = 0;
        if (!u || e.detail.role === 'staff' || !el('mzpShifts')) return;    // بطاقة الجديد تظهر عند القراءة التالية
        st.staff = st.staff.filter(not);
        if (st.cfg && st.cfg.staff) st.cfg.staff = st.cfg.staff.filter(not);
        each(cards(), function (c) { if (c.getAttribute('data-uid') === u) c.parentNode.removeChild(c); });
        each(el('mzpUsdtUid').options, function (o) { if (o && o.value === u) o.parentNode.removeChild(o); });
        syncRoles();
    });

    function loadStaff() {
        return db.collection('customers').where('role', '==', 'staff').get().then(function (s) {
            st.staff = s.docs.map(function (d) {
                var x = d.data() || {};
                return { uid: d.id, name: (x.firstName || String(x.name || '').split(' ')[0] || 'مندوب').trim() };
            });
            return st.staff;
        });
    }
    function inCfg(u) { return ((st.cfg && st.cfg.staff) || []).filter(function (x) { return x.uid === u; })[0]; }
    function nameOf(u) {
        var f = st.staff.filter(function (x) { return x.uid === u; })[0] || inCfg(u);
        return f ? f.name : (u ? u.slice(0, 6) + '…' : '—');
    }

    // ------------------------------------------------------------------ 1. الخدمة والسجل

    /** من في الخدمة الآن، الأقدم أولاً (duty/current.on؛ والمستند القديم فيه مناوب واحد) */
    function onDutyList(d) {
        if (d.on) return Object.keys(d.on).map(function (u) { return { uid: u, name: d.on[u].name || '', since: d.on[u].since || 0 }; })
            .sort(function (a, b) { return a.since - b.since; });
        return d.uid ? [{ uid: d.uid, name: d.name || '', since: d.since || 0 }] : [];
    }

    function loadLog() {
        var now = el('mzpNow');
        if (!st.log.length) now.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        Promise.all([
            loadStaff().catch(function () { return []; }),
            db.collection('duty').doc('current').get(),
            db.collection('duty_log').orderBy('start', 'desc').limit(60).get(),
            db.collection('pay_config').doc('current').get()
        ]).then(function (r) {
            // الإعدادات المفتوحة للتعديل تبقى على نسختها (المقارنة عند الحفظ)
            var cfg = r[3].exists ? r[3].data() : null, day = times(cfg && cfg.shifts, cfg && cfg.hours), on = onDutyList(r[1].exists ? r[1].data() || {} : {});
            if (!st.cfgAt) st.cfg = cfg;
            renderNow(cfg, on, day);
            // يوم العمل الحالي وحده (طلب المالك 2026-12-25). الخادم يمسح ما قبله، وهذا يخفيه في اللحظة نفسها
            st.log = r[2].docs.map(function (x) { return x.data() || {}; }).filter(function (x) {
                return x.start >= dayStart(day) - EARLY || (!x.end && on.some(function (o) { return o.uid === x.uid; }));
            });
            el('mzpLogHint').textContent = 'متى بدأ كل مندوب خدمته ومتى انتهت. يُمسح السجل كل يوم' + (day.length ? ' الساعة ' + hourText(hm(day[0].a)) : '') + '.';
            renderLog();
        }).catch(function (e) {
            now.innerHTML = '<p class="mzo-off">تعذّر التحميل: ' + esc((e && e.message) || '') + '</p>';
        });
    }

    /** بطاقة لكل مندوب: أخضر في الخدمة (ومعه زر إيقافه)، رمادي خارجها، والمشرف يتابع ولا يسجّل دخوله */
    function renderNow(cfg, all, day) {
        var sup = (cfg && cfg.supervisorUid) || '';
        var on = all.filter(function (x) { return x.uid !== sup; });
        var people = ((cfg && cfg.staff) || []).slice();
        on.forEach(function (x) { if (!people.some(function (p) { return p.uid === x.uid; })) people.push(x); });
        var at = function (u) { return on.filter(function (x) { return x.uid === u; })[0]; };
        people.sort(function (a, b) { return (a.uid === sup) - (b.uid === sup) || !!at(b.uid) - !!at(a.uid); });
        var line = '', hours = dayHours(day);
        if (cfg && !on.length) {
            var s = people.filter(function (p) { return p.uid === sup; })[0];
            line = (inHours(day) ? 'لا أحد في الخدمة. ' : '🌙 نحن الآن خارج أوقات المناوبات. ') +
                (s && (s.libyana || []).concat(s.madar || []).length ? 'تظهر للعملاء أرقام المشرف «' + esc(s.name) + '» حتى يبدأ أحد المناديب.'
                    : 'ينتظر من يريد الدفع حتى يبدأ أحد المناديب.');
        }
        el('mzpNow').innerHTML =
            (!cfg ? '<p class="mzp-empty">لم تُضبط المناوبات بعد. ابدأ من تبويب «المناديب وأرقامهم».</p>'
                : hours ? '<p class="mzp-hours"><i class="far fa-clock"></i> ساعات العمل: ' + hoursText(hours) + '</p>' : '') +
            (line ? '<p class="mzp-empty">' + line + '</p>' : '') +
            '<div class="mzp-tiles">' + people.map(function (p) {
                var d = at(p.uid), isSup = p.uid === sup;
                return '<div class="mzp-tile' + (d ? ' is-on' : isSup ? ' is-sup' : '') + '">' +
                    '<div class="mzp-tile-text"><b>' + esc(p.name || nameOf(p.uid)) + '</b><small>' +
                    (isSup ? '<i class="fas fa-user-shield"></i> مشرف: يتابع المناديب' : d ? 'في الخدمة منذ ' + when(d.since) + '</small><small>المدة: ' + dur(Date.now() - d.since) : 'خارج الخدمة') + '</small></div>' +
                    (d ? '<button type="button" class="mzo-btn danger sm" data-stop="' + esc(p.uid) + '">إيقاف خدمته</button>' : '') + '</div>';
            }).join('') + '</div>';
        each(el('mzpNow').querySelectorAll('[data-stop]'), function (b) {
            b.addEventListener('click', function () { stopDuty(at(b.getAttribute('data-stop')), b); });
        });
    }
    function stopDuty(x, btn) {
        ask('هل تريد إيقاف خدمة «' + x.name + '» الآن؟\nستختفي أرقامه من صندوق الدفع، ويستطيع أن يبدأ خدمته من جديد.', { title: 'إيقاف الخدمة', okText: 'نعم، أوقفها' }).then(function (yes) {
            if (!yes) return;
            btn.disabled = true;
            functions.httpsCallable('staffDuty', { timeout: 15000 })({ action: 'stop', uid: x.uid }).then(function () {
                toast('تم إيقاف خدمة ' + x.name, 'success');
                refreshLog();
            }).catch(function (e) { btn.disabled = false; toast(fnErr(e), 'error'); });
        });
    }

    function renderLog() {
        var names = [];
        st.log.forEach(function (x) { if (x.name && names.indexOf(x.name) === -1) names.push(x.name); });
        names.sort();
        if (st.who && names.indexOf(st.who) === -1) st.who = '';
        el('mzpWho').innerHTML = names.length < 2 ? '' : [''].concat(names).map(function (n) {
            return '<button type="button" class="mza-chip' + (n === st.who ? ' active' : '') + '" data-who="' + esc(n) + '">' + (n ? esc(n) : 'الكل') + '</button>';
        }).join('');
        el('mzpLog').innerHTML = st.log.filter(function (x) { return !st.who || x.name === st.who; }).map(function (x) {
            return '<div class="mzp-row"><b>' + esc(x.name) + '</b>' +
                '<span class="mzp-row-time">من ' + clock(x.start) + (x.end ? ' إلى ' + clock(x.end) : '') +
                (x.inHours === false ? ' <small>بدأ خارج أوقات المناوبات</small>' : '') + '</span>' +
                '<span class="mzp-row-dur">' + dur((x.end || Date.now()) - x.start) + '</span>' +
                '<span class="mzp-row-how">' + (x.end ? esc(END_REASON[x.endReason] || '') : '<span class="mzo-on">في الخدمة الآن</span>') + '</span></div>';
        }).join('') || '<p class="mzo-muted">لم يبدأ أحد الخدمة اليوم.</p>';
    }

    // ------------------------------------------------------------------ 2-4. الإعدادات (المالك)

    function loadConfig() {
        st.dirty = false;
        st.cfgAt = Date.now();
        var host = el('mzpCfg');
        if (!host.firstChild) host.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        return Promise.all([
            loadStaff(),
            db.collection('pay_config').doc('current').get(),
            db.collection('pay_config').doc('pins').get(),
            db.collection('systemSettings').doc('orders').get()
        ]).then(function (r) {
            if (st.dirty) return;       // بدأ التعديل أثناء التحديث: لا نمسح ما كتبه
            st.cfg = r[1].exists ? r[1].data() : null;
            st.pins = r[2].exists ? r[2].data() || {} : {};
            // بترتيب يوم العمل. إعدادات بلا مناوبات: ساعات العمل كلها مناوبة واحدة
            st.shifts = times(st.cfg ? st.cfg.shifts : DAY_SHIFTS, st.cfg && st.cfg.hours).map(function (s) { return { start: hm(s.a), end: hm(s.b) }; });
            renderConfig(host, r[3].exists ? r[3].data() || {} : {});
        }).catch(function (e) { st.cfgAt = 0; host.innerHTML = '<p class="mzo-off">تعذّر التحميل: ' + esc((e && e.message) || '') + '</p>'; });
    }

    /** إبراهيم هو المشرف ومستلم USDT ما لم يختر المالك غيره (طلبه 2026-12-25) */
    function ibrahim() {
        var f = st.staff.filter(function (x) { return /[اإأ]براهيم/.test(String(x.name || '')); });
        return f.length === 1 ? f[0].uid : '';
    }

    function renderConfig(host, flags) {
        var cfg = st.cfg || {};
        var supervisor = cfg.supervisorUid || (cfg.supervisorSet ? '' : ibrahim());
        var usdt = cfg.usdtUid === undefined ? ibrahim() : cfg.usdtUid;
        st.suggest = !st.cfg || (!cfg.supervisorUid && !!supervisor) || (cfg.usdtUid === undefined && !!usdt);
        host.innerHTML =
            '<div data-mzp-pane="staff">' + staffPane(supervisor) + '</div>' +
            '<div data-mzp-pane="time">' + timePane(cfg) + '</div>' +
            '<div data-mzp-pane="pay">' + payPane(cfg, flags, usdt) + '</div>' +
            '<div class="mza-savebar" id="mzpBar" hidden><span id="mzpBarText"></span><span class="mza-savebar-btns">' +
            '<button type="button" class="mzo-btn ghost" id="mzpUndo">تراجع</button><button type="button" class="mzo-btn" id="mzpSave"><i class="fas fa-save"></i> حفظ</button></span></div>';
        renderShifts();
        syncRoles();
        showPane();
        syncBar();

        each(host.querySelectorAll('.mzp-role button'), function (b) {
            b.addEventListener('click', function () { setRole(b.closest('.mzp-card'), b.getAttribute('data-role')); });
        });
        each(host.querySelectorAll('.mzp-pin-set'), function (b) {
            b.addEventListener('click', function () {
                var card = b.closest('.mzp-card');
                var v = latin(card.querySelector('.mzp-pin-in').value).trim();
                if (!/^\d{4}$/.test(v)) { toast('الرقم السري 4 أرقام', 'error'); return; }
                setPin(card.getAttribute('data-uid'), { pin: v }, b);
            });
        });
        each(host.querySelectorAll('.mzp-pin-clear'), function (b) {
            b.addEventListener('click', function () {
                ask('هل تريد مسح الرقم السري؟\nلن يستطيع المندوب دخول الخدمة حتى تحدد له رقماً جديداً.', { title: 'الرقم السري', okText: 'نعم، امسحه' }).then(function (yes) {
                    if (yes) setPin(b.closest('.mzp-card').getAttribute('data-uid'), { clear: true }, b);
                });
            });
        });
        el('mzpShifts').addEventListener('change', syncTimes);
        el('mzpAddShift').addEventListener('click', function () {
            // تبدأ المناوبة الجديدة حيث انتهت الأخيرة، ويختار المدير نهايتها
            collectShifts();
            var last = st.shifts[st.shifts.length - 1];
            st.shifts.push({ start: last ? last.end : '', end: '' });
            renderShifts();
            touch();
        });
        ['mzpRemind', 'mzpSaleDuty'].forEach(function (id) {
            el(id).addEventListener('click', function () {
                this.setAttribute('aria-checked', isOn(id) ? 'false' : 'true');
                syncTimes();
                touch();
            });
        });
        el('mzpSave').addEventListener('click', save);
        el('mzpUndo').addEventListener('click', function () { loadConfig(); });
        el('mzpPayBox').addEventListener('click', function () { flipPayBox(this, flags.payBox === true && flags.enabled === true); });
    }

    // --- المناديب وأرقامهم

    function pinText(pin) { return pin ? '<span class="mzo-on">محدد</span> <small>(' + when(pin) + ')</small>' : '<span class="mzo-off">غير محدد</span>'; }

    function staffPane(supervisor) {
        var people = st.staff.slice().sort(function (a, b) { return !!inCfg(b.uid) - !!inCfg(a.uid); });
        if (!people.length) return box('fa-users', 'المناديب', '', '<p class="mzp-empty">لا توجد حسابات مناديب. أضفهم من «إدارة الموظفين».</p>');
        return box('fa-users', 'دور كل مندوب وأرقامه', 'الأرقام هي التي يحوّل إليها العميل رصيد ليبيانا أو المدار حين يكون المندوب في الخدمة. إن كان في الخدمة أكثر من مندوب ظهرت أرقامهم كلها.',
            '<p class="mzp-empty" id="mzpNoSup" hidden>لا يوجد مشرف: تصل تنبيهات التأخير إليك أنت، ومن يريد الدفع ولا أحد في الخدمة ينتظر حتى يبدأ مندوب.</p>' +
            '<div class="mzp-staff">' + people.map(function (s) {
                var c = inCfg(s.uid), pin = st.pins[s.uid], role = supervisor === s.uid ? 'sup' : c ? 'staff' : 'off';
                return '<div class="mzp-card" data-uid="' + esc(s.uid) + '" data-role="' + role + '">' +
                    '<div class="mzp-card-head"><b>' + esc(s.name) + '</b><div class="mza-seg mzp-role" role="group" aria-label="دور ' + esc(s.name) + '">' + ROLES.map(function (r) {
                        return '<button type="button" data-role="' + r[0] + '">' + r[1] + '</button>';
                    }).join('') + '</div></div>' +
                    '<p class="mzp-note mzp-note-sup"><i class="fas fa-user-shield"></i> يتابع المناديب ولا يسجّل دخول الخدمة: يذكّر من لم يبدأ، ويوقف خدمة من نسي، وتصل إليه التنبيهات. وتظهر أرقامه للعملاء كلما لم يكن أحد في الخدمة، ليلاً ونهاراً.</p>' +
                    '<p class="mzp-note mzp-note-off">لا يدخل الخدمة، ولا تظهر أرقامه للعملاء.</p>' +
                    '<div class="mzp-fields">' +
                    '<label class="mza-field">الاسم الذي يراه العميل<input type="text" class="staff-input mzp-name" maxlength="40" value="' + esc(c ? c.name : s.name) + '"></label>' +
                    '<div class="mzp-nums"><label class="mza-field">أرقام ليبيانا<textarea class="staff-input mzp-lib" dir="ltr" rows="2" placeholder="09XXXXXXXX">' + esc(c ? (c.libyana || []).join('\n') : '') + '</textarea></label>' +
                    '<label class="mza-field">أرقام المدار<textarea class="staff-input mzp-mad" dir="ltr" rows="2" placeholder="09XXXXXXXX">' + esc(c ? (c.madar || []).join('\n') : '') + '</textarea></label></div>' +
                    (c && c.selfAt ? '<p class="mzp-self"><i class="fas fa-sync-alt"></i> غيّر رقمه بنفسه: ' + when(c.selfAt) + '</p>' : '') +
                    '<div class="mzp-pin"><span class="mzp-pin-state">الرقم السري: ' + pinText(pin) + '</span>' +
                    '<span class="mzp-pin-edit"><input type="password" inputmode="numeric" maxlength="4" class="staff-input mzp-pin-in" dir="ltr" placeholder="4 أرقام" autocomplete="off">' +
                    '<button type="button" class="mzo-btn ghost mzp-pin-set">' + (pin ? 'تغيير' : 'تحديد') + '</button>' +
                    '<button type="button" class="mzo-btn ghost mzp-pin-clear"' + (pin ? '' : ' hidden') + '>مسح</button></span></div>' +
                    '</div></div>';
            }).join('') + '</div>' +
            '<p class="mza-foot">أكثر من رقم للشبكة نفسها: اكتب كل رقم في سطر. وبالرقم السري يدخل المندوب الخدمة ويغيّر أرقامه بنفسه، ويظهر تغييره هنا.</p>');
    }

    function cards() { return document.querySelectorAll('#mzpCfg .mzp-card'); }
    function roleOf(card) { return card.getAttribute('data-role'); }
    /** مشرف واحد: اختياره من جديد يعيد السابق مندوباً */
    function setRole(card, role) {
        if (roleOf(card) === role) return;
        if (role === 'sup') each(cards(), function (c) { if (roleOf(c) === 'sup') c.setAttribute('data-role', 'staff'); });
        card.setAttribute('data-role', role);
        syncRoles();
        touch();
    }
    function syncRoles() {
        each(cards(), function (c) {
            each(c.querySelectorAll('.mzp-role button'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-role') === roleOf(c) ? 'true' : 'false'); });
        });
        if (el('mzpNoSup')) el('mzpNoSup').hidden = !!supUid();
    }
    function supUid() {
        var out = '';
        each(cards(), function (c) { if (roleOf(c) === 'sup') out = c.getAttribute('data-uid'); });
        return out;
    }

    function setPin(staffUid, data, btn) {
        if (!isOwner()) { toast('الرقم السري يحدده المالك فقط', 'error'); return; }
        btn.disabled = true;
        data.uid = staffUid;
        functions.httpsCallable('adminSetStaffPin', { timeout: 15000 })(data).then(function () {
            toast(data.clear ? 'تم مسح الرقم السري' : 'تم حفظ الرقم السري (مشفّراً). أبلغه للمندوب بنفسك', 'success');
            if (typeof logActivity === 'function') logActivity({ action: data.clear ? 'staff_pin_cleared' : 'staff_pin_set', category: 'admin', severity: 'info', title: (data.clear ? 'مسح' : 'تحديد') + ' الرقم السري لـ ' + nameOf(staffUid), details: { staffUid: staffUid } });
            // إعدادات لم تُحفظ بعد تبقى كما هي: يتغيّر سطر الرقم السري وحده
            return db.collection('pay_config').doc('pins').get().then(function (s) {
                st.pins = s.exists ? s.data() || {} : {};
                var card = document.querySelector('#mzpCfg .mzp-card[data-uid="' + staffUid + '"]');
                if (!card) return;
                card.querySelector('.mzp-pin-state').innerHTML = 'الرقم السري: ' + pinText(st.pins[staffUid]);
                card.querySelector('.mzp-pin-set').textContent = st.pins[staffUid] ? 'تغيير' : 'تحديد';
                card.querySelector('.mzp-pin-clear').hidden = !st.pins[staffUid];
                card.querySelector('.mzp-pin-in').value = '';
            });
        }).catch(function (e) { toast(fnErr(e), 'error'); }).then(function () { btn.disabled = false; });
    }

    // --- المواعيد والتذكير

    function timePane(cfg) {
        return box('fa-clock', 'مواعيد المناوبات', 'بتوقيت ليبيا. غيّرها متى شئت، في رمضان مثلاً، ويتبعها كل شيء: التذكير، والإيقاف التلقائي، وساعات العمل.',
            '<div id="mzpShifts"></div><button type="button" class="mzo-btn ghost" id="mzpAddShift"><i class="fas fa-plus"></i> إضافة مناوبة</button>' +
            '<p class="mzp-sum" id="mzpSum" role="status"></p>' +
            '<p class="mza-foot">إن انتهت مناوبة مندوب ولم يوقف خدمته توقفت وحدها بعد نصف ساعة. وكلما لم يكن أحد في الخدمة ظهرت للعملاء أرقام المشرف.</p>') +
            box('fa-bell', 'تذكير المناديب ببدء الخدمة', 'إشعار في بداية كل مناوبة لمن لم يعمل اليوم، ويتكرر كل نصف ساعة حتى يبدأ أحدهم الخدمة.',
                '<p class="mzp-sum" id="mzpRemindAt" role="status"></p>',
                '<button type="button" class="mza-switch" id="mzpRemind" role="switch" aria-label="تذكير المناديب ببدء الخدمة" aria-checked="' + (cfg.remind === false ? 'false' : 'true') + '"></button>') +
            // منع البيع خارج الخدمة (طلب المالك 2026-12-25): الخادم يمنع (firestore.rules و redeemCompanyCode)
            box('fa-lock', 'منع البيع خارج الخدمة', 'لا يسجّل المندوب أي مبيعة إلا وهو في الخدمة. أنت والمشرف مستثنيان، ومن لا يشارك في الخدمة لا يستطيع البيع.',
                '<p class="mza-foot">إن تعطّل هاتف مندوب أو انقطع عنه الإنترنت فأوقف المنع مؤقتاً.</p>',
                '<button type="button" class="mza-switch" id="mzpSaleDuty" role="switch" aria-label="منع البيع خارج الخدمة" aria-checked="' + (cfg.saleNeedsDuty === true ? 'true' : 'false') + '"></button>');
    }
    function isOn(id) { return el(id).getAttribute('aria-checked') === 'true'; }

    /** ما تصير إليه المواعيد وهو يختارها: مدة كل مناوبة، ساعات العمل، الفراغ بين مناوبتين، ومواعيد التذكير */
    function syncTimes() {
        collectShifts();
        each(document.querySelectorAll('#mzpShifts .mzp-shift'), function (r, i) {
            var s = st.shifts[i], a = mins(s.start), b = mins(s.end);
            r.querySelector('.mzp-shift-len').textContent = a < 0 || b < 0 ? '' : a === b ? 'اختر وقتين مختلفين' : dur((b - a + 1440) % 1440 * 60000);
        });
        var list = times(st.shifts), h = dayHours(list), gaps = [], end = 0;
        list.forEach(function (s, i) {
            var from = (s.a - list[0].a + 1440) % 1440, to = from + (s.b - s.a + 1440) % 1440;
            if (i && from > end) gaps.push('بين ' + hourText(hm(list[0].a + end)) + ' و' + hourText(hm(s.a)));
            end = Math.max(end, to);
        });
        el('mzpSum').textContent = h ? 'ساعات العمل: ' + hoursText(h) + (h.start === h.end ? '' : ' (' + dur(h.len * 60000) + ')') + '.' + (gaps.length ? ' لا مناوبة ' + gaps.join('، ولا ') + '.' : '') : '';
        el('mzpRemindAt').textContent = !isOn('mzpRemind') ? 'التذكير متوقف، ولا يصل إلى المناديب شيء.'
            : list.length ? 'مواعيد التذكير: ' + list.map(function (s) { return hourText(hm(s.a)); }).join('، ') + '.' : '';
    }

    function collectShifts() {
        st.shifts = [];
        each(document.querySelectorAll('#mzpShifts .mzp-shift'), function (r) {
            st.shifts.push({ start: r.querySelector('.mzp-s').value, end: r.querySelector('.mzp-e').value });
        });
    }
    function renderShifts() {
        el('mzpShifts').innerHTML = st.shifts.map(function (s, i) {
            return '<div class="mzp-shift" data-i="' + i + '">' +
                '<div class="mzp-shift-time"><select class="staff-input mzp-s" aria-label="من">' + hourOptions(s.start) + '</select><span>إلى</span><select class="staff-input mzp-e" aria-label="إلى">' + hourOptions(s.end) + '</select></div>' +
                '<small class="mzp-shift-len"></small>' +
                // مناوبة واحدة على الأقل: منها ساعات العمل
                (st.shifts.length > 1 ? '<button type="button" class="mzo-btn ghost mzp-del" title="حذف المناوبة" aria-label="حذف المناوبة"><i class="fas fa-trash"></i></button>' : '') + '</div>';
        }).join('');
        syncTimes();
        each(el('mzpShifts').querySelectorAll('.mzp-del'), function (b) {
            b.addEventListener('click', function () {
                collectShifts();
                st.shifts.splice(Number(b.closest('.mzp-shift').getAttribute('data-i')), 1);
                renderShifts();
                touch();
            });
        });
    }

    // --- أرقام الدفع

    function payPane(cfg, flags, usdt) {
        var payOn = flags.enabled === true && flags.payBox === true;
        var mg = cfg.manager || {};
        var field = function (m) {
            // عنوانا المحفظة: الافتراضي يظهر ما لم يُحفظ غيره (حقل فارغ محفوظ = لا يظهر للعميل)
            var val = m.wallet ? (mg[m.key] === undefined ? m.wallet : mg[m.key]) : (mg[m.key] || m.def || '');
            return '<label class="mza-field">' + m.label + '<input type="text" class="staff-input mzp-mg" data-k="' + m.key + '" dir="' + (m.def ? 'rtl' : 'ltr') +
                '" maxlength="' + (m.key.indexOf('usdt') === 0 ? 80 : m.def ? 60 : 40) + '" placeholder="' + (m.ph || '') + '" value="' + esc(val) + '"></label>';
        };
        return box('fa-wallet', 'صندوق الدفع للعملاء: ' + (payOn ? '<span class="mzo-on">يعمل</span>' : '<span class="mzo-off">متوقف</span>'),
            flags.enabled !== true ? 'فعّل «نظام رقم الطلب» من «طلبات الموقع» أولاً.' :
                payOn ? 'يرى العميل «ادفع الآن» بأرقام من في الخدمة ثم يضغط «دفعت». والطلب الذي لا يُدفع خلال 5 دقائق يُحذف تلقائياً.' : 'يُكمل العميل طلبه عبر واتساب بالطريقة القديمة.',
            '', '<button type="button" class="mzo-btn ' + (payOn ? 'danger' : '') + '" id="mzpPayBox"' + (flags.enabled !== true && !payOn ? ' disabled' : '') + '>' + (payOn ? 'إيقاف' : 'تشغيل') + '</button>') +
            box('fa-money-check-alt', 'أرقامك لبقية طرق الدفع', 'الطريقة التي لا رقم لها: يرى العميل «لا يوجد رقم متاح» ويصلك تنبيه. أما أرقام ليبيانا والمدار ففي تبويب «المناديب وأرقامهم».',
                '<div class="mzp-pays">' + MANAGER.map(function (g) {
                    return '<div class="mzp-pay"><h5><i class="fas ' + g.icon + '"></i> ' + g.title + '</h5>' + g.fields.map(field).join('') +
                        (g.title === 'USDT' ? '<label class="mza-field">من تصله طلبات USDT ويؤكدها<select class="staff-input" id="mzpUsdtUid"><option value="">من في الخدمة</option>' +
                            st.staff.map(function (x) { return '<option value="' + esc(x.uid) + '"' + (x.uid === usdt ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label>' : '') +
                        (g.note ? '<p class="mza-foot">' + g.note + (g.title === 'USDT' ? ' ومستلم USDT تصله طلباته ولو لم يكن أحد في الخدمة، وتُحسب في صندوق «الدولار» عنده.' : '') + '</p>' : '') + '</div>';
                }).join('') + '</div>');
    }

    function flipPayBox(btn, payOn) {
        if (!payOn && !st.cfg) { toast('احفظ الأرقام والإعدادات أولاً', 'error'); return; }
        btn.disabled = true;
        db.collection('systemSettings').doc('orders').set({ payBox: !payOn, updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: uid() }, { merge: true })
            .then(function () {
                toast(payOn ? 'تم إيقاف صندوق الدفع. يُكمل العملاء عبر واتساب' : 'تم تشغيل صندوق الدفع', 'success');
                if (typeof logActivity === 'function') logActivity({ action: 'paybox_flag', category: 'admin', severity: 'warning', title: payOn ? 'إيقاف صندوق الدفع' : 'تشغيل صندوق الدفع', details: {} });
                return repaintPayBox();
            }).catch(function (e) { btn.disabled = false; toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error'); });
    }
    /** بعد التشغيل أو الإيقاف: يتغيّر صندوق المفتاح وحده، وما كُتب في الأرقام ولم يُحفظ يبقى */
    function repaintPayBox() {
        return db.collection('systemSettings').doc('orders').get().then(function (s) {
            var flags = s.exists ? s.data() || {} : {}, tmp = document.createElement('div');
            tmp.innerHTML = payPane(st.cfg || {}, flags, '');
            var old = el('mzpPayBox').closest('.mza-box');
            old.parentNode.replaceChild(tmp.querySelector('.mza-box'), old);
            el('mzpPayBox').addEventListener('click', function () { flipPayBox(this, flags.payBox === true && flags.enabled === true); });
        });
    }

    // ------------------------------------------------------------------ الحفظ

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
            each(cards(), function (c) {
                var u = c.getAttribute('data-uid');
                if (!was[u] || !now[u]) return;
                [['.mzp-lib', 'libyana'], ['.mzp-mad', 'madar']].forEach(function (f) {
                    var input = c.querySelector(f[0]), old = (was[u][f[1]] || []).join(), cur = now[u][f[1]] || [];
                    if (old === cur.join() || nums(input.value).join() !== old) return;
                    input.value = cur.join('\n');
                    if (names.indexOf(now[u].name) === -1) names.push(now[u].name);
                });
            });
            st.cfg = fresh;
            return names;
        });
    }

    /** خطأ في حقل: نفتح تبويبه ونذهب إليه، فلا يبحث المدير عنه */
    function fail(msg, tab, input) {
        toast(msg, 'error');
        if (st.tab !== tab) switchTab(tab);
        if (input) { try { input.focus(); } catch (e) { } }
    }

    // merged: أسماء من غيّروا أرقامهم أثناء فتح الصفحة (إعادة الحفظ بعد الدمج)
    function save(ev, merged) {
        if (!isOwner()) { toast('لا يعدّل أرقام الدفع إلا المالك', 'error'); return; }
        collectShifts();
        var bad = null;
        var staff = [];
        each(cards(), function (c) {
            if (roleOf(c) === 'off') return;
            var name = c.querySelector('.mzp-name').value.trim() || nameOf(c.getAttribute('data-uid'));
            var row = { uid: c.getAttribute('data-uid'), name: name, libyana: nums(c.querySelector('.mzp-lib').value), madar: nums(c.querySelector('.mzp-mad').value) };
            [['.mzp-lib', row.libyana], ['.mzp-mad', row.madar]].forEach(function (f) {
                f[1].forEach(function (n) {
                    if (!/^(\+?218|0)?9\d{8}$/.test(n.replace(/[\s\-]/g, ''))) bad = bad || ['رقم غير صحيح عند ' + name + ': ' + n, c.querySelector(f[0])];
                });
            });
            staff.push(row);
        });
        if (bad) { fail(bad[0], 'staff', bad[1]); return; }
        var manager = {};
        each(document.querySelectorAll('#mzpCfg .mzp-mg'), function (i) { manager[i.getAttribute('data-k')] = i.value.trim(); });
        var half = -1;
        st.shifts.forEach(function (s, i) { if (half < 0 && (mins(s.start) < 0 || mins(s.end) < 0 || s.start === s.end)) half = i; });
        if (half >= 0) { fail('أكمل وقت كل مناوبة (من وإلى)، أو احذفها', 'time', document.querySelectorAll('#mzpShifts .mzp-shift')[half].querySelector(mins(st.shifts[half].start) < 0 ? '.mzp-s' : '.mzp-e')); return; }
        var day = dayHours(times(st.shifts));
        if (!day) { fail('أضف مناوبة واحدة على الأقل', 'time', el('mzpAddShift')); return; }
        var usdtUid = el('mzpUsdtUid').value;
        if (usdtUid && !staff.some(function (s) { return s.uid === usdtUid; })) {
            fail('مستلم USDT «' + nameOf(usdtUid) + '» لا يشارك في الخدمة. اجعله «مندوب خدمة» أو «مشرف»، أو اختر غيره', 'pay', el('mzpUsdtUid'));
            return;
        }
        var cfg = {
            // hours: للخادم الأقدم من بيتا 2.3.7 (الجديد يحسبها من المناوبات)
            hours: { start: day.start, end: day.end }, supervisorUid: supUid(), supervisorSet: true, staff: staff, manager: manager, shifts: st.shifts,
            remind: isOn('mzpRemind'), saleNeedsDuty: isOn('mzpSaleDuty'), usdtUid: usdtUid
        };
        var btn = el('mzpSave');
        btn.disabled = true;
        functions.httpsCallable('payConfigSave', { timeout: 20000 })({ config: cfg, loadedAt: (st.cfg && st.cfg.updatedAt) || 0 }).then(function () {
            toast('تم الحفظ' + (merged && merged.length ? '، ومعه الرقم الجديد الذي غيّره ' + merged.join(' و') + ' قبل قليل' : ''), 'success');
            if (typeof logActivity === 'function') logActivity({ action: 'pay_config_saved', category: 'admin', severity: 'warning', title: 'تعديل أرقام الدفع والمناوبات', details: { staff: staff.length } });
            st.logAt = 0;       // بطاقات «من في الخدمة الآن» تتبع الإعدادات الجديدة
            loadConfig();
        }).catch(function (e) {
            if (String((e && e.message) || '') === 'stale' && !merged) return mergeSelfNumbers().then(function (names) { save(null, names); return true; });
            toast('تعذّر الحفظ: ' + (String((e && e.message) || '') === 'stale' ? 'تغيّرت الإعدادات قبل قليل من جهاز آخر. حدّث الصفحة ثم أعد التعديل والحفظ.' : fnErr(e)), 'error');
        }).then(function (again) { if (again !== true && el('mzpSave')) el('mzpSave').disabled = false; });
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
        if (!bar || el('btnPayAdmin')) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'btnPayAdmin';
        b.className = 'custom-staff-btn';
        b.title = 'أرقام الدفع، المناوبات، الرقم السري للمناديب وسجل الخدمة';
        b.innerHTML = '<i class="fas fa-user-clock"></i> المناوبات والدفع';
        b.addEventListener('click', open);
        var orders = el('btnSiteOrders');
        if (orders && orders.nextSibling) bar.insertBefore(b, orders.nextSibling);
        else bar.appendChild(b);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
