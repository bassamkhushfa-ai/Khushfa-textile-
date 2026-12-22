# Employee-safe shared data contract

## Status
Design specification only. This file does not change application behavior, production Firestore data, rules, or the published app.

## Why the existing sync cannot be shared
The current browser sync is account-scoped at `users/{uid}/{collection}/{id}`. It uploads and downloads complete JSON records for inventory, movements, sales, and purchases. The inventory and roll objects include `buy`; sale lines include `c`; sales can include customer and payment fields. Giving an employee access to the owner's existing path would expose private financial data. Hiding fields in the interface is not a security boundary.

## Workspace identity and membership
- A workspace has a stable, random ID unrelated to an employee UID.
- Membership is stored at `workspaces/{workspaceId}/members/{uid}`.
- Membership fields: `role` (`owner` or `employee`), `active` (boolean), and audit metadata.
- The owner alone provisions and disables memberships. Employees cannot create or change membership records.
- No client-side role flag is trusted; Firestore Rules are authoritative.

## Proposed collection boundaries

| Path | Employee access | Data contract |
|---|---|---|
| `workspaces/{id}/inventory/{itemId}` | Read only | Employee-safe item identity, group, warehouse, roll IDs/names and current quantities. Must not contain `buy`, supplier prices, valuation, or profit. |
| `workspaces/{id}/stockEvents/{eventId}` | Read and create | Append-only quantity events with item/roll IDs, event type, quantity, date, actor UID, and a non-financial note. No cost fields. No update/delete. |
| `workspaces/{id}/sales/{saleId}` | Create only | Employee-created operational sale payload, with actor UID and sale lines limited to item/roll IDs, quantity, selling price, and permitted customer/payment details. Never include `c`, cost, margin, or profit. Employee cannot read, update, or delete saved sales. |
| `workspaces/{id}/purchaseIntake/{purchaseId}` | Create only | Employee-submitted purchase entry. May contain supplier and purchase prices because the employee is allowed to enter a purchase, but the employee must not read the saved document after creation. Owner can read it. |
| `workspaces/{id}/privateFinance/{docId}` | No access | Owner-only purchase-cost details, profit calculations, customer credit balances, and other financial records. |
| `workspaces/{id}/members/{uid}` | Own membership get only | Role and active status. Only owner manages memberships. |

The final paths and exact field lists must be reflected in Rules and tests before any application code uses them. The generic workspace catch-all remains owner-only.

## Critical write and stock-consistency constraints
1. Employee writes are append-only where possible. Saved sales, purchase submissions, and stock events cannot be updated or deleted by employees.
2. Every employee-created document must have `actorUid == request.auth.uid`; clients cannot impersonate another employee.
3. Rules must validate exact allowed keys and value types. Denying a read does not by itself make a write safe.
4. Purchase intake is write-only for employees because purchase prices are private after submission.
5. The inventory projection must not be trusted as an editable client-side quantity. Stock changes need a concurrency-safe design that prevents two employees from selling the same remaining quantity.
6. A sale and its stock effects must be committed atomically, or represented by a transaction-safe command/ledger design. The current sync adapter does not expose a batch-write API, and the current application stores a full mutable local snapshot. This must be addressed before enabling multi-user sales.
7. Do not copy complete legacy records into workspace collections. Build explicit allowlisted projections; never serialize an entire legacy inventory, sale, or purchase object into an employee-readable document.
8. Owner-only private records remain in the owner's existing UID namespace during the first rollout. No migration or deletion is authorized.

## Development repository adapter (not connected)

`js/employee-workspace-repository.js` is a dormant, dependency-injected repository prototype. It subscribes to workspace inventory item documents and their roll subcollections, then returns only an explicit safe client projection. It exposes separate methods that delegate incoming stock and sale commands to the transaction adapters. It is not imported by the production application, does not discover or assign a workspace, does not create memberships, and does not migrate or write legacy data. The caller must supply a verified workspace ID and authenticated UID; Firestore Rules remain the authority for access.

## Open engineering gates
- Review and finish the sale/stock transaction protocol and corresponding Firestore Rules; sale writes remain denied until the exact schema and complete-invoice checks are verified.
- Add workspace bootstrap for the owner without allowing self-assigned owner roles.
- Add an employee-safe projection builder with an explicit field allowlist and tests proving `buy`, `c`, profit, and credit balances are absent.
- Extend Emulator tests for employee inventory reads, append-only stock events, create-only sales, write-only purchase intake, actor UID enforcement, and denial of every private finance read.
- Add multi-device, offline, retry/idempotency, and duplicate-submit tests.
- Keep production rules, main branch, live Firebase data, and published app unchanged until the owner approves a tested rollout.
