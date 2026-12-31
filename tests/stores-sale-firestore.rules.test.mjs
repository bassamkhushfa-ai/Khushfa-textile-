import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { createStoresSaleService } from "../workers/employee-gateway/src/stores-sale-firestore.mjs";

const PROJECT_ID = "demo-khushfa-stores-sale";
const STORE = "store-native-sale-rules";
let env;

test.beforeEach(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(new URL("../security/firestore.stores-measurements.rules", import.meta.url), "utf8")
    }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(db, "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
    await setDoc(doc(db, "stores", STORE, "materials", "fabric-a"), {
      materialId: "fabric-a", active: true
    });
    await setDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1"), {
      materialId: "fabric-a", rollId: "roll-1", available: 12, revision: 3,
      warehouse: "1", updatedAt: new Date(), updatedBy: "manager-1",
      lastMovementId: "opening"
    });
    await setDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"), {
      materialId: "fabric-a", rollId: "roll-1", quantity: 12,
      remainingCostValue: 24, averageUnitCost: 2, revision: 3,
      updatedAt: new Date(), updatedBy: "manager-1"
    });
  });
});

test.afterEach(async () => {
  if (env) { await env.cleanup(); env = null; }
});

test("manager posts invoice, stock movement and private cost in one secured transaction", async () => {
  const db = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  const api = await import("firebase/firestore");
  const service = createStoresSaleService(api, db, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });

  const result = await service.postSale({
    saleId: "sale-rules-1", kind: "retail",
    lines: [{ materialId: "fabric-a", rollId: "roll-1", quantity: 5, salePrice: 4 }]
  });
  assert.equal(result.status, "posted");
  assert.equal(result.total, 20);

  const sale = await getDoc(doc(db, "stores", STORE, "sales", "sale-rules-1"));
  const balance = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1"));
  const cost = await getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"));
  const finance = await getDoc(doc(db, "stores", STORE, "privateFinanceSales", "sale-rules-1"));
  assert.equal(sale.data().status, "posted");
  assert.equal(sale.data().linesByMovementId["sale_sale-rules-1_0"].quantity, 5);
  assert.equal(balance.data().available, 7);
  assert.equal(cost.data().quantity, 7);
  assert.equal(finance.data().grossProfit, 10);
});

test("manager voids a sale with linked reversal movement; employee cannot void", async () => {
  const db = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  const api = await import("firebase/firestore");
  const service = createStoresSaleService(api, db, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });
  await service.postSale({ saleId: "sale-void-rules", kind: "retail",
    lines: [{ materialId: "fabric-a", rollId: "roll-1", quantity: 5, salePrice: 4 }] });
  const result = await service.voidSale({ saleId: "sale-void-rules" });
  assert.equal(result.status, "void");
  const sale = await getDoc(doc(db, "stores", STORE, "sales", "sale-void-rules"));
  const balance = await getDoc(doc(db, "stores", STORE, "rollBalances", "fabric-a|roll-1"));
  const cost = await getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1"));
  const reversal = await getDoc(doc(db, "stores", STORE, "stockMovements", "void_sale-void-rules_0"));
  assert.equal(sale.data().status, "void");
  assert.equal(balance.data().available, 12);
  assert.equal(cost.data().remainingCostValue, 24);
  assert.equal(reversal.data().reason, "sale-void-in");
  const employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "sales", "sale-void-rules"), {
    status: "void", voidedBy: "employee-1"
  }));
});

test("employee cannot read manager-private sales cost or post a canonical invoice", async () => {
  const db = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  await assertFails(getDoc(doc(db, "stores", STORE, "privateFinanceInventory", "fabric-a|roll-1")));
  await assertFails(getDoc(doc(db, "stores", STORE, "privateFinanceSales", "sale-rules-1")));
  await assertFails(setDoc(doc(db, "stores", STORE, "sales", "employee-sale"), {
    saleId: "employee-sale", kind: "retail", actorUid: "employee-1",
    createdAt: new Date(), updatedAt: new Date(), customerName: "",
    status: "posted", total: 1, lines: [], movementIds: [],
    linesByMovementId: {}
  }));
});

