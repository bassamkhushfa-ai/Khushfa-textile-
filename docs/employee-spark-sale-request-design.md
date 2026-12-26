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

## Production-branch architecture audit (2026-12-26)

The current `main` branch was inspected before proposing any Firestore request path:

- `index.html` loads `js/firebase-sync.js`, `js/measurement-app.js`, and the sales/inventory modules. It does not load an employee-role or employee-management module.
- `js/firebase-sync.js` listens only to Firebase Auth's signed-in UID. It does not read a role, owner UID, membership record, or custom claim before syncing.
- All canonical collections are scoped to `users/{signedInUid}/{collection}`; the sync writer directly updates `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, `stkg`, `mov`, `sal`, and `pur` under that UID.
- The existing sync is local-first and asynchronous. Its client transaction is a conflict check for a document version, not an authorization boundary or an approval workflow.
- The existing print-request path writes to the signed-in user's own `jobs` collection; it is not a sale request channel and cannot safely be repurposed as one.
- No tracked `firestore.rules`, Firestore emulator configuration, or root `package.json` was found on `main`.

### Consequence

Do not add an employee request write under `users/{managerUid}` yet. The current main-branch client has no verified mapping from an employee UID to the owning manager UID, and no rules proving that the employee may create only a constrained request while being denied access to canonical financial collections. A UI-only owner UID or role flag would be forgeable.

### Required next implementation boundary

1. Define a trusted owner/employee membership model. A client-writable profile field must not grant manager privileges.
2. Define exact Firestore rules for membership lookup, request create/read, immutable submitted requests, and deny-by-default access to canonical financial collections for employees.
3. Add Firestore Emulator configuration and tests for manager, active employee, disabled employee, unrelated signed-in user, and unauthenticated access.
4. Only after those tests pass, implement the manager-device approval transaction and the request inbox UI.
5. Refactor or gate the current generic sync writer; otherwise the legacy sync path may continue attempting direct canonical writes from an employee session.

This audit is a blocker report, not a claim that employee approval is implemented. No production rules or data were changed.


## Isolated Firestore request-rule candidate (not production rules)

A separate candidate has now been added at `security/firestore.employee-requests.rules`. It is deliberately not named `firestore.rules` and is not referenced by the production Firebase configuration.

- Membership uses `workspaces/{workspaceId}/members/{uid}`; the first owner membership is a manual Firebase Console bootstrap and cannot be self-created by a client.
- An active employee can create a pending request only with an exact allowlist. Each line is checked for material ID, roll ID, positive quantity, and positive sale price. The request is limited to 20 lines.
- An employee can read only their own request and must constrain list queries by `createdBy`.
- Employees cannot edit/delete submitted requests, manage membership, write canonical workspace sales/stock, or read another user's legacy namespace.
- The owner can review requests and reject them. **Approval is intentionally denied** in this candidate until the manager-side transaction proves invoice creation and stock changes atomically.

The candidate has a separate Emulator config and test suite. A GitHub Actions workflow is being added so the rule parser and authorization cases are exercised without touching production Firebase.


## Legacy invoice and stock calculation audit

A second source-level audit of `js/measurement-app.js`, `js/inventory-core.js`, and `js/firebase-sync.js` found an important integration constraint:

- The live app does not store a single authoritative on-hand quantity per roll. It calculates roll balance as opening quantity (`stk` roll `open`) plus/minus stock movements (`mov`) minus quantities on non-void sales (`sal`).
- A saved sales invoice is one legacy object containing fields such as `id`, `no`, `ts`, `d`, `tm`, `cust`, `phone`, `kind`, `currency`, `disc`, `paid`, `note`, `void`, and `lines`. Each line contains `mid`, `rid`, `name`, `num`, `roll`, `external`, `q`, `p`, and private cost snapshot `c`.
- The current sale-save function checks stock locally, appends the invoice to local `skSal`, and calls the local ledger save. Firebase sync uploads changed documents asynchronously after the local write; this is not a transaction that protects the stock check against another device.
- Because the stock balance is derived from the entire sales/movement history, simply writing an invoice and a request status in one transaction would not by itself guarantee that two manager devices cannot approve more fabric than remains.

### Consequence for manager approval

Before enabling approval, we need a concurrency-safe authoritative stock primitive (for example, per-roll balance/revision documents maintained by every stock-affecting operation) and a compatibility adapter that preserves the existing invoice schema and private `c` cost snapshots only in the owner's private namespace. All stock-changing paths must participate in the same transaction/version protocol; otherwise the old asynchronous sync can bypass the new guard.

This is why the current rules candidate allows request submission and manager rejection only. It does not allow an approval status or employee stock/sale writes.

## Emulator verification record

GitHub Actions run `51914207547` completed successfully for the initial isolated request-rules candidate: **12 tests passed, 0 failed**. The later test-only refinement that checks an approval attempt against a still-pending request, and the extra pure-validator CI step, were committed after that run; those final test-file changes have not yet received a fresh Actions run. The rule candidate itself was unchanged after the successful emulator run.


## Pure roll-ledger calculation core (not yet wired to production)

The branch now includes `workers/employee-gateway/src/roll-stock-ledger.mjs` with tests:

- Reconstructs each legacy roll balance using the same formula as the live inventory module: opening quantity + signed movements - non-void sales.
- Normalizes Arabic/Persian numerals and decimal separators.
- Rejects duplicate roll identities rather than silently merging balances.
- Aggregates repeated request lines for one roll and produces a deterministic update plan containing the expected revision, next revision, and next available quantity.
- Rejects missing/invalid balance records and quantities that exceed the balance.

This is deliberately a **pure calculation layer**, not a Firestore transaction and not connected to the app. The manager approval path must still, inside one Firestore transaction, re-read every affected roll balance/revision document, compare the stored revision with `expectedRevision`, write all new balances/revisions, write the legacy-compatible sale invoice and mark the request processed. If any revision changed, the transaction must abort and the manager must refresh/review again.

### Required migration and legacy-path gate

Before using these balance documents, a read-only audit must compare reconstructed legacy balances with any proposed per-roll balance documents. Do not seed or alter production data as part of this branch.

All stock-changing operations must be migrated to the same revision protocol before employee approval is enabled: purchase receipt/new roll, manual inbound/outbound, stocktake adjustment, warehouse transfer, sale save, invoice void/restore, and any roll/material deletion or edit affecting identity. The current legacy app still updates local arrays and uploads asynchronously; this helper does not close that bypass. No approval or production rollout is authorized by these tests.


## Detailed legacy stock-write path inventory (2026-12-26)

The follow-up audit traced the current production implementation in `js/measurement-app.js`, `js/inventory-core.js`, and `js/firebase-sync.js`. This is a source-code inventory, not a claim that these paths are transaction-safe.

| Path | Current mutation | Required treatment before approval |
|---|---|---|
| Purchase receipt — `skPurchaseSave` | Creates or finds a material, creates a roll, appends an inbound `mov` record, and appends a `pur` invoice; persists `stk`, `mov`, and `pur` separately. | One transaction must create/update the roll balance/revision, movement, purchase record, and idempotency marker together. |
| Add a new roll — `skIn` | Adds a roll to `stk`, then separately appends an inbound movement through `skAddMov`. | Roll creation and initial receipt must be one guarded operation; no gap between roll identity and balance. |
| Manual stock out — `skOut` | Appends an outbound `mov` record after a client-side availability check. | Re-read and revision-check the selected roll inside the same transaction that records the movement. |
| Stocktake — `skAdj` | Calculates a difference locally and appends an adjustment movement. | Apply the adjustment against the current revision in a transaction; stale counts must be reviewed, not blindly applied. |
| Sale save — `skSaleSave` | Checks derived stock locally, then appends/updates one `sal` invoice and persists it locally. | Approval must atomically consume every affected roll balance, write the legacy invoice with its cost snapshot, and mark the request processed. |
| Invoice void/restore — `skSaleVoid` | Toggles `sal.void`; stock is then recalculated from the sales history. Restore performs a local availability check. | Reverse/reapply every affected roll balance in the same transaction as the invoice state change; use idempotency and revision checks. |
| Delete roll — `skRollDel` | Removes a zero-balance roll from `stk`; historical movement rows may remain. | Retire/tombstone the roll identity; never erase or reuse an identity referenced by historical movements or invoices. |
| Delete material — `skMatDel` | Removes movement rows and the material after a client-side sales check. | Disallow hard deletion of any identity with history; use a transactionally guarded archival/tombstone path. |
| Warehouse assignment — `rollwh` action | Changes the roll's warehouse label in `stk`; this is metadata reassignment, not a quantity transfer. | A real inter-warehouse transfer must be represented as a paired, atomic transfer event. Metadata-only reassignment must be explicitly distinguished from physical transfer. |
| Startup normalization — `skEnsureRolls` | May merge duplicate materials, create roll IDs, and rewrite historical `mov` and `sal.lines` references, then saves multiple collections. | Treat as a migration, not ordinary startup behavior; freeze writes, produce a dry-run report, validate referential integrity, and migrate atomically or with a resumable migration protocol. |
| Cost backfill — `skEnsureRollCosts` | Fills missing roll buy-cost values and legacy sale-line cost snapshots during startup. | Keep owner-only; never allow employee-triggered sync to expose costs. Make migration deterministic and auditable. |
| Backup restore/import — `doRestore` / import path | Merges stock, movement, sale, and purchase arrays into local storage, then triggers generic sync. | Validate the full dataset and reconcile balances before accepting; imported stock changes must go through the same revision protocol. |
| Cloud pull/apply — `onDocs` / `KAPP.applyRemote` | Applies collection documents locally and persists each collection separately. | Prevent employee sessions from pulling owner finance data; ensure canonical stock/sales changes are coordinated and cannot bypass revision checks. |
| Cloud push — `push` | Uploads changed documents one at a time with per-document version conflict checks. | Replace/gate the generic client writer for protected stock collections; per-document conflict detection is not a multi-document stock transaction. |

### Findings that affect the implementation order

1. The current UI's warehouse selector only edits `roll.warehouse`; the audit did not find a dedicated transfer workflow. A future transfer operation must be implemented as a paired source/destination movement under one revision-checked transaction.
2. `skEnsureRolls` runs during app startup and can rewrite historical identifiers. It must be separated from normal startup before a balance ledger is introduced; otherwise it can mutate the source history while a migration or approval is running.
3. The current sale model derives balances from opening quantities, movements, and non-void sales. A new per-roll balance document therefore needs a verified baseline and a compatibility/reconciliation strategy; it cannot simply be treated as the source of truth on first launch.
4. The generic sync writer persists `stk`, `mov`, `sal`, and `pur` as independent documents. It must be denied or routed through a guarded operation for every protected stock mutation, not merely for employee requests.
5. No production writes, Firestore rules changes, data migration, or Hosting deployment were performed during this audit.

### Next safe engineering step

Build a pure, deterministic migration planner that reads a frozen snapshot of legacy `stk`, `mov`, and `sal`, emits per-roll opening balances/revisions plus a reconciliation report, and refuses duplicate identities, missing roll references, negative balances, or mismatches. Test this planner against emulator fixtures and legacy edge cases first. Do not seed Firestore or switch the live inventory calculation until the report is reviewed and every mutation path above has a guarded adapter.


## Legacy sale persistence and customer-account integration audit (2026-12-26)

A focused follow-up inspected `js/measurement-app.js`, `js/firebase-sync.js`, `js/sales-core.js`, and `js/customer-accounts.js` on `main`.

- A normal sale invoice is stored in the local sales array with `id`, `no`, `ts`, `d`, `tm`, `cust`, `phone`, `kind`, `currency`, `disc`, `paid`, `note`, `void`, and `lines`. Each line snapshots `mid`, `rid`, `name`, `num`, `roll`, `external`, `q`, `p`, and `c`.
- The sync layer persists each record under `users/{signedInUid}/{collection}/{recordId}` as a wrapper containing numeric `u` and JSON-string `d`. The sales listener later parses `d` back into the local sales array.
- The sales core allocates the next invoice number by scanning the currently loaded sales array and taking max numeric `no` + 1. There is no transaction-backed invoice-number counter in the current app. A future online approval must account for concurrent approvals and for manager-device invoices that have not synced yet; simply using the employee request ID or a separate counter would not preserve the current numbering behavior by itself.
- Customer credit account rows are calculated from the same sales array. Wholesale invoices therefore affect account balances through their saved invoice values, while opening-balance and payment records are separate sale-array records. An approval implementation must preserve the existing invoice semantics and must not create a duplicate account/payment entry.
- The current invoice-save function creates a new random local invoice ID, assigns the next number, snapshots the selected roll's buy cost into line field `c`, and then saves the whole sales array locally before asynchronous cloud sync.

### Required transaction contract before implementation

A manager approval transaction must, at minimum:

1. Authenticate as the workspace owner and verify the employee membership and pending request inside the authorization model.
2. Read the request and all affected roll-balance/revision documents before writing anything.
3. Read the authoritative material/roll metadata needed to construct legacy-compatible invoice lines, including the manager-only buy-cost snapshot. Never accept `c`, `buyPrice`, or cost fields from the employee request.
4. Preserve the current invoice fields and line fields, including private cost snapshot `c`, while keeping the employee-facing request free of those values.
5. Atomically write every affected roll balance/revision, the legacy-wrapped `users/{ownerUid}/sal/{invoiceId}` document, and the request's processed status/idempotency marker.
6. Define a concurrency-safe invoice-number allocation compatible with the current app's max-number logic, including unsynced local manager invoices. If this cannot be guaranteed, approval must not claim globally unique invoice numbering.
7. Ensure wholesale approval is reflected exactly once in the existing customer-account calculations; opening balances and payments must remain separate records.
8. Refuse to run until the normal manager sale, purchase, stock adjustment, void/restore, import, and generic sync paths have been brought under the same roll revision protocol. Otherwise a legacy write can invalidate the ledger immediately after approval.

This is an additional integration audit only. It does not add a manager approval implementation, does not alter production app files, and does not enable employee sales.


## Firestore transaction contention test (isolated emulator)

A new emulator test now runs two real Firestore client transactions against the same test roll document. Both transactions are deliberately held until they have read the same initial revision (10 metres, revision 12). One attempts to consume 7 metres and the other 6 metres. The test expects Firestore's transaction conflict/retry behavior to allow only one commit, then verifies the stored result is exactly 3 metres at revision 13.

The test uses the Firestore Emulator with security rules disabled only inside the isolated test context so it can focus on transaction contention; it does not alter production rules or data. It reuses the pure roll planner and revision assertion inside each transaction callback. This validates the Firestore transaction primitive under a forced race, but it is **not yet the manager approval implementation**: no production paths write these balance documents, no invoice is created, and no request is approved. The workflow now runs this test as a separate CI step.

The remaining integration blocker is unchanged: first migrate or gate every legacy stock mutation and asynchronous sync path, then implement the manager transaction against authoritative inventory and invoice data, and only then test the complete approval flow with security rules enabled.


## Read-only reconciliation input from the app backup

The production app's existing **Create backup** export uses the `khushfa-measure` JSON format and stores the authoritative legacy arrays under `stk` (materials/rolls), `mov` (stock movements), and `sal` (sales). The ledger module now includes `extractLegacyStockSnapshotFromBackup(backup)`, a read-only adapter that validates this format and passes copies of those three arrays to the migration planner. It does not modify the backup or write to Firestore.

Two additional tests cover extraction from a realistic backup and rejection of incomplete or unrelated files. The next reconciliation step requires a real, current backup from the owner device; without it, no actual balance match report can be claimed. Do not restore or import the backup as part of this audit.


## Employee authentication bridge — required before UI integration (2026-12-26)

A second review of the current branch confirms that Firebase Auth establishes only the signed-in UID/email. The existing sync module does not resolve a trusted owner/employee role and uploads the legacy collections under `users/{uid}`. Therefore the isolated workspace rules candidate is not yet an authorization bridge for the live app.

### Non-negotiable rules

- Never infer manager status from an email address, a client-side flag, localStorage, a hidden button, or a workspace ID supplied by an employee.
- A signed-in UID is an identity, not a role.
- The trusted role source is the Firestore membership document at `workspaces/{workspaceId}/members/{uid}`, checked by Firestore Security Rules on every protected operation.
- The workspace ID may be a public routing/configuration value, but possession of it grants no access. A valid active membership document for the authenticated UID is still mandatory.
- The first owner membership must be provisioned out-of-band by the project owner. A client cannot create or promote its own owner membership.
- Employee disablement is performed by the owner changing the membership's `active` field. Rules must immediately deny subsequent protected reads/writes.
- Employee UI must fail closed while membership is unresolved, missing, disabled, malformed, or inaccessible.

### Required app integration sequence

1. Add an auth-state bridge that waits for Firebase Auth, resolves the configured workspace membership for the exact authenticated UID, and exposes only a minimal `{uid, role, active, workspaceId}` session result. It must not persist a trusted role in localStorage.
2. Keep the existing owner login working, but require a valid active owner membership before enabling owner-only management, financial reports, buy prices, or customer account balances.
3. For employees, prevent the legacy generic sync writer from attempting to write owner canonical collections. Do not merely hide controls: gate the data operations and enforce them again in Firestore Rules.
4. Introduce the employee request collection only after the employee account is mapped to the owner's workspace. Do not write employee requests into `users/{ownerUid}` through the current generic sync path.
5. Add an Emulator integration suite covering owner, active employee, disabled employee, unrelated user, and unauthenticated user against the exact rules and the exact collection paths used by the app.
6. Only after the above passes, wire the manager request inbox and the read-only stock audit report. Approval remains disabled until every stock-changing legacy path participates in the same concurrency-safe transaction protocol.

### Current status

The current request-rule tests validate the isolated candidate model, not the live login/sync integration. The passing CI run does not certify the production Firebase project, current production rules, or employee permissions in the deployed app. No production changes have been made.


## Workspace authentication contract added (2026-12-26)

Added `workers/employee-gateway/src/workspace-auth.cjs` as a pure, fail-closed membership resolver. It accepts the authenticated UID, a configured workspace ID, and a caller-supplied membership reader. It returns only a minimal session shape and never trusts email, local storage, client role flags, or arbitrary membership fields. Missing configuration, missing/disabled/invalid membership, and read errors all deny access. Capability checks distinguish employee sale-request creation from owner-only financial data, employee management, stock audit, and approval.

Added six unit tests and a CI script. These tests validate the resolver contract only; they do not connect it to Firebase Auth, the deployed app, or production Firestore Rules.

### Integration remains intentionally blocked

The legacy application still writes and listens under `users/{uid}/{collection}`. The employee request model lives under `workspaces/{workspaceId}/saleRequests`. No safe mapping or migration from the existing per-user data model has yet been implemented. Therefore this helper is not loaded by `index.html`, and no current login or sync behavior has been changed. Do not treat this as active employee permissions or deploy it as a standalone fix.


## Follow-up integration gate: legacy sync writer (2026-12-26)

The latest branch was re-inspected after the workspace-auth contract tests passed. The live js/firebase-sync.js still has these concrete behaviors:

- onAuthStateChanged accepts any signed-in Firebase user, stores only uid and email, and immediately starts the generic listener.
- listen() subscribes to all twelve legacy collections under users/{uid}/{collection}: jobs, fabs, cats, whs, whf, inv, invg, stk, stkg, mov, sal, and pur.
- The generic push() writer can upload changed records to those same collections. It has no workspace membership lookup, no manager/employee role resolution, and no capability gate.
- The existing sync badge and UI do not constitute authorization. A role flag in localStorage or a hidden menu would not prevent direct Firestore requests.

### Compatibility decision

Do not repoint the existing collections from users/{uid} to a workspace path. That would change the identity namespace used by the currently deployed app and risks disconnecting the manager's existing data.

The safe migration must be additive and staged:

1. Keep the manager's current canonical legacy namespace at users/{managerUid}/{collection} unchanged.
2. Resolve an authenticated UID to an active membership document using a configured workspace identifier. The identifier is routing information only; Firestore Rules must verify membership and role on every protected read/write.
3. Keep employee-owned legacy data isolated under users/{employeeUid}; it must never be treated as the manager's canonical inventory or invoices.
4. Provide employees only a deliberately limited, non-financial read projection of the data needed to prepare requests. Do not expose purchase cost, profit, customer balances, or private invoice cost snapshots in that projection.
5. Store employee sale requests in the isolated workspace request collection. The employee must not write the manager's legacy stk, mov, sal, or pur documents.
6. The manager device reviews a request and, only after every stock-changing path is migrated to the same per-roll revision protocol, commits the legacy-compatible invoice and stock revisions atomically. The request's processed marker must be part of that same transaction.
7. Change the generic sync writer only after the role/membership rules and the read-projection contract are emulator-tested. In particular, employee sessions must fail closed before the generic writer or canonical listeners start.

### Current blocker and non-actions

The workspace-auth module is still a pure contract helper; it is not wired into Firebase Auth, Firestore listeners, or push(). The candidate Rules file is still isolated and unpublished. There is not yet a verified owner-to-employee workspace mapping or a projection schema compatible with all current UI screens.

Therefore this follow-up made no changes to js/firebase-sync.js, production Firestore Rules, Firebase settings, user records, or Hosting. It does not claim that employee permissions are active. The next implementation task is to specify and emulator-test the additive workspace projection and membership reads while preserving the manager's existing users/{managerUid} namespace.


## Non-financial employee inventory projection contract (2026-12-26)

An isolated Rules candidate and Emulator suite now define a deliberately limited employee-facing catalog at `workspaces/{workspaceId}/employeeCatalog/{catalogId}`. Each document represents one physical roll and permits only: composite catalog ID, material ID/name, group and material number, roll ID/label, available quantity in meters, warehouse number 1-3, wholesale and retail sale prices, active flag, and update timestamp.

- Active workspace owners and employees may read the projection.
- Only an active owner may create, update, or delete projection documents.
- The exact field allowlist rejects purchase cost, buy price, profit, margin, owner UID, and arbitrary extra fields.
- Quantities cannot be negative; both sale prices must be positive; unit must be meters; warehouse number must be 1, 2, or 3; catalog ID must match its document path.
- Disabled members and unrelated/anonymous users cannot read the projection.

The Emulator tests are in `tests/employee-catalog.rules.test.cjs` and run through `npm run test:employee-catalog-rules`. This is a security contract only: no code currently generates or refreshes these projection documents from the manager's canonical legacy inventory, and the app UI does not read them yet. Do not manually populate production documents or connect the employee UI until a tested, manager-only projection publisher and stale-data policy are implemented. The candidate Rules file remains unpublished and isolated from production.


## Pure legacy-to-employee catalog mapper (2026-12-26)

A pure mapper now converts an explicit frozen legacy snapshot into a non-financial projection using `workers/employee-gateway/src/employee-catalog-mapper.cjs`. Its input contract is `materials`, `groups`, `movements`, and `sales`, plus an explicit valid `updatedAt` Date. It runs the read-only stock audit first and refuses to produce any documents if the audit reports errors, including orphan movements/sale lines, duplicate identities, invalid quantities, or negative roll balances.

- External-order materials are omitted.
- Each physical roll receives a composite catalog document ID `materialId__rollId`, so repeated roll IDs across different materials do not collide.
- The projection carries both wholesale and retail sale prices. If one price is absent/non-positive, it follows the legacy app's current fallback behavior and uses the other positive price for both sale kinds.
- The projection carries computed available meters, group/material labels, warehouse 1-3, roll label, active flag, and timestamp only.
- Purchase prices, roll/material buy costs, profit, margin, invoice cost snapshots, and owner identifiers are never copied.
- Arabic/Persian digits are normalized for quantities and prices. Invalid material/group/roll IDs, missing sale prices, invalid warehouses, and invalid timestamps fail closed.
- The mapper is pure and read-only; it does not access localStorage, Firebase, or the network and does not publish documents.

The catalog Rules contract now binds the document path to `catalogId` and allows the two separate sale-price fields. Tests cover the mapper and Rules Emulator separately. CI runs both. This remains a candidate integration component only: there is still no trusted manager-only publisher, no stale-projection refresh policy, and no employee UI integration. Do not connect it to the production sync writer or publish production Rules until those gates and the atomic stock transaction path are implemented and approved.


### Legacy namespace isolation check

The catalog Rules Emulator suite now seeds a representative owner legacy inventory document under `users/{ownerUid}/stk/{materialId}` containing a purchase-cost field, then proves an authenticated employee cannot read that owner's private namespace while the owner can still read it. This is an explicit regression test for the existing UID-scoped sync model; it does not make the owner's legacy collections shared with employees. Employee access remains limited to the allowlisted workspace catalog projection and their own pending sale requests.


## Read-only employee catalog reconciliation planner (2026-12-26)

Added `workers/employee-gateway/src/employee-catalog-diff.cjs` and a unit suite. Given a desired projection from the pure mapper and an explicitly read existing catalog snapshot, the planner deterministically emits:

- `create` for a newly projected roll;
- `update` when a material/roll label, balance, warehouse, or sale price changes;
- `unchanged` when the employee-visible values match;
- `deactivate` when an existing catalog row is absent from the latest manager snapshot.

Stale rows are deactivated rather than deleted, preserving an audit trail and allowing later reactivation if a roll returns. Already inactive stale rows are left untouched. The comparison ignores `updatedAt` so a refresh does not rewrite every document merely because the timestamp changed. It validates composite IDs, duplicate IDs, non-negative balances, meter units, warehouse range, and positive sale prices; it does not mutate either input and performs no Firestore reads or writes.

The new test command is `npm run test:employee-catalog-diff` and is included in the isolated GitHub Actions workflow. This is only a deterministic diff plan: no publisher, Firestore transaction, membership authorization, UI integration, production rules, or production data changes have been added. Before any publisher exists, it still needs a generation/revision protocol to prevent an older snapshot from overwriting a newer projection, a trusted manager-only read/write adapter, and a bounded strategy for large catalogs.


## Catalog generation compare-and-swap guard (2026-12-26)

Added `workers/employee-gateway/src/catalog-generation-guard.cjs`. A publisher must read one workspace catalog metadata document containing a non-negative integer `generation`, plan `expectedGeneration -> expectedGeneration + 1`, and then re-read/compare that same metadata document inside the same Firestore transaction that writes all catalog changes. If the generation differs, the publisher must abort and rebuild the projection from a fresh manager snapshot. This prevents a delayed older publisher from overwriting a newer catalog generation.

The helper is pure and does not access Firestore. The unit tests prove matching-generation success, stale-generation rejection, malformed input rejection, and safe-integer exhaustion. CI runs it as `npm run test:catalog-generation-guard`.

**Important limitation:** this is a compare-and-swap contract, not a publisher or Firestore transaction implementation. The current branch still has no manager-only publisher, no authoritative membership adapter in the app, no transaction that batches catalog rows plus generation metadata, and no atomic integration with stock-affecting legacy writes. Generation checks alone do not make stale stock safe. Do not connect employee sales or enable approvals until every stock writer uses the same authoritative balance/revision transaction protocol and the catalog is only an employee display projection.


## Auth bootstrap and workspace discovery audit (2026-12-26)

A further review of the actual script execution order found that the current app cannot safely enable role-aware sync by adding a role check only inside `firebase-sync.js`:

- `index.html` loads `measurement-app.js` before `firebase-sync.js`.
- `measurement-app.js` executes its initialization immediately, reads the shared legacy `localStorage` keys, calls `load()`, and renders the application before the Firebase Auth observer in `firebase-sync.js` has completed.
- The current local data keys are device-global, not namespaced by authenticated UID or workspace. A user switching accounts on the same device can therefore encounter data already loaded into the page before the account check.
- The sync module currently starts listening and writing to `users/{auth.uid}/{collection}` as soon as Firebase Auth reports a signed-in user. It does not resolve an owner/employee role first.

### Workspace discovery gap

The current membership reader requires both `workspaceId` and `uid` and reads exactly `workspaces/{workspaceId}/members/{uid}`. This is sufficient only when the caller already has a trusted workspace ID. The owner can use their own UID as the initial workspace ID, but an employee cannot derive the manager UID from their own Firebase Auth UID. Asking the employee to type or choose an owner UID is not an authorization mechanism.

### Required safe bootstrap design

1. Add an owner-controlled, employee-UID keyed workspace lookup record. Only an already authenticated active owner may create or change it; an employee may read only their own lookup record. The lookup must not be writable by the employee and must be cross-checked against the corresponding active membership document.
2. Resolve the signed-in user in this order: authenticated UID -> trusted workspace lookup (or owner self-workspace) -> exact membership document -> active role. Any missing, inactive, malformed, or unreadable step must fail closed and leave cloud sync disabled.
3. Refactor app startup so no private business data is loaded or rendered until the authenticated identity and role gate has completed. A role gate added after the current `load()` call is too late.
4. Namespace local persistence by the resolved account/workspace, and define a safe transition for existing manager-only device data. Never copy manager localStorage into an employee namespace or automatically migrate it.
5. Gate the generic legacy sync writer and every privileged UI route using the resolved session. Employee sessions must never subscribe to or write the manager's canonical `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, `stkg`, `mov`, `sal`, or `pur` collections.
6. Only after the owner-side employee creation/disable flow, workspace lookup rules, auth bootstrap tests, and local-data isolation tests exist should the app integration be attempted.

