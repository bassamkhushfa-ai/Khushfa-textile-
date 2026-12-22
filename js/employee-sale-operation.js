(function(root,factory){
  var api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeeSaleOperation=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";

  function fail(code,message){var e=new Error(message);e.code=code;return e;}
  function id(value,name){
    var s=String(value==null?"":value);
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(s))throw fail("invalid-"+name,name+" must use letters, numbers, _ or -.");
    return s;
  }
  function num(value,name,allowZero){
    var n=Number(value);
    if(!Number.isFinite(n)||(allowZero?n<0:n<=0))throw fail("invalid-"+name,name+" is invalid.");
    return n;
  }
  function round2(n){return Math.round((n+Number.EPSILON)*100)/100;}
  function hash(value){
    var s=JSON.stringify(value),h=2166136261;
    for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
    return (h>>>0).toString(36);
  }
  function prepare(input){
    if(!input||!input.db||!input.sdk)throw fail("invalid-arguments","Firestore SDK and database are required.");
    var workspaceId=id(input.workspaceId,"workspace-id");
    var saleId=id(input.saleId,"sale-id");
    var operationId=id(input.operationId,"operation-id");
    var actorUid=String(input.actorUid||"").trim();
    if(!actorUid)throw fail("invalid-actor","Authenticated employee UID is required.");
    var source=input.sale||{},sourceLines=Array.isArray(source.lines)?source.lines:[];
    // Keep the first Rules-backed invoice protocol deliberately small.
    if(!sourceLines.length||sourceLines.length>4)throw fail("invalid-lines","A sale must contain between 1 and 4 lines.");
    if(["rt","ws"].indexOf(source.kind)<0)throw fail("invalid-kind","Sale kind must be rt or ws.");
    var lines=[],rolls={},gross=0,seenLineIds={};
    sourceLines.forEach(function(line,index){
      var quantity=num(line.quantity!=null?line.quantity:line.q,"quantity",false);
      var unitPrice=num(line.unitPrice!=null?line.unitPrice:line.p,"unit-price",true);
      var lineTotal=round2(quantity*unitPrice);
      if(line.lineTotal!=null&&Math.abs(Number(line.lineTotal)-lineTotal)>0.01)throw fail("invalid-line-total","Line total does not match quantity and unit price.");
      var external=!!line.external,itemId="",rollId="";
      if(!external){
        itemId=id(line.itemId!=null?line.itemId:line.mid,"item-id");
        rollId=id(line.rollId!=null?line.rollId:line.rid,"roll-id");
      }
      var lineId=id(line.lineId||("line_"+(index+1)),"line-id");
      if(seenLineIds[lineId])throw fail("duplicate-line-id","Sale line IDs must be unique within an invoice.");
      seenLineIds[lineId]=true;
      var clean={
        itemName:String(line.itemName||line.name||"").trim(),
        quantity:quantity,unitPrice:unitPrice,lineTotal:lineTotal,
        external:external,actorUid:actorUid,lineId:lineId
      };
      if(!clean.itemName)throw fail("invalid-item-name","Every sale line needs an item name.");
      if(!external){
        clean.itemId=itemId;clean.rollId=rollId;
        var key=itemId+"|"+rollId;
        if(!rolls[key])rolls[key]={itemId:itemId,rollId:rollId,quantity:0,lineIds:[]};
        rolls[key].quantity=round2(rolls[key].quantity+quantity);
        rolls[key].lineIds.push(lineId);
      }
      lines.push(clean);gross=round2(gross+lineTotal);
    });
    var discount=num(source.discount!=null?source.discount:source.disc||0,"discount",true);
    var paid=num(source.paid||0,"paid",true);
    if(discount>gross+0.0001)throw fail("invalid-discount","Discount cannot exceed the invoice gross total.");
    var total=round2(gross-discount);
    if(paid>total+0.0001)throw fail("invalid-paid","Paid amount cannot exceed the invoice total.");
    if(Math.abs(paid-total)>0.0001)throw fail("employee-credit-unavailable","Employee sales must be fully paid until the private customer-credit ledger is implemented.");
    var saleNo=String(source.saleNo!=null?source.saleNo:source.no||"").trim();
    if(!saleNo)throw fail("invalid-sale-number","Invoice number is required.");
    var date=String(source.date||source.d||"").trim();
    if(!date)throw fail("invalid-date","Invoice date is required.");
    var keys=Object.keys(rolls).sort();
    keys.forEach(function(key,index){rolls[key].eventId="sale_"+operationId+"_"+(index+1);});
    lines.forEach(function(line){
      if(!line.external)line.eventId=rolls[line.itemId+"|"+line.rollId].eventId;
    });
    var payload={
      saleId:saleId,operationId:operationId,actorUid:actorUid,
      saleNo:saleNo,date:date,kind:source.kind,
      customerName:String(source.customerName||source.cust||"").trim(),
      customerPhone:String(source.customerPhone||source.phone||"").trim(),
      gross:gross,discount:discount,paid:paid,total:total,
      note:String(source.note||"").trim(),
      lines:lines.map(function(line){
        var x={lineId:line.lineId,itemName:line.itemName,quantity:line.quantity,unitPrice:line.unitPrice,lineTotal:line.lineTotal,external:line.external};
        if(!line.external){x.itemId=line.itemId;x.rollId=line.rollId;x.eventId=line.eventId;}
        return x;
      })
    };
    return {
      workspaceId:workspaceId,saleId:saleId,operationId:operationId,actorUid:actorUid,
      saleNo:saleNo,date:date,kind:source.kind,
      customerName:payload.customerName,customerPhone:payload.customerPhone,
      gross:gross,discount:discount,paid:paid,total:total,note:payload.note,
      lines:lines,rolls:keys.map(function(key){return rolls[key];}),
      eventIds:keys.map(function(key){return rolls[key].eventId;}),
      payloadHash:hash(payload)
    };
  }

  function apply(input){
    var p=prepare(input),sdk=input.sdk,db=input.db;
    var receiptRef=sdk.doc(db,"workspaces",p.workspaceId,"operationReceipts",p.operationId);
    var saleRef=sdk.doc(db,"workspaces",p.workspaceId,"sales",p.saleId);
    var rollRefs=p.rolls.map(function(r){
      return {roll:r,ref:sdk.doc(db,"workspaces",p.workspaceId,"inventory",r.itemId,"rolls",r.rollId)};
    });
    var eventRefs=p.rolls.map(function(r){
      return {roll:r,ref:sdk.doc(db,"workspaces",p.workspaceId,"stockEvents",r.eventId)};
    });
    var lineRefs=p.lines.map(function(line){
      return {line:line,ref:sdk.doc(db,"workspaces",p.workspaceId,"sales",p.saleId,"lines",line.lineId)};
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
      var eventReads=await Promise.all(eventRefs.map(function(x){return tx.get(x.ref);}));
      for(var i=0;i<reads.length;i++){
        if(!reads[i].exists())throw fail("roll-not-found","A selected roll no longer exists.");
        var current=Number(reads[i].data().quantity),next=current-p.rolls[i].quantity;
        if(!Number.isFinite(current)||current<0)throw fail("invalid-stock","A roll has an invalid current balance.");
        if(next< -0.0001)throw fail("insufficient-stock","A roll no longer has enough quantity.");
        if(eventReads[i].exists())throw fail("event-id-conflict","A stock event ID is already in use.");
      }

      // Firestore Rules make sale, line, event, and receipt documents create-only
      // for employees. Existing sale/line IDs therefore fail the transaction
      // rather than being overwritten; the employee cannot read old invoices.
      var createdAt=sdk.serverTimestamp();
      var header={
        saleNo:p.saleNo,date:p.date,kind:p.kind,
        customerName:p.customerName,customerPhone:p.customerPhone,
        gross:p.gross,discount:p.discount,paid:p.paid,total:p.total,note:p.note,
        actorUid:p.actorUid,createdAt:createdAt,
        operationId:p.operationId,payloadHash:p.payloadHash,
        lineCount:p.lines.length,lineIds:p.lines.map(function(line){return line.lineId;}),
        eventIds:p.eventIds
      };
      tx.set(saleRef,header);
      p.lines.forEach(function(line,index){
        var data={
          itemName:line.itemName,quantity:line.quantity,
          unitPrice:line.unitPrice,lineTotal:line.lineTotal,
          external:line.external,actorUid:p.actorUid
        };
        if(!line.external){data.itemId=line.itemId;data.rollId=line.rollId;data.eventId=line.eventId;}
        tx.set(lineRefs[index].ref,data);
      });
      p.rolls.forEach(function(roll,index){
        var before=Number(reads[index].data().quantity),after=round2(before-roll.quantity);
        tx.update(rollRefs[index].ref,{
          quantity:Math.max(0,after),updatedAt:createdAt,
          updatedBy:p.actorUid,lastEventId:roll.eventId
        });
        tx.set(eventRefs[index].ref,{
          itemId:roll.itemId,rollId:roll.rollId,kind:"sale",
          quantityDelta:-roll.quantity,occurredAt:createdAt,
          actorUid:p.actorUid,saleId:p.saleId,
          operationId:p.operationId,lineIds:roll.lineIds
        });
      });
      tx.set(receiptRef,{
        operationId:p.operationId,saleId:p.saleId,
        actorUid:p.actorUid,payloadHash:p.payloadHash,
        createdAt:createdAt,lineCount:p.lines.length
      });
      return {status:"applied",saleId:p.saleId,operationId:p.operationId,total:p.total,lines:p.lines.length,rolls:p.rolls.length};
    });
  }

  return {apply:apply,prepare:prepare};
});
