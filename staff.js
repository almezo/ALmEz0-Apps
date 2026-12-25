// =============================================
// ???? ???? ???????? ???????? (Staff Sales Dashboard)
// =============================================

/** نسخة من بيانات عملية للعرض: النصوص مُهرَّبة حتى لا يُنفَّذ HTML مكتوب داخلها. */
function escRecordForHtml(d) {
    if (!d || typeof d !== 'object') return d;
    const esc = (v) => (typeof window.escapeHtml === 'function') ? window.escapeHtml(v)
        : String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const out = {};
    Object.keys(d).forEach(function (k) {
        const v = d[k];
        if (typeof v === 'string') out[k] = esc(v);
        else if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.toDate !== 'function') out[k] = escRecordForHtml(v);
        else out[k] = v;
    });
    return out;
}

document.addEventListener('DOMContentLoaded', () => {
    const staffMainContent = document.getElementById('staffMainContent');

    // 1. حماية الصفحة والتحقق من الصلاحيات
    window.mzPanelGate.start();
    auth.onAuthStateChanged(async (firebaseUser) => {
        if (!firebaseUser) {
            // لم يسجل الدخول: لا نطرد فوراً، فالجلسة قد تكون في طريقها للاستعادة (mzWhenNoUser في firebase-config.js)
            window.mzPanelGate.noUser();
            return;
        }

        // جلب بيانات المستخدم لمعرفة الـ role
        const profile = await fetchUserProfile(firebaseUser.uid);
        window.currentStaffProfile = profile;
        if (!profile) { window.mzPanelGate.offline(); return; } // الملف ما وصلش: اتصال متعثّر، لا رفض صلاحية
        if (profile.role !== 'staff' && profile.role !== 'admin') {
            // ليس مندوباً أو مديراً، إعادة توجيه
            window.location.replace('index.html');
            return;
        }

        // إظهار المحتوى للمندوب/المدير
        window.mzPanelGate.open();
        staffMainContent.style.display = 'block';

        // بدء العمليات الأساسية للوحة
        fetchProducts();
        setupForms(firebaseUser.uid);
        setupImageExportListener();
        if (typeof window.listenToStaffInventory === 'function') window.listenToStaffInventory();

        const isAdmin = profile.role === 'admin';
        if (isAdmin) {
            setupAdminStaffSelector();
        } else {
            window.currentActiveStaffName = profile.name || 'مندوب';
            window.currentActiveStaffUid = firebaseUser.uid;
            setupBalancesListener(firebaseUser.uid, profile.name || 'مندوب');
            setupHistoryListener(firebaseUser.uid);
            updateSaleFormForStaff();
        }
    });

    // =============================================
    // دوال التحقق من المندوب ابراهيم وتحديث النموذج
    // =============================================
    function isCurrentStaffIbrahim() {
        const adminSelect = document.getElementById('adminStaffSelect');
        if (adminSelect && adminSelect.value) {
            const opt = adminSelect.options[adminSelect.selectedIndex];
            const optText = opt ? (opt.dataset.staffName || opt.textContent || '') : '';
            if (optText.includes('ابراهيم')) return true;
        }
        if (window.currentActiveStaffName && window.currentActiveStaffName.includes('ابراهيم')) {
            return true;
        }
        if (window.currentStaffProfile) {
            const pName = window.currentStaffProfile.name || window.currentStaffProfile.firstName || '';
            const pPhone = window.currentStaffProfile.phone || '';
            if (pName.includes('ابراهيم') || pPhone === '0923283083') return true;
        }
        return false;
    }

    // صفحة من تُعرض الآن؟ المدير يعاين مندوباً من الشريط، فيرى ما يراه ذلك المندوب لا ما يراه اسمه هو
    function isShownStaffIbrahim() {
        const sel = document.getElementById('adminStaffSelect');
        const isAdmin = !!(window.currentStaffProfile && window.currentStaffProfile.role === 'admin');
        if (isAdmin && sel && sel.value) {
            const opt = sel.options[sel.selectedIndex];
            return String((opt && (opt.dataset.staffName || opt.textContent)) || '').includes('ابراهيم');
        }
        return isCurrentStaffIbrahim();
    }

    // ابراهيم: طريقة الدفع المصرفية تنقسم إلى الصحاري (القيمة القديمة) والشمال
    function updateSaleMethodBankOptions() {
        const sel = document.getElementById('saleMethod');
        if (!sel) return;
        const isIbr = isCurrentStaffIbrahim();
        const bankOpt = sel.querySelector('option[value="تحويلات مصرفية"]');
        let northOpt = sel.querySelector('option[value="حساب الشمال"]');
        if (bankOpt) bankOpt.textContent = isIbr ? 'مصرفي - الصحاري' : 'تحويلات مصرفية';
        const cashOpt = sel.querySelector('option[value="كاش"]');
        let savOpt = sel.querySelector('option[value="المدخرات"]');
        if (cashOpt) cashOpt.textContent = isIbr ? 'كاش - المتحركات' : 'كاش';
        if (isIbr && !savOpt && cashOpt) {
            savOpt = document.createElement('option');
            savOpt.value = 'المدخرات';
            savOpt.textContent = 'كاش - المدخرات';
            cashOpt.after(savOpt);
        } else if (!isIbr && savOpt) {
            savOpt.remove();
        }
        const usdtOpt = sel.querySelector('option[value="USDT"]');
        let usdOpt = sel.querySelector('option[value="USD"]');
        if (isIbr && !usdOpt && usdtOpt) {
            usdOpt = document.createElement('option');
            usdOpt.value = 'USD';
            usdOpt.textContent = 'USD';
            usdtOpt.after(usdOpt);
        } else if (!isIbr && usdOpt) {
            usdOpt.remove();
        }
        if (isIbr && !northOpt && bankOpt) {
            northOpt = document.createElement('option');
            northOpt.value = 'حساب الشمال';
            northOpt.textContent = 'مصرفي - الشمال';
            bankOpt.after(northOpt);
        } else if (!isIbr && northOpt) {
            northOpt.remove();
        }
    }

    function updateWithdrawalWalletOptions() {
        updateSaleMethodBankOptions();
        const walletSelect = document.getElementById('withdrawalWallet');
        if (!walletSelect) return;
        const isIbr = isCurrentStaffIbrahim();
        const currentVal = walletSelect.value;

        if (isIbr) {
            walletSelect.innerHTML = `
                <option value="" selected>اختر المحفظة...</option>
                <option value="ليبيانا">ليبيانا</option>
                <option value="المدار">المدار</option>
                <option value="كاش">كاش - المتحركات</option>
                <option value="المدخرات">كاش - المدخرات</option>
                <option value="حساب المصرفي">المصرفي - الصحاري</option>
                <option value="حساب الشمال">المصرفي - الشمال</option>
                <option value="سداد">سداد</option>
                <option value="USDT">USDT</option>
                <option value="USD">USD</option>
            `;
        } else {
            walletSelect.innerHTML = `
                <option value="" selected>اختر المحفظة...</option>
                <option value="ليبيانا">ليبيانا</option>
                <option value="المدار">المدار</option>
                <option value="كاش">كاش</option>
            `;
        }

        if (currentVal && Array.from(walletSelect.options).some(o => o.value === currentVal)) {
            walletSelect.value = currentVal;
        } else {
            walletSelect.selectedIndex = 0;
        }

        if (typeof window.updateWithdrawalFormLabels === 'function') {
            window.updateWithdrawalFormLabels();
        }
    }

    function updateSaleFormForStaff() {
        const isIbr = isCurrentStaffIbrahim();
        const pointsInput = document.getElementById('salePoints');
        if (pointsInput) {
            pointsInput.placeholder = isIbr ? 'اختر المنتج والمدة، أو سجّل مبيعة مباشرة' : 'اختر المنتج والمدة';
        }
        if (typeof window.updateSalePoints === 'function') window.updateSalePoints();
        if (typeof window.updateSalePrice === 'function') window.updateSalePrice();
        updateWithdrawalWalletOptions();
    }

    // =============================================
    // شريط اختيار المندوب للمدير فقط في لوحة المندوب
    // =============================================
    async function setupAdminStaffSelector() {
        const container = document.getElementById('adminStaffSelectorContainer');
        const select = document.getElementById('adminStaffSelect');
        if (container) container.style.display = 'flex';

        try {
            const snap = await db.collection('customers').where('role', '==', 'staff').get();
            if (select) {
                select.innerHTML = '';
                snap.docs.forEach(doc => {
                    const d = doc.data();
                    const name = d.firstName ? d.firstName.trim() : (d.name ? d.name.trim() : (d.phone || doc.id));
                    const opt = document.createElement('option');
                    opt.value = doc.id;
                    opt.textContent = name;
                    opt.dataset.staffName = name;
                    select.appendChild(opt);
                });

                select.addEventListener('change', () => {
                    const selectedOpt = select.options[select.selectedIndex];
                    if (selectedOpt && selectedOpt.value) {
                        const targetUid = selectedOpt.value;
                        const targetName = selectedOpt.dataset.staffName || selectedOpt.textContent;
                        window.currentActiveStaffName = targetName;
                        window.currentActiveStaffUid = targetUid;
                        setupBalancesListener(targetUid, targetName);
                        setupHistoryListener(targetUid);
                        updateSaleFormForStaff();
                    }
                });

                if (select.options.length > 0) {
                    select.selectedIndex = 0;
                    const firstOpt = select.options[0];
                    window.currentActiveStaffName = firstOpt.dataset.staffName || firstOpt.textContent;
                    window.currentActiveStaffUid = firstOpt.value;
                    setupBalancesListener(firstOpt.value, firstOpt.dataset.staffName || firstOpt.textContent);
                    setupHistoryListener(firstOpt.value);
                    updateSaleFormForStaff();
                }
            }
        } catch (e) {
            console.error('Error setting up admin staff selector:', e);
        }
    }

    // =============================================
    // 2. جلب المنتجات ديناميكياً لتعبئة قائمة "المنتج"
    // =============================================
    // أسماء الأقسام الجديدة: في محتوى الاستوديو المنشور (عام)، والقائمة تطلع فيها الأقسام اللي عندها منتجات بس
    window.mzSectionNames = window.mzSectionNames || {};
    function syncSectionOptions() {
        const sel = document.getElementById('saleProductCategory');
        if (!sel) return;
        const data = window.allProductsData || {};
        const want = Object.keys(data).filter(k => mzIsSectionCat(k) && data[k].length);
        Array.from(sel.options).forEach(o => {
            if (mzIsSectionCat(o.value) && want.indexOf(o.value) === -1 && sel.value !== o.value) o.remove();
        });
        want.forEach(k => {
            let o = Array.from(sel.options).find(x => x.value === k);
            if (!o) { o = document.createElement('option'); o.value = k; sel.appendChild(o); }
            o.textContent = window.mzSectionNames[k] || 'قسم جديد';
        });
    }
    try {
        db.collection('studioPublished').doc('current').onSnapshot(snap => {
            const secs = (snap.exists && snap.data().content && snap.data().content.sections) || {};
            window.mzSectionNames = {};
            Object.keys(secs).forEach(k => { if (mzIsSectionCat(k) && secs[k] && secs[k].name) window.mzSectionNames[k] = String(secs[k].name); });
            syncSectionOptions();
        }, () => { });
    } catch (e) { }

    function fetchProducts() {
        db.collection('products').orderBy('sortOrder', 'asc').onSnapshot((snapshot) => {
            window.allProductsData = { iptv: [], smartApps: [], vip: [] };
            window.productsCategoryMap = {};

            snapshot.forEach(doc => {
                const data = doc.data();
                window.productsCategoryMap[data.name] = data.category;

                // الأقسام الرئيسية الجديدة من الاستوديو (sec_xxxx) تنباع زي الباقي، نقاطها تنكتب يدوي
                if (data.category === 'iptv' || data.category === 'smartApps' || data.category === 'vip' || mzIsSectionCat(data.category)) {
                    if (!window.allProductsData[data.category]) window.allProductsData[data.category] = [];
                    window.allProductsData[data.category].push({
                        id: doc.id,
                        category: data.category,
                        name: data.name,
                        price: data.price,
                        state: data.state || '',
                        plans: Array.isArray(data.plans) ? data.plans : []
                    });
                }
            });

            syncSectionOptions();
            if (typeof window.mzLoadUsd === 'function') window.mzLoadUsd().then(() => { if (typeof window.updateSalePrice === 'function') window.updateSalePrice(); });
            // تحديث القوائم إذا كانت محددة مسبقاً
            if (typeof window.refreshSaleLists === 'function') window.refreshSaleLists();
        }, err => {
            console.error('Error fetching products:', err);
            if (typeof showToast === 'function') {
                showToast('حدث خطأ أثناء جلب المنتجات', 'error');
            }
        });
    }

    // =============================================
    // 3. حساب الأرصدة بشكل حي وإحصائيات اليوم والأرباح
    // =============================================

    // دالة حساب عمولة البيعة الواحدة (Total Commission)
    function calculateTotalCommission(productName, duration) {
        if (typeof window.calculateTotalCommission === 'function') {
            return window.calculateTotalCommission(productName, duration);
        }
        if (!productName || !duration) return 0;
        let cat = window.productsCategoryMap ? window.productsCategoryMap[productName] : null;

        if (!cat) {
            if (duration.includes('مدى') || duration.toLowerCase().includes('life')) cat = 'smart';
            else if (duration.includes('12') || duration.includes('سنة')) cat = 'iptv';
            else if (productName.toUpperCase().includes('VIP') || productName.includes('1') || productName.includes('2')) cat = 'vip';
            else cat = 'iptv';
        }

        let pool = 0;
        if (cat === 'iptv') {
            if (duration.includes('3')) pool = 9;
            else if (duration.includes('6')) pool = 12;
            else if (duration.includes('12') || duration.includes('سنة')) pool = 15;
        } else if (cat === 'smartApps' || cat === 'smart') {
            if (duration.includes('12') || duration.includes('سنة')) pool = 10;
            else if (duration.includes('مدى') || duration.toLowerCase().includes('life')) pool = 20;
        } else if (cat === 'vip') {
            pool = 7.5;
        }
        return pool;
    }

    let currentStaffDocUnsubscribe = null;
    let currentWeeklyProfitUnsubscribe = null;
    let currentGivenDocsUnsubscribe = null;

    function setupBalancesListener(uid, staffName) {
        if (currentStaffDocUnsubscribe) currentStaffDocUnsubscribe();
        if (currentWeeklyProfitUnsubscribe) currentWeeklyProfitUnsubscribe();
        if (currentGivenDocsUnsubscribe) currentGivenDocsUnsubscribe();

        let myDocs = [];
        let givenDocs = [];
        let staffData = {};
        let globalWeeklyProfit = 0;
        let currentCashTotal = 0;
        let currentStaffName = staffName;
        let isIbrahim = (staffName || '').includes('ابراهيم');

        // تم حذف حساب الصافي المكرر بناءً على الأمر بأن تعكس النتائج تماماً من المدير
        function updateNetProfitUI() {
            // لا تفعل شيئاً هنا، التحديث يتم في processBalances مباشرة
        }

        function processBalances() {
            let todayLibyanaSales = 0, todayLibyanaWithdrawals = 0;
            let todayAlmadarSales = 0, todayAlmadarWithdrawals = 0;
            let todayCashSales = 0, todayCashWithdrawals = 0;
            let todayTotalProfit = 0;
            let cumulativeDebtCredit = 0;
            let cumulativeDebtCash = 0;

            const now = new Date();
            const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

            if (window.allTransactionsDocs) {
                const myDocs = window.allTransactionsDocs.filter(doc => doc.data().staffId === uid);
                myDocs.forEach(doc => {
                    const data = doc.data();
                    const isToday = !data.timestamp || (data.timestamp.toDate().getTime() >= startOfDay);

                    if (data.type === "sale") {
                        const price = parseFloat(data.price) || 0;
                        if (data.method === "ليبيانا" && isToday) todayLibyanaSales += price;
                        if (data.method === "المدار" && isToday) todayAlmadarSales += price;
                        if (data.method === "دفع مشترك (ليبيانا + مدار)" && data.splitDetails && isToday) {
                            todayLibyanaSales += parseFloat(data.splitDetails.libyanaAmount) || 0;
                            todayAlmadarSales += parseFloat(data.splitDetails.almadarAmount) || 0;
                        }
                        if ((data.method === "كاش" || data.method === "دين") && isToday) todayCashSales += price;

                        if (isToday) {
                            todayTotalProfit += window.saleCommission(data);
                        }
                    } else if (data.type === "withdrawal") {
                        const amt = parseFloat(data.amount) || 0;
                        if (data.wallet === "ليبيانا" && isToday) todayLibyanaWithdrawals += amt;
                        if (data.wallet === "المدار" && isToday) todayAlmadarWithdrawals += amt;
                        if (data.wallet === "كاش" && isToday) todayCashWithdrawals += amt;
                    } else if (data.type === "debt_transfer") {
                        const amtCash = parseFloat(data.amount) || 0;
                        const amtCredit = parseFloat(data.originalCredit) || 0;
                        cumulativeDebtCredit += amtCredit;
                        cumulativeDebtCash += amtCash;
                    }
                });
            }

            let libyanaSales = 0, libyanaWithdrawals = 0;
            let almadarSales = 0, almadarWithdrawals = 0;
            let cashSales = 0, cashWithdrawals = 0;
            isIbrahim = currentStaffName.includes('ابراهيم');

            // ما قبل آخر إقفال للحساب داخل الأرصدة الأساسية (MizoLedger)
            const countsInBalance = (t) => !window.MizoLedger || window.MizoLedger.counts(t);

            if (window.allTransactionsDocs) {
                window.allTransactionsDocs.forEach(tDoc => {
                    const tData = tDoc.data();
                    if (!countsInBalance(tData)) return;

                    if (tData.type === 'sale') {
                        const p = parseFloat(tData.price) || 0;
                        if (tData.method === 'ليبيانا') {
                            const libyanaRecipientId = tData.creditRecipientId || tData.staffId;
                            if (libyanaRecipientId === uid) {
                                libyanaSales += p;
                            }
                        } else if (tData.method === 'المدار') {
                            const almadarRecipientId = tData.creditRecipientId || tData.staffId;
                            if (almadarRecipientId === uid) {
                                almadarSales += p;
                            }
                        } else if (tData.method === 'دفع مشترك (ليبيانا + مدار)' && tData.splitDetails) {
                            if (tData.splitDetails.libyanaRecipientId === uid) {
                                libyanaSales += parseFloat(tData.splitDetails.libyanaAmount) || 0;
                            }
                            if (tData.splitDetails.almadarRecipientId === uid) {
                                almadarSales += parseFloat(tData.splitDetails.almadarAmount) || 0;
                            }
                        } else if (tData.staffId === uid) {
                            if (tData.method === 'كاش' || tData.method === 'دين') {
                                cashSales += p;
                            }
                        }
                    } else if (tData.type === 'withdrawal') {
                        if (tData.staffId === uid) {
                            const amt = parseFloat(tData.amount) || 0;
                            if (tData.wallet === 'ليبيانا') libyanaWithdrawals += amt;
                            if (tData.wallet === 'المدار') almadarWithdrawals += amt;
                            if (tData.wallet === 'كاش') cashWithdrawals += amt;
                        }
                    } else if (tData.type === 'debt_transfer') {
                        if (tData.staffId === uid) {
                            if (!isIbrahim) {
                                const amt = parseFloat(tData.amount) || 0;
                                if (tData.wallet === 'ليبيانا') cashSales += amt;
                                if (tData.wallet === 'المدار') cashSales += amt;
                            }
                        }
                    }

                    if (tData.debtor === currentStaffName || (tData.debtor && (tData.debtor.includes(currentStaffName) || currentStaffName.includes(tData.debtor)))) {
                        if (tData.type === 'debt_transfer') {
                            const origCredit = parseFloat(tData.originalCredit) || 0;
                            if (tData.wallet === 'ليبيانا') libyanaWithdrawals += origCredit;
                            if (tData.wallet === 'المدار') almadarWithdrawals += origCredit;
                        }
                    }
                });
            }

            const baseLibyana = parseFloat(staffData.baseLibyana) || 0;
            const baseAlmadar = parseFloat(staffData.baseAlmadar) || 0;
            const baseCash = parseFloat(staffData.baseCash) || 0;

            const libyanaTotal = libyanaSales - libyanaWithdrawals + baseLibyana;
            const almadarTotal = almadarSales - almadarWithdrawals + baseAlmadar;

            let cashTotal = cashSales - cashWithdrawals + baseCash;
            const baseProfit = parseFloat(staffData.baseProfit) || 0;
            const duesOwed = parseFloat(staffData.duesOwed) || 0;

            // حصة المندوب من ربح الأسبوع حسب القوانين (نفس دالة لوحة المدير والترحيل)
            let earnedProfit = window.staffProfitShare(currentStaffName, globalWeeklyProfit) + baseProfit;
            // ما دفعه المدير مقدماً من ربح هذا الأسبوع: لا يغيّر ربح الأسبوع، ويُطرح عند الترحيل
            const profitAdvance = parseFloat(staffData.profitAdvance) || 0;

            // الصافي = مطلوب كاش − (المستحقات + ربح الأسبوع − السلفة). موجب: على المندوب
            let netAmount = cashTotal - (duesOwed + earnedProfit - profitAdvance);

            // حسابات خاصة بمندوب ابراهيم (حساب المصرفي / سداد / USDT) من مبيعات وسحوبات المناديب
            let bankSales = 0, sadadSales = 0, usdtSales = 0;
            let bankWithdrawals = 0, sadadWithdrawals = 0, usdtWithdrawals = 0, northWithdrawals = 0, northSales = 0, savingsSales = 0, savingsWithdrawals = 0, usdSales = 0, usdWithdrawals = 0;
            if (isIbrahim && window.allTransactionsDocs) {
                window.allTransactionsDocs.forEach(tDoc => {
                    const tData = tDoc.data();
                    if (!countsInBalance(tData)) return;
                    if (tData.type === 'sale') {
                        const p = parseFloat(tData.price) || 0;
                        const m = (tData.method || '').trim();
                        if (m === 'USD') {
                            usdSales += p;
                        } else if (m === 'المدخرات') {
                            if (tData.staffId === uid) savingsSales += p;
                        } else if (m === 'حساب الشمال') {
                            northSales += p;
                        } else if (m === 'تحويلات مصرفية' || m.includes('مصرف')) {
                            bankSales += p;
                        } else if (m === 'سداد' || m.includes('سداد')) {
                            sadadSales += p;
                        } else if (m.toUpperCase() === 'USDT' || m.toUpperCase().includes('USDT')) {
                            usdtSales += p;
                        }
                    } else if (tData.type === 'withdrawal' || tData.type === 'debt_transfer') {
                        const isIbrTrans = (tData.staffId === uid) || (tData.debtor && (tData.debtor.includes('ابراهيم') || currentStaffName.includes(tData.debtor)));
                        if (isIbrTrans) {
                            const amt = parseFloat(tData.amount) || 0;
                            const w = (tData.wallet || '').trim();
                            if (w === 'USD') {
                                usdWithdrawals += amt;
                            } else if (w === 'المدخرات') {
                                savingsWithdrawals += amt;
                            } else if (w === 'حساب الشمال') {
                                northWithdrawals += amt;
                            } else if (w === 'حساب المصرفي' || w === 'تحويلات مصرفية' || w.includes('مصرف')) {
                                bankWithdrawals += amt;
                            } else if (w === 'سداد' || w.includes('سداد')) {
                                sadadWithdrawals += amt;
                            } else if (w.toUpperCase() === 'USDT' || w.toUpperCase().includes('USDT')) {
                                usdtWithdrawals += amt;
                            }
                        }
                    }
                });
            }

            const baseBank = parseFloat(staffData.baseBank) || 0;
            const baseSadad = parseFloat(staffData.baseSadad) || 0;
            const baseUsdt = parseFloat(staffData.baseUsdt) || 0;

            const bankTotal = bankSales - bankWithdrawals + baseBank;
            const usdTotal = (parseFloat(staffData.baseUsd) || 0) + usdSales - usdWithdrawals;
            const savingsTotal = (parseFloat(staffData.baseSavings) || 0) + savingsSales - savingsWithdrawals;
            const northTotal = (parseFloat(staffData.baseBankNorth) || 0) + northSales - northWithdrawals;
            const sadadTotal = sadadSales - sadadWithdrawals + baseSadad;
            const usdtTotal = usdtSales - usdtWithdrawals + baseUsdt;

            if (document.getElementById("libyanaBalance")) document.getElementById("libyanaBalance").innerHTML = `<span dir="ltr" style="display: inline-block;">${libyanaTotal.toFixed(2)}</span> <span style="font-size: 0.7rem;">د.ل</span>`;
            if (document.getElementById("almadarBalance")) document.getElementById("almadarBalance").innerHTML = `<span dir="ltr" style="display: inline-block;">${almadarTotal.toFixed(2)}</span> <span style="font-size: 0.7rem;">د.ل</span>`;
            if (document.getElementById("cashBalance")) document.getElementById("cashBalance").innerHTML = isIbrahim
                ? `<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;width:100%;min-width:0;overflow:hidden;"><div style="display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;max-width:100%;"><span style="font-size:0.78rem;opacity:0.8;">المتحركات</span><span style="font-weight:700;font-size:clamp(0.8rem,2.6vw,0.95rem);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;" dir="ltr"><span class="" data-amt="1">${cashTotal.toFixed(2)}</span> <small style="font-size:0.65rem;">د.ل</small></span></div><div style="height:1px;background:rgba(255,255,255,0.12);"></div><div style="display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;max-width:100%;"><span style="font-size:0.78rem;opacity:0.8;">المدخرات</span><span style="font-weight:700;font-size:clamp(0.8rem,2.6vw,0.95rem);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;" dir="ltr"><span class="" data-amt="1">${savingsTotal.toFixed(2)}</span> <small style="font-size:0.65rem;">د.ل</small></span></div></div>`
                : `<span dir="ltr" style="display: inline-block;">${cashTotal.toFixed(2)}</span> <span style="font-size: 0.7rem;">د.ل</span>`;

            if (isIbrahim) {
                // تعديل الصناديق لمندوب ابراهيم فقط: حساب المصرفي، سداد، USDT
                const profitCard = document.querySelector('.balance-card-profit');
                if (profitCard) profitCard.className = 'balance-card balance-card-profit balance-card-bank';
                const profitTitleEl = document.getElementById('profitCardTitle') || (profitCard ? profitCard.querySelector('.balance-card-title') : null);
                if (profitTitleEl) profitTitleEl.textContent = 'حساب المصرفي';
                const profitValEl = document.getElementById('profitBalance');
                if (profitValEl) {
                    profitValEl.className = 'balance-card-amount balance-val-bank';
                    profitValEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px;width:100%;min-width:0;overflow:hidden;"><div style="display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;max-width:100%;"><span style="font-size:0.75rem;opacity:0.8;">الصحاري</span><span style="font-weight:700;font-size:clamp(0.8rem,2.6vw,0.95rem);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;" dir="ltr"><span class="card-bank-amount">${bankTotal.toFixed(3)}</span> <small style="font-size:0.65rem;">د.ل</small></span></div><div style="height:1px;background:rgba(255,255,255,0.12);"></div><div style="display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;max-width:100%;"><span style="font-size:0.75rem;opacity:0.8;">الشمال</span><span style="font-weight:700;font-size:clamp(0.8rem,2.6vw,0.95rem);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;" dir="ltr"><span class="">${northTotal.toFixed(3)}</span> <small style="font-size:0.65rem;">د.ل</small></span></div></div>`;
                }

                const duesCard = document.querySelector('.balance-card-dues');
                if (duesCard) duesCard.className = 'balance-card balance-card-dues balance-card-sadad';
                const duesTitleEl = document.getElementById('duesCardTitle') || (duesCard ? duesCard.querySelector('.balance-card-title') : null);
                if (duesTitleEl) duesTitleEl.textContent = 'سداد';
                const duesValEl = document.getElementById('duesBalance');
                if (duesValEl) {
                    duesValEl.className = 'balance-card-amount balance-val-sadad';
                    duesValEl.innerHTML = `<span class="balance-val-amount card-sadad-amount" dir="ltr" style="display: inline-block;">${sadadTotal.toFixed(2)}</span> <span class="balance-val-currency" style="font-size: 0.7rem;">د.ل</span>`;
                }

                const netCard = document.querySelector('.balance-card-net');
                if (netCard) netCard.className = 'balance-card balance-card-net balance-card-usdt';
                const netTitleEl = document.getElementById('netCardTitle') || (netCard ? netCard.querySelector('.balance-card-title') : null);
                if (netTitleEl) netTitleEl.textContent = 'الدولار';
                const netValEl = document.getElementById('netBalance');
                if (netValEl) {
                    netValEl.className = 'balance-card-amount balance-val-usdt';
                    netValEl.innerHTML = `<div style="display:flex;align-items:stretch;gap:10px;width:100%;min-width:0;margin-top:6px;"><div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;"><span style="font-size:0.8rem;opacity:0.8;">USDT</span><span style="font-weight:700;font-size:clamp(0.85rem,2.6vw,1.05rem);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;" dir="ltr"><span class="card-usdt-amount">${usdtTotal.toFixed(2)}</span> <small style="font-size:0.65rem;">$</small></span></div><div style="width:1px;background:rgba(255,255,255,0.12);"></div><div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;"><span style="font-size:0.8rem;opacity:0.8;">USD</span><span style="font-weight:700;font-size:clamp(0.85rem,2.6vw,1.05rem);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;" dir="ltr"><span class="">${usdTotal.toFixed(2)}</span> <small style="font-size:0.65rem;">$</small></span></div></div>`;
                }
            } else {
                // باقي المناديب: ربح الأسبوع، مستحقات، الصافي
                const profitCard = document.querySelector('.balance-card-profit');
                if (profitCard) profitCard.className = 'balance-card balance-card-profit';
                const profitTitleEl = document.getElementById('profitCardTitle') || (profitCard ? profitCard.querySelector('.balance-card-title') : null);
                if (profitTitleEl) profitTitleEl.textContent = 'ربح الأسبوع';
                const profitEl = document.querySelector("#profitBalance .card-profit-amount");
                if (profitEl) {
                    profitEl.textContent = earnedProfit.toFixed(2);
                }
                if (profitTitleEl) {
                    profitTitleEl.textContent = profitAdvance > 0.004
                        ? 'ربح الأسبوع (مدفوع مقدماً ' + profitAdvance.toFixed(2) + ')'
                        : 'ربح الأسبوع';
                }

                const duesCard = document.querySelector('.balance-card-dues');
                if (duesCard) duesCard.className = 'balance-card balance-card-dues';
                const duesTitleEl = document.getElementById('duesCardTitle') || (duesCard ? duesCard.querySelector('.balance-card-title') : null);
                if (duesTitleEl) duesTitleEl.textContent = 'مستحقات';
                if (document.getElementById("duesBalance")) document.getElementById("duesBalance").innerHTML = `<span class="balance-val-amount card-dues-amount" dir="ltr" style="display: inline-block;">${duesOwed.toFixed(2)}</span> <span class="balance-val-currency" style="font-size: 0.7rem;">د.ل</span>`;

                const netCard = document.querySelector('.balance-card-net');
                if (netCard) netCard.className = 'balance-card balance-card-net';
                const netTitleEl = document.getElementById('netCardTitle') || (netCard ? netCard.querySelector('.balance-card-title') : null);
                if (netTitleEl) {
                    netTitleEl.textContent = netAmount > 0.004 ? 'الصافي — عليك' : (netAmount < -0.004 ? 'الصافي — لك' : 'الصافي');
                }
                const netEl = document.querySelector("#netBalance .card-net-amount");
                if (netEl) {
                    netEl.textContent = Math.abs(netAmount).toFixed(2);
                    if (netAmount > 0.004) {
                        netEl.style.color = 'var(--danger-color, #f87171)';
                    } else if (netAmount < -0.004) {
                        netEl.style.color = 'var(--success-color, #4ade80)';
                    } else {
                        netEl.style.color = '#ffffff';
                    }
                }
            }

            if (document.getElementById("staffTodayProfit") && !activeFilterStartDate && !activeFilterEndDate) {
                document.getElementById("staffTodayProfit").innerHTML = `${todayTotalProfit.toFixed(2)} <span style="font-size: 1rem;">د.ل</span>`;
            }

            if (document.getElementById("cumulativeDebtCredit")) {
                document.getElementById("cumulativeDebtCredit").innerHTML = `${cumulativeDebtCredit.toFixed(2)} <span style="font-size: 1rem;">د.ل</span>`;
            }
            if (document.getElementById("cumulativeDebtCash")) {
                document.getElementById("cumulativeDebtCash").innerHTML = `${cumulativeDebtCash.toFixed(2)} <span style="font-size: 1rem;">د.ل</span>`;
            }
        }

        // تتبع بيانات المندوب الحي
        currentStaffDocUnsubscribe = db.collection('customers').doc(uid).onSnapshot(doc => {
            if (doc.exists) {
                staffData = doc.data();

                const nameToDisplay = staffData.firstName ? staffData.firstName.trim() : (staffData.name ? staffData.name.trim().split(' ')[0] : (staffName ? staffName.split(' ')[0] : 'مندوب غير معروف'));
                currentStaffName = nameToDisplay;
                isIbrahim = currentStaffName.includes('ابراهيم');

                if (document.getElementById('staffCardName')) {
                    document.getElementById('staffCardName').innerHTML = `<i class="fas fa-user-tie"></i> ${nameToDisplay}`;
                }
                if (document.getElementById('staffCardPhone')) {
                    document.getElementById('staffCardPhone').textContent = staffData.phone || 'غير متوفر';
                }

                if (document.getElementById('debtBoxTitle')) {
                    const first = nameToDisplay.split(' ')[0];
                    document.getElementById('debtBoxTitle').innerHTML = `<i class="fas fa-hand-holding-usd"></i> ديون ${first}`;
                }

                // ترحيل تلقائي لأي أرباح أسبوع سابق لم تُدفع إلى خانة "مستحقات" (للمناديب الثلاثة فقط)
                if (!isIbrahim && typeof window.getCurrentWeekKey === 'function' && staffData.lastWeekStart !== window.getCurrentWeekKey()) {
                    window.rolloverUnpaidWeeklyProfit(uid);
                }

                // العمليات لحساب الأرصدة: بعد آخر إقفال للحساب فقط (وأسبوع الربح واليوم)، وكلها إن لم
                // يتم إقفال بعد. كان يُنزّل كل العمليات منذ أول يوم مع كل فتح لصفحة المندوب.
                const subscribeStaffTransactions = () => {
                    if (currentGivenDocsUnsubscribe) currentGivenDocsUnsubscribe();
                    const now = new Date();
                    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                    const weekStart = (typeof window.getLibyaWeekStart === 'function') ? window.getLibyaWeekStart() : null;
                    const from = window.MizoLedger ? window.MizoLedger.windowStart([dayStart, weekStart]) : null;
                    let q = db.collection('transactions');
                    if (from) q = q.where('timestamp', '>=', firebase.firestore.Timestamp.fromDate(from));
                    currentGivenDocsUnsubscribe = q.onSnapshot(snapshot => {
                        window.allTransactionsDocs = snapshot.docs;
                        processBalances();
                    }, err => {
                        console.error("Error listening to all balances:", err);
                    });
                };
                if (!window._staffLedgerSubscribed && window.MizoLedger) {
                    window._staffLedgerSubscribed = true;
                    window.MizoLedger.subscribe(subscribeStaffTransactions);
                } else {
                    subscribeStaffTransactions();
                }

                processBalances();
            }
        }, err => {
            console.error("Error listening to staff data:", err);
        });


        window.reprocessStaffBalances = processBalances;

        // الاستماع لجميع عمليات الأسبوع الحالي لحساب إجمالي أرباح الشركة
        const d = (typeof window.getLibyaWeekStart === 'function') ? window.getLibyaWeekStart() : (() => {
            const dt = new Date();
            dt.setHours(0, 0, 0, 0);
            const day = dt.getDay();
            const diff = (day === 6) ? 0 : (day + 1);
            dt.setDate(dt.getDate() - diff);
            return dt;
        })();

        let lastWeeklySnapshot = null;
        function recalculateWeeklyProfit() {
            if (!lastWeeklySnapshot) return;
            let total = 0;
            lastWeeklySnapshot.forEach(doc => {
                const data = doc.data();
                total += window.saleCommission(data);
            });
            globalWeeklyProfit = total;
            processBalances();
        }
        window.recalculateWeeklyProfit = recalculateWeeklyProfit;

        currentWeeklyProfitUnsubscribe = db.collection('transactions').where('timestamp', '>=', d).onSnapshot(snapshot => {
            lastWeeklySnapshot = snapshot;
            recalculateWeeklyProfit();
        }, err => {
            console.error("Error listening to global transactions:", err);
        });
    }

    // =============================================
    // سجل حركات المندوب وتصفيته (History & Filter)
    // =============================================
    let staffTransactionsDocs = [];
    let activeFilterStartDate = null;
    let activeFilterEndDate = null;

    function renderStaffHistory() {
        const tbody = document.getElementById('staffHistoryTableBody');
        const logTitleEl = document.getElementById('salesLogTitle');
        const profitTitleEl = document.querySelector('#staffProfitCard .profit-title');
        const profitAmountEl = document.getElementById('staffTodayProfit');

        const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
        const now = new Date();

        let filterStartMillis = 0;
        let filterEndMillis = Infinity;
        let isMultiDay = false;
        let titleText = '';
        let emptyMsg = 'لا توجد عمليات مسجلة في هذا اليوم';
        let profitCardTitleText = '<i class="fas fa-hand-holding-usd"></i> إجمالي أرباح المبيعات لليوم';

        if (!activeFilterStartDate && !activeFilterEndDate) {
            // الحالة الافتراضية: اليوم الحالي
            const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
            const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
            filterStartMillis = startOfDay.getTime();
            filterEndMillis = endOfDay.getTime();

            const dayName = days[now.getDay()];
            const dateStr = now.toLocaleDateString('en-GB');
            titleText = `<i class="fas fa-history"></i> سجل عمليات المندوب (اليوم: ${dayName} ${dateStr})`;
            emptyMsg = 'لا توجد عمليات مسجلة في هذا اليوم';
            profitCardTitleText = '<i class="fas fa-hand-holding-usd"></i> إجمالي أرباح المبيعات لليوم';
        } else {
            filterStartMillis = activeFilterStartDate.getTime();
            filterEndMillis = activeFilterEndDate.getTime();

            const isSameDay = activeFilterStartDate.toDateString() === activeFilterEndDate.toDateString();
            if (isSameDay) {
                isMultiDay = false;
                const dayName = days[activeFilterStartDate.getDay()];
                const dateStr = activeFilterStartDate.toLocaleDateString('en-GB');
                titleText = `<i class="fas fa-history"></i> سجل عمليات المندوب (اليوم: ${dayName} ${dateStr})`;
                emptyMsg = 'لا توجد عمليات مسجلة في هذا اليوم';
                profitCardTitleText = '<i class="fas fa-hand-holding-usd"></i> إجمالي أرباح المبيعات لليوم';
            } else {
                isMultiDay = true;
                const startStr = activeFilterStartDate.toLocaleDateString('en-GB');
                const endStr = activeFilterEndDate.toLocaleDateString('en-GB');
                titleText = `<i class="fas fa-history"></i> سجل عمليات المندوب (الفترة: من ${startStr} إلى ${endStr})`;
                emptyMsg = 'لا توجد عمليات مسجلة في هذه الفترة';
                profitCardTitleText = '<i class="fas fa-hand-holding-usd"></i> إجمالي أرباح المبيعات للفترة المحددة';
            }
        }

        if (logTitleEl) logTitleEl.innerHTML = titleText;
        if (profitTitleEl) profitTitleEl.innerHTML = profitCardTitleText;

        // فرز و تصفية العمليات
        const sortedDocs = [...staffTransactionsDocs];
        sortedDocs.sort((a, b) => {
            const dataA = a.data();
            const dataB = b.data();
            const tA = (dataA.timestamp && typeof dataA.timestamp.toMillis === 'function') ? dataA.timestamp.toMillis() : (dataA.timestamp ? new Date(dataA.timestamp).getTime() : Date.now());
            const tB = (dataB.timestamp && typeof dataB.timestamp.toMillis === 'function') ? dataB.timestamp.toMillis() : (dataB.timestamp ? new Date(dataB.timestamp).getTime() : Date.now());
            return tB - tA;
        });

        let filteredProfit = 0;
        let matchingCount = 0;
        let html = '';

        sortedDocs.forEach(doc => {
            const data = doc.data();
            const tMillis = (data.timestamp && typeof data.timestamp.toMillis === 'function') ? data.timestamp.toMillis() : (data.timestamp ? new Date(data.timestamp).getTime() : Date.now());

            // التحقق من النطاق الزمني
            if (tMillis < filterStartMillis || tMillis > filterEndMillis) {
                return;
            }

            matchingCount++;

            // حساب الربح للعمليات المفلترة
            if (data.type === 'sale') {
                filteredProfit += window.saleCommission(data);
            }

            let dateStr = 'الآن';
            if (data.timestamp) {
                const d = (typeof data.timestamp.toDate === 'function') ? data.timestamp.toDate() : new Date(data.timestamp);
                const formattedTime = new Intl.DateTimeFormat('en-US', {
                    hour: '2-digit', minute: '2-digit', hour12: true
                }).format(d);

                if (isMultiDay) {
                    const dFormatted = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
                    dateStr = `<span dir="ltr">${dFormatted} ${formattedTime}</span>`;
                } else {
                    dateStr = `<span dir="ltr">${formattedTime}</span>`;
                }
            }

            // نسخة مُهرَّبة للعرض فقط (الأرباح حُسبت أعلاه من البيانات الأصلية)
            const vw = escRecordForHtml(data);
            if (vw.type === 'sale') {
                let methodDisplay = vw.method || '-';
                if ((vw.method === 'ليبيانا' || vw.method === 'المدار') && vw.creditRecipientName) {
                    const rName = vw.creditRecipientName.split(' ')[0];
                    methodDisplay += ` <br><span style="font-size:0.75rem; color:#888;">(الرصيد لـ: ${rName})</span>`;
                } else if (vw.method === 'دفع مشترك (ليبيانا + مدار)' && vw.splitDetails) {
                    const lName = vw.splitDetails.libyanaRecipientName ? vw.splitDetails.libyanaRecipientName.split(' ')[0] : '';
                    const aName = vw.splitDetails.almadarRecipientName ? vw.splitDetails.almadarRecipientName.split(' ')[0] : '';
                    methodDisplay = `<span style="font-weight:bold; color:#58a6ff;">دفع مشترك:</span><br>` +
                        `<span style="font-size:0.75rem; color:#c084fc;">ليبيانا: ${vw.splitDetails.libyanaAmount} د.ل (${lName})</span><br>` +
                        `<span style="font-size:0.75rem; color:#81c784;">المدار: ${vw.splitDetails.almadarAmount} د.ل (${aName})</span>`;
                }
                let badgeText = 'مبيعة';
                const isIbrUser = isCurrentStaffIbrahim();
                const isDirectWithoutProduct = (vw.isDirectSale || vw.product === 'مبيعة مباشرة' || !vw.duration);
                if (isIbrUser && isDirectWithoutProduct) {
                    const m = (vw.method || '').trim();
                    if (m === 'USD') {
                        badgeText = 'إضافة USD';
                    } else if (m === 'المدخرات') {
                        badgeText = 'إضافة للمدخرات';
                    } else if (m === 'حساب الشمال') {
                        badgeText = 'إضافة رصيد الشمال';
                    } else if (m === 'تحويلات مصرفية' || m.includes('مصرف')) {
                        badgeText = 'إضافة رصيد مصرفي';
                    } else if (m === 'سداد' || m.includes('سداد')) {
                        badgeText = 'إضافة سداد';
                    } else if (m.toUpperCase() === 'USDT' || m.toUpperCase().includes('USDT')) {
                        badgeText = 'إضافة USDT';
                    } else if (m === 'كاش') {
                        badgeText = 'إضافة كاش';
                    } else if (m === 'ليبيانا' || m === 'المدار' || m.includes('مشترك')) {
                        badgeText = 'إضافة رصيد';
                    }
                }

                html += `
                  <tr>
                      <td style="text-align: right;">${dateStr}</td>
                      <td><span class="badge badge-sale">${badgeText}</span></td>
                      <td>${vw.product || ''} ${vw.duration ? ' - ' + vw.duration : ''}</td>
                      <td>${vw.price}${/^USDT?$/i.test(String(vw.method || '').trim()) ? ' $' : ''}</td>
                      <td>${methodDisplay}</td>
                      <td><button class="btn-delete-trans" onclick="deleteTransaction('${doc.id}')" title="إلغاء العملية"><i class="fas fa-trash"></i></button></td>
                  </tr>
                `;
            } else if (vw.type === 'withdrawal') {
                let badgeText = 'سحب رصيد';
                const w = (vw.wallet || '').trim();
                if (w === 'كاش') badgeText = 'سحب كاش';
                else if (w === 'USD') badgeText = 'سحب USD';
                else if (w === 'المدخرات') badgeText = 'سحب من المدخرات';
                else if (w === 'حساب الشمال') badgeText = 'سحب الشمال';
                else if (w === 'حساب المصرفي' || w === 'تحويلات مصرفية' || w.includes('مصرف')) badgeText = 'سحب مصرفي';
                else if (w === 'سداد' || w.includes('سداد')) badgeText = 'سحب سداد';
                else if (w.toUpperCase() === 'USDT' || w.toUpperCase().includes('USDT')) badgeText = 'سحب USDT';

                const debtorFirst = vw.debtor ? vw.debtor.split(' ')[0] : '';
                const displayReason = vw.reason || (debtorFirst ? `من: ${debtorFirst}` : '-');
                let walletDisplay = vw.wallet || '-';
                if (debtorFirst && vw.reason && vw.reason !== vw.debtor) {
                    walletDisplay += ` <br><span style="font-size:0.75rem; color:#888;">(من: ${debtorFirst})</span>`;
                }
                html += `
                  <tr>
                      <td style="text-align: right;">${dateStr}</td>
                      <td><span class="badge badge-withdrawal">${badgeText}</span></td>
                      <td>${displayReason}</td>
                      <td>${vw.amount}</td>
                      <td>${walletDisplay}</td>
                      <td><button class="btn-delete-trans" onclick="deleteTransaction('${doc.id}')" title="إلغاء العملية"><i class="fas fa-trash"></i></button></td>
                  </tr>
                `;
            } else if (vw.type === 'debt_transfer') {
                const debtorFirst = vw.debtor ? vw.debtor.split(' ')[0] : '';
                const convFactor = (window.currentStaffRules && window.currentStaffRules.transfers && !isNaN(window.currentStaffRules.transfers.debtCreditFactor))
                    ? Number(window.currentStaffRules.transfers.debtCreditFactor)
                    : 0.75;
                const rawVal = (vw.originalCredit !== undefined && vw.originalCredit !== null && vw.originalCredit !== '')
                    ? Number(vw.originalCredit)
                    : ((vw.wallet === 'ليبيانا' || vw.wallet === 'المدار') && vw.amount ? Math.round(Number(vw.amount) / convFactor) : Number(vw.amount));
                const transferVal = isNaN(rawVal) ? (vw.originalCredit || vw.amount) : (rawVal % 1 === 0 ? rawVal : rawVal.toFixed(2));
                let badgeText = 'سحب رصيد';
                const w = (vw.wallet || '').trim();
                if (w === 'كاش') badgeText = 'سحب كاش';
                else if (w === 'USD') badgeText = 'سحب USD';
                else if (w === 'المدخرات') badgeText = 'سحب من المدخرات';
                else if (w === 'حساب الشمال') badgeText = 'سحب الشمال';
                else if (w === 'حساب المصرفي' || w === 'تحويلات مصرفية' || w.includes('مصرف')) badgeText = 'سحب مصرفي';
                else if (w === 'سداد' || w.includes('سداد')) badgeText = 'سحب سداد';
                else if (w.toUpperCase() === 'USDT' || w.toUpperCase().includes('USDT')) badgeText = 'سحب USDT';

                const displayReason = vw.reason || (debtorFirst ? `من: ${debtorFirst}` : '-');
                let walletDisplay = vw.wallet || '-';
                if (debtorFirst && vw.reason && vw.reason !== vw.debtor) {
                    walletDisplay += ` <br><span style="font-size:0.75rem; color:#888;">(من: ${debtorFirst})</span>`;
                }
                html += `
                  <tr>
                      <td style="text-align: right;">${dateStr}</td>
                      <td><span class="badge badge-debt">${badgeText}</span></td>
                      <td>${displayReason}</td>
                      <td>${transferVal}</td>
                      <td>${walletDisplay}</td>
                      <td><button class="btn-delete-trans" onclick="deleteTransaction('${doc.id}')" title="إلغاء العملية"><i class="fas fa-trash"></i></button></td>
                  </tr>
                `;
            }
        });

        if (profitAmountEl) {
            profitAmountEl.innerHTML = `${filteredProfit.toFixed(2)} <span style="font-size: 1rem;">د.ل</span>`;
        }

        if (tbody) {
            if (matchingCount === 0 || html === '') {
                tbody.innerHTML = `<tr><td colspan="6" class="table-empty-message">${emptyMsg}</td></tr>`;
            } else {
                tbody.innerHTML = html;
            }
        }
    }

    let currentHistoryUnsubscribe = null;
    function setupHistoryListener(uid) {
        if (currentHistoryUnsubscribe) currentHistoryUnsubscribe();
        currentHistoryUnsubscribe = db.collection('transactions')
            .where('staffId', '==', uid)
            .onSnapshot({ includeMetadataChanges: true }, snapshot => {
                staffTransactionsDocs = snapshot.docs;
                renderStaffHistory();
                // لمستمع تغيير القوانين خارج هذا النطاق (كان يبحث عن الاسم فلا يجده فلا يُحدَّث السجل)
                window.renderStaffHistory = renderStaffHistory;
            }, err => {
                console.error("Error listening to history:", err);
            });
    }

    // دوال تصفية السجل المتاحة في window
    window.searchHistory = function () {
        const startInput = document.getElementById('historyStartDate') ? document.getElementById('historyStartDate').value.trim() : '';
        const endInput = document.getElementById('historyEndDate') ? document.getElementById('historyEndDate').value.trim() : '';

        if (!startInput && !endInput) {
            if (typeof showToast === 'function') {
                showToast("يرجى اختيار تاريخ للبحث", "warning");
            } else {
                showAlert("يرجى اختيار تاريخ للبحث");
            }
            return;
        }

        let startDate = null;
        let endDate = null;

        if (startInput) {
            const [y, m, d] = startInput.split('-').map(Number);
            startDate = new Date(y, m - 1, d, 0, 0, 0, 0);
        }

        if (endInput) {
            const [y, m, d] = endInput.split('-').map(Number);
            endDate = new Date(y, m - 1, d, 23, 59, 59, 999);
        }

        // إذا اختار تاريخ واحد فقط في أحد الحقلين
        if (startDate && !endDate) {
            endDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 23, 59, 59, 999);
        } else if (!startDate && endDate) {
            startDate = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 0, 0, 0, 0);
        }

        if (startDate > endDate) {
            if (typeof showToast === 'function') {
                showToast("تاريخ البداية يجب أن يكون قبل أو يساوي تاريخ النهاية", "error");
            } else {
                showAlert("تاريخ البداية يجب أن يكون قبل أو يساوي تاريخ النهاية");
            }
            return;
        }

        activeFilterStartDate = startDate;
        activeFilterEndDate = endDate;
        renderStaffHistory();
    };

    window.resetHistory = function () {
        const startEl = document.getElementById('historyStartDate');
        const endEl = document.getElementById('historyEndDate');

        if (startEl) {
            startEl.value = '';
            if (startEl._flatpickr) startEl._flatpickr.clear();
        }
        if (endEl) {
            endEl.value = '';
            if (endEl._flatpickr) endEl._flatpickr.clear();
        }

        activeFilterStartDate = null;
        activeFilterEndDate = null;
        renderStaffHistory();
    };

    // =============================================
    // 4. إعداد وتجهيز النماذج (تسجيل بيع / تسجيل سحب)
    // =============================================
    async function setupForms(uid) {
        if (window.staffFormsInitialized) return;
        window.staffFormsInitialized = true;

        // --- إدارة قوائم المنتجات والمدة ---
        const selectCategory = document.getElementById('saleProductCategory');
        const selectItemContainer = document.getElementById('saleProductItemContainer');
        const selectItem = document.getElementById('saleProductItem');
        const itemLabel = document.getElementById('saleProductItemLabel');
        const selectDuration = document.getElementById('saleDuration');
        const saleMethodSelect = document.getElementById('saleMethod');
        const saleRecipientContainer = document.getElementById('saleRecipientContainer');
        const saleRecipientSelect = document.getElementById('saleRecipient');

        const saleSplitContainer = document.getElementById('saleSplitContainer');
        const splitLibyanaAmountInput = document.getElementById('splitLibyanaAmount');
        const splitLibyanaRecipientSelect = document.getElementById('splitLibyanaRecipient');
        const splitAlmadarAmountInput = document.getElementById('splitAlmadarAmount');
        const splitAlmadarRecipientSelect = document.getElementById('splitAlmadarRecipient');

        function resetSaleForm() {
            if (selectCategory) {
                selectCategory.selectedIndex = 0;
                selectCategory.value = '';
            }
            if (selectItem) {
                selectItem.innerHTML = '<option value="" selected>اختر نوع المنتج أولاً...</option>';
                selectItem.selectedIndex = 0;
                selectItem.value = '';
            }
            if (selectItemContainer) {
                selectItemContainer.classList.add('hidden-group');
            }
            if (selectDuration) {
                selectDuration.innerHTML = '<option value="" selected>اختر المنتج أولاً...</option>';
                selectDuration.selectedIndex = 0;
                selectDuration.value = '';
            }
            const priceInput = document.getElementById('salePrice');
            if (priceInput) priceInput.value = '';

            if (saleMethodSelect) {
                saleMethodSelect.selectedIndex = 0;
                saleMethodSelect.value = '';
            }
            if (saleRecipientSelect) {
                saleRecipientSelect.selectedIndex = 0;
                saleRecipientSelect.value = '';
            }
            if (saleRecipientContainer) {
                saleRecipientContainer.classList.add('hidden-group');
            }
            if (splitLibyanaAmountInput) splitLibyanaAmountInput.value = '';
            if (splitAlmadarAmountInput) splitAlmadarAmountInput.value = '';
            if (splitLibyanaRecipientSelect) {
                splitLibyanaRecipientSelect.selectedIndex = 0;
                splitLibyanaRecipientSelect.value = '';
            }
            if (splitAlmadarRecipientSelect) {
                splitAlmadarRecipientSelect.selectedIndex = 0;
                splitAlmadarRecipientSelect.value = '';
            }
            if (saleSplitContainer) {
                saleSplitContainer.classList.add('hidden-group');
            }
            updateSalePoints();
            updateSalePrice();
        }

        /**
         * النقاط تنكتب وحدها من جدول القوانين (getSalePoints) والخانة مقفلة، فلا يغلط فيها المندوب بالسهو.
         * زر «تعديل» يفتحها للمبيعة هذي فقط (مواسم التخفيضات)، وترجع تنقفل مع تغيير المنتج أو بعد التسجيل.
         * مفتوحة من الأول بس لباقة ما لهاش نقاط في الجدول. نفس القاعدة لكل المناديب (ابراهيم كمان، طلب المالك 2026-12-22).
         */
        let pointsManual = false;
        const pointsToggle = document.getElementById('salePointsToggle');
        if (pointsToggle) {
            pointsToggle.addEventListener('click', () => {
                pointsManual = !pointsManual;
                updateSalePoints();
                const input = document.getElementById('salePoints');
                if (pointsManual && input) { input.focus(); input.select(); }
            });
        }

        function updateSalePoints() {
            const input = document.getElementById('salePoints');
            const hint = document.getElementById('salePointsHint');
            if (!input) return;
            const cat = selectCategory ? selectCategory.value : '';
            const product = selectItem ? selectItem.value : '';
            const duration = selectDuration ? selectDuration.value : '';
            const isIbr = isCurrentStaffIbrahim();
            // خانة النقاط مخفية حتى تُختار المدة / الباقة، مثل خانة اسم المنتج
            const pointsGroup = document.getElementById('salePointsGroup');
            if (pointsGroup) pointsGroup.classList.toggle('hidden-group', !duration);
            const key = [cat, product, duration, isIbr ? 'i' : ''].join('|');
            const changed = input.dataset.autoFor !== key;
            input.dataset.autoFor = key;
            if (changed) pointsManual = false;
            const showToggle = (on) => {
                if (!pointsToggle) return;
                pointsToggle.hidden = !on;
                pointsToggle.querySelector('span').textContent = pointsManual ? 'استعادة' : 'تعديل';
                pointsToggle.querySelector('i').className = pointsManual ? 'fas fa-undo' : 'fas fa-pen';
            };

            const setHint = (cls, text) => {
                if (!hint) return;
                hint.className = 'sale-points-hint' + (cls ? ' ' + cls : '');
                hint.textContent = text;
            };

            if (!cat || !product || !duration) {
                // بدون منتج ما فيش نقاط تنخصم (مبيعة مباشرة أو لسه ما اختارش): الخانة فاضية ومقفولة
                input.value = '';
                input.readOnly = true;
                showToggle(false);
                setHint('', isIbr ? 'تُكتب النقاط تلقائياً حسب المنتج والمدة. ويمكنك التسجيل من دون منتج («مبيعة مباشرة») فلا يُخصم شيء من المخزن'
                    : 'تُكتب النقاط تلقائياً حسب المنتج والمدة');
                return;
            }
            const r = window.getSalePoints(cat, product, duration);
            if (r.points !== null) {
                // مقفولة على نقاط الجدول لكل المناديب؛ «تعديل» يفتحها للمبيعة هذي (زي السعر)
                if (changed || !pointsManual) input.value = r.points;
                input.readOnly = !pointsManual;
                showToggle(true);
                if (pointsManual) setHint('warn', 'النقاط العادية: ' + r.points + ' — اكتب النقاط بعد التخفيض');
                else setHint('ok', 'النقاط التي ستُخصم من المخزن: ' + r.points);
            } else {
                if (changed) input.value = '';
                input.readOnly = false;
                pointsManual = false;
                showToggle(false);
                setHint('warn', mzIsSectionCat(cat) ? 'منتج من قسم جديد: اكتب نقاطه بنفسك (هي ربحك في هذه المبيعة)'
                    : 'لا توجد نقاط محددة لهذه الباقة — اكتب النقاط بنفسك وأبلغ المدير');
            }
        }
        window.updateSalePoints = updateSalePoints;

        /**
         * السعر ينكتب وحده من أسعار الموقع (خطط المنتج في products) حسب المنتج والمدة، والخانة مقفلة
         * زي النقاط. زر «تعديل» يفتحها للمبيعة هذي (تخفيض أو سعر خاص)، وترجع تنقفل مع تغيير المنتج
         * أو المدة أو بعد التسجيل، والسعر المعدّل يبان للمدير في سجل النشاط.
         * مفتوحة من الأول لو الباقة ما لهاش سعر في الموقع، وفي البيع بكود شركة (سعره من الكود).
         */
        let priceManual = false;
        const priceToggle = document.getElementById('salePriceToggle');
        if (priceToggle) {
            priceToggle.addEventListener('click', () => {
                priceManual = !priceManual;
                const pi = document.getElementById('salePrice');
                if (!priceManual && pi) pi.dataset.typed = '';
                updateSalePrice();
                const input = document.getElementById('salePrice');
                if (priceManual && input) { input.focus(); input.select(); }
            });
        }

        // «typed» = المندوب كتب السعر بيده: ما يتبدلش بسعر الموقع لين يتغير المنتج/المدة أو يضغط «رجّعه»
        (function () {
            const pi = document.getElementById('salePrice');
            if (pi) pi.addEventListener('input', () => { if (!pi.readOnly) pi.dataset.typed = '1'; });
        })();
        function updateSalePrice() {
            const input = document.getElementById('salePrice');
            const hint = document.getElementById('salePriceHint');
            if (!input) return;
            const cat = selectCategory ? selectCategory.value : '';
            const product = selectItem ? selectItem.value : '';
            const duration = selectDuration ? selectDuration.value : '';
            // USDT بالدولار (طلب المالك 2026-12-25): السعر من جدول الدولار، لا من سعر الدينار
            const mEl = document.getElementById('saleMethod');
            const isUsd = !!mEl && mEl.value === 'USDT';
            const cur = isUsd ? ' $' : ' د.ل';
            // الصندوق مخفي حتى يُختار المنتج والمدة، فيظهر مع صندوق النقاط (طلب المالك 2026-12-25).
            // ابراهيم مستثنى: يسجّل قيمة بأي طريقة دفع من دون منتج، فيراه دائماً
            const shownIbr = isShownStaffIbrahim();
            const priceGroup = document.getElementById('salePriceGroup');
            if (priceGroup) priceGroup.classList.toggle('hidden-group', !(shownIbr || (cat && product && duration)));
            const setCurrency = (usd) => {
                const lab = document.getElementById('salePriceLabel');
                if (lab) lab.textContent = 'سعر البيع الفعلي (' + (usd ? '$' : 'د.ل') + ')';
            };
            setCurrency(isUsd);
            const key = [cat, product, duration, isUsd ? 'usd' : ''].join('|');
            const changed = input.dataset.autoFor !== key;
            input.dataset.autoFor = key;
            if (changed) { priceManual = false; input.dataset.typed = ''; }
            // سعر مكتوب باليد لنفس المنتج والمدة يبقى مفتوح وما يتبدلش، حتى لو وصل سعر موقع جديد
            if (!changed && input.dataset.typed === '1') priceManual = true;
            const showToggle = (on) => {
                if (!priceToggle) return;
                priceToggle.hidden = !on;
                priceToggle.querySelector('span').textContent = priceManual ? 'استعادة' : 'تعديل';
                priceToggle.querySelector('i').className = priceManual ? 'fas fa-undo' : 'fas fa-pen';
            };
            const setHint = (cls, text) => {
                if (!hint) return;
                hint.className = 'sale-points-hint' + (cls ? ' ' + cls : '');
                hint.textContent = text;
            };
            input.dataset.sitePrice = '';
            // بيع برقم طلب الموقع: السعر من الطلب (السيرفر حسبه للطريقة اللي اختارها الزبون)، والمندوب
            // يقدر يعدّله (تخفيض)، والفرق يبان للمدير في سجل النشاط
            // سعر معروف (من الطلب أو الكود): الخانة مقفلة عليه، وزر «تعديل» يفتحها مثل سعر الموقع (طلب المالك 2026-12-25)
            const lockTo = (base, label) => {
                input.dataset.sitePrice = String(base);
                if (!priceManual) input.value = base;
                input.readOnly = !priceManual;
                showToggle(true);
                if (priceManual) setHint('warn', label + ': ' + base + c2 + ' — اكتب السعر الجديد');
                else setHint('ok', label + ': ' + base + c2);
            };
            let c2 = cur;
            const order = window.MizoOrder && window.MizoOrder.pending;
            if (order) {
                const hasPrice = order.priceNum !== null && order.priceNum !== undefined;
                if (input.dataset.orderFor !== order.ref) {
                    input.dataset.orderFor = order.ref;
                    priceManual = false; input.dataset.typed = '';
                    if (!hasPrice) input.value = '';
                }
                if (hasPrice) {
                    c2 = order.currency === 'USD' ? ' $' : ' د.ل';
                    setCurrency(order.currency === 'USD');
                    lockTo(order.priceNum, 'سعر الطلب');
                    if (order.currency === 'USD' && !isUsd) setHint('warn', 'طلب USDT بالدولار (' + order.priceNum + ' $) — اختر طريقة الدفع «USDT»');
                    return;
                }
                input.readOnly = false;
                priceManual = false;
                showToggle(false);
                setHint('warn', 'سعر الطلب يحتاج تأكيداً (' + (order.priceText || '') + ') — اكتب السعر الذي اتفقت عليه');
                return;
            }
            input.dataset.orderFor = '';
            // بيع بكود الشركة: السعر من الكود (company-codes.js يضعه في dataset.codePrice)
            if (window.MizoCodes && window.MizoCodes.pending) {
                const cp = input.dataset.codePrice;
                if (cp !== undefined && cp !== '' && !isNaN(parseFloat(cp))) { lockTo(parseFloat(cp), 'سعر الكود'); return; }
                input.readOnly = false;
                priceManual = false;
                showToggle(false);
                setHint('warn', 'الكود بلا سعر محدد — اكتب سعر البيع');
                return;
            }
            if (!cat || !product || !duration) {
                if (changed) input.value = '';
                input.readOnly = false;
                showToggle(false);
                setHint('', shownIbr ? 'يُكتب السعر تلقائياً بعد اختيار المنتج والمدة، ويمكنك كتابة قيمة هنا من دون منتج (مبيعة مباشرة)'
                    : 'يُكتب السعر تلقائياً من أسعار الموقع حسب المنتج والمدة');
                return;
            }
            const sitePrice = isUsd
                ? (window.MizoUsdPlanPrice ? window.MizoUsdPlanPrice(cat, product, duration) : null)
                : (window.MizoPlanPrice ? window.MizoPlanPrice(cat, product, duration) : null);
            const siteLabel = isUsd ? 'سعر USDT' : 'سعر الموقع';
            if (sitePrice !== null) {
                input.dataset.sitePrice = String(sitePrice);
                if (changed || !priceManual) input.value = sitePrice;
                input.readOnly = !priceManual;
                showToggle(true);
                if (priceManual) setHint('warn', siteLabel + ': ' + sitePrice + cur + ' — اكتب السعر الجديد');
                else setHint('ok', siteLabel + ': ' + sitePrice + cur);
            } else if (isUsd) {
                if (changed || input.dataset.typed !== '1') input.value = '';
                input.readOnly = false;
                priceManual = false;
                showToggle(false);
                setHint('warn', 'لا يوجد سعر بالدولار لهذه الباقة — اكتب السعر بالدولار ($)');
            } else {
                // سعر تلقائي قديم (الموقع شال السعر أو صار نص): يتمسح، ما يتسجلش بالغلط
                if (changed || input.dataset.typed !== '1') input.value = '';
                input.readOnly = false;
                priceManual = false;
                showToggle(false);
                setHint('warn', 'لا يوجد سعر لهذه الباقة في الموقع — اكتب السعر بنفسك');
            }
        }
        window.updateSalePrice = updateSalePrice;

        /**
         * إعادة بناء القوائم مع الإبقاء على اختيار المندوب: تحديث المنتجات أو القوانين من السحابة أثناء
         * تعبئة النموذج كان يمسح المنتج والمدة. في بيع بكود شركة الاختيار ثابت، فيرجع ولو لم يكن في القائمة.
         */
        window.refreshSaleLists = function () {
            if (!selectCategory || !selectCategory.value) return;
            const item = selectItem.value, duration = selectDuration.value;
            // بيع بكود شركة أو برقم طلب: الاختيار ثابت (يرجع ولو مش في القائمة)، والسعر ما يتبدلش
            const byCode = !!(window.MizoCodes && window.MizoCodes.pending) || !!(window.MizoOrder && window.MizoOrder.pending);
            const restore = (sel, value) => {
                if (!value) return false;
                if (!Array.from(sel.options).some(o => o.value === value)) {
                    if (!byCode) return false;
                    sel.add(new Option(value, value));
                }
                sel.value = value;
                return true;
            };
            const input = document.getElementById('salePoints');
            const typed = input ? input.value : '', typedFor = input ? input.dataset.autoFor : '', wasManual = pointsManual;
            // السعر يتحفظ قبل إعادة بناء القوائم: تغيير النوع يصفّر الخانة
            const priceInput = document.getElementById('salePrice');
            const typedPrice = priceInput ? priceInput.value : '', priceFor = priceInput ? priceInput.dataset.autoFor : '', priceWasManual = priceManual,
                priceWasTyped = !!(priceInput && priceInput.dataset.typed === '1');
            selectCategory.dispatchEvent(new Event('change'));
            if (!restore(selectItem, item)) return;
            populateDurations(selectCategory.value, item);
            restore(selectDuration, duration);
            updateSalePoints();
            updateSalePrice();
            // سعر كتبه بيده لنفس المنتج والمدة: ما يتمسحش مع تحديث المنتجات من السحابة
            if (priceInput && priceInput.dataset.autoFor === priceFor && !byCode) {
                if (priceWasTyped) {
                    priceInput.dataset.typed = '1';
                    updateSalePrice();
                    priceInput.value = typedPrice;
                } else if (priceWasManual) { priceManual = true; updateSalePrice(); }
            } else if (priceInput && byCode && priceInput.dataset.autoFor === priceFor) {
                priceInput.value = typedPrice; // سعر الكود يبقى كما هو
            }
            // نقاط كتبها بيده لنفس المنتج والمدة: ما تنمسحش
            if (input && input.dataset.autoFor === typedFor) {
                if (wasManual) { pointsManual = true; updateSalePoints(); }
                if (!input.readOnly) input.value = typed;
            }
        };
        selectDuration.addEventListener('change', updateSalePoints);
        selectDuration.addEventListener('change', updateSalePrice);

        function populateDurations(category, productName) {
            selectDuration.innerHTML = '<option value="" selected>اختر المدة / الباقة...</option>';

            if (category === 'iptv') {
                selectDuration.insertAdjacentHTML('beforeend', '<option value="3 أشهر" data-points="9">3 أشهر (9 د.ل)</option>');
                selectDuration.insertAdjacentHTML('beforeend', '<option value="6 أشهر" data-points="12">6 أشهر (12 د.ل)</option>');
                selectDuration.insertAdjacentHTML('beforeend', '<option value="12 شهر" data-points="15">12 شهر (15 د.ل)</option>');
            } else if (category === 'smartApps' || category === 'smart') {
                selectDuration.insertAdjacentHTML('beforeend', '<option value="سنة واحدة" data-points="10">12 شهر (10 د.ل)</option>');
                selectDuration.insertAdjacentHTML('beforeend', '<option value="مدى الحياة" data-points="20">مدى الحياة (20 د.ل)</option>');
            } else if (category === 'vip') {
                selectDuration.insertAdjacentHTML('beforeend', '<option value="شهر واحد" data-points="7.5">شهر واحد (7.5 د.ل)</option>');
                selectDuration.insertAdjacentHTML('beforeend', '<option value="3 أشهر" data-points="7.5">3 أشهر (7.5 د.ل)</option>');
                selectDuration.insertAdjacentHTML('beforeend', '<option value="6 أشهر" data-points="7.5">6 أشهر (7.5 د.ل)</option>');
                selectDuration.insertAdjacentHTML('beforeend', '<option value="سنة واحدة" data-points="7.5">12 شهر (7.5 د.ل)</option>');
            } else if (mzIsSectionCat(category)) {
                // قسم جديد: المدد هي اشتراكات المنتج نفسه في الموقع (السعر ينكتب وحده، النقاط يدوي)
                const prod = ((window.allProductsData || {})[category] || []).find(x => x.name === productName);
                if (!prod) selectDuration.innerHTML = '<option value="" selected>اختر المنتج أولاً...</option>';
                (prod ? prod.plans : []).forEach(pl => {
                    const v = String((pl && pl.duration) || '').trim();
                    if (!v || Array.from(selectDuration.options).some(x => x.value === v)) return;
                    const o = document.createElement('option');
                    o.value = v; o.textContent = v;
                    selectDuration.appendChild(o);
                });
            } else {
                selectDuration.innerHTML = '<option value="" selected>اختر المنتج أولاً...</option>';
            }
            // المدة اللي ما تنباعش في الباقة (مثلاً VIP 1 لشهر) ما تظهرش. منتج غير معروف: تبقى كل المدد
            Array.from(selectDuration.options).forEach(o => {
                if (o.value && window.getSalePoints(category, productName, o.value).reason === 'none') o.remove();
            });
            updateSalePoints();
            updateSalePrice();
        }

        selectCategory.addEventListener('change', () => {
            const cat = selectCategory.value;
            selectItem.innerHTML = '<option value="" selected>اختر المنتج...</option>';
            selectDuration.innerHTML = '<option value="" selected>اختر المنتج أولاً...</option>';

            if (cat && window.allProductsData && window.allProductsData[cat]) {
                selectItemContainer.classList.remove('hidden-group');
                if (cat === 'iptv') itemLabel.textContent = 'اختر سيرفر الـ IPTV';
                else if (cat === 'smartApps') itemLabel.textContent = 'اختر برنامج سمارت';
                else if (cat === 'vip') itemLabel.textContent = 'اختر باقة VIP';
                else itemLabel.textContent = 'اختر المنتج';

                // حالة يضعها المدير بيده من الاستوديو: تنبيه بجانب الاسم فقط، ولا تمنع تسجيل البيعة
                const states = { out: 'انتهت الكمية', off: 'غير متوفر', hide: 'مخفي من الموقع' };
                window.allProductsData[cat].forEach(p => {
                    const option = document.createElement('option');
                    option.value = p.name;
                    option.textContent = p.name + (p.price ? ` - ${p.price} د.ل` : '') + (states[p.state] ? ` (${states[p.state]})` : '');
                    selectItem.appendChild(option);
                });

                if (window.allProductsData[cat].length === 1) {
                    selectItem.selectedIndex = 1;
                    populateDurations(cat, selectItem.value);
                }
            } else {
                selectItemContainer.classList.add('hidden-group');
            }
            updateSalePoints();
            updateSalePrice();
        });

        selectItem.addEventListener('change', () => {
            if (selectItem.value) {
                populateDurations(selectCategory.value, selectItem.value);
            } else {
                populateDurations('', '');
            }
        });

        // --- التحكم في إظهار حقول الدفع واستلام الرصيد ---
        if (saleMethodSelect) {
            // تبديل الطريقة من/إلى USDT يبدّل العملة والسعر
            saleMethodSelect.addEventListener('change', () => { if (typeof updateSalePrice === 'function') updateSalePrice(); });
            saleMethodSelect.addEventListener('change', () => {
                const method = saleMethodSelect.value;
                if (method === 'ليبيانا' || method === 'المدار') {
                    if (saleRecipientContainer) saleRecipientContainer.classList.remove('hidden-group');
                    if (saleSplitContainer) saleSplitContainer.classList.add('hidden-group');
                    if (saleRecipientSelect) {
                        saleRecipientSelect.selectedIndex = 0;
                        saleRecipientSelect.value = '';
                    }
                } else if (method === 'دفع مشترك (ليبيانا + مدار)') {
                    if (saleRecipientContainer) saleRecipientContainer.classList.add('hidden-group');
                    if (saleSplitContainer) saleSplitContainer.classList.remove('hidden-group');
                    if (saleRecipientSelect) {
                        saleRecipientSelect.selectedIndex = 0;
                        saleRecipientSelect.value = '';
                    }
                    // حساب ذكي افتراضي إذا كان السعر مدخلاً
                    const priceInput = document.getElementById('salePrice');
                    const curPrice = priceInput ? parseFloat(priceInput.value) : 0;
                    if (curPrice > 0 && splitLibyanaAmountInput && !splitLibyanaAmountInput.value) {
                        const half = Math.round((curPrice / 2) * 100) / 100;
                        splitLibyanaAmountInput.value = half;
                        if (splitAlmadarAmountInput) splitAlmadarAmountInput.value = (curPrice - half).toFixed(2);
                    }
                } else {
                    if (saleRecipientContainer) saleRecipientContainer.classList.add('hidden-group');
                    if (saleSplitContainer) saleSplitContainer.classList.add('hidden-group');
                    if (saleRecipientSelect) {
                        saleRecipientSelect.selectedIndex = 0;
                        saleRecipientSelect.value = '';
                    }
                }
            });
        }

        // الحساب التلقائي المتبادل بين رصيد ليبيانا والمدار
        if (splitLibyanaAmountInput && splitAlmadarAmountInput) {
            splitLibyanaAmountInput.addEventListener('input', () => {
                const priceInput = document.getElementById('salePrice');
                const totalPrice = priceInput ? parseFloat(priceInput.value) : 0;
                const libyanaVal = parseFloat(splitLibyanaAmountInput.value);
                if (!isNaN(libyanaVal) && totalPrice > 0) {
                    const remaining = Math.max(0, totalPrice - libyanaVal);
                    splitAlmadarAmountInput.value = (remaining > 0) ? remaining : '';
                }
            });

            splitAlmadarAmountInput.addEventListener('input', () => {
                const priceInput = document.getElementById('salePrice');
                const totalPrice = priceInput ? parseFloat(priceInput.value) : 0;
                const almadarVal = parseFloat(splitAlmadarAmountInput.value);
                if (!isNaN(almadarVal) && totalPrice > 0) {
                    const remaining = Math.max(0, totalPrice - almadarVal);
                    splitLibyanaAmountInput.value = (remaining > 0) ? remaining : '';
                }
            });
        }

        // --- تسجيل البيع (النسخة المحدثة بدعم النقاط وتوجيه المخزن) ---
        // مبيعة وحدة في نفس الوقت: الضغط مرتين أثناء انتظار الجلسة كان يبعت طلبين
        // =============================================
        // رقم طلب الموقع (MZ-XXXXXX): المندوب يكتبه → السيرفر يرجّع الطلب (بيانات الزبون مخفية جزئياً) →
        // المنتج والمدة يتعبّوا ويتقفلوا، والسعر من الطلب (يقدر يعدّله، والفرق يبان للمدير). المبيعة تقفل
        // الطلب في نفس المعاملة (recordSaleAtomically)، والقوانين ترفض مبيعة ثانية لنفس الطلب.
        // =============================================
        // busy: البحث شغال (الخانة والتسجيل وكود الشركة مقفولين لين يرجع). lookupSeq: رد قديم يتجاهل.
        const MizoOrder = { pending: null, busy: false };
        window.MizoOrder = MizoOrder;
        let orderLookupSeq = 0;
        // نفس normalizeRef في السيرفر: 'mz7k4p9x' أو '7K4P9X' أو 'MZ - 7K4P9X' → 'MZ-7K4P9X' أو ''
        function normOrderRef(v) {
            let s = String(v == null ? '' : v).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).toUpperCase().replace(/[\s\-_.·]/g, '');
            if (s.length === 8 && s.indexOf('MZ') === 0) s = s.slice(2);
            return /^[A-Z0-9]{6}$/.test(s) ? 'MZ-' + s : '';
        }
        MizoOrder.normRef = normOrderRef;
        const orderInput = document.getElementById('saleOrderRef');
        const orderFetchBtn = document.getElementById('saleOrderFetch');
        const orderCard = document.getElementById('saleOrderCard');
        // «رقم طلب الموقع» زر يُفتح مثل «بيع بكود الشركة» (طلب المالك 2026-12-25)
        const orderBody = document.getElementById('saleOrderBody');
        const orderHead = document.getElementById('saleOrderHead');
        function setOrderOpen(open) {
            if (!orderBody) return;
            orderBody.hidden = !open;
            const box = orderBody.parentNode;
            if (box && box.classList) box.classList.toggle('open', !!open);
            if (orderHead) orderHead.setAttribute('aria-expanded', open ? 'true' : 'false');
            const chev = document.getElementById('saleOrderChev');
            if (chev) chev.className = open ? 'fas fa-chevron-up' : 'fas fa-chevron-down';
        }
        // الزرّان بجانب بعض؛ المفتوح منهما (أو الذي فيه بيع بكود مقفول) يأخذ السطر كاملاً حتى تتسع الخانة
        (function syncSaleModeRow() {
            const row = document.getElementById('saleModeRow');
            if (!row || typeof MutationObserver === 'undefined') return;
            const sync = () => {
                const cc = document.getElementById('ccStaff');
                const body = document.getElementById('ccStaffBody');
                const lock = document.getElementById('ccStaffLock');
                const ccOpen = !!(body && body.style.display !== 'none') || !!(lock && lock.children.length);
                if (cc) cc.classList.toggle('mz-wide', ccOpen);
                const og = document.getElementById('saleOrderGroup');
                if (og) og.classList.toggle('mz-wide', !!(orderBody && !orderBody.hidden));
            };
            new MutationObserver(sync).observe(row, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'hidden'] });
            sync();
        })();
        function focusOrderInput() { setOrderOpen(true); if (orderInput) orderInput.focus(); }
        if (orderHead) orderHead.addEventListener('click', () => {
            const open = !!(orderBody && orderBody.hidden);
            setOrderOpen(open);
            if (open && orderInput && !orderInput.readOnly) orderInput.focus();
        });
        const ORDER_STATUS_AR = { new: 'جديد', paid: 'مدفوع', done: 'تم', cancelled: 'ملغى' };
        const escOrder = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

        function lockOrderFields(on) {
            [selectCategory, selectItem].forEach(s => { if (s) s.disabled = !!on; });
            if (selectDuration) selectDuration.disabled = !!(on && MizoOrder.pending && MizoOrder.pending.durationLocked);
            if (orderInput) orderInput.readOnly = !!on;
        }

        function renderOrderCard(o, err) {
            if (!orderCard) return;
            if (!o && !err) { orderCard.hidden = true; orderCard.innerHTML = ''; return; }
            orderCard.hidden = false;
            if (err) {
                orderCard.className = 'sale-order-card bad';
                orderCard.innerHTML = '<i class="fas fa-exclamation-triangle"></i> ' + escOrder(err);
                return;
            }
            const price = o.priceNum !== null && o.priceNum !== undefined ? o.priceNum + (o.currency === 'USD' ? ' $' : ' د.ل') : (escOrder(o.priceText) + ' (السعر يحتاج إلى تأكيد)');
            orderCard.className = 'sale-order-card ok';
            orderCard.innerHTML =
                '<div class="sale-order-head"><b dir="ltr">' + escOrder(o.ref) + '</b> <span class="sale-order-status">' + escOrder(ORDER_STATUS_AR[o.status] || o.status) + '</span>' +
                '<button type="button" class="sale-order-clear" id="saleOrderClear" title="إلغاء الربط"><i class="fas fa-times"></i> إلغاء الربط</button></div>' +
                '<div>👤 ' + escOrder(o.customer && o.customer.name) + ' — <span dir="ltr">' + escOrder(o.customer && o.customer.phone) + '</span></div>' +
                '<div>📦 ' + escOrder(o.productName) + ' — ' + escOrder(o.duration) + '</div>' +
                '<div>💵 ' + price + ' — دفع في الموقع بـ: ' + escOrder(o.methodLabel) + '</div>' +
                (o.durationLocked ? '' : '<div class="sale-order-warn">اختر المدة بنفسك (مدة الطلب: ' + escOrder(o.duration) + ')</div>');
            const clr = document.getElementById('saleOrderClear');
            if (clr) clr.addEventListener('click', () => clearOrder(false));
            // العميل طلب إلغاء طلبه (ما دفعش): المندوب يلغيه، والعميل يوصله إشعار. السيرفر يرفض لو فيه دفع.
            if (o.status === 'new') {
                const row = document.createElement('div');
                row.className = 'sale-order-cancel';
                const cb = document.createElement('button');
                cb.type = 'button';
                cb.className = 'sale-order-clear';
                cb.innerHTML = '<i class="fas fa-ban"></i> إلغاء الطلب (طلب العميل)';
                cb.addEventListener('click', () => {
                    if (cb.dataset.sure !== '1') {
                        cb.dataset.sure = '1';
                        cb.innerHTML = '<i class="fas fa-exclamation-triangle"></i> هل أنت متأكد؟ اضغط مرة أخرى للإلغاء';
                        setTimeout(() => { if (cb.isConnected) { cb.dataset.sure = ''; cb.innerHTML = '<i class="fas fa-ban"></i> إلغاء الطلب (طلب العميل)'; } }, 5000);
                        return;
                    }
                    cb.disabled = true;
                    functions.httpsCallable('orderRemove', { timeout: 15000 })({ ref: o.ref }).then(() => {
                        if (typeof showToast === 'function') showToast('تم إلغاء الطلب ' + o.ref + ' — أُرسل إشعار إلى العميل', 'success');
                        clearOrder(false);
                    }).catch((e) => {
                        const m = String((e && e.message) || '');
                        const say = (t) => { if (typeof showToast === 'function') showToast(t, 'error'); };
                        // حذفه العميل، أو انتهت مهلته قبل الضغطة: لا شيء يُلغى، ويُفكّ ربطه بالنموذج
                        if (m === 'no-order') { say('لم يعد الطلب ' + o.ref + ' موجوداً (حذفه العميل أو انتهت مهلته).'); clearOrder(false); return; }
                        cb.disabled = false;
                        say(m === 'need-reason' ? 'في هذا الطلب دفع («دفعت» أو مؤكد)، فلا يُلغى من هنا. احذفه أو ارفضه من صندوق «طلبات الدفع» أعلى هذا القسم.'
                            : m === 'linked' ? 'سُجّلت لهذا الطلب مبيعة، فلا يمكن إلغاؤه.'
                            : m === 'not-unpaid' ? 'تغيّرت حالة الطلب، فلم يُلغَ. اجلبه من جديد.'
                            : 'تعذّر الإلغاء — تأكد من الإنترنت وأعد المحاولة');
                    });
                });
                row.appendChild(cb);
                orderCard.appendChild(row);
            }
        }

        function clearOrder(keepInput) {
            const had = !!MizoOrder.pending;
            MizoOrder.pending = null;
            lockOrderFields(false);
            renderOrderCard(null);
            if (orderInput && !keepInput) orderInput.value = '';
            const pi = document.getElementById('salePrice');
            if (pi) { delete pi.dataset.orderFor; if (had) { pi.dataset.autoFor = ''; updateSalePrice(); } }
            if (MizoOrder.applyVisibility) MizoOrder.applyVisibility();
        }
        MizoOrder.clear = clearOrder;

        function selectValue(sel, value) {
            if (!sel || !value) return false;
            if (!Array.from(sel.options).some(o => o.value === value)) sel.add(new Option(value, value));
            sel.value = value;
            return true;
        }

        async function fetchOrder() {
            if (saleInFlight || !orderInput || MizoOrder.busy) return;
            if (MizoOrder.pending) return;
            if (window.MizoCodes && window.MizoCodes.pending) {
                renderOrderCard(null, 'يوجد كود شركة مستعمل في النموذج — أكمله أو ألغِه قبل جلب الطلب');
                return;
            }
            const raw = orderInput.value.trim();
            if (!raw) { renderOrderCard(null, 'اكتب رقم الطلب الذي أرسله الزبون'); focusOrderInput(); return; }
            if (!normOrderRef(raw)) { renderOrderCard(null, 'رقم الطلب غير صحيح — شكله: MZ-7K4P9X'); focusOrderInput(); return; }
            if (typeof functions === 'undefined' || !functions) { renderOrderCard(null, 'خدمة السيرفر غير متاحة الآن'); return; }
            // البحث شغال: الخانة والتسجيل وكود الشركة مقفولين لين يرجع الرد (ما يتبدلش الرقم في النص)
            const seq = ++orderLookupSeq;
            MizoOrder.busy = true;
            orderInput.readOnly = true;
            if (orderFetchBtn) orderFetchBtn.disabled = true;
            renderOrderCard(null, 'جاري البحث عن الطلب...');
            if (orderCard) orderCard.className = 'sale-order-card';
            try {
                const o = (await functions.httpsCallable('lookupOrderByRef', { timeout: 15000 })({ ref: raw })).data;
                if (seq !== orderLookupSeq) return;                       // رد قديم
                if (saleInFlight || MizoOrder.pending || (window.MizoCodes && window.MizoCodes.pending) ||
                    normOrderRef(orderInput.value) !== o.ref) {
                    renderOrderCard(null, 'تغيّر النموذج أثناء البحث — اضغط «اجلب الطلب» مرة أخرى');
                    return;
                }
                if (o.linked || o.status === 'done') { renderOrderCard(null, 'الطلب ' + o.ref + ' مسجّل من قبل (تم)، ولا يمكن تسجيله مرتين.'); return; }
                if (o.status === 'cancelled') { renderOrderCard(null, 'الطلب ' + o.ref + ' ملغى.'); return; }
                const cat = o.category === 'smart' ? 'smartApps' : o.category;
                if (!selectCategory || !Array.from(selectCategory.options).some(x => x.value === cat)) {
                    renderOrderCard(null, 'نوع المنتج في الطلب غير معروف: ' + (o.category || ''));
                    return;
                }
                selectCategory.value = cat;
                selectCategory.dispatchEvent(new Event('change'));
                // اسم المنتج لازم يكون نفسه في قائمتك: المخزن والنقاط مربوطين بالاسم. لو المنتج تسمّى من
                // جديد بعد الطلب، ما نضيفوش الاسم القديم (المبيعة تمشي بلا خصم من المخزن) — المدير يربطه
                if (!Array.from(selectItem.options).some(x => x.value === o.productName)) {
                    renderOrderCard(null, 'المنتج «' + (o.productName || '') + '» غير موجود بهذا الاسم في قائمتك (ربما تغيّر اسمه) — امسح رقم الطلب وسجّل المبيعة كالمعتاد، ثم اطلب من المدير ربطها بالطلب من «طلبات الموقع»');
                    return;
                }
                selectValue(selectItem, o.productName);
                populateDurations(cat, o.productName);
                // مدة الطلب ← نفس المدة في قائمة المندوب (بالمفتاح: «12 شهر (سنة)» = «12 شهر»).
                // مدة ما تتعرفش: ما نربطوش من هنا (المبيعة لازم تكون نفس الباقة) — المدير يربطه يدوي.
                let durOpt = null;
                if (o.planKey && typeof _planDurationKey === 'function') {
                    durOpt = Array.from(selectDuration.options).find(x => x.value && _planDurationKey(x.value) === o.planKey) || null;
                }
                if (!durOpt) {
                    renderOrderCard(null, 'مدة الطلب «' + (o.duration || '') + '» غير موجودة في قائمة المدد — امسح رقم الطلب وسجّل المبيعة كالمعتاد، ثم اطلب من المدير ربطها بالطلب من «طلبات الموقع»');
                    return;
                }
                o.durationLocked = true;
                MizoOrder.pending = o;
                selectDuration.value = durOpt.value;
                updateSalePoints();
                if (o.currency === 'USD' && saleMethodSelect && Array.from(saleMethodSelect.options).some(x => x.value === 'USDT')) {
                    saleMethodSelect.value = 'USDT';
                    saleMethodSelect.dispatchEvent(new Event('change'));
                }
                updateSalePrice();
                lockOrderFields(true);
                renderOrderCard(o);
                if (typeof showToast === 'function') showToast('تم جلب الطلب ' + o.ref + ' — اختر طريقة الدفع ثم سجّل المبيعة', 'success');
            } catch (e) {
                if (seq !== orderLookupSeq) return;
                MizoOrder.pending = null;
                const code = String((e && e.code) || '').replace('functions/', '');
                const msg = code === 'not-found' ? 'لا يوجد طلب بهذا الرقم. الطلب الذي لا يُدفع خلال 5 دقائق يُحذف تلقائياً. إن وصل المبلغ فعلاً فامسح رقم الطلب وسجّل المبيعة بدونه.'
                    : code === 'invalid-argument' ? 'رقم الطلب غير صحيح. شكله: MZ-7K4P9X'
                    : code === 'resource-exhausted' ? 'أكثرت من البحث في هذه الساعة. انتظر قليلاً ثم أعد المحاولة.'
                    : code === 'permission-denied' ? 'البحث برقم الطلب للمناديب فقط (أو حسابك موقوف).'
                    : 'تعذّر جلب الطلب. تأكد من الإنترنت وأعد المحاولة.';
                renderOrderCard(null, msg);
            } finally {
                if (seq === orderLookupSeq) {
                    MizoOrder.busy = false;
                    if (orderFetchBtn) orderFetchBtn.disabled = false;
                    if (!MizoOrder.pending) orderInput.readOnly = false;
                    if (MizoOrder.applyVisibility) MizoOrder.applyVisibility();
                }
            }
        }
        MizoOrder.fetch = fetchOrder;
        // صندوق «طلبات الدفع» (staff-pay.js): بعد ما الطلب يتجاب، طريقة الدفع ولمن الرصيد يتعبّوا من الطلب
        // (المندوب يقدر يبدّلهم). recipientUid = صاحب الرقم اللي الزبون حوّل عليه.
        MizoOrder.prefillPay = function (saleMethod, recipientUid) {
            if (!saleMethodSelect || !saleMethod) return;
            if (!Array.from(saleMethodSelect.options).some(x => x.value === saleMethod)) return;
            saleMethodSelect.value = saleMethod;
            saleMethodSelect.dispatchEvent(new Event('change'));
            if ((saleMethod === 'ليبيانا' || saleMethod === 'المدار') && saleRecipientSelect && recipientUid &&
                Array.from(saleRecipientSelect.options).some(x => x.value === recipientUid)) {
                saleRecipientSelect.value = recipientUid;
            }
        };
        if (orderFetchBtn) orderFetchBtn.addEventListener('click', fetchOrder);
        if (orderInput) orderInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fetchOrder(); } });

        // خانة رقم الطلب تبان بس لما المدير مشغّل نظام الطلبات من لوحته (systemSettings/orders.enabled)،
        // وتتحدث مباشرة لو شغّله أو طفّاه. طلب مربوط أو بحث شغال يخليها ظاهرة لين يكمل أو يتلغى.
        // قراءة فاشلة (النت مثلاً): تبان، حتى ما يضيعش ربط طلب سجّله زبون قبل الإيقاف.
        (function () {
            const group = document.getElementById('saleOrderGroup');
            if (!group) return;
            let on = false;
            const apply = () => { group.classList.toggle('is-off', !(on || MizoOrder.pending || MizoOrder.busy)); };
            MizoOrder.applyVisibility = apply;
            if (typeof db === 'undefined' || !db) { on = true; apply(); return; }
            apply();
            if (typeof window.__mzOrdersFlagUnsub === 'function') window.__mzOrdersFlagUnsub();
            window.__mzOrdersFlagUnsub = db.collection('systemSettings').doc('orders').onSnapshot(snap => {
                on = !!(snap.exists && snap.data() && snap.data().enabled === true);
                apply();
            }, () => { on = true; apply(); });
        })();

        let saleInFlight = false;
        document.getElementById('btnRecordSale').addEventListener('click', async () => {
            const btn = document.getElementById('btnRecordSale');
            if (saleInFlight || (btn && btn.disabled)) return;

            const cat = selectCategory ? selectCategory.value : '';
            const product = selectItem ? selectItem.value : (document.getElementById('saleProductItem') ? document.getElementById('saleProductItem').value : '');
            const duration = selectDuration ? selectDuration.value : (document.getElementById('saleDuration') ? document.getElementById('saleDuration').value : '');

            // استثناء للمندوب ابراهيم: يمكنه تسجيل مبيعة مباشرة بدون اختيار نوع المنتج أو الباقة أو عدد النقاط
            const isIbrahimUser = isCurrentStaffIbrahim();
            const isProductSpecified = !!(cat && product && duration);

            if (!isIbrahimUser || isProductSpecified) {
                if (!cat) {
                    if (typeof showToast === 'function') showToast('يرجى اختيار نوع المنتج (IPTV / سمارت / VIP)', 'error');
                    else showAlert('يرجى اختيار نوع المنتج');
                    if (selectCategory) selectCategory.focus();
                    return;
                }

                if (!product) {
                    if (typeof showToast === 'function') showToast('يرجى اختيار اسم المنتج من القائمة', 'error');
                    else showAlert('يرجى اختيار اسم المنتج');
                    if (selectItem) selectItem.focus();
                    return;
                }

                if (!duration) {
                    if (typeof showToast === 'function') showToast('يرجى اختيار المدة / الباقة', 'error');
                    else showAlert('يرجى اختيار المدة / الباقة');
                    if (selectDuration) selectDuration.focus();
                    return;
                }
            }

            const priceInput = document.getElementById('salePrice');
            const price = priceInput ? parseFloat(priceInput.value) : NaN;
            // سعر الموقع والكود لحظة الضغط: تحديث من السحابة أو تبديل كود أثناء الانتظار ما يغيرهمش
            const sitePriceAtSale = priceInput ? parseFloat(priceInput.dataset.sitePrice || '') : NaN;
            const codeSaleAtStart = window.MizoCodes ? window.MizoCodes.pending : null;
            // طلب الموقع المربوط لحظة الضغط (ما يتبدلش أثناء الانتظار)
            const orderAtStart = window.MizoOrder ? window.MizoOrder.pending : null;
            if (orderAtStart && codeSaleAtStart) {
                if (typeof showToast === 'function') showToast('لا يمكن تسجيل كود شركة ورقم طلب في المبيعة نفسها — ألغِ أحدهما', 'error');
                return;
            }
            // رقم طلب مكتوب بس مش مربوط (البحث شغال، أو انرفض الربط لأن مندوب ثاني سبقك): ما تتسجلش
            // مبيعة عادية بالغلط — لازم «اجلب الطلب» من جديد، أو مسح الخانة صراحة لو المبيعة عادية
            if (window.MizoOrder && window.MizoOrder.busy) {
                if (typeof showToast === 'function') showToast('انتظر حتى يكتمل جلب الطلب', 'error');
                return;
            }
            const typedOrderRef = orderInput ? orderInput.value.trim() : '';
            if (typedOrderRef && (!orderAtStart || normOrderRef(typedOrderRef) !== orderAtStart.ref)) {
                if (typeof showToast === 'function') showToast('رقم الطلب مكتوب لكنه غير مربوط — اضغط «اجلب الطلب»، أو امسح الخانة إن كانت المبيعة عادية', 'error');
                else showAlert('رقم الطلب مكتوب لكنه غير مربوط');
                focusOrderInput();
                return;
            }
            // النقاط كما هي لحظة الضغط (الخانة ممكن تتغير أثناء الانتظار)
            const pointsManualAtPress = pointsManual;
            const pointsTypedAtPress = (document.getElementById('salePoints') || { value: '' }).value.trim();
            if (isNaN(price) || price <= 0) {
                if (typeof showToast === 'function') showToast('يرجى إدخال سعر البيع بشكل صحيح', 'error');
                else showAlert('يرجى إدخال سعر البيع');
                if (priceInput) priceInput.focus();
                return;
            }

            const method = saleMethodSelect ? saleMethodSelect.value : (document.getElementById('saleMethod') ? document.getElementById('saleMethod').value : '');
            if (!method) {
                if (typeof showToast === 'function') showToast('الرجاء اختيار طريقة الدفع المستلمة', 'error');
                else showAlert('الرجاء اختيار طريقة الدفع المستلمة');
                if (saleMethodSelect) saleMethodSelect.focus();
                return;
            }
            // طلب USDT سعره بالدولار: مبيعته بطريقة USDT فقط (حتى لا يدخل الدولار في مجاميع الدينار)
            const pendOrder = window.MizoOrder && window.MizoOrder.pending;
            if (pendOrder && pendOrder.currency === 'USD' && method !== 'USDT') {
                if (typeof showToast === 'function') showToast('هذا طلب USDT بالدولار — اختر طريقة الدفع «USDT»', 'error');
                if (saleMethodSelect) saleMethodSelect.focus();
                return;
            }

            let creditRecipientId = null;
            let creditRecipientName = null;
            let splitDetails = null;

            if (method === 'ليبيانا' || method === 'المدار') {
                if (!saleRecipientSelect || !saleRecipientSelect.value) {
                    if (typeof showToast === 'function') showToast('الرجاء اختيار لمن الرصيد (المندوب المستلم) قبل تسجيل المبيعة', 'error');
                    else showAlert('الرجاء اختيار لمن الرصيد (المندوب المستلم) قبل تسجيل المبيعة');
                    if (saleRecipientSelect) saleRecipientSelect.focus();
                    return;
                }

                creditRecipientId = saleRecipientSelect.value;
                const selectedOption = (saleRecipientSelect.selectedIndex >= 0) ? saleRecipientSelect.options[saleRecipientSelect.selectedIndex] : null;
                creditRecipientName = selectedOption ? selectedOption.text.replace(/\s*\(.*?\)\s*/g, '').trim().split(' ')[0] : (window.currentActiveStaffName ? String(window.currentActiveStaffName).split(' ')[0] : 'مندوب');
            } else if (method === 'دفع مشترك (ليبيانا + مدار)') {
                const libVal = splitLibyanaAmountInput ? parseFloat(splitLibyanaAmountInput.value) : NaN;
                const almVal = splitAlmadarAmountInput ? parseFloat(splitAlmadarAmountInput.value) : NaN;

                if (isNaN(libVal) || libVal <= 0) {
                    if (typeof showToast === 'function') showToast('يرجى إدخال قيمة رصيد ليبيانا بشكل صحيح', 'error');
                    else showAlert('يرجى إدخال قيمة رصيد ليبيانا بشكل صحيح');
                    if (splitLibyanaAmountInput) splitLibyanaAmountInput.focus();
                    return;
                }

                if (isNaN(almVal) || almVal <= 0) {
                    if (typeof showToast === 'function') showToast('يرجى إدخال قيمة رصيد المدار بشكل صحيح', 'error');
                    else showAlert('يرجى إدخال قيمة رصيد المدار بشكل صحيح');
                    if (splitAlmadarAmountInput) splitAlmadarAmountInput.focus();
                    return;
                }

                if (Math.abs((libVal + almVal) - price) > 0.01) {
                    const sum = (libVal + almVal).toFixed(2);
                    if (typeof showToast === 'function') showToast(`مجموع قيمتي ليبيانا والمدار (${sum} د.ل) لا يساوي سعر البيع الإجمالي (${price} د.ل)`, 'error');
                    else showAlert(`مجموع قيمتي ليبيانا والمدار (${sum} د.ل) لا يساوي سعر البيع الإجمالي (${price} د.ل)`);
                    return;
                }

                if (!splitLibyanaRecipientSelect || !splitLibyanaRecipientSelect.value) {
                    if (typeof showToast === 'function') showToast('الرجاء اختيار مستلم رصيد ليبيانا', 'error');
                    else showAlert('الرجاء اختيار مستلم رصيد ليبيانا');
                    if (splitLibyanaRecipientSelect) splitLibyanaRecipientSelect.focus();
                    return;
                }

                if (!splitAlmadarRecipientSelect || !splitAlmadarRecipientSelect.value) {
                    if (typeof showToast === 'function') showToast('الرجاء اختيار مستلم رصيد المدار', 'error');
                    else showAlert('الرجاء اختيار مستلم رصيد المدار');
                    if (splitAlmadarRecipientSelect) splitAlmadarRecipientSelect.focus();
                    return;
                }

                const libOpt = splitLibyanaRecipientSelect.options[splitLibyanaRecipientSelect.selectedIndex];
                const almOpt = splitAlmadarRecipientSelect.options[splitAlmadarRecipientSelect.selectedIndex];

                splitDetails = {
                    libyanaAmount: Number(libVal) || 0,
                    libyanaRecipientId: String(splitLibyanaRecipientSelect.value),
                    libyanaRecipientName: libOpt ? libOpt.text.replace(/\s*\(.*?\)\s*/g, '').trim().split(' ')[0] : 'مندوب',
                    almadarAmount: Number(almVal) || 0,
                    almadarRecipientId: String(splitAlmadarRecipientSelect.value),
                    almadarRecipientName: almOpt ? almOpt.text.replace(/\s*\(.*?\)\s*/g, '').trim().split(' ')[0] : 'مندوب'
                };
            }

            // ربح البيعة يُحسب الآن من القوانين ويُحفظ معها: لا يتغيّر لاحقاً إن تغيّرت أسعار
            // العمولة، وبيعة "الدين" ربحها 0. (كان يُحسب ولا يُحفظ، فتُعطى بيعة الدين ربحاً
            // كاملاً عند إعادة الحساب.)
            let saleCommissionValue = 0;
            if (isProductSpecified && method !== 'دين' && typeof window.calculateTotalCommission === 'function') {
                saleCommissionValue = Number(window.calculateTotalCommission(product, duration, cat)) || 0;
            }

            let currentStaffId = uid;
            saleInFlight = true;
            if (btn) btn.disabled = true;
            if (window.MizoCodes && window.MizoCodes.setBusy) window.MizoCodes.setBusy(true);
            if (auth.currentUser) {
                currentStaffId = auth.currentUser.uid;
                try {
                    await auth.currentUser.getIdToken();
                } catch (tokErr) {
                    console.warn("Token check warning:", tokErr);
                }
            }

            if (!currentStaffId) {
                saleInFlight = false;
                if (btn) btn.disabled = false;
                if (window.MizoCodes && window.MizoCodes.setBusy) window.MizoCodes.setBusy(false);
                if (typeof showToast === 'function') showToast('انتهت الجلسة، يرجى تسجيل الدخول مجدداً', 'error');
                return;
            }

            try {
                if (btn) {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري التسجيل...';
                }

                // منع البيع خارج الخدمة (طلب المالك 2026-12-25): فحص مسبق برسالة واضحة (duty.js)؛
                // الخادم يمنع أيضاً (firestore.rules و redeemCompanyCode) حتى للنسخ القديمة من الصفحة
                if (typeof window.mzDutySaleCheck === 'function') {
                    const dutyBlock = await window.mzDutySaleCheck(currentStaffId, method);
                    if (dutyBlock) { const de = new Error(dutyBlock); de.mzDuty = true; throw de; }
                }

                // النقاط من جدول القوانين مباشرة، لا من الخانة. الخانة تُقرأ فقط لما يفتحها المندوب بزر «تعديل»،
                // أو لباقة بلا نقاط محددة (يدعم الأعداد الصحيحة والكسور مثل 10.50)
                const pointsInput = document.getElementById('salePoints');
                const tablePoints = isProductSpecified ? window.getSalePoints(cat, product, duration).points : null;
                const pointsRaw = (tablePoints !== null && !pointsManualAtPress)
                    ? String(tablePoints)
                    : pointsTypedAtPress;
                let pointsToDeduct = 0;

                if (!isIbrahimUser) {
                    if (pointsRaw === '' || isNaN(parseFloat(pointsRaw)) || parseFloat(pointsRaw) <= 0) {
                        if (typeof showToast === 'function') showToast('يرجى إدخال عدد النقاط المسحوبة من المخزن بشكل صحيح (أكبر من الصفر)', 'error');
                        else showAlert('يرجى إدخال عدد النقاط');
                        if (pointsInput) pointsInput.focus();
                        return;
                    }
                    pointsToDeduct = parseFloat(pointsRaw);
                } else {
                    // استثناء لإبراهيم: إذا لم يحدد منتجاً لا تُطلب النقاط، وإذا حدد منتجاً وأدخل نقاطاً يتم اعتمادها
                    if (isProductSpecified && pointsRaw !== '' && !isNaN(parseFloat(pointsRaw)) && parseFloat(pointsRaw) > 0) {
                        pointsToDeduct = parseFloat(pointsRaw);
                    } else {
                        pointsToDeduct = 0;
                    }
                }

                const saleData = {
                    type: 'sale',
                    staffId: currentStaffId,
                    product: isProductSpecified ? String(product) : (product ? String(product) : 'مبيعة مباشرة'),
                    duration: isProductSpecified ? String(duration) : '',
                    category: isProductSpecified ? cat : '',
                    isDirectSale: !isProductSpecified,
                    // تم تغيير الاسم إلى inventoryPointsDeducted لمنع تداخل أرباح المندوب
                    inventoryPointsDeducted: pointsToDeduct,
                    // قسم جديد ما عندهش جدول عمولة: ربح المبيعة = النقاط اللي كتبها المندوب (والدين ربحه 0)
                    commission: (mzIsSectionCat(cat) && isProductSpecified && method !== 'دين') ? pointsToDeduct : saleCommissionValue,
                    price: Number(price) || 0,
                    method: String(method),
                    timestamp: firebase.firestore.FieldValue.serverTimestamp()
                };

                if (creditRecipientId) {
                    saleData.creditRecipientId = String(creditRecipientId);
                    saleData.creditRecipientName = String(creditRecipientName || '');
                }

                if (splitDetails) {
                    saleData.splitDetails = splitDetails;
                }

                // صنف المخزن الذي تُخصم منه النقاط (يُحفظ مع المبيعة: الإلغاء والتعديل يرجعان لنفس الصنف)
                const inventoryItemName = (isProductSpecified && pointsToDeduct > 0) ? inventoryItemFor(product, cat) : '';

                // بيع بكود شركة: المبيعة وحرق الكود وخصم المخزن معاً من السيرفر (company-codes.js)
                const codeSale = codeSaleAtStart;
                if ((window.MizoCodes ? window.MizoCodes.pending : null) !== codeSale) {
                    throw new Error('الكود تغيّر أثناء التسجيل — راجع النموذج واضغط "تسجيل المبيعة" مرة ثانية');
                }
                let repeated = false;
                if (orderAtStart) {
                    if ((window.MizoOrder ? window.MizoOrder.pending : null) !== orderAtStart) {
                        throw new Error('الطلب تغيّر أثناء التسجيل — راجع النموذج واضغط "تسجيل المبيعة" مرة ثانية');
                    }
                    // المبيعة لازم تكون نفس منتج وباقة الطلب (القوانين تتأكد من الثلاثة)
                    if (saleData.product !== orderAtStart.productName || !orderAtStart.planKey) {
                        throw new Error('المنتج في النموذج يختلف عن منتج الطلب — ألغِ الربط ثم اجلب الطلب من جديد');
                    }
                    saleData.orderRef = orderAtStart.ref;
                    saleData.orderProductId = String(orderAtStart.productId || '');
                    saleData.orderPlanKey = String(orderAtStart.planKey);
                }
                if (codeSale) {
                    if (method !== codeSale.info.method) throw new Error('يجب أن تكون طريقة الدفع ' + codeSale.info.method + ' في مبيعة الكود');
                    const r = await window.MizoCodes.redeem({
                        price: saleData.price,
                        commission: saleData.commission,
                        points: saleData.inventoryPointsDeducted,
                        inventoryItem: inventoryItemName
                    });
                    saleData.companyCode = codeSale.info.code;
                    repeated = !!(r && r.repeated);
                    // سيرفر قديم لم يتولَّ المخزن: الخصم من هنا كما كان (مرة واحدة فقط، لا عند تكرار الطلب)
                    if (inventoryItemName && !(r && r.inventoryHandled) && !repeated) {
                        try {
                            await db.collection('inventory').doc(inventoryItemName).update({
                                count: firebase.firestore.FieldValue.increment(-pointsToDeduct),
                                lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
                            });
                        } catch (invErr) {
                            console.warn('تعذر تحديث المخزن:', invErr);
                        }
                    }
                } else {
                    // نسبة الشركة الثابتة في مبيعات VIP بطرق دفع الشركات (من تاريخ تشغيل الأكواد)
                    const vipShare = window.MizoCodes ? window.MizoCodes.vipShare(saleData.method, saleData.category, saleData.price) : null;
                    if (vipShare) Object.assign(saleData, vipShare);
                    // المبيعة وخصم المخزن في معاملة وحدة: يا يتسجلوا الاثنين يا ولا واحد. كانا خطوتين
                    // منفصلتين، فإن فشل الخصم بقيت المبيعة مسجلة والمخزن ما نقصش ولا أحد يدري.
                    // رقم الطلب ثابت لنفس المبيعة: لو انقطع النت بعد التسجيل وعاد المندوب الضغط، لا تتكرر.
                    try {
                        repeated = await recordSaleAtomically(saleData, inventoryItemName, pointsToDeduct, orderAtStart);
                    } catch (txErr) {
                        // القوانين رفضت قفل الطلب: مندوب ثاني سجّله قبل، أو المدير بدّل حالته. المبيعة ما تسجلتش
                        if (orderAtStart && txErr && txErr.code === 'permission-denied') {
                            if (window.MizoOrder) window.MizoOrder.clear(true);
                            throw new Error('الطلب ' + orderAtStart.ref + ' مسجّل من قبل أو تغيّرت حالته — اجلبه من جديد. لم تُسجَّل المبيعة');
                        }
                        throw txErr;
                    }
                }

                // نقاط غير نقاط الجدول (تخفيض): تبان للمدير في سجل النشاط
                let pointsNote = (tablePoints !== null && pointsToDeduct !== tablePoints)
                    ? ' — نقاط معدّلة: ' + pointsToDeduct + ' بدل ' + tablePoints : '';
                if (!isNaN(sitePriceAtSale) && Math.abs(sitePriceAtSale - saleData.price) > 0.001) {
                    pointsNote += ' — سعر معدّل: ' + saleData.price + ' بدل ' + sitePriceAtSale;
                }
                if (saleData.orderRef) pointsNote += ' — طلب الموقع: ' + saleData.orderRef;
                if (!repeated && typeof logActivity === 'function') {
                    logActivity({
                        action: 'staff_sale',
                        category: 'sales',
                        severity: 'success',
                        title: 'تسجيل مبيعة مندوب: ' + (saleData.product || '') + pointsNote,
                        details: { product: saleData.product, duration: saleData.duration, price: saleData.price, method: saleData.method, inventoryPointsDeducted: saleData.inventoryPointsDeducted, companyCode: saleData.companyCode || '', orderRef: saleData.orderRef || '' }
                    });
                }

                if (typeof showToast === 'function') {
                    showToast(repeated ? 'هذه المبيعة مسجّلة من قبل (لم تتكرر)' :
                        (saleData.companyCode ? 'تم تسجيل المبيعة وحرق الكود بنجاح' : 'تم تسجيل المبيعة بنجاح'), 'success');
                }
                pendingSale = null;
                if (window.MizoCodes) window.MizoCodes.clear(true);
                if (window.MizoOrder) window.MizoOrder.clear(false);
                resetSaleForm();

                const pointsInputAfter = document.getElementById('salePoints');
                if (pointsInputAfter) pointsInputAfter.value = '';
                updateSalePoints();
                updateSalePrice();

            } catch (err) {
                console.error('Error recording sale:', err);
                const errCode = String((err && err.code) || '').replace('functions/', '');
                const errMsg = (err && err.mzDuty) || errCode === 'failed-precondition' ? (err.message || '')
                    : errCode === 'permission-denied'
                        ? 'تعذّر تسجيل المبيعة: لا تملك الصلاحية الآن. إن كان «منع البيع خارج الخدمة» مفعّلاً فاضغط «تسجيل دخول الخدمة» أولاً.'
                        : 'حدث خطأ أثناء تسجيل المبيعة: ' + ((err && err.message) || '');
                if (typeof showToast === 'function') showToast(errMsg, 'error');
            } finally {
                saleInFlight = false;
                if (window.MizoCodes && window.MizoCodes.setBusy) window.MizoCodes.setBusy(false);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="fas fa-save"></i> تسجيل المبيعة';
                }
            }
        });

        // --- منطق نموذج السحب / الديون الجديد ---
        const amountInput = document.getElementById('withdrawalAmount');
        const calcText = document.getElementById('cashCalcText');
        const walletSelect = document.getElementById('withdrawalWallet');
        const debtorGroupLabel = document.getElementById('debtorGroupLabel');
        const debtorSelect = document.getElementById('debtorName');
        const withdrawalReasonInput = document.getElementById('withdrawalReason');
        const btnRecordWithdrawal = document.getElementById('btnRecordWithdrawal');

        function updateWithdrawalFormLabels() {
            const wVal = walletSelect ? walletSelect.value : '';
            const amountLabel = document.getElementById('withdrawalAmountLabel');
            if (wVal === 'كاش') {
                if (debtorGroupLabel) debtorGroupLabel.textContent = 'سحب كاش من';
                if (debtorSelect && debtorSelect.options.length > 0) {
                    debtorSelect.options[0].textContent = 'اختر الشخص المسحوب منه الكاش...';
                }
                if (withdrawalReasonInput) {
                    withdrawalReasonInput.placeholder = 'أدخل سبب سحب الكاش (إجباري)...';
                }
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-minus-circle"></i> تسجيل سحب كاش';
                }
                if (amountLabel) amountLabel.textContent = 'القيمة المسحوبة (د.ل)';
            } else if (wVal === 'ليبيانا' || wVal === 'المدار') {
                if (debtorGroupLabel) debtorGroupLabel.textContent = 'سحب رصيد من';
                if (debtorSelect && debtorSelect.options.length > 0) {
                    debtorSelect.options[0].textContent = 'اختر الشخص المسحوب منه الرصيد...';
                }
                if (withdrawalReasonInput) {
                    withdrawalReasonInput.placeholder = 'أدخل سبب سحب الرصيد (إجباري)...';
                }
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-minus-circle"></i> تسجيل سحب رصيد';
                }
                if (amountLabel) amountLabel.textContent = 'القيمة المسحوبة (د.ل)';
            } else if (wVal === 'حساب المصرفي' || wVal === 'حساب الشمال' || wVal === 'تحويلات مصرفية' || wVal.includes('مصرف')) {
                if (debtorGroupLabel) debtorGroupLabel.textContent = 'سحب مصرفي من';
                if (debtorSelect && debtorSelect.options.length > 0) {
                    debtorSelect.options[0].textContent = 'اختر الشخص المسحوب منه السحب المصرفي...';
                }
                if (withdrawalReasonInput) {
                    withdrawalReasonInput.placeholder = 'أدخل سبب السحب المصرفي (إجباري)...';
                }
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-minus-circle"></i> تسجيل سحب مصرفي';
                }
                if (amountLabel) amountLabel.textContent = 'القيمة المسحوبة (د.ل)';
            } else if (wVal === 'سداد' || wVal.includes('سداد')) {
                if (debtorGroupLabel) debtorGroupLabel.textContent = 'سحب سداد من';
                if (debtorSelect && debtorSelect.options.length > 0) {
                    debtorSelect.options[0].textContent = 'اختر الشخص المسحوب منه رصيد سداد...';
                }
                if (withdrawalReasonInput) {
                    withdrawalReasonInput.placeholder = 'أدخل سبب سحب سداد (إجباري)...';
                }
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-minus-circle"></i> تسجيل سحب سداد';
                }
                if (amountLabel) amountLabel.textContent = 'القيمة المسحوبة (د.ل)';
            } else if (wVal.toUpperCase() === 'USDT' || wVal.toUpperCase().includes('USDT')) {
                if (debtorGroupLabel) debtorGroupLabel.textContent = 'سحب USDT من';
                if (debtorSelect && debtorSelect.options.length > 0) {
                    debtorSelect.options[0].textContent = 'اختر الشخص المسحوب منه USDT...';
                }
                if (withdrawalReasonInput) {
                    withdrawalReasonInput.placeholder = 'أدخل سبب سحب USDT (إجباري)...';
                }
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-minus-circle"></i> تسجيل سحب USDT';
                }
                if (amountLabel) amountLabel.textContent = 'القيمة المسحوبة ($)';
            } else {
                if (debtorGroupLabel) debtorGroupLabel.textContent = 'سحب رصيد من';
                if (debtorSelect && debtorSelect.options.length > 0) {
                    debtorSelect.options[0].textContent = 'اختر الشخص المسحوب منه الرصيد...';
                }
                if (withdrawalReasonInput) {
                    withdrawalReasonInput.placeholder = 'أدخل سبب السحب (إجباري)...';
                }
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-minus-circle"></i> تسجيل السحب';
                }
                if (amountLabel) amountLabel.textContent = 'القيمة المسحوبة (د.ل)';
            }

            if (isCurrentStaffIbrahim() && (wVal.includes('مصرف') || wVal === 'سداد' || wVal.toUpperCase().includes('USDT'))) {
                if (debtorSelect && (!debtorSelect.value || debtorSelect.selectedIndex <= 0)) {
                    for (let i = 0; i < debtorSelect.options.length; i++) {
                        const optT = debtorSelect.options[i].textContent || debtorSelect.options[i].value;
                        if (optT.includes('ابراهيم') || optT.includes('حسابي')) {
                            debtorSelect.selectedIndex = i;
                            break;
                        }
                    }
                }
            }
        }
        window.updateWithdrawalFormLabels = updateWithdrawalFormLabels;

        walletSelect.addEventListener('change', () => {
            amountInput.dispatchEvent(new Event('input'));
            updateWithdrawalFormLabels();
        });

        amountInput.addEventListener('input', () => {
            const val = parseFloat(amountInput.value) || 0;
            if (walletSelect.value === 'ليبيانا' || walletSelect.value === 'المدار') {
                const convFactor = (window.currentStaffRules && window.currentStaffRules.transfers && !isNaN(window.currentStaffRules.transfers.debtCreditFactor))
                    ? Number(window.currentStaffRules.transfers.debtCreditFactor)
                    : 0.75;
                const cash = val * convFactor;
                calcText.textContent = `(الكاش الفعلي المحسوب: ${cash.toFixed(2)} د.ل)`;
                calcText.classList.remove('hidden-group');
            } else {
                calcText.classList.add('hidden-group');
            }
        });

        // تعبئة قوائم المناديب ديناميكياً (المسحوب منه + مستلم الرصيد)
        async function populateStaffDropdowns() {
            try {
                // جلب المناديب من مجموعة customers
                const snapshot = await db.collection('customers').where('role', '==', 'staff').get();
                let debtorPlaceholder = (walletSelect && walletSelect.value === 'كاش') ? 'اختر الشخص المسحوب منه الكاش...' : 'اختر الشخص المسحوب منه الرصيد...';
                let debtorHtml = `<option value="" selected>${debtorPlaceholder}</option>`;
                let recipientHtml = '<option value="" selected>اختر لمن الرصيد...</option>';
                let splitRecHtml = '<option value="" selected>اختر المندوب...</option>';

                snapshot.forEach(doc => {
                    const data = doc.data();
                    const name = data.firstName ? data.firstName.trim() : (data.name ? data.name.trim().split(' ')[0] : 'مندوب');
                    if (name) {
                        const isMe = (doc.id === uid);
                        debtorHtml += `<option value="${name}">${name}${isMe ? ' (حسابي)' : ''}</option>`;
                        recipientHtml += `<option value="${doc.id}">${name}${isMe ? ' (حسابي)' : ''}</option>`;
                        splitRecHtml += `<option value="${doc.id}">${name}${isMe ? ' (حسابي)' : ''}</option>`;
                    }
                });

                if (debtorSelect) debtorSelect.innerHTML = debtorHtml;
                if (saleRecipientSelect) saleRecipientSelect.innerHTML = recipientHtml;
                if (splitLibyanaRecipientSelect) splitLibyanaRecipientSelect.innerHTML = splitRecHtml;
                if (splitAlmadarRecipientSelect) splitAlmadarRecipientSelect.innerHTML = splitRecHtml;
                updateWithdrawalWalletOptions();
            } catch (err) {
                console.error("Error fetching staff names:", err);
                if (debtorSelect) debtorSelect.innerHTML = '<option value="" selected>اختر الشخص المسحوب منه الرصيد...</option><option value="الأدمن">الأدمن (المدير)</option>';
                updateWithdrawalWalletOptions();
            }
        }
        populateStaffDropdowns();
        updateWithdrawalWalletOptions();

        function resetWithdrawalForm() {
            if (amountInput) amountInput.value = '';
            if (walletSelect) {
                walletSelect.selectedIndex = 0;
                walletSelect.value = '';
            }
            if (debtorSelect) {
                debtorSelect.selectedIndex = 0;
                debtorSelect.value = '';
            }
            if (withdrawalReasonInput) {
                withdrawalReasonInput.value = '';
            }
            if (calcText) {
                calcText.textContent = '(الكاش الفعلي المحسوب: 0 د.ل)';
                calcText.classList.add('hidden-group');
            }
            updateWithdrawalFormLabels();
        }

        // --- تسجيل السحب ---
        btnRecordWithdrawal.addEventListener('click', async () => {
            if (btnRecordWithdrawal && btnRecordWithdrawal.disabled) return;

            const amount = parseFloat(document.getElementById('withdrawalAmount').value);
            const wallet = document.getElementById('withdrawalWallet').value;
            const targetName = document.getElementById('debtorName').value;
            const reason = (document.getElementById('withdrawalReason') ? document.getElementById('withdrawalReason').value : '').trim();

            if (!wallet) {
                if (typeof showToast === 'function') showToast('الرجاء اختيار المحفظة المسحوب منها', 'error');
                return;
            }

            // التحقق من صلاحية المحفظة (المصرفي وسداد و USDT لمندوب ابراهيم فقط)
            if (!isCurrentStaffIbrahim() && (wallet === 'حساب المصرفي' || wallet.includes('مصرف') || wallet === 'سداد' || wallet.toUpperCase() === 'USDT')) {
                if (typeof showToast === 'function') showToast('هذه المحفظة مخصصة للمندوب ابراهيم فقط', 'error');
                return;
            }

            if (!targetName) {
                let msg = 'الرجاء اختيار الشخص المسحوب منه الرصيد';
                if (wallet === 'كاش') msg = 'الرجاء اختيار الشخص المسحوب منه الكاش';
                else if (wallet === 'حساب المصرفي' || wallet.includes('مصرف')) msg = 'الرجاء اختيار الشخص المسحوب منه السحب المصرفي';
                else if (wallet === 'سداد') msg = 'الرجاء اختيار الشخص المسحوب منه رصيد سداد';
                else if (wallet.toUpperCase() === 'USDT') msg = 'الرجاء اختيار الشخص المسحوب منه USDT';
                if (typeof showToast === 'function') showToast(msg, 'error');
                return;
            }
            if (!reason) {
                if (typeof showToast === 'function') showToast('الرجاء كتابة سبب السحب (إجباري)', 'error');
                if (withdrawalReasonInput) withdrawalReasonInput.focus();
                return;
            }

            if (isNaN(amount) || amount <= 0) {
                if (typeof showToast === 'function') showToast('يرجى إدخال القيمة بشكل صحيح', 'error');
                return;
            }

            const currentStaffId = window.currentActiveStaffUid || ((auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : uid);
            let dataToSave = {
                staffId: currentStaffId,
                wallet: String(wallet),
                reason: String(reason),
                debtor: String(targetName),
                timestamp: firebase.firestore.FieldValue.serverTimestamp()
            };

            // تحديد نوع العملية تلقائياً بناءً على المحفظة
            if (wallet === 'ليبيانا' || wallet === 'المدار') {
                const convFactor = (window.currentStaffRules && window.currentStaffRules.transfers && !isNaN(window.currentStaffRules.transfers.debtCreditFactor))
                    ? Number(window.currentStaffRules.transfers.debtCreditFactor)
                    : 0.75;
                dataToSave.type = 'debt_transfer';
                dataToSave.originalCredit = Number(amount) || 0;
                dataToSave.amount = (Number(amount) || 0) * convFactor;
            } else { // كاش، حساب المصرفي، سداد، USDT
                dataToSave.type = 'withdrawal';
                dataToSave.amount = Number(amount) || 0;
            }

            try {
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.disabled = true;
                    btnRecordWithdrawal.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري التسجيل...';
                }

                await db.collection('transactions').add(dataToSave);

                if (typeof logActivity === 'function') {
                    let actTitle = 'تسجيل سحب رصيد: ';
                    if (wallet === 'كاش') actTitle = 'تسجيل سحب كاش: ';
                    else if (wallet === 'USD') actTitle = 'تسجيل سحب USD: ';
                    else if (wallet === 'المدخرات') actTitle = 'تسجيل سحب من المدخرات: ';
                    else if (wallet === 'حساب الشمال') actTitle = 'تسجيل سحب مصرفي (الشمال): ';
                    else if (wallet === 'حساب المصرفي' || wallet.includes('مصرف')) actTitle = 'تسجيل سحب مصرفي: ';
                    else if (wallet === 'سداد') actTitle = 'تسجيل سحب سداد: ';
                    else if (wallet.toUpperCase() === 'USDT') actTitle = 'تسجيل سحب USDT: ';

                    logActivity({
                        action: 'staff_withdrawal',
                        category: 'sales',
                        severity: 'warning',
                        title: actTitle + (dataToSave.amount || 0) + (wallet.toUpperCase() === 'USDT' ? ' $' : ' د.ل'),
                        details: { amount: dataToSave.amount, reason: dataToSave.reason, debtor: dataToSave.debtor, wallet: dataToSave.wallet }
                    });
                }

                if (typeof showToast === 'function') showToast('تم التسجيل بنجاح', 'success');
                resetWithdrawalForm();
            } catch (err) {
                console.error('Error recording withdrawal:', err);
                if (typeof showToast === 'function') showToast('حدث خطأ أثناء تسجيل السحب: ' + (err.message || ''), 'error');
            } finally {
                if (btnRecordWithdrawal) {
                    btnRecordWithdrawal.disabled = false;
                    updateWithdrawalFormLabels();
                }
            }
        });
    } // نهاية setupForms

    // =============================================
    // 5. تصدير وتنزيل سجل عمليات المندوب كصورة
    // =============================================
    function setupImageExportListener() {
        const btnDownload = document.getElementById('btnDownloadLogImage');
        if (!btnDownload) return;

        // منع تكرار ربط المستمع
        if (btnDownload.dataset.listenerAttached) return;
        btnDownload.dataset.listenerAttached = 'true';

        btnDownload.addEventListener('click', async () => {
            if (typeof html2canvas === 'undefined') {
                if (typeof showToast === 'function') {
                    showToast('جاري تحميل مكتبة معالجة الصور، يرجى المحاولة بعد لحظات...', 'info');
                } else {
                    showAlert('جاري تحميل مكتبة معالجة الصور...');
                }
                return;
            }

            try {
                btnDownload.disabled = true;
                btnDownload.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري إنشاء الصورة...';

                // 1. استخراج اسم المندوب
                let staffName = 'مندوب';
                const staffCardNameEl = document.getElementById('staffCardName');
                if (staffCardNameEl) {
                    const extracted = staffCardNameEl.textContent.replace(/جاري التحميل\.\.\./g, '').trim();
                    if (extracted) staffName = extracted;
                }

                // 2. استخراج التاريخ والوقت
                const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
                const now = new Date();
                const dayName = days[now.getDay()];
                const dateStr = now.toLocaleDateString('en-GB'); // DD/MM/YYYY
                const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

                let periodHeaderHtml = `📅 اليوم: ${dayName} (${dateStr})`;
                if (activeFilterStartDate && activeFilterEndDate) {
                    if (activeFilterStartDate.toDateString() === activeFilterEndDate.toDateString()) {
                        const fDay = days[activeFilterStartDate.getDay()];
                        const fDate = activeFilterStartDate.toLocaleDateString('en-GB');
                        periodHeaderHtml = `📅 اليوم: ${fDay} (${fDate})`;
                    } else {
                        const sDate = activeFilterStartDate.toLocaleDateString('en-GB');
                        const eDate = activeFilterEndDate.toLocaleDateString('en-GB');
                        periodHeaderHtml = `📅 الفترة: من ${sDate} إلى ${eDate}`;
                    }
                }

                // 3. استخراج الأرصدة المطلوبة
                const getAmountText = (id) => {
                    const el = document.getElementById(id);
                    if (!el) return '0.00';
                    const src = el.querySelector('[data-amt]') || el;
                    const txt = src.textContent.replace(/[^\d.-]/g, '').trim();
                    return txt ? parseFloat(txt).toFixed(2) : '0.00';
                };

                const libyanaAmt = getAmountText('libyanaBalance');
                const almadarAmt = getAmountText('almadarBalance');
                const cashAmt = getAmountText('cashBalance');
                const profitAmt = getAmountText('staffTodayProfit');

                // 4. استخراج سطور العمليات من الجدول
                const tbody = document.getElementById('staffHistoryTableBody');
                const rows = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
                let tableRowsHtml = '';
                let validRowCount = 0;

                const isEmpty = !rows.length || (rows.length === 1 && rows[0].querySelector('.table-empty-message'));

                if (isEmpty) {
                    tableRowsHtml = `
                        <tr>
                            <td colspan="5" style="text-align: center; padding: 25px; color: #8b949e; font-size: 1rem; background: rgba(255,255,255,0.02);">
                                لا توجد عمليات مسجلة في هذا اليوم
                            </td>
                        </tr>
                    `;
                } else {
                    rows.forEach((row, idx) => {
                        const cells = row.querySelectorAll('td');
                        if (cells.length >= 5) {
                            validRowCount++;
                            const timeCell = cells[0].innerHTML;
                            const typeCell = cells[1].innerHTML;
                            const prodCell = cells[2].innerHTML;
                            const priceCell = cells[3].innerHTML;
                            const methodCell = cells[4].innerHTML;

                            const rowBg = (idx % 2 === 0) ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.05)';

                            tableRowsHtml += `
                                <tr style="background: ${rowBg}; border-bottom: 1px solid rgba(255,255,255,0.06);">
                                    <td style="padding: 12px 10px; text-align: center; color: #c9d1d9; font-size: 0.95rem;">${timeCell}</td>
                                    <td style="padding: 12px 10px; text-align: center;">${typeCell}</td>
                                    <td style="padding: 12px 12px; text-align: right; color: #f0f6fc; font-weight: 500; font-size: 0.95rem;">${prodCell}</td>
                                    <td style="padding: 12px 10px; text-align: center; color: #58a6ff; font-weight: bold; font-size: 1rem;" dir="ltr">${priceCell} د.ل</td>
                                    <td style="padding: 12px 10px; text-align: center; color: #e6edf3; font-size: 0.95rem;">${methodCell}</td>
                                </tr>
                            `;
                        }
                    });
                }

                // 5. بناء كرت التقرير عالي الجودة
                const reportWrapper = document.createElement('div');
                reportWrapper.id = 'staff-export-snapshot-container';
                reportWrapper.style.cssText = `
                    position: fixed;
                    left: -9999px;
                    top: 0;
                    width: 880px;
                    background: linear-gradient(145deg, #0c1017 0%, #151a23 100%);
                    border: 2px solid rgba(76, 175, 80, 0.4);
                    border-radius: 20px;
                    padding: 30px;
                    color: #f0f6fc;
                    font-family: 'Tajawal', sans-serif;
                    letter-spacing: normal !important;
                    direction: rtl;
                    text-align: right;
                    box-sizing: border-box;
                    z-index: -9999;
                    box-shadow: 0 20px 50px rgba(0,0,0,0.8);
                `;

                reportWrapper.innerHTML = `
                    <!-- Header -->
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid rgba(255, 255, 255, 0.1); padding-bottom: 20px; margin-bottom: 22px;">
                        <div style="display: flex; align-items: center; gap: 14px;">
                            <img src="photo/logo.ico" style="width: 55px; height: 55px; border-radius: 12px; box-shadow: 0 4px 15px rgba(76,175,80,0.35);" crossorigin="anonymous" onerror="this.style.display='none'">
                            <div>
                                <h1 style="margin: 0; font-size: 1.4rem; color: #ffffff; font-weight: 800; letter-spacing: normal; display: flex; align-items: center; gap: 8px;">
                                    <span>سيرفرات الميزو</span>
                                    <span style="color: #4caf50;">-</span>
                                    <span dir="ltr" style="font-family: Arial, sans-serif; font-weight: 800;">ALmEz0</span>
                                </h1>
                                <p style="margin: 4px 0 0 0; font-size: 0.9rem; color: #8b949e; letter-spacing: normal;">لوحة تقارير وسجل عمليات المندوب</p>
                            </div>
                        </div>
                        <div style="text-align: left; background: rgba(76, 175, 80, 0.12); border: 1px solid rgba(76, 175, 80, 0.4); border-radius: 12px; padding: 10px 20px;">
                            <div style="font-size: 1.1rem; font-weight: 700; color: #4caf50; letter-spacing: normal;">👤 المندوب: ${staffName}</div>
                            <div style="font-size: 0.85rem; color: #cbd5e1; margin-top: 3px; letter-spacing: normal;">${periodHeaderHtml}</div>
                        </div>
                    </div>

                    <!-- Balances Cards (الأرصدة المطلوبة) -->
                    <div style="margin-bottom: 25px;">
                        <div style="font-size: 1.05rem; font-weight: 700; color: #58a6ff; margin-bottom: 12px; display: flex; align-items: center; gap: 8px; letter-spacing: normal;">
                            <span>💰 الأرصدة المطلوبة والأرباح</span>
                        </div>
                        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px;">
                            <!-- Libyana -->
                            <div style="background: rgba(168, 85, 247, 0.08); border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 12px; padding: 14px 10px; text-align: center;">
                                <div style="color: #c084fc; font-size: 0.9rem; font-weight: 600; margin-bottom: 6px; letter-spacing: normal;">مطلوب ليبيانا</div>
                                <div style="color: #a855f7; font-size: 1.3rem; font-weight: 800;" dir="ltr">${libyanaAmt} <span style="font-size: 0.75rem;">د.ل</span></div>
                            </div>
                            <!-- Almadar -->
                            <div style="background: rgba(76, 175, 80, 0.08); border: 1px solid rgba(76, 175, 80, 0.35); border-radius: 12px; padding: 14px 10px; text-align: center;">
                                <div style="color: #81c784; font-size: 0.9rem; font-weight: 600; margin-bottom: 6px; letter-spacing: normal;">مطلوب المدار</div>
                                <div style="color: #4caf50; font-size: 1.3rem; font-weight: 800;" dir="ltr">${almadarAmt} <span style="font-size: 0.75rem;">د.ل</span></div>
                            </div>
                            <!-- Cash -->
                            <div style="background: rgba(229, 57, 53, 0.08); border: 1px solid rgba(229, 57, 53, 0.35); border-radius: 12px; padding: 14px 10px; text-align: center;">
                                <div style="color: #e57373; font-size: 0.9rem; font-weight: 600; margin-bottom: 6px; letter-spacing: normal;">مطلوب كاش</div>
                                <div style="color: #e53935; font-size: 1.3rem; font-weight: 800;" dir="ltr">${cashAmt} <span style="font-size: 0.75rem;">د.ل</span></div>
                            </div>
                            <!-- Today Profit -->
                            <div style="background: rgba(255, 179, 0, 0.08); border: 1px solid rgba(255, 179, 0, 0.35); border-radius: 12px; padding: 14px 10px; text-align: center;">
                                <div style="color: #ffca28; font-size: 0.9rem; font-weight: 600; margin-bottom: 6px; letter-spacing: normal;">${(activeFilterStartDate && activeFilterEndDate && activeFilterStartDate.toDateString() !== activeFilterEndDate.toDateString()) ? 'أرباح المبيعات للفترة' : 'أرباح المبيعات لليوم'}</div>
                                <div style="color: #ffb300; font-size: 1.3rem; font-weight: 800;" dir="ltr">${profitAmt} <span style="font-size: 0.75rem;">د.ل</span></div>
                            </div>
                        </div>
                    </div>

                    <!-- Operations Table Header -->
                    <div style="margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center;">
                        <div style="font-size: 1.05rem; font-weight: 700; color: #58a6ff; letter-spacing: normal;">
                            <span>📋 سجل العمليات اليومية (${validRowCount} عملية)</span>
                        </div>
                    </div>

                    <!-- Operations Table -->
                    <table style="width: 100%; border-collapse: collapse; border-radius: 12px; overflow: hidden; border: 1px solid rgba(255,255,255,0.1); margin-bottom: 22px;">
                        <thead>
                            <tr style="background: rgba(26, 31, 42, 0.95); border-bottom: 2px solid rgba(255,255,255,0.15);">
                                <th style="padding: 12px 10px; text-align: center; color: #94a3b8; font-size: 0.9rem; font-weight: 700; width: 15%; letter-spacing: normal;">الوقت</th>
                                <th style="padding: 12px 10px; text-align: center; color: #94a3b8; font-size: 0.9rem; font-weight: 700; width: 16%; letter-spacing: normal;">نوع العملية</th>
                                <th style="padding: 12px 12px; text-align: right; color: #94a3b8; font-size: 0.9rem; font-weight: 700; width: 34%; letter-spacing: normal;">المنتج / السبب</th>
                                <th style="padding: 12px 10px; text-align: center; color: #94a3b8; font-size: 0.9rem; font-weight: 700; width: 17%; letter-spacing: normal;">القيمة (د.ل)</th>
                                <th style="padding: 12px 10px; text-align: center; color: #94a3b8; font-size: 0.9rem; font-weight: 700; width: 18%; letter-spacing: normal;">المحفظة</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${tableRowsHtml}
                        </tbody>
                    </table>

                    <!-- Footer -->
                    <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 15px; font-size: 0.82rem; color: #94a3b8;">
                        <div style="letter-spacing: normal;">تم الاستخراج في: <span dir="ltr">${timeStr}</span> - ${dateStr}</div>
                        <div style="letter-spacing: normal;">سيرفرات الميزو - <span dir="ltr">ALmEz0</span> © 2026</div>
                    </div>
                `;

                document.body.appendChild(reportWrapper);

                // الانتظار للتأكد من تحميل الخطوط والصور بالكامل
                if (document.fonts) {
                    await document.fonts.ready;
                }
                await new Promise(resolve => setTimeout(resolve, 200));

                const canvas = await html2canvas(reportWrapper, {
                    scale: 2, // دقة مضاعفة فائقة الوضوح
                    useCORS: true,
                    allowTaint: true,
                    backgroundColor: '#0c1017',
                    logging: false
                });

                document.body.removeChild(reportWrapper);

                // تحميل الصورة
                const link = document.createElement('a');
                const cleanName = staffName.replace(/[^\u0600-\u06FF\w\-]/g, '_');
                const cleanDate = dateStr.replace(/\//g, '-');
                link.download = `سجل_عمليات_${cleanName}_${cleanDate}.png`;
                link.href = canvas.toDataURL('image/png');
                link.click();

                if (typeof showToast === 'function') {
                    showToast('تم تنزيل صورة سجل العمليات بنجاح', 'success');
                }
            } catch (err) {
                console.error('Error exporting log image:', err);
                if (typeof showToast === 'function') {
                    showToast('حدث خطأ أثناء إنشاء الصورة، يرجى المحاولة مرة أخرى', 'error');
                } else {
                    showAlert('حدث خطأ أثناء إنشاء الصورة');
                }
            } finally {
                btnDownload.disabled = false;
                btnDownload.innerHTML = '<i class="fas fa-camera"></i> تنزيل السجل كصورة';
            }
        });
    }

}); // نهاية document.addEventListener('DOMContentLoaded')

