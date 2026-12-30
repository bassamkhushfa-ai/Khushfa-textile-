import test from "node:test";
import assert from "node:assert/strict";
import {
  planStoresCustomerAccountCreate,
  planStoresCustomerAccountBalanceChange,
  planStoresCustomerAccountInvoiceDelta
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
