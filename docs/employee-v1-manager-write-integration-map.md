# Manager write-path integration map — Employee V1

## Scope and safety

This document records the actual write paths inspected in `main` on 2026-12-23. It is a development checklist only. It does not change the installed app or live Firebase data.

The owner's approval is to require internet connectivity on both manager and employee devices whenever Employee V1 is enabled. This cannot be enforced by checking `navigator.onLine` alone. Every stock-changing operation must wait for an authoritative server transaction and must not commit to the local snapshot first.

## Current app behavior that must be replaced in Employee V1 mode

### 1. Local persistence is synchronous and mutation-first

In `js/measurement-app.js`, the generic `ledSave(c)` currently performs:
```js
localStorage.setItem(c.key, JSON.stringify(c.arr));
if (window.__ks) window.__ks();
```

Callers mutate the in-memory array before calling `ledSave`. The function then asks `firebase-sync.js` to push changes asynchronously. It does not await or return the Firestore write result. A simple offline guard inside `ledSave` would therefore be too late: the arrays have already changed, and many operations save multiple collections in sequence.

### 2. The current cloud push does not provide a reliable success/lease signal

In `js/firebase-sync.js`:
- `push()` snapshots the complete local KAPP state and creates independent per-document Firestore transactions.
- Each queued write catches its own error and only sets `lastErr`; it does not reject the aggregate `Promise.all(tasks)`.
- The aggregate promise can therefore resolve even when one or more documents failed to upload.
- There is no authoritative pending-write counter exposed to the app.
- `syncReady` becomes true after each collection has emitted one non-cache snapshot; this does not prove that all local writes have reached Firestore.
- Offline edits remain in localStorage and are retried later by the timer / visibility handler.

Consequently, the current sync badge and `syncReady` flag cannot be used as a trusted owner-online lease. A new lease must be based on explicit success acknowledgements from the server transaction path, not the existing push loop.

## Stock-affecting manager operations found in the installed app

All the following must use the same owner stock revision / Firestore transaction protocol while Employee V1 is enabled.

| Operation | Existing function / path | Collections affected |
|---|---|---|
| New/edit material, sale prices, buy cost, opening stock | `skMatSave()` | `stk` |
| Add a roll and initial quantity | `skIn()` (writes roll, then calls `skAddMov()`) | `stk`, `mov` |
| Stock out | `skOut()` → `skAddMov()` | `mov` |
| Stock count adjustment | `skAdj()` → `skAddMov()` | `mov` |
| Delete a roll | `skRollDel()` | `stk` |
| Delete a material and its movements | `skMatDel()` | `stk`, `mov` |
| Receive external purchase / create external item, roll and incoming movement | `skPurchaseSave()` | `stkg` (sometimes), `stk`, `mov`, `pur` |
| Create external sale item while composing an invoice | `skAddExternalLine()` | `stkg` (sometimes), `stk` |
| New/edit sale invoice | `skSaleSave()` | `sal` (sale record also changes computed stock) |
| Void / restore sale invoice | `skSaleVoid()` | `sal` (sale record changes computed stock) |

Additional financial/account operations that must be serialized and idempotent, even though they do not change physical stock:
- `skAccountSaveNew()`, `skAccountSaveOpening()`, `skAccountSavePayment()`, and account deletion/edit paths write customer account events into `sal`.
- Employee payments must not be applied from a stale balance; they need the same server-side idempotency and account-ledger transaction protection.

The current application also has automatic normalization/backfill paths (roll migration and cost snapshots) that call `ledSave` during startup. These must be separated from user-initiated transactions or migrated safely before the online-only mode can be enabled. Do not treat startup migration writes as harmless while the gateway is active.

## Required refactor shape

### A. Introduce an awaited transaction coordinator

A manager action must:
1. Check that Employee V1 mode is enabled and that the manager has a live authenticated session.
2. Keep the current local snapshot unchanged while the user is composing/confirming the operation.
3. Build a typed operation request with a unique idempotency key. Do not send employee/manager-supplied cost or profit fields as authoritative values.
4. Send the request to the trusted Worker with the current Firebase ID token.
5. The Worker verifies manager/owner identity, validates the request against current owner records, checks the shared stock revision and current exchange rate, and commits all legacy wrapper writes plus the new revision in one Firestore transaction.
6. Only after a successful server response, apply the authoritative response to KAPP/localStorage and update the sync metadata.
7. On timeout, conflict, or offline error, keep the prior local snapshot intact and keep the operation draft available for retry. Retry with the same idempotency key.
8. On any failure, show an explicit Arabic error and do not print a success receipt.

