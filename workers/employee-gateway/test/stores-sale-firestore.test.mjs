import test from "node:test";
import assert from "node:assert/strict";
import { createStoresSaleService } from "../src/stores-sale-firestore.mjs";

const STORE = "store-sale-test";
const MANAGER = {
  uid: "manager-1", storeId: STORE, role: "manager",
  email: "manager@example.test", emailVerified: true
};

function harness(seed = {}) {
  const documents = new Map(Object.entries(seed));
  const writes = [];
  const api = {
    doc(_db, ...parts) { return parts.join("/"); },
    serverTimestamp() { return "SERVER_TIME"; },
    async runTransaction(_db, callback) {
      const staged = new Map();
      const transaction = {
        async get(path) {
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
          staged.set(path, { ...structuredClone(current), ...structuredClone(value) });
          writes.push({ type: "update", path, value: structuredClone(value) });
        }
      };
      const result = await callback(transaction);
      for (const [path, value] of staged) documents.set(path, value);
      return result;
    }
  };
  return { api, db: {}, documents, writes };
}

function fixture({ available = 12, quantity = 5, cost = 2 } = {}) {
  const key = "fabric-a|roll-1";
  return {
    ["stores/" + STORE + "/materials/fabric-a"]: { materialId: "fabric-a", active: true },
    ["stores/" + STORE + "/rollBalances/" + key]: {
      materialId: "fabric-a", rollId: "roll-1", available,
      revision: 3, warehouse: "1", updatedBy: MANAGER.uid
    },
    ["stores/" + STORE + "/privateFinanceInventory/" + key]: {
      materialId: "fabric-a", rollId: "roll-1", quantity: available,
      remainingCostValue: available * cost, averageUnitCost: cost,
      revision: 3, updatedBy: MANAGER.uid
    }
  };
}

function line(quantity = 5) {
  return { materialId: "fabric-a", rollId: "roll-1", quantity, salePrice: 4 };
}

test("posts invoice, outbound movement, stock and private cost atomically", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  const result = await service.postSale({
    saleId: "sale-001", kind: "retail", customerName: "عميل",
    lines: [line(5)]
  });

  assert.deepEqual(result, {
    saleId: "sale-001", total: 20, rollCount: 1, lineCount: 1, status: "posted"
  });
  const sale = h.documents.get("stores/" + STORE + "/sales/sale-001");
  const privateFinance = h.documents.get("stores/" + STORE + "/privateFinanceSales/sale-001");
  const balance = h.documents.get("stores/" + STORE + "/rollBalances/fabric-a|roll-1");
  const cost = h.documents.get("stores/" + STORE + "/privateFinanceInventory/fabric-a|roll-1");
  const movement = h.documents.get("stores/" + STORE + "/stockMovements/sale_sale-001_0");

  assert.equal(sale.status, "posted");
  assert.equal(sale.total, 20);
  assert.equal("grossProfit" in sale, false);
  assert.equal("costOfGoods" in sale, false);
  assert.equal(privateFinance.grossProfit, 10);
  assert.equal(privateFinance.costOfGoods, 10);
  assert.deepEqual(privateFinance.rollCostBreakdown["fabric-a|roll-1"], {
    materialId: "fabric-a", rollId: "roll-1", quantity: 5,
    deductedCostValue: 10, unitCostAtDeduction: 2
  });
  assert.equal(balance.available, 7);
  assert.equal(balance.revision, 4);
  assert.equal(cost.quantity, 7);
  assert.equal(cost.remainingCostValue, 14);
  assert.equal(movement.reason, "sale-out");
  assert.equal(movement.previousAvailable, 12);
  assert.equal(movement.nextAvailable, 7);
  assert.equal(h.writes.length, 5);
});

test("aggregates repeated invoice lines for the same roll into one stock movement", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  const result = await service.postSale({
    saleId: "sale-repeat", kind: "wholesale",
    lines: [line(2), line(3)]
  });
  assert.equal(result.lineCount, 2);
  assert.equal(result.rollCount, 1);
  assert.equal(h.documents.get("stores/" + STORE + "/rollBalances/fabric-a|roll-1").available, 7);
  assert.equal(h.writes.filter(write => write.path.includes("/stockMovements/")).length, 1);
});

