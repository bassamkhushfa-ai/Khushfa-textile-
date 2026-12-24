# Legacy-to-store financial reconciliation gate

Status: design and test gate only. No production reads or writes are performed by this document.

## Source collections to reconcile

The legacy snapshot currently contains: jobs, fabs, cats, whs, whf, inv, invg, stk, stkg, mov, sal, and pur. The exact mapping must be reviewed against the live schema before implementation; names alone are not sufficient to infer semantics.

## Required comparison report

For every collection, report source count, target count, missing IDs, duplicate IDs, unexpected target IDs, and a deterministic digest of sorted IDs. Do not silently drop records or normalize IDs.

For inventory, compare by material ID, roll ID, and warehouse:
- roll count and each roll's remaining meters;
- aggregate meters per material and per warehouse;
- opening quantities and movement-derived quantities;
- all inbound and outbound movements, including reversals and voided records.

For sales and purchases:
- invoice count and stable invoice IDs;
- line count per invoice and stable line identity;
- invoice totals recomputed from persisted lines;
- cancelled/void status and restoration state;
- purchase costs retained on each roll;
- historical sale-line cost snapshot `c` preserved exactly, not recalculated from today's purchase cost;
- historical sale prices and price-edit audit records preserved.

For customer accounts in `sal`:
- customer account identity and opening balance;
- every payment and adjustment;
- current balance recomputed from opening balance plus ledger movements;
- currency and exchange-rate metadata preserved exactly.

For financial totals:
- total sales, purchases, cash movements, customer receivables, and profit are reconciled independently;
- profit is recalculated from the historical line sale price and stored historical cost snapshot, never current inventory cost;
- any rounding rule or currency conversion must be explicit and identical on both sides.

## Fail-closed acceptance rules

A rehearsal is not acceptable if any ID is missing, duplicated, silently regenerated, or unexplained; any count or quantity differs; any invoice/customer balance differs; any historical cost snapshot changes; or any unknown record type is encountered.

The report must include both raw totals and per-record mismatch samples. A zero-difference result is necessary but not sufficient: the projection code and field-level exclusions must also receive review.

## Privacy and employee separation

Before enabling employee access, prove with emulator tests that employee-readable inventory and sale documents contain no purchase cost, profit, or private finance fields, including nested fields and subcollections. Keep the manager-only financial projection separate from employee-visible documents. Do not rely on hiding UI elements.

## Cutover protocol (not authorized yet)

1. Take and verify a restorable backup.
2. Freeze writes only during a separately approved maintenance window.
3. Read a consistent source snapshot.
4. Run dry-run projection and full reconciliation.
5. Require explicit manager approval of the report.
6. Write to a new store namespace without deleting or overwriting legacy records.
7. Read back and rerun the same reconciliation against the written target.
8. Switch application routing only after independent verification and a rollback plan.
9. Keep legacy data intact and read-only until the manager confirms the new system.

No step in this document authorizes a production migration, a production rules change, a runtime deployment, or deletion of legacy/local data.
