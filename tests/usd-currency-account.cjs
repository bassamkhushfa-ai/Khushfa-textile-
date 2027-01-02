const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const measurement = fs.readFileSync("js/measurement-app.js", "utf8");
new Function(measurement);

const oldInvoice = {
  id: "legacy-1", no: 1, cust: "Client", kind: "rt", accountFxRate: "150",
  disc: "300", paid: "450", lines: [{ p: "1500", q: "1" }],
  priceEdits: [{ oldPrice: "1800", newPrice: "2100" }]
};
const alreadyUsdInvoice = {
  id: "usd-1", cust: "Client", currency: "USD", disc: "2", paid: "3",
  lines: [{ p: "10", q: "1" }]
};
const sales = [oldInvoice, alreadyUsdInvoice];
let saved = 0;
let rate = 150;
const context = {
  skSal: sales,
  skRate: () => rate,
  r2: n => Math.round((Number(n) + Number.EPSILON) * 100) / 100,
  fnum: n => Number.parseFloat(n) || 0,
  skUsdToSyp: n => (Number(n) || 0) * rate,
  fmoney: n => String(Math.round((Number(n) + Number.EPSILON) * 100) / 100),
  localStorage: { setItem: (key, value) => { saved++; context.savedKey = key; context.savedValue = value; } },
  console: { error: () => {} },
  alert: () => {},
  SKS: "khushfa-sales"
};
const start = measurement.indexOf("  /* One-time migration: legacy sales invoices were stored in SYP.");
const end = measurement.indexOf("  function skById", start);
assert.ok(start >= 0 && end > start, "currency migration block must be present");
const migration = measurement.slice(start, end);
vm.runInNewContext(migration, context);

assert.equal(oldInvoice.currency, "USD");
assert.equal(oldInvoice.lines[0].p, "10");
assert.equal(oldInvoice.disc, "2");
assert.equal(oldInvoice.paid, "3");
assert.equal(oldInvoice.priceEdits[0].oldPrice, "12");
assert.equal(oldInvoice.priceEdits[0].newPrice, "14");
assert.equal(alreadyUsdInvoice.lines[0].p, "10", "USD invoices must not be converted again");
assert.equal(saved, 1, "migration should persist once");

assert.equal(context.skInvoiceCash(10), "1500 ل.س جديدة");
rate = 200;
assert.equal(context.skInvoiceCash(10), "2000 ل.س جديدة");
assert.equal(oldInvoice.lines[0].p, "10", "changing FX must not alter stored USD prices");
assert.equal(oldInvoice.disc, "2");
assert.equal(oldInvoice.paid, "3");

const accountSource = fs.readFileSync("js/customer-accounts.js", "utf8");
const accountContext = { window: {} };
vm.runInNewContext(accountSource, accountContext);
const customerSales = [
  { type: "customerAccount", cust: "Client", customerKey: "client", ts: 1 },
  { type: "customerOpeningBalance", currency: "USD", cust: "Client", customerKey: "client", amount: "5" },
  { type: "customerPayment", currency: "USD", cust: "Client", customerKey: "client", amount: "1" },
  { type: "sale", currency: "USD", cust: "Client", customerKey: "client", disc: "1", paid: "2",
    lines: [{ q: "1", p: "10" }], ts: 2 }
];
const accounts = accountContext.window.KhushfaCustomerAccounts.create({
  sales: customerSales,
  normalizeName: s => String(s || "").trim().toLowerCase(),
  toNumber: n => Number(n) || 0,
  round2: n => Math.round((Number(n) + Number.EPSILON) * 100) / 100,
  saleTotals: s => ({ gross: 10, disc: 1, net: 9, paid: 2, rem: 7 }),
  exchangeRate: () => rate
});
const client = accounts()[0];
assert.equal(client.net, 9);
assert.equal(client.balance, 11, "customer balance must remain USD and must not be divided by FX");

console.log("PASS: JavaScript syntax, one-time legacy invoice migration, USD account math, and FX display isolation.");
