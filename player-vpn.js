/**
 * VPN الميزو في مشغل الكمبيوتر: الزر والنافذة. الاتصال نفسه في electron/vpn.js، ومنه تصل الحالة رموزاً.
 * النصوص والترتيب نفسها في VpnDialog وVpn بأندرويد. في المتصفح العادي لا يظهر شيء.
 */
(function () {
    'use strict';
    const api = window.electronAPI && window.electronAPI.vpn;
    if (!api) return;

    let v = { state: 'off', on: false, pick: 'auto', ready: false, accepted: true, moved: 0, exits: [], exit: null };
    let moved = -1, box = null, opener = null, loading = false, failed = false;
    const watchers = new Set();
    const L = (ar, en) => mzL(ar, en);
    const esc = (s) => mzEsc(String(s == null ? '' : s));

    // ---------------------------------------------------------------- الأسماء والنصوص

    const names = {};
    function where(e) {
        if (!e) return '';
        const lang = mzEn() ? 'en' : 'ar';
        try {
            names[lang] = names[lang] || new Intl.DisplayNames([lang], { type: 'region' });
            const n = names[lang].of(e.country);
            if (n && n !== e.country) return n;
        } catch (x) { }
        return e.name || e.country;
    }
    const at = (id) => where(v.exits.find((e) => e.id === id) || v.exit) || 'VPN';

    function stepText() {
        const s = v.step || {};
        switch (s.k) {
            case 'choose': return L('جارٍ اختيار أسرع دولة…', 'Choosing the fastest country…');
            case 'to': return L('جارٍ الاتصال بخادم ' + at(s.at) + '…', 'Connecting to ' + at(s.at) + '…');
            case 'check': return L('جارٍ التأكد من سيرفر اشتراكك…', 'Checking your subscription server…');
            default: return L('جارٍ تجهيز الاتصال…', 'Getting ready…');
        }
    }

    function noteText() {
        const n = v.note;
        if (!n) return '';
        const x = at(n.at);
        switch (n.k) {
            case 'list': return L('تعذر الوصول إلى خوادم VPN. أعد المحاولة بعد قليل.', 'Could not reach the VPN servers. Try again in a moment.');
            case 'offline': return L('لا يوجد اتصال بالإنترنت.', 'No internet connection.');
            case 'none': return L('لا يرد أي خادم VPN الآن. أعد المحاولة بعد قليل.', 'No VPN server is answering now. Try again in a moment.');
            case 'dead': return L('خادم ' + x + ' لا يرد الآن. اختر دولة أخرى أو «الأسرع تلقائيًا».', x + ' is not answering now. Choose another country or “Fastest (automatic)”.');
            case 'down': return L('اتصل VPN، لكن سيرفر اشتراكك لا يرد عبره الآن. قد يكون السيرفر متوقفًا مؤقتًا.', 'The VPN is connected, but your subscription server does not answer through it now. The server may be down for a while.');
            case 'refused': return L('اتصل VPN، لكن سيرفر اشتراكك لا يقبل خادم ' + x + '. اختر دولة أخرى أو «الأسرع تلقائيًا».', 'The VPN is connected, but your subscription server does not accept ' + x + '. Choose another country or “Fastest (automatic)”.');
            case 'lost': return L('انقطع الاتصال بخادم ' + x + '. نعيد المحاولة تلقائيًا.', 'Lost the connection to ' + x + '. Trying again automatically.');
            default: return L('تعذر تشغيل VPN. أعد المحاولة بعد قليل.', 'Could not start the VPN. Try again in a moment.');
        }
    }

    // ---------------------------------------------------------------- الحالة

    function take(x) {
        if (!x) return v;
        v = x;
        if (moved >= 0 && v.moved > moved && v.exit) showToast(L('انتقل VPN تلقائيًا إلى ' + where(v.exit), 'The VPN moved to ' + where(v.exit)), 'info', 3500);
        moved = v.moved;
        paintButtons();
        paint();
        [...watchers].forEach((f) => { try { f(); } catch (e) { console.error(e); } });
        return v;
    }
    const call = (op, arg) => api(op, arg).then(take).catch((e) => { console.error('[VPN]', op, e); return v; });
    const power = () => v.state === 'off' ? call('connect', v.pick) : call('off');

    /** أسماء سيرفرات الاشتراك وحدها: ما يمر عبر VPN. */
    function hosts() {
        const all = new Set();
        const add = (u) => { try { all.add(new URL(u).hostname.toLowerCase()); } catch (e) { } };
        try {
            Object.values(MZ_DEFAULT_SERVER_HOSTS).forEach(add);
            Object.values(mzRemoteHosts() || {}).forEach(add);
            getSavedAccounts().forEach((a) => a && add(a.host));
            add(mzHostNow());
        } catch (e) { console.warn('[VPN] hosts', e); }
        api('hosts', [...all]).catch(() => { });
    }

    // بعد الاتصال: هل يرد سيرفر الاشتراك من هذه الدولة؟ بلا حساب مفتوح لا نسأل أحداً
    window.electronAPI.onVpnCheck(async (n) => {
        let refused = false;
        try {
            if (state.username && state.password) refused = ['blocked', 'unreach', 'vpn', 'exit'].includes((await mzAskAccount(mzHostNow(), state.username, state.password, state.userInfo)).why);
        } catch (e) { console.warn('[VPN] check', e); }
        api('checked', { n, refused }).catch(() => { });
    });
    window.electronAPI.onVpnState(take);
    window.addEventListener('online', () => { api('net').catch(() => { }); });

    // ---------------------------------------------------------------- الزر

    const COLOR = { on: 'is-on', lost: 'is-lost', connecting: 'is-busy' };
    function paintButtons() {
        document.body.classList.toggle('mz-vpn-ready', !!v.ready);
        document.querySelectorAll('[data-mz-vpn]').forEach((b) => {
            b.hidden = !v.ready;
            b.classList.remove('is-on', 'is-lost', 'is-busy');
            if (COLOR[v.state]) b.classList.add(COLOR[v.state]);
            b.title = v.state === 'on' ? L('VPN متصل بخادم ' + where(v.exit), 'VPN, connected to ' + where(v.exit)) : 'VPN';
            b.setAttribute('aria-label', b.title);
        });
    }
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-mz-vpn]')) open(); });

    // ---------------------------------------------------------------- النافذة

    const flag = (e) => `<img src="photo/flags/${/^[A-Z]{2}$/.test(e.country) ? e.country.toLowerCase() : 'xx'}.webp" alt="" onerror="this.outerHTML='<i class=&quot;fas fa-shield-halved&quot;></i>'">`;

    function load() {
        loading = true;
        failed = false;
        call('look').then(() => { loading = false; failed = !v.exits.length; paint(); });
    }

    function open() {
        if (box) return;
        opener = document.activeElement;
        box = document.createElement('div');
        box.className = 'mz-vpn-overlay';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-label', 'VPN');
        box.dir = mzEn() ? 'ltr' : 'rtl';
        box.innerHTML = `<div class="mzv-card">
            <div class="mzv-head"><i class="fas fa-shield-halved"></i>
                <div><h3>${L('VPN الميزو', 'ALmEz0 VPN')}</h3><p>${L('يفتح سيرفرك في البلدان وعلى الشبكات التي تمنعه', 'Opens your server in countries and on networks that block it')}</p></div>
                <button type="button" class="mzv-close" aria-label="${L('إغلاق', 'Close')}"><i class="fas fa-xmark"></i></button></div>
            <div class="mzv-body">
                <div class="mzv-status">
                    <button type="button" class="mzv-power"><svg viewBox="0 0 100 100" aria-hidden="true">
                        <circle class="ring" cx="50" cy="50" r="46"/><circle class="spin" cx="50" cy="50" r="46"/>
                        <path class="sign" d="M35.4 39.5a20 20 0 1 0 29.2 0M50 28v21"/></svg></button>
                    <div class="mzv-state" role="status"></div><div class="mzv-at"></div><p class="mzv-hint"></p>
                </div>
                <div class="mzv-side"><h4>${L('اختر الدولة', 'Choose a country')}</h4><div class="mzv-list"></div></div>
            </div>
            <div class="mzv-foot">${L('يمر عبر VPN سيرفر اشتراكك وحده، ولا يتغير شيء في بقية برامج جهازك.', 'Only your subscription server goes through the VPN. Nothing changes for the other programs on your computer.')}</div>
        </div>`;
        box.addEventListener('click', (e) => {
            if (e.target === box || e.target.closest('.mzv-close')) { close(); return; }
            if (e.target.closest('.mzv-power')) { power(); return; }
            const row = e.target.closest('[data-id]');
            if (!row) return;
            const id = row.dataset.id;
            if (id === '!') { if (!loading) { load(); paint(); } return; }
            if (id === '?' || (v.state === 'on' && v.accepted && v.exit && v.exit.id === id && v.pick === id)) return;
            call('connect', id);
        });
        document.body.appendChild(box);
        load();
        paint();
        const p = box.querySelector('.mzv-power');
        if (window.__mizoKeyboardNav && window.mzTvFocus) window.mzTvFocus(p); else p.focus({ preventScroll: true });
    }

    function close() {
        if (!box) return false;
        box.remove();
        box = null;
        if (window.mzRefocus) window.mzRefocus(opener);
        return true;
    }

    function put(el, text) { if (el.textContent !== text) el.textContent = text; }

    function paint() {
        if (!box) return;
        const s = v.state, note = noteText(), $ = (c) => box.querySelector(c);
        box.dataset.state = s;
        $('.mzv-power').setAttribute('aria-label', s === 'off' ? L('تشغيل VPN', 'Turn on VPN') : L('إيقاف VPN', 'Turn off VPN'));
        put($('.mzv-state'), s === 'on' ? L('متصل', 'Connected') : s === 'connecting' ? L('جارٍ الاتصال…', 'Connecting…')
            : s === 'lost' ? L('انقطع الاتصال', 'Connection lost') : L('غير متصل', 'Not connected'));
        const here = (s === 'on' || s === 'lost') && v.exit, atBox = $('.mzv-at'), key = here ? v.exit.country : '';
        if (atBox.dataset.key !== key) { atBox.dataset.key = key; atBox.innerHTML = here ? flag(v.exit) + '<span>' + esc(where(v.exit)) + '</span>' : ''; }
        put($('.mzv-hint'), s === 'connecting' ? stepText() : note ? note
            : s === 'on' ? L('قوائم سيرفرك وبثه تمر الآن من هناك.', 'Your server\'s lists and streams now go through there.')
                : v.pick === 'auto' ? L('اضغط زر التشغيل، ونختار لك أسرع دولة.', 'Press the power button and we pick the fastest country for you.')
                    : L('اضغط زر التشغيل للاتصال، أو اختر دولة أخرى.', 'Press the power button to connect, or choose another country.'));
        $('.mzv-hint').classList.toggle('is-note', !!note && s !== 'connecting');
        rows();
    }

    function rows() {
        const list = box.querySelector('.mzv-list');
        const want = v.exits.length ? 'auto,' + v.exits.map((e) => e.id).join() : failed ? '!' : '?';
        if (list.dataset.key !== want) {
            const had = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
            list.dataset.key = want;
            const row = (id, icon, name, sub) => `<button type="button" class="mzv-row" data-id="${esc(id)}">${icon}<span class="mzv-text"><b>${esc(name)}</b><small>${esc(sub)}</small></span><span class="mzv-ping"></span>${id === 'auto' || !v.exits.length ? '' : '<span class="mzv-bars"><i></i><i></i><i></i><i></i></span>'}</button>`;
            list.innerHTML = v.exits.length
                ? row('auto', '<i class="fas fa-bolt"></i>', L('الأسرع تلقائيًا', 'Fastest (automatic)'), L('ينتقل وحده إلى دولة أخرى إذا توقفت', 'Moves to another country by itself if one stops'))
                    + v.exits.map((e) => row(e.id, flag(e), where(e), '')).join('')
                : failed ? row('!', '<i class="fas fa-rotate-right"></i>', L('تعذر تحميل قائمة الدول', 'Could not load the countries'), L('اضغط هنا للمحاولة من جديد', 'Press here to try again'))
                    : row('?', '<i class="fas fa-spinner fa-spin"></i>', L('جارٍ تحميل الدول…', 'Loading the countries…'), '');
            if (had) { const again = [...list.children].find((r) => r.dataset.id === had) || list.firstElementChild; if (again) again.focus({ preventScroll: true }); }
        }
        if (!v.exits.length) return;
        const auto = v.pick === 'auto', s = v.state;
        for (const r of list.children) {
            const ping = r.querySelector('.mzv-ping');
            if (r.dataset.id === 'auto') {
                r.classList.toggle('is-here', auto && s !== 'off');
                put(ping, auto && s === 'on' ? L('متصل', 'On') : '');
                continue;
            }
            const e = v.exits.find((x) => x.id === r.dataset.id), here = !!v.exit && v.exit.id === e.id && (s === 'on' || s === 'lost');
            r.classList.toggle('is-here', here || (!auto && s === 'connecting' && v.pick === e.id));
            r.classList.toggle('is-on', here && s === 'on');
            r.classList.toggle('is-dead', e.ping < 0);
            put(ping, e.ping > 0 ? '\u2066' + e.ping + ' ms\u2069' : e.ping < 0 ? L('لا يرد', 'No answer') : '');
            r.querySelector('.mzv-bars').dataset.n = e.ping <= 0 ? 0 : e.ping < 90 ? 4 : e.ping < 160 ? 3 : e.ping < 280 ? 2 : 1;
            put(r.querySelector('small'), here && s === 'on' ? L('متصل الآن', 'Connected now') : e.city || e.name);
        }
    }

    // ---------------------------------------------------------------- لبقية المشغل

    window.MizoVpn = {
        available: () => !!v.ready,
        on: () => !!v.on,
        state: () => v.state,
        accepted: () => v.accepted,
        where: () => where(v.exit),
        country: () => (v.exit ? v.exit.country : ''),
        others: () => v.exits.length > 1,
        step: stepText,
        note: noteText,
        connect: () => call('connect', v.pick),
        another: () => call('another'),
        off: () => call('off'),
        /** سبب آخر انقطاع من خادم VPN نفسه، أو فارغ. */
        trouble: () => api('get').then((x) => x.trouble, () => ''),
        /** يتغير مع كل دولة: السيرفر يرى عنواناً جديداً. */
        tag: () => (v.on ? '|vpn:' + (v.exit ? v.exit.id : '') : ''),
        watch: (f) => { watchers.add(f); return () => watchers.delete(f); },
        ready: (n) => { api('ready', n).then(take, () => { }); },
        hosts, open, back: close
    };
    hosts();
    call('get');
})();
