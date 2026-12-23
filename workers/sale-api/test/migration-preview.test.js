import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacyInventoryPreview } from "../src/legacy-migration-preview.js";

test("previews roll balances from opening stock, movements and active sales",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[{id:"g1",name:"Fabric"}],
    stk:[{id:"m1",gid:"g1",name:"Fabric A",num:"A1",ws:"10",rt:"12",rolls:[
      {id:"r1",name:"Roll 1",warehouse:"1",open:"20"},
      {id:"r2",name:"Roll 2",warehouse:"2",open:"10"}
    ]}],
    mov:[{mid:"m1",rid:"r1",t:"in",q:"5"},{mid:"m1",rid:"r2",t:"out",q:"2"}],
    sal:[{id:"s1",lines:[{mid:"m1",rid:"r1",q:"3"}]},{id:"s2",void:true,lines:[{mid:"m1",rid:"r1",q:"100"}]}]
  });
  assert.equal(result.readOnly,true);
  assert.equal(result.items[0].rolls[0].quantity,22);
  assert.equal(result.items[0].rolls[1].quantity,8);
  assert.equal(result.partitions.length,2);
  assert.equal(result.counts.activeSales,1);
  assert.equal(result.counts.issues,0);
  assert.equal(result.requiresPriceCurrencyReview,true);
});

test("reports missing groups, missing roll references and negative stock without writing",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[],
    stk:[{id:"m2",gid:"missing",name:"Fabric B",rolls:[{id:"r1",warehouse:"1",open:"1"}]}],
    mov:[{mid:"m2",rid:"r1",t:"out",q:"3"}],
    sal:[{id:"s3",lines:[{mid:"missing",rid:"r9",q:"1"}]}]
  });
  const codes=result.issues.map(x=>x.code);
  assert.ok(codes.includes("group_missing"));
  assert.ok(codes.includes("negative_roll_balance"));
  assert.ok(codes.includes("sale_line_roll_missing"));
  assert.equal(result.partitions[0].balances.r1,-2);
});

test("keeps stable legacy IDs and excludes external materials from stock mapping",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[{id:"g1"}],
    stk:[
      {id:"stable-item",gid:"g1",name:"A",rolls:[{id:"stable-roll",open:"4",warehouse:"3"}]},
      {id:"external",external:true,gid:"g1",name:"Special order"}
    ],
    mov:[],sal:[]
  });
  assert.deepEqual(result.items.map(x=>x.id),["stable-item"]);
  assert.equal(result.items[0].rolls[0].id,"stable-roll");
  assert.equal(result.partitions[0].id,"warehouse_3");
});
