import test from "node:test";
import assert from "node:assert/strict";
import { createDeployedSchemaSaleReversal } from "../src/stores-production-deployed-sale-reversal.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test", emailVerified: true,
  role: "manager", storeId: "store-1"
};
const root = "stores/store-1";
const salePath = root + "/sales/sale-1";
const linePath = salePath + "/lines/1";
const materialPath = root + "/inventory/fabric-1";
const rollPath = materialPath + "/rolls/roll-1";
const costPath = root + "/privateFinanceInventory/fabric-1";
const financePath = root + "/privateFinanceSales/sale-1";
const movementRoot = root + "/movements";
const timestamp = 1798700000000;
const date = "2026-12-31";

function snapshot(path, value, data) {
  return {
    id: path.split("/").pop(), ref: { path },
    exists: () => data.has(path),
    data: () => value
  };
}
function harness(seed) {
  const data = new Map(Object.entries(seed));
  const writes = [];
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    collection: (_db, ...parts) => ({ path: parts.join("/") }),
    where: (field, op, value) => ({ field, op, value }),
    query: (collection, filter) => ({ path: collection.path, filter }),
    getDocs: async query => {
      const prefix = query.path + "/";
      const docs = [...data.entries()].filter(([path, value]) =>
        path.startsWith(prefix) &&
        (!query.filter || query.filter.value.includes(value[query.filter.field]))
      ).map(([path, value]) => snapshot(path, value, data));
      return { docs };
    },
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => snapshot(ref.path, data.get(ref.path), data),
      set: (ref, value) => {
        writes.push({ op: "set", path: ref.path, value });
        data.set(ref.path, value);
      },
      update: (ref, value) => {
        writes.push({ op: "update", path: ref.path, value });
        data.set(ref.path, { ...data.get(ref.path), ...value });
      }
    })
  };
  return { api, data, writes };
}
function baseSeed({ voided = false } = {}) {
  return {
    [salePath]: {
      id: "sale-1", no: "INV-1", ts: timestamp, d: date,
      cust: "عميل نقدي", kind: "retail", type: "retail",
      currency: "USD", disc: 0, note: "", void: voided
    },
    [linePath]: { mid: "fabric-1", rid: "roll-1", name: "بالمن 1", q: 5, p: 4, external: false },
    [materialPath]: { id: "fabric-1", gid: "بالمن", name: "بالمن 1" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 12, warehouse: "1" },
    [financePath]: {
      saleId: "sale-1", costOfGoods: 10,
      rollCostBreakdown: {
        "fabric-1|roll-1": {
          materialId: "fabric-1", rollId: "roll-1",
          quantity: 5, deductedCostValue: 10, unitCostAtDeduction: 2
        }
      }
    }
  };
}
function postedSeed() {
  const seed = baseSeed();
  seed[costPath] = {
    materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 2 }
    }
  };
  seed[movementRoot + "/sale_sale-1_0"] = {
    id: "sale_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 5, ts: timestamp, d: date
  };
  return seed;
}
function voidedSeed() {
  const seed = baseSeed({ voided: true });
  seed[costPath] = {
    materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 12, remainingCostValue: 24, averageUnitCost: 2, revision: 3 }
    }
  };
  seed[movementRoot + "/sale_sale-1_0"] = {
    id: "sale_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 5, ts: timestamp, d: date
  };
  seed[movementRoot + "/void_sale-1_0"] = {
    id: "void_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 5, ts: timestamp, d: date
  };
  return seed;
}

test("void restores exact historical cost and appends an immutable inbound movement", async () => {
  const h = harness(postedSeed());
  const service = createDeployedSchemaSaleReversal(h.api, {}, session);
  const result = await service.voidSale({ saleId: "sale-1" });
  assert.equal(result.status, "void");
  assert.equal(h.data.get(salePath).void, true);
  assert.deepEqual(h.data.get(movementRoot + "/void_sale-1_0"), {
    id: "void_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 5, ts: timestamp, d: date
  });
  assert.deepEqual(h.data.get(costPath).rolls["roll-1"], {
    quantity: 12, remainingCostValue: 24, averageUnitCost: 2, revision: 3
  });
});

