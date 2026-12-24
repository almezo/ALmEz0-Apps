/*
 * صندوق «طلبات الدفع» في صفحة المبيعات (staff.html#payorders) — functions/payments.js.
 * يقرا staff_order_feed (نسخة آمنة من الطلبات اللي الزبون ضغط فيها «دفعت» أو تأكد دفعها ولسه ما تسجلتش).
 * أي مندوب يقدر: «أنا نتحقق» (يحجزه 15 دقيقة) / «تأكد الدفع» مع «كيف تأكدت؟» / «رفض» بسبب.
 * بعد التأكيد: «سجّل المبيعة» يجيب الطلب في النموذج ويعبّي طريقة الدفع ولمن الرصيد.
 * ES5 (موبايلات المناديب قديمة أحياناً).
 */
(function () {
    'use strict';
    var CLAIM_MS = 15 * 60 * 1000;
    var NETS = { libyana: 'ليبيانا', madar: 'المدار' };
    var HOW = { mine: 'شفت الرصيد بنفسي', owner: 'اتصلت بصاحب الرقم وأكد', manager: 'اتصلت بالمدير وأكد' };
    var REASONS = [
        ['not-received', 'المبلغ لم يصل'],
        ['short', 'المبلغ ناقص'],
        ['unclear', 'الصورة غير واضحة'],
        ['bad-txn', 'رقم العملية غير صحيح'],
        ['fake', 'إثبات مزوّر / غير صحيح']
    ];
    var S = { uid: '', items: [], seen: null, unsub: null, open: {}, busy: {}, timer: null };
    var box = null;

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined && text !== null) e.textContent = String(text);
        return e;
    }
    function button(cls, icon, text, onClick) {
        var b = el('button', 'pay-inbox-btn ' + (cls || ''));
        b.type = 'button';
        if (icon) { b.appendChild(el('i', icon)); b.appendChild(document.createTextNode(' ')); }
        b.appendChild(document.createTextNode(text));
        if (onClick) b.addEventListener('click', onClick);
        return b;
    }
    function line(icon, text, cls) {
        var d = el('div', 'pay-inbox-line' + (cls ? ' ' + cls : ''));
        d.appendChild(document.createTextNode(icon + ' '));
        if (typeof text === 'string') d.appendChild(document.createTextNode(text));
        else if (text) d.appendChild(text);
        return d;
    }
    function ltr(v) { var s = el('b', '', v); s.setAttribute('dir', 'ltr'); return s; }
    function toast(m, t) { if (typeof showToast === 'function') showToast(m, t || 'info', 4500); }
    function ago(ms) {
        if (!ms) return '';
        var m = Math.max(0, Math.round((Date.now() - ms) / 60000));
        if (m < 1) return 'الآن';
        if (m < 60) return 'منذ ' + m + ' دقيقة';
        var h = Math.floor(m / 60);
        return 'منذ ' + h + ' ساعة' + (m % 60 ? ' و' + (m % 60) + ' دقيقة' : '');
    }
    function price(o) { return o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + ' د.ل' : (o.priceText || '') + ' (السعر يحتاج تأكيد)'; }
    function claimActive(p) { return !!(p && p.claimBy && (p.claimAt || 0) > Date.now() - CLAIM_MS); }

    function playAlert() {
        try { var a = new Audio('sounds/almezo-notify.wav'); a.volume = 0.9; var pr = a.play(); if (pr && pr.catch) pr.catch(function () { }); } catch (e) { }
        try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { }
    }

    // ------------------------------------------------------------------ الرسم

    function render() {
        if (!box) return;
        box.textContent = '';
        if (!S.items.length) { box.hidden = true; return; }
        box.hidden = false;
        var head = el('h3', 'pay-inbox-title');
        head.appendChild(el('i', 'fas fa-money-check-alt'));
        var ver = S.items.filter(function (o) { return o.pay && o.pay.state === 'verifying'; }).length;
        head.appendChild(document.createTextNode(' طلبات الدفع من الموقع' + (ver ? ' — ' + ver + ' تنتظر التحقق' : '')));
        box.appendChild(head);
        var list = el('div', 'pay-inbox-list');
        S.items.forEach(function (o) { list.appendChild(card(o)); });
        box.appendChild(list);
    }

    function card(o) {
        var p = o.pay || {};
        var to = o.payTo || {};
        var verifying = p.state === 'verifying';
        var mine = to.uid && to.uid === S.uid;
        var c = el('div', 'pay-inbox-card ' + (verifying ? 'is-verifying' : 'is-confirmed') + (mine ? ' is-mine' : ''));

        var top = el('div', 'pay-inbox-top');
        top.appendChild(ltr(o.ref));
        top.appendChild(el('span', 'pay-inbox-state', verifying ? '⏳ ينتظر التحقق' : '✅ تأكد الدفع'));
        if (mine) top.appendChild(el('span', 'pay-inbox-mine', 'على رقمك'));
        top.appendChild(el('span', 'pay-inbox-time', ago(verifying ? p.at : p.confirmAt)));
        c.appendChild(top);

        c.appendChild(line('📦', (o.productName || '') + ' — ' + (o.duration || '') + (o.bonusMonths ? ' (+' + o.bonusMonths + ' شهر هدية)' : '')));
        c.appendChild(line('💵', price(o) + ' — ' + (o.methodLabel || '') + (o.customerName ? ' — العميل: ' + o.customerName : '')));

        // الدفع وصل لوين
        if (to.kind === 'manager') {
            var mg = el('span', '', 'للمدير — رقم ' + (o.methodLabel || '') + ': ');
            mg.appendChild(ltr(to.number || ''));
            c.appendChild(line('🏦', mg));
        } else if (p.net) {
            var dest = el('span', '', NETS[p.net] + ' «' + (to.name || '') + '»: ');
            dest.appendChild(ltr(to[p.net] || ''));
            c.appendChild(line('📲', dest));
        }
        if (p.kind) {
            if (p.kind === 'cards') c.appendChild(line('🎫', 'كروت — أرقام الكروت في الصورة على واتساب الصفحة'));
            else {
                var snd = el('span', '', 'تحويل رصيد من الرقم: ');
                snd.appendChild(ltr(p.sender || '—'));
                c.appendChild(line('🔁', snd));
            }
        }
        if (p.txn) { var tx = el('span', '', 'رقم العملية: '); tx.appendChild(ltr(p.txn)); c.appendChild(line('🧾', tx)); }
        if (verifying) c.appendChild(line('📎', 'صورة الإثبات تصل على واتساب الصفحة — قارنها بالرصيد قبل التأكيد.', 'pay-inbox-hint'));
        if (p.rounds > 1) c.appendChild(line('🔂', 'محاولة رقم ' + p.rounds + ' (رُفضت قبل)', 'pay-inbox-warn'));
        if (p.warn) c.appendChild(line('⚠️', 'هذا العميل رفع إثباتاً غير صحيح سابقاً (' + p.warn + ') — تأكد جيداً', 'pay-inbox-warn'));

        var actions = el('div', 'pay-inbox-actions');
        var busy = !!S.busy[o.ref];
        if (verifying) {
            var claimed = claimActive(p);
            var claimMine = claimed && p.claimBy === S.uid;
            if (claimed) c.appendChild(line('🙋', claimMine ? 'أنت تتحقق منه الآن' : 'يتحقق منه: ' + (p.claimName || '') + ' (' + ago(p.claimAt) + ')', 'pay-inbox-claim'));
            var blocked = claimed && !claimMine && !S.isAdmin;
            if (!claimed) actions.appendChild(button('', 'fas fa-hand-paper', 'أنا نتحقق', function () { act(o, { action: 'claim' }); }));
            if (claimMine) actions.appendChild(button('', 'fas fa-undo', 'تراجع', function () { act(o, { action: 'release' }); }));
            var ok = button('ok', 'fas fa-check', 'تأكد الدفع', function () { togglePanel(o.ref, 'confirm'); });
            var no = button('bad', 'fas fa-times', 'رفض', function () { togglePanel(o.ref, 'reject'); });
            ok.disabled = no.disabled = blocked;
            actions.appendChild(ok);
            actions.appendChild(no);
        } else {
            var who = p.confirmName ? 'بواسطة ' + p.confirmName + (p.confirmHow && HOW[p.confirmHow] ? ' (' + HOW[p.confirmHow] + (p.confirmViaName ? ': ' + p.confirmViaName : '') + ')' : '') : '';
            if (who) c.appendChild(line('👤', who));
            actions.appendChild(button('ok', 'fas fa-cash-register', 'سجّل المبيعة', function () { toSale(o); }));
        }
        if (busy) Array.prototype.forEach.call(actions.querySelectorAll('button'), function (b) { b.disabled = true; });
        c.appendChild(actions);

        var mode = S.open[o.ref];
        if (verifying && mode) c.appendChild(mode === 'confirm' ? confirmPanel(o) : rejectPanel(o));
        return c;
    }

    function togglePanel(ref, mode) {
        S.open[ref] = S.open[ref] === mode ? '' : mode;
        render();
    }

    function radioList(name, pairs) {
        var wrap = el('div', 'pay-inbox-radios');
        pairs.forEach(function (pr, i) {
            var lab = el('label', 'pay-inbox-radio');
            var r = document.createElement('input');
            r.type = 'radio'; r.name = name; r.value = pr[0];
            if (i === 0) r.checked = true;
            lab.appendChild(r);
            lab.appendChild(document.createTextNode(' ' + pr[1]));
            wrap.appendChild(lab);
        });
        return wrap;
    }
    function picked(panel, name) {
        var r = panel.querySelector('input[name="' + name + '"]:checked');
        return r ? r.value : '';
    }

    function confirmPanel(o) {
        var to = o.payTo || {};
        var pairs = [];
        // «شفت الرصيد بنفسي»: للرقم متاعك، أو المشرف/المدير اللي يشوف كل شيء
        if (to.uid === S.uid || to.kind !== 'staff') pairs.push(['mine', HOW.mine]);
        if (to.kind === 'staff' && to.uid && to.uid !== S.uid) pairs.push(['owner', 'اتصلت بـ«' + (to.name || 'صاحب الرقم') + '» وأكد الوصول']);
        pairs.push(['manager', HOW.manager]);
        if (to.kind === 'staff' && to.uid && to.uid !== S.uid) pairs.push(['mine', 'شفت الرصيد بنفسي']);
        var name = 'payHow_' + o.ref;
        var panel = el('div', 'pay-inbox-panel');
        panel.appendChild(el('div', 'pay-inbox-q', 'كيف تأكدت أن المبلغ وصل؟'));
        panel.appendChild(radioList(name, pairs));
        var a = el('div', 'pay-inbox-actions');
        a.appendChild(button('ok', 'fas fa-check-double', 'نعم، تأكد الدفع', function () {
            var how = picked(panel, name);
            var data = { action: 'confirm', how: how };
            if (how === 'owner') data.viaUid = to.uid;
            act(o, data, 'تم تأكيد دفع ' + o.ref + ' — العميل وصله إشعار. سجّل المبيعة الآن.');
        }));
        a.appendChild(button('', '', 'إلغاء', function () { togglePanel(o.ref, 'confirm'); }));
        panel.appendChild(a);
        return panel;
    }

    function rejectPanel(o) {
        var name = 'payWhy_' + o.ref;
        var panel = el('div', 'pay-inbox-panel bad');
        panel.appendChild(el('div', 'pay-inbox-q', 'سبب الرفض (يصل للعميل):'));
        panel.appendChild(radioList(name, REASONS));
        var a = el('div', 'pay-inbox-actions');
        a.appendChild(button('bad', 'fas fa-ban', 'رفض الدفع', function () {
            act(o, { action: 'reject', reason: picked(panel, name) }, 'تم رفض دفع ' + o.ref + ' — العميل وصله السبب.');
        }));
        a.appendChild(button('', '', 'إلغاء', function () { togglePanel(o.ref, 'reject'); }));
        panel.appendChild(a);
        return panel;
    }

    function errText(e) {
        var m = String((e && e.message) || ''), det = (e && e.details) || {};
        if (m === 'claimed') return 'يتحقق منه ' + (det.by || 'مندوب آخر') + ' الآن.';
        if (m === 'bad-state' || m === 'bad-status') return 'الطلب تغيّرت حالته (أكده أو رفضه أحد قبلك).';
        if (m === 'not-yours') return 'هذا الطلب ليس محجوزاً لك.';
        if (m === 'bad-via') return 'صاحب الرقم غير موجود في قائمة المناوبة.';
        if (String((e && e.code) || '').indexOf('permission-denied') !== -1) return 'هذه العملية للمناديب فقط.';
        return 'تعذّر الاتصال — تأكد من الإنترنت وأعد المحاولة.';
    }

    function act(o, data, okMsg) {
        if (S.busy[o.ref] || typeof functions === 'undefined' || !functions) return;
        S.busy[o.ref] = true;
        render();
        data.ref = o.ref;
        functions.httpsCallable('orderStaffAction', { timeout: 20000 })(data).then(function () {
            S.busy[o.ref] = false;
            S.open[o.ref] = '';
            if (okMsg) toast(okMsg, 'success');
            render();
        }).catch(function (e) {
            S.busy[o.ref] = false;
            toast(errText(e), 'error');
            render();
        });
    }

    // «سجّل المبيعة»: نفس طريق «جيب الطلب» (السيرفر يتحقق من كل شيء)، وبعدها طريقة الدفع ولمن الرصيد
    function toSale(o) {
        var MO = window.MizoOrder;
        var input = document.getElementById('saleOrderRef');
        if (!MO || !MO.fetch || !input) return;
        if (MO.pending && MO.pending.ref !== o.ref) { toast('في طلب ثاني مربوط في النموذج (' + MO.pending.ref + ') — كمّله أو ألغِ ربطه أولاً', 'error'); return; }
        var go = function () {
            if (MO.pending && MO.pending.ref === o.ref && MO.prefillPay) MO.prefillPay(o.saleMethod, (o.payTo || {}).uid || '');
            var g = document.getElementById('saleOrderGroup');
            if (g && g.scrollIntoView) g.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        if (MO.pending && MO.pending.ref === o.ref) { go(); return; }
        input.value = o.ref;
        var pr = MO.fetch();
        if (pr && pr.then) pr.then(go); else go();
    }

    // ------------------------------------------------------------------ القراءة المباشرة

    function sortItems(a, b) {
        var va = a.pay && a.pay.state === 'verifying' ? 0 : 1, vb = b.pay && b.pay.state === 'verifying' ? 0 : 1;
        if (va !== vb) return va - vb;
        var ta = (a.pay && (va ? a.pay.confirmAt : a.pay.at)) || 0, tb = (b.pay && (vb ? b.pay.confirmAt : b.pay.at)) || 0;
        return ta - tb;
    }

    function start(user) {
        stop();
        S.uid = user.uid;
        S.seen = null;
        S.isAdmin = false;
        try {
            if (typeof ADMIN_UID !== 'undefined' && user.uid === ADMIN_UID) S.isAdmin = true;
        } catch (e) { }
        S.unsub = db.collection('staff_order_feed').limit(100).onSnapshot(function (snap) {
            var items = [];
            snap.forEach(function (d) { var o = d.data() || {}; if (!o.ref) o.ref = d.id; items.push(o); });
            items.sort(sortItems);
            // صوت لطلب «دفعت» جديد على أرقامك (أول تحميل للصفحة ما يصوّتش)
            var nowSeen = {};
            var ring = false;
            items.forEach(function (o) {
                var key = o.ref + '_' + ((o.pay && o.pay.rounds) || 0);
                if (o.pay && o.pay.state === 'verifying') {
                    nowSeen[key] = 1;
                    if (S.seen && !S.seen[key] && o.payTo && o.payTo.uid === S.uid) ring = true;
                }
            });
            S.seen = nowSeen;
            S.items = items;
            render();
            if (ring) { playAlert(); toast('💳 عميل ضغط «دفعت» على رقمك — تحقق من الرصيد', 'info'); }
            if (location.hash === '#payorders' && items.length && !S.jumped) {
                S.jumped = true;
                if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }, function () { S.items = []; render(); });
        S.timer = setInterval(function () {
            var anyOpen = false, k;
            for (k in S.open) if (S.open[k]) anyOpen = true;
            if (!anyOpen) render();             // تحديث «منذ…» وانتهاء الحجز (ما نمسحوش اختيار المندوب)
        }, 30000);
    }
    function stop() {
        if (S.unsub) { try { S.unsub(); } catch (e) { } S.unsub = null; }
        if (S.timer) { clearInterval(S.timer); S.timer = null; }
        S.items = [];
        render();
    }

    function init() {
        box = document.getElementById('payorders');
        if (!box || typeof firebase === 'undefined' || typeof db === 'undefined' || !db) return;
        firebase.auth().onAuthStateChanged(function (u) {
            if (u) { if (u.uid !== S.uid || !S.unsub) start(u); }
            else { stop(); S.uid = ''; }
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
