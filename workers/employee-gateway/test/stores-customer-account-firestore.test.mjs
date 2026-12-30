import test from "node:test";
import assert from "node:assert/strict";
import { createStoresCustomerAccountService } from "../src/stores-customer-account-firestore.mjs";

const STORE = "account-store";
const MANAGER = {
  uid: "manager-1", storeId: STORE, role: "manager",
  email: "manager@example.test", emailVerified: true
};
const EMPLOYEE = {
  uid: "employee-1", storeId: STORE, role: "employee",
  email: "employee@example.test", emailVerified: true
};

function harness(seed = {}) {
  const docs = new Map(Object.entries(seed));
  const writes = [];
  const api = {
    doc(_db, ...parts) { return parts.join("/"); },
    collection(_db, ...parts) { return parts.join("/"); },
    serverTimestamp() { return "SERVER_TIME"; },
    async getDocs(path) {
      const prefix = path + "/";
      return { docs: [...docs.entries()].filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
        .map(([key, value]) => ({ id: key.slice(prefix.length), data: () => structuredClone(value) })) };
    },
    async runTransaction(_db, callback) {
      const staged = new Map();
      const transaction = {
        async get(path) {
          const value = staged.has(path) ? staged.get(path) : docs.get(path);
          return { exists: () => value !== undefined, data: () => value === undefined ? undefined : structuredClone(value) };
        },
        set(path, value) {
          staged.set(path, structuredClone(value));
          writes.push({ path, value: structuredClone(value) });
        }
      };
      const result = await callback(transaction);
      for (const [path, value] of staged) docs.set(path, value);
      return result;
    }
  };
  return { api, db: {}, docs, writes };
}

test("manager creates a fresh USD account atomically without importing old balances", async () => {
  const h = harness();
  const service = createStoresCustomerAccountService(h.api, h.db, MANAGER);
  const result = await service.createAccount({
    accountId: "customer-01", name: "الزبون الأول", phone: "00963",
    openingBalance: 125.5
  });
  assert.deepEqual(result, {
    accountId: "customer-01", name: "الزبون الأول",
    openingBalance: 125.5, balance: 125.5, currency: "USD", status: "active"
  });
  const stored = h.docs.get("stores/" + STORE + "/customerAccounts/customer-01");
  assert.equal(stored.openingBalance, 125.5);
  assert.equal(stored.balance, 125.5);
  assert.equal(stored.createdBy, MANAGER.uid);
  assert.equal(h.writes.length, 1);
});

test("employee can list active credit accounts for invoice selection", async () => {
  const h = harness({
    ["stores/" + STORE + "/customerAccounts/customer-01"]: {
      accountId: "customer-01", name: "زبون ب", status: "active", balance: 12
    },
    ["stores/" + STORE + "/customerAccounts/customer-02"]: {
      accountId: "customer-02", name: "زبون أ", status: "active", balance: 0
    },
    ["stores/" + STORE + "/customerAccounts/customer-03"]: {
      accountId: "customer-03", name: "مؤرشف", status: "archived", balance: 3
    }
  });
  const service = createStoresCustomerAccountService(h.api, h.db, EMPLOYEE);
  const rows = await service.listAccounts();
  assert.deepEqual(rows.map(row => row.id), ["customer-02", "customer-01"]);
  assert.equal(h.writes.length, 0);
});

test("employees cannot create or change account opening balances", async () => {
  const h = harness();
  const service = createStoresCustomerAccountService(h.api, h.db, EMPLOYEE);
  await assert.rejects(service.createAccount({
    accountId: "customer-01", name: "زبون", openingBalance: 5
  }), error => error.code === "verified_active_store_manager_required");
  assert.equal(h.writes.length, 0);
});

test("duplicate IDs and invalid member sessions fail closed", async () => {
  const h = harness({
    ["stores/" + STORE + "/customerAccounts/customer-01"]: { accountId: "customer-01" }
  });
  const service = createStoresCustomerAccountService(h.api, h.db, MANAGER);
  await assert.rejects(service.createAccount({
    accountId: "customer-01", name: "زبون", openingBalance: 5
  }), error => error.code === "customer_account_already_exists");
  assert.throws(() => createStoresCustomerAccountService(h.api, h.db, {
    ...EMPLOYEE, emailVerified: false
  }), error => error.code === "verified_active_store_member_required");
  assert.equal(h.writes.length, 0);
});
