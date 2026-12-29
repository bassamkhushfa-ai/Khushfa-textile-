import test from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { readFileSync } from "node:fs";
import { createStoresOpeningStocktake, planOpeningStocktake } from "../src/stores-opening-stocktake.mjs";

const PROJECT_ID = "demo-khushfa-stores-opening-stocktake";
const STORE = "store-opening-test";
let env;
let db;
let adminDb;
let api;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL("../../../../security/firestore.stores-measurements.rules", import.meta.url), "utf8") }
  });
  await env.withSecurityRulesDisabled(async context => {
    adminDb = context.firestore();
    for (const materialId of ["fabric-a", "fabric-b", "fabric-c", "fabric-existing", "fabric-new"]) {
      await setDoc(doc(adminDb, "stores", STORE, "materials", materialId), { materialId, groupId: "test-group", name: materialId, active: true });
    }
    await setDoc(doc(adminDb, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
  });
  db = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  api = await import("firebase/firestore");
});

test.after(async () => { if (env) await env.cleanup(); });

function service(overrides = {}) {
  return createStoresOpeningStocktake(api, db, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true, ...overrides
  });
}

test("plans fresh stocktake without accepting empty, duplicate, or invalid quantities", () => {
  const plan = planOpeningStocktake({
    stocktakeId: "count-001",
    lines: [
      { materialId: "fabric-a", rollId: "roll-1", quantity: "12.5", unitCost: "2.35", warehouse: "1" },
      { materialId: "fabric-a", rollId: "roll-2", quantity: "7", unitCost: "0", warehouse: "3" }
    ]
  });
  assert.equal(plan.lines.length, 2);
  assert.equal(plan.lines[0].quantity, 12.5);
  assert.equal(plan.lines[0].unitCost, 2.35);
  assert.equal(plan.lines[1].unitCost, 0);
  assert.throws(() => planOpeningStocktake({ stocktakeId: "empty", lines: [] }),
    error => error.code === "invalid_opening_stocktake_lines");
  assert.throws(() => planOpeningStocktake({ stocktakeId: "bad-cost", lines: [
    { materialId: "m", rollId: "r", quantity: 1, unitCost: -0.01 }
  ] }), error => error.code === "invalid_opening_unit_cost");
  assert.throws(() => planOpeningStocktake({ stocktakeId: "missing-cost", lines: [
    { materialId: "m", rollId: "r", quantity: 1 }
  ] }), error => error.code === "invalid_opening_unit_cost");
  assert.throws(() => planOpeningStocktake({ stocktakeId: "bad-q", lines: [
    { materialId: "m", rollId: "r", quantity: 0 }
  ] }), error => error.code === "invalid_opening_stock_quantity");
  assert.equal(planOpeningStocktake({ stocktakeId: "max-batch", lines: Array.from({ length: 8 }, (_, i) => ({ materialId: "m", rollId: "ok" + i, quantity: 1, unitCost: 1 })) }).lines.length, 8);
  assert.throws(() => planOpeningStocktake({ stocktakeId: "too-many", lines: Array.from({ length: 9 }, (_, i) => ({ materialId: "m", rollId: "r" + i, quantity: 1, unitCost: 1 })) }),
    error => error.code === "invalid_opening_stocktake_lines");
  assert.throws(() => planOpeningStocktake({ stocktakeId: "dupe", lines: [
    { materialId: "m", rollId: "r", quantity: 1, unitCost: 1 },
    { materialId: "m", rollId: "r", quantity: 2, unitCost: 1 }
  ] }), error => error.code === "duplicate_opening_roll");
});

test("one opening transaction creates all fresh balances and immutable inbound movements", async () => {
  const result = await service().createOpeningStocktake({
    stocktakeId: "count-multi",
    lines: [
      { materialId: "fabric-a", rollId: "roll-1", quantity: 12.5, unitCost: 2.35, warehouse: "1" },
      { materialId: "fabric-b", rollId: "roll-2", quantity: 8, unitCost: 1.8, warehouse: "2" }
    ]
  });
  assert.equal(result.rollCount, 2);
  const [stocktake, balance, movement, cost] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "openingStocktakes", "count-multi")),
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1")),
    getDoc(doc(db, "stores", STORE, "stockMovements", "opening_count-multi_0")),
    getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"))
  ]);
  assert.equal(stocktake.data().status, "posted");
  assert.equal(stocktake.data().movementIds.length, 2);
  assert.equal(stocktake.data().linesByMovementId["opening_count-multi_0"].unitCost, 2.35);
  assert.equal(stocktake.data().linesByMovementId["opening_count-multi_1"].unitCost, 1.8);
  assert.equal(balance.data().available, 12.5);
  assert.equal(balance.data().revision, 1);
  assert.equal(balance.data().warehouse, "1");
  assert.equal(movement.data().type, "in");
  assert.equal(movement.data().reason, "opening-stocktake");
  assert.equal(movement.data().previousAvailable, 0);
  assert.equal(movement.data().nextAvailable, 12.5);
  assert.equal(cost.data().quantity, 12.5);
  assert.equal(cost.data().remainingCostValue, 29.375);
  assert.equal(cost.data().averageUnitCost, 2.35);
  assert.equal(cost.data().revision, 1);
});

test("stocktake id is idempotent and cannot be posted twice", async () => {
  const svc = service();
  const args = { stocktakeId: "count-once", lines: [
    { materialId: "fabric-c", rollId: "roll-1", quantity: 4, unitCost: 3.1 }
  ] };
  await svc.createOpeningStocktake(args);
  await assert.rejects(svc.createOpeningStocktake(args),
    error => error.code === "opening_stocktake_already_exists");
  const balance = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-c|roll-1"));
  assert.equal(balance.data().available, 4);
  assert.equal(balance.data().revision, 1);
});

test("a pre-existing roll prevents every write in a multi-roll stocktake", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "rollBalances", "fabric-existing|roll-1"), {
      materialId: "fabric-existing", rollId: "roll-1", available: 2, revision: 1
    });
  });
  await assert.rejects(service().createOpeningStocktake({
    stocktakeId: "count-atomic-reject",
    lines: [
      { materialId: "fabric-new", rollId: "roll-1", quantity: 9, unitCost: 1 },
      { materialId: "fabric-existing", rollId: "roll-1", quantity: 3, unitCost: 1 }
    ]
  }), error => error.code === "opening_roll_balance_already_exists");
  const [newBalance, stocktake] = await Promise.all([
    getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-new|roll-1")),
    getDoc(doc(db, "stores", STORE, "openingStocktakes", "count-atomic-reject"))
  ]);
  assert.equal(newBalance.exists(), false);
  assert.equal(stocktake.exists(), false);
});

test("employee or unverified sessions cannot construct the manager command", () => {
  assert.throws(() => service({ role: "employee" }),
    error => error.code === "verified_active_store_manager_required");
  assert.throws(() => service({ emailVerified: false }),
    error => error.code === "verified_active_store_manager_required");
});
