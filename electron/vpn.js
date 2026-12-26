/**
 * VPN الميزو في برنامج الكمبيوتر: طلبات سيرفر الاشتراك وحدها (القوائم والبث والتنزيل) تمر باتصال مشفّر إلى خادم
 * للميزو في دولة أخرى (vpn/relay.js). بقية الطلبات وبقية برامج الجهاز لا تتأثر.
 *
 * باب محلي على 127.0.0.1 يوجّه إليه كروميوم طلبات السيرفر بملف PAC، وتستعمله طلبات Node (get أدناه). كل اتصال يُمرَّر
 * كما هو داخل TLS. فشل الخادم نفسه يُرى انقطاع شبكة لا رداً من سيرفر الاشتراك، وسببه في trouble.
 *
 * نفس القواعد والأرقام في nat/Vpn.java بأندرويد. النصوص في player-vpn.js: من هنا تخرج رموز فقط (step وnote).
 */
'use strict';
const net = require('net'), tls = require('tls'), http = require('http'), https = require('https');
const crypto = require('crypto'), fs = require('fs'), path = require('path');

const TICKET_URL = 'https://us-central1-almez0-servers.cloudfunctions.net/vpnTicket';
const RENEW_MS = 12 * 3600e3, SPARE_MS = 55e3, CONNECT_MS = 5000, MIN = 60e3;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

let env = {};               // ما يأتي من إلكترون: يُستبدل في الفحص
let saved = { n: 0, on: false, pick: 'auto', last: '', list: [], until: 0, dev: '', hosts: [] };
let state = 'off', gen = 0, want = false, exit = null, exits = [], accepted = true;
let step = null, note = null, moved = 0, why = '', whyAt = 0, lastTry = 0;
let door = null, port = 0;

const now = () => Math.round(process.uptime() * 1000);
const log = (...a) => { try { console.log('[vpn]', ...a); } catch (e) { } };
const online = () => { try { return env.online(); } catch (e) { return true; } };
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });

/** قفل بسيط: المهام بالترتيب واحدة بعد أخرى. */
function lock() {
    let last = Promise.resolve();
    return (job) => { const p = last.then(job, job); last = p.catch(() => { }); return p; };
}

// ------------------------------------------------------------------ أي الطلبات تمر من هنا

