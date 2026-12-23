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

    // كيبورد ويندوز اللمسي (شاشات اللمس، برنامج الكمبيوتر، المتصفح في الكمبيوتر): ما يصغّرش الصفحة
    // دايماً، فنطلبوا من المتصفح يقول لنا مكانه بالضبط (VirtualKeyboard API) ونحسبوا حسابه بأنفسنا.
    // في أندرويد وآيفون لا: هناك الصفحة تتصغّر وحدها، والطريقة هذي توقّف تصغيرها.
    var kbApi = navigator.virtualKeyboard;
    var uaAll = navigator.userAgent || '';
    var desktopKb = false;
    if (kbApi && !window.AndroidNativeBridge && !/android|iphone|ipad|ipod|mobile|crkey|tv\b|smart-?tv|web[o0]s|tizen/i.test(uaAll) &&
        !(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform())) {
        try { kbApi.overlaysContent = true; desktopKb = kbApi.overlaysContent === true; } catch (e) { desktopKb = false; }
    }
    function desktopKbRect() {
        if (!desktopKb) return null;
        var r = kbApi.boundingRect;
        return r && r.height > 40 && r.width > 40 ? r : null;
    }

    function editable(el) {
        if (!el || el.disabled || el.readOnly) return false;
        if (el.isContentEditable) return true;
        if (el.tagName === 'TEXTAREA') return true;
        return el.tagName === 'INPUT' && !SKIP.test(el.type || 'text');
    }

    function visibleBox() {
        var b = vv ? { top: vv.offsetTop, bottom: vv.offsetTop + vv.height, height: vv.height }
            : { top: 0, bottom: window.innerHeight, height: window.innerHeight };
        var k = desktopKbRect();
        if (k && k.top > b.top + 60 && k.top < b.bottom) {
            b.bottom = k.top;
            b.height = b.bottom - b.top;
        }
        return b;
    }

    // مساحة الكيبورد = الجزء من الصفحة المغطّى تحت المساحة الظاهرة
    function keyboardHeight() {
        // تكبير بالأصابع (أو آيفون يكبّر وحده على الخانات الصغيرة): المساحة الظاهرة تصغر بدون كيبورد،
        // ما نلعبوش في النوافذ وقتها والمتصفح يتولى
        var k = desktopKbRect();
        var fromKb = k ? Math.max(0, Math.round(window.innerHeight - k.top)) : 0;
        if (!vv || vv.scale > 1.05) return fromKb;
        return Math.max(fromKb, Math.round(window.innerHeight - vv.height - vv.offsetTop));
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
    function fitFixed(box, area) {
        var vis = area || visibleBox();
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

    // The website has a single viewport owner. The app and player keep their own handlers.
    var website = !/(^|\/)player\.html$/i.test(location.pathname) &&
        !window.AndroidNativeBridge && !window.electronAPI && !/\bElectron\//i.test(navigator.userAgent || '') &&
        !(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var layoutHeight = window.innerHeight, layoutWidth = window.innerWidth;
    var intent = null, guessed = false, measured = false, dismissed = false;
    var lastFit = '', frame = 0;
    var vk = website && kbApi;
    var remoteInput = false;
    function screenKeyboard() {
        if (remoteInput) return true;
        var display = window.MizoDisplay;
        if (display && display.mayUseScreenKeyboard && display.mayUseScreenKeyboard()) return true;
        // Staff pages don't all load the storefront's detection script.
        var ua = navigator.userAgent || '';
        return /android[ _-]?tv|tv[ _-]?box|smart[ _-]?tv|tizen|web[o0]s|hbbtv|\bstb\b/i.test(ua) ||
            (/android/i.test(ua) && !navigator.maxTouchPoints && window.innerWidth > window.innerHeight);
    }
    function clearFit() {
        restoreFitted();
        lastFit = '';
        guessed = false;
        root.classList.remove('mz-kb-open');
        root.style.removeProperty('--mz-kb');
        root.style.removeProperty('--mz-kb-visible');
    }
    function fitSite(el) {
        var vis = visibleBox();
        if (vv && vv.scale > 1.05) { clearFit(); return; }
        var rect = el.getBoundingClientRect();
        var keyboard = vk && vk.boundingRect;
        if (keyboard && keyboard.height > 0 && keyboard.top > vis.top &&
            keyboard.left < rect.right && keyboard.right > rect.left) {
            vis.bottom = Math.min(vis.bottom, keyboard.top);
            vis.height = vis.bottom - vis.top;
        }
        var known = layoutHeight - vis.height > 60 || window.innerHeight - vis.height > 60;
        if (measured && !known) dismissed = true;
        measured = known;
        // Some TV keyboards overlay the page without changing either viewport.
        // Only reserve space after activating the field, never on D-pad focus alone.
        // A directly adjacent field can be locked again by the remote handler.
        // Keep an existing estimate during that handoff, never start one on focus.
        var handoff = guessed && fitted && fitted.el.contains(el) && el.hasAttribute('data-kbd-locked');
        var fallback = !known && !dismissed && (handoff || (intent === el && !el.readOnly && screenKeyboard()));
        if (fallback) {
            vis.height = Math.round(window.innerHeight * 0.40);
            vis.bottom = vis.top + vis.height;
        }
        if (!known && !fallback) { if (lastFit) clearFit(); return; }
        if (vis.height < 60) return;
        var box = fixedAncestor(el);
        var key = [vis.top, vis.height, window.innerHeight, fallback].join('/');
        if (lastFit !== key || (fitted && fitted.el !== box) || (!fitted && box)) {
            if (fitted && fitted.el !== box) restoreFitted();
            guessed = fallback;
            lastFit = key;
            root.style.setProperty('--mz-kb-visible', Math.floor(vis.height) + 'px');
            root.style.setProperty('--mz-kb', (box ? 0 : Math.max(0, window.innerHeight - vis.bottom)) + 'px');
            root.classList.add('mz-kb-open');
            if (box) fitFixed(box, vis);
        }
        // Work from the nearest scrolling panel outward, never move the page behind a modal.
        var margin = Math.min(20, vis.height * .08);
        for (var node = el.parentElement; node && node !== document.body; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll|overlay/.test(getComputedStyle(node).overflowY)) {
                var bounds = node.getBoundingClientRect();
                var top = Math.max(vis.top, bounds.top);
                var bottom = Math.min(vis.bottom, bounds.bottom);
                rect = el.getBoundingClientRect();
                if (bottom > top && (rect.top < top + margin || rect.bottom > bottom - margin)) {
                    node.scrollTop += Math.round((rect.top + rect.bottom - top - bottom) / 2);
                }
            }
            if (node === box) break;
        }
        rect = el.getBoundingClientRect();
        if (!box && (rect.top < vis.top + margin || rect.bottom > vis.bottom - margin)) {
            window.scrollBy(0, Math.round((rect.top + rect.bottom - vis.top - vis.bottom) / 2));
        }
    }
    function queueReveal() {
        if (frame) return;
        var run = function () { frame = 0; reveal(); };
        frame = window.requestAnimationFrame ? window.requestAnimationFrame(run) : setTimeout(run, 16);
    }
    function activate(el) {
        if (!editable(el)) return;
        intent = el;
        dismissed = false;
        if (el === document.activeElement) {
            active = el;
            schedule();
        }
    }
    if (website) {
        document.addEventListener('pointerdown', function (e) { activate(e.target); }, true);
        document.addEventListener('touchstart', function (e) { activate(e.target); }, {capture:true, passive:true});
        document.addEventListener('click', function (e) { activate(e.target); }, true);
        document.addEventListener('input', function (e) {
            if (e.target === active && intent !== active && !dismissed) activate(active);
        }, true);
        window.addEventListener('keydown', function (e) {
            if (e.key === 'Select' || e.keyCode === 23) remoteInput = true;
            if (e.key === 'Enter' || e.key === 'Select' || e.keyCode === 13 || e.keyCode === 23 || e.keyCode === 66) {
                activate(document.activeElement);
            }
            if (guessed && (e.key === 'Escape' || e.key === 'GoBack' || e.keyCode === 4 || e.keyCode === 27)) {
                dismissed = true;
                clearFit();
            }
        }, true);
        if (vk && vk.addEventListener) vk.addEventListener('geometrychange', queueReveal);
    } else if (desktopKb && kbApi.addEventListener) {
        // برنامج الكمبيوتر: الكيبورد اللمسي طلع أو تسكّر أو تحرّك
        kbApi.addEventListener('geometrychange', function () { if (active) schedule(); else onViewport(); });
    }

    function reveal() {
        var el = active;
        if (!el || document.activeElement !== el) return;
        if (website) { fitSite(el); return; }
        var kb = keyboardHeight();
        root.style.setProperty('--mz-kb', kb + 'px');
        root.classList.toggle('mz-kb-open', kb > 60);
        var box = fixedAncestor(el);
        if (box && kb > 60) fitFixed(box);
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
        if (website) {
            queueReveal();
            timers = [setTimeout(queueReveal, 180), setTimeout(queueReveal, 550)];
            return;
        }
        timers = [setTimeout(reveal, 60), setTimeout(reveal, 300), setTimeout(reveal, 650), setTimeout(reveal, 1100)];
    }

    document.addEventListener('focusin', function (e) {
        if (!editable(e.target) && !(website && e.target.hasAttribute && e.target.hasAttribute('data-kbd-locked'))) return;
        if (website && active !== e.target) {
            if (intent !== e.target) intent = null;
            dismissed = false;
        }
        active = e.target;
        schedule();
    }, true);

    document.addEventListener('focusout', function (e) {
        if (e.target !== active) return;
        setTimeout(function () {
            if (website && active && document.activeElement === active && active.hasAttribute('data-kbd-locked')) return;
            if (editable(document.activeElement)) return; // انتقل لصندوق ثاني: focusin يتولاه
            active = null;
            if (website) {
                intent = null;
                measured = false;
                clearFit();
                return;
            }
            restoreFitted();
            root.classList.remove('mz-kb-open');
            root.style.setProperty('--mz-kb', '0px');
        }, 120);
    }, true);

    // لما المستخدم يضغط على صندوق هو أصلاً فيه (الكيبورد كان مسكّر): نعاودوا
    document.addEventListener('click', function (e) {
        if (!website && e.target === active) schedule();
    }, true);

    function onViewport() {
        if (website) {
            if (Math.abs(layoutWidth - window.innerWidth) > 80) {
                layoutWidth = window.innerWidth;
                layoutHeight = window.innerHeight;
                measured = false;
            } else if (!active || window.innerHeight > layoutHeight) layoutHeight = window.innerHeight;
            if (active) queueReveal();
            else if (lastFit) clearFit();
            return;
        }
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
        if (website) css.textContent +=
            'html.mz-kb-open,html.mz-kb-open .modal,html.mz-kb-open .modal-content{scroll-behavior:auto!important}' +
            'html.mz-kb-open .modal-content{max-height:calc(var(--mz-kb-visible) - 42px)!important;overflow-y:auto!important}';
        (document.head || root).appendChild(css);
    } catch (e) { }

    window.MizoKeyboardFit = { reveal: reveal, managesSite: website };
})();
