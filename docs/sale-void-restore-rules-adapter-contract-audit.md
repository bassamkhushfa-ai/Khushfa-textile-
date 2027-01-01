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
