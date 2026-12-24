# Auth-first runtime controller

Status: tested prototype only; not connected to the application entry point.

## Existing runtime finding

The current HTML loads the accounting app before Firebase sync. The current sync script independently initializes Firebase Auth, and on any signed-in user it immediately subscribes to legacy `users/{uid}` collections. It does not check verified email, store membership, active status, or role first. The accounting module also reads legacy localStorage and IndexedDB during startup.

This means simply loading the controller alongside the existing scripts would not protect anything. It must eventually replace the current boot sequence, not merely sit beside it.

## Prototype behavior

`js/employee-runtime-controller.js` accepts injected adapters for:
- resolving a trusted store ID for the authenticated user;
- reading that user's membership;
- starting the accounting runtime only after membership verification;
- stopping an already-started runtime when identity changes or signs out.

It fails closed for unverified email, missing store ID, inactive/missing membership, resolver errors, and stale asynchronous auth results. Every auth-state change stops the prior runtime before attempting to authorize the next identity.

## Mandatory integration architecture

1. A single Firebase bootstrap owns the Firebase App, Auth and Firestore instances. The current duplicate/independent initialization must be removed or shared deliberately.
2. Firebase Auth state is observed before the accounting app script is loaded.
3. For an employee, resolve store ID from the accepted invitation context, then verify the matching active membership and verified email.
4. For the manager, use a separately provisioned manager membership; never let a client self-create its manager membership.
5. Only after authorization, dynamically load the app shell and a role-aware sync adapter. The current legacy sync script must not run for employee sessions.
6. Keep employee and manager local storage namespaces separate. Employee session must never read old unscoped keys.
7. Firestore persistent cache must be considered separately: it is initialized before auth in current code and can retain data across accounts. Do not share a persistent cache between manager and employee identities. Prefer an identity-scoped Firestore persistence instance or disable persistent cache for employee sessions until safely supported.
8. The new sync adapter must allowlist operational collections and project public data; private finance listeners and purchase records are manager-only.
9. On sign-out, account switch, membership revocation, or stale auth result: unsubscribe listeners, stop rendering protected screens, clear in-memory records, and do not delete persisted records.
10. Preserve the existing legacy manager experience behind an explicit, verified owner-only compatibility path until a dry-run migration is approved.

## Explicit non-changes

- `index.html`, `js/firebase-sync.js`, and `js/measurement-app.js` are unchanged.
- Production Firestore rules, live data, and deployment are unchanged.
- This prototype is not a security boundary until the existing boot path is replaced and end-to-end tested.
