# Employee Atomic Operations Plan

## Current safety gate

Employee creation of sales, sale lines, stock events, and roll quantity updates remains denied by Firestore Rules. Employee purchase-intake submission is separately allowed as write-only intake and does not itself mutate inventory.

Do not relax these denials until the client writes a complete operation atomically and emulator tests prove both permitted and rejected cases.

## Required stock operation contract

A stock operation must use one Firestore write batch (or transaction) containing:
1. An update to exactly one roll quantity.
2. Creation of exactly one immutable stock event.
3. A shared operation/event ID stored as `lastEventId` on the resulting roll and as the event document ID.
4. The event records workspace, item, roll, actor UID, operation kind, signed quantity delta, and server timestamp.

Rules should use `getAfter()` to compare the resulting roll and event in the same atomic commit. The resulting roll quantity must equal the prior quantity plus the event delta, and the event actor must equal the authenticated employee. A standalone roll update or standalone event create must be rejected.

## Required sale operation contract

A sale operation must be one atomic batch containing:
1. A sale header with a unique operation ID and actor UID.
2. Every sale line, each linked to its item and roll.
3. One stock event per affected roll (aggregate quantities by roll before writing).
4. One resulting roll update per affected roll, with a matching event ID or operation ID.

Rules must verify each line's item/roll references, quantity totals, actor UID, and matching after-state roll/event changes. Employees must remain unable to read sale headers, lines, costs, profit, customer credit balances, or purchase costs after submission.

## Compatibility and migration constraints

The production app currently syncs existing collections beneath `users/{uid}` using serialized whole-record documents. That is not the proposed shared-workspace data model. Do not point the current client at `workspaces/{workspaceId}`, copy legacy data, deploy rules, or alter production Firebase until:
- a versioned workspace repository/client adapter exists;
- owner bootstrap and membership lifecycle are secured;
- a backup and idempotent migration plan is reviewed;
- emulator tests cover batch atomicity, duplicate/retry behavior, offline retry, multi-roll sales, disabled users, and authorization boundaries;
- the owner explicitly approves production migration and deployment.

## Current status

This document is a design gate, not a claim that atomic employee sales or stock operations are implemented. The employee operational writes remain denied.
