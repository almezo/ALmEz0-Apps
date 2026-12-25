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
    if (e.target && e.target.matches('input, textarea, select')) {
        isVirtualKeyboardOpen = true;
    }
});

document.addEventListener('focusout', (e) => {
    if (e.target && e.target.matches('input, textarea, select')) {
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

function playAdjacentLiveChannel(direction) {
    if (!currentItemsArray || !currentItemsArray.length || !currentStreamInfo) return;
    const curId = String(currentStreamInfo.id);
    const curIndex = currentItemsArray.findIndex(item => String(item.stream_id || item.num) === curId);
    let nextIndex = 0;
    if (curIndex !== -1) {
        nextIndex = curIndex + direction;
        if (nextIndex < 0) nextIndex = currentItemsArray.length - 1;
        if (nextIndex >= currentItemsArray.length) nextIndex = 0;
    }
    const target = currentItemsArray[nextIndex];
    if (target) {
        playStream(target.stream_id, 'live', 'm3u8', target.name, target.stream_icon);
        showTvLiveOsd(target.name, target.stream_icon);
    }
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
function mzEpgLine(o) {
    if (!o) return '';
    const title = mzEpgDecode(o.title);
    if (!title) return '';
    const st = Number(o.start_timestamp), en = Number(o.stop_timestamp || o.end_timestamp);
    if (st > 0 && en > 0) {
        const f = (x) => new Date(x * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        return `${title}  (${f(st)} - ${f(en)})`;
    }
    return title;
}
function mzRenderEpg(id, data) {
    if (!currentStreamInfo || String(currentStreamInfo.id) !== String(id)) return;
    const txt = data && data.now ? `الآن: ${data.now}` + (data.next ? `  •  التالي: ${data.next}` : '') : '';
    ['tvOsdEpg', 'playingChannelEpg'].forEach((elId) => {
        const el = document.getElementById(elId);
        if (!el) return;
        el.textContent = txt;
        // مخفي من splayer.css (#tvOsdEpg / #playingChannelEpg)، فالإظهار لازم قيمة صريحة
        el.style.display = txt ? 'inline' : 'none';
    });
}
function mzLoadEpg(id) {
    clearTimeout(mzEpgTimer);
    mzRenderEpg(id, null);
    if (!id) return;
    const c = mzEpgCache[id];
    if (c && Date.now() - c.time < 10 * 60 * 1000) { mzRenderEpg(id, c.data); return; }
    mzEpgTimer = setTimeout(async () => {
        try {
            const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
            if (!host || !state.username) return;
            const url = `${host}/player_api.php?username=${encodeURIComponent(state.username)}&password=${encodeURIComponent(state.password)}&action=get_short_epg&stream_id=${encodeURIComponent(id)}&limit=2`;
            const res = await proxyFetch(url, false);
            const list = (res && Array.isArray(res.epg_listings)) ? res.epg_listings : [];
            const data = { now: mzEpgLine(list[0]), next: mzEpgLine(list[1]) };
            mzEpgCache[id] = { time: Date.now(), data: data };
            mzRenderEpg(id, data);
        } catch (e) { }
    }, 1000);
}

function showTvLiveOsd(name, icon) {
    const osd = document.getElementById('tvLiveOsdBar');
    if (!osd) return;
    const nameEl = document.getElementById('tvOsdChannelName');
    const iconEl = document.getElementById('tvOsdChannelIcon');
    const catEl = document.getElementById('tvOsdCategoryName');
    if (nameEl) nameEl.innerText = name || 'Live Channel';
    if (iconEl) iconEl.src = icon || 'photo/logo.ico';
    const activeCat = document.querySelector('#liveCategories .list-item.active .cat-name');
    if (catEl && activeCat) catEl.innerText = activeCat.innerText;
    osd.classList.remove('hidden');
    clearTimeout(tvOsdTimer);
    tvOsdTimer = setTimeout(() => {
        osd.classList.add('hidden');
    }, 3500);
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

/** رابط صورة داخل url('...') في CSS: بلا اقتباس أو أقواس أو فواصل أسطر تكسر القيمة. */
function mzCssUrl(v) {
    return String(v === null || v === undefined ? '' : v).replace(/['"()\\\n\r]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));
}

/** رقم آخر تشغيل بدأ؛ تزيده playStream وإغلاق المشغل، فلا تفتح محاولة مؤجلة فيلماً بعد إغلاقه. */
let mizoPlayToken = 0;
/** انتظار رفض "مشغول" قبل إعادة نفس الرابط (نفس فواصل مشغل أندرويد: 21 ثانية إجمالاً). */
const MIZO_BUSY_DELAYS = [1500, 3000, 4500, 6000, 6000];

function mizoIsBusyStatus(status) {
    return status === 401 || status === 403 || status === 429 || (status >= 500 && status < 600);
}

/** الاشتراك منتهي حسب تاريخ الانتهاء المحفوظ من السيرفر: رفضه ليس "مشغول". */
function mizoSubscriptionExpired() {
    try {
        const raw = String((state.userInfo && state.userInfo.exp_date) || '').trim();
        const exp = /^\d+$/.test(raw) ? parseInt(raw, 10) : 0;
        return exp > 0 && exp * 1000 < Date.now();
    } catch (e) { return false; }
}

/**
 * رمز HTTP لرابط فيلم/حلقة بطلب صغير (أول بايت فقط) يُقطع فور وصول الرد. في برنامج الكمبيوتر
 * (webSecurity معطل) يُقرأ الرمز فعلاً؛ في المتصفح يمنعه CORS فيعود 0 ويكمل المشغل كالسابق.
 */
async function mizoProbeStatus(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store', signal: ctrl.signal });
        return r.status;
    } catch (e) {
        return 0;
    } finally {
        clearTimeout(timer);
        try { ctrl.abort(); } catch (e) { }
    }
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
        // القنوات تدور: بعد الأخيرة نعود للأولى
        if (i < 0) i = q.items.length - 1;
        if (i >= q.items.length) i = 0;
    } else if (i < 0 || i >= q.items.length) {
        if (typeof showToast === 'function') {
            showToast(delta > 0 ? 'هذه آخر حلقة في الموسم' : 'هذه أول حلقة في الموسم', 'info');
        }
        return;
    }
    q.index = i;
    const it = q.items[i];
    if (q.kind === 'live') {
        playStream(it.stream_id, 'live', 'm3u8', it.name, it.stream_icon);
        if (typeof showTvLiveOsd === 'function') showTvLiveOsd(it.name, it.stream_icon);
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
        mizoPlayAdjacent.pending = setTimeout(function () {
            mizoPlayAdjacent.pending = null;
            playStream(it.id, 'series', it.ext || 'mp4', it.title, it.cover);
        }, 1500);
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
    MZ_BAR_FIT_LEVELS.forEach(c => bar.classList.remove(c));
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
    try { if (window.ResizeObserver) new ResizeObserver(schedule).observe(bar); } catch (e) { }
    try { new MutationObserver(schedule).observe(bar, { childList: true, subtree: true, characterData: true }); } catch (e) { }
    window.addEventListener('resize', schedule);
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
            if (!f) return false;
            const hosts = {};
            Object.keys(f).forEach(code => {
                const h = mzCleanHost(f[code] && f[code].stringValue);
                if (/^\d{3}$/.test(code) && h) hosts[code] = h;
            });
            if (!Object.keys(hosts).length) return false;
            localStorage.setItem(MZ_HOSTS_CACHE_KEY, JSON.stringify({ hosts: hosts, at: Date.now() }));
            mzApplyServerHosts();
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
                    if (found && found.expDateText) return found.expDateText;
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
    const connectBtn = document.getElementById('btnConnectServer');
    if (connectBtn) {
        connectBtn.onclick = handleServerCode;
        connectBtn.addEventListener('click', handleServerCode);
    }

    const loginBtn = document.getElementById('btnLogin');
    if (loginBtn) {
        loginBtn.onclick = handleLogin;
        loginBtn.addEventListener('click', handleLogin);
    }
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initPlayerSession();
} else {
    document.addEventListener('DOMContentLoaded', initPlayerSession);
}
window.addEventListener('load', initPlayerSession);

let currentScreenId = null;
let isInitialRoute = true;

function showScreen(screenId, isBackNavigation = false) {
    // أي شاشة غير صفحات التفاصيل تُنهي "فُتحت من إشعار" (الرجوع بعدها يعمل كالعادة)
    if (screenId !== 'movie-details-screen' && screenId !== 'series-details-screen') window.mzDetailsFromNotif = false;
    if (screenId === 'dashboard-screen' && typeof mzUpdateExpiryBar === 'function') setTimeout(mzUpdateExpiryBar, 0);
    // حماية أمنية ومنع أخطاء التوجيه: إذا كان المستخدم غير مسجل الدخول، امنع فتح أي شاشة سوى شاشات الدخول
    const isAuthed = !!(state.username || (localStorage.getItem('sp_user') && !localStorage.getItem('sp_logged_out')) || sessionStorage.getItem('sp_user'));
    if (!isAuthed && screenId !== 'auth1-screen' && screenId !== 'auth2-screen') {
        screenId = 'auth1-screen';
    }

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
        // يعمل التحديث التلقائي المتسلسل عند الدخول للمشغل فقط ولا يتكرر عند التنقل الداخلي بين الباقات
        if (!window.hasPlayerInitialSyncRun && typeof runSequentialAutoSync === 'function') {
            window.hasPlayerInitialSyncRun = true;
            runSequentialAutoSync();
        } else if (typeof updateCardTimestamps === 'function') {
            updateCardTimestamps();
        }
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
    if (isTvMode && window.__mizoKeyboardNav && typeof setFocus === 'function') {
        setTimeout(() => {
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
        document.getElementById('livePlayerWrapper').innerHTML = '<div class="empty-state">Select a channel to watch</div>';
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
            box.setAttribute('dir', 'rtl');

            const icon = document.createElement('i');
            icon.className = 'fas ' + (ICONS[type] || ICONS.info) + ' mz-dlg-icon';
            box.appendChild(icon);

            const title = document.createElement('h3');
            title.className = 'mz-dlg-title';
            title.textContent = opts.title || TITLES[type] || 'تنبيه';
            box.appendChild(title);

            const msg = document.createElement('p');
            msg.className = 'mz-dlg-message';
            msg.textContent = String(opts.message == null ? '' : opts.message);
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
                    try { if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus(); } catch (e) { }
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
    opts = opts || {};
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
    pill.classList.remove('show');
    void pill.offsetWidth;
    pill.classList.add('show');

    if (pill._osdTimeout) clearTimeout(pill._osdTimeout);
    pill._osdTimeout = setTimeout(function () {
        pill.classList.remove('show');
    }, 1900);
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
    const ok = await showConfirm(`هل أنت متأكد من رغبتك في حذف ${targetName} من قوائم التشغيل؟`, { title: 'حذف السيرفر' });
    if (!ok) return;

    const updated = accounts.filter(a => a.id !== accId);
    localStorage.setItem('sp_accounts', JSON.stringify(updated));
    if (window.MizoSubs) window.MizoSubs.remove(accId);   // لا تنبيهات عن سيرفر حذفه العميل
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
    showAppAlert('أدخل كود السيرفر الجديد لإضافته كقائمة تشغيل إضافية', 'info');
}

function renderPlaylists() {
    const grid = document.getElementById('playlistsGrid');
    const countEl = document.getElementById('playlistsCountText');
    if (!grid) return;

    const accounts = getSavedAccounts();
    if (countEl) countEl.innerText = `${accounts.length} سيرفر(ات) محفوظة`;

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
        const expDate = acc.expDateText || 'غير متوفر';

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
                <button type="button" class="btn-playlist-select" onclick="event.stopPropagation(); activateAccount('${mzEsc(acc.id)}')" title="التبديل إلى هذا السيرفر">
                    <i class="fas fa-exchange-alt"></i> التبديل لهذا السيرفر
                </button>
            `;
        } else {
            actionBtnHtml = `
                <button type="button" class="btn-playlist-select btn-playlist-connect" onclick="event.stopPropagation(); activateAccount('${mzEsc(acc.id)}')" title="دخول وتشغيل السيرفر">
                    <i class="fas fa-play-circle"></i> دخول للسيرفر
                </button>
            `;
        }

        const cardClickHandler = isCurrentlyConnected
            ? "closePlaylistsModal(); showScreen('dashboard-screen');"
            : `activateAccount('${mzEsc(acc.id)}')`;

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
                    <button type="button" class="btn-playlist-delete" onclick="event.stopPropagation(); deleteAccount('${mzEsc(acc.id)}')" title="حذف من المحفوظات">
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
        sExp = currentAcc.expDateText || sExp;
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
async function handleServerCode() {
    const btn = document.getElementById('btnConnectServer');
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

        // 3. حفظ الهوست والانتقال للخطوة التالية
        state.host = hostUrl;
        try { sessionStorage.setItem('sp_fixed_host', hostUrl); } catch (e) { }

        state.serverCode = code;
        try {
            localStorage.setItem('sp_server_code', code);
            sessionStorage.setItem('sp_server_code', code);
            sessionStorage.setItem('sp_current_screen', 'auth2-screen');
        } catch (e) { }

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
        try {
            localStorage.setItem('sp_server_info', JSON.stringify(sInfo));
            sessionStorage.setItem('sp_server_info', JSON.stringify(sInfo));
        } catch (e) { }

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
async function handleLogin() {
    const user = document.getElementById('username').value.trim();
    const pass = document.getElementById('password').value.trim();

    if (!user || !pass) {
        return showAppAlert('يرجى إدخال اسم المستخدم وكلمة المرور', 'warning');
    }

    // جلب الهوست من المتغير العام أو من الـ sessionStorage بجميع الاحتمالات المتاحة
    const host = state.host || sessionStorage.getItem('sp_fixed_host') || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');

    if (!host) {
        showScreen('auth1-screen');
        return showAppAlert('حدث خطأ في بيانات السيرفر، يرجى إعادة إدخال الكود', 'error');
    }

    const btn = document.getElementById('btnLogin');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner spinner"></i> جاري تسجيل الدخول...';

    const apiUrl = `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`;
    const proxyUrl = getProxyUrl(apiUrl);

    // تعريف السيرفر قبل أي استخدام وخارج فرع النجاح: كان فرع البيانات الخاطئة يستعمل sInfo غير المعرّف
    // فيرمي ReferenceError، فيظهر للعميل "تعذر الاتصال بالسيرفر" بدل "بيانات الدخول غير صحيحة"
    // ولا تُسجَّل المحاولة الفاشلة في غرفة المراقبة. (وقبلها كانت هذه الثوابت تحت نداء الافتتاحية،
    // فكان كل دخول ناجح يرمي نفس الخطأ.)
    const currentCode = state.serverCode || sessionStorage.getItem('sp_server_code') || localStorage.getItem('sp_server_code') || '001';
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
        const res = await panelFetch(proxyUrl);
        const data = await res.json();

        if (data && data.user_info && data.user_info.auth === 1) {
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

            const expDateText = typeof formatSubscriptionDate === 'function' ? formatSubscriptionDate(data.user_info.exp_date) : (data.user_info.exp_date || 'غير متوفر');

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
        showAppAlert('تعذر الاتصال بالسيرفر، تأكد من الاتصال أو البيانات', 'error');
    } finally {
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
 * نظام الحماية الذكي عند تبديل شبكة الإنترنت (Graceful Network Switch):
 * عندما يقوم المستخدم بتبديل الواي فاي إلى بيانات الجوال أو شبكة أخرى، يتغير عنوان الـ IP فوراً.
 * لو استمر المشغل في إرسال طلبات بالـ IP الجديد بينما السيرفر لا يزال يحسب الـ IP القديم لم يغلق بعد،
 * أو أرسل رشقة طلبات سريعة، يعتبرها سيرفر IPTV اتصالين متزامنين (Double Login) أو DoS فيحظر الـ IP.
 * هذا النظام يرصد التبديل فوراً، ويوقف كل الاتصالات الحالية بنظافة، وينتظر 2.5 ثانية (Safe Cooldown)
 * لتحرير الجلسة في السيرفر ثم يستأنف البث بالـ IP الجديد بأمان تام وبدون أي حظر.
 */
(function setupNetworkSwitchSafety() {
    let networkSwitchTimer = null;
    let isHandlingNetworkSwitch = false;

    function onNetworkChange(isOnlineEvent) {
        // إذا كان هناك فيديو يعمل حالياً (مباشر أو فيلم أو مسلسل)
        const hasActivePlayer = !!(window.vjsPlayer || window.hlsInstance || (art && !art.destroyed));
        const streamInfo = currentStreamInfo;

        if (!hasActivePlayer || !streamInfo) return;

        console.warn(`[NetworkSafety] تم رصد تغير في حالة الاتصال (${isOnlineEvent ? 'online' : 'offline'}). بدء بروتوكول الحماية من حظر الـ IP...`);

        if (networkSwitchTimer) clearTimeout(networkSwitchTimer);

        if (!navigator.onLine) {
            // انقطع الاتصال تماماً: تجميد هادئ فوري بدون إرسال طلبات متكررة للسيرفر
            if (window.hlsInstance) {
                try { window.hlsInstance.stopLoad(); } catch (e) { }
            }
            mizoDestroyTs();
            if (window.vjsPlayer) {
                try { window.vjsPlayer.pause(); } catch (e) { }
            }
            if (typeof showToast === 'function') {
                showToast('انقطع الاتصال بالإنترنت.. تم إيقاف الطلبات لحماية حسابك من الحظر', 'warning');
            }
            return;
        }

        // عاد الاتصال أو تم التبديل إلى شبكة أخرى (IP جديد)
        if (typeof showToast === 'function') {
            showToast('تم رصد تبديل شبكة الإنترنت.. جاري ضبط الاتصال وتفادي تعارض الحساب بأمان', 'info');
        }

        // 1. قطع الاتصال القديم فوراً لإرسال إشارة FIN وإغلاق الـ Session في السيرفر
        mizoDestroyTs();
        if (window.hlsInstance) {
            try {
                window.hlsInstance.stopLoad();
                window.hlsInstance.detachMedia();
                window.hlsInstance.destroy();
            } catch (e) { }
            window.hlsInstance = null;
        }

        // 2. تطبيق فترة تبريد آمنة (2.5 ثوانٍ) لإعطاء جدار حماية السيرفر وقتاً لتحرير الاتصال القديم
        networkSwitchTimer = setTimeout(() => {
            if (!navigator.onLine) return;
            console.log('[NetworkSafety] انتهاء فترة الأمان، استئناف البث بالاتصال الجديد...');
            try {
                if (window.vjsPlayer && streamInfo) {
                    const savedTime = window.vjsPlayer.currentTime ? window.vjsPlayer.currentTime() : 0;
                    // كان يمرّر المعاملات بترتيب خاطئ (النوع مكان المعرّف...) فلم يكن الاستئناف يعمل أبداً
                    playStream(streamInfo.id, streamInfo.type, streamInfo.extension, streamInfo.name, streamInfo.icon);
                    // إعادة التقديم للوقت الذي كان واصل له إذا كان فيلم/مسلسل
                    if (savedTime > 2 && streamInfo.type !== 'live') {
                        setTimeout(() => {
                            try { if (window.vjsPlayer) window.vjsPlayer.currentTime(savedTime); } catch (e) { }
                        }, 800);
                    }
                }
            } catch (err) {
                console.error('[NetworkSafety] خطأ أثناء استئناف البث الآمن:', err);
            }
        }, 2500);
    }

    window.addEventListener('offline', () => onNetworkChange(false));
    window.addEventListener('online', () => onNetworkChange(true));
})();

/** رابط ملف فيلم أو حلقة على السيرفر، بنفس هوست playStream (يستعمله التنزيل في downloads-ui.js). */

// عدد عناصر خانة "المضاف حديثاً" في الأفلام والمسلسلات (كان 20)
const RECENT_ITEMS_LIMIT = 50;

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
        name = extension;
        icon = name;
        extension = (type === 'live' ? 'm3u8' : 'mp4');
    }

    // تنزيل يعمل؟ يُقطع اتصاله أولاً ثم يبدأ البث، فلا يلتقي اتصالان بالسيرفر (downloads-ui.js)
    if (window.MizoDL && window.MizoDL.beforeStream(type, id, () => playStream(id, type, extension, name, icon))) return;

    currentStreamInfo = { id, type, extension, name, icon, mediaDetails: window.currentMediaDetails || null };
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
    if (type !== 'series') {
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
    const currentServerCode = state.serverCode || sessionStorage.getItem('sp_server_code');
    let hostUrl = ((currentServerCode && mzServerHost(currentServerCode, '')) || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host') || (state.hostUrls && state.hostUrls[0]) || '').replace(/\/+$/, '');

    // ================================================================
    // نظام فحص المتصفح وإعداد الروابط
    // ================================================================
    const userAgent = navigator.userAgent.toLowerCase();
    const isSafari = /safari/.test(userAgent) && userAgent.indexOf('chrome') === -1;
    const isAndroid = /android/i.test(userAgent) || (window.AlMeZ0App && window.AlMeZ0App.isAndroid);

    // بناء الرابط الأساسي لاستخدامه في المشغل أو المشغل الخارجي الاختياري
    let baseStreamUrl = '';
    if (type === 'live') {
        const liveExt = (extension && extension.toLowerCase() === 'ts') ? 'ts' : 'm3u8';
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

    // دالة مساعدة لتشغيل الرابط في مشغل وسائط خارجي (اختياري عند طلب المستخدم يدوياً)
    function launchExternalPlayer(targetUrl, mediaName) {
        if (window.AlMeZ0App && typeof window.AlMeZ0App.openInExternalPlayer === 'function') {
            window.AlMeZ0App.openInExternalPlayer(targetUrl, mediaName);
        } else {
            window.location.href = `vlc://${targetUrl}`;
            setTimeout(() => {
                window.open(targetUrl, '_blank');
            }, 800);
        }
    }

    // ================================================================
    // بناء قائمة الروابط والصيغ لتشغيلها مباشرة داخل المشغل المدمج
    // ================================================================
    let urlQueue = [];

    if (type === 'live') {
        const liveM3u8 = `${hostUrl}/live/${user}/${pass}/${id}.m3u8`, liveTs = `${hostUrl}/live/${user}/${pass}/${id}.ts`;
        // وضع الإنترنت الضعيف: البث المتواصل أولاً (احتياطي كبير في الجهاز، مش محدود بقائمة السيرفر القصيرة)،
        // ولو السيرفر رفضه نرجعوا لـ m3u8 وحدنا (نفس مشغل أندرويد)
        if (window.MizoWatchMode && window.MizoWatchMode.useTs()) urlQueue.push(liveTs, liveM3u8);
        else urlQueue.push(liveM3u8, liveTs);
        urlQueue.push(`${hostUrl}/live/${user}/${pass}/${id}`);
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

    const preferredPlayer = localStorage.getItem('sp_preferred_player') || 'hlsjs';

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
        currentStreamInfo = { type, id, name, icon };
        const modal = document.getElementById('fullscreenVideoModal');
        if (modal) modal.classList.remove('hidden');

        // فتح الفل سكرين تلقائياً للمتصفحات الداعمة
        openNativeFullscreen(modal);

        const container = document.getElementById('fullscreenVideoContainer');
        container.innerHTML = '<video id="mizoVodPlayer" class="video-js vjs-default-skin vjs-big-play-centered" controls preload="auto" playsinline webkit-playsinline style="width:100%;height:100%;"></video>';
        containerSelector = 'mizoVodPlayer';
        if (typeof resetCloseBtnInactivityTimer === 'function') resetCloseBtnInactivityTimer();
        history.pushState({ screenId: typeof currentScreenId !== 'undefined' ? currentScreenId : null, modal: 'fullscreen' }, '', window.location.href);

        if (type === 'live' && typeof showTvLiveOsd === 'function') {
            showTvLiveOsd(name, icon);
        }
    } else {
        // Track current live channel info for TV navigation & OSD
        // آخر قناة شوهدت: للتنقل بين قناتين بضغطة (زر "آخر قناة" في شريط القناة)
        if (currentStreamInfo && currentStreamInfo.type === 'live' && String(currentStreamInfo.id) !== String(id)) {
            window.mzLastChannel = Object.assign({}, currentStreamInfo);
        }
        currentStreamInfo = { type: 'live', id, name, icon, extension };
        mzUpdateLastChannelBtn();
        mzLoadEpg(id);

        const wrapper = document.getElementById('liveVideoContainer') || document.getElementById('livePlayerWrapper');
        wrapper.innerHTML = '<video id="mizoPlayer" class="video-js vjs-default-skin vjs-big-play-centered" controls preload="auto" playsinline webkit-playsinline style="width:100%;height:100%;"></video>';
        containerSelector = 'mizoPlayer';

        const liveWrap = document.getElementById('livePlayerWrapper');
        if (liveWrap) liveWrap.classList.add('is-playing');
        if (typeof initLivePlayerGestures === 'function') initLivePlayerGestures();

        document.getElementById('playingChannelName').innerText = name || 'Live Channel';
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
        if (overlay) {
            overlay.classList.add('hidden');
        }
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

        const progressKey = mizoAccKey(`sp_progress_${type}_${id}`);
        let isSeeking = false;
        let seekTargetTime = 0;
        let seekRecoveryCount = 0;
        // آخر موضع مشاهدة حقيقي (لا أثناء التقديم): منه يكمل المشغل بعد انقطاع الإنترنت
        let lastStableTime = 0;
        // إعادة الاتصال وسط الفيلم: محاولات متباعدة تكفي انقطاعاً لنصف دقيقة تقريباً، باتصال واحد كل مرة
        const SEEK_RECOVERY_DELAYS = [500, 3000, 6000, 12000, 20000];
        let lastProgressSaveTime = 0;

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
                html5: {
                    nativeAudioTracks: false,
                    nativeVideoTracks: false,
                    vhs: {
                        overrideNative: !isSafari,
                        handlePartialData: true
                    }
                }
            });

            // نهاية الحلقة: عدّاد 10 ثوانٍ للحلقة التالية (مثل مشغل أندرويد)
            if (type === 'series') {
                window.vjsPlayer.on('ended', mzOnEpisodeEnded);
            }

            if (type === 'live') {
                window.vjsPlayer.on('playing', hideLiveChannelLoading);
                window.vjsPlayer.on('canplay', hideLiveChannelLoading);
                window.vjsPlayer.on('timeupdate', () => {
                    if (window.vjsPlayer && window.vjsPlayer.currentTime() > 0) {
                        hideLiveChannelLoading();
                    }
                });
                window.vjsPlayer.on('waiting', () => showLiveChannelLoading(name));
            }


            const isTsLive = type === 'live' && /\.ts(\?|$)/i.test(streamUrl) && mizoTsSupported();
            if (isTsLive) {
                /*
                 * البث المتواصل (.ts) عبر mpegts.js: اتصال واحد مفتوح والسيرفر يبعث البث كأنه نهر، والاحتياطي
                 * يتخزن في الجهاز (يقدر يوصل دقيقتين، عكس m3u8 اللي السيرفر يمسح قطعه بعد نص دقيقة). ما فيش
                 * لحاق بالمباشر: المشغل يكمل من وين وقف، وهذا المطلوب في وضع الإنترنت الضعيف.
                 */
                const playerEl = window.vjsPlayer.el();
                const videoTag = (window.vjsPlayer.tech() && window.vjsPlayer.tech().el()) ||
                    (playerEl && playerEl.querySelector('video')) ||
                    document.querySelector(`#${containerSelector} video`) ||
                    document.getElementById(containerSelector);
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
                let tsPlayed = false, tsRetries = 0, tsLostAt = 0;
                const TS_RECONNECT_MIN_MS = [1500, 3000, 6000, 12000, 20000];
                if (videoTag) videoTag.addEventListener('playing', () => { tsPlayed = true; tsRetries = 0; });
                const tsAhead = () => {
                    try {
                        const t = videoTag.currentTime, b = videoTag.buffered;
                        for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.3 && b.end(i) >= t) return b.end(i) - t;
                    } catch (e) { }
                    return 0;
                };
                tsp.on(mpegts.Events.ERROR, function (etype, detail, info) {
                    if (window.mpegtsInstance !== tsp || playToken !== mizoPlayToken) return;
                    console.warn('[TS] error', etype, detail, info);
                    if (!tsPlayed) {
                        // ما اشتغلش من الأول: السيرفر ما يقبلش .ts لهذا الحساب، نكملوا بـ m3u8
                        if (window.MizoWatchMode) window.MizoWatchMode.markTsRefused();
                        triggerFallback();
                        return;
                    }
                    if (tsLostAt) return; // إعادة اتصال مجدولة أصلاً
                    if (tsRetries >= TS_RECONNECT_MIN_MS.length) { triggerFallback(); return; }
                    // اشتغل وبعدين انقطع الاتصال: نكملوا من الاحتياطي اللي في الجهاز، ونعيدوا الاتصال لما
                    // يقرب يخلص (إعادة الاتصال تمسح المخزن وتبدا من الآن)، وبفاصل ما يقلّش على المحاولة
                    tsLostAt = Date.now();
                    const minWait = TS_RECONNECT_MIN_MS[tsRetries++];
                    tsp._mzTimer = setInterval(() => {
                        if (window.mpegtsInstance !== tsp || playToken !== mizoPlayToken) { clearInterval(tsp._mzTimer); return; }
                        if (Date.now() - tsLostAt < minWait || (tsAhead() > 3 && !videoTag.paused)) return;
                        clearInterval(tsp._mzTimer);
                        tsp._mzTimer = null;
                        tsLostAt = 0;
                        console.warn('[TS] reconnect #' + tsRetries);
                        try { tsp.unload(); tsp.load(); const pr = tsp.play(); if (pr && pr.catch) pr.catch(() => { }); } catch (e) { triggerFallback(); }
                    }, 500);
                });
            } else if (isHlsStream && typeof Hls !== 'undefined' && Hls.isSupported()) {
                const playerEl = window.vjsPlayer.el();
                const videoTag = (window.vjsPlayer.tech() && window.vjsPlayer.tech().el()) ||
                    (playerEl && playerEl.querySelector('video')) ||
                    document.querySelector(`#${containerSelector} video`) ||
                    document.getElementById(containerSelector);

                window.hlsInstance = new Hls(Object.assign({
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

                window.hlsInstance.loadSource(playUrl);
                if (videoTag) {
                    window.hlsInstance.attachMedia(videoTag);
                }

                let hlsNetworkRetries = 0;
                window.hlsInstance.on(Hls.Events.ERROR, function (event, data) {
                    if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
                        console.warn("[HLS] Buffer Stalled, nudging video smoothly...");
                        if (videoTag && !videoTag.paused) {
                            try { videoTag.currentTime += 0.1; } catch (e) { }
                        }
                    }
                    if (data.fatal) {
                        switch (data.type) {
                            case Hls.ErrorTypes.NETWORK_ERROR:
                                hlsNetworkRetries++;
                                if (hlsNetworkRetries <= 3) {
                                    // إعادة متباعدة (1.5 ثم 3 ثم 4.5 ثانية): كانت فورية ثلاث مرات متتالية، واللوحة
                                    // التي ما زالت تحسب اتصال القناة السابقة ترفضها كلها وتعدّها رشقة طلبات
                                    console.warn(`HLS Network Error, retrying (${hlsNetworkRetries}/3)...`);
                                    const hlsRef = window.hlsInstance;
                                    setTimeout(() => {
                                        if (window.hlsInstance === hlsRef) {
                                            try { hlsRef.startLoad(); } catch (e) { }
                                        }
                                    }, 1500 * hlsNetworkRetries);
                                } else {
                                    console.warn("HLS Network Error retry limit reached, triggering fallback.");
                                    triggerFallback();
                                }
                                break;
                            case Hls.ErrorTypes.MEDIA_ERROR:
                                console.warn("HLS Media Error, recovering...");
                                window.hlsInstance.recoverMediaError();
                                break;
                            default:
                                triggerFallback();
                                break;
                        }
                    }
                });
            } else {
                // تمرير نوع video/mp4 لمشغل Video.js لتقبل كل من صيغ MP4 و MKV في WebView والمتصفحات
                // Video.js وحده يعيّن المصدر. كان هنا تعيين مباشر إضافي على عنصر video "للتسريع"، لكن
                // src() في Video.js يُطبَّق بعد جهوزية المشغل، فيجد التعيين المباشر العنصرَ فارغاً فيضع المصدر،
                // ثم يضعه Video.js مرة أخرى: كل تشغيل كان يفتح طلبين كاملين لنفس الملف في اللحظة نفسها
                // (مقيس في برنامج الكمبيوتر 30/9/2026)، واللوحة ذات الاتصال الواحد قد ترفض الثاني.
                // وضع الإنترنت الضعيف في البرنامج: الفيلم يمر على التنزيل المسبق (electron/readahead.js)
                window.vjsPlayer.src({ src: (type !== 'live' && window.MizoWatchMode && window.MizoWatchMode.vodSrc) ? window.MizoWatchMode.vodSrc(playUrl) : playUrl, type: mimeType });
            }

            window.vjsPlayer.ready(function () {
                const player = this;
                try { mizoInstallQueueButtons(); } catch (e) { }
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
                    try {
                        const t = currentStreamInfo && currentStreamInfo.type;
                        if (t !== 'live') {
                            const d = player.duration();
                            if (d > 0 && d < 20 && currentTryIndex < urlQueue.length - 1) {
                                console.warn('مقطع قصير غير حقيقي (' + d + 'ث): تجربة الرابط التالي');
                                triggerFallback();
                            }
                        }
                    } catch (e) { }
                });

                // رصد عمليات التقديم والتأخير (Seeking) لمنع الانهيار وإخفاء علامة البوز
                player.on('seeking', function () {
                    isSeeking = true;
                    seekTargetTime = player.currentTime();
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
                player.on('playing', function () {
                    if (!isSeeking) seekRecoveryCount = 0; // اشتغل من جديد: الانقطاع القادم له محاولاته كاملة
                });

                player.on('seeked', function () {
                    const pEl = player.el();
                    player.one('playing', function () {
                        isSeeking = false;
                        seekTargetTime = 0; // نجح التقديم: لا نرجع له لاحقاً (كان يعيد المشاهد للدقيقة 10 بعد الدقيقة 42)
                        seekRecoveryCount = 0;
                        if (pEl) {
                            pEl.classList.remove('is-seeking-custom');
                            pEl.classList.remove('vjs-waiting');
                        }
                    });
                    setTimeout(() => {
                        isSeeking = false;
                        seekTargetTime = 0;
                        seekRecoveryCount = 0;
                        if (pEl) {
                            pEl.classList.remove('is-seeking-custom');
                            pEl.classList.remove('vjs-waiting');
                        }
                    }, 2000);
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
                if (type !== 'live') {
                    const savedTime = parseFloat(localStorage.getItem(progressKey) || '0');
                    if (savedTime > 0) {
                        let hasResumed = false;
                        const applyResume = () => {
                            if (hasResumed) return;
                            try {
                                if (player.duration() > 0 || player.readyState() >= 1) {
                                    player.currentTime(savedTime);
                                    hasResumed = true;
                                    if (typeof showToast === 'function') {
                                        const fromMoment = window._mzMomentStart && Date.now() - window._mzMomentStart < 60000;
                                        window._mzMomentStart = 0;
                                        showToast(fromMoment ? '⭐ أعدناك إلى لحظتك المحفوظة' : 'تم استكمال المشاهدة من حيث توقفت', 'info');
                                    }
                                }
                            } catch (e) { }
                        };

                        player.one('loadedmetadata', applyResume);
                        player.one('canplay', applyResume);
                        player.one('playing', applyResume);
                        setTimeout(applyResume, 400);
                        setTimeout(applyResume, 1000);
                    }

                    player.on('timeupdate', function () {
                        if (isSeeking || player.seeking()) return;
                        const now = Date.now();
                        if (now - lastProgressSaveTime < 3500) return;
                        lastProgressSaveTime = now;

                        const currentTime = player.currentTime();
                        const duration = player.duration();
                        if (duration > 0) {
                            if (currentTime > 5 && (duration - currentTime) > 10) {
                                localStorage.setItem(progressKey, currentTime);
                            } else if ((duration - currentTime) <= 10) {
                                localStorage.removeItem(progressKey);
                            }
                        }
                    });

                    player.on('pause', function () {
                        const currentTime = player.currentTime();
                        const duration = player.duration();
                        if (duration > 0 && currentTime > 5 && (duration - currentTime) > 10) {
                            localStorage.setItem(progressKey, currentTime);
                        }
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
                            <div class="mizo-conn" id="mizoConnHealth" hidden></div>
                        </div>
                        ${type !== 'live' ? '<button class="vjs-top-btn mzmo-top-btn" id="innerPlayerMoment" title="احفظ اللحظة ⭐" aria-label="احفظ اللحظة"><i class="fas fa-star"></i></button>' : ''}
                        <button class="vjs-top-btn" id="innerPlayerInfo" title="معلومات البث"><i class="fas fa-info"></i></button>
                    </div>
                `;
                playerEl.insertAdjacentHTML('beforeend', topBarHtml);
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

                        const vTag = playerEl.querySelector('video');
                        const vWidth = vTag ? (vTag.videoWidth || 0) : 0;
                        const vHeight = vTag ? (vTag.videoHeight || 0) : 0;

                        const details = (currentStreamInfo && currentStreamInfo.mediaDetails) || window.currentMediaDetails || null;
                        const serverVideo = details && details.info && details.info.video;
                        const sWidth = serverVideo ? (serverVideo.width || serverVideo.coded_width || 0) : 0;
                        const sHeight = serverVideo ? (serverVideo.height || serverVideo.coded_height || 0) : 0;
                        const streamName = (currentStreamInfo && currentStreamInfo.name) || name || '';

                        const isTitle4k = /4k|uhd|2160/i.test(streamName);
                        const isTrue4k = (sWidth >= 3840 || sHeight >= 2160 || vWidth >= 3840 || vHeight >= 2160 || isTitle4k);

                        let sourceResText = '1920 × 1080 (Full HD ⚡)';
                        if (isTrue4k) {
                            sourceResText = '3840 × 2160 (4K Ultra HD ⚡)';
                        } else if (sWidth > 0 && sHeight > 0) {
                            sourceResText = `${sWidth} × ${sHeight}`;
                        } else if (/720|hd/i.test(streamName) && !/1080|fhd/i.test(streamName)) {
                            sourceResText = '1280 × 720 (HD ⚡)';
                        }

                        let currentResText = (vWidth > 0 && vHeight > 0) ? `${vWidth} × ${vHeight}` : 'جاري الرندرة...';
                        if (vWidth >= 3840 || vHeight >= 2160) {
                            currentResText += ' (4K UHD)';
                        } else if (vWidth >= 1920 || vHeight >= 1080) {
                            currentResText += ' (FHD 1080p)';
                        } else if (vWidth >= 1280 || vHeight >= 720) {
                            currentResText += ' (HD 720p)';
                        }

                        const rawCodec = (serverVideo && serverVideo.codec_name) ? serverVideo.codec_name.toUpperCase() : (isTrue4k ? 'HEVC (H.265)' : 'H.264 (AVC)');
                        const codecText = isTrue4k ? 'HEVC / H.265 (10-Bit HDR)' : rawCodec;

                        const oldModal = playerEl.querySelector('.custom-player-alert');
                        if (oldModal) oldModal.remove();

                        const alertHtml = `
                            <div class="custom-player-alert" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.85); display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 99999; color: #fff; font-family: inherit; animation: fadeInAlert 0.25s ease;">
                                <div style="background: #111827; border: 1px solid rgba(255,255,255,0.15); border-radius: 18px; padding: 24px 28px; text-align: center; max-width: 410px; width: 92%; box-shadow: 0 15px 35px rgba(0,0,0,0.85); direction: ${mzEn() ? 'ltr' : 'rtl'};">
                                    <div style="display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 14px;">
                                        <div style="font-size: 26px; color: #38bdf8;"><i class="fas fa-info-circle"></i></div>
                                        <h3 style="margin: 0; font-size: 19px; color: #fff; font-weight: 700;">معلومات الفيديو والبث</h3>
                                    </div>

                                    <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; text-align: right; display: flex; flex-direction: column; gap: 9px; font-size: 13.5px;">
                                        <div style="display: flex; justify-content: space-between; align-items: center;">
                                            <span style="color: #94a3b8;"><i class="fas fa-server" style="margin-left: 6px;"></i> دقة المصدر الأصلية:</span>
                                            <span style="color: ${isTrue4k ? '#4ade80' : '#38bdf8'}; font-weight: bold; direction: ltr;">${sourceResText}</span>
                                        </div>
                                        <div style="display: flex; justify-content: space-between; align-items: center;">
                                            <span style="color: #94a3b8;"><i class="fas fa-desktop" style="margin-left: 6px;"></i> دقة العرض الحالية:</span>
                                            <span style="color: #f1f5f9; font-weight: 600; direction: ltr;">${currentResText}</span>
                                        </div>
                                        <div style="display: flex; justify-content: space-between; align-items: center;">
                                            <span style="color: #94a3b8;"><i class="fas fa-tachometer-alt" style="margin-left: 6px;"></i> معدل سلاسة الإطارات:</span>
                                            <span style="color: #fbbf24; font-weight: bold; direction: ltr;">60 - 120 FPS ⚡</span>
                                        </div>
                                        <div style="display: flex; justify-content: space-between; align-items: center;">
                                            <span style="color: #94a3b8;"><i class="fas fa-microchip" style="margin-left: 6px;"></i> ترميز الفيديو:</span>
                                            <span style="color: #cbd5e1; font-weight: 600; direction: ltr;">${codecText}</span>
                                        </div>
                                    </div>

                                    ${isTrue4k && vWidth > 0 && vWidth < 3840 ? `
                                        <div style="background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; font-size: 12px; color: #cbd5e1; line-height: 1.5; text-align: right;">
                                            <i class="fas fa-bolt" style="color: #38bdf8; margin-left: 5px;"></i> جودة الفيلم الأصلية 4K حقيقي. متصفحات الويب تقوم بالتوافق على 1080p، ويمكنك فتحه مباشرة في المشغل الخارجي بأعلى جودة خام 4K.
                                        </div>
                                    ` : ''}

                                    <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
                                        ${isTrue4k ? `
                                            <button id="playerInfoExternalPlayBtn" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.2); color: #fff; padding: 9px 15px; font-weight: 600; border-radius: 8px; cursor: pointer; font-size: 13px; display: inline-flex; align-items: center; gap: 6px;">
                                                <i class="fas fa-external-link-alt"></i> تشغيل 4K Direct
                                            </button>
                                        ` : ''}
                                        <button id="closePlayerAlertBtn" style="background: #f59e0b; color: #000; border: none; padding: 9px 24px; font-weight: bold; border-radius: 8px; cursor: pointer; font-size: 13.5px; transition: 0.2s;">حسناً</button>
                                    </div>
                                </div>
                            </div>
                        `;

                        playerEl.insertAdjacentHTML('beforeend', alertHtml);

                        const alertClose = document.getElementById('closePlayerAlertBtn');
                        if (alertClose) {
                            alertClose.onclick = (ev) => {
                                ev.stopPropagation();
                                const modal = playerEl.querySelector('.custom-player-alert');
                                if (modal) modal.remove();
                            };
                        }

                        const extBtn = document.getElementById('playerInfoExternalPlayBtn');
                        if (extBtn) {
                            extBtn.onclick = (ev) => {
                                ev.stopPropagation();
                                const modal = playerEl.querySelector('.custom-player-alert');
                                if (modal) modal.remove();
                                if (typeof launchExternalPlayer === 'function' && baseStreamUrl) {
                                    launchExternalPlayer(baseStreamUrl, streamName);
                                }
                            };
                        }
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
                    settingsBtn.title = "الترجمة والصوتيات";
                    settingsBtn.onclick = () => {
                        const tracks = player.textTracks();
                        const hasSubtitles = Array.from(tracks || []).some(t => t.kind === 'subtitles' || t.kind === 'captions');
                        if (hasSubtitles) {
                            showPlayerOsd('استخدم أيقونة (CC) بجانب الزر لاختيار الترجمة', 'fas fa-closed-captioning', playerEl);
                        } else {
                            showPlayerOsd('لا توجد ملفات ترجمة مدمجة في هذا البث', 'fas fa-exclamation-circle', playerEl);
                        }
                    };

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
                }
            });

            // معالجة الأخطاء الذكية والاستشفاء التلقائي عند التقديم/التأخير
            window.vjsPlayer.on('error', function () {
                const player = window.vjsPlayer;
                if (!player) return;

                const mediaErr = player.error();
                const currentT = player.currentTime();

                console.warn("Video.js Error:", mediaErr, "currentT:", currentT, "isSeeking:", isSeeking);

                // البث المتواصل (.ts): mpegts.js يتولى إعادة الاتصال والرجوع لـ m3u8 بنفسه (تعيين المصدر هنا
                // يفتح اتصالاً ثانياً بالرابط نفسه بلا mpegts)
                if (window.mpegtsInstance) {
                    try { player.error(null); } catch (e) { }
                    return;
                }

                // إزالة شاشة الخطأ السوداء فوراً من المشغل حتى لا تومض رسالة الخطأ على الشاشة
                try {
                    player.error(null);
                } catch (e) { }

                // إذا حدث الخطأ أثناء التقديم (Seeking) أو أثناء تشغيل الفيديو بالفعل
                const midSeek = isSeeking || (player && player.seeking && player.seeking());
                if (midSeek || currentT > 1 || lastStableTime > 1) {
                    if (seekRecoveryCount < SEEK_RECOVERY_DELAYS.length) {
                        const wait = SEEK_RECOVERY_DELAYS[seekRecoveryCount++];
                        console.warn(`[SeekRecovery] Attempt #${seekRecoveryCount} after ${wait}ms`);
                        try { if (window.MizoStreamStats) window.MizoStreamStats.reconnect(); } catch (e) { }

                        if (typeof showToast === 'function') {
                            showToast(midSeek ? 'جاري استكمال البث وتجاوز انقطاع التقديم...' : 'انقطع الاتصال، جاري إعادة الاتصال تلقائياً...', 'info', 2000);
                        }

                        // التقديم الجاري فقط يرجع لهدف التقديم؛ غير ذلك آخر موضع مشاهدة فعلي
                        const targetTime = (midSeek && seekTargetTime) ? seekTargetTime : (currentT > 1 ? currentT : lastStableTime);
                        if (type !== 'live' && targetTime > 5) {
                            try { localStorage.setItem(progressKey, targetTime); } catch (e) { }
                        }

                        setTimeout(() => {
                            if (playToken !== mizoPlayToken || window.vjsPlayer !== player) return; // أُغلق أو شُغّل غيره
                            try {
                                const again = (type !== 'live' && window.MizoWatchMode && window.MizoWatchMode.vodSrc) ? window.MizoWatchMode.vodSrc(playUrl) : playUrl;
                                player.src({ src: again, type: mimeType });
                                player.one('loadedmetadata', function () {
                                    if (targetTime > 0) {
                                        player.currentTime(targetTime);
                                    }
                                    player.play().catch(() => { });
                                });
                            } catch (e) {
                                console.error("Seek recovery error:", e);
                            }
                        }, wait);

                        return; // منع هدم المشغل تماماً
                    }
                    if (type !== 'live' && lastStableTime > 1) {
                        // الفيلم كان شغالاً: الانقطاع من الإنترنت لا من صيغة الملف، فلا نجرّب امتدادات أخرى
                        // (كانت تفتحه من الصفر). الموضع محفوظ، ويكمل منه عند تشغيله من جديد.
                        mizoReleaseVideos();
                        if (typeof showToast === 'function') {
                            showToast('انقطع الإنترنت ولم يعد — أغلق المشغل وأعد تشغيله بعد عودته، وسيكمل من الموضع نفسه', 'warning', 8000);
                        }
                        return;
                    }
                }

                triggerFallback();
            });
        } catch (e) {
            console.error("VideoJS Error:", e);
            triggerFallback();
        }
    }

    // دالة محاولة الروابط البديلة إذا فشل الرابط الأول
    function triggerFallback() {
        if (fallbackTimer) return;
        if (playToken !== mizoPlayToken) return; // أُغلق المشغل أو بدأ تشغيل آخر

        const isInitialStartError = !window.vjsPlayer || !window.vjsPlayer.currentTime || window.vjsPlayer.currentTime() <= 0.5;

        /*
         * رفض "مشغول" (403 وأخواتها): الملف موجود لكن اللوحة ذات الاتصال الواحد ما زالت تحسب اتصال
         * الحلقة السابقة. عنصر الفيديو لا يكشف رمز HTTP، فكان المشغل يظنه امتداداً خاطئاً ويجرّب
         * mkv وavi وts ثم يستسلم برسالة خطأ دون أن يعيد الملف الصحيح بعد أن تُفرج اللوحة عنه
         * (مثبت بسيرفر اختبار 30/9/2026). نفحص الرمز بطلب صغير واحد: المشغول يُعاد بهدوء (مثل
         * مشغل أندرويد)، والمفقود فقط ينتقل للامتداد التالي.
         */
        const failedUrl = urlQueue[currentTryIndex];
        if (isInitialStartError && type !== 'live' && !localFileUrl && /^https?:/i.test(failedUrl || '')
            && busyRetries < MIZO_BUSY_DELAYS.length) {
            fallbackTimer = -1; // يمنع الدخول المتكرر أثناء الفحص والانتظار
            // أثناء الانشغال نعيد الفحص الصغير وحده (طلب بايت واحد)، لا المشغل كله (طلبان كاملان)،
            // ونفتح الفيديو مرة واحدة حين تُفرج اللوحة؛ وإن صار الرد "مفقود" ننتقل للامتداد التالي.
            const decide = (status) => {
                if (playToken !== mizoPlayToken) { fallbackTimer = null; return; }
                if ((status === 401 || status === 403) && mizoSubscriptionExpired()) {
                    // لا انتظار ولا امتدادات أخرى: السبب الحقيقي يظهر للمشترك
                    fallbackTimer = null;
                    mizoReleaseVideos();
                    if (typeof showToast === 'function') showToast('انتهى اشتراكك في هذا السيرفر — جدّده ثم أعد التشغيل', 'error', 8000);
                    return;
                }
                if (mizoIsBusyStatus(status) && busyRetries < MIZO_BUSY_DELAYS.length) {
                    const wait = MIZO_BUSY_DELAYS[busyRetries++];
                    if (busyRetries === 1 && typeof showToast === 'function') {
                        showToast(status >= 500 ? 'في السيرفر عطل مؤقت (' + status + ')، جاري إعادة المحاولة...'
                            : 'السيرفر ما زال مشغولاً بالحلقة السابقة، جاري إعادة المحاولة...', 'info');
                    }
                    console.warn(`السيرفر مشغول (${status})، فحص نفس الرابط بعد ${wait}ms`);
                    fallbackTimer = setTimeout(() => mizoProbeStatus(failedUrl).then(decide), wait);
                } else if (busyRetries > 0 && status >= 200 && status < 300) {
                    fallbackTimer = null;
                    initSelectedPlayer(failedUrl); // أُفرج عن الاتصال: الملف الصحيح نفسه
                } else {
                    fallbackTimer = null;
                    advanceToNextUrl(isInitialStartError);
                }
            };
            mizoProbeStatus(failedUrl).then(decide);
            return;
        }
        advanceToNextUrl(isInitialStartError);
    }

    function advanceToNextUrl(isInitialStartError) {
        /*
         * فاصل متزايد بين الروابط البديلة (1 ثم 2 ثم 3 ثم 4 ثوانٍ). كان 0.4 ثانية ثابتة، فالفيلم الذي
         * يرفضه السيرفر يُطلب بخمس صيغ في أقل من ثانيتين — نفس رشقة الطلبات المرفوضة التي أُثبت
         * في مشغل أندرويد أنها تجعل اللوحة تحظر الـIP.
         */
        const delayMs = isInitialStartError ? Math.min(1000 * (currentTryIndex + 1), 4000) : 1500;

        fallbackTimer = setTimeout(() => {
            fallbackTimer = null;
            if (playToken !== mizoPlayToken) return;

            currentTryIndex++;
            if (currentTryIndex < urlQueue.length) {
                console.warn(`الرابط لم يبدأ، تجربة الصيغة البديلة (${currentTryIndex + 1}/${urlQueue.length}): ${urlQueue[currentTryIndex]}`);
                initSelectedPlayer(urlQueue[currentTryIndex]);
            } else {
                console.error("تم استنفاد جميع المحاولات والروابط.");
                try { if (window.MizoStreamStats) window.MizoStreamStats.failed(busyRetries > 0); } catch (e) { }
                if (window.hlsInstance) {
                    try { window.hlsInstance.destroy(); } catch (e) { }
                    window.hlsInstance = null;
                }
                mizoReleaseVideos();
                if (window.vjsPlayer) {
                    try { window.vjsPlayer.dispose(); } catch (e) { }
                    window.vjsPlayer = null;
                }
                const parent = isFullscreenModal ? document.getElementById('fullscreenVideoContainer') : document.getElementById('livePlayerWrapper');
                if (parent) {
                    parent.innerHTML = `
                        <div class="empty-state" style="padding: 40px 20px; text-align: center; color: #fff;">
                            <div style="font-size: 50px; color: #f59e0b; margin-bottom: 15px;"><i class="fas fa-film"></i></div>
                            <h3 style="margin-bottom: 10px; font-size: 22px;">تعذر تشغيل هذا المقطع داخل المشغل المدمج</h3>
                            <p style="color: #cbd5e1; font-size: 15px; max-width: 480px; margin: 0 auto 25px auto; line-height: 1.6;">
                                لم يتمكن المشغل الداخلي من قراءة هذا الملف من السيرفر، يمكنك تجربة تشغيله في مشغل خارجي.
                            </p>
                            <button id="btnFallbackExternalPlay" style="background: linear-gradient(135deg, #f4c242, #d4a017); color: #111; border: none; padding: 14px 32px; font-size: 17px; font-weight: bold; border-radius: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 10px; box-shadow: 0 4px 20px rgba(244,194,66,0.4);">
                                <i class="fas fa-play"></i> تشغيل عبر مشغل خارجي (VLC)
                            </button>
                            <div style="margin-top: 14px;">
                                <button id="btnReportPlayIssue" class="mzfb-report-btn" type="button">
                                    ⚠️ أبلغ عن المشكلة
                                </button>
                            </div>
                        </div>
                    `;
                    // زر "أبلغ عن المشكلة": يفتح "رأيك يهمنا" والاسم والنوع جاهزان
                    const repBtn = document.getElementById('btnReportPlayIssue');
                    if (repBtn) {
                        repBtn.onclick = () => {
                            if (!window.MizoFeedback) return;
                            window.MizoFeedback.open({
                                category: 'stream',
                                contentType: type === 'live' ? 'live' : (type === 'series' ? 'series' : 'movie'),
                                contentName: name || '',
                                issue: 'لا تفتح'
                            });
                        };
                    }
                    const fbBtn = document.getElementById('btnFallbackExternalPlay');
                    if (fbBtn) {
                        fbBtn.onclick = () => {
                            if (window.AlMeZ0App && typeof window.AlMeZ0App.openInExternalPlayer === 'function') {
                                window.AlMeZ0App.openInExternalPlayer(baseStreamUrl, name);
                            } else {
                                window.location.href = `vlc://${baseStreamUrl}`;
                            }
                        };
                    }
                }
            }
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
    if (raw === undefined || raw === null || raw === '' || raw === '0' || raw === 0) {
        return 'غير متوفر';
    }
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
            if (data && data.user_info) {
                state.userInfo = data.user_info;
                sessionStorage.setItem('sp_user', JSON.stringify(data.user_info));
                renderProfileFields(data.user_info);
                // تاريخ الانتهاء تغيّر (تجديد أو إيقاف): يُحدَّث في حساب العميل
                try {
                    const accId = localStorage.getItem('sp_active_acc_id');
                    const acc = (typeof getSavedAccounts === 'function' ? getSavedAccounts() : []).find(a => a.id === accId);
                    if (acc && window.MizoSubs) {
                        acc.userInfo = data.user_info;
                        if (typeof saveAccountToStorage === 'function') saveAccountToStorage(acc);
                        window.MizoSubs.sync(acc);
                    }
                } catch (e) { }
            }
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
            statusText = 'معطل';
            typeText = 'حساب غير نشط';
        } else {
            statusText = user.status;
            typeText = user.status;
        }
    }

    if (statusEl) {
        statusEl.innerText = statusText;
        if (user.status && String(user.status).toLowerCase() === 'expired') {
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
        createdEl.innerText = formatSubscriptionDate(rawCreated);
    }

    // Expire Date (تاريخ انتهاء الاشتراك)
    const rawExp = (user.exp_date !== undefined && user.exp_date !== null) ? user.exp_date :
        (user.expiration_date !== undefined && user.expiration_date !== null) ? user.expiration_date :
            (user.expiry_date !== undefined && user.expiry_date !== null) ? user.expiry_date : user.expire_date;
    const expEl = document.getElementById('profileExpAt');
    if (expEl && rawExp !== undefined) {
        expEl.innerText = formatSubscriptionDate(rawExp);
    }

    // Sync preferred player dropdown (Default to hlsjs for super fast live streams)
    let prefPlayer = localStorage.getItem('sp_preferred_player');
    if (!prefPlayer || prefPlayer === 'artplayer') {
        prefPlayer = 'hlsjs';
        localStorage.setItem('sp_preferred_player', 'hlsjs');
    }
    const sel = document.getElementById('playerEngineSelect');
    if (sel) {
        sel.value = prefPlayer;
    }
}

function onPlayerEngineChange(val) {
    localStorage.setItem('sp_preferred_player', val);
    const names = {
        'videojs': 'Video.js (ممتاز للبث والأفلام)',
        'hlsjs': 'hls.js (مخصص للبث المباشر فقط)',
        'mediaelement': 'MediaElement.js',
        'flowplayer': 'Flow Player'
    };
    showToast(`تم اختيار: ${names[val] || val}`, 'success');
}

const fetchCache = {};
// ==========================================
// تعديل: تقليل مدة الكاش إلى 15 دقيقة فقط
// ==========================================
const CACHE_TTL_MS = 15 * 60 * 1000;

function formatRelativeTimeArabic(ts) {
    if (!ts || ts <= 0) return 'الآن';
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

// دالة تحديث حالة شاشات التحديث على الكروت (نمط مارفل)
function setCardSyncState(type, syncState, timestamp = null) {
    const key = type === 'live' ? 'Live' : (type === 'vod' ? 'Vod' : 'Series');
    const overlay = document.getElementById('overlay' + key);
    const statusBox = document.getElementById('statusBox' + key);
    const btn = document.getElementById('btnRefresh' + key);

    if (syncState === 'updating') {
        if (overlay) {
            overlay.classList.remove('hidden', 'waiting');
        }
        if (btn) btn.classList.add('updating');
        if (statusBox) {
            statusBox.innerHTML = `<span class="card-sync-indicator updating"><i class="fas fa-circle-notch fa-spin"></i> جاري التحديث...</span>`;
        }
    } else if (syncState === 'waiting') {
        if (overlay) {
            overlay.classList.remove('hidden');
            overlay.classList.add('waiting');
        }
        if (btn) btn.classList.remove('updating');
        if (statusBox) {
            statusBox.innerHTML = `<span class="card-sync-indicator waiting"><i class="far fa-clock"></i> في الانتظار...</span>`;
        }
    } else { // 'idle' or 'done'
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.classList.remove('waiting');
        }
        if (btn) btn.classList.remove('updating');
        const ts = timestamp || parseInt(localStorage.getItem('sp_last_updated_' + type) || '0', 10);
        if (statusBox) {
            statusBox.innerHTML = `<span class="card-update-text">آخر تحديث: <span id="lastUpdated${key}">${formatRelativeTimeArabic(ts)}</span></span>`;
        }
    }
}

function updateCardTimestamps() {
    if (isSequentialSyncRunning) return;

    ['live', 'vod', 'series'].forEach(type => {
        const key = type === 'live' ? 'Live' : (type === 'vod' ? 'Vod' : 'Series');
        const el = document.getElementById('lastUpdated' + key);
        if (el) {
            const ts = parseInt(localStorage.getItem('sp_last_updated_' + type) || '0', 10);
            const label = formatRelativeTimeArabic(ts);
            if (el.textContent !== label) el.textContent = label;
        }
    });
}

// تحديث التوقيتات النسبية كل 15 ثانية تلقائياً
function refreshVisibleTimestamps() {
    if (!document.hidden && currentScreenId === 'dashboard-screen') updateCardTimestamps();
}
setInterval(refreshVisibleTimestamps, 15000);
document.addEventListener('visibilitychange', refreshVisibleTimestamps);

let isSequentialSyncRunning = false;

// 💡 نظام التحديث التلقائي المتسلسل الإجباري عند كل دخول للمشغل (بشكل منفرد ونمط مارفل تماماً)
/** هل مرّت ساعتان على آخر تحديث لإحدى الباقات؟ (نفس قاعدة أندرويد: OPEN_REFRESH_AFTER_MS) */
const PACKAGES_STALE_AFTER_MS = 2 * 60 * 60 * 1000;
function packagesStale() {
    const types = ['live', 'vod', 'series'];
    for (const t of types) {
        const last = parseInt(localStorage.getItem('sp_last_updated_' + t) || '0', 10);
        if (!last || Date.now() - last > PACKAGES_STALE_AFTER_MS) return true;
    }
    return false;
}

async function runSequentialAutoSync() {
    if (isSequentialSyncRunning) return;

    // التحديث الإجباري في كل فتح كان يُغرق لوحة السيرفر بستة طلبات ثقيلة فيُحظر الـIP.
    // القاعدة الآن كأندرويد: إجباري عند دخول أو تبديل حساب فقط، أو إن تجاوز الكاش ساعتين.
    let accountChanged = false;
    try {
        accountChanged = sessionStorage.getItem('sp_account_changed') === '1';
        if (accountChanged) sessionStorage.removeItem('sp_account_changed');
    } catch (e) { }
    if (!accountChanged && !packagesStale()) {
        if (typeof updateCardTimestamps === 'function') updateCardTimestamps();
        return;
    }

    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    if (!host || !state.username || !state.password) {
        updateCardTimestamps();
        return;
    }

    isSequentialSyncRunning = true;

    // مسح الكاش لإجبار السيرفر على إرسال أحدث البيانات لحظياً
    for (const key in fetchCache) {
        delete fetchCache[key];
    }

    const categories = [
        { type: 'live', action: 'get_live_categories', streams: 'get_live_streams', name: 'البث المباشر' },
        { type: 'vod', action: 'get_vod_categories', streams: 'get_vod_streams', name: 'الأفلام' },
        { type: 'series', action: 'get_series_categories', streams: 'get_series', name: 'المسلسلات' }
    ];

    // المرحلة الأولى: وضع الأولى في جاري التحديث، والأخريين في الانتظار (مطابق لصورة مارفل)
    setCardSyncState('live', 'updating');
    setCardSyncState('vod', 'waiting');
    setCardSyncState('series', 'waiting');

    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);

    for (let i = 0; i < categories.length; i++) {
        const cat = categories[i];

        // ضع البطاقة الحالية في جاري التحديث
        setCardSyncState(cat.type, 'updating');

        // ضع البطاقات اللاحقة في وضع الانتظار
        for (let j = i + 1; j < categories.length; j++) {
            setCardSyncState(categories[j].type, 'waiting');
        }

        try {
            await dropStreamsCache(cat.type);
            const url = `${host}/player_api.php?username=${user}&password=${pass}&action=${cat.action}`;
            // الأقسام والقائمة معاً: طلبان متزامنان فقط، وهو سقف بوابة اللوحة نفسه (كالتحديث
            // اليدوي)، والباقات الثلاث تبقى متسلسلة. كان الطلبان متتاليين فيتضاعف الانتظار.
            await Promise.all([
                proxyFetch(url, false),
                (cat.streams && typeof getAllStreamsForType === 'function')
                    ? getAllStreamsForType(cat.type, cat.streams).catch(() => { })
                    : Promise.resolve()
            ]);
            const now = Date.now();
            localStorage.setItem('sp_last_updated_' + cat.type, String(now));
            setCardSyncState(cat.type, 'idle', now);
        } catch (err) {
            console.warn(`[AutoSync] Error updating ${cat.name}`, err);
            const now = Date.now();
            setCardSyncState(cat.type, 'idle', now);
        }

        // مهلة بصرية قصيرة بين البطاقات فقط، لا بعد الأخيرة (كانت 350ms بعد كل واحدة)
        if (i < categories.length - 1) await new Promise(resolve => setTimeout(resolve, 120));
    }

    isSequentialSyncRunning = false;
    updateCardTimestamps();
}

/**
 * يُسقط كاش قائمة نوع واحد (من الذاكرة ومن القرص) حتى يُجلب من السيرفر فعلاً.
 * التحديث التلقائي كان يمسح كاش الأقسام وحده، فتُقرأ قوائم القنوات والأفلام من نسخة
 * القرص (صالحة 12 ساعة) وتُعلَّم البطاقة "آخر تحديث: الآن" والمحتوى الجديد لا يظهر.
 */
async function dropStreamsCache(type) {
    try {
        const streamsAction = type === 'live' ? 'get_live_streams' : (type === 'vod' ? 'get_vod_streams' : 'get_series');
        const streamsKey = `${mizoCacheUser()}_${streamsAction}`;
        delete globalStreamsCache[streamsKey];
        delete globalStreamsInFlight[streamsKey];
        const db = await openPersistCacheDb();
        if (db) {
            await new Promise(function (resolve) {
                const tx = db.transaction(PERSIST_CACHE_STORE, 'readwrite');
                tx.objectStore(PERSIST_CACHE_STORE).delete(streamsKey);
                tx.oncomplete = tx.onerror = tx.onabort = function () { resolve(); };
            });
        }
    } catch (e) { }
}

async function manualRefreshCategory(type, event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    if (!host || !state.username || !state.password) return;

    setCardSyncState(type, 'updating');

    for (const key in fetchCache) {
        delete fetchCache[key];
    }

    // إصلاح مهم: زر التحديث كان يمسح كاش الأقسام فقط ولا يمسح كاش قوائم القنوات/الأفلام/المسلسلات،
    // فكانت الإضافات الجديدة على السيرفر لا تظهر للمستخدم حتى بعد الضغط على "تحديث".
    await dropStreamsCache(type);

    let action = 'get_live_categories';
    let typeName = 'البث المباشر';
    if (type === 'vod') { action = 'get_vod_categories'; typeName = 'الأفلام'; }
    if (type === 'series') { action = 'get_series_categories'; typeName = 'المسلسلات'; }

    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);

    try {
        const url = `${host}/player_api.php?username=${user}&password=${pass}&action=${action}`;

        // تحديث فعلي كامل: نجلب الأقسام والقوائم معاً من السيرفر مباشرة (بدون كاش)،
        // بدل الاكتفاء بمسح الذاكرة المؤقتة كما كان سابقاً
        const streamsAction = type === 'live' ? 'get_live_streams' : (type === 'vod' ? 'get_vod_streams' : 'get_series');

        const [, freshStreams] = await Promise.all([
            proxyFetch(url, false),
            getAllStreamsForType(type === 'live' ? 'live' : (type === 'vod' ? 'vod' : 'series'), streamsAction)
        ]);

        const now = Date.now();
        localStorage.setItem('sp_last_updated_' + type, String(now));
        setCardSyncState(type, 'idle', now);

        // تحديث الواجهة المعروضة حالياً إن كانت تخص نفس النوع، حتى يرى المستخدم الجديد فوراً
        try {
            if (currentScreenId === 'live-screen' && type === 'live') {
                loadCategories('get_live_categories', 'live');
            } else if (currentScreenId === 'vod-screen' &&
                ((type === 'vod' && state.activeTab === 'movies') || (type === 'series' && state.activeTab === 'series'))) {
                loadCategories(type === 'vod' ? 'get_vod_categories' : 'get_series_categories', state.activeTab);
            }
        } catch (e) { }

        // تحديث عدّاد عناصر الباقة على البطاقة إن كان متاحاً
        try {
            if (typeof updateCardItemsCount === 'function' && Array.isArray(freshStreams)) {
                updateCardItemsCount(type, freshStreams.length);
            }
        } catch (e) { }

        if (typeof showToast === 'function') {
            const count = Array.isArray(freshStreams) ? freshStreams.length : 0;
            // في الوسط ولمدة أطول (زي رسالة الأندرويد): في الزاوية كانت أزرار البرنامج تغطيها وتختفي بسرعة
            showToast(count > 0
                ? `تم تحديث باقة ${typeName} بنجاح (${count.toLocaleString('en-US')} عنصر)`
                : `تم تحديث باقة ${typeName} بنجاح`, 'success', { position: 'top', timer: 4500 });
        }
    } catch (e) {
        console.warn('Manual refresh failed', e);
        const now = Date.now();
        setCardSyncState(type, 'idle', now);
        if (typeof showToast === 'function') {
            showToast(`تعذر تحديث باقة ${typeName}`, 'warning', { position: 'top', timer: 4500 });
        }
    }
}

function forceRefreshData() {
    for (const key in fetchCache) {
        delete fetchCache[key];
    }
    for (const key in globalStreamsCache) {
        delete globalStreamsCache[key];
    }
    for (const key in globalStreamsInFlight) {
        delete globalStreamsInFlight[key];
    }
    // مسح الكاش الدائم أيضاً حتى يكون "تحديث كامل" فعلياً من السيرفر
    clearPersistCache();
    showToast('جاري التحديث...', 'info');
    if (currentScreenId === 'vod-screen') {
        loadCategories(state.activeTab === 'movies' ? 'get_vod_categories' : 'get_series_categories', state.activeTab);
    } else if (currentScreenId === 'live-screen') {
        loadCategories('get_live_categories', 'live');
    } else {
        loadProfileData();
    }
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

/** نفس fetch لكن عبر البوابة. يُستعمل لكل ما يذهب إلى لوحة السيرفر دون استثناء. */
function panelFetch(url, options) {
    return new Promise(function (resolve, reject) {
        panelWaitQueue.push(function () {
            var done = function () {
                panelActiveCount--;
                panelGatePump();
            };
            fetch(url, options).then(function (res) {
                done();
                resolve(res);
            }, function (err) {
                done();
                // تعذّر الوصول للسيرفر: ربما غيّر المدير هوسته للتو، فنجلب القائمة (مرة في الدقيقة)
                try { mzRefreshServerHosts(60 * 1000); } catch (e) { }
                reject(err);
            });
        });
        panelGatePump();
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
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.message || `HTTP ${res.status}`);
        }
        const data = await res.json();
        if (data && data.error) {
            throw new Error(data.message || 'API error');
        }
        return data;
    });

    if (useCache) {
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
// 1. دالة تحميل الأقسام (مصححة)
// ==========================================
async function loadCategories(action, type) {
    if (type === 'movies') type = 'vod';
    const catalog = ++catalogRevision;
    const owner = mizoCacheUser();
    clearCatalogItems();
    const initial = streamRevision;
    showCatalogLoading(type);
    const selections = new Map();
    function bindCategory(el, id, name) {
        function select(keepSearch) {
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
            const action = type === 'live' ? 'get_live_streams' : type === 'vod' ? 'get_vod_streams' : 'get_series';
            loadStreams(action, id, type, keepSearch);
        }
        selections.set(el, select);
        el.onclick = () => select(false);
    }
    currentSortContext = type;
    const valid = () => catalog === catalogRevision && owner === mizoCacheUser();
    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);
    const url = `${host}/player_api.php?username=${user}&password=${pass}&action=${action}`;

    let container = '';
    if (type === 'live') {
        container = document.getElementById('liveCategories');
    } else {
        container = document.getElementById('vodCategories');
    }
    container.innerHTML = '';

    const effectiveType = (type === 'movies') ? 'vod' : type;
    const favsList = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_' + effectiveType)) || '[]');
    const contList = JSON.parse(localStorage.getItem(mizoAccKey('sp_continue_' + effectiveType)) || '[]');
    const favsCount = favsList.length;
    const contCount = contList.length;

    // استرجاع العدادات المحفوظة محلياً لضمان ظهور الأرقام فوراً وبدون أي تأخير
    const countsCacheKey = 'sp_counts_' + mizoCacheUser() + '_' + effectiveType;
    let cachedCounts = {};
    try {
        cachedCounts = JSON.parse(localStorage.getItem(countsCacheKey) || '{}');
    } catch (e) { }

    let specialCats = [
        { id: 'all', name: 'الكل', count: (cachedCounts['all'] !== undefined && cachedCounts['all'] !== '') ? cachedCounts['all'] : '' },
        { id: 'favs', name: 'المفضلة', count: favsCount > 0 ? favsCount : (cachedCounts['favs'] !== undefined ? cachedCounts['favs'] : 0) },
        { id: 'continue', name: 'متابعة المشاهدة', count: contCount > 0 ? contCount : (cachedCounts['continue'] !== undefined ? cachedCounts['continue'] : 0) },
        { id: 'recent', name: 'المضافة حديثاً', count: cachedCounts['recent'] || 20 },
        { id: 'moments', name: '⭐ لحظاتي', count: window.MizoMoments ? window.MizoMoments.count() : 0 }
    ];

    if (effectiveType === 'live') {
        specialCats = specialCats.filter(c => c.id !== 'continue' && c.id !== 'recent' && c.id !== 'moments');
    }

    specialCats.forEach(cat => {
        const el = document.createElement('div');
        el.className = 'list-item special-category';
        const displayVal = cat.count !== '' ? cat.count : '';
        el.innerHTML = `
            <span class="cat-name">${mzEsc(cat.name)}</span>
            <span class="cat-count" data-cat-id="${mzEsc(cat.id)}">${displayVal}</span>
        `;
        bindCategory(el, cat.id, cat.name);
        container.appendChild(el);
    });

    try {
        const categories = await proxyFetch(url);
        if (!valid()) return;

        categories.forEach(cat => {
            const rawName = (cat.category_name || '').trim().toUpperCase();
            if (rawName === 'LAST ADDED' || rawName === 'المضافة حديثاً' || rawName === 'المضاف حديثا') {
                return; // تجنب تكرار خانة المضافة حديثاً لأنها أصبحت خانة خاصة أساسية ثابتة
            }

            const el = document.createElement('div');
            el.className = 'list-item';
            let apiCount = undefined;
            const countKeys = ['count', 'stream_count', 'series_count', 'channel_count', 'num', 'total', 'total_items'];
            for (let ci = 0; ci < countKeys.length; ci++) {
                const val = cat[countKeys[ci]];
                if (val !== undefined && val !== null) { apiCount = val; break; }
            }
            const displayCount = (apiCount !== undefined && apiCount !== null && apiCount !== '')
                ? apiCount
                : ((cachedCounts[cat.category_id] !== undefined && cachedCounts[cat.category_id] !== null) ? cachedCounts[cat.category_id] : '');

            if (apiCount !== undefined && apiCount !== null && apiCount !== '') {
                cachedCounts[cat.category_id] = apiCount;
            }

            el.innerHTML = `
                <span class="cat-name">${mzEsc(cat.category_name)}</span>
                <span class="cat-count" data-cat-id="${mzEsc(cat.category_id)}">${displayCount}</span>
            `;
            bindCategory(el, cat.category_id, cat.category_name);
            container.appendChild(el);
        });

        try {
            localStorage.setItem(countsCacheKey, JSON.stringify(cachedCounts));
        } catch (e) { }

        setTimeout(() => {
            if (valid()) fetchCategoryCounts(type, container.id, catalog, owner);
        }, 1200);

        if (streamRevision !== initial) return;
        const savedCatId = sessionStorage.getItem('sp_active_cat_' + type);
        let defaultClicked = false;

        // فتح الأفلام والمسلسلات يبدأ دائماً من "المضافة حديثاً" (القسم المحفوظ يُضبط إلى
        // recent عند الضغط على البطاقة). كان recent مستثنى هنا فيُفتح أول قسم عادي بدلاً منه.
        if (savedCatId) {
            const savedCatEl = Array.from(container.querySelectorAll('.list-item')).find(el => {
                const countSpan = el.querySelector('.cat-count');
                return countSpan && countSpan.getAttribute('data-cat-id') === String(savedCatId);
            });
            if (savedCatEl) {
                selections.get(savedCatEl)(!!searchTerm);
                defaultClicked = true;
            }
        }

        if (!defaultClicked) {
            // فتح أول قسم فعلي مباشر يحتوي على محتويات سريعة التحميل
            const firstReal = container.querySelector('.list-item:not(.special-category)') || container.querySelector('.list-item');
            if (firstReal) {
                selections.get(firstReal)(!!searchTerm);
                defaultClicked = true;
            }
        }
    } catch (e) {
        if (!valid() || streamRevision !== initial) return;
        showCatalogFailure(type, () => loadCategories(action, type));
        console.error("Load Categories Error:", e);
        container.innerHTML = '<div class="empty-state">فشل في تحميل الأقسام</div>';
    }
}

// ==========================================
// 2. محرك كاش وتنسيق طلبات البث الموحد (Shared Streams Cache Engine)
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
const globalStreamsCache = {};
const globalStreamsInFlight = {};

// ==========================================
// كاش دائم على القرص (IndexedDB) لقوائم القنوات والأفلام والمسلسلات
// ------------------------------------------
// المشكلة السابقة: الكاش كان في الذاكرة فقط ولمدة 10 دقائق، أي أن كل فتح جديد للتطبيق
// (وكل 10 دقائق أثناء الاستخدام) كان يعيد تحميل كامل قوائم السيرفر من جديد
// (عشرات آلاف العناصر = استهلاك بيانات كبير جداً وبطء واضح في الفتح).
// الحل: تخزين القوائم على القرص داخل التطبيق لتبقى بعد إغلاقه، مع تحديثها دورياً
// أو فور ضغط المستخدم على زر تحديث الباقة.
// ==========================================
const PERSIST_CACHE_DB = 'almezo_streams_cache';
const PERSIST_CACHE_STORE = 'catalogs';
const PERSIST_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 ساعة
const MEMORY_CACHE_TTL_MS = 10 * 60 * 1000;       // 10 دقائق (الذاكرة السريعة)

function openPersistCacheDb() {
    return new Promise((resolve) => {
        try {
            if (!window.indexedDB) return resolve(null);
            const req = indexedDB.open(PERSIST_CACHE_DB, 1);
            req.onupgradeneeded = () => {
                try {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(PERSIST_CACHE_STORE)) {
                        db.createObjectStore(PERSIST_CACHE_STORE);
                    }
                } catch (e) { }
            };
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        } catch (e) {
            resolve(null);
        }
    });
}

async function readPersistCache(key) {
    try {
        const db = await openPersistCacheDb();
        if (!db) return null;
        return await new Promise((resolve) => {
            try {
                const tx = db.transaction(PERSIST_CACHE_STORE, 'readonly');
                const req = tx.objectStore(PERSIST_CACHE_STORE).get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    } catch (e) {
        return null;
    }
}

async function writePersistCache(key, data) {
    try {
        const db = await openPersistCacheDb();
        if (!db) return;
        const tx = db.transaction(PERSIST_CACHE_STORE, 'readwrite');
        tx.objectStore(PERSIST_CACHE_STORE).put({ data: data, time: Date.now() }, key);
    } catch (e) { }
}

async function clearPersistCache() {
    try {
        const db = await openPersistCacheDb();
        if (!db) return;
        const tx = db.transaction(PERSIST_CACHE_STORE, 'readwrite');
        tx.objectStore(PERSIST_CACHE_STORE).clear();
    } catch (e) { }
}
window.clearPersistCache = clearPersistCache;

async function getAllStreamsForType(type, action) {
    const cacheKey = `${mizoCacheUser()}_${action}`;

    // 1) الذاكرة السريعة (نفس الجلسة)
    if (globalStreamsCache[cacheKey] && Array.isArray(globalStreamsCache[cacheKey].data)) {
        if (Date.now() - globalStreamsCache[cacheKey].time < MEMORY_CACHE_TTL_MS) {
            return globalStreamsCache[cacheKey].data;
        }
    }

    if (globalStreamsInFlight[cacheKey]) {
        return await globalStreamsInFlight[cacheKey];
    }

    // 2) الكاش الدائم على القرص (يبقى بعد إغلاق التطبيق = بلا استهلاك بيانات جديد)
    try {
        const persisted = await readPersistCache(cacheKey);
        if (persisted && Array.isArray(persisted.data) && persisted.data.length > 0 &&
            (Date.now() - persisted.time) < PERSIST_CACHE_TTL_MS) {
            globalStreamsCache[cacheKey] = { data: persisted.data, time: Date.now() };
            return persisted.data;
        }
    } catch (e) { }

    // 3) التحميل من السيرفر (أول مرة أو بعد انتهاء صلاحية الكاش أو بعد تحديث يدوي)
    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);
    const url = `${host}/player_api.php?username=${user}&password=${pass}&action=${action}`;

    globalStreamsInFlight[cacheKey] = proxyFetch(url).then(data => {
        const list = Array.isArray(data) ? data : [];
        globalStreamsCache[cacheKey] = { data: list, time: Date.now() };
        if (list.length > 0) {
            writePersistCache(cacheKey, list);
        }
        delete globalStreamsInFlight[cacheKey];
        return list;
    }).catch(err => {
        delete globalStreamsInFlight[cacheKey];
        throw err;
    });

    return await globalStreamsInFlight[cacheKey];
}

window.getAllStreamsForType = getAllStreamsForType;
window.globalStreamsCache = globalStreamsCache;
window.proxyFetch = proxyFetch;

async function getAllCategoriesForType(type) {
    let action = type === 'live' ? 'get_live_categories' : (type === 'vod' ? 'get_vod_categories' : 'get_series_categories');
    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);
    const url = `${host}/player_api.php?username=${user}&password=${pass}&action=${action}`;
    return await proxyFetch(url).catch(() => []);
}
window.getAllCategoriesForType = getAllCategoriesForType;

async function fetchCategoryCounts(type, containerId, catalog, owner) {
    let action = type === 'live' ? 'get_live_streams' : (type === 'vod' ? 'get_vod_streams' : 'get_series');

    try {
        const streams = await getAllStreamsForType(type, action);
        if (catalog !== catalogRevision || owner !== mizoCacheUser() || !Array.isArray(streams)) return;

        const counts = {};
        streams.forEach(s => {
            if (s.category_id) {
                counts[s.category_id] = (counts[s.category_id] || 0) + 1;
            }
            if (s.category_ids && Array.isArray(s.category_ids)) {
                s.category_ids.forEach(cid => {
                    counts[cid] = (counts[cid] || 0) + 1;
                });
            }
        });

        // حفظ كافة العدادات المحسوبة في التخزين المحلي لظهور فوري دائم
        const effectiveType = (type === 'movies') ? 'vod' : type;
        const favsList = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_' + effectiveType)) || '[]');
        const contList = JSON.parse(localStorage.getItem(mizoAccKey('sp_continue_' + effectiveType)) || '[]');
        const validFavs = streams.filter(s => favsList.includes(String(s.stream_id || s.series_id))).length;
        const validCont = streams.filter(s => contList.includes(String(s.stream_id || s.series_id))).length;

        counts['all'] = streams.length;
        counts['recent'] = Math.min(streams.length, RECENT_ITEMS_LIMIT);
        counts['favs'] = validFavs > 0 ? validFavs : (favsList.length > 0 ? favsList.length : 0);
        counts['continue'] = validCont > 0 ? validCont : (contList.length > 0 ? contList.length : 0);

        const allSpan = document.querySelector(`#${containerId} [data-cat-id="all"]`);
        if (allSpan) allSpan.innerText = counts['all'];

        const recentSpan = document.querySelector(`#${containerId} [data-cat-id="recent"]`);
        if (recentSpan) recentSpan.innerText = counts['recent'];

        const favSpan = document.querySelector(`#${containerId} [data-cat-id="favs"]`);
        if (favSpan) favSpan.innerText = counts['favs'];

        const contSpan = document.querySelector(`#${containerId} [data-cat-id="continue"]`);
        if (contSpan) contSpan.innerText = counts['continue'];

        for (const catId in counts) {
            const span = document.querySelector(`#${containerId} [data-cat-id="${catId}"]`);
            if (span) {
                const catNameEl = span.previousElementSibling;
                const text = catNameEl ? catNameEl.innerText.toLowerCase() : '';

                if (text.includes('حديث') || text.includes('recent') || text.includes('added') || text.includes('جديد')) {
                    span.innerText = Math.min(counts[catId], RECENT_ITEMS_LIMIT);
                } else {
                    span.innerText = counts[catId];
                }
            }
        }

        const countsCacheKey = 'sp_counts_' + mizoCacheUser() + '_' + effectiveType;
        try {
            const existing = JSON.parse(localStorage.getItem(countsCacheKey) || '{}');
            const merged = Object.assign(existing, counts);
            localStorage.setItem(countsCacheKey, JSON.stringify(merged));
        } catch (e) { }
    } catch (e) {
        console.error('Failed to fetch counts', e);
    }
}

// ==========================================
// 3. دالة تحميل المحتوى الفورية الذكية
// ==========================================
function showCatalogLoading(type) {
    catalogPending = true;
    catalogRetry = null;
    if (searchTerm) return;
    disposeCatalog();
    const grid = document.getElementById(type === 'live' ? 'liveChannels' : 'vodGrid');
    if (!grid) return;
    const title = type === 'live' ? 'القنوات' : type === 'series' ? 'المسلسلات' : 'الأفلام';
    grid.innerHTML = '<div role="status" style="grid-column:1/-1;text-align:center;padding:60px 0;color:white">' +
        '<i class="fas fa-spinner fa-spin" style="font-size:45px;color:#e5b935"></i>' +
        '<div style="font-size:22px;margin-top:15px">جاري تحميل ' + title + '...</div></div>';
    getScrollTarget(type).scrollTop = 0;
}

function showCatalogFailure(type, retry) {
    catalogPending = false;
    catalogRetry = retry;
    if (searchTerm) return;
    disposeCatalog();
    const container = document.getElementById(type === 'live' ? 'liveChannels' : 'vodGrid');
    if (!container) return;
    const retryHtml = `
        <div style="grid-column: 1 / -1; display:flex; flex-direction:column; align-items:center; justify-content:center; width:100%; height:100%; min-height:300px; color:#fff; text-align:center; padding: 20px;">
            <i class="fas fa-exclamation-triangle" style="font-size:50px; color:#ef4444; margin-bottom:16px;"></i>
            <span style="font-size:22px; font-weight:bold; margin-bottom:14px;">تعذر تحميل المحتوى حالياً</span>
            <button class="btn-primary" style="background:#22c55e; color:#fff; border:none; padding:12px 28px; border-radius:10px; font-weight:bold; cursor:pointer; font-size:16px;">
                <i class="fas fa-redo-alt"></i> إعادة المحاولة
            </button>
        </div>
    `;
    container.innerHTML = retryHtml;
    container.querySelector('button').onclick = retry;
}

function restoreCatalog(type) {
    searchResults = null;
    if (catalogPending) showCatalogLoading(type);
    else if (catalogRetry) showCatalogFailure(type, catalogRetry);
    else renderItems(currentItemsArray, type);
}

async function loadStreams(action, categoryId, type, keepSearch = false) {
    mzCatalogCat = String(categoryId || '');
    if (!keepSearch) clearCatalogItems();
    const request = keepSearch ? ++streamRevision : streamRevision;
    const owner = mizoCacheUser();
    const valid = () => request === streamRevision && owner === mizoCacheUser();
    currentSortContext = type;
    const specialIds = ['all', 'favs', 'continue', 'recent'];
    const cacheKey = `${mizoCacheUser()}_${action}`;

    showCatalogLoading(type);

    try {
        let items = [];
        // استخدام الكاش المشترك الفوري في حال كانت الباقة محملة أو جاري تحميلها أو لقسم خاص
        if (specialIds.includes(categoryId) || (globalStreamsCache[cacheKey] && Array.isArray(globalStreamsCache[cacheKey].data)) || globalStreamsInFlight[cacheKey]) {
            const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 15000));
            const allStreams = await Promise.race([getAllStreamsForType(type, action), timeoutPromise]);
            if (!valid()) return;
            if (specialIds.includes(categoryId)) {
                items = [...allStreams];
            } else {
                items = allStreams.filter(s => String(s.category_id) === String(categoryId) || (Array.isArray(s.category_ids) && s.category_ids.map(String).includes(String(categoryId))));
            }
        } else {
            const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
            const user = encodeURIComponent(state.username);
            const pass = encodeURIComponent(state.password);
            let url = `${host}/player_api.php?username=${user}&password=${pass}&action=${action}&category_id=${categoryId}`;
            let itemsRaw = await proxyFetch(url);
            if (!valid()) return;
            items = Array.isArray(itemsRaw) ? itemsRaw : [];
        }
        if (!Array.isArray(items)) {
            items = [];
        }

        const isRecentCategory = (name) => {
            if (!name) return false;
            const text = name.toLowerCase();
            return text.includes('حديث') || text.includes('recent') || text.includes('added') || text.includes('جديد');
        };

        const activeCat = document.querySelector(`#${type === 'live' ? 'liveCategories' : 'vodCategories'} .list-item.active .cat-name`);
        const catName = activeCat ? activeCat.innerText : '';
        if (type === 'live' && catName && !searchTerm) {
            const titleEl = document.getElementById('liveItemsCategoryTitle');
            if (titleEl) titleEl.innerText = catName;
        }

        const effectiveType = (type === 'movies') ? 'vod' : type;

        if (categoryId === 'favs') {
            const favs = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_' + effectiveType)) || '[]');
            items = items.filter(item => favs.includes(String(item.stream_id || item.series_id))).slice(0, 30);
        } else if (categoryId === 'continue') {
            const cont = JSON.parse(localStorage.getItem(mizoAccKey('sp_continue_' + effectiveType)) || '[]');
            items = items.filter(item => cont.includes(String(item.stream_id || item.series_id)));
            items.sort((a, b) => cont.indexOf(String(a.stream_id || a.series_id)) - cont.indexOf(String(b.stream_id || b.series_id)));
            items = items.slice(0, 30);
        } else if (categoryId === 'recent' || isRecentCategory(catName)) {
            items.sort((a, b) => {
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
                return parseAddedTime(b) - parseAddedTime(a);
            });
            items = items.slice(0, RECENT_ITEMS_LIMIT);
        }

        originalItemsArray = items;
        currentItemsArray = [...items];
        currentSortContext = type;

        const activeCatBadge = document.querySelector(`#${type === 'live' ? 'liveCategories' : 'vodCategories'} .list-item.active .cat-count`);
        if (activeCatBadge) {
            activeCatBadge.innerText = items.length;
        }

        // حفظ عداد هذا القسم فوراً في التخزين المحلي ليبقى ظاهراً دوماً
        try {
            const effectiveType = (type === 'movies') ? 'vod' : type;
            const cKey = 'sp_counts_' + mizoCacheUser() + '_' + effectiveType;
            const curCounts = JSON.parse(localStorage.getItem(cKey) || '{}');
            curCounts[categoryId] = items.length;
            if (categoryId === 'all') curCounts['all'] = items.length;
            localStorage.setItem(cKey, JSON.stringify(curCounts));
        } catch (e) { }

        catalogPending = false;
        if (!searchTerm) renderItems(currentItemsArray, type);
    } catch (e) {
        if (!valid()) return;
        console.error("Load Streams Error:", e);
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

function handleExternalPlayer(playerType, streamUrl, title) {
    if (playerType === 'vlc') {
        showToast('جاري فتح الرابط في VLC Player...', 'info');
        window.location.href = `vlc://${streamUrl}`;
    } else if (playerType === 'potplayer') {
        showToast('جاري فتح الرابط في PotPlayer...', 'info');
        window.location.href = `potplayer://${streamUrl}`;
    } else if (playerType === 'mx') {
        showToast('جاري فتح الرابط في MX Player...', 'info');
        window.location.href = `intent:${streamUrl}#Intent;package=com.mxtech.videoplayer.ad;type=video/*;end`;
    }
}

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

// اختصارات الكيبورد على الكمبيوتر (Escape للخروج من ملء الشاشة، و F للتبديل السريع)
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
    } else if ((e.key === 'f' || e.key === 'F') && !e.target.matches('input, textarea, select')) {
        const liveWrap = document.getElementById('livePlayerWrapper');
        if (liveWrap && currentStreamInfo && currentStreamInfo.type === 'live') {
            toggleLivePlayerFullscreen();
        }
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
    if (window.MizoDL) window.MizoDL.afterStream();
    if (window.vjsPlayer && currentStreamInfo && currentStreamInfo.type !== 'live') {
        try {
            const cur = window.vjsPlayer.currentTime();
            const dur = window.vjsPlayer.duration();
            if (dur > 0 && cur > 5 && (dur - cur) > 10) {
                localStorage.setItem(mizoAccKey(`sp_progress_${currentStreamInfo.type}_${currentStreamInfo.id}`), cur);
            }
        } catch (e) { }
    }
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

function refreshPlayer() {
    if (currentStreamInfo) {
        playStream(
            currentStreamInfo.id,
            currentStreamInfo.type,
            currentStreamInfo.extension,
            currentStreamInfo.name,
            currentStreamInfo.icon
        );
    }
}

// ==========================================
// نافذة إدخال كود السيرفر المخصصة للهواتف
// ==========================================
function openServerCodePrompt() {
    Swal.fire({
        title: 'أدخل كود السيرفر',
        input: 'text',
        inputPlaceholder: 'مثال: 123',
        inputValue: document.getElementById('serverCode').value, // لو كاتب شي مسبقاً يظهر له
        showCancelButton: true,
        confirmButtonText: 'تأكيد',
        cancelButtonText: 'إلغاء',
        background: '#141820',
        color: '#fff',
        inputAttributes: {
            inputmode: 'numeric',
            pattern: '[0-9]*',
            style: 'text-align: center; font-size: 26px; font-weight: bold; letter-spacing: 2px;'
        },
        customClass: {
            popup: 'almezo-swal-popup',
            confirmButton: 'almezo-swal-btn',
            input: 'input-field'
        }
    }).then((result) => {
        if (result.isConfirmed) {
            // نقل الرقم الذي كتبه المستخدم في النافذة إلى الصندوق الأساسي بالصفحة
            document.getElementById('serverCode').value = result.value.trim();
        }
    });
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
    const post = (url) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'q=' + encodeURIComponent(src)
    }).then(r => r.ok ? r.json() : null).then(mzParseTranslate);
    const tries = [
        () => post('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=ar'),
        () => src.length > 1800 ? null : fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ar&dt=t&q=' + encodeURIComponent(src))
            .then(r => r.ok ? r.json() : null).then(d => (d && Array.isArray(d[0])) ? d[0].map(x => (x && x[0]) || '').join('') : null),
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
// MOVIE DETAILS SCREEN (معدل بالنمط السينمائي)
// ==========================================
async function showMovieDetails(movieId, name, cover, ext) {
    sessionStorage.setItem('sp_current_screen', 'movie-details-screen');
    sessionStorage.setItem('sp_last_movie', JSON.stringify({ movieId, name, cover, ext }));
    showScreen('movie-details-screen');
    scrollToTopDetails();

    // تعيين المعلومات الأساسية فوراً
    document.getElementById('movieTitle').innerText = name;
    document.getElementById('moviePoster').src = cover || 'photo/logo.ico';
    const backdropEl = document.getElementById('movieBackdrop');
    if (backdropEl) {
        backdropEl.style.backgroundImage = `url('${mzCssUrl(cover || 'photo/logo.ico')}')`;
    }

    // عرض قسم الأفلام المقترحة فوراً من نفس التصنيف
    let currentVodItem = (originalItemsArray || []).find(item => String(item.stream_id || '') === String(movieId));
    renderPopularShelf('vod', movieId, currentVodItem ? currentVodItem.category_id : null);

    // إخفاء زر الإعلان مؤقتاً لحين جلبه
    const movieTrailerBtn = document.getElementById('btnPlayMovieTrailer');
    if (movieTrailerBtn) movieTrailerBtn.classList.add('hidden');

    // Set favorite button state
    const favsVod = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_vod')) || '[]');
    const btnFav = document.getElementById('btnMovieFav');
    if (btnFav) {
        btnFav.classList.toggle('active', favsVod.includes(String(movieId)));
        btnFav.onclick = () => {
            toggleFavorite(movieId, 'vod');
            const updated = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_vod')) || '[]');
            btnFav.classList.toggle('active', updated.includes(String(movieId)));
        };
    }

    // زر شاهد الآن
    document.getElementById('btnWatchMovie').onclick = () => {
        playStream(movieId, 'vod', ext, name, cover);
    };
    if (window.MizoDL) window.MizoDL.attachMovie(movieId, ext, name, cover);

    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);

    // Fetch Movie Info
    const infoUrl = `${host}/player_api.php?username=${user}&password=${pass}&action=get_vod_info&vod_id=${movieId}`;

    try {
        const data = await proxyFetch(infoUrl);
        window.currentMediaDetails = { movieId, name, cover, ext, info: data.info || {}, movie_data: data.movie_data || {} };
        const info = data.info || {};
        if (data.movie_data && data.movie_data.container_extension) {
            ext = data.movie_data.container_extension;
            document.getElementById('btnWatchMovie').onclick = () => {
                playStream(movieId, 'vod', ext, name, cover);
            };
            if (window.MizoDL) window.MizoDL.attachMovie(movieId, ext, name, cover);
        }

        // 1. استخراج الباك دروب عالي الدقة (Backdrop Path أو Movie Image أو Cover Big)
        let backdropUrl = null;
        let bPath = info.backdrop_path;
        if (typeof bPath === 'string') {
            bPath = bPath.trim();
            if (bPath.startsWith('[') && bPath.endsWith(']')) {
                try {
                    bPath = JSON.parse(bPath);
                } catch (e) { }
            }
        }
        if (Array.isArray(bPath) && bPath.length > 0) {
            backdropUrl = bPath[0];
        } else if (typeof bPath === 'string' && bPath.startsWith('http')) {
            backdropUrl = bPath;
        }
        if (!backdropUrl && info.movie_image) {
            backdropUrl = info.movie_image;
        }
        if (!backdropUrl && info.cover_big) {
            backdropUrl = info.cover_big;
        }

        // ترقية دقة صورة TMDB إلى original لتكون فائقة الوضوح وبدون أي تشويش
        if (backdropUrl && typeof backdropUrl === 'string') {
            backdropUrl = backdropUrl.replace(/\/t\/p\/w\d+\//, '/t/p/original/');
            if (backdropEl) {
                backdropEl.style.backgroundImage = `url('${mzCssUrl(backdropUrl)}')`;
            }
        }

        // 2. إعداد زر الإعلان الترويجي (Play trailer)
        const trailerBtn = document.getElementById('btnPlayMovieTrailer');
        if (trailerBtn) {
            const trailerKey = info.youtube_trailer || info.trailer;
            trailerBtn.classList.remove('hidden');
            trailerBtn.onclick = () => openTrailerModal(trailerKey, name);
        }

        const rawGenre = info.genre || 'Movie';
        const duration = info.duration ? info.duration : '';
        const rawCountry = info.country ? info.country : '';

        const { genre: arGenre, country: arCountry } = translateGenreAndCountry(rawGenre, rawCountry);

        let metaParts = [];
        if (arGenre) metaParts.push(arGenre);
        if (duration) metaParts.push(duration);
        if (arCountry) metaParts.push(arCountry);

        document.getElementById('movieGenre').innerText = metaParts.join(' | ');
        document.getElementById('movieRating').innerText = info.rating || 'N/A';
        document.getElementById('movieDirector').innerText = info.director || 'غير معروف';
        document.getElementById('movieCast').innerText = info.cast || info.actors || 'غير معروف';

        // Translate Movie Plot to Arabic
        mzShowArabicPlot('moviePlot', info.plot || info.description, 'لا توجد قصة متاحة.');
        mzEnrichDetails('movie', movieId, name, info, 'moviePlot', 'movieRating');
        // التقييم والسنة للبطاقات والترتيب بعد الرجوع للقائمة
        mzMetaSave('vod', movieId, info.rating || (Number(info.rating_5based) > 0 ? Number(info.rating_5based) * 2 : 0),
            info.releasedate || info.release_date || info.releaseDate || info.year);

        // تحديث قسم الاقتراحات بدقة وفق تصنيف الفيلم ونوعه المستخرج من السيرفر
        renderPopularShelf('vod', movieId, (data.movie_data && data.movie_data.category_id) || (currentVodItem ? currentVodItem.category_id : null), info.genre || '');
    } catch (e) {
        console.error(e);
    }
}

// ==========================================
// SERIES DETAILS SCREEN (معدل بالنمط السينمائي)
// ==========================================
async function showSeriesDetails(seriesId, name, cover) {
    sessionStorage.setItem('sp_current_screen', 'series-details-screen');
    sessionStorage.setItem('sp_last_series', JSON.stringify({ seriesId, name, cover }));
    showScreen('series-details-screen');
    scrollToTopDetails();
    recordContinueWatching(seriesId, 'series');

    // تعيين المعلومات الأساسية فوراً
    document.getElementById('seriesTitle').innerText = name;
    document.getElementById('seriesTitleBottom').innerText = name;
    document.getElementById('seriesPoster').src = cover || 'photo/logo.ico';
    const backdropEl = document.getElementById('seriesBackdrop');
    if (backdropEl) {
        backdropEl.style.backgroundImage = `url('${mzCssUrl(cover || 'photo/logo.ico')}')`;
    }

    // عرض قسم المسلسلات المقترحة فوراً من نفس التصنيف
    let currentSeriesItem = (originalItemsArray || []).find(item => String(item.series_id || '') === String(seriesId));
    renderPopularShelf('series', seriesId, currentSeriesItem ? currentSeriesItem.category_id : null);

    // إخفاء زر الإعلان مؤقتاً لحين جلبه
    const seriesTrailerBtn = document.getElementById('btnPlaySeriesTrailer');
    if (seriesTrailerBtn) seriesTrailerBtn.classList.add('hidden');

    // Set favorite button state
    const favsSeries = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_series')) || '[]');
    const btnSeriesFav = document.getElementById('btnSeriesFav');
    if (btnSeriesFav) {
        btnSeriesFav.classList.toggle('active', favsSeries.includes(String(seriesId)));
        btnSeriesFav.onclick = () => {
            toggleFavorite(seriesId, 'series');
            const updated = JSON.parse(localStorage.getItem(mizoAccKey('sp_favs_series')) || '[]');
            btnSeriesFav.classList.toggle('active', updated.includes(String(seriesId)));
        };
    }

    const host = localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
    const user = encodeURIComponent(state.username);
    const pass = encodeURIComponent(state.password);

    // 1. Fetch Series Info
    const infoUrl = `${host}/player_api.php?username=${user}&password=${pass}&action=get_series_info&series_id=${seriesId}`;

    const container = document.getElementById('seasonsContainer');
    container.innerHTML = '<div class="empty-state" style="margin-top: 50px;">جاري تحميل الحلقات...</div>';

    try {
        const data = await proxyFetch(infoUrl);
        const info = data.info || {};

        // تحديث قسم الاقتراحات بدقة وفق تصنيف ونوع المسلسل المستخرج من السيرفر
        renderPopularShelf('series', seriesId, info.category_id || (currentSeriesItem ? currentSeriesItem.category_id : null), info.genre || '');

        // 1. استخراج الباك دروب عالي الدقة للمسلسلات وترقية جودته
        let backdropUrl = null;
        let bPath = info.backdrop_path;
        if (typeof bPath === 'string') {
            bPath = bPath.trim();
            if (bPath.startsWith('[') && bPath.endsWith(']')) {
                try {
                    bPath = JSON.parse(bPath);
                } catch (e) { }
            }
        }
        if (Array.isArray(bPath) && bPath.length > 0) {
            backdropUrl = bPath[0];
        } else if (typeof bPath === 'string' && bPath.startsWith('http')) {
            backdropUrl = bPath;
        }
        if (!backdropUrl && info.cover_big) {
            backdropUrl = info.cover_big;
        } else if (!backdropUrl && info.cover) {
            backdropUrl = info.cover;
        }

        if (backdropUrl && typeof backdropUrl === 'string') {
            backdropUrl = backdropUrl.replace(/\/t\/p\/w\d+\//, '/t/p/original/');
            if (backdropEl) {
                backdropEl.style.backgroundImage = `url('${mzCssUrl(backdropUrl)}')`;
            }
        }

        // 2. إعداد زر الإعلان الترويجي
        const trailerBtn = document.getElementById('btnPlaySeriesTrailer');
        if (trailerBtn) {
            const trailerKey = info.youtube_trailer || info.trailer;
            trailerBtn.classList.remove('hidden');
            trailerBtn.onclick = () => openTrailerModal(trailerKey, name);
        }

        const rawGenre = info.genre || 'Series';
        const { genre: arGenre } = translateGenreAndCountry(rawGenre, '');

        document.getElementById('seriesGenre').innerText = arGenre || 'مسلسل';
        document.getElementById('seriesRating').innerText = info.rating || 'N/A';
        document.getElementById('seriesDirector').innerText = info.director || 'غير معروف';
        document.getElementById('seriesCast').innerText = info.cast || 'غير معروف';

        // Translate Series Plot to Arabic
        mzShowArabicPlot('seriesPlot', info.plot || info.description, 'لا توجد قصة متاحة.');
        mzEnrichDetails('series', seriesId, name, info, 'seriesPlot', 'seriesRating');
        mzMetaSave('series', seriesId, info.rating || (Number(info.rating_5based) > 0 ? Number(info.rating_5based) * 2 : 0),
            info.releaseDate || info.release_date || info.releasedate || info.year);

        // 2. Render Episodes grouped by Season with Tabs
        container.innerHTML = '';
        const episodesBySeason = data.episodes || {};
        const seasonKeys = Object.keys(episodesBySeason);

        if (seasonKeys.length === 0) {
            container.innerHTML = '<div class="empty-state">لا توجد حلقات متاحة لهذا المسلسل</div>';
            return;
        }

        const tabsWrapper = document.createElement('div');
        tabsWrapper.className = 'seasons-tabs-wrapper';

        const epGrid = document.createElement('div');
        epGrid.className = 'episodes-grid';

        container.appendChild(tabsWrapper);
        container.appendChild(epGrid);

        function renderSeasonEpisodes(seasonNum) {
            // Update active tab button
            tabsWrapper.querySelectorAll('.season-tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.season === String(seasonNum));
            });

            epGrid.innerHTML = '';
            const seasonData = episodesBySeason[seasonNum] || [];

            if (seasonData.length === 0) {
                epGrid.innerHTML = '<div class="empty-state" style="grid-column: 1/-1;">لا توجد حلقات في هذا الموسم</div>';
                return;
            }

            seasonData.forEach((ep, epIndex) => {
                const epCard = document.createElement('div');
                epCard.className = 'episode-card';

                let epCover = (ep.info && ep.info.movie_image) ? ep.info.movie_image : cover;
                let epNum = ep.episode_num || '';
                let epTitle = ep.title || (epNum ? `الحلقة ${epNum}` : 'حلقة');

                // Clean up title if technical format e.g. "The Clan.S01.E04"
                if (epTitle.match(/S\d+[\.\s]?E\d+/i)) {
                    const cleanNum = epTitle.match(/E(\d+)/i);
                    if (cleanNum && cleanNum[1]) {
                        epTitle = `الحلقة ${parseInt(cleanNum[1])}`;
                    }
                }

                epCard.innerHTML = `
                    <div class="episode-thumb-box">
                        <img src="${mzEsc(epCover)}" class="episode-thumb-img" data-fallback="${mzEsc(cover || 'photo/logo.ico')}" onerror="this.onerror=null;this.src=this.dataset.fallback" alt="${mzEsc(epTitle)}">
                        <div class="episode-play-overlay">
                            <div class="episode-play-icon"><i class="fas fa-play"></i></div>
                        </div>
                        ${epNum ? `<span class="episode-badge">${mzEsc(epNum)}</span>` : ''}
                    </div>
                    <div class="episode-info-box">
                        <div class="episode-card-title" title="${mzEsc(epTitle)}">${mzEsc(epTitle)}</div>
                        ${ep.info && ep.info.duration ? `<div class="episode-card-duration"><i class="far fa-clock"></i> ${mzEsc(ep.info.duration)}</div>` : ''}
                    </div>
                `;

                let epId = ep.id || ep.stream_id || ep.episode_id;

                // عند الضغط على الحلقة (الاعتماد على playStream مباشرة لفحص الـ MKV ومنع الفل سكرين الخاطئ)
                epCard.onclick = () => {
                    if (!epId) {
                        showToast('بيانات الحلقة غير صالحة', 'error');
                        return;
                    }
                    recordContinueWatching(seriesId, 'series');
                    try {
                        localStorage.setItem('sp_series_last_ep_' + seriesId, JSON.stringify({
                            epId,
                            epTitle,
                            epNum,
                            time: Date.now()
                        }));
                    } catch (e) { }
                    // قائمة تشغيل الحلقات: كل حلقات الموسم المعروض، لأزرار السابق والتالي
                    try {
                        const qItems = seasonData.map((e, i) => {
                            let t = e.title || (e.episode_num ? ('الحلقة ' + e.episode_num) : ('حلقة ' + (i + 1)));
                            const m = String(t).match(/E(\d+)/i);
                            if (m && m[1] && /S\d+[\.\s]?E\d+/i.test(t)) t = 'الحلقة ' + parseInt(m[1]);
                            return {
                                id: e.id || e.stream_id || e.episode_id,
                                ext: e.container_extension || 'mp4',
                                title: name + ' - ' + t,
                                cover: (e.info && e.info.movie_image) ? e.info.movie_image : cover
                            };
                        }).filter(e => e.id);
                        const qi = qItems.findIndex(e => String(e.id) === String(epId));
                        mizoSetQueue('series', qItems, qi);
                    } catch (e) { }
                    playStream(epId, 'series', ep.container_extension || 'mp4', `${name} - ${epTitle}`, epCover);
                };

                epGrid.appendChild(epCard);
            });
            if (window.MizoDL) window.MizoDL.attachSeason(name, seasonNum, seasonData, cover, epGrid, tabsWrapper);
        }

        // Create Season Tabs
        seasonKeys.forEach((seasonNum, index) => {
            const tabBtn = document.createElement('button');
            tabBtn.className = `season-tab-btn ${index === 0 ? 'active' : ''}`;
            tabBtn.dataset.season = seasonNum;
            const epCount = (episodesBySeason[seasonNum] || []).length;
            tabBtn.innerHTML = `<i class="fas fa-layer-group"></i> موسم ${seasonNum} <span class="season-count-pill">${epCount}</span>`;
            tabBtn.onclick = () => renderSeasonEpisodes(seasonNum);
            tabsWrapper.appendChild(tabBtn);
        });

        // Render first season by default
        renderSeasonEpisodes(seasonKeys[0]);
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div class="empty-state">فشل تحميل بيانات المسلسل</div>';
    }
}

// ==========================================
// POPULAR SHELF & CINEMATIC HELPERS
// ==========================================
function renderPopularShelf(type, currentId, targetCategoryId, genreText) {
    const containerId = type === 'vod' ? 'popularMoviesGrid' : 'popularSeriesGrid';
    const sectionId = type === 'vod' ? 'moviePopularSection' : 'seriesPopularSection';
    const titleId = type === 'vod' ? 'moviePopularTitle' : 'seriesPopularTitle';
    const container = document.getElementById(containerId);
    const section = document.getElementById(sectionId);
    const titleEl = document.getElementById(titleId);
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

    // تحديث عنوان شريط الاقتراحات ليعكس التصنيف المطابق
    if (titleEl) {
        if (categoryMatches.length > 0 && typeof currentCategoryName !== 'undefined' && currentCategoryName && currentCategoryName !== 'الكل') {
            titleEl.innerHTML = `<i class="fas fa-film" style="color:var(--accent-red); margin-left:8px;"></i> أعمال أخرى في قسم "${mzEsc(currentCategoryName)}"`;
        } else {
            titleEl.innerHTML = `<i class="fas fa-film" style="color:var(--accent-red); margin-left:8px;"></i> ${type === 'vod' ? 'أفلام' : 'مسلسلات'} مقترحة من نفس التصنيف`;
        }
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
    // أطول مفتاح يبدأ به الاسم: "bein sports 1 premium" -> "bein sports 1"
    var keys = mizoLogoIndexKeys;
    if (!keys) return '';
    var lo = 0, hi = keys.length - 1, best = -1;
    while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (keys[mid] <= q) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (best >= 0) {
        var k = keys[best];
        if (k.length >= 5 && q.indexOf(k) === 0) return mizoLogoIndex[k];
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
        if (!meta) return;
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

            const isCurrentlyPlaying = currentStreamInfo && String(currentStreamInfo.id) === String(item.stream_id);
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
    if (document.querySelector('.mz-dlg-overlay')) return true;
    if (document.getElementById('mzFeedbackModal')) return true;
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

function syncModalInertState() {
    try {
        const isModalOpen = isBlockingModalOpen();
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
        const overlays = document.querySelectorAll('.mz-dlg-overlay, #mzFeedbackModal, #almezoAiModal:not(.hidden), #speedTestModal:not(.hidden), #fullscreenVideoModal:not(.hidden), #playlistsModal:not(.hidden), #deviceModeModal:not(.hidden), #trailerModal:not(.hidden), #sortModal:not(.hidden), .custom-logout-modal, .swal2-container, .modal:not(.hidden)');
        const activeModal = Array.from(overlays).reverse().find(el => !(el.classList.contains('swal2-container') && el.querySelector('.swal2-toast')) &&
            !el.closest('.hidden,[hidden],[inert]') &&
            el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
        let container = activeModal;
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

        const liveWrapperEl = document.getElementById('livePlayerWrapper');
        const isLivePlaying = !!(liveWrapperEl && liveWrapperEl.classList.contains('is-playing'));

        // TV Remote Numeric Tuning (0-9) when watching live
        if (!isInput && isLivePlaying && e.key >= '0' && e.key <= '9') {
            e.preventDefault();
            handleTvNumericKey(e.key);
            return;
        }

        // TV Remote Channel Up / Down
        if (!isInput && isLivePlaying && (e.key === 'ChannelUp' || e.key === 'PageUp')) {
            e.preventDefault();
            playAdjacentLiveChannel(-1);
            return;
        }
        if (!isInput && isLivePlaying && (e.key === 'ChannelDown' || e.key === 'PageDown')) {
            e.preventDefault();
            playAdjacentLiveChannel(1);
            return;
        }

        // TV Remote Info / Menu key on Live
        if (!isInput && isLivePlaying && (e.key === 'Info' || e.key === 'Menu' || e.key === 'Guide')) {
            e.preventDefault();
            if (currentStreamInfo) showTvLiveOsd(currentStreamInfo.name, currentStreamInfo.icon);
            return;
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
            } else if (isLivePlaying) {
                if (currentStreamInfo) showTvLiveOsd(currentStreamInfo.name, currentStreamInfo.icon);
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

function initVodScrollHandler() {
    const vodCol = document.querySelector('#vod-screen .col-player');
    if (vodCol) {
        vodCol.addEventListener('wheel', (e) => {
            if (e.deltaY) {
                vodCol.scrollTop += e.deltaY;
            }
        }, { passive: true });
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        initTvNavigationEngine();
        initVodScrollHandler();
    });
} else {
    initTvNavigationEngine();
    initVodScrollHandler();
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
                markStage(key);
                var name = acc.serverName || 'الميزو';
                // تنبيه واحد في المرة حتى لا تتراكم على الشاشة
                if (shown === 0) notify(mzEn() ? stage.enTitle : stage.title, mzEn() ? stage.enBody(name) : stage.body(name));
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
    if (m === 1) return 'دقيقة';
    if (m === 2) return 'دقيقتين';
    if (m <= 10) return m + ' دقائق';
    if (m >= 60) {
        const h = Math.floor(m / 60), mm = m % 60;
        const hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات';
        return mm < 5 ? hs : hs + ' و' + mm + ' دقيقة';
    }
    return m + ' دقيقة';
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
    if (sec < 60) return (sec < 10 ? sec : Math.floor((sec + 4) / 5) * 5) + ' ثانية';
    let m = Math.floor(sec / 60), s = Math.floor((sec % 60 + 5) / 10) * 10;
    if (s >= 60) { m++; s = 0; }
    const ms = m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? m + ' دقائق' : m + ' دقيقة';
    return s === 0 ? ms : ms + ' و' + s + ' ثانية';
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
            reconn: 0, weakSec: 0, tsSec: 0, failed: false, busy: false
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
    function failed(busy) {
        if (!cur) return;
        if (!cur.first) cur.failed = true;
        if (busy) cur.busy = true;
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
                        reconn: c.reconn, weakSec: Math.round(c.weakSec), ts: c.tsSec >= c.play / 2 && c.tsSec > 0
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
        try { ver = window.MZ_APP_VERSION || (typeof CURRENT_APP_VERSION !== 'undefined' ? CURRENT_APP_VERSION : ''); } catch (e) { }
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

    return { content, tick, firstFrame, stall, reconnect, failed, end, flush };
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
    try { localStorage.removeItem(KEY); } catch (e) { } // كان يتحفظ في النسخ القديمة

    function isWeak() {
        return weakNow;
    }

    /** المشترك سكّر المشغل: الجلسة الجاية تبدا بالوضع العادي. */
    function endSession() {
        if (weakNow) { release(); setSlow(false); }
        raRelease();
        pendingChip = null;
        weakNow = false; weakSince = 0; autoRevertDone = false; tsRefused = false;
        if (reopenTimer) { clearTimeout(reopenTimer); reopenTimer = null; }
        paintButton();
    }

    /** نفتحوا المباشر في الوضع الضعيف بالبث المتواصل (.ts)؟ */
    function useTs() {
        return weakNow && !tsRefused && typeof mizoTsSupported === 'function' && mizoTsSupported();
    }

    function markTsRefused() {
        if (!weakNow || tsRefused) return;
        tsRefused = true;
        console.warn('[WatchMode] لم يقبل السيرفر صيغة .ts، فيستمر الوضع الضعيف بصيغة m3u8');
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
        installButton: installButton, useTs: useTs, markTsRefused: markTsRefused,
        vodSrc: vodSrc, raStop: () => { if (raUsedUrl) raRelease(); }, raMbps: raMbps, raNeedMbps: raNeedMbps, raAheadSec: raAheadSec,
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
        mzExpiryCheckedUser = state.username;
        mzExpiryCheckedAt = Date.now();
        try {
            const host = (state.hostUrls && state.hostUrls[0]) || localStorage.getItem('sp_host') || sessionStorage.getItem('sp_host');
            const pass = state.password || sessionStorage.getItem('sp_pass') || localStorage.getItem('sp_pass');
            if (!host || !pass) { mzExpiryCheckedAt = 0; return; }
            const data = await proxyFetch(`${host}/player_api.php?username=${encodeURIComponent(state.username)}&password=${encodeURIComponent(pass)}`, false);
            if (!data || !data.user_info) { mzExpiryCheckedAt = 0; return; }
            state.userInfo = data.user_info;
            try { sessionStorage.setItem('sp_user', JSON.stringify(data.user_info)); } catch (e) { }
            try {
                const accId = localStorage.getItem('sp_active_acc_id');
                const accs = JSON.parse(localStorage.getItem('sp_accounts') || '[]');
                const acc = accs.find(x => x && x.id === accId);
                if (acc) { acc.userInfo = data.user_info; localStorage.setItem('sp_accounts', JSON.stringify(accs)); }
            } catch (e) { }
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
    let srvName = '';
    try { srvName = (JSON.parse(localStorage.getItem('sp_server_info') || sessionStorage.getItem('sp_server_info') || '{}')).name || ''; } catch (e) { }
    srvName = srvName || 'IPTV';
    const text = msLeft <= 0 ? `انتهى اشتراكك في ${srvName}`
        : (days <= 1 ? `اشتراكك في ${srvName} ينتهي خلال يوم` : `اشتراكك في ${srvName} ينتهي بعد ${days} ${days <= 10 ? 'أيام' : 'يوماً'}`);
    document.getElementById('mzExpiryText').textContent = text;
    const btn = document.getElementById('mzExpiryRenew');
    btn.onclick = () => {
        const msg = `مرحباً، أريد تجديد اشتراكي في ${srvName} — اسم المستخدم: ${state.username}`;
        const url = 'https://wa.me/218945772649?text=' + encodeURIComponent(msg);
        if (window.AlMeZ0App && typeof window.AlMeZ0App.openExternal === 'function') window.AlMeZ0App.openExternal(url);
        else window.open(url, '_blank');
    };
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


// زر "آخر قناة" (البث المباشر): يظهر بعد أول تبديل ويحمل اسم القناة التي سيعود إليها
function mzUpdateLastChannelBtn() {
    const b = document.getElementById('btnLastChannel');
    if (!b) return;
    const last = window.mzLastChannel;
    if (!last) { b.style.display = 'none'; return; }
    b.style.display = 'inline-flex';   // مخفي أصلاً من splayer.css (#btnLastChannel)
    b.title = 'آخر قناة: ' + (last.name || '');
    const t = b.querySelector('span');
    if (t) t.textContent = last.name || 'آخر قناة';
}
function mzSwitchToLastChannel() {
    const last = window.mzLastChannel;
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
        '<div class="mz-next-actions"><button type="button" class="mz-next-play">تشغيل الآن (<b>10</b>)</button>' +
        '<button type="button" class="mz-next-cancel">إلغاء</button></div>';
    o.querySelector('.mz-next-name').textContent = next.title || '';
    host.appendChild(o);
    let left = 10;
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
        b.title = mzSleepAt ? `مؤقت النوم: يتبقى ${left} دقيقة` : 'مؤقت النوم';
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
        const det = info.mediaDetails || window.currentMediaDetails || null;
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
            issues: { ar: 'ما المشكلة؟', en: "What's wrong?", opts: [['لا تفتح', "Won't open"], ['تقطيع مستمر', 'Keeps buffering'], ['جودة ضعيفة', 'Poor quality'], ['الصوت متأخر عن الصورة', 'Audio out of sync'], ['بدون صوت', 'No sound'], ['ترجمة خاطئة', 'Wrong subtitles'], ['حلقة ناقصة أو خطأ', 'Missing or wrong episode']] },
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
            return new Date(ms).toLocaleDateString(en() ? 'en-GB' : 'ar-LY', { day: 'numeric', month: 'numeric', year: 'numeric' }) + ' ' +
                new Date(ms).toLocaleTimeString(en() ? 'en-GB' : 'ar-LY', { hour: '2-digit', minute: '2-digit' });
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
        st.sending = true;
        if (btn) { btn.disabled = true; btn.innerHTML = '<span>' + esc(t('جاري الإرسال…', 'Sending…')) + '</span>'; }
        try {
            const res = await functions.httpsCallable('submitFeedback')(payload);
            const r = (res && res.data) || {};
            delete drafts[c.key];
            st.sent = true;
            paint(renderDone(!!r.canReply), '.mzfb-send');
        } catch (e) {
            const msg = (e && e.code && /resource-exhausted|invalid-argument/.test(e.code) && e.message) ? e.message : t('تعذّر الإرسال، تحقق من الإنترنت وحاول مجدداً', "Couldn't send, check your internet and try again");
            fail(msg);
            if (btn) { btn.disabled = false; btn.innerHTML = '<span>' + esc(t('إرسال', 'Send')) + '</span>' + t('', ' ➤'); }
        } finally {
            st.sending = false;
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
        if (act === 'back') { saveDraft(); st.cat = null; st.mine = false; return paint(renderPick()); }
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
            if (st && (st.cat || st.mine)) { saveDraft(); st.cat = null; st.mine = false; paint(renderPick()); } else close();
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
        if (prefill && prefill.category) showForm(prefill.category, prefill);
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
    function openMine() { open(); showMine(); }

    return { open, openMine, close, isOpen: () => !!document.getElementById(MODAL_ID) };
})();
