// Apply before styles and first paint, including on direct links to a product.
(function () {
    'use strict';
    var root = document.documentElement;
    var key = 'mz.site.performance';
    function preference(value) {
        return value === 'lite' || value === 'full' ? value : 'auto';
    }
    function readMode() {
        try { return preference(localStorage.getItem(key)); }
        catch (_) { return 'auto'; }
    }
    function television() {
        if (/android[ _-]?tv|tv[ _-]?box|mi[ _-]?box|google[ _-]?tv|smart[ _-]?tv|fire[ _-]?tv|shield[ _-]?tv|\baft[a-z0-9]*\b|hbbtv|tizen|webos|bravia|crkey|shield android tv|appletv|pov_tv|netcast\.tv|viera|boxee|roku|\bdtv\b|large screen/i.test(navigator.userAgent)) return true;
        return !!(window.screen && screen.width >= 1920 && screen.height >= 1080 &&
            navigator.maxTouchPoints === 0 && window.matchMedia &&
            matchMedia('(hover: none) and (pointer: none)').matches);
    }
    var mode = readMode();
    function apply() {
        var style = mode === 'auto' ? 'balanced' : mode;
        root.setAttribute('data-site-performance', style);
        if (style === 'lite' || (style === 'balanced' && television())) root.setAttribute('data-skip-intro', '');
        else root.removeAttribute('data-skip-intro');
        var controls = document.getElementById('sitePerformance');
        if (!controls) return;
        var buttons = controls.querySelectorAll('button');
        for (var i = 0; i < buttons.length; i++) {
            buttons[i].setAttribute('aria-pressed', String(buttons[i].value === mode));
        }
        if (!document.getElementById('sitePerformanceHint')) return;
        document.getElementById('sitePerformanceHint').textContent = style === 'balanced'
            ? 'عرض متوازن بمؤثرات أخف'
            : style === 'lite' ? 'الأداء الخفيف مفعّل لتقليل مؤثرات الشاشة'
            : 'الجودة الكاملة مفعّلة';
    }
    apply();
    document.addEventListener('DOMContentLoaded', function () {
        var controls = document.getElementById('sitePerformance');
        if (!controls) return;
        apply();
        controls.addEventListener('click', function (event) {
            var button = event.target;
            while (button && button !== controls && button.tagName !== 'BUTTON') button = button.parentNode;
            if (!button || button === controls) return;
            mode = preference(button.value);
            apply();
            try { localStorage.setItem(key, mode); }
            catch (_) {
                var hint = document.getElementById('sitePerformanceHint');
                if (hint) hint.textContent += ' لهذه الصفحة فقط';
            }
        });
    });
    window.addEventListener('storage', function (event) {
        if (event.key === key || event.key === null) { mode = readMode(); apply(); }
    });
})();