// =============================================
// تهيئة مكتبة Flatpickr لاختيار التواريخ بشكل أنيق
// =============================================
function initStaffFlatpickr() {
    if (typeof flatpickr !== 'undefined') {
        const flatpickrConfig = {
            dateFormat: "Y-m-d", // الصيغة الفعلية للكود
            altInput: true,      // إنشاء حقل واجهة للعرض فقط
            altFormat: "d/m/Y",  // الصيغة التي يراها المستخدم (dd/mm/yyyy)
            allowInput: true,    // السماح بالكتابة اليدوية إذا أراد المستخدم
            disableMobile: true  // إجبار ظهور صيغة dd/mm/yyyy على الهواتف النقالة ومنع التحويل للنمط الافتراضي
        };

        flatpickr("#historyStartDate", flatpickrConfig);
        flatpickr("#historyEndDate", flatpickrConfig);
    }
}
document.addEventListener("DOMContentLoaded", initStaffFlatpickr);
if (document.readyState === "complete" || document.readyState === "interactive") {
    initStaffFlatpickr();
}

// =============================================
// المبيعة والمخزن معاً (معاملات Firestore)
// =============================================

function mzIsSectionCat(k) { return typeof k === 'string' && /^sec_[a-f0-9]{8,16}$/.test(k); }

