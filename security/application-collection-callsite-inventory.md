# Application collection call-site inventory

Status: static inspection of `js/measurement-app.js` on `main`, cross-checked against `js/firebase-sync.js`. No application/runtime files or production resources were changed.

## Collection ownership and local persistence

| Snapshot key | Local source in measurement app | Persistence trigger / writer | Sync treatment today |
|---|---|---|---|
| `jobs` | `store.jobs` object map | `persist()` writes `khushfa-jobs-v1`; invokes `window.__ks()` | Object-map records pushed to `users/{uid}/jobs`; job photo arrays stripped. |
| `fabs` | `fabs` array | `fabPersist()` writes `khushfa-fab-v1`; invokes sync | Raw records pushed to `users/{uid}/fabs`. |
| `cats` | `cats` array | `ledSave(LED.cat)`, key `khushfa-cat-v1` | Raw records pushed to `users/{uid}/cats`. |
| `whs` | `whs` array | `ledSave(LED.wh)`, key `khushfa-wh-v1` | Raw records pushed to `users/{uid}/whs`. |
| `whf` | `whf` array | `ledSave(LED.whf)`, key `khushfa-whf-v1` | Raw records pushed to `users/{uid}/whf`. |
| `inv` | `invs` array | `ledSave(LED.inv)`, key `khushfa-inv-v1` | Raw records pushed to `users/{uid}/inv`. |
| `invg` | `invg` array | `ledSave(LED.invg)`, key `khushfa-invg-v1` | Raw records pushed to `users/{uid}/invg`. |
| `stk` | `skMat` materials with embedded `rolls` | `LED.stk`, key `khushfa-stk-mat-v1`; stock/purchase/sale flows mutate materials and rolls | Raw material including embedded rolls and costs pushed to `users/{uid}/stk`. |
| `stkg` | `skGrp` groups | `LED.stkg`, key `khushfa-stk-grp-v1` | Raw records pushed to `users/{uid}/stkg`. |
| `mov` | `skMov` movements | `LED.mov`, key `khushfa-stk-mov-v1` | Raw movement records pushed to `users/{uid}/mov`. |
| `sal` | `skSal` mixed records | `LED.sal`, key `khushfa-stk-sal-v1`; invoice, void, price-edit and customer-account flows | Raw invoice lines, sale costs, price-edit history, account/opening/payment/deletion records pushed together to `users/{uid}/sal`. |
| `pur` | `skPur` purchase invoices | `LED.pur`, key `khushfa-stk-pur-v1` | Raw purchase invoices and line costs pushed to `users/{uid}/pur`. |

## Important writers and implicit mutations

- `KAPP.snap()` exports all twelve collections; `KAPP.applyRemote()` applies remote changes to local stores. This is the sync boundary.
- `ledSave` writes its array to localStorage and schedules sync. Inventory purchase, roll intake, movements, sales, voids, customer accounts, opening balances and payments all use this route.
- Startup migration helpers mutate data before user interaction: `skEnsureRolls()` normalizes duplicate materials/roll IDs and rewrites movement/sale references; `skEnsureRollCosts()` backfills roll and historical sale-line cost snapshots from purchase/material costs. Currency migration also rewrites older sale/account values to USD using saved/current FX rules.
- Sale invoice editing writes `priceEdits` into `sal`; employees must retain the approved ability to edit sale prices, while purchase costs and profit stay manager-only.
- The `sal` array is polymorphic: sales (including roller jobs) and customer account, opening balance, payment, and deletion tombstone records coexist.
- `stk` material records embed `rolls`; the proposed store model splits these into separately authorized documents. That split requires stable roll IDs and reference rewriting only in a controlled migration, not in this prototype.

## Other local persistence requiring identity review

- Measurement/job data: `khushfa-jobs-v1`.
- Fabrics: `khushfa-fab-v1`.
- Catalog and warehouse keys: `khushfa-cat-v1`, `khushfa-wh-v1`, `khushfa-whf-v1`, `khushfa-inv-v1`, `khushfa-invg-v1`.
- Inventory keys: `khushfa-stk-mat-v1`, `khushfa-stk-grp-v1`, `khushfa-stk-mov-v1`, `khushfa-stk-sal-v1`, `khushfa-stk-pur-v1`.
- Sync metadata and conflict cache: `khushfa-sync-meta`, `khushfa-sync-conflicts`.
- Photo data is stored separately through `KhushfaPhotoStore` / IndexedDB and is not included in the sync payload; job sync strips photo arrays. A future shared-store photo design needs explicit access control and must not mix employee/manager caches.

## Security conclusions

1. Current sync writes raw `stk`, `sal`, and `pur` data, so it is not suitable for employee access.
2. Finance separation must happen before serialization and must be enforced again by Firestore Rules. Hiding fields in the UI is insufficient.
3. Manager/employee local data isolation is broader than sync metadata: all local collection keys and the IndexedDB photo store need an identity/store boundary plan.
4. Existing startup migration helpers can write to local storage during app boot; they must not run against a partially loaded or wrong-identity dataset.
5. The employee-safe sale path must preserve sale price and price-edit history without exposing line cost, purchase price, purchase invoices, or profit.
6. No source collection can be declared fully mapped until all modules and HTML-loaded scripts are traced; this inventory covers the principal measurement/accounting module only.

## Next gate

Build a non-persistent, injected local-store adapter contract and tests that model all twelve collection shapes, mixed `sal` records, embedded rolls, startup normalization, price edits, photos, and identity switching. Do not connect it to live localStorage, IndexedDB, Firestore, or the deployed app yet.
