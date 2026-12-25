/*
 * زر «تسجيل دخول الخدمة» للمناديب (فوق الزر الأصفر للمبيعات) — functions/payments.js (staffDuty).
 * أخضر = أنت في الخدمة، رصاصي = خارج الخدمة. الضغط: الرقم السري (4 أرقام) ← «بدء الخدمة» / «إيقاف الخدمة».
 * أكثر من مندوب في الخدمة في الوقت نفسه (طلب المالك 2026-12-25): كلهم يبيعون، وتظهر أرقامهم كلها للعملاء.
 * يغيّر المندوب رقمه في ليبيانا أو المدار من النافذة نفسها برقمه السري (staffSetNumber، بدل «إيقاف لليوم»).
 * المشرف (طلب المالك 2026-12-25): لا يسجّل دخول الخدمة، وزره ونافذته «متابعة الخدمة»: من في الخدمة ومن لم يبدأ، «تذكير»،
 * «إيقاف خدمته» لمن نسي، والدفع الذي ينتظر التحقق. تظهر أرقامه للعملاء وحدها كلما لم يكن أحد في الخدمة، ليلاً ونهاراً
 * (serving في payments.js). زره أخضر دائماً (طلب المالك 2026-12-25)، وبجانبه من في الخدمة الآن.
 * يُحمَّل من ui.js لحسابات المناديب فقط. ES5.
 */
