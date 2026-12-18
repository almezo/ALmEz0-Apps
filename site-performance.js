// Shared policy runs before first paint. Performance and input mode are independent.
(function () {
    'use strict';
    var root = document.documentElement;
    var overrideKey = 'mz.display.override.v1';
    var slowKey = 'mz.display.slow.v1';
    var bridge = window.AndroidNativeBridge;
    function read(key) {
        try { return localStorage.getItem(key); } catch (_) { return null; }
    }
    function save(key, value) {
        try {
            if (value) localStorage.setItem(key, value);
            else localStorage.removeItem(key);
            return true;
        } catch (_) { return false; }
    }
    // Old visible controls must not override automatic detection after the update.
    if (read('mz.site.performance') !== null) save('mz.site.performance', null);

    function media(q) {
        try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (_) { return false; }
    }
    function identify() {
        var ua = navigator.userAgent || '';
        var touch = navigator.maxTouchPoints > 0;
        var android = /android/i.test(ua);
        if (window.electronAPI && window.electronAPI.isElectron || /\bElectron\//i.test(ua))
            return ['desktop', 'تطبيق الكمبيوتر'];
        try {
            if (bridge && typeof bridge.isPhysicalTv === 'function')
                return bridge.isPhysicalTv() ? ['tv', 'نظام التلفزيون'] : ['mobile', 'جهاز أندرويد يعمل باللمس'];
        } catch (_) {}
        if (/android[ _-]?tv|google[ _-]?tv|smart[ _-]?tv|fire[ _-]?tv|tv[ _-]?box|mi[ _-]?box|shield[ _-]?(android )?tv|\baft[a-z0-9]+\b|hbbtv|tizen|web[o0]s|bravia|crkey|appletv|pov_tv|netcast|viera|boxee|roku|vidaa|hisense|philipstv|nettv|opera tv|\bomi\/|vewd|espial|zeasn|titanos|whaletv|qtembedded|stbapp|\bmag\d{3}\b|enigma|\b(dtv|stb|aft|atv)\b/i.test(ua))
            return ['tv', 'المتصفح يعرّف الجهاز كشاشة أو رسيفر'];
        // اللمس الحقيقي من نوع المؤشر الأساسي: النقال والتابلت «coarse» (إصبع). صناديق كثيرة تعلن لمس وهمي
        // (maxTouchPoints) لكن مؤشرها ريموت أو ماوس هوائي، فما نعتمدوش على maxTouchPoints وحده.
        var finger = media('(pointer: coarse)');
        if (/iphone|ipad|ipod/i.test(ua) || (/Macintosh/i.test(ua) && touch))
            return ['mobile', 'هاتف أو تابلت'];
        if (android) {
            // البوكسات والرسيفرات اللي متصفحها يتخفّى كنقال (Chrome بمعرّف «Mobile» ولمس وهمي):
            // 1) اسم الموديل أو الشريحة في المعرّف
            if (/\b(tx\d{1,2}|x96\w*|h96\w*|mxq\w*|t95\w*|a95x\w*|hk1\w*|tanix|beelink|ugoos|mecool|vontar|transpeed|magicsee|zidoo|dolamee|amlogic|realtek|s905\w*|s912|s922\w*|rk3\d{2,3}|h616|h618|h313|gx[lm]_\w+|g12[ab]\w*|sei\d+\w*|starsat|geant|echolink|qmax|tv ?box|ott ?box|ott|stb|iptv|mibox\w*|chromecast|sabrina|boreal)\b/i.test(ua))
                return ['tv', 'موديل بوكس أو رسيفر في معرّف المتصفح'];
            // 2) الشاشة «بالعرض» وهي في وضعها الطبيعي (زاوية 0): النقال وضعه الطبيعي بالطول دايماً
            var sw = (window.screen && screen.width) || 0, sh = (window.screen && screen.height) || 0;
            var angle = 0;
            try {
                if (screen.orientation && typeof screen.orientation.angle === 'number') angle = screen.orientation.angle;
                else if (typeof window.orientation === 'number') angle = window.orientation;
            } catch (_) {}
            var naturalLandscape = Math.abs(angle) % 180 === 0 ? sw > sh : sh > sw;
            var mobileUa = /mobile/i.test(ua);
            if (mobileUa && naturalLandscape && Math.min(sw, sh) >= 480)
                return ['tv', 'شاشة بالعرض في وضعها الطبيعي بمعرّف نقال (بوكس أو رسيفر)'];
            // بلا «Mobile» وبالعرض طبيعياً وإمكانيات متواضعة: بوكس/رسيفر (التابلت القوي يبقى كامل)
            if (!mobileUa && naturalLandscape && Math.min(sw, sh) >= 480 && (window.devicePixelRatio || 1) <= 2 &&
                ((navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)))
                return ['tv', 'أندرويد بالعرض بإمكانيات بوكس'];
            // «Mobile» في المعرّف = نقال. بدونها: تابلت (فيه إصبع) أو رسيفر/بوكس/شاشة (ما فيهش)
            if (mobileUa || finger) return ['mobile', 'هاتف أو تابلت'];
            return ['tv', 'أندرويد بدون شاشة لمس (رسيفر أو بوكس أو شاشة)'];
        }
        if (/windows nt|macintosh|cros|linux/i.test(ua)) {
            // متصفحات الشاشات والبوكسات كثير منها تتخفّى بمعرّف كمبيوتر («وضع سطح المكتب»):
            // الكمبيوتر الحقيقي فيه ماوس (pointer: fine + hover)، والشاشة بالريموت ما فيهاش.
            if (!media('(any-pointer: fine)') && !media('(any-hover: hover)') && !finger)
                return ['tv', 'متصفح بمعرّف كمبيوتر بدون ماوس (شاشة أو بوكس)'];
            return ['desktop', 'متصفح كمبيوتر'];
        }
        var landscape = window.screen && screen.width >= 800 && screen.width > screen.height;
        if (!touch && landscape && media('(hover: none)')) return ['tv', 'شاشة بلا لمس مع مؤشرات جهاز تلفزيون'];
        if (touch || /mobile|tablet/i.test(ua)) return ['mobile', 'جهاز لمس'];
        return ['unknown', 'لم تتوفر مؤشرات كافية'];
    }

    var device = identify();
    // A desktop user agent can be a receiver with an air mouse. Never use the
    // inferred control mode as an exemption from browser resource checks.
    var website = !/(^|\/)player\.html$/i.test(location.pathname) &&
        !window.AndroidNativeBridge && !window.electronAPI && !/\bElectron\//i.test(navigator.userAgent || '') &&
        !(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var memory = Number(navigator.deviceMemory) || 0;
    var cores = Number(navigator.hardwareConcurrency) || 0;
    var lowEnd = (website || device[0] !== 'desktop') &&
        ((memory > 0 && memory <= 2) || (cores > 0 && cores <= 2));
    var veryLow = website && ((memory > 0 && memory <= 1) || cores === 1);
    var screenInfo = window.screen || {};
    var wide = screenInfo.width > screenInfo.height && screenInfo.height >= 450;
    var ua = navigator.userAgent || '';
    var finger = media('(pointer: coarse)');
    var fine = media('(any-pointer: fine)');
    var androidClaim = /android/i.test(ua) || /android/i.test(navigator.platform || '') ||
        (navigator.userAgentData && /android/i.test(navigator.userAgentData.platform || ''));
    var modelHint = /\b(x96\w*|h96\w*|mxq\w*|t95\w*|s905\w*|rk3\d{2,3}|tvbox|amlogic|receiver)\b/i.test(ua);
    var ambiguous = website && (device[0] === 'unknown' ||
        (device[0] === 'desktop' && (androidClaim || modelHint || (wide && fine && !media('(any-hover: hover)')))) ||
        (wide && androidClaim && !finger && !navigator.maxTouchPoints));
    var remote = false, arrows = 0, lastArrow = 0, usedTouch = false;
    var economyKey = 'mz.site.economy.until';
    var economyUntil = website ? Number(read(economyKey)) || 0 : 0;
    var economy = false;
    function readOverride() {
        var value = read(overrideKey);
        return value === 'lite' || value === 'full' ? value : null;
    }
    var forced = readOverride();
    if (website) slowKey = 'mz.site.slow.until';
    var slowUntil = Number(read(slowKey)) || 0;
    var isPlayer = /\/player\.html$/i.test(location.pathname);
    var mode, reason;
    function apply() {
        reason = device[1];
        economy = false;
        if (forced === 'lite' || forced === 'full') {
            mode = forced;
            reason = 'اختيار محلي من الدعم';
        } else if (veryLow || economyUntil > Date.now()) {
            economy = true;
            mode = 'lite';
            reason = veryLow ? 'موارد منخفضة جداً' : 'استمرار البطء بعد التخفيف';
        } else if (device[0] === 'tv') mode = 'lite';
        else if (lowEnd) {
            mode = 'lite';
            reason = 'ذاكرة أو معالج محدود حتى عند استخدام وضع الكمبيوتر';
        } else if (remote || ambiguous) {
            mode = 'lite';
            reason = remote ? 'تنقل بالريموت مع مؤشرات جهاز شاشة' : 'معلومات الجهاز غير حاسمة';
        } else if (slowUntil > Date.now()) {
            mode = 'lite';
            reason = 'تكرّر بطء حركة الواجهة';
        } else mode = device[0] === 'unknown' ? 'balanced' : 'full';
        if (website) {
            root.setAttribute('data-site-browser', '');
            if (economy) root.setAttribute('data-site-economy', '');
            else root.removeAttribute('data-site-economy');
        }
        root.setAttribute('data-site-performance', mode);
        if (mode === 'lite') root.setAttribute('data-skip-intro', '');
        else root.removeAttribute('data-skip-intro');
    }
    apply();

    // Sample only short interactions, never network speed, hidden tabs or playback.
    var lastSample = -10000, failures = 0, sampling = false;
    function idleVideo() {
        var videos = document.getElementsByTagName('video');
        for (var i = 0; i < videos.length; i++)
            if (!videos[i].paused && !videos[i].ended) return false;
        return !document.querySelector('#livePlayerWrapper.is-playing, #fullscreenVideoModal:not(.hidden)');
    }
    function sample() {
        if (sampling || forced || economy || (!website && mode === 'lite') || document.hidden || Date.now() - lastSample < 6000 ||
            !window.requestAnimationFrame || !idleVideo()) return;
        lastSample = Date.now();
        sampling = true;
        var sampledMode = mode;
        var previous = 0, total = 0, late = 0;
        function frame(now) {
            if (document.hidden || forced || mode !== sampledMode || (previous && now - previous > (website ? 1000 : 250))) {
                sampling = false;
                return;
            }
            if (previous && now - previous > 48) late += website && now - previous > 200 ? 3 : 1;
            previous = now;
            if (++total < 16) return requestAnimationFrame(frame);
            sampling = false;
            if (!idleVideo()) return;
            failures = late >= 6 ? failures + 1 : 0;
            if (failures >= 3) {
                failures = 0;
                if (website && mode === 'lite') {
                    economyUntil = Date.now() + 86400000;
                    save(economyKey, String(economyUntil));
                } else {
                    slowUntil = Date.now() + 86400000;
                    save(slowKey, String(slowUntil));
                }
                apply();
            }
        }
        requestAnimationFrame(frame);
    }
    window.addEventListener('scroll', sample, {capture:true, passive:true});
    if (website) {
        // Measure timing only. Do not read typed text, field names or passwords.
        window.addEventListener('input', sample, true);
        window.addEventListener('touchstart', function () { usedTouch = true; }, {passive:true});
    }
    window.addEventListener('keydown', function (e) {
        var arrow = /^Arrow/.test(e.key) || (e.keyCode >= 37 && e.keyCode <= 40);
        if (website && !usedTouch && !remote && !forced && wide && !e.repeat) {
            var now = Date.now();
            if (arrow) {
                arrows = now - lastArrow < 3000 ? arrows + 1 : 1;
                lastArrow = now;
            }
            var select = e.key === 'Select' || e.keyCode === 23;
            var boxHints = androidClaim || modelHint || !fine || lowEnd || /Linux (?:arm|aarch)/i.test(ua);
            if (select || (boxHints && arrows >= 3 && now - lastArrow < 3000 &&
                (e.key === 'Enter' || e.keyCode === 13 || arrows >= 5))) {
                remote = true;
                apply();
            }
        }
        if (arrow) sample();
    }, true);
    window.addEventListener('storage', function (e) {
        if (e.key === overrideKey || e.key === slowKey || (website && e.key === economyKey) || e.key === null) {
            if (website) economyUntil = Number(read(economyKey)) || 0;
            forced = readOverride();
            slowUntil = Number(read(slowKey)) || 0;
            apply();
        }
    });

    // A local support tool only. Opening the link never changes the preference.
    function support() {
        var labels = {tv:'تلفزيون أو رسيفر', desktop:'كمبيوتر', mobile:'هاتف أو تابلت', unknown:'غير محدد'};
        var effects = {full:'كاملة', lite:'خفيفة', balanced:'متوازنة'};
        if (document.getElementById('mzDisplaySupport')) return;
        var previous = document.activeElement;
        var overlay = document.createElement('div');
        overlay.id = 'mzDisplaySupport';
        overlay.dir = 'rtl';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'تشخيص الواجهة');
        overlay.style.cssText = 'position:fixed;inset:0;top:0;bottom:0;left:0;right:0;z-index:2147483647;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;color:white;font:17px sans-serif';
        var panel = document.createElement('div');
        panel.style.cssText = 'width:340px;max-width:94vw;max-height:92vh;overflow:auto;background:#111e28;border:1px solid #527168;border-radius:14px;padding:18px';
        var info = document.createElement('div');
        info.style.cssText = 'white-space:pre-line;line-height:1.7;margin-bottom:10px';
        info.textContent = 'تشخيص الواجهة\nالجهاز — ' + labels[device[0]] +
            '\nالمؤثرات — ' + (economy ? 'اقتصادية جداً' : effects[mode]) + '\nالسبب — ' + reason;
        panel.appendChild(info);
        overlay.appendChild(panel);
        var buttons = [];
        function close() {
            window.removeEventListener('keydown', keys, true);
            overlay.parentNode.removeChild(overlay);
            if (previous && previous.focus) previous.focus();
        }
        function keys(e) {
            e.stopImmediatePropagation();
            var i = buttons.indexOf(document.activeElement);
            var code = e.keyCode;
            if (e.key === 'Escape' || e.key === 'GoBack' || code === 4 || code === 27 || code === 8) close();
            else if (e.key === 'Enter' || code === 13 || code === 23 || code === 66) {
                if (!e.repeat && buttons[i]) buttons[i].click();
            } else if (code === 9 || (code >= 37 && code <= 40) || /^Arrow/.test(e.key)) {
                var back = code === 38 || code === 37 || e.shiftKey || /Up|Left/.test(e.key);
                buttons[(i + (back ? 3 : 1)) % 4].focus();
            }
            e.preventDefault();
        }
        ['استعادة الكشف التلقائي', 'أداء خفيف', 'جودة كاملة', 'إغلاق'].forEach(function (label, i) {
            var button = document.createElement('button');
            button.type = 'button';
            button.textContent = label;
            button.style.cssText = 'display:block;width:100%;background:#203b42;padding:10px;color:white;font:inherit;border:none;margin:6px 0;border-radius:6px';
            button.onfocus = function () { button.style.outline = '3px solid #7bf1ce'; };
            button.onblur = function () { button.style.outline = 'none'; };
            button.onclick = function () {
                if (i === 3) return close();
                forced = [null, 'lite', 'full'][i];
                if (website) {
                    economyUntil = arrows = 0;
                    remote = false;
                    save(economyKey, null);
                }
                slowUntil = failures = 0;
                save(slowKey, null);
                var saved = save(overrideKey, forced);
                apply();
                close();
                if (!saved) window.alert('التغيير لهذه الصفحة فقط لأن التخزين المحلي غير متاح.');
            };
            panel.appendChild(button);
            buttons.push(button);
        });
        document.body.appendChild(overlay);
        window.addEventListener('keydown', keys, true);
        buttons[3].focus();
    }
    function supportLink() {
        if (location.hash === '#mz-support') {
            try { history.replaceState(history.state, '', location.pathname + location.search); } catch (_) {}
            support();
        }
    }
    window.addEventListener('hashchange', supportLink);
    document.addEventListener('DOMContentLoaded', supportLink);

    var count = 0, previousTap = 0;
    document.addEventListener('click', function (e) {
        if (!isPlayer || !e.target.closest || !e.target.closest('#dashboard-nav .logo') ||
            !document.querySelector('#dashboard-screen:not(.hidden)')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        var now = Date.now();
        count = now - previousTap > 1400 ? 1 : count + 1;
        previousTap = now;
        if (count === 5) { count = 0; support(); }
    }, true);

    function usable(el) {
        if (!el || el.disabled || el.inert || el.classList.contains("disabled-card") || el.getAttribute('aria-disabled') === 'true' ||
            el.closest('.hidden,[inert],[hidden],[aria-hidden="true"]')) return false;
        var style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' ||
            (style.opacity === '0' && !el.classList.contains('dash-card'))) return false;
        var rect = el.getBoundingClientRect();
        return rect.width > 1 && rect.height > 1;
    }

    // The arrow is a physical direction in both RTL and LTR. Prefer the nearest
    // aligned control. A diagonal candidate remains reachable when the row ends.
    function neighbor(from, items, direction) {
        var src = from.getBoundingClientRect();
        var horizontal = direction === 'left' || direction === 'right';
        var sign = direction === 'left' || direction === 'up' ? -1 : 1;
        var best = null, cost = Infinity;
        for (var i = 0; i < items.length; i++) {
            var el = items[i];
            if (el === from || !usable(el)) continue;
            var rect = el.getBoundingClientRect();
            var dx = (rect.left + rect.right - src.left - src.right) / 2;
            var dy = (rect.top + rect.bottom - src.top - src.bottom) / 2;
            var along = sign * (horizontal ? dx : dy);
            var cross = Math.abs(horizontal ? dy : dx);
            var breadth = horizontal ? (rect.height + src.height) / 2 : (rect.width + src.width) / 2;
            var length = horizontal ? (rect.width + src.width) / 2 : (rect.height + src.height) / 2;
            if (along <= Math.max(3, Math.min(length * 0.12, 12))) continue;
            var score = Math.max(0, along - length) + 0.12 * along +
                0.35 * cross + 1.8 * Math.max(0, cross - breadth);
            // Don't detour through a button inside another card.
            if (el.classList.contains('card-refresh-btn') && !from.classList.contains('card-refresh-btn') &&
                !from.contains(el)) continue;
            if (from.contains(el) || el.contains(from)) {
                if (from.classList.contains('dash-card') && el.classList.contains('card-refresh-btn')) {
                    if (direction === 'down') return el;
                    continue;
                }
                if (el.classList.contains('dash-card') && from.classList.contains('card-refresh-btn')) {
                    if (direction === 'up') return el;
                    continue;
                }
                if (el.contains(from)) continue;
            }
            // Prefer the same row/column before diagonals, independent of TV resolution.
            if (cross > breadth + 2) score += 1000000;
            if (score < cost) { best = el; cost = score; }
        }
        return best;
    }
    function focus(el) {
        if (!el) return;
        if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
        try { el.focus({preventScroll:true}); } catch (_) { el.focus(); }
        try { el.scrollIntoView({behavior:'instant',block:'nearest',inline:'nearest'}); }
        catch (_) { el.scrollIntoView(false); }
    }
    window.MizoDisplay = {
        mayUseScreenKeyboard: function () {
            return device[0] === 'tv' || remote || (wide && (ambiguous || (lowEnd && !finger && (!fine || /Linux (?:arm|aarch)/i.test(ua)))));
        },
        isTV: function () { return device[0] === 'tv'; },
        isLite: function () { return mode === 'lite'; },
        usable: usable, neighbor: neighbor, focus: focus
    };
    // Direct product pages don't load the app bridge. Keep their own forms and
    // modal handlers, and delegate only arrows and activation on custom cards.
    window.addEventListener('keydown', function (e) {
        if (isPlayer || window.AlMeZ0App || e.defaultPrevented || document.getElementById('mzDisplaySupport')) return;
        var from = document.activeElement;
        if (from && (from.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(from.tagName))) return;
        var key = e.key || '';
        var direction = ({ArrowUp:'up',ArrowDown:'down',ArrowRight:'right',ArrowLeft:'left'})[key] ||
            ({37:'left',38:'up',39:'right',40:'down'})[e.keyCode];
        if (!direction) {
            if (from && from.classList.contains('tv-focused') &&
                (e.keyCode === 23 || e.keyCode === 66 || key === 'Select' ||
                (key === 'Enter' && !/^(A|BUTTON)$/.test(from.tagName)))) {
                e.preventDefault();
                if (!e.repeat) from.click();
            }
            return;
        }
        var scope = Array.prototype.filter.call(document.querySelectorAll('.modal, [role="dialog"], .swal2-popup, .custom-confirm-overlay, .custom-alert-overlay'),usable).pop() || document;
        var items = Array.prototype.filter.call(scope.querySelectorAll('button,a[href],input:not([type="hidden"]),select,textarea,[tabindex="0"],.main-category-card,.category-card,.price-card,.btn,[role="button"]'),usable);
        var next = items.indexOf(from) < 0 ? items[0] : neighbor(from,items,direction);
        if (!next) return;
        e.preventDefault();
        if (from) from.classList.remove('tv-focused');
        next.classList.add('tv-focused');
        focus(next);
    });
})();
