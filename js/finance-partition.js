/* KHUSHFA finance partition helpers.
   Pure transformations only; intentionally not loaded by the production app. */
(function(root){
  "use strict";
  var VERSION=1;
  function copy(v){return v==null?v:JSON.parse(JSON.stringify(v));}
  function take(o,keys){var x={};keys.forEach(function(k){if(o&&Object.prototype.hasOwnProperty.call(o,k))x[k]=copy(o[k]);});return x;}
  function restore(o,fields){Object.keys(fields||{}).forEach(function(k){o[k]=copy(fields[k]);});return o;}
  var SALE_KEYS=["c","buy","cost","costUsd","unitCost","purchaseCost","purchasePrice","profit","profitUsd","margin","grossProfit","netProfit"];
  var SALE_TOP=["cost","costUsd","profit","profitUsd","purchaseCost","purchaseTotal","margin","grossProfit","netProfit"];
  var MAT_KEYS=["buy","cost","costUsd","purchaseCost","purchasePrice","profit","profitUsd","margin"];
  function lineKey(line,index){if(line&&line.id!=null&&String(line.id)!=="")return "line:"+String(line.id);return "legacy:"+String(line&&line.mid||"")+":"+String(line&&line.rid||"")+":"+String(index);}
  function splitSale(sale){
    var pub=copy(sale||{}),fin={schemaVersion:VERSION,saleId:String((sale&&sale.id)||""),fields:take(sale,SALE_TOP),lines:[]};
    pub.lines=(Array.isArray(pub.lines)?pub.lines:[]).map(function(line,index){
      var out=copy(line||{}),fields=take(line,SALE_KEYS);
      fin.lines.push({key:lineKey(line,index),c:line&&line.c!=null?String(line.c):"",fields:fields,external:!!(line&&line.external)});
      SALE_KEYS.forEach(function(k){delete out[k];});return out;
    });
    SALE_KEYS.concat(["purchaseTotal"]).forEach(function(k){delete pub[k];});
    return {publicInvoice:pub,privateFinance:fin};
  }
  function mergeSale(publicInvoice,finance){
    var out=copy(publicInvoice||{}),by={};
    (finance&&Array.isArray(finance.lines)?finance.lines:[]).forEach(function(x){if(x&&x.key)by[x.key]=x;});
    out.lines=(Array.isArray(out.lines)?out.lines:[]).map(function(line,index){
      var x=copy(line||{}),f=by[lineKey(line,index)];
      if(f){restore(x,f.fields);if(f.c!=="")x.c=String(f.c);}return x;
    });
    restore(out,finance&&finance.fields);return out;
  }
  function splitMaterial(material){
    var pub=copy(material||{}),fin={schemaVersion:VERSION,materialId:String((material&&material.id)||""),fields:take(material,MAT_KEYS),buy:material&&material.buy!=null?String(material.buy):"",rolls:[]};
    MAT_KEYS.forEach(function(k){delete pub[k];});
    pub.rolls=(Array.isArray(pub.rolls)?pub.rolls:[]).map(function(roll){
      var x=copy(roll||{});fin.rolls.push({rollId:String((roll&&roll.id)||""),buy:roll&&roll.buy!=null?String(roll.buy):"",fields:take(roll,MAT_KEYS)});
      MAT_KEYS.forEach(function(k){delete x[k];});return x;
    });
    return {publicMaterial:pub,privateFinance:fin};
  }
  function mergeMaterial(publicMaterial,finance){
    var out=copy(publicMaterial||{}),by={};
    (finance&&Array.isArray(finance.rolls)?finance.rolls:[]).forEach(function(x){if(x)by[String(x.rollId||"")]=x;});
    out.rolls=(Array.isArray(out.rolls)?out.rolls:[]).map(function(roll){
      var x=copy(roll||{}),f=by[String(roll&&roll.id||"")];
      if(f){restore(x,f.fields);if(f.buy!=="")x.buy=String(f.buy);}return x;
    });
    restore(out,finance&&finance.fields);return out;
  }
  root.KSFinancePartition=Object.freeze({version:VERSION,lineKey:lineKey,splitSale:splitSale,mergeSale:mergeSale,splitMaterial:splitMaterial,mergeMaterial:mergeMaterial});
})(typeof window!=="undefined"?window:this);