test("rejects overselling and leaves every document unchanged", async () => {
  const seed = fixture({ available: 4 });
  const h = harness(seed);
  const before = structuredClone([...h.documents.entries()]);
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await assert.rejects(
    service.postSale({ saleId: "sale-over", kind: "retail", lines: [line(5)] }),
    error => error.code === "insufficient_roll_stock"
  );
  assert.deepEqual([...h.documents.entries()], before);
  assert.equal(h.writes.length, 0);
});

test("rejects duplicate invoice identifiers without changing stock", async () => {
  const seed = {
    ...fixture(),
    ["stores/" + STORE + "/sales/sale-existing"]: { saleId: "sale-existing" }
  };
  const h = harness(seed);
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await assert.rejects(
    service.postSale({ saleId: "sale-existing", kind: "retail", lines: [line(1)] }),
    error => error.code === "store_sale_already_exists"
  );
  assert.equal(h.writes.length, 0);
});

test("refuses employee sessions and sales spanning more than four distinct rolls", async () => {
  assert.throws(() => createStoresSaleService({}, {}, {
    ...MANAGER, role: "employee"
  }), error => error.code === "verified_active_store_manager_required");

  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  const lines = ["r1", "r2", "r3", "r4", "r5"].map(rollId => ({
    materialId: "fabric-a", rollId, quantity: 1, salePrice: 2
  }));
  await assert.rejects(
    service.postSale({ saleId: "sale-many", kind: "retail", lines }),
    error => error.code === "store_sale_exceeds_atomic_roll_limit"
  );
  assert.equal(h.writes.length, 0);
});


test("deducts only the roll explicitly selected on the invoice line", async () => {
  const seed = {
    ...fixture(),
    ["stores/" + STORE + "/rollBalances/fabric-a|roll-2"]: {
      materialId: "fabric-a", rollId: "roll-2", available: 8,
      revision: 1, warehouse: "2", updatedBy: MANAGER.uid
    },
    ["stores/" + STORE + "/privateFinanceInventory/fabric-a|roll-2"]: {
      materialId: "fabric-a", rollId: "roll-2", quantity: 8,
      remainingCostValue: 24, averageUnitCost: 3,
      revision: 1, updatedBy: MANAGER.uid
    }
  };
  const h = harness(seed);
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await service.postSale({
    saleId: "sale-selected-roll", kind: "retail",
    lines: [{ materialId: "fabric-a", rollId: "roll-2", quantity: 2, salePrice: 6 }]
  });
  assert.equal(h.documents.get("stores/" + STORE + "/rollBalances/fabric-a|roll-1").available, 12);
  assert.equal(h.documents.get("stores/" + STORE + "/rollBalances/fabric-a|roll-2").available, 6);
  assert.equal(h.documents.get("stores/" + STORE + "/privateFinanceInventory/fabric-a|roll-2").quantity, 6);
});

test("requires an explicit roll ID for every invoice line", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await assert.rejects(
    service.postSale({
      saleId: "sale-no-roll", kind: "retail",
      lines: [{ materialId: "fabric-a", quantity: 1, salePrice: 4 }]
    }),
    error => error.code === "invalid_store_sale_roll"
  );
  assert.equal(h.writes.length, 0);
});

test("voids a posted invoice atomically and restores the exact roll and historical cost", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await service.postSale({ saleId: "sale-void-1", kind: "retail", lines: [line(5)] });
  h.writes.length = 0;
  const result = await service.voidSale({ saleId: "sale-void-1" });
  assert.equal(result.status, "void");
  assert.equal(result.restoredQuantity, 5);
  assert.equal(result.restoredCostValue, 10);
  const sale = h.documents.get("stores/" + STORE + "/sales/sale-void-1");
  const balance = h.documents.get("stores/" + STORE + "/rollBalances/fabric-a|roll-1");
  const cost = h.documents.get("stores/" + STORE + "/privateFinanceInventory/fabric-a|roll-1");
  const movement = h.documents.get("stores/" + STORE + "/stockMovements/void_sale-void-1_0");
  assert.equal(sale.status, "void");
  assert.equal(sale.voidedBy, MANAGER.uid);
  assert.equal(balance.available, 12);
  assert.equal(balance.revision, 5);
  assert.equal(cost.quantity, 12);
  assert.equal(cost.remainingCostValue, 24);
  assert.equal(cost.revision, 5);
  assert.equal(movement.reason, "sale-void-in");
  assert.equal(movement.type, "in");
  assert.equal(movement.previousAvailable, 7);
  assert.equal(movement.nextAvailable, 12);
  assert.equal(h.writes.length, 4);
});

