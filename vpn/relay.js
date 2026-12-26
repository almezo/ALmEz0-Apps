#!/usr/bin/env node
'use strict';
/**
 * خادم خروج VPN لمشغل الميزو (يعمل على سيرفر مستأجر في بلد لا يمنع البث، بأمر واحد: install.sh).
 *
 * المشغل في جهاز العميل يفتح اتصالاً مشفراً بهذا الخادم على المنفذ 443 ويمرّر فيه طلبات سيرفر الاشتراك، فتصل
 * إلى السيرفر من عنوان هذا الخادم لا من شبكة العميل.
 *
 * - ليس وكيلاً مفتوحاً: لا يمرّر إلا إلى سيرفرات الميزو المذكورة في تصريح العميل، وما تحيل إليه هي (تحويل أو قائمة
 *   تشغيل). والتصريح موقّع وله مدة، ويصدره موقع الميزو.
 * - لا يكتب أي سجل لما يشاهده العملاء: أعداد عامة فقط (الأجهزة الآن، حجم اليوم).
 * - يغلق اتصال السيرفر فور إغلاق العميل: لوحات IPTV تعدّ الاتصالات المفتوحة.
 */
const tls = require('tls'), http = require('http'), https = require('https'), net = require('net');
const dns = require('dns'), crypto = require('crypto'), fs = require('fs'), os = require('os');

const VERSION = 1;
const cfg = JSON.parse(fs.readFileSync(process.argv[2] || '/etc/almezo-vpn/config.json', 'utf8'));
// المشغل يفتح مع البث عدة اتصالات للقوائم والصور، ويبقى بعضها جاهزاً: الحد لمنع مشاركة التصريح، لا لتضييق ذلك
const MAX_PER_DEVICE = cfg.maxPerDevice || 40, MAX_SOCKETS = cfg.maxSockets || 6000;
const IDLE_MS = cfg.idleMs || 45000, LEARN_MS = 12 * 3600 * 1000, LIST_MAX = 3 * 1024 * 1024, IMAGE_MAX = 5 * 1024 * 1024;
const HOP = /^(connection|proxy-connection|keep-alive|proxy-authorization|proxy-authenticate|te|trailer|transfer-encoding|upgrade)$/i;
// منافذ لا يعمل عليها بث: البريد وإدارة الأجهزة وقواعد البيانات
const BAD_PORTS = new Set([22, 23, 25, 110, 143, 445, 465, 587, 993, 995, 1433, 3306, 3389, 5432, 6379, 27017]);

// ------------------------------------------------------------------ التصريح
const seen = new Map(); // تصريح فُحص توقيعه من قبل
function readTicket(text) {
    const old = seen.get(text);
    if (old) return old.e > Date.now() / 1000 ? old : null;
    const dot = text.indexOf('.');
    if (dot < 1) return null;
    try {
        const body = text.slice(0, dot), mac = Buffer.from(text.slice(dot + 1), 'base64url');
        const want = crypto.createHmac('sha256', cfg.secret).update(body).digest();
        if (mac.length !== want.length || !crypto.timingSafeEqual(mac, want)) return null;
        const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!t || !(t.e > Date.now() / 1000) || !Array.isArray(t.h) || !t.d) return null;
        t.h = new Set(t.h.map((h) => String(h).toLowerCase()));
        if (seen.size > 20000) seen.clear();
        seen.set(text, t);
        return t;
    } catch (e) { return null; }
}

// ------------------------------------------------------------------ ما يُسمح بالوصول إليه
const learned = new Map(); // مضيف أحال إليه سيرفر مسموح ← حتى متى
function learn(host) {
    if (!host) return;
    if (learned.size > 5000) for (const [h, until] of learned) if (until < Date.now()) learned.delete(h);
    if (learned.size < 20000) learned.set(host.toLowerCase(), Date.now() + LEARN_MS);
}
function allowed(host, t) { return t.h.has(host) || (learned.get(host) || 0) > Date.now(); }