/** تُنسخ كما هي داخل ملف PAC: جافاسكربت قديم، وبلا أي متغير خارجي. */
function through(url, host, panels) {
    host = String(host || '').toLowerCase();
    var secure = /^https:/i.test(url);
    if (!secure && !/^http:/i.test(url)) return false;
    if (!host || host === 'localhost' || host.indexOf(':') >= 0) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
        var p = host.split('.'), a = +p[0], b = +p[1];
        if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)) return false;
    }
    if (panels.indexOf(host) >= 0) return true;
    if (secure || /(gstatic|google)\.com$/.test(host)) return false;
    // صور المواقع الأخرى تبقى على شبكة العميل
    return !/\.(jpe?g|png|webp|gif|ico|svg)$/i.test(url.replace(/^\w+:\/\/[^\/?#]*/, '').split(/[?#]/)[0]);
}

const routes = lock();
/** يطبّق آخر حالة لـ want: طلبان متتابعان لا يتركان الطريق القديم. */
function route() {
    return routes(async () => {
        const s = env.session && env.session();
        // لم يعمل VPN بعد: لا طريق نعيده، ولا داعي لقطع اتصالات أخرى
        if (!s || (!want && !env.routed)) return;
        env.routed = want;
        try {
            if (want) {
                if (!env.rest) env.rest = await s.resolveProxy('https://almezo.store/').catch(() => '') || 'DIRECT';
                const pac = 'function FindProxyForURL(url, host) { var P = ' + JSON.stringify(saved.hosts) + '; return (' + through.toString()
                    + ')(url, host, P) ? "PROXY 127.0.0.1:' + port + '" : ' + JSON.stringify(env.rest) + '; }';
                await s.setProxy({ mode: 'pac_script', pacScript: 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pac).toString('base64') });
            } else {
                await s.setProxy({ mode: 'system' });
                env.rest = '';
            }
            // الاتصالات المحفوظة للطريق السابق لا تُستعمل بعده، ولوحات IPTV تعدّها
            await s.closeAllConnections();
        } catch (e) { log('route', e.message); }
    });
}

// ------------------------------------------------------------------ الحفظ

const file = () => path.join(env.dir, 'vpn.json');
function save() {
    try {
        const f = file();
        fs.writeFileSync(f + '.tmp', JSON.stringify(saved));
        fs.renameSync(f + '.tmp', f);
    } catch (e) { log('save', e.message); }
}

function parse(list) {
    return (Array.isArray(list) ? list : []).filter((o) => o && o.id && IPV4.test(o.host) && o.port > 0 && o.port < 65536
        && String(o.fp).length === 64 && o.ticket).slice(0, 40).map((o) => ({
        id: String(o.id), name: String(o.name || ''), country: String(o.country || '').toUpperCase(), city: String(o.city || ''),
        host: o.host, port: +o.port, fp: String(o.fp).toLowerCase(), ticket: String(o.ticket), load: +o.load || 0, up: o.up !== false,
        ping: 0, avoid: 0, flaky: -1e9
    }));
}

const byId = (id) => exits.find((e) => e.id === id) || null;
const usable = () => exits.length > 0 && saved.until > Date.now();

// ------------------------------------------------------------------ للصفحة

/** بلا عناوين ولا تصاريح: الصفحة لا تحتاجها. */
function view() {
    const open = (e) => e && { id: e.id, name: e.name, country: e.country, city: e.city, ping: e.ping };
    return {
        state, on: want, pick: saved.pick, ready: saved.n > 0 || state !== 'off', accepted, moved, step, note,
        exit: open(exit), exits: exits.map(open), trouble: want && why && now() - whyAt < 25000 ? why : ''
    };
}
let telling = null;
function changed() {
    if (telling) return;
    telling = setImmediate(() => { telling = null; try { env.tell('vpn-state', view()); } catch (e) { } });
}

function connect(id) {
    const g = ++gen;
    saved.pick = id && typeof id === 'string' ? id : 'auto';
    state = 'connecting';
    note = null;
    step = { k: 'prepare' };
    changed();
    dial(g).catch((e) => { log('dial', e.stack); end(g, { k: 'failed' }); });
}

function another() {
    if (exit) exit.avoid = now() + 30 * MIN;
    connect('auto');
}

function disconnect() {
    gen++;
    want = false;
    exit = null;
    state = 'off';
    accepted = true;
    step = note = null;
    saved.on = false;
    save();
    wake();
    closeAll(null);
    changed();
    return route().then(routeChanged);
}

async function look() {
    if (!await list(false)) return view();
    measure(exits, 2500).then(changed);
    return view();
}

function routeChanged() { try { env.routeChanged(); } catch (e) { } }

// ------------------------------------------------------------------ الاتصال

const stale = (g) => g !== gen;
function say(g, s) { if (!stale(g)) { step = s; changed(); } }

async function dial(g) {
    if (!await list(false)) { end(g, { k: online() ? 'list' : 'offline' }); return; }
    if (stale(g)) return;
    let auto = saved.pick === 'auto', one = auto ? null : byId(saved.pick);
    if (!auto && !one) { auto = true; saved.pick = 'auto'; } // الدولة المحفوظة لم تعد في القائمة
    say(g, auto ? { k: 'choose' } : { k: 'to', at: one.id });
    let order = await plan(auto, one);
    if (!order.length && !stale(g) && online() && await list(true)) { // ربما تغيّر عنوان الخادم عند الشركة المؤجرة
        if (!auto && !(one = byId(saved.pick))) auto = true;
        order = await plan(auto, one);
    }
    let refused = null;
    for (const e of order.slice(0, 4)) {
        if (stale(g)) return;
        say(g, { k: 'to', at: e.id });
        if (!await hello(e)) { e.avoid = now() + 10 * MIN; continue; }
        if (!await use(g, e)) return;
        say(g, { k: 'check' });
        const no = await askPanel();
        if (stale(g)) return;
        if (!no) { done(g, e, true, null); return; }
        log('panel refuses', e.id);
        e.avoid = now() + 30 * MIN;
        refused = refused || e;
    }
    if (stale(g)) return;
    if (refused) {
        // VPN يعمل والسيرفر لا يرد منه: قد يكون السيرفر نفسه متوقفاً، فنبقى متصلين ونقول ما حدث
        if (!await use(g, refused)) return;
        done(g, refused, false, { k: exits.length < 2 || order.length > 1 ? 'down' : 'refused', at: refused.id });
        return;
    }
    end(g, !online() ? { k: 'offline' } : auto || !one ? { k: 'none' } : { k: 'dead', at: one.id });
}

async function plan(auto, one) {
    if (!auto && !one) return [];
    await measure(auto ? exits : [one], auto ? 2500 : CONNECT_MS);
    return auto ? best(null) : one.ping > 0 ? [one] : [];
}

function best(except) {
    const t = now(), score = (e) => Math.max(1, e.ping) + e.load * 2 + (e.up ? 0 : 400);
    return exits.filter((e) => e.ping > 0 && (!except || e.id !== except.id))
        .sort((a, b) => (a.avoid > t) !== (b.avoid > t) ? (a.avoid > t ? 1 : -1) : score(a) - score(b));
}

/** زمن الوصول إلى كل خادم، بها معاً. */
function measure(all, ms) {
    return Promise.all(all.map(async (e) => {
        let top = -1;
        for (let i = 0; i < 2; i++) {
            const t = await new Promise((ok) => {
                const t0 = process.hrtime.bigint(), s = net.connect({ host: e.host, port: e.port });
                const end = (v) => { clearTimeout(timer); s.destroy(); ok(v); };
                const timer = setTimeout(() => end(-1), ms);
                s.once('connect', () => end(Math.max(1, Math.round(Number(process.hrtime.bigint() - t0) / 1e6))));
                s.once('error', () => end(-1));
            });
            if (t < 0) break;
            top = top < 0 ? t : Math.min(top, t);
        }
        e.ping = top;
    }));
}

/** اتصال كامل بالخادم: الشهادة والتصريح ورد منه هو. */
async function hello(e) {
    for (let i = 0; i < 2; i++) {
        let s = null;
        try {
            s = await open(e);
            const b = await new Promise((ok, no) => {
                s.setTimeout(CONNECT_MS, () => no(new Error('timeout')));
                s.once('data', ok);
                s.once('error', no);
                s.once('close', () => ok(null));
                s.write('GET http://mz.ping/ HTTP/1.1\r\nHost: mz.ping\r\nConnection: close\r\n\r\n');
            });
            const r = b ? reply(b) : 'exit';
            if (r === null) return b.toString('latin1', 0, 12) === 'HTTP/1.1 200';
            if (r !== 'ticket' || !await renew()) return false;
            e = byId(e.id);
        } catch (x) {
            log('hello', e.id, x.message);
            // شهادة غير المتوقعة: الخادم رُكّب من جديد، والقائمة الجديدة فيها بصمته
            e = i === 0 && x.cert && await renew() ? byId(e.id) : null;
        } finally { if (s) s.destroy(); }
        if (!e) return false;
    }
    return false;
}

async function use(g, e) {
    if (stale(g)) return false;
    e = byId(e.id) || e; // القائمة قد تتجدد أثناء المحاولة
    const old = exit, was = want;
    try { await openDoor(); } catch (x) { log('door', x.message); end(g, { k: 'failed' }); return false; }
    if (stale(g)) return false;
    exit = e;
    want = true;
    wake();
    if (!was) await route();
    if (!old || old.id !== e.id) closeAll(e);
    changed();
    return !stale(g);
}

function done(g, e, ok, n) {
    if (stale(g)) return;
    state = 'on';
    accepted = ok;
    step = null;
    note = n;
    saved.on = true;
    saved.last = e.id;
    save();
    log('on', e.id, e.ping + 'ms');
    changed();
    warm();
    routeChanged();
}

function end(g, n) {
    if (stale(g)) return;
    const was = want && exit; // تبديل دولة لم ينجح: السابقة ما زالت تعمل
    if (!was) { want = false; saved.on = false; route(); }
    else if (saved.pick !== 'auto') saved.pick = exit.id;
    save();
    state = was ? 'on' : 'off';
    step = null;
    note = n;
    wake();
    log('not connected', n.k);
    changed();
}

// سيرفر الاشتراك يُسأل من الصفحة (mzAskAccount): هي التي تعرف الحساب المفتوح
let asking = null, askNo = 0;
function askPanel() {
    return new Promise((ok) => {
        const n = ++askNo, timer = setTimeout(() => { asking = null; ok(false); }, 25000);
        asking = { n, ok: (no) => { clearTimeout(timer); asking = null; ok(!!no); } };
        try { env.tell('vpn-check', n); } catch (e) { asking.ok(false); }
    });
}

// ------------------------------------------------------------------ قائمة الدول والتصاريح

const fetching = lock();

function list(force) {
    return fetching(async () => {
        const left = saved.until - Date.now();
        // ساعة جهاز خاطئة: عمر أطول من المعقول لا يُعتمد
        if (!force && exits.length && left > RENEW_MS && left < 4 * 86400e3) return true;
        return await load() || usable();
    });
}

/** الخادم لم يقبل التصريح أو الشهادة تغيّرت: قائمة جديدة، مرة في الدقيقة على الأكثر. */
function renew() {
    return fetching(async () => lastTry && now() - lastTry < MIN ? false : load());
}

function renewSoon() {
    if (lastTry && now() - lastTry < 10 * MIN) return;
    lastTry = now();
    fetching(load);
}

async function load() {
    lastTry = now() || 1;
    try {
        if (!saved.dev) saved.dev = 'w' + crypto.randomBytes(12).toString('hex'); // عشوائي: لا يدل على الجهاز ولا على العميل
        const r = await env.fetch(env.ticketUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { device: saved.dev } }),
            signal: AbortSignal.timeout(15000)
        });
        if (!r.ok) return false;
        const o = (await r.json()).result, fresh = parse(o.servers);
        for (const e of fresh) { const old = byId(e.id); if (old) { e.ping = old.ping; e.avoid = old.avoid; } }
        exits = fresh;
        saved.list = o.servers;
        saved.until = Date.now() + o.exp * 1000 - o.now;
        saved.n = fresh.length;
        if (exit) exit = byId(exit.id) || exit;
        save();
        return fresh.length > 0;
    } catch (e) { log('list', e.message); return false; }
}