test("void restores original sale cost even after later weighted-average stock changes", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await service.postSale({ saleId: "sale-later-stock", kind: "retail", lines: [line(5)] });
  const balancePath = "stores/" + STORE + "/rollBalances/fabric-a|roll-1";
  const costPath = "stores/" + STORE + "/privateFinanceInventory/fabric-a|roll-1";
  h.documents.set(balancePath, { ...h.documents.get(balancePath), available: 9, revision: 5 });
  h.documents.set(costPath, { ...h.documents.get(costPath), quantity: 9, remainingCostValue: 22,
    averageUnitCost: 2.4444, revision: 5 });
  await service.voidSale({ saleId: "sale-later-stock" });
  assert.equal(h.documents.get(balancePath).available, 14);
  assert.equal(h.documents.get(costPath).remainingCostValue, 32);
  assert.equal(h.documents.get(costPath).averageUnitCost, 2.2857);
});

test("rejects a second void without additional writes", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await service.postSale({ saleId: "sale-double-void", kind: "retail", lines: [line(5)] });
  await service.voidSale({ saleId: "sale-double-void" });
  const before = structuredClone([...h.documents.entries()]);
  await assert.rejects(service.voidSale({ saleId: "sale-double-void" }),
    error => error.code === "store_sale_already_void");
  assert.deepEqual([...h.documents.entries()], before);
});

test("rejects void if the original outbound movement is missing", async () => {
  const h = harness(fixture());
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  await service.postSale({ saleId: "sale-bad-origin", kind: "retail", lines: [line(5)] });
  h.documents.delete("stores/" + STORE + "/stockMovements/sale_sale-bad-origin_0");
  const before = structuredClone([...h.documents.entries()]);
  await assert.rejects(service.voidSale({ saleId: "sale-bad-origin" }),
    error => error.code === "store_sale_void_roll_state_missing");
  assert.deepEqual([...h.documents.entries()], before);
});

test("refuses employees from voiding canonical invoices", async () => {
  assert.throws(() => createStoresSaleService({}, {}, { ...MANAGER, role: "employee" }),
    error => error.code === "verified_active_store_manager_required");
});

test("restores a voided invoice atomically and re-deducts exact quantity and historical cost",async()=>{
 const h=harness(fixture()),service=createStoresSaleService(h.api,h.db,MANAGER);
 await service.postSale({saleId:"sale-restore-1",kind:"retail",lines:[line(5)]});
 await service.voidSale({saleId:"sale-restore-1"}); h.writes.length=0;
 const result=await service.restoreSale({saleId:"sale-restore-1"});
 assert.equal(result.status,"posted"); assert.equal(result.deductedQuantity,5); assert.equal(result.restoredCostValue,10);
 const sale=h.documents.get("stores/"+STORE+"/sales/sale-restore-1");
 const balance=h.documents.get("stores/"+STORE+"/rollBalances/fabric-a|roll-1");
 const cost=h.documents.get("stores/"+STORE+"/privateFinanceInventory/fabric-a|roll-1");
 const movement=h.documents.get("stores/"+STORE+"/stockMovements/restore_sale-restore-1_0");
 assert.equal(sale.status,"posted"); assert.equal(sale.restoredBy,MANAGER.uid);
 assert.equal(balance.available,7); assert.equal(balance.revision,6);
 assert.equal(cost.quantity,7); assert.equal(cost.remainingCostValue,14);
 assert.equal(movement.reason,"sale-restore-out"); assert.equal(movement.type,"out");
 assert.equal(h.writes.length,4);
});
test("restore rejects insufficient stock without writing any document",async()=>{
 const h=harness(fixture()),service=createStoresSaleService(h.api,h.db,MANAGER);
 await service.postSale({saleId:"sale-restore-short",kind:"retail",lines:[line(5)]});
 await service.voidSale({saleId:"sale-restore-short"});
 const bp="stores/"+STORE+"/rollBalances/fabric-a|roll-1",cp="stores/"+STORE+"/privateFinanceInventory/fabric-a|roll-1";
 h.documents.set(bp,{...h.documents.get(bp),available:2,revision:6});
 h.documents.set(cp,{...h.documents.get(cp),quantity:2,remainingCostValue:4,revision:6});
 const before=structuredClone([...h.documents.entries()]); h.writes.length=0;
 await assert.rejects(service.restoreSale({saleId:"sale-restore-short"}),e=>e.code==="store_sale_restore_roll_state_mismatch");
 assert.deepEqual([...h.documents.entries()],before); assert.equal(h.writes.length,0);
});
test("restore rejects repeated restoration",async()=>{
 const h=harness(fixture()),service=createStoresSaleService(h.api,h.db,MANAGER);
 await service.postSale({saleId:"sale-restore-twice",kind:"retail",lines:[line(5)]});
 await service.voidSale({saleId:"sale-restore-twice"}); await service.restoreSale({saleId:"sale-restore-twice"});
 await assert.rejects(service.restoreSale({saleId:"sale-restore-twice"}),e=>e.code==="store_sale_not_void");
});


