/**
 * شريط «موزّعو سيرفرات الميزو المعتمدون» في الصفحة الرئيسية (الموقع بس — المشغل ما لهش دخل).
 *
 * - الشريط مكتوب في index.html بالخمسة الأساسيين، فيبان فوراً حتى من غير جافاسكربت أو Firebase
 *   (شاشات ومتصفحات قديمة).
 * - المدير يزيد ويشيل ويرتّب من لوحته («موزّعونا» ← siteConfig/distributors). النسخة المحفوظة في
 *   الجهاز تتطبق قبل Firebase (ما يبانش الشريط القديم ويتبدل)، وبعدها النسخة الحية.
 * - كل شركة تفتح صفحتها (فيسبوك) برّا. في الشاشات والبوكسات (غالباً ما فيهاش متصفح) الرابط يبان مع
 *   زر «نسخ الرابط» بدل ما الصفحة تطلع من الموقع.
 * - ES2019 بدون مكتبات (متصفحات الشاشات القديمة).
 */
(function () {
    'use strict';
    var CACHE_KEY = 'mz_distributors_v1';
    var MAX_ITEMS = 12;
    // نفس الخمسة المكتوبين في index.html (لو المدير مسح الإعدادات كلها يرجعوا هما)
    var DEFAULTS = {
        enabled: true,
        items: [
            { name: 'المظلة', url: 'https://www.facebook.com/share/1A3QmCpCCQ/', logo: 'photo/distributors/umbrella.png' },
            { name: 'آي كارد', url: 'https://www.facebook.com/share/1E9cUcnkJW/', logo: 'photo/distributors/icard.png' },
            { name: 'أنيس', url: 'https://www.facebook.com/share/1MtANyMV86/', logo: 'photo/distributors/anis.png' },
            { name: 'بوينت', url: 'https://www.facebook.com/share/1PLBFCdCK3/', logo: 'photo/distributors/point.png' },
            { name: 'بي إن بلس', url: 'https://www.facebook.com/share/19vyFLZYjz/', logo: 'photo/distributors/bnplus.png' }
        ]
    };
    var LOGO_FILE_RE = /^photo\/distributors\/[a-z0-9_-]{1,40}\.(png|webp|jpg)$/;
    var LOGO_DATA_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/;
    var URL_RE = /^https:\/\/[^\s"'<>\\]{4,300}$/i;

    /** إعدادات سليمة بس (المدير يكتبها، لكن ما نثقوش في أي نص يدخل الصفحة). */
    function clean(cfg) {
        if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.items)) return null;
        var items = [];
        for (var i = 0; i < cfg.items.length && items.length < MAX_ITEMS; i++) {
            var it = cfg.items[i] || {};
            var name = String(it.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
            var url = String(it.url || '').trim();
            var logo = String(it.logo || '');
            if (!name || !URL_RE.test(url) || !(LOGO_FILE_RE.test(logo) || (LOGO_DATA_RE.test(logo) && logo.length <= 80000))) continue;
            items.push({ name: name, url: url, logo: logo });
        }
        return { enabled: cfg.enabled !== false, items: items };
    }

    function isTvMode() {
        var h = document.documentElement, b = document.body;
        return !!((h && (h.classList.contains('tv-device-mode') || h.getAttribute('data-is-tv') === 'true')) ||
            (b && b.classList.contains('tv-device-mode')));
    }

    // صفحات الاستوديو الخاصة (index.html?studioPage=...) نفس الملف: الشريط للرئيسية بس
    var ON_HOME = !/[?&]studioPage=/.test(location.search || '');

    // آخر نسخة معروضة (المكتوب في index.html = الخمسة الأساسيين): نفس النسخة ما نعاودوش رسمها،
    // عشان ما يتسكرش صندوق الرابط في الشاشات وما يضيعش مكان الريموت لما توصل البيانات من Firebase
    var shownSig = null;
    function sigOf(cfg) { return JSON.stringify([cfg.enabled, cfg.items]); }

    function render(cfg) {
        var sec = document.getElementById('mzDistributors');
        var list = document.getElementById('mzDistList');
        if (!sec) return;
        if (!ON_HOME) { sec.hidden = true; return; }
        if (!list || !cfg) return;
        var sig = sigOf(cfg);
        if (sig === shownSig) return;
        shownSig = sig;
        if (!cfg.enabled || !cfg.items.length) { sec.hidden = true; hideLinkBox(); return; }
        // الريموت كان واقف على شعار: يرجع لنفس المكان بعد الرسم
        var act = document.activeElement, focusAt = -1;
        if (act && act.parentNode === list) focusAt = Array.prototype.indexOf.call(list.children, act);
        var frag = document.createDocumentFragment();
        cfg.items.forEach(function (it) {
            var a = document.createElement('a');
            a.className = 'mz-dist-item';
            a.href = it.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.title = it.name;
            var img = document.createElement('img');
            img.alt = '';
            img.width = 64;
            img.height = 64;
            img.loading = 'lazy';
            img.decoding = 'async';
            img.onerror = function () { this.onerror = null; this.src = 'photo/logo.png'; };
            img.src = it.logo;
            var span = document.createElement('span');
            span.textContent = it.name;
            a.appendChild(img);
            a.appendChild(span);
            frag.appendChild(a);
        });
        list.textContent = '';
        list.appendChild(frag);
        sec.hidden = false;
        hideLinkBox();
        if (focusAt >= 0 && list.children.length) {
            try { list.children[Math.min(focusAt, list.children.length - 1)].focus(); } catch (e) { }
        }
    }

    // ------------------------------------------------------------------ الشاشات: الرابط + نسخ

    function hideLinkBox() {
        var box = document.getElementById('mzDistLink');
        if (box) box.hidden = true;
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
        }
        return Promise.resolve(fallbackCopy(text));
    }
    function fallbackCopy(text) {
        try {
            var ta = document.createElement('textarea');
            ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch (e) { return false; }
    }

    function showLinkBox(name, url) {
        var sec = document.getElementById('mzDistributors');
        if (!sec) return;
        var box = document.getElementById('mzDistLink');
        if (!box) {
            box = document.createElement('div');
            box.id = 'mzDistLink';
            box.className = 'mz-dist-link';
            box.setAttribute('role', 'status');
            sec.querySelector('.mz-dist-box').appendChild(box);
        }
        box.textContent = '';
        var p = document.createElement('p');
        p.textContent = 'افتح صفحة ' + name + ' من نقالك:';
        var u = document.createElement('div');
        u.className = 'mz-dist-url';
        u.dir = 'ltr';
        u.textContent = url.replace(/^https:\/\/(www\.)?/, '');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mz-dist-copy';
        btn.textContent = 'نسخ الرابط';
        btn.addEventListener('click', function () {
            copyText(url).then(function (ok) {
                if (typeof showToast === 'function') showToast(ok ? 'تم نسخ الرابط' : 'ما قدرناش ننسخ — اكتبه من الشاشة', ok ? 'success' : 'error');
            });
        });
        box.appendChild(p);
        box.appendChild(u);
        box.appendChild(btn);
        box.hidden = false;
        try { btn.focus(); } catch (e) { }
    }

    // قبل محوّل الروابط في app-bridge.js (اللي يفتح فيسبوك برّا): في الشاشات نوريو الرابط بدل ما نفتحوه
    window.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('.mz-dist-item') : null;
        if (!a || !isTvMode()) return;
        e.preventDefault();
        e.stopPropagation();
        showLinkBox(a.title || '', a.href);
    }, true);

    // ------------------------------------------------------------------ النسخة المحفوظة ثم الحية

    window.MizoDistributors = { DEFAULTS: DEFAULTS, clean: clean, render: render, MAX_ITEMS: MAX_ITEMS };
    // لوحة المدير تحمّل الملف للقائمة والفحص بس (ما فيهاش الشريط): ما نقروش Firebase
    if (!document.getElementById('mzDistributors')) return;
    if (!ON_HOME) { render(null); return; }
    shownSig = sigOf(clean(DEFAULTS)); // اللي مكتوب في الصفحة
    try { render(clean(JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'))); } catch (e) { }

    function fetchLive(tries) {
        var store = (typeof db !== 'undefined' && db) ? db : null;
        if (!store) {
            if (tries < 60) setTimeout(function () { fetchLive(tries + 1); }, 250);
            return;
        }
        store.collection('siteConfig').doc('distributors').get().then(function (s) {
            var cfg = s.exists ? clean(s.data()) : null;
            if (!cfg) {
                // ما فيش إعدادات من المدير (أو بايظة): الخمسة الأساسيين
                try { localStorage.removeItem(CACHE_KEY); } catch (e) { }
                render(clean(DEFAULTS));
                return;
            }
            try { localStorage.setItem(CACHE_KEY, JSON.stringify(cfg)); } catch (e) { }
            render(cfg);
        }).catch(function () { /* بدون نت: يبقى اللي ظاهر */ });
    }
    if (document.readyState === 'complete') fetchLive(0);
    else window.addEventListener('load', function () { fetchLive(0); });

})();
