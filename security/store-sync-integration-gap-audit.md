# Store-sync integration gap audit

Date: 2026-12-24
Scope: read-only comparison of the current legacy sync collections, the store-scoped sync contract, and candidate Firestore rules.

## Verified baseline

The live `js/firebase-sync.js` syncs these 12 per-user collections under `users/{uid}`:
`jobs`, `fabs`, `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, `stkg`, `mov`, `sal`, `pur`.

The current store-scoped contract prototype allow-lists public collections:
`sales`, `inventory`, `movements`, `customerLedger`, `jobs`,
and manager-private collections:
`privateFinanceSales`, `privateFinanceInventory`, `purchases`.

The candidate rules additionally define:
- `sales` plus `sales/{saleId}/lines`
- `inventory` plus `inventory/{materialId}/rolls`
- `movements`
- `customerAccounts`
- manager-only `privateFinanceSales`, `privateFinanceInventory`, and `purchases`
- membership and invitation records.

## Blocking collection mismatch

There is no approved, tested, field-level mapping from all twelve legacy collections to the target schema. In particular:
- `fabs`, `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, and `stkg` cannot safely be mapped by name alone. Their distinctions, IDs, relationships, and roll/warehouse semantics must be preserved.
- `sal` must be split into operational invoice headers/lines and manager-only cost/profit records.
- `pur` and purchase/roll/material cost details must remain manager-only.
- `mov` must be checked for embedded purchase cost, valuation, profit, and other private fields before employees can read it.
- Customer account balances and ledger entries need a precise model: employees may need customer balances for collections, but opening balances, payment history, and any manager-only adjustments require explicit field and action policy.
- The prototype contract lists `customerLedger`, while the candidate rules currently expose `customerAccounts`; these are not interchangeable without a defined schema and rules.

## Candidate-rules hardening gaps

Before using these rules for employee data:
1. `movements` currently permits all active members to read and write documents without a field allow-list or schema validation.
2. `customerAccounts` currently permits all active members to read and write all document fields. Decide which customer-account fields and actions employees may use.
3. The generic known-finance-key checks on sales and inventory documents do not prove that every nested or alternate financial field is excluded. The projection adapter must construct explicit allow-listed employee documents, not merely delete a list of known keys.
4. The `jobs` collection is in the contract but has no corresponding explicit rule in the candidate rules.
5. The contract/rules collection names and document layouts must be made identical and tested together.

## Required next implementation stage

Create a schema mapping specification for each legacy collection before writing any runtime adapter. For each collection, record:
- source fields and stable IDs;
- target collection/document/subcollection;
- manager projection and employee projection;
- allowed employee reads/writes;
- references between invoices, materials, rolls, warehouses, movements, and customer accounts;
- financial/private fields and their destination;
- compatibility behavior while the old `users/{uid}` data remains untouched.

Then implement a read-only projection adapter and test it against fixtures covering all twelve collections. Only after those tests pass should the authenticated store-scoped sync adapter be designed.

## Safety boundary

This audit is documentation only. No production files, Firebase settings, Firestore production rules, localStorage, IndexedDB, or user records were changed. No migration, PR, merge, or deployment was performed. Existing legacy data remains in place.
