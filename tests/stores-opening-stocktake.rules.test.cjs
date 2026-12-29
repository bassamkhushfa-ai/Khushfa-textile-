"use strict";
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const firestoreApi = require("firebase/firestore");
const { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } = firestoreApi;

const PROJECT_ID = "demo-khushfa-stores-opening-stocktake";
const STORE = "stocktake-rules-store";
let env;
let managerDb;
let employeeDb;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, "..", "security", "firestore.stores-measurements.rules"), "utf8")
    }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "stores", STORE, "materials", "mat-a"), { materialId: "mat-a", groupId: "group-a", name: "بالمن 1", active: true });
    await setDoc(doc(db, "stores", STORE, "materials", "mat-b"), { materialId: "mat-b", groupId: "group-b", name: "بالمن 2", active: true });
    await setDoc(doc(db, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(db, "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
    await setDoc(doc(db, "stores", STORE, "employeeCatalogMeta", "current"), {
      activeGeneration: 1, activeGenerationId: "1", rowCount: 1,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
    await setDoc(doc(db, "stores", STORE, "employeeCatalogGenerations", "1", "rolls", "mat-a__roll-1"), {
      catalogId: "mat-a__roll-1", materialId: "mat-a", materialName: "بالمن 1",
      groupName: "بالمن", materialNumber: "1", rollId: "roll-1", rollLabel: "رول 1",
      availableQuantity: 11, unit: "m", warehouseNumber: 1,
      wholesalePrice: 8, retailPrice: 10, active: true, updatedAt: new Date()
    });
    await setDoc(doc(db, "stores", STORE, "members", "inactive-manager"), {
      uid: "inactive-manager", email: "inactive@example.test", role: "manager", active: false
    });
  });
  managerDb = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
});

test.after(async () => { if (env) await env.cleanup(); });

test("verified active manager posts opening stocktake as one transaction", async () => {
  const api = firestoreApi;
  const { createStoresOpeningStocktake } = await import("../workers/employee-gateway/src/stores-opening-stocktake.mjs");
  const service = createStoresOpeningStocktake(api, managerDb, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });
  const result = await service.createOpeningStocktake({
    stocktakeId: "rules-count-1",
    lines: [
      { materialId: "mat-a", rollId: "roll-1", quantity: 11, unitCost: 2.5, warehouse: "1" },
      { materialId: "mat-b", rollId: "roll-2", quantity: 6.5, unitCost: 3.25, warehouse: "3" }
    ]
  });
  assert.equal(result.rollCount, 2);
  const balance = await getDoc(doc(managerDb, "stores", STORE, "rollBalances", "mat-a|roll-1"));
  const movement = await getDoc(doc(managerDb, "stores", STORE, "stockMovements", "opening_rules-count-1_0"));
  const stocktake = await getDoc(doc(managerDb, "stores", STORE, "openingStocktakes", "rules-count-1"));
  assert.equal(balance.data().available, 11);
  assert.equal(movement.data().reason, "opening-stocktake");
  assert.equal(stocktake.data().status, "posted");
});

