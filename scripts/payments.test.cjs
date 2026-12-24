'use strict';
// الدفع اليدوي والمناوبات (functions/payments.js + firestore.rules): المحاكي المحلي فقط (Firestore + Auth).
//   npx firebase emulators:exec --project demo-pay --only firestore,auth "node scripts/payments.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp } = req('firebase-admin/app');
const { getFirestore } = req('firebase-admin/firestore');
const { getAuth } = req('firebase-admin/auth');

const PROJECT = 'demo-pay';
initializeApp({ projectId: PROJECT });
const adb = getFirestore();
const quiet = { info() { }, warn() { }, error() { } };
let NOW = 0;
const notes = [];
const P = require('../functions/payments')({
    AI_ADMIN_UID: 'OWNER_UID', logger: quiet, now: () => NOW,
    notifyOverride: async (uid, title, message, kind) => { notes.push({ uid, title, message, kind }); }
});
const O = require('../functions/orders')({ AI_ADMIN_UID: 'OWNER_UID', logger: quiet, CALLMEBOT_KEY: { value: () => 'k' }, sendOverride: async () => { } });
const F = P.functions, T = P._test;

const firebase = require('firebase/app'); require('firebase/auth'); require('firebase/firestore');
const [fsHost, fsPort] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
async function clientAs(email) {
    const app = firebase.initializeApp({ apiKey: 'demo', projectId: PROJECT, authDomain: 'x' }, email);
    app.auth().useEmulator('http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST);
    app.firestore().useEmulator(fsHost, Number(fsPort));
    await app.auth().signInWithEmailAndPassword(email, 'secret123');
    return app.firestore();
}
async function call(fn, uid, data) {
    try { return { ok: true, data: await fn.run({ data, auth: uid ? { uid, token: {} } : null, rawRequest: {} }) }; }
    catch (e) { return { ok: false, code: e.code, msg: e.message, details: e.details }; }
}
const rejects = async (p, label) => { let ok = false; try { await p; } catch (e) { ok = true; } assert.ok(ok, label + ' كان لازم يترفض'); };
// وقت ليبيا → ms (يوم ثابت)
const L = (h, m, dayOffset) => Date.UTC(2026, 11, 26 + (dayOffset || 0), h, m || 0) - 2 * 3600 * 1000;
async function syncFeed(ref) {
    const snap = await adb.doc('orders/' + ref).get();
    await F.payFeedSync.run({ data: { after: snap }, params: { ref } });
}
const notesFor = (uid) => notes.filter((n) => n.uid === uid);
const passed = [];
const step = (n) => { passed.push(n); };

(async () => {
    // ---------------------------------------------------------------- أدوات خالصة
    assert.ok(T.inRange(T.hm('23:30'), T.hm('09:00'), T.hm('02:00')));
    assert.ok(T.inRange(T.hm('01:59'), T.hm('09:00'), T.hm('02:00')));
    assert.ok(!T.inRange(T.hm('02:00'), T.hm('09:00'), T.hm('02:00')));
    assert.ok(!T.inRange(T.hm('05:00'), T.hm('09:00'), T.hm('02:00')));
    assert.ok(T.inRange(T.hm('10:00'), T.hm('09:00'), T.hm('15:00')));
    assert.equal(T.libyaMinutes(L(14, 30)), 14 * 60 + 30);
    assert.equal(T.libyanMobile('٠٩١٢٣٤٥٦٧٨'), '0912345678');
    assert.equal(T.libyanMobile('+218 91 234 5678'), '0912345678');
    assert.equal(T.libyanMobile('0812345678'), '');
    assert.equal(T.pickNumber(['a', 'b'], {}, 0, 1), 'a');
    assert.equal(T.pickNumber(['a', 'b'], {}, 1, 1), 'b');
    assert.equal(T.pickNumber(['a', 'b'], { a: 5 }, 0, 1), 'b');
    assert.equal(T.pickNumber(['a'], { a: 5 }, 0, 1), null);
    assert.throws(() => T.normalizeConfig({ hours: { start: '09:00', end: '09:00' } }));
    assert.throws(() => T.normalizeConfig({ hours: { start: '09:00', end: '02:00' }, supervisorUid: 'zzzzzzzz', staff: [] }));
    step('أدوات الوقت والأرقام');

    // ---------------------------------------------------------------- إعداد
    const auth = getAuth();
    const U = {};
    for (const [k, email] of [['admin', 'admin@t.com'], ['islam', 'islam@t.com'], ['ayoub', 'ayoub@t.com'], ['osama', 'osama@t.com'], ['ibr', 'ibr@t.com'],
        ['cust', '0912345678@almezo-servers.com'], ['cust2', '0915555555@almezo-servers.com']]) {
        U[k] = (await auth.createUser({ email, password: 'secret123' })).uid;
    }
    await adb.doc('admins/' + U.admin).set({ at: 1 });
    for (const [k, n] of [['islam', 'إسلام'], ['ayoub', 'أيوب'], ['osama', 'أسامة'], ['ibr', 'ابراهيم']]) {
        await adb.doc('customers/' + U[k]).set({ role: 'staff', firstName: n, phone: '0910000000' });
    }
    await adb.doc('customers/' + U.cust).set({ firstName: 'محمد', lastName: 'الليبي', phone: '0912345678', city: 'طرابلس' });
    await adb.doc('customers/' + U.cust2).set({ firstName: 'علي', lastName: 'س', phone: '0915555555', city: 'مصراتة' });
    await adb.doc('products/x').set({ category: 'iptv', name: 'سيرفر اكس', plans: [{ duration: '3 أشهر', price: '50 د.ل' }], sortOrder: 1 });
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: true });

    const cfg = {
        hours: { start: '09:00', end: '02:00' },
        supervisorUid: U.ibr,
        staff: [
            { uid: U.islam, name: 'إسلام', libyana: ['0911111111', '0911111112'], madar: ['0921111111'] },
            { uid: U.ayoub, name: 'أيوب', libyana: ['0912222222'], madar: [] },
            { uid: U.osama, name: 'أسامة', libyana: ['0913333333'], madar: ['0923333333'] },
            { uid: U.ibr, name: 'ابراهيم', libyana: ['0914444444'], madar: ['0924444444'] }
        ],
        manager: { sadad: '0919999999', onepay: '0919999999', lypay: '0919999999', usdt: 'binance-user-1' },
        shifts: [{ start: '09:00', end: '15:00', uids: [U.islam, U.ayoub] }, { start: '15:00', end: '21:00', uids: [U.islam, U.ayoub] }, { start: '21:00', end: '02:00', uids: [U.osama] }]
    };
    NOW = L(10, 0);
    let r = await call(F.payConfigSave, U.islam, { config: cfg });
    assert.equal(r.code, 'permission-denied');
    r = await call(F.payConfigSave, U.admin, { config: cfg });
    assert.equal(r.code, 'permission-denied', 'مدير غير المالك ما يبدّلش أرقام الدفع');
    r = await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { staff: cfg.staff.concat([{ uid: U.cust, name: 'زبون', libyana: [] }]) }) });
    assert.equal(r.code, 'invalid-argument');
    r = await call(F.payConfigSave, 'OWNER_UID', { config: cfg });
    assert.ok(r.ok, JSON.stringify(r));
    step('إعدادات الأرقام: المالك فقط، وكل اسم لازم يكون مندوب');

    // ---------------------------------------------------------------- الرقم السري
    assert.equal((await call(F.adminSetStaffPin, U.admin, { uid: U.islam, pin: '1234' })).code, 'permission-denied');
    for (const k of ['islam', 'ayoub', 'osama', 'ibr']) assert.ok((await call(F.adminSetStaffPin, 'OWNER_UID', { uid: U[k], pin: k === 'islam' ? '1234' : '4321' })).ok);
    r = await call(F.adminSetStaffPin, U.islam, { uid: U.islam, pin: '0000' });
    assert.equal(r.code, 'permission-denied');
    let pinsState = (await adb.doc('pay_config/pins').get()).data() || {};
    assert.ok(pinsState[U.islam] > 0 && !JSON.stringify(pinsState).includes('1234'), 'اللوحة تعرف مين عنده رقم سري بدون الرقم');
    assert.ok((await call(F.adminSetStaffPin, 'OWNER_UID', { uid: U.cust, pin: '1111' })).code === 'failed-precondition');
    assert.ok((await call(F.adminSetStaffPin, 'OWNER_UID', { uid: U.ayoub, clear: true })).ok);
    assert.ok(!(await adb.doc('staff_pins/' + U.ayoub).get()).exists);
    assert.ok(!((await adb.doc('pay_config/pins').get()).data() || {})[U.ayoub], 'مسح الرقم يبان في اللوحة');
    assert.equal((await call(F.staffDuty, U.ayoub, { action: 'status' })).data.hasPin, false);
    assert.ok((await call(F.adminSetStaffPin, 'OWNER_UID', { uid: U.ayoub, pin: '4321' })).ok);
    const pinDoc = (await adb.doc('staff_pins/' + U.islam).get()).data();
    assert.ok(pinDoc.hash && pinDoc.hash !== '1234' && !JSON.stringify(pinDoc).includes('1234'));
    r = await call(F.staffDuty, U.islam, { action: 'start', pin: '9999' });
    assert.equal(r.msg, 'wrong-pin'); assert.equal(r.details.left, 4);
    for (let i = 0; i < 3; i++) await call(F.staffDuty, U.islam, { action: 'start', pin: '9999' });
    r = await call(F.staffDuty, U.islam, { action: 'start', pin: '9999' });
    assert.equal(r.msg, 'locked');
    assert.ok(notesFor('OWNER_UID').some((n) => n.title.includes('السري')));
    r = await call(F.staffDuty, U.islam, { action: 'start', pin: '1234' });
    assert.equal(r.msg, 'locked', 'الصحيح أثناء القفل يترفض');
    NOW = L(10, 20);
    r = await call(F.staffDuty, U.islam, { action: 'start', pin: '1234' });
    assert.ok(r.ok, JSON.stringify(r));
    step('الرقم السري: مشفّر، 5 أخطاء = قفل 15 د + تنبيه المدير');

    r = await call(F.staffChangePin, U.islam, { oldPin: '0000', newPin: '5555' });
    assert.equal(r.msg, 'wrong-pin');
    r = await call(F.staffChangePin, U.islam, { oldPin: '1234', newPin: '5555' });
    assert.ok(r.ok);
    step('المندوب يغيّر رقمه بالرقم القديم');

    // ---------------------------------------------------------------- الخدمة: استلام وإيقاف
    let duty = (await adb.doc('duty/current').get()).data();
    assert.equal(duty.uid, U.islam);
    NOW = L(15, 0);
    r = await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    assert.ok(r.ok); assert.equal(r.data.prevName, 'إسلام');
    duty = (await adb.doc('duty/current').get()).data();
    assert.equal(duty.uid, U.ayoub);
    const logs = (await adb.collection('duty_log').orderBy('start').get()).docs.map((d) => d.data());
    assert.equal(logs.length, 2);
    assert.equal(logs[0].endReason, 'takeover'); assert.equal(logs[0].takenByName, 'أيوب'); assert.equal(logs[0].end, L(15, 0));
    assert.ok(notesFor(U.islam).some((n) => n.title.includes('استلام')));
    r = await call(F.staffDuty, U.islam, { action: 'stop' });
    assert.equal(r.msg, 'not-on-duty');
    r = await call(F.staffDuty, U.cust, { action: 'start', pin: '1234' });
    assert.equal(r.code, 'permission-denied');
    const st = await call(F.staffDuty, U.ayoub, { action: 'status' });
    assert.equal(st.data.onDuty.name, 'أيوب'); assert.equal(st.data.hasPin, true); assert.equal(st.data.myNumbers.libyana[0].n, '0912222222');
    r = await call(F.staffDuty, U.ayoub, { action: 'stop' });
    assert.ok(r.ok);
    assert.equal((await adb.doc('duty/current').get()).data().uid, '');
    step('الخدمة: الثاني يستلم من الأول (خروج تلقائي + إشعار + سجل)، الإيقاف لصاحبها فقط');

    // ---------------------------------------------------------------- صندوق الدفع
    const key = (n) => ('k' + n).padEnd(20, 'z');
    async function newOrder(uid, method, n) {
        const x = await call(O.functions.createOrder, uid, { productId: 'x', duration: '3 أشهر', method, key: key(n), shownPrice: 50 });
        assert.ok(x.ok, JSON.stringify(x));
        // createOrder يكتب الوقت الحقيقي؛ ساعة الاختبار (NOW) متقدمة، فنوحّدهم
        await adb.doc('orders/' + x.data.order.ref).update({ createdAt: NOW });
        return x.data.order.ref;
    }
    await adb.doc('order_usage/' + U.cust).delete();
    const o1 = await newOrder(U.cust, 'cards', 1);
    notes.length = 0;
    NOW = L(16, 0);
    r = await call(F.orderPayInfo, U.cust, { ref: o1 });
    assert.equal(r.data.available, false); assert.equal(r.data.reason, 'no-staff');
    r = await call(F.orderPayInfo, U.cust, { ref: o1 });
    assert.equal(notesFor(U.ibr).length, 1, 'تنبيه المشرف مرة واحدة');
    assert.equal((await adb.doc('orders/' + o1).get()).data().waiting.open, true);
    r = await call(F.orderPayInfo, U.cust2, { ref: o1 });
    assert.equal(r.code, 'not-found', 'طلب غيري');
    step('بلا مناوب داخل الساعات: «لا يوجد مندوب» + تنبيه المشرف مرة');

    NOW = L(16, 30);
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    assert.ok(notesFor(U.cust).some((n) => n.title.includes('مندوب متاح')));
    assert.equal((await adb.doc('orders/' + o1).get()).data().waiting.open, false);
    r = await call(F.orderPayInfo, U.cust, { ref: o1 });
    assert.equal(r.data.available, true);
    assert.equal(r.data.payTo.libyana, '0911111111'); assert.equal(r.data.payTo.madar, '0921111111'); assert.equal(r.data.payTo.name, 'إسلام');
    assert.equal(r.data.priceNum, 50);
    // الطلب الثاني ياخذ الرقم الثاني (تقليب)، والرقم الموقّف ما يطلعش
    await adb.doc('order_usage/' + U.cust2).delete();
    const o2 = await newOrder(U.cust2, 'cards', 2);
    r = await call(F.orderPayInfo, U.cust2, { ref: o2 });
    assert.equal(r.data.payTo.libyana, '0911111112');
    assert.ok((await call(F.staffNumberOff, U.islam, { number: '0911111111', off: true })).ok);
    r = await call(F.staffNumberOff, U.islam, { number: '0912222222', off: true });
    assert.equal(r.msg, 'bad-number', 'رقم غيره');
    await adb.doc('order_usage/' + U.cust).delete();
    const o3 = await newOrder(U.cust, 'cards', 3);
    r = await call(F.orderPayInfo, U.cust, { ref: o3 });
    assert.equal(r.data.payTo.libyana, '0911111112');
    // نفس الطلب يرجّع نفس الأرقام حتى لو المناوب تبدّل (الفلوس في هاتف من طلع رقمه)
    NOW = L(17, 0);
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    r = await call(F.orderPayInfo, U.cust, { ref: o1 });
    assert.equal(r.data.payTo.name, 'إسلام'); assert.equal(r.data.payTo.libyana, '0911111111');
    step('صندوق الدفع: أرقام المناوب، تقليب، رقم موقّف يتخطى، والطلب يحفظ من طلع رقمه');

    await adb.doc('order_usage/' + U.cust2).delete();
    const oS = await newOrder(U.cust2, 'sadad', 4);
    r = await call(F.orderPayInfo, U.cust2, { ref: oS });
    assert.equal(r.data.payTo.kind, 'manager'); assert.equal(r.data.payTo.number, '0919999999'); assert.equal(r.data.payTo.libyana, null);
    step('سداد = رقم المدير');

    // ---------------------------------------------------------------- «دفعت»
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '123' });
    assert.equal(r.msg, 'bad-sender');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'madarX', kind: 'transfer', sender: '0912345678' });
    assert.equal(r.msg, 'bad-net');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '+218 91-234-5678' });
    assert.ok(r.ok, JSON.stringify(r));
    let od = (await adb.doc('orders/' + o1).get()).data();
    assert.equal(od.pay.state, 'verifying'); assert.equal(od.pay.sender, '0912345678'); assert.equal(od.status, 'new');
    assert.equal(notesFor(U.islam).length, 1, 'صاحب الرقم (إسلام) يتنبه حتى لو مش مناوب');
    assert.equal(notesFor(U.ibr).length, 1, 'والمشرف');
    assert.equal(notesFor(U.ayoub).length, 0);
    assert.ok(!notesFor(U.islam)[0].message.includes('0912345678'), 'رقم المحوّل مخفي في التنبيه');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '0912345678' });
    assert.ok(r.ok, 'ضغطتين = نفس الحالة');
    await syncFeed(o1);
    let feed = (await adb.doc('staff_order_feed/' + o1).get()).data();
    assert.equal(feed.saleMethod, 'ليبيانا'); assert.equal(feed.payTo.uid, U.islam); assert.equal(feed.customerName, 'محمد');
    r = await call(F.orderMarkPaid, U.cust2, { ref: oS, txn: 'TX-7781' });
    assert.ok(r.ok);
    await adb.doc('order_usage/' + U.cust2).delete();
    const oS2 = await newOrder(U.cust2, 'sadad', 5);
    await call(F.orderPayInfo, U.cust2, { ref: oS2 });
    r = await call(F.orderMarkPaid, U.cust2, { ref: oS2, txn: 'TX-7781' });
    assert.equal(r.msg, 'txn-used');
    step('«دفعت»: تحقق من البيانات، تنبيه صاحب الرقم والمشرف، رقم عملية مكرر يترفض');

    // ---------------------------------------------------------------- المندوب: ماسكه / تأكيد / رفض
    r = await call(F.orderStaffAction, U.ayoub, { ref: o1, action: 'claim' });
    assert.ok(r.ok);
    r = await call(F.orderStaffAction, U.islam, { ref: o1, action: 'confirm', how: 'mine' });
    assert.equal(r.code, 'already-exists'); assert.equal(r.details.by, 'أيوب');
    r = await call(F.orderStaffAction, U.cust, { ref: o1, action: 'confirm', how: 'mine' });
    assert.equal(r.code, 'permission-denied');
    notes.length = 0;
    r = await call(F.orderStaffAction, U.ayoub, { ref: o1, action: 'confirm', how: 'owner', viaUid: U.islam });
    assert.ok(r.ok, JSON.stringify(r));
    od = (await adb.doc('orders/' + o1).get()).data();
    assert.equal(od.status, 'paid'); assert.equal(od.pay.state, 'confirmed'); assert.equal(od.pay.confirmViaName, 'إسلام'); assert.ok(!od.pay.claimBy);
    assert.ok(notesFor(U.cust).some((n) => n.title.includes('تم تأكيد')));
    await syncFeed(o1);
    assert.equal((await adb.doc('staff_order_feed/' + o1).get()).data().pay.state, 'confirmed');
    // ماسك قديم يتحرر بعد 15 د (مندوب ثاني يقدر)
    await call(F.orderMarkPaid, U.cust2, { ref: o2, net: 'libyana', kind: 'cards' });
    NOW = L(17, 1);
    await call(F.orderStaffAction, U.ayoub, { ref: o2, action: 'claim' });
    NOW = L(17, 20);
    r = await call(F.orderStaffAction, U.islam, { ref: o2, action: 'reject', reason: 'fake' });
    assert.ok(r.ok, JSON.stringify(r));
    od = (await adb.doc('orders/' + o2).get()).data();
    assert.equal(od.pay.state, 'rejected'); assert.equal(od.status, 'new');
    assert.equal((await adb.doc('pay_flags/' + U.cust2).get()).data().count, 1);
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust2, { ref: o2, net: 'libyana', kind: 'cards' });
    assert.ok(r.ok);
    assert.ok(notesFor(U.ibr)[0].message.includes('غير صحيح سابقاً'), 'تحذير من عميل زوّر قبل');
    r = await call(F.orderStaffAction, U.ayoub, { ref: o2, action: 'confirm', how: 'manager' });
    assert.ok(r.ok);
    assert.ok(notesFor('OWNER_UID').some((n) => n.title.includes('بالاتصال بك')));
    step('المندوب: ماسكه يقفل، أي مندوب يأكد مع «كيف تأكدت»، رفض بسبب، «مزوّر» يعلّم العميل');

    // myOrders يرجّع حالة الدفع للعميل
    r = await call(O.functions.myOrders, U.cust2, {});
    const mine = r.data.orders.find((x) => x.ref === o2);
    assert.equal(mine.payState, 'confirmed'); assert.equal(mine.status, 'paid');
    step('«طلباتي» فيها حالة الدفع');

    // ---------------------------------------------------------------- قواعد الحماية
    const cIslam = await clientAs('islam@t.com');
    const cCust = await clientAs('0912345678@almezo-servers.com');
    const cAdmin = await clientAs('admin@t.com');
    assert.equal((await cIslam.doc('duty/current').get()).data().uid, U.ayoub);
    assert.ok((await cIslam.doc('staff_order_feed/' + o1).get()).exists);
    await rejects(cIslam.doc('pay_config/current').get(), 'المندوب يقرأ الإعدادات');
    await rejects(cIslam.doc('staff_pins/' + U.islam).get(), 'قراءة الرقم السري');
    await rejects(cAdmin.doc('staff_pins/' + U.islam).get(), 'المدير يقرأ الرقم السري');
    await rejects(cIslam.doc('duty/current').set({ uid: U.islam }), 'المندوب يكتب المناوب');
    await rejects(cCust.doc('duty/current').get(), 'الزبون يقرأ المناوب');
    await rejects(cCust.doc('staff_order_feed/' + o1).get(), 'الزبون يقرأ الطلبات');
    await rejects(cIslam.doc('duty_log/x').get(), 'المندوب يقرأ السجل');
    assert.ok((await cAdmin.doc('pay_config/current').get()).exists);
    assert.ok((await cIslam.doc('pay_numbers_off/' + U.islam).get()).exists);
    await rejects(cIslam.doc('pay_numbers_off/' + U.osama).get(), 'أرقام مندوب ثاني');
    step('القواعد: الرقم السري لا يُقرأ، الزبون لا يرى المناوب ولا الطلبات، الكتابة من السيرفر فقط');

    // ---------------------------------------------------------------- المراقب
    await adb.doc('order_usage/' + U.cust).delete();
    const o5 = await newOrder(U.cust, 'cards', 6);
    await call(F.orderPayInfo, U.cust, { ref: o5 });
    NOW = L(18, 0);
    await call(F.orderMarkPaid, U.cust, { ref: o5, net: 'libyana', kind: 'cards' });
    await syncFeed(o5);
    notes.length = 0;
    NOW = L(18, 11);
    let s = await P._test.watchTick();
    assert.equal(s.escSup, 1); assert.equal(notesFor(U.ibr).length, 1);
    s = await P._test.watchTick();
    assert.equal(s.escSup, 0, 'مرة واحدة');
    NOW = L(18, 21);
    s = await P._test.watchTick();
    assert.equal(s.escAdmin, 1);
    step('المراقب: «دفعت» بلا ماسك → المشرف 10 د ثم المدير 20 د (مرة وحدة)');

    // خروج تلقائي: أيوب بدأ 17:00 ونسي → 02:20 يطلع؛ مندوب بدأ 03:00 عمداً يبقى
    NOW = L(2, 20, 1);
    s = await P._test.watchTick();
    assert.equal(s.autoOff, 1);
    assert.equal((await adb.doc('duty/current').get()).data().uid, '');
    const lastLog = (await adb.collection('duty_log').orderBy('start', 'desc').limit(1).get()).docs[0].data();
    assert.equal(lastLog.endReason, 'auto');
    NOW = L(3, 0, 1);
    await call(F.staffDuty, U.osama, { action: 'start', pin: '4321' });
    NOW = L(4, 0, 1);
    s = await P._test.watchTick();
    assert.equal(s.autoOff, 0, 'بدأ بعد الساعات عمداً');
    assert.equal((await adb.doc('duty/current').get()).data().uid, U.osama);
    step('خروج تلقائي لمن نسي بعد 02:00، ومن بدأ عمداً بعدها يبقى');

    // طلب بلا «دفعت» 24 ساعة → مهلة منتهية (يبقى «جديد» للربط)
    NOW = L(18, 0, 1);
    s = await P._test.watchTick();
    assert.ok(s.expired >= 1);
    od = (await adb.doc('orders/' + o3).get()).data();
    assert.equal(od.pay.state, 'expired'); assert.equal(od.status, 'new');
    r = await call(F.orderMarkPaid, U.cust, { ref: o3, net: 'libyana', kind: 'cards' });
    assert.equal(r.msg, 'bad-state');
    step('طلب بلا دفع 24 ساعة يُغلق للعميل ويبقى قابلاً للربط');

    // مناوبة ما بدأتش: 09:16 بلا مناوب → المشرف
    await call(F.staffDuty, U.osama, { action: 'stop' });
    notes.length = 0;
    NOW = L(9, 16, 2);
    await P._test.watchTick();
    assert.ok(notesFor(U.ibr).some((n) => n.title.includes('المناوبة لم تبدأ')));
    step('مناوبة لم تبدأ بعد ربع ساعة → المشرف');

    // ---------------------------------------------------------------- مبيعة خارج الخدمة
    NOW = L(10, 0, 2);
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    const mk = async (id, staffId) => {
        await adb.doc('transactions/' + id).set({ type: 'sale', staffId, price: 10 });
        await F.saleDutyMark.run({ data: await adb.doc('transactions/' + id).get(), params: { id } });
        return (await adb.doc('sale_duty/' + id).get()).data();
    };
    assert.equal((await mk('t1', U.islam)).onDuty, true);
    const off = await mk('t2', U.ayoub);
    assert.equal(off.onDuty, false); assert.equal(off.exempt, false);
    assert.equal((await mk('t3', U.ibr)).exempt, true);
    assert.deepEqual(Object.keys((await adb.doc('transactions/t2').get()).data()).sort(), ['price', 'staffId', 'type'], 'المبيعة نفسها ما تتلمسش');
    step('مبيعة خارج الخدمة تتعلّم في سجل منفصل (المشرف مستثنى، المبيعة ما تتلمسش)');

    // المفتاح مطفي = لا صندوق
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: false });
    r = await call(F.orderPayInfo, U.cust, { ref: o5 });
    assert.equal(r.msg, 'paybox-off');
    step('المفتاح مطفي = الطريقة القديمة');

    passed.forEach((n, i) => console.log('✔ ' + (i + 1) + '. ' + n));
    console.log('ALL ' + passed.length + ' PASSED');
    process.exit(0);
})().catch((e) => { console.error('FAILED after', passed.length, 'steps:', e); process.exit(1); });
