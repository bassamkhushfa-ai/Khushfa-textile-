// Currency audit coverage: use each invoice snapshot rate; never substitute the current rate.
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
    sal:[{id:"s1",kind:"ws",accountFxRate:"150",lines:[{mid:"m1",rid:"r1",q:"3",p:"1500"}]},{id:"s2",void:true,lines:[{mid:"m1",rid:"r1",q:"100"}]}]
  });
  assert.equal(result.readOnly,true);
  assert.equal(result.items[0].rolls[0].quantity,22);
  assert.equal(result.items[0].rolls[1].quantity,8);
  assert.equal(result.partitions.length,2);
  assert.equal(result.counts.activeSales,1);
  assert.equal(result.counts.issues,0);
  assert.equal(result.requiresPriceCurrencyReview,false);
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

test("audits invoice prices against the saved per-invoice exchange rate, not today's rate",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[{id:"g1"}],
    stk:[{id:"m1",gid:"g1",name:"Fabric",ws:"10",rt:"12",rolls:[{id:"r1",open:"50",warehouse:"1"}]}],
    mov:[],
    sal:[
      {id:"sale-150",no:1,kind:"ws",accountFxRate:"150",lines:[{mid:"m1",rid:"r1",q:"1",p:"1500"}]},
      {id:"sale-200",no:2,kind:"rt",accountFxRate:"200",lines:[{mid:"m1",rid:"r1",q:"1",p:"2400"}]},
      {id:"sale-override",no:3,kind:"ws",accountFxRate:"150",lines:[{mid:"m1",rid:"r1",q:"1",p:"1600"}]}
    ]
  });
  assert.equal(result.priceAuditCounts.checked,3);
  assert.equal(result.priceAuditCounts.matches,2);
  assert.equal(result.priceAuditCounts.review,1);
  assert.equal(result.salePriceAudit[0].expectedPriceSyp,1500);
  assert.equal(result.salePriceAudit[1].expectedPriceSyp,2400);
  assert.equal(result.salePriceAudit[2].status,"price_differs_from_catalog_snapshot");
  assert.equal(result.requiresPriceCurrencyReview,true);
});

test("flags historical sales with no saved exchange rate instead of guessing today's rate",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[{id:"g1"}],
    stk:[{id:"m1",gid:"g1",name:"Fabric",ws:"10",rt:"12",rolls:[{id:"r1",open:"10",warehouse:"1"}]}],
    mov:[],
    sal:[{id:"sale-no-fx",kind:"ws",lines:[{mid:"m1",rid:"r1",q:"1",p:"1500"}]}]
  });
  assert.equal(result.salePriceAudit[0].status,"missing_invoice_exchange_rate");
  assert.equal(result.salePriceAudit[0].expectedPriceSyp,null);
  assert.equal(result.requiresPriceCurrencyReview,true);
});

test("blocks duplicate roll IDs across materials because partition balances use roll IDs as keys",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[{id:"g1"}],
    stk:[
      {id:"m1",gid:"g1",name:"A",rolls:[{id:"same-roll",warehouse:"1",open:"5"}]},
      {id:"m2",gid:"g1",name:"B",rolls:[{id:"same-roll",warehouse:"1",open:"7"}]}
    ],
    mov:[],sal:[]
  });
  assert.ok(result.issues.some(x=>x.code==="duplicate_roll_id_across_materials"));
  assert.equal(result.partitions[0].balances["same-roll"],7);
});

test("rejects unknown movement types and unsupported warehouse numbers",()=>{
  const result=buildLegacyInventoryPreview({
    stkg:[{id:"g1"}],
    stk:[{id:"m1",gid:"g1",rolls:[{id:"r1",warehouse:"9",open:"5"}]}],
    mov:[{mid:"m1",rid:"r1",t:"correction",q:"3"}],
    sal:[]
  });
  const codes=result.issues.map(x=>x.code);
  assert.ok(codes.includes("invalid_roll_warehouse"));
  assert.ok(codes.includes("invalid_movement_type"));
  assert.equal(result.items[0].rolls[0].quantity,5);
});
