'use strict';
// مواعيد المناوبات (functions/payments.js: dutyTick): التذكير كل نصف ساعة، الخروج بعد نصف ساعة، السجل اليومي.
// المحاكي المحلي فقط:
//   npx firebase emulators:exec --project demo-small --only firestore "node scripts/duty.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp } = req('firebase-admin/app');
const { getFirestore } = req('firebase-admin/firestore');
initializeApp({ projectId: 'demo-small' });
const adb = getFirestore();
const quiet = { info() { }, warn() { }, error() { } };
const MIN = 60000, H = 60 * MIN;
let NOW = 0, notes = [];
const P = require('../functions/payments')({
    AI_ADMIN_UID: 'OWNER_UID', logger: quiet, now: () => NOW,
    notifyOverride: async (uid, title, message, kind) => {
        notes.push({ uid, title, message, kind });
        return (await adb.collection('broadcast_notifications').add({ targetUid: uid, title, kind })).id;
    }
});
const F = P.functions, T = P._test;
// وقت ليبيا → ms
const L = (h, m, day) => Date.UTC(2027, 0, 5 + (day || 0), h, m || 0) - 2 * H;
async function call(fn, uid, data) {
    try { return { ok: true, data: await fn.run({ data, auth: uid ? { uid, token: {} } : null, rawRequest: {} }) }; }
    catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const passed = [];
const step = (n) => { passed.push(n); };

(async () => {
    // ---------------------------------------------------------------- أدوات خالصة
    const S3 = [{ start: '09:00', end: '15:00' }, { start: '15:00', end: '21:00' }, { start: '21:00', end: '02:00' }];
    const c3 = { shifts: S3 };
    const starts = (c) => T.shiftTimes(c).map((s) => s.a / 60).join();
    const off = (c, h, m, d) => { const x = T.autoOffAt(c, L(h, m, d)); return new Date(x + 2 * H).toISOString().slice(8, 16); };
    assert.equal(starts(c3), '9,15,21'); assert.deepEqual(T.dayHours(c3), { start: '09:00', end: '02:00' });
    // رمضان: ترتيب الكتابة لا يهم، وفراغ الإفطار ليس من ساعات العمل، وما بعد منتصف الليل من يوم العمل نفسه
    const ram = { shifts: [{ start: '01:00', end: '04:00' }, { start: '21:00', end: '01:00' }, { start: '10:00', end: '16:00' }] };
    assert.equal(starts(ram), '10,21,1'); assert.deepEqual(T.dayHours(ram), { start: '10:00', end: '04:00' });
    assert.deepEqual([[15, 59], [16, 0], [20, 59], [21, 0], [3, 59], [4, 0]].map(([h, m]) => T.inHours(ram, L(h, m))), [true, false, false, true, true, false]);
    assert.equal(T.workDayStart(ram, L(3, 0, 1)), L(10, 0)); assert.equal(T.workDayStart(ram, L(10, 0, 1)), L(10, 0, 1)); assert.equal(T.workDayStart(c3, L(8, 59, 1)), L(9, 0));
    // اليوم كله، وإعدادات قديمة بلا مناوبات، ومناوبات متداخلة
    const all = { shifts: [{ start: '08:00', end: '16:00' }, { start: '16:00', end: '00:00' }, { start: '00:00', end: '08:00' }] };
    assert.equal(starts(all), '8,16,0'); assert.deepEqual(T.dayHours(all), { start: '08:00', end: '08:00' }); assert.ok([0, 7, 8, 23].every((h) => T.inHours(all, L(h, 30))));
    assert.equal(starts({ shifts: [], hours: { start: '10:00', end: '22:00' } }), '10'); assert.equal(T.dayHours({}), null); assert.equal(T.dayHours(null), null);
    const over = { shifts: [{ start: '09:00', end: '16:00' }, { start: '15:00', end: '21:00' }] };
    assert.deepEqual(T.dayHours(over), { start: '09:00', end: '21:00' }); assert.equal(T.currentShift(over, L(15, 30)).a, 900, 'المتداخلتان: الأحدث');
    assert.equal(T.currentShift(c3, L(14, 59)).from, L(9, 0)); assert.equal(T.currentShift(c3, L(15, 0)).from, L(15, 0)); assert.equal(T.currentShift(c3, L(1, 0, 1)).from, L(21, 0)); assert.equal(T.currentShift(c3, L(2, 0)), null);
    // متى تتوقف خدمته وحدها
    assert.equal(off(c3, 9, 5), '05T15:30', 'إسلام: 3:30'); assert.equal(off(c3, 8, 10), '05T15:30', 'بدأ قبل موعده بـ50 دقيقة'); assert.equal(off(c3, 13, 50), '05T15:30');
    assert.equal(off(c3, 14, 20), '05T21:30', 'جاء مبكراً لمناوبة العصر'); assert.equal(off(c3, 21, 0), '06T02:30'); assert.equal(off(c3, 1, 30), '05T02:30');
    assert.equal(off(c3, 2, 10), '05T09:30', 'بدأ بعد الإغلاق: إلى المناوبة التالية'); assert.equal(off(ram, 10, 0), '05T16:30', 'قبل الإفطار'); assert.equal(off(ram, 17, 0), '05T21:30');
    assert.equal(off(over, 9, 5), '05T16:30', 'المتداخلتان: نهاية مناوبته هو'); assert.equal(off({ hours: { start: '09:00', end: '02:00' } }, 9, 0), '05T23:00', '14 ساعة حد أقصى');
    assert.deepEqual([0, 90, 570, 720, 900, 1260].map(T.hourText), ['12:00 ليلاً', '1:30 ليلاً', '9:30 صباحاً', '12:00 ظهراً', '3:00 مساءً', '9:00 مساءً']);
    // حفظ الإعدادات: الساعات من المناوبات وحدها، وبلا أسماء
    const raw = { staff: [{ uid: 'aaaaaa', name: 'أ' }], hours: { start: '12:00', end: '13:00' }, shifts: ram.shifts.map((s) => Object.assign({ uids: ['aaaaaa'] }, s)) };
    const n1 = T.normalizeConfig(raw);
    assert.deepEqual(n1.hours, { start: '10:00', end: '04:00' }); assert.deepEqual(n1.shifts[0], { start: '01:00', end: '04:00', uids: [] }); assert.equal(n1.remind, true);
    assert.equal(T.normalizeConfig(Object.assign({}, raw, { remind: false })).remind, false);
    assert.throws(() => T.normalizeConfig(Object.assign({}, raw, { shifts: [{ start: '09:00', end: '09:00' }] }))); assert.throws(() => T.normalizeConfig({ shifts: [] }));
    assert.deepEqual(T.normalizeConfig({ hours: { start: '09:00', end: '02:00' }, shifts: [] }).hours, { start: '09:00', end: '02:00' }, 'لوحة أقدم بلا مناوبات');
    step('المواعيد: ترتيب المناوبات، رمضان والفراغ، اليوم كله، المتداخلة، ومتى تتوقف كل خدمة');

    // ---------------------------------------------------------------- إعداد
    const U = { islam: 'uidIslam', ayoub: 'uidAyoub', osama: 'uidOsama', ibr: 'uidIbrahim' };
    const NAMES = { islam: 'إسلام', ayoub: 'أيوب', osama: 'أسامة', ibr: 'ابراهيم' };
    for (const k of Object.keys(U)) await adb.doc('customers/' + U[k]).set({ role: 'staff', firstName: NAMES[k], phone: '0910000000' });
    const base = {
        supervisorUid: U.ibr, supervisorSet: true, hours: { start: '09:00', end: '02:00' }, shifts: S3, manager: {},
        staff: Object.keys(U).map((k, i) => ({ uid: U[k], name: NAMES[k], libyana: ['092111111' + i], madar: [] }))
    };
    const save = async (more) => { const r = await call(F.payConfigSave, 'OWNER_UID', { config: Object.assign({}, base, more || {}) }); assert.ok(r.ok, JSON.stringify(r)); };
    NOW = L(6, 0);
    await save();
    for (const k of Object.keys(U)) assert.ok((await call(F.adminSetStaffPin, 'OWNER_UID', { uid: U[k], pin: '1234' })).ok);
    const wipe = async (c) => { for (const d of (await adb.collection(c).get()).docs) await d.ref.delete(); };
    const reset = async () => { for (const c of ['duty', 'duty_log', 'duty_alerts', 'broadcast_notifications']) await wipe(c); };
    const at = (h, m, d) => { NOW = L(h, m, d); notes = []; };
    const tick = async (h, m, d) => { at(h, m, d); return T.dutyTick(); };
    const go = async (k, action, h, m, d) => { at(h, m, d); const r = await call(F.staffDuty, U[k], { action, pin: '1234' }); assert.ok(r.ok, k + ' ' + action + ' ' + JSON.stringify(r)); };
    const who = (kind) => notes.filter((n) => n.kind === (kind || 'duty_remind')).map((n) => Object.keys(U).find((k) => U[k] === n.uid)).sort().join();
    const sup = () => notes.filter((n) => n.uid === U.ibr).map((n) => n.title);
    const inbox = async () => (await adb.collection('broadcast_notifications').where('kind', '==', 'duty_remind').get()).docs.map((d) => Object.keys(U).find((k) => U[k] === d.data().targetUid)).sort().join();
    const onNow = async () => T.dutyList((await adb.doc('duty/current').get()).data()).map((x) => Object.keys(U).find((k) => U[k] === x.uid)).join();
    const lastEnd = async (k) => (await adb.collection('duty_log').where('uid', '==', U[k]).get()).docs.map((d) => d.data()).sort((a, b) => b.start - a.start)[0];

    // ---------------------------------------------------------------- مثال المالك: إسلام صباحاً، أيوب عصراً، أسامة ليلاً
    await tick(8, 59); assert.equal(notes.length, 0, 'قبل الموعد');
    let r = await tick(9, 0);
    assert.equal(who(), 'ayoub,islam,osama', 'الصباح للثلاثة'); assert.equal(notes.length, 3, 'ولا شيء لإبراهيم'); assert.equal(r.reminded, 3);
    assert.deepEqual([notes[0].title, notes[0].message], ['⏰ حان موعد الخدمة: 9:00 صباحاً', 'إن كانت هذه مناوبتك فابدأ الخدمة الآن.']);
    for (const m of [1, 4, 5, 29]) { await tick(9, m); assert.equal(notes.length, 0, '9:' + m); }
    await tick(9, 30); assert.equal(who(), 'ayoub,islam,osama'); assert.equal(notes[0].title, '⏰ لم يبدأ أحد مناوبة 9:00 صباحاً');
    assert.deepEqual(sup(), ['⏰ لم يبدأ أحد مناوبة 9:00 صباحاً'], 'المشرف: سطر واحد بعد نصف ساعة'); assert.equal(await inbox(), 'ayoub,islam,osama', 'تذكير واحد في كل صندوق: الأحدث');
    await tick(10, 0); assert.equal(who(), 'ayoub,islam,osama'); assert.deepEqual(sup(), []);
    await go('islam', 'start', 10, 10); assert.equal(await inbox(), '', 'بدأ أحدهم: يختفي التذكير فوراً');
    await tick(10, 30); await tick(11, 0); assert.equal(notes.length, 0);
    step('الصباح: تذكير للثلاثة كل نصف ساعة، ويتوقف لحظة يبدأ أحدهم');

    r = await tick(15, 0); assert.equal(who(), 'ayoub,osama', 'العصر لاثنين، ولا شيء لإسلام'); assert.equal(await onNow(), 'islam'); assert.equal(r.autoOff, 0);
    await tick(15, 29); assert.equal(notes.length, 0); assert.equal(await onNow(), 'islam', 'مهلة نصف ساعة');
    r = await tick(15, 30);
    assert.equal(r.autoOff, 1); assert.equal(await onNow(), ''); assert.equal(who(), 'ayoub,osama');
    assert.deepEqual(notes.filter((n) => n.uid === U.islam).map((n) => [n.title, n.message, n.kind]), [['⏹️ انتهت مناوبتك، وتوقفت خدمتك', 'إن كنت ستكمل العمل فابدأ الخدمة من جديد.', 'duty']]);
    assert.deepEqual(sup(), ['⏹️ توقفت خدمة إسلام تلقائياً، ولا أحد في الخدمة الآن'], 'سطر واحد لا سطران');
    assert.deepEqual([(await lastEnd('islam')).endReason, (await lastEnd('islam')).end], ['auto', L(15, 30)]);
    await tick(16, 0); assert.equal(who(), 'ayoub,osama'); assert.deepEqual(sup(), []);
    await go('ayoub', 'start', 16, 5); assert.equal(await inbox(), '');
    await go('ayoub', 'stop', 18, 0); for (const [h, m] of [[18, 0], [18, 30], [20, 30]]) { await tick(h, m); assert.equal(who(), '', 'عمل في هذه المناوبة ثم أوقف: لا يُطلب من أسامة أن يكملها'); }
    step('العصر: التذكير لأيوب وأسامة، وإسلام يخرج وحده 3:30');

    await tick(21, 0); assert.equal(who(), 'osama', 'الليل لواحد');
    await tick(21, 30); assert.equal(who(), 'osama'); assert.deepEqual(sup(), ['⏰ لم يبدأ أحد مناوبة 9:00 مساءً']);
    await go('osama', 'start', 21, 40);
    for (const [h, m] of [[22, 0], [23, 30], [0, 0], [2, 0], [2, 29]]) { await tick(h, m, h < 9 ? 1 : 0); assert.equal(notes.length, 0, h + ':' + m); }
    assert.equal(await onNow(), 'osama');
    r = await tick(2, 30, 1); assert.equal(r.autoOff, 1); assert.equal(await onNow(), ''); assert.deepEqual(sup(), ['⏹️ توقفت خدمة أسامة تلقائياً'], 'بعد الإغلاق: لا يُنتظر أحد');
    for (const h of [3, 5, 8]) { await tick(h, 0, 1); assert.equal(notes.length, 0); }
    await tick(9, 0, 1); assert.equal(who(), 'ayoub,islam,osama', 'يوم جديد: الثلاثة من جديد');
    step('الليل: التذكير لأسامة وحده، ويخرج 2:30، ثم يوم جديد');

    // ---------------------------------------------------------------- حالات أخرى
    // زميله بدأ وهو نسي الإيقاف: يخرج هو وحده
    await reset(); await go('islam', 'start', 9, 0, 2); await go('ayoub', 'start', 15, 5, 2);
    await tick(15, 30, 2); assert.equal(await onNow(), 'ayoub'); assert.equal(who(), ''); assert.deepEqual(sup(), ['⏹️ توقفت خدمة إسلام تلقائياً']);
    await tick(21, 0, 2); assert.equal(who(), 'osama'); await tick(21, 30, 2); assert.equal(await onNow(), ''); assert.equal(who(), 'osama');
    // جاء مبكراً: لا تذكير، وتبقى خدمته إلى نهاية مناوبته
    await reset(); await go('islam', 'start', 9, 0, 3); await go('ayoub', 'start', 14, 40, 3);
    await tick(15, 0, 3); assert.equal(notes.length, 0); await tick(15, 30, 3); assert.equal(await onNow(), 'ayoub'); await tick(21, 29, 3); assert.equal(await onNow(), 'ayoub'); await tick(21, 30, 3); assert.equal(await onNow(), '');
    // أكمل إسلام بعد خروجه: يبدأ من جديد، فيتوقف التذكير
    await reset(); await go('islam', 'start', 9, 0, 4); await tick(15, 30, 4); await go('islam', 'start', 15, 32, 4);
    await tick(16, 0, 4); assert.equal(who(), ''); assert.equal(await onNow(), 'islam'); await tick(21, 0, 4); assert.equal(who(), 'ayoub,osama');
    // ضغطة خاطئة (3 دقائق): لا تُحسب عملاً
    await reset(); await go('islam', 'start', 9, 2, 5); await go('islam', 'stop', 9, 5, 5); await tick(9, 30, 5); assert.equal(who(), 'ayoub,islam,osama');
    // عملوا جميعاً قبل الليل: من لم يعمل في المناوبة السابقة
    await reset(); await go('islam', 'start', 9, 0, 6); await go('islam', 'stop', 14, 0, 6);
    for (const k of ['ayoub', 'osama']) { await go(k, 'start', 15, 0, 6); await go(k, 'stop', 20, 0, 6); }
    await tick(21, 0, 6); assert.equal(who(), 'islam');
    // لم يعمل أحد صباحاً: العصر للثلاثة
    await reset(); await tick(15, 0, 7); assert.equal(who(), 'ayoub,islam,osama');
    // بدأ بعد الإغلاق وبقي إلى الصباح: التذكير لغيره، ويخرج 9:30
    await reset(); await go('osama', 'start', 2, 10, 8); await tick(9, 0, 8); assert.equal(who(), 'ayoub,islam'); assert.equal(await onNow(), 'osama');
    await tick(9, 30, 8); assert.equal(await onNow(), ''); assert.equal(who(), 'ayoub,islam', 'عمل إلى الآن: لا يُذكَّر');
    // خدمة مفتوحة في السجل بلا صاحب (خلل قديم) لا تُحسب
    await reset(); await adb.doc('duty_log/ghost').set({ uid: U.islam, name: 'إسلام', start: L(9, 0, 9), end: null }); await tick(15, 0, 9); assert.equal(who(), 'ayoub,islam,osama');
    step('زميله بدأ، وجاء مبكراً، وأكمل بعد خروجه، وضغطة خاطئة، وعملوا جميعاً، وبقي من الليل');

    // تشغيل متأخر، وتشغيلان معاً
    await reset(); await tick(15, 6, 10); assert.equal(who(), '', 'فات الموعد: ينتظر نصف الساعة التالية'); await tick(15, 34, 10); assert.equal(who(), 'ayoub,islam,osama');
    await reset(); at(15, 0, 11); await Promise.all([T.dutyTick(), T.dutyTick(), T.dutyTick()]); assert.equal(notes.length, 3, 'مرة واحدة');
    // بدأ أحدهم من غير أن يختفي التذكير (تعارض): الدقيقة التالية تزيله
    await adb.doc('duty/current').set(T.dutyDoc([{ uid: U.ayoub, name: 'أيوب', since: L(15, 1, 11), logId: 'z' }], {})); await tick(15, 2, 11); assert.equal(await inbox(), '');
    // انتهت المناوبة ولم يبدأ أحد: يختفي آخر تذكير
    await reset(); await tick(1, 30, 12); assert.equal(await inbox(), 'ayoub,islam,osama'); await tick(2, 0, 12); assert.equal(await inbox(), ''); assert.equal(notes.length, 0);
    step('تشغيل متأخر أو متكرر، وتنظيف التذكيرات القديمة');

    // ---------------------------------------------------------------- المدير يغيّر المواعيد (رمضان)
    await reset(); await save({ shifts: [{ start: '10:30', end: '16:00' }, { start: '21:00', end: '01:00' }, { start: '01:00', end: '04:00' }] });
    assert.deepEqual((await adb.doc('pay_config/current').get()).data().hours, { start: '10:30', end: '04:00' });
    await tick(9, 0, 13); assert.equal(notes.length, 0); await tick(10, 30, 13); assert.equal(who(), 'ayoub,islam,osama'); assert.equal(notes[0].title, '⏰ حان موعد الخدمة: 10:30 صباحاً');
    await go('islam', 'start', 10, 40, 13); await tick(16, 0, 13); assert.equal(who(), ''); await tick(16, 30, 13); assert.equal(await onNow(), '', 'فراغ الإفطار: يخرج بعد نصف ساعة ولا تذكير'); assert.equal(who(), '');
    await tick(21, 0, 13); assert.equal(who(), 'ayoub,osama'); await go('ayoub', 'start', 21, 5, 13); await tick(1, 0, 14); assert.equal(who(), 'osama', 'بعد منتصف الليل: يوم العمل نفسه');
    // إيقاف التذكير: لا إشعار لأحد، والخروج التلقائي يبقى. ولوحة أقدم لا تعيد تشغيله
    await reset(); await save({ remind: false }); await tick(9, 0, 15); await tick(9, 30, 15); assert.equal(notes.length, 0);
    await go('islam', 'start', 9, 40, 15); await tick(15, 30, 15); assert.equal(await onNow(), ''); assert.equal(who(), '');
    await save(); assert.equal((await adb.doc('pay_config/current').get()).data().remind, false, 'لوحة أقدم لا ترسل المفتاح'); await save({ remind: true }); assert.equal((await adb.doc('pay_config/current').get()).data().remind, true);
    // أُوقف التذكير وعليه تذكير ظاهر: يختفي
    await reset(); await tick(9, 0, 16); assert.equal(await inbox(), 'ayoub,islam,osama'); await save({ remind: false }); await tick(9, 1, 16); assert.equal(await inbox(), ''); await save({ remind: true });
    step('المدير يغيّر المواعيد أو يوقف التذكير: كل شيء يتبعها');

    // ---------------------------------------------------------------- المشرف، ومن خارج القائمة
    await reset(); await save({ supervisorUid: '' }); await tick(9, 0, 17); await tick(9, 30, 17);
    assert.equal(who(), 'ayoub,ibr,islam,osama', 'بلا مشرف: كل من في القائمة'); assert.deepEqual(notes.filter((n) => n.uid === 'OWNER_UID').map((n) => n.title), ['⏰ لم يبدأ أحد مناوبة 9:00 صباحاً']);
    await reset(); await save({ staff: base.staff.filter((s) => s.uid !== U.osama) }); await tick(9, 0, 18); assert.equal(who(), 'ayoub,islam');
    await reset(); await save({ staff: base.staff.filter((s) => s.uid === U.ibr) }); await tick(9, 0, 19); await tick(9, 30, 19); assert.equal(notes.length, 0, 'لا مناديب: لا تذكير ولا تنبيه تأخير');
    await wipe('pay_config'); r = await tick(9, 0, 20); assert.equal(r.skipped, true, 'النظام غير مضبوط');
    await save();
    step('بلا مشرف، ومندوب خارج القائمة، وبلا إعدادات');

    // ---------------------------------------------------------------- سجل الخدمة: يوم العمل الحالي وحده
    await reset();
    await go('islam', 'start', 9, 0, 21); await go('islam', 'stop', 15, 0, 21); await go('osama', 'start', 21, 0, 21);
    for (let i = 0; i < 3; i++) await adb.doc('sale_duty/s' + i).set({ onDuty: false });
    const rows = async () => (await adb.collection('duty_log').get()).docs.map((d) => d.data().name).sort().join();
    NOW = L(1, 0, 22); await T.watchTick(); assert.equal(await rows(), 'أسامة,إسلام', 'بعد منتصف الليل: يوم العمل نفسه'); assert.equal((await adb.collection('sale_duty').get()).size, 0, 'بقايا القسم الملغى');
    await tick(2, 30, 22); NOW = L(8, 30, 22); await T.watchTick(); assert.equal(await rows(), 'أسامة,إسلام');
    await go('ayoub', 'start', 8, 40, 22); NOW = L(9, 0, 22); await T.watchTick(); assert.equal(await rows(), 'أيوب', 'بداية يوم العمل: يُمسح ما قبله، ومن جاء مبكراً يبقى');
    // خدمة لم تنته بعد لا تُمسح
    await reset(); await go('osama', 'start', 3, 0, 23); NOW = L(9, 5, 23); await T.watchTick(); assert.equal(await rows(), 'أسامة'); await tick(9, 30, 23); await T.watchTick(); assert.equal(await rows(), '');
    step('سجل الخدمة يومي: يُمسح مع بداية يوم العمل، إلا خدمة لم تنته');

    passed.forEach((n, i) => console.log('✔ ' + (i + 1) + '. ' + n));
    console.log('ALL ' + passed.length + ' PASSED');
    process.exit(0);
})().catch((e) => { console.error('FAILED after', passed.length, 'steps:', e); process.exit(1); });
