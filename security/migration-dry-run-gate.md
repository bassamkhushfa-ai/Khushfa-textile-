# Read-only migration dry-run gate

Status: prototype only. No Firebase SDK, Firestore writes, local storage reads, or production runtime integration.

## Purpose

Before moving any KHUSHFA records from `users/{uid}` into a shared store, every source record must have an explicit reviewed projection. `js/migration-dry-run.js` accepts source snapshots and projection functions supplied by a future migration harness. It creates a review manifest only; it performs zero writes.

## Fail-closed checks

- Every source record has a valid stable ID.
- Duplicate source IDs are rejected.
- Every source record maps to at least one target document.
- Every projected target has a valid ID and object payload.
- Target document IDs cannot collide within the same target collection.
- At least one target document retains the original source ID.
- Projection exceptions and unmapped records are reported, never silently skipped.

## Required reconciliation before cutover

The next migration harness must additionally compare source and projected IDs, record counts, stock quantities by material/roll/warehouse, invoice totals, customer ledger balances, and historical cost/profit snapshots. It must retain the legacy source unchanged and require an explicit manager approval before any cutover. This helper alone does not establish financial reconciliation or authorize a migration.

## Release boundary

Do not connect this helper to the production app or Firebase yet. Do not edit legacy records, clear localStorage/IndexedDB, change Firestore production rules, or deploy as part of this phase.
