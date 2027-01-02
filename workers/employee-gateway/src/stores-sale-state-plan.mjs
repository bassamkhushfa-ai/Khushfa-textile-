/**
 * Pure planner for voiding a stores-native sale.
 *
 * The caller must commit the sale-state marker, immutable reversal movements,
 * roll balances, and private weighted-average cost changes in one transaction.
 * It never deletes or rewrites the original invoice or original sale movements.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const safeId = (value, code, max = 80) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function planStoresSaleVoid({
  sale, finance, balances, costs, actorUid, createdAt, operationId, currentState = null
} = {}) {
  const saleId = safeId(sale?.saleId, "invalid_store_sale_id", 60);
  const actor = safeId(actorUid, "invalid_store_sale_actor");
  const operation = safeId(operationId, "invalid_store_sale_void_operation", 100);
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) fail("invalid_store_sale_void_date");
  if (sale?.status !== "posted") fail("store_sale_not_posted");
  if (currentState && currentState.status === "void") fail("store_sale_already_void");
  if (currentState && currentState.status !== "posted") fail("invalid_store_sale_state");
  if (!finance || finance.saleId !== saleId ||
      !finance.rollCostBreakdown || typeof finance.rollCostBreakdown !== "object" ||
      Array.isArray(finance.rollCostBreakdown)) {
    fail("store_sale_cost_breakdown_missing");
  }
  const keys = Object.keys(finance.rollCostBreakdown);
  if (!keys.length || keys.length > 4) fail("invalid_store_sale_cost_breakdown");

  const stockUpdates = [];
  const costUpdates = [];
  const reversalEntries = [];
  for (const key of keys.sort()) {
    const entry = finance.rollCostBreakdown[key];
    const materialId = safeId(entry?.materialId, "invalid_store_sale_cost_material");
    const rollId = safeId(entry?.rollId, "invalid_store_sale_cost_roll");
    if (key !== materialId + "|" + rollId) fail("invalid_store_sale_cost_key");
    const quantity = round(Number(entry?.quantity));
    const deductedCostValue = round(Number(entry?.deductedCostValue), 4);
    const unitCostAtDeduction = round(Number(entry?.unitCostAtDeduction), 4);
    if (!Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(deductedCostValue) || deductedCostValue < 0 ||
        !Number.isFinite(unitCostAtDeduction) || unitCostAtDeduction < 0) {
      fail("invalid_store_sale_cost_entry");
    }
    const balance = balances?.[key];
    const cost = costs?.[key];
    if (!balance || !Number.isFinite(Number(balance.available)) ||
        !Number.isSafeInteger(balance.revision) || balance.revision < 1 ||
        !cost || cost.materialId !== materialId || cost.rollId !== rollId ||
        Number(cost.quantity) !== Number(balance.available) ||
        !Number.isSafeInteger(cost.revision) || cost.revision < 1 ||
        !Number.isFinite(Number(cost.remainingCostValue)) || Number(cost.remainingCostValue) < 0) {
      fail("store_sale_void_roll_state_mismatch");
    }
    const previousAvailable = round(Number(balance.available));
    const nextAvailable = round(previousAvailable + quantity);
    const previousCostValue = round(Number(cost.remainingCostValue), 4);
    const nextCostValue = round(previousCostValue + deductedCostValue, 4);
    stockUpdates.push(Object.freeze({
      key, materialId, rollId, quantity, previousAvailable, nextAvailable,
      expectedRevision: balance.revision, nextRevision: balance.revision + 1
    }));
    costUpdates.push(Object.freeze({
      key, materialId, rollId, quantity: nextAvailable,
      remainingCostValue: nextCostValue,
      averageUnitCost: nextAvailable === 0 ? 0 : round(nextCostValue / nextAvailable, 4),
      previousCostValue, restoredCostValue: deductedCostValue,
      expectedRevision: cost.revision, revision: cost.revision + 1
    }));
    reversalEntries.push(Object.freeze({
      materialId, rollId, quantity, restoredCostValue: deductedCostValue,
      unitCostAtOriginalSale: unitCostAtDeduction
    }));
  }

  return Object.freeze({
    saleStateDocument: Object.freeze({
      saleId, status: "void", operationId: operation,
      actorUid: actor, createdAt
    }),
    stockUpdates: Object.freeze(stockUpdates),
    costUpdates: Object.freeze(costUpdates),
    reversalEntries: Object.freeze(reversalEntries)
  });
}

export function planStoresSaleRestore({sale,finance,balances,costs,actorUid,createdAt,operationId}={}) {
  const saleId=safeId(sale?.saleId,"invalid_store_sale_id",60);
  const actor=safeId(actorUid,"invalid_store_sale_actor");
  const operation=safeId(operationId,"invalid_store_sale_restore_operation",100);
  if(!Number.isSafeInteger(createdAt)||createdAt<0) fail("invalid_store_sale_restore_date");
  if(sale?.status!=="void") fail("store_sale_not_void");
  if(sale.restoreOperationId) fail("store_sale_already_restored");
  if(!finance||finance.saleId!==saleId||!finance.rollCostBreakdown||
     typeof finance.rollCostBreakdown!=="object"||Array.isArray(finance.rollCostBreakdown))
    fail("store_sale_cost_breakdown_missing");
  const keys=Object.keys(finance.rollCostBreakdown);
  if(!keys.length||keys.length>4) fail("invalid_store_sale_cost_breakdown");
  const stockUpdates=[],costUpdates=[];
  for(const key of keys.sort()){
    const entry=finance.rollCostBreakdown[key];
    const materialId=safeId(entry?.materialId,"invalid_store_sale_cost_material");
    const rollId=safeId(entry?.rollId,"invalid_store_sale_cost_roll");
    if(key!==materialId+"|"+rollId) fail("invalid_store_sale_cost_key");
    const quantity=round(Number(entry?.quantity));
    const deductedCostValue=round(Number(entry?.deductedCostValue),4);
    if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(deductedCostValue)||deductedCostValue<0)
      fail("invalid_store_sale_cost_entry");
    const balance=balances?.[key],cost=costs?.[key];
    if(!balance||!Number.isFinite(Number(balance.available))||!Number.isSafeInteger(balance.revision)||
       balance.revision<1||Number(balance.available)<quantity||!cost||
       cost.materialId!==materialId||cost.rollId!==rollId||
       Number(cost.quantity)!==Number(balance.available)||!Number.isSafeInteger(cost.revision)||
       cost.revision<1||!Number.isFinite(Number(cost.remainingCostValue))||
       Number(cost.remainingCostValue)<deductedCostValue)
      fail("store_sale_restore_roll_state_mismatch");
    const previousAvailable=round(Number(balance.available));
    const nextAvailable=round(previousAvailable-quantity);
    const previousCostValue=round(Number(cost.remainingCostValue),4);
    const nextCostValue=round(previousCostValue-deductedCostValue,4);
    if(nextAvailable<0||nextCostValue < -0.0001) fail("store_sale_restore_insufficient_stock_or_cost");
    stockUpdates.push(Object.freeze({key,materialId,rollId,quantity,previousAvailable,nextAvailable,
      expectedRevision:balance.revision,nextRevision:balance.revision+1}));
    costUpdates.push(Object.freeze({key,materialId,rollId,quantity:nextAvailable,
      remainingCostValue:Math.max(0,nextCostValue),
      averageUnitCost:nextAvailable===0?0:round(Math.max(0,nextCostValue)/nextAvailable,4),
      previousCostValue,restoredCostValue:deductedCostValue,
      expectedRevision:cost.revision,revision:cost.revision+1}));
  }
  return Object.freeze({saleStateDocument:Object.freeze({saleId,status:"posted",operationId:operation,
    actorUid:actor,createdAt}),stockUpdates:Object.freeze(stockUpdates),costUpdates:Object.freeze(costUpdates)});
}
