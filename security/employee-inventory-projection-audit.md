# Employee inventory projection audit

Status: prototype only; not connected to the production runtime and not a Firestore security boundary.

## Source-grounded fields

Reviewed the legacy inventory implementation in `js/measurement-app.js` on `main`:
- Material creation/save uses `id`, `gid`, `name`, `num`, `warehouse`, `open`, `buy`, `ws`, `rt`, and `min`.
- External order materials are marked with `external: true`, have an empty `rolls` array, and do not participate in stock balances.
- Roll records use `id`, `name`, `open`, `warehouse`; purchase flows also attach `buy` to rolls.
- `buy` on materials and rolls is private purchase-cost data and is deliberately omitted.
- `ws` and `rt` are wholesale and retail sale prices, and remain available to employees.
- Roll IDs, quantities, and warehouse assignments are preserved for operational sales and stock selection.

## Projection behavior

`js/employee-inventory-projection.js` copies only the explicit material and roll allowlists. Unknown keys and nested objects are dropped. Known allowlisted fields must be scalar; rolls must be an array of objects with IDs. The source snapshot is not mutated.

The legacy snapshot adapter now uses this projection for employee `stk` data. Manager finance continues to use the original source records in its separate manager-only projection.

## Boundaries and remaining work

- This does not change the live app, Firebase initialization, Firestore paths/rules, or stored data.
- It does not enable employee accounts or migrate legacy `users/{uid}` records.
- Firestore Rules must independently enforce membership, role, and private-field restrictions before any production integration.
- Other employee collections, including movements, groups, customer accounts, jobs, and photos, still need their own schema/privacy audits before exposure.
