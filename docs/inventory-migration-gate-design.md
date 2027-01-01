# Inventory migration gate design

Status: design-only proposal on the development branch. No runtime gate, Firestore rule, data, production configuration, merge, or deployment is changed by this document.

## 1. Decision and non-goals

A migration gate is required before any writer is switched from the deployed `roll.open + privateFinanceInventory` serialization model to the guarded roll/ledger protocol. A gate document by itself is not enforcement: every writer must read it inside the same Firestore transaction as its inventory reads and writes, and Firestore Security Rules must independently prevent unauthorized client writes. Any Admin SDK or server-side writer must enforce the same gate in application code because Admin SDK bypasses Firestore Security Rules.

Do not implement the gate until the namespace mapping and all bypass paths below have been closed. In particular, do not assume that a `stores/{storeId}` gate protects legacy writes under `users/{uid}` or `workspaces/{uid}`.

This proposal does not migrate data, change opening quantities, alter the employee direct-sale policy, or authorize production changes. Employees must retain direct-sale capability after the sale path is migrated; inventory administration, purchase, transfer, stocktake, cost and profit access remain manager-only.

## 2. Confirmed writer families in the inspected development branch

The following are confirmed from source files inspected for this audit. This is a scoped inventory of the inspected paths, not a proof that every repository write path has been found.

| Writer / entry point | Current namespace and transaction behavior | Gate requirement |
|---|---|---|
| `stores-production-deployed-sale.mjs` | `stores/{storeId}`; transaction reads sale, materials, rolls, private costs and pre-discovered movement refs; writes sale, lines, movements, finance and costs. Serializes through private cost docs. | Read canonical gate first in the transaction; allow only the deployed protocol while in legacy mode, then only the guarded protocol after cutover. Migrate together with reversal. |
| `stores-production-deployed-sale-reversal.mjs` | `stores/{storeId}`; transaction reads sale/lines/finance, rolls, costs and pre-discovered movements; writes reversal movements, costs and sale void state. | Same protocol as sale. Never allow sale and reversal to use different serialization protocols concurrently. |
| `stores-production-deployed-stock-purchase.mjs` | `stores/{storeId}`; reads purchase/material/roll/cost and pre-discovered movement refs; writes rolls, inbound movements, private costs and purchase. | Read and validate gate in the transaction; manager-only. |
| `stores-production-deployed-stock-movements.mjs` | `stores/{storeId}`; reads material/roll/cost/new movement and pre-discovered history; writes cost and movement. | Read and validate gate in the transaction; manager-only. |
| `stores-production-deployed-warehouse-transfer.mjs` | `stores/{storeId}`; reads both rolls, cost, both movement refs and pre-discovered history; writes cost and both movement legs atomically. | Read and validate gate in the transaction; manager-only. |
| `stores-production-deployed-opening-stocktake.mjs` | `stores/{storeId}`; genesis transaction reads material/cost/new rolls and writes material, rolls and cost; no opening movement. | Permit only in explicit bootstrap/legacy phase before guarded cutover, or define a guarded genesis operation. Reject in normal guarded mode. |
| `stores-production-sale-state-firestore.mjs` | `stores/{storeId}`; candidate transaction writes guarded roll tuple, movements and `saleStateOperations`; currently not a drop-in reversal replacement. | Candidate guarded writer only; require gate status `guarded` and canonical protocol version. Do not enable until sale, reversal and all other writers have migrated. |
| `stores-roll-balance-guard-firestore.mjs` | Guard primitive writes roll balance/movement in transactions; does not yet own the full private-cost + canonical-operation contract. | Must not be exposed as a standalone production writer. Route through the eventual coordinator and guarded gate. |
| `roll-stock-firestore.mjs` | Legacy user/workspace stock namespace; exposes purchase, sale, sale-state, movement, transfer, stock metadata, archive and legacy mirror methods. Transactions touch `workspaces/{uid}` archive/roll-balance collections and/or `users/{uid}` legacy collections. | Requires a legacy-workspace gate in the same transaction, plus explicit namespace mapping to the store. Do not assume the store gate covers it. All exported methods need classification; archive/metadata writes must not bypass the inventory protocol. |
| `js/firebase-sync.js` generic `push()/queue()` | Generic transaction writes `users/{uid}/{collection}/{id}` with conflict checks. It can sync local records outside the atomic stock wrappers. | Inventory-related collections (at minimum `stk`, `mov`, and any purchase/stock collections confirmed by the full metadata map) must be excluded from generic sync or gated in that transaction. Generic mirror writes must not overwrite ledger-owned stock state after cutover. |

