# Employee invitation protocol prototype

Status: pure protocol helpers and unit tests only. Not connected to Firebase Auth, Firestore, or the app UI.

## Manager creates an invitation
- Only an active manager may request invitation creation.
- Normalize and validate the invited email.
- Generate a unique, unpredictable invitation document ID using the Firebase client SDK's auto-ID or a cryptographically secure UUID.
- Store under `stores/{storeId}/invites/{inviteId}` with role `employee`, status `pending`, creator UID, created timestamp, and expiry no more than 30 days away.
- The manager shares a link containing storeId and inviteId manually. Neither value is a credential.

## Employee accepts
1. Employee signs in to their own Firebase Auth account.
2. Require `user.emailVerified === true`; otherwise show the verification step and do not accept.
3. Read the invitation document. Do not trust email, role, status, or expiry from URL parameters.
4. Call `prepareAcceptance` from `js/employee-invitations.js` using the server-read invitation fields and the authenticated user.
5. In ONE Firestore transaction or atomic write batch, update the invitation to accepted and create `members/{uid}` using the returned fields.
6. Firestore rules independently verify the verified token email, pending/unexpired invitation, matching acceptedBy UID, and paired membership write via getAfter/existsAfter.
7. On any failure, do not create a membership and do not enable the application or sync.

## Important implementation constraints
- The helper returns a write plan; it does not commit writes.
- Convert millisecond timestamps to Firestore Timestamp values in the eventual adapter.
- Firestore rules require exact equality between invitation email and Auth token email. Confirm Firebase Auth's canonical email representation in Emulator tests before release.
- Invitation IDs must be unique and single-use; a previously accepted/revoked invite must fail.
- Revoke is manager-only. Member deactivation is manager-only. Employees cannot invite, revoke, or alter roles.
- The storeId is an identifier only. Membership and rules are the authorization source.
- No email delivery service, Cloud Function, Blaze dependency, runtime integration, data migration, or production rules deployment is included.

## Required tests before integration
- Firebase Emulator rules tests for paired atomic acceptance, one-sided writes, wrong UID/email, unverified token, expired/revoked/replayed invite, duplicate member, employee attempting manager actions, inactive manager, and simultaneous acceptance.
- Auth tests for sign-up, existing account sign-in, email verification, and switching accounts on one device.
- Integration test proving no legacy sync listeners/writes start before authorization.
