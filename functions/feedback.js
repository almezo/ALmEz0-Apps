/**
 * ملاحظات العملاء (زر 💬 "رأيك يهمنا" في المشغل).
 *
 * - submitFeedback: العميل يرسل مشكلة / طلب محتوى / فكرة / تقييم. الحفظ من السيرفر وحده
 *   (customer_feedback مغلقة أمام الأجهزة في firestore.rules)، والاسم والرقم يُقرآن من حساب
 *   المرسل في القاعدة لا مما أرسله الجهاز.
 * - تنبيه المدير: Push لهاتفه (موضوع u_<المدير>) + نافذة منبثقة في الموقع/برنامج الكمبيوتر
 *   (وثيقة مؤقتة في admin_security_alerts يعرضها المستمع الموجود ثم يحذفها). الملاحظة نفسها
 *   تبقى في customer_feedback ولا تُمسح مع الإشعارات.
 * - adminFeedback: صفحة "ملاحظات العملاء" للمدير: القائمة والإحصاء، تغيير الحالة، الرد على
 *   العميل (يصله إشعاراً شخصياً)، الأرشفة والحذف.
 *
 * السيرفر (طلب المالك 2026-12-25): كل رسالة يظهر معها سيرفر العميل، في الإشعار وفي الصفحة. التطبيق يرسله
 * من 2.3.7، والنسخ الأقدم لا ترسله مع طلب المحتوى، فنعرفه من حضور صاحبها في المشغل (player_users).
 *
 * حماية من الإزعاج: 5 رسائل يومياً لكل حساب، 3 للزائر بلا حساب، 10 لكل عنوان IP، وسقف عام
 * 300 رسالة و60 تنبيهاً للمدير في اليوم (بعده تُحفظ الملاحظات بلا تنبيه).
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

const CATEGORIES = {
    bug: "🐞 مشكلة واجهتني",
    stream: "📡 مشكلة في السيرفر أو البث",
    request: "🎬 طلب فيلم أو مسلسل أو قناة",
    improve: "✨ تحسين في المشغل",
    idea: "💡 فكرة جديدة",
    rating: "⭐ تقييم المشغل"
};
const STATUSES = ["new", "progress", "done", "archived"];
const CONTENT_TYPES = ["live", "movie", "series", "league", ""];

const LIMIT_PER_USER = 5;
const LIMIT_PER_ANON_IP = 3;
const LIMIT_PER_IP = 10;
const LIMIT_ALL = 300;
const LIMIT_ADMIN_PUSH = 60;
const TEXT_MAX = 1500;

/** أسماء السيرفرات بأكوادها (نفس nat/Servers.java وsplayer.js). */
const SERVER_NAMES = {
    "001": "سيرفر اكس", "002": "سيرفر نوفا", "003": "سيرفر مارفل", "004": "سيرفر مافين",
    "005": "سيرفر ميجا", "006": "سيرفر نينجا", "007": "سيرفر MH"
};
const NEAR_MS = 15 * 60 * 1000;               // حضور من العنوان نفسه قبل أقل من ربع ساعة
const SERVER_RECHECK_MS = 24 * 60 * 60 * 1000;
const REPLY_MAX = 600;

