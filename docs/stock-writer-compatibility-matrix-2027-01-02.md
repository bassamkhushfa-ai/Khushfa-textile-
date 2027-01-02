# Stock writer compatibility matrix — 2027-01-02

Scope: source review of the development branch at the time of this audit. This is not a live Firebase, deployed-rules, or runtime audit. No application behavior, production data, Firestore rules, or Hosting configuration was changed by this document.

## Executive result

The deployed-schema adapters for sale, sale reversal, purchase, manual movements, and warehouse transfer all read and write `stores/{storeId}/privateFinanceInventory/{materialId}` within their Firestore transaction. That document is therefore a material-level serialization point **only for transactions that participate in this convention**.

The convention does not cover local-only legacy writers, startup migration/identity rewriting, or imports. Opening stocktake is a special create-only path: it creates the material, rolls, and initial private cost document in one transaction, and refuses to proceed if any of those documents already exist.

The current sale and reversal adapters are manager-only. The sale adapter accepts no customer-account key, and rejects credit-account posting. Therefore these adapters do not yet establish the requested employee-direct-sale + customer-credit workflow.

## Writer matrix

| Writer | Current data path | Shared cost document read/write in transaction? | Guard tuple on roll? | Role / notable limitation |
|---|---|---:|---:|---|
| Sale `stores-production-deployed-sale.mjs` | invoice header/lines, immutable out movement, private sale finance, private material cost | Yes | No; deliberately avoids candidate-only fields | Manager only; `customerKey` is rejected; at most 4 distinct rolls and 400 queried history entries |
| Sale void/restore `stores-production-deployed-sale-reversal.mjs` | immutable reversal movements, private cost, scalar invoice `void` | Yes | No | Manager only; exact historical cost restored; lines/history are pre-read before transaction then referenced reads are repeated inside transaction |
| Purchase `stores-production-deployed-stock-purchase.mjs` | purchase, optional new nested roll, in movements, private cost | Yes | No | Manager path; at most 4 lines and 400 queried history entries |
| Manual movement `stores-production-deployed-stock-movements.mjs` | immutable movement, private cost, nested roll guard tuple | Yes | Yes | Uses history query for discovery then re-reads returned refs in transaction |
| Warehouse transfer `stores-production-deployed-warehouse-transfer.mjs` | paired out/in movements, private cost, source and target guard tuples | Yes | Yes | Uses same material cost document for both rolls; history capped at 400 |
| Opening stocktake `stores-production-deployed-opening-stocktake.mjs` | creates material, nested rolls, private cost | Yes, creates it in transaction | No | Manager only; create-only; rejects if material, any roll, or cost doc already exists; no opening movement is written |
| Legacy local purchase fallback | local material/roll/movement/purchase state | No | No | `skPurchaseSave()` can fall back to `skPurchaseSaveLegacy()` unless runtime cutover flag is true; live flag value is unknown |
| Startup `skEnsureRolls()` | local roll IDs and local movement/sale references | No | No | Can create/merge rolls/materials and rewrite identifiers; not a cloud transaction |
| Legacy `skImport()` | local imported materials/roll opening quantities | No | No | Import remains local-only in inspected path |

## Transactional serialization analysis

1. Sale, reversal, purchase, manual movement, and transfer all write the material's `privateFinanceInventory` document in the same transaction in which they write their stock movement(s). A concurrent participating transaction that read the same document should conflict/retry under Firestore transaction semantics.
2. The movement query is performed before the transaction to discover candidate history references. Re-reading every discovered movement reference inside the transaction does **not** by itself prevent a phantom movement from being added after the query.
3. The shared cost-document read/write is what can serialize participating writers despite that query limitation. This guarantee fails if any writer changes movement history without also reading and writing the same material cost document in its transaction.
4. Opening stocktake does not mutate an existing material. Its transaction checks the target material, roll, and cost references before creating them. It is not a general-purpose lock for later changes.
5. The source review does not prove that production Firestore rules permit every field/path, that every UI entry point invokes these adapters, or that deployed transactions are working.

## Guard-field incompatibility

Manual movement and warehouse transfer update nested roll fields `available`, `revision`, and `lastMovementId`. Sale, reversal, purchase, and opening stocktake do not. The deployed-schema sale/reversal/purchase comments explicitly avoid candidate-only roll fields. Do not enable these guard fields globally until the deployed schema and production rules are verified and all writers have a single compatible protocol.

## Employee-direct-sale gap

The deployed sale and reversal factories validate `session.role === "manager"`. The sale adapter also rejects a non-empty `customerKey` with `customer_account_ledger_not_supported_by_deployed_sale`. Thus this adapter is not a direct employee-sale implementation and does not post a customer credit ledger. The PR's employee sale-request workflow is a separate approval/request route; it must not be represented as equivalent to the user's approved policy that employees can complete sales directly.

A direct employee-sale implementation must be separately designed with:
- verified active employee membership and store binding;
- permission to post a sale directly without manager approval;
- no read or write exposure to purchase cost, gross profit, or private finance documents;
- the same shared material-level serialization protocol as every other stock writer;
- customer account balance entries and invoice linkage in an atomic, idempotent transaction if credit sales are supported;
- audit history for edits to saved invoice prices, with no stock movement mutation for price-only edits.

## Required tests before enabling stock writes

- sale vs sale on the same material;
- sale vs purchase on the same material;
- sale vs manual adjustment;
- sale vs transfer in both source and target directions;
- void vs sale and restore vs sale;
- two concurrent openings for the same material ID;
- stale/missing cost document and balance-vs-history mismatch fail closed;
- query history incomplete, over 400, duplicated, or missing a referenced movement;
- idempotent retry for sale, purchase, transfer, void, restore;
- local-only purchase fallback and startup roll identity rewrite are disabled or safely bridged for every reachable entry point;
- employee direct sale, credit-account posting, and price-edit audit tested with employee credentials and explicit negative assertions that private cost/profit cannot be read.

## Safe next step

Before changing source behavior, finish an entry-point inventory for every reachable page and confirm the intended status of `roll-cut-preview/`. Then design one adapter contract covering every stock writer and employee-direct-sale authorization. Do not merge, deploy, or change production rules as part of this audit.
