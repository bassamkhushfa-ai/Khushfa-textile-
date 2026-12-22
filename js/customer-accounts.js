/* Khushfa customer credit account calculations.
   Pure calculation module: keeps the existing sales/payment records unchanged. */
(function(root){
  "use strict";
  function create(deps){
    var sales=deps.sales,normalizeName=deps.normalizeName,toNumber=deps.toNumber,round2=deps.round2,saleTotals=deps.saleTotals;
    return function accountRows(){
      var map={};
      sales.forEach(function(s){
        if(s.type==="customerPayment"||s.void)return;
        var name=String(s.cust||"").trim(),key=normalizeName(name);
        if(!name||!key)return;
        if(!map[key])map[key]={key:key,name:name,phone:s.phone||"",gross:0,discount:0,net:0,invoicePaid:0,payments:0,count:0,latestTs:0};
        var a=map[key],t=saleTotals(s);
        a.gross+=t.gross;a.discount+=t.disc;a.net+=t.net;a.invoicePaid+=t.paid;a.count++;
        if((s.ts||0)>=a.latestTs){a.latestTs=s.ts||0;a.name=name;if(s.phone)a.phone=s.phone;}
      });
      sales.forEach(function(p){
        if(p.type!=="customerPayment")return;
        var key=p.customerKey||normalizeName(p.cust||""),a=map[key];
        if(a)a.payments+=toNumber(p.amount);
      });
      return Object.keys(map).map(function(k){
        var a=map[k];
        a.gross=round2(a.gross);a.discount=round2(a.discount);a.net=round2(a.net);
        a.invoicePaid=round2(a.invoicePaid);a.payments=round2(a.payments);
        a.balance=Math.max(0,round2(a.net-a.invoicePaid-a.payments));
        return a;
      }).sort(function(a,b){return b.balance-a.balance||a.name.localeCompare(b.name,"ar");});
    };
  }
  root.KhushfaCustomerAccounts={create:create};
})(window);
