/* Khushfa sales invoice totals and numbering. */
(function(root){
  "use strict";
  function create(deps){
    var sales=deps.sales,quantity=deps.quantity,linePrice=deps.linePrice;
    var round2=deps.round2,toNumber=deps.toNumber;
    function saleTotals(s){
      var gross=0;
      (s.lines||[]).forEach(function(line){
        if(line.awaitingAllocation)return;
        gross+=quantity(line.q)*linePrice(line,s.kind);
      });
      gross=round2(gross);
      var discount=toNumber(s.disc),net=round2(gross-discount),paid=toNumber(s.paid);
      return {gross:gross,disc:discount,net:net,paid:paid,rem:round2(net-paid)};
    }
    function nextNumber(){
      var max=0;
      sales.forEach(function(s){var n=parseInt(s.no,10);if(n>max)max=n;});
      return max+1;
    }
    return {saleTotals:saleTotals,nextNumber:nextNumber};
  }
  root.KhushfaSalesCore=create;
})(window);
