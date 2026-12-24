# Legacy runtime read/write trace

Status: static audit of `main` only. No runtime edits, Firebase requests, data writes, or production rule changes.

## Verified from `js/firebase-sync.js`

### Startup and identity
- The file is a self-executing IIFE and starts when loaded.
- It dynamically imports Firebase App, Auth, and Firestore modules, then calls `initializeApp(CFG)`, `getAuth(app)`, and `initializeFirestore(...)` (falling back to `getFirestore`).
- It registers `onAuthStateChanged` after Firebase initialization.
- The auth callback starts/stops the 12 collection listeners based on whether a user is signed in.
- This confirms the current runtime is not auth-first: Firebase initialization and the sync module itself start before membership verification. There is no store membership lookup or role gate in this file.

### Source of local data
- Push reads the complete application snapshot through `window.KAPP.snap()`.
- Pull applies accepted remote changes through `window.KAPP.applyRemote(changes)`.
- Local sync metadata is stored in localStorage key `khushfa-sync-meta`.
- Conflict copies are stored in localStorage key `khushfa-sync-conflicts`.
- These keys are identity-scoped only by a single `meta.uid` field. On UID change, the sync metadata map is reset; the application data itself is not cleared by this file.
- Job photo arrays are removed from sync payloads by `strip()`; the UI also states photos are not uploaded by this sync mechanism.

### Firestore path and listeners
The current runtime listens to all twelve collections at:
`users/{currentAuthUid}/{collection}`

Exact collection list:
`jobs, fabs, cats, whs, whf, inv, invg, stk, stkg, mov, sal, pur`.

Each listener reads document data shaped as `{u, del, d}`, where `d` is a JSON-serialized record. Accepted changes are passed to `KAPP.applyRemote`.

### Firestore writes
Push serializes each record from `KAPP.snap()` and writes it through a transaction to:
`users/{currentAuthUid}/{collection}/{recordId}`.

It also writes tombstones for records removed locally. Print requests use `users/{uid}/jobs/{generatedId}`. Deletes for print jobs target the same path.

### Consequences for the employee/store design
1. The deployed data model is still per-user, not shared-store. An employee UID will address a different `users/{uid}` namespace from the manager UID under the current rules.
2. The current sync sends raw serialized records for all collections, including `sal` and `pur`; it does not apply the prototype employee-safe projection or manager-only finance companion.
3. Merely changing collection paths or showing/hiding UI controls would be unsafe. The runtime needs an auth-first, membership-verified service contract, separate operational and private finance projections, and matching Firestore rules.
4. The current local sync metadata and conflict cache are not proven safe for switching between manager and employee identities on the same device. Do not clear or rewrite them as part of this audit.
5. The existing job print request protocol is coupled to the `jobs` listener and needs an explicit store-scoped replacement or compatibility plan.

## Still unverified
- Complete read/write call sites inside `measurement-app.js` and any other scripts that mutate the twelve KAPP collections.
- Exact schemas and cross-collection foreign-key semantics for `fabs, whf, inv, invg, stkg`.
- Whether any additional local storage keys hold private financial values or image references.
- Actual production Firestore data shape and counts.
- End-to-end employee/manager cache isolation.

## Next safe engineering step
Perform a static call-site inventory of the app scripts and map every writer to each collection. Then build an injected, in-memory sync adapter prototype and emulator tests. Do not connect it to `index.html`, production Firebase, or existing user data until those checks pass and a separate explicit approval is obtained.
