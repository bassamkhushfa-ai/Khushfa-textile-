# Invoice movement-link and price-edit audit contract

Status: implementation contract only. No runtime code or Firestore rules are modified.

## 1. Stock-backed invoice line contract

The current manager sale adapter writes line documents with `mid`, `rid`, `name`, `q`, `p`, and optional display fields. It does not currently write `movementId`.

The employee direct-sale planner does emit `movementId` on each line. For repeated lines on the same material/roll, those lines intentionally share one movement whose quantity is the sum of their line quantities. The manager and employee paths must converge on this same contract.

Required canonical fields for a stock-backed line:

- `mid`: material document ID.
- `rid`: nested roll document ID.
- `q`: positive line quantity.
- `p`: positive sale price.
- `movementId`: deterministic ID of the single aggregate outbound movement for this material/roll within this invoice.
- `external`: exactly false for warehouse-backed stock sales.

Required movement fields:

- `id`, `mid`, `rid`, `t: "out"`, positive aggregate `q`, `ts`, `d`, `saleId`.

For each distinct `mid|rid` in an invoice, exactly one outbound movement must exist. All lines for that key must reference the same movement ID, and movement quantity must equal the sum of those lines' quantities. A movement must not be shared across invoices or across different roll keys.

The invoice, all nested lines, all aggregate movements, all affected nested roll guard updates, private cost updates, and private finance data must be written in one transaction. Employee writes must not include private cost or profit documents; the trusted server path must calculate and write those without returning them to the employee.

## 2. Firestore rule validation strategy

A line create rule must not compare movement quantity with a single line quantity, because repeated invoice lines share one aggregate movement. The bounded validator should:

1. Validate line schema and require `movementId`.
2. Use `getAfter` to confirm the movement exists and matches `id/mid/rid/saleId/t`.
3. Confirm that the referenced movement ID is the only movement assigned to that roll key in the bounded invoice line set.
4. Validate aggregate quantity using a deterministic server-authored aggregate contract (or a trusted transaction operation document containing the exact per-roll aggregates).
5. Confirm the post-transaction roll guard's `lastMovementId`, `revision`, and `available` correspond to that movement.
6. Reject extra, unreferenced, cross-invoice, or duplicate movements.

Firestore Rules cannot query an arbitrary subcollection from within a rule. Do not claim that a rule can sum an unbounded set of invoice lines. Keep the maximum invoice lines and distinct rolls bounded, or store a strict aggregate operation document that can be validated with `getAfter`.

## 3. Price-edit audit gap

The current price-edit planner emits this audit payload:
`lineIndex, item, oldPrice, newPrice, at`.
It omits `saleId` and `lineId`. The service writes it under `sales/{saleId}/priceEdits/{editId}`, but the document itself cannot independently prove which exact nested line was changed.

Required audit payload:

- `id`: exact audit document ID.
- `saleId`: exact parent sale ID.
- `lineId`: exact nested line document ID.
- `lineIndex`: informational position at edit time.
- `item`: bounded display snapshot.
- `oldPrice` and `newPrice`: finite bounded numbers, with new price positive and different from old price.
- `at`: server timestamp.
- `actorUid`: authenticated actor UID.

The line update and immutable audit creation must occur in the same transaction. Rules should use `getAfter` to verify the new line price equals audit.newPrice and `get` to verify the old line price equals audit.oldPrice. The audit must be create-only and strict-schema. Do not trust `lineIndex` as the primary line identity; use `lineId`.

If the audit schema is extended, update planner, adapter, unit tests, emulator rules tests, and any audit readers together. Until then, do not claim that Firestore rules can bind an audit to an exact line with the current payload.

## 4. Reversal contract mismatch

The candidate rules require a `saleStateOperations/{operationId}` document, `stateOperationId` on the sale header, and operation-linked movement fields `operationId/reason`. The deployed reversal adapter currently writes operation movements without those fields, does not create a sale-state operation document, and updates only `void`.

Do not permit reversal under those candidate rules until the adapter and rules are migrated together. Preserve immutable movement IDs and all-or-nothing multi-roll state transitions.

## 5. Test matrix

- Single-line sale: line movementId equals the only aggregate movement ID.
- Multiple lines on one roll: shared movementId and aggregate quantity equals exact sum.
- Multiple rolls: one movement and one guard transition per distinct roll.
- Different invoices: no movementId reuse or cross-invoice linkage.
- Missing/wrong movementId, wrong material/roll, wrong saleId, wrong direction, wrong aggregate quantity: zero writes.
- Extra movement not referenced by a line: rejected.
- Guard lastMovementId/revision/available mismatch: rejected.
- Price edit: audit saleId/lineId/actorUid and old/new price match the exact before/after line.
- Audit duplicate, missing audit, mismatched audit, void invoice, invalid actor: zero writes.
- Employee cannot write purchase, transfer, manual movement, opening stock, private finance, or private cost documents.

## Release gate

This contract is not a production rules file. Coordinate it with all stock writers, sale/reversal adapters, and emulator tests. Do not merge, deploy, or change production Firestore rules until the complete suite passes on the exact candidate commit and the user explicitly approves release.
