/**
 * جدول المباريات داخل مشغل الميزو (الويب وبرنامج الكمبيوتر): كرة ⚽ بيضاء وسوداء بجانب المساعد والجرس.
 *
 * البيانات: وثيقة واحدة عامة sports/schedule يكتبها السيرفر (functions/sports.js) من ESPN كل
 * ساعتين، والنتائج المباشرة كل 5 دقائق أثناء المباريات. طلب REST واحد بلا تسجيل دخول.
 *
 * - "شاهد الآن": يبحث عن القناة الناقلة في قنوات اشتراك العميل نفسه ويشغّلها، وإن لم يجد
 *   تطابقاً مؤكداً يفتح البث المباشر مع البحث عن اسم القناة (لا نشغّل قناة خاطئة).
 * - "ذكّرني": إشعار محلي قبل المباراة بـ15 دقيقة (للعميل وحده، للمباريات التي يختارها).
 * ملاحظة: بلا ?. ولا ?? ولا :focus-visible — المتصفحات القديمة في أجهزة التلفاز (TX9) تتجاهلها.
 */
(function () {
    'use strict';

    var DOC_URL = 'https://firestore.googleapis.com/v1/projects/almez0-servers/databases/(default)/documents/sports/schedule';
    var LIBYA_OFFSET = 2 * 3600 * 1000;
    var REM_KEY = 'mz_match_reminders';
    var REMIND_BEFORE = 15 * 60 * 1000;
    var schedule = null, loadedAt = 0, loading = null;
    var activeDay = null, onlyStar = true;
    var lastFocus = null;
    // كرة قدم كلاسيكية بالأبيض والأسود (نفس nat_soccer_ball.xml في المشغل الأصلي)
    var BALL_SVG = '<svg class="mz-ball-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true"><defs><clipPath id="mzBallClip"><path d="M50,2 A48,48 0 1,1 49.99,2 Z"/></clipPath><radialGradient id="mzBallShade" cx="0.36" cy="0.3" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient></defs><path fill="#fff" d="M50,2 A48,48 0 1,1 49.99,2 Z"/><g clip-path="url(#mzBallClip)"><path fill="#111827" d="M50.00,23.00 L37.64,14.02 L42.36,-0.52 L57.64,-0.52 L62.36,14.02 Z M75.68,41.66 L80.40,27.12 L95.68,27.12 L100.41,41.66 L88.04,50.64 Z M65.87,71.84 L81.15,71.84 L85.88,86.38 L73.51,95.36 L61.15,86.38 Z M34.13,71.84 L38.85,86.38 L26.49,95.36 L14.12,86.38 L18.85,71.84 Z M24.32,41.66 L11.96,50.64 L-0.41,41.66 L4.32,27.12 L19.60,27.12 Z"/><path fill="none" stroke="#111827" stroke-width="2.2" stroke-linecap="round" d="M50.00,35.00 L50.00,23.00 M64.27,45.36 L75.68,41.66 M58.82,62.14 L65.87,71.84 M41.18,62.14 L34.13,71.84 M35.73,45.36 L24.32,41.66 M62.36,14.02 L80.40,27.12 M42.36,-0.52 L42.52,0.56 M57.64,-0.52 L57.48,0.56 M88.04,50.64 L81.15,71.84 M95.68,27.12 L94.71,27.61 M100.41,41.66 L99.33,41.83 M61.15,86.38 L38.85,86.38 M85.88,86.38 L85.11,85.60 M73.51,95.36 L73.01,94.39 M18.85,71.84 L11.96,50.64 M26.49,95.36 L26.99,94.39 M14.12,86.38 L14.89,85.60 M19.60,27.12 L37.64,14.02 M-0.41,41.66 L0.67,41.83 M4.32,27.12 L5.29,27.61"/></g><path fill="#111827" d="M50.00,35.00 L64.27,45.36 L58.82,62.14 L41.18,62.14 L35.73,45.36 Z"/><path fill="url(#mzBallShade)" d="M50,2 A48,48 0 1,1 49.99,2 Z"/><path fill="none" stroke="#111827" stroke-width="2.4" d="M50,2 A48,48 0 1,1 49.99,2 Z"/></svg>';
    var WEEK_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    var WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    function isEn() { try { return !!(window.MizoLang && window.MizoLang.isEnglish()); } catch (e) { return false; } }
    function L(ar, en) { return isEn() ? en : ar; }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
        });
    }
    function libyaDay(ms) { return new Date(ms + LIBYA_OFFSET).toISOString().slice(0, 10); }
    function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
    function hhmm(ms) { return new Date(ms + LIBYA_OFFSET).toISOString().slice(11, 16); }
    function teamName(t) { return isEn() ? (t.n || t.ar) : (t.ar || t.n); }
    function dayLabel(day) {
        var d = new Date(Date.parse(day + 'T00:00:00Z'));
        return (isEn() ? WEEK_EN : WEEK_AR)[d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1);
    }
    function allOfDay(day) { return (schedule && schedule.days && schedule.days[day]) || []; }

    // ------------------------------------------------------------------ البيانات

    function load(force) {
        if (!force && schedule && Date.now() - loadedAt < 4 * 60 * 1000) return Promise.resolve(schedule);
        if (loading) return loading;
        loading = fetch(DOC_URL, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (doc) {
            var raw = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue;
            var s = raw ? JSON.parse(raw) : null;
            if (s && s.days) { schedule = s; loadedAt = Date.now(); }
            loading = null;
            return schedule;
        }).catch(function (e) {
            loading = null;
            if (schedule) return schedule;
            throw e;
        });
        return loading;
    }

    function dayList(day) {
        var list = allOfDay(day);
        return onlyStar ? list.filter(function (m) { return m.imp >= 7; }) : list;
    }

    function importantToday() {
        var today = libyaDay(Date.now());
        var list = (schedule && schedule.days && schedule.days[today]) || [];
        var n = 0, live = false;
        list.forEach(function (m) {
            if (m.imp < 7 || m.st === 'post') return;
            n++;
            if (m.st === 'in') live = true;
        });
        return { n: n, live: live };
    }

    // ------------------------------------------------------------------ التذكير

    function reminders() {
        try { return JSON.parse(localStorage.getItem(REM_KEY) || '{}') || {}; } catch (e) { return {}; }
    }
    function saveReminders(r) { try { localStorage.setItem(REM_KEY, JSON.stringify(r)); } catch (e) { } }

    function toggleReminder(m) {
        var r = reminders();
        if (r[m.id]) {
            delete r[m.id];
            saveReminders(r);
            toast(L('أُلغي التذكير', 'Reminder removed'), 'info');
        } else {
            r[m.id] = { ko: m.ko, h: teamName(m.h), a: teamName(m.a), ch: m.ch || '', lg: m.lgAr || '' };
            saveReminders(r);
            toast(L('سنذكّرك قبل المباراة بـ15 دقيقة ⏰', "We'll remind you 15 minutes before kick-off ⏰"), 'success');
            askNotifPermission();
        }
    }

    function askNotifPermission() {
        try {
            if (window.electronAPI) return;
            if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
        } catch (e) { }
    }

    var chime = null;
    function playChime() {
        try {
            if (window.mzNotifPrefs && window.mzNotifPrefs().sound === false) return;
            if (!chime) chime = new Audio('sounds/almezo-notify.wav');
            chime.currentTime = 0;
            var p = chime.play();
            if (p && p.catch) p.catch(function () { });
        } catch (e) { }
    }

    function fireReminder(x) {
        var title = L('⚽ المباراة تبدأ بعد 15 دقيقة', '⚽ Kick-off in 15 minutes');
        var msg = x.h + ' × ' + x.a + ' — ' + L('الساعة ', 'at ') + hhmm(x.ko) + (x.ch ? L(' على ', ' on ') + x.ch : '');
        playChime();
        try {
            if (window.electronAPI && typeof window.electronAPI.showNotification === 'function') {
                window.electronAPI.showNotification(title, msg, '', '');
            } else if ('Notification' in window && Notification.permission === 'granted') {
                new Notification(title, { body: msg, icon: 'photo/logo.ico', tag: 'mz_match', silent: true });
            }
        } catch (e) { }
        toast(title + ' — ' + msg, 'info', 9000);
    }

    function checkReminders() {
        var r = reminders(), now = Date.now(), changed = false;
        Object.keys(r).forEach(function (id) {
            var x = r[id];
            if (!x || !x.ko || now > x.ko + 30 * 60 * 1000) { delete r[id]; changed = true; return; }
            if (now >= x.ko - REMIND_BEFORE) {
                delete r[id];
                changed = true;
                fireReminder(x);
            }
        });
        if (changed) saveReminders(r);
    }

    // ------------------------------------------------------------------ شاهد الآن

    var QUALITY = { hd: 1, fhd: 1, sd: 1, uhd: 1, '4k': 1, hevc: 1, h265: 1, fullhd: 1, ar: 1, arabic: 1, mena: 1, me: 1, live: 1, tv: 1, channel: 1, sports: 1, sport: 1, vip: 1 };
    // كلمات تميّز قناة أخرى (beIN SPORTS 1 ≠ beIN SPORTS PREMIUM 1 / MAX 1 / English 1)
    var DISTINCT = { premium: 1, max: 1, xtra: 1, extra: 1, english: 1, en: 1, eng: 1, fr: 1, french: 1, france: 1, tr: 1, turkey: 1, usa: 1, us: 1, nba: 1, news: 1, kids: 1 };

    function tokens(s) {
        s = String(s || '').toLowerCase()
            .replace(/بي\s*[اإ]ن\s*سبور?ت?س?|بين\s*سبورت/g, ' bein sports ')
            .replace(/اون\s*تايم|أون\s*تايم|on\s*time/g, ' ontime ')
            .replace(/abu\s*dhabi|ابو\s*ظبي|أبو\s*ظبي/g, ' ad ')
            .replace(/الكاس|al\s*kass/g, ' alkass ');
        var out = [];
        s.split(/[^a-z0-9؀-ۿ]+/).forEach(function (t) {
            if (!t) return;
            // bein1 / beinsports1 / ssc1 → كلمات وأرقام منفصلة
            var parts = t.match(/[a-z]+|[0-9]+|[؀-ۿ]+/g) || [];
            parts.forEach(function (p) {
                if (p === 'beinsports') { out.push('bein'); out.push('sports'); }
                else out.push(p);
            });
        });
        return out;
    }

    /** أفضل قناة مطابقة بيقين (نفس العلامة ونفس الرقم وبلا كلمة تميّز قناة أخرى)، أو null. */
    function findChannel(list, chName) {
        var want = tokens(chName).filter(function (t) { return !QUALITY[t]; });
        var nums = want.filter(function (t) { return /^\d+$/.test(t); });
        if (!want.length || !nums.length) return null; // بلا رقم قناة لا نخمّن
        var best = null, bestScore = -1e9;
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            var tk = tokens(c.name);
            var ok = true, j;
            for (j = 0; j < want.length; j++) if (tk.indexOf(want[j]) < 0) { ok = false; break; }
            if (!ok) continue;
            var cnums = tk.filter(function (t) { return /^\d+$/.test(t) && t.length < 3; });
            if (cnums.length !== nums.length) continue;
            var bad = false, extra = 0;
            for (j = 0; j < tk.length; j++) {
                var t = tk[j];
                if (want.indexOf(t) >= 0 || QUALITY[t]) continue;
                if (DISTINCT[t]) { bad = true; break; }
                extra++;
            }
            if (bad) continue;
            var score = -extra * 2 + (tk.indexOf('hd') >= 0 || tk.indexOf('fhd') >= 0 ? 2 : 0) + (tk.indexOf('ar') >= 0 ? 1 : 0);
            if (score > bestScore) { bestScore = score; best = c; }
        }
        return best;
    }

    function brandOf(chName) {
        var tk = tokens(chName).filter(function (t) { return !QUALITY[t] && !/^\d+$/.test(t); });
        return tk[0] || '';
    }

    function watch(m) {
        var ch = m.ch || '';
        if (!ch) { toast(L('القناة الناقلة غير معروفة بعد', 'Broadcast channel not known yet'), 'info'); return; }
        if (typeof getAllStreamsForType !== 'function' || typeof playStream !== 'function') return;
        toast(L('جاري البحث عن ', 'Looking for ') + ch + '...', 'info');
        getAllStreamsForType('live', 'get_live_streams').then(function (all) {
            var c = findChannel(all || [], ch);
            if (c) {
                closeModal();
                playStream(c.stream_id, 'live', 'm3u8', c.name, c.stream_icon || '');
                return;
            }
            openLiveSearch(brandOf(ch), ch);
        }).catch(function () {
            openLiveSearch(brandOf(ch), ch);
        });
    }

    /** لا تطابق مؤكد: نفتح البث المباشر مع البحث، والعميل يختار بنفسه. */
    function openLiveSearch(term, ch) {
        closeModal();
        if (typeof switchTab === 'function') switchTab('live', null);
        toast(L('اختر ', 'Pick ') + ch + L(' من نتائج البحث', ' from the search results'), 'info', 6000);
        if (!term) return;
        var tries = 0;
        var t = setInterval(function () {
            var inp = document.getElementById('searchLiveItems');
            if (inp && inp.offsetParent !== null) {
                clearInterval(t);
                inp.value = term;
                try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { }
            } else if (++tries > 30) clearInterval(t);
        }, 300);
    }

    // ------------------------------------------------------------------ الواجهة

    function toast(msg, icon, ms) {
        try {
            if (typeof showToast === 'function') { showToast(msg, icon || 'info'); return; }
        } catch (e) { }
    }

    function statusHtml(m) {
        var now = Date.now();
        var stn = String(m.stn || '');
        // النتيجة من اليسار لليمين: بالعربي صاحب الأرض على اليمين فنتيجته يميناً
        var hs = esc(m.h.s || '0'), as = esc(m.a.s || '0');
        var score = isEn() ? hs + ' - ' + as : as + ' - ' + hs;
        if (/POSTPONED/.test(stn)) return '<div class="mzm-time mzm-word">' + L('مؤجلة', 'Postponed') + '</div>';
        if (/CANCEL|ABANDON/.test(stn)) return '<div class="mzm-time mzm-word">' + L('ألغيت', 'Cancelled') + '</div>';
        if (m.st === 'in') {
            var clk = /HALF|HT/.test(stn) || m.det === 'HT' ? L('استراحة', 'HT') : (m.clk || L('مباشر', 'LIVE'));
            return '<div class="mzm-score">' + score + '</div><span class="mzm-pill live"><span class="mzm-dot"></span>' + esc(clk) + '</span>';
        }
        if (m.st === 'post') {
            return '<div class="mzm-score ft">' + score + '</div><span class="mzm-pill ft">' + L('انتهت', 'Full time') + '</span>';
        }
        var left = m.ko - now, sub = '';
        if (left > 0 && left < 12 * 3600 * 1000) {
            var h = Math.floor(left / 3600000), mi = Math.floor((left % 3600000) / 60000);
            sub = L('بعد ', 'in ') + (h ? h + L('س ', 'h ') : '') + mi + L('د', 'm');
        } else if (left <= 0 && left > -3 * 3600 * 1000) {
            sub = L('تبدأ الآن', 'Starting');
        }
        return '<div class="mzm-time">' + hhmm(m.ko) + '</div>' + (sub ? '<span class="mzm-pill soon">' + sub + '</span>' : '');
    }

    /** الشعار ملاصق للنتيجة في الوسط والاسم للخارج (نفس الشكل بالعربي والإنجليزي). */
    function teamHtml(t, home, lost) {
        var logo = t.logo ? '<img class="mzm-logo" src="' + esc(t.logo) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' :
            '<span class="mzm-logo mzm-logo-ph"><i class="fas fa-shield-halved"></i></span>';
        var name = '<span class="mzm-tname' + (lost ? ' lost' : '') + '">' + esc(teamName(t)) + '</span>';
        return '<div class="mzm-team ' + (home ? 'mzm-home">' + name + logo : 'mzm-away">' + logo + name) + '</div>';
    }

    function cardHtml(m, idx) {
        var now = Date.now();
        var rem = reminders()[m.id];
        var canWatch = m.ch && (m.st === 'in' || (m.st === 'pre' && m.ko - now < 60 * 60 * 1000));
        var canRemind = m.st === 'pre' && m.ko - now > REMIND_BEFORE;
        var hot = m.imp >= 9;
        // المنتهية: الخاسر باهت
        var hl = false, al = false;
        if (m.st === 'post') {
            var hs = parseInt(m.h.s, 10), as = parseInt(m.a.s, 10);
            if (!isNaN(hs) && !isNaN(as)) { hl = hs < as; al = as < hs; }
        }
        var meta = (hot ? '🔥 ' + L('قمة', 'Big match') : '') + (hot && m.ch ? '  ·  ' : '') + (m.ch ? '📺 ' + esc(m.ch) : '');
        var btns = '';
        if (canWatch) btns += '<button type="button" class="mzm-btn mzm-watch" data-act="watch" data-i="' + idx + '"><i class="fas fa-play"></i>' + L('شاهد الآن', 'Watch') + '</button>';
        if (canRemind) btns += '<button type="button" class="mzm-btn mzm-remind' + (rem ? ' on' : '') + '" data-act="remind" data-i="' + idx + '"><i class="fas fa-bell"></i>' +
            (rem ? L('سيتم تذكيرك ✓', 'Reminder set ✓') : L('ذكّرني', 'Remind me')) + '</button>';
        var side = (meta ? '<div class="mzm-meta' + (hot ? ' hot' : '') + '">' + meta + '</div>' : '') +
            (btns ? '<div class="mzm-actions">' + btns + '</div>' : '');
        return '<div class="mzm-card' + (m.st === 'in' ? ' is-live' : '') + (hot ? ' is-hot' : '') + '"' + (btns ? '' : ' tabindex="0"') + '>' +
            '<div class="mzm-row">' + teamHtml(m.h, true, hl) + '<div class="mzm-mid">' + statusHtml(m) + '</div>' + teamHtml(m.a, false, al) + '</div>' +
            '<div class="mzm-side' + (side ? ' has-content' : '') + '">' + side + '</div>' +
            '</div>';
    }

    function leagueHtml(name, logo, count, live) {
        var cnt = isEn() ? count + (count === 1 ? ' match' : ' matches') : (count === 1 ? 'مباراة واحدة' : count === 2 ? 'مباراتان' : count + ' مباريات');
        var icon = live ? '<span class="mzm-dot"></span>' :
            (logo ? '<img class="mzm-lg-logo" src="' + esc(logo) + '" alt="" onerror="this.remove()">' : '<i class="fas fa-futbol"></i>');
        return '<div class="mzm-league' + (live ? ' mzm-league-live' : '') + '">' + icon +
            '<span class="mzm-lg-name">' + esc(name) + '</span><span class="mzm-lg-count">' + cnt + '</span></div>';
    }

    var shown = [];
    function renderList() {
        var box = document.getElementById('mzmList');
        if (!box) return;
        var today = libyaDay(Date.now());
        if (!activeDay) activeDay = today;
        [].forEach.call(document.querySelectorAll('#mzMatchesModal .mzm-tab'), function (b) {
            b.classList.toggle('active', b.getAttribute('data-day') === activeDay);
        });
        var all = allOfDay(activeDay);
        var nStar = all.filter(function (m) { return m.imp >= 7; }).length;
        var nLive = allOfDay(today).filter(function (m) { return m.st === 'in'; }).length;
        var fs = document.getElementById('mzmFStar'), fa = document.getElementById('mzmFAll');
        if (fs) {
            fs.classList.toggle('active', onlyStar);
            fs.innerHTML = '⭐ ' + L('المهمة', 'Top matches') + (schedule ? '<span class="mzm-count">' + nStar + '</span>' : '');
        }
        if (fa) {
            fa.classList.toggle('active', !onlyStar);
            fa.innerHTML = '📋 ' + L('كل المباريات', 'All matches') + (schedule ? '<span class="mzm-count">' + all.length + '</span>' : '');
        }
        var chip = document.getElementById('mzmLiveChip');
        if (chip) {
            chip.classList.toggle('on', nLive > 0);
            chip.textContent = '● ' + nLive + ' ' + L('مباشر الآن', 'live now');
        }
        if (!schedule) {
            box.innerHTML = '<div class="mzm-empty">' + L('جاري تحميل الجدول...', 'Loading...') + '</div>';
            return;
        }
        box.scrollTop = 0;
        var list = dayList(activeDay);
        if (!list.length) {
            shown = [];
            box.innerHTML = '<div class="mzm-empty"><i class="fas fa-futbol"></i><br>' +
                (all.length && onlyStar ? L('لا توجد مباريات مهمة في هذا اليوم.<br>اختر «كل المباريات» لعرض جميع المباريات.', 'No top matches on this day.<br>Pick "All matches" to see every game.')
                    : L('لا توجد مباريات في هذا اليوم', 'No matches on this day')) + '</div>';
            return;
        }
        // المباشر أولاً، ثم كل بطولة مجتمعة بترتيب أول مبارياتها
        var byTime = list.slice().sort(function (a, b) { return a.ko - b.ko; });
        var live = [], groups = [], gIndex = {};
        byTime.forEach(function (m) {
            if (m.st === 'in') { live.push(m); return; }
            var key = m.lg + '|' + (m.lgAr || '');
            if (gIndex[key] === undefined) { gIndex[key] = groups.length; groups.push([]); }
            groups[gIndex[key]].push(m);
        });
        shown = [];
        var html = '';
        var add = function (m) { html += cardHtml(m, shown.length); shown.push(m); };
        if (live.length) {
            html += leagueHtml(L('مباشر الآن', 'Live now'), '', live.length, true);
            live.forEach(add);
        }
        groups.forEach(function (g) {
            var m0 = g[0];
            var lgInfo = (schedule.leagues && schedule.leagues[m0.lg]) || {};
            var name = isEn() && m0.lg !== 'ai' ? String(m0.lg).toUpperCase() : (m0.lgAr || '');
            html += leagueHtml(name, lgInfo.logo || '', g.length, false);
            g.forEach(add);
        });
        box.innerHTML = html;
    }

    function updatedText() {
        var el = document.getElementById('mzmUpdated');
        if (!el || !schedule) return;
        el.textContent = L('بتوقيت ليبيا', 'Libya time (UTC+2)');
    }

    function buildModal() {
        if (document.getElementById('mzMatchesModal')) return;
        var today = libyaDay(Date.now());
        var m = document.createElement('div');
        m.id = 'mzMatchesModal';
        m.className = 'mzm-overlay';
        m.setAttribute('dir', isEn() ? 'ltr' : 'rtl');
        var dayBtn = function (day, label) {
            return '<button type="button" class="mzm-tab" data-day="' + day + '"><b>' + label + '</b><small>' + dayLabel(day) + '</small></button>';
        };
        m.innerHTML =
            '<div class="mzm-card-wrap">' +
            '  <div class="mzm-head">' +
            '    <div class="mzm-head-ball">' + BALL_SVG + '</div>' +
            '    <div class="mzm-title-box"><div class="mzm-title">' + L('جدول المباريات', 'Match schedule') + '</div><div class="mzm-subtitle" id="mzmUpdated"></div></div>' +
            '    <button type="button" class="mzm-live-chip" id="mzmLiveChip"></button>' +
            '    <button type="button" class="mzm-close" id="mzmClose" aria-label="close"><i class="fas fa-times"></i></button>' +
            '  </div>' +
            '  <div class="mzm-bar">' +
            '    <div class="mzm-days">' + dayBtn(addDays(today, -1), L('أمس', 'Yesterday')) + dayBtn(today, L('اليوم', 'Today')) + dayBtn(addDays(today, 1), L('غداً', 'Tomorrow')) + '</div>' +
            '    <div class="mzm-filters">' +
            '      <button type="button" class="mzm-filter f-star" id="mzmFStar"></button>' +
            '      <button type="button" class="mzm-filter f-all" id="mzmFAll"></button>' +
            '    </div>' +
            '  </div>' +
            '  <div class="mzm-list" id="mzmList"></div>' +
            '</div>';
        document.body.appendChild(m);
        m.addEventListener('click', function (e) {
            if (e.target === m) { closeModal(); return; }
            var t = e.target.closest ? e.target.closest('button') : null;
            if (!t) return;
            if (t.id === 'mzmClose') { closeModal(); return; }
            if (t.classList.contains('mzm-tab')) { activeDay = t.getAttribute('data-day'); renderList(); t.focus(); return; }
            if (t.id === 'mzmFStar') { onlyStar = true; renderList(); t.focus(); return; }
            if (t.id === 'mzmFAll') { onlyStar = false; renderList(); t.focus(); return; }
            if (t.id === 'mzmLiveChip') { activeDay = libyaDay(Date.now()); onlyStar = false; renderList(); t.focus(); return; }
            var act = t.getAttribute('data-act');
            var match = shown[Number(t.getAttribute('data-i'))];
            if (!match) return;
            if (act === 'watch') watch(match);
            if (act === 'remind') {
                toggleReminder(match);
                var i = t.getAttribute('data-i');
                renderList();
                var again = document.querySelector('#mzmList [data-act="remind"][data-i="' + i + '"]');
                if (again) again.focus();
            }
        });
    }

    var refreshTimer = null;
    function openModal() {
        lastFocus = document.activeElement;
        buildModal();
        var m = document.getElementById('mzMatchesModal');
        m.setAttribute('dir', isEn() ? 'ltr' : 'rtl');
        activeDay = libyaDay(Date.now());
        m.classList.add('open');
        renderList();
        updatedText();
        var focusFirst = function () {
            var tab = m.querySelector('.mzm-tab.active') || m.querySelector('.mzm-tab');
            if (tab) tab.focus();
        };
        focusFirst();
        load(false).then(function () {
            // اليوم بلا مباريات قوية: نعرض الكل تلقائياً بدل شاشة فارغة
            if (onlyStar && !dayList(activeDay).length) onlyStar = false;
            renderList(); updatedText(); paintBadge();
        }).catch(function () {
            var box = document.getElementById('mzmList');
            if (box && !schedule) box.innerHTML = '<div class="mzm-empty">' + L('تعذر تحميل الجدول، تحقق من الاتصال', 'Could not load the schedule') + '</div>';
        });
        clearInterval(refreshTimer);
        // تحديث النتائج والعدّاد كل دقيقة والنافذة مفتوحة
        refreshTimer = setInterval(function () {
            if (!m.classList.contains('open')) { clearInterval(refreshTimer); return; }
            var focusedAct = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-act') : null;
            var focusedI = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-i') : null;
            load(true).then(function () {
                if (!m.classList.contains('open')) return;
                var scroll = document.getElementById('mzmList').scrollTop;
                var inList = document.activeElement && document.getElementById('mzmList').contains(document.activeElement);
                if (inList) return; // لا نعيد الرسم والعميل يتنقل داخل القائمة بالريموت
                renderList();
                document.getElementById('mzmList').scrollTop = scroll;
                if (focusedAct && focusedI) {
                    var el = document.querySelector('#mzmList [data-act="' + focusedAct + '"][data-i="' + focusedI + '"]');
                    if (el) el.focus();
                }
                paintBadge();
            }).catch(function () { });
        }, 60000);
    }

    function closeModal() {
        var m = document.getElementById('mzMatchesModal');
        if (m) m.classList.remove('open');
        clearInterval(refreshTimer);
        var btn = document.getElementById('mzMatchesBtn');
        try { if (lastFocus && lastFocus.focus) lastFocus.focus(); else if (btn) btn.focus(); } catch (e) { }
    }

    // تنقل الريموت داخل النافذة: أقرب عنصر في اتجاه السهم
    function focusables() {
        var m = document.getElementById('mzMatchesModal');
        return [].slice.call(m.querySelectorAll('button, .mzm-card[tabindex]')).filter(function (el) { return el.offsetParent !== null; });
    }
    function moveFocus(dir) {
        var items = focusables();
        var cur = document.activeElement;
        if (items.indexOf(cur) < 0) { if (items[0]) items[0].focus(); return; }
        var r = cur.getBoundingClientRect();
        var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        var best = null, bestD = 1e9;
        items.forEach(function (el) {
            if (el === cur) return;
            var b = el.getBoundingClientRect();
            var x = b.left + b.width / 2, y = b.top + b.height / 2;
            var dx = x - cx, dy = y - cy;
            var okDir = (dir === 'up' && dy < -4) || (dir === 'down' && dy > 4) || (dir === 'left' && dx < -4 && Math.abs(dy) < r.height) || (dir === 'right' && dx > 4 && Math.abs(dy) < r.height);
            if (!okDir) return;
            var d = (dir === 'up' || dir === 'down') ? Math.abs(dy) * 1 + Math.abs(dx) * 0.4 : Math.abs(dx) + Math.abs(dy) * 3;
            if (d < bestD) { bestD = d; best = el; }
        });
        if (best) {
            best.focus();
            if (best.scrollIntoView) best.scrollIntoView({ block: 'nearest' });
        } else if (dir === 'down' || dir === 'up') {
            var list = document.getElementById('mzmList');
            if (list) list.scrollTop += dir === 'down' ? 160 : -160;
        }
    }

    window.addEventListener('keydown', function (e) {
        var m = document.getElementById('mzMatchesModal');
        if (!m || !m.classList.contains('open')) return;
        var code = e.keyCode;
        if (e.key === 'Escape' || code === 27 || code === 4 || code === 8 || code === 10009 || code === 461) {
            e.preventDefault(); e.stopImmediatePropagation(); closeModal(); return;
        }
        var dir = code === 38 ? 'up' : code === 40 ? 'down' : code === 37 ? 'left' : code === 39 ? 'right' : null;
        if (dir) {
            e.preventDefault(); e.stopImmediatePropagation();
            moveFocus(dir);
            return;
        }
        if (code === 13 || code === 23 || code === 66) {
            var el = document.activeElement;
            if (el && m.contains(el) && el.tagName === 'BUTTON') {
                e.preventDefault(); e.stopImmediatePropagation(); el.click();
            }
        }
    }, true);

    // ------------------------------------------------------------------ الزر

    function paintBadge() {
        var badge = document.getElementById('mzMatchesBadge');
        var btn = document.getElementById('mzMatchesBtn');
        if (!badge || !btn || !schedule) return;
        var s = importantToday();
        badge.textContent = s.n > 9 ? '9+' : String(Math.max(s.n, 1));
        badge.style.display = s.n || s.live ? '' : 'none';
        btn.classList.toggle('has-live', s.live);
        btn.title = s.live ? L('مباراة مهمة مباشرة الآن!', 'A big match is live!') : L('جدول المباريات', 'Match schedule');
    }

    function placeButton() {
        var row = document.getElementById('mzPlayerFabRow');
        if (!row) return false;
        var btn = document.getElementById('mzMatchesBtn');
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'mzMatchesBtn';
            btn.type = 'button';
            btn.className = 'mz-matches-fab';
            btn.title = L('جدول المباريات', 'Match schedule');
            btn.setAttribute('aria-label', btn.title);
            btn.setAttribute('tabindex', '0');
            btn.innerHTML = BALL_SVG + '<span class="mz-matches-badge" id="mzMatchesBadge" style="display:none"></span>';
            btn.addEventListener('click', openModal);
        }
        if (btn.parentNode !== row) row.appendChild(btn);
        return true;
    }

    function start() {
        var tries = 0;
        var t = setInterval(function () { if (placeButton() || ++tries > 60) clearInterval(t); }, 500);
        // الشارة: عند الفتح ثم كل 10 دقائق (وثيقة واحدة صغيرة)
        setTimeout(function () { load(false).then(paintBadge).catch(function () { }); }, 4000);
        setInterval(function () {
            if (document.hidden) return;
            load(true).then(paintBadge).catch(function () { });
        }, 10 * 60 * 1000);
        checkReminders();
        setInterval(checkReminders, 30000);
    }

    window.MizoMatches = { open: openModal, close: closeModal, _findChannel: findChannel, _tokens: tokens };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
