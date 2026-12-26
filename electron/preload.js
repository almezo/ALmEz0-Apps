// هذا السطر حُذف سهواً في v1.0.89 فانهار ملف التمهيد كله عند كل إقلاع، واختفى
// window.electronAPI تماماً: لا ملء شاشة، ولا فتح روابط خارجية، ولا تنزيل تحديث،
// ولا حتى معرفة أننا داخل برنامج الكمبيوتر (platform-electron).
const { contextBridge, ipcRenderer } = require('electron');

let appVersion = '1.4.5';
try {
    appVersion = require('../package.json').version || '1.4.5';
} catch (e) { }

// معرّف الجهاز الثابت (MachineGuid مجزّأً) يمرّره main.js. محاط بـ try: أي خطأ هنا كان
// سيُسقط ملف التمهيد كله ويختفي electronAPI بالكامل (حدث ذلك سابقاً في v1.0.89).
let deviceId = '';
try {
    deviceId = require('./device-id').parseDeviceIdArg(process.argv);
} catch (e) { }

contextBridge.exposeInMainWorld('electronAPI', {
    platform: process.platform,
    isElectron: true,
    playerExtras: (op, arg) => ipcRenderer.invoke('player-extras', op, arg),
    // سبب رفض السيرفر: بصمة الشبكة وهل يعمل VPN؛ وفتح الملف في VLC المثبت (electron/player-extras.js)
    netInfo: () => ipcRenderer.invoke('player-extras', 'net'),
    openInVlc: (url) => ipcRenderer.invoke('player-extras', 'vlc', url),
    // VPN لسيرفر الاشتراك (electron/vpn.js وplayer-vpn.js): get / connect / another / off / look / hosts / ready / checked / net
    vpn: (op, arg) => ipcRenderer.invoke('vpn', op, arg),
    onVpnState: (cb) => { ipcRenderer.removeAllListeners('vpn-state'); ipcRenderer.on('vpn-state', (e, v) => cb(v)); },
    onVpnCheck: (cb) => { ipcRenderer.removeAllListeners('vpn-check'); ipcRenderer.on('vpn-check', (e, n) => cb(n)); },
    // التنزيل المسبق في وضع النت الضعيف (electron/readahead.js): info / duration / stats / release
    readAhead: (op, arg) => ipcRenderer.invoke('readahead', op, arg),
    // نسخة مؤمَّنة من ذاكرة الصفحة (mz-keep.js و electron/site-keep.js). load تنتظر الرد: تُقرأ قبل أي ملف آخر
    keep: {
        load: () => ipcRenderer.sendSync('keep-load'),
        save: (text) => ipcRenderer.send('keep-save', text)
    },
    appVersion: appVersion,
    deviceId: deviceId,
    setFullScreen: (enabled) => ipcRenderer.send('set-fullscreen', enabled),
    isFullScreen: () => ipcRenderer.invoke('is-fullscreen'),
    openExternal: (url) => ipcRenderer.send('open-external', url),
    // أزرار التحكم بالنافذة في الصفحة (ملء الشاشة يخفي شريط عنوان ويندوز)
    minimizeWindow: () => ipcRenderer.send('window-minimize'),
    focusWindow: () => ipcRenderer.send('window-focus'),
    maximizeWindow: () => ipcRenderer.send('window-maximize'),
    toggleFullScreen: () => ipcRenderer.send('window-toggle-fullscreen'),
    isMaximized: () => ipcRenderer.invoke('is-maximized'),
    closeWindow: () => ipcRenderer.send('window-close'),
    getSystemLocale: () => ipcRenderer.invoke('system-locale'),
    showNotification: (title, message, actionUrl, id, image) => ipcRenderer.send('show-notification', { title, message, actionUrl, id, image }),
    // الضغط على إشعار ويندوز: يُبلَّغ الموقع ليُحسب ضغطة
    onNotificationClicked: (callback) => {
        ipcRenderer.removeAllListeners('notification-clicked');
        ipcRenderer.on('notification-clicked', (event, id) => callback(id));
    },
    startUpdateDownload: (downloadUrl) => ipcRenderer.send('start-update-download', downloadUrl),
    pauseUpdateDownload: () => ipcRenderer.send('pause-update-download'),
    resumeUpdateDownload: (downloadUrl) => ipcRenderer.send('resume-update-download', downloadUrl),
    cancelUpdateDownload: () => ipcRenderer.send('cancel-update-download'),
    onUpdateProgress: (callback) => {
        ipcRenderer.removeAllListeners('update-download-progress');
        ipcRenderer.on('update-download-progress', (event, data) => callback(data));
    },
    onUpdateComplete: (callback) => {
        ipcRenderer.removeAllListeners('update-download-complete');
        ipcRenderer.on('update-download-complete', (event, data) => callback(data));
    },
    onUpdateError: (callback) => {
        ipcRenderer.removeAllListeners('update-download-error');
        ipcRenderer.on('update-download-error', (event, data) => callback(data));
    },
    // تنزيل الأفلام والحلقات (electron/downloads.js) — يجب أن تطابق ipcMain.handle هناك
    downloads: {
        list: () => ipcRenderer.invoke('downloads-list'),
        enqueue: (req) => ipcRenderer.invoke('downloads-enqueue', req),
        pause: (id) => ipcRenderer.invoke('downloads-pause', id),
        resume: (id) => ipcRenderer.invoke('downloads-resume', id),
        remove: (id) => ipcRenderer.invoke('downloads-remove', id),
        setPlaybackActive: (active) => ipcRenderer.invoke('downloads-playback', !!active),
        // روابط ما لم يكتمل بعد بعنوان السيرفر وكلمة المرور الحاليين: [{ id, url, exp }]
        refreshUrls: (list) => ipcRenderer.invoke('downloads-urls', list),
        chooseFolder: () => ipcRenderer.invoke('downloads-choose-folder'),
        openFolder: () => ipcRenderer.invoke('downloads-open-folder'),
        showFile: (id) => ipcRenderer.invoke('downloads-show-file', id),
        onChanged: (callback) => {
            ipcRenderer.removeAllListeners('downloads-changed');
            ipcRenderer.on('downloads-changed', (event, data) => callback(data));
        }
    }
});

/**
 * إيقاظ الصفحة عند العودة للبرنامج.
 *
 * حين تكون الواجهة ساكنة (بلا فيديو) يتوقف مُركِّب كروميوم عن إنتاج الإطارات، فتعود النافذة
 * أحياناً بصورة قديمة لا تستجيب حتى يصل حدث إدخال — ولهذا كانت نافذة قوائم التشغيل تبدو
 * سوداء حتى الضغط على سهم. هنا نجبر إطاراً جديداً بتغيير شفافية غير مرئي.
 */
ipcRenderer.on('mizo-wake', function () {
    try {
        var b = document.body;
        if (!b) return;
        b.style.opacity = '0.999';
        requestAnimationFrame(function () {
            requestAnimationFrame(function () { b.style.opacity = ''; });
        });
    } catch (e) { }
});
