import test from "node:test";
import assert from "node:assert/strict";
import {planProductionSaleVoid,planProductionSaleRestore} from "../src/stores-production-sale-state-plan.mjs";
const sale={id:"sale_12345678",void:false};
const finance={saleId:sale.id,rollCostBreakdown:{
 "m1|r1":{materialId:"m1",rollId:"r1",quantity:2,deductedCostValue:4},
 "m2|r2":{materialId:"m2",rollId:"r2",quantity:1.5,deductedCostValue:7.5}
}};
const balances={"m1|r1":{available:8,revision:4},"m2|r2":{available:3.5,revision:9}};
const costs={
 "m1|r1":{materialId:"m1",rollId:"r1",quantity:8,remainingCostValue:16,revision:3},
 "m2|r2":{materialId:"m2",rollId:"r2",quantity:3.5,remainingCostValue:17.5,revision:5}
};
const base={sale,finance,balances,costs,actorUid:"manager1",timestamp:456,date:"2026-12-31",operationId:"op-001"};
test("void restores exact sold quantity and historical cost as nested-contract movements",()=>{
 const p=planProductionSaleVoid(base);
 assert.deepEqual(p.stockUpdates.map(x=>[x.key,x.nextAvailable,x.remainingCostValue,x.nextRevision]),[["m1|r1",10,20,5],["m2|r2",5,25,10]]);
 assert.deepEqual(p.movements.map(x=>[x.id,x.t,x.q]),[["void_sale_12345678_op-001_0","in",2],["void_sale_12345678_op-001_1","in",1.5]]);
 assert.deepEqual(p.saleHeaderPatch,{void:true,stateOperationId:"op-001"});
});
test("void restores historical cost after a later weighted-average purchase",()=>{
 const p=planProductionSaleVoid({...base,balances:{"m1|r1":{available:12,revision:7},"m2|r2":balances["m2|r2"]},
 costs:{"m1|r1":{materialId:"m1",rollId:"r1",quantity:12,remainingCostValue:30,revision:6},"m2|r2":costs["m2|r2"]}});
 assert.equal(p.stockUpdates[0].nextAvailable,14);
 assert.equal(p.stockUpdates[0].remainingCostValue,34);
 assert.equal(p.stockUpdates[0].averageUnitCost,2.4286);
});
test("restore deducts original quantity and historical cost",()=>{
 const p=planProductionSaleRestore({...base,sale:{...sale,void:true}});
 assert.deepEqual(p.stockUpdates.map(x=>[x.key,x.nextAvailable,x.remainingCostValue]),[["m1|r1",6,12],["m2|r2",2,10]]);
 assert.deepEqual(p.movements.map(x=>[x.t,x.q]),[["out",2],["out",1.5]]);
 assert.deepEqual(p.saleHeaderPatch,{void:false,stateOperationId:"op-001"});
});
test("rejects repeated void, restore of posted invoice, insufficient stock and cost",()=>{
 assert.throws(()=>planProductionSaleVoid({...base,sale:{...sale,void:true}}),{code:"store_sale_already_void"});
 assert.throws(()=>planProductionSaleRestore(base),{code:"store_sale_not_void"});
 assert.throws(()=>planProductionSaleRestore({...base,sale:{...sale,void:true},balances:{"m1|r1":{available:1,revision:4},"m2|r2":balances["m2|r2"]},costs:{"m1|r1":{...costs["m1|r1"],quantity:1,remainingCostValue:2},"m2|r2":costs["m2|r2"]}}),{code:"store_sale_restore_insufficient_stock_or_cost"});
 assert.throws(()=>planProductionSaleRestore({...base,sale:{...sale,void:true},costs:{"m1|r1":{...costs["m1|r1"],remainingCostValue:1},"m2|r2":costs["m2|r2"]}}),{code:"store_sale_restore_insufficient_stock_or_cost"});
});
test("rejects malformed or mismatched private cost state",()=>{
 assert.throws(()=>planProductionSaleVoid({...base,finance:{saleId:sale.id}}),{code:"store_sale_cost_breakdown_missing"});
 assert.throws(()=>planProductionSaleVoid({...base,costs:{"m1|r1":{...costs["m1|r1"],quantity:7},"m2|r2":costs["m2|r2"]}}),{code:"store_sale_roll_state_mismatch"});
});

test("requires a unique operation identifier so repeated void/restore cycles never collide",()=>{
 const first=planProductionSaleVoid({...base,operationId:"void-cycle-a"});
 const second=planProductionSaleVoid({...base,operationId:"void-cycle-b"});
 assert.notEqual(first.movements[0].id,second.movements[0].id);
 assert.throws(()=>planProductionSaleVoid({...base,operationId:"bad/id"}),{code:"invalid_store_sale_state_operation"});
});
