const assert = require("node:assert/strict");
const finance = require("../js/finance-partition.js").KSFinancePartition;
const legacy = require("../js/legacy-sal-partition.js").KSLegacySalPartition;
assert.ok(legacy);
const rows = [
 {id:"sale-1",no:"1",cust:"A",lines:[{mid:"m",rid:"r",q:"2",p:"9",c:"4"}]},
 {id:"acct-1",type:"customerAccount",customerKey:"a",cust:"A"},
 {id:"open-1",type:"customerOpeningBalance",customerKey:"a",cust:"A",amount:"15",currency:"USD"},
 {id:"pay-1",type:"customerPayment",customerKey:"a",cust:"A",amount:"5",currency:"USD"},
 {id:"del-1",type:"customerAccountDeleted",customerKey:"old",cust:"Old"},
 {id:"roller-1",type:"rollerJob",lines:[{mid:"x",c:"3"}]},
 {id:"unknown-1",type:"future-type",value:"keep"}
];
const result = legacy.partition(rows, finance.splitSale);
assert.deepEqual(result.sales.map(x=>x.record.id),["sale-1"]);
assert.equal(result.sales[0].record.lines[0].c,undefined);
assert.equal(result.privateFinanceSales[0].record.lines[0].c,"4");
assert.deepEqual(result.customerLedger.map(x=>x.record.id),["acct-1","open-1","pay-1","del-1"]);
assert.equal(result.customerLedger[1].record.amount,"15");
assert.deepEqual(result.unclassified.map(x=>x.record.id),["roller-1","unknown-1"]);
assert.equal(result.unclassified[0].reason,"rollerJob-needs-separate-mapping");
assert.equal(result.unclassified[1].reason,"unknown-sal-record-shape");
assert.equal(rows[0].lines[0].c,"4","input must not be mutated");
assert.equal(result.sales[0].sourceIndex,0);
assert.equal(result.customerLedger[3].sourceIndex,4);
assert.throws(()=>legacy.partition(rows,null),/splitSale/);
console.log("legacy sal partition tests: PASS");
