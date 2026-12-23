# Employee V1 — Legacy Data Gateway Design

## Status
Development design only. This document does not modify the published app, Firebase rules, Firestore data, or deploy a Worker. It is a proposed replacement for the incomplete shared-workspace migration path.

## Decision to evaluate
Prefer a trusted API gateway over moving the store's existing records into a second data model.

- Keep the manager's current records at `users/{ownerUid}/{collection}/{recordId}`.
- Employees authenticate with their own Firebase Auth accounts.
- Employees never read the owner's Firestore namespace directly.
- A Cloudflare Worker authenticates the employee, checks active membership, reads the required owner records with a server-only credential, validates the operation, and writes the resulting legacy-compatible record.
- The Worker returns only employee-safe fields. It never returns purchase cost, line cost, profit, or private manager data.
- The existing manager app continues receiving newly created sales through its current Firestore listener and keeps using its existing sales and stock calculations.

This avoids an initial bulk migration and avoids running the existing 1,000-expression Firestore Rules path for employee invoice writes. It still requires careful transaction and integration testing; it is not approved for production.

## Why this may fit the existing application better
The live app stores full records as JSON in the `d` field of per-user documents, wrapped with sync metadata `u` and `del`. Its current inventory calculation is:
- Start each roll at `roll.open`.
- For each movement on that material/roll, subtract quantity only when `t === "out"`; add the signed quantity for every other movement type (including negative `adj`).
- Subtract quantities from every non-void sale line.
- Ignore movement or sale references whose material/roll no longer exists.

A Worker can preserve the existing invoice record shape and let the manager's current listener update the KAPP snapshot. No legacy records need to be rewritten or moved.

## Proposed employee API

### 1. Read-only employee catalog
`GET /api/employee/catalog`
- Requires a valid Firebase ID token and active employee membership.
- Returns only item ID/name/group/number, wholesale and retail sale prices, roll ID/name/warehouse/current available quantity, and the customer-account selector data needed for the invoice screen.
- Does not return material `buy`, roll `buy`, invoice line `c`, profit, or owner-only settings.
- Uses the same inventory calculation as the installed app, including signed adjustment movements.
- Must return a clear unavailable/error state rather than a partial or stale catalog.

### 2. Create invoice
`POST /api/employee/sales`
- Employee may create a new invoice only; no update, void, or delete.
- Supports 1–4 invoice lines and all three warehouses. Repeated deductions for the same roll are aggregated before stock validation.
- Accepts sale kind, customer/account identity, date, note, discount, paid amount, item/roll IDs, quantities, and sale prices. The Worker assigns the invoice number from a server-controlled counter; it never trusts a number supplied by the employee.
- The server checks each selected item/roll, warehouse, available quantity, sale price, invoice arithmetic (rounding the summed line products exactly like the installed app), and customer-account rules.
- The employee payload must never contain cost fields. The Worker derives line cost from private owner records and stores `c` only in the legacy invoice document so manager profit reporting continues to work.
- Writes a legacy-compatible `sal` document under the owner's UID, with `u`, `del:false`, and `d: JSON.stringify(invoice)`, plus a unique idempotency key.
- The response contains only invoice number, total, paid/remaining amounts, and a safe confirmation. No cost or profit.

### 3. Customer account and payment behavior
- Employees may select existing customer accounts and create credit invoices for them.
- The existing account calculation is preserved: invoice net and invoice-paid amounts are converted from SYP to USD using the invoice's saved `accountFxRate`; opening balances and customer payments are in USD.
- A credit invoice must use an existing account. The Worker validates the account and records the sale with the same customer name/key convention used by the current app.
- Employee payments, if enabled, are created through a separate idempotent Worker operation as legacy `customerPayment` records in USD. The Worker checks the current balance before accepting a payment.
- Creating/deleting accounts, changing opening balances, editing old invoices, and voiding invoices remain manager-only in V1.
- Customer name/phone and outstanding balance are employee-visible in V1 because the stated restriction is on purchase costs and profit. This visibility must be separately configurable if the owner wants it hidden.

## Atomicity and concurrency
The Worker must not validate stock from a stale client snapshot.