### Additional confirmed bypass concern

`firebase-sync.js` exposes dedicated atomic wrappers for stock metadata, roll archive, material archive, warehouse transfer, manual movement, purchase and sale. Those wrappers call `roll-stock-firestore.mjs`, but the generic queue remains a separate transaction path. The client-side busy flags only serialize activity within that page/session; they are not a cross-device or server-enforced migration gate.

The older `users/{uid}` stock model and the deployed `stores/{storeId}` model are distinct namespaces. The repository needs one verified mapping from authenticated owner/workspace identity to canonical store ID before a single migration state can reliably cover both.

## 3. Proposed gate documents (not approved schemas)

Canonical store namespace:

```text
stores/{storeId}/inventoryControl/state
```

Legacy workspace namespace, only if that legacy writer remains supported during transition:

```text
workspaces/{workspaceId}/inventoryControl/state
```

Proposed flat document fields:

| Field | Meaning |
|---|---|
| `schemaVersion` | Gate schema version, initially 1. |
| `status` | One of `legacy`, `draining`, `guarded`, `blocked`. |
| `protocol` | Explicit writer protocol identifier, e.g. `deployed-cost-v1` or `roll-ledger-v1`. |
| `epoch` | Monotonically increasing integer; changes on every transition. |
| `migrationId` | Stable identifier for this cutover attempt. |
| `updatedAt` | Server timestamp. |
| `updatedBy` | Authenticated manager UID (or trusted migration service identity). |
| `reason` | Short bounded audit reason. |

Do not put client-controlled role claims in this document. Actor authorization must be derived from verified membership/session and enforced by rules/server code. The gate is not a substitute for role authorization.

## 4. State machine

| From | To | Permitted actor | Preconditions |
|---|---|---|---|
| missing / `legacy` | `draining` | verified store manager / trusted migration operator | Writer inventory complete; cutover window announced; all old writers can be stopped or rejected. |
| `draining` | `guarded` | trusted migration coordinator | All legacy transactions drained; opening baseline and roll ledger reconciled; every writer and rule path supports guarded protocol; migration verification passes. |
| `draining` | `legacy` | trusted migration coordinator | Abort before guarded writes begin; no guarded-only operation has committed; audit reason recorded. |
| `guarded` | `blocked` | trusted manager/operator | Safety incident or reconciliation mismatch; all inventory mutations fail closed. |
| `blocked` | `guarded` | trusted migration coordinator | Incident resolved and full reconciliation + tests pass. |
| `guarded` | `legacy` | Not an ordinary rollback | Requires a separately designed reverse migration; never flip the flag alone. |

Writer behavior:
- `legacy`: only the explicitly named legacy protocol may mutate stock.
- `draining`: all ordinary stock mutations reject; only a dedicated migration coordinator may perform audited migration steps.
- `guarded`: only the canonical guarded coordinator may mutate stock.
- `blocked`: all inventory mutations reject; reads may remain available according to role.

Missing gate behavior must be explicit per namespace. Before bootstrap, missing may be treated as legacy only for the old deployed adapters; once the gate is introduced, fail closed for any namespace marked as migrated. Never infer `guarded` from the existence of a roll field.

## 5. Atomic enforcement requirements

Every inventory transaction must:
1. Resolve the canonical store/workspace namespace from trusted session context, not request payload alone.
2. Read the gate document as one of the first transaction reads.
3. Validate exact `status`, `protocol`, `schemaVersion`, and `epoch` expected by that writer.
4. Read all other required documents before the first transaction write.
5. Commit the inventory state, immutable operation envelope, movement records, private cost changes, and business document changes atomically under the selected protocol.
6. Reject if the gate is absent, malformed, stale, in an unexpected state, or has an unsupported protocol.
7. Keep stable operation and movement IDs across Firestore transaction callback retries and client retries.

