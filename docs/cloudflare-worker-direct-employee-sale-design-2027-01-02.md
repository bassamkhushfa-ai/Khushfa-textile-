# Cloudflare Worker direct employee sale — implementation design

Date: 2027-01-02
Status: approved platform direction; design only, not deployed
Repository: `bassamkhushfa-ai/Khushfa-textile-`
Target branch: `feature/employee-spark-sale-requests-clean`

## Decision

Use a dedicated Cloudflare Worker as the trusted HTTP boundary for direct employee sales. Keep Firebase Authentication and Firestore as the identity and canonical data systems. Do not introduce a second stock database, employee-specific stock balances, or a manager-approval queue as a substitute for direct employee checkout.

The employee submits a sale command over HTTPS. The Worker authenticates the Firebase ID token, independently checks current store membership, validates the command, and executes the complete sale through a trusted Firestore transaction. It returns a narrow success/failure result only.

This is not permission to deploy or change production. The Worker is not yet created, configured, or deployed.

## Identity and Google API credential design

1. Accept only a Firebase client ID token in the HTTPS Authorization bearer header. Verify RS256 signature against Google's Secure Token public certificates and validate `kid`, `exp`, `iat`, `aud=khushfa-textile`, `iss=https://securetoken.google.com/khushfa-textile`, non-empty `sub`, and `auth_time`. Fail closed for missing, malformed, expired, wrongly scoped, or unverifiable tokens.
2. Do not trust browser-provided `uid`, `role`, `emailVerified`, or `storeId` as proof of authority. Derive the uid from the verified token. Require verified email as a separate claim/policy check.
3. Read `stores/{storeId}/members/{uid}` using a trusted Google identity and require an existing, active employee membership. Reject manager-only capabilities, inactive/missing membership, and cross-store access. Do not use legacy-owner fallback for employee sales.
4. Prefer Cloudflare's Google Cloud federated credentials / Workload Identity Federation with a dedicated Google service account. Do not create or store a service-account JSON private key. Create a separate Cloudflare workload identity pool/provider rather than reusing the existing GitHub deployment identity/pool or the GitHub deploy service account. Bind only this Worker identity to impersonate the dedicated sale service account. Grant that service account only Firestore data permissions required for the sale transaction (initial role candidate: `roles/datastore.user`, subject to exact API/IAM validation); do not grant Hosting Admin, Rules Admin, project Owner, or service-usage administration. Remember that Firestore IAM data permissions are not document-path-scoped, so the Worker must enforce store membership and strict operation allowlists itself.
5. Cloudflare's Google federation setup requires a deployed Worker ID and Google IAM/STS configuration. These are explicit setup gates; no account settings, Google APIs, IAM bindings, or secrets have been changed by this design. The first Worker deployment must therefore be a deliberately non-privileged bootstrap with no Firestore binding; only after its immutable Worker ID is known should the provider condition and dedicated service-account impersonation binding be configured.

## Request contract

Initial endpoint: `POST /v1/stores/{storeId}/sales`.

Required:
- Firebase ID token in Authorization header.
- A client-generated, high-entropy idempotency/sale ID.
- Sale date/time and supported sale kind/currency.
- One or more line items with material ID, roll ID, quantity, and sale price.
- Explicit cash/credit payment mode and customer account identity when credit is used.

The Worker must validate all IDs, numeric bounds, supported fields, line count, distinct roll count, discount bounds, and payload size. It must load authoritative material/roll/customer data from Firestore; never trust client-supplied available quantity, cost, profit, margin, or customer balance. Reject external/non-stock lines unless a separately reviewed workflow is added.

## Atomic write boundary

One Firestore transaction must contain all writes required for a successful sale:
- sale header and invoice lines;
- immutable outbound stock movements;
- canonical roll/material stock state updates using the shared serialization contract;
- private sale-finance/cost records, never returned to the employee;
- customer account balance and immutable account entry for credit sales;
- idempotency result/marker.

The transaction must read all relevant documents before writing. A repeated idempotency key must return the original outcome without duplicating stock movements, invoice rows, or account entries.

