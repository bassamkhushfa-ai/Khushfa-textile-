import test, { beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { createStoresStockMovementService } from "../src/stores-stock-movements.mjs";

const PROJECT_ID = "demo-khushfa-stores-opening-stocktake";
const STORE = "store-manual-movement-test";
let env, db, api, adminDb;
test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL("../../../security/firestore.stores-measurements.rules", import.meta.url), "utf8") }
  });
  await env.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    adminDb = admin;
    await setDoc(doc(admin, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(admin, "stores", STORE, "materials", "fabric-a"), {
      materialId: "fabric-a", active: true
    });
    await setDoc(doc(admin, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"), {
      materialId: "fabric-a", rollId: "roll-1", quantity: 20,
      remainingCostValue: 40, averageUnitCost: 2, revision: 1,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
    await setDoc(doc(admin, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-concurrent"), {
      materialId: "fabric-a", rollId: "roll-concurrent", quantity: 20,
      remainingCostValue: 40, averageUnitCost: 2, revision: 1,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
    await setDoc(doc(admin, "stores", STORE, "rollBalances", "fabric-a|roll-1"), {
      materialId: "fabric-a", rollId: "roll-1", available: 20, revision: 1,
      warehouse: "2", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "opening"
    });
    await setDoc(doc(admin, "stores", STORE, "rollBalances", "fabric-a|roll-concurrent"), {
      materialId: "fabric-a", rollId: "roll-concurrent", available: 20, revision: 1,
      warehouse: "1", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "opening-concurrent"
    });
  });
  db = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  api = await import("firebase/firestore");
});
test.after(async () => { if (env) await env.cleanup(); });
test.beforeEach(async () => {
  // Reuse the already rules-disabled admin Firestore instance. Re-entering
  // the rules-disabled wrapper after it has served reads/writes attempts to
  // mutate Firestore settings and fails with failed-precondition.
  await setDoc(doc(adminDb, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"), {
    materialId: "fabric-a", rollId: "roll-1", quantity: 20,
    remainingCostValue: 40, averageUnitCost: 2, revision: 1,
    updatedAt: new Date(), updatedBy: "manager-1"
  });
  await setDoc(doc(adminDb, "stores", STORE, "rollBalances", "fabric-a|roll-1"), {
    materialId: "fabric-a", rollId: "roll-1", available: 20, revision: 1,
    warehouse: "2", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "opening"
  });
});

function service(overrides = {}) {
  return createStoresStockMovementService(api, db, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true, ...overrides
  });
}
test("manual stock out updates the canonical balance and appends an immutable movement", async () => {
  const result = await service().postMovement({
    movementId: "manual-out-1", materialId: "fabric-a", rollId: "roll-1",
    type: "out", quantity: 3.5
  });
  assert.equal(result.available, 16.5);
  assert.equal(result.revision, 2);
  const [balance, movement] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "manual-out-1"))
  ]);
  assert.equal(balance.data().available, 16.5);
  assert.equal(balance.data().warehouse, "2");
  assert.equal(movement.data().previousAvailable, 20);
  assert.equal(movement.data().nextAvailable, 16.5);
  assert.equal(movement.data().reason, "manual-stock-out");
});
test("duplicate movement IDs cannot deduct stock twice", async () => {
  const svc = service();
  const args = { movementId: "manual-out-duplicate", materialId: "fabric-a", rollId: "roll-1", type: "out", quantity: 2 };
  await svc.postMovement(args);
  await assert.rejects(svc.postMovement(args), { code: "stock_movement_already_exists" });
  const balance = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1"));
  assert.equal(balance.data().available, 18);
  assert.equal(balance.data().revision, 2);
});
test("insufficient stock leaves both balance and movement untouched", async () => {
  await assert.rejects(service().postMovement({
    movementId: "manual-out-too-much", materialId: "fabric-a", rollId: "roll-1",
    type: "out", quantity: 200
  }), { code: "insufficient_roll_stock" });
  const [balance, movement] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "manual-out-too-much"))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(movement.exists(), false);
});
test("manual stock-in requires an explicit unit cost and leaves stock unchanged when omitted", async () => {
  await assert.rejects(service().postMovement({
    movementId: "manual-in-no-cost", materialId: "fabric-a", rollId: "roll-1",
    type: "in", quantity: 2
  }), { code: "manual_stock_in_requires_unit_cost" });
  const [balance, movement] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "manual-in-no-cost"))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(movement.exists(), false);
});

