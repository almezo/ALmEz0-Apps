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

    // المشرف (إبراهيم): سطر واحد عن كل من بدأ أو أوقف، بلا جملة التذكير، ولا شيء عن نفسه (طلب المالك 2026-12-25)
    const got = (uid) => notesFor(uid).map((n) => n.title + '|' + n.message + '|' + n.kind);
    const go = async (uid, action, pin, extra) => { notes.length = 0; const x = await call(F.staffDuty, uid, Object.assign({ action, pin }, extra)); assert.ok(x.ok, JSON.stringify(x)); return x; };
    await go(U.islam, 'start', '5555');
    assert.deepEqual(got(U.ibr), ['✅ إسلام بدأ الخدمة||duty']); assert.equal(notes.length, 1, 'خارج الخدمة: يصله أيضاً');
    r = await go(U.islam, 'start', '5555');
    assert.equal(r.data.same, true); assert.equal(notes.length, 0, 'ضغطة مكررة: لا إشعار');
    notes.length = 0;
    r = await call(F.staffDuty, U.ibr, { action: 'start', pin: '4321' });
    assert.equal(r.code, 'permission-denied'); assert.equal(r.msg, 'supervisor'); assert.equal(notes.length, 0);
    assert.deepEqual(await onNow(), [U.islam], 'المشرف لا يسجّل دخول الخدمة');
    await go(U.ayoub, 'start', '4321');
    assert.deepEqual(got(U.ibr), ['✅ أيوب بدأ الخدمة||duty'], 'السطر وحده بلا التذكير');
    assert.ok(notesFor(U.islam).length === 1 && notesFor(U.islam)[0].message.includes('إيقاف الخدمة')); assert.equal(notes.length, 2);
    await go(U.islam, 'stop');
    assert.deepEqual(got(U.ibr), ['🔴 إسلام أوقف الخدمة||duty']); assert.equal(notes.length, 1);
    await go(U.admin, 'stop', '', { uid: U.ayoub });
    assert.deepEqual(got(U.ibr), ['🔴 أوقف المدير خدمة أيوب||duty']); assert.deepEqual(got(U.ayoub), ['🔴 أوقف المدير خدمتك||duty']); assert.equal(notes.length, 2);
    r = await go(U.admin, 'stop', '', { uid: U.ayoub });
    assert.ok(r.data.none); assert.equal(notes.length, 0, 'خرج من قبل: لا إشعار');
    // بلا مشرف محدد: المندوب إبراهيم. مشرف آخر: هو. لا مشرف ولا إبراهيم: لا أحد
    const withCfg = async (c) => assert.ok((await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, c) })).ok);
    await withCfg({ supervisorUid: '' });
    await go(U.osama, 'start', '4321'); assert.deepEqual(notes.map((n) => n.uid), [U.ibr]);
    await withCfg({ supervisorUid: U.islam });
    await go(U.osama, 'stop'); assert.deepEqual(notes.map((n) => n.uid), [U.islam]);
    await withCfg({ supervisorUid: '', staff: cfg.staff.filter((x) => x.uid !== U.ibr) });
    await go(U.osama, 'start', '4321'); await go(U.osama, 'stop'); assert.equal(notes.length, 0);
    await withCfg({});
    assert.deepEqual(await onNow(), []);
    step('المشرف يعرف من بدأ الخدمة ومن أوقفها: سطر واحد بلا شرح');

    // ---------------------------------------------------------------- صندوق الدفع
    const key = (n) => ('k' + n).padEnd(20, 'z');
    async function newOrder(uid, method, n, shown) {
        const x = await call(O.functions.createOrder, uid, { productId: 'x', duration: '3 أشهر', method, key: key(n), shownPrice: shown === undefined ? 50 : shown });
        assert.ok(x.ok, JSON.stringify(x));
        // createOrder يكتب الوقت الحقيقي؛ ساعة الاختبار (NOW) متقدمة، فنوحّدهم
        await adb.doc('orders/' + x.data.order.ref).update({ createdAt: NOW });
        return x.data.order.ref;
    }
    const noSupNums = { staff: cfg.staff.map((x) => x.uid === U.ibr ? Object.assign({}, x, { libyana: [], madar: [] }) : x) };
    await withCfg(noSupNums);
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
    await withCfg({});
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

    // خروج تلقائي (تفاصيل المواعيد في duty.test.cjs): أيوب بدأ عصراً ونسي يخرج؛ ومندوب بدأ 03:00 عمداً يبقى
    NOW = L(2, 20, 1);
    s = await T.dutyTick();
    assert.equal(s.autoOff, 1);
    assert.equal((await adb.doc('duty/current').get()).data().uid, '');
    const lastLog = (await adb.collection('duty_log').orderBy('start', 'desc').limit(1).get()).docs[0].data();
    assert.equal(lastLog.endReason, 'auto');
    NOW = L(3, 0, 1);
    await call(F.staffDuty, U.osama, { action: 'start', pin: '4321' });
    NOW = L(4, 0, 1);
    s = await T.dutyTick();
    assert.equal(s.autoOff, 0, 'بدأ بعد الساعات عمداً');
    assert.equal((await adb.doc('duty/current').get()).data().uid, U.osama);
    step('خروج تلقائي لمن انتهت مناوبته، ومن بدأ ليلاً عمداً يبقى');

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

    // 9:30 ولم يبدأ أحد: تذكير للثلاثة، وسطر واحد للمشرف
    await call(F.staffDuty, U.osama, { action: 'stop' });
    notes.length = 0;
    NOW = L(9, 30, 2);
    await T.dutyTick();
    assert.deepEqual(notes.filter((n) => n.kind === 'duty_remind').map((n) => n.uid).sort(), [U.islam, U.ayoub, U.osama].sort());
    assert.deepEqual(notesFor(U.ibr).map((n) => n.title), ['⏰ لم يبدأ أحد مناوبة 9:00 صباحاً']);
    step('مناوبة لم تبدأ بعد نصف ساعة: تذكير للثلاثة، وسطر للمشرف');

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
    await call(F.staffDuty, U.islam, { action: 'start', pin: '5555' });
    NOW = L(23, 1, 3);   // بعده بدقيقة: ترتيب الاسمين حسب وقت البدء (التساوي يُحسم بالمعرّف العشوائي)
    await call(F.staffDuty, U.ayoub, { action: 'start', pin: '4321' });
    NOW = L(2, 20, 4);
    await call(F.staffDuty, U.osama, { action: 'start', pin: '4321' });
    notes.length = 0;
    NOW = L(2, 30, 4);
    s = await T.dutyTick();
    assert.equal(s.autoOff, 2); assert.deepEqual(await onNow(), [U.osama], 'من بدأ عمداً بعد الإغلاق يبقى');
    assert.equal(notesFor(U.islam).length, 1); assert.equal(notesFor(U.ayoub).length, 1); assert.equal(notesFor(U.osama).length, 0);
    assert.deepEqual(got(U.ibr), ['⏹️ توقفت خدمة إسلام وأيوب تلقائياً||duty'], 'سطر واحد عنهما');
    step('خروج تلقائي بعد نهاية المناوبة: من انتهى وقته وحده، وسطر واحد للمشرف');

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
    await withCfg(noSupNums);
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
    await withCfg({});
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

    // ---------------------------------------------------------------- المشرف: يتابع ولا يسجّل دخوله (طلب المالك 2026-12-25)
    const D = 40;
    const clear = async (c) => { for (const d of (await adb.collection(c).get()).docs) await d.ref.delete(); };
    const stopAll = async () => { for (const x of await onNow()) assert.ok((await call(F.staffDuty, U.admin, { action: 'stop', uid: x })).ok); };
    const sup = async () => { const x = await call(F.staffDuty, U.ibr, { action: 'status' }); assert.ok(x.ok, JSON.stringify(x)); return x.data; };
    const rowOf = (x, u) => x.supervisor.team.find((y) => y.uid === u);
    const lastLogOf = async (u) => (await adb.collection('duty_log').where('uid', '==', u).get()).docs.map((d) => d.data()).sort((a, b) => b.start - a.start)[0];
    // أدوات خالصة: من يُدفع له، وبداية يوم العمل
    const pcS = { hours: { start: '09:00', end: '02:00' }, supervisorUid: 'S', staff: [{ uid: 'S', name: 'س' }, { uid: 'A', name: 'أ' }] };
    const srv = (list, c) => { const x = T.serving(c || pcS, list ? T.dutyDoc(list.map((u) => ({ uid: u, name: u })), {}) : null); return x.list.map((y) => y.uid).join() + (x.standby ? '*' : ''); };
    assert.equal(srv(['A']), 'A'); assert.equal(srv(['A', 'S']), 'A', 'دخول قديم للمشرف لا يُحسب');
    assert.equal(srv([]), 'S*'); assert.equal(srv(null), 'S*'); assert.equal(srv(['S']), 'S*');
    assert.equal(srv([], Object.assign({}, pcS, { supervisorUid: '' })), '', 'بلا مشرف: لا أحد'); assert.equal(T.serving(null, null).list.length, 0);
    assert.equal(T.workDayStart(pcS, L(14, 30) + 1234), L(9, 0)); assert.equal(T.workDayStart(pcS, L(1, 30)), L(9, 0, -1)); assert.equal(T.workDayStart(pcS, L(9, 0)), L(9, 0));
    assert.deepEqual(T.normalizeConfig(Object.assign({}, cfg, { shifts: [{ start: '09:00', end: '15:00', uids: [U.ibr, U.islam] }] })).shifts[0].uids, [], 'المناوبة مواعيد بلا أسماء');

    NOW = L(9, 5, D);
    await withCfg({}); await stopAll(); await clear('order_usage'); await clear('staff_order_feed');
    NOW = L(11, 0, D); await go(U.ayoub, 'start', '4321');
    NOW = L(11, 40, D); await go(U.ayoub, 'stop');
    NOW = L(14, 22, D); await go(U.islam, 'start', '5555');
    NOW = L(14, 30, D);
    let v = await sup();
    assert.equal(v.isSupervisor, true); assert.equal(v.saleExempt, true); assert.equal(v.now, NOW);
    assert.deepEqual(v.supervisor.team.map((x) => x.name), ['إسلام', 'أيوب', 'أسامة'], 'المناديب بلا المشرف نفسه');
    assert.deepEqual([rowOf(v, U.islam).since, rowOf(v, U.islam).lastEnd, rowOf(v, U.ayoub).since, rowOf(v, U.ayoub).lastEnd, rowOf(v, U.osama).since, rowOf(v, U.osama).lastEnd],
        [L(14, 22, D), 0, 0, L(11, 40, D), 0, 0], 'في الخدمة منذ / أوقف / لم يبدأ اليوم');
    assert.equal(v.supervisor.live, false); assert.deepEqual(v.supervisor.hours, cfg.hours); assert.deepEqual(v.supervisor.waiting, { n: 0, at: 0 });
    for (const u of [U.islam, U.admin]) assert.equal((await call(F.staffDuty, u, { action: 'status' })).data.supervisor, null, 'للمشرف وحده');
    NOW = L(1, 30, D + 1); assert.equal(rowOf(await sup(), U.ayoub).lastEnd, L(11, 40, D), 'بعد منتصف الليل: يوم العمل نفسه');
    NOW = L(9, 0, D + 1); assert.equal(rowOf(await sup(), U.ayoub).lastEnd, 0, 'يوم عمل جديد');
    // تذكير: سطر واحد، ومرة كل 5 دقائق، للمشرف وحده
    NOW = L(14, 30, D);
    const remind = (u, who) => { notes.length = 0; return call(F.staffDuty, who || U.ibr, { action: 'remind', uid: u }); };
    r = await remind(U.osama);
    assert.equal(r.data.sent, true); assert.deepEqual(got(U.osama), ['🔔 المشرف يطلب منك بدء الخدمة||duty']); assert.equal(notes.length, 1);
    assert.equal(rowOf(await sup(), U.osama).remindedAt, NOW);
    NOW += 5 * MIN - 1; r = await remind(U.osama); assert.equal(r.data.sent, false); assert.equal(notes.length, 0, 'مرة كل 5 دقائق');
    r = await remind(U.ayoub); assert.equal(r.data.sent, true, 'لكل مندوب وحده');
    NOW += 1; assert.equal(rowOf(await sup(), U.osama).remindedAt, 0); r = await remind(U.osama); assert.equal(r.data.sent, true);
    r = await remind(U.islam); assert.equal(r.data.on, true); assert.equal(notes.length, 0, 'في الخدمة: لا تذكير');
    for (const x of [U.ayoub, U.admin, U.cust]) assert.equal((await remind(U.osama, x)).code, 'permission-denied');
    for (const x of [U.ibr, U.cust, '', undefined]) assert.equal((await remind(x)).msg, 'bad-uid');
    assert.equal(notes.length, 0);
    // إيقاف من نسي: يصل سطر إلى المندوب، ولا يصل المشرف شيء عن فعله
    r = await go(U.ibr, 'stop', '', { uid: U.islam });
    assert.ok(!r.data.none); assert.deepEqual(notes.map((n) => [n.uid, n.title, n.message]), [[U.islam, '🔴 أوقف المشرف خدمتك', '']]);
    assert.deepEqual(await onNow(), []); assert.equal((await lastLogOf(U.islam)).endReason, 'supervisor');
    assert.equal(rowOf(await sup(), U.islam).lastEnd, NOW);
    r = await go(U.ibr, 'stop', '', { uid: U.islam }); assert.equal(r.data.none, true); assert.equal(notes.length, 0);
    assert.equal((await call(F.staffDuty, U.ibr, { action: 'stop' })).ok, true, 'لا أحد في الخدمة');
    await go(U.ayoub, 'start', '4321');
    r = await call(F.staffDuty, U.ibr, { action: 'stop' }); assert.equal(r.msg, 'not-on-duty', 'بلا اسم: لا يوقف أحداً بالخطأ'); assert.deepEqual(await onNow(), [U.ayoub]);
    // أزاله المالك من القائمة وهو في الخدمة: يظهر للمشرف ليوقفه
    await withCfg({ staff: cfg.staff.filter((x) => x.uid !== U.ayoub) });
    v = await sup(); assert.ok(rowOf(v, U.ayoub).since); assert.equal(v.supervisor.team.length, 3);
    await go(U.ibr, 'stop', '', { uid: U.ayoub }); assert.equal((await sup()).supervisor.team.length, 2);
    await withCfg({});
    step('قائمة المشرف: حال كل مندوب، تذكير مرة كل 5 دقائق، إيقاف من نسي، ولا يراها غيره');

    // دخول قديم للمشرف (قبل هذا التحديث) ينتهي وحده: من نافذته، ومن المراقب، ومن حفظ الإعدادات
    const legacy = async (more) => {
        await adb.doc('duty_log/supOld').set({ uid: U.ibr, name: 'ابراهيم', start: L(3, 8, D), end: null, day: 'x', inHours: false });
        await adb.doc('duty/current').set(T.dutyDoc([{ uid: U.ibr, name: 'ابراهيم', since: L(3, 8, D), logId: 'supOld' }].concat(more || []), { madar: 3 }));
    };
    const supLog = async () => (await adb.doc('duty_log/supOld').get()).data();
    notes.length = 0;
    await legacy([{ uid: U.islam, name: 'إسلام', since: L(14, 22, D), logId: 'islOld' }]);
    v = await sup(); assert.deepEqual(v.onList.map((x) => x.uid), [U.islam]); assert.deepEqual(await onNow(), [U.islam], 'زميله يبقى');
    assert.equal((await supLog()).endReason, 'auto'); assert.equal((await supLog()).end, NOW); assert.equal((await adb.doc('duty/current').get()).data().rot.madar, 3);
    await legacy(); await T.watchTick(); assert.deepEqual(await onNow(), []); assert.equal((await supLog()).end, NOW);
    await legacy(); r = await go(U.osama, 'start', '4321'); assert.deepEqual(r.data.others, [], 'لا يُذكر زميلاً في الخدمة');
    await withCfg({}); assert.deepEqual(await onNow(), [U.osama]);
    await withCfg({ supervisorUid: U.osama }); assert.deepEqual(await onNow(), [], 'مندوب في الخدمة صار مشرفاً'); assert.equal((await lastLogOf(U.osama)).endReason, 'auto');
    assert.equal((await sup().catch(() => ({}))).supervisor, null, 'لم يعد مشرفاً'); r = await go(U.ibr, 'start', '4321'); assert.deepEqual(await onNow(), [U.ibr]);
    await withCfg({}); assert.deepEqual(await onNow(), []);
    assert.equal(notes.filter((n) => n.title.includes('توقفت')).length, 0, 'بلا إشعار');
    step('المشرف لا يسجّل دخوله: دخول قديم له ينتهي من النافذة والمراقب وحفظ الإعدادات');

    // أرقام المشرف (طلب المالك 2026-12-25): كلما لم يكن أحد في الخدمة
    await adb.doc('duty/current').delete();                     // لم يبدأ أحد الخدمة قط
    NOW = L(15, 0, D);
    const p1 = await timed(U.cust, 'cards', 120), p2 = await timed(U.cust2, 'cards', 121);
    notes.length = 0;
    r = await call(F.orderPayInfo, U.cust, { ref: p1 });
    assert.equal(r.data.available, true, JSON.stringify(r)); assert.equal(r.data.payBy, NOW + 5 * MIN);
    assert.deepEqual(r.data.payTo.list, [{ name: 'ابراهيم', net: 'libyana', number: '0914444444' }, { name: 'ابراهيم', net: 'madar', number: '0924444444' }]);
    assert.deepEqual(notes.map((n) => [n.uid, n.title, n.message, n.kind]), [[U.ibr, '🚨 لا أحد في الخدمة، وعميل يريد الدفع الآن', '', 'pay_alert']]);
    od = await docOf(p1); assert.equal(od.payTo.standby, true); assert.deepEqual(od.payTo.uids, [U.ibr]);
    assert.deepEqual(await onNow(), [], 'ظهور أرقامه ليس دخول خدمة');
    await call(F.orderPayInfo, U.cust2, { ref: p2 }); assert.equal(notes.length, 1, 'سطر واحد لكل فترة بلا مناوب');
    v = await sup(); assert.equal(v.supervisor.live, true); assert.deepEqual(v.onList, []); assert.equal(v.onDuty, null);
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust2, { ref: p2, net: 'madar', kind: 'cards' });
    assert.ok(r.ok, JSON.stringify(r)); assert.deepEqual(notes.map((n) => n.uid), [U.ibr], 'الكروت له وحده، وتنبيه واحد');
    await syncFeed(p2);
    feed = (await adb.doc('staff_order_feed/' + p2).get()).data(); assert.equal(feed.payTo.standby, true); assert.deepEqual(feed.payTo.uids, [U.ibr]);
    NOW += 4 * MIN;
    assert.deepEqual((await sup()).supervisor.waiting, { n: 1, at: NOW - 4 * MIN });
    // بدأ مندوب: أرقامه هي الظاهرة، وأرقام المشرف تختفي (وتبقى محفوظة لمن حوّل إليها)
    await go(U.islam, 'start', '5555');
    assert.equal((await sup()).supervisor.live, false);
    r = await call(F.orderPayInfo, U.cust, { ref: p1 });
    assert.deepEqual(r.data.payTo.list.map((x) => x.name), ['إسلام', 'إسلام', 'إسلام']);
    assert.deepEqual(r.data.payTo.old.map((x) => x.number), ['0914444444', '0924444444']);
    assert.equal((await docOf(p1)).payTo.standby, undefined);
    notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: p1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0914444444' });
    assert.ok(r.ok, JSON.stringify(r)); assert.deepEqual(notes.map((n) => n.uid), [U.ibr], 'حوّل إلى رقم المشرف قبل أن يتبدّل');
    await syncFeed(p1);
    assert.deepEqual((await sup()).supervisor.waiting, { n: 2, at: L(15, 0, D) }, 'أقدمهما');
    // خرج: فترة جديدة وتنبيه جديد. طرق المدير تعمل، ومن بدأ قبل «دفعت» يستلم الطلب
    await go(U.islam, 'stop');
    const p3 = await timed(U.cust, 'sadad', 122);
    notes.length = 0;
    r = await call(F.orderPayInfo, U.cust, { ref: p3 });
    assert.equal(r.data.payTo.number, '0919999999'); assert.equal(r.data.payTo.name, ''); assert.equal(notesFor(U.ibr).length, 1);
    od = await docOf(p3); assert.equal(od.payTo.uid, U.ibr); assert.equal(od.payTo.standby, true);
    await go(U.ayoub, 'start', '4321'); notes.length = 0;
    r = await call(F.orderMarkPaid, U.cust, { ref: p3, sender: '0917654321' });
    assert.ok(r.ok, JSON.stringify(r)); od = await docOf(p3);
    assert.deepEqual(od.payTo.uids, [U.ayoub]); assert.equal(od.payTo.standby, undefined); assert.deepEqual(notes.map((n) => n.uid), [U.ayoub, U.ibr]);
    // خرج أيوب والعميل لم يدفع بعد: أرقام المشرف بدل أرقامه، ثم «دفعت» بالكروت تصل إلى المشرف
    const p4 = await timed(U.cust, 'cards', 123);
    await call(F.orderPayInfo, U.cust, { ref: p4 });
    await go(U.ayoub, 'stop'); notes.length = 0;
    r = await call(F.orderPayInfo, U.cust, { ref: p4 });
    assert.deepEqual(r.data.payTo.list.map((x) => x.name), ['ابراهيم', 'ابراهيم']); assert.deepEqual(r.data.payTo.old.map((x) => x.name), ['أيوب']); assert.equal(notesFor(U.ibr).length, 1);
    // دخول قديم للمشرف وحده في المستند: احتياط لا دخول خدمة
    await legacy();
    const p5 = await timed(U.cust2, 'cards', 124);
    r = await call(F.orderPayInfo, U.cust2, { ref: p5 }); assert.equal(r.data.available, true); assert.equal((await docOf(p5)).payTo.standby, true);
    await sup();
    // ونافذة المندوب تقول ذلك: اسم المشرف وحده بلا أرقامه، ويزول حين يبدأ أحد
    const cover = async () => (await call(F.staffDuty, U.ayoub, { action: 'status' })).data.coverName;
    assert.equal(await cover(), 'ابراهيم');
    await go(U.islam, 'start', '5555'); assert.equal(await cover(), ''); await go(U.islam, 'stop');
    step('أرقام المشرف: تظهر حين لا يكون أحد في الخدمة، وتختفي حين يبدأ مندوب');

    // رقماه موقوفان (أو بلا رقم): «لا يوجد مندوب» كما كان، ثم يظهر رقمه إن عاد
    await go(U.islam, 'start', '5555'); await go(U.islam, 'stop');       // تصفير التنبيهات
    await adb.doc('pay_numbers_off/' + U.ibr).set({ off: { '0914444444': NOW + H24, '0924444444': NOW + H24 } });
    assert.equal((await sup()).supervisor.live, false); assert.equal(await cover(), '', 'رقماه موقوفان: لا يظهران، فلا تقول النافذة ذلك');
    const p6 = await timed(U.cust, 'cards', 125);
    notes.length = 0;
    r = await call(F.orderPayInfo, U.cust, { ref: p6 });
    assert.equal(r.data.reason, 'no-staff'); assert.equal((await docOf(p6)).waiting.open, true); assert.equal(notes.length, 1);
    assert.ok(notesFor(U.ibr)[0].message.includes('ذكّر أحد المناديب') && !notesFor(U.ibr)[0].message.includes('ابدأ الخدمة'));
    await adb.doc('pay_numbers_off/' + U.ibr).delete();
    NOW += 30 * MIN;
    r = await call(F.orderPayInfo, U.cust, { ref: p6 }); assert.equal(r.data.available, true); assert.equal(r.data.payBy, NOW + 5 * MIN);
    // خارج أوقات المناوبات (طلب المالك 2026-12-25): أرقام المشرف أيضاً، وسطر واحد له في الليلة، ثم أرقام من يبدأ
    NOW = L(3, 0, D + 1);
    const p7 = await timed(U.cust2, 'cards', 126);
    assert.equal((await sup()).supervisor.live, true);
    notes.length = 0;
    for (let i = 0; i < 2; i++) { r = await call(F.orderPayInfo, U.cust2, { ref: p7 }); assert.deepEqual(r.data.payTo.list.map((x) => x.name), ['ابراهيم', 'ابراهيم']); }
    assert.deepEqual(notes.map((n) => [n.uid, n.title]), [[U.ibr, '🌙 عميل يريد الدفع الآن، وتظهر له أرقامك']]);
    await go(U.osama, 'start', '4321');
    r = await call(F.orderPayInfo, U.cust2, { ref: p7 }); assert.deepEqual(r.data.payTo.list.map((x) => x.name), ['أسامة', 'أسامة']); assert.equal((await sup()).supervisor.live, false);
    await go(U.osama, 'stop');
    // والمشرف بلا رقم: «خارج أوقات العمل» كما كان، وتنبيه له وحده مرة، ولا يصل «منذ 10 دقائق» إلى المدير ليلاً
    await withCfg(noSupNums);
    const p8 = await timed(U.cust, 'cards', 127);
    assert.equal((await sup()).supervisor.live, false);
    notes.length = 0;
    for (let i = 0; i < 2; i++) { r = await call(F.orderPayInfo, U.cust, { ref: p8 }); assert.equal(r.data.reason, 'closed'); assert.deepEqual(r.data.hours, cfg.hours); }
    assert.deepEqual(notes.map((n) => [n.uid, n.title]), [[U.ibr, '🌙 عميل يطلب خارج أوقات العمل']]);
    const toBoss = () => notesFor('OWNER_UID').filter((n) => n.title.includes('لا يوجد مندوب')).length;
    NOW = L(3, 15, D + 1); notes.length = 0; await T.watchTick(); assert.equal(toBoss(), 0);
    // صباحاً: التنبيه يصل رغم تنبيه الليل، والمدير بعد 10 دقائق
    NOW = L(10, 0, D + 1); notes.length = 0;
    r = await call(F.orderPayInfo, U.cust, { ref: p8 }); assert.equal(r.data.reason, 'no-staff'); assert.equal(notesFor(U.ibr).length, 1);
    NOW = L(10, 11, D + 1); notes.length = 0; await T.watchTick(); assert.equal(toBoss(), 1);
    await withCfg({});
    r = await call(F.orderPayInfo, U.cust, { ref: p8 }); assert.equal(r.data.available, true, 'أضاف رقماً: يظهر في الطلب المنتظر');
    step('ليلاً أيضاً تظهر أرقام المشرف حتى يبدأ مندوب؛ وبلا رقم له: «خارج أوقات العمل» ولا تنبيه ليلي للمدير');

    // ---------------------------------------------------------------- إبراهيم مشرف من غير أن يختاره المالك
    const cfgNow = async () => (await adb.doc('pay_config/current').get()).data();
    const ds = (c) => (T.defaultSupervisor(c) || {}).uid || '';
    assert.equal(ds(null), ''); assert.equal(ds({ staff: [{ uid: 'a', name: 'إبراهيم' }, { uid: 'b', name: 'أيوب' }] }), 'a'); assert.equal(ds({ staff: [{ uid: 'a', name: 'أبراهيم' }] }), 'a');
    assert.equal(ds({ staff: [{ uid: 'a', name: 'ابراهيم' }, { uid: 'b', name: 'ابراهيم س' }] }), '', 'اثنان: لا نخمّن');
    assert.equal(ds({ supervisorUid: 'b', staff: [{ uid: 'a', name: 'ابراهيم' }] }), ''); assert.equal(ds({ supervisorSet: true, staff: [{ uid: 'a', name: 'ابراهيم' }] }), '');
    NOW = L(12, 0, D + 3);
    await withCfg({ supervisorUid: '' });
    let c1 = await cfgNow(); assert.equal(c1.supervisorUid, '');
    const savedAt = c1.updatedAt; NOW += 1000;
    v = await sup(); assert.equal(v.isSupervisor, true, 'من أول فتح لنافذته'); assert.equal(v.supervisor.team.length, 3);
    c1 = await cfgNow(); assert.equal(c1.supervisorUid, U.ibr); assert.equal(c1.supervisorSet, true);
    assert.equal(c1.updatedAt, savedAt, 'لوحة المالك المفتوحة تحفظ بلا تعارض');
    await withCfg({ supervisorUid: '' }); await T.watchTick(); assert.equal((await cfgNow()).supervisorUid, U.ibr, 'والمراقب أيضاً');
    await withCfg({ supervisorUid: '', supervisorSet: true });                   // «بلا مشرف» اختيار صريح من المالك
    v = await sup(); assert.equal(v.isSupervisor, false); await T.watchTick(); assert.equal((await cfgNow()).supervisorUid, '');
    step('إبراهيم مشرف تلقائياً، إلا إن اختار المالك غير ذلك');

    // ---------------------------------------------------------------- إدارة الموظفين: ترقية وإلغاء من القائمة
    await withCfg({ supervisorUid: U.ibr, usdtUid: U.ibr });
    const setRole = (uid, role, by, more) => call(F.adminStaffRole, by === undefined ? U.admin : by, Object.assign({ uid, role }, more));
    const custOf = async (u) => (await adb.doc('customers/' + u).get()).data();
    const near2 = T.sameFirstName;
    assert.ok(near2('إسلام', 'اسلام') && near2('اسلام م', 'إسلام') && near2('علي', 'على') && !near2('أيوب', 'أسامة') && !near2('', 'أيوب'));
    await adb.doc('customers/' + U.admin).set({ firstName: 'المدير', phone: '0910000009' });
    await adb.doc('customers/newguy1').set({ firstName: 'سالم', lastName: 'محمد', phone: '0910000001' });
    await adb.doc('customers/newguy2').set({ firstName: 'اسلام', lastName: 'الفيتوري', phone: '0910000002', role: 'user' });
    await adb.doc('customers/newguy3').set({ firstName: 'خالد', lastName: 'علي', phone: '0910000003' }); await adb.doc('banned_accounts/newguy3').set({ uid: 'newguy3' });
    for (const by of [U.cust, U.islam, U.ibr]) assert.equal((await setRole('newguy1', 'staff', by)).code, 'permission-denied', 'للمدير وحده');
    assert.equal((await setRole('newguy1', 'staff', null)).code, 'unauthenticated');
    for (const [u, ro, m] of [['x', 'staff', 'bad-uid'], ['../admins', 'staff', 'bad-uid'], ['newguy1', 'admin', 'bad-role'], ['newguy1', '', 'bad-role'], ['nobody99', 'staff', 'no-account'], [U.admin, 'staff', 'is-admin'], [U.admin, 'customer', 'is-admin'], ['newguy3', 'staff', 'banned']]) assert.equal((await setRole(u, ro)).msg, m, u + ' ' + ro);
    assert.equal((await custOf('newguy1')).role, undefined);
    r = await setRole('newguy1', 'staff'); assert.deepEqual(r.data, { ok: true, name: 'سالم', same: false }); assert.equal((await custOf('newguy1')).role, 'staff');
    assert.equal((await setRole('newguy1', 'staff')).data.same, true);
    r = await setRole('newguy2', 'staff'); assert.equal(r.msg, 'name-taken'); assert.equal(r.details.name, 'إسلام'); assert.equal((await custOf('newguy2')).role, 'user');
    assert.equal((await setRole('newguy2', 'staff', U.admin, { firstName: 'اسلام ف' })).msg, 'name-taken', 'يحتوي الاسم نفسه');
    r = await setRole('newguy2', 'staff', U.admin, { firstName: ' الفيتوري ' }); assert.equal(r.data.name, 'الفيتوري'); assert.deepEqual([(await custOf('newguy2')).firstName, (await custOf('newguy2')).role], ['الفيتوري', 'staff']);
    r = await setRole('newguy2', 'customer'); assert.deepEqual([r.data.same, r.data.offDuty, r.data.numbers], [false, false, false]);

    // إلغاء من في الخدمة: خدمته وأرقامه ورقمه السري دفعة واحدة، وأرصدته كما هي
    await stopAll(); await clear('order_usage');
    await adb.doc('customers/' + U.islam).update({ baseCash: 120.5, duesOwed: 7 }); await adb.doc('pay_numbers_off/' + U.islam).set({ off: { '0911111111': 1 } });
    await go(U.islam, 'start', '5555'); await go(U.ayoub, 'start', '4321');
    const q1 = await timed(U.cust, 'cards', 130); await call(F.orderPayInfo, U.cust, { ref: q1 });
    const before = await cfgNow(); NOW += 1000; notes.length = 0;
    r = await setRole(U.islam, 'customer');
    assert.deepEqual(r.data, { ok: true, name: 'إسلام', same: false, offDuty: true, supervisor: false, usdt: false, numbers: true }); assert.equal(notes.length, 0, 'بلا إشعارات');
    assert.deepEqual(await onNow(), [U.ayoub]); assert.equal((await lastLogOf(U.islam)).endReason, 'removed'); assert.equal((await lastLogOf(U.islam)).end, NOW);
    c1 = await cfgNow(); assert.ok(!c1.staff.some((x) => x.uid === U.islam)); assert.equal(c1.staff.length, before.staff.length - 1); assert.equal(c1.supervisorUid, U.ibr);
    assert.ok(!(await adb.doc('staff_pins/' + U.islam).get()).exists); assert.equal(((await adb.doc('pay_config/pins').get()).data() || {})[U.islam], undefined); assert.ok(!(await adb.doc('pay_numbers_off/' + U.islam).get()).exists);
    c1 = await custOf(U.islam); assert.deepEqual([c1.role, c1.wasStaff, c1.baseCash, c1.duesOwed], ['customer', true, 120.5, 7]);
    assert.equal((await call(F.staffDuty, U.islam, { action: 'status' })).code, 'permission-denied');
    // لوحة مفتوحة قبل الإلغاء: لا تُرجعه، وتُطلب منها القراءة من جديد
    assert.equal((await call(F.payConfigSave, 'OWNER_UID', { config: cfg, loadedAt: before.updatedAt })).code, 'invalid-argument');
    assert.equal((await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, cfg, { staff: cfg.staff.filter((x) => x.uid !== U.islam) }), loadedAt: before.updatedAt })).msg, 'stale');
    // حوّل العميل إلى رقمه قبل الإلغاء: يصل التنبيه إلى المشرف لا إليه
    r = await call(F.orderMarkPaid, U.cust, { ref: q1, net: 'libyana', kind: 'transfer', sender: '0912345678', to: '0911111111' });
    assert.ok(r.ok, JSON.stringify(r)); assert.deepEqual(notes.map((n) => n.uid), [U.ibr]);
    r = await setRole(U.islam, 'customer'); assert.equal(r.data.same, true); assert.equal((await custOf(U.islam)).wasStaff, true);
    // المشرف ومستلم USDT
    r = await setRole(U.ibr, 'customer'); assert.deepEqual([r.data.supervisor, r.data.usdt, r.data.numbers, r.data.offDuty], [true, true, true, false]);
    c1 = await cfgNow(); assert.deepEqual([c1.supervisorUid, c1.usdtUid, c1.supervisorSet], ['', '', true]);
    step('إدارة الموظفين: ترقية بلا تشابه أسماء، وإلغاء يشمل الخدمة والأرقام والرقم السري، والأرصدة كما هي');

    // غُيّر الدور من نسخة قديمة، أو أُوقف الحساب: المراقب يُخرجه من الخدمة
    for (const u of [U.ibr, U.islam]) await adb.doc('customers/' + u).update({ role: 'staff' });
    await withCfg({ supervisorUid: U.ibr, usdtUid: U.ibr });
    await go(U.osama, 'start', '4321'); assert.deepEqual((await onNow()).sort(), [U.ayoub, U.osama].sort());
    await adb.doc('customers/' + U.ayoub).update({ role: 'user' }); await adb.doc('banned_accounts/' + U.osama).set({ uid: U.osama });
    assert.equal((await T.watchTick()).lost, 2); assert.deepEqual(await onNow(), []);
    c1 = await cfgNow(); assert.deepEqual(c1.staff.map((x) => x.uid).sort(), [U.islam, U.osama, U.ibr].sort(), 'الموقوف تبقى أرقامه محفوظة'); assert.equal(c1.supervisorUid, U.ibr);
    assert.ok((await adb.doc('staff_pins/' + U.osama).get()).exists); assert.equal((await T.watchTick()).lost, undefined, 'مرة واحدة');
    await adb.doc('banned_accounts/' + U.ibr).set({ uid: U.ibr }); await T.watchTick();
    c1 = await cfgNow(); assert.deepEqual([c1.supervisorUid, c1.usdtUid, c1.staff.some((x) => x.uid === U.ibr)], ['', '', true], 'مشرف موقوف: لا تظهر أرقامه للعملاء');
    step('من فقد صلاحيته من مكان آخر أو أُوقف حسابه يخرج من الخدمة وحده');

    // المفتاح مطفي = لا صندوق
    await adb.doc('systemSettings/orders').set({ enabled: true, payBox: false });
    r = await call(F.orderPayInfo, U.cust, { ref: o5 });
    assert.equal(r.msg, 'paybox-off');
    step('المفتاح مطفي = الطريقة القديمة');

    passed.forEach((n, i) => console.log('✔ ' + (i + 1) + '. ' + n));
    console.log('ALL ' + passed.length + ' PASSED');
    process.exit(0);
})().catch((e) => { console.error('FAILED after', passed.length, 'steps:', e); process.exit(1); });
