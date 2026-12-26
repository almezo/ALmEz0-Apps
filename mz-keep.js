/**
 * نسخة مؤمَّنة من ذاكرة الصفحة (localStorage) داخل تخزين البرنامج نفسه. للبرامج المثبتة فقط (أندرويد والكمبيوتر).
 *
 * لماذا: المتصفح داخل البرنامج يكتب localStorage في ملف سجلّ متتابع بلا تأكيد وصوله للقرص. انقطاع الكهرباء أو نزع
 * الشاشة من المأخذ يترك في الملف فراغاً من الأصفار، ومن بعدها يُكتب كل جديد خلف الفراغ ولا يُقرأ أبداً: يعمل كل شيء
 * حتى يُغلق البرنامج، ثم ينسى الدخول والحسابات في كل تشغيل (ثبت بالقراءة المباشرة للملف، 2026-12-26). وكان العميل
 * يرى حسابه «يطلع» ويُطلب منه الدخول من جديد كل مرة.
 *
 * كيف: كل حفظ يحمل رقماً متزايداً يُكتب في الملفين، وما يتغيّر بعده يُسجَّل اسمه وبصمة قيمته قبل تغييره. عند الفتح نعيد
 * من النسخة كل ما اختلف عنها، إلا ما سُجّل أنه تغيّر بعدها وبصمته مطابقة: غير ذلك نسيان لا تغيير (الفراغ قد يبتلع
 * الدخول ويترك ما كُتب بعده). والنسخة قد تتأخر حفظاً واحداً إن انقطعت الكهرباء أثناء كتابتها، فيبقى سجلّ الحفظ
 * السابق أيضاً.
 *
 * يُحمَّل أول الصفحة قبل أي ملف يقرأ localStorage. ES5: متصفح الشاشات القديمة.
 */
