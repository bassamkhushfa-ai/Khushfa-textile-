# Guarded nested roll balance proposal (development only)

Status: proposed and emulator-tested candidate; not deployed.

## Approved schema delta

For each new roll at `stores/{storeId}/inventory/{materialId}/rolls/{rollId}`, retain the existing fields and add:

- `available`: current available quantity, initialized to the opening quantity.
- `revision`: positive integer, initialized to 1.

The development candidate also stores `lastMovementId` to bind each balance update to exactly one immutable movement record. This is an audit-link field in the emulator proposal; it is not part of the currently published production rules and must be included in any later reviewed production-rules delta.

`open` remains the original opening quantity and is never changed by later movements.

## Transaction contract

- Opening roll: create roll with `open = available`, `revision = 1`, and empty `lastMovementId`. Do not create a second opening movement, which would double-count the opening amount.
- Subsequent movement: read the roll inside a Firestore transaction; compute the next available quantity; reject any result below zero; increment revision; write the roll update and immutable movement document in the same transaction.
- Movement ID: `{rollId}__r{nextRevision}`. The roll's `lastMovementId` points to that document.
- Movement shape remains the supplied production shape: `id,mid,rid,t,q,ts,d`. For `out`, quantity is positive and subtracted. For `in`, quantity is positive and added. For `adj`, signed quantity is added.
- Firestore transaction retries serialize competing updates to the same roll. The emulator test races two withdrawals whose combined quantity exceeds the opening balance and asserts only one can commit.

## Boundaries

- The new service and rules file are isolated development artifacts. The rules file is not referenced by Firebase Hosting or production deployment.
- The currently supplied production rules still reject `available`, `revision`, and `lastMovementId` on roll documents. No production rules or data were changed.
- The guarded adapter now has a development-only purchase transaction service. It reads the purchase ID, materials, rolls and private cost balances before writing; then atomically writes the purchase, inbound movement(s), guarded roll balance(s), and manager-private weighted-average cost(s). A newly purchased roll is created with `open = 0`, `available = purchased quantity`, `revision = 1`, and its inbound movement ID; this prevents counting the purchase twice.
- The purchase service rejects duplicate purchase IDs/movement IDs, missing materials, warehouse mismatch, malformed roll state, and any mismatch between current available quantity and private cost quantity. Existing-roll replenishment applies the approved weighted-average method.
- A separate manager-only development sale adapter now writes the production-shaped sales header and nested `lines`, guarded nested roll balances, immutable production-shaped movements, and manager-private weighted-average cost/profit in one transaction. It rejects duplicate invoice/line/finance/movement IDs, over-selling, mismatched private cost quantities, unsupported external lines, and discounts above the invoice total.
- The sale adapter currently supports inventory-backed retail/wholesale lines only. It does not yet integrate customer-account ledger entries, employee sale approval, invoice price edits, void/restore, transfers, or every legacy inventory writer. The supplied production rules do not yet define the account-entry/private-finance delta required for these workflows.
- This adapter still does not port transfers or every legacy inventory writer to this nested-roll transaction contract.
- The existing sale/purchase services still use candidate collections such as `rollBalances` and `stockMovements`; do not enable them against production on the strength of these tests.
- Historical invoices, balances, purchases, and movements are not imported. The approved workflow remains a fresh manual stocktake.

## Emulator test coverage

`tests/stores-roll-balance-guard.rules.test.mjs` verifies opening quantity initialization, inbound/outbound/signed adjustment, immutable movements, authorization, tamper rejection, insufficient stock, concurrent withdrawals, new-roll purchase creation, existing-roll replenishment, and private-cost access restrictions. `workers/employee-gateway/test/stores-production-stock-purchase.test.mjs` verifies the purchase transaction adapter and weighted-average calculations with a transaction harness. `workers/employee-gateway/test/stores-production-sale.test.mjs` verifies nested sale headers/lines, guarded balance deductions, immutable movement shape, cost/profit updates, repeated-line aggregation, over-selling rejection, and manager-only access. The emulator suite also exercises the nested sale transaction against the isolated candidate rules.

The emulator rules are a focused proposal for this contract, not a verbatim copy of the complete production ruleset. Before any production change, reconcile this delta against the full deployed rules and test all existing membership, catalog, sales, account, and finance permissions.

 
## Canonical catalog development contract

- Group definitions are immutable manager-created documents at
  `stores/{storeId}/materialGroups/{groupId}`.
- Material names, group identity, meter unit and wholesale/retail prices are
  immutable manager-created documents at `stores/{storeId}/materials/{materialId}`.
- Catalog creation does not create or import any stock.
- Opening stocktake requires a matching active catalog material and group,
  then creates `inventory/{materialId}`, nested guarded rolls and private
  weighted-average costs atomically.
- The isolated emulator rules now cover group/material creation and validate
  that an inventory material's group/name/number match its catalog metadata.
- These remain development-only candidate rules. No production rules or live
  Firebase data were changed.
