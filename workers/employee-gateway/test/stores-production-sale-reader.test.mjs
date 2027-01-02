import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresSaleReader } from "../src/stores-production-sale-reader.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test",
  emailVerified: true, role: "manager", storeId: "store-1"
};
const salesPath = "stores/store-1/sales";
const linesPath = saleId => salesPath + "/" + saleId + "/lines";

function harness() {
  const collections = new Map([
    [salesPath, [
      { id: "sale-old", data: () => ({ id: "sale-old", no: "101", ts: 1000, d: "2026-12-30", cust: "عميل قديم", disc: 2, void: false }) },
      { id: "sale-new", data: () => ({ id: "sale-new", no: "102", ts: 2000, d: "2026-12-31", cust: "عميل جديد", currency: "USD", disc: 1, void: true }) }
    ]],
    [linesPath("sale-old"), [
      { id: "2", data: () => ({ mid: "m1", rid: "r1", name: "بالمن/1", q: "2.5", p: "4" }) },
      { id: "1", data: () => ({ mid: "m1", rid: "r1", name: "بالمن/1", q: 1, p: 3 }) }
    ]],
    [linesPath("sale-new"), [
      { id: "1", data: () => ({ name: "ستارة رول", q: 2, p: 5, external: true }) }
    ]]
  ]);
  const api = {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: collections.get(path) || [] })
  };
  return { api };
}

test("reads production headers with nested lines and derives totals without writing", async () => {
  const h = harness();
  const reader = createProductionStoresSaleReader(h.api, {}, session);
  const rows = await reader.listSales();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, "sale-new");
  assert.equal(rows[0].status, "void");
  assert.equal(rows[0].total, 10);
  assert.equal(rows[0].netTotal, 9);
  assert.equal(rows[0].lines[0].external, true);
  assert.equal(rows[1].id, "sale-old");
  assert.equal(rows[1].total, 13);
  assert.equal(rows[1].netTotal, 11);
  assert.deepEqual(rows[1].lines.map(line => line.id), ["1", "2"]);
  assert.equal(rows[1].lines[1].lineTotal, 10);
});

test("rejects malformed line values, discounts and unsafe read limits", async () => {
  const h = harness();
  const reader = createProductionStoresSaleReader(h.api, {}, session);
  await assert.rejects(reader.listSales({ limit: 101 }), { code: "invalid_store_sale_read_limit" });
  const nullPrice = {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: path === salesPath
      ? [{ id: "null-price", data: () => ({ id: "null-price", ts: 10, disc: 0 }) }]
      : [{ id: "1", data: () => ({ name: "مادة", q: 1, p: null }) }] })
  };
  await assert.rejects(
    createProductionStoresSaleReader(nullPrice, {}, session).listSales(),
    { code: "invalid_store_sale_line_price" }
  );
  const bad = {
    collection: (_db, ...parts) => parts.join("/"),
    getDocs: async path => ({ docs: path === salesPath
      ? [{ id: "bad", data: () => ({ id: "bad", ts: 10, disc: 0 }) }]
      : [{ id: "1", data: () => ({ name: "مادة", q: -1, p: 2 }) }] })
  };
  await assert.rejects(
    createProductionStoresSaleReader(bad, {}, session).listSales(),
    { code: "invalid_store_sale_line_quantity" }
  );
});

test("requires a verified manager session", () => {
  const h = harness();
  assert.throws(() => createProductionStoresSaleReader(h.api, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" });
});

test("normalizes Firestore Timestamp values and applies a bounded descending query when supported", async () => {
  let queryShape = null;
  const api = {
    collection: (_db, ...parts) => parts.join("/"),
    orderBy: (field, direction) => ({ field, direction }),
    limit: count => ({ limit: count }),
    query: (ref, order, cap) => { queryShape = { ref, order, cap }; return ref; },
    getDocs: async path => ({ docs: path === salesPath
      ? [{ id: "timestamp-sale", data: () => ({ id: "timestamp-sale", ts: { toMillis: () => 5000 }, disc: 0 }) }]
      : [{ id: "1", data: () => ({ name: "مادة", q: 1, p: 2 }) }] })
  };
  const rows = await createProductionStoresSaleReader(api, {}, session).listSales({ limit: 12 });
  assert.equal(rows[0].timestamp, 5000);
  assert.deepEqual(queryShape, {
    ref: salesPath,
    order: { field: "ts", direction: "desc" },
    cap: { limit: 12 }
  });
});
