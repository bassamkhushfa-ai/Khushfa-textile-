import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import * as firestore from "firebase/firestore";
import { createRollBalanceGuardService } from "../workers/employee-gateway/src/stores-roll-balance-guard-firestore.mjs";
import { createProductionStockPurchase } from "../workers/employee-gateway/src/stores-production-stock-purchase.mjs";
import { createProductionStoresSale } from "../workers/employee-gateway/src/stores-production-sale.mjs";
import { createProductionOpeningStocktake } from "../workers/employee-gateway/src/stores-production-opening-stocktake.mjs";
import { createProductionStoresCatalog } from "../workers/employee-gateway/src/stores-production-catalog.mjs";

const PROJECT_ID = "demo-khushfa-roll-balance-guard";
const STORE = "guard-store";
let env;
let managerDb;
let employeeDb;
const managerSession = {
  uid: "manager-1", storeId: STORE, role: "manager",
  email: "manager@example.test", emailVerified: true
};

test.beforeEach(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(new URL("../security/firestore.stores-roll-balance-guard.rules", import.meta.url), "utf8")
    }
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(db, "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
    await setDoc(doc(db, "stores", STORE, "inventory", "fabric-1"), {
      id: "fabric-1", name: "بالمن 1"
    });
  });
  managerDb = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
});

test.afterEach(async () => { if (env) { await env.cleanup(); env = null; } });

test("manager can create canonical group and material metadata; employee cannot", async () => {
  const catalog = createProductionStoresCatalog(firestore, managerDb, managerSession);
  await catalog.createGroup({ groupId: "catalog-group", name: "بالمن" });
  await catalog.createMaterial({
    materialId: "catalog-material", groupId: "catalog-group",
    name: "بالمن رقم ١", number: "1", wholesalePrice: 3, retailPrice: 4
  });
  const group = await getDoc(doc(managerDb, "stores", STORE, "materialGroups", "catalog-group"));
  const material = await getDoc(doc(managerDb, "stores", STORE, "materials", "catalog-material"));
  assert.equal(group.data().name, "بالمن");
  assert.equal(material.data().groupId, "catalog-group");
  assert.equal(material.data().unit, "m");
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "materialGroups", "employee-group"), {
    groupId: "employee-group", name: "ممنوع", active: true,
    createdAt: new Date(), updatedAt: new Date(), updatedBy: "employee-1"
  }));
});

test("opening stocktake creates inventory only when catalog metadata matches", async () => {
  const catalog = createProductionStoresCatalog(firestore, managerDb, managerSession);
  await catalog.createGroup({ groupId: "opening-group", name: "بالمن" });
  await catalog.createMaterial({
    materialId: "opening-material", groupId: "opening-group",
    name: "بالمن رقم ١", number: "1", wholesalePrice: 3, retailPrice: 4
  });
  const stocktake = createProductionOpeningStocktake(firestore, managerDb, managerSession);
  const result = await stocktake.createOpeningStocktake({
    stocktakeId: "opening-catalog-1",
    material: { id: "opening-material", groupId: "opening-group", name: "بالمن رقم ١", number: "1" },
    rolls: [{ id: "opening-roll", name: "لفة ١", quantity: 15, warehouse: "1", unitCost: 2 }]
  });
  assert.equal(result.totalOpeningQuantity, 15);
  const material = await getDoc(doc(managerDb, "stores", STORE, "inventory", "opening-material"));
  assert.equal(material.data().gid, "opening-group");
  assert.equal(material.data().open, 15);
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "opening-material", "rolls", "opening-roll"));
  assert.equal(roll.data().available, 15);
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "inventory", "opening-material-employee"), {
    id: "opening-material-employee", gid: "opening-group", name: "مادة", num: "",
    warehouse: null, open: 0, ws: null, rt: null, min: null, external: false
  }));
});

test("opening roll stores open and available equally with revision one", async () => {
  const service = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  const result = await service.createOpeningRoll({
    materialId: "fabric-1", rollId: "roll-1", name: "رول 1",
    quantity: 26.7, warehouse: "2"
  });
  assert.deepEqual(result, {
    materialId: "fabric-1", rollId: "roll-1",
    open: 26.7, available: 26.7, revision: 1
  });
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "roll-1"));
  assert.deepEqual(roll.data(), {
    id: "roll-1", name: "رول 1", open: 26.7, warehouse: "2",
    available: 26.7, revision: 1, lastMovementId: ""
  });
});

