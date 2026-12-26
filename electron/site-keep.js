/**
 * ملف النسخة المؤمَّنة من ذاكرة الصفحة (mz-keep.js يشرح السبب): الدخول والحسابات لا تضيع مع انقطاع الكهرباء.
 * الكتابة في ملف جانبي يصل القرص أولاً (fsync) ثم يحل مكان القديم، والنسخة السابقة تبقى احتياطاً.
 */
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 4 * 1024 * 1024;
let latest = null;      // آخر نص وصل ولم تبدأ كتابته
let underway = null;    // النص الذي يُكتب الآن
let ended = false;      // كُتبت نسخة الإغلاق: كتابة أقدم منها لا تحل مكانها
let current = null;     // آخر نسخة معروفة، تُقرأ من القرص مرة واحدة

const file = () => path.join(app.getPath('userData'), 'site-keep.json');

/** صفحات البرنامج نفسه فقط: فيها حسابات العميل. */
function local(event) {
    try { return String(event.senderFrame.url).startsWith('file:') && event.senderFrame === event.sender.mainFrame; } catch (e) { return false; }
}

function read() {
    if (current !== null) return current;
    return (current = fromDisk());
}

function fromDisk() {
    for (const f of [file(), file() + '.bak']) {
        try {
            const t = fs.readFileSync(f, 'utf8');
            if (JSON.parse(t).n > 0) return t;
        } catch (e) { }
    }
    return '';
}

function swap(tmp) {
    // النسخة السابقة تبقى إلى أن تنجح التالية. ملف محجوز لحظة (مضاد الفيروسات): يبقى القديم وتُعاد مع الحفظ التالي
    try { fs.copyFileSync(file(), file() + '.bak'); } catch (e) { }
    fs.renameSync(tmp, file());
}

async function write() {
    if (underway !== null || latest === null) return;
    while (latest !== null && !ended) {
        const text = underway = latest, tmp = file() + '.tmp';
        latest = null;
        try {
            const h = await fs.promises.open(tmp, 'w');
            try { await h.writeFile(text, 'utf8'); await h.sync(); } finally { await h.close(); }
            if (!ended) swap(tmp);
        } catch (e) {
            console.warn('site keep:', e && e.code);
        }
    }
    underway = null;
}

/** البرنامج يُغلق: ما وصل في آخر لحظة يُكتب قبل الخروج. */
function writeNow() {
    const text = latest !== null ? latest : underway, tmp = file() + '.end';
    if (text === null) return;
    latest = null;
    ended = true;
    try {
        const h = fs.openSync(tmp, 'w');
        try { fs.writeSync(h, text, 0, 'utf8'); fs.fsyncSync(h); } finally { fs.closeSync(h); }
        swap(tmp);
    } catch (e) {
        console.warn('site keep:', e && e.code);
    }
}

function init() {
    ipcMain.on('keep-load', event => { event.returnValue = local(event) ? read() : ''; });
    ipcMain.on('keep-save', (event, text) => {
        if (!local(event) || typeof text !== 'string' || text.length > MAX_BYTES || !text.startsWith('{"n":')) return;
        latest = current = text;
        write();
    });
    app.on('will-quit', writeNow);
}

module.exports = { init };
