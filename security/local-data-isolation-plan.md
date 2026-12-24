# Local data isolation before employee runtime integration

Status: prototype design and tests on `feature/employee-invitations-phase2` only. No production runtime, local data, Firestore data, or deployed configuration has been changed.

## Why this is a release blocker

The existing app loads `measurement-app.js` before `firebase-sync.js`. The accounting module immediately reads legacy localStorage keys such as `khushfa-sks-v1`, `khushfa-skm-v1`, `khushfa-skv-v1`, and `khushfa-skp-v1`. The same keys are used regardless of which Firebase account is signed in. Resetting the Firebase sync metadata on UID change does not isolate those accounting records.

Therefore an employee signing in on the manager's device could see locally cached manager records before Firestore rules are consulted. A safe rollout cannot be achieved by changing Firestore listeners alone.

## Isolation contract

1. Authentication and active membership verification must finish before the accounting app is initialized for a non-legacy session.
2. Every new local cache namespace is scoped by store ID, role, and UID. Manager and employee caches are separate even inside the same store.
3. Employee sessions never read legacy unscoped keys and never fall back to them when a scoped key is absent.
4. Legacy keys may be read only in a verified manager session whose UID exactly matches a separately confirmed legacy owner UID. Missing owner proof means deny migration; do not guess from local contents.
5. The first employee runtime should use an explicitly scoped operational projection only. It must not load manager finance into memory, localStorage, IndexedDB, conflict backups, or Firestore persistent cache.
6. No code path clears, overwrites, renames, or deletes legacy keys as part of employee sign-in or sign-out.
7. Switching UID, role, or store invalidates in-memory session state and listeners. It does not erase any persisted legacy data.
8. The manager migration is a copy-and-verify operation: retain source keys, record counts/IDs/totals, and compare before allowing the new namespace to become authoritative.

## Prototype delivered

- `js/employee-local-isolation.js` creates a scoped storage adapter and a strict legacy-owner check.
- `tests/employee-local-isolation.test.cjs` verifies that manager and employee namespaces differ, employee reads do not fall back to legacy keys, employee writes cannot overwrite manager cache keys, and legacy source data remains untouched.
- The helper is deliberately not loaded by `index.html` or `measurement-app.js`.

## Next runtime integration gates

Before touching production runtime files:
- Refactor boot order so auth/membership gate resolves before accounting data is loaded.
- Make the accounting module accept an explicit storage adapter instead of directly reading unscoped localStorage throughout the file.
- Enumerate and migrate all inventory, sales, customer ledger, job, and photo keys; do not migrate only sales.
- Ensure photo IndexedDB and Firestore offline caches are isolated or disabled for employee sessions.
- Replace full-record sync with employee-safe allowlisted projections and manager-only finance listeners.
- Test same-device manager-to-employee and employee-to-manager switching, offline startup, sign-out, revoked membership, and legacy restore.
- Keep production path and rules unchanged until a full dry-run reconciliation and explicit approval.