/** صنف المخزن لمنتج المبيعة (نفس منطق البيع القديم بالضبط). */
function inventoryItemFor(product, cat) {
    let name = String(product);
    if (cat === 'smartApps' || cat === 'smart') {
        const appName = String(product).trim().toLowerCase();
        const iboOneApps = ['ibo one', 'iboplayer3', 'duplex pro', 'kemet tv'];
        name = iboOneApps.some(app => appName.includes(app)) ? 'ibo-one' : 'ibo-bob';
    } else if (cat === 'vip') {
        name = 'باقات VIP';
    }
    return name;
}

/** المبيعة الجارية: {key, id}. نفس البيانات = نفس رقم الطلب حتى تنجح، فإعادة الضغط لا تكرر المبيعة. */
let pendingSale = null;

function newSaleId() {
    const a = new Uint8Array(10);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return 's' + Date.now().toString(36) + Array.prototype.map.call(a, b => ('0' + b.toString(16)).slice(-2)).join('');
}

/**
 * يسجّل المبيعة ويخصم نقاطها من المخزن في معاملة وحدة. يعيد true إن كانت المبيعة نفسها متسجلة من
 * قبل (انقطع النت بعد نجاحها وأعاد المندوب الضغط)، فلا تُسجَّل ولا يُخصم شيء مرة ثانية.
 * صنف غير موجود في المخزن (لا يملك المندوب إنشاءه): المبيعة تُسجَّل بلا خصم، كما كانت دائماً.
 */
