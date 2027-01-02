import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresInventoryCatalogReader } from "../src/stores-production-inventory-catalog-reader.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test",
  emailVerified: true, role: "manager", storeId: "store-1"
};
const inventoryPath = "stores/store-1/inventory";
const rollsPath = materialId => inventoryPath + "/" + materialId + "/rolls";
const movementsPath = "stores/store-1/movements";

function harness() {
  const calls = [];
  const collections = new Map([
    [inventoryPath, [
      { id: "m2", data: () => ({ id: "m2", gid: "g2", name: "بالمن", num: "2", ws: "4.5", rt: "5.5" }) },
      { id: "m1", data: () => ({ id: "m1", gid: "g1", name: "بالمن", num: "1", ws: "4", rt: "5", external: false }) }
    ]],
    [rollsPath("m1"), [
      { id: "r2", data: () => ({ id: "r2", name: "رول 2", open: 8, warehouse: "2" }) },
      { id: "r1", data: () => ({ id: "r1", name: "رول 1", open: 10, warehouse: "1" }) }
    ]],
    [rollsPath("m2"), []],
    [movementsPath, [
      { id: "move-1", data: () => ({ id: "move-1", mid: "m1", rid: "r2", t: "out", q: 2 }) }
    ]]
  ]);
  const api = {
    collection: (_db, ...parts) => {
      const path = parts.join("/");
      calls.push(path);
      return path;
    },
    getDocs: async path => ({ docs: collections.get(path) || [] })
  };
  return { api, calls };
}

test("maps deployed inventory fields to manager catalog without reading candidate metadata paths", async () => {
  const h = harness();
  const catalog = await createProductionStoresInventoryCatalogReader(h.api, {}, session).listCatalog();

  assert.deepEqual(catalog.groups.map(group => group.id), ["g1", "g2"]);
  assert.equal(catalog.groups[0].name, "g1");
  assert.equal(catalog.groups[0].nameSource, "stored-group-id");
  assert.equal(catalog.materials[0].materialId, "m1");
  assert.equal(catalog.materials[0].groupId, "g1");
  assert.equal(catalog.materials[0].wholesalePrice, 4);
  assert.equal(catalog.materials[0].retailPrice, 5);
  assert.equal(catalog.materials[0].available, 16);
  assert.equal(catalog.materials[0].rollCount, 2);
  assert.deepEqual(catalog.rollBalances.map(row => row.warehouse), ["1", "2"]);
  assert.equal(catalog.source, "deployed-inventory-schema");
  assert.ok(catalog.limitations.includes("group-display-names-unavailable"));
  assert.ok(h.calls.every(path => !path.endsWith("/materials") && !path.endsWith("/materialGroups")));
});

test("keeps unavailable prices empty instead of inventing or treating invalid values as zero", async () => {
  const h = harness();
  const original = h.api.getDocs;
  h.api.getDocs = async path => {
    if (path === inventoryPath) return { docs: [
      { id: "m1", data: () => ({ id: "m1", gid: "g1", name: "مادة", ws: "", rt: "not-a-price" }) }
    ] };
    return original(path);
  };
  const catalog = await createProductionStoresInventoryCatalogReader(h.api, {}, session).listCatalog();
  assert.equal(catalog.materials[0].wholesalePrice, null);
  assert.equal(catalog.materials[0].retailPrice, null);
});

test("rejects inventory material without a group identifier", async () => {
  const h = harness();
  h.api.getDocs = async path => path === inventoryPath
    ? { docs: [{ id: "m1", data: () => ({ id: "m1", name: "مادة" }) }] }
    : { docs: [] };
  await assert.rejects(
    createProductionStoresInventoryCatalogReader(h.api, {}, session).listCatalog(),
    { code: "production_inventory_group_id_missing" }
  );
});

test("requires a verified manager session", () => {
  const h = harness();
  assert.throws(
    () => createProductionStoresInventoryCatalogReader(h.api, {}, { ...session, emailVerified: false }),
    { code: "verified_active_store_manager_required" }
  );
});
