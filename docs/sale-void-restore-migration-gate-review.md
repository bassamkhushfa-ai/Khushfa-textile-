# Sale / void / restore migration gate review

Status: source and test review on the development branch. Design findings only; no runtime changes or test execution were performed in this step.

## Inspected artifacts

- `stores-production-deployed-sale.mjs`
- `stores-sale-plan.mjs`
- `stores-production-deployed-sale-reversal.mjs`
- `stores-production-sale-state-firestore.mjs`
- `stores-production-sale-state-plan.mjs`
- `stores-production-nested-roll-guard.mjs`
- `stores-production-nested-roll-guard-batch.mjs`
- `stores-production-nested-roll-guard-migration.mjs`
- `test/stores-production-sale-state-firestore.test.mjs`
- `test/stores-production-nested-roll-guard.test.mjs`

## What the deployed sale writer currently commits

The deployed manager sale adapter's transaction reads:
- sale header and each sale-line reference (to reject duplicate IDs);
- private sale-finance reference;
- material and nested-roll documents;
- per-material `privateFinanceInventory` documents;
- movement references discovered by a query before the transaction;
- deterministic new outbound movement references.

It writes:
- sale header and sale-line documents;
- one outbound movement per distinct affected roll;
- updated private inventory cost documents;
- private sale-finance document with revenue, cost of goods, gross profit and historical roll-cost breakdown;
- optionally, an employee sale-request status update when this approval path is used.

It does **not** write `roll.available/revision/lastMovementId`, nor a canonical immutable inventory-operation record. Its stock balance is derived from `roll.open + movement history`, with the private cost document used as the serialization point.

## What the deployed void/restore writer currently commits

The deployed reversal adapter reads sale header, sale lines, private sale finance, materials, rolls, private inventory cost, discovered movement history, prerequisite movement references and newly generated movement references.

It writes:
- reversal/restore movements;
- private inventory-cost documents;
- the sale header's `void` flag.

It does **not** write guarded roll tuples or an operation envelope. Its movement ID allocation inspects history before entering the transaction, so the returned history set is not a transactionally closed collection. A duplicate movement check on only the discovered references is not a substitute for a canonical operation idempotency record.

## Candidate void/restore adapter: strengths and blockers

The candidate `stores-production-sale-state-firestore.mjs` has several target-protocol properties:
- manager-only verified session gate;
- transactionally reads sale, private sale finance, operation record, affected roll docs, private inventory cost docs, and new movement refs before writes;
- writes sale state, guarded roll tuple, linked movements, private inventory cost and a `saleStateOperations` audit record atomically;
- uses historical per-roll deducted cost to restore or re-deduct the exact cost;
- stable movement IDs are derived from sale ID, operation ID and roll index.

It is **not ready to replace deployed reversal**:
1. It trusts the persisted guarded roll tuple and matching private cost quantity but does not read/verify the complete movement history or prove that `lastMovementId` is the latest ledger event.
2. The pure `readNestedRollGuard` helper checks that a non-empty `lastMovementId` occurs somewhere in the supplied history, but it does not independently prove history completeness or ordering.
3. Its operation record is in `saleStateOperations`, while the broader contract still needs one agreed canonical inventory-operation collection/schema shared by every stock writer.
4. It rejects any existing operation ID, rather than verifying whether a retry is an identical committed operation and returning its stable result. Firestore transaction retries within one callback are different from a client retry after an uncertain response; both behaviors need explicit tests and contract.
5. It does not enforce a store-level migration/cutover state, so it cannot alone prevent legacy sale/reversal writers from racing it.
6. The adapter's current tests use an in-memory transaction harness. They validate planned document writes and guards but do not model Firestore contention, transaction retries, query phantoms, Security Rules, or concurrent writers.

## Canonical operation envelope: proposal for review

Use one collection for every stock-changing operation, for example `inventoryOperations/{operationId}` under the store. Do not create separate permanent operation schemas per feature.

