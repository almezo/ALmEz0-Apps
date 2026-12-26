'use strict';
/**
 * التنزيل المسبق على القرص (وضع النت الضعيف، الأفلام والحلقات) — نفس ReadAhead.java في أندرويد.
 *
 * المشكلة: كروميوم يخزّن قدّام المشاهدة ثواني قليلة بس للفيديو العادي، فلما النت يهبط دقيقة الفيلم
 * يقطّع حتى لو النت في المتوسط يكفي. هنا خادم صغير داخل البرنامج (127.0.0.1 فقط، برمز سري) يفتح
 * اتصالاً واحداً بالسيرفر (نفس اتصال المشاهدة، اللوحة تسمح باتصال واحد) ويسحب الفيلم بأقصى سرعة النت
 * إلى ملفات صغيرة على القرص، والمشغل يقرا منها. فالفيلم يسبق المشاهدة بدقائق كثيرة.
 *
 * - التقديم داخل اللي تنزّل: فوري بلا اتصال جديد. لبرّا: نسكّروا الاتصال ونفتحوا من المكان الجديد.
 * - السيرفر يرفض لأنه لسه يحسب الاتصال القديم (403/429/5xx): انتظارات هادئة متباعدة.
 * - مساحة محدودة: اللي فات من زمان ينمسح، وما نسبقوش أكثر من حد المساحة.
 * - كل الأرقام (حجم القطعة، المساحة، الانتظارات) نفس أندرويد.
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { URL } = require('url');

const CHUNK = 4 * 1024 * 1024;
const JUMP_TOL = 3 * 1024 * 1024;        // قراءة قدّام القارئ بأقل من هذا: نستنوه بدل اتصال جديد
const BACK_KEEP = 64 * 1024 * 1024;      // نحتفظوا بهذا وراء مكان المشاهدة (ترجيع قصير بلا اتصال)
const IDLE_CLOSE_MS = 20000;             // القارئ موقّف (سبق بزاف) أكثر من هذا: نسكّروا الاتصال
const BUSY_DELAYS_MS = [1500, 3000, 4500, 6000, 6000, 8000];
const OPEN_WAIT_MS = 45000;
const SERVE_SLICE = 256 * 1024;
const SWITCH_GAP_MS = 1500;
let lastUpAt = 0; // آخر لحظة كان فيها اتصال بالسيرفر مفتوح

let server = null, port = 0;
const token = crypto.randomBytes(16).toString('hex');
let userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ALmEz0/Desktop';
let uaChecked = false;
const baseDir = path.join(os.tmpdir(), 'almezo-readahead');
const dir = path.join(baseDir, String(process.pid));

// ---------------------------------------------------------------- الحالة (فيلم واحد في كل وقت)
let url = null, total = -1, contentType = 'video/mp4';
const chunks = new Map(); // idx -> {idx, file, fd, from, to}
let stored = 0;
let readerFrom = -1, readerPos = -1, wantPos = 0, restartTo = -1;
let fatal = null, diskCap = 0, aheadCap = 0;
let paused = false, pausedSince = 0;
let up = null;           // {req, res, pos, skip, gen}
let opening = false, upGen = 0;
let busyTry = 0, backoffUntil = 0, backoffTimer = null;
let idleTimer = null;
let waiters = [];
// قياس السرعة: من وقت التحميل الفعلي بس (مش وقت التوقيف لما نسبقوا)
let winB = [], winMs = [], accB = 0, accMs = 0, lastDataAt = 0, netBps = -1;
let sessionGen = 0;
let clientGen = 0; // أكبر رقم فتح وصل من المشغل

function log(m) { try { console.log('[readahead] ' + m); } catch (e) { } }

function notifyAll() {
    const w = waiters;
    waiters = [];
    for (const f of w) { try { f(); } catch (e) { } }
}
function waitFor(ms) {
    return new Promise((resolve) => {
        let done = false;
        const fin = () => {
            if (done) return;
            done = true;
            clearTimeout(t);
            const i = waiters.indexOf(fin);
            if (i >= 0) waiters.splice(i, 1);
            resolve();
        };
        const t = setTimeout(fin, ms);
        waiters.push(fin);
    });
}

// ---------------------------------------------------------------- الملفات
function available(pos) {
    const c = chunks.get(Math.floor(pos / CHUNK));
    if (!c) return 0;
    const o = pos % CHUNK;
    return o >= c.from && o < c.to ? c.to - o : 0;
}
/** آخر بايت متواصل من pos (pos نفسه لو مش موجود). */
function contiguousEnd(pos) {
    let p = pos;
    for (;;) {
        const c = chunks.get(Math.floor(p / CHUNK));
        if (!c) return p;
        const o = p % CHUNK;
        if (o < c.from || o >= c.to) return p;
        p = c.idx * CHUNK + c.to;
        if (c.to < CHUNK) return p;
    }
}
function writeData(pos, buf) {
    let done = 0;
    while (done < buf.length) {
        const p = pos + done;
        const idx = Math.floor(p / CHUNK);
        const o = p % CHUNK;
        const k = Math.min(buf.length - done, CHUNK - o);
        let c = chunks.get(idx);
        if (!c) {
            evictFor();
            const file = path.join(dir, 'ra_' + idx + '.bin');
            c = { idx, file, fd: fs.openSync(file, 'w+'), from: o, to: o };
            chunks.set(idx, c);
        } else if (o !== c.to) {
            // كتابة مش متواصلة مع اللي في الملف (قفزة): نبداو الملف هذا من جديد
            stored -= c.to - c.from;
            c.from = c.to = o;
        }
        fs.writeSync(c.fd, buf, done, k, o);
        c.to += k;
        stored += k;
        done += k;
    }
}
/** المساحة: نمسحوا الأبعد ورا مكان المشاهدة أولاً، وبعدين الأبعد قدّامه. */
function evictFor() {
    if (stored + CHUNK <= diskCap) return;
    const playIdx = Math.floor(wantPos / CHUNK);
    const dist = (c) => (c.idx < playIdx ? (playIdx - c.idx) * 4 : c.idx - playIdx);
    const order = Array.from(chunks.values()).sort((a, b) => dist(b) - dist(a));
    for (const c of order) {
        if (stored + CHUNK <= diskCap) break;
        const start = c.idx * CHUNK;
        if (start + CHUNK > wantPos - BACK_KEEP && start <= wantPos + CHUNK) continue; // اللي حوالين المشاهدة يبقى
        removeChunk(c);
    }
}
function removeChunk(c) {
    chunks.delete(c.idx);
    stored -= c.to - c.from;
    try { fs.closeSync(c.fd); } catch (e) { }
    try { fs.unlinkSync(c.file); } catch (e) { }
}
function dropAll() {
    for (const c of Array.from(chunks.values())) removeChunk(c);
    chunks.clear();
    stored = 0;
    try {
        for (const f of fs.readdirSync(dir)) if (f.startsWith('ra_')) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { } }
    } catch (e) { }
}
function computeCaps() {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { }
    let free = 2 * 1024 * 1024 * 1024;
    try { const s = fs.statfsSync(dir); free = s.bavail * s.bsize; } catch (e) { }
    // نص المساحة الفاضية بس، وبحد أقصى 1.5 جيجا (نفس أندرويد)
    diskCap = Math.max(256 * 1024 * 1024, Math.min(1536 * 1024 * 1024, Math.floor(free * 0.45)));
    if (free < 400 * 1024 * 1024) diskCap = Math.max(96 * 1024 * 1024, Math.floor(free / 3));
    aheadCap = Math.max(32 * 1024 * 1024, diskCap - BACK_KEEP - 2 * CHUNK);
    log('caps disk=' + (diskCap >> 20) + 'MB ahead=' + (aheadCap >> 20) + 'MB');
}

