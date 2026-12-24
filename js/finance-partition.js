/* KHUSHFA finance partition helpers.
   Pure transformations only: this file is intentionally not loaded by the app yet.
   Do not wire it into production until role-aware sync and emulator tests are complete. */
(function(root){
  "use strict";
  var VERSION=1;
  function copy(value){return value==null?value:JSON.parse(JSON.stringify(value));}
  function takeFields(obj,keys){var out={};keys.forEach(function(k){if(obj&&Object.prototype.hasOwnProperty.call(obj,k))out[k]=copy(obj[k]);});return out;}
  function restoreFields(target,fields){Object.keys(fields||{}).forEach(function(k){target[k]=copy(fields[k]);});return target;}
  var SALE_KEYS=["c","buy","cost","costUsd","unitCost","purchaseCost","purchasePrice","profit","profitUsd","margin","grossProfit","netProfit"];
  var MATERIAL_KEYS=["buy","cost","costUsd","purchaseCost","purchasePrice","profit","profitUsd","margin"];
  function lineKey(line,index){
    if(line&&line.id!=null&&String(line.id)!=="")return "line:"+String(line.id);
    return "legacy:"+String(line&&line.mid||"")+":"+String(line&&line.rid||"")+":"+String(index);
  }
  function splitSale(sale){
    var pub=copy(sale||{}),finance={schemaVersion:VERSION,saleId:String((sale&&sale.id)||""),fields:takeFields(sale,["cost","costUsd","profit","profitUsd","purchaseCost","purchaseTotal","margin","grossProfit","netProfit"]),lines:[]};
    pub.lines=(Array.isArray(pub.lines)?pub.lines:[]).map(function(line,index){
      var out=copy(line||{}),key=lineKey(line,index);
      finance.lines.push({key:key,c:line&&line.c!=null?String(line.c):"",external:!!(line&&line.external)});
      ["c","buy","cost","costUsd","unitCost","purchaseCost","purchasePrice","profit","profitUsd","margin"].forEach(function(k){delete out[k];});
      return out;
    });
    /* A public invoice must not leak cost/profit through unexpected legacy fields. */
    ["c","buy","cost","costUsd","unitCost","purchaseCost","purchasePrice","purchaseTotal","profit","profitUsd","margin","grossProfit","netProfit"].forEach(function(k){delete pub[k];});
    return {publicInvoice:pub,privateFinance:finance};
  }
  function mergeSale(publicInvoice,finance){
    var out=copy(publicInvoice||{}),by={};
    (finance&&Array.isArray(finance.lines)?finance.lines:[]).forEach(function(line){if(line&&line.key)by[line.key]=line;});
    out.lines=(Array.isArray(out.lines)?out.lines:[]).map(function(line,index){
      var x=copy(line||{}),f=by[lineKey(line,index)];
      if(f&&f.c!=="")x.c=String(f.c);
      return x;
    });
    return out;
  }
  function splitMaterial(material){
    var pub=copy(material||{}),finance={schemaVersion:VERSION,materialId:String((material&&material.id)||""),fields:takeFields(material,MATERIAL_KEYS),buy:material&&material.buy!=null?String(material.buy):"",rolls:[]};
    MATERIAL_KEYS.forEach(function(k){delete pub[k];});
    pub.rolls=(Array.isArray(pub.rolls)?pub.rolls:[]).map(function(roll){
      var out=copy(roll||{}),id=String((roll&&roll.id)||"");
      finance.rolls.push({rollId:id,buy:roll&&roll.buy!=null?String(roll.buy):""});
      ["buy","cost","costUsd","purchaseCost","purchasePrice","profit","profitUsd","margin"].forEach(function(k){delete out[k];});
      return out;
    });
    return {publicMaterial:pub,privateFinance:finance};
  }
  function mergeMaterial(publicMaterial,finance){
    var out=copy(publicMaterial||{}),by={};
    (finance&&Array.isArray(finance.rolls)?finance.rolls:[]).forEach(function(roll){if(roll)by[String(roll.rollId||"")]=roll;});
    if(finance&&finance.buy!=="")out.buy=String(finance.buy);
    out.rolls=(Array.isArray(out.rolls)?out.rolls:[]).map(function(roll){
      var x=copy(roll||{}),f=by[String(roll&&roll.id||"")];
      if(f&&f.buy!=="")x.buy=String(f.buy);
      return x;
    });
    return out;
  }
  root.KSFinancePartition=Object.freeze({
    version:VERSION,
    lineKey:lineKey,
    splitSale:splitSale,
    mergeSale:mergeSale,
    splitMaterial:splitMaterial,
    mergeMaterial:mergeMaterial
  });
})(typeof window!=="undefined"?window:this);
