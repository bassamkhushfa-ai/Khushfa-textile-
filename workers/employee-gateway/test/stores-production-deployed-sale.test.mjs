import test from "node:test";
import assert from "node:assert/strict";
import { createDeployedSchemaStoresSale } from "../src/stores-production-deployed-sale.mjs";

const session = { uid: "manager-1", email: "manager@example.test", emailVerified: true, role: "manager", storeId: "store-1" };
const date = "2026-12-31";
const timestamp = 1798700000000;
const materialPath = "stores/store-1/inventory/fabric-1";
const rollPath = materialPath + "/rolls/roll-1";
const costPath = "stores/store-1/privateFinanceInventory/fabric-1";
const movementRoot = "stores/store-1/movements";
const financePath = "stores/store-1/privateFinanceSales/sale-1";

function harness(seed = {}, afterRequestPreflight = null) {
  const data = new Map(Object.entries(seed));
  const writes = [];
  const snapshot = (path, value) => ({
    id: path.split("/").pop(), ref: { path },
    exists: () => data.has(path), data: () => value
  });
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    collection: (_db, ...parts) => ({ path: parts.join("/") }),
    where: (field, op, value) => ({ field, op, value }),
    query: (collection, filter) => ({ path: collection.path, filter }),
    getDocs: async query => {
      const prefix = query.path + "/";
      const docs = [...data.entries()].filter(([path, value]) =>
        path.startsWith(prefix) && query.filter.value.includes(value[query.filter.field])
      ).map(([path, value]) => snapshot(path, value));
      if (query.path === "stores/store-1/saleRequests" && afterRequestPreflight) {
        afterRequestPreflight(data);
      }
      return { docs };
    },
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => snapshot(ref.path, data.get(ref.path)),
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
function seed() {
  return {
    [materialPath]: { id: "fabric-1", gid: "بالمن", name: "بالمن 1", ws: "5", rt: "6" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 12, warehouse: "1" },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 12, remainingCostValue: 24, averageUnitCost: 2, revision: 1 }
    } }
  };
}
const args = (saleId = "sale-1", lines = [{
  materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
  quantity: 5, salePrice: 4
}]) => ({
  saleId, invoiceNo: "INV-001", kind: "retail", date, timestamp,
  currency: "USD", customerName: "عميل نقدي", discount: 1, lines
});

test("posts deployed invoice, nested lines, immutable movement and private cost without guarded roll fields", async () => {
  const h = harness(seed());
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  const result = await service.postSale(args());
  assert.equal(result.total, 20);
  assert.equal(result.netTotal, 19);
  assert.deepEqual(h.data.get("stores/store-1/sales/sale-1"), {
    id: "sale-1", no: "INV-001", ts: timestamp, d: date,
    cust: "عميل نقدي", kind: "retail", type: "retail",
    currency: "USD", disc: 1, note: "", void: false
  });
  assert.deepEqual(h.data.get("stores/store-1/sales/sale-1/lines/1"), {
    mid: "fabric-1", rid: "roll-1", name: "بالمن/1",
    q: 5, p: 4, external: false
  });
  assert.deepEqual(h.data.get(movementRoot + "/sale_sale-1_0"), {
    id: "sale_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 5, ts: timestamp, d: date
  });
  assert.deepEqual(h.data.get(rollPath), { id: "roll-1", name: "رول 1", open: 12, warehouse: "1" });
  assert.equal(h.data.get(costPath).rolls["roll-1"].quantity, 7);
  assert.equal(h.data.get(costPath).rolls["roll-1"].remainingCostValue, 14);
  assert.equal(h.data.get(financePath).revenue, 19);
  assert.equal(h.data.get(financePath).grossProfit, 9);
  assert.equal(h.writes.some(write => write.path === rollPath), false);
});

