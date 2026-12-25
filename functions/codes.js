/**
 * أكواد شركات التوزيع (المظلة / انيس / بوينت / Bn+ ...).
 *
 * - المدير ينتج الأكواد من لوحته (مبيعات الشركات ← أكواد الشركات) فتُحفظ هنا ويُنزَّل ملف إكسل
 *   بنفس أعمدة ملفاته القديمة، أو يستورد ملفات الإكسل القديمة فتُحفظ أكوادها كما هي.
 * - المندوب يتحقق من الكود الذي أرسله الزبون (صحيح / مستعمل / موقوف / غير موجود)، ثم يستعمله:
 *   تُسجَّل المبيعة ويُحرق الكود في معاملة واحدة، فلا يُستعمل الكود مرتين ولا تضيع مبيعة.
 * - لو حُذفت المبيعة يرجع الكود صالحاً (مع بقاء أثر في سجله).
 *
 * الأكواد نفسها مغلقة أمام الأجهزة (firestore.rules): القراءة والكتابة من هنا فقط، مع حد
 * لمحاولات التحقق لكل مندوب حتى لا تُخمَّن الأرقام.
 *
 * الكود = علامة الشركة (AS) + رمز الموزع (UM) + رمز السيرفر (X) + 12 رقماً عشوائياً + المدة (3m).
 * معرّف الوثيقة = الكود بحروف كبيرة بلا مسافات، فيُقبل الكود بأي حالة أحرف.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const crypto = require("crypto");

const CODES = "company_codes";
const BATCHES = "company_code_batches";
const SETTINGS = "company_code_settings";
const RATE = "company_code_rate";

/** القيم الافتراضية إلى أن يحفظ المدير إعداداته (نفس ما في ملفات الشركات). */
const DEFAULT_SETTINGS = {
    brand: "AS",
    vipCompanyPct: 6,
    companies: {
        UM: { label: "المظلة", method: "المظلة" },
        NS: { label: "انيس", method: "انيس" },
        PT: { label: "بوينت", method: "بوينت" },
        BN: { label: "Bn+", method: "Bn+" }
    },
    servers: {
        X: { label: "سيرفر اكس", category: "iptv", product: "", prices: { "3m": 40, "6m": 70, "12m": 120 } },
        N: { label: "سيرفر نوفا", category: "iptv", product: "", prices: { "3m": 35, "6m": 60, "12m": 100 } },
        MR: { label: "سيرفر مارفل", category: "iptv", product: "", prices: { "3m": 35, "6m": 65, "12m": 115 } },
        MV: { label: "سيرفر مافين", category: "iptv", product: "", prices: { "3m": 35, "6m": 60, "12m": 95 } },
        MG: { label: "سيرفر ميجا", category: "iptv", product: "", prices: { "3m": 35, "6m": 65, "12m": 115 } },
        NIN: { label: "سيرفر نينجا", category: "iptv", product: "", prices: {} },
        MH: { label: "سيرفر MH", category: "iptv", product: "", prices: { "3m": 45, "6m": 75, "12m": 130 } },
        VIP1: { label: "VIP1", category: "vip", product: "", prices: {} },
        VIP2: { label: "VIP2", category: "vip", product: "", prices: {} }
    }
};

/** المدد: اسمها للعرض، واسمها في نموذج المبيعة حسب نوع المنتج. */
const DURATIONS = {
    "1m": { months: 1, label: "شهر", iptv: "", vip: "شهر واحد" },
    "3m": { months: 3, label: "3 أشهر", iptv: "3 أشهر", vip: "3 أشهر" },
    "6m": { months: 6, label: "6 أشهر", iptv: "6 أشهر", vip: "6 أشهر" },
    "12m": { months: 12, label: "سنة", iptv: "12 شهر", vip: "سنة واحدة" }
};
const DURATION_ORDER = ["1m", "3m", "6m", "12m"];

const MAX_GENERATE = 2000;     // في الضغطة الواحدة
const MAX_IMPORT_ROWS = 1000;  // في النداء الواحد (المتصفح يقسّم الملفات الكبيرة)
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_CHECKS = 80;
const RATE_MAX_MISSES = 12;
const RATE_BLOCK_MS = 30 * 60 * 1000;

