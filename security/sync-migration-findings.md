# KHUSHFA sync migration findings

Status: repository inspection only; no runtime changes.

## Existing synchronization contract

The current `js/firebase-sync.js`:
- Uses the authenticated UID as the root of all data: `users/{uid}/{collection}/{id}`.
- Serializes each complete application record into the Firestore `d` string field.
- Pushes and listens to the same full collection set for every signed-in account: `jobs`, `fabs`, `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, `stkg`, `mov`, `sal`, and `pur`.
- Has no store membership or role check before subscribing or pushing.
- Uses Firestore persistent local cache where supported.
- Calls `KAPP.snap()` and `KAPP.applyRemote()` with the full operational and financial records.

## Critical migration risks

1. **UID switch is not a tenant boundary in local application storage.** The sync metadata is reset when UID changes, but the application data collections are stored separately by the app. A new signed-in UID may therefore see the same local snapshot and attempt to upload it into that UID's private namespace. Do not treat signing in as an employee as safe until local data ownership and session isolation are redesigned.
2. **Whole-record JSON prevents field-level protection.** A Firestore document stores the full record in `d`; rules cannot hide `c` or `buy` inside that JSON string.
3. **All listeners are role-blind.** The current `listen()` attaches every collection for every authenticated user. A future employee client must not attach `pur` or private finance listeners.
4. **Persistent cache requires an explicit session strategy.** Manager finance data read on a shared device/browser may remain in Firestore's local cache. Role changes and sign-out must be tested with cache behavior, not assumed to clear data.
5. **Conflict metadata is also role-blind.** `meta` and conflict snapshots contain full records. Employee sessions must not receive manager-only finance values in local snapshots or conflict records.
6. **Print jobs are currently written to the user's private `jobs` collection.** A shared-store rollout must preserve the phone-to-laptop print workflow without giving employees access to manager-only records.

## Required design before changing firebase-sync.js

- Resolve Firebase Auth identity, then fetch the user's membership from a trusted store membership path before any store listeners or writes begin.
- Treat missing, inactive, or unknown membership as a hard stop; never fall back to the legacy full-data sync for an employee.
- Split sync schemas into explicit allowlisted operational and manager-only documents. Do not serialize arbitrary full application objects.
- Ensure the employee-side `KAPP.snap()`, local persistence, conflict store, print queue, and reports are built only from permitted projections.
- Keep manager-only finance in separate documents and separate listeners. Do not rely on nested fields or client-side hiding.
- Design Firestore persistence/cache behavior for role changes and shared devices. A safe initial employee mode may need memory-only Firestore cache; validate Firebase SDK support and offline requirements before deciding.
- Add a migration state machine that prevents normal push until source data has been backed up, projected, reconciled, and explicitly switched to the new store namespace.

## Current conclusion

The finance partition helper is only a pure transformation prototype. It is not connected to the app and is not sufficient by itself. The next code change should not be a quick listener-path replacement. First implement and test membership gating, per-role snapshots, explicit record projections, and a dry-run migration while leaving the production `users/{uid}` sync untouched.
