# Hosting exposure and legacy stock page isolation — 2027-01-02

## Findings from the development branch

1. The primary `firebase.json` sets Hosting `public` to `.`. Its ignore list excludes dotfiles and
   `node_modules`, but does not exclude `roll-cut-preview/**`.
2. Therefore, a normal Hosting deployment using the primary config would include the
   `roll-cut-preview/index.html` path as a public static asset, unless deployment packaging or hosting
   configuration outside this repository changes that behavior.
3. `firebase.roll-cut-preview.json` separately sets `public` to `roll-cut-preview`.
   The `.github/workflows/roll-cut-preview.yml` workflow deploys that isolated content to a temporary
   Hosting preview channel named `roll-cut-test` with a seven-day expiry.
4. The isolation test only verifies that `roll-cut-test.html` and its harness do not load Firebase/auth
   and do not use browser storage/network APIs. It does not prove that the legacy
   `roll-cut-preview/index.html` page is excluded from the primary Hosting site.
5. The repository's only HTML files are `index.html`, `khushfa-wh-sales.html`,
   `roll-cut-preview/index.html`, and `roll-cut-test.html`. The authenticated root and warehouse pages
   use secure startup; the standalone legacy preview page directly loads its own measurement app.

## Risk interpretation

The standalone page is distinct from the current authenticated manager/employee routes, but it is not
proven isolated from the primary Hosting artifact. With the root Hosting public directory set to `.`,
the legacy page is potentially addressable under the main site's static path after a deployment.

This is a source/configuration conclusion only. It does not prove that the current live Hosting release
contains the page, that users access it, or that the production release matches this branch.

## Recommended safe remediation sequence

- First establish whether the legacy page is intentionally retained for any workflow.
- If it is not retained, exclude `roll-cut-preview/**` from the primary Hosting deployment and keep its
  temporary test channel separate; do not delete or redirect it until its use is confirmed.
- If it is retained, treat it as an independent legacy application: remove startup stock identity
  mutation, block local-only purchase writes, and wire every stock mutation to the validated atomic
  service before allowing operational use.
- Add a test that checks the primary Hosting ignore/exclusion policy, as well as the isolated preview
  tests.

## Non-claims

No Firebase deployment, production Hosting change, Firestore rule change, or live-site inspection was
performed. No test suite was run in this work. This document records static repository evidence only.
