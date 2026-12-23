(function(root,factory){
  var api=factory(root);
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeeWorkspaceRepository=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(root){
  "use strict";

  function fail(code,message){var e=new Error(message);e.code=code;return e;}
  function required(value,name){
    var s=String(value==null?"":value).trim();
    if(!s)throw fail("invalid-"+name,name+" is required.");
    return s;
  }
  function cleanItem(id,data){
    return {
      id:String(id),
      name:String(data.name||""),
      groupId:String(data.groupId||""),
      sku:String(data.sku||""),
      wholesalePrice:String(data.wholesalePrice==null?"":data.wholesalePrice),
      retailPrice:String(data.retailPrice==null?"":data.retailPrice),
      rolls:[]
    };
  }
  function cleanRoll(id,data){
    return {
      id:String(id),
      name:String(data.name||""),
      warehouse:String(data.warehouse||"1"),
      quantity:Math.max(0,Number(data.quantity)||0),
      updatedAt:data.updatedAt||null,
      updatedBy:String(data.updatedBy||"")
    };
  }

  function create(input){
    if(!input||!input.db||!input.sdk)throw fail("invalid-arguments","Firestore SDK and database are required.");
    var sdk=input.sdk,db=input.db;
    var stockOperation=input.stockOperation||(root.KhushfaEmployeeStockOperation);
    var saleOperation=input.saleOperation||(root.KhushfaEmployeeSaleOperation);
    var workspaceId=required(input.workspaceId,"workspace-id");
    var uid=required(input.uid,"uid");
    if(!sdk.collection||!sdk.doc||!sdk.onSnapshot)throw fail("invalid-sdk","Firestore collection, doc and onSnapshot are required.");
    var disposed=false,itemUnsub=null,rollUnsubs={},generation=0;
    var items={};

    function emit(onChange){
      if(disposed)return;
      var result=Object.keys(items).map(function(k){
        var item=items[k];
        return {id:item.id,name:item.name,groupId:item.groupId,sku:item.sku,wholesalePrice:item.wholesalePrice,retailPrice:item.retailPrice,rolls:item.rolls.slice()};
      });
      onChange(result);
    }
    function stopRoll(itemId){
      if(rollUnsubs[itemId]){rollUnsubs[itemId]();delete rollUnsubs[itemId];}
    }
    function watchRolls(itemId,onChange,onError){
      stopRoll(itemId);
      var ref=sdk.collection(db,"workspaces",workspaceId,"inventory",itemId,"rolls");
      rollUnsubs[itemId]=sdk.onSnapshot(ref,function(snapshot){
        if(disposed||!items[itemId])return;
        var rows=[];
        snapshot.forEach(function(doc){
          var data=doc.data()||{};
          rows.push(cleanRoll(doc.id,data));
        });
        items[itemId].rolls=rows;
        emit(onChange);
      },function(error){if(onError)onError(error);});
    }
    function watchInventory(onChange,onError){
      if(typeof onChange!=="function")throw fail("invalid-callback","onChange callback is required.");
      if(disposed)throw fail("disposed","Repository has been disposed.");
      if(itemUnsub)itemUnsub();
      Object.keys(rollUnsubs).forEach(stopRoll);
      items={};
      var current=++generation;
      var ref=sdk.collection(db,"workspaces",workspaceId,"inventory");
      itemUnsub=sdk.onSnapshot(ref,function(snapshot){
        if(disposed||current!==generation)return;
        var incoming={};
        snapshot.forEach(function(doc){
          incoming[doc.id]=cleanItem(doc.id,doc.data()||{});
        if(items[doc.id])incoming[doc.id].rolls=items[doc.id].rolls.slice();
        });
        Object.keys(items).forEach(function(id){
          if(!incoming[id])stopRoll(id);
        });
        var changed=Object.keys(incoming).filter(function(id){return !items[id];});
        items=incoming;
        changed.forEach(function(id){watchRolls(id,onChange,onError);});
        emit(onChange);
      },function(error){if(onError)onError(error);});
      return function(){
        if(current!==generation)return;
        if(itemUnsub){itemUnsub();itemUnsub=null;}
        Object.keys(rollUnsubs).forEach(stopRoll);
        items={};
      };
    }
    function receiveStock(operation){
      if(disposed)throw fail("disposed","Repository has been disposed.");
      if(!stockOperation||typeof stockOperation.apply!=="function")throw fail("stock-adapter-unavailable","The stock transaction adapter is not loaded.");
      return stockOperation.apply(Object.assign({},operation,{
        db:db,sdk:sdk,workspaceId:workspaceId,actorUid:uid
      }));
    }
    function createSale(operation){
      if(disposed)throw fail("disposed","Repository has been disposed.");
      if(!saleOperation||typeof saleOperation.apply!=="function")throw fail("sale-adapter-unavailable","The sale transaction adapter is not loaded.");
      return saleOperation.apply(Object.assign({},operation,{
        db:db,sdk:sdk,workspaceId:workspaceId,actorUid:uid
      }));
    }
    function dispose(){
      disposed=true;generation++;
      if(itemUnsub){itemUnsub();itemUnsub=null;}
      Object.keys(rollUnsubs).forEach(stopRoll);
      items={};
    }
    return {
      workspaceId:workspaceId,uid:uid,
      watchInventory:watchInventory,
      receiveStock:receiveStock,
      createSale:createSale,
      dispose:dispose
    };
  }
  return {create:create};
});
