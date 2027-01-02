# Stock purchase nested-roll guard migration

Status: migration specification only. No deployed adapter, Firestore rules, or production data is changed by this document.

## Current purchase transaction behavior

`stores-production-deployed-stock-purchase.mjs` is manager-only. It discovers movement-history references before the transaction and re-reads those references inside the transaction. It reads the purchase ID, materials, nested rolls, private cost documents, and history; validates current quantity against private cost quantity; then writes purchase movements, private weighted-average cost documents, and the purchase record atomically.

Important current gaps:
- Existing rolls are not updated.
- New rolls are created with only `id`, `name`, `open: 0`, and `warehouse`.
- Neither existing nor new rolls receive `available`, `revision`, or `lastMovementId`.
- The private cost document is still the manager-only serialization lock; it must not become employee-readable.

## Required coordinated migration

For each purchase line, within the same Firestore transaction:

1. Preserve the existing transaction-read history validation and cost-ledger consistency check.
2. For an existing roll, call `readNestedRollGuard` using the transaction-read roll and complete transaction-read history. This rejects incomplete/stale guard tuples.
3. For a new roll, require that the target roll document and its movement history are absent. Its initial guard state is quantity 0, revision 0, and empty last movement ID.
4. Build the exact inbound movement document using the existing purchase movement ID/schema.
5. Call `advanceNestedRollGuard` for each inbound movement. If a purchase can contain multiple lines for the same material/roll, aggregate them or process the ordered movements through a shared in-memory guard transition; do not compute multiple updates independently from the same starting revision.
6. For a new roll, create the existing deployed fields plus the resulting guard tuple. For an existing roll, update only the three guard fields while preserving identity, opening quantity, warehouse, and other metadata.
7. Continue writing the private cost document with the existing weighted-average purchase calculation and revision semantics.
8. Write the movement(s), roll guard update(s), private cost document(s), and purchase document in the same transaction. All transaction reads must finish before the first write.
9. Reject duplicate purchase/movement IDs, duplicate target roll lines that cannot be safely aggregated, stale history, incomplete guard tuples, cost/ledger mismatch, and any resulting negative stock with zero writes.

## Special cases

- New roll: `open: 0`; first inbound movement yields `available = purchased quantity`, `revision = 1`, and `lastMovementId = inbound movement ID`.
- Existing roll: `available` must first match opening plus immutable movement history; inbound purchase advances its current revision exactly once per persisted movement.
- Depleted existing roll: a valid zero available balance is allowed; inbound purchase restores quantity and cost using the existing cost planner.
- Multiple rolls of one material: maintain one material-level private cost document update and independent nested guard updates per roll.
- Never return purchase unit cost, remaining cost value, average cost, or margin to an employee-facing surface.

## Required tests

1. New roll creation writes the guard tuple with the first inbound movement.
2. Existing roll purchase advances available/revision/lastMovementId and preserves all unrelated roll fields.
3. Depleted existing roll replenishment succeeds and keeps cost quantity aligned.
4. Multi-line purchase affecting multiple rolls updates each guard and private cost document atomically.
5. Repeated lines targeting one roll are aggregated or rejected deterministically; no duplicate/stale revision.
6. Partial guard tuple, ledger mismatch, stale guard, duplicate IDs, invalid history, and missing material reject with zero writes.
7. Transaction retry/concurrent purchase and sale cannot overspend or double-apply a movement.
8. Employee cannot invoke purchase writer or read private cost documents.

## Dependency and rollout

This writer must be migrated with manager sale, manual movements, opening stocktake, warehouse transfer, and sale void/restore. Firestore rules must validate movement and roll state together with `getAfter`. Do not enable employee direct sale or deploy candidate rules until all stock writers share the guard protocol and exact-commit emulator/CI tests pass. No merge or production change is authorized here.
