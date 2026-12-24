# Employee Firestore schema audit — source-grounded findings

Status: static source audit only, branch prototype documentation. No production data was read or changed. No runtime, deployed rules, or legacy records were modified.

## Source inspected

- `js/measurement-app.js` on `main`, blob `a85d81589af7c06836b62167bf837c995eb44c83`.
- Purchase draft/save/view functions around lines 2158–2201.
- Sale save and price-edit functions around lines 2289–2420.
- Existing candidate rules: `security/firestore.rules.candidate`.
- Existing emulator suite: `tests/firestore-rules.emulator.test.cjs`.

## Confirmed source record shapes

### Sales (legacy `sal` collection)

A saved sale header is currently a single object containing:
- Header fields: `d, cust, phone, kind, currency, disc, paid, note, void`.
- Embedded `lines` array. Each line contains `mid, rid, name, num, roll, external, q, p, c`.
- `c` is the historical purchase-cost snapshot and is financially private.
- When the user edits saved sale prices, the sale record also contains a `priceEdits` array. Each edit contains `lineIndex, item, oldPrice, newPrice, at`. These are sale-price audit values and must remain available to employees under the approved requirement.

The legacy `sal` collection is polymorphic: sales and customer-account/opening-balance/payment/deletion records coexist. It cannot safely be copied wholesale into a shared employee-readable collection.

### Purchases (legacy `pur` collection)

A purchase invoice contains:
- Header: `id, no, supplier, d, notes, ts`.
- Embedded `lines` array. Each line contains `mid, rid, gid, groupName, name, q, buy, warehouse`.
- `buy` is the purchase price and must remain manager-only.

Purchase save also updates material and roll records and emits an inventory movement. The purchase invoice itself must never be in an employee-readable collection.

### Inventory (legacy `stk` collection)

The inspected purchase and stock-intake code confirms:
- A material record has a `rolls` array.
- Each newly received roll contains `id, name, open, warehouse, buy`.
- The material itself also stores `buy`.
- Both material-level and roll-level `buy` are private purchase-cost data.
- The complete material schema and every mutation path still need a separate exhaustive inventory audit before an allowlist is safe.

## Security findings against the current candidate

1. The candidate rules reject top-level finance keys, but Firestore Rules do not automatically recurse through arbitrary maps and lists. The current emulator tests exercise top-level finance keys; they do not prove nested maps/lists are safe.
2. The candidate's `sales/{saleId}/lines/{lineId}` structure is a proposed normalized model, not the current legacy shape. The current sale object embeds `lines` and embeds private `c` in each line.
3. The current sale-price history is an embedded `priceEdits` array. If retained as a list of maps, each entry needs schema-specific validation; the present generic top-level key check does not validate each nested entry.
4. The proposed `inventory/{materialId}/rolls/{rollId}` structure differs from the current local snapshot, which embeds rolls and their `buy` costs in each material.
5. The candidate currently exposes `customerAccounts`, but legacy account events are mixed into `sal`. The precise account-record discriminator and fields have not yet been exhaustively audited. Keep this collection inaccessible until that mapping is complete.
6. A client-side projection validator is useful defense in depth, but cannot replace Rules validation because a modified client can bypass it.

## Required safe design before any employee data access

- Build an explicit, source-derived employee projection. Never send raw legacy `sal`, `stk`, or `pur` records to an employee-readable path.
- Split sale header, sale lines, and price-edit history into independently validated documents/subcollections. Preserve `p` and the approved price-edit history; exclude `c` from all employee-readable documents.
- Keep purchases and all purchase costs in manager-only documents. Keep material/roll purchase costs out of employee-readable inventory documents.
- Use explicit per-document `keys().hasOnly([...])` allowlists for each employee-readable schema. Avoid arbitrary nested maps/lists unless their exact structure is explicitly validated in Rules.
- Do not expose customer account records until all legacy `sal` record types and account fields have a reviewed mapping.
- Extend emulator tests with nested-map/list attack cases for every approved schema, plus positive tests for sale-price edits.
- Only after this design and tests pass should an isolated adapter prototype be considered. It must remain disconnected from production until separately approved.

## Gate status

**Not approved for runtime integration.** The current candidate rules are not yet a safe mapping of the actual legacy record shapes. This audit is a blocker report, not a claim that employee access is enabled. No migration, production rules change, merge, or deployment is authorized or performed.
