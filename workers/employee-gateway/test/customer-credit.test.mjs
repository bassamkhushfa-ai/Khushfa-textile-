import test from "node:test";
import assert from "node:assert/strict";
import { buildCustomerCreditSnapshot, buildCustomerPayment, normalizeCustomerKey } from "../src/customer-credit.mjs";

test("normalizes Arabic customer names the same way as the installed app", () => {
  assert.equal(normalizeCustomerKey("أبو حامد  سلمون"), normalizeCustomerKey("ابو حامدسلمون"));
  assert.equal(normalizeCustomerKey("مُحَمَّد ١"), normalizeCustomerKey("محمد 1"));
});

test("calculates credit balances in USD using each invoice's saved exchange rate", () => {
  const rows = buildCustomerCreditSnapshot([
    { id: "account1", type: "customerAccount", customerKey: "customer", cust: "Customer", phone: "123" },
    { id: "opening1", type: "customerOpeningBalance", currency: "USD", customerKey: "customer", cust: "Customer", amount: "100" },
    { id: "sale1", cust: "Customer", accountFxRate: "150", disc: "150", paid: "300", lines: [{ q: "2", p: "1500" }] },
    { id: "pay1", type: "customerPayment", currency: "USD", customerKey: "customer", cust: "Customer", amount: "25" }
  ], 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].gross, 20);
  assert.equal(rows[0].net, 19);
  assert.equal(rows[0].invoicePaid, 2);
  assert.equal(rows[0].payments, 25);
  assert.equal(rows[0].balance, 92);
});

test("recalculates the customer's credit balance when a saved invoice line price changes", () => {
  const account = { id: "account-price", type: "customerAccount", customerKey: "customer", cust: "Customer" };
  const originalInvoice = {
    id: "sale-price", cust: "Customer", customerKey: "customer",
    accountFxRate: "150", paid: "0", disc: "0",
    lines: [{ q: "2", p: "1500" }]
  };
  const before = buildCustomerCreditSnapshot([account, originalInvoice]);
  const editedInvoice = {
    ...originalInvoice,
    lines: [{ ...originalInvoice.lines[0], p: "1800" }],
    priceEdits: [{ lineIndex: 0, oldPrice: "1500", newPrice: "1800", at: 123 }]
  };
  const after = buildCustomerCreditSnapshot([account, editedInvoice]);
  assert.equal(before[0].balance, 20);
  assert.equal(after[0].balance, 24);
  assert.equal(after[0].balance - before[0].balance, 4);
});

test("ignores void invoices/payments and hides deleted customer accounts", () => {
  const rows = buildCustomerCreditSnapshot([
    { id: "a", type: "customerAccount", customerKey: "customer", cust: "Customer" },
    { id: "s", cust: "Customer", accountFxRate: "150", lines: [{ q: "1", p: "1500" }] },
    { id: "sv", void: true, cust: "Customer", accountFxRate: "150", lines: [{ q: "10", p: "1500" }] },
    { id: "p", type: "customerPayment", customerKey: "customer", cust: "Customer", amount: "2", void: true },
    { id: "del", type: "customerAccountDeleted", customerKey: "customer", cust: "Customer" }
  ]);
  assert.equal(rows.length, 0);
});

test("creates an idempotency-ready USD payment record and returns no cost/profit fields", () => {
  const result = buildCustomerPayment({
    accountKey: "cust1", amount: "20", date: "2026-12-23", note: "paid",
    paymentId: "payment_0001", actorUid: "employee1",
    accounts: [{ key: "cust1", name: "Customer", phone: "123", balance: 80 }],
    timestamp: 123
  });
  assert.equal(result.record.type, "customerPayment");
  assert.equal(result.record.currency, "USD");
  assert.equal(result.record.amount, "20");
  assert.equal(result.record.actorUid, "employee1");
  assert.equal(result.safeResponse.remainingBalanceUsd, 60);
  assert.equal(JSON.stringify(result.safeResponse).includes("profit"), false);
});

test("rejects unknown account, zero payment, and payment larger than balance", () => {
  const args = { accountKey: "cust1", amount: 10, date: "2026-12-23", paymentId: "payment_0001", accounts: [{ key: "cust1", name: "Customer", balance: 5 }] };
  assert.throws(() => buildCustomerPayment({ ...args, accountKey: "other" }), { code: "customer_account_not_found" });
  assert.throws(() => buildCustomerPayment({ ...args, amount: 0 }), { code: "invalid_payment_amount" });
  assert.throws(() => buildCustomerPayment({ ...args, amount: 6 }), { code: "payment_exceeds_balance" });
});
