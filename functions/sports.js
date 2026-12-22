/**
 * جدول المباريات (زر ⚽ في المشغل) + بيانات إشعارات المباريات التلقائية.
 *
 * المصدر الأساسي: واجهة ESPN العامة (مجانية بلا مفتاح): الفرق والوقت الدقيق والنتيجة المباشرة.
 * هذه أرقام لا يخترعها أحد، فوقت المباراة في الإشعار يأتي من هنا لا من الذكاء الاصطناعي.
 * الذكاء الاصطناعي دوره مساعد فقط:
 *  - ترجمة أسماء الفرق للعربي (مرة واحدة لكل فريق ثم تُحفظ) وتقدير أهمية كل مباراة (بلا بحث).
 *  - مرة يومياً ببحث جوجل: القناة العربية الناقلة للمباريات المهمة، ومباريات مهمة غير موجودة في ESPN
 *    (الدوري المصري، كأس العرب...). بلا مصادر من البحث = لا نقبل شيئاً منه.
 * إن تعطلت ESPN تماماً يبقى آخر جدول محفوظ، وإشعارات المباريات ترجع للطريقة القديمة (بحث جوجل).
 *
 * التخزين:
 *  - sports/schedule        (قراءة عامة) { json: "<الجدول>", updatedAt } — نص JSON واحد يقرؤه
 *                           أندرويد (REST) والويب بطلب واحد بلا تحويل حقول Firestore.
 *  - sports_meta/enrich     (خاص) أهمية المباريات والقنوات والأسماء العربية والمباريات الإضافية.
 *  - sports_meta/state      (خاص) وقت آخر تحديث كامل.
 */
const crypto = require("crypto");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { getFirestore } = require("firebase-admin/firestore");

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const LIBYA_OFFSET_MS = 2 * HOUR_MS; // ليبيا UTC+2 طوال السنة
const FULL_REFRESH_MS = 2 * HOUR_MS;
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer/";

/**
 * البطولات المعتمدة. ch = القناة العربية الافتراضية حين نعرفها يقيناً (الرقم الدقيق يأتي من البحث يومياً).
 * base = أهمية أولية قبل تقييم الذكاء الاصطناعي. arab = نعرض فقط مباريات المنتخبات العربية والكبرى.
 */
