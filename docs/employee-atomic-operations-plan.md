# Employee Atomic Operations Plan

## Current safety gate

The incoming-stock receipt and purchase-intake transaction prototypes are implemented on this development branch and are being verified by Firestore Emulator tests. It is not connected to the production app. Employee sale headers and sale lines remain denied.

An atomic employee purchase-intake prototype now links its header, private cost lines, roll quantity increases, purchase stock events, and idempotency receipt in one transaction. It remains a development prototype and is not connected to the app.

## Implemented stock operation prototype

Files:
- `js/employee-stock-operation.js`: injected-SDK transaction adapter for incoming stock only.
- `js/employee-sale-operation.js`: injected-SDK atomic sale transaction prototype; not yet enabled by Firestore Rules or connected to the app.
- `tests/employee-sale-operation.test.js`: unit tests for multi-line/multi-roll invoice writes, external lines, idempotent retry, payload collisions, and insufficient stock.
- `js/employee-projections.js`: explicit employee-safe inventory and roll projections.
- `tests/employee-stock-operation.test.js`: adapter unit tests.
- `tests/firestore.rules.test.js`: emulator tests for matching roll/event writes.

The stock adapter currently permits only incoming receipts (`in` and `purchase`) for employees. Sales, manual stock-outs, and adjustments remain blocked until their complete business workflows are implemented. The adapter performs one Firestore transaction:
1. Reads the known event ID and selected roll.
2. Returns `already-applied` when the same event already exists with the same actor, item, roll, kind, and quantity delta.
3. Rejects an event-ID collision with different operation data.
4. Rejects missing rolls, invalid quantities, and a negative resulting balance.
5. Updates only quantity, updatedAt, updatedBy, and lastEventId on the roll.
6. Creates one immutable stock event using the same event ID and server timestamp.

Firestore Rules now require the roll update and matching stock event to be committed atomically. The event must match the authenticated employee, item, roll, and signed quantity delta. A standalone roll update or standalone event create is rejected. Employees can get only their own known event documents to support transaction retry checks; they cannot list the event ledger or read another employee's events.

## Still blocked

- Employee sale headers and sale lines remain denied.
- Employee purchase intake has a transaction prototype, but is not yet enabled in the app or production Rules.
- Employee roll quantity writes are only available through the transaction protocol; the app has not yet been wired to call it.
- Owner workspace bootstrap, membership lifecycle, and workspace data repository are not implemented.
- The legacy app continues syncing complete records under `users/{uid}`; no migration or shared workspace connection exists.

## Sale transaction prototype (not enabled)

The development branch now contains a client-side transaction prototype that stages a safe sale header, line documents, one aggregated stock deduction/event per affected roll, and a private operation receipt in a single Firestore transaction. Repeated lines for the same roll are aggregated before the stock update. External lines are recorded without a stock deduction. The prototype rejects insufficient stock, invalid totals/payments/discounts, duplicate line IDs, and operation-ID reuse with a changed payload. Its invoice schema deliberately excludes purchase cost and profit fields.

This prototype is not yet a usable employee feature: Firestore Rules continue to deny employee sale header and line writes, and the application does not call this module. The receipt and sale authorization model still needs a reviewed Rules contract, including safe retry semantics, employee visibility limits, and complete-invoice guarantees. Do not loosen the current deny rules merely to make this prototype run.

## Required sale operation contract

A sale operation must be one atomic transaction/batch containing:
1. A sale header with a unique operation ID and actor UID.
2. Every sale line, each linked to its item and roll.
3. One stock event per affected roll (aggregate quantities by roll before writing).
4. One resulting roll update per affected roll, with a matching event ID or operation ID.

Rules must verify each line's item/roll references, quantity totals, actor UID, and matching after-state roll/event changes. Employees must remain unable to read sale headers, lines, costs, profit, customer credit balances, or purchase costs after submission. Do not enable employee sale writes until the entire invoice contract is implemented and tested for multi-line and multi-roll invoices.

## Compatibility and migration constraints

The production app currently syncs existing collections beneath `users/{uid}` using serialized whole-record documents. That is not the proposed shared-workspace data model. Do not point the current client at `workspaces/{workspaceId}`, copy legacy data, deploy rules, or alter production Firebase until:
- a versioned workspace repository/client adapter exists;
- owner bootstrap and membership lifecycle are secured;
- a backup and idempotent migration plan is reviewed;
- emulator tests cover batch atomicity, duplicate/retry behavior, offline retry, multi-roll sales, disabled users, and authorization boundaries;
- the owner explicitly approves production migration and deployment.

## Current status

The incoming-stock, purchase-intake, and sale transactions are development-branch prototypes. The sale adapter has unit tests in the same Node test suite, pending CI verification. Neither is connected to the production app; employee sale writes remain denied. This is not a completed employee feature. No production app, production Firestore rules, or existing user data has been changed.


## Purchase transaction prototype (not enabled)

Files:
- `js/employee-purchase-operation.js`: injected-SDK transaction adapter for purchase intake.
- `tests/employee-purchase-operation.test.js`: unit tests for multi-line/multi-roll stock increases, idempotent retry, collisions, and rollback on a missing roll.

The prototype commits the purchase header, write-only cost lines, grouped roll quantity increases, matching purchase stock events, and an operation receipt in one Firestore transaction. Purchase events must reference the matching purchase header and line IDs; line documents must match their event and invoice. Employees cannot read purchase headers, lines, or the stock-event ledger. The owner retains read access. The operation response deliberately omits purchase cost totals.

The initial supported limit is eight purchase lines per transaction to stay conservative with Firestore Rules document-access limits. Only existing rolls can be received; creating new inventory records remains owner-only. Purchase rules and the adapter are not connected to the production app and must pass emulator tests before further integration.


Purchase intake guardrail: the adapter and Firestore Rules both enforce a maximum of eight lines per transaction. This is intentionally conservative for Firestore Rules document-access limits; larger invoices must be split into separate approved transactions or handled by a separately designed trusted backend, not by weakening the Rules.
