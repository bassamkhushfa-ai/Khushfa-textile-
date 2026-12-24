# Auth-first script loading audit

## Observed production boot order (read-only audit)
The current `index.html` loads application code directly before any Firebase Auth resolution:
1. `js/photo-store.js`
2. `js/measurement-utils.js`
3. `js/customer-accounts.js`
4. `js/inventory-core.js`
5. `js/sales-core.js`
6. `js/currency-settings.js`
7. `js/customer-accounts-ui.js`
8. `js/measurement-app.js?v=106`
9. `js/firebase-sync.js`

The measurement app therefore executes before the Firebase sync script and before an authenticated membership is established. This is a hard blocker for safe employee rollout.

## Prototype added
`js/auth-first-script-loader.js` holds an explicit runtime manifest and exposes a loader that:
- refuses to load without a session descriptor containing uid, storeId, and manager/employee role;
- loads the runtime scripts sequentially, awaiting each load;
- passes a frozen session descriptor to the injected loader adapter;
- supports explicit reset after the caller has stopped runtime listeners.

This is a testable prototype only. It is not referenced by `index.html`, does not itself authenticate users, and does not prove that the loaded scripts use the session descriptor for storage or Firestore paths.

## Required integration work
Before connecting it to the app:
- create a minimal bootstrap shell that initializes Firebase App/Auth once;
- wait for Auth resolution, verified email, and active store membership;
- resolve manager's legacy owner UID and provision the manager membership out-of-band;
- initialize role-scoped local storage, IndexedDB photo storage, and Firestore cache strategy before runtime load;
- refactor direct localStorage/IndexedDB access and the current full-record sync so employees cannot read finance fields or another user's cache;
- make signout/revocation stop listeners and prevent stale async loads;
- migrate existing data with backup, stable IDs, resumable/idempotent batches, and counts/totals reconciliation.

## Safety boundary
No production file, Firebase production rules, existing user data, or deployment configuration was changed by this audit. Do not merge or deploy this prototype as an employee feature.
