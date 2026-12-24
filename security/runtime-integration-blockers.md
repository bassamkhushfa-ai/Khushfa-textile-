# Runtime integration blockers — employee access

This is a read-only implementation audit plus design constraints. It does not change production runtime.

## Verified current behavior

### HTML boot order
`index.html` loads `photo-store.js`, measurement utilities, customer accounts, inventory core, sales core, currency settings, customer account UI, then `measurement-app.js`, and only after that `firebase-sync.js`. The app runtime therefore starts before authentication and membership checks.

### Photo storage
`js/photo-store.js` opens the fixed IndexedDB database `khushfa-measure` and object store `photos`. It exposes read, write, delete, and clear operations without a session scope. The existing database must remain untouched during migration. The identity-scoped photo database prototype is separate and is not wired into the old photo API.

### Firebase sync
`js/firebase-sync.js` is an immediately executing IIFE. It:
- reads and writes `khushfa-sync-meta` and `khushfa-sync-conflicts` in localStorage during script evaluation;
- dynamically imports Firebase App/Auth/Firestore after its own script has already executed;
- initializes Firestore with persistent multi-tab local cache where available;
- subscribes to `users/{uid}/{collection}` for the currently authenticated UID;
- listens to the legacy operational collections (jobs, fabs, cats, whs, whf, inv, invg, stk, stkg, mov, sal, pur);
- signs in and out through its own UI and Auth observer.

The employee's distinct Firebase UID would point to a different legacy `users/{uid}` tree. It will not automatically share the manager's data. Reusing the current full-record synchronization for a shared store would also expose legacy mixed financial fields unless the projection split is integrated end-to-end.

## Non-negotiable integration sequence

1. Replace direct script tags with a minimal shell only; do not load business runtime first.
2. Initialize Firebase App/Auth once in the shell and wait for Auth state resolution.
3. Require verified email and resolve an active membership from a trusted store membership document.
4. Build immutable `{uid, storeId, role}` session scope.
5. Before runtime import, initialize role-scoped local storage, scoped IndexedDB, and an explicitly selected Firestore cache strategy. Do not clear, rename, or reuse legacy storage as part of this step.
6. Load the app runtime sequentially only after steps 1–5 succeed.
7. Replace firebase-sync's own initialization/auth UI with an injected authenticated adapter. It must use store-scoped paths, not `users/{uid}`, and must stop all listeners on signout, account change, or membership revocation.
8. Enforce financial separation in Firestore rules and in data projection before any employee snapshot is delivered. Hiding fields in the UI is insufficient.
9. Preserve the manager's existing legacy data through an idempotent, resumable migration. Back up first and compare IDs, record counts, stock quantities, customer balances, and invoice totals before/after. Do not delete the old source during verification.

## Explicitly out of scope until separate approval

- Editing `index.html`, `firebase-sync.js`, `measurement-app.js`, or `photo-store.js`.
- Changing production Firestore rules or Firebase configuration.
- Clearing browser storage, deleting IndexedDB databases, or modifying existing records.
- Opening a PR, merging, or deploying.

## Prototype status
The auth-first bootstrap and gated script-loader modules are isolated prototypes with automated tests. They do not authenticate on their own, do not implement membership lookup, do not isolate Firebase's persistent cache, and are not connected to production runtime. Their successful tests validate their local contracts only.
