# Employee direct-sale integration plan

Status: design note only. This document does not change runtime behavior, Firestore rules, Firebase configuration, or production data.

## Decision

Integrate employee direct sales into the deployed nested-inventory model. Do not call the legacy `stores-sale-firestore.mjs` adapter from the production nested-inventory path: it uses the older `rollBalances` / `stockMovements` model and a different customer-account schema.

## Canonical paths

Within `stores/{storeId}`:

- Inventory roll: `inventory/{materialId}/rolls/{rollId}`.
- Immutable stock movement: `movements/{movementId}`.
- Sale header and lines: `sales/{saleId}` and `sales/{saleId}/lines/{lineId}`.
- Private inventory cost and sale finance: `privateFinanceInventory/{materialId}` and `privateFinanceSales/{saleId}`.
- Customer account identity currently exposed by the deployed sale adapter is `customerKey`; it is not a balance ledger.
- The older account service uses `customerAccounts/{accountId}` and `customerAccountEntries/{entryId}`, but its atomic sale adapter is coupled to legacy stock paths. Do not mix those paths in a single rollout without a deliberate schema migration.

## Required transaction protocol

1. Authenticate an active, verified employee or manager for the same store. Employee direct sale is permitted; manager approval is not a prerequisite.
2. Read the sale ID, all affected nested roll documents, relevant movement history/guard revisions, customer account (for credit sales), and all deterministic movement/ledger IDs before the first write.
3. Validate the roll's current balance and revision. Aggregate repeated invoice lines for the same roll so there is one stock transition per roll.
4. In one Firestore transaction, create the sale header and lines, create immutable outbound movements, advance each roll guard, and update the customer account balance plus a uniquely keyed invoice ledger entry when the sale is on credit.
5. Keep purchase cost, remaining cost, revenue, margin, and profit in manager-only private finance documents. Do not return those fields to employee-facing responses.
6. Enforce employee field allowlists in Firestore rules, including the exact movement link fields used by invoice lines. Rules must not permit employee writes to private finance, purchases, receiving, or stock adjustments.
7. Use deterministic IDs and reject duplicates to make retries idempotent. Keep all transaction reads before writes and enforce Firestore transaction/write/access-call limits.

## Price-edit reconciliation

- Preserve the existing `sales/{saleId}/priceEdits/{editId}` audit record.
- A price edit on a credit invoice must calculate the delta from the old and new line totals and post a uniquely keyed adjustment to the same customer-account ledger, updating the account balance in the same transaction as the edit/audit write.
- Cash-sale price edits must not create a customer-account balance.
- Manager-only private-finance reconciliation must remain separate from employee-visible data and must be idempotent. Do not report an edit as financially reconciled until both the account ledger (when applicable) and private finance are reconciled.
- Void/restore must reverse/reapply the exact invoice outstanding amount and any price-adjustment entries without duplicate posting.

## Roll-guard migration gate

The nested `available / revision / lastMovementId` guard cannot be enabled until every manager writer that changes stock follows the same atomic protocol. The identified writers requiring review/update are:

- manager sale posting;
- sale void and restore;
- stock purchase (new and existing rolls);
- opening stocktake;
- warehouse transfer (source and destination rolls);
- manual stock movements and adjustments.

A partial rollout would make the guard stale or allow a non-guarded writer to bypass it. Keep the current production rules unchanged until all writers and emulator/rules tests are aligned.

## Required test matrix before UI wiring

- employee cash sale; manager cash sale;
- employee and manager credit sale, partial payment, and zero outstanding;
- repeated lines for one roll and multiple rolls/materials;
- concurrent sales against the same roll (one must fail/retry safely);
- missing/inactive account and duplicate ledger entry;
- employee attempts to write cost/profit, purchase, receiving, or adjustment fields;
- employee price edit on credit invoice: account delta and audit are atomic;
- cash invoice price edit does not touch customer accounts;
- manager finance reconciliation is idempotent;
- void/restore after price edits, including repeated requests;
- all manager stock writers preserve guard consistency.

## Rollout boundaries

This plan is not authorization to deploy, merge, change production Firestore rules, upgrade the Firebase plan, or alter production data. Keep PR #36 open and draft until explicitly approved.