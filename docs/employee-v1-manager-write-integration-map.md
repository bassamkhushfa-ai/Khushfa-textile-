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
