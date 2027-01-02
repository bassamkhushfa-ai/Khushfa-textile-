# Nested roll guard planner review — 2027-01-02

Status: source-level design review on development branch. No runtime code, Firestore rules, production data, merge, or deployment changed by this review.

Reviewed revision: `268e1580025cc9cd8f3adbce0e76f84ef064effa`.

Reviewed files:
- `workers/employee-gateway/src/stores-production-nested-roll-guard.mjs`
- `workers/employee-gateway/src/stores-production-nested-roll-guard-batch.mjs`
- current manual-movement and warehouse-transfer adapters.

## Findings

### 1. Last movement membership is weaker than latest-movement validation

`readNestedRollGuard` checks that a non-empty `lastMovementId` occurs somewhere in the caller-supplied `movements` array. It does not prove that this ID is the chronologically/latest committed movement for that roll. A stale guard could pass if its old movement remains in the supplied history and the caller does not independently prove history completeness/order.

Required resolution:
- Define an authoritative movement ordering/sequence invariant, or validate the guard against a transactionally protected per-roll head.
- Test stale-but-present last movement IDs and out-of-order histories.

### 2. Completeness and bounds of movement history are caller assumptions

The pure helper accepts caller-provided `history` and `ledgerAvailable`. It validates the identities of supplied history entries and guard balance equality, but it cannot establish that the supplied set is complete, transactionally consistent, or within a safe bound.

Required resolution:
- Define how every writer obtains a complete bounded history snapshot.
- Do not treat an outside-transaction query followed by transaction reads of only discovered refs as proof that no movement was inserted after the query.
- If Firestore cannot guarantee the needed snapshot/phantom protection, introduce a serialization document/sequence or another transactionally read-and-written per-roll lock/head that every stock writer must update.
- Reject oversized or incomplete history; never silently proceed with a partial ledger.

### 3. Guard tuple alone is not yet a proven serialization protocol

The roll tuple is only protective if every competing stock writer reads and advances the same serialization point in one transaction. Current writer migration is incomplete: manual movements and transfer have guard writes, while sale, reversal, purchase, and opening stocktake still use the prior ledger/cost serialization model.

Required resolution:
- Migrate all writers to the same per-roll serialization protocol before relying on it.
- Keep sale and void/restore atomic with their invoice, movements, and private cost ledger.
- Ensure purchase and opening-stock creation initialize/advance the same protocol.
- Ensure both sides of transfer commit atomically.
- Add concurrency tests for sale-vs-sale, sale-vs-purchase, sale-vs-adjustment, and transfer-vs-sale.

## Required tests before accepting the helper as canonical

1. A stale lastMovementId that is present in history but is not the actual latest movement must fail.
2. Reordered history must not change the result or allow stale state.
3. Missing movement, duplicate movement, malformed movement, and oversized history must fail before writes.
4. Concurrent transactions targeting the same roll must serialize or one must fail/retry against the new head.
5. Two writers that begin from the same old state must never both commit a transition from that state.
6. A legacy bootstrap must have a defensible complete-history guarantee; otherwise it must require explicit manager-controlled initialization.
7. Every adapter's exact transaction batch must be checked against candidate Firestore rules, including private-cost isolation.

## Decision

Do not add more roll-field writes to additional adapters until the serialization/head and history-completeness design is settled. In particular, do not migrate sale/reversal by simply copying the current helper calls into those adapters.

Next engineering task: design a per-roll serialization/head contract that works with the deployed schema and candidate rules, then implement and test it in a small isolated adapter test before migrating the remaining writers.

No production change or release approval is implied.
