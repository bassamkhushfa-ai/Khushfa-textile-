# Runtime authentication and invitation audit

Status: audit only. No runtime files, production configuration, Firestore rules, or user data were changed.

Branch: `feature/employee-invitations-phase2`

## Findings from current branch

### 1. The application shell is not authentication-gated
- `index.html` loads `measurement-app.js` before `firebase-sync.js`.
- The accounting UI and local data layer therefore start before Firebase authentication and before any membership decision.
- The current sync script is an optional cloud-sync feature, not an application login gate.

### 2. Current sync login modal has no visible login form in the inspected implementation
- `openModal()` builds modal content only when state is `loading` or `unavailable`.
- The normal Firebase initialization path changes state to `ready`.
- The inspected modal builder contains handlers for `ksGo`, `ksEmail`, and `ksPass`, but does not create those elements in the displayed markup.
- This must be reconciled before designing a reliable employee sign-in and invitation UI; do not assume the existing modal is a usable login screen.

### 3. Authentication immediately starts legacy per-user sync
- In `onAuthStateChanged`, any authenticated user sets `uid`, resets sync metadata if the UID changed, and calls `listen()`.
- `listen()` attaches listeners under `users/{uid}/{collection}`.
- Once all collection snapshots are server-confirmed, it calls migration helper (if present) and `push()`.
- There is no membership lookup, role check, verified-email gate, or store selection before listeners and writes start.

### 4. Local accounting data is not partitioned by Firebase UID
- The accounting app uses browser local storage / IndexedDB for its records.
- On UID change, the sync metadata object is reset, but the accounting records themselves are not cleared or partitioned by UID.
- Consequently, signing into a second Firebase account on the same browser/device can expose pre-existing local records to that account's sync path. A new employee session must never be allowed to run the current sync path before isolation and membership checks are implemented.
- Do not clear local storage or IndexedDB as a workaround; that risks destroying existing business records.

### 5. Legacy data path and shared-store path must remain separate during rollout
- Current sync reads/writes `users/{uid}/...`.
- The proposed shared store uses `stores/{storeId}/...`.
- Do not switch a user to shared-store sync until membership is verified, local data isolation is designed, and financial data is split into employee-safe and manager-only documents.
- Preserve the existing legacy path and production rules during staging.

## Required implementation order

1. Build a clear auth state machine: signed out, signing in, authenticated-but-unverified, membership pending, authorized manager/employee, and denied/error.
2. Keep the current accounting UI and sync listeners from starting writes or cloud listeners for an employee until membership verification succeeds.
3. Add invitation acceptance with verified email and atomic one-time invite consumption + membership creation.
4. Implement a data migration/compatibility adapter that never merges another UID's local data and never deletes legacy records.
5. Split public operational data from private finance documents, preserving historical per-line purchase cost.
6. Test Firestore rules with Emulator and test same-device account switching, offline startup, stale sessions, invitation replay, and employee deactivation.
7. Only then consider a production rollout, after backup and explicit user approval.

## Explicit non-changes
- No edits to `index.html`, `js/firebase-sync.js`, `js/measurement-app.js`, `firebase.json`, or production Firestore rules.
- No merge, deployment, or data migration.
