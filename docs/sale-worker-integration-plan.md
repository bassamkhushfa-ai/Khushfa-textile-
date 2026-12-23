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
2. Implement an idempotent, read-only migration preview first. A pure preview module now maps legacy material/roll IDs and computes current balances from opening stock, movements, and non-void sale lines; it reports missing references, duplicate IDs, invalid quantities, and negative balances without writing or deleting anything. Price reconciliation now audits each non-void invoice line against the USD catalog price multiplied by that invoice's saved `accountFxRate`. Missing rates and manual/changed price differences are reported individually; the current live exchange rate is never substituted for a missing historical rate.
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
- Item existence and price equality after converting the stored USD wholesale/retail catalog price to SYP using the owner-managed workspace financial setting read in the same Firestore transaction. The employee request cannot provide or override this exchange rate.
- Roll existence and its warehouse association.
- Invoice totals and exact aggregated roll deductions.
- Stock availability and idempotent sale ID.
- Atomic writes for touched stock partitions and the canonical sale document.

The Worker uses a privileged service credential and therefore bypasses Firestore Security Rules. Its input validation and service credential scope are security-critical. The credential must be stored only as a Worker secret, never in browser code or the repository, and should have the narrowest practical Firestore IAM role.

## Known limitations

- The prototype currently caps an invoice at four lines, four deductions, and two stock partitions.
- It does not yet write the legacy per-user collections or update the current KAPP snapshot. No production migration has been run.
- It does not yet implement purchases, returns, voids, transfers, or the owner reporting/read API.
- The prototype transaction and Firestore Emulator tests have passed in CI. The read-only legacy inventory preview and per-invoice currency audit are implemented and pass CI; they do not perform migration writes.
- The Cloudflare endpoint has not been deployed and no production secrets have been configured.

## Read-only preview contract\n\n`workers/sale-api/src/legacy-migration-preview.js` accepts a KAPP snapshot (`stk`, `stkg`, `mov`, `sal`) and returns a report only. It preserves legacy item and roll IDs, groups current roll balances into warehouse partitions, ignores void sales and external-order materials, and lists data integrity issues. It does not call Firestore, access localStorage, mutate the snapshot, or write any document. Legacy catalog prices (`ws`, `rt`) are USD while invoice line prices (`p`) are SYP. The preview now checks each line using its invoice's saved `accountFxRate`, reports missing rates and price differences, and does not rewrite historical prices. Sale migration remains blocked for every line requiring review.\n\n## Go / no-go

**No-go for production** until all integration work is complete, the emulator transaction tests pass, migration preview reconciles against existing data, and the owner explicitly approves deployment. No existing data should be deleted or overwritten as part of this prototype.


## Currency reconciliation contract

The installed app stores material wholesale/retail prices in USD (`ws` / `rt`), but stores each sale line's final unit price in new Syrian pounds (`p`). Each sale also stores the exchange rate used for that invoice in `accountFxRate`. The preview computes the expected line price as the selected catalog price (including the app's alternate-price fallback) multiplied by that invoice's saved exchange rate, rounded to two decimals. A missing rate, missing catalog price, missing material, invalid line price, or differing line price is flagged for owner review. The preview does not infer a historical rate from today's setting and does not overwrite any invoice price. Before live sale integration, the workspace must hold an owner-controlled exchange-rate setting, and the Worker must read that setting inside its transaction rather than trust a rate supplied by an employee client.


## Trusted workspace exchange-rate setting (prototype contract)

The legacy app's `KhushfaCurrency` module stores the editable USD-to-new-SYP rate only in browser `localStorage` under `khushfa-stock-usd-syp-rate` (default 150). It is not currently a shared Firestore setting. Therefore the Worker must not use a client-supplied rate or assume that browser-local settings are synchronized. The prototype now requires an owner-managed document at `workspaces/{workspaceId}/settings/financial` with `currency: "USD_SYP"` and positive numeric `usdToSypRate`. It reads this document inside the same transaction as membership, inventory, rolls, partitions, and sale idempotency; missing/invalid settings block the sale. The Worker only reads this setting. Creating and maintaining it through a manager-only workflow, and migrating the current localStorage value safely, remain integration tasks.

## Legacy invoice compatibility adapter (read-only prototype)