// ------------------------------------------------------------------ الاتصال المشفّر بالخادم

function open(e) {
    return new Promise((ok, no) => {
        let over = false;
        const s = tls.connect({ host: e.host, port: e.port, rejectUnauthorized: false, minVersion: 'TLSv1.2' });
        const bad = (x, cert) => { if (over) return; over = true; clearTimeout(timer); s.destroy(); x.cert = !!cert; no(x); };
        const timer = setTimeout(() => bad(new Error('timeout')), CONNECT_MS + 3000);
        s.on('error', (x) => bad(x, /^ERR_(SSL|TLS)|EPROTO/.test(x.code || '')));
        s.once('close', () => bad(new Error('closed')));
        s.once('secureConnect', () => {
            if (over) return;
            // الشهادة ليست من جهة عامة: تُقبل واحدة فقط، بصمتها وصلت مع التصريح من موقع الميزو
            const c = s.getPeerCertificate();
            if (!c || !c.raw || crypto.createHash('sha256').update(c.raw).digest('hex') !== e.fp) { bad(new Error('pin'), true); return; }
            over = true;
            clearTimeout(timer);
            s.setNoDelay(true);
            s.setKeepAlive(true, 30000);
            s.exit = e;
            s.at = now();
            s.write('MZ1 ' + e.ticket + '\n');
            ok(s);
        });
    });
}

