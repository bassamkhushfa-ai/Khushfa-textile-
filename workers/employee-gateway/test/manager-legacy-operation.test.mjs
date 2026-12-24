import test from "node:test";
import assert from "node:assert/strict";
import { applyManagerLegacyOperation } from "../src/manager-legacy-operation.mjs";

const owner = "owner_123456";
const settings = { employeeGatewayEnabled: true, onlineOnly: true, stockRevision: 4, nextInvoiceNumber: 12 };
const material = {
  id: "m1", name: "Fabric", num: "1", ws: "4", rt: "5", buy: "2",
  rolls: [{ id: "r1", name: "Roll 1", warehouse: "1", open: "10", buy: "2" }]
};
const wrapper = record => ({ u: 1, del: false, d: JSON.stringify(record) });
function fakeDb({ setting = settings, records = {}, receipt = null } = {}) {
  const writes = [], reads = [];
  const db = {
    writes, reads,
    async runTransaction(work) {
      let writeStarted = false;
      const tx = {
        async get(path) {
          assert.equal(writeStarted, false);
          reads.push(path);
          if (path === "users/" + owner + "/employeeGateway/settings") return setting ? { exists: true, data: setting, updateTime: "settings-v1" } : { exists: false };
          if (path === "users/" + owner + "/managerOperations/op_12345678") return receipt ? { exists: true, data: receipt, updateTime: "receipt-v1" } : { exists: false };
          const match = /^users\/owner_123456\/(stk|mov|sal|stkg|pur)\/(.+)$/.exec(path);
          if (match) {
            const doc = (records[match[1]] || []).find(item => String(item.id) === match[2]);
            return doc ? { exists: true, data: wrapper(doc), updateTime: "doc-v1" } : { exists: false };
          }
          return { exists: false };
        },
        async list(parent, collection) {
          assert.equal(writeStarted, false);
          reads.push(parent + "/" + collection);
          return (records[collection] || []).map(record => ({ id: String(record.id), path: parent + "/" + collection + "/" + record.id, data: wrapper(record), updateTime: "doc-" + record.id }));
        },
        create(path, data) { writeStarted = true; writes.push({ type: "create", path, data }); },
        replace(path, data, updateTime) { writeStarted = true; writes.push({ type: "replace", path, data, updateTime }); },
        delete(path, updateTime) { writeStarted = true; writes.push({ type: "delete", path, updateTime }); }
      };
      const result = await work(tx);
      return result;
    }
  };
  return db;
}
const common = {
  ownerUid: owner, actorUid: owner, operationId: "op_12345678",
  expectedRevision: 4, now: 5000
};

test("owner sale receives server invoice number and commits sale, revision, and receipt atomically", async () => {
  const db = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  const sale = { id: "sale_new", d: "2026-12-23", kind: "ws", lines: [{ mid: "m1", rid: "r1", q: "2", p: "600", c: "2" }] };
  const result = await applyManagerLegacyOperation({
    ...common, db, operationType: "sale.create", changes: [{ collection: "sal", id: "sale_new", record: sale }]
  });
  assert.equal(result.status, "committed");
  assert.equal(result.revision, 5);
  assert.deepEqual(result.invoiceNumbers, [{ id: "sale_new", number: "12" }]);
  const saleWrite = db.writes.find(row => row.path.endsWith("/sal/sale_new"));
  assert.equal(JSON.parse(saleWrite.data.d).no, "12");
  const settingsWrite = db.writes.find(row => row.path.endsWith("/employeeGateway/settings"));
  assert.equal(settingsWrite.data.nextInvoiceNumber, 13);
  assert.equal(db.writes.length, 3);
});