// ---------------------------------------------------------------- القارئ: اتصال واحد بالسيرفر
function closeUp() {
    const u = up;
    if (u) lastUpAt = Date.now();
    up = null;
    upGen++;
    opening = false;
    lastDataAt = 0;
    if (u) {
        try { u.res && u.res.destroy(); } catch (e) { }
        try { u.req.destroy(); } catch (e) { }
    }
}
function requestRestart(pos) {
    if (restartTo === pos) return;
    restartTo = pos;
    log('restart at ' + pos);
    closeUp();
    notifyAll();
    pump();
}
function near(pos) {
    if (readerPos < 0 || restartTo >= 0) return restartTo >= 0 && restartTo <= pos && pos <= restartTo + JUMP_TOL;
    return pos >= readerFrom && pos <= readerPos + JUMP_TOL;
}

function measure(n, dt) {
    accB += n;
    accMs += Math.max(1, dt);
    if (accMs < 1000) return;
    winB.push(accB); winMs.push(accMs);
    if (winB.length > 12) { winB.shift(); winMs.shift(); }
    accB = 0; accMs = 0;
    const b = winB.reduce((x, y) => x + y, 0), ms = winMs.reduce((x, y) => x + y, 0);
    if (ms >= 2000) netBps = b * 1000 / ms;
}