(function () {
    'use strict';
    if (window.MizoKeep) return;
    var api = null, store = null;
    try {
        // صفحات البرنامج المحلية فقط، لا موقع مفتوح داخل نافذته
        if (location.protocol !== 'file:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
        var android = window.AndroidNativeBridge;
        if (window.electronAPI && window.electronAPI.keep) api = window.electronAPI.keep;
        else if (android && typeof android.keepLoad === 'function') {
            api = { load: function () { return android.keepLoad(); }, save: function (t) { android.keepSave(t); } };
        }
        if (!api) return;
        store = window.localStorage;
        store.getItem('mz');
    } catch (e) { return; }

    var STAMP = 'mz_keep_stamp', NEWER = 'mz_keep_newer', OLDER = 'mz_keep_older', MAX_VALUE = 60000, MAX_ALL = 600000;
    // نسخ مؤقتة تُجلب من الإنترنت وحدها، ومفتاح جلسة Firebase نفسه (له نسخته: mz_auth_copy)
    var CACHE = /^(mz\.public\.|mz\.studio|firebase:|firestore|almezo_client_ip_data|almezo_last_broadcast|mz_keep_)/;
    // دخول أو حساب: يُحفظ فوراً. الباقي (مكان المشاهدة وغيره) كل دقيقة وعند الخروج
    var URGENT = /^(mz_auth_copy|mz_site_login|almezo_cached_user|almezo_auth_version|almezo_device_id|sp_(accounts|active_acc_id|last_used_acc_id|logged_out|host|user|pass|server_code|server_info)$)/;
    var proto = window.Storage.prototype, rawSet = proto.setItem, rawRemove = proto.removeItem, rawClear = proto.clear;
    var number = 0, sent = '', timer = null, due = 0, names = '', noted = {};

    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
    function stamp() { return parseInt(store.getItem(STAMP), 10) || 0; }

    /** المهم أولاً، حتى لا يخرجه سقف الحجم. left = أسماء ما لم يُحفظ لكبره: لا يُحذف عند الإعادة. */
    function pack() {
        var d = {}, left = [], keys = [], size = 0, i, k, v;
        for (i = 0; i < store.length; i++) { k = store.key(i); if (!CACHE.test(k)) keys.push(k); }
        keys.sort(function (a, b) { return (URGENT.test(b) - URGENT.test(a)) || (a < b ? -1 : 1); });
        for (i = 0; i < keys.length; i++) {
            k = keys[i];
            v = store.getItem(k);
            if (v === null) continue;
            if (v.length > MAX_VALUE || size + v.length > MAX_ALL) { left.push(k); continue; }
            size += k.length + v.length;
            d[k] = v;
        }
        return { d: d, left: left };
    }

    function flush() {
        if (timer) clearTimeout(timer);
        timer = null;
        due = 0;
        try {
            var body = JSON.stringify(pack()).slice(1);
            if (body === sent) return;
            number++;
            api.save('{"n":' + number + ',' + body);
            // تغيير بلا اسم (صفحة لم يُحمَّل فيها هذا الملف): لا نعرف ما هو
            rawSet.call(store, OLDER, (number - 1) + (names || '\n*'));
            rawSet.call(store, STAMP, String(number));
            if (names) rawRemove.call(store, NEWER);
            sent = body;
            names = '';
            noted = {};
        } catch (e) { }
    }

    /** بصمة قيمة، و«-» لما حُذف. */
    function mark(v) {
        if (v === null) return '-';
        var h = 7, i = v.length > MAX_VALUE ? v.length : 0;
        for (; i < v.length; i++) h = (h * 31 + v.charCodeAt(i)) | 0;
        return v.length.toString(36) + '.' + (h >>> 0).toString(36);
    }

    /** قبل التغيير: الاسم وبصمة القيمة الجديدة بجوار رقم آخر حفظ. */
    function note(k, v) {
        if (CACHE.test(k) || names === '\n*') return;
        noted[k] = mark(v);
        var all = Object.keys(noted), i;
        for (names = '', i = 0; i < all.length; i++) names += '\n' + noted[all[i]] + ' ' + all[i];
        if (all.length > 200) names = '\n*';
        try { rawSet.call(store, NEWER, number + names); } catch (e) { }
    }

    function changed(k) {
        if (CACHE.test(k)) return;
        var wait = URGENT.test(k) ? 700 : 60000, at = Date.now() + wait;
        if (timer && due <= at) return;
        if (timer) clearTimeout(timer);
        due = at;
        timer = setTimeout(flush, wait);
    }

    /** يعيد ما نسيته الصفحة. skip = أسماء لا تُلمس. */
    function restore(saved, skip) {
        var gone = [], done = 0, i, k;
        for (i = 0; i < store.length; i++) {
            k = store.key(i);
            if (!CACHE.test(k) && !has(skip, k) && !has(saved.d, k)) gone.push(k);
        }
        // حُذف بعد الخلل (خروج من حساب مثلاً) وعاد القديم مع النسيان
        for (i = 0; i < gone.length; i++, done++) rawRemove.call(store, gone[i]);
        for (k in saved.d) {
            if (has(saved.d, k) && !has(skip, k) && store.getItem(k) !== saved.d[k]) {
                try { rawSet.call(store, k, saved.d[k]); done++; } catch (e) { }
            }
        }
        rawSet.call(store, STAMP, String(number));
        return done;
    }

    /** ما سُجّل أنه تغيّر بعد الحفظ رقم n. all = كل شيء، أو لا نعرف. */
    function changes(key) {
        var m = /^(\d+)\n([\s\S]+)$/.exec(store.getItem(key) || '');
        return m ? { n: Number(m[1]), all: m[2] === '*', list: m[2].split('\n') } : { n: -1, all: false, list: [] };
    }

    function open() {
        var raw = api.load() || '', saved = JSON.parse(raw || 'null'), newer = changes(NEWER), older = changes(OLDER);
        var mine = Math.max(stamp(), newer.n, older.n + 1), skip = {}, seen = {}, i;
        function follow(c) {
            for (var j = 0; j < c.list.length; j++) {
                var at = c.list[j].indexOf(' '), was = c.list[j].slice(0, at), k = c.list[j].slice(at + 1);
                if (at < 1 || has(seen, k)) continue;
                seen[k] = 1;
                if (was === '-') rawRemove.call(store, k);
                if (was === '-' || mark(store.getItem(k)) === was) skip[k] = 1;
            }
        }
        number = mine;
        if (!saved || !(saved.n > 0) || !saved.d || typeof saved.d !== 'object') return 0;
        number = Math.max(saved.n, mine);
        // الصفحة أحدث من النسخة بأكثر من حفظ، أو بتغييرات لا نعرف أسماءها
        if (mine > saved.n && (mine > saved.n + 1 || older.n !== saved.n || older.all)) return 0;
        if (newer.n >= saved.n && newer.all) return 0;
        if (newer.n >= saved.n) follow(newer);
        if (older.n === saved.n) follow(older);
        for (i = 0; i < (saved.left || []).length; i++) skip[saved.left[i]] = 1;
        if (mine === saved.n) sent = raw.slice(raw.indexOf(',') + 1);
        return restore(saved, skip);
    }

    var restored = 0;
    try { restored = open(); } catch (e) { }

    proto.setItem = function (k, v) {
        var mine = this === store && arguments.length > 1 && store.getItem(k) !== String(v);
        if (mine) note(String(k), String(v));
        var r = rawSet.apply(this, arguments);
        if (mine) changed(String(k));
        return r;
    };
    proto.removeItem = function (k) {
        var mine = this === store && arguments.length > 0 && store.getItem(k) !== null;
        if (mine) note(String(k), null);
        var r = rawRemove.apply(this, arguments);
        if (mine) changed(String(k));
        return r;
    };
    proto.clear = function () {
        var r = rawClear.apply(this, arguments);
        if (this === store) flush(); // مسح كل شيء (رقم الحفظ معه): يصل النسخة في اللحظة نفسها وإلا عاد كله
        return r;
    };

    window.MizoKeep = { flush: flush, restored: restored };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });
    // أول تشغيل بعد التحديث، أو تغيير وصل من صفحة بلا هذا الملف
    setTimeout(flush, 5000);
})();