async function recordSaleAtomically(saleData, invName, points, order) {
    const key = JSON.stringify([saleData.staffId, saleData.product, saleData.duration, saleData.category, saleData.price,
        saleData.method, points, saleData.creditRecipientId || '', saleData.splitDetails || null, saleData.orderRef || '']);
    if (!pendingSale || pendingSale.key !== key) pendingSale = { key: key, id: newSaleId() };
    const saleRef = db.collection('transactions').doc(pendingSale.id);
    const invRef = invName ? db.collection('inventory').doc(invName) : null;
    const FV = firebase.firestore.FieldValue;
    return db.runTransaction(async (tx) => {
        const prev = await tx.get(saleRef);
        if (prev.exists) return true;
        const inv = invRef ? await tx.get(invRef) : null;
        const data = Object.assign({}, saleData);
        if (invRef) {
            if (inv.exists) {
                data.inventoryItem = invName;
                tx.update(invRef, { count: FV.increment(-points), lastUpdated: FV.serverTimestamp() });
            } else {
                data.inventoryMissing = true;
            }
        }
        tx.set(saleRef, data);
        // رقم طلب الموقع: الطلب ينقفل على المبيعة هذي في نفس المعاملة (المندوب ما يقراش الطلب؛ القوانين
        // تتأكد إنه جديد/مدفوع وما عندهش مبيعة، وإن المبيعة جديدة وباسمه). مندوب ثاني سبق = المعاملة كلها ترفض.
        if (order && saleData.orderRef === order.ref) {
            tx.update(db.collection('orders').doc(order.ref), {
                status: 'done',
                statusBeforeDone: order.status === 'paid' ? 'paid' : 'new',
                saleId: saleRef.id,
                staffId: saleData.staffId,
                linkedAt: FV.serverTimestamp()
            });
        }
        return false;
    });
}

