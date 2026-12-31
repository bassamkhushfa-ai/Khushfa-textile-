import test from "node:test";
import assert from "node:assert/strict";
import { createProductionOpeningStocktake } from "../src/stores-production-opening-stocktake.mjs";

function harness(existing = new Set(), data = new Map([
  ["stores/store-1/materials/fabric-1", {
    materialId: "fabric-1", groupId: "group-1", name: "رومان", number: "1",
    wholesalePrice: 4, retailPrice: 5, unit: "m", active: true
  }],
  ["stores/store-1/materialGroups/group-1", {
    groupId: "group-1", name: "مجموعة", active: true
  }]
])) {
  const writes = [];
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => ({
        exists: () => existing.has(ref.path) || data.has(ref.path),
        data: () => data.get(ref.path)
      }),
      set: (ref, value) => writes.push({ path: ref.path, data: value })
    })
  };
  return { api, writes };
}
const session = { uid: "manager-1", email: "manager@example.com", emailVerified: true, role: "manager", storeId: "store-1" };
const input = {
  stocktakeId: "opening-2026-01",
  material: { id: "fabric-1", groupId: "group-1", name: "رومان", number: "1", ws: "4", rt: "5", min: "15" },
  rolls: [
    { id: "roll-1", name: "رول 1", quantity: 26.7, warehouse: "1", unitCost: 3.25 },
    { id: "roll-2", name: "رول 2", quantity: 51, warehouse: "2", unitCost: 3.25 }
  ]
};

test("writes material, nested opening rolls and manager-only per-roll costs atomically", async () => {
  const h = harness();
  const service = createProductionOpeningStocktake(h.api, {}, session);
  const result = await service.createOpeningStocktake(input);
  assert.deepEqual(result, { materialId: "fabric-1", rollIds: ["roll-1", "roll-2"], totalOpeningQuantity: 77.7 });
  assert.equal(h.writes.length, 4);
  const material = h.writes.find(x => x.path.endsWith("/inventory/fabric-1"));
  assert.equal(material.data.open, 77.7);
  const roll1 = h.writes.find(x => x.path.endsWith("/rolls/roll-1"));
  assert.deepEqual(roll1.data, { id: "roll-1", name: "رول 1", open: 26.7, warehouse: "1", available: 26.7, revision: 1, lastMovementId: "" });
  const costs = h.writes.find(x => x.path.endsWith("/privateFinanceInventory/fabric-1"));
  assert.equal(costs.data.rolls["roll-1"].quantity, 26.7);
  assert.equal(costs.data.rolls["roll-1"].averageUnitCost, 3.25);
  assert.equal(costs.data.rolls["roll-2"].remainingCostValue, 165.75);
  assert.equal(h.writes.some(x => x.path.includes("/movements/")), false);
});

test("rejects duplicate material or roll paths before any write", async () => {
  const h = harness(new Set(["stores/store-1/inventory/fabric-1/rolls/roll-2"]));
  const service = createProductionOpeningStocktake(h.api, {}, session);
  await assert.rejects(service.createOpeningStocktake(input), { code: "opening_material_or_roll_already_exists" });
  assert.equal(h.writes.length, 0);
});

test("rejects opening stock without a catalog group identity", async () => {
  const h = harness();
  const service = createProductionOpeningStocktake(h.api, {}, session);
  await assert.rejects(service.createOpeningStocktake({
    ...input, material: { ...input.material, groupId: "" }
  }), { code: "opening_catalog_group_required" });
  assert.equal(h.writes.length, 0);
});

test("rejects opening stock when catalog material is absent", async () => {
  const h = harness(new Set(), new Map());
  const service = createProductionOpeningStocktake(h.api, {}, session);
  await assert.rejects(service.createOpeningStocktake(input), { code: "opening_catalog_material_not_found" });
  assert.equal(h.writes.length, 0);
});

test("requires a verified manager and an explicit opening unit cost", async () => {
  const h = harness();
  assert.throws(() => createProductionOpeningStocktake(h.api, {}, { ...session, role: "employee" }), { code: "verified_active_store_manager_required" });
  const service = createProductionOpeningStocktake(h.api, {}, session);
  await assert.rejects(service.createOpeningStocktake({
    ...input, rolls: [{ id: "roll-1", name: "رول 1", quantity: 10, warehouse: "1" }]
  }), { code: "opening_unit_cost_required" });
  assert.equal(h.writes.length, 0);
});
