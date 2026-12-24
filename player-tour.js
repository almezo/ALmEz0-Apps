/* جولة المشغل — برنامج الكمبيوتر (نفس خطوات وكلام PlayerTour.java في أندرويد؛ أي تعديل هنا يتعدل هناك).
 * مرة وحدة في الشاشة الرئيسية بعد كل تحديث للبرنامج، وترجع تطلع لما تتبدل الخطوات (STEPS_VERSION)،
 * وفي نفس النسخة ما ترجعش إلا من زر «إعادة جولة المشغل» في الملف الشخصي.
 * - الكيبورد/الريموت: الأسهم بين «التالي» و«تخطي»، Enter يضغط، Escape/رجوع = تخطي. المفاتيح تتمسك قبل محرك
 *   تنقل الريموت في splayer.js (capture على document) فما توصلش للشاشة اللي ورا.
 * - ما نستعملوش inert على الصفحة (علقة inert = البرنامج «يتجمد» للماوس، شوف ملاحظات Electron).
 * ES2019 فقط (بدون ?. و ??).
 */
(function () {
    'use strict';
    // قرار المالك (2026-12-22): مرة وحدة بعد كل تحديث للبرنامج، وترجع تطلع لما تتبدل الخطوات.
    // أي تعديل في الخطوات أو كلامها = زيد STEPS_VERSION هنا وفي PlayerTour.java (نفس الرقم).
    var STEPS_VERSION = 1;
    var KEY = 'mz_player_tour_done_for';
    var OLD_KEY = 'mz_player_tour_done_v1';
    var REPLAY = 'mz_player_tour_replay';

    function en() { return !!(window.MizoLang && window.MizoLang.isEnglish && window.MizoLang.isEnglish()); }
    function stamp() {
        var ver = '';
        try { ver = (window.electronAPI && window.electronAPI.appVersion) || window.MZ_APP_VERSION || ''; } catch (e) { }
        return String(ver) + ':' + STEPS_VERSION;
    }
    function isDone() { try { return localStorage.getItem(KEY) === stamp(); } catch (e) { return true; } }
    function markDone() {
        try { localStorage.setItem(KEY, stamp()); localStorage.removeItem(OLD_KEY); sessionStorage.removeItem(REPLAY); } catch (e) { }
    }
    function replayWanted() { try { return sessionStorage.getItem(REPLAY) === '1'; } catch (e) { return false; } }

    var STEPS = [
        { ids: [], ar: 'أهلًا بك في مشغل الميزو 👋\nدعنا نُريك مكان كل شيء في أقل من دقيقة.',
            en: 'Welcome to the Almezo player 👋\nLet us show you where everything is, in under a minute.' },
        { sel: ['#dashboard-screen .dash-cards-wrapper'], ar: 'هنا البث المباشر والأفلام والمسلسلات.\nوالسهم الدائري في كل بطاقة يحدّث القائمة إن كان فيها جديد.',
            en: 'Live TV, movies and series are here.\nThe round arrow on each card refreshes its list when something new is added.' },
        { sel: ['#mzExpiryBar'], ar: 'هنا ترى المدة المتبقية في اشتراكك، وزر التجديد يرسل إلينا رسالة واتساب جاهزة.',
            en: 'See how long your subscription has left. The renew button sends us a ready WhatsApp message.' },
        { sel: ['#navAccountsBtn'], ar: 'قوائم التشغيل: للتبديل بين سيرفراتك أو إضافة سيرفر جديد.',
            en: 'Playlists: switch between your servers or add a new one.' },
        { sel: ['#navDownloadsBtn'], ar: 'التنزيلات: شاهد الأفلام والحلقات التي نزّلتها حتى دون إنترنت.',
            en: 'Downloads: watch the movies and episodes you saved, even without internet.' },
        { sel: ['#navThemes'], ar: 'الثيمات: غيّر شكل المشغل، ويمكنك وضع صورتك الخاصة.',
            en: "Themes: change the player's look, or use your own photo." },
        { sel: ['#mzClock'], ar: 'الوقت والطقس ومواعيد الصلاة في مدينتك.\nاضغط عليها لترى التفاصيل.',
            en: 'Time, weather and prayer times for your city.\nClick them to see the details.' },
        { sel: ['#mzMatchesBtn', '#mzNotifBtn'], ar: 'كرة القدم: مواعيد المباريات وتذكير قبل بدايتها.\nوالجرس: إشعارات الميزو وأخبارها.',
            en: 'The ball: match times and a reminder before kick-off.\nThe bell: Almezo notifications and news.' },
        { sel: ['#mizoSpeedBtn'], ar: 'قياس السرعة: اعرف سرعة الإنترنت لديك قبل المشاهدة.',
            en: 'Speed test: check your internet speed before you watch.' },
        { sel: ['#aiFloatingTrigger'], ar: 'المساعد الذكي: اسأله عن فيلم أو عن أي مشكلة.',
            en: 'The smart assistant: ask it about a movie or any problem.' },
        { sel: ['#mizoFeedbackBtn'], ar: 'زر الرسالة: أرسل رأيك أو بلّغ عن مشكلة، وتصلنا فورًا.\nويمكنك إعادة الجولة من الملف الشخصي.',
            en: 'The message button: send your feedback or report a problem straight to us.\nYou can replay this tour from your profile.' }
    ];

    function shown(el) {
        if (!el || !el.getClientRects().length) return false;
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
        var r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
    }
    function targets(step) {
        var out = [];
        (step.sel || []).forEach(function (s) { var el = document.querySelector(s); if (shown(el)) out.push(el); });
        return out;
    }

    function css() {
        if (document.getElementById('mzTourCss')) return;
        var st = document.createElement('style');
        st.id = 'mzTourCss';
        st.textContent =
            '#mzTour{position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999990;font-family:"Tajawal","Cairo",sans-serif;opacity:0;transition:opacity .2s}' +
            '#mzTour.on{opacity:1}' +
            '#mzTour .mzt-hole{position:fixed;border-radius:16px;border:3px solid #22c55e;box-shadow:0 0 0 200vmax rgba(0,0,0,.77);pointer-events:none}' +
            '#mzTour .mzt-hole.none{border:0;left:50%;top:50%;width:0;height:0}' +
            '#mzTour .mzt-box{position:fixed;width:460px;max-width:calc(100vw - 28px);box-sizing:border-box;background:#141a22;border:2px solid #22c55e;border-radius:18px;padding:14px 18px 16px;box-shadow:0 18px 50px rgba(0,0,0,.55)}' +
            '#mzTour .mzt-count{color:#94a3b8;font-size:13px;font-weight:700}' +
            '#mzTour .mzt-msg{color:#fff;font-size:17px;font-weight:700;line-height:1.65;margin-top:6px;white-space:pre-line}' +
            '#mzTour .mzt-row{display:flex;gap:12px;margin-top:16px}' +
            '#mzTour button{flex:1;height:48px;border-radius:12px;font:800 16px "Tajawal","Cairo",sans-serif;color:#fff;cursor:pointer;outline:none;border:1px solid rgba(255,255,255,.2);background:#2b3340}' +
            '#mzTour button.mzt-next{flex:1.4;background:#22c55e;border-color:#22c55e}' +
            '#mzTour button:hover{filter:brightness(1.1)}' +
            '#mzTour button:focus-visible,#mzTour button.kb{box-shadow:0 0 0 3px #fff}' +
            '#mzTour button.mzt-next:focus-visible,#mzTour button.mzt-next.kb{background:linear-gradient(#34d96f,#16a34a)}' +
            '.mz-tour-replay{display:inline-flex;align-items:center;gap:10px;margin:22px auto 0;padding:0 22px;height:48px;border-radius:12px;background:#2b3340;border:1px solid rgba(255,255,255,.2);color:#fff;font:800 16px "Tajawal","Cairo",sans-serif;cursor:pointer}' +
            '.mz-tour-replay i{color:#22c55e}' +
            '.mz-tour-replay:hover,.mz-tour-replay:focus-visible,.mz-tour-replay.tv-focused{background:#4b5563;outline:none;box-shadow:0 0 0 3px #fff}';
        document.head.appendChild(st);
    }

    var root = null, hole = null, box = null, cnt = null, msg = null, nextBtn = null, skipBtn = null;
    var list = [], pos = 0, prevFocus = null;

    function open() {
        css();
        list = STEPS.filter(function (s) { return !s.sel || targets(s).length; });
        root = document.createElement('div');
        root.id = 'mzTour';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        hole = document.createElement('div'); hole.className = 'mzt-hole';
        box = document.createElement('div'); box.className = 'mzt-box';
        box.dir = en() ? 'ltr' : 'rtl';
        cnt = document.createElement('div'); cnt.className = 'mzt-count';
        msg = document.createElement('div'); msg.className = 'mzt-msg';
        var row = document.createElement('div'); row.className = 'mzt-row';
        nextBtn = document.createElement('button'); nextBtn.type = 'button'; nextBtn.className = 'mzt-next';
        skipBtn = document.createElement('button'); skipBtn.type = 'button'; skipBtn.className = 'mzt-skip';
        skipBtn.textContent = en() ? 'Skip' : 'تخطي';
        row.appendChild(nextBtn); row.appendChild(skipBtn);
        box.appendChild(cnt); box.appendChild(msg); box.appendChild(row);
        root.appendChild(hole); root.appendChild(box);
        // الضغط على الجزء المغمق ما يوصلش للي تحته
        root.addEventListener('mousedown', function (e) { if (!box.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
        root.addEventListener('click', function (e) { if (!box.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
        nextBtn.addEventListener('click', function () { go(pos + 1); });
        skipBtn.addEventListener('click', close);
        prevFocus = document.activeElement;
        try { if (prevFocus && prevFocus.blur) prevFocus.blur(); } catch (e) { }
        document.body.appendChild(root);
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', place);
        setTimeout(function () { if (root) root.classList.add("on"); }, 20);
        // لو طلع صندوق تحديث أو تبدّلت الشاشة والجولة مفتوحة: نوقفوها بلا ما نسجلوها «انتهت»، ونرجعوا نستنوا
        clearInterval(guard);
        guard = setInterval(function () { if (root && blocked()) suspend(); }, 500);
        go(0);
    }
    var guard = null;
    function blocked() {
        if (document.getElementById('almezo-inapp-update-overlay') || document.getElementById('almezo-update-result')) return true;
        var dash = document.getElementById('dashboard-screen');
        return !dash || dash.classList.contains('hidden') || !shown(dash);
    }
    function detach() {
        clearInterval(guard);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', place);
        var r = root;
        root = null;
        return r;
    }
    function suspend() {
        var r = detach();
        if (r && r.parentNode) r.parentNode.removeChild(r);
        try { sessionStorage.setItem(REPLAY, '1'); } catch (e) { }
        watch();
    }

    function go(p) {
        while (p > 0 && p < list.length && !targets(list[p]).length) p++;
        if (p >= list.length) { close(); return; }
        pos = p;
        var s = list[p], last = p === list.length - 1, E = en();
        cnt.textContent = E ? (p + 1) + ' of ' + list.length : (p + 1) + ' من ' + list.length;
        msg.textContent = E ? s.en : s.ar;
        nextBtn.textContent = p === 0 ? (E ? 'Start the tour' : 'ابدأ الجولة') : last ? (E ? 'Got it, enjoy!' : 'حسنًا، استمتع!') : (E ? 'Next' : 'التالي');
        skipBtn.style.display = last ? 'none' : '';
        place();
        focusBtn(nextBtn);
    }

    function focusBtn(b) {
        nextBtn.classList.remove('kb'); skipBtn.classList.remove('kb');
        if (window.__mizoKeyboardNav) b.classList.add('kb');
        try { b.focus({ preventScroll: true }); } catch (e) { }
    }

    function place() {
        if (!root) return;
        var s = list[pos], els = targets(s), W = window.innerWidth, H = window.innerHeight;
        var bw = Math.min(460, W - 28), margin = 14, gap = 14;
        box.style.width = bw + 'px';
        var bh = box.offsetHeight;
        if (!els.length) {
            hole.className = 'mzt-hole none';
            hole.style.cssText = '';
            box.style.left = Math.round((W - bw) / 2) + 'px';
            box.style.top = Math.round((H - bh) / 2) + 'px';
            return;
        }
        var L = 1e9, T = 1e9, R = -1e9, B = -1e9;
        els.forEach(function (el) {
            var r = el.getBoundingClientRect();
            L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom);
        });
        var pad = 8;
        L = Math.max(L - pad, 4); T = Math.max(T - pad, 4); R = Math.min(R + pad, W - 4); B = Math.min(B + pad, H - 4);
        hole.className = 'mzt-hole';
        hole.style.left = L + 'px'; hole.style.top = T + 'px';
        hole.style.width = (R - L) + 'px'; hole.style.height = (B - T) + 'px';
        var x = Math.max(margin, Math.min((L + R) / 2 - bw / 2, W - margin - bw)), y;
        if (B + gap + bh <= H - margin) y = B + gap;
        else if (T - gap - bh >= margin) y = T - gap - bh;
        else y = Math.max(margin, Math.min(B - bh - gap, H - margin - bh));
        box.style.left = Math.round(x) + 'px';
        box.style.top = Math.round(y) + 'px';
    }

    function onKey(e) {
        if (!root) return;
        // صندوق التحديث طلع قبل ما يلحقه الفحص الدوري: الزر يخص الصندوق، والجولة تتوقف بلا «انتهت»
        if (blocked()) { suspend(); return; }
        var k = e.key, code = e.keyCode;
        var isBack = k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || k === 'Backspace' || code === 27 || code === 461 || code === 10009 || code === 4 || code === 8;
        var arrow = /^Arrow(Left|Right|Up|Down)$/.test(k) || (code >= 37 && code <= 40) || k === 'Tab';
        var enter = k === 'Enter' || code === 13 || k === ' ';
        if (!isBack && !arrow && !enter) return;
        e.preventDefault(); e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        window.__mizoKeyboardNav = true;
        if (isBack) { close(); return; }
        if (enter && e.repeat) return;   // ضغطة طويلة على «موافق» ما تقلبش كل الخطوات مرة وحدة
        if (enter) { (document.activeElement === skipBtn ? skipBtn : nextBtn).click(); return; }
        if (skipBtn.style.display === 'none') { focusBtn(nextBtn); return; }
        focusBtn(document.activeElement === nextBtn ? skipBtn : nextBtn);
    }

    function close() {
        if (!root) return;
        markDone();
        var r = detach();
        r.classList.remove('on');
        setTimeout(function () {
            if (r.parentNode) r.parentNode.removeChild(r);
            var first = document.getElementById('cardLive');
            if (first && window.__mizoKeyboardNav && typeof window.mzTvFocus === 'function') window.mzTvFocus(first);
        }, 200);
        watch();
    }

    // ------------------------------------------------------------ متى تبدا
    // الرئيسية ظاهرة، والنافذة عليها التركيز، وما فيش حاجة مغطية البطاقات (صندوق تحديث، دخول، تنبيه...)
    function ready() {
        var dash = document.getElementById('dashboard-screen');
        if (!dash || dash.classList.contains('hidden') || !shown(dash)) return false;
        if (document.hidden || (document.hasFocus && !document.hasFocus())) return false;
        var card = document.getElementById('cardLive');
        if (!shown(card)) return false;
        var r = card.getBoundingClientRect();
        var top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top || !dash.contains(top)) return false;
        if (document.querySelector('.swal2-container, .mz-notif-panel.open')) return false;
        if (blocked()) return false;
        return true;
    }

    var timer = null, okSince = 0;
    function watch() {
        clearInterval(timer);
        if (isDone() && !replayWanted()) return;
        okSince = 0;
        timer = setInterval(function () {
            if (root) { clearInterval(timer); return; }
            if (isDone() && !replayWanted()) { clearInterval(timer); return; }
            if (!ready()) { okSince = 0; return; }
            if (!okSince) { okSince = Date.now(); return; }
            if (Date.now() - okSince < 1200) return;   // الرئيسية مستقرة شوية قبل ما نبدو
            clearInterval(timer);
            try { sessionStorage.removeItem(REPLAY); } catch (e) { }
            open();
        }, 400);
    }

    function replay() {
        try { sessionStorage.setItem(REPLAY, '1'); } catch (e) { }
        if (typeof window.showScreen === 'function') window.showScreen('dashboard-screen');
        watch();
    }

    function bindReplayButton() {
        var b = document.getElementById('mzTourReplay');
        if (b && !b.__mzBound) { b.__mzBound = true; b.addEventListener('click', replay); css(); }
    }

    window.MizoTour = { replay: replay, start: function () { if (!root) open(); } };
    // تطبيق أندرويد عنده جولته الأصلية (PlayerTour.java)؛ صفحة الويب فيه مخفية ورا المشغل
    function androidApp() {
        try {
            return !!(window.AndroidNativeBridge || (window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android'));
        } catch (e) { return false; }
    }
    function boot() { if (androidApp()) return; bindReplayButton(); watch(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
