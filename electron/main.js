const { app, BrowserWindow, shell, ipcMain, Menu } = require('electron');
const path = require('path');
const https = require('https');
const fs = require('fs');
const { spawn } = require('child_process');
const { pipeline } = require('stream');
const { readMachineDeviceId, ARG_PREFIX: DEVICE_ID_ARG } = require('./device-id');

// معرّف الجهاز الثابت يُقرأ مرة واحدة عند الإقلاع ويُمرَّر لملف التمهيد (انظر device-id.js)
const MACHINE_DEVICE_ID = readMachineDeviceId();

/**
 * صفحات تبقى داخل البرنامج: ملفاته المحلية وموقع الميزو ونطاقاته الفرعية. كان الفحص بـ
 * url.includes('almezo.store') فيُعامَل https://evil.com/?almezo.store كصفحة داخلية تُفتح في
 * نافذة البرنامج بصلاحياته (preload بلا webSecurity).
 */
function isInternalUrl(url) {
    try {
        const u = new URL(String(url));
        if (u.protocol === 'file:') return true;
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        return h === 'localhost' || h === '127.0.0.1' || h === 'almezo.store' || h.endsWith('.almezo.store');
    } catch (e) {
        return false;
    }
}

// بروتوكولات يُسمح بفتحها خارج البرنامج: المواقع والبريد والهاتف وواتساب والمشغلات الخارجية.
// غيرها (file: و ms-msdt: و search-ms: ...) قد يشغّل برامج على ويندوز لو وصل إليه رابط خبيث.
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:', 'whatsapp:', 'vlc:', 'potplayer:']);

function openExternalSafe(url) {
    try {
        const protocol = new URL(String(url)).protocol;
        if (!EXTERNAL_PROTOCOLS.has(protocol)) {
            console.warn('Blocked external protocol:', protocol);
            return;
        }
        shell.openExternal(String(url));
    } catch (e) {
        console.warn('Invalid external URL');
    }
}

// Hardware acceleration (smooth 60fps GPU video rendering without excessive CPU/GPU usage)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization,SmoothScrolling');
// enable-hardware-overlays مُزال عمداً: مع بعض كروت العرض في ويندوز يُبقي النافذة
// على سطح قديم لا يُعاد رسمه عند العودة للبرنامج، فتبدو الصفحة متجمّدة. ولا يؤثر
// حذفه على فك ترميز الفيديو، فتسريع الترميز والرسم أدناه باقٍ كما هو.
app.commandLine.appendSwitch('enable-accelerated-video-decode');

// ويندوز يربط إشعارات البرنامج باختصاره المثبَّت عبر هذا المعرّف (appId في package.json).
// بدونه لا تظهر إشعارات المدير في مركز إشعارات ويندوز 10/11 لبرنامج مُثبَّت.
if (process.platform === 'win32') {
    app.setAppUserModelId('com.almezo.servers');
}

// Ensure single instance of the application
const gotTheLock = app.requestSingleInstanceLock();
let mainWindow = null;

