# Per-material stock serialization contract — 2027-01-02

## Decision

The current deployed-schema adapters already contain a candidate serialization primitive: the existing
`stores/{storeId}/privateFinanceInventory/{materialId}` document. It is read inside each transaction
and rewritten in the same transaction as the movement/cost changes. Because all writers for one material
touch the same document, Firestore transaction conflict detection can serialize competing writes for that
material. A separate `employeeStockBalances` collection or a second lock collection is not justified
by the current code.

This is a code-level design finding, not proof about production rules or live Firestore behavior.

## Evidence in the current branch

- Manual movement reads and rewrites the per-material cost document in the transaction, together with
  the movement; it also currently writes the candidate guard tuple to the roll.
- Warehouse transfer reads and rewrites the same material cost document, writes both movement legs,
  and updates both roll guard tuples in one transaction.
- Deployed sale reads and rewrites each affected material cost document in the sale transaction while
  creating immutable movement records.
- Sale void/restore reads and rewrites each affected material cost document in the reversal transaction.
- Purchase reads and rewrites each affected material cost document in the purchase transaction.
- Opening stocktake creates a new material, roll documents, and the cost document atomically. It is
  an initialization path, not a concurrent mutation of an already-existing material.

The sale, reversal, purchase, manual movement, and transfer implementations all pre-query movement
history outside the transaction, then re-read the discovered document references inside the transaction.
The cost document is therefore the shared serialization point; the history query is not itself a lock.

## Required invariant

For a given store and material:

1. Every operation that changes stock quantity, roll membership/opening quantity, or the stock cost
   ledger MUST read the same `privateFinanceInventory/{materialId}` document inside its Firestore
   transaction.
2. Every such operation MUST write that same document in that transaction, even if the operation's
   cost values are unchanged. A read-only lock is insufficient: a concurrent transaction must conflict
   on a common written document.
3. The movement document(s), roll document changes, invoice/purchase/transfer operation record, and
   cost-ledger change MUST commit atomically in that same transaction.
4. Every retry must recompute all decisions from the transaction's fresh snapshots. No result derived
   from an earlier transaction attempt may be reused as authoritative state.
5. No enabled legacy or alternate writer may append a movement or change `roll.open` without also
   participating in this protocol. A single bypass invalidates the serialization guarantee.
6. For multi-material operations, acquire the same logical lock documents for every affected material
   in deterministic material-ID order at the application/planning level; Firestore transactions must
   complete all reads before writes.

## Why the pre-transaction movement query is fail-closed only under the invariant

A query executed before the transaction can miss a movement committed after that query. Re-reading all
discovered movement references inside the transaction does not prove that the query result was complete.

However, if every writer obeys the invariant above, a concurrent movement also rewrites the shared
material cost document atomically with its movement:

- If the concurrent writer commits before this transaction reads the cost document, the current cost
  quantity reflects the new movement while the stale history list does not; the existing balance-vs-cost
  comparison must reject the operation.
- If it commits after this transaction has read the cost document, both transactions write that same
  document. Firestore must cause one transaction to retry or fail rather than allow both stale writes to
  commit independently. On retry, the stale history list still cannot be trusted; the balance-vs-cost
  comparison must reject if it remains incomplete.

This reasoning is conditional. It fails if any writer changes movements or opening quantities without
atomically rewriting the shared cost document. It also does not make an oversized or otherwise incomplete
history query complete; those cases must continue to fail closed.

## What the current guard tuple does and does not do

The roll-level `available/revision/lastMovementId` tuple is a secondary consistency marker. It is not
needed to establish the existing per-material transaction conflict if every writer already writes the
cost document. It does not independently prove:

- that `lastMovementId` is the latest movement (membership in history is weaker);
- that the supplied history is complete, correctly ordered, or within a supported bound;
- that all writers participate in one shared serialization protocol;
- that deployed Firestore rules permit these extra roll fields.

Consequently, do not treat the tuple or the pure batch planner as a replacement for the shared
transactional cost-document invariant. Do not roll these candidate fields into production schema until
the exact deployed rules and every writer's compatibility have been verified and explicitly approved.

## Gaps to close before enabling the deployed writers

1. Inventory every writer, including older UI/local paths, roll create/delete/edit, opening adjustments,
   sale, void/restore, purchase, manual in/out/adjustment, and warehouse transfer. Prove each path either
   participates in the same transaction protocol or is disabled.
2. Verify the exact deployed rules for reads and writes to `privateFinanceInventory`, movement docs,
   roll docs, and invoice/purchase records. The repository does not currently contain an authoritative
   copy of those deployed rules.
3. Make each writer's cost-ledger update idempotent and validate that its before/after quantities match
   the corresponding movement deltas.
4. Keep sale and sale reversal paired: reversal must restore the exact historical deducted cost and
   must contend on the same material lock document as sale, purchase, adjustment, and transfer.
5. Add transaction-level concurrency tests for sale-vs-sale, sale-vs-purchase, sale-vs-adjustment,
   transfer-vs-sale, and reversal-vs-sale. Assert that the final cost quantity equals opening quantity
   plus the complete movement ledger and that no operation silently commits from stale state.
6. Add negative tests for a writer that deliberately omits the shared cost-document write; the protocol
   must identify this as an unsupported bypass in the writer inventory/release gate.
7. Test stale/incomplete/oversized history and a `lastMovementId` that exists but is not the newest.
   The operation must reject rather than infer completeness.

## Safe implementation sequence

1. Preserve the existing deployed field schema; do not add candidate roll guard fields as part of this
   concurrency work.
2. Establish the all-writer inventory and transaction contract first.
3. Add deterministic transaction tests using the Firestore emulator or an equivalent transaction test
   harness. These tests are not evidence that deployed production rules permit the writes.
4. Only after exact production-rule compatibility is reviewed, consider enabling the corresponding
   adapters. No production rules, live data, deployment, or PR merge are changed by this document.

## Scope and status

This document records a design review of the current branch at
`4262724ec6a4fcb1d016523d9d2a38ca30e7323a`. No source behavior, Firebase configuration, production
rules, or live data was changed by this review. It does not claim that the current HEAD has passed CI.
