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
2. Implement an idempotent, read-only migration preview first. It must report counts and conflicts without writing or deleting anything.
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
- It does not yet write the legacy per-user collections or update the current KAPP snapshot.
- It does not yet implement purchases, returns, voids, transfers, or the owner reporting/read API.
- The Firestore Emulator integration test is not yet confirmed passing.
- The Cloudflare endpoint has not been deployed and no production secrets have been configured.

## Go / no-go

**No-go for production** until all integration work is complete, the emulator transaction tests pass, migration preview reconciles against existing data, and the owner explicitly approves deployment. No existing data should be deleted or overwritten as part of this prototype.
