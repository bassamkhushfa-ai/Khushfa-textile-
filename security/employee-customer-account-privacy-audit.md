# Employee customer account privacy audit

Status: prototype-only audit and projection. No production runtime integration, Firestore writes, migration, merge, or deployment.

## Legacy data findings

The current application stores customer account records, opening-balance entries, payments, deletion markers, and sales invoices together in the local `sal` collection (`khushfa-sks-v1`). The legacy account UI calculates balances by combining invoice totals, invoice payments, opening balances, and later customer payments.

Consequences:
- The raw `sal` collection is not safe to expose to an employee as a whole.
- Opening-balance amounts, payment amounts, notes, computed balances, and account history are financial/ledger data.
- Account creation, opening-balance edits, payment recording, account deletion, and statement rendering are financial account operations. Keep these manager-only in the initial employee policy.
- Employees need customer identity (name and optional phone) to select a registered credit customer when creating a sale, but do not need the customer ledger to do that.

## Employee-safe identity projection

`js/employee-customer-identity-projection.js` uses a strict allowlist and returns only:
- `id`
- `customerKey`
- `name` (from legacy `cust`)
- optional `phone`

It validates required identifiers and names and rejects duplicate account IDs or customer keys. It does not copy account type, date, timestamp, notes, opening amounts, payment amounts, balances, ledger rows, or arbitrary nested properties.

The legacy snapshot adapter filters deleted accounts and passes active account identity records through this projection as `employee.collections.customerAccounts`. Financial ledger rows remain exclusively in `managerFinance.customerLedger`.

The prototype store-sync gateway now permits employees to read validated `customerAccounts` identity documents, while explicitly rejecting employee writes to that collection. Employee writes remain limited to the reviewed operational collections (`sales`, `inventory`, and `movements`). The private ledger collection is not approved for employee access.

## Important limitations / next gates

1. This is a read-only snapshot and path-contract prototype, not an employee app feature or a live Firestore adapter.
2. The current sale form's customer-name suggestions are still derived from local legacy sales and measurement records. The future employee runtime must source registered credit-account choices from the projected identity collection, without loading the legacy raw `sal` collection.
3. Employee invoice creation may record the sale's own customer name and invoice payment amount under a separately reviewed operational/financial contract. Do not infer that access to the customer's existing ledger is therefore permitted.
4. Customer account create/edit/delete, opening-balance adjustment, customer-payment entry, and account statement access remain manager-only until a separate permission decision and server-side authorization are implemented.
5. Firestore rules must independently enforce collection and field boundaries. Client-side projections and hidden UI controls are not security boundaries.
6. No legacy records are changed, deleted, moved, or migrated by this work.
