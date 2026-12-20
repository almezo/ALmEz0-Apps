/**
 * إلغاء عملية سُجّلت قبل آخر "إقفال للحساب".
 *
 * الرصيد المعروض = الرصيد الأساسي + مجموع العمليات بعد الإقفال. عند الإقفال تدخل مجاميع العمليات
 * القديمة في الرصيد الأساسي، فحذف واحدة منها بعده كان يشيلها من السجل فقط ويبقى الرصيد زائداً
 * (إضافة 200 د.ل لحساب الشمال تُلغى ويبقى 1200 بدل 1000). هنا يُعاد طرحها من الرصيد الأساسي.
 *
 * من السيرفر لأن المندوب لا يملك تعديل رصيده (firestore.rules)، ولأن برامج الأجهزة القديمة تحذف
 * مباشرة: أي حذف، من أي نسخة، يمر من هنا.
 */
const { onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

/** الإقفال ينتظر 2.5 ثانية بعد وقته ثم يقرأ العمليات (closeLedgerNow في admin-dashboard.js). */
const CLOSE_READ_DELAY_MS = 2500;
// أطول مدة معقولة لإقفال جارٍ؛ بعدها نعتبره توقف ولم يكتمل
const CLOSE_MAX_MS = 60000;

/** نفس COMPANY_CONFIG في admin-dashboard.js. */
const COMPANIES = { "المظلة": "almadhala", "انيس": "anees", "بوينت": "point", "Bn+": "bn" };

// منقولة حرفياً من admin-dashboard.js (scripts/ledger-cancel.test.cjs يتأكد أنهما متطابقتان)
function computeStaffLedgerSums(staffId, staffName, isIbrahim, docs, include) {
    let libyanaSales = 0, libyanaWithdrawals = 0;
    let almadarSales = 0, almadarWithdrawals = 0;
    let cashSales = 0, cashWithdrawals = 0;

    docs.forEach(tDoc => {
        const tData = tDoc.data();
        if (!include(tData)) return;

        // العمليات كمستلم (Taker)
        if (tData.type === 'sale') {
            const p = parseFloat(tData.price) || 0;

            // ليبيانا: تذهب لمحفظة المندوب المستلم للرصيد (أو للمندوب البائع كدعم رجعي إذا لم يحدد)
            if (tData.method === 'ليبيانا') {
                const libyanaRecipientId = tData.creditRecipientId || tData.staffId;
                if (libyanaRecipientId === staffId) {
                    libyanaSales += p;
                }
            } else if (tData.method === 'المدار') {
                // المدار: تذهب لمحفظة المندوب المستلم للرصيد (أو للمندوب البائع كدعم رجعي إذا لم يحدد)
                const almadarRecipientId = tData.creditRecipientId || tData.staffId;
                if (almadarRecipientId === staffId) {
                    almadarSales += p;
                }
            } else if (tData.method === 'دفع مشترك (ليبيانا + مدار)' && tData.splitDetails) {
                // دفع مشترك: توزيع كل جزء على المستلم المحدد له
                if (tData.splitDetails.libyanaRecipientId === staffId) {
                    libyanaSales += parseFloat(tData.splitDetails.libyanaAmount) || 0;
                }
                if (tData.splitDetails.almadarRecipientId === staffId) {
                    almadarSales += parseFloat(tData.splitDetails.almadarAmount) || 0;
                }
            } else if (tData.staffId === staffId) {
                // كاش ودين: تذهب دائماً للمندوب الذي قام بالبيعة
                if (tData.method === 'كاش' || tData.method === 'دين') {
                    cashSales += p;
                }
            }
        } else if (tData.type === 'withdrawal') {
            if (tData.staffId === staffId) {
                const amt = parseFloat(tData.amount) || 0;
                if (tData.wallet === 'ليبيانا') libyanaWithdrawals += amt;
                if (tData.wallet === 'المدار') almadarWithdrawals += amt;
                if (tData.wallet === 'كاش') cashWithdrawals += amt;
            }
        } else if (tData.type === 'debt_transfer') {
            if (tData.staffId === staffId) {
                // للمندوب ابراهيم فقط: سحب الرصيد من مندوب آخر لا يضاف في مطلوب كاش ولا يخصم من صافي الربح
                if (!isIbrahim) {
                    const amt = parseFloat(tData.amount) || 0;
                    if (tData.wallet === 'ليبيانا') cashSales += amt;
                    if (tData.wallet === 'المدار') cashSales += amt;
                }
            }
        }

        // العمليات كمعطي (Giver)
        if (tData.debtor === staffName || (tData.debtor && (tData.debtor.includes(staffName) || staffName.includes(tData.debtor)))) {
            if (tData.type === 'debt_transfer') {
                const origCredit = parseFloat(tData.originalCredit) || 0;
                if (tData.wallet === 'ليبيانا') libyanaWithdrawals += origCredit;
                if (tData.wallet === 'المدار') almadarWithdrawals += origCredit;
            }
        }
    });

    // حسابات خاصة بمندوب ابراهيم (حساب المصرفي / سداد / USDT) من مبيعات وسحوبات المناديب
    let bankSales = 0, sadadSales = 0, usdtSales = 0;
    let bankWithdrawals = 0, sadadWithdrawals = 0, usdtWithdrawals = 0;
    let northWithdrawals = 0, northSales = 0;
    let savingsSales = 0, savingsWithdrawals = 0;
    let usdSales = 0, usdWithdrawals = 0; // دولار نقدي USD (ابراهيم) // كاش المدخرات (ابراهيم)
    // حساب الشمال: رصيد يدوي، لا تدخله المبيعات
    if (isIbrahim) {
        docs.forEach(tDoc => {
            const tData = tDoc.data();
            if (!include(tData)) return;
            if (tData.type === 'sale') {
                const p = parseFloat(tData.price) || 0;
                const m = (tData.method || '').trim();
                if (m === 'USD') {
                    usdSales += p;
                } else if (m === 'المدخرات') {
                    if (tData.staffId === staffId) savingsSales += p;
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
                const isIbrTrans = (tData.staffId === staffId) || (tData.debtor && (tData.debtor.includes('ابراهيم') || staffName.includes(tData.debtor)));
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


    return {
        libyanaSales, libyanaWithdrawals, almadarSales, almadarWithdrawals, cashSales, cashWithdrawals,
        bankSales, sadadSales, usdtSales, bankWithdrawals, sadadWithdrawals, usdtWithdrawals, northWithdrawals, northSales, savingsSales, savingsWithdrawals, usdSales, usdWithdrawals
    };
}

const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : null);
const money3 = (n) => Math.round(n * 1000) / 1000;

/** اسم المندوب كما تحسبه لوحة المدير. */
function staffNameOf(d) {
    return d.firstName ? String(d.firstName).trim() : (d.name ? String(d.name).trim().split(" ")[0] : String(d.phone || ""));
}

/**
 * هل دخلت العملية في الأرصدة الأساسية قبل حذفها؟ عملية حُذفت قبل أن يقرأ الإقفال العمليات لم تدخل
 * فيه، فلا تُطرح (إلا إن دخلت في الإقفال الذي قبله).
 */
function wasFolded(opMs, deletedMs, ledger) {
    const cut = ledger ? ms(ledger.cutoff) : null;
    if (opMs === null || cut === null || opMs > cut) return false;
    if (deletedMs > cut + CLOSE_READ_DELAY_MS) return true;
    const prev = ms(ledger.previousCutoff);
    return prev !== null && opMs <= prev;
}

/** ما يُضاف للأرصدة الأساسية لكل مندوب (بالسالب) عند إلغاء عملية t. */
function staffReversal(t, staffId, staffData) {
    const name = staffNameOf(staffData);
    const x = computeStaffLedgerSums(staffId, name, name.includes("ابراهيم"), [{ data: () => t }], () => true);
    const net = {
        baseLibyana: x.libyanaSales - x.libyanaWithdrawals,
        baseAlmadar: x.almadarSales - x.almadarWithdrawals,
        baseCash: x.cashSales - x.cashWithdrawals,
        baseBank: x.bankSales - x.bankWithdrawals,
        baseUsd: x.usdSales - x.usdWithdrawals,
        baseSavings: x.savingsSales - x.savingsWithdrawals,
        baseBankNorth: x.northSales - x.northWithdrawals,
        baseSadad: x.sadadSales - x.sadadWithdrawals,
        baseUsdt: x.usdtSales - x.usdtWithdrawals
    };
    const out = {};
    Object.keys(net).forEach((k) => { if (net[k]) out[k] = -money3(net[k]); });
    return out;
}

/** مبيعة شركة: تُطرح من salesAdjustment إن لم تُصفَّ الشركة بعدها. */
function companyReversal(t, companyDoc) {
    if (t.type !== "sale" || !COMPANIES[t.method]) return null;
    const reset = ms(companyDoc && companyDoc.resetAt);
    if (reset !== null && ms(t.timestamp) <= reset) return null;
    const price = parseFloat(t.price) || 0;
    if (!price) return null;
    const out = { salesAdjustment: -price };
    if (t.shareFixed === true && t.almezoShare !== undefined && t.almezoShare !== null && !isNaN(parseFloat(t.almezoShare))) {
        out.fixedSalesAdjustment = -price;
        out.fixedDueAdjustment = -(parseFloat(t.almezoShare) || 0);
    }
    return out;
}

/** يعيد [{name, inc}] بما تغيّر، أو null إن لم يلزم شيء. آمن لو تكرر الحدث (وثيقة لكل عملية). */
async function reverseClosedTransaction(db, id, t, deletedMs) {
    if (!t || t.keepBalance === true) return null;
    const opMs = ms(t.timestamp);
    const markRef = db.collection("ledger_adjustments").doc(id);
    return db.runTransaction(async (tx) => {
        const ledger = await tx.get(db.collection("systemSettings").doc("ledger"));
        if (!wasFolded(opMs, deletedMs, ledger.exists ? ledger.data() : null)) {
            // حُذفت والمدير يقفل الحساب الآن: الإقفال قرأها ولم يكتب بعد. نعيد المحاولة حتى ينتهي
            const probe = await tx.get(db.collection("systemSettings").doc("ledger_probe"));
            const at = probe.exists ? ms(probe.data().at) : null;
            const cut = ledger.exists ? ms(ledger.data().cutoff) : null;
            if (at !== null && opMs !== null && opMs <= at && (cut === null || cut < at) &&
                deletedMs >= at + CLOSE_READ_DELAY_MS && deletedMs - at < CLOSE_MAX_MS && Date.now() - at < 2 * CLOSE_MAX_MS) {
                throw new Error("ledger-closing");
            }
            return null;
        }
        if ((await tx.get(markRef)).exists) return null;
        const staff = await tx.get(db.collection("customers").where("role", "==", "staff"));
        const compId = t.type === "sale" ? COMPANIES[t.method] : null;
        const compRef = compId ? db.collection("companyBalances").doc(compId) : null;
        const comp = compRef ? await tx.get(compRef) : null;

        const changes = [];
        staff.docs.forEach((doc) => {
            const inc = staffReversal(t, doc.id, doc.data() || {});
            if (!Object.keys(inc).length) return;
            // التراجع عن تعديل سابق يرجّع الرصيد الأساسي القديم كاملاً، فلا يصح بعد هذا التغيير
            const upd = { balanceUndo: [], balanceRedo: [] };
            Object.keys(inc).forEach((k) => { upd[k] = FieldValue.increment(inc[k]); });
            tx.update(doc.ref, upd);
            changes.push({ name: staffNameOf(doc.data() || {}), inc });
        });
        const c = compRef ? companyReversal(t, comp.exists ? comp.data() : null) : null;
        if (c) {
            const upd = {};
            Object.keys(c).forEach((k) => { upd[k] = FieldValue.increment(c[k]); });
            tx.set(compRef, upd, { merge: true });
            changes.push({ name: t.method, inc: c });
        }
        tx.set(markRef, { at: FieldValue.serverTimestamp(), changes });
        return changes;
    });
}

const LABELS = {
    baseLibyana: "ليبيانا", baseAlmadar: "المدار", baseCash: "كاش", baseBank: "الصحاري", baseBankNorth: "الشمال",
    baseSadad: "سداد", baseUsdt: "USDT", baseUsd: "USD", baseSavings: "المدخرات", salesAdjustment: "مبيعات الشركة"
};

module.exports = ({ logger, logPurgeAt }) => ({
    adjustClosedLedgerOnDelete: onDocumentDeleted({ document: "transactions/{transactionId}", retry: true }, async (event) => {
        const deletedMs = Date.parse(event.time);
        // إعادة المحاولة عند انقطاع مؤقت فقط، لا لأيام
        if (Date.now() - deletedMs > 6 * 3600 * 1000) return;
        const t = event.data ? event.data.data() : null;
        const id = event.params.transactionId;
        const changes = await reverseClosedTransaction(getFirestore(), id, t, deletedMs);
        if (!changes || !changes.length) return;
        const text = changes.map((c) => c.name + ": " + Object.keys(c.inc).filter((k) => LABELS[k])
            .map((k) => LABELS[k] + " " + (c.inc[k] > 0 ? "+" : "") + c.inc[k]).join("، ")).join(" | ");
        logger.info("closed transaction reversed", { id, text });
        try {
            await getFirestore().collection("activity_logs").add({
                action: "closed_transaction_reversed", category: "admin", severity: "info",
                purgeAt: logPurgeAt({ action: "closed_transaction_reversed", category: "admin" }),
                title: "تعديل الرصيد بعد إلغاء عملية قبل الإقفال — " + text.slice(0, 200),
                details: { transactionId: id, changes },
                user: { uid: "", name: "السيرفر", phone: "", role: "system" }, page: "server",
                createdAt: Date.now(), timestamp: FieldValue.serverTimestamp()
            });
        } catch (e) { logger.warn("closed transaction log", { id, error: String(e && e.message || e) }); }
    })
});
module.exports.test = { computeStaffLedgerSums, wasFolded, staffReversal, companyReversal, reverseClosedTransaction };
