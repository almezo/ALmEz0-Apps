/**
 * تنزيل الأفلام والحلقات في برنامج الكمبيوتر للمشاهدة بدون إنترنت.
 *
 * نفس قواعد أندرويد (nat/Downloads.java) لأن لوحات Xtream تحظر الـIP عند كثرة الاتصالات:
 * - تنزيل واحد فقط في كل وقت، والباقي في طابور.
 * - اتصال واحد لكل ملف، بلا تقسيم لأجزاء متوازية.
 * - أثناء البث من السيرفر يُقطع التنزيل فوراً قبل أن يفتح المشغل اتصاله، ويكمل بعد إغلاقه.
 * - بلا إنترنت ينتظر الطابور عودته، والتعثر يُعاد بمهل متزايدة قبل إعلان الفشل.
 * الاستئناف بطلب Range من حجم الملف الجزئي (.part). معلومات كل ملف تُحفظ في downloads.json
 * مع نسخة محلية من الصورة، فصفحة التنزيلات تعمل بلا إنترنت.
 */
const { app, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const { URL, pathToFileURL } = require('url');

const QUEUED = 'queued', RUNNING = 'running', PAUSED = 'paused', DONE = 'done', FAILED = 'failed';
/*
 * محاولات متتالية بلا أي تقدّم قبل إعلان الفشل: 10 لتعذّر الوصول (نحو 20 دقيقة)، و24 لرفض «مشغول»
 * (الاشتراك مفتوح على جهاز آخر: نحو ساعتين). كانت 3 محاولات خلال نصف دقيقة، فانقطاع قصير للإنترنت أثناء
 * تنزيل موسم يُفشل كل حلقاته، ويلزم استئناف كل واحدة باليد. نفس القيم في Downloads.java.
 */
const MAX_NET_RETRIES = 10, MAX_BUSY_RETRIES = 24;
const RETRY_SECONDS = [5, 10, 20, 40, 60, 120, 180, 300];
/** بلا إنترنت: انتظار بلا حد (ليس فشلاً)، ومحاولة كل دقيقتين احتياطاً لو أخطأ ويندوز في حالة الشبكة. */
const OFFLINE_TRY_MS = 120000;
const NEXT_GAP_MS = 1500;
const OFFLINE = 'بانتظار عودة الإنترنت — يكمل وحده من حيث توقف';
const SPACE_MARGIN = 50 * 1024 * 1024;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ALmEz0/Desktop';

let items = [];
let settings = { dir: '' };
let playbackActive = false;
let current = null;       // العنصر الذي يتنزل الآن
let currentReq = null;    // طلب HTTP الجاري، يُقطع عند الإيقاف أو بدء المشاهدة
let posterReq = null;     // طلب صورة الملف الذي اكتمل
let working = false;
let wakeTimer = null;     // موعد أقرب ملف في الطابور
let offline = false, offlineTryAt = 0;
let getWindow = () => null;
let lastNotify = 0, notifyTimer = null;

/** ساعة لا تتأثر بتغيير وقت الجهاز. */
const mono = () => Math.round(process.uptime() * 1000);

function online() { try { return net.isOnline(); } catch (e) { return true; } }

function stateFile() { return path.join(app.getPath('userData'), 'downloads.json'); }

function defaultDir() {
    try { return path.join(app.getPath('videos'), 'ALmEz0'); } catch (e) { return path.join(app.getPath('downloads'), 'ALmEz0'); }
}

function downloadDir() {
    const d = settings.dir || defaultDir();
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) { }
    return d;
}

function load() {
    try {
        const data = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
        settings = Object.assign(settings, data.settings || {});
        items = (data.items || []).filter(i => {
            if (i.state === RUNNING) i.state = QUEUED; // كان يعمل عند إغلاق البرنامج: يكمل من ملفه الجزئي
            if (i.state !== DONE) {
                try { i.done = fs.statSync(i.file + '.part').size; } catch (e) { i.done = 0; }
            }
            i.retries = 0;
            // حُذف من خارج البرنامج: يخرج من القائمة. أما قرص خارجي مفصول الآن فملفاته باقية عليه
            return i.state !== DONE || fs.existsSync(i.file) || onMissingDisk(i);
        });
    } catch (e) { items = []; }
}

