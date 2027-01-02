/**
 * Read adapter for the deployed stores invoice shape.
 *
 * Production stores invoices keep scalar header fields at sales/{saleId}
 * and line documents at sales/{saleId}/lines/{lineId}. This adapter exposes
 * a read-only view model; totals are derived and never written back.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const finiteAmount = (value, code, { positive = false } = {}) => {
  if (value == null || (typeof value === "string" && !value.trim())) fail(code);
  const number = Number(value);
  if (!Number.isFinite(number) || (positive && number <= 0)) fail(code);
  return number;
};
const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
const timestampMillis = value => {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000;
  return finiteAmount(value, "invalid_store_sale_timestamp", { positive: true });
};

function normalizeLine(snapshot) {
  const raw = snapshot.data() || {};
  const name = String(raw.name ?? "").trim();
  const quantity = finiteAmount(raw.q, "invalid_store_sale_line_quantity", { positive: true });
  const salePrice = finiteAmount(raw.p, "invalid_store_sale_line_price");
  if (!name || salePrice < 0) fail("invalid_store_sale_line");
  return Object.freeze({
    id: snapshot.id,
    lineId: snapshot.id,
    materialId: raw.mid == null ? null : String(raw.mid),
    rollId: raw.rid == null ? null : String(raw.rid),
    name,
    number: raw.num == null ? "" : String(raw.num),
    roll: raw.roll == null ? "" : String(raw.roll),
    external: raw.external === true,
    quantity,
    salePrice,
    lineTotal: round(quantity * salePrice),
    q: quantity,
    p: salePrice
  });
}

function normalizeHeader(snapshot, lines) {
  const raw = snapshot.data() || {};
  const id = safeId(raw.id ?? snapshot.id, "invalid_store_sale_id");
  if (id !== snapshot.id) fail("store_sale_document_id_mismatch");
  const timestamp = timestampMillis(raw.ts);
  const discount = finiteAmount(raw.disc ?? 0, "invalid_store_sale_discount");
  if (discount < 0) fail("invalid_store_sale_discount");
  const total = round(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  if (discount > total) fail("store_sale_discount_exceeds_total");
  return Object.freeze({
    id,
    saleId: id,
    invoiceNo: String(raw.no ?? id),
    no: String(raw.no ?? id),
    timestamp,
    ts: timestamp,
    createdAt: timestamp,
    date: String(raw.d ?? ""),
    d: String(raw.d ?? ""),
    customerName: String(raw.cust ?? ""),
    cust: String(raw.cust ?? ""),
    phone: String(raw.phone ?? ""),
    customerKey: raw.customerKey == null ? null : String(raw.customerKey),
    kind: String(raw.kind ?? raw.type ?? "retail"),
    type: String(raw.type ?? raw.kind ?? "retail"),
    currency: String(raw.currency ?? "USD"),
    discount,
    disc: discount,
    note: String(raw.note ?? ""),
    void: raw.void === true,
    status: raw.void === true ? "void" : "posted",
    total,
    netTotal: round(total - discount),
    lines: Object.freeze(lines),
    priceOverrides: Object.freeze({})
  });
}

export function createProductionStoresSaleReader(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }
  if (!api || typeof api.collection !== "function" || typeof api.getDocs !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];

  async function readSale(snapshot) {
    const saleId = safeId(snapshot.id, "invalid_store_sale_id");
    const lineSnapshot = await api.getDocs(api.collection(
      db, ...root, "sales", saleId, "lines"
    ));
    const lines = lineSnapshot.docs.map(normalizeLine);
    lines.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    return normalizeHeader(snapshot, lines);
  }

  async function listSales({ limit = 50 } = {}) {
    const count = Number(limit);
    if (!Number.isInteger(count) || count < 1 || count > 100) fail("invalid_store_sale_read_limit");
    const salesRef = api.collection(db, ...root, "sales");
    const salesQuery = typeof api.query === "function" && typeof api.orderBy === "function" && typeof api.limit === "function"
      ? api.query(salesRef, api.orderBy("ts", "desc"), api.limit(count))
      : salesRef;
    const snapshot = await api.getDocs(salesQuery);
    const sales = await Promise.all(snapshot.docs.map(readSale));
    sales.sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id));
    return Object.freeze(sales.slice(0, count));
  }

  return Object.freeze({ listSales });
}
