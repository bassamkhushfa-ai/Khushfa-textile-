# Firebase singleton bridge prototype

## Purpose
Provide one initialization owner for Firebase App, Auth and Firestore before the employee membership gate runs. This prototype is not imported by `index.html` and does not change the live app.

## Contract
- SDK modules are injected by the future auth-first shell.
- Concurrent callers share one initialization promise.
- Reuse the default app only when it belongs to project `khushfa-textile`; reject ambiguous named apps or a different project.
- Obtain Auth from that same app.
- Initialize Firestore with the existing persistent multi-tab cache strategy where possible; otherwise reuse `getFirestore(app)`.
- Never clear, rename, or migrate IndexedDB/localStorage as part of initialization.
- A failed partial initialization is sticky for the page; reload is required rather than retrying initialization in-place.
- Return the app, Auth, Firestore, and SDK modules so the membership gate and later sync adapter can share the exact same instances.

## Still blocked
The current `js/firebase-sync.js` remains a self-starting IIFE that independently imports Firebase, calls `initializeApp`, and starts its own Auth observer. It must be refactored to accept the bridge's injected services before this prototype can be integrated. The membership lookup, store-scoped data paths, employee financial projection, and rules also remain separate integration work.

## Safety
No production files, Firebase settings, Firestore rules, legacy data, localStorage, or IndexedDB were modified. No PR, merge, or deployment was performed.
