import test from "node:test";
import assert from "node:assert/strict";
import { createStoresSalePriceEditService } from "../src/stores-sale-price-edit-firestore.mjs";

const STORE = "store-price-edit-test";
const EMPLOYEE = {
  uid: "employee-1", storeId: STORE, role: "employee",
  email: "employee@example.test", emailVerified: true
};
const salePath = id => "stores/" + STORE + "/sales/" + id;
const financePath = id => "stores/" + STORE + "/privateFinanceSales/" + id;
const accountPath = id => "stores/" + STORE + "/customerAccounts/" + id;

function harness(seed = {}) {
  const documents = new Map(Object.entries(seed));
  const reads = [], writes = [];
  const api = {
    doc(_db, ...parts) { return parts.join("/"); },
    serverTimestamp() { return "SERVER_TIME"; },
    increment(amount) { return { __increment: amount }; },
    async runTransaction(_db, callback) {
      const staged = new Map();
      const transaction = {
        async get(path) {
          reads.push(path);
          const value = staged.has(path) ? staged.get(path) : documents.get(path);
          return {
            exists: () => value !== undefined,
            data: () => value === undefined ? undefined : structuredClone(value)
          };
        },
        set(path, value) {
          staged.set(path, structuredClone(value));
          writes.push({ type: "set", path, value: structuredClone(value) });
        },
        update(path, value) {
          const current = staged.has(path) ? staged.get(path) : documents.get(path);
          if (current === undefined) throw new Error("not-found:" + path);
          const next = structuredClone(current);
          for (const [key, field] of Object.entries(value)) {
            next[key] = field && typeof field === "object" && "__increment" in field
              ? Number(next[key]) + field.__increment : structuredClone(field);
          }
          staged.set(path, next);
          writes.push({ type: "update", path, value: structuredClone(value) });
        }
      };
      const result = await callback(transaction);
      for (const [path, value] of staged) documents.set(path, value);
      return result;
    }
  };
  return { api, db: {}, documents, reads, writes };
}

function fixture({ linked = false, status = "posted" } = {}) {
  const sale = {
    saleId: "sale-1", kind: "wholesale", status, total: 40,
    lines: [
      { lineId: "1", materialId: "fabric-a", rollId: "roll-1", quantity: 5, salePrice: 4, lineTotal: 20 },
      { lineId: "2", materialId: "fabric-b", rollId: "roll-2", quantity: 4, salePrice: 5, lineTotal: 20 }
    ],
    movementIds: ["sale_sale-1_0"],
    linesByMovementId: { "sale_sale-1_0": { materialId: "fabric-a", rollId: "roll-1", quantity: 5 } },
    ...(linked ? {
      customerAccountId: "customer-1", paidAmount: 5,
      discountAmount: 2, outstandingAmount: 33
    } : {})
  };
  const seed = {
    [salePath("sale-1")]: sale,
    [financePath("sale-1")]: {
      saleId: "sale-1", revenue: 40, costOfGoods: 12, grossProfit: 28
    }
  };
  if (linked) seed[accountPath("customer-1")] = {
    accountId: "customer-1", name: "عميل", currency: "USD",
    status: "active", balance: 53, revision: 3
  };
  return seed;
}

test("employee can edit one saved invoice line without reading private finance or touching stock", async () => {
  const h = harness(fixture());
  const service = createStoresSalePriceEditService(h.api, h.db, EMPLOYEE);
  const result = await service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-1", lineIndex: 0, newPrice: 6
  });
  assert.equal(result.total, 50);
  assert.equal(result.deltaTotal, 10);
  const sale = h.documents.get(salePath("sale-1"));
  const finance = h.documents.get(financePath("sale-1"));
  assert.equal(sale.total, 50);
  assert.deepEqual(sale.priceOverrides["1"], { salePrice: 6, lineTotal: 30 });
  assert.equal(sale.lines[0].quantity, 5);
  assert.equal(sale.lines[0].rollId, "roll-1");
  assert.equal(finance.revenue, 50);
  assert.equal(finance.costOfGoods, 12);
  assert.equal(finance.grossProfit, 38);
  assert.equal(h.reads.includes(financePath("sale-1")), false);
  assert.equal(h.writes.some(write => write.path.includes("/rollBalances/") || write.path.includes("/stockMovements/")), false);
  assert.equal(h.documents.has("stores/" + STORE + "/priceEdits/edit-1"), true);
});

test("linked customer account balance follows the invoice outstanding delta exactly once", async () => {
  const h = harness(fixture({ linked: true }));
  const service = createStoresSalePriceEditService(h.api, h.db, EMPLOYEE);
  const result = await service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-credit-1", lineIndex: 0, newPrice: 6
  });
  assert.equal(result.outstandingAmount, 43);
  assert.equal(result.accountBalance, 63);
  assert.equal(h.documents.get(accountPath("customer-1")).balance, 63);
  assert.equal(h.documents.get(accountPath("customer-1")).revision, 4);
  const entry = h.documents.get("stores/" + STORE + "/customerAccountEntries/price_edit-credit-1");
  assert.equal(entry.amount, 10);
  assert.equal(entry.previousBalance, 53);
  assert.equal(entry.balance, 63);
  assert.equal(entry.type, "invoice-price-edit");
});

test("rejects duplicate edit IDs without changing invoice or account", async () => {
  const h = harness(fixture({ linked: true }));
  h.documents.set("stores/" + STORE + "/priceEdits/edit-existing", { priceEditId: "edit-existing" });
  const before = structuredClone([...h.documents.entries()]);
  const service = createStoresSalePriceEditService(h.api, h.db, EMPLOYEE);
  await assert.rejects(service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-existing", lineIndex: 0, newPrice: 6
  }), error => error.code === "price_edit_already_exists");
  assert.deepEqual([...h.documents.entries()], before);
  assert.equal(h.writes.length, 0);
});

test("rejects editing void invoices and invalid sessions", async () => {
  const h = harness(fixture({ status: "void" }));
  const service = createStoresSalePriceEditService(h.api, h.db, EMPLOYEE);
  await assert.rejects(service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-void", lineIndex: 0, newPrice: 6
  }), error => error.code === "price_edit_requires_posted_invoice");
  assert.throws(() => createStoresSalePriceEditService({}, {}, {
    ...EMPLOYEE, emailVerified: false
  }), error => error.code === "verified_active_store_member_required");
});
