import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresInventoryReader } from "../src/stores-production-inventory-reader.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test",
  emailVerified: true, role: "manager", storeId: "store-1"
};
const inventoryPath = "stores/store-1/inventory";
const rollsPath = materialId => inventoryPath + "/" + materialId + "/rolls";
const movementsPath = "stores/store-1/movements";

function harness() {
  const collections = new Map([
    [inventoryPath, [
      { id: "m2", data: () => ({ id: "m2", gid: "g1", name: "بالمن رقم ٢", num: "2" }) },
      { id: "m1", data: () => ({ id: "m1", gid: "g1", name: "بالمن رقم ١", num: "1" }) }
    ]],
    [rollsPath("m1"), [
      { id: "r2", data: () => ({ id: "r2", name: "لفة ثانية", open: 8, available: 5.5, revision: 3, warehouse: "2", lastMovementId: "r2__r2" }) },
      { id: "r1", data: () => ({ id: "r1", name: "لفة أولى", open: 10, available: 10, revision: 1, warehouse: "1", lastMovementId: "" }) }
    ]],
    [rollsPath("m2"), []],
    [movementsPath, [
      { id: "r2__r2", data: () => ({ id: "r2__r2", mid: "m1", rid: "r2", t: "out", q: 2.5 }) }
    ]]
  ]);
  return {
    api: {
      collection: (_db, ...parts) => parts.join("/"),
      getDocs: async path => ({ docs: collections.get(path) || [] })
    }
  };
}

test("reads materials and nested rolls, grouping by material and summing current balances", async () => {
  const h = harness();
  const rows = await createProductionStoresInventoryReader(h.api, {}, session).listInventory();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].materialId, "m1");
  assert.equal(rows[0].groupId, "g1");
  assert.equal(rows[0].rollCount, 2);
  assert.equal(rows[0].available, 15.5);
  assert.deepEqual(rows[0].rolls.map(roll => roll.rollId), ["r1", "r2"]);
  assert.equal(rows[0].rolls[1].warehouse, "2");
  assert.equal(rows[1].rollCount, 0);
  assert.equal(rows[1].available, 0);
});

test("rejects malformed balance, revision, warehouse and document identity", async () => {
  const badCases = [
    { id: "r1", name: "لفة", open: 2, available: null, revision: 1, warehouse: "1" },
    { id: "r1", name: "لفة", open: 2, available: 2, revision: 1.5, warehouse: "1", lastMovementId: "" },
    { id: "r1", name: "لفة", open: 2, available: 2, revision: 1, warehouse: "4" },
    { id: "wrong", name: "لفة", open: 2, available: 2, revision: 1, warehouse: "1", lastMovementId: "" }
  ];
  for (const raw of badCases) {
    const api = {
      collection: (_db, ...parts) => parts.join("/"),
      getDocs: async path => ({ docs: path === inventoryPath
        ? [{ id: "m1", data: () => ({ id: "m1", name: "مادة" }) }]
        : path === movementsPath ? []
        : [{ id: "r1", data: () => raw }] })
    };
    await assert.rejects(
      createProductionStoresInventoryReader(api, {}, session).listInventory()
    );
  }
});

test("requires a verified manager session", () => {
  const h = harness();
  assert.throws(
    () => createProductionStoresInventoryReader(h.api, {}, { ...session, emailVerified: false }),
    { code: "verified_active_store_manager_required" }
  );
});

test("derives legacy-compatible current balance from opening quantity and signed movements", async () => {
  const api = {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => {
      if (path === inventoryPath) return { docs: [
        { id: "m1", data: () => ({ id: "m1", name: "مادة" }) }
      ] };
      if (path === movementsPath) return { docs: [
        { id: "in-1", data: () => ({ id: "in-1", mid: "m1", rid: "r1", t: "in", q: 4 }) },
        { id: "out-1", data: () => ({ id: "out-1", mid: "m1", rid: "r1", t: "out", q: 3 }) },
        { id: "adj-1", data: () => ({ id: "adj-1", mid: "m1", rid: "r1", t: "adj", q: -1 }) }
      ] };
      return { docs: [
        { id: "r1", data: () => ({ id: "r1", name: "لفة", open: 10, warehouse: "3" }) }
      ] };
    }
  };
  const rows = await createProductionStoresInventoryReader(api, {}, session).listInventory();
  assert.equal(rows[0].rolls[0].available, 10);
  assert.equal(rows[0].rolls[0].revision, null);
  assert.equal(rows[0].rolls[0].balanceSource, "opening-plus-movements");
});

test("rejects guarded balances that disagree with the movement ledger", async () => {
  const api = {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: path === inventoryPath
      ? [{ id: "m1", data: () => ({ id: "m1", name: "مادة" }) }]
      : path === movementsPath ? []
      : [{ id: "r1", data: () => ({ id: "r1", name: "لفة", open: 10, available: 8, revision: 2, lastMovementId: "" }) }] })
  };
  await assert.rejects(
    createProductionStoresInventoryReader(api, {}, session).listInventory(),
    { code: "store_roll_balance_history_mismatch" }
  );
});


test("requires the complete nested-roll guard tuple and a movement ID from that roll history", async () => {
  const makeApi = raw => ({
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: path === inventoryPath
      ? [{ id: "m1", data: () => ({ id: "m1", name: "مادة" }) }]
      : path === movementsPath
        ? [{ id: "out-1", data: () => ({ id: "out-1", mid: "m1", rid: "r1", t: "out", q: 2 }) }]
        : [{ id: "r1", data: () => raw }] })
  });
  const valid = { id: "r1", name: "لفة", open: 10, available: 8,
    revision: 2, lastMovementId: "out-1", warehouse: "1" };
  const rows = await createProductionStoresInventoryReader(makeApi(valid), {}, session).listInventory();
  assert.equal(rows[0].rolls[0].lastMovementId, "out-1");
  for (const invalid of [
    { ...valid, lastMovementId: undefined },
    { ...valid, revision: undefined },
    { ...valid, available: undefined },
    { ...valid, lastMovementId: "movement-from-another-roll" },
    { ...valid, lastMovementId: "" }
  ]) {
    await assert.rejects(
      createProductionStoresInventoryReader(makeApi(invalid), {}, session).listInventory()
    );
  }
});

test("accepts a complete opening guard with no movement history", async () => {
  const api = {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: path === inventoryPath
      ? [{ id: "m1", data: () => ({ id: "m1", name: "مادة" }) }]
      : path === movementsPath ? []
      : [{ id: "r1", data: () => ({ id: "r1", name: "لفة", open: 10,
          available: 10, revision: 1, lastMovementId: "", warehouse: "1" }) }] })
  };
  const rows = await createProductionStoresInventoryReader(api, {}, session).listInventory();
  assert.equal(rows[0].rolls[0].available, 10);
  assert.equal(rows[0].rolls[0].revision, 1);
  assert.equal(rows[0].rolls[0].lastMovementId, "");
});
