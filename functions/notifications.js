/**
 * نظام الإشعارات: الإرسال (Push)، عدّاد المشاهدات والضغطات، والإشعارات التلقائية
 * (المباريات القوية، وأقوى الأفلام والمسلسلات المضافة حديثاً).
 *
 * جدول المدير اليومي (notif_settings/auto.schedule): المدير يحدد عدد الإشعارات (1–6) ووقت كل واحد
 * ونوعه: ذكي / فيلم / مسلسل أو حلقة / مباراة. المشغّل يعمل كل 5 دقائق ويرسل الخانة التي حان وقتها.
 * الخانة "الذكية" تختار النوع وحدها وتنوّع: لا تكرر نوع الإشعار السابق ولا نوعاً أُرسل اليوم إلا إن
 * كان الأقوى بفارق واضح، وتترك المباراة لخانة لاحقة أقرب لموعدها، ولا تأخذ نوعاً حجزه المدير لخانة لاحقة.
 * الخانة ذات النوع المحدد: إن لم يوجد فيه شيء قوي تأخذ أقوى نوع آخر بدل أن تضيع.
 *
 * قواعد عدم الإزعاج (الأهم في هذا الملف — الإشعار باب الدعاية، والزبون المنزعج يكتم التطبيق):
 * - الأوقات بين 10:00 و 23:30 بتوقيت ليبيا فقط، وساعة على الأقل بين خانتين.
 * - خانة جاء وقتها بعد إشعار آخر بأقل من 45 دقيقة (يدوي مثلاً) تنتظر، وتُلغى إن تأخرت ساعة ونصف.
 * - لا يُعلن عن نفس الفيلم/المسلسل/الحلقة/المباراة مرتين (notif_auto_log).
 * - إن لم يوجد محتوى قوي فعلاً لا يُرسل شيء (لا حشو).
 * - في التطبيق: كل نوع في قناة مستقلة يستطيع العميل كتمها وحدها، وفي الموقع مفاتيح لكل نوع.
 *
 * مصدر الأفلام والمسلسلات: حساب المشغل الذي يحدده المدير (admin_private/notif_source)، يُقرأ
 * من السيرفر مرة واحدة يومياً بطلبات متتالية لا متوازية (حدود اللوحات — xtream-panel-rate-limits).
 */
const crypto = require("crypto");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const LIBYA_OFFSET_MS = 2 * HOUR_MS; // ليبيا UTC+2 طوال السنة
const PUSH_TTL_MS = 48 * HOUR_MS;

const QUIET_FROM_HOUR = 0, QUIET_TO_HOUR = 10;

// جدول المدير: كل خانة { t: "HH:MM" بتوقيت ليبيا, type }
const SLOT_TYPES = ["smart", "movie", "series", "match"];
const MAX_SLOTS = 6;
const SLOT_FIRST_MIN = 10 * 60, SLOT_LAST_MIN = 23 * 60 + 30;
const SLOT_MIN_GAP_MIN = 60;
const SLOT_WINDOW_MS = 90 * 60 * 1000;        // خانة متأخرة (تنتظر) تُلغى بعد ساعة ونصف من وقتها
const SLOT_AFTER_OTHER_MS = 45 * 60 * 1000;   // لا خانة خلال 45 دقيقة من إشعار آخر للعملاء
const SLOT_STALE_RUN_MS = 12 * 60 * 1000;     // خانة "جارية" أقدم من هذا = توقف التشغيل فجأة
const DEFAULT_SCHEDULE = [
    { t: "11:00", type: "smart" },
    { t: "15:00", type: "smart" },
    { t: "18:30", type: "smart" },
    { t: "21:30", type: "smart" }
];

const DEFAULT_SETTINGS = {
    enabled: true,
    schedule: DEFAULT_SCHEDULE,
    minRating: 7
};

// الخوادم المعروفة (نفس nat/Servers.java و DebugServers)
const SERVER_HOSTS = {
    "001": "http://cafott.com",
    "002": "http://nv2egy.com:80",
    "003": "http://mar22.sbs",
    "004": "http://pk8dkz.mvten.net",
    "005": "http://mgtv.pro",
    "006": "http://n1.new2027.xyz:80",
    "007": "http://24.mhpro1.xyz:80"
};
const SERVER_NAMES = {
    "001": "سيرفر اكس", "002": "سيرفر نوفا", "003": "سيرفر مارفل", "004": "سيرفر مافين",
    "005": "سيرفر ميجا", "006": "سيرفر نينجا", "007": "سيرفر MH"
};

const ADULT_RE = /xxx|adult|porn|erotic|sex|\+ ?18|18 ?\+|للكبار|اباحي|إباحي/i;

