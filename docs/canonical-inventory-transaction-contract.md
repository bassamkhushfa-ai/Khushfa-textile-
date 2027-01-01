# Canonical inventory transaction contract (development specification)

Status: design specification only. Not an implementation, test result, production rule change, merge approval, or deployment authorization.

## Purpose and non-negotiable invariants

All mutations that change roll quantity must use one serialization protocol. A writer must never update only the movement history, only the roll guard tuple, or only the private cost ledger. The public quantity ledger, guarded roll state, and manager-private cost ledger must reconcile after every committed operation.

The protocol applies to:
- sale posting;
- sale void and restore;
- stock purchases, including adding rolls and receiving into existing rolls;
- opening stocktake;
- manual stock movements and adjustments;
- warehouse transfers (source and destination in one operation);
- any roll quantity edit, deletion, import, or administrative correction. Such paths must either be migrated to this protocol or disabled; no bypass is permitted.

The existing adapters document differing protocols: deployed sale/reversal/purchase/movement paths derive balance from opening quantity plus movements and serialize via manager-private inventory-cost documents, while the nested-roll helper defines a separate `available/revision/lastMovementId` tuple. The helper's existence is not evidence that all writers use it. This specification makes the tuple part of the canonical protocol and requires coordinated migration of every writer before candidate rules can be enabled.

## Canonical documents and fields

### Roll document: `stores/{storeId}/inventory/{materialId}/rolls/{rollId}`

The guard is one indivisible tuple:
- `available`: non-negative quantity, rounded to the inventory precision (currently two decimal places);
- `revision`: safe integer; zero is reserved for a legacy roll that has not yet been bootstrapped, and every committed mutation advances it by exactly one;
- `lastMovementId`: string identifying the most recent committed movement for this roll; empty only when there is no movement history.

All three fields must be absent together for a legacy roll, or present together and valid. Partial tuples are corruption and must fail closed. On the first successful mutation of a legacy roll, initialize the tuple from a verified ledger balance and write revision 1. Never silently repair a mismatch.

### Immutable movement: `stores/{storeId}/movements/{movementId}`

Every quantity change appends exactly one immutable movement per affected roll. Required fields:
- `id` equal to the document ID;
- `mid`, `rid` identifying material and roll;
- `t` in `in | out | adj`;
- `q` non-zero quantity; `in/out` quantities are positive, while adjustment sign determines direction;
- `ts` and `d` using the repository's established timestamp/date representation;
- `operationId` identifying the parent operation;
- `reason` from a closed operation-specific vocabulary;
- `actorUid` identifying the authenticated actor.

For sale-related movements also include `saleId`. A movement ID is generated once per operation attempt, is globally unique within the store, and is never reused. The operation record must list the exact movement IDs. Movement documents are never edited or deleted.

### Operation record

Use an immutable operation record for every stock mutation, including sale posting, void, restore, purchase, opening stocktake, manual movement, and transfer. The canonical location/name must be aligned with the candidate rules before implementation; for sale state transitions the existing candidate name is `saleStateOperations/{operationId}`. The record contains:
- `id`, `action`, `actorUid`, `ts`, `d`;
- exact `movementIds` array;
- applicable business reference, such as `saleId`, `purchaseId`, `stocktakeId`, or `transferId`.

Operation IDs are unique and idempotency keys. Replaying the same ID with the same payload returns the prior result or a deterministic already-processed error; reusing it with different content fails. Operation records are immutable.

### Private cost ledger

`privateFinanceInventory/{materialId}` remains manager-private. Each affected roll's cost quantity must equal the canonical available quantity after the operation. Cost value and average unit cost must be recalculated by the existing cost-ledger planners, not supplied by an employee/client. Cost updates occur in the same transaction as the roll tuple and movement writes. No employee-readable projection may include purchase cost, remaining cost value, gross profit, or margin.

## Transaction protocol

