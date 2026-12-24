# Legacy collection mapping review — employee/store sync

Status: review artifact only. No runtime code, Firebase rules, production data, or local storage is changed.

## Mapping inventory

The source is the twelve collections returned by the existing `KAPP.snap()` contract. The target names below are proposed logical destinations under `stores/{storeId}`; they are not yet authorized write paths.

| Legacy source | Proposed operational destination | Manager-only companion | Review notes |
|---|---|---|---|
| `jobs` | `jobs/{jobId}` | none identified | Source is an object map keyed by job ID; preserve key and embedded ID exactly. Photo references need separate identity-scoped storage review. |
| `fabs` | `fabrics/{id}` | none identified | Fabric catalog; verify whether records contain purchase/valuation fields before employee projection. |
| `cats` | `categories/{id}` | none identified | Category/group catalog; preserve references from materials and invoices. |
| `whs` | `warehouses/{id}` | none identified | Warehouse definitions; preserve IDs and labels. |
| `whf` | `warehouseFabrics/{id}` | none identified | Meaning and relationship to `whs`/`fabs` must be confirmed from live schema before implementation. |
| `inv` | `inventoryGroups/{id}` | none identified | Group-level inventory catalog; inspect references and embedded aggregates. |
| `invg` | `inventoryGroupDetails/{id}` | none identified | Group detail records; exact relationship to `inv` must be verified. |
| `stk` | `inventory/{materialId}` and `inventory/{materialId}/rolls/{rollId}` | `privateFinanceInventory/{materialId}` and private roll-cost records | Split material and roll records. Employee projection must omit all purchase-cost fields. Roll IDs and warehouse IDs remain stable. |
| `stkg` | `inventoryGroups/{id}` or a separately reviewed stock-group collection | none identified | Do not merge with `inv` until IDs, references, and UI usage are traced; names alone are insufficient. |
| `mov` | `movements/{movementId}` | none identified | Preserve movement type, quantity, material/roll/warehouse references, reversals, and void state. Reject unknown movement types. |
| `sal` | `sales/{saleId}`, `sales/{saleId}/lines/{lineId}`, and `customerLedger/{entryId}` | `privateFinanceSales/{saleId}`, `accountControlRecords/{id}` | Mixed source: invoices, customer account records, opening balances, payments, deletions. Classify every record; never silently drop unknown types. Keep historical line cost and profit only in manager companion. Employee sale lines retain sale price and approved price-edit history. |
| `pur` | no employee destination | `purchases/{purchaseId}` | Purchase invoices and supplier costs are manager-only. Do not expose through employee listeners or projections. |

## Non-negotiable projection rules

1. Preserve every source record ID. Do not generate replacement IDs for migration.
2. Keep the original twelve source collections intact until a separately approved cutover and rollback window.
3. Treat `sal` as a mixed collection, not a single invoice collection. Classify account records and invoice records explicitly; fail closed on unknown types.
4. Split `stk` into material headers, roll documents, and manager-only cost companions. Do not store an embedded roll array in a document whose rules cannot independently validate each roll.
5. Keep `pur`, purchase cost, historical cost snapshots, and profit outside employee-readable paths.
6. Customer balances require an explicit privacy review: employees may need operational balances, but opening entries and ledger details should not be exposed until approved.
7. Do not use the proposed mapping as a live sync contract until every source field and reference has been traced in the actual application code and Firestore emulator rules cover every destination.

## Blocking schema questions

- Exact field/reference semantics for `fabs`, `whf`, `inv`, `invg`, and `stkg` have not yet been proven from all writers and readers.
- Whether jobs contain personal/customer data or photo references requiring a restricted projection is not yet fully established.
- The current store sync contract allowlist does not yet include all proposed destinations.
- The current runtime still starts the legacy application before authentication and uses `users/{uid}`; no store-scoped adapter is wired.
- Persistent Firestore cache isolation across manager and employee identities remains unproven.

## Acceptance gate before implementation

For each source collection, trace every read and write call site, document the complete field schema and references, add fixtures for representative and edge records, test employee and manager projections, and run emulator tests for both allowed and denied reads/writes. Then update the mapping only from verified evidence.

This document is not a migration, does not read live data, and does not authorize runtime integration, rules changes, PR creation, merge, or deployment.
