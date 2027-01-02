# Stock cutover entry-point trace — 2027-01-02

## Confirmed entry-point routing on the development branch

The current authenticated main app does not load `roll-cut-preview/js/measurement-app.js` through
`js/secure-startup.js`:

- Main manager startup loads `js/measurement-utils.js`, `js/manager-app.js`, customer-account,
  manager sales, request, and price-reconciliation modules.
- Employee startup loads `js/employee-app.js` and the employee request/price modules.
- Warehouse-mode startup loads `khushfa-wh-sales.js`.

Separately, `roll-cut-preview/index.html` directly loads its local photo-store, measurement utilities,
inventory core, sales core, currency/account UI, and `js/measurement-app.js`. It is a distinct legacy
curtains/roller page, not the authenticated main manager/employee startup path identified above.

## Definite finding for the standalone legacy page

The standalone `roll-cut-preview/index.html` contains no assignment to
`window.KHUSHFA_STOCK_LEDGER_CUTOVER`. The only inspected consumer in
`measurement-app.js` branches to `skPurchaseSaveLegacy()` unless the flag is exactly `true`.
Therefore, when that standalone page runs without an externally injected flag, the local-only purchase
fallback is active. The repository search and page source inspection did not find such an injection
for this entry point.

The same standalone page directly runs `skEnsureRolls()` at module startup. That function mutates
material/roll identities and rewrites local movement and invoice references before saving the local
arrays. It is not a cloud transaction.

## Scope distinction

This finding must not be generalized to the authenticated main manager or employee application: their
startup routes load different application modules. It also does not establish whether users still open
the standalone legacy page through bookmarks, installed shortcuts, or external links. That usage remains
unknown and must be considered before retiring or blocking the page.

## Safe next action

Do not set the cutover flag blindly in the standalone page: doing so would switch purchases to
`__ksPurchaseAtomic`, but the legacy page's bridge wiring and the rest of its stock schema have not
been proven to match the canonical deployed services.

Before enabling any cloud stock writes from this page:
1. Decide whether the standalone legacy page is still an intended entry point.
2. If retired, make it explicitly read-only/redirect-only after confirming no active workflow depends on it.
3. If retained, remove the startup identity rewrite and replace local purchase/import/movement writes with
   fully wired atomic bridges; missing bridges must block the action.
4. Test each entry point independently, then verify all stock writers share the per-material transaction
   coordinator.

## Non-claims

This trace is source-level only. It does not show which URL users currently access, which page is installed,
or whether the live Hosting deployment matches this branch. No app behavior, production data, Firebase
rules, or deployment was changed. No tests or Emulator runs were performed.
