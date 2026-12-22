(function(root,factory){
  var api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeeStockOperation=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";

  function fail(code,message){var e=new Error(message);e.code=code;return e;}
  function validInput(input){
    if(!input||!input.db||!input.sdk)throw fail("invalid-arguments","Firestore SDK and database are required.");
    ["workspaceId","itemId","rollId","eventId","actorUid","kind"].forEach(function(k){
      if(!String(input[k]||"").trim())throw fail("invalid-arguments",k+" is required.");
    });
    var delta=Number(input.quantityDelta);
    if(!Number.isFinite(delta)||delta===0)throw fail("invalid-quantity","A non-zero quantity delta is required.");
    if(["in","purchase"].indexOf(input.kind)>=0&&delta<=0)throw fail("invalid-quantity","Incoming quantity must be positive.");
    if(["out","sale"].indexOf(input.kind)>=0&&delta>=0)throw fail("invalid-quantity","Outgoing quantity must be negative.");
    if(["in","out","adjustment","sale","purchase"].indexOf(input.kind)<0)throw fail("invalid-kind","Unsupported stock operation.");
    return delta;
  }

  function sameOperation(existing,input,delta){
    return existing
      && existing.itemId===String(input.itemId)
      && existing.rollId===String(input.rollId)
      && existing.kind===input.kind
      && Number(existing.quantityDelta)===delta
      && existing.actorUid===String(input.actorUid);
  }

  function apply(input){
    var delta=validInput(input),sdk=input.sdk;
    var rollRef=sdk.doc(input.db,"workspaces",input.workspaceId,"inventory",input.itemId,"rolls",input.rollId);
    var eventRef=sdk.doc(input.db,"workspaces",input.workspaceId,"stockEvents",input.eventId);
    return sdk.runTransaction(input.db,async function(tx){
      var eventSnap=await tx.get(eventRef);
      if(eventSnap.exists()){
        if(sameOperation(eventSnap.data(),input,delta))return {status:"already-applied",eventId:String(input.eventId)};
        throw fail("operation-id-conflict","This operation ID is already used by a different stock change.");
      }
      var rollSnap=await tx.get(rollRef);
      if(!rollSnap.exists())throw fail("roll-not-found","The selected roll no longer exists.");
      var roll=rollSnap.data(),before=Number(roll.quantity);
      if(!Number.isFinite(before)||before<0)throw fail("invalid-stock","The current roll balance is invalid.");
      var after=before+delta;
      if(after<0)throw fail("insufficient-stock","The operation would make the roll balance negative.");
      var event={
        itemId:String(input.itemId),
        rollId:String(input.rollId),
        kind:String(input.kind),
        quantityDelta:delta,
        occurredAt:sdk.serverTimestamp(),
        actorUid:String(input.actorUid)
      };
      if(input.note)event.note=String(input.note);
      tx.update(rollRef,{
        quantity:after,
        updatedAt:sdk.serverTimestamp(),
        updatedBy:String(input.actorUid),
        lastEventId:String(input.eventId)
      });
      tx.set(eventRef,event);
      return {status:"applied",eventId:String(input.eventId),previousQuantity:before,newQuantity:after};
    });
  }

  return {apply:apply};
});