const LEAGUES = [
    { c: "uefa.champions", ar: "دوري أبطال أوروبا", ch: "beIN SPORTS", base: 7 },
    { c: "uefa.europa", ar: "الدوري الأوروبي", ch: "beIN SPORTS", base: 5 },
    { c: "uefa.super_cup", ar: "كأس السوبر الأوروبي", ch: "beIN SPORTS", base: 8 },
    { c: "eng.1", ar: "الدوري الإنجليزي", ch: "beIN SPORTS", base: 6 },
    { c: "esp.1", ar: "الدوري الإسباني", ch: "", base: 6 },
    { c: "ita.1", ar: "الدوري الإيطالي", ch: "", base: 5 },
    { c: "ger.1", ar: "الدوري الألماني", ch: "", base: 5 },
    { c: "fra.1", ar: "الدوري الفرنسي", ch: "", base: 4 },
    // الكؤوس المحلية والسوبر (2026-12-22: سوبر إيطاليا إنتر×لاتسيو ما طلعش لأن البطولة ما كانتش في القائمة)
    { c: "uefa.europa.conf", ar: "دوري المؤتمر الأوروبي", ch: "beIN SPORTS", base: 4 },
    { c: "ita.super_cup", ar: "كأس السوبر الإيطالي", ch: "", base: 8 },
    { c: "esp.super_cup", ar: "كأس السوبر الإسباني", ch: "", base: 8 },
    { c: "eng.charity", ar: "درع المجتمع الإنجليزي", ch: "", base: 6 },
    { c: "ger.super_cup", ar: "كأس السوبر الألماني", ch: "", base: 5 },
    { c: "fra.super_cup", ar: "كأس السوبر الفرنسي", ch: "", base: 5 },
    { c: "esp.copa_del_rey", ar: "كأس ملك إسبانيا", ch: "", base: 6 },
    { c: "ita.coppa_italia", ar: "كأس إيطاليا", ch: "", base: 5 },
    { c: "eng.fa", ar: "كأس الاتحاد الإنجليزي", ch: "", base: 5 },
    { c: "eng.league_cup", ar: "كأس الرابطة الإنجليزية", ch: "", base: 5 },
    { c: "ger.dfb_pokal", ar: "كأس ألمانيا", ch: "", base: 4 },
    { c: "fra.coupe_de_france", ar: "كأس فرنسا", ch: "", base: 3 },
    { c: "ksa.kings.cup", ar: "كأس خادم الحرمين الشريفين", ch: "SSC", base: 5 },
    { c: "ksa.1", ar: "الدوري السعودي", ch: "SSC", base: 5 },
    { c: "caf.champions", ar: "دوري أبطال أفريقيا", ch: "beIN SPORTS", base: 5 },
    { c: "caf.confed", ar: "كأس الكونفدرالية الأفريقية", ch: "", base: 3 },
    { c: "fifa.cwc", ar: "كأس العالم للأندية", ch: "", base: 7 },
    { c: "fifa.world", ar: "كأس العالم", ch: "beIN SPORTS", base: 7 },
    { c: "fifa.worldq.caf", ar: "تصفيات كأس العالم - أفريقيا", ch: "", base: 4, arab: true },
    { c: "fifa.worldq.afc", ar: "تصفيات كأس العالم - آسيا", ch: "", base: 4, arab: true },
    { c: "caf.nations", ar: "كأس أمم أفريقيا", ch: "beIN SPORTS", base: 6 },
    { c: "caf.nations_qual", ar: "تصفيات كأس أمم أفريقيا", ch: "", base: 3, arab: true },
    { c: "fifa.friendly", ar: "مباراة ودية دولية", ch: "", base: 2, arab: true }
];
const LEAGUE_BY_CODE = {};
LEAGUES.forEach((l) => { LEAGUE_BY_CODE[l.c] = l; });

const ARAB_TEAMS = ["libya", "egypt", "morocco", "algeria", "tunisia", "saudi arabia", "qatar", "united arab emirates", "uae",
    "iraq", "jordan", "syria", "lebanon", "oman", "bahrain", "kuwait", "palestine", "yemen", "sudan", "mauritania", "comoros"];
const BIG_TEAMS = ["brazil", "argentina", "france", "spain", "england", "germany", "portugal", "italy", "netherlands", "belgium"];

function teamKey(name) { return String(name || "").toLowerCase().trim(); }
function isArabOrBig(name) {
    const n = teamKey(name);
    return ARAB_TEAMS.includes(n) || BIG_TEAMS.includes(n);
}
function isLibya(name) { return /libya/i.test(String(name || "")); }

