import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("saved sale price change recalculates the same customer's USD balance using the invoice FX snapshot", async () => {
  const source = await readFile(new URL("../../../js/customer-accounts.js", import.meta.url), "utf8");
  const context = { window: {} };
  vm.runInNewContext(source, context);
  const sale = {
    id: "sale_14", no: "14", cust: "Customer", kind: "ws",
    accountFxRate: "150", paid: "0", disc: "0",
    lines: [{ q: "2", p: "1500" }]
  };
  const sales = [
    { id: "account_1", type: "customerAccount", customerKey: "customer", cust: "Customer", ts: 1 },
    { id: "opening_1", type: "customerOpeningBalance", currency: "USD", customerKey: "customer", cust: "Customer", amount: "5", ts: 2 },
    sale,
    { id: "payment_1", type: "customerPayment", currency: "USD", customerKey: "customer", cust: "Customer", amount: "2", ts: 3 }
  ];
  const deps = {
    sales,
    normalizeName: value => String(value || "").trim().toLowerCase(),
    toNumber: value => Number(value) || 0,
    round2: value => Math.round(value * 100) / 100,
    saleTotals: invoice => {
      const gross = invoice.lines.reduce((sum, line) => sum + Number(line.q) * Number(line.p), 0);
      const disc = Number(invoice.disc) || 0;
      const paid = Number(invoice.paid) || 0;
      return { gross, disc, net: gross - disc, paid };
    },
    exchangeRate: () => 999
  };
  const accountRows = context.window.KhushfaCustomerAccounts.create(deps);
  const before = accountRows()[0];
  assert.equal(before.balance, 23);
  assert.equal(before.count, 1);

  // Simulate the authoritative gateway changing only the saved invoice line price.
  sale.lines[0].p = "1800";
  const after = accountRows()[0];
  assert.equal(after.balance, 27);
  assert.equal(after.balance - before.balance, 4);
  assert.equal(after.count, 1);
  assert.equal(sales.filter(row => row.id === "sale_14").length, 1);
  assert.equal(after.net, 24);
});
