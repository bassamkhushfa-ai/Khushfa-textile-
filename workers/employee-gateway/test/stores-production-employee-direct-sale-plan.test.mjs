import test from "node:test";
import assert from "node:assert/strict";
import { planProductionEmployeeDirectSale } from "../src/stores-production-employee-direct-sale-plan.mjs";

const session = { uid: "employee-1", storeId: "store-1", role: "employee", emailVerified: true };
const base = {
  session, saleId: "sale-1", invoiceNo: "INV-001", date: "2027-01-01",
  timestamp: 1798800000000, currency: "USD", kind: "retail",
  customerName: "Cash customer", discount: 1,
  lines: [{ materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
    quantity: 3, salePrice: 5, num: "1", roll: "R1" }],
  balances: { "fabric-1|roll-1": {
    roll: { id: "roll-1", available: 10, revision: 4, lastMovementId: "old-move" },
    ledgerAvailable: 10, movements: [{ id: "old-move", mid: "fabric-1", rid: "roll-1" }]
  } }
};

test("plans direct employee invoice, stock-out movement and guarded balance without financial cost fields", () => {
  const plan = planProductionEmployeeDirectSale(base);
  assert.equal(plan.total, 15);
  assert.equal(plan.netTotal, 14);
  assert.deepEqual(plan.header, {
    id: "sale-1", no: "INV-001", ts: base.timestamp, d: "2027-01-01",
    cust: "Cash customer", kind: "retail", type: "retail", currency: "USD",
    disc: 1, note: "", void: false
  });
  assert.deepEqual(plan.lines[0], {
    mid: "fabric-1", rid: "roll-1", name: "بالمن/1",
    movementId: "emp_sale_sale-1_0", q: 3, p: 5, external: false, num: "1", roll: "R1"
  });
  assert.deepEqual(plan.movements[0], {
    id: "emp_sale_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 3, ts: base.timestamp, d: "2027-01-01", saleId: "sale-1"
  });
  assert.deepEqual(plan.stockGuards[0], {
    id: "roll-1", materialId: "fabric-1", rollId: "roll-1",
    available: 7, revision: 5, lastMovementId: "emp_sale_sale-1_0"
  });
  assert.equal(JSON.stringify(plan).match(/cost|profit|margin|buyPrice/gi), null);
  assert.match(plan.paths.stockGuards[0], /inventory\/fabric-1\/rolls\/roll-1/);
});

test("aggregates repeated lines on the same roll into one revision and movement", () => {
  const plan = planProductionEmployeeDirectSale({
    ...base,
    lines: [
      { materialId: "fabric-1", rollId: "roll-1", name: "A", quantity: 2, salePrice: 4 },
      { materialId: "fabric-1", rollId: "roll-1", name: "B", quantity: 1.5, salePrice: 6 }
    ]
  });
  assert.equal(plan.lineCount, 2);
  assert.equal(plan.rollCount, 1);
  assert.equal(plan.movements.length, 1);
  assert.equal(plan.movements[0].q, 3.5);
  assert.equal(plan.movements[0].saleId, "sale-1");
  assert.equal(plan.lines[0].movementId, plan.movements[0].id);
  assert.equal(plan.lines[1].movementId, plan.movements[0].id);
  assert.equal(plan.stockGuards[0].available, 6.5);
  assert.equal(plan.stockGuards[0].revision, 5);
});

test("keeps movement links isolated between different employee invoices", () => {
  const first = planProductionEmployeeDirectSale(base);
  const second = planProductionEmployeeDirectSale({
    ...base,
    saleId: "sale-2",
    invoiceNo: "INV-002"
  });

  assert.notEqual(first.movements[0].id, second.movements[0].id);
  assert.equal(first.movements[0].saleId, first.saleId);
  assert.equal(second.movements[0].saleId, second.saleId);
  assert.equal(first.lines[0].movementId, first.movements[0].id);
  assert.equal(second.lines[0].movementId, second.movements[0].id);
  assert.notEqual(first.lines[0].movementId, second.movements[0].id);
});

test("rejects unverified, inactive-role, and manager sessions", () => {
  for (const bad of [
    { ...base, session: { ...session, role: "manager" } },
    { ...base, session: { ...session, emailVerified: false } },
    { ...base, session: { ...session, uid: "" } },
    { ...base, session: null }
  ]) assert.throws(() => planProductionEmployeeDirectSale(bad));
});

test("rejects oversell, missing balances, and excessive distinct rolls", () => {
  assert.throws(() => planProductionEmployeeDirectSale({
    ...base, lines: [{ ...base.lines[0], quantity: 11 }]
  }), { code: "insufficient_roll_stock" });
  assert.throws(() => planProductionEmployeeDirectSale({ ...base, balances: {} }),
    { code: "employee_sale_roll_balance_missing" });
  const lines = [1,2,3,4,5].map(n => ({
    materialId: "fabric-1", rollId: "roll-" + n, name: "M",
    quantity: 1, salePrice: 2
  }));
  const balances = Object.fromEntries(lines.map(line => [
    line.materialId + "|" + line.rollId, {
      roll: { id: line.rollId }, ledgerAvailable: 10, movements: []
    }
  ]));
  assert.throws(() => planProductionEmployeeDirectSale({ ...base, lines, balances }),
    { code: "employee_sale_exceeds_atomic_roll_limit" });
});


test("validates the complete nested-roll guard against the movement ledger before planning", () => {
  const mismatch = {
    ...base,
    balances: { "fabric-1|roll-1": {
      roll: { id: "roll-1", available: 9, revision: 4, lastMovementId: "old-move" },
      ledgerAvailable: 10, movements: [{ id: "old-move", mid: "fabric-1", rid: "roll-1" }]
    } }
  };
  assert.throws(() => planProductionEmployeeDirectSale(mismatch), { code: "roll_guard_ledger_mismatch" });

  const incomplete = {
    ...base,
    balances: { "fabric-1|roll-1": {
      roll: { id: "roll-1", available: 10, revision: 4 },
      ledgerAvailable: 10, movements: []
    } }
  };
  assert.throws(() => planProductionEmployeeDirectSale(incomplete), { code: "roll_guard_tuple_incomplete" });

  const danglingPointer = {
    ...base,
    balances: { "fabric-1|roll-1": {
      roll: { id: "roll-1", available: 10, revision: 4, lastMovementId: "missing" },
      ledgerAvailable: 10, movements: []
    } }
  };
  assert.throws(() => planProductionEmployeeDirectSale(danglingPointer), { code: "roll_guard_last_movement_not_in_history" });
});

test("bootstraps a legacy roll guard from its ledger snapshot without inventing prior revisions", () => {
  const legacy = {
    ...base,
    balances: { "fabric-1|roll-1": {
      roll: { id: "roll-1" }, ledgerAvailable: 10, movements: []
    } }
  };
  const plan = planProductionEmployeeDirectSale(legacy);
  assert.equal(plan.deductions[0].beforeRevision, 0);
  assert.equal(plan.deductions[0].afterRevision, 1);
  assert.equal(plan.stockGuards[0].available, 7);
});

test("rejects invalid header, external order lines, and non-positive discount outcome", () => {
  assert.throws(() => planProductionEmployeeDirectSale({
    ...base, lines: [{ ...base.lines[0], external: true }]
  }), { code: "invalid_employee_sale_line" });
  assert.throws(() => planProductionEmployeeDirectSale({ ...base, discount: 15 }),
    { code: "employee_sale_discount_must_be_less_than_total" });
  assert.throws(() => planProductionEmployeeDirectSale({ ...base, currency: "EUR" }),
    { code: "invalid_employee_sale_header" });
});