test("fails closed when the shared invoice counter is missing or exhausted", async () => {
  for (const nextInvoiceNumber of [undefined, 0, -1, "bad", Number.MAX_SAFE_INTEGER]) {
    const setting = { ...settings };
    if (nextInvoiceNumber !== undefined) setting.nextInvoiceNumber = nextInvoiceNumber;
    else delete setting.nextInvoiceNumber;
    const db = fakeDb({ setting, records: { stk: [material], mov: [], sal: [] } });
    await assert.rejects(() => applyManagerLegacyOperation({
      ...common, db, operationType: "stock.movement",
      changes: [{ collection: "mov", id: "move_new", record: { id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1" } }]
    }), { code: "invoice_counter_missing" });
    assert.equal(db.writes.length, 0);
  }
});

test("rejects string-encoded revision and invoice counter instead of coercing them", async () => {
  for (const setting of [
    { ...settings, stockRevision: "4" },
    { ...settings, nextInvoiceNumber: "12" }
  ]) {
    const db = fakeDb({ setting, records: { stk: [material], mov: [], sal: [] } });
    await assert.rejects(() => applyManagerLegacyOperation({
      ...common, db, operationType: "stock.movement",
      changes: [{ collection: "mov", id: "move_new", record: { id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1" } }]
    }), setting.stockRevision === "4"
      ? { code: "stock_revision_missing" }
      : { code: "invoice_counter_missing" });
    assert.equal(db.writes.length, 0);
  }
});

test("rejects a manager sale that would oversell the existing roll", async () => {
  const db = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  const sale = { id: "sale_new", lines: [{ mid: "m1", rid: "r1", q: "11", p: "600" }] };
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, operationType: "sale.create", changes: [{ collection: "sal", id: "sale_new", record: sale }]
  }), { code: "stock_would_become_negative" });
  assert.equal(db.writes.length, 0);
});

test("stock movement in/out and adjustment use one atomic revision", async () => {
  const db = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  const movement = { id: "move_new", mid: "m1", rid: "r1", t: "out", q: "3" };
  const result = await applyManagerLegacyOperation({
    ...common, db, operationType: "stock.movement", changes: [{ collection: "mov", id: "move_new", record: movement }]
  });
  assert.equal(result.revision, 5);
  assert.equal(db.writes.length, 3);
  assert.ok(db.writes.some(row => row.path.endsWith("/mov/move_new")));
});

test("rejects stale manager revision before reading or writing inventory", async () => {
  const db = fakeDb();
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, expectedRevision: 3, operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_new", record: { id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1" } }]
  }), { code: "stock_revision_conflict" });
  assert.equal(db.writes.length, 0);
  assert.equal(db.reads.length, 2);
});

test("rejects non-owner, unsupported collections and incomplete purchases", async () => {
  const db = fakeDb();
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, actorUid: "employee_123456", operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_new", record: { id: "move_new" } }]
  }), { code: "manager_owner_required" });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, operationType: "stock.movement",
    changes: [{ collection: "sal", id: "bad_sale", record: { id: "bad_sale" } }]
  }), { code: "manager_collection_not_allowed" });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, operationType: "purchase.receive",
    changes: [{ collection: "stk", id: "m2", record: { id: "m2" } }]
  }), { code: "incomplete_purchase_operation" });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, operationType: "purchase.receive",
    changes: [
      { collection: "stk", id: "m2", record: { id: "m2" } },
      { collection: "mov", id: "move_m2", record: { id: "move_m2" } },
      { collection: "pur", id: "purchase_1", record: { id: "purchase_1" } }
    ]
  }), { code: "incomplete_purchase_operation" });
  assert.equal(db.writes.length, 0);
});

test("idempotent retry returns prior receipt without writing again", async () => {
  const receipt = { operationId: "op_12345678", operationType: "stock.movement", revision: 5, status: "committed" };
  const db = fakeDb({ setting: { ...settings, stockRevision: 5 }, receipt: { actorUid: owner, payloadHash: await (async () => {
    // The same request fingerprint is produced by the public helper through a first committed run.
    const firstDb = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
    await applyManagerLegacyOperation({
      ...common, db: firstDb, operationType: "stock.movement",
      changes: [{ collection: "mov", id: "move_new", record: { id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1" } }]
    });
    return firstDb.writes.find(row => row.path.endsWith("/managerOperations/op_12345678")).data.payloadHash;
  })(), safeReceipt: receipt } });
  const result = await applyManagerLegacyOperation({
    ...common, db, operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_new", record: { id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1" } }]
  });
  assert.deepEqual(result, receipt);
  assert.equal(db.writes.length, 0);
});

test("rejects employee-gateway-disabled settings and malformed changes", async () => {
  const disabled = fakeDb({ setting: { ...settings, employeeGatewayEnabled: false } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: disabled, operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_new", record: { id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1" } }]
  }), { code: "employee_gateway_disabled" });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: fakeDb(), operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_new", record: { id: "other" } }]
  }), { code: "manager_record_id_mismatch" });
});

test("updates an existing material with update-time precondition", async () => {
  const db = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  const updated = { ...material, ws: "4.5" };
  const result = await applyManagerLegacyOperation({
    ...common, db, operationType: "stock.material.save",
    changes: [{ collection: "stk", id: "m1", record: updated }]
  });
  assert.equal(result.revision, 5);
  const materialWrite = db.writes.find(row => row.path.endsWith("/stk/m1"));
  assert.equal(materialWrite.type, "replace");
  assert.equal(materialWrite.updateTime, "doc-m1");
  assert.equal(JSON.parse(materialWrite.data.d).ws, "4.5");
});

