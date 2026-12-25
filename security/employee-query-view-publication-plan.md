# Employee query-view publication plan

Status: pure manager-side publication prototype. No Firebase writes, app runtime integration, production rules changes, migration, merge, or deployment.

## Why this layer exists

Firestore does not filter arbitrary collection query results through document rules. Employee reads therefore use dedicated stores/{storeId}/employeeViews/... trees rather than unbounded queries over source collections.

## Publication mapping

- Sale headers -> employeeViews/sales/items/{saleId}
- Sale lines -> employeeViews/sales/items/{saleId}/lines/{lineId}
- Sale price history -> employeeViews/sales/items/{saleId}/priceEdits/{editId}
- Inventory materials -> employeeViews/inventory/items/{materialId}
- Inventory rolls -> employeeViews/inventory/items/{materialId}/rolls/{rollId}
- Stock movements -> employeeViews/movements/items/{movementId}
- Customer identities -> employeeViews/customerAccounts/items/{customerId}

The planner reuses the strict legacy-to-flat document adapter, rejects unknown paths and fields, rejects nested values, and emits only exact allowlisted documents. Purchases, supplier balances, customer ledgers, opening balances, cost fields, and profit fields are not part of the publication map.

## Write semantics

- Ordinary view documents use set so manager refreshes can update current operational projections.
- Price history uses create only. Existing history must never be overwritten; candidate Firestore rules also deny update/delete.
- The result is a non-executing plan (executed: false). It is not a Firebase writer and must not be presented as live synchronization.

## Remaining integration work

1. Implement a manager-only Firestore publisher with verified manager membership and atomic batching.
2. Test publish permissions, overwrite rejection for price history, inactive-member denial, and schema enforcement in Emulator.
3. Add a reconciliation/update policy for removed source records without deleting audit history.
4. Wire the publisher to the manager runtime only after a separate review of source snapshots and write call sites.
5. Keep employee read adapter on the isolated view paths.