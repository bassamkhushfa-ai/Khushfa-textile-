# Employee Atomic Operations Plan

## Current safety gate

The incoming-stock-only transaction protocol is implemented on this development branch and is being verified by Firestore Emulator tests. It is not connected to the production app. Employee sale headers and sale lines remain denied.

Employee purchase-intake submission remains a separate write-only path. It does not update inventory and must not be described as a completed employee purchase workflow.

## Implemented stock operation prototype

Files:
- `js/employee-stock-operation.js`: injected-SDK transaction adapter.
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
- Employee purchase intake does not yet update stock.
- Employee roll quantity writes are only available through the transaction protocol; the app has not yet been wired to call it.
- Owner workspace bootstrap, membership lifecycle, and workspace data repository are not implemented.
- The legacy app continues syncing complete records under `users/{uid}`; no migration or shared workspace connection exists.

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

The stock transaction is a development-branch prototype, pending emulator CI verification and later app integration. This is not a completed employee feature. No production app, production Firestore rules, or existing user data has been changed.