test("manager restores a voided invoice with a linked outbound movement",async()=>{
 const db=env.authenticatedContext("manager-1",{email:"manager@example.test",email_verified:true}).firestore();
 const api=await import("firebase/firestore");
 const service=createStoresSaleService(api,db,{uid:"manager-1",storeId:STORE,role:"manager",email:"manager@example.test",emailVerified:true});
 await service.postSale({saleId:"sale-restore-rules",kind:"retail",lines:[{materialId:"fabric-a",rollId:"roll-1",quantity:5,salePrice:4}]});
 await service.voidSale({saleId:"sale-restore-rules"});
 const result=await service.restoreSale({saleId:"sale-restore-rules"});
 assert.equal(result.status,"posted");
 const sale=await getDoc(doc(db,"stores",STORE,"sales","sale-restore-rules"));
 const balance=await getDoc(doc(db,"stores",STORE,"rollBalances","fabric-a|roll-1"));
 const cost=await getDoc(doc(db,"stores",STORE,"privateFinanceInventory","fabric-a|roll-1"));
 const movement=await getDoc(doc(db,"stores",STORE,"stockMovements","restore_sale-restore-rules_0"));
 assert.equal(sale.data().status,"posted"); assert.equal(balance.data().available,7);
 assert.equal(cost.data().remainingCostValue,14); assert.equal(movement.data().reason,"sale-restore-out");
 const employeeDb=env.authenticatedContext("employee-1",{email:"employee@example.test",email_verified:true}).firestore();
 await assertFails(updateDoc(doc(employeeDb,"stores",STORE,"sales","sale-restore-rules"),{status:"void"}));
});

test("employee can read customer credit accounts but cannot create or change them", async () => {
  const managerDb = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  const employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  const accountRef = doc(managerDb, "stores", STORE, "customerAccounts", "customer-01");
  await assertSucceeds(setDoc(accountRef, {
    accountId: "customer-01", name: "عميل الحساب", phone: "",
    currency: "USD", openingBalance: 40, balance: 40, revision: 1,
    status: "active", createdAt: new Date(), updatedAt: new Date(),
    createdBy: "manager-1"
  }));
  const rows = await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "customerAccounts")));
  assert.equal(rows.size, 1);
  assert.equal(rows.docs[0].data().balance, 40);
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "employee-created"), {
    accountId: "employee-created", name: "محاولة", phone: "",
    currency: "USD", openingBalance: 0, balance: 0, revision: 1,
    status: "active", createdAt: new Date(), updatedAt: new Date(),
    createdBy: "employee-1"
  }));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "customer-01"), {
    balance: 5
  }));
});


test("manager posts wholesale invoice with customer-account balance and immutable ledger entry atomically", async () => {
  const db = env.authenticatedContext("manager-1", { email:"manager@example.test", email_verified:true }).firestore();
  const api = await import("firebase/firestore");
  await setDoc(doc(db,"stores",STORE,"customerAccounts","customer-credit-01"), {
    accountId:"customer-credit-01", name:"عميل الجملة", phone:"", currency:"USD",
    openingBalance:40, balance:40, revision:1, status:"active",
    createdAt:new Date(), updatedAt:new Date(), createdBy:"manager-1"
  });
  const service = createStoresSaleService(api,db,{
    uid:"manager-1",storeId:STORE,role:"manager",email:"manager@example.test",emailVerified:true
  });
  const result = await service.postSale({
    saleId:"sale-credit-rules-01",kind:"wholesale",customerAccountId:"customer-credit-01",
    paidAmount:5,discountAmount:2,
    lines:[{materialId:"fabric-a",rollId:"roll-1",quantity:5,salePrice:4}]
  });
  assert.equal(result.outstandingAmount,13);
  assert.equal(result.accountBalance,53);
  const sale=await getDoc(doc(db,"stores",STORE,"sales","sale-credit-rules-01"));
  const account=await getDoc(doc(db,"stores",STORE,"customerAccounts","customer-credit-01"));
  const entry=await getDoc(doc(db,"stores",STORE,"customerAccountEntries","invoice_sale-credit-rules-01"));
  assert.equal(sale.data().customerAccountId,"customer-credit-01");
  assert.equal(sale.data().outstandingAmount,13);
  assert.equal(account.data().balance,53);
  assert.equal(entry.data().previousBalance,40);
  assert.equal(entry.data().balance,53);
  const employeeDb=env.authenticatedContext("employee-1",{email:"employee@example.test",email_verified:true}).firestore();
  const rows=await assertSucceeds(getDocs(collection(employeeDb,"stores",STORE,"customerAccountEntries")));
  assert.equal(rows.size,1);
  assert.equal(rows.docs[0].data().amount,13);
});