/** عناوين داخلية (الخادم نفسه وشبكة الشركة المؤجرة): لا يصل إليها أحد من هنا. */
function isPrivate(ip) {
    if (cfg.allowLocal) return false; // للفحص على جهاز المطوّر فقط
    const p = String(ip).split('.').map(Number);
    if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return true;
    const [a, b] = p;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
}
function lookup(host, opts, cb) {
    dns.lookup(host, { family: 4, all: true }, (err, list) => {
        if (err) return cb(err);
        const ok = list.filter((x) => !isPrivate(x.address));
        if (!ok.length) return cb(Object.assign(new Error('private address'), { code: 'EPRIVATE' }));
        if (opts && opts.all) cb(null, ok); else cb(null, ok[0].address, 4);
    });
}

// ------------------------------------------------------------------ العدّادات
const devices = new Map(); // جهاز ← عدد اتصالاته المفتوحة
let sockets = 0, day = '', dayBytes = 0, dayDevices = new Set();
const started = Date.now();
function count(n, dev) {
    const d = new Date().toISOString().slice(0, 10);
    if (d !== day) { day = d; dayBytes = 0; dayDevices = new Set(); }
    dayBytes += n;
    if (dev) dayDevices.add(dev);
}
function stats() {
    count(0);
    return {
        v: VERSION, id: cfg.id, devices: devices.size, sockets, dayBytes, dayDevices: dayDevices.size,
        load: +(os.loadavg()[0] / Math.max(1, os.cpus().length)).toFixed(2), up: Math.round((Date.now() - started) / 1000)
    };
}

// ------------------------------------------------------------------ تمرير الطلب
/** رد من هذا الخادم لا من السيرفر: يعرفه المشغل من X-Mz فلا يظن أن السيرفر رفضه. */
function fail(res, code, why) {
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(code, { 'X-Mz': why, 'Content-Length': 0, 'Connection': 'close' });
    res.end();
}
function cleanHeaders(raw) {
    const out = [];
    for (let i = 0; i < raw.length; i += 2) if (!HOP.test(raw[i])) out.push(raw[i], raw[i + 1]);
    return out;
}

