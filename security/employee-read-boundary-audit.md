# Employee read-boundary audit

Status: blocking security review for prototype rules. No production files, rules, data, migration, merge, or deployment were changed.

## Scope inspected

- `security/firestore.rules.candidate`
- `tests/firestore-rules.emulator.test.cjs`
- `js/employee-store-sync-gateway.js`
- `tests/employee-store-sync-gateway.test.cjs`
- `security/employee-firestore-schema-audit.md`
- `security/employee-customer-account-privacy-audit.md`

## Findings

### 1. Read rules do not validate existing document contents

The candidate currently grants active members read access to every document in:
- `stores/{storeId}/sales/{saleId}`
- `stores/{storeId}/sales/{saleId}/lines/{lineId}`
- `stores/{storeId}/inventory/{materialId}`
- `stores/{storeId}/inventory/{materialId}/rolls/{rollId}`
- `stores/{storeId}/movements/{movementId}`
- `stores/{storeId}/customerAccounts/{accountId}`

The no-finance checks are currently attached to create/update, not read. Therefore a pre-existing or manager-written document containing `c`, `buy`, `purchaseCost`, `profit`, `openingBalance`, `balance`, or another private field may still be readable by an employee. The current emulator suite verifies employee reads of clean documents, but does not seed a financial document and assert that employee reads fail.

### 2. Top-level key checks do not recursively validate nested data

The candidate checks selected top-level keys. Firestore Rules do not automatically recurse through arbitrary maps and lists. A forbidden field nested inside a map or list can bypass a top-level-only check unless each nested structure is explicitly validated.

This is especially important for:
- sale line arrays and price-edit history;
- embedded inventory roll arrays;
- movement metadata;
- customer identity documents.

### 3. Customer identity read boundary is not enforced by the rules

The candidate's `customerAccounts` read rule only checks active membership. It does not apply `hasOnlyCustomerIdentityFields(resource.data)` to employee reads. The client gateway validates the identity projection before constructing a path, but that is not a security boundary and does not protect direct Firestore reads.

### 4. Client gateway is intentionally contract-only

`js/employee-store-sync-gateway.js` validates the supplied projection and constructs a path. Its source comment correctly states that it is not a Firebase adapter or security boundary. It cannot prove the contents returned by Firestore are safe unless the actual data adapter applies and verifies projections, while Rules independently enforce access.

## Required closure work

1. Complete exact allowlists for every employee-readable document type from the real legacy source and the intended normalized store schema.
2. Add read-side Rules validation against `resource.data`, including identity-only customer records.
3. Validate nested maps/lists with explicit schema functions, or prohibit nested arbitrary objects and move records into independently validated subcollections.
4. Add emulator cases that seed financial and nested-financial documents with Rules disabled, then assert employee `getDoc` and relevant query access fail while manager access remains valid.
5. Keep customer ledger, opening balances, payments, purchases, purchase costs, and profits in manager-only documents.
6. Re-run the full emulator suite and isolated unit suite after the schema and rules changes.

## Decision

**Not approved for employee runtime integration.** The current candidate can reject unsafe writes while still exposing unsafe pre-existing reads. Do not connect this candidate to production or load the legacy manager UI for employee sessions. Keep existing `users/{uid}` data and production rules untouched until the exact schemas, read rules, and emulator attacks are closed.

No production data or rules were accessed or changed.
