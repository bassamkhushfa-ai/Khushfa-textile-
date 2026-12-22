# Employee access architecture (design only)

## Status
This document records the safe implementation boundary for shared employee access.
It is not a deployed feature and does not change the live Firestore database.

## Existing application
- The current synchronization code stores each signed-in user's records under
  `users/{uid}/{collection}/{documentId}`.
- The synchronized collections include inventory, sales, purchases, and stock movements.
- Inventory and sales records contain purchase-cost/profit-related fields. Some sales
  records also contain customer/payment information.
- Therefore, granting an employee read access to the owner's existing `users/{ownerUid}`
  path would expose data that the UI cannot reliably hide.

## Required design
1. Keep the existing owner data and sync path intact as the legacy/private workspace.
2. Introduce a separate workspace identified by an immutable workspace ID.
3. Store membership separately at `workspaces/{workspaceId}/members/{uid}`, with
   explicit role and active status. Membership must be readable by the signed-in user
   only for their own UID; only the owner/manager may manage membership.
4. Never let employees read the owner's legacy `users/{ownerUid}` path.
5. Publish employee-safe projections in separate workspace collections. These
   projections must omit purchase costs, line cost fields, profit totals, customer
   account balances, and any other financial fields not authorized for employees.
6. Keep financial/private records in owner-only collections. Do not rely on hiding
   fields in the interface: Firestore Rules cannot redact individual fields from a
   document.
7. Validate role, active status, document shape, and allowed fields in Firestore
   Rules. Employees may create permitted operational records but must not update or
   delete saved invoices or manage membership/settings.
8. Add an auditable actor UID to every employee-created operation. A shared login is
   not acceptable because it cannot identify which person performed an operation.

## Account provisioning on Spark
Firebase Authentication email/password accounts can be created through the Firebase
Console. A trusted owner-only membership workflow can then activate the account.
Do not place Firebase Admin credentials in the browser and do not let an employee
self-assign a role. Disabling access must revoke the membership (and, where needed,
disable the Authentication user in the Firebase Console). A client-side disabled flag
alone is not sufficient unless Firestore Rules enforce it.

## Migration and rollout gates
- Take and verify a backup before any migration.
- Build a one-way, idempotent projection from owner data to employee-safe workspace
  documents; never move or delete the original records.
- Add emulator-based Firestore Rules tests for owner, active employee, disabled
  employee, and unauthenticated access.
- Test that employees cannot read costs, profit, customer balances, or the owner's
  private collections, and cannot edit/delete saved invoices.
- Test multi-device sync, conflict handling, offline behavior, and attribution.
- Only after these tests pass and the owner explicitly approves should any production
  rules or main-branch code be changed.

## Current status
No production rules, Firebase data, main-branch files, or deployed app files were
changed as part of this design step. The development branch contains this document
only; the application feature is not yet implemented.
