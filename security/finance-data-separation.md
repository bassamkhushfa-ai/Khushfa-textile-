# KHUSHFA finance-data separation

Status: implementation design on `feature/employee-invitations-phase2` only.
This document does not change runtime behavior, Firebase configuration, deployed rules, or production data.

## Security objective

An employee must be able to read and create/update the operational data needed for sales, while never receiving purchase costs, supplier purchase invoices, or profit calculations from Firestore. Hiding fields in the UI is not a security boundary: Firestore rules authorize whole documents, not individual fields.

## Current data findings

The current client stores these collections under `users/{uid}/{collection}/{id}` and syncs each record as JSON in field `d`:

- `stk`: materials and rolls. Material documents include `buy`, and each roll includes `buy`; the same objects also contain public fields such as name, group, sale prices, warehouse and roll identity.
- `pur`: purchase invoices. Each line contains `buy`, supplier and purchase details.
- `sal`: mixed records. It contains sales invoices as well as customer-account records, opening balances, payments and account-deletion markers. Sales invoice lines contain historical purchase cost in `c`; reports and invoice profit calculations read it.
- `mov`: stock movements; operational quantity history.
- Sales invoice `priceEdits` records old/new sale prices and timestamps. These are not purchase-cost fields and should remain visible to the employee if price editing remains available.
- Purchase creation updates `stk`, `mov`, and `pur` together. Sale creation updates `sal` and `mov`. These relationships must remain consistent.

## Target document layout

Under a single store namespace:

- `stores/{storeId}/sales/{saleId}`: employee-readable sale invoice projection. Contains customer, date, invoice number, kind, quantities, sale prices, discounts, paid amount, status/void marker, and sale-price edit history. It MUST NOT contain `c`, purchase-cost fields, profit, or private finance references that reveal values.
- `stores/{storeId}/privateFinance/sales/{saleId}`: manager-only finance companion. Contains per-line historical unit cost keyed by stable line identity (prefer line id; legacy fallback is deterministic `mid|rid|lineIndex`), external-item marker where needed for calculation, cost currency/rate metadata, and any manager-only derived totals. Keep historical cost immutable when later stock purchase prices change.
- `stores/{storeId}/inventory/{materialId}`: employee-readable operational projection: material/roll ids, names, group, quantities/warehouse metadata and sale prices. No `buy` fields.
- `stores/{storeId}/privateFinance/inventory/{materialId}`: manager-only purchase prices for material and each roll, keyed by material/roll id.
- `stores/{storeId}/purchases/{purchaseId}`: manager-only purchase invoices, including supplier and line buy prices. No employee read.
- `stores/{storeId}/movements/{movementId}`: operational stock movement records only; verify every movement writer and reader before moving this collection.
- Customer accounts and ledger events must be classified by type before migration. Keep customer names, balances, opening balances, payments and invoice references available to the screens that need them, but do not put sale-line cost or profit into employee-readable documents. Do not blanket-move the entire mixed `sal` collection.

The exact collection names can be adjusted to match the final rules candidate, but public and private records must be separate Firestore documents. A private map nested inside a public document is NOT acceptable.

## Role-specific client behavior

1. Resolve the authenticated user's active store membership and role before attaching store listeners.
2. Both roles subscribe only to operational projections they need.
3. Manager additionally subscribes to private finance and purchase documents.
4. Employee clients must never subscribe to, download, cache, or merge private finance documents. UI hiding alone is insufficient.
5. The manager's local view may merge public invoices with finance companions in memory for existing profit reports and cost views. Employee state must remain cost-free.
6. Employee sale-price edits update only the public invoice fields and `priceEdits`; they must not read or overwrite the private finance companion.
7. Reports must be split: employee operational reports exclude purchase costs/profit; manager reports calculate profit from private historical costs.

## Migration and compatibility requirements

- Do not overwrite or delete any `users/{uid}/...` source records during migration.
- First take a verified backup/export and record counts and stable ids for all affected collections.
- Migration must be resumable and idempotent. Write target documents with stable ids and a migration version; rerunning must not duplicate sales, payments, movements, or stock.
- For each sale, write the public projection and private finance companion atomically where practical. Validate line counts, quantities, sale totals, cost totals, void state, customer linkage and historical price-edit history.
- Split inventory records without changing material ids, roll ids, opening quantities or movement references.
- Keep old records read-only until manager and employee test accounts both pass reconciliation.
- Do not enable the new Firestore rules or route production clients to the new store path until emulator tests, migration dry-run checks and explicit user approval pass.

## Required tests before rollout

1. Employee can list/read operational inventory and sales, create a sale, void/restore according to the agreed permission, and edit saved sale prices.
2. Employee cannot read private finance, inventory purchase costs, purchase invoices, supplier data, or profit reports; verify with actual Firestore permission-denied tests, not just UI assertions.
3. Manager can read all public and private projections and existing reports reconcile to the legacy data.
4. Customer account creation, opening-balance edit, payment, deletion marker, and account balance calculations still work.
5. Purchase entry updates private costs and operational stock/movement records without exposing supplier or buy-price data to employee listeners.
6. Offline persistence and multi-device conflict handling do not cache private finance in an employee session or overwrite manager-only records.
7. Legacy data remains intact and backup restore remains compatible.

## Immediate implementation sequence

1. Build and test pure projection/splitting functions against representative legacy records.
2. Add role-aware sync listeners and separate public/private collections without changing the current production path.
3. Add a dry-run migration/report tool that writes nothing by default.
4. Add emulator rules tests for manager and employee.
5. Only after explicit approval, run a controlled migration and switch the test environment.
