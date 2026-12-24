# Photo and Firestore offline-cache isolation

Status: prototype/design only on `feature/employee-invitations-phase2`. No production code, existing photo database, Firestore data, or deployment is changed.

## Existing photo store

`js/photo-store.js` currently opens the shared IndexedDB database `khushfa-measure`, version 1, object store `photos`. It has no account, store, or role boundary. A manager and employee on the same browser could therefore read the same photo keys if both use the current module.

## Safe direction for new sessions

- New identity-scoped photo databases use `khushfa-measure-v2-{storeId}-{role}-{uid}`.
- The prototype `js/employee-photo-isolation.js` computes this name and opens only that database.
- Manager and employee, and two different employees, receive separate databases.
- The prototype never opens, migrates, clears, renames, or deletes `khushfa-measure`.
- Do not load the current `photo-store.js` for employee sessions until its callers are migrated to an injected scoped adapter.
- Legacy manager photo migration must be a separate, verified copy process after confirming the legacy owner. Keep the original database intact and compare photo keys/counts before switching.

## Firestore cache finding

The current runtime initializes Firestore with `persistentLocalCache({tabManager: persistentMultipleTabManager()})` before auth is resolved. Firebase's web SDK documents both memory and persistent local caches; persistent cache survives sessions, and Firebase specifically recommends not enabling persistence for sensitive information when cross-session disclosure is a concern. The documented `clearIndexedDbPersistence()` is intended mainly for tests and does not securely overwrite cached data.

Therefore:
- Never use the current persistent cache for employee sessions.
- The employee Firestore instance must be initialized only after auth and membership checks, with `memoryLocalCache()` (or the default memory cache), and no persistent cache.
- Keep the existing manager persistent cache untouched during this prototype. Do not clear it as a shortcut.
- The current shared app/bootstrap must be refactored before selecting cache mode. Do not attempt to initialize the same Firestore instance twice with different cache settings.
- Switching identities must stop listeners and discard in-memory Firestore/runtime objects before a new authorized session starts. The exact Firebase App/Firestore lifecycle must be integration-tested against SDK 10.12.2, including manager-to-employee and employee-to-manager switching, refresh, multiple tabs, and offline startup.

## Release blockers

1. Refactor boot so no measurement, accounting, photo, or sync module runs before auth and membership.
2. Provide explicit scoped adapters for localStorage, IndexedDB photos, and Firestore.
3. Ensure employee projections contain no purchase cost, profit, or private purchase records.
4. Test cache behavior on the same physical browser with multiple accounts. Verify employee cannot see manager records while online, offline, after refresh, or after account switching.
5. Keep all legacy stores untouched and verify the manager's current records and photos before any migration.
6. Only after tests and a dry-run reconciliation, request explicit approval before any production change.

## Important limitation

This is not an implemented security boundary. The helper is not loaded by `index.html` and does not replace `js/photo-store.js` or `js/firebase-sync.js`.