test("employee, inactive manager, stranger, and unverified owner cannot create stocktake ledger writes", async () => {
  const api = firestoreApi;
  const { createStoresOpeningStocktake } = await import("../workers/employee-gateway/src/stores-opening-stocktake.mjs");
  const employeeService = createStoresOpeningStocktake(api, employeeDb, {
    uid: "employee-1", storeId: STORE, role: "manager",
    email: "employee@example.test", emailVerified: true
  });
  await assert.rejects(employeeService.createOpeningStocktake({
    stocktakeId: "employee-command", lines: [{ materialId: "m", rollId: "r", quantity: 2 }]
  }));
  const inactive = env.authenticatedContext("inactive-manager", {
    email: "inactive@example.test", email_verified: true
  }).firestore();
  const stranger = env.authenticatedContext("stranger", {
    email: "stranger@example.test", email_verified: true
  }).firestore();
  const unverified = env.authenticatedContext("unverified", {
    email: "unverified@example.test", email_verified: false
  }).firestore();
  const payload = {
    stocktakeId: "forbidden", actorUid: "stranger",
    movementIds: ["opening_forbidden_0"],
    linesByMovementId: { "opening_forbidden_0": { materialId: "m", rollId: "r", quantity: 2, warehouse: null } },
    status: "posted", createdAt: new Date()
  };
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "openingStocktakes", "employee-direct"), {
    ...payload, stocktakeId: "employee-direct", actorUid: "employee-1"
  }));
  await assertFails(setDoc(doc(inactive, "stores", STORE, "openingStocktakes", "inactive"), {
    ...payload, stocktakeId: "inactive", actorUid: "inactive-manager"
  }));
  await assertFails(setDoc(doc(stranger, "stores", STORE, "openingStocktakes", "stranger"), payload));
  await assertFails(setDoc(doc(unverified, "stores/unverified/openingStocktakes/blocked"), {
    ...payload, stocktakeId: "blocked", actorUid: "unverified"
  }));
});

test("opening movement cannot be created alone, updated, or deleted", async () => {
  const ref = doc(managerDb, "stores", STORE, "stockMovements", "forged-movement");
  await assertFails(setDoc(ref, {
    movementId: "forged-movement", operationId: "missing-stocktake",
    balanceDocumentId: "m|r", materialId: "m", rollId: "r",
    type: "in", quantity: 3, previousAvailable: 0, nextAvailable: 3,
    revision: 1, reason: "opening-stocktake", actorUid: "manager-1",
    createdAt: serverTimestamp()
  }));
  const balance = doc(managerDb, "stores", STORE, "rollBalances", "mat-a|roll-1");
  await assertFails(updateDoc(balance, { available: 999 }));
  await assertFails(deleteDoc(balance));
  const stocktake = doc(managerDb, "stores", STORE, "openingStocktakes", "rules-count-1");
  await assertFails(updateDoc(stocktake, { status: "rewritten" }));
  await assertFails(deleteDoc(stocktake));
});

test("member email must match verified auth email", async () => {
  const mismatched = env.authenticatedContext("manager-1", {
    email: "attacker@example.test", email_verified: true
  }).firestore();
  await assertFails(getDoc(doc(mismatched, "stores", STORE, "openingStocktakes", "rules-count-1")));
});

test("employee reads only the active stores catalog generation and cannot publish it", async () => {
  const meta = await getDoc(doc(employeeDb, "stores", STORE, "employeeCatalogMeta", "current"));
  assert.equal(meta.data().activeGenerationId, "1");
  const row = await getDoc(doc(employeeDb, "stores", STORE, "employeeCatalogGenerations", "1", "rolls", "mat-a__roll-1"));
  assert.equal(row.data().materialName, "بالمن 1");
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "employeeCatalogMeta", "current"), {
    activeGeneration: 2, activeGenerationId: "2", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "employee-1"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "employeeCatalogGenerations", "2", "rolls", "forged__roll"), {
    catalogId: "forged__roll", materialId: "forged", materialName: "مادة مزيفة",
    groupName: "مجموعة", materialNumber: "", rollId: "roll", rollLabel: "رول",
    availableQuantity: 10, unit: "m", warehouseNumber: 1,
    wholesalePrice: 1, retailPrice: 2, active: true, updatedAt: serverTimestamp()
  }));
});

test("manager publishes a validated catalog row and generation pointer atomically", async () => {
  const row = {
    catalogId: "mat-b__roll-2", materialId: "mat-b", materialName: "قماش جديد",
    groupName: "مجموعة جديدة", materialNumber: "2", rollId: "roll-2", rollLabel: "رول 2",
    availableQuantity: 7.5, unit: "m", warehouseNumber: 2,
    wholesalePrice: 9, retailPrice: 12, active: true, updatedAt: serverTimestamp()
  };
  await firestoreApi.runTransaction(managerDb, async transaction => {
    transaction.set(doc(managerDb, "stores", STORE, "employeeCatalogGenerations", "2", "rolls", row.catalogId), row);
    transaction.set(doc(managerDb, "stores", STORE, "employeeCatalogMeta", "current"), {
      activeGeneration: 2, activeGenerationId: "2", rowCount: 1,
      updatedAt: serverTimestamp(), updatedBy: "manager-1"
    });
  });
  const employeeRow = await getDoc(doc(employeeDb, "stores", STORE, "employeeCatalogGenerations", "2", "rolls", row.catalogId));
  assert.equal(employeeRow.data().availableQuantity, 7.5);
});

