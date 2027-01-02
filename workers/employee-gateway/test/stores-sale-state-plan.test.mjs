import test from "node:test";
import assert from "node:assert/strict";
import { planStoresSaleVoid, planStoresSaleRestore } from "../src/stores-sale-state-plan.mjs";

const sale = { saleId: "sale_12345678", status: "posted" };
const finance = {
  saleId: sale.saleId,
  rollCostBreakdown: {
    "m1|r1": { materialId: "m1", rollId: "r1", quantity: 2, deductedCostValue: 4, unitCostAtDeduction: 2 },
    "m2|r2": { materialId: "m2", rollId: "r2", quantity: 1.5, deductedCostValue: 7.5, unitCostAtDeduction: 5 }
  }
};
const balances = {
  "m1|r1": { available: 8, revision: 4 },
  "m2|r2": { available: 3.5, revision: 9 }
};
const costs = {
  "m1|r1": { materialId: "m1", rollId: "r1", quantity: 8, remainingCostValue: 16, averageUnitCost: 2, revision: 3 },
  "m2|r2": { materialId: "m2", rollId: "r2", quantity: 3.5, remainingCostValue: 17.5, averageUnitCost: 5, revision: 5 }
};
const base = {
  sale, finance, balances, costs, actorUid: "manager1",
  createdAt: 456, operationId: "void_sale_12345678"
};

test("void plan restores exact sold quantity and historical deducted cost per roll", () => {
  const plan = planStoresSaleVoid(base);
  assert.deepEqual(plan.stockUpdates.map(x => [x.key, x.previousAvailable, x.nextAvailable, x.nextRevision]), [
    ["m1|r1", 8, 10, 5], ["m2|r2", 3.5, 5, 10]
  ]);
  assert.deepEqual(plan.costUpdates.map(x => [x.key, x.quantity, x.remainingCostValue, x.averageUnitCost]), [
    ["m1|r1", 10, 20, 2], ["m2|r2", 5, 25, 5]
  ]);
  assert.equal(plan.saleStateDocument.status, "void");
  assert.equal(plan.reversalEntries.reduce((sum, x) => sum + x.restoredCostValue, 0), 11.5);
});

test("void plan restores historical cost after later weighted-average purchases", () => {
  const plan = planStoresSaleVoid({
    ...base,
    balances: { "m1|r1": { available: 12, revision: 7 }, "m2|r2": balances["m2|r2"] },
    costs: {
      "m1|r1": { materialId: "m1", rollId: "r1", quantity: 12, remainingCostValue: 30, averageUnitCost: 2.5, revision: 6 },
      "m2|r2": costs["m2|r2"]
    }
  });
  assert.equal(plan.costUpdates[0].quantity, 14);
  assert.equal(plan.costUpdates[0].remainingCostValue, 34);
  assert.equal(plan.costUpdates[0].averageUnitCost, 2.4286);
});

test("rejects repeated void, non-posted invoices, missing historical cost and mismatched roll state", () => {
  assert.throws(() => planStoresSaleVoid({ ...base, currentState: { status: "void" } }), { code: "store_sale_already_void" });
  assert.throws(() => planStoresSaleVoid({ ...base, sale: { ...sale, status: "draft" } }), { code: "store_sale_not_posted" });
  assert.throws(() => planStoresSaleVoid({ ...base, finance: { saleId: sale.saleId } }), { code: "store_sale_cost_breakdown_missing" });
  assert.throws(() => planStoresSaleVoid({
    ...base, balances: { ...balances, "m1|r1": { available: 9, revision: 4 } }
  }), { code: "store_sale_void_roll_state_mismatch" });
  assert.throws(() => planStoresSaleVoid({
    ...base, costs: { ...costs, "m1|r1": { ...costs["m1|r1"], quantity: 7 } }
  }), { code: "store_sale_void_roll_state_mismatch" });
});

test("restore plan deducts the original quantity and historical cost",()=>{
 const plan=planStoresSaleRestore({...base,sale:{...sale,status:"void"},operationId:"restore_sale_12345678"});
 assert.deepEqual(plan.stockUpdates.map(x=>[x.key,x.previousAvailable,x.nextAvailable]),[["m1|r1",8,6],["m2|r2",3.5,2]]);
 assert.deepEqual(plan.costUpdates.map(x=>[x.key,x.quantity,x.remainingCostValue,x.averageUnitCost]),[["m1|r1",6,12,2],["m2|r2",2,10,5]]);
 assert.equal(plan.saleStateDocument.status,"posted");
});
test("restore plan subtracts exact historical cost after later weighted-average purchases",()=>{
 const plan=planStoresSaleRestore({...base,sale:{...sale,status:"void"},operationId:"restore_sale_12345678",
 balances:{"m1|r1":{available:12,revision:7},"m2|r2":balances["m2|r2"]},
 costs:{"m1|r1":{materialId:"m1",rollId:"r1",quantity:12,remainingCostValue:30,averageUnitCost:2.5,revision:6},"m2|r2":costs["m2|r2"]}});
 assert.equal(plan.stockUpdates[0].nextAvailable,10);
 assert.equal(plan.costUpdates[0].remainingCostValue,26);
 assert.equal(plan.costUpdates[0].averageUnitCost,2.6);
});
test("restore plan rejects non-void, repeated restore, insufficient stock and cost mismatch",()=>{
 assert.throws(()=>planStoresSaleRestore({...base,sale:{...sale,status:"posted"},operationId:"restore_sale_12345678"}),{code:"store_sale_not_void"});
 assert.throws(()=>planStoresSaleRestore({...base,sale:{...sale,status:"void",restoreOperationId:"done"},operationId:"restore_sale_12345678"}),{code:"store_sale_already_restored"});
 assert.throws(()=>planStoresSaleRestore({...base,sale:{...sale,status:"void"},operationId:"restore_sale_12345678",balances:{...balances,"m1|r1":{available:1,revision:4}}}),{code:"store_sale_restore_roll_state_mismatch"});
 assert.throws(()=>planStoresSaleRestore({...base,sale:{...sale,status:"void"},operationId:"restore_sale_12345678",costs:{...costs,"m1|r1":{...costs["m1|r1"],remainingCostValue:1}}}),{code:"store_sale_restore_roll_state_mismatch"});
});
