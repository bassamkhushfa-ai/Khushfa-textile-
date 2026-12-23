import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, webcrypto } from "node:crypto";
import worker from "../src/index.js";

globalThis.crypto ||= webcrypto;
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
function stringValue(value) { return { stringValue: value }; }
function numberValue(value) { return { integerValue: String(value) }; }
function partitionDoc(warehouse, balances) {
  return {
    name: `projects/khushfa-staging/databases/(default)/documents/workspaces/ws1/stockPartitions/p${warehouse}`,
    updateTime: "2026-12-23T07:00:00.000000Z",
    fields: {
      warehouse: stringValue(warehouse),
      balances: { mapValue: { fields: Object.fromEntries(Object.entries(balances).map(([k,v]) => [k, numberValue(v)])) } },
      lastSaleId: stringValue("")
    }
  };
}
function requestBody() {
  return {
    workspaceId: "ws1",
    idempotencyKey: "invoice_test_001",
    saleNo: "1042",
    date: "2026-12-23",
    customer: "Test customer",
    phone: "12345",
    kind: "ws",
    note: "saved invoice note",
    paid: 2500,
    gross: 11400,
    discount: 900,
    total: 10500,
    lines: [
      { itemId: "itemA", rollId: "r1", partitionId: "p1", quantity: 2, price: 1500, itemName: "Fabric A", itemNumber: "A1", rollName: "Roll one" },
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
function setupFetch(options = {}) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    calls.push({ url: target, init });
    if (target.includes("identitytoolkit.googleapis.com")) {
      return response({ users: [{ localId: "employee1" }] });
    }
    if (target.includes("oauth2.googleapis.com/token")) {
      return response({ access_token: "fake-service-access-token" });
    }
    if (target.includes(":beginTransaction")) {
      if (options.failBegin) throw new Error("simulated Firestore network outage");
      return response({ transaction: "fake-transaction" });
    }
    if (target.includes(":commit")) {
      if (options.commitStatus) return response({ error: "commit rejected" }, options.commitStatus);
      options.committedWrites = JSON.parse(init.body).writes;
      return response({});
    }
    if (target.includes("firestore.googleapis.com") && target.includes(":batchGet")) {
      const names = JSON.parse(init.body).documents || [];
      const entries = names.map(name => {
        const path = name.split("/documents/")[1] || "";
        let fields;
        let updateTime = "2026-12-23T07:00:00.000000Z";
        if (path.endsWith("/members/employee1")) {
          fields = { role: stringValue("employee"), active: { booleanValue: !options.disabled } };
        } else if (path.endsWith("/settings/financial")) {
          fields = options.missingFx ? undefined : { currency: stringValue("USD_SYP"), usdToSypRate: numberValue(150) };
        } else if (path.endsWith("/inventory/itemA") || path.endsWith("/inventory/itemB")) {
          fields = { wholesalePrice: stringValue("10"), retailPrice: stringValue("12") };
        } else if (path.endsWith("/inventory/itemA/rolls/r1") || path.endsWith("/inventory/itemA/rolls/r2")) {
          fields = { warehouse: stringValue("1") };
        } else if (path.endsWith("/inventory/itemB/rolls/r3")) {
          fields = { warehouse: stringValue("2") };
        } else if (path.endsWith("/stockPartitions/p1")) {
          const p = partitionDoc("1", options.lowStock ? { r1: 2, r2: 10 } : { r1: 20, r2: 10 });
          fields = p.fields; updateTime = p.updateTime;
        } else if (path.endsWith("/stockPartitions/p2")) {
          const p = partitionDoc("2", { r3: 8 });
          fields = p.fields; updateTime = p.updateTime;
        } else if (path.endsWith("/sales/invoice_test_001") && options.duplicate) {
          fields = { saleNo: stringValue("1042") };
        }
        return fields ? { found: { name, updateTime, fields } } : { missing: name };
      });
      return response(entries);
    }
    if (target.includes("firestore.googleapis.com")) {
      const path = new URL(target).pathname;
      if (path.endsWith("/members/employee1")) {
        if (options.disabled) return response({ fields: { role: stringValue("employee"), active: { booleanValue: false } } });
        return response({ fields: { role: stringValue("employee"), active: { booleanValue: true } } });
      }
      if (path.endsWith("/settings/financial")) return response({ fields: { currency: stringValue("USD_SYP"), usdToSypRate: numberValue(150) } });
      if (path.endsWith("/inventory/itemA")) {
        return response({ fields: { wholesalePrice: stringValue("10"), retailPrice: stringValue("12") } });
      }
      if (path.endsWith("/inventory/itemB")) {
        return response({ fields: { wholesalePrice: stringValue("10"), retailPrice: stringValue("12") } });
      }
      if (path.endsWith("/inventory/itemA/rolls/r1") || path.endsWith("/inventory/itemA/rolls/r2")) {
        return response({ fields: { warehouse: stringValue("1") } });
      }
      if (path.endsWith("/inventory/itemB/rolls/r3")) {
        return response({ fields: { warehouse: stringValue("2") } });
      }
      if (path.endsWith("/stockPartitions/p1")) {
        return response(partitionDoc("1", options.lowStock ? { r1: 2, r2: 10 } : { r1: 20, r2: 10 }));
      }
      if (path.endsWith("/stockPartitions/p2")) {
        return response(partitionDoc("2", { r3: 8 }));
      }
      if (path.endsWith("/sales/invoice_test_001")) {
        if (options.duplicate) return response({ fields: { saleNo: stringValue("1042") } });
        return response({ error: "not found" }, 404);
      }
      return response({ error: "unexpected path" }, 500);
    }
    return response({ error: "unexpected host" }, 500);
  };
  return {
    calls,
    restore() { globalThis.fetch = originalFetch; }
  };
}
function env() {
  return {
    APP_ORIGIN: "https://staging.khushfa.invalid",
    FIREBASE_PROJECT_ID: "khushfa-staging",
    FIREBASE_WEB_API_KEY: "test-web-api-key",
    FIREBASE_CLIENT_EMAIL: "worker-test@khushfa-staging.iam.gserviceaccount.com",
    FIREBASE_PRIVATE_KEY: privateKey
  };
}
function makeRequest(body = requestBody()) {
  return new Request("https://worker.invalid/api/sales", {
    method: "POST",
    headers: {
      Origin: "https://staging.khushfa.invalid",
      Authorization: "Bearer firebase-id-token",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

test("commits a four-line two-warehouse sale as two stock writes plus one sale write", async () => {
  const mock = setupFetch();
  try {
    const result = await worker.fetch(makeRequest(), env());
    assert.equal(result.status, 201);
    const body = await result.json();
    assert.equal(body.saleId, "invoice_test_001");
    assert.equal(mock.calls.filter(x => x.url.includes(":commit")).length, 1);
    const writes = mock.calls.find(x => x.url.includes(":commit"));
    const committed = JSON.parse(writes.init.body).writes;
    assert.equal(committed.length, 3);
    assert.equal(committed.filter(x => x.currentDocument?.exists === false).length, 1);
    const stockWrites = committed.filter(x => x.update?.name?.includes("/stockPartitions/"));
    assert.equal(stockWrites.length, 2);
    assert.ok(stockWrites.every(x => typeof x.update.name === "string" && x.currentDocument?.updateTime));
    const p1Write = stockWrites.find(x => x.update.name.endsWith("/stockPartitions/p1"));
    const p2Write = stockWrites.find(x => x.update.name.endsWith("/stockPartitions/p2"));
    assert.equal(p1Write.update.fields.balances.mapValue.fields.r1.integerValue, "17");
    assert.equal(p1Write.update.fields.balances.mapValue.fields.r2.integerValue, "7");
    assert.equal(p2Write.update.fields.balances.mapValue.fields.r3.integerValue, "7");
    const saleWrite = committed.find(x => x.currentDocument?.exists === false);
    assert.equal(saleWrite.update.fields.gross.integerValue, "11400");
    assert.equal(saleWrite.update.fields.customer.stringValue, "Test customer");
    assert.equal(saleWrite.update.fields.phone.stringValue, "12345");
    assert.equal(saleWrite.update.fields.kind.stringValue, "ws");
    assert.equal(saleWrite.update.fields.date.stringValue, "2026-12-23");
    assert.equal(saleWrite.update.fields.note.stringValue, "saved invoice note");
    assert.equal(saleWrite.update.fields.paid.integerValue, "2500");
    const savedLines = saleWrite.update.fields.lines.arrayValue.values;
    assert.equal(savedLines[0].mapValue.fields.itemName.stringValue, "Fabric A");
    assert.equal(savedLines[0].mapValue.fields.rollName.stringValue, "Roll one");
    assert.equal("profit" in saleWrite.update.fields, false);
    assert.equal("purchaseCost" in saleWrite.update.fields, false);
  } finally {
    mock.restore();
  }
});

test("rejects a sale price not present in the inventory catalog before commit", async () => {
  const mock = setupFetch();
  try {
    const body = requestBody();
    body.lines[0].price = 1650;
    body.gross = 11700;
    body.total = 10800;
    const result = await worker.fetch(makeRequest(body), env());
    assert.equal(result.status, 403);
    assert.equal((await result.json()).error, "sale_price_not_authorized");
    assert.equal(mock.calls.some(x => x.url.includes(":commit")), false);
  } finally {
    mock.restore();
  }
});

test("rejects an inactive employee before stock changes", async () => {
  const mock = setupFetch({ disabled: true });
  try {
    const result = await worker.fetch(makeRequest(), env());
    assert.equal(result.status, 403);
    assert.equal((await result.json()).error, "employee_inactive");
    assert.equal(mock.calls.some(x => x.url.includes(":commit")), false);
  } finally {
    mock.restore();
  }
});

test("rejects insufficient stock without committing any document", async () => {
  const mock = setupFetch({ lowStock: true });
  try {
    const result = await worker.fetch(makeRequest(), env());
    assert.equal(result.status, 409);
    assert.equal((await result.json()).error, "insufficient_stock");
    assert.equal(mock.calls.some(x => x.url.includes(":commit")), false);
  } finally {
    mock.restore();
  }
});

test("rejects a duplicate idempotency key before writing", async () => {
  const mock = setupFetch({ duplicate: true });
  try {
    const result = await worker.fetch(makeRequest(), env());
    assert.equal(result.status, 409);
    assert.equal((await result.json()).error, "duplicate_sale");
    assert.equal(mock.calls.some(x => x.url.includes(":commit")), false);
  } finally {
    mock.restore();
  }
});

test("rejects a commit conflict instead of overwriting concurrent stock changes", async () => {
  const mock = setupFetch({ commitStatus: 409 });
  try {
    const result = await worker.fetch(makeRequest(), env());
    assert.equal(result.status, 409);
    assert.equal((await result.json()).error, "stock_conflict");
  } finally {
    mock.restore();
  }
});

test("returns a gateway timeout when Firestore is unreachable", async () => {
  const mock = setupFetch({ failBegin: true });
  try {
    const result = await worker.fetch(makeRequest(), env());
    assert.equal(result.status, 504);
    assert.equal((await result.json()).error, "firestore_unavailable");
    assert.equal(mock.calls.some(x => x.url.includes(":commit")), false);
  } finally {
    mock.restore();
  }
});
