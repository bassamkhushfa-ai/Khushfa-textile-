"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../../..");
const startup=fs.readFileSync(path.join(root,"js/secure-startup.js"),"utf8");
const app=fs.readFileSync(path.join(root,"js/manager-app.js"),"utf8");
const U=require(path.join(root,"js/measurement-utils.js"));
test("owner manager starts in a new namespace and skips all legacy data migration",()=>{
 const a=startup.indexOf("async function startOwnerApp"),b=startup.indexOf("async function startEmployeeApp",a),body=startup.slice(a,b);
 assert.ok(body.includes("installFreshOwnerStorage(uid)"));
 assert.ok(body.includes('"js/measurement-utils.js"')&&body.includes('"js/manager-app.js"'));
 const freshBranch=body.slice(body.indexOf("} else {"));
 assert.ok(!freshBranch.includes("prepareWorkspaceDatabases(uid)")&&!freshBranch.includes("installOwnerStorage(uid)"));
 assert.ok(startup.includes("khushfa:workspace-storage:v2:"));
});
test("manager bootstrap exposes a verified stores manager session without changing the legacy owner session",()=>{
 const a=startup.indexOf("async function discoverWorkspace"),b=startup.indexOf("function loadScript",a),discover=startup.slice(a,b);
 assert.ok(discover.includes("user.emailVerified === true"));
 assert.ok(discover.includes("manager.uid === uid"));
 assert.ok(discover.includes("memberEmail === authEmail"));
 const start=startup.indexOf("async function startOwnerApp"),end=startup.indexOf("async function startEmployeeApp",start),body=startup.slice(start,end);
 assert.ok(body.includes("async function startOwnerApp(uid, user)"));
 assert.ok(body.includes('role: "manager"'));
 assert.ok(body.includes("emailVerified: !!(user && user.emailVerified === true)"));
 assert.ok(body.includes("window.KHUSHFA_STORE_MANAGER_SESSION = managerSession"));
 assert.ok(body.includes("managerSession: managerSession"));
 assert.ok(body.includes("session: window.KHUSHFA_WORKSPACE_SESSION"));
});

test("manager interface invokes the shared curtain and roller algorithms",()=>{
 ["curtainFabric","curtainRoomPrice","rollerFabric","rollerValue","rollerTotal","rollerCost"].forEach(x=>assert.ok(app.includes("U."+x)));
 const utils=fs.readFileSync(path.join(root,"js/measurement-utils.js"),"utf8");
 assert.ok(utils.includes("curtainWindowCost"));
 assert.ok(app.includes("الستائر القماشية")&&app.includes("ستائر الرول"));
});
test("manager opening stocktake creates a fresh material through the deployed-schema transaction",()=>{
 assert.ok(app.includes('data-page="stocktake"'));
 assert.ok(app.includes("function stocktake()"));
 const stocktake=app.slice(app.indexOf("function stocktake()"),app.indexOf("function sales()"));
 assert.ok(stocktake.includes("createDeployedSchemaOpeningStocktake"));
 assert.ok(app.includes('id="stocktake-group"'));
 assert.ok(app.includes('id="stocktake-name"'));
 assert.ok(app.includes('id="stocktake-number"'));
 assert.ok(app.includes('id="stocktake-wholesale"'));
 assert.ok(app.includes('id="stocktake-retail"'));
 assert.ok(app.includes('id="stocktake-min"'));
 assert.ok(app.includes("stocktakeLines.length>=40"));
 assert.ok(app.includes("material:{id:materialId,groupId:groupId,name:name"));
 assert.ok(app.includes("rolls:lines.map"));
 assert.ok(app.includes("result.rollIds"));
 assert.ok(app.includes("لا يتم تحميل أي فواتير أو مشتريات أو أرصدة قديمة"));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-production-deployed-opening-stocktake.mjs")'));
 assert.ok(!stocktake.includes("createProductionOpeningStocktake"));
 assert.ok(!stocktake.includes("createProductionStoresCatalogReader"));
 assert.ok(!stocktake.includes("catalogReader.listCatalog()"));
 assert.ok(!app.includes("createStoresOpeningStocktake"));
 assert.ok(!startup.includes('await import("../workers/employee-gateway/src/stores-opening-stocktake.mjs")'));
 assert.ok(!app.includes("legacyStock")&&!app.includes("importHistorical"));
});

