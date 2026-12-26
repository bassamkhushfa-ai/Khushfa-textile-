'use strict';
const assert=require('node:assert/strict');
const {normalizeOrderGroups}=require('../js/stock-group-normalizer');

const state={
  groups:[
    {id:'order-a',name:'Order'},
    {id:'fabric-1',name:'بالمن'},
    {id:'order-b',name:' order '},
    {id:'order-c',name:'ORDER'}
  ],
  materials:[
    {id:'external-1',gid:'order-a',name:'A',external:true},
    {id:'external-2',gid:'order-b',name:'B',external:true},
    {id:'normal-1',gid:'fabric-1',name:'Fabric'}
  ],
  purchases:[
    {id:'purchase-1',lines:[{gid:'order-c',name:'C'},{gid:'fabric-1',name:'Fabric'}]}
  ],
  sales:[
    {id:'sale-1',lines:[{gid:'order-b',mid:'external-2'},{mid:'normal-1'}]}
  ]
};
const result=normalizeOrderGroups(state);
assert.equal(result.canonicalId,'order-a');
assert.deepEqual(result.removedGroupIds,['order-b','order-c']);
assert.equal(result.changed,true);
assert.deepEqual(state.groups.map(x=>x.id),['order-a','fabric-1']);
assert.equal(state.materials[0].gid,'order-a');
assert.equal(state.materials[1].gid,'order-a');
assert.equal(state.materials[2].gid,'fabric-1');
assert.equal(state.purchases[0].lines[0].gid,'order-a');
assert.equal(state.purchases[0].lines[1].gid,'fabric-1');
assert.equal(state.sales[0].lines[0].gid,'order-a');
assert.equal(state.sales[0].lines[1].gid,undefined);

const clean={
  groups:[{id:'one',name:'Order'},{id:'fabric',name:'Velvet'}],
  materials:[{id:'m',gid:'one'}],purchases:[],sales:[]
};
const noChange=normalizeOrderGroups(clean);
assert.equal(noChange.changed,false);
assert.equal(clean.groups.length,2);

const missing={
  groups:[{id:'fabric',name:'Velvet'}],materials:[],purchases:[],sales:[]
};
assert.equal(normalizeOrderGroups(missing).canonicalId,null);
assert.equal(missing.groups.length,1);

assert.throws(()=>normalizeOrderGroups({groups:[],materials:[],purchases:null,sales:[]}),/STOCK_GROUP_NORMALIZER_COLLECTIONS_REQUIRED/);
console.log('stock group normalizer tests passed');