/** الملف على قرص أو فلاش ليس موصولاً الآن (كان يختفي من القائمة للأبد). */
function onMissingDisk(i) {
    const root = path.parse(String(i.file || '')).root;
    return !!root && !fs.existsSync(root);
}

let saveTimer = null;
function save(now) {
    const write = () => {
        saveTimer = null;
        try {
            // ملف جانبي ثم استبدال: انقطاع الكهرباء أثناء الكتابة كان يترك قائمة فارغة
            fs.writeFileSync(stateFile() + '.tmp', JSON.stringify({
                settings,
                items: items.map(i => Object.assign({}, i, { speed: 0, retries: 0, notBefore: 0 }))
            }));
            fs.renameSync(stateFile() + '.tmp', stateFile());
        } catch (e) { }
    };
    if (now) { if (saveTimer) clearTimeout(saveTimer); write(); return; }
    if (!saveTimer) saveTimer = setTimeout(write, 3000);
}

/** ما على القرص يُسأل عنه كل خمس ثوانٍ، لا مع كل تقدّم (مرتين في الثانية لكل ملف في القائمة). */
const seen = new WeakMap();
let free = 0, freeAt = 0;
function onDisk(i, now) {
    let s = seen.get(i);
    if (!s || now || Date.now() - s.at > 5000) {
        s = { at: Date.now(), poster: !!i.posterFile && fs.existsSync(i.posterFile), file: i.state === DONE && fs.existsSync(i.file) };
        seen.set(i, s);
    }
    return s;
}

function publicItem(i, now) {
    const s = onDisk(i, now === true);
    return Object.assign({}, i, {
        fileUrl: s.file ? pathToFileURL(i.file).href : '',
        missing: i.state === DONE && !s.file,
        posterUrl: s.poster ? pathToFileURL(i.posterFile).href : ''
    });
}

function snapshot(now = true) {
    if (now || Date.now() - freeAt > 5000) {
        try { const st = fs.statfsSync(downloadDir()); free = st.bavail * st.bsize; } catch (e) { free = 0; }
        freeAt = Date.now();
    }
    return {
        items: items.map(i => publicItem(i, now)),
        dir: settings.dir || defaultDir(),
        free,
        playbackActive,
        currentId: current ? current.id : null
    };
}

/** إشعار الواجهة: التغييرات الكبيرة فوراً، والتقدّم مرتين في الثانية على الأكثر. */
function notify(immediate) {
    const send = () => {
        notifyTimer = null;
        lastNotify = Date.now();
        const w = getWindow();
        if (w && !w.isDestroyed()) {
            w.webContents.send('downloads-changed', snapshot(immediate === true));
            const active = items.find(i => i.state === RUNNING);
            w.setProgressBar(active && active.total > 0 ? active.done / active.total : -1);
        }
    };
    if (immediate) { if (notifyTimer) clearTimeout(notifyTimer); send(); return; }
    if (notifyTimer) return;
    notifyTimer = setTimeout(send, Math.max(0, 500 - (Date.now() - lastNotify)));
}

function safeName(s) {
    let n = String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (n.length > 80) n = n.slice(0, 80).trim();
    // ويندوز يرفض الأسماء المنتهية بنقطة وأسماء الأجهزة المحجوزة (فيلم اسمه "Con" يفشل تنزيله)
    n = n.replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n += ' _';
    return n || 'ALmEz0';
}

/**
 * اسم ملف الحلقة يحمل الموسم والحلقة (Show - الحلقة 1 - S02E01). كان بلا موسم، فتأخذ الحلقة 1 من
 * الموسمين الاسم نفسه ويحذف آخرهما اكتمالاً ملف الأول.
 */
function fileBase(req) {
    const s = parseInt(req.season, 10) || 0, ep = parseInt(req.episode, 10) || 0;
    if (req.kind === 'episode' && (s > 0 || ep > 0)) {
        const two = (n) => (n < 10 ? '0' : '') + n;
        return `${req.title || ''} - S${two(s)}E${two(ep)}`;
    }
    return req.title;
}

/** الاسم محجوز إن كان لعنصر آخر في القائمة، ولو لم يبدأ تنزيله بعد (ويندوز لا يفرّق بين الحروف الكبيرة والصغيرة). */
function pathTaken(f, except) {
    const low = f.toLowerCase();
    return items.some(o => o !== except && o.file && o.file.toLowerCase() === low);
}

