/**
 * بيانات الأعمال من TMDB للمشغلات (أندرويد وكمبيوتر): التقييم العالمي، سنة الإصدار، والقصة بالعربية.
 *
 * طلب الإدارة 2026-12-24: «معظم الأفلام والمسلسلات عليها التقييم الصحيح العالمي والوصف بالعربية دائماً».
 * سيرفرات IPTV كثيراً ما ترسل العمل بلا تقييم أو بلا قصة، أو قصة إنجليزية. المشغل يطلب هنا ما ينقصه فقط:
 * - صفحة الفيلم/المسلسل: عمل واحد (برقم TMDB إن أرسله السيرفر، وإلا بالاسم والسنة).
 * - البطاقات: أول 20 عملاً بلا تقييم في القسم المفتوح.
 *
 * الذاكرة مشتركة لكل العملاء في content_meta (لا تحوي أي بيانات شخصية: اسم العمل ورقمه ونتيجته فقط)، فأغلب
 * الطلبات تُقرأ منها دون طلب TMDB. ما وُجد يبقى 30 يوماً، وما لم يوجد 7 أيام. content_meta مغلقة أمام الأجهزة
 * في firestore.rules (القراءة والكتابة من هنا فقط).
 *
 * المفتاح: سر TMDB_KEY (مفتاح API v3 من themoviedb.org). TMDB يشترط ذكره كمصدر: المشغل يكتب «المصدر: TMDB»
 * تحت القصة أو التقييم حين يأتيان من هنا.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { getFirestore } = require("firebase-admin/firestore");
const crypto = require("crypto");

const TMDB_KEY = defineSecret("TMDB_KEY");
const MAX_ITEMS = 20;
const IP_DAILY_LIMIT = 300;
const FOUND_TTL = 30 * 86400000;
const MISS_TTL = 7 * 86400000;
const MIN_VOTES = 5;
/** إصدار شكل البيانات المحفوظة: 2 = فيه نوع العمل (g) وبلده (c) لشريط «الرائجة». الأقدم يُجلب من جديد. */
const META_V = 2;
/** أسماء أنواع TMDB بالإنجليزية (أرقامها ثابتة): المشغلات تفهم الإنجليزية والعربية (Related.genres). */
const GENRES = {
    28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama",
    10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance",
    878: "Science Fiction", 10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western",
    10759: "Action, Adventure", 10762: "Kids", 10763: "News", 10764: "Reality", 10765: "Science Fiction, Fantasy",
    10766: "Soap", 10767: "Talk", 10768: "War, Politics"
};
const regionName = (() => {
    try { const d = new Intl.DisplayNames(["en"], { type: "region" }); return (c) => { try { return d.of(c) || ""; } catch (e) { return ""; } }; } catch (e) { return () => ""; }
})();
/** حد طلبات TMDB الجديدة لكل نسخة من الدالة في الدقيقة (TMDB يسمح بنحو 50 في الثانية؛ نبقى بعيدين جداً) */
const TMDB_PER_MIN = 240;
let tmdbWindow = { at: 0, n: 0 };

function tmdbBudget() {
    const now = Date.now();
    if (now - tmdbWindow.at > 60000) tmdbWindow = { at: now, n: 0 };
    if (tmdbWindow.n >= TMDB_PER_MIN) return false;
    tmdbWindow.n++;
    return true;
}

function validYear(v) {
    const m = String(v == null ? "" : v).match(/(?:^|\D)(19[2-9]\d|20\d\d)(?!\d)/);
    if (!m) return 0;
    const y = Number(m[1]);
    return y <= new Date().getUTCFullYear() + 1 ? y : 0;
}

/** اسم العمل للبحث: بلا بادئات اللوحات («AR - »، «EN| »)، ولا الجودة ولا السنة ولا «مترجم/مدبلج» ولا رقم الموسم. */
function cleanName(name) {
    let s = String(name || "").normalize("NFKC");
    s = s.replace(/^\s*(?:[A-Z]{2,3}|4K|VIP|MULTI|NF|AMZ)\s*[-|:]\s*/i, "");
    s = s.replace(/[(\[][^)\]]*[)\]]/g, " ");
    s = s.replace(/\b(?:4K|UHD|FHD|HD|SD|HEVC|H\.?26[45]|1080p|720p|2160p|x26[45]|WEB-?DL|BluRay|HDR|MULTI|VOSTFR)\b/gi, " ");
    s = s.replace(/(?:مترجم|مدبلج|مدبلجة|كامل|حصري)/g, " ");
    s = s.replace(/^\s*(?:مسلسل|فيلم|series|movie)\s+/i, "");
    s = s.replace(/\b(?:S\d{1,2}(?:E\d{1,3})?|Season\s*\d+)\b/gi, " ");
    s = s.replace(/(?:الموسم|موسم)\s*\S+/g, " ");
    s = s.replace(/[-–|:]\s*(?:19[2-9]\d|20\d\d)\s*$/, " ");
    s = s.replace(/\s+(?:19[2-9]\d|20\d\d)\s*$/, " ");
    return s.replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