/**
 * يحذف العملية ويرجع نقاطها للمخزن في معاملة وحدة، ويعيد بياناتها (null إن كانت محذوفة من قبل).
 * المبيعات الجديدة تحفظ صنفها (inventoryItem)؛ القديمة يُحسب صنفها بنفس منطق البيع.
 */
async function deleteSaleAtomically(transactionId) {
    const ref = db.collection('transactions').doc(transactionId);
    const FV = firebase.firestore.FieldValue;
    try {
        return await deleteSaleTx(ref, FV);
    } catch (e) {
        // إلغاءان في نفس اللحظة: الثاني تُرفض كتابته كاملة (قاعدة الحذف لا تجد صاحب العملية بعد
        // حذفها)، فلا يرجع شيء مرتين. نعامله كـ"محذوفة من قبل" بدل رسالة خطأ.
        if (e && e.code === 'permission-denied') {
            const s = await ref.get();
            if (!s.exists) return null;
        }
        throw e;
    }
}

function deleteSaleTx(ref, FV) {
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const t = snap.data() || {};
        const pts = Number(t.inventoryPointsDeducted) || 0;
        let invName = '';
        if (t.type === 'sale' && pts > 0 && !t.inventoryMissing) {
            if ('inventoryItem' in t) invName = String(t.inventoryItem || '');
            // مبيعة قديمة: كانت تُخصم فقط إن حُدد منتج (لا "مبيعة مباشرة")
            else if (!t.isDirectSale && typeof t.product === 'string') invName = inventoryItemFor(t.product, t.category || '');
        }
        const invRef = invName ? db.collection('inventory').doc(invName) : null;
        const inv = invRef ? await tx.get(invRef) : null;
        tx.delete(ref);
        if (inv && inv.exists) tx.update(invRef, { count: FV.increment(pts), lastUpdated: FV.serverTimestamp() });
        return t;
    });
}

