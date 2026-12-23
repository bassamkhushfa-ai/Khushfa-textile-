"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const projections=require("../js/employee-projections.js");

test("employee projection exposes only allowlisted item and current roll fields",()=>{
  const material={
    id:"m1",gid:"g1",name:"Curtain fabric",num:"A-10",
    buy:"12.5",ws:"20",rt:"25",open:"100",
    rolls:[{id:"r1",name:"Roll 1",warehouse:"2",open:"100",buy:"9.5"}]
  };
  const result=projections.build([material],{"m1|r1":37.25},"employee-uid","server-time");
  assert.deepEqual(result.items[0],{
    id:"m1",
    data:{name:"Curtain fabric",groupId:"g1",sku:"A-10",wholesalePrice:"20",retailPrice:"25",updatedAt:"server-time"}
  });
  assert.deepEqual(result.rolls[0],{
    itemId:"m1",id:"r1",
    data:{name:"Roll 1",warehouse:"2",quantity:37.25,updatedAt:"server-time",updatedBy:"employee-uid"}
  });
  const serialized=JSON.stringify(result);
  for(const secret of ["buy","ws","rt","open","cost","profit","purchasePrice","buyPrice"])assert.equal(serialized.includes('"'+secret+'"'),false);
});

test("external materials are excluded from employee inventory projections",()=>{
  const result=projections.build([
    {id:"external1",gid:"g1",name:"External order",external:true,rolls:[]},
    {id:"normal1",gid:"g1",name:"Normal",rolls:[]}
  ],{},"employee-uid",null);
  assert.deepEqual(result.items.map(x=>x.id),["normal1"]);
  assert.deepEqual(result.rolls,[]);
});

test("missing and negative roll balances are normalized safely",()=>{
  const material={id:"m2",gid:"g2",name:"Fabric",rolls:[
    {id:"r1",name:"One",warehouse:"1"},
    {id:"r2",name:"Two",warehouse:"3"}
  ]};
  const result=projections.build([material],{"m2|r1":-4},"u",null);
  assert.equal(result.rolls[0].data.quantity,0);
  assert.equal(result.rolls[1].data.quantity,0);
});