A first implementation may read the required legacy inventory/movement/sales documents inside a Firestore transaction, calculate stock using the exact installed-app rules, and use a workspace-wide sale lock/revision document to serialize concurrent employee sales. It then writes the new legacy sale and advances the lock in the same transaction. If Firestore transaction query semantics or document volume make this unsafe or too costly, stop and use per-roll canonical balance documents with a tested owner-sync adapter; do not silently weaken stock validation.

All reads must happen before writes. A repeated idempotency key with the same payload returns the prior receipt; the same key with a different payload is rejected. A transaction conflict retries from fresh data. A sale must never partially deduct stock or partially create an invoice.

## Membership and security
- Membership is stored separately at `workspaces/{workspaceId}/members/{uid}`, with `role:"employee"` and `active:true`.
- Only an owner-controlled flow can activate or deactivate a member. The client cannot self-assign a role or choose an arbitrary owner UID.
- The Worker must verify the Firebase ID token, derive UID from the verified token, resolve the configured owner UID/workspace, and check membership on every request.
- No service-account key or Worker secret may appear in browser code, Git history, or logs.
- The service account is privileged and bypasses Firestore Rules. Use a dedicated non-production Firebase project for all tests, minimal practical IAM, strict CORS, request size limits, rate limits, audit logs, and generic error responses.
- Employees must not receive raw Firestore documents, serialized legacy snapshots, or error messages containing private data.

## Data and behavior compatibility gates
1. Prove the Worker reads and writes the exact existing wrapper shape and that the owner app's `onSnapshot` applies the new invoice without conflict or overwrite.
2. Prove stock calculations match `js/inventory-core.js` for opening stock, `in`, `out`, negative `adj`, void sales, repeated roll lines, and missing historical roll references.
3. Test 3-line and 4-line invoices spanning warehouses 1, 2, and 3; concurrent sales against the same roll; duplicate submission; stale price; insufficient stock; invalid roll/warehouse; employee deactivation; and token expiry.
4. Test cash and credit invoices, partial payment, zero payment, discount, account lookup, customer payment, and USD/SYP conversion using the saved invoice rate.
5. Prove employee responses and catalog results contain no `buy`, `c`, cost, margin, profit, or manager-only records.
6. Prove the manager sees the invoice and correct profit after sync, and existing local data remains unchanged.
7. Test offline/reconnect and owner/employee on separate devices.
8. Run against a dedicated staging project and a copied backup. Never test restore or migration on the live store.

## Backup-specific compatibility findings to resolve
- The supplied backup contains historical movements whose roll IDs are no longer present in the current inventory. The installed app ignores these movements because its roll-balance map has no matching key. A migration preview must report these as non-blocking historical orphans, not treat them as stock that can be reassigned.
- The backup contains sale lines with blank catalog wholesale/retail prices but a saved invoice price. The installed app permits an explicit line price. New employee sales for such an item must be blocked until an owner sets a valid catalog sale price; historical invoices must retain their saved line price and must not be repriced.
- Customer account, opening-balance, and payment rows share the `sal` collection with invoices but are not invoices. Any count, migration, or API parser must classify these record types explicitly.

## Prototype modules now covered by local tests

- `legacy-stock.mjs` mirrors the installed stock calculation, including signed adjustments, void invoices, all three warehouses, and ignored historical orphan references.
- `employee-invoice.mjs` validates 1–4 lines, all three warehouses, repeated-roll aggregation, saved FX price rules, registered-account credit, partial payments, and server-only derivation of the legacy line-cost field. Its employee-safe response excludes costs and profit.
- `customer-credit.mjs` mirrors the current USD account balance calculation and validates USD customer-payment entries.
- These are pure prototype helpers only. They are not yet called by a deployed API, and they do not prove Firestore transaction atomicity or app integration.

## Explicit non-actions
- Do not change the production Firestore rules.
- Do not modify the installed application or its main branch.
- Do not migrate or overwrite existing records.
- Do not deploy a Worker or create production secrets.
- Do not ask for employee email addresses until the end-to-end staging flow is ready.
- Do not mark the employee feature complete until all compatibility and security gates above pass.
