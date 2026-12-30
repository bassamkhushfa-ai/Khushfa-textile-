/**
 * Atomic price-only invoice editing for verified store managers and employees.
 * Employee transactions never read private finance; they apply the invoice
 * total delta to hidden revenue/profit with Firestore increment transforms.
 */
import { planStoresCustomerAccountInvoiceDelta } from "./stores-customer-account-plan.mjs";
import { planStoresSalePriceEdit } from "./stores-sale-price-edit-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function createStoresSalePriceEditService(api, db, session) {
  if (!api || !db || !session || !["manager", "employee"].includes(session.role) ||
      session.emailVerified !== true || typeof session.email !== "string" ||
      !session.email.trim() || typeof session.uid !== "string" || !session.uid ||
      typeof session.storeId !== "string" || !session.storeId) {
    fail("verified_active_store_member_required");
  }
  for (const name of ["doc", "runTransaction", "serverTimestamp", "increment"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const base = ["stores", storeId];
  const ref = (collection, id) => api.doc(db, ...base, collection, id);

  async function editInvoiceLinePrice(args = {}) {
    const saleId = safeId(args.saleId, "invalid_price_edit_sale_id", 60);
    const editId = safeId(args.priceEditId, "invalid_price_edit_id");
    const saleRef = ref("sales", saleId);
    const editRef = ref("priceEdits", editId);
    const financeRef = ref("privateFinanceSales", saleId);
    const stamp = api.serverTimestamp();

    return api.runTransaction(db, async transaction => {
      const [saleSnap, editSnap] = await Promise.all([
        transaction.get(saleRef), transaction.get(editRef)
      ]);
      if (!saleSnap.exists()) fail("store_sale_not_found");
      if (editSnap.exists()) fail("price_edit_already_exists");
      const sale = saleSnap.data();
      if (sale.saleId !== saleId) fail("price_edit_sale_identity_mismatch");
      const plan = planStoresSalePriceEdit({
        sale, priceEditId: editId, lineIndex: args.lineIndex,
        newPrice: args.newPrice, actorUid: session.uid,
        createdAt: Number.isSafeInteger(args.createdAt) ? args.createdAt : Date.now()
      });

      let accountRef = null, accountEntryRef = null, accountChange = null;
      let accountEntrySnap = null;
      if (plan.accountId) {
        const accountEntryId = "price_" + editId;
        accountRef = ref("customerAccounts", plan.accountId);
        accountEntryRef = ref("customerAccountEntries", accountEntryId);
        const [accountSnap, existingEntry] = await Promise.all([
          transaction.get(accountRef), transaction.get(accountEntryRef)
        ]);
        accountEntrySnap = existingEntry;
        if (!accountSnap.exists()) fail("customer_account_not_found");
        if (existingEntry.exists()) fail("customer_account_price_edit_entry_exists");
        const account = accountSnap.data();
        if (account.accountId !== plan.accountId || account.status !== "active" ||
            account.currency !== "USD" || !Number.isSafeInteger(account.revision) ||
            account.revision < 1) fail("customer_account_invalid");
        accountChange = planStoresCustomerAccountInvoiceDelta({
          account, invoiceId: saleId,
          previousOutstanding: plan.previousOutstanding,
          nextOutstanding: plan.nextOutstanding,
          expectedRevision: account.revision
        }).accountChange;
      }

      transaction.update(saleRef, { ...plan.saleUpdate, updatedAt: stamp });
      // No finance read is performed here. The cost-of-goods value remains
      // unchanged and hidden; only revenue and gross profit move by the delta.
      transaction.update(financeRef, {
        revenue: api.increment(plan.deltaTotal),
        grossProfit: api.increment(plan.deltaTotal),
        updatedAt: stamp,
        lastPriceEditId: editId
      });
      transaction.set(editRef, {
        ...plan.priceEditDocument, createdAt: stamp, updatedAt: stamp
      });

      if (accountRef && accountEntryRef && accountChange) {
        transaction.update(accountRef, {
          balance: accountChange.balance, revision: accountChange.revision,
          updatedAt: stamp, updatedBy: session.uid,
          lastEntryId: "price_" + editId
        });
        transaction.set(accountEntryRef, {
          entryId: "price_" + editId, accountId: plan.accountId, saleId,
          type: "invoice-price-edit", priceEditId: editId,
          invoiceTotal: plan.nextTotal,
          discountAmount: Number(sale.discountAmount || 0),
          paidAmount: Number(sale.paidAmount || 0),
          previousOutstanding: plan.previousOutstanding,
          nextOutstanding: plan.nextOutstanding,
          amount: accountChange.delta,
          previousBalance: accountChange.previousBalance,
          balance: accountChange.balance,
          previousRevision: accountChange.previousRevision,
          revision: accountChange.revision,
          createdAt: stamp, createdBy: session.uid
        });
      }

      return Object.freeze({
        saleId, priceEditId: editId, lineId: plan.lineId,
        previousTotal: plan.previousTotal, total: plan.nextTotal,
        deltaTotal: plan.deltaTotal,
        ...(plan.accountId ? {
          outstandingAmount: plan.nextOutstanding,
          accountBalance: accountChange.balance
        } : {})
      });
    });
  }

  return Object.freeze({ editInvoiceLinePrice });
}
