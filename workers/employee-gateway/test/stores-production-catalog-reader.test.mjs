import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresCatalogReader } from "../src/stores-production-catalog-reader.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test",
  emailVerified: true, role: "manager", storeId: "store-1"
};
const base = "stores/store-1";
const paths = {
  groups: base + "/materialGroups",
  materials: base + "/materials",
  inventory: base + "/inventory",
  movements: base + "/movements",
  rolls: base + "/inventory/m1/rolls"
};
const snap = (id, data) => ({ id, data: () => data });

function makeApi(overrides = {}) {
  const collections = new Map([
    [paths.groups, [
      snap("g1", { groupId: "g1", name: "بالمن", active: true }),
      snap("g2", { groupId: "g2", name: "قديم", active: false })
    ]],
    [paths.materials, [
      snap("m1", { materialId: "m1", groupId: "g1", name: "بالمن رقم ١", number: "1", wholesalePrice: 3, retailPrice: 4, unit: "m", active: true })
    ]],
    [paths.inventory, [snap("m1", { id: "m1", gid: "g1", name: "بالمن رقم ١", num: "1" })]],
    [paths.movements, []],
    [paths.rolls, [
      snap("r1", { id: "r1", name: "لفة ١", open: 15, available: 15, revision: 1, lastMovementId: "", warehouse: "2" })
    ]]
  ]);
  return {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: overrides[path] ?? collections.get(path) ?? [] })
  };
}

test("joins canonical group/material metadata with nested inventory and per-roll balances", async () => {
  const api = makeApi();
  const catalog = await createProductionStoresCatalogReader(api, {}, session).listCatalog();
  assert.equal(catalog.groups.length, 1);
  assert.equal(catalog.groups[0].name, "بالمن");
  assert.equal(catalog.materials.length, 1);
  const material = catalog.materials[0];
  assert.equal(material.groupName, "بالمن");
  assert.equal(material.wholesalePrice, 3);
  assert.equal(material.retailPrice, 4);
  assert.equal(material.available, 15);
  assert.equal(material.rolls[0].warehouse, "2");
  assert.deepEqual(catalog.rollBalances.map(x => [x.materialId, x.rollId, x.available]), [["m1", "r1", 15]]);
});

test("rejects orphaned materials, invalid prices and mismatched document IDs", async () => {
  const cases = [
    { groups: [snap("g1", { groupId: "g1", name: "بالمن", active: true })],
      materials: [snap("m1", { materialId: "m1", groupId: "missing", name: "مادة", wholesalePrice: 1, retailPrice: 2, unit: "m", active: true })] },
    { groups: [snap("g1", { groupId: "g1", name: "بالمن", active: true })],
      materials: [snap("m1", { materialId: "m1", groupId: "g1", name: "مادة", wholesalePrice: 0, retailPrice: 2, unit: "m", active: true })] },
    { groups: [snap("g1", { groupId: "wrong", name: "بالمن", active: true })], materials: [] }
  ];
  for (const item of cases) {
    const api = makeApi({
      [paths.groups]: item.groups,
      [paths.materials]: item.materials
    });
    await assert.rejects(createProductionStoresCatalogReader(api, {}, session).listCatalog());
  }
});

test("requires a verified manager session", () => {
  assert.throws(
    () => createProductionStoresCatalogReader(makeApi(), {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" }
  );
});
