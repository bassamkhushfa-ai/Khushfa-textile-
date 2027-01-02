import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import * as firestore from "firebase/firestore";
import { createProductionSaleStateService } from "../workers/employee-gateway/src/stores-production-sale-state-firestore.mjs";

const PROJECT_ID = "demo-khushfa-sale-state";
const STORE = "sale-state-store";
let env, managerDb, employeeDb;
const session = {
  uid: "manager-1", storeId: STORE, role: "manager",
  email: "manager@example.test", emailVerified: true
};
const salePath = ["stores", STORE, "sales", "sale-1"];
const rollPath = ["stores", STORE, "inventory", "fabric-1", "rolls", "roll-1"];
const financePath = ["stores", STORE, "privateFinanceSales", "sale-1"];
const costPath = ["stores", STORE, "privateFinanceInventory", "fabric-1"];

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
    await setDoc(doc(db, ...salePath), {
      id: "sale-1", no: "INV-1", ts: 456, void: false
    });
    await setDoc(doc(db, ...financePath), {
      saleId: "sale-1", revenue: 20, costOfGoods: 10, grossProfit: 10,
      rollCostBreakdown: {
        "fabric-1|roll-1": {
          materialId: "fabric-1", rollId: "roll-1",
          quantity: 5, deductedCostValue: 10, unitCostAtDeduction: 2
        }
      }
    });
    await setDoc(doc(db, ...rollPath), {
      id: "roll-1", name: "لفة 1", open: 12, warehouse: "1",
      available: 7, revision: 2, lastMovementId: "sale_sale-1_0"
    });
    await setDoc(doc(db, ...costPath), {
      materialId: "fabric-1", rolls: {
        "roll-1": { quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 2 }
      }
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

test("manager can void and restore sale only with matching atomic movement and operation audit", async () => {
  const service = createProductionSaleStateService(firestore, managerDb, session);
  await assertSucceeds(service.voidSale({
    saleId: "sale-1", operationId: "void-op-1", timestamp: 456, date: "2026-12-31"
  }));
  let sale = await getDoc(doc(managerDb, ...salePath));
  let roll = await getDoc(doc(managerDb, ...rollPath));
  assert.equal(sale.data().void, true);
  assert.equal(sale.data().stateOperationId, "void-op-1");
  assert.equal(roll.data().available, 12);
  assert.equal((await getDoc(doc(managerDb, "stores", STORE, "saleStateOperations", "void-op-1"))).exists(), true);

  await assertSucceeds(service.restoreSale({
    saleId: "sale-1", operationId: "restore-op-1", timestamp: 789, date: "2026-12-31"
  }));
  sale = await getDoc(doc(managerDb, ...salePath));
  roll = await getDoc(doc(managerDb, ...rollPath));
  assert.equal(sale.data().void, false);
  assert.equal(sale.data().stateOperationId, "restore-op-1");
  assert.equal(roll.data().available, 7);
});

test("manager cannot toggle invoice state without matching operation and movements", async () => {
  await assertFails(updateDoc(doc(managerDb, ...salePath), { void: true }));
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "saleStateOperations", "forged"), {
    id: "forged", saleId: "sale-1", action: "void", actorUid: "manager-1",
    ts: 500, d: "2026-12-31", movementIds: ["missing-movement"]
  }));
});

test("employee cannot read private cost or perform sale state changes", async () => {
  await assertFails(getDoc(doc(employeeDb, ...costPath)));
  assert.throws(() => createProductionSaleStateService(firestore, employeeDb, {
    ...session, uid: "employee-1", email: "employee@example.test", role: "employee"
  }), { code: "verified_active_store_manager_required" });
});

test("sale-state movement cannot be created without its linked operation", async () => {
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "movements", "orphan-state-movement"), {
    id: "orphan-state-movement", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 5, ts: 456, d: "2026-12-31",
    saleId: "sale-1", operationId: "missing-operation", reason: "sale-void"
  }));
});