test("in, out and signed adjustment atomically update roll and immutable movement", async () => {
  const service = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await service.createOpeningRoll({ materialId: "fabric-1", rollId: "roll-1", name: "رول 1", quantity: 20 });
  const date = { timestamp: 1798700000000, day: "2026-12-31" };
  const out = await service.applyMovement({ materialId: "fabric-1", rollId: "roll-1", type: "out", quantity: 3, date });
  const incoming = await service.applyMovement({ materialId: "fabric-1", rollId: "roll-1", type: "in", quantity: 5, date });
  const adjustment = await service.applyMovement({ materialId: "fabric-1", rollId: "roll-1", type: "adj", quantity: -2, date });
  assert.equal(out.available, 17);
  assert.equal(incoming.available, 22);
  assert.equal(adjustment.available, 20);
  assert.equal(adjustment.revision, 4);
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "roll-1"));
  const movement = await getDoc(doc(managerDb, "stores", STORE, "movements", adjustment.movementId));
  assert.equal(roll.data().open, 20);
  assert.equal(roll.data().available, 20);
  assert.equal(roll.data().revision, 4);
  assert.deepEqual(movement.data(), {
    id: adjustment.movementId, mid: "fabric-1", rid: "roll-1",
    t: "adj", q: -2, ts: date.timestamp, d: date.day
  });
  await assertFails(updateDoc(doc(managerDb, "stores", STORE, "movements", adjustment.movementId), { q: 200 }));
});

test("concurrent withdrawals serialize on the same roll and cannot oversell", async () => {
  const service = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await service.createOpeningRoll({ materialId: "fabric-1", rollId: "roll-race", name: "رول اختبار", quantity: 10 });
  const date = { timestamp: 1798700000000, day: "2026-12-31" };
  const results = await Promise.allSettled([
    service.applyMovement({ materialId: "fabric-1", rollId: "roll-race", type: "out", quantity: 7, date }),
    service.applyMovement({ materialId: "fabric-1", rollId: "roll-race", type: "out", quantity: 6, date })
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "roll-race"));
  assert.ok([3, 4].includes(roll.data().available));
  assert.equal(roll.data().revision, 2);
});

test("direct balance edits, orphan movements, and employee writes are denied", async () => {
  const service = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await service.createOpeningRoll({ materialId: "fabric-1", rollId: "roll-guard", name: "رول محمي", quantity: 9 });
  const rollRef = doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "roll-guard");
  await assertFails(updateDoc(rollRef, { available: 900 }));
  await assertFails(updateDoc(rollRef, { revision: 2 }));
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "movements", "orphan"), {
    id: "orphan", mid: "fabric-1", rid: "roll-guard",
    t: "in", q: 5, ts: 1798700000000, d: "2026-12-31"
  }));
  const employeeService = createRollBalanceGuardService(await import("firebase/firestore"), employeeDb, {
    ...managerSession, uid: "employee-1", email: "employee@example.test"
  });
  await assert.rejects(employeeService.applyMovement({
    materialId: "fabric-1", rollId: "roll-guard", type: "out", quantity: 1,
    date: { timestamp: 1798700000000, day: "2026-12-31" }
  }));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "inventory", "fabric-1", "rolls", "roll-guard"), {
    available: 8, revision: 2, lastMovementId: "forged"
  }));
});

test("rules reject negative inbound movements and adjustments that would make stock negative", async () => {
  const service = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await service.createOpeningRoll({ materialId: "fabric-1", rollId: "signed-guard-roll", name: "رول محمي", quantity: 10 });
  const rollRef = doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "signed-guard-roll");

  const negativeInbound = firestore.writeBatch(managerDb);
  negativeInbound.set(doc(managerDb, "stores", STORE, "movements", "negative-inbound"), {
    id: "negative-inbound", mid: "fabric-1", rid: "signed-guard-roll",
    t: "in", q: -2, ts: 1798700000000, d: "2026-12-31"
  });
  negativeInbound.update(rollRef, { available: 8, revision: 2, lastMovementId: "negative-inbound" });
  await assertFails(negativeInbound.commit());

  const overshootingAdjustment = firestore.writeBatch(managerDb);
  overshootingAdjustment.set(doc(managerDb, "stores", STORE, "movements", "negative-adjustment"), {
    id: "negative-adjustment", mid: "fabric-1", rid: "signed-guard-roll",
    t: "adj", q: -11, ts: 1798700000001, d: "2026-12-31"
  });
  overshootingAdjustment.update(rollRef, { available: -1, revision: 2, lastMovementId: "negative-adjustment" });
  await assertFails(overshootingAdjustment.commit());

  const roll = await getDoc(rollRef);
  assert.equal(roll.data().available, 10);
  assert.equal(roll.data().revision, 1);
});

