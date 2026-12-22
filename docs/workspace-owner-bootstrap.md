# Workspace Owner Bootstrap — Manual Gate

## Purpose
This is a one-time setup procedure for the first owner membership. It is not executed by the application and must not be run against production until the owner has reviewed the migration and backup plan.

## Why this is manual
Firestore Rules intentionally do not allow an unauthenticated or ordinary signed-in client to create an owner membership. If a client could assign itself `role: "owner"`, the workspace authorization model would be meaningless. Firebase Spark does not require Cloud Functions for this manual bootstrap.

## Required one-time procedure (when explicitly approved)
1. Sign in to the existing Khushfa owner Firebase account and record the authenticated UID from Firebase Authentication. Never share the password or verification code.
2. Create a cryptographically random workspace ID (not the employee UID and not an email address).
3. In Firebase Console → Firestore Database, create the workspace membership document:
   - Collection: `workspaces`
   - Document ID: the random workspace ID
   - Subcollection: `members`
   - Document ID: the owner's authenticated UID
   - Fields: `role: "owner"`, `active: true`, `createdAt: timestamp`
4. Only after the owner membership exists can the owner client read/write owner-authorized workspace documents under the deployed Rules.
5. The workspace must initially be empty. Do not copy any documents from `users/{uid}` automatically.
6. Verify owner access and employee-denial tests in the Emulator before any production Rules deployment.

## Employee lifecycle
The owner creates `workspaces/{workspaceId}/members/{employeeUid}` with `role: "employee"`, `active: true`, and audit metadata. To disable an employee, the owner changes only `active` to `false`. Re-enabling changes it back to `true`. Employees cannot create, update, or delete membership records.

## Safety restrictions
- Do not create the owner membership yet.
- Do not deploy `firestore.rules` yet.
- Do not create employee accounts or request employee email addresses until the in-app user-management flow is ready.
- Do not alter the existing `users/{uid}` namespace or local browser storage.
- Do not migrate customer credit, sale, purchase, or stock data until a reviewed idempotent migration and a verified backup exist.
- No Cloud Functions or Blaze upgrade is assumed.
