import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacySaleWorkerPayload } from "../src/legacy-sale-adapter.js";

const materials = [
  { id: "fabricA", warehouse: "1", rolls: [{ id: "roll1", warehouse: "1" }, { id: "roll2", warehouse: "1" }] },
  { id: "fabricB", rolls: [{ id: "roll3", warehouse: "2" }] }
];
function sale(overrides = {}) {
  return {
    id: "invoice_001",
    no: "105",
    d: "2026-12-23",
    cust: "Customer A",
    phone: "12345",
    kind: "ws",
    disc: "100",
    paid: "500",
    note: "test note",
    accountFxRate: "150",
    lines: [
      { mid: "fabricA", rid: "roll1", q: "2", p: "1500" },
      { mid: "fabricA", rid: "roll1", q: "1", p: "1500" },
      { mid: "fabricA", rid: "roll2", q: "3", p: "1800" },
      { mid: "fabricB", rid: "roll3", q: "1", p: "1500" }
    ],
    ...overrides
  };
}
const build = (s = sale(), m = materials, rate = 150) =>
  buildLegacySaleWorkerPayload({ sale: s, materials: m, workspaceId: "ws1", workspaceExchangeRate: rate });

test("maps legacy sale fields and preserves customer/payment metadata without mutating source", () => {
  const source = sale();
  const before = JSON.stringify(source);
  const payload = build(source);
  assert.equal(payload.idempotencyKey, "invoice_001");
  assert.equal(payload.customer, "Customer A");
  assert.equal(payload.phone, "12345");
  assert.equal(payload.kind, "ws");
  assert.equal(payload.paid, 500);
  assert.equal(payload.gross, 11400);
  assert.equal(payload.discount, 100);
  assert.equal(payload.total, 11300);
  assert.equal(payload.lines.length, 4);
  assert.equal(JSON.stringify(source), before);
});

test("aggregates repeated roll deductions and partitions by each roll warehouse", () => {
  const payload = build();
  assert.deepEqual(payload.deductions, [
    { partitionId: "warehouse_1", rollId: "roll1", quantity: 3 },
    { partitionId: "warehouse_1", rollId: "roll2", quantity: 3 },
    { partitionId: "warehouse_2", rollId: "roll3", quantity: 1 }
  ]);
});

test("rejects a sale when its saved exchange rate differs from trusted workspace rate", () => {
  assert.throws(() => build(sale(), materials, 151), { code: "invoice_exchange_rate_mismatch" });
});

test("rejects external items instead of silently omitting their sale value", () => {
  const s = sale();
  s.lines[0].external = true;
  assert.throws(() => build(s), { code: "external_sale_line_unsupported" });
});

test("rejects void sales and unknown rolls", () => {
  assert.throws(() => build(sale({ void: true })), { code: "legacy_sale_unavailable" });
  assert.throws(() => build(sale(), [{ id: "fabricA", rolls: [] }]), { code: "legacy_roll_missing" });
});

test("enforces current Worker line and partition limits before sending", () => {
  const tooManyLines = sale();
  tooManyLines.lines.push({ mid: "fabricA", rid: "roll1", q: "1", p: "1500" });
  assert.throws(() => build(tooManyLines), { code: "worker_line_limit_exceeded" });
  const threeWarehouses = [
    { id: "fabricA", rolls: [{ id: "roll1", warehouse: "1" }] },
    { id: "fabricB", rolls: [{ id: "roll3", warehouse: "2" }] },
    { id: "fabricC", rolls: [{ id: "roll4", warehouse: "3" }] }
  ];
  const threeWarehouseSale = sale({ lines: [
    { mid: "fabricA", rid: "roll1", q: "1", p: "1500" },
    { mid: "fabricB", rid: "roll3", q: "1", p: "1500" },
    { mid: "fabricC", rid: "roll4", q: "1", p: "1500" }
  ], disc: "0" });
  assert.throws(() => build(threeWarehouseSale, threeWarehouses), { code: "worker_partition_limit_exceeded" });
});
