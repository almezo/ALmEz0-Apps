'use strict';
// أكواد الشركات (functions/codes.js): ترتيب السيرفرات، وحذف الدفعات واسترجاعها. المحاكي المحلي فقط (Firestore).
//   npx firebase emulators:exec --project demo-codes --only firestore "node scripts/codes.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp, getApps } = req('firebase-admin/app');
const { getFirestore } = req('firebase-admin/firestore');
if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-codes' });
const db = getFirestore();
const M = require('../functions/codes')({ AI_ADMIN_UID: 'OWNER_UID', logger: { info() { }, warn() { }, error() { } } });
const { adminCompanyCodes, checkCompanyCode, redeemCompanyCode, releaseCompanyCodeOnSaleDelete } = M.functions;
const auth = (uid) => ({ uid, token: {} });
const admin = (data, uid) => adminCompanyCodes.run({ data, auth: auth(uid || 'OWNER_UID'), rawRequest: {} });
const check = (code) => checkCompanyCode.run({ data: { code }, auth: auth('s1'), rawRequest: {} });
const redeem = (code) => redeemCompanyCode.run({ data: { code, customer: 'زبون تجربة', price: 40, commission: 1, points: 0, reqId: 'req' + Math.random().toString(36).slice(2, 12) }, auth: auth('s1'), rawRequest: {} });
const fails = (p, re) => assert.rejects(p, (e) => { assert.match(String(e.message), re); return true; });
const batch = async (id) => (await db.doc('company_code_batches/' + id).get()).data();
const code = async (id) => (await db.doc('company_codes/' + id).get()).data();
const steps = [];
const step = (n) => { steps.push(n); console.log('ok ' + n); };

