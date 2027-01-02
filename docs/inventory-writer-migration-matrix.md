# Inventory writer migration matrix (development audit)

Status: read-only source audit and migration design. This file is not a runtime implementation, test result, Firestore rule change, data migration, merge, or deployment authorization.

## Scope and interpretation

This matrix classifies the inspected server-side adapters on `feature/employee-spark-sale-requests-clean`. "Transaction reads" means document references explicitly passed to `transaction.get`; movement history discovery performed with `getDocs(query)` before the transaction is called out separately. "Writes" lists the document families and relevant fields visible in the adapter. This is not a claim that every possible write path in the entire repository has been exhaustively discovered.

## Adapter matrix

| Adapter | Actor boundary | Pre-transaction discovery | Transaction reads | Transaction writes | Current serialization / gap |
|---|---|---|---|---|---|
| `stores-production-deployed-sale.mjs` | Manager-only adapter; employee direct sale uses a distinct candidate path | Queries movement history for the relevant materials/rolls and builds stable movement refs before the transaction | Sale header; optional employee sale-request document; sale line refs; private sale-finance ref; material refs; roll refs; private inventory-cost refs; discovered history refs; new movement refs | Sale header; sale lines; private sale-finance; new outbound movements; private inventory-cost documents | Uses the private per-material cost document as the shared write/serialization point. Does not update roll guard fields or create the canonical operation record. |
| `stores-production-deployed-sale-reversal.mjs` | Manager-only | Derives operation/prerequisite movement IDs and history refs before transaction | Sale header; sale lines; private sale-finance; materials; rolls; private inventory-cost docs; discovered history refs; prerequisite movement refs; new movement refs | New void/restore movements; private inventory-cost docs; sale header `void` field | Uses history plus private cost serialization. Does not update roll guard tuple or create canonical operation record. |
| `stores-production-sale-state-firestore.mjs` | Manager-only candidate adapter; requires candidate rules | Derives sale-state operation ID and affected refs | Sale header; private sale-finance; operation ref; affected roll refs; private inventory-cost refs; generated movement refs | Sale header state; guarded roll `available/revision/lastMovementId`; movements with saleId/operationId/reason; private inventory-cost docs; `saleStateOperations` record | Closer to target protocol. It does not read/reconcile movement history in the transaction before planning from the guard tuple; history/last-movement integrity must be added or explicitly proven by another invariant. It is separate from the deployed reversal adapter. |
| `stores-production-deployed-stock-purchase.mjs` | Manager-only | Queries movements by material and filters affected rolls | Purchase ref; material refs; existing/new roll refs; private inventory-cost refs; discovered movement refs | New roll docs (deployed shape `id/name/open/warehouse`); inbound movements; private inventory-cost docs; purchase doc | Cost doc is the serialization point. No guarded tuple or canonical operation record. New rolls use `open: 0`. |
| `stores-production-deployed-stock-movements.mjs` | Manager-only | Queries movement history for material and filters target roll | Material; roll; private inventory-cost; new movement ref; discovered movement refs | Private inventory-cost doc; one movement doc | Cost doc is the serialization point. No guarded tuple or operation record. |
| `stores-production-deployed-warehouse-transfer.mjs` | Manager-only | Queries history for material and filters source/destination rolls | Material; source roll; target roll; private inventory-cost; two new movement refs; discovered movement refs | Private inventory-cost doc; source outbound movement; destination inbound movement | One transaction for both legs, serialized by cost doc. Neither roll guard tuple is updated; no transfer operation record. |
| `stores-production-deployed-opening-stocktake.mjs` | Manager-only | No movement-history discovery; intended to create a new baseline | Material ref; private inventory-cost ref; all new roll refs | Material; new rolls with opening `open`; private inventory-cost doc | Legacy genesis writer: no opening movement, guard tuple, or operation record. Must be incorporated into a controlled bootstrap/cutover. |
| `stores-roll-balance-guard-firestore.mjs` | Manager-only development adapter | No complete-history bootstrap; new movement ref is derived from roll revision | Material; roll; private inventory-cost (inspect adapter for exact operation); generated movement ref | Roll guard tuple and movement; current helper does not fully coordinate private cost plus canonical operation record | Development-only primitive. Not safe as a production writer until all ledger/cost/operation responsibilities are brought into one atomic contract. |

## Read/write facts that affect migration order

