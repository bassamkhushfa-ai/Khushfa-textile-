import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const PROJECT_ID = "demo-khushfa-worker";
const HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const BASE = `http://${HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const nativeFetch = globalThis.fetch;

function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}
function fsValue(value) {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k,v]) => [k, fsValue(v)])) } };
  }
  throw new Error("unsupported fixture value");
}
function fromFs(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k,v]) => [k, fromFs(v)]));
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromFs);
  return undefined;
}
function fields(object) {
  return Object.fromEntries(Object.entries(object).map(([k,v]) => [k, fsValue(v)]));
}
async function put(path, data) {
  const result = await nativeFetch(`${BASE}/${path}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: fields(data) })
  });
  if (!result.ok) throw new Error(`seed failed for ${path}: ${result.status} ${await result.text()}`);
}
async function get(path) {
  const result = await nativeFetch(`${BASE}/${path}`, {
    headers: { Authorization: "Bearer owner" }
  });
  if (!result.ok) throw new Error(`read failed for ${path}: ${result.status} ${await result.text()}`);
  const doc = await result.json();
  return Object.fromEntries(Object.entries(doc.fields || {}).map(([k,v]) => [k, fromFs(v)]));
}
async function seedWorkspace(ws, stock = { r1: 20, r2: 10, r3: 8 }) {
  await put(`workspaces/${ws}/members/employee1`, { role: "employee", active: true });
  await put(`workspaces/${ws}/settings/financial`, { currency: "USD_SYP", usdToSypRate: 150 });
  await put(`workspaces/${ws}/inventory/itemA`, { name: "Fabric A", wholesalePrice: "10", retailPrice: "12" });
  await put(`workspaces/${ws}/inventory/itemB`, { name: "Fabric B", wholesalePrice: "10", retailPrice: "12" });
  await put(`workspaces/${ws}/inventory/itemA/rolls/r1`, { name: "Roll 1", warehouse: "1", quantity: stock.r1 ?? 20 });
  await put(`workspaces/${ws}/inventory/itemA/rolls/r2`, { name: "Roll 2", warehouse: "1", quantity: stock.r2 ?? 10 });
  await put(`workspaces/${ws}/inventory/itemB/rolls/r3`, { name: "Roll 3", warehouse: "2", quantity: stock.r3 ?? 8 });
  await put(`workspaces/${ws}/stockPartitions/p1`, { warehouse: "1", balances: { r1: stock.r1 ?? 20, r2: stock.r2 ?? 10 }, lastSaleId: "" });
  await put(`workspaces/${ws}/stockPartitions/p2`, { warehouse: "2", balances: { r3: stock.r3 ?? 8 }, lastSaleId: "" });
}
function sale(ws, key = "invoice_emu_001") {
  return {
    workspaceId: ws,
    idempotencyKey: key,
    saleNo: "1042",
    gross: 11400,
    discount: 900,
    total: 10500,
    lines: [
      { itemId: "itemA", rollId: "r1", partitionId: "p1", quantity: 2, price: 1500 },
      { itemId: "itemA", rollId: "r1", partitionId: "p1", quantity: 1, price: 1500 },
      { itemId: "itemA", rollId: "r2", partitionId: "p1", quantity: 3, price: 1800 },
      { itemId: "itemB", rollId: "r3", partitionId: "p2", quantity: 1, price: 1500 }
    ],
    deductions: [
      { partitionId: "p1", rollId: "r1", quantity: 3 },
      { partitionId: "p1", rollId: "r2", quantity: 3 },
      { partitionId: "p2", rollId: "r3", quantity: 1 }
    ]
  };
}
function env() {
  return {
    APP_ORIGIN: "https://staging.khushfa.invalid",
    FIREBASE_PROJECT_ID: PROJECT_ID,
    FIREBASE_WEB_API_KEY: "emulator-test-key",
    FIREBASE_CLIENT_EMAIL: "emulator-test@invalid",
    FIREBASE_PRIVATE_KEY: "unused-in-emulator",
    FIRESTORE_EMULATOR_HOST: HOST
  };
}
function request(body) {
  return new Request("https://worker.invalid/api/sales", {
    method: "POST",
    headers: {
      Origin: "https://staging.khushfa.invalid",
      Authorization: "Bearer emulator-firebase-id-token",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

test.before(() => {
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.includes("identitytoolkit.googleapis.com")) {
      return response({ users: [{ localId: "employee1" }] });
    }
    if (target.includes("oauth2.googleapis.com/token")) {
      return response({ access_token: "not-used-by-emulator" });
    }
    return nativeFetch(url, init);
  };
});
test.after(() => { globalThis.fetch = nativeFetch; });

test("Firestore Emulator supports transactional document reads through REST", async () => {
  await put("diagnostics/read_probe", { value: "ready" });
  const begin = await nativeFetch(`${BASE}:beginTransaction`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ options: { readWrite: {} } })
  });
  const beginText = await begin.text();
  assert.equal(begin.ok, true, beginText);
  const transaction = JSON.parse(beginText).transaction;
  const read = await nativeFetch(`${BASE}:batchGet`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      documents: [`projects/${PROJECT_ID}/databases/(default)/documents/diagnostics/read_probe`],
      transaction
    }),
    signal: AbortSignal.timeout(5000)
  });
  const readText = await read.text();
  assert.equal(read.ok, true, readText);
  const payload = JSON.parse(readText);
  const entry = Array.isArray(payload) ? payload[0] : payload;
  assert.equal(fromFs(entry.found.fields.value), "ready");
});