// =============================================
// دالة إلغاء العملية المتاحة عالمياً
// =============================================
window.deleteTransaction = async function (transactionId) {
    const isConfirmed = await showConfirm('هل أنت متأكد من إلغاء هذه العملية؟');
    if (isConfirmed) {
        try {
            // الحذف وإرجاع النقاط للمخزن في معاملة وحدة. الإلغاء مرتين (ضغطتين، أو من جهازين) يرجع
            // النقاط مرة واحدة فقط: المعاملة الثانية تلقى المبيعة محذوفة فلا تفعل شيئاً.
            const transData = await deleteSaleAtomically(transactionId);
            const closed = !!(transData && window.MizoLedger && !window.MizoLedger.counts(transData));

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'staff_cancel_sale',
                    category: 'sales',
                    severity: 'warning',
                    title: 'إلغاء عملية بيع: ' + (transData && transData.product ? transData.product : transactionId),
                    details: {
                        transactionId: transactionId,
                        product: transData ? transData.product : '',
                        duration: transData ? transData.duration : '',
                        method: transData ? transData.method : '',
                        price: transData ? transData.price : ''
                    }
                });
            }

            // قبل آخر إقفال: السيرفر يطرحها من الرصيد المحفوظ (functions/ledger.js)
            if (typeof showToast === 'function') showToast(closed ? 'تم إلغاء العملية. سيُعدَّل الرصيد تلقائياً خلال ثوانٍ' : 'تم إلغاء العملية بنجاح', 'success', closed ? 6000 : undefined);
        } catch (error) {
            console.error("Error deleting transaction: ", error);
            if (typeof showToast === 'function') showToast('حدث خطأ أثناء إلغاء العملية', 'error');
        }
    }
};