function uniqueFile(dir, title, ext, except) {
    const e = String(ext || 'mp4').replace(/[^A-Za-z0-9]/g, '') || 'mp4';
    const base = safeName(title);
    let f = path.join(dir, base + '.' + e), n = 2;
    while (fs.existsSync(f) || fs.existsSync(f + '.part') || pathTaken(f, except)) f = path.join(dir, `${base} (${n++}).${e}`);
    return f;
}

// ------------------------------------------------------------------ الأوامر

function enqueue(req) {
    let ex = items.find(i => i.id === req.id);
    if (ex) {
        if (ex.state === FAILED || ex.state === PAUSED) {
            ex.state = QUEUED; ex.error = ''; ex.retries = 0; ex.notBefore = 0; ex.url = req.url; ex.exp = Number(req.exp) || 0;
        }
    } else {
        const dir = downloadDir();
        ex = {
            id: req.id, kind: req.kind || 'movie', title: req.title || 'ALmEz0', subtitle: req.subtitle || '',
            poster: req.poster || '', url: req.url, ext: req.ext || 'mp4', contentKey: req.contentKey || req.id,
            accountId: req.accountId || '', exp: Number(req.exp) || 0, seriesId: req.seriesId || '', season: parseInt(req.season, 10) || 0, episode: parseInt(req.episode, 10) || 0,
            file: uniqueFile(dir, fileBase(req), req.ext),
            posterFile: path.join(dir, '.posters', safeName(req.id).replace(/\s/g, '_') + '.jpg'),
            state: QUEUED, error: '', total: 0, done: 0, speed: 0, retries: 0, createdAt: Date.now()
        };
        items.push(ex);
    }
    save(true);
    notify(true);
    work();
    return publicItem(ex);
}

function pause(id) {
    const i = items.find(x => x.id === id);
    if (!i || (i.state !== QUEUED && i.state !== RUNNING)) return;
    i.state = PAUSED; i.speed = 0;
    if (current === i && currentReq) currentReq.destroy();
    save(true); notify(true);
}

function resume(id) {
    const i = items.find(x => x.id === id);
    if (!i || (i.state !== PAUSED && i.state !== FAILED)) return;
    i.state = QUEUED; i.error = ''; i.retries = 0; i.notBefore = 0;
    save(true); notify(true); work();
}