module.exports = function (deps) {
    const { aiCallGemini, GEMINI_API_KEY, AI_ADMIN_UID, logger, sports } = deps;
    const matchImage = require("./matchImage")({ logger });
    const db = () => getFirestore();

    // ------------------------------------------------------------------ أدوات

    function libyaDate(ms) {
        const d = new Date((ms || Date.now()) + LIBYA_OFFSET_MS);
        return {
            y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hour: d.getUTCHours(),
            key: d.toISOString().slice(0, 10)
        };
    }

    /** "21:45" اليوم بتوقيت ليبيا → مللي ثانية UTC */
    function libyaTimeToday(hhmm, now) {
        const str = String(hhmm || "");
        const m = str.match(/(\d{1,2})[:.](\d{2})/);
        if (!m) return 0;
        let h = Number(m[1]);
        const min = Number(m[2]);
        // احتياط: لو أعاد النموذج 12 ساعة (9:00 PM / 9:00 م) بدل 24 ساعة
        const tail = str.slice(m.index + m[0].length).trim();
        if (/^(pm|م|مساء)/i.test(tail) && h < 12) h += 12;
        if (/^(am|ص|صباح)/i.test(tail) && h === 12) h = 0;
        if (h > 23 || min > 59) return 0;
        const t = libyaDate(now);
        return Date.UTC(t.y, t.m - 1, t.d, h, min) - LIBYA_OFFSET_MS;
    }

    function inQuietHours(now) {
        const h = libyaDate(now).hour;
        return h >= QUIET_FROM_HOUR && h < QUIET_TO_HOUR;
    }

    function parseJsonLoose(text) {
        const s = String(text || "").replace(/```json|```/g, "");
        const start = s.search(/[[{]/);
        if (start < 0) throw new Error("no json");
        const open = s[start], close = open === "{" ? "}" : "]";
        const end = s.lastIndexOf(close);
        return JSON.parse(s.slice(start, end + 1));
    }

    function clip(s, n) {
        s = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
        return s.length > n ? s.slice(0, n - 1) + "…" : s;
    }

    /**
     * مثل clip لكنه يحفظ أسطر الرسالة: إشعار الفيلم ثلاثة أسطر (الخبر، الوصف، الدعوة للمشاهدة)،
     * وclip كانت تدمجها في سطر واحد. المسافات داخل السطر تُختصر، والأسطر الفارغة تُحذف.
     */
    function clipLines(s, n) {
        s = String(s == null ? "" : s).split(/\r?\n/)
            .map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
        return s.length > n ? s.slice(0, n - 1).trim() + "…" : s;
    }

    async function isAdminUid(uid) {
        if (!uid) return false;
        if (uid === AI_ADMIN_UID) return true;
        try { return (await db().collection("admins").doc(uid).get()).exists; } catch (e) { return false; }
    }

    async function requireAdmin(request) {
        if (!request.auth || !(await isAdminUid(request.auth.uid))) {
            throw new HttpsError("permission-denied", "هذه العملية للمدير فقط.");
        }
    }

    function hhmmToMin(t) {
        const m = String(t || "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
        return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    }

    function minToHhmm(n) {
        return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
    }

    /** يتحقق من جدول المدير ويرتبه. { schedule } أو { error: رسالة عربية للمدير } */
    function checkSchedule(list) {
        if (!Array.isArray(list) || !list.length) return { error: "أضف إشعاراً واحداً على الأقل في الجدول." };
        if (list.length > MAX_SLOTS) return { error: "الحد الأقصى " + MAX_SLOTS + " إشعارات في اليوم." };
        const out = [];
        for (const x of list) {
            const m = hhmmToMin(x && x.t);
            if (m < 0) return { error: "وقت غير صحيح: " + clip(x && x.t, 10) };
            if (m < SLOT_FIRST_MIN || m > SLOT_LAST_MIN) {
                return { error: "الوقت " + minToHhmm(m) + " خارج المسموح: من 10:00 صباحاً إلى 11:30 ليلاً فقط (راحة العملاء)." };
            }
            out.push({ t: minToHhmm(m), type: SLOT_TYPES.includes(x.type) ? x.type : "smart", m });
        }
        out.sort((a, b) => a.m - b.m);
        for (let i = 1; i < out.length; i++) {
            if (out[i].m - out[i - 1].m < SLOT_MIN_GAP_MIN) {
                return { error: "بين " + out[i - 1].t + " و " + out[i].t + " أقل من ساعة — باعد بينهما حتى لا يُزعج العملاء." };
            }
        }
        return { schedule: out.map((x) => ({ t: x.t, type: x.type })) };
    }

    /** الإعدادات بعد التنظيف. الوثائق القديمة (matches/content) تُفهم: الاثنان متوقفان = التلقائي متوقف. */
    function normalizeSettings(raw) {
        raw = raw || {};
        const out = { enabled: true, minRating: DEFAULT_SETTINGS.minRating, schedule: DEFAULT_SCHEDULE.map((x) => Object.assign({}, x)) };
        if (typeof raw.enabled === "boolean") out.enabled = raw.enabled;
        else if (raw.matches === false && raw.content === false) out.enabled = false;
        const r = Number(raw.minRating);
        if (r >= 5 && r <= 9.5) out.minRating = r;
        const v = checkSchedule(raw.schedule);
        if (!v.error) out.schedule = v.schedule;
        out.updatedAt = Number(raw.updatedAt) || 0;
        return out;
    }

    async function getSettings() {
        try {
            const s = await db().collection("notif_settings").doc("auto").get();
            return normalizeSettings(s.exists ? s.data() : {});
        } catch (e) {
            return normalizeSettings({});
        }
    }

    // ------------------------------------------------------------------ الإرسال

    /**
     * بيانات رسالة FCM. الصورة: رابط https يُرسل كما هو؛ صورة مرفوعة (data:) أكبر من حد FCM
     * (4 كيلوبايت)، فيُرسل hasImage ويجلبها التطبيق من وثيقة الإشعار.
     */
    function pushData(id, d, ts) {
        const img = String(d.image || "");
        const data = {
            id: String(id),
            title: clip(d.title || "سيرفرات الميزو", 120),
            message: clipLines(d.message || "", 400),
            actionUrl: String(d.actionUrl || ""),
            type: String(d.type || "general"),
            kind: String(d.kind || ""),
            ts: String(ts || Date.now())
        };
        // فيلم/مسلسل: المشغل يفتح صفحته عند الضغط (يبحث بالاسم في سيرفر العميل نفسه)
        if (d.contentType) {
            data.contentType = String(d.contentType);
            data.contentName = clip(d.contentName || "", 120);
            data.contentYear = String(d.contentYear || "");
            data.contentId = String(d.contentId || "");
        }
        if (/^https:\/\//i.test(img) && img.length < 1500) data.image = img;
        else if (img) data.hasImage = "1";
        // ردّ الإدارة على ملاحظة عميل: نص الرد وملاحظته قد يحملان تفاصيل شخصية، ورسالة Push لموضوع
        // u_<uid> ليست مكاناً آمناً لها. يصل تنبيه عام فقط، والضغط يفتح صندوق الإشعارات الذي يقرأ
        // الرد من قاعدة البيانات باسم الحساب نفسه.
        if (data.kind === "feedback_reply") {
            data.title = "💬 لديك رد جديد من إدارة الميزو";
            data.message = "اضغط للاطلاع على الرد في صندوق الإشعارات.";
            delete data.image;
            delete data.hasImage;
        }
        return data;
    }

    async function sendPush(id, d, ts) {
        const topic = d.targetUid ? "u_" + d.targetUid : "broadcast";
        return getMessaging().send({
            topic,
            data: pushData(id, d, ts),
            android: { priority: "high", ttl: PUSH_TTL_MS }
        });
    }

    /** إشعار جديد في broadcast_notifications → Push فوري (عام للجميع، أو شخصي لصاحبه). */
    const pushBroadcastNotification = onDocumentCreated("broadcast_notifications/{notificationId}", async (event) => {
        const doc = event.data ? event.data.data() : null;
        if (!doc || doc.active === false) return;
        // المجدول يُرسَل في وقته من sendScheduledNotifications
        if (doc.pending === true) return;
        // تنبيهات انتهاء الاشتراك ترسل Push بنفسها (subscriptionExpiryReminders)
        if (doc.kind === "subscription_expiry") return;
        try {
            const fcmId = await sendPush(event.params.notificationId, doc, Number(doc.timestamp) || Date.now());
            logger.info("push sent", { id: event.params.notificationId, target: doc.targetUid || "broadcast", fcmId });
        } catch (err) {
            // الفحص الدوري في التطبيق يوصل الإشعار خلال 15 دقيقة حتى لو فشل هذا الإرسال
            logger.error("push failed", { id: event.params.notificationId, error: err.message });
        }
    });

    /** الإشعارات المجدولة (يدوية أو تلقائية): كل 5 دقائق يُفتح ما حان وقته. */
    const sendScheduledNotifications = onSchedule({ schedule: "*/5 * * * *", timeZone: "Africa/Tripoli" }, async () => {
        const now = Date.now();
        const snap = await db().collection("broadcast_notifications")
            .where("pending", "==", true)
            .where("scheduledFor", "<=", now)
            .limit(20)
            .get();
        if (snap.empty) return;
        for (const doc of snap.docs) {
            const d = doc.data() || {};
            // وقت الظهور = وقت الإرسال الفعلي، حتى تبدأ نافذة الـ48 ساعة من الآن
            await doc.ref.update({ pending: false, timestamp: now, sentAt: now });
            try {
                await sendPush(doc.id, d, now);
            } catch (err) {
                logger.error("scheduled push failed", { id: doc.id, error: err.message });
            }
            logger.info("scheduled notification sent", { id: doc.id, title: d.title, kind: d.kind || "" });
        }
    });

    // ------------------------------------------------------------------ العدّادات

    /**
     * مشاهدة أو ضغطة من جهاز. كان العدّاد يزيد من جهاز العميل مع كل ظهور (فيتضخّم: نفس العميل
     * يُحسب في كل جهاز وكل مرة)، وتطبيق أندرويد الأصلي لا يُحسب أبداً. هنا: مرة واحدة لكل جهاز
     * لكل إشعار، من كل المنصات، والعدّ في السيرفر وحده.
     */
    const trackNotification = onCall(async (request) => {
        const d = request.data || {};
        const id = String(d.id || "");
        const event = d.event === "click" ? "click" : "seen";
        const device = String(d.device || "").slice(0, 120);
        const platform = String(d.platform || "").slice(0, 20);
        if (!/^[A-Za-z0-9_-]{4,60}$/.test(id) || device.length < 6) {
            throw new HttpsError("invalid-argument", "bad request");
        }
        const uid = request.auth ? request.auth.uid : "";
        // العدّ بالجهاز دائماً (عدّاد «ظهر على أجهزة»): كان بالحساب لو مسجّل وبالجهاز لو زائر، فالعميل
        // بجهازين يُعدّ مرة، والجهاز نفسه قبل وبعد الدخول يُعدّ مرتين. الحساب يُحفظ في الوثيقة نفسها
        // فتُعدّ «الحسابات» من المعرّفات الفريدة فيها.
        const devKey = crypto.createHash("sha1").update("d:" + device).digest("hex").slice(0, 24);
        const nRef = db().collection("broadcast_notifications").doc(id);
        const vRef = db().collection("notification_devices").doc(id + "_" + devKey);

        await db().runTransaction(async (tx) => {
            const [nSnap, vSnap] = await Promise.all([tx.get(nRef), tx.get(vRef)]);
            if (!nSnap.exists) return;
            const n = nSnap.data() || {};
            // الإشعار الشخصي لا يُحسب إلا لصاحبه
            if (n.targetUid && n.targetUid !== uid) return;
            const now = Date.now();
            if (!vSnap.exists) {
                tx.set(vRef, {
                    notificationId: id, platform, uid, seenAt: now,
                    clicked: event === "click", clickedAt: event === "click" ? now : 0
                });
                const inc = { seenCount: FieldValue.increment(1) };
                if (event === "click") inc.clickCount = FieldValue.increment(1);
                tx.update(nRef, inc);
            } else {
                const v = vSnap.data() || {};
                const upd = {};
                if (uid && !v.uid) upd.uid = uid; // نفس الجهاز سجّل دخوله بعد ما شافه زائراً
                if (event === "click" && !v.clicked) { upd.clicked = true; upd.clickedAt = now; }
                if (Object.keys(upd).length) tx.update(vRef, upd);
                if (upd.clicked) tx.update(nRef, { clickCount: FieldValue.increment(1) });
            }
        });
        return { ok: true };
    });

    // ------------------------------------------------------------------ حالة التلقائي

    /**
     * notif_auto/state: عدّادات اليوم، آخر نوع أُرسل (للتنويع)، وما حدث لكل خانة اليوم (slotsDone).
     * الكتابة دائماً لحقول محددة (countFields / markSlot / علامات القراءة) لا للوثيقة كاملة،
     * حتى لا يمسح تشغيلٌ ما كتبه تشغيلٌ آخر في نفس اللحظة (زر المدير والمشغّل الآلي).
     */
    function resetDay(s, day) {
        if (s.day !== day) {
            s.day = day;
            s.autoCount = 0;
            s.matchCount = 0;
            s.contentCount = 0;
            s.kindsToday = [];
        }
        if (s.slotDay !== day) {
            s.slotDay = day;
            s.slotsDone = [];
        }
        if (!Array.isArray(s.kindsToday)) s.kindsToday = [];
        if (!Array.isArray(s.slotsDone)) s.slotsDone = [];
    }

    async function loadState(now) {
        const ref = db().collection("notif_auto").doc("state");
        const snap = await ref.get();
        const s = snap.exists ? snap.data() : {};
        resetDay(s, libyaDate(now).key);
        return { ref, s };
    }

    function kindGroup(kind) {
        return kind === "match" ? "match" : (kind === "movie" ? "movie" : "series");
    }

    function countFields(s) {
        return {
            day: s.day, autoCount: s.autoCount || 0, matchCount: s.matchCount || 0, contentCount: s.contentCount || 0,
            kindsToday: s.kindsToday || [], lastKind: s.lastKind || "", lastGenre: s.lastGenre || "", lastAutoAt: s.lastAutoAt || 0
        };
    }

    function noteSent(s, kind, genre, now) {
        const k = kindGroup(kind);
        s.autoCount = (s.autoCount || 0) + 1;
        if (k === "match") s.matchCount = (s.matchCount || 0) + 1;
        else s.contentCount = (s.contentCount || 0) + 1;
        s.kindsToday = (s.kindsToday || []).concat([k]);
        s.lastKind = k;
        if (k !== "match") s.lastGenre = String(genre || "");
        s.lastAutoAt = now;
    }

    /** يسجّل نتيجة خانة اليوم (يستبدل سجلها السابق إن وُجد). */
    async function markSlot(t, res, now) {
        const ref = db().collection("notif_auto").doc("state");
        const entry = { t, at: now, r: String(res.r || "") };
        ["kind", "title", "why"].forEach((k) => { if (res[k]) entry[k] = clip(res[k], 120); });
        if (res.fallback) entry.fallback = true;
        await db().runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const s = snap.exists ? snap.data() : {};
            resetDay(s, libyaDate(now).key);
            tx.set(ref, { slotDay: s.slotDay, slotsDone: s.slotsDone.filter((e) => e.t !== t).concat([entry]) }, { merge: true });
        });
    }

    function slotIsOpen(e, now) {
        return !e || (e.r === "running" && now - (Number(e.at) || 0) > SLOT_STALE_RUN_MS);
    }

    /** يحجز الخانة قبل تشغيلها (تشغيلان متزامنان لا يرسلان مرتين). */
    async function claimSlot(t, now) {
        const ref = db().collection("notif_auto").doc("state");
        return db().runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const s = snap.exists ? snap.data() : {};
            resetDay(s, libyaDate(now).key);
            if (!slotIsOpen(s.slotsDone.find((e) => e.t === t), now)) return false;
            tx.set(ref, { slotDay: s.slotDay, slotsDone: s.slotsDone.filter((e) => e.t !== t).concat([{ t, r: "running", at: now }]) }, { merge: true });
            return true;
        });
    }

    /** آخر إشعار عام ظهر للعملاء (يدوي أو تلقائي)، وأقرب مباراة مجدولة قادمة */
    async function recentActivity(now) {
        let lastSentAt = 0, nextMatchAt = 0;
        try {
            const last = await db().collection("broadcast_notifications")
                .where("targetUid", "==", "")
                .orderBy("timestamp", "desc").limit(10).get();
            last.forEach((doc) => {
                const d = doc.data() || {};
                const ts = Number(d.timestamp) || 0;
                if (d.pending === true) {
                    if (d.kind === "auto_match" && ts > now && (!nextMatchAt || ts < nextMatchAt)) nextMatchAt = ts;
                    return;
                }
                if (ts <= now && ts > lastSentAt) lastSentAt = ts;
            });
        } catch (e) {
            logger.warn("recentActivity failed", { error: e.message });
        }
        return { lastSentAt, nextMatchAt };
    }

    async function alreadyAnnounced(key) {
        return (await db().collection("notif_auto_log").doc(key).get()).exists;
    }

    async function logAnnounced(key, info) {
        await db().collection("notif_auto_log").doc(key).set(Object.assign({ at: Date.now() }, info || {}));
    }

    async function createAutoNotification(fields) {
        const now = Date.now();
        const doc = Object.assign({
            type: "general",
            title: "",
            message: "",
            actionUrl: "",
            image: "",
            timestamp: now,
            createdAt: FieldValue.serverTimestamp(),
            senderUid: "auto",
            active: true,
            targetUid: "",
            pending: false,
            scheduledFor: 0,
            auto: true
        }, fields);
        const ref = await db().collection("broadcast_notifications").add(doc);
        return ref.id;
    }

    // ------------------------------------------------------------------ المباريات

    function hhmmLibya(ms) { return new Date(ms + LIBYA_OFFSET_MS).toISOString().slice(11, 16); }

    /**
     * المباريات القوية (أهمية 8+) التي لم تبدأ بعد اليوم، من جدول sports/schedule (ESPN + ما أكده بحث جوجل
     * صباحاً). لا تخمين: بلا جدول لليوم = بلا مباريات. withAnnounced للمعاينة في لوحة المدير.
     */
    async function strongMatchesToday(now, withAnnounced) {
        if (!sports) return [];
        let sch = null;
        try { sch = await sports.readSchedule(); } catch (e) { return []; }
        const day = libyaDate(now).key;
        if (!sch || !sch.days || !Array.isArray(sch.days[day])) return [];
        const out = [];
        for (const m of sch.days[day]) {
            if (m.st !== "pre" || (Number(m.imp) || 0) < 8 || !(m.ko > now + 20 * 60 * 1000)) continue;
            const key = "match_" + day + "_" + m.id;
            const announced = await alreadyAnnounced(key);
            if (announced && !withAnnounced) continue;
            out.push({
                key, id: m.id, home: (m.h && (m.h.ar || m.h.n)) || "", away: (m.a && (m.a.ar || m.a.n)) || "",
                competition: m.lgAr || "", time: hhmmLibya(m.ko), channel: m.ch || "", importance: Number(m.imp) || 0,
                kickoff: m.ko, announced,
                // الشعارات لصورة الإشعار (فريق ضد فريق)
                homeLogo: (m.h && m.h.logo) || "", awayLogo: (m.a && m.a.logo) || "",
                leagueLogo: (sch.leagues && sch.leagues[m.lg] && sch.leagues[m.lg].logo) || ""
            });
        }
        return out.filter((m) => m.home && m.away).sort((a, b) => b.importance - a.importance || a.kickoff - b.kickoff);
    }

    /** نص إشعار مباراة واحدة أو أقوى مباريات اليوم (حتى 3) — من البيانات حرفياً. */
    function matchText(group) {
        const g = group.slice().sort((a, b) => a.kickoff - b.kickoff);
        if (g.length === 1) {
            const m = g[0];
            const libya = /ليبيا/.test(m.home + m.away);
            return {
                title: libya ? ("🇱🇾 منتخبنا اليوم: " + m.home + " × " + m.away)
                    : ((m.importance >= 10 ? "🔥 قمة اليوم: " : "⚽ مباراة اليوم: ") + m.home + " × " + m.away),
                message: (m.competition ? m.competition + " — " : "") + "الساعة " + m.time + " بتوقيت ليبيا" +
                    (m.channel ? " على " + m.channel : "") + ". شاهدها مباشرة على مشغل الميزو 📺"
            };
        }
        const night = g.every((m) => Number(m.time.slice(0, 2)) >= 18);
        return {
            title: night ? "⚽🔥 أقوى مباريات الليلة" : "⚽🔥 أقوى مباريات اليوم",
            message: g.map((m) => "• " + m.home + " × " + m.away + " — " + m.time + (m.channel ? " — " + m.channel : "")).join("\n") +
                "\nبتوقيت ليبيا. شاهدها مباشرة على مشغل الميزو 📺"
        };
    }

    /** أقوى مباراة + حتى مباراتين قويتين أخريين اليوم في إشعار واحد. */
    function matchGroup(cands) {
        return cands.slice(0, 3);
    }

    /** صورة الإشعار: شعار ضد شعار، بنفس ترتيب المباريات في النص (حسب موعدها). */
    async function matchPicture(group) {
        const g = group.slice().sort((a, b) => a.kickoff - b.kickoff);
        return matchImage.buildMatchImage(g.map((m) => ({ homeLogo: m.homeLogo, awayLogo: m.awayLogo })), g.length === 1 ? g[0].leagueLogo : "");
    }

    async function sendMatches(group, now, by) {
        const t = matchText(group);
        const image = await matchPicture(group);
        const id = await createAutoNotification({
            type: "match", kind: "auto_match", title: clip(t.title, 70), message: clipLines(t.message, 400), image
        });
        for (const m of group) await logAnnounced(m.key, { kind: "match", notificationId: id, title: m.home + " × " + m.away, by: by || "auto" });
        const { ref, s } = await loadState(now);
        noteSent(s, "match", "", now);
        await ref.set(countFields(s), { merge: true });
        logger.info("auto match sent", { id, matches: group.map((m) => m.home + " × " + m.away), by: by || "auto", image: !!image });
        return { id, title: t.title };
    }

    // ------------------------------------------------------------------ الأفلام والمسلسلات

    /**
     * هوستات السيرفرات كما يحددها المدير من "مركز العملاء" (server_hosts/current)، مع ذاكرة
     * 5 دقائق. تعذّر القراءة = القائمة المكتوبة هنا.
     */
    let liveHostsCache = null, liveHostsAt = 0;
    async function liveServerHost(code) {
        if (!code) return "";
        if (!liveHostsCache || Date.now() - liveHostsAt > 5 * 60 * 1000) {
            try {
                const snap = await db().collection("server_hosts").doc("current").get();
                const h = (snap.exists && snap.data() && snap.data().hosts) || {};
                liveHostsCache = {};
                Object.keys(h).forEach((k) => {
                    const v = String(h[k] || "").trim().replace(/\/+$/, "");
                    if (/^\d{3}$/.test(k) && /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(v)) liveHostsCache[k] = v;
                });
                liveHostsAt = Date.now();
            } catch (e) {
                logger.warn("server_hosts read failed", e.message);
                liveHostsCache = liveHostsCache || {};
            }
        }
        return liveHostsCache[code] || SERVER_HOSTS[code] || "";
    }

    async function getSource() {
        const snap = await db().collection("admin_private").doc("notif_source").get();
        if (!snap.exists) return null;
        const s = snap.data() || {};
        // الهوست الحالي لسيرفر الحساب أولاً: إن غيّره المدير تتبعه الإشعارات بلا إعادة حفظ للحساب
        const host = String((await liveServerHost(String(s.serverCode || ""))) || s.host || "").replace(/\/+$/, "");
        if (!host || !s.username || !s.password) return null;
        return { host, username: String(s.username), password: String(s.password), serverCode: String(s.serverCode || "") };
    }

    async function xtream(src, action) {
        const url = src.host + "/player_api.php?username=" + encodeURIComponent(src.username) +
            "&password=" + encodeURIComponent(src.password) + (action ? "&action=" + action : "");
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 90000);
        try {
            const res = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 11) ALmEz0Player" } });
            if (!res.ok) throw new Error("HTTP " + res.status);
            return await res.json();
        } finally {
            clearTimeout(t);
        }
    }

    function ratingOf(x) {
        const r = parseFloat(x.rating);
        if (!isNaN(r) && r > 0) return r > 10 ? r / 10 : r;
        const r5 = parseFloat(x.rating_5based);
        return !isNaN(r5) && r5 > 0 ? r5 * 2 : 0;
    }

    function yearOf(x) {
        const m = String(x.year || x.releaseDate || x.release_date || x.name || "").match(/(19|20)\d{2}/);
        return m ? m[0] : "";
    }

    /** يزيل زوائد اللوحات من الاسم ويبقي الاسم الحقيقي كاملاً: "AR | Dune: Part Two 4K [Multi-Sub]" → "Dune: Part Two" */
    function cleanName(name) {
        let s = String(name || "").replace(/\s+/g, " ").trim();
        // بادئات اللغة/البلد: "AR |" "|EN|" "TR:" "NF -" "4K-AR -"
        for (let i = 0; i < 3; i++) {
            s = s.replace(/^\s*\|?\s*[A-Z0-9]{2,5}\s*\|\s*/, "")
                .replace(/^\s*[A-Z]{2,4}\s*[:\-–]\s+/, "");
        }
        s = s.replace(/\[[^\]]*\]/g, " ")
            .replace(/\((?:multi[- ]?sub|dubbed|مدبلج|مترجم|vip)[^)]*\)/ig, " ")
            .replace(/\b(4K|UHD|FHD|HD|SD|HEVC|H\.?26[45]|1080p|720p|2160p|MULTI[- ]?SUB|VIP)\b/ig, " ")
            .replace(/\s*[|\-–]\s*$/, "")
            .replace(/\s+/g, " ").trim();
        return s || String(name || "").trim();
    }

    function addedOf(x) {
        const n = Number(x.added || 0);
        return n > 1e12 ? Math.floor(n / 1000) : n; // ثوانٍ
    }

    /**
     * يقرأ "المضاف حديثاً" من حساب المصدر (4 طلبات متتالية) قبل كل إشعار:
     * - فيلم: تاريخ إضافته (added) بعد آخر قراءة.
     * - مسلسل جديد: معرّفه أكبر من آخر معرّف معروف.
     * - حلقة جديدة: مسلسل موجود تغيّر last_modified (أُضيفت له حلقة).
     * أول تشغيل: آخر 48 ساعة فقط (لا نعلن عن المكتبة القديمة).
     */
    async function scanCatalog(src, state, minRating, now) {
        const vodCats = await xtream(src, "get_vod_categories");
        const serCats = await xtream(src, "get_series_categories");
        const adultCats = new Set();
        const catName = {};
        [].concat(vodCats || [], serCats || []).forEach((c) => {
            if (ADULT_RE.test(String(c.category_name || ""))) adultCats.add(String(c.category_id));
            catName[String(c.category_id)] = String(c.category_name || "");
        });
        const vod = await xtream(src, "get_vod_streams");
        const series = await xtream(src, "get_series");
        const vodList = Array.isArray(vod) ? vod : [];
        const serList = Array.isArray(series) ? series : [];
        const nowSec = Math.floor(now / 1000);
        const firstRun = !state.vodAddedMark && !state.vodIdMark && !state.seriesModMark;
        const startSec = nowSec - 48 * 3600;

        const maxVodId = vodList.reduce((m, x) => Math.max(m, Number(x.stream_id) || 0), 0);
        const maxVodAdded = vodList.reduce((m, x) => Math.max(m, Math.min(addedOf(x), nowSec)), 0);
        const maxSerId = serList.reduce((m, x) => Math.max(m, Number(x.series_id) || 0), 0);
        const maxSerMod = serList.reduce((m, x) => Math.max(m, Math.min(Number(x.last_modified) || 0, nowSec)), 0);
        const useAdded = maxVodAdded > 0; // بعض اللوحات لا ترسل تاريخ الإضافة: نرجع لترتيب المعرّفات
        const vodAddedMark = firstRun ? startSec : (Number(state.vodAddedMark) || startSec);
        const vodIdMark = Number(state.vodIdMark) || maxVodId;
        const serIdMark = Number(state.seriesIdMark) || maxSerId;
        const serModMark = firstRun ? startSec : (Number(state.seriesModMark) || startSec);

        const minYear = libyaDate(now).y - 3;
        const recentYear = (x) => { const y = Number(yearOf(x)); return !y || y >= minYear; };
        const clean = (x) => !adultCats.has(String(x.category_id)) && !ADULT_RE.test(String(x.name || ""));
        const movies = [], newSeries = [], episodes = [];
        vodList.forEach((x) => {
            const isNew = useAdded ? addedOf(x) > vodAddedMark : (!firstRun && Number(x.stream_id) > vodIdMark);
            // اللوحات تعيد رفع أفلام قديمة: سنة أقدم من 3 سنوات لا تُعلن كـ"جديد"
            if (!isNew || !clean(x) || ratingOf(x) < minRating || !recentYear(x)) return;
            movies.push({
                key: "vod_" + x.stream_id, kind: "movie", name: clip(cleanName(x.name), 90), rating: ratingOf(x), year: yearOf(x),
                genre: clip(catName[String(x.category_id)] || "", 40), image: String(x.stream_icon || "")
            });
        });
        serList.forEach((x) => {
            if (!clean(x) || ratingOf(x) < minRating) return;
            const sid = Number(x.series_id) || 0;
            const mod = Math.min(Number(x.last_modified) || 0, nowSec);
            const base = {
                seriesId: String(x.series_id), name: clip(cleanName(x.name), 90), rating: ratingOf(x), year: yearOf(x),
                genre: clip(x.genre || catName[String(x.category_id)] || "", 40), image: String(x.cover || "")
            };
            if (!firstRun && sid > serIdMark) {
                if (recentYear(x)) newSeries.push(Object.assign({ key: "series_" + sid, kind: "series" }, base));
            } else if (mod > serModMark) {
                // المسلسل المستمر قد يكون بدأ قبل سنوات: لا فلتر سنة للحلقات
                episodes.push(Object.assign({ key: "ep_" + sid + "_" + mod, kind: "episode" }, base));
            }
        });
        const byRating = (a, b) => b.rating - a.rating;
        movies.sort(byRating); newSeries.sort(byRating); episodes.sort(byRating);
        const cands = movies.slice(0, 20).concat(newSeries.slice(0, 10), episodes.slice(0, 15));
        return {
            firstRun, cands,
            marks: {
                vodAddedMark: Math.max(vodAddedMark, maxVodAdded), vodIdMark: Math.max(vodIdMark, maxVodId),
                seriesIdMark: Math.max(serIdMark, maxSerId), seriesModMark: Math.max(serModMark, maxSerMod)
            },
            totals: { vod: vodList.length, series: serList.length, movies: movies.length, newSeries: newSeries.length, episodes: episodes.length }
        };
    }

    const KIND_AR = { movie: "فيلم", series: "مسلسل جديد", episode: "حلقة جديدة من مسلسل" };

    /** الذكاء الاصطناعي يختار الأقوى والأشهر فقط (النص يكتبه الكود من البيانات، فلا معلومة مخترعة). */
    async function rankWithAi(cands) {
        if (!cands.length) return [];
        const lines = cands.map((c) => [c.key, KIND_AR[c.kind], c.name, c.year, "⭐" + c.rating.toFixed(1), c.genre].join(" | ")).join("\n");
        const prompt = "أنت محرر إشعارات لخدمة IPTV اسمها \"سيرفرات الميزو\" وجمهورها في ليبيا والوطن العربي.\n" +
            "هذه أعمال أُضيفت حديثاً (المعرّف | النوع | الاسم | السنة | التقييم | التصنيف):\n" + lines + "\n\n" +
            "قيّم كل عمل من 1 إلى 10 حسب قوته وشهرته ورغبة الجمهور العربي في مشاهدته الآن: الأفلام العالمية الضخمة والمشهورة، " +
            "والمسلسلات التركية والعربية والعالمية الرائجة وحلقاتها الجديدة تأخذ أعلى درجة؛ الأعمال المجهولة أو الضعيفة أو الوثائقيات العادية أقل من 6.\n" +
            "أعد فقط ما درجته 8 فأكثر (8 أعمال كحد أقصى). JSON فقط:\n{\"picks\":[{\"key\":\"...\",\"score\":9}]}\n" +
            "وإن لم يوجد عمل قوي أعد {\"picks\":[]}.";
        const r = await aiCallGemini(GEMINI_API_KEY.value(), ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest"], {
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 1500, thinkingConfig: { thinkingBudget: 0 } }
        });
        const parsed = parseJsonLoose(r.text);
        const byKey = {};
        cands.forEach((c) => { byKey[c.key] = c; });
        const seenSeries = new Set();
        return (Array.isArray(parsed.picks) ? parsed.picks : [])
            .filter((p) => byKey[p.key] && Number(p.score) >= 8)
            .map((p) => Object.assign({}, byKey[p.key], { score: Number(p.score) }))
            .sort((a, b) => b.score - a.score || b.rating - a.rating)
            .filter((p) => {
                if (!p.seriesId) return true;
                if (seenSeries.has(p.seriesId)) return false;
                seenSeries.add(p.seriesId);
                return true;
            });
    }

    /** يقرأ المضاف حديثاً ويضيف الأقوى لقائمة الانتظار (غير المُعلن يبقى 3 أيام). */
    async function refreshPool(state, settings, now, dryRun) {
        const src = await getSource();
        if (!src) return { error: "no_source" };
        const scan = await scanCatalog(src, state, Number(settings.minRating) || DEFAULT_SETTINGS.minRating, now);
        const picks = await rankWithAi(scan.cands);
        const poolRef = db().collection("notif_auto").doc("pool");
        const old = (await poolRef.get()).data() || {};
        const keep = (Array.isArray(old.items) ? old.items : []).filter((x) => now - (x.addedAt || 0) < 3 * DAY_MS);
        const seen = new Set(keep.map((x) => x.key));
        // حلقة أحدث لنفس المسلسل تحلّ محل القديمة في القائمة
        const newSeriesIds = new Set(picks.filter((p) => p.kind === "episode").map((p) => p.seriesId));
        const kept = keep.filter((x) => !(x.kind === "episode" && newSeriesIds.has(x.seriesId) && !picks.some((p) => p.key === x.key)));
        const items = kept.concat(picks.filter((p) => !seen.has(p.key)).map((p) => Object.assign({ addedAt: now }, p)))
            .sort((a, b) => b.score - a.score || b.rating - a.rating).slice(0, 25);
        if (!dryRun) {
            await poolRef.set({ day: libyaDate(now).key, items, updatedAt: now });
            Object.assign(state, scan.marks);
            state.poolDay = libyaDate(now).key;
            await db().collection("notif_auto").doc("state").set(Object.assign({ poolDay: state.poolDay }, scan.marks), { merge: true });
        }
        return { firstRun: scan.firstRun, totals: scan.totals, candidates: scan.cands.length, picks, items };
    }

    /** آخر حلقة من رد get_series_info (مع تاريخ إضافتها إن أرسلته اللوحة). */
    function latestEpisodeOf(info) {
        const eps = info && info.episodes;
        if (!eps || typeof eps !== "object") return null;
        let best = null;
        Object.keys(eps).forEach((season) => {
            (Array.isArray(eps[season]) ? eps[season] : []).forEach((e) => {
                const sn = Number(e.season || season) || 0, en = Number(e.episode_num) || 0;
                const added = Number(e.added || (e.info && e.info.added)) || 0;
                if (!best || sn > best.season || (sn === best.season && en > best.episode)) best = { season: sn, episode: en, added };
            });
        });
        return best && best.episode > 0 ? best : null;
    }

    /** آخر حلقة في المسلسل (طلب واحد للعمل المختار فقط). */
    async function latestEpisode(src, seriesId) {
        try {
            return latestEpisodeOf(await xtream(src, "get_series_info&series_id=" + encodeURIComponent(seriesId)));
        } catch (e) {
            return null;
        }
    }

    /** صورة تصلح للإشعار: https فقط (أندرويد والمتصفح يرفضان http)، وصور TMDB تُرقّى لـhttps. */
    function httpsImage(u) {
        let s = String(u || "").trim();
        if (/^http:\/\/image\.tmdb\.org\//i.test(s)) s = "https://" + s.slice(7);
        return /^https:\/\/\S+$/i.test(s) && s.length < 1000 ? s : "";
    }

    function firstOf(v) {
        if (Array.isArray(v)) return v.length ? String(v[0] || "") : "";
        return String(v || "");
    }

    /** القصة والصورة من السيرفر المصدر (طلب واحد). الصورة العريضة أولاً لأنها أجمل في شريط الإشعارات. */
    async function contentDetails(src, item, seriesInfo) {
        let info = null;
        try {
            if (item.kind === "movie") {
                const id = String(item.key || "").replace(/^vod_/, "");
                info = ((await xtream(src, "get_vod_info&vod_id=" + encodeURIComponent(id))) || {}).info || null;
            } else {
                const r = seriesInfo || await xtream(src, "get_series_info&series_id=" + encodeURIComponent(item.seriesId));
                info = (r || {}).info || null;
            }
        } catch (e) {
            logger.warn("content details failed", { key: item.key, error: e.message });
        }
        info = info || {};
        const plot = clip(info.plot || info.description || "", 900);
        let image = httpsImage(firstOf(info.backdrop_path)) || httpsImage(info.movie_image) || httpsImage(info.cover_big) ||
            httpsImage(info.cover) || httpsImage(item.image);
        if (!image) {
            // بعض الأعمال صورها على http فقط (مرفوعة على اللوحة نفسها): لا تُقبل في الإشعار، فكانت
            // الحلقة تُعلن بلا صورة. نجلب الصورة مرة واحدة ونرفقها داخل الإشعار (كالصورة المرفوعة من المدير).
            // البوستر أولاً لأنه أصغر حجماً من الخلفية العريضة.
            const tries = [info.cover, info.movie_image, info.cover_big, item.image, firstOf(info.backdrop_path), latestEpisodeImage(seriesInfo)]
                .map(plainHttpImage).filter((u, i, a) => u && a.indexOf(u) === i).slice(0, 3);
            for (const u of tries) {
                image = await inlineImage(u);
                if (image) break;
            }
            if (!image && tries.length) logger.warn("content image not attached", { key: item.key, tried: tries.length });
        }
        return { plot, image };
    }

    /** رابط صورة http (لا https) يصلح للجلب: لا عناوين داخلية ولا روابط غريبة. */
    function plainHttpImage(u) {
        const s = String(u || "").trim();
        if (/^http:\/\/image\.tmdb\.org\//i.test(s)) return "";   // تُرقّى لـhttps في httpsImage
        if (!/^http:\/\/[^\s/?#]+[^\s]*$/i.test(s) || s.length > 1000) return "";
        return publicHost(s) ? s : "";
    }

    /** هل الرابط لعنوان عام؟ (لا localhost ولا شبكة داخلية ولا عناوين خوادم Google الداخلية) */
    function publicHost(u) {
        let host = "";
        try { host = new URL(u).hostname.toLowerCase(); } catch (e) { return false; }
        return !!host && host !== "localhost" && !host.endsWith(".internal") && !host.endsWith(".local") && host.indexOf(":") < 0 &&
            !/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    }

    /** صورة آخر حلقة (احتياط أخير إن لم تكن للمسلسل صورة). */
    function latestEpisodeImage(seriesInfo) {
        const eps = seriesInfo && seriesInfo.episodes;
        if (!eps || typeof eps !== "object") return "";
        let best = null;
        Object.keys(eps).forEach((season) => {
            (Array.isArray(eps[season]) ? eps[season] : []).forEach((e) => {
                const sn = Number(e.season || season) || 0, en = Number(e.episode_num) || 0;
                if (!best || sn > best.sn || (sn === best.sn && en > best.en)) best = { sn, en, img: (e.info && e.info.movie_image) || "" };
            });
        });
        return best ? String(best.img || "") : "";
    }

    const INLINE_IMAGE_MAX = 150000;   // نفس حد الصورة المرفوعة من لوحة المدير (طول data:)

    /** نوع الصورة من أول بايتاتها (بعض اللوحات ترسل الصور بنوع octet-stream). */
    function sniffImageType(buf) {
        if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return "jpeg";
        if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return "png";
        if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
        if (buf.length > 6 && buf.toString("ascii", 0, 3) === "GIF") return "gif";
        return "";
    }

    /** يجلب صورة http ويعيدها data:image/...;base64 إن كانت صورة حقيقية ضمن الحد، وإلا "". */
    async function inlineImage(url) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 8000);
        try {
            // التحويلات تُتبع يدوياً (حتى 2) ويُفحص كل عنوان قبل الذهاب إليه
            let r = null, at = url;
            for (let hop = 0; hop < 3; hop++) {
                r = await fetch(at, { signal: ctl.signal, redirect: "manual", headers: { "User-Agent": "Mozilla/5.0" } });
                if (r.status < 300 || r.status >= 400) break;
                const next = r.headers.get("location");
                if (!next || hop === 2) return "";
                at = new URL(next, at).toString();
                if (!/^https?:\/\//i.test(at) || !publicHost(at)) return "";
            }
            if (!r || !r.ok) return "";
            const len = Number(r.headers.get("content-length")) || 0;
            if (len > INLINE_IMAGE_MAX) return "";
            const buf = Buffer.from(await r.arrayBuffer());
            const type = sniffImageType(buf);
            if (!type || buf.length < 500) return "";
            const data = "data:image/" + type + ";base64," + buf.toString("base64");
            return data.length <= INLINE_IMAGE_MAX ? data : "";
        } catch (e) {
            logger.warn("inline image failed", { error: e.message });
            return "";
        } finally {
            clearTimeout(timer);
        }
    }

    /** وصف عربي قصير (سطر واحد) من قصة العمل كما في السيرفر. بلا قصة = بلا وصف (لا نخترع شيئاً). */
    async function aiBlurb(item, plot) {
        if (!plot || plot.length < 25) return "";
        const prompt = "اكتب وصفاً عربياً قصيراً جداً (جملة واحدة، 70 إلى 100 حرف) يشوّق لمشاهدة هذا العمل في إشعار على الهاتف.\n" +
            "النوع: " + (item.kind === "movie" ? "فيلم" : "مسلسل") + " | الاسم: " + item.name + (item.year ? " | السنة: " + item.year : "") +
            (item.genre ? " | التصنيف: " + item.genre : "") + "\nالقصة كما في السيرفر: " + plot + "\n\n" +
            "الشروط: من القصة أعلاه فقط بلا أي معلومة إضافية، بلا حرق للأحداث، بلا اسم العمل، بلا نجوم أو تقييم، بلا إيموجي، " +
            "بالعربية الفصحى البسيطة. JSON فقط: {\"line\":\"...\"}";
        try {
            const r = await aiCallGemini(GEMINI_API_KEY.value(), ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest"], {
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.4, maxOutputTokens: 300, thinkingConfig: { thinkingBudget: 0 } }
            });
            let line = String((parseJsonLoose(r.text) || {}).line || "").replace(/\s+/g, " ").trim();
            if (!/[\u0600-\u06FF]/.test(line) || line.length < 15) return "";
            line = clip(line, 120);
            if (!/[.!؟…]$/.test(line)) line += ".";
            return line;
        } catch (e) {
            logger.warn("ai blurb failed", { key: item.key, error: e.message });
            return "";
        }
    }

    function withYear(c) {
        return c.year && c.name.indexOf(c.year) < 0 ? c.name + " (" + c.year + ")" : c.name;
    }

    /** نص الإشعار من البيانات حرفياً — اسم العمل كاملاً، ولا يُذكر اسم السيرفر المصدر أبداً. */
    function contentText(c, ep, blurb) {
        const rt = Number(c.rating) || 0;
        const stars = rt > 0 ? " ⭐ " + rt.toFixed(1) : "";
        const join = (head, cta) => blurb ? head + ".\n" + blurb + "\n" + cta : head + " — " + cta;
        if (c.kind === "movie") {
            return {
                title: "🎬 فيلم جديد على سيرفرات الميزو",
                message: join("تم توفير فيلم «" + withYear(c) + "»" + stars + " على سيرفرات الميزو", "شاهده الآن على مشغل الميزو 🍿")
            };
        }
        if (c.kind === "series") {
            return {
                title: "📺 مسلسل جديد على سيرفرات الميزو",
                message: join("تم توفير مسلسل «" + withYear(c) + "»" + stars + " على سيرفرات الميزو", "تابعه الآن على مشغل الميزو 🍿")
            };
        }
        const which = ep ? ("الحلقة " + ep.episode + (ep.season > 1 ? " من الموسم " + ep.season : "") + " من مسلسل ") : "حلقة جديدة من مسلسل ";
        return {
            title: "📺 حلقة جديدة على سيرفرات الميزو",
            message: join("تم توفير " + which + "«" + c.name + "» على سيرفرات الميزو", "شاهدها الآن على مشغل الميزو 🍿")
        };
    }

    async function seriesCooling(seriesId, now) {
        if (!seriesId) return false;
        const snap = await db().collection("notif_auto_log").doc("sercool_" + seriesId).get();
        return snap.exists && now - (Number(snap.data().at) || 0) < 3 * DAY_MS;
    }

    /**
     * مفتاح الحلقة برقمها: last_modified للمسلسل يتغير أيضاً عند تعديل بياناته في اللوحة، فمفتاح
     * ep_<id>_<mod> وحده كان يسمح بإعلان نفس الحلقة مرة ثانية بعد انتهاء تبريد المسلسل.
     */
    function episodeKey(seriesId, season, episode) {
        return "epn_" + seriesId + "_s" + (Number(season) || 0) + "e" + (Number(episode) || 0);
    }

    /**
     * يختار العمل التالي من قائمة الانتظار ويجهّز إشعاره كاملاً (النص + الوصف + الصورة) بلا إرسال.
     * opts.kinds: الأنواع المسموحة ("movie" / "series" = مسلسل جديد أو حلقة). opts.avoidKind: نوع يُفضَّل
     * تجنبه (آخر ما أُرسل). opts.avoidGenre: تصنيف آخر عمل أُرسل — يُفضَّل غيره إن لم يكن أضعف بأكثر من درجة.
     * المُعلن سابقاً والحلقات غير الحقيقية تُحذف من القائمة؛ المختار يبقى فيها حتى يُرسل فعلاً.
     */
    async function prepareNext(now, items, opts) {
        opts = opts || {};
        const src = await getSource();
        if (!src) return { error: "no_source" };
        const kindOk = (it) => !opts.kinds || opts.kinds.includes(kindGroup(it.kind));
        const top = items.filter(kindOk).reduce((m, it) => Math.max(m, Number(it.score) || 0), 0);
        const passes = [];
        if (opts.avoidKind) passes.push((it) => kindOk(it) && kindGroup(it.kind) !== opts.avoidKind);
        if (opts.avoidGenre) passes.push((it) => kindOk(it) && (it.genre || "") !== opts.avoidGenre && (Number(it.score) || 0) >= top - 1);
        passes.push(kindOk);
        let chosen = null, ep = null, seriesInfo = null, epChecks = 0;
        for (const pass of passes) {
            for (let i = 0; i < items.length && !chosen; i++) {
                const it = items[i];
                if (!pass(it)) continue;
                if (await alreadyAnnounced(it.key)) { items.splice(i--, 1); continue; }
                if (it.kind === "episode") {
                    if (await seriesCooling(it.seriesId, now)) continue;
                    // تعديل بيانات المسلسل في اللوحة يغيّر last_modified بلا حلقة جديدة:
                    // نتأكد أن آخر حلقة أُضيفت فعلاً خلال 4 أيام ولم يُعلن عنها، وإلا لا يُعلن (حد 3 طلبات لكل مرة)
                    if (epChecks >= 3) continue;
                    epChecks++;
                    let info = null;
                    try { info = await xtream(src, "get_series_info&series_id=" + encodeURIComponent(it.seriesId)); } catch (e) { info = null; }
                    const e = latestEpisodeOf(info);
                    const fresh = e && (!e.added || Math.floor(now / 1000) - e.added < 4 * 86400);
                    if (!e || !fresh || await alreadyAnnounced(episodeKey(it.seriesId, e.season, e.episode))) { items.splice(i--, 1); continue; }
                    ep = e;
                    seriesInfo = info;
                }
                chosen = it;
            }
            if (chosen) break;
        }
        if (!chosen) return { chosen: null };
        const det = await contentDetails(src, chosen, seriesInfo);
        const blurb = await aiBlurb(chosen, det.plot);
        const text = contentText(chosen, ep, blurb);
        return {
            chosen,
            payload: {
                key: chosen.key, kind: chosen.kind, name: chosen.name, seriesId: chosen.seriesId || "", year: String(chosen.year || ""),
                genre: String(chosen.genre || ""),
                title: text.title, message: clipLines(text.message, 400), image: det.image, blurb,
                episode: ep ? ep.episode : 0, season: ep ? ep.season : 0
            }
        };
    }

    /**
     * ما يحتاجه المشغل لفتح صفحة الفيلم/المسلسل عند الضغط على الإشعار. الحلقة الجديدة تفتح
     * صفحة مسلسلها. الرقم من سيرفرنا المصدر (للترجيح فقط: العميل قد يكون على سيرفر آخر).
     */
    function contentRef(p) {
        if (!p || !p.name || !["movie", "series", "episode"].includes(p.kind)) return {};
        const isMovie = p.kind === "movie";
        return {
            contentType: isMovie ? "movie" : "series",
            contentName: String(p.name),
            contentYear: String(p.year || ""),
            contentId: isMovie ? String(p.key || "").replace(/^vod_/, "") : String(p.seriesId || "")
        };
    }

    /** يرسل إشعاراً جاهزاً (من خانة الجدول أو زر المدير) ويسجّله حتى لا يتكرر. */
    async function sendPrepared(p, now, by) {
        const id = await createAutoNotification(Object.assign({
            type: "content", kind: "auto_content",
            title: p.title, message: p.message, image: p.image || ""
        }, contentRef(p)));
        await logAnnounced(p.key, { kind: p.kind, notificationId: id, title: p.name, by: by || "auto" });
        if (p.seriesId) await logAnnounced("sercool_" + p.seriesId, { kind: "series_cooldown", title: p.name });
        if (p.kind === "episode" && p.episode) {
            await logAnnounced(episodeKey(p.seriesId, p.season, p.episode), { kind: "episode", notificationId: id, title: p.name });
        }
        const poolRef = db().collection("notif_auto").doc("pool");
        const pool = (await poolRef.get()).data() || {};
        const items = (Array.isArray(pool.items) ? pool.items : []).filter((x) => x.key !== p.key);
        await poolRef.set({ items }, { merge: true });
        const { ref, s } = await loadState(now);
        noteSent(s, p.kind, p.genre, now);
        await ref.set(countFields(s), { merge: true });
        logger.info("auto content sent", { id, key: p.key, name: p.name, kind: p.kind, by: by || "auto", image: !!p.image });
        return id;
    }

    // ------------------------------------------------------------------ جدول المدير (الخانات)

    /**
     * ترتيب الأنواع لخانة واحدة (الأول يُجرَّب أولاً). القوة: درجة أقوى عمل (8–10) أو أهمية المباراة.
     * التنويع: −2.5 لكل مرة أُرسل فيها النوع اليوم، −2 إن كان نفس آخر إشعار، −3 إن حجزه المدير لخانة لاحقة.
     * المباراة: +1.5 إن بقي على بدايتها 4 ساعات أو أقل. وإن بقي أكثر من 4 ساعات وتوجد خانة لاحقة
     * (ذكية أو مباراة) قبل موعدها، تُترك لتلك الخانة كلياً (لا تُستهلك مبكراً) إلا في خانة "مباراة".
     * الخانة ذات النوع المحدد تأخذ نوعها أولاً دائماً، والباقي احتياط إن لم يوجد فيه شيء قوي.
     */
    function rankKinds(slotType, now, s, later, best) {
        const today = s.kindsToday || [];
        const deferMatch = (k) => {
            if (k !== "match" || slotType === "match") return false;
            const ko = best.match.kickoff;
            return ko - now > 4 * HOUR_MS &&
                later.some((l) => (l.type === "smart" || l.type === "match") && l.at <= ko - 30 * 60 * 1000);
        };
        const scored = ["movie", "series", "match"].filter((k) => best[k] && !deferMatch(k)).map((k) => {
            let sc = k === "match" ? best.match.importance : (Number(best[k].score) || 8);
            sc -= 2.5 * today.filter((x) => x === k).length;
            if (s.lastKind === k) sc -= 2;
            if (later.some((l) => l.type === k)) sc -= 3;
            if (k === "match" && best.match.kickoff - now <= 4 * HOUR_MS) sc += 1.5;
            if (slotType === k) sc += 100;
            return { k, sc };
        });
        return scored.sort((a, b) => b.sc - a.sc).map((x) => x.k);
    }

    /** ينفّذ خانة واحدة حان وقتها: يجمع المرشحين، يرتب الأنواع، ويرسل أول ما ينجح. */
    async function runSlot(slot, now, settings, later) {
        const { s } = await loadState(now);
        const matches = await strongMatchesToday(now, false);
        let items = [], contentErr = "";
        // خانة مباراة وفيها مباراة قوية: لا داعي لقراءة كتالوج السيرفر المصدر
        if (!(slot.type === "match" && matches.length)) {
            try {
                const refresh = await refreshPool(s, settings, now, false);
                if (refresh.error) contentErr = refresh.error;
                else items = ((await db().collection("notif_auto").doc("pool").get()).data() || {}).items || [];
            } catch (e) {
                contentErr = "source_error";
                logger.warn("slot catalog read failed", { slot: slot.t, error: e.message });
            }
        }
        const best = {};
        if (matches.length) best.match = matches[0];
        for (const k of ["movie", "series"]) {
            for (const it of items) {
                if (kindGroup(it.kind) !== k) continue;
                if (await alreadyAnnounced(it.key)) continue;
                best[k] = it;
                break;
            }
        }
        const order = rankKinds(slot.type, now, s, later, best);
        const poolRef = db().collection("notif_auto").doc("pool");
        for (const k of order) {
            const fallback = slot.type !== "smart" && slot.type !== k;
            if (k === "match") {
                const r = await sendMatches(matchGroup(matches), now, "slot:" + slot.t);
                return { r: "sent", kind: "match", title: r.title, fallback };
            }
            const prep = await prepareNext(now, items, { kinds: [k], avoidGenre: s.lastGenre || "" });
            await poolRef.set({ items }, { merge: true });
            if (prep.error) { contentErr = prep.error; continue; }
            if (!prep.chosen) continue;
            await sendPrepared(prep.payload, now, "slot:" + slot.t);
            return { r: "sent", kind: kindGroup(prep.payload.kind), title: prep.payload.name, fallback };
        }
        return { r: "skipped", why: contentErr && !matches.length ? contentErr : "nothing_strong" };
    }

    /** يُستدعى كل 5 دقائق: يرسل خانة واحدة على الأكثر حان وقتها ولم تُنفَّذ. */
    async function runDueSlot(now) {
        const settings = await getSettings();
        if (!settings.enabled) return { skipped: "disabled" };
        if (inQuietHours(now)) return { skipped: "quiet_hours" };
        const { s } = await loadState(now);
        const done = {};
        s.slotsDone.forEach((e) => { done[e.t] = e; });
        const slots = settings.schedule.map((x) => Object.assign({ at: libyaTimeToday(x.t, now) }, x));
        for (let i = 0; i < slots.length; i++) {
            const sl = slots[i];
            if (now < sl.at) break;
            if (!slotIsOpen(done[sl.t], now)) continue;
            if (now > sl.at + SLOT_WINDOW_MS) {
                await markSlot(sl.t, { r: "missed" }, now);
                continue;
            }
            const { lastSentAt } = await recentActivity(now);
            if (lastSentAt && now - lastSentAt < SLOT_AFTER_OTHER_MS) {
                // إشعار آخر قبل قليل (يدوي غالباً): ننتظر، ونلغي إن لم يبق وقت في نافذة الخانة
                if (lastSentAt + SLOT_AFTER_OTHER_MS > sl.at + SLOT_WINDOW_MS) await markSlot(sl.t, { r: "skipped", why: "recent_notification" }, now);
                return { waiting: sl.t };
            }
            if (!(await claimSlot(sl.t, now))) return { busy: sl.t };
            let res;
            try {
                res = await runSlot(sl, now, settings, slots.slice(i + 1));
            } catch (err) {
                logger.error("slot failed", { slot: sl.t, error: err.message });
                res = { r: "error", why: err.message };
            }
            await markSlot(sl.t, res, now);
            return Object.assign({ slot: sl.t, type: sl.type }, res);
        }
        return { idle: true };
    }

    // ------------------------------------------------------------------ القادم (لوحة المدير)

    /** حالة كل خانة اليوم كما يراها المدير، وخانات الغد. */
    function slotPlan(settings, s, now) {
        const done = {};
        (s.slotsDone || []).forEach((e) => { done[e.t] = e; });
        const today = settings.schedule.map((x) => {
            const at = libyaTimeToday(x.t, now);
            const e = done[x.t];
            const row = { t: x.t, type: x.type, at };
            if (e && e.r !== "running") return Object.assign(row, { status: e.r, kind: e.kind || "", title: e.title || "", why: e.why || "", fallback: !!e.fallback });
            if (e) return Object.assign(row, { status: "running" });
            if (!settings.enabled) return Object.assign(row, { status: "disabled" });
            if (at > now) return Object.assign(row, { status: "next" });
            return Object.assign(row, { status: now <= at + SLOT_WINDOW_MS ? "waiting" : "missed" });
        });
        const tomorrow = settings.schedule.map((x) => ({ t: x.t, type: x.type, at: libyaTimeToday(x.t, now) + DAY_MS, status: settings.enabled ? "tomorrow" : "disabled" }));
        return { today, tomorrow };
    }

    async function upcoming(now) {
        const settings = await getSettings();
        const { s } = await loadState(now);
        const pick = (d, id) => ({
            id, title: d.title || "", message: d.message || "", image: /^https:\/\//i.test(d.image || "") ? d.image : (d.image ? "attached" : ""),
            kind: d.kind || d.type || "", auto: !!d.auto
        });
        // المجدول يدوياً (وإشعارات مباريات قديمة مجدولة إن بقيت)
        const scheduled = [];
        try {
            const snap = await db().collection("broadcast_notifications").where("pending", "==", true)
                .orderBy("scheduledFor", "asc").limit(20).get();
            snap.forEach((doc) => {
                const d = doc.data() || {};
                if (d.active === false) return;
                scheduled.push(Object.assign(pick(d, doc.id), { at: Number(d.scheduledFor) || Number(d.timestamp) || 0 }));
            });
        } catch (e) {
            logger.warn("upcoming scheduled failed", { error: e.message });
        }
        // ما أُرسل اليوم (العدّادات الحقيقية: seenCount / clickCount من trackNotification)
        const sent = [];
        const t = libyaDate(now);
        const dayStart = Date.UTC(t.y, t.m - 1, t.d, 0, 0) - LIBYA_OFFSET_MS;
        try {
            const snap = await db().collection("broadcast_notifications").where("timestamp", ">=", dayStart)
                .orderBy("timestamp", "desc").limit(25).get();
            snap.forEach((doc) => {
                const d = doc.data() || {};
                if (d.pending === true || d.active === false || (d.targetUid && d.targetUid !== "")) return;
                sent.push(Object.assign(pick(d, doc.id), { at: Number(d.timestamp) || 0, views: Number(d.seenCount) || 0, clicks: Number(d.clickCount) || 0 }));
            });
        } catch (e) {
            logger.warn("upcoming sent failed", { error: e.message });
        }
        const { lastSentAt } = await recentActivity(now);
        const pool = (await db().collection("notif_auto").doc("pool").get()).data() || {};
        const queue = (pool.items || []).slice(0, 6).map((x) => ({
            name: x.name, kind: x.kind, score: x.score, rating: x.rating, image: httpsImage(x.image), text: contentText(x).message
        }));
        let matches = [];
        try { matches = (await strongMatchesToday(now, true)).slice(0, 6); } catch (e) { matches = []; }
        return {
            now, settings, state: { autoCount: s.autoCount || 0, matchCount: s.matchCount || 0, contentCount: s.contentCount || 0, kindsToday: s.kindsToday || [], lastSentAt },
            plan: slotPlan(settings, s, now), scheduled, sent, queue, matches
        };
    }

    // ------------------------------------------------------------------ الجدولة

    // صباحاً قبل أول خانة ممكنة (10:00): القنوات الناقلة ومباريات مهمة ليست في ESPN (بحث جوجل مؤكد).
    // إرسال إشعارات المباريات صار من خانات جدول المدير.
    const autoMatchNotifications = onSchedule({
        schedule: "30 9 * * *", timeZone: "Africa/Tripoli", secrets: [GEMINI_API_KEY], timeoutSeconds: 300
    }, async () => {
        if (!sports) return;
        try {
            const r = await sports.dailyChannelsAndExtras(Date.now());
            logger.info("daily match channels", { espnOk: r.espnOk, channels: r.channels || 0, extra: r.extra || 0 });
        } catch (e) {
            logger.error("daily match channels failed", { error: e.message });
        }
    });

    // مشغّل جدول المدير: كل 5 دقائق يرسل الخانة التي حان وقتها (القراءة سريعة حين لا شيء مستحق).
    const autoContentNotifications = onSchedule({
        schedule: "*/5 * * * *", timeZone: "Africa/Tripoli", secrets: [GEMINI_API_KEY],
        timeoutSeconds: 540, memory: "1GiB"
    }, async () => {
        try {
            const r = await runDueSlot(Date.now());
            if (r && (r.slot || r.waiting || r.busy)) logger.info("auto slot", r);
        } catch (e) {
            logger.error("auto slot runner failed", { error: e.message });
        }
    });

    // ------------------------------------------------------------------ لوحة المدير

    /**
     * أدوات المدير للإشعارات التلقائية:
     * - saveSource: حفظ حساب المشغل المصدر (لا يُعاد للمتصفح أبداً بعد الحفظ)
     * - testSource: التأكد أن الحساب يعمل
     * - previewMatches / previewContent: معاينة ما سيُرسل بلا إرسال
     * - status: الإعدادات والحالة ووجود حساب المصدر
     */
    const adminAutoNotif = onCall({ secrets: [GEMINI_API_KEY], timeoutSeconds: 300, memory: "1GiB" }, async (request) => {
        await requireAdmin(request);
        const d = request.data || {};
        const now = Date.now();
        switch (d.action) {
        case "saveSource": {
            const serverCode = String(d.serverCode || "").slice(0, 6);
            const host = String(d.host || (await liveServerHost(serverCode)) || "").trim().replace(/\/+$/, "");
            const username = String(d.username || "").trim().slice(0, 80);
            const password = String(d.password || "").slice(0, 120);
            if (!/^https?:\/\/[^\s]+$/i.test(host) || !username || !password) {
                throw new HttpsError("invalid-argument", "أكمل بيانات الحساب (السيرفر واسم المستخدم وكلمة المرور).");
            }
            const src = { host, username, password, serverCode };
            let info;
            try {
                info = (await xtream(src, "")).user_info || {};
            } catch (e) {
                throw new HttpsError("unavailable", "تعذر الاتصال بالسيرفر: " + e.message);
            }
            if (Number(info.auth) !== 1) throw new HttpsError("failed-precondition", "السيرفر رفض الحساب (بيانات خاطئة أو منتهي).");
            const prev = await getSource();
            await db().collection("admin_private").doc("notif_source").set(Object.assign({ updatedAt: now }, src));
            if (!prev || prev.host !== host) {
                await db().collection("notif_auto").doc("state").set(
                    { vodWatermark: 0, seriesWatermark: 0, vodAddedMark: 0, vodIdMark: 0, seriesIdMark: 0, seriesModMark: 0, poolDay: "" }, { merge: true });
                await db().collection("notif_auto").doc("pool").set({ items: [], updatedAt: now });
            }
            return { ok: true, status: info.status || "", exp: Number(info.exp_date) || 0 };
        }
        case "testSource": {
            const src = await getSource();
            if (!src) return { ok: false, error: "no_source" };
            try {
                const info = (await xtream(src, "")).user_info || {};
                return { ok: Number(info.auth) === 1, status: info.status || "", exp: Number(info.exp_date) || 0 };
            } catch (e) {
                return { ok: false, error: e.message };
            }
        }
        case "saveSettings": {
            const s = d.settings || {};
            const v = checkSchedule(s.schedule);
            if (v.error) throw new HttpsError("invalid-argument", v.error);
            const enabled = s.enabled !== false;
            const prev = await getSettings();
            const clean = {
                enabled,
                schedule: v.schedule,
                minRating: Math.max(5, Math.min(9.5, Number(s.minRating) || DEFAULT_SETTINGS.minRating)),
                // للتوافق مع لوحات قديمة مفتوحة: نفس معنى enabled
                matches: enabled, content: enabled,
                updatedAt: now
            };
            await db().collection("notif_settings").doc("auto").set(clean, { merge: true });
            // خانة جديدة وقتها مضى اليوم: لا تُرسل متأخرة فجأة بعد الحفظ (تبدأ من الغد)
            const oldTimes = new Set(prev.schedule.map((x) => x.t));
            const { s: st } = await loadState(now);
            for (const x of v.schedule) {
                if (oldTimes.has(x.t) || libyaTimeToday(x.t, now) > now || st.slotsDone.some((e) => e.t === x.t)) continue;
                await markSlot(x.t, { r: "skipped", why: "added_late" }, now);
            }
            return { ok: true, settings: normalizeSettings(clean) };
        }
        case "previewMatches":
            try {
                return { matches: await strongMatchesToday(now, true) };
            } catch (e) {
                return { error: e.message };
            }
        case "upcoming":
            return await upcoming(now);
        case "prepareContent": {
            // زر المدير "إشعار تلقائي الآن": يقرأ المضاف حديثاً من جديد ويجهّز الإشعار التالي كاملاً بلا إرسال،
            // ويُحفظ كما هو حتى يُرسل نفس ما رآه المدير بالضبط عند التأكيد. يفضّل نوعاً غير آخر ما أُرسل.
            const settings = await getSettings();
            const { s } = await loadState(now);
            const refresh = await refreshPool(s, settings, now, false);
            if (refresh.error) return refresh;
            const poolRef = db().collection("notif_auto").doc("pool");
            const pool = (await poolRef.get()).data() || {};
            const items = Array.isArray(pool.items) ? pool.items : [];
            const prep = await prepareNext(now, items, { avoidKind: s.lastKind || "", avoidGenre: s.lastGenre || "" });
            await poolRef.set({ items }, { merge: true });
            if (prep.error) return prep;
            if (!prep.chosen) return { empty: true, candidates: refresh.candidates, totals: refresh.totals };
            await db().collection("notif_auto").doc("prepared").set(Object.assign({ preparedAt: now }, prep.payload));
            const { lastSentAt } = await recentActivity(now);
            return { payload: prep.payload, lastSentAt, state: { autoCount: s.autoCount || 0, contentCount: s.contentCount || 0 } };
        }
        case "sendPrepared": {
            const pRef = db().collection("notif_auto").doc("prepared");
            const p = (await pRef.get()).data();
            if (!p || !p.key || p.key !== String(d.key || "")) throw new HttpsError("failed-precondition", "جهّز الإشعار من جديد ثم أرسله.");
            if (now - (Number(p.preparedAt) || 0) > 30 * 60 * 1000) throw new HttpsError("failed-precondition", "مرّ أكثر من نصف ساعة على التجهيز، جهّزه من جديد.");
            if (await alreadyAnnounced(p.key) || (p.kind === "episode" && p.episode && await alreadyAnnounced(episodeKey(p.seriesId, p.season, p.episode)))) {
                throw new HttpsError("already-exists", "هذا العمل أُعلن عنه سابقاً.");
            }
            const id = await sendPrepared(p, now, "admin:" + request.auth.uid);
            await pRef.delete();
            return { ok: true, id };
        }
        case "previewContent":
            try {
                const { s } = await loadState(now);
                const r = await refreshPool(s, await getSettings(), now, true);
                if (r && Array.isArray(r.picks)) r.picks = r.picks.map((x) => Object.assign({ text: contentText(x).message }, x));
                return r;
            } catch (e) {
                return { error: e.message };
            }
        case "status":
        default: {
            const settings = await getSettings();
            const srcSnap = await db().collection("admin_private").doc("notif_source").get();
            const src = srcSnap.exists ? srcSnap.data() : null;
            const { s } = await loadState(now);
            const pool = (await db().collection("notif_auto").doc("pool").get()).data() || {};
            return {
                settings,
                source: src ? { serverCode: src.serverCode || "", serverName: SERVER_NAMES[src.serverCode] || src.host, username: src.username, updatedAt: src.updatedAt || 0 } : null,
                state: { day: s.day, autoCount: s.autoCount || 0, matchCount: s.matchCount || 0, contentCount: s.contentCount || 0, kindsToday: s.kindsToday || [], initialized: !!(s.vodAddedMark || s.vodIdMark || s.seriesModMark) },
                pool: (pool.items || []).slice(0, 10).map((x) => ({ name: x.name, kind: x.kind, score: x.score, rating: x.rating, text: contentText(x).message }))
            };
        }
        }
    });

    return {
        functions: {
            pushBroadcastNotification,
            sendScheduledNotifications,
            trackNotification,
            autoMatchNotifications,
            autoContentNotifications,
            adminAutoNotif
        },
        sendPush,
        pushData,
        _test: { matchPicture, matchText, strongMatchesToday, clipLines, contentRef, parseJsonLoose, libyaTimeToday, libyaDate, scanCatalog, ratingOf, inQuietHours, cleanName, contentText, rankWithAi, latestEpisode, latestEpisodeOf, httpsImage, aiBlurb, contentDetails, checkSchedule, normalizeSettings, rankKinds, matchText, runDueSlot, slotPlan, upcoming, prepareNext, episodeKey }
    };
};
