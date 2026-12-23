# Sale Worker Integration Plan (prototype only)

## Current boundary

This branch is an isolated prototype. It is not connected to the installed application, Firebase production, or the production branch. Do not deploy or merge it until the integration gates below pass.

## Existing application data model (main)

The installed application currently:
- Keeps its working state in the local KAPP snapshot and browser storage.
- Syncs records under per-user Firestore paths: users/{uid}/{collection}/{recordId}.
- Stores collections such as inventory (inv), stock (stk), movements (mov), sales (sal), purchases (pur), and related groups.
- Calculates roll balances in js/inventory-core.js from material roll opening quantities, movements, and non-void sales.

The prototype Worker currently expects a different shared-workspace model:
- workspaces/{workspaceId}/members/{uid}
- workspaces/{workspaceId}/inventory/{itemId}
- workspaces/{workspaceId}/inventory/{itemId}/rolls/{rollId}
- workspaces/{workspaceId}/stockPartitions/{partitionId}
- workspaces/{workspaceId}/sales/{saleId}

These models are not yet mapped. A successful prototype transaction does not prove it can safely update the live application's inventory.

## Required integration work

1. Define a canonical, reversible mapping from existing KAPP materials, roll IDs, warehouse identifiers, prices, opening balances, movements, and sales into workspace documents.
2. Implement an idempotent, read-only migration preview first. A pure preview module now maps legacy material/roll IDs and computes current balances from opening stock, movements, and non-void sale lines; it reports missing references, duplicate IDs, invalid quantities, and negative balances without writing or deleting anything. Price currency reconciliation remains an explicit blocker.
3. Add an explicit backup/export and owner approval gate before any migration write.
4. Make the inventory UI read the canonical shared stock balances, rather than calculating a competing balance from legacy movements and sales. Preserve existing IDs and historical invoices.
5. Route employee sale creation through the Worker only. Do not let employee clients write canonical sales or mutate stock partitions directly.
6. Ensure purchases, returns, voids, stock transfers, and manager corrections use matching trusted operations; otherwise stock will drift.
7. Provide an owner-only read model for sales and finance. Employee responses must not include purchase costs or profit fields.
8. Add concurrency, duplicate request, employee deactivation, role escalation, invalid warehouse, price tampering, stock overdraw, and recovery tests.
9. Only after staging integration tests and a full backup, request explicit approval for production rollout.

## Worker transaction contract

The current prototype validates:
- Firebase ID token identity and active employee membership.
- Item existence and price equality with the stored wholesale or retail price.
- Roll existence and its warehouse association.
- Invoice totals and exact aggregated roll deductions.
- Stock availability and idempotent sale ID.
- Atomic writes for touched stock partitions and the canonical sale document.

The Worker uses a privileged service credential and therefore bypasses Firestore Security Rules. Its input validation and service credential scope are security-critical. The credential must be stored only as a Worker secret, never in browser code or the repository, and should have the narrowest practical Firestore IAM role.

## Known limitations

- The prototype currently caps an invoice at four lines, four deductions, and two stock partitions.
- It does not yet write the legacy per-user collections or update the current KAPP snapshot. No production migration has been run.
- It does not yet implement purchases, returns, voids, transfers, or the owner reporting/read API.
- The prototype transaction and Firestore Emulator tests have passed in CI. The read-only legacy inventory preview is now implemented and is being added to CI; it does not perform migration writes.
- The Cloudflare endpoint has not been deployed and no production secrets have been configured.

## Read-only preview contract\n\n`workers/sale-api/src/legacy-migration-preview.js` accepts a KAPP snapshot (`stk`, `stkg`, `mov`, `sal`) and returns a report only. It preserves legacy item and roll IDs, groups current roll balances into warehouse partitions, ignores void sales and external-order materials, and lists data integrity issues. It does not call Firestore, access localStorage, mutate the snapshot, or write any document. Legacy catalog prices (`ws`, `rt`) are USD while invoice line prices (`p`) are SYP, so sale migration remains blocked until exchange-rate history is reconciled.\n\n## Go / no-go

**No-go for production** until all integration work is complete, the emulator transaction tests pass, migration preview reconciles against existing data, and the owner explicitly approves deployment. No existing data should be deleted or overwritten as part of this prototype.
