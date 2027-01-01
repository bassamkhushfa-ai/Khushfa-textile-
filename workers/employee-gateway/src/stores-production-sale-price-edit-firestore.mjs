/**
 * Price-only adapter for the deployed nested stores invoice schema.
 *
 * It updates only sales/{saleId}/lines/{lineId}.p and creates the matching
 * immutable sales/{saleId}/priceEdits/{editId} audit record in one transaction.
 * It never changes invoice headers, stock, customer balances, or private finance.
 */
import { planProductionSalePriceEdit } from "./stores-production-sale-price-edit-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};

export function createProductionStoresSalePriceEditService(api, db, session) {
  if (!session || !["manager", "employee"].includes(session.role) ||
      session.emailVerified !== true || typeof session.uid !== "string" ||
      !session.uid.trim() || typeof session.email !== "string" ||
      !session.email.trim() || typeof session.storeId !== "string" ||
      !session.storeId.trim()) {
    fail("verified_active_store_member_required");
  }
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.collection !== "function" ||
      typeof api.runTransaction !== "function" ||
      typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const saleRef = saleId => api.doc(db, ...root, "sales", saleId);
  const linesRef = saleId => api.collection(db, ...root, "sales", saleId, "lines");
  const lineRef = (saleId, lineId) => api.doc(db, ...root, "sales", saleId, "lines", lineId);
  const auditRef = (saleId, editId) =>
    api.doc(db, ...root, "sales", saleId, "priceEdits", editId);

  async function editInvoiceLinePrice(args = {}) {
    const saleId = safeId(args.saleId, "invalid_price_edit_sale_id", 60);
    const editId = safeId(args.priceEditId, "invalid_price_edit_id");
    const headerRef = saleRef(saleId);
    const collectionRef = linesRef(saleId);
    const recordRef = auditRef(saleId, editId);
    const at = api.serverTimestamp();

    return api.runTransaction(db, async transaction => {
      const [headerSnap, linesSnap, auditSnap] = await Promise.all([
        transaction.get(headerRef),
        transaction.get(collectionRef),
        transaction.get(recordRef)
      ]);
      if (!headerSnap.exists()) fail("store_sale_not_found");
      if (auditSnap.exists()) fail("price_edit_already_exists");
      const header = headerSnap.data() || {};
      if (String(header.id ?? saleId) !== saleId) fail("store_sale_document_id_mismatch");
      // Until credit-account ledger posting is part of this same transaction,
      // do not allow a linked credit invoice to change its debt silently.
      if (header.customerKey != null && String(header.customerKey).trim()) {
        fail("credit_invoice_price_edit_requires_atomic_account_ledger");
      }
      const lineDocs = (linesSnap.docs || []).map(snapshot => ({
        id: snapshot.id, ...(snapshot.data() || {})
      })).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
      const plan = planProductionSalePriceEdit({
        saleHeader: header,
        lines: lineDocs,
        lineIndex: args.lineIndex,
        newPrice: args.newPrice,
        priceEditId: editId,
        at
      });
      // These two writes are intentionally the entire transaction.
      transaction.update(lineRef(saleId, plan.lineId), plan.lineUpdate);
      transaction.set(recordRef, plan.priceEditDocument);
      return Object.freeze({
        saleId, priceEditId: editId, lineId: plan.lineId,
        previousTotal: plan.previousTotal, total: plan.total,
        netTotal: plan.netTotal, deltaTotal: plan.deltaTotal,
        item: plan.item, oldPrice: plan.oldPrice, newPrice: plan.newPrice
      });
    });
  }

  return Object.freeze({ editInvoiceLinePrice });
}
