"use strict";

/**
 * صورة إشعار المباريات: شعار الفريق ضد شعار الفريق الآخر (VS) بخلفية داكنة بألوان الميزو.
 * - مباراة واحدة: شعاران كبيران، وشعار البطولة في الأعلى.
 * - مباراتان أو ثلاث (إشعار "أقوى مباريات اليوم"): صف لكل مباراة بنفس ترتيب النص.
 * - صاحب الأرض على اليمين كما يُقرأ النص العربي ("المضيف × الضيف").
 * - بلا أي كتابة (الخطوط غير مضمونة على خوادم Firebase): حرفا VS مرسومان بخطوط.
 * - الناتج data:image/jpeg ضمن حد الصورة المرفوعة من المدير (150000 حرف)، فيظهر في كل مكان
 *   (شريط إشعارات أندرويد عبر hasImage، الموقع، الويندوز) بنفس طريق الصور المرفوعة.
 * - الشعار الناقص يُرسم مكانه درع رمادي؛ إن نقصت كل الشعارات لا تُصنع صورة.
 */

const W = 900, H = 450;
const MAX_DATA = 150000;

module.exports = function ({ logger }) {
    let sharpLib = null;
    function lib() {
        if (sharpLib === null) {
            try {
                sharpLib = require("sharp");
                sharpLib.cache(false);
                sharpLib.concurrency(1);
            } catch (e) {
                sharpLib = false;
                logger.warn("match image: sharp unavailable", { error: e.message });
            }
        }
        return sharpLib || null;
    }

    /** نسخة أكبر من شعار ESPN (الجدول يحفظ نسخة 80 بكسل للقائمة). */
    function bigLogo(url) {
        const s = String(url || "").trim();
        if (/^https:\/\/a\.espncdn\.com\/combiner\/i\?img=/i.test(s)) return s.replace(/&w=\d+&h=\d+/, "") + "&w=320&h=320";
        return s;
    }

    function publicHttps(u) {
        let x;
        try { x = new URL(u); } catch (e) { return false; }
        const h = x.hostname.toLowerCase();
        return x.protocol === "https:" && !!h && h !== "localhost" && h.indexOf(":") < 0 && !h.endsWith(".internal") &&
            !/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
    }

    /** يجلب شعاراً (https عام فقط، 8 ثوانٍ، حتى 1.5 ميغا) ويتأكد أنه صورة فعلاً. */
    async function fetchLogo(url) {
        const u = bigLogo(url);
        if (!u || !publicHttps(u)) return null;
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 8000);
        try {
            const r = await fetch(u, { signal: ctl.signal, redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 ALmEz0Notify" } });
            if (!r.ok || (r.url && !publicHttps(r.url))) return null;
            const buf = Buffer.from(await r.arrayBuffer());
            if (buf.length < 100 || buf.length > 1.5 * 1024 * 1024) return null;
            const meta = await lib()(buf).metadata();
            return meta && meta.width && meta.height ? buf : null;
        } catch (e) {
            logger.warn("match image: logo failed", { url: u.slice(0, 120), error: e.message });
            return null;
        } finally {
            clearTimeout(t);
        }
    }

    /** حرفا VS بخطوط (بلا خط/فونت)، مركزهما (cx, cy) وعرضهما تقريباً 100*k. */
    function vsMark(cx, cy, k) {
        return `<g transform="translate(${cx} ${cy}) scale(${k})" fill="none" stroke="#ffffff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">
            <path d="M -46 -25 L -28 25 L -10 -25"/>
            <path d="M 42 -19 C 34 -29 8 -28 8 -12 C 8 3 44 -3 44 12 C 44 29 15 31 5 20"/>
        </g>`;
    }

    /** درع رمادي مكان شعار غير متوفر. */
    function shield(cx, cy, s) {
        return `<path transform="translate(${cx} ${cy}) scale(${s / 100})" d="M 0 -46 L 38 -32 L 38 2 C 38 26 20 40 0 48 C -20 40 -38 26 -38 2 L -38 -32 Z" fill="#94a3b8" fill-opacity="0.55" stroke="#64748b" stroke-width="4"/>`;
    }

    /**
     * matches: [{homeLogo, awayLogo}] بترتيب النص (حتى 3)، leagueLogo لمباراة واحدة.
     * يعيد data:image/jpeg;base64,... أو "" (بلا صورة) — لا يرمي أخطاء أبداً.
     */
    async function buildMatchImage(matches, leagueLogo) {
        try {
            const sharp = lib();
            const list = (Array.isArray(matches) ? matches : []).slice(0, 3);
            if (!sharp || !list.length) return "";
            const one = list.length === 1;
            const urls = [];
            list.forEach((m) => { urls.push(m.homeLogo || ""); urls.push(m.awayLogo || ""); });
            if (one) urls.push(leagueLogo || "");
            const logos = await Promise.all(urls.map((u) => (u ? fetchLogo(u) : Promise.resolve(null))));
            const teamLogos = logos.slice(0, list.length * 2);
            if (!teamLogos.some(Boolean)) return "";

            const rowH = one ? 330 : H / list.length;
            const top = one ? 105 : 0;
            const r = one ? 128 : Math.round(rowH * 0.37);
            const logoBox = Math.round(r * 1.42);
            const xHome = Math.round(W * 0.73), xAway = Math.round(W * 0.27);   // صاحب الأرض يميناً
            let shapes = "";
            const comps = [];
            for (let i = 0; i < list.length; i++) {
                const cy = Math.round(top + rowH * (i + 0.5));
                [[xHome, teamLogos[i * 2]], [xAway, teamLogos[i * 2 + 1]]].forEach(([cx, logo]) => {
                    shapes += `<circle cx="${cx + 5}" cy="${cy + 8}" r="${r}" fill="#000000" fill-opacity="0.45"/>` +
                        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f8fafc"/>` +
                        `<circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="none" stroke="#22c55e" stroke-opacity="0.85" stroke-width="6"/>`;
                    if (!logo) shapes += shield(cx, cy, logoBox * 0.8);
                    else comps.push({ logo, left: cx - logoBox / 2, top: cy - logoBox / 2 });
                });
                const vr = one ? 58 : Math.max(26, Math.round(r * 0.5));
                shapes += `<circle cx="${W / 2}" cy="${cy}" r="${vr}" fill="url(#vs)" stroke="#ffffff" stroke-opacity="0.9" stroke-width="4"/>` +
                    vsMark(W / 2, cy, (vr * 1.25) / 100);
                if (!one && i > 0) shapes += `<line x1="140" y1="${Math.round(rowH * i)}" x2="${W - 140}" y2="${Math.round(rowH * i)}" stroke="#ffffff" stroke-opacity="0.12" stroke-width="2"/>`;
            }
            const leagueBuf = one ? logos[2] : null;
            if (leagueBuf) shapes += `<rect x="${W / 2 - 44}" y="18" width="88" height="88" rx="22" fill="#f8fafc" fill-opacity="0.96"/>`;

            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
                <defs>
                    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stop-color="#06140c"/><stop offset="0.55" stop-color="#0b1220"/><stop offset="1" stop-color="#111827"/>
                    </linearGradient>
                    <radialGradient id="glow" cx="0.5" cy="0.55" r="0.55">
                        <stop offset="0" stop-color="#22c55e" stop-opacity="0.28"/><stop offset="1" stop-color="#22c55e" stop-opacity="0"/>
                    </radialGradient>
                    <linearGradient id="vs" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color="#fbbf24"/><stop offset="1" stop-color="#d97706"/>
                    </linearGradient>
                    <pattern id="stripes" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
                        <rect width="13" height="26" fill="#ffffff" fill-opacity="0.025"/>
                    </pattern>
                </defs>
                <rect width="${W}" height="${H}" fill="url(#bg)"/>
                <rect width="${W}" height="${H}" fill="url(#stripes)"/>
                <rect width="${W}" height="${H}" fill="url(#glow)"/>
                <rect x="0" y="${H - 8}" width="${W}" height="8" fill="#22c55e"/>
                ${shapes}
            </svg>`;

            const layers = [];
            for (const c of comps) {
                const png = await sharp(c.logo).resize(logoBox, logoBox, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
                layers.push({ input: png, left: Math.round(c.left), top: Math.round(c.top) });
            }
            if (leagueBuf) {
                const png = await sharp(leagueBuf).resize(70, 70, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
                layers.push({ input: png, left: W / 2 - 35, top: 27 });
            }
            const base = await sharp(Buffer.from(svg)).composite(layers).flatten({ background: "#0b1220" }).toBuffer();
            for (const q of [84, 72, 60, 48]) {
                const jpg = await sharp(base).jpeg({ quality: q, mozjpeg: true }).toBuffer();
                const data = "data:image/jpeg;base64," + jpg.toString("base64");
                if (data.length <= MAX_DATA) return data;
            }
            return "";
        } catch (e) {
            logger.warn("match image failed", { error: e.message });
            return "";
        }
    }

    return { buildMatchImage, _test: { bigLogo, publicHttps } };
};
