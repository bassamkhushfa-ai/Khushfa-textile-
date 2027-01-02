# Employee direct-sale transaction architecture decision — 2027-01-02

Status: design decision for the development branch only. No production rules, runtime behavior, or deployment changed.

## Newly confirmed reusable work

The branch already contains two useful but disconnected pieces:

1. `stores-production-employee-direct-sale-plan.mjs` is a pure planner for the deployed nested inventory schema. It validates an employee session, sale header and lines, aggregates quantities per roll, computes guarded roll deductions, and emits invoice header, invoice lines, immutable outbound movement records, and updates to the existing nested roll document (`available`, `revision`, `lastMovementId`). It intentionally emits no purchase cost, margin, or profit fields.
2. `stores-production-employee-catalog-projection.mjs` and `stores-production-employee-catalog-publisher.mjs` create an employee-safe read-only catalog projection from deployed inventory. The publisher is manager-only and writes a generation-based catalog snapshot separate from canonical stock.
3. The existing planner tests cover basic invoice/stock planning, duplicate lines on one roll, session validation, oversell, malformed guard tuples, and legacy bootstrap.

These modules are explicitly marked experimental/unwired. They do not prove Firestore rules, transaction safety, or UI integration.

## Important existing architecture mismatch

There are two sale implementations that must not be conflated:

- `stores-production-deployed-sale.mjs` targets the deployed nested schema (`inventory/{material}/rolls/{roll}`, `movements`, `privateFinanceInventory/{material}`, `privateFinanceSales`). It is manager-only and currently rejects customer-account credit posting.
- `stores-sale-firestore.mjs` is a different stores-native schema (`materials`, `rollBalances`, `stockMovements`, `privateFinanceInventory/{material|roll}`). It is also manager-only, but it already includes customer account balance and immutable account-entry writes in the same transaction as sale, stock, movement, and private finance.

The second implementation is useful as a reference for the account-ledger invariant, but it is not a drop-in backend for the deployed nested schema. Reusing it unchanged would write to a different inventory model.

## Security boundary decision

Do not simply change either manager-only adapter's role check to allow employees.

A browser-side Firestore transaction that reads `privateFinanceInventory` to calculate cost would require exposing private cost reads to that employee client. That conflicts with the requirement that employees cannot inspect purchase costs or profit. Conversely, the pure employee planner deliberately has no cost inputs and cannot safely update the manager-private cost ledger by itself.

Therefore, the preferred implementation is a trusted server-side sale command (for example, a callable/HTTP worker endpoint authenticated with the verified Firebase identity and active store membership), which:

- validates the caller's employee membership and store binding server-side;
- accepts only public sale inputs (sale ID, customer reference/name, lines, quantities, sale prices, discount, payment allocation);
- reads and writes private cost and stock records only within the trusted server boundary;
- returns only a public invoice result, remaining public roll quantities, and account balance where permitted;
- never returns cost, margin, profit, private finance documents, or cost breakdowns to the employee.

If the existing deployed runtime cannot host such a trusted endpoint on the current Firebase Spark setup, do not silently fall back to granting employee clients private-finance access. Keep direct sale disabled until a compatible trusted execution path is available and explicitly approved.

## Required single transaction contract

For a cash or credit employee sale, one server-side Firestore transaction must:

1. Read and validate the employee membership document (active, role employee, correct store) or use a separately verified authorization result that is bound to this request.
2. Read the existing sale ID and all relevant invoice-line IDs to enforce idempotency.
3. Read every target material and nested roll document.
4. Read the shared per-material serialization document used by every stock writer, plus the required movement history/state. Do not treat an out-of-transaction movement query as a lock.
5. Read the manager-private per-material cost document and validate cost quantity/revision against the stock ledger.
6. For credit sales, read the customer account and deterministic account-entry ID; validate active status, USD currency, expected revision, payment/discount bounds, and account identity.
7. Compute the sale plan, stock deductions, cost deduction, invoice net, outstanding amount, and next account balance.
8. Write the invoice header and nested lines, immutable stock movement(s), shared serialization document, private cost state, and private sale-finance record.
9. For credit sales, also write the immutable customer-account entry and update account balance/revision/lastEntryId.
10. Return only employee-safe invoice and account fields.

All reads must precede writes. Retry with the same sale ID must not double-deduct stock or debt. Void/restore must be designed against the same account and stock invariants before employees can invoke them.

## Stock-writer compatibility gate

The nested-roll guard planner cannot be enabled while only some writers maintain its guard tuple. Before enabling employee direct sale, all writers that can affect the same material must share the same serialization mechanism and consistent schema, including:

- manager sale and sale reversal/restore;
- purchase receipt;
- manual movement/adjustment;
- warehouse transfer;
- opening stocktake and any later roll/material creation, edit, archive, or deletion path;
- any remaining legacy/local-storage writer reachable from a supported entry point.

The current branch audit already identified legacy purchase fallback and startup identity-rewrite paths. Those must be fenced or migrated before a direct-sale path can be considered safe.

## Required implementation and test order

1. Confirm a trusted server-side execution option compatible with the deployed environment and current plan; do not change Firebase billing.
2. Define the exact production rules delta and private-data boundary for the trusted endpoint. Do not edit live rules in this task.
3. Implement and test a server-side transaction adapter against the deployed nested schema; do not add a second employee stock-balance collection.
4. Integrate the existing employee planner only as a pure calculation layer, with authoritative reads and writes performed inside the transaction.
5. Add cash-sale and credit-sale integration tests, including account balance and immutable entry writes.
6. Add concurrency tests: employee sale vs employee sale, manager sale, purchase, adjustment, transfer, opening stocktake, void, and restore.
7. Add negative authorization tests: inactive employee, wrong store, unverified user, employee attempting purchase/stock admin, and any attempt to read private finance.
8. Only after every writer and entry point is compatible, connect the employee UI and publish the safe catalog generation.

## Explicit non-goals

- No manager approval queue as the normal employee-sale workflow.
- No employee-specific stock-balance collection.
- No employee access to purchase cost, profit, or private finance.
- No production Firestore rules change, Firebase plan upgrade, merge, or Hosting deployment.
