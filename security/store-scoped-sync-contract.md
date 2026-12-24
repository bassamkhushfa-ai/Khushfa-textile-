# Store-scoped sync contract prototype

Status: design/prototype only. This file and `js/store-sync-contract.js` are not loaded by the production app and do not authorize any Firestore request.

## Path contract

A verified session is expected to contain `uid`, `storeId`, `role`, `membershipActive: true`, and `emailVerified: true`. The prototype fails closed if any required condition is absent.

Operational collections are scoped to one store and shared by its active manager and employees:

- `stores/{storeId}/sales/{saleId}` — public invoice header only; line arrays are rejected.
- `stores/{storeId}/sales/{saleId}/lines/{lineId}` — public line projection, independently checked for forbidden purchase-cost/profit fields.
- `stores/{storeId}/inventory/{materialId}` — public stock projection; embedded roll maps are rejected.
- `stores/{storeId}/inventory/{materialId}/rolls/{rollId}` — public roll projection, independently checked for purchase-cost fields.
- `stores/{storeId}/movements/{movementId}` — operational stock movements, after classification.
- `stores/{storeId}/customerLedger/{entryId}` — customer balances and payments, subject to a separate field-level privacy review.
- `stores/{storeId}/jobs/{jobId}` — operational measurement/job records, subject to photo and personal-data isolation.

Manager-only collections:

- `stores/{storeId}/privateFinanceSales/{saleId}` — historical line costs, profit and finance metadata.
- `stores/{storeId}/privateFinanceInventory/{materialId}` — purchase costs for materials/rolls.
- `stores/{storeId}/purchases/{purchaseId}` — purchase invoices and supplier costs.

The employee contract may construct paths only for the operational allowlist. It rejects private collection access. The candidate rules also reject embedded `lines` and `rolls` arrays so that each line/roll can be authorized and checked as its own document. The manager contract may construct both operational and private paths.

## Important security boundary

This module only validates an in-memory session descriptor and builds path strings. It is not a security boundary: a modified client can bypass it. Firestore Security Rules must independently verify authenticated UID, verified email, active membership, store ID, role, allowed collection, and forbidden financial fields on every read/write. Do not rely on hidden UI or this JavaScript check.

## Legacy data and migration

- Keep all existing `users/{uid}/...` documents intact and readable by the current production path until a separately approved migration.
- Do not copy, delete, overwrite, or dual-write legacy data from this prototype.
- Preserve sale-line historical cost snapshots and price-edit history in private finance companions.
- Preserve customer ledger records, roller-job records, and unknown legacy `sal` records without guessing their classification.
- A migration must be resumable/idempotent and compare document IDs, counts, quantities, invoice totals, customer balances, and historical profit before cutover.
- Do not enable persistent Firestore cache for mixed manager/employee identities until cache isolation is proven; employee offline access must not expose manager finance data.

## Not implemented yet

No Firebase SDK adapter, listeners, transactions, write operations, membership lookup, migration, local cache adapter, or runtime integration is included. No production files or Firebase rules were changed.
