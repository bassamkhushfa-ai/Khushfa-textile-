# Employee direct-sale integration trace — 2027-01-02

Scope: static source review on `feature/employee-spark-sale-requests-clean`. This is not a production Firebase rules inspection, runtime test, or live deployment check. No application behavior or production configuration was changed.

## Confirmed startup path

1. `index.html` loads `js/secure-startup.js` as the authenticated application gate.
2. After verified membership discovery, `startEmployeeApp()` builds a frozen employee session with `role: "employee"` and `storeId` set to the membership workspace.
3. Employee startup imports only `stores-production-sale-price-edit-firestore.mjs` as its sales-related adapter, exposes the Firebase context, then loads:
   - `js/employee-app.js`
   - `js/employee-request-history.js`
   - `js/employee-invoice-prices.js`
4. It does not import or instantiate `stores-production-deployed-sale.mjs`, sale reversal, stock purchase, stock movement, or warehouse transfer adapters for the employee session.

## Current employee UI behavior

- `js/employee-app.js` first constructs a catalog + sale-request form, but then replaces the entire root content and returns early.
- The final visible state explicitly says the employee catalog and sale requests are not enabled because the deployed Firestore rules do not currently authorize those reads/writes.
- The price editor is then loaded separately by `js/employee-invoice-prices.js`.
- That editor reads `stores/{storeId}/sales` and nested `lines`, then invokes the employee-capable price-only adapter.
- Price edit adapter allows verified `manager` or `employee` sessions. It changes one line price and writes a corresponding `priceEdits` audit document in one transaction. It does not touch stock, invoice header, customer balance, or private finance.
- A linked credit invoice is explicitly rejected by the price-edit adapter until an atomic customer-account ledger adjustment exists.

## Direct-sale gap

The deployed-schema sale adapter `stores-production-deployed-sale.mjs` validates a manager session only. Its `postSale()` also rejects a non-empty `customerKey` because this adapter does not implement the customer-account ledger transaction. The employee startup path does not load this adapter.

Therefore the current employee experience is **not** direct employee sale. It is currently a price-edit-only experience; the catalog/request UI is intentionally disabled in the final employee app module. Do not treat the existence of a sale-request adapter or the manager sale adapter as evidence that an employee can complete a sale.

## Separate legacy manager path

`js/measurement-app.js` contains local UI handlers for material, purchase, movements, transfer, sale, and invoice state. Its functions call `window.__ksStockMetadataAtomic`, `__ksMovementAtomic`, `__ksPurchaseAtomic`, `__ksWarehouseTransferAtomic`, and `__ksSaleAtomic` and fail closed when those bridges are missing. The purchase handler still dispatches to `skPurchaseSaveLegacy()` unless `window.KHUSHFA_STOCK_LEDGER_CUTOVER === true`.

The inspected primary manager startup path does not load `js/measurement-app.js` or `js/firebase-sync.js`; it loads `js/manager-app.js` and its manager modules instead. The warehouse mode is a separate startup path and retains legacy local-storage behavior. Do not infer the runtime value of the cutover flag in any deployed browser from this source inspection.

## Implementation sequence required

1. Decide and document the supported manager/warehouse entry points; prevent any reachable local-only stock writer from changing the canonical inventory.
2. Define one deployed-schema sale transaction contract with material-level serialization, immutable movements, private cost update, idempotency, and optional customer-account ledger entries.
3. Implement a separate employee authorization adapter or a role-aware factory with verified active membership. Employee writes must not read/write private cost or profit data except through a trusted server-side transaction boundary; the client must not be granted private finance read access.
4. Integrate the employee UI with catalog reads and direct sale posting. Remove manager-approval request flow as the primary path because the approved business policy is employee-direct sale.
5. Preserve the existing price-only edit audit, and extend its transaction to update customer account balances atomically for credit invoices before allowing those edits.
6. Verify Firestore production rules and emulator tests before enabling any new path. Do not edit production rules or deploy without explicit authorization.

## Required negative and concurrency tests

- Employee can post a cash sale directly without manager approval.
- Employee cannot buy stock, create/adjust/transfer/archive rolls, or access purchase cost and profit.
- Employee sale and manager sale serialize against the same material transaction document.
- Employee sale vs purchase, adjustment, transfer, void, and restore concurrency.
- Cash sale and credit sale both reconcile invoice totals and stock exactly once on retry.
- Credit sale writes invoice + account ledger entry + balance update atomically.
- Employee price edit creates immutable audit record; credit invoice price edit also adjusts debt atomically or fails closed.
- Inactive employee, wrong store, unverified email, malformed line, duplicate sale ID, missing roll, stale balance, and unavailable rules all fail closed.

## Status

This document records an integration gap; it does not implement employee direct sale. PR remains draft. No merge, production rules change, or Hosting deployment is part of this work.
