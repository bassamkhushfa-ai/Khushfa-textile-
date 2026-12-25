# Employee exact read-schema audit

Status: prototype rules hardening verified by Firestore Emulator on commit `64f5d0f302ee508287641901ea5ce4bb6a17e542`. A follow-up append-only price-history change and its tests are on this branch and awaiting CI. No production rules, runtime files, data, migration, merge, or deployment were changed.

## Employee-readable exact schemas

All employee-readable operational documents now use explicit `keys().hasOnly([...])` allowlists. Every permitted field is constrained to a scalar or null; nested maps and lists are rejected. Required identity fields are checked, and document IDs are bound to their payload IDs where applicable.

| Document | Permitted fields |
|---|---|
| Sale header | `id, no, ts, d, cust, customerKey, phone, kind, type, currency, disc, paid, note, void, rollerJobId` |
| Sale line | `mid, rid, name, num, roll, external, q, p` |
| Sale price edit | `lineIndex, item, oldPrice, newPrice, at` |
| Inventory material | `id, gid, name, num, warehouse, open, ws, rt, min, external` |
| Inventory roll | `id, name, open, warehouse` |
| Stock movement | `id, mid, rid, t, q, ts, d` |
| Customer identity | `id, customerKey, name, phone` |

Sale price edits are stored in their own subcollection and are append-only: members may create and read valid entries, but cannot update or delete existing history.

## Finance boundary

- Sale line purchase-cost snapshot `c` is excluded.
- Inventory and roll purchase-cost fields such as `buy` are excluded.
- Purchases, customer ledger data, opening balances, and private finance documents remain manager-only.
- Customer picker records expose identity only.
- Manager reads are intentionally preserved, including for historical or malformed operational documents. Employee reads fail closed for those documents.

## Emulator coverage

The suite verifies:
- Direct financial fields in manager-seeded documents are unreadable to employees.
- Nested maps, nested lists, and unknown fields are rejected across sales, sale lines, price history, inventory, rolls, movements, and customer identity.
- Manager reads remain available for those historical documents.
- Valid sale price history can be created/read, while prior entries cannot be rewritten or deleted.
- Employee access to purchases, private finance, and customer ledger remains denied.

## Remaining blockers before employee runtime integration

1. Run CI for the latest append-only price-history commit and retain a green emulator result.
2. Finish the source audit for the remaining legacy collections and all write call sites.
3. Build and test the actual store-scoped sync adapter and employee UI against these schemas.
4. Verify auth-first startup and manager/employee local-cache isolation.
5. Separately approve and test production rules, initial manager membership bootstrap, and migration/rollback. Do not deploy the candidate rules as-is.

This audit does not authorize runtime integration, production rule changes, migration, merge, or deployment.