let pumping = false, pumpAgain = false;
/** يقرر شنو يدير القارئ الآن (نفس حلقة الخيط في أندرويد، بس بالأحداث). */
function pump() {
    if (pumping) { pumpAgain = true; return; }
    pumping = true;
    try {
        do { pumpAgain = false; pumpOnce(); } while (pumpAgain);
    } finally { pumping = false; }
}
function pumpOnce() {
    if (!url) return;
    if (restartTo >= 0) {
        closeUp();
        readerFrom = readerPos = restartTo;
        restartTo = -1;
        fatal = null;
        busyTry = 0; backoffUntil = 0;
    }
    if (readerPos < 0) readerFrom = readerPos = wantPos;
    // المشغل رجع لمكان قبل القارئ وبينهم فراغ قريب: نكمّلوا الفراغ أولاً (وإلا يقطّع لما يوصله)
    const ce = contiguousEnd(wantPos);
    const br = byteRate();
    const soon = Math.max(16 * 1024 * 1024, br > 0 ? br * 90 : 0);
    if (ce < readerFrom && ce - wantPos < soon && (total < 0 || ce < total)) {
        closeUp();
        readerFrom = readerPos = ce;
        log('fill gap at ' + ce);
    }
    // اللي عندنا أصلاً ما نعاودوش ننزلوه
    const have = contiguousEnd(readerPos);
    if (have > readerPos) {
        closeUp();
        readerPos = have;
        if (readerFrom > readerPos) readerFrom = readerPos;
    }
    if (total >= 0 && readerPos >= total) {
        // وصلنا لآخر الملف: لو فيه فراغ بين المشاهدة والآخر نكملوه، وإلا نرتاحوا
        closeUp();
        const gap = contiguousEnd(wantPos);
        if (gap < total) readerFrom = readerPos = gap;
        else return;
    }
    const ahead = readerPos - wantPos;
    if (fatal || ahead > aheadCap || (paused && ahead > aheadCap - CHUNK * 4)) {
        // سبقنا بزاف (أو فشل نهائي ينتظر طلب جديد): نوقفوا، ولو طال السكوت نسكّروا الاتصال
        if (!paused) { paused = true; pausedSince = Date.now(); }
        if (up && up.res) { try { up.res.pause(); } catch (e) { } lastDataAt = 0; }
        if (up && Date.now() - pausedSince > IDLE_CLOSE_MS) { closeUp(); log('idle close at ' + readerPos); }
        if (!idleTimer) idleTimer = setTimeout(() => { idleTimer = null; pump(); }, 1000);
        return;
    }
    paused = false;
    if (up) {
        if (up.pos === readerPos || up.skip > 0) {
            if (up.res && up.res.isPaused()) { lastDataAt = Date.now(); up.res.resume(); }
            return;
        }
        closeUp();
    }
    if (opening) return;
    const now = Date.now();
    if (now < backoffUntil) {
        if (!backoffTimer) backoffTimer = setTimeout(() => { backoffTimer = null; pump(); }, backoffUntil - now + 5);
        return;
    }
    openUp(readerPos);
}