Do not copy the experimental nested-roll-guard planner into production as-is. The deployed sale adapter derives balances from `roll.open + immutable movements`, is manager-only, and currently performs movement-history discovery outside the transaction. The experimental employee planner emits candidate roll guard fields and is not a Firestore adapter. Neither is a drop-in implementation for this Worker.

## Concurrency contract — blocking requirement

All canonical stock writers for a material must participate in the same per-material serialization mechanism inside their Firestore transactions. This includes:
- direct employee sale;
- manager sale and sale reversal/restore;
- purchase and opening stocktake;
- manual stock in/out/adjustment;
- warehouse transfer;
- roll/material creation, archive, or other balance-changing operations.

A movement query performed before the transaction is not a lock and cannot prove history completeness. The existing private material finance document is a candidate shared transaction document, but it is not yet proven that every writer reads and writes it. Do not enable this Worker until every writer is audited and joins the same contract, and concurrency tests cover sale-vs-sale, sale-vs-purchase, sale-vs-adjustment, transfer-vs-sale, reversal-vs-sale, idempotent retry, and stale/incomplete history.

Do not add `employeeStockBalances` or another parallel stock ledger.

## Data confidentiality and response

- Employee may read only the published employee catalogue and the outcome of their own sale.
- Never return purchase cost, private finance documents, gross margin, profit, or manager-only inventory metadata.
- Audit actor uid, store id, sale id, timestamp, and relevant price-edit/audit references.
- Enforce CORS allowlist, JSON content type, request-size limits, rate limits, and generic external error messages. Keep detailed errors in protected server logs without secrets or financial payload leakage.
- No service-account credentials, private keys, Firebase tokens, or customer financial details in source control or browser storage.

## Platform constraints and cost gate

Cloudflare Workers Free currently documents 100,000 requests/day and a 10 ms CPU-time limit per request. Network wait time is not CPU time, but RSA verification, payload validation, and transaction orchestration must be measured under realistic load. Keep the first implementation small and measure CPU usage. Do not upgrade the Cloudflare plan or enable Firebase Blaze without the user's explicit approval.

Cloudflare secrets are suitable for sensitive values if any are later required; however, the preferred Google federation design avoids a long-lived service-account JSON key.

## Repository findings at design time

- `firebase.json` defines Firebase Hosting only; no Firestore rules deployment target is configured there.
- No Cloudflare Worker runtime/deployment manifest or Worker entrypoint exists in the inspected repository snapshot.
- `workers/employee-gateway/src/stores-production-employee-direct-sale-plan.mjs` is a pure experimental planner, not connected to Firestore or the employee UI.
- `workers/employee-gateway/src/stores-production-deployed-sale.mjs` is manager-only and uses the deployed nested schema; it must not be made employee-accessible by merely changing its role check.
- Candidate Firestore rules currently reserve canonical sale, movement, and roll writes for managers. The Worker will use server IAM credentials, so it must perform its own strict authorization checks; it must not depend on browser Security Rules to protect the server credential.
- The employee startup currently does not load a direct-sale Firestore adapter and still blocks the sale/catalog flow.

## Delivery sequence

1. Add a minimal Worker scaffold and pure unit tests on the development branch only; no secrets, no account binding, no deployment.
2. Implement and test Firebase ID-token verification and current active employee membership lookup.
3. Implement Firestore REST transaction adapter using Cloudflare Google federation; test with a non-production/demo project or isolated emulator-compatible adapter first.
4. Resolve the shared per-material serialization contract and migrate every stock writer before enabling any sale write.
5. Implement atomic sale + customer-credit + private-finance + idempotency transaction and security tests.
6. Connect the employee UI to the Worker; test employee and manager roles, stale tokens, revoked/inactive membership, oversell, duplicate retries, concurrent stock writers, cash and credit sales.
7. Review production rules/IAM and staging results. Production configuration, deployment, PR merge, Firebase rule changes, or plan upgrades require separate explicit approval.

## References

- Firebase ID token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- Cloudflare Google Cloud federation: https://developers.cloudflare.com/workers/configuration/federated-credentials/google-cloud/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Google Workload Identity Federation: https://cloud.google.com/iam/docs/workload-identity-federation