test("void and restore update linked customer account with reversal and reapplication ledger records", async () => {
  const db=env.authenticatedContext("manager-1",{email:"manager@example.test",email_verified:true}).firestore();
  const api=await import("firebase/firestore");
  await setDoc(doc(db,"stores",STORE,"customerAccounts","customer-void-rules"),{
    accountId:"customer-void-rules",name:"عميل",phone:"",currency:"USD",
    openingBalance:10,balance:10,revision:1,status:"active",
    createdAt:new Date(),updatedAt:new Date(),createdBy:"manager-1"
  });
  const service=createStoresSaleService(api,db,{
    uid:"manager-1",storeId:STORE,role:"manager",email:"manager@example.test",emailVerified:true
  });
  await service.postSale({saleId:"sale-credit-void-rules",kind:"wholesale",
    customerAccountId:"customer-void-rules",paidAmount:5,discountAmount:2,
    lines:[{materialId:"fabric-a",rollId:"roll-1",quantity:5,salePrice:4}]});
  const voided=await service.voidSale({saleId:"sale-credit-void-rules"});
  assert.equal(voided.accountBalance,10);
  const voidEntry=await getDoc(doc(db,"stores",STORE,"customerAccountEntries","void_sale-credit-void-rules"));
  assert.equal(voidEntry.data().amount,-13);
  const restored=await service.restoreSale({saleId:"sale-credit-void-rules"});
  assert.equal(restored.accountBalance,23);
  const restoreEntry=await getDoc(doc(db,"stores",STORE,"customerAccountEntries","restore_sale-credit-void-rules"));
  assert.equal(restoreEntry.data().amount,13);
});


test("manager may edit customer contact details but cannot rewrite financial history", async () => {
  const managerDb = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  const employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
  const accountRef = doc(managerDb, "stores", STORE, "customerAccounts", "profile-01");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "customerAccounts", "profile-01"), {
      accountId: "profile-01", name: "اسم قديم", phone: "1",
      currency: "USD", openingBalance: 50, balance: 15, revision: 3,
      status: "active", createdAt: new Date(), updatedAt: new Date(),
      createdBy: "manager-1"
    });
  });
  await assertSucceeds(updateDoc(accountRef, {
    name: "اسم جديد", phone: "00963", updatedAt: new Date(), updatedBy: "manager-1"
  }));
  const saved = await getDoc(accountRef);
  assert.equal(saved.data().name, "اسم جديد");
  assert.equal(saved.data().openingBalance, 50);
  assert.equal(saved.data().balance, 15);
  assert.equal(saved.data().revision, 3);
  await assertFails(updateDoc(accountRef, {
    openingBalance: 0, updatedAt: new Date(), updatedBy: "manager-1"
  }));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "profile-01"), {
    name: "تغيير موظف", phone: "", updatedAt: new Date(), updatedBy: "employee-1"
  }));
});

test("manager can archive a zero-balance account but cannot archive outstanding credit", async () => {
  const managerDb = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  const zeroRef = doc(managerDb, "stores", STORE, "customerAccounts", "archive-zero");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "customerAccounts", "archive-zero"), {
      accountId: "archive-zero", name: "تمت تسويته", phone: "",
      currency: "USD", openingBalance: 25, balance: 0, revision: 4,
      status: "active", createdAt: new Date(), updatedAt: new Date(),
      createdBy: "manager-1"
    });
  });
  await assertSucceeds(updateDoc(zeroRef, {
    status: "archived", updatedAt: new Date(), updatedBy: "manager-1"
  }));
  const archived = await getDoc(zeroRef);
  assert.equal(archived.data().status, "archived");
  assert.equal(archived.data().openingBalance, 25);
  assert.equal(archived.data().balance, 0);
  assert.equal(archived.data().revision, 4);

  const owingRef = doc(managerDb, "stores", STORE, "customerAccounts", "archive-owing");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "customerAccounts", "archive-owing"), {
      accountId: "archive-owing", name: "عليه رصيد", phone: "",
      currency: "USD", openingBalance: 10, balance: 2, revision: 2,
      status: "active", createdAt: new Date(), updatedAt: new Date(),
      createdBy: "manager-1"
    });
  });
  await assertFails(updateDoc(owingRef, {
    status: "archived", updatedAt: new Date(), updatedBy: "manager-1"
  }));
});