test("missing materials, duplicate rolls, invalid quantities and invalid warehouse fail closed", async () => {
  const service = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await assert.rejects(service.createOpeningRoll({
    materialId: "missing", rollId: "roll-1", name: "رول", quantity: 4
  }), { code: "roll_material_not_found" });
  await service.createOpeningRoll({ materialId: "fabric-1", rollId: "roll-1", name: "رول", quantity: 4 });
  await assert.rejects(service.createOpeningRoll({
    materialId: "fabric-1", rollId: "roll-1", name: "رول", quantity: 4
  }), { code: "roll_already_exists" });
  await assert.rejects(service.createOpeningRoll({
    materialId: "fabric-1", rollId: "roll-2", name: "رول", quantity: 4, warehouse: "4"
  }), { code: "invalid_roll_warehouse" });
  await assert.rejects(service.applyMovement({
    materialId: "fabric-1", rollId: "roll-1", type: "out", quantity: 5,
    date: { timestamp: 1798700000000, day: "2026-12-31" }
  }), { code: "insufficient_roll_stock" });
});


test("purchase can atomically create a new guarded roll with exactly one inbound movement", async () => {
  const service = createProductionStockPurchase(await import("firebase/firestore"), managerDb, managerSession);
  const date = { timestamp: 1798700000000, day: "2026-12-31" };
  const result = await service.postPurchase({
    purchaseId: "purchase-new-roll", supplier: "Supplier A", date,
    lines: [{ materialId: "fabric-1", rollId: "purchased-roll", rollName: "رول مشتريات",
      name: "بالمن/1", quantity: 12.5, unitCost: 3.2, warehouse: "3" }]
  });
  assert.equal(result.totalQuantity, 12.5);
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "purchased-roll"));
  assert.deepEqual(roll.data(), {
    id: "purchased-roll", name: "رول مشتريات", open: 0, warehouse: "3",
    available: 12.5, revision: 1, lastMovementId: "purchase_purchase-new-roll_0"
  });
  const movement = await getDoc(doc(managerDb, "stores", STORE, "movements", "purchase_purchase-new-roll_0"));
  assert.deepEqual(movement.data(), {
    id: "purchase_purchase-new-roll_0", mid: "fabric-1", rid: "purchased-roll",
    t: "in", q: 12.5, ts: date.timestamp, d: date.day
  });
  const purchase = await getDoc(doc(managerDb, "stores", STORE, "purchases", "purchase-new-roll"));
  assert.equal(purchase.data().lines.length, 1);
  const costs = await getDoc(doc(managerDb, "stores", STORE, "privateFinanceInventory", "fabric-1"));
  assert.equal(costs.data().rolls["purchased-roll"].remainingCostValue, 40);
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "privateFinanceInventory", "fabric-1")));
});

test("purchase replenishment updates an existing guarded roll and weighted average cost", async () => {
  const opening = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await opening.createOpeningRoll({ materialId: "fabric-1", rollId: "existing-purchase-roll", name: "رول قائم", quantity: 10, warehouse: "1" });
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "privateFinanceInventory", "fabric-1"), {
      materialId: "fabric-1",
      rolls: { "existing-purchase-roll": {
        quantity: 10, remainingCostValue: 20, averageUnitCost: 2, revision: 1
      } }
    });
  });
  const service = createProductionStockPurchase(await import("firebase/firestore"), managerDb, managerSession);
  const date = { timestamp: 1798700000000, day: "2026-12-31" };
  await service.postPurchase({
    purchaseId: "purchase-replenish", date,
    lines: [{ materialId: "fabric-1", rollId: "existing-purchase-roll", name: "بالمن/1",
      quantity: 4, unitCost: 1.5, warehouse: "1" }]
  });
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "existing-purchase-roll"));
  assert.equal(roll.data().available, 14);
  assert.equal(roll.data().revision, 2);
  const costs = await getDoc(doc(managerDb, "stores", STORE, "privateFinanceInventory", "fabric-1"));
  assert.equal(costs.data().rolls["existing-purchase-roll"].quantity, 14);
  assert.equal(costs.data().rolls["existing-purchase-roll"].remainingCostValue, 26);
  assert.equal(costs.data().rolls["existing-purchase-roll"].averageUnitCost, 1.8571);
});