1. Authenticate and authorize the actor on the server. Validate active store membership and verified identity. Never accept role, store ID, actor UID, cost, prior balance, revision, or movement history as trusted client input.
2. Normalize and validate the request; derive the complete, sorted set of affected material/roll keys. Enforce a bounded number of rolls per atomic operation. Reject external/non-stock lines from this inventory transaction unless a separately specified external-sale path is used.
3. Start one Firestore transaction. Read every required document before the first write: operation/idempotency record, business document(s), all affected materials and rolls, private cost documents, relevant movement documents, and any required source/destination roll documents. No transaction callback may issue a write before all reads have completed.
4. Do not rely on a movement query performed only outside the transaction as the concurrency guard: a new movement could be inserted after that query. For an already-guarded roll, the roll document's revision and lastMovementId are the serialization point; verify the referenced last movement and reconcile the guard with the ledger. For a legacy roll, bootstrap only from a complete, transaction-consistent and bounded history snapshot. If the SDK/rules cannot provide that guarantee, require an explicit manager-controlled migration/bootstrap and reject mutation until completed. Never infer a missing historical sale movement from the current balance.
5. Validate that each roll has either no guard fields or the complete valid tuple. Recompute/verify the ledger balance and compare it with `available`; compare the private cost quantity with the same balance. Any mismatch, partial tuple, missing cost, malformed history, duplicate ID, or oversold balance fails closed.
6. Apply the pure planner for the requested business operation. Compute new quantities and cost changes on the server. For every affected roll, create its immutable movement and update the complete guard tuple in the same transaction: `available`, `revision + 1`, `lastMovementId = movement.id`.
7. Write the operation record and all business records in the same transaction. No partial success is acceptable. For transfers, source decrement, destination increment, both movements, both roll tuples, and any cost movements are one atomic operation.
8. Commit. Firestore may retry a transaction callback after contention; therefore generate stable operation/movement IDs outside the callback, perform no external side effects inside it, and ensure the callback is deterministic and safe to rerun. On retry, re-read and revalidate all state. Surface bounded contention/failure clearly rather than falling back to non-transactional writes.

Firestore imposes transaction read/write limits. The implementation must define and test a conservative maximum number of affected rolls and movements; it must reject an oversized operation before writes rather than silently splitting an operation that is required to be atomic.

## Sale-specific rules

### Post sale
- The employee may post an authorized direct sale without manager approval for each invoice.
- The server derives the employee identity and store membership from the authenticated session.
- Sale header, lines, private sale-finance record, stock movements, roll guard tuples, private inventory cost updates, and operation record commit atomically.
- The employee may submit sale quantities and sale prices, but never cost/profit values or stock balances. Validate price/discount/currency and derive totals server-side.
- Employee sales must not expose private inventory cost or finance documents.

### Void and restore
- Void/restore is a state transition with a unique operation ID; the sale header state, operation record, movements, roll tuples, and cost ledger change atomically.
- Reject a second void of an already-void sale and a restore of a sale that is not void. Do not rely on movement ID suffix scanning as the sole state machine.
- Restore must validate that reversing the prior void is still valid against current stock/cost state; insufficient stock/cost, changed invoice lines, missing required history, or conflicting operation state must fail without writes.
- Preserve exact historical cost values captured at original sale posting. Reversal must use the stored per-roll/per-line historical cost data; never estimate from today's average cost.
- Legacy invoices without a verifiable original stock movement/cost breakdown are not automatically reversible through the new protocol. They require a separately approved, auditable reconciliation path; do not fabricate the original movement.

## Authorization and audit

- Employees may create direct sales and, if the existing product policy permits, edit sale prices through a separately audited immutable price-edit event.
- Employees may not create purchases, receive stock, perform opening stocktake, adjust stock, transfer rolls, or mutate roll documents directly.
- Employees may not read or write private inventory cost or private sales-finance documents.
- Manager-only stock writers must still use the same transaction protocol; manager privilege is not a bypass.
- Price edits must be represented by append-only audit events containing actor, timestamp, old/new price, sale/line IDs, and operation ID. Do not mutate or delete prior audit events.
- Every write path not explicitly listed above must be searched and classified before enabling the candidate rules. Unknown stock writers are a release blocker.

## Required verification before implementation is considered complete

1. Map each writer to the canonical contract and list its exact reads/writes.
2. Add unit tests for tuple absent/complete/partial, ledger mismatch, cost mismatch, invalid movement, duplicate IDs, negative/zero quantities, and precision boundaries.
3. Add adapter transaction tests for sale, void, restore, purchase (existing/new roll), opening stocktake, manual movement, and transfer (both ends).
4. Test duplicate/replayed operation IDs, duplicate movement IDs, concurrent sale attempts against one roll, concurrent sale vs purchase/adjustment, and transaction retries.
5. Test legacy bootstrap with complete history, missing history, oversized history, malformed history, and guard/cost mismatch. No guessed migration.
6. Run Firestore Emulator rules tests against the exact batches emitted by each real adapter, including employee direct sale and denied employee stock/cost access.
7. Review deployed rules and deployed schema separately. Emulator success does not prove production compatibility.
8. Only after all writers and rules share this exact contract may the candidate roll-guard rules be considered for a separately approved production change.

