/**
 * Employee cash-sale commit coordinator.
 * The caller must pass an immutable, already validated gateway payload.
 * No application state is changed until the gateway returns a committed receipt.
 */
function reject(code, status = 409) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}

export async function commitEmployeeCashSale({
  enabled,
  online,
  sale,
  getIdToken,
  sendSale,
  applyCommittedReceipt,
  preserveDraft
}) {
  if (enabled !== true) reject("employee_gateway_disabled", 403);
  if (online !== true) reject("internet_connection_required", 503);
  if (!sale || typeof sale !== "object" || Array.isArray(sale)) reject("employee_sale_required", 400);
  const idempotencyKey = String(sale.idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey)) reject("invalid_idempotency_key", 400);
  if (typeof getIdToken !== "function" || typeof sendSale !== "function" ||
      typeof applyCommittedReceipt !== "function") reject("employee_sale_adapter_missing", 500);

  const request = Object.freeze({ ...sale });
  let token;
  try {
    token = await getIdToken();
  } catch {
    reject("employee_auth_unavailable", 503);
  }
  if (typeof token !== "string" || !token) reject("employee_auth_required", 401);

  let result;
  try {
    result = await sendSale({ token, sale: request });
  } catch (error) {
    if (typeof preserveDraft === "function") await preserveDraft(request, error);
    reject("server_commit_unavailable", 503);
  }

  if (!result || result.ok !== true || result.idempotencyKey !== idempotencyKey ||
      !result.receipt || result.receipt.status !== "committed" ||
      result.receipt.operationId !== idempotencyKey) {
    if (typeof preserveDraft === "function") await preserveDraft(request, null);
    reject("invalid_server_acknowledgement", 502);
  }

  await applyCommittedReceipt(result.receipt);
  return result.receipt;
}