test("links wholesale invoice to customer account and updates its USD balance exactly once", async () => {
  const h = harness(fixture());
  const accountPath = "stores/" + STORE + "/customerAccounts/customer-01";
  h.documents.set(accountPath, { accountId:"customer-01", name:"عميل الجملة", currency:"USD",
    openingBalance:40, balance:40, revision:1, status:"active" });
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  const result = await service.postSale({ saleId:"sale-credit-01", kind:"wholesale",
    customerAccountId:"customer-01", paidAmount:5, discountAmount:2, lines:[line(5)] });
  assert.equal(result.customerAccountId, "customer-01");
  assert.equal(result.outstandingAmount, 13);
  assert.equal(result.accountBalance, 53);
  const sale = h.documents.get("stores/" + STORE + "/sales/sale-credit-01");
  const account = h.documents.get(accountPath);
  const entry = h.documents.get("stores/" + STORE + "/customerAccountEntries/invoice_sale-credit-01");
  assert.equal(sale.customerAccountId, "customer-01");
  assert.equal(sale.paidAmount, 5);
  assert.equal(sale.discountAmount, 2);
  assert.equal(sale.outstandingAmount, 13);
  assert.equal(account.balance, 53);
  assert.equal(account.revision, 2);
  assert.equal(entry.amount, 13);
  assert.equal(entry.previousBalance, 40);
  assert.equal(entry.balance, 53);
  await assert.rejects(service.postSale({ saleId:"sale-credit-01", kind:"wholesale",
    customerAccountId:"customer-01", paidAmount:5, discountAmount:2, lines:[line(5)] }),
    error => error.code === "store_sale_already_exists");
});

test("rejects account invoices with overpayment or retail account link without changing stock", async () => {
  const h = harness(fixture());
  h.documents.set("stores/" + STORE + "/customerAccounts/customer-01", {
    accountId:"customer-01", name:"عميل الجملة", currency:"USD",
    openingBalance:0, balance:0, revision:1, status:"active" });
  const service = createStoresSaleService(h.api, h.db, MANAGER);
  const before = structuredClone([...h.documents.entries()]);
  await assert.rejects(service.postSale({ saleId:"sale-credit-over", kind:"wholesale",
    customerAccountId:"customer-01", paidAmount:100, lines:[line(5)] }),
    error => error.code === "customer_account_invoice_payment_exceeds_total");
  await assert.rejects(service.postSale({ saleId:"sale-credit-invalid", kind:"retail",
    customerAccountId:"customer-01", lines:[line(5)] }),
    error => error.code === "customer_account_requires_wholesale_sale");
  assert.deepEqual([...h.documents.entries()], before);
});


test("void reverses a linked customer balance and restore reapplies it in immutable ledger entries", async () => {
  const h = harness(fixture());
  const accountPath = "stores/" + STORE + "/customerAccounts/customer-void-01";
  h.documents.set(accountPath, { accountId:"customer-void-01", name:"عميل", currency:"USD",
    openingBalance:10, balance:10, revision:1, status:"active" });
  const service = createStoresSaleService(h.api,h.db,MANAGER);
  await service.postSale({saleId:"sale-credit-void-01",kind:"wholesale",
    customerAccountId:"customer-void-01",paidAmount:5,discountAmount:2,lines:[line(5)]});
  assert.equal(h.documents.get(accountPath).balance,23);
  const voidResult=await service.voidSale({saleId:"sale-credit-void-01"});
  assert.equal(voidResult.accountBalance,10);
  assert.equal(h.documents.get("stores/"+STORE+"/customerAccountEntries/void_sale-credit-void-01").amount,-13);
  const restoreResult=await service.restoreSale({saleId:"sale-credit-void-01"});
  assert.equal(restoreResult.accountBalance,23);
  assert.equal(h.documents.get("stores/"+STORE+"/customerAccountEntries/restore_sale-credit-void-01").amount,13);
  assert.equal(h.documents.get(accountPath).revision,4);
});