test("reconstructs current stock from opening plus signed in/out/adjustment movements", async () => {
  const h = harness({
    ...seed(),
    [movementRoot + "/in-1"]: { id: "in-1", mid: "fabric-1", rid: "roll-1", t: "in", q: 3, ts: timestamp, d: date },
    [movementRoot + "/out-1"]: { id: "out-1", mid: "fabric-1", rid: "roll-1", t: "out", q: 2, ts: timestamp, d: date },
    [movementRoot + "/adj-1"]: { id: "adj-1", mid: "fabric-1", rid: "roll-1", t: "adj", q: -1, ts: timestamp, d: date },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 12, remainingCostValue: 24, averageUnitCost: 2, revision: 1 }
    } }
  });
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  await service.postSale(args("sale-after-movements", [{
    materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
    quantity: 2, salePrice: 4
  }]));
  assert.equal(h.data.get(costPath).rolls["roll-1"].quantity, 10);
});

test("fails closed on movement/cost mismatch, oversell, and external stock lines", async () => {
  const h = harness(seed());
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  h.data.get(costPath).rolls["roll-1"].quantity = 11;
  await assert.rejects(service.postSale(args("mismatch")), { code: "store_sale_roll_cost_missing_or_mismatched" });
  h.data.get(costPath).rolls["roll-1"].quantity = 12;
  await assert.rejects(service.postSale(args("oversell", [{
    materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
    quantity: 13, salePrice: 4
  }])), { code: "insufficient_roll_stock" });
  await assert.rejects(service.postSale(args("external", [{
    materialId: "fabric-1", rollId: "roll-1", name: "طلب خارجي",
    quantity: 1, salePrice: 4, external: true
  }])), { code: "external_line_not_supported_by_deployed_stock_sale" });
  await assert.rejects(service.postSale({
    ...args("credit-sale"), customerKey: "customer-1"
  }), { code: "customer_account_ledger_not_supported_by_deployed_sale" });
  assert.equal(h.writes.length, 0);
});

test("rejects duplicate invoice IDs, missing roll/cost, and more than four selected rolls", async () => {
  const h = harness(seed());
  h.data.set("stores/store-1/sales/existing", { id: "existing" });
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  await assert.rejects(service.postSale(args("existing")), { code: "store_sale_already_exists" });
  await assert.rejects(service.postSale(args("missing-roll", [{
    materialId: "fabric-1", rollId: "missing", name: "بالمن/1", quantity: 1, salePrice: 4
  }])), { code: "store_sale_roll_not_found" });
  const many = [1,2,3,4,5].map((n) => ({
    materialId: "fabric-1", rollId: "roll-" + n, name: "مادة",
    quantity: 1, salePrice: 4
  }));
  await assert.rejects(service.postSale(args("too-many", many)), { code: "store_sale_exceeds_atomic_roll_limit" });
  assert.equal(h.writes.length, 0);
});

