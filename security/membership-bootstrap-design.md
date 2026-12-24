# Trusted membership bootstrap design

Status: design only; no production code or Firebase configuration changed.

## Problem
The client cannot safely discover a store by querying every
`stores/{storeId}/members` collection. Firestore rules evaluate access to a
known document path; a client-supplied store ID is not proof of membership.
The current legacy rule permits a user to read and write only their own
`users/{uid}/...` subtree, so adding a client-writable membership pointer
there would let a user forge their own store selection.

## Decision
Use a trusted callable backend as the only membership bootstrap authority.

1. The authenticated client calls `resolveMyStoreMembership` with no
   store ID and no role supplied by the client.
2. The backend verifies the Firebase Auth ID token and reads the trusted
   membership index for that UID using Admin SDK.
3. It returns only `storeId`, `role`, and `active` for the caller.
   It returns no financial records and does not trust a client-supplied UID.
4. The client then reads the exact membership document and verifies its
   UID, email, role, and active status before opening any store listeners.
5. Every later Firestore request is independently authorized by rules using
   the membership document. A cached bootstrap response is never authority.
6. If the function is unavailable, the user has no membership, or the
   membership is inactive, the client hard-stops shared-store sync. It must
   not fall back to writing legacy local state under another UID.

## Trusted data layout
- Canonical membership: `stores/{storeId}/members/{uid}`.
- Trusted lookup index: `userStoreMemberships/{uid}`, written only by
  Admin SDK. Its value is a bounded list of store IDs, not roles or financial
  data. If multiple stores are supported later, return an explicit chooser
  list containing only memberships already validated by the backend.
- Invitation acceptance and manager bootstrap update the canonical document
  and lookup index atomically from trusted server code.

## Manager bootstrap
The first manager membership is provisioned by a one-time Admin SDK
administrative operation after an operator confirms the actual Firebase Auth
UID for the existing manager account. It is not created by client rules and
does not infer UID from email.

## Employee invitation
The manager creates an email-bound, expiring, single-use invitation. The
employee signs in with the invited email, accepts it through trusted backend
code, and the backend atomically marks the invitation accepted, creates the
employee membership, and updates the lookup index. The employee chooses
their own password through Firebase Authentication; the manager never sees it.

## Security requirements before implementation
- Verify ID token, email verification, invitation expiry, single-use status,
  and exact normalized email on the server.
- Enforce manager role and active status server-side for invitation creation,
  revocation, and member deactivation.
- Use Firestore transactions for invitation/member/index changes.
- Prevent a manager from disabling their own last active manager membership.
- Keep role changes and membership writes out of ordinary client SDK paths.
- Rate-limit invitation creation/acceptance and avoid exposing whether
  arbitrary emails have Firebase accounts.
- Add emulator tests for unauthenticated callers, forged UID/store ID,
  inactive members, wrong email, expired/replayed invitations, employee
  manager actions, and concurrent acceptance.
- Deploy callable functions and rules only after a backup/export, staging
  validation, and explicit approval.

## Current safety boundary
This document is a proposal only. The existing `users/{uid}/...` rules,
Firestore production configuration, Hosting workflow, runtime sync code,
and production data remain unchanged.
