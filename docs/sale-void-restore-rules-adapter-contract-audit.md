# Sale void/restore adapter vs candidate Firestore rules

Status: development-branch audit only. This document does not authorize production rule changes, merge, or deployment.

## Scope inspected

- Runtime adapter: `workers/employee-gateway/src/stores-production-deployed-sale-reversal.mjs`
- Adapter unit tests: `workers/employee-gateway/test/stores-production-deployed-sale-reversal.test.mjs`
- Candidate rules: `security/firestore.stores-roll-balance-guard.rules`

## Observed adapter write contract

The deployed-schema reversal adapter currently:
1. Reads the invoice, its lines, inventory materials, roll documents, private finance documents, and movement history.
2. Appends one immutable movement per affected material/roll with fields `id`, `mid`, `rid`, `t`, `q`, `ts`, and `d`.
3. Updates `privateFinanceInventory/{materialId}` with the revised cost ledger.
4. Updates `sales/{saleId}` by changing only `void`.
5. Does not create `saleStateOperations/{operationId}`.
6. Does not update `inventory/{materialId}/rolls/{rollId}` with `available`, `revision`, and `lastMovementId`.
7. Does not attach `saleId`, `operationId`, or `reason` to reversal movements.

The unit tests assert this existing write shape, including repeat void/restore cycles and unique movement IDs.

## Candidate rules contract

The candidate rules require a coordinated atomic state transition:
- A `saleStateOperations/{operationId}` document with `id`, `saleId`, `action`, `actorUid`, `ts`, `d`, and `movementIds`.
- The sale header update changes both `void` and `stateOperationId`.
- Every reversal movement carries `saleId`, `operationId`, and `reason` and is listed by the operation document.
- Every affected existing roll document is updated with the movement-linked `available`, incremented `revision`, and `lastMovementId`.
- The movement, operation, sale-header, and roll changes must reconcile through the rules' `getAfter` checks.

## Compatibility conclusion

The current adapter and its tests do not satisfy the candidate rules contract. This is not a small field-name discrepancy: the adapter updates the private cost ledger but omits the operation record and roll-balance guard transition required by the candidate rules. A direct rules relaxation would remove the intended atomic roll guard; a quick adapter patch without a transaction-level contract and tests could leave the invoice, movement ledger, roll balance, and cost ledger inconsistent.

Therefore no runtime adapter or candidate-rule relaxation is made in this audit step.

## Required design before implementation

1. Define a single operation ID per void/restore attempt and persist an immutable operation document.
2. Generate unique movement IDs and list exactly those IDs in the operation document.
3. For each affected roll, atomically write the movement and update the roll's `available`, `revision`, and `lastMovementId`.
4. Change the sale header's `void` and `stateOperationId` in the same transaction.
5. Preserve the exact historical cost reversal in `privateFinanceInventory` and verify quantity/value reconciliation.
6. Define how legacy invoices without a recorded original sale movement are handled. Do not infer an original movement merely from current balance.
7. Add transaction tests for one and multiple rolls, repeated cycles, duplicate operation/movement IDs, missing original movement, changed invoice lines, insufficient balance/cost, and concurrent attempts.
8. Run candidate Firestore Emulator rules tests against the exact adapter write batch. Emulator success remains separate from deployed-production verification.

## Safety boundary

This audit is for the development branch only. It does not change deployed Firestore rules or production data. Keep PR #36 open as Draft; do not merge or deploy without explicit approval.


## Additional architecture finding: the guard is not yet a store-wide protocol

The deployed sale adapter explicitly documents that it derives availability from `roll.open + immutable movements`, serializes stock writers through the manager-private material cost document, and deliberately does not write the candidate-only roll tuple. The shared nested-roll helper exists, but its existence does not mean every stock writer uses it.

Consequently, migrating only void/restore to nested roll fields would create two competing stock serialization contracts:
- existing deployed writers continue to serialize through private cost documents and movement history;
- the migrated reversal writer would additionally serialize through roll `available/revision/lastMovementId`.

That split is not an acceptable final state. Before adopting the candidate roll guard in production, migrate and verify every stock mutation path under one shared transaction contract: sale posting, sale reversal, stock purchases (existing and new rolls), opening stocktake, manual stock movements, and warehouse transfer (both source and destination). Any roll edit/delete or other stock mutation path must also be included or explicitly prohibited.

## Implementation order

1. Keep the deployed-schema adapter unchanged while the global writer inventory is incomplete.
2. Specify one canonical transaction protocol and field contract shared by all stock writers.
3. Migrate each writer and its tests in development, including conflict/retry and concurrent-write cases.
4. Make the candidate rules validate that same protocol; do not loosen the rules to accept partial transitions.
5. Run Emulator rules tests against the real adapter batches, then perform an explicitly approved production compatibility review separately.

This is a migration prerequisite, not a claim that the above writers have already been migrated or tested.
