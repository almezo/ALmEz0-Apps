'use strict';
// ملاحظات العملاء (functions/feedback.js): سيرفر العميل مع كل رسالة. المحاكي المحلي فقط (Firestore).
//   npx firebase emulators:exec --project demo-feedback --only firestore "node scripts/feedback.test.cjs"
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Emulator only'); process.exit(1); }
// لا إشعار حقيقي أبداً: خدمة الرسائل بديل يسجّل ما كان سيُرسل
const pushes = [];
const load = Module._load;
Module._load = function (name) {
    if (name === 'firebase-admin/messaging') return { getMessaging: () => ({ send: async (m) => { pushes.push(m); return 'x'; } }) };
    return load.apply(this, arguments);
};
const req = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '../functions')] }));
const { initializeApp, getApps } = req('firebase-admin/app');
const { getFirestore } = req('firebase-admin/firestore');
if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-feedback' });
const db = getFirestore();
const quiet = { info() { }, warn(m, x) { warns.push(m + ' ' + JSON.stringify(x || {})); }, error() { } };
const warns = [];
let ip = '10.0.0.1';
const FB = require('../functions/feedback')({
    AI_ADMIN_UID: 'OWNER_UID', logger: quiet, logClientIp: () => ip, logQuotaCount: async () => 1,
    logResolveUser: async (uid) => ({ uid, name: 'عميل ' + uid, phone: '0910000000', role: 'customer' })
});
const { submitFeedback, adminFeedback } = FB.functions;
const send = (uid, data) => submitFeedback.run({ data, auth: uid ? { uid, token: {} } : null, rawRequest: {} }).then((r) => db.doc('customer_feedback/' + r.id).get()).then((s) => s.data());
const admin = (data) => adminFeedback.run({ data, auth: { uid: 'OWNER_UID', token: {} }, rawRequest: {} });
const movie = (diag) => ({ category: 'request', contentType: 'movie', contentName: '22 BULLETS', issues: ['مترجم عربي'], diag });
const seen = (id, d) => db.doc('player_users/' + id).set(Object.assign({ username: id, active: true, lastSeenMs: Date.now() }, d));
const steps = [];
const step = (n) => { steps.push(n); console.log('ok ' + n); };