test("employee catalog reads require a verified active membership with matching email", async () => {
  const mismatch = env.authenticatedContext("employee-1", {
    email: "wrong@example.test", email_verified: true
  }).firestore();
  const unverified = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: false
  }).firestore();
  await assertFails(getDoc(doc(mismatch, "stores", STORE, "employeeCatalogMeta", "current")));
  await assertFails(getDoc(doc(unverified, "stores", STORE, "employeeCatalogMeta", "current")));
});

test("manager creates distinct group and material cards; employee cannot read or create them", async () => {
  const { createStoresCatalogService } = await import("../workers/employee-gateway/src/stores-catalog.mjs");
  const service = createStoresCatalogService(firestoreApi, managerDb, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });
  await service.createGroup({ groupId: "group-catalog-test", name: "بالمن" });
  await service.createMaterial({
    materialId: "material-catalog-test", groupId: "group-catalog-test",
    name: "بالمن رقم ١", number: "1", wholesalePrice: 4, retailPrice: 5
  });
  const group = await getDoc(doc(managerDb, "stores", STORE, "materialGroups", "group-catalog-test"));
  const material = await getDoc(doc(managerDb, "stores", STORE, "materials", "material-catalog-test"));
  assert.equal(group.data().name, "بالمن");
  assert.equal(material.data().groupId, "group-catalog-test");
  assert.equal(material.data().unit, "m");
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "materialGroups", "group-catalog-test")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "materials", "material-catalog-test")));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "materialGroups", "employee-forged"), {
    groupId: "employee-forged", name: "مزيفة", active: true,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: "employee-1"
  }));
});

test("material cannot reference a missing or inactive group", async () => {
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "materials", "orphan-material"), {
    materialId: "orphan-material", groupId: "missing-group", name: "مادة يتيمة", number: "",
    wholesalePrice: 2, retailPrice: 3, unit: "m", active: true,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: "manager-1"
  }));
});

test("manager publishes fresh stores roll balances to the active employee catalog without finance fields", async () => {
  const { createStoresCatalogService } = await import("../workers/employee-gateway/src/stores-catalog.mjs");
  const { createStoresOpeningStocktake } = await import("../workers/employee-gateway/src/stores-opening-stocktake.mjs");
  const session = {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  };
  const catalog = createStoresCatalogService(firestoreApi, managerDb, session);
  await catalog.createGroup({ groupId: "publish-group", name: "مجموعة النشر" });
  await catalog.createMaterial({
    materialId: "publish-material", groupId: "publish-group", name: "مادة النشر",
    number: "7", wholesalePrice: 3, retailPrice: 4
  });
  const stocktake = createStoresOpeningStocktake(firestoreApi, managerDb, session);
  await stocktake.createOpeningStocktake({
    stocktakeId: "publish-stocktake",
    lines: [{ materialId: "publish-material", rollId: "roll-7", quantity: 13, unitCost: 4.125, warehouse: "2" }]
  });
  const result = await catalog.publishEmployeeCatalog();
  assert.equal(result.rowCount, 1);
  const meta = await getDoc(doc(employeeDb, "stores", STORE, "employeeCatalogMeta", "current"));
  const row = await getDoc(doc(employeeDb, "stores", STORE, "employeeCatalogGenerations", String(result.generation), "rolls", "publish-material__roll-7"));
  assert.equal(meta.data().activeGenerationId, String(result.generation));
  assert.equal(row.data().availableQuantity, 13);
  assert.equal(row.data().warehouseNumber, 2);
  assert.equal(row.data().retailPrice, 4);
  assert.equal(Object.hasOwn(row.data(), "purchasePrice"), false);
  assert.equal(Object.hasOwn(row.data(), "wholesaleCost"), false);
});


