import test from "node:test";
import assert from "node:assert/strict";
import { createProductionEmployeeCatalogPublisher } from "../src/stores-production-employee-catalog-publisher.mjs";

const row = (overrides = {}) => ({
  catalogId: "m1__r1", materialId: "m1", materialName: "بالمن 1",
  groupName: "بالمن", materialNumber: "1", rollId: "r1",
  rollLabel: "رول 1", availableQuantity: 12, unit: "m",
  warehouseNumber: 2, wholesalePrice: 4, retailPrice: 5,
  active: true, updatedAt: new Date("2027-01-01T12:00:00Z"), ...overrides
});
function fixture(current = 0) {
  const writes = [];
  const metaPath = "stores/store1/employeeCatalogMeta/current";
  const api = {
    doc(_db, ...parts) { return { path: parts.join("/") }; },
    serverTimestamp() { return "SERVER_TIMESTAMP"; },
    async runTransaction(_db, callback) {
      return callback({
        async get(ref) {
          assert.equal(ref.path, metaPath);
          return { exists: () => current > 0, data: () => ({ activeGeneration: current }) };
        },
        set(ref, data) { writes.push({ path: ref.path, data }); }
      });
    }
  };
  const session = Object.freeze({
    role: "manager", emailVerified: true, email: "manager@example.com",
    uid: "manager1", storeId: "store1"
  });
  return { publisher: createProductionEmployeeCatalogPublisher(api, {}, session), writes };
}
const projection = (...documents) => ({
  readOnly: true, source: "deployed-inventory-schema", documents
});

test("publishes immutable roll rows and switches active generation in one transaction", async () => {
  const f = fixture(4);
  const result = await f.publisher.publish(projection(row(), row({
    catalogId: "m2__r2", materialId: "m2", rollId: "r2"
  })));
  assert.deepEqual({ ...result }, { generation: 5, rowCount: 2 });
  assert.equal(f.writes.length, 3);
  assert.ok(f.writes.some(w => w.path.endsWith("/employeeCatalogGenerations/5/rolls/m1__r1")));
  const pointer = f.writes.find(w => w.path === "stores/store1/employeeCatalogMeta/current");
  assert.equal(pointer.data.activeGenerationId, "5");
  assert.equal(pointer.data.updatedBy, "manager1");
  for (const write of f.writes) {
    assert.equal("buyPrice" in write.data, false);
    assert.equal("cost" in write.data, false);
    assert.equal("profit" in write.data, false);
  }
});

test("empty inventory publishes an empty active generation", async () => {
  const f = fixture();
  assert.deepEqual({ ...(await f.publisher.publish(projection())) },
    { generation: 1, rowCount: 0 });
  assert.equal(f.writes.length, 1);
});

test("rejects employee sessions, unverified managers and invalid store IDs", () => {
  const api = { doc() {}, runTransaction() {}, serverTimestamp() {} };
  for (const session of [
    { role: "employee", emailVerified: true, uid: "e", email: "e@x", storeId: "store1" },
    { role: "manager", emailVerified: false, uid: "m", email: "m@x", storeId: "store1" },
    { role: "manager", emailVerified: true, uid: "m", email: "m@x", storeId: "bad/id" }
  ]) {
    assert.throws(() => createProductionEmployeeCatalogPublisher(api, {}, session),
      { code: "verified_active_store_manager_required" });
  }
});

test("rejects malformed or financial projection rows before transaction writes", async () => {
  const f = fixture();
  await assert.rejects(f.publisher.publish(projection(row({ buyPrice: 3 }))),
    { code: "invalid_or_duplicate_employee_catalog_document" });
  await assert.rejects(f.publisher.publish(projection(row({ availableQuantity: -1 }))),
    { code: "invalid_employee_catalog_document" });
  await assert.rejects(f.publisher.publish(projection(...Array.from({ length: 400 }, (_, i) =>
    row({ catalogId: "m" + i + "__r1", materialId: "m" + i })
  ))), { code: "employee_catalog_exceeds_atomic_publish_limit" });
  assert.equal(f.writes.length, 0);
});
