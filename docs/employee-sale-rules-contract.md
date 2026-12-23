# Employee sale Firestore Rules contract (design draft)

Status: implemented in development-branch Firestore Rules; Emulator verification is pending. Nothing has been deployed to production Firebase or connected to the production app.

## Existing blockers confirmed by source review

The sale adapter and the development Rules now share this contract:
- sale kinds `rt` and `ws`;
- a header with `gross`, `discount`, `paid`, `total`, `operationId`, `payloadHash`, `lineCount`, `lineIds`, and `eventIds`;
- line documents that may be external (no item/roll/event reference);
- stock events with `kind: "sale"` and a negative `quantityDelta`;
- an operation receipt keyed by `operationId` and containing `saleId`.

The current rules instead expect `retail`/`wholesale`, a different header and line schema, positive `in`/`purchase` stock events, and a purchase-only receipt shape. The earlier placeholder validators did not match the adapter. The development branch now has separate sale-specific validators; purchase rules remain separate.

## Proposed exact employee sale schemas

These are the implemented development-branch allowlists; production permissions remain unchanged.

### Sale header: `workspaces/{workspaceId}/sales/{saleId}`

Required fields:
- `saleNo`: string
- `date`: string
- `kind`: exactly `rt` or `ws`
- `customerName`, `customerPhone`, `note`: strings (empty strings allowed)
- `gross`, `discount`, `paid`, `total`: nonnegative numbers
- `actorUid`: authenticated UID
- `createdAt`: timestamp
- `operationId`, `payloadHash`: strings
- `lineCount`: integer from 1 to 4
- `lineIds`: unique list, length exactly `lineCount`
- `eventIds`: unique list, length 0 to 4 (empty only when all lines are external)

No purchase cost, cost-per-line, profit, margin, customer-account balance, or private credit ledger fields may be present.

Arithmetic invariants:
- each line's `lineTotal` equals rounded `quantity * unitPrice`;
- `gross` equals the sum of all line totals;
- `total` equals `gross - discount`;
- `discount <= gross` and `paid <= total`.

### Sale line: `workspaces/{workspaceId}/sales/{saleId}/lines/{lineId}`

Common required fields:
- `itemName`, `quantity`, `unitPrice`, `lineTotal`, `external`, `actorUid`.

For an external line, `external == true` and no `itemId`, `rollId`, or `eventId` is permitted.

For an inventory line, `external == false` and all of `itemId`, `rollId`, and `eventId` are required. The referenced roll must be updated in the same transaction, and the referenced event must be the matching sale event.

### Sale stock event: `workspaces/{workspaceId}/stockEvents/{eventId}`

Required fields:
- `itemId`, `rollId`
- `kind == "sale"`
- `quantityDelta`: strictly negative
- `occurredAt`: timestamp
- `actorUid`: authenticated UID
- `saleId`, `operationId`: strings
- `lineIds`: unique nonempty list of inventory line IDs (not external line IDs)

The event must reference the sale header created in the same transaction, and every listed line must reference this event, the same item and roll, and the same sale.

### Operation receipt: `workspaces/{workspaceId}/operationReceipts/{operationId}`

Sale receipt fields:
- `operationId`, `saleId`, `actorUid`, `payloadHash`, `createdAt`, `lineCount`.

For the initial employee release, `paid` must equal `total`; unpaid, partial, and customer-account sales remain blocked until the private credit ledger is designed.

The receipt is create-only for employees and readable only by its owner for a known-ID retry. It must not be made listable by employees. Purchase receipts retain their separate purchase schema; do not merge the two schemas into a permissive catch-all.

## Atomic invariants required in Rules

One transaction must create the header, every line, all matching stock events, every corresponding roll deduction, and the operation receipt.

1. Header validation must verify all declared line IDs exist after the transaction, that every line has the same actor, and that line count matches.
2. Every inventory line must map to exactly one event ID. External lines must map to no stock event.
3. Each sale event must prove the header and its declared line IDs exist after the transaction; each event line must match the event's item and roll.
4. The roll update may change only `quantity`, `updatedAt`, `updatedBy`, and `lastEventId`. The new quantity must equal the old quantity plus the event's negative delta and must never be negative.
5. The roll's `lastEventId` must equal the event ID, and the event's actor, item, roll, sale, and operation IDs must all match.
6. Header, line, event, and receipt employee writes must be create-only. A colliding existing ID must fail; no employee update/delete is allowed.
7. Sale headers, sale lines, and the event ledger remain owner-readable only. Employees may only get a known operation receipt or event belonging to their UID, for idempotent retry handling.
8. No employee rule may grant read access to legacy `users/{ownerUid}` data, customer-credit records, or private finance data.

## Critical test plan for the development-branch rule implementation

- A valid inventory sale with one line and one roll commits all documents and deducts stock exactly once.
- A multi-line sale using the same roll aggregates the deduction and event line IDs correctly.
- A multi-roll sale updates each roll and writes one matching event per roll.
- An external-only sale creates invoice and line documents but no stock event or roll write.
- Mixed external and inventory lines link only inventory lines to events.
- Missing/extra line, missing event, wrong event, wrong roll, wrong actor, wrong sale ID, wrong operation ID, or mismatched arithmetic causes the entire transaction to fail.
- Insufficient stock and negative resulting quantity fail.
- Duplicate sale, line, event, or receipt IDs cannot overwrite existing data.
- Same operation ID and identical payload retries as already-applied without a second deduction; changed payload is rejected.
- Employees cannot read sales, lines, event lists, other employees' receipts/events, customer balances, costs, or profit.
- Owners retain access to all workspace records.
- Disabled members and unauthenticated users are denied.
- Test the maximum four-line case against Firestore Rules document-access limits. The per-operation and aggregate transaction access-call limits must be measured in Emulator; if four lines exceed limits, lower the cap or redesign the contract rather than weakening checks.

## Legacy invoice and customer-credit compatibility

The production app stores legacy invoice fields such as `d`, `cust`, `kind`, `disc`, `paid`, and `accountFxRate`, with line fields such as `mid`, `rid`, `name`, `q`, `p`, and private cost field `c`. This proposed workspace schema is not yet a compatible replacement.

Before integration, separately design:
- owner-only reconstruction/storage of per-line USD purchase cost and the exchange rate needed for profit reporting;
- safe customer-account identity and atomic credit/partial-payment ledger handling, without exposing balances to employees;
- invoice numbering, cancellation/voiding, reports, and legacy record mapping.

Until those designs and Emulator tests pass, employee credit/partial-account sales remain unavailable. The development Rules currently allow only the fully-paid, four-line atomic sale protocol; production remains unchanged.
