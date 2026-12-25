'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createEmployeeOperationalDelta}=require('../js/employee-operational-delta');
const store='owner-uid', prefix='stores/'+store+'/';
test('plans price-only edits and append-only price history without rewriting saved headers or movements',()=>{
 const previous=[
  {path:prefix+'sales/s1',data:{id:'s1',no:'1',ts:1,note:'old'}},
  {path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:9,at:1}},
  {path:prefix+'sales/s1/lines/line-000000',data:{name:'Fabric',q:2,p:9}},
  {path:prefix+'inventory/m1',data:{id:'m1',name:'Fabric'}}
 ];
 const next=[
  {path:prefix+'sales/s1',data:{id:'s1',no:'1',ts:1,note:'old'}},
  {path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:9,at:1}},
  {path:prefix+'sales/s1/lines/line-000000',data:{name:'Fabric',q:2,p:10}},
  {path:prefix+'sales/s1/priceEdits/e2',data:{lineIndex:0,oldPrice:9,newPrice:10,at:2}},
  {path:prefix+'inventory/m1',data:{id:'m1',name:'Fabric'}},
  {path:prefix+'movements/m1-out',data:{id:'m1-out',mid:'m1',t:'out',q:2}}
 ];
 const delta=createEmployeeOperationalDelta(previous,next,store);
 assert.equal(delta.writes.length,3);
 assert.deepEqual(delta.writes.map(x=>x.operation),['set','create','set']);
 assert.equal(delta.writes[1].path,prefix+'sales/s1/priceEdits/e2');
});
test('requires a new immutable audit entry whenever a saved sale line price changes',()=>{
 const linePath=prefix+'sales/s1/lines/line-000000';
 const oldLine={name:'Fabric',q:2,p:8};
 const newLine={name:'Fabric',q:2,p:10};
 const baseline=[{path:linePath,data:oldLine}];
 assert.throws(()=>createEmployeeOperationalDelta(baseline,[{path:linePath,data:newLine}],store),
  /EMPLOYEE_PRICE_CHANGE_REQUIRES_AUDIT_ENTRY/);
 const delta=createEmployeeOperationalDelta(baseline,[
  {path:linePath,data:newLine},
  {path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:10,at:2}}
 ],store);
 assert.deepEqual(delta.writes.map(item=>item.operation),['set','create']);
});

test('rejects fabricated price audit entries that do not match the saved line price',()=>{
 const linePath=prefix+'sales/s1/lines/line-000000';
 const baseline=[{path:linePath,data:{name:'Fabric',q:2,p:8}}];
 const next=[
  {path:linePath,data:{name:'Fabric',q:2,p:10}},
  {path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:7,newPrice:10,at:2}}
 ];
 assert.throws(()=>createEmployeeOperationalDelta(baseline,next,store),/EMPLOYEE_PRICE_EDIT_AUDIT_CHAIN_INVALID/);
});

test('accepts a complete append-only audit chain when a price is changed and reverted before sync',()=>{
 const linePath=prefix+'sales/s1/lines/line-000000';
 const baseline=[{path:linePath,data:{name:'Fabric',q:2,p:8}}];
 const next=[
  {path:linePath,data:{name:'Fabric',q:2,p:8}},
  {path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:10,at:2}},
  {path:prefix+'sales/s1/priceEdits/e2',data:{lineIndex:0,oldPrice:10,newPrice:8,at:3}}
 ];
 const delta=createEmployeeOperationalDelta(baseline,next,store);
 assert.deepEqual(delta.writes.map(item=>item.operation),['create','create']);
});

test('does not rewrite an existing price audit record',()=>{
 assert.throws(()=>createEmployeeOperationalDelta(
  [{path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:9,at:1}}],
  [{path:prefix+'sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:11,at:2}}],
  store),/EMPLOYEE_PRICE_EDIT_HISTORY_IMMUTABLE/);
});
test('requires audited void/adjustment rather than silently deleting documents',()=>{
 assert.throws(()=>createEmployeeOperationalDelta(
  [{path:prefix+'sales/s1',data:{id:'s1',no:'1',ts:1}}],
  [],store),/EMPLOYEE_DELETE_REQUIRES_AUDITED_VOID/);
});
test('rejects documents from another store and financial data',()=>{
 assert.throws(()=>createEmployeeOperationalDelta([],
  [{path:'stores/other/sales/s1',data:{id:'s1',no:'1',ts:1}}],store),/EMPLOYEE_DELTA_STORE_SCOPE_MISMATCH/);
 assert.throws(()=>createEmployeeOperationalDelta([],
  [{path:prefix+'sales/s1',data:{id:'s1',no:'1',ts:1,buy:3}}],store),/EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
});

test('rejects any update to an existing saved sale header, including void changes',()=>{
 const path=prefix+'sales/s1';
 const old={id:'s1',no:'1',ts:1,void:false};
 assert.throws(()=>createEmployeeOperationalDelta([{path,data:old}],
  [{path,data:{...old,void:true}}],store),/EMPLOYEE_SAVED_SALE_HEADER_IMMUTABLE/);
 assert.throws(()=>createEmployeeOperationalDelta([{path,data:old}],
  [{path,data:{...old,note:'edited'}}],store),/EMPLOYEE_SAVED_SALE_HEADER_IMMUTABLE/);
});
test('rejects saved sale line quantity or identity edits but permits price only',()=>{
 const path=prefix+'sales/s1/lines/line-000000';
 const old={name:'Fabric',q:2,p:8};
 assert.throws(()=>createEmployeeOperationalDelta([{path,data:old}],
  [{path,data:{...old,q:3}}],store),/EMPLOYEE_SAVED_SALE_LINE_ONLY_PRICE_EDITABLE/);
 assert.throws(()=>createEmployeeOperationalDelta([{path,data:old}],
  [{path,data:{...old,name:'Other'}}],store),/EMPLOYEE_SAVED_SALE_LINE_ONLY_PRICE_EDITABLE/);
});
test('rejects updates to existing inventory movement history',()=>{
 const path=prefix+'movements/m1-out';
 const old={id:'m1-out',mid:'m1',t:'out',q:2};
 assert.throws(()=>createEmployeeOperationalDelta([{path,data:old}],
  [{path,data:{...old,q:1}}],store),/EMPLOYEE_MOVEMENT_HISTORY_IMMUTABLE/);
});
test('allows creating a new sale header, line, and movement',()=>{
 const next=[
  {path:prefix+'sales/s2',data:{id:'s2',no:'2',ts:2}},
  {path:prefix+'sales/s2/lines/line-000000',data:{name:'Fabric',q:2,p:10}},
  {path:prefix+'movements/m2-out',data:{id:'m2-out',mid:'m2',t:'out',q:2}}
 ];
 const delta=createEmployeeOperationalDelta([],next,store);
 assert.equal(delta.writes.length,3);
 assert.ok(delta.writes.every(item=>item.operation==='set'));
});
console.log('employee operational delta tests passed');