### Current status

This is an additional source audit and implementation plan only. No production files, Firestore rules, user data, or deployed app were changed. The membership reader remains a low-level reader that requires a trusted workspace ID; it is not yet an employee workspace discovery mechanism. The legacy app still loads data before role resolution, so employee sign-in must not be treated as safe or enabled yet.


## Trusted workspace discovery and owner-controlled employee links (2026-12-26)

The missing employee-to-owner lookup is now specified in the isolated rules candidate:

- An owner provisions the employee membership at `workspaces/{ownerUid}/members/{employeeUid}`.
- The same owner creates `workspaceLinks/{employeeUid}` with `employeeUid`, `workspaceId`, `active`, `createdAt`, and `createdBy`.
- The employee may read only their own link document. An employee cannot create, update, move, reactivate, or delete a link. Only an active owner of the linked workspace may create or update it.
- Link creation is allowed only when the target workspace already contains an active `employee` membership for that UID. Owner-role UIDs cannot be linked as employees.
- The authenticated client must first check whether `workspaces/{auth.uid}/members/{auth.uid}` is an active owner membership. If not present, it reads only `workspaceLinks/{auth.uid}`, validates the exact UID and active flag, then reads `workspaces/{workspaceId}/members/{auth.uid}`. Missing, disabled, malformed, or unreadable records fail closed.
- The workspace ID must never come from localStorage, a URL, or an employee-editable profile field.

