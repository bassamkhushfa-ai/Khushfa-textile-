/* Khushfa inventory balance calculations. Keeps original roll IDs and stock rules. */
(function(root){
  "use strict";
  function create(deps){
    var materials=deps.materials,movements=deps.movements,sales=deps.sales;
    var round2=deps.round2,toNumber=deps.toNumber;
    function parseQuantity(v){
      var s=String(v==null?"":v).trim()
        .replace(/[٠-٩۰-۹]/g,function(d){var n=d.charCodeAt(0);return String(n>=0x06F0?n-0x06F0:n-0x0660);})
        .replace(/٫/g,".").replace(/,/g,".");
      var n=parseFloat(s);return isFinite(n)?n:0;
    }
    function rollStockMap(except){
      var mp={};
      materials.forEach(function(m){(m.rolls||[]).forEach(function(r){mp[m.id+"|"+r.id]=parseQuantity(r.open);});});
      movements.forEach(function(v){var k=v.mid+"|"+(v.rid||"");if(!(k in mp))return;var n=parseQuantity(v.q);mp[k]+=(v.t==="out"?-n:n);});
      sales.forEach(function(s){if(s.void||(except&&s.id===except))return;(s.lines||[]).forEach(function(l){var k=l.mid+"|"+(l.rid||"");if(k in mp)mp[k]-=parseQuantity(l.q);});});
      Object.keys(mp).forEach(function(k){mp[k]=round2(mp[k]);});
      return mp;
    }
    function stockMap(except){
      var rp=rollStockMap(except),mp={};
      materials.forEach(function(m){mp[m.id]=0;(m.rolls||[]).forEach(function(r){mp[m.id]+=Math.max(0,toNumber(rp[m.id+"|"+r.id]));});mp[m.id]=round2(mp[m.id]);});
      return mp;
    }
    function isLow(material,balances){return !material.external&&balances[material.id]<=toNumber(material.min);}
    return {parseQuantity:parseQuantity,rollStockMap:rollStockMap,stockMap:stockMap,isLow:isLow};
  }
  root.KhushfaInventory=create;
})(window);