test("manual inbound on an unknown roll is refused; use the fresh stocktake flow", async () => {
  await assert.rejects(service().postMovement({
    movementId: "manual-in-new-roll", materialId: "fabric-a", rollId: "new-roll",
    type: "in", quantity: 7
  }), { code: "roll_balance_not_found_use_opening_stocktake" });
});
test("manual inbound movement increases an existing roll without changing its warehouse", async () => {
  const result = await service().postMovement({
    movementId: "manual-in-1", materialId: "fabric-a", rollId: "roll-1",
    type: "in", quantity: 4, unitCost: 1.5
  });
  assert.equal(result.available, 24);
  const [balance, movement] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "manual-in-1"))
  ]);
  assert.equal(balance.data().warehouse, "2");
  assert.equal(movement.data().type, "in");
  assert.equal(movement.data().reason, "manual-stock-in");
  const cost = await getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"));
  assert.equal(cost.data().quantity, 24);
  assert.equal(cost.data().remainingCostValue, 46);
  assert.equal(cost.data().averageUnitCost, 1.9167);
});

test("positive and negative manual adjustments update the balance with signed quantities", async () => {
  const svc = service();
  const added = await svc.postMovement({
    movementId: "manual-adjust-plus", materialId: "fabric-a", rollId: "roll-1",
    type: "adj", quantity: 2.5, unitCost: 3
  });
  assert.equal(added.available, 22.5);
  const removed = await svc.postMovement({
    movementId: "manual-adjust-minus", materialId: "fabric-a", rollId: "roll-1",
    type: "adj", quantity: -4
  });
  assert.equal(removed.available, 18.5);
  const movement = await getDoc(doc(db, "stores", STORE, "stockMovements", "manual-adjust-minus"));
  const cost = await getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"));
  assert.equal(movement.data().type, "adj");
  assert.equal(movement.data().quantity, -4);
  assert.equal(movement.data().reason, "manual-stock-adjustment");
  assert.equal(movement.data().previousAvailable, 22.5);
  assert.equal(movement.data().nextAvailable, 18.5);
  assert.equal(cost.data().quantity, 18.5);
  assert.equal(cost.data().remainingCostValue, 39.0556);
  assert.equal(cost.data().averageUnitCost, 2.1111);
});
test("negative adjustment cannot make a roll balance negative", async () => {
  await assert.rejects(service().postMovement({
    movementId: "manual-adjust-underflow", materialId: "fabric-a", rollId: "roll-1",
    type: "adj", quantity: -25
  }), { code: "insufficient_roll_stock" });
  const [balance, movement] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "manual-adjust-underflow"))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(movement.exists(), false);
});

test("concurrent withdrawals cannot oversell the same roll", async () => {
  const svc = service();
  const results = await Promise.allSettled([
    svc.postMovement({ movementId: "concurrent-out-a", materialId: "fabric-a", rollId: "roll-concurrent", type: "out", quantity: 12 }),
    svc.postMovement({ movementId: "concurrent-out-b", materialId: "fabric-a", rollId: "roll-concurrent", type: "out", quantity: 12 })
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const balance = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-concurrent"));
  assert.equal(balance.data().available, 8);
  assert.equal(balance.data().revision, 2);
});
test("employee or unverified manager sessions cannot construct the command", () => {
  assert.throws(() => service({ role: "employee" }), { code: "verified_active_store_manager_required" });
  assert.throws(() => service({ emailVerified: false }), { code: "verified_active_store_manager_required" });
});


test("a fully depleted roll retains a zero-valued private cost balance", async () => {
  await service().postMovement({
    movementId: "manual-out-full", materialId: "fabric-a", rollId: "roll-1",
    type: "out", quantity: 20
  });
  const [balance, cost] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"))
  ]);
  assert.equal(balance.data().available, 0);
  assert.equal(cost.data().quantity, 0);
  assert.equal(cost.data().remainingCostValue, 0);
  assert.equal(cost.data().averageUnitCost, 0);
});