test("manager catalog screen uses the deployed-schema read-only inventory catalog adapter",()=>{
 assert.ok(app.includes('data-page="catalog"'));
 assert.ok(app.includes("function catalog()"));
 assert.ok(app.includes("المجموعات الموجودة"));
 assert.ok(app.includes("مواد المجموعة: "));
 assert.ok(app.includes("createProductionStoresInventoryCatalogReader"));
 assert.ok(app.includes("service.listCatalog()"));
 assert.ok(app.includes("سعر الجملة: "));
 assert.ok(app.includes("المستودع "));
 assert.ok(app.includes("غير متاح"));
 assert.ok(app.includes("قراءة فقط"));
 assert.ok(app.includes("catalog-new-stocktake"));
 assert.ok(app.includes('page="stocktake";render()'));
 assert.ok(app.includes("ابدأ بإضافة أول مادة"));
 assert.doesNotMatch(app,/service\.createGroup|service\.createMaterial/);
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-production-inventory-catalog-reader.mjs")'));
});

test("manager sales navigation mounts the dedicated sales screen",()=>{
 assert.ok(app.includes("function sales()"));
 assert.ok(app.includes("root.KHUSHFA_MANAGER_SALES.render(target)"));
 assert.ok(app.includes('else if(page==="sales")sales()'));
});
test("manager purchase screen posts to deployed-schema weighted-cost transaction",()=>{
 assert.ok(app.includes('data-page="purchase"'));
 assert.ok(app.includes("function purchase()"));
 const purchase=app.slice(app.indexOf("function purchase()"),app.indexOf("function stocktake()"));
 assert.ok(purchase.includes("createDeployedSchemaStockPurchase"));
 assert.ok(purchase.includes('firebase.managerSession.role==="manager"'));
 assert.ok(purchase.includes("firebase.managerSession.emailVerified===true"));
 assert.ok(purchase.includes("createProductionStoresInventoryCatalogReader"));
 assert.ok(purchase.includes("service.postPurchase"));
 assert.ok(purchase.includes('id="purchase-material"'));
 assert.ok(purchase.includes('id="purchase-new-roll"'));
 assert.ok(purchase.includes("createNewRoll"));
 assert.ok(purchase.includes("أكد خيار إنشاء رول جديد"));
 assert.ok(purchase.includes('id="purchase-roll"'));
 assert.ok(purchase.includes('id="purchase-quantity"'));
 assert.ok(purchase.includes('id="purchase-unit-cost"'));
 assert.ok(purchase.includes('id="purchase-warehouse"'));
 assert.ok(purchase.includes("existingRoll?String(existingRoll.warehouse):warehouse"));
 assert.ok(purchase.includes("date:{day:dateValue,timestamp:timestamp}"));
 assert.ok(purchase.includes("المتوسط المرجّح"));
 assert.ok(!purchase.includes("تسجيل المشتريات متوقف مؤقتاً"));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-production-deployed-stock-purchase.mjs")'));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-production-deployed-opening-stocktake.mjs")'));
});


test("manager employee screen uses the deployed membership service and only toggles employee activation",()=>{
 assert.ok(app.includes('data-page="employees"'));
 assert.ok(app.includes("function employees()"));
 assert.ok(app.includes("service.listEmployees()"));
 assert.ok(app.includes("service.setEmployeeActive({uid:uid,active:active})"));
 assert.ok(app.includes("تعطيل الموظف")&&app.includes("إعادة تفعيل الموظف"));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-employee-membership-firestore.mjs")'));
});

