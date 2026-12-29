import test from "node:test";
import assert from "node:assert/strict";
import { planCatalogGroup, planCatalogMaterial, createStoresCatalogService } from "../src/stores-catalog.mjs";

test("group cards have a stable identity and trimmed display name", () => {
  assert.deepEqual(planCatalogGroup({ groupId: " fabric ", name: " بالمن " }), {
    groupId: "fabric", name: "بالمن"
  });
});
test("group validation rejects path separators and empty names", () => {
  assert.throws(() => planCatalogGroup({ groupId: "a/b", name: "مجموعة" }), { code: "invalid_group_id" });
  assert.throws(() => planCatalogGroup({ groupId: "g1", name: " " }), { code: "invalid_group_name" });
});
test("material card keeps group identity, prices and meter unit separate", () => {
  assert.deepEqual(planCatalogMaterial({
    materialId: "balman-1", groupId: "balman", name: "بالمن رقم ١",
    number: "1", wholesalePrice: "4.5", retailPrice: "5"
  }), {
    materialId: "balman-1", groupId: "balman", name: "بالمن رقم ١",
    number: "1", wholesalePrice: 4.5, retailPrice: 5, unit: "m", active: true
  });
});
test("material validation rejects zero or non-numeric prices", () => {
  assert.throws(() => planCatalogMaterial({
    materialId: "m1", groupId: "g1", name: "مادة", wholesalePrice: 0, retailPrice: 2
  }), { code: "invalid_material_prices" });
});
test("catalog service fails closed without a verified manager session", () => {
  assert.throws(() => createStoresCatalogService({}, {}, {
    uid: "u1", storeId: "s1", role: "employee", email: "e@example.com", emailVerified: true
  }), { code: "verified_active_store_manager_required" });
});