// =============================================
// عرض المخزون للمناديب (للقراءة فقط وتتحدث لحظياً)
// =============================================
window.listenToStaffInventory = function () {
    const grid = document.getElementById('staffInventoryGrid');
    if (!grid) return;

    let staffInventoryDocs = [];
    let customOrder = [];

    try {
        const cached = localStorage.getItem('almezo_inventory_order');
        if (cached) customOrder = JSON.parse(cached);
    } catch (e) {}

    function renderStaffInventory() {
        if (!staffInventoryDocs.length) {
            grid.innerHTML = '<div style="width: 100%; text-align:center; color: var(--text-secondary);">لا توجد أصناف في المخزن حالياً</div>';
            return;
        }

        const sorted = [...staffInventoryDocs].sort((a, b) => {
            const idxA = customOrder.indexOf(a.id);
            const idxB = customOrder.indexOf(b.id);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.id.localeCompare(b.id, 'ar');
        });

        let html = '';
        sorted.forEach(item => {
            const count = item.data.count || 0;
            let colorClass = count > 5 ? '#4caf50' : (count > 0 ? '#ff9800' : '#f44336');
            html += `
                <div>
                    <h4 style="margin: 0 0 10px 0; font-size: 0.95rem; color: var(--blue-accent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${item.id}">${item.id}</h4>
                    <div style="font-size: 1.8rem; font-weight: bold; color: ${colorClass}; margin-bottom: 5px;" dir="ltr">${count}</div>
                </div>
            `;
        });
        grid.innerHTML = html;
    }

    if (typeof db !== 'undefined') {
        // الاستماع لترتيب المدير المخصص
        db.collection('siteConfig').doc('inventoryOrder').onSnapshot(doc => {
            if (doc.exists && Array.isArray(doc.data().order)) {
                customOrder = doc.data().order;
                try { localStorage.setItem('almezo_inventory_order', JSON.stringify(customOrder)); } catch (e) {}
                renderStaffInventory();
            }
        }, err => console.warn('Staff inventory order listener warning:', err));

        // الاستماع لأصناف المخزن
        db.collection('inventory').onSnapshot(snapshot => {
            if (snapshot.empty) {
                staffInventoryDocs = [];
                renderStaffInventory();
                return;
            }
            staffInventoryDocs = [];
            // صنف «محوّل» (المنتج تغير اسمه الحقيقي من الاستوديو): مخفي، والسيرفر يحوّل أي نقاط ترجعله للاسم الجديد
            snapshot.forEach(doc => { if (!doc.data().movedTo) staffInventoryDocs.push({ id: doc.id, data: doc.data() }); });
            renderStaffInventory();
        }, err => {
            console.warn('Error fetching inventory for staff:', err);
        });
    }
};