Required immutable fields:
- `id`: document ID, equal to `operationId`;
- `schemaVersion`: integer version;
- `type`: one of `sale.post`, `sale.void`, `sale.restore`, `stock.purchase`, `stock.adjust`, `stock.transfer`, `stock.opening`;
- `status`: `committed` only; do not persist a mutable pending state in the same immutable record;
- `actorUid` and server-derived actor role;
- `createdAt`: server timestamp, plus business date if required by the domain;
- `businessRef`: scalar reference identifying the sale, purchase, transfer or stocktake;
- `payloadDigest`: digest of canonical normalized intent, calculated server-side;
- `rollKeys`: sorted unique list of affected `materialId|rollId` keys;
- `movementIds`: sorted or deterministically ordered exact movement IDs created by this operation.

Every movement created by an operation must contain:
- `id, mid, rid, t, q, ts, d`;
- `operationId`, `reason`, `actorUid`;
- `saleId` for sale post/void/restore movements, where applicable;
- `purchaseId` or `transferId` where applicable.

The operation record and movement records must be created in the same transaction as roll tuple and private-cost changes. No client may write these records directly.

### Idempotency semantics

- The caller supplies or receives a stable operation ID before the transaction is attempted; the server binds it to a canonical payload digest.
- If the operation record does not exist, the transaction validates all state and atomically writes the operation and all associated changes.
- If the operation record exists with the same type, actor/business binding and payload digest, the service returns the prior committed result without applying any stock delta again.
- If the ID exists with a different digest or incompatible business reference, fail with an operation-ID conflict.
- Movement IDs are deterministic from the operation ID and a stable per-roll/per-line key, not from a query over existing history.
- Firestore transaction retries must reuse identical IDs and deterministic planner output.
- A repeated sale-state request must also verify the sale header state and operation relationship; an existing operation alone must not silently mask a conflicting sale state.

This is a proposal, not an approved schema or a claim that the current Firestore rules permit it. The exact collection, field allowlist, payload canonicalization, digest algorithm and result shape must be agreed before implementation.

## Sale + void/restore migration acceptance criteria

Do not switch the production route until all criteria below are met:

1. Sale posting, void and restore all use the same roll serialization point and canonical operation envelope.
2. Every affected roll document is read and updated in the same transaction as its movement and private-cost changes.
3. All transaction reads, including operation and movement conflict refs, finish before the first write.
4. Movement/operation IDs are stable across callback retries and client retries.
5. Exact original cost is restored on void and re-deducted on restore; insufficient stock/cost rejects restore without partial writes.
6. Sale header state, operation record, movements, roll guards and private costs commit atomically.
7. Employee direct sale remains permitted by the employee sale adapter without granting inventory-management permissions or exposing private costs/profit.
8. Manager-only role gates remain on void/restore unless the product owner explicitly changes that policy.
9. Store-level migration gate blocks all legacy stock writers during bootstrap and cutover.
10. Tests cover identical retry, conflicting retry, concurrent sale vs void, concurrent sale vs manual adjustment, duplicate movement ID, stale roll revision, missing movement pointer, cost mismatch, transaction retry, and multi-roll sale atomicity.
11. Firestore Emulator tests use the exact candidate rules and exact transaction writes; deployed rules/schema compatibility is assessed separately.

## Immediate implementation blockers

- Agree and document the canonical operation schema and idempotency behavior.
- Add a transactionally enforced store migration gate to all legacy and candidate stock writers.
- Decide how to validate `lastMovementId` and history integrity without relying on an incomplete pre-transaction query.
- Adapt sale posting and reversal together; do not deploy the candidate reversal adapter alone.
- Expand tests beyond the in-memory harness before claiming concurrency or rules safety.

## Explicit non-claims

No runtime code, tests, Firestore rules, production data, Hosting deployment, PR merge or production route was changed by this review.
