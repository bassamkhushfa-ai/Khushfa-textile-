"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { planEmployeeCatalogDiff } = require("../src/employee-catalog-diff.cjs");

const updatedAt = new Date("2026-12-26T14:00:00.000Z");
function row(catalogId, overrides = {}) {
  const [materialId, rollId] = catalogId.split("__");
  return {
    catalogId, materialId, materialName: "بالمن", groupName: "بالمن",
    materialNumber: "1", rollId, rollLabel: "رول 15",
    availableQuantity: 10, unit: "m", warehouseNumber: 1,
    wholesalePrice: 12, retailPrice: 15, active: true,
    updatedAt: new Date("2026-12-25T00:00:00.000Z"),
    ...overrides
  };
}
function projection(documents) { return { readOnly: true, documents }; }

test("plans create, update, unchanged, and stale deactivation without writing", () => {
  const desired = projection([
    row("m1__r1", { availableQuantity: 8 }),
    row("m1__r2"),
    row("m2__r1", { retailPrice: 18 })
  ]);
  const existing = [
    row("m1__r1", { availableQuantity: 10 }),
    row("m1__r2"),
    row("m3__r9")
  ];
  const before = structuredClone(existing);
  const result = planEmployeeCatalogDiff(desired, existing, { updatedAt });
  assert.deepEqual(result.counts, { create: 1, update: 1, deactivate: 1, unchanged: 1 });
  assert.equal(result.readOnly, true);
  assert.equal(result.operations.find(x => x.catalogId === "m2__r1").type, "create");
  assert.equal(result.operations.find(x => x.catalogId === "m1__r1").type, "update");
  const stale = result.operations.find(x => x.catalogId === "m3__r9");
  assert.equal(stale.type, "deactivate");
  assert.equal(stale.document.active, false);
  assert.deepEqual(existing, before);
  assert.equal(existing[2].active, true);
});

test("keeps already deactivated stale documents unchanged", () => {
  const result = planEmployeeCatalogDiff(projection([]), [
    row("m1__r1", { active: false })
  ], { updatedAt });
  assert.deepEqual(result.counts, { create: 0, update: 0, deactivate: 0, unchanged: 0 });
  assert.equal(result.operations.length, 0);
});

test("rejects duplicate and malformed identities in both snapshots", () => {
  assert.throws(() => planEmployeeCatalogDiff(
    projection([row("m1__r1"), row("m1__r1")]), [], { updatedAt }
  ), { code: "invalid_or_duplicate_desired_catalog_id" });
  assert.throws(() => planEmployeeCatalogDiff(
    projection([]), [row("m1__r1"), row("m1__r1")], { updatedAt }
  ), { code: "invalid_or_duplicate_existing_catalog_id" });
  assert.throws(() => planEmployeeCatalogDiff(
    projection([row("bad id")]), [], { updatedAt }
  ), { code: "invalid_or_duplicate_desired_catalog_id" });
});

test("rejects invalid desired quantities, prices, and warehouse numbers", () => {
  for (const patch of [
    { availableQuantity: -1 }, { availableQuantity: NaN },
    { wholesalePrice: 0 }, { retailPrice: -2 }, { warehouseNumber: 4 }
  ]) {
    assert.throws(() => planEmployeeCatalogDiff(
      projection([row("m1__r1", patch)]), [], { updatedAt }
    ), { code: "invalid_desired_catalog_document" });
  }
});

test("requires explicit valid timestamp and valid input shapes", () => {
  assert.throws(() => planEmployeeCatalogDiff(projection([]), []), {
    code: "valid_updated_at_required"
  });
  assert.throws(() => planEmployeeCatalogDiff({}, []), {
    code: "invalid_catalog_diff_input"
  });
});
