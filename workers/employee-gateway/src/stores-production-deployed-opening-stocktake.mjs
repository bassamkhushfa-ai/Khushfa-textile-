/**
 * Opening-stock transaction compatible with currently deployed Firestore rules.
 * Opening quantities live in roll.open; no opening movement is also written.
 * Only inventory/{materialId}, nested rolls and manager-private cost docs are used.
 */
import { planOpeningRollCost } from "./roll-cost-ledger.mjs";
import { planProductionOpeningInventory } from "./stores-production-stock-schema.mjs";
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max=120) => { const id=String(value??"").trim(); if(!id||id.length>max||id.includes("/")||id==="."||id==="..") fail(code); return id; };
const validSession = s => !!s&&s.role==="manager"&&s.emailVerified===true&&typeof s.uid==="string"&&!!s.uid.trim()&&typeof s.email==="string"&&!!s.email.trim()&&typeof s.storeId==="string"&&!!s.storeId.trim();
export function createDeployedSchemaOpeningStocktake(api,db,session){
 if(!validSession(session)) fail("verified_active_store_manager_required");
 if(!api||!db||typeof api.doc!=="function"||typeof api.runTransaction!=="function"||typeof api.serverTimestamp!=="function") fail("firestore_api_missing_required_method");
 const storeId=safeId(session.storeId,"invalid_store_id"),base=["stores",storeId];
 const materialRef=id=>api.doc(db,...base,"inventory",id);
 const rollRef=(mid,rid)=>api.doc(db,...base,"inventory",mid,"rolls",rid);
 const costRef=id=>api.doc(db,...base,"privateFinanceInventory",id);
 async function createOpeningStocktake({material,rolls,stocktakeId}={}){
  const id=safeId(material?.id,"invalid_material_id");
  const plan=planProductionOpeningInventory({material:{...material,id,groupId:material?.groupId==null||material.groupId===""?null:safeId(material.groupId,"invalid_material_group_id",80),name:String(material?.name??"").trim(),number:material?.number==null?null:String(material.number),ws:material?.ws==null?null:String(material.ws),rt:material?.rt==null?null:String(material.rt),min:material?.min==null?null:String(material.min),external:material?.external===true},rolls,stocktakeId:safeId(stocktakeId,"invalid_stocktake_id",60),date:{timestamp:0,day:"opening"}});
  const mRef=materialRef(id),cRef=costRef(id),rRefs=plan.rolls.map(r=>rollRef(id,r.id)),costs=Object.create(null);
  for(let i=0;i<rolls.length;i++){
   const unitCost=rolls[i]?.unitCost;if(unitCost==null||String(unitCost).trim()==="")fail("opening_unit_cost_required");
   const c=planOpeningRollCost({quantity:plan.rolls[i].open,unitCost});
   costs[plan.rolls[i].id]=Object.freeze({quantity:c.quantity,remainingCostValue:c.remainingCostValue,averageUnitCost:c.averageUnitCost,revision:c.revision});
  }
  return api.runTransaction(db,async tx=>{
   const refs=[mRef,cRef,...rRefs],snaps=await Promise.all(refs.map(r=>tx.get(r)));
   if(snaps.some(s=>s.exists()))fail("opening_material_or_roll_already_exists");
   tx.set(mRef,plan.material);
   for(let i=0;i<rRefs.length;i++)tx.set(rRefs[i],plan.rolls[i]);
   tx.set(cRef,{materialId:id,rolls:costs,updatedAt:api.serverTimestamp(),updatedBy:session.uid});
   return Object.freeze({materialId:id,rollIds:Object.freeze(plan.rolls.map(r=>r.id)),totalOpeningQuantity:plan.material.open});
  });
 }
 return Object.freeze({createOpeningStocktake});
}
