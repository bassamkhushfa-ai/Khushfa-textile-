import test from "node:test";
import assert from "node:assert/strict";
import {
  planStoresCustomerAccountCreate,
  planStoresCustomerAccountBalanceChange,
  planStoresCustomerAccountInvoiceDelta,
  planStoresCustomerAccountInvoiceEntry,
  planStoresCustomerAccountPriceEditEntry
} from "../src/stores-customer-account-plan.mjs";

const account = planStoresCustomerAccountCreate({
  accountId: "customer_0001", name: "عميل النور", phone: "000123",
  openingBalance: 25.5, createdAt: 100, actorUid: "manager1"
});

test("creates a stable-ID USD account with opening balance and revision", () => {
  assert.deepEqual(account, {
    accountId: "customer_0001", name: "عميل النور", phone: "000123",
    currency: "USD", openingBalance: 25.5, balance: 25.5,
    revision: 1, status: "active", createdAt: 100, updatedAt: 100,
    createdBy: "manager1"
  });
});

test("account identity does not depend on a customer's editable name", () => {
  const change = planStoresCustomerAccountBalanceChange({ ...account, name: "الاسم الجديد" }, {
    delta: 10, expectedRevision: 1
  });
  assert.equal(change.accountId, "customer_0001");
  assert.equal(change.balance, 35.5);
});

test("invoice outstanding amount changes account balance by the difference only", () => {
  const edit = planStoresCustomerAccountInvoiceDelta({
    account, invoiceId: "sale_0001", previousOutstanding: 18,
    nextOutstanding: 23.75, expectedRevision: 1
  });
  assert.equal(edit.delta, 5.75);
  assert.equal(edit.accountChange.balance, 31.25);
  assert.equal(edit.accountChange.revision, 2);
});

test("price reduction lowers account balance by the outstanding difference", () => {
  const edit = planStoresCustomerAccountInvoiceDelta({
    account, invoiceId: "sale_0002", previousOutstanding: 18.5,
    nextOutstanding: 11, expectedRevision: 1
  });
  assert.equal(edit.delta, -7.5);
  assert.equal(edit.accountChange.balance, 18);
});

test("rejects stale revision, negative resulting balance and inactive account", () => {
  assert.throws(() => planStoresCustomerAccountBalanceChange(account, { delta: 1, expectedRevision: 2 }), {
    code: "customer_account_revision_conflict"
  });
  assert.throws(() => planStoresCustomerAccountInvoiceDelta({
    account: { ...account, balance: 3 }, invoiceId: "sale_0003",
    previousOutstanding: 10, nextOutstanding: 0
  }), { code: "customer_account_adjustment_exceeds_balance" });
  assert.throws(() => planStoresCustomerAccountBalanceChange({ ...account, status: "archived" }, { delta: 1 }), {
    code: "customer_account_not_active"
  });
});

test("fails closed for missing identity, invalid amounts and malformed account", () => {
  assert.throws(() => planStoresCustomerAccountCreate({
    accountId: "bad/id", name: "عميل", createdAt: 1, actorUid: "manager1"
  }), { code: "invalid_customer_account_id" });
  assert.throws(() => planStoresCustomerAccountCreate({
    accountId: "c1", name: " ", createdAt: 1, actorUid: "manager1"
  }), { code: "invalid_customer_account_name" });
  assert.throws(() => planStoresCustomerAccountBalanceChange(account, { delta: NaN }), {
    code: "invalid_customer_account_delta"
  });
  assert.throws(() => planStoresCustomerAccountInvoiceDelta({
    account, invoiceId: "sale_1", previousOutstanding: -1, nextOutstanding: 2
  }), { code: "invalid_previous_invoice_outstanding" });
});


test("invoice ledger entry increases account balance by net outstanding", () => {
  const result = planStoresCustomerAccountInvoiceEntry({
    account, entryId: "entry-invoice-1", saleId: "sale-100",
    invoiceTotal: 100, discountAmount: 10, paidAmount: 20,
    actorUid: "manager1", createdAt: 200, expectedRevision: 1
  });
  assert.deepEqual(result.entryDocument, {
    entryId: "entry-invoice-1", accountId: "customer_0001", saleId: "sale-100",
    type: "invoice", invoiceTotal: 100, discountAmount: 10, paidAmount: 20,
    amount: 70, previousBalance: 25.5, balance: 95.5,
    previousRevision: 1, revision: 2, createdAt: 200, createdBy: "manager1"
  });
  assert.deepEqual(result.accountUpdate, {
    balance: 95.5, revision: 2, updatedAt: 200,
    updatedBy: "manager1", lastEntryId: "entry-invoice-1"
  });
});

