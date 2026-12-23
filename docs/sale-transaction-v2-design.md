# Sale Transaction V2 — Design and Verification Gate

## Scope and safety boundary

This redesign is isolated on `feature/sale-transaction-v2`, branched from `feature/shared-employee-permissions`. It must not be merged into `main`, deployed to GitHub Pages, or applied to production Firebase without separate explicit approval. Do not migrate, overwrite, clear, or delete legacy records.

The current sale protocol is not acceptable as a base for incremental Rules tuning: one invoice currently creates a sale header, a separate aggregate stock event, an operation receipt, and roll updates. Firestore evaluates overlapping match blocks and repeatedly traverses invoice/event/roll relationships. The four-line/two-roll emulator case still exhausts the 1,000-expression evaluation budget.

## V2 target: one canonical sale operation document

Replace the three-document sale protocol (header + aggregate stock event + receipt) with:

1. **One immutable sale operation document** at `workspaces/{workspaceId}/sales/{saleId}`.
   - Contains invoice header, all invoice lines, operation ID, payload hash, actor UID, and a compact `stockChanges` array.
   - `stockChanges` is grouped by unique item/roll pair, with one signed negative quantity delta per affected roll.
   - Sale prices and totals are allowed; purchase costs, profit, and customer-credit balances are never included.
   - This document is also the immutable stock-operation ledger entry; no separate stock event document is written for employee sales.
2. **One update per affected roll** in the same Firestore transaction.
   - Each roll update is create/update-authorized only when it matches exactly one grouped `stockChanges` entry in the after-state sale document.
   - It sets quantity to prior quantity plus the signed delta and stamps `lastOperationId` / `updatedBy`.
3. **The sale document itself is the idempotency record.**
   - `operationId` is also the canonical sale document ID, making collisions impossible across different invoice IDs.
   - A retry reads that one document and compares actor + payload hash; an identical retry returns already-applied, while a changed payload is rejected.
   - No operation receipt is written for V2 sales.

## Critical atomicity invariant

A sale document must never be accepted without every declared inventory roll being updated in the same atomic transaction. A roll update must never be accepted without the matching sale operation in the same transaction. The Rules design must enforce both directions:

- Sale create validates the schema, arithmetic, actor, unique line IDs, unique grouped roll keys, and after-state marker for every declared affected roll.
- Roll update validates the sale operation's actor, exact matching item/roll, exact negative delta, and resulting quantity against the pre-write roll quantity.
- Extra roll updates not declared in the sale operation are rejected.
- A sale with external-only lines has an empty `stockChanges` array and causes no roll writes.
- A sale with repeated lines for the same roll aggregates them into one stock change and one roll update.

The invoice-create rule must not perform an unbounded or repeated scan of all invoice lines for every roll. Keep the supported line and affected-roll limits explicit and test their boundary. If the required maximum cannot be enforced within per-write Firestore Rules access-call limits, stop and evaluate the trusted-backend option instead of weakening authorization.

## Firestore Rules budget strategy

- Remove sale-only use of separate `stockEvents` and receipt cross-validation from the V2 protocol.
- Do not call helper functions that repeat `exists/get/getAfter` on the same path from multiple nested validators.
- Cache path/document lookups in local `let` bindings where Rules semantics permit.
- Keep owner and employee authorization checks narrowly scoped; do not allow broad catch-all rules to overlap special collections.
- Avoid checking roll-before/after data from the sale document and then repeating the same checks from every other sale-related write. Each write should perform only the checks necessary for its own invariant.
- Measure both expression-evaluation budget and document-access-call budget. Passing one does not imply passing the other.

## Transaction adapter behavior

The V2 adapter must:
- Validate and normalize all lines before opening a transaction.
- Aggregate quantities by item/roll pair deterministically.
- Generate stable IDs and a canonical payload hash.
- Read every affected roll before writing any document.
- Reject missing rolls and insufficient stock.
- Write the sale document once and each affected roll once in the same transaction.
- Never write purchase-cost or profit fields.
- Never use client-side UI state as authorization.
- Return only a safe result to the employee; owner-only reporting may read the private invoice later.
- Handle transaction retries and duplicate IDs without allowing an existing invoice to be overwritten.

## Data compatibility

The production app's legacy sale shape uses fields such as `d`, `cust`, `kind` (`rt`/`ws`), `disc`, `paid`, `accountFxRate`, and line fields `mid`, `rid`, `name`, `q`, `p`, and private cost field `c`. V2 must define an explicit mapper for safe fields only. Do not copy `c`, purchase-cost values, or profit into employee-visible workspace documents.

Unpaid and partial-payment sales remain unsupported until customer-credit updates can be designed atomically without exposing private balances. Preserve the existing invoice numbering, date, retail/wholesale kind, discount, paid amount, and price semantics through an explicit adapter; do not silently change business calculations.

## Required tests before integration

1. Four lines, two rolls, one transaction: invoice and both quantities commit atomically.
2. Four lines on one roll: one aggregated stock update.
3. Four distinct rolls: boundary test for Rules access-call and expression budgets.
4. External-only sale: invoice commits with no stock writes.
5. Mixed external and inventory lines.
6. Insufficient stock: no invoice and no partial roll updates.
7. Missing roll: no invoice and no partial roll updates.
8. Forged invoice without all roll updates: denied.
9. Forged roll update without matching sale: denied.
10. Extra undeclared roll update: denied.
11. Reused sale ID / operation ID and retry after ambiguous network response.
12. Employee cannot read saved invoice or any purchase-cost/profit/customer-credit fields.
13. Owner can read invoice and reconcile stock changes.
14. Disabled employee, wrong workspace, unauthenticated user, and cross-employee access are denied.
15. Full suite, plus measured Rules expression/access-call budgets on supported maximum invoice size.

## Rollout gates

- First implement V2 adapter and unit tests independently of Rules.
- Then implement Rules and emulator tests together.
- Run the exact maximum supported invoice scenarios and inspect emulator logs.
- Keep V1 prototype available on the development branch until V2 passes; do not route production traffic to either prototype.
- Only after CI passes, perform a compatibility review of the app UI, shared workspace sync, owner projections, and data migration plan.
- No production Rules deployment, Firebase mutation, main-branch merge, or data migration without a separate explicit approval.


## Revised V2 idempotency decision

The V2 adapter now uses `operationId` as the canonical sale document ID. It reads that document first: matching actor and payload hash means an idempotent retry; any mismatch is an operation-ID collision. This removes the extra receipt write and all sale-to-receipt cross-validation. V1 receipt behavior remains unchanged. The emulator suite must verify this revised protocol before it is considered safe.
