/**
 * Manager-only reconciliation of employee-edited invoice prices.
 *
 * The employee price edit remains immediate and append-only. This adapter
 * recalculates revenue from the current nested invoice lines and updates only
 * manager-private revenue/profit. It deliberately does not write customer
 * accounts: the published customerAccounts schema has no balance fields.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const finite = (value, code) => {
  if (value == null || (typeof value === "string" && !value.trim())) fail(code);
  const number = Number(value);
  if (!Number.isFinite(number)) fail(code);
  return number;
};

export function createProductionSalePriceReconciliationService(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.email !== "string" || !session.email.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.collection !== "function" ||
      typeof api.runTransaction !== "function" ||
      typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const saleRef = id => api.doc(db, ...root, "sales", id);
  const linesRef = id => api.collection(db, ...root, "sales", id, "lines");
  const editsRef = id => api.collection(db, ...root, "sales", id, "priceEdits");
  const financeRef = id => api.doc(db, ...root, "privateFinanceSales", id);

  async function reconcileSalePriceEdits(args = {}) {
    const saleId = safeId(args.saleId, "invalid_store_sale_id");
    return api.runTransaction(db, async transaction => {
      const [saleSnap, lineSnap, editSnap, financeSnap] = await Promise.all([
        transaction.get(saleRef(saleId)),
        transaction.get(linesRef(saleId)),
        transaction.get(editsRef(saleId)),
        transaction.get(financeRef(saleId))
      ]);
      if (!saleSnap.exists()) fail("store_sale_not_found");
      if (!financeSnap.exists()) fail("store_sale_private_finance_not_found");
      const header = saleSnap.data() || {};
      if (String(header.id ?? saleId) !== saleId) fail("store_sale_document_id_mismatch");
      if (header.void === true) fail("cannot_reconcile_void_sale");
      const editDocs = editSnap.docs || [];
      if (!editDocs.length) fail("store_sale_has_no_price_edits");
      const lines = (lineSnap.docs || []).map(doc => {
        const data = doc.data() || {};
        const quantity = finite(data.q, "invalid_store_sale_line_quantity");
        const price = finite(data.p, "invalid_store_sale_line_price");
        if (quantity <= 0 || price < 0 || !String(data.name ?? "").trim()) {
          fail("invalid_store_sale_line");
        }
        return { quantity, price };
      });
      if (!lines.length || lines.length > 20) fail("invalid_store_sale_lines");
      const revenue = round(lines.reduce((sum, line) => sum + round(line.quantity * line.price), 0));
      const discount = finite(header.disc ?? 0, "invalid_store_sale_discount");
      if (discount < 0 || discount > revenue || revenue <= 0) fail("invalid_store_sale_total");
      const finance = financeSnap.data() || {};
      if (String(finance.saleId ?? "") !== saleId) fail("store_sale_private_finance_id_mismatch");
      const costOfGoods = finite(finance.costOfGoods, "invalid_store_sale_cost_of_goods");
      if (costOfGoods < 0) fail("invalid_store_sale_cost_of_goods");
      const netRevenue = round(revenue - discount);
      const grossProfit = round(netRevenue - costOfGoods, 4);
      const oldRevenue = finite(finance.revenue, "invalid_store_sale_finance_revenue");
      const oldProfit = finite(finance.grossProfit, "invalid_store_sale_finance_profit");
      const alreadyReconciled = round(oldRevenue, 2) === netRevenue &&
        round(oldProfit, 4) === grossProfit;
      if (!alreadyReconciled) {
        const stamp = api.serverTimestamp();
        transaction.update(financeRef(saleId), {
          revenue: netRevenue,
          grossProfit,
          priceReconciledAt: stamp,
          priceReconciledBy: session.uid,
          priceReconciliationRevision: Number.isSafeInteger(finance.priceReconciliationRevision)
            ? finance.priceReconciliationRevision + 1 : 1
        });
      }
      return Object.freeze({
        saleId, auditCount: editDocs.length, revenue: netRevenue, grossRevenue: revenue,
        discount, costOfGoods, grossProfit,
        changed: !alreadyReconciled,
        customerAccountStatus: header.customerKey
          ? "requires_separate_account_reconciliation"
          : "no_customer_account_linked"
      });
    });
  }
  return Object.freeze({ reconcileSalePriceEdits });
}