test("void entry reverses only the outstanding amount; restore adds it back", () => {
  const voidEntry = planStoresCustomerAccountInvoiceEntry({
    account: { ...account, balance: 95.5, revision: 2 }, entryId: "entry-void-1",
    saleId: "sale-100", type: "invoice-void", invoiceTotal: 100,
    discountAmount: 10, paidAmount: 20, actorUid: "manager1",
    createdAt: 300, expectedRevision: 2
  });
  assert.equal(voidEntry.entryDocument.amount, -70);
  assert.equal(voidEntry.entryDocument.balance, 25.5);

  const restoreEntry = planStoresCustomerAccountInvoiceEntry({
    account: { ...account, ...voidEntry.accountUpdate },
    entryId: "entry-restore-1", saleId: "sale-100",
    type: "invoice-restore", invoiceTotal: 100,
    discountAmount: 10, paidAmount: 20, actorUid: "manager1",
    createdAt: 400, expectedRevision: 3
  });
  assert.equal(restoreEntry.entryDocument.amount, 70);
  assert.equal(restoreEntry.entryDocument.balance, 95.5);
  assert.equal(restoreEntry.entryDocument.revision, 4);
});

test("invoice ledger planner rejects unsupported payment type and fully settled invoices", () => {
  const input = {
    account, entryId: "entry-1", saleId: "sale-1",
    invoiceTotal: 10, actorUid: "manager1", createdAt: 10
  };
  assert.throws(() => planStoresCustomerAccountInvoiceEntry({
    ...input, type: "payment"
  }), { code: "invalid_customer_account_entry_type" });
  assert.throws(() => planStoresCustomerAccountInvoiceEntry({
    ...input, discountAmount: 5, paidAmount: 5
  }), { code: "customer_account_invoice_has_no_outstanding" });
});


test("credit invoice price edit writes only the outstanding delta to the account ledger", () => {
  const increase = planStoresCustomerAccountPriceEditEntry({
    account, entryId: "price-edit-up-1", saleId: "sale-200",
    previousOutstanding: 40, nextOutstanding: 52.25,
    actorUid: "employee1", createdAt: 500, expectedRevision: 1
  });
  assert.equal(increase.entryDocument.type, "invoice-price-adjustment");
  assert.equal(increase.entryDocument.amount, 12.25);
  assert.equal(increase.entryDocument.balance, 37.75);
  assert.equal(increase.accountUpdate.lastEntryId, "price-edit-up-1");

  const decrease = planStoresCustomerAccountPriceEditEntry({
    account: { ...account, balance: 37.75, revision: 2 },
    entryId: "price-edit-down-1", saleId: "sale-200",
    previousOutstanding: 52.25, nextOutstanding: 30,
    actorUid: "employee1", createdAt: 600, expectedRevision: 2
  });
  assert.equal(decrease.entryDocument.amount, -22.25);
  assert.equal(decrease.entryDocument.balance, 15.5);
});

test("credit price edit rejects stale revisions, zero deltas and over-reversals", () => {
  const input = {
    account, entryId: "price-edit-1", saleId: "sale-200",
    previousOutstanding: 10, nextOutstanding: 12,
    actorUid: "employee1", createdAt: 500
  };
  assert.throws(() => planStoresCustomerAccountPriceEditEntry({
    ...input, expectedRevision: 2
  }), { code: "customer_account_revision_conflict" });
  assert.throws(() => planStoresCustomerAccountPriceEditEntry({
    ...input, nextOutstanding: 10
  }), { code: "customer_account_price_edit_has_no_balance_change" });
  assert.throws(() => planStoresCustomerAccountPriceEditEntry({
    ...input, account: { ...account, balance: 1 },
    previousOutstanding: 10, nextOutstanding: 0
  }), { code: "customer_account_adjustment_exceeds_balance" });
});
