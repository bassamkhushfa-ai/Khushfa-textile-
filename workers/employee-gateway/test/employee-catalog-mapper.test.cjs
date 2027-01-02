"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildEmployeeCatalogProjection } = require("../src/employee-catalog-mapper.cjs");

const updatedAt = new Date("2026-12-26T12:00:00.000Z");
function snapshot(overrides = {}) {
  return {
    groups: [{ id: "g1", name: "بالمن" }],
    materials: [{
      id: "m1", gid: "g1", name: "بالمن", num: "1", warehouse: "1",
      ws: "١٢٫٥", rt: "15", buy: "4",
      rolls: [{ id: "r1", name: "رول 15", open: "٢٠", warehouse: "2" }]
    }],
    movements: [{ id: "m1-out", mid: "m1", rid: "r1", t: "out", q: "٢" }],
    sales: [],
    ...overrides
  };
}

test("maps safe roll projection and computes current balance without purchase cost", () => {
  const input = snapshot();
  const result = buildEmployeeCatalogProjection(input, { updatedAt });
  assert.equal(result.readOnly, true);
  assert.equal(result.documents.length, 1);
  const row = result.documents[0];
  assert.equal(row.catalogId, "m1__r1");
  assert.equal(row.materialName, "بالمن");
  assert.equal(row.groupName, "بالمن");
  assert.equal(row.availableQuantity, 18);
  assert.equal(row.warehouseNumber, 2);
  assert.equal(row.wholesalePrice, 12.5);
  assert.equal(row.retailPrice, 15);
  assert.equal("buy" in row, false);
  assert.equal("cost" in row, false);
  assert.equal("profit" in row, false);
  assert.equal("buyPrice" in row, false);
  assert.notEqual(row.updatedAt, updatedAt);
  assert.equal(input.materials[0].rolls[0].open, "٢٠");
});

test("falls back to the available sale price for both sale kinds", () => {
  const data = snapshot();
  data.materials[0].ws = "0";
  data.materials[0].rt = "9";
  const row = buildEmployeeCatalogProjection(data, { updatedAt }).documents[0];
  assert.equal(row.wholesalePrice, 9);
  assert.equal(row.retailPrice, 9);
});

test("skips external-order materials", () => {
  const data = snapshot({
    materials: [{ id: "external1", external: true, rolls: [] }],
    movements: [],
    sales: []
  });
  const result = buildEmployeeCatalogProjection(data, { updatedAt });
  assert.equal(result.documents.length, 0);
});

test("rejects missing material, group, or roll identity", () => {
  const missingMaterial = snapshot();
  delete missingMaterial.materials[0].id;
  assert.throws(() => buildEmployeeCatalogProjection(missingMaterial, { updatedAt }), { code: "invalid_material_identity_or_group" });

  const missingGroup = snapshot();
  missingGroup.materials[0].gid = "missing";
  assert.throws(() => buildEmployeeCatalogProjection(missingGroup, { updatedAt }), { code: "invalid_material_identity_or_group" });

  const missingRoll = snapshot();
  missingRoll.materials[0].rolls[0].id = "";
  assert.throws(() => buildEmployeeCatalogProjection(missingRoll, { updatedAt }), { code: "invalid_roll_identity" });
});

test("rejects duplicate material or roll catalog identities", () => {
  const duplicateMaterial = snapshot();
  duplicateMaterial.materials.push({ ...duplicateMaterial.materials[0] });
  assert.throws(() => buildEmployeeCatalogProjection(duplicateMaterial, { updatedAt }), { code: "stock_audit_failed" });

  const duplicateRoll = snapshot();
  duplicateRoll.materials[0].rolls.push({ ...duplicateRoll.materials[0].rolls[0] });
  assert.throws(() => buildEmployeeCatalogProjection(duplicateRoll, { updatedAt }), { code: "stock_audit_failed" });
});

test("rejects missing sale prices, negative balances, and invalid warehouses", () => {
  const noPrice = snapshot();
  noPrice.materials[0].ws = "0";
  noPrice.materials[0].rt = "";
  assert.throws(() => buildEmployeeCatalogProjection(noPrice, { updatedAt }), { code: "missing_sale_price" });

  const negative = snapshot();
  negative.movements = [{ id: "m1-overdraw", mid: "m1", rid: "r1", t: "out", q: 21 }];
  assert.throws(() => buildEmployeeCatalogProjection(negative, { updatedAt }), { code: "stock_audit_failed" });

  const warehouse = snapshot();
  warehouse.materials[0].rolls[0].warehouse = "7";
  assert.throws(() => buildEmployeeCatalogProjection(warehouse, { updatedAt }), { code: "invalid_warehouse" });
});

test("requires an explicit valid timestamp and rejects malformed stock movements", () => {
  assert.throws(() => buildEmployeeCatalogProjection(snapshot()), { code: "valid_updated_at_required" });
  const malformed = snapshot();
  malformed.movements = [{ id: "m1-orphan", mid: "m1", rid: "missing", t: "in", q: 1 }];
  assert.throws(() => buildEmployeeCatalogProjection(malformed, { updatedAt }), { code: "stock_audit_failed" });
});
