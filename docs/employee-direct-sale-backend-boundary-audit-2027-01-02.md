# Employee direct-sale backend execution boundary audit — 2027-01-02

## Scope and revision

Reviewed repository `bassamkhushfa-ai/Khushfa-textile-` at commit
`48d8f08236ed919affea361c9de1548eadace5c9`, the current head of draft PR #36.
This is a source/configuration inspection only. No deployment, Firebase access,
local test run, or production change was performed.

## Findings

### 1. No deployable employee-gateway runtime is present in this revision

The recursive repository tree contains `workers/employee-gateway/src/**` and
`workers/employee-gateway/test/**`, but no gateway `package.json`,
Cloudflare `wrangler.toml`/`wrangler.jsonc`, worker entry module, or worker
deployment workflow. The repository's visible workflows are browser backup/
restore, employee-sale-request rules, Firebase Hosting, and isolated roll-cut
preview. The Firebase Hosting workflow is not evidence of a separately deployed
trusted command service.

This is a bounded repository finding, not proof that no separately managed
service exists outside this repository.

### 2. Existing workspace membership code is client-adapter driven

`src/workspace-auth.cjs` explicitly describes its resolver as adapter-driven.
`src/firestore-workspace-membership.cjs` receives injected Firebase client SDK
functions and reads membership through the caller's Firestore credentials. It
does not verify an ID token at an HTTP server boundary and does not grant a
trusted server identity.

`src/auth-bootstrap.cjs` is documented as deliberately not wired to production
scripts. Production startup is instead in `js/secure-startup.js`, which loads
Firebase browser SDK modules, reads the authenticated user's membership and
creates the employee session in the browser.

### 3. Employee UI has no direct-sale transaction adapter

At this revision `startEmployeeApp()` imports only
`stores-production-sale-price-edit-firestore.mjs` before loading the employee
scripts. It does not load the deployed sale adapter or a server command client.
`js/employee-app.js` replaces its initial draft catalog/request UI with a
fail-closed message because current Firestore rules do not authorize those paths.

### 4. Existing sale code cannot simply be made employee-callable

`stores-production-deployed-sale.mjs` validates a verified manager session and
uses the manager-private per-material cost document. It is a browser Firebase
client adapter, not a trusted backend endpoint. Changing its role predicate to
accept employees would not create a trust boundary and risks granting the
employee path access to private finance reads.

`stores-production-employee-direct-sale-plan.mjs` is explicitly experimental
and pure. It emits candidate roll guard writes and does not execute Firestore
transactions or authenticate a server caller. It also does not by itself
resolve the production rules and all-writer serialization requirements already
recorded in the stock architecture notes.

### 5. Existing employee price editing is a distinct, limited capability

The employee price-edit adapter is also a browser Firestore client adapter.
It updates a sale line and creates a price-edit audit record in one transaction;
it does not post stock movements, update customer balances, or write private
finance. It is not a reusable direct-sale transaction.

## Decision

Do not change the manager-only predicate, expose private finance reads to
employees, or wire the experimental planner directly to the browser.

Before implementing direct employee sales, establish one of these explicit
trusted execution arrangements:

1. A separately deployed server/worker endpoint that validates Firebase ID
   tokens, independently verifies active store membership and role, and runs
   the complete Firestore transaction with server-held credentials; or
2. A deliberately designed client-SDK transaction whose Firestore rules safely
   authorize every required read/write without exposing private cost documents,
   and whose serialization invariant is enforced by every stock writer.

The first option requires confirming the actual hosting/runtime and credential
provisioning. No such runtime or secret configuration is evidenced in this
repository snapshot. Do not assume Firebase Blaze, Cloud Functions, Cloudflare
deployment, service-account credentials, or production secrets are available.

For either option, the transaction design must cover invoice header and lines,
immutable stock movements, shared per-material serialization, private cost
state, private sale finance, idempotency, and customer-account ledger updates
for credit sales. Sale reversal and every manager stock writer must participate
in the same concurrency protocol before enabling employee posting.

## Safety status

- No source behavior changed.
- No Firestore rules or production data changed.
- No Firebase Hosting or worker deployment performed.
- PR #36 remains draft/open and must not be merged without explicit approval.
- No CI run was found for this exact head during this review; this document is
  not a test result.
