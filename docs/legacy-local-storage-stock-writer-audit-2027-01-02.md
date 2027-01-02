# Legacy local-storage stock writer audit — 2027-01-02

## Scope

Read-only audit of `roll-cut-preview/js/measurement-app.js` on
`feature/employee-spark-sale-requests-clean`. This file is the standalone curtains/roller inventory
and sales interface. This audit identifies local persistence paths; it does not establish which screen
is currently installed or which bridge globals are supplied by every production HTML entry point.

## Confirmed local persistence paths

The stock module loads these datasets directly from browser `localStorage`:

- `khushfa-skm-v1`: materials and nested roll definitions;
- `khushfa-skv-v1`: stock movements;
- `khushfa-sks-v1`: sales invoices;
- `khushfa-skp-v1`: purchase invoices;
- `khushfa-skg-v1`: inventory groups.

These local records are a browser-side cache/legacy store, not proof of a Firestore commit or transaction serialization.

## Stock-changing or stock-identity paths found

### 1. Purchase fallback can bypass Firestore

`skPurchaseSave()` dispatches to `skPurchaseSaveLegacy()` whenever
`window.KHUSHFA_STOCK_LEDGER_CUTOVER !== true`.

That legacy function creates materials and rolls, appends inbound movements, adds a purchase invoice,
and persists the arrays locally. It does not call `__ksPurchaseAtomic`.

The alternative branch calls `__ksPurchaseAtomic` and updates the local cache only after that promise
resolves. The runtime value of the cutover flag in every app entry point has not been established.
The fallback is a confirmed code path; whether it is reachable in a particular deployed screen remains
to be verified before release.

### 2. Startup roll normalization mutates stock identity locally

`skEnsureRolls()` runs during initialization. It can synthesize rolls, assign missing roll IDs,
default opening/warehouse values, merge duplicate material records, create replacement roll IDs,
rewrite movement and sale-line `mid/rid` references, and remove duplicate material records.

It finishes by saving material, movement, and sales arrays locally. No atomic Firestore bridge is called
in this routine. These operations alter inventory identity/history relationships and must not silently
run against cloud-authoritative inventory. Replace them with a read-only validator; perform any needed
repair through a separate manager-reviewed migration with explicit mapping records.

### 3. Legacy inventory import is local-only

`skImport()` imports entries from the older `invs/invg` datasets into local materials/groups,
assigns opening quantities to new roll records, and calls local `ledSave` only. It does not create
cloud material, roll, cost, movement, or operation records. Treat this as a local draft/import utility,
not as a committed stocktake.

### 4. Other inspected paths already require cloud bridge functions

The UI checks for bridge availability before:
- new material creation/opening quantity: `__ksStockMetadataAtomic` and/or `__ksMovementAtomic`;
- adding a new roll: `__ksMovementAtomic`;
- outbound and adjustment movements: `__ksMovementAtomic`;
- sale, saved-price edit, and void/restore: `__ksSaleAtomic`;
- roll/material archive: `__ksArchiveRollAtomic` and `__ksArchiveMaterialAtomic`;
- warehouse transfer: `__ksWarehouseTransferAtomic`.

These UI guards do not prove that the bridge is wired to the intended deployed-schema adapter, that
production rules allow the writes, or that every other entry point uses the same guard.

## Implications for serialization

The per-material `privateFinanceInventory/{materialId}` write serializes participating Firestore
transactions only. It cannot serialize local-only purchase fallback writes, startup identity merging,
local-only legacy import, or any other writer that does not read and write that cost document inside
the same Firestore transaction. No all-writer serialization or safe cutover claim is justified until
these paths are removed from active stock mutation, disabled, or routed through the canonical coordinator.

## Required follow-up before code cutover

1. Trace every HTML entry point that loads this module and establish the runtime value/source of
   `KHUSHFA_STOCK_LEDGER_CUTOVER`. Do not assume the fallback is disabled.
2. Replace startup `skEnsureRolls()` mutation with a read-only validator. Identity repair/merge must be
   an explicit, manager-reviewed migration with mapping records, not a startup side effect.
3. Convert `skImport()` into a preview/draft that cannot alter active stock until an idempotent
   server-side opening-stocktake commits the full baseline.
4. Remove the local-only purchase fallback from every active deployed screen. If the bridge is absent,
   block the operation and leave cloud stock and local cache unchanged.
5. Confirm that all bridge functions target the same canonical store schema and transaction protocol.
6. Add tests proving active screens refuse stock changes without their bridge and startup cannot rewrite
   material/roll/movement/sale identities.
7. Add concurrency tests across sale, void/restore, purchase, manual movement, transfer, archive, and
   opening-stocktake cutover after every writer route is inventoried.

## Non-claims and safety

No app source behavior was changed. No local browser storage, Firestore production data, or production
rules were read or changed. No tests or Emulator runs were performed in this audit. The live cutover
flag value is unknown. No PR merge, Firebase deployment, or production activation is authorized.