// اتصال جاهز واحد ينتظر الطلب التالي: فتح القناة أو الفيلم لا ينتظر المصافحة
let spare = null, spareComing = false, spareTimer = null;
function dropSpare() { const s = spare; spare = null; clearTimeout(spareTimer); if (s) s.destroy(); }
function takeSpare(e) {
    const s = spare;
    if (!s) return null;
    spare = null;
    clearTimeout(spareTimer);
    if (s.exit === e && now() - s.at < SPARE_MS && !s.destroyed && s.writable && !s.readableEnded) { s.removeListener('data', s.early); return s; }
    s.destroy();
    return null;
}
function warm() {
    const e = exit;
    if (!e || !want || spareComing || spare) return;
    spareComing = true;
    open(e).then((s) => {
        spareComing = false;
        if (!want || exit !== e || spare) { s.destroy(); return; }
        spare = s;
        s.early = () => s.destroy(); // وصل شيء قبل أي طلب: الخادم يودّع
        s.on('data', s.early);
        s.once('close', () => { if (spare === s) spare = null; });
        spareTimer = setTimeout(dropSpare, SPARE_MS);
    }, () => { spareComing = false; });
}

let sleepers = [];
function wake() { const l = sleepers; sleepers = []; l.forEach((f) => f()); }
/** أول طلب بعد فتح البرنامج قد يسبق اكتمال الاتصال، فينتظره. */
async function waitExit(ms) {
    const until = now() + ms;
    while (want && !exit && now() < until) await Promise.race([new Promise((r) => sleepers.push(r)), sleep(until - now())]);
    return want ? exit : null;
}

