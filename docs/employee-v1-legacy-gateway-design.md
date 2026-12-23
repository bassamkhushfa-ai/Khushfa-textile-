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


## Exact legacy integration contract discovered in the installed app

The production sync listener in `js/firebase-sync.js` watches each collection at `users/{authenticatedUid}/{collection}`. Every normal collection document is a wrapper with:
- `u`: numeric update timestamp;
- `del`: boolean tombstone;
- `d`: JSON string containing the complete legacy record.

For a new employee sale, the trusted gateway must create a wrapper at:
`users/{configuredOwnerUid}/sal/{serverAssignedSaleId}`
with `{u: serverTimestampMs, del: false, d: JSON.stringify(legacyInvoice)}`.
The owner app's existing `onSnapshot("sal")` listener will then deserialize and apply the invoice, provided the document ID is new and the wrapper timestamp is valid. Employee invoice IDs must use a reserved prefix (for example `emp_`) to avoid colliding with owner-generated IDs.

Use the existing membership contract from the earlier employee-permissions design:
`workspaces/{configuredWorkspaceId}/members/{employeeUid}`, requiring `role === "employee"` and `active === true`. The gateway obtains the employee UID from Firebase token verification, never from the request body. The workspace ID and owner UID are server configuration; the employee cannot select another owner's UID or workspace.

A separate create-only idempotency receipt belongs outside the generic sync collections, for example:
`users/{ownerUid}/employeeOperations/{operationId}`.
The receipt stores the SHA-256 payload fingerprint, employee UID, resulting sale ID, invoice number, and safe totals. Same operation ID + same fingerprint returns the prior result; a different fingerprint is rejected.

The invoice number must be assigned by the server using the same `max(parseInt(s.no, 10)) + 1` rule as the installed app's `nextNumber()`. It must not trust an employee-provided invoice number. Employee sale records must preserve the existing fields used by the manager app, including `kind: "rt" | "ws"`, `cust`, `phone`, `disc`, `paid`, `accountFxRate`, and line fields `mid`, `rid`, `name`, `num`, `roll`, `q`, `p`, and private `c`. The `c` value is derived only from owner-side inventory data and never returned to the employee.

## Two production blockers found during integration review

### Exchange rate is currently device-local

The installed app's exchange rate is stored only in browser localStorage under `khushfa-stock-usd-syp-rate`, defaulting to 150. It is not part of the current Firebase sync collections. A Worker cannot safely know the manager's current rate from Firestore today, and it must not accept the rate from an employee request.

Before any employee invoice is enabled, the manager app needs to publish the current rate to an owner-only Firestore settings document (for example `users/{ownerUid}/employeeGateway/settings`) whenever the manager changes it and on owner sign-in. The Worker reads that trusted value in the transaction. If it is absent or stale, employee invoice creation fails closed.

### Concurrent owner sales and offline owner devices

A Worker-only lock can serialize employee requests, but it cannot protect stock from the current manager app's direct/offline sales and stock movements. The manager app currently saves locally and later pushes records independently through `firebase-sync.js`; an offline manager sale is invisible to the Worker. Therefore a Worker that only handles employee sales cannot guarantee no overselling when the manager also sells or adjusts stock.

A production-safe rollout must route every stock-affecting owner operation (sales, stock movements, roll/inventory changes) through the same transaction/lock protocol, or explicitly disable employee sales whenever an owner device can have unsynced stock changes. The latter cannot be reliably enforced from the server with the current offline-first client. This means owner-side sync integration is a required part of the gateway rollout, not an optional later enhancement.

## Required server transaction sequence

1. Verify Firebase ID token and derive employee UID.
2. Read the configured workspace membership; reject inactive or non-employee members.
3. Read the owner-only exchange-rate document and an owner-wide stock/sales revision lock.
4. Read the legacy `stk`, `mov`, and `sal` documents needed to reproduce the exact installed roll balance and invoice-number calculation.
5. Check the idempotency receipt. If a prior matching receipt exists, return it without writing again; reject key reuse with a different payload.
6. Validate selected material/roll IDs, warehouse, available quantity, catalog sale price, registered credit-account identity, totals, and saved exchange rate.
7. Derive private line costs from owner inventory and build the legacy invoice plus the exact `{u,del,d}` wrapper.
8. Atomically create the new `sal` wrapper and idempotency receipt, and advance the revision lock. Re-check all reads on transaction retry.
9. Return only the safe receipt. The employee must never receive the serialized legacy invoice or private cost fields.

The transaction must also coordinate with manager-originated stock changes. Until the owner app's write path participates in the same lock/transaction protocol, this server sequence is a prototype design, not a production-safe guarantee.


## Owner-approved online-only operating rule

The owner has approved this operating rule for Employee V1: when employee permissions/gateway mode is enabled, the manager device and employee device must both be online for sales and any stock-changing operation. Offline changes must not be queued for later upload; the action is rejected before it is committed locally and the UI explains that an internet connection is required. This rule does not alter normal operation while employee mode is disabled.

This approval is a product requirement, not proof that the current application enforces it yet.

### Shared online transaction protocol

A server-controlled owner settings document must hold at least:
- `employeeGatewayEnabled: true`;
- `onlineOnly: true`;
- the trusted USD/SYP exchange rate;
- a monotonically increasing `stockRevision`;
- owner-device sync lease metadata, including last successful complete sync time and pending-write count.

The manager application must not publish a fresh sync lease merely because `navigator.onLine` is true. It may publish it only after authentication, initial Firestore snapshots, and every pending stock-affecting write have completed successfully. A pending or failed write invalidates the lease. A lease older than the configured short TTL (initial test value: 30 seconds) is stale and employee operations fail closed.

The manager and employee must use the same Firestore transaction lock/revision for all stock-changing operations. The transaction reads the revision and all affected legacy records before any write, validates stock and prices, writes the legacy wrapper(s), and increments `stockRevision` atomically. The employee sale and manager sale/movement/purchase/roll-change paths must share this protocol. A client-only online check is not a substitute for the transaction lock.

The new pure module `workers/employee-gateway/src/online-mode.mjs` codifies fail-closed request checks, manager sync lease checks, and monotonic revision increments. Its tests do not yet connect those checks to Firestore or the installed UI.

### Required enforcement before release

1. Route manager sale creation, sale void/restore, stock movement in/out/adjustment, purchase receipt, roll creation/deletion, and material stock edits through the shared transaction protocol whenever employee mode is enabled.
2. Reject each such action before local mutation if offline, the owner sync lease is stale, any write is pending/failed, or the gateway is unavailable.
3. Make the UI await server acknowledgement before showing success or updating the committed local snapshot. Preserve a draft for retry; do not silently queue an offline stock operation.
4. Employee catalog reads and sale writes require the manager sync lease to be fresh, online mode enabled, employee membership active, and a valid trusted exchange rate.
5. Add integration tests proving that simultaneous manager/employee sales against the same roll serialize correctly, an offline manager cannot create a local stock change while the gateway is enabled, and a manager's pending/failed write blocks employee sales.
6. Verify the same behavior on a dedicated staging Firebase project with a copied backup before any production credentials or deployment.

Until all six gates pass, employee mode remains disabled and no production Worker is deployed.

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
