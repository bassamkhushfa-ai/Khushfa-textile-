# Sale Ledger V3 — Structural Redesign (Development Only)

## Decision status

This is a new architecture experiment on `feature/sale-ledger-v3`, based on the latest V2 development branch. It is **not production-ready**. It must not be merged to `main`, deployed, or used to migrate live data without a separate explicit approval.

The V2 approach is stopped: it writes one sale document plus one update for every affected roll, and its Firestore Rules still exceed the 1,000-expression request budget in the four-line/two-roll emulator case. Do not continue tuning the same V2 helper chain.

## Root architectural change

### V3 proposal: partitioned stock state

Introduce a new canonical stock-state collection:

`workspaces/{workspaceId}/stockPartitions/{partitionId}`

A partition contains a bounded set of roll balances, keyed by stable roll ID. A partition is scoped by inventory item and warehouse (or a deterministic sub-partition when the roll count requires it). Each roll entry contains only operational fields needed to sell safely, such as `quantity`, `warehouse`, and a stable roll identifier. No purchase cost, margin, or profit is stored in employee-readable stock state.

An employee sale transaction will:

1. Read the canonical sale document ID to handle retries/collisions.
2. Read each distinct stock partition touched by the invoice (not each roll document).
3. Validate quantities and aggregate repeated invoice lines by roll in application code.
4. Write one immutable canonical sale document containing safe invoice data and the exact stock deltas.
5. Update each affected stock partition once, applying all roll deltas inside that partition.
6. Commit the sale and all partition updates in one Firestore transaction.

The number of stock-state writes becomes the number of distinct partitions, not the number of invoice lines or rolls. Four invoice lines touching two rolls in the same item/warehouse partition should require one partition update, not two roll updates. Repeated lines against the same roll are aggregated before writing.

## Security model to prove before integration

The emulator proof must establish all of these without exceeding expression or document-access budgets:

- A sale is accepted only if every declared partition update is present in the same transaction.
- A partition update is accepted only if it matches exactly the deltas declared by the same actor's after-state sale document.
- No undeclared roll quantity can be changed.
- No sale can be created without its required stock-state changes.
- Quantities cannot become negative.
- Sale IDs are immutable and idempotent; a reused ID with a different payload is rejected.
- Employees can read only safe operational inventory and cannot read costs, profit, or customer-credit balances.
- Employees cannot alter partition metadata or add arbitrary roll entries.
- Owners retain access to the complete business data.
- Disabled employees, unauthenticated users, and cross-workspace users are denied.

Avoid repeated cross-document checks. Each sale and partition rule should perform only the checks required for its own side of the atomic invariant. The exact Firestore expression count and document-access-call count must be captured in emulator logs.

## Boun​ded document size

Firestore documents have a 1 MiB limit. A single unbounded map of every roll is not acceptable. Partitions must be bounded and deterministic. The prototype must test:
- normal partition size,
- the configured maximum roll count,
- a near-limit serialized document,
- a sale that touches multiple partitions.

If a partition approaches the size ceiling, split it deterministically (for example by stable roll-ID bucket) before production. Do not silently truncate roll entries.

## Compatibility and migration safeguards

The current app uses legacy inventory data under `users/{uid}` and local `KAPP.snap()/applyRemote()`. The current workspace employee modules are not yet integrated with this app data path.

Therefore:
- V3 must initially run against isolated emulator fixtures only.
- Existing `inventory/{itemId}/rolls/{rollId}` records remain untouched.
- No automatic migration, overwrite, or delete is permitted.
- A later migration plan must be read-only first, compare record counts and quantities, create a recoverable backup, and require explicit owner approval.
- The application must not read a mixture of legacy roll balances and V3 partition balances for the same workspace after cutover; it needs an explicit versioned source-of-truth switch.
- Purchases and stock additions must eventually update the same partition model atomically. Do not integrate sales alone into a live shared inventory until purchase intake and opening balances have a compatible design.

## Prototype gates

1. Build a minimal emulator-only V3 rules fixture and adapter independent of the existing V1/V2 sale validators.
2. Prove four lines / two rolls / one partition succeeds.
3. Prove four lines / two rolls / two partitions succeeds.
4. Prove repeated lines for one roll aggregate to one balance update.
5. Prove missing partition update, extra roll mutation, negative quantity, forged sale, and private-field injection are denied.
6. Prove identical retry succeeds idempotently and payload collision fails.
7. Capture expression and access-call budgets. A passing result must include actual run logs and counts.
8. Only after the proof passes, design the safe purchase path and app adapter, then review compatibility and migration.

## Explicit non-goals

- No changes to `main`.
- No merge of PR #10.
- No production Firestore Rules deployment or Firebase writes.
- No edits to live user records or local application data.
- No removal of V1/V2 compatibility code until a separately reviewed replacement exists.
