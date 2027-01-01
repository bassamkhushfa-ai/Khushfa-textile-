# Employee direct-sale and Firestore rules gap review

Status: review document only. No rules or runtime code are changed.

## Scope reviewed

- Candidate rules: `security/firestore.stores-roll-balance-guard.rules`
- Employee direct-sale planner: `stores-production-employee-direct-sale-plan.mjs`
- Employee/manager price-edit adapter and manager reconciliation adapter.

## Blocking findings

### 1. Employee direct sale is not authorized by the candidate rules

The candidate rules currently make sales header creation, sale-line creation, movement creation, and roll guard updates manager-only. There is no employee-specific direct-sale branch. The pure employee planner is not connected to Firestore or the employee UI.

Required policy: an active, verified employee may post a sale directly without manager approval, but only as a sale transaction. This must not grant employee access to purchases, manual stock movements, opening stock, warehouse transfers, inventory administration, private finance, or cost/profit data.

The rules delta must verify the employee membership role and bind every created sale line to a real inventory roll and its movement. Do not grant broad writes to the sales, movements, or inventory paths.

### 2. Sale-line movement linkage is missing

The employee planner emits `movementId` on every invoice line, and the sale header/line/movement/roll guard are intended to commit atomically. The candidate `validSaleLine` schema does not allow `movementId`; it currently allows only `mid, rid, name, num, roll, external, q, p`.

The rule must require `movementId` for a stock-backed line and validate through `getAfter` that:
- the referenced movement exists after the transaction;
- movement ID, material ID and roll ID match the line;
- movement is an outbound movement for the sale;
- movement sale ID matches the parent invoice;
- movement quantity equals the aggregate quantity for that roll, not necessarily the individual line quantity when multiple lines share one roll;
- the post-transaction roll guard points to the exact movement and has the expected revision and available quantity.

Because repeated invoice lines can share one movement, the linkage rule needs a bounded, deterministic aggregate contract. It must not incorrectly require each individual line quantity to equal the shared movement quantity.

### 3. Existing sale-state rule design does not yet align with the deployed reversal adapter

The candidate rules use a `saleStateOperations` document with `operationId`, `reason`, and a list of movement IDs. The inspected deployed reversal adapter currently creates movement records and updates the sale's `void` flag, but its visible write path does not create the corresponding sale-state operation document or set `stateOperationId`.

Therefore the candidate state-transition rules and deployed reversal adapter are not yet a compatible pair. Align the adapter and rules in one coordinated change; do not weaken the rules to allow unlinked void/restore movements.

### 4. Employee price-edit audit path is not covered

The price-edit adapter updates `sales/{saleId}/lines/{lineId}.p` and creates an immutable `sales/{saleId}/priceEdits/{editId}` record in one transaction. The candidate rules contain no `priceEdits` match, so the catch-all deny applies. As written, the candidate rules would block the audit write and therefore block the entire price edit.

Required rules:
- active manager or employee only for a valid price edit;
- employee cannot edit a void invoice;
- price update may change only `p` on an existing line, with strict numeric bounds;
- audit record must be create-only, immutable, strict-schema, tied to the exact sale and line, and match old/new prices;
- use `getAfter` to ensure the audit and line price change occur in the same atomic transaction;
- no employee read access to private finance or cost documents.

### 5. Price edit reconciliation is manager-only and does not update customer debt

The manager reconciliation adapter updates private revenue/profit only. It explicitly does not update customer account balances. The price-edit adapter rejects linked credit invoices until an atomic account-ledger path exists. Preserve this fail-closed behavior; do not let an employee edit a credit invoice and silently leave the debt unchanged.

## Recommended implementation order

1. Finalize the common roll-guard contract across all manager stock writers.
2. Define strict Firestore rule helpers for manager stock operations, employee direct-sale transactions, sale-state transitions, and price-edit audit transactions.
3. Add the missing sale-line `movementId` schema and aggregate linkage validation.
4. Align reversal adapter writes with `saleStateOperations` and the candidate rules.
5. Add `priceEdits` create-only audit rules and matching line-update rules.
6. Add emulator tests for manager/employee role boundaries, transaction atomicity, duplicate IDs, repeated roll lines, stale guard, void/restore cycles, audit mismatch, and private finance denial.
7. Only after every writer, adapter, and rule test agrees should a single coordinated candidate be reviewed for deployment.

## Explicit non-goals

- No manager approval queue for ordinary employee sales: the accepted policy is direct employee posting.
- No employee access to purchase cost, profit, private finance, purchasing, transfers, or manual stock management.
- No separate employee-only stock balance collection; use the existing nested roll guard.
- No production rules change, data migration, merge, or deployment is authorized by this review.