A pure adapter now exists at `workers/sale-api/src/legacy-sale-adapter.js`. It maps a saved legacy sale and its material/roll catalogue to the Worker request without mutating the source invoice or reading browser storage. It preserves invoice number/date, customer name and phone, sale kind, note, paid amount, line descriptions, item/roll IDs, saved line prices, and quantities. It derives warehouse partition IDs from each roll's warehouse and aggregates repeated deductions for the same roll.

The adapter fails closed when the invoice is void, a material or roll is missing, an external-order line is present, the saved invoice exchange rate differs from the trusted workspace rate, or the invoice exceeds the prototype's four-line / two-partition limits. It does not silently omit unsupported lines or substitute a new price.

The Worker request validator and canonical sale record now retain the bounded invoice metadata and line-description snapshots. Purchase cost and profit remain excluded from employee-supplied payloads and canonical employee sale writes. Adapter and transaction tests cover metadata preservation, source immutability, warehouse deduction aggregation, exchange-rate mismatch, unsupported external lines, and prototype limits.

**This is still not application integration.** The adapter is not called by the installed invoice screen; no employee UI, shared-workspace migration, manager read model, or live endpoint exists. Existing sales remain in the legacy per-user collections. The next integration gate is a staging-only workspace bootstrap from a verified read-only preview and owner-approved backup, followed by wiring only new employee sales through this adapter and Worker. Existing invoice edits/voids and purchases must remain blocked for employees until equivalent trusted operations exist.


## Staging bootstrap manifest hardening (2026-12-23)

The read-only bootstrap manifest now cross-checks the complete mapping before it can be produced: every legacy roll must appear exactly once in the stock partition matching its warehouse; no partition may contain an unknown roll; partition balances must exactly match the previewed roll balances; partition and material/roll counts must agree; warehouse IDs are restricted to 1, 2, or 3; and catalog prices must be finite non-negative numbers. The manifest refuses incomplete or inconsistent mappings rather than silently dropping or reassigning stock.

Important: the manifest accepts caller-supplied boolean claims for backup verification and owner approval. It does not authenticate the owner, inspect a backup file, or independently verify that backup. Its output now labels these as caller claims and explicitly reports `independentlyVerified: false`. These test inputs are not proof that a real backup exists or that the owner has approved a real migration. No backup has been supplied or verified, no migration has been run, and no Firebase documents have been written.


## Backup content-integrity receipt (2026-12-23)

A pure Node.js helper now creates a SHA-256 content receipt for a JSON-exported KAPP snapshot and verifies a later snapshot against that receipt. The receipt includes canonical UTF-8 byte length and counts for the legacy groups, inventory, movements, sales, and purchases collections. Canonical key ordering makes the digest independent of object-property insertion order. Invalid collection shapes and non-JSON values fail closed.

This is only a content-integrity check. It does not create or save an export, encrypt it, upload it, prove where it is stored, authenticate who created it, or test a restore. The receipt explicitly reports `storageVerified: false` and `restoreTested: false`. A real backup must still be exported by the owner, stored securely outside the application, and independently checked before any staging write is considered.


## Actual application backup envelope parser (2026-12-23)

The installed app's existing backup exporter produces a JSON envelope with `app: "khushfa-measure"`, `version: 1`, a `store.jobs` object, and the business collections at the top level (`stk`, `stkg`, `mov`, `sal`, `pur`, and others). A pure read-only parser now validates this exact envelope and extracts the legacy collections needed by the migration preview. It rejects unsupported versions, malformed collection types, invalid store structure, and malformed photo containers; it does not mutate the source backup or read localStorage.

The parser deliberately keeps photos, customer jobs, and upholstery-customer records outside the inventory migration snapshot while reporting their presence/counts. The full original backup remains the user's untouched source of truth. The next safe validation step is to receive a copy of an owner-generated backup, calculate and verify its content receipt, run the read-only inventory preview and currency audit on the extracted collections, and return a report. No backup file has been received in this workflow and no production data has been read or changed.

Owner backup path in the installed app: use the existing **النسخ الاحتياطي** action (button `bkBtn`) in the app's backup/restore area. It downloads/shares a JSON file named like `khushfa-backup-YYYY-MM-DD.json`. Do not use the restore action for this task.
