// لغة المشغل: للنصوص المركّبة (أرقام وأسماء) أو التي لا تمر عبر الصفحة (إشعارات النظام).
// النصوص الثابتة يترجمها player-lang.js وحده.
function mzEn() { return !!(window.MizoLang && window.MizoLang.isEnglish && window.MizoLang.isEnglish()); }
function mzL(ar, en) { return mzEn() ? en : ar; }

function getProxyUrl(url) {
    return url; // إرجاع الرابط الأصلي مباشرة بدون توجيه عبر البروكسي
}

// Landscape hint - only try once on fullscreen (non-blocking)
function tryLandscapeOnFullscreen() {
    try {
        if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => { });
        }
    } catch (e) { }
}

// ترويض مشغل Video.js لتقبل كافة صيغ وتنسيقات الفيديو (مثل MKV و MP4 و WebM) دون رفضها برمز الخطأ 4
function patchVideoJsTech() {
    try {
        if (typeof videojs !== 'undefined' && videojs.getTech) {
            const Html5 = videojs.getTech('Html5');
            if (Html5 && !Html5._mizoPatched) {
                Html5._mizoPatched = true;
                const origCanPlaySource = Html5.canPlaySource;
                Html5.canPlaySource = function (srcObj, options) {
                    const type = (srcObj && srcObj.type) || '';
                    const src = (srcObj && srcObj.src) || '';
                    if (type.includes('matroska') || type.includes('mkv') || src.includes('.mkv') || type === 'video/mp4' || type.includes('webm')) {
                        return 'maybe';
                    }
                    return origCanPlaySource ? origCanPlaySource.call(this, srcObj, options) : 'maybe';
                };
                const origCanPlayType = Html5.canPlayType;
                Html5.canPlayType = function (type) {
                    if (type && (type.includes('matroska') || type.includes('mkv'))) {
                        return 'maybe';
                    }
                    return origCanPlayType ? origCanPlayType.call(this, type) : '';
                };
            }
        }
    } catch (e) {
        console.warn('patchVideoJsTech error:', e);
    }
}
patchVideoJsTech();

// ==========================================
// SMART VIEWPORT SCALE-TO-FIT ENGINE (1650x750 Base)
// ==========================================
let isVirtualKeyboardOpen = false;
let stableLandscapeWidth = 0;
let stableLandscapeHeight = 0;

document.addEventListener('focusin', (e) => {
    if (e.target && e.target.matches && e.target.matches('input, textarea, select')) {
        isVirtualKeyboardOpen = true;
    }
});

document.addEventListener('focusout', (e) => {
    if (e.target && e.target.matches && e.target.matches('input, textarea, select')) {
        isVirtualKeyboardOpen = false;
        setTimeout(applyAutoScaling, 150);
    }
});

function applyAutoScaling() {
    const scaler = document.getElementById('app-scaler');
    if (!scaler) return;

    // Prevent scaling distortion when mobile virtual keyboard is displayed
    if (isVirtualKeyboardOpen) return;

    let windowWidth = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || screen.width;
    let windowHeight = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || screen.height;

    const isTvMode = document.body.classList.contains('tv-device-mode');
    const isDesktopMode = document.body.classList.contains('desktop-device-mode');
    const isElectronPlatform = document.body.classList.contains('platform-electron') || (window.electronAPI && window.electronAPI.isElectron);

    // ارتفاع كانفاس التصميم الأساسي الذي كُتبت عليه كل قياسات الواجهة
    const BASE_CANVAS_HEIGHT = 750;

    // إصلاح جوهري: وضع الشاشة/الريسيفر (وكذلك نمط الكمبيوتر) كان يعرض الواجهة بمقاس 1:1 دائماً
    // بافتراض أن الشاشة كبيرة فعلاً. عند تفعيل وضع الشاشة يدوياً من هاتف حقيقي (ارتفاع ~390px)
    // كانت كل العناصر المصممة على كانفاس ارتفاعه 750px تظهر بضعف حجمها تقريباً وتتراكب.
    // الآن: العرض 1:1 يبقى فقط عندما تكون الشاشة كبيرة فعلاً بما يكفي؛ وإن كانت أصغر من الكانفاس
    // الأساسي يتم تصغيرها تلقائياً بنفس منطق وضع النقال، فتتطابق النسب في كل الأوضاع والأجهزة.
    const isNativeSizeCapable = windowHeight >= BASE_CANVAS_HEIGHT;

    // On TV Mode (Android TV / TV Boxes / Receivers) and PC (Desktop / Electron Platform): Full-Screen 100% Edge-to-Edge 1:1 display
    if (isNativeSizeCapable && (isTvMode || isDesktopMode || isElectronPlatform || (!document.body.classList.contains('touch-device-mode') && windowWidth >= 1024))) {
        scaler.style.transform = 'none';
        scaler.style.transformOrigin = 'initial';
        scaler.style.top = '0';
        scaler.style.left = '0';
        scaler.style.width = '100vw';
        scaler.style.height = '100vh';
        scaler.style.minWidth = '100vw';
        scaler.style.minHeight = '100vh';
        scaler.style.maxWidth = '100vw';
        scaler.style.maxHeight = '100vh';
        scaler.style.position = 'fixed';
        scaler.style.boxShadow = 'none';
        scaler.style.borderRadius = '0';
        return;
    }

    // Touch Mode (Smartphones & Tablets in Landscape):
    // نظام ذكي لحساب أبعاد الكانفاس المتكيفة بدقة مع نسبة عرض الشاشة لمنع الحواف السوداء نهائياً
    scaler.style.position = 'absolute';
    scaler.style.top = '50%';
    scaler.style.left = '50%';

    const isLandscape = windowWidth > windowHeight || (window.screen && window.screen.orientation && String(window.screen.orientation.type).includes('landscape'));

    let effectiveW = windowWidth;
    let effectiveH = windowHeight;

    if (isLandscape) {
        // استخدام أبعاد الوضع العرضي بدقة حتى لو كان المتصفح في منتصف التدوير
        effectiveW = Math.max(windowWidth, windowHeight);
        effectiveH = Math.min(windowWidth, windowHeight);

        if (effectiveW > stableLandscapeWidth) stableLandscapeWidth = effectiveW;
        if (effectiveH > stableLandscapeHeight) stableLandscapeHeight = effectiveH;

        // If height collapsed drastically (soft keyboard open but focusin was missed)
        if (stableLandscapeHeight > 0 && effectiveH < stableLandscapeHeight * 0.72) {
            effectiveH = stableLandscapeHeight;
        }
    } else {
        stableLandscapeWidth = 0;
        stableLandscapeHeight = 0;
    }

    // حساب النسبة العرضية الفعلية للشاشة لتفادي أي حواف سوداء تماماً على الشاشات العريضة والأجهزة اللوحية
    const rawAspect = (effectiveH > 0) ? (effectiveW / effectiveH) : (1650 / 750);
    const clampedAspect = Math.max(1.33, Math.min(2.45, rawAspect));
    // التابلت (نسبة 4:3 أو 16:10) كان يعطي كانفاساً عرضه ~1000-1200 فقط بدل ~1650 في الهاتف، فتتداخل
    // الأزرار والنصوص. العرض لا يقل عن عرض تصميم الهاتف، ويزيد الارتفاع بدلاً منه (مساحة إضافية لا تكسر شيئاً).
    const MIN_CANVAS_WIDTH = 1600;
    let baseWidth = Math.round(BASE_CANVAS_HEIGHT * clampedAspect);
    let baseHeight = BASE_CANVAS_HEIGHT;
    if (baseWidth < MIN_CANVAS_WIDTH) {
        baseWidth = MIN_CANVAS_WIDTH;
        baseHeight = Math.round(MIN_CANVAS_WIDTH / clampedAspect);
    }

    scaler.style.width = baseWidth + 'px';
    scaler.style.height = baseHeight + 'px';
    scaler.style.minWidth = baseWidth + 'px';
    scaler.style.minHeight = baseHeight + 'px';
    scaler.style.maxWidth = baseWidth + 'px';
    scaler.style.maxHeight = baseHeight + 'px';
    scaler.style.boxShadow = '0 0 60px rgba(0, 0, 0, 0.85)';

    // DO NOT scale above 1.0 to prevent inflating/magnifying elements on large or high-DPI displays
    const scale = Math.min(1.0, effectiveH / baseHeight);

    scaler.style.transform = `translate(-50%, -50%) scale(${scale})`;
    scaler.style.transformOrigin = 'center center';
}

if (window.AlMeZ0Screen && typeof window.AlMeZ0Screen.onChange === 'function') {
    window.AlMeZ0Screen.onChange(() => {
        applyAutoScaling();
    });
}

window.addEventListener('resize', applyAutoScaling);
window.addEventListener('orientationchange', () => {
    stableLandscapeWidth = 0;
    stableLandscapeHeight = 0;
    applyAutoScaling();
    setTimeout(applyAutoScaling, 100);
    setTimeout(applyAutoScaling, 250);
    setTimeout(applyAutoScaling, 500);
});
if (window.screen && window.screen.orientation && typeof window.screen.orientation.addEventListener === 'function') {
    window.screen.orientation.addEventListener('change', () => {
        stableLandscapeWidth = 0;
        stableLandscapeHeight = 0;
        applyAutoScaling();
        setTimeout(applyAutoScaling, 100);
        setTimeout(applyAutoScaling, 250);
        setTimeout(applyAutoScaling, 500);
    });
}
window.addEventListener('pageshow', () => {
    applyAutoScaling();
    setTimeout(applyAutoScaling, 150);
});
document.addEventListener('DOMContentLoaded', () => {
    initDeviceMode();
    patchVideoJsTech();
    applyAutoScaling();
    if (window.AlMeZ0App && window.AlMeZ0App.isNative) {
        if (typeof window.AlMeZ0App.lockLandscape === 'function') {
            window.AlMeZ0App.lockLandscape();
        }
        if (typeof window.AlMeZ0App.setImmersiveFullscreen === 'function') {
            window.AlMeZ0App.setImmersiveFullscreen(true);
        }
    }
});
if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initDeviceMode();
    patchVideoJsTech();
    applyAutoScaling();
    if (window.AlMeZ0App && window.AlMeZ0App.isNative && typeof window.AlMeZ0App.setImmersiveFullscreen === 'function') {
        window.AlMeZ0App.setImmersiveFullscreen(true);
    }
}

// =========================================================
// DEVICE PROFILE ENGINE (TV Box / Receiver vs Phone vs PC)
// =========================================================
function initDeviceMode() {
    let mode = localStorage.getItem('mizo_device_mode');
    const ua = (navigator.userAgent || '').toLowerCase();
    const isElectronPlatform = document.body.classList.contains('platform-electron') || (window.AlMeZ0App && window.AlMeZ0App.isElectron) || ua.includes('electron');
    const isAndroidPlatform = document.body.classList.contains('platform-android') || (window.AlMeZ0App && window.AlMeZ0App.isAndroid) || ua.includes('android');
    const hasNativeTv = window.AndroidNativeBridge && typeof window.AndroidNativeBridge.isTvDevice === 'function' && window.AndroidNativeBridge.isTvDevice();
    const isAndroidNoTouch = isAndroidPlatform && (navigator.maxTouchPoints === 0 || (!('ontouchstart' in window) && !('msMaxTouchPoints' in navigator)));
    const isTv = window.MizoDisplay ? (hasNativeTv || (!window.AndroidNativeBridge && window.MizoDisplay.isTV())) : hasNativeTv || isAndroidNoTouch || ua.includes('tv') || ua.includes('box') || ua.includes('smart') || ua.includes('large') || ua.includes('amlogic') || ua.includes('rockchip') || ua.includes('allwinner');

    if (isElectronPlatform || (!isTv && !isAndroidPlatform && !('ontouchstart' in window) && window.innerWidth >= 1024)) {
        mode = 'desktop';
        localStorage.setItem('mizo_device_mode', 'desktop');
    } else if (isAndroidPlatform) {
        document.body.classList.add('platform-android');
        // في الأندرويد: مسموح بنمطين فقط (شاشة ورسيفر أو هاتف وتابلت) ولا وجود لنمط الكمبيوتر نهائياً
        if (mode === 'desktop' || !mode) {
            mode = isTv ? 'tv' : 'touch';
        }
    } else {
        if (!mode) mode = isTv ? 'tv' : 'touch';
    }


    applyDeviceMode(mode, false);
}

function applyDeviceMode(mode, showToast = false) {
    document.body.classList.remove('tv-device-mode', 'desktop-device-mode', 'touch-device-mode');
    document.body.classList.add(mode + '-device-mode');
    if (mode === 'tv') {
        document.body.classList.add('tv-mode');
    } else {
        document.body.classList.remove('tv-mode');
    }

    const iconMap = { tv: 'fa-tv', touch: 'fa-mobile-alt', desktop: 'fa-desktop' };
    const nameMap = { tv: 'شاشة أندرويد ورسيفر', touch: 'هاتف وتابلت (لمس)', desktop: 'كمبيوتر ولابتوب' };

    const navIcon = document.getElementById('navDeviceModeIcon');
    if (navIcon) navIcon.className = 'fas ' + (iconMap[mode] || 'fa-tv');

    const authName = document.getElementById('authDeviceModeName');
    if (authName) authName.innerText = nameMap[mode] || mode;

    const authIcon = document.getElementById('authDeviceModeIcon');
    if (authIcon) authIcon.className = 'fas ' + (iconMap[mode] || 'fa-tv');

    ['touch', 'tv', 'desktop'].forEach(m => {
        const card = document.getElementById('deviceCard' + m.charAt(0).toUpperCase() + m.slice(1));
        if (card) card.classList.toggle('active', m === mode);
    });

    applyAutoScaling();

    if (showToast && typeof Swal !== 'undefined') {
        Swal.fire({
            icon: 'success',
            title: 'تم تفعيل النمط بنجاح',
            text: `نمط التشغيل الحالي: ${nameMap[mode]}`,
            timer: 1800,
            showConfirmButton: false,
            background: '#151926',
            color: '#fff'
        });
    }
}

function selectDeviceMode(mode) {
    localStorage.setItem('mizo_device_mode', mode);
    localStorage.setItem('mizo_device_mode_manual', 'true');
    applyDeviceMode(mode, true);
    closeDeviceModeModal();
}

function openDeviceModeModal() {
    const isElectronPlatform = document.body.classList.contains('platform-electron') || (window.AlMeZ0App && window.AlMeZ0App.isElectron) || (navigator.userAgent || '').toLowerCase().includes('electron');
    const isAndroidPlatform = document.body.classList.contains('platform-android') || (window.AlMeZ0App && window.AlMeZ0App.isAndroid) || (navigator.userAgent || '').toLowerCase().includes('android');

    const cardTouch = document.getElementById('deviceCardTouch');
    const cardTv = document.getElementById('deviceCardTv');
    const cardDesktop = document.getElementById('deviceCardDesktop');

    if (isElectronPlatform || (!isAndroidPlatform && window.innerWidth >= 1024 && !('ontouchstart' in window))) {
        if (cardTouch) cardTouch.style.display = 'none';
        if (cardTv) cardTv.style.display = 'none';
        if (cardDesktop) cardDesktop.style.display = '';
    } else if (isAndroidPlatform) {
        if (cardDesktop) cardDesktop.style.display = 'none';
        if (cardTouch) cardTouch.style.display = '';
        if (cardTv) cardTv.style.display = '';
    }

    const modal = document.getElementById('deviceModeModal');
    if (modal) {
        modal.classList.remove('hidden');
        const mode = localStorage.getItem('mizo_device_mode') || 'touch';
        ['touch', 'tv', 'desktop'].forEach(m => {
            const card = document.getElementById('deviceCard' + m.charAt(0).toUpperCase() + m.slice(1));
            if (card) card.classList.toggle('active', m === mode);
        });
    }
}


function closeDeviceModeModal() {
    const modal = document.getElementById('deviceModeModal');
    if (modal) modal.classList.add('hidden');
}

// =========================================================
// LIVE TV REMOTE CONTROL & TUNING HELPERS (0-9, CH+/-, OSD)
// =========================================================
let tvNumberBuffer = '';
let tvNumberTimer = null;
let tvOsdTimer = null;

/** القناة السابقة أو التالية من لوحة المفاتيح: من قائمة القناة المفتوحة نفسها، لا من القسم الذي يتصفحه الآن. */
function playAdjacentLiveChannel(direction) {
    const q = window.mizoQueue;
    if (q && q.kind === 'live') mizoPlayAdjacent(direction);
}

function handleTvNumericKey(digit) {
    tvNumberBuffer += String(digit);
    const overlay = document.getElementById('tvChannelNumberOverlay');
    const textEl = document.getElementById('tvChannelNumberText');
    if (overlay && textEl) {
        textEl.innerText = tvNumberBuffer;
        overlay.classList.remove('hidden');
    }
    clearTimeout(tvNumberTimer);
    tvNumberTimer = setTimeout(() => {
        const targetNum = parseInt(tvNumberBuffer, 10);
        tvNumberBuffer = '';
        if (overlay) overlay.classList.add('hidden');
        if (targetNum === 0) { mzSwitchToLastChannel(); return; } // الصفر = آخر قناة (مثل ريموت التلفاز وأندرويد)
        if (isNaN(targetNum) || !currentItemsArray || !currentItemsArray.length) return;
        let target = currentItemsArray.find(item => item.num === targetNum || String(item.stream_id) === String(targetNum));
        if (!target && targetNum >= 1 && targetNum <= currentItemsArray.length) {
            target = currentItemsArray[targetNum - 1];
        }
        if (target) {
            playStream(target.stream_id, 'live', 'm3u8', target.name, target.stream_icon);
            showTvLiveOsd(target.name, target.stream_icon);
        }
    }, 1200);
}


/**
 * دليل البرامج (EPG): الآن/التالي للقناة المعروضة فقط، بطلب واحد بعد ثبات القناة ثانية واحدة
 * (التقليب السريع بين القنوات لا يرسل طلبات)، ومحفوظ 10 دقائق لكل قناة. لا يُطلب لكل قنوات القائمة
 * حتى لا تُحظر الـIP من لوحة السيرفر (حدود الاتصالات المتفق عليها).
 */
const mzEpgCache = {};
let mzEpgTimer = null;
function mzEpgDecode(t) {
    if (!t) return '';
    try { return decodeURIComponent(escape(atob(t))).trim(); } catch (e) { return String(t).trim(); }
}
/** «8:30 م» (نفس Ui.clock12 في أندرويد). */
function mzClock12(ms) {
    const d = new Date(ms), h = d.getHours();
    return (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (h < 12 ? mzL(' ص', ' AM') : mzL(' م', ' PM'));
}
function mzEpgLine(o) {
    if (!o) return '';
    const title = mzEpgDecode(o.title);
    if (!title) return '';
    const st = Number(o.start_timestamp), en = Number(o.stop_timestamp || o.end_timestamp);
    return st > 0 && en > 0 ? `${title}  (${mzClock12(st * 1000)} - ${mzClock12(en * 1000)})` : title;
}
/** برنامج القناة المفتوحة الآن (null حتى يصل)، ومكانا ظهوره: تحت اسم القناة أعلى المشغل، وفي بطاقة ملء الشاشة. */
let mzEpgNow = null;
function mzPaintEpg() {
    const c = mzEpgNow;
    const txt = c && c.now ? mzL('الآن: ', 'Now: ') + c.now + (c.next ? '  •  ' + mzL('التالي: ', 'Next: ') + c.next : '') : '';
    ['tvOsdEpg', 'playerEpgLine'].forEach((elId) => {
        const el = document.getElementById(elId);
        if (!el) return;
        el.textContent = txt;
        el.hidden = !txt;
    });
}
function mzLoadEpg(id) {
    clearTimeout(mzEpgTimer);
    mzEpgNow = null;
    mzPaintEpg();
    if (!id) return;
    const key = mizoAccKey(String(id)); // أرقام القنوات تتكرر بين السيرفرات
    const mine = () => !!currentStreamInfo && currentStreamInfo.type === 'live' && String(currentStreamInfo.id) === String(id);
    const later = (ms) => { mzEpgTimer = setTimeout(ask, Math.min(Math.max(ms, 60000), 3600000)); };
    const show = (c) => {
        mzEpgNow = c;
        mzPaintEpg();
        later(c.until - Date.now()); // بدأ برنامج جديد والمشاهد ما زال على القناة: يتحدّث السطر وحده
    };
    async function ask() {
        if (!mine()) return;
        const host = mzHostNow();
        if (!host || !state.username || document.hidden || mzGuard.resting(host)) { later(300000); return; }
        try {
            const url = `${host}/player_api.php?username=${encodeURIComponent(state.username)}&password=${encodeURIComponent(state.password)}&action=get_short_epg&stream_id=${encodeURIComponent(id)}&limit=2`;
            const res = await proxyFetch(url, false);
            const list = res && Array.isArray(res.epg_listings) ? res.epg_listings : [], t = Date.now();
            const end = list[0] ? Number(list[0].stop_timestamp || list[0].end_timestamp) * 1000 : 0;
            const c = { now: mzEpgLine(list[0]), next: mzEpgLine(list[1]), until: end > t ? end + 15000 : t + (list.length ? 600000 : 3600000) };
            mzEpgCache[key] = c;
            if (mine()) show(c);
        } catch (e) { if (mine()) later(600000); }
    }
    const c = mzEpgCache[key];
    if (c && c.until > Date.now()) show(c); else mzEpgTimer = setTimeout(ask, 1000);
}

/** بطاقة القناة في ملء الشاشة (الاسم والقسم والبرنامج) فوق شريط الأزرار. في المشغل الصغير الاسم ظاهر أعلى الصورة. */
function showTvLiveOsd(name, icon) {
    const osd = document.getElementById('tvLiveOsdBar');
    if (!osd || !document.body.classList.contains('in-live-fullscreen')) return;
    const nameEl = document.getElementById('tvOsdChannelName');
    const iconEl = document.getElementById('tvOsdChannelIcon');
    const catEl = document.getElementById('tvOsdCategoryName');
    if (nameEl) nameEl.innerText = name || mzL('قناة مباشرة', 'Live channel');
    if (iconEl) iconEl.src = icon || 'photo/logo.ico';
    const activeCat = document.querySelector('#liveCategories .list-item.active .cat-name');
    if (catEl && activeCat) catEl.innerText = activeCat.innerText;
    osd.classList.remove('hidden');
    clearTimeout(tvOsdTimer);
    tvOsdTimer = setTimeout(() => {
        osd.classList.add('hidden');
    }, 5000);
}

/**
 * قائمة التشغيل الجارية (قنوات القسم أو حلقات الموسم) وأزرار التالي/السابق في شريط المشغل،
 * مثل btn_next_item و btn_prev_item في مشغل أندرويد.
 */
window.mizoQueue = null;

function mizoSetQueue(kind, items, index) {
    if (!items || items.length < 2 || index < 0) { window.mizoQueue = null; return; }
    window.mizoQueue = { kind: kind, items: items.slice(), index: index };
}

/**
 * المفضلة ومتابعة المشاهدة ونقاط الاستئناف لكل حساب على حدة (مثل Store.scoped في مشغل أندرويد).
 * كانت مفاتيحها عامة، فمن عنده أكثر من سيرفر تختلط قوائمه، ويُستأنف فيلم من وقت فيلم آخر في
 * سيرفر مختلف يحمل نفس الرقم. البيانات القديمة تُنقل مرة واحدة للحساب النشط حتى لا يفقد العميل شيئاً.
 */
/**
 * تهريب نص قادم من لوحة السيرفر أو الحساب قبل وضعه في HTML (نص أو قيمة سمة). أسماء القنوات والأعمال
 * والصور تأتي من لوحات IPTV تعمل غالباً عبر http غير المشفر، فكان اسم قناة يحمل وسماً يُنفَّذ داخل
 * برنامج الكمبيوتر (حيث الحسابات وكلمات سرها) وداخل الموقع. مشغل أندرويد يعرضها كنص فلا يتأثر.
 */
function mzEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** قيمة نصية داخل onclick="...": اقتباس الجافاسكريبت أولاً ثم حماية HTML (mzEsc وحدها ترجع ' كما هي وقت التنفيذ). */
function mzArg(v) {
    return mzEsc(JSON.stringify(String(v === null || v === undefined ? '' : v)));
}

/** صيغة العدد في العربية (نفس Ui.arCount في أندرويد): واحد، اثنان، 3–10، 11 فأكثر، ومئات. */
function mzArCount(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    const r = Math.abs(n) % 100;
    if (n === 0 || (r >= 3 && r <= 10)) return n + ' ' + few;
    return n + ' ' + (r >= 11 ? many : many.replace(/ًا|اً/g, ''));
}
window.mzArCount = mzArCount;

/** رابط صورة داخل url('...') في CSS: بلا اقتباس أو أقواس أو فواصل أسطر تكسر القيمة. */
function mzCssUrl(v) {
    return String(v === null || v === undefined ? '' : v).replace(/['"()\\\n\r]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));
}

/** رقم آخر تشغيل بدأ؛ تزيده playStream وإغلاق المشغل، فلا تفتح محاولة مؤجلة فيلماً بعد إغلاقه. */
let mizoPlayToken = 0;
/** محتوى رفضه السيرفر وفتح غيره: يُعاد مرة واحدة وحده، وهذا اسمه حتى تبدأ تلك المحاولة. */
let mzRetriedItem = '';
/** انتظار رفض "مشغول" قبل إعادة نفس الرابط (نفس فواصل مشغل أندرويد: 21 ثانية إجمالاً). */
const MIZO_BUSY_DELAYS = [1500, 3000, 4500, 6000, 6000];

// =========================================================================
// لماذا لم يعمل هذا المحتوى؟ السبب الحقيقي بدل التخمين (نفس PlayDoctor وPanelGuard وFailPanel في أندرويد)
// =========================================================================
/*
 * السيرفر يرفض بالرمز نفسه (403 غالباً) لأسباب لا علاقة بينها: الاشتراك مفتوح على جهاز آخر، أو انتهى، أو أوقفه
 * السيرفر، أو أن السيرفر حظر شبكة الإنترنت كلها. كانت كلها تظهر «السيرفر مشغول الآن». الفحص سؤال واحد عن
 * الحساب، ثم (فقط لحساب سليم) أول بايتات من محتوى آخر:
 * - المحتوى الآخر يفتح: المشكلة في هذا الملف وحده.
 * - يُرفض هو أيضاً: السيرفر يرفض هذه الشبكة، والحل شبكة أخرى لا انتظار.
 */

/** رفض صريح: حد اتصالات أو حظر أو ضغط، لا ملف مفقود (404) ولا عطل (5xx). بعض اللوحات لها رموز خاصة (456 و884 مثلاً). */
function mzRefusal(c) {
    return [401, 403, 405, 406, 409, 423, 429].includes(c) || (c >= 450 && c <= 499) || (c >= 600 && c <= 999);
}

/** رد يستحق انتظاراً هادئاً ثم المحاولة من جديد. 405 و406 تخص صيغة الرابط، فتُجرَّب الصيغة الأخرى. */
function mizoIsBusyStatus(c) {
    return c !== 405 && c !== 406 && (mzRefusal(c) || (c >= 500 && c < 600));
}

/**
 * ذاكرة رفض السيرفر لهذه الجلسة. السيرفرات تحظر عنوان الشبكة عند كثرة الطلبات، وتكرار الطلب أثناء الحظر يطيله:
 * الطلبات التي لم يطلبها المشاهد (دليل القناة، تأكيد التاريخ) ترتاح عشر دقائق بعد الرفض، وسيرفر تأكد أنه يرفض
 * الشبكة كلها يُجرَّب مرتين بدل ست. أي نجاح أو شبكة أخرى يمحو ذلك فوراً، وضغطة المشاهد نفسه لا تُمنع أبداً.
 */
const mzGuard = (function () {
    const REST_MS = 10 * 60 * 1000;
    const api = new Map(), stream = new Map(), last = new Map();
    let net = null, vpn = false;
    const key = (url) => { try { return new URL(url).host.toLowerCase(); } catch (e) { return ''; } };
    const put = (map, url, isp) => { const k = key(url); if (k) map.set(k, { at: Date.now(), isp: isp || '' }); };
    const find = (map, url) => {
        const k = key(url), m = map.get(k);
        if (m && Date.now() - m.at < REST_MS) return m;
        if (m) map.delete(k);
        return null;
    };
    return {
        apiRefused: (url) => put(api, url),
        apiOk: (url) => api.delete(key(url)),
        /** السيرفر رفض طلباً على هذه الشبكة قبل قليل: الطلب الخفي ينتظر. */
        resting: (url) => !!find(api, url),
        /** تأكد أن السيرفر يرفض البث على هذه الشبكة كلها. */
        streamBlocked: (url, isp) => put(stream, url, isp),
        streamOk: (url) => stream.delete(key(url)),
        blocked: (url) => find(stream, url),
        /** آخر لحظة كان فيها بث من هذا السيرفر مفتوحاً على هذا الجهاز: السيرفر يبقى يحسب الاتصال المغلق ثواني بعدها. */
        streaming: (url) => { const k = key(url); if (k) last.set(k, Date.now()); },
        idleMs: (url) => { const at = last.get(key(url)); return at ? Date.now() - at : Infinity; },
        /** انقطعت الشبكة: بعد إعادة تشغيل الراوتر يكون العنوان أمام السيرفر جديداً ولو بقي عنوان الجهاز نفسه. */
        forget: () => { api.clear(); stream.clear(); },
        vpnOn: () => vpn,
        /** بصمة الشبكة الحالية (عناوين الجهاز فيها، تتغير بين الشبكات وVPN). فارغ = لا نعرف. */
        async network() {
            try {
                const n = window.electronAPI && window.electronAPI.netInfo ? await window.electronAPI.netInfo() : null;
                if (n) {
                    vpn = !!n.vpn;
                    // دولة VPN أخرى = عنوان آخر أمام السيرفر
                    const now = n.print + (window.MizoVpn ? window.MizoVpn.tag() : '');
                    if (net !== null && net !== now) this.forget();
                    net = now;
                }
            } catch (e) { }
            return net || '';
        }
    };
})();
window.addEventListener('offline', () => mzGuard.forget());

/**
 * سؤال واحد لمعرفة السبب: الرمز والنوع وأول max بايت، ثم يُقطع. غياب الرد نتيجة مفيدة هنا (الرمز 0). في برنامج
 * الكمبيوتر (webSecurity معطل) تُقرأ الرموز فعلاً.
 */
async function mzProbe(url, max, firstBytes) {
    const out = { code: 0, type: '', head: '', html: false, opens: false };
    const asked = Date.now();
    let turn = '';
    try {
        const job = panelRun(async () => {
            if (turn) return;
            turn = 'mine';
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 9000);
            try {
                const r = await fetch(url, { headers: firstBytes ? { Range: 'bytes=0-' + (max - 1) } : {}, cache: 'no-store', signal: ctrl.signal });
                panelDataAt = Date.now();
                out.code = r.status;
                out.type = String(r.headers.get('content-type') || '').toLowerCase();
                const reader = r.body && r.body.getReader(), dec = new TextDecoder();
                for (let n = 0; reader && n < max;) {
                    const x = await reader.read();
                    if (x.done) break;
                    n += x.value.length;
                    out.head += dec.decode(x.value, { stream: true });
                }
            } finally {
                clearTimeout(timer);
                ctrl.abort();
            }
        });
        // الدور مشغول بطلبات قوائم لا يرد عليها السيرفر منذ سبع ثوانٍ: هذا نفسه جواب، فلا ننتظر انتهاء مهلاتها
        await Promise.race([job, new Promise((late) => {
            const t = setInterval(() => {
                if (turn) clearInterval(t);
                else if (Date.now() - Math.max(asked, panelDataAt) > 7000) { turn = 'late'; clearInterval(t); late(); }
            }, 400);
        })]);
    } catch (e) { }
    const h = out.head.slice(0, 200).replace('\uFEFF', '').trim().toLowerCase();
    out.html = /^<(!doctype html|html|head)/.test(h) || (h[0] === '<' && out.type.startsWith('text/html'));
    out.opens = (out.code === 200 || out.code === 206) && !!out.head && !out.html;
    return out;
}

/** هل الإنترنت نفسه يعمل؟ (الجهاز متصل بالراوتر، والراوتر بلا إنترنت، حالة شائعة) */
async function mzInternet() {
    if (navigator.onLine === false) return false;
    for (const [url, code] of [['http://connectivitycheck.gstatic.com/generate_204', 204], ['https://almezo.store/version.json', 200]]) {
        const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 5000);
        try {
            const r = await fetch(url, { cache: 'no-store', redirect: 'manual', signal: ctrl.signal });
            if (r.status === code) return true;
        } catch (e) {
        } finally {
            clearTimeout(timer);
            ctrl.abort();
        }
    }
    return false;
}

/** اسم شركة الإنترنت (الخدمة نفسها التي تحدد مدينة الطقس، بلا أي بيانات عن العميل). فارغ إن تعذر. */
const mzIspSaved = { net: null, name: '' };
async function mzIsp() {
    const net = await mzGuard.network();
    if (mzIspSaved.name && mzIspSaved.net === net) return mzIspSaved.name;
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 4000);
    try {
        const r = await fetch('https://api.ipapi.is/', { cache: 'no-store', signal: ctrl.signal });
        const o = r.ok ? await r.json() : {};
        const named = (v, k) => String((v && typeof v === 'object' ? v[k] : v) || '').trim();
        const name = (named(o.company, 'name') || named(o.asn, 'org')).replace(/^AS\d+\s+/, '').replace(/[<>"\x00-\x1f]/g, '').slice(0, 40).trim();
        mzIspSaved.net = net;
        mzIspSaved.name = name;
        return name;
    } catch (e) {
        return '';
    } finally {
        clearTimeout(timer);
    }
}

/** تاريخ انتهاء محفوظ مضى؟ (فارغ أو 0 = بلا نهاية) */
function mzIsOver(info) {
    const raw = String((info && info.exp_date) || '').trim();
    return /^\d+$/.test(raw) && Number(raw) > 0 && Number(raw) * 1000 < Date.now();
}

/** حالة الاشتراك من السيرفر نفسه بطلب واحد صغير. ok = فعّال، ولا جهاز آخر يستعمله. saved = آخر بيانات محفوظة. */
async function mzAskAccount(host, user, pass, saved) {
    const r = await mzProbe(`${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`, 65536, false);
    // مع VPN الميزو: السيرفر صامت، أو خادم VPN نفسه لا يرد
    if (!r.code) return { why: !await mzInternet() ? 'offline' : window.MizoVpn && await window.MizoVpn.trouble() === 'exit' ? 'exit' : 'unreach', code: 0 };
    let info = null, json = false;
    if (r.code === 200) {
        try {
            const o = JSON.parse(r.head.trim() || 'null');
            json = true;
            if (o && o.user_info && typeof o.user_info === 'object') info = o.user_info;
        } catch (e) { }
    }
    if (!info) {
        if (r.code >= 500 && r.code < 600) return { why: 'server', code: r.code };
        if (mzIsOver(saved)) return { why: 'expired', code: r.code };
        if (json) return { why: 'wrong', code: r.code };
        // رفض صريح، أو صفحة منع بدل الرد: الباب مغلق أمام هذه الشبكة كلها
        if (mzRefusal(r.code) || r.html) { mzGuard.apiRefused(host); return { why: 'blocked', code: r.code }; }
        return { why: 'server', code: r.code === 200 ? 0 : r.code };
    }
    mzGuard.apiOk(host);
    if ('auth' in info ? Number(info.auth) !== 1 : !info.username) return { why: mzIsOver(saved) ? 'expired' : 'wrong', code: r.code };
    const status = String(info.status || 'Active').trim().toLowerCase();
    const max = parseInt(info.max_connections, 10) || 0, active = parseInt(info.active_cons, 10) || 0;
    const why = status === 'expired' || mzIsOver(info) ? 'expired'
        : status === 'banned' || status === 'disabled' ? 'disabled'
            : max > 0 && active >= max ? 'inuse' : 'ok';
    return { why, code: r.code, devices: why === 'inuse' ? max : 0, info };
}

/** يضيف شركة الإنترنت لمشكلة سببها الشبكة، ويميّز رفض عنوان VPN يعمل على الجهاز. */
async function mzWithIsp(r) {
    if (!['blocked', 'unreach', 'vpn', 'exit'].includes(r.why)) return r;
    const V = window.MizoVpn;
    if (V && V.on()) { // السبب من طريق VPN الميزو، لا من شركة الإنترنت
        r.exit = V.where();
        r.isp = 'VPN ' + V.country();
        return r;
    }
    if (!r.isp) r.isp = await mzIsp();
    if (r.why === 'blocked' && mzGuard.vpnOn()) r.why = 'vpn';
    return r;
}

/** عناوين الأقسام داخل القوائم («#### الرياضة ####») أسماء بلا بث. */
const MZ_HEADING = /^\s*$|^\s*[#=*~_\u25AC\u2550\u2022-]{2}|[#=*~_\u25AC\u2550\u2022-]{3}/;

/** رابط لمحتوى آخر من السيرفر نفسه لم نجرّبه، من المحفوظ في الجهاز فقط (لا طلب للسيرفر)، أو فارغ. */
async function mzOtherItem(from, d, seen) {
    // قناة رُفضت تُقارن بقناة تُسأل بالصيغة الثانية: رفض الصيغة نفسها لا يقول أهي الشبكة محظورة أم الصيغة ممنوعة لهذا
    // الاشتراك. واشتراك أعلن صيغة واحدة يُسأل بها
    const liveExt = mzLiveOnly() || (d.type === 'live' && !/\.ts(\?|$)/i.test(d.url) ? 'ts' : 'm3u8');
    const link = (kind, id, ext) => `${d.host}/${kind}/${encodeURIComponent(d.user)}/${encodeURIComponent(d.pass)}/${id}.${ext}`;
    const fresh = (kind, id, ext) => {
        if (id === undefined || id === null || (kind === d.folder && String(id) === String(d.id))) return '';
        const url = link(kind, id, ext);
        if (seen.has(url)) return '';
        seen.add(url);
        return url;
    };
    if (from === 'next') {
        const q = window.mizoQueue;
        if (!q || !Array.isArray(q.items)) return '';
        for (const i of [q.index + 1, q.index - 1]) {
            const it = q.items[i];
            const url = it && (q.kind === 'live' ? fresh('live', it.stream_id, liveExt) : fresh('series', it.id, it.ext || 'mp4'));
            if (url) return url;
        }
        return '';
    }
    const saved = await mzSavedList(`get_${from}_streams`);
    if (!saved) return '';
    const list = saved.data;
    // بعد محاولة لم تحسم: من وسط القائمة، فالمتجاورات قد تُحذف معاً
    for (let i = seen.size ? list.length >> 1 : 0; i < list.length; i++) {
        const it = list[i];
        if (!it || MZ_HEADING.test(String(it.name || ''))) continue;
        const url = from === 'live' ? fresh('live', it.stream_id, liveExt) : fresh('movie', it.stream_id, it.container_extension || 'mp4');
        if (url) return url;
    }
    return '';
}

/**
 * بعد الفشل النهائي، والمشغل متوقف (لا اتصال بث مفتوح).
 * d = { type, id, url, host, user, pass, code, badFile, cold, account, accountAt, alive() }
 * يعيد { why, code, isp, devices, recent, accountOk, othersOpen, info }
 */
async function mzDiagnose(d) {
    let r;
    try { r = await mzLookWhy(d); } catch (e) { console.warn('[Why]', e); r = mzGuessWhy(d.code, d.badFile); }
    if (['blocked', 'unreach', 'vpn', 'server'].includes(r.why) && d.alive()) {
        // ربما غيّر المدير عنوان السيرفر والمحتوى مفتوح بالعنوان القديم: نكمل بالجديد بلا رسالة
        await mzRefreshServerHosts(0);
        const now = mzHostNow();
        if (now && now !== d.host) return { why: 'moved', code: r.code };
    }
    return r;
}

/** عنوان سيرفر الاشتراك المفتوح الآن: قائمة المدير أولاً. */
function mzHostNow() {
    const code = state.serverCode || sessionStorage.getItem('sp_server_code');
    return ((code && mzServerHost(code, '')) || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host') || (state.hostUrls && state.hostUrls[0]) || '').replace(/\/+$/, '');
}

function mzGuessWhy(code, badFile) {
    return { why: !code ? (badFile ? 'file' : 'unreach') : code >= 500 && code < 600 ? 'server'
        : code === 404 || code === 410 ? 'missing' : mzRefusal(code) ? 'busy' : 'server', code: code || 0 };
}

/** آخر محتوى رُفض وفتح السيرفر غيره، ومتى. */
let mzOthersOpen = { key: '', at: 0 };

async function mzLookWhy(d) {
    if (navigator.onLine === false) return { why: 'offline', code: 0 };
    await mzGuard.network();
    d.folder = d.type === 'vod' ? 'movie' : d.type;
    let code = d.code || 0, refused = mzRefusal(code);
    const known = refused && mzGuard.blocked(d.url);
    if (known) return mzWithIsp({ why: 'blocked', code, isp: known.isp, accountOk: true });
    const blocked = async (c) => {
        const r = await mzWithIsp({ why: 'blocked', code: c, accountOk: true });
        mzGuard.streamBlocked(d.url, r.isp);
        return r;
    };

    // إجابة أثناء المحاولات قد تكون تغيّرت: جهاز آخر أغلق، أو أفرج السيرفر عن اتصالنا السابق
    let a = d.account;
    if (!a || Date.now() - d.accountAt > 20000 || a.why === 'inuse') a = await mzAskAccount(d.host, d.user, d.pass, state.userInfo);
    if (a.info) mzSaveUserInfo(a.info);
    if (a.why === 'inuse') a.recent = !d.cold;
    // انتهى أو أُوقف أو لا رد أو عطل عام: هذا هو السبب مهما كان رمز الملف
    if (a.why !== 'ok' && !(a.why === 'inuse' && !refused)) return mzWithIsp(a);
    if (code >= 500 && code < 600) return { why: 'server', code };

    if (d.badFile) {
        // رد وصل وليس فيديو: صفحة منع من شركة الإنترنت أو من السيرفر، أو ملف تالف فعلاً
        const own = await mzProbe(d.url, 1024, true);
        if (own.html) return blocked(own.code);
        if (!mzRefusal(own.code)) return { why: 'file', code: own.code };
        code = own.code;
        refused = true;
    }

    // محتوى آخر من السيرفر نفسه: يفتح = المشكلة في هذا وحده، ويُرفض = السيرفر يرفض هذه الشبكة. نتوقف عند أول رد
    // حاسم؛ «غير موجود» لا يحسم وحده (قناة متوقفة أو فيلم محذوف)، لكن بعض اللوحات تُخفي الرفض خلفه
    const missing = code === 404 || code === 410, seen = new Set(), t0 = Date.now();
    let gone = 0;
    // محاولتنا الثانية للمحتوى نفسه رُفضت، وغيره فُتح قبل لحظات: الجواب معروف، فلا طلب جديد
    if (refused && mzOthersOpen.key === d.type + ':' + d.id && Date.now() - mzOthersOpen.at < 60000) return { why: 'item', code, othersOpen: true };
    // القناة تُقارن بفيلم أولاً: اشتراك يمنع صيغة واحدة للقنوات يرفض القناة المجاورة أيضاً، والشبكة سليمة
    for (const from of d.type === 'vod' ? ['vod', 'live', 'vod'] : d.type === 'live' ? ['vod', 'next', 'live'] : ['next', 'vod', 'live']) {
        if (!d.alive() || gone >= 2 || Date.now() - t0 > 15000) break;
        const other = await mzOtherItem(from, d, seen);
        if (!other) continue;
        const r = await mzProbe(other, 1024, true);
        if (r.opens) {
            mzGuard.streamOk(d.url);
            mzGuard.streaming(d.url); // السيرفر يحسب اتصال الفحص نفسه ثواني، فالرفض بعده مباشرة متوقع
            mzOthersOpen = { key: d.type + ':' + d.id, at: Date.now() };
            return { why: refused ? 'item' : missing ? 'missing' : 'server', code, othersOpen: true };
        }
        if (r.code >= 500 && r.code < 600) return { why: 'server', code: r.code };
        if (r.html || mzRefusal(r.code)) return blocked(refused ? code : r.code);
        if (r.code) gone++;
        else if (!code) break;
    }
    if (!code) return gone ? { why: 'server', code: 0 } : mzWithIsp({ why: 'unreach', code: 0 });
    return missing && gone >= 2 ? blocked(code) : mzGuessWhy(code, false);
}

/** VPN الميزو كان يعمل: السبب من طريقه، والحل دولة أخرى أو إيقافه (FailPanel.exitWords بأندرويد). */
function mzExitWords(r) {
    const x = mzEsc(r.exit);
    if (r.why === 'exit') return ['fa-shield-halved', mzL('خادم VPN لا يرد', 'The VPN server is not answering'),
        mzL('توقف الاتصال بخادم ' + x + '. جرّب دولة أخرى، أو أوقف VPN.', 'The connection to ' + x + ' stopped. Try another country, or turn the VPN off.')];
    if (r.why === 'unreach') return ['fa-plug-circle-xmark', mzL('السيرفر لا يرد عبر VPN', 'The server does not answer through the VPN'),
        mzL('اتصل VPN بخادم ' + x + '، لكن السيرفر لا يرد من هناك. قد يكون متوقفًا مؤقتًا. جرّب دولة أخرى، أو أوقف VPN.',
            'The VPN is connected to ' + x + ', but the server does not answer from there. It may be down for a while. Try another country, or turn the VPN off.')];
    return ['fa-shield-halved', mzL('السيرفر لا يقبل دولة VPN هذه', 'The server refuses the VPN country'),
        mzL((r.accountOk ? 'اشتراكك سليم، لكن السيرفر' : 'السيرفر') + ' لا يقبل الاتصال من خادم ' + x + '. جرّب دولة أخرى، أو أوقف VPN.',
            (r.accountOk ? 'Your subscription is fine, but the server' : 'The server') + ' does not accept connections from ' + x + '. Try another country, or turn the VPN off.')];
}

/** أيقونة وعنوان وشرح لكل سبب: ما حدث فعلاً، ثم ما يفعله العميل. النصوص نفسها في FailPanel.words بأندرويد. */
function mzWhyText(r, type) {
    const live = type === 'live', series = type === 'series', login = type === 'login';
    // مسافات اسم الشركة لا ينقطع السطر عندها، وإلا انقلب القوسان بين سطرين
    const isp = r.isp ? ' \u2068(' + mzEsc(r.isp).replace(/ /g, '\u00A0') + ')\u2069' : '';
    const other = live ? 'قناة أخرى' : series ? 'حلقة أخرى' : 'فيلمًا آخر';
    const thing = live ? 'channel' : series ? 'episode' : 'movie';
    if (r.exit) return mzExitWords(r);
    // زر VPN جاهز ومتوقف: هو الحل الأول
    const vpn = !!window.MizoVpn && window.MizoVpn.available() && !window.MizoVpn.on();
    switch (r.why) {
        case 'offline': return ['fa-wifi', mzL('لا يوجد اتصال بالإنترنت', 'No internet connection'),
            mzL('تحقق من الواي فاي أو كابل الإنترنت' + (login ? '، ثم أعد المحاولة.' : '. يكمل المشغل وحده فور عودة الإنترنت.'),
                'Check your Wi-Fi or network cable' + (login ? ', then try again.' : '. The player continues by itself when the internet is back.'))];
        case 'unreach': return ['fa-plug-circle-xmark', mzL('تعذر الوصول إلى السيرفر', 'Cannot reach the server'), vpn
            ? mzL('الإنترنت يعمل عندك، لكن السيرفر لا يرد على شبكتك' + isp + '. قد تكون شركة الإنترنت تحجبه: شغّل VPN ليفتح السيرفر على شبكتك. إن بقي لا يرد فهو متوقف مؤقتًا.',
                'Your internet works, but the server does not answer on your network' + isp + '. Your internet company may be blocking it: turn on the VPN to open the server on your network. If it still does not answer, the server may be down for a while.') :
            mzL('الإنترنت يعمل عندك، لكن السيرفر لا يرد على شبكتك' + isp + '. قد يكون متوقفًا مؤقتًا، أو أن شركة الإنترنت تحجبه. أعد المحاولة بعد قليل، أو جرّب شبكة أخرى مثل نقطة اتصال الهاتف.',
                'Your internet works, but the server does not answer on your network' + isp + '. It may be down for a while, or your internet company may be blocking it. Try again later, or use another network such as your phone\'s hotspot.')];
        case 'blocked': return ['fa-shield-halved', mzL('السيرفر لا يقبل شبكة الإنترنت هذه', 'The server refuses this internet network'),
            mzL((r.accountOk ? 'اشتراكك سليم، لكن السيرفر يرفض الاتصال من شبكتك الحالية' : 'يرفض السيرفر أي اتصال من شبكتك الحالية') + isp + '. جرّب شبكة أخرى مثل نقطة اتصال الهاتف، أو أطفئ الراوتر دقيقة ثم شغّله.',
                (r.accountOk ? 'Your subscription is fine, but the server refuses connections from your current network' : 'The server refuses every connection from your current network') + isp + '. Try another network such as your phone\'s hotspot, or switch your router off for a minute and on again.')];
        case 'vpn': return ['fa-shield-halved', mzL('السيرفر لا يقبل برنامج VPN الذي يعمل على جهازك', 'The server refuses the VPN on your device'),
            mzL('أوقف برنامج VPN، أو غيّر الدولة فيه، ثم أعد المحاولة.', 'Turn the VPN off, or choose another country in it, then try again.')];
        case 'inuse':
            if (r.recent) return ['fa-user-lock', mzL('ما زال السيرفر يحسب اشتراكك قيد الاستعمال', 'The server still counts your subscription as in use'),
                mzL('لم يُغلق بعد ما كنت تشاهده قبل قليل، أو أن اشتراكك مفتوح على جهاز آخر. انتظر دقيقة، ثم أعد المحاولة.',
                    'It has not closed what you were watching a moment ago yet, or your subscription is open on another device. Wait a minute, then try again.')];
            return ['fa-user-lock', mzL('اشتراكك يعمل الآن على جهاز آخر', 'Your subscription is playing on another device'), r.devices <= 1
                ? mzL('يسمح اشتراكك بجهاز واحد في الوقت نفسه. أغلقه على الجهاز الآخر، ثم أعد المحاولة.', 'Your subscription allows one device at a time. Close it on the other device, then try again.')
                : mzL(r.devices === 2 ? 'يسمح اشتراكك بجهازين في الوقت نفسه، وكلاهما يعمل الآن. أغلق أحدهما، ثم أعد المحاولة.'
                    : 'يسمح اشتراكك بعدد ' + mzArCount(r.devices, 'جهاز', 'جهازين', 'أجهزة', 'جهازًا') + ' في الوقت نفسه، وكلها تعمل الآن. أغلق أحدها، ثم أعد المحاولة.',
                    'Your subscription allows ' + r.devices + ' devices at a time, and all of them are in use. Close one, then try again.')];
        case 'expired': return ['fa-calendar-xmark', mzL('انتهى اشتراكك في هذا السيرفر', 'Your subscription on this server has ended'),
            mzL('جدّد اشتراكك، ثم أعد ' + (login ? 'المحاولة.' : 'التشغيل.'), 'Renew your subscription, then ' + (login ? 'try' : 'play') + ' again.')];
        case 'disabled': return ['fa-user-slash', mzL('أوقف السيرفر اشتراكك', 'The server has suspended your subscription'),
            mzL('تواصل معنا لمعرفة السبب وإعادة تشغيله.', 'Contact us to find out why and get it working again.')];
        case 'wrong': return ['fa-user-slash', mzL('السيرفر لم يتعرف على حسابك', 'The server does not recognise your account'),
            mzL('ربما تغيّرت كلمة المرور أو حُذف الحساب. تواصل معنا، أو سجّل الدخول ببياناتك الجديدة.', 'The password may have changed, or the account was removed. Contact us, or sign in with your new details.')];
        case 'server': return ['fa-server', mzL('في السيرفر عطل مؤقت', 'Temporary server problem') + (r.code >= 400 ? ' \u2068(' + r.code + ')\u2069' : ''),
            mzL('المشكلة من السيرفر نفسه، لا من جهازك ولا من الإنترنت عندك. أعد المحاولة بعد قليل.', 'The problem is on the server, not your device or your internet. Try again in a little while.')];
        case 'item': return ['fa-ban', mzL('السيرفر يرفض تشغيل ' + (live ? 'هذه القناة' : series ? 'هذه الحلقة' : 'هذا الفيلم'), 'The server refuses to play this ' + thing),
            mzL('اشتراكك سليم، وبقية المحتوى يعمل. جرّب ' + other + '، وأبلغنا لنصلح المشكلة.', 'Your subscription is fine and other content works. Try another one, and report this to us so we can fix it.')];
        case 'missing':
            if (live) return ['fa-file-circle-xmark', mzL('هذه القناة لا تعمل الآن', 'This channel is not working now'),
                mzL('لا يرسل السيرفر بثها الآن. جرّب قناة أخرى، أو عُد إليها بعد قليل.', 'The server is not sending it right now. Try another channel, or come back later.')];
            return ['fa-file-circle-xmark', mzL((series ? 'ملف هذه الحلقة' : 'هذا الفيلم') + ' غير موجود على السيرفر الآن', 'This ' + thing + ' is not on the server right now'),
                mzL('حُذف الملف من السيرفر، أو لم يُرفع بعد. جرّب ' + other + '، أو أبلغنا بالمشكلة.', 'The file was removed from the server or has not been uploaded yet. Try another one, or report the problem to us.')];
        case 'file':
            if (live) return ['fa-file-circle-exclamation', mzL('بث هذه القناة فيه مشكلة', 'This channel\'s stream is damaged'),
                mzL('يرسل السيرفر بثًا لا يمكن قراءته. جرّب قناة أخرى، أو أبلغنا بالمشكلة.', 'The server is sending a stream that cannot be read. Try another channel, or report the problem to us.')];
            return ['fa-file-circle-exclamation', mzL('الملف على السيرفر فيه مشكلة', 'The file on the server is damaged'),
                mzL('لا يمكن قراءة ' + (series ? 'هذه الحلقة' : 'هذا الفيلم') + '. أعد المحاولة بعد قليل، أو أبلغنا بالمشكلة.', 'This ' + thing + ' cannot be read. Try again later, or report the problem to us.')];
        case 'stopped': return ['fa-tower-broadcast', live ? mzL('توقفت القناة من السيرفر', 'The server stopped this channel') : mzL('توقف البث من السيرفر', 'The server stopped the stream'),
            live ? mzL('جرّب قناة أخرى، أو أعد المحاولة بعد قليل.', 'Try another channel, or try again in a moment.')
                : mzL('أعد المحاولة بعد قليل لتكمل من الموضع نفسه.', 'Try again in a moment to continue from the same position.')];
        case 'local': return ['fa-download', mzL('تعذر فتح الملف المنزّل', 'Cannot open the downloaded file'),
            mzL('ربما نُقل الملف أو حُذف من جهازك. احذفه من صفحة التنزيلات، ثم نزّله من جديد.', 'The file may have been moved or deleted. Remove it from Downloads, then download it again.')];
        case 'format': return ['fa-film', live ? mzL('صيغة هذه القناة غير مدعومة على هذا الكمبيوتر', 'This channel\'s format is not supported on this computer')
            : mzL('صيغة هذا الملف غير مدعومة في مشغل الكمبيوتر', 'This file\'s format is not supported by the desktop player'),
            mzL('يمكنك تشغيله في مشغل VLC المجاني إن كان مثبتًا على جهازك.', 'You can play it in the free VLC player if it is installed on your computer.')];
        default: return ['fa-hourglass-half', mzL('السيرفر يرفض التشغيل الآن', 'The server is refusing playback right now'),
            mzL('أعد المحاولة بعد لحظات. إن تكرر ذلك فجرّب شبكة إنترنت أخرى، أو أبلغنا بالمشكلة.', 'Try again in a moment. If it keeps happening, try another internet network, or report the problem to us.')];
    }
}

/** اسم السيرفر المفتوح كما يعرفه العميل. */
function mzServerName() {
    let name = '';
    try { name = (JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}')).name || ''; } catch (e) { }
    return name || 'IPTV';
}

/** السطر الصغير أسفل الرسالة: من يصوّر الشاشة لنا نعرف منه السبب والسيرفر والنسخة. */
function mzWhyMark(r, server) {
    let ver = '';
    try { ver = (window.electronAPI && window.electronAPI.appVersion) || (typeof CURRENT_APP_VERSION !== 'undefined' ? CURRENT_APP_VERSION : ''); } catch (e) { }
    return mzL('رمز المشكلة: ', 'Problem code: ') + '\u2066' + r.why + (r.code ? '-' + r.code : '') + (r.exit ? ' ' + r.isp : '') + '\u2069 · ' + (server || mzServerName()) + (ver ? ' · ' + ver : '');
}

/** رسالة التجديد عبر واتساب، كل معلومة في سطر (نفس ExpiryReminder.renewMessage في أندرويد). */
function mzRenewMessage(server, user, ended) {
    return 'السلام عليكم ورحمة الله وبركاته،\nأريد تجديد اشتراكي' + (ended ? ' المنتهي' : '') + '.\nالسيرفر: ' + server + '\nاسم المستخدم: ' + user;
}

function mzOpenWhatsApp(msg) {
    const url = 'https://wa.me/218945772649?text=' + encodeURIComponent(msg);
    if (window.AlMeZ0App && typeof window.AlMeZ0App.openExternal === 'function') window.AlMeZ0App.openExternal(url);
    else window.open(url, '_blank');
}

/** تجديد الاشتراك أو السؤال عنه عبر واتساب. */
function mzContactUs(renew, server, user) {
    mzOpenWhatsApp(renew ? mzRenewMessage(server, user, true)
        : 'السلام عليكم ورحمة الله وبركاته،\nاشتراكي لا يعمل، وأحتاج إلى مساعدتكم.\nالسيرفر: ' + server + '\nاسم المستخدم: ' + user);
}

/**
 * يسأل السيرفر عن ملف فيلم/حلقة بطلب صغير (أول بايت فقط) يُقطع فور وصول الرد: الرمز والنوع والحجم. في برنامج
 * الكمبيوتر (webSecurity معطل) تُقرأ فعلاً؛ في المتصفح يمنعها CORS فيعود الرمز 0 ويكمل المشغل كالسابق.
 */
async function mizoProbeFile(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-15' }, cache: 'no-store', signal: ctrl.signal });
        const total = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || '');
        const head = [];
        if (r.ok && r.body) {
            const reader = r.body.getReader();
            while (head.length < 12) {
                const x = await reader.read();
                if (x.done) break;
                head.push(...x.value.subarray(0, 16));
            }
        }
        return {
            status: r.status,
            type: String(r.headers.get('content-type') || '').toLowerCase(),
            size: total ? Number(total[1]) : (r.status === 200 && Number(r.headers.get('content-length'))) || 0,
            damaged: r.ok && !mizoVideoHead(head)
        };
    } catch (e) {
        return { status: 0, type: '', size: 0 };
    } finally {
        clearTimeout(timer);
        try { ctrl.abort(); } catch (e) { }
    }
}

/** أول بايتات الملف توقيع فيديو معروف؟ (mp4 وmkv وavi وts وflv وmpg وwmv) غيرها ملف تالف، لا صيغة ينقصها مشغل. */
function mizoVideoHead(b) {
    const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
    return ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid'].some((s) => at(4, s))
        || (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3)
        || at(0, 'RIFF') || at(0, 'FLV') || at(0, 'OggS') || at(0, '.RMF') || at(0, 'ID3')
        || b[0] === 0x47 || b[4] === 0x47
        || (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] >= 0xB0)
        || (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xB2 && b[3] === 0x75);
}

/** الرد ملف فيديو فعلاً؟ بعض السيرفرات ترد بـ200 ومعها صفحة أو رسالة نصية بدل الفيلم. */
function mizoIsVideoAnswer(info) {
    if (!(info.status >= 200 && info.status < 300)) return false;
    if (/text\/html|json|xml/.test(info.type)) return false;
    return !(/^text\//.test(info.type) && info.size > 0 && info.size < 1024 * 1024);
}

let mizoKeysScoped = false;
function mizoAccKey(base) {
    let id = '';
    try { id = localStorage.getItem('sp_active_acc_id') || ''; } catch (e) { }
    if (!id) return base;
    if (!mizoKeysScoped) {
        mizoKeysScoped = true;
        try {
            if (localStorage.getItem('sp_keys_scoped_v1') !== '1') {
                const legacy = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.indexOf('@') < 0 && (/^sp_(favs|continue)_(live|vod|series)$/.test(k) || k.indexOf('sp_progress_') === 0)) legacy.push(k);
                }
                legacy.forEach(function (k) {
                    const scopedKey = k + '@' + id;
                    if (localStorage.getItem(scopedKey) === null) localStorage.setItem(scopedKey, localStorage.getItem(k));
                    localStorage.removeItem(k);
                });
                localStorage.setItem('sp_keys_scoped_v1', '1');
            }
        } catch (e) { }
    }
    return base + '@' + id;
}

function mizoPlayAdjacent(delta) {
    if (typeof mzCancelNextCountdown === 'function' && mzNextTimer) mzCancelNextCountdown();
    const q = window.mizoQueue;
    if (!q) return;
    let i = q.index + delta;
    if (q.kind === 'live') {
        // القنوات تدور: بعد الأخيرة نعود للأولى. والعناوين الفاصلة («#### الرياضة ####») ليست قنوات فنتخطاها
        const n = q.items.length;
        i = (i % n + n) % n;
        for (let k = 0; k < n && MZ_HEADING.test(String(q.items[i].name || '')); k++) i = (i + (delta < 0 ? -1 : 1) + n) % n;
    } else if (i < 0 || i >= q.items.length) {
        if (typeof showToast === 'function') {
            showToast(delta > 0 ? 'هذه آخر حلقة في الموسم' : 'هذه أول حلقة في الموسم', 'info');
        }
        return;
    }
    q.index = i;
    const it = q.items[i];
    if (q.kind === 'live') {
        // ضغطات متتالية: يظهر الاسم فوراً وتُفتح القناة الأخيرة وحدها بعد إغلاق السابقة، فلا يصل السيرفر
        // طلبٌ عن كل قناة مرّ عليها المشاهد (كثرة الطلبات في ثوانٍ سبب من أسباب حظر عنوان العميل)
        clearTimeout(mizoPlayAdjacent.pending);
        mizoPlayToken++;
        if (window.hlsInstance) { try { window.hlsInstance.stopLoad(); } catch (e) { } }
        mizoReleaseVideos();
        clearTimeout(mzEpgTimer);
        mzEpgNow = null;
        mzPaintEpg();
        document.querySelectorAll('#livePlayerWrapper .mz-play-fail').forEach((x) => x.remove());
        const wait = document.getElementById('liveChannelLoadingOverlay'), title = document.getElementById('liveLoadingChannelTitle');
        if (title) title.innerText = `جاري تشغيل ${it.name}...`;
        if (wait) wait.classList.remove('hidden');
        showTvLiveOsd(it.name, it.stream_icon);
        mizoPlayAdjacent.pending = setTimeout(function () {
            mizoPlayAdjacent.pending = null;
            playStream(it.stream_id, 'live', 'm3u8', it.name, it.stream_icon);
            showTvLiveOsd(it.name, it.stream_icon);
        }, 600);
    } else {
        // نفس إصلاح مشغل أندرويد (playIndex): اللوحة تسمح باتصال واحد وتبقى تحسب المغلق بضع ثوانٍ،
        // فنغلق الحلقة الحالية أولاً ثم نفتح التالية بعد مهلة. الضغط المتكرر يُبقي آخر اختيار فقط.
        clearTimeout(mizoPlayAdjacent.pending);
        mizoPlayToken++; // محاولات الحلقة الحالية المؤجلة لا تُفتح خلال المهلة
        if (window.hlsInstance) {
            try { window.hlsInstance.stopLoad(); } catch (e) { }
        }
        mizoReleaseVideos();
        if (typeof showToast === 'function') showToast('جاري فتح ' + (it.title || 'الحلقة'), 'info');
        // ملف منزّل: لا اتصال بالسيرفر ننتظر إغلاقه
        const file = !!q.fromFile || !!(window.MizoDL && window.MizoDL.localUrl('series', it.id));
        mizoPlayAdjacent.pending = setTimeout(function () {
            mizoPlayAdjacent.pending = null;
            playStream.fromFile = !!q.fromFile;
            playStream(it.id, 'series', it.ext || 'mp4', it.title, it.cover);
        }, file ? 200 : 1500);
    }
}

/** حقن زرّي السابق والتالي في شريط تحكم المشغل بعد جهوزيته. */
function mizoInstallQueueButtons() {
    const bar = document.querySelector('.video-js .vjs-control-bar');
    if (!bar) return;
    const q = window.mizoQueue;
    const existing = bar.querySelectorAll('.mizo-queue-btn');
    if (!q) { existing.forEach(b => b.remove()); return; }
    const isLive = q.kind === 'live';
    const labels = isLive
        ? { prev: 'القناة السابقة', next: 'القناة التالية' }
        : { prev: 'الحلقة السابقة', next: 'الحلقة التالية' };
    if (existing.length === 2) {
        existing[0].title = labels.prev;
        existing[1].title = labels.next;
        return;
    }
    existing.forEach(b => b.remove());
    const make = (dir, title, icon, order) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'vjs-control mizo-queue-btn mizo-queue-' + dir;
        b.title = title;
        b.setAttribute('aria-label', title);
        b.style.order = order;
        // زر مكتوب بالنص مثل btn_next_item في أندرويد، لا أيقونة تختلط بأزرار التقديم
        b.innerHTML = '<i class="fas ' + icon + '"></i><span class="mizo-queue-text">' + title + '</span>';
        b.onclick = () => mizoPlayAdjacent(dir === 'next' ? 1 : -1);
        return b;
    };
    // ترتيب 8 و9: الوقت الحالي 5 والفاصل 6 والمدة 7، فكان 6 و7 يضعان الزرّين بين
    // عدّادي الوقت. الآن يأتيان بعد المدة مباشرة وقبل بقية الأزرار.
    bar.appendChild(make('prev', labels.prev, 'fa-backward-step', 8));
    bar.appendChild(make('next', labels.next, 'fa-forward-step', 9));
}

/*
 * شريط التحكم صف واحد (nowrap): لما الشاشة ضيقة والأزرار كثيرة (السابقة/التالية بالنص + 📶 + النافذة
 * العائمة + المؤقت) كان آخر زر (ملء الشاشة) يطلع برا الشريط ويختفي. نصغّروا على مراحل حتى يدخل الكل:
 * 1) زرّا السابقة/التالية أيقونة بس، 2) بدون كتابة 📶 والمؤقت، 3) بدون المدة الكلية،
 * 4) نخبّوا السابقة/التالية والمؤقت، 5) الأبعاد والصوت، 6) 📶 والنافذة العائمة، 7) الترجمة.
 * التشغيل وملء الشاشة ما يتخبّوش أبداً.
 */
const MZ_BAR_FIT_LEVELS = ['mz-bar-fit1', 'mz-bar-fit2', 'mz-bar-fit3', 'mz-bar-fit4', 'mz-bar-fit5', 'mz-bar-fit6', 'mz-bar-fit7'];
function mizoFitControlBar(bar) {
    bar = bar || document.querySelector('.video-js .vjs-control-bar');
    if (!bar || !bar.isConnected) return;
    if (MZ_BAR_FIT_LEVELS.some(c => bar.classList.contains(c))) bar.classList.remove(...MZ_BAR_FIT_LEVELS);
    for (let i = 0; i < MZ_BAR_FIT_LEVELS.length; i++) {
        if (bar.clientWidth <= 0 || bar.scrollWidth <= bar.clientWidth + 1) break;
        bar.classList.add(MZ_BAR_FIT_LEVELS[i]);
    }
}
const mzFitWatched = new WeakSet();
function mizoWatchControlBarFit() {
    const bar = document.querySelector('.video-js .vjs-control-bar');
    if (!bar) return;
    mizoFitControlBar(bar);
    if (mzFitWatched.has(bar)) return;
    mzFitWatched.add(bar);
    let raf = 0;
    const schedule = () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; mizoFitControlBar(bar); });
    };
    if (window.ResizeObserver) new ResizeObserver(schedule).observe(bar);
    else window.addEventListener('resize', schedule);
    // نص الوقت يتغير كل لحظة (والتلميح فوق الخط 19 مرة في الثانية) ولا يغيّر عرض الشريط إلا إن طال النص
    const times = () => Array.from(bar.querySelectorAll('.vjs-time-control'), t => t.textContent.length).join();
    let last = times();
    try {
        new MutationObserver((records) => {
            let el = null;
            const other = records.some(r => {
                el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
                return el && !el.closest('.vjs-progress-control, .vjs-time-control');
            });
            const now = times();
            if (!other && now === last) return;
            last = now;
            schedule();
        }).observe(bar, { childList: true, subtree: true, characterData: true });
    } catch (e) { }
}

function playCurrentLiveNative() {
    if (!currentStreamInfo || currentStreamInfo.type !== 'live') return;
    // كانت تستدعي getBestHost() غير المعرَّفة في أي ملف، فيرمي زر 60fps وملء الشاشة للقناة في أندرويد
    // خطأً ولا يحدث شيء. العنوان هو نفسه الذي سجّل به المشغل الدخول.
    const host = (state.host || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host') || '').replace(/\/+$/, '');
    if (!host) return;
    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);
    const ext = currentStreamInfo.extension || 'm3u8';
    const streamUrl = `${host}/live/${user}/${pass}/${currentStreamInfo.id}.${ext}`;
    const isTv = document.body.classList.contains('tv-device-mode') ||
        (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.isTvDevice === 'function' && window.AndroidNativeBridge.isTvDevice());

    // إيقاف تشغيل الفيديو في متصفح الويب الداخلي مؤقتاً لتوفير موارد الرام والمعالج أثناء تشغيل مشغل ExoPlayer الأصيل
    if (window.vjsPlayer) {
        try { window.vjsPlayer.pause(); } catch (e) { }
    }
    const videoTag = document.querySelector('#livePlayerWrapper video');
    if (videoTag) {
        try { videoTag.pause(); } catch (e) { }
    }

    if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.playNativeVideo === 'function') {
        window.AndroidNativeBridge.playNativeVideo(streamUrl, currentStreamInfo.name, currentStreamInfo.icon || '', true, isTv);
    } else if (window.AlMeZ0App && typeof window.AlMeZ0App.playNativeVideo === 'function') {
        window.AlMeZ0App.playNativeVideo(streamUrl, currentStreamInfo.name, currentStreamInfo.icon || '', true, isTv);
    }
}

const state = {
    serverCode: '',
    hostUrls: [],
    currentHostIndex: 0,
    username: '',
    password: '',
    userInfo: null,
    activeTab: 'dashboard'
};

// ==========================================
// هوستات السيرفرات: يغيّرها المدير العام من "مركز العملاء" (وثيقة server_hosts/current)
// ==========================================
// المكتوبة هنا احتياط فقط (أول تشغيل بلا إنترنت أو تعذّر الوصول لفايربيز). آخر قائمة وصلت تُحفظ
// محلياً، والحساب المحفوظ يأخذ هوست كوده من القائمة الحالية فلا يحتاج العميل لإعادة الدخول.
const MZ_DEFAULT_SERVER_HOSTS = {
    "001": "http://cafott.com",
    "002": "http://nv2egy.com:80",
    "003": "http://mar22.sbs",
    "004": "http://pk8dkz.mvten.net",
    "005": "http://mgtv.pro",
    "006": "http://n1.new2027.xyz:80",
    "007": "http://24.mhpro1.xyz:80"
};
const MZ_HOSTS_CACHE_KEY = 'mz_server_hosts';
const MZ_HOSTS_DOC_URL = 'https://firestore.googleapis.com/v1/projects/almez0-servers/databases/(default)/documents/server_hosts/current';
let mzHostsLastFetch = 0;
let mzHostsInFlight = null;

/** هوست صالح فقط: http(s)://اسم[:منفذ] بلا مسار، وإلا نص فارغ (قيمة تالفة لا تكسر المشغل). */
function mzCleanHost(h) {
    h = String(h == null ? '' : h).trim().replace(/\/+$/, '');
    return /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(h) ? h : '';
}

function mzRemoteHosts() {
    try {
        const o = JSON.parse(localStorage.getItem(MZ_HOSTS_CACHE_KEY) || '{}');
        return (o && o.hosts && typeof o.hosts === 'object') ? o.hosts : {};
    } catch (e) { return {}; }
}

/** هوست سيرفر بكوده: قائمة المدير ثم الاحتياط المكتوب ثم المحفوظ مع الحساب. */
function mzServerHost(code, fallback) {
    code = String(code == null ? '' : code);
    return mzCleanHost(mzRemoteHosts()[code]) || MZ_DEFAULT_SERVER_HOSTS[code] || mzCleanHost(fallback) || String(fallback || '');
}
window.mzServerHost = mzServerHost;

/** يطبّق القائمة الحالية على الجلسة المفتوحة والحسابات المحفوظة (يُستدعى بعد كل تحديث). */
function mzApplyServerHosts() {
    try {
        const accounts = getSavedAccounts();
        let changed = false;
        accounts.forEach(a => {
            if (!a || !a.serverCode) return;
            const h = mzServerHost(a.serverCode, a.host);
            if (h && h !== a.host) { a.host = h; changed = true; }
        });
        if (changed) localStorage.setItem('sp_accounts', JSON.stringify(accounts));

        const code = state.serverCode || sessionStorage.getItem('sp_server_code') || localStorage.getItem('sp_server_code');
        if (!code) return;
        const h = mzServerHost(code, '');
        if (!h) return;
        if (localStorage.getItem('sp_host') && localStorage.getItem('sp_host') !== h) localStorage.setItem('sp_host', h);
        if (sessionStorage.getItem('sp_host') && sessionStorage.getItem('sp_host') !== h) sessionStorage.setItem('sp_host', h);
        if (sessionStorage.getItem('sp_fixed_host') && sessionStorage.getItem('sp_fixed_host') !== h) sessionStorage.setItem('sp_fixed_host', h);
        if (state.host && state.host !== h) {
            state.host = h;
            state.hostUrls = [h];
            state.currentHostIndex = 0;
        }
    } catch (e) { }
}

/**
 * يجلب قائمة المدير (وثيقة واحدة، قراءة عامة بلا تسجيل دخول). عند الفتح، وعند العودة للبرنامج بعد
 * 10 دقائق، وعند فشل طلب للسيرفر (مرة في الدقيقة على الأكثر). لا يمس سيرفرات IPTV نفسها.
 */
function mzRefreshServerHosts(minGapMs) {
    const gap = typeof minGapMs === 'number' ? minGapMs : 0;
    if (mzHostsInFlight) return mzHostsInFlight;
    if (gap && Date.now() - mzHostsLastFetch < gap) return Promise.resolve(false);
    mzHostsLastFetch = Date.now();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    mzHostsInFlight = fetch(MZ_HOSTS_DOC_URL, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(r => r.ok ? r.json() : null)
        .then(doc => {
            const f = doc && doc.fields && doc.fields.hosts && doc.fields.hosts.mapValue && doc.fields.hosts.mapValue.fields;
            // عدد دول VPN التي أضافها المدير: الزر يظهر أو يختفي
            const n = doc && doc.fields && doc.fields.vpn && doc.fields.vpn.mapValue && doc.fields.vpn.mapValue.fields && doc.fields.vpn.mapValue.fields.n;
            if (doc && window.MizoVpn) window.MizoVpn.ready(parseInt(n && n.integerValue, 10) || 0);
            if (!f) return false;
            const hosts = {};
            Object.keys(f).forEach(code => {
                const h = mzCleanHost(f[code] && f[code].stringValue);
                if (/^\d{3}$/.test(code) && h) hosts[code] = h;
            });
            if (!Object.keys(hosts).length) return false;
            localStorage.setItem(MZ_HOSTS_CACHE_KEY, JSON.stringify({ hosts: hosts, at: Date.now() }));
            mzApplyServerHosts();
            if (window.MizoVpn) window.MizoVpn.hosts();
            return true;
        })
        .catch(() => false)
        .then(ok => { if (timer) clearTimeout(timer); mzHostsInFlight = null; return ok; });
    return mzHostsInFlight;
}
window.mzRefreshServerHosts = mzRefreshServerHosts;
try {
    mzRefreshServerHosts();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') mzRefreshServerHosts(10 * 60 * 1000);
    });
} catch (e) { }

// ==========================================
// FORCE LANDSCAPE INTERACTION
// ==========================================
function initForceLandscapeButton() {
    const btn = document.getElementById('forceLandscapeBtn');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        try {
            if (window.AlMeZ0App && typeof window.AlMeZ0App.lockLandscape === 'function') {
                const locked = await window.AlMeZ0App.lockLandscape();
                if (locked) return;
            }
            if (screen.orientation && screen.orientation.lock) {
                await screen.orientation.lock('landscape');
                return;
            }
        } catch (e) {
        }

        try {
            const docEl = document.documentElement;
            if (docEl.requestFullscreen) {
                await docEl.requestFullscreen();
            } else if (docEl.webkitRequestFullscreen) {
                await docEl.webkitRequestFullscreen();
            } else if (docEl.mozRequestFullScreen) {
                await docEl.mozRequestFullScreen();
            } else if (docEl.msRequestFullscreen) {
                await docEl.msRequestFullscreen();
            }

            if (screen.orientation && screen.orientation.lock) {
                screen.orientation.lock('landscape').catch(() => { });
            }
        } catch (err) {
            console.warn('Fullscreen/Orientation request error:', err);
        }
    });
}

let isPlayerSessionInitialized = false;
/**
 * يبلغ السيرفر أن هذا اليوزرنيم يستخدم المشغل الآن (أو خرج منه)، لصفحة "مستخدمو المشغل".
 * السيرفر يحفظ وثيقة واحدة لكل يوزرنيم، فلا تكرار ولا ضغط على سجل الرادار.
 */
function mizoPlayerPing(active, content) {
    try {
        if (typeof functions === 'undefined' || !functions || !state || !state.username) return;
        let srvName = '';
        try {
            const srvInfo = JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}');
            srvName = srvInfo.name || '';
        } catch (e) { }
        let exp = state.userInfo ? state.userInfo.exp_date : undefined;
        if (exp === undefined) {
            try { exp = (JSON.parse(localStorage.getItem('sp_user') || '{}')).exp_date; } catch (e) { }
        }
        const isApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
        const platform = window.electronAPI || /Electron/i.test(navigator.userAgent) ? 'windows' : (isApp ? 'android' : 'web');
        window._mzLastReported = active !== false ? (content || '') : '';
        functions.httpsCallable('playerPing')({
            username: state.username,
            server: srvName || state.serverCode || '',
            serverCode: state.serverCode || '',
            expDate: (exp === null || exp === '' || exp === 'null') ? 'unlimited' : (exp || ''),
            platform: platform,
            active: active !== false,
            content: content || ''
        }).catch(() => { });
    } catch (e) { }
}

function initPlayerSession() {
    if (isPlayerSessionInitialized) return;
    isPlayerSessionInitialized = true;

    initForceLandscapeButton();
    if (typeof initScrollTopListener === 'function') {
        initScrollTopListener();
    }

    // تحديث شارة الحسابات المحفوظة
    if (typeof updateSavedAccountsBadge === 'function') {
        updateSavedAccountsBadge();
    }

    // التحقق فقط مما إذا كان المستخدم مسجل الدخول بالكامل (لديه جلسة نشطة)
    let storedUser = localStorage.getItem('sp_user') || sessionStorage.getItem('sp_user');
    let storedHost = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    let storedPass = localStorage.getItem('sp_pass') || sessionStorage.getItem('sp_pass');

    const isExplicitlyLoggedOut = localStorage.getItem('sp_logged_out') === 'true';

    // محاولة الاستعادة من آخر حساب نشط في قوائم التشغيل إن لم تكن المفاتيح المباشرة موجودة (فقط إذا لم يكن مسجلاً خروجه يدوياً)
    if (!isExplicitlyLoggedOut && (!storedUser || !storedHost || !storedPass)) {
        const activeAccId = localStorage.getItem('sp_active_acc_id');
        const savedAccounts = typeof getSavedAccounts === 'function' ? getSavedAccounts() : [];
        if (activeAccId && savedAccounts.length > 0) {
            const acc = savedAccounts.find(a => a.id === activeAccId);
            if (acc && acc.userInfo && acc.host && acc.password) {
                storedUser = JSON.stringify(acc.userInfo);
                storedHost = acc.host;
                storedPass = acc.password;
                localStorage.setItem('sp_user', storedUser);
                localStorage.setItem('sp_host', storedHost);
                localStorage.setItem('sp_pass', storedPass);
                localStorage.setItem('sp_server_code', acc.serverCode || '001');
                localStorage.setItem('sp_server_info', JSON.stringify({ name: acc.serverName, logo: acc.serverLogo }));
                localStorage.setItem('sp_active_acc_id', acc.id);
            }
        }
    }

    if (storedUser && storedHost && storedPass) {
        // الهوست الحالي لسيرفر الحساب (قد يكون المدير غيّره بعد حفظ الحساب)
        const savedCode = localStorage.getItem('sp_server_code') || sessionStorage.getItem('sp_server_code') || '001';
        const liveHost = mzServerHost(savedCode, storedHost);
        if (liveHost && liveHost !== storedHost) {
            storedHost = liveHost;
            try { localStorage.setItem('sp_host', liveHost); } catch (e) { }
        }
        try {
            state.userInfo = JSON.parse(storedUser);
        } catch (e) {
            state.userInfo = {};
        }
        state.username = (state.userInfo && state.userInfo.username) || '';
        state.password = storedPass;
        state.hostUrls = [storedHost];
        state.host = storedHost;
        state.serverCode = localStorage.getItem('sp_server_code') || sessionStorage.getItem('sp_server_code') || '001';

        // مزامنة مع sessionStorage
        sessionStorage.setItem('sp_user', storedUser);
        sessionStorage.setItem('sp_host', storedHost);
        sessionStorage.setItem('sp_pass', storedPass);
        sessionStorage.setItem('sp_server_code', state.serverCode);

        const navUserEl = document.getElementById('navUsername');
        if (navUserEl) navUserEl.innerText = state.username;

        const navEl = document.getElementById('dashboard-nav');
        if (navEl) navEl.classList.remove('hidden');

        if (typeof updateActiveServerBanner === 'function') {
            updateActiveServerBanner();
        }

        // دالة مساعدة لجلب تاريخ انتهاء الاشتراك الحالي بشكل موثوق
        const getActiveExpDate = () => {
            try {
                if (state.userInfo && state.userInfo.exp_date && typeof formatSubscriptionDate === 'function') {
                    return formatSubscriptionDate(state.userInfo.exp_date);
                }
                const savedAccId = localStorage.getItem('sp_active_acc_id');
                if (savedAccId) {
                    const accs = JSON.parse(localStorage.getItem('sp_accounts') || '[]');
                    const found = accs.find(a => a && a.id === savedAccId);
                    if (found) return mzAccExp(found);
                }
                const spUser = JSON.parse(localStorage.getItem('sp_user') || '{}');
                if (spUser && spUser.exp_date && typeof formatSubscriptionDate === 'function') {
                    return formatSubscriptionDate(spUser.exp_date);
                }
            } catch (e) { }
            return 'غير متوفر';
        };

        // تسجيل جلسة المشغل النشطة للرادار الأمني ومركز الذكاء (مرة واحدة لكل جلسة)
        if (!sessionStorage.getItem('sp_session_logged') && typeof logActivity === 'function') {
            sessionStorage.setItem('sp_session_logged', '1');
            try {
                const srvInfo = JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}');
                logActivity({
                    action: 'iptv_player_session',
                    category: 'iptv',
                    severity: 'info',
                    title: `جلسة نشطة في مشغل الميزو: ${state.username}`,
                    details: {
                        server: srvInfo.name || state.serverCode || 'سيرفر IPTV',
                        username: state.username,
                        expDate: getActiveExpDate()
                    }
                });
            } catch (e) { }
        }

        // حضور المشغل لمركز العملاء: وثيقة واحدة لكل يوزرنيم (playerPing) عند الفتح ثم كل 3 دقائق
        mizoPlayerPing(true);
        if (!window._mzPlayerHeartbeatTimer) {
            window._mzPlayerHeartbeatTimer = setInterval(() => {
                // أثناء المشاهدة (حتى والنافذة مصغّرة أو في صورة داخل صورة) تستمر النبضة مع اسم المحتوى؛
                // كانت تتوقف عند إخفاء الصفحة فيظهر العميل "غير نشط" وهو يتفرج
                const watching = mzPresenceContent();
                if (document.visibilityState === 'hidden' && !watching && !document.pictureInPictureElement) return;
                mizoPlayerPing(true, watching);
            }, 3 * 60 * 1000);
        }
        // تغيّر الحالة فعلاً (وقف التشغيل أكثر من دقيقة، أو رجع يشتغل): تحديث واحد فوراً بدل انتظار
        // النبضة الجاية (لين 3 دقائق). فحص محلي كل 15 ثانية، والإرسال فقط عند التغيّر.
        if (!window._mzWatchEdgeTimer) {
            window._mzWatchEdgeTimer = setInterval(() => {
                const w = mzPresenceContent();
                if (w === (window._mzLastReported || '')) return;
                mizoPlayerPing(true, w);
            }, 15000);
        }

        // إذا كان مسجلاً مسبقاً، اذهب مباشرة للرئيسية
        showScreen('dashboard-screen');
    } else {
        // إذا لم يكن مسجلاً، اجعل البداية دائماً وأبداً من شاشة إدخال كود السيرفر (الخطوة الأولى)
        sessionStorage.removeItem('sp_server_code');
        sessionStorage.removeItem('sp_host_urls');
        sessionStorage.removeItem('sp_server_info');
        if (typeof updateSavedAccountsBadge === 'function') {
            updateSavedAccountsBadge();
        }
        showScreen('auth1-screen');
    }

    // ربط الأزرار الأساسية
    // onclick وحده: كان معه addEventListener فيُرسَل طلبا دخول معاً في كل ضغطة
    const connectBtn = document.getElementById('btnConnectServer');
    if (connectBtn) connectBtn.onclick = handleServerCode;

    const loginBtn = document.getElementById('btnLogin');
    if (loginBtn) loginBtn.onclick = handleLogin;
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initPlayerSession();
} else {
    document.addEventListener('DOMContentLoaded', initPlayerSession);
}
window.addEventListener('load', initPlayerSession);

let currentScreenId = null;
let isInitialRoute = true;

/** في المشغل حساب مفتوح الآن. */
function mzAuthed() {
    return !!(state.username || (localStorage.getItem('sp_user') && !localStorage.getItem('sp_logged_out')) || sessionStorage.getItem('sp_user'));
}
window.mzAuthed = mzAuthed;

/** الزر أعلى شاشة الكود: «المتجر»، أو سهم الرجوع للمشغل لمن يضيف حساباً آخر (مثل AuthActivity في أندرويد). */
function mzAuth1Corner(adding) {
    const a = document.querySelector('#auth1-screen .btn-home-return');
    if (!a) return;
    a.href = adding ? '#' : 'index.html?site=1';
    a.title = adding ? 'الرجوع للمشغل' : 'المتجر';
    a.classList.toggle('btn-home-store', !adding);
    a.innerHTML = adding ? '<i class="fas fa-arrow-right"></i>' : '<i class="fas fa-cart-shopping"></i>';
    a.onclick = adding ? (e) => { e.preventDefault(); showScreen('dashboard-screen'); } : null;
}

function showScreen(screenId, isBackNavigation = false) {
    // أي شاشة غير صفحات التفاصيل تُنهي "فُتحت من إشعار" (الرجوع بعدها يعمل كالعادة)
    if (screenId !== 'movie-details-screen' && screenId !== 'series-details-screen') window.mzDetailsFromNotif = false;
    if (screenId === 'dashboard-screen' && typeof mzUpdateExpiryBar === 'function') setTimeout(mzUpdateExpiryBar, 0);
    // حماية أمنية ومنع أخطاء التوجيه: إذا كان المستخدم غير مسجل الدخول، امنع فتح أي شاشة سوى شاشات الدخول
    const isAuthed = mzAuthed();
    if (!isAuthed && screenId !== 'auth1-screen' && screenId !== 'auth2-screen') {
        screenId = 'auth1-screen';
    }
    if (screenId === 'auth1-screen') mzAuth1Corner(isAuthed);

    if (currentScreenId === 'live-screen' && screenId !== 'live-screen') {
        closeLivePlayer(false);
    }

    if (!isBackNavigation && currentScreenId !== screenId) {
        if (screenId !== 'auth1-screen' && screenId !== 'auth2-screen') {
            const stateObj = { screenId: screenId, tab: state.activeTab };
            if (isInitialRoute || currentScreenId === 'auth1-screen' || currentScreenId === 'auth2-screen') {
                history.replaceState(stateObj, '', window.location.href);
                isInitialRoute = false;
            } else {
                history.pushState(stateObj, '', window.location.href);
            }
        }
    }

    currentScreenId = screenId;
    document.documentElement.classList.remove('has-active-player-session');
    if (screenId !== 'auth1-screen') {
        sessionStorage.setItem('sp_current_screen', screenId);
    }
    if (screenId === 'dashboard-screen') {
        sessionStorage.setItem('sp_current_tab', 'dashboard');
        if (typeof updateActiveServerBanner === 'function') {
            updateActiveServerBanner();
        }
        // يقرر وحده: تحديث كامل (فتح أو تبديل حساب)، أو هادئ لقائمة قديمة، أو لا شيء
        runSequentialAutoSync();
    }

    // تسجيل التنقل بين أقسام المشغل (بث مباشر / أفلام / مسلسلات) مع منع التكرار (مهلة 60 ثانية)
    try {
        if (typeof logActivity === 'function' && screenId) {
            const screenLogMap = {
                'live-screen': { action: 'player_browse_live', title: 'تصفح قنوات البث المباشر (Live TV)', section: 'قنوات البث المباشر' },
                'vod-screen': { action: 'player_browse_movies', title: 'تصفح مكتبة الأفلام (Movies VOD)', section: 'مكتبة الأفلام' },
                'series-screen': { action: 'player_browse_series', title: 'تصفح مكتبة المسلسلات (Series)', section: 'مكتبة المسلسلات' }
            };
            const itemToLog = screenLogMap[screenId];
            if (itemToLog) {
                const now = Date.now();
                window._mizoScreenLogCache = window._mizoScreenLogCache || {};
                const lastScreenTime = window._mizoScreenLogCache[screenId] || 0;
                if (now - lastScreenTime > 60000) {
                    window._mizoScreenLogCache[screenId] = now;
                    const curSrvCode = state.serverCode || sessionStorage.getItem('sp_server_code') || localStorage.getItem('sp_server_code');
                    const sMap = { '001': 'سيرفر اكس', '002': 'سيرفر نوفا', '003': 'سيرفر مارفل', '004': 'سيرفر مافين', '005': 'سيرفر ميجا', '006': 'سيرفر نينجا', '007': 'سيرفر MH' };
                    const sName = sMap[curSrvCode] || (curSrvCode ? `سيرفر (${curSrvCode})` : 'سيرفر IPTV');
                    const activeUser = state.username || (JSON.parse(localStorage.getItem('sp_user') || '{}')).username || '';
                    logActivity({
                        action: itemToLog.action,
                        category: 'iptv',
                        severity: 'info',
                        title: itemToLog.title,
                        details: { section: itemToLog.section, server: sName, username: activeUser }
                    });
                }
            }
        }
    } catch (e) { }

    document.querySelectorAll('.app-screen-container').forEach(el => {
        if (el.id === screenId) {
            el.classList.remove('hidden');
            el.inert = false;
            el.removeAttribute('aria-hidden');
            el.removeAttribute('tabindex');
        } else {
            el.classList.add('hidden');
            el.inert = true;
            el.setAttribute('aria-hidden', 'true');
            el.setAttribute('tabindex', '-1');
            // إزالة التركيز من أي عنصر داخل الشاشة المخفية لمنع تسرب أحداث لوحة المفاتيح
            if (document.activeElement && el.contains(document.activeElement)) {
                document.activeElement.blur();
            }
        }
    });
    const targetScreen = document.getElementById(screenId);
    if (targetScreen) {
        targetScreen.classList.remove('hidden');
        targetScreen.inert = false;
        targetScreen.removeAttribute('aria-hidden');
    }
    if (typeof syncModalInertState === 'function') {
        syncModalInertState();
    }

    // إخفاء زر الصعود للأعلى نهائياً عند الانتقال لأي شاشة
    const scrollTopBtn = document.getElementById('btnScrollTop');
    if (scrollTopBtn) scrollTopBtn.classList.add('hidden');

    // إظهار وإخفاء زري مساعد الميزو الذكي وتغيير اللغة حصرياً في شاشة الداشبورد
    const aiFloatingBtn = document.getElementById('aiFloatingTrigger');
    const mizoLangBtn = document.getElementById('mizoLangBtn');
    if (screenId === 'dashboard-screen') {
        if (aiFloatingBtn) {
            aiFloatingBtn.classList.remove('hidden');
            aiFloatingBtn.style.display = 'inline-flex';
        }
        if (mizoLangBtn) {
            mizoLangBtn.classList.remove('hidden');
            mizoLangBtn.style.display = 'inline-flex';
        }
    } else {
        if (aiFloatingBtn) {
            aiFloatingBtn.classList.add('hidden');
            aiFloatingBtn.style.display = 'none';
        }
        if (mizoLangBtn) {
            mizoLangBtn.classList.add('hidden');
            mizoLangBtn.style.display = 'none';
        }
    }

    // تفعيل التركيز التلقائي للريموت في وضع التلفزيون عند الانتقال لأي شاشة
    const isTvMode = document.body.classList.contains('tv-device-mode');
    // التركيز التلقائي للريموت لا يعمل ما دام المستخدم يستعمل الماوس، وإلا ظهر الإطار بلا سبب
    if (isTvMode && window.__mizoKeyboardNav && typeof window.mzTvFocus === 'function') {
        const setFocus = window.mzTvFocus;
        setTimeout(() => {
            if (currentScreenId !== screenId) return;   // انتقل المستخدم خلال المهلة
            if (screenId === 'dashboard-screen') {
                const liveCard = document.getElementById('cardLive');
                if (liveCard) setFocus(liveCard);
            } else if (screenId === 'auth1-screen') {
                const sCode = document.getElementById('serverCode');
                if (sCode) setFocus(sCode);
            } else if (screenId === 'auth2-screen') {
                const uInp = document.getElementById('username');
                if (uInp) setFocus(uInp);
            } else if (screenId === 'live-screen') {
                const firstCat = document.querySelector('#liveCategories .list-item.active') || document.querySelector('#liveCategories .list-item');
                if (firstCat) setFocus(firstCat);
            } else if (screenId === 'vod-screen') {
                const firstCat = document.querySelector('#vodCategories .list-item.active') || document.querySelector('#vodCategories .list-item');
                if (firstCat) setFocus(firstCat);
            }
        }, 140);
    }

    // Toggle Navbar visibility based on screen
    const nav = document.getElementById('dashboard-nav');
    if (nav) {
        if (screenId === 'auth1-screen' || screenId === 'auth2-screen') {
            nav.classList.add('hidden');
        } else {
            nav.classList.remove('hidden');

            const isDashboard = (screenId === 'dashboard-screen');
            const isProfile = (screenId === 'profile-screen');
            document.body.classList.toggle('screen-is-dashboard', isDashboard);

            // Make nav-right container always visible so navReturnBtn is always accessible
            const navRight = nav.querySelector('.nav-right');
            if (navRight) {
                navRight.style.display = '';
            }

            // Hide/Show secondary action buttons (refresh, profile, logout, accounts, device mode)
            const refreshBtn = document.getElementById('navRefreshBtn');
            const profileBtn = document.getElementById('navProfileBtn');
            const logoutBtn = document.getElementById('navLogoutBtn');
            const accountsBtn = document.getElementById('navAccountsBtn');
            const deviceModeBtn = document.getElementById('navThemes');

            if (refreshBtn) refreshBtn.style.display = isDashboard ? '' : 'none';
            if (profileBtn) profileBtn.style.display = isDashboard ? '' : 'none';
            if (logoutBtn) logoutBtn.style.display = isDashboard ? '' : 'none';
            if (accountsBtn) accountsBtn.style.display = isDashboard ? '' : 'none';
            if (deviceModeBtn) deviceModeBtn.style.display = isDashboard ? '' : 'none';

            // زر الهوم في لوحة المشغل: يفتح الموقع للتصفح (site=1) فقط حين يضغطه العميل — الرجوع في المشغل
            // لا يذهب للموقع بل يغلق البرنامج بضغطتين. وفي الشاشات الداخلية سهم رجوع للوحة المشغل.
            const returnBtn = document.getElementById('navReturnBtn');
            if (returnBtn) {
                returnBtn.style.display = '';
                if (isDashboard) {
                    returnBtn.href = 'index.html?site=1';
                    returnBtn.onclick = null;
                    returnBtn.title = 'المتجر';
                    returnBtn.classList.remove('is-back');
                    returnBtn.innerHTML = '<i class="fas fa-cart-shopping"></i>';
                } else {
                    returnBtn.href = '#';
                    returnBtn.onclick = (e) => {
                        if (e) e.preventDefault();
                        goBack();
                    };
                    returnBtn.title = 'الرجوع للشاشة الرئيسية للمشغل';
                    returnBtn.classList.add('is-back');
                    returnBtn.innerHTML = '<i class="fas fa-arrow-left"></i>';
                }
            }
        }
    }

    // Reset specific elements based on screen
    if (screenId === 'live-screen' && !isBackNavigation && !currentStreamInfo) {
        // مكان الفيديو فقط: كان يمسح إطار المشغل كله، فتختفي شاشة التحميل وشريط اسم القناة ورقمها لبقية الجلسة
        const box = document.getElementById('liveVideoContainer');
        if (box) box.innerHTML = '<div class="empty-state">اختر قناة لبدء المشاهدة</div>';
        const topHeader = document.getElementById('playerTopHeader');
        if (topHeader) topHeader.classList.add('hidden');
    }
    if (screenId === 'profile-screen') {
        loadProfileData();
    }
    if (screenId === 'vod-screen') {
        const savedScroll = sessionStorage.getItem('sp_vod_scroll_pos');
        if (savedScroll) {
            const scrollEl = getScrollTarget('vod');
            if (scrollEl) {
                const view = activeCatalog;
                setTimeout(() => {
                    if (!view || view !== activeCatalog) return;
                    scrollEl.scrollTop = parseInt(savedScroll, 10) || 0;
                }, 30);
            }
        }
    }

    applyAutoScaling();
}

function backToAuth1() {
    sessionStorage.removeItem('sp_fixed_host');
    sessionStorage.removeItem('sp_current_screen');
    const uInput = document.getElementById('username');
    if (uInput) uInput.value = '';
    const pInput = document.getElementById('password');
    if (pInput) pInput.value = '';
    showScreen('auth1-screen');
}
window.backToAuth1 = backToAuth1;

function goBack() {
    if (currentScreenId === 'movie-details-screen' || currentScreenId === 'series-details-screen') {
        // صفحة فُتحت من إشعار: الرجوع للرئيسية (قائمة الأفلام خلفها لم تُفتح أصلاً)
        if (window.mzDetailsFromNotif) { window.mzDetailsFromNotif = false; showScreen('dashboard-screen'); return; }
        showScreen('vod-screen');
    } else if (currentScreenId === 'auth2-screen') {
        backToAuth1();
    } else {
        showScreen('dashboard-screen');
    }
}

// ==========================================
// ANDROID HARDWARE / GESTURE BACK BUTTON
// ==========================================
window.addEventListener('popstate', function (event) {
    const isAuthed = !!(state.username || (localStorage.getItem('sp_user') && !localStorage.getItem('sp_logged_out')) || sessionStorage.getItem('sp_user'));
    if (!isAuthed) {
        showScreen('auth1-screen', true);
        return;
    }

    const fullVideoModal = document.getElementById('fullscreenVideoModal');
    if (fullVideoModal && !fullVideoModal.classList.contains('hidden')) {
        if (!event.state || event.state.modal !== 'fullscreen') {
            closeFullscreenPlayer(true);
        }
    }

    if (event.state && event.state.modal === 'fullscreen') {
        return; // Modal state pushed, do nothing else.
    }

    const sortModal = document.getElementById('sortModal');
    if (sortModal && !sortModal.classList.contains('hidden')) {
        sortModal.classList.add('hidden');
    }

    if (event.state && event.state.screenId) {
        if (event.state.screenId !== 'movie-details-screen' && event.state.screenId !== 'series-details-screen') {
            sessionStorage.removeItem('sp_last_movie');
            sessionStorage.removeItem('sp_last_series');
        }
        let targetScreenId = event.state.screenId;
        if (targetScreenId === 'series-screen') {
            targetScreenId = 'vod-screen';
        }
        showScreen(targetScreenId, true);
    } else {
        showScreen('dashboard-screen', true);
    }
});

// ==========================================
// نوافذ التنبيه والتأكيد والإدخال بهوية الميزو
// ==========================================
// المشغل لا يحمّل ui.js، فكانت تنبيهاته تسقط إلى alert/confirm الافتراضية: في برنامج
// الكمبيوتر تظهر بتصميم ويندوز (حذف حساب من قوائم التشغيل مثلاً)، وفي أندرويد بتصميم النظام.
// هذه نسخة مكتفية بنفسها من نوافذ الموقع (نفس الألوان والشكل)، بلا مكتبة من الإنترنت،
// تعمل بالفأرة واللمس والكيبورد والريموت. لا تُعرَّف إن كانت نوافذ ui.js محمّلة.
(function () {
    const ICONS = {
        success: 'fa-circle-check', error: 'fa-circle-xmark',
        warning: 'fa-triangle-exclamation', info: 'fa-circle-info', question: 'fa-circle-question'
    };
    const TITLES = { success: 'تم بنجاح', error: 'خطأ', warning: 'تنبيه', info: 'معلومة', question: 'تأكيد' };

    function guessType(message) {
        const s = String(message || '');
        if (/✅|بنجاح|^تم /.test(s)) return 'success';
        if (/خطأ|فشل|تعذر|غير صحيح/.test(s)) return 'error';
        return 'info';
    }

    function openDialog(opts) {
        return new Promise(function (resolve) {
            const type = opts.type || 'info';
            const overlay = document.createElement('div');
            overlay.className = 'mz-dlg-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');

            const box = document.createElement('div');
            box.className = 'mz-dlg-box mz-dlg-' + type;
            box.setAttribute('dir', opts.html && mzEn() ? 'ltr' : 'rtl');

            const icon = document.createElement('i');
            icon.className = 'fas ' + (opts.icon || ICONS[type] || ICONS.info) + ' mz-dlg-icon';
            box.appendChild(icon);

            const title = document.createElement('h3');
            title.className = 'mz-dlg-title';
            if (opts.html) title.innerHTML = opts.title; else title.textContent = opts.title || TITLES[type] || 'تنبيه';
            box.appendChild(title);

            const msg = document.createElement('p');
            msg.className = 'mz-dlg-message';
            if (opts.html) msg.innerHTML = opts.message; else msg.textContent = String(opts.message == null ? '' : opts.message);
            box.appendChild(msg);

            let input = null;
            if (opts.prompt) {
                input = document.createElement('input');
                input.className = 'mz-dlg-input';
                input.type = 'text';
                input.value = opts.defaultValue == null ? '' : String(opts.defaultValue);
                input.setAttribute('dir', 'auto');
                box.appendChild(input);
            }

            const buttons = document.createElement('div');
            buttons.className = 'mz-dlg-buttons';
            const ok = document.createElement('button');
            ok.type = 'button';
            ok.className = 'mz-dlg-btn mz-dlg-ok' + (opts.danger ? ' mz-dlg-danger' : '');
            ok.textContent = opts.okText || 'حسناً';
            buttons.appendChild(ok);
            let cancel = null;
            if (opts.cancelText) {
                cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'mz-dlg-btn mz-dlg-cancel';
                cancel.textContent = opts.cancelText;
                buttons.appendChild(cancel);
            }
            box.appendChild(buttons);
            if (opts.note) {
                const note = document.createElement('div');
                note.className = 'mz-dlg-note';
                note.textContent = opts.note;
                box.appendChild(note);
            }
            overlay.appendChild(box);

            const previouslyFocused = document.activeElement;
            let done = false;
            function close(result) {
                if (done) return;
                done = true;
                document.removeEventListener('keydown', onKey, true);
                overlay.classList.remove('visible');
                setTimeout(function () {
                    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
                    mzRefocus(previouslyFocused);
                    resolve(result);
                }, 180);
            }
            const okValue = function () { return opts.prompt ? input.value : true; };
            const cancelValue = opts.prompt ? null : (opts.cancelText ? false : true);

            // الكيبورد والريموت: Enter للتأكيد، Escape/رجوع للإلغاء، والأسهم بين الزرين.
            // يُلتقط قبل محرك تنقل الريموت حتى لا تتسرب الأسهم للشاشة خلف النافذة.
            function onKey(e) {
                const k = e.key;
                if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || e.keyCode === 27) {
                    e.preventDefault(); e.stopPropagation(); close(cancelValue);
                } else if (k === 'Enter' || e.keyCode === 13) {
                    if (document.activeElement === cancel) return; // يُنفّذ الزر المُركَّز بضغطته
                    e.preventDefault(); e.stopPropagation(); close(okValue());
                } else if (/^Arrow(Left|Right|Up|Down)$/.test(k) || k === 'Tab') {
                    if (input && document.activeElement === input && (k === 'ArrowLeft' || k === 'ArrowRight')) return;
                    e.preventDefault(); e.stopPropagation();
                    const order = [input, ok, cancel].filter(Boolean);
                    const i = order.indexOf(document.activeElement);
                    const back = k === 'ArrowUp' || k === 'ArrowRight' || (k === 'Tab' && e.shiftKey);
                    const next = order[(i + (back ? -1 : 1) + order.length) % order.length];
                    if (next) next.focus();
                }
            }
            ok.addEventListener('click', function () { close(okValue()); });
            if (cancel) cancel.addEventListener('click', function () { close(cancelValue); });
            overlay.addEventListener('click', function (e) { if (e.target === overlay) close(cancelValue); });
            document.addEventListener('keydown', onKey, true);

            document.body.appendChild(overlay);
            requestAnimationFrame(function () {
                overlay.classList.add('visible');
                const first = input || ok;
                try { first.focus(); if (input) input.select(); } catch (e) { }
            });
        });
    }

    /** سبب مشكلة من mzWhyText ({ icon, title, message, note } من نصوصنا نحن، ومنسّقة مسبقاً) مع زرين. */
    window.mzWhyDialog = function (w, okText, cancelText) {
        return openDialog({ type: 'warning', html: true, icon: w[0], title: w[1], message: w[2], note: w[3], okText: okText, cancelText: cancelText });
    };
    if (typeof window.showAlert !== 'function') {
        window.showAlert = function (message, type, title) {
            return openDialog({ message: message, type: type || guessType(message), title: title });
        };
    }
    if (typeof window.showConfirm !== 'function') {
        window.showConfirm = function (message, opts) {
            opts = opts || {};
            return openDialog({
                message: message, type: opts.type || 'question', title: opts.title,
                okText: opts.okText || 'نعم، متأكد', cancelText: opts.cancelText || 'إلغاء', danger: opts.danger !== false
            });
        };
    }
    if (typeof window.showPrompt !== 'function') {
        window.showPrompt = function (message, defaultValue, title) {
            return openDialog({
                message: message, type: 'info', title: title || 'إدخال بيانات', prompt: true,
                defaultValue: defaultValue, okText: 'حفظ', cancelText: 'إلغاء'
            });
        };
    }
    // شبكة أمان: أي alert متبقٍّ (هنا أو في سكربت آخر) يظهر بهوية الميزو لا بتصميم النظام.
    // لا انتقال بعد أي alert في المشغل، فلا يضر أن النافذة لا توقف تنفيذ الكود.
    window.alert = function (message) { window.showAlert(message); };
})();

// ==========================================
// CUSTOM SWEETALERT2 POPUP & TOAST HELPERS
// ==========================================
function showAppAlert(text, icon = 'warning', title = '') {
    const defaultTitles = {
        error: 'خطأ',
        warning: 'تنبيه',
        success: 'تم بنجاح',
        info: 'معلومة'
    };
    if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
        return Swal.fire({
            title: title || defaultTitles[icon] || 'تنبيه',
            text: text,
            icon: icon,
            confirmButtonText: 'حسناً',
            confirmButtonColor: '#f4c242',
            background: '#141820',
            color: '#fff',
            customClass: {
                popup: 'almezo-swal-popup',
                confirmButton: 'almezo-swal-btn'
            }
        });
    } else {
        // SweetAlert من الإنترنت لم يُحمَّل: نافذة الميزو بدل تنبيه النظام الافتراضي
        return window.showAlert(text, icon, title || defaultTitles[icon]);
    }
}

function showToast(title, icon = 'success', opts) {
    opts = typeof opts === 'number' ? { timer: opts } : (opts || {});
    if (typeof Swal !== 'undefined' && typeof Swal.mixin === 'function') {
        const Toast = Swal.mixin({
            toast: true,
            position: opts.position || 'top-end',
            showConfirmButton: false,
            timer: opts.timer || 2500,
            timerProgressBar: true,
            background: '#141820',
            color: '#fff',
            iconColor: icon === 'success' ? '#4caf50' : '#f4c242'
        });
        Toast.fire({
            icon: icon,
            title: title
        });
    } else {
        // SweetAlert من الإنترنت لم يُحمَّل: كانت الرسالة تضيع بصمت. كبسولة بهوية الميزو بدلها.
        const old = document.querySelector('.mz-toast');
        if (old) old.remove();
        const t = document.createElement('div');
        t.className = 'mz-toast mz-toast-' + (icon || 'info');
        t.setAttribute('role', 'status');
        t.textContent = String(title == null ? '' : title);
        document.body.appendChild(t);
        requestAnimationFrame(() => t.classList.add('visible'));
        setTimeout(() => {
            t.classList.remove('visible');
            setTimeout(() => t.remove(), 250);
        }, opts.timer || 2600);
    }
}

// عرض إشعار داخلي عائم ومضيء داخل مشغل الفيديو مباشرة للأبعاد والترجمة
function showPlayerOsd(message, icon = 'fas fa-expand-arrows-alt', customTarget = null) {
    var target = customTarget ||
        document.getElementById('livePlayerWrapper') ||
        document.getElementById('mainPlayer') ||
        document.querySelector('.video-js');

    if (!target) {
        if (typeof showToast === 'function') showToast(message, 'info');
        return;
    }

    var pill = target.querySelector('.vjs-player-osd-pill');
    if (!pill) {
        pill = document.createElement('div');
        pill.className = 'vjs-player-osd-pill';
        target.appendChild(pill);
    }

    pill.innerHTML = '<i class="' + icon + '" style="color: #22c55e;"></i> <span>' + message + '</span>';
    void pill.offsetWidth; // أول ظهور يبدأ حركته، والرسالة الظاهرة يتغير نصها بلا رمشة
    pill.classList.add('show');

    if (pill._osdTimeout) clearTimeout(pill._osdTimeout);
    pill._osdTimeout = setTimeout(function () {
        pill.classList.remove('show');
    }, 1900);
}

// =========================================================
// الصوت والتقديم: من لوحة المفاتيح أو أزرار الوسائط، ومستوى الصوت يبقى كما تركه المشاهد
// =========================================================
const MZ_VOLUME_KEY = 'mz_player_volume';
/** الكتم يبقى بين القنوات والأفلام ما دام البرنامج مفتوحاً فقط: لا يجد المشغل صامتاً غداً بلا سبب ظاهر. */
let mzMuted = false;
function mzKeepVolume(player) {
    let saved = 1, timer = 0;
    try { saved = parseFloat(localStorage.getItem(MZ_VOLUME_KEY)); } catch (e) { }
    player.volume(saved > 0 && saved <= 1 ? saved : 1);
    player.muted(mzMuted);
    player.on('volumechange', () => {
        const v = player.volume();
        mzMuted = player.muted() || v === 0;
        if (!(v > 0) || window.mzVolumeDucked) return; // وقت التكبير ينخفض الصوت مؤقتاً (player-extras.js)
        clearTimeout(timer);
        timer = setTimeout(() => { try { localStorage.setItem(MZ_VOLUME_KEY, v.toFixed(2)); } catch (e) { } }, 300);
    });
}
function mzVolumeNote(p) {
    const v = Math.round(p.volume() * 100), off = p.muted() || !v;
    showPlayerOsd(off ? mzL('الصوت مكتوم', 'Muted') : mzL('الصوت ', 'Volume ') + v + '%',
        'fas ' + (off ? 'fa-volume-mute' : v < 50 ? 'fa-volume-down' : 'fa-volume-up'), p.el());
}
function mzVolumeBy(step) {
    const p = window.vjsPlayer;
    if (!p) return;
    p.volume(Math.max(0, Math.min(1, Math.round((p.volume() + step) * 100) / 100)));
    if (step > 0) p.muted(false);
    mzVolumeNote(p);
}
function mzToggleMute() {
    const p = window.vjsPlayer;
    if (!p) return;
    p.muted(!p.muted());
    if (!p.muted() && !p.volume()) p.volume(0.5);
    mzVolumeNote(p);
}
/** من يتنقل بين الأزرار بلوحة المفاتيح أبطأ من الماوس: تبقى ظاهرة 7 ثوانٍ بعد آخر ضغطة (في أندرويد 8). */
let mzBarTimer = 0;
function mzHoldBar(p) {
    const until = Date.now() + 5000;
    clearInterval(mzBarTimer);
    p.userActive(true);
    p.reportUserActivity();
    mzBarTimer = setInterval(() => {
        if (window.vjsPlayer !== p || Date.now() > until) clearInterval(mzBarTimer); else p.reportUserActivity();
    }, 1000);
}
function mzTogglePlay() {
    const p = window.vjsPlayer;
    if (!p) return;
    p.userActive(true);
    if (!p.paused()) { p.pause(); return; }
    const r = p.play();
    if (r && r.catch) r.catch(() => { });
}

/** «0:30» و«1:02:05». */
function mzHms(sec) {
    const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), two = (n) => String(n).padStart(2, '0');
    return (h ? h + ':' + two(Math.floor(s / 60) % 60) : String(Math.floor(s / 60))) + ':' + two(s % 60);
}
/**
 * التقديم والتأخير بالأسهم: ضغطة = 10 ثوانٍ، والضغط المطوّل 30 ثم 60 ثم 120 (نفس remoteSeek في أندرويد).
 * الضغطات المتتالية تُجمع وتُنفَّذ مرة واحدة، فلا يُفتح اتصال جديد بالسيرفر مع كل ضغطة.
 */
const mzSeek = { player: null, from: 0, delta: 0, timer: 0 };
function mzSeekBy(forward, repeat) {
    const p = window.vjsPlayer, dur = p ? p.duration() : 0;
    if (!(dur > 0) || !isFinite(dur)) return;
    if (!mzSeek.timer || mzSeek.player !== p) { mzSeek.player = p; mzSeek.from = p.currentTime(); mzSeek.delta = 0; }
    const step = repeat < 4 ? 10 : repeat < 12 ? 30 : repeat < 24 ? 60 : 120;
    const to = Math.max(0, Math.min(Math.max(0, dur - 3), mzSeek.from + mzSeek.delta + (forward ? step : -step)));
    mzSeek.delta = to - mzSeek.from;
    p.userActive(true);
    showPlayerOsd(`<bdi dir="ltr">${mzSeek.delta < 0 ? '-' : '+'}${mzHms(Math.abs(mzSeek.delta))}</bdi> &nbsp; <bdi dir="ltr">${mzHms(to)} / ${mzHms(dur)}</bdi>`,
        'fas ' + (forward ? 'fa-forward' : 'fa-backward'), p.el());
    clearTimeout(mzSeek.timer);
    mzSeek.timer = setTimeout(() => {
        mzSeek.timer = 0;
        if (window.vjsPlayer === p) p.currentTime(to);
    }, 400);
}

/** أزرار الوسائط في لوحة المفاتيح والسماعات، وبطاقة الصوت في ويندوز (مثل MediaSession في أندرويد). null = أُغلق المشغل. */
function mzMediaKeys(player, title, live) {
    const ms = navigator.mediaSession;
    if (!ms || !window.MediaMetadata) return;
    const set = (action, run) => { try { ms.setActionHandler(action, run); } catch (e) { } };
    const q = player && window.mizoQueue;
    try { ms.metadata = player ? new MediaMetadata({ title: String(title || ''), artist: mzL('مشغل الميزو', 'ALmEz0 Player') }) : null; } catch (e) { }
    set('play', player ? () => { const r = player.play(); if (r && r.catch) r.catch(() => { }); } : null);
    set('pause', player ? () => player.pause() : null);
    set('nexttrack', q ? () => mizoPlayAdjacent(1) : null);
    set('previoustrack', q ? () => mizoPlayAdjacent(-1) : null);
    set('seekforward', player && !live ? () => mzSeekBy(true, 0) : null);
    set('seekbackward', player && !live ? () => mzSeekBy(false, 0) : null);
}

/** أُغلق الفيلم أو صغُرت القناة: يعود إطار لوحة المفاتيح إلى ما كان عليه قبلها، لا إلى أول الشاشة. */
let mzFocusBefore = null;
function mzFocusBack() {
    const el = mzFocusBefore;
    mzFocusBefore = null;
    if (!window.__mizoKeyboardNav || !window.mzTvFocus) return;
    setTimeout(() => {
        const ok = (x) => !!x && x.isConnected && x.getClientRects().length > 0;
        const page = { 'movie-details-screen': '#btnWatchMovie', 'series-details-screen': '#btnSeriesResume, .episode-card', 'live-screen': '#liveChannels .list-item.active' }[currentScreenId];
        const want = ok(el) ? el : page ? Array.from(document.querySelectorAll(page)).find(ok) : null;
        if (want) window.mzTvFocus(want);
    }, 80);
}

// ==========================================
// MULTI-ACCOUNT & PLAYLIST MANAGEMENT
// ==========================================

function getSavedAccounts() {
    try {
        const raw = localStorage.getItem('sp_accounts');
        return raw ? JSON.parse(raw) : [];
    } catch (e) {
        console.error('Error reading sp_accounts:', e);
        return [];
    }
}

function saveAccountToStorage(account) {
    let accounts = getSavedAccounts();
    const existingIdx = accounts.findIndex(a =>
        a.id === account.id ||
        (a.username && account.username && a.username.toLowerCase() === account.username.toLowerCase() && a.serverCode === account.serverCode)
    );
    if (existingIdx >= 0) {
        accounts[existingIdx] = { ...accounts[existingIdx], ...account };
    } else {
        accounts.unshift(account);
    }
    localStorage.setItem('sp_accounts', JSON.stringify(accounts));
    if (typeof updateSavedAccountsBadge === 'function') {
        updateSavedAccountsBadge();
    }
    return accounts;
}

async function deleteAccount(accId) {
    const accounts = getSavedAccounts();
    const target = accounts.find(a => a.id === accId);
    const targetName = target ? (target.serverName + ' (' + target.username + ')') : 'هذا السيرفر';

    // كانت confirm() الافتراضية: في برنامج الكمبيوتر تظهر بتصميم ويندوز
    const ok = await showConfirm(`هل أنت متأكد من رغبتك في حذف ${targetName} من قوائم التشغيل؟ لإضافته من جديد ستحتاج إلى اسم المستخدم وكلمة المرور.`, { title: 'حذف السيرفر المحفوظ' });
    if (!ok) return;

    const updated = accounts.filter(a => a.id !== accId);
    localStorage.setItem('sp_accounts', JSON.stringify(updated));
    if (window.MizoSubs) window.MizoSubs.remove(accId);   // لا تنبيهات عن سيرفر حذفه العميل
    setTimeout(() => { mzTidyLists().catch(() => { }); }, 3000);   // ولا قوائمه على القرص
    if (typeof updateSavedAccountsBadge === 'function') {
        updateSavedAccountsBadge();
    }

    const activeId = localStorage.getItem('sp_active_acc_id');
    if (activeId === accId) {
        if (updated.length > 0) {
            activateAccount(updated[0].id);
        } else {
            localStorage.removeItem('sp_user');
            localStorage.removeItem('sp_host');
            localStorage.removeItem('sp_pass');
            localStorage.removeItem('sp_server_code');
            localStorage.removeItem('sp_server_info');
            localStorage.removeItem('sp_active_acc_id');
            Object.keys(sessionStorage).forEach(key => {
                if (key.startsWith('sp_') || key.startsWith('iptv_')) {
                    sessionStorage.removeItem(key);
                }
            });
            closePlaylistsModal();
            showScreen('auth1-screen');
            showAppAlert('تم حذف جميع الحسابات المحفوظة', 'info');
            return;
        }
    }

    renderPlaylists();
    showAppAlert('تم حذف السيرفر بنجاح', 'success');
}

function activateAccount(accId) {
    // تبديل الحساب = محتوى مختلف كلياً: نفرض تحديث الباقات الثلاث مهما كان عمر الكاش
    try { sessionStorage.setItem('sp_account_changed', '1'); } catch (e) { }
    const accounts = getSavedAccounts();
    const target = accounts.find(a => a.id === accId);
    if (!target) return;

    // شاشة اتصال قصيرة بشعار السيرفر الجديد، مثل IntroActivity.showServer في أندرويد
    if (window.MizoIntro && typeof window.MizoIntro.showServer === 'function') {
        window.MizoIntro.showServer(target.serverLogo || 'photo/logo.ico', target.serverName || 'سيرفر');
    }

    if (typeof closeLivePlayer === 'function') closeLivePlayer();
    if (typeof closeFullscreenPlayer === 'function') closeFullscreenPlayer();

    localStorage.removeItem('sp_logged_out');
    localStorage.setItem('sp_active_acc_id', target.id);
    localStorage.setItem('sp_last_used_acc_id', target.id);
    const code = target.serverCode || '001';
    target.host = mzServerHost(code, target.host); // الهوست الحالي للسيرفر لا المحفوظ يوم الدخول
    localStorage.setItem('sp_user', JSON.stringify(target.userInfo || { username: target.username }));
    localStorage.setItem('sp_host', target.host);
    localStorage.setItem('sp_pass', target.password);
    localStorage.setItem('sp_server_code', code);
    localStorage.setItem('sp_server_info', JSON.stringify({ name: target.serverName, logo: target.serverLogo }));

    sessionStorage.setItem('sp_user', JSON.stringify(target.userInfo || { username: target.username }));
    sessionStorage.setItem('sp_host', target.host);
    sessionStorage.setItem('sp_pass', target.password);
    sessionStorage.setItem('sp_server_code', code);
    sessionStorage.setItem('sp_server_info', JSON.stringify({ name: target.serverName, logo: target.serverLogo }));

    state.userInfo = target.userInfo || { username: target.username };
    state.username = target.username;
    state.password = target.password;
    state.host = target.host;
    state.hostUrls = [target.host];
    state.serverCode = code;

    // مسح كاش القنوات السابقة
    state.categories = [];
    state.streams = [];
    state.activeCategory = null;
    state.activeTab = 'dashboard';

    const navUserEl = document.getElementById('navUsername');
    if (navUserEl) navUserEl.innerText = state.username;

    const navEl = document.getElementById('dashboard-nav');
    if (navEl) navEl.classList.remove('hidden');

    if (typeof updateActiveServerBanner === 'function') {
        updateActiveServerBanner();
    }
    if (typeof updateSavedAccountsBadge === 'function') {
        updateSavedAccountsBadge();
    }

    closePlaylistsModal();
    showScreen('dashboard-screen');
    if (typeof showToast === 'function') {
        showToast(`تم الدخول بنجاح إلى: ${target.serverName}`, 'success');
    } else if (typeof showAppAlert === 'function') {
        showAppAlert(`تم الدخول بنجاح إلى: ${target.serverName}`, 'success');
    }
}

function openPlaylistsModal() {
    renderPlaylists();
    const modal = document.getElementById('playlistsModal');
    if (modal) modal.classList.remove('hidden');
}

function closePlaylistsModal() {
    const modal = document.getElementById('playlistsModal');
    if (modal) modal.classList.add('hidden');
}

function addNewPlaylistServer() {
    closePlaylistsModal();
    const sCodeInput = document.getElementById('serverCode');
    if (sCodeInput) sCodeInput.value = '';
    const uInput = document.getElementById('username');
    if (uInput) uInput.value = '';
    const pInput = document.getElementById('password');
    if (pInput) pInput.value = '';

    sessionStorage.removeItem('sp_server_code');
    sessionStorage.removeItem('sp_host_urls');
    sessionStorage.removeItem('sp_server_info');

    showScreen('auth1-screen');
    // رسالة عابرة لا نافذة: كانت تغطي خانة الكود حتى يغلقها العميل
    showToast('أدخل كود السيرفر الجديد لإضافته كقائمة تشغيل إضافية', 'info', 3500);
}

function renderPlaylists() {
    const grid = document.getElementById('playlistsGrid');
    const countEl = document.getElementById('playlistsCountText');
    if (!grid) return;

    const accounts = getSavedAccounts();
    // نفس كلمات نافذة الحسابات في أندرويد
    if (countEl) countEl.innerText = accounts.length
        ? mzArCount(accounts.length, 'سيرفر واحد محفوظ', 'سيرفران محفوظان', 'سيرفرات محفوظة', 'سيرفراً محفوظاً')
        : 'لا توجد سيرفرات محفوظة';

    if (accounts.length === 0) {
        grid.innerHTML = `
            <div class="playlists-empty-state">
                <i class="fas fa-layer-group playlists-empty-icon"></i>
                <h4>لا توجد سيرفرات أو قوائم تشغيل محفوظة حالياً</h4>
                <p>اضغط على زر "إضافة سيرفر جديد" لإدخال بيانات اشتراكك وحفظه للرجوع إليه في أي وقت.</p>
            </div>
        `;
        return;
    }

    // التحقق الدقيق مما إذا كانت هناك جلسة متصلة حالياً
    const isSessionActive = !!(state.username && !localStorage.getItem('sp_logged_out'));
    const currentActiveId = isSessionActive ? (localStorage.getItem('sp_active_acc_id') || (accounts[0] ? accounts[0].id : null)) : null;
    const lastUsedId = localStorage.getItem('sp_last_used_acc_id') || localStorage.getItem('sp_active_acc_id');

    grid.innerHTML = accounts.map(acc => {
        const isCurrentlyConnected = isSessionActive && (acc.id === currentActiveId);
        const isLastUsed = !isSessionActive && (acc.id === lastUsedId);
        const serverName = acc.serverName || 'سيرفر IPTV';
        const serverLogo = acc.serverLogo || 'photo/logo.ico';
        const username = acc.username || '--';
        const expDate = mzAccExp(acc);

        let badgeHtml = '';
        if (isCurrentlyConnected) {
            badgeHtml = '<div class="playlist-active-badge"><i class="fas fa-check-circle"></i> متصل حالياً</div>';
        } else if (isLastUsed) {
            badgeHtml = '<div class="playlist-active-badge last-used" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.5);"><i class="fas fa-history"></i> آخر استخدام</div>';
        }

        let actionBtnHtml = '';
        if (isCurrentlyConnected) {
            actionBtnHtml = `
                <button type="button" class="btn-playlist-select current" onclick="event.stopPropagation(); closePlaylistsModal(); showScreen('dashboard-screen');" title="فتح لوحة تحكم السيرفر">
                    <i class="fas fa-tv"></i> متصل حالياً (فتح اللوحة)
                </button>
            `;
        } else if (isSessionActive) {
            actionBtnHtml = `
                <button type="button" class="btn-playlist-select" onclick="event.stopPropagation(); activateAccount(${mzArg(acc.id)})" title="التبديل إلى هذا السيرفر">
                    <i class="fas fa-exchange-alt"></i> التبديل لهذا السيرفر
                </button>
            `;
        } else {
            actionBtnHtml = `
                <button type="button" class="btn-playlist-select btn-playlist-connect" onclick="event.stopPropagation(); activateAccount(${mzArg(acc.id)})" title="دخول وتشغيل السيرفر">
                    <i class="fas fa-play-circle"></i> دخول للسيرفر
                </button>
            `;
        }

        const cardClickHandler = isCurrentlyConnected
            ? "closePlaylistsModal(); showScreen('dashboard-screen');"
            : `activateAccount(${mzArg(acc.id)})`;

        return `
            <div class="playlist-card ${isCurrentlyConnected ? 'is-active' : ''}" onclick="${cardClickHandler}" title="اضغط للدخول إلى ${mzEsc(serverName)}">
                ${badgeHtml}
                <div class="playlist-card-top">
                    <img src="${mzEsc(serverLogo)}" alt="${mzEsc(serverName)}" class="playlist-logo" onerror="if(this.getAttribute('src')!=='photo/logo.ico')this.src='photo/logo.ico'" />
                    <div class="playlist-card-meta">
                        <h4 title="${mzEsc(serverName)}">${mzEsc(serverName)}</h4>
                        <div class="playlist-username">
                            <i class="fas fa-user-circle"></i>
                            <span>${mzEsc(username)}</span>
                        </div>
                        <div class="playlist-exp">
                            <i class="far fa-calendar-alt"></i>
                            <span>الانتهاء: ${mzEsc(expDate)}</span>
                        </div>
                    </div>
                </div>
                <div class="playlist-card-actions">
                    ${actionBtnHtml}
                    <button type="button" class="btn-playlist-delete" onclick="event.stopPropagation(); deleteAccount(${mzArg(acc.id)})" title="حذف من المحفوظات">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function updateSavedAccountsBadge() {
    const accounts = getSavedAccounts();
    const badgeBtn = document.getElementById('btnSavedAccountsAuth');
    const badgeCount = document.getElementById('savedAccCountBadge');
    if (badgeBtn && badgeCount) {
        badgeCount.innerText = accounts.length;
        if (accounts.length > 0) {
            badgeBtn.classList.remove('hidden');
        } else {
            badgeBtn.classList.add('hidden');
        }
    }
}

function updateActiveServerBanner() {
    const bannerLogo = document.getElementById('dashActiveServerLogo');
    const bannerName = document.getElementById('dashActiveServerName');
    const bannerUser = document.getElementById('dashActiveUsername');
    const bannerExp = document.getElementById('dashActiveExp');

    const accounts = getSavedAccounts();
    const activeId = localStorage.getItem('sp_active_acc_id');
    const currentAcc = (activeId && accounts.find(a => a.id === activeId)) || accounts[0];

    let sName = 'سيرفر ميزو';
    let sLogo = 'photo/logo.ico';
    let sUser = state.username || '--';
    let sExp = '--';

    if (currentAcc) {
        sName = currentAcc.serverName || sName;
        sLogo = currentAcc.serverLogo || sLogo;
        sUser = currentAcc.username || sUser;
        sExp = mzAccExp(currentAcc);
    } else {
        try {
            const sInfo = JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}');
            if (sInfo.name) sName = sInfo.name;
            if (sInfo.logo) sLogo = sInfo.logo;
        } catch (e) { }
        if (state.userInfo && state.userInfo.exp_date) {
            sExp = typeof formatSubscriptionDate === 'function' ? formatSubscriptionDate(state.userInfo.exp_date) : state.userInfo.exp_date;
        }
    }

    if (bannerLogo) bannerLogo.src = sLogo;
    if (bannerName) bannerName.innerText = sName;
    if (bannerUser) bannerUser.innerText = sUser;
    if (bannerExp) bannerExp.innerText = sExp;
}

// ==========================================
// AUTHENTICATION LOGIC
// ==========================================
// خريطة أكواد السيرفرات المحلية

// 1. جلب الهوست من ملف servers.json المحلي وحفظه بشكل صحيح
/** يغلق لوحة مفاتيح الهاتف بعد الضغط على Enter/Go في حقول الدخول. */
function mzBlurField() {
    const el = document.activeElement;
    if (el && el.tagName === 'INPUT') { try { el.blur(); } catch (e) { } }
}

/** السيرفر الذي كُتب كوده وتُطلب بياناته الآن. */
let mzLoginServer = null;

async function handleServerCode() {
    const btn = document.getElementById('btnConnectServer');
    mzBlurField();
    try {
        const inputEl = document.getElementById('serverCode');
        if (!inputEl) {
            console.error('serverCode input element not found');
            return;
        }
        let code = inputEl.value.trim();
        // تحويل الأرقام العربية الهندية (مثل ٠٠١ إلى 001) لمنع خطأ إدخال الكود في الشاشات
        code = code.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
        inputEl.value = code;

        if (!code) {
            return showAppAlert('يرجى إدخال كود السيرفر للمتابعة', 'warning');
        }

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-spinner spinner"></i> جاري الاتصال...';
        }

        // 1. هوست السيرفر من قائمة المدير (أو الاحتياط المكتوب). كود غير معروف = نص فارغ
        const hostUrl = /^\d{3}$/.test(code) ? mzServerHost(code, '') : '';
        mzRefreshServerHosts(60 * 1000); // تحديث القائمة للمرة القادمة إن مضت دقيقة

        if (!hostUrl) {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = 'الاتصال بالسيرفر';
            }
            if (typeof logActivity === 'function') {
                try {
                    logActivity({
                        action: 'player_server_failed',
                        category: 'security',
                        severity: 'danger',
                        title: '⚠️ محاولة إدخال كود سيرفر غير صالح في المشغل',
                        details: { attemptedCode: code }
                    });
                } catch (e) { }
            }
            return showAppAlert('كود السيرفر غير صحيح، يرجى التأكد من الكود والمحاولة مجدداً.', 'error');
        }

        // 3. حفظ الهوست والانتقال للخطوة التالية. من يضيف حساباً آخر وحسابه مفتوح: بيانات المفتوح لا تُلمس قبل نجاح
        // الدخول. كان كوده واسمه يتبدلان هنا، فمن تراجع أو أغلق البرنامج وجد حسابه الأول يُطلب من السيرفر الجديد
        const adding = mzAuthed();
        mzLoginServer = { code: code, host: hostUrl };
        try { sessionStorage.setItem('sp_current_screen', 'auth2-screen'); } catch (e) { }
        if (!adding) {
            state.host = hostUrl;
            state.serverCode = code;
            try {
                sessionStorage.setItem('sp_fixed_host', hostUrl);
                localStorage.setItem('sp_server_code', code);
                sessionStorage.setItem('sp_server_code', code);
            } catch (e) { }
        }

        const serverMap = {
            '001': { name: 'سيرفر اكس', logo: 'photo/x.jpeg' },
            '002': { name: 'سيرفر نوفا', logo: 'photo/nova.jpeg' },
            '003': { name: 'سيرفر مارفل', logo: 'photo/marvel.jpeg' },
            '004': { name: 'سيرفر مافين', logo: 'photo/maven.jpeg' },
            '005': { name: 'سيرفر ميجا', logo: 'photo/mega.jpeg' },
            '006': { name: 'سيرفر نينجا', logo: 'photo/ninja.jpeg' },
            '007': { name: 'سيرفر MH', logo: 'photo/mh.png' }
        };

        const sInfo = serverMap[code] || { name: `سيرفر (${code})`, logo: 'photo/logo.ico' };
        if (!adding) {
            try {
                localStorage.setItem('sp_server_info', JSON.stringify(sInfo));
                sessionStorage.setItem('sp_server_info', JSON.stringify(sInfo));
            } catch (e) { }
        }

        const srvDisplay = document.getElementById('authServerDisplay');
        if (srvDisplay) srvDisplay.innerText = sInfo.name;
        const srvLogo = document.getElementById('auth2Logo');
        if (srvLogo) srvLogo.src = sInfo.logo;

        showScreen('auth2-screen');

        if (typeof logActivity === 'function') {
            try {
                logActivity({
                    action: 'player_server_connected',
                    category: 'iptv',
                    severity: 'info',
                    title: `دخول لشاشة بيانات: ${sInfo.name}`,
                    details: { serverCode: code, serverName: sInfo.name }
                });
            } catch (e) { }
        }

        if (btn) {
            btn.disabled = false;
            btn.innerHTML = 'الاتصال بالسيرفر';
        }
    } catch (err) {
        console.error('Error connecting server:', err);
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = 'الاتصال بالسيرفر';
        }
        showAppAlert('حدث خطأ أثناء محاولة الاتصال بالسيرفر: ' + (err.message || err), 'error');
    }
}
window.handleServerCode = handleServerCode;

// 2. تسجيل الدخول وقراءة الهوست المحفوظ بشكل صحيح وحفظ الحسابات في قوائم التشغيل
let mzLoginBusy = false;
async function handleLogin() {
    if (mzLoginBusy) return;   // طلب دخول واحد في كل مرة: السيرفر يحسب كل طلب
    mzBlurField();
    const user = document.getElementById('username').value.trim();
    const pass = document.getElementById('password').value.trim();

    if (!user || !pass) {
        return showAppAlert('يرجى إدخال اسم المستخدم وكلمة المرور', 'warning');
    }

    // جلب الهوست من المتغير العام أو من الـ sessionStorage بجميع الاحتمالات المتاحة
    let host = (mzLoginServer && mzLoginServer.host) || state.host || sessionStorage.getItem('sp_fixed_host') || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');

    if (!host) {
        showScreen('auth1-screen');
        return showAppAlert('حدث خطأ في بيانات السيرفر، يرجى إعادة إدخال الكود', 'error');
    }

    const btn = document.getElementById('btnLogin');
    mzLoginBusy = true;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner spinner"></i> جاري تسجيل الدخول...';

    // تعريف السيرفر قبل أي استخدام وخارج فرع النجاح: كان فرع البيانات الخاطئة يستعمل sInfo غير المعرّف
    // فيرمي ReferenceError، فيظهر للعميل "تعذر الاتصال بالسيرفر" بدل "بيانات الدخول غير صحيحة"
    // ولا تُسجَّل المحاولة الفاشلة في غرفة المراقبة. (وقبلها كانت هذه الثوابت تحت نداء الافتتاحية،
    // فكان كل دخول ناجح يرمي نفس الخطأ.)
    const currentCode = (mzLoginServer && mzLoginServer.code) || state.serverCode || sessionStorage.getItem('sp_server_code') || localStorage.getItem('sp_server_code') || '001';
    const serverMap = {
        '001': { name: 'سيرفر اكس', logo: 'photo/x.jpeg' },
        '002': { name: 'سيرفر نوفا', logo: 'photo/nova.jpeg' },
        '003': { name: 'سيرفر مارفل', logo: 'photo/marvel.jpeg' },
        '004': { name: 'سيرفر مافين', logo: 'photo/maven.jpeg' },
        '005': { name: 'سيرفر ميجا', logo: 'photo/mega.jpeg' },
        '006': { name: 'سيرفر نينجا', logo: 'photo/ninja.jpeg' },
        '007': { name: 'سيرفر MH', logo: 'photo/mh.png' }
    };
    const sInfo = serverMap[currentCode] || { name: `سيرفر (${currentCode})`, logo: 'photo/logo.ico' };

    try {
        let data = null, why = null;
        for (let i = 0; i < 2; i++) {
            why = null;
            try {
                const res = await panelFetch(getProxyUrl(`${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`));
                data = await res.json();
                if (!res.ok && !(data && data.user_info)) throw new Error('HTTP ' + res.status);
            } catch (e) {
                console.error(e);
                data = null;
                why = await mzAskAccount(host, user, pass, null);
                if (why.info) { data = { user_info: why.info }; why = null; }
            }
            if (!why || why.why === 'wrong' || why.why === 'offline') break;
            // ربما غيّر المدير عنوان هذا السيرفر قبل قليل: نحاول بالجديد قبل أي رسالة
            await mzRefreshServerHosts(0);
            const now = mzServerHost(currentCode, '');
            if (!now || now === host) break;
            host = now;
        }
        if (why && why.why !== 'wrong') {
            // السبب الحقيقي (لا إنترنت، أو السيرفر محجوب عن هذه الشبكة، أو متوقف) بدل «تأكد من الاتصال أو البيانات»
            why = await mzWithIsp(why);
            window.mzWhyDialog([...mzWhyText(why, 'login'), mzWhyMark(why, sInfo.name)], mzL('إعادة المحاولة', 'Try again'), mzL('إغلاق', 'Close'))
                .then((again) => { if (again) handleLogin(); });
            return;
        }

        // بعض اللوحات ترسل auth نصاً "1" لا رقماً
        if (data && data.user_info && Number(data.user_info.auth) === 1) {
            // دخول بحساب جديد: تحديث إجباري للباقات مثل تطبيق أندرويد
            try { sessionStorage.setItem('sp_account_changed', '1'); } catch (e) { }

            if (window.MizoIntro && typeof window.MizoIntro.showServer === 'function') {
                window.MizoIntro.showServer(sInfo.logo || 'photo/logo.ico', sInfo.name || 'سيرفر');
            }
            state.userInfo = data.user_info;
            state.username = user;
            state.password = pass;
            state.host = host;
            state.hostUrls = [host];
            state.serverCode = currentCode;
            mzExpiryCheckedUser = user;   // الاشتراك مؤكد من السيرفر الآن: الرئيسية لا تسأله مرة ثانية
            mzExpiryCheckedAt = Date.now();

            const expDateText = formatSubscriptionDate(data.user_info.exp_date);

            const accountId = 'acc_' + currentCode + '_' + user.toLowerCase();
            const accountObj = {
                id: accountId,
                serverCode: currentCode,
                serverName: sInfo.name,
                serverLogo: sInfo.logo,
                host: host,
                username: user,
                password: pass,
                userInfo: data.user_info,
                expDateText: expDateText,
                savedAt: Date.now()
            };

            saveAccountToStorage(accountObj);
            if (window.MizoSubs) window.MizoSubs.sync(accountObj);   // تاريخ الانتهاء لتنبيهات التجديد
            localStorage.removeItem('sp_logged_out');
            localStorage.setItem('sp_active_acc_id', accountId);

            // حفظ الجلسة محلياً ودائماً لضمان عدم طلب تسجيل الدخول مجدداً إلا عند الخروج يدوياً
            localStorage.setItem('sp_user', JSON.stringify(data.user_info));
            localStorage.setItem('sp_host', host);
            localStorage.setItem('sp_pass', pass);
            localStorage.setItem('sp_server_code', currentCode);
            localStorage.setItem('sp_server_info', JSON.stringify(sInfo));

            sessionStorage.setItem('sp_user', JSON.stringify(data.user_info));
            sessionStorage.setItem('sp_host', host);
            sessionStorage.setItem('sp_pass', pass);
            sessionStorage.setItem('sp_server_code', currentCode);
            sessionStorage.setItem('sp_server_info', JSON.stringify(sInfo));

            const navUserEl = document.getElementById('navUsername');
            if (navUserEl) navUserEl.innerText = user;

            const navEl = document.getElementById('dashboard-nav');
            if (navEl) navEl.classList.remove('hidden');

            updateActiveServerBanner();
            updateSavedAccountsBadge();

            // الانتقال للوحة التحكم الرئيسية (dashboard-screen)
            showScreen('dashboard-screen');

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'iptv_login_success',
                    category: 'iptv',
                    severity: 'success',
                    title: `دخول ناجح لسيرفر: ${sInfo.name}`,
                    details: { server: sInfo.name, username: user, expDate: expDateText }
                });
            }
        } else {
            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'iptv_login_failed',
                    category: 'security',
                    severity: 'danger',
                    title: `⚠️ محاولة دخول فاشلة لسيرفر: ${sInfo.name || 'سيرفر'}`,
                    details: { server: sInfo.name, username: user }
                });
            }
            showAppAlert('بيانات الدخول غير صحيحة، يرجى التحقق من اسم المستخدم وكلمة المرور', 'error');
        }
    } catch (e) {
        console.error(e);
        showAppAlert(mzL('تعذر إكمال تسجيل الدخول، أعد المحاولة', 'Could not finish signing in, please try again'), 'error');
    } finally {
        mzLoginBusy = false;
        btn.disabled = false;
        btn.innerHTML = 'تسجيل الدخول';
    }
}
window.handleLogin = handleLogin;

/**
 * يغلق اتصال عناصر الفيديو بالسيرفر فوراً. dispose() وحده يزيل المشغل من الصفحة، لكن كروميوم
 * يُبقي تنزيل عنصر الفيديو مفتوحاً حتى يُزال مصدره ويُستدعى load()، فكانت كل محاولة صيغة بديلة
 * (mkv ثم avi ثم ts ...) تفتح اتصالاتها والسابقة ما زالت مفتوحة: 7 اتصالات بالسيرفر في ثانية
 * واحدة عند فشل فيلم، وهذا ما يجعل لوحات Xtream تحظر الـIP.
 */
/** يدعم البرنامج البث المتواصل (.ts) عبر mpegts.js؟ (وضع الإنترنت الضعيف: احتياطي كبير في الجهاز) */
function mizoTsSupported() {
    try { return typeof mpegts !== 'undefined' && !!mpegts.getFeatureList().mseLivePlayback; } catch (e) { return false; }
}

/**
 * الصيغة الوحيدة التي يسمح بها الاشتراك للقنوات كما أعلنها السيرفر (ts أو m3u8)، أو فارغ إن سمح بالاثنتين أو لم
 * يذكرها (نفس Xtream.liveOnly في أندرويد). طلب الصيغة الممنوعة رفض مؤكد مع كل قناة، وكثرة الرفض تحظر الشبكة.
 */
function mzLiveOnly() {
    const f = state.userInfo && state.userInfo.allowed_output_formats;
    const list = Array.isArray(f) ? f.map((x) => String(x).trim().toLowerCase()) : [];
    const ts = list.includes('ts'), hls = list.includes('m3u8');
    return ts === hls ? '' : ts ? 'ts' : 'm3u8';
}

/** يسكّر مشغل البث المتواصل واتصاله بالسيرفر (اللوحة تسمح باتصال واحد). */
function mizoDestroyTs() {
    const p = window.mpegtsInstance;
    if (!p) return;
    window.mpegtsInstance = null;
    try { if (p._mzTimer) clearInterval(p._mzTimer); } catch (e) { }
    try { p.pause(); } catch (e) { }
    try { p.unload(); } catch (e) { }
    try { p.detachMediaElement(); } catch (e) { }
    try { p.destroy(); } catch (e) { }
}

function mizoReleaseVideos() {
    mizoDestroyTs();
    // التنزيل المسبق (الوضع الضعيف في البرنامج): اتصاله بالسيرفر يتسكّر مع الفيديو
    try { if (window.MizoWatchMode && window.MizoWatchMode.raStop) window.MizoWatchMode.raStop(); } catch (e) { }
    ['fullscreenVideoContainer', 'liveVideoContainer', 'livePlayerWrapper'].forEach(function (cid) {
        const box = document.getElementById(cid);
        if (!box) return;
        box.querySelectorAll('video').forEach(function (v) {
            try {
                v.pause();
                v.removeAttribute('src');
                v.querySelectorAll('source').forEach(function (src) { src.remove(); });
                v.load();
            } catch (e) { }
        });
    });
}

/**
 * سلامة تبديل الشبكة: حين ينقطع الإنترنت لا يُرسَل أي طلب للسيرفر ويكمل المشغل من المخزون الموجود في الجهاز،
 * وحين يعود (أو ينتقل الجهاز إلى شبكة أخرى بعنوان جديد) ينتظر قليلاً قبل أول طلب، لأن السيرفر قد يبقى يحسب
 * الاتصال القديم مفتوحاً بضع ثوانٍ واللوحة تسمح باتصال واحد. كل تشغيل (playStream) يضع هنا طريقته في الإكمال
 * من موضعه. كان يوقف الصورة فوراً ثم يعيد فتح القناة أو الفيلم من جديد ولو كان المخزون يكفي وحده.
 */
window.mzRecovery = null;
(function setupNetworkSwitchSafety() {
    const tell = (what) => {
        const r = window.mzRecovery;
        if (!r) return;
        console.warn('[NetworkSafety] ' + what);
        try { r[what](); } catch (e) { console.error('[NetworkSafety]', e); }
    };
    window.addEventListener('offline', () => tell('offline'));
    window.addEventListener('online', () => tell('online'));
})();

/** يفتح الرابط في مشغل خارجي. برنامج الكمبيوتر يبحث عن VLC ويشغّله مباشرة (رابط ‎vlc://‎ وحده لا يعرفه ويندوز). */
async function mzOpenInExternalPlayer(url, title) {
    if (window.electronAPI && typeof window.electronAPI.openInVlc === 'function') {
        let ok = false;
        try { ok = await window.electronAPI.openInVlc(url); } catch (e) { }
        if (!ok) {
            showToast(mzL('مشغل VLC غير مثبت على هذا الكمبيوتر — ثبّته من موقع videolan.org ثم أعد المحاولة',
                'VLC is not installed on this computer — install it from videolan.org, then try again'), 'warning', 7000);
        }
        return;
    }
    if (window.AlMeZ0App && typeof window.AlMeZ0App.openInExternalPlayer === 'function') window.AlMeZ0App.openInExternalPlayer(url, title);
    else window.location.href = 'vlc://' + url;
}

/** اسم الترميز كما يعرفه الناس، من صيغة السيرفر (h264) أو صيغة المتصفح (avc1.640028). غير المعروف يعود كما هو. */
function mzCodecName(c) {
    c = String(c || '').trim();
    const known = [[/^(avc|h\.?264)/i, 'H.264'], [/^(hev1|hvc1|hevc|h\.?265)/i, 'H.265 (HEVC)'], [/^(av01|av1)/i, 'AV1'], [/^(vp0?9)/i, 'VP9'], [/^vp0?8/i, 'VP8'],
        [/^(mpeg2|mp2v)/i, 'MPEG-2'], [/^(mpeg4|mp4v|xvid|divx)/i, 'MPEG-4'], [/^(mp4a\.(69|6b)|mp3)/i, 'MP3'], [/^(mp4a|aac)/i, 'AAC'],
        [/^(ec-?3|eac-?3)/i, 'Dolby Digital+'], [/^ac-?3/i, 'Dolby Digital'], [/^(dts|dca)/i, 'DTS'], [/^opus/i, 'Opus'], [/^(mp2|mp1)/i, 'MP2'], [/^vorbis/i, 'Vorbis'], [/^flac/i, 'FLAC']];
    const hit = known.find(k => k[0].test(c));
    return hit ? hit[1] : c.toUpperCase();
}

/**
 * نافذة «معلومات الفيديو»: أرقام من الفيديو نفسه فقط، وما لا نعرفه لا نعرضه. كانت تكتب «1920 × 1080» و
 * «60 - 120 FPS» لكل قناة وفيلم مهما كانت حقيقتها، وتأخذ دقة قناة من تفاصيل آخر فيلم فُتحت صفحته.
 */
/** اسم اللغة من رمزها (ara ← العربية). */
function mzLangName(code) {
    if (!code || /^(und|mis|zxx)$/i.test(code)) return '';
    try {
        const n = new Intl.DisplayNames([mzEn() ? 'en' : 'ar'], { type: 'language' }).of(code);
        return n && n !== code ? n : code;
    } catch (e) { return code; }
}

/** ما يمكن اختياره الآن من صوت وترجمة: القنوات من hls.js، والأفلام من المتصفح نفسه (AudioVideoTracks في main.js). */
function mzTracksNow(video) {
    const hls = window.hlsInstance, out = { audio: [], subs: [] };
    if (hls) {
        (hls.audioTracks || []).forEach((t, i) => out.audio.push({ name: t.name, lang: t.lang || '', on: hls.audioTrack === i, pick: () => { hls.audioTrack = i; } }));
        const shown = hls.subtitleDisplay ? hls.subtitleTrack : -1;
        (hls.subtitleTracks || []).forEach((t, i) => out.subs.push({ name: t.name, lang: t.lang || '', on: shown === i, pick: () => { hls.subtitleDisplay = true; hls.subtitleTrack = i; } }));
        if (out.subs.length) out.subs.unshift({ off: true, lang: 'off', on: shown < 0, pick: () => { hls.subtitleDisplay = false; hls.subtitleTrack = -1; } });
        return out;
    }
    const list = (video && video.audioTracks) || [];
    for (let i = 0; i < list.length; i++) {
        const t = list[i];
        // المسار القديم يُغلق أولاً: المتصفح يشغّل مساراً واحداً
        out.audio.push({ name: t.label, lang: t.language || '', on: t.enabled, pick: () => { for (let n = 0; n < list.length; n++) if (list[n] !== t) list[n].enabled = false; t.enabled = true; } });
    }
    return out;
}

/** لغة الصوت والترجمة التي اختارها المشاهد آخر مرة تُطبَّق على الحلقة التالية والفيلم القادم (نفس applyTrackPrefs في أندرويد). */
function mzApplyTrackPrefs(video) {
    const now = mzTracksNow(video);
    [['audio', 'mz_audio_lang'], ['subs', 'mz_sub_lang']].forEach(([kind, key]) => {
        let want = '';
        try { want = localStorage.getItem(key) || ''; } catch (e) { }
        const t = want && now[kind].find((x) => x.lang === want);
        if (t && !t.on) t.pick();
    });
}

function mzShowTracks(playerEl) {
    const video = playerEl.querySelector('video'), now = mzTracksNow(video);
    if (now.audio.length < 2 && !now.subs.length) {
        showPlayerOsd(mzL('صوت واحد في هذا المحتوى، ولا توجد ترجمة داخله', 'This content has one audio track and no subtitles'), 'fas fa-closed-captioning', playerEl);
        return;
    }
    const old = playerEl.querySelector('.mz-info');
    if (old) old.mzClose();
    const box = document.createElement('div');
    box.className = 'mz-info mz-tracks';
    box.setAttribute('role', 'dialog');
    box.dir = mzEn() ? 'ltr' : 'rtl';
    const section = (kind, icon, title) => {
        if (!now[kind].length) return '';
        return `<div class="mz-tracks-t"><i class="fas ${icon}"></i> ${title}</div>` + now[kind].map((t, i) => {
            const n = t.off ? mzL('بدون ترجمة', 'Off') : t.name || mzLangName(t.lang) || (kind === 'audio' ? mzL('الصوت ', 'Audio ') : mzL('ترجمة ', 'Subtitles ')) + (kind === 'audio' ? i + 1 : i);
            return `<button type="button" class="mz-track${t.on ? ' is-on' : ''}" role="radio" aria-checked="${t.on}" data-kind="${kind}" data-n="${i}"><i class="fas fa-check"></i><span>${mzEsc(n)}</span></button>`;
        }).join('');
    };
    box.innerHTML = `<div class="mz-info-card">
        <h3><i class="fas fa-closed-captioning"></i> ${mzL('الصوت والترجمة', 'Audio and subtitles')}</h3>
        <div class="mz-tracks-list">${section('audio', 'fa-volume-high', mzL('الصوت', 'Audio'))}${section('subs', 'fa-closed-captioning', mzL('الترجمة', 'Subtitles'))}</div>
        <div class="mz-info-actions"><button type="button" class="mz-pf-btn is-main mz-info-ok">${mzL('إغلاق', 'Close')}</button></div>
    </div>`;
    box.mzClose = () => box.remove();
    box.addEventListener('click', (e) => {
        e.stopPropagation();
        const b = e.target.closest('.mz-track');
        if (e.target === box || e.target.closest('.mz-info-ok')) { box.mzClose(); return; }
        if (!b) return;
        const kind = b.dataset.kind, t = now[kind][+b.dataset.n];
        t.pick();
        // مسار بلا رمز لغة لا يُعرف في الحلقة التالية: لا نحفظ له شيئاً
        try { localStorage.setItem(kind === 'audio' ? 'mz_audio_lang' : 'mz_sub_lang', /^und$/i.test(t.lang) ? '' : t.lang); } catch (x) { }
        box.querySelectorAll('.mz-track[data-kind="' + kind + '"]').forEach((x) => { x.classList.toggle('is-on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    });
    box.addEventListener('dblclick', (e) => e.stopPropagation());
    playerEl.appendChild(box);
    const first = box.querySelector('.mz-track.is-on') || box.querySelector('.mz-track');
    if (window.__mizoKeyboardNav && typeof window.mzTvFocus === 'function') window.mzTvFocus(first);
    else { try { first.focus({ preventScroll: true }); } catch (e) { } }
}

/**
 * نافذة صغيرة داخل المشغل (المعلومات، الصوت والترجمة، حفظ اللحظة، الحلقة التالية): زر الرجوع يغلقها هي أولاً،
 * وكان يغلق الفيلم كله (نفس ترتيب أندرويد). تستدعيها app-bridge.js.
 */
window.mzCloseInPlayer = () => {
    const box = document.querySelector('.video-js .mz-info');
    if (box) { box.mzClose(); return true; }
    const ask = document.querySelector('.video-js .mzmo-ask .mzmo-cancel');
    if (ask) { ask.click(); return true; }
    if (document.getElementById('mzNextOverlay')) { mzCancelNextCountdown(); return true; }
    return false;
};

function mzShowStreamInfo(playerEl, facts, onExternal) {
    const old = playerEl.querySelector('.mz-info');
    if (old) {
        old.mzClose();
        if (!old.classList.contains('mz-tracks')) return;
    }
    const video = () => playerEl.querySelector('video');
    const v = video();
    const sv = facts.video || {}, sa = facts.audio || {};
    const w = (v && v.videoWidth) || 0, h = (v && v.videoHeight) || 0;
    const label = w >= 3800 || h >= 2000 ? '4K Ultra HD' : w >= 2500 || h >= 1400 ? '2K' : w >= 1900 || h >= 1000 ? 'Full HD' : w >= 1270 || h >= 700 ? 'HD' : 'SD';
    const rows = [];
    const add = (icon, name, value, cls) => { if (value) rows.push({ icon, name, value, cls }); };
    add('fa-desktop', mzL('دقة الفيديو', 'Resolution'), w && h ? `${w} × ${h} · ${label}` : '');
    add('fa-gauge-high', mzL('عدد الإطارات في الثانية', 'Frames per second'), v && !v.paused && v.getVideoPlaybackQuality ? mzL('جاري القياس…', 'Measuring…') : '', 'mz-info-fps');
    add('fa-microchip', mzL('ترميز الصورة', 'Video codec'), mzCodecName(sv.codec_name || facts.videoCodec));
    add('fa-volume-high', mzL('ترميز الصوت', 'Audio codec'), mzCodecName(sa.codec_name || facts.audioCodec));
    add('fa-server', mzL('المصدر', 'Source'), facts.source);

    const box = document.createElement('div');
    box.className = 'mz-info';
    box.setAttribute('role', 'dialog');
    box.dir = mzEn() ? 'ltr' : 'rtl';
    box.innerHTML = `<div class="mz-info-card">
        <h3><i class="fas fa-circle-info"></i> ${mzL('معلومات الفيديو', 'Video information')}</h3>
        <div class="mz-info-rows">${rows.map(r => `<div class="mz-info-row"><span><i class="fas ${r.icon}"></i> ${r.name}</span><b class="${r.cls || ''}">${mzEsc(r.value)}</b></div>`).join('')}</div>
        <div class="mz-info-actions">
            ${onExternal && (w >= 3800 || h >= 2000) ? `<button type="button" class="mz-pf-btn mz-info-ext"><i class="fas fa-up-right-from-square"></i> ${mzL('تشغيل في VLC', 'Play in VLC')}</button>` : ''}
            <button type="button" class="mz-pf-btn is-main mz-info-ok">${mzL('حسنًا', 'OK')}</button>
        </div>
    </div>`;
    const close = box.mzClose = () => { clearInterval(timer); box.remove(); };
    box.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === box) close(); });
    box.addEventListener('dblclick', (e) => e.stopPropagation());
    box.querySelector('.mz-info-ok').onclick = close;
    const ext = box.querySelector('.mz-info-ext');
    if (ext) ext.onclick = () => { close(); onExternal(); };
    playerEl.appendChild(box);
    const okBtn = box.querySelector('.mz-info-ok');
    if (window.__mizoKeyboardNav && typeof window.mzTvFocus === 'function') window.mzTvFocus(okBtn);
    else { try { okBtn.focus({ preventScroll: true }); } catch (e) { } }

    // عدد الإطارات يُقاس من الصور المعروضة فعلاً خلال ثانيتين
    const shown = () => { const el = video(); const q = el && el.getVideoPlaybackQuality ? el.getVideoPlaybackQuality() : null; return q ? { n: q.totalVideoFrames, t: el.currentTime } : null; };
    let from = shown();
    const timer = setInterval(() => {
        if (!box.isConnected) { clearInterval(timer); return; }
        const now = shown(), cell = box.querySelector('.mz-info-fps');
        if (!from || !now || !cell || now.t - from.t < 0.5) { from = from || now; return; }
        cell.textContent = String(Math.round((now.n - from.n) / (now.t - from.t)));
        from = now;
    }, 2000);
}

// عدد عناصر خانة "المضاف حديثاً" في الأفلام والمسلسلات (كان 20)
const RECENT_ITEMS_LIMIT = 50;

/** رابط ملف فيلم أو حلقة على السيرفر، بنفس هوست playStream (يستعمله التنزيل في downloads-ui.js). */
window.mizoStreamUrl = function (type, id, ext) {
    const code = state.serverCode || sessionStorage.getItem('sp_server_code');
    const host = ((code && mzServerHost(code, '')) || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host') || (state.hostUrls && state.hostUrls[0]) || '').replace(/\/+$/, '');
    const folder = type === 'series' ? 'series' : 'movie';
    return `${host}/${folder}/${encodeURIComponent(state.username)}/${encodeURIComponent(state.password)}/${id}.${ext || 'mp4'}`;
};

function playStream(id, type, extension, name, icon) {
    // توحيد المعاملات عند الاستدعاء بأي ترتيب (Normalization)
    if (id === 'live' || id === 'vod' || id === 'series') {
        const tempType = id;
        id = type;
        type = tempType;
        icon = name;
        name = extension;
        extension = (type === 'live' ? 'm3u8' : 'mp4');
    }

    // ملف اختاره العميل من صفحة التنزيلات يعمل هو نفسه، ولو كان لحساب آخر. وأي تشغيل غيره للحساب المفتوح
    const fromFile = !!playStream.fromFile;
    playStream.fromFile = false;
    if (!fromFile && window.MizoDL && window.MizoDL.release) window.MizoDL.release();

    // تنزيل يعمل؟ يُقطع اتصاله أولاً ثم يبدأ البث، فلا يلتقي اتصالان بالسيرفر (downloads-ui.js)
    if (window.MizoDL && window.MizoDL.beforeStream(type, id, () => playStream(id, type, extension, name, icon))) return;

    clearTimeout(mizoPlayAdjacent.pending); // اختار شيئاً آخر قبل أن تُفتح القناة أو الحلقة المؤجلة
    mizoPlayAdjacent.pending = null;

    // تفاصيل الفيلم (الدقة والترميز) من صفحته تخصه وحده، لا قناة أو حلقة فُتحت بعده
    const openDetails = window.currentMediaDetails;
    currentStreamInfo = {
        id, type, extension, name, icon,
        mediaDetails: type === 'vod' && openDetails && String(openDetails.movieId) === String(id) ? openDetails : null
    };
    if (type === 'live') {
        // آخر قناة شوهدت: للتنقل بين قناتين بضغطة (زر «آخر قناة»)، ولو أُغلق المشغل بينهما. أرقام القنوات
        // تختلف من سيرفر لآخر، فتخص الاشتراك الذي فُتحت منه
        const before = window.mzCurrentChannel, acc = mizoAccKey('');
        if (before && before.acc === acc && String(before.id) !== String(id)) window.mzLastChannel = before;
        window.mzCurrentChannel = { id, type, extension, name, icon, acc };
    }
    // قائمة تشغيل القنوات: كل قنوات القسم المعروض حالياً
    if (type === 'live' && Array.isArray(currentItemsArray) && currentItemsArray.length > 1) {
        const qi = currentItemsArray.findIndex(it => String(it.stream_id) === String(id));
        if (qi >= 0) mizoSetQueue('live', currentItemsArray, qi);
    } else if (type === 'vod') {
        // الفيلم عمل مستقل: لا معنى لزرّي التالي والسابق فيه
        window.mizoQueue = null;
    }
    if (type === 'live') {
        sessionStorage.setItem('sp_last_live_stream', JSON.stringify({ id, type, extension, name, icon }));
    }
    if (type !== 'series' && !mzForeignFile(type, id)) {
        recordContinueWatching(id, type);
    }

    // هوية المحتوى الحالي لحضور مركز العملاء: مع كل فتح (قناة/فيلم/حلقة)، بعيداً عن تقليل حركات
    // الرادار تحت (كانت داخله، فتقليب قناة قبل دقيقة أو الرجوع لقناة سابقة يخلي الاسم القديم).
    // «يشاهد» يُعلن أول ما يشتغل الفيديو فعلاً (مستمع playing أدناه)، لا عند محاولة الفتح.
    window._mzNowWatching = '';
    window._mzPendingWatch = String(name || (type === 'live' ? 'قناة' : 'محتوى'));

    // تسجيل حركة المشاهدة بدقة عالية (قناة بث مباشر / فيلم VOD / مسلسل) مع منع تكرار السجلات
    try {
        if (typeof logActivity === 'function') {
            const now = Date.now();
            window._mizoStreamLogCache = window._mizoStreamLogCache || {};
            const cacheKey = `${type}_${id}`;
            const lastLogTime = window._mizoStreamLogCache[cacheKey] || 0;
            const lastAnyLogTime = window._mizoLastAnyStreamLogTime || 0;

            if ((now - lastLogTime > 10 * 60 * 1000) && (now - lastAnyLogTime > 60 * 1000)) {
                window._mizoStreamLogCache[cacheKey] = now;
                window._mizoLastAnyStreamLogTime = now;

                const curSrvCode = state.serverCode || sessionStorage.getItem('sp_server_code') || localStorage.getItem('sp_server_code');
                const sMap = { '001': 'سيرفر اكس', '002': 'سيرفر نوفا', '003': 'سيرفر مارفل', '004': 'سيرفر مافين', '005': 'سيرفر ميجا', '006': 'سيرفر نينجا', '007': 'سيرفر MH' };
                const sName = sMap[curSrvCode] || (curSrvCode ? `سيرفر (${curSrvCode})` : 'سيرفر IPTV');
                const activeUser = state.username || (JSON.parse(localStorage.getItem('sp_user') || '{}')).username || '';

                let actAction = 'player_play_channel';
                let actTitle = `تشغيل قناة: ${name || 'بث مباشر'}`;
                let actCategory = 'iptv';
                let actDetails = { channel: name || 'قناة', type: 'بث مباشر', streamId: String(id), server: sName };

                if (type === 'vod') {
                    actAction = 'player_play_movie';
                    actTitle = `مشاهدة فيلم: ${name || 'فيلم'}`;
                    actDetails = { movie: name || 'فيلم', type: 'أفلام VOD', streamId: String(id), server: sName };
                } else if (type === 'series') {
                    actAction = 'player_play_series';
                    actTitle = `مشاهدة حلقة مسلسل: ${name || 'مسلسل'}`;
                    actDetails = { series: name || 'مسلسل', type: 'مسلسلات', streamId: String(id), server: sName };
                }

                if (activeUser) actDetails.username = activeUser;
                try {
                    const expVal = (state.userInfo && state.userInfo.exp_date && typeof formatSubscriptionDate === 'function')
                        ? formatSubscriptionDate(state.userInfo.exp_date)
                        : ((JSON.parse(localStorage.getItem('sp_user') || '{}')).exp_date && typeof formatSubscriptionDate === 'function'
                            ? formatSubscriptionDate((JSON.parse(localStorage.getItem('sp_user') || '{}')).exp_date)
                            : '');
                    if (expVal) actDetails.expDate = expVal;
                } catch (e) { }

                logActivity({
                    action: actAction,
                    category: actCategory,
                    severity: 'info',
                    title: actTitle,
                    details: actDetails
                });
            }
        }
    } catch (e) {
        console.warn('Player stream logging error:', e);
    }

    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);
    const ext = extension ? extension.toLowerCase() : (type === 'live' ? 'm3u8' : 'mp4');

    // هوست السيرفر الحالي من قائمة المدير (يتبع أي تغيير بلا إعادة دخول)
    const hostUrl = mzHostNow();

    // ================================================================
    // نظام فحص المتصفح وإعداد الروابط
    // ================================================================
    const userAgent = navigator.userAgent.toLowerCase();
    const isSafari = /safari/.test(userAgent) && userAgent.indexOf('chrome') === -1;

    // بناء الرابط الأساسي لاستخدامه في المشغل أو المشغل الخارجي الاختياري
    let baseStreamUrl = '';
    if (type === 'live') {
        const liveExt = (extension && extension.toLowerCase() === 'ts') ? 'ts' : mzLiveOnly() || 'm3u8';
        baseStreamUrl = `${hostUrl}/live/${user}/${pass}/${id}.${liveExt}`;
    } else if (type === 'vod') {
        baseStreamUrl = `${hostUrl}/movie/${user}/${pass}/${id}.${ext}`;
    } else if (type === 'series') {
        baseStreamUrl = `${hostUrl}/series/${user}/${pass}/${id}.${ext}`;
    }

    // ================================================================
    // في تطبيق أندرويد فقط: تشغيل البث المباشر والأفلام والمسلسلات في المشغل المدمج الداخلي (ExoPlayer)
    // بملء الشاشة الفوري مع عتاد الأندرويد لتقديم أعلى جودة وسلاسة 60fps
    // ================================================================
    if (window.AndroidNativeBridge || (window.AlMeZ0App && window.AlMeZ0App.isAndroid)) {
        const isLive = (type === 'live');
        const isTv = document.body.classList.contains('tv-device-mode') ||
            (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.isTvDevice === 'function' && window.AndroidNativeBridge.isTvDevice());
        if (window.AlMeZ0App && typeof window.AlMeZ0App.playNativeVideo === 'function') {
            const handled = window.AlMeZ0App.playNativeVideo(baseStreamUrl, name, icon, isLive, isTv);
            if (handled) return;
        }
        if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.playNativeVideo === 'function') {
            window.AndroidNativeBridge.playNativeVideo(baseStreamUrl, name || 'ALmEz0 Video', icon || '', isLive, isTv);
            return;
        }
    }

    /** يفتح الرابط في مشغل خارجي بعد إغلاق المشغل الداخلي: السيرفر يسمح باتصال واحد للاشتراك. */
    function launchExternalPlayer() {
        if (isFullscreenModal) closeFullscreenPlayer(); else closeLivePlayer(false);
        setTimeout(() => mzOpenInExternalPlayer(baseStreamUrl, name), 1200);
    }

    // ================================================================
    // بناء قائمة الروابط والصيغ لتشغيلها مباشرة داخل المشغل المدمج
    // ================================================================
    let urlQueue = [];

    if (type === 'live') {
        const liveM3u8 = `${hostUrl}/live/${user}/${pass}/${id}.m3u8`, liveTs = `${hostUrl}/live/${user}/${pass}/${id}.ts`;
        // وضع الإنترنت الضعيف: البث المتواصل أولاً (احتياطي كبير في الجهاز، مش محدود بقائمة السيرفر القصيرة)،
        // ولو السيرفر رفضه نرجعوا لـ m3u8 وحدنا (نفس مشغل أندرويد). الرابط بلا امتداد بث متواصل لا ينتهي، وكان
        // يُحمَّل كأنه قائمة m3u8 فلا يعمل أبداً
        const wm = window.MizoWatchMode;
        if (wm) wm.tsVerdict(false); // قناة أخرى قبل أن تنتهي تجربة السابقة
        const weakTs = !!(wm && wm.useTs()), only = mizoTsSupported() ? mzLiveOnly() : 'm3u8';
        // قناة رُفضت وبقية المحتوى يفتح: محاولتها التلقائية الأخيرة بالصيغة الثانية (ربما يمنع السيرفر الأولى لهذا الاشتراك)
        const swap = !(wm && wm.isWeak()) && mzRetriedItem === 'live:' + id;
        if (only) urlQueue.push(only === 'ts' ? liveTs : liveM3u8);
        else if (weakTs || swap) urlQueue.push(liveTs, liveM3u8);
        else urlQueue.push(liveM3u8, liveTs);
    } else if (type === 'vod') {
        // تشغيل الفيلم داخل المشغل: الصيغة الفعلية للسيرفر أولاً، ثم mp4، ثم مباشر بدون امتداد
        urlQueue.push(`${hostUrl}/movie/${user}/${pass}/${id}.${ext}`);
        // اللوحة ترسل container_extension ناقصاً أحياناً فيفشل التشغيل من أول مرة
        // وينجح في الثانية. نجرّب بقية الصيغ المعروفة بصمت قبل إظهار أي خطأ.
        ['mkv', 'mp4', 'avi', 'ts'].forEach(function (alt) {
            if (alt !== ext) urlQueue.push(`${hostUrl}/movie/${user}/${pass}/${id}.${alt}`);
        });
        urlQueue.push(`${hostUrl}/movie/${user}/${pass}/${id}`);
    } else if (type === 'series') {
        // تشغيل الحلقة داخل المشغل: الصيغة الفعلية للسيرفر أولاً، ثم mp4، ثم مباشر بدون امتداد
        urlQueue.push(`${hostUrl}/series/${user}/${pass}/${id}.${ext}`);
        // اللوحة ترسل container_extension ناقصاً أحياناً فيفشل التشغيل من أول مرة
        // وينجح في الثانية. نجرّب بقية الصيغ المعروفة بصمت قبل إظهار أي خطأ.
        ['mkv', 'mp4', 'avi', 'ts'].forEach(function (alt) {
            if (alt !== ext) urlQueue.push(`${hostUrl}/series/${user}/${pass}/${id}.${alt}`);
        });
        urlQueue.push(`${hostUrl}/series/${user}/${pass}/${id}`);
    }

    // فيلم أو حلقة منزّلة: تُشغَّل من الجهاز بلا إنترنت وبلا اتصال بالسيرفر
    const localFileUrl = (type !== 'live' && window.MizoDL) ? window.MizoDL.localUrl(type, id) : '';
    if (localFileUrl) urlQueue = [localFileUrl];

    // تنظيف أي مشغل يعمل حالياً قبل لمس الـ DOM
    if (window.hlsInstance) {
        try { window.hlsInstance.stopLoad(); } catch (e) { }
    }
    mizoReleaseVideos();
    if (window.vjsPlayer) {
        try { window.vjsPlayer.dispose(); } catch (e) { }
        window.vjsPlayer = null;
    }
    if (window.hlsInstance) {
        try { window.hlsInstance.destroy(); } catch (e) { }
        window.hlsInstance = null;
    }

    let containerSelector = 'mizoPlayer';
    const isAndroidAppPlatform = document.body.classList.contains('platform-android') || (window.AlMeZ0App && window.AlMeZ0App.isAndroid) || !!window.AndroidNativeBridge;
    const isFullscreenModal = (type === 'vod' || type === 'series') || (type === 'live' && isAndroidAppPlatform);

    // إعداد واجهة المشغل
    if (isFullscreenModal) {
        const modal = document.getElementById('fullscreenVideoModal');
        if (modal && modal.classList.contains('hidden')) mzFocusBefore = document.activeElement;
        if (modal) modal.classList.remove('hidden');

        // فتح الفل سكرين تلقائياً للمتصفحات الداعمة
        openNativeFullscreen(modal);

        const container = document.getElementById('fullscreenVideoContainer');
        container.innerHTML = '<video id="mizoVodPlayer" class="video-js vjs-default-skin vjs-big-play-centered" controls preload="auto" playsinline webkit-playsinline style="width:100%;height:100%;"></video>';
        containerSelector = 'mizoVodPlayer';
        if (typeof resetCloseBtnInactivityTimer === 'function') resetCloseBtnInactivityTimer();
        // الحلقة التالية وإعادة المحاولة تعملان داخل المشغل المفتوح نفسه: خطوة رجوع واحدة، لا خطوة لكل حلقة
        const spot = { screenId: typeof currentScreenId !== 'undefined' ? currentScreenId : null, modal: 'fullscreen' };
        if (history.state && history.state.modal === 'fullscreen') history.replaceState(spot, '', window.location.href);
        else history.pushState(spot, '', window.location.href);

        if (type === 'live' && typeof showTvLiveOsd === 'function') {
            showTvLiveOsd(name, icon);
        }
    } else {
        mzLoadEpg(id);

        const wrapper = document.getElementById('liveVideoContainer') || document.getElementById('livePlayerWrapper');
        wrapper.innerHTML = '<video id="mizoPlayer" class="video-js vjs-default-skin vjs-big-play-centered" controls preload="auto" playsinline webkit-playsinline style="width:100%;height:100%;"></video>';
        containerSelector = 'mizoPlayer';

        const liveWrap = document.getElementById('livePlayerWrapper');
        if (liveWrap) liveWrap.classList.add('is-playing');
        if (typeof initLivePlayerGestures === 'function') initLivePlayerGestures();

        document.getElementById('playingChannelName').innerText = name || mzL('قناة مباشرة', 'Live channel');
        document.getElementById('playingChannelIcon').src = icon || 'photo/logo.ico';
        const favsLive = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_live')) || '[]');
        const btnLiveFav = document.getElementById('btnLiveFav');
        if (btnLiveFav) btnLiveFav.classList.toggle('active', favsLive.includes(String(id)));
        document.getElementById('playerTopHeader').classList.remove('hidden');

        // Show native player toggle button on Android
        const btnNative = document.getElementById('btnLiveNativePlayer');
        if (btnNative) {
            const hasNative = !!(window.AndroidNativeBridge || (window.AlMeZ0App && window.AlMeZ0App.isAndroid));
            btnNative.classList.toggle('hidden', !hasNative);
        }

        if (typeof showTvLiveOsd === 'function') showTvLiveOsd(name, icon);
    }

    let currentTryIndex = 0;
    let fallbackTimer = null;
    let busyRetries = 0;

    // رقم هذا التشغيل: إغلاق المشغل أو تشغيل آخر يغيّر mizoPlayToken فتتوقف محاولاته المؤجلة
    const playToken = ++mizoPlayToken;
    const alive = () => playToken === mizoPlayToken;
    const forLive = type === 'live';
    const playAgain = () => { playStream.fromFile = fromFile; playStream(id, type, extension, name, icon); };

    // فاحص سبب التعذر لهذا المحتوى
    const firstUrl = urlQueue[0], itemKey = type + ':' + id;
    const itemRetried = mzRetriedItem === itemKey;   // أعدناه مرة وحدنا بعد أن فتح السيرفر محتوى غيره
    mzRetriedItem = '';
    const doctor = {
        cold: null, account: null, at: 0, asked: false, noAnswers: 0,
        /** لم يكن أي بث مفتوحاً على هذا الجهاز قبل قليل: الرفض ليس بسبب اتصال سابق لنا. */
        isCold() {
            if (this.cold === null) this.cold = mzGuard.idleMs(firstUrl) > 40000;
            return this.cold;
        },
        /** سؤال عن الحساب في الخلفية أثناء المحاولات، بلا أي طلب بث: لا يُحسب علينا اتصال ثانٍ. */
        ask() {
            if (this.asked || localFileUrl) return;
            this.asked = true;
            this.isCold();
            mzAskAccount(hostUrl, state.username, state.password, state.userInfo).then((a) => {
                this.account = a;
                this.at = Date.now();
                if (a.why !== 'unreach' && a.why !== 'offline') return;
                // لا رد: قد يكون انقطاعاً لحظياً، فنسأل مرة ثانية بعد ثانيتين ونصف. صمت السيرفر الطويل يكفيه سؤال واحد
                this.noAnswers += rec.silent >= 8 ? 2 : 1;
                const stuck = () => alive() && !rec.gaveUp && !rec.played && !rec.gotData;
                if (this.cutOff()) { if (stuck()) playFailed('net', 0); return; }
                setTimeout(() => { if (stuck()) { this.asked = false; this.ask(); } }, 2500);
            });
        },
        refused(count, code) {
            // الرفض الأول بعد مشاهدة قريبة عادي ويزول وحده، فننتظر الثاني
            if (mzRefusal(code) && (this.isCold() || count >= 2)) this.ask();
        },
        /** جهاز آخر يستعمل الاشتراك الآن: يُقال للمشاهد مرة واحدة. بعد مشاهدة قريبة قد يكون الاتصال المحسوب اتصالنا نحن. */
        sayInUse() {
            if (this.told || !this.isCold() || !this.account || this.account.why !== 'inuse') return false;
            this.told = true;
            return true;
        },
        /** السيرفر لا يرد على هذا الجهاز بأي طلب، أو لا إنترنت: لا فائدة من انتظار بقية المهلات. */
        cutOff() { return this.noAnswers >= 2; },
        /** الانتظار لن يفيد: الاشتراك انتهى أو أُوقف، أو هو سليم ولا جهاز يستعمله ومع ذلك يُرفض. */
        hopeless(count) {
            if (count >= 2 && mzGuard.blocked(firstUrl)) return true;
            if (itemRetried && count >= 4) return true;
            const why = this.account && this.account.why;
            if (why === 'ok') return this.isCold() && count >= 3;
            return ['expired', 'disabled', 'wrong', 'blocked'].includes(why);
        }
    };
    const stats = (what, arg) => { try { if (window.MizoStreamStats) window.MizoStreamStats[what](arg); } catch (e) { } };
    const say = (ar, en, kind, ms) => { if (typeof showToast === 'function') showToast(mzL(ar, en), kind || 'info', ms || 3500); };

    // =====================================================================
    // الاستشفاء بعد الانقطاع: نفس قواعد مشغل أندرويد ومهله (PlayerActivity)
    // =====================================================================
    const REC_FAST = [3000, 6000, 12000, 20000];       // محاولات متباعدة بعد الانقطاع
    const REC_SLOW = 30000;                            // ثم كل نصف دقيقة
    const REC_GIVE_UP = 10 * 60 * 1000;                // حتى عشر دقائق من لحظة الانقطاع
    const LIVE_END = [1500, 3000, 6000, 12000, 20000]; // السيرفر أنهى البث: يعود عادةً خلال ثوانٍ
    const rec = {
        played: false,   // تقدّمت الصورة فعلاً مرة على الأقل
        lastT: -1, steadyAt: 0, grewAt: 0, mark: 0, stallAt: 0,
        lossAt: 0, tries: 0, ends: 0, fixes: [], broken: 0, noReply: 0,
        timer: null, again: null, gaveUp: '', lastCode: 0, told: false, held: false,
        tsLost: null, clip: false, secondTry: '', format: false, probing: false, spun: false, at: 0, open: 0, codecs: {},
        gotData: false,  // وصلت بيانات من السيرفر، ولو لم تظهر الصورة بعد
        silent: 0,       // ثوانٍ من الفتح بلا أي بيانات
        wantPlay: true   // المشاهد يريد التشغيل: يتغير بضغطته هو، لا بما يفعله المتصفح أثناء إعادة الفتح
    };

    function dropTimers() {
        if (rec.timer) clearTimeout(rec.timer);
        rec.timer = null;
        rec.again = null;
    }

    function later(wait, again) {
        dropTimers();
        rec.again = again;
        rec.timer = setTimeout(runAgain, wait);
    }

    function runAgain() {
        const again = rec.again;
        dropTimers();
        if (!alive() || rec.gaveUp || !again) return;
        // الجهاز بلا إنترنت: لا فائدة من الطلب الآن. حدث «عاد الإنترنت» يوقظنا فوراً، وهذا احتياط
        if (navigator.onLine === false) { reconnectLater('net', again); return; }
        try { again(); } catch (e) { console.error('[Recovery]', e); }
    }

    /** الصورة تتقدم فعلاً. عشر ثوانٍ ثابتة ووصول بيانات جديدة = انتهى الانقطاع، والقادم له محاولاته كاملة. */
    function advanced() {
        const now = Date.now();
        if (!rec.played && !localFileUrl) mzGuard.streamOk(firstUrl);
        if (!rec.played && forLive && window.MizoWatchMode) window.MizoWatchMode.tsVerdict(true);
        rec.played = true;
        rec.stallAt = 0;
        if (!localFileUrl) mzGuard.streaming(firstUrl);
        if (rec.spun) spin(false);
        if (!rec.steadyAt) rec.steadyAt = now;
        if (now - rec.steadyAt > 10000 && !rec.timer && !rec.tsLost && rec.grewAt > rec.mark) {
            rec.lossAt = 0; rec.tries = 0; rec.broken = 0; rec.noReply = 0; rec.told = false; busyRetries = 0;
        }
        if (now - rec.steadyAt > 60000) rec.ends = 0;
    }

    /**
     * انقطع الاتصال (net) أو تعطّل البث في السيرفر (srv): نعيد من الموضع نفسه بمهل متزايدة. بعد المحاولات
     * السريعة نكمل بهدوء لمحتوى كان يعمل فقط، ثم تظهر شاشة واضحة. since = متى توقفت البيانات (المشاهد كان
     * يكمل من المخزون)، فيُحسب ما مضى من المهلة.
     */
    function reconnectLater(kind, again, since) {
        if (!alive() || rec.gaveUp) return;
        const now = Date.now();
        rec.mark = now;
        rec.steadyAt = 0;
        if (!rec.lossAt) rec.lossAt = since || now;
        const fast = rec.tries < REC_FAST.length;
        if (!rec.played) doctor.ask();
        // محتوى لم يفتح أصلاً: يُفحص سببه بعد محاولات قليلة، بدل دقائق أمام علامة التحميل
        if (rec.played ? !fast && now - rec.lossAt > REC_GIVE_UP : rec.tries >= 3 || now - rec.lossAt > 20000 || doctor.cutOff()) {
            playFailed(kind === 'net' ? 'net' : forLive ? 'stopped' : 'server', rec.lastCode);
            return;
        }
        const wait = fast ? REC_FAST[rec.tries] : REC_SLOW;
        rec.tries++;
        if (fast) stats('reconnect');
        if (rec.tries === 1 && !rec.told) {
            if (kind === 'net') say('انقطع الاتصال، جاري إعادة الاتصال تلقائياً...', 'Connection lost, reconnecting automatically...');
            else say('توقف البث من السيرفر، جاري إعادة تشغيله تلقائيًا...', 'The server stopped the stream, restarting it automatically...');
        } else if (rec.tries === REC_FAST.length + 1) {
            if (kind === 'net') say('ما زال الإنترنت منقطعًا — يكمل المشغل وحده فور عودته', 'The internet is still down — the player continues by itself when it is back', 'warning', 6000);
            else say('ما زال البث متوقفًا من السيرفر — نواصل المحاولة', 'The server has not restarted the stream yet — still trying', 'warning', 6000);
        }
        spin(true);
        later(Math.max(300, wait - (since ? now - since : 0)), again);
    }

    /**
     * رفض «مشغول»: السيرفر ما زال يحسب اتصالاً سابقاً. مهل قصيرة محدودة (21 ثانية إجمالاً) ثم شاشة واضحة.
     * code = 0: القناة لم تبدأ بعد من السيرفر (قائمة بث فارغة).
     */
    function busyLater(code, again) {
        if (!alive() || rec.gaveUp) return;
        rec.lastCode = code;
        doctor.refused(busyRetries + 1, code);
        if (mzRefusal(code) && doctor.hopeless(busyRetries + 1)) { playFailed('busy', code); return; }
        if (busyRetries >= MIZO_BUSY_DELAYS.length) {
            // قناة لم تبدأ: الصيغة الثانية آخر محاولة (سيرفر يمنع m3u8 لهذا الحساب)، إلا عند تجاوز حد الطلبات
            if (forLive && !rec.played && code !== 429 && currentTryIndex < urlQueue.length - 1) advanceToNextUrl();
            else playFailed(!code ? 'missing' : code >= 500 && code < 600 ? 'server' : 'busy', code);
            return;
        }
        rec.mark = Date.now();
        rec.steadyAt = 0;
        const wait = MIZO_BUSY_DELAYS[busyRetries++];
        // أول انتظار صامت: يكفي غالباً بعد تبديل القناة أو الحلقة
        if (code) sayRefused(code);
        else if (busyRetries === 2) say('لم تبدأ القناة من السيرفر بعد، جاري إعادة المحاولة...', 'The server has not started this channel yet, trying again...');
        spin(true);
        later(wait, again);
    }

    function sayRefused(code) {
        if (busyRetries >= 2 && doctor.sayInUse()) { say('اشتراكك مفتوح على جهاز آخر، ننتظر إغلاقه...', 'Your subscription is open on another device, waiting for it to close...'); return; }
        if (busyRetries !== 2) return;
        if (code >= 500 && code < 600) say('في السيرفر عطل مؤقت (' + code + ')، نعيد المحاولة تلقائيًا...', 'Temporary server problem (' + code + '), trying again automatically...');
        else say('لم يقبل السيرفر التشغيل بعد، نعيد المحاولة تلقائيًا...', 'The server has not accepted playback yet, trying again automatically...');
    }

    /** خطأ شبكة في قناة: السبب من رمز السيرفر (0 = لا رد). */
    function liveNetError(code, again, since) {
        if (!alive() || rec.gaveUp) return;
        rec.lastCode = code;
        if (mizoIsBusyStatus(code) && (mzRefusal(code) || !rec.played)) { busyLater(code, again); return; }
        if (rec.played || !code) { reconnectLater(code ? 'srv' : 'net', again, since); return; }
        triggerFallback();   // 404 وما شابهه قبل أن تبدأ: نجرّب الصيغة الثانية
    }

    /** السيرفر أنهى البث وقناة كانت تعمل: نعيد فتحها وحدنا (كانت تقف على آخر صورة إلى الأبد). */
    function liveEnded() {
        if (!alive() || rec.gaveUp || rec.timer || rec.tsLost) return;
        if (rec.ends >= 10) { playFailed('stopped'); return; }
        const wait = LIVE_END[Math.min(rec.ends, LIVE_END.length - 1)];
        rec.ends++;
        rec.mark = Date.now();
        rec.steadyAt = 0;
        if (rec.ends === 1) say('توقف البث من السيرفر، جاري إعادة تشغيله تلقائيًا...', 'The server stopped the stream, restarting it automatically...');
        else if (rec.ends === 5) say('ما زال البث متوقفًا من السيرفر — نواصل المحاولة', 'The server has not restarted the stream yet — still trying', 'warning', 6000);
        spin(true, true);
        later(wait, reopenHere);
    }

    /** خطأ في فك صورة القناة أو صوتها: إصلاح في المكان نفسه (3 مرات في الدقيقة)، ثم نفتحها من جديد. */
    function liveMediaFix() {
        if (!alive() || rec.gaveUp) return;
        const now = Date.now();
        rec.fixes = rec.fixes.filter(x => now - x < 60000);
        if (rec.fixes.length && now - rec.fixes[rec.fixes.length - 1] < 1000) return; // الخطأ نفسه يصل من مكانين
        const hls = window.hlsInstance;
        if (hls && rec.fixes.length < 3) {
            rec.fixes.push(now);
            const el = hls.media;
            console.warn('[HLS] media fix #' + rec.fixes.length);
            try {
                if (rec.fixes.length === 3) hls.swapAudioCodec();
                hls.recoverMediaError();
                if (rec.wantPlay && el) { const pr = el.play(); if (pr && pr.catch) pr.catch(() => { }); }
            } catch (e) { }
            return;
        }
        rec.fixes = [];
        if (rec.played) { reconnectLater('srv', reopenHere); return; }
        rec.format = true;
        triggerFallback();
    }

    /** علامة التحميل فوق الصورة أثناء الانتظار (آخر صورة تبقى ظاهرة)، إلا والصورة ما زالت تتقدم من المخزون. */
    function spin(on, frozen) {
        if (on && !frozen && rec.played && !rec.stallAt) return;
        rec.spun = on;
        try { if (window.vjsPlayer) window.vjsPlayer[on ? 'addClass' : 'removeClass']('vjs-waiting'); } catch (e) { }
    }

    /** يفتح الرابط الحالي بمشغل جديد (قناة توقفت، أو ملف لم يبدأ). */
    function reopenHere() {
        if (alive() && !rec.gaveUp) initSelectedPlayer(urlQueue[currentTryIndex]);
    }

    window.mzRecovery = {
        offline() {
            if (!alive() || localFileUrl || rec.gaveUp) return;
            // الصورة تكمل من المخزون الموجود في الجهاز، ولا نرسل أي طلب حتى يعود الإنترنت
            if (window.hlsInstance) {
                rec.held = true;
                try { window.hlsInstance.stopLoad(); } catch (e) { }
            }
            rec.told = true;
            say('انقطع الإنترنت — يكمل المشغل وحده فور عودته', 'The internet is down — the player continues by itself when it is back', 'warning', 5000);
        },
        online() {
            if (!alive() || localFileUrl) return;
            if (rec.gaveUp) {
                // المشكلة كانت من الشبكة: بعد إعادة تشغيل الراوتر قد يقبلنا السيرفر، فالعنوان أمامه جديد
                if (['net', 'offline', 'unreach', 'blocked', 'vpn', 'exit'].includes(rec.gaveUp)) setTimeout(() => { if (alive() && !vpnBusy) playAgain(); }, 800);
                return;
            }
            rec.tries = Math.min(rec.tries, 1); // عاد الإنترنت: المحاولات السريعة من جديد
            if (rec.timer) {
                clearTimeout(rec.timer);
                rec.timer = setTimeout(runAgain, 800);
            } else if (rec.held) {
                const hls = window.hlsInstance;
                setTimeout(() => {
                    if (alive() && hls && window.hlsInstance === hls && !rec.timer && navigator.onLine !== false) hlsLoad(hls);
                }, 2500);
            }
            rec.held = false;
        }
    };

    /** startLoad يكمل من الموضع نفسه، لكنه لا يعيد طلب قائمة القناة إن لم تصل أصلاً (كانت الشاشة تبقى سوداء
        إلى الأبد بعد رفض واحد عند الفتح)، فنطلبها من جديد. */
    function hlsLoad(hls) {
        try {
            if (hls.levels && hls.levels.length) hls.startLoad();
            else hls.loadSource(urlQueue[currentTryIndex]);
        } catch (e) { console.warn('[HLS] reload', e); }
    }

    /**
     * شاشة التعذر: السبب الحقيقي وما يفعله العميل. كانت تقول دائماً «تعذر تشغيل هذا المقطع داخل المشغل المدمج»
     * أو «السيرفر مشغول» مهما كان السبب. r = null: أثناء الفحص (ثانية أو اثنتان)، والأزرار تعمل من الآن.
     */
    function showFail(r) {
        const host = document.getElementById(isFullscreenModal ? 'fullscreenVideoContainer' : 'liveVideoContainer');
        if (!host) return;
        const [icon, title, text] = r ? mzWhyText(r, type)
            : ['fa-spinner fa-spin', mzL('تعذر التشغيل', 'Playback failed'), mzL('نتحقق من السبب…', 'Checking the reason…')];
        const why = r ? r.why : '';
        const q = window.mizoQueue;
        const hasNext = type === 'series' ? q && q.kind !== 'live' && q.index + 1 < q.items.length
            : forLive && q && q.kind === 'live' && q.items.length > 1;
        const contact = why === 'expired' ? 'renew' : why === 'disabled' || why === 'wrong' ? 'contact' : '';
        // السيرفر لا يفتح على هذه الشبكة: تشغيل VPN من هنا. والسبب من طريق VPN: دولة أخرى أو إيقافه، ولا شيء يُبلَّغ عنه
        const V = window.MizoVpn, through = !!(r && r.exit && V && V.on());
        const vpn = through ? (V.others() ? 'other' : 'off') : V && V.available() && !V.on() && (why === 'blocked' || why === 'unreach') ? 'on' : '';
        const canReport = r && !contact && !through && !['offline', 'inuse', 'vpn', 'local'].includes(why);
        const button = (act, ic, label, main) => `<button type="button" class="mz-pf-btn${main ? ' is-main' : ''}" data-do="${act}"><i class="fas ${ic}"></i> ${label}</button>`;
        const focused = host.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.do : '';
        host.innerHTML = `<div class="mz-play-fail" role="alert" dir="${mzEn() ? 'ltr' : 'rtl'}">
            <div class="mz-pf-icon"><i class="fas ${icon}"></i></div>
            <h3>${title}</h3>
            <div class="mz-pf-name">${mzEsc(name || '')}</div>
            <p>${text}</p>
            <div class="mz-pf-actions">
                ${contact ? button(contact, 'fa-headset', contact === 'renew' ? mzL('تجديد الاشتراك', 'Renew subscription') : mzL('تواصل معنا', 'Contact us'), true) : ''}
                ${vpn ? button('vpn', vpn === 'off' ? 'fa-power-off' : 'fa-shield-halved', vpn === 'on' ? mzL('شغّل VPN', 'Turn on VPN') : vpn === 'other' ? mzL('جرّب دولة أخرى', 'Try another country') : mzL('إيقاف VPN', 'Turn off VPN'), true) : ''}
                ${button('again', 'fa-rotate-right', mzL('إعادة المحاولة', 'Try again'), !contact && !vpn)}
                ${hasNext ? button('next', 'fa-forward-step', forLive ? mzL('القناة التالية', 'Next channel') : mzL('الحلقة التالية', 'Next episode')) : ''}
                ${vpn === 'other' ? button('vpnoff', 'fa-power-off', mzL('إيقاف VPN', 'Turn off VPN')) : ''}
                ${why === 'format' ? button('vlc', 'fa-up-right-from-square', mzL('تشغيل في VLC', 'Play in VLC')) : ''}
                ${canReport ? button('report', 'fa-triangle-exclamation', mzL('أبلغنا بالمشكلة', 'Report the problem')) : ''}
                ${button('close', 'fa-xmark', mzL('إغلاق', 'Close'))}
            </div>
            ${r ? `<div class="mz-pf-code">${mzWhyMark(r)}</div>` : ''}
        </div>`;
        const box = host.firstElementChild;
        const actions = {
            again: playAgain,
            vpn: () => failVpn(vpn, r),
            vpnoff: () => failVpn('off', r),
            next: () => mizoPlayAdjacent(1),
            vlc: launchExternalPlayer,
            close: () => { if (isFullscreenModal) closeFullscreenPlayer(); else toggleLivePlayerFullscreen(false); },
            renew: () => mzContactUs(true, mzServerName(), state.username),
            contact: () => mzContactUs(false, mzServerName(), state.username),
            // يفتح «رأيك يهمنا» والاسم والنوع والسبب جاهزة
            report: () => {
                const net = why === 'blocked' || why === 'unreach';
                if (window.MizoFeedback) window.MizoFeedback.open({
                    category: 'stream',
                    contentType: forLive ? 'live' : (type === 'series' ? 'series' : 'movie'),
                    contentName: name || '',
                    issue: net ? 'السيرفر يرفض شبكتي' : 'لا تفتح',
                    note: r && r.isp ? mzL('شركة الإنترنت: ', 'Internet company: ') + r.isp : ''
                });
            }
        };
        box.addEventListener('click', (e) => {
            const b = e.target.closest('[data-do]');
            if (!b) return;
            e.stopPropagation();
            actions[b.dataset.do]();
        });
        box.addEventListener('dblclick', (e) => e.stopPropagation());
        // الفيلم وملء الشاشة: التركيز على الزر الأول (كيبورد وريموت). المشغل المصغّر لا يخطف التركيز من القائمة
        const main = (focused && box.querySelector(`[data-do="${focused}"]`)) || box.querySelector('.is-main');
        const wrap = document.getElementById('livePlayerWrapper');
        if (focused || isFullscreenModal || (wrap && wrap.classList.contains('live-fullscreen-mode'))) {
            if (window.__mizoKeyboardNav && typeof window.mzTvFocus === 'function') window.mzTvFocus(main);
            else { try { main.focus({ preventScroll: true }); } catch (e) { } }
        }
    }

    /** VPN من شاشة التعذر نفسها: يُشغَّل أو تُبدَّل الدولة، ثم يبدأ التشغيل وحده. */
    let vpnBusy = false;
    async function failVpn(what, r) {
        const V = window.MizoVpn;
        if (vpnBusy) return;
        vpnBusy = true;
        const host = document.getElementById(isFullscreenModal ? 'fullscreenVideoContainer' : 'liveVideoContainer');
        const box = host && host.querySelector('.mz-play-fail');
        if (box) {
            box.querySelector('.mz-pf-icon').innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
            box.querySelector('h3').textContent = what === 'off' ? mzL('جارٍ إيقاف VPN', 'Turning the VPN off') : mzL('جارٍ تشغيل VPN', 'Starting the VPN');
            box.querySelector('p').textContent = mzL('لحظات من فضلك…', 'One moment please…');
            box.querySelectorAll('.mz-pf-btn:not([data-do="close"]), .mz-pf-code').forEach((b) => b.remove());
            const x = box.querySelector('.mz-pf-btn');
            if (x && x.getClientRects().length) x.focus({ preventScroll: true });
        }
        if (what === 'off') {
            await V.off();
            vpnBusy = false;
            if (alive()) playAgain();
            return;
        }
        const stop = V.watch(step);
        (what === 'other' ? V.another() : V.connect()).then(step);
        function step() {
            if (!vpnBusy) return;
            if (alive() && V.state() === 'connecting') {
                const p = box && box.querySelector('p');
                if (p) p.textContent = V.step();
                return;
            }
            vpnBusy = false;
            stop();
            if (!alive()) return;
            if (V.state() === 'on' && V.accepted()) { playAgain(); return; }
            // اتصل والسيرفر لا يرد عبره، أو لم يتصل: السبب السابق ومعه ما حدث الآن
            const now = V.on() ? { why: 'unreach', code: 0, exit: V.where(), isp: 'VPN ' + V.country() } : r;
            showFail(now);
            const p = host.querySelector('.mz-play-fail p');
            if (p && V.note()) p.textContent = V.note();
            watchFail(now);
        }
    }

    /**
     * تعذر التشغيل نهائياً: تُغلق كل الاتصالات وتظهر شاشة التعذر فوراً، ثم السبب الحقيقي بعد الفحص.
     * reason: ‏net وbusy وserver وmissing وfile يُفحص سببها، وstopped وlocal وformat يعرفها المشغل نفسه.
     */
    function playFailed(reason, code) {
        if (!alive() || rec.gaveUp) return;
        rec.gaveUp = reason;
        code = code || 0;
        dropTimers();
        if (fallbackTimer && fallbackTimer !== -1) clearTimeout(fallbackTimer);
        fallbackTimer = -1;
        console.error('[Player] failed: ' + reason + (code ? ' ' + code : ''));
        if (forLive && !rec.played && window.MizoWatchMode) window.MizoWatchMode.tsVerdict(false);
        if (!localFileUrl && navigator.onLine !== false) stats('failed', reason);
        if (typeof mzCancelNextCountdown === 'function') mzCancelNextCountdown();
        if (window.hlsInstance) {
            try { window.hlsInstance.destroy(); } catch (e) { }
            window.hlsInstance = null;
        }
        mizoReleaseVideos();
        if (window.vjsPlayer) {
            try { window.vjsPlayer.dispose(); } catch (e) { }
            window.vjsPlayer = null;
        }
        hideLiveChannelLoading();
        // التنزيل المؤجل يكمل ما دام لا بث يعمل، لكن بعد الفحص: وإلا حسبه السيرفر جهازاً آخر يستعمل الاشتراك
        const settled = () => { if (window.MizoDL && !localFileUrl) window.MizoDL.afterStream(); };

        // قناة قالت مكتبة البث إن صيغتها غير مدعومة قبل أن تفتح: قد تكون صفحة منع لا بثاً، فتُفحص أيضاً
        const guess = reason === 'format' && forLive && !rec.played;
        if (['stopped', 'local', 'format'].includes(reason) && !guess) {
            settled();
            showFail({ why: reason, code: code });
            return;
        }
        showFail(null);
        doctor.isCold();
        mzDiagnose({
            type, id, url: firstUrl, host: hostUrl, user: state.username, pass: state.password, code: guess ? 0 : code,
            badFile: guess || reason === 'file', cold: doctor.isCold(), account: doctor.account, accountAt: doctor.at, alive
        }).then((r) => {
            if (!alive()) return; // أُغلق المشغل أو بدأ تشغيل آخر
            if (r.why === 'moved') { playAgain(); return; }
            if (guess && r.why === 'file') r.why = 'format';
            if (r.othersOpen && !itemRetried && code !== 404 && code !== 410) {
                // بقية المحتوى يفتح: الرفض كان عابراً على الأغلب، فمحاولة أخيرة وحدنا بعد مهلة إغلاق اتصال الفحص
                setTimeout(() => { if (alive()) { mzRetriedItem = itemKey; playAgain(); } }, 1500);
                return;
            }
            console.error('[Player] why: ' + r.why + (r.code ? ' ' + r.code : ''));
            rec.gaveUp = r.why;
            stats('reason', r);
            settled();
            showFail(r);
            watchFail(r);
        });
    }

    /** المشكلة من الشبكة: نراقب عودة الإنترنت أو الانتقال إلى شبكة أخرى ونكمل وحدنا. لا طلب لسيرفر الاشتراك هنا. */
    function watchFail(r) {
        if (!['offline', 'unreach', 'blocked', 'vpn', 'exit'].includes(r.why)) return;
        let net = '', turn = 0;
        mzGuard.network().then((x) => { net = x; });
        const timer = setInterval(async () => {
            if (!alive()) { clearInterval(timer); return; }
            if (vpnBusy) { clearInterval(timer); return; } // المحاولة نفسها تكمل التشغيل أو تعيد المراقبة
            let go = false;
            if (r.why === 'offline') go = ++turn % 2 === 0 && await mzInternet();
            else { const now = await mzGuard.network(); go = !!net && !!now && now !== net; }
            if (!go || !alive() || vpnBusy) return;
            clearInterval(timer);
            playAgain();
        }, 5000);
    }

    function showLiveChannelLoading(channelName) {
        const overlay = document.getElementById('liveChannelLoadingOverlay');
        if (overlay) {
            const titleEl = document.getElementById('liveLoadingChannelTitle');
            if (titleEl && channelName) {
                titleEl.innerText = `جاري تشغيل ${channelName}...`;
            }
            overlay.classList.remove('hidden');
        }
    }

    function hideLiveChannelLoading() {
        const overlay = document.getElementById('liveChannelLoadingOverlay');
        // تُستدعى مع كل حركة للفيديو: الكتابة المكررة توقظ مراقبي الصفحة بلا داعٍ
        if (overlay && !overlay.classList.contains('hidden')) overlay.classList.add('hidden');
    }

    // دالة تهيئة المشغل المختار
    function initSelectedPlayer(streamUrl) {
        // تنظيف المشغل القديم وإغلاق اتصاله بالسيرفر قبل فتح المحاولة التالية
        if (window.hlsInstance) {
            try { window.hlsInstance.stopLoad(); } catch (e) { }
        }
        mizoReleaseVideos();
        if (window.vjsPlayer) {
            try {
                window.vjsPlayer.dispose();
            } catch (e) { }
            window.vjsPlayer = null;
        }
        if (window.hlsInstance) {
            try {
                window.hlsInstance.destroy();
            } catch (e) { }
            window.hlsInstance = null;
        }

        if (type === 'live') {
            showLiveChannelLoading(name);
        }

        const parent = isFullscreenModal ? document.getElementById('fullscreenVideoContainer') : (document.getElementById('liveVideoContainer') || document.getElementById('livePlayerWrapper'));
        if (parent) {
            parent.innerHTML = `<video id="${containerSelector}" class="video-js vjs-default-skin" controls preload="auto" playsinline webkit-playsinline style="width:100%;height:100%;"></video>`;
        }

        patchVideoJsTech();

        const playUrl = streamUrl;
        const sLower = streamUrl.toLowerCase();
        // HLS مخصص فقط للبث المباشر أو ملفات m3u8 الحقيقية، وليس لملفات الأفلام والمسلسلات الثابتة
        const isHlsStream = (sLower.includes('.m3u8') || type === 'live') && !sLower.includes('.mp4') && !sLower.includes('.mkv');

        // تحديد نوع الملف بدقة مع إعطاء مرونة لفك ترميز MKV و MP4
        let mimeType = 'video/mp4';
        if (sLower.includes('.m3u8')) {
            mimeType = 'application/x-mpegURL';
        } else if (sLower.includes('.ts')) {
            mimeType = 'video/mp2t';
        } else if (sLower.includes('.webm')) {
            mimeType = 'video/webm';
        } else {
            mimeType = 'video/mp4';
        }

        const progressKey = mzProgressKey(type, id);
        let isSeeking = false;
        let seekTargetTime = 0;
        let seekRetried = false;
        // آخر موضع مشاهدة حقيقي (لا أثناء التقديم): منه يكمل المشغل بعد انقطاع الإنترنت
        let lastStableTime = 0;
        let lastProgressSaveTime = 0;
        rec.lastT = -1;
        rec.tsLost = null;
        rec.clip = false;
        const saveSpot = (at, dur) => mzSaveProgress(type, id, at, dur);
        // الفيلم يُفتح من موضعه مباشرة (‎#t=‎): لا يظهر أوله ولا يُحمَّل ثم يُترك، كما كان مع كل استكمال وكل انقطاع
        const srcAt = (url, at) => (at > 1 ? url + '#t=' + at.toFixed(1) : url);
        const vodUrl = () => (window.MizoWatchMode && window.MizoWatchMode.vodSrc ? window.MizoWatchMode.vodSrc(playUrl) : playUrl);
        let startAt = 0;
        if (!forLive) {
            const saved = rec.at || parseFloat(localStorage.getItem(progressKey) || '0');
            if (saved > 1) startAt = saved;
        }

        try {
            window.vjsPlayer = videojs(containerSelector, {
                controls: true,
                autoplay: true,
                preload: 'auto',
                controlBar: {
                    pictureInPictureToggle: false,
                    playbackRateMenuButton: false,
                    skipButtons: (type === 'live') ? false : {
                        forward: 10,
                        backward: 10
                    },
                    progressControl: (type !== 'live'),
                    remainingTimeDisplay: false,
                    currentTimeDisplay: (type !== 'live'),
                    timeDivider: (type !== 'live'),
                    durationDisplay: (type !== 'live'),
                    liveDisplay: (type === 'live')
                },
                // النقر المزدوج على القناة = ملء الشاشة من player.html، وطلب المكتبة ملء الشاشة من المتصفح مرفوض في البرنامج
                userActions: { doubleClick: false },
                html5: {
                    nativeAudioTracks: false,
                    nativeVideoTracks: false,
                    vhs: {
                        overrideNative: !isSafari,
                        handlePartialData: true
                    }
                }
            });

            const player = window.vjsPlayer;
            const mine = () => alive() && window.vjsPlayer === player && !rec.gaveUp;

            player.on('ended', () => {
                if (!mine()) return;
                if (forLive) { liveEnded(); return; }
                if (rec.clip) return;
                mzSaveProgress(type, id, player.duration() || player.currentTime(), player.duration());
                if (type === 'series' && !fallbackTimer) mzOnEpisodeEnded(); // عدّاد للحلقة التالية (مثل أندرويد)
            });
            // autoplay للفتح الأول فقط: بعده كان يشغّل الفيديو وحده بعد إعادة الاتصال ولو أوقفه المشاهد بنفسه
            player.one('playing', () => { try { player.autoplay(false); } catch (e) { } });
            player.on('timeupdate', () => {
                if (!mine()) return;
                const t = player.currentTime();
                if (rec.lastT >= 0 && t > rec.lastT && t - rec.lastT < 5 && !player.paused() && !player.seeking()) {
                    if (forLive) hideLiveChannelLoading();
                    advanced();
                }
                rec.lastT = t;
            });
            player.on('waiting', () => { rec.steadyAt = 0; if (!rec.stallAt) rec.stallAt = Date.now(); });
            // المتصفح يوقف الفيديو وحده بعد الخطأ مباشرة (قبل إعادة الاتصال): ليس إيقافاً من المشاهد
            player.on('pause', () => { if (!player.ended() && !(videoTag && videoTag.error)) rec.wantPlay = false; });
            // ضغطة «تشغيل» بعد إيقاف أثناء انتظار إعادة الاتصال = أعد المحاولة الآن
            player.on('play', () => {
                const pressed = !rec.wantPlay;
                rec.wantPlay = true;
                if (!pressed || !mine() || !rec.timer) return;
                clearTimeout(rec.timer);
                rec.timer = null;
                runAgain();
            });

            const videoTag = (player.tech({ IWillNotUseThisInPlugins: true }) || {}).el_ || player.el().querySelector('video');
            const isTsLive = forLive && /\.ts(\?|$)/i.test(streamUrl) && mizoTsSupported();
            if (isTsLive) {
                /*
                 * البث المتواصل (.ts) عبر mpegts.js: اتصال واحد مفتوح والسيرفر يبعث البث كأنه نهر، والاحتياطي
                 * يتخزن في الجهاز (يقدر يوصل دقيقتين، عكس m3u8 اللي السيرفر يمسح قطعه بعد نص دقيقة). ما فيش
                 * لحاق بالمباشر: المشغل يكمل من وين وقف، وهذا المطلوب في وضع الإنترنت الضعيف.
                 */
                const tsp = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: playUrl }, {
                    enableWorker: false, // نفس الصفحة (بلا عامل خلفي): أبسط وأضمن مع كل إعدادات البرنامج
                    enableStashBuffer: true,
                    stashInitialSize: 384 * 1024,
                    liveBufferLatencyChasing: false,
                    liveSync: false,
                    lazyLoad: false,
                    autoCleanupSourceBuffer: true,
                    autoCleanupMaxBackwardDuration: 40,
                    autoCleanupMinBackwardDuration: 20
                });
                window.mpegtsInstance = tsp;
                if (videoTag) tsp.attachMediaElement(videoTag);
                tsp.load();
                let tsPlayed = false;
                if (videoTag) videoTag.addEventListener('playing', () => { tsPlayed = true; });
                const tsMine = () => mine() && window.mpegtsInstance === tsp;
                const tsAhead = () => {
                    try {
                        const t = videoTag.currentTime, b = videoTag.buffered;
                        for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.3 && b.end(i) >= t) return b.end(i) - t;
                    } catch (e) { }
                    return 0;
                };
                const tsAgain = () => {
                    if (!tsMine()) return;
                    try {
                        tsp.unload();
                        tsp.load();
                        if (rec.wantPlay) { const pr = tsp.play(); if (pr && pr.catch) pr.catch(() => { }); }
                    } catch (e) { reopenHere(); }
                };
                // السيرفر لا يقبل .ts لهذا الحساب: الوضع الضعيف يكمل بـ m3u8. انقطاع الإنترنت ليس رفضاً، وكان
                // يُحسب كذلك فيخسر المشترك الوضع الضعيف وهو أحوج ما يكون إليه
                const tsRefused = () => {
                    if (window.MizoWatchMode) window.MizoWatchMode.markTsRefused();
                    triggerFallback();
                };
                // اشتغل ثم انقطع: نكمل من المخزون الموجود في الجهاز، ونعيد الاتصال حين يقترب من النفاد (إعادة
                // الاتصال تمسح المخزون وتبدأ من الآن). ولا نعيده ما دام المشاهد موقفاً القناة بنفسه
                const tsCut = (code) => {
                    if (!tsMine() || rec.tsLost) return;
                    const lost = rec.tsLost = { at: Date.now(), code: code };
                    rec.mark = lost.at;
                    try { if (window.MizoWatchMode && window.MizoWatchMode.releaseHold) window.MizoWatchMode.releaseHold(); } catch (e) { }
                    if (tsp._mzTimer) clearInterval(tsp._mzTimer);
                    tsp._mzTimer = setInterval(() => {
                        if (!tsMine() || rec.tsLost !== lost) { clearInterval(tsp._mzTimer); return; }
                        if (!rec.wantPlay || tsAhead() > 3) return;
                        clearInterval(tsp._mzTimer);
                        tsp._mzTimer = null;
                        rec.tsLost = null;
                        if (lost.code === -1) reconnectLater('srv', tsAgain, lost.at);
                        else liveNetError(lost.code, tsAgain, lost.at);
                    }, 500);
                };
                tsp.on(mpegts.Events.ERROR, function (etype, detail, info) {
                    if (!tsMine()) return;
                    const code = detail === 'HttpStatusCodeInvalid' ? Number(info && info.code) || 0 : 0;
                    const badFormat = etype === mpegts.ErrorTypes.MEDIA_ERROR;
                    console.warn('[TS] error', etype, detail, code);
                    if (tsPlayed) {
                        if (badFormat) reconnectLater('srv', reopenHere);
                        else tsCut(code);
                        return;
                    }
                    if (badFormat) rec.format = true;
                    rec.lastCode = code;
                    // الحساب نفسه مرفوض، أو السيرفر يرفض الشبكة كلها: الصيغة الأخرى لن تفيد
                    if (!doctor.hopeless(busyRetries + 1) && (badFormat || (code && !mizoIsBusyStatus(code)) || (code && busyRetries >= 2))) tsRefused();
                    else liveNetError(code, tsAgain);
                });
                tsp.on(mpegts.Events.LOADING_COMPLETE, function () {
                    if (!tsMine()) return;
                    console.warn('[TS] the server closed the stream');
                    if (tsPlayed) { tsCut(-1); return; }
                    // أغلقه قبل أن تظهر الصورة: مهلة قصيرة لما وصل، ثم الصيغة الثانية
                    setTimeout(() => { if (tsMine()) { if (tsPlayed) tsCut(-1); else tsRefused(); } }, 3000);
                });
                tsp.on(mpegts.Events.MEDIA_INFO, (m) => { if (m) rec.codecs = { video: m.videoCodec, audio: m.audioCodec }; });
            } else if (isHlsStream && typeof Hls !== 'undefined' && Hls.isSupported()) {
                const hls = window.hlsInstance = new Hls(Object.assign({
                    enableWorker: true,
                    lowLatencyMode: false, // تعطيل نمط lowLatency لمنع تسريع/تبطيء الفيديو والتشويش البصري على سيرفرات IPTV
                    backBufferLength: 15,
                    maxBufferLength: 30, // تخزين مسبق مستقر (20-30 ثانية) لمنع أي تقطيع لحظي
                    maxMaxBufferLength: 60,
                    maxBufferSize: 60 * 1000 * 1000,
                    liveSyncDurationCount: 3, // التزامن مع 3 إلى 4 قطع بث لتفادي فجوات البث والتقطيع
                    liveMaxLatencyDurationCount: 6,
                    startFragPrefetch: true,
                    maxLoadingDelay: 4,
                    highBufferWatchdogPeriod: 2,
                    nudgeOffset: 0.1,
                    nudgeMaxRetry: 5,
                    maxBufferHole: 0.5,
                    fragLoadingTimeOut: 20000,
                    manifestLoadingTimeOut: 15000,
                    levelLoadingTimeOut: 15000
                }, window.MizoWatchMode ? window.MizoWatchMode.hlsOverrides() : {}));

                hls.loadSource(playUrl);
                if (videoTag) hls.attachMedia(videoTag);
                // hls.js يعيد وصل الفيديو وحده بعد بعض الأخطاء، والمتصفح يوقفه عندها: يكمل ما لم يوقفه المشاهد
                hls.on(Hls.Events.MEDIA_ATTACHED, () => {
                    if (mine() && rec.played && rec.wantPlay && videoTag) { const pr = videoTag.play(); if (pr && pr.catch) pr.catch(() => { }); }
                });

                const again = () => { if (window.hlsInstance === hls) hlsLoad(hls); };
                hls.on(Hls.Events.BUFFER_CODECS, (event, d) => {
                    const c = (x) => (x && (x.levelCodec || x.codec)) || '';
                    if (d) rec.codecs = { video: c(d.video) || c(d.audiovideo) || rec.codecs.video, audio: c(d.audio) || rec.codecs.audio };
                });
                hls.on(Hls.Events.ERROR, function (event, data) {
                    if (!mine() || window.hlsInstance !== hls) return;
                    if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
                        console.warn("[HLS] Buffer Stalled, nudging video smoothly...");
                        if (videoTag && !videoTag.paused) {
                            try { videoTag.currentTime += 0.1; } catch (e) { }
                        }
                    }
                    if (!data.fatal) return;
                    const code = (data.response && data.response.code) || 0;
                    const what = String(data.details || '');
                    console.warn('[HLS] fatal', data.type, what, code);
                    if (code) rec.lastCode = code;
                    if (/IncompatibleCodecs/i.test(what)) {
                        rec.format = true;
                        triggerFallback();
                    } else if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                        // قائمة فارغة: القناة تبدأ الآن في السيرفر (تُشغَّل عند الطلب)، أو رد ليس قائمة بث أصلاً
                        if (what === 'levelEmptyError') { if (rec.played) reconnectLater('srv', again); else busyLater(0, again); }
                        else if (what === 'manifestParsingError') { if (rec.played) reconnectLater('srv', again); else triggerFallback(); }
                        else liveNetError(code, again);
                    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                        liveMediaFix();
                    } else if (rec.played) {
                        reconnectLater('srv', reopenHere);
                    } else {
                        triggerFallback();
                    }
                });
            } else {
                // تمرير نوع video/mp4 لمشغل Video.js لتقبل كل من صيغ MP4 و MKV في WebView والمتصفحات
                // Video.js وحده يعيّن المصدر. كان هنا تعيين مباشر إضافي على عنصر video "للتسريع"، لكن
                // src() في Video.js يُطبَّق بعد جهوزية المشغل، فيجد التعيين المباشر العنصرَ فارغاً فيضع المصدر،
                // ثم يضعه Video.js مرة أخرى: كل تشغيل كان يفتح طلبين كاملين لنفس الملف في اللحظة نفسها
                // (مقيس في برنامج الكمبيوتر 30/9/2026)، واللوحة ذات الاتصال الواحد قد ترفض الثاني.
                // وضع الإنترنت الضعيف في البرنامج: الفيلم يمر على التنزيل المسبق (electron/readahead.js)
                player.src({ src: forLive ? playUrl : srcAt(vodUrl(), startAt), type: mimeType });
            }

            /** يفتح الفيلم من جديد من الموضع نفسه (انقطاع). يبقى متوقفاً إن كان المشاهد قد أوقفه. */
            const vodReopen = () => {
                if (!mine()) return;
                const at = rec.at, gen = ++rec.open;
                spin(true, true);
                player.src({ src: srcAt(vodUrl(), at), type: mimeType });
                player.one('loadedmetadata', () => {
                    if (!mine() || gen !== rec.open) return;
                    if (at > 1 && Math.abs(player.currentTime() - at) > 3) player.currentTime(at);
                    if (rec.wantPlay) player.play().catch(() => { });
                    else spin(false);
                });
            };

            /** الفيلم كان يعمل ثم انقطع: يكمل من الموضع نفسه، ولا نجرّب صيغاً أخرى (كانت تفتحه من الصفر). */
            const vodLost = (errCode) => {
                if (!mine() || rec.timer || rec.probing) return;
                const cur = player.currentTime();
                const midSeek = isSeeking || player.seeking();
                rec.at = midSeek && seekTargetTime ? seekTargetTime : (cur > 1 ? cur : (lastStableTime || rec.at));
                saveSpot(rec.at, player.duration());
                spin(true, true);
                if (midSeek && !seekRetried && !rec.tries) {
                    seekRetried = true; // السيرفر قطع أثناء التقديم: إعادة صامتة فوراً
                    later(500, vodReopen);
                    return;
                }
                if (!rec.tries) { reconnectLater('net', vodReopen, rec.stallAt); return; }
                // من المحاولة الثانية نسأل السيرفر عن السبب الحقيقي بطلب صغير واحد
                rec.probing = true;
                mizoProbeFile(playUrl).then((info) => {
                    rec.probing = false;
                    if (!mine()) return;
                    const code = info.status;
                    rec.lastCode = code;
                    if (code === 404 || code === 410) playFailed('missing', code);
                    else if (mzRefusal(code)) busyLater(code, vodReopen);
                    else if (code && !mizoIsVideoAnswer(info)) reconnectLater('srv', vodReopen);
                    else if (code && errCode >= 3 && ++rec.broken >= 3) playFailed('file', code);
                    else reconnectLater('net', vodReopen);
                });
            };

            /*
             * رقيب التوقف: أحياناً يبقى الاتصال مفتوحاً بلا أي بيانات، فلا يصل خطأ وتتجمد الصورة إلى الأبد. لا تقدّم
             * ولا بيانات جديدة 30 ثانية (45 للأفلام) = انقطاع. لا يعمل أثناء الإيقاف أو انتظار إعادة الاتصال أو انقطاع
             * الإنترنت عن الجهاز، ولا مع التنزيل المسبق (له متابعته في electron/readahead.js).
             */
            let seenT = -1, seenEnd = -1, seenAt = Date.now();
            const guard = setInterval(() => {
                if (!mine()) { clearInterval(guard); return; }
                const v = player.el().querySelector('video');
                if (!v) return;
                let end = 0;
                try { if (v.buffered.length) end = v.buffered.end(v.buffered.length - 1); } catch (e) { }
                const now = Date.now();
                const grew = Math.abs(end - seenEnd) > 0.05;
                if (grew) rec.grewAt = now;
                if (v.readyState > 0 || (grew && end > 0)) rec.gotData = true;
                // ثماني ثوانٍ من الفتح بلا أي رد: هل يصل الجهاز إلى السيرفر أصلاً؟ (الحجب عند شركة الإنترنت يكون
                // صمتاً لا رفضاً، وكان المشاهد ينتظر أمام علامة التحميل قرابة دقيقة)
                if (!rec.gotData && !rec.played && rec.wantPlay && navigator.onLine !== false && ++rec.silent === 8) doctor.ask();
                const idle = !rec.wantPlay || v.ended || navigator.onLine === false || rec.timer || rec.tsLost || rec.probing || fallbackTimer
                    || /^(file|blob):/i.test(playUrl) || (window.MizoWatchMode && window.MizoWatchMode.raProxied && window.MizoWatchMode.raProxied(v));
                if (idle || grew || Math.abs(v.currentTime - seenT) > 0.01) {
                    seenT = v.currentTime; seenEnd = end; seenAt = now;
                    return;
                }
                if (now - seenAt < (forLive ? 30000 : 45000)) return;
                const since = seenAt;
                seenAt = now;
                console.warn('[Guard] no data for ' + Math.round((now - since) / 1000) + 's');
                if (forLive) {
                    if (rec.played) reconnectLater('net', reopenHere, since);
                    else liveNetError(0, reopenHere, since);
                } else if (rec.played) {
                    rec.stallAt = since;
                    vodLost(2);
                } else {
                    triggerFallback();
                }
            }, 1000);
            player.on('dispose', () => clearInterval(guard));

            window.vjsPlayer.ready(function () {
                const player = this;
                try { mzKeepVolume(player); } catch (e) { }
                try { mzMediaKeys(player, name, forLive); } catch (e) { }
                try { mizoInstallQueueButtons(); } catch (e) { }
                try { mzUpdateLastChannelBtn(); } catch (e) { }
                try { mzInstallSleepButton(); } catch (e) { }
                try { if (window.MizoWatchMode) window.MizoWatchMode.installButton(); } catch (e) { }
                try { if (window.MizoPip) window.MizoPip.installButton(); } catch (e) { }
                try { mizoWatchControlBarFit(); } catch (e) { }

                /*
                 * بعض مضيفات الملفات ترسل مقطعاً بديلاً مدته ثوانٍ فيه رسالة حظر (مثل رسالة
                 * Cloudflare) بدل الفيلم نفسه، وهو فيديو صالح فلا يلتقطه معالج الأخطاء.
                 * فيلم أو حلقة مدتها أقل من 20 ثانية ليست محتوى حقيقياً: نجرّب الرابط التالي.
                 */
                player.one('loadedmetadata', function () {
                    if (forLive || !mine()) return;
                    const d = player.duration();
                    if (d > 0 && d < 20 && currentTryIndex < urlQueue.length - 1) {
                        console.warn('مقطع قصير غير حقيقي (' + d + 'ث): تجربة الرابط التالي');
                        rec.clip = true;
                        if (!fallbackTimer) advanceToNextUrl();
                    }
                });

                // رصد عمليات التقديم والتأخير (Seeking) لمنع الانهيار وإخفاء علامة البوز
                player.on('seeking', function () {
                    isSeeking = true;
                    rec.steadyAt = 0;
                    seekTargetTime = player.currentTime();
                    if (rec.timer) rec.at = seekTargetTime; // قدّم أثناء انتظار إعادة الاتصال: نكمل من حيث يريد
                    const pEl = player.el();
                    if (pEl) {
                        pEl.classList.add('is-seeking-custom');
                        pEl.classList.add('vjs-waiting');
                    }
                });

                player.on('timeupdate', function () {
                    if (isSeeking || (player.seeking && player.seeking())) return;
                    const t = player.currentTime();
                    if (t > 1) lastStableTime = t;
                });

                player.on('seeked', function () {
                    const pEl = player.el();
                    const settled = () => {
                        isSeeking = false;
                        seekTargetTime = 0; // نجح التقديم: لا نرجع له لاحقاً (كان يعيد المشاهد للدقيقة 10 بعد الدقيقة 42)
                        seekRetried = false;
                        if (pEl && !rec.timer) {
                            pEl.classList.remove('is-seeking-custom');
                            pEl.classList.remove('vjs-waiting');
                        }
                    };
                    player.one('playing', settled);
                    setTimeout(settled, 2000);
                });

                // عند بطء النت أو انتظار وصول البيانات، إظهار علامة التحميل وإخفاء أي علامة بوز
                player.on('waiting', function () {
                    const pEl = player.el();
                    if (pEl) {
                        pEl.classList.add('is-seeking-custom');
                    }
                });

                player.on('playing', function () {
                    const pEl = player.el();
                    if (pEl) {
                        pEl.classList.remove('is-seeking-custom');
                        pEl.classList.remove('vjs-waiting');
                    }
                });

                // ميزة استكمال المشاهدة (Resume Playback) من النقطة الدقيقة
                if (!forLive) {
                    if (startAt > 0) {
                        player.one('loadedmetadata', () => {
                            if (!mine() || rec.clip) return;
                            const d = player.duration();
                            if (d > 0 && startAt > d - 5) { // الملف أقصر من الموضع المحفوظ: من البداية، لا من نهايته
                                localStorage.removeItem(progressKey);
                                player.currentTime(0);
                                return;
                            }
                            if (Math.abs(player.currentTime() - startAt) > 3) player.currentTime(startAt);
                            if (rec.played) return;
                            const fromMoment = window._mzMomentStart && Date.now() - window._mzMomentStart < 60000;
                            window._mzMomentStart = 0;
                            if (typeof showToast === 'function') showToast(fromMoment ? '⭐ أعدناك إلى لحظتك المحفوظة' : 'تم استكمال المشاهدة من حيث توقفت', 'info');
                        });
                    }

                    player.on('timeupdate', function () {
                        if (isSeeking || player.seeking()) return;
                        const now = Date.now();
                        if (now - lastProgressSaveTime < 3500) return;
                        lastProgressSaveTime = now;
                        const duration = player.duration();
                        if (duration > 0) saveSpot(player.currentTime(), duration);
                    });

                    player.on('pause', function () {
                        const duration = player.duration();
                        if (duration > 0) saveSpot(player.currentTime(), duration);
                    });
                }

                player.play().catch(e => {
                    if (e.name !== 'AbortError') {
                        console.warn("Autoplay prevented:", e);
                    }
                });

                if (isFullscreenModal && typeof tryLandscapeOnFullscreen === 'function') tryLandscapeOnFullscreen();

                const playerEl = player.el();
                const controlBar = playerEl.querySelector('.vjs-control-bar');

                // 1. الشريط العلوي (علامة الخطأ للإغلاق + معلومات الفيديو)
                const oldHeader = playerEl.querySelector('.vjs-custom-top-bar');
                if (oldHeader) oldHeader.remove();

                const topBarHtml = `
                    <div class="vjs-custom-top-bar">
                        <button class="vjs-top-btn" id="innerPlayerClose" title="إغلاق"><i class="fas fa-times"></i></button>
                        <div class="vjs-custom-mid">
                            <div class="vjs-custom-title">${mzEsc(name || 'تشغيل')}</div>
                            ${forLive ? '<div class="mz-epg-line" id="playerEpgLine" hidden></div>' : ''}
                            <div class="mizo-conn" id="mizoConnHealth" hidden></div>
                        </div>
                        ${type !== 'live' ? '<button class="vjs-top-btn mzmo-top-btn" id="innerPlayerMoment" title="احفظ اللحظة ⭐" aria-label="احفظ اللحظة"><i class="fas fa-star"></i></button>' : ''}
                        <button class="vjs-top-btn" id="innerPlayerInfo" title="معلومات البث"><i class="fas fa-info"></i></button>
                    </div>
                `;
                playerEl.insertAdjacentHTML('beforeend', topBarHtml);
                if (forLive) mzPaintEpg();
                if (window.MizoMoments && type !== 'live') window.MizoMoments.attach(player, playerEl, currentStreamInfo || { id, type, extension, name, icon });
                if (window.MizoMatches && window.MizoMatches.attachPlayer && type === 'live') window.MizoMatches.attachPlayer(playerEl, name);
                if (window.MizoStreamStats) window.MizoStreamStats.content(type, name, playUrl);
                if (window.MizoConnHealth) window.MizoConnHealth.attach(player, playUrl, type === 'live');
                if (window.MizoWatchMode) window.MizoWatchMode.attach(player, playUrl, type === 'live');

                const closeBtn = document.getElementById('innerPlayerClose');
                if (closeBtn) {
                    closeBtn.onclick = (e) => {
                        e.stopPropagation();
                        if (isFullscreenModal && typeof closeFullscreenPlayer === 'function') closeFullscreenPlayer();
                        else if (typeof closeLivePlayer === 'function') closeLivePlayer(true);
                    };
                }

                const infoBtn = document.getElementById('innerPlayerInfo');
                if (infoBtn) {
                    infoBtn.onclick = (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const det = (currentStreamInfo && currentStreamInfo.mediaDetails && currentStreamInfo.mediaDetails.info) || {};
                        const kind = (/\.([a-z0-9]{2,4})(?:[?#]|$)/i.exec(playUrl) || [])[1] || '';
                        mzShowStreamInfo(playerEl, {
                            video: det.video, audio: det.audio,
                            videoCodec: rec.codecs.video, audioCodec: rec.codecs.audio,
                            source: localFileUrl ? mzL('ملف منزّل على جهازك', 'A file downloaded to your device')
                                : forLive ? (window.mpegtsInstance ? mzL('بث مباشر متواصل (TS)', 'Continuous live stream (TS)') : mzL('بث مباشر (HLS)', 'Live stream (HLS)'))
                                    : mzL('ملف ' + kind.toUpperCase() + ' من السيرفر', kind.toUpperCase() + ' file from the server')
                        }, launchExternalPlayer);
                    };
                }

                if (controlBar) {
                    const fsControl = controlBar.querySelector('.vjs-fullscreen-control');

                    // 0. فاصل مرن يدفع عناصر اليمين إلى أقصى اليمين دائماً (حتى في البث المباشر)
                    const spacer = document.createElement('div');
                    spacer.className = 'vjs-custom-spacer';

                    // 1. زر الترجمة والإعدادات
                    const settingsBtn = document.createElement('div');
                    settingsBtn.className = 'custom-vjs-btn vjs-control custom-vjs-settings-btn';
                    settingsBtn.innerHTML = '<i class="fas fa-closed-captioning"></i>';
                    settingsBtn.title = "الصوت والترجمة";
                    settingsBtn.onclick = () => mzShowTracks(playerEl);

                    // 2. زر تغيير الأبعاد (Aspect Ratio) - 5 أوضاع احترافية
                    const aspectBtn = document.createElement('div');
                    aspectBtn.className = 'custom-vjs-btn vjs-control custom-vjs-aspect-btn';
                    aspectBtn.innerHTML = '<i class="fas fa-expand-arrows-alt"></i>';
                    aspectBtn.title = "تغيير الأبعاد";

                    const aspectStates = [
                        { id: 'fit', label: 'تناسب أصلي (Fit)' },
                        { id: '16:9', label: '16:9 (عريضة)' },
                        { id: '4:3', label: '4:3 (تلفزيون)' },
                        { id: 'fill', label: 'ملء الشاشة (تمديد)' },
                        { id: 'zoom', label: 'تكبير وقص (Zoom)' }
                    ];
                    // الأبعاد تنحفظ بين القنوات والأفلام وبعد إغلاق البرنامج (زي الأندرويد player_aspect).
                    // الافتراضي «ملء الشاشة» باش الصورة تعبّي المشغل بلا فراغات (طلب المالك 18/12/2026).
                    const ASPECT_KEY = 'mz_player_aspect';
                    let currentAspectIdx = 3;
                    try {
                        const savedAspect = aspectStates.findIndex(a => a.id === localStorage.getItem(ASPECT_KEY));
                        if (savedAspect >= 0) currentAspectIdx = savedAspect;
                    } catch (e) { }

                    // الأبعاد: الكلاس يحدد طريقة التعبئة، والمقاس يتحسب بالبكسل حسب حجم المشغل الحالي
                    // (16:9 و 4:3 بالـ CSS بروحه ما كانوش يتطبّقوا لأن الفيديو دايماً 100%×100%).
                    const ASPECT_CLASSES = ['aspect-fit', 'aspect-16-9', 'aspect-4-3', 'aspect-fill', 'aspect-zoom'];
                    const ASPECT_CLASS_OF = { 'fit': 'aspect-fit', '16:9': 'aspect-16-9', '4:3': 'aspect-4-3', 'fill': 'aspect-fill', 'zoom': 'aspect-zoom' };
                    const layoutVideoBox = () => {
                        const videoTag = playerEl.querySelector('video');
                        if (!videoTag) return;
                        const stateId = aspectStates[currentAspectIdx].id;
                        const bw = playerEl.clientWidth, bh = playerEl.clientHeight;
                        const set = (prop, val) => videoTag.style.setProperty(prop, val, 'important');
                        let fit = 'contain', w = '100%', h = '100%', left = '0px', top = '0px';
                        if ((stateId === '16:9' || stateId === '4:3') && bw > 0 && bh > 0) {
                            const r = stateId === '16:9' ? 16 / 9 : 4 / 3;
                            let vw = bw, vh = bw / r;
                            if (vh > bh) { vh = bh; vw = bh * r; }
                            fit = 'fill';
                            w = Math.round(vw) + 'px'; h = Math.round(vh) + 'px';
                            left = Math.round((bw - vw) / 2) + 'px'; top = Math.round((bh - vh) / 2) + 'px';
                        } else if (stateId === 'fill') {
                            // ملء الشاشة يمطّ الصورة لين تعبّي المشغل. لكن لو شكل المشغل بعيد واجد على شكل الفيديو
                            // (المشغل الصغير في صفحة القنوات تقريباً مربع) المطّ يشوّه الوجوه، فنعرضوها كاملة بدون مطّ.
                            const vr = videoTag.videoWidth && videoTag.videoHeight ? videoTag.videoWidth / videoTag.videoHeight : 16 / 9;
                            const br = bw > 0 && bh > 0 ? bw / bh : vr;
                            fit = Math.max(br / vr, vr / br) > 1.4 ? 'contain' : 'fill';
                        } else if (stateId === 'zoom') {
                            fit = 'cover';
                        }
                        ['max-width', 'max-height', 'aspect-ratio', 'margin'].forEach(prop => videoTag.style.removeProperty(prop));
                        set('object-fit', fit); set('width', w); set('height', h); set('left', left); set('top', top);
                    };
                    const applyAspectRatio = (stateId) => {
                        const videoTag = playerEl.querySelector('video');
                        if (!videoTag) return;
                        ASPECT_CLASSES.forEach(cls => {
                            playerEl.classList.remove(cls);
                            videoTag.classList.remove(cls);
                        });
                        const cls = ASPECT_CLASS_OF[stateId] || 'aspect-fit';
                        playerEl.classList.add(cls);
                        videoTag.classList.add(cls);
                        layoutVideoBox();
                    };
                    // تكبير/تصغير المشغل (ملء الشاشة، تغيير حجم النافذة) يعيد حساب المقاس
                    if (typeof ResizeObserver === 'function') {
                        try {
                            const aspectRo = new ResizeObserver(() => layoutVideoBox());
                            aspectRo.observe(playerEl);
                            player.on('dispose', () => { try { aspectRo.disconnect(); } catch (e) { } });
                        } catch (e) { }
                    } else {
                        window.addEventListener('resize', layoutVideoBox);
                        player.on('dispose', () => window.removeEventListener('resize', layoutVideoBox));
                    }

                    aspectBtn.onclick = () => {
                        currentAspectIdx = (currentAspectIdx + 1) % aspectStates.length;
                        const current = aspectStates[currentAspectIdx];
                        applyAspectRatio(current.id);
                        try { localStorage.setItem(ASPECT_KEY, current.id); } catch (e) { }
                        showPlayerOsd(`الأبعاد: ${current.label}`, 'fas fa-expand-arrows-alt', playerEl);
                    };
                    // نطبّقوا الأبعاد المحفوظة من أول صورة، ومع كل قناة/حلقة جديدة في نفس المشغل
                    applyAspectRatio(aspectStates[currentAspectIdx].id);
                    player.on('loadedmetadata', () => applyAspectRatio(aspectStates[currentAspectIdx].id));
                    player.on('loadedmetadata', () => mzApplyTrackPrefs(playerEl.querySelector('video')));

                    // 3. زر ملء الشاشة المخصص (Fullscreen Button أقصى اليمين)
                    const customFsBtn = document.createElement('div');
                    customFsBtn.className = 'custom-vjs-btn vjs-control custom-vjs-fs-btn';
                    customFsBtn.innerHTML = '<i class="fas fa-expand"></i>';
                    customFsBtn.title = "ملء الشاشة";

                    const updateFsBtnState = () => {
                        const liveWrap = document.getElementById('livePlayerWrapper');
                        const isLiveFs = liveWrap && liveWrap.classList.contains('live-fullscreen-mode');
                        const isFs = isLiveFs || player.isFullscreen() || !!(document.fullscreenElement || document.webkitFullscreenElement);
                        customFsBtn.innerHTML = isFs ? '<i class="fas fa-compress"></i>' : '<i class="fas fa-expand"></i>';
                        customFsBtn.title = isFs ? "تصغير الشاشة" : "ملء الشاشة";
                    };

                    customFsBtn.onclick = (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        if (type === 'live' && !isFullscreenModal) {
                            if (typeof toggleLivePlayerFullscreen === 'function') {
                                toggleLivePlayerFullscreen();
                            }
                            updateFsBtnState();
                            return;
                        }
                        if (window.electronAPI) { window.electronAPI.setFullScreen(true); return; }
                        const isFs = player.isFullscreen() || !!(document.fullscreenElement || document.webkitFullscreenElement);
                        if (isFs) {
                            if (player.isFullscreen()) {
                                player.exitFullscreen();
                            } else {
                                exitNativeFullscreen();
                            }
                        } else {
                            if (player.requestFullscreen) {
                                player.requestFullscreen();
                            } else {
                                openNativeFullscreen(playerEl);
                            }
                            if (typeof tryLandscapeOnFullscreen === 'function') {
                                tryLandscapeOnFullscreen();
                            } else if (window.AlMeZ0App && typeof window.AlMeZ0App.lockLandscape === 'function') {
                                window.AlMeZ0App.lockLandscape();
                            }
                        }
                    };

                    player.on('fullscreenchange', updateFsBtnState);
                    document.addEventListener('fullscreenchange', updateFsBtnState);
                    document.addEventListener('webkitfullscreenchange', updateFsBtnState);
                    player.on('dispose', () => { // وإلا بقي مستمع ومشغل كامل في الذاكرة مع كل قناة
                        document.removeEventListener('fullscreenchange', updateFsBtnState);
                        document.removeEventListener('webkitfullscreenchange', updateFsBtnState);
                    });

                    // الفيلم يملأ النافذة أصلاً: الزر يظهر فقط لمن أخرج البرنامج نفسه من ملء الشاشة
                    if (type !== 'live' && window.electronAPI && window.electronAPI.isFullScreen) {
                        const onResize = () => window.electronAPI.isFullScreen()
                            .then((fs) => customFsBtn.style.setProperty('display', fs ? 'none' : 'flex', 'important')).catch(() => { });
                        onResize();
                        window.addEventListener('resize', onResize);
                        player.on('dispose', () => window.removeEventListener('resize', onResize));
                    }

                    // إلغاء زر الفيديو جي إس الافتراضي وربطه بالزر المخصص لمنع التكرار
                    if (fsControl) {
                        fsControl.style.setProperty('display', 'none', 'important');
                        fsControl.onclick = (e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            customFsBtn.click();
                        };
                        controlBar.insertBefore(spacer, fsControl);
                        controlBar.insertBefore(settingsBtn, fsControl);
                        controlBar.insertBefore(aspectBtn, fsControl);
                        controlBar.insertBefore(customFsBtn, fsControl);
                    } else {
                        controlBar.appendChild(spacer);
                        controlBar.appendChild(settingsBtn);
                        controlBar.appendChild(aspectBtn);
                        controlBar.appendChild(customFsBtn);
                    }
                    // عناصر div: بلا هذا لا يقف عليها تركيز لوحة المفاتيح، فكان Enter يضغط الزر الذي قبلها
                    [settingsBtn, aspectBtn, customFsBtn].forEach((b) => {
                        b.tabIndex = 0;
                        b.setAttribute('role', 'button');
                    });
                }
            });

            // معالجة أخطاء عنصر الفيديو والاستشفاء التلقائي من الموضع نفسه
            player.on('error', function () {
                if (!mine()) return;
                const mediaErr = player.error();
                const errCode = (mediaErr && mediaErr.code) || 0;
                console.warn("Video.js Error:", mediaErr, "currentT:", player.currentTime(), "isSeeking:", isSeeking);
                // إزالة شاشة الخطأ السوداء فوراً من المشغل حتى لا تومض رسالة الخطأ على الشاشة
                try { player.error(null); } catch (e) { }

                // القنوات: mpegts.js وhls.js يتوليان الشبكة بنفسيهما (تعيين المصدر هنا يفتح اتصالاً ثانياً بالقناة
                // نفسها)، وما يصل هنا خطأ في فك الصورة
                if (window.mpegtsInstance) return;
                if (forLive) {
                    if (window.hlsInstance) liveMediaFix();
                    else if (rec.played) reconnectLater('net', reopenHere);
                    else triggerFallback();
                    return;
                }
                if (rec.played) vodLost(errCode);
                else triggerFallback();
            });
        } catch (e) {
            console.error("VideoJS Error:", e);
            triggerFallback();
        }
    }

    /**
     * الرابط الحالي لم يبدأ أصلاً. الأفلام والحلقات: عنصر الفيديو لا يكشف رمز HTTP، فكان المشغل يظن كل فشل امتداداً
     * خاطئاً ويجرّب خمس صيغ ثم يستسلم برسالة واحدة. نسأل السيرفر بطلب صغير واحد (أول بايت): المشغول يُنتظر
     * بهدوء ويُعاد الملف نفسه، والمفقود وحده ينتقل للامتداد التالي، والملف السليم الذي لا يقرؤه المشغل
     * تظهر له رسالة «صيغة غير مدعومة» مباشرة (مثبت بسيرفر اختبار 30/9/2026 و26/12/2026).
     */
    function triggerFallback() {
        if (fallbackTimer || !alive() || rec.gaveUp) return; // أُغلق المشغل أو بدأ تشغيل آخر
        if (localFileUrl) { playFailed('local'); return; }
        const url = urlQueue[currentTryIndex];
        if (forLive || !/^https?:/i.test(url || '')) { advanceToNextUrl(); return; }
        fallbackTimer = -1; // يمنع الدخول المتكرر أثناء الفحص والانتظار
        spin(true, true);
        mizoProbeFile(url).then((info) => onVodProbe(url, info, true));
    }

    /** playerFailed: المشغل نفسه لم يستطع فتح هذا الرابط (لا مجرد فحصه قبل التجربة). */
    function onVodProbe(url, info, playerFailed) {
        if (!alive() || rec.gaveUp) return;
        fallbackTimer = null;
        const status = info.status;
        const probeAgain = (wait) => { fallbackTimer = setTimeout(() => mizoProbeFile(url).then((x) => onVodProbe(url, x, false)), wait); };
        if (status) { rec.lastCode = status; rec.gotData = true; }
        if (mizoIsBusyStatus(status)) {
            // أثناء الانشغال نعيد الفحص الصغير وحده، لا المشغل كله (طلبان كاملان)، ونفتح الفيديو مرة واحدة حين تُفرج اللوحة
            doctor.refused(busyRetries + 1, status);
            const down = status >= 500 && status < 600;
            if (busyRetries >= MIZO_BUSY_DELAYS.length || (!down && doctor.hopeless(busyRetries + 1))) { playFailed(down ? 'server' : 'busy', status); return; }
            const wait = MIZO_BUSY_DELAYS[busyRetries++];
            sayRefused(status);
            probeAgain(wait);
            return;
        }
        if (mizoIsVideoAnswer(info)) {
            // الملف موجود: نفتحه (بعد انشغال، أو صيغة بديلة)، ومرة ثانية إن فشل أول فتح، ثم هو ملف لا يقرؤه المشغل
            if (!playerFailed || rec.secondTry !== url) {
                if (playerFailed) rec.secondTry = url;
                fallbackTimer = setTimeout(() => { fallbackTimer = null; reopenHere(); }, playerFailed ? 1000 : 0);
                return;
            }
            playFailed(info.damaged ? 'file' : 'format', info.damaged ? status : 0);
            return;
        }
        if (!status && window.electronAPI) {
            // لا رد إطلاقاً (في المتصفح يعني CORS فقط): إنترنت مقطوع أو سيرفر متوقف، وليست صيغة خاطئة
            doctor.ask();
            if (rec.noReply < 3 && !doctor.cutOff()) { rec.noReply++; probeAgain(2000 * rec.noReply); return; }
            playFailed('net');
            return;
        }
        advanceToNextUrl();
    }

    function advanceToNextUrl() {
        if (currentTryIndex >= urlQueue.length - 1) {
            const c = rec.lastCode;
            // رد ليس فيديو ولا رمز خطأ (200 ومعه صفحة): يُفحص، فقد تكون صفحة منع من شركة الإنترنت
            playFailed(rec.format ? 'format' : c >= 500 && c < 600 ? 'server' : mzRefusal(c) ? 'busy' : c >= 200 && c < 300 ? 'file' : 'missing', c);
            return;
        }
        // ثانية ونصف بين الروابط البديلة، وكل واحد منها سؤال صغير لا يفتح الملف: رشقة طلبات مرفوضة تجعل اللوحة
        // تحظر الـIP (كانت خمس صيغ كاملة في أقل من ثانيتين)
        const delayMs = forLive ? 1000 : 1500;
        fallbackTimer = setTimeout(() => {
            fallbackTimer = null;
            if (!alive() || rec.gaveUp) return;
            currentTryIndex++;
            const url = urlQueue[currentTryIndex];
            console.warn(`الرابط لم يبدأ، تجربة الصيغة البديلة (${currentTryIndex + 1}/${urlQueue.length})`);
            if (forLive || !window.electronAPI) { initSelectedPlayer(url); return; }
            // الأفلام: نسأل عن الصيغة البديلة بطلب صغير قبل أن يفتحها المشغل (كان يفتح طلبين كاملين لكل صيغة)
            fallbackTimer = -1;
            mizoProbeFile(url).then((info) => onVodProbe(url, info, false));
        }, delayMs);
    }

    // تشغيل أول رابط في القائمة
    if (urlQueue.length > 0) {
        initSelectedPlayer(urlQueue[0]);
    }
}

function logout() {
    const oldModal = document.querySelector('.custom-logout-modal');
    if (oldModal) oldModal.remove();

    const logoutHtml = `
        <div class="custom-logout-modal" style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0, 0, 0, 0.9); display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 999999; color: #fff; font-family: inherit;">
            <div class="custom-logout-box" style="background: #161b22; border: 1.5px solid rgba(255,255,255,0.18); border-radius: 24px; padding: 45px 50px; text-align: center; max-width: 540px; width: 92%; box-shadow: 0 30px 80px rgba(0,0,0,0.95);">
                <div style="font-size: 70px; color: #f59e0b; margin-bottom: 20px;"><i class="fas fa-exclamation-triangle"></i></div>
                <h3 style="margin: 0 0 16px 0; font-size: 30px; color: #fff; font-weight: bold;">تسجيل الخروج</h3>
                <p style="margin: 0 0 30px 0; font-size: 18px; color: #cbd5e1; line-height: 1.6;">هل أنت متأكد أنك تريد تسجيل الخروج من السيرفر الحالي؟</p>
                <div style="display: flex; gap: 14px; justify-content: center; flex-wrap: wrap;">
                    <button id="confirmLogoutBtn" class="logout-action-btn" style="background: #e53935; color: #fff; border: none; padding: 14px 34px; font-weight: bold; border-radius: 12px; cursor: pointer; font-size: 17px; box-shadow: 0 5px 20px rgba(229,57,53,0.4);">
                        <i class="fas fa-sign-out-alt"></i> نعم، خروج
                    </button>
                    <button id="cancelLogoutBtn" class="logout-action-btn" style="background: #374151; color: #fff; border: none; padding: 14px 28px; font-weight: bold; border-radius: 12px; cursor: pointer; font-size: 17px;">
                        إلغاء
                    </button>
                </div>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', logoutHtml);

    document.getElementById('confirmLogoutBtn').onclick = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
            if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        }
        const modal = document.querySelector('.custom-logout-modal');
        if (modal) {
            modal.style.pointerEvents = 'none';
            modal.style.opacity = '0';
            setTimeout(() => modal.remove(), 120);
        }

        mizoPlayerPing(false);

        // 1. إيقاف أي مشغل فيديو شغال فوراً
        if (typeof closeLivePlayer === 'function') closeLivePlayer();
        if (typeof closeFullscreenPlayer === 'function') closeFullscreenPlayer();

        // 2. الحساب يبقى محفوظاً في قوائم التشغيل بعد الخروج — نفس سلوك أندرويد
        //    (Store.logout يضع علامة خروج فقط ولا يحذف شيئاً). كان الخروج يمسح السيرفر
        //    من sp_accounts نهائياً فيفقد المستخدم بياناته ويعيد إدخالها من جديد.

        // تسجيل حركة الخروج من السيرفر
        try {
            const oldUser = state.username || (JSON.parse(localStorage.getItem('sp_user') || '{}')).username;
            const oldServerCode = state.serverCode || localStorage.getItem('sp_server_code');
            const sMap = { '001': 'سيرفر اكس', '002': 'سيرفر نوفا', '003': 'سيرفر مارفل', '004': 'سيرفر مافين', '005': 'سيرفر ميجا', '006': 'سيرفر نينجا', '007': 'سيرفر MH' };
            const sName = sMap[oldServerCode] || (oldServerCode ? `سيرفر (${oldServerCode})` : 'سيرفر IPTV');
            if (typeof logActivity === 'function' && oldUser) {
                logActivity({
                    action: 'iptv_logout',
                    category: 'iptv',
                    severity: 'info',
                    title: `تسجيل خروج من سيرفر: ${sName}`,
                    details: { server: sName, username: oldUser }
                });
            }
        } catch (e) { }

        // مسح بيانات سيرفر المشغل النشط
        localStorage.removeItem('sp_user');
        localStorage.removeItem('sp_host');
        localStorage.removeItem('sp_pass');
        localStorage.removeItem('sp_server_code');
        localStorage.removeItem('sp_server_info');
        localStorage.removeItem('sp_active_acc_id');
        localStorage.setItem('sp_logged_out', 'true');
        document.documentElement.classList.remove('has-active-player-session');

        // مسح بيانات الجلسة المؤقتة الخاصة بالمشغل فقط دون المساس ببيانات تسجيل دخول الموقع الأساسي
        Object.keys(sessionStorage).forEach(key => {
            if (key.startsWith('sp_') || key.startsWith('iptv_')) {
                sessionStorage.removeItem(key);
            }
        });

        // 3. تصفير بيانات الحالة في الذاكرة
        state.userInfo = null;
        state.username = '';
        state.password = '';
        state.host = '';
        state.hostUrls = [];
        state.serverCode = '';
        state.categories = [];
        state.streams = [];
        state.activeCategory = null;
        state.activeTab = null;
    ++catalogRevision;
    clearCatalogItems();

        // 4. إخفاء شريط التنقل العلوي
        const navEl = document.getElementById('dashboard-nav');
        if (navEl) navEl.classList.add('hidden');

        // 5. تصفير حقول الإدخال
        const sCodeInput = document.getElementById('serverCode');
        if (sCodeInput) sCodeInput.value = '';
        const uInput = document.getElementById('username');
        if (uInput) uInput.value = '';
        const pInput = document.getElementById('password');
        if (pInput) pInput.value = '';

        // 6. تحديث شارة الحسابات المحفوظة
        if (typeof updateSavedAccountsBadge === 'function') {
            updateSavedAccountsBadge();
        }

        // 7. تثبيت تاريخ المتصفح لمنع أي رجوع خاطئ للباقات
        try {
            history.replaceState({ screenId: 'auth1-screen' }, '', window.location.pathname);
        } catch (err) { }

        // 8. التوجيه الفوري والحصري لشاشة كتابة كود السيرفر داخل المشغل
        showScreen('auth1-screen', true);
        if (typeof showToast === 'function') {
            showToast('تم تسجيل الخروج من السيرفر بنجاح', 'success');
        }
        if (typeof logActivity === 'function') {
            logActivity({
                action: 'player_server_logout',
                category: 'iptv',
                severity: 'info',
                title: 'تسجيل خروج من سيرفر مشغل الميزو',
                details: { activeServer: (state.serverInfo && state.serverInfo.name) || 'سيرفر' }
            });
        }
    };

    document.getElementById('cancelLogoutBtn').onclick = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        const modal = document.querySelector('.custom-logout-modal');
        if (modal) modal.remove();
    };
}

function switchTab(tabId, element) {
    const isAuthed = !!(state.username || (localStorage.getItem('sp_user') && !localStorage.getItem('sp_logged_out')) || sessionStorage.getItem('sp_user'));
    if (!isAuthed) {
        showScreen('auth1-screen');
        return;
    }

    state.activeTab = tabId;
    document.querySelectorAll('.nav-link').forEach(el => el.classList.remove('active'));
    if (element) element.classList.add('active');

    // 💡 الإضافة الجديدة: إيقاف البث فوراً إذا ذهب المستخدم لأي قسم آخر غير "المباشر"
    if (tabId !== 'live') {
        if (typeof closeLivePlayer === 'function') {
            closeLivePlayer();
        }
    }

    if (tabId === 'dashboard') {
        showScreen('dashboard-screen');
    } else if (tabId === 'live') {
        if (typeof mizoLoadLogoIndex === 'function') mizoLoadLogoIndex();
        showScreen('live-screen');
        loadCategories('get_live_categories', 'live');
    } else if (tabId === 'movies') {
        showScreen('vod-screen');
        sessionStorage.setItem('sp_active_cat_vod', 'recent');
        loadCategories('get_vod_categories', 'vod');
    } else if (tabId === 'series') {
        showScreen('vod-screen');
        sessionStorage.setItem('sp_active_cat_series', 'recent');
        loadCategories('get_series_categories', 'series');
    } else if (tabId === 'profile') {
        showScreen('profile-screen');
        loadProfileData();
    }
}

function formatSubscriptionDate(raw) {
    // الحقل الغائب = غير معروف، أما null أو 0 أو الفارغ من لوحة Xtream فاشتراك بلا تاريخ انتهاء (نفس أندرويد)
    if (raw === undefined) return 'غير متوفر';
    if (raw === null || raw === '' || raw === '0' || raw === 0) return 'غير محدود (دائم)';
    if (String(raw).toLowerCase() === 'unlimited' || String(raw).toLowerCase() === 'null') {
        return 'غير محدود (دائم)';
    }

    const num = Number(raw);
    if (!isNaN(num) && num > 0) {
        const timestamp = num > 1e11 ? num : num * 1000;
        const d = new Date(timestamp);
        if (!isNaN(d.getTime())) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${day}/${m}/${y}`;
        }
    }

    if (typeof raw === 'string') {
        const d = new Date(raw.replace(' ', 'T'));
        if (!isNaN(d.getTime())) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${day}/${m}/${y}`;
        }
        return raw;
    }

    return 'غير متوفر';
}

/** تاريخ انتهاء حساب محفوظ من آخر بيانات وصلت من السيرفر (كان يبقى تاريخ يوم الدخول حتى بعد التجديد). */
function mzAccExp(acc) {
    const info = acc && acc.userInfo;
    if (info && info.exp_date !== undefined) return formatSubscriptionDate(info.exp_date);
    return (acc && acc.expDateText) || 'غير متوفر';
}

/**
 * يحفظ بيانات الاشتراك الجديدة للحساب المتصل الآن (الجلسة والحساب المحفوظ معاً).
 * auth=0 يعني أن السيرفر رفض الدخول (منتهٍ أو موقوف): لا تُستبدل البيانات المحفوظة، وإلا ضاع
 * اسم المستخدم وتاريخ الانتهاء وظهر الحساب «متصل».
 */
function mzSaveUserInfo(info) {
    if (!info || typeof info !== 'object') return null;
    if (info.auth !== undefined && Number(info.auth) !== 1) {
        const old = Object.assign({}, state.userInfo);
        const exp = Number(old.exp_date);
        old.status = exp > 0 && exp * 1000 < Date.now() ? 'Expired' : 'Disabled';
        return old;   // للعرض فقط
    }
    state.userInfo = info;
    const text = JSON.stringify(info);
    try {
        sessionStorage.setItem('sp_user', text);
        if (localStorage.getItem('sp_user')) localStorage.setItem('sp_user', text);
    } catch (e) { }
    try {
        const accId = localStorage.getItem('sp_active_acc_id');
        const acc = getSavedAccounts().find(a => a && a.id === accId);
        if (acc) {
            acc.userInfo = info;
            acc.expDateText = mzAccExp(acc);
            saveAccountToStorage(acc);
            if (window.MizoSubs) window.MizoSubs.sync(acc);   // تجديد أو إيقاف: يُحدَّث في حساب العميل
        }
    } catch (e) { }
    if (typeof updateActiveServerBanner === 'function') updateActiveServerBanner();
    return info;
}

async function loadProfileData() {
    let user = state.userInfo;
    if (!user || Object.keys(user).length === 0) {
        try {
            user = JSON.parse(sessionStorage.getItem('sp_user') || localStorage.getItem('sp_user') || '{}');
            state.userInfo = user;
        } catch (e) {
            user = {};
        }
    }

    renderProfileFields(user);

    // Fetch fresh user_info from Xtream server to guarantee live dates & active connections
    const host = (state.hostUrls && state.hostUrls[0]) || sessionStorage.getItem('sp_host');
    const uName = state.username || (user && user.username);
    const pass = state.password || sessionStorage.getItem('sp_pass');

    if (host && uName && pass) {
        const apiUrl = `${host}/player_api.php?username=${encodeURIComponent(uName)}&password=${encodeURIComponent(pass)}`;
        try {
            const data = await proxyFetch(apiUrl, false);
            // بدّل العميل حسابه أو خرج أثناء الانتظار: ردّ الحساب القديم لا يُكتب فوق الجديد
            if (state.username !== uName) return;
            const info = mzSaveUserInfo(data && data.user_info);
            if (info) renderProfileFields(info);
        } catch (err) {
            console.warn('Profile refresh error:', err);
        }
    }
}

function renderProfileFields(user) {
    if (!user) return;

    // Username
    const uNameEl = document.getElementById('profileUsername');
    if (uNameEl) {
        uNameEl.innerText = user.username || state.username || 'المستخدم';
    }

    // اسم السيرفر النشط — صف موجود في شاشة حساب أندرويد وكان ناقصاً هنا
    const serverEl = document.getElementById('profileServer');
    if (serverEl) {
        let srvName = '';
        try {
            const info = JSON.parse(localStorage.getItem('sp_server_info') || '{}');
            srvName = info && info.name ? info.name : '';
        } catch (e) { }
        serverEl.innerText = srvName || localStorage.getItem('sp_server_code') || '--';
    }

    // Status & Type
    const statusEl = document.getElementById('profileStatus');
    const typeEl = document.getElementById('profileType');
    const isTrial = String(user.is_trial) === '1';

    let statusText = 'متصل';
    // نفس نص أندرويد حرفياً
    let typeText = isTrial ? 'حساب تجريبي' : 'حساب نشط ✓';

    if (user.status) {
        const sLower = String(user.status).toLowerCase();
        if (sLower === 'active') {
            statusText = 'متصل';
            typeText = isTrial ? 'حساب تجريبي' : 'حساب نشط';
        } else if (sLower === 'expired') {
            statusText = 'منتهي';
            typeText = 'حساب منتهي الصلاحية';
        } else if (sLower === 'banned' || sLower === 'disabled') {
            statusText = sLower === 'banned' ? 'محظور' : 'موقوف';
            typeText = 'حساب غير نشط';
        } else {
            statusText = user.status;
            typeText = user.status;
        }
    }

    if (statusEl) {
        statusEl.innerText = statusText;
        if (user.status && ['expired', 'banned', 'disabled'].includes(String(user.status).toLowerCase())) {
            statusEl.style.background = 'rgba(217, 36, 36, 0.2)';
            statusEl.style.color = '#ff5252';
        } else {
            statusEl.style.background = '';
            statusEl.style.color = '';
        }
    }
    if (typeEl) typeEl.innerText = typeText;

    // Max connections
    const maxConnEl = document.getElementById('profileMaxConn');
    if (maxConnEl) {
        maxConnEl.innerText = user.max_connections || user.max_cons || '1';
    }

    // Active connections (الرقم الحقيقي من السيرفر: 0 حين لا يشغّل أحد شيئاً)
    const activeConnEl = document.getElementById('profileActiveConn');
    if (activeConnEl) {
        let activeVal = user.active_cons !== undefined ? user.active_cons : (user.active_connections || 0);
        // الرقم الحقيقي من السيرفر: 0 بلا بث، ويزيد بعدد الأجهزة التي تشغّل بثاً
        activeConnEl.innerText = Math.max(0, Number(activeVal) || 0);
    }

    // Created At (تاريخ بدء الاشتراك)
    const rawCreated = (user.created_at !== undefined && user.created_at !== null) ? user.created_at :
        (user.created !== undefined && user.created !== null) ? user.created :
            (user.creation_date !== undefined && user.creation_date !== null) ? user.creation_date : user.start_date;
    const createdEl = document.getElementById('profileCreatedAt');
    if (createdEl && rawCreated !== undefined) {
        createdEl.innerText = Number(rawCreated) === 0 ? 'غير متوفر' : formatSubscriptionDate(rawCreated);
    }

    // Expire Date (تاريخ انتهاء الاشتراك)
    const rawExp = (user.exp_date !== undefined && user.exp_date !== null) ? user.exp_date :
        (user.expiration_date !== undefined && user.expiration_date !== null) ? user.expiration_date :
            (user.expiry_date !== undefined && user.expiry_date !== null) ? user.expiry_date : user.expire_date;
    const expEl = document.getElementById('profileExpAt');
    if (expEl && (rawExp !== undefined || user.exp_date === null)) {
        expEl.innerText = formatSubscriptionDate(rawExp === undefined ? null : rawExp);
    }
}

const fetchCache = {};
/** مدة صلاحية تفاصيل عمل أو قسم مفرد في الذاكرة (القوائم الكاملة محفوظة في mzGetList). */
const CACHE_TTL_MS = 15 * 60 * 1000;

function formatRelativeTimeArabic(ts) {
    if (!ts || ts <= 0) return 'لم يتم بعد'; // كانت «الآن» لباقة لم تُحمَّل قط
    const diff = Date.now() - ts;
    if (diff < 5000) return 'الآن';
    const seconds = Math.floor(diff / 1000);
    if (seconds < 60) return 'منذ ثوانٍ';
    const minutes = Math.floor(diff / 60000);
    if (minutes === 1) return 'قبل دقيقة';
    if (minutes === 2) return 'قبل دقيقتين';
    if (minutes >= 3 && minutes <= 10) return `قبل ${minutes} دقائق`;
    if (minutes < 60) return `قبل ${minutes} دقيقة`;

    const hours = Math.floor(minutes / 60);
    if (hours === 1) return 'قبل ساعة';
    if (hours === 2) return 'قبل ساعتين';
    if (hours >= 3 && hours <= 10) return `قبل ${hours} ساعات`;
    if (hours < 24) return `قبل ${hours} ساعة`;

    const days = Math.floor(hours / 24);
    if (days === 1) return 'قبل يوم';
    if (days === 2) return 'قبل يومين';
    if (days >= 3 && days <= 10) return `قبل ${days} أيام`;
    return `قبل ${days} يوماً`;
}

/** الباقات الثلاث: ما يُطلب من السيرفر لكل واحدة، واسمها على بطاقتها. */
const MZ_PACKS = {
    live: { cats: 'get_live_categories', list: 'get_live_streams', name: 'البث المباشر', en: 'Live TV', key: 'Live' },
    vod: { cats: 'get_vod_categories', list: 'get_vod_streams', name: 'الأفلام', en: 'Movies', key: 'Vod' },
    series: { cats: 'get_series_categories', list: 'get_series', name: 'المسلسلات', en: 'Series', key: 'Series' }
};
/** قائمة أقدم من هذا تُفتح فوراً وتُجدَّد بهدوء في الخلفية. */
const LIST_OLD_MS = 12 * 60 * 60 * 1000;
/** بعد هذه المدة من التحديث نقول للعميل إن النسخة المحفوظة تُفتح الآن، بدل أن ينتظر سيرفراً بطيئاً. */
const SLOW_REFRESH_MS = 8000;
/** باقات تُحدَّث الآن (updating) أو تنتظر دورها (waiting). */
const mzPackBusy = {};
/** باقات فشل تحديثها: نصها يبقى حتى ينجح تحديث، وتُعاد بهدوء. كانت تُكتب «آخر تحديث: الآن» بعد الفشل. */
const mzPackFailed = {};
/** يتغير مع تبديل الحساب: تحديث بدأ للحساب السابق لا يكتب شيئاً على بطاقات الجديد. */
let mzPackRun = 0;
/** باقة بعد أخرى: طلبات واحدة لا تزاحم غيرها في بوابة السيرفر. */
let mzPackChain = Promise.resolve();
let mzQuietRetryAt = 0, mzSawOffline = false;
const mzQuietTries = {};

function mzPackTime(type) {
    try { return parseInt(localStorage.getItem(mizoAccKey('sp_last_updated_' + type)) || '0', 10) || 0; } catch (e) { return 0; }
}

/** حالة البطاقة: updating أو waiting، وغيرهما يعيدها إلى وقت آخر تحديث (أو إلى نص الفشل). */
function setCardSyncState(type, syncState, note) {
    const key = MZ_PACKS[type].key;
    const overlay = document.getElementById('overlay' + key), box = document.getElementById('statusBox' + key);
    const btn = document.getElementById('btnRefresh' + key);
    const busy = syncState === 'updating' || syncState === 'waiting';
    if (busy) mzPackBusy[type] = syncState; else delete mzPackBusy[type];
    if (overlay) {
        overlay.classList.toggle('hidden', !busy);
        overlay.classList.toggle('waiting', syncState === 'waiting');
    }
    if (btn) btn.classList.toggle('updating', syncState === 'updating');
    if (!box) return;
    const html = note ? `<span class="card-update-text mz-card-note">${note}</span>`
        : syncState === 'updating' ? '<span class="card-sync-indicator updating"><i class="fas fa-circle-notch fa-spin"></i> جاري التحديث...</span>'
            : syncState === 'waiting' ? '<span class="card-sync-indicator waiting"><i class="far fa-clock"></i> في الانتظار...</span>'
                : mzPackFailed[type] ? `<span class="card-update-text mz-card-note">${mzPackFailed[type]}</span>`
                    : `<span class="card-update-text">آخر تحديث: <span id="lastUpdated${key}">${formatRelativeTimeArabic(mzPackTime(type))}</span></span>`;
    // النص نفسه لا يُكتب من جديد كل 15 ثانية (كانت الترجمة الإنجليزية تومض معه)
    if (box.dataset.now === html) return;
    box.dataset.now = html;
    box.innerHTML = html;
}

function updateCardTimestamps() {
    Object.keys(MZ_PACKS).forEach((type) => { if (!mzPackBusy[type]) setCardSyncState(type, 'idle'); });
}

// كل 15 ثانية: التوقيتات، والباقات التي فشل تحديثها
function refreshVisibleTimestamps() {
    if (document.hidden || currentScreenId !== 'dashboard-screen') return;
    updateCardTimestamps();
    mzRetryFailedPacks();
}
setInterval(refreshVisibleTimestamps, 15000);
document.addEventListener('visibilitychange', refreshVisibleTimestamps);
window.addEventListener('offline', () => { mzSawOffline = true; });
window.addEventListener('online', () => setTimeout(refreshVisibleTimestamps, 2500));

/** هل مرّت ساعتان على آخر تحديث لإحدى الباقات؟ (نفس قاعدة أندرويد: OPEN_REFRESH_AFTER_MS) */
const PACKAGES_STALE_AFTER_MS = 2 * 60 * 60 * 1000;
function packagesStale() {
    return Object.keys(MZ_PACKS).some((t) => Date.now() - mzPackTime(t) > PACKAGES_STALE_AFTER_MS);
}

/** تنزيل باقة من السيرفر: الأقسام ثم القائمة. المحفوظ يبقى حتى يصل الجديد سليماً. يعيد عدد المحتويات. */
async function mzPackDownload(type) {
    const pack = MZ_PACKS[type], timeKey = mizoAccKey('sp_last_updated_' + type);
    const cats = mzGetList(pack.cats, true);
    // الأقسام صغيرة وتصل أولاً: إن رُفضت لا تُرسل القائمة الكبيرة، وإن تأخرت لا ننتظرها
    await Promise.race([cats, new Promise((r) => setTimeout(r, 1500))]);
    const list = mzGetList(pack.list, true);
    list.catch(() => { });
    await cats;
    const count = (await list).length;
    localStorage.setItem(timeKey, String(Date.now()));
    return count;
}

/** السيرفر لا يرد، أو يرفض هذه الشبكة، أو معطل: بقية الباقات لا تُطلب الآن، فكل طلب مرفوض يطيل الحظر. */
function mzServerDown(e) {
    return !(e && e.badList) && (!(e && e.status) || mzRefusal(e.status) || e.status >= 500);
}

/** تحديث باقة مع مؤشر على بطاقتها. batch مشترك بين باقات الفتح: سيرفر لا يرد على الأولى لا يُنتظر مرتين أخريين. */
function mzRefreshPack(type, batch) {
    if (mzPackBusy[type]) return;
    const pack = MZ_PACKS[type], run = mzPackRun;
    setCardSyncState(type, 'waiting');
    mzPackChain = mzPackChain.then(async () => {
        if (run !== mzPackRun) return;
        const skipped = !!(batch && batch.down);
        let count = -1;
        if (!skipped) {
            setCardSyncState(type, 'updating');
            const slow = setTimeout(async () => {
                if (await mzSavedList(pack.list) && run === mzPackRun && mzPackBusy[type] === 'updating') {
                    setCardSyncState(type, 'updating', 'التحديث مستمر — اضغط لفتح النسخة المحفوظة');
                }
            }, SLOW_REFRESH_MS);
            try {
                count = await mzPackDownload(type);
            } catch (e) {
                console.warn('[Packs] ' + type, e && (e.status || e.message));
                if (batch && mzServerDown(e)) batch.down = true;
            }
            clearTimeout(slow);
        }
        const saved = count < 0 && await mzSavedList(pack.list);
        if (run !== mzPackRun) return;
        if (count >= 0) delete mzPackFailed[type];
        else {
            mzPackFailed[type] = saved ? 'تعذر التحديث - تُعرض آخر نسخة محفوظة' : 'تعذر التحديث - اضغط زر التحديث للمحاولة';
            mzQuietRetryAt = Date.now();
            if (navigator.onLine === false) mzSawOffline = true;
        }
        setCardSyncState(type, 'idle');
        if (count >= 0) {
            // عند الفتح تكفي البطاقة نفسها، والرسالة لمن ضغط زر التحديث. في الوسط ولمدة أطول: في الزاوية تغطيها أزرار البرنامج
            if (!batch) {
                showToast(count > 0 ? `تم تحديث باقة ${pack.name} بنجاح (${count.toLocaleString('en-US')} عنصر)`
                    : `تم تحديث باقة ${pack.name} بنجاح`, 'success', { position: 'top', timer: 4500 });
            }
            // القسم مفتوح وفشل تحميله قبل قليل: يُعرض الآن وحده
            if (catalogRetry && currentSortContext === type && ['live-screen', 'vod-screen'].includes(currentScreenId)) catalogRetry();
        } else if (!skipped) {
            // السبب الحقيقي مع الرسالة إن عُرف خلال ثوانٍ (رفض الشبكة، سيرفر متوقف، اشتراك منتهٍ)
            const why = await Promise.race([mzExplain(), new Promise((r) => setTimeout(r, 6000))]);
            if (run !== mzPackRun) return;
            const title = why ? ': ' + mzWhyText(why, 'login')[1] : '';
            showToast(mzL('تعذر تحديث باقة ' + pack.name + title, 'Could not update ' + pack.en + title), 'warning', { position: 'top', timer: why ? 7000 : 4500 });
        }
    }).catch((e) => console.warn('[Packs]', e));
}

/**
 * تحديث بلا مؤشر ولا رسائل: باقات أقدم من 12 ساعة (مرة كل 10 دقائق على الأكثر)، وباقات فشل تحديثها (again).
 * لا يعمل بلا إنترنت، ولا بعد أن رفض السيرفر هذه الشبكة قبل قليل: التكرار يطيل الحظر.
 */
function mzQuietRefresh(types, again) {
    if (navigator.onLine === false || !state.username || mzGuard.resting(mzHostNow())) return;
    const run = mzPackRun, batch = {};
    types.forEach((type) => {
        const key = mizoCacheUser() + type;
        if (mzPackBusy[type] || (!again && Date.now() - (mzQuietTries[key] || 0) < 10 * 60 * 1000)) return;
        mzQuietTries[key] = Date.now();
        mzPackChain = mzPackChain.then(async () => {
            if (run !== mzPackRun || batch.down || mzPackBusy[type]) return;
            try {
                await mzPackDownload(type);
                if (run === mzPackRun) delete mzPackFailed[type];
            } catch (e) {
                if (mzServerDown(e)) batch.down = true;
            }
            if (run === mzPackRun) updateCardTimestamps();
        }).catch(() => { });
    });
}

/** بعد فشل التحديث (السيرفر توقف دقائق، أو انقطع الإنترنت): محاولة هادئة فور عودة الشبكة، ثم كل 3 دقائق. */
function mzRetryFailedPacks() {
    const types = Object.keys(mzPackFailed);
    if (!types.length || Object.keys(mzPackBusy).length) return;
    if (navigator.onLine === false) { mzSawOffline = true; return; }
    if (!mzSawOffline && Date.now() - mzQuietRetryAt < 3 * 60 * 1000) return;
    mzSawOffline = false;
    mzQuietRetryAt = Date.now();
    mzQuietRefresh(types, true);
}

/** حساب آخر: ما بدأ للحساب السابق يتوقف، وبطاقاته تُنسى. */
function mzPacksReset() {
    mzPackRun++;
    mzPackChain = Promise.resolve();
    panelCancelAll();
    Object.keys(MZ_PACKS).forEach((t) => { delete mzPackBusy[t]; delete mzPackFailed[t]; });
}

/**
 * عند ظهور الرئيسية. التحديث الكامل بعد دخول أو تبديل حساب، أو عند فتح المشغل إن مرّت ساعتان على آخر تحديث (نفس
 * قاعدة أندرويد): كان الإجباري في كل فتح يُغرق السيرفر بستة طلبات ثقيلة فيُحظر عنوان الشبكة.
 */
function runSequentialAutoSync() {
    const opening = !window.hasPlayerInitialSyncRun;
    window.hasPlayerInitialSyncRun = true;
    let changed = false;
    try {
        changed = sessionStorage.getItem('sp_account_changed') === '1';
        if (changed) sessionStorage.removeItem('sp_account_changed');
    } catch (e) { }
    if (changed) mzPacksReset();
    const types = Object.keys(MZ_PACKS);
    if (!mzHostNow() || !state.username || !state.password || !(changed || (opening && packagesStale()))) {
        updateCardTimestamps();
        mzQuietRefresh(types.filter((t) => Date.now() - mzPackTime(t) > LIST_OLD_MS));
        return;
    }
    const batch = {};
    types.forEach((t) => mzRefreshPack(t, batch));
}

/** زر التحديث على البطاقة. */
function manualRefreshCategory(type, event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    if (!mzHostNow() || !state.username || !state.password) return;
    mzRefreshPack(type);
}

/**
 * بوابة واحدة لكل طلبات لوحة السيرفر — نفس القاعدة المطبّقة في تطبيق أندرويد.
 *
 * لوحات Xtream تحظر الـIP عند رشقات الطلبات، وقد تأكّد ذلك عملياً: حين يقع الحظر يفشل
 * المتصفح أيضاً على نفس الشبكة، ويزول بتغيير الإنترنت. برنامج الكمبيوتر كان يتصل باللوحة
 * مباشرة بلا أي تنظيم، ويطلق طلبين ثقيلين معاً عند التحديث.
 *
 * الحد هنا: اتصالان متزامنان كحد أقصى، وربع ثانية على الأقل بين بداية طلب وآخر
 * (أربعة طلبات في الثانية سقفاً للبرنامج كله). سقف لا يمكن تجاوزه من أي شاشة.
 */
var PANEL_MAX_CONCURRENT = 2;
var PANEL_MIN_GAP_MS = 250;
var panelActiveCount = 0;
var panelLastStartedAt = 0;
var panelWaitQueue = [];
/** آخر لحظة وصل فيها شيء من السيرفر، لأي طلب. */
var panelDataAt = 0;

function panelGatePump() {
    if (!panelWaitQueue.length || panelActiveCount >= PANEL_MAX_CONCURRENT) return;
    var wait = panelLastStartedAt + PANEL_MIN_GAP_MS - Date.now();
    if (wait > 0) {
        setTimeout(panelGatePump, wait);
        return;
    }
    panelLastStartedAt = Date.now();
    panelActiveCount++;
    var run = panelWaitQueue.shift();
    run();
}

/** يشغّل طلباً واحداً للوحة داخل البوابة، ويحجز مكانه حتى يكتمل. */
function panelRun(job) {
    return new Promise(function (resolve, reject) {
        panelWaitQueue.push(function () {
            const done = function () { panelActiveCount--; panelGatePump(); };
            job().then(function (v) { done(); resolve(v); }, function (e) { done(); reject(e); });
        });
        panelGatePump();
    });
}

/** ثوانٍ بلا أي بيانات جديدة قبل قطع الطلب. قائمة كبيرة على إنترنت بطيء تأخذ دقائق وهي سليمة. */
const PANEL_IDLE_MS = 25000;

/** طلبات الحساب السابق تتوقف عند تبديل الحساب، فلا تزاحم قوائم الجديد في البوابة. */
let panelEra = 0;
const panelOpen = new Set();
function panelCancelAll() {
    panelEra++;
    panelOpen.forEach(function (c) { try { c.abort(); } catch (e) { } });
    panelOpen.clear();
}

/**
 * طلب للوحة السيرفر عبر البوابة، دون استثناء. الرد يُقرأ كاملاً داخل البوابة: كانت تُفرج عن المكان عند أول بايت،
 * فتتداخل القوائم الكبيرة، وبلا أي مهلة: سيرفر يقبل الاتصال ولا يرد كان يترك الصفحة معلقة إلى الأبد.
 */
function panelFetch(url, options) {
    const era = panelEra;
    return panelRun(async function () {
        if (era !== panelEra) throw new Error('cancelled');
        const ctrl = new AbortController();
        panelOpen.add(ctrl);
        let timer = 0;
        const wait = function () { clearTimeout(timer); timer = setTimeout(function () { ctrl.abort(); }, PANEL_IDLE_MS); };
        const alive = function () { panelDataAt = Date.now(); wait(); };
        wait();
        try {
            const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
            alive();
            const parts = [], reader = res.body ? res.body.getReader() : null;
            while (reader) {
                const x = await reader.read();
                if (x.done) break;
                parts.push(x.value);
                alive();
            }
            if (mzRefusal(res.status)) mzGuard.apiRefused(url);
            else if (res.ok) mzGuard.apiOk(url);
            return {
                ok: res.ok, status: res.status,
                json: function () { return new Response(new Blob(parts)).json(); }
            };
        } finally {
            clearTimeout(timer);
            panelOpen.delete(ctrl);
        }
    }).catch(function (err) {
        // تعذّر الوصول للسيرفر: ربما غيّر المدير هوسته للتو، فنجلب القائمة (مرة في الدقيقة)
        if (era === panelEra) try { mzRefreshServerHosts(60 * 1000); } catch (e) { }
        throw err;
    });
}

async function proxyFetch(apiUrl, useCache = true) {
    if (useCache && fetchCache[apiUrl]) {
        const cacheEntry = fetchCache[apiUrl];
        if (Date.now() - cacheEntry.time < CACHE_TTL_MS) {
            try {
                const data = await cacheEntry.promise;
                return Array.isArray(data) ? [...data] : (data && typeof data === 'object' ? Object.assign({}, data) : data);
            } catch (e) {
                // Ignore and fetch again if promise failed
            }
        }
    }

    const targetUrl = getProxyUrl(apiUrl);
    const burstUrl = targetUrl + (targetUrl.includes('?') ? '&' : '?') + '_t=' + Date.now();

    const fetchPromise = panelFetch(burstUrl, { cache: 'no-store' }).then(async res => {
        if (!res.ok) {
            const errData = (await res.json().catch(() => null)) || {};
            throw Object.assign(new Error(errData.message || `HTTP ${res.status}`), { status: res.status });
        }
        const data = await res.json();
        if (data && data.error) {
            throw new Error(data.message || 'API error');
        }
        return data;
    });

    if (useCache) {
        for (const k in fetchCache) if (Date.now() - fetchCache[k].time > CACHE_TTL_MS) delete fetchCache[k];
        fetchCache[apiUrl] = { promise: fetchPromise, time: Date.now() };
    }

    try {
        const data = await fetchPromise;
        return Array.isArray(data) ? [...data] : (data && typeof data === 'object' ? Object.assign({}, data) : data);
    } catch (e) {
        if (useCache) delete fetchCache[apiUrl];
        throw e;
    }
}

// ==========================================
// 1. قوائم السيرفر وأقسامه: الذاكرة ثم القرص ثم السيرفر (نفس قواعد Xtream.fetchToCache في أندرويد)
// ==========================================
/**
 * صاحب القوائم المحفوظة: الحساب (السيرفر + المستخدم)، لا اسم المستخدم وحده. كان مستخدمان بنفس الاسم
 * في سيرفرين يريان قوائم بعض من الذاكرة.
 */
function mizoCacheUser() {
    let acc = '';
    try { acc = localStorage.getItem('sp_active_acc_id') || ''; } catch (e) { }
    return (acc || state.host || '') + '|' + (state.username || '');
}
/** قوائم الحساب المفتوح وأقسامه: { data, time }، وtime وقت وصولها من السيرفر لا وقت قراءتها من القرص. */
const globalStreamsCache = {};
const globalStreamsInFlight = {};

// القوائم محفوظة على القرص (IndexedDB) لتبقى بعد إغلاق البرنامج: عشرات آلاف العناصر لا تُحمَّل في كل فتح
const PERSIST_CACHE_DB = 'almezo_streams_cache';
const PERSIST_CACHE_STORE = 'catalogs';
/** لوحة تعيد بناء ذاكرتها ترد [] لحظات: لا نمحو بها قائمة سليمة، وتُقبل بعد ثلاثة أيام من الثبات. */
const LIST_EMPTY_TRUST_MS = 3 * 24 * 60 * 60 * 1000;

/** اتصال واحد بقاعدة القرص (كان كل طلب يفتح اتصالاً ولا يغلقه). */
let persistDb = null;
function openPersistCacheDb() {
    if (persistDb) return persistDb;
    persistDb = new Promise((resolve) => {
        const none = () => { persistDb = null; resolve(null); };
        try {
            if (!window.indexedDB) return resolve(null);
            const req = indexedDB.open(PERSIST_CACHE_DB, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(PERSIST_CACHE_STORE)) db.createObjectStore(PERSIST_CACHE_STORE);
            };
            req.onsuccess = () => {
                const db = req.result;
                db.onversionchange = db.onclose = () => { persistDb = null; try { db.close(); } catch (e) { } };
                resolve(db);
            };
            req.onerror = req.onblocked = none;
        } catch (e) {
            setTimeout(none, 0);
        }
    });
    return persistDb;
}

/** عملية واحدة على القرص. أي تعذر (قرص ممتلئ أو قاعدة تالفة) يعيد null، والقوائم تعمل من الذاكرة والسيرفر. */
async function mzListStore(mode, job) {
    const db = await openPersistCacheDb();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(PERSIST_CACHE_STORE, mode);
            const req = job(tx.objectStore(PERSIST_CACHE_STORE));
            tx.oncomplete = () => resolve((req && req.result) || null);
            tx.onerror = tx.onabort = () => resolve(null);
        } catch (e) {
            persistDb = null;
            resolve(null);
        }
    });
}

const mzListReads = {};
/** القائمة المحفوظة بأي عمر (الذاكرة ثم القرص)، أو null. بلا أي طلب للسيرفر. */
async function mzSavedList(action, owner) {
    const key = (owner || mizoCacheUser()) + '_' + action;
    if (!globalStreamsCache[key]) {
        if (!mzListReads[key]) mzListReads[key] = mzListStore('readonly', (s) => s.get(key));
        const p = await mzListReads[key];
        delete mzListReads[key];
        // ربما وصلت من السيرفر قائمة أحدث أثناء القراءة
        if (!globalStreamsCache[key] && p && Array.isArray(p.data) && p.data.length) globalStreamsCache[key] = { data: p.data, time: p.time || 0 };
    }
    return globalStreamsCache[key] || null;
}

/** رد القائمة سليم؟ بعض اللوحات ترد 200 برسالة خطأ أو برد فارغ لحظات، وكان ذلك يمحو كل القنوات أو الأفلام. */
function mzCheckList(data, saved) {
    const bad = (why) => Object.assign(new Error(why), { badList: true });
    const had = !!(saved && saved.data.length);
    if (Array.isArray(data)) {
        if (!data.length && had && Date.now() - saved.time < LIST_EMPTY_TRUST_MS) throw bad('empty list');
        return data;
    }
    // سيرفر بلا هذا النوع يرد {} أو null أو false: قسم فارغ لا خطأ
    if (!had && (!data || (typeof data === 'object' && !Object.keys(data).length))) return [];
    throw bad('bad list');
}

/**
 * قائمة أو أقسام. المحفوظ يُفتح فوراً مهما كان عمره ولا ينتظر السيرفر، والجديد (force) يحل محله فقط إذا وصل
 * كاملاً وسليماً: كان المحفوظ يُحذف أولاً، فإن تعذر السيرفر بقي العميل بلا قنوات ولا أفلام.
 */
async function mzGetList(action, force) {
    const owner = mizoCacheUser(), key = owner + '_' + action;
    const host = mzHostNow(), user = state.username, pass = state.password;
    const saved = await mzSavedList(action, owner);
    if (saved && !force) return saved.data;
    if (!host || !user) throw new Error('no account');
    if (!globalStreamsInFlight[key]) {
        const url = `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&action=${action}`;
        globalStreamsInFlight[key] = proxyFetch(url, false).then((data) => {
            const list = mzCheckList(data, saved), now = Date.now();
            if (owner === mizoCacheUser()) {
                // قوائم حساب آخر لا تبقى في الذاكرة
                Object.keys(globalStreamsCache).forEach((k) => { if (k.indexOf(owner + '_') !== 0) delete globalStreamsCache[k]; });
                globalStreamsCache[key] = { data: list, time: now };
            }
            mzListStore('readwrite', (s) => (list.length ? s.put({ data: list, time: now }, key) : s.delete(key)));
            return list;
        }).finally(() => { delete globalStreamsInFlight[key]; });
    }
    return globalStreamsInFlight[key];
}

function getAllStreamsForType(type, action) { return mzGetList(action, false); }

async function getAllCategoriesForType(type) {
    try { return await mzGetList((MZ_PACKS[type] || MZ_PACKS.series).cats, false); } catch (e) { return []; }
}

window.getAllStreamsForType = getAllStreamsForType;
window.getAllCategoriesForType = getAllCategoriesForType;
window.globalStreamsCache = globalStreamsCache;
window.proxyFetch = proxyFetch;

/** قوائم حسابات حُذفت من البرنامج، ومفاتيح النسخ القديمة، لا تبقى على القرص: كل قائمة قد تبلغ عشرات الميجابايت. */
async function mzTidyLists() {
    const keys = await mzListStore('readonly', (s) => s.getAllKeys());
    if (!keys || !keys.length) return;
    const own = new Set(getSavedAccounts().map((a) => a && a.id));
    own.add(mizoCacheUser().split('|')[0]);
    const old = keys.filter((k) => !own.has(String(k).split('|')[0]));
    if (old.length) await mzListStore('readwrite', (s) => { old.forEach((k) => s.delete(k)); });
}
setTimeout(() => { mzTidyLists().catch(() => { }); }, 45000);

// ==========================================
// 2. لماذا لم تُحمَّل القائمة أو الصفحة؟ (نفس PlayDoctor.explain في أندرويد)
// ==========================================
let mzExplained = null;
/** سؤال واحد عن الحساب، صالح دقيقة لكل الشاشات. يعيد null إن كان الحساب سليماً (تعثر عابر). */
function mzExplain() {
    const key = mizoCacheUser() + '|' + mzHostNow();
    if (mzExplained && mzExplained.key === key && Date.now() - mzExplained.at < 60 * 1000) return mzExplained.answer;
    const answer = (async () => {
        if (navigator.onLine === false) return { why: 'offline', code: 0 };
        await mzGuard.network();
        const r = await mzAskAccount(mzHostNow(), state.username, state.password, state.userInfo);
        if (r.info) mzSaveUserInfo(r.info);
        if (['blocked', 'unreach', 'server'].includes(r.why)) await mzRefreshServerHosts(0); // ربما غيّر المدير عنوان السيرفر
        return r.why === 'ok' || r.why === 'inuse' ? null : mzWithIsp(r);
    })().catch(() => null);
    mzExplained = { key, at: Date.now(), answer };
    return answer;
}
window.addEventListener('online', () => { mzExplained = null; });

/** ينادي done حين يعود الإنترنت فعلاً ما دام keep صحيحاً. السؤال صغير ولا يذهب إلى سيرفر الاشتراك. */
function mzWhenOnline(keep, done) {
    let timer = 0, busy = false, over = false;
    const soon = () => { clearTimeout(timer); timer = setTimeout(check, 1200); };
    const stop = () => { over = true; clearTimeout(timer); window.removeEventListener('online', soon); };
    async function check() {
        if (busy || over) return;
        if (!keep()) return stop();
        busy = true;
        const ok = await mzInternet();
        busy = false;
        if (over) return;
        if (!keep()) return stop();
        if (ok) { stop(); mzExplained = null; done(); return; }
        timer = setTimeout(check, 10000);
    }
    window.addEventListener('online', soon);
    timer = setTimeout(check, navigator.onLine === false ? 3000 : 10000);
}

/** أيقونة وعنوان وشرح لقائمة أو صفحة لم تُحمَّل: نص عام أولاً، ثم السبب الحقيقي حين يُعرف. */
function mzLoadFailWords(r) {
    if (!r) {
        return ['fa-triangle-exclamation', mzL('تعذر تحميل المحتوى من السيرفر', 'Could not load this from the server'),
            mzL('أعد المحاولة بعد قليل.', 'Try again in a little while.')];
    }
    const w = mzWhyText(r, 'login');
    if (r.why === 'offline') {
        w[2] = mzL('تحقق من الواي فاي أو كابل الإنترنت. يُعاد التحميل وحده فور عودة الإنترنت.',
            'Check your Wi-Fi or network cable. It loads by itself when the internet is back.');
    }
    return w;
}

function mzLoadFailHtml(r) {
    const [icon, title, text] = mzLoadFailWords(r);
    return `<div class="mz-load-fail" role="alert"><i class="fas ${icon}"></i><b>${title}</b><p>${text}</p>` +
        `<button type="button" class="mz-load-again"><i class="fas fa-rotate-right"></i> ${mzL('إعادة المحاولة', 'Try again')}</button></div>`;
}

/**
 * يعرض التعذر في box ثم سببه، ويعيد التحميل وحده حين يعود الإنترنت أو يتغير عنوان السيرفر.
 * mine() = ما زال هذا التعذر هو المعروض.
 */
function mzShowLoadFail(box, retry, mine, onWhy) {
    const host = mzHostNow();
    const draw = (r) => {
        const focused = box.contains(document.activeElement);
        box.innerHTML = mzLoadFailHtml(r);
        const again = box.querySelector('.mz-load-again');
        again.onclick = retry;
        if (focused) again.focus();
    };
    draw(null);
    mzExplain().then((r) => {
        if (!mine()) return;
        if (mzHostNow() !== host) { retry(); return; }
        if (onWhy) onWhy(r);
        if (r) draw(r);
        if (r && r.why === 'offline') mzWhenOnline(mine, retry);
    });
}

// ==========================================
// 3. الأقسام
// ==========================================
/** أقسام العنصر بلا تكرار: category_id هو نفسه أول category_ids في أغلب اللوحات، وكان العنصر يُعدّ مرتين. */
function mzCategoriesOf(s) {
    const out = new Set();
    if (s.category_id !== undefined && s.category_id !== null && s.category_id !== '') out.add(String(s.category_id));
    if (Array.isArray(s.category_ids)) s.category_ids.forEach((id) => out.add(String(id)));
    return out;
}
function mzInCategory(s, id) {
    return !!s && (String(s.category_id) === id || (Array.isArray(s.category_ids) && s.category_ids.some((c) => String(c) === id)));
}

async function loadCategories(action, type) {
    if (type === 'movies') type = 'vod';
    const pack = MZ_PACKS[type];
    const catalog = ++catalogRevision;
    const owner = mizoCacheUser();
    const valid = () => catalog === catalogRevision && owner === mizoCacheUser();
    clearCatalogItems();
    const initial = streamRevision;
    currentSortContext = type;
    showCatalogLoading(type);

    const container = document.getElementById(type === 'live' ? 'liveCategories' : 'vodCategories');
    container.innerHTML = '';
    const selections = new Map();
    const addCategory = (id, name, count, special) => {
        const el = document.createElement('div');
        el.className = 'list-item' + (special ? ' special-category' : '');
        el.innerHTML = `
            <span class="cat-name">${mzEsc(name)}</span>
            <span class="cat-count" data-cat-id="${mzEsc(id)}">${mzEsc(count)}</span>
        `;
        const select = (keepSearch) => {
            if (!valid()) return;
            if (id === 'moments') {
                if (window.MizoMoments) window.MizoMoments.open();
                return;
            }
            sessionStorage.setItem('sp_active_cat_' + type, id);
            container.querySelectorAll('.list-item').forEach(i => i.classList.remove('active'));
            el.classList.add('active');
            if (type === 'live' && !keepSearch) {
                const title = document.getElementById('liveItemsCategoryTitle');
                if (title) title.innerText = name || 'القنوات';
            }
            loadStreams(pack.list, id, type, keepSearch);
        };
        selections.set(el, select);
        el.onclick = () => select(false);
        container.appendChild(el);
    };

    // العدادات المحفوظة تظهر فوراً حتى تُحسب من القائمة نفسها
    const countsCacheKey = 'sp_counts_' + owner + '_' + type;
    const saved = (base) => { try { return JSON.parse(localStorage.getItem(base) || 'null'); } catch (e) { return null; } };
    const cachedCounts = saved(countsCacheKey) || {};
    const known = (id) => (cachedCounts[id] !== undefined && cachedCounts[id] !== null ? cachedCounts[id] : '');
    const kept = (base) => (saved(mizoAccKey('sp_' + base + '_' + type)) || []).length;
    addCategory('all', 'الكل', known('all'), true);
    addCategory('favs', 'المفضلة', kept('favs'), true);
    addCategory('continue', type === 'live' ? 'آخر القنوات المشاهدة' : 'متابعة المشاهدة', kept('continue'), true);
    if (type !== 'live') {
        addCategory('recent', 'المضافة حديثاً', known('recent'), true);
        addCategory('moments', '⭐ لحظاتي', window.MizoMoments ? window.MizoMoments.count() : 0, true);
    }

    let categories = [], failed = false;
    try {
        categories = await mzGetList(pack.cats, false);
    } catch (e) {
        console.warn('[Lists] ' + pack.cats, e && (e.status || e.message));
        failed = true;
        // الأقسام لم تصل لكن القائمة نفسها محفوظة: «الكل» والمفضلة والمضافة حديثاً تعمل بدل صفحة فارغة
        if (!await mzSavedList(pack.list, owner)) {
            if (valid() && streamRevision === initial) showCatalogFailure(type, () => loadCategories(action, type));
            return;
        }
    }
    if (!valid()) return;

    categories.forEach(cat => {
        if (!cat || cat.category_id === undefined || cat.category_id === null) return;
        const rawName = String(cat.category_name || '').trim();
        // خانة «المضافة حديثاً» الخاصة ثابتة، فلا تتكرر من السيرفر
        if (['LAST ADDED', 'المضافة حديثاً', 'المضاف حديثا'].includes(rawName.toUpperCase())) return;
        addCategory(cat.category_id, rawName, known(cat.category_id), false);
    });
    if (failed) {
        const again = document.createElement('div');
        again.className = 'list-item mz-cats-again';
        again.innerHTML = `<span class="cat-name"><i class="fas fa-rotate-right"></i> ${mzL('لم تصل بقية الأقسام، اضغط للمحاولة', 'Other categories did not load, press to retry')}</span>`;
        again.onclick = () => loadCategories(action, type);
        container.appendChild(again);
    }

    setTimeout(async () => {
        if (!valid()) return;
        await fetchCategoryCounts(type, container, valid);
        const list = globalStreamsCache[owner + '_' + pack.list];
        if (valid() && list && Date.now() - list.time > LIST_OLD_MS) mzQuietRefresh([type]);
    }, 1200);

    if (streamRevision !== initial) return;
    // الأفلام والمسلسلات تبدأ دائماً من «المضافة حديثاً» (switchTab)، والمباشر من آخر قسم فتحه العميل
    const savedCatId = sessionStorage.getItem('sp_active_cat_' + type);
    const rows = Array.from(selections.keys());
    const start = (savedCatId && rows.find(el => el.querySelector('.cat-count').getAttribute('data-cat-id') === String(savedCatId)))
        || rows.find(el => !el.classList.contains('special-category')) || rows[0];
    selections.get(start)(!!searchTerm);
}

/** عدد محتويات كل قسم من القائمة الكاملة، ويُحفظ ليظهر فوراً في الفتح التالي. */
async function fetchCategoryCounts(type, container, valid) {
    try {
        const owner = mizoCacheUser();
        const streams = await mzGetList(MZ_PACKS[type].list, false);
        if (!valid()) return;
        const counts = {}, ids = new Set();
        streams.forEach(s => {
            if (!s) return;
            ids.add(String(s.stream_id || s.series_id));
            mzCategoriesOf(s).forEach(id => { counts[id] = (counts[id] || 0) + 1; });
        });
        // عمل حُذف من السيرفر لا يُحسب: كان العداد يقول 2 والقائمة فارغة
        const kept = (base) => JSON.parse(localStorage.getItem(mizoAccKey(base + type)) || '[]').filter(id => ids.has(String(id))).length;
        counts.all = streams.length;
        counts.recent = Math.min(streams.length, RECENT_ITEMS_LIMIT);
        counts.favs = kept('sp_favs_');
        counts.continue = kept('sp_continue_');
        container.querySelectorAll('.cat-count').forEach(span => {
            const id = span.getAttribute('data-cat-id');
            if (id && id !== 'moments') span.innerText = counts[id] || 0;
        });
        localStorage.setItem('sp_counts_' + owner + '_' + type, JSON.stringify(counts));
    } catch (e) {
        console.warn('[Counts]', e && (e.status || e.message));
    }
}

// ==========================================
// 4. محتويات القسم
// ==========================================
function showCatalogLoading(type) {
    catalogPending = true;
    catalogRetry = null;
    if (searchTerm) return;
    disposeCatalog();
    const grid = document.getElementById(type === 'live' ? 'liveChannels' : 'vodGrid');
    if (!grid) return;
    const title = type === 'live' ? 'القنوات' : type === 'series' ? 'المسلسلات' : 'الأفلام';
    grid.innerHTML = '<div class="mz-load-wait" role="status"><i class="fas fa-spinner fa-spin"></i>' +
        '<div>جاري تحميل ' + title + '...</div></div>';
    getScrollTarget(type).scrollTop = 0;
}

function showCatalogFailure(type, retry) {
    catalogPending = false;
    const again = catalogRetry === retry;   // عاد من البحث: السبب المعروف يُرسم كما كان
    catalogRetry = retry;
    if (searchTerm) return;
    disposeCatalog();
    const box = document.getElementById(type === 'live' ? 'liveChannels' : 'vodGrid');
    if (!box) return;
    if (again && retry.why) {
        box.innerHTML = mzLoadFailHtml(retry.why);
        box.querySelector('.mz-load-again').onclick = retry;
        return;
    }
    mzShowLoadFail(box, retry, () => catalogRetry === retry && !searchTerm, (r) => { retry.why = r; });
}

function restoreCatalog(type) {
    searchResults = null;
    if (catalogPending) showCatalogLoading(type);
    else if (catalogRetry) showCatalogFailure(type, catalogRetry);
    else renderItems(currentItemsArray, type);
}

/** وقت إضافة العنصر بالمللي ثانية. بلا تاريخ: رقمه (الأحدث رقمه أكبر)، بعد كل ما له تاريخ. */
function mzAddedTime(item) {
    if (!item) return 0;
    const fallbackId = Number(item.stream_id || item.series_id || 0) || 0;
    const val = typeof item.added === 'string' ? item.added.trim() : item.added || item.last_modified;
    if (!val) return fallbackId;
    const num = Number(val);
    if (!isNaN(num)) return num < 100000000000 ? num * 1000 : num;
    return Date.parse(String(val).replace(' ', 'T')) || Date.parse(val) || fallbackId;
}
/** الأحدث أولاً. الوقت يُحسب مرة لكل عنصر، لا مع كل مقارنة (قائمة بثلاثين ألف عنصر كانت تجمّد الصفحة). */
function mzNewest(list) {
    return list.map(item => [mzAddedTime(item), item]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
}

async function loadStreams(action, categoryId, type, keepSearch = false) {
    mzCatalogCat = String(categoryId || '');
    if (!keepSearch) clearCatalogItems();
    const request = keepSearch ? ++streamRevision : streamRevision;
    const owner = mizoCacheUser();
    const valid = () => request === streamRevision && owner === mizoCacheUser();
    currentSortContext = type;
    const id = String(categoryId);
    const special = ['all', 'favs', 'continue', 'recent'].includes(id);

    showCatalogLoading(type);

    try {
        let items;
        const inCat = (all) => (special ? [...all] : all.filter(s => mzInCategory(s, id)));
        const loading = globalStreamsInFlight[owner + '_' + action];
        if (special || await mzSavedList(action, owner)) {
            items = inCat(await mzGetList(action, false));
        } else {
            // أول تحميل: القائمة الكاملة في الطريق وقد تأخذ دقائق على إنترنت بطيء، والقسم وحده يصل في ثوانٍ
            const full = loading ? await Promise.race([loading, new Promise(r => setTimeout(r, 4000))]) : null;
            if (!valid()) return;
            items = full ? inCat(full) : mzCheckList(await proxyFetch(`${mzHostNow()}/player_api.php?username=${encodeURIComponent(state.username)}` +
                `&password=${encodeURIComponent(state.password)}&action=${action}&category_id=${encodeURIComponent(id)}`), null);
        }
        if (!valid()) return;

        const list = type === 'live' ? 'liveCategories' : 'vodCategories';
        const activeCat = document.querySelector(`#${list} .list-item.active .cat-name`);
        const catName = activeCat ? activeCat.innerText : '';
        if (type === 'live' && catName && !searchTerm) {
            const titleEl = document.getElementById('liveItemsCategoryTitle');
            if (titleEl) titleEl.innerText = catName;
        }

        const idOf = (item) => String(item.stream_id || item.series_id);
        const stored = (base) => JSON.parse(localStorage.getItem(mizoAccKey(base + type)) || '[]').map(String);
        if (id === 'favs') {
            const favs = stored('sp_favs_');
            items = items.filter(item => favs.includes(idOf(item))).slice(0, 30);
        } else if (id === 'continue') {
            const cont = stored('sp_continue_');
            items = items.filter(item => cont.includes(idOf(item)));
            items.sort((a, b) => cont.indexOf(idOf(a)) - cont.indexOf(idOf(b)));
            items = items.slice(0, 30);
        } else if (id === 'recent') {
            items = mzNewest(items).slice(0, RECENT_ITEMS_LIMIT);
        } else if (/حديث|جديد|recent|added/i.test(catName)) {
            // قسم من السيرفر للجديد: الأحدث أولاً، كاملاً (كان يُقطع إلى 50 ويضيع الباقي)
            items = mzNewest(items);
        }

        originalItemsArray = items;
        currentItemsArray = [...items];
        currentSortContext = type;

        const badge = document.querySelector(`#${list} .list-item.active .cat-count`);
        if (badge) badge.innerText = items.length;
        try {
            const cKey = 'sp_counts_' + owner + '_' + type;
            const counts = JSON.parse(localStorage.getItem(cKey) || '{}');
            counts[id] = items.length;
            localStorage.setItem(cKey, JSON.stringify(counts));
        } catch (e) { }

        catalogPending = false;
        if (!searchTerm) renderItems(currentItemsArray, type);
    } catch (e) {
        if (!valid()) return;
        console.warn('[Lists] ' + action, e && (e.status || e.message));
        showCatalogFailure(type, () => loadStreams(action, categoryId, type));
    }
}

// ==========================================
// PLAYER LOGIC
// ==========================================
let art = null;
let hlsInstance = null;
let tsInstance = null;

// Track the current stream info for refreshing
let currentStreamInfo = null;

function openNativeFullscreen(el) {
    el = el || document.getElementById('fullscreenVideoModal') || document.documentElement;
    try {
        if (el.requestFullscreen) {
            el.requestFullscreen().catch(() => { });
        } else if (el.webkitRequestFullscreen) {
            el.webkitRequestFullscreen();
        } else if (el.msRequestFullscreen) {
            el.msRequestFullscreen();
        }
    } catch (e) {
        console.warn('Native fullscreen request failed', e);
    }
}

function exitNativeFullscreen() {
    // ملء الشاشة عندنا ثلاث طبقات: صنف الصفحة، وملء شاشة المتصفح، ونافذة إلكترون.
    // كان يُلغى الأول فقط فيبقى البرنامج ملء الشاشة بعد إغلاق الفيديو.
    try {
        const liveWrap = document.getElementById('livePlayerWrapper');
        if (liveWrap && liveWrap.classList.contains('live-fullscreen-mode')
            && typeof toggleLivePlayerFullscreen === 'function') {
            toggleLivePlayerFullscreen(false);
        }
    } catch (e) { }
    try {
        if (document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullScreenElement) {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch(() => { });
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            } else if (document.msExitFullscreen) {
                document.msExitFullscreen();
            }
        }
    } catch (e) { }
}

function toggleLivePlayerFullscreen(forceState) {
    const liveWrap = document.getElementById('livePlayerWrapper');
    if (!liveWrap) return;

    // في نظام أندرويد: الانتقال فوراً إلى مشغل ExoPlayer الأصيل الموحد بكامل كفاءته العتادية وواجهته
    const isAndroid = !!(window.AndroidNativeBridge || (window.AlMeZ0App && window.AlMeZ0App.isAndroid));
    if (isAndroid && currentStreamInfo && currentStreamInfo.type === 'live') {
        playCurrentLiveNative();
        return;
    }

    const currentlyFs = liveWrap.classList.contains('live-fullscreen-mode');
    const targetFs = (typeof forceState === 'boolean') ? forceState : !currentlyFs;

    const icon1 = document.getElementById('liveFullscreenIcon');
    const icon2 = document.getElementById('liveOverlayFsIcon');
    const customFsBtn = document.querySelector('.custom-vjs-fs-btn');

    if (targetFs) {
        liveWrap.classList.add('live-fullscreen-mode');
        document.body.classList.add('in-live-fullscreen');
        if (currentStreamInfo) showTvLiveOsd(currentStreamInfo.name, currentStreamInfo.icon);
        if (icon1) icon1.className = 'fas fa-compress';
        if (icon2) icon2.className = 'fas fa-compress';
        if (customFsBtn) {
            customFsBtn.innerHTML = '<i class="fas fa-compress"></i>';
            customFsBtn.title = 'تصغير الشاشة';
        }

        try {
            if (!document.fullscreenElement && !window.electronAPI && document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(() => { });
            }
        } catch (e) { }

        if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.setImmersiveFullscreen === 'function') {
            window.AndroidNativeBridge.setImmersiveFullscreen(true);
        }
    } else {
        liveWrap.classList.remove('live-fullscreen-mode');
        document.body.classList.remove('in-live-fullscreen');
        const card = document.getElementById('tvLiveOsdBar');
        if (card) card.classList.add('hidden');
        if (currentlyFs) mzFocusBack();
        if (icon1) icon1.className = 'fas fa-expand';
        if (icon2) icon2.className = 'fas fa-expand';
        if (customFsBtn) {
            customFsBtn.innerHTML = '<i class="fas fa-expand"></i>';
            customFsBtn.title = 'ملء الشاشة';
        }

        try {
            if (!window.electronAPI && (document.fullscreenElement || document.webkitFullscreenElement)) {
                if (document.exitFullscreen) document.exitFullscreen().catch(() => { });
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            }
        } catch (e) { }

        if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.setImmersiveFullscreen === 'function') {
            window.AndroidNativeBridge.setImmersiveFullscreen(false);
        }
    }
}

document.addEventListener('fullscreenchange', () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    const liveWrap = document.getElementById('livePlayerWrapper');
    if (!fsEl && !window.electronAPI && liveWrap && liveWrap.classList.contains('live-fullscreen-mode')) {
        toggleLivePlayerFullscreen(false);
    }
});

// Escape يخرج من ملء الشاشة (بقية اختصارات المشاهدة: onPlayerKey في محرك لوحة المفاتيح)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const liveWrap = document.getElementById('livePlayerWrapper');
        const inLiveFs = liveWrap && liveWrap.classList.contains('live-fullscreen-mode');
        const inVideoFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
        if (inLiveFs) {
            toggleLivePlayerFullscreen(false);
            e.preventDefault();
            e.stopPropagation();
        } else if (inVideoFs) {
            exitNativeFullscreen();
            e.preventDefault();
            e.stopPropagation();
        }
        // خارج ملء الشاشة: يكمل Escape طريقه المعتاد (الرجوع للشاشة السابقة)
    }
});

let closeBtnTimeout = null;

function resetCloseBtnInactivityTimer() {
    const btn = document.querySelector('.btn-close-video');
    if (!btn) return;

    btn.classList.remove('idle-hidden');
    clearTimeout(closeBtnTimeout);

    const modal = document.getElementById('fullscreenVideoModal');
    if (modal && !modal.classList.contains('hidden')) {
        closeBtnTimeout = setTimeout(() => {
            btn.classList.add('idle-hidden');
        }, 3000);
    }
}

// Show close button on mouse move, touch, or click
document.addEventListener('mousemove', resetCloseBtnInactivityTimer);
document.addEventListener('touchstart', resetCloseBtnInactivityTimer);
document.addEventListener('click', resetCloseBtnInactivityTimer);

// تشغيل فعلي للفيديو (أحداث الوسائط لا تصعد، فنلتقطها في مرحلة الالتقاط): آخر لحظة تشغيل،
// وأول تشغيل لمحتوى جديد يُعلن «يشاهد + الاسم». نفس تعريف أندرويد: يشاهد = اشتغل خلال آخر دقيقة.
(function () {
    const onPlay = (e) => {
        const v = e.target;
        if (!v || v.tagName !== 'VIDEO' || v.paused) return;
        window._mzLastPlayingAt = Date.now();
        if (window._mzPendingWatch) {
            window._mzNowWatching = window._mzPendingWatch;
            window._mzPendingWatch = '';
            try { mizoPlayerPing(true, window._mzNowWatching); } catch (err) { }
        }
    };
    try {
        document.addEventListener('playing', onPlay, true);
        document.addEventListener('timeupdate', onPlay, true);
    } catch (e) { }
})();

/** يشاهد فعلاً الآن؟ (فيديو اشتغل خلال آخر دقيقة) */
function mzWatchingNow() {
    return window._mzNowWatching && (Date.now() - (window._mzLastPlayingAt || 0)) < 60000 ? window._mzNowWatching : '';
}

/**
 * ما يُرسل لمركز العملاء الآن (نفس القاعدة للنبضة كل 3 دقائق والفحص كل 15 ثانية):
 * يشاهد = اسم المحتوى اللي اشتغل خلال آخر دقيقة. لو قلب لمحتوى جديد وهو يحمّل، لين دقيقة من
 * آخر تشغيل يبقى آخر ما أُرسل (ما يقفزش «يتصفح» أثناء التقليب)، وبعدها «يتصفح» (نفس أندرويد).
 */
function mzPresenceContent() {
    const w = mzWatchingNow();
    if (!w && window._mzPendingWatch && Date.now() - (window._mzLastPlayingAt || 0) < 60000) return window._mzLastReported || '';
    return w;
}

/** خرج من المشغل: بعد لحظات (لو ما فتحش محتوى ثاني) نبلغ مركز العملاء أنه رجع يتصفح */
function mzNoteStoppedWatching() {
    window._mzPendingWatch = '';
    if (!window._mzNowWatching) return;
    window._mzNowWatching = '';
    clearTimeout(window._mzStopWatchTimer);
    window._mzStopWatchTimer = setTimeout(() => {
        if (!window._mzNowWatching && !window._mzPendingWatch) mizoPlayerPing(true, '');
    }, 8000);
}

function closeFullscreenPlayer(isFromPopState = false) {
    try { mzNoteStoppedWatching(); } catch (e) { }
    try { if (window.MizoStreamStats) window.MizoStreamStats.end(true); } catch (e) { }
    try { if (window.MizoPip) window.MizoPip.close(); } catch (e) { }
    try { if (window.MizoWatchMode) window.MizoWatchMode.endSession(); } catch (e) { }
    if (typeof mzCancelNextCountdown === 'function') mzCancelNextCountdown();
    clearTimeout(closeBtnTimeout);
    clearTimeout(mizoPlayAdjacent.pending); // حلقة تالية مؤجلة لا تُفتح بعد إغلاق المشغل
    mizoPlayToken++; // ولا محاولة مؤجلة (رابط بديل/إعادة بعد انشغال) لتشغيل أُغلق
    if (window.vjsPlayer && currentStreamInfo && currentStreamInfo.type !== 'live') {
        try {
            const dur = window.vjsPlayer.duration();
            if (dur > 0) mzSaveProgress(currentStreamInfo.type, currentStreamInfo.id, window.vjsPlayer.currentTime(), dur);
        } catch (e) { }
    }
    if (window.MizoDL) window.MizoDL.afterStream();
    exitNativeFullscreen();
    mizoReleaseVideos();
    if (window.vjsPlayer) {
        try {
            window.vjsPlayer.pause();
            window.vjsPlayer.dispose();
        } catch (e) { }
        window.vjsPlayer = null;
    }
    if (art) {
        art.destroy(false);
        art = null;
    }
    // 💡 التعديل هنا: إيقاف وتدمير مكتبة HLS للفل سكرين بشكل صحيح
    if (window.hlsInstance) {
        try {
            window.hlsInstance.detachMedia();
            window.hlsInstance.destroy();
        } catch (e) { }
        window.hlsInstance = null;
    }
    const container = document.getElementById('fullscreenVideoContainer');
    if (container) container.innerHTML = '';

    const modal = document.getElementById('fullscreenVideoModal');
    const wasOpen = !!(modal && !modal.classList.contains('hidden'));
    if (modal) modal.classList.add('hidden');

    /*
     * الرجوع في التاريخ يُلغي حالة {modal:'fullscreen'} التي دفعناها عند فتح المشغل
     * بملء الشاشة — فقط إن كنا قد دفعناها فعلاً.
     *
     * كان history.back() يُنفَّذ بلا شرط، وتُستدعى هذه الدالة احتياطاً لإيقاف أي فيديو
     * من تسجيل الخروج ومن تبديل السيرفر والمشغل مغلق أصلاً، فيرجع المتصفح خطوة إلى
     * index.html ويخرج المستخدم من المشغل كلياً بدل أن تُفتح شاشة كود السيرفر أو
     * لوحة السيرفر الجديد.
     */
    const onFullscreenEntry = !!(history.state && history.state.modal === 'fullscreen');
    if (!isFromPopState && wasOpen && onFullscreenEntry) {
        history.back();
    }
    if (wasOpen) {
        mzMediaKeys(null);
        mzSeriesReturned();
        mzFocusBack();
    }
}

// Close player if user exits fullscreen via ESC key
// إلا لو الخروج من ملء الشاشة سببه النافذة العائمة (كروميوم يطلع منه وحده): كان يسكّر الفيلم
function mzFsExitIsPip() {
    try {
        if (document.pictureInPictureElement) return true;
        return !!(window.MizoPip && window.MizoPip.enteringRecently && window.MizoPip.enteringRecently());
    } catch (e) { return false; }
}
document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && !mzFsExitIsPip()) {
        const modal = document.getElementById('fullscreenVideoModal');
        if (modal && !modal.classList.contains('hidden')) {
            closeFullscreenPlayer();
        }
    }
});
document.addEventListener('webkitfullscreenchange', () => {
    if (!document.webkitFullscreenElement && !mzFsExitIsPip()) {
        const modal = document.getElementById('fullscreenVideoModal');
        if (modal && !modal.classList.contains('hidden')) {
            closeFullscreenPlayer();
        }
    }
});

function closeLivePlayer(clearSaved = true) {
    try { mzNoteStoppedWatching(); } catch (e) { }
    try { if (window.MizoStreamStats) window.MizoStreamStats.end(true); } catch (e) { }
    try { if (window.MizoPip) window.MizoPip.close(); } catch (e) { }
    try { if (window.MizoWatchMode) window.MizoWatchMode.endSession(); } catch (e) { }
    clearTimeout(mizoPlayAdjacent.pending);
    mizoPlayToken++;
    if (window.MizoDL) window.MizoDL.afterStream();
    // زر الإغلاق الأحمر في ملء الشاشة: يغلق القناة ويخرج من ملء الشاشة معاً، وكان يوقف
    // البث فقط فيبقى المستخدم أمام شاشة سوداء بملء الشاشة بلا قناة.
    const fsWrap = document.getElementById('livePlayerWrapper');
    if (fsWrap && fsWrap.classList.contains('live-fullscreen-mode')) {
        const onAndroid = !!(window.AndroidNativeBridge || (window.AlMeZ0App && window.AlMeZ0App.isAndroid));
        if (onAndroid) {
            // على أندرويد يفتح toggleLivePlayerFullscreen المشغل الأصلي، فنزيل الوضع يدوياً
            fsWrap.classList.remove('live-fullscreen-mode');
            document.body.classList.remove('in-live-fullscreen');
        } else {
            toggleLivePlayerFullscreen(false);
        }
    }
    mizoReleaseVideos();
    if (window.vjsPlayer) {
        try {
            window.vjsPlayer.pause();
            window.vjsPlayer.dispose();
        } catch (e) { }
        window.vjsPlayer = null;
    }
    if (art) {
        art.destroy(false);
        art = null;
    }
    // 💡 التعديل هنا: إيقاف وتدمير مكتبة HLS للبث المباشر بشكل صحيح ومنع عملها في الخلفية
    if (window.hlsInstance) {
        try {
            window.hlsInstance.detachMedia();
            window.hlsInstance.destroy();
        } catch (e) { }
        window.hlsInstance = null;
    }
    currentStreamInfo = null;
    mzMediaKeys(null);
    if (clearSaved) {
        sessionStorage.removeItem('sp_last_live_stream');
    }

    const topHeader = document.getElementById('playerTopHeader');
    if (topHeader) topHeader.classList.add('hidden');

    const liveWrap = document.getElementById('livePlayerWrapper');
    if (liveWrap) liveWrap.classList.remove('is-playing');

    const wrapper = document.getElementById('liveVideoContainer') || document.getElementById('livePlayerWrapper');
    if (wrapper) wrapper.innerHTML = '<div class="empty-state">اختر قناة لبدء المشاهدة</div>';

    const loadingOverlay = document.getElementById('liveChannelLoadingOverlay');
    if (loadingOverlay) loadingOverlay.classList.add('hidden');

    document.querySelectorAll('#liveChannels .list-item').forEach(i => i.classList.remove('active'));
}

function toggleCurrentLiveFavorite() {
    if (!currentStreamInfo || currentStreamInfo.type !== 'live') return;
    toggleFavorite(currentStreamInfo.id, 'live');
    const favsLive = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_live')) || '[]');
    const btnLiveFav = document.getElementById('btnLiveFav');
    if (btnLiveFav) {
        btnLiveFav.classList.toggle('active', favsLive.includes(String(currentStreamInfo.id)));
    }
}

// ==========================================
// ARABIC TRANSLATION HELPERS
// ==========================================
const genreDictionary = {
    'action': 'أكشن',
    'adventure': 'مغامرة',
    'animation': 'رسوم متحركة',
    'anime': 'أنمي',
    'comedy': 'كوميدي',
    'crime': 'جريمة',
    'documentary': 'وثائقي',
    'drama': 'دراما',
    'family': 'عائلي',
    'fantasy': 'فانتازيا',
    'history': 'تاريخي',
    'horror': 'رعب',
    'music': 'موسيقى',
    'musical': 'موسيقي',
    'mystery': 'غموض',
    'romance': 'رومانسي',
    'romantic': 'رومانسي',
    'sci-fi': 'خيال علمي',
    'science fiction': 'خيال علمي',
    'thriller': 'إثارة وتشويق',
    'war': 'حرب',
    'western': 'غرب أمريكي',
    'biography': 'سيرة ذاتية',
    'sport': 'رياضة',
    'sports': 'رياضة',
    'news': 'أخبار',
    'talk-show': 'برنامج حواري',
    'reality-tv': 'واقعي',
    'short': 'قصير'
};

const countryDictionary = {
    'united states of america': 'أمريكا',
    'united states': 'أمريكا',
    'usa': 'أمريكا',
    'united kingdom': 'بريطانيا',
    'uk': 'بريطانيا',
    'china': 'الصين',
    'france': 'فرنسا',
    'germany': 'ألمانيا',
    'italy': 'إيطاليا',
    'spain': 'إسبانيا',
    'canada': 'كندا',
    'japan': 'اليابان',
    'south korea': 'كوريا الجنوبية',
    'korea': 'كوريا',
    'india': 'الهند',
    'egypt': 'مصر',
    'turkey': 'تركيا',
    'lebanon': 'لبنان',
    'syria': 'سوريا',
    'saudi arabia': 'السعودية',
    'uae': 'الإمارات',
    'morocco': 'المغرب',
    'tunisia': 'تونس',
    'algeria': 'الجزائر',
    'mexico': 'المكسيك',
    'australia': 'أستراليا',
    'russia': 'روسيا'
};

function translateGenreAndCountry(genreStr, countryStr) {
    if (mzEn()) return { genre: String(genreStr || '').trim(), country: String(countryStr || '').trim() };
    let genres = [];
    if (genreStr) {
        genres = genreStr.split(/[,|\/]/).map(g => {
            const clean = g.trim().toLowerCase();
            return genreDictionary[clean] || g.trim();
        });
    }

    let countries = [];
    if (countryStr) {
        countries = countryStr.split(/[,|\/]/).map(c => {
            const clean = c.trim().toLowerCase();
            return countryDictionary[clean] || c.trim();
        });
    }

    return {
        genre: genres.join('، '),
        country: countries.join('، ')
    };
}

// تعريب القصص (نفس nat/Translate.java): النص في جسم طلب POST حتى لا تفشل القصص الطويلة، مع خادم ثانٍ
// احتياطي، وحفظ في الذاكرة. يعيد النص العربي، أو null إن فشلت كل المحاولات (لا نعرض قصة بغير العربية).
const mzTrCache = new Map();
function mzNeedsArabic(text) {
    let ar = 0, la = 0;
    for (const c of String(text || '')) {
        if (c >= '\u0600' && c <= '\u06FF') ar++;
        else if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) la++;
    }
    return la > ar;
}
function mzParseTranslate(d) {
    if (!Array.isArray(d) || !d.length) return null;
    const f = d[0];
    if (typeof f === 'string') return f;
    if (!Array.isArray(f)) return null;
    if (typeof f[0] === 'string') return f[0];
    const out = f.map(seg => (Array.isArray(seg) && typeof seg[0] === 'string') ? seg[0] : '').join('');
    return out || null;
}
async function translateToArabic(text) {
    if (!text || typeof text !== 'string') return null;
    const src = text.trim().slice(0, 4500);
    if (!src) return null;
    if (!mzNeedsArabic(src)) return src;
    if (mzTrCache.has(src)) return mzTrCache.get(src);
    // خادم لا يرد: التالي بعد 8 ثوانٍ (كانت القصة تبقى «جاري التحميل» بلا نهاية)
    const json = async (url, opts) => {
        const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 8000);
        try {
            const r = await fetch(url, Object.assign({ signal: ctrl.signal }, opts));
            return r.ok ? await r.json() : null;
        } finally {
            clearTimeout(timer);
        }
    };
    const post = (url) => json(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'q=' + encodeURIComponent(src)
    }).then(mzParseTranslate);
    const tries = [
        () => post('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=ar'),
        () => src.length > 1800 ? null : json('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ar&dt=t&q=' + encodeURIComponent(src))
            .then(d => (d && Array.isArray(d[0])) ? d[0].map(x => (x && x[0]) || '').join('') : null),
        () => post('https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=ar')
    ];
    for (const t of tries) {
        try {
            const out = await t();
            if (out && out.trim() && !mzNeedsArabic(out)) {
                const v = out.trim();
                mzTrCache.set(src, v);
                if (mzTrCache.size > 80) mzTrCache.delete(mzTrCache.keys().next().value);
                return v;
            }
        } catch (e) { /* الخادم التالي */ }
    }
    return null;
}

/**
 * يعرض قصة العمل بالعربية فقط: العربية كما هي، وغيرها تُعرّب، وإن فشل التعريب لا نعرض النص الأجنبي
 * (طلب الإدارة: «ممنوع الوصف يكون غير اللغة العربية»). token يمنع كتابة قصة عمل قديم فوق عمل فُتح بعده.
 */
let mzPlotToken = 0;
let mzPlotFromMeta = 0;
function mzShowArabicPlot(elId, rawPlot, emptyText) {
    const el = document.getElementById(elId);
    if (!el) return;
    const token = ++mzPlotToken;
    const src = document.getElementById(elId + 'Src');
    if (src) src.remove();
    const plot = (rawPlot && String(rawPlot).trim() && String(rawPlot).trim().toLowerCase() !== 'null') ? String(rawPlot).trim() : '';
    if (!plot) { el.innerText = emptyText; return; }
    if (mzEn() || !mzNeedsArabic(plot)) { el.innerText = plot; return; }
    el.innerText = 'جاري تعريب القصة...';
    translateToArabic(plot).then(ar => {
        if (token !== mzPlotToken || mzPlotFromMeta === token) return;
        el.innerText = ar || 'تعذّرت ترجمة القصة إلى العربية الآن.';
    }).catch(() => { if (token === mzPlotToken) el.innerText = 'تعذّرت ترجمة القصة إلى العربية الآن.'; });
}

// ==========================================
// صفحتا الفيلم والمسلسل (بالنمط السينمائي)
// ==========================================
/** رقم الصفحة المفتوحة: رد متأخر لعمل سابق لا يُكتب فوق عمل فُتح بعده. */
let mzDetailsNo = 0;

function mzSetText(id, text) {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
}

/** أول نص مفيد (اللوحات ترسل null كلمةً، وبعضها يرسل الأسماء مصفوفة). */
function mzFirstText() {
    for (const v of arguments) {
        const s = (Array.isArray(v) ? v.join('، ') : String(v === null || v === undefined ? '' : v)).trim();
        if (s && s.toLowerCase() !== 'null') return s;
    }
    return '';
}

/** تفاصيل عمل من السيرفر. تعثر عابر يُعاد وحده مرة (مثل أندرويد)، إلا الرفض الصريح: تكراره يطيل الحظر. */
async function mzGetInfo(query, here) {
    const url = `${mzHostNow()}/player_api.php?username=${encodeURIComponent(state.username)}&password=${encodeURIComponent(state.password)}&${query}`;
    const ask = async () => {
        const d = await proxyFetch(url);
        // حساب مرفوض يرد ببيانات الحساب بدل تفاصيل العمل
        if (d && typeof d === 'object' && (d.info || d.movie_data || d.episodes || !d.user_info)) return d;
        delete fetchCache[url];
        throw new Error('no details');
    };
    try {
        return await ask();
    } catch (e) {
        if (mzRefusal(e.status)) throw e;
        await new Promise((r) => setTimeout(r, 1500));
        if (!here()) throw e;
        return ask();
    }
}

/** صفحة عمل جديد: لا يبقى تحت عنوانه شيء من العمل السابق (قصته وممثلوه كانوا يبقون حتى يصل الرد، أو دائماً إن فشل). */
function mzDetailsBlank(p, name, cover) {
    const art = cover || 'photo/logo.ico';
    mzSetText(p + 'Title', name);
    const poster = document.getElementById(p + 'Poster');
    poster.onerror = () => { poster.onerror = null; poster.src = 'photo/logo.ico'; };
    poster.src = art;
    const back = document.getElementById(p + 'Backdrop');
    if (back) back.style.backgroundImage = `url('${mzCssUrl(art)}')`;
    mzSetText(p + 'Genre', '\u00A0');
    mzSetText(p + 'Rating', '...');
    mzSetText(p + 'Director', 'جاري التحميل...');
    mzSetText(p + 'Cast', 'جاري التحميل...');
    mzPlotToken++;
    const src = document.getElementById(p + 'PlotSrc');
    if (src) src.remove();
    mzSetText(p + 'Plot', 'جاري تحميل القصة...');
    const trailer = document.getElementById(p === 'movie' ? 'btnPlayMovieTrailer' : 'btnPlaySeriesTrailer');
    if (trailer) trailer.classList.add('hidden');
}

/** صورة خلفية العمل. من TMDB بعرض 1280: الأصلية تبلغ عدة ميجابايت بلا فرق يُرى خلف النص. */
function mzBackdropOf(info) {
    let b = info.backdrop_path;
    if (typeof b === 'string' && b.trim().startsWith('[')) { try { b = JSON.parse(b); } catch (e) { } }
    if (Array.isArray(b)) b = b.find((x) => x);
    b = mzFirstText(b);
    if (b.startsWith('/')) b = 'https://image.tmdb.org/t/p/w1280' + b;
    if (/^https?:/i.test(b)) return b.replace(/\/t\/p\/(?:w\d+|original)\//, '/t/p/w1280/');
    return mzFirstText(info.movie_image, info.cover_big, info.cover).replace(/\/t\/p\/(?:w\d+|original)\//, '/t/p/w780/');
}

/** ما يُعرض من التفاصيل في الصفحتين: الخلفية والإعلان والنوع والتقييم والمخرج والممثلون والقصة. */
function mzDetailsFill(p, id, name, info) {
    const series = p === 'series', type = series ? 'series' : 'vod';
    const back = mzBackdropOf(info), backEl = document.getElementById(p + 'Backdrop');
    if (back && backEl) backEl.style.backgroundImage = `url('${mzCssUrl(back)}')`;
    const trailer = document.getElementById(series ? 'btnPlaySeriesTrailer' : 'btnPlayMovieTrailer');
    if (trailer) {
        trailer.classList.remove('hidden');
        trailer.onclick = () => openTrailerModal(info.youtube_trailer || info.trailer, name);
    }
    const { genre, country } = translateGenreAndCountry(mzFirstText(info.genre), mzFirstText(info.country));
    mzSetText(p + 'Genre', series ? genre || 'مسلسل' : [genre || 'فيلم', mzFirstText(info.duration), country].filter(Boolean).join(' | '));
    let rating = mzItemRating({ rating: info.rating, rating_5based: info.rating_5based, stream_id: id }, type);
    if (!(rating > 0)) { // كان يظهر في بطاقة العمل ويغيب عن صفحته
        const listed = (originalItemsArray || []).find((it) => String((series ? it.series_id : it.stream_id) || '') === String(id));
        if (listed) rating = mzItemRating(listed, type);
    }
    mzSetText(p + 'Rating', rating > 0 ? String(rating) : 'غير متوفر');
    mzSetText(p + 'Director', mzFirstText(info.director, info.directors, info.directed_by) || 'غير معروف');
    mzSetText(p + 'Cast', mzFirstText(info.cast, info.actors, info.starring) || 'غير معروف');
    const plot = mzFirstText(info.plot, info.description, info.overview, info.story);
    mzShowArabicPlot(p + 'Plot', plot, 'لا توجد قصة متاحة.');
    mzEnrichDetails(p, id, name, Object.assign({}, info, { plot: plot }), p + 'Plot', p + 'Rating');
    // التقييم والسنة للبطاقات والترتيب بعد الرجوع للقائمة
    mzMetaSave(type, id, rating, mzFirstText(info.releaseDate, info.releasedate, info.release_date, info.year));
}

/** لم تصل التفاصيل: لا يبقى «جاري التحميل...»، والقصة والتقييم من TMDB بالاسم إن وُجدا. */
function mzDetailsMissing(p, id, name) {
    mzSetText(p + 'Genre', p === 'series' ? 'مسلسل' : 'فيلم');
    mzSetText(p + 'Rating', 'غير متوفر');
    mzSetText(p + 'Director', 'غير معروف');
    mzSetText(p + 'Cast', 'غير معروف');
    mzSetText(p + 'Plot', p === 'series' ? 'تعذر تحميل تفاصيل المسلسل الآن.' : 'تعذر تحميل تفاصيل الفيلم الآن، ويمكنك مشاهدته مباشرة.');
    mzEnrichDetails(p, id, name, {}, p + 'Plot', p + 'Rating');
}

/** زر القلب في صفحة العمل. */
function mzDetailsFav(btnId, id, type) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    const paint = () => btn.classList.toggle('active', JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_' + type)) || '[]').includes(String(id)));
    paint();
    btn.onclick = () => { toggleFavorite(id, type); paint(); };
}

async function showMovieDetails(movieId, name, cover, ext) {
    const no = ++mzDetailsNo, here = () => no === mzDetailsNo;
    sessionStorage.setItem('sp_current_screen', 'movie-details-screen');
    sessionStorage.setItem('sp_last_movie', JSON.stringify({ movieId, name, cover, ext }));
    showScreen('movie-details-screen');
    scrollToTopDetails();
    mzDetailsBlank('movie', name, cover);
    mzDetailsFav('btnMovieFav', movieId, 'vod');

    // قسم الأفلام المقترحة فوراً من نفس التصنيف
    const listed = (originalItemsArray || []).find(item => String(item.stream_id || '') === String(movieId));
    const catId = listed ? listed.category_id : null;
    renderPopularShelf('vod', movieId, catId);

    const watch = () => {
        document.getElementById('btnWatchMovie').onclick = () => playStream(movieId, 'vod', ext, name, cover);
        if (window.MizoDL) window.MizoDL.attachMovie(movieId, ext, name, cover);
    };
    watch();

    const load = async () => {
        let data;
        try {
            data = await mzGetInfo('action=get_vod_info&vod_id=' + encodeURIComponent(movieId), here);
        } catch (e) {
            console.warn('[Details]', e && (e.status || e.message));
            if (!here()) return;
            mzDetailsMissing('movie', movieId, name);
            const host = mzHostNow(), r = await mzExplain();
            if (!here()) return;
            if (mzHostNow() !== host) { load(); return; }
            // قصة وصلت من TMDB أهم من الرسالة
            const plot = document.getElementById('moviePlot');
            if (r && plot && mzPlotFromMeta !== mzPlotToken) { const w = mzLoadFailWords(r); plot.innerHTML = `<b>${w[1]}</b><br>${w[2]}`; }
            if (r && r.why === 'offline') mzWhenOnline(here, load);
            return;
        }
        if (!here()) return;
        const info = data.info || {}, file = data.movie_data || {};
        window.currentMediaDetails = { movieId, name, cover, ext, info, movie_data: file };
        if (file.container_extension && file.container_extension !== ext) {
            ext = file.container_extension;
            watch();
        }
        mzDetailsFill('movie', movieId, name, info);
        renderPopularShelf('vod', movieId, file.category_id || catId, mzFirstText(info.genre));
    };
    return load();
}

// ------------------------------------------------------------------ المسلسل: المواسم والحلقات

/** المسلسل المفتوح: { id, name, cover, seasons (الموسم → حلقاته), season, from, tabs, ranges, grid } */
let mzSeries = null;
/** موسم طويل: خمسون حلقة في كل مرة بأزرار «من 1 إلى 50» (نفس أندرويد). */
const EP_RANGE_FROM = 75, EP_RANGE = 50;

/** الحلقات حسب الموسم. أغلب اللوحات ترسلها {"1":[…]}، وبعضها مصفوفة أو كائناً داخل كائن (نفس seasonsOf في أندرويد). */
function mzSeasonsOf(data) {
    const out = new Map(), eps = data && data.episodes;
    const listOf = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []).filter((e) => e && typeof e === 'object');
    const add = (key, items) => {
        if (!items.length) return;
        const had = out.get(key);
        if (had) items.forEach((e) => had.push(e)); else out.set(key, items);
    };
    const seasonOf = (ep, none) => (ep && ep.season !== undefined && ep.season !== null && ep.season !== '' ? String(ep.season) : none);
    if (Array.isArray(eps)) {
        eps.forEach((x, i) => {
            if (Array.isArray(x)) { const l = listOf(x); add(seasonOf(l[0], String(i)), l); }
            else if (x && typeof x === 'object') add(seasonOf(x, '1'), [x]);
        });
    } else if (eps && typeof eps === 'object') {
        Object.keys(eps).forEach((k) => add(k, listOf(eps[k])));
    }
    const num = (k) => (/^\d+$/.test(k) ? Number(k) : 1e9);
    return new Map([...out].sort((a, b) => num(a[0]) - num(b[0]) || a[0].localeCompare(b[0])));
}

function mzEpisodeId(ep) { return ep.id || ep.stream_id || ep.episode_id || ''; }

/** رقم الحلقة كما يظهر على بطاقتها: العنوان دائماً «الحلقة X» (نفس cleanEpisodeTitle في أندرويد). */
function mzEpisodeNo(ep, fallback) {
    const t = String(ep.title || '');
    const m = /(?:s\d+[.\s_-]*)?e(\d+)/i.exec(t) || /\d+x(\d+)/i.exec(t) || /(?:الحلقة|حلقة)\s*(\d+)/.exec(t);
    const n = parseInt(m ? m[1] : String(ep.episode_num || '').replace(/\D/g, ''), 10);
    return n > 0 ? n : fallback;
}
window.mzEpisodeNo = mzEpisodeNo;

/** { season, index } التي يكمل منها العميل، أو null إن لم يشاهد شيئاً أو أنهى المسلسل (نفس resumePoint في أندرويد). */
function mzResumePoint(s) {
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
    let last = read(mizoAccKey('sp_series_at_' + s.id));
    if (!last) {
        const old = read('sp_series_last_ep_' + s.id);   // ما حفظته النسخ السابقة
        if (old && old.epId) last = { ep: String(old.epId) };
    }
    if (!last) return null;
    const keys = [...s.seasons.keys()];
    // الموسم المحفوظ أولاً ثم غيره (قد يغيّر السيرفر ترقيم المواسم)
    for (const key of keys.filter((k) => k === last.season).concat(keys.filter((k) => k !== last.season))) {
        const n = s.seasons.get(key).findIndex((e) => String(mzEpisodeId(e)) === last.ep);
        if (n < 0) continue;
        if (!last.done) return { season: key, index: n };
        // «انتهت» آخر حلقة في القائمة، وقد تكون القائمة ما نزّله العميل فقط: التالية من الموسم نفسه إن وُجدت
        if (n + 1 < s.seasons.get(key).length) return { season: key, index: n + 1 };
        const next = keys[keys.indexOf(key) + 1];
        return next === undefined ? null : { season: next, index: 0 };
    }
    return null;
}

/** آخر حلقة وصل إليها العميل في المسلسل، وبعد نهايتها التي تليها (نفس noteEpisode في أندرويد). */
function mzNoteEpisode(id, finished) {
    const s = window.mizoSeries;
    const i = s ? s.items.findIndex((e) => String(e.id) === String(id)) : -1;
    if (i < 0) return;
    const last = i >= s.items.length - 1;
    const mark = JSON.stringify({ ep: String(s.items[finished && !last ? i + 1 : i].id), season: s.season, done: !!(finished && last) });
    const key = mizoAccKey('sp_series_at_' + s.id);
    try { if (localStorage.getItem(key) !== mark) localStorage.setItem(key, mark); } catch (e) { }
}

/** الحساب صاحب الملف المنزّل الذي يعمل الآن، إن لم يكن الحساب المفتوح (رقمه هنا لمحتوى آخر). */
function mzForeignFile(type, id) {
    return type !== 'live' && window.MizoDL && window.MizoDL.ownerOf ? window.MizoDL.ownerOf(type, id) : '';
}
function mzProgressKey(type, id) {
    const base = `sp_progress_${type}_${id}`, owner = mzForeignFile(type, id);
    return owner ? base + '@' + owner : mizoAccKey(base);
}

/**
 * موضع المشاهدة. آخر دقيقة تعني أن العمل انتهى (نفس قاعدة أندرويد): يبدأ من أوله في المرة القادمة، والمسلسل
 * ينتقل إلى الحلقة التالية.
 */
function mzSaveProgress(type, id, at, dur) {
    if (type === 'live' || !(at > 10)) return;
    const over = dur > 0 && isFinite(dur) && dur - at <= 60;
    try {
        const key = mzProgressKey(type, id);
        if (over) localStorage.removeItem(key); else localStorage.setItem(key, at);
    } catch (e) { }
    if (type === 'series') mzNoteEpisode(id, over);
}

function mzEpisodeSecs(ep) {
    const info = ep.info || {}, n = Number(info.duration_secs);
    if (n > 0) return n;
    const m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(String(info.duration || '').trim());
    return m ? m[1] * 3600 + m[2] * 60 + Number(m[3]) : 0;
}

/** يشغّل حلقة ومعها بقية حلقات الموسم، لأزرار السابقة والتالية. */
function mzPlayEpisode(s, season, index) {
    const list = s.seasons.get(season) || [], id = list[index] && mzEpisodeId(list[index]);
    if (!id) { showToast('بيانات الحلقة غير صالحة', 'error'); return; }
    recordContinueWatching(s.id, 'series');
    const items = list.map((e, i) => ({
        id: mzEpisodeId(e), ext: e.container_extension || 'mp4', title: s.name + ' - الحلقة ' + mzEpisodeNo(e, i + 1),
        cover: (e.info && e.info.movie_image) || s.cover
    })).filter((e) => e.id);
    const at = items.findIndex((e) => String(e.id) === String(id));
    window.mizoSeries = { id: String(s.id), season, items };
    mizoSetQueue('series', items, at);
    playStream(id, 'series', items[at].ext, items[at].title, items[at].cover);
}

function mzDrawSeason(s, season) {
    s.season = season;
    s.tabs.querySelectorAll('.season-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.season === season));
    const list = s.seasons.get(season) || [], long = list.length > EP_RANGE_FROM;
    s.ranges.innerHTML = '';
    s.ranges.classList.toggle('hidden', !long);
    for (let from = 0; long && from < list.length; from += EP_RANGE) {
        const end = Math.min(list.length, from + EP_RANGE), b = document.createElement('button');
        const a = mzEpisodeNo(list[from], from + 1), z = mzEpisodeNo(list[end - 1], end);
        b.type = 'button';
        b.className = 'season-tab-btn mz-ep-range';
        b.dataset.from = from;
        b.textContent = mzL('من ' + a + ' إلى ' + z, a + ' – ' + z);
        b.onclick = () => mzDrawEpisodes(s, from);
        s.ranges.appendChild(b);
    }
    const at = mzResumePoint(s), start = long && at && at.season === season ? Math.floor(at.index / EP_RANGE) * EP_RANGE : 0;
    mzDrawEpisodes(s, start);
}

function mzDrawEpisodes(s, from) {
    s.from = from;
    const list = s.seasons.get(s.season) || [];
    const end = list.length > EP_RANGE_FROM ? Math.min(list.length, from + EP_RANGE) : list.length;
    s.ranges.querySelectorAll('.mz-ep-range').forEach((b) => b.classList.toggle('active', Number(b.dataset.from) === from));
    s.grid.innerHTML = '';
    const season = s.season;
    for (let i = from; i < end; i++) {
        const ep = list[i], info = ep.info || {}, no = mzEpisodeNo(ep, i + 1), title = 'الحلقة ' + no;
        const secs = mzEpisodeSecs(ep), seen = parseFloat(localStorage.getItem(mizoAccKey('sp_progress_series_' + mzEpisodeId(ep))) || '0');
        const card = document.createElement('div');
        card.className = 'episode-card';
        card.innerHTML = `
            <div class="episode-thumb-box">
                <img src="${mzEsc(info.movie_image || s.cover || 'photo/logo.ico')}" class="episode-thumb-img" loading="lazy" data-fallback="${mzEsc(s.cover || 'photo/logo.ico')}" onerror="this.onerror=null;this.src=this.dataset.fallback" alt="${title}">
                <div class="episode-play-overlay">
                    <div class="episode-play-icon"><i class="fas fa-play"></i></div>
                </div>
                <span class="episode-badge">${no}</span>
                ${secs > 0 && seen > 0 ? `<span class="mz-ep-seen"><i style="width:${Math.max(3, Math.min(100, Math.round(seen / secs * 100)))}%"></i></span>` : ''}
            </div>
            <div class="episode-info-box">
                <div class="episode-card-title" title="${title}">${title}</div>
                ${info.duration ? `<div class="episode-card-duration"><i class="far fa-clock"></i> ${mzEsc(info.duration)}</div>` : ''}
            </div>
        `;
        card.onclick = () => mzPlayEpisode(s, season, i);
        s.grid.appendChild(card);
    }
    if (window.MizoDL) window.MizoDL.attachSeason(s.id, s.name, season, list, s.cover, s.grid, s.tabs, from);
}

/** زر «متابعة: الموسم 1 · الحلقة 5». */
function mzPaintResume(s) {
    const btn = document.getElementById('btnSeriesResume');
    if (!btn) return;
    const at = s ? mzResumePoint(s) : null, ep = at && s.seasons.get(at.season)[at.index];
    btn.classList.toggle('hidden', !ep);
    if (!ep) return;
    const no = mzEpisodeNo(ep, at.index + 1);
    btn.querySelector('span').textContent = mzL('متابعة: الموسم ' + at.season + ' · الحلقة ' + no, 'Continue: Season ' + at.season + ' · Episode ' + no);
    btn.onclick = () => {
        if (at.season !== s.season) mzDrawSeason(s, at.season);
        mzPlayEpisode(s, at.season, at.index);
    };
}

/** بعد الرجوع من المشغل: زر المتابعة وأشرطة ما شوهد من كل حلقة. */
function mzSeriesReturned() {
    const s = mzSeries;
    if (!s || !s.seasons || currentScreenId !== 'series-details-screen') return;
    mzPaintResume(s);
    mzDrawEpisodes(s, s.from);
}

async function showSeriesDetails(seriesId, name, cover) {
    const no = ++mzDetailsNo, here = () => no === mzDetailsNo;
    sessionStorage.setItem('sp_current_screen', 'series-details-screen');
    sessionStorage.setItem('sp_last_series', JSON.stringify({ seriesId, name, cover }));
    showScreen('series-details-screen');
    scrollToTopDetails();
    mzDetailsBlank('series', name, cover);
    mzSetText('seriesTitleBottom', name);
    mzDetailsFav('btnSeriesFav', seriesId, 'series');
    mzSeries = null;
    mzPaintResume(null);

    // قسم المسلسلات المقترحة فوراً من نفس التصنيف
    const listed = (originalItemsArray || []).find(item => String(item.series_id || '') === String(seriesId));
    const catId = listed ? listed.category_id : null;
    renderPopularShelf('series', seriesId, catId);

    const container = document.getElementById('seasonsContainer');
    const load = async () => {
        container.innerHTML = '<div class="empty-state" style="margin-top: 50px;">جاري تحميل الحلقات...</div>';
        let data;
        try {
            data = await mzGetInfo('action=get_series_info&series_id=' + encodeURIComponent(seriesId), here);
        } catch (e) {
            console.warn('[Details]', e && (e.status || e.message));
            if (!here()) return;
            mzDetailsMissing('series', seriesId, name);
            mzShowLoadFail(container, load, () => here() && !!container.querySelector('.mz-load-fail'));
            return;
        }
        if (!here()) return;
        const info = data.info || {};
        mzDetailsFill('series', seriesId, name, info);
        renderPopularShelf('series', seriesId, info.category_id || catId, mzFirstText(info.genre));

        const seasons = mzSeasonsOf(data);
        container.innerHTML = '';
        if (!seasons.size) {
            container.innerHTML = '<div class="empty-state">لا توجد حلقات لهذا المسلسل في السيرفر حتى الآن</div>';
            return;
        }
        const box = (cls) => { const d = document.createElement('div'); d.className = cls; container.appendChild(d); return d; };
        const s = mzSeries = { id: seriesId, name, cover, seasons, tabs: box('seasons-tabs-wrapper'), ranges: box('seasons-tabs-wrapper mz-ep-ranges hidden'), grid: box('episodes-grid') };
        const keys = [...seasons.keys()];
        keys.forEach((key) => {
            const tab = document.createElement('button');
            tab.className = 'season-tab-btn';
            tab.dataset.season = key;
            tab.innerHTML = `<i class="fas fa-layer-group"></i> موسم ${mzEsc(key)} <span class="season-count-pill">${seasons.get(key).length}</span>`;
            tab.onclick = () => mzDrawSeason(s, key);
            s.tabs.appendChild(tab);
        });
        // الموسم الذي وصل إليه العميل، وإلا أول موسم فعلي (الموسم 0 حلقات خاصة)
        const at = mzResumePoint(s);
        mzDrawSeason(s, at ? at.season : keys[0] === '0' && keys.length > 1 ? keys[1] : keys[0]);
        mzPaintResume(s);
    };
    return load();
}

// ==========================================
// POPULAR SHELF & CINEMATIC HELPERS
// ==========================================
function renderPopularShelf(type, currentId, targetCategoryId, genreText) {
    const containerId = type === 'vod' ? 'popularMoviesGrid' : 'popularSeriesGrid';
    const sectionId = type === 'vod' ? 'moviePopularSection' : 'seriesPopularSection';
    const container = document.getElementById(containerId);
    const section = document.getElementById(sectionId);
    if (!container || !section) return;

    let sourceItems = (originalItemsArray && originalItemsArray.length > 0) ? originalItemsArray : (currentItemsArray || []);

    // تحديد العمل الحالي لمعرفة تصنيفه
    let currentItem = sourceItems.find(item => String(item.stream_id || item.series_id || '') === String(currentId));
    let catId = targetCategoryId || (currentItem ? currentItem.category_id : null);

    // فلترة العنصر الحالي حتى لا يتكرر
    let candidateItems = sourceItems.filter(item => {
        const itemId = String(item.stream_id || item.series_id || '');
        return itemId && itemId !== String(currentId);
    });

    if (candidateItems.length === 0) {
        section.style.display = 'none';
        return;
    }

    // مطابقة ذكية حسب التصنيف (شرط المستخدم: عند اختيار فيلم أكشن تكون الاقتراحات لنفس التصنيف):
    // 1. الأولوية الأولى: الأعمال من نفس التصنيف المختار (category_id)
    let categoryMatches = [];
    if (catId) {
        categoryMatches = candidateItems.filter(item => {
            if (String(item.category_id) === String(catId)) return true;
            if (item.category_ids && Array.isArray(item.category_ids) && item.category_ids.some(cid => String(cid) === String(catId))) return true;
            return false;
        });
    }

    // 2. الأولوية الثانية: مطابقة الكلمات الدلالية لنوع العمل (Genre)
    let genreMatches = [];
    if (genreText && typeof genreText === 'string') {
        const normGenre = genreText.toLowerCase();
        const keywords = normGenre.split(/[\s,/|]+/).filter(k => k.length > 2);
        if (keywords.length > 0) {
            genreMatches = candidateItems.filter(item => {
                const itemName = (item.name || '').toLowerCase();
                return keywords.some(k => itemName.includes(k));
            });
        }
    }

    // تجميع الاقتراحات بحيث تكون أعمال نفس التصنيف في المقدمة دائماً
    let sortedCandidates = [];
    const seenIds = new Set();

    [...categoryMatches, ...genreMatches, ...candidateItems].forEach(item => {
        const itemId = String(item.stream_id || item.series_id || '');
        if (itemId && !seenIds.has(itemId)) {
            seenIds.add(itemId);
            sortedCandidates.push(item);
        }
    });

    if (sortedCandidates.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'flex';
    mzDrawPopular(type, container, sortedCandidates.slice(0, 18));
    // نوع العمل من TMDB (contentMeta): أعمال من نفس النوع أولاً، بعد ظهور القائمة الفورية (نفس Related.java)
    if (genreText !== undefined) mzRankPopular(type, currentId, currentItem, genreText, catId, sortedCandidates, container);
}

/** يرسم بطاقات شريط الرائجة: التقييم أعلى الملصق وسنة الإصدار أسفله (ملاحظة المجرّبين 2026-12-24). */
function mzDrawPopular(type, container, displayItems) {
    const mType = type === 'vod' ? 'vod' : 'series';
    container.innerHTML = '';
    container.scrollLeft = 0;
    displayItems.forEach(item => {
        const id = item.stream_id || item.series_id;
        const name = item.name || '';
        const cover = item.stream_icon || item.cover || 'photo/logo.ico';
        const r = mzItemRating(item, mType);
        const rating = r > 0 ? (r === Math.floor(r) ? String(r) : r.toFixed(1)) : null;
        const year = mzItemYear(item, mType);
        const ext = item.container_extension || 'mp4';

        const card = document.createElement('div');
        card.className = 'popular-card';
        card.innerHTML = `
            <div class="popular-card-poster-wrap">
                <img src="${mzEsc(cover)}" class="popular-card-poster" loading="lazy" onerror="this.onerror=null;this.src='${OFFSCREEN_IMG_PLACEHOLDER}'" alt="${mzEsc(name)}">
                ${rating ? `<div class="popular-card-badge"><i class="fas fa-star"></i> ${mzEsc(rating)}</div>` : ''}
                ${year ? `<div class="popular-card-year">${year}</div>` : ''}
            </div>
            <div class="popular-card-title" title="${mzEsc(name)}">${mzEsc(name)}</div>
        `;

        card.onclick = () => {
            scrollToTopDetails();
            if (type === 'vod') {
                showMovieDetails(id, name, cover, ext);
            } else {
                showSeriesDetails(id, name, cover);
            }
        };

        container.appendChild(card);
    });
}

// نافذة عرض الإعلان الترويجي (Trailer Modal)
/**
 * فتح الإعلان الترويجي في المتصفح الخارجي — نفس سلوك تطبيق أندرويد
 * (MovieDetailsActivity.openTrailer يستدعي Intent.ACTION_VIEW).
 *
 * التضمين داخل نافذة كان يفشل بالخطأ 153 من يوتيوب، ومعناه أن صاحب الفيديو منع التضمين،
 * وهو شائع جداً في إعلانات الأفلام الرسمية. فتحه خارجياً يعمل دائماً بلا أخطاء.
 */
function openTrailerModal(trailerKey, title) {
    let url = '';
    if (trailerKey && typeof trailerKey === 'string' && trailerKey.trim() !== '' && trailerKey.trim() !== 'null') {
        const key = trailerKey.trim();
        url = key.startsWith('http') ? key : ('https://www.youtube.com/watch?v=' + key);
    } else {
        url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent((title || '') + ' trailer اعلان');
    }

    if (window.AlMeZ0App && typeof window.AlMeZ0App.openExternal === 'function') {
        window.AlMeZ0App.openExternal(url);
    } else {
        window.open(url, '_blank');
    }
}

function closeTrailerModal() {
    const modal = document.getElementById('trailerModal');
    const videoWrap = document.getElementById('trailerVideoWrapper');
    if (videoWrap) videoWrap.innerHTML = '';
    if (modal) modal.classList.add('hidden');
}

// التحكم بالصعود للأعلى
function scrollToTopDetails() {
    const movieScreen = document.getElementById('movie-details-screen');
    const seriesScreen = document.getElementById('series-details-screen');
    if (movieScreen && !movieScreen.classList.contains('hidden')) {
        movieScreen.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (seriesScreen && !seriesScreen.classList.contains('hidden')) {
        seriesScreen.scrollTo({ top: 0, behavior: 'smooth' });
    }
    const btn = document.getElementById('btnScrollTop');
    if (btn) btn.classList.add('hidden');
}

function initScrollTopListener() {
    const btn = document.getElementById('btnScrollTop');
    if (!btn) return;

    const checkScroll = (screenEl) => {
        // إذا كانت الشاشة مخفية، اخفِ الزر فوراً لمنع بقائه عالقاً
        if (!screenEl || screenEl.classList.contains('hidden')) {
            btn.classList.add('hidden');
            return;
        }
        if (screenEl.scrollTop > 180) {
            btn.classList.remove('hidden');
        } else {
            btn.classList.add('hidden');
        }
    };

    const movieScreen = document.getElementById('movie-details-screen');
    const seriesScreen = document.getElementById('series-details-screen');

    if (movieScreen) {
        movieScreen.addEventListener('scroll', () => checkScroll(movieScreen), { passive: true });
    }
    if (seriesScreen) {
        seriesScreen.addEventListener('scroll', () => checkScroll(seriesScreen), { passive: true });
    }
}

function togglePasswordVisibility() {
    const passwordInput = document.getElementById('password');
    const toggleIcon = document.getElementById('togglePasswordIcon');
    if (passwordInput.type === 'password') {
        passwordInput.type = 'text';
        toggleIcon.classList.remove('fa-eye');
        toggleIcon.classList.add('fa-eye-slash');
    } else {
        passwordInput.type = 'password';
        toggleIcon.classList.remove('fa-eye-slash');
        toggleIcon.classList.add('fa-eye');
    }
}

// ==========================================
// ADVANCED UI: HIDE NAMES & SORT MODAL
// ==========================================
let currentSortContext = 'vod';
let currentItemsArray = [];
let originalItemsArray = [];

function toggleHideNames() {
    const grid = document.getElementById('vodGrid');
    if (grid) {
        grid.classList.toggle('hide-vod-names');
        if (activeCatalog && activeCatalog.schedule) activeCatalog.schedule();
    }
}

function openSortModal(context) {
    if (context === 'vod' && state.activeTab === 'series') context = 'series';
    currentSortContext = context;

    // Hide 'Recently Added' option for live TV
    // القنوات بلا «المضافة حديثاً» ولا تقييم ولا سنة إصدار
    const vodOnly = ['sortOptionAdded', 'sortOptionRating', 'sortOptionYear'];
    vodOnly.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = context === 'live' ? 'none' : ''; });
    if (context === 'live') {
        const checkedOption = document.querySelector('input[name="sortOption"]:checked');
        if (checkedOption && ['added', 'rating', 'year'].includes(checkedOption.value)) {
            document.querySelector('input[name="sortOption"][value="default"]').checked = true;
        }
    }

    document.getElementById('sortModal').classList.remove('hidden');
}

function applySort() {
    const option = document.querySelector('input[name="sortOption"]:checked').value;
    document.getElementById('sortModal').classList.add('hidden');

    const source = searchTerm ? (searchResults || []) : originalItemsArray;
    if (!source.length) return;

    let sorted = [...source];

    if (option === 'default') {
        sorted = [...source];
    } else if (option === 'added') {
        const parseAddedTime = (item) => {
            if (!item) return 0;
            const val = item.added;
            const fallbackId = Number(item.stream_id || item.series_id || 0) || 0;
            if (!val) return fallbackId;
            if (typeof val === 'number') {
                return val < 100000000000 ? val * 1000 : val;
            }
            if (typeof val === 'string') {
                const trimmed = val.trim();
                if (!isNaN(trimmed)) {
                    const num = Number(trimmed);
                    return num < 100000000000 ? num * 1000 : num;
                }
                const parsedIso = Date.parse(trimmed.replace(' ', 'T'));
                if (!isNaN(parsedIso)) return parsedIso;
                const parsedDirect = Date.parse(trimmed);
                if (!isNaN(parsedDirect)) return parsedDirect;
            }
            return fallbackId;
        };

        sorted.sort((a, b) => parseAddedTime(b) - parseAddedTime(a));
    } else if (option === 'asc') {
        sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (option === 'desc') {
        sorted.sort((a, b) => (b.name || '').localeCompare(a.name || ''));
    } else if (option === 'rating' || option === 'year') {
        // الأعلى تقييماً / الأحدث إصداراً أولاً، والأعمال بلا تقييم أو بلا سنة في الآخر بترتيبها الأصلي
        const ctx = currentSortContext;
        const val = option === 'rating' ? (x => mzItemRating(x, ctx)) : (x => mzItemYear(x, ctx));
        const keyed = sorted.map((x, i) => ({ x, i, v: val(x) }));
        keyed.sort((a, b) => (b.v - a.v) || (a.i - b.i));
        sorted = keyed.map(k => k.x);
    }

    if (!searchTerm) currentItemsArray = sorted;
    renderItems(sorted, currentSortContext);
}

// ==========================================
// IMAGE MEMORY UNLOAD ENGINE
// تفريغ ذاكرة صور (bitmaps) البطاقات/القنوات البعيدة تماماً عن منطقة الرؤية أثناء التمرير
// الطويل في قوائم تضم آلاف العناصر، مع إبقاء بنية البطاقة كما هي كي تعود فوراً بلا أي قفزة
// أو فقدان لموضع التمرير عند العودة إليها. هذا يحل مشكلة تراكم ذاكرة الصور على الأجهزة
// ضعيفة الرام دون المخاطرة بحذف عناصر DOM فعلياً (وهو ما قد يكسر التمرير للخلف).
// ==========================================
const OFFSCREEN_IMG_PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBTAA7';

// صورة SVG شفافة مقاسها الذاتي 2×3 تُستخدم لإعطاء صندوق شعار القناة نفس نسبة ملصق الفيلم.
// الصور ذات المقاس الذاتي تُحسب في ارتفاع صفوف الـ Grid على كل إصدارات WebView، بعكس
// aspect-ratio أو padding-bottom النسبية.
const CHANNEL_POSTER_SPACER_SRC = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='2' height='3' viewBox='0 0 2 3'%3E%3C/svg%3E";
const offscreenImageObservers = new WeakMap();
// Limit look-ahead on devices with less memory or fewer CPU cores.
const compactImageBuffer = (window.MizoDisplay && window.MizoDisplay.isLite()) || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 2) ||
    (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 2);
const eagerPosters = compactImageBuffer ? 5 : 10;
function posterSource(src, priority, observer) {
    const url = mzEsc(src);
    return priority || !observer ? 'src="' + url + '"' :
        'src="' + OFFSCREEN_IMG_PLACEHOLDER + '" data-unloaded-src="' + url + '"';
}
function resetImageObserver(root) {
    const old = root && offscreenImageObservers.get(root);
    if (old) {
        old.disconnect();
        offscreenImageObservers.delete(root);
    }
}

function getOffscreenImageObserver(rootEl) {
    if (!rootEl || typeof IntersectionObserver === 'undefined') return null;
    if (offscreenImageObservers.has(rootEl)) return offscreenImageObservers.get(rootEl);

    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            const img = entry.target;
            if (!img.isConnected || offscreenImageObservers.get(rootEl) !== observer) return;
            if (entry.isIntersecting) {
                if (img.dataset.unloadedSrc) {
                    img.src = img.dataset.unloadedSrc;
                    delete img.dataset.unloadedSrc;
                }
            } else if (img.src && !img.dataset.unloadedSrc && img.src.indexOf(OFFSCREEN_IMG_PLACEHOLDER) === -1) {
                img.dataset.unloadedSrc = img.src;
                img.src = OFFSCREEN_IMG_PLACEHOLDER;
            }
        });
    }, {
        root: rootEl,
        // هامش أمان كبير جداً كي لا تُفرَّغ أي صورة قريبة من حافة الشاشة (تُفرَّغ فقط الأبعد بكثير)
        rootMargin: compactImageBuffer ? '280px 0px' : '640px 0px',
        threshold: 0
    });

    offscreenImageObservers.set(rootEl, observer);
    return observer;
}

// Each new section invalidates its pending category, count and item requests.
// Searching a section leaves its base items available for the clear button.
let catalogRevision = 0;
let streamRevision = 0;
let mzSearchSeq = 0;
let catalogSearchTimer = null;
let searchTerm = '';
let catalogPending = false;
let catalogRetry = null;
let searchResults = null;
let activeCatalog = null;
// القسم المعروض الآن في الأفلام/المسلسلات: في «متابعة المشاهدة» كل بطاقة عليها زر حذف
var mzCatalogCat = '';

function cancelCatalogSearch() {
    ++mzSearchSeq;
    clearTimeout(catalogSearchTimer);
    searchTerm = '';
    searchResults = null;
    for (const id of ['searchLiveItems', 'searchVodItems']) {
        const input = document.getElementById(id);
        if (input) input.value = '';
    }
}

function clearCatalogItems() {
    ++streamRevision;
    catalogPending = false;
    catalogRetry = null;
    cancelCatalogSearch();
    currentItemsArray = [];
    originalItemsArray = [];
    disposeCatalog();
}

function disposeCatalog() {
    const view = activeCatalog;
    if (!view) return;
    activeCatalog = null;
    cancelAnimationFrame(view.frame);
    if (view.resize) view.resize.disconnect();
    view.scroller.removeEventListener('scroll', view.schedule);
    window.removeEventListener('resize', view.schedule);
    resetImageObserver(view.scroller);
    view.nodes.clear();
    view.grid.textContent = '';
}


/**
 * شعارات القنوات من الفهرس المدمج — نفس نظام ChannelLogos في تطبيق أندرويد.
 *
 * أغلب لوحات Xtream لا ترسل stream_icon للقنوات، فتظهر كلها بالشعار الافتراضي. الفهرس
 * (channel_logos.json) يربط اسم القناة المُطبَّع برابط شعارها من قاعدة iptv-org المفتوحة،
 * ويُبنى بـ scripts/build-channel-logos.js. يُحمَّل مرة واحدة وعند الحاجة فقط.
 *
 * في برنامج الكمبيوتر الملف مدمج محلياً فلا يُنزَّل شيء. وفي المتصفح لا نحمّله إطلاقاً
 * حتى لا نُحمّل زوار الموقع ملفين ميجا بلا داعٍ.
 */
var mizoLogoIndex = null;
var mizoLogoIndexKeys = null;
var mizoLogoLoading = false;

function mizoLoadLogoIndex() {
    if (mizoLogoIndex || mizoLogoLoading) return;
    var native = !!(window.electronAPI && window.electronAPI.isElectron)
        || document.body.classList.contains('platform-electron');
    if (!native) return;
    mizoLogoLoading = true;
    fetch('channel_logos.json').then(function (r) {
        return r.ok ? r.json() : null;
    }).then(function (data) {
        if (data) {
            mizoLogoIndex = data;
            mizoLogoIndexKeys = Object.keys(data).sort();
        }
        mizoLogoLoading = false;
    }).catch(function () { mizoLogoLoading = false; });
}

/** نفس تطبيع الأسماء في أندرويد: بلا بادئة دولة ولا لواحق جودة ولا تشكيل. */
function mizoNormalizeChannel(name) {
    if (!name) return '';
    var s = String(name).toLowerCase();
    s = s.replace(/^[a-z]{2,3}\s*[|:\-]\s*/i, '');
    s = s.replace(/^\[[^\]]*\]\s*/, '');
    s = s.replace(/[ـً-ْ]/g, '');
    s = s.replace(/[آأإ]/g, 'ا');
    s = s.replace(/ة/g, 'ه');
    s = s.replace(/ى/g, 'ي');
    s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ');
    s = s.replace(/\b(hd|fhd|uhd|sd|4k|8k|1080p?|720p?|h265|hevc|raw|backup|multi|vip|plus)\b/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
}

// ==========================================
// إشعار فيلم/مسلسل جديد → صفحته في المشغل
// ==========================================
// الإشعار يُكتب من سيرفر المدير المصدر، والعميل قد يكون على سيرفر آخر بأرقام مختلفة: البحث
// بالاسم بعد تنظيفه في قائمة سيرفر العميل نفسه (من الكاش غالباً)، والرقم والسنة للترجيح فقط.
// نفس قواعد ContentLink.java في أندرويد وcleanName في دالة الإشعارات.
// loose: يحذف أيضاً سنة في آخر الاسم ("Dune - 2026")، فلا يُقبل إلا مع تطابق السنة (mzFindContent)
function mzContentNorm(raw, loose) {
    var s = String(raw || '').replace(/\s+/g, ' ').trim();
    // البادئة "EN - " بحروف كبيرة فقط كالسيرفر: "Dune: Part Three" ليست بادئة
    for (var i = 0; i < 3; i++) {
        s = s.replace(/^\s*\|?\s*[A-Za-z0-9]{2,5}\s*\|\s*/, '').replace(/^\s*[A-Z]{2,4}\s*[:\-–]\s+/, '');
    }
    s = s.toLowerCase()
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\((?:multi[- ]?sub|dubbed|مدبلج|مترجم|vip)[^)]*\)/g, ' ')
        .replace(/\b(4k|uhd|fhd|hd|sd|hevc|h\.?26[45]|1080p|720p|2160p|multi[- ]?sub|vip)\b/g, ' ');
    // السنة بين قوسين أينما كانت. رقم هو الاسم نفسه يبقى ("1917"، "Blade Runner 2049")
    s = s.replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ').replace(/^\s*(?:مسلسل|فيلم)\s+/, '');
    if (loose) {
        var noTail = s.replace(/[\s\-–:|.]+(?:19|20)\d{2}\s*$/, '');
        if (noTail.trim()) s = noTail;
    }
    try { s = s.normalize('NFKD').replace(/\p{M}+/gu, ''); } catch (e) { }
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ـ/g, '');
    try { s = s.replace(/[^\p{L}\p{N}]+/gu, ' '); } catch (e) { s = s.replace(/[^\w؀-ۿ]+/g, ' '); }
    return s.trim();
}

/**
 * طي سريع للفرز المبدئي (مثل fold في ContentLink.java): أحرف صغيرة، الألف والتاء والياء موحّدة، بلا تشكيل.
 * الحروف النادرة (é في "Amélie"، أشكال العرض ﻻ) تُفكّ كما يفعل mzContentNorm، وإلا رُفض الاسم الصحيح.
 */
function mzContentFold(s) {
    s = String(s || '');
    if (/[^\x00-\x7fء-ٰٟ]/.test(s)) {
        try { s = s.normalize('NFKD').replace(/\p{M}+/gu, ''); } catch (e) { }
    }
    return s.toLowerCase().replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و')
        .replace(/[ـً-ٰٟ]/g, '');
}

/** كلمات المفتاح (حروف لاتينية صغيرة وأرقام وعربية، حرفان فأكثر)، الأطول أولاً. */
function mzContentKeys(normed) {
    return String(normed || '').split(' ')
        .filter(function (w) { return w.length >= 2 && /^[a-z0-9ء-ي]+$/.test(w); })
        .sort(function (a, b) { return b.length - a.length; });
}

function mzYearIn(s) {
    var m = String(s || '').match(/(?:^|\D)((?:19|20)\d{2})(?=\D|$)/g);
    return m ? m[m.length - 1].replace(/\D/g, '') : '';
}

/** link: { contentType: movie|series, contentName, contentYear, contentId } → عنصر من سيرفر العميل أو null */
async function mzFindContent(link) {
    if (!link || !link.contentType || !state.username) return null;
    var isMovie = link.contentType === 'movie';
    var want = mzContentNorm(link.contentName), wantLoose = mzContentNorm(link.contentName, true);
    if (!want) return null;
    var list;
    try { list = await getAllStreamsForType(isMovie ? 'vod' : 'series', isMovie ? 'get_vod_streams' : 'get_series'); } catch (e) { return null; }
    if (!Array.isArray(list)) return null;
    var year = /^\d{4}$/.test(String(link.contentYear || '')) ? String(link.contentYear) : mzYearIn(link.contentName);
    var wantId = String(link.contentId || '');
    var best = null, bestScore = -1;
    // فرز مبدئي رخيص: كل كلمات الاسم المطلوب موجودة في اسم العنصر، وإلا لا داعي للتنظيف الكامل.
    // كان التنظيف الكامل لكل عنصر يحجز الصفحة قرابة ثانية مع 30 ألف فيلم (يتقطع الفيديو إن وصل الإشعار أثناءه)
    var keys = mzContentKeys(wantLoose);
    for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it || !it.name) continue;
        if (keys.length) {
            var folded = mzContentFold(it.name), miss = false;
            for (var k = 0; k < keys.length; k++) { if (folded.indexOf(keys[k]) < 0) { miss = true; break; } }
            if (miss) continue;
        }
        var itYear = mzYearIn(it.name);
        if (mzContentNorm(it.name) !== want) {
            // "Dune - 2026" مقابل "Dune (2026)": يُقبل فقط إن لم تختلف السنتان
            if (mzContentNorm(it.name, true) !== wantLoose || (year && itYear && year !== itYear)) continue;
        }
        var id = String(isMovie ? it.stream_id : it.series_id);
        var score = (wantId && id === wantId ? 2 : 0) + (year && itYear === year ? 1 : 0);
        if (score > bestScore) { best = it; bestScore = score; }
    }
    return best;
}

/** يفتح صفحة الفيلم/المسلسل؛ غير موجود في سيرفر العميل (أو فيديو يُعرض الآن) = لا شيء، ويعيد false. */
window.mzFindContentLink = mzFindContent;
window.mzOpenContentLink = async function (link) {
    var it = await mzFindContent(link);
    if (!it) return false;
    var video = document.getElementById('fullscreenVideoModal');
    if (video && !video.classList.contains('hidden')) return false;
    window.mzDetailsFromNotif = (typeof currentScreenId !== 'undefined' && currentScreenId !== 'vod-screen');
    if (link.contentType === 'movie') showMovieDetails(it.stream_id, it.name, it.stream_icon, it.container_extension);
    else showSeriesDetails(it.series_id, it.name, it.cover);
    return true;
};

/** رابط شعار القناة من الفهرس، أو '' إن لم تُعرف. */
function mizoChannelLogo(name) {
    if (!mizoLogoIndex) return '';
    var q = mizoNormalizeChannel(name);
    if (q.length < 3) return '';
    if (mizoLogoIndex[q]) return mizoLogoIndex[q];
    // أطول مفتاح يبدأ به الاسم: "bein sports 1 premium" -> "bein sports 1". نحذف الكلمة الأخيرة ثم التي قبلها (كان
    // يُجرَّب أقرب مفتاح أبجدياً وحده، فيضيع الشعار حين يقع بينهما مفتاح آخر). نفس ChannelLogos.logoFor
    for (var s = q, cut = s.lastIndexOf(' '); cut >= 5; cut = s.lastIndexOf(' ')) {
        s = s.slice(0, cut);
        if (s.indexOf(' ') < 0) break; // كلمة واحدة («movies»، «sport») أعمّ من أن تدل على قناة
        if (mizoLogoIndex[s]) return mizoLogoIndex[s];
    }
    var keys = mizoLogoIndexKeys;
    if (!keys) return '';
    var lo = 0, hi = keys.length - 1, best = -1;
    while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (keys[mid] <= q) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (best >= 0) {
        var k = keys[best];
        // «bein sports 1» لا تطابق «bein sports 10»
        if (k.length >= 5 && q.indexOf(k) === 0 && (q.length === k.length || q.charAt(k.length) === ' ')) return mizoLogoIndex[k];
    }
    return '';
}

function cleanImageUrl(url) {
    if (!url || typeof url !== 'string') return 'photo/logo.ico';
    url = url.trim();
    if (!url || url === 'null' || url === 'undefined' || url.length < 5) return 'photo/logo.ico';
    if (url.includes(' ') && !url.includes('%20')) {
        url = url.replace(/ /g, '%20');
    }
    return url;
}

function getScrollTarget(type) {
    if (type === 'live') {
        return document.getElementById('liveChannels');
    }
    const grid = document.getElementById('vodGrid');
    return (grid && grid.parentElement) ? grid.parentElement : grid;
}

// Count the resolved CSS tracks, not a screen-width approximation. Live list mode
// has one column. The measured row stride includes the gap and ignores hover scale.
function catalogColumns(grid) {
    const tracks = getComputedStyle(grid).gridTemplateColumns;
    if (!tracks || tracks === 'none') return 1;
    return tracks.trim().split(/\s+/).length;
}

function catalogSpacer() {
    const spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');
    spacer.style.cssText = 'grid-column:1/-1;pointer-events:none;overflow:hidden;';
    return spacer;
}

// Keep the full scroll range but only mount nearby rows. Preserve overlapping
// nodes so moving by one row never reloads the visible images or steals focus.
function drawCatalogRange(view, start, end) {
    const { grid, nodes, top, bottom, items, columns, stride, gap } = view;
    if (start === view.start && end === view.end && !view.remeasure) return;
    const imageObserver = getOffscreenImageObserver(view.scroller);
    const oldStart = view.start;
    const oldEnd = view.end;
    for (const [index, card] of nodes) {
        if (index >= start && index < end) continue;
        const image = card.querySelector('.channel-poster-img, .channel-icon, .vod-poster');
        if (image && imageObserver) imageObserver.unobserve(image);
        card.remove();
        nodes.delete(index);
    }
    const overlap = start < oldEnd && end > oldStart;
    if (!overlap) {
        grid.insertBefore(buildCatalogCards(view, start, end, imageObserver), bottom);
    } else {
        if (start < oldStart) grid.insertBefore(buildCatalogCards(view, start, oldStart, imageObserver), nodes.get(oldStart));
        if (end > oldEnd) grid.insertBefore(buildCatalogCards(view, oldEnd, end, imageObserver), bottom);
    }
    view.start = start;
    view.end = end;
    const space = (node, rows) => {
        node.style.display = rows && stride ? 'block' : 'none';
        node.style.height = Math.max(0, rows * stride - gap) + 'px';
    };
    space(top, start / columns);
    space(bottom, Math.ceil((items.length - end) / columns));
    view.remeasure = false;
}

function updateCatalogWindow(view, targetIndex) {
    if (!view || view !== activeCatalog || !view.scroller.clientHeight || !view.items.length) return;
    const { grid, scroller, items } = view;
    const columns = catalogColumns(grid);
    const first = view.nodes.get(view.start);
    const sampleRows = Math.min(4, Math.floor((view.end - view.start - 1) / columns));
    const sample = view.nodes.get(view.start + sampleRows * columns);
    if (!first || !sample || sampleRows < 1) return;
    const measured = (sample.offsetTop - first.offsetTop) / sampleRows;
    const stride = Math.abs(measured - view.stride) < 0.5 ? view.stride : measured;
    if (!(stride > 0)) return;
    const oldIndex = view.stride ? Math.floor(scroller.scrollTop / view.stride) * view.columns : 0;
    const resized = view.stride && (view.columns !== columns || view.stride !== stride);
    view.remeasure = !view.stride || resized;
    view.columns = columns;
    view.stride = stride;
    view.gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
    const totalRows = Math.ceil(items.length / columns);
    const visible = Math.ceil(scroller.clientHeight / stride) + 1;
    const buffer = compactImageBuffer ? 3 : 6;
    const rows = visible + buffer * 2;
    const focused = resized && grid.querySelector('.tv-focused[data-render-index]');
    const anchor = focused ? Number(focused.dataset.renderIndex) : oldIndex;
    const at = targetIndex != null ? Math.floor(targetIndex / columns) :
        resized ? Math.floor(anchor / columns) : Math.floor(scroller.scrollTop / stride);
    const startRow = Math.max(0, Math.min(totalRows - rows, at - buffer));
    drawCatalogRange(view, startRow * columns, Math.min(items.length, (startRow + rows) * columns));
    if (resized) {
        const top = Math.floor(anchor / columns) * stride;
        try { scroller.scrollTo({ top, behavior: 'instant' }); }
        catch (_) { scroller.scrollTop = top; }
    }
}

// ==========================================
// بيانات الأعمال: التقييم وسنة الإصدار على البطاقات وفي الترتيب (نفس nat/MetaCache.java في الأندرويد)
// المصدر: قائمة السيرفر نفسها (rating / year / releaseDate)، أو السنة من الاسم «Title (2024)»، أو ما حُفظ
// من صفحة العمل بعد فتحها مرة (get_vod_info / get_series_info). محفوظة لكل حساب، بحد 4000 عمل لكل نوع.
// ==========================================
const MZ_META_MAX = 4000;
const mzMetaMem = {};
function mzMetaKey(type) { return mizoAccKey('sp_meta_' + (type === 'series' ? 'series' : 'vod')); }
function mzMetaMap(type) {
    const key = mzMetaKey(type);
    if (!mzMetaMem[key]) {
        try { mzMetaMem[key] = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { mzMetaMem[key] = {}; }
    }
    return mzMetaMem[key];
}
function mzValidYear(v) {
    const m = String(v == null ? '' : v).match(/(?:^|\D)(19[2-9]\d|20\d\d)(?!\d)/);
    if (!m) return 0;
    const y = Number(m[1]);
    return y <= new Date().getFullYear() + 1 ? y : 0;
}
function mzNameYear(name) {
    const n = String(name || '');
    const m = n.match(/[(\[]\s*(19[2-9]\d|20\d\d)\s*[)\]]/) || n.match(/[-–|]\s*(19[2-9]\d|20\d\d)\s*$/);
    return m ? mzValidYear(m[1]) : 0;
}
function mzMetaSave(type, id, rating, year) {
    if (!id) return;
    const r = Number(rating) > 0 && Number(rating) <= 10 ? Math.round(Number(rating) * 10) / 10 : 0;
    const y = mzValidYear(year);
    if (!r && !y) return;
    const m = mzMetaMap(type);
    const old = m[id] || {};
    const next = { r: r || old.r || 0, y: y || old.y || 0, t: Date.now() };
    if (old.r === next.r && old.y === next.y && Date.now() - (old.t || 0) < 86400000) return;
    m[id] = next;
    const ids = Object.keys(m);
    if (ids.length > MZ_META_MAX) {
        ids.sort((a, b) => (m[a].t || 0) - (m[b].t || 0));
        ids.slice(0, ids.length - MZ_META_MAX).forEach(k => { delete m[k]; });
    }
    try { localStorage.setItem(mzMetaKey(type), JSON.stringify(m)); } catch (e) { }
}
function mzItemRating(item, type) {
    if (!item) return 0;
    let r = Number(item.rating);
    if (!(r > 0)) { const r5 = Number(item.rating_5based); if (r5 > 0) r = r5 <= 5 ? r5 * 2 : r5; }
    if (r > 0 && r <= 10) return Math.round(r * 10) / 10;
    const c = mzMetaMap(type)[String(item.stream_id || item.series_id || '')];
    return c && c.r > 0 ? c.r : 0;
}
function mzItemYear(item, type) {
    if (!item) return 0;
    const y = mzValidYear(item.year) || mzValidYear(item.releaseDate || item.release_date || item.releasedate) || mzNameYear(item.name);
    if (y) return y;
    const c = mzMetaMap(type)[String(item.stream_id || item.series_id || '')];
    return c && c.y > 0 ? c.y : 0;
}
function mzRatingLabel(r) { return '★ ' + (r === Math.floor(r) ? String(r) : r.toFixed(1)); }

/**
 * التقييم العالمي والسنة والقصة العربية من TMDB عبر دالة السيرفر contentMeta (ذاكرة مشتركة لكل العملاء).
 * list: [{id, t:'movie'|'tv', tid, n, y}] بحد 20. يرجع خريطة id → {r, y, p} أو null عند الفشل.
 * نفس nat/ContentMeta.java في الأندرويد.
 */
const mzMetaAsked = new Map();
async function mzContentMeta(list) {
    if (typeof functions === 'undefined' || !functions || !navigator.onLine || !list.length) return null;
    try {
        const res = await functions.httpsCallable('contentMeta', { timeout: 30000 })({ items: list.slice(0, 20) });
        const out = {};
        ((res && res.data && res.data.items) || []).forEach(x => { if (x && x.id) out[String(x.id)] = x; });
        return out;
    } catch (e) {
        return null;
    }
}

/** صفحة الفيلم/المسلسل: ما ينقص من التقييم أو القصة العربية يُكمل من TMDB، ويُذكر المصدر تحته. */
async function mzEnrichDetails(kind, id, name, info, plotElId, ratingElId) {
    const type = kind === 'series' ? 'series' : 'vod';
    const rawPlot = String(info.plot || info.description || '').trim();
    let r = Number(info.rating);
    if (!(r > 0)) { const r5 = Number(info.rating_5based); r = r5 > 0 ? (r5 <= 5 ? r5 * 2 : r5) : 0; }
    // بالإنجليزية القصة تبقى بلغتها (قصة TMDB المحفوظة عربية)، فنكمل التقييم فقط
    const plotArabic = rawPlot && (mzEn() || !mzNeedsArabic(rawPlot));
    if (r > 0 && plotArabic) return;
    const token = mzPlotToken;
    const year = mzValidYear(info.releasedate || info.release_date || info.releaseDate || info.year) || mzNameYear(name);
    const meta = await mzContentMeta([{ id: String(id), t: kind === 'series' ? 'tv' : 'movie', tid: info.tmdb_id || info.tmdb || '', n: name, y: year }]);
    const m = meta && meta[String(id)];
    if (!m || token !== mzPlotToken) return;
    let used = false;
    if (!(r > 0) && m.r > 0) {
        const re = document.getElementById(ratingElId);
        if (re) re.innerText = (m.r === Math.floor(m.r) ? String(m.r) : m.r.toFixed(1));
        used = true;
    }
    if (!plotArabic && m.p && !mzEn()) {
        const pe = document.getElementById(plotElId);
        if (pe) { pe.innerText = m.p; mzPlotFromMeta = token; used = true; }
    }
    if (used) {
        const pe = document.getElementById(plotElId);
        if (pe && !document.getElementById(plotElId + 'Src')) {
            const s = document.createElement('div');
            s.id = plotElId + 'Src';
            s.className = 'mz-meta-src';
            s.textContent = 'المصدر: TMDB';
            pe.insertAdjacentElement('afterend', s);
        }
    }
    mzMetaSave(type, id, m.r, m.y);
}

/*
 * شريط «الرائجة»: أعمال من نفس نوع العمل المفتوح (أكشن، دراما…) ونفس بلده، بنفس قواعد nat/Related.java.
 * القائمة الفورية (نفس القسم) تظهر أولاً، ثم يُجلب نوع العمل وبلده من TMDB (contentMeta) لأول 40 مرشحاً بطلبين
 * لسيرفرنا، وتحل القائمة المطابقة محل الفورية إن لم يكن العميل يتصفح الشريط. الأنواع محفوظة لكل حساب.
 */
const MZ_GENRE_KEYS = {
    action: ['action', 'اكشن', 'أكشن', 'حركة', 'حركه'], adventure: ['adventure', 'مغامر'],
    animation: ['animation', 'animated', 'anime', 'cartoon', 'رسوم متحركة', 'رسوم متحركه', 'انمي', 'أنمي', 'كرتون', 'انيميشن'],
    comedy: ['comedy', 'كوميد'], crime: ['crime', 'جريمة', 'جريمه', 'جرائم'], documentary: ['documentary', 'وثائقي'],
    drama: ['drama', 'دراما'], family: ['family', 'عائلي', 'أسري', 'اسري'], fantasy: ['fantasy', 'فانتازيا'],
    history: ['history', 'historical', 'تاريخ'], horror: ['horror', 'رعب'], music: ['music', 'musical', 'موسيق'],
    mystery: ['mystery', 'غموض'], romance: ['romance', 'romantic', 'رومانس'],
    scifi: ['sci fi', 'sci-fi', 'science fiction', 'scifi', 'خيال علمي'], thriller: ['thriller', 'suspense', 'إثارة', 'اثارة', 'اثاره', 'تشويق'],
    war: ['war', 'حرب'], western: ['western', 'غرب أمريكي', 'غرب امريكي'], biography: ['biography', 'سيرة ذاتية', 'سيره ذاتيه'],
    sport: ['sport', 'sports', 'رياض'], kids: ['kids', 'children', 'أطفال', 'اطفال']
};
function mzGenreSet(raw) {
    const out = new Set();
    const n = ' ' + String(raw || '').toLowerCase().replace(/[,|/&،;()]/g, ' ').replace(/\s+/g, ' ') + ' ';
    if (!n.trim() || n.trim() === 'null') return out;
    for (const [key, kws] of Object.entries(MZ_GENRE_KEYS)) {
        // الكلمات الإنجليزية ككلمة كاملة (war لا تطابق award)
        if (kws.some(kw => /^[a-z]/.test(kw) ? n.includes(' ' + kw + ' ') : n.includes(kw))) out.add(key);
    }
    return out;
}
function mzCountryKey(raw) {
    const n = String(raw || '').split(/[,|/،]/)[0].trim().toLowerCase();
    if (!n || n === 'null') return '';
    if (n === 'us' || n === 'usa' || n.startsWith('united states') || n.includes('america') || n.includes('أمريك') || n.includes('امريك')) return 'us';
    if (n === 'uk' || n === 'gb' || n.includes('united kingdom') || n.includes('britain') || n.includes('england') || n.includes('بريطاني')) return 'uk';
    return n;
}
function mzGenreKey(type) { return mizoAccKey('sp_genre_' + (type === 'series' ? 'series' : 'vod')); }
function mzGenreMap(type) {
    const key = mzGenreKey(type);
    if (!mzMetaMem[key]) {
        try { mzMetaMem[key] = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { mzMetaMem[key] = {}; }
    }
    return mzMetaMem[key];
}
function mzGenreSaveAll(type) {
    const key = mzGenreKey(type), map = mzGenreMap(type);
    const ids = Object.keys(map);
    if (ids.length > MZ_META_MAX) ids.slice(0, ids.length - MZ_META_MAX).forEach(k => delete map[k]);
    try { localStorage.setItem(key, JSON.stringify(map)); } catch (e) { }
}
let mzRankToken = 0;
async function mzRankPopular(type, currentId, currentItem, genreText, catId, candidates, container) {
    const token = ++mzRankToken;
    const mType = type === 'vod' ? 'vod' : 'series';
    const gmap = mzGenreMap(mType);
    const cid = String(currentId);
    let want = mzGenreSet(genreText);
    let wantCountry = '';
    const curKnown = gmap[cid];
    if (!want.size && curKnown) want = mzGenreSet(curKnown.split('|')[0]);
    if (curKnown) wantCountry = mzCountryKey(curKnown.split('|')[1]);
    // TMDB: العمل المفتوح (إن لزم) وأول 40 مرشحاً لا نعرف نوعهم
    const ask = [];
    const tvT = type === 'vod' ? 'movie' : 'tv';
    if ((!want.size || !wantCountry) && !curKnown && currentItem) ask.push({ id: cid, t: tvT, n: currentItem.name || '', y: mzItemYear(currentItem, mType) });
    for (const it of candidates) {
        if (ask.length >= 41) break;
        const id = String(it.stream_id || it.series_id || '');
        if (id && !gmap[id]) ask.push({ id, t: tvT, tid: it.tmdb || it.tmdb_id || '', n: it.name || '', y: mzItemYear(it, mType) });
    }
    for (let i = 0; i < ask.length; i += 20) {
        const meta = await mzContentMeta(ask.slice(i, i + 20));
        if (!meta) break;
        Object.keys(meta).forEach(id => {
            const m = meta[id];
            if (m.r > 0 || m.y > 0) mzMetaSave(mType, id, m.r, m.y);
            if (m.g) gmap[id] = m.g + '|' + (m.c || '');
        });
    }
    if (ask.length) mzGenreSaveAll(mType);
    if (token !== mzRankToken) return; // العميل فتح عملاً آخر
    const cur = gmap[cid];
    if (!want.size && cur) want = mzGenreSet(cur.split('|')[0]);
    if (!wantCountry && cur) wantCountry = mzCountryKey(cur.split('|')[1]);
    if (!want.size) return; // نوع العمل غير معروف: تبقى قائمة نفس القسم
    const scored = [];
    for (const it of candidates) {
        const id = String(it.stream_id || it.series_id || '');
        const g = gmap[id];
        if (!g) continue;
        const parts = g.split('|');
        let overlap = 0;
        mzGenreSet(parts[0]).forEach(x => { if (want.has(x)) overlap++; });
        if (!overlap) continue;
        const cc = mzCountryKey(parts[1]);
        if (wantCountry && cc && cc !== wantCountry) continue;
        const r = mzItemRating(it, mType);
        scored.push({ it, s: overlap * 10 + (overlap === want.size ? 6 : 0) + (wantCountry && cc === wantCountry ? 4 : 0)
            + (catId && String(it.category_id) === String(catId) ? 3 : 0) + Math.min(10, r) * 0.3 });
    }
    if (!scored.length) return;
    scored.sort((a, b) => b.s - a.s);
    // لا نبدّل البطاقات تحت يد العميل: لو يتصفح الشريط تبقى القائمة الحالية
    if (container.scrollLeft !== 0 || container.matches(':hover') || container.contains(document.activeElement)) return;
    mzDrawPopular(type, container, scored.slice(0, 18).map(x => x.it));
}

/** البطاقات: أول 20 عملاً بلا تقييم أو بلا سنة في القسم المعروض (مرة لكل عمل في الجلسة). */
function mzEnrichCards(items, type) {
    if (type !== 'vod' && type !== 'series') return;
    const want = [];
    for (const it of items) {
        if (want.length >= 20) break;
        const id = String(it.stream_id || it.series_id || '');
        if (!id || mzMetaAsked.has(type + id)) continue;
        if (mzItemRating(it, type) > 0 && mzItemYear(it, type) > 0) continue;
        mzMetaAsked.set(type + id, 1);
        want.push({ id, t: type === 'series' ? 'tv' : 'movie', tid: it.tmdb || it.tmdb_id || '', n: it.name || '', y: mzItemYear(it, type) });
    }
    if (!want.length) return;
    mzContentMeta(want).then(meta => {
        // لم يصل رد (انقطع الإنترنت لحظة): كانت هذه الأعمال تبقى بلا تقييم حتى إغلاق البرنامج
        if (!meta) { want.forEach(w => mzMetaAsked.delete(type + w.id)); return; }
        let changed = false;
        Object.keys(meta).forEach(id => { const m = meta[id]; if (m.r > 0 || m.y > 0) { mzMetaSave(type, id, m.r, m.y); changed = true; } });
        // نرسم البطاقات الظاهرة من جديد حتى يظهر التقييم والسنة (نفس القائمة ونفس مكان التمرير)
        if (changed && activeCatalog && activeCatalog.type === type && activeCatalog.items === items) {
            activeCatalog.nodes.forEach((node, idx) => {
                const it = items[idx];
                if (!it || !node) return;
                const rate = (mzCatalogCat === 'continue' && !searchResults && !searchTerm) ? 0 : mzItemRating(it, type);
                const year = mzItemYear(it, type);
                if (!rate && !year) return;
                const b = document.createElement('div');
                b.className = 'vod-badges';
                b.setAttribute('aria-hidden', 'true');
                b.innerHTML = (rate ? '<span class="vod-badge vod-rate">' + mzRatingLabel(rate) + '</span>' : '') +
                    (year ? '<span class="vod-badge vod-year">' + year + '</span>' : '');
                const old = node.querySelector('.vod-badges');
                if (old) old.replaceWith(b);
                else { const img = node.querySelector('.vod-poster'); if (img) img.insertAdjacentElement('afterend', b); }
            });
        }
    });
}

function renderItems(items, type) {
    const grid = document.getElementById(type === 'live' ? 'liveChannels' : 'vodGrid');
    const scroller = getScrollTarget(type);
    if (!grid || !scroller) return;
    disposeCatalog();
    if (type === 'live') {
        const gridMode = document.body.classList.contains('platform-android') ||
            (window.AlMeZ0App && window.AlMeZ0App.isAndroid) || window.AndroidNativeBridge ||
            document.body.classList.contains('tv-device-mode');
        grid.classList.toggle('channels-grid-mode', !!gridMode);
    }
    grid.textContent = '';
    const view = activeCatalog = {
        type, grid, scroller, items: Array.isArray(items) ? items : [], nodes: new Map(),
        top: catalogSpacer(), bottom: catalogSpacer(), start: 0, end: 0,
        columns: catalogColumns(grid), stride: 0, gap: 0, frame: 0
    };
    if (!view.items.length) {
        grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1">لا توجد نتائج</div>';
        return;
    }
    grid.appendChild(view.top);
    grid.appendChild(view.bottom);
    drawCatalogRange(view, 0, Math.min(view.items.length, Math.max(25, view.columns * 5)));
    if (type !== 'live') mzEnrichCards(view.items, type);
    scroller.scrollTop = 0;
    updateCatalogWindow(view);
    view.schedule = () => {
        if (view.frame || activeCatalog !== view) return;
        view.frame = requestAnimationFrame(() => {
            view.frame = 0;
            updateCatalogWindow(view);
        });
    };
    scroller.addEventListener('scroll', view.schedule, { passive: true });
    window.addEventListener('resize', view.schedule);
    if (typeof ResizeObserver !== 'undefined') {
        view.resize = new ResizeObserver(view.schedule);
        view.resize.observe(scroller);
    }
    view.schedule();
}

function buildCatalogCards(view, start, end, imageObserver) {
    const { grid: container, type, items } = view;
    const chunk = items.slice(start, end);
    const fragment = document.createDocumentFragment();

    if (type === 'live') {
        const isAndroidAppPlatform = document.body.classList.contains('platform-android') || (window.AlMeZ0App && window.AlMeZ0App.isAndroid) || !!window.AndroidNativeBridge || document.body.classList.contains('tv-device-mode');
        const savedLive = sessionStorage.getItem('sp_last_live_stream');
        let savedLiveObj = null;
        if (savedLive) {
            try { savedLiveObj = JSON.parse(savedLive); } catch (e) { }
        }

        chunk.forEach((item, index) => {
            const el = document.createElement('div');
            el.dataset.streamId = String(item.stream_id);
            el.setAttribute('tabindex', '0');

            const isCurrentlyPlaying = currentStreamInfo && currentStreamInfo.type === 'live' && String(currentStreamInfo.id) === String(item.stream_id);
            const isSavedMatch = !currentStreamInfo && savedLiveObj && String(savedLiveObj.id) === String(item.stream_id);

            // لا شعار من السيرفر: نكمله من الفهرس المدمج باسم القناة
            const iconSrc = cleanImageUrl(item.stream_icon || mizoChannelLogo(item.name));
            const isPriority = (start + index) < eagerPosters;
            const loadingAttr = isPriority ? 'eager' : 'lazy';
            const fetchPriorityAttr = isPriority ? 'fetchpriority="high"' : 'fetchpriority="low"';

            const isGridDisplay = isAndroidAppPlatform || (container && container.classList.contains('channels-grid-mode'));
            if (isGridDisplay) {
                el.className = 'vod-card live-card';
                if (isCurrentlyPlaying || isSavedMatch) {
                    el.classList.add('active');
                }
                // صندوق الشعار: صورة شفافة بمقاس ذاتي 2×3 تحدد ارتفاعه (مثل ملصق الفيلم تماماً)،
                // بدل div فارغ يعتمد على aspect-ratio التي لا تدعمها WebView القديمة في صناديق التلفاز.
                // أُزيلت فئة vod-poster من الصندوق حتى لا تتسرب إليه قواعد الملصق (aspect-ratio/object-fit).
                el.innerHTML = `
                    <div class="channel-poster-box">
                        <img class="channel-poster-spacer" src="${CHANNEL_POSTER_SPACER_SRC}" alt="" aria-hidden="true">
                        <img ${posterSource(iconSrc, isPriority, imageObserver)} class="channel-poster-img" loading="${loadingAttr}" decoding="async" ${fetchPriorityAttr} referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='photo/logo.ico'">
                    </div>
                    <div class="vod-info">
                        <div class="vod-title" title="${mzEsc(item.name || '')}">${mzEsc(item.name || '')}</div>
                    </div>
                `;
            } else {
                el.className = 'list-item';
                if (isCurrentlyPlaying || isSavedMatch) {
                    el.classList.add('active');
                }
                el.innerHTML = `
                    <img ${posterSource(iconSrc, isPriority, imageObserver)} class="channel-icon" loading="${loadingAttr}" decoding="async" ${fetchPriorityAttr} referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='photo/logo.ico'">
                    <span>${mzEsc(item.name || '')}</span>
                `;
            }

            // نستهدف صورة الشعار تحديداً وليس أول صورة في البطاقة: أول صورة الآن هي صورة المقاس
            // الشفافة، ولو فُرِّغت واستُبدلت بصورة 1×1 لتغيّر ارتفاع البطاقة أثناء التمرير
            const elImg = el.querySelector('.channel-poster-img, .channel-icon');
            if (elImg && imageObserver) imageObserver.observe(elImg);
            el.dataset.renderIndex = String(start + index);

            el.onclick = () => {
                container.querySelectorAll('.vod-card.active, .live-card.active, .list-item.active').forEach(i => i.classList.remove('active'));
                el.classList.add('active');
                // القناة المفتوحة نفسها: الضغطة الثانية تكبّرها بدل أن تغلقها وتفتحها من جديد
                const wrap = document.getElementById('livePlayerWrapper');
                if (currentStreamInfo && currentStreamInfo.type === 'live' && String(currentStreamInfo.id) === String(item.stream_id) &&
                    window.vjsPlayer && wrap && wrap.classList.contains('is-playing') && !wrap.querySelector('.mz-play-fail')) {
                    toggleLivePlayerFullscreen(true);
                    return;
                }
                playStream(item.stream_id, 'live', 'm3u8', item.name, item.stream_icon);
            };
            view.nodes.set(start + index, el);
            fragment.appendChild(el);
        });
    } else {
        chunk.forEach((item, index) => {
            const card = document.createElement('div');
            card.className = 'vod-card';
            const id = item.stream_id || item.series_id;
            const name = item.name || '';
            const rawCover = item.stream_icon || item.cover || item.poster || (Array.isArray(item.backdrop_path) ? item.backdrop_path[0] : item.backdrop_path);
            const cover = cleanImageUrl(rawCover);
            const ext = item.container_extension || 'mp4';

            const isPriority = (start + index) < eagerPosters;
            const loadingAttr = isPriority ? 'eager' : 'lazy';
            const fetchPriorityAttr = isPriority ? 'fetchpriority="high"' : 'fetchpriority="low"';

            // التقييم أعلى يسار الملصق وسنة الإصدار أسفل يمينه (في «متابعة المشاهدة» زر ✕ مكان التقييم، مثل الأندرويد)
            const contCard = mzCatalogCat === 'continue' && !searchResults && !searchTerm;
            const rate = contCard ? 0 : mzItemRating(item, type);
            const year = mzItemYear(item, type);
            const badges = (rate || year) ? '<div class="vod-badges" aria-hidden="true">' +
                (rate ? '<span class="vod-badge vod-rate">' + mzRatingLabel(rate) + '</span>' : '') +
                (year ? '<span class="vod-badge vod-year">' + year + '</span>' : '') + '</div>' : '';
            card.innerHTML = `
                <img ${posterSource(cover, isPriority, imageObserver)} class="vod-poster" loading="${loadingAttr}" decoding="async" ${fetchPriorityAttr} referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${OFFSCREEN_IMG_PLACEHOLDER}'">
                ${badges}
                <div class="vod-info">
                    <div class="vod-title" title="${mzEsc(name)}">${mzEsc(name)}</div>
                </div>
            `;
            const cardImg = card.querySelector('img');
            if (cardImg && imageObserver) imageObserver.observe(cardImg);
            card.dataset.renderIndex = String(start + index);
            // «متابعة المشاهدة» (بلا بحث): زر ✕ يحذف العمل من القائمة برغبة العميل
            if (mzCatalogCat === 'continue' && !searchResults && !searchTerm) {
                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'mz-cont-del';
                del.title = 'حذف من متابعة المشاهدة';
                del.setAttribute('aria-label', del.title);
                del.setAttribute('tabindex', '0');
                del.innerHTML = '<i class="fas fa-times"></i>';
                del.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (mzCatalogCat !== 'continue' || searchResults || searchTerm) return;
                    removeContinueWatching(id, type, Number(card.dataset.renderIndex));
                });
                card.appendChild(del);
            }

            card.onclick = () => {
                const scrollEl = getScrollTarget('vod');
                if (scrollEl) {
                    sessionStorage.setItem('sp_vod_scroll_pos', String(scrollEl.scrollTop));
                }
                if (type === 'series') {
                    showSeriesDetails(id, name, cover);
                } else {
                    showMovieDetails(id, name, cover, ext);
                }
            };
            view.nodes.set(start + index, card);
            fragment.appendChild(card);
        });
    }

    return fragment;
}

let currentPlayingItem = null;

function updateCategoryBadges(type) {
    try {
        const effectiveType = (type === 'movies') ? 'vod' : type;
        const containerId = (effectiveType === 'vod' || effectiveType === 'series') ? 'vodCategories' : 'liveCategories';
        const favsList = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_' + effectiveType)) || '[]');
        const contList = JSON.parse(localStorage.getItem(mizoAccKey('sp_continue_' + effectiveType)) || '[]');

        const favSpan = document.querySelector(`#${containerId} [data-cat-id="favs"]`);
        if (favSpan) {
            favSpan.innerText = favsList.length > 0 ? favsList.length : '';
        }
        const contSpan = document.querySelector(`#${containerId} [data-cat-id="continue"]`);
        if (contSpan) {
            contSpan.innerText = contList.length > 0 ? contList.length : '';
        }
    } catch (e) {
        console.error('Failed to update category badges', e);
    }
}

function toggleFavorite(id, type) {
    if (!id) return;
    id = String(id);
    const effectiveType = (type === 'movies') ? 'vod' : type;
    const storageKey = mizoAccKey('sp_favs_' + effectiveType);
    let favs = JSON.parse(localStorage.getItem(storageKey) || '[]');

    if (favs.includes(id)) {
        favs = favs.filter(f => f !== id);
        showToast('تمت الإزالة من المفضلة', 'info');
    } else {
        // منع الإضافة إذا وصلت المفضلة لـ 30 عنصراً
        if (favs.length >= 30) {
            showToast('عذراً، المفضلة ممتلئة (الحد الأقصى 30)', 'warning');
            return;
        }
        favs.push(id);
        showToast('تمت الإضافة إلى المفضلة', 'success');
    }

    localStorage.setItem(storageKey, JSON.stringify(favs));
    updateCategoryBadges(effectiveType);

    const activeSpecialSpan = document.querySelector('.special-category.active span');
    if (currentSortContext === effectiveType && activeSpecialSpan && activeSpecialSpan.innerText === 'المفضلة') {
        const action = effectiveType === 'live' ? 'get_live_streams' : (effectiveType === 'vod' ? 'get_vod_streams' : 'get_series');
        loadStreams(action, 'favs', effectiveType);
    }
}

function recordContinueWatching(id, type) {
    if (!id) return;
    id = String(id);
    const effectiveType = (type === 'movies') ? 'vod' : type;
    const storageKey = mizoAccKey('sp_continue_' + effectiveType);
    let cont = JSON.parse(localStorage.getItem(storageKey) || '[]');

    // إزالة العنصر لو كان موجوداً لنقله إلى بداية القائمة
    cont = cont.filter(c => c !== id);
    cont.unshift(id);

    // الاحتفاظ بآخر 30 عنصر فقط بدلاً من 50
    if (cont.length > 30) cont.pop();

    localStorage.setItem(storageKey, JSON.stringify(cont));
    updateCategoryBadges(effectiveType);
}

/** حذف فيلم أو مسلسل من «متابعة المشاهدة» (نقطة الاستئناف تبقى: لو رجع يتفرج يكمل من مكانه). */
function removeContinueWatching(id, type, atIndex) {
    if (!id) return;
    id = String(id);
    const effectiveType = (type === 'movies') ? 'vod' : type;
    const storageKey = mizoAccKey('sp_continue_' + effectiveType);
    let cont = [];
    try { cont = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch (e) { }
    localStorage.setItem(storageKey, JSON.stringify(cont.filter(c => String(c) !== id)));
    const keep = it => String(it.stream_id || it.series_id) !== id;
    originalItemsArray = (originalItemsArray || []).filter(keep);
    currentItemsArray = (currentItemsArray || []).filter(keep);
    updateCategoryBadges(effectiveType);
    try {
        const cKey = 'sp_counts_' + mizoCacheUser() + '_' + effectiveType;
        const curCounts = JSON.parse(localStorage.getItem(cKey) || '{}');
        curCounts['continue'] = currentItemsArray.length;
        localStorage.setItem(cKey, JSON.stringify(curCounts));
    } catch (e) { }
    if (mzCatalogCat === 'continue' && !searchResults) {
        const scroller = getScrollTarget(type);
        const top = scroller ? scroller.scrollTop : 0;
        renderItems(currentItemsArray, type);
        if (scroller) scroller.scrollTop = top;
        const badge = document.querySelector('#vodCategories .list-item.active .cat-count');
        if (badge) badge.innerText = currentItemsArray.length;
        // الريموت: التركيز ينتقل للبطاقة اللي جات مكان المحذوفة (أو اللي قبلها لو كانت الأخيرة)
        // بدل ما يضيع، والعميل يقدر يكمل يحذف بسهم فوق ثم OK
        if (window.__mizoKeyboardNav || document.body.classList.contains('tv-device-mode')) {
            const n = currentItemsArray.length;
            const i = Math.max(0, Math.min(Number.isFinite(atIndex) ? atIndex : 0, n - 1));
            if (n && activeCatalog && !activeCatalog.nodes.has(i)) updateCatalogWindow(activeCatalog, i);
            const card = n ? ((activeCatalog && activeCatalog.nodes.get(i)) ||
                document.querySelector('#vodGrid .vod-card[data-render-index="' + i + '"]') ||
                document.querySelector('#vodGrid .vod-card')) : null;
            const target = card || document.querySelector('#vodCategories .list-item.active');
            if (target) {
                if (typeof window.mzTvFocus === 'function') window.mzTvFocus(target);
                else try { target.focus(); } catch (e) { }
            }
        }
    }
    showToast('تم الحذف من متابعة المشاهدة', 'success');
}

// ==========================================
// SEARCH LOGIC & CONTROLS (CONTENT ONLY - ALL CATALOG)
// ==========================================
function toggleLiveSearch() {
    const wrap = document.getElementById('liveItemsSearchWrap');
    if (!wrap) return;
    const isHidden = wrap.classList.toggle('hidden');
    if (!isHidden) {
        const inp = document.getElementById('searchLiveItems');
        if (inp) {
            inp.focus();
            inp.select();
        }
    } else {
        clearLiveSearch();
    }
}

function clearLiveSearch() {
    cancelCatalogSearch();
    const wrap = document.getElementById('liveItemsSearchWrap');
    if (wrap) wrap.classList.add('hidden');
    restoreLiveTitle();
    restoreCatalog('live');
}

function toggleVodSearch() {
    const wrap = document.getElementById('vodSearchWrap');
    if (!wrap) return;
    const isHidden = wrap.classList.toggle('hidden');
    if (!isHidden) {
        const inp = document.getElementById('searchVodItems');
        if (inp) {
            inp.focus();
            inp.select();
        }
    } else {
        clearVodSearch();
    }
}

function clearVodSearch() {
    cancelCatalogSearch();
    const wrap = document.getElementById('vodSearchWrap');
    if (wrap) wrap.classList.add('hidden');
    const inp = document.getElementById('searchVodItems');
    if (inp) inp.value = '';
    const ctx = currentSortContext || (state.activeTab === 'movies' ? 'vod' : 'series');
    restoreCatalog(ctx);
}

window.toggleLiveSearch = toggleLiveSearch;
window.clearLiveSearch = clearLiveSearch;
window.toggleVodSearch = toggleVodSearch;
window.clearVodSearch = clearVodSearch;


// تطبيع البحث (مثل مشغل أندرويد): أ/إ/آ=ا، ة=ه، ى=ي، بلا تشكيل. الاسم المطبَّع يُحفظ على العنصر
// فيُحسب مرة واحدة، ونتيجة بحث قديمة لا تُرسم فوق بحث أحدث.
function mzSearchNorm(s) {
    return String(s || '').toLowerCase()
        .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
        .replace(/[\u064B-\u0652]/g, '').replace(/[-_.:]/g, ' ').replace(/\s+/g, ' ').trim();
}
function mzSearchFilter(list, term) {
    const q = mzSearchNorm(term);
    return (Array.isArray(list) ? list : []).filter(i => {
        if (!i) return false;
        if (i._sn === undefined) { try { Object.defineProperty(i, '_sn', { value: mzSearchNorm(i.name), enumerable: false }); } catch (e) { return mzSearchNorm(i.name).includes(q); } }
        return i._sn.includes(q);
    });
}
function restoreLiveTitle() {
    const title = document.getElementById('liveItemsCategoryTitle');
    const category = document.querySelector('#liveCategories .list-item.active .cat-name');
    if (title) title.innerText = category ? category.innerText : 'القنوات';
}

document.addEventListener('DOMContentLoaded', () => {
    for (const id of ['searchLiveItems', 'searchVodItems']) {
        const input = document.getElementById(id);
        if (!input) continue;
        input.addEventListener('input', () => {
            searchResults = null;
            const seq = ++mzSearchSeq;
            clearTimeout(catalogSearchTimer);
            const term = searchTerm = input.value.trim().toLowerCase();
            const type = id === 'searchLiveItems' ? 'live' : currentSortContext;
            // البحث بدا: أزرار ✕ القديمة تختفي فوراً (النتائج ترسم بعد 180ms بدونها)
            if (term) document.querySelectorAll('#vodGrid .mz-cont-del').forEach(b => b.remove());
            if (!term) {
                if (type === 'live') restoreLiveTitle();
                restoreCatalog(type);
                return;
            }
            const owner = mizoCacheUser();
            const valid = () => seq === mzSearchSeq && owner === mizoCacheUser();
            catalogSearchTimer = setTimeout(async () => {
                if (!valid()) return;
                const live = type === 'live';
                if (live) {
                    const title = document.getElementById('liveItemsCategoryTitle');
                    if (title) title.innerText = 'نتائج البحث: "' + term + '"';
                }
                if (term.length >= 2) logPlayerSearchDebounced(term,
                    live ? 'قنوات البث المباشر' : type === 'vod' ? 'مكتبة الأفلام' : 'مكتبة المسلسلات');
                const action = live ? 'get_live_streams' : type === 'vod' ? 'get_vod_streams' : 'get_series';
                let source;
                try { source = await getAllStreamsForType(type, action); }
                catch (_) { source = currentItemsArray; }
                if (!valid()) return;
                searchResults = mzSearchFilter(source, term);
                renderItems(searchResults, type);
            }, 180);
        });
    }
});

let _playerSearchDebounceTimer = null;
let _playerLastSearchedQuery = '';
function logPlayerSearchDebounced(term, sectionName) {
    if (!term || term.length < 2 || term === _playerLastSearchedQuery) return;
    clearTimeout(_playerSearchDebounceTimer);
    _playerSearchDebounceTimer = setTimeout(() => {
        try {
            if (typeof logActivity === 'function') {
                _playerLastSearchedQuery = term;
                const curSrvCode = state.serverCode || sessionStorage.getItem('sp_server_code') || localStorage.getItem('sp_server_code');
                const sMap = { '001': 'سيرفر اكس', '002': 'سيرفر نوفا', '003': 'سيرفر مارفل', '004': 'سيرفر مافين', '005': 'سيرفر ميجا', '006': 'سيرفر نينجا', '007': 'سيرفر MH' };
                const sName = sMap[curSrvCode] || (curSrvCode ? `سيرفر (${curSrvCode})` : 'سيرفر IPTV');
                const activeUser = state.username || (JSON.parse(localStorage.getItem('sp_user') || '{}')).username || '';
                logActivity({
                    action: 'player_search',
                    category: 'iptv',
                    severity: 'info',
                    title: `بحث في المشغل: "${term}"`,
                    details: { query: term, section: sectionName, server: sName, username: activeUser }
                });
            }
        } catch (e) { }
    }, 1800);
}

// =========================================================
// LIVE TV VERTICAL BRIGHTNESS & VOLUME SLIDERS & GESTURES
// =========================================================
let livePlayerBrightness = 1.0;
let livePlayerVolume = 1.0;

function initLivePlayerGestures() {
    // شرائح السطوع والصوت العمودية مخصصة حصرياً للهواتف اللمسية (نقالات)
    // في الكمبيوتر وشاشات التلفزيون والرسيفر وتيفي بوكس: تلغى تماماً لأنها تعمل بالريموت أو الماوس
    if (document.body.classList.contains('desktop-device-mode') || document.body.classList.contains('tv-device-mode')) {
        return;
    }

    const wrapper = document.getElementById('livePlayerWrapper');
    if (!wrapper || wrapper._hasGestureEngine) return;
    wrapper._hasGestureEngine = true;

    const bSlider = document.getElementById('liveSliderBrightness');
    const bFill = document.getElementById('liveSliderBrightnessFill');
    const bVal = document.getElementById('liveSliderBrightnessVal');

    const vSlider = document.getElementById('liveSliderVolume');
    const vFill = document.getElementById('liveSliderVolumeFill');
    const vVal = document.getElementById('liveSliderVolumeVal');

    function updateLiveBrightness(delta) {
        livePlayerBrightness = Math.max(0.2, Math.min(1.6, livePlayerBrightness + delta));
        const video = wrapper.querySelector('video');
        if (video) {
            video.style.filter = `brightness(${livePlayerBrightness})`;
        }
        const pct = Math.round((livePlayerBrightness / 1.6) * 100);
        if (bFill) bFill.style.height = `${pct}%`;
        if (bVal) bVal.innerText = `${pct}%`;
        if (bSlider) {
            bSlider.classList.add('active');
            clearTimeout(bSlider._timer);
            bSlider._timer = setTimeout(() => bSlider.classList.remove('active'), 2500);
        }
    }

    function updateLiveVolume(delta) {
        if (window.vjsPlayer && !window.vjsPlayer.muted()) livePlayerVolume = window.vjsPlayer.volume(); // قد يتغيّر من الأزرار أو لوحة المفاتيح
        livePlayerVolume = Math.max(0.0, Math.min(1.0, livePlayerVolume + delta));
        const video = wrapper.querySelector('video');
        if (video) {
            video.volume = livePlayerVolume;
        }
        if (window.vjsPlayer) {
            try { window.vjsPlayer.volume(livePlayerVolume); } catch (e) { }
        }
        const pct = Math.round(livePlayerVolume * 100);
        if (vFill) vFill.style.height = `${pct}%`;
        if (vVal) vVal.innerText = `${pct}%`;
        if (vSlider) {
            vSlider.classList.add('active');
            clearTimeout(vSlider._timer);
            vSlider._timer = setTimeout(() => vSlider.classList.remove('active'), 2500);
        }
    }

    let touchStartY = 0;
    let touchStartX = 0;
    let isDragging = false;
    let isBrightnessSide = false;

    wrapper.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];
        const rect = wrapper.getBoundingClientRect();
        touchStartY = touch.clientY;
        touchStartX = touch.clientX;
        isDragging = false;
        // In Arabic RTL layout, brightness slider is on left side (x < 50%)
        isBrightnessSide = (touchStartX - rect.left) < (rect.width * 0.5);
    }, { passive: true });

    wrapper.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];
        const deltaY = touchStartY - touch.clientY;
        const deltaX = Math.abs(touch.clientX - touchStartX);

        if (!isDragging && Math.abs(deltaY) > 12 && Math.abs(deltaY) > deltaX) {
            isDragging = true;
        }

        if (isDragging) {
            const rect = wrapper.getBoundingClientRect();
            const step = deltaY / (rect.height * 0.75);
            if (isBrightnessSide) {
                updateLiveBrightness(step);
            } else {
                updateLiveVolume(step);
            }
            touchStartY = touch.clientY;
        }
    }, { passive: true });

    wrapper.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.05 : -0.05;
        const rect = wrapper.getBoundingClientRect();
        if ((e.clientX - rect.left) < (rect.width * 0.5)) {
            updateLiveBrightness(delta);
        } else {
            updateLiveVolume(delta);
        }
    }, { passive: false });

    // Desktop PC mouse drag support
    let isMouseDown = false;
    let mouseStartY = 0;
    let mouseStartX = 0;
    let isMouseDragging = false;
    let isMouseBrightnessSide = false;

    wrapper.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || e.target.closest('button, a, input, select, .vjs-control-bar, .channel-item')) return;
        const rect = wrapper.getBoundingClientRect();
        mouseStartY = e.clientY;
        mouseStartX = e.clientX;
        isMouseDown = true;
        isMouseDragging = false;
        isMouseBrightnessSide = (mouseStartX - rect.left) < (rect.width * 0.5);
    });

    window.addEventListener('mousemove', (e) => {
        if (!isMouseDown) return;
        const deltaY = mouseStartY - e.clientY;
        const deltaX = Math.abs(e.clientX - mouseStartX);

        if (!isMouseDragging && Math.abs(deltaY) > 8 && Math.abs(deltaY) > deltaX) {
            isMouseDragging = true;
        }

        if (isMouseDragging) {
            const rect = wrapper.getBoundingClientRect();
            const step = deltaY / (rect.height * 0.75);
            if (isMouseBrightnessSide) {
                updateLiveBrightness(step);
            } else {
                updateLiveVolume(step);
            }
            mouseStartY = e.clientY;
        }
    });

    window.addEventListener('mouseup', () => {
        isMouseDown = false;
        isMouseDragging = false;
    });
}

// =========================================================
// عزل الشاشات الخلفية ومنع تسرب التركيز (Phantom Focus Prevention)
// =========================================================
/*
 * هل توجد نافذة حقيقية مفتوحة؟ رسائل التنبيه الصغيرة (toast) ليست نوافذ: هي في
 * حاوية .swal2-container مثل النوافذ، فكانت تُحسب نافذة وتُعزل الشاشة التي تحتها.
 * وقعت هذه بالضبط بعد تسجيل الخروج: رسالة "تم تسجيل الخروج بنجاح" تظهر لحظة عرض
 * شاشة كود السيرفر، فتُعزل الشاشة وزر "الاتصال بالسيرفر" لا يقبل أي نقرة، ولا يفكّها
 * إلا Escape. قِستُ ذلك فعلياً في برنامج الكمبيوتر.
 * ونافذة تسجيل الخروج أثناء اختفائها (قبل حذفها بلحظات) ليست مفتوحة أيضاً.
 */
function isBlockingModalOpen() {
    if (document.querySelector('.mz-dlg-overlay, .mz-vpn-overlay')) return true;
    if (document.getElementById('mzFeedbackModal') || document.getElementById('mzMomentsModal')) return true;
    const candidates = document.querySelectorAll(
        '#almezoAiModal:not(.hidden), #speedTestModal:not(.hidden), #fullscreenVideoModal:not(.hidden), #playlistsModal:not(.hidden), #deviceModeModal:not(.hidden), #trailerModal:not(.hidden), #sortModal:not(.hidden), .custom-logout-modal, .swal2-container, .modal:not(.hidden)'
    );
    for (const m of candidates) {
        if (m.classList.contains('swal2-container') && m.querySelector('.swal2-toast')) continue;
        if (m.style && (m.style.opacity === '0' || m.style.pointerEvents === 'none')) continue;
        return true;
    }
    return false;
}

/**
 * إعادة التركيز إلى مكانه بعد إغلاق نافذة. ليس في لحظة الإغلاق نفسها: الصفحة تكون ما زالت معزولة (inert)
 * فيضيع التركيز، وتبدأ لوحة المفاتيح من أول الشاشة.
 */
function mzRefocus(el) {
    if (!el || !window.__mizoKeyboardNav) return;
    setTimeout(() => {
        const now = document.activeElement;
        if (now && now !== document.body && now.getClientRects().length && !now.closest('[inert]')) return;
        if (!el.isConnected || !el.getClientRects().length || el.closest('[inert]')) return;
        if (window.mzTvFocus) window.mzTvFocus(el);
    }, 40);
}
window.mzRefocus = mzRefocus;

// كل ما يُفتح فوق الشاشة: الأسهم تبقى داخله، والتركيز يعود إلى مكانه بعد إغلاقه
const MZ_WINDOWS = '.mz-dlg-overlay, .mz-vpn-overlay, .mdl-overlay.open, .header-dropdown:not(.hidden), #mzFeedbackModal, #mzMomentsModal, #mzMatchesModal, #mzTour, dialog, #almezoAiModal:not(.hidden), #speedTestModal:not(.hidden), #fullscreenVideoModal:not(.hidden), #playlistsModal:not(.hidden), #deviceModeModal:not(.hidden), #trailerModal:not(.hidden), #sortModal:not(.hidden), .custom-logout-modal, .swal2-container, .modal:not(.hidden)';
let mzPlace = null, mzModalWasOpen = false; // آخر عنصر كان عليه التركيز في الشاشة نفسها، لا في نافذة فوقها
document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el || !el.closest || el === document.body) return;
    if (mzModalWasOpen && isBlockingModalOpen()) return; // العلامة وحدها لا تكفي: النافذة قد تعيد التركيز بنفسها لحظة إغلاقها
    if (!el.closest(MZ_WINDOWS)) mzPlace = { el, screen: currentScreenId };
});

function syncModalInertState() {
    try {
        const isModalOpen = isBlockingModalOpen();
        if (mzModalWasOpen && !isModalOpen && mzPlace && mzPlace.screen === currentScreenId) mzRefocus(mzPlace.el);
        mzModalWasOpen = isModalOpen;
        document.querySelectorAll('.app-screen-container').forEach(s => {
            if (isModalOpen) {
                s.inert = true;
                s.setAttribute('aria-hidden', 'true');
            } else {
                const isCurrent = (s.id === currentScreenId && !s.classList.contains('hidden'));
                s.inert = !isCurrent;
                if (isCurrent) {
                    s.removeAttribute('aria-hidden');
                } else {
                    s.setAttribute('aria-hidden', 'true');
                }
            }
        });
        const nav = document.getElementById('dashboard-nav');
        if (nav) {
            nav.inert = isModalOpen;
            if (isModalOpen) nav.setAttribute('aria-hidden', 'true');
            else nav.removeAttribute('aria-hidden');
        }
    } catch (e) { }
}

// مراقبة النوافذ المنبثقة تلقائياً لعزل الشاشات الخلفية فور فتح أي نافذة
if (typeof MutationObserver !== 'undefined') {
    const modalObserver = new MutationObserver(() => {
        syncModalInertState();
    });
    window.addEventListener('DOMContentLoaded', () => {
        syncModalInertState();
        document.querySelectorAll('#playlistsModal, #deviceModeModal, #sortModal, #fullscreenVideoModal, #trailerModal, #almezoAiModal, .modal').forEach(m => {
            modalObserver.observe(m, { attributes: true, attributeFilter: ['class', 'style'] });
        });
        // النوافذ المؤقتة (تسجيل الخروج، رسائل SweetAlert) تُضاف وتُحذف مباشرة تحت body،
        // وبلا هذه المراقبة كان العزل المحسوب لحظة ظهورها يبقى بعد زوالها.
        modalObserver.observe(document.body, { childList: true });
    });
}

// حارس تهيئة واحدة: كانت الدالة تُستدعى من مساعد الميزو مع كل رسالة جديدة، فتُضاف في كل مرة
// مستمعات keydown/touchstart/mousedown/F11 جديدة فوق القديمة. بعد عشر رسائل تصبح كل ضغطة سهم
// تنفَّذ عشر مرات (قفزات في التركيز وإطارات خضراء تظهر فجأة واستهلاك متزايد للمعالج).
// المحرك يقرأ العناصر من الصفحة لحظياً عند كل ضغطة، فلا حاجة لإعادة تهيئته أبداً.
let tvNavigationEngineInitialized = false;

function initTvNavigationEngine() {
    if (tvNavigationEngineInitialized) return;
    tvNavigationEngineInitialized = true;

    let currentFocusedEl = null;

    const FOCUSABLE_SELECTOR = [
        '.dash-card',
        '.card-refresh-btn',
        '.ai-floating-trigger',
        '#aiFloatingTrigger',
        '.lang-floating-trigger',
        '#mizoLangBtn',
        '.nav-action-btn',
        '.cat-item',
        '.list-item',
        '.live-card',
        '.live-channel-card',
        '.vod-card',
        '.mz-cont-del',
        '.episode-card',
        '.server-card',
        '.device-card',
        '.btn-select-mode',
        '.nav-btn-device-mode',
        '.action-btn-native-player',
        '.action-btn-fullscreen',
        '.action-btn-fav',
        '.live-fullscreen-btn-overlay',
        '.btn-close-video',
        '.btn-close-trailer',
        '.action-btn',
        '.btn-primary',
        '.btn-close-playlists',
        '.btn-close-device-mode',
        '.btn-close-live-player',
        '.btn-server-option',
        '.vjs-control-bar .vjs-button',
        '.vjs-play-control',
        '.vjs-volume-panel .vjs-mute-control',
        '.custom-vjs-aspect-btn',
        '.custom-vjs-fs-btn',
        '.custom-vjs-btn',
        // عناصر كانت خارج تغطية الريموت تماماً: أزرار البحث والخيارات في ترويسة القوائم،
        // وعناصر القائمة المنسدلة (الترتيب/إخفاء الأسماء)، وزر مسح البحث، وأزرار مساعد الميزو
        '.header-icon-btn',
        '.dropdown-item',
        '.prominent-search-clear',
        '.ai-chip-btn',
        '.ai-btn-icon',
        '.ai-btn-send',
        '.ai-btn-mic',
        '.ai-btn-close',
        '.ai-card-btn-play',
        '.ai-btn-quality',
        '.ai-history-item',
        'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])',
        'textarea:not([disabled])',
        '[tabindex="0"]',
        'a[href]'
    ].join(',');

    function getVisibleFocusables() {
        // فحص النوافذ المنبثقة النشطة لحصر التركيز داخلها ومنع تسرب الأسهم لخلفية الشاشة
        // نافذة التنبيه/التأكيد أولاً: قد تُفتح فوق نافذة أخرى (تأكيد حذف فوق قوائم التشغيل)
        const overlays = document.querySelectorAll(MZ_WINDOWS);
        // القناة بملء الشاشة: القوائم خلف الصورة، فلا ينتقل التركيز إليها
        const liveFull = document.body.classList.contains('in-live-fullscreen') && document.getElementById('livePlayerWrapper');
        const activeModal = Array.from(overlays).reverse().find(el => !(el.classList.contains('swal2-container') && el.querySelector('.swal2-toast')) &&
            !el.closest('.hidden,[hidden],[inert]') &&
            el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
        let container = activeModal || liveFull;
        let includeNav = false;

        if (!container) {
            // حصر الحاوية حصرياً في الشاشة النشطة الحالية لمنع تسرب التركيز إلى الشاشات المفتوحة بالخلفية
            container = document.getElementById(currentScreenId);
            if (!container) {
                container = document.querySelector('.app-screen-container:not(.hidden)') || document.body;
            }
            // تضمين أزرار النافبار العلوي النشط فقط إذا كانت الشاشة الحالية تدعم ظهوره ولم يكن معطلاً بـ inert
            const nav = document.getElementById('dashboard-nav');
            if (nav && !nav.classList.contains('hidden') && nav.getClientRects().length && !nav.inert) {
                includeNav = true;
            }
        }

        let all = [];
        if (container) {
            all = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
        }
        if (includeNav) {
            const nav = document.getElementById('dashboard-nav');
            if (nav) {
                const navItems = Array.from(nav.querySelectorAll(FOCUSABLE_SELECTOR));
                all = navItems.concat(all);
            }
        }

        return all.filter(el => {
            if (el.disabled || el.closest('[hidden], [aria-hidden="true"]')) return false;
            if (el.inert || el.closest('[inert]')) return false;
            if (el.classList.contains('hidden')) return false;
            if (el.closest('.hidden')) return false;
            if (el.classList.contains('vjs-slider')) return false; // التقديم والصوت بالأسهم مباشرة (onPlayerKey)
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || (style.opacity === '0' && !el.classList.contains('dash-card'))) return false;
            const r = el.getBoundingClientRect();
            // عناصر الشاشة القابلة للتمرير (البطاقات والقوائم) يجب شملها لتتمكن الأسهم والريموت من النزول إليها
            const isScrollChild = !!el.closest('#vodGrid, #liveChannels, .list-container, .vod-grid');
            if (isScrollChild) {
                return r.width > 0 && r.height > 0;
            }
            return r.width > 0 && r.height > 0 && r.bottom >= -100 && r.top <= ((window.innerHeight || document.documentElement.clientHeight) + 100);
        });
    }

    /**
     * وضع الإدخال الحالي. الإطار الأخضر يخص التنقل بلوحة المفاتيح والريموت فقط؛ كان يظهر
     * لمستخدم الماوس أيضاً لأن البرنامج يضع التركيز تلقائياً عند كل تغيير شاشة.
     */
    window.__mizoKeyboardNav = false;
    function markKeyboardNav() {
        window.__mizoKeyboardNav = true;
        document.body.classList.add('kbd-nav');
    }
    function markPointerNav() {
        window.__mizoKeyboardNav = false;
        document.body.classList.remove('kbd-nav');
        clearTvFocus();
    }
    window.addEventListener('mousedown', markPointerNav, { passive: true });

    function setFocus(el) {
        if (!el) return;
        // لا إطار ولا تركيز قسري ما دام المستخدم يعمل بالماوس
        if (!window.__mizoKeyboardNav) return;
        if (currentFocusedEl && currentFocusedEl !== el) {
            currentFocusedEl.classList.remove('tv-focused');
        }
        currentFocusedEl = el;
        el.classList.add('tv-focused');
        document.body.classList.add('tv-mode');

        // إبقاء شريط التحكم بمشغل الفيديو ظاهراً أثناء تنقل الريموت فوق أزراره
        if (el.closest('.video-js') || el.closest('#livePlayerWrapper')) {
            const vjs = el.closest('.video-js');
            if (vjs) {
                vjs.classList.add('vjs-user-active');
                vjs.classList.remove('vjs-user-inactive');
            }
        }

        if (window.MizoDisplay) {
            window.MizoDisplay.focus(el);
            return;
        }
        try {
            el.focus({ preventScroll: true });
        } catch (e) { }
        try {
            el.scrollIntoView({ behavior: el.hasAttribute('data-render-index') ? 'instant' : 'smooth', block: 'nearest', inline: 'nearest' });
        } catch (e) { el.scrollIntoView(false); }
    }

    // لشاشات تعيد رسم البطاقات (حذف من «متابعة المشاهدة»): تنقل إطار الريموت لبطاقة جديدة
    window.mzTvFocus = setFocus;

    // قائمة «خيارات» الصغيرة فوق القنوات والأفلام: يغلقها الرجوع أو نقرة خارجها، وكانت تبقى مفتوحة
    window.mzCloseMenu = function () {
        const menu = document.querySelector('.header-dropdown:not(.hidden)');
        if (!menu) return false;
        menu.classList.add('hidden');
        if (window.__mizoKeyboardNav && menu.previousElementSibling) setFocus(menu.previousElementSibling);
        return true;
    };
    document.addEventListener('click', (e) => {
        const menu = document.querySelector('.header-dropdown:not(.hidden)');
        if (menu && !menu.contains(e.target) && !(menu.previousElementSibling && menu.previousElementSibling.contains(e.target))) menu.classList.add('hidden');
    }, true);

    function clearTvFocus() {
        if (currentFocusedEl) {
            currentFocusedEl.classList.remove('tv-focused');
            currentFocusedEl = null;
        }
        document.body.classList.remove('tv-mode');
    }

    function findNextElement(direction) {
        // ✕ «متابعة المشاهدة» يوصلها سهم فوق من بطاقتها فقط (محرك الشبكة)، مش البحث الهندسي العام
        const focusables = getVisibleFocusables().filter(el => !el.classList.contains('mz-cont-del'));
        if (!focusables.length) return null;
        if (currentFocusedEl && currentFocusedEl.classList.contains('mz-cont-del')) {
            const card = currentFocusedEl.closest('.vod-card');
            if (card && focusables.includes(card)) setFocus(card);
        }

        if (!currentFocusedEl || !focusables.includes(currentFocusedEl)) {
            const dashCard = focusables.find(e => e.classList.contains('dash-card'));
            return dashCard || focusables[0];
        }

        if (window.MizoDisplay) return window.MizoDisplay.neighbor(currentFocusedEl, focusables, direction);
        const currentRect = currentFocusedEl.getBoundingClientRect();
        const curCx = currentRect.left + currentRect.width / 2;
        const curCy = currentRect.top + currentRect.height / 2;

        let bestCandidate = null;
        let bestScore = Infinity;

        for (const candidate of focusables) {
            if (candidate === currentFocusedEl) continue;
            const rect = candidate.getBoundingClientRect();
            const candCx = rect.left + rect.width / 2;
            const candCy = rect.top + rect.height / 2;

            const dx = candCx - curCx;
            const dy = candCy - curCy;

            let isDirectionValid = false;
            let primaryDist = 0;
            let secondaryDist = 0;

            if (direction === 'up') {
                if (dy < -4) {
                    isDirectionValid = true;
                    primaryDist = Math.abs(dy);
                    secondaryDist = Math.abs(dx);
                }
            } else if (direction === 'down') {
                if (dy > 4) {
                    isDirectionValid = true;
                    primaryDist = Math.abs(dy);
                    secondaryDist = Math.abs(dx);
                }
            } else if (direction === 'left') {
                if (dx < -4) {
                    isDirectionValid = true;
                    primaryDist = Math.abs(dx);
                    secondaryDist = Math.abs(dy);
                }
            } else if (direction === 'right') {
                if (dx > 4) {
                    isDirectionValid = true;
                    primaryDist = Math.abs(dx);
                    secondaryDist = Math.abs(dy);
                }
            }

            if (isDirectionValid) {
                const score = primaryDist + (secondaryDist * 1.8);
                if (score < bestScore) {
                    bestScore = score;
                    bestCandidate = candidate;
                }
            }
        }

        return bestCandidate;
    }

    // ---------------------------------------------------------------- لوحة المفاتيح أثناء المشاهدة

    /** نافذة أو لوحة فوق المشغل لها مفاتيحها: اختصارات المشاهدة تسكت حتى تُغلق. */
    const PLAYER_COVERS = '.mz-dlg-overlay, #mzFeedbackModal, #almezoAiModal, #speedTestModal, #playlistsModal, #deviceModeModal, ' +
        '#trailerModal, #sortModal, .custom-logout-modal, .custom-confirm-overlay, .custom-alert-overlay, .swal2-container, dialog[open], ' +
        '.mz-notif-panel.open, #mzTour, #mzDisplaySupport, #almezo-inapp-update-overlay, .mz-play-fail, .mz-info, #mzNextOverlay, .mzmo-ask, #mzMomentsModal';
    function playerCovered() {
        return Array.from(document.querySelectorAll(PLAYER_COVERS)).some((el) =>
            !(el.classList.contains('swal2-container') && el.querySelector('.swal2-toast')) &&
            !el.closest('.hidden, [hidden]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    }
    /** film = فيلم أو حلقة، full = قناة بملء الشاشة، small = قناة بجانب القائمة، '' = لا مشاهدة. */
    function playerMode() {
        const p = window.vjsPlayer;
        if (!p || !p.el() || !currentStreamInfo) return '';
        const film = document.getElementById('fullscreenVideoModal');
        if (film && !film.classList.contains('hidden')) return 'film';
        const live = document.getElementById('livePlayerWrapper');
        if (!live || !live.classList.contains('is-playing') || currentScreenId !== 'live-screen') return '';
        return live.classList.contains('live-fullscreen-mode') ? 'full' : 'small';
    }

    let heldKeys = 0, lastHeldAt = 0;
    /**
     * المسافة وK تشغيل وإيقاف، M كتم، F ملء الشاشة، والأسهم في الفيلم تقديم وصوت. Enter يُظهر الأزرار فتنتقل
     * الأسهم بينها. بأرقام المفاتيح لا بحروفها، فتعمل واللغة عربية. يسبق video.js لأن أزراره تبتلع المفاتيح:
     * كان من يضغط زر الكتم بالماوس ثم المسافة يلغي الكتم بدل أن يوقف الفيلم.
     */
    function onPlayerKey(e) {
        if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
        const mode = playerMode();
        if (!mode || playerCovered()) return;
        const el = document.activeElement;
        if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
        const p = window.vjsPlayer, root = p.el(), live = currentStreamInfo.type === 'live', key = e.key || '';
        const take = () => { e.preventDefault(); e.stopPropagation(); };

        if (live && key >= '0' && key <= '9' && key.length === 1) { take(); if (!e.repeat) handleTvNumericKey(key); return; }
        if (live && (key === 'ChannelUp' || key === 'PageUp' || key === 'ChannelDown' || key === 'PageDown')) {
            take();
            playAdjacentLiveChannel(/Up$/.test(key) ? -1 : 1);
            return;
        }
        if (live && (key === 'Info' || key === 'Menu' || key === 'Guide')) {
            take();
            showTvLiveOsd(currentStreamInfo.name, currentStreamInfo.icon);
            return;
        }
        if (key === ' ' || e.code === 'KeyK') {
            // بجانب القائمة: المسافة على زر خارج المشغل تضغطه هو
            if (key === ' ' && mode === 'small' && el && !root.contains(el) && el.matches('button, a[href], [role="button"]')) return;
            take();
            if (!e.repeat) mzTogglePlay();
            return;
        }
        if (e.code === 'KeyM') { take(); if (!e.repeat) mzToggleMute(); return; }
        if (e.code === 'KeyF') { take(); if (!e.repeat && mode !== 'film') toggleLivePlayerFullscreen(); return; }

        const dir = { ArrowLeft: 'left', ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down' }[key] ||
            { 37: 'left', 38: 'up', 39: 'right', 40: 'down' }[e.keyCode];
        const ok = key === 'Enter' || key === 'Select' || e.keyCode === 13 || (e.keyCode === 23 && key.length !== 1);
        if (!dir && !ok) return;
        // زر داخل المشغل عليه إطار لوحة المفاتيح والأزرار ظاهرة
        const real = el && el !== root && el.tagName !== 'VIDEO' && root.contains(el) && el.matches(FOCUSABLE_SELECTOR) ? el : null;
        const at = window.__mizoKeyboardNav && !root.classList.contains('vjs-user-inactive')
            ? real || (currentFocusedEl && currentFocusedEl.isConnected && root.contains(currentFocusedEl) ? currentFocusedEl : null) : null;
        if (at) {
            take();
            mzHoldBar(p);
            if (ok) { if (!e.repeat) at.click(); return; }
            if (currentFocusedEl !== at) setFocus(at);
            const next = findNextElement(dir);
            if (next) setFocus(next);
            else if (dir === 'down' && mode !== 'small') { // أسفل الأزرار: تختفي وتعود الأسهم للتقديم والصوت
                clearTvFocus();
                at.blur();
                clearInterval(mzBarTimer);
                p.userActive(false);
            }
            return;
        }
        if (mode === 'small') return; // الأسهم وEnter للقائمة بجانب المشغل
        take();
        if (dir) {
            const now = Date.now();
            if (!e.repeat) heldKeys = 0;
            else if (now - lastHeldAt < 110) return; // الضغط المستمر يرسل 30 ضغطة في الثانية
            else heldKeys++;
            lastHeldAt = now;
            if (dir === 'up' || dir === 'down') { mzVolumeBy(dir === 'up' ? 0.05 : -0.05); return; }
            if (!live) { mzSeekBy(dir === 'right', heldKeys); return; }
        }
        if (e.repeat) return;
        markKeyboardNav();
        mzHoldBar(p);
        if (live) showTvLiveOsd(currentStreamInfo.name, currentStreamInfo.icon);
        setFocus(root.querySelector('.vjs-play-control'));
    }
    window.addEventListener('keydown', onPlayerKey, true);

    // تنظيم سرعة أسهم الريموت: عند الضغط المستمر يرسل الريموت ~30 ضغطة في الثانية، وكل ضغطة
    // تفحص كل عناصر الشاشة (قد تكون آلاف البطاقات). على الأجهزة الضعيفة تتراكم هذه الأعمال
    // فيتأخر التركيز ثم يقفز فجأة. نسمح بحركة واحدة كل فترة قصيرة جداً لا يلاحظها المستخدم.
    let lastArrowMoveTime = 0;
    const ARROW_MOVE_MIN_INTERVAL_MS = 70;

    window.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || document.getElementById('mzDisplaySupport') ||
            document.querySelector('.mz-notif-panel.open')) return;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter'].includes(e.key)
            || (e.keyCode >= 37 && e.keyCode <= 40) || e.keyCode === 9 || e.keyCode === 13) {
            markKeyboardNav();
        }
        if (currentFocusedEl && (currentFocusedEl.isConnected === false || currentFocusedEl.disabled ||
            currentFocusedEl.closest('.hidden, [inert], [hidden]') || !currentFocusedEl.getClientRects().length)) clearTvFocus();
        const isArrowKey = (e.keyCode >= 37 && e.keyCode <= 40) || /^Arrow/.test(e.key || '');
        if (isArrowKey && e.repeat) {
            const nowTs = Date.now();
            if (nowTs - lastArrowMoveTime < ARROW_MOVE_MIN_INTERVAL_MS) {
                const tag = document.activeElement && document.activeElement.tagName;
                if (tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
                return;
            }
            lastArrowMoveTime = nowTs;
        } else if (isArrowKey) {
            lastArrowMoveTime = Date.now();
        }

        const activeTag = (document.activeElement && document.activeElement.tagName) ? document.activeElement.tagName.toUpperCase() : '';
        const targetTag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
        const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag) ||
            ['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag) ||
            (document.activeElement && document.activeElement.isContentEditable) ||
            (e.target && e.target.isContentEditable);

        // تحكم ذكي أثناء الكتابة في حقول البحث لمنع فقدان التركيز
        if (isInput) {
            if (e.key === 'Backspace' || e.keyCode === 8 || e.key === 'Delete' || e.keyCode === 46 ||
                e.key === 'ArrowLeft' || e.keyCode === 37 || e.key === 'ArrowRight' || e.keyCode === 39) {
                return; // السماح بالكتابة والمسح الطبيعي
            }
            const isSearchInput = (e.target.id === 'searchLiveItems' || e.target.id === 'searchVodItems' || e.target.id === 'searchVod' || e.target.id === 'searchLive' || e.target.id === 'searchSeries' || (e.target.closest && e.target.closest('#vodItemsSearchWrap, .search-box')));
            if (isSearchInput && (e.key === 'ArrowDown' || e.keyCode === 40 || e.key === 'Enter' || e.keyCode === 13)) {
                e.preventDefault();
                if (document.activeElement && typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur();
                }
                // الانتقال المباشر لأول بطاقة في النتائج (أفلام، مسلسلات، قنوات)
                if (activeCatalog && !activeCatalog.nodes.has(0)) updateCatalogWindow(activeCatalog, 0);
                const firstResult = activeCatalog && activeCatalog.scroller.clientHeight && activeCatalog.nodes.get(0);
                if (firstResult) {
                    setFocus(firstResult);
                    return;
                }
            }
            if (!isSearchInput && (e.key === 'ArrowDown' || e.keyCode === 40 || e.key === 'ArrowUp' || e.keyCode === 38)) {
                // إذا كان حقلاً عادياً (كود السيرفر أو داخل نافذة منبثقة): نسمح للأسهم بالانتقال للحقل أو الزر التالي بسلاسة
            } else if (e.key === 'Escape' || e.keyCode === 27) {
                if (document.activeElement && typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur();
                }
                return;
            }
        }

        // Tab ينقل التركيز الفعلي بس؛ نلحق المحرك بيه قبل الأسهم وOK، وإلا OK يضغط العنصر القديم
        // (مثلاً يحذف بطاقة غير اللي عليها الإطار)
        // 23/66 أرقام أندرويد لزر الوسط؛ في الكيبورد 66 = حرف B، فما نحسبوهمش لو المفتاح حرف مكتوب
        const isOkKey = e.key === 'Enter' || e.keyCode === 13 || e.key === 'Select' ||
            ((e.keyCode === 23 || e.keyCode === 66) && !(e.key && e.key.length === 1));
        const realEl = document.activeElement;
        if ((isArrowKey || isOkKey) && !isInput && currentFocusedEl &&
            realEl && realEl !== currentFocusedEl && realEl !== document.body &&
            realEl.matches && realEl.matches(FOCUSABLE_SELECTOR) && getVisibleFocusables().includes(realEl)) {
            setFocus(realEl);
        }

        // Dashboard arrows use the same spatial search as the rest of the interface.
        // A hidden or fixed-position shortcut must not consume the key.
        if (isArrowKey && !isInput && !currentFocusedEl && document.activeElement &&
            document.activeElement !== document.body && getVisibleFocusables().includes(document.activeElement)) {
            setFocus(document.activeElement);
        }

        // زر ✕ في «متابعة المشاهدة»: الريموت يوصله بسهم فوق من البطاقة، وسهم تحت يرجعه لها،
        // وباقي الأسهم تكمل من البطاقة نفسها (بدون ما تمر على ✕ متاع البطاقات الثانية)
        const contDelCard = !isInput && currentFocusedEl && isArrowKey && currentFocusedEl.classList.contains('mz-cont-del')
            ? currentFocusedEl.closest('[data-render-index]') : null;
        if (contDelCard && (e.key === 'ArrowDown' || e.keyCode === 40)) {
            e.preventDefault();
            setFocus(contDelCard);
            return;
        }
        if (!contDelCard && !isInput && currentFocusedEl && isArrowKey && (e.key === 'ArrowUp' || e.keyCode === 38) &&
            currentFocusedEl.hasAttribute('data-render-index')) {
            const del = currentFocusedEl.querySelector(':scope > .mz-cont-del');
            if (del && del.getClientRects().length) {
                e.preventDefault();
                setFocus(del);
                return;
            }
        }
        const gridFrom = contDelCard || currentFocusedEl;

        // Follow the actual grid, including one-column channel lists and partial final rows.
        if (!isInput && gridFrom && activeCatalog && gridFrom.hasAttribute('data-render-index') &&
            activeCatalog.grid.contains(gridFrom) && isArrowKey) {
            const view = activeCatalog;
            const index = Number(gridFrom.dataset.renderIndex);
            const columns = catalogColumns(view.grid);
            const rowStart = index - index % columns;
            const live = view.type === 'live';
            const sidebar = live ? '#liveCategories' : '#vodCategories';
            const category = () => document.querySelector(sidebar + ' .list-item.active') ||
                document.querySelector(sidebar + ' .list-item');
            let next = index;
            let control;
            if (e.key === 'ArrowUp' || e.keyCode === 38) {
                if (rowStart) next -= columns;
                else {
                    const input = document.getElementById(live ? 'searchLiveItems' : 'searchVodItems');
                    const trigger = document.getElementById(live ? 'btnLiveSearchTrigger' : 'btnVodSearchTrigger');
                    control = input && input.getClientRects().length ? input :
                        trigger && trigger.getClientRects().length ? trigger : category();
                }
            } else if (e.key === 'ArrowDown' || e.keyCode === 40) {
                if (rowStart + columns < view.items.length) next = Math.min(index + columns, view.items.length - 1);
            } else {
                // نحو بداية الصف (جهة الأقسام): يمين في العربي، يسار في الإنجليزي
                const ltr = getComputedStyle(view.grid).direction === 'ltr';
                const right = e.key === 'ArrowRight' || e.keyCode === 39;
                if (right !== ltr) {
                    if (index === rowStart) control = category();
                    else next--;
                } else if (index - rowStart + 1 < columns && index + 1 < view.items.length) {
                    next++;
                }
            }
            e.preventDefault();
            if (control) setFocus(control);
            else if (next !== index) {
                if (!view.nodes.has(next)) updateCatalogWindow(view, next);
                if (view.nodes.has(next)) setFocus(view.nodes.get(next));
            } else if (contDelCard) setFocus(contDelCard);
            return;
        }

        // تنقل ذكي من قائمة الأقسام إلى شبكة البطاقات (البث المباشر والأفلام والمسلسلات)
        // الأقسام في بداية السطر: الشبكة يسارها في العربي ويمينها في الإنجليزي
        const uiLtr = document.documentElement.dir === 'ltr' || getComputedStyle(document.body).direction === 'ltr';
        const keyToGrid = uiLtr ? (e.key === 'ArrowRight' || e.keyCode === 39) : (e.key === 'ArrowLeft' || e.keyCode === 37);
        const keyToCats = uiLtr ? (e.key === 'ArrowLeft' || e.keyCode === 37) : (e.key === 'ArrowRight' || e.keyCode === 39);
        if (currentFocusedEl && (currentFocusedEl.classList.contains('cat-item') || (currentFocusedEl.classList.contains('list-item') && currentFocusedEl.closest('#liveCategories, #vodCategories')))) {
            if (keyToGrid) {
                const isLiveCat = !!currentFocusedEl.closest('#liveCategories');
                const view = activeCatalog;
                const firstVisible = view && view.stride ? Math.floor(view.scroller.scrollTop / view.stride) * view.columns : 0;
                const firstTargetCard = view && isLiveCat === (view.type === 'live') &&
                    (view.nodes.get(firstVisible) || view.nodes.get(view.start));
                if (firstTargetCard) {
                    e.preventDefault();
                    setFocus(firstTargetCard);
                    return;
                }
            }
        } else if (currentFocusedEl && (currentFocusedEl.classList.contains('list-item') || currentFocusedEl.classList.contains('vod-card') || currentFocusedEl.classList.contains('live-card')) && currentFocusedEl.closest('#liveChannels')) {
            if (keyToCats) {
                const activeCat = document.querySelector('#liveCategories .list-item.active, #liveCategories .list-item');
                if (activeCat) {
                    e.preventDefault();
                    setFocus(activeCat);
                    return;
                }
            }
        }

        if (e.key === 'ArrowUp' || e.keyCode === 38) {
            const next = findNextElement('up');
            if (next) {
                e.preventDefault();
                setFocus(next);
            }
        } else if (e.key === 'ArrowDown' || e.keyCode === 40) {
            const next = findNextElement('down');
            if (next) {
                e.preventDefault();
                setFocus(next);
            }
        } else if (e.key === 'ArrowLeft' || e.keyCode === 37) {
            const next = findNextElement('left');
            if (next) {
                e.preventDefault();
                setFocus(next);
            }
        } else if (e.key === 'ArrowRight' || e.keyCode === 39) {
            const next = findNextElement('right');
            if (next) {
                e.preventDefault();
                setFocus(next);
            }
        } else if (isOkKey) {
            // التركيز الفعلي على عنصر برّا المحرك (زر تصغير النافذة مثلاً): نخلّي المتصفح يضغطه هو،
            // وما نضغطوش العنصر القديم اللي عليه الإطار
            const realFocus = document.activeElement;
            if (currentFocusedEl && realFocus && realFocus !== document.body && realFocus !== currentFocusedEl &&
                !currentFocusedEl.contains(realFocus)) {
                clearTvFocus();
                return;
            }
            if (currentFocusedEl && !isInput && !['INPUT', 'TEXTAREA'].includes(currentFocusedEl.tagName)) {
                if (e.repeat || !getVisibleFocusables().includes(currentFocusedEl)) {
                    e.preventDefault();
                    return;
                }
                e.preventDefault();
                currentFocusedEl.click();
            }
        } else if (e.key === 'Escape' || e.key === 'GoBack' || e.keyCode === 27 || (!isInput && (e.key === 'Backspace' || e.keyCode === 8))) {
            const fullModal = document.getElementById('fullscreenVideoModal');
            if (fullModal && !fullModal.classList.contains('hidden')) {
                e.preventDefault();
                if (typeof closeFullscreenPlayer === 'function') closeFullscreenPlayer();
                return;
            }
            const devModal = document.getElementById('deviceModeModal');
            if (devModal && !devModal.classList.contains('hidden')) {
                e.preventDefault();
                closeDeviceModeModal();
                return;
            }
            const modal = document.getElementById('playlistsModal');
            if (modal && !modal.classList.contains('hidden')) {
                e.preventDefault();
                closePlaylistsModal();
                return;
            }
            const trailerModal = document.getElementById('trailerModal');
            if (trailerModal && !trailerModal.classList.contains('hidden')) {
                e.preventDefault();
                if (typeof closeTrailerModal === 'function') closeTrailerModal();
                return;
            }
            if (document.body.classList.contains('in-live-fullscreen')) { // القناة تصغر أولاً، والرجوع التالي يغادر الشاشة
                e.preventDefault();
                toggleLivePlayerFullscreen(false);
                return;
            }
            const activeScreen = (typeof currentScreenId !== 'undefined') ? currentScreenId : sessionStorage.getItem('sp_current_screen');
            if (activeScreen === 'movie-details-screen') {
                e.preventDefault();
                showScreen('vod-screen');
            } else if (activeScreen === 'series-details-screen') {
                e.preventDefault();
                showScreen('vod-screen');
            } else if (['vod-screen', 'live-screen', 'profile-screen'].includes(activeScreen)) {
                e.preventDefault();
                showScreen('dashboard-screen');
            }
        }
    });

    window.addEventListener('touchstart', markPointerNav, { passive: true });
    window.addEventListener('mousedown', clearTvFocus, { passive: true });


    // F11 Fullscreen Toggle Shortcut for PC / Windows
    window.addEventListener('keydown', (e) => {
        if (e.key === 'F11') {
            e.preventDefault();
            if (window.AlMeZ0App && typeof window.AlMeZ0App.setImmersiveFullscreen === 'function') {
                const isCurrentlyFS = !!document.fullscreenElement;
                window.AlMeZ0App.setImmersiveFullscreen(!isCurrentlyFS);
            }
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTvNavigationEngine);
} else {
    initTvNavigationEngine();
}

// =============================================
// تنبيهات قرب انتهاء اشتراك العميل (محلي + من السيرفر)
// =============================================
// تاريخ الانتهاء يأتي من لوحة السيرفر إلى الجهاز فقط، فنحفظه في حساب العميل ليستطيع السيرفر
// إرسال التنبيهات قبل أسبوع و3 أيام ويوم وعند الانتهاء حتى والبرنامج مغلق (دالة
// subscriptionExpiryReminders). وهنا أيضاً فحص محلي عند فتح المشغل لمن لا يفتح البرنامج كثيراً
// أو ليس مسجّلاً في الموقع. الحسابات التجريبية (مدتها أقل من أسبوع) لا تُحفظ إطلاقاً.
window.MizoSubs = (function () {
    var DAY = 24 * 60 * 60 * 1000;
    var SEEN_KEY = 'almezo_sub_alerts';
    var STAGES = [
        { key: 'd7', days: 7, title: 'اشتراكك ينتهي بعد أسبوع ⏳', body: function (s) { return 'اشتراك ' + s + ' ينتهي بعد 7 أيام. جدّد الآن حتى لا تنقطع المشاهدة.'; },
            enTitle: 'Your subscription ends in a week ⏳', enBody: function (s) { return 'Your ' + s + ' subscription ends in 7 days. Renew now so your viewing is not interrupted.'; } },
        { key: 'd3', days: 3, title: 'اشتراكك ينتهي بعد 3 أيام ⏳', body: function (s) { return 'اشتراك ' + s + ' ينتهي بعد 3 أيام. تواصل معنا للتجديد.'; },
            enTitle: 'Your subscription ends in 3 days ⏳', enBody: function (s) { return 'Your ' + s + ' subscription ends in 3 days. Contact us to renew.'; } },
        { key: 'd1', days: 1, title: 'اشتراكك ينتهي غداً ⚠️', body: function (s) { return 'اشتراك ' + s + ' ينتهي غداً. جدّده اليوم لتستمر المشاهدة بلا انقطاع.'; },
            enTitle: 'Your subscription ends tomorrow ⚠️', enBody: function (s) { return 'Your ' + s + ' subscription ends tomorrow. Renew it today to keep watching without interruption.'; } },
        { key: 'd0', days: 0, title: 'انتهى اشتراكك ❌', body: function (s) { return 'انتهى اشتراك ' + s + '. تواصل معنا للتجديد واستعادة القنوات والأفلام.'; },
            enTitle: 'Your subscription has ended ❌', enBody: function (s) { return 'Your ' + s + ' subscription has ended. Contact us to renew and get your channels and movies back.'; } }
    ];

    function db() {
        try { return window.db || (window.firebase && firebase.firestore ? firebase.firestore() : null); } catch (e) { return null; }
    }

    function me() {
        try {
            var u = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
            return u ? u.uid : '';
        } catch (e) { return ''; }
    }

    function toMs(v) {
        var n = parseInt(v, 10);
        if (!n || isNaN(n)) return 0;
        return n < 1e11 ? n * 1000 : n; // ثوانٍ أم ميلي ثانية
    }

    /** تجريبي: مدة الاشتراك كاملة أقل من أسبوع. لا يُحفظ في قاعدة البيانات، وله تنبيه محلي فقط. */
    function isTrial(info) {
        var exp = toMs(info && (info.exp_date || info.expiry_date || info.expiration_date));
        var created = toMs(info && (info.created_at || info.created));
        if (!exp) return false;
        if (!created) return false;
        return (exp - created) < 7 * DAY;
    }

    /** يحفظ (أو يحدّث) اشتراك هذا السيرفر في حساب العميل. */
    function sync(acc) {
        try {
            var uid = me();
            var store = db();
            if (!uid || !store || !acc) return;
            var info = acc.userInfo || {};
            var exp = toMs(info.exp_date || info.expiry_date || info.expiration_date);
            if (!exp || isTrial(info)) return;   // غير محدود أو تجريبي: لا يُحفظ
            var profile = window.currentAuthUser || {};
            store.collection('user_subscriptions').doc(uid + '_' + String(acc.id || '').slice(0, 60)).set({
                uid: uid,
                name: [profile.firstName, profile.lastName].filter(Boolean).join(' ') || '',
                phone: profile.phone || '',
                serverName: String(acc.serverName || 'الميزو').slice(0, 60),
                username: String(acc.username || '').slice(0, 60),
                expiresAt: exp,
                status: String(info.status || ''),
                updatedAt: Date.now()
            }, { merge: true }).catch(function () { });
        } catch (e) { }
    }

    /** يحذف اشتراك سيرفر حذفه العميل من قوائم التشغيل، فلا تصله تنبيهات عنه. */
    function remove(accId) {
        try {
            var uid = me(), store = db();
            if (!uid || !store || !accId) return;
            store.collection('user_subscriptions').doc(uid + '_' + String(accId).slice(0, 60)).delete().catch(function () { });
        } catch (e) { }
    }

    function seenStages() {
        try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (e) { return {}; }
    }

    function markStage(key) {
        try {
            var all = seenStages();
            all[key] = Date.now();
            // تنظيف ما مضى عليه 120 يوماً
            Object.keys(all).forEach(function (k) { if (Date.now() - all[k] > 120 * DAY) delete all[k]; });
            localStorage.setItem(SEEN_KEY, JSON.stringify(all));
        } catch (e) { }
    }

    function notify(title, message) {
        try {
            if (typeof window.showGlobalBroadcastBanner === 'function') {
                window.showGlobalBroadcastBanner({ id: 'sub_' + Date.now(), type: 'general', title: title, message: message, timestamp: Date.now() });
                return;
            }
        } catch (e) { }
        try {
            if (window.AndroidNativeBridge && window.AndroidNativeBridge.showNotification) {
                window.AndroidNativeBridge.showNotification(title, message, '');
            } else if (window.electronAPI && window.electronAPI.showNotification) {
                window.electronAPI.showNotification(title, message);
            } else if (typeof showToast === 'function') {
                showToast(title + ' — ' + message, 'warning', 6000);
            }
        } catch (e) { }
    }

    /** فحص محلي لكل السيرفرات المحفوظة عند فتح المشغل: تنبيه واحد لكل مرحلة لكل سيرفر. */
    function checkLocal() {
        try {
            var accounts = (typeof getSavedAccounts === 'function') ? getSavedAccounts() : [];
            var seen = seenStages();
            var shown = 0;
            accounts.forEach(function (acc) {
                var info = acc.userInfo || {};
                var exp = toMs(info.exp_date || info.expiry_date || info.expiration_date);
                if (!exp) return;
                var daysLeft = Math.ceil((exp - Date.now()) / DAY);
                if (daysLeft > 7 || daysLeft < -30) return;
                var stage = null;
                for (var i = 0; i < STAGES.length; i++) {
                    var st = STAGES[i];
                    if (st.days === 0 ? daysLeft <= 0 : daysLeft === st.days) { stage = st; break; }
                }
                if (!stage) return;
                var key = acc.id + '_' + stage.key + '_' + exp;
                if (seen[key]) return;
                // تنبيه واحد في المرة حتى لا تتراكم على الشاشة؛ والباقي يظهر عند الفتح التالي
                // (كان يُسجَّل كأنه ظهر فلا يصل صاحبَه أبداً)
                if (shown) return;
                markStage(key);
                var name = acc.serverName || 'الميزو';
                notify(mzEn() ? stage.enTitle : stage.title, mzEn() ? stage.enBody(name) : stage.body(name));
                shown++;
            });
        } catch (e) { }
    }

    /** عند فتح المشغل: فحص محلي، ورفع تواريخ كل السيرفرات المحفوظة مرة كل 12 ساعة. */
    function init() {
        setTimeout(function () {
            checkLocal();
            try {
                var last = parseInt(localStorage.getItem('almezo_subs_synced') || '0', 10) || 0;
                if (Date.now() - last < 12 * 60 * 60 * 1000 || !me()) return;
                localStorage.setItem('almezo_subs_synced', String(Date.now()));
                var accounts = (typeof getSavedAccounts === 'function') ? getSavedAccounts() : [];
                accounts.forEach(sync);
            } catch (e) { }
        }, 6000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    return { sync: sync, remove: remove, checkLocal: checkLocal, isTrial: isTrial, init: init };
})();

// =========================================================================
// مساعدات الوضع الضعيف (نفس Ui.arMinutes / Ui.arDuration / ChannelQuality في أندرويد حرفياً)
// =========================================================================
/** مدة طويلة بالعربي: «دقيقة»، «دقيقتين»، «5 دقائق»، «25 دقيقة»، «ساعة و10 دقيقة». */
function mzArMinutes(sec) {
    const m = Math.max(1, Math.round(sec / 60));
    if (mzEn()) {
        if (m >= 60) { const h = Math.floor(m / 60), mm = m % 60; return h + ' h' + (mm < 5 ? '' : ' ' + mm + ' min'); }
        return m + ' min';
    }
    const mins = (n) => mzArCount(n, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    if (m < 60) return mins(m);
    const h = Math.floor(m / 60), mm = m % 60, hs = mzArCount(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    return mm < 5 ? hs : hs + ' و' + mins(mm);
}
/** مدة قصيرة بالعربي: «40 ثانية»، «دقيقة و20 ثانية»، «3 دقائق». */
function mzArDuration(sec) {
    sec = Math.max(1, Math.floor(sec));
    if (mzEn()) {
        if (sec < 60) return (sec < 10 ? sec : Math.floor((sec + 4) / 5) * 5) + ' s';
        let em = Math.floor(sec / 60), es = Math.floor((sec % 60 + 5) / 10) * 10;
        if (es >= 60) { em++; es = 0; }
        return em + ' min' + (es ? ' ' + es + ' s' : '');
    }
    const secs = (n) => mzArCount(n, 'ثانية', 'ثانيتين', 'ثوانٍ', 'ثانية');
    if (sec < 60) return secs(sec < 10 ? sec : Math.floor((sec + 4) / 5) * 5);
    let m = Math.floor(sec / 60), s = Math.floor((sec % 60 + 5) / 10) * 10;
    if (s >= 60) { m++; s = 0; }
    const ms = mzArCount(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    return s === 0 ? ms : ms + ' و' + secs(s);
}
/** نسبة النت للمحتوى لأقرب 5% (نفس الرقم في كل رسالة، وما يرقصش كل ثانية). */
function mzPct5(r) {
    return Math.max(5, Math.round(r * 20) * 5);
}
/* جودة القناة من اسمها، باش نلقوا نسخة أخف من نفس القناة في القائمة (beIN SPORTS 1 FHD ← HD ← SD) */
const MZ_SUP_FROM = 'ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁᵂᵃᵇᵈᵉᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶠᶜᶻ⁰¹²³⁴⁵⁶⁷⁸⁹';
const MZ_SUP_TO = 'abdeghijklmnoprtuwabdeghijklmnoprstuvwxyfcz0123456789';
// الكلمات تتقارن وحدة وحدة (بلا lookbehind ولا \p في نص الملف: المتصفحات القديمة في البوكسات ترفض الملف كله)
let mzNoiseRe = null;
try { mzNoiseRe = new RegExp('[^\\p{L}\\p{N}]+', 'gu'); } catch (e) { mzNoiseRe = /[\s!-\/:-@\[-`{-~\u00a0-\u00bf\u060c\u061b\u061f\u0640\u066a-\u066d\u06d4\u2000-\u206f]+/g; }
const MZ_Q_WORD = /^(4k|8k|uhd|2160p?|fhd|fullhd|1080[pi]?|hd|720p?|sd|576p?|480p?|360p?|240p?|low|lq|hq|hevc|h26[45]|x26[45]|50fps|60fps|fps|raw|backup)$/;
function mzChannelWords(title) {
    let s = '';
    const t = String(title || '');
    for (const ch of t) {
        const k = MZ_SUP_FROM.indexOf(ch);
        s += k >= 0 ? MZ_SUP_TO[k] : ch;
    }
    try { s = s.normalize('NFKC'); } catch (e) { }
    s = ' ' + s.toLowerCase().replace(mzNoiseRe, ' ').trim() + ' ';
    // نفس «full\s*hd» و«50\s*fps» و«h\.?265» في أندرويد (بعد التنظيف النقطة تولي فراغ)
    for (let i = 0; i < 2; i++) s = s.replace(/ full hd /g, ' fullhd ').replace(/ (50|60) fps /g, ' $1fps ').replace(/ h (26[45]) /g, ' h$1 ');
    return s.trim().split(' ').filter(Boolean);
}
function mzChannelBase(title) {
    return mzChannelWords(title).filter(w => !MZ_Q_WORD.test(w)).join(' ');
}
function mzChannelRank(title) {
    const w = mzChannelWords(title);
    if (w.some(x => /^(4k|8k|uhd|2160p?)$/.test(x))) return 5;
    if (w.some(x => /^(fhd|fullhd|1080[pi]?)$/.test(x))) return 4;
    if (w.some(x => /^(sd|576p?|480p?|360p?|240p?|low|lq)$/.test(x))) return 1;
    return 3;
}
function mzChannelHevc(title) {
    return mzChannelWords(title).some(x => /^(hevc|h265|x265)$/.test(x));
}

// =========================================================================
// نظام فحص وقياس سرعة الإنترنت المباشر للمشغل (Mizo In-Player Speed Test)
// =========================================================================
/*
 * مؤشر صحة الاتصال داخل المشغل (نفس منطق ConnectionHealth.java في الأندرويد).
 * يقيس من الفيديو نفسه بلا أي اتصال إضافي باللوحة، ويظهر داخل الشريط العلوي فيختفي معه.
 * الحكم لحظي ومبني على التقطيع الحقيقي: الصورة واقفة الآن = أحمر فوراً، وبعد ما ترجع تمشي
 * يبقى أحمر 5 ثوانٍ بس ثم أصفر حتى 30 ثانية ثم أخضر. سجل التقطيع (15 دقيقة) يوصف النت نفسه،
 * فيبقى بين القنوات ويستعمله وضع المشاهدة في الاقتراح ومدة الاحتياطي.
 */
window.MizoConnHealth = (function () {
    let timer = null;
    let st = null;
    const HISTORY_MS = 15 * 60 * 1000;
    const episodes = []; // {start, end}؛ end = 0 والتقطيع لسه شغال

    function trim(now) {
        while (episodes.length && episodes[0].end && now - episodes[0].end > HISTORY_MS) episodes.shift();
    }
    function openEp(at) {
        const l = episodes[episodes.length - 1];
        if (l && !l.end) return;
        episodes.push({ start: at, end: 0 });
        trim(Date.now());
    }
    function closeEp(now) {
        const l = episodes[episodes.length - 1];
        if (l && !l.end) {
            l.end = Math.max(now, l.start + 1);
            try { if (window.MizoStreamStats) window.MizoStreamStats.stall(l.end - l.start); } catch (e) { }
        }
    }
    function stallingNow() {
        const l = episodes[episodes.length - 1];
        return !!(l && !l.end);
    }
    function stallsWithin(ms) {
        const now = Date.now();
        let n = 0;
        for (const e of episodes) if (now - e.start <= ms) n++;
        return n;
    }
    function stalledMsWithin(ms) {
        const now = Date.now(), from = now - ms;
        let sum = 0;
        for (const e of episodes) {
            const end = e.end || now;
            if (end > from) sum += end - Math.max(e.start, from);
        }
        return sum;
    }
    function sinceLastEnd() {
        for (let i = episodes.length - 1; i >= 0; i--) if (episodes[i].end) return Date.now() - episodes[i].end;
        return Infinity;
    }

    function bufferedAhead(v) {
        try {
            const t = v.currentTime, b = v.buffered;
            for (let i = 0; i < b.length; i++) {
                if (b.start(i) <= t + 0.3 && b.end(i) >= t) return b.end(i) - t;
            }
        } catch (e) { }
        return 0;
    }

    function videoOf(player) {
        try {
            const t = player.tech && player.tech({ IWillNotUseThisInPlugins: true });
            return t ? t.el() : null;
        } catch (e) { return null; }
    }

    /* معدل البث الفعلي للقناة (قداش تحتاج): من قائمة hls.js إن وُجد، وإلا من البايتات المفكوكة */
    function neededMbps(v) {
        try {
            const hls = window.hlsInstance;
            if (hls && hls.media === v && hls.levels && hls.levels.length) {
                const lv = hls.levels[hls.currentLevel >= 0 ? hls.currentLevel : Math.max(0, hls.loadLevel)];
                if (lv && lv.bitrate > 0) return lv.bitrate / 1e6;
            }
        } catch (e) { }
        const p = st.prog;
        const dec = (v.webkitVideoDecodedByteCount || 0) + (v.webkitAudioDecodedByteCount || 0);
        if (p.t0 === null || v.currentTime < p.pos0) {
            st.prog = { t0: v.currentTime, dec0: dec, pos0: v.currentTime };
            return st.need;
        }
        const played = v.currentTime - p.t0;
        return played > 3 && dec > p.dec0 ? (dec - p.dec0) * 8 / played / 1e6 : st.need;
    }

    /*
     * سرعة التحميل نفسها، من بعد أول صورة بس (بيانات الفتح ما تدخلش):
     * hls.js: من قطع الفيديو اللي بدا تحميلها بعد أول صورة (حجم القطعة ÷ وقت وصولها من أول بايت لآخر بايت).
     * VHS: vhs.bandwidth (سرعة تحميل القطعة؛ throughput فيها وقت المعالجة). وإلا: تقدير من نمو المخزن (≈).
     */
    function hookHls(v) {
        const hls = window.hlsInstance;
        if (!hls || hls.media !== v || st.hooked === hls || !window.Hls) return;
        const mine = st;
        mine.hooked = hls;
        hls.on(window.Hls.Events.FRAG_LOADED, (e, d) => {
            try {
                if (st !== mine || !mine.startedPerf) return;
                const f = d.frag, s = (f && f.stats) || d.stats;
                if (!s || (f && f.type && f.type !== 'main')) return;
                const first = s.loading.first || s.loading.start, end = s.loading.end;
                if (s.loading.start < mine.startedPerf || !(end > first) || !(s.loaded > 0)) return;
                mine.frags.push({ bytes: s.loaded, ms: end - first, at: end });
                while (mine.frags.length > 8) mine.frags.shift();
            } catch (err) { }
        });
    }
    /* الأفلام مع التنزيل المسبق (وضع الإنترنت الضعيف في البرنامج): السرعة الحقيقية من المحرك نفسه،
       لأن الفيديو يقرا من القرص مش من النت (نفس ConnectionHealth.external في أندرويد) */
    function raOn() {
        const wm = window.MizoWatchMode;
        return !!(st && !st.live && wm && wm.raMbps && wm.raMbps() > 0);
    }
    function measureMbps(player, v) {
        if (!st.startedPerf) return -1;
        if (raOn()) { st.approx = false; return window.MizoWatchMode.raMbps(); }
        hookHls(v);
        const hls = window.hlsInstance;
        if (hls && hls.media === v) {
            const now = performance.now(), fr = st.frags.filter(f => now - f.at < 60000);
            const b = fr.reduce((x, f) => x + f.bytes, 0), ms = fr.reduce((x, f) => x + f.ms, 0);
            st.approx = false;
            return fr.length >= 2 && ms > 0 ? b * 8 / ms / 1000 : -1;
        }
        try {
            const tech = player.tech && player.tech({ IWillNotUseThisInPlugins: true });
            const vhs = tech && tech.vhs;
            if (vhs && vhs.bandwidth > 0 && st.vhsSeen !== undefined && vhs.bandwidth !== st.vhsSeen) { st.approx = false; return vhs.bandwidth / 1e6; }
            if (vhs && st.vhsSeen === undefined) st.vhsSeen = vhs.bandwidth; // قيمة الفتح: نستنو قياس جديد بعدها
        } catch (e) { }
        st.approx = true;
        // بلا hls.js: من فترات نمو المخزن فقط (لما المتصفح يوقف التحميل لأن المخزن مليان ما نحسبوهاش)
        let grown = 0, secs = 0;
        for (let i = 1; i < st.ends.length; i++) {
            const g = st.ends[i].end - st.ends[i - 1].end, dt = (st.ends[i].t - st.ends[i - 1].t) / 1000;
            if (g > 0.05 && dt > 0) { grown += g; secs += dt; }
        }
        return secs >= 2 && st.need > 0 ? grown / secs * st.need : st.mbps;
    }

    /*
     * قداش ثانية فيديو توصل في كل ثانية حقيقية (من نمو نهاية المخزن، مستقلة عن التشغيل والتوقيف).
     * أقل من 1 = النت أبطأ من اللي تحتاجه القناة. قطع HLS توصل دفعات (قطعة 8 ثواني كل 8 ثواني)، فالحساب
     * من وصول قطعة لوصول قطعة (مش من لحظة عشوائية بين دفعتين، كانت تطلّع 0.55 لبث سليم):
     * 3 دفعات على الأقل و12 ثانية. ولو الدفعة الجاية تأخرت بزايد عن العادة، التأخير يدخل في الحساب.
     */
    function arrivalRatio() {
        if (!st || st.ends.length < 3) return -1;
        const jumps = [];
        for (let i = 1; i < st.ends.length; i++) {
            if (st.ends[i].end - st.ends[i - 1].end > 0.05) jumps.push(st.ends[i]);
        }
        if (jumps.length < 3) return -1;
        const a = jumps[0], b = jumps[jumps.length - 1];
        const span = (b.t - a.t) / 1000;
        if (span < 12) return -1;
        let r = Math.max(0, b.end - a.end) / span;
        const gap = (Date.now() - b.t) / 1000, usual = span / (jumps.length - 1);
        if (gap > usual * 2 + 2) r = Math.min(r, Math.max(0, b.end - a.end) / (span + gap));
        return r;
    }

    function track(v) {
        const now = Date.now();
        const t = v.currentTime;
        // نهاية المخزن لحساب نسبة الوصول
        const end = t + bufferedAhead(v);
        const held = v.playbackRate === 0; // وضع الإنترنت الضعيف يجمّع احتياطي عمداً: مش تقطيع جديد
        if (v.paused || v.ended) {
            // المشترك وقّف بنفسه أو انتهى الفيديو: مش تقطيع، ونسبة الوصول تبدا من جديد بعد الرجوع
            closeEp(now);
            st.waitingSince = 0;
            st.lastT = t; st.lastAdvanceAt = now;
            st.ends = [];
            return;
        }
        if (!v.seeking && end > 0) {
            st.ends.push({ t: now, end: end });
            while (st.ends.length > 3 && now - st.ends[0].t > 25000) st.ends.shift();
        }
        // قفزة كبيرة (استكمال من مكان محفوظ، تقديم، قفزة للمباشر) مش تشغيل: الصورة ما طلعتش بعد
        if (v.seeking || t - st.lastT > 3) { st.lastT = t; return; }
        // تحرك فعلي (مش دفعات hls.js الصغيرة 0.1 ثانية اللي يحاول بيها يفك التعليق)
        if (t - st.lastT >= 0.2 && v.readyState >= 2) {
            if (!st.played) { try { if (window.MizoStreamStats) window.MizoStreamStats.firstFrame(); } catch (e) { } }
            if (!st.played && !st.startedAt) { // القياس يبدا مع أول صورة، مش وقت الفتح: قياسات الفتح تنمسح
                st.startedAt = now; st.startedPerf = performance.now(); st.frags = []; st.vhsSeen = undefined;
                st.mbps = -1; st.ends = []; st.prog = { t0: null };
            }
            st.played = true;
            st.seekWait = false;
            st.lastT = t; st.lastAdvanceAt = now;
            st.waitingSince = 0;
            closeEp(now);
            return;
        }
        if (t < st.lastT - 0.5) st.lastT = t;
        // تحميل ما بعد التقديم (لين الصورة ترجع تمشي) مش تقطيع، ولا تجميع الاحتياطي المقصود
        if (!st.played || st.seekWait || held || now - st.lastSeek < 2500) {
            if (held || st.seekWait) st.lastAdvanceAt = now;
            return;
        }
        // الصورة واقفة: انتظار بيانات أكثر من 0.7 ثانية، أو الوقت ما تحركش 1.5 ثانية (يشمل احتياطي النت الضعيف)
        if (st.waitingSince && now - st.waitingSince >= 700) openEp(st.waitingSince);
        else if (now - st.lastAdvanceAt >= 1500) openEp(st.lastAdvanceAt);
    }

    /*
     * درجات المؤشر (طلب المالك 21/12/2026، نفس ConnectionHealth في أندرويد): القياس يبدا مع أول صورة
     * للحلقة/الفيلم/القناة نفسها، والتقطيع اللي صار في محتوى قبلها ما يدخلش في حكمها.
     * -2 جاري الفتح، -1 جاري القياس (أول 4 ثواني)، 0 ممتاز، 1 متوسط، 2 متذبذب، 3 ضعيف، 4 يقطّع الآن.
     */
    const OPENING = -2, MEASURING = -1, MEASURE_MS = 4000, RAISE_AFTER_MS = 8000;
    /*
     * السرعة تطلع وتهبط بزاف (الفرق بين قطعة وقطعة كبير مقارنة بالمتوسط): «متذبذب» حتى لو المتوسط
     * يكفي. من قطع التحميل الفعلية في الأفلام (المباشر يوصل دفعات فالحساب هذا ما ينفعش له).
     */
    function unsteady() {
        if (!st || st.live || raOn() || !st.frags || st.frags.length < 6) return false;
        const sp = st.frags.filter(f => f.ms > 0).map(f => f.bytes * 8 / f.ms / 1000);
        if (sp.length < 6) return false;
        const mean = sp.reduce((a, b) => a + b, 0) / sp.length;
        const sd = Math.sqrt(Math.max(0, sp.reduce((a, b) => a + b * b, 0) / sp.length - mean * mean));
        return mean > 0 && sd / mean > 0.55;
    }
    function sessionStalls(ms) {
        const from = Math.max(Date.now() - ms, st.sessionFrom);
        let n = 0;
        for (const e of episodes) if (e.start >= from) n++;
        return n;
    }
    function rawVerdict(v) {
        const now = Date.now();
        if (stallingNow() && st.startedAt) return 4;
        if (!st.startedAt) return OPENING;
        if (!navigator.onLine) return 3; // النت طاح والصورة لسه تمشي من الاحتياطي
        if (now - st.startedAt < MEASURE_MS) return MEASURING;
        const recent = sessionStalls(120000);
        const last = sinceLastEnd(), justEnded = last < 5000 && now - last > st.sessionFrom;
        if (recent >= 3) return 3;
        const ra = raOn();
        const buf = bufferedAhead(v) + (ra ? window.MizoWatchMode.raAheadSec() : 0);
        const r = arrivalRatio();
        // أبطأ من اللي يحتاجه المحتوى والاحتياطي ما يكفيش = بيقطّع قريب
        if (st.live && r >= 0 && r < 0.9 && buf < 8) return 3;
        // السرعة التقديرية (≈ من نمو المخزن) ما نحكموا بيها: الحكم وقتها من الاحتياطي والتقطيع بس.
        // التشغيل الأسرع (×1.5، ×2) يحتاج نت أكثر بنفس النسبة
        const baseNeed = ra ? window.MizoWatchMode.raNeedMbps() : st.need;
        const exact = !st.approx, need = baseNeed > 0 ? baseNeed * Math.max(1, v.playbackRate || 1) : -1;
        // الكلمة توصف النت نفسه (طلب المالك 24/12/2026): أبطأ من اللي يحتاجه الفيلم = «ضعيف» حتى لو
        // الاحتياطي الكبير (الوضع الضعيف) مخلّيه يمشي دون توقف
        if (!st.live && exact && st.mbps > 0 && need > 0 && st.mbps < need) return 3;
        if (recent >= 1 || justEnded) return 2;
        if (!st.live && unsteady() && buf < 60) return 2;
        // يمشي بلا تقطيع، لكن الفرق صغير: أي هبوط في النت يبان
        // «ممتاز» يحتاج دليل: احتياطي مريّح (الأفلام 8 ثواني فما فوق) والسرعة فوق الحاجة بمرة ونص،
        // أو المباشر يوصل بسرعة القناة (0.97 لأن HLS يوصل دفعات)
        if (!v.paused && buf < 2) return 1;
        if (st.live && r >= 0 && r < 0.97) return 1;
        // المباشر بلا قياس وصول صالح (بعد توقيف أو تقديم): بلا دليل ما نعطوش «ممتاز»، تبقى الكلمة اللي قبل
        if (st.live && r < 0) {
            if (st.shown >= 0 && st.shown < 4) return st.shown;
            if (now - st.startedAt < 20000) return MEASURING; // أول قياس للمباشر يحتاج 3 دفعات
            return buf >= 8 ? 0 : 1;
        }
        if (!st.live && !v.paused && buf < 8) return 1;
        if (!st.live && exact && st.mbps > 0 && need > 0 && st.mbps < need * 1.5) return 1;
        return 0;
    }
    /* تسوء فوراً وتتحسن بس لما الدرجة الأحسن تثبت 8 ثواني (ما ترمشش بين كلمتين) */
    function verdict(v) {
        const k = rawVerdict(v), now = Date.now();
        // «يقطّع الآن» تختفي أول ما الصورة ترجع تمشي
        if (k < 0 || st.shown < 0 || st.shown === 4 || k >= st.shown) { st.shown = st.better = k; st.betterSince = now; }
        else {
            if (k !== st.better) { st.better = k; st.betterSince = now; }
            if (now - st.betterSince >= RAISE_AFTER_MS) st.shown = k;
        }
        return st.shown;
    }

    const LABELS = ['ممتاز', 'متوسط', 'متذبذب', 'ضعيف', 'يتقطع الآن'];
    const COLORS = ['#22c55e', '#a3e635', '#eab308', '#f97316', '#ef4444'];
    const num = (x) => (x >= 10 ? x.toFixed(0) : x.toFixed(1));

    /** الرقم اللي يطلع جنب الحالة (ميجا)، أو -1 (نفس shownMbps في أندرويد). */
    function shownMbps() {
        if (st.live) {
            const r = arrivalRatio();
            // المباشر يوصل قد القناة بالضبط لما النت يكفي: نوروا قداش توصل (ما يتعداش اللي تحتاجه بالدفعات)
            return r >= 0 && st.need > 0 ? Math.min(r * st.need, st.need * 1.05) : st.mbps;
        }
        return st.mbps;
    }
    /** قداش يحتاج المحتوى (ميجا)، أو -1. */
    function neededNow() {
        return raOn() ? window.MizoWatchMode.raNeedMbps() : st.need;
    }

    function explain() {
        const p = st && st.player;
        const host = p && p.el && p.el();
        if (!host) return;
        const old = host.querySelector('.mz-conn-explain');
        if (old) { old.remove(); return; }
        const d = document.createElement('div');
        d.className = 'mz-conn-explain';
        // نفس connExplainText في أندرويد: الرقم شنو، والكلمة شنو معناها، بأرقام الفيلم/القناة الحالية
        const info = typeof currentStreamInfo !== 'undefined' ? currentStreamInfo : null;
        const what = st.live ? 'القناة' : (info && info.type === 'series' ? 'الحلقة' : 'الفيلم');
        const got = shownMbps(), need = neededNow();
        let t = 'ℹ️  ';
        if (mzEn()) {
            const w = st.live ? 'the channel' : (info && info.type === 'series' ? 'the episode' : 'the movie');
            t += got > 0 ? num(got) + ' Mbps = ' + (st.live ? 'the speed the channel arrives at now' : 'the speed ' + w + ' arrives from the server now')
                : 'The number appears a few seconds after playback starts';
            if (need > 0) t += ', and ' + w + ' needs about ' + num(need) + ' Mbps';
            t += '.\n• Excellent: your internet is comfortably faster than ' + w + ' needs.'
                + '\n• Fair: enough, but with a small margin.'
                + '\n• Unstable: the speed goes up and down, so it may pause for moments.'
                + '\n• Weak: your internet is slower than ' + w + ' needs — turn on weak internet mode from the 📶 button.';
            t += st.live
                ? '\nOn live TV the server sends only what the channel needs, so the number does not reach the speed test result on the home screen (that measures your maximum speed).'
                : '\nThe speed test on the home screen measures your maximum speed to a nearby server, so its number is usually higher.';
        } else {
        if (got > 0) t += num(got) + ' ميجا = ' + (st.live ? 'السرعة التي تصل بها القناة الآن' : 'سرعة وصول ' + what + ' من السيرفر الآن');
        else t += 'يظهر الرقم بعد ثوانٍ من بدء التشغيل';
        if (need > 0) t += '، و' + what + (st.live ? ' تحتاج' : ' يحتاج') + ' حوالي ' + num(need) + ' ميجا';
        t += '.\n• ممتاز: الإنترنت أسرع مما يحتاجه ' + what + ' بفرق مريح.'
            + '\n• متوسط: يكفي، لكن الفرق صغير.'
            + '\n• متذبذب: السرعة ترتفع وتنخفض، فقد يتوقف لحظات.'
            + '\n• ضعيف: الإنترنت أبطأ مما يحتاجه ' + what + ' — فعّل وضع الإنترنت الضعيف من زر 📶.';
        t += st.live
            ? '\nفي البث المباشر يرسل السيرفر ما تحتاجه القناة فقط، لذا لا يبلغ الرقم نتيجة قياس السرعة في الرئيسية (فذلك يقيس أقصى سرعة لاتصالك).'
            : '\nقياس السرعة في الرئيسية يقيس أقصى سرعة لاتصالك مع سيرفر قريب، لذا يكون رقمه عادةً أعلى.';
        }
        d.textContent = t;
        d.style.cssText = 'white-space:pre-line;position:absolute;top:64px;left:50%;transform:translateX(-50%);z-index:31;direction:' + (mzEn() ? 'ltr' : 'rtl') + ';'
            + 'max-width:min(92%,760px);background:rgba(15,23,42,.94);color:#f1f5f9;border:1.5px solid rgba(255,255,255,.35);'
            + 'border-radius:18px;padding:10px 18px;font:inherit;font-size:15px;font-weight:700;line-height:1.7;'
            + 'box-shadow:0 6px 20px rgba(0,0,0,.45);cursor:pointer;text-align:start;';
        d.onclick = (e) => { e.stopPropagation(); d.remove(); };
        host.appendChild(d);
        setTimeout(() => { try { d.remove(); } catch (e) { } }, 20000);
    }

    function render() {
        if (!st) return;
        const el = document.getElementById('mizoConnHealth');
        const player = st.player;
        if (!el || !player || (player.isDisposed && player.isDisposed())) { detach(); return; }
        const v = videoOf(player);
        if (!v) return;
        track(v);
        // الصورة واقفة (تقطيع) والفيديو مش موقّف: علامة التحميل تدور دايماً، حتى لو المتصفح ما بعتش
        // حدث «waiting» (يصير في المباشر لما المخزن يخلص من غير ما تتغير حالة الفيديو)
        try {
            const stalled = stallingNow() && !v.paused && !v.ended;
            player.toggleClass('mz-stall', stalled);
        } catch (e) { }
        st.need = neededMbps(v);
        st.mbps = measureMbps(player, v);
        const k = verdict(v);
        const r = arrivalRatio();
        try {
            if (window.MizoStreamStats) window.MizoStreamStats.tick(st.played && !v.paused && !v.ended && !stallingNow(),
                !!(window.MizoWatchMode && window.MizoWatchMode.isWeak()), !!window.mpegtsInstance, st.live ? r : -1);
        } catch (e) { }
        /*
         * طلب المالك 24/12/2026 (نفس أندرويد): رقم واحد بالميجا وجنبه الحالة، بلا رقمين يلخبطوا.
         * من أول ما يفتح «جاري قياس السرعة…»، وبعد ما الصورة تمشي مثلاً «● 4.2 ميجا · ممتاز».
         */
        const opening = k < 0;
        const measured = st.startedAt && Date.now() - st.startedAt >= MEASURE_MS;
        const mb = shownMbps();
        const col = opening ? '#94a3b8' : COLORS[k];
        const lab = opening ? 'جاري قياس السرعة…' : LABELS[k];
        const sp = !opening && measured && k !== 4 && mb > 0 ? `<bdi>${num(mb)}</bdi> ${mzL('ميجا', 'Mbps')} · ` : '';
        const html = `<i style="color:${col}; font-size: 13px; text-shadow: 0 0 6px ${col};">●</i> ${sp}${lab}`;
        if (html !== st.html) { el.innerHTML = html; st.html = html; }
        if (!el.onclick) {
            el.style.cursor = 'pointer';
            el.title = 'اضغط لشرح الأرقام';
            el.onclick = (e) => { e.stopPropagation(); explain(); };
        }
        el.hidden = false;
    }

    function detach() {
        if (timer) clearInterval(timer);
        timer = null;
        try { if (st && st.player && !(st.player.isDisposed && st.player.isDisposed())) st.player.removeClass('mz-stall'); } catch (e) { }
        if (st) closeEp(Date.now());
        st = null;
    }

    function attach(player, url, live) {
        detach();
        if (!player || /^(file|blob):/i.test(String(url || ''))) return;
        st = {
            player, live: !!live, played: false, waitingSince: 0, lastSeek: Date.now(), lastT: 0, lastAdvanceAt: Date.now(),
            mbps: -1, need: -1, prog: { t0: null }, ends: [], html: '', openAt: Date.now(),
            sessionFrom: Date.now(), startedAt: 0, startedPerf: 0, frags: [], hooked: null, approx: false,
            shown: OPENING, better: OPENING, betterSince: 0
        };
        const mine = st;
        const on = (ev, fn) => player.on(ev, () => { if (st === mine) fn(); });
        const resetFlow = () => { mine.ends = []; mine.waitingSince = 0; mine.lastAdvanceAt = Date.now(); closeEp(Date.now()); };
        on('seeking', () => { mine.lastSeek = Date.now(); if (mine.played) mine.seekWait = true; resetFlow(); });
        // إعادة اتصال لنفس المحتوى: «جاري الفتح» لين ترجع الصورة، وتقطيع الجلسة يبقى في الحكم
        on('loadstart', () => { mine.lastSeek = Date.now(); mine.openAt = Date.now(); mine.played = false; mine.startedAt = 0; mine.startedPerf = 0; mine.mbps = -1; mine.prog = { t0: null }; resetFlow(); });
        on('waiting', () => {
            const now = Date.now();
            if (!mine.waitingSince && mine.played && !mine.seekWait && now - mine.lastSeek > 2500 && !player.paused()) mine.waitingSince = now;
        });
        on('dispose', detach);
        timer = setInterval(render, 500);
        render(); // إظهار فوري
    }

    return {
        attach, detach, stallsWithin, stalledMsWithin, stallingNow, arrivalRatio,
        isLive: () => !!(st && st.live),
        neededMbps: () => (st && st.need > 0 ? st.need : -1)
    };
})();

// =========================================================================
// أرقام جودة البث الحقيقية (نفس StreamStats في مشغل أندرويد)
// =========================================================================
/*
 * ملخص كل مشاهدة: النوع، الوضع (عادي/نت ضعيف)، قداش اتفرج، كم مرة قطّع وقداش وقف، وقت الفتح،
 * فشل التشغيل، وكم ثانية كان البث يوصل أبطأ من القناة. بلا يوزرنيم: يتجمع في قائمة محلية ويتبعت
 * دفعة وحدة لـ playerStats (عند 8 مشاهدات أو عند إغلاق المشغل)، والسيرفر يحوّله لعدّادات يومية.
 */
window.MizoStreamStats = (function () {
    const QKEY = 'mz_stream_stats_q';
    const MAX_Q = 40;
    let cur = null;
    let sending = false;
    let lastSendAt = 0;

    function readQ() {
        try { const q = JSON.parse(localStorage.getItem(QKEY) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; }
    }
    function writeQ(q) {
        try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-MAX_Q))); } catch (e) { }
    }
    function serverNow() {
        let name = '';
        try { name = (JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}')).name || ''; } catch (e) { }
        const code = (typeof state !== 'undefined' && state && state.serverCode) || '';
        return { code: String(code), name: String(name || code) };
    }
    function deviceNow() {
        if (window.electronAPI || /Electron/i.test(navigator.userAgent)) return 'desktop';
        if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return 'phone';
        return 'web';
    }
    function netNow() {
        const c = navigator.connection;
        const t = c && c.type;
        if (t === 'wifi') return 'wifi';
        if (t === 'ethernet') return 'eth';
        if (t === 'cellular') return 'cell';
        return 'other';
    }

    /** بداية مشاهدة جديدة (يُستدعى عند فتح أي رابط في المشغل) */
    function content(kind, title, url) {
        if (/^(file|blob):/i.test(String(url || ''))) { end(false); return; }
        const k = kind === 'live' ? 'live' : (kind === 'series' ? 'series' : 'movie');
        const t = String(title || '').slice(0, 80);
        if (cur && cur.kind === k && cur.title === t) { cur.openAt = Date.now(); cur.lastTick = 0; return; } // رابط بديل لنفس المحتوى
        end(false);
        const srv = serverNow();
        cur = {
            kind: k, title: t, srv: srv.code, srvName: srv.name, openAt: Date.now(), lastTick: 0,
            play: 0, stalls: 0, stallMs: 0, startMs: 0, first: false, lowArr: 0, arrSec: 0,
            reconn: 0, weakSec: 0, tsSec: 0, failed: false, busy: false, why: '', code: 0, isp: ''
        };
    }
    /** كل نص ثانية من عدّاد حالة الاتصال */
    function tick(playing, weak, ts, ratio) {
        if (!cur) return;
        const now = Date.now();
        const dt = cur.lastTick ? Math.min(2000, now - cur.lastTick) / 1000 : 0;
        cur.lastTick = now;
        if (!dt || !playing) return;
        cur.play += dt;
        if (weak) cur.weakSec += dt;
        if (ts) cur.tsSec += dt;
        if (ratio >= 0) {
            cur.arrSec += dt;
            if (ratio < 0.9) cur.lowArr += dt;
        }
    }
    function firstFrame() {
        if (!cur || cur.first) return;
        cur.first = true;
        cur.startMs = Math.max(1, Date.now() - cur.openAt);
    }
    function stall(ms) {
        if (!cur || !(ms > 0)) return;
        cur.stalls++;
        cur.stallMs += ms;
    }
    function reconnect() { if (cur) cur.reconn++; }
    /** why: format وfile وmissing وbusy وserver وnet وstopped (نفس StreamStats.failed في أندرويد). */
    function failed(why) {
        if (!cur) return;
        if (!cur.first) cur.failed = true;
        if (why === 'busy') cur.busy = true;
        if (!cur.why) cur.why = why === 'format' ? 'device' : String(why || '');
    }
    /** السبب الحقيقي بعد الفحص (mzDiagnose)، مع رمز السيرفر وشركة الإنترنت إن كانت المشكلة من الشبكة. */
    function reason(r) {
        if (!cur || !cur.why || !r || !r.why) return;
        cur.why = r.why;
        cur.code = r.code || 0;
        cur.isp = r.isp || '';
    }

    /** نهاية المشاهدة الحالية: تدخل القائمة، وflushNow يبعت القائمة الآن */
    function end(flushNow) {
        const c = cur;
        cur = null;
        if (c) {
            if (!c.first && Date.now() - c.openAt >= 15000) c.failed = true;
            const play = Math.round(c.play);
            if (play >= 20 || c.failed) {
                const q = readQ();
                q.push({
                    srv: c.srv, srvName: c.srvName, dev: deviceNow(), net: netNow(),
                    s: {
                        kind: c.kind, mode: c.weakSec >= c.play / 2 && c.weakSec > 0 ? 'weak' : 'normal', title: c.title,
                        play: play, stalls: c.stalls, stallMs: Math.round(c.stallMs), startMs: c.startMs,
                        failed: c.failed, busy: c.busy, lowArr: Math.round(c.lowArr), arrSec: Math.round(c.arrSec),
                        reconn: c.reconn, weakSec: Math.round(c.weakSec), ts: c.tsSec >= c.play / 2 && c.tsSec > 0,
                        why: c.why || (c.failed ? 'stuck' : ''), code: c.code, isp: c.isp
                    }
                });
                writeQ(q);
            }
        }
        if (flushNow || readQ().length >= 8) flush();
    }

    /** دفعة وحدة لكل سيرفر وجهاز (السيرفر يحفظ وثيقة يومية لكل سيرفر وجهاز) */
    function flush() {
        if (sending || typeof functions === 'undefined' || !functions || !navigator.onLine) return;
        if (Date.now() - lastSendAt < 20000) return;
        const q = readQ();
        if (!q.length) return;
        const head = q[0];
        const batch = q.filter(x => x.srv === head.srv && x.dev === head.dev && x.net === head.net).slice(0, 20);
        sending = true;
        lastSendAt = Date.now();
        let ver = '';
        try { ver = (window.electronAPI && window.electronAPI.appVersion) || window.MZ_APP_VERSION || (typeof CURRENT_APP_VERSION !== 'undefined' ? CURRENT_APP_VERSION : ''); } catch (e) { }
        const done = (drop) => {
            sending = false;
            if (!drop) return;
            const sent = batch.map(x => JSON.stringify(x));
            const left = readQ().filter(x => { const i = sent.indexOf(JSON.stringify(x)); if (i < 0) return true; sent.splice(i, 1); return false; });
            writeQ(left);
            if (left.length) setTimeout(() => { lastSendAt = 0; flush(); }, 3000);
        };
        try {
            functions.httpsCallable('playerStats')({
                serverCode: head.srv, server: head.srvName, device: head.dev, net: head.net,
                appVersion: ver, sessions: batch.map(x => x.s)
            }).then(() => done(true)).catch((e) => {
                // انقطاع النت: نخلوها للمرة الجاية؛ رفض من السيرفر (بيانات/حد): نرميوها
                const code = String((e && e.code) || '');
                done(!/unavailable|internal|deadline|network/i.test(code));
            });
        } catch (e) { sending = false; }
    }

    // ما تبعتش لحظة الخروج (الطلب يموت مع الصفحة): القائمة محفوظة وتتبعت في الفتح الجاي
    window.addEventListener('pagehide', () => { try { end(false); } catch (e) { } });
    setTimeout(flush, 30000);

    return { content, tick, firstFrame, stall, reconnect, failed, reason, end, flush };
})();

// =========================================================================
// وضع المشاهدة: عادي / نت ضعيف (نفس فكرة WatchModeLoadControl في مشغل أندرويد)
// =========================================================================
/*
 * العادي = سلوك المشغل كما كان بالضبط. "نت ضعيف" يجمّد الصورة (سرعة 0، بلا إيقاف وبلا فتح الرابط
 * من جديد: اللوحات ذات الاتصال الواحد ترفض الفتح الثاني القريب) حتى يتجمع احتياطي كافٍ قبل البدء
 * وبعد كل تقطيع. الاحتياطي بعد التقطيع يكبر مع تكرار التقطيع (8 ثم 14 ثم 20 ثم 28 ثانية حسب آخر
 * 15 دقيقة)، فيصير التقطيع نادراً بدل كل شوية. في المباشر لو النت أبطأ من القناة نبطّئ العرض شوية
 * (0.93، الصوت بنفس طبقته) باش الاحتياطي ما يخلصش بسرعة، ونرجعوا للعادي لما يتعافى.
 * ولو التقطيع في الوضع العادي مزعج فعلاً (3 مرات في دقيقتين، أو مرتين وقفوا 10 ثوانٍ فأكثر) نقترح
 * الوضع الضعيف، ونعاود الاقتراح لو استمر بعد 3 ثم 6 ثم 10 دقائق، بلا فرض.
 */
window.MizoWatchMode = (function () {
    const KEY = 'mz_watch_mode';
    const START_NEED = { live: 4, vod: 3 }; // ثوانٍ قبل أول تشغيل
    const REBUF_STEPS = [8, 14, 20, 28]; // ثوانٍ بعد كل تقطيع، تكبر مع التكرار
    // البث المتواصل (.ts) في الوضع الضعيف: الاحتياطي في الجهاز مش محدود بقائمة السيرفر، والتأخير عن
    // المباشر مش مهم في الوضع هذا (المهم القناة تمشي)، فالانتظار بعد التقطيع يكبر أسرع وأبعد
    const TS_REBUF_STEPS = [10, 25, 45, 60];
    const TS_SLOW_OFF = 45; // البث المتواصل بلا قياس: التبطيء يوقف لما الاحتياطي يوصل 45 ثانية
    const SWITCH_GAP_MS = 3000; // بين إغلاق الرابط القديم وفتح الجديد (اللوحة تسمح باتصال واحد)
    const SLOW_SPEED = 0.92;
    const SUGGEST_COOLDOWN_MIN = [0, 3, 6, 10];
    const AUTO_REVERT_MS = 10 * 60 * 1000;
    /*
     * الحساب الذكي (نفس أرقام أندرويد حرفياً): لما النت أبطأ من الفيلم/القناة، بدل وقفات صغيرة كل شوية
     * نجمّعوا مرة وحدة قد ما يلزم باش الفرجة تطول (نص ساعة للأفلام، 20 دقيقة للمباشر)، بحد أقصى للانتظار
     * (5 دقائق للأفلام، 3 للمباشر)، والعرض يبطأ شوية (0.92) يطوّل الاحتياطي. النت يتحسب أقل بـ 7% (هامش).
     */
    const PLAN = { playVod: 30 * 60, playLive: 20 * 60, waitVod: 300, waitLive: 180, safety: 0.93 };
    /*
     * انتظار متدرج (ملاحظة المجرّبين 2026-12-24: «يعطّل هلبا من البداية»): الوقفة الأولى قصيرة، الثانية أطول،
     * ومن الثالثة الحساب الكامل أعلاه. يرجع للأولى لما النت يكفي دقيقتين متواصلتين أو يتبدل المحتوى.
     * نفس PLAN_STEPS في PlayerActivity.java حرفياً.
     */
    const PLAN_STEPS = [
        { playVod: 3 * 60, playLive: 2 * 60, waitVod: 60, waitLive: 45 },
        { playVod: 8 * 60, playLive: 6 * 60, waitVod: 150, waitLive: 90 },
        PLAN
    ];
    const PLAN_STEP_RESET_MS = 120000;
    // حد مخزن كروميوم للفيديو (MSE) في البث المتواصل: منه سقف الاحتياطي بالثواني
    const TS_MEM_QUOTA = 150 * 1024 * 1024;
    let suggestCount = 0, suggestAt = 0, slowHintAt = 0, lowNetDownloadHintAt = 0;
    let lighterSwitchAt = 0, pendingChip = null;
    const lighterRefused = new Set(); // قنوات رجّعها المشترك للأصلية بنفسه: ما نحوّلوهاش وحدنا مرة ثانية
    let st = null;
    /*
     * التنزيل المسبق على القرص (برنامج الكمبيوتر بس، electron/readahead.js): في الوضع الضعيف الفيلم
     * يمر على خادم صغير داخل البرنامج يسحبه باتصال واحد بأقصى سرعة النت ويخزّنه، فيسبق المشاهدة بدقائق.
     */
    let raBase = null, raStats = null, raUsedUrl = null, raPolling = false, autoReverting = false;
    // رقم كل فتح عبر التنزيل المسبق: أمر «سكّر» يوصل متأخر ما يسكّرش فتح أجدد منه
    let raGen = 0;
    try {
        if (window.electronAPI && window.electronAPI.readAhead) {
            window.electronAPI.readAhead('info').then((i) => { raBase = (i && i.base) || null; }).catch(() => { });
        }
    } catch (e) { }

    /** رابط الفيلم/الحلقة اللي يفتحه المشغل: عبر التنزيل المسبق في الوضع الضعيف، وإلا الرابط نفسه. */
    function vodSrc(url) {
        if (weakNow && raBase && /^https?:\/\//i.test(String(url || ''))) {
            raUsedUrl = url;
            return raBase + encodeURIComponent(url) + '&g=' + (++raGen);
        }
        if (raUsedUrl) raRelease();
        return url;
    }
    function raRelease() {
        raUsedUrl = null;
        raStats = null;
        try { if (window.electronAPI && window.electronAPI.readAhead) window.electronAPI.readAhead('release', raGen); } catch (e) { }
    }
    function raProxied(v) {
        if (!v || !raBase) return false;
        return String(v.currentSrc || v.src || '').indexOf(raBase.split('?')[0]) === 0;
    }
    function raActive() {
        if (!st || st.live || !raUsedUrl || !raStats || !raStats.active || !(raStats.netBps > 0)) return false;
        return raProxied(videoOf(st.player));
    }
    function raPoll(v) {
        if (!raUsedUrl || raPolling || !window.electronAPI || !window.electronAPI.readAhead) return;
        raPolling = true;
        try {
            const d = v && v.duration;
            if (isFinite(d) && d > 0) window.electronAPI.readAhead('duration', d);
            window.electronAPI.readAhead('stats').then((x) => { raStats = x; }).catch(() => { }).then(() => { raPolling = false; });
        } catch (e) { raPolling = false; }
    }
    function raMbps() { return raActive() ? raStats.netBps * 8 / 1e6 : -1; }
    function raNeedMbps() { return raActive() && raStats.byteRate > 0 ? raStats.byteRate * 8 / 1e6 : -1; }
    function raAheadSec() { return raActive() ? raStats.aheadSec || 0 : 0; }
    /*
     * الوضع الضعيف لهذي المشاهدة بس، ما يتحفظش: يرجع عادي لما المشترك يسكّر المشغل (تبديل القنوات
     * والحلقات داخله يحافظ عليه)، باش ما يبقاش طول عمره متأخر عن المباشر لأنه فعّله مرة في يوم النت
     * فيه ضعيف. ولو النت استقر 10 دقائق كاملة (بلا تقطيع وبلا تبطيء) نرجعوه للعادي وحدنا ونقولوله.
     */
    let weakNow = false, weakSince = 0, lastTroubleAt = 0, autoRevertDone = false;
    // السيرفر ما قبلش البث المتواصل لهذا الحساب في الجلسة هذي: الوضع الضعيف يكمل بـ m3u8
    let tsRefused = false, reopenTimer = null;
    // رُفض .ts في قناة لم تعمل بـ m3u8 بعد: إن فشلت هي أيضاً فالعيب في القناة، ويبقى الوضع الضعيف على صيغته للبقية
    let tsTrial = false;
    try { localStorage.removeItem(KEY); } catch (e) { } // كان يتحفظ في النسخ القديمة

    function isWeak() {
        return weakNow;
    }

    /** المشترك سكّر المشغل: الجلسة الجاية تبدا بالوضع العادي. */
    function endSession() {
        if (weakNow) { release(); setSlow(false); }
        raRelease();
        pendingChip = null;
        weakNow = false; weakSince = 0; autoRevertDone = false; tsRefused = tsTrial = false;
        if (reopenTimer) { clearTimeout(reopenTimer); reopenTimer = null; }
        paintButton();
    }

    /** نفتحوا المباشر في الوضع الضعيف بالبث المتواصل (.ts)؟ */
    function useTs() {
        return weakNow && !tsRefused && typeof mizoTsSupported === 'function' && mizoTsSupported() && mzLiveOnly() !== 'm3u8';
    }

    function markTsRefused() {
        if (!weakNow || tsRefused) return;
        tsRefused = tsTrial = true;
        console.warn('[WatchMode] لم يقبل السيرفر صيغة .ts، فيستمر الوضع الضعيف بصيغة m3u8');
    }

    /** نتيجة القناة التي رُفض فيها .ts: عملت بـ m3u8 (ok) فالصيغة هي المرفوضة، أو لم تعمل فالعيب فيها هي. */
    function tsVerdict(ok) {
        if (tsTrial && !ok) tsRefused = false;
        tsTrial = false;
    }

    /** القناة الحالية تحتاج رابط ثاني (m3u8 ↔ ts): نسكّروا الحالي ونستنوا قبل ما نفتحوا الجديد. */
    function reopenLiveIfNeeded() {
        const info = typeof currentStreamInfo !== 'undefined' ? currentStreamInfo : null;
        if (!info || info.type !== 'live' || !st || !st.live) return false;
        const isTs = !!window.mpegtsInstance;
        if (isTs === useTs()) return false;
        if (window.hlsInstance) {
            try { window.hlsInstance.stopLoad(); window.hlsInstance.destroy(); } catch (e) { }
            window.hlsInstance = null;
        }
        mizoReleaseVideos();
        const token = ++mizoPlayToken; // يلغي أي محاولة مؤجلة للتشغيل القديم
        if (reopenTimer) clearTimeout(reopenTimer);
        reopenTimer = setTimeout(() => {
            reopenTimer = null;
            if (token !== mizoPlayToken || currentStreamInfo !== info) return; // سكّر المشغل أو بدّل القناة
            playStream(info.id, 'live', info.extension, info.name, info.icon);
        }, SWITCH_GAP_MS);
        return true;
    }

    function toast(msg, kind) {
        if (typeof showToast === 'function') showToast(msg, kind || 'info');
    }

    function health() { return window.MizoConnHealth || null; }

    function setWeak(on, silent) {
        weakNow = !!on;
        weakSince = lastTroubleAt = on ? Date.now() : 0;
        paintButton();
        if (!on) { release(); setSlow(false); }
        if (st) st.plan = newPlan();
        const live = !!(st && st.live);
        const reopening = live ? reopenLiveIfNeeded() : (autoReverting ? false : reopenVodIfNeeded());
        if (!silent) toast(on ? (live ? '📶 وضع الإنترنت الضعيف: نجمع مخزونًا احتياطيًا كبيرًا لتعمل القناة دون تقطيع (متأخرة قليلًا عن البث المباشر)' : '📶 وضع الإنترنت الضعيف: يجمع مخزونًا احتياطيًا ويستمر دون توقف قدر الإمكان') : 'عدنا إلى وضع المشاهدة العادي');
        else if (reopening && live) toast(on ? '📶 جاري تحويل القناة لوضع الإنترنت الضعيف...' : 'جاري الرجوع للوضع العادي...');
    }

    function newPlan() { return { ratio: -1, target: 0, wait: 0, play: 0, ahead: 0, remain: -1, frozen: false, step: 0, okSince: 0 }; }

    /*
     * الفيلم/الحلقة لازم يتحول للتنزيل المسبق أو يرجع منه: نسكّروا الاتصال الحالي ونستنوا شوية (اللوحة
     * تسمح باتصال واحد) ونفتحوا من نفس المكان (نفس reopenVodHere في أندرويد).
     */
    function reopenVodIfNeeded() {
        if (!st || st.live || !raBase) return false;
        const p = st.player;
        const v = videoOf(p);
        if (!v || !st.origUrl) return false;
        const want = vodSrc(st.origUrl);
        if (raProxied(v) === (want !== st.origUrl)) return false;
        const t = v.currentTime || 0;
        let type = 'video/mp4';
        try { type = p.currentType() || type; } catch (e) { }
        // عدّاد خاص (مش mizoPlayToken: تغييره يقطع إعادة الاتصال التلقائي لباقي المشاهدة)
        const mine = st, gen = (st.reopenGen = (st.reopenGen || 0) + 1);
        try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { }
        setTimeout(() => {
            if (st !== mine || mine.reopenGen !== gen || window.vjsPlayer !== p || (p.isDisposed && p.isDisposed())) return;
            try {
                p.src({ src: want, type: type });
                p.one('loadedmetadata', () => { if (t > 1) p.currentTime(t); p.play().catch(() => { }); });
            } catch (e) { }
        }, SWITCH_GAP_MS / 2);
        console.log('[WatchMode] vod reopen readAhead=' + (want !== st.origUrl) + ' at ' + Math.round(t));
        return true;
    }

    /** إضافات hls.js للبث المباشر في الوضع الضعيف: نتفرج أبعد شوية عن آخر البث (تنطبق من فتح القناة). */
    function hlsOverrides() {
        // نقطة البداية نفسها مثل العادي (3 قطع وراء المباشر): قائمة المباشر في لوحات Xtream قصيرة، وكانت 5
        // تساوي طول القائمة كلها فيبدأ المشغل من أولها بلا أي هامش، وأول بطء يطيّحه برا القائمة فيقفز
        // للمباشر ويحمّل من الصفر (مقيس 17/12/2026). الاحتياطي يتبني بعد البداية بالانتظار بعد التقطيع.
        return isWeak() ? { liveMaxLatencyDurationCount: Infinity, maxBufferLength: 45 } : {};
    }

    function videoOf(player) {
        try {
            const t = player.tech({ IWillNotUseThisInPlugins: true });
            return t ? t.el() : null;
        } catch (e) { return null; }
    }

    function ahead(v) {
        try {
            const t = v.currentTime, b = v.buffered;
            for (let i = 0; i < b.length; i++) {
                if (b.start(i) <= t + 0.3 && b.end(i) >= t) return b.end(i) - t;
            }
        } catch (e) { }
        return 0;
    }

    /** نافذة المباشر في قائمة HLS الحالية (من أول قطعة متاحة لآخرها)، أو null. */
    function liveWindow(v) {
        try {
            const hls = window.hlsInstance;
            if (!hls || hls.media !== v) return null;
            const d = hls.latestLevelDetails;
            if (!d || !d.live || !d.fragments || !d.fragments.length) return null;
            return { start: d.fragmentStart, edge: d.edge, target: d.targetduration || 6 };
        } catch (e) { return null; }
    }

    /** الاحتياطي المطلوب بعد التقطيع الحالي: يكبر مع عدد التقطيعات في آخر 15 دقيقة (والحالي منها). */
    function resumeNeed() {
        const h = health();
        const ts = !!(st && st.live && window.mpegtsInstance);
        // البث المتواصل: الدرجات من تقطيع ما بعد تفعيل الوضع بس (نفس مشغل أندرويد)
        const hist = ts && weakSince ? Math.max(1, Math.min(15 * 60 * 1000, Date.now() - weakSince)) : 15 * 60 * 1000;
        const n = h ? h.stallsWithin(hist) : 1;
        const steps = ts ? TS_REBUF_STEPS : REBUF_STEPS;
        return steps[Math.max(0, Math.min(steps.length - 1, n - 1))];
    }

    function hold(resume) {
        if (!st || st.holding) return;
        const v = videoOf(st.player);
        if (!v || v.paused) return;
        const now = Date.now();
        st.holding = { resume: resume, need: resume ? resumeNeed() : (st.live ? START_NEED.live : START_NEED.vod), since: now, best: ahead(v), bestAt: now, rate: v.playbackRate || 1 };
        if (resume) updatePlan(v); // الهدف يتثبّت من أول لحظة في الوقفة
        try { v.playbackRate = 0; } catch (e) { st.holding = null; return; }
        st.holdTimer = setInterval(check, 250);
        check();
    }

    function check() {
        if (!st || !st.holding) return;
        const p = st.player;
        if (p.isDisposed && p.isDisposed()) { detach(); return; }
        const v = videoOf(p);
        if (!v) return;
        const h = st.holding, now = Date.now(), a = ahead(v);
        if (h.resume) h.need = Math.max(h.need, resumeNeed());
        // المباشر عبر HLS: الاحتياطي ما يقدرش يتعدى طول قائمة المباشر، ولو آخر المخزن قرّب يطيح برا
        // القائمة نكملوا بما عندنا (الانتظار وقتها يجيب قفزة للمباشر بدل احتياطي)
        const w = st.live ? liveWindow(v) : null;
        // الحساب الذكي (بث متواصل أو فيلم مع تنزيل مسبق): الانتظار قد هدف الخطة، مش الدرجات
        const pl = st.plan;
        const planOn = !!(h.resume && !w && pl && pl.target > 0);
        const ra = planOn && raActive();
        const disk = ra ? raAheadSec() : 0;
        let need = planOn ? pl.target : h.need, edgeRisk = false;
        if (w) {
            need = Math.min(need, Math.max(4, (w.edge - w.start) - 2 * w.target));
            edgeRisk = v.currentTime + a < w.start + w.target;
        }
        const have = a + disk;
        if (have > h.best + 0.2) { h.best = have; h.bestAt = now; }
        const d = v.duration;
        const nearEnd = ra ? !!(raStats && raStats.complete) : (isFinite(d) && d > 0 && d - v.currentTime <= need + 0.5);
        // قطع HLS في المباشر توصل دفعات كل كم ثانية: ما نعتبروش "ما عادش يجي شي" إلا بعد 12 ثانية بلا نمو
        // مع التنزيل المسبق الشغال ما نعتبروش «ما عادش يجي شي»: كروميوم يضيف للمخزن دفعات (قطعة كاملة)
        const noMore = !(ra && raStats && raStats.netBps > 0) && now - h.bestAt > (planOn ? 30000 : st.live ? 12000 : 4000) && a >= 1;
        const tooLong = now - h.since > (planOn ? Math.max(60000, (h.planWait0 || pl.wait) * 1600 + 30000) : Math.max(30000, need * 2500));
        if (planOn && !h.planWait0) h.planWait0 = pl.wait;
        // مع التنزيل المسبق: المخزن نفسه يكفي يبدا (2.5 ثانية) والباقي جاهز على القرص
        const enough = ra ? (a >= Math.min(need, 2.5) && have >= need) : a >= need;
        if (enough || nearEnd || noMore || tooLong || edgeRisk || v.paused || v.seeking) {
            release();
        } else {
            try { p.addClass('vjs-waiting'); } catch (e) { } // علامة التحميل تبقى ظاهرة أثناء الانتظار
            if (h.resume) showNote(noteText(have, need));
        }
    }

    function release() {
        if (!st || !st.holding) return;
        const h = st.holding;
        st.holding = null;
        clearInterval(st.holdTimer);
        st.holdTimer = null;
        hideNote();
        const v = videoOf(st.player);
        try { if (v && v.playbackRate === 0) v.playbackRate = h.rate || 1; } catch (e) { }
        try { st.player.removeClass('vjs-waiting'); } catch (e) { }
    }

    /** الكلام تحت علامة التحميل: شنو يصير، قداش باقي، وقداش بنتفرجوا بعدها (نفس bufferNoteText في أندرويد). */
    function noteText(have, need) {
        const info = typeof currentStreamInfo !== 'undefined' ? currentStreamInfo : null;
        const what = st.live ? 'القناة' : (info && info.type === 'series' ? 'الحلقة' : 'الفيلم');
        const pct = Math.max(0, Math.min(99, Math.floor(have / Math.max(0.001, need) * 100)));
        const pl = st.plan;
        if (pl && pl.target > 0 && pl.ratio >= 0) {
            const rp = mzPct5(pl.ratio);
            const h = health();
            const stalls = h ? h.stallsWithin(Math.max(1, Date.now() - weakSince)) : 0;
            const l1 = mzL('⏳ نجمع مخزونًا احتياطيًا · يتبقى نحو ', '⏳ Building a buffer · about ') + mzArDuration(Math.ceil(pl.wait)) + mzL('', ' left') + ' · \u2066' + pct + '%\u2069';
            const enW = st.live ? 'the channel' : (what === 'الحلقة' ? 'the episode' : 'the movie');
            const l2 = mzEn() ? ((stalls >= 2
                ? 'The previous buffer ran out because your internet is slower than ' + enW + ' needs (it gets \u2066' + rp + '%\u2069 of it)'
                : 'Your internet gives about \u2066' + rp + '%\u2069 of what ' + enW + ' needs')
                + (pl.remain >= 0 && pl.play * SLOW_SPEED >= pl.remain - 5
                    ? ' — after that it plays to the end of ' + enW + ' without stopping'
                    : ' — after that you can watch about ' + mzArMinutes(pl.play) + ' without stopping')) : (stalls >= 2
                ? 'نفد المخزون الاحتياطي السابق لأن الإنترنت أبطأ مما يحتاجه ' + what + ' (يصل \u2066' + rp + '%\u2069 مما ' + (st.live ? 'تحتاجه' : 'يحتاجه') + ')'
                : 'يوفّر الإنترنت نحو \u2066' + rp + '%\u2069 مما ' + (st.live ? 'تحتاجه ' : 'يحتاجه ') + what)
                + (pl.remain >= 0 && pl.play * SLOW_SPEED >= pl.remain - 5
                    ? ' — بعدها يستمر حتى نهاية ' + what + ' دون توقف'
                    : ' — بعدها تشاهد نحو ' + mzArMinutes(pl.play) + ' دون توقف');
            return l1 + '\n' + l2;
        }
        return '⏳ انخفضت سرعة الإنترنت قليلًا · نجمع مخزونًا احتياطيًا صغيرًا (' + mzArDuration(Math.max(1, need)) + ') ثم نكمل · \u2066' + pct + '%\u2069';
    }

    function showNote(text) {
        const host = st && st.player.el();
        if (!host) return;
        let n = host.querySelector('.mz-hold-note');
        if (!n) {
            n = document.createElement('div');
            n.className = 'mz-hold-note';
            n.style.cssText = 'position:absolute;top:calc(50% + 56px);left:50%;transform:translateX(-50%);z-index:30;direction:' + (mzEn() ? 'ltr' : 'rtl') + ';'
                + 'background:rgba(0,0,0,.72);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:18px;'
                + 'padding:8px 20px;font:inherit;font-size:15px;font-weight:800;line-height:1.7;text-align:center;'
                + 'white-space:pre-line;max-width:min(92%,760px);width:max-content;pointer-events:none;';
            const t = document.createElement('div');
            t.className = 'mz-hold-text';
            // «شغّل الآن»: العميل اللي ما يبيش يستنى يكمل باللي تجمّع (الوقفة الجاية تنحسب من جديد)
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'mz-hold-now';
            b.textContent = '▶ شغّل الآن';
            b.style.cssText = 'pointer-events:auto;margin-top:6px;padding:5px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.45);'
                + 'background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:14px;font-weight:800;cursor:pointer;';
            b.addEventListener('click', (e) => { e.stopPropagation(); playNow(); });
            n.append(t, b);
            host.appendChild(n);
        }
        const t = n.querySelector('.mz-hold-text');
        if (t && t.textContent !== text) t.textContent = text;
        const b = n.querySelector('.mz-hold-now');
        // الزر في الانتظار المحسوب بس (الاحتياطي الصغير العادي ينتهي في ثوانٍ)
        const showBtn = !!(st && st.holding && st.holding.resume && st.plan && st.plan.target > 0);
        if (b) b.style.display = showBtn ? '' : 'none';
    }

    function playNow() {
        if (!st || !st.holding) return;
        console.log('[WatchMode] play now (customer skipped the wait)');
        release();
    }

    function hideNote() {
        const host = st && st.player.el();
        const n = host && host.querySelector('.mz-hold-note');
        if (n) n.remove();
    }

    /* تبطيء خفيف للمباشر في الوضع الضعيف لما النت أبطأ من القناة والاحتياطي مش كبير */
    function setSlow(on) {
        if (!st || st.autoSlow === on) return;
        const v = videoOf(st.player);
        if (!v) return;
        st.autoSlow = on;
        st.settingRate = true;
        try { v.playbackRate = on ? SLOW_SPEED : 1; } catch (e) { }
        st.settingRate = false;
    }

    /**
     * الحساب الذكي كل ثانية (نفس updatePlan في أندرويد): نسبة النت للمحتوى (r)، والاحتياطي الحالي، وقداش
     * لازم يتجمع لو صار تقطيع. r أقل من 1 = كل ثانية فرجة تاكل من الاحتياطي. باش نتفرجوا H ثانية دون توقف
     * نحتاجوا احتياطي H × (السرعة - r)، وجمعه ياخذ (المطلوب - الموجود) ÷ r.
     */
    function updatePlan(v) {
        if (!st) return;
        const pl = st.plan || (st.plan = newPlan());
        const ts = !!(st.live && window.mpegtsInstance);
        const ra = raActive();
        if (!weakNow || (!ts && !ra)) { pl.ratio = -1; pl.target = 0; pl.frozen = false; return; }
        let rawR, aheadS, capS, remainS = -1;
        const buf = ahead(v);
        if (ra) {
            rawR = raStats.byteRate > 0 ? raStats.ratio : -1;
            aheadS = buf + (raStats.aheadSec || 0);
            capS = 3600;
            if (isFinite(v.duration) && v.duration > 0) remainS = Math.max(0, v.duration - v.currentTime);
        } else {
            const h = health();
            rawR = h ? h.arrivalRatio() : -1;
            aheadS = buf;
            const need = h && h.neededMbps ? h.neededMbps() : -1;
            capS = 225;
            if (need > 0) capS = Math.min(capS, TS_MEM_QUOTA / (need * 125000) * 0.85);
        }
        // تهدئة على حوالي 10 ثواني: قراءة وحدة غريبة ما تقلبش الحساب
        if (rawR >= 0) pl.ratio = pl.ratio < 0 ? rawR : pl.ratio * 0.9 + rawR * 0.1;
        pl.ahead = aheadS;
        const r = pl.ratio;
        if (r >= 1.02) {
            // النت يكفي دقيقتين متواصلتين: الوقفة الجاية (لو صارت) ترجع قصيرة
            if (!pl.okSince) pl.okSince = Date.now();
            else if (Date.now() - pl.okSince > PLAN_STEP_RESET_MS) pl.step = 0;
        } else if (r >= 0) pl.okSince = 0;
        if (r < 0 || r >= 1.02) { pl.target = 0; pl.frozen = false; return; }
        const sp = SLOW_SPEED;
        const d = Math.max(0.02, sp - r * PLAN.safety);
        pl.remain = remainS;
        const stalled = !!(st.holding && st.holding.resume);
        if (stalled && pl.frozen && pl.target > 0) {
            // طول الوقفة الهدف ثابت: لو يكبر مع الاحتياطي اللي يتجمع، الانتظار يتأخر وما يخلصش
            pl.play = pl.target / d;
            pl.wait = Math.max(0, (pl.target - aheadS) / Math.max(0.05, r));
            return;
        }
        const freezeNow = stalled && !pl.frozen;
        pl.frozen = stalled;
        const stepP = PLAN_STEPS[Math.min(pl.step || 0, PLAN_STEPS.length - 1)];
        const playS = st.live ? stepP.playLive : stepP.playVod;
        const waitS = st.live ? stepP.waitLive : stepP.waitVod;
        let target = Math.min(playS * d, Math.min(aheadS + waitS * Math.max(0.05, r), capS));
        if (remainS >= 0) target = Math.min(target, remainS * d / sp + 3);
        target = Math.max(10, Math.min(target, capS));
        pl.target = target;
        pl.play = target / d;
        pl.wait = Math.max(0, (target - aheadS) / Math.max(0.05, r));
        if (freezeNow) pl.step = Math.min((pl.step || 0) + 1, PLAN_STEPS.length - 1);
        if (freezeNow) console.log('[WatchMode] plan step=' + pl.step + ' r=' + r.toFixed(2) + ' ahead=' + Math.round(aheadS) + 's target=' + Math.round(target) + 's wait=' + Math.round(pl.wait) + 's play=' + Math.round(pl.play) + 's');
    }

    function manage() {
        if (!st) return;
        const p = st.player;
        if (p.isDisposed && p.isDisposed()) { detach(); return; }
        const v = videoOf(p);
        if (!v) return;
        const weak = isWeak();
        raPoll(v);
        updatePlan(v);
        const ra = raActive();
        if (st.autoSlow && (!weak || (!st.live && !ra))) setSlow(false);
        if (weak && (st.live && window.mpegtsInstance || ra) && !st.holding && !v.paused && st.played) {
            /*
             * البث المتواصل والأفلام مع التنزيل المسبق: النت أبطأ من المحتوى = العرض يبطأ شوية على طول
             * (0.92 يغطي نقص 8% بلا أي وقفة، والأكبر منه يطوّل الفرجة بين الوقفات). يرجع عادي لما النت
             * يلحق، أو الفيلم كله نزل على الجهاز.
             */
            const pr = st.plan ? st.plan.ratio : -1;
            const done = ra && !!(raStats && raStats.complete);
            if (!st.autoSlow) {
                if (pr >= 0 && pr < 0.99 && !done && v.playbackRate === 1) setSlow(true);
            } else if (pr >= 1.03 || done || (pr < 0 && ahead(v) >= TS_SLOW_OFF)) {
                setSlow(false);
            }
        } else if (weak && st.live && !st.holding && !v.paused && st.played) {
            const h = health();
            const r = h ? h.arrivalRatio() : -1;
            const a = ahead(v);
            // HLS: التبطيء يأخّرنا عن المباشر، وفي قائمة Xtream القصيرة (~36 ث) هذا يطيّحنا برّاها فيقفز
            // المشغل للمباشر ويحمّل من الصفر. نبطّؤوا بس لو قدامنا أكثر من نصف القائمة، ونوقفوا تحت الثلث.
            const w = liveWindow(v);
            const len = w ? w.edge - w.start : 0;
            const room = w ? v.currentTime - w.start : Infinity;
            if (!st.autoSlow) {
                if (r >= 0 && r < 0.97 && a < 15 && v.playbackRate === 1 && room > Math.max(16, len / 2)) setSlow(true);
            } else if ((r >= 1.03 && a >= 6) || a >= 20 || room < Math.max(12, len / 3)) {
                setSlow(false);
            }
        }
        maybeAutoRevert(v);
        maybeSuggest();
    }

    /** النت استقر 10 دقائق في الوضع الضعيف: نرجعوا للعادي (مرة وحدة في الجلسة) وبزر يرجّعه. */
    function maybeAutoRevert(v) {
        if (!weakNow || autoRevertDone || !st || !st.played || v.paused) return;
        // المباشر ما يرجعش للعادي وحده: الرجوع يرمي الاحتياطي كله ويفتح الرابط من جديد، والوضع هذا
        // اختاره المشترك باش القناة تمشي بلا تقطيع (يرجع عادي لما يسكّر المشغل أو بإيده)
        if (st.live) return;
        const h = health();
        const now = Date.now();
        // آخر لحظة مشكلة فعلية: العشر دقائق تُحسب منها (كان أي تقطيع داخل آخر عشر دقائق يعيد العدّ
        // كل نصف ثانية فيصير الانتظار حتى عشرين دقيقة)
        if (st.autoSlow || st.holding || (h && h.stallingNow())) lastTroubleAt = now;
        if (now - weakSince < AUTO_REVERT_MS || now - lastTroubleAt < AUTO_REVERT_MS) return;
        autoRevertDone = true;
        // الفيلم يكمل من التنزيل المسبق اللي جاهز (بلا إعادة فتح ولا اتصال جديد)
        autoReverting = true;
        try { setWeak(false, true); } finally { autoReverting = false; }
        chip('✅ استقر الإنترنت — أعدناك إلى الوضع العادي. اضغط هنا إن أردت العودة إلى وضع الإنترنت الضعيف',
            'linear-gradient(135deg,rgba(22,163,74,.95),rgba(22,101,52,.95))', 20000, () => setWeak(true, true));
    }

    function chip(text, bg, ms, onClick) {
        const el = st && st.player.el();
        if (!el || el.querySelector('.mz-weak-chip')) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mz-weak-chip';
        b.textContent = text;
        b.style.cssText = 'position:absolute;top:64px;left:50%;transform:translateX(-50%);z-index:30;max-width:92%;'
            + 'background:' + bg + ';color:#fff;'
            + 'border:1.5px solid rgba(255,255,255,.6);border-radius:999px;padding:10px 20px;font:inherit;'
            + 'font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.45);white-space:normal;';
        const remove = () => { try { b.remove(); } catch (e) { } };
        b.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            remove();
            if (onClick) onClick();
        };
        el.appendChild(b);
        setTimeout(remove, ms);
    }

    function maybeSuggest() {
        const h = health();
        if (!h || !st || !st.played) return;
        const now = Date.now();
        if (!isWeak()) {
            const n = h.stallsWithin(120000);
            const bad = n >= 3 || (n >= 2 && h.stalledMsWithin(120000) >= 10000);
            const wait = SUGGEST_COOLDOWN_MIN[Math.min(suggestCount, SUGGEST_COOLDOWN_MIN.length - 1)] * 60000;
            if (bad && (suggestCount === 0 || now - suggestAt >= wait)) {
                suggestCount++;
                suggestAt = now;
                chip('📶  هل يتقطع البث؟ اضغط هنا لتفعيل وضع الإنترنت الضعيف', 'linear-gradient(135deg,rgba(14,165,233,.95),rgba(3,105,161,.95))', 20000, () => {
                    setWeak(true, true);
                    toast('تم تفعيل وضع الإنترنت الضعيف لهذه المشاهدة — يعود إلى الوضع العادي تلقائيًا عند إغلاق المشغل', 'success');
                });
            }
        } else if (st.live) {
            /*
             * النت أبطأ من القناة نفسها حتى بعد الوضع الضعيف: الحل الجذري نسخة أخف من نفس القناة (SD بدل HD)
             * لو السيرفر فيه. نحوّلوا وحدنا (نفس تبديل القناة العادي) ونقولوها بزر يرجّع للأصلية (نفس أندرويد).
             */
            const r = st.plan && st.plan.ratio >= 0 ? st.plan.ratio : h.arrivalRatio();
            const inWeak = weakSince ? now - weakSince : 0;
            const slower = inWeak >= 45000 && r >= 0
                && (r < 0.88 || (r < 0.97 && h.stallsWithin(Math.min(5 * 60000, inWeak)) >= 2));
            if (!slower) return;
            if (lighterSwitchAt && now - lighterSwitchAt < 3 * 60000) return;
            const info = typeof currentStreamInfo !== 'undefined' ? currentStreamInfo : null;
            const curTitle = (info && info.name) || '';
            const q = window.mizoQueue;
            const idx = lighterRefused.has(mzChannelBase(curTitle)) ? -1 : lighterSibling();
            if (idx >= 0 && q) {
                const back = q.index, fromTitle = curTitle, it = q.items[idx];
                lighterSwitchAt = now;
                console.log('[WatchMode] lighter copy ' + fromTitle + ' -> ' + it.name + ' r=' + r.toFixed(2));
                pendingChip = {
                    text: mzL('📉  اتصالك لا يكفي لجودة هذه القناة، فحوّلناك إلى نسخة أخف منها (' + it.name + ') لتعمل دون تقطيع. اضغط هنا إن أردت العودة إلى الأصلية',
                        '📉  Your connection is not enough for this channel\'s quality, so we switched you to a lighter copy (' + it.name + ') so it plays without cuts. Press here to go back to the original'),
                    onClick: () => {
                        lighterRefused.add(mzChannelBase(fromTitle));
                        const qq = window.mizoQueue;
                        if (!qq || !qq.items[back]) return;
                        qq.index = back;
                        const b = qq.items[back];
                        playStream(b.stream_id, 'live', 'm3u8', b.name, b.stream_icon);
                    }
                };
                q.index = idx;
                playStream(it.stream_id, 'live', 'm3u8', it.name, it.stream_icon);
                if (typeof showTvLiveOsd === 'function') showTvLiveOsd(it.name, it.stream_icon);
                return;
            }
            if (slowHintAt && now - slowHintAt < 10 * 60000) return;
            slowHintAt = now;
            chip(mzL('📶  سرعة اتصالك نحو \u2066' + mzPct5(r) + '%\u2069 فقط مما تحتاجه هذه القناة. يجمع المشغل مخزونًا ويبطئ قليلًا ليقلل التوقفات، وأفضل حل أن تختار نسخة أقل جودة منها (SD) إن وُجدت في القائمة',
                '📶  Your connection is only about \u2066' + mzPct5(r) + '%\u2069 of what this channel needs. The player builds a buffer and slows down a little to reduce stops; the best fix is to choose a lower-quality copy (SD) if the list has one'),
                'linear-gradient(135deg,rgba(245,158,11,.95),rgba(180,83,9,.95))', 20000, null);
        } else if (raActive() && st.plan && st.plan.ratio >= 0 && st.plan.ratio < 0.5
            && (!lowNetDownloadHintAt || now - lowNetDownloadHintAt > 30 * 60000)) {
            // الفيلم أكبر من النت بزاف (أقل من النص): الصراحة أحسن، نقترحوا التنزيل
            lowNetDownloadHintAt = now;
            const info = typeof currentStreamInfo !== 'undefined' ? currentStreamInfo : null;
            const what = info && info.type === 'series' ? 'الحلقة' : 'الفيلم';
            chip(mzL('📶  سرعة اتصالك نحو \u2066' + mzPct5(st.plan.ratio) + '%\u2069 فقط مما يحتاجه ' + what + '، لذا سيتوقف كل فترة ليجمع مخزونًا. الأفضل أن تنزّله من زر التنزيل وتشاهده بعد اكتمال تنزيله',
                '📶  Your connection is only about \u2066' + mzPct5(st.plan.ratio) + '%\u2069 of what ' + (what === 'الحلقة' ? 'the episode' : 'the movie') + ' needs, so it will stop now and then to build a buffer. Better: download it with the download button and watch it when the download finishes'),
                'linear-gradient(135deg,rgba(245,158,11,.95),rgba(180,83,9,.95))', 20000, null);
        }
    }

    /** أقرب نسخة أقل جودة من القناة الحالية في نفس القائمة، أو -1 (نفس lighterSibling في أندرويد). */
    function lighterSibling() {
        const q = window.mizoQueue;
        if (!q || q.kind !== 'live' || !q.items || q.index < 0 || q.index >= q.items.length) return -1;
        const title = q.items[q.index].name || '';
        const base = mzChannelBase(title);
        if (base.length < 3) return -1;
        const rank = mzChannelRank(title), curHevc = mzChannelHevc(title);
        let best = -1, bestRank = -1;
        for (let i = 0; i < q.items.length; i++) {
            if (i === q.index) continue;
            const t = q.items[i].name;
            if (!t || mzChannelBase(t) !== base) continue;
            if (mzChannelHevc(t) && !curHevc) continue; // HEVC ما يشتغلش على كل الأجهزة
            const k = mzChannelRank(t);
            if (k < rank && k > bestRank) { best = i; bestRank = k; }
        }
        return best;
    }

    function detach() {
        release();
        if (st) {
            if (st.tick) clearInterval(st.tick);
            hideNote();
        }
        st = null;
    }

    function attach(player, url, live) {
        detach();
        if (!player || /^(file|blob):/i.test(String(url || ''))) return;
        const mine = st = { player: player, live: !!live, holding: null, holdTimer: null, tick: null, played: false, lastSeek: Date.now(), autoSlow: false, settingRate: false, origUrl: url, plan: newPlan() };
        // رسالة تحويل النسخة الأخف: تطلع على المشغل الجديد (القديم انمسح مع التحويل)
        if (pendingChip && live) {
            const pc = pendingChip;
            pendingChip = null;
            setTimeout(() => { if (st === mine) chip(pc.text, 'linear-gradient(135deg,rgba(14,165,233,.95),rgba(3,105,161,.95))', 20000, pc.onClick); }, 1500);
        }
        const on = (ev, fn) => player.on(ev, () => { if (st === mine) fn(); });
        on('seeking', () => { mine.lastSeek = Date.now(); release(); });
        on('loadstart', () => { mine.played = false; mine.lastSeek = Date.now(); release(); setSlow(false); });
        on('loadeddata', () => { if (isWeak() && !mine.played) setTimeout(() => { if (st === mine) hold(false); }, 0); });
        on('timeupdate', () => { if (!mine.holding && !player.paused() && player.currentTime() > 0) mine.played = true; });
        on('ratechange', () => {
            // المشترك غيّر السرعة بنفسه: نوقفوا التبطيء التلقائي وما نلمسوش سرعته
            const v = videoOf(player);
            if (mine.autoSlow && !mine.settingRate && v && v.playbackRate !== 0 && v.playbackRate !== SLOW_SPEED) mine.autoSlow = false;
        });
        on('waiting', () => {
            // تحميل فتح القناة وما بعد التقديم/الترجيع ما ينحسبوش تقطيعاً
            if (!mine.played || Date.now() - mine.lastSeek < 2500 || player.paused()) return;
            if (isWeak()) hold(true);
        });
        on('dispose', detach);
        mine.tick = setInterval(manage, 1000);
        paintButton();
    }

    function installButton() {
        const bar = document.querySelector('.video-js .vjs-control-bar');
        if (!bar) return;
        if (!bar.querySelector('.mz-watch-btn')) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'vjs-control mz-watch-btn';
            b.style.order = 9;
            b.innerHTML = '<i class="fas fa-signal"></i><span class="mz-watch-label"></span>';
            b.onclick = () => setWeak(!isWeak());
            bar.appendChild(b);
        }
        paintButton();
    }

    function paintButton() {
        const weak = isWeak();
        document.querySelectorAll('.mz-watch-btn').forEach((b) => {
            b.title = weak ? 'وضع المشاهدة: إنترنت ضعيف لهذه المشاهدة (اضغط للعودة إلى العادي)' : 'وضع المشاهدة: عادي (اضغط لتفعيل وضع الإنترنت الضعيف لهذه المشاهدة)';
            b.classList.toggle('active', weak);
            const t = b.querySelector('.mz-watch-label');
            if (t) t.textContent = weak ? ' إنترنت ضعيف' : '';
        });
    }

    return {
        isWeak: isWeak, setWeak: setWeak, endSession: endSession, hlsOverrides: hlsOverrides, attach: attach, detach: detach,
        installButton: installButton, useTs: useTs, markTsRefused: markTsRefused, tsVerdict: tsVerdict,
        vodSrc: vodSrc, raProxied: raProxied, releaseHold: release, raStop: () => { if (raUsedUrl) raRelease(); }, raMbps: raMbps, raNeedMbps: raNeedMbps, raAheadSec: raAheadSec,
        // للتشخيص من أدوات المطور بس (بلا أي بيانات شخصية)
        debugState: () => ({ ra: raStats, plan: st && st.plan, holding: !!(st && st.holding) })
    };
})();

// =========================================================================
// صورة داخل صورة: زر في شريط المشغل يطلّع الفيديو في نافذة صغيرة عائمة فوق كل البرامج، والمشترك
// يتصفح فيسبوك أو يرد على فايبر وهو يتفرج، بلا ما يسكّر القناة ويرجع يفتحها. في برنامج الكمبيوتر
// نصغّروا البرنامج نفسه بعد ما تطلع النافذة، و"الرجوع" من النافذة الصغيرة يرجّع البرنامج قدّامه.
// =========================================================================
window.MizoPip = (function () {
    const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" style="vertical-align:middle"><path fill="currentColor" d="M19,11h-8v6h8v-6zM23,19L23,4.98C23,3.88 22.1,3 21,3L3,3c-1.1,0 -2,0.88 -2,1.98L1,19c0,1.1 0.9,2 2,2h18c1.1,0 2,-0.9 2,-2zM21,19.02L3,19.02L3,4.97h18v14.05z"/></svg>';

    function supported() {
        return !!(document.pictureInPictureEnabled && HTMLVideoElement.prototype.requestPictureInPicture);
    }

    function videoEl() {
        try {
            const p = window.vjsPlayer;
            const t = p && p.tech && p.tech({ IWillNotUseThisInPlugins: true });
            return t ? t.el() : null;
        } catch (e) { return null; }
    }

    /* القناة المباشرة ترجع من النافذة العائمة للمشغل العادي، مش ملء الشاشة (طلب المالك 17/12/2026):
       نطلعوا من ملء الشاشة بكل طبقاته. الأفلام لا: نافذة الفيلم نفسها ملء شاشة، والخروج منه يسكّر
       الفيلم (closeFullscreenPlayer على fullscreenchange) فيوقف الفيديو اللي في النافذة العائمة. */
    function normalLayout() {
        const filmModal = document.getElementById('fullscreenVideoModal');
        if (filmModal && !filmModal.classList.contains('hidden')) return;
        try { if (typeof exitNativeFullscreen === 'function') exitNativeFullscreen(); } catch (err) { }
        try {
            const p = window.vjsPlayer;
            if (p && !(p.isDisposed && p.isDisposed()) && p.isFullscreen && p.isFullscreen()) p.exitFullscreen();
        } catch (err) { }
    }

    let enteringAt = 0;
    const enteringRecently = () => Date.now() - enteringAt < 2000;

    function onLeave(e) {
        const v = e.target;
        normalLayout();
        setTimeout(() => {
            // "رجوع" من النافذة الصغيرة (الفيديو لسه يمشي) = يبي يرجع للبرنامج. الإغلاق ✕ يوقف الفيديو فنخلّوه
            if (!v.isConnected || v.paused) return;
            try { if (window.electronAPI && window.electronAPI.focusWindow) window.electronAPI.focusWindow(); } catch (err) { }
        }, 200);
    }

    async function toggle() {
        const v = videoEl();
        if (!v) return;
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
                return;
            }
            if (v.disablePictureInPicture) v.disablePictureInPicture = false;
            enteringAt = Date.now();
            await v.requestPictureInPicture();
            normalLayout();
            v.addEventListener('leavepictureinpicture', onLeave, { once: true });
            try { if (window.electronAPI && window.electronAPI.minimizeWindow) setTimeout(() => window.electronAPI.minimizeWindow(), 350); } catch (err) { }
        } catch (e) {
            if (typeof showToast === 'function') showToast('تعذّر تصغير الفيديو هنا — جرّب بعد بدء التشغيل', 'info');
        }
    }

    function installButton() {
        const bar = document.querySelector('.video-js .vjs-control-bar');
        if (!bar || !supported() || bar.querySelector('.mz-pip-btn')) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'vjs-control mz-pip-btn';
        b.style.order = 9;
        b.title = 'تصغير الفيديو إلى نافذة عائمة (يمكنك استخدام برامج أخرى أثناء تشغيله)';
        b.setAttribute('aria-label', 'تصغير الفيديو إلى نافذة عائمة');
        b.innerHTML = ICON;
        b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); toggle(); };
        bar.appendChild(b);
    }

    /** إغلاق المشغل: نسكّروا النافذة الصغيرة معاه. */
    function close() {
        try { if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => { }); } catch (e) { }
    }

    return { installButton: installButton, toggle: toggle, close: close, supported: supported, enteringRecently: enteringRecently };
})();

window.MizoSpeedTest = (function () {
    let isRunning = false;
    let abortController = null;
    let currentAnimFrame = null;

    /*
     * عدّاد بإبرة ومقياس غير خطي، ومراحل الفحص، ورسم حي لتذبذب السرعة، وتوصية تجمع السرعة
     * والثبات، وسجل آخر 5 فحوصات. نفس تصميم ومنطق مشغل أندرويد (SpeedTestDialog/SpeedGaugeView).
     */
    const STOPS = [0, 5, 10, 25, 50, 100, 200];
    const QUALITY_MIN = { SD: 1.5, HD: 4, FHD: 10, '4K': 25 };
    const CX = 130, CY = 130, R = 100, START = 150, SWEEP = 240;
    const ARC_LEN = R * SWEEP * Math.PI / 180;
    const HISTORY_KEY = 'mizo_speed_history';

    let gaugeTarget = 0, gaugeShown = 0, gaugeLoop = null;
    let sparkSamples = [];

    function getEn() {
        return !!(window.MizoLang && window.MizoLang.isEnglish && window.MizoLang.isEnglish());
    }

    function polar(angleDeg, r) {
        const a = angleDeg * Math.PI / 180;
        return [CX + Math.cos(a) * r, CY + Math.sin(a) * r];
    }

    function fraction(mbps) {
        if (!(mbps > 0)) return 0;
        const n = STOPS.length - 1;
        for (let i = 0; i < n; i++) {
            if (mbps <= STOPS[i + 1]) return (i + (mbps - STOPS[i]) / (STOPS[i + 1] - STOPS[i])) / n;
        }
        return 1;
    }

    /** يرسم القوس والعلامات مرة واحدة (مسارات SVG محسوبة، لا صور). */
    function buildGauge() {
        const track = document.getElementById('gaugeTrack');
        const arc = document.getElementById('gaugeProgressArc');
        const ticks = document.getElementById('gaugeTicks');
        if (!track || !arc || !ticks || ticks.childNodes.length) return;
        const [sx, sy] = polar(START, R);
        const [ex, ey] = polar(START + SWEEP, R);
        const d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${R} ${R} 0 1 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
        track.setAttribute('d', d);
        arc.setAttribute('d', d);
        arc.style.strokeDasharray = ARC_LEN.toFixed(1);
        arc.style.strokeDashoffset = ARC_LEN.toFixed(1);
        const ns = 'http://www.w3.org/2000/svg';
        const n = STOPS.length - 1;
        for (let i = 0; i <= n * 2; i++) {
            const f = i / (n * 2);
            const ang = START + SWEEP * f;
            const major = i % 2 === 0;
            const r1 = R - 13, r2 = r1 - (major ? 10 : 6);
            const [x1, y1] = polar(ang, r1);
            const [x2, y2] = polar(ang, r2);
            const line = document.createElementNS(ns, 'line');
            line.setAttribute('x1', x1.toFixed(2)); line.setAttribute('y1', y1.toFixed(2));
            line.setAttribute('x2', x2.toFixed(2)); line.setAttribute('y2', y2.toFixed(2));
            line.setAttribute('class', 'gauge-tick ' + (major ? 'major' : 'minor'));
            line.dataset.f = String(f);
            ticks.appendChild(line);
            if (major) {
                const [lx, ly] = polar(ang, r2 - 12);
                const t = document.createElementNS(ns, 'text');
                t.setAttribute('x', lx.toFixed(2)); t.setAttribute('y', (ly + 4).toFixed(2));
                t.setAttribute('text-anchor', 'middle');
                t.setAttribute('class', 'gauge-tick-label');
                t.textContent = String(STOPS[i / 2]);
                ticks.appendChild(t);
            }
        }
        renderGauge(0);
    }

    function renderGauge(value) {
        const frac = fraction(value);
        const arc = document.getElementById('gaugeProgressArc');
        const needle = document.getElementById('gaugeNeedle');
        const valEl = document.getElementById('speedTestVal');
        if (arc) arc.style.strokeDashoffset = (ARC_LEN * (1 - frac)).toFixed(1);
        if (needle) needle.setAttribute('transform', `translate(${CX} ${CY}) rotate(${(START + SWEEP * frac).toFixed(2)})`);
        if (valEl) valEl.textContent = value.toFixed(1);
        document.querySelectorAll('#gaugeTicks .gauge-tick').forEach(t => {
            t.classList.toggle('lit', parseFloat(t.dataset.f) <= frac + 0.0001);
        });
    }

    /** الإبرة تقترب من القيمة بنعومة (مثل عدّاد حقيقي) بدل القفز بين القراءات. */
    function updateGauge(speedMbps) {
        gaugeTarget = Math.max(0, speedMbps || 0);
        if (gaugeLoop) return;
        const step = () => {
            const diff = gaugeTarget - gaugeShown;
            if (Math.abs(diff) > 0.02) {
                gaugeShown += diff * 0.14;
                renderGauge(gaugeShown);
                gaugeLoop = requestAnimationFrame(step);
            } else {
                gaugeShown = gaugeTarget;
                renderGauge(gaugeShown);
                gaugeLoop = null;
            }
        };
        gaugeLoop = requestAnimationFrame(step);
    }

    function resetGauge() {
        if (gaugeLoop) { cancelAnimationFrame(gaugeLoop); gaugeLoop = null; }
        gaugeTarget = 0; gaugeShown = 0;
        renderGauge(0);
    }

    function setPhase(id, cls) {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('active', 'done');
        if (cls) el.classList.add(cls);
    }

    function drawSpark() {
        const c = document.getElementById('speedSpark');
        if (!c || !c.getContext) return;
        const dpr = window.devicePixelRatio || 1;
        const w = c.clientWidth || 300, h = c.clientHeight || 44;
        if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
        const g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        if (sparkSamples.length < 2) return;
        const max = Math.max(1, ...sparkSamples) * 1.15;
        const stepX = w / (sparkSamples.length - 1);
        const rtl = document.documentElement.dir !== 'ltr' && !document.documentElement.classList.contains('lang-en');
        const pts = sparkSamples.map((v, i) => [rtl ? w - i * stepX : i * stepX, h - (v / max) * (h - 4)]);
        g.beginPath();
        pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(6,182,212,0.4)');
        grad.addColorStop(1, 'rgba(6,182,212,0)');
        g.save();
        g.lineTo(pts[pts.length - 1][0], h);
        g.lineTo(pts[0][0], h);
        g.closePath();
        g.fillStyle = grad;
        g.fill();
        g.restore();
        g.beginPath();
        pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
        g.strokeStyle = '#06b6d4';
        g.lineWidth = 2.2;
        g.lineJoin = 'round';
        g.stroke();
    }

    /**
     * تنزيل جارٍ أو فيديو يعمل يقاسم الفحص نفس الإنترنت فتظهر السرعة أقل من حقيقتها، والعميل يظنها
     * ضعفاً في خطه. ننبهه قبل الفحص.
     */
    function showBusyWarning(en) {
        const el = document.getElementById('speedWarning');
        if (!el) return;
        let msg = '';
        try {
            if (window.MizoDL && typeof window.MizoDL.isDownloading === 'function' && window.MizoDL.isDownloading()) {
                msg = en ? '⚠ A download is running, the result will be lower than your real speed'
                    : '⚠ يوجد تنزيل جارٍ الآن، ستظهر السرعة أقل من سرعتك الحقيقية';
            } else if (document.querySelector('#fullscreenVideoContainer video, #livePlayerWrapper video')
                && [...document.querySelectorAll('#fullscreenVideoContainer video, #livePlayerWrapper video')].some(v => !v.paused)) {
                msg = en ? '⚠ A video is playing, pause it for an accurate result'
                    : '⚠ يوجد فيديو يعمل الآن، أوقفه للحصول على نتيجة دقيقة';
            }
        } catch (e) { }
        el.textContent = msg;
        el.classList.toggle('hidden', !msg);
    }

    function paintChips(effective) {
        document.querySelectorAll('#speedQualityChips .q-chip').forEach(chip => {
            const min = QUALITY_MIN[chip.dataset.q];
            chip.classList.remove('ok', 'edge');
            if (effective === null || min === undefined) return;
            if (effective >= min) chip.classList.add('ok');
            else if (effective >= min * 0.8) chip.classList.add('edge');
        });
    }

    /** نفس معادلة مشغل أندرويد (SpeedTestDialog.stabilityScore): 0 متقطع · 1 ثابت. */
    function stabilityScore(windows, jitterMs) {
        const w = windows.length > 4 ? windows.slice(2) : windows;
        let score = 1;
        if (w.length >= 3) {
            const mean = w.reduce((a, b) => a + b, 0) / w.length;
            if (mean > 0) {
                const sd = Math.sqrt(w.reduce((a, v) => a + (v - mean) * (v - mean), 0) / w.length);
                score = Math.max(0, Math.min(1, 1 - (sd / mean - 0.25) / 0.75));
            }
        }
        if (jitterMs != null && jitterMs > 30) score -= Math.min(0.3, (jitterMs - 30) / 200);
        return Math.max(0, Math.min(1, score));
    }

    function stabilityText(s, en) {
        if (s >= 0.7) return en ? 'Test completed · Stable connection ✓' : 'اكتمل الفحص · اتصال ثابت ✓';
        if (s >= 0.4) return en ? 'Test completed · Slight fluctuation' : 'اكتمل الفحص · تذبذب خفيف في الاتصال';
        return en ? 'Test completed · Unstable connection ⚠' : 'اكتمل الفحص · الاتصال متذبذب ⚠';
    }

    function readHistory() {
        try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) { return []; }
    }

    function saveHistory(speed, ping) {
        try {
            const list = [{ t: Date.now(), s: Math.round(speed * 10) / 10, p: ping == null ? -1 : ping }].concat(readHistory()).slice(0, 5);
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
        } catch (e) { }
    }

    function showHistory(en) {
        const el = document.getElementById('speedHistory');
        if (!el) return;
        const list = readHistory();
        if (!list.length) { el.classList.add('hidden'); return; }
        const fmt = t => { const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
        // كل قراءة معزولة باتجاه LTR: خلط الأرقام والإنجليزية داخل سطر عربي كان يبعثر ترتيبها
        el.textContent = '';
        el.appendChild(document.createTextNode(en ? 'Recent tests:  ' : 'آخر الفحوصات:  '));
        list.slice(0, 3).forEach((o, i) => {
            if (i) el.appendChild(document.createTextNode('  •  '));
            const b = document.createElement('bdi');
            b.dir = 'ltr';
            b.textContent = `${Number(o.s).toFixed(1)} Mbps (${fmt(o.t)})`;
            el.appendChild(b);
        });
        el.classList.remove('hidden');
    }

    function openModal() {
        const modal = document.getElementById('speedTestModal');
        if (!modal) return;
        modal.classList.remove('hidden');
        buildGauge();
        resetUi();
        // عزل الشاشة والقائمة خلف النافذة حتى لا تتسرب أسهم الريموت إلى كروت الداشبورد
        if (typeof syncModalInertState === 'function') syncModalInertState();
        const startBtn = document.getElementById('btnSpeedStart');
        if (startBtn) startBtn.focus();
    }

    function closeModal() {
        stopTest();
        const modal = document.getElementById('speedTestModal');
        if (modal) modal.classList.add('hidden');
        // فك العزل قبل إرجاع التركيز، وإلا بقي الزر داخل منطقة inert ولم يقبل التركيز
        if (typeof syncModalInertState === 'function') syncModalInertState();
        const trigger = document.getElementById('mizoSpeedBtn');
        if (trigger) trigger.focus();
    }

    function resetUi() {
        const statusText = document.getElementById('speedStatusText');
        const statusDot = document.querySelector('.status-dot');
        const dlEl = document.getElementById('metricDownload');
        const pingEl = document.getElementById('metricPing');
        const jitterEl = document.getElementById('metricJitter');
        const recBadge = document.getElementById('recommendBadge');
        const recDesc = document.getElementById('recommendDesc');
        const startText = document.getElementById('speedStartBtnText');

        const en = getEn();
        resetGauge();
        sparkSamples = [];
        drawSpark();
        ['phasePing', 'phaseDl', 'phaseStable'].forEach(id => setPhase(id, null));
        document.querySelectorAll('#speedPhases [data-ar]').forEach(s => { s.textContent = en ? s.dataset.en : s.dataset.ar; });
        paintChips(null);
        showHistory(en);
        showBusyWarning(en);
        if (statusText) statusText.textContent = en ? 'Ready to test' : 'جاهز لبدء الفحص';
        if (statusDot) statusDot.classList.remove('testing');
        if (dlEl) dlEl.innerHTML = '-- <small>Mbps</small>';
        if (pingEl) pingEl.innerHTML = '-- <small>ms</small>';
        if (jitterEl) jitterEl.innerHTML = '-- <small>ms</small>';
        if (recBadge) { recBadge.style.color = ''; recBadge.innerHTML = '<i class="fas fa-tv"></i> <span>' + (en ? 'Awaiting test...' : 'في انتظار الفحص...') + '</span>'; }
        if (recDesc) recDesc.textContent = en ? 'Press Start Test to check your streaming capability.' : 'اضغط على زر الفحص لمعرفة جودة البث الأنسب لسرعتك الحالية.';
        if (startText) startText.textContent = en ? 'Start Test' : 'بدء الفحص';
    }

    function stopTest() {
        isRunning = false;
        if (abortController) {
            try { abortController.abort(); } catch (e) { }
            abortController = null;
        }
        if (currentAnimFrame) {
            cancelAnimationFrame(currentAnimFrame);
            currentAnimFrame = null;
        }
        const statusDot = document.querySelector('.status-dot');
        if (statusDot) statusDot.classList.remove('testing');
    }

    // نبضات صغيرة جداً فقط: أي ملف كبير هنا يُفسد قياس Ping وJitter ويهدر الباقة.
    // channel_logos.json كان مستخدماً سابقاً وحجمه 2.2 ميجابايت، فكان Jitter رقماً وهمياً.
    // نقطة قياس واحدة فقط: خلط ملف محلي (أقل من مللي) مع سيرفر بعيد (~200 مللي) في
    // نفس السلسلة يجعل Jitter رقماً وهمياً، والملف المحلي لا يقيس الإنترنت أصلاً.
    const PING_URL = 'https://speed.cloudflare.com/__down?bytes=0';

    function withCacheBuster(url, tag) {
        return url + (url.indexOf('?') === -1 ? '?' : '&') + 'nocache=' + Date.now() + '_' + tag;
    }

    async function measurePing(signal) {
        const pings = [];

        // نبضة تمهيدية مهملة: تتحمل كلفة DNS + TLS حتى لا تتضخم القياسات التالية
        try {
            await fetch(withCacheBuster(PING_URL, 'warm'), { method: 'GET', cache: 'no-store', signal: signal });
        } catch (e) {
            if (signal.aborted) throw e;
        }

        for (let i = 0; i < 8; i++) {
            if (signal.aborted) break;
            const url = withCacheBuster(PING_URL, i);
            const t0 = performance.now();
            try {
                const resp = await fetch(url, { method: 'GET', cache: 'no-store', signal: signal });
                // استهلاك الجسم ضروري لإغلاق الاتصال، والحجم هنا صفر أو بضع مئات بايت
                if (resp.body && typeof resp.body.getReader === 'function') {
                    const reader = resp.body.getReader();
                    while (true) { const r = await reader.read(); if (r.done) break; }
                } else {
                    await resp.text();
                }
                const rtt = performance.now() - t0;
                if (rtt > 0) pings.push(rtt);
            } catch (e) {
                if (signal.aborted) throw e;
            }
        }

        if (pings.length === 0) return { ping: null, jitter: null };
        // الوسيط لا الأدنى: الأدنى رقم متفائل لا يعكس الاستجابة الفعلية أثناء الاستخدام
        const sortedP = pings.slice().sort(function (x, y) { return x - y; });
        const mP = Math.floor(sortedP.length / 2);
        const minPing = sortedP.length % 2 ? sortedP[mP] : (sortedP[mP - 1] + sortedP[mP]) / 2;
        let jitter = 0;
        if (pings.length > 1) {
            // Jitter = وسيط الفروق بين النبضات المتتالية. الوسيط لا المتوسط: على خط بطيء
            // تشذّ نبضة واحدة بشدة، وقياس فعلي أعطى jitter=571ms مقابل ping=156ms بالمتوسط.
            const diffs = [];
            for (let j = 1; j < pings.length; j++) diffs.push(Math.abs(pings[j] - pings[j - 1]));
            diffs.sort(function (x, y) { return x - y; });
            const mid = Math.floor(diffs.length / 2);
            jitter = diffs.length % 2 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2;
        }
        return { ping: Math.round(minPing), jitter: Math.round(jitter) };
    }

    async function startTest() {
        if (isRunning) return;
        isRunning = true;
        resetUi();

        abortController = new AbortController();
        const signal = abortController.signal;

        const en = getEn();
        const statusText = document.getElementById('speedStatusText');
        const statusDot = document.querySelector('.status-dot');
        const pingEl = document.getElementById('metricPing');
        const jitterEl = document.getElementById('metricJitter');
        const dlEl = document.getElementById('metricDownload');
        const startBtnText = document.getElementById('speedStartBtnText');

        if (statusDot) statusDot.classList.add('testing');
        if (startBtnText) startBtnText.textContent = en ? 'Testing...' : 'جاري الفحص...';

        try {
            // 1. فحص زمن الاستجابة والتقلب (Ping & Jitter)
            setPhase('phasePing', 'active');
            if (statusText) statusText.textContent = en ? 'Measuring ping & latency...' : 'جاري فحص سرعة الاستجابة (Ping)...';
            const pingRes = await measurePing(signal);
            if (pingEl) pingEl.innerHTML = (pingRes.ping === null ? '--' : pingRes.ping) + ' <small>ms</small>';
            if (jitterEl) jitterEl.innerHTML = (pingRes.jitter === null ? '--' : pingRes.jitter) + ' <small>ms</small>';
            setPhase('phasePing', 'done');

            // 2. فحص سرعة التحميل (Download Speed)
            setPhase('phaseDl', 'active');
            if (statusText) statusText.textContent = en ? 'Testing download speed...' : 'جاري قياس سرعة التحميل...';

            // 4 اتصالات متوازية تُحمّل باستمرار (مثل Speedtest)، وتُهمل أول 1.5 ثانية (تسارع TCP)، فتُحسب
            // السرعة من الجزء المستقر فقط. اتصال واحد وملفات صغيرة متتالية كانت تُظهر أقل من الحقيقة بكثير
            // على الخطوط السريعة وعالية الاستجابة. نفس الخوارزمية في مشغل أندرويد (SpeedTestDialog).
            const STREAMS = 4, MAX_TEST_MS = 10000, MIN_TEST_MS = 5000, WARMUP_MS = 1500, SAMPLE_MS = 250;
            const MAX_TOTAL_BYTES = 200 * 1000 * 1000;
            // أجزاء 5 ميجا: سيرفر الفحص يرفض الأحجام الأكبر بـ 429 (حد استخدام)، فكان الفحص يفشل كلياً.
            // عند الرفض يُصغَّر الحجم تلقائياً (2 ثم 1 ميجا) بدل الفشل.
            const CHUNK_SIZES = [5000000, 2000000, 1000000];
            let sizeIdx = 0;
            let bytesAll = 0, firstByteAt = 0, stopAll = false, lastError = null;
            const streamCtl = [];
            async function streamLoop(tag) {
                let round = 0, failures = 0;
                while (!stopAll && !signal.aborted) {
                    const ctl = new AbortController();
                    streamCtl[tag] = ctl;
                    const onAbort = () => ctl.abort();
                    signal.addEventListener('abort', onAbort, { once: true });
                    try {
                        const chunkUrl = 'https://speed.cloudflare.com/__down?bytes=' + CHUNK_SIZES[sizeIdx];
                        const resp = await fetch(chunkUrl + '&nocache=' + Date.now() + '_' + tag + '_' + (round++), { cache: 'no-store', signal: ctl.signal });
                        if (!resp.ok || !resp.body) throw new Error('Status ' + resp.status);
                        failures = 0;
                        const reader = resp.body.getReader();
                        while (!stopAll) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            if (value) { if (!firstByteAt) firstByteAt = performance.now(); bytesAll += value.length; }
                        }
                        if (stopAll) { try { await reader.cancel(); } catch (e) { } }
                    } catch (e) {
                        if (signal.aborted || stopAll) return;
                        lastError = e;
                        failures++;
                        // رفض أو خطأ: حجم أصغر ثم إعادة المحاولة بعد مهلة قصيرة، ولا يفشل الفحص إلا بعد استنفادها
                        if (sizeIdx < CHUNK_SIZES.length - 1) sizeIdx++;
                        if (failures > 6) return;
                        await new Promise(r => setTimeout(r, 300 * failures));
                    } finally {
                        signal.removeEventListener('abort', onAbort);
                    }
                }
            }
            const loops = [];
            for (let i = 0; i < STREAMS; i++) loops.push(streamLoop(i));

            const windows = [];
            let lastSampleAt = 0, lastSampleBytes = 0, warmBytes = -1, warmAt = 0, lastSpeed = 0;
            const waitStart = performance.now();
            while (!signal.aborted) {
                await new Promise(r => setTimeout(r, SAMPLE_MS));
                const now = performance.now();
                const b = bytesAll;
                if (!firstByteAt) {
                    if (now - waitStart > 12000) break;
                    continue;
                }
                const elapsed = now - firstByteAt;
                if (!lastSampleAt) { lastSampleAt = firstByteAt; lastSampleBytes = 0; }
                const w = ((b - lastSampleBytes) * 8) / (((now - lastSampleAt) / 1000) * 1000000);
                lastSampleAt = now; lastSampleBytes = b;
                if (elapsed >= WARMUP_MS && warmBytes < 0) { warmBytes = b; warmAt = now; }
                if (warmBytes >= 0) {
                    windows.push(w);
                    lastSpeed = ((b - warmBytes) * 8) / (((now - warmAt) / 1000 + 1e-6) * 1000000);
                } else {
                    lastSpeed = (b * 8) / ((elapsed / 1000 + 1e-6) * 1000000);
                }
                sparkSamples.push(w);
                if (sparkSamples.length > 60) sparkSamples.shift();
                drawSpark();
                updateGauge(lastSpeed);
                if (elapsed >= MAX_TEST_MS || b >= MAX_TOTAL_BYTES) break;
                // إنهاء مبكر عندما تستقر السرعة (آخر 8 عينات ضمن ±8%)
                if (elapsed >= MIN_TEST_MS && windows.length >= 8) {
                    const last = windows.slice(-8);
                    const avg = last.reduce((x, y) => x + y, 0) / 8;
                    const dev = Math.max.apply(null, last.map(x => Math.abs(x - avg)));
                    if (avg > 0 && dev / avg < 0.08) break;
                }
            }
            stopAll = true;
            streamCtl.forEach(c => { try { c && c.abort(); } catch (e) { } });

            // لا بايتات = لا اتصال: خطأ صريح، لا "0.0 ميجابت" مع توصية بجودة SD
            if (bytesAll <= 0) {
                throw (lastError || new Error('no-bytes-received'));
            }
            const finalSpeed = lastSpeed;
            const stability = stabilityScore(windows, pingRes.jitter);

            updateGauge(finalSpeed);
            if (dlEl) dlEl.innerHTML = finalSpeed.toFixed(1) + ' <small>Mbps</small>';
            setPhase('phaseDl', 'done');
            setPhase('phaseStable', 'done');
            if (statusText) statusText.textContent = stabilityText(stability, en);
            if (statusDot) statusDot.classList.remove('testing');

            applyRecommendation(finalSpeed, stability, en);
            saveHistory(finalSpeed, pingRes.ping);
            showHistory(en);

        } catch (err) {
            if (!signal.aborted) {
                console.error('Speed test error:', err);
                if (statusText) statusText.textContent = en ? 'No connection' : 'لا يوجد اتصال بالإنترنت';
                if (dlEl) dlEl.innerHTML = '-- <small>Mbps</small>';
                resetGauge();
                ['phasePing', 'phaseDl', 'phaseStable'].forEach(id => setPhase(id, null));
                const badge = document.getElementById('recommendBadge');
                const desc = document.getElementById('recommendDesc');
                if (badge) {
                    badge.style.color = '#ef4444';
                    badge.innerHTML = '<i class="fas fa-plug-circle-xmark"></i> ' + (en ? 'Test failed' : 'تعذر إتمام الفحص');
                }
                if (desc) {
                    desc.textContent = en
                        ? 'Could not reach the test server. Check your internet connection or router, then try again.'
                        : 'تعذر الوصول إلى سيرفر الفحص. تأكد من اتصالك بالإنترنت أو افحص الراوتر ثم أعد المحاولة.';
                }
            }
        } finally {
            isRunning = false;
            if (startBtnText) startBtnText.textContent = en ? 'Test Again' : 'إعادة الفحص';
            if (statusDot) statusDot.classList.remove('testing');
        }
    }

    /**
     * التوصية تجمع السرعة والثبات: اتصال سريع لكنه متقطع لا يحتمل الجودة التي يوحي بها رقمه،
     * فنحسب "السرعة الفعلية للبث" = السرعة × (0.6 + 0.4 × الثبات). نفس حساب مشغل أندرويد.
     */
    function applyRecommendation(mbps, stability, isEn) {
        const badge = document.getElementById('recommendBadge');
        const desc = document.getElementById('recommendDesc');
        if (!badge || !desc) return;
        const effective = mbps * (0.6 + 0.4 * stability);
        paintChips(effective);

        if (effective >= 25) {
            badge.style.color = '#22c55e';
            badge.innerHTML = '<i class="fas fa-circle-check"></i> ' + (isEn ? '4K Ultra HD Streaming' : 'مناسب لبث 4K فائق الدقة');
            desc.textContent = isEn
                ? 'Excellent! 4K movies and live sports will play smoothly.'
                : 'سرعة ممتازة! جاهز لتشغيل الأفلام والمباريات بدقة 4K بدون تقطيع.';
        } else if (effective >= 10) {
            badge.style.color = '#38bdf8';
            badge.innerHTML = '<i class="fas fa-check-circle"></i> ' + (isEn ? 'FHD 1080p · 4K may buffer' : 'مناسب لـ FHD 1080p، أما 4K فقد يتقطع');
            desc.textContent = isEn
                ? 'Very good for FHD live matches and movies. Choose FHD if a channel offers 4K.'
                : 'ممتاز للمباريات والأفلام بجودة FHD. إن توفرت القناة بجودة 4K فاختر FHD لمشاهدة بلا تقطيع.';
        } else if (effective >= 4) {
            badge.style.color = '#eab308';
            badge.innerHTML = '<i class="fas fa-tv"></i> ' + (isEn ? 'HD 720p Recommended' : 'موصى بجودة HD 720p');
            desc.textContent = isEn
                ? 'Moderate connection. Choose HD channels for smooth playback.'
                : 'اتصال متوسط. اختر القنوات بجودة HD لضمان مشاهدة بلا توقف.';
        } else {
            badge.style.color = '#ef4444';
            badge.innerHTML = '<i class="fas fa-triangle-exclamation"></i> ' + (isEn ? 'SD Quality Recommended' : 'موصى بجودة SD العادية');
            desc.textContent = isEn
                ? 'Low speed. Use SD channels, or check your router.'
                : 'السرعة ضعيفة حالياً. اختر قنوات SD العادية، أو افحص الراوتر.';
        }
        if (stability < 0.4) {
            desc.textContent += isEn
                ? ' Your connection fluctuates; restarting the router or moving closer to it may help.'
                : ' اتصالك متذبذب: إعادة تشغيل الراوتر أو الاقتراب منه قد يحسّن الثبات.';
        }
    }

    // إغلاق النافذة بزر Escape
    window.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' || e.keyCode === 27) {
            const modal = document.getElementById('speedTestModal');
            if (modal && !modal.classList.contains('hidden')) {
                closeModal();
            }
        }
    });

    return {
        openModal: openModal,
        closeModal: closeModal,
        startTest: startTest,
        resetUi: resetUi
    };
})();



// =========================================================
// تنبيه قرب انتهاء الاشتراك + زر الإشعارات بجانب مساعد الميزو
// =========================================================
let mzExpiryCheckedAt = 0, mzExpiryCheckedUser = '';
async function mzUpdateExpiryBar() {
    const bar = document.getElementById('mzExpiryBar');
    if (!bar) return;
    // التاريخ المحفوظ قد يكون من قبل تجديد الاشتراك فيظهر "انتهى اشتراكك" خطأً: يُؤكَّد من السيرفر
    // بطلب واحد كل 30 دقيقة قبل إظهار الشريط، ويُحدَّث المحفوظ
    if (state.username && (mzExpiryCheckedUser !== state.username || Date.now() - mzExpiryCheckedAt > 30 * 60 * 1000)) {
        bar.style.display = 'none';
        const askedUser = state.username;
        mzExpiryCheckedUser = askedUser;
        mzExpiryCheckedAt = Date.now();
        try {
            const host = (state.hostUrls && state.hostUrls[0]) || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
            const pass = state.password || sessionStorage.getItem('sp_pass') || localStorage.getItem('sp_pass');
            if (!host || !pass || mzGuard.resting(host)) { mzExpiryCheckedAt = 0; return; }
            const data = await proxyFetch(`${host}/player_api.php?username=${encodeURIComponent(state.username)}&password=${encodeURIComponent(pass)}`, false);
            if (state.username !== askedUser) return;   // تبدّل الحساب أثناء الانتظار
            if (!data || !data.user_info) { mzExpiryCheckedAt = 0; return; }
            mzSaveUserInfo(data.user_info);
        } catch (e) {
            mzExpiryCheckedAt = 0; // بلا اتصال: لا يظهر شريط غير مؤكد، ويُعاد التأكد لاحقاً
            return;
        }
    }
    let exp = state.userInfo ? state.userInfo.exp_date : undefined;
    if (exp === undefined) { try { exp = (JSON.parse(localStorage.getItem('sp_user') || '{}')).exp_date; } catch (e) { } }
    const expSec = Number(exp);
    if (!state.username || !expSec || expSec <= 0) { bar.style.display = 'none'; return; }
    const msLeft = expSec * 1000 - Date.now();
    const days = Math.ceil(msLeft / 86400000);
    if (days > 7) { bar.style.display = 'none'; return; }
    const srvName = mzServerName();
    // نفس جمل شريط أندرويد (Ui.arCount)
    const text = msLeft <= 0 ? `انتهى اشتراكك في ${srvName}`
        : (days <= 1 ? `اشتراكك في ${srvName} ينتهي خلال يوم`
            : `اشتراكك في ${srvName} ينتهي بعد ${mzArCount(days, 'يوم', 'يومين', 'أيام', 'يوماً')}`);
    document.getElementById('mzExpiryText').textContent = text;
    const btn = document.getElementById('mzExpiryRenew');
    btn.onclick = () => mzOpenWhatsApp(mzRenewMessage(srvName, state.username, msLeft <= 0));
    bar.style.display = 'flex';   // مخفي أصلاً من splayer.css (#mzExpiryBar)
}

(function mzPlayerFabRow() {
    function place() {
        const ai = document.getElementById('aiFloatingTrigger');
        const bell = document.getElementById('mzNotifBtn');
        if (!ai || !bell) return false;
        let row = document.getElementById('mzPlayerFabRow');
        if (!row) {
            row = document.createElement('div');
            row.id = 'mzPlayerFabRow';
            row.className = 'mz-player-fab-row';
            ai.parentNode.insertBefore(row, ai);
        }
        if (ai.parentNode !== row) row.appendChild(ai);
        if (bell.parentNode !== row) row.appendChild(bell);
        return true;
    }
    function start() {
        let tries = 0;
        const t = setInterval(() => { if (place() || ++tries > 40) clearInterval(t); }, 250);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();


// زر «آخر قناة» في شريط أزرار القناة: يظهر بعد أول تبديل، واسم القناة التي سيعود إليها في تلميحه
function mzLastChannelNow() {
    const last = window.mzLastChannel;
    return last && last.acc === mizoAccKey('') ? last : null;
}
function mzUpdateLastChannelBtn() {
    const bar = document.querySelector('.video-js .vjs-control-bar');
    if (!bar) return;
    const last = mzLastChannelNow(), old = bar.querySelector('.mz-last-btn');
    if (old) old.remove();
    if (!last || !currentStreamInfo || currentStreamInfo.type !== 'live') return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vjs-control mz-last-btn';
    b.style.order = 9; // بعد «القناة التالية»
    b.innerHTML = '<i class="fas fa-history"></i><span class="mizo-queue-text"></span>';
    b.querySelector('span').textContent = mzL('آخر قناة', 'Last channel');
    b.title = mzL('آخر قناة: ', 'Last channel: ') + (last.name || '');
    b.setAttribute('aria-label', b.title);
    b.onclick = mzSwitchToLastChannel;
    bar.appendChild(b);
}
function mzSwitchToLastChannel() {
    const last = mzLastChannelNow();
    if (!last) { if (typeof showToast === 'function') showToast('لا توجد قناة سابقة بعد', 'info'); return; }
    playStream(last.id, 'live', last.extension, last.name, last.icon);
}


// =========================================================
// عدّاد الحلقة التالية (برنامج الكمبيوتر)
// =========================================================
let mzNextTimer = null;
function mzCancelNextCountdown() {
    clearInterval(mzNextTimer);
    mzNextTimer = null;
    const o = document.getElementById('mzNextOverlay');
    if (o) o.remove();
}
function mzOnEpisodeEnded() {
    const q = window.mizoQueue;
    if (!q || q.kind === 'live' || q.index + 1 >= q.items.length) return;
    mzCancelNextCountdown();
    const next = q.items[q.index + 1];
    const host = document.getElementById('fullscreenVideoContainer') || document.body;
    const o = document.createElement('div');
    o.id = 'mzNextOverlay';
    o.className = 'mz-next-overlay';
    o.innerHTML = '<div class="mz-next-title">الحلقة التالية</div>' +
        '<div class="mz-next-name"></div>' +
        '<div class="mz-next-actions"><button type="button" class="mz-next-play">تشغيل الآن (<b>8</b>)</button>' +
        '<button type="button" class="mz-next-cancel">إلغاء</button></div>';
    o.querySelector('.mz-next-name').textContent = next.title || '';
    host.appendChild(o);
    let left = 8; // مثل أندرويد
    const go = () => { mzCancelNextCountdown(); mizoPlayAdjacent(1); };
    o.querySelector('.mz-next-play').onclick = go;
    o.querySelector('.mz-next-cancel').onclick = mzCancelNextCountdown;
    try { o.querySelector('.mz-next-play').focus(); } catch (e) { }
    mzNextTimer = setInterval(() => {
        left--;
        const b = o.querySelector('.mz-next-play b');
        if (b) b.textContent = left;
        if (left <= 0) go();
    }, 1000);
}


// =========================================================
// مؤقت النوم (برنامج الكمبيوتر): زر القمر في شريط المشغل
// كل ضغطة: 30 د ← ساعة ← ساعة ونصف ← ساعتان ← إيقاف. يستمر عبر القنوات والحلقات.
// =========================================================
const MZ_SLEEP_STEPS = [0, 30, 60, 90, 120];
let mzSleepAt = 0, mzSleepMin = 0, mzSleepTick = null;
function mzSleepLabel(m) {
    if (mzEn()) return m === 0 ? 'Off' : (m === 60 ? '1 hour' : m === 120 ? '2 hours' : m === 90 ? '1.5 hours' : m + ' minutes');
    return m === 0 ? 'إيقاف' : (m === 60 ? 'ساعة' : m === 120 ? 'ساعتان' : m === 90 ? 'ساعة ونصف' : m + ' دقيقة');
}
function mzInstallSleepButton() {
    const bar = document.querySelector('.video-js .vjs-control-bar');
    if (!bar || bar.querySelector('.mz-sleep-btn')) { mzPaintSleepButton(); return; }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vjs-control mz-sleep-btn';
    b.style.order = 10;
    b.innerHTML = '<i class="fas fa-moon"></i><span class="mz-sleep-left"></span>';
    b.onclick = () => {
        const i = (MZ_SLEEP_STEPS.indexOf(mzSleepMin) + 1) % MZ_SLEEP_STEPS.length;
        mzSetSleep(MZ_SLEEP_STEPS[i]);
    };
    bar.appendChild(b);
    mzPaintSleepButton();
}
function mzPaintSleepButton() {
    document.querySelectorAll('.mz-sleep-btn').forEach((b) => {
        const left = mzSleepAt ? Math.max(1, Math.ceil((mzSleepAt - Date.now()) / 60000)) : 0;
        b.title = mzSleepAt ? mzL('مؤقت النوم: يتبقى ' + mzArCount(left, 'دقيقة واحدة', 'دقيقتان', 'دقائق', 'دقيقة'), 'Sleep timer: ' + left + ' min left')
            : mzL('مؤقت النوم', 'Sleep timer');
        b.classList.toggle('active', !!mzSleepAt);
        const t = b.querySelector('.mz-sleep-left');
        if (t) t.textContent = mzSleepAt ? ` ${left}د` : '';
    });
}
function mzSetSleep(m) {
    clearInterval(mzSleepTick);
    mzSleepMin = m;
    mzSleepAt = m ? Date.now() + m * 60000 : 0;
    if (typeof showToast === 'function') showToast(m ? `مؤقت النوم: سيتوقف المشغل بعد ${mzSleepLabel(m)}` : 'تم إيقاف مؤقت النوم', 'info');
    mzPaintSleepButton();
    if (!m) return;
    let warned = false;
    mzSleepTick = setInterval(() => {
        const left = mzSleepAt - Date.now();
        mzPaintSleepButton();
        if (left <= 60000 && !warned) {
            warned = true;
            if (typeof showToast === 'function') showToast('سيتوقف المشغل خلال دقيقة (مؤقت النوم)', 'warning');
        }
        if (left <= 0) {
            clearInterval(mzSleepTick);
            mzSleepAt = 0; mzSleepMin = 0;
            try { if (typeof closeFullscreenPlayer === 'function') closeFullscreenPlayer(); } catch (e) { }
            try { if (typeof closeLivePlayer === 'function') closeLivePlayer(); } catch (e) { }
            if (typeof showToast === 'function') showToast('تم إيقاف المشغل (مؤقت النوم) 🌙', 'info');
        }
    }, 15000);
}


// =========================================================
// 💬 رأيك يهمنا — ملاحظات العملاء (زر وردي بجانب زر اللغة، وزر "أبلغ عن مشكلة" في شاشة الخطأ)
// =========================================================
// الإرسال عبر دالة submitFeedback (السيرفر يحفظ ويُنبّه المدير)، وتصل لصفحة "ملاحظات العملاء"
// في الإشعارات الواردة بلوحة المدير. النصوص بالعربية والإنجليزية، والخيار يُرسل للمدير بالعربية.
// =========================================================================
// «لحظاتي»: زر ⭐ في المشغل يحفظ دقيقة من فيلم أو حلقة (مع ملاحظة اختيارية)، والقائمة ترجّع
// العميل لنفس الثانية. محفوظة على الجهاز لكل حساب (mizoAccKey)، بلا أي طلب إضافي للسيرفر.
// =========================================================================
window.MizoMoments = (function () {
    const MAX = 60;
    const MODAL_ID = 'mzMomentsModal';
    let lastTrigger = null;

    function en() { return !!(window.MizoLang && window.MizoLang.isEnglish && window.MizoLang.isEnglish()); }
    function t(ar, e) { return en() ? e : ar; }
    function esc(v) { return typeof mzEsc === 'function' ? mzEsc(v) : String(v == null ? '' : v).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
    function key() { return mizoAccKey('mz_moments'); }
    function list() {
        try {
            const l = JSON.parse(localStorage.getItem(key()) || '[]');
            return Array.isArray(l) ? l : [];
        } catch (e) { return []; }
    }
    function store(l) { try { localStorage.setItem(key(), JSON.stringify(l.slice(0, MAX))); } catch (e) { } }
    function clock(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
        const p = (n) => (n < 10 ? '0' : '') + n;
        return p(h) + ':' + p(m) + ':' + p(x);
    }
    function toast(msg) { try { if (typeof showToast === 'function') showToast(msg, 'success'); } catch (e) { } }

    /** يحفظ اللحظة الحالية. يرجع اللحظة المحفوظة أو null. */
    function add(info, posSec, note) {
        if (!info || !info.id || (info.type !== 'vod' && info.type !== 'series')) return null;
        const det = info.mediaDetails || null;
        const detInfo = (det && det.info) || {};
        const m = {
            id: 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
            type: info.type,
            sid: String(info.id),
            ext: info.extension || 'mp4',
            title: String(info.name || '').slice(0, 140),
            cover: String(info.icon || detInfo.movie_image || detInfo.cover || '').slice(0, 400),
            pos: Math.floor(posSec || 0),
            note: String(note || '').replace(/\s+/g, ' ').trim().slice(0, 80),
            at: Date.now()
        };
        const l = list();
        // نفس الحلقة ونفس الثانية تقريباً: نحدّث الموجودة بدل التكرار
        const dup = l.findIndex((x) => x.type === m.type && x.sid === m.sid && Math.abs((x.pos || 0) - m.pos) < 5);
        if (dup >= 0) l.splice(dup, 1);
        l.unshift(m);
        store(l);
        return m;
    }

    function remove(id) { store(list().filter((x) => x.id !== id)); }

    /** يشغّل اللحظة: موضع الاستكمال = ثانية اللحظة، والمشغل يكمل منها وحده. */
    function play(m) {
        if (!m || typeof playStream !== 'function') return;
        try { localStorage.setItem(mizoAccKey('sp_progress_' + m.type + '_' + m.sid), String(Math.max(0, (m.pos || 0) - 2))); } catch (e) { }
        window._mzMomentStart = Date.now();
        const q = window.mizoQueue, at = q && q.kind === 'series' ? q.items.findIndex((e) => String(e.id) === String(m.sid)) : -1;
        if (at >= 0) q.index = at; else window.mizoQueue = null;
        close(true);
        playStream(m.sid, m.type, m.ext || 'mp4', m.title, m.cover || '');
    }

    // ------------------------------------------------------------------ زر ⭐ داخل المشغل
    function attach(player, playerEl, info) {
        const btn = playerEl && playerEl.querySelector('#innerPlayerMoment');
        if (!btn) return;
        btn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            let pos = 0;
            try { pos = player.currentTime() || 0; } catch (err) { }
            if (pos < 1) { toast(t('شغّل الفيديو أولًا لتحفظ اللحظة', 'Start the video first to save a moment')); return; }
            let wasPlaying = false;
            try { wasPlaying = !player.paused(); player.pause(); } catch (err) { }
            askNote(playerEl, pos, (note) => {
                if (note !== null) {
                    const saved = add(info, pos, note);
                    if (saved) toast(t('⭐ حُفظت في لحظاتي — الدقيقة ', '⭐ Saved to My moments — ') + clock(pos));
                }
                if (wasPlaying) { try { player.play(); } catch (err) { } }
                try { btn.focus(); } catch (err) { }
            });
        };
    }

    /** نافذة صغيرة فوق الفيديو: ملاحظة اختيارية ثم حفظ (يرجع null عند الإلغاء). */
    function askNote(playerEl, pos, done) {
        const old = playerEl.querySelector('.mzmo-ask');
        if (old) old.remove();
        const box = document.createElement('div');
        box.className = 'mzmo-ask';
        box.setAttribute('dir', en() ? 'ltr' : 'rtl');
        box.innerHTML = '<div class="mzmo-ask-card" role="dialog" aria-modal="true">' +
            '<div class="mzmo-ask-t">⭐ ' + esc(t('احفظ هذه اللحظة', 'Save this moment')) + '</div>' +
            '<div class="mzmo-ask-s">' + esc(t('الدقيقة', 'At')) + ' <b dir="ltr">' + clock(pos) + '</b></div>' +
            '<input type="text" class="mzmo-ask-in" maxlength="80" placeholder="' + esc(t('ملاحظة (اختياري) — مثلًا: المشهد الذي أعجبني', 'Note (optional) — e.g. my favourite scene')) + '">' +
            '<div class="mzmo-ask-row"><button type="button" class="mzmo-btn mzmo-save">' + esc(t('حفظ', 'Save')) + '</button>' +
            '<button type="button" class="mzmo-btn mzmo-cancel">' + esc(t('إلغاء', 'Cancel')) + '</button></div></div>';
        playerEl.appendChild(box);
        const input = box.querySelector('.mzmo-ask-in');
        let finished = false;
        const finish = (val) => {
            if (finished) return;
            finished = true;
            box.remove();
            done(val);
        };
        box.addEventListener('click', (e) => {
            e.stopPropagation();
            if (e.target.closest('.mzmo-save')) finish(input.value);
            else if (e.target.closest('.mzmo-cancel') || e.target === box) finish(null);
        });
        box.addEventListener('keydown', (e) => {
            e.stopPropagation(); // أسهم ومسافة المشغل لا تشتغل وهو يكتب
            if (e.key === 'Enter' && e.target === input) { e.preventDefault(); finish(input.value); }
            else if (e.key === 'Escape' || e.keyCode === 27 || e.keyCode === 10009 || e.key === 'GoBack') { e.preventDefault(); finish(null); }
        });
        setTimeout(() => { try { input.focus(); } catch (e) { } }, 30);
    }

    // ------------------------------------------------------------------ القائمة
    function render() {
        const l = list();
        const typeLbl = (m) => m.type === 'series' ? t('📺 حلقة', '📺 Episode') : t('🎬 فيلم', '🎬 Movie');
        const items = l.length ? l.map((m) =>
            '<div class="mzmo-item">' +
            '<button type="button" class="mzmo-play" data-id="' + esc(m.id) + '">' +
            (m.cover ? '<img class="mzmo-cover" src="' + esc(m.cover) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<span class="mzmo-cover mzmo-cover-ph">⭐</span>') +
            '<span class="mzmo-info"><span class="mzmo-title">' + esc(m.title || t('بدون اسم', 'Untitled')) + '</span>' +
            '<span class="mzmo-meta">' + typeLbl(m) + ' · ' + esc(t('الدقيقة', 'at')) + ' <b dir="ltr">' + clock(m.pos) + '</b></span>' +
            (m.note ? '<span class="mzmo-note">«' + esc(m.note) + '»</span>' : '') + '</span>' +
            '<span class="mzmo-go">▶</span></button>' +
            '<button type="button" class="mzmo-del" data-del="' + esc(m.id) + '" title="' + esc(t('حذف', 'Delete')) + '" aria-label="' + esc(t('حذف', 'Delete')) + '">🗑</button>' +
            '</div>').join('') :
            '<div class="mzmo-empty">' + esc(t('لا توجد لحظات محفوظة. أثناء مشاهدة فيلم أو حلقة اضغط ⭐ أعلى المشغل، ثم عُد إليها من هنا بضغطة واحدة.', 'No saved moments yet. While watching a movie or episode, press ⭐ at the top of the player and come back to it here with one tap.')) + '</div>';
        return '<div class="mzfb-backdrop"></div>' +
            '<div class="mzfb-card mzmo-card" role="dialog" aria-modal="true" dir="' + (en() ? 'ltr' : 'rtl') + '">' +
            '<div class="mzfb-head"><span class="mzfb-head-ico mzmo-head-ico">⭐</span>' +
            '<div class="mzfb-head-txt"><div class="mzfb-title">' + esc(t('لحظاتي', 'My moments')) + '</div>' +
            '<div class="mzfb-sub">' + esc(t('المشاهد التي حفظتها — اضغط على أي منها لتعود إلى الثانية نفسها', 'Scenes you saved — tap one to jump back to the exact second')) + '</div></div>' +
            '<button type="button" class="mzfb-x" data-act="close" aria-label="' + esc(t('إغلاق', 'Close')) + '">✕</button></div>' +
            '<div class="mzfb-body"><div class="mzmo-list">' + items + '</div></div></div>';
    }

    function paint(focusSel) {
        const m = document.getElementById(MODAL_ID);
        if (!m) return;
        m.innerHTML = render();
        const f = m.querySelector(focusSel || '.mzmo-play, .mzfb-x');
        if (f) setTimeout(() => { try { f.focus(); } catch (e) { } }, 30);
    }

    function onKey(e) {
        if (!document.getElementById(MODAL_ID)) return;
        if (e.key === 'Escape' || e.keyCode === 27 || e.keyCode === 10009 || e.key === 'GoBack' || e.key === 'BrowserBack') {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    }

    function open() {
        close(true);
        lastTrigger = document.activeElement;
        const m = document.createElement('div');
        m.id = MODAL_ID;
        m.className = 'mzfb-modal';
        document.body.appendChild(m);
        m.addEventListener('click', (e) => {
            if (e.target.classList && e.target.classList.contains('mzfb-backdrop')) return close();
            const b = e.target.closest('button');
            if (!b || !m.contains(b)) return;
            if (b.getAttribute('data-act') === 'close') return close();
            const del = b.getAttribute('data-del');
            if (del) { remove(del); return paint(); }
            const id = b.getAttribute('data-id');
            if (id) play(list().find((x) => x.id === id));
        });
        document.addEventListener('keydown', onKey, true);
        paint();
        if (typeof syncModalInertState === 'function') syncModalInertState();
    }

    function close(silent) {
        const m = document.getElementById(MODAL_ID);
        document.removeEventListener('keydown', onKey, true);
        if (!m) return;
        m.remove();
        if (typeof syncModalInertState === 'function') syncModalInertState();
        if (!silent && lastTrigger && document.contains(lastTrigger)) { try { lastTrigger.focus(); } catch (e) { } }
    }

    return { open, close, attach, add, list, remove, play, count: () => list().length, isOpen: () => !!document.getElementById(MODAL_ID) };
})();

window.MizoFeedback = (function () {
    const MODAL_ID = 'mzFeedbackModal';
    const SERVERS = [['001', 'سيرفر اكس', 'X Server'], ['002', 'سيرفر نوفا', 'Nova Server'], ['003', 'سيرفر مارفل', 'Marvel Server'],
        ['004', 'سيرفر مافين', 'Maven Server'], ['005', 'سيرفر ميجا', 'Mega Server'], ['006', 'سيرفر نينجا', 'Ninja Server'], ['007', 'سيرفر MH', 'MH Server']];
    const OPENS_KEY = 'mz_fb_btn_opens';
    const WHEN = [['الآن', 'Right now'], ['اليوم', 'Today'], ['منذ أيام', 'For a few days'], ['دائماً', 'Always']];
    const CATS = [
        {
            key: 'bug', icon: '🐞', ar: 'مشكلة واجهتني', en: 'I had a problem',
            subAr: 'شيء لا يعمل كما يجب', subEn: "Something isn't working right",
            area: { ar: 'أين حدثت المشكلة؟', en: 'Where did it happen?', opts: [['البث المباشر', 'Live TV'], ['الأفلام', 'Movies'], ['المسلسلات', 'Series'], ['التحميلات', 'Downloads'], ['تسجيل الدخول', 'Login'], ['المشغل عموماً', 'The player in general']] },
            issues: { ar: 'ماذا حدث؟ (اختر ما ينطبق)', en: 'What happened? (pick all that apply)', opts: [['التشغيل يتقطع', 'Playback stutters'], ['لا يعمل نهائيًا', "Doesn't play at all"], ['صورة بدون صوت', 'Picture, no sound'], ['صوت بدون صورة', 'Sound, no picture'], ['الترجمة لا تظهر', 'Subtitles missing'], ['بطء في فتح الصفحات', 'Pages load slowly'], ['البرنامج يغلق وحده', 'App closes by itself'], ['البحث لا يجد شيئاً', 'Search finds nothing'], ['شيء آخر', 'Something else']] },
            when: true, diag: true, server: true,
            phAr: 'اشرح لنا ماذا حدث بالضبط… مثال: عند فتح قناة beIN 1 تتوقف الصورة بعد دقيقة',
            phEn: 'Tell us exactly what happened… e.g. beIN 1 freezes after a minute'
        },
        {
            key: 'stream', icon: '📡', ar: 'مشكلة في السيرفر أو البث', en: 'Server or stream issue',
            subAr: 'قناة أو فيلم أو حلقة لا تعمل', subEn: "A channel, movie or episode won't work",
            ctype: { ar: 'ما نوعه؟', en: 'What is it?', opts: [['live', 'قناة مباشرة', 'Live channel'], ['movie', 'فيلم', 'Movie'], ['series', 'مسلسل', 'Series']] },
            name: { ar: 'الاسم', en: 'Name', phAr: 'اسم القناة أو الفيلم أو المسلسل', phEn: 'Channel, movie or series name' },
            issues: { ar: 'ما المشكلة؟', en: "What's wrong?", opts: [['لا تفتح', "Won't open"], ['السيرفر يرفض شبكتي', 'The server refuses my network'], ['تقطيع مستمر', 'Keeps buffering'], ['جودة ضعيفة', 'Poor quality'], ['الصوت متأخر عن الصورة', 'Audio out of sync'], ['بدون صوت', 'No sound'], ['ترجمة خاطئة', 'Wrong subtitles'], ['حلقة ناقصة أو خطأ', 'Missing or wrong episode']] },
            when: true, diag: true, server: true,
            phAr: 'أي تفاصيل إضافية… مثال: المشكلة تحدث في المساء فقط',
            phEn: 'Any extra details… e.g. it only happens in the evening'
        },
        {
            key: 'request', icon: '🎬', ar: 'أطلب فيلماً أو مسلسلاً أو قناة', en: 'Request a movie, series or channel',
            subAr: 'شيء تريد أن نضيفه', subEn: "Something you'd like us to add",
            ctype: { ar: 'ماذا تطلب؟', en: 'What are you requesting?', opts: [['movie', 'فيلم', 'Movie'], ['series', 'مسلسل', 'Series'], ['live', 'قناة', 'Channel'], ['league', 'دوري أو بطولة', 'League / tournament']] },
            name: { ar: 'الاسم', en: 'Name', phAr: 'مثال: Interstellar أو مسلسل الحشاشين', phEn: 'e.g. Interstellar', required: true, year: true },
            issues: { ar: 'تفضيلات (اختياري)', en: 'Preferences (optional)', opts: [['مترجم عربي', 'Arabic subtitles'], ['مدبلج عربي', 'Arabic dub'], ['جودة 4K', '4K quality'], ['كل المواسم', 'All seasons']] },
            server: true,
            phAr: 'ملاحظة إضافية (اختياري)…', phEn: 'Anything else? (optional)…'
        },
        {
            key: 'improve', icon: '✨', ar: 'تحسين في المشغل', en: 'Improve the player',
            subAr: 'شيء يمكن أن يكون أفضل', subEn: 'Something that could be better',
            issues: { ar: 'ماذا نحسّن؟', en: 'What should we improve?', opts: [['التصميم والألوان', 'Design & colors'], ['سرعة البرنامج', 'App speed'], ['البحث', 'Search'], ['الترجمة', 'Subtitles'], ['التحكم بالريموت', 'Remote control'], ['قائمة القنوات', 'Channel list'], ['صفحات الأفلام والمسلسلات', 'Movie & series pages'], ['التحميلات', 'Downloads'], ['الإشعارات', 'Notifications']] },
            phAr: 'ما الذي تريد أن نحسّنه؟ مثال: أتمنى إضافة قائمة مفضلة للقنوات',
            phEn: 'What would you like improved? e.g. a favourites list for channels'
        },
        {
            key: 'idea', icon: '💡', ar: 'فكرة جديدة', en: 'A new idea',
            subAr: 'كل الأفكار مرحّب بها', subEn: 'All ideas are welcome',
            issues: { ar: 'أفكار سريعة (اختياري)', en: 'Quick ideas (optional)', opts: [['قائمة المفضلة', 'Favourites list'], ['ملف لكل فرد في العائلة', 'Family profiles'], ['تذكير بالمباريات', 'Match reminders'], ['وضع الأطفال', 'Kids mode'], ['متابعة المشاهدة على أكثر من جهاز', 'Continue watching across devices']] },
            phAr: 'اكتب فكرتك بحرية… مثال: إضافة ملف خاص لكل فرد في العائلة',
            phEn: 'Write your idea freely… e.g. a separate profile for each family member'
        },
        {
            key: 'rating', icon: '⭐', ar: 'تقييمي للمشغل', en: 'Rate the player',
            subAr: 'رأيك بالنجوم', subEn: 'Your opinion in stars',
            stars: true,
            liked: { ar: 'ما الذي أعجبك؟', en: 'What did you like?', opts: [['سهولة الاستخدام', 'Easy to use'], ['سرعة التشغيل', 'Fast playback'], ['كثرة المحتوى', 'Lots of content'], ['جودة الصورة', 'Picture quality'], ['التصميم', 'Design'], ['مساعد الميزو', 'ALmEz0 assistant'], ['جدول المباريات', 'Match schedule']] },
            disliked: { ar: 'ما الذي لم يعجبك؟', en: "What didn't you like?", opts: [['التقطيع', 'Buffering'], ['البطء', 'Slowness'], ['صعوبة البحث', 'Hard to search'], ['نقص المحتوى', 'Missing content'], ['كثرة الإشعارات', 'Too many notifications'], ['التصميم', 'Design']] },
            phAr: 'كلمة أخيرة لنا؟ (اختياري)', phEn: 'Any last words? (optional)'
        }
    ];

    let st = null;
    let lastTrigger = null;
    // مسودة لكل نوع: زر الرجوع (خصوصاً بالريموت) أو الإغلاق بالخطأ كان يمحو كل ما كتبه العميل.
    // تبقى 30 دقيقة في ذاكرة الصفحة، وتُمسح بعد الإرسال الناجح.
    const drafts = {};
    const DRAFT_MS = 30 * 60 * 1000;

    function en() { return !!(window.MizoLang && window.MizoLang.isEnglish && window.MizoLang.isEnglish()); }
    function t(ar, e) { return en() ? e : ar; }
    function esc(v) { return typeof mzEsc === 'function' ? mzEsc(v) : String(v == null ? '' : v).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
    function cat(key) { return CATS.find((c) => c.key === key) || null; }

    /** السيرفر النشط: كوده، أو اسمه المحفوظ إن كان بلا كود معروف */
    function activeServer() {
        let code = '', name = '';
        try {
            if (state && state.username) code = String(state.serverCode || '');
            name = (JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}')).name || '';
        } catch (e) { }
        const known = SERVERS.find((s) => s[0] === code) || SERVERS.find((s) => s[1] === name);
        return known || (name ? ['', name, name] : null);
    }

    /** سيرفرات العميل من حساباته المحفوظة بلا تكرار، والنشط أولاً */
    function myServers() {
        const out = [];
        const add = (s) => { if (s && !out.some((x) => x[1] === s[1])) out.push(s); };
        add(activeServer());
        try { getSavedAccounts().forEach((a) => add(SERVERS.find((s) => s[0] === String((a && a.serverCode) || '')))); } catch (e) { }
        return out;
    }

    /** السيرفر الذي يخص الرسالة: ما اختاره العميل، وإلا النشط. يُرسل مع كل رسالة بأي نوع (طلب المالك 2026-12-25) */
    function serverFor(code) {
        const s = (code && SERVERS.find((x) => x[0] === code)) || activeServer();
        return s ? { server: s[1], serverCode: s[0] } : {};
    }

    function serverSection() {
        const mine = myServers();
        if (mine.length === 1) {
            return section(t('سيرفرك', 'Your server'), '<div class="mzfb-srv">📡 <b>' + esc(t(mine[0][1], mine[0][2])) + '</b></div>');
        }
        // أكثر من سيرفر: النشط محدد وله أن يغيّره. بلا حساب محفوظ: يختار من السبعة
        return section(t('على أي سيرفر؟', 'On which server?') + (mine.length ? '' : ' *'), chipsHtml('server', mine.length ? mine : SERVERS, false));
    }

    function diag() {
        const d = {};
        try {
            const isApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
            const isWin = !!(window.electronAPI || /Electron/i.test(navigator.userAgent));
            d.platform = isWin ? 'windows' : (isApp ? 'android-web' : 'web');
            d.app = (window.electronAPI && window.electronAPI.appVersion) || window.MZ_APP_VERSION || '';
            const ua = navigator.userAgent || '';
            d.os = /Windows NT 10/.test(ua) ? 'Windows 10/11' : /Windows/.test(ua) ? 'Windows' : /Android ([\d.]+)/.test(ua) ? 'Android ' + RegExp.$1 : /Mac OS X/.test(ua) ? 'macOS' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
            d.device = (/Edg\//.test(ua) ? 'Edge' : /Chrome\/(\d+)/.test(ua) ? 'Chrome ' + RegExp.$1 : /Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'Browser') + (isWin ? ' (ALmEz0 PC)' : '');
            d.screen = window.innerWidth + 'x' + window.innerHeight;
            d.lang = en() ? 'en' : 'ar';
            if (navigator.connection && navigator.connection.effectiveType) d.net = navigator.connection.effectiveType;
            if (typeof state !== 'undefined' && state && state.username) d.username = state.username;
            if (typeof currentStreamInfo !== 'undefined' && currentStreamInfo && currentStreamInfo.name) {
                d.lastContent = (currentStreamInfo.type || '') + ': ' + currentStreamInfo.name;
            } else if (window.mzLastChannel && window.mzLastChannel.name) {
                d.lastContent = 'live: ' + window.mzLastChannel.name;
            }
            const sp = JSON.parse(localStorage.getItem('mizo_speed_history') || '[]')[0];
            if (sp && sp.s != null) d.speed = sp.s + ' Mbps' + (sp.p >= 0 ? ' / ping ' + sp.p + 'ms' : '') + ' (' + Math.round((Date.now() - sp.t) / 3600000) + 'h ago)';
        } catch (e) { }
        return d;
    }

    // ------------------------------------------------------------------ البناء
    function chipsHtml(group, opts, multi) {
        return '<div class="mzfb-chips" data-group="' + group + '" data-multi="' + (multi ? 1 : 0) + '">' +
            opts.map((o, i) => {
                const ar = o.length === 3 ? o[1] : o[0];
                const e = o.length === 3 ? o[2] : o[1];
                const val = o.length === 3 ? o[0] : o[0];
                return '<button type="button" class="mzfb-chip" data-i="' + i + '" data-val="' + esc(val) + '" data-ar="' + esc(ar) + '">' + esc(t(ar, e)) + '</button>';
            }).join('') + '</div>';
    }

    function section(label, inner) {
        return '<div class="mzfb-sec"><div class="mzfb-label">' + esc(label) + '</div>' + inner + '</div>';
    }

    function shell(body) {
        return '<div class="mzfb-backdrop"></div>' +
            '<div class="mzfb-card" role="dialog" aria-modal="true" dir="' + (en() ? 'ltr' : 'rtl') + '">' +
            '<div class="mzfb-head"><span class="mzfb-head-ico">' + ICON + '</span>' +
            '<div class="mzfb-head-txt"><div class="mzfb-title">' + esc(t('رأيك يهمنا', 'We value your opinion')) + '</div>' +
            '<div class="mzfb-sub">' + esc(t('ساعدنا على تطوير مشغل الميزو — كل رسالة تصل إلى الإدارة مباشرة', 'Help us improve the ALmEz0 player — every message reaches the team directly')) + '</div></div>' +
            '<button type="button" class="mzfb-x" data-act="close" aria-label="' + esc(t('إغلاق', 'Close')) + '">✕</button></div>' +
            '<div class="mzfb-body">' + body + '</div></div>';
    }

    function renderPick() {
        return shell('<div class="mzfb-q">' + esc(t('ماذا تريد أن تخبرنا؟', 'What would you like to tell us?')) + '</div>' +
            '<div class="mzfb-cats">' + CATS.map((c) =>
                '<button type="button" class="mzfb-cat mzfb-cat-' + c.key + '" data-cat="' + c.key + '">' +
                '<span class="mzfb-cat-ico">' + c.icon + '</span>' +
                '<span class="mzfb-cat-t">' + esc(t(c.ar, c.en)) + '</span>' +
                '<span class="mzfb-cat-s">' + esc(t(c.subAr, c.subEn)) + '</span></button>').join('') +
            '</div>' +
            '<button type="button" class="mzfb-mine-btn" data-act="mine">📋 ' + esc(t('طلباتي وردود الإدارة', 'My requests & replies')) + '</button>');
    }

    // ------------------------------------------------------------------ «طلباتي»
    const MINE_STATUS = {
        new: ['📨', 'وصلت للإدارة', 'Received'],
        progress: ['🔧', 'قيد المتابعة', 'In progress'],
        done: ['✅', 'تمت', 'Done'],
        archived: ['📁', 'مغلقة', 'Closed']
    };
    const MINE_ICON = { bug: '🐞', stream: '📡', request: '🎬', improve: '✨', idea: '💡', rating: '⭐' };

    function mineDate(ms) {
        if (!ms) return '';
        try {
            return new Date(ms).toLocaleDateString(en() ? 'en-GB' : 'ar-LY', { day: 'numeric', month: 'numeric', year: 'numeric' }) + ' ' + mzClock12(ms);
        } catch (e) { return ''; }
    }

    function renderMine(view) {
        let h = '<div class="mzfb-crumb"><button type="button" class="mzfb-back" data-act="back">' + esc(t('→ رجوع', '← Back')) + '</button>' +
            '<span class="mzfb-crumb-t">📋 ' + esc(t('طلباتي', 'My requests')) + '</span></div>';
        if (view.loading) {
            h += '<div class="mzfb-mine-empty">' + esc(t('جاري جلب طلباتك…', 'Loading your requests…')) + '</div>';
        } else if (view.error) {
            h += '<div class="mzfb-err" style="display:block">' + esc(view.error) + '</div>' +
                '<button type="button" class="mzfb-send" data-act="mine">' + esc(t('حاول مرة أخرى', 'Try again')) + '</button>';
        } else if (!view.items.length) {
            h += '<div class="mzfb-mine-empty">' + esc(t('لا توجد لديك طلبات حتى الآن. أي رسالة ترسلها من «رأيك يهمنا» تظهر هنا مع رد الإدارة.', "You have no requests yet. Anything you send from \"Your feedback\" shows up here with the team's reply.")) + '</div>';
        } else {
            h += '<div class="mzfb-mine-list">' + view.items.map((it) => {
                const stx = MINE_STATUS[it.status] || MINE_STATUS.new;
                const cc = cat(it.category);
                const label = cc ? t(cc.ar, cc.en) : String(it.categoryLabel || '').replace(/^\S+\s/, '');
                const replies = (it.replies || []).map((r) =>
                    '<div class="mzfb-mine-reply"><div class="mzfb-mine-reply-h">💬 ' + esc(t('رد الإدارة', 'Team reply')) +
                    (r.at ? ' · ' + esc(mineDate(r.at)) : '') + '</div><div class="mzfb-mine-reply-t">' + esc(r.text) + '</div></div>').join('');
                return '<div class="mzfb-mine-item" tabindex="0">' +
                    '<div class="mzfb-mine-top"><span class="mzfb-mine-cat">' + (MINE_ICON[it.category] || '💬') + ' ' + esc(label) + '</span>' +
                    '<span class="mzfb-mine-st mzfb-mine-st-' + esc(it.status) + '">' + stx[0] + ' ' + esc(t(stx[1], stx[2])) + '</span></div>' +
                    (it.summary ? '<div class="mzfb-mine-sum">' + esc(it.summary) + '</div>' : '') +
                    '<div class="mzfb-mine-date">' + esc(mineDate(it.createdAt)) + '</div>' +
                    (replies || (it.status === 'new' || it.status === 'progress'
                        ? '<div class="mzfb-mine-wait">' + esc(t('عندما ترد الإدارة يصلك إشعار ويظهر الرد هنا.', "When the team replies you'll get a notification and see it here.")) + '</div>' : '')) +
                    '</div>';
            }).join('') + '</div>';
        }
        return shell(h);
    }

    async function showMine() {
        if (!st) return;
        saveDraft();
        st.cat = null;
        st.mine = true;
        const user = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null;
        if (!user) {
            return paint(renderMine({ items: [], error: t('سجّل الدخول بحسابك في الموقع لتشاهد طلباتك وردود الإدارة.', 'Sign in to your site account to see your requests and replies.') }), '.mzfb-back');
        }
        if (typeof functions === 'undefined' || !functions) {
            return paint(renderMine({ items: [], error: t('تعذّر الاتصال، تحقق من الإنترنت', 'Connection failed, check your internet') }), '.mzfb-send');
        }
        const token = st.mineToken = Date.now();
        paint(renderMine({ loading: true, items: [] }), '.mzfb-back');
        let view;
        try {
            const res = await functions.httpsCallable('myFeedback')({});
            view = { items: ((res && res.data && res.data.items) || []) };
        } catch (e) {
            const msg = (e && e.code && /resource-exhausted|unauthenticated/.test(e.code) && e.message) ? e.message : t('تعذّر جلب طلباتك، تحقق من الإنترنت وحاول مجدداً', "Couldn't load your requests, check your internet and try again");
            view = { items: [], error: msg };
        }
        // العميل رجع أو قفل أثناء الانتظار: ما نرسموش فوق شاشة ثانية
        if (!st || !st.mine || st.mineToken !== token || !document.getElementById(MODAL_ID)) return;
        paint(renderMine(view), view.error ? '.mzfb-send' : '.mzfb-mine-item, .mzfb-back');
    }

    function renderForm(c) {
        let h = '<div class="mzfb-crumb"><button type="button" class="mzfb-back" data-act="back">' + esc(t('→ رجوع', '← Back')) + '</button>' +
            '<span class="mzfb-crumb-t">' + c.icon + ' ' + esc(t(c.ar, c.en)) + '</span></div>';
        if (c.stars) {
            h += section(t('كم نجمة تعطي مشغل الميزو؟', 'How many stars for the ALmEz0 player?'),
                '<div class="mzfb-stars">' + [1, 2, 3, 4, 5].map((n) => '<button type="button" class="mzfb-star" data-star="' + n + '" aria-label="' + n + '">★</button>').join('') +
                '<span class="mzfb-star-txt"></span></div>');
        }
        if (c.ctype) h += section(t(c.ctype.ar, c.ctype.en), chipsHtml('ctype', c.ctype.opts, false));
        if (c.name) {
            h += section(t(c.name.ar, c.name.en) + (c.name.required ? ' *' : ''),
                '<div class="mzfb-row"><input type="text" class="mzfb-input" id="mzfbName" maxlength="120" placeholder="' + esc(t(c.name.phAr, c.name.phEn)) + '">' +
                (c.name.year ? '<input type="text" inputmode="numeric" class="mzfb-input mzfb-year" id="mzfbYear" maxlength="4" placeholder="' + esc(t('السنة', 'Year')) + '">' : '') + '</div>');
        }
        if (c.server) h += serverSection();
        if (c.area) h += section(t(c.area.ar, c.area.en), chipsHtml('area', c.area.opts, false));
        if (c.issues) h += section(t(c.issues.ar, c.issues.en), chipsHtml('issues', c.issues.opts, true));
        if (c.liked) h += section(t(c.liked.ar, c.liked.en), chipsHtml('liked', c.liked.opts, true));
        if (c.disliked) h += section(t(c.disliked.ar, c.disliked.en), chipsHtml('disliked', c.disliked.opts, true));
        if (c.when) h += section(t('متى؟', 'When?'), chipsHtml('when', WHEN, false));
        h += section(t('رسالتك', 'Your message'), '<textarea class="mzfb-text" id="mzfbText" maxlength="1500" rows="4" placeholder="' + esc(t(c.phAr, c.phEn)) + '"></textarea>' +
            '<div class="mzfb-count" aria-hidden="true">\u20660 / 1500\u2069</div>');
        h += '<label class="mzfb-check"><input type="checkbox" id="mzfbContact"> <span>' + esc(t('أريد أن يتواصل معي فريق الدعم', 'I want the support team to contact me')) + '</span></label>';
        if (c.diag) {
            h += '<label class="mzfb-check"><input type="checkbox" id="mzfbDiag" checked> <span>' + esc(t('أرفق معلومات جهازي تلقائياً (نوع الجهاز، آخر ما شاهدته، آخر قياس سرعة) — تساعدنا على حل المشكلة أسرع', 'Attach my device info automatically (device model, last watched, last speed test) — helps us fix it faster')) + '</span></label>';
        }
        h += '<div class="mzfb-err" id="mzfbErr"></div>' +
            '<button type="button" class="mzfb-send" data-act="send"><span>' + esc(t('إرسال', 'Send')) + '</span>' + t('', ' ➤') + '</button>' +
            '<div class="mzfb-foot">' + esc(t('يصل مع رسالتك اسم سيرفرك ونسخة البرنامج.', 'Your server name and app version are sent with your message.')) + '</div>';
        return shell(h);
    }

    function renderDone(canReply) {
        return shell('<div class="mzfb-done"><div class="mzfb-done-ico">💚</div>' +
            '<div class="mzfb-done-t">' + esc(t('شكراً لك! وصلت رسالتك', 'Thank you! Your message was sent')) + '</div>' +
            '<div class="mzfb-done-s">' + esc(canReply
                ? t('ستقرأها الإدارة قريباً، وسيصلك إشعار عندما نرد عليك.', "The team will read it soon, and you'll get a notification when we reply.")
                : t('ستقرأها الإدارة قريباً. سجّل الدخول بحسابك في الموقع ليصلك ردّنا كإشعار.', 'The team will read it soon. Sign in to your site account to get our reply as a notification.')) + '</div>' +
            '<button type="button" class="mzfb-send" data-act="close">' + esc(t('تم', 'Done')) + '</button></div>');
    }

    // ------------------------------------------------------------------ التفاعل
    function paint(html, focusSel) {
        const m = document.getElementById(MODAL_ID);
        if (!m) return;
        m.innerHTML = html;
        const f = m.querySelector(focusSel || '.mzfb-cat, .mzfb-chip, .mzfb-star, .mzfb-input, .mzfb-send');
        if (f) setTimeout(() => { try { f.focus(); } catch (e) { } }, 30);
    }

    /** يحفظ ما في النموذج الحالي كمسودة لنوعه (إن كان فيه شيء). */
    function saveDraft() {
        const m = document.getElementById(MODAL_ID);
        if (!m || !st || !st.cat || st.sent) return;
        const d = { chips: {}, rating: st.rating || 0, at: Date.now() };
        m.querySelectorAll('.mzfb-chips').forEach((box) => {
            const on = Array.from(box.querySelectorAll('.mzfb-chip.on')).map((b) => b.getAttribute('data-val'));
            if (on.length) d.chips[box.getAttribute('data-group')] = on;
        });
        const v = (sel) => { const el = m.querySelector(sel); return el ? el.value : ''; };
        d.name = v('#mzfbName'); d.year = v('#mzfbYear'); d.text = v('#mzfbText');
        const ck = (sel) => { const el = m.querySelector(sel); return el ? el.checked : null; };
        d.contact = ck('#mzfbContact'); d.diag = ck('#mzfbDiag');
        // السيرفر محدد مسبقاً: وحده لا يُعدّ كتابة
        const empty = !Object.keys(d.chips).some((g) => g !== 'server') && !d.rating && !d.name.trim() && !d.year.trim() && !d.text.trim() && !d.contact;
        if (empty) delete drafts[st.cat]; else drafts[st.cat] = d;
    }

    function restoreDraft(m, key) {
        const d = drafts[key];
        if (!d || Date.now() - d.at > DRAFT_MS) { delete drafts[key]; return; }
        if (d.chips.server) m.querySelectorAll('.mzfb-chips[data-group="server"] .mzfb-chip.on').forEach((b) => b.classList.remove('on'));
        Object.keys(d.chips).forEach((g) => d.chips[g].forEach((val) => {
            const chip = Array.from(m.querySelectorAll('.mzfb-chips[data-group="' + g + '"] .mzfb-chip')).find((b) => b.getAttribute('data-val') === val);
            if (chip) chip.classList.add('on');
        }));
        if (d.rating) setStars(d.rating);
        const set = (sel, val) => { const el = m.querySelector(sel); if (el && val) el.value = val; };
        set('#mzfbName', d.name); set('#mzfbYear', d.year); set('#mzfbText', d.text);
        const ck = (sel, val) => { const el = m.querySelector(sel); if (el && val !== null && val !== undefined) el.checked = val; };
        ck('#mzfbContact', d.contact); ck('#mzfbDiag', d.diag);
        updateCount(m);
    }

    function updateCount(m) {
        const tx = m && m.querySelector('#mzfbText');
        const cn = m && m.querySelector('.mzfb-count');
        if (tx && cn) {
            cn.textContent = '\u2066' + tx.value.length + ' / 1500\u2069';   // معزول اتجاهه: يبقى "120 / 1500" في الواجهة العربية
            cn.classList.toggle('near', tx.value.length > 1350);
        }
    }

    function showForm(key, prefill) {
        const c = cat(key);
        if (!c) return;
        st.cat = key;
        st.rating = 0;
        paint(renderForm(c));
        const m = document.getElementById(MODAL_ID);
        // أكثر من سيرفر محفوظ: النشط (الأول) محدد
        const srvChip = m && myServers().length ? m.querySelector('.mzfb-chips[data-group="server"] .mzfb-chip') : null;
        if (srvChip) srvChip.classList.add('on');
        if (m && !prefill) restoreDraft(m, key);
        if (prefill && m) {
            if (prefill.contentType) {
                const chip = m.querySelector('.mzfb-chips[data-group="ctype"] .mzfb-chip[data-val="' + prefill.contentType + '"]');
                if (chip) chip.classList.add('on');
            }
            const nm = m.querySelector('#mzfbName');
            if (nm && prefill.contentName) nm.value = String(prefill.contentName).slice(0, 120);
            if (prefill.issue) {
                const chip = Array.from(m.querySelectorAll('.mzfb-chips[data-group="issues"] .mzfb-chip')).find((b) => b.getAttribute('data-ar') === prefill.issue);
                if (chip) chip.classList.add('on');
            }
            const now = m.querySelector('.mzfb-chips[data-group="when"] .mzfb-chip');
            if (now && prefill.contentName) now.classList.add('on');
            const tx = m.querySelector('#mzfbText');
            if (tx && prefill.note && !tx.value) tx.value = String(prefill.note).slice(0, 200);
            if (tx) setTimeout(() => { try { tx.focus(); } catch (e) { } }, 60);
        }
    }

    function setStars(n) {
        st.rating = n;
        const m = document.getElementById(MODAL_ID);
        if (!m) return;
        m.querySelectorAll('.mzfb-star').forEach((b) => b.classList.toggle('on', Number(b.getAttribute('data-star')) <= n));
        const lbl = m.querySelector('.mzfb-star-txt');
        const words = [['', ''], ['سيئ 😞', 'Bad 😞'], ['مقبول 😐', 'Okay 😐'], ['جيد 🙂', 'Good 🙂'], ['ممتاز 😃', 'Great 😃'], ['رائع جداً 🤩', 'Amazing 🤩']];
        if (lbl) lbl.textContent = t(words[n][0], words[n][1]);
    }

    function picked(m, group) {
        return Array.from(m.querySelectorAll('.mzfb-chips[data-group="' + group + '"] .mzfb-chip.on')).map((b) => ({ val: b.getAttribute('data-val'), ar: b.getAttribute('data-ar') }));
    }

    async function send(btn) {
        const m = document.getElementById(MODAL_ID);
        const c = cat(st.cat);
        if (!m || !c || st.sending) return;
        const err = m.querySelector('#mzfbErr');
        const fail = (msg) => { if (err) { err.textContent = msg; err.style.display = 'block'; } };
        const ctype = picked(m, 'ctype')[0];
        const area = picked(m, 'area')[0];
        const when = picked(m, 'when')[0];
        const srv = picked(m, 'server')[0];
        const nameEl = m.querySelector('#mzfbName');
        const yearEl = m.querySelector('#mzfbYear');
        const textEl = m.querySelector('#mzfbText');
        const diagEl = m.querySelector('#mzfbDiag');
        const payload = {
            category: c.key,
            area: area ? area.ar : '',
            issues: picked(m, 'issues').map((x) => x.ar),
            when: when ? when.ar : '',
            contentType: ctype ? ctype.val : '',
            contentName: nameEl ? nameEl.value.trim() : '',
            contentYear: yearEl ? yearEl.value.replace(/\D/g, '').slice(0, 4) : '',
            rating: st.rating || 0,
            liked: picked(m, 'liked').map((x) => x.ar),
            disliked: picked(m, 'disliked').map((x) => x.ar),
            text: textEl ? textEl.value.trim() : '',
            wantsContact: !!(m.querySelector('#mzfbContact') || {}).checked,
            diag: Object.assign((!diagEl || diagEl.checked) ? diag() : { app: diag().app, platform: diag().platform }, serverFor(srv ? srv.val : ''))
        };
        if (c.stars && !payload.rating) return fail(t('اختر عدد النجوم أولاً ⭐', 'Pick a star rating first ⭐'));
        if (c.name && c.name.required && !payload.contentName) { if (nameEl) nameEl.focus(); return fail(t('اكتب اسم ما تريد طلبه', 'Type the name of what you want')); }
        if (c.server && !payload.diag.server) {
            const first = m.querySelector('.mzfb-chips[data-group="server"] .mzfb-chip');
            if (first) first.focus();
            return fail(t('اختر سيرفرك أولاً', 'Pick your server first'));
        }
        const meaningful = payload.text.length >= 3 || payload.issues.length || payload.rating || payload.contentName || payload.liked.length || payload.disliked.length;
        if (!meaningful) { if (textEl) textEl.focus(); return fail(t('اختر خياراً أو اكتب رسالتك أولاً', 'Pick an option or write your message first')); }
        if (typeof functions === 'undefined' || !functions) return fail(t('تعذّر الاتصال، تحقق من الإنترنت', 'Connection failed, check your internet'));
        const mine = st; // أُغلقت النافذة وفُتحت من جديد أثناء الإرسال: الرد يخص هذه، لا الجديدة
        mine.sending = true;
        if (btn) { btn.disabled = true; btn.innerHTML = '<span>' + esc(t('جاري الإرسال…', 'Sending…')) + '</span>'; }
        try {
            const res = await functions.httpsCallable('submitFeedback')(payload);
            const r = (res && res.data) || {};
            delete drafts[c.key];
            mine.sent = true;
            if (st !== mine) { showToast(t('وصلت رسالتك، شكراً لك', 'Your message was sent, thank you'), 'success'); return; }
            paint(renderDone(!!r.canReply), '.mzfb-send');
        } catch (e) {
            if (st !== mine) { showToast(t('تعذّر إرسال رسالتك، تحقق من الإنترنت وحاول مجدداً', "Your message couldn't be sent, check your internet and try again"), 'error'); return; }
            const msg = (e && e.code && /resource-exhausted|invalid-argument/.test(e.code) && e.message) ? e.message : t('تعذّر الإرسال، تحقق من الإنترنت وحاول مجدداً', "Couldn't send, check your internet and try again");
            fail(msg);
            if (btn) { btn.disabled = false; btn.innerHTML = '<span>' + esc(t('إرسال', 'Send')) + '</span>' + t('', ' ➤'); }
        } finally {
            mine.sending = false;
        }
    }

    function onClick(e) {
        const m = document.getElementById(MODAL_ID);
        if (!m) return;
        if (e.target.classList && e.target.classList.contains('mzfb-backdrop')) return close();
        const b = e.target.closest('button');
        if (!b || !m.contains(b)) return;
        const act = b.getAttribute('data-act');
        if (act === 'close') return close();
        if (act === 'back') { saveDraft(); st.cat = null; st.mine = false; st.direct = false; return paint(renderPick()); }
        if (act === 'mine') return showMine();
        if (act === 'send') return send(b);
        if (b.hasAttribute('data-cat')) return showForm(b.getAttribute('data-cat'));
        if (b.hasAttribute('data-star')) return setStars(Number(b.getAttribute('data-star')));
        if (b.classList.contains('mzfb-chip')) {
            const box = b.parentNode;
            const multi = box.getAttribute('data-multi') === '1';
            if (!multi) box.querySelectorAll('.mzfb-chip.on').forEach((x) => { if (x !== b) x.classList.remove('on'); });
            b.classList.toggle('on');
            const err = m.querySelector('#mzfbErr');
            if (err) err.style.display = 'none';
        }
    }

    function onKey(e) {
        if (!document.getElementById(MODAL_ID)) return;
        if (e.key === 'Escape' || e.keyCode === 27 || e.keyCode === 10009 || e.key === 'GoBack' || e.key === 'BrowserBack') {
            e.preventDefault();
            e.stopPropagation();
            if (st && !st.direct && (st.cat || st.mine)) { saveDraft(); st.cat = null; st.mine = false; paint(renderPick()); } else close();
        }
    }

    function open(prefill) {
        close(true);
        lastTrigger = document.activeElement;
        st = { cat: null, rating: 0, sending: false };
        const m = document.createElement('div');
        m.id = MODAL_ID;
        m.className = 'mzfb-modal';
        document.body.appendChild(m);
        m.addEventListener('click', onClick);
        m.addEventListener('input', (e) => { if (e.target && e.target.id === 'mzfbText') updateCount(m); });
        document.addEventListener('keydown', onKey, true);
        st.direct = !!(prefill && prefill.category); // فُتحت على بلاغ جاهز من المشغل: الرجوع يعود إليه، لا إلى قائمة الأنواع
        if (st.direct) showForm(prefill.category, prefill);
        else paint(renderPick());
        if (typeof syncModalInertState === 'function') syncModalInertState();
        markButtonSeen();
    }

    function close(silent) {
        const m = document.getElementById(MODAL_ID);
        document.removeEventListener('keydown', onKey, true);
        if (!m) return;
        saveDraft();
        m.remove();
        // فك العزل قبل إرجاع التركيز (انظر "المشغل المتجمد" في برنامج الكمبيوتر: inert عالق)
        if (typeof syncModalInertState === 'function') syncModalInertState();
        if (!silent && lastTrigger && document.contains(lastTrigger)) { try { lastTrigger.focus(); } catch (e) { } }
    }

    // ------------------------------------------------------------------ الزر نفسه
    const ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#fff" d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path fill="#db2777" d="M12 15.2l-.9-.8C8 11.6 6.8 10.4 6.8 8.7c0-1.4 1.1-2.5 2.5-2.5.8 0 1.6.4 2.1 1l.6.7.6-.7c.5-.6 1.3-1 2.1-1 1.4 0 2.5 1.1 2.5 2.5 0 1.7-1.2 2.9-4.3 5.7z"/></svg>';

    /** أول 3 مرات يُفتح فيها المشغل: نبضة خفيفة وكلمة "رأيك يهمنا" فوق الزر، ثم يهدأ. */
    function markButtonSeen() {
        try { localStorage.setItem(OPENS_KEY, '99'); } catch (e) { }
        const b = document.getElementById('mizoFeedbackBtn');
        if (b) b.classList.remove('mzfb-intro');
    }

    function initButton() {
        const b = document.getElementById('mizoFeedbackBtn');
        if (!b || b.dataset.ready) return;
        b.dataset.ready = '1';
        const ico = b.querySelector('.fb-btn-icon');
        if (ico) ico.innerHTML = ICON;
        const tip = b.querySelector('.fb-btn-tip');
        if (tip) tip.textContent = t('رأيك يهمنا', 'Your feedback');
        b.title = t('رأيك يهمنا — أرسل ملاحظة أو مشكلة أو فكرة', 'Your feedback — send a note, problem or idea');
        b.onclick = (e) => { if (e) e.preventDefault(); open(); };
        let n = 0;
        try { n = parseInt(localStorage.getItem(OPENS_KEY) || '0', 10) || 0; } catch (e) { }
        if (n < 3) {
            try { localStorage.setItem(OPENS_KEY, String(n + 1)); } catch (e) { }
            b.classList.add('mzfb-intro');
            setTimeout(() => b.classList.remove('mzfb-intro'), 9000);
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initButton);
    else initButton();

    /** يفتح «طلباتي» مباشرة (مثلاً من إشعار رد الإدارة). */
    function openMine() { open(); st.direct = true; showMine(); }

    return { open, openMine, close, isOpen: () => !!document.getElementById(MODAL_ID) };
})();
