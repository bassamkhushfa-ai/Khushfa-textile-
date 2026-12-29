import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { createStoresStockPurchaseService } from "../src/stores-stock-purchase.mjs";

const PROJECT_ID = "demo-khushfa-stores-opening-stocktake";
const STORE = "store-purchase-test";
let env, db, api;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL("../../../security/firestore.stores-measurements.rules", import.meta.url), "utf8") }
  });
  await env.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(admin, "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
    for (const materialId of ["fabric-new", "fabric-existing", "fabric-inactive"]) {
      await setDoc(doc(admin, "stores", STORE, "materials", materialId), {
        materialId, active: materialId !== "fabric-inactive"
      });
    }
    await setDoc(doc(admin, "stores", STORE, "privateFinanceInventory", "fabric-existing|roll-1"), {
      materialId: "fabric-existing", rollId: "roll-1", quantity: 10,
      remainingCostValue: 20, averageUnitCost: 2, revision: 1,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
    await setDoc(doc(admin, "stores", STORE, "rollBalances", "fabric-existing|roll-1"), {
      materialId: "fabric-existing", rollId: "roll-1", available: 10, revision: 3,
      warehouse: "2", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "opening"
    });
  });
  db = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  api = await import("firebase/firestore");
});

test.after(async () => { if (env) await env.cleanup(); });

test.beforeEach(async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "privateFinanceInventory", "fabric-existing|roll-1"), {
      materialId: "fabric-existing", rollId: "roll-1", quantity: 10,
      remainingCostValue: 20, averageUnitCost: 2, revision: 1,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
    await setDoc(doc(context.firestore(), "stores", STORE, "rollBalances", "fabric-existing|roll-1"), {
      materialId: "fabric-existing", rollId: "roll-1", available: 10, revision: 3,
      warehouse: "2", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "opening"
    });
  });
});

function service(overrides = {}, firestore = db) {
  return createStoresStockPurchaseService(api, firestore, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true, ...overrides
  });
}

test("purchase atomically creates a new roll balance, movement, and manager-only purchase header", async () => {
  const result = await service().postPurchase({
    purchaseId: "purchase-new-roll",
    lines: [{ materialId: "fabric-new", rollId: "roll-1", quantity: 15.5, unitCost: 2.75, warehouse: "1" }]
  });
  assert.equal(result.createdRollCount, 1);
  assert.equal(result.replenishedRollCount, 0);
  const [balance, movement, purchase, cost] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-new|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "purchase_purchase-new-roll_0")),
    getDoc(doc(db, "stores", STORE, "stockPurchases", "purchase-new-roll")),
    getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-new|roll-1"))
  ]);
  assert.equal(balance.data().available, 15.5);
  assert.equal(balance.data().revision, 1);
  assert.equal(balance.data().warehouse, "1");
  assert.equal(movement.data().reason, "purchase-in");
  assert.equal(movement.data().nextAvailable, 15.5);
  assert.equal(purchase.data().status, "posted");
  assert.equal(purchase.data().linesByMovementId["purchase_purchase-new-roll_0"].unitCost, 2.75);
  assert.equal(cost.data().quantity, 15.5);
  assert.equal(cost.data().remainingCostValue, 42.625);
  assert.equal(cost.data().averageUnitCost, 2.75);
});

test("purchase adds quantity to an existing roll without changing its warehouse", async () => {
  const result = await service().postPurchase({
    purchaseId: "purchase-restock",
    lines: [{ materialId: "fabric-existing", rollId: "roll-1", quantity: 4, unitCost: 1.5, warehouse: "2" }]
  });
  assert.equal(result.createdRollCount, 0);
  assert.equal(result.replenishedRollCount, 1);
  const [balance, movement, cost] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-existing|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "purchase_purchase-restock_0")),
    getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-existing|roll-1"))
  ]);
  assert.equal(balance.data().available, 14);
  assert.equal(balance.data().revision, 4);
  assert.equal(balance.data().warehouse, "2");
  assert.equal(movement.data().previousAvailable, 10);
  assert.equal(cost.data().quantity, 14);
  assert.equal(cost.data().remainingCostValue, 26);
  assert.equal(cost.data().averageUnitCost, 1.8571);
  assert.equal(cost.data().revision, 2);
});

test("duplicate purchase ID cannot post a second receipt", async () => {
  const svc = service();
  const args = { purchaseId: "purchase-once", lines: [
    { materialId: "fabric-new", rollId: "roll-once", quantity: 3, unitCost: 1, warehouse: "3" }
  ] };
  await svc.postPurchase(args);
  await assert.rejects(svc.postPurchase(args), { code: "stock_purchase_already_exists" });
  const balance = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-new|roll-once"));
  assert.equal(balance.data().available, 3);
  assert.equal(balance.data().revision, 1);
});

