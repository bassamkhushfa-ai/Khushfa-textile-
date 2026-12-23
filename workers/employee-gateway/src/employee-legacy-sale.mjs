import { buildLegacyStockProjection } from "./legacy-stock.mjs";
import { prepareEmployeeInvoice } from "./employee-invoice.mjs";
import { buildCustomerCreditSnapshot } from "./customer-credit.mjs";
import { buildLegacySaleWrite, employeeRequestFingerprint, nextLegacyInvoiceNumber } from "./legacy-sale-write.mjs";
import { nextStockRevision, requireFreshOwnerSyncLease, requireOnlineRequest } from "./online-mode.mjs";

function fail(code, status = 409) { throw Object.assign(new Error(code), { code, status }); }
function safeId(value, code) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) fail(code, 400);
  return id;
}
function unwrapCollection(documents) {
  const rows = [];
  for (const doc of documents) {
    if (!doc || !doc.data) fail("legacy_record_corrupt", 503);
    if (doc.data.del === true) continue;
    if (typeof doc.data.u !== "number" || !Number.isFinite(doc.data.u) || typeof doc.data.d !== "string") {
      fail("legacy_record_corrupt", 503);
    }
    let record;
    try { record = JSON.parse(doc.data.d); } catch { fail("legacy_record_corrupt", 503); }
    if (!record || typeof record !== "object" || Array.isArray(record)) fail("legacy_record_corrupt", 503);
    rows.push(record);
  }
  return rows;
}
function registeredAccounts(sales, rate) {
  const all = buildCustomerCreditSnapshot(sales, rate);
  const deleted = new Set(sales.filter(row => row && row.type === "customerAccountDeleted")
    .map(row => String(row.customerKey || "")));
  const registered = new Set(sales.filter(row => row && row.type === "customerAccount" && !row.void)
    .map(row => String(row.customerKey || "")));
  return all.filter(account => registered.has(account.key) && !deleted.has(account.key));
}

export async function createEmployeeLegacySale({
  db, ownerUid, workspaceId, actorUid, sale, now = Date.now(), maxLeaseAgeMs = 30000
}) {
  const owner = safeId(ownerUid, "owner_not_configured");
  const workspace = safeId(workspaceId, "workspace_not_configured");
  const actor = safeId(actorUid, "invalid_actor");
  const operationId = safeId(sale && sale.idempotencyKey, "invalid_idempotency_key");
  const payloadHash = await employeeRequestFingerprint(sale);

  return db.runTransaction(async tx => {
    const member = await tx.get("workspaces/" + workspace + "/members/" + actor);
    if (!member.exists || member.data.role !== "employee" || member.data.active !== true) fail("employee_inactive", 403);

    const operationPath = "users/" + owner + "/employeeOperations/" + operationId;
    const priorOperation = await tx.get(operationPath);
    if (priorOperation.exists) {
      if (priorOperation.data.actorUid !== actor || priorOperation.data.payloadHash !== payloadHash) {
        fail("idempotency_key_reused", 409);
      }
      return priorOperation.data.safeReceipt;
    }

    const settingsPath = "users/" + owner + "/employeeGateway/settings";
    const settings = await tx.get(settingsPath);
    if (!settings.exists) fail("employee_gateway_not_configured", 503);
    requireOnlineRequest({ requestOnline: true, ownerOnlineOnly: settings.data.onlineOnly === true });
    requireFreshOwnerSyncLease({
      enabled: settings.data.employeeGatewayEnabled === true,
      ownerDeviceOnline: settings.data.ownerDeviceOnline === true,
      lastSuccessfulSyncAt: Number(settings.data.lastSuccessfulSyncAt),
      now: Number(now),
      maxAgeMs: maxLeaseAgeMs,
      pendingWrites: Number(settings.data.pendingWrites)
    });
    if (!Number.isSafeInteger(Number(settings.data.stockRevision)) || Number(settings.data.stockRevision) < 0) {
      fail("stock_revision_missing", 503);
    }
    const rate = Number(settings.data.usdToSypRate);
    if (!Number.isFinite(rate) || rate <= 0) fail("workspace_exchange_rate_missing", 503);

    const parent = "users/" + owner;
    const [stockDocs, movementDocs, saleDocs] = await Promise.all([
      tx.list(parent, "stk"),
      tx.list(parent, "mov"),
      tx.list(parent, "sal")
    ]);
    const materials = unwrapCollection(stockDocs);
    const movements = unwrapCollection(movementDocs);
    const sales = unwrapCollection(saleDocs);
    const stockProjection = buildLegacyStockProjection({ stk: materials, mov: movements, sal: sales });
    if (stockProjection.diagnostics.negativeBalanceCount) fail("legacy_stock_has_negative_balances", 409);
    const accounts = registeredAccounts(sales, rate);
    const prepared = prepareEmployeeInvoice({
      sale, materials, stockProjection, customerAccounts: accounts,
      exchangeRate: rate, actorUid: actor
    });
    const configuredNextNumber = Number(settings.data.nextInvoiceNumber);
    const invoiceNumber = Number.isSafeInteger(configuredNextNumber) && configuredNextNumber > 0
      ? configuredNextNumber
      : nextLegacyInvoiceNumber(sales);
    const write = await buildLegacySaleWrite(prepared, materials, {
      invoiceNumber, serverTimestamp: Number(now), actorUid: actor, payloadHash
    });
    const revision = nextStockRevision(Number(settings.data.stockRevision));
    const safeReceipt = {
      operationId,
      saleId: write.receipt.saleId,
      invoiceNumber: write.receipt.invoiceNumber,
      total: write.receipt.total,
      paid: write.receipt.paid,
      remaining: write.receipt.remaining,
      status: "committed"
    };

    tx.create(parent + "/sal/" + write.receipt.saleId, write.document);
    tx.create(operationPath, {
      operationId, actorUid: actor, payloadHash, safeReceipt, createdAt: Number(now)
    });
    tx.replace(settingsPath, {
      ...settings.data,
      stockRevision: revision,
      nextInvoiceNumber: invoiceNumber + 1
    }, settings.updateTime);
    return safeReceipt;
  });
}
