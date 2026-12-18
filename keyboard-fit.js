// صندوق الكتابة يبقى فوق الكيبورد في كل المتصفحات (نقال، تابلت، شاشة، بوكس، رسيفر).
// المتصفح لما يطلع الكيبورد يصغّر «المساحة الظاهرة» بس (visualViewport)، والنوافذ الثابتة
// (تسجيل الدخول، الطلبات، التنبيهات) تقعد بطولها الكامل تحته، فالصندوق يتغطّى ومايقدرش يتمرّر له.
// الحل: نقيسوا المساحة الظاهرة، ونصغّروا النافذة الثابتة اللي فيها الصندوق لقدّها (وتولي تتمرّر)،
// ونجيبوا الصندوق للنص. المتصفحات الحديثة تصغّر الصفحة كلها وحدها (interactive-widget في الـ viewport).
// ES2019 بس (متصفحات الشاشات والبوكسات قديمة). ما يدير شي في الكمبيوتر: الكيبورد الحقيقي ما يغيّرش المساحة.
(function () {
    'use strict';
    if (window.__mzKeyboardFit) return;
    window.__mzKeyboardFit = true;

    var vv = window.visualViewport;
    var root = document.documentElement;
    var active = null;      // الصندوق اللي فيه الكتابة توّا
    var fitted = null;      // {el, style} النافذة الثابتة اللي صغّرناها
    var timers = [];
    var SKIP = /^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i;

    function editable(el) {
        if (!el || el.disabled || el.readOnly) return false;
        if (el.isContentEditable) return true;
        if (el.tagName === 'TEXTAREA') return true;
        return el.tagName === 'INPUT' && !SKIP.test(el.type || 'text');
    }

    function visibleBox() {
        if (vv) return { top: vv.offsetTop, bottom: vv.offsetTop + vv.height, height: vv.height };
        return { top: 0, bottom: window.innerHeight, height: window.innerHeight };
    }

    // مساحة الكيبورد = الجزء من الصفحة المغطّى تحت المساحة الظاهرة
    function keyboardHeight() {
        // تكبير بالأصابع (أو آيفون يكبّر وحده على الخانات الصغيرة): المساحة الظاهرة تصغر بدون كيبورد،
        // ما نلعبوش في النوافذ وقتها والمتصفح يتولى
        if (!vv || vv.scale > 1.05) return 0;
        return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    }

    function fixedAncestor(el) {
        for (var n = el && el.parentElement; n && n !== document.body && n !== root; n = n.parentElement) {
            var pos = getComputedStyle(n).position;
            if (pos === 'fixed' || pos === 'sticky') return n;
        }
        return null;
    }

    function scrollableAncestor(el) {
        for (var n = el && el.parentElement; n && n !== document.body && n !== root; n = n.parentElement) {
            var oy = getComputedStyle(n).overflowY;
            if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && n.scrollHeight > n.clientHeight + 1) return n;
        }
        return null;
    }

    function restoreFitted() {
        if (!fitted) return;
        var s = fitted.el.style, o = fitted.style;
        s.top = o.top; s.bottom = o.bottom; s.height = o.height; s.maxHeight = o.maxHeight;
        s.overflowY = o.overflowY; s.transform = o.transform; s.webkitOverflowScrolling = o.wos;
        s.alignItems = o.alignItems; s.alignContent = o.alignContent; s.justifyContent = o.justifyContent;
        fitted = null;
    }

    // النافذة الثابتة اللي فيها الصندوق: لو تغطي أغلب الشاشة (نافذة دخول/طلب) نخلّوها قد المساحة الظاهرة
    // وتتمرّر. لو شريط صغير لاصق تحت (خانة شات مثلاً) نطلّعوه فوق الكيبورد.
    function fitFixed(box, kb) {
        var vis = visibleBox();
        if (!fitted || fitted.el !== box) {
            restoreFitted();
            var s = box.style;
            fitted = { el: box, style: { top: s.top, bottom: s.bottom, height: s.height, maxHeight: s.maxHeight,
                overflowY: s.overflowY, transform: s.transform, wos: s.webkitOverflowScrolling,
                alignItems: s.alignItems, alignContent: s.alignContent, justifyContent: s.justifyContent },
                // نوعها يتحدد مرة وحدة من مقاسها الأصلي (بعد التصغير مقاسها يتبدّل)
                overlay: box.getBoundingClientRect().height >= window.innerHeight * 0.55 };
        }
        if (fitted.overlay) {
            box.style.top = vis.top + 'px';
            box.style.bottom = 'auto';
            box.style.height = vis.height + 'px';
            box.style.maxHeight = vis.height + 'px';
            box.style.overflowY = 'auto';
            box.style.webkitOverflowScrolling = 'touch';
            // نافذة متوسطة (flex/grid center) أطول من المساحة: الجزء اللي فوق ينقص وما يتمرّرش له.
            // وهو الكيبورد مفتوح نرصّوها من فوق.
            var cs = getComputedStyle(box);
            if (/flex/.test(cs.display)) {
                if (/column/.test(cs.flexDirection)) box.style.justifyContent = 'flex-start';
                else box.style.alignItems = 'flex-start';
            } else if (/grid/.test(cs.display)) {
                box.style.alignItems = 'start';
                box.style.alignContent = 'start';
            }
        } else {
            box.style.transform = '';
            var r = box.getBoundingClientRect();
            if (r.bottom > vis.bottom) box.style.transform = 'translateY(' + (-Math.round(r.bottom - vis.bottom + 8)) + 'px)';
        }
    }

    function reveal() {
        var el = active;
        if (!el || document.activeElement !== el) return;
        var kb = keyboardHeight();
        root.style.setProperty('--mz-kb', kb + 'px');
        root.classList.toggle('mz-kb-open', kb > 60);
        var box = fixedAncestor(el);
        if (box && kb > 60) fitFixed(box, kb);
        else if (kb <= 60) restoreFitted();

        var vis = visibleBox();
        var r = el.getBoundingClientRect();
        var margin = Math.min(40, vis.height * 0.08);
        if (r.top >= vis.top + margin && r.bottom <= vis.bottom - margin) return; // ظاهر

        // نحاولوا المتصفح أولاً، وبعدين نصلّحوا بأيدينا اللي ما تحرّكش
        try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { el.scrollIntoView(false); }
        r = el.getBoundingClientRect();
        var want = (vis.top + vis.height / 2) - (r.top + r.height / 2);
        if (r.top >= vis.top + margin && r.bottom <= vis.bottom - margin) return;
        var sc = scrollableAncestor(el);
        if (sc) {
            sc.scrollTop -= want;
            r = el.getBoundingClientRect();
            if (r.top >= vis.top + margin && r.bottom <= vis.bottom - margin) return;
            want = (vis.top + vis.height / 2) - (r.top + r.height / 2);
        }
        if (!box) window.scrollBy(0, -want);
    }

    function schedule() {
        for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]);
        // الكيبورد يطلع بحركة (100 إلى 600 مللي ثانية حسب الجهاز): نعاودوا القياس كم مرة
        timers = [setTimeout(reveal, 60), setTimeout(reveal, 300), setTimeout(reveal, 650), setTimeout(reveal, 1100)];
    }

    document.addEventListener('focusin', function (e) {
        if (!editable(e.target)) return;
        active = e.target;
        schedule();
    }, true);

    document.addEventListener('focusout', function (e) {
        if (e.target !== active) return;
        setTimeout(function () {
            if (editable(document.activeElement)) return; // انتقل لصندوق ثاني: focusin يتولاه
            active = null;
            restoreFitted();
            root.classList.remove('mz-kb-open');
            root.style.setProperty('--mz-kb', '0px');
        }, 120);
    }, true);

    // لما المستخدم يضغط على صندوق هو أصلاً فيه (الكيبورد كان مسكّر): نعاودوا
    document.addEventListener('click', function (e) {
        if (e.target === active) schedule();
    }, true);

    function onViewport() {
        if (active) { reveal(); return; }
        if (keyboardHeight() <= 60) { restoreFitted(); root.classList.remove('mz-kb-open'); }
    }
    if (vv) {
        vv.addEventListener('resize', onViewport);
        vv.addEventListener('scroll', onViewport);
    }
    window.addEventListener('resize', onViewport);

    // المتصفحات الحديثة (كروم 108+، فايرفوكس 132+): الكيبورد يصغّر الصفحة كلها، فالنوافذ الثابتة
    // تتصغّر وحدها. نضيفوها للـ viewport لو مش موجودة.
    try {
        var meta = document.querySelector('meta[name="viewport"]');
        if (meta && !/interactive-widget/.test(meta.content || '')) {
            meta.setAttribute('content', (meta.content ? meta.content + ', ' : '') + 'interactive-widget=resizes-content');
        }
    } catch (e) { }

    // صندوق في آخر صفحة عادية (مش نافذة ثابتة): ما فيش تحته مساحة يتمرّر لها، فنزيدوا مساحة
    // قد الكيبورد في آخر الصفحة وهو مفتوح بس
    try {
        var css = document.createElement('style');
        css.textContent = 'html.mz-kb-open body{padding-bottom:var(--mz-kb,0px)!important}';
        (document.head || root).appendChild(css);
    } catch (e) { }

    window.MizoKeyboardFit = { reveal: reveal };
})();