## Current repository evidence and open gaps

At the time this specification was written, the deployed sale adapter explicitly states it does not write the candidate roll tuple and serializes via the private cost document. The deployed reversal adapter appends movements, updates private cost and toggles the sale's `void` field, but does not write the candidate operation record or roll tuple. The deployed purchase, manual movement, and opening-stocktake adapters also document legacy/deployed-schema behavior rather than a completed store-wide migration. A warehouse-transfer adapter exists and must be reviewed against this contract before any migration claim.

This document is a design artifact only. No runtime adapter, Firestore rules, production data, Hosting deployment, or PR merge is changed by adding it.


## Follow-up adapter inventory review (read-only inspection)

The following development-branch adapters and the warehouse-transfer test were inspected after this contract was drafted. This is source inspection, not execution of tests or Emulator verification.

### Warehouse transfer

`stores-production-deployed-warehouse-transfer.mjs` currently:
- is manager-only and transfers between two existing rolls of one material;
- discovers movement history before the transaction and re-reads those returned refs inside it;
- serializes through the material-level private cost document;
- writes two immutable movement docs and the private cost document in one transaction;
- does not update either roll document with `available/revision/lastMovementId`;
- does not create a transfer operation record, and movement docs do not carry `transferId`, `operationId`, `reason`, or `actorUid`;
- derives deterministic movement IDs from `transferId`, with the two movement docs acting as the duplicate-ID check;
- does not update a separate transfer business document.

Its existing unit test asserts exactly three writes (two movements and the private cost document), and explicitly asserts that source and destination roll docs remain unchanged. Therefore that test currently codifies the legacy protocol, not the canonical guarded-roll contract. It must be revised alongside the adapter migration; do not treat the present test as proof of candidate-rules compatibility.

### Manual stock movement

`stores-production-deployed-stock-movements.mjs` currently reads movement history discovered by a pre-transaction query, re-reads those refs in the transaction, then writes the private cost document and one movement. It does not update the roll guard tuple or create an operation record. Its movement shape is the legacy `id/mid/rid/t/q/ts/d` form. It is manager-only.

### Opening stocktake

`stores-production-deployed-opening-stocktake.mjs` creates the material, nested roll documents (with opening quantities in `roll.open`), and manager-private cost document in one transaction. It does not create opening movement documents, guard tuples, or an operation record. This can remain a defined legacy baseline only if the canonical contract explicitly treats opening quantity as the genesis balance and the first guarded mutation verifies the baseline under a controlled migration/bootstrap. The current adapter is not itself a guarded-roll writer.

### Stock purchase

`stores-production-deployed-stock-purchase.mjs` discovers history before the transaction, re-reads matching refs in the transaction, and writes new/existing roll documents, movement docs, private cost docs, and a purchase document. It explicitly avoids the guarded tuple. New rolls use `open: 0`; received stock is represented by an inbound movement. It does not create the canonical immutable operation record, and its movement fields must be extended to link to the purchase operation. Existing and new roll paths both require migration.

### Consolidated migration blockers

1. The transfer, manual movement, purchase, sale, and reversal adapters still use the deployed history-plus-private-cost serialization protocol rather than the candidate roll tuple.
2. Opening stocktake creates the legacy genesis state and needs a specified, auditable bootstrap boundary.
3. The inspected transfer unit test expects roll documents not to change; this expectation must change when the canonical contract is implemented.
4. Each writer needs an immutable operation record and linked movement IDs, not merely deterministic movement names.
5. The current pre-transaction history discovery pattern must not be treated as a complete serializability guarantee for legacy history. The migration must either use a safe bounded bootstrap mechanism or block writes until a manager-controlled bootstrap has completed.

No runtime source, tests, Firestore rules, or production data were changed in this review step.


## Follow-up guard/coordinator and adjacent-writer review (read-only inspection)

This pass inspected the shared guard helpers, the development-only guard adapter, the candidate sale-state adapter, and adjacent price-edit/reconciliation services. It did not execute tests or change runtime behavior.