### B. Typed operation coverage

The Worker must support at least:
- `sale.create` and `sale.void_restore`;
- `stock.material.create_update`;
- `stock.roll.add_delete`;
- `stock.movement.in_out_adjust`;
- `purchase.receive`;
- `customer.account.create_opening_update`;
- `customer.payment.create`.

Each operation must declare every affected legacy collection/document before commit. The Worker derives costs and invoice numbers, preserves existing legacy record fields, writes `{u, del, d}` wrappers, and advances `stockRevision` atomically. All reads precede writes.

### C. Initial snapshot / lease

The manager publishes a short-lived lease only after:
- Firebase Auth is valid and the UID is the configured owner;
- all 12 legacy collection listeners have completed their initial server-backed snapshots (not cache snapshots);
- no unresolved local-vs-cloud sync conflicts exist;
- no queued or failed legacy writes remain;
- the owner app has loaded the current server revision and trusted exchange rate.

The lease must be renewed by successful server acknowledgements, not by a timer alone. The Worker fails closed when the lease expires, the manager goes offline, or a pending write is reported. A browser tab closing should cause the lease to expire naturally.

## Critical design constraint: no direct legacy writes while gateway mode is enabled

The existing `firebase-sync.js` currently uploads every changed record directly to `users/{uid}/{collection}/{id}`. If Employee V1 mode is enabled, any stock-affecting record that bypasses the Worker can invalidate the shared lock. The app must route those writes through the Worker and suppress the legacy direct push for the corresponding committed records. A conflict-resolution action must also be disabled or routed through a manager-only repair operation while Employee V1 mode is active.

## Test matrix before production

1. Offline manager cannot create a sale, purchase, movement, material, or roll mutation; no local array or localStorage value changes.
2. Online manager action waits for the server commit before success/printing.
3. Worker outage leaves the prior local snapshot untouched and preserves the draft.
4. Manager and employee concurrently sell the same roll; exactly one succeeds if stock only covers one sale.
5. Manager purchase and employee sale racing against the same revision serialize correctly.
6. Manager stock adjustment and employee sale racing serialize correctly.
7. Void/restore sale updates stock revision atomically and cannot restore into insufficient stock.
8. Duplicate retry with same operation key returns the prior receipt; changed payload under the same key is rejected.
9. Failed direct Firestore push cannot silently report success or renew the owner lease.
10. Existing records remain unchanged; new manager and employee writes are visible on both devices with the expected legacy schema.
11. Customer payment and credit invoice racing against one account balance cannot over-collect.
12. Employee responses/catalog never include material buy, roll buy, invoice line `c`, cost, margin, or profit.

## Current status

- Owner online-only requirement approved.
- Pure online-mode policy and unit tests exist on the Employee V1 branch.
- The manager UI, `ledSave`, Firebase sync push, and actual Firestore transaction routes are not yet refactored.
- No Worker endpoint for legacy owner operations has been deployed.
- No staging Firebase project is available, so Firestore emulator/staging integration remains a required gate.
- Do not enable employee mode, merge the gateway, or deploy it until the above coverage and staging tests pass.

## Tested client commit primitive

The pure module `workers/employee-gateway/src/manager-operation.mjs` now implements the required client-side ordering:
- reject disabled/offline operations before obtaining a token or sending anything;
- obtain the manager ID token;
- send the typed operation with a stable idempotency key;
- accept only a matching server acknowledgement;
- apply the local snapshot only after that acknowledgement;
- preserve the draft and leave local state unchanged on server failure or malformed acknowledgement.

This module is not wired into `measurement-app.js` yet. Its tests validate the sequencing contract only; they do not claim that the installed manager UI now blocks offline changes.


## Confirmed write paths from the current production source

