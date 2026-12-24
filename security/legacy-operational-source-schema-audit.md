# Legacy operational source schema audit

Status: source-schema inventory only. No production code, rules, or legacy records changed.

Reviewed source files on `main`:
- `js/measurement-app.js` at `a85d81589af7c06836b62167bf837c995eb44c83`
- `js/firebase-sync.js` at `5271b3590319922b79f258e60228aa3759af6566`

## Current storage boundary

`firebase-sync.js` synchronizes these legacy collections under `users/{uid}`:
`jobs`, `fabs`, `cats`, `whs`, `whf`, `inv`, `invg`, `stk`, `stkg`, `mov`, `sal`, `pur`.

The application currently stores inventory, movements, sales, customer-account events, and financial purchase data together in legacy arrays and synchronizes them as whole documents/records. This is not a safe employee read boundary by itself.

## Observed sale record shape

The sale-save routine constructs a record with:
- Header: `d`, `cust`, `phone`, `kind`, `currency`, `disc`, `paid`, `note`, `void`.
- Line array: `mid`, `rid`, `name`, `num`, `roll`, `external`, `q`, `p`, `c`.
- Record identity/number/time: `id`, `no`, `ts`.
- Optional price history: `priceEdits[]` with `lineIndex`, `item`, `oldPrice`, `newPrice`, `at`.

The line-level `c` is purchase cost and must never enter an employee-readable projection. Sale price `p`, quantity, item identity, invoice header and price-edit history are operationally required. The exact policy for who may edit price history must remain aligned with the agreed employee capability.

Source locations: `skSaleSave`, approximately lines 2392–2439.

## Observed inventory and roll shape

Material records include:
- `id`, `gid`, `name`, `num`, `warehouse`, `open`, `buy`, `ws`, `rt`, `min`, `rolls[]`, and optional `external`.
- Roll records include `id`, `name`, `open`, `warehouse`, and `buy`.

`buy` at both material and roll level is purchase-cost data. `ws` and `rt` are wholesale/retail sale prices and are operationally needed. Inventory projections must split cost data from the employee-visible material/roll projection without dropping roll identity, warehouse, opening quantity, or stock semantics.

Source locations: `skMatSave` and `skEnsureRolls`, approximately lines 1812–1847 and 2124–2150; `skIn`, approximately lines 2211–2218.

## Observed movement shape

Movement records created by the current application contain:
- `id`, `mid`, `rid`, `t`, `q`, `ts`, `d`, `note`.

Purchase invoice processing also creates inbound movements with these fields. Supplier names and purchase costs are stored in purchase records and purchase lines, not required in the movement record itself.

Source locations: `skAddMov` around line 2207 and `skPurchaseSave` around lines 2184–2205.

## Observed purchase shape — manager-only

Purchase headers contain `id`, `no`, `supplier`, `d`, `notes`, `ts`, `lines[]`. Purchase lines contain `mid`, `rid`, `gid`, `groupName`, `name`, `q`, `buy`, `warehouse`. This entire collection must remain manager-only.

## Customer account identity vs financial ledger

The current `sal` array also contains special records:
- `customerAccount`: identity fields `id`, `type`, `customerKey`, `cust`, `phone`, `d`, `ts`.
- `customerOpeningBalance`: adds `currency`, `amount`, `note` and is financial.
- `customerPayment`: adds `currency`, `amount`, `note` and is financial.
- `customerAccountDeleted`: identity/tombstone metadata.

The shared customer picker should receive identity-only documents. Opening balances, payments, and calculated balances must stay in manager-only finance/ledger storage. The existing `sal` array is mixed and cannot be exposed as-is.

Source locations: `skAccountSaveNew`, `skAccountSaveOpening`, `skAccountSavePayment`, and `skAccountDelete`, approximately lines 2572–2625.

## Important read-boundary finding

Firestore Rules cannot recursively inspect arbitrary nested maps/lists. A top-level forbidden-key check does not prove that a document contains no nested financial values. The employee-facing collections therefore need exact, flat, allow-listed document schemas (and independently validated child documents), not merely a denylist of known financial field names.

The current candidate rules now also check known direct financial fields during reads, and customer identity reads enforce the identity-only field set. This is a partial hardening step, not approval for runtime integration. Nested/unknown fields and complete exact schemas still need adversarial emulator coverage.

## Decision

Not approved for employee runtime integration yet. Do not connect the candidate rules to production, do not change the existing `users/{uid}` synchronization, and do not migrate or rewrite legacy data until exact employee projections, manager-only finance storage, and emulator tests are complete.
