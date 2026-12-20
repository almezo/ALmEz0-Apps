'use strict';
// إلغاء عملية قبل الإقفال: يعمل على محاكي Firestore المحلي فقط.
//   npx firebase emulators:exec --project demo-ledger --only firestore "node scripts/ledger-cancel.test.cjs"
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp } = req('firebase-admin/app');
const { getFirestore, Timestamp } = req('firebase-admin/firestore');
const L = require('../functions/ledger').test;

// الدالة نفسها في لوحة المدير والسيرفر
const cut = (file, end) => { const s = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n'); const i = s.indexOf('function computeStaffLedgerSums('); return s.slice(i, s.indexOf(end, i)).trim(); };
assert.equal(cut('admin-dashboard.js', '\nfunction escRecordForHtml'), cut('functions/ledger.js', '\nconst ms = '));

initializeApp({ projectId: 'demo-ledger' });
const db = getFirestore();
const KEYS = { baseLibyana: ['libyanaSales', 'libyanaWithdrawals'], baseAlmadar: ['almadarSales', 'almadarWithdrawals'], baseCash: ['cashSales', 'cashWithdrawals'], baseBank: ['bankSales', 'bankWithdrawals'], baseUsd: ['usdSales', 'usdWithdrawals'], baseSavings: ['savingsSales', 'savingsWithdrawals'], baseBankNorth: ['northSales', 'northWithdrawals'], baseSadad: ['sadadSales', 'sadadWithdrawals'], baseUsdt: ['usdtSales', 'usdtWithdrawals'] };
const STAFF = { I: 'ابراهيم', A: 'اسلام', B: 'ايوب' };
const T0 = Date.UTC(2026, 11, 10), CUT = T0 + 5 * 864e5;
const sums = (id, ops) => { const x = L.computeStaffLedgerSums(id, STAFF[id], id === 'I', ops.map(t => ({ data: () => t })), () => true); return Object.fromEntries(Object.entries(KEYS).map(([k, [a, b]]) => [k, x[a] - x[b]])); };
async function reset(ops, extra = {}) {
    for (const c of ['customers', 'companyBalances', 'ledger_adjustments', 'systemSettings']) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
    for (const id of Object.keys(STAFF)) { const b = sums(id, ops); b.baseBankNorth += 1000; await db.doc('customers/' + id).set({ role: 'staff', firstName: STAFF[id], balanceUndo: [1], ...b }); }
    await db.doc('customers/cust').set({ role: 'customer', firstName: 'زبون' });
    await db.doc('companyBalances/almadhala').set({ salesAdjustment: ops.filter(t => t.method === 'المظلة').reduce((s, t) => s + t.price, 0), fixedSalesAdjustment: ops.filter(t => t.shareFixed).reduce((s, t) => s + t.price, 0), fixedDueAdjustment: ops.filter(t => t.shareFixed).reduce((s, t) => s + t.almezoShare, 0), ...(extra.comp || {}) });
    await db.doc('systemSettings/ledger').set({ cutoff: Timestamp.fromMillis(CUT), previousCutoff: extra.prev ? Timestamp.fromMillis(extra.prev) : null });
}
const bal = async (id) => { const d = (await db.doc('customers/' + id).get()).data(); return Object.fromEntries(Object.keys(KEYS).map(k => [k, d[k] || 0])); };
const near = (a, b, m) => Object.keys(a).forEach(k => assert.ok(Math.abs(a[k] - b[k]) < 0.005, `${m} ${k}: ${a[k]} != ${b[k]}`));
const at = (h) => Timestamp.fromMillis(T0 + h * 36e5);
const add = (method, price, o = {}) => ({ type: 'sale', staffId: 'I', method, price, isDirectSale: true, product: 'مبيعة مباشرة', timestamp: at(5), ...o });

(async () => {
    // 1) مثال صاحب المشروع: 1000 + 200 في الشمال، ثم إلغاء الـ200
    const n = add('حساب الشمال', 200);
    await reset([n]);
    assert.equal((await bal('I')).baseBankNorth, 1200);
    await L.reverseClosedTransaction(db, 'n1', n, CUT + 864e5);
    assert.equal((await bal('I')).baseBankNorth, 1000);
    assert.deepEqual((await db.doc('customers/I').get()).data().balanceUndo, []);
    await L.reverseClosedTransaction(db, 'n1', n, CUT + 864e5); // الحدث تكرر
    assert.equal((await bal('I')).baseBankNorth, 1000);
    console.log('PASS 1000 + 200, cancel -> 1000, once only');

    // 2) كل المحافظ والأنواع: بعد إلغاء أي عملية = كأنها لم تُسجَّل
    const W = ['حساب الشمال', 'حساب المصرفي', 'USDT', 'USD', 'سداد', 'المدخرات', 'كاش', 'ليبيانا', 'المدار'];
    const ops = ['حساب الشمال', 'تحويلات مصرفية', 'USDT', 'USD', 'سداد', 'المدخرات', 'كاش', 'دين', 'ليبيانا', 'المدار', 'المظلة', 'انيس'].flatMap((m, i) => [add(m, 100.25 + i), add(m, 40 + i, { staffId: 'A', creditRecipientId: 'B' })])
        .concat(W.map((w, i) => ({ type: 'withdrawal', staffId: i % 2 ? 'I' : 'A', wallet: w, amount: 7.5 + i, timestamp: at(6) })),
            [{ type: 'withdrawal', staffId: 'A', debtor: 'ابراهيم', wallet: 'USDT', amount: 9, timestamp: at(6) },
            { type: 'debt_transfer', staffId: 'A', debtor: 'ايوب', wallet: 'ليبيانا', amount: 75, originalCredit: 100, timestamp: at(7) },
            { type: 'debt_transfer', staffId: 'I', debtor: 'اسلام', wallet: 'المدار', amount: 30, originalCredit: 40, timestamp: at(7) },
            add('دفع مشترك (ليبيانا + مدار)', 100, { staffId: 'A', splitDetails: { libyanaRecipientId: 'B', libyanaAmount: 60, almadarRecipientId: 'A', almadarAmount: 40 } }),
            add('المظلة', 100, { category: 'vip', shareFixed: true, almezoShare: 94 })]);
    await reset(ops);
    let left = ops.slice();
    for (let i = 0; left.length; i++) {
        const t = left.splice((i * 7) % left.length, 1)[0];
        await L.reverseClosedTransaction(db, 'x' + i, t, CUT + 864e5);
        for (const id of Object.keys(STAFF)) { const want = sums(id, left); want.baseBankNorth += 1000; near(await bal(id), want, `after ${t.type} ${t.method || t.wallet}`); }
        const c = (await db.doc('companyBalances/almadhala').get()).data();
        assert.ok(Math.abs(c.salesAdjustment - left.filter(x => x.method === 'المظلة').reduce((s, x) => s + x.price, 0)) < 0.005);
    }
    const c = (await db.doc('companyBalances/almadhala').get()).data();
    assert.ok(Math.abs(c.fixedSalesAdjustment) < 0.005 && Math.abs(c.fixedDueAdjustment) < 0.005);
    console.log('PASS', ops.length, 'operations cancelled one by one, 3 staff, all wallets, company balance');

    // 3) حالات لا تُطرح
    const same = async (name, t, del, extra) => { await reset([t], extra); const b = await bal('I'); await L.reverseClosedTransaction(db, 's', t, del); near(await bal('I'), b, name); console.log('PASS unchanged:', name); };
    await same('recorded after the closing', { ...n, timestamp: Timestamp.fromMillis(CUT + 1000) }, CUT + 864e5);
    await same('deleted before the closing read it', n, CUT - 5000);
    await same('admin kept the balance', { ...n, keepBalance: true }, CUT + 864e5);
    await reset([n]); await db.doc('systemSettings/ledger').delete(); const b0 = await bal('I');
    await L.reverseClosedTransaction(db, 'q', n, CUT + 864e5); near(await bal('I'), b0, 'no ledger'); console.log('PASS unchanged: no closing yet');
    // حذف والمدير يقفل الآن: السيرفر ينتظر نهاية الإقفال ثم يطرح مرة واحدة
    {
        const probe = Date.now() - 5000, live = add('حساب الشمال', 200, { timestamp: Timestamp.fromMillis(probe - 36e5) });
        await reset([live]); const start = await bal('I');
        await db.doc('systemSettings/ledger_probe').set({ at: Timestamp.fromMillis(probe) });
        await assert.rejects(L.reverseClosedTransaction(db, 'cl', live, probe + 3000), /ledger-closing/); near(await bal('I'), start, 'closing');
        await L.reverseClosedTransaction(db, 'early', live, probe + 1000); near(await bal('I'), start, 'deleted before read');
        await L.reverseClosedTransaction(db, 'late', live, probe + 120000); near(await bal('I'), start, 'aborted closing');
        await db.doc('systemSettings/ledger').set({ cutoff: Timestamp.fromMillis(probe), previousCutoff: Timestamp.fromMillis(CUT) });
        await L.reverseClosedTransaction(db, 'cl', live, probe + 3000); await L.reverseClosedTransaction(db, 'cl', live, probe + 3000);
        assert.equal((await bal('I')).baseBankNorth, start.baseBankNorth - 200); console.log('PASS deleted while closing: waits, then subtracts once');
    }
    await reset([n], { prev: T0 + 864e5 }); await L.reverseClosedTransaction(db, 'p', n, CUT - 5000);
    assert.equal((await bal('I')).baseBankNorth, 1000); console.log('PASS folded in the previous closing is still reversed');
    const co = add('المظلة', 100); await reset([co], { comp: { salesAdjustment: 0, resetAt: Timestamp.fromMillis(T0 + 2 * 864e5) } });
    await L.reverseClosedTransaction(db, 'c', co, CUT + 864e5); assert.equal((await db.doc('companyBalances/almadhala').get()).data().salesAdjustment, 0); console.log('PASS settled company stays at zero');
    console.log('ALL PASSED'); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