### Shared guard helpers are planners, not a transaction coordinator

- `stores-production-nested-roll-guard.mjs` is pure logic. It validates the tuple and computes a transition, but performs no Firestore reads/writes, does not prove that the supplied movement history is complete, and does not validate or update private cost.
- `stores-production-nested-roll-guard-batch.mjs` is also pure. It accepts caller-supplied roll/history snapshots and returns the guard updates required. Its documentation explicitly makes the caller responsible for supplying a transaction-consistent snapshot and persisting all results atomically.
- `stores-production-nested-roll-guard-migration.mjs` is a read-only preflight planner. It calculates proposed balances and reports legacy/guarded counts; it does not read Firestore, establish a write barrier, or apply a migration.
- Consequently, the existing modules are reusable primitives, but they do not yet constitute the shared transaction coordinator required by this contract.

### Additional writer and adjacent-service classification

| Path | Current role | Contract status |
|---|---|---|
| `stores-roll-balance-guard-firestore.mjs` | Development-only manager adapter; creates a guarded opening roll and applies a movement by updating roll tuple plus movement in one transaction | Not canonical yet: it does not update `privateFinanceInventory` or create an immutable operation record; it must not be treated as a production-ready stock writer |
| `stores-production-sale-state-firestore.mjs` | Candidate manager void/restore adapter; writes sale state, roll tuple, movements, private cost and `saleStateOperations` atomically | Closer to the target protocol, but separate from the deployed reversal adapter; it reads the existing guard/cost state without reading/reconciling movement history, so history/last-movement integrity and candidate rules still require explicit verification |
| `stores-production-sale-price-edit-firestore.mjs` | Manager/employee price-only edit; updates one saved line price and appends a price-edit audit record in one transaction | Not a stock writer; it intentionally leaves stock unchanged and currently rejects linked credit invoices pending atomic account-ledger support |
| `stores-production-sale-price-reconciliation-firestore.mjs` | Manager-only reconciliation of private revenue/profit from saved lines and price-edit audit records | Not a stock writer; it updates private sale finance only and explicitly does not update customer accounts |
| `stores-production-roll-available.mjs` | Pure read-side balance calculator over opening quantity, movements and sales lines | Not a writer and not a concurrency guard |

### Transaction-coordinator design constraints

The eventual shared coordinator must be an adapter-level transaction boundary, not another pure helper. Its responsibilities must include:

1. Receive already-normalized business intent and derive all affected roll/material keys and stable operation/movement IDs before entering the transaction callback.
2. Read the operation/idempotency record, business records, every affected roll, all private cost documents, and all required movement/prerequisite references through the same transaction before the first write.
3. Validate legacy history using a deliberately bounded and demonstrably complete bootstrap procedure. A pre-transaction `getDocs(query)` followed by transactional reads of only the returned references is not, by itself, proof that no movement was inserted after the query.
4. For already-guarded rolls, use the roll document as the concurrency serialization point: every cooperating writer must transactionally read and update that same roll document, validate revision/available/lastMovementId, and append the linked movement. A writer that only changes the private cost document or movement collection is outside this guarantee.
5. Reconcile post-transition guard quantity with private cost quantity and the business planner's expected quantity; keep stock revision and cost revision separate.
6. Persist all affected roll tuples, immutable movements, immutable operation record, business documents and private cost changes atomically. A transfer must update both ends or neither.
7. Keep authorization and role-specific data boundaries in each server adapter; the coordinator must not make employee callers manager-capable or accept client-supplied cost/profit.
8. Return a stable result only after commit. Transaction retries must reuse the same operation and movement IDs and must not emit external side effects.

### Legacy bootstrap/cutover decision

The pure migration planner cannot safely bootstrap a live store on its own. The current deployed writers do not all update the roll document, so they do not all conflict on the future roll guard serialization point. Before enabling guarded writes against legacy history, the implementation needs a controlled cutover that prevents old writers from committing while bootstrap occurs. This may be a manager-controlled maintenance/disable window with verified bounded history and cost reconciliation, followed by enabling only migrated adapters; it must not be represented as a normal online first-write bootstrap unless every possible writer participates in a transactionally enforced migration gate.

No production cutover, Firestore rule change, data migration, runtime adapter change, test run, merge, or deployment was performed in this review step.