(async () => {
    for (const c of ['customer_feedback', 'player_users', 'user_subscriptions', 'admin_security_alerts']) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
    const lastAlert = async () => (await db.collection('admin_security_alerts').get()).docs.map((d) => d.data()).sort((a, b) => b.timestamp - a.timestamp)[0];

    let f = await send('u1', movie({ app: '2.3.7', platform: 'android (tv)', server: 'Nova', serverCode: '002' }));
    assert.deepEqual(f.server, { name: 'سيرفر نوفا', code: '002', source: 'app', others: [] });
    assert.match((await lastAlert()).message, /السيرفر: سيرفر نوفا\n22 BULLETS/);
    assert.match(pushes[pushes.length - 1].data.message, /📡 السيرفر: سيرفر نوفا/);
    step('التطبيق الجديد يرسل السيرفر: يُحفظ ويظهر في الإشعار والنافذة');

    await seen('a1', { lastUid: 'u2', server: 'سيرفر ميجا', serverCode: '005', lastSeenMs: Date.now() - 60000 });
    await seen('a2', { lastUid: 'u2', server: 'سيرفر اكس', serverCode: '001', lastSeenMs: Date.now() - 9e8 });
    f = await send('u2', movie({ app: '2.3.0', platform: 'android (tv)' }));
    assert.deepEqual(f.server, { name: 'سيرفر ميجا', code: '005', source: 'seen', others: ['سيرفر اكس'] });
    assert.match((await lastAlert()).message, /السيرفر: سيرفر ميجا \(وله أيضاً: سيرفر اكس\)/);
    step('النسخة القديمة (2.3.0) لا ترسله: يُعرف من آخر استعمال للمشغل، ومعه بقية سيرفراته');

    ip = '10.0.0.7';
    await seen('b1', { lastUid: '', lastIp: '10.0.0.7', server: 'سيرفر نينجا', serverCode: '006' });
    f = await send('', movie({ app: '2.3.0', platform: 'android' }));
    assert.equal(f.server.name, 'سيرفر نينجا'); assert.equal(f.server.source, 'near');
    await seen('b2', { lastUid: '', lastIp: '10.0.0.7', server: 'سيرفر MH', serverCode: '007' });
    f = await send('', movie({ app: '2.3.0', platform: 'android' }));
    assert.equal(f.server, null);
    assert.match((await lastAlert()).message, /السيرفر: غير معروف/);
    await db.doc('player_users/b2').update({ lastSeenMs: Date.now() - 3600000 });
    f = await send('', movie({}));
    assert.equal(f.server.name, 'سيرفر نينجا');
    step('زائر بلا حساب: من الجهاز نفسه، وعند وجود سيرفرين على العنوان نفسه لا نخمّن');

    ip = '10.0.0.9';
    await db.doc('user_subscriptions/u3_x').set({ uid: 'u3', serverName: 'سيرفر مارفل', updatedAt: Date.now() - 1000 });
    await db.doc('user_subscriptions/u3_y').set({ uid: 'u3', serverName: 'سيرفر مافين', updatedAt: Date.now() - 5000 });
    f = await send('u3', movie({ app: '2.3.0' }));
    assert.deepEqual(f.server, { name: 'سيرفر مارفل', code: '', source: 'saved', others: ['سيرفر مافين'] });
    step('من لم يفتح المشغل بحسابه: من اشتراكه المحفوظ');

    // رسائل قديمة محفوظة قبل هذا التعديل
    await db.doc('customer_feedback/oldoldold01').set({ category: 'request', contentName: 'قديم', uid: 'u2', diag: { app: '2.3.0' }, status: 'new', createdAt: Date.now() - 5e6 });
    await db.doc('customer_feedback/oldoldold02').set({ category: 'request', contentName: 'قديم', uid: 'u9', diag: { app: '2.3.0' }, status: 'new', createdAt: Date.now() - 6e6 });
    await db.doc('customer_feedback/oldoldold03').set({ category: 'bug', text: 'قديم', uid: 'u8', diag: { app: '2.3.0', server: 'سيرفر نوفا' }, status: 'done', createdAt: Date.now() - 7e6 });
    let r = await admin({ action: 'list' });
    const by = (id) => r.items.find((x) => x.id === id);
    assert.equal(by('oldoldold01').server.name, 'سيرفر ميجا');
    assert.equal(by('oldoldold02').server, null);
    assert.equal(by('oldoldold03').server.name, 'سيرفر نوفا');
    assert.equal((await db.doc('customer_feedback/oldoldold01').get()).data().server.name, 'سيرفر ميجا');
    assert.ok((await db.doc('customer_feedback/oldoldold02').get()).data().serverCheckedAt > 0);
    await seen('c9', { lastUid: 'u9', server: 'سيرفر مافين', serverCode: '004' });
    r = await admin({ action: 'list' });
    assert.equal(by('oldoldold02').server, null);
    await db.doc('customer_feedback/oldoldold02').update({ serverCheckedAt: Date.now() - 25 * 3600000 });
    r = await admin({ action: 'list' });
    assert.equal(by('oldoldold02').server.name, 'سيرفر مافين');
    step('الرسائل القديمة: يُملأ سيرفرها عند فتح الصفحة ويُحفظ، ومن لم يُعرف يُعاد البحث عنه بعد يوم');

    f = await send('u1', { category: 'rating', rating: 5, diag: { app: '2.3.7', server: 'سيرفر <b>غريب</b>', serverCode: '123' } });
    assert.equal(f.server.name, 'سيرفر b غريب /b'); assert.equal(f.server.code, '');
    f = await send('', { category: 'idea', text: 'فكرة جميلة', diag: null });
    assert.equal(f.server, null);
    assert.equal(warns.length, 0, warns.join('\n'));
    step('كل نوع من الرسائل، وكود غير معروف، وبلا معلومات جهاز');
    console.log('ALL ' + steps.length + ' PASSED (feedback)');
    process.exit(0);
})().catch((e) => { console.error('FAILED after ' + steps.length + ': ', e); process.exit(1); });
