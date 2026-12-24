const assert = require("node:assert/strict");
const P = require("../js/finance-partition.js").KSFinancePartition;
assert.ok(P, "partition API should be exported");

const sale = {
  id: "s1", no: "12", cust: "Customer", paid: "10",
  lines: [
    {mid:"m1",rid:"r1",name:"Fabric",q:"2",p:"7",c:"3.5"},
    {mid:"m2",rid:"r2",name:"External",q:"1",p:"9",external:true}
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

/* Legacy-shaped and adversarial financial-field checks. */
const legacySale = {
  id: "legacy-9", no: "104", d: "2026-12-20", cust: "عميل",
  total: "250", paid: "100", disc: "0", void: false,
  lines: [
    {mid:"m9",rid:"r2",name:"بالمن",num:"1",roll:"رول 2",q:"10",p:"25",c:"12.5",buy:"12.5",unitCost:"12.5"},
    {mid:"external-1",rid:"",name:"طلب خارجي",q:"1",p:"50",c:"0",external:true}
  ],
  priceEdits:[{lineIndex:0,oldPrice:"20",newPrice:"25",at:123}],
  cost:"125", profit:"125", purchaseTotal:"125", grossProfit:"125"
};
const legacySplit = P.splitSale(legacySale);
assert.deepEqual(legacySale.lines[0].c, "12.5", "legacy source remains unchanged");
assert.equal(legacySplit.publicInvoice.cost, undefined);
assert.equal(legacySplit.publicInvoice.profit, undefined);
assert.equal(legacySplit.publicInvoice.purchaseTotal, undefined);
assert.equal(legacySplit.publicInvoice.lines[0].c, undefined);
assert.equal(legacySplit.publicInvoice.lines[0].buy, undefined);
assert.equal(legacySplit.publicInvoice.lines[0].unitCost, undefined);
assert.equal(legacySplit.privateFinance.lines[0].c, "12.5");
assert.equal(legacySplit.privateFinance.lines[1].c, "0");
assert.deepEqual(legacySplit.publicInvoice.priceEdits, legacySale.priceEdits);
assert.equal(P.mergeSale(legacySplit.publicInvoice, legacySplit.privateFinance).lines[0].c, "12.5");

const legacyMaterial = {
  id:"legacy-m", name:"بالمن", buy:"11", cost:"11", profit:"4",
  rolls:[
    {id:"roll-a",name:"رول 1",qty:"15",buy:"11",purchasePrice:"11"},
    {id:"roll-b",name:"رول 2",qty:"10",buy:"12"}
  ]
};
const legacyMatSplit = P.splitMaterial(legacyMaterial);
assert.equal(legacyMatSplit.publicMaterial.buy, undefined);
assert.equal(legacyMatSplit.publicMaterial.cost, undefined);
assert.equal(legacyMatSplit.publicMaterial.profit, undefined);
assert.equal(legacyMatSplit.publicMaterial.rolls[0].buy, undefined);
assert.equal(legacyMatSplit.publicMaterial.rolls[0].purchasePrice, undefined);
assert.equal(legacyMatSplit.privateFinance.buy, "11");
assert.equal(legacyMatSplit.privateFinance.rolls[1].buy, "12");
assert.deepEqual(P.mergeMaterial(legacyMatSplit.publicMaterial, legacyMatSplit.privateFinance), legacyMaterial);

const noLines = P.splitSale({id:"empty",lines:null});
assert.deepEqual(noLines.publicInvoice.lines, []);
assert.deepEqual(noLines.privateFinance.lines, []);
console.log("finance partition legacy security tests: PASS");
