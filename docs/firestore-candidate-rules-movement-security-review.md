# Firestore candidate-rules security review: movement and reversal invariants

Status: rolling review record. The candidate-rule changes recorded below affect only the development branch; no deployed rules, application services, or production data were changed.

Reviewed file: `security/firestore.stores-roll-balance-guard.rules`.

## Findings

### FSR-01 — Negative inbound quantities are accepted for existing rolls

**Status: addressed in the development candidate.** The movement validator now requires positive quantities for both `in` and `out`; signed non-zero `adj` remains allowed, and roll updates require a non-negative resulting balance. Emulator execution is still pending.

The movement create validator requires non-zero `q`, and requires positive `q` only when `t == "out"`. For an existing roll, `validMovementForRoll` applies `+q` to every non-out movement. Consequently an `in` movement with a negative quantity can decrease `available` while being classified as inbound.

Required correction:
- `in`: `q > 0`.
- `out`: `q > 0`.
- `adj`: explicitly permit a non-zero signed quantity, with the resulting available balance constrained to be non-negative.
- Keep the arithmetic in the roll transition consistent with these exact semantics.
- Add emulator tests proving negative inbound and negative outbound are denied, positive inbound/outbound work, and signed adjustment behaves as specified.

### FSR-02 — Reversal helper dereferences post-write documents before checking existence

**Status: addressed for the reviewed helpers in the development candidate.** Existence checks now precede the relevant `getAfter(...).data` reads. Emulator execution is still pending.

`stateMovementMatches`, `validSaleStateOperationCreate`, `validSaleStateHeaderUpdate`, and movement/roll helpers assign `getAfter(...).data` before their corresponding `existsAfter` checks. Missing documents can therefore cause evaluation errors rather than a clean false result, and the guard order is harder to audit.

Required correction:
- Check existence before dereferencing the document data in the boolean expression.
- Keep every referenced path derived from validated, bounded string IDs.
- Add tests for missing operation, missing sale, missing movement, and missing roll; each must be denied without depending on an incidental rules evaluation error.

### FSR-03 — Reversal movement IDs are not proven unique

**Status: addressed in the development candidate.** The bounded 1–4 ID list now explicitly compares each populated position against earlier positions to reject duplicates. Emulator execution is still pending.

The operation validator bounds `movementIds` to 1–4 and checks each referenced movement, but does not establish uniqueness. Duplicate IDs could satisfy multiple list positions while omitting a required distinct movement.

Required correction:
- Require unique movement IDs. If Rules cannot express the required uniqueness check reliably for the bounded list, use a strict deterministic operation schema and verify exact expected count/keys in the trusted transaction.
- Verify every expected roll transition maps to exactly one movement and that no movement ID is reused.
- Add duplicate-ID and missing-roll movement tests.

### FSR-04 — Reversal movement linkage is weaker than the roll transition contract

The state movement validator checks operation/sale/reason/direction and positive quantity, while the roll transition check checks the roll's lastMovementId/revision/available. The current predicates do not fully bind each operation movement to a declared descriptor for the intended material and roll identity, nor validate its quantity against the corresponding sale line or reversal aggregate. A generic positive quantity is insufficient to prove that the correct roll was reversed.

Required correction:
- Include a bounded list of strict movement descriptors in the operation document (movement ID, material ID, roll ID, quantity, direction).
- Verify each descriptor against the post-write movement and the before/after roll guard.
- Verify the sale belongs to the same store and the operation references the exact sale.
- Keep void/restore idempotency and state transition checks in the transaction.

### FSR-05 — Candidate rules still do not authorize employee direct sale or price-edit audit

The candidate rules remain manager-only for sale header, sale lines, movement creation, and roll updates. The line schema does not include `movementId`. There is no nested `sales/{saleId}/priceEdits/{editId}` match. The final deny-all therefore blocks that audit path.

Required correction:
- Do not simply broaden these writes to all active employees.
- Add a narrowly scoped trusted employee sale contract that validates employee membership, verified identity, bounded line schema, movement-to-line linkage, roll guard transition, and no private finance writes from the employee client.
- Add a create-only strict nested price-edit audit rule and bind it to the exact changed line using `lineId`, old/new price, sale ID, and actor UID.
- Preserve manager-only access to purchase cost, profit, stock adjustments, purchases, transfers, and opening stocktake.

## Required emulator matrix

1. Existing roll: inbound positive accepted; inbound negative denied.
2. Existing roll: outbound positive accepted; outbound negative denied.
3. Adjustment: positive and negative accepted only when resulting balance remains non-negative; zero denied.
4. Every missing referenced document case denied cleanly.
5. Duplicate reversal movement IDs denied.
6. Wrong material/roll/sale/operation/reason/direction/quantity linkage denied.
7. Reversal with stale revision, incorrect lastMovementId, negative resulting balance, or duplicate operation denied.
8. Employee direct sale remains denied until the complete employee contract is implemented.
9. Employee writes to private finance, cost, purchase, transfer, opening stocktake, and manual movement remain denied.
10. Price edit without matching nested immutable audit is denied; mismatched old/new price, line ID, sale ID, or actor is denied.

## Release boundary

These findings concern the development candidate file only. They are not evidence that the deployed production rules have these exact defects, and they are not permission to deploy the candidate file. The production rules source is not present in the repository's deployment configuration. Do not deploy, merge, or alter production rules until the authoritative production rules are reconciled, all stock writers share the same atomic guard contract, and the complete emulator suite passes on the exact commit with explicit owner approval.