(function () {
    'use strict';
    // sup: ساعات العمل إن كان صاحب الحساب هو المشرف، وإلا null
    var state = { status: null, duty: null, unsub: null, btn: null, uid: '', view: '', sup: null, armed: null, tick: null, clock: null };
    // البادئات المعتادة لكل شبكة: رقم في غير شبكته يصل إليه الرصيد؟ لا — لذلك تنبيه قبل الحفظ
    var NETS = { libyana: { label: 'ليبيانا', start: ['092', '094'] }, madar: { label: 'المدار', start: ['091', '093'] } };

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined && text !== null) e.textContent = String(text);
        return e;
    }
    function btn(cls, icon, text, onClick) {
        var b = el('button', 'mz-pay-btn ' + (cls || ''));
        b.type = 'button';
        if (icon) { b.appendChild(el('i', icon)); b.appendChild(document.createTextNode(' ')); }
        b.appendChild(document.createTextNode(text));
        if (onClick) b.addEventListener('click', onClick);
        return b;
    }
    function toast(m, t) { if (typeof showToast === 'function') showToast(m, t || 'info', 4500); }
    function call(name, data) {
        if (typeof functions === 'undefined' || !functions) return Promise.reject({ code: 'unavailable' });
        return functions.httpsCallable(name, { timeout: 15000 })(data || {}).then(function (r) { return (r && r.data) || {}; });
    }
    function code(e) { return String((e && e.code) || '').replace('functions/', ''); }
    function hhmm(ms) {
        if (!ms) return '';
        var d = new Date(ms + 2 * 3600 * 1000);
        var p = function (n) { return (n < 10 ? '0' : '') + n; };
        return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
    }
    function latin(v) { return String(v || '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }); }

    /** من في الخدمة الآن، الأقدم أولاً (duty/current.on؛ والمستند القديم فيه مناوب واحد: uid/name/since) */
    function onList(d) {
        var out = [], k;
        d = d || {};
        if (d.on) {
            for (k in d.on) {
                if (Object.prototype.hasOwnProperty.call(d.on, k)) out.push({ uid: k, name: d.on[k].name || '', since: d.on[k].since || 0 });
            }
        } else if (d.uid) out.push({ uid: d.uid, name: d.name || '', since: d.since || 0 });
        out.sort(function (a, b) { return a.since - b.since; });
        return out;
    }
    function has(list, uid) { return list.some(function (x) { return x.uid === uid; }); }
    /** بعد «بدء» أو «إيقاف» ناجح: يتغيّر لون الزر فوراً، ولا ينتظر وصول التحديث المباشر (نت ضعيف) */
    function setOn(uid, name, on) {
        var list = onList(state.duty), map = {};
        if (on && !has(list, uid)) list.push({ uid: uid, name: name || '', since: Date.now() });
        list.forEach(function (x) { if (on || x.uid !== uid) map[x.uid] = { name: x.name, since: x.since }; });
        state.duty = { on: map };
        paint();
    }
    function others(list) { return list.filter(function (x) { return x.uid !== state.uid; }); }
    function names(list) { return list.map(function (x) { return x.name; }).join(' و'); }

    function mins(v) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; }
    /** 15:00 ← «3:00 مساءً» (كما في لوحة المدير وإشعار التذكير) */
    function hourText(v) {
        var t = mins(v), h = Math.floor(t / 60);
        return t < 0 ? '' : (h % 12 || 12) + ':' + ('0' + t % 60).slice(-2) + ' ' + (h < 5 ? 'ليلاً' : h < 12 ? 'صباحاً' : h === 12 ? 'ظهراً' : 'مساءً');
    }
    /** داخل ساعات العمل الآن؟ بتوقيت ليبيا، مع الالتفاف بعد منتصف الليل (09:00 ← 02:00). وقتان متساويان: اليوم كله */
    function openNow(h) {
        var a = mins(h && h.start), b = mins(h && h.end), d = new Date(Date.now() + 2 * 3600 * 1000), m = d.getUTCHours() * 60 + d.getUTCMinutes();
        if (a < 0 || b < 0) return false;
        return a === b || (a < b ? m >= a && m < b : m >= a || m < b);
    }

    /**
     * حالة جديدة من الخادم، ومنها: هل هو المشرف؟ تُحفظ للصفحات التالية. خادم أقدم لا يرسل supervisor: تبقى له النافذة
     * المعتادة ولا نحفظ شيئاً، فيظهر دوره في أول صفحة يفتحها بعد تحديث الخادم.
     */
    function keepStatus(st) {
        state.status = st; state.statusAt = Date.now();
        state.sup = st.isSupervisor && st.supervisor ? st.supervisor.hours || {} : null;
        try {
            var k = 'mz_duty_sup_' + state.uid, known = st.supervisor !== undefined;
            if (known) sessionStorage.setItem(k, JSON.stringify({ sup: state.sup, at: Date.now() }));
            else sessionStorage.removeItem(k);
        } catch (e) { }
        paint();
    }
    function savedRole() {
        try {
            var r = JSON.parse(sessionStorage.getItem('mz_duty_sup_' + state.uid) || 'null');
            return r && r.at ? r : null;
        } catch (e) { return null; }
    }

    // ------------------------------------------------------------------ الزر العائم

    function labelText(list) {
        var rest = others(list);
        if (state.sup) return !rest.length ? 'لا أحد في الخدمة' : 'في الخدمة: ' + (rest.length > 2 ? rest.length + ' مناديب' : names(rest));
        if (!has(list, state.uid)) return 'خارج الخدمة';
        if (!rest.length) return 'أنت في الخدمة';
        return 'أنت و' + (rest.length === 1 ? rest[0].name : rest.length === 2 ? 'مندوبان' : rest.length + ' مناديب') + ' في الخدمة';
    }

    function paint() {
        var b = state.btn;
        if (!b) return;
        var list = onList(state.duty);
        var known = state.duty !== null, label = b.querySelector('.duty-fab-label');       // قبل أول قراءة لا نقول شيئاً عن أحد
        b.querySelector('i').className = state.sup ? 'fas fa-user-shield' : 'fas fa-user-clock';
        if (state.sup) {                                          // المشرف: أخضر دائماً
            var team = others(list);
            b.classList.add('duty-on');
            label.textContent = !known ? 'متابعة الخدمة' : team.length || openNow(state.sup) ? labelText(list) : 'خارج أوقات المناوبات';
            b.title = 'متابعة الخدمة' + (team.length ? ' (في الخدمة: ' + names(team) + ')' : '');
            return;
        }
        var mine = has(list, state.uid);
        b.classList.toggle('duty-on', mine);
        label.textContent = known ? labelText(list) : 'تسجيل دخول الخدمة';
        b.title = (mine ? 'أنت في الخدمة الآن — اضغط للإيقاف' : 'أنت خارج الخدمة — اضغط للبدء') + (list.length ? ' (في الخدمة: ' + names(list) + ')' : '');
    }

    function listen() {
        if (state.unsub || typeof db === 'undefined' || !db) return;
        try {
            state.unsub = db.collection('duty').doc('current').onSnapshot(function (s) {
                var before = JSON.stringify(onList(state.duty));
                state.duty = s.exists ? (s.data() || {}) : {};
                paint();
                // المستند نفسه يُكتب مع كل طلب (ترتيب الأرقام): النافذة تتحدث فقط إن تغيّر من في الخدمة، ولا تمحو
                // ما يكتبه المندوب (الرقم السري أو رقمه الجديد)
                var o = document.getElementById('mzDutyBox');
                if (!o || o.style.display !== 'flex' || o.getAttribute('data-busy') || state.view !== 'main') return;
                var typed = o.querySelector('input');
                if ((typed && typed.value) || JSON.stringify(onList(state.duty)) === before) return;
                refreshBox(!!state.sup);
            }, function () { state.unsub = null; state.duty = null; });
        } catch (e) { }
    }

    /** ui.js يناديها بعد إنشاء زر المبيعات الأصفر */
    window.mzDutyFab = function (container, user) {
        if (!container || !user || document.getElementById('mzDutyFab')) return;
        state.uid = user.uid || '';
        state.sup = null;
        // المندوب مش في قائمة المناوبة (أو النظام لسه ما تفعّلش): الزر ما يظهرش
        var cacheKey = 'mz_duty_can_' + state.uid;
        var cached = null, role = savedRole();
        try { cached = sessionStorage.getItem(cacheKey); } catch (e) { }
        var removed = false;
        var build = function () {
            // الأزرار تتبني من جديد مع كل تغيّر في الحساب: الحاوية القديمة ممكن تكون انشالت
            if (removed || !document.body.contains(container) || document.getElementById('mzDutyFab')) return;
            var b = el('button', 'floating-btn duty-fab');
            b.id = 'mzDutyFab';
            b.type = 'button';
            b.appendChild(el('i', 'fas fa-user-clock'));
            b.appendChild(el('span', 'duty-fab-label', ''));
            b.addEventListener('click', openBox);
            container.appendChild(b);
            state.btn = b;
            paint();
            listen();
            // زر المشرف يتغيّر أيضاً مع بداية ساعات العمل ونهايتها
            if (!state.clock) state.clock = setInterval(function () { if (state.sup) paint(); }, 60000);
        };
        var ask = function () {
            call('staffDuty', { action: 'status' }).then(function (st) {
                var can = !!(st.enabled && st.canServe), b = state.btn;
                try { if (can) sessionStorage.setItem(cacheKey, '1'); else sessionStorage.removeItem(cacheKey); } catch (e) { }
                keepStatus(st);
                if (can) { build(); return; }
                removed = true;                                 // أزاله المالك من القائمة
                if (b && b.parentNode) { b.parentNode.removeChild(b); state.btn = null; }
            }).catch(function () { });
        };
        if (cached === '1' && role) {
            state.sup = role.sup;
            setTimeout(build, 0);
            // غيّر المالك المشرف أو المواعيد: يتبعه الزر في خلال 10 دقائق، ولو لم تُفتح النافذة
            if (Math.abs(Date.now() - role.at) > 10 * 60000) ask();
            return;
        }
        ask();
    };

    // ------------------------------------------------------------------ النافذة

    function overlay() {
        var o = document.getElementById('mzDutyBox');
        if (o) return o;
        o = el('div', 'mz-pay-overlay');
        o.id = 'mzDutyBox';
        o.setAttribute('role', 'dialog');
        o.setAttribute('aria-modal', 'true');
        var card = el('div', 'mz-pay-card');
        var close = el('span', 'close-btn mz-pay-close', '×');
        close.setAttribute('role', 'button');
        close.setAttribute('tabindex', '0');
        close.setAttribute('aria-label', 'إغلاق');
        close.addEventListener('click', closeBox);
        card.appendChild(close);
        card.appendChild(el('div', 'mz-pay-body'));
        o.appendChild(card);
        o.addEventListener('click', function (e) { if (e.target === o) closeBox(); });
        document.body.appendChild(o);
        return o;
    }
    function closeBox() {
        state.view = '';                // رد وصل بعد الإغلاق لا يفتح النافذة من جديد
        disarm();
        clearInterval(state.tick);
        state.tick = null;
        var o = document.getElementById('mzDutyBox');
        if (o) o.style.display = 'none';
        document.documentElement.classList.remove('mz-pay-open');
    }
    function render(nodes, focusSel) {
        var o = overlay();
        var b = o.querySelector('.mz-pay-body');
        b.textContent = '';
        nodes.forEach(function (n) { if (n) b.appendChild(n); });
        o.style.display = 'flex';
        document.documentElement.classList.add('mz-pay-open');
        setTimeout(function () {
            var f = b.querySelector(focusSel || 'input, button.mz-pay-main');
            if (f) { try { f.focus(); } catch (e) { } }
        }, 60);
    }
    function head(icon, title) {
        var h = el('h3', 'mz-pay-title');
        h.appendChild(el('i', icon));
        h.appendChild(document.createTextNode(' ' + title));
        return h;
    }
    function actions(list) {
        var a = el('div', 'mz-pay-actions');
        list.forEach(function (b) { if (b) a.appendChild(b); });
        return a;
    }
    function pinInput(ph) {
        var i = document.createElement('input');
        i.type = 'password'; i.inputMode = 'numeric'; i.maxLength = 4; i.autocomplete = 'off';
        i.placeholder = ph || '••••'; i.className = 'mz-pay-input duty-pin'; i.setAttribute('dir', 'ltr');
        return i;
    }
    function errLine() { var p = el('p', 'mz-pay-error'); p.style.display = 'none'; return p; }
    function showErr(p, m) { p.textContent = m; p.style.display = ''; }
    function pinError(e) {
        var c = code(e), m = String((e && e.message) || ''), det = (e && e.details) || {};
        if (m === 'wrong-pin') return 'الرقم السري غير صحيح' + (det.left ? ' (باقي ' + det.left + ' محاولات)' : '') + '.';
        if (m === 'locked') return 'تم قفل الزر بعد 5 محاولات خاطئة. حاول بعد ' + (det.until ? 'الساعة ' + hhmm(det.until) : 'ربع ساعة') + '.';
        if (m === 'no-pin') return 'لم يُحدَّد لك رقم سري بعد. اطلبه من المدير.';
        if (m === 'not-in-list') return 'اسمك غير موجود في قائمة المناوبة. تواصل مع المدير.';
        if (m === 'supervisor') return 'أنت المشرف، ولا تحتاج إلى تسجيل دخول الخدمة. أغلق النافذة وافتحها من جديد.';
        if (c === 'permission-denied') return 'هذه العملية للمناديب فقط.';
        return 'تعذّر الاتصال. تأكد من الإنترنت وأعد المحاولة.';
    }

    function openBox() {
        listen();                       // انقطعت المتابعة المباشرة (خطأ مؤقت)؟ تعود مع فتح النافذة
        state.view = 'main';
        render([el('div', 'mz-pay-loading', 'جاري التحميل...')]);
        refreshBox();
    }

    /** quiet === true: تجديد في الخلفية. إن تعذّر، أو ضغط المستخدم زراً في أثنائه، يبقى المعروض كما هو */
    function refreshBox(quiet) {
        var o = overlay();
        if (o.style.display !== 'flex') return;                 // أُغلقت النافذة في أثناء العملية
        state.view = 'main';
        quiet = quiet === true;
        call('staffDuty', { action: 'status' }).then(function (st) {
            keepStatus(st);
            if (state.view !== 'main' || (quiet && (state.armed || o.getAttribute('data-busy')))) return;
            if (state.sup) viewSup(st); else viewMain(st);
        }).catch(function (e) {
            if (state.view !== 'main' || quiet) return;
            render([head('fas fa-wifi', 'تعذّر الاتصال'), el('p', 'mz-pay-text', pinError(e)), actions([btn('mz-pay-main', 'fas fa-redo', 'أعد المحاولة', openBox)])]);
        });
    }

    /** أرقامي: يغيّرها المندوب بنفسه (طلب المالك 2026-12-25). بلا رقم سري: تُعرض فقط. dim: مخفية عن العملاء الآن */
    function numbersBox(st, title, dim) {
        var nums = st.myNumbers, box = el('div', 'duty-numbers');
        box.appendChild(title);
        Object.keys(NETS).forEach(function (net) {
            var mineNums = nums[net] || [];
            if (!mineNums.length) {
                var none = el('div', 'duty-number is-off');
                none.appendChild(el('span', '', NETS[net].label + ' — لا يوجد رقم'));
                if (st.hasPin) none.appendChild(btn('mz-pay-copy', 'fas fa-plus', 'إضافة', function () { viewNumber(st, net, ''); }));
                box.appendChild(none);
            }
            mineNums.forEach(function (x) {
                var r = el('div', 'duty-number' + (x.off || dim ? ' is-off' : ''));
                var t = el('span', '', NETS[net].label + ' ');
                var n = el('strong', '', x.n); n.setAttribute('dir', 'ltr');
                t.appendChild(n);
                if (x.off) t.appendChild(el('small', '', ' — موقوف حتى منتصف الليل'));
                r.appendChild(t);
                var side = el('span', 'duty-number-actions');
                if (x.off) {
                    // رقم أوقفه بالزر القديم قبل هذا التحديث
                    var on = btn('mz-pay-copy', '', 'تشغيل', function () {
                        on.disabled = true;
                        call('staffNumberOff', { number: x.n, off: false }).then(refreshBox).catch(function () { on.disabled = false; toast('تعذّر التغيير', 'error'); });
                    });
                    side.appendChild(on);
                }
                if (st.hasPin) side.appendChild(btn('mz-pay-copy', 'fas fa-pen', 'تغيير', function () { viewNumber(st, net, x.n); }));
                r.appendChild(side);
                box.appendChild(r);
            });
        });
        if (st.hasPin && (nums.libyana || []).length && (nums.madar || []).length) {
            var add = el('button', 'duty-link', '+ إضافة رقم آخر');
            add.type = 'button';
            add.addEventListener('click', function () { viewNumber(st, '', ''); });
            box.appendChild(add);
        }
        return box;
    }
    function pinLink() {
        var ch = el('button', 'duty-link', 'تغيير رقمي السري');
        ch.type = 'button';
        ch.addEventListener('click', viewChangePin);
        return ch;
    }

    function viewMain(st) {
        state.view = 'main';
        var list = st.onList || (st.onDuty ? [st.onDuty] : []);
        var mine = has(list, state.uid);
        var rest = others(list);
        var nodes = [head('fas fa-user-clock', 'تسجيل دخول الخدمة')];
        // حاله هو أولاً، بلون الزر نفسه: أخضر في الخدمة، ورصاصي خارجها
        var me = list.filter(function (x) { return x.uid === state.uid; })[0];
        var self = el('div', 'duty-self' + (me ? ' is-on' : ''));
        self.appendChild(el('i', 'duty-dot'));
        self.appendChild(el('b', '', me ? 'أنت في الخدمة' : 'أنت خارج الخدمة'));
        if (me) self.appendChild(el('span', '', 'منذ ' + hhmm(me.since)));
        nodes.push(self);
        var now = el('div', 'mz-pay-summary');
        var addRow = function (a, b) {
            var row = el('div', 'mz-pay-row');
            row.appendChild(el('span', '', a));
            row.appendChild(el('strong', '', b));
            now.appendChild(row);
        };
        if (rest.length) {
            now.appendChild(el('div', 'mz-pay-hint', mine ? 'معك في الخدمة الآن:' : rest.length > 1 ? 'في الخدمة الآن (' + rest.length + '):' : 'في الخدمة الآن:'));
            rest.forEach(function (x) { addRow(x.name, 'منذ ' + hhmm(x.since)); });
        } else if (!mine) {
            addRow('في الخدمة الآن', 'لا أحد');
            if (st.coverName) now.appendChild(el('div', 'mz-pay-hint', 'تظهر للعملاء أرقام المشرف «' + st.coverName + '» حتى يبدأ أحد المناديب الخدمة.'));
        }
        if (!st.inHours) now.appendChild(el('div', 'mz-pay-hint', '🌙 نحن الآن خارج أوقات المناوبات.'));
        if (now.childNodes.length) nodes.push(now);
        var err = errLine();

        if (mine) {
            if (st.openOnMine > 0) {
                var n = st.openOnMine;
                var msg = n === 1 ? 'لديك طلب مدفوع لم يكتمل بعد. أكمله'
                    : n === 2 ? 'لديك طلبان مدفوعان لم يكتملا بعد. أكملهما'
                    : 'لديك ' + n + ' طلبات مدفوعة لم تكتمل بعد. أكملها';
                nodes.push(el('p', 'mz-pay-proof', '⚠️ ' + msg + ' أو أبلغ المشرف قبل الإيقاف.'));
            }
            var stop = btn('mz-pay-main duty-stop', 'fas fa-power-off', 'إيقاف الخدمة', null);
            stop.addEventListener('click', function () {
                stop.disabled = true;
                overlay().setAttribute('data-busy', '1');
                call('staffDuty', { action: 'stop' }).then(function () {
                    overlay().removeAttribute('data-busy');
                    setOn(state.uid, '', false);
                    toast('تم إيقاف خدمتك', 'success');
                    closeBox();
                }).catch(function (e) { overlay().removeAttribute('data-busy'); stop.disabled = false; showErr(err, pinError(e)); });
            });
            nodes.push(err);
            nodes.push(actions([stop]));
        } else if (!st.hasPin) {
            nodes.push(el('p', 'mz-pay-text', 'لم يُحدَّد لك رقم سري بعد. اطلبه من المدير ليضعه لك من لوحة الإدارة.'));
        } else {
            if (rest.length) nodes.push(el('p', 'mz-pay-hint', rest.length === 1
                ? 'ستكون في الخدمة مع «' + rest[0].name + '» في الوقت نفسه، وتظهر أرقامكما معاً للعملاء.'
                : 'ستكون في الخدمة مع زملائك في الوقت نفسه، وتظهر أرقامكم جميعاً للعملاء.'));
            nodes.push(el('label', 'mz-pay-label', 'رقمك السري:'));
            var pin = pinInput();
            nodes.push(pin);
            nodes.push(err);
            var go = btn('mz-pay-main', 'fas fa-play', 'بدء الخدمة', null);
            var start = function () {
                var v = latin(pin.value).trim();
                if (!/^\d{4}$/.test(v)) return showErr(err, 'الرقم السري 4 أرقام.');
                go.disabled = true;
                overlay().setAttribute('data-busy', '1');
                call('staffDuty', { action: 'start', pin: v }).then(function (r) {
                    overlay().removeAttribute('data-busy');
                    var mates = r.others || [];
                    setOn(state.uid, '', true);
                    toast(mates.length ? 'بدأت خدمتك مع ' + mates.join(' و') + ' — تظهر ' + (mates.length === 1 ? 'أرقامكما' : 'أرقامكم') + ' للعملاء الآن'
                        : 'بدأت خدمتك — تظهر أرقامك للعملاء الآن', 'success');
                    closeBox();
                }).catch(function (e) {
                    overlay().removeAttribute('data-busy');
                    go.disabled = false; pin.value = ''; showErr(err, pinError(e));
                });
            };
            go.addEventListener('click', start);
            pin.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.keyCode === 13) start(); });
            nodes.push(actions([go]));
        }

        if (st.myNumbers) nodes.push(numbersBox(st, el('div', 'mz-pay-label', 'أرقامي التي يحوّل إليها العملاء:')));
        if (st.hasPin) nodes.push(pinLink());
        render(nodes);
    }

    // ------------------------------------------------------------------ المشرف: «متابعة الخدمة»

    /** مدة الانتظار: «دقيقة»، «دقيقتين»، «4 دقائق»، «15 دقيقة»، «ساعة»… */
    function span(ms) {
        var m = Math.floor(Math.max(0, ms) / 60000), h = Math.floor(m / 60), n = h || m;
        if (n < 1) return 'أقل من دقيقة';
        if (n === 1) return h ? 'ساعة' : 'دقيقة';
        if (n === 2) return h ? 'ساعتين' : 'دقيقتين';
        return n + ' ' + (n < 11 ? (h ? 'ساعات' : 'دقائق') : (h ? 'ساعة' : 'دقيقة'));
    }
    /** الساعة، وقبلها «أمس» إن كانت قبل منتصف الليل (العمل يمتد إلى 02:00) */
    function clock(ms, now) {
        var day = function (x) { return Math.floor((x + 2 * 3600 * 1000) / 86400000); };
        return (day(ms) === day(now) ? '' : 'أمس ') + hhmm(ms);
    }
    function setText(b, text) { b.lastChild.nodeValue = text; }
    function disarm() { var f = state.armed; state.armed = null; if (f) f(); }

    /** ضغطتان: خدمة زميل لا تتوقف بلمسة خاطئة. الضغطة الأولى تُلغى وحدها بعد 6 ثوانٍ */
    function stopBtn(p) {
        var timer = null;
        var b = btn('mz-pay-copy duty-act-stop', 'fas fa-power-off', 'إيقاف خدمته', function () {
            if (!b.classList.contains('is-armed')) {
                disarm();
                b.classList.add('is-armed');
                setText(b, 'تأكيد الإيقاف');
                state.armed = function () { clearTimeout(timer); b.classList.remove('is-armed'); setText(b, 'إيقاف خدمته'); };
                // التجديد كان متوقفاً في أثناء التأكيد: نلحق ما تغيّر
                timer = setTimeout(function () { disarm(); if (state.view === 'main') refreshBox(true); }, 6000);
                return;
            }
            clearTimeout(timer);
            b.disabled = true;
            overlay().setAttribute('data-busy', '1');
            call('staffDuty', { action: 'stop', uid: p.uid }).then(function (r) {
                overlay().removeAttribute('data-busy');
                disarm();
                setOn(p.uid, '', false);
                toast(r.none ? p.name + ' ليس في الخدمة' : 'أُوقفت خدمة ' + p.name, r.none ? 'info' : 'success');
                if (state.view === 'main') refreshBox();
            }).catch(function (e) {
                overlay().removeAttribute('data-busy');
                b.disabled = false;
                disarm();
                toast(pinError(e), 'error');
            });
        });
        return b;
    }
    /** إشعار من سطر واحد إلى المندوب ليبدأ (الخادم: مرة كل 5 دقائق للمندوب نفسه) */
    function remindBtn(p) {
        var done = function () {
            b.classList.add('is-sent');
            b.disabled = true;
            b.querySelector('i').className = 'fas fa-check';
            setText(b, 'أُرسل');
        };
        var b = btn('mz-pay-copy duty-act-remind', 'fas fa-bell', 'تذكير', function () {
            b.disabled = true;
            call('staffDuty', { action: 'remind', uid: p.uid }).then(function (r) {
                if (r.on) { toast(p.name + ' في الخدمة بالفعل', 'info'); if (state.view === 'main') refreshBox(true); return; }
                done();
                toast(r.sent ? 'أُرسل التذكير إلى ' + p.name : 'أُرسل التذكير إلى ' + p.name + ' قبل قليل', 'success');
            }).catch(function (e) { b.disabled = false; toast(pinError(e), 'error'); });
        });
        if (p.remindedAt) done();
        return b;
    }
    function teamRow(p, now) {
        var row = el('div', 'duty-who' + (p.since ? ' is-on' : ''));
        row.appendChild(el('i', 'duty-dot'));
        var t = el('div', 'duty-who-text');
        t.appendChild(el('b', '', p.name));
        t.appendChild(el('small', '', p.since ? 'في الخدمة منذ ' + clock(p.since, now) : p.lastEnd ? 'أوقف الخدمة ' + clock(p.lastEnd, now) : 'لم يبدأ اليوم'));
        row.appendChild(t);
        var act = p.since ? stopBtn(p) : remindBtn(p);
        act.setAttribute('data-k', 'act_' + p.uid);
        row.appendChild(act);
        return row;
    }
    /** دفع ضغط فيه العميل «دفعت» ولم يؤكده أحد بعد */
    function waitingRow(w, now) {
        var n = w.n, row = el('div', 'duty-wait'), t = el('div', 'duty-who-text');
        row.appendChild(el('i', 'fas fa-money-check-alt'));
        t.appendChild(el('b', '', n === 1 ? 'طلب ينتظر التحقق' : n === 2 ? 'طلبان ينتظران التحقق' : n + (n < 11 ? ' طلبات' : ' طلباً') + ' تنتظر التحقق'));
        t.appendChild(el('small', '', (n === 1 ? '' : n === 2 ? 'أقدمهما ' : 'أقدمها ') + 'منذ ' + span(now - w.at)));
        row.appendChild(t);
        var go = btn('mz-pay-copy', '', 'عرض', function () {
            if (!window.mzSections || !document.getElementById('payorders')) { location.href = 'staff.html#payorders'; return; }
            closeBox();
            window.mzSections.open('payorders');
        });
        go.setAttribute('data-k', 'orders');
        row.appendChild(go);
        return row;
    }
    function banner(cls, text, small) {
        var a = el('div', 'duty-alarm' + (cls ? ' ' + cls : ''), text);
        if (small) a.appendChild(el('small', '', small));
        return a;
    }

    function viewSup(st) {
        state.view = 'main';
        disarm();
        var s = st.supervisor, now = st.now || Date.now(), team = s.team || [], w = s.waiting || {}, nums = st.myNumbers || {};
        var none = !team.some(function (p) { return p.since; }), empty = none && !!st.inHours;
        var start = hourText(s.hours && s.hours.start), noNumber = 'ليس لك رقم يدفع عليه العملاء. ذكّر أحد المناديب، أو أضف رقمك أدناه.';
        var title = head('fas fa-user-shield', 'متابعة الخدمة');
        title.tabIndex = -1;
        var nodes = [title];
        if (empty) nodes.push(banner('', 'لا أحد في الخدمة', s.live ? 'أرقامك تظهر للعملاء حتى يبدأ أحد المناديب.' : noNumber));
        else if (!st.inHours) nodes.push(banner('is-quiet', '🌙 خارج أوقات المناوبات', (!none ? '' : s.live ? 'أرقامك تظهر للعملاء الآن. ' : noNumber + ' ') + (start ? 'تبدأ أول مناوبة ' + start + '.' : '')));
        var list = el('div', 'duty-team');
        team.forEach(function (p) { list.appendChild(teamRow(p, now)); });
        if (!team.length) list.appendChild(el('p', 'mz-pay-hint', 'لا يوجد مناديب في القائمة. يضيفهم المدير من «المناوبات والدفع».'));
        nodes.push(list);
        if (w.n) nodes.push(waitingRow(w, now));

        // أرقامه: تظهر للعملاء وحدها كلما لم يكن أحد في الخدمة (طلب المالك 2026-12-25)
        var top = el('div', 'duty-numbers-head'), row = el('div', 'duty-numbers-title');
        row.appendChild(el('span', '', 'أرقامي'));
        if ((nums.libyana || []).length + (nums.madar || []).length) row.appendChild(el('span', 'duty-tag' + (s.live ? ' is-live' : ''), s.live ? 'تظهر للعملاء الآن' : 'مخفية عن العملاء الآن'));
        top.appendChild(row);
        if (!s.live) top.appendChild(el('div', 'mz-pay-hint', 'تظهر وحدها كلما لم يكن أحد في الخدمة.'));
        if (!st.hasPin) top.appendChild(el('div', 'mz-pay-hint', 'لتغيير أرقامك بنفسك اطلب من المدير رقماً سرياً.'));
        if (st.myNumbers) nodes.push(numbersBox(st, top, !s.live));
        if (st.hasPin) nodes.push(pinLink());

        // التجديد (كل دقيقة، ومع كل من بدأ أو أوقف) لا يحرّك ما ينظر إليه ولا يأخذ المؤشر من زره
        var card = overlay().querySelector('.mz-pay-card'), again = !!card.querySelector('.duty-team'), y = card.scrollTop;
        var f = document.activeElement, key = again && f && card.contains(f) ? f.getAttribute('data-k') : '';
        card.classList.add('duty-sup-card');
        card.classList.toggle('is-empty', empty);
        render(nodes, !again ? '.mz-pay-title' : key ? '[data-k="' + key + '"]' : '.none');
        if (again) card.scrollTop = y;
        if (!state.tick) state.tick = setInterval(function () {
            if (state.view === 'main' && !state.armed && !document.hidden && !overlay().getAttribute('data-busy')) refreshBox(true);
        }, 60000);
    }

    // ------------------------------------------------------------------ تغيير رقمي

    function numberError(e) {
        var c = code(e), m = String((e && e.message) || '');
        if (m === 'taken') return 'هذا الرقم مسجّل لمندوب آخر.';
        if (m === 'mine') return 'هذا الرقم مسجّل عندك بالفعل.';
        if (m === 'changed') return 'تغيّرت أرقامك قبل قليل. ارجع ثم أعد المحاولة.';
        if (m === 'last-number') return 'هذا رقمك الوحيد، فلا يمكن حذفه. غيّره برقم آخر.';
        if (m === 'too-many') return 'بلغت الحد الأقصى: 5 أرقام في الشبكة الواحدة.';
        if (m === 'bad-number' || m === 'bad-net') return 'اكتب رقماً صحيحاً (مثال: 0912345678).';
        if (c === 'not-found') return 'تغيير الرقم غير متاح بعد. أعد المحاولة لاحقاً.';
        return pinError(e);
    }
    /** old: الرقم الذي يغيّره (أو '' لإضافة رقم، ومعه net فارغة = يختار الشبكة) */
    function viewNumber(st, net, old) {
        state.view = 'number';
        var nums = st.myNumbers || {}, total = (nums.libyana || []).length + (nums.madar || []).length;
        var err = errLine(), sure = '', picks = null;
        var nodes = [head('fas fa-pen', old ? 'تغيير رقم ' + NETS[net].label : net ? 'إضافة رقم ' + NETS[net].label : 'إضافة رقم')];
        if (old) {
            var cur = el('div', 'mz-pay-summary'), row = el('div', 'mz-pay-row');
            row.appendChild(el('span', '', 'رقمك الحالي'));
            var cn = el('strong', '', old); cn.setAttribute('dir', 'ltr');
            row.appendChild(cn);
            cur.appendChild(row);
            nodes.push(cur);
        }
        if (!net) {
            nodes.push(el('label', 'mz-pay-label', 'الشبكة:'));
            picks = el('div', 'mz-pay-choice');
            Object.keys(NETS).forEach(function (k) {
                var lab = el('label', 'mz-pay-choice-item'), r = document.createElement('input');
                r.type = 'radio'; r.name = 'mzDutyNet'; r.value = k;
                lab.appendChild(r);
                lab.appendChild(el('span', '', NETS[k].label));
                picks.appendChild(lab);
            });
            nodes.push(picks);
        }
        nodes.push(el('label', 'mz-pay-label', old ? 'الرقم الجديد:' : 'الرقم:'));
        var inp = document.createElement('input');
        inp.type = 'tel'; inp.inputMode = 'numeric'; inp.maxLength = 16; inp.autocomplete = 'off';
        inp.placeholder = net === 'libyana' ? 'مثال: 0921234567' : 'مثال: 0912345678';
        inp.className = 'mz-pay-input duty-new-number'; inp.setAttribute('dir', 'ltr');
        nodes.push(inp);
        nodes.push(el('label', 'mz-pay-label', 'رقمك السري:'));
        var pin = pinInput();
        nodes.push(pin);
        nodes.push(err);

        var send = function (data, b, okText) {
            var p = latin(pin.value).trim();
            if (!/^\d{4}$/.test(p)) return showErr(err, 'اكتب رقمك السري (4 أرقام).');
            data.pin = p;
            b.disabled = true;
            overlay().setAttribute('data-busy', '1');
            call('staffSetNumber', data).then(function () {
                overlay().removeAttribute('data-busy');
                toast(okText, 'success');
                refreshBox();
            }).catch(function (e) {
                overlay().removeAttribute('data-busy');
                b.disabled = false;
                pin.value = '';
                showErr(err, numberError(e));
            });
        };
        var onDuty = has(st.onList || (st.onDuty ? [st.onDuty] : []), state.uid);
        // المشرف: يظهر رقمه كلما لم يكن أحد في الخدمة
        if (state.sup) onDuty = !others(st.onList || []).length;
        var when = onDuty ? ' يظهر للعملاء الآن.' : state.sup ? ' يظهر للعملاء إن لم يكن أحد في الخدمة.' : ' يظهر للعملاء عندما تبدأ الخدمة.';
        var save = btn('mz-pay-main', 'fas fa-save', 'حفظ', null);
        var submit = function () {
            err.style.display = 'none';
            var k = net;
            if (!k) { var r = picks.querySelector('input:checked'); k = r ? r.value : ''; }
            if (!k) return showErr(err, 'اختر الشبكة (ليبيانا أو المدار).');
            var v = latin(inp.value).replace(/[\s\-()+]/g, '');
            v = v.replace(/^00218(?=9\d{8}$)/, '0').replace(/^218(?=9\d{8}$)/, '0').replace(/^(?=9\d{8}$)/, '0');
            if (!/^09\d{8}$/.test(v)) return showErr(err, 'اكتب رقماً صحيحاً (مثال: 0912345678).');
            if (v === old) return showErr(err, 'هذا هو رقمك الحالي نفسه.');
            // رقم لا يشبه أرقام شبكته: ننبّهه مرة، والضغطة الثانية تحفظ
            if (NETS[k].start.indexOf(v.slice(0, 3)) === -1 && sure !== k + v) {
                sure = k + v;
                return showErr(err, 'أرقام ' + NETS[k].label + ' تبدأ عادةً بـ ' + NETS[k].start.join(' أو ') + '. إن كنت متأكداً من الرقم فاضغط «حفظ» مرة أخرى.');
            }
            send({ net: k, old: old, number: v }, save, (old ? 'تغيّر رقمك.' : 'أُضيف رقمك.') + when);
        };
        save.addEventListener('click', submit);
        pin.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.keyCode === 13) submit(); });
        nodes.push(actions([save, btn('mz-pay-later', 'fas fa-arrow-right', 'رجوع', refreshBox)]));

        // رقم زائد: يحذفه بضغطتين (لا يُحذف رقمه الوحيد)
        if (old && total > 1) {
            var del = el('button', 'duty-link duty-del', 'حذف هذا الرقم');
            del.type = 'button';
            var asked = false;
            del.addEventListener('click', function () {
                err.style.display = 'none';
                if (!/^\d{4}$/.test(latin(pin.value).trim())) return showErr(err, 'اكتب رقمك السري أولاً، ثم اضغط «حذف هذا الرقم».');
                if (!asked) { asked = true; del.textContent = 'اضغط مرة أخرى لتأكيد حذف ' + old; return; }
                send({ net: net, old: old, remove: true }, del, 'حُذف الرقم، ولن يظهر للعملاء.');
            });
            nodes.push(del);
        }
        render(nodes, '.duty-new-number');
    }

    function viewChangePin() {
        state.view = 'pin';
        var oldP = pinInput('الحالي'), newP = pinInput('الجديد'), new2 = pinInput('أعد الجديد');
        var err = errLine();
        var save = btn('mz-pay-main', 'fas fa-save', 'حفظ', null);
        save.addEventListener('click', function () {
            var a = latin(oldP.value), b = latin(newP.value), c = latin(new2.value);
            if (!/^\d{4}$/.test(b)) return showErr(err, 'الرقم الجديد 4 أرقام.');
            if (b !== c) return showErr(err, 'الرقمان الجديدان غير متطابقين.');
            save.disabled = true;
            call('staffChangePin', { oldPin: a, newPin: b }).then(function () {
                toast('تم تغيير رقمك السري', 'success');
                refreshBox();
            }).catch(function (e) { save.disabled = false; showErr(err, pinError(e)); });
        });
        render([head('fas fa-key', 'تغيير رقمي السري'),
            el('label', 'mz-pay-label', 'الرقم الحالي:'), oldP,
            el('label', 'mz-pay-label', 'الرقم الجديد:'), newP, new2, err,
            actions([save, btn('mz-pay-later', 'fas fa-arrow-right', 'رجوع', refreshBox)])]);
    }

    // ------------------------------------------------------------------ منع البيع خارج الخدمة

    /**
     * staff.js يناديها قبل تسجيل المبيعة: ترجع نص المنع، أو null إن كان البيع مسموحاً.
     * الحَكَم الحقيقي هو الخادم (firestore.rules و redeemCompanyCode)؛ هذا فحص مسبق برسالة واضحة فقط،
     * فإن تعذّر الاتصال نترك المحاولة تمضي ويقرّر الخادم.
     */
    window.mzDutySaleCheck = function (uid, method) {
        var live = !!state.unsub && state.duty !== null;       // وصلت أول قراءة مباشرة لمن في الخدمة
        var fresh = state.status && Date.now() - (state.statusAt || 0) < (live ? 5 * 60000 : 15000);
        var get = fresh ? Promise.resolve(state.status) : call('staffDuty', { action: 'status' }).then(function (st) {
            keepStatus(st);
            return st;
        });
        return get.then(function (st) {
            if (!st || !st.enabled || !st.saleNeedsDuty || st.saleExempt) return null;
            if (method === 'USDT' && st.usdtExempt) return null;   // مستلم USDT يسجّل مبيعاتها في أي وقت
            if (has(live ? onList(state.duty) : (st.onList || (st.onDuty ? [st.onDuty] : [])), uid)) return null;
            if (!st.canServe) return 'لا يمكنك تسجيل مبيعة لأنك لست في قائمة المناوبة. تواصل مع المدير.';
            return 'لا يمكنك تسجيل مبيعة وأنت خارج الخدمة. اضغط «تسجيل دخول الخدمة» أولاً.';
        }).catch(function () { return null; });
    };
})();
