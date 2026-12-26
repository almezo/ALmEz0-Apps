/**
 * واجهة تنزيل الأفلام والحلقات في برنامج الكمبيوتر (المحرك في electron/downloads.js).
 * لا تظهر في المتصفح ولا في أندرويد: أندرويد له مشغل أصلي بتنزيلاته، والمتصفح لا يحفظ ملفات.
 *
 * - زر "تنزيل" تحت "شاهد الآن" في صفحة الفيلم، ويعرض حالة التنزيل.
 * - دائرة حالة على كل حلقة، وزر "تنزيل الموسم".
 * - صندوق التنزيل: التقدّم والحجم والسرعة والوقت المتبقي ومكان الحفظ، مع الإيقاف والإلغاء.
 * - صفحة التنزيلات من زر في الشريط العلوي: المشاهدة بلا إنترنت، الحذف، فتح المجلد، تغيير المكان.
 * - playStream يشغّل الملف المنزّل بدل الرابط، ويوقف التنزيل قبل أي بث من السيرفر.
 */
(function () {
    'use strict';
    var api = window.electronAPI && window.electronAPI.downloads;
    var state = { items: [], dir: '', free: 0, playbackActive: false, currentId: null };
    var listeners = [];
    // لغة المشغل: النصوص المركّبة (أرقام وأسماء) تُكتب هنا بالإنجليزية، والثابتة يترجمها player-lang.js
    function isEn() { return !!(window.MizoLang && window.MizoLang.isEnglish && window.MizoLang.isEnglish()); }
    function L(ar, en) { return isEn() ? en : ar; }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
        });
    }

    function fmtBytes(b) {
        if (!b || b <= 0) return '0 MB';
        if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
        return (b / 1048576).toFixed(1) + ' MB';
    }
    function fmtSpeed(bps) {
        if (!bps || bps <= 0) return '—';
        return bps >= 1048576 ? (bps / 1048576).toFixed(1) + ' MB/s' : Math.round(bps / 1024) + ' KB/s';
    }
    function fmtEta(i) {
        if (!i.speed || !i.total) return '—';
        var s = Math.round((i.total - i.done) / i.speed);
        var H = L(' س ', 'h '), M = L(' د', 'm'), S = L(' ث', 's');
        if (s >= 3600) return Math.floor(s / 3600) + H + Math.floor((s % 3600) / 60) + M;
        if (s >= 60) return Math.floor(s / 60) + M + ' ' + (s % 60) + S;
        return s + S;
    }
    /** قيمة إنجليزية داخل نص عربي تبقى بترتيبها. */
    function ltr(s) { return '<bdi dir="ltr">' + esc(s) + '</bdi>'; }
    function pct(i) { return i.total > 0 ? Math.min(100, Math.floor(i.done * 100 / i.total)) : 0; }
    function isActive(i) { return i.state === 'queued' || i.state === 'running'; }

    function toast(ar, en, kind) { if (typeof window.showToast === 'function') window.showToast(L(ar, en), kind || 'info'); }
    function count(n, one, two, few, many) { return typeof window.mzArCount === 'function' ? window.mzArCount(n, one, two, few, many) : n + ' ' + few; }

    function find(id) {
        for (var n = 0; n < state.items.length; n++) if (state.items[n].id === id) return state.items[n];
        return null;
    }

    /** الحساب النشط (السيرفر + المستخدم): فيلم رقم 125 في سيرفر غير فيلم 125 في سيرفر آخر. */
    function accId() {
        try { return localStorage.getItem('sp_active_acc_id') || ''; } catch (e) { return ''; }
    }
    /** متى ينتهي اشتراك الحساب المفتوح بالملّي ثانية (0 = بلا انتهاء أو غير معروف). */
    function accExp() {
        var id = accId(), exp = 0;
        try {
            JSON.parse(localStorage.getItem('sp_accounts') || '[]').forEach(function (a) {
                if (a && a.id === id && a.userInfo) exp = Number(a.userInfo.exp_date);
            });
        } catch (e) { }
        return exp > 0 ? exp * 1000 : 0;
    }
    function scopedId(base) {
        var a = accId();
        return a ? base + '@' + a : base;
    }
    /** تنزيل هذا المحتوى في الحساب النشط، أو تنزيل قديم (قبل إضافة الحساب للمعرّف). */
    function findFor(base) {
        var i = find(scopedId(base));
        if (i) return i;
        var legacy = find(base);
        return legacy && !legacy.accountId ? legacy : null;
    }

    // ملف اكتمل وليس في مكانه: فلاش أو قرص خارجي غير موصول، أو نُقل الملف من المجلد
    var MISSING = 'الملف غير موجود في مكانه — أوصل القرص الذي حُفظ عليه';

    function statusText(i) {
        switch (i.state) {
            case 'running': return 'جاري التنزيل';
            case 'queued':
                if (state.playbackActive) return 'متوقف أثناء المشاهدة — يُستكمل بعد إغلاق المشغل';
                return i.error ? i.error : 'في قائمة الانتظار';
            case 'paused': return 'متوقف مؤقتاً';
            case 'done': return i.missing ? MISSING : 'تم التنزيل — جاهز للمشاهدة بدون إنترنت';
            case 'failed': return 'فشل: ' + (i.error || '');
            default: return '';
        }
    }

    function streamUrl(kind, id, ext) {
        return typeof window.mizoStreamUrl === 'function'
            ? window.mizoStreamUrl(kind === 'episode' ? 'series' : 'vod', id, ext) : '';
    }

    // ------------------------------------------------------------------ الحالة

    function apply(snap) {
        if (!snap) return;
        state = snap;
        listeners.forEach(function (fn) { try { fn(); } catch (e) { } });
    }

    function onChange(fn) { listeners.push(fn); }

    // ------------------------------------------------------------------ بطاقة التنزيل

    function statsHtml(i) {
        if (i.state === 'done') return L('الحجم: ', 'Size: ') + ltr(fmtBytes(i.total));
        var stats = ltr(fmtBytes(i.done)) + L(' من ', ' of ') + (i.total > 0 ? ltr(fmtBytes(i.total)) : '…');
        if (i.total > 0) stats += '  ' + ltr('(' + pct(i) + '%)');
        if (i.state === 'running') {
            stats += '<span class="mdl-sep">·</span>' + L('السرعة: ', 'Speed: ') + ltr(fmtSpeed(i.speed)) +
                '<span class="mdl-sep">·</span>' + L('المتبقي: ', 'Time left: ') + esc(fmtEta(i));
        }
        return stats;
    }

    /** ما يغيّر شكل البطاقة أو أزرارها. غيره أرقام تُكتب في مكانها. */
    function cardKey(i) {
        return [i.id, i.state, !!i.missing, i.posterUrl || i.poster, i.title, i.subtitle, isEn()].join('|');
    }

    /**
     * يرسم البطاقات، وإن لم يتغير إلا التقدّم يكتب الأرقام في مكانها: كانت البطاقات كلها تُبنى من جديد مرتين في
     * الثانية أثناء التنزيل، فتضيع ضغطة الفأرة على الزر وتومض الصور. التركيز يبقى على الزر نفسه.
     */
    function drawCards(host, list, empty) {
        var key = list.map(cardKey).join('\n');
        if (host._mdlKey === key && list.length) {
            var cards = host.querySelectorAll('.mdl-card');
            list.forEach(function (i, n) {
                var c = cards[n], bar = c.querySelector('.mdl-bar-fill'), st = c.querySelector('.mdl-status'), text = statusText(i);
                if (st._mdlText !== text) { st._mdlText = text; st.textContent = text; }
                if (bar) { bar.style.width = pct(i) + '%'; bar.classList.toggle('indeterminate', i.state === 'running' && !i.total); }
                c.querySelector('.mdl-stats').innerHTML = statsHtml(i);
            });
            return;
        }
        var at = document.activeElement, card = at && host.contains(at) ? at.closest('.mdl-card') : null;
        var id = card && card.getAttribute('data-id'), act = card && at.getAttribute('data-act');
        host._mdlKey = key;
        host.innerHTML = list.length ? list.map(cardHtml).join('') : empty || '';
        bindCard(host);
        if (!card) return;
        card = host.querySelector('.mdl-card[data-id="' + CSS.escape(id) + '"]') || host;
        var btn = card.querySelector('[data-act="' + act + '"]') || card.querySelector('[data-act]');
        if (btn) btn.focus();
    }

    function cardHtml(i) {
        var done = i.state === 'done';
        var poster = i.posterUrl || i.poster || 'photo/logo.ico';
        var colors = { done: i.missing ? '#f59e0b' : '#22c55e', failed: '#f87171', paused: '#f59e0b', running: '#38bdf8' };
        var primary = done
            ? '<button type="button" class="mdl-btn mdl-btn-play" data-act="play" title="مشاهدة"><i class="fas fa-play"></i></button>'
            : isActive(i)
                ? '<button type="button" class="mdl-btn" data-act="pause" title="إيقاف مؤقت"><i class="fas fa-pause"></i></button>'
                : '<button type="button" class="mdl-btn" data-act="resume" title="' + (i.state === 'failed' ? 'إعادة المحاولة' : 'استئناف') + '"><i class="fas ' + (i.state === 'failed' ? 'fa-rotate-right' : 'fa-download') + '"></i></button>';
        var extra = done
            ? '<button type="button" class="mdl-btn" data-act="show" title="إظهار في المجلد"><i class="fas fa-folder-open"></i></button>'
            : '';
        var secondary = '<button type="button" class="mdl-btn mdl-btn-danger" data-act="remove" title="' + (done ? 'حذف' : 'إلغاء التنزيل') + '"><i class="fas ' + (done ? 'fa-trash' : 'fa-xmark') + '"></i></button>';
        return '<div class="mdl-card" data-id="' + esc(i.id) + '">' +
            '<img class="mdl-poster" src="' + esc(poster) + '" onerror="this.src=\'photo/logo.ico\'" alt="">' +
            '<div class="mdl-info">' +
            '<div class="mdl-title">' + esc(i.title) + '</div>' +
            '<div class="mdl-sub">' + esc(i.subtitle || (i.kind === 'episode' ? 'حلقة' : 'فيلم')) + '</div>' +
            '<div class="mdl-status" style="color:' + (colors[i.state] || '#cbd5e1') + '">' + esc(statusText(i)) + '</div>' +
            (done ? '' : '<div class="mdl-bar"><div class="mdl-bar-fill' + (i.state === 'running' && !i.total ? ' indeterminate' : '') + '" style="width:' + pct(i) + '%"></div></div>') +
            '<div class="mdl-stats">' + statsHtml(i) + '</div>' +
            '</div>' +
            '<div class="mdl-actions">' + primary + extra + secondary + '</div>' +
            '</div>';
    }

    function bindCard(root) {
        root.querySelectorAll('.mdl-card [data-act]').forEach(function (b) {
            b.onclick = function (e) {
                e.stopPropagation();
                var id = b.closest('.mdl-card').getAttribute('data-id');
                var i = find(id);
                if (!i) return;
                var act = b.getAttribute('data-act');
                if (act === 'pause') api.pause(id).then(apply);
                else if (act === 'resume') api.resume(id).then(apply);
                else if (act === 'play') playLocal(i);
                else if (act === 'show') api.showFile(id);
                else if (act === 'remove') confirmRemove(i);
            };
        });
    }

    function confirmRemove(i) {
        var done = i.state === 'done';
        var msg = done ? L('سيُحذف "' + i.title + '" من الجهاز.', '"' + i.title + '" will be deleted from this device.')
            : L('سيتوقف تنزيل "' + i.title + '" ويُحذف ما تم تنزيله منه.', 'The download of "' + i.title + '" will stop and the downloaded part will be deleted.');
        var go = function () { api.remove(i.id).then(apply); };
        if (typeof window.showConfirm === 'function') {
            Promise.resolve(window.showConfirm(msg, { title: done ? L('حذف الملف', 'Delete file') : L('إلغاء التنزيل', 'Cancel download'), okText: done ? L('حذف', 'Delete') : L('إلغاء التنزيل', 'Cancel download'), cancelText: L('تراجع', 'Keep') })).then(function (ok) { if (ok) go(); });
        } else if (typeof window.mizoConfirm === 'function') {
            window.mizoConfirm(msg, go);
        } else {
            go();
        }
    }

    /*
     * ملفات يشغّلها العميل من صفحة التنزيلات: { 'ep:55': معرّف التنزيل }. الملف يعمل هو نفسه ولو كان لحساب غير المفتوح
     * الآن (كان المشغل يطلب رقمه من سيرفر الحساب المفتوح: خطأ أو محتوى آخر).
     */
    var picked = {};

    function contentId(i) { return String(i.contentKey || '').replace(/^(ep|vod):/, ''); }

    /** اسم المسلسل: العنوان قبل « - الحلقة ». لتنزيلات قديمة بلا رقم مسلسل. */
    function seriesOf(i) { return i.seriesId ? '#' + i.seriesId : String(i.title || '').replace(/ - [^-]*$/, ''); }

    /** الحلقات المنزّلة من المسلسل نفسه بترتيبها: تنتهي حلقة فتبدأ التي بعدها بلا إنترنت (نفس sameSeries في أندرويد). */
    function sameSeries(i) {
        if (i.kind !== 'episode') return [i];
        return state.items.filter(function (e) {
            return e.id === i.id || (e.kind === 'episode' && e.state === 'done' && !e.missing &&
                (e.accountId || '') === (i.accountId || '') && seriesOf(e) === seriesOf(i));
        }).sort(function (a, b) { return (a.season || 0) - (b.season || 0) || (a.episode || 0) - (b.episode || 0); });
    }

    function playLocal(i) {
        if (i.missing) { toast(MISSING, 'The file is not in its place — connect the drive it was saved on', 'error'); return; }
        closeBox();
        closePage();
        if (typeof window.playStream !== 'function') return;
        var list = sameSeries(i), mine = !i.accountId || i.accountId === accId();
        picked = {};
        list.forEach(function (e) { picked[e.contentKey] = e.id; });
        var queue = list.map(function (e) { return { id: contentId(e), ext: e.ext, title: e.title, cover: e.posterUrl || e.poster }; });
        window.mizoQueue = list.length > 1 ? { kind: 'series', items: queue, index: list.indexOf(i), fromFile: true } : null;
        // صفحة المسلسل تعرف آخر حلقة وصل إليها، إن كان التنزيل للحساب المفتوح
        window.mizoSeries = mine && i.kind === 'episode' && i.seriesId
            ? { id: String(i.seriesId), season: i.season > 0 ? String(i.season) : '', items: queue } : null;
        window.playStream.fromFile = true;
        window.playStream(contentId(i), i.kind === 'episode' ? 'series' : 'vod', i.ext, i.title, i.posterUrl || i.poster);
    }

    /** تشغيل من غير صفحة التنزيلات: الأرقام لمحتوى الحساب المفتوح من جديد. */
    function release() { picked = {}; }

    /** الحساب صاحب الملف الذي يعمل الآن، إن لم يكن الحساب المفتوح. غيره فارغ. */
    function ownerOf(type, id) {
        var i = find(picked[(type === 'vod' ? 'vod:' : 'ep:') + id]);
        return i && i.accountId && i.accountId !== accId() ? i.accountId : '';
    }

    // ------------------------------------------------------------------ صندوق التنزيل

    var boxId = null, opener = null;

    function isOpen(id) { var el = document.getElementById(id); return !!(el && el.classList.contains('open')); }

    /** من أين فُتحت النافذة: يعود التركيز إليه بعد إغلاقها (لوحة المفاتيح تكمل من مكانها). */
    function rememberOpener() {
        var a = document.activeElement;
        if (!isOpen('mizoDlBox') && !isOpen('mizoDlPage')) opener = a && a !== document.body ? a : null;
    }

    function returnFocus() {
        if (isOpen('mizoDlBox') || isOpen('mizoDlPage')) return;
        var a = opener;
        opener = null;
        if (a && a.isConnected && a.getClientRects().length) a.focus({ preventScroll: true });
    }

    /** زر الرجوع: يغلق الصندوق أو صفحة التنزيلات وحدهما. يعيد true إن أغلق شيئاً. */
    function back() {
        if (isOpen('mizoDlBox')) { closeBox(); return true; }
        if (isOpen('mizoDlPage')) { closePage(); return true; }
        return false;
    }

    function openBox(id) {
        boxId = id;
        rememberOpener();
        var el = document.getElementById('mizoDlBox');
        if (!el) {
            el = document.createElement('div');
            el.id = 'mizoDlBox';
            el.className = 'mdl-overlay';
            el.innerHTML = '<div class="mdl-dialog" role="dialog" aria-modal="true">' +
                '<div class="mdl-head"><i class="fas fa-download"></i><span id="mizoDlBoxTitle">التنزيل</span></div>' +
                '<div id="mizoDlBoxCard"></div>' +
                '<div class="mdl-line" id="mizoDlBoxLoc"></div>' +
                '<div class="mdl-line mdl-muted" id="mizoDlBoxQueue"></div>' +
                '<div class="mdl-foot">' +
                '<button type="button" class="mdl-foot-btn mdl-foot-main" id="mizoDlBoxAll"><i class="fas fa-list"></i> كل التنزيلات</button>' +
                '<button type="button" class="mdl-foot-btn" id="mizoDlBoxHide">إخفاء — يستمر في الخلفية</button>' +
                '</div></div>';
            document.body.appendChild(el);
            el.addEventListener('click', function (e) { if (e.target === el) closeBox(); });
            document.getElementById('mizoDlBoxHide').onclick = closeBox;
            document.getElementById('mizoDlBoxAll').onclick = function () { openPage(); closeBox(); };
        }
        el.classList.add('open');
        renderBox();
        setTimeout(function () {
            var b = el.querySelector('.mdl-card [data-act]');
            if (b) b.focus();
        }, 50);
    }

    function closeBox() {
        boxId = null;
        var el = document.getElementById('mizoDlBox');
        if (!el || !el.classList.contains('open')) return;
        el.classList.remove('open');
        returnFocus();
    }

    function renderBox() {
        if (!boxId) return;
        var i = find(boxId);
        if (!i) { closeBox(); return; }
        drawCards(document.getElementById('mizoDlBoxCard'), [i]);
        var head = document.getElementById('mizoDlBoxTitle'), title = i.state === 'done' ? L('تم التنزيل', 'Downloaded') : L('التنزيل', 'Download');
        if (head.textContent !== title) head.textContent = title;
        var fileName = String(i.file || '').split(/[\\/]/).pop();
        document.getElementById('mizoDlBoxLoc').innerHTML = '<i class="fas fa-folder"></i> ' + L('مكان الحفظ: ', 'Saved as: ') +
            ltr(fileName) + '<span class="mdl-sep">·</span>' + L('المساحة المتاحة: ', 'Free space: ') + ltr(fmtBytes(state.free));
        var waiting = state.items.filter(function (x) { return x.state === 'queued' && x.id !== i.id; }).length;
        document.getElementById('mizoDlBoxQueue').textContent = waiting > 0
            ? L('في قائمة الانتظار بعده: ' + waiting + ' — تنزيل واحد في كل مرة حتى لا يحظر السيرفر الاتصال',
                'Waiting after it: ' + waiting + ' — one download at a time so the server does not block the connection')
            : L('يستمر التنزيل في الخلفية حتى لو أغلقت هذه النافذة', 'The download continues in the background even if you close this window');
    }

    // ------------------------------------------------------------------ صفحة التنزيلات

    function openPage() {
        rememberOpener();
        var el = document.getElementById('mizoDlPage');
        if (!el) {
            el = document.createElement('div');
            el.id = 'mizoDlPage';
            el.className = 'mdl-overlay mdl-page-overlay';
            el.innerHTML = '<div class="mdl-page" role="dialog" aria-modal="true">' +
                '<div class="mdl-page-head">' +
                '<div class="mdl-page-title"><i class="fas fa-download"></i> التنزيلات</div>' +
                '<div class="mdl-page-tools">' +
                '<button type="button" class="mdl-tool" id="mizoDlOpenFolder"><i class="fas fa-folder-open"></i> فتح المجلد</button>' +
                '<button type="button" class="mdl-tool" id="mizoDlChangeFolder"><i class="fas fa-pen"></i> تغيير مكان الحفظ</button>' +
                '<button type="button" class="mdl-tool mdl-tool-close" id="mizoDlClosePage" title="إغلاق"><i class="fas fa-xmark"></i></button>' +
                '</div></div>' +
                '<div class="mdl-page-sub" id="mizoDlSummary"></div>' +
                '<div class="mdl-page-list" id="mizoDlList"></div>' +
                '</div>';
            document.body.appendChild(el);
            el.addEventListener('click', function (e) { if (e.target === el) closePage(); });
            document.getElementById('mizoDlClosePage').onclick = closePage;
            document.getElementById('mizoDlOpenFolder').onclick = function () { api.openFolder(); };
            document.getElementById('mizoDlChangeFolder').onclick = function () {
                api.chooseFolder().then(function (snap) {
                    apply(snap);
                    if (typeof showToast === 'function') showToast(L('التنزيلات الجديدة ستُحفظ في: ', 'New downloads will be saved in: ') + snap.dir, 'success');
                });
            };
        }
        el.classList.add('open');
        renderPage();
        setTimeout(function () {
            var b = el.querySelector('.mdl-card [data-act]') || document.getElementById('mizoDlOpenFolder');
            if (b) b.focus();
        }, 50);
    }

    function closePage() {
        var el = document.getElementById('mizoDlPage');
        if (!el || !el.classList.contains('open')) return;
        el.classList.remove('open');
        returnFocus();
    }

    function rank(i) {
        return i.state === 'running' ? 0 : i.state === 'queued' ? 1 : (i.state === 'paused' || i.state === 'failed') ? 2 : 3;
    }

    function renderPage() {
        var el = document.getElementById('mizoDlPage');
        if (!el || !el.classList.contains('open')) return;
        var list = state.items.slice().sort(function (a, b) {
            return rank(a) - rank(b) || (b.createdAt || 0) - (a.createdAt || 0);
        });
        drawCards(document.getElementById('mizoDlList'), list,
            '<div class="mdl-empty"><i class="fas fa-download"></i><div>لا توجد تنزيلات بعد</div>' +
            '<small>اضغط زر "تنزيل" في صفحة أي فيلم أو حلقة لتشاهدها لاحقاً بدون إنترنت</small></div>');
        var done = 0, active = 0, used = 0;
        state.items.forEach(function (i) {
            if (i.state === 'done') { if (!i.missing) { done++; used += i.total || 0; } } else if (isActive(i)) active++;
        });
        var sum = !done ? '' : L(count(done, 'ملف جاهز', 'ملفان جاهزان', 'ملفات جاهزة', 'ملفًا جاهزًا') + ' للمشاهدة بدون إنترنت (',
            done + (done === 1 ? ' file' : ' files') + ' ready to watch offline (') + ltr(fmtBytes(used)) + ')';
        if (active) sum += (sum ? '<span class="mdl-sep">·</span>' : '') + active + L(' قيد التنزيل أو الانتظار', ' downloading or waiting');
        if (state.playbackActive && active) sum += '<span class="mdl-sep">·</span>' + L('متوقف أثناء المشاهدة', 'Paused while watching');
        sum += (sum ? '<br>' : '') + '<i class="fas fa-folder"></i> ' + ltr(state.dir) + '<span class="mdl-sep">·</span>' + L('متاح ', 'Free ') + ltr(fmtBytes(state.free));
        document.getElementById('mizoDlSummary').innerHTML = sum;
    }

    // ------------------------------------------------------------------ صفحة الفيلم

    var movieCtx = null;

    function attachMovie(movieId, ext, name, cover) {
        movieCtx = { id: String(movieId), ext: ext || 'mp4', name: name, cover: cover };
        var watch = document.getElementById('btnWatchMovie');
        if (!watch) return;
        var btn = document.getElementById('btnDownloadMovie');
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'btnDownloadMovie';
            btn.type = 'button';
            btn.className = 'btn-download-movie';
            watch.insertAdjacentElement('afterend', btn);
        }
        btn.onclick = function () {
            var base = 'vod:' + movieCtx.id;
            var have = findFor(base);
            if (have) { openBox(have.id); return; }
            var id = scopedId(base);
            add({
                id: id, kind: 'movie', title: movieCtx.name, subtitle: 'فيلم', poster: movieCtx.cover,
                ext: movieCtx.ext, url: streamUrl('movie', movieCtx.id, movieCtx.ext), contentKey: base,
                accountId: accId(), exp: accExp()
            });
        };
        paintMovie();
    }

    /** يضيف ملفاً للطابور ويفتح صندوقه. تعذّر الإضافة (قرص مفصول، صلاحية) كان يمر بلا أي كلمة. */
    function add(req) {
        api.enqueue(req).then(function () { return api.list(); }).then(function (snap) { apply(snap); openBox(req.id); }).catch(addFailed);
    }
    function addFailed(e) {
        console.warn('download:', e);
        toast('تعذر بدء التنزيل. تحقق من مكان الحفظ، ثم أعد المحاولة.', 'Could not start the download. Check the save location, then try again.', 'error');
    }

    function paintMovie() {
        var btn = document.getElementById('btnDownloadMovie');
        if (!btn || !movieCtx) return;
        var i = findFor('vod:' + movieCtx.id);
        var icon = 'fa-download', text = 'تنزيل';
        if (i) {
            if (i.state === 'done') { icon = 'fa-circle-check'; text = 'تم التنزيل ✓ — بدون إنترنت'; }
            else if (i.state === 'running') { text = 'جاري التنزيل ' + pct(i) + '%'; }
            else if (i.state === 'paused') { icon = 'fa-pause'; text = 'التنزيل متوقف ' + pct(i) + '%'; }
            else if (i.state === 'failed') { icon = 'fa-triangle-exclamation'; text = 'فشل التنزيل — اضغط للتفاصيل'; }
            else { icon = 'fa-clock'; text = 'في قائمة التنزيل'; }
        }
        btn.innerHTML = '<i class="fas ' + icon + '"></i> ' + esc(text);
        btn.classList.toggle('is-done', !!(i && i.state === 'done'));
    }

    // ------------------------------------------------------------------ المسلسلات

    var season = null; // { name, num, reqs: [{id, epId, title, ...}], grid, tabs }

    function episodeReq(seriesId, seriesName, seasonNum, ep, idx, cover) {
        var epId = String(ep.id || ep.stream_id || ep.episode_id || '');
        // الرقم نفسه الذي تعرضه بطاقة الحلقة (splayer.js)، والعنوان دائماً «الحلقة X»
        var num = window.mzEpisodeNo ? window.mzEpisodeNo(ep, idx + 1) : (ep.episode_num || (idx + 1));
        var t = 'الحلقة ' + num;
        var ext = ep.container_extension || 'mp4';
        return {
            id: scopedId('ep:' + epId), base: 'ep:' + epId, kind: 'episode', epId: epId,
            accountId: accId(), exp: accExp(), seriesId: String(seriesId || ''), season: parseInt(seasonNum, 10) || 0, episode: parseInt(num, 10) || 0,
            title: seriesName + ' - ' + t,
            subtitle: 'الموسم ' + seasonNum + ' · الحلقة ' + num,
            poster: (ep.info && ep.info.movie_image) ? ep.info.movie_image : cover,
            ext: ext, url: streamUrl('episode', epId, ext), contentKey: 'ep:' + epId
        };
    }

    /**
     * يُستدعى بعد رسم حلقات الموسم: دائرة الحالة على كل حلقة وزر تنزيل الموسم.
     * from = ترتيب أول بطاقة معروضة في الموسم (المواسم الطويلة تُعرض خمسين خمسين).
     */
    function attachSeason(seriesId, seriesName, seasonNum, episodes, cover, grid, tabsWrapper, from) {
        var reqs = episodes.map(function (ep, idx) { return episodeReq(seriesId, seriesName, seasonNum, ep, idx, cover); });
        season = { name: seriesName, num: seasonNum, reqs: reqs, grid: grid };
        var cards = grid.querySelectorAll('.episode-card');
        cards.forEach(function (card, idx) {
            var r = reqs[idx + (from || 0)];
            if (!r || !r.epId) return;
            card.setAttribute('data-dl-id', r.base);
            var box = card.querySelector('.episode-thumb-box') || card;
            var badge = document.createElement('button');
            badge.type = 'button';
            badge.className = 'mdl-ep-badge';
            badge.tabIndex = -1; // باللوحة: زر القائمة (Menu) أو الضغط المطوّل؛ بالماوس: الدائرة
            badge.title = 'تنزيل الحلقة';
            badge.onclick = function (e) { e.stopPropagation(); downloadEpisode(r); };
            box.appendChild(badge);
            card.addEventListener('contextmenu', function (e) { e.preventDefault(); downloadEpisode(r); });
        });
        var btn = document.getElementById('btnDownloadSeason');
        if (!btn && tabsWrapper && tabsWrapper.parentNode) {
            btn = document.createElement('button');
            btn.id = 'btnDownloadSeason';
            btn.type = 'button';
            btn.className = 'btn-download-season';
            tabsWrapper.parentNode.insertBefore(btn, tabsWrapper);
        }
        if (btn) btn.onclick = downloadSeason;
        paintSeason();
    }

    function downloadEpisode(r) {
        var have = findFor(r.base);
        if (have) { openBox(have.id); return; }
        add(r);
    }

    function downloadSeason() {
        if (!season) return;
        var todo = season.reqs.filter(function (r) { return r.epId && !findFor(r.base); });
        if (!todo.length) {
            if (typeof showToast === 'function') showToast(L('كل حلقات الموسم ' + season.num + ' منزّلة أو في قائمة التنزيل', 'All episodes of season ' + season.num + ' are downloaded or in the queue'), 'info');
            return;
        }
        var chain = Promise.resolve();
        todo.forEach(function (r) { chain = chain.then(function () { return api.enqueue(r); }); });
        chain.then(function () { return api.list(); }).then(function (snap) {
            apply(snap);
            toast('أُضيفت ' + count(todo.length, 'حلقة واحدة', 'حلقتان', 'حلقات', 'حلقة') + ' إلى التنزيل — تُنزَّل واحدة تلو الأخرى',
                todo.length + (todo.length === 1 ? ' episode' : ' episodes') + ' added to downloads — they download one after another', 'success');
            openBox(todo[0].id);
        }).catch(addFailed);
    }

    function paintSeason() {
        if (!season || !season.grid || !document.body.contains(season.grid)) return;
        // العدد من الموسم كله، لا من البطاقات المعروضة وحدها
        var done = season.reqs.filter(function (r) { var i = r.epId && findFor(r.base); return i && i.state === 'done'; }).length;
        season.grid.querySelectorAll('.episode-card[data-dl-id]').forEach(function (card) {
            var i = findFor(card.getAttribute('data-dl-id'));
            var badge = card.querySelector('.mdl-ep-badge');
            if (!badge) return;
            var cls = 'mdl-ep-badge', html = '<i class="fas fa-download"></i>';
            if (i) {
                if (i.state === 'done') { cls += ' is-done'; html = '<i class="fas fa-circle-check"></i>'; }
                else if (i.state === 'running') { cls += ' is-running'; html = '<span>' + pct(i) + '%</span>'; }
                else if (i.state === 'paused') { cls += ' is-paused'; html = '<i class="fas fa-pause"></i>'; }
                else if (i.state === 'failed') { cls += ' is-failed'; html = '<i class="fas fa-triangle-exclamation"></i>'; }
                else { cls += ' is-queued'; html = '<i class="fas fa-clock"></i>'; }
            }
            badge.className = cls;
            badge.innerHTML = html;
        });
        var btn = document.getElementById('btnDownloadSeason');
        if (btn) {
            var total = season.reqs.length;
            btn.innerHTML = '<i class="fas fa-download"></i> ' + (done === 0 ? L('تنزيل الموسم ', 'Download season ') + esc(season.num)
                : done === total ? L('الموسم منزّل بالكامل ✓', 'Season fully downloaded ✓') : L('تنزيل الموسم (', 'Download season (') + done + '/' + total + ')');
        }
    }

    // ------------------------------------------------------------------ المشغل

    /** رابط الملف المنزّل (file://) إن كان جاهزاً، وإلا فارغ. */
    function localUrl(type, id) {
        var base = (type === 'vod' ? 'vod:' : 'ep:') + id, i = find(picked[base]) || findFor(base);
        return i && i.state === 'done' && i.fileUrl ? i.fileUrl : '';
    }

    /**
     * ما لم يكتمل بعد يأخذ عنوان السيرفر وكلمة المرور الحاليين وتاريخ انتهاء الاشتراك: التنزيل قد يبقى في الطابور أياماً،
     * وكان يظل يطلب من عنوان قديم حتى يُلغى ويضاف من جديد (نفس freshUrl في أندرويد).
     */
    var urlsAt = 0;
    function freshUrls() {
        if (!api.refreshUrls || Date.now() - urlsAt < 30000) return;
        var open = state.items.filter(function (i) { return i.state !== 'done' && i.accountId; });
        if (!open.length) return;
        urlsAt = Date.now();
        var accs = {};
        try { JSON.parse(localStorage.getItem('sp_accounts') || '[]').forEach(function (a) { if (a && a.id) accs[a.id] = a; }); } catch (e) { return; }
        var list = [];
        open.forEach(function (i) {
            var a = accs[i.accountId], host = a && (window.mzServerHost ? window.mzServerHost(a.serverCode, a.host) : a.host);
            if (!host || !a.username) return;
            var exp = a.userInfo && Number(a.userInfo.exp_date);
            list.push({
                id: i.id, exp: exp > 0 ? exp * 1000 : 0,
                url: String(host).replace(/\/+$/, '') + (i.kind === 'episode' ? '/series/' : '/movie/') + encodeURIComponent(a.username) + '/' +
                    encodeURIComponent(a.password || '') + '/' + contentId(i) + '.' + (i.ext || 'mp4')
            });
        });
        if (list.length) api.refreshUrls(list);
    }

    var resumeTimer = null;

    /**
     * قبل أي بث من السيرفر: إن كان هناك تنزيل يعمل يُقطع اتصاله أولاً ثم يبدأ المشغل، فلا
     * يلتقي اتصالان باللوحة. يعيد true إن أجّل التشغيل (فيُعاد استدعاء playStream بعد القطع).
     */
    function beforeStream(type, id, replay) {
        if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
        if (type !== 'live' && localUrl(type, id)) return false; // ملف منزّل: لا اتصال بالسيرفر
        if (state.playbackActive) return false;
        var busy = state.items.some(function (i) { return i.state === 'running'; });
        state.playbackActive = true;
        var p = api.setPlaybackActive(true);
        if (!busy) return false;
        p.then(replay, replay);
        return true;
    }

    /** بعد إغلاق المشغل: يكمل التنزيل بعد ثانية (حتى يُغلق المشغل اتصاله أولاً). */
    function afterStream() {
        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = setTimeout(function () {
            resumeTimer = null;
            state.playbackActive = false;
            api.setPlaybackActive(false);
        }, 1000);
    }

    // ------------------------------------------------------------------ التهيئة

    function addNavButton() {
        var ref = document.getElementById('navAccountsBtn');
        if (!ref || document.getElementById('navDownloadsBtn')) return;
        var b = document.createElement('button');
        b.id = 'navDownloadsBtn';
        b.type = 'button';
        b.className = 'nav-action-btn nav-btn-downloads';
        b.title = 'التنزيلات — المشاهدة بدون إنترنت';
        b.innerHTML = '<i class="fas fa-download"></i><span class="nav-dl-count hidden" id="navDownloadsCount"></span>';
        b.onclick = openPage;
        ref.insertAdjacentElement('afterend', b);
    }

    function paintNav() {
        var c = document.getElementById('navDownloadsCount');
        if (!c) return;
        var active = state.items.filter(isActive).length;
        c.textContent = active;
        c.classList.toggle('hidden', !active);
    }

    if (!api) {
        window.MizoDL = { available: false, localUrl: function () { return ''; }, beforeStream: function () { return false; }, afterStream: function () { }, attachMovie: function () { }, attachSeason: function () { } };
        return;
    }

    window.MizoDL = {
        available: true,
        attachMovie: attachMovie,
        attachSeason: attachSeason,
        localUrl: localUrl,
        beforeStream: beforeStream,
        afterStream: afterStream,
        release: release,
        ownerOf: ownerOf,
        openPage: openPage,
        openBox: openBox,
        back: back,
        // قياس السرعة ينبّه العميل إن كان تنزيل يقاسمه الإنترنت (نتيجة أقل من الحقيقة)
        isDownloading: function () { return state.items.some(function (i) { return i.state === 'running'; }); }
    };

    onChange(renderBox);
    onChange(renderPage);
    onChange(paintMovie);
    onChange(paintSeason);
    onChange(paintNav);
    onChange(freshUrls);
    api.onChanged(apply);

    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' && e.keyCode !== 27) return;
        if (back()) { e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);

    function start() {
        addNavButton();
        api.list().then(apply);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
