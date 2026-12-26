# Firebase Spark employee sale-request design

## Decision

Do not deploy Cloud Run or require Blaze. On the current Firebase Spark plan, the proposed server-side gateway cannot be assumed available. The no-billing design is a **manager-mediated sale request**, not direct employee stock mutation.

## Intended flow

1. Employee creates a draft request containing only material/roll IDs, quantity, sale price, sale kind, customer display name (if applicable), and request timestamp/ID.
2. Employee can submit the draft request, but cannot write canonical sales, stock, movements, purchase records, costs, or invoice counters.
3. Manager reviews the request on the manager device.
4. The manager device re-reads current inventory and the request, validates roll availability and pricing, and commits the sale using the manager's authenticated Firebase session and a Firestore transaction.
5. Only the manager's successful transaction creates the canonical invoice and stock-affecting record. A rejected or stale request remains uncommitted.

## Security gates before implementation

- The production repository currently has no tracked `firestore.rules` file. Do not create or deploy rules by assumption.
- First design and emulator-test exact rules for manager/employee membership, request create/read/update boundaries, and deny-by-default access to owner financial collections.
- Request documents must use an allowlist and reject cost, buy price, profit, margin, stock balances, invoice number, owner UID, and arbitrary extra fields.
- Employee must not be able to approve, delete, or rewrite a submitted request after submission.
- Manager approval must re-read authoritative inventory inside the transaction; never trust quantities or stock snapshots sent by the employee.
- Use a stable request ID and an atomic processed marker to prevent duplicate approval.
- Existing legacy app writes are local-first and sync asynchronously. They must not be treated as a secure manager transaction until the app's write path is refactored.
- Customer credit, payments, external items, invoice edits/voids, purchases, and stock adjustments remain disabled for employee self-commit until each has its own tested transaction path.

## Current code in this branch

`src/employee-sale-request.mjs` is a pure allowlist validator for the draft payload. It is not connected to Firestore or the UI and does not authorize or commit sales. Its tests prove only payload-shape validation.

## Explicit non-goals

- No Firebase plan change or billing setup.
- No Cloud Run deployment.
- No production Firestore rules/data changes.
- No direct employee write to the canonical `sal`, `stk`, `mov`, or `pur` collections.
