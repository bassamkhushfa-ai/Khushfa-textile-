import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresCatalog } from "../src/stores-production-catalog.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test",
  emailVerified: true, role: "manager", storeId: "store-1"
};
const groupPath = "stores/store-1/materialGroups/g1";
const materialPath = "stores/store-1/materials/m1";

function harness(seed = {}) {
  const data = new Map(Object.entries(seed));
  const writes = [];
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => ({
        exists: () => data.has(ref.path),
        data: () => data.get(ref.path)
      }),
      set: (ref, value) => {
        writes.push({ path: ref.path, data: value });
        data.set(ref.path, value);
      }
    })
  };
  return { api, data, writes };
}

test("creates immutable canonical groups with the exact registry schema", async () => {
  const h = harness();
  const service = createProductionStoresCatalog(h.api, {}, session);
  const result = await service.createGroup({ groupId: "g1", name: " بالمن " });
  assert.equal(result.name, "بالمن");
  assert.deepEqual(h.writes[0], {
    path: groupPath,
    data: {
      groupId: "g1", name: "بالمن", active: true,
      createdAt: "SERVER_TIME", updatedAt: "SERVER_TIME", updatedBy: "manager-1"
    }
  });
});

test("creates material metadata only after an active group exists", async () => {
  const h = harness({
    [groupPath]: { groupId: "g1", name: "بالمن", active: true }
  });
  const service = createProductionStoresCatalog(h.api, {}, session);
  const result = await service.createMaterial({
    materialId: "m1", groupId: "g1", name: "بالمن رقم ١",
    number: "1", wholesalePrice: "3.5", retailPrice: "4"
  });
  assert.equal(result.unit, "m");
  assert.deepEqual(h.writes[0], {
    path: materialPath,
    data: {
      materialId: "m1", groupId: "g1", name: "بالمن رقم ١", number: "1",
      wholesalePrice: 3.5, retailPrice: 4, unit: "m", active: true,
      createdAt: "SERVER_TIME", updatedAt: "SERVER_TIME", updatedBy: "manager-1"
    }
  });
  assert.equal(h.writes.some(write => write.path.includes("/inventory/")), false);
});

test("rejects duplicate IDs, missing/inactive groups and malformed prices", async () => {
  const duplicateGroup = harness({ [groupPath]: { active: true } });
  await assert.rejects(
    createProductionStoresCatalog(duplicateGroup.api, {}, session).createGroup({ groupId: "g1", name: "بالمن" }),
    { code: "catalog_group_already_exists" }
  );
  const duplicateMaterial = harness({
    [groupPath]: { active: true }, [materialPath]: { materialId: "m1" }
  });
  await assert.rejects(
    createProductionStoresCatalog(duplicateMaterial.api, {}, session).createMaterial({
      materialId: "m1", groupId: "g1", name: "مادة", wholesalePrice: 1, retailPrice: 2
    }),
    { code: "catalog_material_already_exists" }
  );
  const missingGroup = harness();
  await assert.rejects(
    createProductionStoresCatalog(missingGroup.api, {}, session).createMaterial({
      materialId: "m1", groupId: "missing", name: "مادة", wholesalePrice: 1, retailPrice: 2
    }),
    { code: "catalog_group_not_found_or_inactive" }
  );
  const invalidPrice = harness({ [groupPath]: { active: true } });
  await assert.rejects(
    createProductionStoresCatalog(invalidPrice.api, {}, session).createMaterial({
      materialId: "m1", groupId: "g1", name: "مادة", wholesalePrice: 0, retailPrice: 2
    }),
    { code: "invalid_material_prices" }
  );
});

test("requires a verified manager session", () => {
  const h = harness();
  assert.throws(
    () => createProductionStoresCatalog(h.api, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" }
  );
});
