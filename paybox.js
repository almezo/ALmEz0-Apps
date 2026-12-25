/*
 * صندوق «ادفع الآن» (الدفع اليدوي — functions/payments.js).
 * بعد تسجيل الطلب: المبلغ وأرقام الدفع (أرقام كل من في الخدمة لليبيانا والمدار، أو رقم المدير لسداد ووان باي ولي باي
 * وUSDT)، ثم «دفعت» → الطلب «قيد التحقق» ويتنبّه المندوب فوراً، ثم واتساب الصفحة برسالة جاهزة ليرفق
 * العميل صورة التحويل أو الكروت أو الإيصال.
 * مهلة الدفع 5 دقائق (d.payBy، طلب المالك 2026-12-25): عدّاد في الصندوق، ثم يحذف السيرفر الطلب الذي لم يُدفع.
 * المفتاح مطفي أو الدالة غير منشورة → onFallback (الطريقة القديمة كما هي).
 * ES5 فقط: يعمل على متصفحات الشاشات القديمة.
 */
(function () {
    'use strict';
    var PAGE_WA = '218945772649'; // واتساب الصفحة الرسمي (نفس ADMIN في whatsapp.js)
    /** رابط واتساب برسالة جاهزة، بعد تعديلات المدير على سطورها (الاستوديو ← النصوص) */
    function waText(msg) { return typeof window.mzTextLines === 'function' ? window.mzTextLines(msg) : msg; }
    function waLink(msg) { return 'https://wa.me/' + PAGE_WA + '?text=' + encodeURIComponent(waText(msg)); }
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
        if (d.priceNum !== null && d.priceNum !== undefined) return d.priceNum + (d.currency === 'USD' ? ' $' : ' د.ل');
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

    // ------------------------------------------------------------------ مهلة الدفع

    // العدّاد بساعة السيرفر (d.now) لأن ساعة بعض الأجهزة خاطئة. مهلة أطول من 5 دقائق (طلب كان ينتظر مندوباً،
    // أو اختار صاحبه الدفع عبر الواتساب) بلا عدّاد. السيرفر يحذف الطلب، وهنا العرض فقط.
    var PAY_MS = 5 * 60 * 1000;
    var tick = null;
    function leftMs(d) { return d.payBy ? d.payBy - (Date.now() + (d.skew || 0)) : Infinity; }
    function mmss(ms) {
        var s = Math.max(0, Math.ceil(ms / 1000));
        return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    }
    function stopTimer() { if (tick) { clearInterval(tick); tick = null; } }
    function timerLine(d) {
        if (leftMs(d) > PAY_MS + 5000) return null;
        var t = el('div', 'mz-pay-timer');
        t.setAttribute('role', 'timer');
        t.appendChild(el('i', 'fas fa-stopwatch'));
        t.appendChild(el('span', '', 'أكمل الدفع خلال'));
        var v = el('strong', '', mmss(leftMs(d)));
        v.setAttribute('dir', 'ltr');
        t.appendChild(v);
        t.appendChild(el('small', '', 'بعدها يُحذف الطلب تلقائياً.'));
        return t;
    }
    /** بعد render: يحدّث العدّاد كل ثانية، وعند الصفر يعرض «انتهت مهلة الدفع» */
    function startTimer(d) {
        var line = body().querySelector('.mz-pay-timer');
        if (!line) return;
        var v = line.querySelector('strong');
        var step = function () {
            var left = leftMs(d);
            if (left <= 0) { stopTimer(); viewLapsed(d); return; }
            v.textContent = mmss(left);
            line.classList.toggle('soon', left <= 60000);
        };
        step();
        if (leftMs(d) > 0) tick = setInterval(step, 1000);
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
        stopTimer();
        var c = current;
        current = null;
        if (c && c.opts && typeof c.opts.onClose === 'function') { try { c.opts.onClose(); } catch (e) { } }
    }
    function render(nodes) {
        stopTimer();
        var b = body();
        b.textContent = '';
        nodes.forEach(function (n) { if (n) b.appendChild(n); });
        show();
        setTimeout(function () {
            var f = b.querySelector('input, button.mz-pay-main, button');
            if (f) { try { f.focus(); } catch (e) { } }
        }, 60);
    }
    function head(icon, title, back) {
        var h = el('h3', 'mz-pay-title' + (back ? ' has-back' : ''));
        if (back) h.appendChild(backBtn());
        h.appendChild(el('i', icon));
        h.appendChild(document.createTextNode(' ' + title));
        return h;
    }
    // زر الرجوع (طلب المالك 2026-12-25): بعد الطلب مباشرة يرجع لنافذة «إتمام الطلب» لاختيار طريقة أخرى
    // (opts.onBack في whatsapp.js يلغي الطلب غير المدفوع)، ومن السلة يرجع إلى السلة نفسها
    function backBtn() {
        var b = el('button', 'mz-pay-back');
        b.type = 'button';
        b.title = 'رجوع';
        b.setAttribute('aria-label', 'رجوع');
        b.appendChild(el('i', 'fas fa-arrow-right'));
        b.addEventListener('click', function (e) {
            e.preventDefault();
            var c = current;
            var f = c && c.opts && typeof c.opts.onBack === 'function' ? c.opts.onBack : null;
            var ref = c ? c.ref : '';
            closeBox();
            if (f) f(ref);
        });
        return b;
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
        var v = el('strong', '', priceText(d));
        if (d.currency === 'USD') v.setAttribute('dir', 'ltr');   // «8 $» كما يُكتب الدولار
        a.appendChild(v);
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
        r.appendChild(btn('mz-pay-copy', 'fas fa-copy', 'نسخ', function () { copy(number, hint === 'addr' ? 'تم نسخ العنوان' : 'تم نسخ الرقم'); }));
        if (hint === 'addr') { r.className += ' mz-pay-addr'; var sm = t.querySelector('small'); if (sm) sm.remove(); }
        return r;
    }
    // أرقام الرصيد في الطلب: [{ net, number, name }]. أكثر من مندوب في الخدمة = أرقامهم كلها (طلب المالك 2026-12-25).
    // خادم قديم بلا list: رقم واحد لكل شبكة.
    function payNumbers(p) {
        if (p.list && p.list.length) return p.list;
        var out = [];
        if (p.libyana) out.push({ net: 'libyana', number: p.libyana, name: p.name || '' });
        if (p.madar) out.push({ net: 'madar', number: p.madar, name: p.name || '' });
        return out;
    }
    /** أسماء المناديب تظهر بجانب الأرقام فقط إن كانت لأكثر من مندوب */
    function severalOwners(list) {
        return list.some(function (x) { return x.name !== list[0].name; });
    }
    // طرق المدير (طلب المالك 2026-12-25): سداد برقم المدار، وان باي برقم الحساب، لي باي برقم حساب لي باي،
    // USDT بمعرّف باينانس أو بعنوان المحفظة (BEP20 / TRC20)
    var MANAGER_LABEL = { sadad: 'رقم المدار (سداد)', onepay: 'رقم الحساب (وان باي)', lypay: 'رقم حساب لي باي' };
    // الحساب الذي يحوّل إليه العميل في وان باي ولي باي (طلب المالك 2026-12-25): الاسم والمصرف يظهران دائماً ليتأكد
    // منهما قبل التحويل. القيم من إعدادات المدير، وهذه إن لم يرسلها السيرفر (نفس DEFAULT_BANK في payments.js)
    var BANK = { holder: 'ابراهيم المزوغي', bank: 'مصرف الصحاري' };
    var SENDER_ASK = {
        sadad: { label: 'رقم المدار الذي دفعت منه:', ph: 'مثال: 0912345678', type: 'tel', bad: 'اكتب رقم المدار الذي دفعت منه بشكل صحيح (مثال: 0912345678).' },
        onepay: { label: 'رقم حسابك في وان باي الذي حوّلت منه:', ph: 'رقم الحساب', type: 'text', bad: 'اكتب رقم الحساب الذي حوّلت منه بشكل صحيح.' },
        lypay: { label: 'رقم حسابك في لي باي الذي حوّلت منه:', ph: 'رقم حساب لي باي', type: 'text', bad: 'اكتب رقم حساب لي باي الذي حوّلت منه بشكل صحيح.' }
    };
    var USDT_NETS = [
        { value: 'binance', label: 'Binance Pay (معرّف باينانس)', short: 'Binance Pay', ask: 'معرّف باينانس الخاص بك (Binance ID):', ph: 'مثال: 123456789' },
        { value: 'bep20', label: 'BNB (BEP20)', short: 'BNB (BEP20)', ask: 'عنوان محفظتك التي أرسلت منها:', ph: '0x...' },
        { value: 'trc20', label: 'TRX (TRC20)', short: 'TRX (TRC20)', ask: 'عنوان محفظتك التي أرسلت منها:', ph: 'T...' }
    ];
    function latinNum(v) { return String(v || '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }); }
    function senderOk(method, v) {
        var x = latinNum(v).replace(/\s+/g, '');
        if (method === 'sadad') return /^(\+?218|00218|0)?9\d{8}$/.test(x.replace(/[\-()]/g, ''));
        if (method === 'usdt') return /^[A-Za-z0-9]{4,64}$/.test(x);
        return /^[A-Za-z0-9\-]{4,34}$/.test(x);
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
            el('p', 'mz-pay-text', 'تأكد من اتصال الإنترنت ثم أعد المحاولة. طلبك مسجّل، وتجده في زر السلة 🛒 أسفل الشاشة.'),
            actions([
                btn('mz-pay-main', 'fas fa-redo', 'أعد المحاولة', retry),
                c && c.opts && c.opts.onFallback ? btn('mz-pay-wa', 'fab fa-whatsapp', 'تواصل عبر الواتساب', function () { var f = c.opts.onFallback; closeBox(); f(); }) : null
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
            msg = d.hours && d.hours.start
                ? 'نحن الآن خارج أوقات العمل (من ' + d.hours.start + ' حتى ' + d.hours.end + '). سُجّل طلبك، وسيتم الرد عليك أول ما يتوفر مندوب، ويصلك إشعار بذلك.'
                : 'نحن الآن خارج أوقات العمل. سُجّل طلبك، وسيتم الرد عليك أول ما يتوفر مندوب، ويصلك إشعار بذلك.';
        } else if (d.reason === 'no-staff') {
            msg = 'لا يوجد مندوب متاح الآن. سُجّل طلبك، وسيتم الرد عليك أول ما يتوفر مندوب، ويصلك إشعار بذلك.';
        } else if (d.reason === 'cancelled') {
            msg = 'هذا الطلب ملغى. إن كان هناك خطأ فتواصل معنا.';
        } else {
            msg = 'تعذّر عرض رقم الدفع الآن. سُجّل طلبك، وسيتواصل معك فريقنا قريباً.';
        }
        render([
            head(d.reason === 'closed' ? 'fas fa-moon' : 'fas fa-user-clock', d.reason === 'cancelled' ? 'طلب ملغى' : 'سُجّل طلبك', d.reason !== 'cancelled'),
            summary(d),
            el('p', 'mz-pay-text', msg),
            el('p', 'mz-pay-hint', d.reason === 'cancelled' ? 'تجد كل طلباتك في زر السلة 🛒 أسفل الشاشة.' : 'يبقى طلبك محفوظاً 24 ساعة، وتُكمل دفعه لاحقاً من زر السلة 🛒 أسفل الشاشة.'),
            actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox)])
        ]);
    }

    function section(icon, title) {
        var sec = el('div', 'mz-pay-section');
        var h = el('div', 'mz-pay-section-title');
        h.appendChild(el('i', icon));
        h.appendChild(document.createTextNode(' ' + title));
        sec.appendChild(h);
        return sec;
    }
    /**
     * اختار العميل الدفع عبر الواتساب: رقم الطلب في رسالته، فيبقى الطلب يوماً بدل 5 دقائق ليجده المندوب به
     * (holdForWa في payments.js). go تُنادى مرة واحدة: بعد رد السيرفر، أو بعد 3 ثوانٍ إن كان الإنترنت ضعيفاً.
     */
    function holdForWa(ref, go) {
        var went = false;
        var once = function () { if (!went) { went = true; go(); } };
        var fn = callable('orderPayInfo');
        if (!fn) { once(); return; }
        setTimeout(once, 3000);
        fn({ ref: ref, wa: true }).then(once, once);
    }
    // العميل يريد أن يكلّمنا ليدفع: واتساب الصفحة برسالة فيها رقم الطلب
    function talkWa(d, b) {
        var link = waLink(
            'السلام عليكم ورحمة الله وبركاته،\n' +
            'أريد إتمام دفع طلبي عبر الواتساب:\n' +
            '● رقم الطلب: ' + d.ref + '\n' +
            '● المنتج: ' + (d.productName || '') + (d.duration ? ' — ' + durText(d) : '') + '\n' +
            '● المبلغ: ' + priceText(d));
        if (!d.payBy) { window.location.href = link; return; }
        if (b) b.disabled = true;
        holdForWa(d.ref, function () {
            // يعود من الواتساب إلى الصندوق نفسه: بلا عدّاد، فطلبه لن يُحذف بعد 5 دقائق
            d.payBy = 0;
            stopTimer();
            var line = body().querySelector('.mz-pay-timer');
            if (line && line.parentNode) line.parentNode.removeChild(line);
            if (b) b.disabled = false;
            window.location.href = link;
        });
    }
    function footer(d) {
        var wa = btn('mz-pay-wa', 'fab fa-whatsapp', 'الدفع عبر الواتساب', function () { talkWa(d, wa); });
        return actions([
            wa,
            btn('mz-pay-later', 'fas fa-shopping-cart', 'متابعة التسوّق', function () {
                toast(leftMs(d) <= PAY_MS + 5000 ? '🛒 طلبك في السلة أسفل الشاشة. أكمل دفعه خلال ' + mmss(leftMs(d)) + ' دقيقة، وإلا حُذف تلقائياً.'
                    : '🛒 طلبك محفوظ في السلة أسفل الشاشة، ويمكنك دفعه لاحقاً.', 'info');
                closeBox();
            })
        ]);
    }

    /** لم يُدفع خلال المهلة: حُذف الطلب. من دفع فعلاً وتأخر في الضغط يعيده بـ«دفعت بالفعل» (السيرفر يحفظه يوماً) */
    function viewLapsed(d) {
        var c = current;
        var again = c && c.opts && typeof c.opts.onBack === 'function' ? c.opts.onBack : null;
        render([
            head('fas fa-hourglass-end', 'انتهت مهلة الدفع'),
            summary(d),
            el('p', 'mz-pay-text', 'لم يُدفع هذا الطلب خلال ' + (d.held ? '24 ساعة' : '5 دقائق') + '، فحُذف تلقائياً.'),
            d.payTo ? el('p', 'mz-pay-hint', 'إن كنت قد دفعت فعلاً، فاضغط «دفعت بالفعل» ليعود طلبك ويتحقق المندوب من دفعك.') : null,
            actions([
                btn('mz-pay-main', again ? 'fas fa-redo' : 'fas fa-check', again ? 'اطلب من جديد' : 'حسناً', function () { closeBox(); if (again) again(d.ref); }),
                d.payTo ? btn('', 'fas fa-check-circle', 'دفعت بالفعل', function () { viewPaidForm(d); }) : null
            ])
        ]);
    }

    function viewPay(d) {
        if (leftMs(d) <= 0) return viewLapsed(d);
        var p = d.payTo || {};
        var nodes = [head('fas fa-wallet', 'ادفع الآن', true), summary(d), amount(d), timerLine(d)];
        if (p.kind === 'manager') {
            var sec = section(d.method === 'usdt' ? 'fas fa-coins' : 'fas fa-university', 'ادفع عبر «' + (d.methodLabel || '') + '» إلى:');
            if (d.method === 'usdt') {
                // USDT: معرّف باينانس، أو أحد عنواني المحفظة (الشبكة لازم تطابق)
                if (p.number) sec.appendChild(numberRow('معرّف باينانس (Binance Pay ID)', p.number));
                if (p.bep20) sec.appendChild(numberRow('عنوان المحفظة — شبكة BNB (BEP20)', p.bep20, 'addr'));
                if (p.trc20) sec.appendChild(numberRow('عنوان المحفظة — شبكة TRX (TRC20)', p.trc20, 'addr'));
                sec.appendChild(el('p', 'mz-pay-hint', 'أرسل المبلغ بعملة USDT فقط، وتأكد أن الشبكة التي تختارها في محفظتك هي نفس شبكة العنوان، وإلا ضاع المبلغ.'));
            } else {
                sec.appendChild(numberRow(MANAGER_LABEL[d.method] || d.methodLabel || 'رقم الدفع', p.number));
            }
            // تحويل مصرفي (وان باي / لي باي): اسم الحساب والمصرف
            if (d.method === 'onepay' || d.method === 'lypay') {
                var info = el('div', 'mz-pay-summary mz-pay-bank');
                [['اسم الحساب', p.holder || BANK.holder], ['المصرف', p.bank || BANK.bank]].forEach(function (x) {
                    var r = el('div', 'mz-pay-row');
                    r.appendChild(el('span', '', x[0]));
                    r.appendChild(el('strong', '', x[1]));
                    info.appendChild(r);
                });
                sec.appendChild(info);
                sec.appendChild(el('p', 'mz-pay-hint', 'قبل تأكيد التحويل، تأكد أن اسم الحساب والمصرف في تطبيقك مطابقان لما هنا.'));
            }
            if (d.method !== 'usdt') sec.appendChild(el('p', 'mz-pay-hint', 'إن أمكن، اكتب رقم الطلب ' + d.ref + ' في ملاحظة التحويل.'));
            sec.appendChild(actions([btn('mz-pay-main', 'fas fa-check-circle', 'دفعت', function () { viewPaidForm(d); })]));
            nodes.push(sec);
        } else {
            // تحويل رصيد: إلى أحد أرقام من في الخدمة
            var rows = payNumbers(p);
            if (rows.length) {
                var tr = section('fas fa-exchange-alt', 'تحويل رصيد');
                var named = severalOwners(rows);
                tr.appendChild(el('p', 'mz-pay-text', rows.length === 1 ? 'حوّل الرصيد إلى الرقم:' : rows.length === 2 ? 'حوّل الرصيد إلى أحد الرقمين:' : 'حوّل الرصيد إلى رقم واحد من هذه الأرقام:'));
                rows.forEach(function (x) { tr.appendChild(numberRow(NETS[x.net] + (named && x.name ? ' — ' + x.name : ''), x.number)); });
                tr.appendChild(actions([btn('mz-pay-main', 'fas fa-check-circle', 'حوّلت الرصيد', function () { viewPaidForm(d); })]));
                nodes.push(tr);
            }
            // الكروت: صورها لواتساب الصفحة
            var cs = section('fas fa-sim-card', 'الدفع بالكروت');
            cs.appendChild(el('p', 'mz-pay-text', 'صوّر الكروت بحيث تظهر الأرقام بوضوح، وأرسل الصورة إلى واتساب الصفحة.'));
            cs.appendChild(actions([btn('mz-pay-main mz-pay-wa', 'fab fa-whatsapp', 'أرسل الكروت عبر الواتساب', function () { viewCardsForm(d); })]));
            nodes.push(cs);
        }
        nodes.push(footer(d));
        render(nodes);
        startTimer(d);
    }

    function choice(name, options, selected, cls) {
        var wrap = el('div', 'mz-pay-choice' + (cls ? ' ' + cls : ''));
        options.forEach(function (o) {
            var lab = el('label', 'mz-pay-choice-item');
            var inp = document.createElement('input');
            inp.type = 'radio'; inp.name = name; inp.value = o.value;
            if (o.value === selected) inp.checked = true;
            lab.appendChild(inp);
            lab.appendChild(el('span', '', o.label));
            if (o.number) { var num = el('b', '', o.number); num.setAttribute('dir', 'ltr'); lab.appendChild(num); }
            if (o.note) lab.appendChild(el('small', '', o.note));
            wrap.appendChild(lab);
        });
        return wrap;
    }
    function picked(root, name) {
        var x = root.querySelector('input[name="' + name + '"]:checked');
        return x ? x.value : '';
    }

    /** يرسل «دفعت» للسيرفر ثم الخطوة الأخيرة (واتساب الصفحة) */
    function markPaid(d, payload, info, send, fail) {
        var fn = callable('orderMarkPaid');
        if (!fn) return fail('تعذّر الاتصال. حدّث الصفحة وأعد المحاولة.');
        send.disabled = true;
        fn(payload).then(function () {
            d.payBy = 0;
            logPaid(d);
            viewLastStep(d, info);
        }).catch(function (err) {
            send.disabled = false;
            var c = code(err), m = String((err && err.message) || '');
            if (c === 'already-exists' && m === 'txn-used') return fail('رقم العملية هذا مستعمل في طلب آخر. تأكد منه.');
            if (c === 'invalid-argument' && m === 'bad-sender') return fail(d.method === 'usdt' ? 'اكتب معرّف باينانس أو عنوان محفظتك بشكل صحيح.' : 'اكتب الرقم الذي دفعت منه بشكل صحيح.');
            if (c === 'invalid-argument' && m === 'bad-kind') return fail('اختر الطريقة التي أرسلت بها.');
            if (c === 'invalid-argument' && m === 'bad-net') return fail('تغيّرت الأرقام. أغلق النافذة وافتح طلبك من زر السلة 🛒 أسفل الشاشة، ثم اختر الرقم الذي حوّلت إليه.');
            if (c === 'invalid-argument' && m === 'bad-txn') return fail('رقم العملية غير صحيح. اكتبه كما في الإيصال، أو اتركه فارغاً.');
            if (c === 'resource-exhausted') return fail('تجاوزت عدد المحاولات لهذا الطلب. تواصل معنا عبر الواتساب.');
            if (c === 'not-found') return fail('لم نجد هذا الطلب، فقد انتهت مهلته. تواصل معنا عبر الواتساب وأرسل صورة الدفع.');
            if (c === 'failed-precondition') return fail('حالة الطلب تغيّرت. أغلق النافذة واضغط زر السلة 🛒 أسفل الشاشة لترى حالته.');
            fail('تعذّر الإرسال. تأكد من اتصال الإنترنت وأعد المحاولة.');
        });
    }
    /** حركة العميل في سجل النشاط: عند «دفعت» لا عند الطلب (طلب لم يُدفع لا يُسجَّل، طلب المالك 2026-12-25) */
    function logPaid(d) {
        if (typeof logActivity !== 'function') return;
        try {
            logActivity({
                action: 'order_confirmed_paybox', category: 'order', severity: 'success',
                title: 'تأكيد دفع طلب: ' + (d.productName || '') + ' — ' + d.ref,
                details: { ref: d.ref, product: d.productName || '', duration: d.duration || '', price: d.priceNum === undefined ? null : d.priceNum, paymentMethod: d.methodLabel || '' }
            });
        } catch (e) { }
    }
    function errLine() { var e = el('p', 'mz-pay-error'); e.style.display = 'none'; return e; }

    // «حوّلت الرصيد» (أو «دفعت» في طرق المدير)
    function viewPaidForm(d) {
        var p = d.payTo || {};
        var nodes = [head('fas fa-receipt', 'تأكيد الدفع'), summary(d)];
        var form = el('div', 'mz-pay-form');
        var senderInp = null, txnInp = null;
        // أرقام من في الخدمة الآن، ثم أرقام ظهرت له قبل ذلك وخرج أصحابها (قد يكون حوّل إلى أحدها)
        var nowNumbers = p.kind === 'manager' ? [] : payNumbers(p);
        var numbers = nowNumbers.concat(p.kind === 'manager' ? [] : (p.old || []));
        if (p.kind !== 'manager') {
            var named = severalOwners(numbers);
            form.appendChild(el('label', 'mz-pay-label', 'إلى أي رقم حوّلت الرصيد؟'));
            form.appendChild(choice('mzPayTo', numbers.map(function (x, i) {
                var note = named ? [x.name] : [];
                if (i >= nowNumbers.length) note.push('ظهر لك سابقاً');
                return { value: String(i), label: NETS[x.net], number: x.number, note: note.join(' — ') };
            }), numbers.length === 1 ? '0' : '', 'numbers'));
            form.appendChild(el('label', 'mz-pay-label', 'رقمك الذي حوّلت منه:'));
            senderInp = document.createElement('input');
            senderInp.type = 'tel'; senderInp.inputMode = 'numeric'; senderInp.maxLength = 14;
            senderInp.placeholder = 'مثال: 0912345678'; senderInp.setAttribute('dir', 'ltr'); senderInp.className = 'mz-pay-input';
            form.appendChild(senderInp);
        } else {
            // طرق المدير: من أين دفعت (رقم المدار / رقم الحساب / معرّف باينانس أو عنوان المحفظة)
            var ask = SENDER_ASK[d.method];
            var senderLab = el('label', 'mz-pay-label', ask ? ask.label : '');
            if (d.method === 'usdt') {
                var nets2 = USDT_NETS.filter(function (n) { return n.value === 'binance' ? !!p.number : !!p[n.value]; });
                form.appendChild(el('label', 'mz-pay-label', 'أرسلت عبر:'));
                var ch = choice('mzPayUsdt', nets2, nets2.length === 1 ? nets2[0].value : '');
                form.appendChild(ch);
                var syncAsk = function () {
                    var v = picked(form, 'mzPayUsdt');
                    var n = USDT_NETS.filter(function (x) { return x.value === v; })[0] || USDT_NETS[0];
                    senderLab.textContent = v ? n.ask : 'معرّف باينانس أو عنوان محفظتك التي أرسلت منها:';
                    if (senderInp) senderInp.placeholder = n.ph;
                };
                ch.addEventListener('change', syncAsk);
                setTimeout(syncAsk, 0);
            }
            form.appendChild(senderLab);
            senderInp = document.createElement('input');
            senderInp.type = ask ? ask.type : 'text';
            if (d.method === 'sadad') senderInp.inputMode = 'numeric';
            senderInp.maxLength = d.method === 'usdt' ? 64 : 34;
            senderInp.placeholder = ask ? ask.ph : '';
            senderInp.setAttribute('dir', 'ltr'); senderInp.className = 'mz-pay-input';
            senderInp.autocomplete = 'off';
            form.appendChild(senderInp);
            form.appendChild(el('label', 'mz-pay-label', d.method === 'usdt' ? 'رقم العملية TxID (اختياري):' : 'رقم العملية (اختياري):'));
            txnInp = document.createElement('input');
            txnInp.type = 'text'; txnInp.maxLength = 100; txnInp.setAttribute('dir', 'ltr'); txnInp.className = 'mz-pay-input';
            txnInp.placeholder = 'من إيصال التحويل';
            form.appendChild(txnInp);
        }
        nodes.push(form);
        var errBox = errLine();
        nodes.push(errBox);
        var send = btn('mz-pay-main', 'fas fa-paper-plane', 'تأكيد', null);
        send.addEventListener('click', function () {
            var payload = { ref: d.ref };
            var info = { net: '', kind: '', sender: '', txn: '' };
            var fail = function (m) { errBox.textContent = m; errBox.style.display = ''; };
            errBox.style.display = 'none';
            if (p.kind !== 'manager') {
                var to = numbers[Number(picked(form, 'mzPayTo') || -1)];
                info.kind = 'transfer';
                if (!to) return fail('اختر الرقم الذي حوّلت إليه.');
                info.net = to.net; info.to = to.number; info.toName = severalOwners(numbers) ? to.name : '';
                info.sender = String(senderInp.value || '').trim();
                if (!/^(\+?218|0)?9\d{8}$/.test(info.sender.replace(/[\s\-]/g, '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }))) {
                    return fail('اكتب الرقم الذي حوّلت منه بشكل صحيح (مثال: 0912345678).');
                }
                payload.net = info.net; payload.kind = 'transfer'; payload.sender = info.sender; payload.to = info.to;
            } else {
                if (d.method === 'usdt') {
                    info.kind = picked(form, 'mzPayUsdt');
                    if (!info.kind) return fail('اختر الطريقة التي أرسلت بها (Binance Pay أو BEP20 أو TRC20).');
                    payload.kind = info.kind;
                }
                info.sender = String(senderInp.value || '').trim();
                if (!senderOk(d.method, info.sender)) {
                    return fail(SENDER_ASK[d.method] ? SENDER_ASK[d.method].bad : 'اكتب معرّف باينانس أو عنوان محفظتك بشكل صحيح.');
                }
                payload.sender = info.sender;
                info.txn = String(txnInp.value || '').trim();
                payload.txn = info.txn;
            }
            markPaid(d, payload, info, send, fail);
        });
        nodes.push(actions([send, btn('mz-pay-later', 'fas fa-arrow-right', 'رجوع', function () { viewPay(d); })]));
        render(nodes);
    }

    // «أرسل الكروت عبر الواتساب»: نوع الكروت فقط، ثم واتساب الصفحة لإرسال صورتها
    function viewCardsForm(d) {
        var nodes = [head('fas fa-sim-card', 'الدفع بالكروت'), summary(d), amount(d)];
        var form = el('div', 'mz-pay-form');
        form.appendChild(el('label', 'mz-pay-label', 'نوع الكروت:'));
        form.appendChild(choice('mzPayNet', [{ value: 'libyana', label: 'ليبيانا' }, { value: 'madar', label: 'المدار' }], ''));
        nodes.push(form);
        nodes.push(el('p', 'mz-pay-hint', 'تأكد أن مجموع الكروت يساوي المبلغ المطلوب بالضبط.'));
        var errBox = errLine();
        nodes.push(errBox);
        var send = btn('mz-pay-main mz-pay-wa', 'fab fa-whatsapp', 'متابعة إلى الواتساب', null);
        send.addEventListener('click', function () {
            var fail = function (m) { errBox.textContent = m; errBox.style.display = ''; };
            errBox.style.display = 'none';
            var net = picked(form, 'mzPayNet');
            if (!net) return fail('اختر نوع الكروت (ليبيانا أو المدار).');
            markPaid(d, { ref: d.ref, net: net, kind: 'cards' }, { net: net, kind: 'cards', sender: '', txn: '' }, send, fail);
        });
        nodes.push(actions([send, btn('mz-pay-later', 'fas fa-arrow-right', 'رجوع', function () { viewPay(d); })]));
        render(nodes);
    }

    function waMessage(d, info) {
        var what;
        if (d.payTo && d.payTo.kind === 'manager') {
            what = d.methodLabel || d.method;
            var un = USDT_NETS.filter(function (x) { return x.value === info.kind; })[0];
            if (d.method === 'usdt' && un) what += ' — ' + un.short;
        }
        else what = (info.kind === 'cards' ? 'كروت ' : 'تحويل رصيد ') + (NETS[info.net] || '');
        var proof = info.kind === 'cards' ? 'صورة الكروت' : (d.payTo && d.payTo.kind === 'manager' ? 'صورة الإيصال' : 'صورة التحويل');
        return 'السلام عليكم ورحمة الله وبركاته،\n' +
            'لقد دفعتُ قيمة طلبي:\n' +
            '● رقم الطلب: ' + d.ref + '\n' +
            '● المنتج: ' + (d.productName || '') + (d.duration ? ' — ' + durText(d) : '') + '\n' +
            '● طريقة الدفع: ' + what + '\n' +
            '● المبلغ: ' + priceText(d) + '\n' +
            (info.to ? '● حوّلتُ إلى الرقم: ' + info.to + (info.toName ? ' (' + info.toName + ')' : '') + '\n' : '') +
            (info.sender ? (d.payTo && d.payTo.kind === 'manager'
                ? '● ' + (d.method === 'usdt' ? (info.kind === 'binance' ? 'معرّف باينانس الخاص بي' : 'أرسلتُ من المحفظة') : (d.method === 'sadad' ? 'دفعتُ من رقم المدار' : 'حوّلتُ من الحساب')) + ': ' + info.sender + '\n'
                : '● حوّلتُ من الرقم: ' + info.sender + '\n') : '') +
            (info.txn ? '● رقم العملية: ' + info.txn + '\n' : '') +
            '● مرفق ' + proof + '.';
    }
    function proofName(d, info) {
        if (info.kind === 'cards') return 'صورة الكروت';
        return d.payTo && d.payTo.kind === 'manager' ? 'صورة الإيصال' : 'صورة التحويل';
    }

    function viewLastStep(d, info) {
        var msg = waText(waMessage(d, info));
        var link = 'https://wa.me/' + PAGE_WA + '?text=' + encodeURIComponent(msg);
        var big = el('p', 'mz-pay-proof');
        big.appendChild(document.createTextNode('أرفق '));
        big.appendChild(el('strong', '', proofName(d, info)));
        big.appendChild(document.createTextNode(' مع الرسالة ثم اضغط إرسال.'));
        render([
            head('fas fa-paperclip', 'خطوة أخيرة 📎'),
            el('p', 'mz-pay-text', 'سُجّل دفعك وطلبك الآن قيد التحقق. سيُفتح الواتساب برسالة جاهزة فيها تفاصيل طلبك.'),
            big,
            actions([
                btn('mz-pay-main mz-pay-wa', 'fab fa-whatsapp', 'افتح الواتساب', function () { window.location.href = link; }),
                btn('mz-pay-later', 'fas fa-copy', 'نسخ الرسالة', function () { copy(msg, 'تم نسخ الرسالة — الصقها في الواتساب'); })
            ]),
            el('p', 'mz-pay-hint', 'تابع حالة طلبك من زر السلة 🛒 أسفل الشاشة، ويصلك إشعار عند تأكيد الدفع.')
        ]);
    }

    /** زر «تواصل عبر الواتساب» لطلب انتهت مهلته أو لم نجده */
    function askWa(ref, product) {
        return btn('mz-pay-wa', 'fab fa-whatsapp', 'تواصل عبر الواتساب', function () {
            window.location.href = waLink('السلام عليكم ورحمة الله وبركاته،\n' +
                'لدي سؤال عن طلبي:\n' +
                '● رقم الطلب: ' + ref + '\n' +
                (product ? '● المنتج: ' + product + '\n' : '') +
                '● الحالة: انتهت مهلة الدفع');
        });
    }

    function viewState(d) {
        var st = (d.pay && d.pay.state) || 'none';
        if (d.status === 'done') {
            return render([head('fas fa-check-circle', 'تم التسليم'), summary(d), el('p', 'mz-pay-text', 'اكتمل طلبك. شكراً لك.'), actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox)])]);
        }
        if (d.status === 'paid' || st === 'confirmed') {
            return render([head('fas fa-money-bill-wave', 'تم استلام الدفع'), summary(d), el('p', 'mz-pay-text', 'استلمنا قيمة طلبك، وسيصلك المنتج على الواتساب.'), actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox)])]);
        }
        if (st === 'expired') {
            return render([head('fas fa-hourglass-end', 'انتهت مهلة الدفع'), summary(d),
                el('p', 'mz-pay-text', 'انتهت مهلة الدفع لهذا الطلب. اطلب من جديد، وإن كنت قد دفعت فعلاً فتواصل معنا عبر الواتساب.'),
                actions([askWa(d.ref, d.productName), btn('mz-pay-later', '', 'إغلاق', closeBox)])]);
        }
        if (st === 'verifying') {
            return render([head('fas fa-hourglass-half', 'دفعك قيد التحقق'), summary(d),
                el('p', 'mz-pay-text', 'استلمنا إشعار دفعك، والمندوب يتحقق منه الآن. إن لم ترسل صورة الدفع بعد، فأرسلها عبر الواتساب.'),
                actions([btn('mz-pay-main mz-pay-wa', 'fab fa-whatsapp', 'أرسل الصورة عبر الواتساب', function () {
                    window.location.href = waLink('السلام عليكم ورحمة الله وبركاته،\n' +
                        'أرسل صورة دفع طلبي:\n' +
                        '● رقم الطلب: ' + d.ref + '\n' +
                        '● المنتج: ' + (d.productName || '') + '\n' +
                        '● مرفق صورة الدفع.');
                }), btn('mz-pay-later', '', 'إغلاق', closeBox)])]);
        }
        if (st === 'rejected') {
            return render([head('fas fa-exclamation-triangle', 'تعذّر تأكيد الدفع'), summary(d), amount(d),
                el('p', 'mz-pay-text mz-pay-reject', 'السبب: ' + ((d.pay && d.pay.rejectText) || 'لم يتأكد الدفع')),
                el('p', 'mz-pay-hint', 'إن كنت قد دفعت، فأعد الإرسال وأرفق صورة واضحة، أو تواصل معنا عبر الواتساب.'),
                actions([btn('mz-pay-main', 'fas fa-redo', 'أعد الدفع', function () { viewPay(d); }), btn('mz-pay-wa', 'fab fa-whatsapp', 'تواصل عبر الواتساب', function () { talkWa(d); })])]);
        }
        viewPay(d);
    }

    // ------------------------------------------------------------------ الواجهة العامة

    /**
     * يفتح صندوق الدفع لطلب.
     * opts.onFallback: المفتاح مطفي أو الخدمة غير منشورة → الطريقة القديمة (واتساب برسالة الطلب).
     * opts.onClose: عند الإغلاق (مثلاً تحديث «طلباتي»).
     * opts.onBack(ref): زر الرجوع (بدونه يُغلق الصندوق فيظهر ما تحته، مثل السلة).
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
            d.skew = d.now ? d.now - Date.now() : 0;
            if (d.lapsed) return viewLapsed(d);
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
                render([head('fas fa-search', 'الطلب غير موجود'),
                    el('p', 'mz-pay-text', 'لم نجد هذا الطلب في حسابك. الطلب الذي لا يُدفع خلال 5 دقائق يُحذف تلقائياً.'),
                    el('p', 'mz-pay-hint', 'إن كنت قد دفعت فعلاً، فتواصل معنا عبر الواتساب وأرسل صورة الدفع.'),
                    actions([btn('mz-pay-main', 'fas fa-check', 'حسناً', closeBox), askWa(ref, '')])]);
                return;
            }
            viewError(function () { open(ref, opts); });
        });
    }

    // holdForWa: السلة تستعمله لزر «الدفع عبر الواتساب» نفسه (ui.js)
    window.mzPayBox = { open: open, close: closeBox, holdForWa: holdForWa, mmss: mmss };
})();
