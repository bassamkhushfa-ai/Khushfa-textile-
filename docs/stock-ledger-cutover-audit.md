# Stock ledger cutover audit (read-only)

Audit target: `feature/employee-spark-sale-requests-clean` at commit `0eeafd2ac8894826fa3326dd8859352abfe1f6eb`.

This document records legacy write paths that must be migrated before enabling employee sale approval or stock deduction. The agreed cutover is a fresh start: do not import historical invoices, sales, purchases, movements, roll balances, or customer balances. The owner will perform a new physical stocktake and enter opening quantities manually. Keep the existing curtain and roller calculation logic; do not carry over historical measurement records. This document does not change runtime behavior, Firestore rules, production data, or deployment configuration.

## Confirmed legacy write paths

| Area | Source location | Current write behavior | Required ledger cutover |
|---|---|---|---|
| Purchase invoice | `js/measurement-app.js:2184-2210` (`skPurchaseSave`) | Mutates material/roll arrays and movement array, then calls `ledSave` separately for `stk`, `mov`, and `pur`. These are separate local writes, not one atomic transaction. | One idempotent purchase transaction that creates/updates roll balance, immutable inbound movement, and purchase record together. |
| Manual stock in | `js/measurement-app.js:2211-2220` (`skIn`) | Creates a roll in `stk`, then appends inbound movement via `skAddMov`. | Atomic roll creation + inbound movement + balance revision. |
| Manual stock out | `js/measurement-app.js:2221-2230` (`skOut`) | Appends outbound movement to local `mov`. | Atomic validated outbound movement and balance update. |
| Stock adjustment | `js/measurement-app.js:2231-2240` (`skAdj`) | Appends signed adjustment movement to local `mov`. | Atomic revision-checked adjustment with audit reason. |
| Roll/material maintenance | `js/measurement-app.js:2124-2155`, `2241-2270`, event handlers near `skAct` | Edits material/roll metadata in `stk`; deletes may remove related movement records; warehouse changes are local-only writes. | Separate metadata commands; never erase immutable movement history. Roll deletion should be a tombstone after zero-balance and reference checks. |
| Legacy invoice save/edit | `js/measurement-app.js:2395+` (`skSaleSave`) | Creates or overwrites invoice records in `sal`; stock is derived later by replaying active invoices, not committed with the invoice. | One transaction must reserve/decrement all selected roll balances and persist canonical sale + movements with an idempotency key. Editing needs reversal-and-repost or a controlled delta transaction. |
| Invoice void/restore | `js/measurement-app.js:~2440+` (`skSaleVoid`) | Toggles `void` on a sale record; stock availability changes implicitly through derived calculations. | Atomic reversal movements and sale state transition; restore must revalidate stock and be idempotent. |
| Startup normalization | `js/measurement-app.js:1808-1875` (`skEnsureRolls`, `skEnsureRollCosts`) | Rewrites `stk`, `mov`, and `sal` during app startup, including merging duplicate materials and backfilling roll references/cost snapshots. | Run as an explicit, audited, owner-only migration before ledger cutover; never mutate canonical ledger state as a page-load side effect. |
| Backup restore/import | `js/measurement-app.js:1412-1455`, `2060+` / `2276+` | Restores local storage values and imports old inventory records directly into legacy arrays. | Validate a complete backup first, then migrate/restore through a controlled transaction or a staged owner-only import. |
| Generic Firebase sync | `js/firebase-sync.js:~90-210`, `266+` | Mirrors whole legacy `stk/stkg/mov/sal/pur` collections as independent documents under `users/{uid}`; no cross-collection stock transaction. | Keep disabled for employee writes; replace inventory sync with the canonical ledger/catalog APIs and explicit owner migration. |
| Separate warehouse-sales module | `khushfa-wh-sales.js:1-30` and form handlers below | Maintains a second independent localStorage inventory (`khushfa_items_v1`) and warehouse list. | Decide whether this module is retired or separately migrated; it is not currently backed by the roll ledger. |

## Existing ledger capability (not yet wired to the UI)

- `workers/employee-gateway/src/roll-stock-ledger.mjs` provides pure planners for inbound/outbound/adjustment, sale posting, and warehouse transfer.
- `workers/employee-gateway/src/roll-stock-firestore.mjs` provides owner-only Firestore transactions for movement, sale posting, and transfer, with revision checks and immutable movement records.
- The adapter deliberately rejects missing roll-balance documents for outbound/sale operations (`roll_balance_not_migrated`). An initial inbound movement can create a balance at revision 1; this is the current primitive that can support a fresh opening-count entry, but it still needs a dedicated, validated stocktake command and UI.
- The read-only migration report in `workers/employee-gateway/src/roll-stock-migration-report.mjs` can calculate a proposed migration and detect mismatches; it does not write Firestore.

## Safe cutover order

1. Do not run a historical stock migration. Define and test a fresh opening-stocktake command that creates each newly counted roll balance through an auditable inbound ledger transaction; start with empty canonical balances.
2. Add transactional adapters for purchase, manual in/out, adjustment, invoice edit/void/restore, and transfer.
3. Add idempotency keys and transaction-level revision checks to every command.
4. Route every new UI write path through those adapters; remove startup stock mutations and legacy generic sync for ledger collections. Do not import or replay old invoice/stock arrays.
5. Add integration tests proving each legacy entry point is blocked or routed through the ledger, including offline/retry and duplicate submission cases.
6. Only after all paths pass, separately review the employee approval workflow and publish rules. Do not enable approval or stock deduction before then.