Added an adapter-driven discovery module and tests at `workers/employee-gateway/src/firestore-workspace-discovery.cjs`. Added isolated Firestore Rules Emulator tests at `tests/workspace-links.rules.test.cjs` and CI commands for both suites.

**Important limitation:** these are candidate rules and pure/tested adapters in the development branch only. The live app still does not call this resolver, does not gate its initial localStorage load/render on the resolved role, and still has the legacy generic sync path. The mapping is not yet created for any employee in production. No production rules, data, app code, or Hosting deployment have been changed.
## Startup isolation implementation audit (2026-12-26)

A line-level follow-up of the actual browser boot path confirms that simply moving the Firebase script earlier or adding a promise around the final dashboard render would still be insufficient:

- The measurement-app.js IIFE reads the primary job store (KEY2, with a legacy KEY fallback) inside load(), normalizes records, and creates a new local job if the store is empty. Its final boot sequence then calls load(), fill(), render(), status/tool updates, and showHome() synchronously.
- The same IIFE also reads additional device-global stores at module evaluation time: the sofa/fabric store (khushfa-fab-v1) and the accounting arrays for catalogues, warehouses, warehouse files, invoices, and invoice groups (CKEY, WKEY, WFKEY, IKEY, and IGKEY). The stock module has its own persistence path and must be audited as part of the same boundary.
- firebase-sync.js has its own device-global sync metadata and conflict keys. More importantly, its Auth callback currently sets uid and immediately calls listen(). listen() subscribes to the legacy canonical collections for that UID without first invoking trusted workspace discovery or checking an active role.
- The window.KAPP bridge is installed only after the main application IIFE has initialized. This means the current script order cannot be made safe by inserting a role check only at the end of the existing sync module.

