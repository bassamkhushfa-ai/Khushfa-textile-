(function(root,factory){
  var api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeeProjections=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";

  function text(value){return value==null?"":String(value);}
  function number(value){
    var n=Number(value);
    return Number.isFinite(n)?n:0;
  }
  function balanceKey(materialId,rollId){return String(materialId)+"|"+String(rollId);}

  // These are intentionally explicit allowlists. Never spread/copy legacy
  // material or roll objects into employee-readable Firestore documents.
  function inventoryItem(material,updatedAt){
    if(!material||material.external)return null;
    return {
      id:text(material.id),
      data:{
        name:text(material.name),
        groupId:text(material.gid),
        sku:text(material.num),
        wholesalePrice:text(material.ws),
        retailPrice:text(material.rt),
        updatedAt:updatedAt==null?null:updatedAt
      }
    };
  }

  function rollDocuments(material,balances,actorUid,updatedAt){
    if(!material||material.external)return [];
    return (Array.isArray(material.rolls)?material.rolls:[]).filter(Boolean).map(function(roll){
      return {
        id:text(roll.id),
        data:{
          name:text(roll.name),
          warehouse:text(roll.warehouse||material.warehouse||"1"),
          quantity:Math.max(0,number(balances[balanceKey(material.id,roll.id)])),
          updatedAt:updatedAt==null?null:updatedAt,
          updatedBy:text(actorUid)
        }
      };
    });
  }

  function build(materials,balances,actorUid,updatedAt){
    balances=balances||{};
    var items=[],rolls=[];
    (Array.isArray(materials)?materials:[]).forEach(function(material){
      var item=inventoryItem(material,updatedAt);
      if(!item)return;
      items.push(item);
      rollDocuments(material,balances,actorUid,updatedAt).forEach(function(roll){
        rolls.push({itemId:item.id,id:roll.id,data:roll.data});
      });
    });
    return {items:items,rolls:rolls};
  }

  return {inventoryItem:inventoryItem,rollDocuments:rollDocuments,build:build};
});
