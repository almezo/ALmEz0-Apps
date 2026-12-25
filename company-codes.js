/**
 * أكواد شركات التوزيع — الواجهة.
 *
 * - في لوحة المدير (#ccAdmin داخل قسم مبيعات الشركات): إنتاج الأكواد وتنزيلها إكسل بنفس أعمدة
 *   ملفات الشركات، واستيراد ملفات الإكسل القديمة، وقائمة الدفعات، والبحث عن كود، والإعدادات
 *   (رموز الشركات والسيرفرات وأسعارها ونسبة VIP).
 * - في صفحة المناديب (#ccStaff داخل بطاقة "تسجيل مبيعة"): التحقق من الكود، ثم "استعمال الكود"
 *   فيتعبأ نموذج المبيعة ويُقفل، وعند "تسجيل المبيعة" يُحرق الكود وتُسجَّل المبيعة معاً من السيرفر.
 *
 * الأكواد لا تُقرأ من القاعدة مباشرة: كل شيء عبر الدوال adminCompanyCodes / checkCompanyCode /
 * redeemCompanyCode (functions/codes.js).
 */
(function () {
    'use strict';

    // ================================================================ أدوات عامة

    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function toast(msg, type) {
        if (typeof window.showToast === 'function') window.showToast(esc(msg), type || 'info');
        else alert(msg);
    }

    function fns() {
        if (window.functions) return window.functions;
        try { if (window.firebase && typeof firebase.functions === 'function') return firebase.functions(); } catch (e) { }
        return null;
    }

    async function call(name, data, timeout) {
        const f = fns();
        if (!f) throw new Error('خدمة السيرفر غير متاحة في هذه الصفحة');
        const res = await f.httpsCallable(name, { timeout: timeout || 60000 })(data || {});
        return (res && res.data) || {};
    }

    function errText(e) {
        const m = (e && (e.message || e.details)) || '';
        if (/internal/i.test(m) || !m) return 'تعذّر الاتصال بالسيرفر، حاول مرة أخرى.';
        // صفحة جديدة مع دوال قديمة على السيرفر
        if (m === 'عملية غير معروفة.') return 'هذه الميزة تحتاج إلى نشر دوال السيرفر الجديدة أولاً.';
        return m;
    }

    function ymd(d) {
        const x = d || new Date();
        return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    }

    function dateTime(msv) {
        if (!msv) return '';
        const d = new Date(msv);
        return d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('ar-LY', { hour: '2-digit', minute: '2-digit' });
    }

    function normalizeCode(v) {
        const s = String(v == null ? '' : v)
            .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660))
            .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0))
            .replace(/[\s​-‏‪-‮⁦-⁩﻿\-_.·]/g, '')
            .toUpperCase();
        return /^[A-Z0-9]{8,40}$/.test(s) ? s : '';
    }

    const DURATIONS = {
        '1m': { label: 'شهر', iptv: '', vip: 'شهر واحد' },
        '3m': { label: '3 أشهر', iptv: '3 أشهر', vip: '3 أشهر' },
        '6m': { label: '6 أشهر', iptv: '6 أشهر', vip: '6 أشهر' },
        '12m': { label: 'سنة', iptv: '12 شهر', vip: 'سنة واحدة' }
    };
    const DURATION_ORDER = ['1m', '3m', '6m', '12m'];

    // نفس القيم الافتراضية في functions/codes.js
    const DEFAULT_SETTINGS = {
        brand: 'AS',
        vipCompanyPct: 6,
        companies: {
            UM: { label: 'المظلة', method: 'المظلة' },
            NS: { label: 'انيس', method: 'انيس' },
            PT: { label: 'بوينت', method: 'بوينت' },
            BN: { label: 'Bn+', method: 'Bn+' }
        },
        servers: {
            X: { label: 'سيرفر اكس', category: 'iptv', product: '', prices: { '3m': 40, '6m': 70, '12m': 120 } },
            N: { label: 'سيرفر نوفا', category: 'iptv', product: '', prices: { '3m': 35, '6m': 60, '12m': 100 } },
            MR: { label: 'سيرفر مارفل', category: 'iptv', product: '', prices: { '3m': 35, '6m': 65, '12m': 115 } },
            MV: { label: 'سيرفر مافين', category: 'iptv', product: '', prices: { '3m': 35, '6m': 60, '12m': 95 } },
            MG: { label: 'سيرفر ميجا', category: 'iptv', product: '', prices: { '3m': 35, '6m': 65, '12m': 115 } },
            NIN: { label: 'سيرفر نينجا', category: 'iptv', product: '', prices: {} },
            MH: { label: 'سيرفر MH', category: 'iptv', product: '', prices: { '3m': 45, '6m': 75, '12m': 130 } },
            VIP1: { label: 'VIP1', category: 'vip', product: '', prices: {} },
            VIP2: { label: 'VIP2', category: 'vip', product: '', prices: {} }
        }
    };
    const COMPANY_METHODS = ['المظلة', 'انيس', 'بوينت', 'Bn+'];

    // ترتيب العرض ثابت في كل القوائم (طلب المالك 2026-12-25): قاعدة البيانات تعيد هذه الخرائط بترتيب
    // عشوائي في كل مرة، فلا يُعتمد على ترتيبها أبداً. السيرفر الجديد يأتي بعد المعروفة من نوعه، و VIP في الآخر.
    const SERVER_ORDER = ['X', 'N', 'MR', 'MV', 'MG', 'NIN', 'MH', 'VIP1', 'VIP2'];
    const COMPANY_ORDER = ['UM', 'NS', 'PT', 'BN'];

    function orderedKeys(map, order, group) {
        const rank = k => { const i = order.indexOf(String(k).toUpperCase()); return i === -1 ? order.length : i; };
        const label = k => String((map[k] && map[k].label) || k);
        return Object.keys(map || {}).sort((a, b) =>
            (group ? group(map[a]) - group(map[b]) : 0) || (rank(a) - rank(b)) || label(a).localeCompare(label(b), 'ar'));
    }

    function serverKeys() {
        return orderedKeys(settings.servers, SERVER_ORDER, s => (s && s.category === 'vip' ? 1 : 0));
    }

    function companyKeys() {
        return orderedKeys(settings.companies, COMPANY_ORDER);
    }

    let settings = null;      // آخر نسخة من company_code_settings/main (أو الافتراضية)
    let settingsExists = false;

    function mergedSettings(d) {
        d = d || {};
        return {
            brand: d.brand || DEFAULT_SETTINGS.brand,
            vipCompanyPct: (d.vipCompanyPct !== undefined && d.vipCompanyPct !== null) ? Number(d.vipCompanyPct) : DEFAULT_SETTINGS.vipCompanyPct,
            vipFrom: d.vipFrom || null,
            companies: d.companies || JSON.parse(JSON.stringify(DEFAULT_SETTINGS.companies)),
            servers: d.servers || JSON.parse(JSON.stringify(DEFAULT_SETTINGS.servers))
        };
    }

    function tsMs(ts) {
        if (!ts) return null;
        if (typeof ts.toMillis === 'function') return ts.toMillis();
        if (ts instanceof Date) return ts.getTime();
        return null;
    }

    // ================================================================ ZIP / XLSX بلا مكتبات

    const CRC_TABLE = (function () {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            t[n] = c >>> 0;
        }
        return t;
    })();

    function crc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    /** ZIP بلا ضغط (Excel يفتحه عادي). files: [{name, text}] */
    function zipStore(files) {
        const enc = new TextEncoder();
        const parts = [];
        const central = [];
        let offset = 0;
        const now = new Date();
        const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (Math.floor(now.getSeconds() / 2));
        const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
        files.forEach(f => {
            const name = enc.encode(f.name);
            const data = enc.encode(f.text);
            const crc = crc32(data);
            const lh = new DataView(new ArrayBuffer(30));
            lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
            lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
            lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
            lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
            parts.push(new Uint8Array(lh.buffer), name, data);
            const ch = new DataView(new ArrayBuffer(46));
            ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
            ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true);
            ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true);
            ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
            ch.setUint32(42, offset, true);
            central.push(new Uint8Array(ch.buffer), name);
            offset += 30 + name.length + data.length;
        });
        const cdSize = central.reduce((s, p) => s + p.length, 0);
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
        end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
        return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
    }

    async function inflateRaw(bytes) {
        if (typeof DecompressionStream === 'undefined') throw new Error('المتصفح قديم: افتح لوحة المدير من متصفح حديث (كروم أو إيدج) لقراءة ملفات الإكسل.');
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([bytes]).stream().pipeThrough(ds);
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    /** يقرأ ملفات ZIP → { name: async () => text } */
    function zipRead(buf) {
        const u8 = new Uint8Array(buf);
        const dv = new DataView(buf);
        let eocd = -1;
        for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
            if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) throw new Error('الملف ليس ملف إكسل (xlsx) صالحاً.');
        const count = dv.getUint16(eocd + 10, true);
        let p = dv.getUint32(eocd + 16, true);
        const dec = new TextDecoder('utf-8');
        const out = {};
        for (let i = 0; i < count; i++) {
            if (dv.getUint32(p, true) !== 0x02014b50) break;
            const method = dv.getUint16(p + 10, true);
            const csize = dv.getUint32(p + 20, true);
            const nlen = dv.getUint16(p + 28, true);
            const elen = dv.getUint16(p + 30, true);
            const clen = dv.getUint16(p + 32, true);
            const loff = dv.getUint32(p + 42, true);
            const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
            const lnlen = dv.getUint16(loff + 26, true);
            const lelen = dv.getUint16(loff + 28, true);
            const start = loff + 30 + lnlen + lelen;
            const data = u8.subarray(start, start + csize);
            out[name] = async () => dec.decode(method === 8 ? await inflateRaw(data) : data);
            p += 46 + nlen + elen + clen;
        }
        return out;
    }

    function xmlEsc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function colName(i) {
        let s = '';
        i++;
        while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
        return s;
    }

    /**
     * ملف إكسل بورقة واحدة. rows: مصفوفة صفوف، كل خلية نص أو {f: 'A2&B2', v: 'قيمة'} لمعادلة.
     * كل الخلايا نصوص (حتى لا تضيع أصفار الأرقام في أولها).
     */
    function xlsxBlob(sheetName, header, rows, widths, rtl) {
        let sheetRows = '';
        const all = [header].concat(rows);
        all.forEach((r, ri) => {
            let cells = '';
            r.forEach((v, ci) => {
                const ref = colName(ci) + (ri + 1);
                const style = ri === 0 ? ' s="1"' : '';
                if (v && typeof v === 'object' && v.f) {
                    cells += '<c r="' + ref + '" t="str"' + style + '><f>' + xmlEsc(v.f) + '</f><v>' + xmlEsc(v.v) + '</v></c>';
                } else {
                    cells += '<c r="' + ref + '" t="inlineStr"' + style + '><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>';
                }
            });
            sheetRows += '<row r="' + (ri + 1) + '">' + cells + '</row>';
        });
        const cols = (widths || []).map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('');
        const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
            '<sheetViews><sheetView workbookViewId="0"' + (rtl ? ' rightToLeft="1"' : '') + '/></sheetViews>' +
            (cols ? '<cols>' + cols + '</cols>' : '') +
            '<sheetData>' + sheetRows + '</sheetData></worksheet>';
        const files = [
            {
                name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                    '<Default Extension="xml" ContentType="application/xml"/>' +
                    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
                    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
                    '</Types>'
            },
            {
                name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
                    '</Relationships>'
            },
            {
                name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                    '<sheets><sheet name="' + xmlEsc(String(sheetName || 'Sheet1').slice(0, 31)) + '" sheetId="1" r:id="rId1"/></sheets></workbook>'
            },
            {
                name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
                    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
                    '</Relationships>'
            },
            {
                name: 'xl/styles.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
                    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
                    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
                    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
                    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
                    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
                    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
                    '</styleSheet>'
            },
            { name: 'xl/worksheets/sheet1.xml', text: sheet }
        ];
        return zipStore(files);
    }

    /** أول ورقة في ملف xlsx → مصفوفة صفوف من النصوص (القيمة المعروضة المحفوظة للمعادلات). */
    async function xlsxRows(buf) {
        const z = zipRead(buf);
        const parser = new DOMParser();
        const xml = async (n) => z[n] ? parser.parseFromString(await z[n](), 'application/xml') : null;
        const byTag = (node, t) => Array.from(node.getElementsByTagNameNS('*', t));

        const shared = [];
        const ss = await xml('xl/sharedStrings.xml');
        if (ss) byTag(ss, 'si').forEach(si => shared.push(byTag(si, 't').map(t => t.textContent).join('')));

        let sheetPath = 'xl/worksheets/sheet1.xml';
        const wb = await xml('xl/workbook.xml');
        const rels = await xml('xl/_rels/workbook.xml.rels');
        if (wb && rels) {
            const first = byTag(wb, 'sheet')[0];
            const rid = first && (first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || first.getAttribute('r:id'));
            const rel = byTag(rels, 'Relationship').find(r => r.getAttribute('Id') === rid);
            if (rel) {
                const target = rel.getAttribute('Target').replace(/^\/?xl\//, '').replace(/^\//, '');
                sheetPath = 'xl/' + target;
            }
        }
        const sheet = await xml(sheetPath);
        if (!sheet) throw new Error('لم أجد ورقة بيانات في الملف.');
        const rows = [];
        byTag(sheet, 'row').forEach(rEl => {
            const row = [];
            byTag(rEl, 'c').forEach(c => {
                const ref = c.getAttribute('r') || '';
                const letters = (ref.match(/^[A-Z]+/) || ['A'])[0];
                let idx = 0;
                for (let i = 0; i < letters.length; i++) idx = idx * 26 + (letters.charCodeAt(i) - 64);
                idx -= 1;
                const t = c.getAttribute('t');
                const vEl = byTag(c, 'v')[0];
                let val = '';
                if (t === 's') val = vEl ? (shared[parseInt(vEl.textContent, 10)] || '') : '';
                else if (t === 'inlineStr') val = byTag(c, 't').map(x => x.textContent).join('');
                else if (vEl) {
                    val = vEl.textContent;
                    if (!t && /e[+-]?\d+$/i.test(val) && isFinite(Number(val))) val = Number(val).toFixed(0);
                }
                row[idx] = String(val).trim();
            });
            rows.push(row);
        });
        return rows;
    }

    function saveBlob(blob, fileName) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    /** نفس أعمدة ملفات الشركات: Company, Partner, Server, Number, Duration, FullCode (معادلة). */
    function companyFileBlob(rows) {
        const body = rows.map((r, i) => {
            const n = i + 2;
            const same = String(r.brand) + r.partner + r.server + r.number + r.duration === String(r.code);
            return [r.brand, r.partner, r.server, r.number, r.duration,
                same ? { f: 'A' + n + '&B' + n + '&C' + n + '&D' + n + '&E' + n, v: r.code } : r.code];
        });
        return xlsxBlob('Sheet1', ['Company', 'Partner', 'Server', 'Number', 'Duration', 'FullCode'], body, [10, 10, 10, 16, 10, 26], false);
    }

    function serverShortName(code) {
        const s = settings && settings.servers[code];
        return s ? String(s.label || code).replace(/^سيرفر\s+/, '') : code;
    }

    function companyLabel(code) {
        const c = settings && settings.companies[code];
        return c ? c.label : code;
    }

    // ================================================================ أنماط

    function injectStyles() {
        if (document.getElementById('ccStyles')) return;
        const css = `
.cc-wrap{margin-top:22px}
.cc-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 16px}
.cc-tab{background:var(--bg-input);color:var(--text-secondary);border:1px solid var(--border-color);border-radius:20px;padding:8px 16px;cursor:pointer;font-family:inherit;font-size:.9rem;font-weight:600}
.cc-tab.active{background:rgba(56,189,248,.15);color:#38bdf8;border-color:rgba(56,189,248,.5)}
.cc-panel{display:none}.cc-panel.active{display:block}
.cc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;align-items:end}
.cc-field label{display:block;color:var(--text-secondary);font-size:.85rem;margin-bottom:6px}
.cc-field input,.cc-field select{width:100%;box-sizing:border-box}
.cc-input{background:var(--bg-input);border:1px solid var(--border-color);color:var(--text-primary);border-radius:var(--radius-sm);padding:10px 12px;font-family:inherit;font-size:.95rem}
.cc-input:focus{outline:none;border-color:#38bdf8}
.cc-code-input{direction:ltr;text-align:left;letter-spacing:.5px;font-family:Consolas,monospace}
.cc-btn{background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;border:none;border-radius:var(--radius-sm);padding:10px 18px;font-family:inherit;font-weight:700;cursor:pointer;font-size:.92rem;display:inline-flex;align-items:center;gap:8px;justify-content:center}
.cc-btn:disabled{opacity:.55;cursor:wait}
.cc-btn.green{background:linear-gradient(135deg,#16a34a,#15803d)}
.cc-btn.gray{background:var(--bg-surface);color:var(--text-primary);border:1px solid var(--border-color)}
.cc-btn.red{background:linear-gradient(135deg,#dc2626,#b91c1c)}
.cc-btn.small{padding:6px 11px;font-size:.82rem}
.cc-note{color:var(--text-secondary);font-size:.83rem;margin:10px 0 0;line-height:1.7}
.cc-table-wrap{overflow-x:auto;margin-top:12px}
.cc-table{width:100%;border-collapse:collapse;font-size:.86rem}
.cc-table th,.cc-table td{padding:8px 10px;border-bottom:1px solid var(--border-color);text-align:right;white-space:nowrap}
.cc-table th{color:var(--text-secondary);font-weight:600}
.cc-table td input,.cc-table td select{min-width:70px;padding:6px 8px;font-size:.85rem}
.cc-badge{display:inline-block;border-radius:12px;padding:2px 10px;font-size:.78rem;font-weight:700}
.cc-badge.ok{background:rgba(74,222,128,.15);color:#4ade80}
.cc-badge.used{background:rgba(251,191,36,.15);color:#fbbf24}
.cc-badge.off{background:rgba(239,68,68,.15);color:#f87171}
.cc-badge.info{background:rgba(56,189,248,.15);color:#38bdf8}
.cc-result{margin-top:12px;border-radius:var(--radius-md);padding:14px;border:1px solid var(--border-color);background:var(--bg-surface);line-height:1.9}
.cc-result.ok{border-color:rgba(74,222,128,.5)}
.cc-result.used{border-color:rgba(251,191,36,.5)}
.cc-result.off,.cc-result.bad{border-color:rgba(239,68,68,.5)}
.cc-result h4{margin:0 0 6px;font-size:1rem}
.cc-kv{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;font-size:.9rem}
.cc-kv span:nth-child(odd){color:var(--text-secondary)}
.cc-code{direction:ltr;unicode-bidi:isolate;font-family:Consolas,monospace;letter-spacing:.3px}
.cc-progress{height:6px;background:var(--bg-input);border-radius:4px;overflow:hidden;min-width:70px}
.cc-progress i{display:block;height:100%;background:#38bdf8}
.cc-staff-box{border:1px dashed rgba(56,189,248,.45);border-radius:var(--radius-md);padding:12px;margin-bottom:16px;background:rgba(56,189,248,.05)}
.cc-staff-head{display:flex;justify-content:space-between;align-items:center;cursor:pointer;color:#38bdf8;font-weight:700}
.cc-staff-body{margin-top:10px}
.cc-row{display:flex;gap:8px}
.cc-row .cc-input{flex:1;min-width:0}
.cc-lock{display:flex;align-items:center;justify-content:space-between;gap:10px;background:rgba(74,222,128,.1);border:1px solid rgba(74,222,128,.45);color:#4ade80;border-radius:var(--radius-sm);padding:10px 12px;margin-bottom:14px;font-size:.88rem;line-height:1.7}
.cc-locked{opacity:.75;pointer-events:none}
.cc-sub{color:var(--text-secondary);font-size:.8rem}
.cc-bat-top{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.cc-bat-top>div{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.cc-bat .cc-file{display:block;max-width:230px;white-space:normal;overflow-wrap:anywhere;margin-top:3px;line-height:1.5}
.cc-bat td{vertical-align:middle}
.cc-bat .cc-wraptd{white-space:normal;min-width:90px;line-height:1.7}
.cc-acts>div{display:flex;gap:6px;justify-content:flex-end}
.cc-nb{white-space:nowrap}
.cc-btn.del{background:transparent;color:#f87171;border:1px solid rgba(239,68,68,.55)}
.cc-btn.del:hover{background:rgba(239,68,68,.14)}
@media (max-width:760px){
.cc-bat,.cc-bat tbody,.cc-bat tr,.cc-bat td{display:block;width:100%;box-sizing:border-box}
.cc-bat thead{display:none}
.cc-bat tr{border:1px solid var(--border-color);border-radius:var(--radius-md);padding:10px 12px;margin-bottom:12px;background:var(--bg-surface)}
.cc-bat td{border:none;padding:5px 0;display:flex;gap:10px;justify-content:space-between;align-items:center;white-space:normal}
.cc-bat td[data-th]::before{content:attr(data-th);color:var(--text-secondary);font-size:.8rem;flex-shrink:0}
.cc-bat td>*{max-width:70%}
.cc-bat td.cc-acts{padding-top:10px}
.cc-bat td.cc-acts>div{flex:1;flex-wrap:wrap;max-width:none}
.cc-acts>div>*{flex:1 1 40%}
.cc-bat td.cc-none{justify-content:center}
}
`;
        const st = document.createElement('style');
        st.id = 'ccStyles';
        st.textContent = css;
        document.head.appendChild(st);
    }

    // ================================================================ لوحة المدير

    const admin = {
        root: null,
        products: [],
        batches: [],
        importFiles: []
    };

    function settingsRef() {
        return db.collection('company_code_settings').doc('main');
    }

    async function adminLoadSettings() {
        const snap = await settingsRef().get();
        settingsExists = snap.exists;
        settings = mergedSettings(snap.exists ? snap.data() : null);
        try {
            const ps = await db.collection('products').get();
            admin.products = ps.docs.map(d => d.data() || {}).filter(p => p.name).map(p => ({ name: p.name, category: p.category || '' }));
        } catch (e) { admin.products = []; }
        // أول تشغيل: نحفظ الإعدادات الافتراضية، وتاريخ التشغيل هو بداية نسبة VIP الجديدة،
        // ونربط كل سيرفر بالمنتج المشابه لاسمه إن وُجد
        if (!settingsExists) {
            Object.keys(settings.servers).forEach(code => {
                const s = settings.servers[code];
                if (!s.product) s.product = guessProduct(code, s);
            });
            await settingsRef().set({
                brand: settings.brand, vipCompanyPct: settings.vipCompanyPct, companies: settings.companies,
                servers: settings.servers, vipFrom: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            const again = await settingsRef().get();
            settings = mergedSettings(again.data());
            settingsExists = true;
        }
    }

    function guessProduct(code, s) {
        const list = admin.products.filter(p => !s.category || !p.category || p.category === s.category);
        const keys = {
            X: ['اكس', ' x', 'x '], MH: ['mh'], MR: ['مارفل', 'marvel'], MV: ['مافين', 'maven'], MG: ['ميجا', 'mega'],
            N: ['نوفا', 'nova'], NIN: ['نينجا', 'ninja'], VIP1: ['vip1', 'vip 1'], VIP2: ['vip2', 'vip 2']
        }[code] || [String(s.label || code).toLowerCase()];
        const hit = list.find(p => {
            const n = ' ' + String(p.name).toLowerCase() + ' ';
            return keys.some(k => n.indexOf(k) !== -1);
        });
        return hit ? hit.name : '';
    }

    function companyOptions(sel) {
        return companyKeys().map(k =>
            `<option value="${esc(k)}"${k === sel ? ' selected' : ''}>${esc(settings.companies[k].label)} (${esc(k)})</option>`).join('');
    }

    function serverOptions(sel) {
        return serverKeys().map(k =>
            `<option value="${esc(k)}"${k === sel ? ' selected' : ''}>${esc(settings.servers[k].label)} (${esc(k)})</option>`).join('');
    }

    function adminShell() {
        admin.root.innerHTML = `
            <h3 class="history-search-title"><i class="fas fa-key"></i> أكواد الشركات</h3>
            <div class="cc-tabs">
                <button type="button" class="cc-tab active" data-tab="gen"><i class="fas fa-magic"></i> إنتاج أكواد</button>
                <button type="button" class="cc-tab" data-tab="imp"><i class="fas fa-file-import"></i> استيراد ملفات إكسل</button>
                <button type="button" class="cc-tab" data-tab="bat"><i class="fas fa-layer-group"></i> الدفعات</button>
                <button type="button" class="cc-tab" data-tab="find"><i class="fas fa-search"></i> بحث عن كود</button>
                <button type="button" class="cc-tab" data-tab="set"><i class="fas fa-cog"></i> الإعدادات</button>
            </div>
            <div class="cc-panel active" data-panel="gen"></div>
            <div class="cc-panel" data-panel="imp"></div>
            <div class="cc-panel" data-panel="bat"></div>
            <div class="cc-panel" data-panel="find"></div>
            <div class="cc-panel" data-panel="set"></div>`;
        admin.root.querySelectorAll('.cc-tab').forEach(b => b.addEventListener('click', () => adminTab(b.dataset.tab)));
    }

    function panel(name) { return admin.root.querySelector('[data-panel="' + name + '"]'); }

    function adminTab(name) {
        admin.root.querySelectorAll('.cc-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
        admin.root.querySelectorAll('.cc-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === name));
        if (name === 'gen') renderGen();
        if (name === 'imp') renderImp();
        if (name === 'bat') loadBatches();
        if (name === 'find') renderFind();
        if (name === 'set') renderSettings();
    }

    // ---------------------------------------------------------------- إنتاج

    function renderGen() {
        const p = panel('gen');
        const firstServer = serverKeys()[0];
        p.innerHTML = `
            <div class="cc-grid">
                <div class="cc-field"><label>الشركة</label><select class="cc-input" id="ccGenCompany">${companyOptions(companyKeys()[0])}</select></div>
                <div class="cc-field"><label>السيرفر</label><select class="cc-input" id="ccGenServer">${serverOptions(firstServer)}</select></div>
                <div class="cc-field" id="ccGen1mWrap"><label>شهر</label><input class="cc-input" type="number" min="0" max="2000" id="ccGen1m" placeholder="0"></div>
                <div class="cc-field"><label>3 أشهر</label><input class="cc-input" type="number" min="0" max="2000" id="ccGen3m" placeholder="0"></div>
                <div class="cc-field"><label>6 أشهر</label><input class="cc-input" type="number" min="0" max="2000" id="ccGen6m" placeholder="0"></div>
                <div class="cc-field"><label>سنة</label><input class="cc-input" type="number" min="0" max="2000" id="ccGen12m" placeholder="0"></div>
            </div>
            <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
                <button type="button" class="cc-btn green" id="ccGenBtn"><i class="fas fa-magic"></i> إنتاج وتنزيل الإكسل</button>
                <span class="cc-sub" id="ccGenPreview"></span>
            </div>
            <p class="cc-note">* كل كود يبدأ بعلامة شركتك <b class="cc-code">${esc(settings.brand)}</b> ثم رمز الشركة ثم رمز السيرفر ثم 12 رقماً عشوائياً لا تتكرر ثم المدة. الملف بنفس أعمدة ملفاتك (Company, Partner, Server, Number, Duration, FullCode)، والأكواد تُحفظ في المنظومة فور الإنتاج. الحد 2000 كود في المرة.</p>
            <div id="ccGenResult"></div>`;
        const upd = () => {
            const srv = settings.servers[p.querySelector('#ccGenServer').value] || {};
            p.querySelector('#ccGen1mWrap').style.display = srv.category === 'vip' ? '' : 'none';
            const ex = settings.brand + p.querySelector('#ccGenCompany').value + p.querySelector('#ccGenServer').value + '123456789012' + '3m';
            p.querySelector('#ccGenPreview').innerHTML = 'مثال: <span class="cc-code">' + esc(ex) + '</span>';
        };
        p.querySelector('#ccGenServer').addEventListener('change', upd);
        p.querySelector('#ccGenCompany').addEventListener('change', upd);
        upd();
        p.querySelector('#ccGenBtn').addEventListener('click', doGenerate);
    }

    async function doGenerate() {
        const p = panel('gen');
        const partner = p.querySelector('#ccGenCompany').value;
        const server = p.querySelector('#ccGenServer').value;
        const srv = settings.servers[server] || {};
        const counts = {};
        let total = 0;
        DURATION_ORDER.forEach(k => {
            if (k === '1m' && srv.category !== 'vip') return;
            const n = Math.floor(Number(p.querySelector('#ccGen' + k).value) || 0);
            if (n > 0) { counts[k] = n; total += n; }
        });
        if (!total) { toast('اكتب عدد الأكواد لمدة واحدة على الأقل', 'error'); return; }
        if (total > 2000) { toast('الحد 2000 كود في المرة الواحدة', 'error'); return; }
        const summary = DURATION_ORDER.filter(k => counts[k]).map(k => DURATIONS[k].label + ': ' + counts[k]).join('، ');
        if (!confirm('إنتاج ' + total + ' كود لشركة ' + companyLabel(partner) + ' — ' + (srv.label || server) + '\n(' + summary + ')\n\nمتأكد؟')) return;
        const btn = p.querySelector('#ccGenBtn');
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري الإنتاج...';
        try {
            const r = await call('adminCompanyCodes', { action: 'generate', partner, server, counts }, 300000);
            const fileName = 'اكواد سيرفر ' + serverShortName(server) + ' - ' + companyLabel(partner) + ' - ' + ymd() + '.xlsx';
            saveBlob(companyFileBlob(r.rows || []), fileName);
            p.querySelector('#ccGenResult').innerHTML = `<div class="cc-result ok"><h4>✅ تم إنتاج ${esc((r.rows || []).length)} كود وحفظها في المنظومة</h4>
                <div class="cc-sub">تم تنزيل الملف: ${esc(fileName)}. إن لم تجده فافتح «الدفعات» ونزّله من هناك.</div></div>`;
            DURATION_ORDER.forEach(k => { const el = p.querySelector('#ccGen' + k); if (el) el.value = ''; });
            if (typeof window.logActivity === 'function') {
                window.logActivity({
                    action: 'admin_company_codes_generate', category: 'admin', severity: 'warning',
                    title: 'إنتاج أكواد شركة: ' + companyLabel(partner) + ' — ' + (srv.label || server) + ' (' + total + ')',
                    details: { partner, server, counts, batchId: r.batchId }
                });
            }
            toast('تم إنتاج الأكواد وتنزيل الملف', 'success');
        } catch (e) {
            console.error(e);
            toast(errText(e), 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-magic"></i> إنتاج وتنزيل الإكسل';
        }
    }

    // ---------------------------------------------------------------- استيراد

    function renderImp() {
        const p = panel('imp');
        p.innerHTML = `
            <div class="cc-field"><label>اختر ملفات الإكسل (يمكنك اختيار أكثر من ملف معاً)</label>
                <input class="cc-input" type="file" id="ccImpFiles" accept=".xlsx" multiple></div>
            <p class="cc-note">* يجب أن تكون أعمدة الملفات: Company, Partner, Server, Number, Duration, FullCode. يُحفظ الكود الكامل كما هو في الملف، والكود الموجود من قبل يُتجاهل (لا يتكرر).</p>
            <div id="ccImpPreview"></div>`;
        p.querySelector('#ccImpFiles').addEventListener('change', e => parseImportFiles(e.target.files));
    }

    function rowsFromSheet(rows) {
        let start = 0;
        for (let i = 0; i < Math.min(rows.length, 5); i++) {
            const a = String((rows[i] || [])[0] || '').trim().toLowerCase();
            if (a === 'company') { start = i + 1; break; }
        }
        const out = [];
        let bad = 0;
        for (let i = start; i < rows.length; i++) {
            const r = rows[i] || [];
            const brand = String(r[0] || '').trim();
            const partner = String(r[1] || '').trim();
            const server = String(r[2] || '').trim();
            const number = String(r[3] || '').trim();
            const duration = String(r[4] || '').trim();
            let code = String(r[5] || '').trim();
            if (!brand && !partner && !server && !number && !code) continue;
            if (!code || code.charAt(0) === '=') code = brand + partner + server + number + duration;
            if (!normalizeCode(code) || !partner || !server || !/^\d{1,2}m$/i.test(duration)) { bad++; continue; }
            out.push({ brand, partner, server, number, duration: duration.toLowerCase(), code });
        }
        return { rows: out, bad };
    }

    async function parseImportFiles(fileList) {
        const box = panel('imp').querySelector('#ccImpPreview');
        admin.importFiles = [];
        const files = Array.from(fileList || []);
        if (!files.length) { box.innerHTML = ''; return; }
        box.innerHTML = '<div class="cc-note"><i class="fas fa-spinner fa-spin"></i> جاري قراءة الملفات...</div>';
        for (const f of files) {
            const item = { name: f.name, rows: [], bad: 0, error: '' };
            try {
                const r = rowsFromSheet(await xlsxRows(await f.arrayBuffer()));
                item.rows = r.rows; item.bad = r.bad;
                if (!item.rows.length) item.error = 'لا توجد أكواد بالأعمدة المطلوبة';
            } catch (e) {
                item.error = e.message || 'تعذّرت قراءة الملف';
            }
            admin.importFiles.push(item);
        }
        renderImportPreview();
    }

    function summarizeRows(rows) {
        const partners = {}, servers = {}, durs = {};
        rows.forEach(r => {
            partners[r.partner.toUpperCase()] = 1;
            servers[r.server.toUpperCase()] = 1;
            durs[r.duration] = (durs[r.duration] || 0) + 1;
        });
        return {
            partners: Object.keys(partners).map(k => companyLabel(k) + (settings.companies[k] ? '' : ' ⚠️')).join('، '),
            servers: Object.keys(servers).map(k => (settings.servers[k] ? settings.servers[k].label : k + ' ⚠️')).join('، '),
            durs: DURATION_ORDER.concat(Object.keys(durs).filter(k => DURATION_ORDER.indexOf(k) === -1))
                .filter(k => durs[k]).map(k => (DURATIONS[k] ? DURATIONS[k].label : k) + ': ' + durs[k]).join('، ')
        };
    }

    function renderImportPreview() {
        const box = panel('imp').querySelector('#ccImpPreview');
        const ok = admin.importFiles.filter(f => !f.error);
        const total = ok.reduce((s, f) => s + f.rows.length, 0);
        let rows = '';
        admin.importFiles.forEach((f, i) => {
            const s = summarizeRows(f.rows);
            rows += `<tr>
                <td>${esc(f.name)}</td>
                <td>${f.error ? '<span class="cc-badge off">' + esc(f.error) + '</span>' : esc(s.partners)}</td>
                <td>${f.error ? '' : esc(s.servers)}</td>
                <td>${f.error ? '' : esc(s.durs)}</td>
                <td><b>${esc(f.rows.length)}</b>${f.bad ? ' <span class="cc-sub">(' + esc(f.bad) + ' سطر غير صالح)</span>' : ''}</td>
                <td id="ccImpRes${i}"></td></tr>`;
        });
        box.innerHTML = `
            <div class="cc-table-wrap"><table class="cc-table">
                <thead><tr><th>الملف</th><th>الشركة</th><th>السيرفر</th><th>المدد</th><th>الأكواد</th><th>النتيجة</th></tr></thead>
                <tbody>${rows}</tbody></table></div>
            <div style="margin-top:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
                <button type="button" class="cc-btn green" id="ccImpBtn"${total ? '' : ' disabled'}><i class="fas fa-cloud-upload-alt"></i> حفظ ${esc(total)} كود في المنظومة</button>
                <span class="cc-sub" id="ccImpStatus"></span>
            </div>
            <p class="cc-note">⚠️ بجانب الاسم = رمز غير موجود في الإعدادات (يُحفظ الكود، لكن المندوب لا يستطيع استعماله حتى تضيف الرمز في الإعدادات).</p>`;
        const btn = box.querySelector('#ccImpBtn');
        if (btn) btn.addEventListener('click', doImport);
    }

    async function doImport() {
        const box = panel('imp').querySelector('#ccImpPreview');
        const btn = box.querySelector('#ccImpBtn');
        const status = box.querySelector('#ccImpStatus');
        btn.disabled = true;
        let sumAdded = 0, sumExisted = 0;
        for (let i = 0; i < admin.importFiles.length; i++) {
            const f = admin.importFiles[i];
            const cell = box.querySelector('#ccImpRes' + i);
            if (f.error || !f.rows.length) continue;
            if (f.done) { cell.innerHTML = '<span class="cc-badge ok">تم من قبل</span>'; continue; }
            cell.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
            let added = 0, existed = 0, bad = 0, batchId = '';
            try {
                for (let j = 0; j < f.rows.length; j += 1000) {
                    status.textContent = 'جاري حفظ ' + f.name + ' ...';
                    const r = await call('adminCompanyCodes', { action: 'import', fileName: f.name, batchId, rows: f.rows.slice(j, j + 1000) }, 300000);
                    added += r.added || 0; existed += r.existed || 0; bad += r.bad || 0;
                    if (r.batchId) batchId = r.batchId;
                }
                f.done = true;
                sumAdded += added; sumExisted += existed;
                cell.innerHTML = `<span class="cc-badge ok">أُضيف ${esc(added)}</span>` +
                    (existed ? ` <span class="cc-badge used">موجود من قبل ${esc(existed)}</span>` : '') +
                    (bad ? ` <span class="cc-badge off">مرفوض ${esc(bad)}</span>` : '');
            } catch (e) {
                console.error(e);
                cell.innerHTML = '<span class="cc-badge off">' + esc(errText(e)) + '</span>';
            }
        }
        status.textContent = 'انتهى: أُضيف ' + sumAdded + ' كود' + (sumExisted ? '، وكان موجوداً ' + sumExisted : '');
        btn.disabled = false;
        if (typeof window.logActivity === 'function' && sumAdded) {
            window.logActivity({
                action: 'admin_company_codes_import', category: 'admin', severity: 'warning',
                title: 'استيراد أكواد شركات من إكسل (' + sumAdded + ' كود)',
                details: { files: admin.importFiles.map(f => f.name).join(' | ').slice(0, 800), added: sumAdded, existed: sumExisted }
            });
        }
        toast('انتهى الاستيراد: أُضيف ' + sumAdded + ' كود', sumAdded ? 'success' : 'info');
    }

    // ---------------------------------------------------------------- الدفعات

    async function loadBatches() {
        const p = panel('bat');
        p.innerHTML = '<div class="cc-note"><i class="fas fa-spinner fa-spin"></i> جاري التحميل...</div>';
        try {
            const snap = await db.collection('company_code_batches').orderBy('createdAt', 'desc').limit(300).get();
            admin.batches = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
            renderBatches();
        } catch (e) {
            console.error(e);
            p.innerHTML = '<div class="cc-result bad">تعذّر تحميل الدفعات: ' + esc(e.message || '') + '</div>';
        }
    }

    function renderBatches() {
        const p = panel('bat');
        const oldFilter = p.querySelector('#ccBatFilter');
        const filterOpts = '<option value="">كل الشركات</option>' + companyOptions(oldFilter ? oldFilter.value : '');
        const gone = admin.batches.filter(b => b.deletedAt);
        if (!gone.length) admin.showDeleted = false;
        let totalCodes = 0, totalUsed = 0;
        admin.batches.forEach(b => { if (!b.deletedAt) { totalCodes += b.total || 0; totalUsed += b.used || 0; } });
        p.innerHTML = `
            <div class="cc-bat-top">
                <div>
                    <select class="cc-input" id="ccBatFilter" aria-label="تصفية حسب الشركة">${filterOpts}</select>
                    <button type="button" class="cc-btn gray small" id="ccBatRefresh"><i class="fas fa-sync"></i> تحديث</button>
                    ${gone.length ? `<button type="button" class="cc-btn gray small" id="ccBatGone">${admin.showDeleted
                        ? '<i class="fas fa-arrow-right"></i> رجوع إلى الدفعات'
                        : '<i class="fas fa-trash-restore"></i> المحذوفة (' + esc(gone.length) + ')'}</button>` : ''}
                </div>
                ${admin.showDeleted
                    ? '<span class="cc-sub">الدفعات المحذوفة: أكوادها غير المستعملة متوقفة، وتعود كما كانت عند الاسترجاع.</span>'
                    : `<span class="cc-sub">كل الأكواد: <b>${esc(totalCodes)}</b> — المستعمل: <b>${esc(totalUsed)}</b> — الباقي: <b>${esc(totalCodes - totalUsed)}</b></span>`}
            </div>
            <div class="cc-table-wrap"><table class="cc-table cc-bat">
                <thead><tr><th>التاريخ</th><th>النوع</th><th>الشركة</th><th>السيرفر</th><th>المدد</th><th>الاستعمال</th><th>الحالة</th><th></th></tr></thead>
                <tbody id="ccBatBody"></tbody></table></div>`;
        p.querySelector('#ccBatRefresh').addEventListener('click', loadBatches);
        p.querySelector('#ccBatFilter').addEventListener('change', fillBatchRows);
        const goneBtn = p.querySelector('#ccBatGone');
        if (goneBtn) goneBtn.addEventListener('click', () => { admin.showDeleted = !admin.showDeleted; renderBatches(); });
        fillBatchRows();
    }

    function batchCompanies(b) { return (b.partners || []).map(companyLabel).join('، '); }

    function serverLabel(k) { return settings.servers[k] ? settings.servers[k].label : k; }

    function batchServers(b) { return (b.servers || []).map(serverLabel).join('، '); }

    /** قائمة قصيرة في خلية: السطر ينكسر بين العناصر لا داخل العنصر. */
    function noBreak(list) { return list.map(x => '<span class="cc-nb">' + esc(x) + '</span>').join('، '); }

    function batchLeft(b) { return Math.max(0, (b.total || 0) - (b.used || 0)); }

    function fillBatchRows() {
        const p = panel('bat');
        const f = p.querySelector('#ccBatFilter').value;
        const list = admin.batches.filter(b => !!b.deletedAt === !!admin.showDeleted && (!f || (b.partners || []).indexOf(f) !== -1));
        if (!list.length) {
            p.querySelector('#ccBatBody').innerHTML = '<tr><td colspan="8" class="cc-sub cc-none" style="text-align:center;padding:20px">'
                + (f ? 'لا توجد دفعات لهذه الشركة' : 'لا توجد دفعات بعد') + '</td></tr>';
            return;
        }
        p.querySelector('#ccBatBody').innerHTML = list.map(b => {
            const created = tsMs(b.createdAt);
            const pct = b.total ? Math.round((b.used || 0) * 100 / b.total) : 0;
            const durs = noBreak(DURATION_ORDER.filter(k => b.counts && b.counts[k]).map(k => DURATIONS[k].label + ': ' + b.counts[k]));
            const goneMs = tsMs(b.deletedAt);
            const state = b.deletedAt
                ? '<span><span class="cc-badge off">محذوفة</span> <span class="cc-sub cc-file">' + esc((goneMs ? dateTime(goneMs) : '') + (b.deletedBy ? ' — ' + b.deletedBy : '')) + '</span></span>'
                : (b.disabled ? '<span class="cc-badge off">موقوفة</span>' : '<span class="cc-badge ok">تعمل</span>');
            const acts = b.deletedAt
                ? `<button type="button" class="cc-btn gray small" data-rep="${esc(b.id)}" title="كل كود وحالته ومن استعمله"><i class="fas fa-list"></i> تقرير</button>
                    <button type="button" class="cc-btn green small" data-back="${esc(b.id)}"><i class="fas fa-trash-restore"></i> استرجاع</button>`
                : `<button type="button" class="cc-btn small" data-dl="${esc(b.id)}" title="نفس ملف الشركة"><i class="fas fa-file-excel"></i> إكسل</button>
                    <button type="button" class="cc-btn gray small" data-rep="${esc(b.id)}" title="كل كود وحالته ومن استعمله"><i class="fas fa-list"></i> تقرير</button>
                    <button type="button" class="cc-btn ${b.disabled ? 'green' : 'gray'} small" data-tog="${esc(b.id)}" title="${b.disabled ? 'تعود الأكواد غير المستعملة صالحة' : 'تتوقف الأكواد غير المستعملة وتبقى الدفعة في القائمة'}">${b.disabled ? '<i class="fas fa-play"></i> تشغيل' : '<i class="fas fa-ban"></i> إيقاف'}</button>
                    <button type="button" class="cc-btn del small" data-rm="${esc(b.id)}" title="حذف الدفعة من القائمة"><i class="fas fa-trash"></i> حذف</button>`;
            return `<tr>
                <td data-th="التاريخ">${esc(created ? dateTime(created) : '')}</td>
                <td data-th="النوع">${b.source === 'imported' ? '<span><span class="cc-badge info">مستورد</span> <span class="cc-sub cc-file">' + esc(b.fileName || '') + '</span></span>' : '<span class="cc-badge ok">منتج</span>'}</td>
                <td data-th="الشركة" class="cc-wraptd">${esc(batchCompanies(b))}</td>
                <td data-th="السيرفر" class="cc-wraptd">${noBreak((b.servers || []).map(serverLabel))}</td>
                <td data-th="المدد" class="cc-wraptd">${durs}</td>
                <td data-th="الاستعمال"><div style="display:flex;align-items:center;gap:8px"><div class="cc-progress"><i style="width:${pct}%"></i></div><span>${esc(b.used || 0)} / ${esc(b.total || 0)}</span></div></td>
                <td data-th="الحالة">${state}</td>
                <td class="cc-acts"><div>${acts}</div></td></tr>`;
        }).join('');
        p.querySelectorAll('[data-dl]').forEach(b => b.addEventListener('click', () => downloadBatch(b.dataset.dl, false, b)));
        p.querySelectorAll('[data-rep]').forEach(b => b.addEventListener('click', () => downloadBatch(b.dataset.rep, true, b)));
        p.querySelectorAll('[data-tog]').forEach(b => b.addEventListener('click', () => toggleBatch(b.dataset.tog, b)));
        p.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => deleteBatch(b.dataset.rm, b)));
        p.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => restoreBatch(b.dataset.back, b)));
    }

    function ask(text, opts) {
        if (typeof window.showConfirm === 'function') return window.showConfirm(text, opts);
        return Promise.resolve(confirm((opts && opts.title ? opts.title + '\n\n' : '') + text));
    }

    /** اسم الدفعة في الرسائل: اسم الملف للمستوردة، والشركة والسيرفر للمنتجة. */
    function batchName(b) {
        return b.source === 'imported' && b.fileName ? b.fileName : [batchCompanies(b), batchServers(b)].filter(Boolean).join(' — ');
    }

    /** حذف الدفعة (طلب المالك 2026-12-25): تختفي من القائمة وتتوقف أكوادها غير المستعملة، ويمكن استرجاعها. */
    async function deleteBatch(id, btn) {
        const b = admin.batches.find(x => x.id === id);
        if (!b) return;
        const left = batchLeft(b);
        const lines = ['الدفعة: ' + batchName(b)];
        if (left) lines.push('تتوقف أكوادها غير المستعملة (' + left + ') فوراً، حتى إن كانت قد سُلّمت للشركة.');
        if (b.used) lines.push('أكوادها المستعملة (' + b.used + ') تبقى مع مبيعاتها كما هي.');
        lines.push('تستطيع استرجاعها لاحقاً من زر «المحذوفة».');
        if (!await ask(lines.join('\n'), { title: 'حذف هذه الدفعة؟', okText: 'حذف الدفعة' })) return;
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        try {
            await call('adminCompanyCodes', { action: 'deleteBatch', batchId: id });
            b.deletedAt = new Date();
            b.deletedBy = '';
            b.disabledBefore = !!b.disabled;
            b.disabled = true;
            renderBatches();
            toast('حُذفت الدفعة. تستطيع استرجاعها من «المحذوفة».', 'success');
            if (typeof window.logActivity === 'function') {
                window.logActivity({
                    action: 'admin_company_codes_delete', category: 'admin', severity: 'warning',
                    title: 'حذف دفعة أكواد: ' + batchName(b) + ' (' + left + ' كود غير مستعمل)',
                    details: { batchId: id, total: b.total || 0, used: b.used || 0 }
                });
            }
        } catch (e) {
            console.error(e);
            toast(errText(e), 'error');
            btn.disabled = false;
            btn.innerHTML = old;
        }
    }

    async function restoreBatch(id, btn) {
        const b = admin.batches.find(x => x.id === id);
        if (!b) return;
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        try {
            const r = await call('adminCompanyCodes', { action: 'restoreBatch', batchId: id }, 120000);
            b.deletedAt = null;
            b.disabled = !!r.disabled;
            if (r.total !== undefined) { b.total = r.total; b.used = r.used; b.counts = r.counts || b.counts; }
            renderBatches();
            toast(b.disabled ? 'عادت الدفعة إلى القائمة، وهي موقوفة كما كانت قبل حذفها.' : 'عادت الدفعة، وأكوادها غير المستعملة صالحة من جديد.', 'success');
            if (typeof window.logActivity === 'function') {
                window.logActivity({
                    action: 'admin_company_codes_restore', category: 'admin', severity: 'warning',
                    title: 'استرجاع دفعة أكواد: ' + batchName(b), details: { batchId: id }
                });
            }
        } catch (e) {
            console.error(e);
            toast(errText(e), 'error');
            btn.disabled = false;
            btn.innerHTML = old;
        }
    }

    async function downloadBatch(id, report, btn) {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        try {
            const r = await call('adminCompanyCodes', { action: 'batchCodes', batchId: id }, 120000);
            const b = r.batch || {};
            const rows = r.rows || [];
            const partner = (b.partners || [])[0] || '';
            const server = (b.servers || [])[0] || '';
            const base = b.source === 'imported' && b.fileName ? String(b.fileName).replace(/\.xlsx$/i, '')
                : 'اكواد سيرفر ' + serverShortName(server) + ' - ' + companyLabel(partner) + ' - ' + ymd(b.createdAt ? new Date(b.createdAt) : null);
            if (!report) {
                saveBlob(companyFileBlob(rows), base + '.xlsx');
            } else {
                const st = { new: 'صالح', used: 'مستعمل', disabled: 'موقوف' };
                const body = rows.map(x => [x.code, companyLabel(x.partner), settings.servers[x.server] ? settings.servers[x.server].label : x.server,
                    DURATIONS[x.duration] ? DURATIONS[x.duration].label : x.duration, (b.disabled && x.status === 'new') ? 'موقوف (الدفعة)' : (st[x.status] || x.status),
                    x.usedAt ? dateTime(x.usedAt) : '', x.usedByName || '', x.customer || '']);
                saveBlob(xlsxBlob('تقرير', ['الكود', 'الشركة', 'السيرفر', 'المدة', 'الحالة', 'تاريخ الاستعمال', 'المندوب', 'الزبون'], body, [26, 12, 16, 10, 14, 20, 14, 22], true),
                    'تقرير ' + base + '.xlsx');
            }
        } catch (e) {
            console.error(e);
            toast(errText(e), 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = old;
        }
    }

    async function toggleBatch(id, btn) {
        const b = admin.batches.find(x => x.id === id);
        if (!b) return;
        const disable = !b.disabled;
        if (!await ask('الدفعة: ' + batchName(b) + '\n' + (disable
            ? 'تتوقف أكوادها غير المستعملة (' + batchLeft(b) + ')، وتظهر للمندوب «موقوفة»، وتبقى الدفعة في القائمة.'
            : 'تعود أكوادها غير المستعملة (' + batchLeft(b) + ') صالحة للاستعمال.'),
        { title: disable ? 'إيقاف هذه الدفعة؟' : 'تشغيل هذه الدفعة من جديد؟', okText: disable ? 'إيقاف الدفعة' : 'تشغيل الدفعة' })) return;
        btn.disabled = true;
        try {
            await call('adminCompanyCodes', { action: 'setStatus', batchId: id, disabled: disable });
            b.disabled = disable;
            fillBatchRows();
            if (typeof window.logActivity === 'function') {
                window.logActivity({
                    action: disable ? 'admin_company_codes_disable' : 'admin_company_codes_enable', category: 'admin', severity: 'warning',
                    title: (disable ? 'إيقاف' : 'تشغيل') + ' دفعة أكواد: ' + (b.partners || []).map(companyLabel).join('، '),
                    details: { batchId: id }
                });
            }
        } catch (e) {
            toast(errText(e), 'error');
            btn.disabled = false;
        }
    }

    // ---------------------------------------------------------------- بحث

    function renderFind() {
        const p = panel('find');
        if (p.dataset.ready) return;
        p.dataset.ready = '1';
        p.innerHTML = `
            <div class="cc-row" style="max-width:620px">
                <input class="cc-input cc-code-input" id="ccFindInput" placeholder="الكود كاملاً، مثال: ASUMX0892713229123m" autocomplete="off">
                <button type="button" class="cc-btn" id="ccFindBtn"><i class="fas fa-search"></i> بحث</button>
            </div>
            <div id="ccFindResult"></div>`;
        const go = () => doFind();
        p.querySelector('#ccFindBtn').addEventListener('click', go);
        p.querySelector('#ccFindInput').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    }

    async function doFind() {
        const p = panel('find');
        const code = p.querySelector('#ccFindInput').value;
        const out = p.querySelector('#ccFindResult');
        if (!normalizeCode(code)) { out.innerHTML = '<div class="cc-result bad">❌ اكتب الكود كاملاً</div>'; return; }
        out.innerHTML = '<div class="cc-note"><i class="fas fa-spinner fa-spin"></i></div>';
        try {
            const r = await call('adminCompanyCodes', { action: 'lookup', code });
            if (!r.found) { out.innerHTML = '<div class="cc-result bad"><h4>❌ الكود غير موجود في المنظومة</h4></div>'; return; }
            const i = r.info;
            let extra = '';
            if (i.releases && i.releases.length) {
                extra = '<div class="cc-sub" style="margin-top:8px">عاد صالحاً بعد حذف مبيعة: ' +
                    i.releases.map(x => esc(dateTime(x.at)) + ' (' + esc(x.byName) + (x.customer ? ' — ' + esc(x.customer) : '') + ')').join('، ') + '</div>';
            }
            if (i.batchDeleted) {
                extra += '<div class="cc-sub" style="margin-top:8px">دفعة هذا الكود محذوفة' + (i.status === 'used' ? '.' : ': لإعادته صالحاً افتح «الدفعات» ثم «المحذوفة» واسترجع دفعته.') + '</div>';
            }
            const btn = (i.status === 'used' || i.batchDeleted) ? '' : (i.status === 'disabled'
                ? `<button type="button" class="cc-btn green small" id="ccFindTog" data-dis="0"><i class="fas fa-play"></i> تشغيل الكود</button>`
                : `<button type="button" class="cc-btn red small" id="ccFindTog" data-dis="1"><i class="fas fa-ban"></i> إيقاف الكود</button>`);
            out.innerHTML = resultCard(i, true) + extra + (btn ? '<div style="margin-top:10px">' + btn + '</div>' : '');
            const t = out.querySelector('#ccFindTog');
            if (t) t.addEventListener('click', async () => {
                t.disabled = true;
                try {
                    await call('adminCompanyCodes', { action: 'setStatus', code, disabled: t.dataset.dis === '1' });
                    doFind();
                } catch (e) { toast(errText(e), 'error'); t.disabled = false; }
            });
        } catch (e) {
            out.innerHTML = '<div class="cc-result bad">' + esc(errText(e)) + '</div>';
        }
    }

    function resultCard(i, forAdmin) {
        const head = {
            new: ['ok', '✅ الكود صحيح ولم يُستعمل'],
            used: ['used', '⚠️ الكود مستعمل من قبل'],
            disabled: ['off', '⛔ الكود موقوف من المدير']
        }[i.status] || ['bad', '❌'];
        let kv = `<span>الكود</span><span class="cc-code">${esc(i.code)}</span>
            <span>الشركة</span><span>${esc(i.companyLabel)}</span>
            <span>السيرفر</span><span>${esc(i.serverLabel)}</span>
            <span>المدة</span><span>${esc(i.durationLabel)}</span>`;
        if (i.price) kv += `<span>السعر</span><span>${esc(i.price)} د.ل</span>`;
        if (i.status === 'used') {
            kv += `<span>تاريخ الاستعمال</span><span>${esc(dateTime(i.usedAt))}</span>
                <span>المندوب</span><span>${esc(i.usedByName)}</span>
                <span>الزبون</span><span>${esc(i.customer)}</span>`;
        }
        if (forAdmin && i.batchFile) kv += `<span>من ملف</span><span>${esc(i.batchFile)}</span>`;
        if (!i.method && i.status === 'new') kv += `<span>تنبيه</span><span style="color:#f87171">رمز الشركة (${esc(i.partner)}) غير موجود في إعدادات الأكواد</span>`;
        return `<div class="cc-result ${head[0]}"><h4>${head[1]}</h4><div class="cc-kv">${kv}</div></div>`;
    }

    // ---------------------------------------------------------------- الإعدادات

    function renderSettings() {
        const p = panel('set');
        const vipFrom = tsMs(settings.vipFrom);
        const prodOpts = (sel, cat) => '<option value="">— بدون ربط —</option>' + admin.products
            .filter(x => !cat || !x.category || x.category === cat || x.name === sel)
            .map(x => `<option value="${esc(x.name)}"${x.name === sel ? ' selected' : ''}>${esc(x.name)}</option>`).join('') +
            (sel && !admin.products.some(x => x.name === sel) ? `<option value="${esc(sel)}" selected>${esc(sel)}</option>` : '');
        const methodOpts = sel => COMPANY_METHODS.map(m => `<option value="${esc(m)}"${m === sel ? ' selected' : ''}>${esc(m)}</option>`).join('');
        const compRows = companyKeys().map(k => {
            const c = settings.companies[k];
            return `<tr data-comp>
                <td><input class="cc-input cc-code-input" data-k="code" value="${esc(k)}" maxlength="6" style="width:80px"></td>
                <td><input class="cc-input" data-k="label" value="${esc(c.label)}"></td>
                <td><select class="cc-input" data-k="method">${methodOpts(c.method)}</select></td>
                <td><button type="button" class="cc-btn gray small" data-del>حذف</button></td></tr>`;
        }).join('');
        const srvRows = serverKeys().map(k => {
            const s = settings.servers[k];
            const pr = s.prices || {};
            return `<tr data-srv>
                <td><input class="cc-input cc-code-input" data-k="code" value="${esc(k)}" maxlength="8" style="width:80px"></td>
                <td><input class="cc-input" data-k="label" value="${esc(s.label)}"></td>
                <td><select class="cc-input" data-k="category"><option value="iptv"${s.category !== 'vip' ? ' selected' : ''}>IPTV</option><option value="vip"${s.category === 'vip' ? ' selected' : ''}>VIP</option></select></td>
                <td><select class="cc-input" data-k="product">${prodOpts(s.product, s.category)}</select></td>
                ${DURATION_ORDER.map(d => `<td><input class="cc-input" type="number" min="0" step="0.25" data-price="${d}" value="${pr[d] !== undefined && pr[d] !== null ? esc(pr[d]) : ''}" style="width:80px"></td>`).join('')}
                <td><button type="button" class="cc-btn gray small" data-del>حذف</button></td></tr>`;
        }).join('');
        p.innerHTML = `
            <div class="cc-grid">
                <div class="cc-field"><label>علامة شركتك في أول كل كود</label><input class="cc-input cc-code-input" id="ccSetBrand" value="${esc(settings.brand)}" maxlength="4"></div>
                <div class="cc-field"><label>نسبة الشركة في اشتراكات VIP (%)</label><input class="cc-input" type="number" min="0" max="100" step="0.5" id="ccSetVip" value="${esc(settings.vipCompanyPct)}"></div>
            </div>
            <p class="cc-note">* تُحسب نسبة VIP على مبيعات VIP بطرق دفع الشركات من تاريخ: <b>${esc(vipFrom ? dateTime(vipFrom) : '—')}</b> وما بعده فقط. وتُعدَّل نسب IPTV لكل شركة من زر «تعديل» في صندوق الشركة أعلاه.</p>
            <h4 style="margin:18px 0 6px;color:var(--text-primary)">الشركات</h4>
            <div class="cc-table-wrap"><table class="cc-table"><thead><tr><th>الرمز</th><th>الاسم</th><th>طريقة الدفع (صندوق الشركة)</th><th></th></tr></thead>
                <tbody id="ccSetComps">${compRows}</tbody></table></div>
            <button type="button" class="cc-btn gray small" id="ccAddComp" style="margin-top:8px"><i class="fas fa-plus"></i> إضافة شركة</button>
            <h4 style="margin:18px 0 6px;color:var(--text-primary)">السيرفرات والأسعار (د.ل)</h4>
            <div class="cc-table-wrap"><table class="cc-table"><thead><tr><th>الرمز</th><th>الاسم</th><th>النوع</th><th>المنتج في المنظومة</th><th>شهر</th><th>3 أشهر</th><th>6 أشهر</th><th>سنة</th><th></th></tr></thead>
                <tbody id="ccSetSrvs">${srvRows}</tbody></table></div>
            <button type="button" class="cc-btn gray small" id="ccAddSrv" style="margin-top:8px"><i class="fas fa-plus"></i> إضافة سيرفر</button>
            <p class="cc-note">* «المنتج في المنظومة» هو المنتج الذي يُسجَّل في المبيعة عندما يستعمل المندوب الكود (لحساب العمولة والتقارير). ويُكتب السعر للمندوب تلقائياً، ويستطيع تعديله.</p>
            <div style="margin-top:14px"><button type="button" class="cc-btn green" id="ccSetSave"><i class="fas fa-save"></i> حفظ الإعدادات</button></div>`;
        const bindDel = () => p.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => b.closest('tr').remove(); });
        bindDel();
        p.querySelector('#ccAddComp').addEventListener('click', () => {
            p.querySelector('#ccSetComps').insertAdjacentHTML('beforeend', `<tr data-comp>
                <td><input class="cc-input cc-code-input" data-k="code" maxlength="6" style="width:80px"></td>
                <td><input class="cc-input" data-k="label"></td>
                <td><select class="cc-input" data-k="method">${methodOpts('')}</select></td>
                <td><button type="button" class="cc-btn gray small" data-del>حذف</button></td></tr>`);
            bindDel();
        });
        p.querySelector('#ccAddSrv').addEventListener('click', () => {
            p.querySelector('#ccSetSrvs').insertAdjacentHTML('beforeend', `<tr data-srv>
                <td><input class="cc-input cc-code-input" data-k="code" maxlength="8" style="width:80px"></td>
                <td><input class="cc-input" data-k="label"></td>
                <td><select class="cc-input" data-k="category"><option value="iptv">IPTV</option><option value="vip">VIP</option></select></td>
                <td><select class="cc-input" data-k="product">${prodOpts('', '')}</select></td>
                ${DURATION_ORDER.map(d => `<td><input class="cc-input" type="number" min="0" step="0.25" data-price="${d}" style="width:80px"></td>`).join('')}
                <td><button type="button" class="cc-btn gray small" data-del>حذف</button></td></tr>`);
            bindDel();
        });
        p.querySelector('#ccSetSave').addEventListener('click', saveSettings);
    }

    async function saveSettings() {
        const p = panel('set');
        const brand = String(p.querySelector('#ccSetBrand').value || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{1,4}$/.test(brand)) { toast('العلامة: حروف إنجليزية أو أرقام (حتى 4)', 'error'); return; }
        const vip = Number(p.querySelector('#ccSetVip').value);
        if (!(vip >= 0 && vip <= 100)) { toast('نسبة VIP بين 0 و 100', 'error'); return; }
        const companies = {};
        let err = '';
        p.querySelectorAll('[data-comp]').forEach(tr => {
            const code = String(tr.querySelector('[data-k="code"]').value || '').trim().toUpperCase();
            const label = String(tr.querySelector('[data-k="label"]').value || '').trim().slice(0, 40);
            const method = tr.querySelector('[data-k="method"]').value;
            if (!code && !label) return;
            if (!/^[A-Z0-9]{1,6}$/.test(code)) err = 'رمز الشركة: حروف إنجليزية أو أرقام (حتى 6)';
            else if (companies[code]) err = 'رمز الشركة ' + code + ' مكرر';
            else companies[code] = { label: label || code, method };
        });
        const servers = {};
        p.querySelectorAll('[data-srv]').forEach(tr => {
            const code = String(tr.querySelector('[data-k="code"]').value || '').trim().toUpperCase();
            const label = String(tr.querySelector('[data-k="label"]').value || '').trim().slice(0, 40);
            if (!code && !label) return;
            if (!/^[A-Z0-9]{1,8}$/.test(code)) { err = 'رمز السيرفر: حروف إنجليزية أو أرقام (حتى 8)'; return; }
            if (servers[code]) { err = 'رمز السيرفر ' + code + ' مكرر'; return; }
            const prices = {};
            tr.querySelectorAll('[data-price]').forEach(inp => {
                const v = parseFloat(inp.value);
                if (v > 0) prices[inp.dataset.price] = v;
            });
            servers[code] = {
                label: label || code,
                category: tr.querySelector('[data-k="category"]').value === 'vip' ? 'vip' : 'iptv',
                product: tr.querySelector('[data-k="product"]').value || '',
                prices
            };
        });
        if (err) { toast(err, 'error'); return; }
        if (!Object.keys(companies).length || !Object.keys(servers).length) { toast('يجب وجود شركة واحدة وسيرفر واحد على الأقل', 'error'); return; }
        const btn = p.querySelector('#ccSetSave');
        btn.disabled = true;
        try {
            // update يستبدل الخرائط كاملة (الشركة أو السيرفر المحذوف يختفي فعلاً)، ويُبقي تاريخ بداية VIP
            await settingsRef().update({
                brand, vipCompanyPct: vip, companies, servers,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            settings = mergedSettings((await settingsRef().get()).data());
            if (typeof window.logActivity === 'function') {
                window.logActivity({
                    action: 'admin_company_codes_settings', category: 'admin', severity: 'warning',
                    title: 'تعديل إعدادات أكواد الشركات', details: { brand, vipCompanyPct: vip, companies: Object.keys(companies).join(','), servers: Object.keys(servers).join(',') }
                });
            }
            toast('تم حفظ الإعدادات', 'success');
            renderSettings();
        } catch (e) {
            console.error(e);
            toast('فشل الحفظ: ' + (e.message || ''), 'error');
        } finally {
            btn.disabled = false;
        }
    }

    async function initAdmin(root) {
        admin.root = root;
        root.innerHTML = '<div class="cc-note"><i class="fas fa-spinner fa-spin"></i> جاري تحميل أكواد الشركات...</div>';
        try {
            await adminLoadSettings();
            adminShell();
            renderGen();
        } catch (e) {
            console.error('company codes admin:', e);
            root.innerHTML = '<h3 class="history-search-title"><i class="fas fa-key"></i> أكواد الشركات</h3><div class="cc-result bad">تعذّر التحميل: ' + esc(e.message || '') + '</div>';
        }
    }

    // ================================================================ صفحة المناديب

    const staff = {
        root: null,
        checked: null,   // آخر نتيجة تحقق صالحة
        pending: null    // { info, customer } بعد "استعمال الكود"
    };

    function el(id) { return document.getElementById(id); }

    function staffWatchSettings() {
        try {
            db.collection('company_code_settings').doc('main').onSnapshot(s => {
                settingsExists = s.exists;
                settings = mergedSettings(s.exists ? s.data() : null);
            }, () => { });
        } catch (e) { }
    }

    function renderStaff() {
        staff.root.innerHTML = `
            <div class="cc-staff-box">
                <div class="cc-staff-head" id="ccStaffHead"><span><i class="fas fa-key"></i> بيع بكود الشركة</span><i class="fas fa-chevron-down" id="ccStaffChev"></i></div>
                <div class="cc-staff-body" id="ccStaffBody" style="display:none">
                    <div class="cc-row">
                        <input class="cc-input cc-code-input" id="ccStaffCode" placeholder="الصق الكود الذي أرسله الزبون" autocomplete="off" spellcheck="false">
                        <button type="button" class="cc-btn" id="ccStaffCheck"><i class="fas fa-check-circle"></i> تحقق</button>
                    </div>
                    <div id="ccStaffResult"></div>
                </div>
            </div>
            <div id="ccStaffLock"></div>`;
        el('ccStaffHead').addEventListener('click', () => {
            const b = el('ccStaffBody');
            const open = b.style.display === 'none';
            b.style.display = open ? '' : 'none';
            el('ccStaffChev').className = open ? 'fas fa-chevron-up' : 'fas fa-chevron-down';
            if (open) el('ccStaffCode').focus();
        });
        el('ccStaffCheck').addEventListener('click', staffCheck);
        el('ccStaffCode').addEventListener('keydown', e => { if (e.key === 'Enter') staffCheck(); });
        // لصق الكود = تحقق فوري
        el('ccStaffCode').addEventListener('paste', () => setTimeout(() => { if (normalizeCode(el('ccStaffCode').value)) staffCheck(); }, 50));
    }

    async function staffCheck() {
        const code = el('ccStaffCode').value;
        const out = el('ccStaffResult');
        staff.checked = null;
        if (!normalizeCode(code)) { out.innerHTML = '<div class="cc-result bad"><h4>❌ اكتب الكود كاملاً كما وصلك</h4></div>'; return; }
        const btn = el('ccStaffCheck');
        btn.disabled = true;
        out.innerHTML = '<div class="cc-note"><i class="fas fa-spinner fa-spin"></i> جاري التحقق...</div>';
        try {
            const r = await call('checkCompanyCode', { code });
            if (!r.found) {
                out.innerHTML = '<div class="cc-result bad"><h4>❌ الكود غير موجود في المنظومة</h4><div class="cc-sub">تأكد من أنه مكتوب كاملاً وبشكل صحيح. إن كنت متأكداً منه فتواصل مع المدير، فقد يكون مزوّراً.</div></div>';
                return;
            }
            const i = r.info;
            let html = resultCard(i, false);
            if (i.status === 'new' && i.method) {
                staff.checked = i;
                html += `<div style="margin-top:10px">
                    <label class="cc-sub" for="ccStaffCustomer">اسم الزبون أو رقمه (يُسجَّل مع الكود)</label>
                    <div class="cc-row" style="margin-top:6px">
                        <input class="cc-input" id="ccStaffCustomer" maxlength="60" autocomplete="off" placeholder="مثال: محمد — 091xxxxxxx">
                        <button type="button" class="cc-btn green" id="ccStaffUse"><i class="fas fa-arrow-down"></i> استعمال الكود</button>
                    </div></div>`;
            }
            out.innerHTML = html;
            const use = el('ccStaffUse');
            if (use) {
                use.addEventListener('click', staffUse);
                el('ccStaffCustomer').addEventListener('keydown', e => { if (e.key === 'Enter') staffUse(); });
                el('ccStaffCustomer').focus();
            }
        } catch (e) {
            out.innerHTML = '<div class="cc-result bad">' + esc(errText(e)) + '</div>';
        } finally {
            btn.disabled = false;
        }
    }

    function setSelect(sel, value, label) {
        if (!sel) return;
        if (!Array.from(sel.options).some(o => o.value === value)) {
            const o = document.createElement('option');
            o.value = value;
            o.textContent = label || value;
            sel.appendChild(o);
        }
        sel.value = value;
    }

    const LOCK_IDS = ['saleProductCategory', 'saleProductItem', 'saleDuration', 'saleMethod'];

    function staffUse() {
        const i = staff.checked;
        if (!i) return;
        if (staff.busy) { toast('انتظر حتى يكتمل تسجيل المبيعة الحالية', 'error'); return; }
        if (window.MizoOrder && (window.MizoOrder.pending || window.MizoOrder.busy)) { toast('النموذج مربوط برقم طلب من الموقع. ألغِ الربط قبل استعمال كود شركة', 'error'); return; }
        const customer = String(el('ccStaffCustomer').value || '').trim();
        if (customer.length < 2) { toast('اكتب اسم الزبون أو رقمه', 'error'); el('ccStaffCustomer').focus(); return; }
        // كود قبله معلّق: يتلغى أولاً، حتى ما ينتقلش سعره أو قفله للكود الجديد
        if (staff.pending) clearPending();
        const codePrice = (i.price !== undefined && i.price !== null && i.price !== '') ? i.price : '';

        const cat = el('saleProductCategory');
        setSelect(cat, i.category, i.category === 'vip' ? 'باقات VIP' : 'اشتراكات IPTV');
        cat.dispatchEvent(new Event('change'));
        const item = el('saleProductItem');
        setSelect(item, i.product);
        item.dispatchEvent(new Event('change'));
        const itemWrap = el('saleProductItemContainer');
        if (itemWrap) itemWrap.classList.remove('hidden-group');
        setSelect(el('saleDuration'), i.saleDuration);
        // المدة انحطت بالكود بدون حدث change: نحدّثوا النقاط بيدنا
        if (typeof window.updateSalePoints === 'function') window.updateSalePoints();
        const method = el('saleMethod');
        setSelect(method, i.method);
        method.dispatchEvent(new Event('change'));
        const price = el('salePrice');
        if (price) { price.value = codePrice; price.dataset.typed = ''; price.dataset.codePrice = String(codePrice); }

        LOCK_IDS.forEach(id => { const s = el(id); if (s) { s.disabled = true; s.classList.add('cc-locked'); } });
        staff.pending = { info: i, customer, reqId: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) };
        el('ccStaffLock').innerHTML = `<div class="cc-lock"><span>🔑 مبيعة بكود: <b class="cc-code">${esc(i.code)}</b><br>
            ${esc(i.companyLabel)} — ${esc(i.serverLabel)} — ${esc(i.durationLabel)} — الزبون: ${esc(customer)}<br>
            <span class="cc-sub">تأكد من السعر (تُكتب النقاط تلقائياً، ويغيّرها زر «تعديل»)، ثم اضغط «تسجيل المبيعة»، وعندها يصبح الكود مستعملاً.</span></span>
            <button type="button" class="cc-btn gray small" id="ccStaffCancel">إلغاء</button></div>`;
        el('ccStaffCancel').addEventListener('click', () => { if (clearPending()) toast('تم إلغاء البيع بالكود', 'info'); });
        // السعر من الكود: الخانة مقفلة على سعر الكود، وزر «تعديل» يفتحها (staff.js updateSalePrice)
        if (typeof window.updateSalePrice === 'function') window.updateSalePrice();
        el('ccStaffBody').style.display = 'none';
        el('ccStaffChev').className = 'fas fa-chevron-down';
        el('ccStaffResult').innerHTML = '';
        el('ccStaffCode').value = '';
        staff.checked = null;
        // النقاط مكتوبة وحدها: المندوب يكتب السعر. لو الباقة بلا نقاط محددة نوقفوا عند خانة النقاط
        const pts = el('salePoints');
        const next = (pts && !pts.readOnly && !pts.value) ? pts : price;
        if (next) next.focus();
    }

    function clearPending(force) {
        if (!staff.pending) return false;
        if (staff.busy && !force) { toast('انتظر حتى يكتمل تسجيل المبيعة الحالية', 'error'); return false; }
        staff.pending = null;
        // سعر الكود ما يبقاش: يرجع سعر الموقع، أو الخانة تتفضى لو ما فيش سعر واضح
        const priceEl = el('salePrice');
        if (priceEl) { priceEl.dataset.typed = ''; priceEl.dataset.codePrice = ''; }
        LOCK_IDS.forEach(id => { const s = el(id); if (s) { s.disabled = false; s.classList.remove('cc-locked'); } });
        const lock = el('ccStaffLock');
        if (lock) lock.innerHTML = '';
        if (typeof window.updateSalePrice === 'function') window.updateSalePrice();
        return true;
    }

    /** تسجيل المبيعة وحرق الكود معاً (من السيرفر). */
    async function redeem(fields) {
        const p = staff.pending;
        if (!p) throw new Error('لا يوجد كود');
        try {
            const r = await call('redeemCompanyCode', {
                code: p.info.code, customer: p.customer, reqId: p.reqId,
                price: fields.price, commission: fields.commission, points: fields.points,
                // السيرفر يخصم المخزن مع المبيعة في عملية وحدة (الجهاز لا يخصم بعدها)
                deductInventory: !!fields.inventoryItem, inventoryItem: fields.inventoryItem || ''
            });
            return r;
        } catch (e) {
            const msg = errText(e);
            // الكود استُعمل أو أُوقف في الأثناء: لا فائدة من بقاء النموذج مقفلاً عليه
            if (/مستعمل|موقوف|غير موجود/.test(msg)) { clearPending(true); throw new Error(msg); }
            // انقطاع اتصال: ربما سُجّلت المبيعة فعلاً — إعادة الضغط آمنة (نفس رقم الطلب يرجع نفس المبيعة)
            if (/تعذّر الاتصال|deadline|unavailable|network/i.test(msg + ' ' + (e && e.code || ''))) {
                throw new Error('انقطع الاتصال. اضغط «تسجيل المبيعة» مرة أخرى، ولن يُحسب الكود مرتين.');
            }
            throw new Error(msg);
        }
    }

    /** نسبة VIP الثابتة لمبيعات الشركات العادية (بدون كود) من تاريخ التشغيل. */
    function vipShare(method, category, price) {
        if (!settings || !settings.vipFrom || category !== 'vip') return null;
        if (COMPANY_METHODS.indexOf(method) === -1 && !Object.keys(settings.companies).some(k => settings.companies[k].method === method)) return null;
        const from = tsMs(settings.vipFrom);
        if (!from || Date.now() < from) return null;
        const pct = Math.min(100, Math.max(0, Number(settings.vipCompanyPct) || 0));
        const p = Number(price) || 0;
        const companyShare = Math.round(p * pct) / 100;
        return { companyShare, almezoShare: Math.round((p - companyShare) * 100) / 100, shareFixed: true, fixedCompanyPct: pct };
    }

    function initStaff(root) {
        staff.root = root;
        settings = mergedSettings(null);
        renderStaff();
        staffWatchSettings();
    }

    // ================================================================ التشغيل

    window.MizoCodes = {
        get pending() { return staff.pending; },
        redeem,
        clear: (force) => clearPending(force),
        // أثناء تسجيل مبيعة: ممنوع تبديل الكود أو إلغاؤه (بيانات المبيعة اتقرت من الكود الحالي)
        setBusy: (on) => { staff.busy = !!on; },
        vipShare,
        _xlsx: { xlsxBlob, xlsxRows, companyFileBlob, rowsFromSheet, zipRead }
    };

    function boot() {
        injectStyles();
        const a = document.getElementById('ccAdmin');
        const s = document.getElementById('ccStaff');
        const start = () => {
            if (a && !a.dataset.ccInit) { a.dataset.ccInit = '1'; initAdmin(a); }
            if (s && !s.dataset.ccInit) { s.dataset.ccInit = '1'; initStaff(s); }
        };
        if (!a && !s) return;
        // ننتظر جلسة الدخول (المدير/المندوب) قبل أي قراءة
        if (window.auth && typeof auth.onAuthStateChanged === 'function') {
            auth.onAuthStateChanged(u => { if (u) start(); });
        } else if (window.firebase && firebase.auth) {
            firebase.auth().onAuthStateChanged(u => { if (u) start(); });
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
