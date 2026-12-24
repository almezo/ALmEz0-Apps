/*
 * صندوق «ادفع الآن» (الدفع اليدوي — functions/payments.js).
 * بعد تسجيل الطلب: المبلغ وأرقام الدفع (رقم المناوب لليبيانا والمدار، أو رقم المدير لسداد ووان باي ولي باي
 * وUSDT)، ثم «دفعت» → الطلب «قيد التحقق» ويتنبّه المندوب فوراً، ثم واتساب الصفحة برسالة جاهزة ليرفق
 * العميل صورة التحويل أو الكروت أو الإيصال.
 * المفتاح مطفي أو الدالة غير منشورة → onFallback (الطريقة القديمة كما هي).
 * ES5 فقط: يعمل على متصفحات الشاشات القديمة.
 */
(function () {
    'use strict';
    var PAGE_WA = '218945772649'; // واتساب الصفحة الرسمي (نفس ADMIN في whatsapp.js)
    var NETS = { libyana: 'ليبيانا', madar: 'المدار' };
    var current = null; // { ref, data, opts, view }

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
    function toast(msg, type) { if (typeof showToast === 'function') showToast(msg, type || 'info', 5000); }
    function code(err) { return String((err && err.code) || '').replace('functions/', ''); }
    function callable(name) {
        if (typeof functions === 'undefined' || !functions || typeof functions.httpsCallable !== 'function') return null;
        return functions.httpsCallable(name, { timeout: 15000 });
    }
    function priceText(d) {
        if (d.priceNum !== null && d.priceNum !== undefined) return d.priceNum + ' د.ل';
        return (d.priceText || '') + ' (يُؤكَّد السعر معك)';
    }
    function durText(d) {
        var t = typeof window.mzDur === 'function' ? window.mzDur(d.duration) : (d.duration || '');
        if (d.bonusMonths > 0 && typeof window.mzMonthsText === 'function') t += ' + 🎁 ' + window.mzMonthsText(d.bonusMonths) + ' مجانًا';
        return t;
    }
    function copy(text, okMsg) {
        var ok = function () { toast(okMsg || 'تم النسخ', 'success'); };
        var fb = function () {
            try {
                var ta = document.createElement('textarea');
                ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
                document.body.appendChild(ta); ta.select();
                var done = document.execCommand('copy');
                document.body.removeChild(ta);
                if (done) ok();
            } catch (e) { }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fb);
        else fb();
    }

    // ------------------------------------------------------------------ الإطار

    function overlay() {
        var o = document.getElementById('mzPayBox');
        if (o) return o;
        o = el('div', 'mz-pay-overlay');
        o.id = 'mzPayBox';
        o.setAttribute('role', 'dialog');
        o.setAttribute('aria-modal', 'true');
        var card = el('div', 'mz-pay-card');
        var close = el('span', 'close-btn mz-pay-close', '×');
        close.setAttribute('role', 'button');
        close.setAttribute('tabindex', '0');
        close.setAttribute('aria-label', 'إغلاق');
        close.addEventListener('click', closeBox);
        close.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.keyCode === 13) closeBox(); });
        card.appendChild(close);
        var body = el('div', 'mz-pay-body');
        card.appendChild(body);
        o.appendChild(card);
        o.addEventListener('click', function (e) { if (e.target === o) closeBox(); });
        document.body.appendChild(o);
        return o;
    }
    function body() { return overlay().querySelector('.mz-pay-body'); }
    function show() {
        var o = overlay();
        o.style.display = 'flex';
        document.documentElement.classList.add('mz-pay-open');
    }
    function closeBox() {
        var o = document.getElementById('mzPayBox');
        if (o) o.style.display = 'none';
        document.documentElement.classList.remove('mz-pay-open');
        var c = current;
        current = null;
        if (c && c.opts && typeof c.opts.onClose === 'function') { try { c.opts.onClose(); } catch (e) { } }
    }
    function render(nodes) {
        var b = body();
        b.textContent = '';
        nodes.forEach(function (n) { if (n) b.appendChild(n); });
        show();
        setTimeout(function () {
            var f = b.querySelector('input, button.mz-pay-main, button');
            if (f) { try { f.focus(); } catch (e) { } }
        }, 60);
    }
    function head(icon, title) {
        var h = el('h3', 'mz-pay-title');
        h.appendChild(el('i', icon));
        h.appendChild(document.createTextNode(' ' + title));
        return h;
    }
    function summary(d) {
        var s = el('div', 'mz-pay-summary');
        var r1 = el('div', 'mz-pay-row');
        r1.appendChild(el('span', '', 'رقم الطلب'));
        var ref = el('strong', '', d.ref); ref.setAttribute('dir', 'ltr');
        r1.appendChild(ref);
        s.appendChild(r1);
        var r2 = el('div', 'mz-pay-row');
        r2.appendChild(el('span', '', 'المنتج'));
        r2.appendChild(el('strong', '', (d.productName || '') + (d.duration ? ' — ' + durText(d) : '')));
        s.appendChild(r2);
        return s;
    }
    function amount(d) {
        var a = el('div', 'mz-pay-amount');
        a.appendChild(el('span', '', 'المبلغ المطلوب بالضبط'));
        a.appendChild(el('strong', '', priceText(d)));
        return a;
    }
    function numberRow(label, number, hint) {
        var r = el('div', 'mz-pay-number');
        var t = el('div', 'mz-pay-number-text');
        t.appendChild(el('span', 'mz-pay-number-label', label));
        var n = el('strong', 'mz-pay-number-value', number);
        n.setAttribute('dir', 'ltr');
        t.appendChild(n);
        if (hint) t.appendChild(el('small', '', hint));
        r.appendChild(t);
        r.appendChild(btn('mz-pay-copy', 'fas fa-copy', 'نسخ', function () { copy(number, 'تم نسخ الرقم'); }));
        return r;
    }

    // ------------------------------------------------------------------ الحالات

    function viewLoading(text) {
        render([el('div', 'mz-pay-loading', text || 'جاري تجهيز طريقة الدفع...')]);
        body().firstChild.insertBefore(el('i', 'fas fa-spinner fa-spin'), body().firstChild.firstChild);
    }

    function viewError(retry) {
        var c = current;
        render([
            head('fas fa-wifi', 'تعذّر الاتصال'),
            el('p', 'mz-pay-text', 'تأكد من اتصال الإنترنت ثم أعد المحاولة. طلبك مسجّل، ويمكنك أيضاً إكمال الدفع لاحقاً من «طلباتي».'),
            actions([
                btn('mz-pay-main', 'fas fa-redo', 'أعد المحاولة', retry),
                c && c.opts && c.opts.onFallback ? btn('mz-pay-wa', 'fab fa-whatsapp', 'تواصل عبر واتساب', function () { var f = c.opts.onFallback; closeBox(); f(); }) : null
            ])
        ]);
    }

    function actions(list) {
        var a = el('div', 'mz-pay-actions');
        list.forEach(function (b) { if (b) a.appendChild(b); });
        return a;
    }

    function viewUnavailable(d) {
        var msg;
        if (d.reason === 'closed') {
            var h = d.hours && d.hours.start ? ' (من ' + d.hours.start + ' حتى ' + d.hours.end + ')' : '';
            msg = 'نحن الآن خارج أوقات العمل' + h + '. سُجّل طلبك، وسيتم الرد عليك أول ما يتوفر مندوب، ويصلك إشعار بذلك.';
        } else if (d.reason === 'no-staff') {
            msg = 'لا يوجد مندوب متاح الآن. سُجّل طلبك، وسيتم الرد عليك أول ما يتوفر مندوب، ويصلك إشعار بذلك.';
        } else if (d.reason === 'cancelled') {
            msg = 'هذا الطلب ملغى. إن كان هناك خطأ فتواصل معنا.';
        } else {
            msg = 'تعذّر عرض رقم الدفع الآن. سُجّل طلبك، وسيتواصل معك فريقنا قريباً.';
        }
        render([
            head(d.reason === 'closed' ? 'fas fa-moon' : 'fas fa-user-clock', d.reason === 'cancelled' ? 'طلب ملغى' : 'سُجّل طلبك'),
            summary(d),
            el('p', 'mz-pay-text', msg),
            el('p', 'mz-pay-hint', 'يمكنك متابعة طلبك وإكمال الدفع لاحقاً من «طلباتي» في حسابك.'),
            actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox)])
        ]);
    }

    function viewPay(d) {
        var p = d.payTo || {};
        var nodes = [head('fas fa-wallet', 'ادفع الآن'), summary(d), amount(d)];
        if (p.kind === 'manager') {
            var label = d.method === 'usdt' ? 'USDT — معرّف باينانس (Binance Pay ID)' : (d.methodLabel || 'رقم الدفع');
            nodes.push(el('p', 'mz-pay-text', 'ادفع المبلغ عبر «' + (d.methodLabel || '') + '» إلى:'));
            nodes.push(numberRow(label, p.number));
            if (d.method !== 'usdt') nodes.push(el('p', 'mz-pay-hint', 'إن أمكن، اكتب رقم الطلب ' + d.ref + ' في ملاحظة التحويل.'));
        } else {
            nodes.push(el('p', 'mz-pay-text', 'حوّل الرصيد أو أرسل الكروت إلى أحد الرقمين:'));
            if (p.libyana) nodes.push(numberRow('ليبيانا', p.libyana));
            if (p.madar) nodes.push(numberRow('المدار', p.madar));
        }
        nodes.push(el('p', 'mz-pay-hint', 'بعد الدفع اضغط «دفعت»، ثم أرسل صورة الدفع عبر واتساب.'));
        nodes.push(actions([
            btn('mz-pay-main', 'fas fa-check-circle', 'دفعت', function () { viewPaidForm(d); }),
            btn('mz-pay-later', 'far fa-clock', 'سأدفع لاحقاً', function () {
                toast('يمكنك إكمال الدفع لاحقاً من «طلباتي» في حسابك.', 'info');
                closeBox();
            })
        ]));
        render(nodes);
    }

    function choice(name, options, selected) {
        var wrap = el('div', 'mz-pay-choice');
        options.forEach(function (o) {
            var lab = el('label', 'mz-pay-choice-item');
            var inp = document.createElement('input');
            inp.type = 'radio'; inp.name = name; inp.value = o.value;
            if (o.value === selected) inp.checked = true;
            lab.appendChild(inp);
            lab.appendChild(el('span', '', o.label));
            wrap.appendChild(lab);
        });
        return wrap;
    }
    function picked(root, name) {
        var x = root.querySelector('input[name="' + name + '"]:checked');
        return x ? x.value : '';
    }

    function viewPaidForm(d) {
        var p = d.payTo || {};
        var nodes = [head('fas fa-receipt', 'تأكيد الدفع'), summary(d)];
        var form = el('div', 'mz-pay-form');
        var senderWrap = null, senderInp = null, txnInp = null;
        if (p.kind !== 'manager') {
            var nets = [];
            if (p.libyana) nets.push({ value: 'libyana', label: 'ليبيانا' });
            if (p.madar) nets.push({ value: 'madar', label: 'المدار' });
            form.appendChild(el('label', 'mz-pay-label', 'دفعت عبر:'));
            form.appendChild(choice('mzPayNet', nets, nets.length === 1 ? nets[0].value : ''));
            form.appendChild(el('label', 'mz-pay-label', 'طريقة الدفع:'));
            form.appendChild(choice('mzPayKind', [{ value: 'transfer', label: 'تحويل رصيد' }, { value: 'cards', label: 'كروت' }], ''));
            senderWrap = el('div', 'mz-pay-field');
            senderWrap.appendChild(el('label', 'mz-pay-label', 'الرقم الذي حوّلت منه:'));
            senderInp = document.createElement('input');
            senderInp.type = 'tel'; senderInp.inputMode = 'numeric'; senderInp.maxLength = 14;
            senderInp.placeholder = 'مثال: 0912345678'; senderInp.setAttribute('dir', 'ltr'); senderInp.className = 'mz-pay-input';
            senderWrap.appendChild(senderInp);
            senderWrap.style.display = 'none';
            form.appendChild(senderWrap);
            form.addEventListener('change', function () {
                senderWrap.style.display = picked(form, 'mzPayKind') === 'transfer' ? '' : 'none';
            });
        } else {
            var f = el('div', 'mz-pay-field');
            f.appendChild(el('label', 'mz-pay-label', 'رقم العملية (اختياري):'));
            txnInp = document.createElement('input');
            txnInp.type = 'text'; txnInp.maxLength = 60; txnInp.setAttribute('dir', 'ltr'); txnInp.className = 'mz-pay-input';
            txnInp.placeholder = 'من إيصال التحويل';
            f.appendChild(txnInp);
            form.appendChild(f);
        }
        nodes.push(form);
        var errBox = el('p', 'mz-pay-error');
        errBox.style.display = 'none';
        nodes.push(errBox);
        var send = btn('mz-pay-main', 'fas fa-paper-plane', 'تأكيد', null);
        send.addEventListener('click', function () {
            var payload = { ref: d.ref };
            var info = { net: '', kind: '', sender: '', txn: '' };
            var fail = function (m) { errBox.textContent = m; errBox.style.display = ''; };
            if (p.kind !== 'manager') {
                info.net = picked(form, 'mzPayNet');
                info.kind = picked(form, 'mzPayKind');
                if (!info.net) return fail('اختر الشبكة التي دفعت عبرها (ليبيانا أو المدار).');
                if (!info.kind) return fail('اختر: تحويل رصيد أو كروت.');
                if (info.kind === 'transfer') {
                    info.sender = String(senderInp.value || '').trim();
                    if (!/^(\+?218|0)?9\d{8}$/.test(info.sender.replace(/[\s\-]/g, '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }))) {
                        return fail('اكتب الرقم الذي حوّلت منه بشكل صحيح (مثال: 0912345678).');
                    }
                }
                payload.net = info.net; payload.kind = info.kind; payload.sender = info.sender;
            } else {
                info.txn = String(txnInp.value || '').trim();
                payload.txn = info.txn;
            }
            var fn = callable('orderMarkPaid');
            if (!fn) return fail('تعذّر الاتصال. حدّث الصفحة وأعد المحاولة.');
            send.disabled = true;
            errBox.style.display = 'none';
            fn(payload).then(function () {
                viewLastStep(d, info);
            }).catch(function (err) {
                send.disabled = false;
                var c = code(err), m = String((err && err.message) || '');
                if (c === 'already-exists' && m === 'txn-used') return fail('رقم العملية هذا مستعمل في طلب آخر. تأكد منه.');
                if (c === 'invalid-argument' && m === 'bad-sender') return fail('اكتب الرقم الذي حوّلت منه بشكل صحيح.');
                if (c === 'invalid-argument' && m === 'bad-txn') return fail('رقم العملية غير صحيح. اكتبه كما في الإيصال، أو اتركه فارغاً.');
                if (c === 'resource-exhausted') return fail('تجاوزت عدد المحاولات لهذا الطلب. تواصل معنا عبر واتساب.');
                if (c === 'failed-precondition') return fail('حالة الطلب تغيّرت. أغلق النافذة وافتح «طلباتي» لترى حالته.');
                fail('تعذّر الإرسال. تأكد من اتصال الإنترنت وأعد المحاولة.');
            });
        });
        nodes.push(actions([send, btn('mz-pay-later', 'fas fa-arrow-right', 'رجوع', function () { viewPay(d); })]));
        render(nodes);
    }

    function waMessage(d, info) {
        var what;
        if (d.payTo && d.payTo.kind === 'manager') what = d.methodLabel || d.method;
        else what = (info.kind === 'cards' ? 'كروت ' : 'تحويل رصيد ') + (NETS[info.net] || '');
        var proof = info.kind === 'cards' ? 'صورة الكروت' : (d.payTo && d.payTo.kind === 'manager' ? 'صورة الإيصال' : 'صورة التحويل');
        return 'السلام عليكم ورحمة الله وبركاته،\n' +
            'لقد دفعتُ قيمة طلبي:\n' +
            '● رقم الطلب: ' + d.ref + '\n' +
            '● المنتج: ' + (d.productName || '') + (d.duration ? ' — ' + durText(d) : '') + '\n' +
            '● طريقة الدفع: ' + what + '\n' +
            '● المبلغ: ' + priceText(d) + '\n' +
            (info.sender ? '● حوّلتُ من الرقم: ' + info.sender + '\n' : '') +
            (info.txn ? '● رقم العملية: ' + info.txn + '\n' : '') +
            '📎 مرفق ' + proof + '.';
    }
    function proofName(d, info) {
        if (info.kind === 'cards') return 'صورة الكروت';
        return d.payTo && d.payTo.kind === 'manager' ? 'صورة الإيصال' : 'صورة التحويل';
    }

    function viewLastStep(d, info) {
        var msg = waMessage(d, info);
        var link = 'https://wa.me/' + PAGE_WA + '?text=' + encodeURIComponent(msg);
        var big = el('p', 'mz-pay-proof');
        big.appendChild(document.createTextNode('أرفق '));
        big.appendChild(el('strong', '', proofName(d, info)));
        big.appendChild(document.createTextNode(' مع الرسالة ثم اضغط إرسال.'));
        render([
            head('fas fa-paperclip', 'خطوة أخيرة 📎'),
            el('p', 'mz-pay-text', 'سُجّل دفعك وطلبك الآن قيد التحقق. سيُفتح واتساب برسالة جاهزة فيها تفاصيل طلبك.'),
            big,
            actions([
                btn('mz-pay-main mz-pay-wa', 'fab fa-whatsapp', 'افتح واتساب', function () { window.location.href = link; }),
                btn('mz-pay-later', 'fas fa-copy', 'نسخ الرسالة', function () { copy(msg, 'تم نسخ الرسالة — الصقها في واتساب'); })
            ]),
            el('p', 'mz-pay-hint', 'تابع حالة طلبك من «طلباتي» في حسابك، ويصلك إشعار عند تأكيد الدفع.')
        ]);
    }

    function viewState(d) {
        var st = (d.pay && d.pay.state) || 'none';
        if (d.status === 'done') {
            return render([head('fas fa-check-circle', 'تم التسليم'), summary(d), el('p', 'mz-pay-text', 'اكتمل طلبك. شكراً لك.'), actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox)])]);
        }
        if (d.status === 'paid' || st === 'confirmed') {
            return render([head('fas fa-money-bill-wave', 'تم استلام الدفع'), summary(d), el('p', 'mz-pay-text', 'استلمنا قيمة طلبك، وسيصلك المنتج على واتساب.'), actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox)])]);
        }
        if (st === 'expired') {
            return render([head('fas fa-hourglass-end', 'انتهت مهلة الدفع'), summary(d),
                el('p', 'mz-pay-text', 'انتهت مهلة الدفع لهذا الطلب (24 ساعة). اطلب من جديد، وإن كنت قد دفعت فعلاً فتواصل معنا عبر واتساب.'),
                actions([btn('mz-pay-wa', 'fab fa-whatsapp', 'تواصل عبر واتساب', function () {
                    window.location.href = 'https://wa.me/' + PAGE_WA + '?text=' + encodeURIComponent('السلام عليكم، لدي سؤال عن طلبي رقم ' + d.ref + ' (' + (d.productName || '') + ').');
                }), btn('mz-pay-later', '', 'إغلاق', closeBox)])]);
        }
        if (st === 'verifying') {
            return render([head('fas fa-hourglass-half', 'دفعك قيد التحقق'), summary(d),
                el('p', 'mz-pay-text', 'استلمنا إشعار دفعك، والمندوب يتحقق منه الآن. إن لم ترسل صورة الدفع بعد، فأرسلها عبر واتساب.'),
                actions([btn('mz-pay-main mz-pay-wa', 'fab fa-whatsapp', 'أرسل الصورة عبر واتساب', function () {
                    window.location.href = 'https://wa.me/' + PAGE_WA + '?text=' + encodeURIComponent('السلام عليكم، أرسل صورة دفع طلبي رقم ' + d.ref + '.\n📎 مرفق صورة الدفع.');
                }), btn('mz-pay-later', '', 'إغلاق', closeBox)])]);
        }
        if (st === 'rejected') {
            return render([head('fas fa-exclamation-triangle', 'تعذّر تأكيد الدفع'), summary(d), amount(d),
                el('p', 'mz-pay-text mz-pay-reject', 'السبب: ' + ((d.pay && d.pay.rejectText) || 'لم يتأكد الدفع')),
                el('p', 'mz-pay-hint', 'إن كنت قد دفعت، فاضغط «دفعت» مرة أخرى وأرسل صورة واضحة، أو تواصل معنا عبر واتساب.'),
                actions([btn('mz-pay-main', 'fas fa-redo', 'دفعت', function () { viewPaidForm(d); }), btn('mz-pay-later', '', 'عرض أرقام الدفع', function () { viewPay(d); })])]);
        }
        viewPay(d);
    }

    // ------------------------------------------------------------------ الواجهة العامة

    /**
     * يفتح صندوق الدفع لطلب.
     * opts.onFallback: المفتاح مطفي أو الخدمة غير منشورة → الطريقة القديمة (واتساب برسالة الطلب).
     * opts.onClose: عند الإغلاق (مثلاً تحديث «طلباتي»).
     */
    function open(ref, opts) {
        opts = opts || {};
        var fn = callable('orderPayInfo');
        if (!fn) { if (opts.onFallback) opts.onFallback(); return; }
        current = { ref: ref, opts: opts };
        viewLoading();
        var mine = current;
        fn({ ref: ref }).then(function (res) {
            if (current !== mine) return;
            var d = (res && res.data) || {};
            if (!d.available) return viewUnavailable(d);
            viewState(d);
        }).catch(function (err) {
            if (current !== mine) return;
            var c = code(err), m = String((err && err.message) || '');
            if ((c === 'failed-precondition' && m === 'paybox-off') || c === 'not-found' && m !== 'no-order') {
                var f = opts.onFallback;
                closeBox();
                if (f) f();
                return;
            }
            if (c === 'not-found') {
                render([head('fas fa-search', 'الطلب غير موجود'), el('p', 'mz-pay-text', 'لم نجد هذا الطلب في حسابك.'), actions([btn('mz-pay-main', '', 'إغلاق', closeBox)])]);
                return;
            }
            viewError(function () { open(ref, opts); });
        });
    }

    window.mzPayBox = { open: open, close: closeBox };
})();
