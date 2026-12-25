/**
 * اختيار الفترة (MzDates): سجل المبيعات في صفحة المناديب ولوحة المدير، ومبيعات الشركات، وفواتير المشتريات.
 * طلب المالك 2026-12-25 بدل خانتي «من» و«إلى» (مكتبة flatpickr من الإنترنت): فترة جاهزة بضغطة واحدة تظهر
 * نتيجتها فوراً، وسهمان للفترة السابقة والتالية، وتقويم عربي يبدأ من السبت لأي فترة أخرى.
 *
 *   var dates = MzDates.attach('historyPeriod', { value: 'week', onChange: function (r) { … } });
 *   dates.get()  ← { start, end: 'YYYY-MM-DD', from, to: Date (أول اليوم وآخره), preset: 'week' أو '' لفترة أخرى }
 *   presets: الفترات الجاهزة وترتيبها، ومنها 'all' = بلا فترة (allLabel و allText)، و from و to فيها null
 *   single: يوم واحد بدل فترة (سجل الحركات في غرفة المراقبة)، و monthsBack: كم شهراً يُفتح في التقويم
 *
 * كود بسيط (ES5): صفحة المناديب تُفتح من هواتف قديمة. التنسيق في style.css (.mzd-*).
 */
(function () {
    'use strict';

    var LABELS = { today: 'اليوم', yesterday: 'أمس', week: 'هذا الأسبوع', lastweek: 'الأسبوع الماضي', month: 'هذا الشهر', lastmonth: 'الشهر الماضي' };
    var DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    var HINT = 'اضغط على أول يوم، ثم على آخر يوم.';
    var MONTHS_BACK = 60;
    var instances = [], closeOpen = null;

    // ------------------------------------------------------------------ الأيام
    // اليوم نص YYYY-MM-DD: يُقارن ويُرتَّب كما هو. والحساب عند الظهر، فلا يتغير اليوم بفرق التوقيت

    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function dateOf(k) { var p = k.split('-'); return new Date(+p[0], p[1] - 1, +p[2], 12); }
    function today() { return keyOf(new Date()); }
    function add(k, n) { var d = dateOf(k); d.setDate(d.getDate() + n); return keyOf(d); }
    function count(a, b) { return Math.round((dateOf(b) - dateOf(a)) / 864e5) + 1; }
    function monthStart(k, shift) { var d = dateOf(k); return keyOf(new Date(d.getFullYear(), d.getMonth() + (shift || 0), 1, 12)); }
    function monthEnd(k) { return add(monthStart(k, 1), -1); }
    /** ترتيب اليوم في صف التقويم: السبت 0 … الجمعة 6 */
    function column(k) { return (dateOf(k).getDay() + 1) % 7; }
    /** بداية الأسبوع من «قوانين ونسب المناديب»، والسبت في صفحة لا تعرفها */
    function weekStart() {
        return typeof window.getLibyaWeekStart === 'function' ? keyOf(window.getLibyaWeekStart()) : add(today(), -column(today()));
    }
    function presetRange(name) {
        var t = today(), a;
        if (name === 'today') return [t, t];
        if (name === 'yesterday') { a = add(t, -1); return [a, a]; }
        if (name === 'week') { a = weekStart(); return [a, add(a, 6)]; }
        if (name === 'lastweek') { a = add(weekStart(), -7); return [a, add(a, 6)]; }
        if (name === 'month') return [monthStart(t), monthEnd(t)];
        if (name === 'lastmonth') { a = monthStart(t, -1); return [a, monthEnd(a)]; }
        return ['', ''];
    }

    // ------------------------------------------------------------------ النصوص

    function monthText(k) { var d = dateOf(k); return MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
    function dayText(k) { var d = dateOf(k); return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + monthText(k); }
    /** من 20 إلى 26 ديسمبر 2026. لا يتكرر الشهر أو السنة إلا إن اختلفا */
    function rangeText(a, b) {
        if (a === b) return dayText(a);
        var x = dateOf(a), y = dateOf(b), sameYear = x.getFullYear() === y.getFullYear();
        return 'من ' + x.getDate() + (sameYear && x.getMonth() === y.getMonth() ? '' : ' ' + MONTHS[x.getMonth()]) + (sameYear ? '' : ' ' + x.getFullYear()) +
            ' إلى ' + y.getDate() + ' ' + monthText(b);
    }
    function countText(n, afterVerb) {
        if (n === 1) return 'يوم واحد';
        if (n === 2) return afterVerb ? 'يومين' : 'يومان';
        var r = n % 100;
        return n + (r >= 3 && r <= 10 ? ' أيام' : r >= 11 ? ' يوماً' : ' يوم');
    }

    function icon(name) { return '<i class="fas ' + name + '" aria-hidden="true"></i>'; }
    /** السابق يميناً والتالي يساراً، كما يُقرأ التقويم العربي */
    function arrow(attr, dir, label) {
        return '<button type="button" class="mzd-step" ' + attr + '="' + dir + '" aria-label="' + label + '" title="' + label + '">' + icon(dir < 0 ? 'fa-chevron-right' : 'fa-chevron-left') + '</button>';
    }

    // ------------------------------------------------------------------ الشريط في الصفحة

    function attach(id, opts) {
        var host = document.getElementById(id);
        if (!host) return null;
        var presets = opts.presets || ['today', 'yesterday', 'week', 'lastweek', 'month', 'lastmonth'];
        var start = '', end = '', preset = '';

        host.className = 'mzd';
        host.setAttribute('role', 'group');
        host.setAttribute('aria-label', opts.single ? 'اليوم المعروض' : 'الفترة المعروضة');
        host.innerHTML = '<div class="mzd-chips">' + presets.map(function (p) {
            return '<button type="button" class="mza-chip mzd-chip" data-preset="' + p + '">' + (LABELS[p] || opts.allLabel) + '</button>';
        }).join('') + '</div><div class="mzd-bar">' + arrow('data-step', -1, opts.single ? 'اليوم السابق' : 'الفترة السابقة') +
            '<button type="button" class="mzd-range" aria-haspopup="dialog" title="' + (opts.single ? 'اختيار يوم' : 'اختيار فترة') + ' من التقويم">' + icon('fa-calendar-alt') +
            '<span class="mzd-text"><b></b><small></small></span>' + icon('fa-chevron-down') + '</button>' + arrow('data-step', 1, opts.single ? 'اليوم التالي' : 'الفترة التالية') + '</div>';
        var chips = host.querySelectorAll('.mzd-chip'), steps = host.querySelectorAll('.mzd-step'), text = host.querySelector('.mzd-text');

        function paint() {
            for (var i = 0; i < chips.length; i++) {
                var on = chips[i].getAttribute('data-preset') === preset;
                chips[i].classList.toggle('active', on);
                chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
            }
            text.firstChild.textContent = start ? rangeText(start, end) : opts.allText;
            text.lastChild.textContent = start && !opts.single ? countText(count(start, end)) : '';
            steps[0].disabled = !start;
            steps[1].disabled = !start || shifted(1)[0] > today();
        }
        /** اسم الفترة الجاهزة المطابقة، أو '' */
        function nameOf(a, b) {
            for (var i = 0; i < presets.length; i++) { var r = presetRange(presets[i]); if (r[0] === a && r[1] === b) return presets[i]; }
            return '';
        }
        /** الفترة التي قبلها أو بعدها بالطول نفسه، والشهر الكامل بشهر كامل */
        function shifted(dir) {
            if (start === monthStart(start) && end === monthEnd(start)) { var m = monthStart(start, dir); return [m, monthEnd(m)]; }
            var n = count(start, end) * dir;
            return [add(start, n), add(end, n)];
        }
        function set(range, name) {
            start = range[0];
            end = range[1];
            preset = name || nameOf(start, end);
            paint();
        }
        function get() {
            var from = start ? dateOf(start) : null, to = start ? dateOf(end) : null;
            if (from) { from.setHours(0, 0, 0, 0); to.setHours(23, 59, 59, 999); }
            return { start: start, end: end, from: from, to: to, preset: preset };
        }
        function change(range, name) { set(range, name); opts.onChange(get()); }

        host.addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (!b || b.disabled) return;
            var p = b.getAttribute('data-preset'), step = +b.getAttribute('data-step');
            if (p) change(presetRange(p), p);
            else if (step) change(shifted(step));
            else openCalendar(start, end, b, change, opts);
        });

        set(presetRange(opts.value), opts.value);
        instances.push(function () {
            // بدأ يوم جديد والصفحة مفتوحة، أو تغيّر يوم بداية الأسبوع في القوانين: الفترة الجاهزة تتبع معناها
            var r = preset ? presetRange(preset) : [start, end];
            if (r[0] !== start || r[1] !== end) change(r, preset); else paint();
        });
        return { get: get };
    }

    // ------------------------------------------------------------------ التقويم

    function monthHtml(m, max, titled) {
        var days = dateOf(monthEnd(m)).getDate(), html = '', i;
        for (i = column(m); i > 0; i--) html += '<span></span>';
        for (i = 1; i <= days; i++) {
            var k = m.slice(0, 8) + pad(i);
            html += '<button type="button" class="mzd-day" data-day="' + k + '" aria-label="' + dayText(k) + '"' + (k > max ? ' disabled' : '') + '>' + i + '</button>';
        }
        return '<div class="mzd-month" role="group" aria-label="' + monthText(m) + '">' + (titled ? '<div class="mzd-month-title">' + monthText(m) + '</div>' : '') +
            '<div class="mzd-week" aria-hidden="true">' + [6, 0, 1, 2, 3, 4, 5].map(function (d) { return '<span>' + DAYS[d].slice(2) + '</span>'; }).join('') + '</div>' +
            '<div class="mzd-days">' + html + '</div></div>';
    }
    function monthOptions(oldest, newest) {
        var html = '';
        for (var m = newest; m >= oldest; m = monthStart(m, -1)) html += '<option value="' + m + '">' + monthText(m) + '</option>';
        return html;
    }

    function showEnd(box, label, k) {
        box.firstChild.textContent = label + (k ? ' ' + DAYS[dateOf(k).getDay()] : '');
        box.lastChild.textContent = k ? dateOf(k).getDate() + ' ' + monthText(k) : '—';
    }

    /** start و end: المعروض الآن ('' = بلا فترة). done([من، إلى]) عند «عرض» */
    function openCalendar(start, end, opener, done, opts) {
        if (closeOpen) closeOpen();
        var max = today(), newest = monthStart(max), oldest = monthStart(max, -(opts.monthsBack || MONTHS_BACK));
        var single = !!opts.single, wide = !single && window.matchMedia('(min-width: 760px)').matches;     // شهران متجاوران
        var a = start, b = end, half = false, over = '';                // half: اختير أول يوم وبقي آخر يوم
        var focus = end && end < max ? end : max;
        if (focus < oldest) oldest = monthStart(focus);
        var view = monthStart(focus);                                   // أحدث شهر ظاهر

        var pop = document.createElement('div');
        pop.className = 'mzd-pop';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-modal', 'true');
        pop.setAttribute('aria-labelledby', 'mzdTitle');
        pop.innerHTML = '<div class="mzd-panel' + (wide ? ' is-wide' : '') + '">' +
            '<div class="mzd-head"><h3 id="mzdTitle">' + icon('fa-calendar-alt') + (single ? 'اختيار اليوم' : 'اختيار الفترة') + '</h3><button type="button" class="mzst-x" data-close aria-label="إغلاق">&times;</button></div>' +
            (single ? '' : '<div class="mzd-ends"><div><small></small><b></b></div><div><small></small><b></b></div></div>') +
            '<p class="mzd-hint" aria-live="polite"></p>' +
            '<div class="mzd-nav">' + arrow('data-month', -1, 'الشهر السابق') +
            '<select class="staff-input mzd-jump" aria-label="الانتقال إلى شهر">' + monthOptions(oldest, newest) + '</select>' + arrow('data-month', 1, 'الشهر التالي') + '</div>' +
            '<div class="mzd-months"></div>' +
            '<div class="mzd-foot">' + (single ? '' : '<button type="button" class="mzo-btn" data-ok></button>') + '<button type="button" class="mzo-btn ghost" data-close>إلغاء</button></div></div>';
        var months = pop.querySelector('.mzd-months'), jump = pop.querySelector('.mzd-jump'), nav = pop.querySelectorAll('.mzd-nav > .mzd-step');
        var ends = pop.querySelectorAll('.mzd-ends > div'), ok = pop.querySelector('[data-ok]'), hint = pop.querySelector('.mzd-hint');

        function paint() {
            var x = a, y = b || over || a, list = months.querySelectorAll('.mzd-day');
            if (y < x) { x = y; y = a; }
            for (var i = 0; i < list.length; i++) {
                var k = list[i].getAttribute('data-day'), inside = !!x && k >= x && k <= y;
                list[i].className = 'mzd-day' + (inside ? ' is-in' : '') + (inside && k === x ? ' is-start' : '') + (inside && k === y ? ' is-end' : '') + (k === max ? ' is-today' : '');
                list[i].setAttribute('aria-pressed', inside ? 'true' : 'false');
                list[i].tabIndex = k === focus ? 0 : -1;
            }
            if (single) { hint.textContent = 'اضغط على اليوم الذي تريد عرضه.'; return; }
            ends[0].className = half ? '' : 'is-next';
            ends[1].className = half ? 'is-next' : '';
            showEnd(ends[0], 'من', a);
            showEnd(ends[1], 'إلى', b);
            hint.textContent = half ? 'اضغط الآن على آخر يوم، أو اضغط «عرض» ليوم واحد.' : HINT;
            ok.disabled = !a;
            ok.textContent = 'عرض ' + (a ? countText(count(a, b || a), true) : '');
        }
        function render() {
            months.innerHTML = (wide ? monthHtml(monthStart(view, -1), max, true) : '') + monthHtml(view, max, wide);
            jump.value = view;
            nav[0].disabled = view <= oldest;
            nav[1].disabled = view >= newest;
            paint();
        }
        function firstShown() { return wide ? monthStart(view, -1) : view; }
        function show(m) {
            view = m < oldest ? oldest : m > newest ? newest : m;
            // يوم التركيز يبقى ضمن الظاهر، فلا تضيع لوحة المفاتيح
            if (focus < firstShown() || focus > monthEnd(view)) focus = monthEnd(view) > max ? max : monthEnd(view);
            render();
        }
        function focusDay() {
            var day = months.querySelector('[data-day="' + focus + '"]');
            if (day) day.focus({ preventScroll: true });
        }
        function moveTo(k) {
            focus = k > max ? max : k < oldest ? oldest : k;
            var m = monthStart(focus);
            if (m > view) view = m;
            else if (m < firstShown()) view = wide ? monthStart(m, 1) : m;
            render();
            focusDay();
        }
        function choose(k) {
            if (single) { close(); done([k, k]); return; }
            focus = k;
            over = '';
            if (!half) { a = k; b = ''; half = true; }
            else { half = false; if (k < a) { b = a; a = k; } else b = k; }
            paint();
        }
        function close() {
            closeOpen = null;
            document.removeEventListener('keydown', onKey, true);
            document.body.removeChild(pop);
            if (document.body.contains(opener)) opener.focus({ preventScroll: true });
        }
        function onKey(e) {
            if (e.defaultPrevented) return;     // قائمة الأشهر مفتوحة وأخذت المفتاح (staff.js)
            var key = e.key, at = document.activeElement, step = { ArrowRight: -1, ArrowLeft: 1, ArrowUp: -7, ArrowDown: 7 }[key], to;
            if (key === 'Escape') { e.preventDefault(); close(); return; }
            if (key === 'Tab') {
                // التنقل يبقى داخل النافذة
                var all = [].filter.call(pop.querySelectorAll('button, select'), function (x) { return !x.disabled && x.tabIndex >= 0; });
                e.preventDefault();
                all[(all.indexOf(at) + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus();
                return;
            }
            if (!at || !at.classList.contains('mzd-day')) return;
            if (step) to = add(focus, step);
            else if (key === 'Home') to = add(focus, -column(focus));
            else if (key === 'End') to = add(focus, 6 - column(focus));
            else if (key === 'PageUp' || key === 'PageDown') {
                to = monthEnd(monthStart(focus, key === 'PageUp' ? -1 : 1));
                if (to.slice(8) > focus.slice(8)) to = to.slice(0, 8) + focus.slice(8);
            } else return;
            e.preventDefault();
            moveTo(to);
        }

        pop.addEventListener('click', function (e) {
            var t = e.target === pop ? pop : e.target.closest('button');
            if (!t || t.disabled) return;
            if (t === pop || t.hasAttribute('data-close')) close();
            else if (t.hasAttribute('data-month')) show(monthStart(view, +t.getAttribute('data-month')));
            else if (t.hasAttribute('data-day')) choose(t.getAttribute('data-day'));
            else { close(); done([a, b || a]); }
        });
        // بالفأرة: تظهر الفترة قبل الضغط على آخر يوم
        if (window.matchMedia('(hover: hover)').matches) months.addEventListener('mouseover', function (e) {
            var k = half && e.target.getAttribute('data-day');
            if (k && k <= max && k !== over) { over = k; paint(); }
        });
        jump.addEventListener('change', function () { show(jump.value); });
        document.addEventListener('keydown', onKey, true);

        pop.mzBack = close;     // زر الرجوع في التطبيق (app-bridge.js)
        closeOpen = close;
        document.body.appendChild(pop);
        render();
        focusDay();
    }

    function refresh() { instances.forEach(function (f) { f(); }); }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
    window.addEventListener('staffRulesChanged', refresh);

    window.MzDates = { attach: attach, rangeText: rangeText };
})();
