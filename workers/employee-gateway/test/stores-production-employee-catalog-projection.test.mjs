import test from "node:test";
import assert from "node:assert/strict";
import { buildProductionEmployeeCatalogProjection } from "../src/stores-production-employee-catalog-projection.mjs";

const updatedAt = new Date("2027-01-01T12:00:00.000Z");
const catalog = (overrides = {}) => ({
  source: "deployed-inventory-schema",
  materials: [{
    materialId: "m1", name: "بالمن", groupName: "g1", number: "1",
    wholesalePrice: 4, retailPrice: 5, external: false,
    rolls: [{ rollId: "r1", name: "رول 1", available: 12, warehouse: "2" }]
  }],
  ...overrides
});

test("maps deployed inventory rows to the exact employee publisher schema", () => {
  const result = buildProductionEmployeeCatalogProjection(catalog(), { updatedAt });
  assert.equal(result.readOnly, true);
  assert.equal(result.documents.length, 1);
  assert.deepEqual({ ...result.documents[0] }, {
    catalogId: "m1__r1", materialId: "m1", materialName: "بالمن",
    groupName: "g1", materialNumber: "1", rollId: "r1", rollLabel: "رول 1",
    availableQuantity: 12, unit: "m", warehouseNumber: 2,
    wholesalePrice: 4, retailPrice: 5, active: true, updatedAt
  });
  for (const key of ["buy", "buyPrice", "cost", "profit"]) {
    assert.equal(key in result.documents[0], false);
  }
});

test("uses the available valid sale price for both price classes", () => {
  const input = catalog();
  input.materials[0].wholesalePrice = null;
  const result = buildProductionEmployeeCatalogProjection(input, { updatedAt });
  assert.equal(result.documents[0].wholesalePrice, 5);
  assert.equal(result.documents[0].retailPrice, 5);
});

test("skips external-order materials without importing them into the employee catalog", () => {
  const input = catalog();
  input.materials[0].external = true;
  const result = buildProductionEmployeeCatalogProjection(input, { updatedAt });
  assert.equal(result.documents.length, 0);
});

test("rejects missing prices, invalid warehouse, unsafe IDs and invalid quantities", () => {
  const noPrice = catalog();
  noPrice.materials[0].wholesalePrice = null;
  noPrice.materials[0].retailPrice = 0;
  assert.throws(() => buildProductionEmployeeCatalogProjection(noPrice, { updatedAt }),
    { code: "production_catalog_missing_sale_price" });

  const warehouse = catalog();
  warehouse.materials[0].rolls[0].warehouse = "";
  assert.throws(() => buildProductionEmployeeCatalogProjection(warehouse, { updatedAt }),
    { code: "production_catalog_invalid_warehouse" });

  const unsafeId = catalog();
  unsafeId.materials[0].rolls[0].rollId = "roll/1";
  assert.throws(() => buildProductionEmployeeCatalogProjection(unsafeId, { updatedAt }),
    { code: "invalid_production_roll_identity" });

  const quantity = catalog();
  quantity.materials[0].rolls[0].available = -1;
  assert.throws(() => buildProductionEmployeeCatalogProjection(quantity, { updatedAt }),
    { code: "production_catalog_invalid_available_quantity" });
});

test("requires a production catalog and a valid timestamp", () => {
  assert.throws(() => buildProductionEmployeeCatalogProjection({ materials: [] }, { updatedAt }),
    { code: "invalid_production_catalog" });
  assert.throws(() => buildProductionEmployeeCatalogProjection(catalog()),
    { code: "valid_updated_at_required" });
});
