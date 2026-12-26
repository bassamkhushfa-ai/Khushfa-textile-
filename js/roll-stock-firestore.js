(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./roll-stock-ledger.mjs"));
  else root.KhushfaRollStockFirestore = factory(root.KhushfaRollStockLedger);
})(typeof globalThis !== "undefined" ? globalThis : this, function (ledger) {
  "use strict";
  if (!ledger) throw new Error("roll_stock_ledger_unavailable");

  function fail(code) { throw Object.assign(new Error(code), { code: code }); }
  function safeId(value, code) {
    var text = String(value == null ? "" : value);
    if (!text || text.length > 120 || text.indexOf("/") >= 0) fail(code || "invalid_stock_identity");
    return text;
  }
  function balanceId(materialId, rollId) {
    return encodeURIComponent(materialId) + "__" + encodeURIComponent(rollId);
  }
  function create(api, db, session) {
    if (!api || !db || !session || session.role !== "owner" ||
        typeof session.uid !== "string" || !session.uid ||
        session.workspaceId !== session.uid) fail("active_owner_session_required");
    ["doc", "runTransaction", "serverTimestamp"].forEach(function (name) {
      if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
    });

    var root = ["workspaces", session.workspaceId];
    function balanceRef(materialId, rollId) {
      return api.doc.apply(null, [db].concat(root, ["rollBalances", balanceId(materialId, rollId)]));
    }
    function movementRef(movementId) {
      return api.doc.apply(null, [db].concat(root, ["stockMovements", movementId]));
    }
    function readBalances(transaction, lines) {
      var unique = new Map();
      lines.forEach(function (line) {
        var materialId = safeId(line.materialId);
        var rollId = safeId(line.rollId);
        unique.set(materialId + "|" + rollId, {
          materialId: materialId, rollId: rollId,
          ref: balanceRef(materialId, rollId)
        });
      });
      var entries = Array.from(unique.entries()).sort(function (a, b) { return a[0].localeCompare(b[0]); });
      return Promise.all(entries.map(function (entry) {
        return transaction.get(entry[1].ref).then(function (snapshot) {
          if (!snapshot.exists()) fail("roll_balance_not_migrated");
          var data = snapshot.data();
          return [entry[0], { available: data.available, revision: data.revision }];
        });
      })).then(function (rows) { return Object.fromEntries(rows); }).then(function (balances) {
        return { balances: balances, entries: entries };
      });
    }
    function commitMovement(args) {
      var materialId = safeId(args.materialId);
      var rollId = safeId(args.rollId);
      var movementId = safeId(args.movementId, "invalid_stock_movement_id");
      var type = args.type;
      var quantity = Number(args.quantity);
      var reason = String(args.reason || "").slice(0, 240);
      if (!["in", "out", "adj"].includes(type) || !Number.isFinite(quantity) ||
          (type === "adj" ? quantity === 0 : quantity <= 0)) fail("invalid_roll_movement");
      var ref = movementRef(movementId);
      var line = { materialId: materialId, rollId: rollId, quantity: quantity };
      return api.runTransaction(db, function (transaction) {
        return Promise.all([
          transaction.get(balanceRef(materialId, rollId)),
          transaction.get(ref)
        ]).then(function (snaps) {
          var balanceSnap = snaps[0], movementSnap = snaps[1];
          if (movementSnap.exists()) fail("stock_movement_already_exists");
          if (!balanceSnap.exists()) fail("roll_balance_not_migrated");
          var current = balanceSnap.data();
          var key = materialId + "|" + rollId;
          var plan = ledger.planRollMovement({
            [key]: { available: current.available, revision: current.revision }
          }, { materialId: materialId, rollId: rollId, type: type, quantity: quantity });
          var update = plan[0];
          transaction.update(balanceRef(materialId, rollId), {
            available: update.nextAvailable,
            revision: update.nextRevision,
            updatedAt: api.serverTimestamp(),
            updatedBy: session.uid
          });
          transaction.set(ref, {
            movementId: movementId, operationId: movementId,
            materialId: materialId, rollId: rollId, type: type,
            quantity: quantity, previousAvailable: update.previousAvailable,
            nextAvailable: update.nextAvailable, revision: update.nextRevision,
            reason: reason, actorUid: session.uid, createdAt: api.serverTimestamp()
          });
          return Object.freeze({ movementId: movementId, available: update.nextAvailable, revision: update.nextRevision });
        });
      });
    }
    function transfer(args) {
      var materialId = safeId(args.materialId);
      var fromRollId = safeId(args.fromRollId);
      var toRollId = safeId(args.toRollId);
      var operationId = safeId(args.operationId, "invalid_stock_transfer_id");
      var quantity = Number(args.quantity);
      if (fromRollId === toRollId || !Number.isFinite(quantity) || quantity <= 0) fail("invalid_roll_transfer");
      var outId = operationId + "_out";
      var inId = operationId + "_in";
      var outRef = movementRef(outId), inRef = movementRef(inId);
      var lines = [
        { materialId: materialId, rollId: fromRollId, quantity: quantity },
        { materialId: materialId, rollId: toRollId, quantity: quantity }
      ];
      return api.runTransaction(db, function (transaction) {
        return Promise.all([
          readBalances(transaction, lines),
          transaction.get(outRef),
          transaction.get(inRef)
        ]).then(function (results) {
          var read = results[0];
          if (results[1].exists() || results[2].exists()) fail("stock_transfer_already_exists");
          var plan = ledger.planRollTransfer(read.balances, {
            materialId: materialId, fromRollId: fromRollId,
            toRollId: toRollId, quantity: quantity
          });
          ledger.assertRollSalePlanCurrent(read.balances, plan);
          var refs = new Map(read.entries.map(function (entry) { return [entry[0], entry[1].ref]; }));
          var records = [];
          plan.forEach(function (update) {
            var parts = update.key.split("|");
            var rollId = parts[1];
            var id = update.type === "out" ? outId : inId;
            var ref = update.type === "out" ? outRef : inRef;
            transaction.update(refs.get(update.key), {
              available: update.nextAvailable, revision: update.nextRevision,
              updatedAt: api.serverTimestamp(), updatedBy: session.uid
            });
            transaction.set(ref, {
              movementId: id, operationId: operationId,
              materialId: materialId, rollId: rollId, type: update.type,
              quantity: quantity, previousAvailable: update.previousAvailable,
              nextAvailable: update.nextAvailable, revision: update.nextRevision,
              reason: "warehouse-transfer", actorUid: session.uid,
              createdAt: api.serverTimestamp()
            });
            records.push({ rollId: rollId, type: update.type, available: update.nextAvailable, revision: update.nextRevision });
          });
          return Object.freeze({ operationId: operationId, movements: Object.freeze(records) });
        });
      });
    }
    return Object.freeze({ postMovement: commitMovement, transfer: transfer });
  }
  return Object.freeze({ create: create, balanceId: balanceId });
});