async function link() {
    const t0 = now();
    for (let i = 0; i < 5 && now() - t0 < 14000; i++) {
        const e = await waitExit(14000);
        if (!e) return null;
        try {
            const s = takeSpare(e) || await open(e);
            if (state === 'lost') back();
            if (saved.until - Date.now() < RENEW_MS) renewSoon();
            return s;
        } catch (x) {
            log('open', e.id, x.message);
            if (!await recover(e, x)) return null;
        }
    }
    return null;
}

const recovering = lock();
let lostAt = -1e9, revived = 0, reviveTimer = null;

/** تعذر فتح اتصال بالخادم. true = جرّب من جديد (الخادم نفسه، أو غيره في الاختيار التلقائي). */
function recover(bad, x) {
    return recovering(async () => {
        if (!want) return false;
        if (exit !== bad) return !!exit;
        if (state === 'connecting') return false; // محاولة أخرى يشغلها المستخدم الآن
        if (state === 'lost' && now() - lostAt < 5000) return false;
        if (!online()) return false;
        await measure(exits, 3000);
        if (!x.cert && bad.ping > 0 && now() - bad.flaky > 20000) { bad.flaky = now(); return true; } // تعثر عابر
        if ((x.cert || bad.ping <= 0) && await renew()) {
            // عنوان الخادم أو شهادته تغيّرا: القائمة الجديدة فيها الصحيح
            const fresh = byId(bad.id);
            if (fresh && (fresh.host !== bad.host || fresh.port !== bad.port || fresh.fp !== bad.fp)) return true;
            await measure(exits, 3000);
        }
        if (!want || !exit) return false;
        if (exit.id !== bad.id) return true;
        bad.avoid = exit.avoid = now() + 10 * MIN;
        const next = saved.pick === 'auto' ? best(bad)[0] : null;
        if (next) {
            exit = next;
            state = 'on';
            note = null;
            moved++;
            saved.last = next.id;
            save();
            log('moved to', next.id);
            closeAll(next);
            changed();
            return true;
        }
        lostAt = now();
        if (state !== 'lost') { state = 'lost'; note = { k: 'lost', at: bad.id }; changed(); }
        reviveIn(20000);
        return false;
    });
}

function back() {
    state = 'on';
    note = null;
    revived = 0;
    clearTimeout(reviveTimer);
    changed();
}

/** بعد انقطاع الخادم: محاولة كل 20 ثانية لعشر دقائق، ثم مع أول طلب. */
function reviveIn(ms) {
    clearTimeout(reviveTimer);
    reviveTimer = setTimeout(async () => {
        if (state !== 'lost' || !want) { revived = 0; return; }
        if (++revived > 30) return;
        const s = await link();
        if (s) s.destroy(); else if (state === 'lost') reviveIn(20000);
    }, ms);
}

/** عادت الشبكة أو صحا الجهاز من النوم: الاتصال المنتظر مات، والمقطوع يُجرَّب الآن. */
function netChanged() {
    dropSpare();
    if (state === 'lost') { lostAt = -1e9; revived = 0; reviveIn(1500); }
}

// ------------------------------------------------------------------ الباب المحلي

const pipes = new Set();

function openDoor() {
    if (door) return Promise.resolve();
    return new Promise((ok, no) => {
        const s = net.createServer({ pauseOnConnect: true }, (c) => new Pipe(c).run());
        s.once('error', no);
        s.listen(0, '127.0.0.1', () => { door = s; port = s.address().port; s.on('error', (e) => log('door', e.message)); ok(); });
    });
}

/** كل ما هو مفتوح عبر خادم آخر: لوحات IPTV تعدّ الاتصالات، فلا يبقى اتصال من الدولة السابقة. */
function closeAll(keep) {
    if (spare && (!keep || spare.exit.id !== keep.id)) dropSpare();
    for (const p of [...pipes]) if (!keep || !p.link || p.link.exit.id !== keep.id) p.cut();
}

