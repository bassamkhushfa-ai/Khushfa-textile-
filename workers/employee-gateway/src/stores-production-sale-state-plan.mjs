/**
 * Pure void/restore planner for the deployed-shaped nested sales contract.
 * It plans guarded nested-roll updates and immutable movements; persistence and
 * Firestore authorization remain the adapter/rules' responsibility.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round = (n, p=2) => { const s=10**p; return Math.round((n+Number.EPSILON)*s)/s; };
const id = (v, code, max=100) => {
  const x=String(v??"").trim();
  if(!x||x.length>max||x.includes("/")||x.includes("|")) fail(code);
  return x;
};
function prepare({sale,finance,balances,costs,actorUid,timestamp,date,operationId}={}) {
  const saleId=id(sale?.id,"invalid_store_sale_id",60);
  id(actorUid,"invalid_store_sale_actor");
  const operation = id(operationId,"invalid_store_sale_state_operation",40);
  if(!Number.isSafeInteger(timestamp)||timestamp<=0) fail("invalid_store_sale_timestamp");
  if(typeof date!=="string"||!date.trim()||date.length>20) fail("invalid_store_sale_date");
  if(!finance||finance.saleId!==saleId||!finance.rollCostBreakdown||
     typeof finance.rollCostBreakdown!=="object"||Array.isArray(finance.rollCostBreakdown))
    fail("store_sale_cost_breakdown_missing");
  const keys=Object.keys(finance.rollCostBreakdown).sort();
  if(!keys.length||keys.length>4) fail("invalid_store_sale_cost_breakdown");
  const rows=keys.map((key,index)=>{
    const entry=finance.rollCostBreakdown[key];
    const materialId=id(entry?.materialId,"invalid_store_sale_cost_material");
    const rollId=id(entry?.rollId,"invalid_store_sale_cost_roll");
    if(key!==materialId+"|"+rollId) fail("invalid_store_sale_cost_key");
    const quantity=round(Number(entry.quantity));
    const costValue=round(Number(entry.deductedCostValue),4);
    if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(costValue)||costValue<0)
      fail("invalid_store_sale_cost_entry");
    const balance=balances?.[key],cost=costs?.[key];
    if(!balance||!Number.isFinite(Number(balance.available))||
       !Number.isSafeInteger(balance.revision)||balance.revision<1||
       !cost||cost.materialId!==materialId||cost.rollId!==rollId||
       Number(cost.quantity)!==Number(balance.available)||
       !Number.isSafeInteger(cost.revision)||cost.revision<1||
       !Number.isFinite(Number(cost.remainingCostValue))||Number(cost.remainingCostValue)<0)
      fail("store_sale_roll_state_mismatch");
    return {key,materialId,rollId,quantity,costValue,balance,cost,index};
  });
  return {saleId,rows,operationId:operation};
}
function updates(rows, direction, operationId) {
  return rows.map(row=>{
    const current=round(Number(row.balance.available));
    const currentCost=round(Number(row.cost.remainingCostValue),4);
    const next=direction==="in"?round(current+row.quantity):round(current-row.quantity);
    const nextCost=direction==="in"?round(currentCost+row.costValue,4):round(currentCost-row.costValue,4);
    if(next<0||nextCost < -0.0001) fail("store_sale_restore_insufficient_stock_or_cost");
    if(direction==="in" && !Number.isFinite(next)) fail("invalid_store_sale_balance");
    return Object.freeze({
      materialId:row.materialId,rollId:row.rollId,key:row.key,
      previousAvailable:current,nextAvailable:next,quantity:row.quantity,
      expectedRevision:row.balance.revision,nextRevision:row.balance.revision+1,
      costQuantity:next,remainingCostValue:Math.max(0,nextCost),
      averageUnitCost:next===0?0:round(Math.max(0,nextCost)/next,4),
      expectedCostRevision:row.cost.revision,nextCostRevision:row.cost.revision+1,
      movementId:(direction==="in"?"void_":"restore_")+row.saleId+"_"+operationId+"_"+row.index,
      movementType:direction
    });
  });
}
export function planProductionSaleVoid({sale,finance,balances,costs,actorUid,timestamp,date,operationId}={}) {
  if(sale?.void!==false) fail(sale?.void===true?"store_sale_already_void":"store_sale_not_posted");
  const prepared=prepare({sale,finance,balances,costs,actorUid,timestamp,date,operationId});
  for(const row of prepared.rows) row.saleId=prepared.saleId;
  const stockUpdates=updates(prepared.rows,"in",prepared.operationId);
  return Object.freeze({
    saleId:prepared.saleId,
    operationId:prepared.operationId,
    saleHeaderPatch:Object.freeze({void:true,stateOperationId:prepared.operationId}),
    stockUpdates:Object.freeze(stockUpdates),
    movements:Object.freeze(stockUpdates.map(x=>Object.freeze({
      id:x.movementId,mid:x.materialId,rid:x.rollId,t:"in",q:x.quantity,ts:timestamp,d:date
    })))
  });
}
export function planProductionSaleRestore({sale,finance,balances,costs,actorUid,timestamp,date,operationId}={}) {
  if(sale?.void!==true) fail("store_sale_not_void");
  const prepared=prepare({sale,finance,balances,costs,actorUid,timestamp,date,operationId});
  for(const row of prepared.rows) row.saleId=prepared.saleId;
  const stockUpdates=updates(prepared.rows,"out",prepared.operationId);
  return Object.freeze({
    saleId:prepared.saleId,
    operationId:prepared.operationId,
    saleHeaderPatch:Object.freeze({void:false,stateOperationId:prepared.operationId}),
    stockUpdates:Object.freeze(stockUpdates),
    movements:Object.freeze(stockUpdates.map(x=>Object.freeze({
      id:x.movementId,mid:x.materialId,rid:x.rollId,t:"out",q:x.quantity,ts:timestamp,d:date
    })))
  });
}
