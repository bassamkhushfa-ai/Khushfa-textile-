# Production Firestore compatibility audit

Date: 2026-12-30  
Scope: read-only comparison of the development candidate rules with the production Firestore schema previously supplied for project `khushfa-textile`.

## Decision

**Do not deploy the candidate rules file as-is. Do not enable the new stores-native write services against production yet.**

The candidate schema and the supplied production schema are materially different. The current development emulator tests prove the candidate rules against the candidate services; they do not prove compatibility with production.

No production data migration is planned or required. The owner intends to perform a fresh stocktake and enter opening stock manually. Historical invoices, old stock balances/rolls, movements, and old customer-account balances are not to be migrated. This does not remove the need to preserve the production document schema and access controls for the new writes.

## Path-level differences

| Concern | Production schema previously supplied | Development candidate | Compatibility |
|---|---|---|---|
| Roll stock | `stores/{storeId}/inventory/{materialId}/rolls/{rollId}` | `stores/{storeId}/rollBalances/{materialId|rollId}` | Incompatible path and document identity |
| Stock movements | `stores/{storeId}/movements/{movementId}` | `stores/{storeId}/stockMovements/{movementId}` | Incompatible collection |
| Sales lines | `stores/{storeId}/sales/{saleId}/lines/{lineId}` | Embedded `lines` array and `linesByMovementId` on sale document | Incompatible storage model |
| Price edit audit | `stores/{storeId}/sales/{saleId}/priceEdits/{editId}` | `stores/{storeId}/priceEdits/{editId}` | Incompatible path |
| Private inventory cost | `stores/{storeId}/privateFinanceInventory/{materialId}` | `stores/{storeId}/privateFinanceInventory/{materialId|rollId}` | Document key/schema mismatch |
| Customer account ledger | No `customerAccountEntries` path in supplied production rules | `stores/{storeId}/customerAccountEntries/{entryId}` | No production rule; denied by final deny-all |
| Employee catalog | No `employeeCatalogMeta` or `employeeCatalogGenerations` path | Candidate has both | No production rule; denied by final deny-all |
| Employee sale requests | No `saleRequests` path | Candidate has `saleRequests` | No production rule; denied by final deny-all |
| Measurement records | No `measurementRecords` path | Candidate has `measurementRecords` | No production rule; denied by final deny-all |
| Purchase records | `stores/{storeId}/purchases/{purchaseId}` | `stores/{storeId}/stockPurchases/{purchaseId}` | Incompatible collection |

The production rules also contain explicit membership/invite authorization and a final deny-all for unspecified paths. A collection being present in a development candidate does not grant production access.

## Consequences for current services

1. The stores-native sale, void, and restore service currently expects the candidate roll-balance and stock-movement collections. It cannot safely write against the production inventory/roll and movement paths without a production-schema adapter.
2. The price-edit service currently writes a top-level `priceEdits` document and references the candidate sales document shape. Production expects the audit under the individual sale's `priceEdits` subcollection and a separate sales-lines subcollection. The transaction and rule checks must be adapted together.
3. Customer-account invoice/void/restore/price-edit operations currently create `customerAccountEntries`. Production has no matching rule path. Do not attempt these writes until the ledger representation is explicitly designed within the production schema or an approved rules change is prepared.
4. The current candidate `privateFinanceInventory` document identity is per material-and-roll; production rules were supplied for a material-keyed document. A mapping and validation design is required before using the cost ledger in production.
5. The candidate rules permit only the candidate document shapes. Passing Emulator tests against them does not establish that production's existing field-level validation will accept these transactions.

## Required compatibility work on development branch

