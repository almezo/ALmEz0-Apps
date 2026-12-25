'use strict';
// الدفع اليدوي والمناوبات (functions/payments.js + firestore.rules): المحاكي المحلي فقط (Firestore + Auth).
//   npx firebase emulators:exec --project demo-pay --only firestore,auth "node scripts/payments.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp } = req('firebase-admin/app');
const { getFirestore, FieldValue } = req('firebase-admin/firestore');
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
    // أرقام كل من في الخدمة: ليبيانا ثم المدار، بلا الموقوفة، ويتبدّل أولها
    const pc = { staff: [{ uid: 'A', name: 'أ', libyana: ['a1', 'a2'], madar: ['am'] }, { uid: 'B', name: 'ب', libyana: ['b1', 'a2'], madar: [] }, { uid: 'C', name: 'ج', libyana: ['c1'], madar: ['cm'] }] };
    const nums = (on, off, rot) => T.payNumbers(pc, on.map((u) => ({ uid: u, name: u })), off, rot, 1).map((x) => x.uid + ':' + x.net[0] + ':' + x.number);
    assert.deepEqual(nums(['A', 'B'], {}, {}), ['A:l:a1', 'A:l:a2', 'B:l:b1', 'A:m:am'], 'الاثنان معاً، ومن ليس في الخدمة لا يظهر، والمكرر مرة');
    assert.deepEqual(nums(['A', 'B'], {}, { libyana: 1, madar: 1 }), ['A:l:a2', 'B:l:b1', 'A:l:a1', 'A:m:am']);
    assert.deepEqual(nums(['A', 'B'], { A: { a1: 5, am: 5 } }, { libyana: 1 }), ['B:l:b1', 'A:l:a2'], 'الموقوف لليوم لا يظهر');
    assert.deepEqual(nums(['A'], { A: { a1: 5, a2: 5, am: 5 } }, {}), []);
    assert.deepEqual(nums(['Z'], {}, {}), [], 'مندوب حُذف من القائمة');
    // مستند المناوبة: الشكل القديم (مناوب واحد) يُقرأ، والجديد يبقى مفهوماً للنسخ القديمة
    assert.deepEqual(T.dutyList({ uid: 'A', name: 'أ', since: 3, logId: 'x' }), [{ uid: 'A', name: 'أ', since: 3, logId: 'x' }]);
    assert.deepEqual(T.dutyList({ uid: '', name: '' }), []); assert.deepEqual(T.dutyList(null), []);
    const dd = T.dutyDoc([{ uid: 'B', name: 'ب', since: 9, logId: 'y' }, { uid: 'A', name: 'أ', since: 3, logId: 'x' }], { madar: 2 });
    assert.equal(dd.uid, 'A'); assert.equal(dd.name, 'أ وب'); assert.equal(dd.rot.madar, 2);
    assert.deepEqual(T.dutyList(dd).map((x) => x.uid), ['A', 'B']);
    assert.equal(T.dutyDoc([], {}).uid, '');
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
        manager: { sadad: '0919999999', onepay: '0919999999', lypay: '0919999999', usdt: 'binance-user-1', bank: 'مصرف الصحاري', holder: 'صاحب الحساب' },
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

    // ---------------------------------------------------------------- الخدمة: أكثر من مندوب معاً، والإيقاف
    const onNow = async () => T.dutyList((await adb.doc('duty/current').get()).data()).map((x) => x.uid);
    const logRows = async () => (await adb.collection('duty_log').orderBy('start').get()).docs.map((d) => d.data());
    let duty = (await adb.doc('duty/current').get()).data();
    assert.equal(duty.uid, U.islam); assert.deepEqual(await onNow(), [U.islam]);
    NOW = L(15, 0);
    notes.length = 0;
    r = await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    assert.ok(r.ok, JSON.stringify(r)); assert.deepEqual(r.data.others, ['إسلام']); assert.equal(r.data.prevName, '');
    assert.deepEqual(await onNow(), [U.islam, U.ayoub], 'الأول يبقى في الخدمة مع الثاني');
    duty = (await adb.doc('duty/current').get()).data();
    assert.equal(duty.uid, U.islam, 'النسخ القديمة من الصفحة: أقدم مناوب'); assert.equal(duty.name, 'إسلام وأيوب');
    assert.ok(notesFor(U.islam).some((n) => n.title.includes('الخدمة معك') && n.message.includes('إيقاف الخدمة')), 'تذكير الأول لحظة دخول زميله');
    assert.equal(notesFor(U.ayoub).length, 0);
    r = await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    assert.equal(r.data.same, true, 'دخول مكرر = نفس الحالة');
    let logs = await logRows();
    assert.equal(logs.length, 2); assert.ok(!logs[0].end && !logs[1].end, 'لكل واحد سجله المفتوح');
    r = await call(F.staffDuty, U.osama, { action: 'stop' });
    assert.equal(r.msg, 'not-on-duty');
    r = await call(F.staffDuty, U.cust, { action: 'start', pin: '1234' });
    assert.equal(r.code, 'permission-denied');
    const st = await call(F.staffDuty, U.ayoub, { action: 'status' });
    assert.deepEqual(st.data.onList.map((x) => x.name), ['إسلام', 'أيوب']);
    assert.equal(st.data.onDuty.name, 'أيوب', 'النسخة القديمة ترى نفسها'); assert.equal(st.data.hasPin, true); assert.equal(st.data.myNumbers.libyana[0].n, '0912222222');
    assert.equal((await call(F.staffDuty, U.osama, { action: 'status' })).data.onDuty.name, 'إسلام');
    // منع البيع خارج الخدمة: مطفأ افتراضياً، المالك يفعّله، والمشرف مستثنى
    assert.equal(st.data.saleNeedsDuty, false); assert.equal(st.data.saleExempt, false);
    assert.equal(T.normalizeConfig(Object.assign({}, cfg, { saleNeedsDuty: 'yes' })).saleNeedsDuty, false);
    assert.ok((await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { saleNeedsDuty: true }) })).ok);
    assert.equal((await adb.doc('pay_config/current').get()).data().saleNeedsDuty, true);
    const stSup = await call(F.staffDuty, U.ibr, { action: 'status' });
    assert.equal(stSup.data.saleNeedsDuty, true); assert.equal(stSup.data.saleExempt, true);
    assert.equal((await call(F.staffDuty, U.ayoub, { action: 'status' })).data.saleExempt, false);
    assert.ok((await call(F.payConfigSave, 'OWNER_UID', { config: cfg })).ok);
    assert.equal((await adb.doc('pay_config/current').get()).data().saleNeedsDuty, false);
    // الإيقاف: كل واحد لنفسه، والمدير لمن يختاره
    NOW = L(15, 10);
    r = await call(F.staffDuty, U.islam, { action: 'stop' });
    assert.ok(r.ok); assert.deepEqual(await onNow(), [U.ayoub], 'خروج الأول لا يمسّ زميله');
    logs = await logRows();
    assert.equal(logs[0].endReason, 'manual'); assert.equal(logs[0].end, L(15, 10)); assert.ok(!logs[1].end);
    await call(F.staffDuty, U.osama, { action: 'start', pin: '4321' });
    r = await call(F.staffDuty, U.ayoub, { action: 'stop', uid: U.osama });
    assert.deepEqual(await onNow(), [U.osama], 'uid من مندوب لا يوقف زميله، بل يوقفه هو');
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    r = await call(F.staffDuty, U.admin, { action: 'stop', uid: U.ayoub });
    assert.ok(r.ok && !r.data.none); assert.deepEqual(await onNow(), [U.osama], 'المدير يوقف من يختاره');
    r = await call(F.staffDuty, U.admin, { action: 'stop', uid: U.ayoub });
    assert.ok(r.ok && r.data.none, 'خرج من قبل');
    r = await call(F.staffDuty, U.admin, { action: 'stop' });
    assert.ok(r.ok); assert.deepEqual(await onNow(), [], 'لوحة قديمة بلا uid: أقدم مناوب');
    assert.equal((await adb.doc('duty/current').get()).data().uid, '');
    assert.ok((await logRows()).every((x) => x.end), 'كل السجلات أُغلقت');
    // مستند بالشكل القديم وقت التحديث: صاحبه يبقى في الخدمة ويستطيع الخروج
    await adb.doc('duty/current').set({ uid: U.islam, name: 'إسلام', since: L(15, 11), logId: 'oldlog', rot: {} });
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    assert.deepEqual((await onNow()).sort(), [U.islam, U.ayoub].sort());
    await call(F.staffDuty, U.islam, { action: 'stop' });
    assert.ok((await adb.doc('duty_log/oldlog').get()).data().end);
    await adb.doc('duty_log/oldlog').delete();
    await call(F.staffDuty, U.ayoub, { action: 'stop' });
    assert.deepEqual(await onNow(), []);
    step('الخدمة: أكثر من مندوب معاً (تذكير لا إخراج)، كلٌ يوقف نفسه، والمدير يوقف من يختاره، والمستند القديم يُقرأ');

    // ---------------------------------------------------------------- صندوق الدفع
    const key = (n) => ('k' + n).padEnd(20, 'z');
    async function newOrder(uid, method, n, shown) {
        const x = await call(O.functions.createOrder, uid, { productId: 'x', duration: '3 أشهر', method, key: key(n), shownPrice: shown === undefined ? 50 : shown });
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
    assert.deepEqual(r.data.payTo.list.map((x) => x.number), ['0911111111', '0911111112', '0921111111'], 'كل أرقام من في الخدمة');
    assert.ok(!JSON.stringify(r.data).includes(U.islam), 'معرّف المندوب لا يصل إلى العميل');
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
    // لا أحد في الخدمة: الطلب المفتوح يبقى على الأرقام التي ظهرت للعميل
    await call(F.staffDuty, U.islam, { action: 'stop' });
    r = await call(F.orderPayInfo, U.cust, { ref: o1 });
    assert.equal(r.data.available, true); assert.equal(r.data.payTo.list[0].number, '0911111111');
    // تبدّلت المناوبة قبل الدفع: تظهر أرقام من في الخدمة الآن، والسابقة تبقى محفوظة (قد يكون حوّل إلى أحدها)
    NOW = L(17, 0);
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    r = await call(F.orderPayInfo, U.cust, { ref: o1 });
    assert.deepEqual(r.data.payTo.list, [{ name: 'أيوب', net: 'libyana', number: '0912222222' }]);
    assert.deepEqual(r.data.payTo.old.map((x) => x.number), ['0911111111', '0911111112', '0921111111']);
    assert.equal((await adb.doc('orders/' + o1).get()).data().payTo.at, L(16, 30), 'مهلة الدفع من أول عرض للأرقام');
    step('صندوق الدفع: أرقام من في الخدمة كلها، تبديل الترتيب، رقم موقوف لا يظهر، والأرقام السابقة لا تضيع');

    await adb.doc('order_usage/' + U.cust2).delete();
    const oS = await newOrder(U.cust2, 'sadad', 4);
    r = await call(F.orderPayInfo, U.cust2, { ref: oS });
    assert.equal(r.data.payTo.kind, 'manager'); assert.equal(r.data.payTo.number, '0919999999'); assert.equal(r.data.payTo.libyana, null);
    assert.ok(!r.data.payTo.bank, 'سداد بلا اسم مصرف');
    await adb.doc('order_usage/' + U.cust2).delete();
    const oB = await newOrder(U.cust2, 'onepay', 55);
    r = await call(F.orderPayInfo, U.cust2, { ref: oB });
    assert.equal(r.data.payTo.bank, 'مصرف الصحاري'); assert.equal(r.data.payTo.holder, 'صاحب الحساب');
    r = await call(F.orderPayInfo, U.cust2, { ref: oB });
    assert.equal(r.data.payTo.bank, 'مصرف الصحاري', 'يظهر أيضاً عند فتح الطلب مرة ثانية');
    step('سداد = رقم المدير؛ وان باي = الرقم + المصرف واسم صاحب الحساب');

    // ---------------------------------------------------------------- USDT (طلب المالك 2026-12-25)
    // بلا مستلم USDT: يذهب للمناوب (أيوب) مثل باقي طرق المدير، بالدولار
    await adb.doc('order_usage/' + U.cust2).delete();
    const oU1 = await newOrder(U.cust2, 'usdt', 60, 5);
    r = await call(F.orderPayInfo, U.cust2, { ref: oU1 });
    assert.equal(r.data.currency, 'USD'); assert.equal(r.data.priceNum, 5);
    assert.equal(r.data.payTo.kind, 'manager'); assert.equal(r.data.payTo.number, 'binance-user-1');
    assert.equal(r.data.payTo.bep20, '', 'محفوظ فارغاً = لا يظهر');
    assert.equal((await adb.doc('orders/' + oU1).get()).data().payTo.uid, U.ayoub);
    // إعدادات قديمة بلا حقلي المحفظة: عنوانا المالك الافتراضيان
    await adb.doc('pay_config/current').update({ 'manager.usdtBep20': FieldValue.delete(), 'manager.usdtTrc20': FieldValue.delete() });
    r = await call(F.orderPayInfo, U.cust2, { ref: oU1 });
    assert.equal(r.data.payTo.bep20, T.DEFAULT_WALLETS.usdtBep20); assert.equal(r.data.payTo.trc20, T.DEFAULT_WALLETS.usdtTrc20);
    // عناوين غير صحيحة / مستلم ليس في القائمة = مرفوض
    r = await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { manager: Object.assign({}, cfg.manager, { usdtBep20: '0x123' }) }) });
    assert.equal(r.code, 'invalid-argument');
    r = await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { manager: Object.assign({}, cfg.manager, { sadad: '12345' }) }) });
    assert.equal(r.code, 'invalid-argument', 'سداد برقم المدار فقط');
    r = await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { usdtUid: U.cust }) });
    assert.equal(r.code, 'invalid-argument');
    // مستلم USDT = إبراهيم: تصله الطلبات مباشرة حتى بلا مناوب
    const cfgU = Object.assign({}, cfg, { usdtUid: U.ibr, manager: Object.assign({}, cfg.manager, T.DEFAULT_WALLETS) });
    r = await call(F.payConfigSave, 'OWNER_UID', { config: cfgU });
    assert.ok(r.ok, JSON.stringify(r));
    await call(F.staffDuty, U.ayoub, { action: 'stop' });
    assert.equal((await adb.doc('duty/current').get()).data().uid, '');
    await adb.doc('order_usage/' + U.cust2).delete();
    const oU2 = await newOrder(U.cust2, 'usdt', 61, 5);
    r = await call(F.orderPayInfo, U.cust2, { ref: oU2 });
    assert.equal(r.data.available, true, JSON.stringify(r.data));
    assert.equal(r.data.payTo.trc20, T.DEFAULT_WALLETS.usdtTrc20);
    assert.equal((await adb.doc('orders/' + oU2).get()).data().payTo.uid, U.ibr);
    // «دفعت» في USDT: الشبكة + المرسل إلزاميان
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust2, { ref: oU2, sender: '804907149' });
    assert.equal(r.msg, 'bad-kind');
    r = await call(F.orderMarkPaid, U.cust2, { ref: oU2, kind: 'trc20' });
    assert.equal(r.msg, 'bad-sender');
    r = await call(F.orderMarkPaid, U.cust2, { ref: oU2, kind: 'trc20', sender: 'TBxWalletOfCustomer000000000000001', txn: 'a'.repeat(64) });
    assert.ok(r.ok, JSON.stringify(r));
    const pU = (await adb.doc('orders/' + oU2).get()).data().pay;
    assert.equal(pU.kind, 'trc20'); assert.equal(pU.state, 'verifying');
    const nU = notesFor(U.ibr);
    assert.ok(nU.length >= 1 && nU[0].message.includes('5 $') && nU[0].message.includes('TRX (TRC20)') && !nU[0].message.includes('د.ل'), JSON.stringify(nU[0]));
    await syncFeed(oU2);
    const fU = (await adb.doc('staff_order_feed/' + oU2).get()).data();
    assert.equal(fU.currency, 'USD'); assert.equal(fU.saleMethod, 'USDT'); assert.equal(fU.payTo.uid, U.ibr);
    // حالة الخدمة: إبراهيم مستثنى في مبيعات USDT
    r = await call(F.staffDuty, U.ibr, { action: 'status' });
    assert.equal(r.data.usdtExempt, true);
    assert.equal((await call(F.staffDuty, U.islam, { action: 'status' })).data.usdtExempt, false);
    // يرجع كما كان للخطوات التالية (أيوب مناوب، بلا مستلم USDT، وطلبا USDT خارج المراقب)
    for (const ref of [oU1, oU2]) {
        await adb.doc('orders/' + ref).update({ status: 'cancelled' });
        await adb.doc('staff_order_feed/' + ref).delete().catch(() => { });
    }
    r = await call(F.payConfigSave, 'OWNER_UID', { config: cfg });
    assert.ok(r.ok);
    NOW = L(17, 1);   // بداية جديدة بعد إيقافه (سجل منفصل)
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    step('USDT: بالدولار، معرّف باينانس + عنوانا المحفظة، مستلمه إبراهيم بلا مناوب، «دفعت» بالشبكة والمرسل، التنبيه بـ $');

    // ---------------------------------------------------------------- «دفعت»
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '123' });
    assert.equal(r.msg, 'bad-sender');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'madarX', kind: 'transfer', sender: '0912345678' });
    assert.equal(r.msg, 'bad-net');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0913333333' });
    assert.equal(r.msg, 'bad-net', 'رقم لم يظهر لهذا العميل');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'madar', kind: 'transfer', sender: '0912345678', to: '0911111111' });
    assert.equal(r.msg, 'bad-net', 'الرقم من شبكة أخرى');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '+218 91-234-5678', to: '0911111111' });
    assert.ok(r.ok, JSON.stringify(r));
    let od = (await adb.doc('orders/' + o1).get()).data();
    assert.equal(od.pay.state, 'verifying'); assert.equal(od.pay.sender, '0912345678'); assert.equal(od.status, 'new');
    assert.equal(notesFor(U.islam).length, 1, 'صاحب الرقم (إسلام) يتنبه حتى لو مش مناوب');
    assert.equal(notesFor(U.ibr).length, 1, 'والمشرف');
    assert.equal(notesFor(U.ayoub).length, 0);
    assert.ok(!notesFor(U.islam)[0].message.includes('0912345678'), 'رقم المحوّل مخفي في التنبيه');
    r = await call(F.orderMarkPaid, U.cust, { ref: o1, net: 'libyana', kind: 'transfer', sender: '0912345678' });
    assert.ok(r.ok, 'ضغطتين = نفس الحالة');
    assert.equal(notesFor(U.islam).length, 1, 'ضغطة ثانية = لا تنبيه ثانٍ');
    await syncFeed(o1);
    let feed = (await adb.doc('staff_order_feed/' + o1).get()).data();
    assert.equal(feed.saleMethod, 'ليبيانا'); assert.equal(feed.payTo.uid, U.islam); assert.equal(feed.customerName, 'محمد');
    assert.equal(feed.payTo.libyana, '0911111111'); assert.deepEqual(feed.payTo.uids, [U.islam]); assert.ok(!feed.payTo.list && !feed.payTo.old);
    r = await call(F.orderMarkPaid, U.cust2, { ref: oS, txn: 'TX-7781' });
    assert.equal(r.msg, 'bad-sender', 'سداد بلا رقم المدار الذي دفع منه');
    r = await call(F.orderMarkPaid, U.cust2, { ref: oS, sender: '12', txn: 'TX-7781' });
    assert.equal(r.msg, 'bad-sender');
    r = await call(F.orderMarkPaid, U.cust2, { ref: oS, sender: '0917654321', txn: 'TX-7781' });
    assert.ok(r.ok);
    assert.equal((await adb.doc('orders/' + oS).get()).data().pay.sender, '0917654321');
    assert.ok(notesFor(U.ibr).some((n) => n.message.includes('رقم المدار •••321')), 'التنبيه يذكر رقم المدار مخفياً');
    await adb.doc('order_usage/' + U.cust2).delete();
    const oS2 = await newOrder(U.cust2, 'sadad', 5);
    await call(F.orderPayInfo, U.cust2, { ref: oS2 });
    r = await call(F.orderMarkPaid, U.cust2, { ref: oS2, sender: '0917654321', txn: 'TX-7781' });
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
    await adb.doc('orders_lapsed/MZ-HIDDEN').set({ uid: 'x', purgeAt: L(0, 0, 60) });
    for (const c of [cAdmin, cIslam, cCust]) await rejects(c.doc('orders_lapsed/MZ-HIDDEN').get(), 'النسخة المخفية للسيرفر وحده');
    await rejects(cCust.doc('orders_lapsed/MZ-HIDDEN').set({ uid: U.cust }), 'كتابة النسخة المخفية');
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

    // طلب من صفحة قديمة (بلا مهلة 5 دقائق) لم يُدفع 24 ساعة: يُحذف هو أيضاً. و«انتهت المهلة» القديمة كذلك
    assert.equal((await adb.doc('orders/' + o3).get()).data().payBy, undefined);
    assert.equal(await T.lapseTick(), 0, 'طلب بلا مهلة لا يُحذف قبل 24 ساعة');
    await adb.doc('orders/MZ-OLDEXP').set({ ref: 'MZ-OLDEXP', uid: U.cust, status: 'new', pay: { state: 'expired' }, payTo: { kind: 'staff', at: L(17, 0) }, createdAt: L(17, 0) });
    NOW = L(18, 0, 1);
    s = await P._test.watchTick();
    assert.ok(s.expired >= 2);
    assert.ok(await T.lapseTick() >= 2);
    for (const x of [o3, 'MZ-OLDEXP']) assert.ok(!(await adb.doc('orders/' + x).get()).exists, x);
    assert.ok((await adb.doc('orders_lapsed/' + o3).get()).exists, 'نسخة مخفية يوماً لأن أرقام الدفع ظهرت له');
    assert.ok((await adb.doc('orders/' + o5).get()).exists, '«دفعت» لا يُحذف');
    step('طلب من صفحة قديمة لم يُدفع خلال 24 ساعة يُحذف');

    // مناوبة ما بدأتش: 09:16 بلا مناوب → المشرف
    await call(F.staffDuty, U.osama, { action: 'stop' });
    notes.length = 0;
    NOW = L(9, 16, 2);
    await P._test.watchTick();
    assert.ok(notesFor(U.ibr).some((n) => n.title.includes('المناوبة لم تبدأ')));
    step('مناوبة لم تبدأ بعد ربع ساعة → المشرف');

    // ---------------------------------------------------------------- أكثر من مندوب معاً: من الدفع إلى التنبيه
    NOW = L(9, 30, 2);
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    await adb.doc('order_usage/' + U.cust).delete();
    const m1 = await newOrder(U.cust, 'cards', 70);
    r = await call(F.orderPayInfo, U.cust, { ref: m1 });
    assert.deepEqual(r.data.payTo.list.map((x) => x.name + x.number).sort(), ['إسلام0911111111', 'إسلام0911111112', 'إسلام0921111111', 'أيوب0912222222'].sort(), 'أرقام الاثنين معاً');
    // نفس الطلب مرة ثانية: لا تغيير ولا كتابة، ونفس الترتيب
    const again = await call(F.orderPayInfo, U.cust, { ref: m1 });
    assert.deepEqual(again.data.payTo, r.data.payTo);
    // دخل ثالث والعميل لم يدفع بعد: يظهر رقمه أيضاً عند فتح الطلب
    await call(F.staffDuty, U.osama, { action: 'start', pin: '4321' });
    r = await call(F.orderPayInfo, U.cust, { ref: m1 });
    assert.equal(r.data.payTo.list.length, 6); assert.equal(r.data.payTo.old.length, 0);
    await call(F.staffDuty, U.osama, { action: 'stop' });
    r = await call(F.orderPayInfo, U.cust, { ref: m1 });
    assert.equal(r.data.payTo.list.length, 4); assert.deepEqual(r.data.payTo.old.map((x) => x.name), ['أسامة', 'أسامة']);
    // حوّل إلى أيوب: التنبيه لأيوب والمشرف فقط، والطلب «على رقم» أيوب
    const openOf = async (u) => (await call(F.staffDuty, u, { action: 'status' })).data.openOnMine;
    const base = await openOf(U.ayoub), baseI = await openOf(U.islam);     // طلبات بقيت من خطوات سابقة (o5 و o1)
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: m1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0912222222' });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(notesFor(U.ayoub).length, 1); assert.equal(notesFor(U.ibr).length, 1); assert.equal(notesFor(U.islam).length, 0);
    await syncFeed(m1);
    feed = (await adb.doc('staff_order_feed/' + m1).get()).data();
    assert.equal(feed.payTo.uid, U.ayoub); assert.equal(feed.payTo.name, 'أيوب'); assert.equal(feed.payTo.libyana, '0912222222');
    assert.equal(await openOf(U.ayoub), base + 1); assert.equal(await openOf(U.islam), baseI);
    // رُفض: تظهر الأرقام من جديد، والدفع إلى رقم إسلام هذه المرة ينقل الطلب إليه
    r = await call(F.orderStaffAction, U.ayoub, { ref: m1, action: 'reject', reason: 'not-received' });
    assert.ok(r.ok);
    r = await call(F.orderPayInfo, U.cust, { ref: m1 });
    assert.equal(r.data.pay.state, 'rejected'); assert.equal(r.data.pay.rejectText, 'لم يصل المبلغ'); assert.equal(r.data.payTo.list.length, 4);
    r = await call(F.orderMarkPaid, U.cust, { ref: m1, net: 'madar', kind: 'transfer', sender: '0912345678', to: '0921111111' });
    assert.ok(r.ok);
    od = (await adb.doc('orders/' + m1).get()).data();
    assert.equal(od.payTo.uid, U.islam); assert.equal(od.payTo.madar, '0921111111'); assert.equal(od.pay.rounds, 2);
    r = await call(F.orderStaffAction, U.ayoub, { ref: m1, action: 'confirm', how: 'owner', viaUid: U.islam });
    assert.ok(r.ok);
    await syncFeed(m1);
    assert.equal(await openOf(U.ayoub), base); assert.equal(await openOf(U.islam), baseI + 1, 'انتقل إلى إسلام');
    // كروت: التنبيه لكل من في الخدمة
    await adb.doc('order_usage/' + U.cust2).delete();
    const m2 = await newOrder(U.cust2, 'cards', 71);
    await call(F.orderPayInfo, U.cust2, { ref: m2 });
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust2, { ref: m2, net: 'madar', kind: 'cards' });
    assert.ok(r.ok);
    assert.equal(notesFor(U.islam).length, 1); assert.equal(notesFor(U.ayoub).length, 1); assert.equal(notesFor(U.ibr).length, 1);
    await syncFeed(m2);
    feed = (await adb.doc('staff_order_feed/' + m2).get()).data();
    assert.deepEqual(feed.payTo.uids.slice().sort(), [U.islam, U.ayoub].sort());
    // طلب مشترك: لا تحذير لمن يخرج وزميله باقٍ، ويُحسب على آخر من في الخدمة
    assert.equal(await openOf(U.ayoub), base);
    // سداد (رقم المدير): التنبيه لكل من في الخدمة وقت «دفعت» لا وقت فتح الطلب
    await adb.doc('order_usage/' + U.cust2).delete();
    const m3 = await newOrder(U.cust2, 'sadad', 72);
    await call(F.orderPayInfo, U.cust2, { ref: m3 });
    await call(F.staffDuty, U.islam, { action: 'stop' });
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust2, { ref: m3, sender: '0917654321' });
    assert.ok(r.ok);
    assert.equal(notesFor(U.ayoub).length, 1); assert.equal(notesFor(U.islam).length, 0, 'خرج قبل الدفع');
    assert.deepEqual((await adb.doc('orders/' + m3).get()).data().payTo.uids, [U.ayoub]);
    await syncFeed(m3);
    assert.equal(await openOf(U.ayoub), base + 2, 'آخر من في الخدمة: الكروت وسداد');
    for (const ref of [m1, m2, m3]) { await adb.doc('orders/' + ref).update({ status: 'cancelled' }); await syncFeed(ref); }
    r = await call(F.orderStaffAction, U.ayoub, { ref: m2, action: 'claim' });
    assert.equal(r.msg, 'bad-state', 'طلب ملغى لا يُحجز');
    // طلب من قبل التحديث (payTo بمناوب واحد بلا list): يُفتح ويُدفع كما كان
    await adb.doc('order_usage/' + U.cust).delete();
    const m4 = await newOrder(U.cust, 'cards', 73);
    await adb.doc('orders/' + m4).update({ payTo: { kind: 'staff', uid: U.islam, name: 'إسلام', libyana: '0911111111', madar: '0921111111', at: NOW }, pay: { state: 'none' } });
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: m4, net: 'libyana', kind: 'transfer', sender: '0912345678' });
    assert.ok(r.ok, JSON.stringify(r)); assert.equal(notesFor(U.islam).length, 1);
    await adb.doc('orders/' + m4).update({ status: 'cancelled' });
    await call(F.staffDuty, U.ayoub, { action: 'stop' });
    step('أكثر من مندوب: أرقامهم كلها للعميل، التنبيه لصاحب الرقم المختار، الكروت وسداد لكل من في الخدمة، والطلب القديم يعمل');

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
    NOW = L(10, 1, 2);   // بعده بدقيقة: ترتيب الأسماء حسب وقت البدء (التساوي يُحسم بالمعرّف العشوائي)
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    const both = await mk('t4', U.ayoub);
    assert.equal(both.onDuty, true); assert.equal(both.dutyName, 'إسلام وأيوب');
    assert.equal((await mk('t5', U.islam)).onDuty, true, 'الاثنان يبيعان معاً');
    assert.equal((await mk('t6', U.osama)).onDuty, false);
    await call(F.staffDuty, U.ayoub, { action: 'stop' });
    step('مبيعة خارج الخدمة تتعلّم في سجل منفصل (المشرف مستثنى، المبيعة ما تتلمسش، واثنان معاً في الخدمة)');

    // ---------------------------------------------------------------- الكروت لواتساب الصفحة + مسح/إلغاء الطلبات
    NOW = L(12, 0, 3);
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    const fresh = async (uid, n) => { await adb.doc('order_usage/' + uid).delete().catch(() => { }); return newOrder(uid, 'cards', n); };
    let rd;
    const o6 = await fresh(U.cust, 60);
    r = await call(F.orderPayInfo, U.cust, { ref: o6 });
    assert.ok(r.data.available, JSON.stringify(r));
    await adb.doc('orders/' + o6).update({ 'payTo.madar': null });
    r = await call(F.orderMarkPaid, U.cust, { ref: o6, net: 'madar', kind: 'transfer', sender: '0915555555' });
    assert.equal(r.msg, 'bad-net', 'تحويل لشبكة ما فيهاش رقم');
    r = await call(F.orderMarkPaid, U.cust, { ref: o6, net: 'madar', kind: 'cards' });
    assert.ok(r.ok, 'كروت المدار تمشي لواتساب الصفحة حتى لو المندوب ما عندهش رقم مدار ' + JSON.stringify(r));
    r = await call(F.orderRemove, U.cust, { ref: o6 });
    assert.equal(r.msg, 'verifying', 'طلب «دفعت» ما يتمسحش');
    r = await call(F.orderRemove, U.ayoub, { ref: o6 });
    assert.equal(r.msg, 'need-reason', 'المندوب يحذف طلباً فيه دفع بسبب إجباري فقط');
    r = await call(F.orderRemove, U.ayoub, { ref: o6, reason: '  ' });
    assert.equal(r.msg, 'need-reason');
    const o7 = await fresh(U.cust, 61);
    r = await call(F.orderRemove, U.cust, { ref: o7 });
    assert.ok(r.ok && r.data.cancelled && r.data.hidden, JSON.stringify(r));
    rd = (await adb.doc('orders/' + o7).get()).data();
    assert.equal(rd.status, 'cancelled'); assert.equal(rd.cancelledBy, 'customer');
    r = await call(O.functions.myOrders, U.cust, {});
    assert.ok(!r.data.orders.some((x) => x.ref === o7), 'الممسوح ما يبانش في «طلباتي»');
    assert.ok(r.data.orders.some((x) => x.ref === o6));
    // المندوب يحذف طلباً فيه دفع بسبب: يُلغى ويبقى للمدير مع الاسم والسبب، بلا إشعار لأحد (طلب المالك 2026-12-25)
    notes.length = 0;
    r = await call(F.orderRemove, U.ayoub, { ref: o6, reason: 'سُجّلت مبيعته يدوياً' });
    assert.ok(r.ok && r.data.cancelled, JSON.stringify(r));
    rd = (await adb.doc('orders/' + o6).get()).data();
    assert.equal(rd.status, 'cancelled'); assert.equal(rd.cancelledBy, 'staff'); assert.equal(rd.cancelReason, 'سُجّلت مبيعته يدوياً'); assert.equal(rd.cancelPayState, 'verifying');
    assert.equal(notes.length, 0, 'لا إشعار للمدير ولا للعميل: ' + JSON.stringify(notes));
    r = await call(F.orderRemove, U.ayoub, { ref: o6, reason: 'مرة ثانية' });
    assert.equal(r.msg, 'not-unpaid', 'ملغي من قبل');
    const o8 = await fresh(U.cust, 62);
    r = await call(F.orderRemove, U.cust2, { ref: o8 });
    assert.equal(r.msg, 'not-yours');
    notes.length = 0;
    r = await call(F.orderRemove, U.ayoub, { ref: o8 });
    assert.ok(r.ok, JSON.stringify(r));
    rd = (await adb.doc('orders/' + o8).get()).data();
    assert.equal(rd.status, 'cancelled'); assert.equal(rd.cancelledByName, 'أيوب');
    assert.ok(notesFor(U.cust).some((n) => n.title.includes('إلغاء')), 'العميل يوصله إشعار الإلغاء');
    assert.equal(notesFor('OWNER_UID').length, 0, 'حذف المندوب لا يصل إلى المدير');
    r = await call(F.orderRemove, U.cust, { ref: o8 });
    assert.ok(r.data.hidden && !r.data.cancelled, 'ملغي → يختفي بس');
    await adb.doc('orders/' + o8).update({ saleId: 'sale1' });
    r = await call(F.orderRemove, U.admin, { ref: o8, hard: true });
    assert.equal(r.msg, 'linked', 'مربوط بمبيعة ما يتحذفش');
    await adb.doc('orders/' + o8).update({ saleId: '' });
    r = await call(F.orderRemove, U.ayoub, { ref: o8, hard: true });
    assert.equal(r.code, 'permission-denied');
    r = await call(F.orderRemove, U.admin, { ref: o8, hard: true });
    assert.ok(r.data.deleted && !(await adb.doc('orders/' + o8).get()).exists);
    step('الكروت لواتساب الصفحة؛ مسح الطلب: العميل غير المدفوع، المندوب يلغي، المدير يحذف نهائياً');

    // ---------------------------------------------------------------- العميل يحذف طلباً «قيد التحقق» (كان يجرّب)
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    const d1 = await fresh(U.cust, 80);
    await call(F.orderPayInfo, U.cust, { ref: d1 });
    r = await call(F.orderMarkPaid, U.cust, { ref: d1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0912222222' });
    assert.ok(r.ok, JSON.stringify(r));
    await syncFeed(d1);
    await call(F.orderStaffAction, U.osama, { ref: d1, action: 'claim' });
    r = await call(F.orderRemove, U.cust, { ref: d1 });
    assert.equal(r.msg, 'verifying', 'بلا إقرار «لم أدفع» لا يُحذف (نسخة قديمة من الصفحة)');
    r = await call(F.orderRemove, U.cust, { ref: d1, notPaid: 'yes' });
    assert.equal(r.msg, 'verifying');
    r = await call(F.orderRemove, U.cust2, { ref: d1, notPaid: true });
    assert.equal(r.msg, 'not-yours');
    notes.length = 0;
    r = await call(F.orderRemove, U.cust, { ref: d1, notPaid: true });
    assert.ok(r.ok && r.data.cancelled && r.data.hidden, JSON.stringify(r));
    rd = (await adb.doc('orders/' + d1).get()).data();
    assert.equal(rd.status, 'cancelled'); assert.equal(rd.cancelledBy, 'customer'); assert.equal(rd.hiddenForCustomer, true);
    assert.equal(rd.cancelPayState, 'verifying'); assert.ok(rd.cancelReason.includes('لم يدفع'));
    for (const u of [U.ayoub, U.osama, U.ibr]) assert.equal(notesFor(u).filter((n) => n.title.includes('حذف العميل')).length, 1, 'صاحب الرقم ومن يتحقق منه والمشرف');
    assert.equal(notesFor(U.cust).length, 0); assert.equal(notesFor(U.islam).length, 0); assert.equal(notesFor('OWNER_UID').length, 0);
    r = await call(O.functions.myOrders, U.cust, {});
    assert.ok(!r.data.orders.some((x) => x.ref === d1), 'اختفى من سلته');
    await syncFeed(d1);
    assert.ok(!(await adb.doc('staff_order_feed/' + d1).get()).exists, 'واختفى من صندوق المناديب');
    for (const action of ['claim', 'confirm', 'reject']) {
        r = await call(F.orderStaffAction, U.osama, { ref: d1, action, how: 'mine', reason: 'short' });
        assert.equal(r.code, 'failed-precondition', action + ' على طلب حذفه العميل');
    }
    r = await call(F.orderMarkPaid, U.cust, { ref: d1, net: 'libyana', kind: 'cards' });
    assert.equal(r.msg, 'bad-status');
    // رقم العملية يتحرر، فيستعمله في طلب جديد إن دفع فعلاً
    const d2 = await fresh(U.cust, 81);
    await adb.doc('orders/' + d2).update({ method: 'sadad', methodLabel: 'سداد' });
    await call(F.orderPayInfo, U.cust, { ref: d2 });
    r = await call(F.orderMarkPaid, U.cust, { ref: d2, sender: '0917654321', txn: 'TX-9001' });
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok((await adb.doc('pay_txn/sadad_TX-9001').get()).exists);
    r = await call(F.orderRemove, U.cust, { ref: d2, notPaid: true });
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok(!(await adb.doc('pay_txn/sadad_TX-9001').get()).exists);
    // تأكد دفعه: لا يُحذف حتى مع الإقرار، ورقم عمليته يبقى محجوزاً
    const d3 = await fresh(U.cust, 82);
    await adb.doc('orders/' + d3).update({ method: 'sadad', methodLabel: 'سداد' });
    await call(F.orderPayInfo, U.cust, { ref: d3 });
    r = await call(F.orderMarkPaid, U.cust, { ref: d3, sender: '0917654321', txn: 'TX-9001' });
    assert.ok(r.ok, 'نفس رقم العملية في طلب جديد ' + JSON.stringify(r));
    r = await call(F.orderStaffAction, U.ayoub, { ref: d3, action: 'confirm', how: 'manager' });
    assert.ok(r.ok);
    r = await call(F.orderRemove, U.cust, { ref: d3, notPaid: true });
    assert.equal(r.msg, 'paid');
    r = await call(F.orderRemove, U.admin, { ref: d3 });
    assert.ok(r.ok); assert.ok((await adb.doc('pay_txn/sadad_TX-9001').get()).exists, 'دفع مؤكد: رقم العملية لا يتحرر');
    step('العميل يحذف «قيد التحقق» بإقرار «لم أدفع»: يُلغى ويختفي، ويصل تنبيه لمن يعنيه، والمؤكد دفعه لا يُحذف');

    // ---------------------------------------------------------------- خروج تلقائي لكل مندوب وحده
    NOW = L(23, 0, 3);
    await call(F.staffDuty, U.ayoub, { action: 'stop' }); await call(F.staffDuty, U.islam, { action: 'stop' });
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' }); await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    NOW = L(3, 0, 4);
    await call(F.staffDuty, U.osama, { action: 'start', pin: '4321' });
    notes.length = 0;
    NOW = L(3, 10, 4);
    s = await P._test.watchTick();
    assert.equal(s.autoOff, 2); assert.deepEqual(await onNow(), [U.osama], 'من بدأ عمداً بعد الإغلاق يبقى');
    assert.equal(notesFor(U.islam).length, 1); assert.equal(notesFor(U.ayoub).length, 1); assert.equal(notesFor(U.osama).length, 0);
    step('خروج تلقائي بعد الإغلاق: كل مندوب وحده');

    // ---------------------------------------------------------------- مهلة الدفع 5 دقائق (طلب المالك 2026-12-25)
    const MIN = 60000, H24 = 24 * 60 * MIN;
    const there = async (p) => (await adb.doc(p).get()).exists;
    const docOf = async (ref) => (await adb.doc('orders/' + ref).get()).data();
    NOW = L(12, 0, 5);
    await call(F.staffDuty, U.osama, { action: 'stop' });
    for (const x of await onNow()) await call(F.staffDuty, x, { action: 'stop' });
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' }); await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    // صفحة جديدة (box): للطلب مهلة، ولا تنبيه للمدير. ساعة createOrder حقيقية، فنضبط المهلة على ساعة الاختبار
    async function timed(uid, method, n, shown) {
        await adb.doc('order_usage/' + uid).delete().catch(() => { });
        const x = await call(O.functions.createOrder, uid, { productId: 'x', duration: '3 أشهر', method, key: key(n), shownPrice: shown === undefined ? 50 : shown, box: 1 });
        assert.ok(x.ok, JSON.stringify(x));
        const left = x.data.order.payBy - Date.now();
        assert.ok(left > 4.8 * MIN && left <= 5 * MIN, 'المهلة 5 دقائق: ' + left);
        await adb.doc('orders/' + x.data.order.ref).update({ createdAt: NOW, payBy: NOW + 5 * MIN });
        assert.ok(!(await there('wa_outbox/' + x.data.order.ref)), 'لا تنبيه للمدير وقت الطلب');
        return x.data.order.ref;
    }
    notes.length = 0;
    const t0 = NOW;
    const e1 = await timed(U.cust, 'cards', 90);
    r = await call(F.orderPayInfo, U.cust, { ref: e1 });
    assert.ok(r.data.available); assert.equal(r.data.payBy, t0 + 5 * MIN); assert.equal(r.data.now, t0);
    NOW = t0 + 2 * MIN;
    r = await call(F.orderPayInfo, U.cust, { ref: e1 });
    assert.equal(r.data.payBy, t0 + 5 * MIN, 'فتح الصندوق من جديد لا يمدّد المهلة');
    NOW = t0 + 5 * MIN - 1;
    assert.equal(await T.lapseTick(), 0, 'قبل 5 دقائق بلحظة: باقٍ');
    assert.ok(await there('orders/' + e1));
    // عند 5 دقائق بالضبط: محذوف في عين العميل، ثم يمسحه المراقب بلا أي إشعار أو أثر ظاهر
    NOW = t0 + 5 * MIN;
    r = await call(F.orderPayInfo, U.cust, { ref: e1 });
    assert.equal(r.data.lapsed, true); assert.equal(r.data.available, false); assert.equal(r.data.held, false); assert.equal(r.data.payTo.list.length, 4);
    assert.equal(await T.lapseTick(), 1);
    assert.ok(!(await there('orders/' + e1))); assert.ok(!(await there('wa_outbox/' + e1)));
    assert.equal(notes.length, 0, 'لا إشعار لأحد عن طلب متروك');
    r = await call(O.functions.myOrders, U.cust, {});
    assert.ok(!r.data.orders.some((x) => x.ref === e1)); assert.ok(r.data.now > 0);
    assert.equal((await call(O.functions.lookupOrderByRef, U.islam, { ref: e1 })).code, 'not-found');
    const hid = (await adb.doc('orders_lapsed/' + e1).get()).data();
    assert.equal(hid.purgeAt, NOW + H24); assert.ok(!JSON.stringify(r.data).includes('payTo'));
    // أُغلق الصندوق قبل أن تظهر الأرقام: لا نسخة أصلاً
    const e2 = await timed(U.cust2, 'cards', 91);
    NOW += 5 * MIN;
    assert.equal(await T.lapseTick(), 1);
    assert.ok(!(await there('orders/' + e2)) && !(await there('orders_lapsed/' + e2)));
    r = await call(F.orderPayInfo, U.cust2, { ref: e2 });
    assert.equal(r.msg, 'no-order');
    step('مهلة الدفع: عند 5 دقائق بالضبط يُحذف الطلب من العميل والمدير بلا إشعار ولا تسجيل');

    // دفع فعلاً وتأخر في ضغط «دفعت»
    r = await call(F.orderPayInfo, U.cust2, { ref: e1 });
    assert.equal(r.msg, 'no-order', 'النسخة المخفية لصاحبها فقط');
    r = await call(F.orderMarkPaid, U.cust2, { ref: e1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0912222222' });
    assert.equal(r.msg, 'no-order');
    r = await call(F.orderPayInfo, U.cust, { ref: e1 });
    assert.equal(r.data.lapsed, true); assert.ok(r.data.payTo.list.some((x) => x.number === '0912222222'));
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: e1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0912222222' });
    assert.ok(r.ok, JSON.stringify(r));
    od = await docOf(e1);
    assert.equal(od.pay.state, 'verifying'); assert.equal(od.status, 'new'); assert.ok(od.restoredAt);
    for (const k of ['payBy', 'lapsedAt', 'purgeAt']) assert.equal(od[k], undefined, k);
    assert.ok(!(await there('orders_lapsed/' + e1)));
    assert.equal(notesFor(U.ayoub).length, 1); assert.equal(notesFor(U.ibr).length, 1);
    let ob = (await adb.doc('wa_outbox/' + e1).get()).data();
    assert.ok(ob.text.includes(e1) && ob.text.includes('💳 الدفع: ✅') && ob.status === 'pending', 'تنبيه المدير على الواتساب حين يدفع: ' + ob.text);
    NOW += H24;
    assert.equal(await T.lapseTick(), 0, 'بعد «دفعت» لا مهلة');
    // رُفض دفعه: يبقى (قال إنه دفع)، وفتح الصندوق لا يعيد المهلة
    await call(F.orderStaffAction, U.ayoub, { ref: e1, action: 'reject', reason: 'not-received' });
    r = await call(F.orderPayInfo, U.cust, { ref: e1 });
    assert.equal(r.data.payBy, 0); NOW += H24;
    assert.equal(await T.lapseTick(), 0); assert.ok(await there('orders/' + e1));
    await adb.doc('orders/' + e1).update({ status: 'cancelled' });
    step('من دفع وتأخر في «دفعت»: يعود طلبه قيد التحقق، ويصل تنبيه المدير حينها فقط، والمرفوض لا يُحذف');

    // «الدفع عبر الواتساب»: يبقى يوماً ليجده المندوب برقمه
    NOW = L(12, 0, 9);
    for (const x of await onNow()) await call(F.staffDuty, x, { action: 'stop' });
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    const e3 = await timed(U.cust, 'onepay', 92);
    await call(F.orderPayInfo, U.cust, { ref: e3 });
    assert.equal((await call(F.orderPayInfo, U.cust2, { ref: e3, wa: true })).msg, 'no-order');
    notes.length = 0;
    r = await call(F.orderPayInfo, U.cust, { ref: e3, wa: true });
    assert.ok(r.ok && r.data.ok, JSON.stringify(r));
    ob = (await adb.doc('wa_outbox/' + e3).get()).data();
    assert.ok(ob.text.includes('اختار العميل الدفع عبر الواتساب'), ob.text);
    await adb.doc('wa_outbox/' + e3).update({ status: 'sent' });
    NOW += 10 * MIN;
    assert.equal(await T.lapseTick(), 0, 'اختار الواتساب: لا يُحذف بعد 5 دقائق');
    r = await call(F.orderPayInfo, U.cust, { ref: e3, wa: true });
    assert.equal((await adb.doc('wa_outbox/' + e3).get()).data().status, 'sent', 'تنبيه المدير مرة واحدة');
    assert.ok((await call(O.functions.lookupOrderByRef, U.islam, { ref: e3 })).ok, 'المندوب يجده برقمه');
    r = await call(O.functions.myOrders, U.cust, {});
    assert.equal(r.data.orders.find((x) => x.ref === e3).wa, true);
    assert.equal(notes.length, 0);
    NOW += H24;
    assert.equal(await T.lapseTick(), 1, 'بعد يوم بلا بيع: يُحذف');
    r = await call(F.orderPayInfo, U.cust, { ref: e3 });
    assert.equal(r.data.lapsed, true); assert.equal(r.data.held, true, 'النص: 24 ساعة لا 5 دقائق');
    // ضغط «الدفع عبر الواتساب» بعد انتهاء المهلة: يعود الطلب
    r = await call(F.orderPayInfo, U.cust, { ref: e3, wa: true });
    assert.ok(r.ok); od = await docOf(e3);
    assert.ok(od.waAt && od.payBy === NOW + H24 && !od.lapsedAt);
    // رُبط بمبيعة: يبقى
    await adb.doc('orders/' + e3).update({ status: 'done', saleId: 'saleWa' });
    NOW += H24;
    assert.equal(await T.lapseTick(), 0); assert.equal((await docOf(e3)).payBy, undefined);
    step('«الدفع عبر الواتساب»: يبقى الطلب 24 ساعة ليجده المندوب، وتنبيه المدير مرة واحدة');

    // لا مندوب: الطلب ينتظر يوماً، ودقائقه الخمس تبدأ حين تظهر الأرقام
    NOW = L(12, 0, 14);
    for (const x of await onNow()) await call(F.staffDuty, x, { action: 'stop' });
    const e4 = await timed(U.cust, 'cards', 93);
    r = await call(F.orderPayInfo, U.cust, { ref: e4 });
    assert.equal(r.data.reason, 'no-staff'); assert.equal(r.data.payBy, 0, 'بلا عدّاد وهو ينتظر');
    assert.ok((await adb.doc('wa_outbox/' + e4).get()).data().text.includes('لا مندوب في الخدمة'));
    NOW += 3 * 60 * MIN;
    assert.equal(await T.lapseTick(), 0, 'لا يُحذف وهو ينتظر مندوباً');
    notes.length = 0;
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    assert.ok(notesFor(U.cust).some((n) => n.title.includes('مندوب متاح')));
    NOW += 60 * MIN;
    assert.equal(await T.lapseTick(), 0, 'وصله الإشعار ولم يفتح طلبه بعد');
    r = await call(F.orderPayInfo, U.cust, { ref: e4 });
    assert.ok(r.data.available); assert.equal(r.data.payBy, NOW + 5 * MIN, 'المهلة من لحظة ظهور الأرقام');
    NOW += 5 * MIN;
    assert.equal(await T.lapseTick(), 1);
    step('طلب ينتظر مندوباً لا يُحذف، ومهلته تبدأ حين تظهر له الأرقام');

    // العميل يحذف طلباً لم يُدفع (أو يرجع ليختار طريقة أخرى): بلا أثر، ويطلب من جديد فوراً
    // الحد اليومي (15 طلباً) يبقى كما هو؛ عميل الاختبار استنفده في الخطوات السابقة
    for (const d of (await adb.collection('order_usage').get()).docs) if (d.id.indexOf(U.cust + '_') === 0) await d.ref.delete();
    const e5 = await timed(U.cust, 'sadad', 94);
    await adb.doc('order_usage/' + U.cust).set({ uid: U.cust, lastAt: Date.now() });
    r = await call(F.orderRemove, U.cust, { ref: e5 });
    assert.ok(r.ok && r.data.deleted && r.data.hidden, JSON.stringify(r));
    assert.ok(!(await there('orders/' + e5)) && !(await there('orders_lapsed/' + e5)) && !(await there('wa_outbox/' + e5)));
    r = await call(O.functions.createOrder, U.cust, { productId: 'x', duration: '3 أشهر', method: 'lypay', key: key(95), shownPrice: 50, box: 1 });
    assert.ok(r.ok && r.data.order, 'طريقة أخرى بلا انتظار 15 ثانية ' + JSON.stringify(r));
    r = await call(F.orderRemove, U.cust, { ref: e5 });
    assert.equal(r.msg, 'no-order');
    // ملاحظة المدير على الطلب تُبقيه
    const e6 = await timed(U.cust, 'cards', 96);
    await adb.doc('orders/' + e6).update({ adminNote: 'اتصل بي العميل' });
    NOW += 5 * MIN;
    await T.lapseTick();
    od = await docOf(e6); assert.ok(od && od.payBy === undefined, 'عليه ملاحظة المدير');
    // أُوقف صندوق الدفع أثناء المهلة: يبقى ويصل تنبيهه كالطريقة القديمة
    const e7 = await timed(U.cust2, 'cards', 97);
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: false });
    NOW += 5 * MIN;
    await T.lapseTick();
    od = await docOf(e7); assert.ok(od && od.payBy === undefined);
    assert.ok((await adb.doc('wa_outbox/' + e7).get()).data().text.includes('عبر الواتساب'));
    r = await call(O.functions.createOrder, U.cust2, { productId: 'x', duration: '3 أشهر', method: 'cards', key: key(98), shownPrice: 50, box: 1 });
    assert.equal(r.msg, 'too-fast');
    await adb.doc('order_usage/' + U.cust2).delete();
    r = await call(O.functions.createOrder, U.cust2, { productId: 'x', duration: '3 أشهر', method: 'cards', key: key(98), shownPrice: 50, box: 1 });
    assert.equal(r.data.order.payBy, 0, 'صندوق الدفع متوقف: بلا مهلة'); assert.ok(await there('wa_outbox/' + r.data.order.ref), 'والتنبيه فوري');
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: true });
    // النسخ المخفية تُمسح بعد يوم
    assert.ok((await adb.collection('orders_lapsed').get()).size > 0);
    NOW += 2 * H24;
    await T.watchTick();
    assert.deepEqual((await adb.collection('orders_lapsed').get()).docs.map((d) => d.id), ['MZ-HIDDEN']);
    step('حذف العميل بلا أثر، وملاحظة المدير وإيقاف الصندوق يُبقيان الطلب، والنسخ المخفية تُمسح بعد يوم');

    // ---------------------------------------------------------------- المندوب يغيّر رقمه بنفسه
    const numsOf = async (u) => { const x = (await adb.doc('pay_config/current').get()).data().staff.find((y) => y.uid === u); return [x.libyana, x.madar]; };
    const setNum = (u, d) => call(F.staffSetNumber, u, d);
    assert.deepEqual(await numsOf(U.ayoub), [['0912222222'], []]);
    assert.equal((await setNum(U.cust, { net: 'libyana', number: '0925555555', pin: '1111' })).code, 'permission-denied');
    assert.equal((await setNum(U.ayoub, { net: 'x', number: '0925555555', pin: '4321' })).msg, 'bad-net');
    assert.equal((await setNum(U.ayoub, { net: 'libyana', old: '0912222222', number: '12', pin: '4321' })).msg, 'bad-number');
    assert.equal((await setNum(U.ayoub, { net: 'libyana', old: 'zz', number: '0925555555', pin: '4321' })).msg, 'bad-number');
    r = await setNum(U.ayoub, { net: 'libyana', old: '0912222222', number: '0925555555', pin: '0000' });
    assert.equal(r.msg, 'wrong-pin'); assert.deepEqual(await numsOf(U.ayoub), [['0912222222'], []], 'رقم سري خاطئ: لا تغيير');
    assert.equal((await setNum(U.ayoub, { net: 'libyana', old: '0919999991', number: '0925555555', pin: '4321' })).msg, 'changed');
    assert.equal((await setNum(U.ayoub, { net: 'libyana', old: '0912222222', number: '0911111111', pin: '4321' })).msg, 'taken', 'رقم إسلام');
    assert.equal((await setNum(U.ayoub, { net: 'libyana', old: '0912222222', remove: true, pin: '4321' })).msg, 'last-number');
    // طلب مفتوح ظهر فيه رقمه القديم: الجديد يظهر، والقديم يبقى في «ظهر لك سابقاً»
    await call(F.staffDuty, U.islam, { action: 'stop' }); await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    const e8 = await timed(U.cust, 'cards', 99);
    await call(F.orderPayInfo, U.cust, { ref: e8 });
    await call(F.staffNumberOff, U.ayoub, { number: '0912222222', off: true });
    notes.length = 0;
    const logsBefore = (await adb.collection('activity_logs').get()).size;
    r = await setNum(U.ayoub, { net: 'libyana', old: '0912222222', number: '+218 92-555-5555', pin: '4321' });
    assert.ok(r.ok, JSON.stringify(r)); assert.deepEqual(await numsOf(U.ayoub), [['0925555555'], []]);
    assert.equal(notes.length, 0, 'بلا إشعار للمدير');
    const lg = (await adb.collection('activity_logs').where('action', '==', 'staff_number_changed').get()).docs.map((d) => d.data());
    assert.equal((await adb.collection('activity_logs').get()).size, logsBefore + 1);
    assert.ok(lg.length === 1 && lg[0].title.includes('أيوب') && lg[0].title.includes('0925555555') && lg[0].user.uid === U.ayoub, JSON.stringify(lg));
    r = await call(F.orderPayInfo, U.cust, { ref: e8 });
    assert.deepEqual(r.data.payTo.list.map((x) => x.number), ['0925555555']); assert.deepEqual(r.data.payTo.old.map((x) => x.number), ['0912222222']);
    // إضافة رقم مدار، ثم حذف ليبيانا، والحد الأقصى
    assert.ok((await setNum(U.ayoub, { net: 'madar', number: '0915550001', pin: '4321' })).ok);
    assert.equal((await setNum(U.ayoub, { net: 'libyana', number: '0915550001', pin: '4321' })).msg, 'mine');
    assert.ok((await setNum(U.ayoub, { net: 'libyana', old: '0925555555', remove: true, pin: '4321' })).ok);
    assert.deepEqual(await numsOf(U.ayoub), [[], ['0915550001']]);
    for (let i = 2; i <= 5; i++) assert.ok((await setNum(U.ayoub, { net: 'madar', number: '091555000' + i, pin: '4321' })).ok);
    assert.equal((await setNum(U.ayoub, { net: 'madar', number: '0915550006', pin: '4321' })).msg, 'too-many');
    assert.ok((await setNum(U.ayoub, { net: 'madar', old: '0915550005', number: '0915550006', pin: '4321' })).ok, 'التبديل مسموح وهو على الحد');
    // ليس في القائمة / بلا رقم سري
    await adb.doc('customers/' + U.cust2).update({ role: 'staff' });
    assert.equal((await setNum(U.cust2, { net: 'madar', number: '0915550009', pin: '4321' })).msg, 'no-pin');
    await adb.doc('customers/' + U.cust2).update({ role: FieldValue.delete() });
    // رقم أوقفه لليوم ثم أعاد إدخاله: يعمل فوراً
    await call(F.staffNumberOff, U.ayoub, { number: '0915550001', off: true });
    assert.ok((await setNum(U.ayoub, { net: 'madar', old: '0915550002', remove: true, pin: '4321' })).ok);
    r = await call(F.staffDuty, U.ayoub, { action: 'status' });
    assert.equal(r.data.myNumbers.madar.find((x) => x.n === '0915550001').off, true);
    // خمس محاولات خاطئة تقفل كما في بدء الخدمة
    for (let i = 0; i < 5; i++) r = await setNum(U.ayoub, { net: 'madar', number: '0915550010', pin: '0000' });
    assert.equal(r.msg, 'locked');
    step('المندوب يغيّر رقمه ويضيف ويحذف بالرقم السري، بلا إشعار، ورقم زميله مرفوض، والطلب المفتوح يعرف القديم والجديد');

    // المالك يحفظ بلوحة فُتحت قبل تغيير المندوب لرقمه: لا يُمحى الجديد
    const curCfg = (await adb.doc('pay_config/current').get()).data();
    assert.ok(curCfg.staff.find((x) => x.uid === U.ayoub).selfAt);
    r = await call(F.payConfigSave, 'OWNER_UID', { config: cfg, loadedAt: curCfg.updatedAt - 1 });
    assert.equal(r.msg, 'stale'); assert.deepEqual((await numsOf(U.ayoub))[1].length, 4);
    // وان باي ولي باي: الاسم والمصرف يظهران دائماً، ولو كان الحقلان فارغين في الإعدادات
    r = await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { manager: Object.assign({}, cfg.manager, { bank: '', holder: '' }) }), loadedAt: curCfg.updatedAt });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await adb.doc('pay_config/current').get()).data().staff.find((x) => x.uid === U.ayoub).selfAt, undefined);
    for (const [m, n] of [['onepay', 100], ['lypay', 101]]) {
        const x = await timed(U.cust, m, n);
        r = await call(F.orderPayInfo, U.cust, { ref: x });
        assert.equal(r.data.payTo.holder, 'ابراهيم المزوغي'); assert.equal(r.data.payTo.bank, 'مصرف الصحاري');
    }
    step('حفظ المالك لا يمحو رقماً غيّره المندوب، واسم الحساب والمصرف يظهران دائماً');

    // المفتاح مطفي = لا صندوق
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: false });
    r = await call(F.orderPayInfo, U.cust, { ref: o5 });
    assert.equal(r.msg, 'paybox-off');
    step('المفتاح مطفي = الطريقة القديمة');

    passed.forEach((n, i) => console.log('✔ ' + (i + 1) + '. ' + n));
    console.log('ALL ' + passed.length + ' PASSED');
    process.exit(0);
})().catch((e) => { console.error('FAILED after', passed.length, 'steps:', e); process.exit(1); });
