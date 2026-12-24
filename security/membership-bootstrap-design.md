# Trusted membership bootstrap design

Status: revised design only; no production code or Firebase configuration changed.

## Constraint
The current Firebase project is on the Spark plan. The employee flow should
not depend on deployed Cloud Functions or a paid Blaze upgrade. Automatic
email delivery is therefore not included in this phase.

## Store discovery without trusting the client
- The store ID is the existing manager Firebase Auth UID.
- The manager already knows this UID after signing in.
- An invitation link contains the store ID and invitation document ID.
- On another device, an employee may enter the store ID shared by the manager.
- The store ID is an identifier, not a password or authorization token.
- A client-supplied store ID never grants access by itself. Firestore rules
  must verify an active membership document for the authenticated UID on
  every protected operation.

This avoids querying all stores or relying on a client-writable membership
index. If a user supplies another store ID, the rules deny access unless that
user has an active membership in that store.

## Manager bootstrap
The first manager membership is provisioned manually in Firebase Console
using the authenticated manager's exact UID, after confirming the UID in
Firebase Authentication. Console administrative access bypasses client
Firestore rules. The manager membership document is:
`stores/{managerUid}/members/{managerUid}`
with the exact UID, email, role `manager`, and active flag. No client-side
self-promotion is permitted.

## Employee invitation
1. The manager creates an email-bound, single-use invitation in
   `stores/{storeId}/invites/{inviteId}`.
2. The app creates a shareable link containing storeId and inviteId. The
   manager sends it manually by email or another channel; no email service
   or automatic mail sending is assumed.
3. The employee opens the link, creates/signs into their own Firebase Auth
   account using the invited email, and verifies that email.
4. The employee accepts the invitation. Firestore rules require the signed-in
   verified email to match the pending invitation exactly.
5. The invitation status update and employee membership creation must occur
   atomically. Rules use `getAfter/existsAfter` to validate the paired writes.
6. On later devices, the employee can enter the store ID again. It is not
   treated as secret; the active membership document remains the authority.

The manager never creates or sees the employee's password.

## Security requirements before implementation
- Normalize email consistently and require `email_verified == true` on
  invitation acceptance and membership creation.
- Require an unexpired invitation with a unique, single-use ID; store and
  validate expiry timestamps in rules.
- Enforce manager role and active status for invitation creation, revocation,
  and member deactivation.
- Keep role changes and manager bootstrap out of ordinary client writes.
- Prevent a manager from disabling their own last active manager membership.
- Make the paired invitation/member acceptance atomic and reject replay.
- Add Firestore Emulator tests for unauthenticated callers, forged store IDs,
  inactive members, wrong/unverified email, expired/replayed invitations,
  employee manager actions, and concurrent acceptance.
- Preserve the legacy `users/{uid}/...` rules during rollout. Do not enable
  shared-store data reads until financial fields are separated and session
  isolation is implemented.
- Deploy only after backup/export, staging validation, and explicit approval.

## Current safety boundary
This document is a proposal only. The existing `users/{uid}/...` rules,
Firestore production configuration, Hosting workflow, runtime sync code,
and production data remain unchanged.