test("rejects new movements and sale lines that point to missing rolls", async () => {
  const movementDb = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: movementDb, operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_orphan", record: { id: "move_orphan", mid: "m1", rid: "missing_roll", t: "in", q: "1" } }]
  }), { code: "movement_inventory_reference_missing" });
  const saleDb = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: saleDb, operationType: "sale.create",
    changes: [{ collection: "sal", id: "sale_orphan", record: { id: "sale_orphan", lines: [{ mid: "m1", rid: "missing_roll", q: "1" }] } }]
  }), { code: "sale_inventory_reference_missing" });
  assert.equal(movementDb.writes.length, 0);
  assert.equal(saleDb.writes.length, 0);
});

test("material deletion requires atomic removal of movements and rejects sales history", async () => {
  const movement = { id: "move_old", mid: "m1", rid: "r1", t: "in", q: "10" };
  const db = fakeDb({ records: { stk: [material], mov: [movement], sal: [] } });
  const result = await applyManagerLegacyOperation({
    ...common, db, operationType: "stock.material.delete",
    changes: [
      { collection: "stk", id: "m1", deleted: true },
      { collection: "mov", id: "move_old", deleted: true }
    ]
  });
  assert.equal(result.revision, 5);
  assert.equal(db.writes.length, 4);
  const saleDb = fakeDb({ records: {
    stk: [material], mov: [], sal: [{ id: "sale_old", lines: [{ mid: "m1", rid: "r1", q: "1" }] }]
  } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: saleDb, operationType: "stock.material.delete",
    changes: [{ collection: "stk", id: "m1", deleted: true }]
  }), { code: "material_has_sales_history" });
  assert.equal(saleDb.writes.length, 0);
});

test("rejects incomplete or multi-record manager operation shapes before transaction writes", async () => {
  const cases = [
    {
      operationType: "stock.material.save",
      changes: [
        { collection: "stk", id: "m1", record: { ...material, id: "m1" } },
        { collection: "stk", id: "m2", record: { id: "m2", rolls: [] } }
      ],
      code: "invalid_material_save_operation"
    },
    {
      operationType: "sale.update",
      changes: [{ collection: "sal", id: "sale_1", record: { id: "sale_1" } }],
      code: "invalid_sale_update_operation"
    },
    {
      operationType: "sale.void_restore",
      changes: [{ collection: "sal", id: "sale_1", record: { id: "sale_1", lines: [] } }],
      code: "invalid_sale_void_state"
    },
    {
      operationType: "stock.roll.save",
      changes: [{ collection: "mov", id: "move_1", record: { id: "move_1" } }],
      code: "invalid_roll_save_operation"
    }
  ];
  for (const item of cases) {
    const db = fakeDb({ records: { stk: [material], mov: [], sal: [{ id: "sale_1", lines: [] }] } });
    await assert.rejects(() => applyManagerLegacyOperation({
      ...common, db, operationType: item.operationType, changes: item.changes
    }), { code: item.code });
    assert.equal(db.writes.length, 0);
    assert.equal(db.reads.length, 0);
  }
});


test("rejects hexadecimal and non-decimal quantities in manager stock operations", async () => {
  const movementDb = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: movementDb, operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_hex", record: { id: "move_hex", mid: "m1", rid: "r1", t: "out", q: "0x2" } }]
  }), { code: "invalid_movement_quantity" });

  const saleDb = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db: saleDb, operationType: "sale.create",
    changes: [{ collection: "sal", id: "sale_hex", record: { id: "sale_hex", lines: [{ mid: "m1", rid: "r1", q: "0x2", p: "5" }] } }]
  }), { code: "invalid_sale_quantity" });

  assert.equal(movementDb.writes.length, 0);
  assert.equal(saleDb.writes.length, 0);
});


test("validates quantities on external manager sale lines too", async () => {
  for (const invalidQuantity of ["0x2", "0", "-1", "not-a-number"]) {
    const db = fakeDb({ records: { stk: [material], mov: [], sal: [] } });
    await assert.rejects(() => applyManagerLegacyOperation({
      ...common, db, operationType: "sale.create",
      changes: [{ collection: "sal", id: "sale_external", record: {
        id: "sale_external", lines: [{ external: true, mid: "external-item", rid: "external-roll", q: invalidQuantity, p: "5" }]
      } }]
    }), { code: "invalid_sale_quantity" });
    assert.equal(db.writes.length, 0);
  }
});

test("fails closed when a manager snapshot exceeds the supported document bound", async () => {
  const oversizedStock = Array.from({ length: 501 }, (_, index) => ({
    ...material, id: "m" + index, rolls: []
  }));
  const db = fakeDb({ records: { stk: oversizedStock, mov: [], sal: [] } });
  await assert.rejects(() => applyManagerLegacyOperation({
    ...common, db, operationType: "stock.movement",
    changes: [{ collection: "mov", id: "move_new", record: {
      id: "move_new", mid: "m1", rid: "r1", t: "in", q: "1"
    } }]
  }), { code: "manager_snapshot_too_large" });
  assert.equal(db.writes.length, 0);
});
