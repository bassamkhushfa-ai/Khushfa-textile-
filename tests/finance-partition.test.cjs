const assert = require("node:assert/strict");
require("../js/finance-partition.js");
const P = global.KSFinancePartition || module.exports.KSFinancePartition;
assert.ok(P, "partition API should be exported");

const sale = {
  id: "s1", no: "12", cust: "Customer", paid: "10",
  lines: [
    {mid:"m1",rid:"r1",name:"Fabric",q:"2",p:"7",c:"3.5"},
    {mid:"m2",rid:"r2",name:"External",q:"1",p:"9",c:"",external:true}
  ],
  priceEdits:[{lineIndex:0,oldPrice:"6",newPrice:"7"}]
};
const before = JSON.stringify(sale);
const split = P.splitSale(sale);
assert.equal(JSON.stringify(sale), before, "split must not mutate source");
assert.ok(split.publicInvoice.lines.every(x => !Object.hasOwn(x,"c")));
assert.equal(split.privateFinance.lines[0].c, "3.5");
assert.equal(split.publicInvoice.priceEdits.length, 1, "sale price edit history remains public");
assert.deepEqual(P.mergeSale(split.publicInvoice, split.privateFinance), sale);

const material = {
  id:"m1",name:"Fabric",buy:"4",sale:"8",
  rolls:[{id:"r1",name:"Roll 1",buy:"3.5",qty:"20"},{id:"r2",name:"Roll 2",buy:"4",qty:"15"}]
};
const matSplit = P.splitMaterial(material);
assert.equal(matSplit.publicMaterial.buy, undefined);
assert.ok(matSplit.publicMaterial.rolls.every(x => !Object.hasOwn(x,"buy")));
assert.equal(matSplit.privateFinance.rolls[0].buy, "3.5");
assert.deepEqual(P.mergeMaterial(matSplit.publicMaterial, matSplit.privateFinance), material);

const noCost = P.splitSale({id:"s2",lines:[{mid:"m",rid:"r",q:"1",p:"5"}]});
assert.equal(noCost.privateFinance.lines[0].c, "");
assert.equal(P.mergeSale(noCost.publicInvoice,noCost.privateFinance).lines[0].p,"5");
console.log("finance-partition tests: PASS");
