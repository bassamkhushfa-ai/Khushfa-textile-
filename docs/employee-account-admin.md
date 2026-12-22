# Employee Account Administration — Prototype Status

## Current implementation

`js/employee-member-admin.js` is a dependency-injected Firebase adapter. It is not imported by the production application and does not add a visible screen.

The adapter supports:
- Listing employee membership records in one workspace, after verifying the signed-in user is an active owner.
- Creating an employee with a separate Firebase Auth app instance, so creating the account does not sign the owner out of the existing app.
- Generating a random temporary password internally and sending a password-reset/setup email. The generated password is never returned to the caller.
- Creating an active `role: "employee"` membership with owner audit metadata.
- Enabling or disabling an employee membership without deleting the Authentication account.

## Important partial-failure behavior

If account creation succeeds but the membership write fails, the adapter attempts to delete the newly created Auth account. If the password-reset email cannot be sent after membership creation, the adapter returns `created-reset-email-failed`; the owner must be shown a retry action before the employee can set a password.

Disabling a membership blocks workspace access through Firestore Rules. It does not delete the Firebase Authentication user, revoke already-issued ID tokens immediately, or erase the employee's audit history. Rules check the active membership on protected workspace operations.

## Required before connecting to the app

1. Add an owner-only user-management screen and wire it to this adapter.
2. Provide an explicit retry flow for `created-reset-email-failed`.
3. Test account creation against Firebase Auth using a non-production test project, including duplicate email, network failure, membership-write failure, and reset-email failure.
4. Verify the owner remains signed in after creating an employee.
5. Verify disabled employees cannot read or write workspace data, and cannot access private finance or legacy owner data.
6. Review Firestore Rules and Emulator tests before any production deployment.
7. Do not create the first owner membership, deploy Rules, migrate legacy data, or connect this adapter to the published app until the owner explicitly approves the setup and a verified backup exists.

## Plan constraints

This design does not require Cloud Functions or a Firebase Blaze upgrade. It must not request or store an employee's Gmail password or verification code. The employee uses their own email address and sets an application sign-in password through Firebase's password-reset email.