test("verified manager posts a purchase that creates and replenishes rolls atomically", async () => {
  const { createStoresStockPurchaseService } = await import("../workers/employee-gateway/src/stores-stock-purchase.mjs");
  await env.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "stores", STORE, "materials", "purchase-new"), {
      materialId: "purchase-new", active: true
    });
    await setDoc(doc(admin, "stores", STORE, "materials", "purchase-existing"), {
      materialId: "purchase-existing", active: true
    });
    await setDoc(doc(admin, "stores", STORE, "privateFinanceInventory", "purchase-existing|roll-1"), {
      materialId: "purchase-existing", rollId: "roll-1", quantity: 5,
      remainingCostValue: 10, averageUnitCost: 2, revision: 1,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
    await setDoc(doc(admin, "stores", STORE, "rollBalances", "purchase-existing|roll-1"), {
      materialId: "purchase-existing", rollId: "roll-1", available: 5, revision: 2,
      warehouse: "2", updatedAt: new Date(), updatedBy: "manager-1", lastMovementId: "seed-existing"
    });
  });
  const service = createStoresStockPurchaseService(firestoreApi, managerDb, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });
  const result = await service.postPurchase({
    purchaseId: "rules-purchase-001",
    lines: [
      { materialId: "purchase-new", rollId: "new-roll", quantity: 12, unitCost: 2.5, warehouse: "1" },
      { materialId: "purchase-existing", rollId: "roll-1", quantity: 3, unitCost: 1.75, warehouse: "2" }
    ]
  });
  assert.equal(result.createdRollCount, 1);
  assert.equal(result.replenishedRollCount, 1);
  const [newBalance, existingBalance, movement, purchase] = await Promise.all([
    getDoc(doc(managerDb, "stores", STORE, "rollBalances", "purchase-new|new-roll")),
    getDoc(doc(managerDb, "stores", STORE, "rollBalances", "purchase-existing|roll-1")),
    getDoc(doc(managerDb, "stores", STORE, "stockMovements", "purchase_rules-purchase-001_0")),
    getDoc(doc(managerDb, "stores", STORE, "stockPurchases", "rules-purchase-001"))
  ]);
  assert.equal(newBalance.data().available, 12);
  assert.equal(newBalance.data().revision, 1);
  assert.equal(existingBalance.data().available, 8);
  assert.equal(existingBalance.data().revision, 3);
  assert.equal(movement.data().reason, "purchase-in");
  assert.equal(purchase.data().status, "posted");
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "stockPurchases", "rules-purchase-001")));
});

test("employee cannot forge a manager purchase transaction", async () => {
  const { createStoresStockPurchaseService } = await import("../workers/employee-gateway/src/stores-stock-purchase.mjs");
  const forged = createStoresStockPurchaseService(firestoreApi, employeeDb, {
    uid: "employee-1", storeId: STORE, role: "manager",
    email: "employee@example.test", emailVerified: true
  });
  await assert.rejects(forged.postPurchase({
    purchaseId: "employee-forged-purchase",
    lines: [{ materialId: "mat-a", rollId: "employee-roll", quantity: 2, unitCost: 1, warehouse: "1" }]
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "stockPurchases", "direct-forged"), {
    purchaseId: "direct-forged", actorUid: "employee-1",
    movementIds: ["purchase_direct-forged_0"],
    linesByMovementId: {
      "purchase_direct-forged_0": {
        materialId: "mat-a", rollId: "employee-roll", quantity: 2,
        unitCost: 1, warehouse: "1", balanceDocumentId: "mat-a|employee-roll",
        previousAvailable: 0, nextAvailable: 2, revision: 1
      }
    },
    status: "posted", createdAt: serverTimestamp()
  }));
});
