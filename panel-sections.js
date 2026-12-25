/*
 * أقسام لوحات الإدارة: صفحة المبيعات (staff.html) ولوحة المدير (admin-dashboard.html).
 * طلب المالك 2026-12-25: كل مجموعة أشياء مشتركة في قسم وحدها بدل صفحة واحدة طويلة.
 *
 * - الشريط: <nav class="mzs-nav"> فيه أزرار <button class="mzs-tab" data-sec="اسم">.
 * - القسم: <section class="mzs-sec" data-sec="اسم">. المخفي يبقى في الصفحة (hidden)، فلا يضيع ما كُتب في نموذجه
 *   وتبقى الأرقام التي يقرؤها السكربت من الصفحة موجودة.
 * - القسم المفتوح يُكتب في آخر الرابط (#sale) بلا خطوة جديدة في سجل المتصفح: يبقى بعد تحديث الصفحة،
 *   وزر الرجوع يخرج من الصفحة كالعادة. والرابط بآخره اسم القسم يفتحه مباشرة.
 * - data-alias="اسم آخر" على القسم: رابط قديم أو جزء داخل القسم (staff.html#payorders يفتح قسم البيع).
 * - إن لم يُحمَّل هذا الملف تبقى الأقسام كلها ظاهرة تحت بعضها بلا شريط: الإخفاء هنا وحده، لا في HTML.
 *
 * window.mzSections = { open(name), badge(name, count, urgent), current(), has(name) }
 * والحدث «mz:section» على document (detail.name) بعد ظهور القسم: لمن يحتاج قياساً أو تحميلاً عند الفتح.
 * ES5 (هواتف المناديب قديمة أحياناً).
 */
(function () {
    'use strict';
    var nav = document.querySelector('.mzs-nav');
    if (!nav) return;
    var tabs = [].slice.call(nav.querySelectorAll('.mzs-tab'));
    var secs = [].slice.call(document.querySelectorAll('.mzs-sec'));
    if (!tabs.length || !secs.length) return;
    var anchor = document.querySelector('.mzs-anchor') || nav;
    var root = document.documentElement;
    var current = '';

    function find(list, name) {
        for (var i = 0; i < list.length; i++) if (list[i].getAttribute('data-sec') === name) return list[i];
        return null;
    }
    function has(name) { return !!(name && find(tabs, name) && find(secs, name)); }
    // الاسم كما هو، أو القسم الذي يحمله اسماً ثانياً
    function resolve(name) {
        if (!name || has(name)) return name;
        for (var i = 0; i < secs.length; i++) {
            if ((' ' + (secs[i].getAttribute('data-alias') || '') + ' ').indexOf(' ' + name + ' ') !== -1) return secs[i].getAttribute('data-sec');
        }
        return name;
    }

    function fire(name) {
        var ev;
        try { ev = new CustomEvent('mz:section', { detail: { name: name } }); } catch (e) {
            ev = document.createEvent('CustomEvent');
            ev.initCustomEvent('mz:section', false, false, { name: name });
        }
        document.dispatchEvent(ev);
    }

    // الشريط ملتصق بأعلى الشاشة: ما ننزل إليه بالسكربت (scrollIntoView) يجب أن يقف تحته لا وراءه
    function stuck() {
        var st = window.getComputedStyle(nav);
        return /sticky/.test(st.position) ? { top: parseFloat(st.top) || 0, bar: nav.offsetHeight } : { top: 0, bar: 0 };
    }
    function measure() {
        var h = stuck();
        root.style.setProperty('--mzs-pad', Math.round(h.top + h.bar + 12) + 'px');
    }

    function scrollPage(y) {
        y = Math.max(0, Math.round(y));
        // الصفحة عليها scroll-behavior: smooth، والتنقل بين الأقسام يجب أن يكون فورياً
        try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, y); }
    }
    // من نزل في قسم طويل ثم فتح غيره يبدأ من أول القسم الجديد، ومن كان في أعلى الصفحة لا يتحرك شيء تحته
    function toTop() {
        var y = anchor.getBoundingClientRect().top + window.pageYOffset - stuck().top;
        if (window.pageYOffset > y) scrollPage(y);
    }

    function saveHash(name) {
        if (location.hash === '#' + name) return;
        try { history.replaceState(history.state, '', location.href.split('#')[0] + '#' + name); } catch (e) { }
    }

    function open(name, opts) {
        name = resolve(name);
        if (!has(name)) return false;
        opts = opts || {};
        var changed = name !== current, i, on;
        if (changed) {
            current = name;
            for (i = 0; i < secs.length; i++) {
                on = secs[i].getAttribute('data-sec') === name;
                secs[i].hidden = !on;
                if (on && !opts.initial) secs[i].classList.add('mzs-in'); else secs[i].classList.remove('mzs-in');
            }
            for (i = 0; i < tabs.length; i++) {
                on = tabs[i].getAttribute('data-sec') === name;
                if (on) { tabs[i].classList.add('active'); tabs[i].setAttribute('aria-current', 'true'); }
                else { tabs[i].classList.remove('active'); tabs[i].removeAttribute('aria-current'); }
            }
        }
        if (!opts.initial) { saveHash(name); toTop(); }
        if (changed) fire(name);
        return true;
    }

    // رقم على زر القسم: كم شيء ينتظر فيه (0 = يختفي)
    function badge(name, count, urgent) {
        var tab = find(tabs, name);
        if (!tab) return;
        var b = tab.querySelector('.mzs-badge');
        if (!b) { b = document.createElement('span'); b.className = 'mzs-badge'; tab.appendChild(b); }
        var n = Math.max(0, parseInt(count, 10) || 0);
        b.textContent = n > 99 ? '99+' : String(n);
        b.hidden = !n;
        if (n && urgent) b.classList.add('urgent'); else b.classList.remove('urgent');
    }

    tabs.forEach(function (t) {
        t.addEventListener('click', function () { open(t.getAttribute('data-sec')); });
    });
    window.addEventListener('hashchange', function () { open(location.hash.slice(1)); });
    window.addEventListener('resize', measure);
    if (typeof ResizeObserver === 'function') {
        try {
            new ResizeObserver(measure).observe(nav);       // الصفحة مخفية حتى يتأكد الدخول: ارتفاع الشريط يُعرف عند ظهورها
        } catch (e) { }
    }

    window.mzSections = { open: open, badge: badge, has: has, current: function () { return current; } };

    var first = resolve(location.hash.slice(1));
    nav.classList.add('mzs-ready');
    root.classList.add('mzs-on');
    open(has(first) ? first : tabs[0].getAttribute('data-sec'), { initial: true });
    measure();
})();