1. **The deployed writers do not all conflict on a shared roll document.** Sale, reversal, purchase, manual movement and transfer serialize through private cost documents, while the candidate guard protocol serializes through each affected roll. A mixed deployment would therefore permit competing protocols.
2. **A pre-transaction movement query is not a complete serializability proof.** Re-reading the returned references inside the transaction protects those documents, but does not by itself prove that no new matching movement was inserted after the query. The query result must not be treated as a closed historical snapshot.
3. **The candidate sale-state adapter is not yet a drop-in replacement for deployed reversal.** It has guarded tuple and operation writes, but its transaction does not currently reconcile the full movement history or validate the roll's last movement against the ledger.
4. **Opening stocktake is a genesis writer, not an ordinary movement writer.** Its baseline must be created only under a controlled cutover or a transactionally enforced migration gate.
5. **A manager-only development guard adapter is not the canonical coordinator.** It must not be enabled while legacy writers can still mutate the same rolls/cost ledgers.
6. **Sale posting is a critical pair with void/restore.** They must migrate together so a sale cannot be posted under one serialization model and reversed under another.

## Required coordinator API (design proposal)

Implement one server-side coordinator factory, with operation-specific planners remaining pure. The coordinator should own the Firestore transaction and accept only normalized, server-authorized intent.

Suggested conceptual API:

- `runInventoryOperation({ operationId, action, actor, businessRefs, affectedRolls, plan })`
- `plan` is a pure deterministic function receiving validated transaction snapshots and returning:
  - exact roll state transitions;
  - immutable movement documents and stable movement IDs;
  - per-material private-cost patches;
  - business-document patches/creates;
  - one immutable operation record.
- The coordinator, not the planner, performs every transaction read first, validates idempotency and schema, then persists every returned write atomically.
- Operation and movement IDs are generated before the transaction callback and remain stable across Firestore retries.
- The coordinator enforces sorted unique roll keys, maximum affected-roll count, maximum transaction read/write budget, no duplicate movement IDs, and no write before the last read.
- Every stock writer must transactionally read and update the same roll document(s). For a transfer, both source and destination roll docs are read and updated in one transaction.
- Every writer must update private cost in that same transaction; employee-facing operations may never provide cost/profit values.
- A canonical operation record must list exact movement IDs and business references. Replays with the same operation ID and same payload are idempotent; reuse with different content fails.
- A shared coordinator must not bypass operation-specific authorization: employee direct sale remains allowed through the sale adapter, while purchases, opening stocktake, adjustments and transfers remain manager-only.

The function signature above is a design sketch, not a committed implementation. Do not introduce a generic callback API that lets callers write arbitrary documents or bypass coordinator validation.

## Legacy cutover requirement

Do not attempt an uncoordinated online bootstrap from a movement query. A safe migration sequence needs a store-level write barrier:

1. Disable or reject every legacy stock writer for the store (including sale, reversal, purchase, manual movement, transfer and opening-stock paths) using a server-enforced migration state checked inside each writer transaction.
2. Wait for in-flight transactions to drain; a UI-only maintenance banner is insufficient.
3. Run a bounded, manager-authorized audit that reconciles opening quantities, all movement records, private cost quantities/values and any sale-specific historical cost breakdowns. Any missing, malformed, duplicate or mismatched record stops the migration.
4. Apply guarded tuples and any required canonical genesis/operation records in a controlled migration transaction/batch strategy, recording a migration audit marker.
5. Enable only the migrated writers, each checking the migration state and updating the same roll docs transactionally.
6. Keep legacy writer routes disabled. Do not fall back to the old protocol on contention, missing history or malformed state.

If Firestore's available transaction/query semantics cannot prove a bounded complete history snapshot, the migration must use a separately designed manager-reviewed export/reconciliation procedure; never infer or fabricate missing movements.

## Proposed migration order

1. **Foundation:** settle the exact operation schema, migration-state document, stable ID rules, transaction budget, and coordinator invariants.
2. **Sale + void/restore together:** one serialization model, exact historical cost handling, operation idempotency, employee direct-sale authorization, and manager-only state transitions.
3. **Purchase + manual movement:** migrate existing-roll and new-roll paths, ensure cost and roll tuple move atomically.
4. **Warehouse transfer:** atomically update both roll tuples, two movements, cost ledger and operation record.
5. **Opening stocktake/bootstrap:** create canonical genesis baseline under the write barrier.
6. **Close bypasses:** search and classify all remaining roll, movement and private-cost writers; disable unknown writers.
7. **Verification:** adapter tests, concurrency/retry tests, Firestore Emulator rules tests against exact adapter writes, and separate deployed-rules/schema review.

## Explicit non-claims

- No runtime adapter was changed by writing this matrix.
- No unit tests or Emulator tests were run in this audit step.
- No production Firestore rules or data were read or changed.
- This document does not authorize enabling candidate rules, merging PR #36, or deploying Hosting.
