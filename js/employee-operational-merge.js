'use strict';

/*
 * Reconciles employee-operational documents into a manager's legacy KAPP
 * snapshot while preserving manager-only finance fields from the old snapshot.
 * Pure transformation only; no reads, writes, or runtime wiring.
 */
function indexById(rows,label){
 if(!Array.isArray(rows))throw new Error('MERGE_COLLECTION_REQUIRED:'+label);
 const out=new Map();
 for(const row of rows){
  if(!row||row.id==null)throw new Error('MERGE_ID_REQUIRED:'+label);
  const id=String(row.id);
  if(out.has(id)){
   // Multi-tab snapshots can contain the same persisted record more than once.
   // Collapse only byte-for-byte equivalent JSON records; never choose between
   // conflicting copies because that could discard payments, lines or edits.
   if(JSON.stringify(out.get(id))===JSON.stringify(row))continue;
   throw new Error('MERGE_DUPLICATE_ID_CONFLICT:'+label+':'+id);
  }
  out.set(id,row);
 }
 return out;
}
function mergeRows(baseRows,updates,label){
 const base=indexById(baseRows,label),incoming=indexById(updates,label);
 for(const [id,row] of incoming){const old=base.get(id);base.set(id,old?{...old,...row}: {...row});}
 return Array.from(base.values());
}
function mergeSales(baseRows,updates){
 const base=indexById(baseRows,'sales'),incoming=indexById(updates,'sales');
 for(const [id,update] of incoming){
  const old=base.get(id);
  if(!old){base.set(id,{...update,lines:(update.lines||[]).map(x=>({...x}))});continue;}
  const oldLines=Array.isArray(old.lines)?old.lines:[];
  const nextLines=(update.lines||[]).map((line,index)=>{
   const prior=oldLines[index];
   if(!prior)return {...line};
   const sameMaterial=String(prior.mid||'')===String(line.mid||'')&&String(prior.rid||'')===String(line.rid||'');
   return sameMaterial?{...prior,...line,...(prior.c!=null?{c:prior.c}:{})}:{...line};
  });
  const priceEdits=[...(Array.isArray(old.priceEdits)?old.priceEdits:[])];
  for(const edit of (update.priceEdits||[])){
   const key=String(edit.at)+'|'+String(edit.lineIndex)+'|'+String(edit.oldPrice)+'|'+String(edit.newPrice);
   if(!priceEdits.some(x=>String(x.at)+'|'+String(x.lineIndex)+'|'+String(x.oldPrice)+'|'+String(x.newPrice)===key))priceEdits.push({...edit});
  }
  base.set(id,{...old,...update,paid:old.paid,lines:nextLines,priceEdits});
 }
 return Array.from(base.values());
}
function mergeInventory(baseRows,updates){
 const base=indexById(baseRows,'inventory'),incoming=indexById(updates,'inventory');
 for(const [id,update] of incoming){
  const old=base.get(id);
  if(!old){base.set(id,{...update,rolls:(update.rolls||[]).map(x=>({...x}))});continue;}
  const oldRolls=indexById(old.rolls||[],'rolls'),newRolls=indexById(update.rolls||[],'rolls');
  for(const [rid,roll] of newRolls){const prior=oldRolls.get(rid);oldRolls.set(rid,prior?{...prior,...roll,...(prior.buy!=null?{buy:prior.buy}:{})}:{...roll});}
  base.set(id,{...old,...update,...(old.buy!=null?{buy:old.buy}:{}),rolls:Array.from(oldRolls.values())});
 }
 return Array.from(base.values());
}
function mergeEmployeeOperationalDocuments(snapshot,documents){
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))throw new Error('MERGE_KAPP_SNAPSHOT_REQUIRED');
 if(!Array.isArray(documents))throw new Error('MERGE_DOCUMENTS_REQUIRED');
 const sales=new Map(),inventory=new Map(),movements=[];
 for(const item of documents){
  if(!item||typeof item.path!=='string'||!item.data||typeof item.data!=='object')throw new Error('MERGE_DOCUMENT_INVALID');
  const match=item.path.match(/^stores\/[^/]+\/(sales\/[^/]+(?:\/lines\/[^/]+|\/priceEdits\/[^/]+)?|inventory\/[^/]+(?:\/rolls\/[^/]+)?|movements\/[^/]+)$/);
  if(!match)continue;
  const rel=match[1],parts=rel.split('/');
  if(parts[0]==='sales'){
   const id=parts[1],entry=sales.get(id)||{header:null,lines:new Map(),priceEdits:[]};
   if(parts.length===2)entry.header=item.data;
   else if(parts[2]==='lines')entry.lines.set(parts[3],item.data);
   else if(parts[2]==='priceEdits')entry.priceEdits.push(item.data);
   sales.set(id,entry);
  }else if(parts[0]==='inventory'){
   const id=parts[1],entry=inventory.get(id)||{header:null,rolls:new Map()};
   if(parts.length===2)entry.header=item.data;else entry.rolls.set(parts[3],item.data);
   inventory.set(id,entry);
  }else movements.push(item.data);
 }
 let saleUpdates=[];
 for(const [id,entry] of sales){
  const existing=(snapshot.sal||[]).find(x=>String(x.id)===id);
  if(!entry.header&&!existing)continue;
  const lines=entry.lines.size
   ? Array.from(entry.lines.entries()).sort((a,b)=>a[0].localeCompare(b[0])).map(x=>x[1])
   : (existing&&Array.isArray(existing.lines)?existing.lines:[]);
  const history=[],seenHistory=new Set();
  for(const edit of [...(existing&&Array.isArray(existing.priceEdits)?existing.priceEdits:[]),...entry.priceEdits]){
   const key=String(edit.at)+'|'+String(edit.lineIndex)+'|'+String(edit.oldPrice)+'|'+String(edit.newPrice);
   if(!seenHistory.has(key)){seenHistory.add(key);history.push({...edit});}
  }
  saleUpdates.push({...existing,...(entry.header||{}),lines,priceEdits:history});
 }
 let inventoryUpdates=[];
 for(const [id,entry] of inventory){
  const existing=(snapshot.stk||[]).find(x=>String(x.id)===id);
  if(!entry.header&&!existing)continue;
  const rolls=entry.rolls.size?Array.from(entry.rolls.values()):(existing&&existing.rolls||[]);
  inventoryUpdates.push({...existing,...(entry.header||{}),rolls});
 }
 return Object.freeze({
  ...snapshot,
  sal:mergeSales(snapshot.sal||[],saleUpdates),
  stk:mergeInventory(snapshot.stk||[],inventoryUpdates),
  mov:mergeRows(snapshot.mov||[],movements,'movements')
 });
}
module.exports={mergeEmployeeOperationalDocuments,mergeSales,mergeInventory};