test("nested production sale writes invoice lines, guarded roll, movement and private costs atomically", async () => {
  const opening = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await opening.createOpeningRoll({ materialId: "fabric-1", rollId: "sale-roll", name: "رول البيع", quantity: 20, warehouse: "1" });
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "privateFinanceInventory", "fabric-1"), {
      materialId: "fabric-1", rolls: { "sale-roll": {
        quantity: 20, remainingCostValue: 40, averageUnitCost: 2, revision: 1
      } }
    });
  });
  const service = createProductionStoresSale(firestore, managerDb, managerSession);
  const result = await service.postSale({
    saleId: "nested-sale-001", invoiceNo: "INV-001", kind: "retail",
    date: "2026-12-31", timestamp: 1798700000000, currency: "USD",
    customerName: "عميل", discount: 1,
    lines: [{ materialId: "fabric-1", rollId: "sale-roll", name: "بالمن/1",
      quantity: 5, salePrice: 4 }]
  });
  assert.equal(result.total, 20);
  assert.equal(result.netTotal, 19);
  const header = await getDoc(doc(managerDb, "stores", STORE, "sales", "nested-sale-001"));
  assert.deepEqual(header.data(), {
    id: "nested-sale-001", no: "INV-001", ts: 1798700000000,
    d: "2026-12-31", cust: "عميل", kind: "retail", type: "retail",
    currency: "USD", disc: 1, note: "", void: false
  });
  const line = await getDoc(doc(managerDb, "stores", STORE, "sales", "nested-sale-001", "lines", "1"));
  assert.deepEqual(line.data(), {
    mid: "fabric-1", rid: "sale-roll", name: "بالمن/1", q: 5, p: 4, external: false
  });
  const roll = await getDoc(doc(managerDb, "stores", STORE, "inventory", "fabric-1", "rolls", "sale-roll"));
  assert.equal(roll.data().available, 15);
  assert.equal(roll.data().revision, 2);
  const movement = await getDoc(doc(managerDb, "stores", STORE, "movements", "sale_nested-sale-001_0"));
  assert.deepEqual(movement.data(), {
    id: "sale_nested-sale-001_0", mid: "fabric-1", rid: "sale-roll",
    t: "out", q: 5, ts: 1798700000000, d: "2026-12-31"
  });
  const costs = await getDoc(doc(managerDb, "stores", STORE, "privateFinanceInventory", "fabric-1"));
  assert.equal(costs.data().rolls["sale-roll"].quantity, 15);
  assert.equal(costs.data().rolls["sale-roll"].remainingCostValue, 30);
  const finance = await getDoc(doc(managerDb, "stores", STORE, "privateFinanceSales", "nested-sale-001"));
  assert.equal(finance.data().grossProfit, 10);
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "privateFinanceSales", "nested-sale-001")));
});

test("employee cannot create a manager-only guarded nested sale", async () => {
  const opening = createRollBalanceGuardService(await import("firebase/firestore"), managerDb, managerSession);
  await opening.createOpeningRoll({ materialId: "fabric-1", rollId: "employee-sale-roll", name: "رول", quantity: 5 });
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "privateFinanceInventory", "fabric-1"), {
      materialId: "fabric-1", rolls: { "employee-sale-roll": {
        quantity: 5, remainingCostValue: 10, averageUnitCost: 2, revision: 1
      } }
    });
  });
  const employeeSession = {
    ...managerSession, uid: "employee-1", email: "employee@example.test", role: "employee"
  };
  assert.throws(() => createProductionStoresSale(firestore, employeeDb, employeeSession), {
    code: "verified_active_store_manager_required"
  });

  // Defense in depth: even bypassing the client adapter, employee credentials
  // cannot write any canonical part of the stock-posting transaction.
  const saleBatch = writeBatch(employeeDb);
  saleBatch.set(doc(employeeDb, "stores", STORE, "sales", "employee-forbidden-sale"), {
    id: "employee-forbidden-sale", no: "EMP-001", ts: 1798700000000,
    d: "2026-12-31", cust: "عميل", kind: "retail", type: "retail",
    currency: "USD", disc: 0, note: "", void: false
  });
  saleBatch.set(doc(employeeDb, "stores", STORE, "sales", "employee-forbidden-sale", "lines", "1"), {
    mid: "fabric-1", rid: "employee-sale-roll", name: "بالمن/1",
    q: 1, p: 4, external: false
  });
  await assertFails(saleBatch.commit());
  const blockedSale = await getDoc(doc(managerDb, "stores", STORE, "sales", "employee-forbidden-sale"));
  assert.equal(blockedSale.exists(), false);

  const stockBatch = writeBatch(employeeDb);
  stockBatch.set(doc(employeeDb, "stores", STORE, "movements", "employee-forbidden-movement"), {
    id: "employee-forbidden-movement", mid: "fabric-1", rid: "employee-sale-roll",
    t: "out", q: 1, ts: 1798700000000, d: "2026-12-31"
  });
  stockBatch.update(doc(employeeDb, "stores", STORE, "inventory", "fabric-1", "rolls", "employee-sale-roll"), {
    available: 4, revision: 2, lastMovementId: "employee-forbidden-movement"
  });
  await assertFails(stockBatch.commit());

  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "privateFinanceSales", "employee-forbidden-sale"), {
    saleId: "employee-forbidden-sale", costOfGoods: 2, grossProfit: 2, revenue: 4
  }));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "privateFinanceInventory", "fabric-1"), {
    materialId: "fabric-1", rolls: { "employee-sale-roll": {
      quantity: 4, remainingCostValue: 8, averageUnitCost: 2, revision: 2
    } }
  }));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "privateFinanceInventory", "fabric-1")));
});