test("fresh calculator examples match the established algorithms",()=>{
 const f=U.curtainFabric(200,2);assert.equal(f,4);
 const c=U.curtainRoomPrice({fab:10,tail:2,inst:5,chf:0,vel:0,lin:0,ltail:0,ring:0,bases:0,basev:0},
 [{w:"200",velvet:false,lining:false,rl1:"2.5",rp1:"3"}],
 [{fabric:f,hasRings:false,rings:0,layers:1,liningDefault:f}]);
 assert.equal(c.total,60.5);
 assert.equal(U.rollerFabric([{width:100,height:100},{width:80,height:120}]),4);
 assert.equal(U.rollerTotal(4,8,3),35);
 assert.equal(U.rollerCost(4,8.5),34);
 const productCosts={"zeniz":9,"anc":8.5,"wam":10,"zeniz-heavy":13,"zeniz-double":12,"mixed-double":14};
 Object.entries(productCosts).forEach(([id,cost])=>assert.ok(app.includes('id:"'+id+'"')&&app.includes("cost:"+cost)));
 assert.ok(app.includes('id="rpProduct"'));
 assert.ok(app.includes("rollerProductId=this.value"));
});
test("manager curtain calculator preserves layered velvet, lining, rings, rods and bases pricing",()=>{
 const window={w:"200",velvet:true,chm:"2",vlm:"1",lining:true,lm:"",rl1:"2.5",rp1:"3",rl2:"2",rp2:"4"};
 const metrics={fabric:U.curtainFabric(200,2.5),hasRings:true,rings:U.ringCount(5,U.RINGS_PER_M),layers:2,liningDefault:U.curtainLiningDefault(window,5)};
 assert.equal(metrics.fabric,5);
 assert.equal(metrics.rings,30);
 assert.equal(metrics.liningDefault,2);
 const prices={fab:10,chf:12,vel:20,tail:2,lin:5,ltail:1,inst:7,ring:.5,bases:2,basev:3};
 const result=U.curtainRoomPrice(prices,[window],[metrics]);
 assert.equal(result.total,116.5);
 assert.equal(result.rodMeters,4.5);
 assert.equal(result.rodCost,15.5);
 const perWindow=U.curtainWindowBreakdown(prices,[window],[metrics],result.total);
 assert.deepEqual(perWindow,[116.5]);
 assert.equal(U.rodLength(2.2),2.5);
 assert.equal(U.rodLength(2.6),3);
});
test("manager curtain calculator supports multiple rooms and multiple windows without legacy storage",()=>{
 assert.ok(app.includes("var rooms = [newRoom()]") );
 assert.ok(app.includes("rooms.map(curtainRoomHtml)"));
 assert.ok(app.includes("data-add-window"));
 assert.ok(app.includes("data-add-room")||app.includes('id="add-room"'));
 assert.ok(app.includes("function refreshRoom(ri)"));
 assert.ok(app.includes("data-window-summary"));
 assert.ok(app.includes("data-room-cost"));
 assert.ok(app.includes("curtainSummary()"));
 assert.doesNotMatch(app,/localStorage|indexedDB|khushfa-jobs-v1/);
});
test("manager curtain adapter preserves original fullness, velvet, lining, layers and ring rules",()=>{
 assert.ok(app.includes('"زم عادي":"2","حلق":"2.5","ستارة ويفي":"3","فنارات":"2.5"'));
 assert.ok(app.includes("curtainLiningDefault(w,f)"));
 assert.ok(app.includes("U.ringCount(f,U.RINGS_PER_M)"));
 assert.ok(app.includes("layers:layers(w)"));
 assert.ok(app.includes('data-k="chm"'));
 assert.ok(app.includes('data-k="vlm"'));
 assert.ok(app.includes('data-k="lm"'));
 assert.ok(app.includes('data-k="rl'));
});

