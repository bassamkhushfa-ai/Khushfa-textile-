import {
  planRollMovement,
  planRollTransfer,
  planRollSale,
  planRollPurchase,
  planRollSaleStateChange,
  assertRollSalePlanCurrent
} from "./roll-stock-ledger.mjs";
import { planLegacyPurchaseLedgerCommand } from "./legacy-purchase-command.mjs";
import { planMaterialArchive } from "./material-archive-plan.mjs";

function fail(code) { throw Object.assign(new Error(code), { code }); }
function safeId(value, code) {
  const text = String(value ?? "");
  if (!text || text.length > 120 || text.includes("/") || text.includes("|")) fail(code || "invalid_stock_identity");
  return text;
}
export function rollBalanceDocumentId(materialId, rollId) {
  return encodeURIComponent(materialId) + "|" + encodeURIComponent(rollId);
}

/**
 * Owner-only Firestore adapter. Every balance mutation and immutable movement
 * record is committed in one transaction. It deliberately refuses to seed
 * missing balances; migration must be separately audited and approved.
 */
export function createRollStockFirestore(api, db, session) {
  if (!api || !db || !session || session.role !== "owner" ||
      typeof session.uid !== "string" || !session.uid ||
      session.workspaceId !== session.uid) fail("active_owner_session_required");
  for (const name of ["doc", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const root = ["workspaces", session.workspaceId];
  const balanceRef = (materialId, rollId) =>
    api.doc(db, ...root, "rollBalances", rollBalanceDocumentId(materialId, rollId));
  const movementRef = movementId => api.doc(db, ...root, "stockMovements", movementId);
  const saleRef = saleId => api.doc(db, ...root, "stockSales", saleId);
  const saleStateRef = saleId => api.doc(db, ...root, "stockSaleStates", saleId);
  const saleStateChangeRef = changeId => api.doc(db, ...root, "stockSaleStateChanges", changeId);
  const archiveRef = (materialId, rollId) => api.doc(db, ...root, "stockRollArchives", rollBalanceDocumentId(materialId, rollId));
  const materialArchiveRef = materialId => api.doc(db, ...root, "stockMaterialArchives", encodeURIComponent(materialId));

  async function postMovement(args) {
    const materialId = safeId(args.materialId);
    const rollId = safeId(args.rollId);
    const movementId = safeId(args.movementId, "invalid_stock_movement_id");
    const { type } = args;
    const quantity = Number(args.quantity);
    if (!["in", "out", "adj"].includes(type) || !Number.isFinite(quantity) ||
        (type === "adj" ? quantity === 0 : quantity <= 0)) fail("invalid_roll_movement");
    const ref = movementRef(movementId);
    const balRef = balanceRef(materialId, rollId);
    const legacyEntries = [];
    const movementLegacy = args.legacyWrite || null;
    const stockLegacy = args.legacyStockWrite || null;
    if (movementLegacy) {
      if (String(movementLegacy.collection || "") !== "mov" || String(movementLegacy.id || "") !== movementId ||
          !movementLegacy.record || typeof movementLegacy.record !== "object" || String(movementLegacy.record.id) !== movementId) {
        fail("invalid_legacy_movement_write");
      }
      const record = movementLegacy.record;
      if (String(record.mid) !== materialId || String(record.rid) !== rollId ||
          String(record.t) !== type || !Number.isFinite(Number(record.q)) ||
          Number(record.q) !== quantity) fail("legacy_movement_payload_mismatch");
      legacyEntries.push({ collection: "mov", id: movementId, record });
    }
    if (stockLegacy) {
      const id = safeId(stockLegacy.id, "invalid_legacy_stock_document");
      if (String(stockLegacy.collection || "") !== "stk" || !stockLegacy.record ||
          typeof stockLegacy.record !== "object" || String(stockLegacy.record.id) !== id) {
        fail("invalid_legacy_stock_write");
      }
      const material = stockLegacy.record;
      const containsRoll = Array.isArray(material.rolls) && material.rolls.some(roll =>
        roll && String(roll.id) === rollId && String(material.id) === materialId
      );
      if (!containsRoll) fail("legacy_stock_roll_mismatch");
      legacyEntries.push({ collection: "stk", id, record: material });
    }
    const legacyKeys = legacyEntries.map(entry => entry.collection + "|" + entry.id);
    if (new Set(legacyKeys).size !== legacyKeys.length) fail("duplicate_legacy_movement_document");
    legacyEntries.forEach(entry => {
      const expected = entry.collection === "mov" ? movementLegacy.expectedU : stockLegacy.expectedU;
      entry.expectedU = expected == null ? null : Number(expected);
      if (entry.expectedU !== null && (!Number.isFinite(entry.expectedU) || entry.expectedU < 0)) {
        fail("invalid_legacy_movement_baseline");
      }
      entry.ref = api.doc(db, "users", session.uid, entry.collection, entry.id);
    });
    return api.runTransaction(db, async transaction => {
      const [balanceSnap, movementSnap, archiveSnap, materialArchiveSnap, legacySnaps] = await Promise.all([
        transaction.get(balRef), transaction.get(ref), transaction.get(archiveRef(materialId, rollId)),
        transaction.get(materialArchiveRef(materialId)),
        Promise.all(legacyEntries.map(entry => transaction.get(entry.ref)))
      ]);
      if (materialArchiveSnap.exists()) fail("material_archived");
      if (archiveSnap.exists()) fail("roll_archived");
      if (movementSnap.exists()) fail("stock_movement_already_exists");
      let update;
      if (!balanceSnap.exists()) {
        if (type !== "in") fail("roll_balance_not_migrated");
        update = {
          previousAvailable: 0, nextAvailable: Math.round(quantity * 100) / 100,
          nextRevision: 1
        };
        if (update.nextAvailable <= 0) fail("invalid_roll_movement_quantity");
        transaction.set(balRef, {
          materialId, rollId, available: update.nextAvailable, revision: 1,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid,
          lastMovementId: movementId
        });
      } else {
        const current = balanceSnap.data();
        const key = materialId + "|" + rollId;
        const plan = planRollMovement(
          { [key]: { available: current.available, revision: current.revision } },
          { materialId, rollId, type, quantity }
        );
        update = plan[0];
        transaction.update(balRef, {
          available: update.nextAvailable,
          revision: update.nextRevision,
          updatedAt: api.serverTimestamp(),
          updatedBy: session.uid,
          lastMovementId: movementId
        });
      }
      legacyEntries.forEach((entry, index) => {
        const snap = legacySnaps[index];
        const remote = snap && snap.exists() ? snap.data() : null;
        if (remote) {
          if (entry.expectedU === null || typeof remote.u !== "number" || remote.u > entry.expectedU) fail("legacy_movement_sync_conflict");
        } else if (entry.expectedU !== null) fail("legacy_movement_sync_conflict");
      });
      transaction.set(ref, {
        movementId, operationId: movementId, balanceDocumentId: rollBalanceDocumentId(materialId, rollId), materialId, rollId, type, quantity,
        previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
        revision: update.nextRevision, reason: String(args.reason || "").slice(0, 240),
        actorUid: session.uid, createdAt: api.serverTimestamp()
      });
      let legacyStamp = null;
      if (legacyEntries.length) {
        legacyStamp = legacyEntries.reduce((stamp, entry) =>
          Math.max(stamp, (entry.expectedU ?? 0) + 1), Date.now());
        legacyEntries.forEach(entry => transaction.set(entry.ref, {
          u: legacyStamp, del: false, d: JSON.stringify(entry.record)
        }));
      }
      return {
        movementId, available: update.nextAvailable, revision: update.nextRevision,
        ...(legacyStamp === null ? {} : { legacyStamp })
      };
    });
  }

  async function postPurchase(args) {
    const purchaseId = safeId(args.purchaseId, "invalid_stock_purchase_id");
    const plan = planRollPurchase({ purchaseId, lines: args.lines });
    const purchaseRef = api.doc(db, ...root, "stockPurchases", purchaseId);
    const entries = plan.lines.map(line => ({
      line,
      balanceRef: balanceRef(line.materialId, line.rollId),
      movementRef: movementRef(line.movementId),
      balanceId: rollBalanceDocumentId(line.materialId, line.rollId)
    }));
    const legacyWrites = Array.isArray(args.legacyWrites) ? args.legacyWrites : [];
    if (legacyWrites.length > 250) fail("too_many_legacy_purchase_writes");
    const legacyEntries = legacyWrites.map(item => {
      const col = String(item?.collection || "");
      if (!["stk", "mov", "pur"].includes(col)) fail("invalid_legacy_purchase_collection");
      const id = safeId(item?.id, "invalid_legacy_purchase_document_id");
      if (!item?.record || typeof item.record !== "object" || String(item.record.id) !== id) {
        fail("invalid_legacy_purchase_record");
      }
      const expectedU = item.expectedU == null ? null : Number(item.expectedU);
      if (expectedU !== null && (!Number.isFinite(expectedU) || expectedU < 0)) {
        fail("invalid_legacy_purchase_baseline");
      }
      return {
        col, id, record: item.record, expectedU,
        ref: api.doc(db, "users", session.uid, col, id)
      };
    });
    const legacyKeys = legacyEntries.map(item => item.col + "|" + item.id);
    if (new Set(legacyKeys).size !== legacyKeys.length) fail("duplicate_legacy_purchase_document");
    const legacyStamp = legacyEntries.reduce((stamp, entry) => Math.max(stamp, (entry.expectedU ?? 0) + 1), Date.now());
    return api.runTransaction(db, async transaction => {
      const materialIds = [...new Set(entries.map(entry => entry.line.materialId))];
      const [purchaseSnap, balanceSnaps, movementSnaps, materialArchiveSnaps, legacySnaps] = await Promise.all([
        transaction.get(purchaseRef),
        Promise.all(entries.map(entry => transaction.get(entry.balanceRef))),
        Promise.all(entries.map(entry => transaction.get(entry.movementRef))),
        Promise.all(materialIds.map(id => transaction.get(materialArchiveRef(id)))),
        Promise.all(legacyEntries.map(entry => transaction.get(entry.ref)))
      ]);
      if (materialArchiveSnaps.some(snap => snap.exists())) fail("material_archived");
      if (purchaseSnap.exists()) fail("stock_purchase_already_exists");
      if (balanceSnaps.some(snap => snap.exists())) fail("purchase_roll_already_exists");
      if (movementSnaps.some(snap => snap.exists())) fail("stock_purchase_movement_already_exists");
      legacyEntries.forEach((entry, index) => {
        const snap = legacySnaps[index];
        const remote = snap.exists() ? snap.data() : null;
        if (remote) {
          if (entry.expectedU === null || typeof remote.u !== "number" || remote.u > entry.expectedU) {
            fail("legacy_purchase_sync_conflict");
          }
        } else if (entry.expectedU !== null) {
          fail("legacy_purchase_sync_conflict");
        }
      });
      const movementIds = [];
      for (const entry of entries) {
        const line = entry.line;
        transaction.set(entry.balanceRef, {
          materialId: line.materialId,
          rollId: line.rollId,
          available: line.nextAvailable,
          revision: 1,
          updatedAt: api.serverTimestamp(),
          updatedBy: session.uid,
          lastMovementId: line.movementId
        });
        transaction.set(entry.movementRef, {
          movementId: line.movementId,
          operationId: purchaseId,
          balanceDocumentId: entry.balanceId,
          materialId: line.materialId,
          rollId: line.rollId,
          type: "in",
          quantity: line.quantity,
          previousAvailable: 0,
          nextAvailable: line.nextAvailable,
          revision: 1,
          reason: "purchase-invoice",
          actorUid: session.uid,
          createdAt: api.serverTimestamp()
        });
        movementIds.push(line.movementId);
      }
      const linesByMovementId = Object.fromEntries(plan.lines.map(line => [
        line.movementId,
        {
          materialId: line.materialId,
          rollId: line.rollId,
          quantity: line.quantity,
          unitCost: line.unitCost,
          warehouse: line.warehouse
        }
      ]));
      transaction.set(purchaseRef, {
        purchaseId,
        linesByMovementId,
        movementIds,
        ...(args.invoiceMetadata ? { invoiceMetadata: args.invoiceMetadata } : {}),
        actorUid: session.uid,
        createdAt: api.serverTimestamp()
      });
      legacyEntries.forEach(entry => {
        transaction.set(entry.ref, {
          u: legacyStamp,
          del: false,
          d: JSON.stringify(entry.record)
        });
      });
      return { purchaseId, movementIds, rollCount: entries.length, legacyWriteCount: legacyEntries.length, legacyStamp };
    });
  }

  async function postLegacyPurchaseInvoice(invoice) {
    const command = planLegacyPurchaseLedgerCommand(invoice);
    return postPurchase({ ...command, legacyWrites: invoice?.legacyWrites });
  }

  function prepareLegacySaleWrite(input, saleId) {
    if (!input) return null;
    const id = safeId(input.id, "invalid_legacy_sale_document_id");
    if (String(input.collection || "") !== "sal" || id !== saleId ||
        !input.record || typeof input.record !== "object" ||
        String(input.record.id) !== saleId) fail("invalid_legacy_sale_write");
    const expectedU = input.expectedU == null ? null : Number(input.expectedU);
    if (expectedU !== null && (!Number.isFinite(expectedU) || expectedU < 0)) {
      fail("invalid_legacy_sale_baseline");
    }
    return {
      id, record: input.record, expectedU,
      ref: api.doc(db, "users", session.uid, "sal", id)
    };
  }

  function assertLegacySaleMatchesStockLines(record, stockLines, expectedVoid) {
    if (!record || !Array.isArray(record.lines)) fail("invalid_legacy_sale_lines");
    if (expectedVoid !== undefined && Boolean(record.void) !== expectedVoid) {
      fail("legacy_sale_state_mismatch");
    }
    function aggregate(lines, legacy) {
      const totals = new Map();
      for (const line of lines) {
        if (legacy && line && line.external === true) continue;
        const materialId = safeId(legacy ? line?.mid : line?.materialId, "invalid_legacy_sale_material_id");
        const rollId = safeId(legacy ? line?.rid : line?.rollId, "invalid_legacy_sale_roll_id");
        const quantity = Number(legacy ? line?.q : line?.quantity);
        if (!Number.isFinite(quantity) || quantity <= 0) fail("invalid_legacy_sale_stock_quantity");
        const key = materialId + "|" + rollId;
        totals.set(key, Math.round(((totals.get(key) || 0) + quantity) * 100) / 100);
      }
      return totals;
    }
    const legacyTotals = aggregate(record.lines, true);
    const canonicalTotals = aggregate(stockLines, false);
    if (legacyTotals.size !== canonicalTotals.size) fail("legacy_sale_stock_lines_mismatch");
    for (const [key, quantity] of canonicalTotals) {
      if (Math.abs((legacyTotals.get(key) ?? -1) - quantity) > 0.0001) {
        fail("legacy_sale_stock_lines_mismatch");
      }
    }
  }

  function assertLegacySaleBaseline(entry, snap) {
    const remote = snap && snap.exists() ? snap.data() : null;
    if (remote) {
      if (entry.expectedU === null || typeof remote.u !== "number" || remote.u > entry.expectedU) {
        fail("legacy_sale_sync_conflict");
      }
    } else if (entry.expectedU !== null) {
      fail("legacy_sale_sync_conflict");
    }
  }

  function writeLegacySale(transaction, entry) {
    const stamp = Math.max(Date.now(), (entry.expectedU ?? 0) + 1);
    transaction.set(entry.ref, { u: stamp, del: false, d: JSON.stringify(entry.record) });
    return stamp;
  }

  async function archiveLegacyRoll(args) {
    const materialId = safeId(args.materialId, "invalid_legacy_stock_document_id");
    const rollId = safeId(args.rollId, "invalid_legacy_roll_id");
    const input = args.record;
    if (!input || typeof input !== "object" || String(input.id) !== materialId ||
        !Array.isArray(input.rolls)) fail("invalid_legacy_stock_record");
    const expectedU = args.expectedU == null ? null : Number(args.expectedU);
    if (expectedU !== null && (!Number.isFinite(expectedU) || expectedU < 0)) {
      fail("invalid_legacy_stock_baseline");
    }
    const roll = input.rolls.find(item => item && String(item.id) === rollId);
    if (!roll) fail("legacy_roll_not_found");
    if (roll.archived === true) fail("legacy_roll_already_archived");
    const balRef = balanceRef(materialId, rollId);
    const legacyRef = api.doc(db, "users", session.uid, "stk", materialId);
    return api.runTransaction(db, async transaction => {
      const archiveDocumentRef = archiveRef(materialId, rollId);
      const [balanceSnap, legacySnap, archiveSnap, materialArchiveSnap] = await Promise.all([
        transaction.get(balRef), transaction.get(legacyRef), transaction.get(archiveDocumentRef),
        transaction.get(materialArchiveRef(materialId))
      ]);
      if (materialArchiveSnap.exists()) fail("material_archived");
      if (archiveSnap.exists()) fail("legacy_roll_already_archived");
      if (!balanceSnap.exists()) fail("roll_balance_not_migrated");
      const balance = balanceSnap.data();
      if (!Number.isFinite(Number(balance.available)) || Number(balance.available) < -0.0001) {
        fail("invalid_roll_balance");
      }
      if (Math.abs(Number(balance.available)) > 0.0001) fail("roll_stock_not_zero");
      const remote = legacySnap.exists() ? legacySnap.data() : null;
      if (remote) {
        if (expectedU === null || typeof remote.u !== "number" || remote.u > expectedU) {
          fail("legacy_stock_sync_conflict");
        }
      } else if (expectedU !== null) {
        fail("legacy_stock_sync_conflict");
      }
      const record = JSON.parse(JSON.stringify(input));
      const target = record.rolls.find(item => item && String(item.id) === rollId);
      if (!target || target.archived === true) fail("legacy_roll_already_archived");
      target.archived = true;
      target.archivedAt = new Date().toISOString();
      target.archivedBy = session.uid;
      const legacyStamp = Math.max(Date.now(), (expectedU ?? 0) + 1);
      transaction.set(archiveDocumentRef, {
        materialId, rollId, archivedAt: api.serverTimestamp(), archivedBy: session.uid
      });
      transaction.set(legacyRef, { u: legacyStamp, del: false, d: JSON.stringify(record) });
      return { materialId, rollId, available: Number(balance.available), legacyStamp, archived: true, record };
    });
  }


  async function archiveLegacyMaterial(args) {
    const materialId = safeId(args.materialId, "invalid_legacy_stock_document_id");
    const input = args.record;
    if (!input || typeof input !== "object" || String(input.id) !== materialId ||
        !Array.isArray(input.rolls) || !input.rolls.length || input.rolls.length > 100) {
      fail("invalid_legacy_stock_record");
    }
    const expectedU = args.expectedU == null ? null : Number(args.expectedU);
    if (expectedU !== null && (!Number.isFinite(expectedU) || expectedU < 0)) {
      fail("invalid_legacy_stock_baseline");
    }
    const activeRolls = input.rolls.filter(roll => roll && roll.archived !== true);
    const balanceRefs = activeRolls.map(roll => balanceRef(materialId, safeId(roll.id, "invalid_legacy_roll_id")));
    const rollArchiveRefs = activeRolls.map(roll => archiveRef(materialId, safeId(roll.id, "invalid_legacy_roll_id")));
    const archiveDocumentRef = materialArchiveRef(materialId);
    const legacyRef = api.doc(db, "users", session.uid, "stk", materialId);
    return api.runTransaction(db, async transaction => {
      const [materialArchiveSnap, legacySnap, balanceSnaps, rollArchiveSnaps] = await Promise.all([
        transaction.get(archiveDocumentRef), transaction.get(legacyRef),
        Promise.all(balanceRefs.map(ref => transaction.get(ref))),
        Promise.all(rollArchiveRefs.map(ref => transaction.get(ref)))
      ]);
      if (materialArchiveSnap.exists()) fail("material_already_archived");
      if (rollArchiveSnaps.some(snap => snap.exists())) fail("material_archive_roll_already_archived");
      const balances = {};
      activeRolls.forEach((roll, index) => {
        if (!balanceSnaps[index].exists()) fail("material_archive_roll_balance_missing");
        balances[materialId + "|" + String(roll.id)] = balanceSnaps[index].data();
      });
      const plan = planMaterialArchive({ materialId, rolls: input.rolls, balances });
      if (!plan.activeRollCount) fail("material_archive_no_active_rolls");
      const remote = legacySnap.exists() ? legacySnap.data() : null;
      if (remote) {
        if (expectedU === null || typeof remote.u !== "number" || remote.u > expectedU) {
          fail("legacy_stock_sync_conflict");
        }
      } else if (expectedU !== null) {
        fail("legacy_stock_sync_conflict");
      }
      const record = JSON.parse(JSON.stringify(input));
      const archivedAt = new Date().toISOString();
      for (const rollId of plan.rollIds) {
        const target = record.rolls.find(item => item && String(item.id) === rollId);
        if (!target || target.archived === true) fail("material_archive_roll_changed");
        target.archived = true;
        target.archivedAt = archivedAt;
        target.archivedBy = session.uid;
      }
      record.archived = true;
      record.archivedAt = archivedAt;
      record.archivedBy = session.uid;
      const legacyStamp = Math.max(Date.now(), (expectedU ?? 0) + 1);
      transaction.set(archiveDocumentRef, {
        materialId, rollIds: [...plan.rollIds],
        archivedAt: api.serverTimestamp(), archivedBy: session.uid
      });
      plan.rollIds.forEach((rollId, index) => transaction.set(rollArchiveRefs[index], {
        materialId, rollId, archivedAt: api.serverTimestamp(), archivedBy: session.uid
      }));
      transaction.set(legacyRef, { u: legacyStamp, del: false, d: JSON.stringify(record) });
      return {
        materialId, rollIds: [...plan.rollIds], archived: true,
        legacyStamp, record, archivedRollCount: plan.archivedRollCount + plan.activeRollCount
      };
    });
  }

  async function syncLegacyStock(args) {
    const id = safeId(args.id, "invalid_legacy_stock_document_id");
    const record = args.record;
    if (!record || typeof record !== "object" || String(record.id) !== id ||
        !Array.isArray(record.rolls)) fail("invalid_legacy_stock_record");
    const expectedU = args.expectedU == null ? null : Number(args.expectedU);
    if (expectedU !== null && (!Number.isFinite(expectedU) || expectedU < 0)) {
      fail("invalid_legacy_stock_baseline");
    }
    const ref = api.doc(db, "users", session.uid, "stk", id);
    return api.runTransaction(db, async transaction => {
      const [snap, materialArchiveSnap] = await Promise.all([transaction.get(ref), transaction.get(materialArchiveRef(id))]);
      if (materialArchiveSnap.exists()) fail("material_archived");
      const remote = snap.exists() ? snap.data() : null;
      if (remote) {
        if (expectedU === null || typeof remote.u !== "number" || remote.u > expectedU) {
          fail("legacy_stock_sync_conflict");
        }
      } else if (expectedU !== null) {
        fail("legacy_stock_sync_conflict");
      }
      const legacyStamp = Math.max(Date.now(), (expectedU ?? 0) + 1);
      transaction.set(ref, { u: legacyStamp, del: false, d: JSON.stringify(record) });
      return { id, legacyStamp };
    });
  }

  async function moveRollWarehouse(args) {
    const materialId = safeId(args.materialId);
    const rollId = safeId(args.rollId);
    const operationId = safeId(args.operationId, "invalid_warehouse_transfer_id");
    const fromWarehouse = String(args.fromWarehouse || "");
    const toWarehouse = String(args.toWarehouse || "");
    if (!["1", "2", "3"].includes(fromWarehouse) || !["1", "2", "3"].includes(toWarehouse) ||
        fromWarehouse === toWarehouse) fail("invalid_warehouse_transfer");
    const record = args.record;
    if (!record || typeof record !== "object" || String(record.id) !== materialId || !Array.isArray(record.rolls)) {
      fail("invalid_legacy_stock_record");
    }
    const stagedRecord = JSON.parse(JSON.stringify(record));
    const roll = stagedRecord.rolls.find(item => item && String(item.id) === rollId);
    if (!roll || String(roll.warehouse || stagedRecord.warehouse || "1") !== toWarehouse) {
      fail("legacy_warehouse_transfer_mismatch");
    }
    const movementId = "warehouse_" + operationId;
    const balRef = balanceRef(materialId, rollId);
    const moveRef = movementRef(movementId);
    const archivedRef = archiveRef(materialId, rollId);
    const legacyRef = api.doc(db, "users", session.uid, "stk", materialId);
    const expectedU = args.expectedU == null ? null : Number(args.expectedU);
    if (expectedU !== null && (!Number.isFinite(expectedU) || expectedU < 0)) fail("invalid_legacy_stock_baseline");
    return api.runTransaction(db, async transaction => {
      const [balanceSnap, movementSnap, archivedSnap, materialArchiveSnap, legacySnap] = await Promise.all([
        transaction.get(balRef), transaction.get(moveRef), transaction.get(archivedRef),
        transaction.get(materialArchiveRef(materialId)), transaction.get(legacyRef)
      ]);
      if (materialArchiveSnap.exists()) fail("material_archived");
      if (archivedSnap.exists()) fail("roll_archived");
      if (movementSnap.exists()) fail("stock_warehouse_transfer_already_exists");
      if (!balanceSnap.exists()) fail("roll_balance_not_migrated");
      const balance = balanceSnap.data();
      if (!Number.isFinite(Number(balance.available)) || Number(balance.available) < 0 ||
          !Number.isSafeInteger(balance.revision) || balance.revision < 0) fail("invalid_roll_balance");
      const remote = legacySnap.exists() ? legacySnap.data() : null;
      if (remote) {
        if (expectedU === null || typeof remote.u !== "number" || remote.u > expectedU) fail("legacy_stock_sync_conflict");
      } else if (expectedU !== null) fail("legacy_stock_sync_conflict");
      const legacyStamp = Math.max(Date.now(), (expectedU ?? 0) + 1);
      const nextRevision = balance.revision + 1;
      const available = Math.round(Number(balance.available) * 100) / 100;
      transaction.update(balRef, {
        available, revision: nextRevision, updatedAt: api.serverTimestamp(),
        updatedBy: session.uid, lastMovementId: movementId
      });
      transaction.set(moveRef, {
        movementId, operationId, balanceDocumentId: rollBalanceDocumentId(materialId, rollId),
        materialId, rollId, type: "warehouse", quantity: 0,
        previousAvailable: available, nextAvailable: available, revision: nextRevision,
        reason: "warehouse-transfer", fromWarehouse, toWarehouse,
        actorUid: session.uid, createdAt: api.serverTimestamp()
      });
      transaction.set(legacyRef, { u: legacyStamp, del: false, d: JSON.stringify(stagedRecord) });
      return { materialId, rollId, operationId, movementId, available, revision: nextRevision, fromWarehouse, toWarehouse, legacyStamp, record: stagedRecord };
    });
  }

  async function syncLegacySale(args) {
    const saleId = safeId(args.saleId, "invalid_stock_sale_id");
    const legacy = prepareLegacySaleWrite(args.legacyWrite, saleId);
    if (!legacy) fail("invalid_legacy_sale_write");
    return api.runTransaction(db, async transaction => {
      const snap = await transaction.get(legacy.ref);
      assertLegacySaleBaseline(legacy, snap);
      const legacyStamp = writeLegacySale(transaction, legacy);
      return { saleId, legacyStamp };
    });
  }

  async function postSale(args) {
    const saleId = safeId(args.saleId, "invalid_stock_sale_id");
    if (!Array.isArray(args.lines) || !args.lines.length) fail("invalid_stock_sale_lines");
    const lines = args.lines.map(line => ({
      materialId: safeId(line.materialId),
      rollId: safeId(line.rollId),
      quantity: Number(line.quantity)
    }));
    const saleDocumentRef = saleRef(saleId);
    const stateDocumentRef = saleStateRef(saleId);
    const legacy = prepareLegacySaleWrite(args.legacyWrite, saleId);
    const plannedLines = lines.map(line => ({
      materialId: line.materialId, rollId: line.rollId, quantity: line.quantity
    }));
    if (legacy) assertLegacySaleMatchesStockLines(legacy.record, plannedLines, false);
    return api.runTransaction(db, async transaction => {
      const unique = new Map();
      for (const line of plannedLines) {
        if (!Number.isFinite(line.quantity) || line.quantity <= 0) fail("invalid_stock_sale_line");
        const key = line.materialId + "|" + line.rollId;
        unique.set(key, { ...line, key, ref: balanceRef(line.materialId, line.rollId) });
      }
      const entries = [...unique.entries()].sort(([a], [b]) => a.localeCompare(b));
      const materialIds = [...new Set(entries.map(([, entry]) => entry.materialId))];
      const [saleSnap, stateSnap, balanceSnaps, archiveSnaps, materialArchiveSnaps, legacySnap] = await Promise.all([
        transaction.get(saleDocumentRef),
        transaction.get(stateDocumentRef),
        Promise.all(entries.map(([, entry]) => transaction.get(entry.ref))),
        Promise.all(entries.map(([, entry]) => transaction.get(archiveRef(entry.materialId, entry.rollId)))),
        Promise.all(materialIds.map(id => transaction.get(materialArchiveRef(id)))),
        legacy ? transaction.get(legacy.ref) : Promise.resolve(null)
      ]);
      if (materialArchiveSnaps.some(snap => snap.exists())) fail("material_archived");
      if (archiveSnaps.some(snap => snap.exists())) fail("roll_archived");
      if (saleSnap.exists()) fail("stock_sale_already_exists");
      if (stateSnap.exists()) fail("stock_sale_state_already_exists");
      if (legacy) assertLegacySaleBaseline(legacy, legacySnap);
      const balances = {};
      entries.forEach(([key], index) => {
        const snap = balanceSnaps[index];
        if (!snap.exists()) fail("roll_balance_not_migrated");
        balances[key] = snap.data();
      });
      const plan = planRollSale(balances, plannedLines);
      assertRollSalePlanCurrent(balances, plan);
      const movementRefs = plan.map(update => {
        const [materialId, rollId] = update.key.split("|");
        const movementId = "sale_" + saleId + "_" + encodeURIComponent(materialId) + "_" + encodeURIComponent(rollId);
        return { update, materialId, rollId, movementId, ref: movementRef(movementId) };
      });
      const movementSnaps = await Promise.all(movementRefs.map(item => transaction.get(item.ref)));
      if (movementSnaps.some(snap => snap.exists())) fail("stock_sale_movement_already_exists");
      const movementIds = [];
      movementRefs.forEach((item, index) => {
        const update = item.update;
        transaction.update(balanceRef(item.materialId, item.rollId), {
          available: update.nextAvailable,
          revision: update.nextRevision,
          updatedAt: api.serverTimestamp(),
          updatedBy: session.uid,
          lastMovementId: item.movementId
        });
        transaction.set(item.ref, {
          movementId: item.movementId,
          operationId: saleId,
          balanceDocumentId: rollBalanceDocumentId(item.materialId, item.rollId),
          materialId: item.materialId,
          rollId: item.rollId,
          type: "out",
          quantity: update.quantity,
          previousAvailable: update.previousAvailable,
          nextAvailable: update.nextAvailable,
          revision: update.nextRevision,
          reason: "sale-invoice",
          actorUid: session.uid,
          createdAt: api.serverTimestamp()
        });
        movementIds.push(item.movementId);
      });
      transaction.set(saleDocumentRef, {
        saleId,
        lines: plannedLines,
        movementIds,
        actorUid: session.uid,
        createdAt: api.serverTimestamp()
      });
      transaction.set(stateDocumentRef, {
        saleId, state: "active", revision: 1,
        updatedAt: api.serverTimestamp(), updatedBy: session.uid, lastChangeId: ""
      });
      const legacyStamp = legacy ? writeLegacySale(transaction, legacy) : null;
      return {
        saleId,
        movementIds,
        ...(legacyStamp === null ? {} : { legacyStamp }),
        balances: plan.map(update => ({
          key: update.key, available: update.nextAvailable, revision: update.nextRevision
        }))
      };
    });
  }


  async function changeSaleState(args) {
    const saleId = safeId(args.saleId, "invalid_stock_sale_id");
    const changeId = safeId(args.changeId, "invalid_stock_sale_state_change_id");
    const action = args.action;
    if (!["void", "restore"].includes(action)) fail("invalid_stock_sale_state_action");
    const saleDocumentRef = saleRef(saleId);
    const stateDocumentRef = saleStateRef(saleId);
    const changeDocumentRef = saleStateChangeRef(changeId);
    const legacy = prepareLegacySaleWrite(args.legacyWrite, saleId);
    return api.runTransaction(db, async transaction => {
      const [saleSnap, stateSnap, changeSnap, legacySnap] = await Promise.all([
        transaction.get(saleDocumentRef), transaction.get(stateDocumentRef),
        transaction.get(changeDocumentRef),
        legacy ? transaction.get(legacy.ref) : Promise.resolve(null)
      ]);
      if (!saleSnap.exists()) fail("stock_sale_not_found");
      if (!stateSnap.exists()) fail("stock_sale_state_not_found");
      if (changeSnap.exists()) fail("stock_sale_state_change_already_exists");
      if (legacy) assertLegacySaleBaseline(legacy, legacySnap);
      const sale = saleSnap.data();
      const state = stateSnap.data();
      if (legacy) assertLegacySaleMatchesStockLines(legacy.record, sale.lines, action === "void");
      const expectedState = action === "void" ? "active" : "void";
      const nextState = action === "void" ? "void" : "active";
      if (state.state !== expectedState) fail("invalid_stock_sale_state_transition");
      const lines = (Array.isArray(sale.lines) ? sale.lines : []).map(line => ({
        materialId: safeId(line.materialId),
        rollId: safeId(line.rollId),
        quantity: Number(line.quantity)
      }));
      if (!lines.length) fail("invalid_stock_sale_lines");
      const totals = new Map();
      for (const line of lines) {
        const key = line.materialId + "|" + line.rollId;
        totals.set(key, (totals.get(key) || 0) + line.quantity);
      }
      const entries = [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key]) => {
        const split = key.indexOf("|");
        const materialId = key.slice(0, split);
        const rollId = key.slice(split + 1);
        return { key, materialId, rollId, ref: balanceRef(materialId, rollId) };
      });
      const materialIds = [...new Set(entries.map(entry => entry.materialId))];
      const [balanceSnaps, archiveSnaps, materialArchiveSnaps] = await Promise.all([
        Promise.all(entries.map(entry => transaction.get(entry.ref))),
        Promise.all(entries.map(entry => transaction.get(archiveRef(entry.materialId, entry.rollId)))),
        Promise.all(materialIds.map(id => transaction.get(materialArchiveRef(id))))
      ]);
      if (materialArchiveSnaps.some(snap => snap.exists())) fail("material_archived");
      if (archiveSnaps.some(snap => snap.exists())) fail("roll_archived");
      const balances = {};
      entries.forEach((entry, index) => {
        if (!balanceSnaps[index].exists()) fail("roll_balance_not_migrated");
        balances[entry.key] = balanceSnaps[index].data();
      });
      const updates = planRollSaleStateChange(balances, lines, action);
      const movementEntries = updates.map(update => {
        const entry = entries.find(item => item.key === update.key);
        const movementId = changeId + "_" + encodeURIComponent(entry.materialId) + "_" + encodeURIComponent(entry.rollId);
        safeId(movementId, "invalid_stock_movement_id");
        return { update, ...entry, movementId, movementDocumentRef: movementRef(movementId) };
      });
      const movementSnaps = await Promise.all(movementEntries.map(entry => transaction.get(entry.movementDocumentRef)));
      if (movementSnaps.some(snap => snap.exists())) fail("stock_sale_state_movement_already_exists");
      const movementIds = [];
      for (const entry of movementEntries) {
        const { update, materialId, rollId, movementId, movementDocumentRef } = entry;
        transaction.update(entry.ref, {
          available: update.nextAvailable, revision: update.nextRevision,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid,
          lastMovementId: movementId
        });
        transaction.set(movementDocumentRef, {
          movementId, operationId: changeId,
          balanceDocumentId: rollBalanceDocumentId(materialId, rollId),
          materialId, rollId, type: update.type, quantity: update.quantity,
          previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
          revision: update.nextRevision, reason: action === "void" ? "sale-void" : "sale-restore",
          actorUid: session.uid, createdAt: api.serverTimestamp()
        });
        movementIds.push(movementId);
      }
      const nextRevision = Number(state.revision) + 1;
      transaction.update(stateDocumentRef, {
        state: nextState, revision: nextRevision,
        updatedAt: api.serverTimestamp(), updatedBy: session.uid,
        lastChangeId: changeId
      });
      transaction.set(changeDocumentRef, {
        changeId, saleId, action, fromState: expectedState, toState: nextState,
        revision: nextRevision, movementIds,
        linesByMovementId: Object.fromEntries(movementEntries.map(entry => [entry.movementId, { materialId: entry.materialId, rollId: entry.rollId, quantity: entry.update.quantity }])),
        actorUid: session.uid, createdAt: api.serverTimestamp()
      });
      const legacyStamp = legacy ? writeLegacySale(transaction, legacy) : null;
      return { saleId, changeId, state: nextState, revision: nextRevision, movementIds, ...(legacyStamp === null ? {} : { legacyStamp }) };
    });
  }

  async function transfer(args) {
    const materialId = safeId(args.materialId);
    const fromRollId = safeId(args.fromRollId);
    const toRollId = safeId(args.toRollId);
    const operationId = safeId(args.operationId, "invalid_stock_transfer_id");
    const quantity = Number(args.quantity);
    if (fromRollId === toRollId || !Number.isFinite(quantity) || quantity <= 0) {
      fail("invalid_roll_transfer");
    }
    const outId = operationId + "_out";
    const inId = operationId + "_in";
    const outRef = movementRef(outId);
    const inRef = movementRef(inId);
    const sourceRef = balanceRef(materialId, fromRollId);
    const targetRef = balanceRef(materialId, toRollId);
    return api.runTransaction(db, async transaction => {
      const [sourceSnap, targetSnap, outSnap, inSnap, sourceArchiveSnap, targetArchiveSnap, materialArchiveSnap] = await Promise.all([
        transaction.get(sourceRef), transaction.get(targetRef),
        transaction.get(outRef), transaction.get(inRef),
        transaction.get(archiveRef(materialId, fromRollId)), transaction.get(archiveRef(materialId, toRollId)),
        transaction.get(materialArchiveRef(materialId))
      ]);
      if (materialArchiveSnap.exists()) fail("material_archived");
      if (sourceArchiveSnap.exists() || targetArchiveSnap.exists()) fail("roll_archived");
      if (outSnap.exists() || inSnap.exists()) fail("stock_transfer_already_exists");
      if (!sourceSnap.exists() || !targetSnap.exists()) fail("roll_balance_not_migrated");
      const balances = {
        [materialId + "|" + fromRollId]: sourceSnap.data(),
        [materialId + "|" + toRollId]: targetSnap.data()
      };
      const plan = planRollTransfer(balances, { materialId, fromRollId, toRollId, quantity });
      assertRollSalePlanCurrent(balances, plan);
      for (const update of plan) {
        const rollId = update.key.slice(materialId.length + 1);
        const isOut = update.type === "out";
        transaction.update(isOut ? sourceRef : targetRef, {
          available: update.nextAvailable, revision: update.nextRevision,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid,
          lastMovementId: isOut ? outId : inId
        });
        transaction.set(isOut ? outRef : inRef, {
          movementId: isOut ? outId : inId, operationId,
          balanceDocumentId: rollBalanceDocumentId(materialId, rollId),
          materialId, rollId, type: update.type, quantity,
          previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
          revision: update.nextRevision, reason: "roll-transfer",
          actorUid: session.uid, createdAt: api.serverTimestamp()
        });
      }
      return {
        operationId,
        movements: plan.map(update => ({
          rollId: update.key.slice(materialId.length + 1),
          type: update.type, available: update.nextAvailable, revision: update.nextRevision
        }))
      };
    });
  }

  return Object.freeze({ postMovement, postPurchase, postLegacyPurchaseInvoice, postSale, changeSaleState, syncLegacySale, syncLegacyStock, archiveLegacyRoll, archiveLegacyMaterial, moveRollWarehouse, transfer });
}

if (typeof window !== "undefined") {
  window.KhushfaRollStockFirestore = Object.freeze({
    create: createRollStockFirestore,
    balanceDocumentId: rollBalanceDocumentId
  });
}
