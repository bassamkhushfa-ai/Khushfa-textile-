# Cloudflare Turnstile and Firebase login integration audit — 2027-01-02

## Scope and evidence

Repository: `bassamkhushfa-ai/Khushfa-textile-`
Branch: `feature/employee-spark-sale-requests-clean`
Reviewed commit: `6fb101680d664189f66af8791310b29750e6b450`

This is a static source review only. No Cloudflare widget, Worker, Firebase setting, Hosting release, Firestore rule, or production data was changed.

## Confirmed current login path

1. The root `index.html` contains the KHUSHFA login gate with email and password fields.
2. The page loads `js/secure-startup.js`.
3. `secure-startup.js` dynamically loads Firebase App, Auth, and Firestore SDK modules from Firebase's CDN.
4. The form submit handler calls Firebase Auth `signInWithEmailAndPassword` directly in the browser.
5. The application then checks verified email and active manager/employee membership before loading the corresponding app.
6. No Turnstile script, widget container, challenge token, `siteverify` call, or Turnstile Worker endpoint was found in the reviewed login source.
7. The current Cloudflare Worker source in this branch is a non-privileged bootstrap scaffold only. It has no Turnstile verification endpoint, no secrets, and no Firebase/Google credentials.

## Important security distinction

Adding a Turnstile widget to the browser is not, by itself, server-side enforcement. A browser-only check can be bypassed by a client that calls Firebase Authentication directly. A real verification design must send the short-lived Turnstile response token to a trusted server endpoint and validate it with Cloudflare Siteverify using a secret held only on the server.

Even after server-side Siteverify succeeds, the team must decide what protection is actually required:
- UI-level bot friction before the normal Firebase sign-in call; or
- enforcement that cannot be bypassed by calling Firebase Authentication directly.

These are different security guarantees. Do not describe the first as full login-endpoint protection.

## Safe implementation gates

1. Confirm the exact production hostname(s) that should be allowed by the widget. The known Firebase Hosting hostname is `khushfa-textile.web.app`; confirm whether any custom domain is also in use before creating the widget.
2. Decide the intended protection level above.
3. Design a minimal Worker verification endpoint with strict hostname/action validation, token size and request limits, CORS allowlist, rate limits, and fail-closed behavior. Keep the Turnstile secret in a Worker secret, never in browser code or Git.
4. Keep the Firebase email/password and invitation flows working, including clear Arabic error handling and keyboard/mobile usability.
5. Test valid, invalid, expired, replayed, missing, and wrong-hostname tokens, plus Firebase sign-in failure and network failure.
6. Only after review, create the Turnstile widget and configure its exact site key/secret. The secret must be added through Cloudflare's secret management, not committed to Git.
7. Deploy a preview/staging Worker and test it. Do not deploy to production or publish a new Firebase Hosting release without explicit approval.

## Current conclusion

The empty Turnstile widget list is consistent with the repository source: this login page has not yet been integrated with Turnstile. The existing Cloudflare bootstrap scaffold is not sufficient to verify Turnstile tokens. Creating a widget now, before agreeing on the hostname and enforcement model, risks generating credentials that the app cannot use safely.

No implementation or production change is authorized by this audit.
