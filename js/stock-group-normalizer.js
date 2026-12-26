'use strict';

/*
 * Consolidate the reserved external-order stock group without losing links.
 * Only groups named "order" (case/whitespace insensitive) are eligible.
 */
(function(root){
  function normalizeOrderGroups(state){
    state=state||{};
    var groups=state.groups,materials=state.materials,purchases=state.purchases,sales=state.sales;
    if(!Array.isArray(groups)||!Array.isArray(materials)||!Array.isArray(purchases)||!Array.isArray(sales)){
      throw new Error('STOCK_GROUP_NORMALIZER_COLLECTIONS_REQUIRED');
    }
    function isOrder(group){
      return !!group&&String(group.name||'').replace(/\s+/g,'').toLowerCase()==='order';
    }
    var canonical=null,removedIds=[],seenIds=new Set(),kept=[];
    groups.forEach(function(group){
      if(!group||group.id==null||String(group.id).trim()===''){
        kept.push(group);return;
      }
      var id=String(group.id);
      if(isOrder(group)){
        if(!canonical){canonical=group;kept.push(group);seenIds.add(id);return;}
        var canonicalId=String(canonical.id);
        if(id!==canonicalId)removedIds.push(id);
        // Repeated IDs are also redundant; keep the first record.
        return;
      }
      if(seenIds.has(id)) { kept.push(group); return; }
      seenIds.add(id);kept.push(group);
    });
    var groupChanged=kept.length!==groups.length;
    if(groupChanged){groups.splice.apply(groups,[0,groups.length].concat(kept));}
    var removed=new Set(removedIds),canonicalId=canonical?String(canonical.id):null;
    var materialChanged=false,purchaseChanged=false,saleChanged=false;
    if(canonicalId&&removed.size){
      materials.forEach(function(material){
        if(material&&removed.has(String(material.gid))){material.gid=canonical.id;materialChanged=true;}
      });
      purchases.forEach(function(purchase){
        (purchase&&Array.isArray(purchase.lines)?purchase.lines:[]).forEach(function(line){
          if(line&&removed.has(String(line.gid))){line.gid=canonical.id;purchaseChanged=true;}
        });
      });
      sales.forEach(function(sale){
        (sale&&Array.isArray(sale.lines)?sale.lines:[]).forEach(function(line){
          if(line&&removed.has(String(line.gid))){line.gid=canonical.id;saleChanged=true;}
        });
      });
    }
    return Object.freeze({
      canonicalId:canonical?canonical.id:null,
      removedGroupIds:Object.freeze(removedIds.slice()),
      groupsChanged:groupChanged,
      materialsChanged:materialChanged,
      purchasesChanged:purchaseChanged,
      salesChanged:saleChanged,
      changed:groupChanged||materialChanged||purchaseChanged||saleChanged
    });
  }
  var api=Object.freeze({normalizeOrderGroups:normalizeOrderGroups});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root)root.KhushfaStockGroups=api;
})(typeof window!=='undefined'?window:null);