module.exports = function (deps) {
    const { AI_ADMIN_UID, logger } = deps;
    const db = () => getFirestore();

    // ------------------------------------------------------------------ أدوات

    /** الكود كما يكتبه أي أحد → معرّف الوثيقة: أرقام عربية → لاتينية، بلا مسافات أو شرطات، حروف كبيرة. */
    function normalizeCode(v) {
        const s = String(v == null ? "" : v)
            .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
            .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06F0))
            .replace(/[\s​-‏‪-‮⁦-⁩﻿\-_.·]/g, "")
            .toUpperCase();
        return /^[A-Z0-9]{8,40}$/.test(s) ? s : "";
    }

    function tag(v, n) {
        const s = String(v == null ? "" : v).trim().toUpperCase();
        return new RegExp("^[A-Z0-9]{1," + (n || 8) + "}$").test(s) ? s : "";
    }

    function line(v, n) {
        return String(v == null ? "" : v)
            .replace(/[\u0000-\u001f\u007f<>]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, n);
    }

    function money(v) {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : null;
    }

    function durKey(v) {
        const s = String(v == null ? "" : v).trim().toLowerCase();
        return /^\d{1,2}m$/.test(s) ? s : "";
    }

    function ms(ts) {
        return ts && typeof ts.toMillis === "function" ? ts.toMillis() : null;
    }

    async function loadSettings() {
        const snap = await db().collection(SETTINGS).doc("main").get();
        const d = snap.exists ? snap.data() || {} : {};
        return {
            brand: tag(d.brand, 4) || DEFAULT_SETTINGS.brand,
            vipCompanyPct: Number.isFinite(Number(d.vipCompanyPct)) ? Number(d.vipCompanyPct) : DEFAULT_SETTINGS.vipCompanyPct,
            vipFrom: d.vipFrom || null,
            companies: d.companies && typeof d.companies === "object" ? d.companies : DEFAULT_SETTINGS.companies,
            servers: d.servers && typeof d.servers === "object" ? d.servers : DEFAULT_SETTINGS.servers
        };
    }

    async function whoIs(request) {
        if (!request.auth) throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
        const uid = request.auth.uid;
        const [adminSnap, custSnap] = await Promise.all([
            uid === AI_ADMIN_UID ? null : db().collection("admins").doc(uid).get(),
            db().collection("customers").doc(uid).get()
        ]);
        const c = custSnap.exists ? custSnap.data() || {} : {};
        const isAdmin = uid === AI_ADMIN_UID || !!(adminSnap && adminSnap.exists);
        const isStaff = c.role === "staff";
        const name = line(c.firstName || c.name || c.phone || (isAdmin ? "المدير" : "مندوب"), 40);
        return { uid, isAdmin, isStaff, name };
    }

    async function requireAdmin(request) {
        const who = await whoIs(request);
        if (!who.isAdmin) throw new HttpsError("permission-denied", "هذه العملية للمدير فقط.");
        return who;
    }

    async function requireStaff(request) {
        const who = await whoIs(request);
        if (!who.isAdmin && !who.isStaff) throw new HttpsError("permission-denied", "هذه العملية للمناديب فقط.");
        return who;
    }

    /** منع البيع خارج الخدمة (pay_config/current.saleNeedsDuty، طلب المالك 2026-12-25): مثل firestore.rules للمبيعات
     *  العادية. المدير والمشرف مستثنيان؛ النظام غير مفعّل أو المفتاح مطفأ = لا منع. */
    async function requireOnDutyForSale(who) {
        if (who.isAdmin) return;
        const [c, d] = await Promise.all([db().collection("pay_config").doc("current").get(), db().collection("duty").doc("current").get()]);
        const cfg = c.exists ? c.data() || {} : null;
        if (!cfg || cfg.saleNeedsDuty !== true || cfg.supervisorUid === who.uid) return;
        // أكثر من مندوب في الخدمة معاً (duty/current.on)؛ uid للمستند بالشكل القديم
        const duty = d.exists ? d.data() || {} : {};
        if (duty.uid === who.uid || (duty.on && duty.on[who.uid])) return;
        throw new HttpsError("failed-precondition", "لا يمكنك تسجيل مبيعة وأنت خارج الخدمة. اضغط «تسجيل دخول الخدمة» أولاً.");
    }

    /** ما يراه المندوب/المدير عن الكود. */
    function describe(id, c, batch, settings) {
        const company = settings.companies[c.partner] || null;
        const server = settings.servers[c.server] || null;
        const dur = DURATIONS[c.duration] || null;
        const category = server ? server.category || "iptv" : (/^VIP/.test(c.server || "") ? "vip" : "iptv");
        let status = c.status === "used" ? "used" : (c.status === "disabled" ? "disabled" : "new");
        if (status === "new" && batch && batch.disabled) status = "disabled";
        const prices = server && server.prices ? server.prices : {};
        return {
            id: id,
            code: c.display || id,
            status: status,
            brand: c.brand || "",
            partner: c.partner || "",
            companyLabel: company ? company.label : (c.partner || "غير معروفة"),
            method: company ? company.method : "",
            server: c.server || "",
            serverLabel: server ? server.label : (c.server || "غير معروف"),
            category: category,
            product: server ? (server.product || server.label) : (c.server || ""),
            duration: c.duration || "",
            durationLabel: dur ? dur.label : (c.duration || ""),
            saleDuration: dur ? (dur[category] || dur.label) : (c.duration || ""),
            price: Number(prices[c.duration]) > 0 ? Number(prices[c.duration]) : null,
            usedAt: ms(c.usedAt),
            usedByName: c.usedByName || "",
            customer: c.customer || "",
            saleId: c.saleId || "",
            source: batch ? batch.source || "" : "",
            batchId: c.batchId || ""
        };
    }

    // ------------------------------------------------------------------ حد المحاولات

    async function rateCheck(who, found) {
        if (who.isAdmin) return;
        const ref = db().collection(RATE).doc(who.uid);
        const now = Date.now();
        const res = await db().runTransaction(async (tx) => {
            const s = await tx.get(ref);
            let r = s.exists ? s.data() || {} : {};
            if (r.blockedUntil && r.blockedUntil > now) return { blocked: r.blockedUntil };
            if (!r.windowStart || now - r.windowStart > RATE_WINDOW_MS) r = { windowStart: now, checks: 0, misses: 0 };
            r.checks = (r.checks || 0) + 1;
            if (found === false) r.misses = (r.misses || 0) + 1;
            r.blockedUntil = (r.checks > RATE_MAX_CHECKS || r.misses > RATE_MAX_MISSES) ? now + RATE_BLOCK_MS : 0;
            tx.set(ref, r);
            return { blocked: r.blockedUntil || 0, misses: r.misses };
        });
        if (res.blocked) {
            const mins = Math.max(1, Math.ceil((res.blocked - now) / 60000));
            if (found === false && res.misses === RATE_MAX_MISSES + 1) {
                logger.warn("company code guessing?", { uid: who.uid, name: who.name });
            }
            throw new HttpsError("resource-exhausted", "محاولات كثيرة لأكواد غير صحيحة. حاول بعد " + mins + " دقيقة.");
        }
    }

    async function rateGate(who) {
        if (who.isAdmin) return;
        const s = await db().collection(RATE).doc(who.uid).get();
        const r = s.exists ? s.data() || {} : {};
        if (r.blockedUntil && r.blockedUntil > Date.now()) {
            const mins = Math.max(1, Math.ceil((r.blockedUntil - Date.now()) / 60000));
            throw new HttpsError("resource-exhausted", "محاولات كثيرة لأكواد غير صحيحة. حاول بعد " + mins + " دقيقة.");
        }
    }

    // ------------------------------------------------------------------ المدير

    async function generate(who, d, settings) {
        const partner = tag(d.partner, 6);
        const server = tag(d.server, 8);
        if (!partner || !settings.companies[partner]) throw new HttpsError("invalid-argument", "اختر الشركة.");
        if (!server || !settings.servers[server]) throw new HttpsError("invalid-argument", "اختر السيرفر.");
        const brand = tag(d.brand, 4) || settings.brand;
        const counts = {};
        let total = 0;
        DURATION_ORDER.forEach((k) => {
            const n = Math.floor(Number(d.counts && d.counts[k]) || 0);
            if (n > 0) { counts[k] = Math.min(n, MAX_GENERATE); total += counts[k]; }
        });
        if (!total) throw new HttpsError("invalid-argument", "اكتب عدد الأكواد لمدة واحدة على الأقل.");
        if (total > MAX_GENERATE) throw new HttpsError("invalid-argument", "الحد " + MAX_GENERATE + " كود في المرة الواحدة.");

        // أرقام عشوائية لا تتكرر داخل الدفعة ولا مع أي كود محفوظ
        const rows = [];
        const seen = new Set();
        DURATION_ORDER.forEach((k) => {
            for (let i = 0; i < (counts[k] || 0); i++) rows.push({ duration: k });
        });
        const fill = (r) => {
            let num;
            do { num = String(crypto.randomInt(0, 1e12)).padStart(12, "0"); } while (seen.has(num));
            seen.add(num);
            r.number = num;
            r.code = brand + partner + server + num + r.duration;
            r.id = r.code.toUpperCase();
        };
        rows.forEach(fill);
        for (let attempt = 0; attempt < 3; attempt++) {
            let clash = 0;
            for (let i = 0; i < rows.length; i += 300) {
                const part = rows.slice(i, i + 300);
                const snaps = await db().getAll(...part.map((r) => db().collection(CODES).doc(r.id)));
                snaps.forEach((s, j) => { if (s.exists) { fill(part[j]); clash++; } });
            }
            if (!clash) break;
        }

        const batchRef = db().collection(BATCHES).doc();
        const now = FieldValue.serverTimestamp();
        await batchRef.set({
            source: "generated", brand, partners: [partner], servers: [server], counts, total: rows.length,
            used: 0, disabled: false, createdAt: now, createdBy: who.uid, createdByName: who.name
        });
        for (let i = 0; i < rows.length; i += 450) {
            const wb = db().batch();
            rows.slice(i, i + 450).forEach((r, j) => {
                wb.create(db().collection(CODES).doc(r.id), {
                    display: r.code, brand, partner, server, number: r.number, duration: r.duration,
                    batchId: batchRef.id, seq: i + j, status: "new", createdAt: now
                });
            });
            await wb.commit();
        }
        logger.info("company codes generated", { by: who.name, partner, server, total: rows.length, batch: batchRef.id });
        return {
            ok: true, batchId: batchRef.id,
            rows: rows.map((r) => ({ brand, partner, server, number: r.number, duration: r.duration, code: r.code }))
        };
    }

    async function importRows(who, d) {
        const rowsIn = Array.isArray(d.rows) ? d.rows.slice(0, MAX_IMPORT_ROWS) : [];
        if (!rowsIn.length) throw new HttpsError("invalid-argument", "الملف فارغ.");
        const fileName = line(d.fileName, 120) || "ملف إكسل";
        const rows = [];
        const ids = new Set();
        let bad = 0;
        rowsIn.forEach((x) => {
            const id = normalizeCode(x && x.code);
            const partner = tag(x && x.partner, 6);
            const server = tag(x && x.server, 8);
            const duration = durKey(x && x.duration);
            if (!id || !partner || !server || !duration || ids.has(id)) { bad++; return; }
            ids.add(id);
            rows.push({
                id, display: String(x.code).replace(/\s+/g, "").slice(0, 40), partner, server, duration,
                brand: tag(x.brand, 4), number: String(x.number || "").replace(/\D/g, "").slice(0, 16)
            });
        });

        const held = [];
        for (let i = 0; i < rows.length; i += 300) {
            const part = rows.slice(i, i + 300);
            const snaps = await db().getAll(...part.map((r) => db().collection(CODES).doc(r.id)));
            snaps.forEach((s, j) => {
                if (!s.exists) { part[j].take = true; return; }
                const c = s.data() || {};
                if (c.status !== "used" && c.batchId) held.push({ row: part[j], batchId: c.batchId, releases: c.releases || null });
            });
        }
        // كود موجود لكن دفعته محذوفة ولم يُستعمل: يُستورد كأنه جديد (المالك حذف ملفاً ثم أعاد استيراده)
        if (held.length) {
            const batchIds = Array.from(new Set(held.map((h) => h.batchId)));
            const gone = new Set();
            for (let i = 0; i < batchIds.length; i += 300) {
                const bs = await db().getAll(...batchIds.slice(i, i + 300).map((x) => db().collection(BATCHES).doc(x)));
                bs.forEach((b) => { if (b.exists && (b.data() || {}).deletedAt) gone.add(b.id); });
            }
            held.forEach((h) => {
                if (!gone.has(h.batchId)) return;
                h.row.take = true;
                h.row.again = true;
                if (Array.isArray(h.releases)) h.row.releases = h.releases;
            });
        }
        const fresh = rows.filter((r) => r.take);

        let batchRef = null;
        const contId = line(d.batchId, 40);
        if (contId) {
            batchRef = db().collection(BATCHES).doc(contId);
            const b = await batchRef.get();
            if (!b.exists || b.data().source !== "imported" || b.data().deletedAt) batchRef = null;
        }
        const counts = {};
        fresh.forEach((r) => { counts[r.duration] = (counts[r.duration] || 0) + 1; });
        const partners = Array.from(new Set(fresh.map((r) => r.partner)));
        const servers = Array.from(new Set(fresh.map((r) => r.server)));
        const now = FieldValue.serverTimestamp();
        let seqBase = 0;
        if (fresh.length) {
            if (!batchRef) {
                batchRef = db().collection(BATCHES).doc();
                await batchRef.set({
                    source: "imported", fileName, brand: fresh[0].brand || "", partners, servers, counts: {}, total: 0,
                    used: 0, disabled: false, createdAt: now, createdBy: who.uid, createdByName: who.name
                });
            } else {
                seqBase = Number((await batchRef.get()).data().total) || 0;
            }
            const inc = { total: FieldValue.increment(fresh.length) };
            Object.keys(counts).forEach((k) => { inc["counts." + k] = FieldValue.increment(counts[k]); });
            if (partners.length) inc.partners = FieldValue.arrayUnion(...partners);
            if (servers.length) inc.servers = FieldValue.arrayUnion(...servers);
            await batchRef.update(inc);
            for (let i = 0; i < fresh.length; i += 450) {
                const wb = db().batch();
                fresh.slice(i, i + 450).forEach((r, j) => {
                    const row = {
                        display: r.display, brand: r.brand, partner: r.partner, server: r.server, number: r.number,
                        duration: r.duration, batchId: batchRef.id, seq: seqBase + i + j, status: "new", createdAt: now
                    };
                    if (r.releases) row.releases = r.releases;
                    if (r.again) wb.set(db().collection(CODES).doc(r.id), row);
                    else wb.create(db().collection(CODES).doc(r.id), row);
                });
                await wb.commit();
            }
        }
        logger.info("company codes imported", { by: who.name, file: fileName, added: fresh.length, existed: rows.length - fresh.length, bad });
        return { ok: true, batchId: batchRef ? batchRef.id : contId || "", added: fresh.length, existed: rows.length - fresh.length, bad };
    }

    async function batchCodes(d) {
        const batchId = line(d.batchId, 40);
        if (!batchId) throw new HttpsError("invalid-argument", "لم تُحدَّد الدفعة.");
        const b = await db().collection(BATCHES).doc(batchId).get();
        if (!b.exists) throw new HttpsError("not-found", "الدفعة غير موجودة.");
        const snap = await db().collection(CODES).where("batchId", "==", batchId).get();
        const rows = snap.docs.map((s) => {
            const c = s.data();
            return {
                seq: c.seq || 0, brand: c.brand || "", partner: c.partner, server: c.server, number: c.number || "",
                duration: c.duration, code: c.display || s.id, status: c.status || "new",
                usedAt: ms(c.usedAt), usedByName: c.usedByName || "", customer: c.customer || ""
            };
        });
        rows.sort((a, b2) => a.seq - b2.seq);
        return { ok: true, batch: Object.assign({ id: b.id }, b.data(), { createdAt: ms(b.data().createdAt) }), rows };
    }

    async function setStatus(who, d) {
        const disabled = !!d.disabled;
        if (d.batchId) {
            const ref = db().collection(BATCHES).doc(line(d.batchId, 40));
            const b = await ref.get();
            if (!b.exists) throw new HttpsError("not-found", "الدفعة غير موجودة.");
            if ((b.data() || {}).deletedAt) throw new HttpsError("failed-precondition", "هذه الدفعة محذوفة. استرجعها أولاً.");
            await ref.update({ disabled, disabledAt: disabled ? FieldValue.serverTimestamp() : null, disabledBy: who.name });
            return { ok: true, disabled };
        }
        const id = normalizeCode(d.code);
        if (!id) throw new HttpsError("invalid-argument", "اكتب الكود.");
        const ref = db().collection(CODES).doc(id);
        return db().runTransaction(async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists) throw new HttpsError("not-found", "الكود غير موجود.");
            const c = s.data();
            if (c.status === "used") throw new HttpsError("failed-precondition", "الكود مستعمل، لا يمكن إيقافه.");
            tx.update(ref, { status: disabled ? "disabled" : "new", disabledBy: disabled ? who.name : FieldValue.delete() });
            return { ok: true, disabled };
        });
    }

    /**
     * حذف دفعة (طلب المالك 2026-12-25). الحذف قابل للاسترجاع: تختفي الدفعة من القائمة، وتتوقف أكوادها
     * غير المستعملة في الحال (disabled يقرؤه التحقق والحرق)، والمستعملة تبقى مع مبيعاتها وتقاريرها.
     */
    async function deleteBatch(who, d) {
        const id = line(d.batchId, 40);
        if (!id || /\//.test(id)) throw new HttpsError("invalid-argument", "لم تُحدَّد الدفعة.");
        const ref = db().collection(BATCHES).doc(id);
        const out = await db().runTransaction(async (tx) => {
            const b = await tx.get(ref);
            if (!b.exists) throw new HttpsError("not-found", "الدفعة غير موجودة.");
            const x = b.data() || {};
            if (x.deletedAt) return { ok: true, repeated: true };
            tx.update(ref, {
                deletedAt: FieldValue.serverTimestamp(), deletedBy: who.name,
                disabledBefore: x.disabled === true, disabled: true
            });
            return { ok: true };
        });
        logger.info("company code batch deleted", { by: who.name, batch: id, repeated: !!out.repeated });
        return out;
    }

    /** استرجاع دفعة محذوفة كما كانت (موقوفة إن كانت موقوفة قبل حذفها). الأعداد تُحسب من الأكواد نفسها، لأن بعضها
     *  قد يكون استُورد من جديد في دفعة أخرى أثناء الحذف. */
    async function restoreBatch(who, d) {
        const id = line(d.batchId, 40);
        if (!id || /\//.test(id)) throw new HttpsError("invalid-argument", "لم تُحدَّد الدفعة.");
        const ref = db().collection(BATCHES).doc(id);
        const out = await db().runTransaction(async (tx) => {
            const b = await tx.get(ref);
            if (!b.exists) throw new HttpsError("not-found", "الدفعة غير موجودة.");
            const x = b.data() || {};
            if (!x.deletedAt) return { ok: true, repeated: true, disabled: x.disabled === true };
            const codes = await tx.get(db().collection(CODES).where("batchId", "==", id).select("status", "duration"));
            if (codes.empty) {
                throw new HttpsError("failed-precondition", "استُوردت أكواد هذه الدفعة كلها من جديد في دفعة أخرى، فلم يبقَ فيها ما يُسترجع.");
            }
            let used = 0;
            const counts = {};
            codes.forEach((s) => {
                const c = s.data() || {};
                if (c.status === "used") used++;
                if (c.duration) counts[c.duration] = (counts[c.duration] || 0) + 1;
            });
            const disabled = x.disabledBefore === true;
            tx.update(ref, {
                deletedAt: FieldValue.delete(), deletedBy: FieldValue.delete(), disabledBefore: FieldValue.delete(),
                disabled, total: codes.size, used, counts
            });
            return { ok: true, disabled, total: codes.size, used, counts };
        });
        logger.info("company code batch restored", { by: who.name, batch: id, repeated: !!out.repeated });
        return out;
    }

    async function lookup(d, settings) {
        const id = normalizeCode(d.code);
        if (!id) return { ok: true, found: false };
        const s = await db().collection(CODES).doc(id).get();
        if (!s.exists) return { ok: true, found: false };
        const c = s.data();
        const b = c.batchId ? await db().collection(BATCHES).doc(c.batchId).get() : null;
        const info = describe(id, c, b && b.exists ? b.data() : null, settings);
        info.releases = Array.isArray(c.releases) ? c.releases.slice(-5).map((r) => ({
            at: ms(r.at), byName: r.byName || "", customer: r.customer || ""
        })) : [];
        info.createdAt = ms(c.createdAt);
        info.batchFile = b && b.exists ? b.data().fileName || "" : "";
        info.batchDeleted = !!(b && b.exists && b.data().deletedAt);
        return { ok: true, found: true, info };
    }

    const adminCompanyCodes = onCall({ timeoutSeconds: 300, memory: "512MiB" }, async (request) => {
        const who = await requireAdmin(request);
        const d = request.data || {};
        const action = String(d.action || "");
        if (action === "generate") return generate(who, d, await loadSettings());
        if (action === "import") return importRows(who, d);
        if (action === "batchCodes") return batchCodes(d);
        if (action === "setStatus") return setStatus(who, d);
        if (action === "deleteBatch") return deleteBatch(who, d);
        if (action === "restoreBatch") return restoreBatch(who, d);
        if (action === "lookup") return lookup(d, await loadSettings());
        throw new HttpsError("invalid-argument", "عملية غير معروفة.");
    });

    // ------------------------------------------------------------------ المناديب

    const checkCompanyCode = onCall(async (request) => {
        const who = await requireStaff(request);
        const id = normalizeCode(request.data && request.data.code);
        await rateGate(who);
        if (!id) {
            await rateCheck(who, false);
            return { ok: true, found: false };
        }
        const s = await db().collection(CODES).doc(id).get();
        await rateCheck(who, s.exists);
        if (!s.exists) return { ok: true, found: false };
        const c = s.data();
        const [b, settings] = await Promise.all([
            c.batchId ? db().collection(BATCHES).doc(c.batchId).get() : null,
            loadSettings()
        ]);
        return { ok: true, found: true, info: describe(id, c, b && b.exists ? b.data() : null, settings) };
    });

    const redeemCompanyCode = onCall(async (request) => {
        const who = await requireStaff(request);
        const d = request.data || {};
        const id = normalizeCode(d.code);
        if (!id) throw new HttpsError("invalid-argument", "الكود غير صحيح.");
        const customer = line(d.customer, 60);
        if (customer.length < 2) throw new HttpsError("invalid-argument", "اكتب اسم الزبون أو رقمه.");
        const price = money(d.price);
        if (!price) throw new HttpsError("invalid-argument", "سعر البيع غير صحيح.");
        const commission = money(d.commission) || 0;
        const points = money(d.points) || 0;
        // رقم الطلب من الجهاز: لو انقطع الاتصال بعد التسجيل وأعاد المندوب الضغط، نرجع نفس المبيعة
        // بدل "الكود مستعمل" (فلا تضيع عليه خصم النقاط ولا يظن أن البيع فشل)
        const reqId = /^[A-Za-z0-9]{8,40}$/.test(String(d.reqId || "")) ? String(d.reqId) : "";
        // خصم المخزن داخل نفس المعاملة: فقط إن طلبه الجهاز (النسخ الجديدة). النسخ القديمة تخصم من
        // الجهاز بعد التسجيل، فلو خصم السيرفر لها أيضاً لانخصمت النقاط مرتين.
        const invItem = d.deductInventory === true ? line(d.inventoryItem, 80) : "";
        if (invItem && /[\/]|^\.\.?$|^__.*__$/.test(invItem)) throw new HttpsError("invalid-argument", "اسم صنف المخزن غير صحيح.");
        await rateGate(who);
        await requireOnDutyForSale(who);

        const settings = await loadSettings();
        const codeRef = db().collection(CODES).doc(id);
        const saleRef = db().collection("transactions").doc();

        const out = await db().runTransaction(async (tx) => {
            const s = await tx.get(codeRef);
            if (!s.exists) throw new HttpsError("not-found", "الكود غير موجود في المنظومة.");
            const c = s.data();
            const batchRef = c.batchId ? db().collection(BATCHES).doc(c.batchId) : null;
            const b = batchRef ? await tx.get(batchRef) : null;
            const info = describe(id, c, b && b.exists ? b.data() : null, settings);
            if (info.status === "used" && reqId && c.redeemReq === reqId && c.usedBy === who.uid && c.saleId) {
                const prev = await tx.get(db().collection("transactions").doc(c.saleId));
                // نفس الطلب بعد انقطاع: المبيعة وخصمها تمّا في المرة الأولى، فلا خصم ثانٍ
                if (prev.exists) return { info, sale: prev.data(), saleId: c.saleId, repeated: true };
            }
            if (info.status === "used") {
                throw new HttpsError("already-exists", "الكود مستعمل من قبل" + (info.usedByName ? " (" + info.usedByName + ")" : "") + ".");
            }
            if (info.status === "disabled") throw new HttpsError("failed-precondition", "الكود موقوف من المدير.");
            if (!info.method) throw new HttpsError("failed-precondition", "شركة هذا الكود غير مربوطة في إعدادات الأكواد.");
            // القراءة قبل أي كتابة (شرط المعاملات). صنف غير موجود في المخزن: المبيعة تُسجَّل بلا خصم كما كانت
            const invRef = invItem && points > 0 ? db().collection("inventory").doc(invItem) : null;
            const invSnap = invRef ? await tx.get(invRef) : null;

            const sale = {
                type: "sale",
                staffId: who.uid,
                product: line(info.product, 120) || info.server,
                duration: line(info.saleDuration, 60),
                category: info.category,
                isDirectSale: false,
                inventoryPointsDeducted: points,
                commission: commission,
                price: price,
                method: info.method,
                timestamp: FieldValue.serverTimestamp(),
                companyCode: info.code,
                companyCodeId: id,
                companyCodeCustomer: customer
            };
            // نسبة VIP (6% للشركة) تُثبَّت على المبيعة من تاريخ التشغيل فقط
            const vipFromMs = ms(settings.vipFrom);
            if (info.category === "vip" && vipFromMs && Date.now() >= vipFromMs) {
                const pct = Math.min(100, Math.max(0, Number(settings.vipCompanyPct) || 0));
                const companyShare = Math.round(price * pct) / 100;
                sale.companyShare = companyShare;
                sale.almezoShare = Math.round((price - companyShare) * 100) / 100;
                sale.shareFixed = true;
                sale.fixedCompanyPct = pct;
            }
            if (invRef) {
                if (invSnap && invSnap.exists) {
                    sale.inventoryItem = invItem;
                    tx.update(invRef, { count: FieldValue.increment(-points), lastUpdated: FieldValue.serverTimestamp() });
                } else {
                    sale.inventoryMissing = true;
                }
            }
            tx.set(saleRef, sale);
            tx.update(codeRef, {
                status: "used", usedAt: FieldValue.serverTimestamp(), usedBy: who.uid, usedByName: who.name,
                customer: customer, saleId: saleRef.id, redeemReq: reqId || FieldValue.delete()
            });
            if (b && b.exists) tx.update(batchRef, { used: FieldValue.increment(1) });
            return { info, sale, saleId: saleRef.id };
        });
        logger.info("company code redeemed", { code: id, by: who.name, sale: out.saleId, repeated: !!out.repeated });
        return {
            ok: true, saleId: out.saleId, repeated: !!out.repeated,
            // الجهاز لا يخصم بنفسه إن كان السيرفر قد تولّى المخزن (أو تولّاه في المحاولة الأولى)
            inventoryHandled: !!invItem,
            sale: { product: out.sale.product, duration: out.sale.duration, price: out.sale.price, method: out.sale.method, category: out.sale.category },
            info: out.info
        };
    });

    /** حذف المبيعة يعيد كودها صالحاً، ويبقى أثر الاستعمال السابق في releases. */
    const releaseCompanyCodeOnSaleDelete = onDocumentDeleted("transactions/{transactionId}", async (event) => {
        const t = event.data ? event.data.data() || {} : {};
        const id = normalizeCode(t.companyCodeId || t.companyCode);
        if (!id) return;
        const ref = db().collection(CODES).doc(id);
        await db().runTransaction(async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists) return;
            const c = s.data();
            if (c.status !== "used" || c.saleId !== event.params.transactionId) return;
            const batchRef = c.batchId ? db().collection(BATCHES).doc(c.batchId) : null;
            const b = batchRef ? await tx.get(batchRef) : null;
            tx.update(ref, {
                status: "new",
                usedAt: FieldValue.delete(), usedBy: FieldValue.delete(), usedByName: FieldValue.delete(),
                customer: FieldValue.delete(), saleId: FieldValue.delete(), redeemReq: FieldValue.delete(),
                releases: FieldValue.arrayUnion({
                    at: Timestamp.now(), saleId: event.params.transactionId,
                    byName: c.usedByName || "", customer: c.customer || ""
                })
            });
            if (b && b.exists) tx.update(batchRef, { used: FieldValue.increment(-1) });
        });
        logger.info("company code released after sale delete", { code: id, sale: event.params.transactionId });
    });

    return {
        functions: { adminCompanyCodes, checkCompanyCode, redeemCompanyCode, releaseCompanyCodeOnSaleDelete },
        _test: { normalizeCode, describe, DEFAULT_SETTINGS, DURATIONS }
    };
};
