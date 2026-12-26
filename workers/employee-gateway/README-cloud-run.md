# Employee Gateway — Google Cloud Run preparation

This directory has a Node.js 20+ HTTP entrypoint suitable for Cloud Run source deployment.

- Buildpack entrypoint: npm start
- Health check: GET /healthz
- API handler: src/http-handler.mjs
- No Cloudflare runtime or Wrangler configuration is required.

## Required runtime configuration

Set these Cloud Run environment variables only after the non-production project and owner/workspace identifiers have been verified:

- APP_ORIGIN: exact deployed app origin, including scheme.
- FIREBASE_PROJECT_ID: Firebase project ID.
- FIREBASE_WEB_API_KEY: Firebase web API key (prefer Secret Manager).
- OWNER_UID: configured manager/owner UID.
- WORKSPACE_ID: configured employee workspace ID.

The runtime service account must receive only the minimum Firestore access required (initial evaluation: roles/datastore.user on the intended Firebase/Google Cloud project). Enable the Firestore API and ensure the Firebase project uses the expected database.

The gateway currently obtains a Google access token by signing a service-account assertion. For Cloud Run, the preferred final setup is to use the attached runtime service account and metadata-server credentials; do not put a service-account JSON key, private key, or access token in the repository, browser bundle, or chat.

## Not ready for deployment

This is deployment plumbing only. Do not deploy or enable employee operations yet. The existing integration audits still block production:

1. The manager app's legacy writes are mutation-first and upload asynchronously; they are not routed through the same server transaction/revision protocol.
2. A reliable manager sync lease publisher is not implemented.
3. The invoice counter initialization/migration is not implemented.
4. There is no verified non-production Firebase project with copied test data for Firestore integration tests.
5. The browser sale UI is not yet wired to this gateway end-to-end.

Before deployment, create a dedicated staging Firebase project, use a dedicated least-privilege runtime service account, store the Firebase API key in Secret Manager, and run the complete transaction/concurrency/privacy test matrix. Never test against the live store.

## Deployment is intentionally manual

No Cloud Run service has been created or deployed by this change. Deployment requires a deliberate project/region/service-account choice and explicit owner approval. Do not use production OWNER_UID or enable the gateway until all gates above pass.
