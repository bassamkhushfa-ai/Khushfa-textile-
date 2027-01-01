/**
 * Spark-compatible employee sale request contract.
 *
 * This validates a draft only. It does not write Firestore, change stock,
 * allocate invoice numbers, or authorize a sale. A manager must review and
 * commit the request through an authenticated, rules-protected transaction.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const REQUEST_ID = /^req_[A-Za-z0-9_-]{1,72}$/;
const ownKeysOnly = (value, allowed, code) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(code);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail(code);
};
const positive = value => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) fail("invalid_sale_quantity_or_price");
  return n;
};

export function validateEmployeeSaleRequest(input) {
  ownKeysOnly(input, new Set(["requestId", "kind", "createdAt", "customerName", "createdBy", "lines"]), "invalid_sale_request");
  const requestId = String(input.requestId || "");
  // Keep the ID contract identical to Firestore candidate rules and the
  // manager approval adapter, both of which require the "req_" prefix.
  if (!REQUEST_ID.test(requestId)) fail("invalid_sale_request_id");
  if (!["retail", "wholesale"].includes(input.kind)) fail("invalid_sale_kind");
  const createdBy = String(input.createdBy || "");
  if (!ID.test(createdBy)) fail("invalid_sale_request_actor");
  if (!Number.isSafeInteger(input.createdAt) || input.createdAt <= 0) fail("invalid_sale_request_date");
  const customerName = input.customerName == null ? "" : String(input.customerName).trim();
  if (customerName.length > 120) fail("invalid_customer_name");
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 20) fail("invalid_sale_lines");

  const lines = input.lines.map(line => {
    ownKeysOnly(line, new Set(["materialId", "rollId", "quantity", "salePrice"]), "invalid_sale_line");
    const materialId = String(line.materialId || "");
    const rollId = String(line.rollId || "");
    if (!ID.test(materialId) || !ID.test(rollId)) fail("invalid_sale_inventory_reference");
    return Object.freeze({
      materialId,
      rollId,
      quantity: positive(line.quantity),
      salePrice: positive(line.salePrice)
    });
  });

  return Object.freeze({
    requestId,
    kind: input.kind,
    createdAt: input.createdAt,
    customerName,
    createdBy,
    status: "pending",
    lines: Object.freeze(lines)
  });
}
