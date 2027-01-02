import test from "node:test";
import assert from "node:assert/strict";
import { calculateProductionRollAvailable } from "../src/stores-production-roll-available.mjs";
test("reconciles opening quantity, inbound, outbound and signed adjustments", () => {
  const result = calculateProductionRollAvailable({ materialId: "m1", rollId: "r1", openingQuantity: "26.7",
    movements: [{mid:"m1",rid:"r1",t:"in",q:"10"},{mid:"m1",rid:"r1",t:"out",q:"4.5"},{mid:"m1",rid:"r1",t:"adj",q:"-2"}] });
  assert.deepEqual(result, { materialId: "m1", rollId: "r1", available: 30.2 });
});
test("subtracts matching invoice lines and ignores void, external and other-roll lines", () => {
  const result = calculateProductionRollAvailable({ materialId:"m1",rollId:"r1",openingQuantity:50,sales:[
    {saleId:"s1",lines:[{mid:"m1",rid:"r1",q:"12"},{mid:"m1",rid:"r2",q:"8"},{mid:"m1",rid:"r1",q:"100",external:true}]},
    {saleId:"s2",void:true,lines:[{mid:"m1",rid:"r1",q:"9"}]},
    {saleId:"s3",status:"void",lines:[{mid:"m1",rid:"r1",q:"7"}]}] });
  assert.equal(result.available, 38);
});
test("supports excluding the invoice currently being recalculated", () => {
  const result = calculateProductionRollAvailable({materialId:"m1",rollId:"r1",openingQuantity:20,excludeSaleId:"s1",sales:[
    {saleId:"s1",lines:[{mid:"m1",rid:"r1",q:5}]},{saleId:"s2",lines:[{mid:"m1",rid:"r1",q:4}]}]});
  assert.equal(result.available, 16);
});
test("ignores unrelated movements and fails closed on malformed or overdrawn history", () => {
  assert.equal(calculateProductionRollAvailable({materialId:"m1",rollId:"r1",openingQuantity:10,movements:[{mid:"m2",rid:"r1",t:"out",q:500}]}).available,10);
  assert.throws(()=>calculateProductionRollAvailable({materialId:"m1",rollId:"r1",openingQuantity:2,sales:[{lines:[{mid:"m1",rid:"r1",q:3}]}]}),{code:"stock_history_overdrawn"});
  assert.throws(()=>calculateProductionRollAvailable({materialId:"m1",rollId:"r1",openingQuantity:2,movements:[{mid:"m1",rid:"r1",t:"mystery",q:1}]}),{code:"invalid_stock_movement_type"});
  assert.throws(()=>calculateProductionRollAvailable({materialId:"m1",rollId:"r1",openingQuantity:2,sales:[{lines:[{mid:"m1",rid:"r1",q:"bad"}]}]}),{code:"invalid_sale_line_quantity"});
});
