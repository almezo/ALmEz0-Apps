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
    for (const [k, email] of [['admin', 'admin@t.com'], ['s1', 's1@t.com'], ['s2', 's2@t.com'], ['s3', 's3@t.com'], ['cust', '0912345678@almezo-servers.com'], ['bad', '0923333333@almezo-servers.com'], ['gone', '0915555555@almezo-servers.com'], ['uc', '0917777777@almezo-servers.com']]) {
        users[k] = (await auth.createUser({ email, password: 'secret123' })).uid;
    }
    await adb.doc('admins/' + users.admin).set({ at: 1 });
    await adb.doc('customers/' + users.s1).set({ role: 'staff', firstName: 'سالم', phone: '0911111111' });
    await adb.doc('customers/' + users.s2).set({ role: 'staff', firstName: 'علي', phone: '0922222222' });
    await adb.doc('customers/' + users.s3).set({ role: 'staff', firstName: 'موقوف', phone: '0933333333' });
    await adb.doc('customers/' + users.cust).set({ firstName: 'محمد', lastName: 'الليبي', phone: '0912345678', city: 'طرابلس' });
    await adb.doc('customers/' + users.uc).set({ firstName: 'دولار', lastName: 'تجربة', phone: '0917777777', city: 'مصراتة' });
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

    // حالة المنتج التي يختارها المدير من الاستوديو: لا طلب جديد لمنتج متوقف، ويعود البيع عند إرجاعه «متوفر»
    for (const [state, msg] of [['out', 'product-out'], ['off', 'product-off'], ['hide', 'product-off']]) {
        await adb.doc('products/x').update({ state });
        r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(90), shownPrice: 50 });
        assert.equal(r.code, 'failed-precondition'); assert.equal(r.msg, msg);
    }
    await adb.doc('products/x').update({ state: FieldValue.delete() });
    assert.equal((await adb.collection('orders').get()).size, 0);
    step('منتج «انتهت الكمية» أو «غير متوفر» أو مخفي = لا طلب جديد');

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

    // صفحة جديدة (box) وصندوق الدفع مطفي: كما كان (تنبيه فوري، بلا مهلة)
    const gap = () => adb.doc('order_usage/' + users.uc).set({ uid: users.uc, lastAt: 0 });
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(50), shownPrice: 50, box: 1 });
    assert.ok(r.ok && r.data.order.payBy === 0, JSON.stringify(r));
    assert.ok((await adb.doc('wa_outbox/' + r.data.order.ref).get()).exists);
    // صندوق الدفع مفعّل: صفحة قديمة بلا مهلة وتنبيهها فوري، والجديدة 5 دقائق بلا تنبيه حتى يبدأ الدفع
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: true });
    await gap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(51), shownPrice: 50 });
    assert.ok(r.ok && r.data.order.payBy === 0); assert.ok((await adb.doc('wa_outbox/' + r.data.order.ref).get()).exists);
    await gap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(52), shownPrice: 50, box: 1 });
    assert.ok(r.ok, JSON.stringify(r));
    const oT = r.data.order;
    assert.ok(oT.payBy > Date.now() + 4.8 * 60000 && oT.payBy <= Date.now() + 5 * 60000);
    assert.ok(!(await adb.doc('wa_outbox/' + oT.ref).get()).exists, 'لا تنبيه لطلب لم يُدفع بعد');
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(52), shownPrice: 50, box: 1 });
    assert.ok(r.data.repeated && r.data.order.ref === oT.ref && r.data.order.payBy === oT.payBy, 'نفس المفتاح داخل المهلة = نفس الطلب');
    r = await call(F.myOrders, users.uc, {});
    assert.equal(r.data.orders.find((x) => x.ref === oT.ref).payBy, oT.payBy); assert.ok(Math.abs(r.data.now - Date.now()) < 5000);
    // انتهت مهلته: يختفي من سلته فوراً (قبل أن يمسحه المراقب)، ونفس المفتاح يسجّل طلباً جديداً
    await adb.doc('orders/' + oT.ref).update({ payBy: Date.now() - 1 });
    r = await call(F.myOrders, users.uc, {});
    assert.ok(!r.data.orders.some((x) => x.ref === oT.ref));
    await gap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'sadad', key: key(52), shownPrice: 50, box: 1 });
    assert.ok(r.ok && !r.data.repeated && r.data.order.ref !== oT.ref, JSON.stringify(r));
    for (const d of (await adb.collection('orders').where('uid', '==', users.uc).get()).docs) { await d.ref.delete(); await adb.doc('wa_outbox/' + d.id).delete(); }
    await adb.doc('systemSettings/orders').set({ enabled: true });
    await gap();
    step('مهلة الدفع: للصفحة الجديدة وصندوق الدفع مفعّل فقط، بلا تنبيه وقت الطلب، وتختفي عند انتهائها');

    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'lypay', key: key(1), shownPrice: 50 });
    assert.equal(r.msg, 'key-reuse');
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'lypay', key: key(2), shownPrice: 50 });
    assert.equal(r.code, 'resource-exhausted'); assert.equal(r.msg, 'too-fast');
    step('مفتاح لعملية ثانية مرفوض / طلب جديد قبل 15 ثانية مرفوض');

    await adb.doc('order_usage/' + users.cust).set({ uid: users.cust, lastAt: 0 });
    await adb.doc('product_pricing/x').set({ deltas: { '3m': { sadad: 5, lypay: -2.5, usdt: -40 } } });
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'lypay', key: key(3), shownPrice: 50 });
    assert.ok(r.ok && r.data.priceChanged && r.data.priceNum === 47.5, JSON.stringify(r));
    r = await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'lypay', key: key(3), shownPrice: 47.5 });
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

    // ---------------------------------------------------------------- USDT بالدولار (طلب المالك 2026-12-25)
    const usdGap = () => adb.doc('order_usage/' + users.uc).set({ uid: users.uc, lastAt: 0 });
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(31), shownPrice: 50 });
    assert.ok(r.ok && r.data.priceChanged && r.data.priceNum === 5 && r.data.currency === 'USD', JSON.stringify(r));   // فرق الدينار (−40) لا يمس USDT
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(31), shownPrice: 5 });
    assert.ok(r.ok && r.data.order.priceNum === 5 && r.data.order.currency === 'USD' && r.data.order.priceText === '5 $', JSON.stringify(r));
    const oUsd = r.data.order;
    const usdAlert = (await adb.doc('wa_outbox/' + oUsd.ref).get()).data().text;
    assert.ok(usdAlert.includes('💵 السعر: 5 $') && !usdAlert.includes('د.ل'), usdAlert);
    assert.equal((await adb.doc('orders/' + oUsd.ref).get()).data().currency, 'USD');
    await usdGap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '12 شهر (سنة)', method: 'usdt', key: key(32), shownPrice: 15 });
    assert.ok(r.ok && r.data.order.priceNum === 15, JSON.stringify(r));
    const oUsd12 = r.data.order;
    await usdGap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: 'تجربة خاصة', method: 'usdt', key: key(33), shownPrice: null });
    assert.equal(r.msg, 'no-usd');
    r = await call(F.createOrder, users.uc, { productId: 'vip1', duration: 'شهر واحد', method: 'usdt', key: key(34), shownPrice: null });
    assert.equal(r.msg, 'no-usd');                                       // VIP1 شهر: ليس في جدول المالك
    // جدول المالك المحفوظ: سعر القسم + استثناء منتج (0 = غير متاح)
    await adb.doc('usd_pricing/current').set({ groups: { iptv_3m: 7, vip1_1m: 9 }, products: { x: { '12m': 0 } } });
    await usdGap();
    r = await call(F.createOrder, users.uc, { productId: 'vip1', duration: 'شهر واحد', method: 'usdt', key: key(35), shownPrice: 9 });
    assert.ok(r.ok && r.data.order.priceNum === 9, JSON.stringify(r));
    await usdGap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '12 شهر (سنة)', method: 'usdt', key: key(36), shownPrice: 15 });
    assert.equal(r.msg, 'no-usd');
    await usdGap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(37), shownPrice: 5 });
    assert.ok(r.ok && r.data.priceChanged && r.data.priceNum === 7, JSON.stringify(r));
    await adb.doc('usd_pricing/current').delete();
    // تخفيض بالنسبة من الاستوديو (سعر الدينار تغيّر): سعر الدولار ثابت
    await adb.doc('products/x').update({ plans: [{ duration: '3 أشهر', price: '40 د.ل', originalPrice: '50 د.ل', offerId: 'of1', offerEnd: Date.now() + 86400000 }, { duration: '12 شهر (سنة)', price: '140 د.ل' }, { duration: 'تجربة خاصة', price: 'حسب الاتفاق' }] });
    await usdGap();
    r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: 'usdt', key: key(38), shownPrice: 5 });
    assert.ok(r.ok && r.data.order.priceNum === 5, JSON.stringify(r));
    await adb.doc('products/x').update({ plans: [{ duration: '3 أشهر', price: '50 د.ل' }, { duration: '12 شهر (سنة)', price: '140 د.ل' }, { duration: 'تجربة خاصة', price: 'حسب الاتفاق' }] });
    // تخفيض وأشهر مجانية من عرضين على باقة واحدة (طلب المالك 2026-12-25): الطلب يأخذ السعر المخفض ومعه الأشهر، وما انتهى
    // وقته لا يُحسب ولو لم يفحصه الخادم بعد
    const later = Date.now() + 86400000, past = Date.now() - 1000;
    let mixKey = 41;
    for (const [cutEnd, giftEnd, method, price, months] of [[later, later + 5000, 'cards', 40, 2], [later, later, 'usdt', 5, 2], [past, later, 'cards', 50, 2], [later, past, 'cards', 40, 0]]) {
        await adb.doc('products/x').update({ plans: [{ duration: '3 أشهر', price: '40 د.ل', originalPrice: '50 د.ل', offerId: 'of1', offerEnd: cutEnd, bonusMonths: 2, bonusId: 'of2', bonusEnd: giftEnd }, { duration: '12 شهر (سنة)', price: '140 د.ل' }, { duration: 'تجربة خاصة', price: 'حسب الاتفاق' }] });
        await usdGap();
        r = await call(F.createOrder, users.uc, { productId: 'x', duration: '3 أشهر', method: method, key: key(mixKey++), shownPrice: price });
        assert.ok(r.ok && r.data.order && r.data.order.priceNum === price && (r.data.order.bonusMonths || 0) === months, JSON.stringify([method, price, months, r]));
        assert.equal((await adb.doc('orders/' + r.data.order.ref).get()).data().bonusMonths || 0, months);
        const seen = await call(F.lookupOrderByRef, users.admin, { ref: r.data.order.ref }); // المندوب والمدير يريان الأشهر المجانية
        assert.ok(seen.ok && seen.data.bonusMonths === months, JSON.stringify(seen));
    }
    await adb.doc('products/x').update({ plans: [{ duration: '3 أشهر', price: '50 د.ل' }, { duration: '12 شهر (سنة)', price: '140 د.ل' }, { duration: 'تجربة خاصة', price: 'حسب الاتفاق' }] });
    step('تخفيض وأشهر مجانية معًا: السعر والأشهر في الطلب، وكل جزء ينتهي في وقته');
    // صناديق التنبيه لطلبات الدولار: ما تدخلش في عدّ الإرسال تحت
    for (const d of (await adb.collection('orders').where('uid', '==', users.uc).get()).docs) await adb.doc('wa_outbox/' + d.id).delete();
    step('USDT بالدولار: جدول المالك (افتراضي/محفوظ/استثناء 0)، غير متاح = no-usd، التخفيض بالنسبة لا يغيّره، والتنبيه بـ $');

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

    const lk = await call(F.lookupOrderByRef, users.s1, { ref: oUsd.ref });
    assert.ok(lk.ok && lk.data.currency === 'USD' && lk.data.priceNum === 5, JSON.stringify(lk));
    await rejects(linkTx(s1, users.s1, oUsd.ref, 'sUsdLyd1', 'new', { price: 5, method: 'سداد' }), 'طلب دولار بمبيعة دينار');
    await linkTx(s1, users.s1, oUsd.ref, 'sUsdOk01', 'new', { price: 5, method: 'USDT' });
    assert.equal((await adb.doc('orders/' + oUsd.ref).get()).data().saleId, 'sUsdOk01');
    await linkTx(s1, users.s1, oUsd12.ref, 'sUsdOk02', 'new', { price: 15, method: 'USDT', duration: '12 شهر', orderPlanKey: '12m' });
    await adb.doc('inventory/X').update({ count: FieldValue.increment(2) });   // المخزن يرجع كما كان للخطوات التالية
    step('طلب USDT: البحث يرجّع الدولار، ومبيعته بطريقة USDT فقط');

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

    // منع البيع خارج الخدمة (pay_config/current.saleNeedsDuty): المناوب يبيع، غيره يُرفض، المشرف والمدير مستثنيان
    await adb.doc('pay_config/current').set({ saleNeedsDuty: true, supervisorUid: '' });
    await adb.doc('duty/current').set({ uid: '', name: '' });
    await rejects(s1.collection('transactions').doc('sDuty001').set(plain), 'مبيعة ولا أحد في الخدمة');
    await adb.doc('duty/current').set({ uid: users.s2, name: 'ب' });
    await rejects(s1.collection('transactions').doc('sDuty002').set(plain), 'مبيعة ومندوب آخر في الخدمة');
    await adb.doc('duty/current').set({ uid: users.s1, name: 'أ' });
    await s1.collection('transactions').doc('sDuty003').set(plain);
    // أكثر من مندوب في الخدمة معاً (duty/current.on): كلهم يبيعون، ومن ليس بينهم يُرفض
    const onDoc = (...ids) => ({ uid: ids[0] || '', name: '', on: Object.fromEntries(ids.map((x, i) => [x, { name: 'م', since: i + 1, logId: '' }])) });
    await adb.doc('duty/current').set(onDoc(users.s2, users.s1));
    await s1.collection('transactions').doc('sDuty011').set(plain);
    await s2.collection('transactions').doc('sDuty012').set(Object.assign({}, plain, { staffId: users.s2 }));
    await adb.doc('duty/current').set(onDoc(users.s2));
    await rejects(s1.collection('transactions').doc('sDuty013').set(plain), 'خرج من الخدمة وزميله باقٍ');
    await adb.doc('duty/current').set(onDoc());
    await rejects(s2.collection('transactions').doc('sDuty014').set(Object.assign({}, plain, { staffId: users.s2 })), 'خرج الجميع');
    await adb.doc('pay_config/current').set({ saleNeedsDuty: true, supervisorUid: users.s2 });
    await s2.collection('transactions').doc('sDuty004').set(Object.assign({}, plain, { staffId: users.s2 }));
    await adb.doc('duty/current').delete();
    await ad.collection('transactions').doc('sDuty005').set(Object.assign({}, plain, { staffId: users.admin }));
    await rejects(s1.collection('transactions').doc('sDuty006').set(plain), 'مبيعة بلا مستند مناوبة');
    // مستلم USDT (إبراهيم): مبيعات USDT له في أي وقت، وغيرها يبقى ممنوعاً خارج الخدمة
    await adb.doc('pay_config/current').set({ saleNeedsDuty: true, supervisorUid: '', usdtUid: users.s1 });
    await s1.collection('transactions').doc('sDuty008').set(Object.assign({}, plain, { method: 'USDT', price: 5 }));
    await rejects(s1.collection('transactions').doc('sDuty009').set(plain), 'مستلم USDT يبيع بطريقة أخرى خارج الخدمة');
    await rejects(s2.collection('transactions').doc('sDuty010').set(Object.assign({}, plain, { staffId: users.s2, method: 'USDT', price: 5 })), 'غير مستلم USDT');
    await adb.doc('pay_config/current').set({ saleNeedsDuty: false, supervisorUid: '' });
    await s1.collection('transactions').doc('sDuty007').set(plain);
    await adb.doc('pay_config/current').delete();
    for (const id of ['sDuty003', 'sDuty004', 'sDuty005', 'sDuty007', 'sDuty008', 'sDuty011', 'sDuty012']) await adb.doc('transactions/' + id).delete();
    step('منع البيع خارج الخدمة: من في الخدمة فقط (واحد أو أكثر معاً)، والمشرف والمدير مستثنيان، ومستلم USDT في مبيعات USDT، والمفتاح المطفأ لا يمنع');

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
    const o4 = (await call(F.createOrder, users.cust, { productId: 'x', duration: '3 أشهر', method: 'onepay', key: key(8), shownPrice: 50 })).data.order;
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

    // أسعار الطرق: عامة للقراءة، والكتابة للمالك فقط (قاعدة 2026-12-22: isStudioOwner؛ مدير آخر يُرفض)
    assert.ok((await cu.collection('product_pricing').doc('x').get()).exists);
    await rejects(s1.collection('product_pricing').doc('x').set({ deltas: {} }), 'المندوب يكتب الأسعار');
    await rejects(ad.collection('product_pricing').doc('x').set({ deltas: { '3m': { sadad: 5 } }, updatedAt: FV.serverTimestamp(), updatedBy: users.admin }), 'مدير غير المالك يكتب الأسعار');
    await rejects(cu.collection('wa_outbox').get(), 'الزبون يقرا الصندوق');
    step('أسعار الطرق: قراءة عامة، والكتابة للمالك فقط');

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