function openUp(start, target, hop) {
    const gen = ++upGen;
    opening = true;
    const sGen = sessionGen;
    let u;
    try { u = new URL(target || url); } catch (e) { failHard(e, 0); return; }
    if (!uaChecked) {
        // نفس هوية المشغل نفسه (كروميوم) عند السيرفر، بعد ما يجهز البرنامج
        uaChecked = true;
        try { const { session } = require('electron'); userAgent = session.defaultSession.getUserAgent() || userAgent; } catch (e) { }
    }
    const headers = { 'User-Agent': userAgent, 'Accept': '*/*', 'Accept-Encoding': 'identity', 'Range': 'bytes=' + start + '-' };
    const t0 = Date.now();
    const req = require('./vpn').get(u, { headers, timeout: 30000, agent: false }, (res) => {
        if (gen !== upGen || sGen !== sessionGen) { try { res.destroy(); } catch (e) { } return; }
        const code = res.statusCode;
        if (code >= 300 && code < 400 && res.headers.location && (hop || 0) < 5) {
            res.resume();
            opening = false;
            openUp(start, new URL(res.headers.location, u).href, (hop || 0) + 1);
            return;
        }
        if (code !== 200 && code !== 206) {
            res.resume();
            opening = false;
            const e = new Error('http ' + code); e.httpCode = code;
            onUpError(gen, e);
            return;
        }
        let skip = 0;
        if (code === 206) {
            const m = /\/(\d+)\s*$/.exec(res.headers['content-range'] || '');
            if (m && total < 0) total = parseInt(m[1], 10);
        } else {
            // السيرفر تجاهل Range: الرد من أول الملف، نفوّتوا لين نوصلوا مكاننا
            const len = parseInt(res.headers['content-length'] || '-1', 10);
            if (len > 0 && total < 0) total = len;
            skip = start;
        }
        if (res.headers['content-type'] && !/text|html|json/i.test(res.headers['content-type'])) contentType = res.headers['content-type'];
        opening = false;
        up = { req, res, pos: start, skip, gen };
        lastDataAt = Date.now();
        log('open at ' + start + ' code=' + code + ' in ' + (Date.now() - t0) + 'ms total=' + total);
        notifyAll();
        res.on('data', (buf) => onData(gen, buf));
        res.on('end', () => onEnd(gen));
        res.on('error', (e) => onUpError(gen, e));
        res.on('aborted', () => onUpError(gen, new Error('aborted')));
        pump();
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => { if (gen === upGen) { opening = false; onUpError(gen, e); } });
    up = null;
    // الطلب نفسه يتحفظ باش نقدروا نلغوه أثناء الفتح
    up = { req, res: null, pos: start, skip: 0, gen, pending: true };
}

function onData(gen, buf) {
    if (!up || up.gen !== gen) return;
    const now = Date.now();
    const dt = lastDataAt ? now - lastDataAt : 1;
    lastDataAt = now;
    measure(buf.length, dt);
    if (up.skip > 0) {
        if (buf.length <= up.skip) { up.skip -= buf.length; return; }
        buf = buf.subarray(up.skip);
        up.skip = 0;
    }
    busyTry = 0; // عدّاد المحاولات يرجع لأوله بعد وصول بيانات فعلاً، لا بمجرد فتح الاتصال (نفس أندرويد)
    if (up.pos === readerPos) {
        try { writeData(up.pos, buf); }
        catch (e) { failHard(e, 0); return; }
        readerPos += buf.length;
    }
    up.pos += buf.length;
    notifyAll();
    pump();
}
function onEnd(gen) {
    if (!up || up.gen !== gen) return;
    // السيرفر أنهى الرد قبل آخر الملف: يُعامل كانقطاع (مهلة ثم إعادة فتح)، وكان يُعاد الفتح فوراً بلا توقف
    // فتمتلئ اللوحة بالطلبات (نفس أندرويد)
    if (total >= 0 ? up.pos < total : up.pos === 0) { onUpError(gen, new Error('early end at ' + up.pos)); return; }
    if (total < 0) total = up.pos;
    closeUp();
    notifyAll();
    pump();
}
function onUpError(gen, e) {
    if (gen !== upGen) return; // انلغى عمداً (قفزة أو فيلم ثاني): مش خطأ
    closeUp();
    const code = e && e.httpCode || 0;
    log('read error code=' + code + ' ' + (e && e.message));
    const missing = code === 404 || code === 410 || code === 416;
    if (!missing && busyTry < BUSY_DELAYS_MS.length) {
        backoffUntil = Date.now() + BUSY_DELAYS_MS[busyTry++];
        pump();
        return;
    }
    failHard(e, code);
}
function failHard(e, code) {
    closeUp();
    fatal = e || new Error('failed');
    fatal.httpCode = code || fatal.httpCode || 502;
    notifyAll();
}

function byteRate() {
    return durationSec > 0 && total > 0 ? total / durationSec : 0;
}
let durationSec = 0;

// ---------------------------------------------------------------- المشغل يقرا (خادم محلي)
function resetFor(u) {
    // فيلم/حلقة ثانية واتصال القديم كان مفتوح: مهلة قبل الجديد (اللوحة تسمح باتصال واحد)
    const hadUp = !!up || lastUpAt > Date.now() - SWITCH_GAP_MS;
    closeUp();
    dropAll();
    sessionGen++;
    url = u;
    total = -1;
    contentType = 'video/mp4';
    readerFrom = readerPos = -1;
    restartTo = -1;
    fatal = null;
    durationSec = 0;
    netBps = -1; winB = []; winMs = []; accB = 0; accMs = 0;
    busyTry = 0; backoffUntil = hadUp ? Date.now() + SWITCH_GAP_MS : 0;
    paused = false;
    computeCaps();
}

async function attach(u, pos) {
    if (u !== url) resetFor(u);
    wantPos = pos;
    if (fatal) { fatal = null; restartTo = pos; }
    if (available(pos) <= 0 && !near(pos)) requestRestart(pos);
    pump();
    const deadline = Date.now() + OPEN_WAIT_MS;
    // نستنوا لين نعرفوا طول الملف (أول رد من السيرفر) باش المشغل يعرف الحجم
    while (total < 0 && !fatal && url === u && Date.now() < deadline) await waitFor(250);
    if (url !== u) throw Object.assign(new Error('replaced'), { httpCode: 503 });
    if (fatal) throw fatal;
    if (total < 0) throw Object.assign(new Error('timeout'), { httpCode: 504 });
    return total;
}

function readSlice(pos, max) {
    const c = chunks.get(Math.floor(pos / CHUNK));
    const n = Math.min(max, available(pos));
    if (!c || n <= 0) return null;
    const b = Buffer.allocUnsafe(n);
    const got = fs.readSync(c.fd, b, 0, n, pos % CHUNK);
    return got > 0 ? b.subarray(0, got) : null;
}

async function handle(req, res) {
    const parts = (req.url || '').split('?');
    if (parts[0] !== '/' + token + '/v') { res.writeHead(404); res.end(); return; }
    const q = new URLSearchParams(parts[1] || '');
    const u = q.get('u') || '';
    const g = parseInt(q.get('g') || '0', 10) || 0;
    if (g > clientGen) clientGen = g;
    if (!/^https?:\/\//i.test(u)) { res.writeHead(400); res.end(); return; }
    let aborted = false;
    req.on('close', () => { aborted = true; notifyAll(); });
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let size;
    try { size = await attach(u, start); }
    catch (e) { if (!aborted) { res.writeHead(e.httpCode || 502); res.end(); } return; }
    if (aborted) return;
    if (start >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return; }
    let end = m && m[2] ? Math.min(size - 1, parseInt(m[2], 10)) : size - 1;
    const headers = { 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Cache-Control': 'no-store' };
    if (m) { headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size; res.writeHead(206, headers); }
    else res.writeHead(200, headers);
    let pos = start;
    const myUrl = u;
    while (!aborted && pos <= end) {
        if (url !== myUrl) break;
        wantPos = pos;
        const b = readSlice(pos, Math.min(SERVE_SLICE, end - pos + 1));
        if (b) {
            pump(); // القارئ يمكن موقّف لأنه سبق: مكان المشاهدة تحرك
            pos += b.length;
            if (!res.write(b)) {
                await new Promise((r) => {
                    const fin = () => { res.off('drain', fin); res.off('close', fin); r(); };
                    res.on('drain', fin); res.on('close', fin);
                });
            }
            continue;
        }
        if (fatal) break;
        if (!near(pos)) requestRestart(pos);
        await waitFor(250);
    }
    try { res.end(); } catch (e) { }
    if (pos <= end) { try { res.destroy(); } catch (e) { } }
}

// ---------------------------------------------------------------- الواجهة
function release() {
    closeUp();
    dropAll();
    sessionGen++;
    url = null;
    total = -1;
    readerFrom = readerPos = -1;
    restartTo = -1;
    fatal = null;
    durationSec = 0;
    netBps = -1;
    notifyAll();
}

function stats() {
    const br = byteRate();
    const ahead = url ? Math.max(0, contiguousEnd(wantPos) - wantPos) : 0;
    return {
        active: !!url,
        netBps: netBps,
        byteRate: br,
        ratio: br > 0 && netBps > 0 ? netBps / br : -1,
        aheadBytes: ahead,
        aheadSec: br > 0 ? ahead / br : 0,
        complete: !!(url && total > 0 && contiguousEnd(wantPos) >= total),
        total: total
    };
}

function start() {
    if (server) return Promise.resolve();
    // بقايا تشغيل قديم (البرنامج تسكّر فجأة): نمسحوها
    try {
        for (const d of fs.readdirSync(baseDir)) { if (d !== String(process.pid)) fs.rmSync(path.join(baseDir, d), { recursive: true, force: true }); }
    } catch (e) { }
    return new Promise((resolve) => {
        server = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.destroy(); } catch (e) { } }); });
        server.on('error', (e) => { log('server error ' + e.message); resolve(); });
        server.listen(0, '127.0.0.1', () => { port = server.address().port; log('listening ' + port); resolve(); });
    });
}

