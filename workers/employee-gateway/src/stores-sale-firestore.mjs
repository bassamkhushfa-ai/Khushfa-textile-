/**
 * Stores-native manager sale posting transaction.
 *
 * The invoice, stock balances, immutable outbound movements, and private
 * remaining-cost/profit record are committed in one Firestore transaction.
 * This is intentionally manager-only until employee approval is separately
 * implemented against the same transaction protocol.
 */
import { planStoresSale } from "./stores-sale-plan.mjs";
import { planStoresCustomerAccountBalanceChange } from "./stores-customer-account-plan.mjs";
import { assertRollSalePlanCurrent } from "./roll-stock-ledger.mjs";
import { planStoresSaleVoid, planStoresSaleRestore } from "./stores-sale-state-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 80) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function createStoresSaleService(api, db, session) {
  if (!api || !db || !session || session.role !== "manager" ||
      session.emailVerified !== true || typeof session.email !== "string" ||
      !session.email.trim() || typeof session.uid !== "string" || !session.uid ||
      typeof session.storeId !== "string" || !session.storeId) {
    fail("verified_active_store_manager_required");
  }
  for (const name of ["doc", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }

  const storeId = safeId(session.storeId, "invalid_store_id");
  const base = ["stores", storeId];
  const ref = (collection, id) => api.doc(db, ...base, collection, id);

  async function postSale(args = {}) {
    const saleId = safeId(args.saleId, "invalid_store_sale_id", 60);
    if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 20) {
      fail("invalid_store_sale_lines");
    }

    // Keep distinct roll writes within the Firestore Rules access-call budget.
    const distinct = new Set(args.lines.map(line =>
      safeId(line?.materialId, "invalid_store_sale_material") + "|" +
      safeId(line?.rollId, "invalid_store_sale_roll")
    ));
    if (distinct.size > 4) fail("store_sale_exceeds_atomic_roll_limit");

    const accountId = args.customerAccountId ? safeId(args.customerAccountId, "invalid_customer_account_id", 120) : "";
    if (accountId && args.kind !== "wholesale") fail("customer_account_requires_wholesale_sale");
    const paidAmount = Number(args.paidAmount ?? 0);
    const discountAmount = Number(args.discountAmount ?? 0);
    if (accountId && (!Number.isFinite(paidAmount) || paidAmount < 0 ||
        !Number.isFinite(discountAmount) || discountAmount < 0)) fail("invalid_customer_account_invoice_amount");
    const saleRef = ref("sales", saleId);
    const financeRef = ref("privateFinanceSales", saleId);
    const accountRef = accountId ? ref("customerAccounts", accountId) : null;
    const accountEntryId = "invoice_" + saleId;
    const accountEntryRef = accountId ? ref("customerAccountEntries", accountEntryId) : null;
    const entries = [...distinct].sort().map(key => {
      const [materialId, rollId] = key.split("|");
      const balanceId = materialId + "|" + rollId;
      return {
        key, materialId, rollId, balanceId,
        material: ref("materials", materialId),
        balance: ref("rollBalances", balanceId),
        cost: ref("privateFinanceInventory", balanceId)
      };
    });

    return api.runTransaction(db, async transaction => {
      const [saleSnap, materialSnaps, balanceSnaps, costSnaps, accountSnap, accountEntrySnap] = await Promise.all([
        transaction.get(saleRef),
        Promise.all(entries.map(entry => transaction.get(entry.material))),
        Promise.all(entries.map(entry => transaction.get(entry.balance))),
        Promise.all(entries.map(entry => transaction.get(entry.cost))),
        accountRef ? transaction.get(accountRef) : Promise.resolve(null),
        accountEntryRef ? transaction.get(accountEntryRef) : Promise.resolve(null)
      ]);
      if (saleSnap.exists()) fail("store_sale_already_exists");
      if (accountId && (!accountSnap?.exists() || accountEntrySnap?.exists())) {
        fail(accountSnap?.exists() ? "customer_account_invoice_entry_exists" : "customer_account_not_found");
      }
      const accountData = accountId ? accountSnap.data() : null;
      if (accountId && (accountData.accountId !== accountId || accountData.status !== "active" ||
          accountData.currency !== "USD" || !Number.isFinite(Number(accountData.balance)) ||
          !Number.isSafeInteger(accountData.revision) || accountData.revision < 1 ||
          typeof accountData.name !== "string" || !accountData.name.trim())) fail("customer_account_invalid");
      if (materialSnaps.some(snap => !snap.exists() || snap.data().active !== true)) {
        fail("store_sale_material_not_found_or_inactive");
      }

      const balances = Object.create(null);
      const costs = Object.create(null);
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const balanceSnap = balanceSnaps[index];
        const costSnap = costSnaps[index];
        if (!balanceSnap.exists()) fail("store_sale_roll_balance_missing");
        if (!costSnap.exists()) fail("store_sale_roll_cost_missing");
        const balance = balanceSnap.data();
        const cost = costSnap.data();
        if (balance.materialId !== entry.materialId || balance.rollId !== entry.rollId ||
            !Number.isFinite(Number(balance.available)) || balance.available <= 0 ||
            !Number.isSafeInteger(balance.revision) || balance.revision < 1) {
          fail("store_sale_roll_balance_invalid");
        }
        balances[entry.key] = {
          available: Number(balance.available), revision: balance.revision
        };
        costs[entry.key] = cost;
      }

      const plan = planStoresSale({
        saleId, kind: args.kind, actorUid: session.uid,
        createdAt: Number.isSafeInteger(args.createdAt) ? args.createdAt : Date.now(),
        customerName: accountId ? accountData.name : (args.customerName || ""),
        lines: args.lines, balances, costs
      });
      assertRollSalePlanCurrent(balances, plan.stockUpdates);
      let accountChange = null, invoiceOutstanding = 0;
      if (accountId) {
        const invoiceNet = Math.round((plan.saleDocument.total - discountAmount + Number.EPSILON) * 100) / 100;
        if (discountAmount > plan.saleDocument.total || paidAmount > invoiceNet) fail("customer_account_invoice_payment_exceeds_total");
        invoiceOutstanding = Math.round((invoiceNet - paidAmount + Number.EPSILON) * 100) / 100;
        accountChange = planStoresCustomerAccountBalanceChange(
          { ...accountData, accountId }, { delta: invoiceOutstanding, expectedRevision: accountData.revision }
        );
      }

      const movementEntries = plan.stockUpdates.map((update, index) => {
        const entry = entries.find(item => item.key === update.key);
        const movementId = "sale_" + saleId + "_" + index;
        return { entry, update, movementId, movement: ref("stockMovements", movementId) };
      });
      const movementSnaps = await Promise.all(movementEntries.map(item => transaction.get(item.movement)));
      if (movementSnaps.some(snap => snap.exists())) fail("store_sale_movement_already_exists");

      const movementIds = movementEntries.map(item => item.movementId);
      const linesByMovementId = Object.create(null);
      for (const item of movementEntries) {
        linesByMovementId[item.movementId] = {
          materialId: item.entry.materialId,
          rollId: item.entry.rollId,
          quantity: item.update.quantity,
          balanceDocumentId: item.update.key,
          previousAvailable: item.update.previousAvailable,
          nextAvailable: item.update.nextAvailable,
          revision: item.update.nextRevision
        };
      }
      const stamp = api.serverTimestamp();
      transaction.set(saleRef, {
        ...plan.saleDocument,
        ...(accountId ? { customerAccountId: accountId, customerAccountEntryId: accountEntryId, paidAmount, discountAmount, outstandingAmount: invoiceOutstanding } : {}),
        movementIds, linesByMovementId, createdAt: stamp, updatedAt: stamp
      });
      if (accountId) {
        transaction.update(accountRef, {
          balance: accountChange.balance, revision: accountChange.revision,
          updatedAt: stamp, updatedBy: session.uid, lastEntryId: accountEntryId
        });
        transaction.set(accountEntryRef, {
          entryId: accountEntryId, accountId, saleId, type: "invoice",
          invoiceTotal: plan.saleDocument.total, discountAmount, paidAmount, amount: invoiceOutstanding,
          previousBalance: accountChange.previousBalance, balance: accountChange.balance,
          previousRevision: accountChange.previousRevision, revision: accountChange.revision,
          createdAt: stamp, createdBy: session.uid
        });
      }
      transaction.set(financeRef, {
        ...plan.privateFinanceDocument,
        createdAt: stamp,
        updatedAt: stamp
      });

      for (let index = 0; index < movementEntries.length; index += 1) {
        const item = movementEntries[index];
        const costUpdate = plan.costUpdates.find(cost => cost.key === item.update.key);
        transaction.update(item.entry.balance, {
          available: item.update.nextAvailable,
          revision: item.update.nextRevision,
          updatedAt: stamp,
          updatedBy: session.uid,
          lastMovementId: item.movementId
        });
        transaction.update(item.entry.cost, {
          quantity: costUpdate.quantity,
          remainingCostValue: costUpdate.remainingCostValue,
          averageUnitCost: costUpdate.averageUnitCost,
          revision: costUpdate.revision,
          updatedAt: stamp,
          updatedBy: session.uid
        });
        transaction.set(item.movement, {
          movementId: item.movementId,
          operationId: saleId,
          balanceDocumentId: item.update.key,
          materialId: item.entry.materialId,
          rollId: item.entry.rollId,
          type: "out",
          quantity: item.update.quantity,
          previousAvailable: item.update.previousAvailable,
          nextAvailable: item.update.nextAvailable,
          revision: item.update.nextRevision,
          reason: "sale-out",
          actorUid: session.uid,
          createdAt: stamp
        });
      }

      return Object.freeze({
        saleId,
        total: plan.saleDocument.total,
        rollCount: plan.stockUpdates.length,
        lineCount: plan.saleDocument.lines.length,
        status: "posted",
        ...(accountId ? {
          customerAccountId: accountId,
          outstandingAmount: invoiceOutstanding,
          accountBalance: accountChange.balance
        } : {})
      });
    });
  }


  async function voidSale(args = {}) {
    const saleId = safeId(args.saleId, "invalid_store_sale_id", 60);
    const saleRef = ref("sales", saleId);
    const financeRef = ref("privateFinanceSales", saleId);
    const voidOperationId = "void_" + saleId;
    return api.runTransaction(db, async transaction => {
      const [saleSnap, financeSnap] = await Promise.all([transaction.get(saleRef), transaction.get(financeRef)]);
      if (!saleSnap.exists()) fail("store_sale_not_found");
      if (!financeSnap.exists()) fail("store_sale_private_finance_missing");
      const sale = saleSnap.data(), finance = financeSnap.data();
      let accountSnap = null, accountEntrySnap = null, accountChange = null;
      const accountEntryId = "void_" + saleId;
      const accountRef = sale.customerAccountId ? ref("customerAccounts", sale.customerAccountId) : null;
      const accountEntryRef = sale.customerAccountId ? ref("customerAccountEntries", accountEntryId) : null;
      if (accountRef) {
        [accountSnap, accountEntrySnap] = await Promise.all([transaction.get(accountRef), transaction.get(accountEntryRef)]);
        if (!accountSnap.exists() || accountEntrySnap.exists()) fail("store_sale_customer_account_state_invalid");
        const account = accountSnap.data();
        if (account.status !== "active" || account.accountId !== sale.customerAccountId) fail("store_sale_customer_account_inactive");
        accountChange = planStoresCustomerAccountBalanceChange(
          account, { delta: -Number(sale.outstandingAmount || 0), expectedRevision: account.revision }
        );
      }
      if (sale.status === "void") fail("store_sale_already_void");
      if (sale.status !== "posted") fail("store_sale_not_posted");
      if (!Array.isArray(sale.movementIds) || sale.movementIds.length < 1 ||
          sale.movementIds.length > 4 || !sale.linesByMovementId || typeof sale.linesByMovementId !== "object") {
        fail("store_sale_movement_links_invalid");
      }
      const keys = Object.keys(finance.rollCostBreakdown || {}).sort();
      if (!keys.length || keys.length > 4) fail("invalid_store_sale_cost_breakdown");
      const entries = keys.map((key, index) => {
        const [materialId, rollId] = key.split("|");
        if (!materialId || !rollId || key !== materialId + "|" + rollId) fail("invalid_store_sale_cost_key");
        const original = Object.entries(sale.linesByMovementId)
          .filter(([, line]) => line?.materialId === materialId && line?.rollId === rollId);
        if (original.length !== 1) fail("store_sale_original_movement_link_missing");
        const [originalMovementId, originalLine] = original[0];
        if (!sale.movementIds.includes(originalMovementId) ||
            Number(originalLine.quantity) !== Number(finance.rollCostBreakdown[key]?.quantity)) {
          fail("store_sale_original_movement_link_mismatch");
        }
        const movementId = "void_" + saleId + "_" + index;
        return { key, materialId, rollId, originalMovementId, originalLine, movementId,
          balance: ref("rollBalances", key), cost: ref("privateFinanceInventory", key),
          originalMovement: ref("stockMovements", originalMovementId),
          movement: ref("stockMovements", movementId) };
      });
      const [balanceSnaps, costSnaps, originalSnaps, reversalSnaps] = await Promise.all([
        Promise.all(entries.map(x => transaction.get(x.balance))),
        Promise.all(entries.map(x => transaction.get(x.cost))),
        Promise.all(entries.map(x => transaction.get(x.originalMovement))),
        Promise.all(entries.map(x => transaction.get(x.movement)))
      ]);
      if (reversalSnaps.some(x => x.exists())) fail("store_sale_void_movement_already_exists");
      const balances = Object.create(null), costs = Object.create(null);
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (!balanceSnaps[i].exists() || !costSnaps[i].exists() || !originalSnaps[i].exists()) {
          fail("store_sale_void_roll_state_missing");
        }
        const originalMovement = originalSnaps[i].data();
        if (originalMovement.reason !== "sale-out" || originalMovement.type !== "out" ||
            originalMovement.operationId !== saleId || originalMovement.materialId !== entry.materialId ||
            originalMovement.rollId !== entry.rollId ||
            Number(originalMovement.quantity) !== Number(entry.originalLine.quantity)) {
          fail("store_sale_original_movement_invalid");
        }
        const balance = balanceSnaps[i].data();
        balances[entry.key] = { available: Number(balance.available), revision: balance.revision };
        costs[entry.key] = costSnaps[i].data();
      }
      const plan = planStoresSaleVoid({ sale, finance, balances, costs, actorUid: session.uid,
        createdAt: Date.now(), operationId: voidOperationId });
      const stamp = api.serverTimestamp();
      const reversalMovementIds = [], reversalLinesByMovementId = Object.create(null);
      for (const update of plan.stockUpdates) {
        const entry = entries.find(x => x.key === update.key);
        reversalMovementIds.push(entry.movementId);
        reversalLinesByMovementId[entry.movementId] = {
          originalMovementId: entry.originalMovementId, materialId: update.materialId,
          rollId: update.rollId, quantity: update.quantity, balanceDocumentId: update.key,
          previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
          revision: update.nextRevision
        };
      }
      transaction.update(saleRef, { status: "void", updatedAt: stamp, voidOperationId,
        voidedAt: stamp, voidedBy: session.uid, reversalMovementIds, reversalLinesByMovementId });
      if (accountRef) {
        transaction.update(accountRef, { balance: accountChange.balance, revision: accountChange.revision,
          updatedAt: stamp, updatedBy: session.uid, lastEntryId: accountEntryId });
        transaction.set(accountEntryRef, {
          entryId: accountEntryId, accountId: sale.customerAccountId, saleId, type: "invoice-void",
          invoiceTotal: sale.total, discountAmount: sale.discountAmount || 0, paidAmount: sale.paidAmount || 0,
          amount: -Number(sale.outstandingAmount || 0), previousBalance: accountChange.previousBalance,
          balance: accountChange.balance, previousRevision: accountChange.previousRevision,
          revision: accountChange.revision, createdAt: stamp, createdBy: session.uid
        });
      }
      for (const update of plan.stockUpdates) {
        const entry = entries.find(x => x.key === update.key);
        const costUpdate = plan.costUpdates.find(x => x.key === update.key);
        transaction.update(entry.balance, { available: update.nextAvailable, revision: update.nextRevision,
          updatedAt: stamp, updatedBy: session.uid, lastMovementId: entry.movementId });
        transaction.update(entry.cost, { quantity: costUpdate.quantity,
          remainingCostValue: costUpdate.remainingCostValue, averageUnitCost: costUpdate.averageUnitCost,
          revision: costUpdate.revision, updatedAt: stamp, updatedBy: session.uid });
        transaction.set(entry.movement, { movementId: entry.movementId, operationId: voidOperationId,
          saleId, balanceDocumentId: update.key, materialId: update.materialId, rollId: update.rollId,
          type: "in", quantity: update.quantity, previousAvailable: update.previousAvailable,
          nextAvailable: update.nextAvailable, revision: update.nextRevision,
          reason: "sale-void-in", actorUid: session.uid, createdAt: stamp });
      }
      return Object.freeze({ saleId, status: "void", reversalMovementCount: plan.stockUpdates.length,
        restoredQuantity: plan.stockUpdates.reduce((sum, x) => sum + x.quantity, 0),
        restoredCostValue: plan.costUpdates.reduce((sum, x) => sum + x.restoredCostValue, 0),
        accountBalance: accountChange?.balance ?? null });
    });
  }


  async function restoreSale(args={}) {
    const saleId=safeId(args.saleId,"invalid_store_sale_id",60);
    const saleRef=ref("sales",saleId),financeRef=ref("privateFinanceSales",saleId);
    const restoreOperationId="restore_"+saleId;
    return api.runTransaction(db,async transaction=>{
      const [saleSnap,financeSnap]=await Promise.all([transaction.get(saleRef),transaction.get(financeRef)]);
      if(!saleSnap.exists()) fail("store_sale_not_found");
      if(!financeSnap.exists()) fail("store_sale_private_finance_missing");
      const sale=saleSnap.data(),finance=financeSnap.data();
      let accountSnap=null,accountEntrySnap=null,accountChange=null;
      const accountEntryId="restore_"+saleId;
      const accountRef=sale.customerAccountId?ref("customerAccounts",sale.customerAccountId):null;
      const accountEntryRef=sale.customerAccountId?ref("customerAccountEntries",accountEntryId):null;
      if(accountRef){
        [accountSnap,accountEntrySnap]=await Promise.all([transaction.get(accountRef),transaction.get(accountEntryRef)]);
        if(!accountSnap.exists()||accountEntrySnap.exists()) fail("store_sale_customer_account_state_invalid");
        const account=accountSnap.data();
        if(account.status!=="active"||account.accountId!==sale.customerAccountId) fail("store_sale_customer_account_inactive");
        accountChange=planStoresCustomerAccountBalanceChange(account,{
          delta:Number(sale.outstandingAmount||0),expectedRevision:account.revision
        });
      }
      if(sale.status!=="void") fail("store_sale_not_void");
      if(sale.restoreOperationId) fail("store_sale_already_restored");
      if(!Array.isArray(sale.reversalMovementIds)||sale.reversalMovementIds.length<1||
         sale.reversalMovementIds.length>4||!sale.reversalLinesByMovementId||
         typeof sale.reversalLinesByMovementId!=="object") fail("store_sale_reversal_links_invalid");
      const keys=Object.keys(finance.rollCostBreakdown||{}).sort();
      if(!keys.length||keys.length>4) fail("invalid_store_sale_cost_breakdown");
      const entries=keys.map((key,index)=>{
        const [materialId,rollId]=key.split("|");
        if(!materialId||!rollId||key!==materialId+"|"+rollId) fail("invalid_store_sale_cost_key");
        const original=Object.entries(sale.linesByMovementId||{}).filter(([,line])=>line?.materialId===materialId&&line?.rollId===rollId);
        const reversal=Object.entries(sale.reversalLinesByMovementId).filter(([,line])=>line?.materialId===materialId&&line?.rollId===rollId);
        if(original.length!==1||reversal.length!==1) fail("store_sale_reversal_link_mismatch");
        const [originalMovementId,originalLine]=original[0],[reversalMovementId,reversalLine]=reversal[0];
        const quantity=Number(finance.rollCostBreakdown[key]?.quantity);
        if(!sale.movementIds?.includes(originalMovementId)||!sale.reversalMovementIds.includes(reversalMovementId)||
           Number(originalLine.quantity)!==quantity||Number(reversalLine.quantity)!==quantity)
          fail("store_sale_reversal_link_mismatch");
        const movementId="restore_"+saleId+"_"+index;
        return {key,materialId,rollId,originalMovementId,reversalMovementId,
          balance:ref("rollBalances",key),cost:ref("privateFinanceInventory",key),
          originalMovement:ref("stockMovements",originalMovementId),
          reversalMovement:ref("stockMovements",reversalMovementId),movementId,
          movement:ref("stockMovements",movementId)};
      });
      const [balanceSnaps,costSnaps,originalSnaps,reversalSnaps,restoreSnaps]=await Promise.all([
        Promise.all(entries.map(x=>transaction.get(x.balance))),Promise.all(entries.map(x=>transaction.get(x.cost))),
        Promise.all(entries.map(x=>transaction.get(x.originalMovement))),Promise.all(entries.map(x=>transaction.get(x.reversalMovement))),
        Promise.all(entries.map(x=>transaction.get(x.movement)))]);
      if(restoreSnaps.some(x=>x.exists())) fail("store_sale_restore_movement_already_exists");
      const balances=Object.create(null),costs=Object.create(null);
      for(let i=0;i<entries.length;i++){
        const e=entries[i];
        if(!balanceSnaps[i].exists()||!costSnaps[i].exists()||!originalSnaps[i].exists()||!reversalSnaps[i].exists())
          fail("store_sale_restore_roll_state_missing");
        const original=originalSnaps[i].data(),reversal=reversalSnaps[i].data();
        if(original.reason!=="sale-out"||original.type!=="out"||original.operationId!==saleId||
           original.materialId!==e.materialId||original.rollId!==e.rollId||
           reversal.reason!=="sale-void-in"||reversal.type!=="in"||reversal.saleId!==saleId||
           reversal.materialId!==e.materialId||reversal.rollId!==e.rollId||
           Number(reversal.quantity)!==Number(original.quantity)) fail("store_sale_reversal_movement_invalid");
        const balance=balanceSnaps[i].data();
        balances[e.key]={available:Number(balance.available),revision:balance.revision};
        costs[e.key]=costSnaps[i].data();
      }
      const plan=planStoresSaleRestore({sale,finance,balances,costs,actorUid:session.uid,
        createdAt:Date.now(),operationId:restoreOperationId});
      const stamp=api.serverTimestamp(),restoreMovementIds=[],restoreLinesByMovementId=Object.create(null);
      for(const update of plan.stockUpdates){
        const e=entries.find(x=>x.key===update.key);
        restoreMovementIds.push(e.movementId);
        restoreLinesByMovementId[e.movementId]={originalMovementId:e.originalMovementId,
          reversalMovementId:e.reversalMovementId,materialId:update.materialId,rollId:update.rollId,
          quantity:update.quantity,balanceDocumentId:update.key,previousAvailable:update.previousAvailable,
          nextAvailable:update.nextAvailable,revision:update.nextRevision};
      }
      transaction.update(saleRef,{status:"posted",updatedAt:stamp,restoreOperationId,
        restoredAt:stamp,restoredBy:session.uid,restoreMovementIds,restoreLinesByMovementId});
      if(accountRef){
        transaction.update(accountRef,{balance:accountChange.balance,revision:accountChange.revision,
          updatedAt:stamp,updatedBy:session.uid,lastEntryId:accountEntryId});
        transaction.set(accountEntryRef,{
          entryId:accountEntryId,accountId:sale.customerAccountId,saleId,type:"invoice-restore",
          invoiceTotal:sale.total,discountAmount:sale.discountAmount||0,paidAmount:sale.paidAmount||0,
          amount:Number(sale.outstandingAmount||0),previousBalance:accountChange.previousBalance,
          balance:accountChange.balance,previousRevision:accountChange.previousRevision,
          revision:accountChange.revision,createdAt:stamp,createdBy:session.uid
        });
      }
      for(const update of plan.stockUpdates){
        const e=entries.find(x=>x.key===update.key),costUpdate=plan.costUpdates.find(x=>x.key===update.key);
        transaction.update(e.balance,{available:update.nextAvailable,revision:update.nextRevision,
          updatedAt:stamp,updatedBy:session.uid,lastMovementId:e.movementId});
        transaction.update(e.cost,{quantity:costUpdate.quantity,remainingCostValue:costUpdate.remainingCostValue,
          averageUnitCost:costUpdate.averageUnitCost,revision:costUpdate.revision,updatedAt:stamp,updatedBy:session.uid});
        transaction.set(e.movement,{movementId:e.movementId,operationId:restoreOperationId,saleId,
          balanceDocumentId:update.key,materialId:update.materialId,rollId:update.rollId,type:"out",
          quantity:update.quantity,previousAvailable:update.previousAvailable,nextAvailable:update.nextAvailable,
          revision:update.nextRevision,reason:"sale-restore-out",actorUid:session.uid,createdAt:stamp});
      }
      return Object.freeze({saleId,status:"posted",restoreMovementCount:plan.stockUpdates.length,
        deductedQuantity:plan.stockUpdates.reduce((sum,x)=>sum+x.quantity,0),
        restoredCostValue:plan.costUpdates.reduce((sum,x)=>sum+x.restoredCostValue,0),
        accountBalance:accountChange?.balance??null});
    });
  }

  return Object.freeze({ postSale, voidSale, restoreSale });
}

if (typeof window !== "undefined") {
  window.KhushfaStoresSale = Object.freeze({ create: createStoresSaleService });
}
