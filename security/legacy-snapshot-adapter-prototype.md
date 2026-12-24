# Legacy KAPP snapshot adapter prototype

Status: fixture-only, read-only prototype. Not loaded by the app and not connected to Firebase or production data.

## Input contract

The adapter accepts the exact collection names exposed by the legacy `KAPP.snap()` bridge:
`jobs`, `fabs`, `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, `stkg`, `mov`, `sal`, and `pur`.

All collections must be present. The legacy bridge exposes `jobs` as the `store.jobs` object map keyed by job ID; the adapter converts that map into records and verifies that any embedded `id` matches its map key. The other legacy collections are arrays. Every record must have a unique, non-empty `id` within its collection. Unknown or incomplete inventory, movement, sale, and ledger records fail closed.

## Projections

- `employee.collections`: operational records, employee-visible stock with purchase-cost keys removed, sale invoices with line-level historical cost removed, and customer account names. Purchase invoices and customer opening/payment ledger entries are not included.
- `managerFinance.saleCosts`: invoice/line IDs, quantities, sale prices, historical unit costs, discounts, and void state. External-sale lines may have an explicitly unknown cost; their revenue is retained, but profit is marked incomplete rather than inventing a cost.
- `managerFinance.customerLedger`: opening balances, invoice charges (net of discount), invoice-paid amounts, and separate customer payments. Customer names are normalized using the same Arabic/Unicode normalization rules as the legacy account module. Deleted-account tombstones suppress the account balance projection while preserving historical invoices.
- `managerFinance.purchases`, `rollCosts`, `materialCosts`, `legacySal`, and `legacyInventoryRecords`: manager-only historical source records/costs retained for later migration reconciliation.
- `managerFinance.inventory`: read-only roll balances calculated from opening meters, inbound/outbound movements, and non-void sales. Voided invoices do not consume stock.

Employee sale records retain `priceEdits` so the employee price-edit workflow can remain available. Historical purchase cost `c` is never included in the employee invoice-line projection.

## Safety properties and limitations

- The input is deep-cloned; the source snapshot is never mutated.
- No local storage, IndexedDB, Firebase, network, or production data is accessed.
- The adapter reports a source manifest containing counts and sorted record IDs for every legacy collection.
- Missing historical costs on inventory-backed sale lines, unknown movement types, missing roll references, duplicate IDs, and unclassified sales fail closed rather than silently dropping data. External-sale lines are the exception: unknown cost is preserved as unknown and profit is flagged incomplete.
- This is not yet a complete production migration: no real `KAPP.snap()` data has been read, no normalized adapter output has been reconciled against store data, and no store-scoped sync runtime consumes these projections.
- Before runtime integration, validate all legacy variants and edge cases (especially old records without `rid`, unusual sale types, deleted customer accounts, and any historic lines without `c`) using a user-approved backup copy, never by writing to production.
- Firestore rules, runtime auth, data paths, and the published app remain unchanged.
