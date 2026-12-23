function fail(code, status = 409) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}

function safeId(value) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(id)) fail("owner_not_configured", 503);
  return id;
}

/**
 * Owner-only bootstrap read. This deliberately does not issue or renew a
 * manager-online lease; it only returns the authoritative transaction
 * revision and invoice counter needed to prepare a subsequent write.
 */
export async function readManagerState({ db, ownerUid, actorUid }) {
  const owner = safeId(ownerUid);
  const actor = safeId(actorUid);
  if (actor !== owner) fail("manager_owner_required", 403);
  if (!db || typeof db.runTransaction !== "function") fail("manager_state_database_unavailable", 503);

  return db.runTransaction(async tx => {
    const result = await tx.get("users/" + owner + "/employeeGateway/settings");
    if (!result.exists || !result.data || typeof result.data !== "object") {
      fail("employee_gateway_not_initialized", 503);
    }
    // Firestore settings are authoritative typed data: do not coerce strings,
    // fractions, or other values into valid transaction counters.
    const revision = result.data.stockRevision;
    const nextInvoiceNumber = result.data.nextInvoiceNumber;
    if (!Number.isSafeInteger(revision) || revision < 0) fail("stock_revision_missing", 503);
    if (!Number.isSafeInteger(nextInvoiceNumber) || nextInvoiceNumber < 1) fail("invoice_counter_missing", 503);
    return {
      enabled: result.data.employeeGatewayEnabled === true,
      onlineOnly: result.data.onlineOnly === true,
      stockRevision: revision,
      nextInvoiceNumber
    };
  });
}
