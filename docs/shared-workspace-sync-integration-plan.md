# Shared Workspace Sign-in and Sync Integration Plan

## Current production behavior (do not change yet)

`js/firebase-sync.js` authenticates with Firebase Email/Password and then sets the active data namespace to `users/{authenticatedUid}/{collection}/{recordId}`. It listens to and writes complete serialized application records in that per-user namespace.

This means a newly created employee can authenticate successfully but will see an empty, separate account namespace. It does not give the employee the owner's stock or sales. Pointing this existing sync engine at another UID is not shared access.

## Required target behavior

The owner and employees must authenticate with their own Firebase accounts, while all authorized users access one workspace ID. Authorization must be based on the active membership document:

- `workspaces/{workspaceId}/members/{uid}`
- `role` is either `owner` or `employee`
- `active` must be true

The workspace ID must come from a trusted owner bootstrap/configuration, not from an arbitrary client-supplied employee value. Firestore Rules remain the enforcement boundary.

## Why the current sync engine cannot be reused as-is

The current sync engine assumes every collection is a complete serialized record and that every signed-in user can read/write their own full record namespace. The shared workspace design deliberately separates employee-safe inventory projections, append-only stock events, sale headers/lines, purchase intake, and owner-only finance. It also requires atomic multi-document transactions.

Reusing the old generic `push()` / `listen()` loops against workspace paths would:
- expose owner-only cost, profit, and customer-credit fields if full records were serialized;
- allow employee writes that bypass atomic stock and invoice operations;
- cause a separate employee namespace instead of a shared store if it remains under `users/{uid}`;
- risk overwriting or reconciling existing owner data incorrectly.

## Safe integration sequence

1. **Keep the legacy adapter untouched.** Existing owner sessions continue to use `users/{uid}` until a reviewed migration is approved.
2. **Add an explicit session resolver.** After Firebase Auth sign-in, resolve membership using an owner-configured workspace ID. Fail closed if there is no membership, membership is inactive, or role is unknown.
3. **Select an adapter by verified role.** Owner and employee workspace adapters must be separate from the legacy adapter. Never infer role from UI state or email address.
4. **Employee data path.** Employee reads only allowlisted item/roll projections. Incoming stock is written through the atomic stock operation. Sale and purchase workflows are exposed only after their matching Rules and emulator tests pass.
5. **Owner data path.** Owner-only finance, cost, profit, customer credit, and legacy records remain private. Owner data migration is a separate, idempotent, backed-up task.
6. **Prevent cross-account local leakage.** Clear in-memory employee/owner projections and subscriptions on sign-out or account switch. Do not clear or overwrite existing local legacy records as part of this change.
7. **Feature-gate integration.** Enable the workspace adapter only in a dedicated development build after the workspace ID and owner membership are provisioned in a non-production Firebase project.
8. **Verify before release.** Test owner and two employees on separate devices, same workspace inventory visibility, employee isolation from private data, disabled membership, reconnect/retry behavior, and no writes to the wrong namespace.

## Current blockers

- The workspace ID and first owner membership have not been provisioned.
- The owner bootstrap is documented but intentionally not executed.
- Employee account administration is a standalone adapter prototype, not an in-app screen.
- The workspace repository and atomic operations are prototypes, not connected to the current app.
- Employee sale writes remain denied by Firestore Rules.
- Purchase intake does not yet atomically update inventory.
- Emulator CI has not yet completed successfully for the latest branch head.

## Explicit non-actions

Do not deploy the development Rules, create the first owner membership, migrate legacy records, switch the published app to workspace paths, or modify Firebase production without a verified backup and explicit owner approval. Do not request employee email addresses until the in-app user-management flow is ready. This plan assumes Firebase Spark and does not require Cloud Functions or a Blaze upgrade.
