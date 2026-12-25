'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {mergeEmployeeOperationalDocuments}=require('../js/employee-operational-merge');
test('merges employee sale price and inventory changes while preserving manager-only costs and payments',()=>{
 const original={
  sal:[{id:'s1',no:'1',paid:'5',lines:[{mid:'m1',rid:'r1',name:'Fabric',q:'2',p:'8',c:'3'}],priceEdits:[]}],
  stk:[{id:'m1',name:'Fabric',buy:'4',rolls:[{id:'r1',name:'Roll',open:'10',buy:'4'}]}],
  mov:[]
 };
 const docs=[
  {path:'stores/owner/sales/s1',data:{id:'s1',no:'1',ts:1,cust:'Customer'}},
  {path:'stores/owner/sales/s1/lines/line-000000',data:{mid:'m1',rid:'r1',name:'Fabric',q:'2',p:'12'}},
  {path:'stores/owner/sales/s1/priceEdits/edit-000000',data:{lineIndex:0,oldPrice:'8',newPrice:'12',at:10}},
  {path:'stores/owner/inventory/m1',data:{id:'m1',name:'Fabric',open:8}},
  {path:'stores/owner/inventory/m1/rolls/r1',data:{id:'r1',name:'Roll',open:8,warehouse:'2'}},
  {path:'stores/owner/movements/mv1',data:{id:'mv1',mid:'m1',rid:'r1',t:'out',q:2}}
 ];
 const result=mergeEmployeeOperationalDocuments(original,docs);
 assert.equal(result.sal[0].lines[0].p,'12');
 assert.equal(result.sal[0].lines[0].c,'3');
 assert.equal(result.sal[0].paid,'5');
 assert.equal(result.sal[0].priceEdits.length,1);
 assert.equal(result.stk[0].open,8);
 assert.equal(result.stk[0].buy,'4');
 assert.equal(result.stk[0].rolls[0].buy,'4');
 assert.equal(result.stk[0].rolls[0].warehouse,'2');
 assert.equal(result.mov[0].id,'mv1');
});
test('retains existing invoice lines and audit history when only an audit document is supplied',()=>{
 const original={sal:[{id:'s2',no:'2',lines:[{name:'Existing',q:1,p:5,c:2}],priceEdits:[{lineIndex:0,oldPrice:4,newPrice:5,at:1}]}],stk:[],mov:[]};
 const result=mergeEmployeeOperationalDocuments(original,[
  {path:'stores/owner/sales/s2/priceEdits/edit-000000',data:{lineIndex:0,oldPrice:4,newPrice:5,at:1}},
  {path:'stores/owner/sales/s2/priceEdits/edit-000001',data:{lineIndex:0,oldPrice:5,newPrice:6,at:2}}
 ]);
 assert.equal(result.sal[0].lines[0].name,'Existing');
 assert.equal(result.sal[0].priceEdits.length,2);
});
test('collapses exact duplicate sales rows from concurrent tab snapshots',()=>{
 const sale={id:'rollerjob-jmy3a6n6b4812',no:'7',paid:'12',lines:[{mid:'roller-a',q:'2',p:'9',c:'4'}],priceEdits:[{lineIndex:0,oldPrice:'8',newPrice:'9',at:10}]};
 const result=mergeEmployeeOperationalDocuments({sal:[{...sale,lines:sale.lines.map(x=>({...x})),priceEdits:sale.priceEdits.map(x=>({...x}))},{...sale,lines:sale.lines.map(x=>({...x})),priceEdits:sale.priceEdits.map(x=>({...x}))}],stk:[],mov:[]},[]);
 assert.equal(result.sal.length,1);
 assert.equal(result.sal[0].paid,'12');
 assert.equal(result.sal[0].lines[0].p,'9');
 assert.equal(result.sal[0].priceEdits.length,1);
});
test('refuses conflicting duplicate sales rows instead of discarding financial data',()=>{
 const first={id:'rollerjob-conflict',no:'8',paid:'10',lines:[{mid:'roller-a',q:'2',p:'9',c:'4'}]};
 const second={...first,paid:'15'};
 assert.throws(()=>mergeEmployeeOperationalDocuments({sal:[first,second],stk:[],mov:[]},[]),/MERGE_DUPLICATE_ID_CONFLICT:sales:rollerjob-conflict/);
});
test('does not mutate original manager snapshot',()=>{
 const original={sal:[],stk:[],mov:[]},before=JSON.stringify(original);
 mergeEmployeeOperationalDocuments(original,[]);
 assert.equal(JSON.stringify(original),before);
});
console.log('employee operational merge tests passed');