function libyaDay(ms) { return new Date(ms + LIBYA_OFFSET_MS).toISOString().slice(0, 10); }
function addDays(dayKey, n) { return new Date(Date.parse(dayKey + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10); }
function espnDate(dayKey) { return dayKey.replace(/-/g, ""); }
function libyaHHMM(ms) { return new Date(ms + LIBYA_OFFSET_MS).toISOString().slice(11, 16); }

/** شعار مصغّر (80px ≈ 5KB بدل 26KB) — مهم للأجهزة الضعيفة. */
function smallLogo(url) {
    const m = String(url || "").match(/^https:\/\/a\.espncdn\.com(\/i\/[^?]+\.png)$/i);
    return m ? "https://a.espncdn.com/combiner/i?img=" + m[1] + "&w=80&h=80" : String(url || "");
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

module.exports = function (deps) {
    const { aiCallGemini, GEMINI_API_KEY, logger } = deps;
    const db = () => getFirestore();

    async function espnFetch(code, dayKey) {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 20000);
        try {
            const res = await fetch(ESPN + code + "/scoreboard?dates=" + espnDate(dayKey), {
                signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 ALmEz0Schedule", "Accept-Encoding": "gzip" }
            });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const d = await res.json();
            if (d && d.code && !d.events) {
                // "Failed to get events endpoint" = لا مباريات في هذا اليوم لهذه البطولة (وليس عطلاً)
                return { events: [], logo: "" };
            }
            const lg = (d.leagues && d.leagues[0]) || {};
            const logo = (lg.logos && lg.logos[0] && lg.logos[0].href) || "";
            return { events: Array.isArray(d.events) ? d.events : [], logo };
        } finally {
            clearTimeout(t);
        }
    }

    function parseEvent(code, e) {
        try {
            const c = (e.competitions && e.competitions[0]) || {};
            const comps = c.competitors || [];
            const home = comps.find((x) => x.homeAway === "home") || comps[0];
            const away = comps.find((x) => x.homeAway === "away") || comps[1];
            if (!home || !away) return null;
            const st = (e.status && e.status.type) || {};
            const side = (x) => ({
                id: String((x.team && x.team.id) || ""),
                n: String((x.team && (x.team.displayName || x.team.name)) || ""),
                logo: smallLogo(x.team && x.team.logo),
                s: x.score != null && x.score !== "" ? String(x.score) : ""
            });
            const ko = Date.parse(e.date || c.date || "");
            if (!ko) return null;
            return {
                id: String(e.id), lg: code, ko,
                st: st.state === "in" ? "in" : (st.state === "post" ? "post" : "pre"),
                stn: String(st.name || ""),
                clk: String((e.status && e.status.displayClock) || ""),
                det: String(st.shortDetail || ""),
                h: side(home), a: side(away), src: "espn"
            };
        } catch (err) {
            return null;
        }
    }

    function keepEvent(ev) {
        const L = LEAGUE_BY_CODE[ev.lg];
        if (!L || !L.arab) return true;
        return isArabOrBig(ev.h.n) || isArabOrBig(ev.a.n);
    }

    /** يجلب أيام ليبيا (أمس/اليوم/غداً). يوم ليبيا يقع على تاريخين أمريكيين، فنطلب 4 تواريخ لكل بطولة. */
    async function fetchAll(now) {
        const today = libyaDay(now);
        const dates = [addDays(today, -2), addDays(today, -1), today, addDays(today, 1)];
        const events = {};
        const logos = {};
        let ok = 0, failed = 0;
        for (const L of LEAGUES) {
            for (const dk of dates) {
                try {
                    const r = await espnFetch(L.c, dk);
                    ok++;
                    if (r.logo) logos[L.c] = smallLogo(r.logo);
                    for (const e of r.events) {
                        const ev = parseEvent(L.c, e);
                        if (ev && keepEvent(ev)) events[ev.id] = ev;
                    }
                } catch (err) {
                    failed++;
                }
                await sleep(120);
            }
        }
        return { events: Object.values(events), logos, ok, failed };
    }

    // ------------------------------------------------------------------ الإثراء (عربي + أهمية)

    async function loadEnrich() {
        const snap = await db().collection("sports_meta").doc("enrich").get();
        const d = snap.exists ? snap.data() : {};
        return {
            teams: d.teams || {},       // teamId → الاسم العربي
            events: d.events || {},     // eventId → { imp, ch, ko }
            extra: d.extra || {}        // dayKey → [مباريات من بحث جوجل غير موجودة في ESPN]
        };
    }

    async function saveEnrich(en, now) {
        // تنظيف: مباريات أقدم من 4 أيام
        const ev = {};
        Object.keys(en.events).forEach((id) => { if ((en.events[id].ko || 0) > now - 4 * DAY_MS) ev[id] = en.events[id]; });
        const ex = {};
        const minDay = libyaDay(now - 3 * DAY_MS);
        Object.keys(en.extra).forEach((k) => { if (k >= minDay) ex[k] = en.extra[k]; });
        await db().collection("sports_meta").doc("enrich").set({ teams: en.teams, events: ev, extra: ex, updatedAt: now });
    }

    function parseJsonLoose(text) {
        const s = String(text || "").replace(/```json|```/g, "");
        const start = s.search(/[[{]/);
        if (start < 0) throw new Error("no json");
        const close = s[start] === "{" ? "}" : "]";
        return JSON.parse(s.slice(start, s.lastIndexOf(close) + 1));
    }

    const IMPORTANCE_RULES =
        "importance 1-10 for Libyan and Arab football fans: 10 = El Clasico, Champions League knockout between giants, World Cup big games, " +
        "any match of Libya national team or a Libyan club (Al Ittihad Tripoli, Al Ahli Tripoli, Al Ahli Benghazi, Al Nasr Benghazi, Al Hilal Benghazi...); " +
        "9 = Real Madrid/Barcelona/Man City/Liverpool/Arsenal/Man United/Chelsea/Bayern/PSG/Juventus/Inter/Milan big clash, Al Ahly or Zamalek in Africa, " +
        "Arab national teams in AFCON/World Cup; 8 = big club vs strong club, Saudi giants clash (Al Hilal, Al Nassr, Al Ittihad, Al Ahli); " +
        "6-7 = a giant vs an average team; below 6 = ordinary match.";

    /** يكمّل الأسماء العربية والأهمية لما لم يُقيَّم بعد (طلب واحد بلا بحث، ولا يُعاد للمُقيَّم). */
    async function enrichMissing(events, en) {
        const needEv = events.filter((e) => e.src === "espn" && !(en.events[e.id] && en.events[e.id].imp));
        const teamMap = {};
        events.forEach((e) => [e.h, e.a].forEach((t) => { if (t.id && !en.teams[t.id]) teamMap[t.id] = t.n; }));
        const needTeams = Object.keys(teamMap);
        if (!needEv.length && !needTeams.length) return false;

        const evLines = needEv.slice(0, 160).map((e) =>
            [e.id, (LEAGUE_BY_CODE[e.lg] || {}).ar || e.lg, e.h.n, e.a.n].join(" | ")).join("\n");
        const tLines = needTeams.slice(0, 250).map((id) => id + " | " + teamMap[id]).join("\n");
        const prompt =
            "You help an Arabic IPTV app show a football schedule.\n" +
            (tLines ? "1) Translate these team names to the common Arabic name used by Arab sports media (e.g. Real Madrid → ريال مدريد, " +
                "Manchester City → مانشستر سيتي, Al Hilal → الهلال, Libya → ليبيا). Format: teamId | English name\n" + tLines + "\n" : "") +
            (evLines ? "2) Rate each match (format: eventId | competition | home | away). " + IMPORTANCE_RULES + "\n" + evLines + "\n" : "") +
            "Reply with JSON only: {\"teams\":{\"teamId\":\"Arabic name\"},\"events\":{\"eventId\":7}}";
        try {
            const r = await aiCallGemini(GEMINI_API_KEY.value(), ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest"], {
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.1, maxOutputTokens: 8000, thinkingConfig: { thinkingBudget: 0 } }
            });
            const p = parseJsonLoose(r.text);
            const teams = p.teams || {};
            Object.keys(teams).forEach((id) => {
                const ar = String(teams[id] || "").trim();
                if (teamMap[id] && ar && ar.length <= 40) en.teams[id] = ar;
            });
            const evs = p.events || {};
            needEv.forEach((e) => {
                const v = Number(evs[e.id]);
                if (v >= 1 && v <= 10) en.events[e.id] = Object.assign({}, en.events[e.id] || {}, { imp: Math.round(v), ko: e.ko });
            });
            return true;
        } catch (err) {
            logger.warn("sports enrich failed", { error: err.message });
            return false;
        }
    }

    function importanceOf(e, en) {
        if (isLibya(e.h.n) || isLibya(e.a.n)) return 10;
        const x = en.events[e.id];
        if (x && x.imp) return x.imp;
        if (typeof e.imp === "number") return e.imp;
        return (LEAGUE_BY_CODE[e.lg] || {}).base || 3;
    }

    /** الجدول النهائي الذي يقرؤه المشغل. */
    function buildSchedule(events, logos, en, now) {
        const today = libyaDay(now);
        const days = { [addDays(today, -1)]: [], [today]: [], [addDays(today, 1)]: [] };
        const all = events.slice();
        Object.keys(en.extra).forEach((dk) => (en.extra[dk] || []).forEach((x) => all.push(x)));
        all.forEach((e) => {
            const dk = libyaDay(e.ko);
            if (!days[dk]) return;
            const L = LEAGUE_BY_CODE[e.lg] || {};
            const x = en.events[e.id] || {};
            days[dk].push({
                id: e.id, lg: e.lg, lgAr: e.lgAr || L.ar || "", ko: e.ko, st: e.st, stn: e.stn || "", clk: e.clk || "", det: e.det || "",
                h: { n: e.h.n, ar: en.teams[e.h.id] || e.h.ar || "", logo: e.h.logo || "", s: e.h.s || "" },
                a: { n: e.a.n, ar: en.teams[e.a.id] || e.a.ar || "", logo: e.a.logo || "", s: e.a.s || "" },
                imp: importanceOf(e, en),
                ch: x.ch || e.ch || L.ch || "",
                src: e.src || "espn"
            });
        });
        Object.keys(days).forEach((k) => days[k].sort((a, b) => a.ko - b.ko || b.imp - a.imp));
        const leagues = {};
        LEAGUES.forEach((L) => { leagues[L.c] = { ar: L.ar, logo: logos[L.c] || "" }; });
        return { v: 1, updatedAt: now, today, days, leagues };
    }

    async function readSchedule() {
        const snap = await db().collection("sports").doc("schedule").get();
        if (!snap.exists) return null;
        try { return JSON.parse(snap.data().json || "null"); } catch (e) { return null; }
    }

    async function writeSchedule(sch, raw, espnOk) {
        await db().collection("sports").doc("schedule").set({ json: JSON.stringify(sch), updatedAt: sch.updatedAt });
        await db().collection("sports_meta").doc("state").set({
            fullAt: sch.updatedAt, day: sch.today, espnOk: !!espnOk,
            raw: JSON.stringify(raw.events), logos: raw.logos
        }, { merge: true });
    }

    /** تحديث كامل (كل ساعتين، أو أول تشغيل في يوم جديد). */
    async function fullRefresh(now) {
        const raw = await fetchAll(now);
        const en = await loadEnrich();
        // ESPN معطلة كلياً: لا نمسح آخر جدول جيد
        if (raw.ok === 0) {
            logger.warn("ESPN unreachable — keeping last schedule", { failed: raw.failed });
            await db().collection("sports_meta").doc("state").set({ espnOk: false, failedAt: now }, { merge: true });
            return null;
        }
        if (await enrichMissing(raw.events, en)) await saveEnrich(en, now);
        const sch = buildSchedule(raw.events, raw.logos, en, now);
        await writeSchedule(sch, raw, true);
        logger.info("sports schedule refreshed", { events: raw.events.length, requests: raw.ok, failed: raw.failed });
        return sch;
    }

    /** تحديث النتائج المباشرة فقط (كل 5 دقائق أثناء المباريات): طلبات قليلة جداً. */
    async function liveRefresh(now, state) {
        let rawEvents;
        try { rawEvents = JSON.parse(state.raw || "[]"); } catch (e) { rawEvents = []; }
        const active = rawEvents.filter((e) => e.st === "in" || (e.st === "pre" && e.ko - 10 * 60 * 1000 <= now && now <= e.ko + 3 * HOUR_MS));
        if (!active.length) return null;
        const jobs = {};
        active.forEach((e) => {
            // تاريخ ESPN بتوقيت أمريكا الشرقية: UTC-5 شتاءً و UTC-4 صيفاً — نطلب الاثنين إن اختلفا
            [4, 5].forEach((off) => {
                const dk = new Date(e.ko - off * HOUR_MS).toISOString().slice(0, 10);
                jobs[e.lg + "|" + dk] = { c: e.lg, dk };
            });
        });
        const byId = {};
        rawEvents.forEach((e) => { byId[e.id] = e; });
        let changed = false;
        for (const j of Object.values(jobs)) {
            try {
                const r = await espnFetch(j.c, j.dk);
                for (const e of r.events) {
                    const ev = parseEvent(j.c, e);
                    if (!ev || !byId[ev.id]) continue;
                    const o = byId[ev.id];
                    if (o.st !== ev.st || o.h.s !== ev.h.s || o.a.s !== ev.a.s || o.clk !== ev.clk || o.ko !== ev.ko) {
                        byId[ev.id] = ev;
                        changed = true;
                    }
                }
            } catch (err) { /* المحاولة التالية بعد 5 دقائق */ }
            await sleep(120);
        }
        if (!changed) return null;
        const en = await loadEnrich();
        const evs = Object.values(byId);
        const sch = buildSchedule(evs, state.logos || {}, en, now);
        await db().collection("sports").doc("schedule").set({ json: JSON.stringify(sch), updatedAt: now });
        await db().collection("sports_meta").doc("state").set({ raw: JSON.stringify(evs), liveAt: now }, { merge: true });
        return sch;
    }

    const sportsSchedule = onSchedule({
        schedule: "*/5 * * * *", timeZone: "Africa/Tripoli", secrets: [GEMINI_API_KEY], timeoutSeconds: 300, memory: "512MiB"
    }, async () => {
        const now = Date.now();
        try {
            const stSnap = await db().collection("sports_meta").doc("state").get();
            const state = stSnap.exists ? stSnap.data() : {};
            const stale = !state.fullAt || now - state.fullAt > FULL_REFRESH_MS || state.day !== libyaDay(now);
            // بعد فشل ESPN لا نعيد كل الطلبات (4 لكل بطولة) كل 5 دقائق: ننتظر 20 دقيقة
            const backoff = state.failedAt && now - state.failedAt < 20 * 60 * 1000;
            if (stale && !backoff) await fullRefresh(now);
            else if (!stale) await liveRefresh(now, state);
        } catch (e) {
            logger.error("sports schedule failed", { error: e.message });
        }
    });

    // ------------------------------------------------------------------ لإشعارات المباريات

    /**
     * مرة يومياً (قبل جدولة إشعارات المباريات) ببحث جوجل: القناة الناقلة للمباريات المهمة اليوم،
     * ومباريات مهمة جداً ليست في ESPN (الدوري المصري، كأس العرب، منتخب ليبيا...).
     * بلا مصادر = لا نقبل القنوات ولا المباريات الإضافية (تبقى القنوات الافتراضية المؤكدة).
     */
    async function dailyChannelsAndExtras(now) {
        let sch = await readSchedule();
        const today = libyaDay(now);
        if (!sch || sch.today !== today) sch = await fullRefresh(now);
        if (!sch) return { espnOk: false };
        const list = (sch.days[today] || []).filter((m) => m.src === "espn" && m.imp >= 7 && m.st === "pre");
        const lines = list.map((m) => [m.id, m.lgAr, m.h.n, m.a.n, libyaHHMM(m.ko)].join(" | ")).join("\n");
        const prompt =
            "Today is " + today + ". Use Google Search.\n" +
            (lines ? "A) For each of these football matches today (eventId | competition | home | away | kickoff Libya time UTC+2), find the TV channel " +
                "that broadcasts it in the Middle East and North Africa, with its exact number when known, written like: \"beIN SPORTS 1\", " +
                "\"beIN SPORTS 2\", \"SSC 1\", \"ON Time Sports 1\", \"AD Sports 1\", \"Alkass One\". If not confirmed, use \"\".\n" + lines + "\n" : "") +
            "B) List other important football matches TODAY that are NOT in the list above and are confirmed by search results: " +
            "Egyptian Premier League big games (Al Ahly, Zamalek, Pyramids), Egypt Cup, FIFA Arab Cup, Arab Club Champions Cup, " +
            "Libyan league big games, and any Libya national team match. Kickoff converted to Libya time (24h HH:MM). " + IMPORTANCE_RULES + "\n" +
            "Reply JSON only: {\"channels\":{\"eventId\":\"beIN SPORTS 1\"},\"extra\":[{\"home\":\"Arabic\",\"away\":\"Arabic\",\"competition\":\"Arabic\"," +
            "\"time\":\"HH:MM\",\"channel\":\"...\",\"importance\":8}]}";
        let r;
        try {
            r = await aiCallGemini(GEMINI_API_KEY.value(), ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest"], {
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                tools: [{ googleSearch: {} }],
                generationConfig: { temperature: 0.1, maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: 1024 } }
            });
        } catch (e) {
            logger.warn("daily channels failed", { error: e.message });
            return { espnOk: true, schedule: sch, channels: 0, extra: 0 };
        }
        if (!r.sources || !r.sources.length) {
            logger.warn("daily channels: search not used — keeping default channels");
            return { espnOk: true, schedule: sch, channels: 0, extra: 0 };
        }
        let p;
        try { p = parseJsonLoose(r.text); } catch (e) { return { espnOk: true, schedule: sch, channels: 0, extra: 0 }; }
        const en = await loadEnrich();
        let nCh = 0;
        const ids = new Set(list.map((m) => m.id));
        Object.keys(p.channels || {}).forEach((id) => {
            const ch = String(p.channels[id] || "").trim().slice(0, 40);
            if (ids.has(id) && ch) {
                en.events[id] = Object.assign({}, en.events[id] || {}, { ch, ko: (list.find((m) => m.id === id) || {}).ko || now });
                nCh++;
            }
        });
        const extra = [];
        (Array.isArray(p.extra) ? p.extra : []).forEach((x) => {
            const hm = String(x.time || "").match(/^(\d{1,2})[:.](\d{2})$/);
            if (!hm || !x.home || !x.away) return;
            const h = Number(hm[1]), mi = Number(hm[2]);
            if (h > 23 || mi > 59) return;
            const ko = Date.parse(today + "T00:00:00Z") + h * HOUR_MS + mi * 60000 - LIBYA_OFFSET_MS;
            const home = String(x.home).slice(0, 40), away = String(x.away).slice(0, 40);
            // نفس المباراة موجودة في ESPN بالفعل؟ لا نكررها
            const dup = (sch.days[today] || []).some((m) => (m.h.ar === home && m.a.ar === away) || (m.h.ar === away && m.a.ar === home));
            if (dup) return;
            const imp = Math.max(1, Math.min(10, Number(x.importance) || 0));
            extra.push({
                id: "ai_" + crypto.createHash("sha1").update(today + home + away).digest("hex").slice(0, 12),
                lg: "ai", lgAr: String(x.competition || "").slice(0, 50), ko, st: "pre", src: "ai",
                h: { id: "", n: home, ar: home, logo: "", s: "" }, a: { id: "", n: away, ar: away, logo: "", s: "" },
                imp: (/ليبيا/.test(home + away) ? 10 : imp), ch: String(x.channel || "").slice(0, 40)
            });
        });
        en.extra[today] = extra.slice(0, 8);
        await saveEnrich(en, now);
        // إعادة بناء الجدول بالقنوات والمباريات الإضافية
        const stSnap = await db().collection("sports_meta").doc("state").get();
        const state = stSnap.exists ? stSnap.data() : {};
        let rawEvents;
        try { rawEvents = JSON.parse(state.raw || "[]"); } catch (e) { rawEvents = []; }
        const fresh = buildSchedule(rawEvents, state.logos || {}, en, now);
        await db().collection("sports").doc("schedule").set({ json: JSON.stringify(fresh), updatedAt: now });
        return { espnOk: true, schedule: fresh, channels: nCh, extra: extra.length };
    }

    return {
        functions: { sportsSchedule },
        dailyChannelsAndExtras,
        readSchedule,
        fullRefresh,
        _test: { parseEvent, buildSchedule, keepEvent, smallLogo, libyaDay, addDays, fetchAll, espnFetch }
    };
};
