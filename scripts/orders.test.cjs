'use strict';
// طلبات الموقع (functions/orders.js + firestore.rules): يعمل على المحاكي المحلي فقط (Firestore + Auth).
//   npx firebase emulators:exec --project demo-orders --only firestore,auth "node scripts/orders.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp } = req('firebase-admin/app');
const { getFirestore, FieldValue } = req('firebase-admin/firestore');
const { getAuth } = req('firebase-admin/auth');

const PROJECT = 'demo-orders';
initializeApp({ projectId: PROJECT });
const adb = getFirestore();
const sent = [];
let failSends = 0, sendDelay = 0;
const quiet = { info() { }, warn() { }, error() { } };
const O = require('../functions/orders')({
    AI_ADMIN_UID: 'OWNER_UID', logger: quiet, CALLMEBOT_KEY: { value: () => 'k' },
    sendOverride: async (t) => { if (sendDelay) await new Promise((r) => setTimeout(r, sendDelay)); if (failSends > 0) { failSends--; throw new Error('boom'); } sent.push(t); }
});
const F = O.functions, T = O._test;

// المتصفح (نفس SDK الموقع v8) على المحاكي
const firebase = require('firebase/app'); require('firebase/auth'); require('firebase/firestore');
const [fsHost, fsPort] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
async function clientAs(email) {
    const app = firebase.initializeApp({ apiKey: 'demo', projectId: PROJECT, authDomain: 'x' }, email);
    app.auth().useEmulator('http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST);
    app.firestore().useEmulator(fsHost, Number(fsPort));
    await app.auth().signInWithEmailAndPassword(email, 'secret123');
    return app.firestore();
}
const FV = firebase.firestore.FieldValue;

async function call(fn, uid, data) {
    try { return { ok: true, data: await fn.run({ data, auth: uid ? { uid, token: {} } : null, rawRequest: {} }) }; }
    catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const rejects = async (p, label) => { let ok = false; try { await p; } catch (e) { ok = true; } assert.ok(ok, label + ' كان لازم يترفض'); };
const passed = [];
const step = (n) => passed.push(n);

(async () => {
    const auth = getAuth();
    const users = {};
    for (const [k, email] of [['admin', 'admin@t.com'], ['s1', 's1@t.com'], ['s2', 's2@t.com'], ['s3', 's3@t.com'], ['cust', '0912345678@almezo-servers.com'], ['bad', '0923333333@almezo-servers.com'], ['gone', '0915555555@almezo-servers.com']]) {
        users[k] = (await auth.createUser({ email, password: 'secret123' })).uid;
    }
    await adb.doc('admins/' + users.admin).set({ at: 1 });
    await adb.doc('customers/' + users.s1).set({ role: 'staff', firstName: 'سالم', phone: '0911111111' });
    await adb.doc('customers/' + users.s2).set({ role: 'staff', firstName: 'علي', phone: '0922222222' });
    await adb.doc('customers/' + users.s3).set({ role: 'staff', firstName: 'موقوف', phone: '0933333333' });
    await adb.doc('customers/' + users.cust).set({ firstName: 'محمد', lastName: 'الليبي', phone: '0912345678', city: 'طرابلس' });
    await adb.doc('customers/' + users.bad).set({ firstName: 'محظور', lastName: 'س', phone: '0923333333', city: 'بنغازي' });
    await adb.doc('banned_accounts/' + users.bad).set({ at: 1 });
    await adb.doc('products/x').set({ category: 'iptv', name: 'سيرفر اكس (X)', plans: [{ duration: '3 أشهر', price: '50 د.ل' }, { duration: '12 شهر (سنة)', price: '140 د.ل' }, { duration: 'تجربة خاصة', price: 'حسب الاتفاق' }], sortOrder: 1 });
    await adb.doc('products/vip1').set({ category: 'vip', name: 'باقات VIP1', plans: [{ duration: 'شهر واحد', price: '30 د.ل' }], sortOrder: 2 });
    await adb.doc('inventory/X').set({ count: 100 });
    const key = (n) => ('k' + n).padEnd(20, 'z');

    // ---------------------------------------------------------------- createOrder
    let r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(1), shownPrice: 50 });
    assert.equal(r.code, 'failed-precondition'); assert.equal(r.msg, 'orders-off');
    await adb.doc('systemSettings/orders').set({ enabled: true });
    step('مطفي = orders-off');

    r = await call(F.createOrder, null, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(1), shownPrice: 50 });
    assert.equal(r.code, 'unauthenticated');
    r = await call(F.createOrder, users.bad, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(9), shownPrice: 50 });
    assert.equal(r.code, 'permission-denied');
    step('بدون دخول / محظور = مرفوض');

    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(1), shownPrice: 50 });
    assert.ok(r.ok, JSON.stringify(r)); const o1 = r.data.order;
    assert.match(o1.ref, /^MZ-[A-HJ-NP-Z2-9]{6}$/); assert.equal(o1.priceNum, 50); assert.equal(o1.customer.city, 'طرابلس');
    const od = (await adb.doc('orders/' + o1.ref).get()).data();
    assert.equal(od.status, 'new'); assert.equal(od.uid, users.cust); assert.equal(od.planKey, '3m');
    const box = (await adb.doc('wa_outbox/' + o1.ref).get()).data();
    assert.equal(box.status, 'pending'); assert.ok(box.text.includes(o1.ref) && box.text.includes('طرابلس') && box.text.includes('50 د.ل'));
    step('طلب جديد: رقم + سعر + مدينة + صندوق تنبيه');

    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(1), shownPrice: 50 });
    assert.ok(r.ok && r.data.repeated && r.data.order.ref === o1.ref);
    assert.equal((await adb.collection('orders').get()).size, 1);
    step('نفس المفتاح (ضغطتين / انقطاع) = نفس الطلب');

    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(1), shownPrice: 50 });
    assert.equal(r.msg, 'key-reuse');
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(2), shownPrice: 50 });
    assert.equal(r.code, 'resource-exhausted'); assert.equal(r.msg, 'too-fast');
    step('مفتاح لعملية ثانية مرفوض / طلب جديد قبل 15 ثانية مرفوض');

    await adb.doc('order_usage/' + users.cust).set({ uid: users.cust, lastAt: 0 });
    await adb.doc('product_pricing/x').set({ deltas: { '3m': { sadad: 5, usdt: -2.5 } } });
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(3), shownPrice: 50 });
    assert.ok(r.ok && r.data.priceChanged && r.data.priceNum === 47.5, JSON.stringify(r));
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(3), shownPrice: 47.5 });
    assert.ok(r.ok && r.data.order.priceNum === 47.5, JSON.stringify(r));
    const o2 = r.data.order;
    step('فرق طريقة الدفع (−2.5) + السعر تغيّر = تأكيد ثاني');

    await adb.doc('order_usage/' + users.cust).set({ uid: users.cust, lastAt: 0 });
    r = await call(F.createOrder, users.cust, { productId: 'vip1', duration: 'شهر واحد', method: 'cards', key: key(4), shownPrice: 30 });
    assert.equal(r.msg, 'bad-method');
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: 'تجربة خاصة', method: 'cards', key: key(5), shownPrice: null });
    assert.ok(r.ok && r.data.order.priceNum === null, JSON.stringify(r));
    assert.ok((await adb.doc('wa_outbox/' + r.data.order.ref).get()).data().text.includes('السعر يحتاج تأكيد'));
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '9 أشهر', method: 'cards', key: key(6), shownPrice: 1 });
    assert.equal(r.msg, 'no-plan');
    step('VIP بدون كروت / سعر ملتبس = «يحتاج تأكيد» / مدة مش موجودة');

    // ---------------------------------------------------------------- صندوق التنبيه
    assert.equal(await T.deliver(adb.doc('wa_outbox/' + o1.ref)), true);
    assert.equal(sent.length, 1);
    assert.equal(await T.deliver(adb.doc('wa_outbox/' + o1.ref)), false);
    let b = (await adb.doc('wa_outbox/' + o1.ref).get()).data();
    assert.equal(b.status, 'sent'); assert.equal(b.nextAttemptAt, undefined);
    step('تنبيه انبعت مرة وحدة');

    failSends = 1;
    assert.equal(await T.deliver(adb.doc('wa_outbox/' + o2.ref)), false);
    b = (await adb.doc('wa_outbox/' + o2.ref).get()).data();
    assert.equal(b.status, 'failed'); assert.ok(b.nextAttemptAt > Date.now() + 60000);
    assert.equal(await T.deliver(adb.doc('wa_outbox/' + o2.ref)), false); // لسه وقته ما جاش
    await adb.doc('wa_outbox/' + o2.ref).update({ nextAttemptAt: Date.now() - 1 });
    sendDelay = 300;
    const both = await Promise.all([T.deliver(adb.doc('wa_outbox/' + o2.ref)), T.deliver(adb.doc('wa_outbox/' + o2.ref))]);
    sendDelay = 0;
    assert.deepEqual(both.filter(Boolean).length, 1);
    assert.equal(sent.length, 2);
    step('فشل → يعاود بعد مهلة، وعاملين معاً = إرسال واحد');

    await adb.doc('wa_outbox/dead1').set({ text: 't', status: 'failed', tries: 4, createdAt: Date.now(), nextAttemptAt: 0, leaseUntil: 0 });
    failSends = 1;
    await T.deliver(adb.doc('wa_outbox/dead1'));
    b = (await adb.doc('wa_outbox/dead1').get()).data();
    assert.equal(b.status, 'dead'); assert.equal(b.nextAttemptAt, undefined);
    step('5 محاولات فاشلة = dead (ما يسدش الطابور)');

    // ---------------------------------------------------------------- بحث المندوب
    r = await call(F.lookupOrderByRef, users.cust, { ref: o1.ref });
    assert.equal(r.code, 'permission-denied');
    r = await call(F.lookupOrderByRef, users.s1, { ref: o1.ref.toLowerCase().replace('-', ' ') });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.data.customer.phone, '091****678'); assert.equal(r.data.customer.name, 'محمد'); assert.equal(r.data.customer.city, undefined);
    assert.equal(r.data.priceNum, 50); assert.equal(r.data.linked, false);
    step('بحث المندوب: الرقم مخفي، بدون مدينة، العميل ما يقدرش');

    // ---------------------------------------------------------------- القوانين: ربط المبيعة بالطلب
    const s1 = await clientAs('s1@t.com'), s2 = await clientAs('s2@t.com'), cu = await clientAs('0912345678@almezo-servers.com'), ad = await clientAs('admin@t.com');
    await rejects(s1.collection('orders').doc(o1.ref).get(), 'المندوب يقرا الطلب');
    await rejects(s1.collection('orders').limit(5).get(), 'المندوب يقرا القائمة');
    await rejects(cu.collection('orders').doc(o1.ref).get(), 'الزبون يقرا الطلب (لين «طلباتي»)');
    step('الطلبات مقفولة على غير المدير');

    const saleData = (uid, ref, extra = {}) => Object.assign({
        type: 'sale', staffId: uid, product: 'سيرفر اكس (X)', duration: '3 أشهر', category: 'iptv', isDirectSale: false,
        inventoryPointsDeducted: 1, commission: 5, price: 50, method: 'سداد', orderRef: ref, orderProductId: 'x', orderPlanKey: '3m',
        timestamp: FV.serverTimestamp()
    }, extra);
    // نفس شكل recordSaleAtomically في staff.js
    const linkTx = (cdb, uid, ref, saleId, status, extra) => cdb.runTransaction(async (tx) => {
        const saleRef = cdb.collection('transactions').doc(saleId);
        const prev = await tx.get(saleRef);
        if (prev.exists) return true;
        const invRef = cdb.collection('inventory').doc('X');
        const inv = await tx.get(invRef);
        if (inv.exists) tx.update(invRef, { count: FV.increment(-1) });
        tx.set(saleRef, Object.assign(saleData(uid, ref, extra), { inventoryItem: 'X' }));
        tx.update(cdb.collection('orders').doc(ref), { status: 'done', statusBeforeDone: status, saleId: saleId, staffId: uid, linkedAt: FV.serverTimestamp() });
        return false;
    });

    await rejects(s1.collection('transactions').doc('sNoLink1').set(saleData(users.s1, o1.ref)), 'مبيعة برقم طلب بدون قفل الطلب');
    await rejects(s1.collection('orders').doc(o1.ref).update({ status: 'done', statusBeforeDone: 'new', saleId: 'sGhost01', staffId: users.s1, linkedAt: FV.serverTimestamp() }), 'قفل طلب بدون مبيعة');
    step('مبيعة بلا قفل / قفل بلا مبيعة = مرفوض');

    await rejects(linkTx(s1, users.s2, o1.ref, 'sOther01', 'new'), 'مبيعة باسم مندوب ثاني');
    await rejects(linkTx(s1, users.s1, o1.ref, 'sWrong01', 'paid'), 'حالة سابقة غلط');
    step('باسم مندوب ثاني / حالة غلط = مرفوض');

    await rejects(linkTx(s1, users.s1, o1.ref, 'sProd001', 'new', { product: 'منتج ثاني' }), 'منتج مختلف');
    await rejects(linkTx(s1, users.s1, o1.ref, 'sPlan001', 'new', { orderPlanKey: '12m' }), 'باقة مختلفة');
    await rejects(linkTx(s1, users.s1, o1.ref, 'sPid0001', 'new', { orderProductId: 'vip1' }), 'رقم منتج مختلف');
    await rejects(linkTx(s1, users.s1, o1.ref, 'sNoKey01', 'new', { orderPlanKey: '', orderProductId: '' }), 'بدون منتج وباقة');
    await rejects(linkTx(s1, users.s1, o1.ref, 'sCode001', 'new', { companyCode: 'ASUMX123456789012' }), 'مبيعة بكود شركة');
    await rejects(linkTx(s1, users.s1, o1.ref, 'sCat0001', 'new', { category: 'vip' }), 'صنف مختلف');
    step('المبيعة لازم نفس منتج وصنف وباقة الطلب، ومش بكود شركة');

    const s3 = await clientAs('s3@t.com');
    await adb.doc('banned_accounts/' + users.s3).set({ at: 1 });
    r = await call(F.lookupOrderByRef, users.s3, { ref: o1.ref });
    assert.equal(r.code, 'permission-denied'); assert.equal(r.msg, 'banned');
    await rejects(linkTx(s3, users.s3, o1.ref, 'sBan0001', 'new'), 'مندوب موقوف يربط');
    step('مندوب موقوف: ما يبحثش وما يربطش');

    // مندوبين على نفس الطلب في نفس اللحظة
    const race = await Promise.allSettled([linkTx(s1, users.s1, o1.ref, 'sRaceA01', 'new'), linkTx(s2, users.s2, o1.ref, 'sRaceB01', 'new')]);
    const okCount = race.filter((x) => x.status === 'fulfilled').length;
    assert.equal(okCount, 1, JSON.stringify(race.map((x) => x.status + ':' + (x.reason && x.reason.code))));
    const linked = (await adb.doc('orders/' + o1.ref).get()).data();
    const salesForOrder = (await adb.collection('transactions').where('orderRef', '==', o1.ref).get()).size;
    assert.equal(salesForOrder, 1);
    assert.equal((await adb.doc('inventory/X').get()).data().count, 99);
    assert.equal(linked.status, 'done'); assert.equal(linked.statusBeforeDone, 'new');
    step('مندوبين في نفس اللحظة = مبيعة وحدة وخصم واحد من المخزن');

    const winner = linked.saleId, winnerUid = linked.staffId;
    const wdb = winnerUid === users.s1 ? s1 : s2;
    assert.equal(await linkTx(wdb, winnerUid, o1.ref, winner, 'new'), true); // نفس المبيعة تاني (انقطاع) = ما تتكررش
    await rejects(linkTx(s1, users.s1, o1.ref, 'sLate001', 'new'), 'طلب مقفول من قبل');
    step('إعادة نفس المبيعة = ما تتكررش / طلب مقفول = مرفوض');

    // عادية بدون رقم طلب: زي قبل
    const plain = saleData(users.s1, ''); delete plain.orderRef;
    await s1.collection('transactions').doc('sPlain01').set(plain);
    step('مبيعة عادية بدون رقم طلب = تمشي زي قبل');

    // المدير: الحالة
    await rejects(ad.collection('orders').doc(o1.ref).update({ status: 'new', updatedAt: FV.serverTimestamp(), updatedBy: users.admin }), 'طلب مربوط يرجع جديد');
    await ad.collection('orders').doc(o2.ref).update({ status: 'paid', updatedAt: FV.serverTimestamp(), updatedBy: users.admin, adminNote: 'وصل سداد' });
    await rejects(ad.collection('orders').doc(o2.ref).update({ status: 'paid', priceNum: 1, updatedAt: FV.serverTimestamp(), updatedBy: users.admin }), 'المدير يبدل السعر');
    await rejects(ad.collection('orders').doc(o2.ref).update({ status: 'paid', updatedAt: FV.serverTimestamp(), updatedBy: 'someone' }), 'باسم غيره');
    await rejects(s1.collection('orders').doc(o2.ref).update({ status: 'cancelled', updatedAt: FV.serverTimestamp(), updatedBy: users.s1 }), 'المندوب يلغي');
    assert.equal((await ad.collection('orders').doc(o2.ref).get()).data().status, 'paid');
    step('المدير يبدل الحالة والملاحظة بس، وطلب مربوط يبقى «تم»');

    // مدفوع → مبيعة → حذف المبيعة → يرجع «مدفوع»
    await linkTx(s1, users.s1, o2.ref, 'sPaid001', 'paid');
    const delData = (await adb.doc('transactions/sPaid001').get()).data();
    await adb.doc('transactions/sPaid001').delete();
    const delEvt = (data, id, time) => ({ data: { data: () => data }, params: { transactionId: id }, time: time || new Date().toISOString() });
    await F.orderUnlinkOnSaleDelete.run(delEvt(delData, 'sPaid001', new Date(Date.now() - 2 * 86400000).toISOString())); // حدث قديم: يوقف
    assert.equal((await adb.doc('orders/' + o2.ref).get()).data().status, 'done');
    await F.orderUnlinkOnSaleDelete.run(delEvt(delData, 'sPaid001'));
    const back = (await adb.doc('orders/' + o2.ref).get()).data();
    assert.equal(back.status, 'paid'); assert.equal(back.saleId, undefined);
    await linkTx(s2, users.s2, o2.ref, 'sPaid002', 'paid');
    // المبيعة رجعت بنفس المعرّف قبل ما يشتغل الحدث (إعادة محاولة متأخرة): ما يفكّش الربط
    await F.orderUnlinkOnSaleDelete.run(delEvt(Object.assign({}, delData), 'sPaid002'));
    assert.equal((await adb.doc('orders/' + o2.ref).get()).data().saleId, 'sPaid002');
    step('حذف المبيعة يرجّع الطلب «مدفوع» ويتربط من جديد (حدث قديم أو مبيعة موجودة = ما يفكّش)');

    // إصلاح المدير: ربط مبيعة قديمة بلا رقم
    await adb.doc('order_usage/' + users.cust).set({ uid: users.cust, lastAt: 0 });
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '12 شهر (سنة)', method: 'onepay', key: key(7), shownPrice: 140 });
    const o3 = r.data.order;
    await adb.doc('transactions/sOldApp1').set({ type: 'sale', staffId: users.s2, product: 'سيرفر اكس (X)', duration: '12 شهر', price: 140, method: 'تحويلات مصرفية' });
    r = await call(F.adminLinkOrderSale, users.s1, { ref: o3.ref, saleId: 'sOldApp1' });
    assert.equal(r.code, 'permission-denied');
    r = await call(F.adminLinkOrderSale, users.admin, { ref: o3.ref, saleId: 'sOldApp1' });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await adb.doc('transactions/sOldApp1').get()).data().orderRef, o3.ref);
    assert.equal((await adb.doc('transactions/sOldApp1').get()).data().orderPlanKey, '12m');
    r = await call(F.adminLinkOrderSale, users.admin, { ref: o3.ref, saleId: 'sPlain01' });
    assert.equal(r.msg, 'order-used');
    step('ربط يدوي للمدير (مبيعة من نسخة قديمة)');

    await adb.doc('order_usage/' + users.cust).set({ uid: users.cust, lastAt: 0 });
    const o4 = (await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'lypay', key: key(8), shownPrice: 50 })).data.order;
    await adb.doc('transactions/sCodeOld').set({ type: 'sale', staffId: users.s2, product: 'سيرفر اكس (X)', duration: '3 أشهر', price: 50, companyCode: 'ASUM1' });
    r = await call(F.adminLinkOrderSale, users.admin, { ref: o4.ref, saleId: 'sCodeOld' });
    assert.equal(r.msg, 'code-sale');
    await adb.doc('transactions/sDiff001').set({ type: 'sale', staffId: users.s2, product: 'منتج ثاني', duration: 'شهر', price: 20 });
    r = await call(F.adminLinkOrderSale, users.admin, { ref: o4.ref, saleId: 'sDiff001' });
    assert.equal(r.msg, 'mismatch');
    assert.equal((await adb.doc('orders/' + o4.ref).get()).data().status, 'new');
    r = await call(F.adminLinkOrderSale, users.admin, { ref: o4.ref, saleId: 'sDiff001', force: true });
    assert.ok(r.ok, JSON.stringify(r));
    step('ربط المدير: كود شركة مرفوض، منتج مختلف يحتاج تأكيد صريح');

    // أسعار الطرق: عامة للقراءة، المدير بس يكتب
    assert.ok((await cu.collection('product_pricing').doc('x').get()).exists);
    await rejects(s1.collection('product_pricing').doc('x').set({ deltas: {} }), 'المندوب يكتب الأسعار');
    await ad.collection('product_pricing').doc('x').set({ deltas: { '3m': { sadad: 5 } }, updatedAt: FV.serverTimestamp(), updatedBy: users.admin });
    await rejects(cu.collection('wa_outbox').get(), 'الزبون يقرا الصندوق');
    step('أسعار الطرق: قراءة عامة، كتابة للمدير');

    // حذف حساب زبون: كل طلباته (301) بدون بياناته، والتنبيه المعلّق ينطفي ونصه يتمسح
    const many = adb.batch();
    for (let i = 0; i < 301; i++) {
        const id = 'MZ-G' + String(i).padStart(5, '0');
        many.set(adb.doc('orders/' + id), { ref: id, uid: users.gone, customer: { name: 'زبون محذوف', phone: '0915555555', city: 'سبها' }, status: 'new' });
    }
    await many.commit();
    await adb.doc('wa_outbox/MZ-G00300').set({ text: 'فيه الاسم والرقم', status: 'failed', tries: 1, createdAt: Date.now(), nextAttemptAt: 0, leaseUntil: 0 });
    await adb.doc('wa_outbox/MZ-G00001').set({ text: 'فيه الاسم والرقم', status: 'sent', tries: 1, createdAt: Date.now(), leaseUntil: 0 });
    assert.equal(await O.anonymizeCustomerOrders(users.gone), 301);
    const left = (await adb.collection('orders').where('uid', '==', users.gone).get()).docs.filter((d) => d.data().customer.phone);
    assert.equal(left.length, 0);
    const ob = (await adb.doc('wa_outbox/MZ-G00300').get()).data();
    assert.equal(ob.text, ''); assert.equal(ob.status, 'expired'); assert.equal(ob.nextAttemptAt, undefined);
    assert.equal((await adb.doc('wa_outbox/MZ-G00001').get()).data().status, 'sent');
    assert.equal(await T.deliver(adb.doc('wa_outbox/MZ-G00300')), false);
    assert.equal(await O.anonymizeCustomerOrders(users.gone), 0);    // مرة ثانية: ما فيش شي
    step('حذف حساب: 301 طلب بدون بيانات + تنبيه معلّق ينطفي ونصه يتمسح');

    // صندوق: رسالة بدون نص (اتمسحت) ما تنبعتش
    const before = sent.length;
    await adb.doc('wa_outbox/empty01').set({ text: '', status: 'pending', tries: 0, createdAt: Date.now(), nextAttemptAt: 0, leaseUntil: 0 });
    assert.equal(await T.deliver(adb.doc('wa_outbox/empty01')), false);
    assert.equal(sent.length, before); assert.equal((await adb.doc('wa_outbox/empty01').get()).data().status, 'expired');
    // الحساب انحذف أثناء إرسال فاشل: ما يرجعش للطابور
    await adb.doc('wa_outbox/race01').set({ text: 'فيه بيانات', status: 'pending', tries: 0, createdAt: Date.now(), nextAttemptAt: 0, leaseUntil: 0 });
    failSends = 1; sendDelay = 400;
    const dp = T.deliver(adb.doc('wa_outbox/race01'));
    await new Promise((r) => setTimeout(r, 150));
    await adb.doc('wa_outbox/race01').update({ text: '', customerDeleted: true, status: 'expired', nextAttemptAt: FieldValue.delete() });
    await dp; sendDelay = 0;
    const rc = (await adb.doc('wa_outbox/race01').get()).data();
    assert.equal(rc.status, 'expired'); assert.equal(rc.nextAttemptAt, undefined);
    // المجدول: يبعت المتأخر (عدة مع بعض)
    for (let i = 0; i < 7; i++) await adb.doc('wa_outbox/late' + i).set({ text: 'ت' + i, status: 'failed', tries: 1, createdAt: Date.now() - 5 * 60000, nextAttemptAt: 1, leaseUntil: 0 });
    await F.orderAlertRetry.run({});
    for (let i = 0; i < 7; i++) assert.equal((await adb.doc('wa_outbox/late' + i).get()).data().status, 'sent');
    step('رسالة نصها ممسوح ما تنبعتش، والمجدول يبعت المتأخر');

    // قراءة السعر: «,500» و«LYD,500» ملتبسة
    assert.equal(T.planPriceNumber(',500'), null); assert.equal(T.planPriceNumber('LYD,500'), null);
    assert.equal(T.planPriceNumber('1,250 د.ل'), 1250);
    step('قراءة السعر: فاصل آلاف صحيح بس');

    console.log('✅ ' + passed.length + '/' + passed.length);
    passed.forEach((p, i) => console.log('  ' + (i + 1) + '. ' + p));
    process.exit(0);
})().catch((e) => { console.error('❌ بعد ' + passed.length + ' خطوة:', e); process.exit(1); });