- Keep production's `stores` membership model as the authorization source; a `storeId` locator alone is never authorization.
- Build a schema adapter that reads/writes production `inventory/{materialId}/rolls/{rollId}`, `movements/{movementId}`, `sales/{saleId}/lines/{lineId}`, and nested `sales/{saleId}/priceEdits/{editId}` without moving historical data.
- Define how immutable customer-account audit entries are represented using only already-authorized paths, or prepare a separate rules proposal. Do not silently add an unruled collection.
- Align private cost document keys and validation with the production manager-only finance path, while ensuring employees cannot read purchase costs or profits.
- Run Emulator tests using a faithful copy of the supplied production rules plus the proposed minimal delta. Keep candidate-only tests separate and label them accordingly.
- Test transaction atomicity and concurrent updates for every stock writer before enabling employee approval or stock deduction.
- Keep measurement records, employee catalog, and sale-request functionality disabled in production until their exact access paths are separately authorized.

## Repository/deployment observations

- The development file `security/firestore.stores-measurements.rules` is an emulator candidate, not the deployed rules file.
- The `main` branch `firebase.json` currently configures Hosting only; it does not point to a Firestore rules file. The repository therefore does not contain an authoritative production rules source to deploy.
- No production rules, production data, Firebase settings, or Hosting deployment were changed as part of this audit.

## Safe next step

Implement the compatibility adapter and its emulator tests on the development branch only. First use the production schema as the source of truth; do not reshape production data to match the candidate implementation, and do not deploy without explicit approval.


## Implementation-level inspection (30 December 2026)

A source inspection of the current service adapters confirmed these concrete candidate-only references:

- `stores-stock-movements.mjs`: reads `materials/{materialId}`, `rollBalances/{materialId|rollId}`, `stockMovements/{movementId}`, and `privateFinanceInventory/{materialId|rollId}`.
- `stores-stock-purchase.mjs`: writes `stockPurchases/{purchaseId}`, `rollBalances/{materialId|rollId}`, `stockMovements/{movementId}`, and per-roll `privateFinanceInventory/{materialId|rollId}`.
- `stores-opening-stocktake.mjs`: creates `materials`, `rollBalances`, `stockMovements`, `openingStocktakes`, and per-roll private cost documents.
- `stores-sale-firestore.mjs`: posts sales against `rollBalances` and `stockMovements`; it stores line data in `linesByMovementId` on the sale document and reads private finance documents for void/restore.
- `stores-sale-price-edit-firestore.mjs`: writes top-level `priceEdits/{editId}` and updates the sale document; it also references `customerAccountEntries/{entryId}`.

The production paths supplied by the owner instead require the service layer to address:

- Material/roll identity through `inventory/{materialId}` and its nested `rolls/{rollId}` documents.
- Movement history through `movements/{movementId}`.
- Invoice lines through `sales/{saleId}/lines/{lineId}`.
- Price-edit audit through `sales/{saleId}/priceEdits/{editId}`.
- Purchases through `purchases/{purchaseId}`.

This confirms the mismatch is in the actual Firestore adapters, not merely in rules test configuration. A path-only rewrite is insufficient: each transaction's reads, writes, document fields, revision checks, and rules `getAfter` relationships must be changed as one unit.

### Safe implementation order

1. Define and test a production-schema repository adapter for inventory roll reads/writes and immutable movements, including warehouse and revision semantics.
2. Port opening stocktake and purchase receipts to that adapter; test duplicate IDs, missing material, concurrent roll updates, weighted-average cost, and manager-only cost access.
3. Port manual stock movements and transfers; verify every writer uses the same transaction/revision contract.
4. Port sales using nested invoice-line documents and production roll documents; then port void/restore using explicit immutable reversal movements.
5. Port invoice price edits to the nested per-sale audit path and link account balance deltas without inventing an unruled ledger collection.
6. Only after all writers use the same schema, run emulator tests against the production rules text plus a separately reviewed minimal candidate delta.

No service was switched to the production paths in this inspection because the production field validators and cross-document rule predicates must be preserved exactly; changing collection paths alone could create writes that are denied or, worse, partially inconsistent. This is a deliberate safety hold, not a claim that the adapter is implemented.
