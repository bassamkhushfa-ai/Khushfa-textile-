/**
 * Pure plan for direct employee sales against the deployed invoice schema.
 *
 * EXPERIMENTAL: this planner is not wired to Firestore or the employee UI.
 * It targets the existing nested inventory roll balance contract (available,
 * revision, lastMovementId), not a second employee-only balance collection.
 * It still needs a reviewed employee Firestore rules delta and every manager
 * stock writer must maintain the same roll balance contract before enabling.
 * It intentionally never accepts or emits purchase cost, margin, or profit.
 */
import { readNestedRollGuard } from "./stores-production-nested-roll-guard.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round = (value, places = 4) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const scalar = value => value == null || ["string", "number", "boolean"].includes(typeof value);

export function planProductionEmployeeDirectSale(args = {}) {
  const session = args.session;
  if (!session || session.role !== "employee" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_employee_required");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const saleId = safeId(args.saleId, "invalid_employee_sale_id", 60);
  if (!Array.isArray(args.lines) || args.lines.length < 1 || args.lines.length > 20) {
    fail("invalid_employee_sale_lines");
  }
  const timestamp = Number(args.timestamp);
  const date = String(args.date ?? "").trim();
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || !date || date.length > 20) {
    fail("invalid_employee_sale_date");
  }
  const invoiceNo = String(args.invoiceNo ?? saleId).trim();
  const customer = String(args.customerName ?? "").trim();
  const phone = String(args.phone ?? "");
  const note = String(args.note ?? "");
  const currency = String(args.currency ?? "USD");
  const kind = String(args.kind ?? "retail");
  const discount = Number(args.discount ?? 0);
  if (!invoiceNo || invoiceNo.length > 60 || customer.length > 120 ||
      phone.length > 40 || note.length > 500 ||
      !["USD", "SYP"].includes(currency) ||
      !["retail", "wholesale"].includes(kind) ||
      !Number.isFinite(discount) || discount < 0) {
    fail("invalid_employee_sale_header");
  }

  const lines = args.lines.map((line, index) => {
    const materialId = safeId(line?.materialId, "invalid_employee_sale_material");
    const rollId = safeId(line?.rollId, "invalid_employee_sale_roll");
    const name = String(line?.name ?? "").trim();
    const quantity = Number(line?.quantity);
    const salePrice = Number(line?.salePrice);
    if (!name || name.length > 160 || !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(salePrice) || salePrice <= 0 || line?.external === true) {
      fail("invalid_employee_sale_line");
    }
    const num = line?.num == null ? undefined : String(line.num);
    const roll = line?.roll == null ? undefined : String(line.roll);
    if ((num !== undefined && num.length > 80) || (roll !== undefined && roll.length > 80)) {
      fail("invalid_employee_sale_line_label");
    }
    return Object.freeze({
      index, materialId, rollId, name, quantity: round(quantity, 2),
      salePrice: round(salePrice, 4), num, roll
    });
  });

  const keys = [...new Set(lines.map(line => line.materialId + "|" + line.rollId))].sort();
  if (keys.length > 4) fail("employee_sale_exceeds_atomic_roll_limit");
  const balances = args.balances;
  if (!balances || typeof balances !== "object" || Array.isArray(balances)) {
    fail("employee_sale_stock_balances_required");
  }

  const deductions = keys.map((key, index) => {
    const [materialId, rollId] = key.split("|");
    const balance = balances[key];
    if (!balance || typeof balance !== "object") fail("employee_sale_roll_balance_missing");
    const guard = readNestedRollGuard({
      roll: balance.roll,
      rollId,
      ledgerAvailable: balance.ledgerAvailable,
      movements: balance.movements
    });
    const available = guard.available;
    const revision = guard.revision;
    const quantity = round(lines.filter(line =>
      line.materialId === materialId && line.rollId === rollId
    ).reduce((sum, line) => sum + line.quantity, 0), 2);
    if (quantity > available) fail("insufficient_roll_stock");
    const movementId = "emp_sale_" + saleId + "_" + index;
    safeId(movementId, "invalid_employee_sale_movement_id", 120);
    return Object.freeze({
      materialId, rollId, quantity, movementId,
      beforeQuantity: available, afterQuantity: round(available - quantity, 2),
      beforeRevision: revision, afterRevision: revision + 1
    });
  });

  const total = round(lines.reduce((sum, line) => sum + line.quantity * line.salePrice, 0), 2);
  if (discount >= total) fail("employee_sale_discount_must_be_less_than_total");
  const netTotal = round(total - discount, 2);
  const header = {
    id: saleId, no: invoiceNo, ts: timestamp, d: date, cust: customer,
    kind, type: kind, currency, disc: round(discount, 2), note, void: false,
    ...(phone ? { phone } : {})
  };
  if (!Object.values(header).every(scalar)) fail("invalid_employee_sale_header");

  const movementByRoll = new Map(deductions.map(item => [
    item.materialId + "|" + item.rollId, item.movementId
  ]));
  const invoiceLines = lines.map(line => ({
    mid: line.materialId, rid: line.rollId, name: line.name,
    movementId: movementByRoll.get(line.materialId + "|" + line.rollId),
    q: line.quantity, p: line.salePrice, external: false,
    ...(line.num === undefined ? {} : { num: line.num }),
    ...(line.roll === undefined ? {} : { roll: line.roll })
  }));
  const movements = deductions.map(item => ({
    id: item.movementId, mid: item.materialId, rid: item.rollId,
    t: "out", q: item.quantity, ts: timestamp, d: date, saleId
  }));
  const stockGuards = deductions.map(item => ({
    id: item.rollId,
    materialId: item.materialId, rollId: item.rollId,
    available: item.afterQuantity, revision: item.afterRevision,
    lastMovementId: item.movementId
  }));

  // The roll guard is the existing nested inventory roll document. A future
  // transaction must read each roll and atomically write header + nested lines
  // + movements + roll available/revision/lastMovementId; rules must bind them.
  const paths = Object.freeze({
    sale: "stores/" + storeId + "/sales/" + saleId,
    lines: Object.freeze(lines.map(line =>
      "stores/" + storeId + "/sales/" + saleId + "/lines/" + (line.index + 1)
    )),
    movements: Object.freeze(movements.map(item =>
      "stores/" + storeId + "/movements/" + item.id
    )),
    stockGuards: Object.freeze(stockGuards.map(item =>
      "stores/" + storeId + "/inventory/" + item.materialId + "/rolls/" + item.rollId
    ))
  });

  return Object.freeze({
    saleId, invoiceNo, total, discount: round(discount, 2), netTotal,
    lineCount: lines.length, rollCount: deductions.length,
    header: Object.freeze(header),
    lines: Object.freeze(invoiceLines.map(Object.freeze)),
    movements: Object.freeze(movements.map(Object.freeze)),
    stockGuards: Object.freeze(stockGuards.map(Object.freeze)),
    deductions: Object.freeze(deductions),
    paths
  });
}
