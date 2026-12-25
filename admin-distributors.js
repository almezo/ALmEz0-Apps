/**
 * لوحة المدير ← «موزّعونا»: شريط «موزّعو سيرفرات الميزو المعتمدون» في الصفحة الرئيسية للموقع.
 *
 * - إظهار/إخفاء الشريط، زيادة موزّع وحذفه وترتيبه، اسمه ورابط صفحته (فيسبوك) وشعاره.
 * - يتحفظ في siteConfig/distributors (الموقع يقراه، والكتابة للمدير بس). لو الوثيقة مش موجودة
 *   الموقع يعرض الخمسة الأساسيين (distributors.js DEFAULTS).
 * - الشعار الجديد يتصغّر في المتصفح لمربع 128×128 ويتحفظ داخل الوثيقة (ما نحتاجوش خدمة تخزين).
 * - مديرين في نفس الوقت: الحفظ يترفض لو حد ثاني حفظ من وقت ما انفتحت النافذة.
 */
(function () {
    'use strict';
    if (typeof db === 'undefined' || !db) return;
    var MD = window.MizoDistributors;
    if (!MD) return;

    var DOC = function () { return db.collection('siteConfig').doc('distributors'); };
    var state = { enabled: true, items: [], loadedStamp: null, exists: false, busy: false };

    // showToast في ui.js يكتب الرسالة كـ HTML، والرسالة فيها أسماء من الوثيقة: نهرّبها
    function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }
    function toast(msg, type) {
        if (typeof showToast === 'function') showToast(esc(msg), type || 'info');
        else alert(msg);
    }
    function uid() { return auth && auth.currentUser ? auth.currentUser.uid : ''; }
    function FV() { return firebase.firestore.FieldValue; }
    function copyItems(list) { return (list || []).map(function (x) { return { name: x.name, url: x.url, logo: x.logo }; }); }
    function stampOf(snap) {
        var d = snap && snap.exists ? snap.data() || {} : null;
        if (!d) return 'none';
        var t = d.updatedAt;
        return t && typeof t.toMillis === 'function' ? String(t.toMillis()) : 'x' + JSON.stringify(d.items || []).length;
    }

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    // ------------------------------------------------------------------ النافذة

    function ensureModal() {
        if (document.getElementById('mzDistModal')) return;
        var html =
            '<div id="mzDistModal" class="modal">' +
            '  <div class="modal-content staff-rules-modal-content mzo-modal mzd-modal">' +
            '    <div class="modal-header staff-rules-modal-header">' +
            '      <h2 class="staff-rules-modal-title"><i class="fas fa-handshake icon-sky"></i> موزّعونا</h2>' +
            '      <span class="close-modal edit-balances-modal-close" id="mzdClose">&times;</span>' +
            '    </div>' +
            '    <div class="mzo-body">' +
            '      <p class="mzo-help">يظهر الشريط في الصفحة الرئيسية للموقع تحت البطاقات (ولا يظهر في المشغل). عندما يضغط الزبون على موزّع تُفتح صفحته، وفي الشاشات يظهر له الرابط مع زر «نسخ».</p>' +
            '      <label class="mzd-toggle"><input type="checkbox" id="mzdEnabled"> الشريط ظاهر في الموقع</label>' +
            '      <div class="mzd-preview-wrap"><div class="mzo-muted">شكله في الموقع:</div><div id="mzdPreview"></div></div>' +
            '      <div id="mzdRows" class="mzd-rows"></div>' +
            '      <div class="mzd-actions">' +
            '        <button type="button" class="mzo-btn ghost" id="mzdAdd"><i class="fas fa-plus"></i> إضافة موزّع</button>' +
            '        <button type="button" class="mzo-btn ghost" id="mzdDefaults"><i class="fas fa-undo"></i> استعادة الموزّعين الخمسة الأساسيين</button>' +
            '        <button type="button" class="mzo-btn" id="mzdSave"><i class="fas fa-save"></i> حفظ</button>' +
            '      </div>' +
            '    </div>' +
            '  </div>' +
            '</div>';
        var wrap = document.createElement('div');
        wrap.innerHTML = html;
        document.body.appendChild(wrap.firstChild);
        var modal = document.getElementById('mzDistModal');
        document.getElementById('mzdClose').addEventListener('click', close);
        modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
        document.getElementById('mzdEnabled').addEventListener('change', function () { state.enabled = this.checked; renderPreview(); });
        document.getElementById('mzdAdd').addEventListener('click', function () {
            if (state.items.length >= MD.MAX_ITEMS) { toast('بلغت الحد الأقصى لعدد الموزّعين: ' + MD.MAX_ITEMS, 'error'); return; }
            state.items.push({ name: '', url: 'https://www.facebook.com/', logo: '' });
            renderRows(state.items.length - 1);
        });
        document.getElementById('mzdDefaults').addEventListener('click', function () {
            state.items = copyItems(MD.DEFAULTS.items);
            renderRows();
            toast('عاد الموزّعون الخمسة الأساسيون. اضغط «حفظ» ليظهروا في الموقع', 'info');
        });
        document.getElementById('mzdSave').addEventListener('click', save);
    }

    function open() {
        ensureModal();
        document.getElementById('mzDistModal').style.display = 'flex';
        load();
    }
    function close() {
        var m = document.getElementById('mzDistModal');
        if (m) m.style.display = 'none';
    }
    window.openDistributorsModal = open;

    function load() {
        var rows = document.getElementById('mzdRows');
        rows.innerHTML = '<p class="mzo-muted">جاري التحميل...</p>';
        DOC().get().then(function (s) {
            var cfg = s.exists ? MD.clean(s.data()) : null;
            state.exists = s.exists;
            state.loadedStamp = stampOf(s);
            state.enabled = cfg ? cfg.enabled : true;
            state.items = copyItems(cfg && (cfg.items.length || !cfg.enabled) ? cfg.items : MD.DEFAULTS.items);
            document.getElementById('mzdEnabled').checked = state.enabled;
            renderRows();
        }).catch(function (e) { rows.innerHTML = '<p class="mzo-off">تعذّر التحميل: ' + String((e && e.message) || '').replace(/[<>&]/g, '') + '</p>'; });
    }

    // ------------------------------------------------------------------ الصفوف

    function renderRows(focusIndex) {
        var rows = document.getElementById('mzdRows');
        rows.textContent = '';
        if (!state.items.length) rows.appendChild(el('p', 'mzo-muted', 'لا يوجد موزّعون. اضغط «إضافة موزّع».'));
        state.items.forEach(function (it, i) {
            var row = el('div', 'mzd-row');
            var logoBox = el('div', 'mzd-logo');
            var img = el('img');
            img.alt = '';
            if (it.logo) img.src = it.logo; else img.className = 'mzd-empty';
            var pick = el('label', 'mzo-btn ghost sm mzd-pick', it.logo ? 'تغيير الشعار' : 'اختيار شعار');
            var file = el('input');
            file.type = 'file';
            file.accept = 'image/png,image/jpeg,image/webp';
            file.hidden = true;
            file.addEventListener('change', function () { pickLogo(i, file); });
            pick.appendChild(file);
            logoBox.appendChild(img);
            logoBox.appendChild(pick);

            var fields = el('div', 'mzd-fields');
            var name = el('input', 'staff-input');
            name.type = 'text'; name.maxLength = 40; name.placeholder = 'الاسم (مثلاً: المظلة)'; name.value = it.name;
            name.addEventListener('input', function () { it.name = name.value; renderPreview(); });
            var url = el('input', 'staff-input');
            url.type = 'url'; url.dir = 'ltr'; url.maxLength = 300; url.placeholder = 'https://www.facebook.com/...'; url.value = it.url;
            url.addEventListener('input', function () { it.url = url.value.trim(); renderPreview(); });
            fields.appendChild(name);
            fields.appendChild(url);

            var tools = el('div', 'mzd-tools');
            [['up', 'fa-arrow-up', 'نقل إلى أعلى'], ['down', 'fa-arrow-down', 'نقل إلى أسفل'], ['del', 'fa-trash', 'حذف']].forEach(function (b) {
                var btn = el('button', 'mzo-btn ghost sm' + (b[0] === 'del' ? ' danger' : ''));
                btn.type = 'button';
                btn.title = b[2];
                btn.innerHTML = '<i class="fas ' + b[1] + '"></i>';
                if ((b[0] === 'up' && i === 0) || (b[0] === 'down' && i === state.items.length - 1)) btn.disabled = true;
                btn.addEventListener('click', function () { move(i, b[0]); });
                tools.appendChild(btn);
            });

            row.appendChild(logoBox);
            row.appendChild(fields);
            row.appendChild(tools);
            rows.appendChild(row);
            if (focusIndex === i) setTimeout(function () { name.focus(); }, 0);
        });
        renderPreview();
    }

    function move(i, how) {
        var list = state.items;
        if (how === 'del') {
            var n = list[i] && list[i].name ? '«' + list[i].name + '»' : 'هذا الموزّع';
            if (!window.confirm('هل تريد حذف ' + n + ' من الشريط؟ (يُطبَّق الحذف عند الضغط على «حفظ»)')) return;
            list.splice(i, 1);
        } else {
            var j = how === 'up' ? i - 1 : i + 1;
            if (j < 0 || j >= list.length) return;
            var t = list[i]; list[i] = list[j]; list[j] = t;
        }
        renderRows();
    }

    function renderPreview() {
        var box = document.getElementById('mzdPreview');
        if (!box) return;
        box.textContent = '';
        if (!state.enabled) { box.appendChild(el('p', 'mzo-off', 'الشريط مخفي من الموقع')); return; }
        var wrap = el('div', 'mz-dist-box');
        var title = el('h2', 'mz-dist-title');
        var ck = el('span', 'mz-dist-check', '✔');
        title.appendChild(ck);
        title.appendChild(document.createTextNode(' موزّعو سيرفرات الميزو المعتمدون في ليبيا'));
        wrap.appendChild(title);
        var list = el('div', 'mz-dist-list');
        state.items.forEach(function (it) {
            var item = el('div', 'mz-dist-item');
            var img = el('img');
            img.alt = '';
            if (it.logo) img.src = it.logo;
            item.appendChild(img);
            item.appendChild(el('span', '', it.name || '—'));
            list.appendChild(item);
        });
        wrap.appendChild(list);
        box.appendChild(wrap);
    }

    // ------------------------------------------------------------------ الشعار

    function pickLogo(i, input) {
        var f = input.files && input.files[0];
        input.value = '';
        if (!f) return;
        if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { toast('اختر صورة بصيغة PNG أو JPG أو WEBP', 'error'); return; }
        if (f.size > 8 * 1024 * 1024) { toast('الصورة كبيرة جداً (أكثر من 8 ميجابايت)', 'error'); return; }
        // نمسكو الموزّع نفسه مش رقمه: لو المدير رتّب أو حذف قبل ما تكمل الصورة، الشعار ما يمشيش لغيره
        var target = state.items[i];
        if (!target) return;
        // صورتين ورا بعض لنفس الموزّع: تتحفظ الأخيرة اللي اختارها، مش اللي كملت آخر
        var token = (target.__logoReq || 0) + 1;
        target.__logoReq = token;
        // الحفظ يستنى لين الشعار يكمل (ما يتحفظش الموزّع بالشعار القديم أو بلا شعار)
        state.logoJobs = (state.logoJobs || 0) + 1;
        var finished = false;
        var doneJob = function () { if (finished) return; finished = true; state.logoJobs = Math.max(0, (state.logoJobs || 1) - 1); };
        var reader = new FileReader();
        reader.onload = function () {
            var im = new Image();
            im.onload = function () {
                // مربع 128×128 من نص الصورة (نفس شكل البقية)
                var S = 128, c = document.createElement('canvas');
                c.width = S; c.height = S;
                var g = c.getContext('2d');
                var side = Math.min(im.width, im.height);
                g.drawImage(im, (im.width - side) / 2, (im.height - side) / 2, side, side, 0, 0, S, S);
                var data = c.toDataURL('image/png');
                if (data.length > 60000) data = c.toDataURL('image/webp', 0.9);
                if (data.length > 60000 || data.indexOf('data:image/webp') !== 0 && data.indexOf('data:image/png') !== 0) {
                    var c2 = document.createElement('canvas');
                    c2.width = S; c2.height = S;
                    var g2 = c2.getContext('2d');
                    g2.fillStyle = '#ffffff'; g2.fillRect(0, 0, S, S);
                    g2.drawImage(c, 0, 0);
                    data = c2.toDataURL('image/jpeg', 0.88);
                }
                doneJob();
                if (data.length > 80000) { toast('تعذّر تصغير الشعار بما يكفي. جرّب صورة أبسط', 'error'); return; }
                if (state.items.indexOf(target) === -1) return; // انحذف أو النافذة تحمّلت من جديد
                if (target.__logoReq !== token) return;
                target.logo = data;
                renderRows();
            };
            im.onerror = function () { doneJob(); toast('تعذّر قراءة الصورة', 'error'); };
            im.src = reader.result;
        };
        reader.onerror = function () { doneJob(); toast('تعذّر قراءة الملف', 'error'); };
        reader.readAsDataURL(f);
    }

    // ------------------------------------------------------------------ الحفظ

    function save() {
        if (state.busy) return;
        if (state.logoJobs > 0) { toast('انتظر لحظة، فالشعار ما زال قيد التجهيز', 'error'); return; }
        var items = copyItems(state.items).map(function (x) {
            return { name: String(x.name || '').replace(/\s+/g, ' ').trim(), url: String(x.url || '').trim(), logo: x.logo || '' };
        });
        for (var i = 0; i < items.length; i++) {
            var it = items[i], n = 'الموزّع رقم ' + (i + 1) + (it.name ? ' (' + it.name + ')' : '');
            if (!it.name) { toast(n + ': اكتب الاسم', 'error'); return; }
            if (!/^https:\/\/[^\s"'<>\\]{4,300}$/i.test(it.url)) { toast(n + ': يجب أن يبدأ الرابط بـ https:// (رابط صفحته)', 'error'); return; }
            if (!it.logo) { toast(n + ': اختر الشعار', 'error'); return; }
        }
        var cfg = MD.clean({ enabled: state.enabled, items: items });
        if (!cfg || cfg.items.length !== items.length) { toast('بيانات أحد الموزّعين غير صحيحة. راجع الأسماء والروابط والشعارات', 'error'); return; }
        if (state.enabled && !cfg.items.length) { toast('الشريط ظاهر وليس فيه أي موزّع. أضف موزّعاً أو أخفِ الشريط', 'error'); return; }
        var btn = document.getElementById('mzdSave');
        // النسخة اللي انبنى عليها التعديل هذا: لو النافذة تسكّرت وانفتحت أثناء الحفظ، state.loadedStamp
        // يتبدّل للنسخة الجديدة، والمقارنة بيه كانت تخلّي تعديل المدير الثاني ينمسح
        var baseStamp = state.loadedStamp;
        state.busy = true;
        btn.disabled = true;
        db.runTransaction(function (tx) {
            return tx.get(DOC()).then(function (s) {
                if (stampOf(s) !== baseStamp) throw new Error('stale');
                tx.set(DOC(), { enabled: cfg.enabled, items: cfg.items, updatedAt: FV().serverTimestamp(), updatedBy: uid() });
            });
        }).then(function () {
            toast('تم حفظ الموزّعين، ويظهر التغيير في الموقع مباشرة', 'success');
            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'distributors_saved', category: 'admin', severity: 'info',
                    title: 'تعديل شريط الموزّعين' + (cfg.enabled ? '' : ' (مخفي)') + ': ' + cfg.items.map(function (x) { return x.name; }).join('، '),
                    details: { enabled: cfg.enabled, names: cfg.items.map(function (x) { return x.name; }), urls: cfg.items.map(function (x) { return x.url; }) }
                });
            }
            load();
        }).catch(function (e) {
            if (String(e && e.message) === 'stale') {
                toast('عدّل مدير آخر الموزّعين بعد أن فتحت النافذة. حُمّلت النسخة الجديدة، فأعد تعديلك ثم احفظ', 'error');
                load();
            } else toast('تعذّر الحفظ: ' + ((e && e.message) || ''), 'error');
        }).then(function () { state.busy = false; btn.disabled = false; });
    }

    // الزر في قسم «شركات التوزيع» من لوحة المدير (وفي أعلى الصفحة إن لم يوجد القسم)
    // تعديل الموقع للمالك فقط (نفس قاعدة الاستوديو وقواعد Firestore)
    function isOwner() {
        try {
            var u = firebase.auth().currentUser;
            return !!(u && window.ADMIN_UID && u.uid === window.ADMIN_UID);
        } catch (e) { return false; }
    }
    function addButton() {
        var bar = document.getElementById('companiesActions') || document.querySelector('.admin-top-action-buttons');
        var old = document.getElementById('btnDistributors');
        if (old && !isOwner()) { old.parentNode.removeChild(old); return; }   // تبدّل الحساب لمدير ثاني
        if (!bar || old || !isOwner()) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'btnDistributors';
        b.className = 'custom-staff-btn';
        b.title = 'شريط موزّعي سيرفرات الميزو المعتمدين في الموقع';
        b.innerHTML = '<i class="fas fa-handshake"></i> موزّعونا';
        b.addEventListener('click', open);
        var orders = document.getElementById('btnSiteOrders');
        if (orders && orders.parentNode === bar) bar.insertBefore(b, orders.nextSibling);
        else bar.insertBefore(b, bar.firstChild);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
    else addButton();
    setTimeout(addButton, 1500);
    try { firebase.auth().onAuthStateChanged(function () { addButton(); }); } catch (e) {}
})();
