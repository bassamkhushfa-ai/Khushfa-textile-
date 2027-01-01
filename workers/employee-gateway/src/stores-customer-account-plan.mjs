/**
 * Stores-native customer account contract.
 * Pure planning only: no Firestore access, authentication, or persistence.
 * Account IDs are stable caller-supplied document IDs; names are labels only.
 * All monetary values are USD and rounded to cents.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id.includes("|")) fail(code);
  return id;
};
const amount = (value, code) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1000000000) fail(code);
  return roundMoney(n);
};

export function planStoresCustomerAccountCreate({
  accountId, name, phone = "", openingBalance = 0, createdAt, actorUid
} = {}) {
  const id = safeId(accountId, "invalid_customer_account_id");
  const actor = safeId(actorUid, "invalid_customer_account_actor");
  const customerName = String(name ?? "").trim();
  const customerPhone = String(phone ?? "").trim();
  if (!customerName || customerName.length > 120) fail("invalid_customer_account_name");
  if (customerPhone.length > 40) fail("invalid_customer_account_phone");
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) fail("invalid_customer_account_date");
  const opening = amount(openingBalance, "invalid_customer_account_opening_balance");
  return Object.freeze({
    accountId: id, name: customerName, phone: customerPhone, currency: "USD",
    openingBalance: opening, balance: opening, revision: 1, status: "active",
    createdAt, updatedAt: createdAt, createdBy: actor
  });
}

export function planStoresCustomerAccountBalanceChange(account, { delta, expectedRevision } = {}) {
  if (!account || account.status !== "active") fail("customer_account_not_active");
  safeId(account.accountId, "invalid_customer_account_id");
  const revision = Number(account.revision);
  if (!Number.isSafeInteger(revision) || revision < 1 ||
      (expectedRevision !== undefined && expectedRevision !== revision)) {
    fail("customer_account_revision_conflict");
  }
  const current = amount(account.balance, "invalid_customer_account_balance");
  const change = Number(delta);
  if (!Number.isFinite(change) || Math.abs(change) > 1000000000) fail("invalid_customer_account_delta");
  const next = roundMoney(current + change);
  if (next < 0) fail("customer_account_adjustment_exceeds_balance");
  return Object.freeze({
    accountId: account.accountId, previousBalance: current,
    delta: roundMoney(change), balance: next,
    previousRevision: revision, revision: revision + 1
  });
}

export function planStoresCustomerAccountInvoiceDelta({
  account, invoiceId, previousOutstanding, nextOutstanding, expectedRevision
} = {}) {
  safeId(invoiceId, "invalid_customer_account_invoice_id");
  const previous = amount(previousOutstanding, "invalid_previous_invoice_outstanding");
  const next = amount(nextOutstanding, "invalid_next_invoice_outstanding");
  const delta = roundMoney(next - previous);
  return Object.freeze({
    invoiceId, previousOutstanding: previous, nextOutstanding: next, delta,
    accountChange: planStoresCustomerAccountBalanceChange(account, { delta, expectedRevision })
  });
}


/**
 * Build an immutable customer-account ledger entry for invoice posting,
 * voiding, or restoring. Persistence and Firestore authorization remain
 * the responsibility of a transaction adapter.
 */
export function planStoresCustomerAccountInvoiceEntry({
  account, entryId, saleId, type = "invoice", invoiceTotal,
  discountAmount = 0, paidAmount = 0, actorUid, createdAt,
  expectedRevision
} = {}) {
  const id = safeId(entryId, "invalid_customer_account_entry_id");
  const invoice = safeId(saleId, "invalid_customer_account_invoice_id");
  const actor = safeId(actorUid, "invalid_customer_account_actor");
  if (!["invoice", "invoice-void", "invoice-restore"].includes(type)) {
    fail("invalid_customer_account_entry_type");
  }
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) {
    fail("invalid_customer_account_entry_date");
  }
  const total = amount(invoiceTotal, "invalid_customer_account_invoice_total");
  const discount = amount(discountAmount, "invalid_customer_account_discount");
  const paid = amount(paidAmount, "invalid_customer_account_paid_amount");
  if (total <= 0 || discount > total || paid > total - discount) {
    fail("invalid_customer_account_invoice_amounts");
  }
  const outstanding = roundMoney(total - discount - paid);
  if (outstanding <= 0) fail("customer_account_invoice_has_no_outstanding");
  const delta = type === "invoice-void" ? -outstanding : outstanding;
  const change = planStoresCustomerAccountBalanceChange(account, {
    delta, expectedRevision
  });
  return Object.freeze({
    entryDocument: Object.freeze({
      entryId: id,
      accountId: change.accountId,
      saleId: invoice,
      type,
      invoiceTotal: total,
      discountAmount: discount,
      paidAmount: paid,
      amount: delta,
      previousBalance: change.previousBalance,
      balance: change.balance,
      previousRevision: change.previousRevision,
      revision: change.revision,
      createdAt,
      createdBy: actor
    }),
    accountUpdate: Object.freeze({
      balance: change.balance,
      revision: change.revision,
      updatedAt: createdAt,
      updatedBy: actor,
      lastEntryId: id
    })
  });
}


/**
 * Build a ledger adjustment for a saved credit invoice price edit.
 * The caller must supply the outstanding amount before and after the edit;
 * the account balance changes only by their difference.
 */
export function planStoresCustomerAccountPriceEditEntry({
  account, entryId, saleId, previousOutstanding, nextOutstanding,
  actorUid, createdAt, expectedRevision
} = {}) {
  const id = safeId(entryId, "invalid_customer_account_entry_id");
  const invoice = safeId(saleId, "invalid_customer_account_invoice_id");
  const actor = safeId(actorUid, "invalid_customer_account_actor");
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) {
    fail("invalid_customer_account_entry_date");
  }
  const previous = amount(previousOutstanding, "invalid_previous_invoice_outstanding");
  const next = amount(nextOutstanding, "invalid_next_invoice_outstanding");
  const change = planStoresCustomerAccountBalanceChange(account, {
    delta: roundMoney(next - previous), expectedRevision
  });
  if (change.delta === 0) fail("customer_account_price_edit_has_no_balance_change");
  return Object.freeze({
    entryDocument: Object.freeze({
      entryId: id, accountId: change.accountId, saleId: invoice,
      type: "invoice-price-adjustment",
      previousOutstanding: previous, nextOutstanding: next,
      amount: change.delta, previousBalance: change.previousBalance,
      balance: change.balance, previousRevision: change.previousRevision,
      revision: change.revision, createdAt, createdBy: actor
    }),
    accountUpdate: Object.freeze({
      balance: change.balance, revision: change.revision,
      updatedAt: createdAt, updatedBy: actor, lastEntryId: id
    })
  });
}
