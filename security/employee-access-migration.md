# Employee access / Firestore migration notes

Status: draft only; not deployed.

## Compatibility
- The existing `users/{uid}/...` rule is preserved unchanged so the currently deployed app continues using its current per-user sync path.
- The candidate rules are stored separately and are not referenced by `firebase.json`; this branch cannot deploy them accidentally through the current Hosting workflow.

## Store membership model
- Proposed store ID: the current manager UID, avoiding a need to invent or rotate a store identifier.
- `stores/{storeId}/members/{uid}`: manager/employee membership, active flag and role.
- `stores/{storeId}/invites/{inviteId}`: manager-created, email-bound, pending employee invitation.
- Employee membership acceptance must atomically change the invitation to accepted and create the matching membership document.
- The first manager membership must be seeded through a trusted Admin SDK process after confirming the actual manager UID. It must not be self-created by an unauthenticated or ordinary client write.

## Critical data-security requirement
The current sales records contain both employee-visible sale details and restricted purchase-cost/profit fields (including line cost data). Firestore rules cannot hide selected fields within a readable document. Before enabling employee reads of shared store records, the app must separate restricted financial data into manager-only documents/collections or use a trusted server projection. The employee must retain the previously requested ability to edit sale prices on saved invoices, but must not receive purchase costs or profit data.

## Migration safety
- Do not delete, overwrite, or bulk-move the current `users/{managerUid}/...` records during initial rollout.
- Preserve a read-only/rollback path to the legacy data and take a verified export before any migration.
- Compare record counts and financial totals before switching reads.
- Do not deploy the candidate rules until the client data model, membership bootstrap, invitation flow, role checks and security tests are complete.

## Deployment note
The current `firebase.json` configures Hosting only and does not point to this candidate rules file. No production Firebase rules or Hosting configuration have been changed.
