/**
 * Manager-only sale adapter for the nested stores inventory contract.
 * Invoice header, invoice lines, guarded roll balances, immutable movements,
 * and manager-private roll cost/profit are committed atomically.
 *
 * This is a development candidate. Employee sale approval, account-ledger
 * integration, void/restore and all legacy writer paths remain separate work.
 */
import { planStoresSale } from "./stores-sale-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const scalar = value => value == null || ["string", "number", "boolean"].includes(typeof value);

export function createProductionStoresSale(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.email !== "string" || !session.email.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.runTransaction !== "function" || typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const materialRef = id => api.doc(db, ...root, "inventory", id);
  const rollRef = (mid, rid) => api.doc(db, ...root, "inventory", mid, "rolls", rid);
  const costRef = mid => api.doc(db, ...root, "privateFinanceInventory", mid);
  const saleRef = id => api.doc(db, ...root, "sales", id);
  const lineRef = (sid, lid) => api.doc(db, ...root, "sales", sid, "lines", lid);
  const movementRef = id => api.doc(db, ...root, "movements", id);
  const financeRef = id => api.doc(db, ...root, "privateFinanceSales", id);

  async function postSale(args = {}) {
    const saleId = safeId(args.saleId, "invalid_store_sale_id", 60);
    if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 20) {
      fail("invalid_store_sale_lines");
    }
    const normalized = args.lines.map((line, index) => {
      const materialId = safeId(line?.materialId, "invalid_store_sale_material");
      const rollId = safeId(line?.rollId, "invalid_store_sale_roll");
      const name = String(line?.name ?? "").trim();
      if (!name || name.length > 160) fail("invalid_store_sale_line_name");
      const quantity = Number(line?.quantity);
      const salePrice = Number(line?.salePrice);
      if (!Number.isFinite(quantity) || quantity <= 0 ||
          !Number.isFinite(salePrice) || salePrice <= 0) fail("invalid_store_sale_line_amount");
      if (line?.external === true) fail("external_line_not_supported_by_guarded_stock_sale");
      return {
        materialId, rollId, name,
        num: line?.num == null ? undefined : String(line.num),
        roll: line?.roll == null ? undefined : String(line.roll),
        external: false,
        quantity: round(quantity),
        salePrice: round(salePrice, 4),
        lineId: String(index + 1)
      };
    });
    const distinctKeys = [...new Set(normalized.map(line => line.materialId + "|" + line.rollId))].sort();
    if (distinctKeys.length > 4) fail("store_sale_exceeds_atomic_roll_limit");

    const date = String(args.date ?? "").trim();
    const timestamp = Number(args.timestamp ?? Date.now());
    if (!date || date.length > 20 || !Number.isFinite(timestamp) || timestamp <= 0) {
      fail("invalid_store_sale_date");
    }
    const customer = String(args.customerName ?? "").trim();
    if (customer.length > 120) fail("invalid_store_sale_customer");
    const discount = Number(args.discount ?? 0);
    if (!Number.isFinite(discount) || discount < 0) fail("invalid_store_sale_discount");
    const currency = String(args.currency ?? "USD");
    if (!["USD", "SYP"].includes(currency)) fail("invalid_store_sale_currency");
    const kind = args.kind ?? "retail";
    if (!["retail", "wholesale"].includes(kind)) fail("invalid_store_sale_kind");
    const note = String(args.note ?? "");
    const phone = String(args.phone ?? "");
    const customerKey = args.customerKey == null ? undefined : String(args.customerKey);
    if (note.length > 500 || phone.length > 40 ||
        (customerKey !== undefined && customerKey.length > 120)) fail("invalid_store_sale_header");
    const invoiceNo = String(args.invoiceNo ?? saleId);
    if (!invoiceNo.trim() || invoiceNo.length > 60) fail("invalid_store_sale_number");

    const materials = [...new Set(normalized.map(line => line.materialId))].sort();
    const saleDocumentRef = saleRef(saleId);
    const lineRefs = normalized.map(line => lineRef(saleId, line.lineId));
    const materialsRefs = materials.map(materialRef);
    const rollsRefs = normalized.map(line => rollRef(line.materialId, line.rollId));
    const costsRefs = materials.map(costRef);

    return api.runTransaction(db, async transaction => {
      const [saleSnap, lineSnaps, financeSnap, materialSnaps, rollSnaps, costSnaps] = await Promise.all([
        transaction.get(saleDocumentRef),
        Promise.all(lineRefs.map(ref => transaction.get(ref))),
        transaction.get(financeRef(saleId)),
        Promise.all(materialsRefs.map(ref => transaction.get(ref))),
        Promise.all(rollsRefs.map(ref => transaction.get(ref))),
        Promise.all(costsRefs.map(ref => transaction.get(ref)))
      ]);
      if (saleSnap.exists()) fail("store_sale_already_exists");
      if (lineSnaps.some(snap => snap.exists())) fail("store_sale_line_already_exists");
      if (financeSnap.exists()) fail("store_sale_private_finance_already_exists");
      if (materialSnaps.some(snap => !snap.exists())) fail("store_sale_material_not_found");
      if (rollSnaps.some(snap => !snap.exists())) fail("store_sale_roll_not_found");
      if (costSnaps.some(snap => !snap.exists())) fail("store_sale_roll_cost_missing");

      const materialById = new Map(materials.map((id, i) => [id, materialSnaps[i].data()]));
      const costByMaterial = new Map(materials.map((id, i) => [id, costSnaps[i].data()]));
      const balances = Object.create(null);
      const costs = Object.create(null);
      for (let i = 0; i < normalized.length; i++) {
        const line = normalized[i];
        const material = materialById.get(line.materialId);
        const roll = rollSnaps[i].data();
        if (material.id !== line.materialId || roll.id !== line.rollId ||
            typeof roll.name !== "string" || !Number.isFinite(Number(roll.available)) ||
            roll.available <= 0 || !Number.isSafeInteger(roll.revision) || roll.revision < 1 ||
            !["1", "2", "3", null, undefined].includes(roll.warehouse)) {
          fail("store_sale_roll_balance_invalid");
        }
        const key = line.materialId + "|" + line.rollId;
        balances[key] = { available: Number(roll.available), revision: roll.revision };
        const materialCost = costByMaterial.get(line.materialId);
        const rollCost = materialCost.rolls?.[line.rollId];
        if (!rollCost || Number(rollCost.quantity) !== Number(roll.available)) {
          fail("store_sale_roll_cost_missing_or_mismatched");
        }
        costs[key] = { ...rollCost, materialId: line.materialId, rollId: line.rollId };
      }

      const plan = planStoresSale({
        saleId, kind, actorUid: session.uid, createdAt: Math.trunc(timestamp),
        customerName: customer,
        lines: normalized.map(line => ({
          materialId: line.materialId, rollId: line.rollId,
          quantity: line.quantity, salePrice: line.salePrice
        })),
        balances, costs
      });
      const total = plan.saleDocument.total;
      if (discount > total) fail("store_sale_discount_exceeds_total");
      const movementEntries = plan.stockUpdates.map((update, index) => {
        const [materialId, ...rollParts] = update.key.split("|");
        const rollId = rollParts.join("|");
        const movementId = "sale_" + saleId + "_" + index;
        return { update, materialId, rollId, movementId, ref: movementRef(movementId) };
      });
      const movementSnaps = await Promise.all(movementEntries.map(item => transaction.get(item.ref)));
      if (movementSnaps.some(snap => snap.exists())) fail("store_sale_movement_already_exists");

      // All reads complete before the first write.
      const stamp = api.serverTimestamp();
      const header = {
        id: saleId,
        no: invoiceNo,
        ts: Math.trunc(timestamp),
        d: date,
        cust: customer,
        kind,
        type: kind,
        currency,
        disc: discount,
        note,
        void: false,
        ...(customerKey === undefined ? {} : { customerKey }),
        ...(phone ? { phone } : {})
      };
      if (!Object.values(header).every(scalar)) fail("invalid_store_sale_header");
      transaction.set(saleDocumentRef, header);
      for (let i = 0; i < normalized.length; i++) {
        const line = normalized[i];
        const document = {
          mid: line.materialId,
          rid: line.rollId,
          name: line.name,
          q: line.quantity,
          p: line.salePrice,
          ...(line.num === undefined ? {} : { num: line.num }),
          ...(line.roll === undefined ? {} : { roll: line.roll }),
          external: false
        };
        if (!Object.values(document).every(scalar)) fail("invalid_store_sale_line");
        transaction.set(lineRefs[i], document);
      }

      const costUpdatesByMaterial = new Map();
      for (const entry of movementEntries) {
        const costUpdate = plan.costUpdates.find(item => item.key === entry.update.key);
        const currentMap = costUpdatesByMaterial.get(entry.materialId) ||
          { ...(costByMaterial.get(entry.materialId).rolls || {}) };
        currentMap[entry.rollId] = {
          quantity: costUpdate.quantity,
          remainingCostValue: costUpdate.remainingCostValue,
          averageUnitCost: costUpdate.averageUnitCost,
          revision: costUpdate.revision
        };
        costUpdatesByMaterial.set(entry.materialId, currentMap);
        transaction.update(rollRef(entry.materialId, entry.rollId), {
          available: entry.update.nextAvailable,
          revision: entry.update.nextRevision,
          lastMovementId: entry.movementId
        });
        transaction.set(entry.ref, {
          id: entry.movementId, mid: entry.materialId, rid: entry.rollId,
          t: "out", q: entry.update.quantity, ts: Math.trunc(timestamp), d: date
        });
      }
      for (const [materialId, rolls] of costUpdatesByMaterial) {
        transaction.update(costRef(materialId), {
          rolls, updatedAt: stamp, updatedBy: session.uid
        });
      }
      transaction.set(financeRef(saleId), {
        ...plan.privateFinanceDocument,
        createdAt: stamp, updatedAt: stamp, actorUid: session.uid
      });
      return Object.freeze({
        saleId, invoiceNo, total, discount, netTotal: round(total - discount),
        lineCount: normalized.length, rollCount: movementEntries.length,
        status: "posted"
      });
    });
  }

  return Object.freeze({ postSale });
}