The gate transition itself must update the same gate document. A transaction that read the old gate version and overlaps a transition will then conflict/retry; on retry it must observe the new state and reject. This only works if every writer actually reads the same gate document in its transaction.

Security Rules must separately constrain:
- who can read the gate;
- who can change gate state (manager/trusted migration actor only);
- each stock, roll, movement, cost, operation and sale-state write path according to gate state and protocol;
- employees to their allowed direct-sale actions without exposing private cost/profit data.

A client-side read of a gate without corresponding rules is not a security boundary. An Admin SDK path must check the gate in application code because Admin SDK bypasses rules.

## 6. Transaction history and consistency limitations

The deployed adapters query movement history before starting a transaction and then re-read the discovered document references inside the transaction. This protects the known documents but does not prove that the query result is a closed snapshot: a concurrent matching movement may be inserted after the query. The migration gate prevents old/new protocol mixing only after every writer is gated; it does not retroactively prove ledger completeness.

Before transition to `guarded`, the migration coordinator must:
- stop all ordinary writers via `draining`;
- reconcile each roll's opening quantity, all movements, current available quantity and private cost balance;
- establish a trusted baseline revision and last-movement pointer;
- prove no legacy writer can commit after the transition;
- write the guarded baseline and migration audit record in a controlled process.

Do not use `lastMovementId` alone as proof of complete history. The ledger needs a defined completeness invariant (for example, contiguous per-roll revision sequence plus immutable operation membership and a verified baseline), and tests must show how missing, duplicate, reordered and unexpected movements are detected.

## 7. Bypass inventory and closure checklist

The following remain open until source search and review prove otherwise:

- [ ] Enumerate every write to `stores/*/inventory/*/rolls/*`, `movements`, `privateFinanceInventory`, and candidate operation collections across all source files and workers.
- [ ] Enumerate every write to legacy `users/{uid}` stock collections (`stk`, `mov`, purchase and sale collections) and `workspaces/{uid}` roll-balance/archive collections.
- [ ] Review all generic sync queues, offline retry paths, import/restore flows, archive/delete/rename paths, catalog tools and any Cloud Function / Worker / Admin SDK code.
- [ ] Verify that no second browser tab, older installed PWA, offline client or stale service worker can continue writing without checking the gate.
- [ ] Confirm whether the employee direct-sale writer uses the same canonical store gate and guarded coordinator; retain direct sale without manager approval.
- [ ] Confirm sale price edits do not mutate stock, while any sale void/restore does.
- [ ] Map storeId, workspaceId and uid for every supported account shape and verify that all paths resolve to the same gate identity.
- [ ] Add security-rule tests for gate transition races, employee/manager boundaries and direct writes bypassing application adapters.

Do not claim the checklist is complete based on a search of the default branch alone. The code review must target the exact PR head SHA and include all changed and unchanged writers reachable from the deployed application.

## 8. Cutover, abort and rollback

Recommended order:
1. Inventory every writer and map its namespace.
2. Implement gate checks in all legacy writers and rules while gate remains in `legacy`.
3. Add guarded coordinator and canonical operation/movement schema; keep it disabled.
4. Run isolated unit tests, Firestore Emulator contention/retry tests and Security Rules tests against the exact candidate rules.
5. Freeze writers by moving to `draining`; verify no writes can commit through old clients or alternate paths.
6. Reconcile and create guarded baseline, then atomically move gate to `guarded`.
7. Monitor reconciliation invariants; on mismatch move to `blocked`, not back to legacy.
8. A rollback from guarded mode requires a reverse migration and a new audit; toggling the status alone is forbidden.

A failed or interrupted migration remains `draining` or `blocked` until reconciled. Do not automatically reopen legacy writes after timeout.

## 9. Tests required before runtime adoption

- Gate missing, malformed, unknown version/protocol, and each state for every writer.
- Gate transition racing with each writer transaction; assert retry sees the new state and rejects.
- Concurrent sale vs void/restore; sale vs purchase; movement vs transfer; purchase vs stocktake; archive vs movement; direct sale vs manager stock operation.
- Cross-tab, offline retry, stale-client, duplicate-submit and uncertain-response client retry cases.
- Same operation ID + same canonical payload returns the committed result without stock delta; same ID + different payload conflicts.
- Exact cost restoration/re-deduction and roll quantity/revision/last-movement invariants.
- Rules tests proving direct writes cannot bypass gate and employees cannot read/write private finance or manager-only stock operations.
- Emulator tests on exact candidate rules; production rules reviewed separately. Emulator success does not prove deployed Firebase rules are compatible.

