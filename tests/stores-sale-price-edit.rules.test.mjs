import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { createStoresSalePriceEditService } from "../workers/employee-gateway/src/stores-sale-price-edit-firestore.mjs";

const PROJECT_ID = "demo-khushfa-sale-price-edits";
const STORE = "store-price-edits";
let env;

async function seed({ linked = true } = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(db, "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
    await setDoc(doc(db, "stores", STORE, "sales", "sale-1"), {
      saleId: "sale-1", kind: "wholesale", actorUid: "manager-1",
      createdAt: new Date(), updatedAt: new Date(), customerName: "عميل",
      status: "posted", total: 40,
      lines: [
        { lineId: "1", materialId: "fabric-a", rollId: "roll-1", quantity: 5, salePrice: 4, lineTotal: 20 },
        { lineId: "2", materialId: "fabric-b", rollId: "roll-2", quantity: 4, salePrice: 5, lineTotal: 20 }
      ],
      movementIds: ["sale_sale-1_0"],
      linesByMovementId: { "sale_sale-1_0": { materialId: "fabric-a", rollId: "roll-1", quantity: 5 } },
      ...(linked ? {
        customerAccountId: "customer-1", customerAccountEntryId: "invoice_sale-1",
        paidAmount: 5, discountAmount: 2, outstandingAmount: 33
      } : {})
    });
    await setDoc(doc(db, "stores", STORE, "privateFinanceSales", "sale-1"), {
      saleId: "sale-1", actorUid: "manager-1", revenue: 40, costOfGoods: 12,
      grossProfit: 28, rollCostBreakdown: {
        "fabric-a|roll-1": { materialId: "fabric-a", rollId: "roll-1", quantity: 5, deductedCostValue: 10, unitCostAtDeduction: 2 }
      }, createdAt: new Date(), updatedAt: new Date()
    });
    if (linked) {
      await setDoc(doc(db, "stores", STORE, "customerAccounts", "customer-1"), {
        accountId: "customer-1", name: "عميل", phone: "", currency: "USD",
        openingBalance: 53, balance: 53, revision: 3, status: "active",
        createdAt: new Date(), updatedAt: new Date(), createdBy: "manager-1"
      });
    }
  });
}

test.beforeEach(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(new URL("../security/firestore.stores-measurements.rules", import.meta.url), "utf8")
    }
  });
});

test.afterEach(async () => {
  if (env) { await env.cleanup(); env = null; }
});

test("employee can edit invoice price atomically while private cost remains unreadable", async () => {
  await seed({ linked: true });
  const db = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  await assertSucceeds(getDoc(doc(db, "stores", STORE, "sales", "sale-1")));
  await assertFails(getDoc(doc(db, "stores", STORE, "privateFinanceSales", "sale-1")));
  const api = await import("firebase/firestore");
  const service = createStoresSalePriceEditService(api, db, {
    uid: "employee-1", storeId: STORE, role: "employee",
    email: "employee@example.test", emailVerified: true
  });
  const result = await assertSucceeds(service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-1", lineIndex: 0, newPrice: 6
  }));
  assert.equal(result.total, 50);
  assert.equal(result.outstandingAmount, 43);
  const sale = await getDoc(doc(db, "stores", STORE, "sales", "sale-1"));
  const account = await getDoc(doc(db, "stores", STORE, "customerAccounts", "customer-1"));
  const entry = await getDoc(doc(db, "stores", STORE, "customerAccountEntries", "price_edit-1"));
  const edit = await getDoc(doc(db, "stores", STORE, "priceEdits", "edit-1"));
  assert.equal(sale.data().total, 50);
  assert.equal(sale.data().lines[0].quantity, 5);
  assert.equal(sale.data().lines[0].rollId, "roll-1");
  assert.equal(sale.data().priceOverrides["1"].salePrice, 6);
  assert.equal(sale.data().outstandingAmount, 43);
  assert.equal(account.data().balance, 63);
  assert.equal(entry.data().amount, 10);
  assert.equal(edit.data().actorUid, "employee-1");
  await assertFails(updateDoc(doc(db, "stores", STORE, "sales", "sale-1"), { total: 999 }));
});

test("employee cannot alter invoice quantities or roll identity through a price edit", async () => {
  await seed({ linked: false });
  const db = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  await assertFails(updateDoc(doc(db, "stores", STORE, "sales", "sale-1"), {
    lines: [
      { lineId: "1", materialId: "fabric-a", rollId: "roll-1", quantity: 50, salePrice: 4, lineTotal: 200 },
      { lineId: "2", materialId: "fabric-b", rollId: "roll-2", quantity: 4, salePrice: 5, lineTotal: 20 }
    ],
    total: 220
  }));
});

test("manager can use the same price-only service", async () => {
  await seed({ linked: false });
  const db = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  const api = await import("firebase/firestore");
  const service = createStoresSalePriceEditService(api, db, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });
  const result = await assertSucceeds(service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-manager", lineIndex: 1, newPrice: 6
  }));
  assert.equal(result.total, 44);
});