/** عنوان السيرفر أو كلمة المرور تغيّرا والملف في الطابور منذ أيام: يكمل بالرابط الجديد. exp = انتهاء اشتراك حسابه. */
function refreshUrls(list) {
    for (const r of Array.isArray(list) ? list : []) {
        const i = r && items.find(x => x.id === r.id);
        if (!i || i.state === DONE) continue;
        i.exp = Number(r.exp) || 0;
        if (/^https?:\/\//i.test(String(r.url || ''))) i.url = r.url;
    }
    save();
}

function remove(id) {
    const i = items.find(x => x.id === id);
    if (!i) return;
    items = items.filter(x => x !== i);
    if (current === i && currentReq) currentReq.destroy();
    unlinkLater(i, [i.file + '.part', i.file, i.posterFile].filter(f => f && fs.existsSync(f)), 6);
    save(true); notify(true);
}

/** ويندوز يرفض حذف ملف ما زال مفتوحاً (في المشغل أو في كتابة لم تُغلق بعد): نعيد المحاولة بضع ثوانٍ. */
function unlinkLater(i, files, tries) {
    if (!files.length) return;
    setTimeout(() => {
        if (pathTaken(i.file, null)) return; // نُزّل من جديد بالاسم نفسه
        const left = files.filter(f => { try { fs.unlinkSync(f); return false; } catch (e) { return e.code !== 'ENOENT'; } });
        if (tries > 1) unlinkLater(i, left, tries - 1);
    }, 400);
}

/**
 * المشغل يبث من السيرفر: يُقطع اتصال التنزيل فوراً قبل أن يفتح المشغل اتصاله، فلا يلتقي
 * اتصالان باللوحة. يعيد وعداً يتحقق بعد إغلاق الاتصال (مع مهلة قصيرة للسيرفر).
 */
function setPlaybackActive(active) {
    if (playbackActive === !!active) return Promise.resolve();
    playbackActive = !!active;
    notify(true);
    if (!active) { work(); return Promise.resolve(); }
    if (posterReq) posterReq.destroy();
    if (current && currentReq) {
        current.state = QUEUED; // يكمل بعد المشاهدة بلا عدّ محاولة
        currentReq.destroy();
        return new Promise(r => setTimeout(r, 300));
    }
    return Promise.resolve();
}

/** أُعيد تحميل الصفحة أثناء المشاهدة: لم يبق من يقول إنها انتهت، فكانت التنزيلات تبقى موقوفة حتى إغلاق البرنامج. */
function pageChanged() {
    if (!playbackActive) return;
    // السيرفر يبقى يحسب اتصال المشغل لحظات بعد إغلاقه
    for (const i of items) if (i.state === QUEUED) i.notBefore = Math.max(i.notBefore || 0, mono() + 1500);
    setPlaybackActive(false);
}

async function chooseFolder() {
    const w = getWindow();
    const res = await dialog.showOpenDialog(w, {
        title: 'اختر مكان حفظ التنزيلات',
        defaultPath: downloadDir(),
        properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return snapshot();
    settings.dir = res.filePaths[0];
    save(true); notify(true);
    return snapshot();
}

// ------------------------------------------------------------------ العامل

/** hold(req): من يحتفظ بالطلب ليقطعه. كان طلب الصورة يحل محل طلب التنزيل، فلا ينقطع التنزيل عند بدء المشاهدة. */
function openRequest(url, from, hold, hop = 0) {
    return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(url); } catch (e) { reject(new Error('bad url')); return; }
        const headers = { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'identity' };
        if (from > 0) headers.Range = `bytes=${from}-`;
        const req = require('./vpn').get(u, { headers, timeout: 30000 }, res => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hop < 5) {
                res.resume();
                openRequest(new URL(res.headers.location, u).href, from, hold, hop + 1).then(resolve, reject);
                return;
            }
            resolve({ req, res });
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', reject);
        hold(req);
    });
}

function isBusyCode(c) {
    return c === 401 || c === 403 || c === 429 || (c >= 500 && c < 600);
}

/** خطأ كتابة على القرص (امتلأ، أو فُصل الفلاش، أو لا صلاحية) — ليس انقطاع إنترنت، فلا يُعاد تلقائياً. */
function diskError(e) {
    const err = e instanceof Error ? e : new Error(String(e));
    err.disk = true;
    return err;
}

function friendlyError(err) {
    if (err && err.code === 'SPACE') return 'المساحة غير كافية على الجهاز';
    if (err && err.notVideo) return 'السيرفر أرسل رسالة بدل الفيديو — حاول لاحقاً';
    if (err && err.disk) {
        if (err.code === 'ENOSPC') return 'امتلأ القرص — احذف ملفات ثم اضغط استئناف، وما تم تنزيله محفوظ';
        if (err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'EROFS') return 'لا يمكن الكتابة في مكان الحفظ — غيّر مكان التنزيل';
        return 'تعذّرت الكتابة في مكان الحفظ (هل فُصل الفلاش أو القرص؟) — ما تم تنزيله محفوظ';
    }
    if (err && err.httpCode) {
        const c = err.httpCode;
        if (c === 401 || c === 403) return `السيرفر رفض التنزيل (${c}) — قد يكون مشغولاً باتصال آخر أو انتهى الاشتراك`;
        if (c === 404) return 'الملف غير موجود على السيرفر';
        return `خطأ من السيرفر (${c})`;
    }
    return 'تعذّر الاتصال بالسيرفر';
}

/** يبدأ الملف من أوله في المحاولة التالية (اتصال واحد في كل مرة، فلا نفتح الثاني هنا). */
function restart(i, req) {
    req.destroy();
    try { fs.unlinkSync(i.file + '.part'); } catch (e) { }
    i.total = 0; i.done = 0;
    return new Error('restart');
}

