document.addEventListener('DOMContentLoaded', () => {
    const mainContent = document.getElementById('purchasesMainContent');
    const purCategory = document.getElementById('purCategory');
    const purItem = document.getElementById('purItem');

    const ARABIC_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

    // === أدوات مساعدة لبناء معرّف/اسم الشهر ===
    function getMonthId(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    }
    function getMonthLabel(date) {
        return `${ARABIC_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    }
    // حماية بسيطة عند حقن أسماء المنتجات داخل onclick="" في الـ HTML
    function escapeForAttr(str) {
        return String(str == null ? '' : str).replace(/'/g, "\\'").replace(/"/g, '&quot;');
    }

    window.mzPanelGate.start();
    auth.onAuthStateChanged(async (user) => {
        if (!user) {
            // لا نطرد فوراً: الجلسة قد تكون في طريقها للاستعادة (انظر mzWhenNoUser في firebase-config.js)
            window.mzPanelGate.noUser();
            return;
        }
        const isAdmin = await window.mzPanelGate.isAdmin(user.uid);
        if (isAdmin === null) { window.mzPanelGate.offline(); return; } // تعثّر اتصال، لا رفض صلاحية
        if (!isAdmin) {
            window.location.replace('index.html');
            return;
        }
        window.mzPanelGate.open();
        mainContent.style.display = 'block';
        fetchProductsForDropdown();
        listenToInventory();
        renderMonthlyPurchasesView(); // العرض الافتراضي: آخر 7 أشهر
    });

    let productsData = { iptv: [] };

    function fetchProductsForDropdown() {
        db.collection('products').where('category', '==', 'iptv').get().then(snapshot => {
            snapshot.forEach(doc => {
                productsData.iptv.push(doc.data().name);
            });
        });
    }

    purCategory.addEventListener('change', () => {
        const cat = purCategory.value;
        purItem.innerHTML = '<option value="">اختر المنتج...</option>';

        if (cat === 'smartApps') {
            purItem.innerHTML += '<option value="ibo-bob">ibo-bob (اللوحة الأولى)</option>';
            purItem.innerHTML += '<option value="ibo-one">ibo-one (اللوحة الثانية)</option>';
        } else if (cat === 'vip') {
            purItem.innerHTML += '<option value="باقات VIP">باقات VIP (كمجموعة)</option>';
            purItem.value = "باقات VIP";
        } else if (cat === 'iptv' && productsData.iptv) {
            productsData.iptv.forEach(name => {
                purItem.innerHTML += `<option value="${name}">${name}</option>`;
            });
        }
    });

    // الفاتورة الجارية: {key, id} (انظر حفظ الفاتورة)
    let pendingPurchase = null;

    // تسجيل الفاتورة وحساب متوسط التكلفة (رأس المال) — تُخزَّن الآن داخل مستند شهرها
    document.getElementById('btnSavePurchase').addEventListener('click', async () => {
        const cat = purCategory.value;
        const item = purItem.value;
        const qty = parseFloat(document.getElementById('purQty').value);
        const price = parseFloat(document.getElementById('purPrice').value);
        const supplier = document.getElementById('purSupplier').value.trim();

        if (!cat || !item || isNaN(qty) || qty <= 0 || isNaN(price) || !supplier) {
            showAlert('الرجاء تعبئة جميع الحقول بشكل صحيح');
            return;
        }
        // سعر سالب كان يُقبل فيُنقص رأس المال ومتوسط التكلفة بقيمة وهمية
        if (price < 0) {
            showAlert('لا يمكن أن يكون سعر الفاتورة بالسالب');
            return;
        }

        const btn = document.getElementById('btnSavePurchase');
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري الحفظ...';
        btn.disabled = true;

        let repeated = false;
        try {
            const now = new Date();
            const monthId = getMonthId(now);
            const monthRef = db.collection('purchases').doc(monthId);

            // نفس الفاتورة = نفس رقمها حتى تنجح: لو انقطع النت بعد الحفظ وأعدت الضغط ما تتكررش
            const key = JSON.stringify([monthId, cat, item, qty, price, supplier]);
            if (!pendingPurchase || pendingPurchase.key !== key) {
                pendingPurchase = { key: key, id: monthRef.collection('invoices').doc().id };
            }
            const invoiceRef = monthRef.collection('invoices').doc(pendingPurchase.id);
            const inventoryRef = db.collection('inventory').doc(item);
            const FV = firebase.firestore.FieldValue;

            // الشهر والفاتورة وكمية المخزن ورأس المال في معاملة وحدة. كانت الفاتورة تُحفظ ثم يُحدَّث
            // المخزن في خطوة ثانية، فإن فشلت بقيت فاتورة بلا كمية في المخزن.
            repeated = await db.runTransaction(async (transaction) => {
                const prev = await transaction.get(invoiceRef);
                if (prev.exists) return true;
                const doc = await transaction.get(inventoryRef);

                let currentCount = 0;
                let currentAverageCost = 0;
                if (doc.exists) {
                    currentCount = doc.data().count || 0;
                    currentAverageCost = doc.data().averageCost || 0;
                }
                const currentTotalCapital = currentCount * currentAverageCost;
                const newCount = currentCount + qty;
                const newTotalCapital = currentTotalCapital + price;
                const newAverageCost = newCount > 0 ? (newTotalCapital / newCount) : 0;

                transaction.set(monthRef, { monthLabel: getMonthLabel(now), updatedAt: FV.serverTimestamp() }, { merge: true });
                transaction.set(invoiceRef, {
                    category: cat,
                    item: item,
                    quantity: qty,
                    totalPrice: price,
                    supplier: supplier,
                    timestamp: FV.serverTimestamp()
                });
                transaction.set(inventoryRef, {
                    count: newCount,
                    averageCost: newAverageCost,
                    category: cat,
                    lastUpdated: FV.serverTimestamp()
                }, { merge: true });
                return false;
            });
            pendingPurchase = null;
            refreshPeriodInvoices();

            showAlert(repeated ? 'هذه الفاتورة مسجلة من قبل، ولم تتكرر ✅' : 'تم تسجيل الفاتورة وإضافة الكمية للمخزن بنجاح ✅');

            if (!repeated && typeof logActivity === 'function') {
                logActivity({
                    action: 'admin_add_purchase',
                    category: 'admin',
                    severity: 'success',
                    title: `تسجيل فاتورة شراء: ${item} (${qty} قطعة) بسعر ${price} د.ل`,
                    details: { category: cat, item: item, quantity: qty, totalPrice: price, supplier: supplier, monthId: monthId }
                });
            }

            document.getElementById('purQty').value = '';
            document.getElementById('purPrice').value = '';
            document.getElementById('purSupplier').value = '';
        } catch (e) {
            console.error(e);
            showAlert('حدث خطأ أثناء الحفظ!');
        } finally {
            btn.innerHTML = '<i class="fas fa-save"></i> حفظ الفاتورة وإضافة للمخزن';
            btn.disabled = false;
        }
    });

    // =============================================
    // إدارة وترتيب المخزون لحظياً (سحب وإفلات وأسهم)
    // =============================================
    let inventoryItemsList = [];
    let customInventoryOrder = [];

    try {
        const cachedOrder = localStorage.getItem('almezo_inventory_order');
        if (cachedOrder) {
            customInventoryOrder = JSON.parse(cachedOrder);
        }
    } catch (e) {}

    function getCurrentlySortedIds() {
        return getSortedInventoryItems().map(item => item.id);
    }

    function getSortedInventoryItems() {
        const order = customInventoryOrder || [];
        return [...inventoryItemsList].sort((a, b) => {
            const idxA = order.indexOf(a.id);
            const idxB = order.indexOf(b.id);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.id.localeCompare(b.id, 'ar');
        });
    }

    function renderInventoryGrid() {
        const grid = document.getElementById('inventoryGrid');
        if (!grid) return;

        if (!inventoryItemsList || inventoryItemsList.length === 0) {
            grid.innerHTML = '<div style="grid-column: 1/-1; text-align:center; color: var(--text-secondary);">المخزن فارغ حالياً</div>';
            return;
        }

        const sortedItems = getSortedInventoryItems();
        let html = '';

        sortedItems.forEach((item, index) => {
            const count = item.data.count || 0;
            const avgCost = item.data.averageCost || 0;
            const totalCapital = count * avgCost;
            const safeId = escapeForAttr(item.id);
            const isFirst = (index === 0);
            const isLast = (index === sortedItems.length - 1);

            html += `
                <div class="inventory-item-card" 
                     draggable="true" 
                     data-item-id="${safeId}"
                     ondragstart="window.onInventoryDragStart(event)"
                     ondragover="window.onInventoryDragOver(event)"
                     ondragleave="window.onInventoryDragLeave(event)"
                     ondrop="window.onInventoryDrop(event)"
                     ondragend="window.onInventoryDragEnd(event)">
                    
                    <div class="inventory-card-top-bar">
                        <span class="inventory-drag-handle" title="اسحب الصنف لتغيير موقعه"><i class="fas fa-grip-vertical"></i></span>
                        <h4 class="inventory-item-title" title="${safeId}">${item.id}</h4>
                        <div class="inventory-card-actions">
                            <button type="button" class="btn-inventory-move" onclick="window.moveInventoryItem('${safeId}', -1)" title="تحريك للأمام (يمين)" ${isFirst ? 'disabled style="opacity:0.3; cursor:not-allowed;"' : ''}>
                                <i class="fas fa-chevron-right"></i>
                            </button>
                            <button type="button" class="btn-inventory-move" onclick="window.moveInventoryItem('${safeId}', 1)" title="تحريك للخلف (يسار)" ${isLast ? 'disabled style="opacity:0.3; cursor:not-allowed;"' : ''}>
                                <i class="fas fa-chevron-left"></i>
                            </button>
                            <button type="button" class="btn-inventory-delete" onclick="window.deleteInventoryItem('${safeId}')" title="حذف الصنف من المخزن">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </div>

                    <div class="inventory-count-val" dir="ltr">${count}</div>

                    <div class="inventory-capital-val">
                        رأس المال: <span class="inventory-capital-amount" dir="ltr">${totalCapital.toFixed(2)} د.ل</span>
                        <br>
                        <span class="inventory-avg-cost">(متوسط التكلفة: ${avgCost.toFixed(2)} د.ل/قطعة)</span>
                    </div>

                    <button type="button" class="inventory-btn-edit" onclick="window.editStock('${safeId}', ${count})">
                        <i class="fas fa-edit"></i> تعديل
                    </button>
                </div>
            `;
        });

        grid.innerHTML = html;
    }

    // جلب المخزون والترتيب المخصص وتحديثه لحظياً
    function listenToInventory() {
        // 1. الاستماع للترتيب المخصص من فايربيس
        db.collection('siteConfig').doc('inventoryOrder').onSnapshot(doc => {
            if (doc.exists && Array.isArray(doc.data().order)) {
                customInventoryOrder = doc.data().order;
                try {
                    localStorage.setItem('almezo_inventory_order', JSON.stringify(customInventoryOrder));
                } catch (e) {}
                renderInventoryGrid();
            }
        }, err => {
            console.warn('تعذر جلب الترتيب من السحابة، الاعتماد على الترتيب المحلي:', err);
        });

        // 2. الاستماع لأصناف المخزون
        db.collection('inventory').onSnapshot(snapshot => {
            if (snapshot.empty) {
                inventoryItemsList = [];
                renderInventoryGrid();
                return;
            }
            inventoryItemsList = [];
            snapshot.forEach(doc => {
                // صنف «محوّل» (المنتج تغير اسمه الحقيقي من الاستوديو): مخفي، والسيرفر يحوّل نقاطه للاسم الجديد
                if (doc.data().movedTo) return;
                inventoryItemsList.push({
                    id: doc.id,
                    data: doc.data()
                });
            });
            renderInventoryGrid();
        }, err => {
            console.error('Error fetching inventory:', err);
        });
    }

    // أحداث السحب والإفلات
    let draggedItemId = null;

    window.onInventoryDragStart = function (e) {
        const card = e.target.closest('.inventory-item-card');
        if (!card) return;
        draggedItemId = card.getAttribute('data-item-id');
        e.dataTransfer.setData('text/plain', draggedItemId);
        e.dataTransfer.effectAllowed = 'move';
        setTimeout(() => card.classList.add('dragging'), 0);
    };

    window.onInventoryDragOver = function (e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const card = e.target.closest('.inventory-item-card');
        if (card && card.getAttribute('data-item-id') !== draggedItemId) {
            card.classList.add('drag-over');
        }
    };

    window.onInventoryDragLeave = function (e) {
        const card = e.target.closest('.inventory-item-card');
        if (card) {
            card.classList.remove('drag-over');
        }
    };

    window.onInventoryDrop = function (e) {
        e.preventDefault();
        const targetCard = e.target.closest('.inventory-item-card');
        if (!targetCard) return;
        const targetId = targetCard.getAttribute('data-item-id');
        targetCard.classList.remove('drag-over');

        if (!draggedItemId || draggedItemId === targetId) return;

        const currentSortedIds = getCurrentlySortedIds();
        const fromIdx = currentSortedIds.indexOf(draggedItemId);
        const toIdx = currentSortedIds.indexOf(targetId);

        if (fromIdx !== -1 && toIdx !== -1) {
            currentSortedIds.splice(fromIdx, 1);
            currentSortedIds.splice(toIdx, 0, draggedItemId);
            window.saveInventoryOrder(currentSortedIds);
        }
    };

    window.onInventoryDragEnd = function (e) {
        draggedItemId = null;
        document.querySelectorAll('.inventory-item-card').forEach(card => {
            card.classList.remove('dragging', 'drag-over');
        });
    };

    window.moveInventoryItem = function (itemId, direction) {
        const currentSortedIds = getCurrentlySortedIds();
        const idx = currentSortedIds.indexOf(itemId);
        if (idx === -1) return;

        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= currentSortedIds.length) return;

        // تبديل المكانين
        const temp = currentSortedIds[idx];
        currentSortedIds[idx] = currentSortedIds[targetIdx];
        currentSortedIds[targetIdx] = temp;

        window.saveInventoryOrder(currentSortedIds);
    };

    window.saveInventoryOrder = async function (newOrderArray) {
        customInventoryOrder = [...newOrderArray];
        try {
            localStorage.setItem('almezo_inventory_order', JSON.stringify(newOrderArray));
        } catch (e) {}

        // إظهار شارة الحفظ الخضراء
        const badge = document.getElementById('inventoryOrderSaveBadge');
        if (badge) {
            badge.classList.add('show');
            if (window._inventoryBadgeTimer) clearTimeout(window._inventoryBadgeTimer);
            window._inventoryBadgeTimer = setTimeout(() => {
                badge.classList.remove('show');
                badge.style.display = '';
            }, 2200);
        }

        renderInventoryGrid();

        if (typeof db !== 'undefined') {
            try {
                await db.collection('siteConfig').doc('inventoryOrder').set({
                    order: newOrderArray,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                }, { merge: true });
            } catch (err) {
                console.warn('Firestore write for inventoryOrder failed (using local):', err);
            }
        }
    };

    window.resetInventoryOrderAlphabetical = async function () {
        const ids = inventoryItemsList.map(i => i.id);
        ids.sort((a, b) => a.localeCompare(b, 'ar'));
        await window.saveInventoryOrder(ids);
        if (typeof showToast === 'function') {
            showToast('تمت إعادة ترتيب أصناف المخزن أبجدياً بنجاح!', 'info');
        }
    };

    window.deleteInventoryItem = async function (itemId) {
        let confirmed = await showConfirm(`هل أنت متأكد من حذف صنف (${itemId}) بالكامل من المخزن؟`);
        if (!confirmed) return;
        try {
            await db.collection('inventory').doc(itemId).delete();
            showAlert('تم حذف الصنف من المخزن بنجاح ✅');

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'admin_delete_inventory_item',
                    category: 'admin',
                    severity: 'danger',
                    title: 'حذف صنف بالكامل من المخزن: ' + itemId,
                    details: { itemId: itemId }
                });
            }
        } catch (e) {
            console.error(e);
            showAlert('حدث خطأ أثناء حذف الصنف!');
        }
    };

    window.editStock = async function (itemId, currentCount) {
        const newCount = await showPrompt(`تعديل عدد قطع (${itemId}):`, currentCount, 'تعديل المخزون');
        if (newCount !== null && String(newCount).trim() !== '') {
            const parsed = parseFloat(newCount); // التعديل هنا لقبول الكسور
            if (!isNaN(parsed)) {
                await db.collection('inventory').doc(itemId).update({
                    count: parsed,
                    lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
                });

                if (typeof logActivity === 'function') {
                    logActivity({
                        action: 'admin_edit_inventory_stock',
                        category: 'admin',
                        severity: 'warning',
                        title: `تعديل كمية المخزون يدوياً: ${itemId} (${currentCount} ← ${parsed})`,
                        details: { itemId: itemId, oldCount: currentCount, newCount: parsed }
                    });
                }
            }
        }
    };

    // =============================================
    // بناء صف فاتورة واحد (تُستخدم بالعرض الشهري وبنتائج البحث)
    // =============================================
    function renderInvoiceRow(monthId, docId, data) {
        const d = data.timestamp ? data.timestamp.toDate() : new Date();
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const dateStr = `<span dir="ltr">${day}/${month}/${year} ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</span>`;
        return `
            <tr>
                <td style="text-align: right;">${dateStr}</td>
                <td>${data.item}</td>
                <td style="color:#4caf50; font-weight:bold;" dir="ltr">+${data.quantity}</td>
                <td style="color:#ff9800; font-weight:bold;" dir="ltr">${data.totalPrice} د.ل</td>
                <td>${data.supplier}</td>
                <td>
                    <button class="btn-delete-trans" onclick="deletePurchase('${monthId}', '${docId}', '${escapeForAttr(data.item)}', ${data.quantity}, ${data.totalPrice})" title="حذف الفاتورة">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `;
    }

    function emptyTableHtml(message) {
        return `<div class="table-empty-message mt-20">${message}</div>`;
    }

    function monthTableWrapper(monthId, monthLabel) {
        return `
            <h4 class="page-title table-section-title" style="margin-top:30px; font-size:1.1rem; color:var(--blue-accent);">
                <i class="fas fa-calendar-alt"></i> فواتير شهر ${monthLabel}
            </h4>
            <div class="table-responsive table-scrollable" style="margin-bottom: 20px;">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>التاريخ</th>
                            <th>المنتج</th>
                            <th>الكمية المضافة</th>
                            <th>السعر الإجمالي</th>
                            <th>المورد</th>
                            <th>الإجراءات</th>
                        </tr>
                    </thead>
                    <tbody id="purMonthTable_${monthId}">
                        <tr><td colspan="6" class="table-empty-message">جاري التحميل...</td></tr>
                    </tbody>
                </table>
            </div>
        `;
    }

    // =============================================
    // العرض الافتراضي: آخر 7 أشهر، كل شهر جدوله الخاص، معروضة فوق بعض
    // =============================================
    let monthlyInvoiceUnsubs = [];
    let monthsListUnsub = null;

    window.renderMonthlyPurchasesView = function () {
        const container = document.getElementById('purchasesHistoryContainer');
        if (!container) return;

        // إيقاف أي مستمعين سابقين (بحث أو عرض شهري قديم) قبل البدء من جديد
        stopAllPurchaseListeners();

        container.innerHTML = emptyTableHtml('جاري جلب البيانات...');

        // ملاحظة: تم إزالة orderBy(documentId) و limit() من الاستعلام عمداً حتى لا يحتاج فهرس (Index) في فايربيز.
        // الترتيب (الأحدث أولاً) والتحديد بآخر 7 أشهر يتم الآن محلياً بالجافاسكريبت.
        monthsListUnsub = db.collection('purchases')
            .onSnapshot(monthsSnapshot => {
                monthlyInvoiceUnsubs.forEach(u => u());
                monthlyInvoiceUnsubs = [];

                if (monthsSnapshot.empty) {
                    container.innerHTML = emptyTableHtml('لا توجد فواتير مسجلة بعد');
                    return;
                }

                // نتجاهل أي مستند معرّفه (ID) مش بصيغة شهر حقيقية (مثل 2026-08)
                // هذه غالباً فواتير قديمة لم تُرحّل بعد للبنية الجديدة (راجع migrate_purchases_to_monthly.js)
                const monthIdPattern = /^\d{4}-\d{2}$/;
                const validMonthDocs = monthsSnapshot.docs.filter(d => monthIdPattern.test(d.id));

                if (validMonthDocs.length === 0) {
                    container.innerHTML = emptyTableHtml('لا توجد فواتير مسجلة بعد');
                    return;
                }

                const sortedMonthDocs = validMonthDocs
                    .slice()
                    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)) // الأحدث أولاً (معرّف الشهر مثل 2026-08)
                    .slice(0, 7); // آخر 7 أشهر فقط

                container.innerHTML = sortedMonthDocs
                    .map(monthDoc => monthTableWrapper(monthDoc.id, (monthDoc.data() || {}).monthLabel || monthDoc.id))
                    .join('');

                sortedMonthDocs.forEach(monthDoc => {
                    const monthId = monthDoc.id;
                    // ملاحظة: تم إزالة orderBy('timestamp') من الاستعلام عمداً حتى لا يحتاج فهرس (Index) في فايربيز.
                    // الترتيب يتم الآن محلياً بالجافاسكريبت بعد وصول البيانات (نفس أسلوب دالة البحث تحت).
                    const unsub = monthDoc.ref.collection('invoices')
                        .onSnapshot(invSnapshot => {
                            const tbody = document.getElementById(`purMonthTable_${monthId}`);
                            if (!tbody) return;
                            if (invSnapshot.empty) {
                                tbody.innerHTML = '<tr><td colspan="6" class="table-empty-message">لا توجد فواتير لهذا الشهر</td></tr>';
                                return;
                            }
                            const sortedDocs = invSnapshot.docs.slice().sort((a, b) => {
                                const ta = a.data().timestamp ? a.data().timestamp.toMillis() : 0;
                                const tb = b.data().timestamp ? b.data().timestamp.toMillis() : 0;
                                return tb - ta; // الأحدث أولاً
                            });
                            tbody.innerHTML = sortedDocs
                                .map(doc => renderInvoiceRow(monthId, doc.id, doc.data()))
                                .join('');
                        }, err => console.warn('تعذر تحميل فواتير شهر ' + monthId, err));

                    monthlyInvoiceUnsubs.push(unsub);
                });
            }, err => {
                console.error('تعذر تحميل قائمة الأشهر:', err);
                container.innerHTML = emptyTableHtml('تعذر تحميل السجل');
            });
    };

    // =============================================
    // فواتير فترة واحدة في جدول واحد. التصفية محلياً بالجافاسكريبت (بدون الحاجة لأي فهارس في فايربيز)
    // =============================================
    let shownRun = 0;   // رقم آخر عرض طُلب: نتيجة تصل بعد اختيار فترة أخرى لا تُكتب فوقها

    function stopAllPurchaseListeners() {
        shownRun++;
        monthlyInvoiceUnsubs.forEach(u => u());
        monthlyInvoiceUnsubs = [];
        if (monthsListUnsub) { monthsListUnsub(); monthsListUnsub = null; }
    }

    async function showPeriodInvoices(period) {
        stopAllPurchaseListeners();
        const run = shownRun;

        const container = document.getElementById('purchasesHistoryContainer');
        container.innerHTML = emptyTableHtml('جاري جلب البيانات...');

        try {
            const monthsSnap = await db.collection('purchases').get();
            let allInvoices = [];

            // أشهر الفترة وحدها، ومعها ما يلاصقها بيوم (فاتورة حُفظت عند منتصف الليل بين شهرين)
            const first = getMonthId(new Date(period.from.getTime() - 864e5)), last = getMonthId(new Date(period.to.getTime() + 864e5));
            const months = monthsSnap.docs.filter(d => !/^\d{4}-\d{2}$/.test(d.id) || (d.id >= first && d.id <= last));
            const parts = await Promise.all(months.map(m => m.ref.collection('invoices').get()));
            if (run !== shownRun) return;

            parts.forEach((invSnap, i) => {
                invSnap.forEach(invDoc => {
                    const data = invDoc.data();
                    const d = data.timestamp ? data.timestamp.toDate() : new Date();

                    if (d < period.from || d > period.to) return;

                    allInvoices.push({
                        monthId: months[i].id,
                        docId: invDoc.id,
                        data: data,
                        date: d
                    });
                });
            });

            allInvoices.sort((a, b) => b.date - a.date);

            if (allInvoices.length === 0) {
                container.innerHTML = emptyTableHtml('لا توجد فواتير في هذه الفترة');
                return;
            }

            const rows = allInvoices.map(inv => renderInvoiceRow(inv.monthId, inv.docId, inv.data)).join('');

            container.innerHTML = `
                <h4 class="page-title table-section-title" style="margin-top:30px; font-size:1.1rem; color:var(--blue-accent);">
                    <i class="fas fa-calendar-alt"></i> فواتير ${MzDates.rangeText(period.start, period.end)}
                </h4>
                <div class="table-responsive table-scrollable" style="margin-bottom: 20px;">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>التاريخ</th>
                                <th>المنتج</th>
                                <th>الكمية المضافة</th>
                                <th>السعر الإجمالي</th>
                                <th>المورد</th>
                                <th>الإجراءات</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            `;
        } catch (err) {
            console.error('خطأ في جلب فواتير الفترة:', err);
            if (run === shownRun) container.innerHTML = emptyTableHtml('تعذر جلب فواتير هذه الفترة. تحقق من الاتصال ثم اخترها من جديد.');
        }
    }

    // الفترة المعروضة (date-range.js). «آخر 7 أشهر»: جدول حي لكل شهر، وأي فترة أخرى: جدول واحد لفواتيرها.
    // (صفحة قديمة محفوظة في المتصفح بلا date-range.js: تبقى الجداول الشهرية)
    const purchasesPeriod = (window.MzDates && MzDates.attach('purchasesPeriod', {
        presets: ['all', 'today', 'week', 'lastweek', 'month', 'lastmonth'], allLabel: 'آخر 7 أشهر', allText: 'آخر 7 أشهر، ولكل شهر جدول',
        value: 'all',
        onChange: (period) => { if (period.start) showPeriodInvoices(period); else renderMonthlyPurchasesView(); }
    })) || { get: () => ({ start: '' }) };
    /** بعد حفظ فاتورة أو حذفها: جدول الفترة ليس حياً مثل الجداول الشهرية */
    function refreshPeriodInvoices() {
        const period = purchasesPeriod.get();
        if (period.start) showPeriodInvoices(period);
    }

    // =============================================
    // تقرير مطابقة المخزن (قراءة فقط): لكل صنف، المشتريات − نقاط المبيعات = المتوقع، مقابل الموجود.
    // لا يغيّر أي رصيد. الفرق سببه غالباً تعديل يدوي للمخزن، أو مبيعات قديمة فشل خصمها.
    // =============================================
    function reconItemOfSale(t) {
        if (!t || t.type !== 'sale' || !(Number(t.inventoryPointsDeducted) > 0) || t.inventoryMissing) return '';
        if ('inventoryItem' in t) return String(t.inventoryItem || '');
        if (t.isDirectSale || typeof t.product !== 'string') return '';
        const cat = t.category || '';
        if (cat === 'smartApps' || cat === 'smart') {
            const appName = String(t.product).trim().toLowerCase();
            return ['ibo one', 'iboplayer3', 'duplex pro', 'kemet tv'].some(a => appName.includes(a)) ? 'ibo-one' : 'ibo-bob';
        }
        if (cat === 'vip') return 'باقات VIP';
        return String(t.product);
    }

    window.showInventoryReconciliation = async function () {
        const old = document.getElementById('invReconOverlay');
        if (old) old.remove();
        const overlay = document.createElement('div');
        overlay.id = 'invReconOverlay';
        overlay.setAttribute('dir', 'rtl');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(3,7,10,0.85);display:flex;align-items:center;justify-content:center;padding:16px;';
        overlay.innerHTML = '<div style="background:#111723;border:1px solid rgba(255,255,255,0.12);border-radius:18px;max-width:980px;width:100%;max-height:90vh;overflow:auto;padding:22px;color:#e2e8f0;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">' +
            '<h3 style="margin:0;">⚖️ تقرير مطابقة المخزن</h3>' +
            '<button type="button" id="invReconClose" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#fff;border-radius:10px;padding:6px 14px;cursor:pointer;">إغلاق</button></div>' +
            '<p style="color:#94a3b8;margin:0 0 14px;">قراءة فقط، ولا يغيّر أي رقم. المتوقع = كل المشتريات − نقاط كل المبيعات الموجودة. سبب الفرق غالباً تعديل يدوي للمخزن، أو مبيعات قديمة لم تُخصم نقاطها.</p>' +
            '<div id="invReconBody"><i class="fas fa-spinner fa-spin"></i> جاري الحساب…</div></div>';
        document.body.appendChild(overlay);
        overlay.querySelector('#invReconClose').addEventListener('click', () => overlay.remove());

        const body = overlay.querySelector('#invReconBody');
        try {
            const rows = {};
            const row = (name) => rows[name] || (rows[name] = { bought: 0, sold: 0, sales: 0 });
            const months = await db.collection('purchases').get();
            for (const m of months.docs) {
                const inv = await m.ref.collection('invoices').get();
                inv.forEach(d => {
                    const x = d.data() || {};
                    if (x.item) row(String(x.item)).bought += Number(x.quantity) || 0;
                });
            }
            const sales = await db.collection('transactions').where('type', '==', 'sale').get();
            sales.forEach(d => {
                const t = d.data() || {};
                const item = reconItemOfSale(t);
                if (!item) return;
                const r = row(item);
                r.sold += Number(t.inventoryPointsDeducted) || 0;
                r.sales++;
            });
            (inventoryItemsList || []).forEach(i => { row(i.id).count = Number(i.data && i.data.count) || 0; });

            const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US');
            const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
            const names = Object.keys(rows).sort((a, b) => a.localeCompare(b, 'ar'));
            let html = '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:0.95rem;">' +
                '<thead><tr style="color:#94a3b8;text-align:right;">' +
                '<th style="padding:8px;">الصنف</th><th style="padding:8px;">المشتريات</th><th style="padding:8px;">نقاط المبيعات</th>' +
                '<th style="padding:8px;">المتوقع</th><th style="padding:8px;">الموجود</th><th style="padding:8px;">الفرق</th></tr></thead><tbody>';
            names.forEach(n => {
                const r = rows[n];
                const expected = r.bought - r.sold;
                const has = typeof r.count === 'number';
                const diff = has ? r.count - expected : null;
                const ok = diff !== null && Math.abs(diff) < 0.005;
                html += '<tr style="border-top:1px solid rgba(255,255,255,0.08);">' +
                    '<td style="padding:8px;font-weight:700;">' + esc(n) + '</td>' +
                    '<td style="padding:8px;" dir="ltr">' + fmt(r.bought) + '</td>' +
                    '<td style="padding:8px;" dir="ltr">' + fmt(r.sold) + ' <span style="color:#64748b;">(' + r.sales + ')</span></td>' +
                    '<td style="padding:8px;" dir="ltr">' + fmt(expected) + '</td>' +
                    '<td style="padding:8px;" dir="ltr">' + (has ? fmt(r.count) : '<span style="color:#64748b;">غير موجود</span>') + '</td>' +
                    '<td style="padding:8px;font-weight:800;color:' + (diff === null ? '#64748b' : ok ? '#4ade80' : '#fbbf24') + ';" dir="ltr">' +
                    (diff === null ? '—' : ok ? '✓ 0' : (diff > 0 ? '+' : '') + fmt(diff)) + '</td></tr>';
            });
            html += '</tbody></table></div>';
            body.innerHTML = names.length ? html : 'لا توجد بيانات.';
        } catch (e) {
            console.error(e);
            body.textContent = 'تعذّر حساب التقرير: ' + (e && e.message ? e.message : e);
        }
    };

    // حذف الفاتورة (من مستند شهرها) وخصم كميتها من المخزن وتعديل رأس المال
    window.deletePurchase = async function (monthId, purchaseId, itemName, qty, totalPrice) {
        // أرقام الفاتورة المحفوظة نفسها (لا المكتوبة في الزر)، وتنبيه واضح لو جزء من كميتها انباع
        const invoiceSnap = await db.collection('purchases').doc(monthId).collection('invoices').doc(purchaseId).get();
        if (!invoiceSnap.exists) {
            showAlert('هذه الفاتورة محذوفة من قبل.');
            return;
        }
        const saved = invoiceSnap.data() || {};
        qty = Number(saved.quantity) || 0;
        totalPrice = Number(saved.totalPrice) || 0;
        itemName = saved.item ? String(saved.item) : itemName;
        const stock = (inventoryItemsList || []).find(i => i.id === itemName);
        const have = stock ? (Number(stock.data && stock.data.count) || 0) : null;
        let msg = `هل أنت متأكد من حذف هذه الفاتورة؟\nسيتم خصم (${qty}) قطعة من مخزن (${itemName}) وتعديل رأس المال.`;
        if (have !== null && have < qty) {
            msg += `\n\n⚠️ في المخزن الآن (${have}) فقط، أي أن (${Math.round((qty - have) * 100) / 100}) من كمية هذه الفاتورة قد بيعت.` +
                `\nإن حذفتها يصبح المخزن 0، وتبقى المبيعات التي تمت منها مسجلة كما هي.`;
        }
        let confirmed = await showConfirm(msg);
        if (!confirmed) return;

        try {
            // حذف الفاتورة وخصم كميتها في معاملة وحدة، بأرقام الفاتورة المحفوظة نفسها (لا الأرقام المكتوبة
            // في الزر). الحذف مرتين لا يخصم مرتين: الثانية تلقى الفاتورة محذوفة.
            const invoiceRef = db.collection('purchases').doc(monthId).collection('invoices').doc(purchaseId);
            const inventoryRef = db.collection('inventory').doc(itemName);
            const done = await db.runTransaction(async (transaction) => {
                const inv = await transaction.get(invoiceRef);
                if (!inv.exists) return null;
                const d = inv.data() || {};
                const realQty = Number(d.quantity) || 0;
                const realPrice = Number(d.totalPrice) || 0;
                const ref = d.item ? db.collection('inventory').doc(String(d.item)) : inventoryRef;
                const doc = await transaction.get(ref);
                transaction.delete(invoiceRef);
                if (doc.exists) {
                    const currentCount = doc.data().count || 0;
                    const currentAvgCost = doc.data().averageCost || 0;
                    const currentTotalCapital = currentCount * currentAvgCost;
                    const newCount = Math.max(0, currentCount - realQty);
                    const newTotalCapital = Math.max(0, currentTotalCapital - realPrice);
                    const newAverageCost = newCount > 0 ? (newTotalCapital / newCount) : 0;
                    transaction.set(ref, {
                        count: newCount,
                        averageCost: newAverageCost,
                        lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
                    }, { merge: true });
                }
                return { qty: realQty, price: realPrice, item: d.item || itemName };
            });
            refreshPeriodInvoices();
            if (!done) {
                showAlert('هذه الفاتورة محذوفة من قبل.');
                return;
            }
            qty = done.qty; totalPrice = done.price; itemName = done.item;

            showAlert('تم حذف الفاتورة وتحديث المخزن بنجاح ✅');

            if (typeof logActivity === 'function') {
                logActivity({
                    action: 'admin_delete_purchase',
                    category: 'admin',
                    severity: 'danger',
                    title: `حذف فاتورة شراء: ${itemName} (${qty} قطعة) بقيمة ${totalPrice} د.ل`,
                    details: { monthId: monthId, purchaseId: purchaseId, item: itemName, quantity: qty, totalPrice: totalPrice }
                });
            }
        } catch (e) {
            console.error(e);
            showAlert('حدث خطأ أثناء حذف الفاتورة!');
        }
    };
});
