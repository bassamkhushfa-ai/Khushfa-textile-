# Sale API prototype (Cloudflare Workers)

This is an isolated prototype. It is not wired into the Khushfa app and must not be deployed or pointed at the production Firebase project yet.

## Why this branch exists

Firestore Security Rules evaluation repeatedly exceeded the 1,000-expression budget when a sale validated multiple invoice lines and stock partitions. This prototype moves the multi-document validation into a trusted Worker and uses the Firestore REST transaction API with update-time preconditions. The Worker authenticates the Firebase ID token, checks the employee membership record, validates prices/quantities/deductions, and commits the sale plus all affected stock partition documents atomically.

## Runtime configuration

Secrets / variables required for a later staging deployment:

- `FIREBASE_PROJECT_ID`: a dedicated non-production Firebase project ID.
- `FIREBASE_WEB_API_KEY`: that project's Firebase Web API key (used only for Firebase Auth token lookup).
- `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`: a dedicated service account restricted to the staging project and granted only the Firestore data access role needed by this API.
- `APP_ORIGIN`: exact allowed app origin for CORS.

Never commit service-account JSON or private keys. Do not reuse a production service-account key for this prototype. The Worker must be deployed to a staging project first.

## Endpoint

`POST /api/sales`

Headers: `Authorization: Bearer <Firebase ID token>`

Body schema (prototype):
- `workspaceId`: workspace document ID.
- `idempotencyKey`: unique client-generated key, 8-80 chars, letters/digits/_/-.
- `saleNo`: invoice number.
- `gross`, `discount`, `total`: non-negative numbers, total = gross - discount.
- `lines`: 1-4 lines with `itemId`, `rollId`, `partitionId`, `quantity`, `price`.
- `deductions`: 1-4 aggregated roll deductions. Each has `partitionId`, `rollId`, `quantity`.

The service verifies that line totals match gross; each line price must equal the item's stored wholesale or retail price; each roll must exist beneath the selected inventory item and its warehouse must match the selected stock partition; and each deduction must exactly match the summed line quantities for the same partition and roll. It rejects duplicate roll deductions and more than two stock partitions.

## Stock document contract

`workspaces/{workspaceId}/stockPartitions/{partitionId}`:
`{ warehouse: string, balances: { [rollId]: number }, lastSaleId: string }`

The sale is written to:
`workspaces/{workspaceId}/sales/{saleId}`

The Worker reads membership and all touched stock documents in a Firestore transaction, then commits stock updates and the sale document together. Each stock update uses the document's observed `updateTime`; the sale uses an `exists:false` precondition. A conflict is rejected rather than silently overwriting newer stock.

## Current limitations

- Prototype only; not deployed, not connected to the live app, and not tested against the user's real Firebase data.
- It assumes the partition schema above already exists. No migration from the current legacy inventory is included.
- It handles sales only; purchase intake, stock transfers, refunds, customer credit, and owner reporting require separate endpoints and tests.
- The Worker uses a service account, so IAM scope, secret storage, token verification, audit logging, rate limiting, and staging validation are release blockers.
- Cloudflare Workers Free has usage limits and availability/terms can change. Confirm current limits before relying on it operationally.
- Firestore Security Rules do not protect writes made by this service account. The Worker is therefore a critical trusted component; clients must not receive its credentials.

## Safety gate

Do not merge this branch, change Firebase rules, migrate data, create production secrets, or deploy to production until staging tests pass and the owner explicitly approves the rollout.
