/**
 * Manager-only sale adapter for the deployed inventory and invoice schema.
 *
 * It derives stock from roll.open + immutable movements, serializes stock
 * writers through the manager-private material cost document, and writes only
 * fields allowed by the deployed schema. It deliberately does not update roll
 * documents with candidate-only available/revision/lastMovementId fields.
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
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

function movementBalance(opening, snapshots, materialId, rollId) {
  let balance = Number(opening);
  if (!Number.isFinite(balance) || balance < 0) fail("sale_roll_opening_invalid");
  for (const snapshot of snapshots) {
    if (!snapshot.exists()) continue;
    const movement = snapshot.data() || {};
    if (movement.mid !== materialId || movement.rid !== rollId) continue;
    if (movement.id !== snapshot.id || !["in", "out", "adj"].includes(movement.t)) {
      fail("sale_movement_schema_invalid");
    }
    const quantity = Number(movement.q);
    if (!Number.isFinite(quantity) || quantity === 0 ||
        (movement.t !== "adj" && quantity < 0)) fail("sale_movement_quantity_invalid");
    balance += movement.t === "out" ? -quantity : quantity;
  }
  balance = round(balance);
  if (balance < 0) fail("sale_roll_history_oversold");
  return balance;
}

export function createDeployedSchemaStoresSale(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.collection !== "function" || typeof api.where !== "function" ||
      typeof api.query !== "function" || typeof api.getDocs !== "function" ||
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
  const movementCollection = api.collection(db, ...root, "movements");

  const requestCollection = api.collection(db, ...root, "saleRequests");
  const requestRef = id => api.doc(db, ...root, "saleRequests", id);

  async function postSale(args = {}, approval = null) {
    const saleId = safeId(args.saleId, "invalid_store_sale_id", 60);
    if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 20) {
      fail("invalid_store_sale_lines");
    }
    const normalized = args.lines.map((line, index) => {
      const materialId = safeId(line?.materialId, "invalid_store_sale_material");
      const rollId = safeId(line?.rollId, "invalid_store_sale_roll");
      const name = String(line?.name ?? "").trim();
      if ((!approval && !name) || name.length > 160) fail("invalid_store_sale_line_name");
      const quantity = Number(line?.quantity);
      const salePrice = Number(line?.salePrice);
      if (!Number.isFinite(quantity) || quantity <= 0 ||
          !Number.isFinite(salePrice) || salePrice <= 0) fail("invalid_store_sale_line_amount");
      if (line?.external === true) fail("external_line_not_supported_by_deployed_stock_sale");
      return {
        materialId, rollId, name,
        num: line?.num == null ? undefined : String(line.num),
        roll: line?.roll == null ? undefined : String(line.roll),
        quantity: round(quantity),
        salePrice: round(salePrice, 4)
      };
    });
    const distinctKeys = [...new Set(normalized.map(line => line.materialId + "|" + line.rollId))].sort();
    if (distinctKeys.length > 4) fail("store_sale_exceeds_atomic_roll_limit");
    const materials = [...new Set(normalized.map(line => line.materialId))].sort();
    const queried = await api.getDocs(api.query(
      movementCollection, api.where("mid", "in", materials)
    ));
    const relevantMovementDocs = (queried.docs || []).filter(snapshot => {
      const movement = snapshot.data() || {};
      return normalized.some(line =>
        line.materialId === movement.mid && line.rollId === movement.rid
      );
    });
    if (relevantMovementDocs.length > 400) {
      fail("sale_movement_history_too_large_for_atomic_transaction");
    }

    const timestamp = Number(args.timestamp ?? Date.now());
    const date = String(args.date ?? "").trim();
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || !date || date.length > 20) {
      fail("invalid_store_sale_date");
    }
    const customer = String(args.customerName ?? "").trim();
    const phone = String(args.phone ?? "");
    const note = String(args.note ?? "");
    const customerKey = args.customerKey == null ? undefined : String(args.customerKey);
    // Deployed customerAccounts contains identity fields only; no published
    // ledger path exists for atomically updating a credit balance yet.
    if (customerKey !== undefined && customerKey.trim()) {
      fail("customer_account_ledger_not_supported_by_deployed_sale");
    }
    const discount = Number(args.discount ?? 0);
    const currency = String(args.currency ?? "USD");
    const kind = args.kind ?? "retail";
    const invoiceNo = String(args.invoiceNo ?? saleId);
    if (customer.length > 120 || phone.length > 40 || note.length > 500 ||
        (customerKey !== undefined && customerKey.length > 120) ||
        !Number.isFinite(discount) || discount < 0 ||
        !["USD", "SYP"].includes(currency) ||
        !["retail", "wholesale"].includes(kind) ||
        !invoiceNo.trim() || invoiceNo.length > 60) {
      fail("invalid_store_sale_header");
    }

    const saleDocumentRef = saleRef(saleId);
    const approvalRequestRef = approval ? requestRef(approval.requestId) : null;
    const lineRefs = normalized.map(line => lineRef(saleId, String(normalized.indexOf(line) + 1)));
    const materialsRefs = materials.map(materialRef);
    const rollsRefs = normalized.map(line => rollRef(line.materialId, line.rollId));
    const costsRefs = materials.map(costRef);
    const queriedMovementRefs = relevantMovementDocs.map(snapshot => movementRef(snapshot.id));
    const movementIds = distinctKeys.map((key, index) => "sale_" + saleId + "_" + index);
    const newMovementRefs = movementIds.map(movementRef);

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all([
        transaction.get(saleDocumentRef),
        ...(approval ? [transaction.get(approvalRequestRef)] : []),
        ...lineRefs.map(ref => transaction.get(ref)),
        transaction.get(financeRef(saleId)),
        ...materialsRefs.map(ref => transaction.get(ref)),
        ...rollsRefs.map(ref => transaction.get(ref)),
        ...costsRefs.map(ref => transaction.get(ref)),
        ...queriedMovementRefs.map(ref => transaction.get(ref)),
        ...newMovementRefs.map(ref => transaction.get(ref))
      ]);
      let cursor = 0;
      const saleSnap = snapshots[cursor++];
      const approvalRequestSnap = approval ? snapshots[cursor++] : null;
      const lineSnaps = snapshots.slice(cursor, cursor += lineRefs.length);
      const financeSnap = snapshots[cursor++];
      const materialSnaps = snapshots.slice(cursor, cursor += materialsRefs.length);
      const rollSnaps = snapshots.slice(cursor, cursor += rollsRefs.length);
      const costSnaps = snapshots.slice(cursor, cursor += costsRefs.length);
      const movementSnaps = snapshots.slice(cursor, cursor += queriedMovementRefs.length);
      const newMovementSnaps = snapshots.slice(cursor);
      if (saleSnap.exists()) fail("store_sale_already_exists");
      if (approval) {
        if (!approvalRequestSnap?.exists()) fail("sale_request_not_found");
        const request = approvalRequestSnap.data() || {};
        const requestKeys = [
          "requestId", "kind", "createdAt", "customerName", "createdBy", "status", "lines"
        ];
        const validRequestKeys = request && typeof request === "object" &&
          Object.keys(request).length === requestKeys.length &&
          Object.keys(request).every(key => requestKeys.includes(key)) &&
          requestKeys.every(key => Object.prototype.hasOwnProperty.call(request, key));
        if (!validRequestKeys || request.requestId !== approval.requestId ||
            request.status !== "pending" ||
            !Number.isSafeInteger(request.createdAt) || request.createdAt <= 0 ||
            typeof request.customerName !== "string" || request.customerName.length > 160 ||
            typeof request.createdBy !== "string" || !request.createdBy.trim() ||
            request.createdBy === session.uid ||
            !["retail", "wholesale"].includes(request.kind) ||
            request.kind !== kind || !Array.isArray(request.lines) ||
            request.lines.length !== normalized.length) fail("sale_request_not_pending_or_invalid");
        for (let index = 0; index < normalized.length; index++) {
          const requested = request.lines[index];
          const lineKeys = ["materialId", "rollId", "quantity", "salePrice"];
          if (!requested || typeof requested !== "object" ||
              Object.keys(requested).length !== lineKeys.length ||
              !Object.keys(requested).every(key => lineKeys.includes(key)) ||
              !lineKeys.every(key => Object.prototype.hasOwnProperty.call(requested, key)) ||
              typeof requested.materialId !== "string" || !requested.materialId.trim() || requested.materialId.length > 80 ||
              typeof requested.rollId !== "string" || !requested.rollId.trim() || requested.rollId.length > 80 ||
              typeof requested.quantity !== "number" || !Number.isFinite(requested.quantity) || requested.quantity <= 0 ||
              typeof requested.salePrice !== "number" || !Number.isFinite(requested.salePrice) || requested.salePrice <= 0) {
            fail("sale_request_not_pending_or_invalid");
          }
          const line = normalized[index];
          if (requested.materialId !== line.materialId || requested.rollId !== line.rollId ||
              requested.quantity !== line.quantity ||
              requested.salePrice !== line.salePrice) fail("sale_request_line_changed");
        }
        if (request.customerName.trim() !== customer) fail("sale_request_customer_changed");
      }
      if (lineSnaps.some(snap => snap.exists())) fail("store_sale_line_already_exists");
      if (financeSnap.exists()) fail("store_sale_private_finance_already_exists");
      if (materialSnaps.some(snap => !snap.exists())) fail("store_sale_material_not_found");
      if (rollSnaps.some(snap => !snap.exists())) fail("store_sale_roll_not_found");
      if (costSnaps.some(snap => !snap.exists())) fail("store_sale_roll_cost_missing");
      if (newMovementSnaps.some(snap => snap.exists())) fail("store_sale_movement_already_exists");

      const materialById = new Map(materials.map((id, index) => [id, materialSnaps[index].data()]));
      const costByMaterial = new Map(materials.map((id, index) => [id, costSnaps[index].data()]));
      const movementsByRoll = new Map();
      for (const snapshot of movementSnaps) {
        if (!snapshot.exists()) continue;
        const movement = snapshot.data() || {};
        const key = String(movement.mid) + "|" + String(movement.rid);
        if (!movementsByRoll.has(key)) movementsByRoll.set(key, []);
        movementsByRoll.get(key).push(snapshot);
      }
      const balances = Object.create(null);
      const costs = Object.create(null);
      const seenRolls = new Set();
      for (let index = 0; index < normalized.length; index++) {
        const line = normalized[index];
        const key = line.materialId + "|" + line.rollId;
        if (seenRolls.has(key)) continue;
        seenRolls.add(key);
        const material = materialById.get(line.materialId);
        const roll = rollSnaps[index].data();
        if (material.id !== line.materialId || roll.id !== line.rollId ||
            typeof roll.name !== "string" || !Number.isFinite(Number(roll.open)) ||
            Number(roll.open) < 0 ||
            (roll.warehouse != null && !["1", "2", "3"].includes(String(roll.warehouse)))) {
          fail("store_sale_roll_schema_invalid");
        }
        const history = movementsByRoll.get(key) || [];
        const available = movementBalance(roll.open, history, line.materialId, line.rollId);
        const materialCost = costByMaterial.get(line.materialId);
        const rollCost = materialCost.rolls?.[line.rollId];
        if (!rollCost || Number(rollCost.quantity) !== available ||
            !Number.isSafeInteger(rollCost.revision) || rollCost.revision < 1) {
          fail("store_sale_roll_cost_missing_or_mismatched");
        }
        balances[key] = { available, revision: rollCost.revision };
        costs[key] = { ...rollCost, materialId: line.materialId, rollId: line.rollId };
      }

      const plan = planStoresSale({
        saleId, kind, actorUid: session.uid, createdAt: timestamp,
        customerName: customer,
        lines: normalized.map(line => ({
          materialId: line.materialId, rollId: line.rollId,
          quantity: line.quantity, salePrice: line.salePrice
        })),
        balances, costs
      });
      const total = plan.saleDocument.total;
      if (discount >= total) fail("store_sale_discount_must_be_less_than_total");
      const updateByKey = new Map(plan.stockUpdates.map(update => [update.key, update]));
      const movementEntries = distinctKeys.map((key, index) => {
        const update = updateByKey.get(key);
        if (!update) fail("store_sale_stock_plan_missing");
        const [materialId, ...rollParts] = key.split("|");
        return {
          update, materialId, rollId: rollParts.join("|"),
          movementId: movementIds[index], ref: newMovementRefs[index]
        };
      });

      // All transaction reads complete before the first write.
      const stamp = api.serverTimestamp();
      const header = {
        id: saleId, no: invoiceNo, ts: timestamp, d: date,
        cust: customer, kind, type: kind, currency, disc: discount,
        note, void: false,
        ...(customerKey === undefined ? {} : { customerKey }),
        ...(phone ? { phone } : {})
      };
      if (!Object.values(header).every(scalar)) fail("invalid_store_sale_header");
      transaction.set(saleDocumentRef, header);
      for (let index = 0; index < normalized.length; index++) {
        const line = normalized[index];
        const material = materialById.get(line.materialId);
        const roll = rollSnaps[index].data();
        const document = {
          mid: line.materialId, rid: line.rollId,
          name: line.name || String(material.name || line.materialId),
          q: line.quantity, p: line.salePrice, external: false,
          ...(line.num === undefined && (!approval || material.num == null) ? {} : { num: line.num ?? String(material.num) }),
          ...(line.roll === undefined && (!approval || roll.name == null) ? {} : { roll: line.roll ?? String(roll.name) })
        };
        if (!Object.values(document).every(scalar)) fail("invalid_store_sale_line");
        transaction.set(lineRefs[index], document);
      }
      const mergedCosts = new Map();
      for (const entry of movementEntries) {
        const costUpdate = plan.costUpdates.find(item => item.key === entry.update.key);
        const rolls = mergedCosts.get(entry.materialId) ||
          { ...(costByMaterial.get(entry.materialId).rolls || {}) };
        rolls[entry.rollId] = {
          quantity: costUpdate.quantity,
          remainingCostValue: costUpdate.remainingCostValue,
          averageUnitCost: costUpdate.averageUnitCost,
          revision: costUpdate.revision
        };
        mergedCosts.set(entry.materialId, rolls);
        transaction.set(entry.ref, {
          id: entry.movementId, mid: entry.materialId, rid: entry.rollId,
          t: "out", q: entry.update.quantity, ts: timestamp, d: date
        });
      }
      for (const [materialId, rolls] of mergedCosts) {
        transaction.set(costRef(materialId), {
          ...costByMaterial.get(materialId),
          materialId, rolls, updatedAt: stamp, updatedBy: session.uid
        });
      }
      const netTotal = round(total - discount);
      const costOfGoods = plan.privateFinanceDocument.costOfGoods;
      transaction.set(financeRef(saleId), {
        ...plan.privateFinanceDocument,
        revenue: netTotal,
        grossProfit: round(netTotal - costOfGoods, 4),
        createdAt: stamp, updatedAt: stamp, actorUid: session.uid
      });
      if (approval) {
        transaction.update(approvalRequestRef, {
          status: "approved",
          saleId,
          reviewedBy: session.uid,
          reviewedAt: stamp
        });
      }
      return Object.freeze({
        saleId, invoiceNo, total, discount, netTotal,
        lineCount: normalized.length, rollCount: movementEntries.length,
        status: "posted"
      });
    });
  }

  async function approveSaleRequest({ requestId, saleId, invoiceNo, date, timestamp, currency = "USD", discount = 0 } = {}) {
    const id = safeId(requestId, "invalid_sale_request_id", 80);
    if (!/^req_[A-Za-z0-9_-]{1,72}$/.test(id)) fail("invalid_sale_request_id");
    const queryResult = await api.getDocs(api.query(
      requestCollection, api.where("requestId", "==", id)
    ));
    const matches = queryResult.docs || [];
    if (matches.length !== 1 || matches[0].id !== id) fail("sale_request_not_found_or_ambiguous");
    const request = matches[0].data() || {};
    const requestKeys = [
      "requestId", "kind", "createdAt", "customerName", "createdBy", "status", "lines"
    ];
    const validRequestKeys = request && typeof request === "object" &&
      Object.keys(request).every(key => requestKeys.includes(key)) &&
      requestKeys.every(key => Object.prototype.hasOwnProperty.call(request, key));
    if (!validRequestKeys || request.requestId !== id || request.status !== "pending" ||
        !["retail", "wholesale"].includes(request.kind) ||
        !Number.isSafeInteger(request.createdAt) || request.createdAt <= 0 ||
        typeof request.customerName !== "string" || request.customerName.length > 160 ||
        typeof request.createdBy !== "string" || !request.createdBy.trim() ||
        request.createdBy === session.uid ||
        !Array.isArray(request.lines) || request.lines.length < 1 || request.lines.length > 20) {
      fail("sale_request_not_pending_or_invalid");
    }
    const lineKeys = ["materialId", "rollId", "quantity", "salePrice"];
    const lines = request.lines.map(line => {
      if (!line || typeof line !== "object" ||
          Object.keys(line).length !== lineKeys.length ||
          !lineKeys.every(key => Object.prototype.hasOwnProperty.call(line, key)) ||
          Object.keys(line).some(key => !lineKeys.includes(key)) ||
          typeof line.materialId !== "string" || !line.materialId.trim() || line.materialId.length > 80 ||
          typeof line.rollId !== "string" || !line.rollId.trim() || line.rollId.length > 80 ||
          typeof line.quantity !== "number" || !Number.isFinite(line.quantity) || line.quantity <= 0 ||
          typeof line.salePrice !== "number" || !Number.isFinite(line.salePrice) || line.salePrice <= 0) {
        fail("sale_request_not_pending_or_invalid");
      }
      return {
        materialId: line.materialId,
        rollId: line.rollId,
        quantity: line.quantity,
        salePrice: line.salePrice
      };
    });
    return postSale({
      saleId, invoiceNo, date, timestamp, currency, discount,
      kind: request.kind,
      customerName: String(request.customerName ?? ""),
      lines
    }, { requestId: id });
  }

  return Object.freeze({ postSale, approveSaleRequest });
}