### Required implementation sequence (do not bypass)

1. Refactor the application bootstrap so its data-bearing initialization is an explicit callable start operation rather than an immediate IIFE side effect. Until authorization succeeds, render only a neutral loading/blocked shell and do not call any data-store loaders, renderers, or mutation handlers.
2. Initialize Firebase Auth and Firestore, resolve the UID through the trusted workspace-discovery adapter, and validate the exact active owner/employee membership. A rejected promise, missing document, malformed field, inactive link, or inactive membership must leave the application stopped and all cloud listeners/writers disabled.
3. Pass a small immutable session object (uid, workspaceId, role) into the app start operation. Do not let the app infer a role from email, localStorage, UI state, or a user-editable field.
4. Replace device-global business-data persistence with account/workspace-scoped stores. Keep the existing manager data under a deliberately controlled owner-only migration path; employee startup must not even read the old unscoped keys. Audit import/export, backups, print requests, conflict resolution, and every secondary module for alternate paths around the boundary.
5. Make firebase-sync.js accept only the validated session and enforce a role-specific collection allowlist before creating any listener or writer. For employees, the legacy canonical sales, purchase, inventory, warehouse, movement, and account collections remain inaccessible; only explicitly authorized catalog projections and the employee's own sale-request path may be used.
6. Add browser-level startup tests for owner, employee, signed-out, disabled membership, missing link, Firestore permission error, and account switching on the same device. Assert not only that protected UI is hidden, but also that the legacy localStorage keys were never read and no privileged Firestore listener/write was attempted before authorization.
7. Only after these tests pass should a reviewable app-integration commit be considered. Production Firestore rules/data and Hosting remain untouched until separately approved.

