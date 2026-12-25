# KHUSHFA employee runtime integration boundary

Status: development design only. This document does not authorize changes to `main`, production HTML, Firestore rules, or existing store data.

## Verified current boundary

- `firebase-sync.js` is a self-starting IIFE. It imports Firebase 10.12.2 modules directly, calls `initializeApp(CFG)`, obtains Auth and Firestore itself, and subscribes to `users/{uid}` collections.
- `firebase-singleton-bridge.js` is the tested injected-SDK boundary. It reuses the default app only when its project matches, then supplies one Auth/Firestore pair.
- `employee-browser-runtime.js` receives the singleton and passes its `db`, `auth`, and Firestore SDK to the role-aware store runtime.
- `auth-first-script-loader.js` loads the accounting modules only after a verified user and active membership are authorized. Its manifest intentionally excludes `firebase-sync.js`.
- The current production `index.html` still loads accounting scripts before `firebase-sync.js`. It is not auth-first and must not be treated as employee-ready.

## Required integration sequence

1. Introduce a dedicated auth-first page bootstrap that loads only the small authentication shell and the browser bundle.
2. Dynamically import the Firebase App, Auth, and Firestore SDK modules once; pass those exact module objects to the singleton bridge.
3. Resolve the authenticated user and live store membership before loading any accounting/business scripts.
4. Prepare account-scoped local storage, then load the existing accounting modules in the tested manifest order.
5. Start only the role-aware store sync adapter. Never load the legacy `firebase-sync.js` in this path.
6. For managers, preserve the current private-data workflow until an explicit, tested migration is approved. For employees, publish/read only the sanitized employee-view collections and enforce access in Firestore rules.
7. Add employee write operations only after a separate least-privilege write design and rules-emulator tests exist. Employee reads are not permission to write.
8. Test sign-out, account switching, stale auth callbacks, reloads, offline startup, and browser persistence before considering production integration.

## Explicit non-goals at this stage

- No changes to `index.html` or `main`.
- No deployment or Firestore production-rules changes.
- No migration, deletion, or rewriting of `users/{managerUid}` data.
- No enabling employee sales yet: the current employee-view pipeline is read-only.
- No claim that the current live application supports employee login.

## Release gate

Production integration remains blocked until the auth-first shell, singleton lifecycle, manager compatibility, employee view projection, employee mutation permissions, and end-to-end tests pass together. A successful prototype CI run alone is not a production release.
