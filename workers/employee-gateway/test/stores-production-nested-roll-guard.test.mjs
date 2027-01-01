import test from "node:test";
import assert from "node:assert/strict";
import { readNestedRollGuard, advanceNestedRollGuard } from "../src/stores-production-nested-roll-guard.mjs";
const roll = { id:"r1",name:"لفة 1",open:10,warehouse:"1",available:7,revision:3,lastMovementId:"out-2" };
const history = [
 {id:"out-1",mid:"m1",rid:"r1",t:"out",q:1},
 {id:"out-2",mid:"m1",rid:"r1",t:"out",q:2}
];
test("validates persisted guard against ledger",()=>{
 assert.deepEqual(readNestedRollGuard({roll,rollId:"r1",ledgerAvailable:7,movements:history}),
 {available:7,revision:3,lastMovementId:"out-2",legacy:false});
});
test("bootstraps legacy roll from ledger at revision zero",()=>{
 assert.deepEqual(readNestedRollGuard({roll:{id:"r1",name:"لفة",open:10},rollId:"r1",ledgerAvailable:7,movements:history}),
 {available:7,revision:0,lastMovementId:"",legacy:true});
});
test("rejects partial tuples, mismatched ledger and stale movement pointer",()=>{
 const {revision:_omittedRevision,...partialRoll}=roll;
 assert.throws(()=>readNestedRollGuard({roll:partialRoll,rollId:"r1",ledgerAvailable:7,movements:history}),{code:"roll_guard_tuple_incomplete"});
 assert.throws(()=>readNestedRollGuard({roll,rollId:"r1",ledgerAvailable:6,movements:history}),{code:"roll_guard_ledger_mismatch"});
 assert.throws(()=>readNestedRollGuard({roll:{...roll,lastMovementId:"missing"},rollId:"r1",ledgerAvailable:7,movements:history}),{code:"roll_guard_last_movement_not_in_history"});
});
test("applies sale, purchase and signed adjustment deltas consistently",()=>{
 const guard={available:7,revision:3,lastMovementId:"out-2"};
 assert.deepEqual(advanceNestedRollGuard({guard,materialId:"m1",rollId:"r1",movement:{id:"sale-3",mid:"m1",rid:"r1",t:"out",q:2}}),{available:5,revision:4,lastMovementId:"sale-3"});
 assert.deepEqual(advanceNestedRollGuard({guard,materialId:"m1",rollId:"r1",movement:{id:"purchase-1",mid:"m1",rid:"r1",t:"in",q:4}}),{available:11,revision:4,lastMovementId:"purchase-1"});
 assert.deepEqual(advanceNestedRollGuard({guard,materialId:"m1",rollId:"r1",movement:{id:"adjust-1",mid:"m1",rid:"r1",t:"adj",q:-3}}),{available:4,revision:4,lastMovementId:"adjust-1"});
});
test("rejects overselling, malformed and duplicate movement IDs",()=>{
 const guard={available:2,revision:1,lastMovementId:""};
 assert.throws(()=>advanceNestedRollGuard({guard,materialId:"m1",rollId:"r1",movement:{id:"sale-1",mid:"m1",rid:"r1",t:"out",q:3}}),{code:"roll_guard_insufficient_stock"});
 assert.throws(()=>advanceNestedRollGuard({guard,materialId:"m1",rollId:"r1",movement:{id:"",mid:"m1",rid:"r1",t:"out",q:1}}),{code:"roll_guard_movement_invalid"});
 assert.throws(()=>advanceNestedRollGuard({guard:{...guard,lastMovementId:"sale-1"},materialId:"m1",rollId:"r1",movement:{id:"sale-1",mid:"m1",rid:"r1",t:"in",q:1}}),{code:"roll_guard_duplicate_movement"});
});
