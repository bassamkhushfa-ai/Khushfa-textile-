# Warehouse transfer nested-roll guard migration

Status: specification only. No runtime adapter, rules, or production data are modified.

## Current transaction behavior

The deployed transfer adapter is manager-only and moves stock between two distinct existing rolls of the same material in different warehouses. It discovers relevant movement references before the transaction, then re-reads the material, both rolls, the private cost document, both deterministic transfer movement IDs, and the history documents inside one transaction.

It validates both ledger-derived quantities against private weighted-average cost quantities, plans an outbound and inbound movement, transfers proportional cost value, then writes the cost document and both movement documents atomically.

Current gap: neither nested roll document is updated. The source and target stock guards are therefore not advanced.

## Required coordinated guard transition

Use the shared `planNestedRollGuardTransitions` helper with exactly two transaction-read roll entries and exactly two planned movements:

- Source roll history and ledger-derived available quantity.
- Target roll history and ledger-derived available quantity.
- Outbound transfer movement for the source.
- Inbound transfer movement for the destination.

The planner must validate both guard tuples against their respective ledgers before advancing either state. It must return exactly two guard updates, one for each roll. The transaction then writes both nested roll guard tuples (`available`, `revision`, `lastMovementId`) together with the two immutable movement documents and the existing private cost document.

Do not write only one side. A transfer is all-or-nothing: source decrement, target increment, source cost deduction, target cost addition, and both guard revisions must commit in the same transaction.

## Detailed requirements

1. Preserve manager-only verified-session authorization.
2. Preserve same-material, distinct-roll, different-warehouse validation.
3. Preserve deterministic movement IDs and reject if either ID already exists.
4. Preserve the current transaction read set; all discovered history refs must be re-read through the transaction.
5. Derive source and target ledger balances from opening quantity plus their complete transaction-consistent movement histories.
6. Validate both nested guard tuples via the shared helper. Legacy tuples may bootstrap from the ledger; partial or mismatched tuples fail closed.
7. Keep cost-ledger quantities equal to each derived stock quantity before planning.
8. Apply the outbound and inbound movements as one batch transition. Ensure the batch result has exactly two affected rolls and both expected roll IDs.
9. Verify resulting guard available values equal the corresponding cost planner quantities. Do not conflate stock guard revision with private cost revision; each protocol advances its own revision.
10. Persist source and target guard tuples, both movement documents, and the private cost document in one transaction after all reads and validation complete.
11. Preserve warehouse metadata and all unrelated roll fields. Do not return cost values to employee-facing UI.
12. Any missing history, malformed movement, stale guard, insufficient source quantity, duplicate movement ID, cost mismatch, or partial transition must reject with zero writes.

## Required tests

- Successful transfer advances source and target available quantities, revisions, and last movement IDs.
- Source guard points to the outbound movement; target guard points to the inbound movement.
- Legacy source and target rolls bootstrap correctly from opening plus history.
- Partial guard tuple, ledger mismatch, missing last movement, and stale history fail closed.
- Same warehouse, same roll, missing roll/material/cost, insufficient stock, duplicate either movement ID, and invalid manager session produce zero writes.
- Cost quantities match the post-transfer stock guards; proportional cost value remains conserved.
- A failure in either side never writes the other side.
- Transaction retry/concurrent sale or transfer cannot spend the same source quantity twice.

## Rollout dependencies

Transfer must be migrated together with manager sale, purchase, opening stocktake, manual movements, and sale void/restore. Every writer must maintain the same nested guard protocol and candidate Firestore rules must validate post-transaction roll/movement consistency with `getAfter`. Do not deploy this transfer change or candidate rules alone. No merge or production change is authorized here.