test("requires a verified manager and all deployed query APIs", () => {
  const h = harness(seed());
  assert.throws(() => createDeployedSchemaStoresSale(h.api, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" });
  const { query, ...apiWithoutQuery } = h.api;
  assert.throws(() => createDeployedSchemaStoresSale(apiWithoutQuery, {}, session),
    { code: "firestore_api_missing_required_method" });
});


test("rejects a discount equal to invoice total before any writes", async () => {
  const h = harness(seed());
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  await assert.rejects(
    service.postSale({ ...args(), discount: 20 }),
    { code: "store_sale_discount_must_be_less_than_total" }
  );
  assert.equal(h.writes.length, 0);
});


const requestPath = "stores/store-1/saleRequests/req_12345678";
function pendingRequest() {
  return {
    requestId: "req_12345678",
    kind: "retail",
    createdAt: timestamp,
    customerName: "عميل طلب الموظف",
    createdBy: "employee-1",
    status: "pending",
    lines: [{
      materialId: "fabric-1", rollId: "roll-1",
      quantity: 3, salePrice: 5
    }]
  };
}

test("manager approval atomically posts deployed invoice, stock, cost and request status", async () => {
  const h = harness({ ...seed(), [requestPath]: pendingRequest() });
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  const result = await service.approveSaleRequest({
    requestId: "req_12345678",
    saleId: "sale-from-request",
    invoiceNo: "INV-REQ-1",
    date,
    timestamp,
    currency: "USD"
  });
  assert.equal(result.status, "posted");
  assert.equal(result.netTotal, 15);
  assert.equal(h.data.get("stores/store-1/sales/sale-from-request").cust, "عميل طلب الموظف");
  assert.equal(h.data.get("stores/store-1/sales/sale-from-request/lines/1").name, "بالمن 1");
  assert.equal(h.data.get("stores/store-1/sales/sale-from-request/lines/1").roll, "رول 1");
  assert.equal(h.data.get("stores/store-1/privateFinanceInventory/fabric-1").rolls["roll-1"].quantity, 9);
  assert.equal(h.data.get(requestPath).status, "approved");
  assert.equal(h.data.get(requestPath).saleId, "sale-from-request");
  assert.equal(h.data.get(requestPath).reviewedBy, session.uid);
  const writes = h.writes.map(write => write.path);
  assert.ok(writes.includes("stores/store-1/sales/sale-from-request"));
  assert.ok(writes.includes("stores/store-1/movements/sale_sale-from-request_0"));
  assert.ok(writes.includes("stores/store-1/privateFinanceSales/sale-from-request"));
  assert.ok(writes.includes(requestPath));
});

test("approval fails closed for rejected and manager-forged requests without writes", async () => {
  const rejected = pendingRequest();
  rejected.status = "rejected";
  const h = harness({ ...seed(), [requestPath]: rejected });
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  await assert.rejects(service.approveSaleRequest({
    requestId: "req_12345678", saleId: "sale-rejected",
    invoiceNo: "INV-X", date, timestamp
  }), { code: "sale_request_not_pending_or_invalid" });
  assert.equal(h.writes.length, 0);

  const forged = pendingRequest();
  forged.createdBy = session.uid;
  const h2 = harness({ ...seed(), [requestPath]: forged });
  const service2 = createDeployedSchemaStoresSale(h2.api, {}, session);
  await assert.rejects(service2.approveSaleRequest({
    requestId: "req_12345678", saleId: "sale-forged",
    invoiceNo: "INV-Y", date, timestamp
  }), { code: "sale_request_not_pending_or_invalid" });
  assert.equal(h2.writes.length, 0);
});


test("approval rechecks request status inside the transaction after preflight query", async () => {
  const h = harness(
    { ...seed(), [requestPath]: pendingRequest() },
    data => data.set(requestPath, { ...data.get(requestPath), status: "rejected" })
  );
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  await assert.rejects(service.approveSaleRequest({
    requestId: "req_12345678",
    saleId: "sale-raced",
    invoiceNo: "INV-RACE",
    date,
    timestamp
  }), { code: "sale_request_not_pending_or_invalid" });
  assert.equal(h.writes.length, 0);
  assert.equal(h.data.has("stores/store-1/sales/sale-raced"), false);
  assert.equal(h.data.get(requestPath).status, "rejected");
});


test("approval rejects request and line payloads containing unapproved fields", async () => {
  const cases = [
    request => { request.purchaseCost = 9; },
    request => { request.createdAt = "yesterday"; },
    request => { request.lines[0].warehouse = "3"; }
  ];
  for (let index = 0; index < cases.length; index += 1) {
    const request = pendingRequest();
    cases[index](request);
    const h = harness({ ...seed(), [requestPath]: request });
    const service = createDeployedSchemaStoresSale(h.api, {}, session);
    await assert.rejects(service.approveSaleRequest({
      requestId: "req_12345678",
      saleId: "sale-untrusted-" + index,
      invoiceNo: "INV-UNTRUSTED-" + index,
      date,
      timestamp
    }), { code: "sale_request_not_pending_or_invalid" });
    assert.equal(h.writes.length, 0);
    assert.equal(h.data.has("stores/store-1/sales/sale-untrusted-" + index), false);
  }
});


test("approval leaves request pending when invoice ID already exists", async () => {
  const request = pendingRequest();
  const existingSalePath = "stores/store-1/sales/sale-duplicate";
  const h = harness({
    ...seed(),
    [requestPath]: request,
    [existingSalePath]: { id: "sale-duplicate", no: "OLD" }
  });
  const service = createDeployedSchemaStoresSale(h.api, {}, session);
  await assert.rejects(service.approveSaleRequest({
    requestId: "req_12345678",
    saleId: "sale-duplicate",
    invoiceNo: "INV-DUP",
    date,
    timestamp
  }), { code: "store_sale_already_exists" });
  assert.equal(h.data.get(requestPath).status, "pending");
  assert.equal(h.data.get(existingSalePath).no, "OLD");
  assert.equal(h.writes.length, 0);
});

test("approval revalidates the full request schema inside the transaction", async () => {
  const mutations = [
    request => { request.purchaseCost = 99; },
    request => { request.createdAt = "yesterday"; },
    request => { request.lines[0].warehouse = "2"; }
  ];
  for (let index = 0; index < mutations.length; index += 1) {
    const h = harness(
      { ...seed(), [requestPath]: pendingRequest() },
      data => mutations[index](data.get(requestPath))
    );
    const service = createDeployedSchemaStoresSale(h.api, {}, session);
    await assert.rejects(service.approveSaleRequest({
      requestId: "req_12345678",
      saleId: "sale-raced-schema-" + index,
      invoiceNo: "INV-RACE-SCHEMA-" + index,
      date,
      timestamp
    }), { code: "sale_request_not_pending_or_invalid" });
    assert.equal(h.writes.length, 0);
    assert.equal(h.data.has("stores/store-1/sales/sale-raced-schema-" + index), false);
  }
});

test("approval rejects numeric strings and non-string stock identifiers", async () => {
  const mutations = [
    request => { request.lines[0].quantity = "3"; },
    request => { request.lines[0].salePrice = "5"; },
    request => { request.lines[0].materialId = 123; },
    request => { request.lines[0].rollId = 456; }
  ];
  for (let index = 0; index < mutations.length; index += 1) {
    const request = pendingRequest();
    mutations[index](request);
    const h = harness({ ...seed(), [requestPath]: request });
    const service = createDeployedSchemaStoresSale(h.api, {}, session);
    await assert.rejects(service.approveSaleRequest({
      requestId: "req_12345678",
      saleId: "sale-invalid-types-" + index,
      invoiceNo: "INV-INVALID-TYPES-" + index,
      date,
      timestamp
    }), { code: "sale_request_not_pending_or_invalid" });
    assert.equal(h.writes.length, 0);
    assert.equal(h.data.has("stores/store-1/sales/sale-invalid-types-" + index), false);
  }
});

test("approval rejects line type changes that occur after the preflight query", async () => {
  for (const field of ["quantity", "salePrice", "materialId", "rollId"]) {
    const h = harness(
      { ...seed(), [requestPath]: pendingRequest() },
      data => {
        const request = data.get(requestPath);
        request.lines[0][field] = field === "materialId" ? 123 :
          field === "rollId" ? 456 : "3";
      }
    );
    const service = createDeployedSchemaStoresSale(h.api, {}, session);
    await assert.rejects(service.approveSaleRequest({
      requestId: "req_12345678",
      saleId: "sale-raced-invalid-type-" + field,
      invoiceNo: "INV-RACE-TYPE-" + field,
      date,
      timestamp
    }), { code: "sale_request_not_pending_or_invalid" });
    assert.equal(h.writes.length, 0);
    assert.equal(h.data.has("stores/store-1/sales/sale-raced-invalid-type-" + field), false);
  }
});
