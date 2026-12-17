// node scripts/temporary-lockout-test.cjs — isolated project, local Firestore emulator only.
'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const path = require('node:path');
const net = require('node:net');
const fs = require('node:fs');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const local = createRequire(path.join(__dirname, '../functions/index.js'));
const host = '127.0.0.1';
const project = 'demo-mz-temp-lockout';

async function test() {
    const folder = path.join(require('node:os').homedir(), '.cache/firebase/emulators');
    const jar = fs.readdirSync(folder).find(name => /^cloud-firestore-emulator-v.*\.jar$/.test(name));
    assert(jar, 'Install the Firestore emulator first');
    const probe = net.createServer();
    await new Promise(resolve => probe.listen(0, host, resolve));
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    const em = spawn('java', ['-jar', path.join(folder, jar), '--host', host, '--port', String(port), '--project_id', project],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let output = '';
    em.stderr.on('data', d => { output = (output + d).slice(-1200); });
    try {
        const endpoint = host + ':' + port;
        for (let i = 0; i < 100; i++) {
            if (em.exitCode !== null) throw new Error(output);
            try { await fetch('http://' + endpoint); break; } catch (_) { await wait(150); }
            if (i === 99) throw new Error('Emulator did not start: ' + output);
        }
        process.env.FIRESTORE_EMULATOR_HOST = endpoint;
        process.env.GCLOUD_PROJECT = project;
        process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: project });
        delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
        local('firebase-admin/messaging').Messaging.prototype.send = async () => 'local-test';
        const api = local('./index.js');
        const db = local('firebase-admin/firestore').getFirestore();
        const locks = db.collection('security_lockouts');
        const admin = { uid: 'test-admin' };
        await db.doc('admins/test-admin').set({ name: 'Local admin' });
        const rawRequest = { socket: { remoteAddress: '192.0.2.9' } };
        const guard = (action, hw = 'sample') => api.loginGuard.run({
            rawRequest, data: { action, hw, phone: '0000000000' }
        });
        const lift = (data, auth = admin) => api.liftTemporaryLockout.run({ auth, data, rawRequest });
        const fail = async () => { await guard('fail'); await guard('fail'); return guard('fail'); };
        const device = locks.doc('hw_sample');
        const network = locks.doc('ip_192_0_2_9');
        const read = async ref => (await ref.get()).data();
        const request = async ref => {
            const { lockedUntil, caseCode } = await read(ref);
            return { key: ref.id, scope: ref === device ? 'device' : 'network', lockedUntil, caseCode };
        };
        for (const seconds of [60, 300, 600, 1800, 3600, 86400]) {
            const state = await fail();
            assert.equal(state.remainingSeconds, seconds);
            assert.match(state.caseCode, /^MZ-[A-F0-9]{10}$/);
            assert.equal((await guard('check')).caseCode, state.caseCode);
            assert.equal((await read(device)).phone, undefined);
            await device.update({ lockedUntil: Date.now() - 100 });
        }
        console.log('PASS six tiers, support references, device privacy');
        const old = await request(device);
        await assert.rejects(lift(old), { code: 'failed-precondition' });
        await device.set({ attempts: 0, tierIndex: 1, lockedUntil: Date.now() - 10 });
        await network.set({ attempts: 0 });
        await fail();
        const req = await request(device);
        await assert.rejects(lift(req, null), { code: 'unauthenticated' });
        await assert.rejects(lift(req, { uid: 'customer' }), { code: 'permission-denied' });
        await assert.rejects(lift({ ...req, scope: 'network' }), { code: 'invalid-argument' });
        await assert.rejects(lift({ ...req, caseCode: 'stale' }), { code: 'failed-precondition' });
        await assert.rejects(lift({ ...req, lockedUntil: req.lockedUntil + 1 }), { code: 'failed-precondition' });
        await device.update({ isPermanent: true });
        await assert.rejects(lift(req), { code: 'failed-precondition' });
        assert.equal((await read(device)).isPermanent, true);
        await device.update({ isPermanent: false });
        assert.equal((await db.collection('activity_logs').get()).size, 0);
        console.log('PASS expired, guest, non-admin, wrong scope, stale, permanent');
        const simultaneous = await Promise.allSettled([lift(req), lift(req)]);
        assert.equal(simultaneous.filter(r => r.status === 'fulfilled').length, 1);
        assert.equal(simultaneous.find(r => r.status === 'rejected').reason.code, 'failed-precondition');
        assert.equal((await read(device)).tierIndex, 0);
        assert.equal((await guard('check')).locked, false);
        const audit = await db.collection('activity_logs').get();
        assert.equal(audit.size, 1);
        assert.equal(audit.docs[0].data().user.uid, admin.uid);
        assert.equal(audit.docs[0].data().details.caseCode, req.caseCode);
        console.log('PASS concurrent releases, single audit, reset');
        await network.update({ attempts: 17 });
        const dual = await fail();
        assert.equal(dual.lockScope, 'network');
        assert.equal(dual.remainingSeconds, 600);
        await lift(await request(device));
        assert.equal((await guard('check')).lockScope, 'network');
        await lift(await request(network));
        assert.equal((await guard('check')).locked, false);
        await fail();
        assert.equal((await guard('check')).lockScope, 'device');
        await network.update({ status: 'active', lockedUntil: Date.now() + 600000 });
        await lift(await request(network));
        assert.equal((await guard('check')).lockScope, 'device');
        console.log('PASS independent device and network releases');
        await db.terminate();
    } finally {
        em.kill();
    }
}
test().then(() => process.exit(0)).catch(err => { console.error(err); process.exit(1); });