(async () => {
    for (const c of ['company_codes', 'company_code_batches', 'company_code_settings', 'company_code_rate', 'transactions', 'pay_config', 'duty']) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
    await db.doc('customers/s1').set({ firstName: 'اسلام', role: 'staff' });
    await db.doc('customers/c1').set({ firstName: 'زبون', role: 'customer' });

    assert.deepEqual(Object.keys(M._test.DEFAULT_SETTINGS.servers), ['X', 'N', 'MR', 'MV', 'MG', 'NIN', 'MH', 'VIP1', 'VIP2']);
    step('الترتيب الافتراضي: اكس، نوفا، مارفل، مافين، ميجا، نينجا، MH، ثم VIP1 وVIP2');

    const g = await admin({ action: 'generate', partner: 'UM', server: 'X', counts: { '3m': 3, '12m': 2 } });
    assert.equal(g.rows.length, 5);
    const ids = g.rows.map((r) => r.code.toUpperCase());
    assert.equal((await redeem(ids[0])).ok, true);
    assert.equal((await batch(g.batchId)).used, 1);

    await fails(adminCompanyCodes.run({ data: { action: 'deleteBatch', batchId: g.batchId }, auth: auth('s1'), rawRequest: {} }), /للمدير فقط/);
    await fails(adminCompanyCodes.run({ data: { action: 'deleteBatch', batchId: g.batchId }, auth: null, rawRequest: {} }), /سجّل الدخول/);
    await fails(admin({ action: 'deleteBatch' }), /لم تُحدَّد/);
    await fails(admin({ action: 'deleteBatch', batchId: 'a/b' }), /لم تُحدَّد/);
    await fails(admin({ action: 'deleteBatch', batchId: 'nothere' }), /غير موجودة/);
    assert.ok(!(await batch(g.batchId)).deletedAt);
    step('الحذف للمدير فقط، ولا يحذف دفعة غير موجودة');

    assert.deepEqual(await admin({ action: 'deleteBatch', batchId: g.batchId }), { ok: true });
    let b = await batch(g.batchId);
    assert.ok(b.deletedAt && b.disabled === true && b.disabledBefore === false && b.deletedBy);
    assert.equal((await admin({ action: 'deleteBatch', batchId: g.batchId })).repeated, true);
    assert.equal((await batch(g.batchId)).disabledBefore, false);
    assert.equal((await check(ids[1])).info.status, 'disabled');
    await fails(redeem(ids[1]), /موقوف/);
    assert.equal((await code(ids[1])).status, 'new');
    assert.equal((await check(ids[0])).info.status, 'used');
    assert.equal((await db.collection('transactions').get()).size, 1);
    let l = await admin({ action: 'lookup', code: ids[1] });
    assert.equal(l.info.batchDeleted, true);
    step('بعد الحذف: الأكواد غير المستعملة موقوفة في الحال، والمستعمل ومبيعته باقيان');

    await fails(admin({ action: 'setStatus', batchId: g.batchId, disabled: false }), /محذوفة/);
    await fails(redeem(ids[1]), /موقوف/);
    step('لا يمكن تشغيل دفعة محذوفة بزر «تشغيل»');

    let r = await admin({ action: 'restoreBatch', batchId: g.batchId });
    assert.deepEqual([r.ok, r.disabled, r.total, r.used, r.counts], [true, false, 5, 1, { '3m': 3, '12m': 2 }]);
    b = await batch(g.batchId);
    assert.ok(!('deletedAt' in b) && !('deletedBy' in b) && !('disabledBefore' in b) && b.disabled === false);
    assert.equal((await redeem(ids[1])).ok, true);
    assert.equal((await batch(g.batchId)).used, 2);
    assert.equal((await admin({ action: 'restoreBatch', batchId: g.batchId })).repeated, true);
    assert.equal((await admin({ action: 'lookup', code: ids[2] })).info.batchDeleted, false);
    step('الاسترجاع يعيد الدفعة كما كانت، وأكوادها تعمل من جديد');

    await admin({ action: 'setStatus', batchId: g.batchId, disabled: true });
    await admin({ action: 'deleteBatch', batchId: g.batchId });
    r = await admin({ action: 'restoreBatch', batchId: g.batchId });
    assert.equal(r.disabled, true);
    await fails(redeem(ids[2]), /موقوف/);
    await admin({ action: 'setStatus', batchId: g.batchId, disabled: false });
    assert.equal((await redeem(ids[2])).ok, true);
    step('دفعة كانت موقوفة قبل حذفها تعود موقوفة');

    // حذف مبيعة كود من دفعة محذوفة: الكود يعود «جديداً» لكنه لا يعمل ما دامت دفعته محذوفة
    await admin({ action: 'deleteBatch', batchId: g.batchId });
    const c0 = await code(ids[0]);
    const sale = (await db.doc('transactions/' + c0.saleId).get()).data();
    await db.doc('transactions/' + c0.saleId).delete();
    await releaseCompanyCodeOnSaleDelete.run({ params: { transactionId: c0.saleId }, data: { data: () => sale } });
    assert.equal((await code(ids[0])).status, 'new');
    await fails(redeem(ids[0]), /موقوف/);
    r = await admin({ action: 'restoreBatch', batchId: g.batchId });
    assert.deepEqual([r.total, r.used], [5, 2]);
    step('حذف مبيعة من دفعة محذوفة: العدد يُحسب صحيحاً عند الاسترجاع');

    // ملف إكسل: استيراد، حذف، ثم استيراد الملف نفسه من جديد
    const rows = ['1', '2', '3', '4'].map((n) => ({ code: 'ASNSN00000000000' + n + '6m', partner: 'NS', server: 'N', duration: '6m', brand: 'AS', number: '00000000000' + n }));
    const i1 = await admin({ action: 'import', fileName: 'انيس.xlsx', rows });
    assert.deepEqual([i1.added, i1.existed], [4, 0]);
    let again = await admin({ action: 'import', fileName: 'انيس.xlsx', rows });
    assert.deepEqual([again.added, again.existed], [0, 4]);
    const first = 'ASNSN000000000001' + '6M';
    assert.equal((await redeem(first)).ok, true);
    await admin({ action: 'deleteBatch', batchId: i1.batchId });
    const i2 = await admin({ action: 'import', fileName: 'انيس مصحح.xlsx', rows });
    assert.deepEqual([i2.added, i2.existed], [3, 1]);
    assert.notEqual(i2.batchId, i1.batchId);
    assert.equal((await code(first)).batchId, i1.batchId);
    assert.equal((await code('ASNSN0000000000026M')).batchId, i2.batchId);
    assert.equal((await redeem('ASNSN0000000000026M')).ok, true);
    b = await batch(i2.batchId);
    assert.deepEqual([b.total, b.used, b.counts], [3, 1, { '6m': 3 }]);
    r = await admin({ action: 'restoreBatch', batchId: i1.batchId });
    assert.deepEqual([r.total, r.used, r.counts], [1, 1, { '6m': 1 }]);
    step('حذف ملف ثم استيراده من جديد: أكواده غير المستعملة تعمل، ولا كود مكرر');

    const i3 = await admin({ action: 'import', fileName: 'x.xlsx', rows: [{ code: 'ASBNMH0000000000093m', partner: 'BN', server: 'MH', duration: '3m' }] });
    await admin({ action: 'deleteBatch', batchId: i3.batchId });
    const i4 = await admin({ action: 'import', fileName: 'x.xlsx', batchId: i3.batchId, rows: [{ code: 'ASBNMH0000000000093m', partner: 'BN', server: 'MH', duration: '3m' }] });
    assert.notEqual(i4.batchId, i3.batchId);
    await fails(admin({ action: 'restoreBatch', batchId: i3.batchId }), /لم يبقَ فيها/);
    assert.ok((await batch(i3.batchId)).deletedAt);
    step('دفعة استُوردت أكوادها كلها من جديد: لا تُسترجع فارغة، وتكملة الملف لا تذهب إلى دفعة محذوفة');

    await fails(admin({ action: 'whatever' }), /عملية غير معروفة/);
    console.log('ALL ' + steps.length + ' PASSED (codes)');
    process.exit(0);
})().catch((e) => { console.error('FAILED after ' + steps.length + ': ', e); process.exit(1); });
