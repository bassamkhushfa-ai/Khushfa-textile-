"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  planCatalogGeneration,
  assertCatalogGenerationCurrent
} = require("../src/catalog-generation-guard.cjs");

test("plans a deterministic next generation", () => {
  assert.deepEqual(planCatalogGeneration(0), {
    expectedGeneration: 0, nextGeneration: 1
  });
  assert.deepEqual(planCatalogGeneration(41), {
    expectedGeneration: 41, nextGeneration: 42
  });
});

test("allows compare-and-swap only when the transaction read matches", () => {
  const plan = planCatalogGeneration(7);
  assert.equal(assertCatalogGenerationCurrent(7, plan), true);
});

test("rejects a stale publisher after a newer generation committed", () => {
  const olderPlan = planCatalogGeneration(7);
  assert.throws(() => assertCatalogGenerationCurrent(8, olderPlan), {
    code: "stale_catalog_generation"
  });
});

test("rejects malformed, negative, fractional, and exhausted generations", () => {
  for (const value of [-1, 1.5, NaN, Infinity, "3", null]) {
    assert.throws(() => planCatalogGeneration(value), {
      code: "invalid_catalog_generation"
    });
  }
  assert.throws(() => planCatalogGeneration(Number.MAX_SAFE_INTEGER), {
    code: "catalog_generation_exhausted"
  });
});

test("rejects malformed plans and invalid transaction reads", () => {
  assert.throws(() => assertCatalogGenerationCurrent(1, null), {
    code: "invalid_catalog_generation_plan"
  });
  assert.throws(() => assertCatalogGenerationCurrent(-1, {
    expectedGeneration: 0, nextGeneration: 1
  }), { code: "invalid_catalog_generation" });
  assert.throws(() => assertCatalogGenerationCurrent(1, {
    expectedGeneration: 0, nextGeneration: 2
  }), { code: "invalid_catalog_generation_plan" });
});
