/**
 * Pure planner for an audited, one-line invoice price change.
 * It never changes quantities, roll identities, stock, or cost-of-goods.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * scale) / scale;
};
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function planStoresSalePriceEdit({
  sale, priceEditId, lineIndex, newPrice, actorUid, createdAt
} = {}) {
  const saleId = safeId(sale?.saleId, "invalid_price_edit_sale_id", 60);
  const editId = safeId(priceEditId, "invalid_price_edit_id");
  const actor = safeId(actorUid, "invalid_price_edit_actor");
  if (!sale || sale.status !== "posted") fail("price_edit_requires_posted_invoice");
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) fail("invalid_price_edit_date");
  if (!Array.isArray(sale.lines) || sale.lines.length < 1 || sale.lines.length > 20 ||
      !Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= sale.lines.length) {
    fail("invalid_price_edit_line");
  }
  const line = sale.lines[lineIndex];
  const lineId = safeId(line?.lineId, "invalid_price_edit_line_id", 40);
  const quantity = Number(line?.quantity);
  const requestedPrice = Number(newPrice);
  if (!Number.isFinite(quantity) || quantity <= 0 ||
      !Number.isFinite(requestedPrice) || requestedPrice <= 0 || requestedPrice > 1000000000) {
    fail("invalid_price_edit_amount");
  }
  const overrides = sale.priceOverrides && typeof sale.priceOverrides === "object" &&
    !Array.isArray(sale.priceOverrides) ? sale.priceOverrides : {};
  const priorOverride = overrides[lineId];
  if (priorOverride !== undefined &&
      (!priorOverride || typeof priorOverride !== "object" ||
       !Number.isFinite(Number(priorOverride.salePrice)) ||
       !Number.isFinite(Number(priorOverride.lineTotal)))) {
    fail("invalid_existing_price_override");
  }
  const previousPrice = round(priorOverride ? priorOverride.salePrice : line.salePrice, 4);
  const previousLineTotal = round(priorOverride ? priorOverride.lineTotal : line.lineTotal);
  const nextPrice = round(requestedPrice, 4);
  if (!Number.isFinite(previousPrice) || previousPrice <= 0 ||
      !Number.isFinite(previousLineTotal) || previousLineTotal <= 0) {
    fail("invalid_existing_invoice_line_price");
  }
  if (nextPrice === previousPrice) fail("price_edit_no_change");
  const nextLineTotal = round(quantity * nextPrice);
  const deltaTotal = round(nextLineTotal - previousLineTotal);
  const previousTotal = round(sale.total);
  const nextTotal = round(previousTotal + deltaTotal);
  if (!Number.isFinite(previousTotal) || previousTotal <= 0 || nextTotal <= 0) {
    fail("invalid_price_edit_invoice_total");
  }

  let previousOutstanding = null;
  let nextOutstanding = null;
  let accountId = null;
  if (sale.customerAccountId) {
    accountId = safeId(sale.customerAccountId, "invalid_price_edit_account_id");
    const paid = Number(sale.paidAmount);
    const discount = Number(sale.discountAmount);
    previousOutstanding = round(sale.outstandingAmount);
    if (!Number.isFinite(paid) || paid < 0 || !Number.isFinite(discount) ||
        discount < 0 || discount > previousTotal ||
        !Number.isFinite(previousOutstanding) ||
        previousOutstanding !== round(previousTotal - discount - paid)) {
      fail("invalid_price_edit_credit_invoice_amounts");
    }
    nextOutstanding = round(nextTotal - discount - paid);
    if (nextOutstanding < 0) fail("price_edit_below_paid_invoice_amount");
  }

  const nextOverrides = { ...overrides, [lineId]: Object.freeze({
    salePrice: nextPrice, lineTotal: nextLineTotal
  }) };
  const saleUpdate = Object.freeze({
    priceOverrides: Object.freeze(nextOverrides),
    total: nextTotal,
    ...(accountId ? { outstandingAmount: nextOutstanding } : {}),
    lastPriceEditId: editId
  });
  const priceEditDocument = Object.freeze({
    priceEditId: editId, saleId, lineId, lineIndex, quantity,
    previousPrice, newPrice: nextPrice,
    previousLineTotal, newLineTotal: nextLineTotal,
    previousTotal, newTotal: nextTotal, deltaTotal,
    ...(accountId ? {
      accountId, previousOutstanding, nextOutstanding,
      customerAccountEntryId: "price_" + editId
    } : {}),
    actorUid: actor, createdAt
  });
  return Object.freeze({
    saleId, priceEditId: editId, lineId, saleUpdate, priceEditDocument,
    previousTotal, nextTotal, deltaTotal,
    previousOutstanding, nextOutstanding, accountId
  });
}