test("manager calculators are calculation-only and do not load or persist measurement records",()=>{
 assert.ok(!startup.includes('"js/measurement-records.js"'));
 assert.doesNotMatch(app,/KhushfaMeasurementRecords|saved-records|save-curtain|save-roller|loadSavedRecord/);
 assert.ok(app.includes('id="rcalc"'));
 assert.ok(app.includes("function curtainSummary()"));
 assert.doesNotMatch(app,/localStorage|indexedDB|khushfa-jobs-v1/);
});


test("measurement record adapter saves one owner-scoped immutable snapshot",async()=>{
 const vm=require("node:vm");
 const source=fs.readFileSync(path.join(root,"js/measurement-records.js"),"utf8");
 const calls=[];
 const api={
  collection:(...a)=>({kind:"collection",args:a}),
  doc:(ref)=>({id:"generated-record",parent:ref}),
  setDoc:async(ref,data)=>calls.push({ref,data}),
  serverTimestamp:()=>({serverTimestamp:true}),
  query:(...a)=>({kind:"query",args:a}),
  orderBy:(...a)=>({kind:"orderBy",args:a}),
  limit:(...a)=>({kind:"limit",args:a}),
  getDocs:async()=>({docs:[]})
 };
 const window={KHUSHFA_FIREBASE:{db:{name:"workspace-db"},firestoreApi:api,session:{uid:"owner-1",workspaceId:"owner-1",role:"owner"}}};
 vm.runInNewContext(source,{window});
 const records=window.KhushfaMeasurementRecords;
 const id=await records.save({type:"curtain",title:"بيت أحمد",payload:{rooms:[{name:"صالون"}]},result:{total:125}});
 assert.equal(id,"generated-record");
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].ref.parent.args,[window.KHUSHFA_FIREBASE.db,"stores","owner-1","measurementRecords"]);
 assert.equal(calls[0].data.ownerUid,"owner-1");
 assert.equal(calls[0].data.recordId,"generated-record");
 assert.equal(calls[0].data.type,"curtain");
 assert.deepEqual(JSON.parse(JSON.stringify(calls[0].data.payload)),{rooms:[{name:"صالون"}]});
 assert.equal(calls[0].data.schemaVersion,1);
 assert.equal(typeof calls[0].data.createdAt,"object");
 assert.equal(typeof calls[0].data.updatedAt,"object");
 assert.equal(typeof records.update,"undefined");
 assert.equal(typeof records.delete,"undefined");
});

test("measurement record adapter fails closed for employees and oversized snapshots",async()=>{
 const vm=require("node:vm");
 const source=fs.readFileSync(path.join(root,"js/measurement-records.js"),"utf8");
 let writes=0;
 const api={collection:()=>({}),doc:()=>({id:"x"}),setDoc:async()=>{writes++;},serverTimestamp:()=>({})};
 const employeeWindow={KHUSHFA_FIREBASE:{db:{},firestoreApi:api,session:{uid:"staff-1",workspaceId:"owner-1",role:"employee"}}};
 vm.runInNewContext(source,{window:employeeWindow});
 await assert.rejects(employeeWindow.KhushfaMeasurementRecords.save({type:"roller",title:"اختبار",payload:{},result:{}}),/manager_measurement_store_required/);
 const ownerWindow={KHUSHFA_FIREBASE:{db:{},firestoreApi:api,session:{uid:"owner-1",workspaceId:"owner-1",role:"owner"}}};
 vm.runInNewContext(source,{window:ownerWindow});
 await assert.rejects(ownerWindow.KhushfaMeasurementRecords.save({type:"roller",title:"اختبار",payload:{large:"x".repeat(700001)},result:{}}),/measurement_record_too_large/);
 await assert.rejects(ownerWindow.KhushfaMeasurementRecords.save({
  type:"curtain",title:"اختبار",payload:{large:"x".repeat(400000)},result:{large:"y".repeat(400000)}
 }),/measurement_record_too_large/);
 assert.equal(writes,0);
});