function init(ipcMain, app, getWindow) {
    const ready = start();
    // أُعيد تحميل الصفحة أثناء المشاهدة: الصفحة التي تطلب الإغلاق ذهبت، فيبقى الاتصال بالسيرفر مفتوحاً
    app.on('web-contents-created', (e, wc) => wc.on('did-navigate', () => {
        const w = getWindow && getWindow();
        if (url && w && !w.isDestroyed() && w.webContents === wc) release();
    }));
    ipcMain.handle('readahead', async (event, op, arg) => {
        if (op === 'info') { await ready; return port ? { base: 'http://127.0.0.1:' + port + '/' + token + '/v?u=' } : null; }
        if (op === 'duration') { const d = Number(arg); if (d > 0 && isFinite(d)) durationSec = d; return true; }
        if (op === 'stats') return stats();
        if (op === 'release') {
            // أمر قديم وصل بعد فتح أجدد (الصفحة فتحت من جديد فوراً): نتجاهلوه
            const g = Number(arg) || 0;
            if (g && g < clientGen) return false;
            release();
            return true;
        }
        return null;
    });
    app.on('will-quit', () => {
        release();
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { }
    });
}

module.exports = { init, _test: { start, release, stats, setDuration: (d) => { durationSec = d; }, port: () => port, token } };
