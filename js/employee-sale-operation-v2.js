(function(root,factory){
  var api=factory(typeof require==="function"?require("./employee-sale-operation.js"):root.KhushfaEmployeeSaleOperation);
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeeSaleOperationV2=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(base){
  "use strict";
  function fail(code,message){var e=new Error(message);e.code=code;return e;}
  function apply(input){
    if(!base||typeof base.prepare!=="function")throw fail("missing-v1-normalizer","The shared sale input normalizer is unavailable.");
    var p=base.prepare(input),sdk=input.sdk,db=input.db;
    var receiptRef=sdk.doc(db,"workspaces",p.workspaceId,"operationReceipts",p.operationId);
    var saleRef=sdk.doc(db,"workspaces",p.workspaceId,"sales",p.saleId);
    var rollRefs=p.rolls.map(function(roll){
      return {roll:roll,ref:sdk.doc(db,"workspaces",p.workspaceId,"inventory",roll.itemId,"rolls",roll.rollId)};
    });
    return sdk.runTransaction(db,async function(tx){
      var receiptSnap=await tx.get(receiptRef);
      if(receiptSnap.exists()){
        var prior=receiptSnap.data();
        if(prior.operationId===p.operationId&&prior.actorUid===p.actorUid&&prior.payloadHash===p.payloadHash&&prior.saleId===p.saleId)
          return {status:"already-applied",saleId:p.saleId,operationId:p.operationId};
        throw fail("operation-id-conflict","This operation ID is already assigned to a different invoice.");
      }
      var reads=await Promise.all(rollRefs.map(function(x){return tx.get(x.ref);}));
      for(var i=0;i<reads.length;i++){
        if(!reads[i].exists())throw fail("roll-not-found","A selected roll no longer exists.");
        var current=Number(reads[i].data().quantity),next=current-p.rolls[i].quantity;
        if(!Number.isFinite(current)||current<0)throw fail("invalid-stock","A roll has an invalid current balance.");
        if(next< -0.0001)throw fail("insufficient-stock","A roll no longer has enough quantity.");
      }
      var createdAt=sdk.serverTimestamp();
      var lines=p.lines.map(function(line){
        var out={lineId:line.lineId,itemName:line.itemName,quantity:line.quantity,
          unitPrice:line.unitPrice,lineTotal:line.lineTotal,external:line.external};
        if(!line.external){out.itemId=line.itemId;out.rollId=line.rollId;}
        return out;
      });
      var stockChanges=p.rolls.map(function(roll){
        return {itemId:roll.itemId,rollId:roll.rollId,quantityDelta:-roll.quantity};
      });
      var saleDoc={
        schemaVersion:2,saleNo:p.saleNo,date:p.date,kind:p.kind,
        customerName:p.customerName,customerPhone:p.customerPhone,note:p.note,
        gross:p.gross,discount:p.discount,paid:p.paid,total:p.total,
        actorUid:p.actorUid,createdAt:createdAt,
        operationId:p.operationId,payloadHash:p.payloadHash,
        lineCount:lines.length,lines:lines,stockChanges:stockChanges
      };
      // V2 has one canonical sale document, one small retry receipt, and one update per affected roll.
      // No separate sale stock-event document is written.
      tx.set(saleRef,saleDoc);
      rollRefs.forEach(function(entry,index){
        var before=Number(reads[index].data().quantity);
        var after=Math.round((before-entry.roll.quantity+Number.EPSILON)*100)/100;
        tx.update(entry.ref,{
          quantity:Math.max(0,after),updatedAt:createdAt,
          updatedBy:p.actorUid,lastOperationId:p.saleId
        });
      });
      tx.set(receiptRef,{
        schemaVersion:2,operationId:p.operationId,saleId:p.saleId,actorUid:p.actorUid,
        payloadHash:p.payloadHash,createdAt:createdAt,lineCount:lines.length
      });
      return {status:"applied",saleId:p.saleId,operationId:p.operationId,
        total:p.total,lines:lines.length,rolls:stockChanges.length};
    });
  }
  return {apply:apply,prepare:base&&base.prepare};
});
