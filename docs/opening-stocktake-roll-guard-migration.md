# Opening stocktake nested-roll guard migration

Status: design specification only. This document does not change the runtime adapter, Firestore rules, or production data.

## Current behavior

`stores-production-deployed-opening-stocktake.mjs` creates one material document, nested roll documents, and a manager-private weighted-average cost document in one transaction. The material opening quantity is the sum of roll opening quantities. Each nested roll stores `id`, `name`, `open`, and optional `warehouse`. Opening quantities are represented by `roll.open`; the adapter intentionally writes no opening movement.

The current adapter does not initialize `available`, `revision`, or `lastMovementId`, so a later guard-aware writer must treat these rolls as legacy unless the opening adapter is migrated.

## Required guard initialization

Opening stock is the baseline, not a movement. Preserve this model: do not add a synthetic opening movement.

For every newly created roll, write the following tuple in the same transaction as the material and cost documents:

- `available`: exactly the validated opening quantity stored in `roll.open`.
- `revision`: `1`, representing the initialized guarded state.
- `lastMovementId`: empty string, because no movement has yet been posted.

This tuple is intentionally distinct from a legacy roll with no guard fields. A partially present tuple is invalid and must never be repaired silently.

## Transaction and validation requirements

1. Keep the manager-only verified session requirement.
2. Keep pure planning/validation through `planProductionOpeningInventory`; validate unique roll IDs, positive quantities, valid warehouse identifiers, material identity and aggregate opening quantity before writing.
3. Keep explicit unit cost per roll and the existing `planOpeningRollCost` calculations.
4. In the transaction, read the material, private cost document, and every target nested-roll reference before the first write.
5. Reject if the material, cost document, or any target roll already exists. Do not overwrite an existing opening or silently merge a partial stocktake.
6. Create each roll with its existing deployed fields plus the initialized guard tuple. Do not add an opening movement.
7. Write the material, all guarded rolls, and manager-private cost document atomically.
8. Keep cost values exclusively in `privateFinanceInventory`; never expose unit cost, average cost, remaining cost value, or profit to employees.

## Required tests

- Each new roll has `available === open`, `revision === 1`, and `lastMovementId === ""`.
- The material opening total equals the sum of roll openings.
- No movement document is written for the opening baseline.
- Cost quantities and values match the opening quantities and supplied unit costs.
- Duplicate roll IDs, invalid quantities/warehouses, missing unit costs, existing material/cost/roll documents, and invalid manager session all fail with zero writes.
- A subsequently posted inbound/outbound movement reads the initialized tuple and advances the revision once.
- A malformed partial tuple is rejected by shared guard logic.

## Compatibility and rollout

The guard reader must accept the initialized tuple with empty `lastMovementId` when the movement history is empty. Existing legacy rolls with no tuple remain eligible for transaction-consistent legacy bootstrap by the shared guard helper. Never mix a new opening baseline with a synthetic opening movement, as that would double-count stock.

This migration is coupled to purchase, sale, manual movements, warehouse transfer, and sale void/restore. Candidate Firestore rules must permit and validate the guarded roll creation shape and continue to deny employees access to cost documents. Do not deploy this writer or candidate rules independently of the complete stock-writer migration and exact-commit tests. No merge or production change is authorized here.