async function downloadOne(i) {
    const part = i.file + '.part';
    try { fs.mkdirSync(path.dirname(i.file), { recursive: true }); } catch (e) { throw diskError(e); }
    let have = 0;
    try { have = fs.statSync(part).size; } catch (e) { }

    const { req, res } = await openRequest(i.url, have, r => { currentReq = r; });
    const range = String(res.headers['content-range'] || ''), size = /\/(\d+)\s*$/.exec(range), start = /(\d+)\s*-/.exec(range);
    let total, append;
    if (res.statusCode === 416 && have > 0) {
        // «تجاوزت آخر الملف»: إما اكتمل، أو تغيّر على السيرفر وصار أصغر
        const real = size ? parseInt(size[1], 10) : i.total;
        if (!(real > 0 && have === real)) throw restart(i, req);
        res.resume();
        i.total = real;
        return finish(i);
    } else if (res.statusCode === 206 && have > 0) {
        total = size ? parseInt(size[1], 10) : have + parseInt(res.headers['content-length'] || '0', 10);
        append = true;
        // جزء لا يبدأ من حيث توقفنا، أو ملف تغيّر حجمه على السيرفر: خلط الجزأين يُفسد الفيديو
        if ((start && parseInt(start[1], 10) !== have) || (i.total > 0 && total > 0 && total !== i.total)) throw restart(i, req);
    } else if (res.statusCode === 200) {
        total = parseInt(res.headers['content-length'] || '0', 10); // السيرفر تجاهل Range: من الصفر
        have = 0; append = false;
    } else {
        res.resume();
        const e = new Error('http'); e.httpCode = res.statusCode; throw e;
    }

    // لوحات ترد 200 بصفحة أو رسالة حين يكون الاشتراك مشغولاً: كانت تُحفظ «فيلماً» لا يعمل
    const kind = String(res.headers['content-type'] || '').toLowerCase();
    if (total < 1048576 && (/html|json/.test(kind) || (kind.startsWith('text/') && total > 0))) {
        req.destroy();
        const e = new Error('not video'); e.notVideo = true; throw e;
    }

    if (total > 0) {
        try {
            const st = fs.statfsSync(path.dirname(i.file));
            if (st.bavail * st.bsize < (total - have) + SPACE_MARGIN) {
                req.destroy();
                const e = new Error('space'); e.code = 'SPACE'; throw e;
            }
        } catch (e) { if (e.code === 'SPACE') throw e; }
    }

    i.total = total; i.done = have;
    await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
        let windowStart = Date.now(), windowBytes = 0, failed = false;
        // كان خطأ الكتابة (امتلاء القرص، فصل الفلاش) بلا معالج، فيُظهر البرنامج كله نافذة خطأ
        out.on('error', (e) => {
            if (failed) return;
            failed = true;
            try { res.destroy(); } catch (x) { }
            try { req.destroy(); } catch (x) { }
            reject(diskError(e));
        });
        res.on('data', chunk => {
            if (failed) return;
            have += chunk.length;
            windowBytes += chunk.length;
            i.done = have;
            const now = Date.now();
            if (now - windowStart >= 1000) {
                i.speed = Math.round(windowBytes * 1000 / (now - windowStart));
                windowStart = now; windowBytes = 0; i.retries = 0;
            }
            if (!out.write(chunk)) { res.pause(); out.once('drain', () => res.resume()); }
            save(); notify();
        });
        const end = (err) => { if (failed) return; out.end(() => { if (!failed) { if (err) reject(err); else resolve(); } }); };
        res.on('end', () => end(total > 0 && have < total ? new Error('incomplete') : null));
        res.on('aborted', () => end(new Error('aborted')));
        res.on('error', end);
        req.on('error', end);
        req.on('close', () => { if (!res.complete) end(new Error('closed')); });
    });
    await finish(i);
}