if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });

    // تحديد لغة نظام المستخدم وتعيين اسم البرنامج (عربي -> "الميزو" / غير ذلك -> "ALmEz0")
    const userLocale = (app.getLocale() || '').toLowerCase();
    const isArabicSystem = userLocale.startsWith('ar');
    // الاسم المعروض: "مشغل الميزو" / "ALmEz0 Player". لا يغيّر مجلد البيانات (الحسابات المحفوظة) لأن
    // requestSingleInstanceLock أعلاه يثبّت مسار userData على الاسم الافتراضي قبل setName (مقيس فعلياً).
    // لا تنقل setName قبل طلب القفل، وإلا انتقل مجلد البيانات وفقد العملاء حساباتهم.
    const localizedAppName = isArabicSystem ? 'مشغل الميزو' : 'ALmEz0 Player';
    app.setName(localizedAppName);

    function createWindow() {
        mainWindow = new BrowserWindow({
            width: 1280,
            height: 820,
            minWidth: 420,
            minHeight: 640,
            show: false,
            fullscreen: true,
            fullscreenable: true,
            title: localizedAppName,
            icon: path.join(__dirname, '../photo/logo.ico'),
            autoHideMenuBar: true,
            backgroundColor: '#0a0d12',
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                preload: path.join(__dirname, 'preload.js'),
                spellcheck: false,
                // بلا خنق للخلفية: عند الانتقال لبرنامج آخر كان كروميوم يجمّد المؤقتات
                // والرسم، فيعود البرنامج أحياناً بشاشة متجمّدة لا تستجيب حتى إعادة تشغيله.
                backgroundThrottling: false,
                // معرّف الجهاز لملف التمهيد (process.argv)، ومنه إلى الصفحة عبر electronAPI.deviceId
                additionalArguments: MACHINE_DEVICE_ID ? [DEVICE_ID_ARG + MACHINE_DEVICE_ID] : [],
                sandbox: false,
                // مسارات الصوت داخل الفيلم (عربي/أصلي): بلا هذا لا يعرف المشغل إلا المسار الأول
                enableBlinkFeatures: 'AudioVideoTracks',
                webSecurity: false,
                allowRunningInsecureContent: true
            }
        });

        // الميكروفون للمساعد الصوتي، والكتابة في الحافظة لأزرار النسخ. ما عداهما مرفوض (ومنه القراءة من الحافظة)
        const ALLOWED = ['media', 'microphone', 'audio-capture', 'clipboard-sanitized-write'];
        mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
            callback(ALLOWED.includes(permission));
        });
        mainWindow.webContents.session.setPermissionCheckHandler((webContents, permission) => ALLOWED.includes(permission));

        /*
         * توقف محرك الصفحة وحده (ذاكرة ممتلئة أو عطل في كرت الشاشة): كانت النافذة تبقى سوداء حتى يعيد العميل
         * تشغيل البرنامج بنفسه. تُفتح الصفحة من جديد، وإن تكرر ثلاث مرات في دقيقتين يُسأل العميل.
         */
        const gone = [];
        mainWindow.webContents.on('render-process-gone', (event, details) => {
            if (!details || details.reason === 'clean-exit') return;
            const now = Date.now();
            while (gone.length && now - gone[0] > 120000) gone.shift();
            gone.push(now);
            console.warn('render-process-gone', details.reason, details.exitCode);
            setTimeout(() => {
                if (!mainWindow || mainWindow.isDestroyed()) return;
                if (gone.length <= 3) { mainWindow.webContents.reload(); return; }
                gone.length = 0;
                const answer = require('electron').dialog.showMessageBoxSync(mainWindow, {
                    type: 'warning',
                    title: localizedAppName,
                    message: 'توقف البرنامج عن العمل عدة مرات متتالية',
                    detail: 'أعد تشغيل البرنامج. إن تكرر ذلك فأغلق البرامج الأخرى المفتوحة أو أعد تشغيل الكمبيوتر.',
                    buttons: ['إعادة تشغيل البرنامج', 'إغلاق'],
                    defaultId: 0,
                    cancelId: 1,
                    noLink: true
                });
                if (answer === 0) app.relaunch();
                app.quit();
            }, 400);
        });

        // Hide default top menu for clean native look
        Menu.setApplicationMenu(null);

        // فتح البرنامج دائماً بملء الشاشة مع إظهاره فور الجاهزية ثم تكبيره لتفادي انكماش النافذة
        mainWindow.once('ready-to-show', () => {
            try {
                mainWindow.show();
                mainWindow.maximize();
                mainWindow.setFullScreen(true);
            } catch (e) {
                try { mainWindow.show(); } catch (err) { }
            }
        });

        // صفحة البداية: مشغل الميزو أو متجر الميزو
        mainWindow.loadFile(path.join(__dirname, 'start.html'));

        // Handle window title update if needed
        mainWindow.on('page-title-updated', (e) => {
            e.preventDefault();
            mainWindow.setTitle(localizedAppName);
        });

        // مزامنة تسمية اختصار سطح المكتب على الويندوز وفق لغة النظام
        if (process.platform === 'win32') {
            try {
                const desktopPath = app.getPath('desktop');
                const targetExe = process.execPath;
                if (isArabicSystem) {
                    const arLnk = path.join(desktopPath, 'الميزو.lnk');
                    const enLnk = path.join(desktopPath, 'ALmEz0.lnk');
                    if (fs.existsSync(enLnk) && !fs.existsSync(arLnk)) {
                        try { fs.renameSync(enLnk, arLnk); } catch (e) { }
                    }
                    if (!fs.existsSync(arLnk) && typeof shell.writeShortcutLink === 'function') {
                        shell.writeShortcutLink(arLnk, 'create', {
                            target: targetExe,
                            description: 'سيرفرات الميزو ومشغل البث',
                            icon: targetExe,
                            iconIndex: 0
                        });
                    }
                }
            } catch (err) {
                console.warn('Windows shortcut sync notice:', err);
            }
        }

        // Intercept external links and open in default system browser
        mainWindow.webContents.setWindowOpenHandler(({ url }) => {
            if (isInternalUrl(url)) return { action: 'allow' };
            // WhatsApp وفيسبوك والمشغل الخارجي وغيرها: خارج البرنامج (والبروتوكولات غير المعروفة تُرفض)
            openExternalSafe(url);
            return { action: 'deny' };
        });

        mainWindow.webContents.on('will-navigate', (event, url) => {
            if (!isInternalUrl(url)) {
                event.preventDefault();
                openExternalSafe(url);
            }
        });

        // صفحة فيها تعديل لم يُحفظ (الاستوديو): بلا هذا السؤال يرفض إلكترون إغلاق النافذة بصمت
        mainWindow.webContents.on('will-prevent-unload', (event) => {
            const answer = require('electron').dialog.showMessageBoxSync(mainWindow, {
                type: 'question',
                title: localizedAppName,
                message: 'لديك تعديل لم يُحفظ بعد',
                detail: 'إن خرجت الآن فلن يصل هذا التعديل إلى الموقع.',
                buttons: ['البقاء في الصفحة', 'الخروج بلا حفظ'],
                defaultId: 0,
                cancelId: 0,
                noLink: true
            });
            if (answer === 1) event.preventDefault(); // preventDefault هنا = اسمح بالخروج
        });

        // كل صفحات البرنامج بملء الشاشة، لا المشغل وحده
        mainWindow.webContents.on('did-finish-load', () => {
            try {
                if (!mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
            } catch (e) { }
        });

        /**
         * عند العودة للبرنامج من برنامج آخر: نجبر إعادة رسم وتركيز لوحة المحتوى.
         * تسريع العتاد وطبقات العرض في ويندوز قد يترك النافذة بصورة قديمة لا تستجيب،
         * وكان يظهر ذلك خصوصاً في شاشة كتابة كود السيرفر.
         */
        const wakeUpWindow = () => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            try {
                mainWindow.webContents.invalidate();
                mainWindow.webContents.focus();
                // نبضة للصفحة نفسها: invalidate وحده لا يكفي حين يتوقف المُركِّب
                mainWindow.webContents.send('mizo-wake');

                /*
                 * نبضة على مستوى النافذة: تغيير شفافية غير مرئي يجبر ويندوز على إعادة
                 * تركيب النافذة كلها. الدليل على أن العطل في التركيب لا في الصفحة أن
                 * ضغطة Escape كانت تُعيدها للعمل فوراً — أي أن الصفحة حيّة وتستجيب.
                 * لا يغيّر الحجم ولا الوضع، فيصلح مع النافذة المكبّرة وملء الشاشة أيضاً.
                 */
                mainWindow.setOpacity(0.996);
                setTimeout(() => {
                    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setOpacity(1);
                }, 16);
            } catch (e) { }
        };
        mainWindow.on('focus', wakeUpWindow);
        mainWindow.on('restore', wakeUpWindow);
        mainWindow.on('show', wakeUpWindow);

        mainWindow.on('closed', () => {
            mainWindow = null;
        });
    }

    // نسخة مؤمَّنة من ذاكرة الصفحة: الدخول والحسابات لا تضيع مع انقطاع الكهرباء (electron/site-keep.js)
    require('./site-keep').init();
    // VPN الميزو لسيرفر الاشتراك وحده (electron/vpn.js): قبل أي طلب آخر، فقد كان يعمل عند الإغلاق
    require('./vpn').init(ipcMain, () => mainWindow);
    // تنزيل الأفلام والحلقات للمشاهدة بدون إنترنت (electron/downloads.js)
    require('./downloads').init(ipcMain, () => mainWindow);
    require('./player-extras').init(ipcMain, app, () => mainWindow);
    // وضع الإنترنت الضعيف للأفلام والحلقات: تنزيل مسبق على القرص باتصال واحد (electron/readahead.js)
    require('./readahead').init(ipcMain, app, () => mainWindow);

    // IPC listener for toggling fullscreen on Windows (removes top titlebar and covers taskbar)
    ipcMain.on('set-fullscreen', (event, enabled) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setFullScreen(!!enabled);
        }
    });

    // أزرار التحكم بالنافذة داخل الصفحة (بديل شريط عنوان ويندوز المخفي في ملء الشاشة)
    ipcMain.on('window-minimize', () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
    });

    // الرجوع من نافذة الفيديو الصغيرة (صورة داخل صورة): نرجّعوا البرنامج قدّام المشترك
    ipcMain.on('window-focus', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    });

    ipcMain.on('window-maximize', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isFullScreen()) {
            mainWindow.setFullScreen(false);
            mainWindow.maximize();
        } else if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
        } else {
            mainWindow.maximize();
        }
    });

    ipcMain.on('window-toggle-fullscreen', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
    });

    ipcMain.on('window-close', () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
    });

    // لغة نظام المستخدم: مواضع أزرار النافذة في ويندوز تنقلب مع اللغات من اليمين لليسار
    ipcMain.handle('system-locale', () => {
        try { return app.getLocale() || ''; } catch (e) { return ''; }
    });

    ipcMain.handle('is-fullscreen', () => {
        return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isFullScreen() : false;
    });

    ipcMain.handle('is-maximized', () => {
        return mainWindow && !mainWindow.isDestroyed() ? (mainWindow.isMaximized() || mainWindow.isFullScreen()) : false;
    });

    // IPC listener for opening external URLs from renderer
    ipcMain.on('open-external', (event, url) => {
        if (url) openExternalSafe(url);
    });

    // IPC listener for native desktop notifications
    // ---------------------------------------------------------------------
    // صورة الإشعار (بوستر الفيلم أو صورة المدير) تظهر كبيرة داخل إشعار ويندوز نفسه (hero) بدل أن
    // تظهر فقط بعد فتح البرنامج. ويندوز لا يقبل رابطاً من الإنترنت في إشعارات برامج سطح المكتب،
    // فتُنزَّل الصورة أولاً (https فقط، حد 4MB و8 ثوانٍ) وتُحوَّل PNG في مجلد مؤقت. أي فشل = إشعار بلا صورة.
    const NOTIF_IMG_DIR = () => path.join(app.getPath('temp'), 'almezo-notif-img');

    function fetchImageBuffer(url, redirects) {
        return new Promise((resolve) => {
            let u;
            try { u = new URL(url); } catch (e) { return resolve(null); }
            if (u.protocol !== 'https:') return resolve(null);
            const req = https.get(u, { timeout: 8000, headers: { 'User-Agent': 'ALmEz0Desktop' } }, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (redirects || 0) < 3) {
                    res.resume();
                    return resolve(fetchImageBuffer(new URL(res.headers.location, u).toString(), (redirects || 0) + 1));
                }
                if (res.statusCode !== 200) { res.resume(); return resolve(null); }
                const chunks = [];
                let size = 0;
                res.on('data', (c) => {
                    size += c.length;
                    if (size > 4 * 1024 * 1024) { req.destroy(); resolve(null); return; }
                    chunks.push(c);
                });
                res.on('end', () => resolve(Buffer.concat(chunks)));
                res.on('error', () => resolve(null));
            });
            req.on('timeout', () => { req.destroy(); resolve(null); });
            req.on('error', () => resolve(null));
        });
    }

    async function notificationImageFile(image) {
        try {
            const src = String(image || '');
            let buf = null;
            const m = src.match(/^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/i);
            if (m) {
                buf = Buffer.from(m[2], 'base64');
                if (buf.length > 4 * 1024 * 1024) return '';
            } else if (/^https:\/\//i.test(src) && src.length < 2000) {
                buf = await fetchImageBuffer(src, 0);
            }
            if (!buf || !buf.length) return '';
            const { nativeImage } = require('electron');
            let img = nativeImage.createFromBuffer(buf);
            if (img.isEmpty()) return '';
            const sz = img.getSize();
            if (sz.width > 728) img = img.resize({ width: 728, quality: 'good' });
            fs.mkdirSync(NOTIF_IMG_DIR(), { recursive: true });
            const file = path.join(NOTIF_IMG_DIR(), 'n' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.png');
            fs.writeFileSync(file, img.toPNG());
            // تنظيف: نبقي آخر 10 صور فقط
            try {
                const old = fs.readdirSync(NOTIF_IMG_DIR()).filter((f) => /\.png$/.test(f) && f !== 'logo.png').sort();
                old.slice(0, Math.max(0, old.length - 10)).forEach((f) => { try { fs.unlinkSync(path.join(NOTIF_IMG_DIR(), f)); } catch (e) { } });
            } catch (e) { }
            return file;
        } catch (e) {
            return '';
        }
    }

    function notificationLogoFile() {
        try {
            const file = path.join(NOTIF_IMG_DIR(), 'logo.png');
            if (fs.existsSync(file)) return file;
            const { nativeImage } = require('electron');
            const img = nativeImage.createFromPath(path.join(__dirname, '../photo/logo.ico'));
            if (img.isEmpty()) return '';
            fs.mkdirSync(NOTIF_IMG_DIR(), { recursive: true });
            fs.writeFileSync(file, img.toPNG());
            return file;
        } catch (e) {
            return '';
        }
    }

    function xmlEsc(s) {
        return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
    }
    function fileUri(p) {
        return 'file:///' + encodeURI(String(p).replace(/\\/g, '/'));
    }

    const shownNotifs = new Set(); // بلا مرجع يُحذف الإشعار من الذاكرة، فلا يفعل الضغط عليه شيئاً
    ipcMain.on('show-notification', async (event, data) => {
        try {
            const { Notification: ElectronNotification } = require('electron');
            if (!ElectronNotification.isSupported() || !data || !data.title) return;
            const title = String(data.title).slice(0, 200);
            const body = String(data.message || '').slice(0, 500);
            const opts = {
                title,
                body,
                icon: path.join(__dirname, '../photo/logo.ico'),
                // صوت سيرفرات الميزو الخاص يعزفه البرنامج نفسه (لا صوت ويندوز الافتراضي معه)
                silent: true
            };
            const imgFile = data.image ? await notificationImageFile(data.image) : '';
            if (imgFile) {
                if (process.platform === 'win32') {
                    const logo = notificationLogoFile();
                    opts.toastXml = '<toast><visual><binding template="ToastGeneric">' +
                        '<text>' + xmlEsc(title) + '</text><text>' + xmlEsc(body) + '</text>' +
                        (logo ? '<image placement="appLogoOverride" hint-crop="circle" src="' + xmlEsc(fileUri(logo)) + '"/>' : '') +
                        '<image placement="hero" src="' + xmlEsc(fileUri(imgFile)) + '"/>' +
                        '</binding></visual><audio silent="true"/></toast>';
                } else {
                    opts.icon = imgFile;
                }
            }
            const n = new ElectronNotification(opts);
            // الضغط: يُظهر البرنامج، ويفتح رابط الإشعار إن وُجد (واتساب، صفحة عرض...)، ويُحسب ضغطة
            shownNotifs.add(n);
            if (shownNotifs.size > 20) shownNotifs.delete(shownNotifs.values().next().value);
            n.on('click', () => {
                shownNotifs.delete(n);
                if (mainWindow && !mainWindow.isDestroyed()) {
                    if (mainWindow.isMinimized()) mainWindow.restore();
                    mainWindow.show();
                    mainWindow.focus();
                    if (data.id) mainWindow.webContents.send('notification-clicked', String(data.id));
                }
                if (data.actionUrl && /^https?:\/\//i.test(String(data.actionUrl))) openExternalSafe(String(data.actionUrl));
            });
            n.show();
        } catch (e) { }
    });

    // =====================================================================
    // تنزيل تحديث البرنامج وتثبيته
    // ---------------------------------------------------------------------
    // - لا يُشغَّل المثبّت إلا إذا اكتمل الملف بحجمه الكامل. كان انقطاع النت في المنتصف يُعدّ
    //   اكتمالاً، فيُشغَّل مثبّت ناقص ويُغلق البرنامج ويبقى العميل بلا برنامج يعمل.
    // - الاستئناف من حجم الملف الفعلي على القرص لا من عدّاد في الذاكرة: بعد الإيقاف قد تُكتب
    //   دفعات لم يحسبها العدّاد، فيتكرر جزء من الملف عند الاستئناف ويتلف المثبّت.
    // - مهلة 30 ثانية لأي اتصال متجمّد بدل التعليق للأبد، وإلغاء التنزيل من الصندوق.
    // =====================================================================
    const UPDATE_FILE = () => path.join(app.getPath('temp'), 'ALmEz0-Update-Setup.exe');
    const UPDATE_PART = () => UPDATE_FILE() + '.part';
    let updateReq = null;
    let updateUrl = '';
    let updateTotal = 0;
    let updateState = 'idle'; // idle | running | paused | done
    // انقطاع لحظي: نكمّلوا وحدنا من حيث وقف قبل ما نطلّعوا «انقطع التنزيل» (21/12/2026)
    const AUTO_RESUME_MS = [2000, 4000, 8000, 15000, 30000];
    let autoTries = 0, autoFrom = 0; // العدّاد يرجع لأوله كلما وصل ميجابايتان جديدان: نت ينقطع كل دقائق يكمل وحده
    let autoTimer = null;

    function sendUpdate(channel, data) {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data || {});
    }

    function partSize() {
        try { return fs.statSync(UPDATE_PART()).size; } catch (e) { return 0; }
    }

    function abortUpdateRequest() {
        if (updateReq) {
            try { updateReq.destroy(); } catch (e) { }
            updateReq = null;
        }
    }

    let updateOut = null;        // الكتابة على القرص للطلب الحالي
    let restartPending = false;  // التنزيل رجع من الصفر: الصندوق يصفّر النسبة (كانت تقعد على القديمة)
    // رقم الأمر الحالي (تنزيل/استئناف/إيقاف/إلغاء): أي خطوة مؤجلة من أمر قديم ما تتنفذش. كان «إيقاف ← استئناف ←
    // إلغاء ← تنزيل جديد» بسرعة يخلي الاستئناف القديم يكمّل على ملف قديم فيطلع ملف مخلوط (مراجعة GPT الثانية)
    let updateGen = 0;
    // الجزء المحفوظ لازم ينمسح قبل أي طلب (تنزيل جديد أو إلغاء). منفصل عن updateGen: «إلغاء ← تنزيل ← إيقاف
    // ← استئناف» بسرعة كان يلغي خطوة المسح ويكمّل على الملف القديم (مراجعة GPT الثالثة). يبقى لين المسح ينجح.
    let discardPart = false;

    /** يمسح الجزء القديم. false = ما انمسحش (مثلاً ملف مقفول)، فما نكمّلوش عليه. */
    function dropPartNow() {
        try { fs.unlinkSync(UPDATE_PART()); } catch (e) { if (!e || e.code !== 'ENOENT') return false; }
        discardPart = false;
        updateTotal = 0;
        return true;
    }

    /**
     * الاستئناف يقرأ حجم الملف بعد ما تكمل أي كتابة سابقة على القرص. كان الإيقاف يقطع الشبكة بس،
     * ودفعة معلّقة تنكتب بعد ما نقراو الحجم، فيتكرر جزء والملف يطلع أكبر من الصحيح ويتشغل (مراجعة GPT 21/12/2026).
     */
    function afterWriterClosed(fn) {
        const w = updateOut;
        if (!w || w.closed) return fn();
        w.once('close', fn);
    }

    function restartFromZero(res) {
        res.resume();
        try { fs.unlinkSync(UPDATE_PART()); } catch (e) { }
        updateTotal = 0;
        return requestUpdate(updateUrl, 0, 0);
    }

    function requestUpdate(url, from, redirects) {
        if (redirects > 8) return failUpdate('Too many redirects');
        // المثبّت يُشغَّل تلقائياً: لا نقبل تحويلاً إلى http عادي (يمكن تبديل الملف في الطريق)
        if (!/^https:\/\//i.test(String(url))) return failUpdate('Insecure update redirect');
        const client = https;
        const headers = { 'User-Agent': 'ALmEz0-App', 'Accept-Encoding': 'identity' };
        if (from > 0) headers.Range = `bytes=${from}-`;
        const req = client.get(url, { headers }, (res) => {
            if (req !== updateReq) { res.resume(); return; } // طلب قديم أُلغي
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return requestUpdate(new URL(res.headers.location, url).href, from, redirects + 1);
            }
            let have = from;
            let append = false;
            if (res.statusCode === 416) {
                // الجزء المحفوظ مكتمل أو أكبر من الملف: كان يرجع نفس الخطأ مع كل «إعادة المحاولة».
                // من الصفر مرة وحدة بس؛ 416 بلا Range (سيرفر/بروكسي غلط) يمشي للمحاولات المحدودة بدل حلقة بلا نهاية
                if (from > 0) return restartFromZero(res);
                res.resume();
                return failUpdate('HTTP 416');
            }
            if (res.statusCode === 206 && from > 0) {
                const startM = /bytes\s+(\d+)-/.exec(res.headers['content-range'] || '');
                // السيرفر بعث من مكان غير اللي طلبناه: نكمّلوا عليه يخرب الملف. من الصفر
                if (!startM || parseInt(startM[1], 10) !== from) return restartFromZero(res);
                const m = /\/(\d+)\s*$/.exec(res.headers['content-range'] || '');
                const total = m ? parseInt(m[1], 10) : from + parseInt(res.headers['content-length'] || '0', 10);
                // الملف الجزئي من إصدار آخر (الحجم الكلي تغيّر): نبدأ من الصفر
                if (updateTotal > 0 && total !== updateTotal) return restartFromZero(res);
                updateTotal = total;
                append = true;
            } else if (res.statusCode === 200) {
                updateTotal = parseInt(res.headers['content-length'] || '0', 10);
                have = 0;
            } else {
                res.resume();
                return failUpdate(`HTTP ${res.statusCode}`);
            }
            if (!append) restartPending = true; // من الصفر (أول مرة أو بعد إعادة): النسبة في الصندوق ترجع

            const out = fs.createWriteStream(UPDATE_PART(), { flags: append ? 'a' : 'w' });
            updateOut = out;
            let lastSent = 0;
            res.on('data', (chunk) => {
                have += chunk.length;
                const now = Date.now();
                if (now - lastSent > 250 || restartPending) {
                    lastSent = now;
                    sendUpdate('update-download-progress', {
                        percent: updateTotal > 0 ? Math.min(100, Math.floor(have * 100 / updateTotal)) : -1,
                        downloadedBytes: have, totalBytes: updateTotal, restarted: restartPending
                    });
                    restartPending = false;
                }
            });
            // pipeline: النتيجة بعد ما تكمل الكتابة على القرص فعلاً، ومعاها أي خطأ كتابة (كان «ما فيش مساحة»
            // في آخر دفعة يضيع، وبلا حجم معروف يتحسب التنزيل مكتمل ويتشغل الملف الناقص)
            pipeline(res, out, (err) => {
                if (updateOut === out) updateOut = null;
                if (req !== updateReq || updateState !== 'running') return; // أُوقف أو أُلغي
                updateReq = null;
                if (err) return failUpdate(err.message, err);
                const size = partSize();
                if (updateTotal > 0 && size !== updateTotal) {
                    // أكبر من الصحيح = خربان: من الصفر
                    if (size > updateTotal) { try { fs.unlinkSync(UPDATE_PART()); } catch (e) { } }
                    return failUpdate('incomplete');
                }
                completeUpdate();
            });
        });
        req.setTimeout(30000, () => req.destroy(new Error('timeout')));
        req.on('error', (err) => {
            if (req !== updateReq || updateState !== 'running') return;
            updateReq = null;
            failUpdate(err.message, err);
        });
        updateReq = req;
    }

    function failUpdate(message, err) {
        updateReq = null;
        const noSpace = !!(err && (err.code === 'ENOSPC' || /ENOSPC|no space/i.test(String(err.message || ''))));
        // انقطاع في النت: نكمّلوا وحدنا من حيث وقف (حتى 5 مرات) قبل ما نوريوا الخطأ
        if (!noSpace && updateState === 'running' && autoTries < AUTO_RESUME_MS.length && message !== 'save failed') {
            const at = partSize();
            if (at - autoFrom >= 2 * 1024 * 1024) autoTries = 0;
            autoFrom = at;
            const wait = AUTO_RESUME_MS[autoTries++];
            const gen = updateGen;
            clearTimeout(autoTimer);
            autoTimer = setTimeout(() => {
                autoTimer = null;
                if (gen === updateGen && updateState === 'running' && !updateReq) afterWriterClosed(() => {
                    if (gen === updateGen && updateState === 'running' && !updateReq) requestUpdate(updateUrl, partSize(), 0);
                });
            }, wait);
            return;
        }
        updateState = 'idle'; // الملف الجزئي يبقى: إعادة المحاولة تكمل من حيث توقف
        sendUpdate('update-download-error', { error: noSpace ? 'nospace' : (message || 'Download failed'), partial: partSize() });
    }

    /** ملف تثبيت ويندوز حقيقي؟ (يبدا بـ MZ وحجمه معقول) — صفحة أو ملف ناقص ما يتشغلش. */
    function looksLikeInstaller(file) {
        try {
            const st = fs.statSync(file);
            if (st.size < 5 * 1024 * 1024) return false;
            const fd = fs.openSync(file, 'r');
            const b = Buffer.alloc(2);
            fs.readSync(fd, b, 0, 2, 0);
            fs.closeSync(fd);
            return b[0] === 0x4d && b[1] === 0x5a;
        } catch (e) {
            return false;
        }
    }

    function completeUpdate() {
        updateState = 'done';
        try {
            if (fs.existsSync(UPDATE_FILE())) fs.unlinkSync(UPDATE_FILE());
            fs.renameSync(UPDATE_PART(), UPDATE_FILE());
        } catch (e) {
            return failUpdate('save failed');
        }
        if (!looksLikeInstaller(UPDATE_FILE())) {
            try { fs.unlinkSync(UPDATE_FILE()); } catch (e) { }
            updateState = 'idle';
            return sendUpdate('update-download-error', { error: 'badfile' });
        }
        sendUpdate('update-download-progress', { percent: 100, downloadedBytes: updateTotal, totalBytes: updateTotal });
        sendUpdate('update-download-complete', { filePath: UPDATE_FILE() });
        setTimeout(() => {
            try {
                const child = spawn(UPDATE_FILE(), [], { detached: true, stdio: 'ignore' });
                // يُغلق البرنامج فقط بعد أن يبدأ المثبّت فعلاً، لا إن منعه مضاد فيروسات أو تلف الملف
                child.once('spawn', () => setTimeout(() => app.quit(), 600));
                child.on('error', (e) => { updateState = 'idle'; sendUpdate('update-download-error', { error: 'install: ' + e.message, install: true }); });
                child.unref();
            } catch (e) {
                updateState = 'idle';
                sendUpdate('update-download-error', { error: 'install: ' + e.message, install: true });
            }
        }, 800);
    }

    // المثبّت يُشغَّل تلقائياً بعد التنزيل، فيُقبل فقط رابط إصدارات الميزو في GitHub
    function isTrustedUpdateUrl(u) {
        try {
            const x = new URL(String(u));
            return x.protocol === 'https:' && x.hostname.toLowerCase() === 'github.com' &&
                x.pathname.toLowerCase().startsWith('/almezo/almez0-downloads/releases/') && !x.pathname.includes('..');
        } catch (e) {
            return false;
        }
    }

    function runUpdate(url, fresh) {
        if (url && !isTrustedUpdateUrl(url)) {
            sendUpdate('update-download-error', { error: 'Untrusted update URL' });
            return;
        }
        abortUpdateRequest();
        clearTimeout(autoTimer);
        autoTimer = null;
        autoTries = 0;
        autoFrom = 0;
        updateUrl = url || updateUrl;
        if (!updateUrl) return;
        const gen = ++updateGen;
        if (fresh) discardPart = true;
        updateState = 'running';
        // المسح والقراءة بعد ما تكمل الكتابة السابقة (ويندوز ما يمسحش ملف مفتوح)
        afterWriterClosed(() => {
            if (gen !== updateGen || updateState !== 'running' || updateReq) return;
            if (discardPart && !dropPartNow()) {
                updateState = 'idle';
                return sendUpdate('update-download-error', { error: 'save failed' });
            }
            requestUpdate(updateUrl, partSize(), 0);
        });
    }

    // بدء تنزيل جديد (من زر "تنزيل وتثبيت التحديث الآن")
    ipcMain.on('start-update-download', (event, downloadUrl) => runUpdate(downloadUrl, true));

    // الإيقاف يغلق الاتصال، والاستئناف (أو إعادة المحاولة) يكمل من حجم الملف على القرص
    ipcMain.on('pause-update-download', () => {
        if (updateState !== 'running') return;
        updateState = 'paused';
        updateGen++;
        clearTimeout(autoTimer);
        abortUpdateRequest();
    });

    ipcMain.on('resume-update-download', (event, downloadUrl) => runUpdate(downloadUrl, false));

    ipcMain.on('cancel-update-download', () => {
        updateState = 'idle';
        const gen = ++updateGen;
        discardPart = true;
        clearTimeout(autoTimer);
        abortUpdateRequest();
        // المسح بعد ما تكمل الكتابة؛ ولو بدا تنزيل جديد في الأثناء هو اللي يمسح (discardPart باقي)
        afterWriterClosed(() => { if (gen === updateGen && updateState === 'idle') dropPartNow(); });
    });

    app.whenReady().then(() => {
        createWindow();

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') {
            app.quit();
        }
    });
}
