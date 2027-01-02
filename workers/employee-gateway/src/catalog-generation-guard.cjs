"use strict";

// Pure compare-and-swap guard for employee catalog publication generations.
// Callers must read the generation document inside the SAME Firestore
// transaction that writes catalog documents and the next generation.

function fail(code, details) {
  const error = new Error(code);
  error.code = code;
  if (details) error.details = details;
  throw error;
}

function validGeneration(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function planCatalogGeneration(currentGeneration) {
  if (!validGeneration(currentGeneration)) {
    fail("invalid_catalog_generation");
  }
  if (currentGeneration === Number.MAX_SAFE_INTEGER) {
    fail("catalog_generation_exhausted");
  }
  return Object.freeze({
    expectedGeneration: currentGeneration,
    nextGeneration: currentGeneration + 1
  });
}

function assertCatalogGenerationCurrent(currentGeneration, plan) {
  if (!plan || !validGeneration(plan.expectedGeneration) ||
      !validGeneration(plan.nextGeneration) ||
      plan.nextGeneration !== plan.expectedGeneration + 1) {
    fail("invalid_catalog_generation_plan");
  }
  if (!validGeneration(currentGeneration)) {
    fail("invalid_catalog_generation");
  }
  if (currentGeneration !== plan.expectedGeneration) {
    fail("stale_catalog_generation", {
      expectedGeneration: plan.expectedGeneration,
      currentGeneration
    });
  }
  return true;
}

module.exports = { planCatalogGeneration, assertCatalogGenerationCurrent };
