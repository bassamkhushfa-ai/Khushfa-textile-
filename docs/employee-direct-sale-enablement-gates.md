# Employee direct-sale enablement gate

Status: NOT ENABLED. Design and rollout gate only; this document does not change runtime code, Firestore rules, Firebase configuration, or production data.

## User-approved business behavior

- An active, email-verified employee may post a sale directly; manager approval is not required for each invoice.
- Employees must not manage stock or purchases and must not read purchase cost, margin, or profit.
- Employees may edit a saved sale-line price only when the invoice/account consequences are recorded atomically and audited.
- The store uses the existing nested inventory roll documents. Do not introduce a second employee-only stock-balance collection.

## Why the Firestore adapter is not enabled yet

The current deployed manager sale adapter is not a safe base for employee access:
- It serializes stock writers through manager-private `privateFinanceInventory` documents and updates their cost ledger.
- The experimental employee planner instead requires nested roll guard fields: `available`, `revision`, and `lastMovementId`.
- The candidate Firestore rules still deny employee creation of sales, lines, movements, and roll updates.
- The current manager stock writers do not all maintain the nested roll guard. Enabling employee writes before they do would make the guard stale after manager operations.
- The employee planner intentionally emits no purchase cost, margin, or profit. A trusted manager-only/server-side finance path is still required to reconcile cost and profit without granting the employee access.

## Required gates before implementation can be enabled

1. Migrate every stock-mutating manager path to update the same nested roll guard atomically with its movement:
   - manager sale;
   - purchase of an existing roll and creation of a new roll;
   - opening stocktake;
   - warehouse transfer (source and destination rolls);
   - manual stock movement and adjustment;
   - sale void and restore.
2. For each path, validate guard quantity against the authoritative movement ledger and validate revision/lastMovementId. Reject stale or incomplete guard state rather than silently repairing it during a sale.
3. Add narrowly scoped employee Firestore rules for direct sale only. Require an active verified employee membership; bind each sale line to its matching movement and roll update with `getAfter`; disallow changes to material catalog, purchases, private finance, customer-account administration, and roll cost documents.
4. Add a trusted finance reconciliation path that updates private cost/profit documents without returning those documents or values to the employee client.
5. Integrate customer-account posting only after the deployed invoice header and payment allocation contract are explicit. Do not infer credit status from customer name/phone or invent a paid amount. Invoice header, lines, stock movements/guards, customer ledger, and audit records must be committed atomically where applicable.
6. Test concurrent sales against the same roll, duplicate IDs/retries, oversell, stale revisions, multiple lines using one roll, multiple rolls, void/restore, purchases, transfers, and manager/employee permission boundaries.
7. Review candidate rules and run emulator/CI checks against the exact final commit. Candidate rules are not production rules.

## Current safe behavior

- Keep direct employee sale unavailable until all gates above are satisfied.
- Keep employee price editing blocked for credit-linked invoices until atomic customer-ledger reconciliation exists.
- Do not merge PR #36, deploy Hosting, or modify production Firestore rules/data without explicit user approval.