function docKey(t, tid, name, year) {
    if (tid) return t + "_id_" + tid;
    const h = crypto.createHash("sha1").update(t + "|" + cleanName(name).toLowerCase() + "|" + (year || "")).digest("hex").slice(0, 24);
    return t + "_q_" + h;
}

async function getJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
        const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
        if (r.status === 404) return null;
        if (!r.ok) throw new Error("tmdb " + r.status);
        return await r.json();
    } finally {
        clearTimeout(timer);
    }
}

function isArabic(t) {
    const s = String(t || "");
    const ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
    const la = (s.match(/[A-Za-z]/g) || []).length;
    return ar > 0 && ar >= la;
}

/** تعريب القصة الإنجليزية (نفس خادم الترجمة في المشغلات، من السيرفر مرة واحدة لكل العملاء). */
async function toArabic(text) {
    const src = String(text || "").trim().slice(0, 4500);
    if (!src) return "";
    if (isArabic(src)) return src;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
        const r = await fetch("https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=ar", {
            method: "POST",
            signal: ctrl.signal,
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: "q=" + encodeURIComponent(src)
        });
        if (!r.ok) return "";
        const d = await r.json();
        let out = "";
        if (Array.isArray(d) && d.length) {
            const f = d[0];
            if (typeof f === "string") out = f;
            else if (Array.isArray(f)) out = typeof f[0] === "string" ? f[0] : f.map((x) => (Array.isArray(x) && typeof x[0] === "string" ? x[0] : "")).join("");
        }
        out = String(out || "").trim();
        return isArabic(out) ? out : "";
    } catch (e) {
        return "";
    } finally {
        clearTimeout(timer);
    }
}

/** يجد العمل في TMDB ويرجع {tid, r, v, y, p} أو null. */
async function lookup(key, t, tid, name, year) {
    const base = "https://api.themoviedb.org/3/";
    const kind = t === "tv" ? "tv" : "movie";
    let id = tid;
    if (!id) {
        const q = cleanName(name);
        if (q.length < 2) return null;
        const yearParam = year ? (kind === "tv" ? "&first_air_date_year=" : "&year=") + year : "";
        let res = await getJson(base + "search/" + kind + "?api_key=" + key + "&include_adult=false&language=ar&query=" + encodeURIComponent(q) + yearParam);
        let list = (res && Array.isArray(res.results)) ? res.results : [];
        if (!list.length && year) {
            res = await getJson(base + "search/" + kind + "?api_key=" + key + "&include_adult=false&language=ar&query=" + encodeURIComponent(q));
            list = (res && Array.isArray(res.results)) ? res.results : [];
        }
        if (!list.length) return null;
        const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
        const want = norm(q);
        // لا نخمّن: تقييم أو قصة عمل آخر أسوأ من لا شيء. نقبل اسماً مطابقاً، أو اسماً قريباً بنفس السنة (±1)
        const names = (x) => [norm(x.title || x.name), norm(x.original_title || x.original_name)].filter(Boolean);
        const yearOf = (x) => validYear(x.release_date || x.first_air_date);
        const sameYear = (x) => !year || !yearOf(x) || Math.abs(yearOf(x) - year) <= 1;
        let pick = list.find((x) => names(x).includes(want) && sameYear(x));
        if (!pick && year && want.length >= 4) {
            pick = list.find((x) => yearOf(x) && Math.abs(yearOf(x) - year) <= 1 &&
                names(x).some((n) => n.length >= 4 && (n.includes(want) || want.includes(n))));
        }
        if (!pick) return null;
        id = pick.id;
    }
    if (!id) return null;
    const ar = await getJson(base + kind + "/" + id + "?api_key=" + key + "&language=ar");
    if (!ar) return null;
    let plot = isArabic(ar.overview) ? String(ar.overview).trim() : "";
    if (!plot) {
        const en = await getJson(base + kind + "/" + id + "?api_key=" + key + "&language=en-US");
        if (en && en.overview) plot = await toArabic(en.overview);
    }
    const g = [...new Set((Array.isArray(ar.genres) ? ar.genres : []).map((x) => GENRES[x && x.id]).filter(Boolean))].join(", ");
    const cc = (Array.isArray(ar.production_countries) && ar.production_countries.length
        ? ar.production_countries.map((x) => x && x.iso_3166_1) : (Array.isArray(ar.origin_country) ? ar.origin_country : []))
        .filter((x) => /^[A-Z]{2}$/.test(String(x || ""))).slice(0, 2);
    const c = cc.map(regionName).filter(Boolean).join(", ");
    const votes = Number(ar.vote_count) || 0;
    const rate = Number(ar.vote_average) || 0;
    return {
        tid: Number(id) || 0,
        r: votes >= MIN_VOTES && rate > 0 ? Math.round(rate * 10) / 10 : 0,
        v: votes,
        y: validYear(ar.release_date || ar.first_air_date),
        p: plot.slice(0, 1500),
        g: g.slice(0, 120),
        c: c.slice(0, 80)
    };
}

