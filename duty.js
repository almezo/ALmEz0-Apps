/*
 * زر «تسجيل دخول الخدمة» للمناديب (فوق الزر الأصفر للمبيعات) — functions/payments.js (staffDuty).
 * أخضر = أنت في الخدمة، رمادي = لا. الضغط: الرقم السري (4 أرقام) ← «بدء الخدمة» / «إيقاف الخدمة».
 * أكثر من مندوب في الخدمة في الوقت نفسه (طلب المالك 2026-12-25): كلهم يبيعون، وتظهر أرقامهم كلها للعملاء.
 * يغيّر المندوب رقمه في ليبيانا أو المدار من النافذة نفسها برقمه السري (staffSetNumber، بدل «إيقاف لليوم»).
 * يُحمَّل من ui.js لحسابات المناديب فقط. ES5.
 */
(function () {
    'use strict';
    var state = { status: null, duty: null, unsub: null, btn: null, uid: '', view: '' };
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
    function others(list) { return list.filter(function (x) { return x.uid !== state.uid; }); }
    function names(list) { return list.map(function (x) { return x.name; }).join(' و'); }

    // ------------------------------------------------------------------ الزر العائم

    function labelText(list) {
        var rest = others(list);
        if (!list.length) return 'لا أحد في الخدمة';
        if (!has(list, state.uid)) return 'في الخدمة: ' + (rest.length > 2 ? rest.length + ' مناديب' : names(rest));
        if (!rest.length) return 'أنت في الخدمة';
        return 'أنت و' + (rest.length === 1 ? rest[0].name : rest.length === 2 ? 'مندوبان' : rest.length + ' مناديب') + ' في الخدمة';
    }

    function paint() {
        var b = state.btn;
        if (!b) return;
        var list = onList(state.duty);
        var mine = has(list, state.uid);
        b.classList.toggle('duty-on', mine);
        b.classList.toggle('duty-other', !!list.length && !mine);
        b.querySelector('.duty-fab-label').textContent = labelText(list);
        b.title = (mine ? 'أنت في الخدمة الآن — اضغط للإيقاف' : 'تسجيل دخول الخدمة') + (list.length ? ' (في الخدمة: ' + names(list) + ')' : '');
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
                refreshBox();
            }, function () { state.unsub = null; state.duty = null; });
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
            state.status = st; state.statusAt = Date.now();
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
        if (m === 'not-in-list') return 'اسمك غير موجود في قائمة المناوبة. تواصل مع المدير.';
        if (c === 'permission-denied') return 'هذه العملية للمناديب فقط.';
        return 'تعذّر الاتصال. تأكد من الإنترنت وأعد المحاولة.';
    }

    function openBox() {
        state.view = 'main';
        render([el('div', 'mz-pay-loading', 'جاري التحميل...')]);
        refreshBox();
    }

    function refreshBox() {
        state.view = 'main';
        call('staffDuty', { action: 'status' }).then(function (st) {
            state.status = st; state.statusAt = Date.now();
            if (state.view === 'main') viewMain(st);
        }).catch(function (e) {
            if (state.view !== 'main') return;
            render([head('fas fa-wifi', 'تعذّر الاتصال'), el('p', 'mz-pay-text', pinError(e)), actions([btn('mz-pay-main', 'fas fa-redo', 'أعد المحاولة', openBox)])]);
        });
    }

    function viewMain(st) {
        state.view = 'main';
        var list = st.onList || (st.onDuty ? [st.onDuty] : []);
        var mine = has(list, state.uid);
        var rest = others(list);
        var nodes = [head('fas fa-user-clock', 'تسجيل دخول الخدمة')];
        var now = el('div', 'mz-pay-summary');
        var addRow = function (a, b) {
            var row = el('div', 'mz-pay-row');
            row.appendChild(el('span', '', a));
            row.appendChild(el('strong', '', b));
            now.appendChild(row);
        };
        if (!list.length) addRow('في الخدمة الآن', 'لا أحد');
        else {
            now.appendChild(el('div', 'mz-pay-hint', list.length > 1 ? 'في الخدمة الآن (' + list.length + '):' : 'في الخدمة الآن:'));
            list.forEach(function (x) { addRow(x.uid === state.uid ? 'أنت' : x.name, 'منذ ' + hhmm(x.since)); });
        }
        if (!st.inHours) now.appendChild(el('div', 'mz-pay-hint', '🌙 نحن الآن خارج ساعات العمل (يُفتح البيع إذا بدأ أحدٌ الخدمة).'));
        nodes.push(now);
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

        // أرقامي: يغيّرها المندوب بنفسه (طلب المالك 2026-12-25). بلا رقم سري: تُعرض فقط
        var nums = st.myNumbers;
        if (nums) {
            var box = el('div', 'duty-numbers');
            box.appendChild(el('div', 'mz-pay-label', 'أرقامي التي يحوّل إليها العملاء:'));
            Object.keys(NETS).forEach(function (net) {
                var mineNums = nums[net] || [];
                if (!mineNums.length) {
                    var none = el('div', 'duty-number is-off');
                    none.appendChild(el('span', '', NETS[net].label + ' — لا يوجد رقم'));
                    if (st.hasPin) none.appendChild(btn('mz-pay-copy', 'fas fa-plus', 'إضافة', function () { viewNumber(st, net, ''); }));
                    box.appendChild(none);
                }
                mineNums.forEach(function (x) {
                    var r = el('div', 'duty-number' + (x.off ? ' is-off' : ''));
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
        var when = onDuty ? ' يظهر للعملاء الآن.' : ' يظهر للعملاء عندما تبدأ الخدمة.';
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
            state.status = st; state.statusAt = Date.now();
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