/** رد كتبه خادم VPN نفسه (رأس X-Mz): سببه. null = رد من سيرفر الاشتراك. */
function reply(b) {
    if (b.length < 16 || b[0] !== 72 || b[1] !== 84 || b[2] !== 84 || b[3] !== 80) return null;
    const head = b.toString('latin1', 0, 400).split('\r\n\r\n')[0], m = /\r\nX-Mz: ([^\r\n]*)/.exec(head);
    return m ? m[1].trim() || 'exit' : null;
}

/** اتصال واحد من المشغل: طلبه إلى الخادم، والرد إليه، بلا فهم المحتوى. */
class Pipe {
    constructor(c) {
        this.c = c;
        this.link = null;
        this.closed = this.answered = this.again = false;
        this.first = []; // الطلب الأول محفوظ حتى يصل رده: اتصال مات في الانتظار أو تصريح قديم يُعاد بلا علم المشغل
        this.size = 0;
    }

    async run() {
        const c = this.c;
        pipes.add(this);
        c.setNoDelay(true);
        c.on('error', () => this.close());
        c.on('close', () => this.close());
        const s = await link();
        if (this.closed) { if (s) s.destroy(); return; }
        if (!s) { this.fail('exit'); return; }
        c.on('data', (b) => {
            if (!this.answered && this.first) {
                this.first.push(b);
                this.size += b.length;
                if (this.size > 32768) this.first = null;
            }
            if (this.link && !this.link.write(b)) c.pause();
        });
        c.on('end', () => this.close()); // المشغل أغلق: يُغلق اتصال السيرفر في اللحظة نفسها
        this.join(s);
        c.resume();
        warm();
    }

    join(s) {
        const c = this.c;
        this.link = s;
        s.on('data', (b) => {
            if (this.closed || this.link !== s) return;
            const r = reply(b);
            if (r !== null) { if (this.answered) this.fail(r); else this.retry(s, r); return; }
            if (!this.answered) { this.answered = true; this.first = null; }
            if (!c.write(b)) s.pause();
        });
        c.on('drain', () => { if (this.link === s) s.resume(); });
        s.on('drain', () => { if (this.link === s) c.resume(); });
        s.on('end', () => { if (this.link !== s) return; if (this.answered) { this.closed = true; pipes.delete(this); c.end(); s.destroy(); } else this.retry(s, 'exit'); });
        const broken = () => { if (this.closed || this.link !== s) return; if (this.answered) this.fail('exit'); else this.retry(s, 'exit'); };
        s.on('error', broken);
        s.on('close', broken);
    }

    /** لم يصل أي رد بعد: اتصال جديد بالطلب نفسه، مرة واحدة. */
    async retry(s, r) {
        this.link = null;
        s.destroy();
        const may = !this.again && (r === 'exit' || ((r === 'ticket' || r === 'host') && await renew()));
        this.again = true;
        const next = may && !this.closed ? await link() : null;
        if (this.closed) { if (next) next.destroy(); return; }
        if (!next || !this.first) { if (next) next.destroy(); this.fail(r); return; }
        this.join(next);
        next.write(Buffer.concat(this.first));
        this.c.resume();
    }

    fail(r) {
        if (this.closed) return;
        why = r;
        whyAt = now();
        log('cut', r);
        this.cut();
    }

    /** قطع لا إغلاق عادي: يراه المشغل انقطاع شبكة، لا نهاية الملف. */
    cut() {
        this.closed = true;
        try { this.c.resetAndDestroy(); } catch (e) { this.c.destroy(); }
        this.close();
    }

    close() {
        this.closed = true;
        pipes.delete(this);
        this.c.destroy();
        const s = this.link;
        this.link = null;
        if (s) s.destroy();
    }
}

// ------------------------------------------------------------------ لبقية البرنامج

