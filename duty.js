/*
 * زر «تسجيل دخول الخدمة» للمناديب (فوق الزر الأصفر للمبيعات) — functions/payments.js (staffDuty).
 * أخضر = أنت في الخدمة، رمادي = لا. الضغط: الرقم السري (4 أرقام) ← «بدء الخدمة» / «إيقاف الخدمة».
 * مناوب واحد في كل لحظة: بدء مندوب ثانٍ يوقف خدمة الأول تلقائياً (السيرفر يسجّل ويبلّغ).
 * يُحمَّل من ui.js لحسابات المناديب فقط. ES5.
 */
(function () {
    'use strict';
    var state = { status: null, duty: null, unsub: null, btn: null, uid: '' };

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

    // ------------------------------------------------------------------ الزر العائم

    function paint() {
        var b = state.btn;
        if (!b) return;
        var d = state.duty || {};
        var mine = !!d.uid && d.uid === state.uid;
        b.classList.toggle('duty-on', mine);
        b.classList.toggle('duty-other', !!d.uid && !mine);
        var label = b.querySelector('.duty-fab-label');
        label.textContent = d.uid ? (mine ? 'أنت في الخدمة' : 'في الخدمة: ' + (d.name || '')) : 'لا أحد في الخدمة';
        b.title = mine ? 'أنت في الخدمة الآن — اضغط للإيقاف' : 'تسجيل دخول الخدمة';
    }

    function listen() {
        if (state.unsub || typeof db === 'undefined' || !db) return;
        try {
            state.unsub = db.collection('duty').doc('current').onSnapshot(function (s) {
                state.duty = s.exists ? (s.data() || {}) : {};
                paint();
                var o = document.getElementById('mzDutyBox');
                if (o && o.style.display === 'flex' && !o.getAttribute('data-busy')) refreshBox();
            }, function () { });
        } catch (e) { }
    }

    /** ui.js يناديها بعد إنشاء زر المبيعات الأصفر */
    window.mzDutyFab = function (container, user) {
        if (!container || !user || document.getElementById('mzDutyFab')) return;
        state.uid = user.uid || '';
        // المندوب مش في قائمة المناوبة (أو النظام لسه ما تفعّلش): الزر ما يظهرش
        var cacheKey = 'mz_duty_can_' + state.uid;
        var cached = null;
        try { cached = sessionStorage.getItem(cacheKey); } catch (e) { }
        var build = function () {
            // الأزرار تتبني من جديد مع كل تغيّر في الحساب: الحاوية القديمة ممكن تكون انشالت
            if (!document.body.contains(container) || document.getElementById('mzDutyFab')) return;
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
        };
        if (cached === '1') { setTimeout(build, 0); return; }
        call('staffDuty', { action: 'status' }).then(function (st) {
            var can = !!(st.enabled && st.canServe);
            try { if (can) sessionStorage.setItem(cacheKey, '1'); else sessionStorage.removeItem(cacheKey); } catch (e) { }
            state.status = st;
            if (can) build();
        }).catch(function () { });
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
        if (m === 'not-in-list') return 'اسمك غير موجود في قائمة المناوبة. كلّم المدير.';
        if (c === 'permission-denied') return 'هذه العملية للمناديب فقط.';
        return 'تعذّر الاتصال. تأكد من الإنترنت وأعد المحاولة.';
    }

    function openBox() {
        render([el('div', 'mz-pay-loading', 'جاري التحميل...')]);
        refreshBox();
    }

    function refreshBox() {
        call('staffDuty', { action: 'status' }).then(function (st) {
            state.status = st;
            viewMain(st);
        }).catch(function (e) {
            render([head('fas fa-wifi', 'تعذّر الاتصال'), el('p', 'mz-pay-text', pinError(e)), actions([btn('mz-pay-main', 'fas fa-redo', 'أعد المحاولة', openBox)])]);
        });
    }

    function viewMain(st) {
        var d = st.onDuty;
        var mine = !!d && d.uid === state.uid;
        var nodes = [head('fas fa-user-clock', 'تسجيل دخول الخدمة')];
        var now = el('div', 'mz-pay-summary');
        var row = el('div', 'mz-pay-row');
        row.appendChild(el('span', '', 'المناوب الآن'));
        row.appendChild(el('strong', '', d ? (mine ? 'أنت' : d.name) + ' — منذ ' + hhmm(d.since) : 'لا أحد'));
        now.appendChild(row);
        if (!st.inHours) now.appendChild(el('div', 'mz-pay-hint', '🌙 خارج ساعات العمل الآن (البيع يُفتح لو بدأ أحد الخدمة).'));
        nodes.push(now);
        var err = errLine();

        if (mine) {
            if (st.openOnMine > 0) {
                var cnt = st.openOnMine === 1 ? 'طلب مدفوع' : st.openOnMine === 2 ? 'طلبان مدفوعان' : st.openOnMine + ' طلبات مدفوعة';
                nodes.push(el('p', 'mz-pay-proof', '⚠️ عندك ' + cnt + ' على أرقامك لم تكتمل بعد. أكملها أو بلّغ المشرف قبل الإيقاف.'));
            }
            var stop = btn('mz-pay-main duty-stop', 'fas fa-power-off', 'إيقاف الخدمة', null);
            stop.addEventListener('click', function () {
                stop.disabled = true;
                overlay().setAttribute('data-busy', '1');
                call('staffDuty', { action: 'stop' }).then(function () {
                    overlay().removeAttribute('data-busy');
                    toast('تم إيقاف خدمتك', 'success');
                    closeBox();
                }).catch(function (e) { overlay().removeAttribute('data-busy'); stop.disabled = false; showErr(err, pinError(e)); });
            });
            nodes.push(err);
            nodes.push(actions([stop]));
        } else if (!st.hasPin) {
            nodes.push(el('p', 'mz-pay-text', 'لم يُحدَّد لك رقم سري بعد. اطلبه من المدير ليضعه لك من لوحة الإدارة.'));
        } else {
            if (d) nodes.push(el('p', 'mz-pay-hint', 'عند البدء سيتوقف «' + d.name + '» تلقائياً ويصله إشعار.'));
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
                    toast(r.prevName ? 'بدأت خدمتك، وتوقفت خدمة ' + r.prevName : 'بدأت خدمتك — أرقامك تظهر للعملاء الآن', 'success');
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

        // أرقامي: «موقّف لليوم» لما رقم يوصل حد التحويل اليومي (يرجع وحده منتصف الليل)
        var nums = st.myNumbers;
        if (nums && ((nums.libyana || []).length || (nums.madar || []).length)) {
            var box = el('div', 'duty-numbers');
            box.appendChild(el('div', 'mz-pay-label', 'أرقامي في الدفع:'));
            [['libyana', 'ليبيانا'], ['madar', 'المدار']].forEach(function (pair) {
                (nums[pair[0]] || []).forEach(function (x) {
                    var r = el('div', 'duty-number' + (x.off ? ' is-off' : ''));
                    var t = el('span', '', pair[1] + ' ');
                    var n = el('strong', '', x.n); n.setAttribute('dir', 'ltr');
                    t.appendChild(n);
                    if (x.off) t.appendChild(el('small', '', ' — موقّف لليوم'));
                    r.appendChild(t);
                    var tg = btn('mz-pay-copy', '', x.off ? 'تشغيل' : 'إيقاف لليوم', null);
                    tg.addEventListener('click', function () {
                        tg.disabled = true;
                        call('staffNumberOff', { number: x.n, off: !x.off }).then(refreshBox).catch(function () { tg.disabled = false; toast('تعذّر التغيير', 'error'); });
                    });
                    r.appendChild(tg);
                    box.appendChild(r);
                });
            });
            nodes.push(box);
        }
        if (st.hasPin) {
            var ch = el('button', 'duty-link', 'تغيير رقمي السري');
            ch.type = 'button';
            ch.addEventListener('click', viewChangePin);
            nodes.push(ch);
        }
        render(nodes);
    }

    function viewChangePin() {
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
})();
