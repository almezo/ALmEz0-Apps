// =============================================
// ملف واجهة المستخدم الرئيسي (UI Logic)
// يحتوي على:
// - حقن النوافذ المنبثقة ديناميكياً (DOMParser - آمن ونظيف)
// - دوال عرض المنتجات والسيرفرات
// - نظام التسجيل واعتراض زر الشراء
// - نظام الإشعارات (Toast)
// - تشفير كلمات المرور بـ SHA-256
// - نظام تسجيل دخول مزدوج (Dual-mode) لترحيل المستخدمين القدامى
// =============================================

// تحميل جسر المنصات (App Bridge) تلقائياً لدعم تطبيقات الجوال والكمبيوتر
if (!window.AlMeZ0App) {
    (function () {
        // بنفس رقم نسخة هذا الملف، وإلا بقيت في المتصفح نسخة قديمة منه
        var v = /\?v=[\w.]+/.exec((document.currentScript && document.currentScript.src) || '');
        var s = document.createElement('script');
        s.src = 'app-bridge.js' + (v ? v[0] : '');
        document.head.appendChild(s);
    })();
}

// === متغيرات عامة ===
let siteData = { iptv: [], smartApps: [], vip: [] };

var ADMIN_UID = window.ADMIN_UID || '7Rfvdr6GpwPcY9uDQwX0fIuWeRv1';
let isDataLoadedFromFirestore = false;

/** قيمة آمنة داخل HTML (اسم أو رابط من البيانات): علامة " كانت تقطع الخاصية. */
function escEdit(v) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(v);
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

window.renderCurrentPage = function () {
    if (document.getElementById('homeCategoriesGrid')) renderHomeCards();
    if (document.getElementById('vip-container')) renderLogoList('vip', 'vip-container', 'vip-details.html');
    if (window.location.pathname.includes('vip-details')) renderDetails('vip');
    if (document.getElementById('smart-container')) renderLogoList('smartApps', 'smart-container', 'app-details.html');
    if (document.getElementById('iptv-container')) renderIptvList('iptv-container');
    if (window.location.pathname.includes('server-details')) renderDetails('iptv');
    if (window.location.pathname.includes('app-details')) renderDetails('smartApps');
    if (document.getElementById('section-container')) renderSectionList();
    if (window.location.pathname.includes('section-details')) renderDetails(mzCategoryOfProduct(new URLSearchParams(window.location.search).get('id')) || 'sec_none');
    if (window.MZContent && window.MZContent.refresh) window.MZContent.refresh();
};

/**
 * آخر سطر في كل صفحة منتجات. إذا وصلت المنتجات قبله (اتصال سريع أو تأخرت ملفات الصفحة) فالصفحة مرسومة كاملة،
 * وإعادة رسمها كانت تمسح شارة العرض وحالة «انتهت الكمية» وتُظهر المنتج المخفي (خلل اكتُشف 2026-12-25).
 */
window.mzFirstRender = function () {
    if (!isDataLoadedFromFirestore) window.renderCurrentPage();
};

// أقسام رئيسية جديدة من الاستوديو (2026-12-23): القسم = صنف sec_xxxx، اسمه وصورته في studioPublished (studio-render.js)
function mzIsSection(k) { return typeof k === 'string' && /^sec_[a-f0-9]{8,16}$/.test(k); }
function mzCategoryOfProduct(id) {
    if (!id || typeof siteData === 'undefined' || !siteData) return '';
    var cats = Object.keys(siteData);
    for (var i = 0; i < cats.length; i++) {
        var list = siteData[cats[i]] || [];
        for (var j = 0; j < list.length; j++) if (list[j] && list[j].id === id) return cats[i];
    }
    return '';
}
function renderSectionList() {
    var container = document.getElementById('section-container');
    if (!container) return;
    var sec = new URLSearchParams(window.location.search).get('s');
    if (!mzIsSection(sec)) {
        var t = document.getElementById('section-title-text');
        if (t) t.textContent = 'هذا القسم غير متوفر حالياً';
        container.innerHTML = '';
        return;
    }
    if (siteData[sec] && siteData[sec].length) renderLogoList(sec, 'section-container', 'section-details.html');
    else if (isDataLoadedFromFirestore) container.innerHTML = '<p class="mz-section-empty" style="grid-column:1/-1;text-align:center;opacity:.75">لا توجد منتجات في هذا القسم حالياً</p>';
}

function checkFABMode() {
    const user = getCurrentUser();

    // إزالة الأزرار القديمة لتجنب التكرار
    const oldFab = document.getElementById('adminFab');
    if (oldFab) oldFab.remove();

    const existingFabContainer = document.getElementById('globalFabContainer');
    if (existingFabContainer) existingFabContainer.remove();

    // إزالة حاوية الأدمن القديمة إن وجدت
    const oldAdminContainer = document.getElementById('adminFabContainer');
    if (oldAdminContainer) oldAdminContainer.remove();

    // إزالة الحاوية اليمنى القديمة إن وجدت لتجنب التكرار
    const existingRightFabContainer = document.getElementById('globalFabContainerRight');
    if (existingRightFabContainer) existingRightFabContainer.remove();

    if (user && (user.uid === ADMIN_UID || user.role === 'staff' || user.role === 'admin')) {
        // حاوية اليسار (للتقارير والمشتريات)
        const fabContainerLeft = document.createElement('div');
        fabContainerLeft.id = 'globalFabContainer';
        fabContainerLeft.className = 'global-fab-container';

        // حاوية اليمين (للتعديل والأمان)
        const fabContainerRight = document.createElement('div');
        fabContainerRight.id = 'globalFabContainerRight';
        fabContainerRight.className = 'global-fab-container global-fab-right';

        if (user.uid === ADMIN_UID || user.role === 'admin') {
            // 1. زر إرسال الإشعارات لجميع الأجهزة والعملاء (يمين)
            const broadcastFab = document.createElement('button');
            broadcastFab.id = 'adminBroadcastFab';
            broadcastFab.className = 'floating-btn broadcast-fab';
            broadcastFab.innerHTML = '<i class="fas fa-bullhorn"></i>';
            broadcastFab.title = 'إرسال إشعار فوري لجميع الأجهزة والعملاء';
            broadcastFab.onclick = function () {
                if (typeof openBroadcastModal === 'function') {
                    openBroadcastModal();
                }
            };
            // ملاحظات العملاء: شارة بعدد الجديدة على زر الإشعارات، وفتح صفحتها مباشرة من إشعار
            // "ملاحظة جديدة" (رابطه index.html#feedback)
            setTimeout(function () {
                bcFbRefreshCount();
                bcFbHashCheck();
            }, 1200);

            // 3. زر غرفة المراقبة والأمان (يمين)
            const securityFab = document.createElement('button');
            securityFab.id = 'adminSecurityBtn';
            securityFab.className = 'floating-btn security-fab';
            securityFab.innerHTML = '<i class="fas fa-shield-halved"></i>';
            securityFab.title = 'غرفة المراقبة والأمان';
            securityFab.onclick = function () { window.location.href = 'security-monitor.html'; };

            // 4. زر تقارير المبيعات ولوحة الإدارة (يسار)
            const reportsFab = document.createElement('button');
            reportsFab.id = 'adminReportsBtn';
            reportsFab.className = 'floating-btn reports-fab';
            reportsFab.innerHTML = '<i class="fas fa-chart-pie"></i>';
            reportsFab.title = 'تقارير المبيعات ولوحة الإدارة';
            reportsFab.onclick = function () { window.location.href = 'admin-dashboard.html'; };

            // 5. زر المشتريات والمخزن (يسار)
            const purchasesFab = document.createElement('button');
            purchasesFab.id = 'adminPurchasesBtn';
            purchasesFab.className = 'floating-btn purchases-fab';
            purchasesFab.innerHTML = '<i class="fas fa-boxes-packing"></i>';
            purchasesFab.title = 'لوحة المشتريات والمخزون';
            purchasesFab.onclick = function () { window.location.href = 'purchases.html'; };

            // 6. زر مركز ذكاء العملاء ومستخدمي المشغل (يسار - فوق المشتريات والمبيعات)
            const usersIntelFab = document.createElement('button');
            usersIntelFab.id = 'adminUsersIntelBtn';
            usersIntelFab.className = 'floating-btn users-intel-fab';
            usersIntelFab.innerHTML = '<i class="fas fa-users-gear"></i>';
            usersIntelFab.title = 'قاعدة بيانات العملاء ومستخدمي المشغل';
            usersIntelFab.onclick = function () { openUsersIntelModal(); };

            // إضافة الأزرار للحاويات المخصصة لها
            fabContainerRight.appendChild(broadcastFab);
            // تعديل الموقع كامل من استوديو الميزو، للمدير العام بس (المحرر القديم اتلغى 2026-12-23)
            const ownerStudio = user.uid === ADMIN_UID && !!window.MZContent;
            // زر استوديو الميزو — للمالك فقط
            if (ownerStudio) {
                const studioFab = document.createElement('button');
                studioFab.id = 'adminStudioFab';
                studioFab.className = 'floating-btn studio-fab';
                studioFab.innerHTML = '<i class="fas fa-wand-magic-sparkles"></i>';
                studioFab.title = 'فتح استوديو الميزو';
                studioFab.style.background = 'linear-gradient(135deg, #ffb300, #ff6f00, #e65100)';
                studioFab.style.border = '1.5px solid rgba(255, 224, 130, 0.55)';
                studioFab.style.boxShadow = '0 4px 15px rgba(255, 143, 0, 0.45)';
                studioFab.onclick = function () {
                    var cu = firebase.auth().currentUser; if (!cu || cu.uid !== ADMIN_UID) return;
                    location.href = 'studio.html?from=' + encodeURIComponent(location.pathname.split('/').pop() + location.search);
                };
                fabContainerRight.appendChild(studioFab);
            }
            fabContainerRight.appendChild(securityFab);

            fabContainerLeft.appendChild(reportsFab);
            fabContainerLeft.appendChild(purchasesFab);
            fabContainerLeft.appendChild(usersIntelFab);


        } else if (user.role === 'staff') {
            // زر المندوبين (يسار)
            const staffDashboardBtn = document.createElement('button');
            staffDashboardBtn.id = 'staffDashboardBtn';
            staffDashboardBtn.className = 'floating-btn staff-fab-yellow';
            staffDashboardBtn.innerHTML = '<i class="fas fa-cash-register"></i>';
            staffDashboardBtn.title = 'لوحة المبيعات للمندوبين';
            staffDashboardBtn.onclick = function () { window.location.href = 'staff.html'; };

            fabContainerLeft.appendChild(staffDashboardBtn);
            // زر «تسجيل دخول الخدمة» فوق الأصفر (الحاوية column-reverse: الأحدث يظهر فوق)
            mzLoadDutyFab(fabContainerLeft, user);
        }

        // طباعة الحاويتين في الشاشة
        document.body.appendChild(fabContainerLeft);
        document.body.appendChild(fabContainerRight);

        if (user.uid === ADMIN_UID || user.role === 'admin') {
            applyAdminFabLayout();
            subscribeAdminFabLayout();
        }
    }
}

// duty.js يتحمّل للمناديب بس (الزبون العادي ما يحمّلهوش)، بنفس رقم نسخة ui.js
function mzLoadDutyFab(container, user) {
    if (window.mzDutyFab) { window.mzDutyFab(container, user); return; }
    var v = '';
    var me = document.querySelector('script[src*="ui.js"]');
    var m = me && /[?&]v=([^&]+)/.exec(me.getAttribute('src') || '');
    if (m) v = '?v=' + m[1];
    var s = document.createElement('script');
    s.src = 'duty.js' + v;
    s.onload = function () { if (window.mzDutyFab) window.mzDutyFab(container, user); };
    document.head.appendChild(s);
}

// =========================================================
// ترتيب أزرار المدير العائمة (يتحدد من الاستوديو ← أزرار المدير)
// =========================================================
// الترتيب محفوظ كما تراه العين من الأعلى للأسفل. الحاويات مرتّبة بـ column-reverse،
// فأول عنصر في DOM يظهر في الأسفل؛ التحويل يتم عند التطبيق فقط.
// يُحفظ في siteConfig/adminLayout (الكتابة للمدير وحده في firestore.rules)، فيتبع المدير
// على كل أجهزته، مع نسخة محلية تُطبَّق فوراً قبل وصول فايربيز.
const ADMIN_FAB_LABELS = {
    adminBroadcastFab: { name: 'إرسال الإشعارات', icon: 'fa-bullhorn' },
    adminStudioFab: { name: 'استوديو الميزو', icon: 'fa-wand-magic-sparkles' },
    adminSecurityBtn: { name: 'غرفة المراقبة والأمان', icon: 'fa-shield-halved' },
    adminReportsBtn: { name: 'التقارير ولوحة الإدارة', icon: 'fa-chart-pie' },
    adminPurchasesBtn: { name: 'المشتريات والمخزون', icon: 'fa-boxes-packing' },
    adminUsersIntelBtn: { name: 'مركز العملاء', icon: 'fa-users-gear' }
};
const DEFAULT_ADMIN_FAB_LAYOUT = {
    right: ['adminSecurityBtn', 'adminStudioFab', 'adminBroadcastFab'],
    left: ['adminUsersIntelBtn', 'adminPurchasesBtn', 'adminReportsBtn']
};
let adminFabLayout = null;
let adminFabLayoutUnsub = null;

function readAdminFabLayout() {
    let layout = adminFabLayout;
    if (!layout) {
        try { layout = JSON.parse(localStorage.getItem('almezo_admin_fab_layout') || 'null'); } catch (e) { layout = null; }
    }
    return normalizeAdminFabLayout(layout);
}

/** كل زر معروف يظهر مرة واحدة بالضبط؛ ما ليس في المحفوظ يعود لمكانه الافتراضي. */
function normalizeAdminFabLayout(layout) {
    const known = Object.keys(ADMIN_FAB_LABELS);
    const seen = new Set();
    const clean = { right: [], left: [] };
    ['right', 'left'].forEach(function (side) {
        const list = layout && Array.isArray(layout[side]) ? layout[side] : [];
        list.forEach(function (id) {
            if (known.indexOf(id) !== -1 && !seen.has(id)) { seen.add(id); clean[side].push(id); }
        });
    });
    ['right', 'left'].forEach(function (side) {
        DEFAULT_ADMIN_FAB_LAYOUT[side].forEach(function (id) {
            if (!seen.has(id)) { seen.add(id); clean[side].push(id); }
        });
    });
    return clean;
}

function applyAdminFabLayout() {
    const right = document.getElementById('globalFabContainerRight');
    const left = document.getElementById('globalFabContainer');
    if (!right || !left) return;
    const layout = readAdminFabLayout();
    [['right', right], ['left', left]].forEach(function (pair) {
        // من الأسفل للأعلى داخل column-reverse
        layout[pair[0]].slice().reverse().forEach(function (id) {
            const btn = document.getElementById(id);
            if (btn) pair[1].appendChild(btn);
        });
    });
}

function subscribeAdminFabLayout() {
    if (adminFabLayoutUnsub || typeof db === 'undefined' || !db) return;
    try {
        adminFabLayoutUnsub = db.collection('siteConfig').doc('adminLayout').onSnapshot(function (doc) {
            if (!doc.exists) return;
            const data = doc.data() || {};
            adminFabLayout = normalizeAdminFabLayout({ right: data.right, left: data.left });
            try { localStorage.setItem('almezo_admin_fab_layout', JSON.stringify(adminFabLayout)); } catch (e) { }
            applyAdminFabLayout();
        }, function () { });
    } catch (e) { }
}

// تغيير الترتيب صار من الاستوديو (أداة «أزرار المدير»)، والموقع يطبّقه بس
// =========================================================
// BROADCAST NOTIFICATION MODAL CONTROLLER (UI Integration)
// =========================================================
function injectBroadcastModalHtml() {
    if (document.getElementById('broadcastNotificationModal')) return;

    const modal = document.createElement('div');
    modal.id = 'broadcastNotificationModal';
    modal.className = 'modal';
    modal.style.display = 'none';
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100vw';
    modal.style.height = '100vh';
    modal.style.height = '100dvh';
    modal.style.background = 'rgba(0, 0, 0, 0.8)';
    modal.style.backdropFilter = 'blur(8px)';
    modal.style.webkitBackdropFilter = 'blur(8px)';
    modal.style.zIndex = '999999';
    modal.style.justifyContent = 'center';
    modal.style.alignItems = 'center';
    modal.style.padding = '12px';
    modal.style.boxSizing = 'border-box';
    modal.style.overflow = 'hidden';

    modal.innerHTML = `
        <div class="modal-content broadcast-modal-content">
            <div class="modal-header broadcast-modal-header">
                <h2 class="broadcast-modal-title">
                    <i class="fas fa-bullhorn icon-amber"></i>
                    مركز إرسال الإشعارات لجميع الأجهزة والعملاء
                </h2>
                <span class="close-modal" onclick="closeBroadcastModal()" style="cursor:pointer; font-size: 26px; color: #94a3b8;">&times;</span>
            </div>
            <div class="modal-body broadcast-modal-body">
                <div class="broadcast-tabs">
                    <button type="button" class="broadcast-tab active" id="bcTabSend" onclick="switchBroadcastTab('send')">
                        <i class="fas fa-paper-plane"></i> إرسال إشعار
                    </button>
                    <button type="button" class="broadcast-tab" id="bcTabAuto" onclick="switchBroadcastTab('auto')">
                        <i class="fas fa-robot"></i> الإشعارات التلقائية
                    </button>
                    <button type="button" class="broadcast-tab" id="bcTabInbox" onclick="switchBroadcastTab('inbox')">
                        <i class="fas fa-inbox"></i> الإشعارات الواردة
                        <span class="broadcast-tab-badge hidden" id="bcInboxBadge"></span>
                    </button>
                </div>

                <div id="broadcastInboxView">
                    <div class="bc-inbox-sub">
                        <button type="button" class="bc-sub-tab active" id="bcSubNotif" onclick="switchInboxSub('notif')">
                            <i class="fas fa-bullhorn"></i> إشعارات العملاء
                        </button>
                        <button type="button" class="bc-sub-tab bc-sub-fb" id="bcSubFb" onclick="switchInboxSub('fb')">
                            <i class="fas fa-comment-dots"></i> ملاحظات العملاء
                            <span class="broadcast-tab-badge hidden" id="bcFbBadge"></span>
                        </button>
                    </div>
                    <div id="bcInboxNotifPane">
                        <div class="bc-in-head">
                            <div class="bc-in-intro"><b>كل إشعار وصل للعملاء</b> خلال آخر 30 يوماً (أحدث 10)، ومعه من أرسله وكم شخصاً شاهده وضغط عليه.
                                <small>«🗑 احذفه لدى الجميع» تحت أي إشعار = يختفي من صندوق كل العملاء. «إفراغ صندوقي» = يخفيها من عندك أنت فقط.</small></div>
                            <div class="bc-in-tools">
                                <button type="button" class="bc-mini" onclick="bcInboxLoad(true)" title="تحديث"><i class="fas fa-rotate"></i> تحديث</button>
                                <button type="button" class="bc-mini danger" id="bcInboxClearAll" onclick="window.mzClearAdminInbox && window.mzClearAdminInbox()"><i class="fas fa-broom"></i> إفراغ صندوقي</button>
                            </div>
                        </div>
                        <div class="bc-in-list" id="adminInboxList"></div>
                    </div>
                    <div id="bcInboxFbPane" style="display:none;">
                        <div id="bcFbBody"></div>
                    </div>
                </div>

                <div id="broadcastAutoView" style="display:none;">
                    <div id="bcAutoBody"><div class="empty-state-sm" style="color:#64748b; text-align:center; padding:16px;">جاري التحميل...</div></div>
                </div>

                <div id="broadcastSendView">
                <div class="bc-edit-banner hidden" id="bcEditBanner"></div>
                <div class="broadcast-info-banner">
                    <i class="fas fa-info-circle"></i>
                    <span>يصل فوراً لشريط إشعارات أندرويد (حتى والتطبيق مغلق) بصوت سيرفرات الميزو الخاص، ولكل من يفتح الموقع أو برنامج الكمبيوتر. جرّبه أولاً على جهازك بزر "إرسال تجريبي".</span>
                </div>

                <div class="broadcast-form-grid">
                    <div class="broadcast-field-group">
                        <label for="broadcastNotifType" class="broadcast-label">
                            <i class="fas fa-tag"></i> نوع الإشعار:
                        </label>
                        <select id="broadcastNotifType" class="broadcast-select" onchange="updateBroadcastPreview()">
                            <option value="promo">🔥 عرض خاص وتخفيضات</option>
                            <option value="match">⚽ مباراة قوية</option>
                            <option value="content">🎬 فيلم أو مسلسل جديد</option>
                            <option value="update">🚀 تحديث جديد للتطبيق</option>
                            <option value="product">✨ منتج جديد</option>
                            <option value="general">📢 تنبيه عام وصيانة</option>
                        </select>
                        <small class="bc-field-hint" id="bcTypeHint"></small>
                    </div>

                    <div class="broadcast-field-group">
                        <label for="broadcastNotifTitle" class="broadcast-label">
                            <i class="fas fa-heading"></i> عنوان الإشعار: <span class="bc-count" id="bcTitleCount">0/80</span>
                        </label>
                        <input type="text" id="broadcastNotifTitle" class="broadcast-input" placeholder="مثال: 🔥 خصم 20% على الاشتراك السنوي" maxlength="80" oninput="updateBroadcastPreview()">
                    </div>

                    <div class="broadcast-field-group full-width">
                        <label for="broadcastNotifMessage" class="broadcast-label">
                            <i class="fas fa-comment-dots"></i> نص رسالة الإشعار: <span class="bc-count" id="bcMsgCount">0/400</span>
                        </label>
                        <textarea id="broadcastNotifMessage" class="broadcast-textarea" rows="4" placeholder="اكتب تفاصيل الإشعار هنا... مثال: يتضمن التحديث الجديد سرعة تشغيل فائقة وتحديثات للأفلام والمسلسلات." maxlength="400" oninput="updateBroadcastPreview()"></textarea>
                    </div>

                    <div class="broadcast-field-group full-width">
                        <label class="broadcast-label">
                            <i class="fas fa-image"></i> صورة الإشعار (اختياري - تظهر داخل الموقع والبرنامج):
                        </label>
                        <div class="broadcast-image-row">
                            <input type="file" id="broadcastNotifImageFile" accept="image/*" style="display:none;" onchange="pickBroadcastImage(this)">
                            <button type="button" class="broadcast-img-btn" onclick="document.getElementById('broadcastNotifImageFile').click()">
                                <i class="fas fa-upload"></i> اختر صورة من جهازك
                            </button>
                            <button type="button" class="broadcast-img-btn danger" id="broadcastImgClear" style="display:none;" onclick="clearBroadcastImage()">
                                <i class="fas fa-times"></i> إزالة الصورة
                            </button>
                            <span class="broadcast-img-note" id="broadcastImgNote"></span>
                        </div>
                    </div>

                    <div class="broadcast-field-group full-width">
                        <label class="broadcast-label">
                            <i class="fas fa-clock"></i> وقت الإرسال:
                        </label>
                        <div class="broadcast-schedule-row">
                            <label class="broadcast-radio"><input type="radio" name="bcWhen" value="now" checked onchange="toggleBroadcastSchedule()"> إرسال فوري</label>
                            <label class="broadcast-radio"><input type="radio" name="bcWhen" value="later" onchange="toggleBroadcastSchedule()"> إرسال مجدول</label>
                            <input type="datetime-local" id="broadcastNotifSchedule" class="broadcast-input" style="display:none; max-width:240px;" onchange="bcScheduleHint()" oninput="bcScheduleHint()">
                        </div>
                        <small class="bc-field-hint" id="bcSchedHintManual"></small>
                    </div>

                    <div class="broadcast-field-group full-width">
                        <label for="broadcastNotifActionUrl" class="broadcast-label">
                            <i class="fas fa-link"></i> رابط الوجهة (اختياري - يفتح عند الضغط على الإشعار):
                        </label>
                        <input type="text" id="broadcastNotifActionUrl" class="broadcast-input" placeholder="مثال: https://almezo.store أو https://wa.me/218945772649">
                        <div class="bc-link-chips">
                            <button type="button" class="bc-chip" onclick="bcSetLink('https://almezo.store')">🌐 الموقع</button>
                            <button type="button" class="bc-chip" onclick="bcSetLink('https://wa.me/218945772649')">💬 واتساب الإدارة</button>
                            <button type="button" class="bc-chip" onclick="bcSetLink('')">✖ بلا رابط</button>
                        </div>
                    </div>
                </div>

                <!-- معاينة حية لشكل الإشعار في جهاز العميل -->
                <div class="broadcast-preview-container">
                    <span class="preview-heading"><i class="fas fa-mobile-alt"></i> معاينة شكل الإشعار كما سيظهر في شريط هاتف أو كمبيوتر العميل:</span>
                    <div class="broadcast-preview-card" id="broadcastPreviewCard">
                        <div class="preview-top-row">
                            <div class="preview-app-identity">
                                <img src="photo/logo.ico" alt="ALmEz0" class="preview-app-icon" onerror="this.src='photo/logo-clean.png'">
                                <span class="preview-app-name">سيرفرات الميزو • ALmEz0</span>
                            </div>
                            <span class="preview-badge" id="previewBadge">🚀 تحديث جديد</span>
                            <span class="preview-time">الآن</span>
                        </div>
                        <div class="preview-body-row">
                            <img id="previewImage" class="preview-image" style="display:none;" alt="">
                            <div class="preview-text-block">
                                <h4 id="previewTitle" class="preview-title">تحديث جديد لتطبيق الميزو متاح الآن!</h4>
                                <p id="previewMessage" class="preview-message">يتضمن التحديث الجديد سرعة تشغيل فائقة وتحديثات للأفلام والمسلسلات.</p>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- جدول آخر الإشعارات المرسلة -->
                <div class="broadcast-history-section">
                    <div class="broadcast-history-header">
                        <h4 class="broadcast-history-title"><i class="fas fa-history"></i> المجدولة وآخر ما أرسلته للعملاء</h4>
                        <button type="button" class="btn-refresh-history" onclick="loadBroadcastHistory()" title="تحديث السجل">
                            <i class="fas fa-sync-alt"></i>
                        </button>
                    </div>
                    <div id="broadcastHistoryList" class="broadcast-history-list">
                        <div class="empty-state-sm" style="color: #64748b; text-align: center; padding: 10px;">جاري جلب السجل...</div>
                    </div>
                </div>

                </div>
            </div>

            <div class="modal-footer broadcast-modal-footer">
                <button type="button" class="btn-broadcast-cancel" onclick="closeBroadcastModal()">إلغاء</button>
                <button type="button" id="btnTestBroadcast" class="btn-broadcast-cancel bc-test-btn" onclick="sendBroadcastNotification(true)" title="يصل لحسابك وأجهزتك أنت فقط — للتأكد من الشكل والصوت قبل الإرسال للجميع">
                    <i class="fas fa-flask"></i> إرسال تجريبي لي فقط
                </button>
                <button type="button" id="btnSendBroadcast" class="btn-send-broadcast" onclick="sendBroadcastNotification()">
                    <i class="fas fa-paper-plane"></i> إرسال الإشعار لجميع الأجهزة الآن
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeBroadcastModal();
        }
    });
}

/** التبويبات داخل نافذة الإشعارات: إرسال إشعار بيدك، الإشعارات التلقائية، أو الإشعارات الواردة. */
window.switchBroadcastTab = function (tab) {
    const sendView = document.getElementById('broadcastSendView');
    const inboxView = document.getElementById('broadcastInboxView');
    const tabSend = document.getElementById('bcTabSend');
    const tabInbox = document.getElementById('bcTabInbox');
    const footer = document.querySelector('#broadcastNotificationModal .broadcast-modal-footer');
    const isInbox = tab === 'inbox';
    const isAuto = tab === 'auto';
    const autoView = document.getElementById('broadcastAutoView');
    const tabAuto = document.getElementById('bcTabAuto');
    if (sendView) sendView.style.display = (isInbox || isAuto) ? 'none' : 'block';
    if (inboxView) inboxView.style.display = isInbox ? 'block' : 'none';
    if (autoView) autoView.style.display = isAuto ? 'block' : 'none';
    if (footer) footer.classList.toggle('bc-footer-hidden', isInbox || isAuto);
    if (tabSend) tabSend.classList.toggle('active', !isInbox && !isAuto);
    if (tabInbox) tabInbox.classList.toggle('active', isInbox);
    if (tabAuto) tabAuto.classList.toggle('active', isAuto);
    if (isAuto) loadAutoNotifPanel();
    if (isInbox) {
        bcInboxLoad();
        const badge = document.getElementById('bcInboxBadge');
        if (badge) { badge.classList.add('hidden'); badge.textContent = ''; }
        bcFbRefreshCount();
    }
};

window.openBroadcastModal = function () {
    injectBroadcastModalHtml();
    const modal = document.getElementById('broadcastNotificationModal');
    if (modal) {
        modal.style.display = 'flex';
        switchBroadcastTab('send');
        updateBroadcastPreview();
        loadBroadcastHistory();
        if (window.MizoNotifCenter && window.MizoNotifCenter.unread) {
            window.MizoNotifCenter.unread().then(function (n) {
                const badge = document.getElementById('bcInboxBadge');
                if (!badge) return;
                // + ملاحظات العملاء الجديدة (صفحتها داخل الإشعارات الواردة)
                n = (n || 0) + (window._bcFbNew || 0);
                badge.textContent = n > 9 ? '9+' : String(n);
                badge.classList.toggle('hidden', !n);
            });
        }
        bcFbRefreshCount();
    }
};

window.closeBroadcastModal = function () {
    const modal = document.getElementById('broadcastNotificationModal');
    if (modal) {
        modal.style.display = 'none';
    }
};

function bcStore() {
    return (window.db) || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
}
function bcMyUid() {
    try { const u = firebase.auth().currentUser; return u ? u.uid : ''; } catch (e) { return ''; }
}
function bcDateTime(ms) {
    return ms ? new Date(ms).toLocaleString('ar-LY', { dateStyle: 'short', timeStyle: 'short' }) : '';
}
/** مصدر الإشعار بكلام واضح (للمدير). */
function bcNotifSource(n) {
    if (n.kind === 'admin_test') return '🧪 تجربة لك أنت فقط';
    if (n.kind === 'auto_content') return '🤖 تلقائي · فيلم أو مسلسل';
    if (n.kind === 'auto_match') return '🤖 تلقائي · مباراة';
    if (n.kind === 'app_update') return '🚀 تلقائي · تحديث البرنامج';
    if (n.kind === 'feedback_reply') return '💬 ردّك على ملاحظة عميل';
    if (n.kind === 'subscription_expiry') return '⏳ تنبيه اشتراك';
    if (n.auto) return '🤖 تلقائي';
    return '✍️ أرسلته من اللوحة';
}
function bcNotifAudience(n) {
    return n.targetUid ? '👤 لك أنت فقط' : '👥 لكل العملاء';
}
const BC_TYPE_ICON = { promo: 'fa-fire', update: 'fa-rocket', product: 'fa-wand-magic-sparkles', match: 'fa-futbol', content: 'fa-film', general: 'fa-bullhorn' };

// ---------------------------------------------------------------- الإشعارات الواردة (صندوق المدير)
// نفس الإشعارات اللي تظهر في صندوق العملاء (أحدث 10 خلال 30 يوم)، مع مصدر كل واحد وكم شافه، وأزرار واضحة.
let bcInboxCache = [];

window.bcInboxLoad = async function (force) {
    const box = document.getElementById('adminInboxList');
    const C = window.MizoNotifCenter;
    if (!box || !C) return;
    if (!C.fetch) { if (C.renderInto) C.renderInto(box); return; }
    if (!bcInboxCache.length || force) box.innerHTML = '<div class="bc-auto-loading"><i class="fas fa-spinner fa-spin"></i> جاري جلب الإشعارات...</div>';
    try {
        const r = await C.fetch();
        window.mzAdminInboxPaint(r.list, r.seen);
        if (r.list.length && C.markSeen) C.markSeen(r.list[0].timestamp || Date.now());
    } catch (e) {
        box.innerHTML = '<div class="bc-auto-warn">تعذر جلب الإشعارات: ' + bcEsc(e.message || '') + '</div>';
    }
};

/** يرسم صندوق المدير (تستدعيه firebase-config.js أيضاً بعد الحذف أو التفضية). */
window.mzAdminInboxPaint = function (list, seen) {
    const box = document.getElementById('adminInboxList');
    if (!box) return;
    bcInboxCache = list || [];
    if (!box.dataset.bound) {
        box.dataset.bound = '1';
        box.addEventListener('click', bcInboxClick);
    }
    if (!bcInboxCache.length) {
        box.innerHTML = '<div class="bc-in-empty"><i class="fas fa-inbox"></i><b>صندوقك فارغ</b><span>الإشعارات الجديدة التي تُرسل إلى العملاء تظهر هنا.</span></div>';
        return;
    }
    box.innerHTML = bcInboxCache.map((n) => {
        const isNew = (n.timestamp || 0) > (seen || 0);
        const img = n.image ? `<img class="bc-in-img" src="${bcEsc(n.image)}" alt="" loading="lazy" onerror="this.remove()">` : '';
        const link = /^https?:\/\//i.test(n.actionUrl || '') ? n.actionUrl : '';
        const stats = n.targetUid ? '' : `<button type="button" class="bc-in-stat" data-act="viewers" data-id="${bcEsc(n.id)}" title="من شاهده">👁 ${bcNum(n.seenCount)} شاهدوه · 👆 ${bcNum(n.clickCount)} ضغطوا</button>`;
        return `<div class="bc-in-item${isNew ? ' is-new' : ''}">
            <div class="bc-in-top">
                <span class="bc-in-ic t-${bcEsc(n.type || 'general')}"><i class="fas ${BC_TYPE_ICON[n.type] || 'fa-bullhorn'}"></i></span>
                <div class="bc-in-meta">
                    <div class="bc-in-badges"><span class="bc-badge">${bcEsc(bcNotifSource(n))}</span><span class="bc-badge muted">${bcNotifAudience(n)}</span>${isNew ? '<span class="bc-badge new">جديد</span>' : ''}</div>
                    <small>${bcEsc(bcDateTime(n.timestamp))}</small>
                </div>
            </div>
            <div class="bc-in-title">${bcEsc(n.title || '')}</div>
            ${img}
            <div class="bc-in-msg">${bcEsc(n.message || '')}</div>
            ${link ? `<a class="bc-in-link" href="${bcEsc(link)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-link"></i> ${bcEsc(link.length > 48 ? link.slice(0, 48) + '…' : link)}</a>` : ''}
            <div class="bc-in-acts">
                ${stats}
                <button type="button" class="bc-mini" data-act="reuse" data-id="${bcEsc(n.id)}" title="ينسخ العنوان والنص والصورة إلى نموذج الإرسال"><i class="fas fa-copy"></i> انسخه لإشعار جديد</button>
                <button type="button" class="bc-mini danger" data-act="del" data-id="${bcEsc(n.id)}"><i class="fas fa-trash"></i> احذفه لدى الجميع</button>
            </div>
        </div>`;
    }).join('');
};

async function bcInboxClick(ev) {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.dataset.id || '';
    const n = bcInboxCache.find((x) => x.id === id);
    if (btn.dataset.act === 'viewers') { if (typeof openNotificationViewers === 'function') openNotificationViewers(id); return; }
    if (btn.dataset.act === 'reuse') { if (n) bcFillForm(n, ''); return; }
    if (btn.dataset.act === 'del') {
        if (!bcArm(btn, 'اضغط مرة ثانية: يُحذف لدى كل العملاء')) return;
        const done = bcSpin(btn, 'جاري الحذف...');
        try {
            await bcStore().collection('broadcast_notifications').doc(id).delete();
            showToast('🗑 حُذف الإشعار من صندوق كل العملاء', 'success');
            bcInboxCache = bcInboxCache.filter((x) => x.id !== id);
            bcInboxLoad();
            loadBroadcastHistory();
        } catch (e) {
            done();
            showToast('تعذر الحذف: ' + (e.message || 'خطأ في الاتصال'), 'error');
        }
    }
}

// ---------------------------------------------------------------- نموذج الإرسال بيدك
const BC_TYPE_HINT = {
    promo: 'العميل الذي كتم «العروض» في إعداداته يجده في صندوق الإشعارات فقط، بلا صوت ولا نافذة منبثقة.',
    match: 'العميل الذي كتم «المباريات» في إعداداته يجده في صندوق الإشعارات فقط، بلا صوت ولا نافذة منبثقة.',
    content: 'العميل الذي كتم «الأفلام والمسلسلات» في إعداداته يجده في صندوق الإشعارات فقط، بلا صوت ولا نافذة منبثقة.',
    update: 'يصل إلى كل العملاء دائماً (لا يمكن كتمه).',
    product: 'العميل الذي كتم «العروض» في إعداداته يجده في صندوق الإشعارات فقط، بلا صوت ولا نافذة منبثقة.',
    general: 'يصل إلى كل العملاء دائماً (لا يمكن كتمه).'
};
let bcEditId = '';        // إشعار مجدول يتعدّل الآن
let bcEditAt = 0;
let bcSending = false;

window.updateBroadcastPreview = function () {
    const typeEl = document.getElementById('broadcastNotifType');
    const titleEl = document.getElementById('broadcastNotifTitle');
    const msgEl = document.getElementById('broadcastNotifMessage');

    const badgeEl = document.getElementById('previewBadge');
    const previewTitle = document.getElementById('previewTitle');
    const previewMessage = document.getElementById('previewMessage');

    if (!typeEl || !badgeEl || !previewTitle || !previewMessage) return;

    const type = typeEl.value;
    const typeLabels = {
        'match': '⚽ مباراة قوية',
        'content': '🎬 جديد الأفلام',
        'update': '🚀 تحديث جديد',
        'promo': '🔥 عرض خاص',
        'product': '✨ منتج جديد',
        'general': '📢 تنبيه عام'
    };

    badgeEl.innerText = typeLabels[type] || '📢 إشعار';
    previewTitle.innerText = (titleEl && titleEl.value.trim()) || 'سيرفرات الميزو - ALmEz0';
    previewMessage.innerText = (msgEl && msgEl.value.trim()) || 'معاينة نص الإشعار كما سيظهر في شريط إشعارات هاتف وجهاز العميل...';

    const hint = document.getElementById('bcTypeHint');
    if (hint) hint.textContent = BC_TYPE_HINT[type] || '';
    const tc = document.getElementById('bcTitleCount');
    if (tc && titleEl) tc.textContent = titleEl.value.length + '/' + (titleEl.maxLength > 0 ? titleEl.maxLength : 80);
    const mc = document.getElementById('bcMsgCount');
    if (mc && msgEl) mc.textContent = msgEl.value.length + '/' + (msgEl.maxLength > 0 ? msgEl.maxLength : 400);

    const previewImg = document.getElementById('previewImage');
    if (previewImg) {
        if (window._broadcastImageData) {
            previewImg.src = window._broadcastImageData;
            previewImg.style.display = 'block';
        } else {
            previewImg.removeAttribute('src');
            previewImg.style.display = 'none';
        }
    }
};

window.bcSetLink = function (url) {
    const el = document.getElementById('broadcastNotifActionUrl');
    if (el) { el.value = url; el.focus(); }
};

/** ساعة ليبيا لوقت معيّن (0–23). */
function bcLibyaHour(ms) {
    return Number(new Date(ms).toLocaleString('en-US', { timeZone: 'Africa/Tripoli', hour: 'numeric', hour12: false })) % 24;
}

/** تحت خانة الوقت: متى يوصل بالضبط بتوقيت ليبيا، وتنبيه لو في ساعات الراحة. */
window.bcScheduleHint = function () {
    const el = document.getElementById('bcSchedHintManual');
    const input = document.getElementById('broadcastNotifSchedule');
    const later = document.querySelector('input[name="bcWhen"]:checked');
    if (!el) return;
    if (!later || later.value !== 'later' || !input || !input.value) { el.textContent = ''; el.className = 'bc-field-hint'; return; }
    const at = new Date(input.value).getTime();
    if (!at || isNaN(at)) { el.textContent = ''; return; }
    const h = bcLibyaHour(at);
    const lyTime = new Date(at).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: 'numeric', minute: '2-digit' });
    if (at < Date.now() + 60000) { el.className = 'bc-field-hint bad'; el.textContent = '⚠️ هذا الوقت مضى. اختر وقتاً بعد دقيقة على الأقل.'; return; }
    el.className = 'bc-field-hint' + (h < 10 ? ' bad' : ' ok');
    el.textContent = 'يصل ' + lyTime + ' بتوقيت ليبيا' + (h < 10 ? ' — ⚠️ هذا في ساعات راحة الناس (من 12 ليلاً إلى 10 صباحاً)، والأفضل اختيار وقت آخر.' : '.');
};

// صورة الإشعار: تُصغَّر وتُضغط في المتصفح ثم تُحفظ داخل وثيقة الإشعار نفسها، فلا نحتاج خدمة
// تخزين مدفوعة. الحد الأقصى لوثيقة Firestore ميجابايت واحد، ونبقى تحت 150 كيلوبايت.
window._broadcastImageData = '';

window.pickBroadcastImage = function (input) {
    const file = input && input.files && input.files[0];
    const note = document.getElementById('broadcastImgNote');
    if (!file) return;
    if (!/^image\//.test(file.type)) {
        showToast('اختر ملف صورة', 'warning');
        return;
    }
    if (note) note.textContent = 'جاري تجهيز الصورة...';
    const reader = new FileReader();
    reader.onload = function () {
        const img = new Image();
        img.onload = function () {
            const maxW = 900;
            const scale = Math.min(1, maxW / img.width);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            let quality = 0.82, data = canvas.toDataURL('image/jpeg', quality);
            while (data.length > 150000 && quality > 0.35) {
                quality -= 0.12;
                data = canvas.toDataURL('image/jpeg', quality);
            }
            if (data.length > 150000) {
                if (note) note.textContent = '';
                showToast('الصورة كبيرة جداً، جرّب صورة أصغر', 'error');
                return;
            }
            bcSetImage(data, 'تم تجهيز الصورة (' + Math.round(data.length / 1024) + ' كيلوبايت)');
        };
        img.onerror = function () {
            if (note) note.textContent = '';
            showToast('تعذر قراءة الصورة', 'error');
        };
        img.src = reader.result;
    };
    reader.onerror = function () {
        if (note) note.textContent = '';
        showToast('تعذر قراءة الملف', 'error');
    };
    reader.readAsDataURL(file);
    input.value = '';
};

function bcSetImage(data, noteText) {
    window._broadcastImageData = data || '';
    const clearBtn = document.getElementById('broadcastImgClear');
    if (clearBtn) clearBtn.style.display = data ? '' : 'none';
    const note = document.getElementById('broadcastImgNote');
    if (note) note.textContent = data ? (noteText || '') : '';
    updateBroadcastPreview();
}

window.clearBroadcastImage = function () {
    bcSetImage('', '');
};

window.toggleBroadcastSchedule = function () {
    const later = document.querySelector('input[name="bcWhen"]:checked');
    const input = document.getElementById('broadcastNotifSchedule');
    const isLater = later && later.value === 'later';
    if (input) {
        input.style.display = isLater ? '' : 'none';
        if (isLater && !input.value) {
            const d = new Date(Date.now() + 60 * 60 * 1000);
            d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
            input.value = d.toISOString().slice(0, 16);
        }
    }
    bcSendLabel();
    bcScheduleHint();
};

/** نص زر الإرسال حسب الحالة (فوري / مجدول / تعديل مجدول). */
function bcSendLabel() {
    const btn = document.getElementById('btnSendBroadcast');
    if (!btn || bcSending) return;
    const later = document.querySelector('input[name="bcWhen"]:checked');
    const isLater = later && later.value === 'later';
    btn.innerHTML = bcEditId
        ? (isLater ? '<i class="fas fa-check"></i> احفظ التعديل' : '<i class="fas fa-paper-plane"></i> أرسله الآن بدل موعده')
        : (isLater ? '<i class="fas fa-clock"></i> جدولة الإشعار' : '<i class="fas fa-paper-plane"></i> إرسال الإشعار لجميع الأجهزة الآن');
}

/** datetime-local بتوقيت الجهاز */
function bcLocalInput(ms) {
    const d = new Date(ms);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
}

/**
 * يعبّي النموذج من إشعار سابق. editId = إشعار مجدول يتعدّل (يُحفظ في نفس الوثيقة)،
 * وإلا نسخة لإشعار جديد.
 */
function bcFillForm(n, editId) {
    switchBroadcastTab('send');
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const typeEl = document.getElementById('broadcastNotifType');
    if (typeEl) typeEl.value = BC_TYPE_HINT[n.type] ? n.type : 'general';
    set('broadcastNotifTitle', String(n.title || '').slice(0, 80));
    set('broadcastNotifMessage', String(n.message || '').slice(0, 400));
    set('broadcastNotifActionUrl', n.actionUrl || '');
    const img = /^data:image\//.test(n.image || '') || /^https:\/\//i.test(n.image || '') ? n.image : '';
    bcSetImage(img, img ? 'صورة الإشعار الأصلي' : '');
    bcEditId = editId || '';
    bcEditAt = editId ? Number(n.scheduledFor || n.timestamp) || 0 : 0;
    const later = document.querySelector('input[name="bcWhen"][value="' + (editId ? 'later' : 'now') + '"]');
    if (later) later.checked = true;
    if (editId && bcEditAt) set('broadcastNotifSchedule', bcLocalInput(bcEditAt));
    toggleBroadcastSchedule();
    bcEditBanner();
    updateBroadcastPreview();
    const top = document.querySelector('#broadcastNotificationModal .broadcast-modal-body');
    if (top) top.scrollTop = 0;
    showToast(editId ? '✏️ عدّل الإشعار المجدول ثم اضغط «احفظ التعديل»' : '📋 نُسخ إلى النموذج. عدّل ما تريد ثم أرسله', 'info', 4000);
}

function bcEditBanner() {
    const el = document.getElementById('bcEditBanner');
    if (!el) return;
    if (!bcEditId) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    el.classList.remove('hidden');
    el.innerHTML = '<i class="fas fa-pen"></i> <span>أنت تعدّل إشعاراً مجدولاً في <b>' + bcEsc(bcDateTime(bcEditAt)) + '</b>. يُحفظ التعديل في الإشعار نفسه.</span>' +
        '<button type="button" class="bc-mini" onclick="bcCancelEdit()"><i class="fas fa-xmark"></i> إلغاء التعديل</button>';
}

window.bcCancelEdit = function () {
    bcEditId = ''; bcEditAt = 0;
    bcClearForm();
    bcEditBanner();
    toggleBroadcastSchedule();
};

function bcClearForm() {
    ['broadcastNotifTitle', 'broadcastNotifMessage', 'broadcastNotifActionUrl'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
    clearBroadcastImage();
    updateBroadcastPreview();
}

window.sendBroadcastNotification = async function (testOnly) {
    testOnly = testOnly === true;
    if (bcSending) return;
    const titleEl = document.getElementById('broadcastNotifTitle');
    const msgEl = document.getElementById('broadcastNotifMessage');
    const typeEl = document.getElementById('broadcastNotifType');
    const urlEl = document.getElementById('broadcastNotifActionUrl');
    const sendBtn = document.getElementById('btnSendBroadcast');
    const testBtn = document.getElementById('btnTestBroadcast');

    const title = titleEl ? titleEl.value.trim() : '';
    const message = msgEl ? msgEl.value.trim() : '';
    const type = typeEl ? typeEl.value : 'general';
    const actionUrl = urlEl ? urlEl.value.trim() : '';

    if (!title) {
        showToast('يرجى كتابة عنوان الإشعار', 'warning');
        if (titleEl) titleEl.focus();
        return;
    }

    if (!message) {
        showToast('يرجى كتابة نص رسالة الإشعار', 'warning');
        if (msgEl) msgEl.focus();
        return;
    }

    // الرابط يُفتح عند الضغط على الإشعار في أجهزة العملاء: http/https فقط
    if (actionUrl && !/^https?:\/\/[^\s]+$/i.test(actionUrl)) {
        showToast('رابط الإشعار يجب أن يبدأ بـ https:// أو http://', 'warning');
        if (urlEl) urlEl.focus();
        return;
    }

    // وقت الإرسال: فوري أو مجدول (التجربة لجهازك فورية دائماً، مهما كان الاختيار)
    const whenEl = document.querySelector('input[name="bcWhen"]:checked');
    const isScheduled = !testOnly && !!whenEl && whenEl.value === 'later';
    let sendAt = 0;
    if (isScheduled) {
        const schedEl = document.getElementById('broadcastNotifSchedule');
        sendAt = schedEl && schedEl.value ? new Date(schedEl.value).getTime() : 0;
        if (!sendAt || isNaN(sendAt)) {
            showToast('حدد تاريخ ووقت الإرسال', 'warning');
            if (schedEl) schedEl.focus();
            return;
        }
        if (sendAt < Date.now() + 60000) {
            showToast('اختر وقتاً بعد دقيقة على الأقل من الآن', 'warning');
            return;
        }
    }

    const meUser = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
    if (testOnly && !meUser) { showToast('سجّل دخولك أولاً', 'warning'); return; }

    const quiet = bcLibyaHour(isScheduled ? sendAt : Date.now()) < 10;
    const whenText = testOnly ? 'سيصل هذا الإشعار لحسابك وأجهزتك أنت فقط للتجربة' : isScheduled
        ? 'سيُرسل هذا الإشعار تلقائياً لكل العملاء في ' + bcDateTime(sendAt)
        : (bcEditId ? 'سيُلغى موعده ويُرسل الآن' : 'سيتم إرسال هذا الإشعار فوراً') + ' لجميع أجهزة وعملاء سيرفرات الميزو';
    const quietText = !testOnly && quiet ? '\n\n⚠️ هذا الوقت في ساعات راحة الناس (من 12 ليلاً إلى 10 صباحاً بتوقيت ليبيا).' : '';
    const confirmed = testOnly || await showConfirm(`${whenText} («${title}»).${quietText}\n\nهل تريد المتابعة؟`, {
        title: bcEditId ? 'تأكيد تعديل الإشعار المجدول' : isScheduled ? 'تأكيد جدولة الإشعار' : 'تأكيد إرسال الإشعار',
        okText: bcEditId && isScheduled ? 'نعم، احفظ' : isScheduled ? 'نعم، جدوله' : 'نعم، أرسل الآن', danger: false
    });
    if (!confirmed) return;

    bcSending = true;
    const busyBtn = testOnly ? testBtn : sendBtn;
    if (sendBtn) sendBtn.disabled = true;
    if (testBtn) testBtn.disabled = true;
    if (busyBtn) busyBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + (testOnly ? 'جاري الإرسال لجهازك...' : isScheduled ? 'جاري الحفظ...' : 'جاري الإرسال لجميع الأجهزة...');

    try {
        const currentUser = meUser;
        const firestore = bcStore();
        if (!firestore) throw new Error('Firestore not initialized');
        const col = firestore.collection('broadcast_notifications');

        // تعديل إشعار مجدول: يتحفظ في نفس الوثيقة لو لسه ما انبعثش (المرسل المجدول ممكن سبقنا)
        if (bcEditId && !testOnly) {
            const ref = col.doc(bcEditId);
            await firestore.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists || (snap.data() || {}).pending !== true) throw new Error('أُرسل هذا الإشعار أو حُذف، فلا يمكن تعديله.');
                if (isScheduled) {
                    tx.update(ref, { type, title, message, actionUrl, image: window._broadcastImageData || '', scheduledFor: sendAt, timestamp: sendAt, editedAt: Date.now() });
                } else {
                    tx.delete(ref);   // «ابعثه الآن»: إشعار جديد ينبعث فوراً بدل المجدول
                }
            });
            if (isScheduled) {
                showToast('✔ حُفظ التعديل. يصل ' + bcDateTime(sendAt), 'success', 5000);
                bcEditId = ''; bcEditAt = 0;
                bcClearForm(); bcEditBanner();
                loadBroadcastHistory();
                return;
            }
            bcEditId = ''; bcEditAt = 0; bcEditBanner();
        }

        const notifDoc = {
            type: type,
            title: title,
            message: message,
            actionUrl: actionUrl,
            timestamp: Date.now(),
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            senderUid: currentUser ? currentUser.uid : 'admin',
            active: true,
            // فارغ = إشعار عام للجميع. الإشعار الشخصي يحمل معرّف صاحبه (تنبيه اشتراك، أو تجربة المدير)
            targetUid: testOnly && currentUser ? currentUser.uid : '',
            image: window._broadcastImageData || '',
            // المجدول: لا يظهر للعملاء إلا بعد أن ترسله الدالة المجدولة في وقته
            scheduledFor: isScheduled ? sendAt : 0,
            pending: isScheduled
        };
        if (isScheduled) notifDoc.timestamp = sendAt;
        if (testOnly) notifDoc.kind = 'admin_test';
        await col.add(notifDoc);

        if (testOnly) {
            showToast('🧪 أُرسل لجهازك فقط — تحقق من الشكل والصوت ثم أرسله للجميع', 'success', 6000);
            loadBroadcastHistory();
            return;
        }

        if (isScheduled) {
            showAlert('سيُرسل الإشعار تلقائياً في موعده المحدد، حتى لو كانت لوحة الإدارة مغلقة. تستطيع تعديله أو إلغاءه من «المجدولة» في الأسفل قبل موعده.', 'success', 'تمت الجدولة بنجاح! ⏰');
        } else {
            showAlert('يصل فوراً إلى شريط إشعارات أجهزة أندرويد حتى والتطبيق مغلق، ويظهر لكل من يفتح الموقع أو برنامج الكمبيوتر الآن. (أجهزة أندرويد بلا خدمات Google Play تستلمه خلال 15 دقيقة.)', 'success', 'تم الإرسال بنجاح! 📢');
        }
        bcClearForm();
        loadBroadcastHistory();
    } catch (err) {
        console.error('Failed to send broadcast notification:', err);
        showAlert('فشل إرسال الإشعار: ' + (err.message || 'خطأ في الاتصال'), 'error');
    } finally {
        bcSending = false;
        if (sendBtn) sendBtn.disabled = false;
        if (testBtn) { testBtn.disabled = false; testBtn.innerHTML = '<i class="fas fa-flask"></i> إرسال تجريبي لي فقط'; }
        bcSendLabel();
    }
};

// ---------------------------------------------------------------- المجدولة وآخر ما أُرسل
// الإشعارات العامة فقط (+ تجاربك)؛ الإشعارات الشخصية للعملاء (تنبيه اشتراك، رد على ملاحظة) ما تظهرش هنا.
let bcHistCache = [];

window.loadBroadcastHistory = async function () {
    const listContainer = document.getElementById('broadcastHistoryList');
    if (!listContainer) return;
    if (!listContainer.dataset.bound) {
        listContainer.dataset.bound = '1';
        listContainer.addEventListener('click', bcHistClick);
    }
    try {
        const firestore = bcStore();
        if (!firestore) return;
        const col = firestore.collection('broadcast_notifications');
        const uid = bcMyUid();
        const [pub, mine] = await Promise.all([
            col.where('targetUid', '==', '').orderBy('timestamp', 'desc').limit(20).get(),
            uid ? col.where('targetUid', '==', uid).orderBy('timestamp', 'desc').limit(5).get().catch(() => null) : Promise.resolve(null)
        ]);
        const items = [];
        pub.forEach((doc) => items.push(Object.assign({ id: doc.id }, doc.data())));
        if (mine) mine.forEach((doc) => { const d = doc.data(); if (d.kind === 'admin_test') items.push(Object.assign({ id: doc.id }, d)); });
        items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        bcHistCache = items;
        const pending = items.filter((x) => x.pending === true && x.active !== false).sort((a, b) => (a.scheduledFor || a.timestamp) - (b.scheduledFor || b.timestamp));
        const sent = items.filter((x) => x.pending !== true).slice(0, 15);
        if (!items.length) {
            listContainer.innerHTML = '<div class="empty-state-sm" style="color: #64748b; text-align: center; padding: 10px;">لا توجد إشعارات مرسلة سابقة</div>';
            return;
        }
        const row = (d) => {
            const isPending = d.pending === true;
            // أيقونة النوع، إلا لو العنوان نفسه يبدأ برمز (ما نكرروش 🎬 🎬)
            const typeIcon = /^[\u0600-\u06FFA-Za-z0-9«"]/.test(String(d.title || '')) ? ({ update: '🚀', promo: '🔥', product: '✨', match: '⚽', content: '🎬' }[d.type] || '📢') + ' ' : '';
            const state = isPending
                ? `<span class="notif-state pending">⏰ يصل ${bcEsc(bcDateTime(d.scheduledFor || d.timestamp))}</span>`
                : (d.targetUid ? '<span class="notif-state">🧪 تجربة لك أنت فقط</span>'
                    : `<button type="button" class="notif-state seen" data-act="viewers" data-id="${bcEsc(d.id)}" title="من شاهده">👁️ ${bcNum(d.seenCount)} شاهدوه · ${bcNum(d.clickCount)} ضغطوا</button>`);
            const acts = isPending
                ? `<button type="button" class="bc-mini" data-act="edit" data-id="${bcEsc(d.id)}"><i class="fas fa-pen"></i> عدّل</button>
                   <button type="button" class="bc-mini danger" data-act="del" data-id="${bcEsc(d.id)}"><i class="fas fa-ban"></i> ألغِ الجدولة</button>`
                : `<button type="button" class="bc-mini" data-act="reuse" data-id="${bcEsc(d.id)}" title="ينسخ العنوان والنص والصورة إلى نموذج الإرسال"><i class="fas fa-copy"></i> انسخه</button>
                   <button type="button" class="bc-mini danger" data-act="del" data-id="${bcEsc(d.id)}"><i class="fas fa-trash"></i> احذفه</button>`;
            const msg = String(d.message || '');
            return `<div class="history-notif-item${isPending ? ' is-pending' : ''}">
                <div class="history-notif-info">
                    <span class="history-notif-title">${typeIcon}${bcEsc(d.title || '')}</span>
                    <span class="history-notif-time">${isPending ? '' : bcEsc(bcDateTime(d.timestamp)) + ' · '}${bcEsc(bcNotifSource(d))} | ${bcEsc(msg.substring(0, 60))}${msg.length > 60 ? '…' : ''}</span>
                    ${state}
                </div>
                <div class="history-notif-acts">${acts}</div>
            </div>`;
        };
        let html = '';
        if (pending.length) html += '<div class="bc-hist-group">⏰ مجدولة تنتظر وقتها، وتستطيع تعديلها أو إلغاءها</div>' + pending.map(row).join('');
        if (sent.length) html += '<div class="bc-hist-group">📜 آخر ما أُرسل، و«احذفه» يزيله من صندوق كل العملاء</div>' + sent.map(row).join('');
        listContainer.innerHTML = html;
    } catch (err) {
        console.error('Failed to load broadcast history:', err);
        listContainer.innerHTML = '<div class="empty-state-sm" style="color: #ef4444; text-align: center; padding: 10px;">تعذر تحميل السجل</div>';
    }
};

async function bcHistClick(ev) {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.dataset.id || '';
    const d = bcHistCache.find((x) => x.id === id);
    const act = btn.dataset.act;
    if (act === 'viewers') { if (typeof openNotificationViewers === 'function') openNotificationViewers(id); return; }
    if (!d) return;
    if (act === 'reuse') { bcFillForm(d, ''); return; }
    if (act === 'edit') { bcFillForm(d, id); return; }
    if (act === 'del') {
        const isPending = d.pending === true;
        if (!bcArm(btn, isPending ? 'اضغط مرة ثانية للإلغاء' : 'اضغط مرة ثانية: يُحذف لدى الجميع')) return;
        const done = bcSpin(btn, '...');
        try {
            await bcStore().collection('broadcast_notifications').doc(id).delete();
            if (bcEditId === id) bcCancelEdit();
            showToast(isPending ? 'تم إلغاء الإشعار المجدول' : '🗑 حُذف الإشعار من صندوق كل العملاء', 'success');
            loadBroadcastHistory();
            if (typeof window.mzRefreshBellNotifs === 'function') window.mzRefreshBellNotifs();
            if (document.getElementById('adminInboxList')) bcInboxLoad();
        } catch (e) {
            done();
            showToast('تعذر الحذف: ' + (e.message || 'خطأ في الاتصال'), 'error');
        }
    }
}

// للتوافق مع أي زر قديم
window.deleteBroadcastNotification = async function (docId) {
    if (!docId) return;
    if (!(await showConfirm('سيُحذف هذا الإشعار من صندوق كل العملاء. متأكد؟', { title: 'حذف الإشعار' }))) return;
    try {
        await bcStore().collection('broadcast_notifications').doc(docId).delete();
        showToast('تم حذف الإشعار', 'info');
        loadBroadcastHistory();
        if (typeof window.mzRefreshBellNotifs === 'function') window.mzRefreshBellNotifs();
        if (document.getElementById('adminInboxList')) bcInboxLoad();
    } catch (e) {
        showToast('تعذر حذف الإشعار: ' + (e.message || 'خطأ في الاتصال'), 'error');
    }
};

// =========================================================
// الإشعارات التلقائية — لوحة المدير (2026-12-23)
// =========================================================
// كل شيء يعمل من السيرفر (functions/notifications.js) حتى ولوحة الإدارة والمشغل مغلقان.
// خمس صفحات: اليوم · قائمة الانتظار · الجدول · السيرفرات · القواعد.
// اختيار المدير هو الأساس (يختار عمل كل خانة، يحذف، يعدّل النص، يبعث الآن)، والنظام يختار وحده لما المدير ما يختارش.
// الأزرار كلها بـ data-act ومستمع واحد (لا onclick فيه نصوص أو مفاتيح، فلا مشاكل هروب).
function bcFns() {
    try { return window.functions || (typeof firebase !== 'undefined' && firebase.functions ? firebase.functions() : null); } catch (e) { return null; }
}
async function bcAutoCall(action, extra) {
    const fns = bcFns();
    if (!fns) throw new Error('خدمة السيرفر غير متاحة في هذه الصفحة');
    const res = await fns.httpsCallable('adminAutoNotif', { timeout: 300000 })(Object.assign({ action: action }, extra || {}));
    return (res && res.data) || {};
}
function bcEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
const BC_SERVERS = [['001', 'سيرفر اكس'], ['002', 'سيرفر نوفا'], ['003', 'سيرفر مارفل'], ['004', 'سيرفر مافين'], ['005', 'سيرفر ميجا'], ['006', 'سيرفر نينجا'], ['007', 'سيرفر MH']];
const BC_MAX_SOURCES = 7;

let bcAuto = null;            // آخر بيانات من السيرفر (upcoming)
let bcAutoTab = 'today';      // today | queue | sched | servers | rules
let bcQueueFilter = 'all';    // all | movie | series
let bcPickSlot = '';          // المدير ضغط «اختار أنت» لخانة: القائمة تعرض زر «📌 لهذي الخانة»
let bcEditKey = '';           // العمل اللي نصه يتعدل الآن
let bcPreparedKey = '';       // الإشعار المجهز للإرسال الآن
let bcBusy = false;

/** ضغطتان للأفعال المهمة: الأولى تطلب التأكيد (6 ثواني)، الثانية تنفّذ. */
function bcArm(btn, label) {
    const now = Date.now();
    if (btn.dataset.armed && now - Number(btn.dataset.armed) < 6000) { delete btn.dataset.armed; return true; }
    btn.dataset.armed = String(now);
    if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-triangle-exclamation"></i> ' + label;
    btn.classList.add('bc-armed');
    setTimeout(() => {
        if (btn.dataset.armed && Date.now() - Number(btn.dataset.armed) >= 5900) {
            delete btn.dataset.armed; btn.innerHTML = btn.dataset.label; btn.classList.remove('bc-armed');
        }
    }, 6100);
    return false;
}
function bcSpin(btn, text) {
    if (!btn) return () => {};
    const old = btn.dataset.label || btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + text;
    return () => { btn.disabled = false; btn.innerHTML = old; btn.classList.remove('bc-armed'); delete btn.dataset.armed; delete btn.dataset.label; };
}
function bcErr(e) {
    const m = (e && e.message) || '';
    if (/not-found|NOT_FOUND|internal/i.test(m) && !/[\u0600-\u06FF]/.test(m)) return 'تعذّر الاتصال بخدمة الإشعارات التلقائية. أعد المحاولة بعد قليل.';
    return m || 'حدث خطأ. أعد المحاولة.';
}

// ---------- أدوات العرض
function bcHm(t) {
    const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}
function bcHmStr(n) {
    return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
}
/** «3:00 عصراً» */
function bcHmAr(t) {
    const n = bcHm(t);
    if (n < 0) return t;
    const h = Math.floor(n / 60), m = n % 60;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + String(m).padStart(2, '0') + (h < 12 ? ' صباحاً' : h < 15 ? ' ظهراً' : h < 18 ? ' عصراً' : h < 20 ? ' مساءً' : ' ليلاً');
}
function bcClock(ms) {
    return new Date(ms).toLocaleTimeString('ar-LY', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Tripoli' });
}
/** وقت بتوقيت ليبيا مع اليوم إن لم يكن اليوم */
function bcWhen(ms) {
    const opts = { timeZone: 'Africa/Tripoli' };
    const day = new Date(ms).toLocaleDateString('en-CA', opts);
    const today = new Date().toLocaleDateString('en-CA', opts);
    const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', opts);
    const pre = day === today ? '' : day === tomorrow ? 'غداً ' : new Date(ms).toLocaleDateString('ar-LY', Object.assign({ weekday: 'long', day: 'numeric', month: 'numeric' }, opts)) + ' ';
    return pre + bcClock(ms);
}
function bcAgo(ms) {
    if (!ms) return '';
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return 'الآن';
    if (m < 60) return 'قبل ' + bcArN(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    const h = Math.round(m / 60);
    if (h < 24) return 'قبل ' + bcArN(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    return 'قبل ' + bcArN(Math.round(h / 24), 'يوم', 'يومين', 'أيام', 'يوماً');
}
/** العدد مع معدوده: دقيقة، دقيقتين، 3 دقائق، 11 دقيقة */
function bcArN(n, one, two, few, many) { return n === 1 ? one : n === 2 ? two : n + ' ' + (n % 100 >= 3 && n % 100 <= 10 ? few : many); }
function bcNum(n) { return Number(n || 0).toLocaleString('en-US'); }
const BC_GROUP = { movie: '🎬 فيلم', series: '📺 مسلسل أو حلقة', match: '⚽ مباراة' };
const BC_SLOT_TYPE = { smart: '🤖 النظام ينوّع', movie: '🎬 فيلم', series: '📺 مسلسل أو حلقة', match: '⚽ مباراة' };
function bcKind(k) {
    return k === 'movie' ? '🎬 فيلم' : k === 'episode' ? '📺 حلقة جديدة' : k === 'series' ? '📺 مسلسل' : k === 'match' ? '⚽ مباراة' : '';
}
function bcGroupOf(k) { return k === 'movie' ? 'movie' : k === 'match' ? 'match' : 'series'; }
function bcThumb(img, cls) {
    if (img === 'attached') return `<div class="${cls || 'bc-up-thumb'} bc-up-thumb-ph"><i class="fas fa-image"></i></div>`;
    return img ? `<img class="${cls || 'bc-up-thumb'}" src="${bcEsc(img)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<div class="${cls || 'bc-up-thumb'} bc-up-thumb-ph"><i class="fas fa-film"></i></div>`;
}

// ---------- التحميل والصفحات
window.loadAutoNotifPanel = async function (keepTab) {
    const box = document.getElementById('bcAutoBody');
    if (!box) return;
    if (!keepTab) { bcPickSlot = ''; bcEditKey = ''; }
    if (!box.dataset.bound) {
        box.dataset.bound = '1';
        box.addEventListener('click', bcAutoClick);
        box.addEventListener('change', bcAutoChange);
        box.addEventListener('input', bcAutoInput);
    }
    if (!bcAuto) box.innerHTML = '<div class="bc-auto-loading"><i class="fas fa-spinner fa-spin"></i> جاري تحميل الإشعارات التلقائية...</div>';
    try {
        bcAuto = await bcAutoCall('upcoming');
    } catch (e) {
        box.innerHTML = '<div class="bc-auto-card bc-auto-warn"><b>تعذر الاتصال بخدمة الإشعارات التلقائية.</b><br>' +
            'إن كانت هذه أول مرة بعد التحديث فيجب نشر دوال السيرفر الجديدة (adminAutoNotif و autoContentNotifications).<br><small>' + bcEsc(e.message || '') + '</small>' +
            '<div class="bc-auto-row" style="margin-top:10px"><button type="button" class="broadcast-img-btn" data-act="reload"><i class="fas fa-rotate"></i> أعد المحاولة</button></div></div>';
        return;
    }
    const set = bcAuto.settings || {};
    bcSched = (Array.isArray(set.schedule) && set.schedule.length ? set.schedule : BC_SCHED_DEFAULT)
        .map(x => ({ t: String(x.t || '11:00'), type: BC_SCHED_TYPES.some(o => o[0] === x.type) ? x.type : 'smart' }));
    bcAutoRender();
};
// للتوافق مع أي زر قديم
window.loadAutoUpcoming = function () { return loadAutoNotifPanel(true); };

function bcAutoRender() {
    const box = document.getElementById('bcAutoBody');
    if (!box || !bcAuto) return;
    const r = bcAuto;
    const set = r.settings || {};
    const st = r.state || {};
    const q = r.queue || [];
    const srcs = r.sources || [];
    const on = set.enabled !== false;
    const tabs = [
        ['today', 'fa-calendar-day', 'اليوم'],
        ['queue', 'fa-list-check', '<span class="bc-tab-long">قائمة </span>الانتظار', q.length],
        ['sched', 'fa-clock', 'الجدول'],
        ['servers', 'fa-server', 'السيرفرات', srcs.length],
        ['rules', 'fa-shield-heart', 'القواعد']
    ];
    let html = `<div class="bc-auto-status ${on ? 'on' : 'off'}">
        <span class="bc-auto-dot"></span>
        <div class="bc-auto-status-txt"><b>${on ? 'الإشعارات التلقائية تعمل' : 'الإشعارات التلقائية موقوفة'}</b>
            <small>${on ? (set.schedule || []).length + ' إشعارات في اليوم · أُرسل اليوم ' + Number(st.autoCount || 0) + (st.lastSentAt ? ' · آخر إشعار للعملاء ' + bcEsc(bcWhen(st.lastSentAt)) : '') : 'فعّلها من صفحة «الجدول»'}${!srcs.length ? ' · <span class="bc-bad">لا يوجد سيرفر مصدر. أضفه من «السيرفرات»</span>' : ''}</small></div>
        <button type="button" class="bc-up-refresh" data-act="reload" title="تحديث" aria-label="تحديث"><i class="fas fa-rotate"></i></button>
    </div>
    <div class="bc-auto-tabs" role="tablist">${tabs.map(t => `<button type="button" role="tab" class="bc-auto-tab${bcAutoTab === t[0] ? ' active' : ''}" data-act="tab" data-tab="${t[0]}" aria-selected="${bcAutoTab === t[0]}"><i class="fas ${t[1]}"></i> ${t[2]}${t[3] != null ? ` <span class="bc-auto-count">${t[3]}</span>` : ''}</button>`).join('')}</div>`;
    if (bcAutoTab === 'today') html += bcTodayHtml();
    else if (bcAutoTab === 'queue') html += bcQueueHtml();
    else if (bcAutoTab === 'sched') html += bcSchedHtml();
    else if (bcAutoTab === 'servers') html += bcServersHtml();
    else html += bcRulesHtml();
    box.innerHTML = html;
    if (bcAutoTab === 'sched') bcSchedRender();
}

// ---------- صفحة «اليوم»
const BC_SLOT_WHY = {
    nothing_strong: 'لم يجد ما يرسله (قائمة الانتظار فارغة)',
    recent_notification: 'أُلغيت: أُرسل إشعار آخر قبلها بقليل، وفات وقتها',
    added_late: 'أُضيفت بعد وقتها اليوم، وتبدأ غداً',
    no_source: 'لا يوجد سيرفر مصدر (صفحة «السيرفرات»)',
    source_error: 'تعذرت قراءة السيرفر المصدر وقتها'
};
function bcSlotRow(x) {
    const time = `<div class="bc-tl-time"><b>${bcEsc(bcHmAr(x.t))}</b><small>${bcEsc(BC_SLOT_TYPE[x.type] || '')}</small></div>`;
    let body = '', cls = '';
    if (x.status === 'sent') {
        cls = 'sent';
        body = `<div class="bc-tl-main">✅ أُرسل${x.title ? ': «' + bcEsc(x.title) + '»' : ' ' + bcEsc(BC_GROUP[x.kind] || '')}</div>` +
            `<div class="bc-tl-sub">${x.byAdmin ? '📌 اختيارك أنت' : '🤖 اختيار النظام'}${x.fallback ? ' — لم يجد ' + bcEsc(BC_SLOT_TYPE[x.type] || '') + ' فأرسل نوعاً آخر' : ''}${x.assignedMissing ? ' — لم يعد اختيارك موجوداً فاختار النظام' : ''}</div>`;
    } else if (x.status === 'skipped') { cls = 'skip'; body = `<div class="bc-tl-main">⏭️ ${bcEsc(BC_SLOT_WHY[x.why] || x.why || 'لم تُرسل')}</div>`; }
    else if (x.status === 'missed') { cls = 'skip'; body = '<div class="bc-tl-main">⏭️ فات وقتها ولم تُرسل</div>'; }
    else if (x.status === 'error') { cls = 'skip'; body = `<div class="bc-tl-main">⚠️ حدث خطأ: ${bcEsc(x.why || '')}</div>`; }
    else if (x.status === 'running') { cls = 'wait'; body = '<div class="bc-tl-main"><i class="fas fa-spinner fa-spin"></i> يُجهَّز ويُرسل الآن...</div>'; }
    else if (x.status === 'waiting') { cls = 'wait'; body = '<div class="bc-tl-main">⏳ تنتظر: أُرسل إشعار آخر قبل قليل (يلزم 45 دقيقة بين الإشعارات)</div>'; }
    else if (x.status === 'disabled') { cls = 'skip'; body = '<div class="bc-tl-main">⛔ الإشعارات التلقائية موقوفة</div>'; }
    else if (x.assigned) {
        cls = 'pick';
        body = `<div class="bc-tl-main">📌 اخترت: ${bcEsc(bcKind(x.assigned.kind))} «${bcEsc(x.assigned.name)}»</div>
            <div class="bc-tl-acts"><button type="button" class="bc-mini" data-act="pick" data-t="${bcEsc(x.t)}"><i class="fas fa-arrows-rotate"></i> غيّر</button>
            <button type="button" class="bc-mini" data-act="slotAuto" data-t="${bcEsc(x.t)}"><i class="fas fa-robot"></i> اتركها للنظام</button></div>`;
    } else {
        cls = 'next';
        body = `<div class="bc-tl-main">🤖 النظام يختار وقتها${x.guess ? ' — غالباً ' + bcEsc(BC_GROUP[x.guess] || '') : ''}</div>
            <div class="bc-tl-acts"><button type="button" class="bc-mini primary" data-act="pick" data-t="${bcEsc(x.t)}"><i class="fas fa-hand-pointer"></i> اختر أنت</button></div>`;
    }
    return `<div class="bc-tl-row ${cls}">${time}<div class="bc-tl-body">${body}</div></div>`;
}
function bcTodayHtml() {
    const r = bcAuto;
    const plan = (r.plan && r.plan.today) || [];
    let html = `<div class="bc-auto-card">
        <div class="bc-auto-head"><i class="fas fa-calendar-day"></i> إشعارات اليوم</div>
        <p class="bc-auto-note">في كل خانة تختار أنت ما يُرسل، وإن تركتها اختار النظام عند وقتها ونوّع بين الأفلام والمسلسلات.</p>
        ${plan.length ? '<div class="bc-tl">' + plan.map(bcSlotRow).join('') + '</div>' : '<div class="bc-auto-item">لا توجد خانات في الجدول. أضفها من صفحة «الجدول».</div>'}
        <button type="button" class="btn-send-broadcast bc-now-btn" data-act="prepare"><i class="fas fa-rocket"></i> أرسل إشعاراً تلقائياً الآن</button>
        <div id="bcAutoNowBox"></div>
    </div>`;
    const manual = r.scheduled || [];
    if (manual.length) {
        html += `<div class="bc-auto-card"><div class="bc-auto-head"><i class="fas fa-clock"></i> إشعارات جدولتها بنفسك</div>` +
            manual.map(x => `<div class="bc-up-row">${bcThumb(x.image)}<div class="bc-up-body"><div class="bc-up-top"><span class="bc-up-time">${bcEsc(bcWhen(x.at))}</span></div><div class="bc-up-title">${bcEsc(x.title || '')}</div><div class="bc-up-msg">${bcEsc(x.message || '')}</div></div></div>`).join('') + '</div>';
    }
    const ms = (r.matches || []).filter(m => !m.announced);
    if (ms.length) {
        html += `<div class="bc-auto-card"><div class="bc-auto-head"><i class="fas fa-futbol"></i> مباريات قوية اليوم</div>
            <p class="bc-auto-note">تُعلن في أقرب خانة قبل موعدها (حتى 3 في إشعار واحد).</p>` +
            ms.map(m => `<div class="bc-auto-item">⚽ <b>${bcEsc(m.home)} × ${bcEsc(m.away)}</b> <small>${bcEsc(m.time)}${m.channel ? ' · ' + bcEsc(m.channel) : ''}</small>${m.competition ? '<div class="bc-up-msg">' + bcEsc(m.competition) + '</div>' : ''}</div>`).join('') + '</div>';
    }
    const sent = r.sent || [];
    html += `<div class="bc-auto-card"><div class="bc-auto-head"><i class="fas fa-paper-plane"></i> أُرسل اليوم لكل العملاء</div>` +
        (sent.length ? sent.map(x => `<div class="bc-up-row">${bcThumb(x.image)}<div class="bc-up-body"><div class="bc-up-top"><span class="bc-up-time">${bcEsc(bcClock(x.at))}</span><span class="bc-up-kind">${x.auto ? '🤖 تلقائي' : '✍️ منك'}</span><small>👁 ${bcNum(x.views)} شاهدوه · 👆 ${bcNum(x.clicks)} ضغطوا</small></div><div class="bc-up-title">${bcEsc(x.title || '')}</div><div class="bc-up-msg">${bcEsc(x.message || '')}</div></div></div>`).join('')
            : '<div class="bc-auto-item">لم يُرسل شيء اليوم حتى الآن.</div>') + '</div>';
    return html;
}

// ---------- صفحة «قائمة الانتظار»
function bcQueueItem(x, slots) {
    const free = slots.filter(s => s.status === 'next');
    const badges = [
        `<span class="bc-badge kind">${bcEsc(bcKind(x.kind))}</span>`,
        x.fresh ? '<span class="bc-badge new">🆕 جديد في السيرفر</span>' : '<span class="bc-badge lib">⭐ مميز من مكتبة السيرفر</span>',
        x.rating ? `<span class="bc-badge">⭐ ${Number(x.rating).toFixed(1)}</span>` : '<span class="bc-badge muted">بلا تقييم</span>',
        x.year ? `<span class="bc-badge muted">${bcEsc(x.year)}</span>` : '',
        x.srcName ? `<span class="bc-badge muted">${bcEsc(x.srcName)}</span>` : '',
        x.assignedTo ? `<span class="bc-badge pick">📌 خانة ${bcEsc(bcHmAr(x.assignedTo))}</span>` : '',
        x.edited ? '<span class="bc-badge pick">✏️ نصك</span>' : ''
    ].join('');
    let acts;
    if (bcPickSlot) {
        // وضع الاختيار: زر واحد بس، باش يكون واضح شنو المطلوب
        return `<div class="bc-q-item${x.assignedTo ? ' assigned' : ''}" data-qkey="${bcEsc(x.key)}">${bcThumb(x.image, 'bc-q-thumb')}
            <div class="bc-q-body"><div class="bc-q-name">${bcEsc(x.name)}</div><div class="bc-q-badges">${badges}</div>
            <div class="bc-q-acts"><button type="button" class="bc-mini primary" data-act="assign" data-key="${bcEsc(x.key)}" data-t="${bcEsc(bcPickSlot)}"><i class="fas fa-thumbtack"></i> أرسله في خانة ${bcEsc(bcHmAr(bcPickSlot))}</button></div></div></div>`;
    } else {
        acts = `<label class="bc-slot-pick"><i class="fas fa-thumbtack"></i>
                <select data-act="assignSel" data-key="${bcEsc(x.key)}" aria-label="اختر خانة لهذا العمل">
                    <option value="">${x.assignedTo ? 'أزله من الخانة' : 'خصّصه لخانة...'}</option>
                    ${free.map(s => `<option value="${bcEsc(s.t)}" ${x.assignedTo === s.t ? 'selected' : ''}>${bcEsc(bcHmAr(s.t))}${s.assigned && s.assigned.key !== x.key ? ' (بدل «' + bcEsc(s.assigned.name) + '»)' : ''}</option>`).join('')}
                </select></label>`;
    }
    acts += `<button type="button" class="bc-mini" data-act="edit" data-key="${bcEsc(x.key)}"><i class="fas fa-pen"></i> عدّل النص</button>
        <button type="button" class="bc-mini" data-act="prepare" data-key="${bcEsc(x.key)}"><i class="fas fa-rocket"></i> أرسله الآن</button>
        <button type="button" class="bc-mini danger" data-act="remove" data-key="${bcEsc(x.key)}"><i class="fas fa-trash"></i> احذف</button>`;
    let editor = '';
    if (bcEditKey === x.key) {
        editor = `<div class="bc-q-edit">
            <label>عنوان الإشعار<input type="text" class="broadcast-input" id="bcEditTitle" maxlength="120" value="${bcEsc(x.title)}"></label>
            <label>نص الإشعار<textarea class="broadcast-textarea" id="bcEditMsg" rows="4" maxlength="400">${bcEsc(x.text)}</textarea></label>
            <div class="bc-auto-row"><button type="button" class="bc-mini primary" data-act="editSave" data-key="${bcEsc(x.key)}"><i class="fas fa-check"></i> احفظ النص</button>
            ${x.edited ? `<button type="button" class="bc-mini" data-act="editReset" data-key="${bcEsc(x.key)}"><i class="fas fa-rotate-left"></i> استرجع النص التلقائي</button>` : ''}
            <button type="button" class="bc-mini" data-act="editCancel"><i class="fas fa-xmark"></i> إلغاء</button></div>
            <small class="bc-auto-note">الصورة ووصف القصة يُجهَّزان عند الإرسال. وإن كتبت نصك أُرسل كما هو.</small></div>`;
    }
    return `<div class="bc-q-item${x.assignedTo ? ' assigned' : ''}" data-qkey="${bcEsc(x.key)}">
        ${bcThumb(x.image, 'bc-q-thumb')}
        <div class="bc-q-body">
            <div class="bc-q-name">${bcEsc(x.name)}</div>
            <div class="bc-q-badges">${badges}</div>
            <div class="bc-q-text"><b>${bcEsc(x.title)}</b><br>${bcEsc(x.text)}</div>
            <div class="bc-q-acts">${acts}</div>
            <div class="bc-q-prep" id="bcPrep-${bcEsc(x.key)}"></div>
            ${editor}
        </div></div>`;
}
function bcQueueHtml() {
    const r = bcAuto;
    const q = r.queue || [];
    const slots = (r.plan && r.plan.today) || [];
    const nMovie = q.filter(x => bcGroupOf(x.kind) === 'movie').length;
    const nSeries = q.length - nMovie;
    const list = q.filter(x => bcQueueFilter === 'all' || bcGroupOf(x.kind) === bcQueueFilter);
    let html = '';
    if (bcPickSlot) {
        html += `<div class="bc-pick-banner"><i class="fas fa-hand-pointer"></i> اختر العمل الذي يُرسل في خانة <b>${bcEsc(bcHmAr(bcPickSlot))}</b> — اضغط الزر البنفسجي تحته.
            <button type="button" class="bc-mini" data-act="pickCancel"><i class="fas fa-xmark"></i> إلغاء</button></div>`;
    }
    html += `<div class="bc-auto-card">
        <div class="bc-auto-head"><i class="fas fa-list-check"></i> قائمة الانتظار
            <button type="button" class="bc-mini" style="margin-inline-start:auto" data-act="refreshQueue"><i class="fas fa-rotate"></i> جدّدها الآن</button></div>
        <p class="bc-auto-note">الأعمال التي يمكن إرسالها. <b>تتجدد كل يوم الساعة 9 صباحاً</b> من كل السيرفرات: الجديد في السيرفر، وأعمال مميزة حديثة من مكتبته (أفلام ومسلسلات بالتوازن).
            الأقوى في الأعلى، والنظام يختار منها بمرونة. وما تحذفه لا يعود.</p>
        ${r.queueToday === false && q.length ? '<div class="bc-auto-warn bc-soft">هذه قائمة يوم سابق. تتجدد الساعة 9 صباحاً، أو اضغط «جدّدها الآن».</div>' : ''}
        <div class="bc-filter">
            <button type="button" class="bc-chip${bcQueueFilter === 'all' ? ' active' : ''}" data-act="filter" data-f="all">الكل ${q.length}</button>
            <button type="button" class="bc-chip${bcQueueFilter === 'movie' ? ' active' : ''}" data-act="filter" data-f="movie">🎬 أفلام ${nMovie}</button>
            <button type="button" class="bc-chip${bcQueueFilter === 'series' ? ' active' : ''}" data-act="filter" data-f="series">📺 مسلسلات وحلقات ${nSeries}</button>
        </div>
        ${list.length ? list.map(x => bcQueueItem(x, slots)).join('')
            : `<div class="bc-auto-item">${q.length ? 'لا توجد أعمال من هذا النوع الآن.' : ((r.sources || []).length ? 'القائمة فارغة. اضغط «جدّدها الآن» لتُقرأ السيرفرات.' : 'أضف سيرفراً مصدراً من صفحة «السيرفرات» أولاً.')}</div>`}
    </div>`;
    return html;
}

// ---------- صفحة «الجدول»
const BC_SCHED_TYPES = [['smart', '🤖 النظام ينوّع (أفضل)'], ['movie', '🎬 فيلم'], ['series', '📺 مسلسل أو حلقة'], ['match', '⚽ مباراة']];
const BC_SCHED_DEFAULT = [{ t: '11:00', type: 'smart' }, { t: '15:00', type: 'smart' }, { t: '18:30', type: 'smart' }, { t: '21:30', type: 'smart' }];
const BC_SCHED_FIRST = 10 * 60, BC_SCHED_LAST = 23 * 60 + 30, BC_SCHED_GAP = 60, BC_SCHED_MAX = 6;
let bcSched = [];
function bcSchedHtml() {
    const set = bcAuto.settings || {};
    const rating = Number(set.minRating || 0);
    const opts = [[0, 'بلا حد، حتى ما ليس له تقييم (مستحسن)'], [4, '4 فأكثر'], [5, '5 فأكثر'], [6, '6 فأكثر'], [7, '7 فأكثر'], [8, '8 فأكثر']];
    if (!opts.some(o => o[0] === rating)) opts.push([rating, rating + ' فأكثر']);
    return `<div class="bc-auto-card bc-sched-card">
        <div class="bc-auto-head"><i class="fas fa-clock"></i> الجدول اليومي</div>
        <label class="bc-auto-switch"><input type="checkbox" id="bcAutoEnabled" ${set.enabled !== false ? 'checked' : ''}> تشغيل الإشعارات التلقائية</label>
        <p class="bc-auto-note">حدّد عدد الإشعارات في اليوم ووقت كل واحد ونوعه. يتكرر الجدول نفسه كل يوم.
            «🤖 النظام ينوّع» يتناوب بين فيلم ومسلسل، ويترك المباراة للخانة الأقرب إلى موعدها.</p>
        <div class="bc-auto-row">
            <label class="bc-auto-field">عدد الإشعارات في اليوم
                <select id="bcSchedCount" data-act="schedCount">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}">${n}</option>`).join('')}</select>
            </label>
            <button type="button" class="broadcast-img-btn" data-act="schedSpread"><i class="fas fa-wand-magic-sparkles"></i> وزّع الأوقات تلقائياً</button>
        </div>
        <div id="bcSchedRows"></div>
        <div id="bcSchedHint" class="bc-sched-hint"></div>
        <div class="bc-auto-sub">أقل تقييم للفيلم أو المسلسل</div>
        <select id="bcAutoMinRating" class="broadcast-select bc-rating-sel">${opts.map(o => `<option value="${o[0]}" ${rating === o[0] ? 'selected' : ''}>${bcEsc(o[1])}</option>`).join('')}</select>
        <p class="bc-auto-note">الأعمال التي بلا تقييم تُقبل دائماً. ويُطبَّق الحد على ما له تقييم فقط.</p>
        <div class="bc-auto-actions"><button type="button" class="btn-send-broadcast" data-act="saveSettings"><i class="fas fa-save"></i> احفظ الجدول</button></div>
    </div>`;
}
/** رسالة الخطأ الأولى في الجدول، أو '' إن كان سليماً */
function bcSchedError(list) {
    if (!list.length) return 'أضف إشعاراً واحداً على الأقل.';
    const ms = list.map(x => bcHm(x.t));
    for (let i = 0; i < ms.length; i++) {
        if (ms[i] < 0) return 'اكتب وقت الإشعار رقم ' + (i + 1) + '.';
        if (ms[i] < BC_SCHED_FIRST || ms[i] > BC_SCHED_LAST) return 'الوقت ' + list[i].t + ' خارج المسموح: من 10:00 صباحاً إلى 11:30 ليلاً.';
    }
    const sorted = ms.slice().sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] - sorted[i - 1] < BC_SCHED_GAP) return 'بين ' + bcHmStr(sorted[i - 1]) + ' و ' + bcHmStr(sorted[i]) + ' أقل من ساعة. باعد بينهما.';
    }
    return '';
}
function bcSchedRender() {
    const box = document.getElementById('bcSchedRows');
    if (!box) return;
    const cnt = document.getElementById('bcSchedCount');
    if (cnt) cnt.value = String(bcSched.length);
    box.innerHTML = bcSched.map((x, i) => `<div class="bc-sched-row">
        <span class="bc-sched-num">${i + 1}</span>
        <input type="time" step="300" min="10:00" max="23:30" value="${bcEsc(x.t)}" data-act="schedTime" data-i="${i}" aria-label="وقت الإشعار ${i + 1}">
        <select data-act="schedType" data-i="${i}" aria-label="نوع الإشعار ${i + 1}">${BC_SCHED_TYPES.map(o => `<option value="${o[0]}" ${x.type === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>
        ${bcSched.length > 1 ? `<button type="button" class="bc-sched-del" data-act="schedDel" data-i="${i}" title="احذف هذا الإشعار" aria-label="احذف هذا الإشعار">✕</button>` : ''}
    </div>`).join('');
    bcSchedHint();
}
function bcSchedHint() {
    const el = document.getElementById('bcSchedHint');
    if (!el) return;
    const err = bcSchedError(bcSched);
    if (err) { el.className = 'bc-sched-hint bad'; el.textContent = '⚠️ ' + err; return; }
    const ordered = bcSched.slice().sort((a, b) => bcHm(a.t) - bcHm(b.t));
    const name = { smart: '🤖', movie: '🎬', series: '📺', match: '⚽' };
    let note = 'كل يوم: ' + ordered.map(x => name[x.type] + ' ' + bcHmAr(x.t)).join(' ← ');
    const fixed = ordered.filter(x => x.type !== 'smart').map(x => x.type);
    if (fixed.length >= 2 && fixed.every(k => k === fixed[0])) note += ' — تنبيه: كل الخانات من النوع نفسه، والأفضل أن تجعل بعضها «النظام ينوّع».';
    el.className = 'bc-sched-hint ok';
    el.textContent = note;
}
function bcSchedSetCount(n) {
    n = Math.max(1, Math.min(BC_SCHED_MAX, Number(n) || 1));
    bcSched.sort((a, b) => bcHm(a.t) - bcHm(b.t));
    while (bcSched.length > n) bcSched.pop();
    while (bcSched.length < n) {
        const ms = bcSched.map(x => bcHm(x.t)).filter(m => m >= 0);
        let at = 20 * 60, far = -1;
        for (let c = BC_SCHED_FIRST + 60; c <= 22 * 60 + 30; c += 15) {
            const d = ms.length ? Math.min.apply(null, ms.map(m => Math.abs(m - c))) : 0;
            if (d > far) { far = d; at = c; }
        }
        bcSched.push({ t: bcHmStr(at), type: 'smart' });
    }
    bcSched.sort((a, b) => bcHm(a.t) - bcHm(b.t));
    bcSchedRender();
}
function bcSchedSpread() {
    const n = bcSched.length, from = 11 * 60, to = 22 * 60;
    const types = bcSched.slice().sort((a, b) => bcHm(a.t) - bcHm(b.t)).map(x => x.type);
    bcSched = types.map((type, i) => ({ t: bcHmStr(Math.round((n === 1 ? 20 * 60 : from + (to - from) * i / (n - 1)) / 15) * 15), type }));
    bcSchedRender();
}
// أسماء قديمة (أي زر قديم مفتوح)
window.bcSchedSetCount = bcSchedSetCount;
window.bcSchedSpread = bcSchedSpread;

// ---------- صفحة «السيرفرات»
function bcServersHtml() {
    const srcs = bcAuto.sources || [];
    const used = new Set(srcs.map(s => s.serverCode));
    const full = srcs.length >= BC_MAX_SOURCES;
    const rows = srcs.map(s => `<div class="bc-src-row${s.enabled ? '' : ' off'}">
        <div class="bc-src-main">
            <div class="bc-src-name"><i class="fas fa-server"></i> ${bcEsc(s.serverName)} <span class="bc-src-user">${bcEsc(s.username)}</span>
                ${!s.enabled ? '<span class="bc-badge muted">موقوف</span>' : s.lastScanAt ? (s.ok ? '<span class="bc-badge new">✔ يعمل</span>' : '<span class="bc-badge bad">✖ فيه مشكلة</span>') : '<span class="bc-badge muted">لم يُقرأ بعد</span>'}</div>
            <div class="bc-src-sub">${s.vod || s.series ? `🎬 ${bcNum(s.vod)} فيلم · 📺 ${bcNum(s.series)} مسلسل` : 'يظهر العدد بعد أول قراءة أو «اختبر وعدّ»'}${s.lastScanAt ? ' · آخر قراءة ' + bcEsc(bcAgo(s.lastScanAt)) : ''}</div>
            ${s.err ? `<div class="bc-src-err">${bcEsc(s.err)}</div>` : ''}
        </div>
        <div class="bc-src-acts">
            <button type="button" class="bc-mini" data-act="srcTest" data-code="${bcEsc(s.serverCode)}"><i class="fas fa-vial"></i> اختبر وعدّ</button>
            <button type="button" class="bc-mini" data-act="srcToggle" data-code="${bcEsc(s.serverCode)}" data-on="${s.enabled ? '0' : '1'}"><i class="fas ${s.enabled ? 'fa-pause' : 'fa-play'}"></i> ${s.enabled ? 'أوقفه' : 'شغّله'}</button>
            <button type="button" class="bc-mini" data-act="srcEdit" data-code="${bcEsc(s.serverCode)}" data-user="${bcEsc(s.username)}"><i class="fas fa-pen"></i> عدّل</button>
            <button type="button" class="bc-mini danger" data-act="srcRemove" data-code="${bcEsc(s.serverCode)}"><i class="fas fa-trash"></i> احذف</button>
        </div></div>`).join('');
    const firstFree = (BC_SERVERS.find(([c]) => !used.has(c)) || BC_SERVERS[0])[0];
    const opts = BC_SERVERS.map(([c, n]) => `<option value="${c}" ${c === firstFree ? 'selected' : ''}>${n}${used.has(c) ? ' (موجود — تحديث حسابه)' : ''}</option>`).join('');
    return `<div class="bc-auto-card">
        <div class="bc-auto-head"><i class="fas fa-server"></i> السيرفرات المصدر <span class="bc-auto-count">${srcs.length} من ${BC_MAX_SOURCES}</span></div>
        <p class="bc-auto-note">يقرأ النظام الأفلام والمسلسلات من هذه الحسابات (من سيرفر واحد إلى 7). يُقرأ كل سيرفر مرة في الصباح ومرة قبل الخانات بالتناوب.
            الفيلم الموجود في سيرفرين يُعلن مرة واحدة فقط. ولا يُذكر اسم السيرفر للعملاء أبداً.</p>
        ${rows || '<div class="bc-auto-item">لا يوجد سيرفر مصدر حتى الآن. أضف واحداً في الأسفل.</div>'}
    </div>
    <div class="bc-auto-card" id="bcSrcForm">
        <div class="bc-auto-head"><i class="fas fa-plus"></i> أضف سيرفراً أو حدّث حسابه</div>
        ${full ? '<div class="bc-auto-warn bc-soft">بلغت الحد (7 سيرفرات). تستطيع تحديث حساب سيرفر موجود، أو احذف واحداً لتضيف غيره.</div>' : ''}
        <div class="bc-auto-row">
            <select id="bcSrcServer" class="broadcast-select" aria-label="السيرفر">${opts}</select>
            <input type="text" id="bcSrcUser" class="broadcast-input" placeholder="اسم المستخدم" autocomplete="off">
            <input type="password" id="bcSrcPass" class="broadcast-input" placeholder="كلمة المرور" autocomplete="new-password">
        </div>
        <button type="button" class="btn-send-broadcast" data-act="srcSave"><i class="fas fa-plug"></i> احفظ الحساب واختبره</button>
        <p class="bc-auto-note">تُحفظ كلمة المرور في السيرفر فقط، ولا تظهر في أي متصفح بعد الحفظ. ولتحديث سيرفر موجود بالمستخدم نفسه تستطيع ترك كلمة المرور فارغة.</p>
    </div>`;
}

// ---------- صفحة «القواعد»
function bcRulesHtml() {
    return `<div class="bc-auto-card">
        <div class="bc-auto-head"><i class="fas fa-shield-heart"></i> قواعد ثابتة لراحة العملاء</div>
        <ul class="bc-auto-rules">
            <li>الإشعارات من 10 صباحاً إلى 11:30 ليلاً بتوقيت ليبيا فقط، وبين كل إشعارين ساعة على الأقل، والحد الأقصى 6 في اليوم.</li>
            <li>إن أرسلت إشعاراً بنفسك قبل خانة بأقل من 45 دقيقة انتظرت الخانة، وتُلغى إن تأخرت ساعة ونصفاً.</li>
            <li>لا يتكرر الفيلم أو المسلسل أو الحلقة أو المباراة (حتى إن وُجد في سيرفرين).</li>
            <li>لا يُعلن المسلسل نفسه أكثر من مرة كل 3 أيام (إلا إن اخترته أنت).</li>
            <li>الفيلم «الجديد» = أُضيف إلى السيرفر بعد آخر قراءة. «المميز» = فيلم أو مسلسل حديث (هذه السنة أو التي قبلها) من مكتبة السيرفر لم يُعلن من قبل، ويُكتب «مميز» لا «جديد».</li>
            <li>محتوى الكبار مستبعد دائماً، ولا يُذكر اسم السيرفر المصدر للعملاء.</li>
            <li>يستطيع العميل كتم أي نوع وحده من إعدادات الإشعارات في التطبيق أو في جرس الموقع.</li>
        </ul>
    </div>`;
}

// ---------- الأفعال
async function bcAutoClick(ev) {
    const btn = ev.target.closest('[data-act]');
    if (!btn || btn.tagName === 'SELECT' || btn.tagName === 'INPUT') return;
    const act = btn.dataset.act;
    const key = btn.dataset.key || '';
    try {
        if (act === 'reload') { await loadAutoNotifPanel(true); return; }
        if (act === 'tab') { bcAutoTab = btn.dataset.tab; if (bcAutoTab !== 'queue') bcPickSlot = ''; bcAutoRender(); return; }
        if (act === 'filter') { bcQueueFilter = btn.dataset.f; bcAutoRender(); return; }
        if (act === 'pick') { bcPickSlot = btn.dataset.t; bcAutoTab = 'queue'; bcAutoRender(); return; }
        if (act === 'pickCancel') { bcPickSlot = ''; bcAutoRender(); return; }
        if (act === 'edit') { bcEditKey = bcEditKey === key ? '' : key; bcAutoRender(); const el = document.getElementById('bcEditMsg'); if (el) el.focus(); return; }
        if (act === 'editCancel') { bcEditKey = ''; bcAutoRender(); return; }
        if (act === 'schedSpread') { bcSchedSpread(); return; }
        if (act === 'schedDel') { const i = Number(btn.dataset.i); if (bcSched.length > 1) { bcSched.splice(i, 1); bcSchedRender(); } return; }
        if (bcBusy) return;
        bcBusy = true;
        try { await bcAutoAction(act, btn, key); } finally { bcBusy = false; }
    } catch (e) {
        showToast(bcErr(e), 'error', 6000);
    }
}
async function bcAutoAction(act, btn, key) {
    if (act === 'assign') {
        const done = bcSpin(btn, 'جاري الحفظ...');
        try {
            await bcAutoCall('queueAssign', { key, t: btn.dataset.t });
            showToast('📌 تم: يُرسل هذا العمل في خانة ' + bcHmAr(btn.dataset.t), 'success');
            bcPickSlot = ''; bcAutoTab = 'today';
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'slotAuto') {
        const done = bcSpin(btn, '...');
        try { await bcAutoCall('slotAuto', { t: btn.dataset.t }); await loadAutoNotifPanel(true); } finally { done(); }
        return;
    }
    if (act === 'remove') {
        if (!bcArm(btn, 'اضغط مرة ثانية للحذف')) return;
        const done = bcSpin(btn, 'جاري الحذف...');
        try {
            await bcAutoCall('queueRemove', { key });
            bcAuto.queue = (bcAuto.queue || []).filter(x => x.key !== key);
            showToast('🗑 حُذف من القائمة ولن يعود', 'success');
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'editSave' || act === 'editReset') {
        const title = act === 'editReset' ? '' : (document.getElementById('bcEditTitle') || {}).value || '';
        const message = act === 'editReset' ? '' : (document.getElementById('bcEditMsg') || {}).value || '';
        if (act === 'editSave' && (!title.trim() || !message.trim())) { showToast('اكتب العنوان والنص', 'warning'); return; }
        const done = bcSpin(btn, 'جاري الحفظ...');
        try {
            await bcAutoCall('queueEdit', { key, title, message });
            bcEditKey = '';
            showToast(act === 'editReset' ? 'عاد النص التلقائي' : '✏️ تم حفظ نصك', 'success');
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'refreshQueue') {
        const done = bcSpin(btn, 'يقرأ السيرفرات... (حتى دقيقتين)');
        try {
            const r = await bcAutoCall('refreshQueue');
            if (r.error === 'no_source') { showToast('أضف سيرفراً مصدراً أولاً', 'warning'); bcAutoTab = 'servers'; bcAutoRender(); return; }
            if (r.error) { showToast('تعذرت قراءة السيرفر: ' + (r.error === 'source_error' ? 'لم يردّ السيرفر' : r.error), 'error', 6000); return; }
            showToast('✔ تجددت القائمة (' + (r.queue || []).length + ' عمل)', 'success');
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'prepare') {
        const out = key ? document.getElementById('bcPrep-' + key) : document.getElementById('bcAutoNowBox');
        document.querySelectorAll('.bc-q-prep, #bcAutoNowBox').forEach(el => { if (el !== out) el.innerHTML = ''; });
        const done = bcSpin(btn, key ? 'يجهّز...' : 'يجهّز أنسب عمل... (حتى دقيقتين)');
        bcPreparedKey = '';
        try {
            const r = await bcAutoCall('prepareContent', key ? { key } : {});
            if (r.error === 'no_source') { out.innerHTML = '<div class="bc-auto-warn">أضف سيرفراً مصدراً أولاً (صفحة «السيرفرات»).</div>'; return; }
            if (r.error) { out.innerHTML = '<div class="bc-auto-warn">' + bcEsc(r.error) + '</div>'; return; }
            if (r.empty || !r.payload) { out.innerHTML = '<div class="bc-auto-item">قائمة الانتظار فارغة الآن. اضغط «جدّدها الآن» في صفحة قائمة الانتظار.</div>'; return; }
            const p = r.payload;
            bcPreparedKey = p.key;
            const mins = r.lastSentAt ? Math.round((Date.now() - r.lastSentAt) / 60000) : 0;
            const warn = r.lastSentAt && mins < 150 ? `<div class="bc-up-skip">⚠️ آخر إشعار للعملاء كان ${bcAgo(r.lastSentAt)}. الإرسال الآن قد يزعجهم.</div>` : '';
            out.innerHTML = `<div class="bc-now-preview">
                <div class="bc-auto-sub">هذا ما يصل إلى العملاء بالضبط:</div>
                ${p.image ? `<img class="bc-now-img" src="${bcEsc(p.image)}" alt="" onerror="this.outerHTML='<div class=&quot;bc-up-skip&quot;>لم تظهر الصورة، ويُرسل بلا صورة</div>'">` : '<div class="bc-up-msg">(بلا صورة: لا توجد في السيرفر صورة صالحة لهذا العمل)</div>'}
                <div class="bc-now-title">${bcEsc(p.title)}</div>
                <div class="bc-now-msg">${bcEsc(p.message)}</div>
                ${warn}
                <div class="bc-auto-row">
                    <button type="button" class="btn-send-broadcast" data-act="sendNow" data-key="${bcEsc(p.key)}"><i class="fas fa-paper-plane"></i> أرسله الآن لكل العملاء</button>
                    <button type="button" class="broadcast-img-btn" data-act="prepClose"><i class="fas fa-xmark"></i> إلغاء</button>
                </div></div>`;
        } finally { done(); }
        return;
    }
    if (act === 'prepClose') { const box = btn.closest('.bc-q-prep, #bcAutoNowBox'); if (box) box.innerHTML = ''; bcPreparedKey = ''; return; }
    if (act === 'sendNow') {
        if (!bcPreparedKey || bcPreparedKey !== key) return;
        if (!bcArm(btn, 'اضغط مرة ثانية: يصل إلى كل العملاء')) return;
        const done = bcSpin(btn, 'جاري الإرسال...');
        try {
            await bcAutoCall('sendPrepared', { key });
            bcPreparedKey = '';
            showToast('✅ أُرسل الإشعار لكل العملاء', 'success');
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'saveSettings') {
        const err = bcSchedError(bcSched);
        if (err) { showToast(err, 'warning', 6000); bcSchedHint(); return; }
        const settings = {
            enabled: document.getElementById('bcAutoEnabled').checked,
            schedule: bcSched.slice().sort((a, b) => bcHm(a.t) - bcHm(b.t)).map(x => ({ t: x.t, type: x.type })),
            minRating: Number(document.getElementById('bcAutoMinRating').value)
        };
        const done = bcSpin(btn, 'جاري الحفظ...');
        try {
            await bcAutoCall('saveSettings', { settings });
            showToast(settings.enabled ? '✔ تم حفظ الجدول: ' + settings.schedule.length + ' إشعارات في اليوم' : 'تم الحفظ — الإشعارات التلقائية موقوفة', 'success');
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'srcSave') {
        const serverCode = document.getElementById('bcSrcServer').value;
        const username = document.getElementById('bcSrcUser').value.trim();
        const password = document.getElementById('bcSrcPass').value;
        const exists = (bcAuto.sources || []).some(s => s.serverCode === serverCode && s.username === username);
        if (!username || (!password && !exists)) { showToast('اكتب اسم المستخدم وكلمة المرور', 'warning'); return; }
        const done = bcSpin(btn, 'يختبر الحساب...');
        try {
            const r = await bcAutoCall('sourceSave', { serverCode, username, password });
            const exp = r.exp ? new Date(r.exp * 1000).toLocaleDateString('ar-LY') : 'غير محدود';
            showToast('✔ الحساب يعمل وحُفظ (ينتهي: ' + exp + ')', 'success', 5000);
            await loadAutoNotifPanel(true);
        } finally { done(); }
        return;
    }
    if (act === 'srcEdit') {
        const sel = document.getElementById('bcSrcServer'), user = document.getElementById('bcSrcUser');
        if (sel) sel.value = btn.dataset.code;
        if (user) user.value = btn.dataset.user || '';
        const form = document.getElementById('bcSrcForm');
        if (form) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const pass = document.getElementById('bcSrcPass');
        if (pass) pass.focus();
        return;
    }
    if (act === 'srcRemove') {
        if (!bcArm(btn, 'اضغط مرة ثانية للحذف')) return;
        const done = bcSpin(btn, '...');
        try { await bcAutoCall('sourceRemove', { serverCode: btn.dataset.code }); showToast('حُذف السيرفر من المصادر', 'success'); await loadAutoNotifPanel(true); } finally { done(); }
        return;
    }
    if (act === 'srcToggle') {
        const done = bcSpin(btn, '...');
        try { await bcAutoCall('sourceToggle', { serverCode: btn.dataset.code, enabled: btn.dataset.on === '1' }); await loadAutoNotifPanel(true); } finally { done(); }
        return;
    }
    if (act === 'srcTest') {
        const done = bcSpin(btn, 'يعدّ... (حتى دقيقة)');
        try {
            const r = await bcAutoCall('sourceTest', { serverCode: btn.dataset.code });
            if (!r.ok) { showToast('✖ ' + (r.error === 'no_source' ? 'الحساب موقوف أو ناقص' : (r.error || 'الحساب لا يعمل')), 'error', 7000); return; }
            showToast('✔ الحساب يعمل: ' + bcNum(r.vod) + ' فيلم و ' + bcNum(r.series) + ' مسلسل', 'success', 7000);
            await loadAutoNotifPanel(true);
        } finally { done(); }
    }
}
function bcAutoChange(ev) {
    const el = ev.target;
    const act = el.dataset ? el.dataset.act : '';
    if (act === 'assignSel') {
        const key = el.dataset.key, t = el.value;
        if (bcBusy) return;
        bcBusy = true;
        bcAutoCall('queueAssign', { key, t })
            .then(() => { showToast(t ? '📌 تم: يُرسل في خانة ' + bcHmAr(t) : 'عادت الخانة إلى النظام', 'success'); return loadAutoNotifPanel(true); })
            .catch(e => { showToast(bcErr(e), 'error', 6000); bcAutoRender(); })
            .then(() => { bcBusy = false; });
        return;
    }
    if (act === 'schedCount') { bcSchedSetCount(el.value); return; }
    if (act === 'schedType' || act === 'schedTime') {
        const i = Number(el.dataset.i);
        if (bcSched[i]) { bcSched[i][act === 'schedType' ? 'type' : 't'] = String(el.value || ''); bcSchedHint(); }
    }
}
function bcAutoInput(ev) {
    const el = ev.target;
    if (el.dataset && el.dataset.act === 'schedTime') {
        const i = Number(el.dataset.i);
        if (bcSched[i]) { bcSched[i].t = String(el.value || ''); bcSchedHint(); }
    }
}

// =========================================================
// USERS & IPTV PLAYER INTELLIGENCE CENTER (مركز ذكاء العملاء والمشغل)
// =========================================================
let usersIntelModalOpen = false;
let usersIntelCustomersCache = [];
let usersIntelIptvLogsCache = [];
let usersIntelPlayerDocsCache = [];
let usersIntelSubsCache = [];
let usersIntelActiveTab = 'customers'; // 'customers' | 'player'
let usersIntelCustomersUnsub = null;
let usersIntelLogsUnsub = null;
// الرتبة الفعلية: المدير يُعرف من مجموعة admins (والمالك الثابت)، والمحظور من banned_accounts
// (الحظر الحقيقي من السيرفر)، لا من حقل role في وثيقة العميل الذي كان مجرد شكل
let usersIntelAdminIds = new Set();
let usersIntelAdminDocs = {}; // معرّف المدير ← بيانات وثيقته (للمدير الذي لا وثيقة عميل له)
let usersIntelBannedIds = new Set();
let usersIntelRoleUnsubs = [];
// بيانات تُقرأ مرة (اشتراكات محفوظة + سجلات قديمة): كانت تُعاد قراءتها كاملة (4500 وثيقة) مع كل فتح للنافذة
let usersIntelOneShotAt = 0;
const USERS_INTEL_ONESHOT_TTL_MS = 10 * 60 * 1000;
// عرض تدريجي: رسم 574 صفاً بأزرارها وقوائمها مع كل حرف بحث كان سبب البطء الأساسي
const USERS_INTEL_PAGE = 120;
let usersIntelShowLimit = USERS_INTEL_PAGE;
let usersIntelPlayerFilter = 'all'; // all | active | expired | soon
let usersIntelSearchTimer = null;

/** وقت التسجيل بالمللي ثانية (Timestamp أو رقم أو نص) */
/** الرتبة الفعلية لعميل: admin | blocked | staff | customer */
function intelEffectiveRole(c) {
    const id = c && c.id;
    if (id && (id === ADMIN_UID || usersIntelAdminIds.has(id))) return 'admin';
    if (id && usersIntelBannedIds.has(id)) return 'blocked';
    if (c && c.role === 'staff') return 'staff';
    return 'customer';
}

/** بداية اليوم بتوقيت ليبيا (طرابلس، UTC+2 بلا توقيت صيفي) مهما كانت ساعة جهاز المدير */
function intelLibyaDayStartMs(daysAgo) {
    const LY = 2 * 60 * 60 * 1000;
    const d = new Date(Date.now() + LY);
    d.setUTCHours(0, 0, 0, 0);
    return d.getTime() - LY - (daysAgo || 0) * 86400000;
}
function intelLibyaMonthStartMs() {
    const LY = 2 * 60 * 60 * 1000;
    const d = new Date(Date.now() + LY);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - LY;
}

function intelRegMsOf(c) {
    const r = c && c.registeredAt;
    if (!r) return 0;
    if (typeof r.seconds === 'number') return r.seconds * 1000;
    if (typeof r.toMillis === 'function') return r.toMillis();
    const t = new Date(r).getTime();
    return isNaN(t) ? 0 : t;
}

/** خلية CSV آمنة: تهريب علامات التنصيص، ومنع تنفيذ الصيغ في Excel (= + - @) */
function intelCsvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
}

function safeIntelEsc(s) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(s);
    return String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

/**
 * معامل آمن داخل onclick/onchange. تهريب HTML وحده لا يكفي داخل كود JavaScript في سمة:
 * المتصفح يفكّ &#39; إلى ' قبل تنفيذ الكود، فاسم عميل مثل  x');fetch(...);//  كان
 * يخرج من النص ويُنفَّذ في جلسة المدير — والاسم والهاتف يكتبهما العميل بنفسه عند التسجيل.
 * JSON يعطي نصاً سليماً في JS، ثم التهريب لسياق السمة.
 */
function intelJsArg(v) {
    return safeIntelEsc(JSON.stringify(String(v == null ? '' : v)));
}

window.ensureSweetAlert = function () {
    if (typeof window.Swal !== 'undefined') return Promise.resolve(window.Swal);
    return new Promise((resolve, reject) => {
        const existing = document.getElementById('almezo-swal-script');
        if (existing) {
            existing.addEventListener('load', () => resolve(window.Swal));
            return;
        }
        const script = document.createElement('script');
        script.id = 'almezo-swal-script';
        script.src = 'https://cdn.jsdelivr.net/npm/sweetalert2@11';
        script.onload = () => resolve(window.Swal);
        script.onerror = () => reject(new Error('تعذر تحميل مكتبة التنبيهات'));
        document.head.appendChild(script);
    });
};

window.openUsersIntelModal = function () {
    let overlay = document.getElementById('usersIntelModalOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'usersIntelModalOverlay';
        overlay.className = 'users-intel-overlay';
        overlay.setAttribute('dir', 'rtl');
        overlay.innerHTML = `
            <div class="users-intel-card">
                <div class="users-intel-header">
                    <div class="users-intel-title-group">
                        <div class="users-intel-icon-box">
                            <i class="fas fa-users-gear"></i>
                        </div>
                        <div>
                            <h3 class="users-intel-title">مركز ذكاء العملاء ومستخدمي المشغل</h3>
                            <p class="users-intel-sub">قاعدة بيانات العملاء المباشرة وسجلات مستخدمي سيرفرات IPTV</p>
                        </div>
                    </div>
                    <button type="button" class="users-intel-close-btn" id="usersIntelCloseBtn" title="إغلاق">
                        <i class="fas fa-times"></i>
                    </button>
                </div>

                <div class="users-intel-stats-grid" id="usersIntelStatsGrid">
                    <!-- كروت الإحصائيات الحية ديناميكياً -->
                </div>

                <div class="users-intel-tabs">
                    <button type="button" class="intel-tab-btn active" id="tabBtnCustomers" onclick="switchUsersIntelTab('customers')">
                        <i class="fas fa-user-group"></i> قاعدة بيانات العملاء (<span id="intelCountCustomers">0</span>)
                    </button>
                    <button type="button" class="intel-tab-btn" id="tabBtnPlayer" onclick="switchUsersIntelTab('player')">
                        <i class="fas fa-tv"></i> مستخدمو المشغل وسيرفرات IPTV (<span id="intelCountPlayer">0</span>)
                    </button>
                    <button type="button" class="intel-tab-btn" id="tabBtnNotifs" onclick="openNotificationsReport()">
                        <i class="fas fa-bell"></i> من رأى الإشعارات
                    </button>
                    <button type="button" class="intel-tab-btn" id="tabBtnHosts" onclick="openServerHostsTab()">
                        <i class="fas fa-server"></i> هوستات السيرفرات
                    </button>
                    <button type="button" class="intel-tab-btn" id="tabBtnVpn" onclick="openVpnServersTab()">
                        <i class="fas fa-shield-halved"></i> خوادم VPN
                    </button>
                    <button type="button" class="intel-tab-btn" id="tabBtnHealth" onclick="openDataHealthTab()">
                        <i class="fas fa-heartbeat"></i> سلامة البيانات
                    </button>
                    <button type="button" class="intel-tab-btn" id="tabBtnStream" onclick="openStreamStatsTab()">
                        <i class="fas fa-signal"></i> جودة البث
                    </button>
                </div>

                <div class="users-intel-toolbar">
                    <div class="intel-search-box">
                        <i class="fas fa-search"></i>
                        <input type="text" id="intelSearchInput" placeholder="بحث بالاسم، رقم الهاتف، المدينة، أو المعرف...">
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <select id="intelRoleFilter" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); color:#fff; border-radius:10px; padding:9px 14px; font-family:inherit; outline:none; font-size:0.85rem; cursor:pointer;">
                            <option value="all">كل الرتب</option>
                            <option value="customer">عملاء فقط</option>
                            <option value="staff">مناديب فقط</option>
                            <option value="admin">مدراء فقط</option>
                            <option value="blocked">الحسابات الموقوفة</option>
                        </select>
                        <select id="intelPlayerFilter" title="تصفية مستخدمي المشغل" style="display:none; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); color:#fff; border-radius:10px; padding:9px 14px; font-family:inherit; outline:none; font-size:0.85rem; cursor:pointer;">
                            <option value="all">كل المستخدمين</option>
                            <option value="active">النشطون الآن</option>
                            <option value="soon">ينتهي خلال 7 أيام</option>
                            <option value="expired">اشتراكات منتهية</option>
                        </select>
                        <button type="button" class="intel-btn-export" id="intelExportBtn">
                            <i class="fas fa-file-excel"></i> تصدير البيانات (CSV)
                        </button>
                        <button type="button" class="intel-btn-export" onclick="mzShowOrphanAccounts()" style="border-color:rgba(245,158,11,0.5); color:#fbbf24;" title="حسابات دخول بدون بيانات (تسجيل لم يكتمل)">
                            <i class="fas fa-user-slash"></i> حسابات ناقصة
                        </button>
                    </div>
                </div>

                <div class="users-intel-body" id="usersIntelBody">
                    <div style="text-align:center; padding: 40px 20px; color:#94a3b8;">
                        <i class="fas fa-spinner fa-spin" style="font-size:28px; color:#a855f7; margin-bottom:12px;"></i>
                        <p>جاري جلب البيانات المباشرة من السحابة...</p>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        document.getElementById('usersIntelCloseBtn').onclick = closeUsersIntelModal;
        overlay.onclick = function (e) {
            if (e.target === overlay) closeUsersIntelModal();
        };

        // البحث بعد توقف الكتابة قليلاً، لا مع كل حرف
        document.getElementById('intelSearchInput').addEventListener('input', () => {
            clearTimeout(usersIntelSearchTimer);
            usersIntelSearchTimer = setTimeout(() => {
                usersIntelShowLimit = USERS_INTEL_PAGE;
                if (['notifs', 'hosts', 'vpn', 'health', 'stream'].includes(usersIntelActiveTab)) switchUsersIntelTab('customers');
                else renderUsersIntelContent();
            }, 200);
        });

        document.getElementById('intelRoleFilter').addEventListener('change', () => {
            usersIntelShowLimit = USERS_INTEL_PAGE;
            renderUsersIntelContent();
        });

        document.getElementById('intelPlayerFilter').addEventListener('change', (e) => {
            usersIntelPlayerFilter = e.target.value || 'all';
            usersIntelShowLimit = USERS_INTEL_PAGE;
            renderUsersIntelContent();
        });

        document.getElementById('intelExportBtn').onclick = exportUsersIntelData;

        // زر "عرض المزيد" أسفل الجدول
        document.getElementById('usersIntelBody').addEventListener('click', (e) => {
            const more = e.target.closest && e.target.closest('[data-intel-more]');
            if (!more) return;
            usersIntelShowLimit += USERS_INTEL_PAGE;
            renderUsersIntelContent({ keepScroll: true });
        });

        // دعم زر Escape للإغلاق (ليس أثناء نافذة منبثقة فوقها كبطاقة العميل)
        window.addEventListener('keydown', (e) => {
            if (!usersIntelModalOpen || !(e.key === 'Escape' || e.keyCode === 27)) return;
            if (typeof Swal !== 'undefined' && Swal.isVisible && Swal.isVisible()) return;
            closeUsersIntelModal();
        });
    }

    overlay.style.display = 'flex';
    usersIntelModalOpen = true;
    usersIntelShowLimit = USERS_INTEL_PAGE;
    // البيانات المحفوظة من الفتح السابق تظهر فوراً، ثم تتحدث من السحابة
    if (usersIntelCustomersCache.length || usersIntelPlayerDocsCache.length) {
        if (usersIntelActiveTab === 'notifs') openNotificationsReport();
        else if (usersIntelActiveTab === 'hosts') openServerHostsTab();
        else if (usersIntelActiveTab === 'vpn') openVpnServersTab();
        else if (usersIntelActiveTab === 'health') openDataHealthTab();
        else if (usersIntelActiveTab === 'stream') openStreamStatsTab();
        else renderUsersIntelContent();
    }

    // البدء في جلب البيانات الحية
    subscribeUsersIntelData();
};

window.closeUsersIntelModal = function () {
    const overlay = document.getElementById('usersIntelModalOverlay');
    if (overlay) overlay.style.display = 'none';
    usersIntelModalOpen = false;
    // إيقاف المستمعين عند الإغلاق: كانا يبقيان يعملان بعد إغلاق النافذة، فكل تعديل على أي عميل
    // يعيد قراءة مجموعة العملاء كاملة وسجلات المشغل من فايربيز بلا فائدة (قراءات مدفوعة).
    // تُفتح من جديد عند فتح النافذة (subscribeUsersIntelData).
    try { if (usersIntelCustomersUnsub) usersIntelCustomersUnsub(); } catch (e) { }
    try { if (usersIntelLogsUnsub) usersIntelLogsUnsub(); } catch (e) { }
    usersIntelCustomersUnsub = null;
    usersIntelLogsUnsub = null;
    usersIntelRoleUnsubs.forEach(function (u) { try { u(); } catch (e) { } });
    usersIntelRoleUnsubs = [];
};

/**
 * تقرير الإشعارات: لكل إشعار عدد من رآه ومن ضغط عليه، والضغط عليه يعرض أسماءهم.
 * المصدر: notification_views (يكتبه جهاز العميل لحظة ظهور الإشعار عنده).
 */
/**
 * حذف حساب عميل نهائياً: بياناته وحساب دخوله معاً (دالة deleteCustomer في السيرفر).
 * الحذف من قاعدة البيانات وحده كان يترك حساب الدخول قائماً، فيبقى الرقم محجوزاً ولا
 * يستطيع صاحبه التسجيل من جديد. العملية تُسجَّل في سجل الحركات ولا يمكن التراجع عنها.
 */
window.deleteCustomerAccount = async function (uid, name, phone) {
    if (!uid) return;
    const label = (name || 'هذا العميل') + (phone ? ' (' + phone + ')' : '');
    const confirmed = await showConfirm(
        'سيُحذف حساب ' + label + ' نهائياً: بياناته وحساب دخوله واشتراكاته المحفوظة.\n' +
        'لا يمكن التراجع عن هذه العملية.\n\nهل أنت متأكد؟',
        { title: 'حذف حساب عميل', okText: 'نعم، احذف نهائياً', danger: true }
    );
    if (!confirmed) return false;

    try {
        if (typeof functions === 'undefined' || !functions) throw new Error('خدمة الحذف غير متاحة في هذه الصفحة');
        showToast('جاري حذف الحساب...', 'info', 2000);
        const res = await functions.httpsCallable('deleteCustomer')({ uid: uid });
        const data = (res && res.data) || {};
        if (!data.ok) throw new Error('تعذر حذف الحساب');

        // إزالة الصف فوراً بدل انتظار تحديث القائمة
        usersIntelCustomersCache = usersIntelCustomersCache.filter(function (c) { return c.id !== uid; });
        renderUsersIntelContent();
        if (data.subsError) {
            showToast('تم حذف الحساب، لكن تعذر حذف بعض اشتراكاته المحفوظة: ' + data.subsError, 'error', 8000);
        }
        if (data.ordersError) {
            showToast('تم حذف الحساب، لكن تعذر مسح بياناته من طلبات الموقع: ' + data.ordersError, 'error', 8000);
        }
        if (!data.subsError && !data.ordersError) {
            showToast('تم حذف حساب ' + (data.name || label) + ' نهائياً', 'success', 4000);
        }
        return true;
    } catch (e) {
        console.error('delete customer failed', e);
        showToast('تعذر الحذف: ' + ((e && e.message) || 'خطأ في الاتصال'), 'error', 6000);
        return false;
    }
};

window.openNotificationsReport = async function (limitN) {
    const lim = Math.min(Math.max(Number(limitN) || 20, 20), 200);
    const box = document.getElementById('usersIntelBody');
    const firestore = window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
    if (!box || !firestore) return;
    // كان التبويب النشط يبقى "العملاء"، فأي تحديث حي لبيانات العملاء يمسح التقرير ويعيد جدول العملاء
    usersIntelActiveTab = 'notifs';
    document.querySelectorAll('.intel-tab-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById('tabBtnNotifs');
    if (btn) btn.classList.add('active');
    const toolbar = document.querySelector('#usersIntelModalOverlay .users-intel-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    box.innerHTML = '<div class="intel-loading">جاري جلب تقرير الإشعارات...</div>';
    try {
        const snap = await firestore.collection('broadcast_notifications').orderBy('timestamp', 'desc').limit(lim).get();
        if (snap.empty) {
            box.innerHTML = '<div class="intel-empty">لا توجد إشعارات مرسلة بعد</div>';
            return;
        }
        let rows = '';
        if (usersIntelActiveTab !== 'notifs') return; // انتقل المدير لتبويب آخر أثناء الجلب
        snap.forEach(doc => {
            const d = doc.data() || {};
            const when = d.timestamp ? new Date(d.timestamp).toLocaleString('ar-LY', { dateStyle: 'short', timeStyle: 'short' }) : '-';
            const state = d.pending ? '<span style="color:#fbbf24;">⏰ مجدول</span>' : '<span style="color:#22c55e;">تم الإرسال</span>';
            rows += `<tr>
                <td>${escNotifH(d.title || '')}</td>
                <td>${escNotifH(when)}</td>
                <td>${state}</td>
                <td style="font-weight:800;">${Number(d.seenCount || 0)}</td>
                <td style="font-weight:800;">${Number(d.clickCount || 0)}</td>
                <td><button type="button" class="intel-mini-btn" onclick="openNotificationViewers(${intelJsArg(doc.id)})">عرض الأسماء</button></td>
            </tr>`;
        });
        box.innerHTML = `
            <div class="intel-notifs-report">
                <table class="intel-table">
                    <thead><tr><th>الإشعار</th><th>التاريخ</th><th>الحالة</th><th title="عدد الأجهزة (هاتف أو كمبيوتر أو متصفح) التي ظهر عليها الإشعار، بحساب أو بلا حساب">ظهر على أجهزة</th><th title="عدد الأجهزة التي ضغطت على الإشعار">ضغطوا (أجهزة)</th><th></th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
                ${snap.size >= lim && lim < 200 ? `<div style="text-align:center; padding:10px;"><button type="button" class="intel-btn-export" style="margin:0 auto;" onclick="openNotificationsReport(${lim + 20})"><i class="fas fa-chevron-down"></i> عرض إشعارات أقدم</button></div>` : ''}
                <p class="intel-note">«ظهر على أجهزة» يعدّ كل جهاز ظهر عليه الإشعار (حتى بلا تسجيل دخول، والعميل بجهازين يُعدّ مرتين). «عرض الأسماء» يبيّن الحسابات المسجّلة التي ظهر لها الإشعار ومن ضغط منها، فعددها أقل عادة.</p>
                <div id="notifViewersBox"></div>
            </div>`;
    } catch (e) {
        console.error('notifications report failed', e);
        box.innerHTML = '<div class="intel-empty">تعذر جلب التقرير</div>';
    }
};

/** يجلب كل وثائق استعلام على صفحات (500) حتى سقف معقول، بدل حد ثابت كان يقصّ النتائج */
async function intelFetchAllPaged(query, maxDocs) {
    const FieldPath = firebase.firestore.FieldPath;
    const out = [];
    let last = null;
    while (out.length < maxDocs) {
        let q = query.orderBy(FieldPath.documentId()).limit(500);
        if (last) q = q.startAfter(last);
        const snap = await q.get();
        snap.forEach(d => out.push(d));
        if (snap.size < 500) break;
        last = snap.docs[snap.docs.length - 1];
    }
    return out;
}
const NOTIF_VIEWERS_PAGE = 300;
// زر «عرض المزيد» يعيد الرسم من نفس الجلب (دقيقتان) بدل قراءة كل الوثائق من جديد
const intelPagedCache = {};
async function intelCachedPaged(key, query) {
    const c = intelPagedCache[key];
    if (c && Date.now() - c.at < 2 * 60 * 1000) return c.docs;
    const docs = await intelFetchAllPaged(query, 20000);
    intelPagedCache[key] = { at: Date.now(), docs: docs };
    return docs;
}

window.openNotificationViewers = async function (notifId, showN) {
    const firestore = window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
    if (!firestore || !notifId) return;
    let target = document.getElementById('notifViewersBox');
    if (!target) {
        // من سجل نافذة الإرسال: افتح مركز العملاء على تقرير الإشعارات
        if (!document.getElementById('usersIntelBody') || !usersIntelModalOpen) {
            if (typeof closeBroadcastModal === 'function') closeBroadcastModal();
            if (typeof openUsersIntelModal === 'function') openUsersIntelModal();
        }
        await window.openNotificationsReport();
        target = document.getElementById('notifViewersBox');
        if (!target) return;
    }
    target.innerHTML = '<div class="intel-loading">جاري جلب الأسماء...</div>';
    try {
        // كل الأجهزة (أندرويد والكمبيوتر والموقع) من عدّاد السيرفر، حسب المنصة
        let devicesLine = '';
        try {
            const devDocs = await intelCachedPaged('dev_' + notifId, firestore.collection('notification_devices').where('notificationId', '==', notifId));
            const per = {}; let clicks = 0;
            const devUids = new Set();
            devDocs.forEach(d => { const x = d.data() || {}; const k = x.platform || 'other'; per[k] = (per[k] || 0) + 1; if (x.clicked) clicks++; if (x.uid) devUids.add(x.uid); });
            // الحسابات = المعرّفات الفريدة من الأجهزة (كل المنصات) ومن سجل الأسماء معاً
            try {
                const vd = await intelCachedPaged('view_' + notifId, firestore.collection('notification_views').where('notificationId', '==', notifId));
                vd.forEach(d => { const u = (d.data() || {}).uid; if (u) devUids.add(u); });
            } catch (e) { }
            const names = { android: '📱 تطبيق أندرويد', 'android-web': '📱 أندرويد (الموقع)', windows: '💻 ويندوز', web: '🌐 متصفح', other: 'أخرى' };
            if (devDocs.length) devicesLine = '<div class="intel-note" style="margin:6px 0 10px;">📟 ظهر على <b>' + devDocs.length + '</b> جهاز (' + Object.keys(per).map(k => (names[k] || escNotifH(k)) + ': <b>' + per[k] + '</b>').join(' · ') + `) · 👤 حسابات مسجّلة ظهر لها: <b>${devUids.size}</b> · 👆 أجهزة ضغطت عليه: <b>${clicks}</b></div>`;
        } catch (e) { }
        const viewDocs = await intelCachedPaged('view_' + notifId, firestore.collection('notification_views').where('notificationId', '==', notifId));
        const snap = { empty: !viewDocs.length, forEach: (fn) => viewDocs.forEach(fn) };
        if (snap.empty) {
            target.innerHTML = devicesLine + '<div class="intel-empty">لم يرَ هذا الإشعار أي عميل مسجّل الدخول بعد (أسماء الأشخاص تظهر لمن سجّل دخوله في الموقع)</div>';
            return;
        }
        const list = [];
        snap.forEach(doc => list.push(doc.data() || {}));
        list.sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0));
        // نسخ سابقة كانت تحفظ المشاهدة بلا اسم: نكمّله من بيانات العملاء (المحمّلة أو بقراءة بالمعرّفات)
        try {
            const byId = new Map((usersIntelCustomersCache || []).map(c => [c.id, c]));
            const missing = [...new Set(list.filter(v => !v.name && v.uid && !byId.has(v.uid)).map(v => v.uid))];
            for (let i = 0; i < missing.length; i += 30) {
                const part = missing.slice(i, i + 30);
                const q = await firestore.collection('customers')
                    .where(firebase.firestore.FieldPath.documentId(), 'in', part).get();
                q.forEach(d => byId.set(d.id, { id: d.id, ...d.data() }));
            }
            list.forEach(v => {
                const c = v.uid && byId.get(v.uid);
                if (!c) return;
                if (!v.name) v.name = [c.firstName, c.lastName].filter(Boolean).join(' ');
                if (c.phone) v.phone = c.phone;
            });
        } catch (e) { console.warn('viewer names fill notice:', e); }
        const limitShow = Math.max(Number(showN) || NOTIF_VIEWERS_PAGE, NOTIF_VIEWERS_PAGE);
        let rows = '';
        list.slice(0, limitShow).forEach(v => {
            rows += `<tr>
                <td>${escNotifH(v.name || 'عميل')}</td>
                <td dir="ltr">${escNotifH(v.phone || '')}</td>
                <td>${escNotifH(v.device || '')}</td>
                <td>${v.seenAt ? escNotifH(new Date(v.seenAt).toLocaleString('ar-LY', { dateStyle: 'short', timeStyle: 'short' })) : '-'}</td>
                <td>${v.clicked ? '✅ ضغط عليه' : '—'}</td>
            </tr>`;
        });
        if (usersIntelActiveTab !== 'notifs') return;
        target.innerHTML = devicesLine + `
            <h4 class="intel-sub-title">حسابات مسجّلة ظهر لها الإشعار (${list.length}) · ضغطوا عليه: ${list.filter(v => v.clicked).length}${list.length > limitShow ? ' — معروض ' + limitShow : ''}</h4>
            <table class="intel-table">
                <thead><tr><th>الاسم</th><th>الهاتف</th><th>الجهاز</th><th>وقت الظهور</th><th>الضغط</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
            ${list.length > limitShow ? `<div style="text-align:center; padding:10px;"><button type="button" class="intel-btn-export" style="margin:0 auto;" onclick="openNotificationViewers(${intelJsArg(notifId)}, ${limitShow + NOTIF_VIEWERS_PAGE})"><i class="fas fa-chevron-down"></i> عرض المزيد (${limitShow} من ${list.length})</button></div>` : ''}`;
        try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { }
    } catch (e) {
        console.error('viewers failed', e);
        target.innerHTML = '<div class="intel-empty">تعذر جلب الأسماء</div>';
    }
};

// ==========================================
// مركز سلامة البيانات: فحص عند الطلب من السيرفر (adminDataHealth)
// ==========================================
let mzHealthLast = null;
window.openDataHealthTab = async function (opts) {
    const box = document.getElementById('usersIntelBody');
    if (!box) return;
    usersIntelActiveTab = 'health';
    document.querySelectorAll('.intel-tab-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById('tabBtnHealth');
    if (btn) btn.classList.add('active');
    const toolbar = document.querySelector('#usersIntelModalOverlay .users-intel-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    box.scrollTop = 0;
    if (mzHealthLast && !(opts && opts.refresh)) { renderDataHealth(mzHealthLast); return; }
    box.innerHTML = '<div class="intel-loading">جاري فحص قاعدة البيانات كاملة (قد يأخذ دقيقة)...</div>';
    try {
        if (typeof functions === 'undefined' || !functions) throw new Error('خدمة السيرفر غير متاحة في هذه الصفحة');
        const res = await functions.httpsCallable('adminDataHealth', { timeout: 300000 })({});
        mzHealthLast = (res && res.data) || {};
        if (usersIntelActiveTab === 'health') renderDataHealth(mzHealthLast);
    } catch (e) {
        console.error('data health failed', e);
        if (usersIntelActiveTab === 'health') box.innerHTML = `<div class="intel-empty">تعذر الفحص: ${safeIntelEsc((e && e.message) || 'خطأ')}<br><span style="font-size:0.8rem;">تأكد من نشر الدالة adminDataHealth</span></div>`;
    }
};

function renderDataHealth(r) {
    const box = document.getElementById('usersIntelBody');
    if (!box || usersIntelActiveTab !== 'health') return;
    const esc = safeIntelEsc;
    const c = r.counts || {};
    const sec = (ok, icon, title, count, body, action) => `
        <div style="border:1px solid ${ok ? 'rgba(34,197,94,0.3)' : 'rgba(251,191,36,0.4)'}; background:${ok ? 'rgba(34,197,94,0.06)' : 'rgba(251,191,36,0.06)'}; border-radius:12px; padding:12px 14px; margin-bottom:10px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                <div style="font-weight:800; color:#fff;">${ok ? '✅' : '⚠️'} ${icon} ${title} <span style="color:${ok ? '#4ade80' : '#fbbf24'};">(${count})</span></div>
                ${action || ''}
            </div>
            ${body ? `<div style="margin-top:8px; font-size:0.8rem; color:#cbd5e1;">${body}</div>` : ''}
        </div>`;
    const table = (head, rows) => rows.length ? `<div class="intel-table-responsive" style="max-height:260px; overflow:auto;"><table class="intel-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '';
    const fmtD = (v) => { const t = new Date(v).getTime(); return isNaN(t) || !t ? '-' : new Date(t).toLocaleDateString('ar-LY'); };
    const delBtn = (uid, label, phone) => `<button type="button" class="intel-btn-delete" title="حذف نهائي (حساب الدخول والملف)" onclick="mzHealthDelete(${intelJsArg(uid)}, ${intelJsArg(label)}, ${intelJsArg(phone)})"><i class="fas fa-trash-alt"></i></button>`;

    const oa = r.orphanAuth || { count: 0, items: [] };
    const na = r.noAuth || { count: 0, items: [] };
    const mf = r.missingFields || { count: 0, items: [] };
    const dp = r.dupPhones || { count: 0, items: [] };
    const bg = r.bannedGone || { count: 0, items: [] };
    const lr = r.legacyRoles || { count: 0, items: [] };
    const bn = r.banNotApplied || { count: 0, items: [] };
    const dn = r.disabledNoBan || { count: 0, items: [] };
    const lg = r.logs || {};
    const ret = r.retentionDays || {};
    const oldestDays = lg.oldestMs ? Math.floor((Date.now() - lg.oldestMs) / 86400000) : 0;

    let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
            <div style="color:#94a3b8; font-size:0.8rem;">آخر فحص: ${esc(new Date(r.at || Date.now()).toLocaleString('ar-LY'))} · ملفات العملاء ${c.customers || 0} · حسابات الدخول ${c.authUsers || 0} · المدراء ${c.admins || 0} · الموقوفون ${c.banned || 0} · الاشتراكات المحفوظة ${c.subscriptions || 0}</div>
            <button type="button" class="intel-btn-export" onclick="openDataHealthTab({refresh:true})"><i class="fas fa-sync"></i> فحص من جديد</button>
        </div>`;
    html += sec(!oa.count, '👻', 'حسابات دخول بلا ملف عميل (تظهر بلا اسم)', oa.count,
        oa.count ? 'سجّلوا ولم يكتمل ملفهم. يُطلب منهم إكمال بياناتهم عند الدخول، أو احذفها إن كانت قديمة.' + table(['الهاتف', 'أُنشئ', 'آخر دخول', ''], oa.items.map(x => `<tr><td dir="ltr">${esc(x.phone)}</td><td>${esc(fmtD(x.created))}</td><td>${esc(fmtD(x.lastLogin))}</td><td>${delBtn(x.uid, 'حساب بلا ملف', x.phone)}</td></tr>`)) : '');
    html += sec(!na.count, '📄', 'ملفات عملاء بلا حساب دخول (لا يقدرون يدخلون)', na.count,
        na.count ? table(['الاسم', 'الهاتف', ''], na.items.map(x => `<tr><td>${esc(x.name || '-')}</td><td dir="ltr">${esc(x.phone)}</td><td>${delBtn(x.uid, x.name || 'ملف بلا حساب', x.phone)}</td></tr>`)) : '');
    html += sec(!bn.count, '🔓', 'إيقافات غير مكتملة (موقوف في اللوحة لكن الحساب مفعّل أو لم تنتهِ جلساته)', bn.count,
        bn.count ? table(['الاسم', 'الهاتف', 'المشكلة', ''], bn.items.map(x => `<tr><td>${esc(x.name || '-')}</td><td dir="ltr">${esc(x.phone || '')}</td><td>${esc(x.problem)}</td><td><button type="button" class="intel-mini-btn" onclick="mzHealthBan(${intelJsArg(x.uid)}, 'ban')">إعادة تطبيق الإيقاف</button></td></tr>`)) : '');
    html += sec(!dn.count, '🧊', 'حسابات دخول معطّلة بلا تسجيل إيقاف (لا تظهر في الموقوفين)', dn.count,
        dn.count ? 'لا يستطيع صاحبها الدخول، ولا يوجد لها سجل إيقاف ترفعه منه. اختر: تسجيلها كإيقاف، أو إعادة تفعيلها.' + table(['الاسم', 'الهاتف', ''], dn.items.map(x => `<tr><td>${esc(x.name || '-')}</td><td dir="ltr">${esc(x.phone || '')}</td><td style="white-space:nowrap;"><button type="button" class="intel-mini-btn" onclick="mzHealthBan(${intelJsArg(x.uid)}, 'ban')">تسجيل كإيقاف</button> <button type="button" class="intel-mini-btn" onclick="mzHealthBan(${intelJsArg(x.uid)}, 'unban')">إعادة تفعيل</button></td></tr>`)) : '');
    html += sec(!dp.count, '📞', 'أرقام هاتف مكررة في أكثر من ملف', dp.count,
        dp.count ? table(['الرقم', 'الحسابات'], dp.items.map(x => `<tr><td dir="ltr">${esc(x.phone)}</td><td>${x.accounts.map(a => `<a href="#" onclick="openCustomerDetailNotes(${intelJsArg(a.uid)}, ${intelJsArg(a.name)}, ${intelJsArg(x.phone)}); return false;" style="color:#38bdf8;">${esc(a.name || a.uid.slice(0, 8))}</a>`).join(' · ')}</td></tr>`)) : '');
    html += sec(!mf.count, '✏️', 'ملفات ناقصة (بلا اسم أو هاتف)', mf.count,
        mf.count ? table(['الاسم', 'الهاتف', 'الناقص', ''], mf.items.map(x => `<tr><td>${esc(x.name || '-')}</td><td dir="ltr">${esc(x.phone || '-')}</td><td>${esc(x.missing)}</td><td><button type="button" class="intel-btn-copy" onclick="openCustomerDetailNotes(${intelJsArg(x.uid)}, ${intelJsArg(x.name)}, ${intelJsArg(x.phone)})"><i class="fas fa-id-card"></i></button></td></tr>`)) : '');
    html += sec(!lr.count, '🏷️', 'رتب قديمة شكلية («مدير» أو «محظور» بلا صلاحية أو إيقاف حقيقي)', lr.count,
        lr.count ? 'لم يكن لهذه الرتب أي أثر. صحّحها إلى «عميل»، وإن أردت إيقاف أحد فاستعمل «إيقاف الحساب».' + table(['الاسم', 'الرتبة المكتوبة', ''], lr.items.map(x => `<tr><td>${esc(x.name || '-')}</td><td>${esc(x.role)}</td><td><button type="button" class="intel-mini-btn" onclick="mzHealthFixRole(${intelJsArg(x.uid)})">تصحيح لعميل</button></td></tr>`)) : '');
    html += sec(!(r.orphanSubs && r.orphanSubs.count), '🗂️', 'اشتراكات محفوظة لحسابات محذوفة', (r.orphanSubs && r.orphanSubs.count) || 0,
        [r.subsNoUid ? `و ${r.subsNoUid} اشتراك محفوظ بلا حساب (من زوار قدامى) — تُترك.` : '',
         (r.orphanSubs && r.orphanSubs.keptForAuth) ? `و ${r.orphanSubs.keptForAuth} اشتراك لحسابات دخول موجودة ملفها ناقص — محمية من الحذف.` : ''].filter(Boolean).join(' '),
        (r.orphanSubs && r.orphanSubs.count) ? `<button type="button" class="intel-mini-btn" onclick="mzHealthFix('orphan_subs')">حذفها</button>` : '');
    html += sec(!(r.stalePlayer && r.stalePlayer.count), '💤', `حضور مشغل لم يُستعمل منذ أكثر من ${(r.stalePlayer && r.stalePlayer.days) || 180} يوماً`, (r.stalePlayer && r.stalePlayer.count) || 0,
        '', (r.stalePlayer && r.stalePlayer.count) ? `<button type="button" class="intel-mini-btn" onclick="mzHealthFix('stale_player_users')">تنظيفها</button>` : '');
    html += sec(!bg.count, '🚫', 'إيقافات لحسابات لم تعد موجودة', bg.count,
        bg.count ? table(['الاسم', 'المعرّف'], bg.items.map(x => `<tr><td>${esc(x.name || '-')}</td><td style="font-family:monospace;">${esc(x.uid.slice(0, 12))}…</td></tr>`)) + 'تبقى لتظهر شاشة الإيقاف لأي جلسة قديمة؛ لا ضرر منها.' : '');
    const hi = r.hostIssues || [];
    html += sec(!hi.length, '🌐', 'هوستات غير صالحة', hi.length, hi.length ? table(['السيرفر', 'الهوست'], hi.map(x => `<tr><td>${esc(x.code)}</td><td dir="ltr">${esc(x.host)}</td></tr>`)) : '');
    html += sec(!lg.error && oldestDays <= (ret.long || 180) + 2, '🗄️', 'سجل الحركات', lg.total != null ? lg.total : '-',
        lg.error ? 'تعذر قراءة السجل: ' + esc(lg.error) :
            `أقدم حركة عمرها ${oldestDays} يوم. مدد الحفظ حسب النوع: التصفح والمشاهدة ${ret.routine || 30} يوم، العادي ${ret.normal || 60}، الدخول ${ret.auth || 90}، الأمن والمال وعمليات المدير ${ret.long || 180}. ` +
            (lg.viewsWithoutName ? `و ${lg.viewsWithoutName} مشاهدة إشعار محفوظة بلا اسم (قديمة، يكتمل اسمها تلقائياً في التقرير).` : ''));
    box.innerHTML = html;
}

window.mzHealthDelete = async function (uid, label, phone) {
    const done = await window.deleteCustomerAccount(uid, label, phone);
    if (done && mzHealthLast) {
        ['orphanAuth', 'noAuth', 'missingFields'].forEach(k => {
            const g = mzHealthLast[k];
            if (!g || !g.items) return;
            const before = g.items.length;
            g.items = g.items.filter(x => x.uid !== uid);
            g.count -= (before - g.items.length);
        });
        renderDataHealth(mzHealthLast);
    }
};

window.mzHealthBan = async function (uid, what) {
    const ok = await showConfirm(what === 'ban' ? 'تطبيق إيقاف الحساب كاملاً (تعطيل الدخول وإنهاء الجلسات وتسجيله في الموقوفين)؟' : 'إعادة تفعيل حساب الدخول هذا؟', { title: 'سلامة البيانات', okText: 'نعم', danger: what === 'ban' });
    if (!ok) return;
    try {
        if (what === 'ban') {
            const res = await window.adminBanAccount(uid);
            const m = window.mzBanResultMessage ? window.mzBanResultMessage(res, '') : { text: 'تم ✅', type: 'success' };
            showToast(m.text, m.type, m.type === 'success' ? 4000 : 10000);
        } else {
            await window.adminUnbanAccount(uid);
            showToast('تم إعادة تفعيل الحساب ✅', 'success', 3000);
        }
        openDataHealthTab({ refresh: true });
    } catch (e) {
        showToast('تعذر التنفيذ: ' + ((e && e.message) || ''), 'error', 6000);
    }
};

window.mzHealthFixRole = async function (uid) {
    const firestore = window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
    if (!firestore) return;
    try {
        await firestore.collection('customers').doc(uid).update({ role: 'customer' });
        if (mzHealthLast && mzHealthLast.legacyRoles) {
            mzHealthLast.legacyRoles.items = mzHealthLast.legacyRoles.items.filter(x => x.uid !== uid);
            mzHealthLast.legacyRoles.count = mzHealthLast.legacyRoles.items.length;
            renderDataHealth(mzHealthLast);
        }
        showToast('تم التصحيح لعميل', 'success', 2500);
    } catch (e) {
        showToast('تعذر التصحيح: ' + ((e && e.message) || ''), 'error', 5000);
    }
};

window.mzHealthFix = async function (fix) {
    const label = fix === 'orphan_subs' ? 'حذف الاشتراكات المحفوظة لحسابات محذوفة' : 'حذف حضور المشغل القديم جداً';
    const ok = await showConfirm(label + '؟\nهذا الحذف نهائي ويُسجَّل في سجل الحركات.', { title: 'سلامة البيانات', okText: 'نعم، نفّذ', danger: true });
    if (!ok) return;
    try {
        const res = await functions.httpsCallable('adminDataHealth', { timeout: 300000 })({ fix: fix });
        const d = (res && res.data) || {};
        showToast('تم: حُذف ' + (d.deleted || 0), 'success', 4000);
        openDataHealthTab({ refresh: true });
    } catch (e) {
        showToast('تعذر التنفيذ: ' + ((e && e.message) || ''), 'error', 6000);
    }
};

function escNotifH(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// ==========================================
// هوستات السيرفرات (المدير العام فقط): وثيقة server_hosts/current
// ==========================================
// تقرأها كل البرامج (أندرويد والكمبيوتر) ودالة الإشعارات، فيصل التغيير للعملاء بلا تحديث للبرنامج
// ولا إعادة تسجيل دخول. الوثيقة قراءتها عامة: لا نضع فيها اسم المدير أو أي بيانات شخصية،
// ومن غيّر ماذا يُسجَّل في سجل الحركات (activity_logs) الخاص بالمدير.
const MZ_ADMIN_SERVERS = [
    { code: '001', name: 'سيرفر اكس', logo: 'photo/x.jpeg', host: 'http://cafott.com' },
    { code: '002', name: 'سيرفر نوفا', logo: 'photo/nova.jpeg', host: 'http://nv2egy.com:80' },
    { code: '003', name: 'سيرفر مارفل', logo: 'photo/marvel.jpeg', host: 'http://mar22.sbs' },
    { code: '004', name: 'سيرفر مافين', logo: 'photo/maven.jpeg', host: 'http://pk8dkz.mvten.net' },
    { code: '005', name: 'سيرفر ميجا', logo: 'photo/mega.jpeg', host: 'http://mgtv.pro' },
    { code: '006', name: 'سيرفر نينجا', logo: 'photo/ninja.jpeg', host: 'http://n1.new2027.xyz:80' },
    { code: '007', name: 'سيرفر MH', logo: 'photo/mh.png', host: 'http://24.mhpro1.xyz:80' }
];
const MZ_HOSTS_LOG_MAX = 30;
let mzHostsDoc = null;

/** نفس شرط البرامج: http(s)://اسم[:منفذ] بلا مسار. يقبل الكتابة بلا http:// ويضيفها. */
function mzNormalizeAdminHost(v) {
    // مسافة داخل الهوست خطأ كتابة: يُرفض وينبَّه المدير، لا نحذفها بصمت فنحفظ هوستاً لم يقصده
    let h = String(v == null ? '' : v).trim().replace(/\/+$/, '');
    if (h && !/^https?:\/\//i.test(h)) h = 'http://' + h;
    const m = h.match(/^https?:\/\/[a-z0-9.-]+(?::(\d{1,5}))?$/i);
    if (!m) return '';
    // منفذ خارج 1..65535 (مثل 99999) كان يُقبل ويُحفظ فيفشل الاتصال عند كل العملاء
    if (m[1] != null && (Number(m[1]) < 1 || Number(m[1]) > 65535)) return '';
    return h.replace(/^HTTP/i, x => x.toLowerCase());
}

function mzServerHostsDb() {
    return window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
}

function mzCurrentHostOf(code) {
    const hosts = (mzHostsDoc && mzHostsDoc.hosts) || {};
    const s = MZ_ADMIN_SERVERS.find(x => x.code === code);
    return mzNormalizeAdminHost(hosts[code]) || (s ? s.host : '');
}

window.openServerHostsTab = async function () {
    const box = document.getElementById('usersIntelBody');
    const firestore = mzServerHostsDb();
    if (!box || !firestore) return;
    usersIntelActiveTab = 'hosts';
    document.querySelectorAll('.intel-tab-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById('tabBtnHosts');
    if (btn) btn.classList.add('active');
    const toolbar = document.querySelector('#usersIntelModalOverlay .users-intel-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    box.scrollTop = 0;
    box.innerHTML = '<div class="intel-loading">جاري جلب هوستات السيرفرات...</div>';
    try {
        const snap = await firestore.collection('server_hosts').doc('current').get();
        mzHostsDoc = snap.exists ? (snap.data() || {}) : {};
    } catch (e) {
        console.error('server hosts load failed', e);
        if (usersIntelActiveTab === 'hosts') box.innerHTML = '<div class="intel-empty">تعذر جلب هوستات السيرفرات، تأكد من الاتصال وأعد المحاولة</div>';
        return;
    }
    if (usersIntelActiveTab !== 'hosts') return; // انتقل المدير لتبويب آخر أثناء الجلب
    renderServerHostsTab();
};

function renderServerHostsTab() {
    const box = document.getElementById('usersIntelBody');
    if (!box) return;
    const hosts = (mzHostsDoc && mzHostsDoc.hosts) || {};
    let rows = '';
    MZ_ADMIN_SERVERS.forEach(s => {
        const cur = mzCurrentHostOf(s.code);
        const isDefault = !mzNormalizeAdminHost(hosts[s.code]) || cur === s.host;
        rows += `<tr>
            <td style="white-space:nowrap;"><img src="${escNotifH(s.logo)}" alt="" style="width:34px;height:34px;border-radius:8px;object-fit:cover;vertical-align:middle;margin-inline-end:8px;">${escNotifH(s.name)}</td>
            <td style="font-weight:800;">${s.code}</td>
            <td style="min-width:260px;">
                <input type="text" dir="ltr" spellcheck="false" autocomplete="off" class="mz-host-input" data-code="${s.code}" value="${escNotifH(cur)}"
                    style="width:100%; box-sizing:border-box; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.14); color:#fff; border-radius:9px; padding:9px 12px; font-family:monospace; font-size:0.9rem; outline:none;">
                ${isDefault ? '' : `<div style="font-size:0.72rem; color:#64748b; margin-top:4px;">الأصلي: <span dir="ltr">${escNotifH(s.host)}</span></div>`}
            </td>
            <td><button type="button" class="intel-mini-btn" onclick="testServerHost(${intelJsArg(s.code)}, this)" title="فحص حقيقي من السيرفر بطلب واحد هادئ">فحص</button></td>
        </tr>`;
    });

    const log = Array.isArray(mzHostsDoc && mzHostsDoc.log) ? mzHostsDoc.log : [];
    let logRows = '';
    log.forEach((e, i) => {
        const s = MZ_ADMIN_SERVERS.find(x => x.code === e.code);
        const when = e.at ? new Date(e.at).toLocaleString('ar-LY', { dateStyle: 'short', timeStyle: 'short' }) : '-';
        const canRevert = mzNormalizeAdminHost(e.from) && mzNormalizeAdminHost(e.from) !== mzCurrentHostOf(e.code);
        logRows += `<tr>
            <td>${escNotifH(when)}</td>
            <td>${escNotifH(s ? s.name : e.code)}</td>
            <td dir="ltr" style="font-family:monospace; font-size:0.82rem;">${escNotifH(e.from || '')}</td>
            <td dir="ltr" style="font-family:monospace; font-size:0.82rem;">${escNotifH(e.to || '')}</td>
            <td>${canRevert ? `<button type="button" class="intel-mini-btn" onclick="revertServerHost(${i})">استرجاع السابق</button>` : '—'}</td>
        </tr>`;
    });

    box.innerHTML = `
        <div class="intel-hosts">
            <p class="intel-note" style="margin:0 0 12px; font-size:0.85rem; color:#94a3b8;">
                عند تغيير صاحب السيرفر لهوسته: اكتب الهوست الجديد أمام السيرفر واضغط حفظ. يصل لبرامج العملاء (أندرويد والكمبيوتر)
                خلال دقائق، بلا تحديث للبرنامج ولا إعادة تسجيل دخول. اكتبه بهذا الشكل: <span dir="ltr">http://example.com:80</span>
            </p>
            <table class="intel-table">
                <thead><tr><th>السيرفر</th><th>الكود</th><th>الهوست</th><th></th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
            <div style="display:flex; gap:10px; justify-content:center; margin:16px 0 6px; flex-wrap:wrap;">
                <button type="button" class="intel-btn-export" id="mzHostsSaveBtn" onclick="saveServerHosts()" style="border-color:rgba(34,197,94,0.55); color:#86efac; font-weight:800;">
                    <i class="fas fa-save"></i> حفظ التغييرات
                </button>
                <button type="button" class="intel-btn-export" onclick="renderServerHostsTab()" title="إلغاء ما كتبته والرجوع للهوستات الحالية">
                    <i class="fas fa-rotate-left"></i> تراجع عن الكتابة
                </button>
            </div>
            <h4 class="intel-sub-title">سجل التغييرات${log.length ? ` (${log.length})` : ''}</h4>
            ${log.length ? `<table class="intel-table">
                <thead><tr><th>التاريخ</th><th>السيرفر</th><th>من</th><th>إلى</th><th></th></tr></thead>
                <tbody>${logRows}</tbody>
            </table>` : '<div class="intel-empty">لم يُغيَّر أي هوست بعد</div>'}
            <p class="intel-note">زر "فحص" يفتح الهوست في نافذة جديدة: إن ظهرت صفحة فيها <span dir="ltr">user_info</span> فالهوست يعمل.</p>
        </div>`;
}
window.renderServerHostsTab = renderServerHostsTab;

window.testServerHost = async function (code, btn) {
    const input = document.querySelector(`.mz-host-input[data-code="${code}"]`);
    const h = mzNormalizeAdminHost(input ? input.value : mzCurrentHostOf(code));
    if (!h) return showToast('الهوست المكتوب غير صحيح. مثال: http://example.com:80', 'error', 5000);
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>'; }
    try {
        if (typeof functions === 'undefined' || !functions) throw new Error('no-functions');
        const res = await functions.httpsCallable('adminTestServerHost', { timeout: 30000 })({ host: h });
        const r = (res && res.data) || {};
        const msg = (r.message || '') + (r.ms ? ` — ${r.ms} ملي ثانية` : '');
        showToast((r.ok ? '✅ ' : (r.kind === 'wait' ? '⏳ ' : '⚠️ ')) + 'سيرفر ' + code + ': ' + msg, r.ok ? 'success' : (r.kind === 'wait' ? 'info' : 'error'), 8000);
    } catch (e) {
        // الدالة غير منشورة بعد أو خطأ اتصال: الطريقة القديمة (فتح الرابط)
        console.warn('host test fallback', e);
        window.open(h + '/player_api.php', '_blank', 'noopener');
        showToast('تعذر الفحص من السيرفر' + (e && e.message && e.message !== 'no-functions' ? ' (' + e.message + ')' : '') + '، ففتحنا الرابط بدلاً منه: إن ظهر نص (JSON) فالهوست يعمل', 'info', 8000);
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
    }
};

/** يكتب القائمة كاملة مع سطر في السجل لكل تغيير. changes: [{code, from, to}] */
async function mzWriteServerHosts(changes, title) {
    const firestore = mzServerHostsDb();
    if (!firestore) throw new Error('قاعدة البيانات غير متاحة في هذه الصفحة');
    const ref = firestore.collection('server_hosts').doc('current');
    // قراءة وكتابة في معاملة واحدة: لو حفظ مدير آخر في نفس اللحظة تُعاد المحاولة على أحدث نسخة
    // بدل أن يمسح أحدهما تغيير الآخر. ورموز سيرفرات لا تعرفها هذه النسخة (سيرفر جديد) تبقى كما هي.
    let entries = [];
    let written = null;
    await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const latest = snap.exists ? (snap.data() || {}) : {};
        const hosts = {};
        Object.keys(latest.hosts || {}).forEach(code => {
            const v = mzNormalizeAdminHost(latest.hosts[code]);
            if (v) hosts[code] = v;
        });
        MZ_ADMIN_SERVERS.forEach(s => { if (!hosts[s.code]) hosts[s.code] = s.host; });
        const now = Date.now();
        entries = [];
        changes.forEach(c => {
            if (hosts[c.code] === c.to) return;
            entries.push({ at: now, code: c.code, from: hosts[c.code] || '', to: c.to });
            hosts[c.code] = c.to;
        });
        if (!entries.length) { written = null; return; }
        const oldLog = Array.isArray(latest.log) ? latest.log : [];
        written = Object.assign({}, latest, { hosts: hosts, updatedAt: now, log: entries.concat(oldLog).slice(0, MZ_HOSTS_LOG_MAX) });
        tx.set(ref, written);
    });
    if (!entries.length || !written) return 0;
    mzHostsDoc = written;
    if (typeof logActivity === 'function') {
        try {
            logActivity({
                action: 'server_host_changed',
                category: 'iptv',
                severity: 'warning',
                title: title,
                details: { changes: entries.map(e => ({ code: e.code, from: e.from, to: e.to })) }
            });
        } catch (e) { }
    }
    return entries.length;
}

window.saveServerHosts = async function () {
    const inputs = Array.from(document.querySelectorAll('.mz-host-input'));
    const changes = [];
    for (const inp of inputs) {
        const code = inp.getAttribute('data-code');
        const s = MZ_ADMIN_SERVERS.find(x => x.code === code);
        const h = mzNormalizeAdminHost(inp.value);
        if (!h) {
            inp.style.borderColor = '#ef4444';
            inp.focus();
            return showToast(`هوست ${s ? s.name : code} غير صحيح. مثال: http://example.com:80`, 'error', 6000);
        }
        inp.style.borderColor = '';
        if (h !== mzCurrentHostOf(code)) changes.push({ code: code, from: mzCurrentHostOf(code), to: h, name: s ? s.name : code });
    }
    if (!changes.length) return showToast('لا توجد تغييرات للحفظ', 'info', 3000);

    const lines = changes.map(c => `${c.name}\nمن: ${c.from}\nإلى: ${c.to}`).join('\n\n');
    // أول حفظ (لا توجد وثيقة server_hosts/current بعد): باقي السيرفرات تُكتب بالهوستات الافتراضية
    // المعروضة في الجدول، فننبّه المدير يراجعها كلها قبل الحفظ لا السيرفر الذي عدّله فقط
    const firstSave = !(mzHostsDoc && mzHostsDoc.updatedAt);
    const firstNote = firstSave ? '\n\n⚠️ هذا أول حفظ للهوستات: باقي السيرفرات ستُحفظ بالهوستات الظاهرة في الجدول الآن وتصل لكل البرامج. راجعها كلها قبل الموافقة.' : '';
    const ok = await showConfirm(`سيتغيّر هوست ${changes.length === 1 ? 'سيرفر واحد' : changes.length + ' سيرفرات'} عند كل العملاء:\n\n${lines}${firstNote}\n\nهل أنت متأكد؟`,
        { title: 'تغيير هوستات السيرفرات', okText: 'نعم، احفظ', danger: true });
    if (!ok) return;

    const btn = document.getElementById('mzHostsSaveBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري الحفظ...'; }
    try {
        const n = await mzWriteServerHosts(changes, 'تغيير هوست: ' + changes.map(c => c.name).join('، '));
        showToast(n ? 'تم حفظ الهوستات ✅ تصل لبرامج العملاء خلال دقائق' : 'لا توجد تغييرات للحفظ', n ? 'success' : 'info', 5000);
    } catch (e) {
        console.error('save server hosts failed', e);
        showToast('تعذر الحفظ: ' + ((e && e.message) || 'خطأ في الاتصال'), 'error', 6000);
    }
    if (usersIntelActiveTab === 'hosts') renderServerHostsTab();
};

window.revertServerHost = async function (index) {
    const log = Array.isArray(mzHostsDoc && mzHostsDoc.log) ? mzHostsDoc.log : [];
    const e = log[index];
    const back = e && mzNormalizeAdminHost(e.from);
    if (!back) return;
    const s = MZ_ADMIN_SERVERS.find(x => x.code === e.code);
    const name = s ? s.name : e.code;
    const cur = mzCurrentHostOf(e.code);
    const ok = await showConfirm(`إرجاع هوست ${name} عند كل العملاء:\n\nمن: ${cur}\nإلى: ${back}\n\nهل أنت متأكد؟`,
        { title: 'استرجاع الهوست السابق', okText: 'نعم، استرجع', danger: true });
    if (!ok) return;
    try {
        await mzWriteServerHosts([{ code: e.code, to: back }], 'استرجاع هوست: ' + name);
        showToast('تم استرجاع هوست ' + name + ' ✅', 'success', 4000);
    } catch (err) {
        console.error('revert server host failed', err);
        showToast('تعذر الاسترجاع: ' + ((err && err.message) || 'خطأ في الاتصال'), 'error', 6000);
    }
    if (usersIntelActiveTab === 'hosts') renderServerHostsTab();
};

// ==========================================
// خوادم VPN للمشغل (المدير العام فقط): دالة vpnAdmin في functions/vpn.js
// ==========================================
// كل خادم سيرفر صغير يستأجره المالك في بلد لا يمنع البث ويُركَّب بأمر واحد (vpn/install.txt). زر VPN في المشغل
// يبقى مخفياً عند العملاء حتى يعمل أول خادم هنا. المفاتيح السرية عند الدالة وحدها، ولا تظهر إلا داخل أمر التركيب.
const MZ_VPN_COUNTRIES = ('DE NL FR GB FI SE CH AT BE LU IE IT ES PT PL CZ HU RO BG GR CY MT TR DK NO IS EE LV LT MD RS UA RU ' +
    'US CA BR ZA EG TN MA AE QA BH SA IN SG HK JP KR AU').split(' ');
let mzVpnList = null;      // القائمة كما وصلت آخر مرة
let mzVpnSetup = null;     // { id, token } خطوات التركيب المفتوحة
let mzVpnEditing = '';     // رقم الخادم الذي يُعدَّل اسمه
let mzVpnTimer = 0;

function mzVpnCountry(code) {
    try { return new Intl.DisplayNames(['ar'], { type: 'region' }).of(code) || code; } catch (e) { return code; }
}
function mzVpnFlag(code) {
    const c = String(code || '').toLowerCase();
    return MZ_VPN_COUNTRIES.includes(c.toUpperCase()) ? `<img class="mzvpn-flag" src="photo/flags/${c}.webp" alt="">` : '<span class="mzvpn-flag"></span>';
}
function mzVpnSize(bytes) {
    const gb = (Number(bytes) || 0) / 1073741824;
    return gb >= 1000 ? (gb / 1024).toFixed(1) + ' تيرابايت' : gb >= 1 ? (gb >= 10 ? Math.round(gb) : gb.toFixed(1)) + ' جيجابايت' : Math.round(gb * 1024) + ' ميجابايت';
}
async function mzVpnCall(data, ms) {
    if (typeof functions === 'undefined' || !functions) throw new Error('تعذر الاتصال بالسيرفر، أعد فتح الصفحة');
    const r = await functions.httpsCallable('vpnAdmin', { timeout: ms || 30000 })(data);
    return (r && r.data) || {};
}
function mzVpnError(e) {
    const m = String((e && e.message) || '');
    return /[\u0600-\u06FF]/.test(m) ? m : e && /not-found|internal|unavailable/.test(String(e.code || '')) ? 'الخدمة غير جاهزة بعد (دالة vpnAdmin لم تُرفع)' : 'تعذر الاتصال، أعد المحاولة';
}

window.openVpnServersTab = async function () {
    const box = document.getElementById('usersIntelBody');
    if (!box) return;
    usersIntelActiveTab = 'vpn';
    document.querySelectorAll('.intel-tab-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById('tabBtnVpn');
    if (btn) btn.classList.add('active');
    const toolbar = document.querySelector('#usersIntelModalOverlay .users-intel-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    box.scrollTop = 0;
    if (mzVpnList) renderVpnServersTab(); else box.innerHTML = '<div class="intel-loading">جاري جلب خوادم VPN...</div>';
    await mzVpnRefresh(true);
};

/** يجلب القائمة من جديد. والخادم الذي ينتظر التركيب يُراقَب كل 15 ثانية حتى يظهر متصلاً وحده. */
async function mzVpnRefresh(loud) {
    clearTimeout(mzVpnTimer);
    try {
        const r = await mzVpnCall({ action: 'list' });
        const before = JSON.stringify(mzVpnList);
        const was = (mzVpnList || []).find(s => mzVpnSetup && s.id === mzVpnSetup.id);
        mzVpnList = Array.isArray(r.servers) ? r.servers : [];
        const now = mzVpnSetup && mzVpnList.find(s => s.id === mzVpnSetup.id);
        if (now && now.up && was && !was.up) {
            mzVpnSetup = null;
            showToast('✅ خادم ' + (now.name || mzVpnCountry(now.country)) + ' متصل الآن', 'success', 6000);
        }
        // لا نعيد الرسم إلا إن تغيّر شيء: المدير قد يكون يكتب اسماً أو ينسخ الأمر
        if (usersIntelActiveTab === 'vpn' && (loud || before !== JSON.stringify(mzVpnList)) && !(mzVpnEditing && !loud)) renderVpnServersTab();
    } catch (e) {
        const box = document.getElementById('usersIntelBody');
        if (loud && usersIntelActiveTab === 'vpn' && box && !mzVpnList) {
            box.innerHTML = `<div class="intel-empty">${escNotifH(mzVpnError(e))}<br><button type="button" class="intel-mini-btn" style="margin-top:12px" onclick="openVpnServersTab()">إعادة المحاولة</button></div>`;
        }
    }
    const waiting = (mzVpnList || []).some(s => s.active && !s.up);
    if (usersIntelActiveTab === 'vpn' && usersIntelModalOpen && waiting) mzVpnTimer = setTimeout(() => mzVpnRefresh(false), 15000);
}

function mzVpnState(s) {
    if (!s.active) return ['off', 'موقوف'];
    if (s.up) return ['ok', 'متصل'];
    if (!s.host) return ['wait', 'بانتظار التركيب'];
    return ['bad', 'لا يرد' + (s.lastSeen ? ' (آخر اتصال ' + formatIntelRelativeTime(s.lastSeen) + ')' : '')];
}

function mzVpnCard(s) {
    const st = mzVpnState(s), x = s.stats || {}, t = s.test, id = intelJsArg(s.id), country = mzVpnCountry(s.country);
    const title = s.name || country, sub = [s.name && s.name !== country ? country : '', s.city].filter(Boolean).join('، ');
    const short = c => { const a = MZ_ADMIN_SERVERS.find(y => y.code === c); return a ? a.name.replace('سيرفر ', '') : c; };
    const WORD = { ok: 'يعمل', blocked: 'يرفض هذا الخادم', down: 'لا يرد', odd: 'رد غير معروف' };
    const chips = t && t.ok ? (t.sites || []).map(y => `<span class="mzvpn-chip ${y.state}" title="${escNotifH(WORD[y.state] || '')}${y.status ? ' (' + y.status + ')' : ''}"><i class="fas fa-${y.state === 'ok' ? 'check' : y.state === 'blocked' ? 'ban' : 'xmark'}"></i> ${escNotifH(short(y.code))}</span>`).join('') : '';
    const refused = t && t.ok ? (t.sites || []).filter(y => y.state === 'blocked') : [];
    return `<div class="mzvpn-card ${st[0]}" data-vpn="${escNotifH(s.id)}">
        <div class="mzvpn-top">
            ${mzVpnFlag(s.country)}
            <div class="mzvpn-name"><b>${escNotifH(title)}</b>${sub ? `<small>${escNotifH(sub)}</small>` : ''}</div>
            <span class="mzvpn-state"><i></i>${escNotifH(st[1])}</span>
        </div>
        ${s.up ? `<div class="mzvpn-nums">
            <span><b>${Number(x.devices) || 0}</b>جهاز الآن</span>
            <span><b>${Number(x.dayDevices) || 0}</b>جهاز اليوم</span>
            <span><b>${escNotifH(mzVpnSize(x.dayBytes))}</b>استهلاك اليوم</span>
            <span><b>${Math.min(100, Math.round((Number(x.load) || 0) * 100))}%</b>ضغط المعالج</span>
        </div>` : ''}
        ${t ? `<div class="mzvpn-test">${t.ok ? `<div class="mzvpn-chips">${chips}</div>${refused.length ? `<p>${refused.length === 1 ? 'سيرفر ' + escNotifH(short(refused[0].code)) + ' يرفض' : 'بعض السيرفرات ترفض'} عنوان هذا الخادم. اطلب من صاحب السيرفر السماح للعنوان <span dir="ltr">${escNotifH(s.host)}</span>، أو جرّب دولة أخرى.</p>` : ''}`
        : `<p class="bad">${escNotifH(t.message || '')}</p>`}<small>آخر فحص: ${escNotifH(formatIntelRelativeTime(t.at))}</small></div>` : ''}
        ${mzVpnEditing === s.id ? `<div class="mzvpn-edit">
            <input type="text" id="mzVpnEditName" maxlength="40" placeholder="الاسم عند العميل: ${escNotifH(country)}" value="${escNotifH(s.name)}">
            <input type="text" id="mzVpnEditCity" maxlength="40" placeholder="المدينة (اختياري)" value="${escNotifH(s.city)}">
            <button type="button" class="intel-mini-btn" onclick="mzVpnSaveEdit(${id}, this)">حفظ</button>
            <button type="button" class="intel-mini-btn grey" onclick="mzVpnEdit('')">إلغاء</button>
        </div>` : ''}
        ${mzVpnSetup && mzVpnSetup.id === s.id ? mzVpnSteps(s) : ''}
        <div class="mzvpn-acts">
            ${s.host ? `<button type="button" class="intel-mini-btn" onclick="mzVpnTest(${id}, this)"><i class="fas fa-stethoscope"></i> فحص</button>` : ''}
            <button type="button" class="intel-mini-btn blue" onclick="mzVpnShowSetup(${id}, this)"><i class="fas fa-terminal"></i> ${s.host ? 'إعادة التركيب' : 'خطوات التركيب'}</button>
            <button type="button" class="intel-mini-btn grey" onclick="mzVpnEdit(${id})"><i class="fas fa-pen"></i> تعديل الاسم</button>
            <button type="button" class="intel-mini-btn grey" onclick="mzVpnToggle(${id}, ${s.active ? 'false' : 'true'}, this)"><i class="fas fa-power-off"></i> ${s.active ? 'إيقاف' : 'تشغيل'}</button>
            <button type="button" class="intel-mini-btn red" onclick="mzVpnRemove(${id}, this)"><i class="fas fa-trash"></i> حذف</button>
        </div>
    </div>`;
}

function mzVpnSteps(s) {
    const cmd = 'curl -fsSL https://almezo.store/vpn/install.txt | sudo bash -s -- ' + mzVpnSetup.token;
    const cloud = '#!/bin/bash\n' + cmd.replace('sudo ', '');
    const copy = (text, label) => `<div class="mzvpn-code"><pre dir="ltr">${escNotifH(text)}</pre><button type="button" class="intel-mini-btn" data-copy="${escNotifH(text)}" onclick="mzVpnCopy(this)"><i class="fas fa-copy"></i> ${label}</button></div>`;
    return `<div class="mzvpn-steps">
        <ol>
            <li>افتح موقع الشركة التي تستأجر منها، وأنشئ سيرفراً جديداً في <b>${escNotifH(mzVpnCountry(s.country))}</b>. اختر النظام <b dir="ltr">Ubuntu 24.04</b>، وأصغر حجم يكفي للبداية.</li>
            <li>في صفحة الإنشاء ابحث عن خانة اسمها <b dir="ltr">Cloud config</b> أو <b dir="ltr">User data</b>، والصق فيها هذا النص كما هو:${copy(cloud, 'نسخ النص')}</li>
            <li>اضغط إنشاء، وانتظر من دقيقتين إلى خمس دقائق. يتحول الخادم هنا إلى «متصل» وحده، ثم اضغط «فحص».</li>
        </ol>
        <details><summary>السيرفر موجود من قبل، أو لم تجد الخانة؟</summary>
            <p>افتح شاشة الأوامر في السيرفر (<span dir="ltr">Console</span>)، والصق هذا السطر، ثم اضغط Enter:</p>${copy(cmd, 'نسخ الأمر')}
        </details>
        <p class="mzvpn-warn"><i class="fas fa-key"></i> في النص مفتاح هذا الخادم وحده. لا ترسله لأحد.
            <button type="button" class="mzvpn-link" onclick="mzVpnRotate(${intelJsArg(s.id)}, this)">أرسلته لأحد بالخطأ؟ أصدر مفتاحاً جديداً</button></p>
        <button type="button" class="intel-mini-btn grey" onclick="mzVpnHideSetup()">إخفاء الخطوات</button>
    </div>`;
}

function renderVpnServersTab() {
    const box = document.getElementById('usersIntelBody');
    if (!box || !mzVpnList) return;
    const list = mzVpnList, ready = list.filter(s => s.active && s.up).length, used = new Set(list.map(s => s.country));
    const opt = c => `<option value="${c}">${escNotifH(mzVpnCountry(c))}${used.has(c) ? ' (مضافة)' : ''}</option>`;
    box.innerHTML = `<div class="mzvpn">
        <div class="mzvpn-head ${ready ? 'on' : ''}">
            <i class="fas fa-shield-halved"></i>
            <div>
                <b>${ready ? `الدول الجاهزة الآن: ${ready}` : 'لا توجد دولة جاهزة بعد'}</b>
                <span>${ready ? 'زر VPN ظاهر في مشغل الميزو على الأندرويد والكمبيوتر.' : 'زر VPN مخفي عند العملاء، ويظهر وحده بعد أن يعمل أول خادم هنا.'}</span>
            </div>
            <button type="button" class="intel-mini-btn grey" onclick="mzVpnRefresh(true)"><i class="fas fa-rotate"></i> تحديث</button>
        </div>
        <p class="intel-note" style="margin:0 0 12px;">يوصل زر VPN العميل إلى سيرفره من دولة أخرى، لمن تمنع شركة الإنترنت عنده البث أو يُرفض عنوانه.
            كل دولة تحتاج سيرفراً صغيراً تستأجره أنت، ويُركَّب بنسخة واحدة ولصقة واحدة.</p>
        ${list.length ? `<div class="mzvpn-grid">${list.map(mzVpnCard).join('')}</div>` : ''}
        <div class="mzvpn-add">
            <h4 class="intel-sub-title" style="margin-top:0">إضافة دولة</h4>
            <div class="mzvpn-edit">
                <select id="mzVpnNewCountry"><option value="">اختر الدولة</option>${MZ_VPN_COUNTRIES.map(opt).join('')}</select>
                <input type="text" id="mzVpnNewCity" maxlength="40" placeholder="المدينة (اختياري)">
                <button type="button" class="intel-mini-btn" onclick="mzVpnAdd(this)"><i class="fas fa-plus"></i> إضافة</button>
            </div>
        </div>
    </div>`;
}

/** ينفّذ أمراً والزر معطّل، ويعرض القائمة الجديدة. */
async function mzVpnDo(btn, data, ms) {
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>'; }
    try {
        const r = await mzVpnCall(data, ms);
        if (Array.isArray(r.servers)) mzVpnList = r.servers;
        return r;
    } catch (e) {
        showToast('⚠️ ' + mzVpnError(e), 'error', 6000);
        return null;
    } finally {
        if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = old; }
    }
}
window.mzVpnRefresh = mzVpnRefresh;
window.mzVpnAdd = async function (btn) {
    const country = document.getElementById('mzVpnNewCountry').value, city = document.getElementById('mzVpnNewCity').value.trim();
    if (!country) return showToast('اختر الدولة أولاً', 'info', 3000);
    const r = await mzVpnDo(btn, { action: 'add', country, city });
    if (!r) return;
    mzVpnSetup = { id: r.id, token: r.token };
    renderVpnServersTab();
    const card = document.querySelector(`[data-vpn="${r.id}"]`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    mzVpnRefresh(false);
};
window.mzVpnShowSetup = async function (id, btn) {
    const r = await mzVpnDo(btn, { action: 'token', id });
    if (!r) return;
    mzVpnSetup = { id, token: r.token };
    renderVpnServersTab();
    mzVpnRefresh(false);
};
window.mzVpnHideSetup = function () { mzVpnSetup = null; renderVpnServersTab(); };
window.mzVpnEdit = function (id) {
    mzVpnEditing = id;
    renderVpnServersTab();
    const i = document.getElementById('mzVpnEditName');
    if (i) i.focus();
};
window.mzVpnSaveEdit = async function (id, btn) {
    const r = await mzVpnDo(btn, { action: 'edit', id, name: document.getElementById('mzVpnEditName').value, city: document.getElementById('mzVpnEditCity').value });
    if (!r) return;
    mzVpnEditing = '';
    renderVpnServersTab();
};
window.mzVpnToggle = async function (id, on, btn) {
    const s = (mzVpnList || []).find(x => x.id === id), name = s ? s.name || mzVpnCountry(s.country) : '';
    if (!on && s && s.up && !await showConfirm(`إيقاف ${name}؟ ينقطع البث عمن يستعمله الآن، ويختار له المشغل دولة أخرى إن وُجدت.`, { title: 'إيقاف خادم VPN', okText: 'نعم، أوقفه', danger: true })) return;
    if (await mzVpnDo(btn, { action: 'edit', id, active: on })) renderVpnServersTab();
};
window.mzVpnRemove = async function (id, btn) {
    const s = (mzVpnList || []).find(x => x.id === id), name = s ? s.name || mzVpnCountry(s.country) : '';
    if (!await showConfirm(`حذف خادم ${name}؟ يختفي من المشغل عند كل العملاء.\n\nالسيرفر نفسه يبقى مستأجراً: ألغه من موقع الشركة أيضاً حتى لا تدفع عنه.`, { title: 'حذف خادم VPN', okText: 'نعم، احذف', danger: true })) return;
    if (!await mzVpnDo(btn, { action: 'remove', id })) return;
    if (mzVpnSetup && mzVpnSetup.id === id) mzVpnSetup = null;
    renderVpnServersTab();
};
window.mzVpnRotate = async function (id, btn) {
    if (!await showConfirm('إصدار مفتاح جديد؟ يتوقف الخادم عن العمل حتى تعيد تركيبه بالنص الجديد.', { title: 'مفتاح جديد', okText: 'نعم، أصدر مفتاحاً', danger: true })) return;
    const r = await mzVpnDo(btn, { action: 'rotate', id });
    if (!r) return;
    mzVpnSetup = { id, token: r.token };
    renderVpnServersTab();
};
window.mzVpnTest = async function (id, btn) {
    const r = await mzVpnDo(btn, { action: 'test', id }, 60000);
    if (!r || !r.test) return;
    const s = (mzVpnList || []).find(x => x.id === id);
    if (s) s.test = r.test;
    renderVpnServersTab();
};
window.mzVpnCopy = async function (btn) {
    const text = btn.getAttribute('data-copy') || '';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
        const a = document.createElement('textarea');
        a.value = text;
        a.style.cssText = 'position:fixed;opacity:0';
        btn.parentNode.appendChild(a);
        a.select();
        try { ok = document.execCommand('copy'); } catch (x) { }
        a.remove();
    }
    showToast(ok ? '✅ نُسخ النص' : 'تعذر النسخ، حدد النص وانسخه بنفسك', ok ? 'success' : 'error', 2500);
};

// ==========================================
// جودة البث: أرقام حقيقية من مشغلات العملاء (adminStreamStats)
// ==========================================
let mzStreamStatsLast = null;
let mzStreamStatsDays = 7;
window.openStreamStatsTab = async function (opts) {
    const box = document.getElementById('usersIntelBody');
    if (!box) return;
    usersIntelActiveTab = 'stream';
    document.querySelectorAll('.intel-tab-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById('tabBtnStream');
    if (btn) btn.classList.add('active');
    const toolbar = document.querySelector('#usersIntelModalOverlay .users-intel-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    box.scrollTop = 0;
    if (opts && opts.days) mzStreamStatsDays = opts.days;
    if (mzStreamStatsLast && mzStreamStatsLast.days === mzStreamStatsDays && !(opts && opts.refresh)) { renderStreamStats(mzStreamStatsLast); return; }
    box.innerHTML = '<div class="intel-loading">جاري جلب أرقام جودة البث...</div>';
    try {
        if (typeof functions === 'undefined' || !functions) throw new Error('خدمة السيرفر غير متاحة في هذه الصفحة');
        const res = await functions.httpsCallable('adminStreamStats', { timeout: 90000 })({ days: mzStreamStatsDays });
        mzStreamStatsLast = (res && res.data) || {};
        if (usersIntelActiveTab === 'stream') renderStreamStats(mzStreamStatsLast);
    } catch (e) {
        console.error('stream stats failed', e);
        if (usersIntelActiveTab === 'stream') box.innerHTML = `<div class="intel-empty">تعذر جلب الأرقام: ${safeIntelEsc((e && e.message) || 'خطأ')}<br><span style="font-size:0.8rem;">تأكد من نشر الدالتين playerStats و adminStreamStats</span></div>`;
    }
};

function renderStreamStats(r) {
    const box = document.getElementById('usersIntelBody');
    if (!box || usersIntelActiveTab !== 'stream') return;
    const esc = safeIntelEsc;
    const T = r.total || {};
    const hours = (t) => (Number(t.play) || 0) / 3600;
    const perHour = (t) => hours(t) >= 0.05 ? (t.stalls || 0) / hours(t) : null;
    const stallPct = (t) => (t.play || t.stallSec) ? 100 * (t.stallSec || 0) / ((t.play || 0) + (t.stallSec || 0)) : null;
    const failPct = (t) => t.n ? 100 * (t.failed || 0) / t.n : null;
    const startSec = (t) => t.startN ? (t.startSum || 0) / t.startN / 1000 : null;
    const lowPct = (t) => (t.arrSec || 0) >= 60 ? 100 * (t.lowArr || 0) / t.arrSec : null;
    const f1 = (v) => v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString('en-US');
    const fh = (t) => { const h = hours(t); return h >= 10 ? Math.round(h).toLocaleString('en-US') : f1(h); };
    // ألوان: أخضر كويس، أصفر متوسط، أحمر سيئ
    const col = (v, ok, bad) => v == null ? '#94a3b8' : (v <= ok ? '#4ade80' : (v <= bad ? '#fbbf24' : '#f87171'));
    const cell = (v, ok, bad, suf) => `<td style="color:${col(v, ok, bad)}; font-weight:700;">${f1(v)}${v == null ? '' : (suf || '')}</td>`;
    const table = (head, rows) => rows.length ? `<div class="intel-table-responsive" style="max-height:320px; overflow:auto;"><table class="intel-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<div style="color:#94a3b8; font-size:0.8rem;">لا توجد بيانات بعد</div>';
    const sec = (title, body, note) => `
        <div style="border:1px solid rgba(148,163,184,0.25); background:rgba(15,23,42,0.35); border-radius:12px; padding:12px 14px; margin-bottom:10px;">
            <div style="font-weight:800; color:#fff; margin-bottom:6px;">${title}</div>
            ${note ? `<div style="font-size:0.75rem; color:#94a3b8; margin-bottom:8px;">${note}</div>` : ''}
            ${body}
        </div>`;
    const card = (label, val, color, hint) => `
        <div style="flex:1 1 130px; min-width:130px; border:1px solid rgba(148,163,184,0.25); border-radius:12px; padding:10px 12px; background:rgba(15,23,42,0.45);">
            <div style="font-size:0.72rem; color:#94a3b8;">${label}</div>
            <div style="font-size:1.35rem; font-weight:900; color:${color || '#fff'};">${val}</div>
            ${hint ? `<div style="font-size:0.68rem; color:#64748b;">${hint}</div>` : ''}
        </div>`;
    const DEV = { phone: 'أندرويد (موبايل)', tv: 'أندرويد (شاشة/بوكس)', desktop: 'برنامج الكمبيوتر', web: 'الموقع في المتصفح' };
    const KIND = { live: 'مباشر', movie: 'أفلام', series: 'مسلسلات' };
    const NET = { wifi: 'واي فاي', eth: 'كابل', cell: 'بيانات الهاتف', other: 'غير معروف' };
    const dayBtn = (d, label) => `<button type="button" class="intel-mini-btn" style="${mzStreamStatsDays === d ? 'background:#f4c242; color:#111;' : ''}" onclick="openStreamStatsTab({days:${d}})">${label}</button>`;

    let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
            <div style="display:flex; gap:6px; flex-wrap:wrap;">${dayBtn(1, 'اليوم')}${dayBtn(7, 'آخر 7 أيام')}${dayBtn(30, 'آخر 30 يوماً')}</div>
            <button type="button" class="intel-btn-export" onclick="openStreamStatsTab({refresh:true})"><i class="fas fa-sync"></i> تحديث</button>
        </div>
        <div style="color:#94a3b8; font-size:0.75rem; margin-bottom:10px;">من ${esc(r.from || '')} · تُحسب كل مشاهدة تزيد على 20 ثانية (ولا يُحسب تقليب القنوات) · بلا أسماء عملاء</div>`;

    if (!T.n && !Object.keys(r.whys || {}).length) {
        box.innerHTML = html + '<div class="intel-empty">لا توجد أرقام بعد في هذه الفترة.<br><span style="font-size:0.8rem;">تبدأ الأرقام بالوصول بعد أن يحدّث العملاء إلى النسخة الجديدة ويشاهدوا.</span></div>';
        return;
    }

    const ph = perHour(T), sp = stallPct(T), fp = failPct(T), ss = startSec(T), lp = lowPct(T);
    html += `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        ${card('ساعات المشاهدة', fh(T), '#fff', `${(T.n || 0).toLocaleString('en-US')} مشاهدة`)}
        ${card('تقطيع في الساعة', f1(ph), col(ph, 2, 6), 'كم مرة تتوقف الصورة كل ساعة')}
        ${card('مدة التوقف', sp == null ? '—' : f1(sp) + '%', col(sp, 1, 4), 'من وقت المشاهدة')}
        ${card('فشل التشغيل', fp == null ? '—' : f1(fp) + '%', col(fp, 3, 10), `${T.failed || 0} مرة لم يعمل`)}
        ${card('وقت الفتح', ss == null ? '—' : f1(ss) + ' ث', col(ss, 4, 8), 'المتوسط حتى تظهر الصورة')}
        ${card('البث يصل أبطأ', lp == null ? '—' : f1(lp) + '%', col(lp, 10, 30), 'في المباشر: حين يكون الإنترنت أبطأ من القناة')}
    </div>`;

    // التشخيص: هل التقطيع من وصول البث (السيرفر/النت) ولا من الجهاز؟
    let diag = '';
    if (ph != null && ph > 2) {
        if (lp != null && lp >= 30) diag = '🔴 أغلب التقطيع سببه أن البث <b>يصل أبطأ من القناة</b>: إما السيرفر بطيء وإما إنترنت العملاء ضعيف. قارن السيرفرات في الأسفل: إن كان سيرفر واحد فقط سيئاً فالمشكلة منه.';
        else if (lp != null && lp < 10) diag = '🟠 البث <b>يصل بسرعة كافية</b> لكن الصورة تتقطع: السبب غالباً من الجهاز نفسه (جهاز تلفاز ضعيف) أو من المشغل. انظر جدول الأجهزة في الأسفل.';
        else diag = '🟡 التقطيع مختلط: جزء من بطء الوصول وجزء من الأجهزة. قارن السيرفرات والأجهزة في الأسفل.';
    } else if (ph != null) diag = '🟢 التقطيع قليل بشكل عام.';
    if (diag) html += sec('التشخيص', `<div style="font-size:0.85rem; color:#e2e8f0; line-height:1.7;">${diag}</div>`);

    // السيرفرات
    const servers = (r.servers || []).slice().sort((a, b) => (b.play || 0) - (a.play || 0));
    html += sec('🖥️ حسب السيرفر', table(
        ['السيرفر', 'ساعات', 'تقطيع/ساعة', 'توقف %', 'فشل %', 'الفتح (ث)', 'يصل أبطأ %', 'عادي: تقطيع/ساعة', 'إنترنت ضعيف: تقطيع/ساعة'],
        servers.map(s => `<tr><td>${esc(s.name || s.code)}${s.name && s.name !== s.code ? ` <span style="color:#64748b; font-size:0.7rem;" dir="ltr">${esc(s.code)}</span>` : ''}</td><td>${fh(s)}</td>${cell(perHour(s), 2, 6)}${cell(stallPct(s), 1, 4, '%')}${cell(failPct(s), 3, 10, '%')}${cell(startSec(s), 4, 8)}${cell(lowPct(s), 10, 30, '%')}${cell(perHour(s.normal || {}), 2, 6)}${cell(perHour(s.weak || {}), 2, 6)}</tr>`)),
        'السيرفر الذي أرقامه حمراء والباقي خضراء = المشكلة من السيرفر نفسه. «إنترنت ضعيف» = المشاهدات التي كان فيها وضع الإنترنت الضعيف مفعّلاً.');

    // الأجهزة والأنواع والوضع
    const group = (keyFn) => {
        const out = {};
        for (const b of (r.buckets || [])) {
            const k = keyFn(b);
            const g = out[k] || (out[k] = { n: 0, play: 0, stalls: 0, stallSec: 0, failed: 0, startN: 0, startSum: 0, lowArr: 0, arrSec: 0 });
            for (const f of Object.keys(g)) g[f] += Number(b[f]) || 0;
        }
        return Object.entries(out).sort((a, b) => b[1].play - a[1].play);
    };
    const rowsOf = (entries, names) => entries.map(([k, t]) => `<tr><td>${esc(names[k] || k)}</td><td>${fh(t)}</td>${cell(perHour(t), 2, 6)}${cell(stallPct(t), 1, 4, '%')}${cell(failPct(t), 3, 10, '%')}${cell(startSec(t), 4, 8)}${cell(lowPct(t), 10, 30, '%')}</tr>`);
    const head = ['', 'ساعات', 'تقطيع/ساعة', 'توقف %', 'فشل %', 'الفتح (ث)', 'يصل أبطأ %'];
    html += sec('📱 حسب الجهاز', table(head, rowsOf(group(b => b.device), DEV)),
        'إن كان التقطيع عالياً في جهاز واحد و«يصل أبطأ» فيه قليلاً = الضعف من الجهاز نفسه لا من السيرفر.');
    html += sec('🎬 حسب النوع', table(head, rowsOf(group(b => b.kind), KIND)));
    html += sec('🐢 عادي مقابل إنترنت ضعيف', table(head, rowsOf(group(b => b.mode), { normal: 'الوضع العادي', weak: 'وضع الإنترنت الضعيف' })),
        'هل يقلل وضع الإنترنت الضعيف التقطيع فعلاً؟ قارن «تقطيع/ساعة» بين الصفين.');

    // الشبكة
    const nets = Object.entries(r.nets || {}).sort((a, b) => (b[1].play || 0) - (a[1].play || 0));
    html += sec('📶 حسب نوع الإنترنت', table(['', 'ساعات', 'تقطيع/ساعة'], nets.map(([k, t]) => `<tr><td>${esc(NET[k] || k)}</td><td>${fh(t)}</td>${cell(perHour(t), 2, 6)}</tr>`)),
        'لا يعرف الكمبيوتر نوع الإنترنت غالباً فيظهر «غير معروف».');

    // أسوأ القنوات وأكثرها فشلاً
    html += sec('📺 أكثر القنوات والأفلام تقطيعاً', table(['الاسم', 'النوع', 'ساعات', 'تقطيع/ساعة', 'توقف %', 'يصل أبطأ %', 'السيرفرات'],
        (r.worst || []).map(c => `<tr><td>${esc(c.name)}</td><td>${esc(KIND[c.kind] || c.kind)}</td><td>${fh(c)}</td>${cell(perHour(c), 2, 6)}${cell(stallPct(c), 1, 4, '%')}${cell(lowPct(c), 10, 30, '%')}<td dir="ltr" style="font-size:0.72rem;">${esc((c.servers || []).join(', '))}</td></tr>`)),
        'يظهر هنا ما شوهد 10 دقائق على الأقل.');
    html += sec('⛔ أكثر ما فشل تشغيله', table(['الاسم', 'النوع', 'مرات الفشل', 'من', 'السيرفرات'],
        (r.failing || []).map(c => `<tr><td>${esc(c.name)}</td><td>${esc(KIND[c.kind] || c.kind)}</td><td style="color:#f87171; font-weight:700;">${c.failed}</td><td>${c.n}</td><td dir="ltr" style="font-size:0.72rem;">${esc((c.servers || []).join(', '))}</td></tr>`)));

    // أسباب المشاكل: الجهاز ولا السيرفر ولا النت؟
    const WHY = {
        device: ['📵 الجهاز لا يدعم الصيغة', '#fbbf24'],
        nosound: ['🔇 صورة بلا صوت (الجهاز لا يدعم صيغة الصوت)', '#fbbf24'], missing: ['🗑️ الملف غير موجود على السيرفر', '#f87171'],
        file: ['💔 ملف تالف على السيرفر', '#f87171'], server: ['🖥️ عطل من السيرفر', '#f87171'], busy: ['⏳ السيرفر رفض (مشغول أو اشتراك منتهي)', '#f87171'],
        item: ['🚫 السيرفر يرفض هذا المحتوى وحده', '#f87171'], stopped: ['📡 السيرفر أوقف البث', '#f87171'],
        blocked: ['🛡️ السيرفر يرفض شبكة العميل', '#fb923c'], unreach: ['🔌 السيرفر لا يرد على شبكة العميل', '#fb923c'],
        vpn: ['🛡️ السيرفر يرفض VPN العميل', '#60a5fa'], exit: ['🌐 خادم VPN الميزو لا يعمل', '#fb923c'], inuse: ['👥 الاشتراك مفتوح على جهاز آخر', '#60a5fa'], expired: ['📅 اشتراك منتهٍ', '#60a5fa'],
        disabled: ['⛔ السيرفر أوقف الاشتراك', '#60a5fa'], wrong: ['🔑 السيرفر لم يتعرف على الحساب', '#60a5fa'], offline: ['📶 لا إنترنت عند العميل', '#60a5fa'],
        net: ['📶 انقطاع الإنترنت', '#60a5fa'], stuck: ['⌛ لم تظهر الصورة (طال الفتح)', '#cbd5e1'], unknown: ['❔ غير معروف (نسخة قديمة أو برنامج الكمبيوتر)', '#94a3b8']
    };
    const whyCell = (w) => { const x = WHY[w] || WHY.unknown; return `<span style="color:${x[1]}; font-weight:700;">${x[0]}</span>`; };
    const whys = Object.entries(r.whys || {}).sort((a, b) => b[1] - a[1]);
    if (whys.length) html += sec('🔎 لماذا لم يعمل؟', `
        <div style="display:flex; flex-wrap:wrap; gap:6px 16px; font-size:0.82rem; margin-bottom:10px;">${whys.map(([w, n]) => `<span>${whyCell(w)}: <b style="color:#fff;">${Number(n) || 0}</b></span>`).join('')}</div>` +
        table(['السبب', 'صيغة الفيديو', 'صيغة الصوت', 'الجهاز', 'أندرويد', 'مرات', 'السيرفرات'],
            (r.problems || []).map(p => `<tr><td>${whyCell(p.why)}</td><td dir="ltr">${esc(p.vc || '—')}</td><td dir="ltr">${esc(p.ac || '—')}</td><td><span dir="ltr">${esc(p.model || '—')}</span> <span style="color:#64748b; font-size:0.7rem;">${esc(DEV[p.device] || p.device || '')}</span></td><td dir="ltr">${esc(p.os || '—')}</td><td style="font-weight:700; color:#fff;">${Number(p.n) || 0}</td><td dir="ltr" style="font-size:0.72rem;">${esc((p.servers || []).join(', '))}</td></tr>`)),
        'الأحمر = من السيرفر. البرتقالي = بين السيرفر وشبكة العميل (تفصيلها في الجدول التالي). الأصفر = من جهاز العميل. الأزرق = من إنترنت العميل أو اشتراكه، ولا يُحسب في نسبة الفشل، ومثله «صورة بلا صوت».');

    // شركات الإنترنت التي لا تصل إلى السيرفر: يرفضها هو أو تحجبه هي
    const srvName = {};
    for (const s of servers) srvName[s.code] = s.name || s.code;
    // «VPN DE» = العميل يمر عبر خادم VPN الميزو في ألمانيا
    const ispCell = (v) => { const m = /^VPN ([A-Z]{2})$/.exec(v || ''); return m ? `خادم ${esc(mzVpnCountry(m[1]))} (VPN)` : `<span dir="auto">${esc(v || 'غير معروفة')}</span>`; };
    if ((r.isps || []).length) html += sec('🌐 شبكات إنترنت لا يعمل عليها السيرفر', table(
        ['شركة الإنترنت', 'السيرفر', 'يرفضها السيرفر', 'لا يرد عليها', 'يرفض VPN', 'خادم VPN متوقف', 'المجموع'],
        r.isps.map(x => `<tr><td>${ispCell(x.isp)}</td><td>${esc(srvName[x.server] || x.server)}</td><td>${Number(x.blocked) || 0}</td><td>${Number(x.unreach) || 0}</td><td>${Number(x.vpn) || 0}</td><td>${Number(x.exit) || 0}</td><td style="font-weight:700; color:#fff;">${Number(x.n) || 0}</td></tr>`)),
        'اسم يتكرر مع سيرفر واحد = السيرفر يحظر هذه الشركة، أو الشركة تحجبه. أرسل الاسم إلى صاحب السيرفر ليسمح بها، وانصح العميل بشبكة أخرى.');

    // كل يوم
    const days = Object.entries(r.perDay || {}).sort((a, b) => b[0].localeCompare(a[0]));
    if (days.length > 1) html += sec('📅 كل يوم', table(['اليوم', 'ساعات', 'تقطيع/ساعة', 'توقف %', 'فشل %'],
        days.map(([d, t]) => `<tr><td dir="ltr">${esc(d)}</td><td>${fh(t)}</td>${cell(perHour(t), 2, 6)}${cell(stallPct(t), 1, 4, '%')}${cell(failPct(t), 3, 10, '%')}</tr>`)));

    const vers = Object.entries(r.vers || {}).sort((a, b) => b[1] - a[1]);
    if (vers.length) html += sec('🔢 نسخ البرنامج التي أرسلت أرقاماً', `<div style="font-size:0.8rem; color:#cbd5e1;">${vers.map(([v, n]) => `<span dir="ltr">${esc(v)}</span>: ${n}`).join(' · ')}</div>`);

    box.innerHTML = html;
}

window.switchUsersIntelTab = function (tab) {
    usersIntelActiveTab = tab;
    usersIntelShowLimit = USERS_INTEL_PAGE;
    const btnCust = document.getElementById('tabBtnCustomers');
    const btnPlay = document.getElementById('tabBtnPlayer');
    const btnNotifs = document.getElementById('tabBtnNotifs');
    const filterRole = document.getElementById('intelRoleFilter');
    const filterPlayer = document.getElementById('intelPlayerFilter');
    const searchInput = document.getElementById('intelSearchInput');
    const toolbar = document.querySelector('#usersIntelModalOverlay .users-intel-toolbar');
    if (toolbar) toolbar.style.display = '';
    if (btnNotifs) btnNotifs.classList.remove('active');
    const btnHosts = document.getElementById('tabBtnHosts');
    if (btnHosts) btnHosts.classList.remove('active');
    const btnHealth = document.getElementById('tabBtnHealth');
    if (btnHealth) btnHealth.classList.remove('active');
    const btnStream = document.getElementById('tabBtnStream');
    if (btnStream) btnStream.classList.remove('active');
    if (filterPlayer) filterPlayer.style.display = tab === 'player' ? 'inline-block' : 'none';
    const bodyEl = document.getElementById('usersIntelBody');
    if (bodyEl) bodyEl.scrollTop = 0;

    if (tab === 'customers') {
        if (btnCust) btnCust.classList.add('active');
        if (btnPlay) btnPlay.classList.remove('active');
        if (filterRole) filterRole.style.display = 'inline-block';
        if (searchInput) searchInput.placeholder = 'بحث بالاسم، رقم الهاتف، المدينة، أو المعرف...';
    } else {
        if (btnCust) btnCust.classList.remove('active');
        if (btnPlay) btnPlay.classList.add('active');
        if (filterRole) filterRole.style.display = 'none';
        if (searchInput) searchInput.placeholder = 'بحث باسم المستخدم بالسيرفر، اسم السيرفر، الجهاز، أو الـ IP...';
    }
    renderUsersIntelContent();
};

function subscribeUsersIntelData() {
    const firestore = window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
    if (!firestore) return;

    // 0. من هو المدير ومن هو المحظور فعلاً (معرّفات فقط)
    if (!usersIntelRoleUnsubs.length) {
        const rerender = () => {
            if (usersIntelModalOpen && usersIntelActiveTab === 'customers') renderUsersIntelContent({ keepScroll: true });
        };
        try {
            usersIntelRoleUnsubs.push(firestore.collection('admins').onSnapshot((snap) => {
                const ids = new Set();
                const docs = {};
                snap.forEach((d) => { ids.add(d.id); docs[d.id] = d.data() || {}; });
                usersIntelAdminIds = ids;
                usersIntelAdminDocs = docs;
                rerender();
            }, (err) => console.warn('admins listener notice:', err)));
            usersIntelRoleUnsubs.push(firestore.collection('banned_accounts').onSnapshot((snap) => {
                const ids = new Set();
                snap.forEach((d) => ids.add(d.id));
                usersIntelBannedIds = ids;
                rerender();
            }, (err) => console.warn('banned_accounts listener notice:', err)));
        } catch (e) { console.warn('role listeners notice:', e); }
    }

    // 1. الاستماع الحي لبيانات العملاء في مجموعة customers
    if (!usersIntelCustomersUnsub) {
        try {
            usersIntelCustomersUnsub = firestore.collection('customers').onSnapshot((snapshot) => {
                const list = [];
                snapshot.forEach((doc) => {
                    const data = doc.data();
                    const c = { id: doc.id, ...data };
                    // يُحسب مرة لكل تحديث بدل كل حرف بحث: وقت التسجيل ونص البحث
                    c._regMs = intelRegMsOf(c);
                    c._search = [`${c.firstName || ''} ${c.lastName || ''}`, c.phone, c.city, doc.id]
                        .map(v => String(v || '').toLowerCase()).join(' ');
                    list.push(c);
                });
                // الأحدث تسجيلاً أولاً (كانت بترتيب المعرّف العشوائي)
                list.sort((a, b) => (b._regMs || 0) - (a._regMs || 0));
                usersIntelCustomersCache = list;
                const countEl = document.getElementById('intelCountCustomers');
                if (countEl) countEl.innerText = list.length;
                if (usersIntelModalOpen && usersIntelActiveTab === 'customers') renderUsersIntelContent({ keepScroll: true });
            }, (err) => {
                console.warn('Customers listener notice:', err);
            });
        } catch (e) {
            console.warn('Error subscribing to customers:', e);
        }
    }

    // 2. مستخدمو المشغل: وثيقة واحدة لكل يوزرنيم (player_users) يحدّثها السيرفر عبر playerPing
    //    من مشغل الويب وويندوز وتطبيق أندرويد الأصلي. الأحدث استخداماً أولاً.
    if (!usersIntelLogsUnsub) {
        const onPlayerUsersChanged = () => {
            const countEl = document.getElementById('intelCountPlayer');
            if (countEl) countEl.innerText = buildUniquePlayerUsersList(usersIntelIptvLogsCache).length.toLocaleString('ar-LY');
            if (usersIntelModalOpen && usersIntelActiveTab === 'player') renderUsersIntelContent({ keepScroll: true });
        };
        try {
            usersIntelLogsUnsub = firestore.collection('player_users')
                .orderBy('lastSeenMs', 'desc')
                .limit(2000)
                .onSnapshot((snapshot) => {
                    const list = [];
                    snapshot.forEach((doc) => list.push({ id: doc.id, ...doc.data() }));
                    usersIntelPlayerDocsCache = list;
                    onPlayerUsersChanged();
                }, (err) => console.warn('player_users listener notice:', err));
        } catch (e) {
            console.warn('Error subscribing to player_users:', e);
        }

        const oneShotFresh = usersIntelOneShotAt && (Date.now() - usersIntelOneShotAt) < USERS_INTEL_ONESHOT_TTL_MS;
        if (!oneShotFresh) {
        usersIntelOneShotAt = Date.now();
        // اشتراكات المشغل المحفوظة (user_subscriptions): مشغل الويب والكمبيوتر يحفظ لكل حساب سيرفر
        // اليوزرنيم واسم السيرفر وتاريخ الانتهاء منذ نسخ سابقة، فيظهر مستخدمو المشغل حتى قبل تحديثهم
        try {
            firestore.collection('user_subscriptions').limit(3000).get()
                .then((snap) => {
                    const list = [];
                    snap.forEach((doc) => list.push({ id: doc.id, ...doc.data() }));
                    usersIntelSubsCache = list;
                    onPlayerUsersChanged();
                })
                .catch((e) => { usersIntelOneShotAt = 0; console.warn('user_subscriptions notice:', e); });
        } catch (e) { }

        // السجلات القديمة (قبل player_users): أحدث 1500 حركة مشغل لاستكمال من لم يعد بعد
        try {
            firestore.collection('activity_logs')
                .orderBy('timestamp', 'desc')
                .limit(1500)
                .get()
                .then((snap) => {
                    const list = [];
                    snap.forEach((doc) => {
                        const d = doc.data();
                        if (d.category === 'iptv' || (d.action && String(d.action).includes('iptv'))) list.push({ id: doc.id, ...d });
                    });
                    usersIntelIptvLogsCache = list;
                    onPlayerUsersChanged();
                })
                .catch((e) => { usersIntelOneShotAt = 0; console.warn('legacy iptv logs notice:', e); });
        } catch (e) { }
        }

        // "نشط الآن" يتغير مع مرور الوقت حتى دون بيانات جديدة
        if (!window._intelPlayerTick) {
            window._intelPlayerTick = setInterval(() => {
                if (usersIntelModalOpen && usersIntelActiveTab === 'player' && document.visibilityState !== 'hidden') renderUsersIntelContent({ keepScroll: true });
            }, 60 * 1000);
        }
    }
}

/** تاريخ انتهاء نصي من السجلات القديمة (مثل 2027-01-21 أو 2027/01/21) إلى مللي ثانية، أو 0 */
function intelParseExpText(txt) {
    if (!txt) return 0;
    if (/غير محدود|unlimited/i.test(txt)) return -1;
    const m = String(txt).match(/(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    if (!m) return 0;
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59).getTime();
    return isNaN(t) ? 0 : t;
}

function formatPlayerExpMs(expMs) {
    if (expMs === -1) return 'غير محدود';
    if (!expMs || expMs <= 0) return '';
    const d = new Date(expMs);
    if (isNaN(d.getTime())) return '';
    const txt = d.toLocaleDateString('ar-LY', { year: 'numeric', month: '2-digit', day: '2-digit' });
    return expMs < Date.now() ? txt + ' (منتهي)' : txt;
}

/**
 * تجميع مستخدمي المشغل: كل (يوزرنيم + سيرفر) يظهر مرة واحدة، فنفس اليوزرنيم على سيرفرين
 * مختلفين عميلان مختلفان. سجل بلا سيرفر معروف يلتحق بآخر حساب لنفس اليوزرنيم.
 * مع آخر استخدام، اسم السيرفر، تاريخ انتهاء الاشتراك، وحالة النشاط اللحظية.
 */
const INTEL_EXP_UNKNOWN = 'غير معروف';
// أسماء سيرفرات عرفنا رمزها من وثائق الحضور (اسم + رمز معاً)، فالاشتراكات المحفوظة والسجلات
// القديمة اللي فيها الاسم بس (حتى لو اسم قديم) تلتحق بنفس الرمز
const intelLearnedServerCodes = new Map();
function intelLearnServerCodes(docs) {
    (docs || []).forEach(p => {
        const code = String(p.serverCode || '').trim();
        const name = String(p.server || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (code && name && name !== code.toLowerCase()) intelLearnedServerCodes.set(name, code);
    });
}
function intelServerKey(name) {
    const k = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    // أسماء احتياطية لا تدل على سيرفر بعينه
    if (!k || k === 'سيرفر iptv' || k === 'الميزو') return '';
    // نفس السيرفر قد يصل باسمه أو برمزه (001...)، فنوحّدهما على الرمز حتى لا يتكرر العميل
    try {
        const hit = MZ_ADMIN_SERVERS.find(s => s.code === k || s.name.toLowerCase() === k);
        if (hit) return 'code:' + hit.code;
    } catch (e) { }
    const learned = intelLearnedServerCodes.get(k);
    if (learned) return 'code:' + learned;
    if (/^\d{3}$/.test(k)) return 'code:' + k; // رمز سيرفر جديد غير موجود في القائمة
    return k;
}
function intelHasExp(txt) {
    return !!(txt && txt !== 'غير متوفر' && txt !== 'غير محدد' && txt !== INTEL_EXP_UNKNOWN);
}

function buildUniquePlayerUsersList(logs) {
    const ACTIVE_WINDOW_MS = 5 * 60 * 1000; // نشط إذا تفاعل خلال آخر 5 دقائق ولم يسجل خروج
    const UNKNOWN_EXP_KEEP_MS = 60 * 24 * 60 * 60 * 1000; // سجل قديم بلا انتهاء: يُعرض لو استُعمل خلال 60 يوماً
    const now = Date.now();
    intelLearnServerCodes(usersIntelPlayerDocsCache);
    const byUser = new Map(); // يوزرنيم صغير ← Map(مفتاح السيرفر ← بطاقة)

    // يرجع البطاقة الموجودة لهذا اليوزرنيم والسيرفر (أو null)، وينقل بطاقة "سيرفر غير معروف" لسيرفرها لما يبان
    // srvName: ما يُبنى عليه المفتاح (رمز السيرفر الثابت إن وُجد، وإلا اسمه)؛ display: الاسم المعروض
    const findEntry = (userKey, srvName, display) => {
        const bucket = byUser.get(userKey);
        if (!bucket) return null;
        const sk = intelServerKey(srvName);
        if (sk) {
            if (bucket.has(sk)) return bucket.get(sk);
            if (bucket.has('')) {
                const e = bucket.get('');
                bucket.delete('');
                bucket.set(sk, e);
                e.server = String(display || srvName).trim();
                return e;
            }
            return null;
        }
        if (bucket.has('')) return bucket.get('');
        let best = null;
        bucket.forEach(e => { if (!best || (e.lastUsedMs || 0) > (best.lastUsedMs || 0)) best = e; });
        return best;
    };
    const addEntry = (userKey, entry, keySrc) => {
        if (!byUser.has(userKey)) byUser.set(userKey, new Map());
        byUser.get(userKey).set(intelServerKey(keySrc != null ? keySrc : entry.server), entry);
        return entry;
    };

    // اشتراكات محفوظة (user_subscriptions): يوزرنيم + سيرفر + تاريخ انتهاء مؤكد. تُدمج أولاً، ثم يغلبها
    // player_users في آخر استخدام وحالة النشاط
    (usersIntelSubsCache || []).forEach(sub => {
        const u = sub.username ? String(sub.username).trim() : '';
        if (!u) return;
        const key = u.toLowerCase();
        const srv = sub.serverName ? String(sub.serverName).trim() : '';
        const updated = Number(sub.updatedAt) || 0;
        const expTxt = formatPlayerExpMs(Number(sub.expiresAt));
        const prev = intelServerKey(srv) ? (byUser.get(key) && byUser.get(key).get(intelServerKey(srv))) : findEntry(key, srv);
        if (prev && prev.lastUsedMs >= updated) return;
        const fresh = {
            username: u,
            server: srv || 'سيرفر IPTV',
            platform: '',
            expDate: expTxt || INTEL_EXP_UNKNOWN,
            expMs: expTxt ? Number(sub.expiresAt) : 0,
            lastUsedMs: updated,
            lastAction: 'subscription_saved',
            isActiveNow: false
        };
        if (prev) Object.assign(prev, fresh);
        else addEntry(key, fresh);
    });

    // المصدر الموثوق: player_users (وثيقة لكل يوزرنيم وسيرفر، حالة الخروج صريحة)
    const PRESENCE_WINDOW_MS = 7 * 60 * 1000; // النبضة كل 3 دقائق؛ مهلة لنبضتين فائتتين
    // الأقدم أولاً: الوثيقة القديمة (يوزرنيم فقط) والجديدة (يوزرنيم+سيرفر) لنفس الحساب، الأحدث يغلب
    const presence = (usersIntelPlayerDocsCache || []).slice().sort((a, b) => (Number(a.lastSeenMs) || 0) - (Number(b.lastSeenMs) || 0));
    presence.forEach(p => {
        const rawUser = p.username ? String(p.username).trim() : '';
        if (!rawUser) return;
        const key = rawUser.toLowerCase();
        const ms = Number(p.lastSeenMs) || 0;
        // رمز السيرفر (001...) ثابت ولا يتغير لو تغيّر الاسم التجاري، فهو الأولى بالتجميع
        const srv = String(p.server || p.serverCode || '').trim();
        const srvKeySrc = String(p.serverCode || p.server || '').trim();
        const platformLabel = p.platform === 'android' ? 'أندرويد' : (p.platform === 'windows' ? 'ويندوز' : 'ويب');
        const prev = findEntry(key, srvKeySrc, srv);
        const expTxt = formatPlayerExpMs(p.expMs);
        const fresh = {
            username: rawUser,
            server: srv || (prev && prev.server) || 'سيرفر IPTV',
            platform: platformLabel,
            expDate: expTxt || (prev && prev.expDate) || INTEL_EXP_UNKNOWN,
            expMs: expTxt ? Number(p.expMs) : ((prev && prev.expMs) || 0),
            lastUsedMs: ms,
            lastAction: p.active === false ? 'player_server_logout' : 'player_ping',
            isActiveNow: p.active !== false && ms > 0 && (now - ms) <= PRESENCE_WINDOW_MS,
            // يشاهد الآن (نسخ 2.1.11+ ترسل نبضة أثناء المشاهدة)؛ الوثائق القديمة بلا الحقل = يتصفح
            watching: p.active !== false && p.watching === true && ms > 0 && (now - ms) <= PRESENCE_WINDOW_MS,
            content: p.watching === true ? String(p.lastContent || '') : '',
            fromPresence: true
        };
        if (prev) {
            if (prev.fromPresence && (prev.lastUsedMs || 0) > ms) return; // وثيقة أحدث سبقتها
            Object.assign(prev, fresh);
        } else addEntry(key, fresh, srvKeySrc);
    });

    const getMs = (log) => {
        if (log.timestamp && typeof log.timestamp.toMillis === 'function') return log.timestamp.toMillis();
        if (log.timestamp && typeof log.timestamp.seconds === 'number') return log.timestamp.seconds * 1000;
        if (typeof log.createdAt === 'number') return log.createdAt;
        if (log.clientTime) {
            const t = new Date(log.clientTime).getTime();
            if (!isNaN(t)) return t;
        }
        return 0;
    };

    (logs || []).forEach(log => {
        const d = log.details || {};
        const rawUser = d.username ? String(d.username).trim() : '';
        if (!rawUser || rawUser === 'غير محدد' || rawUser === 'غير معروف') return;

        const key = rawUser.toLowerCase();
        const ms = getMs(log);
        const srv = String(d.server || d.serverName || '').trim();
        const exp = intelHasExp(d.expDate) ? String(d.expDate).trim() : '';
        const act = log.action || '';
        const isLogout = (act === 'iptv_logout' || act === 'player_server_logout');
        const entry = findEntry(key, srv);

        if (!entry) {
            addEntry(key, {
                username: rawUser,
                server: srv || 'سيرفر IPTV',
                expDate: exp || INTEL_EXP_UNKNOWN,
                expMs: intelParseExpText(exp),
                lastUsedMs: ms,
                lastAction: act,
                isActiveNow: !isLogout && ms > 0 && (now - ms) <= ACTIVE_WINDOW_MS
            });
        } else {
            if (!entry.fromPresence && ms > entry.lastUsedMs) {
                entry.lastUsedMs = ms;
                entry.lastAction = act;
                entry.username = rawUser;
                entry.isActiveNow = !isLogout && ms > 0 && (now - ms) <= ACTIVE_WINDOW_MS;
            }
            if (!intelHasExp(entry.expDate) && exp) {
                entry.expDate = exp;
                entry.expMs = intelParseExpText(exp);
            }
        }
    });

    // حساب بلا تاريخ انتهاء معروف يُعرض بـ"غير معروف" بدل أن يختفي، إلا السجلات القديمة جداً
    // (قبل player_users) التي لا يُعرف عنها شيء موثوق
    const result = [];
    byUser.forEach(bucket => bucket.forEach(u => {
        if (intelHasExp(u.expDate) || u.fromPresence || (u.lastUsedMs && now - u.lastUsedMs <= UNKNOWN_EXP_KEEP_MS)) {
            if (!intelHasExp(u.expDate)) { u.expDate = INTEL_EXP_UNKNOWN; u.expMs = 0; }
            result.push(u);
        }
    }));
    // النشطون الآن في الأعلى، ثم الأحدث استخداماً
    result.sort((a, b) => {
        if (a.isActiveNow !== b.isActiveNow) return a.isActiveNow ? -1 : 1;
        return (b.lastUsedMs || 0) - (a.lastUsedMs || 0);
    });
    return result;
}

function formatIntelRelativeTime(ms) {
    if (!ms) return '';
    const diffSec = Math.floor((Date.now() - ms) / 1000);
    if (diffSec < 60) return 'الآن';
    if (diffSec < 3600) return `منذ ${Math.floor(diffSec / 60)} دقيقة`;
    if (diffSec < 86400) return `منذ ${Math.floor(diffSec / 3600)} ساعة`;
    return `منذ ${Math.floor(diffSec / 86400)} يوم`;
}

/** بطاقة "المسجلون الجدد اليوم": تعرض/تخفي من سجّل منذ منتصف الليل بتوقيت ليبيا (الأحدث أولاً). */
window.intelToggleNewToday = function () {
    window.intelNewTodayOnly = !window.intelNewTodayOnly;
    renderUsersIntelContent();
};

/** العملاء المعروضون حالياً بنفس البحث والفلاتر (للجدول والتصدير) */
function intelFilteredCustomers() {
    const searchInputEl = document.getElementById('intelSearchInput');
    const query = (searchInputEl && searchInputEl.value ? searchInputEl.value : '').trim().toLowerCase();
    const roleFilterEl = document.getElementById('intelRoleFilter');
    const roleFilter = (roleFilterEl && roleFilterEl.value) ? roleFilterEl.value : 'all';
    const todayStart = intelLibyaDayStartMs(0);
    let base = usersIntelCustomersCache;
    // فلتر المدراء: المالك ومن لا وثيقة عميل له يظهرون أيضاً، فيطابق الجدول رقم البطاقة
    if (roleFilter === 'admin' && !window.intelNewTodayOnly) {
        const have = new Set(base.map(c => c.id));
        const extra = [];
        const all = new Set(usersIntelAdminIds); all.add(ADMIN_UID);
        all.forEach(id => {
            if (have.has(id)) return;
            const a = usersIntelAdminDocs[id] || {};
            const nm = a.name || [a.firstName, a.lastName].filter(Boolean).join(' ') || (id === ADMIN_UID ? 'المدير العام (المالك)' : 'مدير');
            extra.push({ id: id, firstName: nm, lastName: '', phone: a.phone || '', city: a.city || '', _adminOnly: true,
                _search: (nm + ' ' + (a.phone || '') + ' ' + id).toLowerCase() });
        });
        base = extra.concat(base);
    }
    return base.filter(c => {
        if (window.intelNewTodayOnly) {
            const t = c._regMs != null ? c._regMs : intelRegMsOf(c);
            if (!t || t < todayStart) return false;
        }
        if (roleFilter !== 'all' && intelEffectiveRole(c) !== roleFilter) return false;
        if (query) {
            const hay = c._search != null ? c._search : `${c.firstName || ''} ${c.lastName || ''} ${c.phone || ''} ${c.city || ''} ${c.id || ''}`.toLowerCase();
            return hay.includes(query);
        }
        return true;
    });
}

/** زر "عرض المزيد" وسطر عدد النتائج أسفل الجدول */
function intelMoreFooter(shown, total) {
    if (total <= shown) {
        return total > USERS_INTEL_PAGE ? `<div style="text-align:center; color:#64748b; font-size:0.75rem; padding:10px;">عُرضت كل النتائج (${total})</div>` : '';
    }
    return `<div style="text-align:center; padding:12px;">
        <button type="button" data-intel-more="1" class="intel-btn-export" style="margin:0 auto;">
            <i class="fas fa-chevron-down"></i> عرض المزيد (${shown} من ${total})
        </button>
    </div>`;
}

/** نفس فلترة جدول مستخدمي المشغل (للجدول والتصدير) */
function intelPlayerMatcher(query, nowMs) {
    const soonMs = 7 * 24 * 60 * 60 * 1000;
    return (u) => {
        const exp = Number(u.expMs) || 0;
        if (usersIntelPlayerFilter === 'active' && !u.isActiveNow) return false;
        if (usersIntelPlayerFilter === 'expired' && !(exp > 0 && exp < nowMs)) return false;
        if (usersIntelPlayerFilter === 'soon' && !(exp > nowMs && exp - nowMs <= soonMs)) return false;
        if (query) {
            const statusText = u.isActiveNow ? (u.watching ? 'يشاهد نشط' : 'يتصفح نشط') : 'غير نشط';
            return (
                u.username.toLowerCase().includes(query) ||
                String(u.server || '').toLowerCase().includes(query) ||
                String(u.platform || '').toLowerCase().includes(query) ||
                String(u.expDate || '').toLowerCase().includes(query) ||
                statusText.includes(query)
            );
        }
        return true;
    };
}

function renderUsersIntelContent(opts) {
    if (['notifs', 'hosts', 'vpn', 'health', 'stream'].includes(usersIntelActiveTab)) return; // التقرير والهوستات وسلامة البيانات ترسم نفسها
    const keepScroll = !!(opts && opts.keepScroll);
    const statsGrid = document.getElementById('usersIntelStatsGrid');
    const searchInputEl = document.getElementById('intelSearchInput');
    const query = (searchInputEl && searchInputEl.value ? searchInputEl.value : '').trim().toLowerCase();
    const roleFilterEl = document.getElementById('intelRoleFilter');
    const roleFilter = (roleFilterEl && roleFilterEl.value) ? roleFilterEl.value : 'all';
    // كان هذا السطر ناقصاً: bodyEl مستعمل خمس مرات أدناه بلا تعريف، فكانت الدالة
    // ترمي ReferenceError في سطر الفحص التالي قبل أن ترسم شيئاً. النتيجة أن
    // العدّادات تُحدَّث (تُضبط قبل استدعائها) ويبقى الجدول على دوّارة التحميل أبداً.
    const bodyEl = document.getElementById('usersIntelBody');

    if (!statsGrid || !bodyEl) return;
    const prevScroll = keepScroll ? bodyEl.scrollTop : 0;
    const setBody = (html) => {
        bodyEl.innerHTML = html;
        bodyEl.scrollTop = prevScroll;
    };

    if (usersIntelActiveTab === 'customers') {
        // حساب إحصائيات العملاء
        const totalCustomers = usersIntelCustomersCache.length;
        const todayStart = intelLibyaDayStartMs(0);
        const yesterdayStart = intelLibyaDayStartMs(1);
        const weekStart = intelLibyaDayStartMs(6);
        const monthStart = intelLibyaMonthStartMs();
        let countToday = 0, countYesterday = 0, countWeek = 0, countMonth = 0;
        let countStaff = 0;
        let countAdmins = 0;
        let countBlocked = 0;

        usersIntelCustomersCache.forEach(c => {
            const er = intelEffectiveRole(c);
            if (er === 'staff') countStaff++;
            else if (er === 'admin') countAdmins++;
            else if (er === 'blocked') countBlocked++;

            const regTime = c._regMs != null ? c._regMs : intelRegMsOf(c);
            if (regTime) {
                if (regTime >= todayStart) countToday++;
                else if (regTime >= yesterdayStart) countYesterday++;
                if (regTime >= weekStart) countWeek++;
                if (regTime >= monthStart) countMonth++;
            }
        });
        // المالك قد لا تكون له وثيقة في customers؛ نعدّ كل المدراء من مجموعة admins نفسها
        const adminIdsAll = new Set(usersIntelAdminIds);
        adminIdsAll.add(ADMIN_UID);
        countAdmins = adminIdsAll.size;

        statsGrid.innerHTML = `
            <div class="intel-stat-card">
                <div class="intel-stat-icon intel-stat-purple"><i class="fas fa-users"></i></div>
                <div class="intel-stat-info">
                    <h5>إجمالي الحسابات المسجلة</h5>
                    <div class="intel-stat-value">${totalCustomers}${countBlocked ? ` <span style="font-size:0.75rem; color:#f87171; font-weight:normal;">(${countBlocked} موقوف)</span>` : ''}</div>
                </div>
            </div>
            <div class="intel-stat-card">
                <div class="intel-stat-icon intel-stat-green"><i class="fas fa-user-shield"></i></div>
                <div class="intel-stat-info">
                    <h5>المناديب والمدراء</h5>
                    <div class="intel-stat-value">${countStaff + countAdmins} <span style="font-size:0.75rem; color:#94a3b8; font-weight:normal;">(${countStaff} مندوب / ${countAdmins} مدير)</span></div>
                </div>
            </div>
            <div class="intel-stat-card" onclick="intelToggleNewToday()" title="اليوم = منذ منتصف الليل بتوقيت ليبيا. اضغط لعرضهم"
                 style="cursor:pointer;${window.intelNewTodayOnly ? ' outline:2px solid #38bdf8; box-shadow:0 0 18px rgba(56,189,248,0.35);' : ''}">
                <div class="intel-stat-icon intel-stat-blue"><i class="fas fa-user-plus"></i></div>
                <div class="intel-stat-info">
                    <h5>المسجلون الجدد اليوم ${window.intelNewTodayOnly ? '<span style="color:#38bdf8; font-size:0.72rem;">(معروضون الآن — اضغط للكل)</span>' : '<span style="color:#64748b; font-size:0.72rem;">(اضغط للعرض)</span>'}</h5>
                    <div class="intel-stat-value">${countToday}</div>
                    <div style="font-size:0.68rem; color:#94a3b8; margin-top:2px;">أمس ${countYesterday} · 7 أيام ${countWeek} · هذا الشهر ${countMonth}</div>
                </div>
            </div>
        `;

        // فلترة العملاء
        let filtered = intelFilteredCustomers();

        if (filtered.length === 0) {
            setBody(`
                <div style="text-align:center; padding:50px 20px; color:#94a3b8;">
                    <i class="fas fa-search" style="font-size:32px; color:#64748b; margin-bottom:12px;"></i>
                    <p>${usersIntelCustomersCache.length ? 'لا توجد نتائج مطابقة لبحثك في قاعدة بيانات العملاء' : 'جاري جلب العملاء...'}</p>
                </div>
            `);
            return;
        }

        let tableHtml = `
            <div class="intel-table-responsive">
            <table class="intel-table">
                <thead>
                    <tr>
                        <th style="width:28px; text-align:center;">#</th>
                        <th>اسم العميل</th>
                        <th>الهاتف والتواصل</th>
                        <th>المدينة</th>
                        <th>الرتبة</th>
                        <th>التسجيل</th>
                        <th style="width:34px; text-align:center;">بطاقة</th>
                        <th style="width:34px; text-align:center;">حذف</th>
                    </tr>
                </thead>
                <tbody>
        `;

        const totalFiltered = filtered.length;
        filtered = filtered.slice(0, usersIntelShowLimit);
        filtered.forEach((c, idx) => {
            const fullName = `${c.firstName || ''} ${c.lastName || ''}`.trim() || 'بدون اسم';
            const phone = String(c.phone || 'غير مسجل');
            const cleanPhone = phone.replace(/[^0-9]/g, '');
            let waPhone = cleanPhone;
            if (waPhone.startsWith('09')) waPhone = '218' + waPhone.substring(1);
            else if (waPhone.startsWith('9') && waPhone.length === 9) waPhone = '218' + waPhone;
            const waUrl = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent('السلام عليكم ' + fullName + '، معك إدارة سيرفرات الميزو ALmEz0')}` : '#';

            const role = intelEffectiveRole(c);
            let roleBadgeClass = 'intel-role-customer';
            let roleBadgeText = 'عميل';
            if (role === 'staff') { roleBadgeClass = 'intel-role-staff'; roleBadgeText = 'مندوب'; }
            else if (role === 'admin') { roleBadgeClass = 'intel-role-admin'; roleBadgeText = 'مدير'; }
            else if (role === 'blocked') { roleBadgeClass = 'intel-role-blocked'; roleBadgeText = 'محظور'; }

            let regDateText = 'غير محدد';
            if (c.registeredAt) {
                const d = c.registeredAt.seconds ? new Date(c.registeredAt.seconds * 1000) : (c.registeredAt.toMillis ? new Date(c.registeredAt.toMillis()) : new Date(c.registeredAt));
                if (!isNaN(d.getTime())) {
                    regDateText = d.toLocaleDateString('ar-LY', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                }
            }

            tableHtml += `
                <tr>
                    <td style="color:#64748b; font-weight:700; text-align:center; padding:6px 4px;">${idx + 1}</td>
                    <td style="padding:6px 6px;">
                        <div style="font-weight:700; color:#fff; white-space:nowrap; font-size:0.8rem; margin:0;">${safeIntelEsc(fullName)}</div>
                        <div style="font-size:0.65rem; color:#64748b; font-family:monospace; margin:0; line-height:1;">${safeIntelEsc(c.id.substring(0, 10))}...</div>
                    </td>
                    <td style="padding:6px 6px;">
                        <div style="display:inline-flex; align-items:center; gap:4px; flex-wrap:nowrap;">
                            <span style="font-weight:700; color:#cbd5e1; direction:ltr; text-align:right; font-size:0.75rem;">${safeIntelEsc(phone)}</span>
                            <button type="button" class="intel-btn-copy" onclick="copyIntelText(${intelJsArg(phone)}, this)" title="نسخ الرقم">
                                <i class="fas fa-copy"></i>
                            </button>
                            <button type="button" class="intel-btn-copy" onclick="mzAdminTempPin(${intelJsArg(c.id)}, ${intelJsArg(fullName)}, ${intelJsArg(phone)})" title="نسي الرقم السري: تعيين رقم سري مؤقت" style="color:#38bdf8;">
                                <i class="fas fa-key"></i>
                            </button>
                            ${waPhone ? `
                                <a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="intel-btn-wa" title="محادثة واتساب">
                                    <i class="fab fa-whatsapp"></i> واتساب
                                </a>
                            ` : ''}
                        </div>
                    </td>
                    <td style="padding:6px 6px;"><span style="color:#94a3b8; font-size:0.74rem; white-space:nowrap;">${safeIntelEsc(c.city || 'ليبيا')}</span></td>
                    <td style="padding:6px 6px;">
                        ${role === 'admin' ? `<span class="intel-role-badge intel-role-admin" title="المدراء يُدارون من مجموعة المدراء، لا من هنا">مدير</span>` : `
                        <select onchange="changeIntelCustomerRole(${intelJsArg(c.id)}, ${intelJsArg(fullName)}, this.value, ${intelJsArg(role)})" style="background: rgba(255,255,255,0.06); border: 1px solid ${role === 'blocked' ? 'rgba(248,113,113,0.6)' : 'rgba(255,255,255,0.15)'}; color:${role === 'blocked' ? '#f87171' : '#fff'}; border-radius:6px; padding:3px 5px; font-family:inherit; font-size:0.72rem; outline:none; cursor:pointer;">
                            <option value="customer" ${role === 'customer' ? 'selected' : ''}>عميل</option>
                            <option value="staff" ${role === 'staff' ? 'selected' : ''}>مندوب</option>
                            <option value="blocked" ${role === 'blocked' ? 'selected' : ''}>${role === 'blocked' ? 'موقوف' : 'إيقاف الحساب…'}</option>
                        </select>`}
                    </td>
                    <td style="padding:6px 6px;"><span style="color:#94a3b8; font-size:0.72rem; white-space:nowrap;">${safeIntelEsc(regDateText)}</span></td>
                    <td style="padding:6px 4px; text-align:center;">
                        <button type="button" class="intel-btn-copy" onclick="openCustomerDetailNotes(${intelJsArg(c.id)}, ${intelJsArg(fullName)}, ${intelJsArg(phone)})" title="عرض البطاقة">
                            <i class="fas fa-id-card"></i>
                        </button>
                    </td>
                    <td style="padding:6px 4px; text-align:center;">
                        ${role === 'admin' ? '<span title="حساب مدير: لا يُحذف من هنا" style="color:#64748b;">—</span>' : `<button type="button" class="intel-btn-delete" onclick="deleteCustomerAccount(${intelJsArg(c.id)}, ${intelJsArg(fullName)}, ${intelJsArg(phone)})" title="حذف الحساب نهائياً">
                            <i class="fas fa-trash-alt"></i>
                        </button>`}
                    </td>
                </tr>
            `;
        });

        tableHtml += `
                </tbody>
            </table>
            </div>
        ` + intelMoreFooter(filtered.length, totalFiltered);
        setBody(tableHtml);

    } else {
        // تبويب المشغل وسيرفرات IPTV (مستخدم فريد لكل يوزرنيم)
        const uniqueUsers = buildUniquePlayerUsersList(usersIntelIptvLogsCache);
        const activeNowCount = uniqueUsers.filter(u => u.isActiveNow).length;
        const watchingNowCount = uniqueUsers.filter(u => u.isActiveNow && u.watching).length;
        const uniqueServers = new Set(uniqueUsers.map(u => u.server).filter(Boolean));

        const countEl = document.getElementById('intelCountPlayer');
        if (countEl) countEl.innerText = uniqueUsers.length.toLocaleString('ar-LY');

        statsGrid.innerHTML = `
            <div class="intel-stat-card">
                <div class="intel-stat-icon intel-stat-purple"><i class="fas fa-id-badge"></i></div>
                <div class="intel-stat-info">
                    <h5>إجمالي مستخدمي المشغل</h5>
                    <div class="intel-stat-value">${uniqueUsers.length.toLocaleString('ar-LY')}</div>
                </div>
            </div>
            <div class="intel-stat-card">
                <div class="intel-stat-icon intel-stat-green"><i class="fas fa-broadcast-tower"></i></div>
                <div class="intel-stat-info">
                    <h5>نشطون الآن في المشغل</h5>
                    <div class="intel-stat-value">${activeNowCount.toLocaleString('ar-LY')} <span style="font-size:0.75rem; color:#94a3b8; font-weight:normal;">(${watchingNowCount.toLocaleString('ar-LY')} يشاهد / ${(activeNowCount - watchingNowCount).toLocaleString('ar-LY')} يتصفح)</span></div>
                </div>
            </div>
            <div class="intel-stat-card">
                <div class="intel-stat-icon intel-stat-blue"><i class="fas fa-server"></i></div>
                <div class="intel-stat-info">
                    <h5>السيرفرات المستخدمة</h5>
                    <div class="intel-stat-value">${uniqueServers.size.toLocaleString('ar-LY')}</div>
                </div>
            </div>
        `;

        // فلترة مستخدمي المشغل
        const nowMs = Date.now();
        const soonMs = 7 * 24 * 60 * 60 * 1000;
        let filtered = uniqueUsers.filter(intelPlayerMatcher(query, nowMs));

        if (filtered.length === 0) {
            setBody(`
                <div style="text-align:center; padding:50px 20px; color:#94a3b8;">
                    <i class="fas fa-tv" style="font-size:32px; color:#64748b; margin-bottom:12px;"></i>
                    <p>${uniqueUsers.length ? 'لا يوجد مستخدمو مشغل مطابقون للبحث أو التصفية' : 'جاري جلب مستخدمي المشغل...'}</p>
                </div>
            `);
            return;
        }

        let tableHtml = `
            <div class="intel-table-responsive">
            <table class="intel-table">
                <thead>
                    <tr>
                        <th style="width:28px; text-align:center;">#</th>
                        <th>اسم المستخدم (Username)</th>
                        <th>اسم السيرفر</th>
                        <th>الحالة الآن</th>
                        <th>آخر استخدام للمشغل</th>
                        <th>انتهاء الاشتراك</th>
                    </tr>
                </thead>
                <tbody>
        `;

        const totalPlayer = filtered.length;
        filtered = filtered.slice(0, usersIntelShowLimit);
        filtered.forEach((u, idx) => {
            let lastUsedText = 'غير محدد';
            if (u.lastUsedMs) {
                lastUsedText = new Date(u.lastUsedMs).toLocaleDateString('ar-LY', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            }
            const relTime = formatIntelRelativeTime(u.lastUsedMs);

            // 🟢 يشاهد الآن · 🔵 فاتح المشغل يتصفح · 🟡 كان نشطاً خلال 24 ساعة · ⚪ غير متصل
            const recent = u.lastUsedMs && (nowMs - u.lastUsedMs) < 24 * 60 * 60 * 1000;
            const statusBadge = (u.isActiveNow && u.watching)
                ? `<span class="intel-role-badge" style="background:rgba(34,197,94,0.18); color:#4ade80; border:1px solid rgba(34,197,94,0.45);" title="${safeIntelEsc(u.content || '')}"><i class="fas fa-circle" style="font-size:0.55rem;"></i> يشاهد الآن</span>${u.content ? `<div style="color:#86efac; font-size:0.66rem; margin-top:2px; max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${safeIntelEsc(u.content)}</div>` : ''}`
                : u.isActiveNow
                    ? '<span class="intel-role-badge" style="background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.45);"><i class="fas fa-circle" style="font-size:0.55rem;"></i> في المشغل يتصفح</span>'
                    : recent
                        ? '<span class="intel-role-badge" style="background:rgba(251,191,36,0.12); color:#fbbf24; border:1px solid rgba(251,191,36,0.35);"><i class="far fa-clock" style="font-size:0.6rem;"></i> آخر نشاط ' + safeIntelEsc(formatIntelRelativeTime(u.lastUsedMs)) + '</span>'
                        : '<span class="intel-role-badge" style="background:rgba(148,163,184,0.12); color:#94a3b8; border:1px solid rgba(148,163,184,0.25);"><i class="far fa-circle" style="font-size:0.55rem;"></i> غير متصل</span>';

            tableHtml += `
                <tr>
                    <td style="color:#64748b; font-weight:700; text-align:center; padding:6px 4px;">${idx + 1}</td>
                    <td style="padding:6px 6px;">
                        <div style="display:inline-flex; align-items:center; gap:5px; flex-wrap:nowrap;">
                            <span style="font-weight:700; color:#fff; font-family:monospace; font-size:0.82rem;">${safeIntelEsc(u.username)}</span>
                            <button type="button" class="intel-btn-copy" onclick="copyIntelText(${intelJsArg(u.username)}, this)" title="نسخ اسم المستخدم">
                                <i class="fas fa-copy"></i>
                            </button>
                        </div>
                    </td>
                    <td style="padding:6px 6px;"><span style="font-weight:700; color:#c084fc; font-size:0.78rem; white-space:nowrap;">${safeIntelEsc(u.server)}</span>${u.platform ? `<div style="color:#94a3b8; font-size:0.68rem; margin-top:2px;">${safeIntelEsc(u.platform)}</div>` : ''}</td>
                    <td style="padding:6px 6px;">${statusBadge}</td>
                    <td style="padding:6px 6px;">
                        <span style="color:#cbd5e1; font-size:0.74rem; white-space:nowrap;">${safeIntelEsc(lastUsedText)}</span>
                        ${relTime ? `<span style="color:#64748b; font-size:0.68rem; margin-right:4px;">(${safeIntelEsc(relTime)})</span>` : ''}
                    </td>
                    <td style="padding:6px 6px;"><span style="color:${u.expDate === INTEL_EXP_UNKNOWN ? '#94a3b8' : ((u.expMs > 0 && u.expMs < nowMs) ? '#f87171' : ((u.expMs > 0 && u.expMs - nowMs <= soonMs) ? '#fb923c' : '#fbbf24'))}; font-size:0.75rem; font-weight:600; white-space:nowrap;">${safeIntelEsc(u.expDate)}</span></td>
                </tr>
            `;
        });

        tableHtml += `
                </tbody>
            </table>
            </div>
        ` + intelMoreFooter(filtered.length, totalPlayer);
        setBody(tableHtml);
    }
}

window.copyIntelText = function (text, btn) {
    if (!text) return;
    try {
        navigator.clipboard.writeText(text).then(() => {
            if (btn) {
                const orig = btn.innerHTML;
                btn.innerHTML = '<i class="fas fa-check" style="color:#4ade80;"></i>';
                setTimeout(() => { btn.innerHTML = orig; }, 1500);
            }
        });
    } catch (e) {
        // مسار احتياطي
        const input = document.createElement('input');
        input.value = text;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        if (btn) {
            const orig = btn.innerHTML;
            btn.innerHTML = '<i class="fas fa-check" style="color:#4ade80;"></i>';
            setTimeout(() => { btn.innerHTML = orig; }, 1500);
        }
    }
};

window.changeIntelCustomerRole = async function (customerId, customerName, newRole, oldRole) {
    const roleNames = { customer: 'عميل عادي', staff: 'مندوب مبيعات', blocked: 'موقوف', admin: 'مدير نظام' };
    const firestore = window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
    if (!firestore) return;
    // المدير لا يُعيَّن من هنا (صلاحيته من مجموعة admins والقواعد)، فكانت كتابة role=admin شكلية بلا أثر
    if (newRole !== 'customer' && newRole !== 'staff' && newRole !== 'blocked') { renderUsersIntelContent(); return; }
    const wasBanned = usersIntelBannedIds.has(customerId);
    if (newRole === oldRole && !(newRole === 'blocked' && !wasBanned)) return;

    if (window.ensureSweetAlert) await window.ensureSweetAlert().catch(() => {});
    const esc = safeIntelEsc;
    let html;
    if (newRole === 'blocked') {
        html = `سيتم <strong style="color:#f87171;">إيقاف حساب</strong> <strong>${esc(customerName)}</strong> فعلياً من السيرفر: لا يقدر يسجّل دخول من أي جهاز، وتُقفل جلساته المفتوحة فوراً.` +
            `<div style="margin-top:10px; font-size:0.8rem; color:#fbbf24;">ملاحظة: هذا لا يوقف اشتراك IPTV نفسه؛ لإيقافه أوقفه من لوحة السيرفر.</div>`;
    } else if (wasBanned) {
        html = `سيتم <strong style="color:#4ade80;">رفع الإيقاف</strong> عن <strong>${esc(customerName)}</strong> وإرجاعه <strong>${esc(roleNames[newRole])}</strong>.`;
    } else {
        html = `هل أنت متأكد من تغيير رتبة <strong>${esc(customerName)}</strong> إلى <strong>${esc(roleNames[newRole] || newRole)}</strong>؟` +
            (oldRole === 'staff' ? `<div style="margin-top:10px; font-size:0.8rem; color:#fbbf24;">إن كان في الخدمة فستتوقف، وتُحذف أرقام دفعه ورقمه السري. راجع أرصدته قبل الإلغاء.</div>` : '');
    }

    if (typeof Swal !== 'undefined') {
        const res = await Swal.fire({
            title: newRole === 'blocked' ? 'إيقاف الحساب' : 'تغيير رتبة المستخدم',
            // الاسم يكتبه العميل عند التسجيل (القواعد تحدّ طوله فقط)، فوسم HTML فيه كان يُنفَّذ بصلاحيات المدير
            html: html,
            icon: newRole === 'blocked' ? 'warning' : 'question',
            showCancelButton: true,
            confirmButtonText: newRole === 'blocked' ? 'نعم، أوقف الحساب' : 'نعم، حفظ التغيير',
            cancelButtonText: 'إلغاء',
            background: '#0d121d',
            color: '#fff',
            customClass: { popup: 'almezo-swal-popup', confirmButton: 'almezo-swal-btn' }
        });
        if (!res.isConfirmed) {
            renderUsersIntelContent();
            return;
        }
    } else if (!confirm(html.replace(/<[^>]+>/g, ''))) {
        renderUsersIntelContent();
        return;
    }

    try {
        let banMsg = null;
        if (newRole === 'blocked') {
            if (typeof window.adminBanAccount !== 'function') throw new Error('دالة إيقاف الحساب غير محمّلة');
            const res = await window.adminBanAccount(customerId);
            banMsg = window.mzBanResultMessage ? window.mzBanResultMessage(res, customerName) : null;
        } else {
            if (wasBanned) {
                if (typeof window.adminUnbanAccount !== 'function') throw new Error('دالة رفع الإيقاف غير محمّلة');
                await window.adminUnbanAccount(customerId);
            }
            // حقل role يقرأه التطبيق للمناديب؛ القيم القديمة "blocked/admin" الشكلية تُصحَّح هنا
            await window.mzSetStaffRole(customerId, newRole);
        }
        if (typeof logActivity === 'function') {
            logActivity({
                action: newRole === 'blocked' ? 'customer_account_banned' : 'customer_role_updated',
                category: 'admin',
                severity: 'warning',
                title: newRole === 'blocked' ? `إيقاف حساب العميل: ${customerName}` : `تعديل رتبة العميل: ${customerName}`,
                details: { customerId, newRole, unbanned: wasBanned && newRole !== 'blocked' }
            });
        }
        if (newRole === 'blocked') usersIntelBannedIds.add(customerId);
        else usersIntelBannedIds.delete(customerId);
        renderUsersIntelContent({ keepScroll: true });
        if (banMsg && banMsg.type !== 'success') {
            showToast(banMsg.text, banMsg.type, 10000);
        } else if (typeof Swal !== 'undefined') {
            Swal.fire({
                title: 'تم التحديث بنجاح',
                text: newRole === 'blocked' ? `تم إيقاف حساب ${customerName}` : `تم تعيين ${customerName} إلى: ${roleNames[newRole] || newRole}`,
                icon: 'success',
                timer: 1800,
                showConfirmButton: false,
                background: '#0d121d',
                color: '#fff',
                customClass: { popup: 'almezo-swal-popup' }
            });
        }
    } catch (err) {
        console.error('Error updating role:', err);
        showAlert('تعذر التحديث: ' + (err && err.message ? err.message : err), 'error');
        renderUsersIntelContent();
    }
};

window.openCustomerDetailNotes = async function (customerId, name, phone) {
    if (window.ensureSweetAlert) await window.ensureSweetAlert().catch(() => {});

    // البحث عن العميل في الكاش للحصول على البيانات الكاملة
    const cust = (usersIntelCustomersCache && usersIntelCustomersCache.find(c => c.id === customerId)) || {};
    const fullName = [cust.firstName, cust.lastName].filter(Boolean).join(' ') || name || 'عميل';
    const cleanPhone = cust.phone || phone || 'غير محدد';
    const city = cust.city || 'ليبيا';
    const role = intelEffectiveRole({ id: customerId, role: cust.role });

    const roleLabels = {
        admin: '<span class="intel-role-badge intel-role-admin"><i class="fas fa-shield-alt"></i> مدير نظام</span>',
        staff: '<span class="intel-role-badge intel-role-staff"><i class="fas fa-user-tie"></i> مندوب مبيعات</span>',
        customer: '<span class="intel-role-badge intel-role-customer"><i class="fas fa-user-check"></i> عميل معتمد</span>',
        blocked: '<span class="intel-role-badge intel-role-blocked"><i class="fas fa-ban"></i> الحساب موقوف</span>'
    };
    const roleBadge = roleLabels[role] || `<span class="intel-role-badge intel-role-customer">${safeIntelEsc(role)}</span>`;

    let regDateText = 'غير محدد';
    if (cust.registeredAt) {
        const d = cust.registeredAt.seconds ? new Date(cust.registeredAt.seconds * 1000) : (cust.registeredAt.toMillis ? new Date(cust.registeredAt.toMillis()) : new Date(cust.registeredAt));
        if (!isNaN(d.getTime())) regDateText = d.toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli' });
    }

    let waPhone = String(cleanPhone).replace(/[^0-9]/g, '');
    if (waPhone.startsWith('09')) waPhone = '218' + waPhone.substring(1);
    else if (waPhone.startsWith('9')) waPhone = '218' + waPhone;
    const waUrl = waPhone ? `https://wa.me/${waPhone}` : '';

    const htmlContent = `
        <div style="text-align:right; font-size:0.88rem; line-height:1.7; padding:4px 2px;" dir="rtl">
            <div style="display:flex; align-items:center; gap:12px; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid rgba(255,255,255,0.1);">
                <div style="width:48px; height:48px; border-radius:50%; background:linear-gradient(135deg,#6366f1,#a855f7); display:flex; align-items:center; justify-content:center; color:#fff; font-size:22px; flex-shrink:0;">
                    <i class="fas fa-user-circle"></i>
                </div>
                <div style="flex:1;">
                    <h4 style="margin:0; font-size:1.05rem; color:#fff; font-weight:700;">${safeIntelEsc(fullName)}</h4>
                    <div style="margin-top:4px;">${roleBadge}</div>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:16px;">
                <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px;">
                    <div style="color:#94a3b8; font-size:0.75rem;"><i class="fas fa-phone" style="color:#38bdf8;"></i> رقم الهاتف</div>
                    <div style="font-weight:700; color:#fff; direction:ltr; text-align:right; margin-top:2px; font-family:monospace;">${safeIntelEsc(cleanPhone)}</div>
                </div>
                <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px;">
                    <div style="color:#94a3b8; font-size:0.75rem;"><i class="fas fa-city" style="color:#fbbf24;"></i> المدينة / المنطقة</div>
                    <div style="font-weight:700; color:#fff; margin-top:2px;">${safeIntelEsc(city)}</div>
                </div>
            </div>

            <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px; margin-bottom:12px;">
                <div style="color:#94a3b8; font-size:0.75rem;"><i class="fas fa-calendar-alt" style="color:#34d399;"></i> تاريخ التسجيل</div>
                <div style="font-weight:600; color:#cbd5e1; margin-top:2px; font-size:0.8rem;">${safeIntelEsc(regDateText)}</div>
            </div>

            <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px; margin-bottom:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="color:#94a3b8; font-size:0.75rem;"><i class="fas fa-fingerprint" style="color:#c084fc;"></i> معرف الحساب (UID)</div>
                    <button type="button" class="intel-btn-copy" onclick="copyIntelText(${intelJsArg(customerId)}, this)" title="نسخ المعرف" style="padding:2px 6px;">
                        <i class="fas fa-copy"></i> نسخ
                    </button>
                </div>
                <div style="font-family:monospace; font-size:0.75rem; color:#94a3b8; word-break:break-all; margin-top:4px; direction:ltr; text-align:left;">${safeIntelEsc(customerId)}</div>
            </div>

            <div id="mzCardExtra" data-uid="${safeIntelEsc(customerId)}" style="margin-bottom:6px;">
                <div style="color:#94a3b8; font-size:0.8rem; text-align:center; padding:8px;"><i class="fas fa-spinner fa-spin"></i> جاري جلب حسابات المشغل وآخر الحركات...</div>
            </div>

            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:14px; border-top:1px solid rgba(255,255,255,0.1); padding-top:14px;">
                ${role !== 'admin' ? (role === 'blocked'
                    ? `<button type="button" onclick="if (window.Swal) Swal.close(); changeIntelCustomerRole(${intelJsArg(customerId)}, ${intelJsArg(fullName)}, ${intelJsArg(cust.role === 'staff' ? 'staff' : 'customer')}, 'blocked')" style="flex:1; min-width:120px; display:inline-flex; align-items:center; justify-content:center; gap:6px; background:rgba(34,197,94,0.15); border:1px solid rgba(34,197,94,0.4); color:#4ade80; padding:8px 12px; border-radius:8px; font-size:0.82rem; font-weight:700; cursor:pointer;"><i class="fas fa-unlock"></i> رفع الإيقاف</button>`
                    : `<button type="button" onclick="if (window.Swal) Swal.close(); changeIntelCustomerRole(${intelJsArg(customerId)}, ${intelJsArg(fullName)}, 'blocked', ${intelJsArg(role)})" style="flex:1; min-width:120px; display:inline-flex; align-items:center; justify-content:center; gap:6px; background:rgba(251,146,60,0.12); border:1px solid rgba(251,146,60,0.4); color:#fb923c; padding:8px 12px; border-radius:8px; font-size:0.82rem; font-weight:700; cursor:pointer;"><i class="fas fa-user-lock"></i> إيقاف الحساب</button>`) : ''}
                ${waUrl ? `
                    <a href="${waUrl}" target="_blank" rel="noopener" style="flex:1; min-width:110px; display:inline-flex; align-items:center; justify-content:center; gap:6px; background:#22c55e; color:#fff; text-decoration:none; padding:8px 12px; border-radius:8px; font-size:0.82rem; font-weight:700;">
                        <i class="fab fa-whatsapp"></i> واتساب
                    </a>
                ` : ''}
                <button type="button" onclick="mzAdminTempPin(${intelJsArg(customerId)}, ${intelJsArg(fullName)}, ${intelJsArg(cleanPhone)})" style="flex:1; min-width:130px; display:inline-flex; align-items:center; justify-content:center; gap:6px; background:rgba(56,189,248,0.15); border:1px solid rgba(56,189,248,0.4); color:#38bdf8; padding:8px 12px; border-radius:8px; font-size:0.82rem; font-weight:700; cursor:pointer;">
                    <i class="fas fa-key"></i> رقم سري مؤقت
                </button>
                <button type="button" onclick="if (window.Swal) Swal.close(); deleteCustomerAccount(${intelJsArg(customerId)}, ${intelJsArg(fullName)}, ${intelJsArg(cleanPhone)})" style="display:inline-flex; align-items:center; justify-content:center; gap:6px; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.4); color:#ef4444; padding:8px 12px; border-radius:8px; font-size:0.82rem; font-weight:700; cursor:pointer;" title="حذف الحساب نهائياً">
                    <i class="fas fa-trash-alt"></i> حذف
                </button>
            </div>
        </div>
    `;

    if (typeof Swal !== 'undefined') {
        Swal.fire({
            title: `بطاقة العميل`,
            html: htmlContent,
            showConfirmButton: false,
            showCloseButton: true,
            background: '#0d121d',
            color: '#fff',
            width: 560,
            customClass: { popup: 'almezo-swal-popup' }
        });
        mzFillCustomerCard(customerId);
    } else {
        alert(`بطاقة العميل: ${fullName}\nالهاتف: ${cleanPhone}\nالرتبة: ${role}\nالمدينة: ${city}\nUID: ${customerId}`);
    }
};

/**
 * البطاقة الموحدة: كل ما يخص العميل في مكان واحد — حالة الإيقاف وسببه، حسابات المشغل المحفوظة
 * وتاريخ انتهائها، حالته الآن في المشغل، وآخر حركاته في الرادار.
 */
let mzCardReq = 0;
async function mzFillCustomerCard(uid) {
    const firestore = window.db || (typeof firebase !== 'undefined' && firebase.firestore ? firebase.firestore() : null);
    // كل طلب له رقم: لو أُغلقت البطاقة وفُتحت بطاقة عميل آخر قبل وصول النتائج، النتائج المتأخرة
    // لا تُكتب أبداً في بطاقة غير بطاقتها (كانت تظهر اشتراكات وحركات عميل تحت اسم عميل آخر)
    const myReq = ++mzCardReq;
    const box = () => {
        const el = document.getElementById('mzCardExtra');
        return (el && el.getAttribute('data-uid') === uid && myReq === mzCardReq) ? el : null;
    };
    if (!firestore || !box()) return;
    const esc = safeIntelEsc;
    const tile = (icon, title, inner) => `
        <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px; margin-bottom:10px;">
            <div style="color:#94a3b8; font-size:0.75rem; margin-bottom:4px;">${icon} ${title}</div>${inner}</div>`;
    const getMs = (l) => (l.timestamp && l.timestamp.toMillis ? l.timestamp.toMillis() : (l.timestamp && l.timestamp.seconds ? l.timestamp.seconds * 1000 : (l.createdAt || 0)));

    const [ban, subs, pres, logs] = await Promise.all([
        firestore.collection('banned_accounts').doc(uid).get().then(d => d.exists ? d.data() : null).catch(() => null),
        firestore.collection('user_subscriptions').where('uid', '==', uid).limit(30).get().then(q => q.docs.map(d => d.data())).catch(() => []),
        firestore.collection('player_users').where('lastUid', '==', uid).limit(20).get().then(q => q.docs.map(d => d.data())).catch(() => []),
        firestore.collection('activity_logs').where('user.uid', '==', uid).orderBy('timestamp', 'desc').limit(15).get()
            .then(q => q.docs.map(d => d.data()))
            // بلا الفهرس المركّب (لم يُنشر بعد): جلب بلا ترتيب ثم ترتيب هنا
            .catch(() => firestore.collection('activity_logs').where('user.uid', '==', uid).limit(300).get()
                .then(q => q.docs.map(d => d.data()).sort((a, b) => getMs(b) - getMs(a)).slice(0, 15)).catch(() => null))
    ]);
    if (!box()) return; // أُغلقت البطاقة أثناء الجلب
    let html = '';
    if (ban) {
        html += tile('🚫', 'الحساب موقوف', `<div style="color:#f87171; font-weight:700; font-size:0.8rem;">${esc(ban.reason || 'بقرار من الإدارة')}</div>
            <div style="color:#94a3b8; font-size:0.72rem;">منذ ${esc(ban.bannedAtMillis ? new Date(ban.bannedAtMillis).toLocaleString('ar-LY') : '-')}${ban.authDisabled === false ? ' · حساب الدخول غير معطّل!' : ''}</div>`);
    }
    // حسابات المشغل: المحفوظة + الحضور (نفس اليوزرنيم يُدمج)
    intelLearnServerCodes(usersIntelPlayerDocsCache);
    intelLearnServerCodes(pres);
    const accs = new Map();
    subs.forEach(x => {
        const k = String(x.username || '').toLowerCase() + '|' + intelServerKey(x.serverName);
        accs.set(k, { username: x.username || '-', server: x.serverName || '-', expMs: Number(x.expiresAt) || 0, lastMs: Number(x.updatedAt) || 0 });
    });
    pres.forEach(p => {
        const k = String(p.username || '').toLowerCase() + '|' + intelServerKey(p.serverCode || p.server);
        const prev = accs.get(k) || { username: p.username || '-', server: p.server || p.serverCode || '-', expMs: 0, lastMs: 0 };
        const ms = Number(p.lastSeenMs) || 0;
        const active = p.active !== false && ms && (Date.now() - ms) <= 7 * 60 * 1000;
        accs.set(k, Object.assign(prev, {
            expMs: Number(p.expMs) || prev.expMs, lastMs: Math.max(ms, prev.lastMs),
            platform: p.platform === 'android' ? 'أندرويد' : (p.platform === 'windows' ? 'ويندوز' : 'ويب'),
            status: active ? (p.watching ? '🟢 يشاهد: ' + (p.lastContent || '') : '🔵 في المشغل') : ''
        }));
    });
    if (accs.size) {
        const rows = [...accs.values()].sort((a, b) => b.lastMs - a.lastMs).map(a => `
            <div style="display:flex; justify-content:space-between; gap:8px; padding:4px 0; border-bottom:1px dashed rgba(255,255,255,0.06); font-size:0.78rem;">
                <div><b style="font-family:monospace; color:#fff;">${esc(a.username)}</b> <span style="color:#c084fc;">${esc(a.server)}</span>${a.platform ? ` <span style="color:#64748b;">(${esc(a.platform)})</span>` : ''}
                    ${a.status ? `<div style="color:#86efac; font-size:0.72rem;">${esc(a.status)}</div>` : ''}</div>
                <div style="text-align:left; white-space:nowrap;">
                    <div style="color:${a.expMs === -1 ? '#4ade80' : (a.expMs && a.expMs < Date.now() ? '#f87171' : '#fbbf24')};">${esc(formatPlayerExpMs(a.expMs) || 'انتهاء غير معروف')}</div>
                    <div style="color:#64748b; font-size:0.7rem;">${a.lastMs ? esc(formatIntelRelativeTime(a.lastMs)) : ''}</div>
                </div>
            </div>`).join('');
        html += tile('📺', `حسابات المشغل (${accs.size})`, rows);
    } else {
        html += tile('📺', 'حسابات المشغل', '<div style="color:#64748b; font-size:0.78rem;">لا توجد حسابات مشغل محفوظة لهذا العميل</div>');
    }
    if (logs === null) {
        html += tile('🛰️', 'آخر الحركات', '<div style="color:#f87171; font-size:0.78rem;">تعذر جلب الحركات</div>');
    } else if (logs.length) {
        html += tile('🛰️', `آخر الحركات (${logs.length})`, `<div style="max-height:190px; overflow:auto;">` + logs.map(l => {
            const ms = getMs(l);
            const color = l.severity === 'danger' ? '#f87171' : (l.severity === 'warning' ? '#fbbf24' : '#cbd5e1');
            const dev = (l.device && (l.device.type || l.device.browser)) || '';
            return `<div style="padding:3px 0; border-bottom:1px dashed rgba(255,255,255,0.06); font-size:0.75rem;">
                <span style="color:${color};">${esc(l.title || l.action || '')}</span>
                <div style="color:#64748b; font-size:0.68rem;">${esc(ms ? new Date(ms).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli' }) : '')}${dev ? ' · ' + esc(dev) : ''}${l.publicIp ? ' · ' + esc(l.publicIp) : ''}</div></div>`;
        }).join('') + `</div>`);
    } else {
        html += tile('🛰️', 'آخر الحركات', '<div style="color:#64748b; font-size:0.78rem;">لا حركات مسجلة لهذا الحساب (الحركات تُحفظ 30 إلى 180 يوماً حسب نوعها)</div>');
    }
    const el = box();
    if (el) el.innerHTML = html;
}

function exportUsersIntelData() {
    let csvContent = '\uFEFF'; // UTF-8 BOM لضمان فتح اللغة العربية بسلاسة في Excel
    if (usersIntelActiveTab === 'customers') {
        csvContent += 'الرقم,الاسم الكامل,رقم الهاتف,المدينة,الرتبة,تاريخ التسجيل,معرف الحساب\n';
        // نفس ما يظهر في الجدول (البحث والفلاتر)، لا كل القاعدة
        intelFilteredCustomers().forEach((c, idx) => {
            const roleNames = { customer: 'عميل', staff: 'مندوب', admin: 'مدير', blocked: 'محظور' };
            const regMs = c._regMs != null ? c._regMs : intelRegMsOf(c);
            const date = regMs ? new Date(regMs).toLocaleString('ar-LY') : 'غير محدد';
            csvContent += [idx + 1, ((c.firstName || '') + ' ' + (c.lastName || '')).trim(), c.phone || '', c.city || '',
                roleNames[intelEffectiveRole(c)], date, c.id].map(intelCsvCell).join(',') + '\n';
        });
        downloadIntelCsv(csvContent, `almezo_customers_${Date.now()}.csv`);
    } else {
        csvContent += 'الرقم,اسم المستخدم بالسيرفر,اسم السيرفر,الجهاز,الحالة الآن,آخر استخدام للمشغل,انتهاء الصلاحية\n';
        const searchEl = document.getElementById('intelSearchInput');
        const q = (searchEl && searchEl.value ? searchEl.value : '').trim().toLowerCase();
        const uniqueUsers = buildUniquePlayerUsersList(usersIntelIptvLogsCache).filter(intelPlayerMatcher(q, Date.now()));
        uniqueUsers.forEach((u, idx) => {
            const time = u.lastUsedMs ? new Date(u.lastUsedMs).toLocaleString('ar-LY') : 'غير محدد';
            const status = u.isActiveNow ? (u.watching ? ('يشاهد الآن' + (u.content ? ': ' + u.content : '')) : 'في المشغل يتصفح') : 'غير نشط';
            csvContent += [idx + 1, u.username, u.server, u.platform || '', status, time, u.expDate].map(intelCsvCell).join(',') + '\n';
        });
        downloadIntelCsv(csvContent, `almezo_player_users_${Date.now()}.csv`);
    }
}

function downloadIntelCsv(content, fileName) {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    if (typeof showToast === 'function') showToast('تم تصدير الملف', 'success', 2500);
}

// =========================================================
// نظام استقبال وبث الإشعارات لجميع زوار وعملاء الموقع والتطبيقات
// =========================================================
window.showGlobalBroadcastBanner = function (notif) {
    if (!notif || !notif.title) return false; // false = لم يظهر (لا يُحسب مشاهدة)

    // الإشعارات محجوبة تماماً عن الزوار غير المسجلين دخولهم
    try {
        if (typeof isUserLoggedIn === 'function' && !isUserLoggedIn()) return false;
        if (window.firebase && firebase.auth && !firebase.auth().currentUser) return false;
    } catch (e) { }

    function safeEsc(s) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(s);
        return String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    }

    // تشغيل نغمة تنبيه صوتية لطيفة
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(587.33, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15);
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.35);
        }
    } catch (e) { }

    if (navigator.vibrate) {
        try { navigator.vibrate([120, 60, 120]); } catch (e) { }
    }

    // تسجيل الإشعار كمرئي في نظام أندرويد فقط لمنع ظهوره في الخلفية، دون تكراره في شريط الإشعارات
    try {
        if (window.AndroidNativeBridge && typeof window.AndroidNativeBridge.showBroadcastNotification === 'function' && notif.id) {
            window.AndroidNativeBridge.showBroadcastNotification(String(notif.id), String(notif.timestamp || 0), notif.title || '', notif.message || '', notif.actionUrl || '');
        }
    } catch (e) { }

    // إرسال إشعار لنظام ويندوز (Action Center)
    try {
        if (window.electronAPI && typeof window.electronAPI.showNotification === 'function') {
            window.electronAPI.showNotification(notif.title, notif.message);
        }
    } catch (e) { }

    // إشعار المتصفح
    try {
        if ('Notification' in window && Notification.permission === 'granted') {
            const n = new Notification(notif.title, {
                body: notif.message,
                icon: 'photo/logo.ico',
                badge: 'photo/logo.ico',
                tag: notif.id || 'almezo_notif'
            });
            if (notif.actionUrl) {
                n.onclick = () => {
                    window.focus();
                    window.location.href = notif.actionUrl;
                };
            }
        }
    } catch (e) { }

    // عرض البانر الفخم داخل واجهة الموقع
    const existing = document.getElementById('almezo-broadcast-banner');
    if (existing) existing.remove();

    const typeBadges = {
        'update': { label: '🚀 تحديث جديد', color: '#22c55e', glow: 'rgba(34, 197, 94, 0.4)' },
        'promo': { label: '🔥 عرض خاص', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.4)' },
        'product': { label: '✨ منتج جديد', color: '#8b5cf6', glow: 'rgba(139, 92, 246, 0.4)' },
        'duty': { label: '🕒 الخدمة', color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.4)' }, // للمناديب: بدأ، أوقف، تذكير
        'general': { label: '📢 إشعار عام', color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.4)' }
    };
    const config = typeBadges[/^duty/.test(notif.kind || '') ? 'duty' : notif.type] || typeBadges['general'];

    const banner = document.createElement('div');
    banner.id = 'almezo-broadcast-banner';
    banner.className = 'almezo-push-banner';
    banner.setAttribute('dir', 'rtl');

    banner.innerHTML = `
        <div class="push-banner-inner" style="border-top: 3px solid ${config.color}; box-shadow: 0 16px 36px rgba(0,0,0,0.7), 0 0 24px ${config.glow};">
            <div class="push-banner-header">
                <div class="push-app-id">
                    <img src="photo/logo.ico" alt="ALmEz0" class="push-icon" onerror="this.src='photo/logo.png'">
                    <span class="push-app-title">سيرفرات الميزو • ALmEz0</span>
                </div>
                <div class="push-meta">
                    <span class="push-badge" style="color: ${config.color}; border-color: ${config.color}; background: rgba(255,255,255,0.06);">${config.label}</span>
                    <button type="button" class="push-close-btn" id="btnClosePushBanner" title="إغلاق">&times;</button>
                </div>
            </div>
            ${notif.image ? `<div class="push-banner-image"><img src="${safeEsc(notif.image)}" alt=""></div>` : ''}
            <div class="push-banner-content">
                <h4 class="push-notif-title">${safeEsc(notif.title)}</h4>
                <p class="push-notif-body">${safeEsc(notif.message)}</p>
            </div>
            ${notif.actionUrl ? `
            <div class="push-banner-actions">
                <a href="${safeEsc(notif.actionUrl)}" class="push-action-btn" id="btnPushAction" data-notif-id="${safeEsc(notif.id || '')}">
                    <i class="fas fa-external-link-alt"></i> فتح الرابط / التفاصيل
                </a>
            </div>
            ` : ''}
        </div>
    `;

    if (!document.getElementById('almezo-push-banner-style')) {
        const style = document.createElement('style');
        style.id = 'almezo-push-banner-style';
        style.textContent = `
            .almezo-push-banner {
                position: fixed;
                top: 18px;
                left: 50%;
                transform: translateX(-50%) translateY(-120%);
                z-index: 99999999;
                width: calc(100% - 32px);
                max-width: 520px;
                transition: transform 0.45s cubic-bezier(0.175, 0.885, 0.32, 1.275);
                font-family: 'Cairo', 'Tajawal', sans-serif;
            }
            .almezo-push-banner.visible {
                transform: translateX(-50%) translateY(0);
            }
            .push-banner-image {
                margin: 0 0 10px;
                border-radius: 12px;
                overflow: hidden;
                background: rgba(0,0,0,0.35);
            }
            .push-banner-image img {
                display: block;
                width: 100%;
                height: auto;
                max-height: min(240px, 38vh);
                object-fit: contain;
            }
            .push-banner-inner {
                background: linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(9, 13, 20, 0.98));
                backdrop-filter: blur(16px);
                -webkit-backdrop-filter: blur(16px);
                border: 1.5px solid rgba(255, 255, 255, 0.14);
                border-radius: 16px;
                padding: 14px 18px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                box-sizing: border-box;
                text-align: right;
                max-height: calc(100vh - 36px);
                overflow-y: auto;
            }
            .push-banner-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
            }
            .push-app-id {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .push-icon {
                width: 22px;
                height: 22px;
                border-radius: 5px;
            }
            .push-app-title {
                font-size: 12px;
                font-weight: 700;
                color: #94a3b8;
            }
            .push-meta {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .push-badge {
                font-size: 11px;
                font-weight: 700;
                padding: 2px 8px;
                border-radius: 12px;
                border: 1px solid;
            }
            .push-close-btn {
                background: transparent;
                border: none;
                color: #94a3b8;
                font-size: 22px;
                line-height: 1;
                cursor: pointer;
                padding: 0 4px;
                transition: color 0.2s;
            }
            .push-close-btn:hover {
                color: #fff;
            }
            .push-notif-title {
                color: #fff;
                font-size: 14.5px;
                font-weight: 800;
                margin: 0 0 4px 0;
                line-height: 1.35;
            }
            .push-notif-body {
                color: #cbd5e1;
                font-size: 13px;
                margin: 0;
                line-height: 1.5;
                white-space: pre-line;
                word-break: break-word;
            }
            .push-banner-actions {
                margin-top: 4px;
            }
            .push-action-btn {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                background: linear-gradient(135deg, #22c55e, #16a34a);
                color: #fff;
                text-decoration: none;
                border-radius: 10px;
                padding: 7px 16px;
                font-size: 12.5px;
                font-weight: 700;
                border: none;
                box-shadow: 0 4px 12px rgba(34, 197, 94, 0.35);
                transition: all 0.2s;
            }
            .push-action-btn:hover {
                background: linear-gradient(135deg, #16a34a, #15803d);
                transform: translateY(-1px);
            }
        `;
        document.head.appendChild(style);
    }

    document.body.appendChild(banner);
    // الضغط على زر الرابط يُحسب (المعرّف بيانات في سمة، لا نص داخل onclick)
    const actBtn = banner.querySelector('#btnPushAction');
    if (actBtn) actBtn.addEventListener('click', () => {
        if (window.mzMarkBroadcastClicked) window.mzMarkBroadcastClicked(actBtn.getAttribute('data-notif-id') || '');
    });
    requestAnimationFrame(() => {
        banner.classList.add('visible');
    });

    // 5 ثوانٍ، زر الإغلاق، والسحب يميناً أو يساراً (firebase-config.js)
    if (typeof window.mzBannerLifecycle === 'function') window.mzBannerLifecycle(banner, 5000);
    else setTimeout(() => { if (banner.parentElement) banner.remove(); }, 5000);
};

window.initBroadcastNotificationListener = function () {
    if (window._almezoBroadcastListenerActive) return;
    window._almezoBroadcastListenerActive = true;

    function getFirestore() {
        try {
            if (window.db) return window.db;
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0 && typeof firebase.firestore === 'function') {
                return firebase.firestore();
            }
        } catch (e) { }
        return null;
    }

    // الطابور والتأجيل أثناء المشاهدة وتسجيل من رآه: في firebase-config.js (مشترك مع المشغل)
    // (بلا مكتبة Firebase ما تكونش موجودة، فنتخطّوا الإشعارات بدل ما يطيح السكربت)
    if (typeof window.mzSubscribeBroadcasts !== 'function') return;
    window.mzSubscribeBroadcasts(function (notif) {
        return window.showGlobalBroadcastBanner(notif); // false = ما ظهرش، فلا يُحسب مشاهدة
    });
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        window.initBroadcastNotificationListener();
    });
} else {
    window.initBroadcastNotificationListener();
}

// Firestore Realtime Listener
if (typeof db !== 'undefined') {
    db.collection('products').orderBy('sortOrder', 'asc').onSnapshot((snapshot) => {


        siteData = { iptv: [], smartApps: [], vip: [] };
        snapshot.forEach(doc => {
            const data = doc.data();
            if (!siteData[data.category]) siteData[data.category] = [];
            siteData[data.category].push({ id: doc.id, ...data });
        });
        isDataLoadedFromFirestore = true;
        renderCurrentPage();
    });
}

// =============================================
// كروت الصفحة الرئيسية (قابلة للتعديل من لوحة المدير)
// يتم تخزينها في وثيقة واحدة: siteConfig/homeCards
// =============================================

// القيم الافتراضية (تُستخدم عند عدم وجود الوثيقة بعد، أو لو حقل معين ناقص)
// imageSize: حجم شعار البطاقة بالبكسل، يتحكم فيه المدير من وضع التعديل لكل بطاقة على حدة
const DEFAULT_CARD_IMAGE_SIZE = 70;
const DEFAULT_HOME_CARDS = {
    iptv: { name: 'اشتراكات IPTV', image: 'photo/iptv-badge.webp', enabled: true, imageSize: 78 },
    smart: { name: 'تطبيقات شاشات السمارت', image: 'photo/smart-badge.webp', enabled: true, imageSize: 78 },
    vip: { name: 'باقات VIP (Mango)', image: 'photo/vip-badge.webp', enabled: true, imageSize: 76 },
    devices: { name: 'الأجهزة الإلكترونية', image: 'photo/devices-badge.webp', enabled: true, imageSize: 96 },
    player: { name: 'مشغل الميزو - ALmEz0', image: '', enabled: true, imageSize: 86 }
};

/** حجم شعار بطاقة بالبكسل ضمن حدود آمنة (40 إلى 160). */
function cardImageSize(card) {
    var n = parseInt(card && card.imageSize, 10);
    if (!n || isNaN(n)) n = DEFAULT_CARD_IMAGE_SIZE;
    return Math.max(40, Math.min(160, n));
}

/** نمط الحجم المطبّق على صورة البطاقة. */
function cardImageStyle(card) {
    var px = cardImageSize(card);
    return 'width:' + px + 'px; height:' + px + 'px;';
}

// الروابط ثابتة دائماً (مش قابلة للتعديل من لوحة الإدارة، فقط الاسم/الصورة/التفعيل)
const HOME_CARD_LINKS = {
    iptv: 'iptv.html',
    smart: 'smart.html',
    vip: 'vip.html',
    devices: 'devices.html',
    player: 'player.html'
};

// عرض فوري بآخر إعدادات وصلت من فايربيز (محفوظة في المتصفح)، وإلا القيم الافتراضية. كان يرسم
// الافتراضي دائماً (الاسم القديم «تطبيقات شاشات السمارت» وحجم 78) لين توصل الإعدادات من النت.
const HOME_CARDS_CACHE_KEY = 'almezo_home_cards_cache';
function mergeHomeCards(saved) {
    const merged = {};
    Object.keys(DEFAULT_HOME_CARDS).forEach((key) => {
        merged[key] = Object.assign({}, DEFAULT_HOME_CARDS[key], (saved && saved[key]) || {});
    });
    return merged;
}
let homeCardsData = (function () {
    try {
        const cached = JSON.parse(localStorage.getItem(HOME_CARDS_CACHE_KEY) || 'null');
        if (cached && typeof cached === 'object') return mergeHomeCards(cached);
    } catch (e) { }
    return Object.assign({}, DEFAULT_HOME_CARDS);
})();

// ترتيب البطاقات الذي يختاره المدير (حقل _order في siteConfig/homeCards، مقروء للجميع)،
// مع نسخة محلية حتى لا تظهر البطاقات بالترتيب الافتراضي لحظة ثم تتبدّل.
let homeCardsOrder = null;
try { homeCardsOrder = JSON.parse(localStorage.getItem('almezo_home_cards_order') || 'null'); } catch (e) { homeCardsOrder = null; }

function orderedHomeKeys() {
    const all = Object.keys(HOME_CARD_LINKS);
    const saved = Array.isArray(homeCardsOrder) ? homeCardsOrder.filter(function (k, i, arr) {
        return all.indexOf(k) !== -1 && arr.indexOf(k) === i;
    }) : [];
    return saved.concat(all.filter(function (k) { return saved.indexOf(k) === -1; }));
}

if (typeof db !== 'undefined') {
    db.collection('siteConfig').doc('homeCards').onSnapshot((doc) => {
        const saved = doc.exists ? (doc.data() || {}) : {};
        if (!doc.metadata || !doc.metadata.fromCache) {
            try {
                const keep = {};
                Object.keys(DEFAULT_HOME_CARDS).forEach((key) => { if (saved[key]) keep[key] = saved[key]; });
                localStorage.setItem(HOME_CARDS_CACHE_KEY, JSON.stringify(keep));
            } catch (e) { }
        }
        homeCardsData = mergeHomeCards(saved);
        if (Array.isArray(saved._order)) {
            homeCardsOrder = saved._order;
            try { localStorage.setItem('almezo_home_cards_order', JSON.stringify(saved._order)); } catch (e) { }
        }
        renderHomeCards();
    }, (err) => {
        console.warn('تعذر تحميل إعدادات كروت الصفحة الرئيسية، سيتم استخدام الإعدادات الافتراضية:', err);
    });
}

// آخر شكل مرسوم للبطاقات. الدالة تُستدعى أربع مرات عند فتح الصفحة (رسم فوري + مستمعا
// فايربيز + renderCurrentPage)، وكل استدعاء كان يستبدل محتوى الحاوية فتُعاد حركة الدخول
// ويبدو للمستخدم أن الصفحة تحدّثت من جديد بعد أجزاء من الثانية.
var lastHomeCardsHtml = '';

/**
 * عرض كروت الصفحة الرئيسية (وضع عادي / وضع تعديل المدير)
 */
function renderHomeCards() {
    var container = document.getElementById('homeCategoriesGrid');
    if (!container) return;

    var data = homeCardsData || DEFAULT_HOME_CARDS;
    var html = '';

    var orderedKeys = orderedHomeKeys();
    orderedKeys.forEach(function (key, orderIndex) {
        var card = Object.assign({}, DEFAULT_HOME_CARDS[key], data[key] || {});
        if (card.hidden === true) return; // أخفاه المدير من الاستوديو
        var link = HOME_CARD_LINKS[key];
        var isPlayer = (key === 'player');
        var isEnabled = (card.enabled !== false);

        if (!isEnabled) {
            // === القسم متوقف: يبان بس معطل مع رسالة "غير متوفر حالياً"، مع الحفاظ على نفس كلاس التصميم/التوسيط الأصلي ===
            var disabledMedia = card.image
                ? '<img src="' + escEdit(card.image) + '" alt="' + escEdit(card.name) + '" class="category-card-img" data-mz-size="' + cardImageSize(card) + '" style="' + cardImageStyle(card) + ' filter:grayscale(1); opacity:0.5;">'
                : (isPlayer ? '<img src="photo/mizo-player-logo.webp" alt="مشغل الميزو" class="category-card-img mz-player-logo" data-mz-size="' + cardImageSize(card) + '" style="' + cardImageStyle(card) + ' filter:grayscale(1); opacity:0.5;">' : '');
            var disabledClassKey = isPlayer ? 'web-player' : key; // يحافظ على كلاس web-player عشان قاعدة التوسيط في style.css تفضل شغالة
            html += '\
            <div class="main-category-card ' + disabledClassKey + ' disabled-card" title="هذا القسم متوقف حالياً" style="cursor:not-allowed; pointer-events:none; opacity:0.75;">\
                ' + disabledMedia + '\
                <h3 style="opacity:0.6;">' + escEdit(card.name) + '</h3>\
                <span class="coming-soon" style="display:block; margin-top:8px;">' + escEdit(card.reason ? card.reason : 'غير متوفر حالياً') + '</span>\
            </div>';
        } else if (isPlayer) {
            // === كارت مشغل الميزو: يحتفظ بمنطق التحقق من تسجيل الدخول الخاص به ===
            var playerMedia = card.image
                ? '<img src="' + escEdit(card.image) + '" alt="' + escEdit(card.name) + '" class="category-card-img" data-mz-size="' + cardImageSize(card) + '" style="' + cardImageStyle(card) + '">'
                : '<img src="photo/mizo-player-logo.webp" alt="مشغل الميزو" class="category-card-img mz-player-logo" data-mz-size="' + cardImageSize(card) + '" style="' + cardImageStyle(card) + '" onerror="this.onerror=null;this.src=\'photo/logo-512.png\'">';
            html += '\
            <a href="' + link + '" class="main-category-card web-player" id="mainWebPlayerCard" onclick="return handlePlayerCardClick(event)">\
                ' + playerMedia + '\
                <h3 dir="rtl">' + escEdit(card.name) + '</h3>\
            </a>';
        } else {
            // === الوضع العادي لباقي الكروت ===
            html += '\
            <a href="' + link + '" class="main-category-card ' + key + '">\
                <img src="' + escEdit(card.image) + '" alt="' + escEdit(card.name) + '" class="category-card-img" data-mz-size="' + cardImageSize(card) + '" style="' + cardImageStyle(card) + '" onerror="this.onerror=null;this.src=\'photo/logo.png\'">\
                <h3>' + escEdit(card.name) + '</h3>\
            </a>';
        }
    });

    if (html === lastHomeCardsHtml) { homeCardsReveal(); return; } // لا تغيير فعلي: نترك البطاقات كما هي
    var isRepeatRender = lastHomeCardsHtml !== '';
    lastHomeCardsHtml = html;
    container.innerHTML = html;
    if (isRepeatRender) container.classList.add('cards-no-entrance');
    if (window.MZContent && window.MZContent.refresh) window.MZContent.refresh();
    // شعارات البطاقات بحجم واحد (الدالة في studio-render.js، تشتغل هنا وفي معاينة الاستوديو)
    if (typeof window.mzNormalizeHomeLogos === 'function') window.mzNormalizeHomeLogos();
    homeCardsReveal();
}


/** البطاقات اترسمت بإعداداتها: بوابة «home» في سكربت mz-studio-wait (رأس index.html). */
function homeCardsReveal() {
    try { if (typeof window.mzStudioReveal === 'function') window.mzStudioReveal('home'); } catch (e) { }
}

// تشغيل فوري لكروت الصفحة الرئيسية لضمان ظهورها حتى لو تأخر فايربيز أو في بيئات TV Box الضعيفة
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderHomeCards);
} else {
    renderHomeCards();
}


// تعديل البطاقات والمنتجات (الأسماء، الصور، الأسعار، الحذف، الترتيب، روابط التطبيقات) صار كله من
// استوديو الميزو (studio.js + دالة studioSave). المحرر القديم اتشال 2026-12-23 بطلب المالك.

let currentProduct = '';    // اسم المنتج الحالي في نافذة الشراء
let currentDuration = '';   // المدة/السعر المختار
let pendingPurchase = null; // عملية شراء معلقة (إذا لم يكن المستخدم مسجلاً)
let pendingTrial = null;    // طلب حساب تجريبي معلق (إذا لم يكن المستخدم مسجلاً)

// =============================================
// حقن النوافذ المنبثقة (Modals) ديناميكياً
// يستخدم DOMParser بدلاً من insertAdjacentHTML
// لإنشاء عناصر DOM حقيقية من HTML آمن وثابت
// =============================================

/**
 * إنشاء عناصر DOM من نص HTML ثابت باستخدام DOMParser
 * أكثر أماناً ونظافة من insertAdjacentHTML مع string literals
 */
function injectModals() {
    var parser = new DOMParser();

    // === 1. نافذة إتمام الطلب (Checkout Modal) ===
    var checkoutHTML = [
        '<div id="checkoutModal" class="modal">',
        '  <div class="modal-content">',
        '    <span class="close-btn" id="closeCheckoutBtn" tabindex="0" role="button" aria-label="إغلاق">&times;</span>',
        '    <h2><i class="fas fa-shopping-cart"></i> إتمام الطلب</h2>',
        '    <div class="order-summary">',
        '      <p>📦 المنتج: <strong id="modalProductName"></strong></p>',
        '      <p>⏳ المدة / السعر: <strong id="modalProductDuration"></strong></p>',
        '      <p id="modalMethodPriceRow" style="display:none;">💵 السعر بطريقة الدفع المختارة: <strong id="modalMethodPrice"></strong></p>',
        '    </div>',
        '    <div id="checkoutOrderDone" class="order-summary mz-order-done" style="display:none;">',
        '      <p class="mz-order-done-title">✅ تم تسجيل طلبك</p>',
        '      <p>🧾 رقم الطلب: <strong id="checkoutOrderRef" dir="ltr"></strong></p>',
        '      <p class="mz-order-done-hint">أرسل الرسالة عبر الواتساب، وإن لم يُفتح فاضغط الزر أدناه. ويمكنك متابعة حالته من زر السلة 🛒 أسفل الشاشة.</p>',
        '      <div class="mz-order-done-actions">',
        '        <button type="button" class="confirm-btn" id="checkoutReopenWa"><i class="fab fa-whatsapp"></i> افتح واتساب</button>',
        '        <button type="button" class="confirm-btn mz-copy-btn" id="checkoutCopyMsg"><i class="fas fa-copy"></i> نسخ الرسالة</button>',
        '      </div>',
        '    </div>',
        '    <div id="checkoutUnconfirmed" class="order-summary mz-order-unconfirmed" style="display:none;">',
        '      <p class="mz-order-done-title">⚠️ تعذّر تأكيد رقم الطلب</p>',
        '      <p class="mz-order-done-hint">الإنترنت ضعيف أو تأخر السيرفر. اضغط «تأكيد» مرة أخرى بعد قليل (لن يتكرر طلبك)، أو أكمل عبر واتساب مباشرة.</p>',
        '      <div class="mz-order-done-actions">',
        '        <button type="button" class="confirm-btn" id="checkoutUnconfirmedWa"><i class="fab fa-whatsapp"></i> أكمل عبر الواتساب</button>',
        '      </div>',
        '    </div>',
        '    <div id="loggedInUserInfo" class="order-summary" style="display:none;">',
        '      <p>👤 الاسم: <strong id="checkoutUserName"></strong></p>',
        '      <p>📱 الهاتف: <strong id="checkoutUserPhone"></strong></p>',
        '    </div>',
        '    <div class="input-group">',
        '      <label>💰 اختر طريقة الدفع:</label>',
        '      <div class="custom-select-wrapper" id="paymentMethodWrapper"></div>',
        '      <input type="hidden" id="paymentMethod" value="تحويل رصيد / كروت">',
        '    </div>',
        '    <button class="confirm-btn" id="confirmOrderBtn">',
        '      <i class="fab fa-whatsapp"></i> تأكيد والانتقال إلى واتساب',
        '    </button>',
        '  </div>',
        '</div>'
    ].join('\n');

    // === 2. نافذة تسجيل الدخول / حساب جديد (Auth Modal) ===
    var authHTML = [
        '<div id="loginModal" class="modal">',
        '  <div class="modal-content">',
        '    <span class="close-btn" id="closeLoginBtn" tabindex="0" role="button" aria-label="إغلاق">&times;</span>',
        '    <div class="auth-tabs">',
        '      <button type="button" class="auth-tab-btn active" id="tabLoginBtn">',
        '        <i class="fas fa-sign-in-alt"></i> تسجيل الدخول',
        '      </button>',
        '      <button type="button" class="auth-tab-btn" id="tabRegisterBtn">',
        '        <i class="fas fa-user-plus"></i> حساب جديد',
        '      </button>',
        '    </div>',
        '    <div id="loginView" class="auth-view">',
        '      <h2><i class="fas fa-user-check"></i> تسجيل الدخول</h2>',
        '      <p class="modal-subtitle">أدخل رقم هاتفك ورقمك السري للدخول إلى حسابك</p>',
        '      <div class="input-group">',
        '        <label for="loginPhone">رقم الهاتف (ليبيانا / المدار):</label>',
        '        <input type="tel" id="loginPhone" placeholder="مثال: 0912345678" maxlength="10" dir="ltr" inputmode="numeric" autocomplete="tel">',
        '        <p id="loginPhoneError" class="error-msg"></p>',
        '      </div>',
        '      <div class="input-group">',
        '        <label for="loginPassword">الرقم السري (PIN / كلمة المرور):</label>',
        '        <div class="password-input-wrapper">',
        '          <input type="password" id="loginPassword" placeholder="أدخل كلمة المرور لحسابك" dir="ltr" style="text-align: center;">',
        '          <button type="button" class="toggle-password-btn" id="toggleLoginPass" title="إظهار/إخفاء الرقم السري">',
        '            <i class="fas fa-eye"></i>',
        '          </button>',
        '        </div>',
        '        <p id="loginPasswordError" class="error-msg"></p>',
        '      </div>',
        '      <p id="loginGeneralError" class="error-msg"></p>',
        '      <div id="loginLockoutBanner" style="display:none; margin: 12px 0;"></div>',
        '      <button class="confirm-btn" id="confirmLoginBtn">',
        '        <i class="fas fa-sign-in-alt"></i> دخول للحساب',
        '      </button>',
        '      <div style="text-align:center; margin-top:10px;">',
        '        <button type="button" class="auth-switch-link" id="forgotPinBtn" onclick="mzForgotPin()">نسيت الرقم السري؟</button>',
        '      </div>',
        '      <div class="auth-switch-prompt">',
        '        <span>عميل جديد لأول مرة؟</span>',
        '        <button type="button" class="auth-switch-link" id="switchToRegister">إنشاء حساب جديد</button>',
        '      </div>',
        '    </div>',
        '    <div id="registerView" class="auth-view" style="display:none;">',
        '      <h2><i class="fas fa-user-plus"></i> تسجيل حساب جديد</h2>',
        '      <p class="modal-subtitle">سجّل بياناتك وحدد رقمك السري لمرة واحدة لتتمكن من الشراء بسهولة</p>',
        '      <div class="form-row">',
        '        <div class="input-group">',
        '          <label for="regFirstName">الاسم الأول:</label>',
        '          <input type="text" id="regFirstName" placeholder="مثال: أحمد" maxlength="50" autocomplete="given-name">',
        '          <p id="regFirstNameError" class="error-msg"></p>',
        '        </div>',
        '        <div class="input-group">',
        '          <label for="regLastName">اللقب:</label>',
        '          <input type="text" id="regLastName" placeholder="مثال: محمد" maxlength="50" autocomplete="family-name">',
        '          <p id="regLastNameError" class="error-msg"></p>',
        '        </div>',
        '      </div>',
        '      <div class="form-row">',
        '        <div class="input-group age-picker">',
        '          <label for="regAgeBtn">العمر:</label>',
        '          <input type="hidden" id="regAge">',
        '          <button type="button" id="regAgeBtn" class="auth-select city-picker-btn" aria-haspopup="listbox"><span id="regAgeLabel">اختر عمرك</span><i class="fas fa-chevron-down"></i></button>',
        '          <p id="regAgeError" class="error-msg"></p>',
        '        </div>',
        '        <div class="input-group city-picker">',
        '          <label for="regCityBtn">المدينة:</label>',
        '          <input type="hidden" id="regCity">',
        '          <button type="button" id="regCityBtn" class="auth-select city-picker-btn" aria-haspopup="listbox"><span id="regCityLabel">اختر مدينتك</span><i class="fas fa-chevron-down"></i></button>',
        '          <p id="regCityError" class="error-msg"></p>',
        '        </div>',
        '      </div>',
        '      <div class="city-picker-panel" id="regAgePanel" role="listbox" aria-label="العمر" style="display:none; margin: -6px 0 14px;">',
        '        <div class="city-list age-list" id="regAgeList" style="grid-template-columns: repeat(4, 1fr); max-height: 200px;"></div>',
        '      </div>',
        '      <div class="city-picker-panel" id="regCityPanel" role="listbox" aria-label="مدن ليبيا">',
        '        <input type="text" id="regCitySearch" class="city-search" placeholder="🔍 ابحث عن مدينتك..." autocomplete="off">',
        '        <div class="city-list" id="regCityList"></div>',
        '      </div>',
        '      <div class="input-group" id="regCityOtherWrap" style="display:none;">',
        '        <label for="regCityOther">اكتب اسم مدينتك:</label>',
        '        <input type="text" id="regCityOther" placeholder="اسم المدينة" maxlength="40">',
        '      </div>',
        '      <div class="input-group">',
        '        <label for="regPhone">رقم الهاتف (ليبيانا / المدار):</label>',
        '        <input type="tel" id="regPhone" placeholder="مثال: 0912345678" maxlength="10" dir="ltr" inputmode="numeric" autocomplete="tel">',
        '        <small class="note-text">⚠️ تأكد أن الرقم مرتبط بواتساب لسهولة التواصل</small>',
        '        <p id="regPhoneError" class="error-msg"></p>',
        '      </div>',
        '      <div class="input-group">',
        '        <label for="regPassword">كلمة المرور:</label>',
        '        <div class="password-input-wrapper">',
        '          <input type="password" id="regPassword" placeholder="اكتب كلمة المرور هنا" dir="ltr" style="text-align: center;">',
        '          <button type="button" class="toggle-password-btn" id="toggleRegPass" title="إظهار/إخفاء الرقم السري">',
        '            <i class="fas fa-eye"></i>',
        '          </button>',
        '        </div>',
        '        <p id="regPasswordError" class="error-msg"></p>',
        '      </div>',
        '      <div class="input-group">',
        '        <label for="regPasswordConfirm">تأكيد كلمة المرور:</label>',
        '        <div class="password-input-wrapper">',
        '          <input type="password" id="regPasswordConfirm" placeholder="أعد كتابة كلمة المرور هنا" dir="ltr" style="text-align: center;">',
        '          <button type="button" class="toggle-password-btn" id="toggleRegPassConfirm" title="إظهار/إخفاء الرقم السري">',
        '            <i class="fas fa-eye"></i>',
        '          </button>',
        '        </div>',
        '        <p id="regPasswordConfirmError" class="error-msg"></p>',
        '      </div>',
        '      <p id="regGeneralError" class="error-msg"></p>',
        '      <button class="confirm-btn" id="confirmRegBtn">',
        '        <i class="fas fa-check-circle"></i> تسجيل الحساب',
        '      </button>',
        '      <div class="auth-switch-prompt">',
        '        <span>لديك حساب بالفعل؟</span>',
        '        <button type="button" class="auth-switch-link" id="switchToLogin">تسجيل الدخول</button>',
        '      </div>',
        '    </div>',
        '  </div>',
        '</div>'
    ].join('\n');

    // === 3. نافذة إدارة الحساب وتغيير كلمة المرور وتأكيد الخروج (Account & Security Modal) ===
    var logoutHTML = [
        '<div id="logoutModal" class="modal">',
        '  <div class="modal-content logout-modal-content">',
        '    <!-- 1. واجهة إدارة الحساب الرئيسية -->',
        '    <div id="accountMainView" class="account-view">',
        '      <span class="close-btn" id="closeLogoutBtn" tabindex="0" role="button" aria-label="إغلاق">&times;</span>',
        '      <div class="account-avatar-box">',
        '        <i class="fas fa-user-shield"></i>',
        '      </div>',
        '      <h2>إدارة الحساب</h2>',
        '      <p class="account-welcome-msg">مرحباً <strong id="logoutUserName" class="accent-green"></strong> 👋</p>',
        '      <div class="account-phone-pill" id="accountUserPhoneWrap" style="display:none;">',
        '        <i class="fas fa-phone-alt"></i> <span id="accountUserPhone"></span>',
        '      </div>',
        '      <div class="account-options-list">',
        '        <button type="button" class="account-btn change-pass-btn" id="openChangePassBtn">',
        '          <div class="account-btn-content">',
        '            <div class="btn-icon"><i class="fas fa-key"></i></div>',
        '            <div class="account-btn-text">',
        '              <span class="btn-title">تغيير كلمة المرور</span>',
        '              <span class="btn-desc">تحديث الرقم السري لحسابك</span>',
        '            </div>',
        '          </div>',
        '          <i class="fas fa-chevron-left arrow-icon"></i>',
        '        </button>',
        // «سلتي» أُزيل من نافذة الحساب (طلب المالك 2026-12-25): السلة تُفتح من زرها العائم أسفل الشاشة فقط
        '        <button type="button" class="account-btn logout-btn" id="logoutConfirmBtn">',
        '          <div class="account-btn-content">',
        '            <div class="btn-icon"><i class="fas fa-sign-out-alt"></i></div>',
        '            <div class="account-btn-text">',
        '              <span class="btn-title">تسجيل الخروج</span>',
        '              <span class="btn-desc">الخروج من الحساب الحالي</span>',
        '            </div>',
        '          </div>',
        '          <i class="fas fa-chevron-left arrow-icon"></i>',
        '        </button>',
        '      </div>',
        '    </div>',
        '    <!-- طلباتي: طلبات الزبون من الموقع (myOrders من السيرفر) -->',
        '    <div id="accountOrdersView" class="account-view" style="display:none;">',
        '      <span class="close-btn" id="closeOrdersBtn" tabindex="0" role="button" aria-label="إغلاق">&times;</span>',
        '      <div class="account-orders-icon-box">',
        '        <i class="fas fa-shopping-cart"></i>',
        '      </div>',
        '      <h2>سلتي</h2>',
        '      <p class="modal-subtitle">طلباتك من الموقع برقمها وحالتها</p>',
        '      <div id="myOrdersList" class="my-orders-list" aria-live="polite"></div>',
        '      <p id="myOrdersFoot" class="my-orders-foot" style="display:none">الطلب الذي لا يُدفع خلال 5 دقائق يُحذف تلقائياً. دفعت ولم تجد طلبك هنا؟ <a id="myOrdersFootWa" href="#">تواصل معنا عبر الواتساب</a></p>',
        '    </div>',
        '    <!-- 2. واجهة نموذج تغيير كلمة المرور -->',
        '    <div id="accountChangePassView" class="account-view" style="display:none;">',
        '      <button type="button" class="account-back-btn" id="backToAccountMainBtn" title="رجوع للخيارات">',
        '        <i class="fas fa-arrow-right"></i>',
        '      </button>',
        '      <span class="close-btn" id="closeChangePassBtn" tabindex="0" role="button" aria-label="إغلاق">&times;</span>',
        '      <div class="account-key-icon-box">',
        '        <i class="fas fa-lock"></i>',
        '      </div>',
        '      <h2>تغيير كلمة المرور</h2>',
        '      <p class="modal-subtitle">أدخل كلمة المرور الحالية والجديدة لتحديث بياناتك</p>',
        '      <div class="input-group">',
        '        <label for="currentPasswordInput">كلمة المرور الحالية:</label>',
        '        <div class="password-input-wrapper">',
        '          <input type="password" id="currentPasswordInput" placeholder="أدخل كلمة المرور الحالية" dir="ltr" style="text-align: center;">',
        '          <button type="button" class="toggle-password-btn" id="toggleCurrentPass" title="إظهار/إخفاء الرقم السري">',
        '            <i class="fas fa-eye"></i>',
        '          </button>',
        '        </div>',
        '        <p id="currentPassError" class="error-msg"></p>',
        '      </div>',
        '      <div class="input-group">',
        '        <label for="newPasswordInput">كلمة المرور الجديدة:</label>',
        '        <div class="password-input-wrapper">',
        '          <input type="password" id="newPasswordInput" placeholder="كلمة المرور الجديدة (6 خانات فأكثر)" dir="ltr" style="text-align: center;">',
        '          <button type="button" class="toggle-password-btn" id="toggleNewPass" title="إظهار/إخفاء الرقم السري">',
        '            <i class="fas fa-eye"></i>',
        '          </button>',
        '        </div>',
        '        <p id="newPassError" class="error-msg"></p>',
        '      </div>',
        '      <div class="input-group">',
        '        <label for="confirmNewPasswordInput">تأكيد كلمة المرور الجديدة:</label>',
        '        <div class="password-input-wrapper">',
        '          <input type="password" id="confirmNewPasswordInput" placeholder="أعد إدخال كلمة المرور الجديدة" dir="ltr" style="text-align: center;">',
        '          <button type="button" class="toggle-password-btn" id="toggleConfirmNewPass" title="إظهار/إخفاء الرقم السري">',
        '            <i class="fas fa-eye"></i>',
        '          </button>',
        '        </div>',
        '        <p id="confirmNewPassError" class="error-msg"></p>',
        '      </div>',
        '      <p id="changePassGeneralError" class="error-msg"></p>',
        '      <div class="change-pass-actions-row">',
        '        <button type="button" class="confirm-btn" id="saveNewPasswordBtn">',
        '          <i class="fas fa-save"></i> حفظ كلمة المرور',
        '        </button>',
        '        <button type="button" class="logout-cancel-btn" id="cancelChangePassBtn">',
        '          <i class="fas fa-times"></i> إلغاء',
        '        </button>',
        '      </div>',
        '    </div>',
        '  </div>',
        '</div>'
    ].join('\n');

    // === 4. حاوية إشعارات Toast ===
    var toastHTML = '<div id="toastContainer" class="toast-container"></div>';

    // تجميع كل الأجزاء وتحويلها لعناصر DOM حقيقية عبر DOMParser
    var fullHTML = checkoutHTML + authHTML + logoutHTML + toastHTML;
    var doc = parser.parseFromString(fullHTML, 'text/html');

    // نقل كل عنصر من الـ parsed document إلى body الفعلي
    // نستخدم Array.from لتجنب مشاكل live NodeList
    var elements = Array.from(doc.body.children);
    elements.forEach(function (el) {
        document.body.appendChild(document.adoptNode(el));
    });

    // === ربط أحداث الإغلاق عبر addEventListener (بدلاً من onclick inline) ===
    document.getElementById('closeCheckoutBtn').addEventListener('click', closeModal);
    document.getElementById('closeLoginBtn').addEventListener('click', closeLoginModal);
    document.getElementById('closeLogoutBtn').addEventListener('click', closeLogoutModal);
    if (document.getElementById('closeChangePassBtn')) {
        document.getElementById('closeChangePassBtn').addEventListener('click', closeLogoutModal);
    }
    document.getElementById('logoutConfirmBtn').addEventListener('click', confirmLogout);
    var logoutCancelBtn = document.getElementById('logoutCancelBtn');
    if (logoutCancelBtn) {
        logoutCancelBtn.addEventListener('click', closeLogoutModal);
    }

    // ربط التنقل بين واجهات الحساب وتغيير كلمة السر
    if (document.getElementById('openChangePassBtn')) {
        document.getElementById('openChangePassBtn').addEventListener('click', function () {
            switchAccountView('changePass');
        });
    }
    if (document.getElementById('backToAccountMainBtn')) {
        document.getElementById('backToAccountMainBtn').addEventListener('click', function () {
            switchAccountView('main');
        });
    }
    if (document.getElementById('closeOrdersBtn')) {
        document.getElementById('closeOrdersBtn').addEventListener('click', closeLogoutModal);
    }
    if (document.getElementById('cancelChangePassBtn')) {
        document.getElementById('cancelChangePassBtn').addEventListener('click', function () {
            switchAccountView('main');
        });
    }
    if (document.getElementById('saveNewPasswordBtn')) {
        document.getElementById('saveNewPasswordBtn').addEventListener('click', handleChangePassword);
    }

    // أزرار إظهار وإخفاء كلمات المرور في نافذة تغيير كلمة المرور
    if (document.getElementById('toggleCurrentPass')) {
        document.getElementById('toggleCurrentPass').addEventListener('click', function () {
            togglePasswordVisibility('currentPasswordInput', this);
        });
    }
    if (document.getElementById('toggleNewPass')) {
        document.getElementById('toggleNewPass').addEventListener('click', function () {
            togglePasswordVisibility('newPasswordInput', this);
        });
    }
    if (document.getElementById('toggleConfirmNewPass')) {
        document.getElementById('toggleConfirmNewPass').addEventListener('click', function () {
            togglePasswordVisibility('confirmNewPasswordInput', this);
        });
    }

    // ربط ضغط زر Enter ومسح الأخطاء في حقول تغيير كلمة السر
    ['currentPasswordInput', 'newPasswordInput', 'confirmNewPasswordInput'].forEach(function (inputId) {
        var inputEl = document.getElementById(inputId);
        if (inputEl) {
            inputEl.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleChangePassword();
                }
            });
            inputEl.addEventListener('input', function () {
                var errEl = document.getElementById('changePassGeneralError');
                if (errEl) { errEl.innerText = ''; errEl.style.display = 'none'; }
                if (inputId === 'currentPasswordInput') {
                    var cErr = document.getElementById('currentPassError');
                    if (cErr) { cErr.innerText = ''; cErr.style.display = 'none'; }
                } else if (inputId === 'newPasswordInput') {
                    var nErr = document.getElementById('newPassError');
                    if (nErr) { nErr.innerText = ''; nErr.style.display = 'none'; }
                } else if (inputId === 'confirmNewPasswordInput') {
                    var cfErr = document.getElementById('confirmNewPassError');
                    if (cfErr) { cfErr.innerText = ''; cfErr.style.display = 'none'; }
                }
            });
        }
    });

    // ربط أزرار التبديل بين تسجيل الدخول وحساب جديد
    document.getElementById('tabLoginBtn').addEventListener('click', function () { switchAuthTab('login'); });
    document.getElementById('tabRegisterBtn').addEventListener('click', function () { switchAuthTab('register'); });
    document.getElementById('switchToRegister').addEventListener('click', function () { switchAuthTab('register'); });
    document.getElementById('switchToLogin').addEventListener('click', function () { switchAuthTab('login'); });
    setupRegistrationPickers();

    // ربط أزرار إظهار/إخفاء الرقم السري
    document.getElementById('toggleLoginPass').addEventListener('click', function () {
        togglePasswordVisibility('loginPassword', this);
    });
    document.getElementById('toggleRegPass').addEventListener('click', function () {
        togglePasswordVisibility('regPassword', this);
    });
    document.getElementById('toggleRegPassConfirm').addEventListener('click', function () {
        togglePasswordVisibility('regPasswordConfirm', this);
    });
}

// === تنفيذ الحقن فوراً عند تحميل السكربت ===
injectModals();

// =============================================
// دوال نافذة إدارة الحساب وتغيير كلمة المرور
// =============================================

function switchAccountView(view, focusId) {
    var mainView = document.getElementById('accountMainView');
    var changePassView = document.getElementById('accountChangePassView');
    var ordersView = document.getElementById('accountOrdersView');
    if (!mainView || !changePassView) return;

    clearChangePassErrorsAndInputs();
    if (ordersView) ordersView.style.display = 'none';
    if (view !== 'orders') mzMyOrdersSeq = (mzMyOrdersSeq | 0) + 1;   // رد قديم يوصل بعد ما سكّر الشاشة ما يكتبش فيها

    if (view === 'orders' && ordersView) {
        mainView.style.display = 'none';
        changePassView.style.display = 'none';
        ordersView.style.display = 'block';
        mzLoadMyOrders();
        // السلة تُفتح من زرها العائم مباشرة: التركيز على زر الإغلاق (لا قائمة حساب خلفها)
        var backBtn = document.getElementById('closeOrdersBtn');
        if (backBtn) {
            setTimeout(function () {
                var oldTv = document.querySelectorAll('.tv-focused');
                oldTv.forEach(function (el) { el.classList.remove('tv-focused'); });
                backBtn.focus();
                backBtn.classList.add('tv-focused');
            }, 50);
        }
    } else if (view === 'changePass') {
        mainView.style.display = 'none';
        changePassView.style.display = 'block';
        var currInput = document.getElementById('currentPasswordInput');
        if (currInput) {
            setTimeout(function () {
                var oldTv = document.querySelectorAll('.tv-focused');
                oldTv.forEach(function (el) { el.classList.remove('tv-focused'); });
                currInput.focus();
                currInput.classList.add('tv-focused');
            }, 50);
        }
    } else {
        changePassView.style.display = 'none';
        mainView.style.display = 'block';
        var passBtn = document.getElementById(focusId || 'openChangePassBtn');
        if (passBtn) {
            setTimeout(function () {
                var oldTv = document.querySelectorAll('.tv-focused');
                oldTv.forEach(function (el) { el.classList.remove('tv-focused'); });
                passBtn.focus();
                passBtn.classList.add('tv-focused');
            }, 50);
        }
    }
}

// =============================================
// «طلباتي»: طلبات الزبون من الموقع برقمها وحالتها (السيرفر myOrders يرجّع طلباته هو بس)
// =============================================
var mzMyOrdersSeq = 0;
var MZ_MY_ORDER_STATUS = {
    'new': { label: 'قيد المراجعة', icon: 'fa-hourglass-half', hint: 'وصلنا طلبك. إن لم تُكمل الدفع، فأكمله عبر الواتساب.' },
    'paid': { label: 'تم استلام الدفع', icon: 'fa-money-bill-wave', hint: 'استلمنا الدفع وجاري تجهيز طلبك.' },
    'done': { label: 'تم التسليم', icon: 'fa-check-circle', hint: 'اكتمل طلبك.' },
    'cancelled': { label: 'ملغي', icon: 'fa-times-circle', hint: 'هذا الطلب ملغى. إن كان هناك خطأ فتواصل معنا.' }
};
// الدفع اليدوي (paybox.js): حالة الدفع داخل الطلب «الجديد»
var MZ_MY_PAY_STATUS = {
    'await': { label: 'بانتظار الدفع', icon: 'fa-wallet', hint: '' },   // حسب الطريقة: mzMyOrderAwaitHint
    'wa': { label: 'الدفع عبر الواتساب', icon: 'fa-comment-dots', hint: 'اخترت إكمال الدفع في الواتساب، ورقم طلبك في رسالتك. ويمكنك الدفع من هنا أيضاً.' },
    'waiting': { label: 'بانتظار مندوب', icon: 'fa-user-clock', hint: 'لا يوجد مندوب متاح حالياً. سيصلك إشعار أول ما يتوفر مندوب لتكمل الدفع.' },
    'verifying': { label: 'قيد التحقق من الدفع', icon: 'fa-hourglass-half', hint: 'استلمنا إشعار دفعك، والمندوب يتحقق منه الآن.' },
    'rejected': { label: 'تعذّر تأكيد الدفع', icon: 'fa-exclamation-triangle', hint: 'افتح «ادفع الآن» لترى السبب وتعيد المحاولة.' },
    'expired': { label: 'انتهت مهلة الدفع', icon: 'fa-hourglass-end', hint: 'انتهت مهلة الدفع لهذا الطلب. اطلب من جديد، وإن كنت قد دفعت فتواصل معنا.' }
};
function mzMyOrderPayKey(o) {
    if (o.status !== 'new') return '';
    if (o.payState === 'verifying' || o.payState === 'rejected' || o.payState === 'expired') return o.payState;
    if (o.wa) return 'wa';
    if (o.waiting && !o.hasPayTo) return 'waiting';
    // payBy بلا أرقام بعد: طلب من صندوق الدفع أُغلق قبل أن تظهر أرقامه
    if (o.hasPayTo || o.payBy) return 'await';
    return '';
}
function mzMyOrderAwaitHint(o) {
    if (o.method === 'cards') return 'اضغط «ادفع الآن» لترى أرقام تحويل الرصيد، أو لترسل صورة الكروت.';
    var what = o.method === 'onepay' || o.method === 'lypay' ? 'رقم الحساب' : o.method === 'usdt' ? 'عنوان المحفظة' : 'رقم الدفع';
    return 'اضغط «ادفع الآن» لترى ' + what + ' وتُكمل الدفع.';
}

function mzMyOrdersEl(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
}

function mzMyOrderDate(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    var o = { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' };
    try {
        o.timeZone = 'Africa/Tripoli';
        return d.toLocaleString('ar-LY', o);
    } catch (e) {
        try { delete o.timeZone; return d.toLocaleString('ar-LY', o); } catch (e2) { return d.toLocaleString(); }
    }
}

function mzMyOrderPrice(o) {
    if (o.priceNum !== null && o.priceNum !== undefined) return o.priceNum + (o.currency === 'USD' ? ' $' : ' د.ل');
    return o.priceText ? o.priceText + ' (يُؤكَّد السعر معك)' : '';
}

function mzMyOrdersMessage(listEl, text, icon, retry) {
    listEl.textContent = '';
    var box = mzMyOrdersEl('div', 'my-orders-empty');
    var i = mzMyOrdersEl('i', 'fas ' + icon);
    box.appendChild(i);
    box.appendChild(mzMyOrdersEl('p', '', text));
    if (retry) {
        var b = mzMyOrdersEl('button', 'my-order-btn', 'أعد المحاولة');
        b.type = 'button';
        b.addEventListener('click', mzLoadMyOrders);
        box.appendChild(b);
    }
    listEl.appendChild(box);
}

function mzMyOrdersNone(listEl) {
    mzMyOrdersMessage(listEl, 'لا توجد لديك طلبات بعد. عندما تطلب من الموقع، يظهر طلبك هنا برقمه وحالته.', 'fa-box-open', false);
}

// مهلة الدفع 5 دقائق (طلب المالك 2026-12-25): عدّاد على بطاقة الطلب، وعند الصفر تختفي (السيرفر يحذفه خلال دقيقة).
// مهلة أطول من 5 دقائق (ينتظر مندوباً، أو اختار الواتساب) بلا عدّاد.
var MZ_PAY_MS = 5 * 60 * 1000;
var mzMyOrdersTick = null;
function mzPayLeft(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}
/** rows: [{ card, out, end }] — end بساعة الجهاز */
function mzMyOrdersTimers(listEl, rows) {
    if (mzMyOrdersTick) { clearInterval(mzMyOrdersTick); mzMyOrdersTick = null; }
    if (!rows.length) return;
    var step = function () {
        // أُغلقت السلة: يتوقف العدّاد، ويُبنى من جديد عند فتحها
        if (!listEl.offsetParent) { clearInterval(mzMyOrdersTick); mzMyOrdersTick = null; return; }
        var gone = false;
        rows = rows.filter(function (r) {
            var left = r.end - Date.now();
            if (left > 0) { r.out.textContent = mzPayLeft(left); return true; }
            if (r.card.parentNode) r.card.parentNode.removeChild(r.card);
            gone = true;
            return false;
        });
        if (gone) {
            if (!listEl.querySelector('.my-order-card')) mzMyOrdersNone(listEl);
            mzCartPaint();
        }
        if (!rows.length) { clearInterval(mzMyOrdersTick); mzMyOrdersTick = null; }
    };
    mzMyOrdersTick = setInterval(step, 1000);
    step();
}

function mzRenderMyOrders(listEl, orders, skew) {
    listEl.textContent = '';
    if (!orders.length) {
        mzMyOrdersTimers(listEl, []);
        mzMyOrdersNone(listEl);
        return;
    }
    var timed = [];
    var canWa = typeof mzCustomerWaLink === 'function';
    orders.forEach(function (o) {
        var payKey = mzMyOrderPayKey(o);
        var st = (payKey && MZ_MY_PAY_STATUS[payKey]) || MZ_MY_ORDER_STATUS[o.status] || MZ_MY_ORDER_STATUS['new'];
        var card = mzMyOrdersEl('div', 'my-order-card st-' + (MZ_MY_ORDER_STATUS[o.status] ? o.status : 'new') + (payKey ? ' pay-' + payKey : ''));

        var top = mzMyOrdersEl('div', 'my-order-top');
        var badge = mzMyOrdersEl('span', 'my-order-status');
        badge.appendChild(mzMyOrdersEl('i', 'fas ' + st.icon));
        badge.appendChild(document.createTextNode(' ' + st.label));
        top.appendChild(badge);
        var ref = mzMyOrdersEl('span', 'my-order-ref', o.ref);
        ref.setAttribute('dir', 'ltr');
        top.appendChild(ref);
        card.appendChild(top);

        card.appendChild(mzMyOrdersEl('div', 'my-order-product', o.productName || '—'));
        var oDur = typeof window.mzDur === 'function' ? window.mzDur(o.duration) : o.duration;
        if (oDur && o.bonusMonths > 0 && typeof window.mzMonthsText === 'function') oDur += ' + 🎁 ' + window.mzMonthsText(o.bonusMonths) + ' مجانًا';
        var meta = [oDur, mzMyOrderPrice(o), o.methodLabel].filter(function (x) { return !!x; }).join(' · ');
        if (meta) card.appendChild(mzMyOrdersEl('div', 'my-order-meta', meta));
        var date = mzMyOrderDate(o.createdAt);
        if (date) card.appendChild(mzMyOrdersEl('div', 'my-order-date', 'تاريخ الطلب: ' + date));
        card.appendChild(mzMyOrdersEl('div', 'my-order-hint', payKey === 'await' ? mzMyOrderAwaitHint(o) : st.hint));
        var end = o.payBy ? o.payBy - (skew || 0) : 0;
        if (payKey === 'await' && end && end - Date.now() <= MZ_PAY_MS + 5000) {
            var tm = mzMyOrdersEl('div', 'my-order-timer');
            tm.appendChild(mzMyOrdersEl('i', 'fas fa-stopwatch'));
            tm.appendChild(document.createTextNode(' يُحذف تلقائياً بعد '));
            var tv = mzMyOrdersEl('strong', '', mzPayLeft(end - Date.now()));
            tv.setAttribute('dir', 'ltr');
            tm.appendChild(tv);
            tm.appendChild(document.createTextNode(' إن لم يُدفع'));
            card.appendChild(tm);
            timed.push({ card: card, out: tv, end: end });
        }

        var actions = mzMyOrdersEl('div', 'my-order-actions');
        // الدفع اليدوي: «ادفع الآن» / «حالة الدفع» يفتح صندوق الدفع لنفس الطلب
        var payBoxReady = !!(payKey && window.mzPayBox && typeof window.mzPayBox.open === 'function');
        if (payBoxReady && payKey !== 'expired') {
            var pb = mzMyOrdersEl('button', 'my-order-btn pay');
            pb.type = 'button';
            pb.appendChild(mzMyOrdersEl('i', 'fas ' + (payKey === 'verifying' ? 'fa-hourglass-half' : 'fa-wallet')));
            pb.appendChild(document.createTextNode(payKey === 'verifying' ? ' حالة الدفع' : ' ادفع الآن'));
            pb.addEventListener('click', (function (ref) {
                return function () { window.mzPayBox.open(ref, { onClose: mzLoadMyOrders }); };
            })(o.ref));
            actions.appendChild(pb);
        }
        if (canWa && o.status !== 'done') {
            var waText;
            // لم يدفع بعد: «الدفع عبر الواتساب» كما في صندوق الدفع
            var waPay = payBoxReady && (payKey === 'await' || payKey === 'wa');
            if (waPay) {
                waText = 'السلام عليكم ورحمة الله وبركاته،\n' +
                    'أريد إتمام دفع طلبي عبر الواتساب:\n' +
                    '● رقم الطلب: ' + o.ref + '\n' +
                    '● المنتج: ' + (o.productName || '') + (oDur ? ' — ' + oDur : '') + '\n' +
                    '● المبلغ: ' + mzMyOrderPrice(o);
            } else if (o.status === 'new' && !payKey && typeof mzOrderMessage === 'function' && o.customer) {
                waText = mzOrderMessage(o);
            } else if (o.status === 'cancelled') {
                waText = 'السلام عليكم ورحمة الله وبركاته،\n' +
                    'لدي سؤال عن طلبي الذي أُلغي:\n' +
                    '● رقم الطلب: ' + o.ref + '\n' +
                    '● المنتج: ' + (o.productName || '');
            } else {
                waText = 'السلام عليكم ورحمة الله وبركاته،\n' +
                    'أريد متابعة طلبي:\n' +
                    '● رقم الطلب: ' + o.ref + '\n' +
                    '● المنتج: ' + (o.productName || '') + (oDur ? ' — ' + oDur : '');
            }
            var wa = mzMyOrdersEl('button', 'my-order-btn wa');
            wa.type = 'button';
            wa.appendChild(mzMyOrdersEl('i', 'fab fa-whatsapp'));
            wa.appendChild(document.createTextNode(waPay ? ' الدفع عبر الواتساب' : o.status === 'new' && !payKey ? ' أكمل عبر الواتساب' : ' تواصل عبر الواتساب'));
            wa.addEventListener('click', function () {
                var go = function () { window.location.href = mzCustomerWaLink(waText); };
                if (!waPay || !o.payBy || typeof window.mzPayBox.holdForWa !== 'function') return go();
                // يبقى الطلب يوماً بدل 5 دقائق ليجده المندوب برقمه، ثم تتحدث البطاقة بحالتها الجديدة
                wa.disabled = true;
                window.mzPayBox.holdForWa(o.ref, function () { go(); mzLoadMyOrders(); });
            });
            actions.appendChild(wa);
        }
        // حذف: طلب لم يُدفع يُلغى ويختفي؛ طلب تم أو ملغى يختفي فقط؛ «قيد التحقق» يُحذف بعد أن يقرّ العميل بأنه
        // لم يدفع (طلب المالك 2026-12-25: من يجرّب الموقع بلا نية شراء). ما تأكد دفعه: لا (السيرفر يرفض أيضاً)
        var canRemove = o.status === 'done' || o.status === 'cancelled' || (o.status === 'new' && o.payState !== 'confirmed');
        if (canRemove) actions.appendChild(mzMyOrderRemoveBtn(o, card));
        card.appendChild(actions);

        listEl.appendChild(card);
    });
    mzMyOrdersTimers(listEl, timed);
}

// زر «حذف الطلب» بتأكيد داخل البطاقة نفسها (يعمل على الشاشات والمتصفحات القديمة بلا نوافذ منبثقة)
function mzMyOrderRemoveBtn(o, card) {
    var paidOrDone = o.status === 'done' || o.status === 'cancelled';
    var checking = o.status === 'new' && o.payState === 'verifying';
    var b = mzMyOrdersEl('button', 'my-order-btn remove');
    b.type = 'button';
    b.appendChild(mzMyOrdersEl('i', 'fas fa-trash-alt'));
    b.appendChild(document.createTextNode(paidOrDone ? ' إزالة من السلة' : ' حذف الطلب'));
    b.addEventListener('click', function () {
        if (card.querySelector('.my-order-confirm')) return;
        var box = mzMyOrdersEl('div', 'my-order-confirm');
        box.appendChild(mzMyOrdersEl('span', '', paidOrDone ? 'إزالة هذا الطلب من سلتك؟'
            : checking ? 'هل دفعت قيمة هذا الطلب؟ إن كنت قد دفعت فعلاً فلا تحذفه، فالمندوب يتحقق من دفعك الآن. وإن كنت تجرّب الموقع فقط ولم تدفع شيئاً، فاحذفه.'
            : 'حذف هذا الطلب وإلغاؤه؟ إن كنت قد دفعت فلا تحذفه، بل اضغط «ادفع الآن» وأكمل خطوات الدفع.'));
        var yes = mzMyOrdersEl('button', 'my-order-btn remove', paidOrDone ? 'نعم، أزله' : checking ? 'لم أدفع، احذف الطلب' : 'نعم، احذفه');
        yes.type = 'button';
        var no = mzMyOrdersEl('button', 'my-order-btn', 'تراجع');
        no.type = 'button';
        no.addEventListener('click', function () { box.parentNode.removeChild(box); b.focus(); });
        yes.addEventListener('click', function () {
            if (typeof functions === 'undefined' || !functions) return;
            yes.disabled = no.disabled = true;
            var req = { ref: o.ref };
            if (checking) req.notPaid = true;
            functions.httpsCallable('orderRemove', { timeout: 15000 })(req).then(function () {
                if (typeof showToast === 'function') showToast(paidOrDone ? 'أُزيل الطلب من سلتك' : 'حُذف الطلب ' + o.ref, 'success');
                mzLoadMyOrders();
            }).catch(function (err) {
                yes.disabled = no.disabled = false;
                var m = String((err && err.message) || '');
                var c = String((err && err.code) || '').replace('functions/', '');
                // حُذف قبل ضغطته بلحظة (انتهت مهلته): النتيجة نفسها
                if (m === 'no-order') { mzLoadMyOrders(); return; }
                var t = m === 'verifying' ? 'دفعك لهذا الطلب قيد التحقق، فلا يمكن حذفه الآن. تواصل معنا عبر الواتساب.'
                    : m === 'paid' ? 'هذا الطلب مدفوع، فلا يمكن حذفه. تواصل معنا عبر الواتساب.'
                    : c === 'not-found' ? 'الحذف غير متاح بعد. أعد المحاولة لاحقاً.'
                    : 'تعذّر الحذف. تأكد من اتصال الإنترنت وأعد المحاولة.';
                if (typeof showToast === 'function') showToast(t, 'error', 6000);
                // تغيّرت حالة الطلب وهو مفتوح أمامه (أكّد المندوب الدفع مثلاً): نعرض الحالة الجديدة
                if (m === 'verifying' || m === 'paid') mzLoadMyOrders();
            });
        });
        var row = mzMyOrdersEl('div', 'my-order-confirm-actions');
        row.appendChild(yes);
        row.appendChild(no);
        box.appendChild(row);
        card.appendChild(box);
        no.focus();
    });
    return b;
}

// =============================================
// زر السلة 🛒 العائم أسفل الشاشة: يفتح «سلتي»، وعليه عدد الطلبات التي تنتظر الدفع
// =============================================
// العدد يُحفظ محلياً ويتحدث من myOrders كل ما انفتحت السلة، أو كل 10 دقائق على الأكثر.
var MZ_CART_TTL = 10 * 60 * 1000;
function mzCartKey() {
    var u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    return u && u.uid ? 'mz_cart_' + u.uid : '';
}
function mzCartNeedsPay(o) {
    if (o.status !== 'new') return false;
    return o.payState !== 'verifying' && o.payState !== 'confirmed' && o.payState !== 'expired';
}
/** يحفظ العدد: n بلا مهلة، وends نهاية مهلة كل طلب آخر (بساعة الجهاز) فينقص العدد وحده حين تنتهي */
function mzCartSave(orders, skew) {
    var k = mzCartKey();
    var wait = orders.filter(mzCartNeedsPay);
    var ends = wait.filter(function (o) { return !!o.payBy; }).map(function (o) { return o.payBy - (skew || 0); });
    if (k) try { localStorage.setItem(k, JSON.stringify({ n: wait.length - ends.length, ends: ends, at: Date.now() })); } catch (e) { }
    mzCartPaint();
}
var mzCartPaintTimer = null;
function mzCartPaint() {
    var b = document.getElementById('mzCartBtn');
    if (!b) return;
    var n = 0, next = 0;
    try {
        var c = JSON.parse(localStorage.getItem(mzCartKey()) || 'null');
        var live = ((c && c.ends) || []).filter(function (t) { return t > Date.now(); });
        n = ((c && c.n) || 0) + live.length;
        if (live.length) next = Math.min.apply(null, live) - Date.now();
    } catch (e) { }
    if (mzCartPaintTimer) { clearTimeout(mzCartPaintTimer); mzCartPaintTimer = null; }
    if (next > 0 && next < 3600000) mzCartPaintTimer = setTimeout(mzCartPaint, next + 500);
    var badge = b.querySelector('.mz-cart-badge');
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.style.display = n > 0 ? '' : 'none';
    b.classList.toggle('has-items', n > 0);
    b.title = n > 0 ? 'سلتي — ' + n + ' بانتظار الدفع' : 'سلتي';
    b.setAttribute('aria-label', b.title);
}
/** فرق ساعة السيرفر عن ساعة الجهاز (مهلة الدفع بساعة السيرفر). سيرفر أقدم لا يرسلها: 0 */
function mzOrdersSkew(res) { return res && res.data && res.data.now ? res.data.now - Date.now() : 0; }
function mzCartRefresh(force) {
    var k = mzCartKey();
    if (!k || typeof functions === 'undefined' || !functions || typeof auth === 'undefined' || !auth || !auth.currentUser) return;
    if (!force) {
        try { var c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && Date.now() - c.at < MZ_CART_TTL) return; } catch (e) { }
    }
    functions.httpsCallable('myOrders', { timeout: 15000 })({}).then(function (res) {
        if (mzCartKey() !== k) return;
        var orders = (res && res.data && Array.isArray(res.data.orders)) ? res.data.orders : [];
        mzCartSave(orders, mzOrdersSkew(res));
    }).catch(function () { });
}
function mzOpenCart() {
    if (typeof isUserLoggedIn === 'function' && !isUserLoggedIn()) {
        if (typeof showToast === 'function') showToast('سجّل الدخول لترى سلتك وطلباتك.', 'info');
        if (typeof openLoginModal === 'function') openLoginModal();
        return;
    }
    openLogoutModal();
    switchAccountView('orders');
}
window.mzOpenCart = mzOpenCart;
window.mzCartRefresh = mzCartRefresh;
/** زر السلة العائم: أسفل اليسار مقابل جرس الإشعارات (أسفل اليمين) في الصف نفسه.
 *  للعملاء المسجّلين فقط؛ المدير والمناديب لا يحتاجونه (طلب المالك 2026-12-25). */
function mzCartSync() {
    var b = document.getElementById('mzCartBtn');
    var u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    var loggedIn = typeof isUserLoggedIn === 'function' ? isUserLoggedIn() : !!u;
    var team = !!u && (u.uid === ADMIN_UID || u.role === 'admin' || u.role === 'staff');
    if (!loggedIn || !u || team) { if (b) b.style.display = 'none'; return; }
    if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.id = 'mzCartBtn';
        b.className = 'mz-cart-fab';
        b.innerHTML = '<i class="fas fa-shopping-cart"></i><span class="mz-cart-badge" style="display:none"></span>';
        b.addEventListener('click', mzOpenCart);
        document.body.appendChild(b);
    }
    b.style.display = '';
    mzCartPaint();
    mzCartRefresh(false);
}

/** سطر المهلة أسفل السلة: يظهر حين يكون صندوق الدفع مفعّلاً والسيرفر يطبّق المهلة */
function mzMyOrdersFoot(serverHasLimit) {
    var foot = document.getElementById('myOrdersFoot');
    if (!foot) return;
    if (!serverHasLimit || typeof mzOrdersState !== 'function') { foot.style.display = 'none'; return; }
    mzOrdersState().then(function () { foot.style.display = mzOrdersFlagCache.payBox ? '' : 'none'; });
    var a = document.getElementById('myOrdersFootWa');
    if (a && typeof mzCustomerWaLink === 'function') {
        a.href = mzCustomerWaLink('السلام عليكم ورحمة الله وبركاته،\nدفعتُ قيمة طلب من الموقع ولم أجده في سلتي.');
        a.onclick = function (e) { e.preventDefault(); window.location.href = a.href; };
    }
}

function mzLoadMyOrders() {
    var listEl = document.getElementById('myOrdersList');
    if (!listEl) return;
    var seq = mzMyOrdersSeq = (mzMyOrdersSeq | 0) + 1;
    var still = function () {
        var v = document.getElementById('accountOrdersView');
        return seq === mzMyOrdersSeq && !!v && v.style.display !== 'none';
    };
    if (typeof auth === 'undefined' || !auth || !auth.currentUser) {
        mzMyOrdersMessage(listEl, 'سجّل الدخول إلى حسابك لترى طلباتك.', 'fa-user-lock', false);
        return;
    }
    if (typeof functions === 'undefined' || !functions || typeof functions.httpsCallable !== 'function') {
        mzMyOrdersMessage(listEl, 'تعذّر جلب طلباتك. حدّث الصفحة وأعد المحاولة.', 'fa-exclamation-triangle', false);
        return;
    }
    listEl.textContent = '';
    var loading = mzMyOrdersEl('div', 'my-orders-empty');
    loading.appendChild(mzMyOrdersEl('i', 'fas fa-spinner fa-spin'));
    loading.appendChild(mzMyOrdersEl('p', '', 'جاري تحميل طلباتك...'));
    listEl.appendChild(loading);
    var uidAtStart = auth.currentUser.uid;
    functions.httpsCallable('myOrders', { timeout: 15000 })({}).then(function (res) {
        if (!still()) return;
        // الحساب تبدّل أثناء الانتظار: ما نعرضوش طلبات الحساب القديم
        if (!auth.currentUser || auth.currentUser.uid !== uidAtStart) { mzLoadMyOrders(); return; }
        var orders = (res && res.data && Array.isArray(res.data.orders)) ? res.data.orders : [];
        mzRenderMyOrders(listEl, orders, mzOrdersSkew(res));
        mzCartSave(orders, mzOrdersSkew(res));
        mzMyOrdersFoot(!!(res && res.data && res.data.now));
    }).catch(function (err) {
        if (!still()) return;
        var code = String((err && err.code) || '').replace('functions/', '');
        if (code === 'unauthenticated') {
            mzMyOrdersMessage(listEl, 'انتهت جلستك. سجّل الدخول إلى حسابك مرة أخرى.', 'fa-user-lock', false);
        } else if (code === 'not-found') {
            mzMyOrdersMessage(listEl, 'صفحة الطلبات غير جاهزة بعد. أعد المحاولة بعد قليل.', 'fa-tools', true);
        } else {
            mzMyOrdersMessage(listEl, 'تعذّر جلب طلباتك. تأكد من اتصال الإنترنت وأعد المحاولة.', 'fa-wifi', true);
        }
    });
}

function clearChangePassErrorsAndInputs() {
    ['currentPasswordInput', 'newPasswordInput', 'confirmNewPasswordInput'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) {
            el.value = '';
            if (el.type === 'text') el.type = 'password';
        }
    });
    // إعادة تعيين أيقونات إظهار/إخفاء كلمة المرور إلى العين العادية
    ['toggleCurrentPass', 'toggleNewPass', 'toggleConfirmNewPass'].forEach(function (btnId) {
        var btn = document.getElementById(btnId);
        if (btn) {
            var icon = btn.querySelector('i');
            if (icon) {
                icon.classList.remove('fa-eye-slash');
                icon.classList.add('fa-eye');
            }
        }
    });
    ['currentPassError', 'newPassError', 'confirmNewPassError', 'changePassGeneralError'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) {
            el.innerText = '';
            el.style.display = 'none';
        }
    });
}

function openLogoutModal() {
    // currentAuthUser يأتي من firebase-config.js عبر مستمع onAuthStateChanged
    var user = getCurrentUser();
    var nameEl = document.getElementById('logoutUserName');
    if (nameEl && user) {
        nameEl.innerText = window.mzDisplayName ? window.mzDisplayName(user, 'المستخدم') : (user.firstName ? (user.firstName + ' ' + (user.lastName || '')).trim() : (user.name || 'المستخدم'));
    }
    var phoneEl = document.getElementById('accountUserPhone');
    var phoneWrap = document.getElementById('accountUserPhoneWrap');
    if (phoneEl && phoneWrap && user && user.phone) {
        phoneEl.innerText = user.phone;
        phoneWrap.style.display = 'inline-flex';
    } else if (phoneWrap) {
        phoneWrap.style.display = 'none';
    }

    switchAccountView('main');

    var modal = document.getElementById('logoutModal');
    if (modal) {
        modal.style.display = 'flex';
        var openPassBtn = document.getElementById('openChangePassBtn');
        if (openPassBtn) {
            setTimeout(function () {
                var oldTv = document.querySelectorAll('.tv-focused');
                oldTv.forEach(function (el) { el.classList.remove('tv-focused'); });
                openPassBtn.focus();
                openPassBtn.classList.add('tv-focused');
            }, 50);
        }
    }
}

function closeLogoutModal() {
    var modal = document.getElementById('logoutModal');
    if (modal) modal.style.display = 'none';
    clearChangePassErrorsAndInputs();
}

async function confirmLogout() {
    let isConfirmed = true;
    if (typeof showConfirm === 'function') {
        isConfirmed = await showConfirm('هل أنت متأكد من تسجيل الخروج من حسابك؟');
    } else {
        isConfirmed = await showConfirm('هل أنت متأكد من تسجيل الخروج من حسابك؟');
    }

    if (!isConfirmed) return;

    // يجب جلب بيانات المستخدم قبل تفعيل علامة تسجيل الخروج
    const user = getCurrentUser();

    window.__almezo_explicit_logout = true;
    try {
        localStorage.removeItem('almezo_cached_user');
        sessionStorage.removeItem('almezo_cached_user');
        localStorage.removeItem('almezo_auth_version');
    } catch (e) { }

    // ننتظر وصول حركة الخروج (بحد أقصى ثانيتين ونصف) قبل إنهاء الجلسة: كانت تُرسل بعد الخروج
    // فيسجّلها السيرفر باسم "زائر غير مسجل" بدل صاحب الحساب
    var logoutLogged = null;
    if (typeof logActivity === 'function') {
        logoutLogged = logActivity({
            action: 'logout',
            category: 'auth',
            severity: 'info',
            title: 'تسجيل خروج من الحساب',
            details: { name: user ? (user.firstName || user.name || user.phone) : 'مستخدم' },
            userOverride: user // نمرر المستخدم صراحة لتسجيل حركته كصاحب الحساب وليس كزائر
        });
    }
    try {
        await Promise.race([Promise.resolve(logoutLogged).catch(function () { }), new Promise(function (r) { setTimeout(r, 2500); })]);
    } catch (e) { }
    // تسجيل الخروج عبر Firebase Auth (يُطلق onAuthStateChanged تلقائياً)
    logoutUser().then(function () {
        closeLogoutModal();
        showToast('رافقتك السلامة 👋، نراك قريباً', 'success', 4000);
    }).catch(function (err) {
        console.error('خطأ في تسجيل الخروج:', err);
    });
}

async function handleChangePassword() {
    var currentPassEl = document.getElementById('currentPasswordInput');
    var newPassEl = document.getElementById('newPasswordInput');
    var confirmPassEl = document.getElementById('confirmNewPasswordInput');

    var currErrEl = document.getElementById('currentPassError');
    var newErrEl = document.getElementById('newPassError');
    var confirmErrEl = document.getElementById('confirmNewPassError');
    var generalErrEl = document.getElementById('changePassGeneralError');

    // مسح رسائل الخطأ
    [currErrEl, newErrEl, confirmErrEl, generalErrEl].forEach(function (el) {
        if (el) { el.innerText = ''; el.style.display = 'none'; }
    });

    var currentPassword = currentPassEl ? currentPassEl.value.trim() : '';
    var newPassword = newPassEl ? newPassEl.value.trim() : '';
    var confirmPassword = confirmPassEl ? confirmPassEl.value.trim() : '';

    if (!currentPassword) {
        if (currErrEl) {
            currErrEl.innerText = '❌ الرجاء إدخال كلمة المرور الحالية';
            currErrEl.style.display = 'block';
        }
        if (currentPassEl) currentPassEl.focus();
        return;
    }

    var passResult = validatePassword(newPassword);
    if (!passResult.valid) {
        if (newErrEl) {
            newErrEl.innerText = passResult.error;
            newErrEl.style.display = 'block';
        }
        if (newPassEl) newPassEl.focus();
        return;
    }

    if (newPassword !== confirmPassword) {
        if (confirmErrEl) {
            confirmErrEl.innerText = '❌ كلمتا المرور غير متطابقتين';
            confirmErrEl.style.display = 'block';
        }
        if (confirmPassEl) confirmPassEl.focus();
        return;
    }

    if (currentPassword === newPassword) {
        if (newErrEl) {
            newErrEl.innerText = '⚠️ كلمة المرور الجديدة يجب أن تكون مختلفة عن الحالية';
            newErrEl.style.display = 'block';
        }
        if (newPassEl) newPassEl.focus();
        return;
    }

    var saveBtn = document.getElementById('saveNewPasswordBtn');
    var originalText = saveBtn ? saveBtn.innerHTML : '';
    if (saveBtn) {
        saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري الحفظ...';
        saveBtn.disabled = true;
    }

    try {
        await changeUserPassword(currentPassword, newPassword);
        if (typeof logActivity === 'function') {
            logActivity({
                action: 'password_changed',
                category: 'security',
                severity: 'warning',
                title: 'تغيير كلمة المرور للحساب',
                details: { message: 'تم تغيير كلمة المرور بنجاح من جهاز المستخدم' }
            });
        }
        closeLogoutModal();
        showToast('تم تغيير كلمة المرور بنجاح 🔒', 'success');
    } catch (error) {
        console.error('خطأ تغيير كلمة المرور:', error);
        var errorMsg = '❌ حدث خطأ أثناء تغيير كلمة المرور. يرجى المحاولة لاحقاً.';
        if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
            errorMsg = '❌ كلمة المرور الحالية غير صحيحة. يرجى التأكد وإعادة المحاولة.';
            if (currErrEl) {
                currErrEl.innerText = errorMsg;
                currErrEl.style.display = 'block';
                return;
            }
        } else if (error.code === 'auth/weak-password') {
            errorMsg = '❌ كلمة المرور الجديدة ضعيفة (6 خانات على الأقل).';
            if (newErrEl) {
                newErrEl.innerText = errorMsg;
                newErrEl.style.display = 'block';
                return;
            }
        } else if (error.code === 'auth/requires-recent-login') {
            errorMsg = '⚠️ انتهت صلاحية الجلسة، يرجى تسجيل الخروج والدخول مجدداً.';
        } else if (error.code === 'auth/too-many-requests') {
            errorMsg = '⚠️ تم تجاوز عدد المحاولات المسموح بها. يرجى المحاولة لاحقاً.';
        } else if (error.code === 'auth/network-request-failed') {
            errorMsg = '❌ تعذر الاتصال بالشبكة. يرجى التحقق من اتصال الإنترنت.';
        }

        if (generalErrEl) {
            generalErrEl.innerText = errorMsg;
            generalErrEl.style.display = 'block';
        } else {
            showToast(errorMsg, 'error');
        }
    } finally {
        if (saveBtn) {
            saveBtn.innerHTML = originalText;
            saveBtn.disabled = false;
        }
    }
}

// =============================================
// نظام الإشعارات المنبثقة (Toast Notifications)
// =============================================

/**
 * عرض إشعار منبثق في أسفل الشاشة
 * @param {string} message - نص الرسالة
 * @param {'success'|'error'|'info'} type - نوع الإشعار
 * @param {number} duration - مدة العرض بالمللي ثانية
 */
// =============================================
// Custom Confirm Modal
// =============================================
window.showConfirm = function (message, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'custom-confirm-overlay';

        const box = document.createElement('div');
        box.className = 'custom-confirm-box';

        const icon = document.createElement('i');
        icon.className = 'fas fa-exclamation-triangle confirm-icon';

        const msg = document.createElement('p');
        msg.className = 'confirm-message';
        msg.textContent = message;

        const btnContainer = document.createElement('div');
        btnContainer.className = 'confirm-buttons';

        const btnConfirm = document.createElement('button');
        btnConfirm.className = 'btn-confirm-yes';
        btnConfirm.innerHTML = '<i class="fas fa-check"></i> ';
        btnConfirm.appendChild(document.createTextNode(opts.okText || 'نعم، متأكد'));

        const btnCancel = document.createElement('button');
        btnCancel.className = 'btn-confirm-no';
        btnCancel.innerHTML = '<i class="fas fa-times"></i> ';
        btnCancel.appendChild(document.createTextNode(opts.cancelText || 'إلغاء'));

        btnContainer.appendChild(btnConfirm);
        btnContainer.appendChild(btnCancel);

        box.appendChild(icon);
        if (opts.title) {
            const titleEl = document.createElement('h3');
            titleEl.className = 'confirm-title';
            titleEl.textContent = opts.title;
            box.appendChild(titleEl);
        }
        box.appendChild(msg);
        box.appendChild(btnContainer);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        // Animations & initial TV focus
        requestAnimationFrame(() => {
            overlay.classList.add('visible');
            box.classList.add('visible');
            setTimeout(() => {
                var oldTv = document.querySelectorAll('.tv-focused');
                oldTv.forEach(function (el) { el.classList.remove('tv-focused'); });
                btnConfirm.focus();
                btnConfirm.classList.add('tv-focused');
            }, 50);
        });

        let closed = false;
        function close(result) {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKey, true);
            overlay.classList.remove('visible');
            box.classList.remove('visible');
            setTimeout(() => {
                if (document.body.contains(overlay)) {
                    document.body.removeChild(overlay);
                }
                resolve(result);
            }, 300);
        }

        // إغلاق بلا جواب = رفض، إلا سؤالاً زرُّه الثاني جواب آخر لا تراجع (مثل «لا، الرصيد صحيح»): يمرّر opts.dismiss
        const dismiss = () => close('dismiss' in opts ? opts.dismiss : false);
        overlay.mzBack = dismiss;   // زر الرجوع في التطبيق وEsc يصلان من app-bridge.js
        // Escape يلغي، وEnter يؤكّد ما لم يكن التركيز على زر الإلغاء
        function onKey(e) {
            if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); e.stopPropagation(); dismiss(); }
            else if ((e.key === 'Enter' || e.keyCode === 13) && document.activeElement !== btnCancel) {
                e.preventDefault(); e.stopPropagation(); close(true);
            }
        }
        document.addEventListener('keydown', onKey, true);

        btnConfirm.addEventListener('click', () => close(true));
        btnCancel.addEventListener('click', () => close(false));
        overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });
    });
};

// =============================================
// Custom Alert Modal (تصميم نافذة التنبيه الخاصة بنفس طابع وسحر الموقع)
// =============================================
window.showAlert = function (message, type, title) {
    return new Promise((resolve) => {
        // تحديد النوع تلقائياً إذا لم يُحدد بناءً على طبيعة الرسالة
        if (!type) {
            const str = String(message || '');
            if (str.includes('✅') || str.includes('بنجاح') || str.includes('تم ')) {
                type = 'success';
            } else if (str.includes('❌') || str.includes('خطأ') || str.includes('فشل') || str.includes('تعذر')) {
                type = 'error';
            } else if (str.includes('⚠️') || str.includes('تنبيه') || str.includes('يرجى') || str.includes('الرجاء') || str.includes('يجب')) {
                type = 'warning';
            } else {
                type = 'info';
            }
        }

        // تحديد العنوان الافتراضي حسب النوع
        if (!title) {
            title = type === 'success' ? 'عملية ناجحة' :
                type === 'error' ? 'تنبيه خطأ' :
                    type === 'warning' ? 'تنبيه هام' : 'معلومات';
        }

        // تحديد أيقونة التنبيه
        const iconClass = type === 'success' ? 'fas fa-circle-check alert-icon alert-icon-success' :
            type === 'error' ? 'fas fa-circle-xmark alert-icon alert-icon-error' :
                type === 'warning' ? 'fas fa-triangle-exclamation alert-icon alert-icon-warning' :
                    'fas fa-circle-info alert-icon alert-icon-info';

        const overlay = document.createElement('div');
        overlay.className = 'custom-alert-overlay';

        const box = document.createElement('div');
        box.className = `custom-alert-box alert-${type}`;

        const icon = document.createElement('i');
        icon.className = iconClass;

        const titleEl = document.createElement('h4');
        titleEl.className = 'alert-title';
        titleEl.textContent = title;

        const msg = document.createElement('p');
        msg.className = 'alert-message';
        msg.textContent = message;

        const btnContainer = document.createElement('div');
        btnContainer.className = 'alert-buttons';

        const btnOk = document.createElement('button');
        btnOk.type = 'button';
        btnOk.className = `btn-alert-ok btn-alert-${type}`;
        btnOk.innerHTML = '<i class="fas fa-check"></i> حسناً';

        btnContainer.appendChild(btnOk);
        box.appendChild(icon);
        box.appendChild(titleEl);
        box.appendChild(msg);
        box.appendChild(btnContainer);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        // تفعيل الظهور والتركيز على الزر
        requestAnimationFrame(() => {
            overlay.classList.add('visible');
            box.classList.add('visible');
            setTimeout(() => {
                var oldTv = document.querySelectorAll('.tv-focused');
                oldTv.forEach(function (el) { el.classList.remove('tv-focused'); });
                btnOk.focus();
                btnOk.classList.add('tv-focused');
            }, 50);
        });

        let isClosed = false;
        function closeAlert() {
            if (isClosed) return;
            isClosed = true;
            document.removeEventListener('keydown', handleKey);
            overlay.classList.remove('visible');
            box.classList.remove('visible');
            setTimeout(() => {
                if (document.body.contains(overlay)) {
                    document.body.removeChild(overlay);
                }
                resolve(true);
            }, 250);
        }

        function handleKey(e) {
            if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
                e.preventDefault();
                closeAlert();
            }
        }

        btnOk.addEventListener('click', closeAlert);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeAlert();
        });
        document.addEventListener('keydown', handleKey);
    });
};

// =============================================
// Custom Prompt Modal (بديل صندوق الإدخال prompt بنفس طابع الموقع)
// =============================================
window.showPrompt = function (message, defaultValue = '', title = 'إدخال بيانات') {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'custom-alert-overlay';

        const box = document.createElement('div');
        box.className = 'custom-alert-box custom-prompt-box';

        const icon = document.createElement('i');
        icon.className = 'fas fa-pen-to-square alert-icon alert-icon-info';

        const titleEl = document.createElement('h4');
        titleEl.className = 'alert-title';
        titleEl.textContent = title;

        const msg = document.createElement('p');
        msg.className = 'alert-message';
        msg.textContent = message;

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'custom-prompt-input';
        input.value = defaultValue || '';

        const btnContainer = document.createElement('div');
        btnContainer.className = 'confirm-buttons';

        const btnOk = document.createElement('button');
        btnOk.type = 'button';
        btnOk.className = 'btn-confirm-yes';
        btnOk.innerHTML = '<i class="fas fa-check"></i> تأكيد';

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.className = 'btn-confirm-no';
        btnCancel.innerHTML = '<i class="fas fa-times"></i> إلغاء';

        btnContainer.appendChild(btnOk);
        btnContainer.appendChild(btnCancel);

        box.appendChild(icon);
        box.appendChild(titleEl);
        box.appendChild(msg);
        box.appendChild(input);
        box.appendChild(btnContainer);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        requestAnimationFrame(() => {
            overlay.classList.add('visible');
            box.classList.add('visible');
            input.focus();
            input.select();
        });

        let isClosed = false;
        function closePrompt(value) {
            if (isClosed) return;
            isClosed = true;
            document.removeEventListener('keydown', handleKey);
            overlay.classList.remove('visible');
            box.classList.remove('visible');
            setTimeout(() => {
                if (document.body.contains(overlay)) {
                    document.body.removeChild(overlay);
                }
                resolve(value);
            }, 250);
        }

        function handleKey(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                closePrompt(input.value);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closePrompt(null);
            }
        }

        btnOk.addEventListener('click', () => closePrompt(input.value));
        btnCancel.addEventListener('click', () => closePrompt(null));
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closePrompt(null);
        });
        document.addEventListener('keydown', handleKey);
    });
};

// استبدال دالتي alert و prompt الافتراضيتين للمتصفح بالنوافذ الحديثة المطابقة للموقع
window.alert = function (message) {
    return window.showAlert(message);
};

window.prompt = function (message, defaultValue) {
    return window.showPrompt(message, defaultValue);
};

function showToast(message, type, duration) {
    type = type || 'success';
    duration = duration || 3500;

    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast toast-' + type;

    // اختيار الأيقونة حسب نوع الإشعار
    const icon = type === 'success' ? 'fa-check-circle' :
        type === 'error' ? 'fa-exclamation-circle' : 'fa-info-circle';

    toast.innerHTML = '<i class="fas ' + icon + '"></i><span>' + message + '</span>';
    container.appendChild(toast);

    // تفعيل أنيميشن الظهور
    requestAnimationFrame(function () {
        toast.classList.add('show');
    });

    // إخفاء وإزالة الإشعار بعد المدة المحددة
    setTimeout(function () {
        toast.classList.remove('show');
        setTimeout(function () { toast.remove(); }, 350);
    }, duration);
}

// =============================================
// تحديث حالة زر تسجيل الدخول في الهيدر
// =============================================
// تُستدعى هذه الدالة من مستمع onAuthStateChanged في firebase-config.js
function updateHeaderLoginState() {
    var btn = document.querySelector('.header-login-btn');
    if (!btn) return;

    btn.classList.remove('auth-loading');

    // 1. إذا كان المستخدم مسجلاً ومؤكداً من فايربيز
    if (isUserLoggedIn()) {
        var user = getCurrentUser();
        var displayName = window.mzDisplayName ? window.mzDisplayName(user, 'حسابي') : (user.firstName ? (user.firstName + ' ' + (user.lastName || '')).trim() : (user.name || 'حسابي'));
        // ملف الحساب ما وصلش بعد ({uid} فقط): نعرض الاسم المحفوظ من آخر جلسة لنفس الحساب بدل «حسابي»
        var profileReady = !!(user.firstName || user.name);
        if (!profileReady) {
            try {
                var prev = JSON.parse(localStorage.getItem('almezo_cached_user') || 'null');
                var prevName = prev && prev.uid === user.uid && window.mzDisplayName ? window.mzDisplayName(prev) : '';
                if (prevName) displayName = prevName;
            } catch (e) { }
        }
        btn.innerHTML = '<i class="fas fa-user-check"></i> ';
        btn.appendChild(document.createTextNode(displayName));
        btn.classList.add('logged-in');
        btn.onclick = function () { openLogoutModal(); };
        mzCartSync();

        if (profileReady) try {
            var cacheData = JSON.stringify({ name: displayName, uid: user.uid, role: user.role, firstName: user.firstName, lastName: user.lastName || '', phone: user.phone || '' });
            localStorage.setItem('almezo_cached_user', cacheData);
            sessionStorage.setItem('almezo_cached_user', cacheData);
        } catch (e) { }

    } else {
        // 2. فحص الكاش اللحظي قبل تفريغ الزر لمنع الوميض عند التحديث
        var cachedStr = null;
        try {
            cachedStr = sessionStorage.getItem('almezo_cached_user') || localStorage.getItem('almezo_cached_user');
        } catch (e) { }

        // إذا كان فايربيز ما زال في مرحلة الفحص الأولي (auth is validating)
        if (cachedStr && (typeof auth !== 'undefined' && auth.currentUser === null && !window.__almezo_explicit_logout)) {
            // ============================================================
            // إصلاح مشكلة الحسابات الجديدة:
            // almezo_auth_version يُضبط فقط بعد وصول أول snapshot من Firestore
            // (من مستمع authVersion في firebase-config.js). الحسابات الجديدة لا يكون
            // لديها authVersion في قاعدة البيانات بعد، لذلك localAuthVersion = null
            // لفترة قصيرة بعد التسجيل. كان الكود القديم يرفض الكاش في هذه الحالة
            // ويمسحه، فيظهر كأن الجلسة انتهت.
            //
            // القاعدة الصحيحة:
            //   - إذا كان localAuthVersion = null  ← حساب جديد أو ما زال يُحمَّل: ثق بالكاش
            //   - إذا كان localAuthVersion موجود   ← كاش شرعي من جلسة صحيحة: ثق بالكاش
            //   - إذا كان الكاش موجود لكن تم حذف authVersion بعد طرد سابق (explicit_logout=true)
            //     ← الشرط فوق (!window.__almezo_explicit_logout) يمنع الوصول لهنا أصلاً
            // ============================================================
            try {
                var cachedUser = JSON.parse(cachedStr);
                if (cachedUser && (cachedUser.name || cachedUser.firstName)) {
                    var displayName = window.mzDisplayName ? window.mzDisplayName(cachedUser) : (cachedUser.firstName
                        ? (cachedUser.firstName + ' ' + (cachedUser.lastName || '')).trim()
                        : cachedUser.name);
                    btn.innerHTML = '<i class="fas fa-user-check"></i> ';
                    btn.appendChild(document.createTextNode(displayName));
                    btn.classList.add('logged-in');
                    btn.onclick = function () { openLogoutModal(); };
                    mzCartSync();
                    checkFABMode();
                    return;
                }
            } catch (e) { }
        }

        btn.innerHTML = 'تسجيل الدخول';
        btn.classList.remove('logged-in');
        btn.onclick = function () { openLoginModal(); };
        mzCartSync();

        try {
            localStorage.removeItem('almezo_cached_user');
            sessionStorage.removeItem('almezo_cached_user');
        } catch (e) { }
    }
    checkFABMode();
}

// تشغيل فوري لحظي عند تحميل السكربت والـ DOM
try { updateHeaderLoginState(); } catch (e) { }
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
        try { updateHeaderLoginState(); } catch (e) { }
    });
    window.addEventListener('load', function () {
        try { updateHeaderLoginState(); } catch (e) { }
    });
}

// =============================================
// دوال عرض المنتجات (Rendering Functions)
// =============================================

/**
 * عرض بطاقات المنتجات مع قائمة اختيار المدة (للاستخدام العام)
 */
function renderProducts(categoryKey, containerId, categoryLabel) {
    var container = document.getElementById(containerId);
    if (!container || !siteData[categoryKey]) return;

    var products = siteData[categoryKey];
    var html = '';

    products.forEach(function (prod) {
        var optionsHtml = '';
        // دعم كلا الصيغتين: durations/prices أو plans
        var durations = prod.durations || prod.plans.map(function (p) { return p.duration; });
        var prices = prod.prices || prod.plans.map(function (p) { return p.price; });

        durations.forEach(function (dur, idx) {
            var priceText = prices && prices[idx] ? ' - ' + prices[idx] : '';
            optionsHtml += '<option value="' + dur + priceText + '">' + dur + priceText + '</option>';
        });

        var extraClass = (categoryKey === 'vip') ? 'vip-card' : '';
        html += '\
        <div class="product-card ' + extraClass + '">\
            <h3>' + prod.name + '</h3>\
            <select class="duration-select">' + optionsHtml + '</select>\
            <button class="buy-btn" onclick="openModal(\'' + categoryLabel + ': ' + prod.name + '\', this, \'' + categoryKey + '\')">\
                <i class="fas fa-shopping-cart"></i> شراء الآن\
            </button>\
        </div>';
    });

    container.innerHTML = html;
}

/** روابط تطبيقات الميزو الرسمية (آخر إصدار عام دائماً) — نفس صندوق التثبيت في الرئيسية. */
var MZ_APP_DOWNLOADS = {
    android: 'https://github.com/almezo/ALmEz0-Downloads/releases/latest/download/ALmEz0.apk',
    windows: 'https://github.com/almezo/ALmEz0-Downloads/releases/latest/download/ALmEz0.exe'
};

/** روابط التحميل اللي تنعرض للعميل: روابط ويب بس (http/https)، أي نوع ثاني ما يتعرضش. */
function safeWebLink(u) {
    return typeof u === 'string' && /^https?:\/\/\S+$/i.test(u.trim()); // الرموز يحميها escEdit عند العرض
}

/**
 * عرض قائمة سيرفرات IPTV كبطاقات لوجو قابلة للنقر
 */
function renderIptvList(containerId) {
    var container = document.getElementById(containerId);
    if (!container || !siteData.iptv) return;

    var html = '';
    siteData.iptv.forEach(function (server) {
        html += '\
            <a href="server-details.html?id=' + encodeURIComponent(server.id) + '" class="product-card iptv-logo-card">\
                <img src="' + escEdit(server.logo) + '" alt="' + escEdit(server.name) + '" class="server-logo"\
                    onerror="this.onerror=null;this.src=\'photo/logo.png\'">\
                <h3>' + escEdit(server.name) + '</h3>\
            </a>';
    });
    container.innerHTML = html;
}

/**
 * عرض قائمة لوجوهات عامة (Smart Apps / VIP) كبطاقات قابلة للنقر
 */
function renderLogoList(categoryKey, containerId, detailPageName) {
    var container = document.getElementById(containerId);
    if (!container || !siteData[categoryKey]) return;

    var html = '';
    siteData[categoryKey].forEach(function (item) {
        html += '\
            <a href="' + detailPageName + '?id=' + encodeURIComponent(item.id) + '" class="product-card iptv-logo-card">\
                <img src="' + escEdit(item.logo) + '" alt="' + escEdit(item.name) + '" class="server-logo"\
                    onerror="this.onerror=null;this.src=\'photo/logo.png\'">\
                <h3>' + escEdit(item.name) + '</h3>\
            </a>';
    });
    container.innerHTML = html;
}

/**
 * عرض تفاصيل سيرفر أو تطبيق (خطط الأسعار + روابط التحميل)
 * إصلاح: تضمين السعر في قيمة الحقل المخفي
 * إصلاح: عرض وصف باقات VIP
 */
function mzGoneParts(gone) {
    var plans = document.getElementById('plans-container'), head = plans ? plans.previousElementSibling : null;
    if (head && /^H\d$/.test(head.tagName)) head.style.display = gone ? 'none' : '';
    var desc = document.getElementById('server-description-box');
    if (desc && gone) desc.style.display = 'none';
}
function renderDetails(categoryKey) {
    var urlParams = new URLSearchParams(window.location.search);
    var itemId = urlParams.get('id');
    if (!itemId) return;

    var item = (siteData[categoryKey] || []).find(function (i) { return i.id === itemId; });
    if (!item) {
        // المنتج انحذف أو انخفى والصفحة مفتوحة: ما نخلوش أسعار وزر شراء قديم
        if (typeof isDataLoadedFromFirestore !== 'undefined' && isDataLoadedFromFirestore) {
            var goneTitle = document.getElementById('detail-title-text') || document.getElementById('server-title-text');
            if (goneTitle) goneTitle.innerText = 'هذا المنتج غير متوفر حالياً';
            var gonePlans = document.getElementById('plans-container');
            if (gonePlans) gonePlans.innerHTML = '';
            mzGoneParts(true);
            var goneApps = document.getElementById('apps-grid-container');
            var goneSection = goneApps && goneApps.closest('.apps-section');
            if (goneSection) goneSection.style.display = 'none';
            // نافذة الشراء المفتوحة وأي شراء/تجربة معلّقة بعد الدخول تخص المنتج هذا: تتلغى
            var openCheckout = document.getElementById('checkoutModal');
            if (openCheckout && openCheckout.style.display === 'flex') {
                closeModal();
                if (typeof showToast === 'function') showToast('هذا المنتج غير متوفر حالياً', 'info');
            }
            pendingPurchase = null;
            pendingTrial = null;
            var goneTrial = document.getElementById('trial-btn');
            if (goneTrial) {
                goneTrial.onclick = null;
                goneTrial.disabled = true;
                var goneTrialBox = goneTrial.closest('.trial-section');
                if (goneTrialBox) goneTrialBox.style.display = 'none';
            }
        }
        return;
    }
    mzGoneParts(false);

    // صار «انتهت الكمية» أو «غير متوفر» ونافذة الشراء مفتوحة عليه: تُغلق (الشارة والأزرار من studio-render.js)
    var openBuy = document.getElementById('checkoutModal');
    if (item.state && openBuy && openBuy.style.display === 'flex' && window.mzCheckout && window.mzCheckout.productId === item.id && !window.mzCheckout.done) {
        closeModal();
        mzUnavailableToast(item);
    }

    // تحديد العنوان حسب نوع التصنيف
    var titlePrefix = (categoryKey === 'iptv' || mzIsSection(categoryKey)) ? 'تفاصيل ' :
        (categoryKey === 'vip') ? 'تفاصيل  ' : 'تفعيل تطبيق ';
    // صفحة منتج في قسم جديد: زر الرجوع يرجّع لقائمة قسمه
    if (mzIsSection(categoryKey)) {
        var secBack = document.querySelector('main > a.back-btn');
        if (secBack) secBack.setAttribute('href', 'section.html?s=' + categoryKey);
    }

    var titleEl = document.getElementById('detail-title-text') || document.getElementById('server-title-text');
    var logoEl = document.getElementById('detail-logo') || document.getElementById('detail-server-logo');

    if (titleEl) titleEl.innerText = titlePrefix + item.name;
    if (logoEl) {
        logoEl.onerror = function () { this.onerror = null; this.src = 'photo/logo.png'; };
        logoEl.src = item.logo || 'photo/logo.png';
        logoEl.alt = item.name;
    }

    // بناء بطاقات خطط الأسعار
    var plansHtml = '';
    (item.plans || []).forEach(function (rawPlan) {
        // عرض فات وقته والسيرفر لسه ما رجّعش السعر (الفحص كل 5 دقائق): السعر الأصلي (نفس orders.js)
        var plan = rawPlan;
        if (rawPlan && rawPlan.offerId && rawPlan.originalPrice && Number(rawPlan.offerEnd) && Date.now() >= Number(rawPlan.offerEnd)) {
            plan = Object.assign({}, rawPlan, { price: rawPlan.originalPrice });
            delete plan.originalPrice; delete plan.offerId; delete plan.offerEnd;
        }
        let badgeHtml = '';
        // تمت إزالة شارة الأكثر طلباً بناءً على طلب العميل
        // المدة بالأشهر دائماً (mzDur)، وعرض «أشهر إضافية» شغال: سطر الهدية تحت المدة
        var shownDur = typeof window.mzDur === 'function' ? window.mzDur(plan.duration) : plan.duration;
        var bonus = typeof window.mzBonusMonths === 'function' ? window.mzBonusMonths(rawPlan) : 0;
        // ملاحظة المجرّبين 2026-12-24: «12 شهر + شهران مجانًا» في سطر واحد، وتحته المجموع (14 شهرًا)
        var bonusHtml = '';
        if (bonus) {
            var baseMonths = typeof window.mzDurMonths === 'function' ? window.mzDurMonths(plan.duration) : 0;
            shownDur += ' + ' + window.mzMonthsText(bonus) + ' مجانًا';
            if (baseMonths) bonusHtml = `<p class="plan-total">المجموع: ${escEdit(window.mzMonthsText(baseMonths + bonus))}</p>`;
        }

        plansHtml += `
        <div class="product-card plan-card" style="position: relative;">
            ${badgeHtml}
            <h3 class="plan-duration${bonus ? ' plan-duration-bonus' : ''}">${escEdit(shownDur)}</h3>${bonusHtml}
            <p class="plan-price">${escEdit(plan.price)}</p>
            <input type="hidden" value="${escEdit(plan.duration + ' - ' + plan.price)}">
            <button class="buy-btn" data-product="${escEdit(item.name)}" data-pid="${escEdit(item.id)}" data-dur="${escEdit(plan.duration)}" onclick="openModal(this.dataset.product, this, '${categoryKey}')">
                <i class="fas fa-shopping-cart"></i> شراء الآن
            </button>
        </div>`;
    });

    var plansContainer = document.getElementById('plans-container');
    if (plansContainer) plansContainer.innerHTML = plansHtml;

    // روابط تحميل التطبيقات (لسيرفرات IPTV فقط)
    if (categoryKey === 'iptv') {
        var appsContainer = document.getElementById('apps-grid-container');
        if (appsContainer) {
            let appsHtml = '';

            const itemApps = item.apps || {};
            const getAppList = (os) => {
                if (!itemApps[os]) return [];
                if (typeof itemApps[os] === 'string') return [{ name: "تحميل التطبيق", link: itemApps[os] }];
                return Array.isArray(itemApps[os]) ? itemApps[os] : [];
            };

            // أندرويد (نقال أو شاشة أو بوكس): ديما مشغل الميزو بدل برنامج السيرفر — قرار المالك.
            // التنزيل يتبع الخانة اللي ضغط عليها العميل، مش الجهاز اللي فاتح منه.
            appsHtml += `
                    <div class="app-card mz-own-app">
                        <h4><i class="fab fa-android" style="color: #3DDC84; margin-left: 8px;"></i> تطبيقات Android</h4>
                        <a href="${MZ_APP_DOWNLOADS.android}" download="ALmEz0.apk" rel="noopener" class="app-link-btn" style="margin-bottom: 8px;">تحميل مشغل الميزو (APK)</a>
                        <p class="mz-own-app-note">للهواتف والتابلت والشاشات وأجهزة TV Box والريسيفرات (الأندرويد)</p>
                    </div>`;

            const iosApps = getAppList('ios');
            let iosShown = false;
            if (iosApps.length > 0) {
                let btnsHtml = '';
                iosApps.forEach(app => {
                    if (safeWebLink(app.link)) {
                        btnsHtml += `<a href="${escEdit(app.link)}" target="_blank" rel="noopener" class="app-link-btn" style="margin-bottom: 8px;">${escEdit(app.name || 'تحميل التطبيق')}</a>`;
                    }
                });
                if (btnsHtml) {
                    iosShown = true;
                    appsHtml += `
                    <div class="app-card">
                        <h4><i class="fab fa-apple" style="margin-left: 8px;"></i> تطبيقات iOS / Apple</h4>
                        ${btnsHtml}
                    </div>`;
                }
            }

            // ويندوز: ديما مشغل الميزو للكمبيوتر، حتى لو العميل فاتح من النقال.
            // مع بطاقة الآيفون (3 بطاقات) تنزل وحدها في سطر تحت وفي النص (طلب المالك 2026-12-22)
            appsHtml += `
                    <div class="app-card mz-own-app${iosShown ? ' mz-app-center' : ''}">
                        <h4><i class="fab fa-windows" style="color: #00a8e8; margin-left: 8px;"></i> تطبيقات Windows</h4>
                        <a href="${MZ_APP_DOWNLOADS.windows}" download="ALmEz0.exe" rel="noopener" class="app-link-btn" style="margin-bottom: 8px;">تحميل مشغل الميزو (EXE)</a>
                    </div>`;

            // بطاقة «تطبيقات شاشات السمارت» (Downloader + أكواد) اتشالت من صفحة الزبون (قرار المالك 2026-12-22):
            // الكل ينزلو مشغل الميزو من بطاقة Android فوق. الروابط والأكواد تقعد محفوظة في المنتج بس ما تتعرضش.

            // إخفاء قسم التطبيقات بالكامل إذا لم تكن هناك أي بطاقات
            const appsSection = appsContainer.closest('.apps-section');
            if (appsHtml) {
                appsContainer.innerHTML = appsHtml;
                if (appsSection) appsSection.style.display = 'block';
            } else {
                if (appsSection) appsSection.style.display = 'none';
            }
        }
    }

    if (item.description) {
        // فلترة وصف المنتج لمنع ثغرات XSS مع السماح بـ <br> و <b>
        var tempDiv = document.createElement('div');
        tempDiv.textContent = item.description;
        var safeHtml = tempDiv.innerHTML
            .replace(/&lt;br\s*[\/]?&gt;/gi, '<br>')
            .replace(/&lt;b&gt;/gi, '<b>')
            .replace(/&lt;\/b&gt;/gi, '</b>');

        var descEl = document.getElementById('detail-description');
        if (descEl) descEl.innerHTML = safeHtml;

        var serverDescBox = document.getElementById('server-description-box');
        var serverDescText = document.getElementById('server-description-text');
        if (serverDescBox && serverDescText) {
            serverDescText.innerHTML = safeHtml;
            serverDescBox.style.display = 'block';
        }
    } else {
        // المدير حذف الوصف والصفحة مفتوحة عند الزبون
        var noDesc = document.getElementById('server-description-box');
        if (noDesc) noDesc.style.display = 'none';
    }

    // زر طلب التجربة
    var trialBtn = document.getElementById('trial-btn');
    if (trialBtn) {
        trialBtn.disabled = false;
        var trialBox = trialBtn.closest('.trial-section');
        if (trialBox) trialBox.style.display = '';
        trialBtn.onclick = function () {
            requestTrial(item.name, categoryKey);
        };
    }
}

// =============================================
// نافذة الشراء - مع اعتراض المستخدم غير المسجّل
// =============================================

/**
 * تحديث قائمة خيارات طرق الدفع في نافذة الشراء
 * لباقات VIP: يتم استثناء خيار الدفع بالرصيد والكروت
 * لباقي المنتجات: تتوفر جميع طرق الدفع
 * @param {boolean} isVip - هل المنتج المختار من باقات VIP
 */
function updatePaymentMethodsOptions(isVip) {
    var wrapper = document.getElementById('paymentMethodWrapper');
    var hiddenInput = document.getElementById('paymentMethod');
    if (!wrapper || !hiddenInput) return;

    // الطرق الخمس ثابتة كما يراها الزبون (قرار المالك)، و VIP يخفي «تحويل رصيد / كروت»
    var options = MZ_PAY_METHODS.filter(function (m) { return !isVip || m.key !== 'cards'; });

    hiddenInput.value = "";

    var html = '<div class="custom-select-trigger" tabindex="0" role="button" onclick="toggleCustomSelect(event)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();toggleCustomSelect(event);}">';
    html += '<div style="display:flex; align-items:center; flex:1;"><span>اختر طريقة الدفع من القائمة...</span></div>';
    html += '<i class="fas fa-chevron-down" style="font-size: 0.8rem; opacity: 0.7;"></i></div>';
    html += '<div class="custom-select-options" id="customSelectOptions" style="display:none;">';

    options.forEach(function (opt) {
        html += '<div class="custom-select-option" tabindex="0" role="button" data-method="' + opt.key + '" onclick="selectPaymentMethod(\'' + opt.value + '\', \'' + opt.text + '\', \'' + opt.icon + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();this.click();}">';
        html += '<img src="' + opt.icon + '" class="payment-icon"> ' + opt.text + '<span class="mz-opt-price"></span>';
        html += '</div>';
    });
    html += '</div>';

    wrapper.innerHTML = html;
    mzRefreshMethodPrices();
}

// قائمة طرق الدفع تفتح لفوق الخانة عشان الطرق كلها تبان قدام الزبون (طلب المالك 2026-12-22).
// لو ما فيش مكان فوق (شاشة قصيرة) تفتح لتحت والنافذة تنزل لين تبان كاملة.
function mzPlaceSelectOptions(opts) {
    opts.classList.remove('mz-open-up');
    var trigger = opts.parentNode && opts.parentNode.querySelector('.custom-select-trigger');
    if (!trigger) return;
    var h = opts.offsetHeight;
    var top = trigger.getBoundingClientRect().top;
    var box = opts.closest ? opts.closest('.modal-content') : null;
    var limit = box ? Math.max(box.getBoundingClientRect().top, 0) : 0;
    if (top - limit >= h + 8) { opts.classList.add('mz-open-up'); return; }
    try { opts.scrollIntoView({ block: 'nearest' }); } catch (err) { }
}

window.toggleCustomSelect = function (e) {
    e.stopPropagation();
    if (window.mzCheckout && window.mzCheckout.busy) return;   // الطلب يتسجل توا: الطريقة مقفولة
    var opts = document.getElementById('customSelectOptions');
    if (opts) {
        opts.style.display = opts.style.display === 'none' ? 'block' : 'none';
        if (opts.style.display === 'block') mzPlaceSelectOptions(opts);
        if (opts.style.display === 'block' && e.type === 'keydown') {
            var first = opts.querySelector('.custom-select-option');
            if (first) first.focus();
        }
    }
};

window.selectPaymentMethod = function (val, text, icon) {
    if (window.mzCheckout && window.mzCheckout.busy) return;   // الطلب يتسجل توا: الطريقة مقفولة
    // USDT بلا سعر بالدولار لهذه الباقة: غير متاح
    if (mzMethodKey(val) === 'usdt' && mzUsdtBlocked(window.mzCheckout)) {
        showToast('الدفع بـ USDT غير متاح لهذه الباقة. اختر طريقة دفع أخرى.', 'info');
        return;
    }
    var hiddenInput = document.getElementById('paymentMethod');
    if (hiddenInput) hiddenInput.value = val;
    var trigger = document.querySelector('.custom-select-trigger');
    if (trigger) {
        trigger.innerHTML = '<div style="display:flex; align-items:center; flex:1;"><img src="' + icon + '" class="payment-icon"> <span>' + text + '</span></div><i class="fas fa-chevron-down" style="font-size: 0.8rem; opacity: 0.7;"></i>';
    }
    var opts = document.getElementById('customSelectOptions');
    if (opts) {
        opts.style.display = 'none';
    }
    mzRefreshMethodPrices();
};

// =============================================
// الطلب برقم وسعر من السيرفر (المرحلة 1 من خطة صفحات البيع)
// =============================================
// السعر الأساسي = نص السعر في المنتج (نفس اللي يكتبه المدير والاستوديو). فرق كل طريقة دفع في
// product_pricing/{رقم المنتج}. السيرفر (createOrder) يحسب السعر من جديد ولا يثق في الجهاز؛ هنا للعرض فقط.
var MZ_PAY_METHODS = [
    { key: 'cards', value: "تحويل رصيد / كروت", text: "تحويل رصيد أو كروت (ليبيانا / المدار)", icon: "photo/lib_mad-icon.png" },
    { key: 'sadad', value: "سداد", text: "خدمة سداد", icon: "photo/sadad-icon.png" },
    { key: 'onepay', value: "وان باي (OnePay)", text: "وان باي (OnePay)", icon: "photo/onepay-icon.png" },
    { key: 'lypay', value: "لي باي (LYPay)", text: "لي باي (LYPay)", icon: "photo/lypay-icon.png" },
    { key: 'usdt', value: "USDT", text: "الدفع بواسطة USDT", icon: "photo/usdt-icon.png" }
];
window.MZ_PAY_METHODS = MZ_PAY_METHODS;
window.mzCheckout = null;

function mzMethodKey(label) {
    for (var i = 0; i < MZ_PAY_METHODS.length; i++) if (MZ_PAY_METHODS[i].value === label) return MZ_PAY_METHODS[i].key;
    return '';
}

function mzNewOrderKey() {
    var a = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}

/**
 * مفتاح منع التكرار لكل (منتج + مدة + طريقة): يبقى محفوظ في الجلسة لين يتأكد الطلب، فلو النت قطع
 * والزبون حدّث الصفحة وعاود، السيرفر يرجّع نفس الطلب بدل ما يسجل واحد جديد.
 */
var mzOrderKeysMem = {};   // التخزين مقفول في المتصفح: المفتاح يبقى في الصفحة (حتى لو تسكّرت النافذة وانفتحت)
function mzOrderKeyName(ck, methodKey) { return 'mzOrderKey|' + ck.productId + '|' + ck.planDuration + '|' + methodKey; }
/** المفتاح المحفوظ لمحاولة ما انحسمتش (أو '' لو ما فيش) — بدون ما ينشئ واحد جديد. */
function mzOrderKeyPeek(ck, methodKey) {
    var name = mzOrderKeyName(ck, methodKey), k = '';
    try { k = sessionStorage.getItem(name) || ''; } catch (e) { }
    if (!/^[a-f0-9]{24}$/.test(k)) k = mzOrderKeysMem[name] || '';
    return /^[a-f0-9]{24}$/.test(k) ? k : '';
}
function mzOrderKeyFor(ck, methodKey) {
    var name = mzOrderKeyName(ck, methodKey);
    var k = mzOrderKeyPeek(ck, methodKey) || mzNewOrderKey();
    mzOrderKeysMem[name] = k;
    try { sessionStorage.setItem(name, k); } catch (e) { }
    return k;
}
function mzOrderKeyDone(ck, methodKey) {
    var name = mzOrderKeyName(ck, methodKey);
    delete mzOrderKeysMem[name];
    try { sessionStorage.removeItem(name); } catch (e) { }
}

function mzFindProductPlan(productId, planDuration) {
    if (!productId || typeof siteData === 'undefined' || !siteData) return null;
    var cats = Object.keys(siteData);
    for (var i = 0; i < cats.length; i++) {
        var list = siteData[cats[i]] || [];
        for (var j = 0; j < list.length; j++) {
            var p = list[j];
            if (!p || p.id !== productId) continue;
            var same = (p.plans || []).filter(function (x) { return x && String(x.duration || '').trim() === String(planDuration || '').trim(); });
            return same.length === 1 ? { product: p, plan: same[0], cat: cats[i] } : null;
        }
    }
    return null;
}

/**
 * سعر الطريقة للعرض — نفس حساب السيرفر (computePrice) بالضبط: بالقروش، والفرق يتطبق بس لو المدة
 * واضحة ومش مكررة في المنتج، والناتج ≤ 0 أو فوق 100000 = null («يحتاج تأكيد»). لو السيرفر رجّع سعر
 * جديد لطريقة (priceChanged)، هذاك هو اللي ينعرض وينبعت.
 */
function mzMethodPrice(ck, methodKey) {
    if (!ck) return null;
    if (ck.override && Object.prototype.hasOwnProperty.call(ck.override, methodKey)) return ck.override[methodKey];
    // USDT بالدولار من جدول المالك (firebase-config.js mzUsdPrice)، لا من سعر الدينار
    if (methodKey === 'usdt') return ck.usd === undefined ? null : ck.usd;
    if (ck.base === null || ck.base === undefined) return null;
    var deltaCents = 0;
    if (ck.planKey && ck.sameKeyCount === 1) {
        var row = ck.pricing && ck.pricing.deltas ? ck.pricing.deltas[ck.planKey] : null;
        var raw = row ? Number(row[methodKey]) : 0;
        if (isFinite(raw)) deltaCents = Math.round(raw * 100);
    }
    var cents = Math.round(ck.base * 100) + deltaCents;
    if (cents <= 0 || cents > 10000000) return null;
    return cents / 100;
}
function mzPriceText(v, methodKey) {
    if (methodKey === 'usdt') return v !== null && v !== undefined ? v + ' $' : 'غير متاح لهذه الباقة';
    return v !== null && v !== undefined ? v + ' د.ل' : 'السعر يحتاج إلى تأكيد';
}
/** سعر الدولار للباقة المفتوحة (من المستند المحمّل أو الأسعار الافتراضية). */
function mzCalcUsd(ck) {
    if (!ck || !ck.productId || typeof window.mzUsdPrice !== 'function') return null;
    return window.mzUsdPrice({ category: ck.cat, name: ck.productName }, ck.productId, ck.planKey, ck.sameKeyCount, ck.usdDoc);
}
/** USDT غير متاح: الباقة معروفة وليس لها سعر بالدولار (ولا سعر جديد من السيرفر). */
function mzUsdtBlocked(ck) {
    return !!(ck && ck.productId && mzMethodPrice(ck, 'usdt') === null);
}

function mzRefreshMethodPrices() {
    var ck = window.mzCheckout;
    var hasDelta = false;
    document.querySelectorAll('#customSelectOptions .custom-select-option').forEach(function (el) {
        var span = el.querySelector('.mz-opt-price');
        if (!span) return;
        var mk = el.getAttribute('data-method');
        var v = mzMethodPrice(ck, mk);
        if (mk === 'usdt') {
            // USDT بعملته دائماً: سعره بالدولار ظاهر جنبه، أو «غير متاح لهذه الباقة»
            var off = mzUsdtBlocked(ck);
            el.classList.toggle('mz-opt-off', off);
            el.setAttribute('aria-disabled', off ? 'true' : 'false');
            // بلا شرطة (طلب المالك 2026-12-25): السعر شارة صغيرة «5 $»
            span.textContent = ck && ck.productId ? mzPriceText(v, mk) : '';
            span.classList.toggle('mz-usd-pill', !!(ck && ck.productId));
            span.setAttribute('data-always', '1');
            return;
        }
        if (ck && v !== ck.base) hasDelta = true;
        span.textContent = ' — ';
        span.appendChild(document.createTextNode(mzPriceText(v, mk)));
    });
    // الأسعار جنب الطرق تبان بس لو في طريقة سعرها مختلف (غير هكي نفس الشكل القديم)، وسعر USDT دائماً
    document.querySelectorAll('#customSelectOptions .mz-opt-price').forEach(function (s) { s.style.display = (hasDelta || s.getAttribute('data-always')) ? '' : 'none'; });
    // القائمة مفتوحة والأسعار وصلت توا: طولها تبدّل، نعاودو نحسبو وين تفتح
    var openOpts = document.getElementById('customSelectOptions');
    if (openOpts && openOpts.style.display === 'block') mzPlaceSelectOptions(openOpts);
    var row = document.getElementById('modalMethodPriceRow');
    var out = document.getElementById('modalMethodPrice');
    var label = (document.getElementById('paymentMethod') || {}).value || '';
    var lk = mzMethodKey(label);
    // USDT صار غير متاح بعد وصول الأسعار: نلغي اختياره
    if (lk === 'usdt' && mzUsdtBlocked(ck) && !(ck && ck.busy)) {
        var hi = document.getElementById('paymentMethod');
        if (hi) hi.value = '';
        var tr = document.querySelector('#paymentMethodWrapper .custom-select-trigger');
        if (tr) tr.innerHTML = '<div style="display:flex; align-items:center; flex:1;"><span>اختر طريقة الدفع من القائمة...</span></div><i class="fas fa-chevron-down" style="font-size: 0.8rem; opacity: 0.7;"></i>';
        label = ''; lk = '';
    }
    var v = mzMethodPrice(ck, lk);
    if (row && out) {
        // السعر اللي يبان هنا (أو في سطر المدة لو كل الطرق نفس السعر) هو اللي ينبعت للسيرفر
        if (label && ck && ck.productId && (hasDelta || v === null || ck.forceRow || lk === 'usdt')) { out.textContent = mzPriceText(v, lk); row.style.display = ''; }
        else row.style.display = 'none';
    }
}

// 'on' / 'off' / 'unknown'. قراءة فاشلة = 'unknown' (مش «مطفي»): نجربوا السيرفر نفسه، وهو يقول لو
// الخدمة مطفية — ومحاولة سابقة ما تأكدتش ترجع بنفس المفتاح، فما يتبعتش تنبيه ثاني للمدير.
var mzOrdersFlagCache = { at: 0, state: 'unknown', payBox: false };
function mzOrdersState() {
    if (mzOrdersFlagCache.state !== 'unknown' && Date.now() - mzOrdersFlagCache.at < 60000) { mzPaintConfirmLabel(); return Promise.resolve(mzOrdersFlagCache.state); }
    if (typeof db === 'undefined' || !db) return Promise.resolve('unknown');
    return db.collection('systemSettings').doc('orders').get().then(function (s) {
        var x = (s.exists && s.data()) || {};
        mzOrdersFlagCache = { at: Date.now(), state: x.enabled === true ? 'on' : 'off', payBox: x.enabled === true && x.payBox === true };
        mzPaintConfirmLabel();
        return mzOrdersFlagCache.state;
    }).catch(function () { return 'unknown'; });
}
/** نص زر الشراء (طلب المالك 2026-12-25): صندوق الدفع مفعّل = «الدفع والانتقال إلى واتساب»، وإلا «تأكيد والانتقال إلى واتساب» */
function mzPaintConfirmLabel() {
    var b = document.getElementById('confirmOrderBtn');
    if (!b || b.disabled) return;   // أثناء الإرسال الزر يعرض «جاري...»، ويرجع نصه بعدها
    b.innerHTML = mzOrdersFlagCache.payBox
        ? '<i class="fas fa-wallet"></i> الدفع والانتقال إلى واتساب'
        : '<i class="fab fa-whatsapp"></i> تأكيد والانتقال إلى واتساب';
}
function mzOrdersEnabled() { return mzOrdersState().then(function (st) { return st === 'on'; }); }

function mzLoadCheckoutPricing(ck) {
    if (!ck || !ck.productId || typeof db === 'undefined' || !db) return;
    db.collection('product_pricing').doc(ck.productId).get().then(function (s) {
        if (window.mzCheckout !== ck) return;
        ck.pricing = s.exists ? (s.data() || null) : null;
        mzRefreshMethodPrices();
    }).catch(function () { /* بدون فروقات: السعر الأساسي لكل الطرق */ });
    if (typeof window.mzLoadUsd === 'function') window.mzLoadUsd().then(function (doc) {
        if (window.mzCheckout !== ck) return;
        ck.usdDoc = doc;
        ck.usd = mzCalcUsd(ck);
        mzRefreshMethodPrices();
    });
    mzOrdersState();
}

/** المدير علّم المنتج «انتهت الكمية» أو «غير متوفر» من الاستوديو: لا شراء (والخادم يرفضه أيضاً في createOrder). */
function mzUnavailableToast(item) {
    if (typeof showToast !== 'function') return;
    if (item.state === 'out') showToast('انتهت كمية هذا المنتج حاليًا', 'info');
    else showToast('هذا المنتج غير متوفر للشراء حاليًا', 'info');
}
function mzUnavailable(productId) {
    var lists = productId && typeof siteData !== 'undefined' && siteData ? Object.keys(siteData) : [];
    for (var i = 0; i < lists.length; i++) {
        var hit = (siteData[lists[i]] || []).filter(function (x) { return x && x.id === productId && x.state; })[0];
        if (hit) { mzUnavailableToast(hit); return true; }
    }
    return false;
}

/** يفتح نافذة الشراء لمنتج ومدة (من زر الشراء، أو بعد الدخول/التسجيل لطلب معلّق). */
function mzShowCheckout(p) {
    if (mzUnavailable(p.productId)) return;
    currentProduct = p.product;
    currentDuration = p.duration;
    var found = mzFindProductPlan(p.productId, p.planDuration);
    // نص المدة/السعر من بيانات الموقع الحالية: السعر ممكن تبدّل أثناء تسجيل الدخول
    // المدة تنعرض بالأشهر («12 شهر (سنة)» → «12 شهر»)، والمدة الأصلية تبقى في planDuration للمطابقة مع السيرفر
    if (found) currentDuration = (typeof window.mzDur === 'function' ? window.mzDur(found.plan.duration) : found.plan.duration) + ' - ' + found.plan.price;
    var foundKey = found && typeof _planDurationKey === 'function' ? _planDurationKey(found.plan.duration) : '';
    var ck = {
        productId: found ? p.productId : '',
        planDuration: found ? found.plan.duration : '',
        planKey: foundKey,
        sameKeyCount: foundKey ? (found.product.plans || []).filter(function (x) { return x && _planDurationKey(x.duration) === foundKey; }).length : 0,
        base: found && typeof _planPriceNumber === 'function' ? _planPriceNumber(found.plan.price) : null,
        bonus: found && typeof window.mzBonusMonths === 'function' ? window.mzBonusMonths(found.plan) : 0,
        override: {},
        isVip: !!p.isVip,
        product: p.product,
        duration: p.duration,
        cat: found ? found.cat : '',
        productName: found ? found.product.name : '',
        usdDoc: typeof window.mzUsdDocNow === 'function' ? window.mzUsdDocNow() : null,
        pricing: null,
        done: null
    };
    ck.usd = mzCalcUsd(ck);
    window.mzCheckout = ck;
    updatePaymentMethodsOptions(p.isVip);

    var user = getCurrentUser() || {};
    document.getElementById('modalProductName').innerText = currentProduct;
    document.getElementById('modalProductDuration').innerText = currentDuration;
    document.getElementById('checkoutUserName').innerText = (user.firstName || '') + ' ' + (user.lastName || '');
    document.getElementById('checkoutUserPhone').innerText = user.phone || '';
    document.getElementById('loggedInUserInfo').style.display = 'block';
    var doneBox = document.getElementById('checkoutOrderDone');
    if (doneBox) doneBox.style.display = 'none';
    var unBox = document.getElementById('checkoutUnconfirmed');
    if (unBox) unBox.style.display = 'none';
    var confirmBtn = document.getElementById('confirmOrderBtn');
    if (confirmBtn) confirmBtn.style.display = '';
    var methodGroup = document.getElementById('paymentMethodWrapper');
    if (methodGroup && methodGroup.parentElement) methodGroup.parentElement.style.display = '';
    mzPaintConfirmLabel();
    document.getElementById('checkoutModal').style.display = 'flex';
    mzLoadCheckoutPricing(ck);
}

/**
 * فتح نافذة الشراء
 * إذا لم يكن المستخدم مسجلاً، يتم اعتراض العملية وفتح نافذة التسجيل أولاً
 * @param {string} productName - اسم المنتج
 * @param {HTMLElement} btnElement - زر الشراء
 * @param {string} categoryKey - نوع التصنيف (اختياري: vip, iptv, smartApps)
 */
function openModal(productName, btnElement, categoryKey) {
    currentProduct = productName;

    // جلب المدة/السعر من العنصر السابق (select أو input hidden)
    var prev = btnElement ? btnElement.previousElementSibling : null;
    currentDuration = prev ? prev.value : '';

    // تحديد ما إذا كان المنتج من باقات VIP
    var isVip = (categoryKey === 'vip') ||
        (window.location.pathname.indexOf('vip') !== -1) ||
        (productName && (productName.toLowerCase().indexOf('vip') !== -1 || productName.indexOf('مانجو') !== -1 || productName.toLowerCase().indexOf('mango') !== -1));

    // رقم المنتج والمدة منفصلين (للطلب برقم من السيرفر)
    var ds = btnElement && btnElement.dataset ? btnElement.dataset : {};
    var purchase = {
        product: currentProduct, duration: currentDuration, isVip: isVip,
        productId: ds.pid || '', planDuration: ds.dur || ''
    };
    if (mzUnavailable(purchase.productId)) return;

    // تحديث خيارات طرق الدفع (استثناء الرصيد والكروت لـ VIP)
    updatePaymentMethodsOptions(isVip);

    // تغيير لون حواف صندوق إتمام الطلب بناءً على القسم
    var checkoutModalContent = document.querySelector('#checkoutModal .modal-content');
    if (checkoutModalContent) {
        checkoutModalContent.classList.remove('modal-smart', 'modal-vip');
        if (categoryKey === 'smartApps' || window.location.pathname.indexOf('smart') !== -1) {
            checkoutModalContent.classList.add('modal-smart');
        } else if (isVip) {
            checkoutModalContent.classList.add('modal-vip');
        }
    }

    // === اعتراض: التحقق من تسجيل الدخول عبر Firebase Auth ===
    if (!isUserLoggedIn()) {
        // حفظ عملية الشراء المعلقة لاستكمالها بعد التسجيل
        pendingPurchase = purchase;
        showToast('يجب تسجيل حسابك أولاً للمتابعة بالشراء', 'info');
        openLoginModal();
        return;
    }

    if (typeof logActivity === 'function') {
        logActivity({
            action: 'checkout_opened',
            category: 'order',
            severity: 'info',
            title: 'بدء طلب شراء: ' + currentProduct,
            details: { product: currentProduct, duration: currentDuration, isVip: isVip, productId: purchase.productId }
        });
    }

    mzShowCheckout(purchase);
}

/**
 * إغلاق نافذة الشراء
 */
function closeModal() {
    document.getElementById('checkoutModal').style.display = 'none';
}

// =============================================
// نظام المصادقة: تسجيل الدخول وإنشاء حساب جديد
// =============================================

/**
 * إظهار أو إخفاء الرقم السري عند الضغط على أيقونة العين
 * @param {string} inputId 
 * @param {HTMLElement} btnElement 
 */
function togglePasswordVisibility(inputId, btnElement) {
    var input = document.getElementById(inputId);
    if (!input) return;
    var icon = btnElement.querySelector('i');
    if (input.type === 'password') {
        input.type = 'text';
        if (icon) {
            icon.classList.remove('fa-eye');
            icon.classList.add('fa-eye-slash');
        }
    } else {
        input.type = 'password';
        if (icon) {
            icon.classList.remove('fa-eye-slash');
            icon.classList.add('fa-eye');
        }
    }
}

/**
 * التبديل بين واجهتي تسجيل الدخول وحساب جديد داخل النافذة المنبثقة
 * @param {'login'|'register'} tab 
 */
function switchAuthTab(tab) {
    var tabLogin = document.getElementById('tabLoginBtn');
    var tabReg = document.getElementById('tabRegisterBtn');
    var viewLogin = document.getElementById('loginView');
    var viewReg = document.getElementById('registerView');
    var lockoutBanner = document.getElementById('loginLockoutBanner');

    // مسح رسائل الخطأ عند التبديل
    if (typeof clearRegFieldErrors === 'function') clearRegFieldErrors();
    if (typeof closeCityPicker === 'function') closeCityPicker(false);
    if (typeof closeAgePicker === 'function') closeAgePicker(false);
    var errors = ['loginPhoneError', 'loginPasswordError', 'loginGeneralError', 'regPhoneError', 'regPasswordError', 'regPasswordConfirmError', 'regGeneralError'];
    errors.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) { el.style.display = 'none'; el.innerText = ''; }
    });

    if (tab === 'login') {
        if (tabLogin) tabLogin.classList.add('active');
        if (tabReg) tabReg.classList.remove('active');
        if (viewLogin) viewLogin.style.display = 'block';
        if (viewReg) viewReg.style.display = 'none';

        if (typeof checkDeviceLockout === 'function') {
            var lockStatus = checkDeviceLockout();
            if (lockStatus.isLocked && lockStatus.remainingSeconds > 0) {
                var btn = document.getElementById('confirmLoginBtn');
                startLockoutCountdown(lockStatus.remainingSeconds, null, btn, lockStatus.formattedDuration, lockStatus.tierIndex);
            }
        }

        setTimeout(function () {
            var input = document.getElementById('loginPhone');
            if (input && !input.disabled) input.focus();
        }, 50);
    } else {
        if (tabReg) tabReg.classList.add('active');
        if (tabLogin) tabLogin.classList.remove('active');
        if (viewReg) viewReg.style.display = 'block';
        if (viewLogin) viewLogin.style.display = 'none';
        if (lockoutBanner) lockoutBanner.style.display = 'none';

        setTimeout(function () {
            var input = document.getElementById('regFirstName');
            if (input) input.focus();
        }, 50);
    }
}
function openLoginModal(defaultTab) {
    var tab = defaultTab || 'login';

    // مسح جميع حقول الإدخال
    var fields = ['loginPhone', 'loginPassword', 'regFirstName', 'regLastName', 'regAge', 'regCity', 'regCityOther', 'regPhone', 'regPassword', 'regPasswordConfirm'];
    fields.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
    });
    setupRegistrationPickers();
    var ageLabel = document.getElementById('regAgeLabel');
    if (ageLabel) ageLabel.textContent = 'اختر عمرك';
    var ageBtn = document.getElementById('regAgeBtn');
    if (ageBtn) ageBtn.classList.remove('has-value');
    closeAgePicker(false);
    var cityLabel = document.getElementById('regCityLabel');
    if (cityLabel) cityLabel.textContent = 'اختر مدينتك';
    var cityBtn = document.getElementById('regCityBtn');
    if (cityBtn) cityBtn.classList.remove('has-value');
    var cityOtherWrap = document.getElementById('regCityOtherWrap');
    if (cityOtherWrap) cityOtherWrap.style.display = 'none';
    closeCityPicker(false);
    clearRegFieldErrors();

    // مسح رسائل الخطأ
    var errors = ['loginPhoneError', 'loginPasswordError', 'loginGeneralError', 'regPhoneError', 'regPasswordError', 'regPasswordConfirmError', 'regGeneralError'];
    errors.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) { el.style.display = 'none'; el.innerText = ''; }
    });

    var lockoutBanner = document.getElementById('loginLockoutBanner');
    if (lockoutBanner) lockoutBanner.style.display = 'none';

    switchAuthTab(tab);
    document.getElementById('loginModal').style.display = 'flex';

    // الفحص الفوري للحظر المؤقت عند فتح النافذة ومزامنته سحابياً
    if (tab === 'login') {
        if (typeof syncLockoutFromCloud === 'function') {
            syncLockoutFromCloud();
        }
        if (typeof checkDeviceLockout === 'function') {
            var lockStatus = checkDeviceLockout();
            if (lockStatus.isLocked && lockStatus.remainingSeconds > 0) {
                var btn = document.getElementById('confirmLoginBtn');
                startLockoutCountdown(lockStatus.remainingSeconds, null, btn, lockStatus.formattedDuration, lockStatus.tierIndex);
            }
        }
    }
}

/**
 * إغلاق نافذة المصادقة
 */
function closeLoginModal(opts) {
    var modal = document.getElementById('loginModal');
    if (modal) modal.style.display = 'none';
    try {
        // بعد نجاح الدخول/التسجيل تبقى علامة التوجيه للمشغل ليقرأها المتصل (كانت تُمسح قبل قراءتها
        // فلا ينتقل العميل للمشغل بعد الدخول). الإغلاق اليدوي وحده يلغيها.
        if (!(opts && opts.keepRedirect)) sessionStorage.removeItem('almezo_redirect_to_player');
        if (window.location.search && window.location.search.includes('auth_required')) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    } catch (e) { }
}

// إغلاق أي نافذة منبثقة عند النقر خارج المحتوى
window.addEventListener('click', function (event) {
    if (event.target.classList.contains('modal')) {
        event.target.style.display = 'none';
        try {
            sessionStorage.removeItem('almezo_redirect_to_player');
            if (window.location.search && window.location.search.includes('auth_required')) {
                window.history.replaceState({}, document.title, window.location.pathname);
            }
        } catch (e) { }
    }
    if (!event.target.closest('.custom-select-wrapper')) {
        var opts = document.getElementById('customSelectOptions');
        if (opts && opts.style.display === 'block') {
            opts.style.display = 'none';
        }
    }
});

// =============================================
// نظام المؤقت التنازلي للحظر المؤقت (Lockout Countdown)
// =============================================
var lockoutCountdownInterval = null;

function formatLockoutSeconds(seconds) {
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    if (m >= 60) {
        var h = Math.floor(m / 60);
        var remM = m % 60;
        return h + ' ساعة و ' + remM + ' دقيقة';
    }
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

function startLockoutCountdown(remainingSeconds, errEl, btn, formattedDuration, tierIndex, serverLock) {
    clearInterval(lockoutCountdownInterval);
    if (typeof listenToDeviceLockoutUpdates === 'function') listenToDeviceLockoutUpdates();
    var banner = document.getElementById('loginLockoutBanner');
    var current = serverLock || checkDeviceLockout();
    var deadline = Date.now() + remainingSeconds * 1000;
    var permanent = !!(current.permanent || current.isPermanent);
    ['loginPhone', 'loginPassword'].forEach(function (id) {
        var input = document.getElementById(id);
        if (input) input.disabled = true;
    });
    var error = document.getElementById('loginGeneralError');
    if (error) error.style.display = 'none';
    if (btn) btn.disabled = true;
    if (!banner) return;
    banner.style.display = 'block';
    banner.innerHTML = '<div class="lockout-notice"><strong></strong><div class="lockout-explanation"></div>' +
        '<b dir="ltr" class="lockout-time"></b><div class="lockout-code"></div>' +
        '<button type="button" class="lockout-check">تحقق من رفع الحظر</button>' +
        '<div role="status" class="lockout-result"></div></div>';
    var title = banner.querySelector('strong');
    var clock = banner.querySelector('.lockout-time');
    var check = banner.querySelector('.lockout-check');
    var status = banner.querySelector('.lockout-result');
    var network = current.lockScope === 'network';
    title.textContent = permanent ? 'حظر إداري دائم' : network ? 'حظر مؤقت على الشبكة' :
        'حظر الدخول المؤقت · المستوى ' + ((tierIndex || 0) + 1);
    banner.querySelector('.lockout-explanation').textContent = permanent ? 'تواصل مع الإدارة لمراجعة الحظر.' :
        'تكررت محاولات الدخول الخاطئة. انتظر انتهاء العداد أو تواصل مع الإدارة.';
    banner.querySelector('.lockout-code').textContent = !permanent && current.caseCode ? 'رقم الحالة ' + current.caseCode : '';
    check.hidden = permanent;
    check.onclick = async function () {
        check.disabled = true;
        status.textContent = 'جارٍ التحقق…';
        var state = await refreshLoginLock();
        if (!check.isConnected) return;
        status.textContent = !state ? 'تعذّر الاتصال. حاول مجدداً.' :
            state.lockScope === 'network' ? 'ما زال الحظر سارياً على الشبكة.' : 'ما زال الحظر سارياً.';
        check.disabled = false;
    };
    function tick() {
        var seconds = Math.ceil((deadline - Date.now()) / 1000);
        if (seconds <= 0) {
            unlockUiImmediately(false);
            banner.style.display = 'block';
            banner.textContent = 'انتهت مدة الانتظار. يمكنك إعادة المحاولة.';
            return;
        }
        clock.textContent = formatLockoutSeconds(seconds);
        if (btn) btn.textContent = 'محظور مؤقتاً';
    }
    lockoutCountdownInterval = null;
    if (permanent) {
        if (btn) btn.textContent = 'حظر إداري';
        return;
    }
    lockoutCountdownInterval = setInterval(tick, 1000);
    tick();
}

// =============================================
// معالجة تسجيل الدخول عبر Firebase Authentication
// =============================================

/**
 * يحوّل كود خطأ Firebase Auth إلى رسالة خطأ بالعربية
 * @param {string} code - كود الخطأ من Firebase (مثل 'auth/user-not-found')
 * @returns {string} رسالة خطأ بالعربية
 */
function getAuthErrorMessage(code) {
    switch (code) {
        case 'auth/user-not-found':
        case 'auth/wrong-password':
        case 'auth/invalid-credential':
            return '❌ هناك خطأ في رقم الهاتف أو الرقم السري.';
        case 'auth/too-many-requests':
            return '⏳ محاولات كثيرة متتالية. انتظر بضع دقائق ثم حاول مجدداً.';
        case 'auth/weak-password':
            return '❌ الرقم السري ضعيف، استعمل 6 خانات على الأقل.';
        case 'auth/invalid-email':
            return '❌ صيغة رقم الهاتف غير صالحة.';
        case 'auth/user-disabled':
            return '⚠️ تم تعطيل هذا الحساب. يرجى التواصل مع الإدارة.';
        case 'auth/network-request-failed':
            return '❌ تعذر الاتصال بالشبكة. يرجى التحقق من اتصال الإنترنت.';
        default:
            return '❌ هناك خطأ في رقم الهاتف أو الرقم السري.';
    }
}

// =============================================
// تحليل محاولات الدخول الفاشلة (Failed Attempt Forensics)
// =============================================
/**
 * يحوّل محاولة دخول فاشلة إلى وصف يُمكّن المدير من الحكم:
 * هل هذا عميل نسي كلمته، أم شخص يتلاعب ويجرّب عشوائياً؟
 *
 * ملاحظة مقصودة: كلمة السر المُدخَلة **لا تُسجَّل نصاً أبداً**. المستخدمون يعيدون
 * استخدام كلمات سرهم في بريدهم ومصارفهم، وتسجيلها نصاً في Firestore يجعل سجل
 * الرصد نفسه أخطر من أي هجوم. المُسجَّل هو بصمة غير قابلة للعكس + خصائص الشكل،
 * وهي تجيب على سؤال "يتلاعب أم لا؟" بدقة أعلى من قراءة النص، لأن الحكم يأتي من
 * نمط المحاولات المتتالية لا من كلمة واحدة.
 * المعرّف (رقم الهاتف / اسم المستخدم) يُسجَّل كما كُتب حرفياً — فهو ليس سراً.
 *
 * حدود هذا التحليل (مقصودة وموثّقة): يعمل في متصفح صاحب المحاولة، فهو تقدير لمن يستخدم
 * نموذج الدخول فقط. مهاجم بسكربت يستدعي Firebase Auth مباشرة لا يمرّ به أصلاً، ويستطيع
 * إرسال حقول pw* مزوّرة عبر logEvent. لذلك الأحكام "تقدير المتصفح" لا دليل قاطع،
 * والحماية الحقيقية هي loginGuard في السيرفر وحدود Firebase Auth نفسها.
 */
// كل ما يلي داخل closure: لا يُصدَّر إلى window إلا الدالتان في آخره. كانت pwLastAttempt
// متغيّراً عاماً، فكان window.pwLastAttempt.get() يعيد آخر كلمة سر لأي سكربت في الصفحة.
(function () {
var PW_COMMON_LIST = [
    '123456', '1234567', '12345678', '123456789', '1234567890', '000000', '111111',
    '123123', '121212', 'password', 'password1', 'qwerty', 'qwerty123', 'abc123',
    'admin', 'admin123', 'root', '1q2w3e4r', 'iloveyou', 'welcome', 'letmein',
    'libya', 'almezo', 'almezo123', '11223344', '12341234', 'asdasd', 'asdfgh', 'zxcvbn'
];

/**
 * آخر كلمة سر مُدخَلة — تُستخدم فقط لمعرفة "هل هذه تعديل بسيط على السابقة؟"، وهو ما يميّز
 * عميلاً ينسى كلمته (Ahmed2019 ← Ahmed2020) عن مخمّن. بدونها يظهر العميل الناسي كمخمّن.
 * محفوظة داخل closure لا على window: المتغيّر العام كان يُقرأ من أي سكربت في الصفحة
 * (والصفحات تحمّل سكربتات من CDN خارجي). تُمسح بعد 3 دقائق وعند نجاح الدخول،
 * ولا تُكتب لقرص ولا تُرسل لأي مكان.
 */
var pwLastAttempt = (function () {
    var value = null, timer = null;
    function clear() { value = null; if (timer) { clearTimeout(timer); timer = null; } }
    return {
        get: function () { return value; },
        set: function (v) {
            value = v;
            if (timer) clearTimeout(timer);
            timer = setTimeout(clear, 3 * 60 * 1000);
        },
        clear: clear
    };
})();

/** مسافة تعديل (Levenshtein) مبتورة: تكفي لمعرفة "هل هذه تعديل بسيط على السابقة؟" */
function pwEditDistance(a, b) {
    if (a === b) return 0;
    if (!a || !b) return Math.max((a || '').length, (b || '').length);
    if (Math.abs(a.length - b.length) > 4) return 99;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
        cur[0] = i;
        for (j = 1; j <= b.length; j++) {
            cur[j] = Math.min(
                prev[j] + 1,
                cur[j - 1] + 1,
                prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)
            );
        }
        for (j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    return prev[b.length];
}

/** بصمة غير قابلة للعكس للمحاولة، لكشف تكرار نفس الكلمة دون معرفة نصها. */
async function pwFingerprint(pw) {
    try {
        if (!window.crypto || !window.crypto.subtle || typeof TextEncoder === 'undefined') return '';
        var data = new TextEncoder().encode('almezo_attempt_v1::' + pw);
        var buf = await window.crypto.subtle.digest('SHA-256', data);
        var arr = Array.from(new Uint8Array(buf)).slice(0, 5);
        return arr.map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    } catch (e) {
        // بلا crypto لا نلجأ لتعمية ضعيفة: نتخلى عن البصمة بدلاً من تسريب الكلمة
        return '';
    }
}

/** هل الإدخال ضرب متسلسل/متكرر على الكيبورد؟ */
function pwIsKeyboardMash(pw) {
    if (!pw || pw.length < 4) return false;
    var low = pw.toLowerCase();
    if (/^(.)\1+$/.test(low)) return true;                       // aaaaaa / 111111
    if (/^(..?.?)\1{1,}$/.test(low) && low.length >= 6) return true; // asdasd / 123123
    var rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];
    for (var r = 0; r < rows.length; r++) {
        for (var k = 0; k + 4 <= rows[r].length; k++) {
            var seg = rows[r].substr(k, 4);
            if (low.indexOf(seg) !== -1) return true;
            if (low.indexOf(seg.split('').reverse().join('')) !== -1) return true;
        }
    }
    return false;
}

/**
 * يعيد وصفاً جاهزاً للعرض في الرادار الأمني.
 * @returns {Promise<Object>} حقول تُدمج مباشرة في details الخاص بـ logActivity
 */
async function analyzeLoginAttempt(password, phone) {
    var pw = String(password == null ? '' : password);
    var out = {};

    if (!pw) {
        out.pwProfile = 'لم يُدخل أي كلمة سر (الحقل فارغ)';
        out.pwVerdict = 'حقل فارغ — ضغط الزر دون كتابة';
        out.pwVerdictLevel = 'normal';
        return out;
    }

    var hasDigit = /[0-9]/.test(pw);
    var hasLower = /[a-z]/.test(pw);
    var hasUpper = /[A-Z]/.test(pw);
    var hasArabic = /[؀-ۿ]/.test(pw);
    var hasSymbol = /[^A-Za-z0-9؀-ۿ]/.test(pw);

    var kinds = [];
    if (hasDigit) kinds.push('أرقام');
    if (hasLower || hasUpper) kinds.push('حروف إنجليزية');
    if (hasArabic) kinds.push('حروف عربية');
    if (hasSymbol) kinds.push('رموز');

    out.pwLen = pw.length;
    out.pwKinds = kinds.join(' + ') || 'غير معروف';
    out.pwProfile = pw.length + ' خانة (' + out.pwKinds + ')';

    var fp = await pwFingerprint(pw);
    if (fp) out.pwFingerprint = fp;

    // سجل بصمات المحاولات السابقة لنفس المعرّف داخل هذه الجلسة
    var histKey = 'almezo_pw_attempts_' + (phone || 'unknown');
    var history = [];
    try {
        history = JSON.parse(sessionStorage.getItem(histKey) || '[]');
        if (!Array.isArray(history)) history = [];
    } catch (e) { history = [] }

    var repeatCount = fp ? history.filter(function (h) { return h.fp === fp; }).length : 0;
    var distinctCount = 0;
    try {
        distinctCount = Object.keys(history.reduce(function (acc, h) { acc[h.fp || h.len] = 1; return acc; }, {})).length;
    } catch (e) { distinctCount = history.length }

    out.pwAttemptNo = history.length + 1;
    if (repeatCount > 0) out.pwRepeatedSameValue = repeatCount + 1;

    // تشابه مع المحاولة السابقة مباشرة (نص المحاولة السابقة موجود في الذاكرة فقط)
    var prevPlain = pwLastAttempt.get();
    if (prevPlain) {
        var dist = pwEditDistance(pw, prevPlain);
        if (dist > 0 && dist <= 3) out.pwVariationOfPrev = true;
    }

    var isCommon = PW_COMMON_LIST.indexOf(pw.toLowerCase()) !== -1;
    var isMash = pwIsKeyboardMash(pw);
    // كم محاولة سابقة (بكلمات مختلفة) كانت شائعة أو عبثاً على الكيبورد؟ التصعيد لـ"هجوم"
    // يحتاج تتابعاً: كثير من العملاء كلمة سرهم الحقيقية 123456، فمحاولة واحدة بها ليست دليلاً.
    var priorWeakDistinct = history.filter(function (h) { return h.weak && h.fp !== fp; }).length;
    var equalsPhone = !!(phone && (pw === phone || pw === String(phone).replace(/^0/, '')));

    if (isCommon) out.pwCommonList = true;
    if (isMash) out.pwKeyboardMash = true;
    if (equalsPhone) out.pwEqualsPhone = true;

    // ------- الحكم النهائي -------
    // الترتيب مقصود: الأخص قبل الأعم. رقم الهاتف يُفحص أولاً لأن أي رقم يحتوي
    // بطبيعته متتاليات مثل "1234" فيُصنَّف خطأً كضرب عشوائي على صف الأرقام.
    if (equalsPhone) {
        out.pwVerdict = 'أدخل رقم الهاتف نفسه ككلمة سر — أقرب للتخمين';
        out.pwVerdictLevel = 'suspicious';
    } else if ((isCommon || isMash) && priorWeakDistinct >= 1) {
        out.pwVerdict = 'يجرّب كلمات شائعة/متسلسلة مختلفة واحدة تلو الأخرى (' + (priorWeakDistinct + 1) + ') — نمط تخمين';
        out.pwVerdictLevel = 'attack';
    } else if (isCommon) {
        out.pwVerdict = 'كلمة شائعة جداً — قد تكون كلمة العميل الضعيفة فعلاً، والتكرار بكلمات أخرى شائعة هو الدليل';
        out.pwVerdictLevel = 'suspicious';
    } else if (isMash) {
        out.pwVerdict = 'نمط متسلسل على الكيبورد — قد يكون عبثاً أو كلمة ضعيفة حقيقية';
        out.pwVerdictLevel = 'suspicious';
    } else if (repeatCount > 0) {
        out.pwVerdict = 'يعيد إدخال نفس الكلمة (' + (repeatCount + 1) + ' مرات) — سلوك عميل يظن أنها صحيحة';
        out.pwVerdictLevel = 'normal';
    } else if (out.pwVariationOfPrev) {
        out.pwVerdict = 'تعديل بسيط على محاولته السابقة — سلوك عميل ينسى كلمته';
        out.pwVerdictLevel = 'normal';
    } else if (distinctCount >= 4) {
        out.pwVerdict = 'كلمات مختلفة تماماً في كل محاولة (' + (distinctCount + 1) + ') — تخمين متسلسل';
        out.pwVerdictLevel = 'attack';
    } else if (distinctCount >= 2) {
        // العميل الحقيقي يجرّب كلماته القديمة (2-3 كلمات) قبل أن يتذكر — هذا وحده ليس هجوماً
        out.pwVerdict = 'جرّب ' + (distinctCount + 1) + ' كلمات مختلفة — قد يجرّب كلماته القديمة، أو يخمّن';
        out.pwVerdictLevel = 'suspicious';
    } else if (pw.length < 6) {
        out.pwVerdict = 'إدخال قصير جداً — غالباً خطأ كتابة أو عبث';
        out.pwVerdictLevel = 'suspicious';
    } else {
        out.pwVerdict = (history.length ? 'كلمة معقولة — الأرجح خطأ عميل' : 'محاولة واحدة بكلمة معقولة — الأرجح خطأ عميل');
        out.pwVerdictLevel = 'normal';
    }

    // تحديث السجل (بصمات وأطوال فقط — لا نص)
    try {
        history.push({ fp: fp, len: pw.length, weak: !!(isCommon || isMash), at: Date.now() });
        sessionStorage.setItem(histKey, JSON.stringify(history.slice(-12)));
    } catch (e) { }
    pwLastAttempt.set(pw);

    return out;
}

/** بعد نجاح الدخول: لا سبب لإبقاء أي أثر للمحاولات السابقة. */
function resetLoginAttemptForensics(phone) {
    pwLastAttempt.clear();
    try { sessionStorage.removeItem('almezo_pw_attempts_' + (phone || 'unknown')); } catch (e) { }
}

window.analyzeLoginAttempt = analyzeLoginAttempt;
window.resetLoginAttemptForensics = resetLoginAttemptForensics;
})();

/**
 * معالج زر تسجيل الدخول
 */
async function handleLogin() {
    var phone = toLatinDigits(document.getElementById('loginPhone').value).trim().replace(/\s+/g, '');
    var password = document.getElementById('loginPassword').value.trim();
    var errEl = document.getElementById('loginGeneralError');
    var phoneErrEl = document.getElementById('loginPhoneError');
    var passErrEl = document.getElementById('loginPasswordError');
    var btn = document.getElementById('confirmLoginBtn');
    var bannerEl = document.getElementById('loginLockoutBanner');

    if (errEl) { errEl.style.display = 'none'; errEl.innerText = ''; }
    if (phoneErrEl) { phoneErrEl.style.display = 'none'; phoneErrEl.innerText = ''; }
    if (passErrEl) { passErrEl.style.display = 'none'; passErrEl.innerText = ''; }

    // 1. الفحص الاستباقي للحظر: السيرفر هو المرجع (يشمل الجهاز والـIP والرقم)
    if (typeof serverLoginGuard === 'function') {
        var serverState = await serverLoginGuard('check', phone);
        if (serverState && serverState.locked && serverState.remainingSeconds > 0) {
            startLockoutCountdown(serverState.remainingSeconds, errEl, btn, serverState.formattedDuration, serverState.tierIndex || 0, serverState);
            showToast('⛔ الجهاز محظور مؤقتاً من تسجيل الدخول متبقي: ' + formatLockoutSeconds(serverState.remainingSeconds), 'error', 4000);
            return;
        }
    }
    if (typeof checkDeviceLockout === 'function') {
        var lockStatus = checkDeviceLockout();
        if (lockStatus.isLocked && lockStatus.remainingSeconds > 0) {
            startLockoutCountdown(lockStatus.remainingSeconds, errEl, btn, lockStatus.formattedDuration, lockStatus.tierIndex);
            showToast('⛔ الجهاز محظور مؤقتاً من تسجيل الدخول متبقي: ' + formatLockoutSeconds(lockStatus.remainingSeconds), 'error', 4000);

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'lockout_attempt',
                    category: 'security',
                    severity: 'danger',
                    title: '⛔ محاولة دخول أثناء سريان الحظر المؤقت',
                    details: {
                        attemptedPhone: phone || 'غير مدخل',
                        remainingSeconds: lockStatus.remainingSeconds,
                        formattedDuration: lockStatus.formattedDuration,
                        tier: (lockStatus.tierIndex || 0) + 1
                    },
                    userOverride: { phone: phone || '', name: 'محاولة أثناء الحظر' }
                });
            }
            return;
        } else {
            if (bannerEl) {
                bannerEl.style.display = 'none';
                bannerEl.innerHTML = '';
            }
        }
    }

    // تحليل ما أدخله صاحب المحاولة فعلياً، ليظهر في الرادار الأمني
    var attemptMeta = {};
    try {
        attemptMeta = await analyzeLoginAttempt(password, phone);
    } catch (e) { attemptMeta = {} }

    // أخطاء الصيغة (رقم ناقص أو يبدأ بـ 218، رقم سري أقصر من 6) تُعرض فقط ولا تُحسب محاولة خاطئة:
    // لم يُجرَّب أي رقم سري على السيرفر. كانت ثلاثة أخطاء كتابة تحظر جهاز العميل وتظهر في غرفة
    // المراقبة كتخمين كلمة مرور. الحظر للمحاولات الحقيقية المرفوضة من Firebase أدناه.
    var phoneResult = validateLibyanNumber(phone);
    if (!phoneResult.valid) {
        phoneErrEl.innerText = phoneResult.error;
        phoneErrEl.style.display = 'block';
        return;
    }

    var passResult = validatePassword(password);
    if (!passResult.valid) {
        passErrEl.innerText = passResult.error;
        passErrEl.style.display = 'block';
        return;
    }

    var originalText = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري التحقق...';
    btn.disabled = true;

    try {
        // === تسجيل الدخول عبر Firebase Auth ===
        // يستخدم رقم الهاتف كبريد اصطناعي داخلياً (phoneToSyntheticEmail في firebase-config.js)
        // دخول برقم سري كتبه صاحبه الآن: إصدار الجلسة المحفوظ من دخول سابق لا معنى له، وكان يطرده
        // فوراً برسالة "تغيّرت كلمة المرور من جهاز آخر" إن تغيّر الرقم منذ آخر مرة (من جهاز آخر أو
        // برقم مؤقت من الإدارة). المستمع يتبنّى إصدار السيرفر الحالي عند أول قراءة
        try { localStorage.removeItem('almezo_auth_version'); } catch (e) { }
        if (typeof mzNoteLoginPassword === 'function') mzNoteLoginPassword(password);
        var firebaseUser = await loginWithFirebaseAuth(phone, password);

        // جلب الملف الشخصي من Firestore مباشرةً لتحديث الواجهة فوراً
        var profile = await fetchUserProfile(firebaseUser.uid);
        if (profile) {
            currentAuthUser = profile;
        } else {
            currentAuthUser = { uid: firebaseUser.uid, phone: phone };
        }

        // تسجيل وقت الدخول لحماية الجلسة من الطرد الكاذب على الأجهزة البطيئة والشاشات
        try {
            var nowStr = String(Date.now());
            localStorage.setItem('almezo_last_login_time', nowStr);
            sessionStorage.setItem('almezo_last_login_time', nowStr);
        } catch (e) { }

        // تصفير الحظر والمحاولات الفاشلة عند النجاح (محلياً وفي السيرفر)
        if (typeof resetDeviceLockout === 'function') {
            resetDeviceLockout();
        }
        if (typeof serverLoginGuard === 'function') serverLoginGuard('success', phone);
        if (typeof resetLoginAttemptForensics === 'function') resetLoginAttemptForensics(phone);
        if (lockoutCountdownInterval) {
            clearInterval(lockoutCountdownInterval);
            lockoutCountdownInterval = null;
        }
        try { sessionStorage.removeItem('almezo_failed_login_' + phone); } catch (e) { }

        if (typeof logActivity === 'function') {
            logActivity({
                action: 'login_success',
                category: 'auth',
                severity: 'success',
                title: 'تسجيل دخول ناجح: ' + (currentAuthUser.firstName || phone),
                details: { phone: phone, role: currentAuthUser.role || (currentAuthUser.uid === ADMIN_UID ? 'admin' : 'customer') }
            });
        }

        // تحديث الهيدر وإغلاق النافذة
        updateHeaderLoginState();
        closeLoginModal({ keepRedirect: true });
        // الزر كان يبقى "جاري التحقق..." ومعطلاً بعد النجاح، فيتعطل الدخول التالي في نفس الصفحة
        // (خروج ثم دخول بحساب آخر دون إعادة تحميل)
        btn.innerHTML = originalText;
        btn.disabled = false;

        var firstName = (currentAuthUser && currentAuthUser.firstName) ? currentAuthUser.firstName : 'بك';
        showToast('مرحباً بعودتك ' + firstName + '! 👋 تم تسجيل الدخول بنجاح', 'success');

        // التوجيه التلقائي إلى مشغل الميزو إذا كان الطلب قادماً منه
        if (sessionStorage.getItem('almezo_redirect_to_player') === '1') {
            sessionStorage.removeItem('almezo_redirect_to_player');
            setTimeout(function () {
                window.location.href = 'player.html';
            }, 600);
            return;
        }
        if (pendingPurchase) {
            setTimeout(function () {
                // المنتج انحذف أثناء الانتظار (renderDetails صفّر الطلب): ما نفتحوش نافذة شراء له
                if (!pendingPurchase) return;
                var purchase = pendingPurchase;
                pendingPurchase = null;
                mzShowCheckout(purchase);
            }, 1000);
        }

        // === استكمال طلب الحساب التجريبي المعلق إن وجد ===
        if (pendingTrial) {
            setTimeout(function () {
                var trial = pendingTrial;
                if (!trial) return;
                pendingTrial = null;
                if (typeof requestTrial === 'function') {
                    requestTrial(trial.serverName, trial.categoryKey);
                }
            }, 800);
        }

    } catch (error) {
        btn.innerHTML = originalText;
        btn.disabled = false;

        var errorCode = error ? error.code : '';
        console.warn('⚠️ خطأ تسجيل الدخول (Firebase Auth):', errorCode, error.message);

        // 1. إذا كان الخطأ انقطاع اتصال أو شبكة
        if (errorCode === 'auth/network-request-failed') {
            errEl.innerHTML = '<span style="color:#ff5252; font-size:0.92rem; font-weight:bold; display:inline-block; margin-top:4px;"><i class="fas fa-wifi"></i> تعذر الاتصال بالخادم. يرجى التحقق من اتصال الإنترنت.</span>';
            errEl.style.display = 'block';
            return;
        }

        // حساب أوقفه المدير: ليس خطأ كلمة سر، فلا يُحسب محاولة ولا يُحظر جهازه
        if (errorCode === 'auth/user-disabled') {
            errEl.innerHTML = '<span style="color:#ff5252; font-size:0.92rem; font-weight:bold; display:inline-block; margin-top:4px;"><i class="fas fa-user-lock"></i> تم إيقاف هذا الحساب. يرجى التواصل مع الإدارة.</span>';
            errEl.style.display = 'block';
            return;
        }
        // حماية Firebase المؤقتة من كثرة الطلبات: انتظار فقط، لا محاولة خاطئة
        if (errorCode === 'auth/too-many-requests') {
            errEl.innerHTML = '<span style="color:#ffb74d; font-size:0.92rem; font-weight:bold; display:inline-block; margin-top:4px;"><i class="fas fa-hourglass-half"></i> محاولات كثيرة متتالية على هذا الحساب. انتظر بضع دقائق ثم حاول مجدداً.</span>';
            errEl.style.display = 'block';
            return;
        }

        // 2. إذا كان الحساب غير مسجل أصلاً في النظام
        if (errorCode === 'auth/user-not-found') {
            errEl.innerHTML = '<span style="color:#ff5252; font-size:0.92rem; font-weight:bold; display:inline-block; margin-top:4px;"><i class="fas fa-user-times"></i> هذا الرقم غير مسجل لدينا. يمكنك إنشاء حساب جديد أولاً.</span>';
            errEl.style.display = 'block';
            return;
        }

        // 3. في حالة كلمة المرور الخاطئة أو البيانات غير المطابقة (Wrong Password / Invalid Credential)
        var lockResult = { lockedNow: false, attempts: 1, remainingAttempts: 2, tierIndex: 0, formattedDuration: 'دقيقة واحدة', durationSeconds: 60, remainingSeconds: 60 };
        if (typeof recordFailedAttemptAndLockout === 'function') {
            lockResult = recordFailedAttemptAndLockout(phone);
        }
        if (typeof serverLoginGuard === 'function') {
            var srv = await serverLoginGuard('fail', phone);
            if (srv) lockResult = Object.assign(lockResult, srv, { lockedNow: !!srv.locked });
        }

        if (lockResult.lockedNow) {
                if (lockResult.permanent || (srv && srv.locked && !srv.lockedNow)) {
                    startLockoutCountdown(lockResult.remainingSeconds, errEl, btn, lockResult.formattedDuration, lockResult.tierIndex, lockResult);
                    return;
                }
            // تفعيل الحظر المؤقت مع العداد التنازلي الحي
            startLockoutCountdown(lockResult.remainingSeconds, errEl, btn, lockResult.formattedDuration, lockResult.tierIndex, lockResult);

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'client_locked_out',
                    category: 'security',
                    severity: 'danger',
                    title: '🚨 حظر أمني مؤقت (' + lockResult.formattedDuration + ') لـ ' + phone,
                    details: Object.assign({
                        attemptedPhone: phone,
                        caseCode: lockResult.caseCode || '',
                        lockScope: lockResult.lockScope || '',
                        attempts: 3,
                        tier: lockResult.tierIndex + 1,
                        durationSeconds: lockResult.durationSeconds,
                        formattedDuration: lockResult.formattedDuration,
                        reason: 'تخمين كلمة مرور (Brute-Force)'
                    }, attemptMeta),
                    userOverride: { phone: phone, name: 'جهاز محظور لـ ' + phone }
                });
            }
            showToast('🚨 تم حظر تسجيل الدخول مؤقتاً لمدة ' + lockResult.formattedDuration + '', 'error', 5000);
        } else {
            // إظهار رسالة الخطأ والمحاولات المتبقية
            errEl.innerHTML = '<span style="color:#ff5252; font-size:0.92rem; font-weight:bold;"><i class="fas fa-times-circle"></i> هناك خطأ في رقم الهاتف أو الرقم السري.</span><br><span style="color:#ffb74d; font-size:0.88rem; font-weight:bold; display:inline-block; margin-top:5px;"><i class="fas fa-exclamation-triangle"></i> متبقي لديك (' + lockResult.remainingAttempts + ') محاولة قبل الحظر المؤقت.</span><br><span style="color:#94a3b8; font-size:0.85rem; display:inline-block; margin-top:5px;">ليس لديك حساب بهذا الرقم؟ اضغط «إنشاء حساب جديد».</span>';
            errEl.style.display = 'block';

            var lockoutBanner = document.getElementById('loginLockoutBanner');
            if (lockoutBanner) {
                lockoutBanner.style.display = 'none';
                lockoutBanner.innerHTML = '';
            }

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'login_failed',
                    category: 'security',
                    severity: 'danger',
                    title: '⚠️ محاولة دخول بكلمة سر خاطئة (المحاولة ' + lockResult.attempts + ' من 3)',
                    details: Object.assign({
                        attemptedPhone: phone,
                        attempts: lockResult.attempts,
                        remainingAttempts: lockResult.remainingAttempts,
                        errorCode: errorCode,
                        reason: 'كلمة سر غير صحيحة'
                    }, attemptMeta),
                    userOverride: { phone: phone, name: 'محاولة دخول لـ ' + phone }
                });
            }
        }
    }
}

// =============================================
// معالجة تسجيل حساب جديد عبر Firebase Authentication
// =============================================


// =============================================
// نموذج التسجيل: قائمة العمر وقائمة مدن ليبيا
// =============================================
// مدن ليبيا مرتبة من الأشهر (حسب عدد السكان والشهرة) إلى الأقل، ثم "مدينة أخرى" لمن لم يجد مدينته.
var LIBYA_CITIES = [
    'طرابلس', 'بنغازي', 'مصراتة', 'الزاوية', 'البيضاء', 'زليتن', 'الخمس', 'سبها', 'طبرق', 'غريان',
    'ترهونة', 'صبراتة', 'درنة', 'سرت', 'أجدابيا', 'زوارة', 'المرج', 'بني وليد', 'تاجوراء', 'جنزور',
    'الزنتان', 'صرمان', 'العجيلات', 'مسلاتة', 'يفرن', 'نالوت', 'الجميل', 'رقدالين', 'القره بوللي', 'قصر الأخيار',
    'العزيزية', 'السواني', 'قصر بن غشير', 'ورشفانة', 'الماية', 'جادو', 'الرجبان', 'كاباو', 'الأصابعة', 'مزدة',
    'تيجي', 'بدر', 'غدامس', 'درج', 'القلعة', 'ككلة', 'الرياينة', 'الرحيبات', 'بئر الغنم', 'الحرابة',
    'أبوكماش', 'زلطن', 'رأس اجدير', 'تاورغاء', 'الشويرف', 'القريات', 'هون', 'ودان', 'سوكنة', 'زلة',
    'الفقهاء', 'مرادة', 'أوباري', 'مرزق', 'غات', 'براك الشاطئ', 'إدري', 'القرضة', 'تمنهنت', 'سمنو',
    'الزيغن', 'تراغن', 'أم الأرانب', 'القطرون', 'مجدول', 'زويلة', 'تمسة', 'الغريفة', 'جرمة', 'تساوة',
    'الكفرة', 'تازربو', 'ربيانة', 'جالو', 'أوجلة', 'جخرة', 'مرادة', 'البريقة', 'راس لانوف', 'بن جواد',
    'النوفلية', 'الجغبوب', 'القبة', 'شحات', 'سوسة', 'الأبرق', 'مسة', 'قندولة', 'توكرة', 'العقورية',
    'قمينس', 'سلوق', 'الأبيار', 'الرجمة', 'سيدي خليفة', 'بطة', 'عين مارة', 'مرتوبة', 'أم الرزم', 'التميمي',
    'امساعد', 'البردي', 'كمبوت', 'الجبل الأخضر', 'الجفرة', 'الشاطئ', 'وادي الحياة', 'وادي عتبة', 'البوانيس'
].filter(function (c, i, a) { return a.indexOf(c) === i; });
var OTHER_CITY = 'مدينة أخرى';

function toLatinDigits(s) {
    return String(s == null ? '' : s)
        .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
        .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
}

function normalizeCityText(s) {
    return String(s || '').trim().toLowerCase()
        .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ');
}

/** قائمة العمر: عرض شبكة أزرار متوافقة 100% مع الريموت والشاشات (12 إلى 80 سنة) */
function renderAgeList() {
    var list = document.getElementById('regAgeList');
    if (!list) return;
    var year = new Date().getFullYear();
    var html = '';
    for (var age = 12; age <= 80; age++) {
        html += '<button type="button" class="city-option age-option" data-age="' + age + '">' + age + ' سنة <span style="font-size:0.75rem; opacity:0.75; display:block;">(' + (year - age) + ')</span></button>';
    }
    list.innerHTML = html;
}

function openAgePicker() {
    closeCityPicker(false);
    var panel = document.getElementById('regAgePanel');
    if (!panel) return;
    renderAgeList();
    panel.style.display = 'block';
    panel.classList.add('open');
    var currentAge = (document.getElementById('regAge') || {}).value;
    var target = currentAge ? panel.querySelector('[data-age="' + currentAge + '"]') : panel.querySelector('.age-option');
    if (target) setTimeout(function () { try { target.focus(); } catch (e) { } }, 30);
}

function closeAgePicker(focusBack) {
    var panel = document.getElementById('regAgePanel');
    if (panel) {
        panel.classList.remove('open');
        panel.style.display = 'none';
    }
    if (focusBack) {
        var btn = document.getElementById('regAgeBtn');
        if (btn) try { btn.focus(); } catch (e) { }
    }
}

function selectAge(age) {
    var hidden = document.getElementById('regAge');
    var label = document.getElementById('regAgeLabel');
    var btn = document.getElementById('regAgeBtn');
    if (!hidden) return;
    var year = new Date().getFullYear();
    hidden.value = age;
    if (label) label.textContent = age + ' سنة (' + (year - age) + ')';
    if (btn) btn.classList.add('has-value');
    var err = document.getElementById('regAgeError');
    if (err) { err.style.display = 'none'; err.innerText = ''; }
    closeAgePicker(true);
}

function renderCityList(filter) {
    var list = document.getElementById('regCityList');
    if (!list) return;
    var q = normalizeCityText(filter);
    var cities = LIBYA_CITIES.filter(function (c) { return !q || normalizeCityText(c).indexOf(q) !== -1; });
    var html = cities.map(function (c) {
        return '<button type="button" class="city-option" data-city="' + c + '">' + c + '</button>';
    }).join('');
    html += '<button type="button" class="city-option city-option-other" data-city="' + OTHER_CITY + '"><i class="fas fa-pen"></i> ' + OTHER_CITY + '</button>';
    if (!cities.length) html = '<div class="city-empty">لا توجد مدينة بهذا الاسم</div>' + html;
    list.innerHTML = html;
}

function openCityPicker() {
    closeAgePicker(false);
    var panel = document.getElementById('regCityPanel');
    if (!panel) return;
    var search = document.getElementById('regCitySearch');
    if (search) search.value = '';
    renderCityList('');
    panel.classList.add('open');
    var first = panel.querySelector('.city-option');
    // التركيز على أول مدينة (لا على البحث) حتى لا يفتح الكيبورد تلقائياً على الهاتف والتلفاز
    if (first) setTimeout(function () { try { first.focus(); } catch (e) { } }, 30);
}

function closeCityPicker(focusBack) {
    var panel = document.getElementById('regCityPanel');
    if (panel) panel.classList.remove('open');
    if (focusBack) {
        var btn = document.getElementById('regCityBtn');
        if (btn) try { btn.focus(); } catch (e) { }
    }
}

function selectCity(city) {
    var hidden = document.getElementById('regCity');
    var label = document.getElementById('regCityLabel');
    var otherWrap = document.getElementById('regCityOtherWrap');
    var btn = document.getElementById('regCityBtn');
    if (!hidden) return;
    hidden.value = city;
    if (label) label.textContent = city;
    if (btn) btn.classList.add('has-value');
    if (otherWrap) otherWrap.style.display = city === OTHER_CITY ? 'block' : 'none';
    var err = document.getElementById('regCityError');
    if (err) { err.style.display = 'none'; err.innerText = ''; }
    closeCityPicker(city !== OTHER_CITY);
    if (city === OTHER_CITY) {
        var other = document.getElementById('regCityOther');
        if (other) setTimeout(function () { try { other.focus(); } catch (e) { } }, 30);
    }
}

/** المدينة المختارة، أو المكتوبة يدوياً عند اختيار "مدينة أخرى". */
function getSelectedCity() {
    var v = (document.getElementById('regCity') || {}).value || '';
    if (v === OTHER_CITY) return ((document.getElementById('regCityOther') || {}).value || '').trim();
    return v;
}

function setupRegistrationPickers() {
    // 1. ربط محدد العمر
    var ageBtn = document.getElementById('regAgeBtn');
    if (ageBtn && !ageBtn.dataset.bound) {
        ageBtn.dataset.bound = '1';
        ageBtn.addEventListener('click', function () {
            var panel = document.getElementById('regAgePanel');
            if (panel && panel.classList.contains('open')) closeAgePicker(false); else openAgePicker();
        });
    }
    var ageList = document.getElementById('regAgeList');
    if (ageList && !ageList.dataset.bound) {
        ageList.dataset.bound = '1';
        ageList.addEventListener('click', function (e) {
            var opt = e.target.closest ? e.target.closest('.age-option') : null;
            if (opt) selectAge(opt.getAttribute('data-age'));
        });
    }
    var agePanel = document.getElementById('regAgePanel');
    if (agePanel && !agePanel.dataset.bound) {
        agePanel.dataset.bound = '1';
        agePanel.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' || e.keyCode === 27 || e.keyCode === 4) {
                e.preventDefault();
                e.stopPropagation();
                closeAgePicker(true);
            }
        });
    }

    // 2. ربط محدد المدينة
    var btn = document.getElementById('regCityBtn');
    if (btn && !btn.dataset.bound) {
        btn.dataset.bound = '1';
        btn.addEventListener('click', function () {
            var panel = document.getElementById('regCityPanel');
            if (panel && panel.classList.contains('open')) closeCityPicker(false); else openCityPicker();
        });
    }
    var list = document.getElementById('regCityList');
    if (list && !list.dataset.bound) {
        list.dataset.bound = '1';
        list.addEventListener('click', function (e) {
            var opt = e.target.closest ? e.target.closest('.city-option') : null;
            if (opt) selectCity(opt.getAttribute('data-city'));
        });
    }
    var search = document.getElementById('regCitySearch');
    if (search && !search.dataset.bound) {
        search.dataset.bound = '1';
        search.addEventListener('input', function () { renderCityList(search.value); });
    }
    var panel = document.getElementById('regCityPanel');
    if (panel && !panel.dataset.bound) {
        panel.dataset.bound = '1';
        panel.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' || e.keyCode === 27 || e.keyCode === 4) {
                e.preventDefault();
                e.stopPropagation();
                closeCityPicker(true);
            }
        });
    }
    // الأرقام العربية تظهر إنجليزية فوراً أثناء كتابة رقم الهاتف
    ['regPhone', 'loginPhone'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el && !el.dataset.boundDigits) {
            el.dataset.boundDigits = '1';
            el.addEventListener('input', function () {
                var v = toLatinDigits(el.value);
                if (v !== el.value) el.value = v;
            });
        }
    });

    // إغلاق القوائم عند النقر خارجها
    if (!window.__pickersOutsideBound) {
        window.__pickersOutsideBound = true;
        document.addEventListener('click', function (e) {
            if (!e.target || !e.target.closest) return;
            var inAge = e.target.closest('#regAgePanel') || e.target.closest('#regAgeBtn');
            if (!inAge) closeAgePicker(false);
            var inCity = e.target.closest('#regCityPanel') || e.target.closest('#regCityBtn');
            if (!inCity) closeCityPicker(false);
        });
    }
}

function showFieldError(id, msg) {
    var el = document.getElementById(id);
    if (!el) return;
    el.innerText = msg;
    el.style.display = 'block';
}

function clearRegFieldErrors() {
    ['regFirstNameError', 'regLastNameError', 'regAgeError', 'regCityError'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) { el.style.display = 'none'; el.innerText = ''; }
    });
}

/**
 * حساب أُنشئ في Firebase Auth دون ملف شخصي (انقطع الاتصال بعد إنشائه): يُسجَّل الدخول بنفس الرقم
 * السري ويُحفظ الملف. الرقم السري يثبت أنه صاحب الحساب. يعيد true إن اكتمل التسجيل.
 */
async function completeOrphanRegistration(phone, password, userData) {
    window.__mzRegistering = Date.now();
    try {
        var user = await loginWithFirebaseAuth(phone, password);
        var profile = await fetchUserProfile(user.uid);
        if (profile) {
            await logoutUser().catch(function () { });
            return false;
        }
        await saveUserToFirestore(userData, user.uid);
    } finally {
        window.__mzRegistering = 0;
    }
    currentAuthUser = Object.assign({ uid: user.uid }, userData);
    // حفظ الكاش فوراً لضمان استمرار الجلسة عند التنقل بين الصفحات
    window.__almezo_explicit_logout = false;
    try {
        var orphanCache = JSON.stringify({
            uid: user.uid,
            firstName: userData.firstName,
            lastName: userData.lastName,
            phone: userData.phone,
            name: (userData.firstName + ' ' + (userData.lastName || '')).trim()
        });
        localStorage.setItem('almezo_cached_user', orphanCache);
        sessionStorage.setItem('almezo_cached_user', orphanCache);
    } catch (e) { }
    if (typeof sendRegistrationNotification === 'function') sendRegistrationNotification(userData);
    updateHeaderLoginState();
    closeLoginModal({ keepRedirect: true });
    showToast('مرحباً ' + userData.firstName + '! تم إكمال تسجيل حسابك بنجاح ✅', 'success');
    if (sessionStorage.getItem('almezo_redirect_to_player') === '1') {
        sessionStorage.removeItem('almezo_redirect_to_player');
        setTimeout(function () { window.location.href = 'player.html'; }, 600);
    }
    return true;
}

/**
 * معالج زر إنشاء حساب جديد
 * يتحقق من صحة البيانات، يُنشئ حساب Firebase Auth،
 * يحفظ الملف الشخصي في Firestore، ثم يُرسل إشعاراً للمدير
 */
async function handleRegistration() {
    var firstName = document.getElementById('regFirstName').value.trim();
    var lastName = document.getElementById('regLastName').value.trim();
    var age = document.getElementById('regAge').value.trim();
    var city = getSelectedCity();
    var phone = toLatinDigits(document.getElementById('regPhone').value).trim().replace(/\s+/g, '');
    var password = document.getElementById('regPassword').value.trim();
    var passwordConfirm = document.getElementById('regPasswordConfirm').value.trim();
    var errEl = document.getElementById('regGeneralError');
    var phoneErrEl = document.getElementById('regPhoneError');
    var passErrEl = document.getElementById('regPasswordError');
    var passConfirmErrEl = document.getElementById('regPasswordConfirmError');

    // مسح رسائل الخطأ السابقة
    errEl.style.display = 'none';
    phoneErrEl.style.display = 'none';
    if (passErrEl) passErrEl.style.display = 'none';
    if (passConfirmErrEl) passConfirmErrEl.style.display = 'none';
    clearRegFieldErrors();

    // === التحقق من جميع الحقول (كل خطأ يظهر تحت خانته) ===
    var nameResult = validateName(firstName);
    if (!nameResult.valid) {
        showFieldError('regFirstNameError', nameResult.error);
        return;
    }

    nameResult = validateName(lastName);
    if (!nameResult.valid) {
        showFieldError('regLastNameError', nameResult.error);
        return;
    }

    var ageResult = validateAge(age);
    if (!ageResult.valid) {
        showFieldError('regAgeError', ageResult.error);
        return;
    }

    var cityResult = validateCity(city);
    if (!cityResult.valid) {
        showFieldError('regCityError', document.getElementById('regCity').value === OTHER_CITY
            ? '❌ اكتب اسم مدينتك (حرفين على الأقل)' : '❌ اختر مدينتك من القائمة');
        return;
    }

    var phoneResult = validateLibyanNumber(phone);
    if (!phoneResult.valid) {
        phoneErrEl.innerText = phoneResult.error;
        phoneErrEl.style.display = 'block';
        return;
    }

    // التحقق من الرقم السري
    var passResult = validatePassword(password);
    if (!passResult.valid) {
        if (passErrEl) {
            passErrEl.innerText = passResult.error;
            passErrEl.style.display = 'block';
        } else {
            errEl.innerText = passResult.error;
            errEl.style.display = 'block';
        }
        return;
    }

    if (password !== passwordConfirm) {
        if (passConfirmErrEl) {
            passConfirmErrEl.innerText = 'كلمتا المرور غير متطابقتين.';
            passConfirmErrEl.style.display = 'block';
        } else {
            errEl.innerText = 'كلمتا المرور غير متطابقتين.';
            errEl.style.display = 'block';
        }
        return;
    }

    var btn = document.getElementById('confirmRegBtn');
    var originalText = btn.innerHTML;
    var userData = null;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري التسجيل...';
    btn.disabled = true;

    try {
        userData = { firstName, lastName, age, city, phone };

        // === 1. إنشاء حساب Firebase Auth وحفظ الملف الشخصي في Firestore ===
        // registerWithFirebaseAuth في firebase-config.js:
        //   → يحوّل رقم الهاتف إلى بريد اصطناعي
        //   → يستدعي createUserWithEmailAndPassword
        //   → يحفظ الملف في customers/{uid} (بدون كلمة المرور)
        var uid = await registerWithFirebaseAuth(phone, password, userData);

        // === 2. تحديث currentAuthUser فوراً (قبل أن يُطلق onAuthStateChanged) ===
        currentAuthUser = { uid, ...userData };

        // === 2.5 حفظ الكاش في localStorage فوراً لضمان استمرار الجلسة عند التنقل بين الصفحات ===
        // (مثلاً: الانتقال لـ player.html والعودة — بدونه يُعيد onAuthStateChanged إطلاق منطق الطرد)
        window.__almezo_explicit_logout = false;
        try {
            var newUserCache = JSON.stringify({
                uid: uid,
                firstName: firstName,
                lastName: lastName,
                phone: phone,
                name: (firstName + ' ' + lastName).trim()
            });
            localStorage.setItem('almezo_cached_user', newUserCache);
            sessionStorage.setItem('almezo_cached_user', newUserCache);
        } catch (e) { }

        // === 3. إرسال إشعار للمدير في الخلفية عبر Cloud Function (بدون كلمة المرور) ===
        if (typeof sendRegistrationNotification === 'function') {
            sendRegistrationNotification(userData);
        }

        if (typeof logActivity === 'function') {
            logActivity({
                action: 'registration',
                category: 'auth',
                severity: 'success',
                title: 'تسجيل حساب عميل جديد: ' + firstName + ' ' + lastName,
                details: { name: firstName + ' ' + lastName, phone: phone, city: city, age: age }
            });
        }

        // === 4. تحديث الهيدر وإغلاق النافذة ===
        updateHeaderLoginState();
        closeLoginModal({ keepRedirect: true });

        showToast('مرحباً ' + firstName + '! تم إنشاء حسابك بنجاح ✅', 'success');

        // التوجيه التلقائي إلى مشغل الميزو إذا كان الطلب قادماً منه
        if (sessionStorage.getItem('almezo_redirect_to_player') === '1') {
            sessionStorage.removeItem('almezo_redirect_to_player');
            setTimeout(function () {
                window.location.href = 'player.html';
            }, 600);
            return;
        }
        if (pendingPurchase) {
            setTimeout(function () {
                // المنتج انحذف أثناء الانتظار (renderDetails صفّر الطلب): ما نفتحوش نافذة شراء له
                if (!pendingPurchase) return;
                var purchase = pendingPurchase;
                pendingPurchase = null;
                mzShowCheckout(purchase);
            }, 1200);
        }

        // === استكمال طلب الحساب التجريبي المعلق إن وجد ===
        if (pendingTrial) {
            setTimeout(function () {
                var trial = pendingTrial;
                if (!trial) return;
                pendingTrial = null;
                if (typeof requestTrial === 'function') {
                    requestTrial(trial.serverName, trial.categoryKey);
                }
            }, 1000);
        }

    } catch (error) {
        // تحويل أكواد خطأ Firebase إلى رسائل عربية
        if (error.code === 'auth/email-already-in-use') {
            // الحساب موجود: قد يكون تسجيلاً سابقاً انقطع قبل حفظ البيانات. بنفس الرقم السري نكمله.
            var completed = false;
            try { completed = await completeOrphanRegistration(phone, password, userData); } catch (e2) { }
            if (completed) {
                btn.innerHTML = originalText;
                btn.disabled = false;
                return;
            }
            phoneErrEl.innerText = '⚠️ هذا الرقم مسجل مسبقاً يرجى التبديل لتسجيل الدخول.';
            phoneErrEl.style.display = 'block';
        } else {
            errEl.innerText = getAuthErrorMessage(error.code);
            errEl.style.display = 'block';
        }
        console.error('خطأ التسجيل (Firebase Auth):', error.code, error.message);
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

// =============================================
// ربط الأحداث بعد تحميل الصفحة
// =============================================
document.addEventListener('DOMContentLoaded', function () {

    // ملاحظة: لا نستدعي updateHeaderLoginState() هنا يدوياً.
    // مستمع onAuthStateChanged في firebase-config.js يتولى ذلك تلقائياً
    // عند كل تحميل للصفحة (سواء كان المستخدم مسجلاً أم لا).

    // جاي من لوحة إدارة انتهت جلستها (mzPanelGate): نفتح نافذة الدخول مباشرة
    try {
        if (sessionStorage.getItem('mz_open_login') === '1' && document.getElementById('headerLoginBtn')) {
            sessionStorage.removeItem('mz_open_login');
            openLoginModal('login');
        }
    } catch (e) { }

    // ربط زر تسجيل الدخول
    var loginBtn = document.getElementById('confirmLoginBtn');
    if (loginBtn) {
        loginBtn.addEventListener('click', handleLogin);
    }

    // ربط زر إنشاء الحساب
    var regBtn = document.getElementById('confirmRegBtn');
    if (regBtn) {
        regBtn.addEventListener('click', handleRegistration);
    }

    // دعم الضغط على Enter في حقل هاتف تسجيل الدخول وحقل الرقم السري
    var loginPhoneInput = document.getElementById('loginPhone');
    if (loginPhoneInput) {
        loginPhoneInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                var passInput = document.getElementById('loginPassword');
                if (passInput && !passInput.value) {
                    passInput.focus();
                } else {
                    handleLogin();
                }
            }
        });
        loginPhoneInput.addEventListener('input', function () {
            var errEl = document.getElementById('loginPhoneError');
            if (errEl) errEl.style.display = 'none';
        });
    }

    var loginPassInput = document.getElementById('loginPassword');
    if (loginPassInput) {
        loginPassInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleLogin();
            }
        });
        loginPassInput.addEventListener('input', function () {
            var errEl = document.getElementById('loginPasswordError');
            if (errEl) errEl.style.display = 'none';
        });
    }

    // التحقق الفوري من رقم الهاتف أثناء كتابة تسجيل الحساب
    var regPhoneInput = document.getElementById('regPhone');
    if (regPhoneInput) {
        regPhoneInput.addEventListener('input', function () {
            var result = validateLibyanNumber(this.value);
            var errEl = document.getElementById('regPhoneError');

            if (this.value.length > 0 && !result.valid) {
                errEl.innerText = result.error;
                errEl.style.display = 'block';
            } else {
                errEl.style.display = 'none';
            }
        });
    }

    var regPassInput = document.getElementById('regPassword');
    if (regPassInput) {
        regPassInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleRegistration();
            }
        });
        regPassInput.addEventListener('input', function () {
            var errEl = document.getElementById('regPasswordError');
            if (errEl) errEl.style.display = 'none';
        });
    }
});

// =============================================
// حالة التحميل (Loading Spinner)
// =============================================
window.showLoadingState = function () {
    if (isDataLoadedFromFirestore) return;
    const spinnerHtml = '<div class="spinner-container" style="text-align:center; padding: 50px 0; grid-column: 1/-1; width: 100%;"><i class="fas fa-spinner fa-spin fa-3x" style="color: var(--green-accent);"></i><p style="margin-top:15px; color:var(--text-secondary); font-weight: bold;">جاري جلب البيانات بأقصى سرعة...</p></div>';

    const containers = ['vip-container', 'smart-container', 'iptv-container', 'plans-container'];
    containers.forEach(id => {
        const el = document.getElementById(id);
        if (el && el.innerHTML.trim() === '') {
            el.innerHTML = spinnerHtml;
        }
    });
};
document.addEventListener("DOMContentLoaded", showLoadingState);

// =============================================
// ترقية حساب إلى مندوب أو إلغاء صلاحيته
// =============================================
/**
 * تستعملها نافذة «إدارة الموظفين» (admin-staff.js) ومركز العملاء. من السيرفر دفعة واحدة (functions/payments.js:
 * adminStaffRole): الإلغاء يوقف خدمته ويحذف أرقام دفعه ورقمه السري. يُرفض الوعد بخطأ رسالته عربية جاهزة للعرض.
 */
window.mzSetStaffRole = function (uid, role, firstName) {
    const fail = (text) => { const e = new Error(text); e.shown = true; return e; };
    if (navigator.onLine === false) return Promise.reject(fail('لا يوجد اتصال بالإنترنت. لم يتغيّر شيء.'));
    const texts = {
        'no-account': 'الحساب غير موجود.',
        'is-admin': 'هذا حساب مدير، ولا تتغيّر صلاحيته من هنا.',
        'banned': 'الحساب موقوف. ارفع الإيقاف عنه أولاً.'
    };
    const done = (r) => {
        window.dispatchEvent(new CustomEvent('mzStaffRole', { detail: { uid: uid, role: role } }));
        return r;
    };
    return functions.httpsCallable('adminStaffRole', { timeout: 20000 })({ uid: uid, role: role, firstName: firstName || '' })
        .then((r) => done(r.data || {}), (e) => {
            const msg = String((e && e.message) || ''), code = String((e && e.code) || '');
            // دالة لم تُنشر بعد: يتغيّر الدور وحده كما كان
            if (msg === 'internal' || (/not-found$/.test(code) && !texts[msg])) {
                return db.collection('customers').doc(uid).update(Object.assign({ role: role }, firstName ? { firstName: firstName } : {}))
                    .then(() => done({ ok: true, old: true }), () => { throw fail('تعذّر تغيير الصلاحية. تحقق من الاتصال وأعد المحاولة.'); });
            }
            if (msg === 'name-taken') {
                const n = e.details && e.details.name;
                throw fail('يوجد مندوب اسمه ' + (n ? '«' + n + '»' : 'مشابه') + '، وتشابه الاسمين يخلط الديون. رقِّه من نافذة «إدارة الموظفين» باسم مختلف.');
            }
            if (texts[msg]) throw fail(texts[msg]);
            throw fail(/permission-denied/.test(code) ? 'هذه العملية للمدير فقط.' : 'تعذّر تغيير الصلاحية. تحقق من الاتصال وأعد المحاولة.');
        });
};

// =========================================================================
// نظام التثبيت الذكي متعدد المنصات (Smart Multi-Platform Install System)
// يكتشف نوع جهاز الزائر: Android -> APK | Windows -> EXE | iOS -> Safari Guide
// =========================================================================
// زر «تنزيل البرنامج» في الشريط العلوي (2026-12-22، طلب المالك):
// - يبان في كل صفحات الموقع (index.html مكتوب فيها، والباقي نزيدوه هنا بنفس العناصر وبنفس الترتيب)
// - مخفي نهائياً داخل برنامج الأندرويد وبرنامج الكمبيوتر
// - لما الزبون ينزّل الملف المناسب لجهازه من المتصفح هذا (من الزر أو من صفحة السيرفر أو نافذة المشغل)
//   يتسجل في الجهاز، والزر ما يرجعش يبان في الصفحات الجاية
var MZ_APP_DL_KEY = 'mz_app_downloaded_v1';
function mzAppDlRead() {
    try { return JSON.parse(localStorage.getItem(MZ_APP_DL_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function mzAppDlMark(kind) {
    if (kind !== 'apk' && kind !== 'exe') return;
    try { var d = mzAppDlRead(); d[kind] = Date.now(); localStorage.setItem(MZ_APP_DL_KEY, JSON.stringify(d)); } catch (e) { }
}
// أي رابط أو زر تنزيل لملفاتنا في الموقع (بطاقات صفحة السيرفر، نافذة المشغل في الرئيسية...)
document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('a[href], #btnDownloadFromPlayerModal') : null;
    if (!t) return;
    if (t.id === 'btnDownloadFromPlayerModal') {
        var ua = navigator.userAgent || '';
        mzAppDlMark(/android/i.test(ua) ? 'apk' : (/Win/i.test(ua) || /Win/i.test(navigator.platform || '')) ? 'exe' : '');
        return;
    }
    var href = t.getAttribute('href') || '';
    if (/ALmEz0\.apk(\?|#|$)/i.test(href)) mzAppDlMark('apk');
    else if (/ALmEz0\.exe(\?|#|$)/i.test(href)) mzAppDlMark('exe');
}, true);

(function initSmartInstallBanner() {
    // الصفحات اللي ما فيهاش الزر مكتوب (كل صفحات الموقع غير الرئيسية): نزيدوه في الشريط العلوي
    if (!document.getElementById('pwa-install-container')) {
        var loginBtnEl = document.getElementById('headerLoginBtn');
        var hdrBox = loginBtnEl && loginBtnEl.closest ? loginBtnEl.closest('header .contact-header') : null;
        if (hdrBox) {
            var box = document.createElement('div');
            box.id = 'pwa-install-container';
            box.className = 'mz-hdr-install';
            box.innerHTML =
                '<img src="photo/logo.ico" alt="" class="mz-hdr-install-hidden" onerror="this.onerror=null;this.src=\'photo/logo.png\'">' +
                '<h3 class="pwa-install-title mz-hdr-install-hidden">تطبيق سيرفرات الميزو - ALmEz0</h3>' +
                '<p class="pwa-install-desc mz-hdr-install-hidden">قم بتنزيل التطبيق للوصول السريع والمباشر</p>' +
                '<button type="button" id="pwa-install-btn" class="mz-hdr-install-btn" title="تنزيل تطبيق سيرفرات الميزو"><i class="fas fa-download"></i><span>تنزيل التطبيق</span></button>' +
                '<button type="button" id="pwa-close-btn" class="mz-hdr-install-hidden" tabindex="-1" aria-hidden="true"></button>';
            hdrBox.insertBefore(box, loginBtnEl);
            var hdrFlex = hdrBox.closest('.header-flex');
            if (hdrFlex) hdrFlex.classList.add('mz-hdr-has-install');
        }
    }

    const installContainer = document.getElementById('pwa-install-container');
    const installBtn = document.getElementById('pwa-install-btn');
    const closeBtn = document.getElementById('pwa-close-btn');

    // 1. فحص هل المستخدم داخل تطبيق مثبت بالفعل (أندرويد / كمبيوتر / ملف محلي)
    const isNativeApp = (window.AlMeZ0App && window.AlMeZ0App.isNative) ||
        !!(window.electronAPI && window.electronAPI.isElectron) ||
        !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) ||
        window.location.protocol === 'file:' ||
        window.navigator.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches;

    // ملاحظة: تسجيل الـ Service Worker يتم بالفعل في index.html — لا داعي لتكراره هنا

    if (!installContainer || !installBtn) return;

    if (isNativeApp) {
        installContainer.style.setProperty('display', 'none', 'important');
        if (installContainer.parentNode) {
            installContainer.parentNode.removeChild(installContainer);
        }
        return;
    }

    // 2. (تمت إزالة التحقق من sessionStorage — الصندوق يظهر دائماً عند تحميل/ريفرش الصفحة)

    // 3. دالة فحص منصة ونظام تشغيل جهاز الزائر بدقة
    function detectVisitorPlatform() {
        const ua = navigator.userAgent || navigator.vendor || window.opera || '';
        const platform = navigator.platform || '';

        // أجهزة أندرويد (هواتف، تابلت، أجهزة تلفزيون ذكية)
        if (/android/i.test(ua)) return 'android';

        // أجهزة آبل (iPhone, iPad, iPod)
        if (/iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';

        // أجهزة الكمبيوتر (Windows)
        if (/Win(dows|32|64|NT)/i.test(ua) || /Win/i.test(platform)) return 'windows';

        // أجهزة ماك
        if (/Mac|Macintosh/i.test(ua)) return 'mac';

        return 'other';
    }

    const currentPlatform = detectVisitorPlatform();
    // نزّل ملف جهازه من المتصفح هذا قبل؟ الزر يقعد مخفي (CSS يخفيه لين نقرروا هنا، فما يرمشش)
    const dlDone = mzAppDlRead();
    if ((currentPlatform === 'android' && dlDone.apk) || (currentPlatform === 'windows' && dlDone.exe)) return;
    installContainer.classList.add('mz-show');

    // روابط التحميل المباشرة للتطبيقات من مستودع التنزيلات العام الآمن
    const DOWNLOAD_URLS = {
        android: 'https://github.com/almezo/ALmEz0-Downloads/releases/latest/download/ALmEz0.apk',
        windows: 'https://github.com/almezo/ALmEz0-Downloads/releases/latest/download/ALmEz0.exe'
    };

    // 4. نص الزر حسب جهاز الزائر، والوصف الكامل يظهر عند وقوف الماوس عليه (جملة واحدة: يعدّلها المدير من «النصوص»)
    if (currentPlatform === 'android') {
        installBtn.title = 'تطبيق سيرفرات الميزو للأندرويد — قم بتنزيل ملف (ALmEz0.apk) للوصول المباشر ومشاهدة القنوات';
        installBtn.innerHTML = '<i class="fab fa-android"></i><span>تنزيل التطبيق</span>';
    } else if (currentPlatform === 'windows') {
        installBtn.title = 'برنامج سيرفرات الميزو للكمبيوتر — قم بتنزيل مثبت الويندوز (ALmEz0.exe) لتشغيل سلس ومباشر';
        installBtn.innerHTML = '<i class="fab fa-windows"></i><span>تنزيل البرنامج</span>';
    } else if (currentPlatform === 'ios') {
        installBtn.title = 'تطبيق سيرفرات الميزو للآيفون — أضف التطبيق إلى الشاشة الرئيسية على أجهزة آبل بنقرة واحدة';
        installBtn.innerHTML = '<i class="fab fa-apple"></i><span>تطبيق الآيفون</span>';
    } else {
        installBtn.title = 'تطبيق سيرفرات الميزو — قم بتنزيل التطبيق للوصول السريع والمباشر';
        installBtn.innerHTML = '<i class="fas fa-download"></i><span>تنزيل التطبيق</span>';
    }

    // دالة بدء تنزيل الملف مع إشعار للمستخدم
    function triggerDownload(url, filename, message) {
        // يتسجل هنا (مش فقط من الضغطة العامة) لأن الزر نفسه مش رابط
        mzAppDlMark(/\.apk$/i.test(filename) ? 'apk' : /\.exe$/i.test(filename) ? 'exe' : '');
        if (typeof showToast === 'function') {
            showToast(message, 'success', 6000);
        } else if (typeof Swal !== 'undefined') {
            Swal.fire({
                toast: true,
                position: 'bottom-end',
                icon: 'success',
                title: message,
                showConfirmButton: false,
                timer: 5000
            });
        }

        // تنزيل مباشر متوافق مع كافة المتصفحات وبرنامج Downloader على أجهزة TV Box
        try {
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', filename);
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            setTimeout(() => {
                if (link.parentNode) link.parentNode.removeChild(link);
            }, 5000);
        } catch (e) { }

        // توجيه فوري للملف لضمان التقاط برنامج Downloader أو متصفحات TV Box للرابط وبدء التنزيل تلقائياً
        setTimeout(() => {
            try {
                window.location.href = url;
            } catch (err) { }
        }, 200);

        if (typeof logActivity === 'function') {
            logActivity({
                action: 'app_download',
                category: 'visitor',
                severity: 'success',
                title: `تنزيل تطبيق: ${filename}`,
                details: { filename: filename, url: url }
            });
        }
    }

    // دالة عرض النافذة المنبثقة الإرشادية لأجهزة آبل أو المتصفحات غير الداعمة
    function showPlatformModal(type) {
        let overlay = document.getElementById('pwa-fallback-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'pwa-fallback-overlay';
            overlay.className = 'pwa-fallback-overlay';
            document.body.appendChild(overlay);
        }

        if (type === 'ios') {
            overlay.innerHTML = `
                <div class="pwa-fallback-modal" dir="rtl">
                    <div class="pwa-fallback-icon" style="color: #ffffff;"><i class="fab fa-apple"></i></div>
                    <h3 class="pwa-fallback-title">تثبيت التطبيق على آيفون وآيباد</h3>
                    <div class="pwa-fallback-desc" style="text-align: right; line-height: 2; margin: 15px 0 25px; font-size: 0.95rem;">
                        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                            <span style="background: #4caf50; color: #fff; width: 26px; height: 26px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: bold; font-size: 13px; flex-shrink: 0;">1</span>
                            <span>اضغط على زر المشاركة <i class="fas fa-share-square" style="color: #38bdf8;"></i> في شريط Safari بالأسفل.</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                            <span style="background: #4caf50; color: #fff; width: 26px; height: 26px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: bold; font-size: 13px; flex-shrink: 0;">2</span>
                            <span>مرر للأسفل واختر <b>إضافة إلى الشاشة الرئيسية</b> <i class="far fa-plus-square" style="color: #4caf50;"></i></span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <span style="background: #4caf50; color: #fff; width: 26px; height: 26px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: bold; font-size: 13px; flex-shrink: 0;">3</span>
                            <span>اضغط على <b>إضافة (Add)</b> في أعلى الشاشة للتشغيل كبرنامج.</span>
                        </div>
                    </div>
                    <button class="pwa-fallback-close-btn" id="pwa-fallback-close">حسناً، فهمت</button>
                </div>
            `;
        } else {
            overlay.innerHTML = `
                <div class="pwa-fallback-modal" dir="rtl">
                    <div class="pwa-fallback-icon"><i class="fas fa-info-circle"></i></div>
                    <h3 class="pwa-fallback-title">تثبيت التطبيق</h3>
                    <p class="pwa-fallback-desc">متصفحك لا يدعم التنزيل التلقائي، أرجو فتح الموقع عبر متصفح Chrome واختيار "إضافة إلى الشاشة الرئيسية" (Add to Home Screen) من قائمة المتصفح.</p>
                    <button class="pwa-fallback-close-btn" id="pwa-fallback-close">حسناً، فهمت</button>
                </div>
            `;
        }

        const modalClose = document.getElementById('pwa-fallback-close');
        if (modalClose) {
            modalClose.addEventListener('click', () => {
                overlay.classList.remove('active');
                setTimeout(() => {
                    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
                }, 300);
            });
        }

        setTimeout(() => overlay.classList.add('active'), 10);
    }

    // 5. حدث الضغط على زر التثبيت الذكي
    installBtn.addEventListener('click', async (e) => {
        e.preventDefault();

        // تنزيل البرنامج مفتوح للكل بدون حساب (قرار المالك 2026-12-21): التسجيل إجباري داخل البرنامج
        // نفسه أول ما يفتح (بوابة index.html)، فما يقدرش يدخل كود سيرفر بدون حساب.

        if (currentPlatform === 'android') {
            triggerDownload(
                DOWNLOAD_URLS.android,
                'ALmEz0.apk',
                '📥 جاري تنزيل تطبيق أندرويد (ALmEz0.apk)... إذا ظهر لك تنبيه اضغط "تنزيل على أي حال".'
            );
        } else if (currentPlatform === 'windows') {
            triggerDownload(
                DOWNLOAD_URLS.windows,
                'ALmEz0.exe',
                '📥 جاري بدء تنزيل برنامج الكمبيوتر (ALmEz0.exe)...'
            );
        } else if (currentPlatform === 'ios') {
            showPlatformModal('ios');
        } else {
            // باقي الأنظمة: تجربة PWA أولاً إذا كانت مدعومة
            if (window.deferredPrompt) {
                window.deferredPrompt.prompt();
                const { outcome } = await window.deferredPrompt.userChoice;
                if (outcome === 'accepted') {
                    installContainer.style.setProperty('display', 'none', 'important');
                }
                window.deferredPrompt = null;
            } else {
                showPlatformModal('general');
            }
        }
    });

    // 6. حدث زر إغلاق الصندوق (X)
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            // إخفاء الصندوق فقط في هذه الصفحة — عند الريفرش سيعود تلقائياً
            installContainer.style.setProperty('display', 'none', 'important');
        });
    }
})();

// =========================================================
// تنبيه انقطاع الإنترنت اللحظي (Live Offline / Online Toast Banner)
// =========================================================
(function initLiveNetworkStatusNotifier() {
    let offlineBanner = null;

    function createBanner() {
        if (offlineBanner) return offlineBanner;
        offlineBanner = document.createElement('div');
        offlineBanner.id = 'almezo-offline-toast';
        offlineBanner.className = 'almezo-network-toast';
        offlineBanner.style.cssText = `
            position: fixed;
            top: 18px;
            left: 50%;
            transform: translateX(-50%) translateY(-100px);
            z-index: 9999999;
            background: linear-gradient(135deg, rgba(20, 25, 34, 0.96), rgba(12, 15, 22, 0.96));
            border: 1px solid rgba(239, 68, 68, 0.45);
            border-radius: 18px;
            padding: 12px 22px;
            display: flex;
            align-items: center;
            gap: 14px;
            color: #ffffff;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 14px;
            font-weight: 600;
            box-shadow: 0 16px 40px rgba(0, 0, 0, 0.65), 0 0 18px rgba(239, 68, 68, 0.25);
            -webkit-backdrop-filter: blur(12px);
            backdrop-filter: blur(12px);
            transition: transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease;
            opacity: 0;
            pointer-events: auto;
            direction: rtl;
        `;
        document.body.appendChild(offlineBanner);
        return offlineBanner;
    }

    function showOfflineNotification() {
        const b = createBanner();
        b.style.borderColor = 'rgba(239, 68, 68, 0.5)';
        b.style.boxShadow = '0 16px 40px rgba(0, 0, 0, 0.65), 0 0 18px rgba(239, 68, 68, 0.25)';
        b.innerHTML = `
            <div style="width: 36px; height: 36px; border-radius: 50%; background: rgba(239, 68, 68, 0.18); display: flex; align-items: center; justify-content: center; color: #ef4444; font-size: 16px; flex-shrink: 0;">
                <i class="fas fa-wifi" style="opacity:0.5"></i>
            </div>
            <div style="display: flex; flex-direction: column; text-align: right;">
                <span style="font-size: 14px; font-weight: 700; color: #ffffff;">لا يوجد اتصال بالإنترنت</span>
                <span style="font-size: 12px; color: #9da0a6; font-weight: 400;">يرجى التحقق من الشبكة للمتابعة</span>
            </div>
            <button onclick="window.location.reload()" style="margin-right: 8px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.15); color: #fff; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                <i class="fas fa-redo-alt" style="font-size: 11px;"></i> إعادة المحاولة
            </button>
        `;
        b.style.opacity = '1';
        b.style.transform = 'translateX(-50%) translateY(0)';
    }

    function showOnlineNotification() {
        if (!offlineBanner) return;
        offlineBanner.style.borderColor = 'rgba(34, 197, 94, 0.5)';
        offlineBanner.style.boxShadow = '0 16px 40px rgba(0, 0, 0, 0.65), 0 0 18px rgba(34, 197, 94, 0.25)';
        offlineBanner.innerHTML = `
            <div style="width: 36px; height: 36px; border-radius: 50%; background: rgba(34, 197, 94, 0.18); display: flex; align-items: center; justify-content: center; color: #22c55e; font-size: 16px; flex-shrink: 0;">
                <i class="fas fa-wifi"></i>
            </div>
            <div style="display: flex; flex-direction: column; text-align: right;">
                <span style="font-size: 14px; font-weight: 700; color: #ffffff;">تم استعادة الاتصال بالإنترنت</span>
                <span style="font-size: 12px; color: #86efac; font-weight: 400;">أنت متصل بالإنترنت الآن بنجاح</span>
            </div>
        `;
        setTimeout(() => {
            if (offlineBanner) {
                offlineBanner.style.opacity = '0';
                offlineBanner.style.transform = 'translateX(-50%) translateY(-100px)';
            }
        }, 3200);
    }

    window.addEventListener('offline', showOfflineNotification);
    window.addEventListener('online', showOnlineNotification);

    if (typeof navigator.onLine !== 'undefined' && !navigator.onLine) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', showOfflineNotification);
        } else {
            showOfflineNotification();
        }
    }
})();

// شبكة أمان: أي alert متبقٍّ في صفحات الموقع يظهر بنافذة الموقع المصمّمة لا بتصميم المتصفح
// أو ويندوز أو أندرويد. لا انتقال بعد أي alert في الموقع، فعدم توقّف التنفيذ لا يضر.
window.alert = function (message) { window.showAlert(message); };


// =============================================
// حسابات دخول بلا ملف عميل (تسجيلات انقطعت قبل نقل التسجيل للسيرفر). صاحبها يُطلب منه
// إكمال بياناته عند دخوله التالي؛ هذه القائمة للمدير ليعرف عددهم ويتواصل معهم.
// =============================================
window.mzShowOrphanAccounts = async function () {
    const fn = window.functions || (typeof firebase !== 'undefined' && typeof firebase.functions === 'function' ? firebase.functions() : null);
    if (!fn) { if (typeof showAlert === 'function') showAlert('خدمة الدوال السحابية غير متاحة في هذه الصفحة.', 'error'); return; }
    if (window.ensureSweetAlert) await window.ensureSweetAlert().catch(() => {});
    if (typeof Swal === 'undefined') { if (typeof showAlert === 'function') showAlert('تعذر تحميل مكتبة التنبيهات.', 'error'); return; }
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = (t) => { const d = new Date(t); return isNaN(d) ? '—' : d.toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli' }); };
    try {
        Swal.fire({ title: 'جاري الفحص...', allowOutsideClick: false, didOpen: () => Swal.showLoading(), background: '#151521', color: '#fff' });
        const res = await fn.httpsCallable('listOrphanAccounts', { timeout: 120000 })({});
        const list = (res.data && res.data.orphans) || [];
        const rows = list.map(o => `<tr><td style="direction:ltr;padding:6px;">${esc(o.phone)}</td><td style="padding:6px;">${esc(fmt(o.created))}</td><td style="padding:6px;">${esc(fmt(o.lastLogin))}</td><td style="padding:6px;"><button type="button" onclick="mzAdminTempPin('${esc(o.uid)}','','${esc(o.phone)}')" title="تعيين رقم سري مؤقت" style="background:none;border:none;color:#38bdf8;cursor:pointer;"><i class="fas fa-key"></i></button></td></tr>`).join('');
        Swal.fire({
            title: list.length ? `حسابات ناقصة: ${list.length}` : 'لا توجد حسابات ناقصة ✅',
            html: list.length
                ? `<p style="color:#94a3b8;font-size:0.9rem;">حسابات دخول بدون اسم ولا ملف. سيُطلب من صاحب كل حساب إكمال بياناته عند دخوله القادم.</p>
                   <div style="max-height:50vh;overflow:auto;"><table style="width:100%;font-size:0.85rem;border-collapse:collapse;" dir="rtl">
                   <tr style="color:#fbbf24;"><th>الرقم</th><th>تاريخ الإنشاء</th><th>آخر دخول</th><th></th></tr>${rows}</table></div>`
                : '',
            background: '#151521', color: '#fff', confirmButtonText: 'حسناً', width: 640
        });
    } catch (e) {
        Swal.fire({ icon: 'error', title: 'تعذر الفحص', text: 'تأكد من نشر الدالة listOrphanAccounts', background: '#151521', color: '#fff' });
    }
};


// =============================================
// نسيت الرقم السري: لا إيميل حقيقي ولا SMS مجاني، فيراسل العميل الإدارة بالواتساب من نفس رقم
// حسابه. المدير يتأكد أن رقم المرسل هو رقم الحساب، ثم يعيّن له رقماً مؤقتاً من لوحة الإدارة.
// =============================================
function mzForgotPin() {
    var phoneEl = document.getElementById('loginPhone');
    var phone = phoneEl ? toLatinDigits(phoneEl.value).trim().replace(/\s+/g, '') : '';
    var valid = typeof validateLibyanNumber === 'function' && validateLibyanNumber(phone).valid;
    var msg = 'السلام عليكم ورحمة الله وبركاته،\n' +
        'نسيت الرقم السري لحسابي في سيرفرات الميزو.\n' +
        (valid ? '● رقم الحساب: ' + phone + '\n' : '') +
        '● (أرسل هذه الرسالة من رقم الهاتف المسجّل في حسابك نفسه حتى نتأكد أنه حسابك)';
    if (typeof window.mzTextLines === 'function') msg = window.mzTextLines(msg); // نصوص المدير من الاستوديو
    var url = 'https://wa.me/218945772649?text=' + encodeURIComponent(msg);
    if (typeof showToast === 'function') {
        showToast('أرسل الرسالة من رقم حسابك نفسه، وسيصلك من الإدارة رقم سري مؤقت 💬', 'info', 6000);
    }
    try { window.open(url, '_blank'); } catch (e) { window.location.href = url; }
}


// =============================================
// المدير: رقم سري مؤقت لعميل نسي رقمه، بعد التأكد أن طلبه وصل بالواتساب من نفس رقم الحساب
// =============================================
window.mzAdminTempPin = async function (uid, name, phone) {
    const fn = window.functions || (typeof firebase !== 'undefined' && typeof firebase.functions === 'function' ? firebase.functions() : null);
    if (!fn) { if (typeof showAlert === 'function') showAlert('خدمة الدوال السحابية غير متاحة في هذه الصفحة.', 'error'); return; }
    if (window.ensureSweetAlert) await window.ensureSweetAlert().catch(() => {});
    if (typeof Swal === 'undefined') { if (typeof showAlert === 'function') showAlert('تعذر تحميل مكتبة التنبيهات.', 'error'); return; }
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const who = name ? name + ' (' + phone + ')' : phone;
    const ok = await Swal.fire({
        title: 'تعيين رقم سري مؤقت',
        html: '<div dir="rtl" style="text-align:right;line-height:1.8;font-size:0.95rem;">' +
            'الحساب: <b>' + esc(who) + '</b><br><br>' +
            '⚠️ تأكد أولاً أن طلب "نسيت الرقم السري" وصلك بالواتساب <b>من نفس الرقم ' + esc(phone) + '</b>.<br>' +
            'إن وصلك من رقم مختلف فلا تكمل: قد يكون شخصاً يحاول أخذ حساب غيره.<br><br>' +
            'سيُخرج الحساب من كل أجهزته، وعند أول دخول بالرقم المؤقت يختار صاحبه رقماً جديداً.</div>',
        showCancelButton: true,
        confirmButtonText: 'نعم، الرقم مطابق',
        cancelButtonText: 'إلغاء',
        background: '#151521', color: '#fff'
    });
    if (!ok.isConfirmed) return;
    try {
        Swal.fire({ title: 'جاري التعيين...', allowOutsideClick: false, didOpen: () => Swal.showLoading(), background: '#151521', color: '#fff' });
        const res = await fn.httpsCallable('adminSetTempPassword')({ uid: uid });
        const d = res.data || {};
        let wa = String(d.phone || phone || '').replace(/[^0-9]/g, '');
        if (wa.startsWith('09')) wa = '218' + wa.substring(1);
        const text = 'معك إدارة سيرفرات الميزو ALmEz0.\nرقمك السري المؤقت: ' + d.tempPassword +
            '\nادخل به ثم اختر رقماً سرياً جديداً خاصاً بك.';
        Swal.fire({
            icon: 'success',
            title: 'الرقم السري المؤقت',
            html: '<div style="font-size:2rem;font-weight:800;letter-spacing:4px;direction:ltr;margin:10px 0;">' + esc(d.tempPassword) + '</div>' +
                (wa ? '<a href="https://wa.me/' + esc(wa) + '?text=' + encodeURIComponent(text) + '" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px;padding:10px 18px;border-radius:10px;background:#22c55e;color:#fff;text-decoration:none;font-weight:bold;"><i class="fab fa-whatsapp"></i> أرسله للعميل بالواتساب</a>' : '') +
                (d.hasProfile ? '' : '<p style="color:#fbbf24;font-size:0.85rem;margin-top:12px;">هذا الحساب ناقص البيانات: سيُطلب منه إكمالها بعد الدخول.</p>'),
            background: '#151521', color: '#fff', confirmButtonText: 'تم'
        });
    } catch (e) {
        Swal.fire({ icon: 'error', title: 'تعذر التعيين', text: (e && e.message) || 'تأكد من نشر الدالة adminSetTempPassword', background: '#151521', color: '#fff' });
    }
};


// =========================================================
// 💬 ملاحظات العملاء (زر "رأيك يهمنا" في المشغل) — صفحة داخل "الإشعارات الواردة"
// =========================================================
// القراءة والتعديل عبر دالة adminFeedback وحدها (customer_feedback مغلقة في قواعد الحماية).
// لا تُمسح مع "مسح الكل" ولا يشملها حد العشرة: تبقى حتى يؤرشفها المدير أو يحذفها.
const BC_FB_CATS = {
    bug: ['🐞', 'مشكلة', '#ef4444'],
    stream: ['📡', 'سيرفر / بث', '#06b6d4'],
    request: ['🎬', 'طلب محتوى', '#f59e0b'],
    improve: ['✨', 'تحسين', '#8b5cf6'],
    idea: ['💡', 'فكرة', '#facc15'],
    rating: ['⭐', 'تقييم', '#ec4899']
};
const BC_FB_STATUS = {
    new: ['جديدة', '#ec4899'],
    progress: ['قيد المعالجة', '#f59e0b'],
    done: ['تم الحل', '#22c55e'],
    archived: ['مؤرشفة', '#64748b']
};
const BC_FB_CTYPE = { live: 'قناة', movie: 'فيلم', series: 'مسلسل', league: 'دوري / بطولة' };
const BC_FB_QUICK = [
    'شكراً لك على ملاحظتك 🙏 تم حل المشكلة، جرّب الآن وأخبرنا إن بقيت ✅',
    'شكراً على اقتراحك الجميل 💡 أضفناه لخطة التطوير القادمة.',
    'تمت إضافة طلبك 🎬 تجده الآن في المشغل، مشاهدة ممتعة!',
    'نعتذر عن الإزعاج 🔧 نعمل على إصلاح المشكلة الآن وسنخبرك فور الانتهاء.',
    'شكراً على تقييمك 💚 رأيك يساعدنا على تطوير مشغل الميزو.',
    'على أي سيرفر تشاهد؟ (اكس، نوفا، مارفل، مافين، ميجا، نينجا، MH) أخبرنا لننفذ طلبك.'
];
// من أين عُرف سيرفر العميل (functions/feedback.js): ما أرسله التطبيق نفسه لا يحتاج توضيحاً
const BC_FB_SRV_FROM = { seen: 'من آخر استعمال له للمشغل', near: 'من جهازه الذي يعمل الآن', saved: 'من اشتراكه المحفوظ' };
const BC_FB_PAGE = 25;   // عدد البطاقات المعروضة أولاً (والباقي بزر "عرض المزيد")
const bcFb = { items: [], stats: null, status: 'open', cat: 'all', q: '', loading: false, replyFor: '', shown: BC_FB_PAGE, loadedAt: 0, newTotal: 0 };

/** نفس إحصاء السيرفر، محسوباً هنا من القائمة نفسها: يتحدث فوراً بعد أي تغيير بلا إعادة جلب. */
function bcFbComputeStats(items) {
    let sum = 0, n = 0;
    const issues = {}, requests = {};
    const counts = { new: 0, progress: 0, done: 0, archived: 0, total: items.length };
    items.forEach((it) => {
        counts[it.status] = (counts[it.status] || 0) + 1;
        if (it.rating) { sum += it.rating; n++; }
        if (it.category === 'bug' || it.category === 'stream') (it.issues || []).forEach((x) => { issues[x] = (issues[x] || 0) + 1; });
        if (it.category === 'request' && it.contentName) { const k = it.contentName.trim(); requests[k] = (requests[k] || 0) + 1; }
    });
    const top = (m) => Object.keys(m).map((k) => ({ name: k, count: m[k] })).sort((a, b) => b.count - a.count).slice(0, 3);
    return { counts, avgRating: n ? Math.round((sum / n) * 10) / 10 : 0, ratingCount: n, topIssues: top(issues), topRequests: top(requests) };
}

/** تغيير حالة ملاحظة محلياً + عدّاد "الجديدة" في الشارات (بلا إعادة جلب كل الملاحظات). */
function bcFbApplyStatus(it, status) {
    if (!it || it.status === status) return;
    if (it.status === 'new') bcFb.newTotal = Math.max(0, bcFb.newTotal - 1);
    if (status === 'new') bcFb.newTotal += 1;
    it.status = status;
    it.updatedAt = Date.now();
    bcFb.stats = bcFbComputeStats(bcFb.items);
    bcFbSetBadges(bcFb.newTotal);
}

async function bcFbCall(action, extra) {
    const fns = bcFns();
    if (!fns) throw new Error('خدمة السيرفر غير متاحة في هذه الصفحة');
    const res = await fns.httpsCallable('adminFeedback', { timeout: 60000 })(Object.assign({ action: action }, extra || {}));
    return (res && res.data) || {};
}

function bcFbSetBadges(n) {
    window._bcFbNew = n || 0;
    const txt = n > 99 ? '99+' : String(n || '');
    const sub = document.getElementById('bcFbBadge');
    if (sub) { sub.textContent = txt; sub.classList.toggle('hidden', !n); }
    const fab = document.getElementById('adminBroadcastFab');
    if (fab) {
        let b = fab.querySelector('.bc-fab-badge');
        if (!b && n) { b = document.createElement('span'); b.className = 'bc-fab-badge'; fab.appendChild(b); }
        if (b) { b.textContent = txt; b.style.display = n ? '' : 'none'; b.title = n + ' ملاحظة جديدة من العملاء'; }
    }
}

/** عدد الملاحظات الجديدة (للشارات). صامت عند الفشل: الدالة قد لا تكون منشورة بعد. */
async function bcFbRefreshCount() {
    try {
        const r = await bcFbCall('count');
        bcFbSetBadges(r.new || 0);
    } catch (e) { }
}

window.switchInboxSub = function (sub) {
    const isFb = sub === 'fb';
    const np = document.getElementById('bcInboxNotifPane');
    const fp = document.getElementById('bcInboxFbPane');
    if (np) np.style.display = isFb ? 'none' : 'block';
    if (fp) fp.style.display = isFb ? 'block' : 'none';
    const a = document.getElementById('bcSubNotif');
    const b = document.getElementById('bcSubFb');
    if (a) a.classList.toggle('active', !isFb);
    if (b) b.classList.toggle('active', isFb);
    if (isFb) loadFeedbackPanel();
};

/** يفتح صفحة الملاحظات مباشرة (من إشعار "ملاحظة جديدة" أو رابط index.html#feedback). */
window.openFeedbackInbox = function () {
    if (typeof openBroadcastModal !== 'function') return;
    openBroadcastModal();
    switchBroadcastTab('inbox');
    switchInboxSub('fb');
};

window.loadFeedbackPanel = async function (force) {
    const box = document.getElementById('bcFbBody');
    if (!box) return;
    // فتح الصفحة مرة ثانية خلال دقيقة يعرض ما جُلب (كل جلب = قراءة 300 ملاحظة من القاعدة)؛ زر التحديث يجلب دائماً
    if (!force && bcFb.items.length && Date.now() - bcFb.loadedAt < 60000) { bcFbRender(); return; }
    if (bcFb.loading) return;
    if (!bcFb.items.length) box.innerHTML = '<div class="empty-state-sm" style="color:#64748b; text-align:center; padding:18px;"><i class="fas fa-spinner fa-spin"></i> جاري جلب الملاحظات...</div>';
    bcFb.loading = true;
    try {
        const r = await bcFbCall('list');
        bcFb.items = r.items || [];
        bcFb.stats = bcFbComputeStats(bcFb.items);
        bcFb.newTotal = typeof r.newTotal === 'number' ? r.newTotal : bcFb.stats.counts.new;
        bcFb.loadedAt = Date.now();
        bcFbSetBadges(bcFb.newTotal);
        bcFbRender();
    } catch (e) {
        box.innerHTML = '<div class="bc-auto-card bc-auto-warn"><b>تعذر جلب ملاحظات العملاء.</b><br>' +
            'إن كانت هذه أول مرة: يجب نشر دالتي السيرفر الجديدتين أولاً (submitFeedback و adminFeedback).<br><small>' + bcEsc(e.message || '') + '</small></div>';
    } finally {
        bcFb.loading = false;
    }
};

function bcFbTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const diff = Date.now() - ms;
    // العدد بصيغته العربية: دقيقة / دقيقتين / 3 دقائق / 11 دقيقة
    const ar = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : (n >= 3 && n <= 10) ? n + ' ' + few : n + ' ' + many;
    let rel;
    if (diff < 60000) rel = 'الآن';
    else if (diff < 3600000) rel = 'منذ ' + ar(Math.round(diff / 60000), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    else if (diff < 86400000) rel = 'منذ ' + ar(Math.round(diff / 3600000), 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    else rel = 'منذ ' + ar(Math.round(diff / 86400000), 'يوم', 'يومين', 'أيام', 'يوماً');
    const abs = d.toLocaleDateString('ar-LY', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('ar-LY', { hour: 'numeric', minute: '2-digit' });
    return rel + ' · ' + abs;
}

function bcFbWa(phone) {
    let p = String(phone || '').replace(/\D/g, '');
    if (!p) return '';
    if (p.startsWith('00')) p = p.slice(2);
    else if (p.startsWith('0')) p = '218' + p.slice(1);
    else if (p.length === 9) p = '218' + p;
    return 'https://wa.me/' + p;
}

function bcFbVisible() {
    const q = bcFb.q.trim().toLowerCase();
    return bcFb.items.filter((it) => {
        if (bcFb.status === 'open' && !(it.status === 'new' || it.status === 'progress')) return false;
        if (bcFb.status !== 'open' && bcFb.status !== 'all' && it.status !== bcFb.status) return false;
        if (bcFb.cat !== 'all' && it.category !== bcFb.cat) return false;
        if (q) {
            const hay = [it.name, it.phone, it.text, it.contentName, it.area, (it.issues || []).join(' '), (it.diag || {}).username, (it.server || {}).name].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
        }
        return true;
    });
}

function bcFbStatsHtml() {
    const st = bcFb.stats;
    if (!st) return '';
    const c = st.counts || {};
    // البطاقة تفتح تصفيتها مباشرة (جديدة/قيد المعالجة = المفتوحة)
    const card = (label, val, color, extra, filter) => (filter
        ? '<button type="button" class="bc-fb-stat" style="--c:' + color + '" onclick="bcFbFilter(\'status\',\'' + filter + '\')" title="اعرضها">'
        : '<div class="bc-fb-stat" style="--c:' + color + '">') + '<b>' + val + '</b><span>' + label + '</span>' + (extra || '') + (filter ? '</button>' : '</div>');
    let h = '<div class="bc-fb-intro">ملاحظات العملاء من زر <b>«رأيك يهمنا»</b> في المشغل والموقع. تبقى كل ملاحظة هنا حتى تؤرشفها أو تحذفها، ' +
        'ويصل ردّك من «رد على العميل» إشعاراً إلى جهازه.<small>الترتيب: جديدة ← قيد المعالجة ← تم الحل ← الأرشيف (مخفية بدون حذف).</small></div>' +
        '<div class="bc-fb-stats">' +
        card('جديدة', c.new || 0, '#ec4899', '', 'open') +
        card('قيد المعالجة', c.progress || 0, '#f59e0b', '', 'open') +
        card('تم الحل', c.done || 0, '#22c55e', '', 'done') +
        card('تقييم المشغل', st.ratingCount ? '★ ' + st.avgRating : '—', '#fbbf24', st.ratingCount ? '<small>' + st.ratingCount + ' تقييم</small>' : '') +
        '</div>';
    const tops = [];
    if (st.topIssues && st.topIssues.length) tops.push('<span>🔁 أكثر مشكلة تكررت: <b>' + bcEsc(st.topIssues[0].name) + '</b> (' + st.topIssues[0].count + ')</span>');
    if (st.topRequests && st.topRequests.length) tops.push('<span>🎬 أكثر طلب: <b>' + bcEsc(st.topRequests[0].name) + '</b> (' + st.topRequests[0].count + ')</span>');
    if (tops.length) h += '<div class="bc-fb-tops">' + tops.join('') + '</div>';
    return h;
}

function bcFbFiltersHtml() {
    const st = [['open', 'الجديدة والمفتوحة'], ['done', 'تم الحل'], ['archived', 'الأرشيف'], ['all', 'الكل']];
    const cats = [['all', 'كل الأنواع']].concat(Object.keys(BC_FB_CATS).map((k) => [k, BC_FB_CATS[k][0] + ' ' + BC_FB_CATS[k][1]]));
    return '<div class="bc-fb-filters">' +
        '<div class="bc-fb-seg">' + st.map(([k, l]) => '<button type="button" class="' + (bcFb.status === k ? 'on' : '') + '" onclick="bcFbFilter(\'status\',\'' + k + '\')">' + l + '</button>').join('') + '</div>' +
        '<div class="bc-fb-row2">' +
        '<select class="bc-fb-select" onchange="bcFbFilter(\'cat\', this.value)">' + cats.map(([k, l]) => '<option value="' + k + '"' + (bcFb.cat === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
        '<input type="search" class="bc-fb-search" placeholder="بحث بالاسم أو الرقم أو السيرفر أو النص..." value="' + bcEsc(bcFb.q) + '" oninput="bcFbFilter(\'q\', this.value)">' +
        '<button type="button" class="bc-fb-refresh" title="تحديث" aria-label="تحديث" onclick="loadFeedbackPanel(true)"><i class="fas fa-sync-alt"></i></button>' +
        '</div></div>';
}

function bcFbChips(arr, cls) {
    return (arr || []).map((x) => '<span class="bc-fb-chip ' + (cls || '') + '">' + bcEsc(x) + '</span>').join('');
}

/** سيرفر العميل: ظاهر في كل بطاقة تحت اسمه (طلب المالك 2026-12-25: لا يُنفَّذ طلب بلا معرفة السيرفر). */
function bcFbServerHtml(it) {
    const s = it.server || ((it.diag || {}).server ? { name: it.diag.server, others: [] } : null);
    if (!s || !s.name) {
        return '<div class="bc-fb-server unknown">📡 السيرفر: <b>غير معروف</b><small>اسأل العميل عنه من «رد على العميل» أو الواتساب</small></div>';
    }
    const notes = [];
    if (BC_FB_SRV_FROM[s.source]) notes.push(BC_FB_SRV_FROM[s.source]);
    if (s.others && s.others.length) notes.push('وله أيضاً: ' + s.others.join('، '));
    return '<div class="bc-fb-server">📡 السيرفر: <b>' + bcEsc(s.name) + '</b>' + (notes.length ? '<small>' + bcEsc(notes.join(' — ')) + '</small>' : '') + '</div>';
}

function bcFbCardHtml(it) {
    const cat = BC_FB_CATS[it.category] || ['💬', it.category, '#94a3b8'];
    const sts = BC_FB_STATUS[it.status] || BC_FB_STATUS.new;
    const idArg = bcEsc(JSON.stringify(it.id));
    let body = '';
    if (it.rating) body += '<div class="bc-fb-stars">' + '★'.repeat(it.rating) + '<span>' + '★'.repeat(5 - it.rating) + '</span></div>';
    if (it.contentName) body += '<div class="bc-fb-line">🎞️ <b>' + bcEsc(BC_FB_CTYPE[it.contentType] || 'المحتوى') + ':</b> ' + bcEsc(it.contentName) + (it.contentYear ? ' (' + bcEsc(it.contentYear) + ')' : '') + '</div>';
    if (it.area) body += '<div class="bc-fb-line">📍 <b>المكان:</b> ' + bcEsc(it.area) + '</div>';
    if (it.when) body += '<div class="bc-fb-line">🕒 <b>متى:</b> ' + bcEsc(it.when) + '</div>';
    if (it.issues && it.issues.length) body += '<div class="bc-fb-chips">' + bcFbChips(it.issues) + '</div>';
    if (it.liked && it.liked.length) body += '<div class="bc-fb-line">👍 <b>أعجبه:</b></div><div class="bc-fb-chips">' + bcFbChips(it.liked, 'good') + '</div>';
    if (it.disliked && it.disliked.length) body += '<div class="bc-fb-line">👎 <b>لم يعجبه:</b></div><div class="bc-fb-chips">' + bcFbChips(it.disliked, 'bad') + '</div>';
    if (it.text) body += '<div class="bc-fb-text">' + bcEsc(it.text) + '</div>';
    const dg = it.diag || {};
    const dgRows = [['app', 'نسخة البرنامج'], ['platform', 'المنصة'], ['os', 'النظام'], ['device', 'الجهاز'], ['username', 'يوزر المشغل'], ['lastContent', 'آخر ما شاهده'], ['speed', 'آخر قياس سرعة'], ['net', 'نوع الشبكة'], ['screen', 'الشاشة']]
        .filter(([k]) => dg[k]).map(([k, l]) => '<div><span>' + l + '</span><b>' + bcEsc(dg[k]) + '</b></div>').join('');
    if (dgRows) body += '<details class="bc-fb-diag"><summary>📱 معلومات الجهاز المرفقة</summary><div class="bc-fb-diag-grid">' + dgRows + '</div></details>';
    if (it.replies && it.replies.length) {
        body += '<div class="bc-fb-replies">' + it.replies.map((r) => '<div class="bc-fb-reply"><div class="bc-fb-reply-h">↩️ ردّك · ' + bcEsc(bcFbTime(r.at)) + '</div>' + bcEsc(r.text) + '</div>').join('') + '</div>';
    }
    const wa = bcFbWa(it.phone);
    const who = '<div class="bc-fb-who"><i class="fas fa-user"></i> <b>' + bcEsc(it.name || 'عميل') + '</b>' +
        (it.phone ? ' <span dir="ltr">' + bcEsc(it.phone) + '</span>' : '') +
        (it.wantsContact ? ' <span class="bc-fb-flag">📞 يريد التواصل</span>' : '') +
        (wa ? ' <a class="bc-fb-wa" href="' + bcEsc(wa) + '" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> واتساب</a>' : '') + '</div>';
    let actions = '';
    if (it.uid) actions += '<button type="button" class="bc-fb-btn reply" onclick="bcFbOpenReply(' + idArg + ')"><i class="fas fa-reply"></i> رد على العميل</button>';
    else actions += '<span class="bc-fb-note">زائر بلا حساب: لا يمكن إرسال الرد كإشعار' + (wa ? '، تواصل معه بالواتساب' : '') + '</span>';
    if (it.status !== 'progress' && it.status !== 'archived') actions += '<button type="button" class="bc-fb-btn" onclick="bcFbSetStatus(' + idArg + ',\'progress\')">⏳ قيد المعالجة</button>';
    if (it.status !== 'done') actions += '<button type="button" class="bc-fb-btn ok" onclick="bcFbSetStatus(' + idArg + ',\'done\')">✅ تم الحل</button>';
    if (it.status !== 'archived') actions += '<button type="button" class="bc-fb-btn" onclick="bcFbSetStatus(' + idArg + ',\'archived\')">🗄️ أرشفة</button>';
    else actions += '<button type="button" class="bc-fb-btn" onclick="bcFbSetStatus(' + idArg + ',\'new\')">↩️ إرجاع</button>';
    actions += '<button type="button" class="bc-fb-btn del" onclick="bcFbRemove(' + idArg + ')" title="حذف نهائي"><i class="fas fa-trash"></i></button>';
    let replyBox = '';
    if (bcFb.replyFor === it.id) {
        replyBox = '<div class="bc-fb-replybox">' +
            '<div class="bc-fb-quick">' + BC_FB_QUICK.map((q, i) => '<button type="button" onclick="bcFbQuick(' + i + ')">' + bcEsc(q.length > 42 ? q.slice(0, 42) + '…' : q) + '</button>').join('') + '</div>' +
            '<textarea id="bcFbReplyText" rows="3" maxlength="600" placeholder="اكتب ردك هنا... سيصل للعميل كإشعار على جهازه"></textarea>' +
            '<div class="bc-fb-replyrow"><label>بعد الرد اجعل الحالة: <select id="bcFbReplyStatus"><option value="done">✅ تم الحل</option><option value="progress">⏳ قيد المعالجة</option></select></label>' +
            '<button type="button" class="bc-fb-btn reply" id="bcFbReplySend" onclick="bcFbSendReply(' + idArg + ')"><i class="fas fa-paper-plane"></i> إرسال الرد</button>' +
            '<button type="button" class="bc-fb-btn" onclick="bcFbOpenReply(\'\')">إلغاء</button></div></div>';
    }
    return '<div class="bc-fb-card' + (it.status === 'new' ? ' is-new' : '') + '" style="--cat:' + cat[2] + '">' +
        '<div class="bc-fb-head"><span class="bc-fb-cat">' + cat[0] + ' ' + bcEsc(cat[1]) + '</span>' +
        '<span class="bc-fb-status" style="--s:' + sts[1] + '">' + sts[0] + '</span>' +
        '<span class="bc-fb-time">' + bcEsc(bcFbTime(it.createdAt)) + '</span></div>' +
        who + bcFbServerHtml(it) + body + '<div class="bc-fb-actions">' + actions + '</div>' + replyBox + '</div>';
}

/** محتوى القائمة: أول BC_FB_PAGE بطاقة ثم زر "عرض المزيد" (مئات البطاقات دفعة واحدة تثقل الهاتف). */
function bcFbListHtml() {
    const list = bcFbVisible();
    if (!list.length) {
        return bcFb.items.length
            ? '<div class="bc-fb-empty">' + (bcFb.q.trim() ? 'لا نتائج لهذا البحث.' : 'لا توجد ملاحظات بهذه التصفية.') + '</div>'
            : '<div class="bc-fb-empty">💬 لا توجد ملاحظات من العملاء بعد.<br><small>تصل هنا من زر "رأيك يهمنا" الوردي في المشغل.</small></div>';
    }
    const shown = list.slice(0, Math.max(bcFb.shown, BC_FB_PAGE));
    let h = '';
    if (bcFb.status === 'done' && list.length > 1) {
        h += '<div class="bc-fb-bulk"><span>' + list.length + ' ملاحظة تم حلها' + (bcFb.cat !== 'all' || bcFb.q.trim() ? ' (حسب التصفية)' : '') + '</span>' +
            '<button type="button" class="bc-fb-btn" id="bcFbBulkArchive" onclick="bcFbArchiveVisible(this)">🗄️ أرشفها كلها</button></div>';
    }
    h += shown.map(bcFbCardHtml).join('');
    if (list.length > shown.length) {
        h += '<button type="button" class="bc-fb-more" onclick="bcFbMore()">عرض المزيد (' + (list.length - shown.length) + ' متبقية)</button>';
    }
    return h;
}

/** يعيد رسم القائمة مع الحفاظ على رد قيد الكتابة (البحث أو زر آخر كان يمحو ما كُتب). */
function bcFbKeepReply(fn) {
    const t = document.getElementById('bcFbReplyText');
    const s = document.getElementById('bcFbReplyStatus');
    const draft = t ? t.value : null, st = s ? s.value : null, hadFocus = t && document.activeElement === t;
    fn();
    const t2 = document.getElementById('bcFbReplyText');
    if (t2 && draft !== null) { t2.value = draft; if (hadFocus) t2.focus(); }
    const s2 = document.getElementById('bcFbReplyStatus');
    if (s2 && st) s2.value = st;
}

function bcFbRender() {
    const box = document.getElementById('bcFbBody');
    if (!box) return;
    bcFbKeepReply(() => {
        box.innerHTML = bcFbStatsHtml() + bcFbFiltersHtml() + '<div class="bc-fb-list">' + bcFbListHtml() + '</div>';
    });
}

/** يعيد رسم القائمة وحدها (البحث): يبقى خانة البحث كما هي بتركيزها ومؤشرها. */
function bcFbRenderList() {
    const box = document.getElementById('bcFbBody');
    const listEl = box && box.querySelector('.bc-fb-list');
    if (!listEl) return bcFbRender();
    bcFbKeepReply(() => { listEl.innerHTML = bcFbListHtml(); });
}

window.bcFbMore = function () {
    bcFb.shown += BC_FB_PAGE;
    bcFbRenderList();
};

window.bcFbFilter = function (k, v) {
    bcFb[k] = v;
    bcFb.shown = BC_FB_PAGE;
    if (k === 'q') return bcFbRenderList();
    bcFbRender();
};

window.bcFbOpenReply = function (id) {
    // رد على بطاقة أخرى أو إلغاء: لا يُنقل نص الرد السابق
    const old = document.getElementById('bcFbReplyText');
    if (old && bcFb.replyFor !== (id || '')) old.value = '';
    bcFb.replyFor = id || '';
    bcFbRender();
    const t = document.getElementById('bcFbReplyText');
    if (t) t.focus();
};

window.bcFbQuick = function (i) {
    const t = document.getElementById('bcFbReplyText');
    if (t && BC_FB_QUICK[i]) { t.value = BC_FB_QUICK[i]; t.focus(); }
};

window.bcFbSendReply = async function (id) {
    const t = document.getElementById('bcFbReplyText');
    const s = document.getElementById('bcFbReplyStatus');
    const btn = document.getElementById('bcFbReplySend');
    const text = t ? t.value.trim() : '';
    if (text.length < 2) { if (t) t.focus(); return; }
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري الإرسال...'; }
    try {
        const r = await bcFbCall('reply', { id: id, text: text, status: s ? s.value : 'done' });
        bcFb.replyFor = '';
        if (t) t.value = '';
        // تحديث البطاقة محلياً (بلا إعادة جلب كل الملاحظات)
        const it = bcFb.items.find((x) => x.id === id);
        if (it) {
            it.replies = (it.replies || []).concat([r.reply || { text: text, at: Date.now() }]).slice(-10);
            bcFbApplyStatus(it, r.status || (s ? s.value : 'done'));
        }
        bcFbRender();
        if (typeof showToast === 'function') showToast(r.delivered ? 'تم إرسال ردك للعميل ✅' : 'تم حفظ الرد (العميل بلا حساب فلن يصله إشعار)', 'success');
    } catch (e) {
        if (typeof showToast === 'function') showToast('تعذر إرسال الرد: ' + (e.message || 'خطأ في الاتصال'), 'error');
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> إرسال الرد'; }
    }
};

window.bcFbSetStatus = async function (id, status) {
    const it = bcFb.items.find((x) => x.id === id);
    const prev = it ? it.status : '';
    // يتغير فوراً على الشاشة، ويُرجع كما كان إن فشل الحفظ
    if (it) { bcFbApplyStatus(it, status); bcFbRender(); }
    try {
        await bcFbCall('setStatus', { id: id, status: status });
    } catch (e) {
        if (it) { bcFbApplyStatus(it, prev); bcFbRender(); }
        if (typeof showToast === 'function') showToast('تعذر تغيير الحالة: ' + (e.message || ''), 'error');
    }
};

/** أرشفة كل الملاحظات «تم الحل» الظاهرة (حسب التصفية) — واحدة واحدة بالترتيب، والفشل يوقف بدون ما يضيع شي. */
window.bcFbArchiveVisible = async function (btn) {
    const list = bcFbVisible().filter((it) => it.status === 'done');
    if (!list.length) return;
    const ok = typeof showConfirm === 'function'
        ? await showConfirm('تتأرشف ' + list.length + ' ملاحظة «تم الحل». تبقى محفوظة في «الأرشيف» وتقدر ترجّعها أي وقت.', { title: 'أرشفة الكل', okText: 'نعم، أرشفها' })
        : window.confirm('أرشفة ' + list.length + ' ملاحظة؟');
    if (!ok) return;
    if (btn) btn.disabled = true;
    let n = 0;
    try {
        for (const it of list) {
            if (btn) btn.textContent = '🗄️ جاري الأرشفة... ' + (n + 1) + '/' + list.length;
            await bcFbCall('setStatus', { id: it.id, status: 'archived' });
            bcFbApplyStatus(it, 'archived');
            n++;
        }
        if (typeof showToast === 'function') showToast('🗄️ تمت أرشفة ' + n + ' ملاحظة', 'success');
    } catch (e) {
        if (typeof showToast === 'function') showToast('توقفت الأرشفة بعد ' + n + ' — ' + (e.message || 'خطأ في الاتصال'), 'error');
    }
    bcFbRender();
};

window.bcFbRemove = async function (id) {
    // نافذة الموقع المصمّمة (confirm العادية تظهر بشكل النظام، وفي تطبيق أندرويد ممكن ما تظهرش)
    const ok = typeof showConfirm === 'function'
        ? await showConfirm('تُحذف الملاحظة نهائياً ولا تعود.\n(إن أردت إخفاءها فقط بلا حذف فاستعمل «أرشفة».)', { title: 'حذف الملاحظة نهائياً؟', okText: 'نعم، احذفها', danger: true })
        : window.confirm('حذف الملاحظة نهائياً؟');
    if (!ok) return;
    try {
        await bcFbCall('remove', { id: id });
        const gone = bcFb.items.find((x) => x.id === id);
        if (gone && gone.status === 'new') bcFb.newTotal = Math.max(0, bcFb.newTotal - 1);
        bcFb.items = bcFb.items.filter((x) => x.id !== id);
        bcFb.stats = bcFbComputeStats(bcFb.items);
        bcFbSetBadges(bcFb.newTotal);
        bcFbRender();
    } catch (e) {
        if (typeof showToast === 'function') showToast('تعذر الحذف: ' + (e.message || ''), 'error');
    }
};

function bcFbHashCheck() {
    if (location.hash !== '#feedback') return;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
    if (typeof openFeedbackInbox === 'function') openFeedbackInbox();
}
window.addEventListener('hashchange', function () {
    if (location.hash === '#feedback' && document.getElementById('adminBroadcastFab')) bcFbHashCheck();
});