function onRequest(req, res) {
    const t = req.socket.mz;
    let u;
    try { u = new URL(req.url); } catch (e) { return fail(res, 400, 'url'); }
    if (u.hostname === 'mz.ping') {
        const b = Buffer.from(JSON.stringify(stats()));
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
        return res.end(b);
    }
    const host = u.hostname.toLowerCase(), port = +(u.port || 80), known = allowed(host, t);
    const image = /\.(jpe?g|png|webp|gif|ico|svg)$/i.test(u.pathname);
    if (u.protocol !== 'http:' || BAD_PORTS.has(port) || (!known && !image)) return fail(res, 421, 'host');
    if (net.isIP(host) && isPrivate(host)) return fail(res, 421, 'host');

    const list = /\.m3u8?$/i.test(u.pathname);
    const headers = {};
    const raw = cleanHeaders(req.rawHeaders);
    for (let i = 0; i < raw.length; i += 2) if (!(list && /^accept-encoding$/i.test(raw[i]))) headers[raw[i]] = raw[i + 1];
    if (!Object.keys(headers).some((k) => /^host$/i.test(k))) headers.Host = u.host;
    headers.Connection = 'close';

    const up = http.request({
        host, port, method: req.method, path: req.url.replace(/^http:\/\/[^/?#]*/i, '').replace(/^(?!\/)/, '/'),
        headers, lookup, agent: false, insecureHTTPParser: true, setHost: false
    });
    let over = false;
    const stop = () => { if (!over) { over = true; up.destroy(); } };
    res.on('close', stop); // العميل أغلق: يُغلق اتصال السيرفر في اللحظة نفسها
    up.setTimeout(IDLE_MS, () => {
        // المشاهد أوقف الفيلم مؤقتاً وذاكرة المشغل ممتلئة: الصمت منه لا من السيرفر
        if (res.headersSent && res.writableNeedDrain) return;
        if (!res.headersSent) fail(res, 504, 'slow'); else res.destroy();
        stop();
    });
    up.on('error', () => { if (over) return; over = true; fail(res, 502, 'unreach'); });
    up.on('response', (r) => {
        const type = String(r.headers['content-type'] || '').toLowerCase(), code = r.statusCode;
        if (known && code >= 300 && code < 400 && r.headers.location) {
            try { learn(new URL(r.headers.location, u).hostname); } catch (e) { }
        }
        if (!known && (!type.startsWith('image/') || +(r.headers['content-length'] || 0) > IMAGE_MAX)) { fail(res, 421, 'host'); stop(); return; }
        const out = cleanHeaders(r.rawHeaders);
        r.on('error', () => res.destroy());
        r.on('aborted', () => res.destroy());
        if (known && code === 200 && (list || type.includes('mpegurl')) && !(+(r.headers['content-length'] || 0) > LIST_MAX)) {
            // قائمة تشغيل: قد تذكر سيرفرات أخرى تُؤخذ منها الأجزاء
            const parts = [];
            let size = 0;
            r.on('data', (d) => { size += d.length; if (size > LIST_MAX) { res.destroy(); stop(); } else parts.push(d); });
            r.on('end', () => {
                const b = Buffer.concat(parts);
                for (const m of b.toString('latin1').matchAll(/https?:\/\/([^\s\/"'<>:]+)/gi)) learn(m[1]);
                count(b.length, t.d);
                const h = [];
                for (let i = 0; i < out.length; i += 2) if (!/^content-length$/i.test(out[i])) h.push(out[i], out[i + 1]);
                h.push('Content-Length', String(b.length));
                res.writeHead(code, r.statusMessage, h);
                over = true;
                res.end(b);
            });
            return;
        }
        res.writeHead(code, r.statusMessage, out);
        res.flushHeaders();
        r.on('data', (d) => count(d.length, t.d));
        r.on('end', () => { over = true; });
        r.pipe(res);
    });
    req.pipe(up);
}

/** سيرفر بعنوان https: قناة مشفّرة كما هي، للمضيف المسموح فقط. */
function onConnect(req, sock, head) {
    const t = sock.mz, m = /^([^:]+):(\d+)$/.exec(req.url || ''), host = m ? m[1].toLowerCase() : '', port = m ? +m[2] : 0;
    if (!m || BAD_PORTS.has(port) || !allowed(host, t) || (net.isIP(host) && isPrivate(host))) {
        sock.end('HTTP/1.1 421 Misdirected Request\r\nX-Mz: host\r\nContent-Length: 0\r\n\r\n');
        return;
    }
    const up = net.connect({ host, port, lookup });
    up.setNoDelay(true);
    up.setTimeout(IDLE_MS, () => { if (!sock.writableNeedDrain) up.destroy(); });
    up.on('connect', () => {
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head && head.length) up.write(head);
        up.on('data', (d) => count(d.length, t.d));
        up.pipe(sock);
        sock.pipe(up);
    });
    up.on('error', () => { if (up.connecting !== false && !up.bytesRead) sock.end('HTTP/1.1 502 Bad Gateway\r\nX-Mz: unreach\r\nContent-Length: 0\r\n\r\n'); else sock.destroy(); });
    up.on('close', () => sock.destroy());
    sock.on('close', () => up.destroy());
    sock.on('error', () => up.destroy());
}

const web = http.createServer({ keepAliveTimeout: 120000, headersTimeout: 125000, requestTimeout: 0, insecureHTTPParser: true }, onRequest);
web.on('connect', onConnect);
web.on('clientError', (e, s) => s.destroy());

// ------------------------------------------------------------------ الاتصال المشفّر من المشغل
/** السطر الأول من المشغل: «MZ1 التصريح»، ثم طلبات HTTP عادية. غير ذلك: موقع ويب عادي لا يقول شيئاً. */
function onSocket(s) {
    s.on('error', () => { });
    s.setNoDelay(true);
    s.setKeepAlive(true, 30000);
    if (sockets >= MAX_SOCKETS) { s.destroy(); return; }
    sockets++;
    let dev = '';
    s.on('close', () => {
        sockets--;
        if (!dev) return;
        const n = (devices.get(dev) || 1) - 1;
        if (n > 0) devices.set(dev, n); else devices.delete(dev);
    });
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => s.destroy(), 10000);
    const first = (d) => {
        buf = buf.length ? Buffer.concat([buf, d]) : d;
        const nl = buf.indexOf(10);
        if (nl < 0) { if (buf.length > 8192) s.destroy(); return; }
        clearTimeout(timer);
        s.off('data', first);
        s.pause();
        const line = buf.subarray(0, nl).toString('latin1').trim(), rest = buf.subarray(nl + 1);
        if (!line.startsWith('MZ1 ')) {
            const page = '<!doctype html><title>OK</title><p>It works.</p>';
            s.end('HTTP/1.1 200 OK\r\nServer: nginx\r\nContent-Type: text/html\r\nContent-Length: ' + page.length + '\r\nConnection: close\r\n\r\n' + page);
            return;
        }
        const t = readTicket(line.slice(4));
        if (!t) { s.end('HTTP/1.1 407 Proxy Authentication Required\r\nX-Mz: ticket\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); return; }
        if ((devices.get(t.d) || 0) >= MAX_PER_DEVICE) { s.end('HTTP/1.1 429 Too Many Requests\r\nX-Mz: many\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); return; }
        dev = t.d;
        devices.set(dev, (devices.get(dev) || 0) + 1);
        s.mz = t;
        if (rest.length) s.unshift(rest);
        web.emit('connection', s);
        s.resume();
    };
    s.on('data', first);
    s.on('close', () => clearTimeout(timer));
}

const server = tls.createServer({ key: cfg.key, cert: cfg.cert, minVersion: 'TLSv1.2', ALPNProtocols: ['http/1.1'], handshakeTimeout: 10000 }, onSocket);
server.on('tlsClientError', () => { });
server.listen(cfg.port || 443, cfg.bind, () => console.log('almezo-vpn ' + VERSION + ' on ' + server.address().port));

// ------------------------------------------------------------------ إخبار لوحة المدير أن الخادم يعمل
const fp = crypto.createHash('sha256').update(new crypto.X509Certificate(cfg.cert).raw).digest('hex');
let helloTimer = null, lastHello = 0;
function hello() {
    if (!cfg.hello) return;
    clearTimeout(helloTimer);
    // عشر دقائق بعد نجاح الإخبار، ودقيقة بعد تعذره (الموقع مشغول أو الشبكة لم تجهز بعد الإقلاع)
    const next = (ok) => { clearTimeout(helloTimer); helloTimer = setTimeout(hello, ok ? 10 * 60 * 1000 : 60 * 1000); helloTimer.unref(); };
    next(false);
    const body = JSON.stringify({ id: cfg.id, t: Date.now(), fp, port: cfg.port || 443, stats: stats() });
    const sig = crypto.createHmac('sha256', cfg.secret).update(body).digest('base64url');
    try {
        const u = new URL(cfg.hello), lib = u.protocol === 'http:' ? http : https;
        // family 4: عنوان IPv4 هو ما يتصل به المشغل، ومن هذا الطلب تعرفه اللوحة
        const r = lib.request(u, { method: 'POST', family: 4, timeout: 15000, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Mz-Sig': sig } }, (x) => {
            x.resume();
            if (x.statusCode === 200) next(true);
            if (x.statusCode !== lastHello) { lastHello = x.statusCode; console.log('panel ' + x.statusCode); }
        });
        r.on('timeout', () => r.destroy());
        r.on('error', () => { });
        r.end(body);
    } catch (e) { }
}
hello();

process.on('uncaughtException', (e) => { if (e && e.code === 'EADDRINUSE') { console.error('port in use'); process.exit(1); } console.error(e && e.message); });
process.on('SIGTERM', () => process.exit(0));