## 10. Platform and deployment constraints

Keep the work on the existing development branch and PR #36. Do not merge, deploy, change production Firestore rules/data, or request a Firebase plan upgrade as part of this design. The current Spark constraints must be respected; this document proposes no new paid service. Any eventual trusted migration coordinator must use an already-approved execution environment and permissions, or be redesigned before implementation.

## 11. Current conclusion

The gate design is now specified, but implementation is intentionally blocked. The largest unresolved issue is not the gate field shape: it is the coexistence of at least two inventory namespaces and multiple write paths, including the generic legacy sync queue. The next safe step is a complete write-path inventory on the exact PR head and an explicit store/workspace identity map, followed by a gate-enforcement matrix. No runtime change is justified until those are proven.


## 12. Second-pass findings: additional store-scoped writer protocols

A second source pass found additional transaction adapters that must be included in the cutover matrix. They are not interchangeable with the deployed nested-roll adapters:

| Adapter | Store-scoped data model | Writes / implications |
|---|---|---|
| `stores-sale-firestore.mjs` | `stores/{storeId}/materials`, `rollBalances`, `privateFinanceInventory`, `stockMovements`, `sales`, private sale finance and customer-account ledger | Manager-only sale, void and restore transactions update balances, costs and immutable movements. This is a separate stores-native roll-balance protocol and must either be the selected canonical implementation or be explicitly retired/blocked. |
| `stores-production-sale.mjs` | `stores/{storeId}/inventory/{materialId}/rolls/{rollId}`, `movements`, private costs and sale documents | Development candidate manager sale writer. It updates guarded roll fields and movements but its module header explicitly leaves employee integration, account ledger and void/restore separate. |
| `stores-production-stock-purchase.mjs` | Same nested inventory/roll schema, `purchases`, `movements`, private costs | Development candidate guarded purchase writer; gate must be checked in its transaction. |
| `stores-production-opening-stocktake.mjs` | Same nested inventory/roll schema plus catalog and private costs | Development candidate opening baseline; initializes `available/revision/lastMovementId` and must run only in controlled bootstrap/cutover. |
| `stores-production-sale-price-edit-firestore.mjs` and `stores-sale-price-edit-firestore.mjs` | Sale header/line, price-edit audit, private sale finance and optionally customer-account ledger | These edit sale prices and financial/account totals but do not write stock balances or movements in the inspected transactions. They do not need the inventory mutation gate, but their invariants must continue to prove stock quantities and roll costs are unchanged. |

The employee direct-sale planner and employee sale-request module inspected in this pass are planning/request code, not independent Firestore stock writers. This does not establish that every employee route ultimately calls the same posting adapter; the caller/wiring path still needs tracing before employee direct sale is considered gated.

### Protocol-selection blocker

At least three store-scoped representations now appear in the inspected source:
1. Deployed nested inventory: `inventory/{materialId}/rolls/{rollId}` with `roll.open` and `privateFinanceInventory/{materialId}`.
2. Guarded nested inventory candidate: same nested path, but with `available/revision/lastMovementId`, movements and sale-state operation records.
3. Stores-native balance model: `materials`, `rollBalances/{materialId}|{rollId}`, `stockMovements` and private costs keyed by balance ID.

The gate cannot safely be designed as a single `status` check until the project chooses one canonical protocol and documents whether the other two are active, transitional, test-only or retired. A writer must not be considered covered merely because it belongs to the same store ID; it must use the same gate document and protocol identifier in its transaction.

### Updated immediate audit tasks

- [ ] Trace every caller and feature flag that selects `stores-sale-firestore`, `stores-production-sale`, deployed nested-roll sale, and `roll-stock-firestore`.
- [ ] Confirm whether `rollBalances/stockMovements` is reachable in the current installed application or only retained development code.
- [ ] Choose exactly one production inventory protocol before writing a gate runtime helper.
- [ ] Add employee direct-sale caller trace and verify that its final stock transaction reads the selected store gate while preserving immediate employee sales.


