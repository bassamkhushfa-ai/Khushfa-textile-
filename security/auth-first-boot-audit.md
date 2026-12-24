# Auth-first boot sequence audit

Status: audit only; no runtime files changed. Branch: `feature/employee-invitations-phase2`.

## Verified current load order

The current `index.html` loads these scripts in this order:

1. `js/photo-store.js`
2. `js/measurement-utils.js`
3. `js/customer-accounts.js`
4. `js/inventory-core.js`
5. `js/sales-core.js`
6. `js/currency-settings.js`
7. `js/customer-accounts-ui.js`
8. `js/measurement-app.js?v=106`
9. `js/firebase-sync.js`

This is unsafe for employee separation: `measurement-app.js` initializes before Firebase Auth state and membership are known. Its initialization reads unscoped legacy localStorage records, and it also creates/uses its local accounting state before the sync script starts.

## Verified photo storage

- `js/photo-store.js` opens the shared IndexedDB database `khushfa-measure`, object store `photos`.
- `measurement-app.js` captures the photo-store functions during its initial execution and calls them for read/write/delete.
- `js/employee-photo-isolation.js` and `tests/employee-photo-isolation.test.cjs` exist on this branch and test unique names for manager, employee, other employee, and other store scopes.
- The prototype is not imported by `photo-store.js` or `index.html`; therefore it does not yet isolate any live photo operation.
- There is a second IndexedDB database `khushfa-sofa` opened directly by `measurement-app.js`; it also needs an explicit data classification and ownership decision before employee runtime.

## Verified Firestore sync risks

- `js/firebase-sync.js` initializes Firestore with `persistentLocalCache` and a multi-tab manager.
- It listens to all legacy collections under `users/{uid}` and transfers full record payloads through `KAPP.snap()` / `KAPP.applyRemote()`.
- Auth state is observed only inside the sync script, after the accounting runtime has already loaded.
- UID changes reset sync metadata, but do not partition the app's localStorage or the shared photo database.
- Switching to a new employee UID currently means a separate `users/{uid}` path under the existing rules, not membership-based access to the manager's store.

## Required target boot sequence

1. Load a small bootstrap shell only. Do not load accounting modules, photo storage adapters, or sync listeners yet.
2. Initialize Firebase App and Auth exactly once.
3. Wait for Auth resolution. If signed out, show login and keep accounting modules unloaded.
4. For a signed-in user, require verified email and fetch/validate active store membership and role.
5. Build an immutable session descriptor `{uid, storeId, role}` from verified server data, not URL/localStorage values.
6. Select a role-specific local storage adapter, photo database, and Firestore cache strategy.
7. Only then dynamically load the appropriate accounting runtime and pass the session descriptor/adapters into it.
8. Start only allowlisted role-specific Firestore listeners after the runtime is ready.
9. On sign-out, account/store/role change, or membership revocation: invalidate the session generation, stop listeners, detach UI, discard in-memory state, and return to the bootstrap shell. Do not clear legacy keys.
10. Ensure employee startup never initializes manager finance projections, including while offline.

## Migration and compatibility blockers

- `measurement-app.js` contains many direct `localStorage` calls. A scoped helper alone is insufficient; every access must be routed through an injected adapter or a carefully audited compatibility facade.
- Existing manager data must be copied only after the actual legacy owner UID is confirmed. Keep old keys untouched and verify IDs/counts/totals before switching the manager runtime to a new namespace.
- The current persistent Firestore cache must not be shared across manager and employee sessions. Employee mode should use memory-only cache unless a tested, supported per-identity cache strategy is implemented.
- `khushfa-sofa` must be classified before enabling employees; do not assume it is harmless or shareable.
- Existing full-record sync cannot be reused for employees. Public operational records and manager-only finance must be split and validated before listeners or writes are enabled.

## Safe next implementation boundary

The next coding step should be a separate bootstrap entry point and contract tests that prove accounting scripts are not requested before auth + membership resolution. Do not yet rewrite the existing `index.html` script tags or alter production Firebase rules. First make the bootstrap independently testable, then test manager legacy migration in a copy-only dry run.

## Non-goals of this audit

- No production deployment.
- No changes to `main`, Firebase production rules, live Firestore data, localStorage, or IndexedDB.
- No claim that employee access is enabled.
