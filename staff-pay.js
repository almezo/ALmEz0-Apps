/*
 * صندوق «طلبات الدفع» في صفحة المبيعات — functions/payments.js.
 * مكانه فوق نموذج البيع في قسم «تسجيل مبيعة»، يظهر عند وجود طلب ويختفي عند عدمه (طلب المالك 2026-12-25).
 * يقرا staff_order_feed (نسخة آمنة من الطلبات اللي الزبون ضغط فيها «دفعت» أو تأكد دفعها ولسه ما تسجلتش).
 * أي مندوب يقدر: «أنا نتحقق» (يحجزه 15 دقيقة) / «تأكد الدفع» مع «كيف تأكدت؟» / «رفض» بسبب.
 * بعد التأكيد: «سجّل المبيعة» يجيب الطلب في النموذج ويعبّي طريقة الدفع ولمن الرصيد.
 * ES5 (موبايلات المناديب قديمة أحياناً).
 */
(function () {
    'use strict';
    var CLAIM_MS = 15 * 60 * 1000;
    var NETS = { libyana: 'ليبيانا', madar: 'المدار' };
    var HOW = { mine: 'رأيت الرصيد بنفسي', owner: 'اتصلت بصاحب الرقم فأكّد الوصول', manager: 'اتصلت بالمدير فأكّد' };
    var REASONS = [
        ['not-received', 'المبلغ لم يصل'],
        ['short', 'المبلغ ناقص'],
        ['unclear', 'الصورة غير واضحة'],
        ['bad-txn', 'رقم العملية غير صحيح'],
        ['fake', 'إثبات مزوّر / غير صحيح']
    ];
    var S = { uid: '', items: [], seen: null, unsub: null, open: {}, busy: {}, timer: null, reason: {}, failed: false };
    var box = null;
    var SEC = 'sale';                           // قسم الصندوق في شريط الأقسام (panel-sections.js): عليه عدد الطلبات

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
    function price(o) { return o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + (o.currency === 'USD' ? ' $' : ' د.ل') : (o.priceText || '') + ' (السعر يحتاج إلى تأكيد)'; }
    // أكثر من مندوب في الخدمة (طلب المالك 2026-12-25): الرصيد المحوّل لصاحب رقمه وحده (payTo.uid)،
    // والكروت وطرق المدير لكل من كان في الخدمة عند «دفعت» (payTo.uids)
    function isShared(o) { return (o.payTo || {}).kind === 'manager' || (o.pay || {}).kind === 'cards'; }
    function isMine(o) {
        var to = o.payTo || {};
        if (isShared(o) && to.uids && to.uids.length) return to.uids.indexOf(S.uid) !== -1;
        return !!to.uid && to.uid === S.uid;
    }
    function claimActive(p) { return !!(p && p.claimBy && (p.claimAt || 0) > Date.now() - CLAIM_MS); }

    function playAlert() {
        try { var a = new Audio('sounds/almezo-notify.wav'); a.volume = 0.9; var pr = a.play(); if (pr && pr.catch) pr.catch(function () { }); } catch (e) { }
        try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { }
    }

    // ------------------------------------------------------------------ الرسم

    // الصندوق فوق نموذج البيع: إن ظهر طلب أو اختفى والمندوب يكتب في النموذج، تبقى الخانة مكانها تحت إصبعه
    function render() {
        if (!box) return;
        var f = document.activeElement;
        var typing = !!f && /^(INPUT|SELECT|TEXTAREA)$/.test(f.tagName) && box.parentNode.contains(f) && !box.contains(f) && f.getClientRects().length > 0;
        var y = typing ? f.getBoundingClientRect().top : 0;
        draw();
        var moved = typing ? f.getBoundingClientRect().top - y : 0;
        if (Math.abs(moved) < 1) return;
        try { window.scrollBy({ top: moved, left: 0, behavior: 'instant' }); } catch (e) { window.scrollBy(0, moved); }
    }

    function draw() {
        box.textContent = '';
        if (window.mzSections) {
            // العدد على زر القسم: كل طلب ينتظر عملاً (تحققاً أو تسجيل مبيعة)، فيراه من كان في قسم آخر
            window.mzSections.badge(SEC, S.items.length, S.items.some(function (o) { return o.pay && o.pay.state === 'verifying'; }));
        }
        // لا طلبات = لا صندوق. أما إن تعذّرت القراءة فنقول ذلك: الصمت يعني «لا يوجد طلب» وقد يكون عميل ينتظر
        box.hidden = !S.items.length && !S.failed;
        if (box.hidden) return;
        if (S.failed) { box.appendChild(line('⚠️', 'تعذّر تحميل طلبات الدفع. تأكد من الإنترنت ثم حدّث الصفحة.', 'pay-inbox-warn')); return; }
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
        var mine = isMine(o);
        var c = el('div', 'pay-inbox-card ' + (verifying ? 'is-verifying' : 'is-confirmed') + (mine ? ' is-mine' : ''));

        var top = el('div', 'pay-inbox-top');
        top.appendChild(ltr(o.ref));
        top.appendChild(el('span', 'pay-inbox-state', verifying ? '⏳ ينتظر التحقق' : '✅ تأكد الدفع'));
        if (mine) top.appendChild(el('span', 'pay-inbox-mine', isShared(o) ? (to.standby ? 'لك' : 'لمناوبتك') : 'على رقمك'));
        top.appendChild(el('span', 'pay-inbox-time', ago(verifying ? p.at : p.confirmAt)));
        c.appendChild(top);

        c.appendChild(line('📦', (o.productName || '') + ' — ' + (window.mzOrderDur || String)(o.duration || '', o.bonusMonths)));
        c.appendChild(line('💵', price(o) + ' — ' + (o.methodLabel || '') + (o.customerName ? ' — العميل: ' + o.customerName : '')));

        // الدفع وصل لوين
        var USDT_NET = { binance: 'Binance Pay', bep20: 'BNB (BEP20)', trc20: 'TRX (TRC20)' };
        if (to.kind === 'manager' && o.method === 'usdt') {
            c.appendChild(line('🪙', 'USDT للمدير' + (USDT_NET[p.kind] ? ' عبر ' + USDT_NET[p.kind] : '')));
        } else if (to.kind === 'manager') {
            var mg = el('span', '', 'للمدير — رقم ' + (o.methodLabel || '') + ': ');
            mg.appendChild(ltr(to.number || ''));
            c.appendChild(line('🏦', mg));
        } else if (p.net && p.kind !== 'cards') {
            var dest = el('span', '', NETS[p.net] + ' «' + (to.name || '') + '»: ');
            dest.appendChild(ltr(to[p.net] || ''));
            c.appendChild(line('📲', dest));
        }
        if (to.kind === 'manager' && p.sender) {
            // طرق المدير: من أين دفع العميل (طلب المالك 2026-12-25)
            var SND = { sadad: 'دفع من رقم المدار: ', onepay: 'حوّل من حساب وان باي: ', lypay: 'حوّل من حساب لي باي: ' };
            var who = el('span', '', o.method === 'usdt' ? (p.kind === 'binance' ? 'معرّف باينانس العميل: ' : 'محفظة العميل: ') : (SND[o.method] || 'المرسل: '));
            who.appendChild(ltr(p.sender));
            c.appendChild(line('🔁', who));
        } else if (p.kind && to.kind !== 'manager') {
            if (p.kind === 'cards') c.appendChild(line('🎫', 'كروت ' + (NETS[p.net] || '') + ' — صور الكروت على واتساب الصفحة (' + (to.uids && to.uids.length > 1 ? 'يشحنها أحد المناوبين على رقمه' : to.standby ? 'اشحنها على رقم المشرف' : 'اشحنها على رقم المناوب') + ')'));
            else {
                var snd = el('span', '', 'تحويل رصيد من الرقم: ');
                snd.appendChild(ltr(p.sender || '—'));
                c.appendChild(line('🔁', snd));
            }
        }
        if (p.txn) { var tx = el('span', '', 'رقم العملية: '); tx.appendChild(ltr(p.txn)); c.appendChild(line('🧾', tx)); }
        if (verifying) c.appendChild(line('📎', 'تصل صورة الإثبات إلى واتساب الصفحة — قارنها بالرصيد قبل التأكيد.', 'pay-inbox-hint'));
        if (p.rounds > 1) c.appendChild(line('🔂', 'محاولة رقم ' + p.rounds + ' (رُفض سابقاً)', 'pay-inbox-warn'));
        if (p.warn) c.appendChild(line('⚠️', 'هذا العميل رفع إثباتاً غير صحيح سابقاً (' + p.warn + ') — تأكد جيداً', 'pay-inbox-warn'));

        var actions = el('div', 'pay-inbox-actions');
        var busy = !!S.busy[o.ref];
        if (verifying) {
            var claimed = claimActive(p);
            var claimMine = claimed && p.claimBy === S.uid;
            if (claimed) c.appendChild(line('🙋', claimMine ? 'أنت تتحقق منه الآن' : 'يتحقق منه: ' + (p.claimName || '') + ' (' + ago(p.claimAt) + ')', 'pay-inbox-claim'));
            var blocked = claimed && !claimMine && !S.isAdmin;
            if (!claimed) actions.appendChild(button('', 'fas fa-hand-paper', 'سأتحقق منه', function () { act(o, { action: 'claim' }); }));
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
        // حذف الطلب (طلب المالك 2026-12-25: خطأ يتفق عليه المناديب شفهياً): بسبب إجباري يبقى في «طلبات الموقع»، بلا إشعار للمدير
        actions.appendChild(button('ghost', 'fas fa-trash-alt', 'حذف', function () { togglePanel(o.ref, 'delete'); }));
        if (busy) Array.prototype.forEach.call(actions.querySelectorAll('button'), function (b) { b.disabled = true; });
        c.appendChild(actions);

        var mode = S.open[o.ref];
        if (mode === 'delete') c.appendChild(deletePanel(o));
        else if (verifying && mode) c.appendChild(mode === 'confirm' ? confirmPanel(o) : rejectPanel(o));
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
        // رصيد على رقم زميل: الأقرب أن تتصل به. رقمك أو كروت أو طرق المدير: رأيته بنفسك
        var othersNumber = to.kind === 'staff' && !isMine(o) && !!to.uid;
        if (!othersNumber) pairs.push(['mine', HOW.mine]);
        if (othersNumber) pairs.push(['owner', 'اتصلت بـ«' + (to.name || 'صاحب الرقم') + '» فأكّد الوصول']);
        pairs.push(['manager', HOW.manager]);
        if (othersNumber) pairs.push(['mine', HOW.mine]);
        var name = 'payHow_' + o.ref;
        var panel = el('div', 'pay-inbox-panel');
        panel.appendChild(el('div', 'pay-inbox-q', 'كيف تأكدت أن المبلغ وصل؟'));
        panel.appendChild(radioList(name, pairs));
        var a = el('div', 'pay-inbox-actions');
        a.appendChild(button('ok', 'fas fa-check-double', 'نعم، تأكد الدفع', function () {
            var how = picked(panel, name);
            var data = { action: 'confirm', how: how };
            if (how === 'owner') data.viaUid = to.uid;
            act(o, data, 'تم تأكيد دفع ' + o.ref + ' — أُرسل إشعار إلى العميل. سجّل المبيعة الآن.');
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
            act(o, { action: 'reject', reason: picked(panel, name) }, 'تم رفض دفع ' + o.ref + ' — أُرسل السبب إلى العميل.');
        }));
        a.appendChild(button('', '', 'إلغاء', function () { togglePanel(o.ref, 'reject'); }));
        panel.appendChild(a);
        return panel;
    }

    function deletePanel(o) {
        var panel = el('div', 'pay-inbox-panel bad');
        panel.appendChild(el('div', 'pay-inbox-q', 'لماذا تحذف هذا الطلب؟ (إجباري)'));
        var ta = document.createElement('textarea');
        ta.className = 'staff-input pay-inbox-reason';
        ta.rows = 2;
        ta.maxLength = 200;
        ta.placeholder = 'مثال: سُجّلت مبيعته يدوياً بلا رقم الطلب، أو طلب مكرر';
        ta.value = S.reason[o.ref] || '';
        ta.addEventListener('input', function () { S.reason[o.ref] = ta.value; });
        panel.appendChild(ta);
        panel.appendChild(el('div', 'pay-inbox-hint', 'يُلغى الطلب ويختفي من هذا الصندوق، ويبقى عند المدير في «طلبات الموقع» مع اسمك والسبب.'));
        var a = el('div', 'pay-inbox-actions');
        a.appendChild(button('bad', 'fas fa-trash-alt', 'نعم، احذف الطلب', function () {
            var why = String(S.reason[o.ref] || '').trim();
            if (why.length < 3) { toast('اكتب سبب الحذف أولاً.', 'error'); try { ta.focus(); } catch (e) { } return; }
            removeOrder(o, why);
        }));
        a.appendChild(button('', '', 'تراجع', function () { togglePanel(o.ref, 'delete'); }));
        panel.appendChild(a);
        setTimeout(function () { if (document.activeElement === document.body || !document.activeElement) try { ta.focus(); } catch (e) { } }, 30);
        return panel;
    }

    function removeOrder(o, why) {
        if (S.busy[o.ref] || typeof functions === 'undefined' || !functions) return;
        S.busy[o.ref] = true;
        render();
        functions.httpsCallable('orderRemove', { timeout: 20000 })({ ref: o.ref, reason: why }).then(function () {
            S.busy[o.ref] = false;
            S.open[o.ref] = '';
            delete S.reason[o.ref];
            toast('حُذف الطلب ' + o.ref + '.', 'success');
            render();
        }).catch(function (e) {
            S.busy[o.ref] = false;
            var m = String((e && e.message) || '');
            toast(m === 'linked' ? 'سُجّلت لهذا الطلب مبيعة، فلا يمكن حذفه.'
                : m === 'need-reason' ? 'اكتب سبب الحذف أولاً.'
                : m === 'not-unpaid' ? 'تغيّرت حالة الطلب، فلم يُحذف.'
                : errText(e), 'error');
            render();
        });
    }

    function errText(e) {
        var m = String((e && e.message) || ''), det = (e && e.details) || {};
        if (m === 'claimed') return 'يتحقق منه ' + (det.by || 'مندوب آخر') + ' الآن.';
        if (m === 'bad-state' || m === 'bad-status') return 'تغيّرت حالة الطلب (أكّده أو رفضه مندوب آخر قبلك، أو حذفه العميل).';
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

    // «سجّل المبيعة»: نفس طريق «اجلب الطلب» (السيرفر يتحقق من كل شيء)، وبعدها طريقة الدفع ولمن الرصيد
    function toSale(o) {
        var MO = window.MizoOrder;
        var input = document.getElementById('saleOrderRef');
        if (!MO || !MO.fetch || !input) return;
        if (MO.pending && MO.pending.ref !== o.ref) { toast('يوجد طلب آخر مربوط في النموذج (' + MO.pending.ref + ') — أكمله أو ألغِ ربطه أولاً', 'error'); return; }
        // لمن الرصيد: صاحب الرقم الذي حُوّل إليه. كروت لأكثر من مناوب: من أكّد الدفع إن كان منهم (هو من شحنها)
        var to = o.payTo || {}, by = (o.pay || {}).confirmBy;
        var holder = isShared(o) && to.uids && to.uids.length > 1 ? (to.uids.indexOf(by) !== -1 ? by : '') : to.uid || '';
        var go = function () {
            if (MO.pending && MO.pending.ref === o.ref && MO.prefillPay) MO.prefillPay(o.saleMethod, holder);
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
        S.failed = false;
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
            var ring = false, ringShared = false;
            items.forEach(function (o) {
                var key = o.ref + '_' + ((o.pay && o.pay.rounds) || 0);
                if (o.pay && o.pay.state === 'verifying') {
                    nowSeen[key] = 1;
                    if (S.seen && !S.seen[key] && isMine(o)) { ring = true; ringShared = isShared(o); }
                }
            });
            S.seen = nowSeen;
            S.items = items;
            S.failed = false;
            render();
            if (ring) { playAlert(); toast(ringShared ? '💳 عميل ضغط «دفعت» — تحقق من الدفع' : '💳 عميل ضغط «دفعت» على رقمك — تحقق من الرصيد', 'info'); }
        }, function () { S.items = []; S.failed = true; render(); });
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
        S.failed = false;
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