## 13. Third-pass findings: generic sync is a confirmed legacy stock writer

Source inspected: `js/firebase-sync.js` on the development branch (blob SHA `a43c9beddce62c68e21a2a563f5e0f70422cef30`). This section records source-level findings only; it is not a runtime change or proof of production deployment.

### Generic queue write surface

The `push()` routine builds generic queue writes for these collections:

- `cats`, `whs`, `whf`, `inv`, `invg`
- `stk`, `stkg`, `mov`, `sal`, `pur`

For each queued record, `queue()` starts a Firestore transaction, reads `users/{uid}/{collection}/{id}` and (for `stk`) a related `workspaces/{uid}/stockMaterialArchives/{id}` document, performs local timestamp/conflict checks, then calls `tx.set(ref, data)`. This generic transaction does not read the proposed inventory gate. Consequently it can write inventory-related legacy mirrors independently of the dedicated stock adapters.

### Atomic wrappers and module wiring

The same file exposes dedicated wrappers for stock metadata, roll archive, material archive, warehouse transfer, manual movement, purchase invoice and sale. These dynamically import:

`../workers/employee-gateway/src/roll-stock-firestore.mjs`

and instantiate the adapter with `role: "owner"`, `uid`, and `workspaceId: uid`. This confirms the adapter source location and that the generic sync path and atomic wrapper path coexist in the same client module. The in-memory flags `atomicPurchasePending`, `atomicMovementPending` and `atomicSalePending` pause generic `push()` while those operations are pending, but they are client-session coordination only; they are not a cross-device or rules-enforced gate.

### Required closure before a gate can be enabled

1. Trace every producer of the generic `sn.*` collections and decide which are canonical data, compatibility mirrors, or obsolete local records.
2. Exclude ledger-owned inventory collections from generic `queue()` after their atomic adapter is authoritative; do not simply block all `stk` or `mov` writes until confirming required metadata/catalog behavior.
3. Ensure any permitted mirror is written atomically with the canonical operation or is explicitly non-authoritative and cannot overwrite balances or movement history.
4. Verify offline queue, reconnect push, deletion/tombstone handling, and stale PWA versions cannot reintroduce generic writes after cutover.
5. Add tests that assert generic queue rejects or skips each inventory-owned collection in guarded mode, while non-inventory collections continue syncing.

### Scope limitation

This third pass proves the generic queue behavior in the inspected `js/firebase-sync.js` file and confirms the dynamic import path for the legacy stock adapter. It does not prove that all app writers, Cloud Functions/Admin SDK code, service-worker messages, alternate entry points, or all PR-head changes have been enumerated. The protocol-selection and namespace-mapping blockers in sections 2 and 12 remain open.


## 14. Fourth-pass findings: legacy worker and stores-native sale transaction

Additional source files inspected:

- `workers/employee-gateway/src/roll-stock-firestore.mjs` (blob SHA `70d72091d4a2975ce2862b293cf5d95e703c9790`)
- `workers/employee-gateway/src/stores-sale-firestore.mjs` (blob SHA `f922920b7e7825df752d774c6b0a1ed0147c8326`)
- `workers/employee-gateway/src/stores-production-deployed-sale.mjs` (blob SHA `8eda3cadb865b32d6837ee6f5a16dac3477b6c51`)

### Legacy worker adapter

The adapter imported by `js/firebase-sync.js` is explicitly a different schema from the deployed nested-roll service. It writes store-scoped `rollBalances`, `stockMovements`, `stockSales`, `stockSaleStates`, `stockSaleStateChanges`, and archive collections, while also writing legacy mirrors under `users/{uid}/stk`, `mov`, and `sal`. Its transaction reads the balance, movement, archive, material archive and relevant legacy mirror documents before writing. This is not the same path or protocol as `inventory/{materialId}/rolls/{rollId}` plus `movements`.

### Stores-native sale adapter

`stores-sale-firestore.mjs` posts sale, void and restore operations in transactions over `rollBalances`, `stockMovements`, `privateFinanceInventory`, sales/private finance, and optional customer-account ledger documents. Its void/restore paths also read original and reversal movements and update balance revisions and remaining-cost values. It therefore shares the roll-balance namespace family with the legacy worker adapter, but it is a distinct writer that must be checked for consistent gate enforcement and role semantics.