/** http.get لطلبات البرنامج نفسه (التنزيل والتنزيل المسبق): عبر VPN متى كان يعمل والرابط من سيرفر الاشتراك. */
function get(u, opts, cb) {
    const lib = u.protocol === 'https:' ? https : http;
    if (!want || !port || !through(u.href, u.hostname, saved.hosts)) return lib.get(u, opts, cb);
    const o = { method: 'GET', headers: opts.headers, timeout: opts.timeout };
    if (u.protocol === 'http:') {
        const full = new URL(u.href);
        full.username = full.password = full.hash = '';
        return http.get({ ...o, host: '127.0.0.1', port, path: full.href, headers: { ...o.headers, Host: u.host }, agent: false }, cb);
    }
    const to = u.hostname + ':' + (u.port || 443);
    return https.get(u, {
        ...o,
        createConnection: (x, ready) => {
            const s = net.connect(port, '127.0.0.1', () => s.write('CONNECT ' + to + ' HTTP/1.1\r\nHost: ' + to + '\r\n\r\n'));
            s.once('error', ready);
            s.once('data', (b) => {
                if (!/^HTTP\/1\.\d 200/.test(b.toString('latin1', 0, 15))) { s.destroy(); ready(new Error('tunnel')); return; }
                s.removeListener('error', ready);
                const t = tls.connect({ socket: s, servername: IPV4.test(u.hostname) ? '' : u.hostname }, () => ready(null, t));
                t.once('error', ready);
            });
        }
    }, cb);
}

/** عنوان الباب لبرنامج خارجي (VLC) إن كان الرابط يمر عبر VPN، أو فارغ. */
function proxyFor(url) {
    try { const u = new URL(url); return want && port && through(u.href, u.hostname, saved.hosts) ? 'http://127.0.0.1:' + port : ''; } catch (e) { return ''; }
}

const OPS = {
    get: view,
    connect: (id) => { connect(id); return view(); },
    another: () => { another(); return view(); },
    /** يعود بعد أن يرجع الطريق إلى شبكة الجهاز: التشغيل بعده مباشرة لا يصل إلى الباب المغلق. */
    off: () => disconnect().then(view),
    look,
    /** عدد الدول كما كتبه الموقع في وثيقة الهوستات: الزر يظهر أو يختفي بلا طلب إضافي. */
    ready: (n) => { if (Number.isInteger(n) && n >= 0 && n !== saved.n) { saved.n = n; save(); changed(); } return view(); },
    /** أسماء سيرفرات الاشتراك: وحدها تمر عبر VPN بـ https أيضاً. */
    hosts: async (l) => {
        const h = [...new Set((Array.isArray(l) ? l : []).map((x) => String(x).toLowerCase()).filter((x) => /^[a-z0-9._-]{3,120}$/.test(x)))].sort().slice(0, 60);
        if (h.join() !== saved.hosts.join()) { saved.hosts = h; save(); if (want) await route(); }
        return true;
    },
    checked: (a) => { if (asking && a && a.n === asking.n) asking.ok(a.refused); return true; },
    net: () => { netChanged(); return true; }
};

/** more: بدائل الفحص (fetch، online، ticketUrl…). */
function init(ipcMain, getWindow, more) {
    const el = more && more.bare ? {} : require('electron');
    env = {
        dir: el.app && el.app.getPath('userData'),
        session: () => el.session && el.session.defaultSession,
        fetch: (u, o) => el.net.fetch(u, o),
        online: () => el.net.isOnline(),
        tell: (ch, x) => { const w = getWindow(); if (w && !w.isDestroyed()) w.webContents.send(ch, x); },
        routeChanged: () => require('./downloads').routeChanged(),
        ticketUrl: TICKET_URL,
        ...more
    };
    try { Object.assign(saved, JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch (e) { }
    if (!Array.isArray(saved.hosts)) saved.hosts = [];
    exits = parse(saved.list);
    if (ipcMain) ipcMain.handle('vpn', (e, op, arg) => (Object.prototype.hasOwnProperty.call(OPS, op) ? OPS[op](arg) : null));
    if (el.powerMonitor) el.powerMonitor.on('resume', netChanged);
    // كان يعمل عند الإغلاق: من جديد، وطلبات السيرفر تنتظره من أول لحظة
    if (!saved.on) return Promise.resolve();
    want = true;
    exit = usable() ? byId(saved.last) : null;
    state = exit ? 'on' : 'connecting';
    const g = exit ? 0 : ++gen;
    return openDoor().then(route).then(() => {
        if (exit) warm(); else if (g && !stale(g)) return dial(g);
    }).catch((e) => { log('start', e.message); want = false; exit = null; state = 'off'; });
}

module.exports = { init, get, proxyFor, through, OPS, view };
