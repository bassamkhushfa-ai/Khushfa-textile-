# Manual stock movement nested-roll guard migration

Status: implementation specification only. The deployed adapter is intentionally unchanged until all stock writers and Firestore rules are migrated together.

## Existing adapter contract

`stores-production-deployed-stock-movements.mjs` is manager-only. It:
- reads the material, nested roll, private per-material finance document, target movement ID, and queried movement history inside a Firestore transaction;
- reconstructs available quantity from `roll.open` plus immutable movements;
- verifies that private cost quantity matches the reconstructed quantity;
- computes weighted-average cost changes;
- writes the private finance document and movement atomically;
- currently does not write the nested roll document.

The private finance document is a manager-only serialization lock and cost ledger. It must remain inaccessible to employees.

## Required migration for this adapter

When the coordinated migration is approved, the adapter must additionally:

1. Import `readNestedRollGuard` and `advanceNestedRollGuard` from `stores-production-nested-roll-guard.mjs`.
2. Continue reading the nested roll and the full relevant movement history inside the transaction. Do not rely only on the pre-transaction query result; re-read every returned movement reference transactionally, and reject a history set that exceeds the existing atomic limit.
3. Compute `ledgerAvailable` from `roll.open` and the transaction-read history using the existing strict history validator.
4. Call `readNestedRollGuard({ roll, rollId, ledgerAvailable, movements })`. This supports a legacy roll with no guard tuple by using the ledger as its initial state, but rejects partial tuples, stale available values, invalid revisions, or a last movement ID absent from history.
5. Construct the exact movement document before any writes, then call `advanceNestedRollGuard({ guard, movement, materialId, rollId })`.
6. In the same transaction, write:
   - the private finance inventory document (existing weighted-average cost behavior);
   - the immutable movement document (existing schema);
   - the nested roll document with only `available`, `revision`, and `lastMovementId` added/updated, preserving its existing identity, opening quantity, warehouse, and other fields.
7. Return only manager-appropriate movement results. Do not add cost fields to employee-readable results or documents.
8. Preserve fail-closed behavior for oversell, duplicate movement ID, history/cost mismatch, invalid warehouse, and malformed movement.

## Test cases required

- stock-in, stock-out, positive adjustment, and negative adjustment update all three guard fields;
- first write to a legacy roll bootstraps revision 1 and derives available from opening plus ledger;
- existing valid guard increments revision exactly once and stores the new movement ID;
- partial guard tuple, stale available, invalid revision, and missing lastMovementId in history reject with zero writes;
- oversell, duplicate movement ID, invalid movement, stale cost quantity, and missing cost reject with zero writes;
- transaction retry/concurrent write cannot apply the same movement twice;
- employee session is still rejected by this manager-only service;
- no purchase cost or private finance value is returned to an employee-facing caller.

## Cross-service dependency

This migration must not ship alone. Manager sale, stock purchase (existing and new rolls), opening stocktake, warehouse transfer (both rolls), and sale void/restore must maintain the same tuple. The candidate Firestore rules must enforce the corresponding movement-to-roll transition with `getAfter`. Only after all paths and rules are coordinated may the employee direct-sale transaction depend on the guard.

## Rollout boundary

No production Firestore rules/data, Hosting deployment, or PR merge is authorized by this specification. Run emulator and CI tests against the exact coordinated commit before requesting production approval.
