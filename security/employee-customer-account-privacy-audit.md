# Employee customer account privacy audit

Status: prototype-only audit and projection. No production runtime integration, Firestore writes, migration, merge, or deployment.

## Legacy data findings

The current application stores customer account records, opening-balance entries, payments, deletion markers, and sales invoices together in the local `sal` collection (`khushfa-sks-v1`). The legacy account calculator (`js/customer-accounts.js`) computes and returns gross sales, discounts, net sales, invoice payments, later payments, opening balances, and remaining balances in each account row.

Consequences:
- The raw `sal` collection is not safe to expose to an employee as a whole.
- The current sale form builds its credit-account dropdown from `skAccountRows()`; although it displays only account name and phone in the option text, the source rows also contain financial totals and balances. It must not be reused in an employee runtime.
- Opening-balance amounts, payment amounts, notes, computed balances, and account history are financial/ledger data.
- Account creation, opening-balance edits, payment recording, account deletion, and statement rendering are manager-only in the initial employee policy.
- Employees need customer identity (name and optional phone) to select a registered credit customer when creating a sale, but do not need the customer ledger to do that.

## Employee-safe identity projection

`js/employee-customer-identity-projection.js` uses a strict allowlist and returns only `id`, `customerKey`, `name` (from legacy `cust`), and optional `phone`. It validates required identifiers and rejects duplicate account IDs or customer keys. It does not copy account type, date, timestamp, notes, opening amounts, payment amounts, balances, ledger rows, or arbitrary nested properties.

The legacy snapshot adapter filters deleted accounts and passes active account identity records through this projection as `employee.collections.customerAccounts`. Financial ledger rows remain exclusively in `managerFinance.customerLedger`.

`js/employee-customer-picker.js` accepts only these projected identity fields and produces a minimal immutable list for a future employee invoice customer picker. It rejects financial or arbitrary extra properties. The employee picker must be fed from the projected `customerAccounts` collection, never from legacy `skSal` or `skAccountRows()`.

The prototype store-sync gateway permits employees to read validated `customerAccounts` identity documents, while explicitly rejecting employee writes to that collection. Employee writes remain limited to reviewed operational collections (`sales`, `inventory`, and `movements`). The private ledger collection is not approved for employee access.

## Important limitations / next gates

1. These are read-only projection and path-contract prototypes, not a live Firestore adapter or employee app feature.
2. The current production sale form and account UI remain unchanged. The employee runtime must use the new picker helper and a dedicated employee-safe data source.
3. Employee invoice creation may record the sale's own customer name and invoice payment amount under a separately reviewed operational/financial contract. Do not infer that access to the customer's existing ledger is therefore permitted.
4. Customer account create/edit/delete, opening-balance adjustment, customer-payment entry, and account statement access remain manager-only until separate authorization is implemented.
5. Firestore rules must independently enforce collection and field boundaries. Client-side projections and hidden UI controls are not security boundaries.
6. No legacy records are changed, deleted, moved, or migrated by this work.
