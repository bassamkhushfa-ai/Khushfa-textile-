# Nested roll guard migration status — 2027-01-02

Status: development-branch audit only. This document does not authorize production rules changes, production data changes, merge, or deployment.

## Exact revision reviewed

- Pull request: #36
- Branch: `feature/employee-spark-sale-requests-clean`
- Reviewed HEAD: `c7e351c087ce4c58088c467c232302e33f069c27`
- PR state at review: open, draft, not merged, base `main`.

## Current implementation facts

The following deployed-schema adapters import the shared batch guard planner and now write guarded roll fields:

- `stores-production-deployed-stock-movements.mjs`: plans one roll transition and updates `available`, `revision`, and `lastMovementId` with the movement and private cost document.
- `stores-production-deployed-warehouse-transfer.mjs`: plans source and destination transitions together and updates both roll documents with both transfer movements and the private cost document in one transaction.

The following deployed-schema writers still use the ledger/private-cost serialization path and do not yet update the nested roll guard tuple:

- `stores-production-deployed-sale.mjs`
- `stores-production-deployed-sale-reversal.mjs`
- `stores-production-deployed-stock-purchase.mjs`
- `stores-production-deployed-opening-stocktake.mjs`

The source comments and the earlier migration matrix contain descriptions that predate the manual-movement and warehouse-transfer guard edits. Those descriptions must not be treated as current code facts without checking the exact revision.

## CI evidence and limitation

Workflow run `53250149773` completed successfully, including all 92 listed test steps. Its previously recorded tested head was `bd45d79375113edaeb85f3b641bde65529715503`, not the reviewed HEAD `c7e351c087ce4c58088c467c232302e33f069c27`.

A commit-specific lookup for pull_request and push runs on `c7e351c087ce4c58088c467c232302e33f069c27` returned no workflow runs at the time of this audit. Therefore the successful run does not certify the current HEAD.

## Release blockers

1. Do not leave a mixed writer protocol enabled: some adapters update roll guard fields while sale, reversal, purchase, and opening stocktake do not.
2. The production Firestore rules source is not present as an authoritative repository file; the candidate rules are not proof of production compatibility.
3. The candidate roll-guard rules must be checked against every actual transaction batch and must preserve manager-only private-cost access.
4. The current guard protocol still needs a transactionally defensible history/bootstrap and concurrency design across all writers, not merely a pre-transaction query followed by reads of discovered movement documents.
5. Sale and reversal must migrate together, preserving invoice lines, exact historical cost reversal, idempotency, and all-or-nothing stock transitions.
6. Purchase (existing and new rolls) and opening stocktake must join the same protocol before the guard is considered store-wide.

## Next safe development sequence

1. Keep PR #36 open and draft.
2. Run CI against the exact current HEAD before further code changes.
3. Reconcile and update stale migration documentation/comments to reflect the two partially migrated writers.
4. Design and test a shared transaction coordinator/serialization invariant that can safely cover all writers and bounded history; do not infer completeness from a pre-transaction movement query.
5. Migrate sale and void/restore together, then purchase and opening stocktake, with emulator tests on the exact batches and rules.
6. Only after every writer and candidate rule is aligned should a separate production compatibility review be prepared.

No production Firebase rules, production data, Hosting deployment, or PR merge was changed by this audit.
