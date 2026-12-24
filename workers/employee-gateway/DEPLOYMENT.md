# Employee Gateway deployment

This Worker is intentionally not deployed by the GitHub Pages workflow.

## Cloudflare Worker configuration

The adjacent `wrangler.toml` defines the Worker entry point. Before deploying,
configure these non-secret Worker variables in the Cloudflare dashboard:

- `APP_ORIGIN`: the exact deployed application origin, including scheme.
- `FIREBASE_PROJECT_ID`: `khushfa-textile`.
- `OWNER_UID`: the Firebase Authentication UID of the store owner.
- `WORKSPACE_ID`: the configured Employee V1 workspace identifier.

Add these values as Worker secrets (never commit them):

- `FIREBASE_WEB_API_KEY`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`: the service-account private key PEM.

The service account must have only the Firestore access required by the
Employee Gateway. Do not paste credentials into GitHub issues, pull requests,
or chat.

## Deploying

From this directory, after signing in to the intended Cloudflare account and
reviewing all variables and secrets:

```sh
npx wrangler whoami
npx wrangler deploy
```

Cloudflare will assign the `workers.dev` hostname. Record the actual HTTPS
URL and configure the application gateway URL separately; do not guess it.

## Important readiness limitation

A deployed Worker alone does not complete Employee V1. The trusted owner-sync
lease publisher and manager UI integration must be implemented and tested
before enabling employee writes. Do not enable the gateway or change Firestore
rules as a shortcut. Keep employee writes fail-closed until that work is done.