module.exports = function (deps) {
    const { AI_ADMIN_UID, logger, logClientIp, logQuotaCount, logResolveUser } = deps;
    const db = () => getFirestore();

    // ------------------------------------------------------------------ تنظيف المدخلات

    /** نص سطر واحد: بلا أقواس HTML ولا محارف تحكم، بطول أقصى. */
    function line(v, n) {
        return String(v == null ? "" : v)
            .replace(/[\u0000-\u001f\u007f<>]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, n);
    }

    /** نص حر متعدد الأسطر (يبقى سطر جديد واحد أو اثنان كحد أقصى متتاليين). */
    function para(v, n) {
        return String(v == null ? "" : v)
            .replace(/\r\n?/g, "\n")
            .replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, " ")
            .replace(/[ \t]+/g, " ")
            .replace(/\n{3,}/g, "\n\n")
            .trim()
            .slice(0, n);
    }

    function list(v, maxItems, n) {
        if (!Array.isArray(v)) return [];
        const out = [];
        for (const x of v) {
            const s = line(x, n);
            if (s && out.indexOf(s) === -1) out.push(s);
            if (out.length >= maxItems) break;
        }
        return out;
    }

    /** ما يرسله الجهاز → وثيقة نظيفة، أو رسالة خطأ للعميل. */
    function clean(d) {
        const category = String(d.category || "");
        if (!CATEGORIES[category]) return { error: "نوع الرسالة غير معروف." };
        const contentType = CONTENT_TYPES.indexOf(String(d.contentType || "")) !== -1 ? String(d.contentType || "") : "";
        let rating = Math.round(Number(d.rating) || 0);
        if (rating < 1 || rating > 5) rating = 0;
        const diagIn = d.diag && typeof d.diag === "object" ? d.diag : {};
        const diag = {};
        ["app", "platform", "device", "os", "server", "serverCode", "username", "lastContent", "speed", "net", "screen", "lang"].forEach((k) => {
            const s = line(diagIn[k], 100);
            if (s) diag[k] = s;
        });
        const out = {
            category,
            area: line(d.area, 40),
            issues: list(d.issues, 10, 60),
            when: line(d.when, 40),
            contentType,
            contentName: line(d.contentName, 120),
            contentYear: line(d.contentYear, 8),
            rating,
            liked: list(d.liked, 10, 60),
            disliked: list(d.disliked, 10, 60),
            text: para(d.text, TEXT_MAX),
            wantsContact: d.wantsContact === true,
            diag
        };
        if (category === "rating" && !rating) return { error: "اختر عدد النجوم أولاً." };
        if (category === "request" && !out.contentName) return { error: "اكتب اسم ما تريد طلبه." };
        const meaningful = out.text.length >= 3 || out.issues.length || out.rating || out.contentName ||
            out.liked.length || out.disliked.length;
        if (!meaningful) return { error: "اختر خياراً أو اكتب رسالتك أولاً." };
        return { doc: out };
    }

    /** سطر مختصر يصف الملاحظة (لإشعار المدير ولرسالة الرد). */
    function summary(f) {
        const parts = [];
        if (f.rating) parts.push("★".repeat(f.rating) + "☆".repeat(5 - f.rating));
        if (f.contentName) parts.push(f.contentName + (f.contentYear ? " (" + f.contentYear + ")" : ""));
        if (f.area) parts.push(f.area);
        if (f.issues && f.issues.length) parts.push(f.issues.slice(0, 3).join("، "));
        if (f.text) parts.push(f.text.replace(/\s+/g, " ").slice(0, 140));
        return parts.join(" • ").slice(0, 260);
    }

    // ------------------------------------------------------------------ سيرفر العميل

    /** ما أرسله التطبيق نفسه، أو null. الكود المعروف يغلب الاسم المكتوب. */
    function sentServer(diag) {
        const d = diag || {};
        const code = SERVER_NAMES[d.serverCode] ? d.serverCode : "";
        const name = SERVER_NAMES[code] || line(d.server, 40);
        return name ? { name, code, source: "app", others: [] } : null;
    }

    /** سطور فيها سيرفر ووقت → بلا تكرار، والأحدث أولاً. */
    function distinctServers(rows) {
        const out = [];
        rows.filter((r) => r.name).sort((a, b) => b.ms - a.ms).forEach((r) => {
            if (!out.some((x) => x.name === r.name)) out.push(r);
        });
        return out;
    }

    function seenRow(x) {
        const code = SERVER_NAMES[x.serverCode] ? x.serverCode : "";
        return { name: SERVER_NAMES[code] || line(x.server, 40), code, ms: Number(x.lastSeenMs) || 0, active: x.active !== false };
    }

    function savedRow(x) {
        return { name: line(x.serverName, 40), code: "", ms: Number(x.updatedAt) || 0 };
    }

    function packServers(l, source) {
        return { name: l[0].name, code: l[0].code, source, others: l.slice(1, 4).map((x) => x.name) };
    }

    /**
     * سيرفر من لم يرسله تطبيقه: حسابه في حضور المشغل (يُحدَّث كل بضع دقائق أثناء الاستعمال)، ثم جهاز من العنوان
     * نفسه يستعمل المشغل الآن (إن كان السيرفر واحداً لا لبس فيه)، ثم اشتراكاته المحفوظة. null = لا يُعرف.
     */
    async function findServer(uid, ip, now) {
        const seen = db().collection("player_users");
        if (uid) {
            const l = distinctServers((await seen.where("lastUid", "==", uid).limit(20).get()).docs.map((d) => seenRow(d.data() || {})));
            if (l.length) return packServers(l, "seen");
        }
        if (ip) {
            const l = distinctServers((await seen.where("lastIp", "==", ip).limit(30).get()).docs.map((d) => seenRow(d.data() || {}))
                .filter((x) => x.active && now - x.ms <= NEAR_MS));
            if (l.length === 1) return packServers(l, "near");
        }
        if (uid) {
            const l = distinctServers((await db().collection("user_subscriptions").where("uid", "==", uid).limit(20).get()).docs.map((d) => savedRow(d.data() || {})));
            if (l.length) return packServers(l, "saved");
        }
        return null;
    }

    /**
     * رسائل قديمة بلا سيرفر: نبحث عنه من حضور أصحابها مرة واحدة ونحفظه معها (ومن لم يُعرف سيرفره يُعاد البحث عنه
     * بعد يوم). يرجع {رقم الرسالة: السيرفر} لما وجده الآن.
     */
    async function fillServers(docs) {
        const now = Date.now();
        const need = docs.filter((d) => {
            const x = d.data() || {};
            return !x.server && x.uid && !sentServer(x.diag) && now - (Number(x.serverCheckedAt) || 0) > SERVER_RECHECK_MS;
        });
        if (!need.length) return {};
        const byUid = {};
        const collect = async (col, field, toRow, source) => {
            const uids = Array.from(new Set(need.map((d) => d.data().uid))).filter((u) => !byUid[u]);
            for (let i = 0; i < uids.length; i += 30) {
                const rows = {};
                (await db().collection(col).where(field, "in", uids.slice(i, i + 30)).get()).forEach((d) => {
                    const x = d.data() || {};
                    (rows[x[field]] = rows[x[field]] || []).push(toRow(x));
                });
                Object.keys(rows).forEach((u) => {
                    const l = distinctServers(rows[u]);
                    if (l.length) byUid[u] = packServers(l, source);
                });
            }
        };
        await collect("player_users", "lastUid", seenRow, "seen");
        await collect("user_subscriptions", "uid", savedRow, "saved");
        const found = {};
        const batch = db().batch();
        need.forEach((d) => {
            const s = byUid[d.data().uid];
            if (s) found[d.id] = s;
            batch.update(d.ref, s ? { server: s } : { serverCheckedAt: now });
        });
        await batch.commit();
        return found;
    }

    function serverText(s) {
        return s && s.name ? s.name + (s.others && s.others.length ? " (وله أيضاً: " + s.others.join("، ") + ")" : "") : "غير معروف";
    }

    async function isAdmin(uid) {
        if (!uid) return false;
        if (uid === AI_ADMIN_UID) return true;
        return (await db().collection("admins").doc(uid).get()).exists;
    }

    // ------------------------------------------------------------------ إرسال العميل

    async function notifyAdmin(id, f, who, server) {
        if ((await logQuotaCount("fb_admin_push", LIMIT_ADMIN_PUSH)) < 0) return false;
        const now = Date.now();
        const title = "💬 " + (f.category === "rating" ? "تقييم جديد من عميل" : "ملاحظة جديدة من عميل") +
            " — " + CATEGORIES[f.category].replace(/^\S+\s/, "");
        const message = (who.name || "عميل") + (who.phone ? " (" + who.phone + ")" : "") +
            "\n📡 السيرفر: " + serverText(server) + "\n" + summary(f);
        // في الموقع/برنامج الكمبيوتر رابط نسبي يفتح الصفحة داخل البرنامج نفسه، وعلى الهاتف رابط كامل
        // (تطبيق أندرويد يفتح روابط https في المتصفح، حيث لوحة المدير)
        const actionUrl = "index.html#feedback";
        const phoneUrl = "https://almezo.store/index.html#feedback";
        // نافذة منبثقة في الموقع وبرنامج الكمبيوتر (المستمع في firebase-config.js يعرضها ثم يحذفها)
        try {
            await db().collection("admin_security_alerts").add({
                type: "feedback",
                kind: "customer_feedback",
                title,
                message: message.slice(0, 400),
                actionUrl,
                image: "",
                timestamp: now,
                createdAt: FieldValue.serverTimestamp(),
                senderUid: "system",
                active: true,
                targetUid: AI_ADMIN_UID,
                feedbackId: id
            });
        } catch (err) {
            logger.warn("feedback popup doc failed", { error: err.message });
        }
        // هاتف المدير: رسالة بيانات يعرضها PushService بنفس شكل بقية الإشعارات
        try {
            await getMessaging().send({
                topic: "u_" + AI_ADMIN_UID,
                data: {
                    id: "fb_" + id,
                    title: title.slice(0, 120),
                    message: message.slice(0, 400),
                    actionUrl: phoneUrl,
                    type: "feedback",
                    kind: "customer_feedback",
                    ts: String(now)
                },
                android: { priority: "high", ttl: 24 * 60 * 60 * 1000 }
            });
        } catch (err) {
            logger.warn("feedback push failed", { error: err.message });
        }
        return true;
    }

    const submitFeedback = onCall(async (request) => {
        const d = request.data || {};
        const c = clean(d);
        if (c.error) throw new HttpsError("invalid-argument", c.error);
        const f = c.doc;

        const uid = request.auth ? request.auth.uid : "";
        const ip = logClientIp(request);
        const ipKey = (ip || "noip").replace(/[.:]/g, "_");
        const busy = "وصلتنا رسائل كثيرة منك اليوم، شكراً لك! حاول مجدداً غداً.";
        if (uid) {
            if ((await logQuotaCount("fb_u_" + uid, LIMIT_PER_USER)) < 0) throw new HttpsError("resource-exhausted", busy);
        } else if ((await logQuotaCount("fb_anon_" + ipKey, LIMIT_PER_ANON_IP)) < 0) {
            throw new HttpsError("resource-exhausted", busy);
        }
        if ((await logQuotaCount("fb_ip_" + ipKey, LIMIT_PER_IP)) < 0) throw new HttpsError("resource-exhausted", busy);
        if ((await logQuotaCount("fb_all", LIMIT_ALL)) < 0) {
            throw new HttpsError("resource-exhausted", "الخدمة مزدحمة الآن، حاول بعد قليل.");
        }

        let who = { uid: "", name: "", phone: "", role: "visitor" };
        if (uid) {
            try { who = await logResolveUser(uid); } catch (e) { who = { uid, name: "", phone: "", role: "customer" }; }
        }
        if (!uid) {
            who.name = f.diag.username ? "زائر بلا حساب (يوزر المشغل: " + f.diag.username + ")" : "زائر بلا حساب";
        }
        const now = Date.now();
        // السيرفر مع كل رسالة: بلا اسمه لا تستطيع الإدارة تنفيذ الطلب
        let server = sentServer(f.diag);
        if (!server) {
            try { server = await findServer(uid, ip, now); } catch (err) { logger.warn("feedback server lookup failed", { error: err.message }); }
        }
        const ref = db().collection("customer_feedback").doc();
        await ref.set(Object.assign({}, f, {
            uid,
            server: server || null,
            name: line(who.name, 80),
            phone: line(who.phone, 20),
            role: who.role || "",
            status: "new",
            replies: [],
            ip,
            createdAt: now,
            updatedAt: now,
            created: FieldValue.serverTimestamp()
        }));
        let alerted = false;
        try {
            alerted = await notifyAdmin(ref.id, f, who, server);
        } catch (err) {
            logger.warn("feedback admin alert failed", { error: err.message });
        }
        logger.info("feedback received", { id: ref.id, category: f.category, signedIn: !!uid, alerted, server: server ? server.source : "" });
        return { ok: true, id: ref.id, canReply: !!uid };
    });

    // ------------------------------------------------------------------ صفحة المدير

    function publicItem(doc, found) {
        const x = doc.data() || {};
        return {
            id: doc.id,
            category: x.category || "",
            categoryLabel: CATEGORIES[x.category] || x.category || "",
            area: x.area || "",
            issues: x.issues || [],
            when: x.when || "",
            contentType: x.contentType || "",
            contentName: x.contentName || "",
            contentYear: x.contentYear || "",
            rating: x.rating || 0,
            liked: x.liked || [],
            disliked: x.disliked || [],
            text: x.text || "",
            wantsContact: !!x.wantsContact,
            diag: x.diag || {},
            server: x.server || (found && found[doc.id]) || sentServer(x.diag) || null,
            uid: x.uid || "",
            name: x.name || "",
            phone: x.phone || "",
            status: STATUSES.indexOf(x.status) !== -1 ? x.status : "new",
            replies: Array.isArray(x.replies) ? x.replies.slice(-10) : [],
            createdAt: Number(x.createdAt) || 0,
            updatedAt: Number(x.updatedAt) || 0
        };
    }

    function top(map, n) {
        return Object.keys(map)
            .map((k) => ({ name: k, count: map[k] }))
            .sort((a, b) => b.count - a.count)
            .slice(0, n);
    }

    /** إحصاء بسيط فوق آخر الملاحظات: متوسط التقييم، أكثر المشاكل تكراراً، أكثر الطلبات. */
    function stats(items) {
        let sum = 0, n = 0;
        const issues = {}, requests = {};
        const counts = { new: 0, progress: 0, done: 0, archived: 0, total: items.length };
        for (const it of items) {
            counts[it.status] = (counts[it.status] || 0) + 1;
            if (it.rating) { sum += it.rating; n++; }
            if (it.category === "bug" || it.category === "stream") {
                (it.issues || []).forEach((s) => { issues[s] = (issues[s] || 0) + 1; });
            }
            if (it.category === "request" && it.contentName) {
                const k = it.contentName.trim();
                requests[k] = (requests[k] || 0) + 1;
            }
        }
        return {
            counts,
            avgRating: n ? Math.round((sum / n) * 10) / 10 : 0,
            ratingCount: n,
            topIssues: top(issues, 3),
            topRequests: top(requests, 3)
        };
    }

    const adminFeedback = onCall(async (request) => {
        const uid = request.auth ? request.auth.uid : "";
        if (!(await isAdmin(uid))) throw new HttpsError("permission-denied", "هذه الصفحة للمدير فقط.");
        const d = request.data || {};
        const action = String(d.action || "list");
        const col = db().collection("customer_feedback");

        if (action === "count") {
            const snap = await col.where("status", "==", "new").count().get();
            return { new: snap.data().count || 0 };
        }

        if (action === "list") {
            // بلا فهارس مركّبة: آخر 300 ملاحظة (القائمة والإحصاء من نفس المجموعة فتتطابق الأرقام)،
            // وعدد "الجديدة" الكامل من count() (رخيص) للشارات
            const [snap, newSnap] = await Promise.all([
                col.orderBy("createdAt", "desc").limit(300).get(),
                col.where("status", "==", "new").count().get()
            ]);
            let found = {};
            try { found = await fillServers(snap.docs); } catch (err) { logger.warn("feedback servers fill failed", { error: err.message }); }
            const all = snap.docs.map((d) => publicItem(d, found));
            return { items: all, stats: stats(all), newTotal: newSnap.data().count || 0 };
        }

        const id = String(d.id || "");
        if (!/^[A-Za-z0-9]{10,40}$/.test(id)) throw new HttpsError("invalid-argument", "ملاحظة غير معروفة.");
        const ref = col.doc(id);
        const snap = await ref.get();
        if (!snap.exists) throw new HttpsError("not-found", "الملاحظة لم تعد موجودة.");
        const cur = snap.data() || {};
        const now = Date.now();

        if (action === "setStatus") {
            const status = String(d.status || "");
            if (STATUSES.indexOf(status) === -1) throw new HttpsError("invalid-argument", "حالة غير معروفة.");
            await ref.update({ status, updatedAt: now });
            return { ok: true, status, updatedAt: now };
        }

        if (action === "remove") {
            await ref.delete();
            return { ok: true };
        }

        if (action === "reply") {
            const text = para(d.text, REPLY_MAX);
            if (text.length < 2) throw new HttpsError("invalid-argument", "اكتب الرد أولاً.");
            const status = STATUSES.indexOf(String(d.status || "")) !== -1 ? String(d.status) : "done";
            // داخل معاملة واحدة: ردّان في نفس اللحظة (من جهازين) لا يمحو أحدهما الآخر، والرد وإشعار
            // صاحب الملاحظة يُحفظان معاً أو لا يُحفظ أي منهما (كان الإشعار خطوة منفصلة بعد حفظ الرد،
            // فإن فشلت بقي الرد محفوظاً ولم يصل العميل أي شيء).
            const reply = { text, at: now };
            const notifRef = db().collection("broadcast_notifications").doc();
            let delivered = false;
            await db().runTransaction(async (tx) => {
                const fresh = await tx.get(ref);
                if (!fresh.exists) throw new HttpsError("not-found", "الملاحظة لم تعد موجودة.");
                const data = fresh.data() || {};
                const prev = Array.isArray(data.replies) ? data.replies : [];
                tx.update(ref, { replies: prev.concat([reply]).slice(-10), status, updatedAt: now });
                if (!data.uid) return;
                // إشعار شخصي لصاحب الملاحظة وحده (targetUid)؛ pushBroadcastNotification يرسل له Push فوراً
                const about = summary(data);
                tx.set(notifRef, {
                    type: "general",
                    kind: "feedback_reply",
                    title: "✅ ردّ الإدارة على ملاحظتك",
                    message: text + (about ? "\n\nملاحظتك: «" + about.slice(0, 160) + "»" : "") + "\n\nشكراً لأنك تساعدنا على تطوير مشغل الميزو 💚",
                    actionUrl: "",
                    image: "",
                    timestamp: now,
                    createdAt: FieldValue.serverTimestamp(),
                    senderUid: uid,
                    active: true,
                    pending: false,
                    scheduledFor: 0,
                    targetUid: data.uid,
                    feedbackId: id
                });
                delivered = true;
            });
            return { ok: true, delivered, reply, status };
        }

        throw new HttpsError("invalid-argument", "طلب غير معروف.");
    });

    // ------------------------------------------------------------------ «طلباتي» للعميل

    const MINE_MAX = 30;
    const LIMIT_MINE_PER_USER = 120;

    /** ما يشوفه العميل من رسالته: بلا IP ولا رقم ولا معلومات الجهاز. */
    function mineItem(doc) {
        const x = doc.data() || {};
        const replies = Array.isArray(x.replies) ? x.replies.slice(-10) : [];
        return {
            id: doc.id,
            category: x.category || "",
            categoryLabel: CATEGORIES[x.category] || "",
            summary: summary(x),
            status: STATUSES.indexOf(x.status) !== -1 ? x.status : "new",
            replies: replies.map((r) => ({ text: String((r && r.text) || ""), at: Number(r && r.at) || 0 })),
            createdAt: Number(x.createdAt) || 0,
            updatedAt: Number(x.updatedAt) || 0
        };
    }

    /** «طلباتي»: رسائل العميل نفسه وحالتها وردود الإدارة (آخر 30). */
    const myFeedback = onCall(async (request) => {
        const uid = request.auth ? request.auth.uid : "";
        if (!uid) throw new HttpsError("unauthenticated", "سجّل الدخول بحسابك لترى طلباتك.");
        if ((await logQuotaCount("fbl_u_" + uid, LIMIT_MINE_PER_USER)) < 0) {
            throw new HttpsError("resource-exhausted", "فتحت طلباتك مرات كثيرة اليوم، حاول بعد قليل.");
        }
        // بلا فهرس مركّب: نجيب رسائل الحساب (قليلة) ونرتبها هنا
        const snap = await db().collection("customer_feedback").where("uid", "==", uid).limit(200).get();
        const items = snap.docs.map(mineItem).sort((a, b) => b.createdAt - a.createdAt).slice(0, MINE_MAX);
        return { items };
    });

    return {
        functions: { submitFeedback, adminFeedback, myFeedback },
        _test: { clean, summary, stats, CATEGORIES, mineItem, sentServer, distinctServers, serverText, SERVER_NAMES }
    };
};
