# Firestore candidate rules audit — follow-up

Status: development candidate only. Production rules have not been changed.

## Corrections applied in this revision

- Active membership now requires a verified Firebase Auth email on each rules evaluation, not only when the invitation is accepted.
- Movement writes reject the known purchase-cost and profit field aliases.
- Customer-account writes retain the operational customer balance field, while rejecting the known sale-finance/profit fields.
- Emulator tests cover these denials and the unverified-active-member case.

## Remaining security blockers — do not deploy

1. **Nested finance fields:** current field checks inspect top-level document keys. A nested object such as `supplier: { amount: ... }` or a nested line map may evade these rules unless its exact schema is explicitly checked. The client projection guard is not a substitute.
2. **Schema allowlists are not yet authoritative:** legacy field names are abbreviated in parts of the existing app. The candidate deny-lists are incomplete until every actual write shape and alias is inventoried.
3. **Customer-account privacy:** customer balances are intentionally available to active employees for operational credit sales, but this needs confirmation against the intended employee workflow and a field-by-field schema review.
4. **Read authorization is document-level:** Firestore Rules do not redact selected fields. Any financial field stored in a readable shared document is exposed to employees.
5. **Manager bootstrap:** the first manager membership still requires a trusted, manual administrative bootstrap. The client cannot create its own manager role.

## Required before any production integration

- Inventory every Firestore write/read callsite and exact payload schema from the running app.
- Decide which customer-account fields employees may read/write.
- Move confidential financial fields into manager-only documents; keep shared documents free of them.
- Use strict field allowlists or explicit validation for each known nested structure; test malicious nested payloads in the emulator.
- Verify invitation lifecycle, manager bootstrap, and membership deactivation end-to-end.
- Only then plan a separate, approved runtime integration and migration. Existing `users/{uid}` data remains untouched.