### Deployed nested-roll sale adapter

`stores-production-deployed-sale.mjs` writes the separate nested schema: `inventory/{materialId}/rolls/{rollId}`, `movements`, and `privateFinanceInventory/{materialId}`, along with sales, lines and private sale-finance. It derives stock from `roll.open + immutable movements` and serializes through private inventory-cost documents. It does not become covered by a gate read performed only by the roll-balance adapters.

### Consequence for protocol choice

The source now confirms two independently implemented store-scoped transaction families in addition to the guarded nested-roll candidate:

- Roll-balance family: `rollBalances + stockMovements` (legacy worker adapter and stores-native sale adapter).
- Nested-roll family: `inventory/{materialId}/rolls + movements` (deployed production adapters and guarded nested-roll candidate).

A shared store ID or a similarly named private-cost collection is not sufficient to unify these protocols. A gate design must either enforce a protocol-specific writer set under a single canonical state document with all active writers migrated together, or explicitly freeze/retire one family. The next implementation step remains blocked until caller wiring establishes which of these writer families is reachable from the currently deployed application and employee direct-sale path.


## 15. Fifth-pass caller trace: deployed manager path versus employee placeholder

Caller files inspected on the PR head:

- `js/manager-sales.js` (blob SHA `cbd1795b344758f2ff1bf18ef0e47c8627771163`)
- `js/employee-app.js` (blob SHA `1ad48d5cf9f5d7b224d518e2d750cabdb389e620`)
- `workers/employee-gateway/src/stores-production-employee-direct-sale-plan.mjs`
- `js/firebase-sync.js` (blob SHA `a43c9beddce62c68e21a2a563f5e0f70422cef30`)

### Manager direct sale call path

`js/manager-sales.js` obtains `KHUSHFA_STORES_PRODUCTION_DEPLOYED_SALE`, `...SALE_REVERSAL`, and inventory catalog reader modules from the runtime, then constructs `createDeployedSchemaStoresSale(api, db, session)`. The invoice submit handler calls `saleService.postSale(...)`. This is the deployed nested-roll family, not `rollBalances + stockMovements`. It requires the nested-roll gate to be enforced by this adapter and its matching purchase, movement, transfer, opening-stocktake and reversal adapters.

### Employee path is not a live direct-sale writer

`js/employee-app.js` explicitly hides the legacy manager markup, does not start the legacy sync writer, and then replaces the employee UI with a fail-closed notice: production rules do not authorize employee catalog reads or sale requests. Its initial request form markup is overwritten before use. The current employee UI does not call a Firestore sale adapter.

`stores-production-employee-direct-sale-plan.mjs` is explicitly marked EXPERIMENTAL and not wired to Firestore or employee UI. It plans a direct sale against the nested roll guard and emits sale, line, movement and roll-guard paths, but it is only a pure planner. Therefore the employee direct-sale requirement is not implemented by this current source path and must not be represented as active.

### Legacy manager sync path remains separate

`js/firebase-sync.js` is initialized by the manager app's legacy sync lifecycle. Its generic queue still writes legacy user-scoped collections, and its stock wrappers dynamically import `roll-stock-firestore.mjs` (the roll-balance family). Client-side flags pause generic push around some atomic operations but do not constitute a Firestore gate and do not coordinate other tabs/devices.

### Concrete migration decision supported by caller evidence

For the current manager invoice path, the nested-roll family is the active invoice writer. The roll-balance family remains reachable through the legacy manager sync wrappers and must be treated as a legacy writer until those call sites, queue producers and reconnect behavior are retired or made non-authoritative. The employee direct-sale writer is not yet connected; when implemented, it should join the nested-roll protocol rather than introduce employee-only balances. This is a code-path conclusion, not a statement about live production usage or deployed rules.

### Remaining source-trace work

The next review must inspect how manager purchase, manual movement, transfer and opening stocktake modules are loaded and invoked from `js/manager-app.js`, plus the actual HTML module/script wiring for manager sales. Then inspect every legacy localStorage producer feeding `stk/stkg/mov/pur`, and identify whether the generic sync writes canonical stock or compatibility snapshots. No runtime gate should be added until these paths are classified.
