'use strict';
// إقفال الحساب من السيرفر (functions/ledger.js: closeLedger): محاكي Firestore المحلي فقط.
//   npx firebase emulators:exec --project demo-ledger --only firestore "node scripts/ledger-close.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp } = req('firebase-admin/app');
const { getFirestore, Timestamp, FieldValue } = req('firebase-admin/firestore');
const L = require('../functions/ledger').test;
initializeApp({ projectId: 'demo-ledger-close' });
const db = getFirestore();

const passed = [];
const step = (n) => { passed.push(n); };
let seed = Number(process.env.SEED) || 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const BASE = ['baseLibyana', 'baseAlmadar', 'baseCash', 'baseBank', 'baseUsd', 'baseSavings', 'baseBankNorth', 'baseSadad', 'baseUsdt'];
const COMP = { 'المظلة': 'almadhala', 'انيس': 'anees', 'بوينت': 'point', 'Bn+': 'bn' };
const CF = ['salesAdjustment', 'fixedSalesAdjustment', 'fixedDueAdjustment'];
const DAY = 864e5, T0 = Date.UTC(2026, 10, 1);
const ts = (ms) => Timestamp.fromMillis(ms);
const mil = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);

/** الأرصدة كما تعرضها الصفحة: المحفوظ + كل عملية بعد آخر إقفال (منطق مستقل عن دالة الإقفال) */
async function shown() {
    const [led, cust, comp, ops] = await Promise.all([db.doc('systemSettings/ledger').get(), db.collection('customers').get(), db.collection('companyBalances').get(), db.collection('transactions').get()]);
    const cut = led.exists ? mil(led.data().cutoff) : null;
    // المتصفح ينزّل بالوقت بعد أول إقفال: عملية بلا وقت لا تصل إليه
    const live = ops.docs.filter((d) => { const t = mil(d.data().timestamp); return cut === null ? true : t !== null && t > cut; });
    const out = {};
    cust.docs.forEach((d) => {
        const c = d.data();
        if (c.role !== 'staff' && !c.wasStaff && !BASE.some((k) => c[k] !== undefined)) return;
        const net = L.netFields(live, d.id, c.alias || c.firstName);
        BASE.forEach((k) => { out[d.id + '.' + k] = (parseFloat(c[k]) || 0) + (net[k] || 0); });
    });
    Object.keys(COMP).forEach((m) => {
        const s = comp.docs.filter((d) => d.id === COMP[m])[0], c = s ? s.data() : {}, r = mil(c.resetAt), v = [0, 0, 0];
        live.forEach((d) => {
            const t = d.data();
            if (t.type !== 'sale' || t.method !== m || (r !== null && !(mil(t.timestamp) > r))) return;
            v[0] += t.price;
            if (t.shareFixed) { v[1] += t.price; v[2] += t.almezoShare; }
        });
        CF.forEach((k, i) => { out[COMP[m] + '.' + k] = (parseFloat(c[k]) || 0) + v[i]; });
    });
    return out;
}
const same = (a, b, m) => { const bad = Object.keys(Object.assign({}, a, b)).filter((k) => Math.abs((a[k] || 0) - (b[k] || 0)) >= 0.005); assert.deepEqual(bad.map((k) => `${k}: ${a[k]} -> ${b[k]}`), [], m); };