test("restore re-deducts the exact original cost and appends an outbound movement", async () => {
  const h = harness(voidedSeed());
  const service = createDeployedSchemaSaleReversal(h.api, {}, session);
  const result = await service.restoreSale({ saleId: "sale-1" });
  assert.equal(result.status, "posted");
  assert.equal(h.data.get(salePath).void, false);
  assert.deepEqual(h.data.get(movementRoot + "/restore_sale-1_0"), {
    id: "restore_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 5, ts: timestamp, d: date
  });
  assert.deepEqual(h.data.get(costPath).rolls["roll-1"], {
    quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 4
  });
});

test("refuses duplicate void and restore operations without writing", async () => {
  const voided = harness(voidedSeed());
  const service1 = createDeployedSchemaSaleReversal(voided.api, {}, session);
  await assert.rejects(service1.voidSale({ saleId: "sale-1" }), { code: "store_sale_already_void" });
  assert.equal(voided.writes.length, 0);

  const posted = harness(postedSeed());
  const service2 = createDeployedSchemaSaleReversal(posted.api, {}, session);
  await assert.rejects(service2.restoreSale({ saleId: "sale-1" }), { code: "store_sale_not_void" });
  assert.equal(posted.writes.length, 0);
});

test("supports repeated void and restore cycles with unique immutable movement IDs", async () => {
  const h = harness(postedSeed());
  const service = createDeployedSchemaSaleReversal(h.api, {}, session);

  await service.voidSale({ saleId: "sale-1" });
  await service.restoreSale({ saleId: "sale-1" });
  await service.voidSale({ saleId: "sale-1" });
  await service.restoreSale({ saleId: "sale-1" });

  assert.equal(h.data.get(salePath).void, false);
  assert.deepEqual(h.data.get(costPath).rolls["roll-1"], {
    quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 6
  });
  assert.deepEqual(
    [...h.data.entries()]
      .filter(([path]) => path.startsWith(movementRoot + "/"))
      .map(([, movement]) => movement.id)
      .sort(),
    [
      "restore_sale-1_0", "restore_sale-1_0_2",
      "sale_sale-1_0", "void_sale-1_0", "void_sale-1_0_2"
    ]
  );
  assert.equal(h.writes.length, 12);
});

test("refuses restore when the historical cost cannot be covered", async () => {
  const seed = voidedSeed();
  seed[costPath].rolls["roll-1"].remainingCostValue = 2;
  const h = harness(seed);
  const service = createDeployedSchemaSaleReversal(h.api, {}, session);
  await assert.rejects(service.restoreSale({ saleId: "sale-1" }), {
    code: "sale_restore_insufficient_stock_or_cost"
  });
  assert.equal(h.writes.length, 0);
});

test("requires a verified manager session", () => {
  assert.throws(
    () => createDeployedSchemaSaleReversal({}, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" }
  );
});


test("refuses a private finance document whose cost breakdown does not reconcile", async () => {
  const seed = postedSeed();
  seed[financePath].costOfGoods = 11;
  const h = harness(seed);
  const service = createDeployedSchemaSaleReversal(h.api, {}, session);
  await assert.rejects(service.voidSale({ saleId: "sale-1" }), {
    code: "sale_reversal_cost_breakdown_mismatch"
  });
  assert.equal(h.writes.length, 0);
});

test("refuses a private cost ledger attached to another material", async () => {
  const seed = postedSeed();
  seed[costPath].materialId = "fabric-other";
  const h = harness(seed);
  const service = createDeployedSchemaSaleReversal(h.api, {}, session);
  await assert.rejects(service.voidSale({ saleId: "sale-1" }), {
    code: "sale_reversal_roll_cost_mismatch"
  });
  assert.equal(h.writes.length, 0);
});