// =============================================
// الاستماع لتغييرات قوانين ونسب المناديب وتحديث الواجهة لحظياً
// =============================================
window.addEventListener('staffRulesChanged', () => {
    if (typeof window.refreshSaleLists === 'function') window.refreshSaleLists();
    if (typeof window.recalculateWeeklyProfit === 'function') {
        window.recalculateWeeklyProfit();
    } else if (typeof window.reprocessStaffBalances === 'function') {
        window.reprocessStaffBalances();
    }
    if (typeof window.renderStaffHistory === 'function') {
        window.renderStaffHistory();
    }
});
// ------------------------------------------------------------------ قوائم الاختيار في الكمبيوتر
// قائمة كروم الأصلية لخانة (select) عريضة واتجاهها يمين ليسار تطلع أحياناً برا الصندوق ونصوصها مقصوصة
// (طريقة الدفع في تسجيل المبيعة — صورة المالك 2026-12-22). في الكمبيوتر (ماوس) نعرضوا قائمة منّا داخل
// الشاشة دايماً: تحت الخانة أو فوقها حسب المكان، وتتمرر لو طويلة. نفس الخانة الأصلية تتبدّل قيمتها ويطلع
// حدث change، فبقية الكود ما يتغيرش. في الهاتف/التلفزيون تبقى قائمة الجهاز نفسها.
(function () {
    'use strict';
    var fine = false;
    try { fine = window.matchMedia('(pointer: fine)').matches; } catch (e) { }
    if (!fine) return;

    var pop = null, owner = null, active = -1, items = [];

    function css() {
        if (document.getElementById('mzSelPopCss')) return;
        var st = document.createElement('style');
        st.id = 'mzSelPopCss';
        st.textContent =
            '.mz-sel-pop{position:fixed;z-index:2147483000;background:#151b26;border:1px solid rgba(255,255,255,.18);border-radius:10px;' +
            'box-shadow:0 14px 36px rgba(0,0,0,.65);overflow-y:auto;padding:4px;box-sizing:border-box;font-family:inherit}' +
            '.mz-sel-pop button{display:block;width:100%;box-sizing:border-box;text-align:start;background:transparent;border:0;' +
            'color:#f0f6fc;font:inherit;font-size:.95rem;line-height:1.45;padding:8px 12px;border-radius:7px;cursor:pointer;white-space:normal}' +
            '.mz-sel-pop button.on{background:rgba(59,130,246,.28)}' +
            '.mz-sel-pop button.cur{font-weight:700;color:#7ee2b8}' +
            '.mz-sel-pop button:disabled{opacity:.45;cursor:default}';
        document.head.appendChild(st);
    }

    function usable(sel) {
        return sel && sel.tagName === 'SELECT' && sel.classList.contains('staff-input') &&
            !sel.disabled && !sel.multiple && !(sel.size > 1);
    }

    function close(refocus) {
        if (!pop) return;
        var s = owner;
        if (pop.parentNode) pop.parentNode.removeChild(pop);
        pop = null; owner = null; items = []; active = -1;
        window.removeEventListener('resize', onWin, true);
        window.removeEventListener('scroll', onScroll, true);
        if (refocus && s) try { s.focus(); } catch (e) { }
    }

    function onWin() { close(false); }
    function onScroll(e) { if (pop && !pop.contains(e.target)) close(false); }

    function mark(i) {
        if (!items.length) return;
        i = Math.max(0, Math.min(items.length - 1, i));
        // نتخطو الاختيارات المقفولة
        var step = i >= active ? 1 : -1;
        while (items[i] && items[i].btn.disabled) { i += step; if (i < 0 || i >= items.length) return; }
        if (items[active]) items[active].btn.classList.remove('on');
        active = i;
        items[i].btn.classList.add('on');
        items[i].btn.scrollIntoView({ block: 'nearest' });
    }

    function choose(i) {
        var s = owner, it = items[i];
        if (!s || !it || it.btn.disabled) return;
        var changed = s.selectedIndex !== it.index;
        s.selectedIndex = it.index;
        close(true);
        if (changed) {
            s.dispatchEvent(new Event('input', { bubbles: true }));
            s.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    function open(sel) {
        close(false);
        css();
        owner = sel;
        pop = document.createElement('div');
        pop.className = 'mz-sel-pop';
        pop.setAttribute('role', 'listbox');
        var dir = getComputedStyle(sel).direction || 'rtl';
        pop.dir = dir;
        for (var i = 0; i < sel.options.length; i++) {
            var o = sel.options[i];
            if (o.hidden || o.style.display === 'none') continue;
            var b = document.createElement('button');
            b.type = 'button';
            b.tabIndex = -1;
            b.textContent = o.textContent;
            b.disabled = o.disabled;
            if (i === sel.selectedIndex) b.classList.add('cur');
            (function (n) {
                b.addEventListener('mousedown', function (e) { e.preventDefault(); });
                b.addEventListener('click', function () { choose(n); });
                b.addEventListener('mousemove', function () { if (active !== n) mark(n); });
            })(items.length);
            items.push({ btn: b, index: i });
            pop.appendChild(b);
        }
        document.body.appendChild(pop);
        place();
        var cur = 0;
        for (var k = 0; k < items.length; k++) if (items[k].index === sel.selectedIndex) cur = k;
        mark(cur);
        window.addEventListener('resize', onWin, true);
        window.addEventListener('scroll', onScroll, true);
    }

    // داخل الشاشة دايماً: نفس عرض الخانة، تحتها لو فيه مكان وإلا فوقها، والطول على قد المكان
    function place() {
        var r = owner.getBoundingClientRect(), W = document.documentElement.clientWidth, H = window.innerHeight, m = 8;
        var w = Math.min(Math.max(r.width, 180), W - 2 * m);
        var left = Math.max(m, Math.min(r.left, W - m - w));
        pop.style.width = w + 'px';
        pop.style.left = left + 'px';
        pop.style.maxHeight = 'none';
        var need = pop.scrollHeight, below = H - r.bottom - m - 4, above = r.top - m - 4;
        if (need <= below || below >= above) {
            pop.style.top = (r.bottom + 4) + 'px';
            pop.style.maxHeight = Math.max(120, below) + 'px';
        } else {
            var h = Math.min(need, above);
            pop.style.top = (r.top - 4 - h) + 'px';
            pop.style.maxHeight = h + 'px';
        }
    }

    document.addEventListener('mousedown', function (e) {
        if (pop && pop.contains(e.target)) return;
        var sel = e.target && e.target.closest ? e.target.closest('select') : null;
        if (e.button === 0 && usable(sel)) {
            e.preventDefault();
            if (owner === sel) { close(true); return; }
            try { sel.focus(); } catch (err) { }
            open(sel);
            return;
        }
        close(false);
    }, true);

    document.addEventListener('keydown', function (e) {
        if (pop) {
            var k = e.key;
            if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Home' || k === 'End' || k === 'Enter' || k === 'Escape' || k === ' ') {
                e.preventDefault(); e.stopPropagation();
                if (k === 'ArrowDown') mark(active + 1);
                else if (k === 'ArrowUp') mark(active - 1);
                else if (k === 'Home') mark(0);
                else if (k === 'End') mark(items.length - 1);
                else if (k === 'Escape') close(true);
                else choose(active);
                return;
            }
            if (k === 'Tab') close(false);
            return;
        }
        var t = e.target;
        // فتح القائمة من الكيبورد (Enter / مسافة / Alt+سهم / F4) بدل قائمة كروم
        if (usable(t) && (e.key === 'Enter' || e.key === ' ' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
            e.preventDefault();
            open(t);
        }
    }, true);
})();
