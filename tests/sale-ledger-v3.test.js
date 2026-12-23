const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, runTransaction, serverTimestamp } = require("firebase/firestore");
const PROJECT_ID = "demo-khushfa-v3";
let env;
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: {
    rules: fs.readFileSync(path.join(__dirname, "sale-ledger-v3.rules"), "utf8")
  }});
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db,"workspaces/w1/members/emp"),{role:"employee",active:true});
    await setDoc(doc(db,"workspaces/w1/members/off"),{role:"employee",active:false});
    await setDoc(doc(db,"workspaces/w1/members/owner"),{role:"owner",active:true});
    await setDoc(doc(db,"workspaces/w1/stockPartitionsV3/p1"),{balances:{r1:10,r2:8},lastSaleId:"seed"});
    await setDoc(doc(db,"workspaces/w1/stockPartitionsV3/p2"),{balances:{r3:5},lastSaleId:"seed"});
  });
});
test.after(async()=>{ if(env) await env.cleanup(); });
function invoice(id, changes, partitions=["p1"]) {
  return {schemaVersion:3,actorUid:"emp",operationId:id,payloadHash:"hash-"+id,total:100,
    lines:[{lineId:"l1"},{lineId:"l2"},{lineId:"l3"},{lineId:"l4"}],
    stockChanges:changes,partitionIds:partitions};
}
test("four lines, two rolls, one partition commit atomically with one partition update", async()=>{
  const db=env.authenticatedContext("emp").firestore();
  const sale=doc(db,"workspaces/w1/salesV3/sale1"), part=doc(db,"workspaces/w1/stockPartitionsV3/p1");
  await assertSucceeds(runTransaction(db,async tx=>{
    const snap=await tx.get(part);
    tx.set(sale,invoice("sale1",[
      {partitionId:"p1",rollId:"r1",delta:-3},
      {partitionId:"p1",rollId:"r2",delta:-2}
    ]));
    tx.update(part,{balances:{r1:snap.data().balances.r1-3,r2:snap.data().balances.r2-2},
      lastSaleId:"sale1",updatedAt:serverTimestamp()});
  }));
  assert.deepEqual((await getDoc(part)).data().balances,{r1:7,r2:6});
});
test("two partitions can be updated atomically",async()=>{
  const db=env.authenticatedContext("emp").firestore();
  const s=doc(db,"workspaces/w1/salesV3/sale2"),p1=doc(db,"workspaces/w1/stockPartitionsV3/p1"),p2=doc(db,"workspaces/w1/stockPartitionsV3/p2");
  await assertSucceeds(runTransaction(db,async tx=>{
    const [a,b]=await Promise.all([tx.get(p1),tx.get(p2)]);
    tx.set(s,invoice("sale2",[{partitionId:"p1",rollId:"r1",delta:-1},{partitionId:"p2",rollId:"r3",delta:-2}],["p1","p2"]));
    tx.update(p1,{balances:{...a.data().balances,r1:a.data().balances.r1-1},lastSaleId:"sale2",updatedAt:serverTimestamp()});
    tx.update(p2,{balances:{...b.data().balances,r3:b.data().balances.r3-2},lastSaleId:"sale2",updatedAt:serverTimestamp()});
  }));
});
test("missing partition update and forged negative balance are denied",async()=>{
  const db=env.authenticatedContext("emp").firestore();
  await assertFails(setDoc(doc(db,"workspaces/w1/salesV3/missing"),invoice("missing",[{partitionId:"p1",rollId:"r1",delta:-1}])));
  await assertFails(updateDoc(doc(db,"workspaces/w1/stockPartitionsV3/p1"),{balances:{r1:-999,r2:6},lastSaleId:"fake",updatedAt:serverTimestamp()}));
});
test("partition cannot change a roll not declared in sale",async()=>{
  const db=env.authenticatedContext("emp").firestore();
  const s=doc(db,"workspaces/w1/salesV3/extra"),p=doc(db,"workspaces/w1/stockPartitionsV3/p1");
  await assertFails(runTransaction(db,async tx=>{
    const a=await tx.get(p);
    tx.set(s,invoice("extra",[{partitionId:"p1",rollId:"r1",delta:-1}]));
    tx.update(p,{balances:{r1:a.data().balances.r1-1,r2:a.data().balances.r2-1},lastSaleId:"extra",updatedAt:serverTimestamp()});
  }));
});
test("disabled employee and private-field injection are denied",async()=>{
  const off=env.authenticatedContext("off").firestore();
  await assertFails(setDoc(doc(off,"workspaces/w1/salesV3/offline"),invoice("offline",[])));
  const db=env.authenticatedContext("emp").firestore();
  await assertFails(setDoc(doc(db,"workspaces/w1/salesV3/private"),{...invoice("private",[]),cost:90,profit:10}));
});
test("employees cannot read canonical sale documents",async()=>{
  const db=env.authenticatedContext("emp").firestore();
  await assertFails(getDoc(doc(db,"workspaces/w1/salesV3/sale1")));
});