const PEOPLE = { I: 'ابراهيم', A: 'اسلام', B: 'ايوب', C: 'اسامه' };
const WALLETS = ['حساب الشمال', 'حساب المصرفي', 'USDT', 'USD', 'سداد', 'المدخرات', 'كاش', 'ليبيانا', 'المدار'];
const METHODS = ['حساب الشمال', 'تحويلات مصرفية', 'USDT', 'USD', 'سداد', 'المدخرات', 'كاش', 'دين', 'ليبيانا', 'المدار', 'المظلة', 'انيس', 'بوينت', 'Bn+'];
function op(t, ids) {
    const who = pick(ids), r = rnd(), n = Math.round(rnd() * 30000) / 100;
    if (r < 0.12) return { type: 'withdrawal', staffId: who, wallet: pick(WALLETS), amount: n, timestamp: ts(t), ...(rnd() < 0.3 ? { debtor: pick(Object.values(PEOPLE)) } : {}) };
    if (r < 0.24) return { type: 'debt_transfer', staffId: who, debtor: pick(Object.values(PEOPLE)), wallet: pick(['ليبيانا', 'المدار', 'حساب الشمال', 'USDT']), amount: n, originalCredit: Math.round(n * 133) / 100, timestamp: ts(t) };
    if (r < 0.32) return { type: 'sale', staffId: who, method: 'دفع مشترك (ليبيانا + مدار)', price: n, splitDetails: { libyanaRecipientId: pick(ids), libyanaAmount: n / 2, almadarRecipientId: pick(ids), almadarAmount: n / 2 }, timestamp: ts(t) };
    const method = pick(METHODS), s = { type: 'sale', staffId: who, method, price: n, timestamp: ts(t) };
    if ((method === 'ليبيانا' || method === 'المدار') && rnd() < 0.5) s.creditRecipientId = pick(ids);
    if (COMP[method] && rnd() < 0.4) Object.assign(s, { category: 'vip', shareFixed: true, almezoShare: Math.round(n * 94) / 100 });
    return s;
}
async function put(list) { for (let i = 0; i < list.length; i += 400) { const b = db.batch(); list.slice(i, i + 400).forEach((t) => b.set(db.collection('transactions').doc(), t)); await b.commit(); } }
async function wipe() {
    for (const c of ['customers', 'companyBalances', 'ledger_adjustments', 'systemSettings', 'transactions', 'activity_logs']) {
        const l = (await db.collection(c).get()).docs;
        for (let i = 0; i < l.length; i += 400) { const b = db.batch(); l.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
    }
    for (const id of Object.keys(PEOPLE)) await db.doc('customers/' + id).set({ role: 'staff', firstName: PEOPLE[id], baseLibyana: 100.5, baseCash: 20, lastWeekStart: 'x', balanceUndo: [1], balanceRedo: [2], duesOwed: 33 });
    await db.doc('customers/cust').set({ role: 'customer', firstName: 'زبون' });
}
const cutoffNow = async () => { const d = await db.doc('systemSettings/ledger').get(); return d.exists ? mil(d.data().cutoff) : null; };
const close = async (nowMs, o) => L.closeLedger(db, await cutoffNow(), Object.assign({ now: () => nowMs }, o));

(async () => {
    // --- 1) أول إقفال: كل العمليات، ومعها قديمة بلا وقت، ورصيد محفوظ نصاً
    await wipe();
    const ids = Object.keys(PEOPLE);
    await put(Array.from({ length: 260 }, (_, i) => op(T0 + i * 36e5, ids)).concat([{ type: 'sale', staffId: 'A', method: 'كاش', price: 77 }, { type: 'sale', staffId: 'B', method: 'المظلة', price: 15, timestamp: null }]));
    await db.doc('customers/B').update({ baseAlmadar: '250.25' });
    await db.doc('companyBalances/anees').set({ salesAdjustment: '40', customPercent: 0.9 });
    await db.doc('companyBalances/point').set({ salesAdjustment: 5, resetAt: ts(T0 + 5 * DAY) });
    let a = await shown();
    let r = await close(T0 + 30 * DAY, { log: (n, ch) => ({ action: 'admin_close_ledger', n, names: ch.map((c) => c.name) }) });
    assert.equal(r.ok, true); assert.equal(r.closed, 262); assert.equal(r.cutoff, T0 + 30 * DAY - 3000);
    same(a, await shown(), 'أول إقفال');
    const led = (await db.doc('systemSettings/ledger').get()).data();
    assert.equal(led.exact, true); assert.equal(led.previousCutoff, null); assert.equal(led.transactionsClosed, 262);
    const A = (await db.doc('customers/A').get()).data();
    assert.deepEqual([A.balanceUndo, A.balanceRedo, A.duesOwed], [[], [], 33]);
    assert.equal(typeof (await db.doc('customers/B').get()).data().baseAlmadar, 'number');
    const logs = (await db.collection('activity_logs').get()).docs;
    assert.equal(logs.length, 1); assert.equal(logs[0].data().n, 262);
    step('أول إقفال: كل الأرصدة كما كانت، حتى عملية قديمة بلا وقت ورصيد محفوظ نصاً');

    // --- 2) إقفالات متتالية بعمليات عشوائية وتصفية شركات، والحدود بالمللي ثانية
    let t = T0 + 30 * DAY;
    for (let i = 0; i < 6; i++) {
        const cut = await cutoffNow();
        await put(Array.from({ length: 45 }, (_, k) => op(t + k * 3e5, ids)));
        // على الحد: آخر مللي ثانية قبل الإقفال السابق، وبعده، وأجزاء من المللي
        await db.collection('transactions').add(Object.assign(op(0, ids), { timestamp: new Timestamp(Math.floor(cut / 1000), (cut % 1000) * 1e6 + 1e6 + 345678) }));
        if (i === 2) await db.doc('companyBalances/almadhala').set({ resetAt: ts(t + 5e6), salesAdjustment: 0, fixedSalesAdjustment: 0, fixedDueAdjustment: 0 }, { merge: true });
        t += 2 * DAY;
        const edge = t - 3000;
        await db.collection('transactions').add(Object.assign(op(0, ids), { timestamp: new Timestamp(Math.floor(edge / 1000), (edge % 1000) * 1e6 + 900000) }));  // داخل
        await db.collection('transactions').add(Object.assign(op(0, ids), { timestamp: ts(edge + 1) }));                                                       // بعده
        a = await shown();
        r = await close(t);
        assert.equal(r.closed, i === 0 ? 47 : 48, 'عدد العمليات ' + i);
        same(a, await shown(), 'إقفال ' + i);
    }
    step('ستة إقفالات متتالية: لا عملية تُحسب مرتين ولا تسقط، ولو كانت على حد الإقفال نفسه، والشركة المصفّاة لا يعود رصيدها');

    // --- 3) لا جديد، وجهاز آخر سبق، وضغطتان معاً
    r = await close(t + 5000); assert.equal(r.closed, 1);
    a = await shown();
    const c0 = await cutoffNow();
    r = await close(t + 9000); assert.equal(r.empty, true); assert.equal(await cutoffNow(), c0);
    r = await L.closeLedger(db, c0 - 1, { now: () => t + DAY }); assert.equal(r.changed, true); assert.equal(r.cutoff, c0);
    r = await L.closeLedger(db, null, { now: () => t + DAY }); assert.equal(r.changed, true);
    await put(Array.from({ length: 20 }, (_, k) => op(t + 1e5 + k * 1e4, ids)));
    a = await shown(); t += DAY;
    const two = await Promise.all([L.closeLedger(db, c0, { now: () => t }), L.closeLedger(db, c0, { now: () => t + 1 }), L.closeLedger(db, c0, { now: () => t + 2 })]);
    assert.equal(two.filter((x) => x.ok).length, 1); assert.equal(two.filter((x) => x.changed).length, 2);
    same(a, await shown(), 'ثلاث ضغطات معاً');
    step('بلا عمليات جديدة لا يتغير شيء، وثلاث ضغطات من أجهزة مختلفة تُقفل مرة واحدة');

    // --- 4) من أُلغيت صلاحيته بعد مبيعاته: رصيده يبقى محفوظاً ويعود معه
    await put([
        { type: 'sale', staffId: 'C', method: 'كاش', price: 300, timestamp: ts(t + 1000) },
        { type: 'sale', staffId: 'A', method: 'ليبيانا', creditRecipientId: 'C', price: 50, timestamp: ts(t + 2000) },
        { type: 'debt_transfer', staffId: 'A', debtor: 'اسامه', wallet: 'المدار', amount: 30, originalCredit: 40, timestamp: ts(t + 3000) },
        { type: 'sale', staffId: 'cust', method: 'كاش', price: 9, timestamp: ts(t + 4000) }
    ]);
    a = await shown();
    await db.doc('customers/C').update({ role: 'customer' });              // صفحة قديمة: بلا wasStaff
    await db.doc('customers/B').update({ role: 'customer', wasStaff: true });
    t += DAY; r = await close(t); assert.equal(r.closed, 4);
    let b = await shown();
    same(a, b, 'مندوبان أُلغيت صلاحيتهما');
    assert.equal((await db.doc('customers/cust').get()).data().baseCash, undefined);
    // اسم يشبه اسم مندوب حالي: لا يأخذ ديونه
    await db.doc('customers/D').set({ role: 'customer', wasStaff: true, firstName: 'اسلام علي', alias: '\u0000' });
    await put([{ type: 'debt_transfer', staffId: 'I', debtor: 'اسلام', wallet: 'ليبيانا', amount: 30, originalCredit: 40, timestamp: ts(t + 1000) }, { type: 'sale', staffId: 'D', method: 'كاش', price: 12, timestamp: ts(t + 1500) }]);
    a = await shown(); t += DAY; await close(t); b = await shown(); same(a, b, 'اسم مشابه');
    const D = (await db.doc('customers/D').get()).data(); assert.equal(D.baseCash, 12); assert.equal(D.baseLibyana, undefined);
    await db.doc('customers/B').update({ role: 'staff', wasStaff: FieldValue.delete() }); await db.doc('customers/C').update({ role: 'staff' });
    same(b, await shown(), 'عودة الصلاحية');
    step('من أُلغيت صلاحيته بعد مبيعاته: رصيده لا يضيع، ولا يختلط بمندوب يشبه اسمه');

    // --- 5) حذف عملية بعد الإقفال وقبله
    const del = async (ref, deletedMs) => { const s = await ref.get(); await ref.delete(); return L.reverseClosedTransaction(db, ref.id, s.data(), deletedMs); };
    const inside = [], when = t + 1000;
    for (let i = 0; i < 12; i++) inside.push(await db.collection('transactions').add(op(when + i * 1000, ids)));
    inside.push(await db.collection('transactions').add({ type: 'sale', staffId: 'C', method: 'بوينت', price: 80, shareFixed: true, almezoShare: 75.2, timestamp: ts(when + 20000) }));
    const early = inside.pop(), kept = inside.shift();
    // حُذفت قبل الإقفال بلحظة: لم تدخل فيه، والحدث يصل بعده
    const eData = (await early.get()).data(); await early.delete(); const eMs = Date.now() - 50;
    await new Promise((x) => setTimeout(x, 60));
    a = await shown(); t += DAY; await close(t); same(a, await shown(), 'قبل الحذف');
    await L.reverseClosedTransaction(db, early.id, eData, eMs); same(a, await shown(), 'حُذفت قبل الإقفال: لا تُطرح');
    for (const ref of inside) {
        // الرصيد بعد الحذف = كأنها لم تُسجَّل
        const x = (await ref.get()).data(), before = await shown();
        await del(ref, Date.now() + 5);
        const after = await shown(), want = Object.assign({}, before);
        const cust = await db.collection('customers').get();
        cust.docs.forEach((d) => { const c = d.data(); if (c.role !== 'staff' && !c.wasStaff) return; const n = L.netFields([{ data: () => x }], d.id, c.alias || c.firstName); Object.keys(n).forEach((k) => { want[d.id + '.' + k] -= n[k]; }); });
        if (x.type === 'sale' && COMP[x.method]) { want[COMP[x.method] + '.salesAdjustment'] -= x.price; if (x.shareFixed) { want[COMP[x.method] + '.fixedSalesAdjustment'] -= x.price; want[COMP[x.method] + '.fixedDueAdjustment'] -= x.almezoShare; } }
        same(want, after, 'حذف ' + (x.method || x.wallet));
    }
    // عملية من أُلغيت صلاحيته
    await kept.set({ type: 'sale', staffId: 'C', method: 'كاش', price: 60, timestamp: ts(t + 1000) });
    t += DAY; await close(t); await db.doc('customers/C').update({ role: 'customer', wasStaff: true });
    const cash = (await db.doc('customers/C').get()).data().baseCash;
    await del(kept, Date.now() + 5);
    assert.ok(Math.abs((await db.doc('customers/C').get()).data().baseCash - (cash - 60)) < 0.005);
    await db.doc('customers/C').update({ role: 'staff', wasStaff: FieldValue.delete() });
    step('حذف عملية بعد الإقفال يطرحها مرة واحدة من كل رصيد دخلته، والمحذوفة قبله بلحظة لا تُطرح');

    // --- 6) بيع وإلغاء أثناء الإقفال نفسه، بالوقت الحقيقي
    await db.doc('systemSettings/ledger').update({ cutoff: ts(Date.now() - 60000), previousCutoff: null });
    for (const d of (await db.collection('transactions').get()).docs) await d.ref.delete();
    let busy = true, sold = 0, gone = 0;
    const events = [];
    const seller = (async () => {
        while (busy) {
            const ref = await db.collection('transactions').add(Object.assign(op(0, ids), { timestamp: FieldValue.serverTimestamp() })); sold++;
            if (rnd() < 0.35) { const s = await ref.get(); const w = await ref.delete(); events.push([ref.id, s.data(), Math.floor(w.writeTime.toMillis())]); gone++; }
        }
    })();
    const base0 = {}; Object.assign(base0, await (async () => { const o = {}; (await db.collection('customers').get()).docs.forEach((d) => BASE.forEach((k) => { o[d.id + '.' + k] = parseFloat(d.data()[k]) || 0; })); (await db.collection('companyBalances').get()).docs.forEach((d) => CF.forEach((k) => { o[d.id + '.' + k] = parseFloat(d.data()[k]) || 0; })); return o; })());
    let closes = 0;
    for (let i = 0; i < 4; i++) {
        await new Promise((x) => setTimeout(x, 1300));
        const q = await L.closeLedger(db, await cutoffNow());
        if (q.ok) closes++;
        // أحداث الحذف تصل متأخرة، كما في السيرفر
        while (events.length) { const e = events.shift(); await L.reverseClosedTransaction(db, e[0], e[1], e[2]); }
    }
    busy = false; await seller;
    while (events.length) { const e = events.shift(); await L.reverseClosedTransaction(db, e[0], e[1], e[2]); }
    // المتوقع: الأرصدة قبل البدء + كل عملية باقية، بلا أي نظر إلى الإقفالات
    const rest = (await db.collection('transactions').get()).docs, want = Object.assign({}, base0);
    (await db.collection('customers').get()).docs.forEach((d) => { const c = d.data(); if (c.role !== 'staff') return; const n = L.netFields(rest, d.id, c.firstName); Object.keys(n).forEach((k) => { want[d.id + '.' + k] = (want[d.id + '.' + k] || 0) + n[k]; }); });
    for (const m of Object.keys(COMP)) { const s = (await db.doc('companyBalances/' + COMP[m]).get()).data() || {}; const res = mil(s.resetAt); rest.forEach((d) => { const x = d.data(); if (x.type !== 'sale' || x.method !== m || (res !== null && mil(x.timestamp) <= res)) return; const id = COMP[m]; want[id + '.salesAdjustment'] = (want[id + '.salesAdjustment'] || 0) + x.price; if (x.shareFixed) { want[id + '.fixedSalesAdjustment'] = (want[id + '.fixedSalesAdjustment'] || 0) + x.price; want[id + '.fixedDueAdjustment'] = (want[id + '.fixedDueAdjustment'] || 0) + x.almezoShare; } }); }
    const end = await shown();
    Object.keys(want).forEach((k) => { if (k.startsWith('cust.') || k.startsWith('D.')) { delete want[k]; } }); Object.keys(end).forEach((k) => { if (k.startsWith('D.')) delete end[k]; });
    same(want, end, 'بيع وإلغاء أثناء الإقفال');
    assert.ok(closes >= 2 && sold > 20 && gone > 3, [closes, sold, gone].join());
    console.log('   إقفالات: ' + closes + '، مبيعات أثناءها: ' + sold + '، إلغاءات: ' + gone);
    step('مبيعات وإلغاءات متواصلة أثناء الإقفال: كل رصيد = مجموع العمليات الباقية تماماً');

    passed.forEach((n, i) => console.log('✔ ' + (i + 1) + '. ' + n));
    console.log('ALL ' + passed.length + ' PASSED');
    process.exit(0);
})().catch((e) => { passed.forEach((n, i) => console.log('✔ ' + (i + 1) + '. ' + n)); console.error('FAIL', e); process.exit(1); });
