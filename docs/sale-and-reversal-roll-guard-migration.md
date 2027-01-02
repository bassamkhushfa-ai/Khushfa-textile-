# Manager sale and sale-reversal nested-roll guard migration

Status: specification only. The deployed sale and reversal adapters, Firestore rules, and production data are unchanged.

## Current manager sale behavior

`stores-production-deployed-sale.mjs` is verified-manager-only. It discovers movement history for up to four distinct material/roll keys, re-reads all discovered history and all referenced documents in one Firestore transaction, derives each available quantity from `roll.open + movements`, checks the manager-private cost ledger, and creates the invoice header/lines, outbound movements, private cost updates, and private sale finance record atomically.

The sale adapter intentionally does not write candidate nested roll fields `available`, `revision`, or `lastMovementId`. The private cost document currently serializes stock writers, but its revision is a cost-ledger revision, not the proposed stock-guard revision.

## Required sale guard transition

1. Preserve the existing verified-manager gate, invoice schema, line limits, four-distinct-roll limit, deterministic movement IDs, cost-of-goods calculation, discount checks, and private finance writes.
2. For each distinct roll, build one batch input from its transaction-read roll document and complete transaction-read movement history. Derive the ledger available quantity exactly as today.
3. Validate the existing guard tuple through `planNestedRollGuardTransitions` / `readNestedRollGuard`. Legacy rolls with no tuple may bootstrap from the ledger; partial or inconsistent tuples must fail closed.
4. Map each distinct roll to exactly one outbound sale movement. Repeated invoice lines for the same roll are already aggregated by the stock planner; do not create multiple guard transitions for the same movement identity.
5. Apply the batch planner and require the affected roll set to match the sale movement set exactly.
6. Require each resulting guard available quantity to equal the corresponding planned private-cost quantity. Keep stock-guard revision and private-cost revision independent.
7. Persist each nested roll guard tuple together with the invoice, lines, immutable movements, private cost document(s), and private finance document in the same transaction, after all reads and validations complete.
8. Preserve all unrelated roll fields. Never expose cost, margin, or profit through employee-facing sale data.

## Current void / restore behavior

`stores-production-deployed-sale-reversal.mjs` is verified-manager-only. It reads the invoice and saved lines, discovers the related roll histories, validates the invoice state and original movement/cost breakdown, derives current ledger balances, restores or re-deducts the exact historical cost, appends deterministic immutable movement records, updates private cost documents, and flips the invoice `void` state atomically.

It supports repeated void/restore cycles by choosing unique operation movement IDs. A void creates inbound movements; restore creates outbound movements. Current gap: it updates private cost state and invoice state but does not update nested roll guard fields.

## Required reversal guard transition

- Re-read every affected roll and every discovered history/prerequisite/operation movement through the same transaction.
- Validate the complete guard tuple against the full ledger history before planning.
- Build one movement per distinct roll for the selected operation; preserve the existing deterministic unique ID selection and prerequisite checks.
- Batch-advance all affected roll guards using the actual void inbound or restore outbound movement documents.
- Require guard available values to match the computed post-operation private cost quantities and preserve the historical cost restoration logic.
- Write all guard tuples, operation movements, private cost documents, and invoice void-state update in the same transaction.
- Any malformed guard, missing history, duplicate operation, missing prerequisite, insufficient stock/cost, or cross-document mismatch must fail before any write.

## Required test additions

### Sale posting
- First sale bootstraps a legacy roll guard and writes available/revision/lastMovementId with the invoice, movement, and private finance data.
- Existing valid guard advances exactly once for each distinct roll.
- Repeated lines for one roll create one movement and one guard revision, while retaining all invoice lines.
- Multiple materials/rolls update every guard atomically.
- Stale guard, partial tuple, wrong last movement, history mismatch, insufficient stock, duplicate movement ID, and private-cost mismatch produce zero writes.
- Verify no employee role is accepted by the manager sale adapter.

### Void / restore
- Void advances each affected guard using its inbound movement and restores the exact historical cost.
- Restore advances each affected guard using its outbound movement and re-deducts the exact historical cost.
- Repeated void/restore cycles each advance guard revision once per affected roll and set the exact latest movement ID.
- Multi-roll invoice transitions are all-or-nothing.
- Duplicate operation, wrong invoice state, missing original/prerequisite movement, malformed guard, stale guard, insufficient restore quantity/cost, and cost breakdown mismatch produce zero writes.

## Cross-writer release gate

Do not release sale or reversal guard changes independently. Purchase (existing and new rolls), opening stocktake, warehouse transfer, and manual stock movements must use the same guard protocol. Candidate Firestore rules must enforce post-transaction relationships with `getAfter`, including sale line-to-movement linkage and manager-private cost isolation. All writers and rules must be reviewed together before any production rollout.

This document does not authorize a merge, deployment, Firestore rules change, or production data migration.