## Explicit non-goals

- No merge to `main`.
- No Firebase Hosting deployment.
- No Firestore production rules or production data changes.
- No Firebase Blaze upgrade.


## Fresh opening stocktake command (development candidate)

- Added `workers/employee-gateway/src/stores-opening-stocktake.mjs`: a stores-based, verified-manager-only command for a new physical count.
- A successful command atomically creates the opening-stocktake record, one revision-1 roll balance per entered roll, and one immutable inbound movement per roll. Duplicate stocktake IDs, duplicate roll identities, existing balances, invalid quantities, and invalid warehouse numbers fail closed.
- This command does not read or import historical invoices, purchases, movements, roll balances, or customer accounts. It is designed for the owner's fresh physical stocktake.
- Candidate emulator rules are in `security/firestore.stores-measurements.rules`; production `firestore.rules` remains untouched.
- The initial transaction is deliberately limited to 8 rolls per stocktake because Firestore Rules document-access budgets must be respected across a multi-document transaction. Larger counts need multiple separately identified batches until a different, verified authorization design is implemented.
- A manager-facing opening-stocktake screen is connected to the canonical material picker on the development branch. Each line selects an active material card, then records roll number, quantity in meters, and warehouse number.
- The transaction validates that every selected material exists and is active, then creates the roll balance and immutable inbound movement. The screen posts in batches of up to 8 rolls. It does not import historical data or activate sales deductions, employee approvals, or the rest of the stock ledger.


## Stores-native employee catalog access (development candidate)

- Added manager-controlled rules for `stores/{storeId}/employeeCatalogMeta/current` and immutable generation documents under `stores/{storeId}/employeeCatalogGenerations/{generation}/rolls/{catalogId}`.
- Active employees may read only the generation selected by the manager-controlled pointer, and only with verified email plus a matching active membership document. Employees cannot publish or change catalog rows.
- Manager publication must write the generation rows and pointer together; the rules validate the employee-safe field allowlist and reject financial cost fields.
- Emulator coverage was added to the stores opening-stocktake rules test file for employee read access, mismatched/unverified email denial, employee write denial, and atomic manager publication.
- The development branch now has separate manager cards for material groups and materials, with each material assigned to one group and its sale prices. The group card opens its material cards; each material card shows the roll count, total available meters, and warehouse for each roll.
- A manager-only publish action builds a fresh employee-safe catalog generation from active materials and positive roll balances. It writes the generation rows and active pointer atomically. The employee app reads that active generation and shows sale prices and available meters without purchase costs or profit fields.
- The candidate rules and service have emulator integration coverage for manager publication and employee reads. These features remain development candidates until the newest CI run completes; production rules are unchanged and no live catalog is published.
- These candidate rules are not deployed. Production Firestore rules remain unchanged, and the employee sale-request path is still separately blocked by the current production rules.


## Follow-up integration verification (29 December 2026)

The source was re-inspected after the employee sale-request rules and opening-stocktake tests were added. The following are confirmed blockers, not assumptions:

1. `workers/employee-gateway/src/roll-stock-firestore.mjs` still constructs references under `workspaces/{workspaceId}` and requires `session.role === "owner"` with `workspaceId === uid`. It is not a stores-native adapter for the current manager session or the canonical `stores/{storeId}` collections.
2. The candidate rules in `security/firestore.stores-measurements.rules` currently permit `stockMovements` creation only for positive inbound `opening-stocktake` movements. They do not yet authorize ordinary inbound purchases, manual outbound, adjustments, sale deductions, sale reversals, or warehouse transfers.
3. `rollBalances` are currently create-only in these candidate rules. There is no authorized revision-checked update path for normal balance mutations.
4. `js/manager-sale-requests.js` intentionally supports rejection only. Its text and behavior explicitly state that approval and stock deduction are unavailable. The rules similarly permit only pending-to-rejected transitions.
5. The manager catalog publisher currently builds its employee projection from the legacy manager snapshot (`stk/stkg/mov/sal`). The canonical stores material and roll-balance model must become the authoritative source before sales can be approved safely; otherwise a published employee catalog can become stale relative to a new ledger transaction.

### Required next implementation boundary

Do not adapt the old workspace adapter by changing only its collection root. First define a stores-native transaction contract and candidate rules together. The transaction must read the pending sale request, every referenced active material and roll balance, and the request's current state before any writes; validate that requested quantities and prices match allowed fields; then atomically write the canonical sale, immutable outbound movements, incremented roll balances/revisions, and the request's approved state. All reads must precede writes. Duplicate approval/retry must be idempotent and must not deduct twice. A failed or insufficient-stock transaction must leave both the request and all balances unchanged.

Before enabling that path, add emulator tests for: successful approval; insufficient stock; inactive/missing material; stale or duplicate request; two concurrent approvals against the same roll; forged manager/employee identity; attempted finance-field injection; and rollback when any one referenced roll is invalid. Add parallel stores-native transaction commands/tests for purchase, manual movement, adjustment, sale edit/void/restore, and warehouse transfer before switching the corresponding manager UI writes.

No production rules, production data, or deployment were changed by this audit.