test("Firestore Emulator commits a four-line sale across two warehouses atomically", async () => {
  await seedWorkspace("ws_atomic");
  const result = await worker.fetch(request(sale("ws_atomic")), env());
  assert.equal(result.status, 201, await result.clone().text());
  const [p1, p2, storedSale] = await Promise.all([
    get("workspaces/ws_atomic/stockPartitions/p1"),
    get("workspaces/ws_atomic/stockPartitions/p2"),
    get("workspaces/ws_atomic/sales/invoice_emu_001")
  ]);
  assert.deepEqual(p1.balances, { r1: 17, r2: 7 });
  assert.deepEqual(p2.balances, { r3: 7 });
  assert.equal(p1.lastSaleId, "invoice_emu_001");
  assert.equal(p2.lastSaleId, "invoice_emu_001");
  assert.equal(storedSale.total, 10500);
  assert.equal(storedSale.lines.length, 4);
  assert.equal("profit" in storedSale, false);
  assert.equal("purchaseCost" in storedSale, false);
});

test("Firestore Emulator rejects a duplicate idempotency key without deducting stock twice", async () => {
  await seedWorkspace("ws_duplicate");
  const payload = sale("ws_duplicate");
  const first = await worker.fetch(request(payload), env());
  assert.equal(first.status, 201, await first.clone().text());
  const second = await worker.fetch(request(payload), env());
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, "duplicate_sale");
  const p1 = await get("workspaces/ws_duplicate/stockPartitions/p1");
  assert.deepEqual(p1.balances, { r1: 17, r2: 7 });
});

test("Firestore Emulator rejects insufficient stock and leaves both partitions unchanged", async () => {
  await seedWorkspace("ws_short", { r1: 2, r2: 10, r3: 8 });
  const result = await worker.fetch(request(sale("ws_short")), env());
  assert.equal(result.status, 409);
  assert.equal((await result.json()).error, "insufficient_stock");
  const [p1, p2] = await Promise.all([
    get("workspaces/ws_short/stockPartitions/p1"),
    get("workspaces/ws_short/stockPartitions/p2")
  ]);
  assert.deepEqual(p1.balances, { r1: 2, r2: 10 });
  assert.deepEqual(p2.balances, { r3: 8 });
});