module.exports = function ({ logger, logClientIp, logEnforceQuota }) {
    const contentMeta = onCall({ secrets: [TMDB_KEY], timeoutSeconds: 60, maxInstances: 5, memory: "256MiB" }, async (request) => {
        const items = request.data && Array.isArray(request.data.items) ? request.data.items.slice(0, MAX_ITEMS) : [];
        if (!items.length) throw new HttpsError("invalid-argument", "لا توجد أعمال في الطلب.");
        const ip = logClientIp(request) || "noip";
        if (!(await logEnforceQuota("meta_" + ip.replace(/[^0-9a-fA-F]/g, "_"), IP_DAILY_LIMIT))) {
            throw new HttpsError("resource-exhausted", "تم تجاوز الحد اليومي للطلبات.");
        }
        const key = TMDB_KEY.value();
        const db = getFirestore();
        const now = Date.now();
        const reqs = items.map((x) => {
            const t = x && x.t === "tv" ? "tv" : "movie";
            const tid = Math.max(0, Math.min(99999999, parseInt(x && x.tid, 10) || 0));
            const name = String((x && x.n) || "").slice(0, 120);
            const year = validYear(x && x.y);
            const id = String((x && x.id) || "").slice(0, 40);
            return { id, t, tid, name, year, doc: docKey(t, tid, name, year) };
        }).filter((x) => x.tid || cleanName(x.name).length >= 2);
        if (!reqs.length) return { items: [] };

        const refs = reqs.map((x) => db.collection("content_meta").doc(x.doc));
        const snaps = await db.getAll(...refs);
        const res = new Array(reqs.length).fill(null);
        const one = async (i) => {
            const x = reqs[i];
            const c = snaps[i].exists ? snaps[i].data() : null;
            const fresh = c && (c.miss || Number(c.v) >= META_V) && (now - (Number(c.at) || 0)) < (c.miss ? MISS_TTL : FOUND_TTL);
            let m = fresh ? c : null;
            if (!m && key && tmdbBudget()) {
                try {
                    const found = await lookup(key, x.t, x.tid, x.name, x.year);
                    m = found ? { ...found, at: now, miss: false, v: META_V } : { at: now, miss: true, v: META_V };
                    await refs[i].set({ ...m, t: x.t, n: cleanName(x.name).slice(0, 80) });
                } catch (e) {
                    logger.warn("contentMeta lookup failed", { t: x.t, err: String(e && e.message || e).slice(0, 120) });
                    m = c; // TMDB متعطل: نرجع القديم إن وُجد
                }
            }
            if (m && !m.miss) res[i] = { id: x.id, r: Number(m.r) || 0, y: Number(m.y) || 0, p: String(m.p || ""), tid: Number(m.tid) || 0, g: String(m.g || ""), c: String(m.c || "") };
        };
        // 4 أعمال في وقت واحد: 20 عملاً جديداً تنتهي في ثوانٍ بدل أن تقترب من مهلة الدالة
        let next = 0;
        const worker = async () => { while (next < reqs.length) await one(next++); };
        await Promise.all([worker(), worker(), worker(), worker()]);
        return { items: res.filter(Boolean), src: "TMDB" };
    });
    return { functions: { contentMeta } };
};

module.exports._test = { cleanName, validYear, docKey, isArabic };