**Current implementation status:** this audit adds no application integration. It intentionally records why a superficial guard would leak already-loaded manager data. The next code change must restructure startup and storage as one boundary; do not enable employee sign-in or claim employee permissions are active until that integration and its tests are complete.
## Fail-closed browser auth bootstrap gate contract (2026-12-26)

Added a framework-neutral auth bootstrap coordinator at workers/employee-gateway/src/auth-bootstrap.cjs with unit tests. It accepts an Auth subscription, the trusted workspace discovery function, an application start/stop pair, and an optional state observer. It does not read localStorage or access Firebase directly.

The coordinator stops any prior app session when Auth changes, requires a discovered active session whose UID exactly matches the Firebase Auth UID, accepts only owner/employee roles, requires owners to resolve to their own UID workspace, freezes the minimal {uid, workspaceId, role} session, and starts the app only after these checks. Signed-out, invalid, inactive, mismatched, malformed, and discovery-error states remain blocked. A generation counter prevents a late workspace-discovery result for an old account from authorizing after account switching.

Unit tests cover owner and employee authorization, malformed/inactive/mismatched results, signed-out teardown, stale discovery results after account switching, discovery errors, and disposal. The command is test:auth-bootstrap and is included in the isolated CI workflow.

**Integration boundary:** this is a tested coordinator contract only. It is not yet connected to measurement-app.js or firebase-sync.js; it does not yet stop the legacy synchronous localStorage reads, nor does it change production sync behavior. Do not describe the live app as role-protected until the app boot sequence and all local stores are refactored to use this gate and browser-level no-read/no-listener tests pass.