/** برنامج الحماية يمسك الملف لحظات بعد اكتماله، فيرفض ويندوز تغيير اسمه: نعيد المحاولة قبل إعلان الفشل. */
async function renameSoon(from, to) {
    for (let n = 0; ; n++) {
        try { fs.renameSync(from, to); return; } catch (e) {
            if (n >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
            await new Promise(r => setTimeout(r, 500));
        }
    }
}

async function finish(i) {
    try {
        const part = i.file + '.part';
        if (fs.existsSync(i.file)) {
            if (pathTaken(i.file, i)) {
                // الاسم لملف تنزيل آخر (من نسخة سابقة كانت تكرر الأسماء): لا نحذفه، نحفظ باسم جديد
                const ext = path.extname(i.file).slice(1);
                i.file = uniqueFile(path.dirname(i.file), path.basename(i.file, path.extname(i.file)), ext || i.ext, i);
            } else {
                fs.unlinkSync(i.file);
            }
        }
        await renameSoon(part, i.file);
        if (!items.includes(i)) { unlinkLater(i, [i.file], 6); return; } // أُلغي في هذه اللحظة
        i.state = DONE; i.error = ''; i.speed = 0;
        i.done = fs.statSync(i.file).size;
        if (!i.total) i.total = i.done;
    } catch (e) {
        i.state = FAILED; i.error = 'تعذّر حفظ الملف';
    }
    save(true); notify(true);
}

/** نسخة محلية من الصورة لصفحة التنزيلات بلا إنترنت. قبل الملف التالي لا معه: قد تكون على السيرفر نفسه. */
async function savePoster(i) {
    if (!i.poster || !/^https?:/i.test(i.poster) || fs.existsSync(i.posterFile)) return;
    const tmp = i.posterFile + '.tmp', timer = setTimeout(() => { if (posterReq) posterReq.destroy(); }, 10000);
    try {
        const { res } = await openRequest(i.poster, 0, r => { posterReq = r; });
        if (res.statusCode !== 200) { res.resume(); return; }
        fs.mkdirSync(path.dirname(i.posterFile), { recursive: true });
        await new Promise((ok, no) => {
            const out = fs.createWriteStream(tmp);
            out.on('finish', () => (res.complete ? ok() : no(new Error('cut'))));
            out.on('error', no);
            res.on('error', no);
            res.on('aborted', () => no(new Error('aborted')));
            res.pipe(out);
        });
        fs.renameSync(tmp, i.posterFile);
        notify(true);
    } catch (e) {
        try { fs.unlinkSync(tmp); } catch (x) { }
    } finally {
        clearTimeout(timer);
        posterReq = null;
    }
}

/** هل ننتظر عودة الشبكة الآن؟ ويحدّث نص الطابور عند تغيّر الحالة. */
function waitForNetwork() {
    const now = mono(), off = !online();
    if (off !== offline) {
        offline = off;
        if (off) offlineTryAt = now + OFFLINE_TRY_MS;
        for (const i of items) {
            if (i.state !== QUEUED) continue;
            if (off) i.error = OFFLINE;
            else { if (i.error === OFFLINE) i.error = ''; i.notBefore = 0; } // عادت الشبكة: لا ننتظر بقية المهلة
        }
        notify(true);
    }
    if (!off) return false;
    if (now < offlineTryAt) return true;
    offlineTryAt = now + OFFLINE_TRY_MS;
    return false;
}

/** مهلة متزايدة للملف المتعثر ولكل ما ينتظر من الحساب نفسه: السيرفر المتوقف لا يُسأل عن كل حلقة على حدة. */
function holdBack(i) {
    const until = mono() + RETRY_SECONDS[Math.min(i.retries, RETRY_SECONDS.length) - 1] * 1000;
    for (const o of items) {
        if (o === i || (o.state === QUEUED && i.accountId && o.accountId === i.accountId)) o.notBefore = Math.max(o.notBefore || 0, until);
    }
}

/** اللوحة تبقى تحسب الاتصال المنتهي لحظات، والطلب الملاصق له يُرفض «مشغول»: مهلة قصيرة قبل الملف التالي من الحساب نفسه. */
function spaceOut(i) {
    const until = mono() + NEXT_GAP_MS;
    for (const o of items) {
        if (o.state === QUEUED && i.accountId && o.accountId === i.accountId) o.notBefore = Math.max(o.notBefore || 0, until);
    }
}

function afterFailure(i, err) {
    // رفض "مشغول" (403 وأخواتها) مؤقت: التنزيل يُستأنف بعد ثانية من إغلاق المشغل، واللوحة ذات
    // الاتصال الواحد تبقى تحسب اتصال المشغل ثوانيَ
    const code = err.httpCode || 0, busy = isBusyCode(code) || !!err.notVideo;
    const lost = !busy && !code && err.code !== 'SPACE' && !err.disk;
    if (lost && !online()) { // انقطع الإنترنت كله: ليست محاولة فاشلة
        i.state = QUEUED;
        i.error = OFFLINE;
        return;
    }
    i.retries = (i.retries || 0) + 1;
    const over = (code === 401 || code === 403) && i.exp > 0 && i.exp < Date.now();
    if (!over && i.retries <= (busy ? MAX_BUSY_RETRIES : lost ? MAX_NET_RETRIES : 0)) {
        i.state = QUEUED; // انقطاع مؤقت: يعيد المحاولة من حيث توقف
        i.error = busy ? 'السيرفر مشغول، إعادة المحاولة…' : 'انقطع الاتصال، إعادة المحاولة…';
        holdBack(i);
    } else {
        i.state = FAILED;
        i.error = over ? 'انتهى اشتراك هذا الحساب — جدّده ثم اضغط استئناف' : friendlyError(err);
    }
}

async function runOne(i) {
    i.state = RUNNING; i.error = '';
    current = i;
    save(true); notify(true);
    try {
        await downloadOne(i);
    } catch (err) {
        i.speed = 0;
        // غير ذلك: أُلغي أو أوقفه العميل أو قُطع لأن المشاهدة بدأت (يكمل بعدها بلا عدّ محاولة)
        if (items.includes(i) && i.state === RUNNING) {
            if (playbackActive) i.state = QUEUED; else afterFailure(i, err);
        }
        save(true); notify(true);
    } finally {
        current = null; currentReq = null;
    }
    if (i.state === DONE) spaceOut(i);
    if (i.state === DONE && !playbackActive) await savePoster(i);
}

/** ملف واحد في كل مرة. وإن لم يحن دور أحد (مهلة إعادة أو لا إنترنت) تُضبط ساعة لأقرب موعد. */
async function work() {
    if (working) return;
    working = true;
    clearTimeout(wakeTimer);
    try {
        while (!playbackActive) { // يكمل عند إغلاق المشغل (setPlaybackActive(false))
            const queued = items.filter(i => i.state === QUEUED);
            if (!queued.length) { offline = false; break; }
            const wait = waitForNetwork() ? 5000 : 0, now = mono();
            const next = wait ? null : queued.find(i => !(i.notBefore > now));
            if (!next) {
                wakeTimer = setTimeout(work, wait || Math.max(200, Math.min(60000, Math.min(...queued.map(i => i.notBefore || 0)) - now)));
                break;
            }
            await runOne(next);
        }
    } finally {
        working = false;
        notify(true);
    }
}

// ------------------------------------------------------------------ التسجيل

function init(ipcMain, windowGetter) {
    getWindow = windowGetter;
    load();
    app.on('web-contents-created', (e, wc) => wc.on('did-navigate', () => {
        const w = getWindow();
        if (w && !w.isDestroyed() && w.webContents === wc) pageChanged();
    }));
    ipcMain.handle('downloads-list', () => snapshot());
    ipcMain.handle('downloads-enqueue', (e, req) => enqueue(req));
    ipcMain.handle('downloads-pause', (e, id) => { pause(id); return snapshot(); });
    ipcMain.handle('downloads-resume', (e, id) => { resume(id); return snapshot(); });
    ipcMain.handle('downloads-remove', (e, id) => { remove(id); return snapshot(); });
    ipcMain.handle('downloads-playback', (e, active) => setPlaybackActive(active));
    ipcMain.handle('downloads-urls', (e, list) => refreshUrls(list));
    ipcMain.handle('downloads-choose-folder', () => chooseFolder());
    ipcMain.handle('downloads-open-folder', () => shell.openPath(downloadDir()));
    ipcMain.handle('downloads-show-file', (e, id) => {
        const i = items.find(x => x.id === id);
        if (i && fs.existsSync(i.file)) shell.showItemInFolder(i.file);
    });
    // ما بقي في الطابور من جلسة سابقة يكمل بعد فتح البرنامج بقليل
    setTimeout(work, 4000);
}

/** شُغّل VPN أو أُوقف أو غُيّرت دولته: ما كان ينتظر بسبب رفض السيرفر يُجرَّب الآن من العنوان الجديد. */
function routeChanged() {
    items.forEach(i => { if (i.state === QUEUED) i.notBefore = 0; });
    work();
}

module.exports = { init, routeChanged };
