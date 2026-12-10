/**
 * نظام الإشعارات: الإرسال (Push)، عدّاد المشاهدات والضغطات، والإشعارات التلقائية
 * (المباريات القوية، وأقوى الأفلام والمسلسلات المضافة حديثاً).
 *
 * قواعد عدم الإزعاج (الأهم في هذا الملف — الإشعار باب الدعاية، والزبون المنزعج يكتم التطبيق):
 * - لا إشعار تلقائي بين منتصف الليل و 10 صباحاً بتوقيت ليبيا.
 * - حد يومي للتلقائي كله (AUTO_DAILY_CAP)، ومنه حد للمباريات وحد للأفلام والمسلسلات.
 * - لا إشعار تلقائي خلال ساعتين ونصف من أي إشعار آخر (يدوي أو تلقائي)، ولا قبل مباراة مجدولة بساعتين.
 * - لا يُعلن عن نفس الفيلم/المسلسل/المباراة مرتين (notif_auto_log).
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

const AUTO_DAILY_CAP = 5;            // كل الإشعارات التلقائية في اليوم
const AUTO_GAP_MS = 2.5 * HOUR_MS;   // أقل فاصل بين إشعار وآخر
const QUIET_FROM_HOUR = 0, QUIET_TO_HOUR = 10;

const DEFAULT_SETTINGS = {
    matches: true,
    content: true,
    maxMatchesPerDay: 2,
    maxContentPerDay: 3,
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

    async function getSettings() {
        try {
            const s = await db().collection("notif_settings").doc("auto").get();
            return Object.assign({}, DEFAULT_SETTINGS, s.exists ? s.data() : {});
        } catch (e) {
            return Object.assign({}, DEFAULT_SETTINGS);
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
        const devKey = crypto.createHash("sha1").update(uid ? "u:" + uid : "d:" + device).digest("hex").slice(0, 24);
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
            } else if (event === "click" && !vSnap.data().clicked) {
                tx.update(vRef, { clicked: true, clickedAt: now });
                tx.update(nRef, { clickCount: FieldValue.increment(1) });
            }
        });
        return { ok: true };
    });

    // ------------------------------------------------------------------ حالة التلقائي

    async function loadState(now) {
        const ref = db().collection("notif_auto").doc("state");
        const snap = await ref.get();
        const s = snap.exists ? snap.data() : {};
        const day = libyaDate(now).key;
        if (s.day !== day) {
            s.day = day;
            s.autoCount = 0;
            s.matchCount = 0;
            s.contentCount = 0;
        }
        return { ref, s };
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

    function matchPrompt(dayKey) {
        return "Today is " + dayKey + " (Libya time, UTC+2). Use Google Search to find TODAY's most important football matches " +
            "that Libyan and Arab fans care about: UEFA Champions League, big Europa League games, top clashes in the Premier League, " +
            "La Liga, Serie A, Bundesliga and Ligue 1 (derbies or games between top clubs), Saudi Pro League big games (Al Hilal, Al Nassr, " +
            "Al Ittihad, Al Ahli), Egyptian derby (Al Ahly, Zamalek), CAF Champions League, Club World Cup, and national teams " +
            "(World Cup and qualifiers, AFCON, Arab Cup, Euro, Copa America). Always include any match of the Libya national team. " +
            "Skip ordinary or minor matches.\n" +
            "For each match give the kickoff converted to Libya time (24h HH:MM), the main Arabic TV channel that broadcasts it in the " +
            "Middle East and North Africa (for example beIN SPORTS 1 HD, beIN SPORTS 2 HD, SSC 1, ON Time Sports), and importance from 1 to 10 " +
            "(10 = El Clasico or a Champions League knockout between giants, 8 = big clash, below 7 = not worth a notification).\n" +
            "Only include matches whose date and kickoff time are confirmed by today's search results. Never guess.\n" +
            "Write title and message in Arabic for a push notification of the IPTV service \"سيرفرات الميزو\": title at most 55 characters with " +
            "fitting emojis; message at most 190 characters with the two teams, the competition, the time followed by \"بتوقيت ليبيا\", the channel, " +
            "and a short invitation to watch it on مشغل الميزو.\n" +
            "Reply with JSON only, no extra text:\n" +
            "{\"matches\":[{\"home\":\"Arabic name\",\"away\":\"Arabic name\",\"competition\":\"Arabic\",\"time\":\"HH:MM\",\"channel\":\"...\"," +
            "\"importance\":9,\"title\":\"...\",\"message\":\"...\"}]}\n" +
            "If there is no important match today reply {\"matches\":[]}.";
    }

    /** يجلب مباريات اليوم المهمة (بحث جوجل مؤكد). يرمي خطأ إن لم يتأكد البحث. */
    async function fetchTodayMatches(now) {
        const dayKey = libyaDate(now).key;
        const body = {
            contents: [{ role: "user", parts: [{ text: matchPrompt(dayKey) }] }],
            tools: [{ googleSearch: {} }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: 1024 } }
        };
        const r = await aiCallGemini(GEMINI_API_KEY.value(), ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest"], body);
        // بلا مصادر = لم يُستعمل البحث (نفدت الحصة): لا نعلن مباريات من ذاكرة النموذج
        if (!r.sources || !r.sources.length) throw new Error("search not used (quota?) — matches not verified");
        const parsed = parseJsonLoose(r.text);
        const list = Array.isArray(parsed.matches) ? parsed.matches : [];
        return list.map((m) => ({
            home: clip(m.home, 40), away: clip(m.away, 40), competition: clip(m.competition, 60),
            time: clip(m.time, 12), channel: clip(m.channel, 40), importance: Number(m.importance) || 0,
            title: clip(m.title, 70), message: clip(m.message, 230),
            kickoff: libyaTimeToday(m.time, now)
        })).filter((m) => m.home && m.away && m.kickoff > 0)
            .sort((a, b) => b.importance - a.importance || a.kickoff - b.kickoff);
    }

    function hhmmLibya(ms) { return new Date(ms + LIBYA_OFFSET_MS).toISOString().slice(11, 16); }

    /**
     * مباريات اليوم من جدول ESPN (الوقت والفرق أرقام حقيقية، والذكاء الاصطناعي للأهمية والقناة فقط).
     * null = ESPN غير متاحة → نرجع للطريقة الاحتياطية (بحث جوجل).
     */
    async function matchesFromEspn(now, dryRun) {
        if (!sports) return null;
        const dayKey = libyaDate(now).key;
        let sch = null;
        if (dryRun) {
            sch = await sports.readSchedule();
            if (!sch || sch.today !== dayKey) sch = await sports.fullRefresh(now);
        } else {
            const r = await sports.dailyChannelsAndExtras(now);
            sch = r && r.espnOk ? r.schedule : null;
        }
        if (!sch || !sch.days || !Array.isArray(sch.days[dayKey])) return null;
        return sch.days[dayKey].filter((m) => m.st === "pre").map((m) => ({
            id: m.id, home: m.h.ar || m.h.n, away: m.a.ar || m.a.n, competition: m.lgAr || "",
            time: hhmmLibya(m.ko), channel: m.ch || "", importance: Number(m.imp) || 0, kickoff: m.ko, src: m.src
        })).sort((a, b) => b.importance - a.importance || a.kickoff - b.kickoff);
    }

    /** يختار المباريات ويجدول إشعاراتها قبل البداية بساعة ونصف. dryRun للمعاينة من لوحة المدير. */
    async function runMatches(now, dryRun) {
        const settings = await getSettings();
        if (!settings.matches && !dryRun) return { skipped: "disabled" };
        const dayKey = libyaDate(now).key;
        let matches = null, source = "espn";
        try {
            matches = await matchesFromEspn(now, dryRun);
        } catch (e) {
            logger.warn("ESPN matches failed — falling back to search", { error: e.message });
        }
        if (!matches) {
            source = "ai_search";
            matches = await fetchTodayMatches(now);
        }

        const max = Math.max(0, Math.min(3, Number(settings.maxMatchesPerDay) || 0));
        const strong = matches.filter((m) => m.importance >= 8 && m.kickoff > now + 40 * 60 * 1000);
        const picked = [];
        for (const m of strong) {
            if (picked.length >= max) break;
            const key = "match_" + dayKey + "_" + (m.id ? String(m.id) : crypto.createHash("sha1").update(m.home + "|" + m.away).digest("hex").slice(0, 12));
            if (!dryRun && await alreadyAnnounced(key)) continue;
            picked.push(Object.assign({ key }, m));
        }

        // مباراتان تبدآن متقاربتين (أقل من 3 ساعات): إشعار واحد يجمعهما بدل إشعارين
        const groups = [];
        for (const m of picked) {
            const g = groups.find((x) => Math.abs(x[0].kickoff - m.kickoff) < 3 * HOUR_MS && x.length < 2);
            if (g) g.push(m); else groups.push([m]);
        }

        const out = [];
        for (const g of groups) {
            const first = g.reduce((a, b) => (a.kickoff <= b.kickoff ? a : b));
            const sendAt = Math.max(first.kickoff - 90 * 60 * 1000, now + 5 * 60 * 1000);
            let title, message;
            if (g.length === 1) {
                const libya = /ليبيا/.test(first.home + first.away);
                title = libya ? ("🇱🇾 منتخبنا اليوم: " + first.home + " × " + first.away)
                    : ((first.importance >= 10 ? "🔥 قمة اليوم: " : "⚽ مباراة اليوم: ") + first.home + " × " + first.away);
                message = (first.competition ? first.competition + " — " : "") + "الساعة " + first.time + " بتوقيت ليبيا" +
                    (first.channel ? " على " + first.channel : "") + ". شاهدها مباشرة على مشغل الميزو 📺";
            } else {
                title = "⚽🔥 قمتان كرويتان الليلة";
                message = g.map((m) => m.home + " × " + m.away + " (" + m.time + (m.channel ? " — " + m.channel : "") + ")").join(" | ") +
                    " بتوقيت ليبيا. لا تفوّتها على مشغل الميزو!";
            }
            const item = { title: clip(title, 70), message: clip(message, 260), sendAt, matches: g.map((m) => m.home + " × " + m.away) };
            out.push(item);
            if (dryRun) continue;
            const id = await createAutoNotification({
                type: "match", kind: "auto_match",
                title: item.title, message: item.message,
                pending: true, scheduledFor: sendAt, timestamp: sendAt
            });
            for (const m of g) await logAnnounced(m.key, { kind: "match", notificationId: id, title: m.home + " × " + m.away });
        }
        return { source, found: matches.length, strong: strong.length, scheduled: out };
    }

    // ------------------------------------------------------------------ الأفلام والمسلسلات

    async function getSource() {
        const snap = await db().collection("admin_private").doc("notif_source").get();
        if (!snap.exists) return null;
        const s = snap.data() || {};
        const host = String(s.host || SERVER_HOSTS[s.serverCode] || "").replace(/\/+$/, "");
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
        const image = httpsImage(firstOf(info.backdrop_path)) || httpsImage(info.movie_image) || httpsImage(info.cover_big) ||
            httpsImage(info.cover) || httpsImage(item.image);
        return { plot, image };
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

    /** تنويع اليوم: فيلم صباحاً، مسلسل أو حلقة عصراً، والأقوى ليلاً. */
    function slotPrefers(now, kind) {
        const h = libyaDate(now).hour;
        if (h < 14) return kind === "movie";
        if (h < 19) return kind === "series" || kind === "episode";
        return true;
    }

    async function seriesCooling(seriesId, now) {
        if (!seriesId) return false;
        const snap = await db().collection("notif_auto_log").doc("sercool_" + seriesId).get();
        return snap.exists && now - (Number(snap.data().at) || 0) < 3 * DAY_MS;
    }

    /**
     * يختار العمل التالي من قائمة الانتظار ويجهّز إشعاره كاملاً (النص + الوصف + الصورة) بلا إرسال.
     * المُعلن سابقاً والحلقات غير الحقيقية تُحذف من القائمة؛ المختار يبقى فيها حتى يُرسل فعلاً.
     */
    async function prepareNext(now, items) {
        const src = await getSource();
        if (!src) return { error: "no_source" };
        let chosen = null, ep = null, seriesInfo = null, epChecks = 0;
        for (const pass of [true, false]) {
            for (let i = 0; i < items.length && !chosen; i++) {
                const it = items[i];
                if (pass && !slotPrefers(now, it.kind)) continue;
                if (await alreadyAnnounced(it.key)) { items.splice(i--, 1); continue; }
                if (it.kind === "episode") {
                    if (await seriesCooling(it.seriesId, now)) continue;
                    // تعديل بيانات المسلسل في اللوحة يغيّر last_modified بلا حلقة جديدة:
                    // نتأكد أن آخر حلقة أُضيفت فعلاً خلال 4 أيام، وإلا لا يُعلن (حد 3 طلبات لكل مرة)
                    if (epChecks >= 3) continue;
                    epChecks++;
                    let info = null;
                    try { info = await xtream(src, "get_series_info&series_id=" + encodeURIComponent(it.seriesId)); } catch (e) { info = null; }
                    const e = latestEpisodeOf(info);
                    const fresh = e && (!e.added || Math.floor(now / 1000) - e.added < 4 * 86400);
                    if (!e || !fresh) { items.splice(i--, 1); continue; }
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

    /** يرسل إشعاراً جاهزاً (من الخانة الآلية أو زر المدير) ويسجّله حتى لا يتكرر. */
    async function sendPrepared(p, s, ref, now, by) {
        const id = await createAutoNotification(Object.assign({
            type: "content", kind: "auto_content",
            title: p.title, message: p.message, image: p.image || ""
        }, contentRef(p)));
        await logAnnounced(p.key, { kind: p.kind, notificationId: id, title: p.name, by: by || "auto" });
        if (p.seriesId) await logAnnounced("sercool_" + p.seriesId, { kind: "series_cooldown", title: p.name });
        const poolRef = db().collection("notif_auto").doc("pool");
        const pool = (await poolRef.get()).data() || {};
        const items = (Array.isArray(pool.items) ? pool.items : []).filter((x) => x.key !== p.key);
        await poolRef.set({ items }, { merge: true });
        s.autoCount = (s.autoCount || 0) + 1;
        s.contentCount = (s.contentCount || 0) + 1;
        s.lastAutoAt = now;
        await ref.set(s, { merge: true });
        logger.info("auto content sent", { id, key: p.key, name: p.name, kind: p.kind, by: by || "auto", image: !!p.image });
        return id;
    }

    async function runContentSlot(now, dryRun) {
        const settings = await getSettings();
        if (!settings.content && !dryRun) return { skipped: "disabled" };
        const { ref, s } = await loadState(now);
        if (dryRun) return await refreshPool(s, settings, now, true);

        // قواعد عدم الإزعاج أولاً: لا نقرأ السيرفر المصدر إن لم يكن الإرسال مسموحاً الآن
        const gate = await canSendAuto(s, now, "content", settings);
        if (gate) {
            await ref.set(s, { merge: true });
            return { skipped: gate };
        }
        // قراءة المضاف حديثاً من جديد قبل كل إشعار
        const refresh = await refreshPool(s, settings, now, false);
        if (refresh.error) {
            await ref.set(s, { merge: true });
            return refresh;
        }
        const poolRef = db().collection("notif_auto").doc("pool");
        const pool = (await poolRef.get()).data() || {};
        const items = Array.isArray(pool.items) ? pool.items : [];
        const prep = await prepareNext(now, items);
        await poolRef.set({ items }, { merge: true });
        if (prep.error) {
            await ref.set(s, { merge: true });
            return prep;
        }
        if (!prep.chosen) {
            await ref.set(s, { merge: true });
            return { skipped: "nothing_strong", refresh: { candidates: refresh.candidates, totals: refresh.totals } };
        }
        const id = await sendPrepared(prep.payload, s, ref, now, "auto");
        return { sent: prep.payload.name, kind: prep.payload.kind, id, text: { title: prep.payload.title, message: prep.payload.message } };
    }

    // ------------------------------------------------------------------ القادم (لوحة المدير)

    const CONTENT_SLOT_HOURS = [11, 16, 21];

    /** أوقات خانات الأفلام القادمة (بتوقيت ليبيا) خلال 24 ساعة. */
    function nextContentSlots(now) {
        const out = [];
        const t = libyaDate(now);
        for (let dayOff = 0; dayOff < 2; dayOff++) {
            CONTENT_SLOT_HOURS.forEach((h) => {
                const at = Date.UTC(t.y, t.m - 1, t.d + dayOff, h, 0) - LIBYA_OFFSET_MS;
                if (at > now && at - now < DAY_MS) out.push(at);
            });
        }
        return out;
    }

    async function upcoming(now) {
        const settings = await getSettings();
        const { s } = await loadState(now);
        const pick = (d, id) => ({
            id, title: d.title || "", message: d.message || "", image: /^https:\/\//i.test(d.image || "") ? d.image : (d.image ? "attached" : ""),
            kind: d.kind || d.type || "", auto: !!d.auto
        });
        // المجدول (مباريات ويدوي مجدول)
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
        // ما أُرسل اليوم
        const sent = [];
        const t = libyaDate(now);
        const dayStart = Date.UTC(t.y, t.m - 1, t.d, 0, 0) - LIBYA_OFFSET_MS;
        try {
            const snap = await db().collection("broadcast_notifications").where("timestamp", ">=", dayStart)
                .orderBy("timestamp", "desc").limit(25).get();
            snap.forEach((doc) => {
                const d = doc.data() || {};
                if (d.pending === true || d.active === false || (d.targetUid && d.targetUid !== "")) return;
                sent.push(Object.assign(pick(d, doc.id), { at: Number(d.timestamp) || 0, views: Number(d.views) || 0, clicks: Number(d.clicks) || 0 }));
            });
        } catch (e) {
            logger.warn("upcoming sent failed", { error: e.message });
        }
        // خانات الأفلام القادمة وما يمنع كل خانة إن وُجد
        const { lastSentAt } = await recentActivity(now);
        const matchTimes = scheduled.filter((x) => x.kind === "auto_match").map((x) => x.at);
        const contentLeft = Math.max(0, (Number(settings.maxContentPerDay) || 0) - (s.contentCount || 0));
        const slots = nextContentSlots(now).map((at) => {
            let note = "";
            const sameDay = libyaDate(at).key === s.day;
            if (!settings.content) note = "disabled";
            else if (sameDay && contentLeft <= 0) note = "content_cap";
            else if (sameDay && (s.autoCount || 0) >= AUTO_DAILY_CAP) note = "daily_cap";
            else if (lastSentAt && at - lastSentAt < AUTO_GAP_MS) note = "recent_notification";
            else if (matchTimes.some((m) => m > at && m - at < 2 * HOUR_MS)) note = "match_soon";
            return { at, note, prefers: libyaDate(at).hour < 14 ? "movie" : (libyaDate(at).hour < 19 ? "series" : "any") };
        });
        const pool = (await db().collection("notif_auto").doc("pool").get()).data() || {};
        const queue = (pool.items || []).slice(0, 6).map((x) => ({
            name: x.name, kind: x.kind, score: x.score, rating: x.rating, image: httpsImage(x.image), text: contentText(x).message
        }));
        return {
            now, settings, state: { autoCount: s.autoCount || 0, matchCount: s.matchCount || 0, contentCount: s.contentCount || 0, lastSentAt },
            scheduled, sent, slots, queue
        };
    }

    /** سبب المنع إن وُجد (قواعد عدم الإزعاج)، أو null */
    async function canSendAuto(s, now, kind, settings) {
        if (inQuietHours(now)) return "quiet_hours";
        if ((s.autoCount || 0) >= AUTO_DAILY_CAP) return "daily_cap";
        if (kind === "content" && (s.contentCount || 0) >= (Number(settings.maxContentPerDay) || 0)) return "content_cap";
        const { lastSentAt, nextMatchAt } = await recentActivity(now);
        if (lastSentAt && now - lastSentAt < AUTO_GAP_MS) return "recent_notification";
        if (nextMatchAt && nextMatchAt - now < 2 * HOUR_MS) return "match_soon";
        return null;
    }

    // ------------------------------------------------------------------ الجدولة

    const autoMatchNotifications = onSchedule({
        schedule: "30 10 * * *", timeZone: "Africa/Tripoli", secrets: [GEMINI_API_KEY], timeoutSeconds: 300
    }, async () => {
        const now = Date.now();
        try {
            const { ref, s } = await loadState(now);
            const r = await runMatches(now, false);
            if (r.scheduled) {
                s.autoCount = (s.autoCount || 0) + r.scheduled.length;
                s.matchCount = (s.matchCount || 0) + r.scheduled.length;
                await ref.set(s, { merge: true });
            }
            logger.info("auto matches", r);
        } catch (e) {
            logger.error("auto matches failed", { error: e.message });
        }
    });

    // ثلاث خانات يومياً: الصباح (بعد الساعات الهادئة) والعصر والليل
    const autoContentNotifications = onSchedule({
        schedule: "0 11,16,21 * * *", timeZone: "Africa/Tripoli", secrets: [GEMINI_API_KEY],
        timeoutSeconds: 540, memory: "1GiB"
    }, async () => {
        try {
            const r = await runContentSlot(Date.now(), false);
            logger.info("auto content slot", { result: r && (r.sent || r.skipped || r.error), candidates: r && r.refresh && r.refresh.candidates });
        } catch (e) {
            logger.error("auto content failed", { error: e.message });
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
            const host = String(d.host || SERVER_HOSTS[serverCode] || "").trim().replace(/\/+$/, "");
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
            const clean = {
                matches: s.matches !== false,
                content: s.content !== false,
                maxMatchesPerDay: Math.max(0, Math.min(3, Number(s.maxMatchesPerDay) || 0)),
                maxContentPerDay: Math.max(0, Math.min(3, Number(s.maxContentPerDay) || 0)),
                minRating: Math.max(5, Math.min(9.5, Number(s.minRating) || DEFAULT_SETTINGS.minRating)),
                updatedAt: now
            };
            await db().collection("notif_settings").doc("auto").set(clean, { merge: true });
            return { ok: true, settings: clean };
        }
        case "previewMatches":
            try {
                return await runMatches(now, true);
            } catch (e) {
                return { error: e.message };
            }
        case "upcoming":
            return await upcoming(now);
        case "prepareContent": {
            // زر المدير "إشعار تلقائي الآن": يقرأ المضاف حديثاً من جديد ويجهّز الإشعار التالي كاملاً بلا إرسال،
            // ويُحفظ كما هو حتى يُرسل نفس ما رآه المدير بالضبط عند التأكيد
            const settings = await getSettings();
            const { ref, s } = await loadState(now);
            const refresh = await refreshPool(s, settings, now, false);
            await ref.set(s, { merge: true });
            if (refresh.error) return refresh;
            const poolRef = db().collection("notif_auto").doc("pool");
            const pool = (await poolRef.get()).data() || {};
            const items = Array.isArray(pool.items) ? pool.items : [];
            const prep = await prepareNext(now, items);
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
            if (await alreadyAnnounced(p.key)) throw new HttpsError("already-exists", "هذا العمل أُعلن عنه سابقاً.");
            const { ref, s } = await loadState(now);
            const id = await sendPrepared(p, s, ref, now, "admin:" + request.auth.uid);
            await pRef.delete();
            return { ok: true, id };
        }
        case "previewContent":
            try {
                const r = await runContentSlot(now, true);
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
                state: { day: s.day, autoCount: s.autoCount || 0, matchCount: s.matchCount || 0, contentCount: s.contentCount || 0, initialized: !!(s.vodAddedMark || s.vodIdMark || s.seriesModMark) },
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
        _test: { clipLines, contentRef, parseJsonLoose, libyaTimeToday, libyaDate, scanCatalog, ratingOf, inQuietHours, runMatches, cleanName, contentText, rankWithAi, latestEpisode, latestEpisodeOf, httpsImage, nextContentSlots, aiBlurb, contentDetails }
    };
};