test("depleted zero-balance roll IDs cannot be reused for a new purchase", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "rollBalances", "fabric-existing|roll-1"), {
      materialId: "fabric-existing", rollId: "roll-1", available: 0, revision: 4,
      warehouse: "2", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "sold-out"
    });
  });
  await assert.rejects(service().postPurchase({
    purchaseId: "purchase-depleted-roll",
    lines: [{ materialId: "fabric-existing", rollId: "roll-1", quantity: 5, unitCost: 1, warehouse: "2" }]
  }), { code: "purchase_depleted_roll_cannot_be_reused" });
});

test("inactive materials, warehouse mismatches, and invalid manager sessions fail closed", async () => {
  await assert.rejects(service().postPurchase({
    purchaseId: "purchase-inactive",
    lines: [{ materialId: "fabric-inactive", rollId: "roll-1", quantity: 2, unitCost: 1, warehouse: "1" }]
  }), { code: "purchase_material_not_found_or_inactive" });
  await assert.rejects(service().postPurchase({
    purchaseId: "purchase-wrong-warehouse",
    lines: [{ materialId: "fabric-existing", rollId: "roll-1", quantity: 2, unitCost: 1, warehouse: "1" }]
  }), { code: "purchase_existing_roll_warehouse_mismatch" });
  assert.throws(() => service({ role: "employee" }), { code: "verified_active_store_manager_required" });
  assert.throws(() => service({ emailVerified: false }), { code: "verified_active_store_manager_required" });
});

test("employee cannot use manager purchase command even with a forged client session", async () => {
  const employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
  });
  const forged = service({
    uid: "employee-1", email: "employee@example.test", role: "manager"
  }, employeeDb);
  await assert.rejects(forged.postPurchase({
    purchaseId: "employee-purchase",
    lines: [{ materialId: "fabric-new", rollId: "employee-roll", quantity: 2, unitCost: 1, warehouse: "1" }]
  }));
});


test("concurrent receipts never lose stock; a stale conflicting receipt can be retried safely", async () => {
  const svc = service();
  const args = [
    { purchaseId: "purchase-concurrent-a", lines: [
      { materialId: "fabric-existing", rollId: "roll-1", quantity: 8, unitCost: 1, warehouse: "2" }
    ] },
    { purchaseId: "purchase-concurrent-b", lines: [
      { materialId: "fabric-existing", rollId: "roll-1", quantity: 8, unitCost: 1, warehouse: "2" }
    ] }
  ];
  const outcomes = await Promise.allSettled(args.map(input => svc.postPurchase(input)));
  assert.ok(outcomes.some(outcome => outcome.status === "fulfilled"));
  const balanceAfterRace = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-existing|roll-1"));
  assert.ok([18, 26].includes(balanceAfterRace.data().available));
  for (let index = 0; index < outcomes.length; index += 1) {
    if (outcomes[index].status === "rejected") await svc.postPurchase(args[index]);
  }
  const [balance, purchaseA, purchaseB] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-existing|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockPurchases", "purchase-concurrent-a")),
    getDoc(doc(db, "stores", STORE, "stockPurchases", "purchase-concurrent-b"))
  ]);
  assert.equal(balance.data().available, 26);
  assert.equal(balance.data().revision, 5);
  assert.equal(purchaseA.exists(), true);
  assert.equal(purchaseB.exists(), true);
});

test("purchase rejects batches over four lines and rolls back a mixed valid/invalid batch", async () => {
  await assert.rejects(service().postPurchase({
    purchaseId: "purchase-too-many",
    lines: Array.from({ length: 5 }, (_, index) => ({
      materialId: "fabric-new", rollId: "roll-" + index,
      quantity: 1, unitCost: 1, warehouse: "1"
    }))
  }), { code: "invalid_store_purchase_lines" });
  await assert.rejects(service().postPurchase({
    purchaseId: "purchase-atomic-reject",
    lines: [
      { materialId: "fabric-new", rollId: "should-not-exist", quantity: 4, unitCost: 1, warehouse: "1" },
      { materialId: "fabric-inactive", rollId: "inactive-roll", quantity: 2, unitCost: 1, warehouse: "1" }
    ]
  }), { code: "purchase_material_not_found_or_inactive" });
  const [balance, purchase] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-new|should-not-exist")),
    getDoc(doc(db, "stores", STORE, "stockPurchases", "purchase-atomic-reject"))
  ]);
  assert.equal(balance.exists(), false);
  assert.equal(purchase.exists(), false);
});


test("employees cannot read or write private roll cost documents", async () => {
  const employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  const costRef = doc(employeeDb, "stores", STORE, "privateFinanceInventory", "fabric-existing|roll-1");
  const { getDoc: readDoc, setDoc: writeDoc } = await import("firebase/firestore");
  await assert.rejects(readDoc(costRef));
  await assert.rejects(writeDoc(costRef, {
    materialId: "fabric-existing", rollId: "roll-1", quantity: 10,
    remainingCostValue: 1, averageUnitCost: 0.1, revision: 1,
    updatedAt: new Date(), updatedBy: "employee-1"
  }));
});
