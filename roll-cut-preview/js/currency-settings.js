/* Khushfa currency settings: prices remain stored in USD; display uses SYP. */
(function(root){
  "use strict";
  var KEY="khushfa-stock-usd-syp-rate",DEFAULT_RATE=150;
  function create(deps){
    var storage=deps.storage,parseNumber=deps.parseNumber,toNumber=deps.toNumber,round2=deps.round2;
    function rate(){
      var n=parseNumber(storage.getItem(KEY));
      return n>0?n:DEFAULT_RATE;
    }
    function setRate(value){
      var n=parseNumber(value);
      if(!(n>0))return false;
      storage.setItem(KEY,String(n));
      return true;
    }
    function usdToSyp(value){return round2(toNumber(value)*rate());}
    return {key:KEY,defaultRate:DEFAULT_RATE,rate:rate,setRate:setRate,usdToSyp:usdToSyp};
  }
  root.KhushfaCurrency=create;
})(window);
