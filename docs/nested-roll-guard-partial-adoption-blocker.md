# Nested roll guard partial-adoption blocker

Date: 2027-01-02
Branch: `feature/employee-spark-sale-requests-clean`
Reviewed HEAD: `bd45d79375113edaeb85f3b641bde65529715503`

## Status

The nested-roll guard is only partially wired into the deployed-schema adapters. This document is a development-branch engineering gate, not a production change or deployment authorization.

The candidate rules file `security/firestore.stores-roll-balance-guard.rules` explicitly permits the roll tuple `available`, `revision`, and `lastMovementId` and validates corresponding movement transitions. The currently deployed production rules/schema previously supplied by the owner do not establish that these fields are allowed. The candidate rules are not configured for deployment by the main-branch `firebase.json`, which currently configures Hosting only.

## Writer status at reviewed HEAD

| Writer | Stock history / cost path | Guard tuple behavior | Status |
|---|---|---|---|
| Deployed manual movement | Existing `inventory/{materialId}/rolls/{rollId}`, `movements`, per-material private cost | Plans and updates roll guard tuple | Candidate-only until production rules and legacy-roll bootstrap are reconciled |
| Deployed warehouse transfer | Same deployed paths; both legs in one transaction | Plans and updates source and destination roll tuples | Candidate-only until production rules and legacy-roll bootstrap are reconciled |
| Deployed sale | Deployed invoice header, nested lines, immutable movements, private cost | Does not update guard tuple | Not yet unified with guard writers |
| Deployed sale void/restore | Deployed invoice header, nested lines, immutable reversal movements, private cost | Does not update guard tuple | Not yet unified with guard writers |
| Deployed purchase | Deployed purchases, rolls, movements, private cost | Does not update guard tuple | Not yet unified with guard writers |
| Deployed opening stocktake | Creates material, roll documents and private cost baseline | Does not initialize guard tuple | Not yet unified with guard writers |
| Employee direct-sale path | Separate experimental/candidate flow | Not yet proven to share one production-compatible coordinator contract | Not enabled for production |

## Blocking invariants

1. **No mixed writer protocol.** A roll must not be changed by some writers using the guard tuple and other writers relying only on movement history/private-cost serialization. Sale and void/restore are a critical pair and must migrate together.
2. **Legacy roll bootstrap is unresolved.** Existing production roll documents do not necessarily contain the complete guard tuple. The candidate update rule currently expects a pre-existing integer revision when validating a roll update. A helper that can read a legacy roll does not by itself make the corresponding Firestore update rule permit the first guarded write.
3. **Opening stocktake must establish the baseline.** New opening rolls need a defined initial tuple; existing rolls need a separately controlled migration. Do not silently add fields through ordinary sale or adjustment transactions.
4. **Purchase and transfer must share the same serialization contract.** New purchased rolls, existing-roll receipts, manual adjustments, and both sides of a transfer must update the same canonical state atomically.
5. **History queries need a safe concurrency argument.** Re-reading query results inside a transaction does not prove the query was a complete historical snapshot. Any coordinator must use a shared transactionally read/write serialization document or a bounded migration barrier and must fail closed on ledger/cost mismatch.
6. **Cost remains private.** The employee path must never write or read purchase-cost/profit documents. Manager-only cost changes must remain atomic with stock movements.
7. **The production rules source is not in this repository's deployment configuration.** Candidate Emulator success cannot be treated as production compatibility.

## Verified CI for this reviewed HEAD

GitHub Actions run `53250149773` completed with conclusion `success` on the exact reviewed SHA `bd45d79375113edaeb85f3b641bde65529715503`. The job completed all 92 test steps, including the deployed-schema manual-movement and warehouse-transfer adapter tests.

This is evidence for the tested candidate code and test rules only. It is not a live Firebase test and does not prove the deployed production rules will accept the writes.

## Required sequence before any production enablement

1. Keep the current partial guard writes isolated to the development branch.
2. Define the canonical roll tuple, operation idempotency record, and migration-state barrier.
3. Add a manager-reviewed, read-only preflight for every existing roll; no automatic bootstrap if history or cost does not reconcile.
4. Migrate opening stocktake and purchase/new-roll creation to initialize the tuple consistently.
5. Migrate sale and void/restore together, preserving nested invoice-line and immutable movement schema.
6. Migrate manual movements and both sides of warehouse transfer to the same coordinator.
7. Migrate employee direct sale to that same contract while retaining direct posting (no manager approval per invoice) and keeping costs/profits inaccessible.
8. Run the complete Emulator suite against a faithful copy of production rules plus a separately reviewed candidate delta, then test concurrency and idempotent retries on the exact commit.
9. Only after explicit owner approval consider any production rules change, migration, merge, or Hosting deployment.

## Release boundary

PR #36 must remain open and draft. Do not merge it, publish to `main`, deploy Hosting, change production Firestore rules/data, or enable the candidate writers against production without the owner's explicit approval.
