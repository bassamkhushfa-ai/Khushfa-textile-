(function(root,factory){
  var api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeePurchaseOperation=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  function fail(code,message){var e=new Error(message);e.code=code;return e;}
  function id(v,name){var s=String(v==null?"":v);if(!/^[A-Za-z0-9_-]{1,100}$/.test(s))throw fail("invalid-"+name,name+" is invalid.");return s;}
  function positive(v,name,zero){var n=Number(v);if(!Number.isFinite(n)||(zero?n<0:n<=0))throw fail("invalid-"+name,name+" is invalid.");return n;}
  function round2(n){return Math.round((n+Number.EPSILON)*100)/100;}
  function hash(v){var s=JSON.stringify(v),h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
  function prepare(input){
    if(!input||!input.db||!input.sdk)throw fail("invalid-arguments","Firestore SDK and database are required.");
    var workspaceId=id(input.workspaceId,"workspace-id"),purchaseId=id(input.purchaseId,"purchase-id"),operationId=id(input.operationId,"operation-id"),actorUid=String(input.actorUid||"").trim();
    if(!actorUid)throw fail("invalid-actor","Authenticated employee UID is required.");
    var src=input.purchase||{},srcLines=Array.isArray(src.lines)?src.lines:[];
    if(!srcLines.length||srcLines.length>8)throw fail("invalid-lines","A purchase must contain 1 to 8 lines.");
    var lines=[],rolls={},seen={},gross=0;
    srcLines.forEach(function(line,i){
      var lineId=id(line.lineId||("line_"+(i+1)),"line-id");
      if(seen[lineId])throw fail("duplicate-line-id","Purchase line IDs must be unique.");seen[lineId]=true;
      var itemId=id(line.itemId,"item-id"),rollId=id(line.rollId,"roll-id");
      var quantity=positive(line.quantity,"quantity",false),unitCost=positive(line.unitCost,"unit-cost",true);
      var itemName=String(line.itemName||"").trim(),warehouse=String(line.warehouse||"").trim();
      if(!itemName||!warehouse)throw fail("invalid-line","Each line needs an item name and warehouse.");
      var lineTotal=round2(quantity*unitCost);gross=round2(gross+lineTotal);
      var key=itemId+"|"+rollId;
      if(!rolls[key])rolls[key]={itemId:itemId,rollId:rollId,quantity:0,lineIds:[]};
      rolls[key].quantity=round2(rolls[key].quantity+quantity);rolls[key].lineIds.push(lineId);
      lines.push({lineId:lineId,itemId:itemId,rollId:rollId,itemName:itemName,quantity:quantity,unitCost:unitCost,warehouse:warehouse,lineTotal:lineTotal});
    });
    var keys=Object.keys(rolls).sort();
    keys.forEach(function(k,i){rolls[k].eventId="purchase_"+operationId+"_"+(i+1);});
    lines.forEach(function(l){l.eventId=rolls[l.itemId+"|"+l.rollId].eventId;});
    var invoiceNo=String(src.invoiceNo||"").trim(),supplier=String(src.supplier||"").trim(),date=String(src.date||"").trim();
    if(!invoiceNo||!supplier||!date)throw fail("invalid-header","Invoice number, supplier and date are required.");
    var payload={purchaseId:purchaseId,operationId:operationId,actorUid:actorUid,invoiceNo:invoiceNo,supplier:supplier,date:date,note:String(src.note||"").trim(),lines:lines};
    return {workspaceId:workspaceId,purchaseId:purchaseId,operationId:operationId,actorUid:actorUid,invoiceNo:invoiceNo,supplier:supplier,date:date,note:payload.note,lines:lines,rolls:keys.map(function(k){return rolls[k];}) ,payloadHash:hash(payload)};
  }
  function apply(input){
    var p=prepare(input),sdk=input.sdk,db=input.db;
    var receiptRef=sdk.doc(db,"workspaces",p.workspaceId,"operationReceipts",p.operationId);
    var purchaseRef=sdk.doc(db,"workspaces",p.workspaceId,"purchaseIntake",p.purchaseId);
    var lineRefs=p.lines.map(function(l){return {line:l,ref:sdk.doc(db,"workspaces",p.workspaceId,"purchaseIntake",p.purchaseId,"lines",l.lineId)};});
    var rollRefs=p.rolls.map(function(r){return {roll:r,ref:sdk.doc(db,"workspaces",p.workspaceId,"inventory",r.itemId,"rolls",r.rollId)};});
    var eventRefs=p.rolls.map(function(r){return {roll:r,ref:sdk.doc(db,"workspaces",p.workspaceId,"stockEvents",r.eventId)};});
    return sdk.runTransaction(db,async function(tx){
      var receipt=await tx.get(receiptRef);
      if(receipt.exists()){
        var old=receipt.data();
        if(old.operationId===p.operationId&&old.purchaseId===p.purchaseId&&old.actorUid===p.actorUid&&old.payloadHash===p.payloadHash)return {status:"already-applied",purchaseId:p.purchaseId,operationId:p.operationId};
        throw fail("operation-id-conflict","This operation ID is already assigned to another purchase.");
      }
      var existing=await tx.get(purchaseRef);
      if(existing.exists())throw fail("purchase-id-conflict","This purchase invoice ID already exists.");
      var rollSnaps=await Promise.all(rollRefs.map(function(x){return tx.get(x.ref);}));
      var eventSnaps=await Promise.all(eventRefs.map(function(x){return tx.get(x.ref);}));
      var lineSnaps=await Promise.all(lineRefs.map(function(x){return tx.get(x.ref);}));
      for(var i=0;i<rollSnaps.length;i++){
        if(!rollSnaps[i].exists())throw fail("roll-not-found","A selected roll does not exist. New rolls must first be created by the owner.");
        var rollData=rollSnaps[i].data(),q=Number(rollData.quantity);
        if(!Number.isFinite(q)||q<0)throw fail("invalid-stock","A roll has an invalid balance.");
        if(eventSnaps[i].exists())throw fail("event-id-conflict","A stock event ID is already in use.");
        var matchingLines=p.lines.filter(function(line){return line.itemId===p.rolls[i].itemId&&line.rollId===p.rolls[i].rollId;});
        if(matchingLines.some(function(line){return String(line.warehouse)!==String(rollData.warehouse);}))
          throw fail("warehouse-mismatch","The purchase line warehouse must match the selected roll warehouse.");
      }
      for(var j=0;j<lineSnaps.length;j++)if(lineSnaps[j].exists())throw fail("line-id-conflict","A purchase line ID is already in use.");
      var now=sdk.serverTimestamp(),eventIds=p.rolls.map(function(r){return r.eventId;}),lineIds=p.lines.map(function(l){return l.lineId;});
      tx.set(purchaseRef,{invoiceNo:p.invoiceNo,supplier:p.supplier,date:p.date,note:p.note,actorUid:p.actorUid,createdAt:now,operationId:p.operationId,payloadHash:p.payloadHash,lineIds:lineIds,eventIds:eventIds,lineCount:p.lines.length});
      p.lines.forEach(function(l,i){tx.set(lineRefs[i].ref,{itemId:l.itemId,rollId:l.rollId,itemName:l.itemName,quantity:l.quantity,unitCost:l.unitCost,warehouse:l.warehouse,actorUid:p.actorUid,eventId:l.eventId});});
      p.rolls.forEach(function(r,i){
        var before=Number(rollSnaps[i].data().quantity);
        tx.update(rollRefs[i].ref,{quantity:round2(before+r.quantity),updatedAt:now,updatedBy:p.actorUid,lastEventId:r.eventId});
        tx.set(eventRefs[i].ref,{itemId:r.itemId,rollId:r.rollId,kind:"purchase",quantityDelta:r.quantity,occurredAt:now,actorUid:p.actorUid,purchaseId:p.purchaseId,lineIds:r.lineIds});
      });
      tx.set(receiptRef,{operationId:p.operationId,purchaseId:p.purchaseId,actorUid:p.actorUid,payloadHash:p.payloadHash,createdAt:now,lineCount:p.lines.length});
      return {status:"applied",purchaseId:p.purchaseId,operationId:p.operationId,lines:p.lines.length,rolls:p.rolls.length};
    });
  }
  return {prepare:prepare,apply:apply};
});
