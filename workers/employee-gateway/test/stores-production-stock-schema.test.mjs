import test from "node:test";
import assert from "node:assert/strict";
import { planProductionOpeningInventory, hasOnlyProductionInventoryFields } from "../src/stores-production-stock-schema.mjs";

const sample = () => planProductionOpeningInventory({
  stocktakeId: "fresh-count-01",
  date: { timestamp: 1798700000000, day: "2026-12-31" },
  material: { id: "fabric-1", groupId: "group-1", name: "رومان", number: "1", ws: "4", rt: "5", min: "15" },
  rolls: [
    { id: "roll-1", name: "رول 1", quantity: 26.7, warehouse: "1" },
    { id: "roll-2", name: "رول 2", quantity: 51, warehouse: "2" }
  ]
});

test("fresh opening plan emits the exact published material, nested-roll and movement field sets", () => {
  const plan = sample();
  assert.equal(plan.material.open, 77.7);
  assert.deepEqual(plan.rolls[0], { id: "roll-1", name: "رول 1", open: 26.7, warehouse: "1" });
  assert.deepEqual(plan.movements[0], {
    id: "opening_fresh-count-01_roll-1", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 26.7, ts: 1798700000000, d: "2026-12-31"
  });
  assert.equal(hasOnlyProductionInventoryFields(plan.material, "material"), true);
  assert.equal(plan.rolls.every(roll => hasOnlyProductionInventoryFields(roll, "roll")), true);
  assert.equal(plan.movements.every(move => hasOnlyProductionInventoryFields(move, "movement")), true);
});

test("production opening documents do not introduce unsupported balance, revision or cost fields", () => {
  const plan = sample();
  for (const roll of plan.rolls) {
    assert.equal("available" in roll, false);
    assert.equal("revision" in roll, false);
    assert.equal("averageUnitCost" in roll, false);
  }
  for (const move of plan.movements) {
    assert.equal("reason" in move, false);
    assert.equal("operationId" in move, false);
    assert.equal("actorUid" in move, false);
  }
});

test("missing or unsafe group identity is rejected before creating a material", () => {
  assert.throws(() => planProductionOpeningInventory({
    stocktakeId: "x", date: { timestamp: 1, day: "2026-12-31" },
    material: { id: "m", name: "Fabric" },
    rolls: [{ id: "r", name: "Roll", quantity: 2 }]
  }), { code: "invalid_material_group_id" });
  assert.throws(() => planProductionOpeningInventory({
    stocktakeId: "x", date: { timestamp: 1, day: "2026-12-31" },
    material: { id: "m", groupId: "bad/group", name: "Fabric" },
    rolls: [{ id: "r", name: "Roll", quantity: 2 }]
  }), { code: "invalid_material_group_id" });
});

test("invalid or duplicate rolls and unsupported warehouse numbers fail closed", () => {
  assert.throws(() => planProductionOpeningInventory({
    stocktakeId: "x", date: { timestamp: 1, day: "2026-12-31" },
    material: { id: "m", groupId: "group-1", name: "Fabric" },
    rolls: [{ id: "r", name: "Roll", quantity: 2 }, { id: "r", name: "Roll 2", quantity: 3 }]
  }), { code: "duplicate_roll_id" });
  assert.throws(() => planProductionOpeningInventory({
    stocktakeId: "x", date: { timestamp: 1, day: "2026-12-31" },
    material: { id: "m", groupId: "group-1", name: "Fabric" },
    rolls: [{ id: "r", name: "Roll", quantity: 2, warehouse: "4" }]
  }), { code: "invalid_roll_warehouse" });
});