A direct inspection of \`js/measurement-app.js\` on \`main\` confirms:
- \`ledSave(c)\` is a synchronous localStorage writer and invokes \`window.__ks()\` without returning/awaiting the cloud promise.
- \`skSaleSave()\` mutates \`skSal\` (and assigns \`skNextNo()\`) before calling \`ledSave(LED.sal)\`; it then updates the draft, rerenders and displays success.
- \`skSaleVoid()\` mutates the existing sale's \`void\` flag before \`ledSave\`.
- \`skPurchaseSave()\` mutates \`skGrp\`, \`skMat\`, \`skMov\`, and \`skPur\` before a sequence of separate \`ledSave\` calls.
- \`skIn()\` mutates the material's roll list and saves \`stk\`, then calls \`skAddMov()\` which separately appends and saves \`mov\`. A failure between these calls can leave a partial local operation.
- \`skOut()\` and \`skAdj()\` call \`skAddMov()\`, which immediately appends and saves a movement.
- \`skRollDel()\` mutates the roll array before saving \`stk\`; \`skMatDel()\` removes movements and material before two separate saves.
- \`skAddExternalLine()\` creates an external group/material locally while composing a sale, before the invoice is committed.
- Customer account create/opening/payment/delete operations append or mutate entries in \`skSal\` and then call \`ledSave\`.

These are not hypothetical code paths. They show why Employee V1 mode cannot safely be activated by adding a check to the generic save function. The manager UI must build an immutable operation plan from a draft, let the Worker validate/commit it, and only then replace the affected local arrays.

## New HTTP gateway boundary

The branch now includes:
- \`workers/employee-gateway/src/http-handler.mjs\`: a POST-only \`/api/employee/sales\` route with origin validation, bearer-token verification via Firebase Identity Toolkit, server-derived actor UID, server-configured owner/workspace, bounded request body, and safe error responses.
- \`workers/employee-gateway/src/google-service-token.mjs\`: exchanges a service-account assertion for a short-lived Google Datastore access token. Emulator mode uses a local token.
- \`workers/employee-gateway/src/firestore-rest.mjs\`: transaction REST adapter.
- \`workers/employee-gateway/src/employee-legacy-sale.mjs\`: transaction planner for the legacy sale wrapper and idempotency receipt.

This is still a development endpoint. It has not been deployed, has no production secrets configured, and has not been tested against a real Firebase project. The route intentionally requires an existing trusted settings document and fresh owner sync lease; absent configuration rejects the sale.

## Two blocking issues still open

1. **Manager transaction coverage:** the production manager code still uses mutation-first \`ledSave\` and delayed direct Firestore sync. The new endpoint does not solve manager/employee concurrency until all manager stock operations are routed through the same transaction protocol.
2. **Invoice counter migration:** Manager and employee transactions now both require the same pre-initialized `nextInvoiceNumber` in `users/{owner}/employeeGateway/settings`, assign the number from it, and advance it atomically with the sale. Neither path falls back to scanning legacy sales. A safe owner-only initialization/migration is still missing: it must inspect existing `sal` records, determine the highest valid legacy invoice number without ambiguity, and initialize the counter transactionally; otherwise it must fail closed. Do not initialize a fixed number or enable sales before this migration.

The manager lease must not be published from the old sync loop: individual failures are swallowed and the aggregate push promise can still resolve. Lease renewal must be tied to acknowledged Worker commits and a fully reconciled initial server snapshot.


## Owner-side transaction primitive added

A new pure server-side coordinator, \`workers/employee-gateway/src/manager-legacy-operation.mjs\`, has been added for manager-originated changes. It:
- requires the authenticated actor UID to equal the configured owner UID;
- requires Employee V1 to be explicitly enabled and online-only;
- checks the manager's expected \`stockRevision\` and rejects stale drafts;
- restricts each operation type to its allowed legacy collections;
- reads the existing stock, movement, and sale snapshots before queuing writes;
- applies the proposed changes to a copy and rejects any result that would make stock negative;
- assigns new sale numbers only from the pre-initialized shared counter in settings and advances it in the same transaction; missing, invalid, or exhausted counters are rejected.
- writes legacy wrappers, advances the revision/counter, and creates an idempotency receipt in one Firestore transaction;
- returns the committed wrappers so the manager UI can apply them only after acknowledgement.

Supported operation types in this first server primitive are \`sale.create\`, \`sale.update\`, \`sale.void_restore\`, \`stock.material.save\`, \`stock.roll.save\`, \`stock.movement\`, \`purchase.receive\`, and \`customer.account\`.

This is not yet connected to the manager UI or the HTTP router. In particular, the manager must create a draft delta without mutating the current arrays, submit it with the current revision, then apply the returned wrappers. The old \`ledSave\` path must be bypassed for these operations while Employee V1 is enabled. The current server primitive validates collection scope and resulting stock, but action-specific completeness rules and full manager UI integration still need additional work.


## HTTP routes and latest test result

The Worker handler now exposes two development routes:
- \`POST /api/employee/sales\`: verifies the Firebase ID token, derives the employee UID from the verified identity, then calls the employee transaction.
- \`POST /api/manager/operations\`: verifies the Firebase ID token, passes the verified UID to the owner-only manager transaction, and ignores any client-supplied owner/actor identifiers.

Both routes share origin checks, a 64 KB request limit, server-side project/owner/workspace configuration, service-account token exchange, and generic error responses. The manager route only permits the configured owner UID at the transaction layer.

Latest verified GitHub Actions run on the development branch: 112 tests passed, 0 failed (run 242). These are Node unit tests with fake Firestore/auth dependencies. They do not validate real Firestore transaction behavior, Cloudflare deployment, browser integration, or production records.

## Additional guardrails

- New manager stock movements must point to an existing material and roll and use a valid movement type/quantity.
- New manager sale lines must point to an existing material and roll unless explicitly marked as external.
- A manager operation that would create negative stock is rejected.
- Material deletion must atomically tombstone its movement history and is rejected if any sale history references that material.
- Roll deletion is rejected if an active sale line references that roll.
- Manager retries check the idempotency receipt before rejecting a stale revision, so a lost HTTP acknowledgement can be safely retried with the original key.
- The shared invoice counter is required by both manager and employee sale transactions and advances atomically with each sale. Its one-time migration from legacy invoice history has not yet been implemented.

## Remaining blockers before UI integration or release

1. The manager application is still mutation-first. The new manager endpoint does not automatically make the current buttons use it.
2. The employee catalog/read endpoint and manager state/revision read endpoint now exist, with allowlisted responses and fail-closed checks. They are server/transport primitives only and are not yet connected to the application UI.
3. The manager client must mark committed wrappers in its Firebase sync metadata so the old background push does not re-upload them or create false conflicts.
4. The legacy background push must be suppressed for gateway-managed collections while Employee V1 is enabled; all old pending stock writes must be reconciled first.
5. External sale items and the full customer-credit payment workflow still need manager/employee operation-specific support.
6. The transaction currently reads the full \`stk\`, \`mov\`, and \`sal\` collections. A bounded-size guard and a scalable stock projection/counter strategy must be agreed before the store grows beyond the current modest dataset.
7. Staging Firebase project and a copied backup are still required before any real Firestore integration test.

No app UI file, Firebase production document, Worker deployment, or production data was changed in this step.


## Browser gateway transport added

The branch now includes `workers/employee-gateway/src/gateway-client.mjs` and focused tests in `test/gateway-client.test.mjs`.

The transport:
- posts only to `/api/manager/operations` over HTTPS (localhost is allowed for development);
- sends the Firebase ID token as a bearer token and omits browser credentials/cookies;
- sends the idempotency key as `operationId`, plus operation type, expected stock revision and bounded change list;
- rejects missing tokens, malformed revisions/change lists, insecure endpoints, transport failures, non-success responses and mismatched operation IDs;
- returns the exact acknowledgement shape expected by `commitOwnerOperation`, without writing local state.

This is a transport adapter only. It is not imported by `measurement-app.js`, no manager buttons call it yet, and no worker endpoint is deployed. The manager UI must still create immutable deltas from drafts and apply the returned authoritative wrappers only after acknowledgement. The gateway's operation-specific validation and catalog/read endpoints remain incomplete.



## Legacy invoice-counter migration planner (not yet a migration endpoint)

A pure planner now derives the next invoice number from a complete decoded \`sal\` snapshot. It skips only the four known customer-ledger event types (account, opening balance, payment, account deletion), requires every remaining record to have a non-empty invoice-lines array and a strictly numeric safe-integer invoice number, and fails closed on unknown record shapes or malformed numbers. It also rejects scans above 5,000 records rather than silently deriving a counter from a partial list. Voided invoices remain included so their numbers are never reused.

This planner is unit-tested but deliberately is not yet connected to a mutating Worker route. Before a one-time migration can safely write the counter, the application must first stop/reconcile legacy direct writes and route manager invoice creation through the same transaction protocol. Otherwise an old pending local invoice could be uploaded after the counter snapshot and collide with a newly allocated number. The eventual migration must be owner-only, transactional, idempotent, verify settings update preconditions, and leave the gateway disabled until stock snapshot/revision initialization is separately verified.

## Owner manager-state bootstrap (development only)

The Worker now exposes `GET /api/manager/state`. It authenticates the Firebase ID token, derives the actor UID from the verified identity, and reads only `users/{OWNER_UID}/employeeGateway/settings` on the server. The transaction layer requires `actorUid === ownerUid` and returns an allowlisted snapshot: `enabled`, `onlineOnly`, `stockRevision`, and `nextInvoiceNumber`. It does not expose lease timestamps, pending-write claims, private settings, or membership data.

The browser transport `createManagerStateFetcher` calls this route with a bearer ID token and validates the response shape. It is intentionally a read-only bootstrap adapter; it does not mark the owner online, establish a lease, change local state, or authorize employee sales.

Unit coverage includes owner-only access, missing settings/revision, route method restrictions, transport errors, malformed responses, and allowlisted response projection. These tests use fake database/auth adapters. Real Firestore and deployed Worker integration remain untested.

The application still does not import this transport or use its revision/counter in its manager UI. Do not enable Employee V1 or route production writes through the gateway until the manager draft/commit/apply flow and trusted sync lease are complete.


## Security correction: employee sync lease is server-only

The earlier employee catalog/sale gate read `ownerDeviceOnline`, `lastSuccessfulSyncAt`, and `pendingWrites` from `users/{owner}/employeeGateway/settings`. That document is writable by the owner client under the current owner-scoped Firestore rules, so those fields cannot be treated as trusted proof of a successful manager sync.

The employee catalog and sale transaction now read a separate document at `employeeGatewayLeases/{ownerUid}`. This path is outside the owner-writable `users/{uid}` tree and is intended to be written only by the Worker service account (default-deny Firestore rules). The lease must identify the same owner, be enabled and online, have zero pending writes, be fresh, and carry the same stock revision as the settings document. Missing or mismatched lease data fails closed.

No lease publisher/renewal endpoint exists yet, and no document was created in production. Therefore employee catalog/sale access remains unavailable until a trusted publisher is implemented and tested. Do not widen Firestore client rules to allow writes to `employeeGatewayLeases`.


## Snapshot bound and lease rejection tests — 2026-12-24

The first manager transaction snapshot now has a strict temporary bound of 500 documents per collection for `stk`, `mov`, and `sal`. The Firestore REST query requests 501 rows so the extra row acts as an overflow sentinel. If any collection returns more than 500 rows, or an invalid list result, the operation fails with `manager_snapshot_too_large` before any writes. A 501-stock-record regression test verifies that no writes occur.

This is a fail-closed safety bound, not pagination and not a complete reconciliation design. Workspaces exceeding 500 documents in any one of these collections cannot use this manager transaction path until bounded pagination/reconciliation is implemented and tested. Do not describe this guard as proving that a full snapshot was read for larger collections.

The employee saved-price-edit tests now also cover:
- lease stock-revision mismatch;
- a lease belonging to another owner;
- expired and future-dated lease timestamps;
- nonzero pending writes;
- malformed string-encoded stock revision.

Each rejected lease case verifies that no invoice/settings/operation writes occur. These are unit tests with fake Firestore adapters; they do not prove a real publisher exists. The trusted lease publisher, manager write-path integration, and staging Firestore verification remain blocking items.