test("roller calculation reads current price and installation inputs without a save action",()=>{
 assert.match(app,/function syncRollerInputs\(\)\{rollerPrice=app\.app\.querySelector\("#rp"\)\.value;rollerInstall=app\.app\.querySelector\("#ri"\)\.value;rollerUnitCost=app\.app\.querySelector\("#rcost"\)\.value;\}/);
 assert.match(app,/querySelector\("#rcalc"\)\.onclick=function\(\)\{syncRollerInputs\(\);/);
 assert.doesNotMatch(app,/save-roller|roller-title|KhushfaMeasurementRecords/);
});


test("manager home exposes the customer account maintenance screen",()=>{
 const accountUi=fs.readFileSync(path.join(root,"js/manager-customer-accounts.js"),"utf8");
 assert.ok(app.includes('data-page="customer-accounts"'));
 assert.ok(app.includes('else if(page==="customer-accounts")customerAccounts()'));
 assert.ok(app.includes("KHUSHFA_MANAGER_CUSTOMER_ACCOUNTS.render(target)"));
 assert.ok(startup.includes('"js/manager-customer-accounts.js"'));
 assert.ok(accountUi.includes("createStoresCustomerAccountService"));
 assert.ok(accountUi.includes("service.createAccount"));
 assert.ok(accountUi.includes("service.updateAccountDetails"));
 assert.ok(accountUi.includes("service.archiveAccount"));
 assert.ok(accountUi.includes('Number(a.balance)===0'));
 assert.ok(accountUi.includes("لا توجد فواتير أو أرصدة قديمة مستوردة"));
});

test("manager manual stock movement and warehouse transfer screens use deployed atomic adapters",()=>{
 assert.ok(app.includes('data-page="movements"')&&app.includes('data-page="transfer"'));
 assert.ok(app.includes("function movements()")&&app.includes("function warehouseTransfer()"));
 assert.ok(app.includes("createDeployedSchemaStockMovements"));
 assert.ok(app.includes("service.postMovement"));
 assert.ok(app.includes("createDeployedSchemaWarehouseTransfer"));
 assert.ok(app.includes("service.transfer"));
 assert.ok(app.includes("movement-unit-cost"));
 assert.ok(app.includes("transfer-from")&&app.includes("transfer-to"));
 assert.ok(app.includes("source.warehouse)===String(target.warehouse)"));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-production-deployed-stock-movements.mjs")'));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-production-deployed-warehouse-transfer.mjs")'));
 const movement=app.slice(app.indexOf("function movements()"),app.indexOf("function warehouseTransfer()"));
 assert.ok(movement.includes("الإدخال الموجب يحتاج تكلفة متر مؤكدة"));
 assert.ok(movement.includes("managerSession.role===\"manager\""));
 const transfer=app.slice(app.indexOf("function warehouseTransfer()"),app.indexOf("function stocktake()"));
 assert.ok(transfer.includes("from===to"));
 assert.ok(transfer.includes("quantity>Number(source.available)"));
});

test("manager employee screen creates, lists and revokes email invitations",()=>{
 assert.ok(app.includes("createStoresEmployeeInvitationService"));
 assert.ok(app.includes("invitations.createInvite({email:email,expiresInDays:days})"));
 assert.ok(app.includes("invitations.listInvites()"));
 assert.ok(app.includes("invitations.revokeInvite({inviteId:revoke.getAttribute"));
 assert.ok(app.includes('id="employee-invite-email"'));
 assert.ok(app.includes('id="employee-invite-days"'));
 assert.ok(app.includes("inviteStore"));
 assert.ok(app.includes("inviteId"));
 assert.ok(startup.includes('await import("../workers/employee-gateway/src/stores-employee-invitation-firestore.mjs")'));
});
