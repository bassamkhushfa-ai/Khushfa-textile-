/* Khushfa customer credit account calculations.
   Customer accounts, opening balances, invoices and payments share the existing sales store. */
(function(root){
  "use strict";
  function create(deps){
    var sales=deps.sales,normalizeName=deps.normalizeName,toNumber=deps.toNumber,round2=deps.round2,saleTotals=deps.saleTotals,exchangeRate=deps.exchangeRate;
    return function accountRows(){
      var map={},deleted={};
      sales.forEach(function(s){if(s&&s.type==="customerAccountDeleted"){var dk=s.customerKey||normalizeName(s.cust||"");if(dk)deleted[dk]=true;}});
      function ensure(name,key,phone){
        name=String(name||"").trim();key=key||normalizeName(name);
        if(!name||!key)return null;
        if(!map[key])map[key]={key:key,name:name,phone:phone||"",gross:0,discount:0,net:0,invoicePaid:0,payments:0,openingBalance:0,count:0,latestTs:0};
        var a=map[key];if(phone&&!a.phone)a.phone=phone;
        return a;
      }
      sales.forEach(function(s){
        if(!s||s.void||s.type==="customerAccountDeleted")return;
        var name=String(s.cust||"").trim(),key=s.customerKey||normalizeName(name),a;
        if(deleted[key])return;
        if(s.type==="customerAccount"){a=ensure(name,key,s.phone);if(a&&(s.ts||0)>=a.latestTs){a.latestTs=s.ts||0;a.name=name||a.name;if(s.phone)a.phone=s.phone;}return;}
        if(s.type==="customerOpeningBalance"){a=ensure(name,key,s.phone);if(a)a.openingBalance+=toNumber(s.amount);return;}
        if(s.type==="customerPayment")return;
        a=ensure(name,key,s.phone);if(!a)return;
        var t=saleTotals(s),fx=toNumber(s.accountFxRate)||toNumber(exchangeRate&&exchangeRate())||1;
        a.gross+=t.gross/fx;a.discount+=t.disc/fx;a.net+=t.net/fx;a.invoicePaid+=t.paid/fx;a.count++;
        if((s.ts||0)>=a.latestTs){a.latestTs=s.ts||0;a.name=name;if(s.phone)a.phone=s.phone;}
      });
      sales.forEach(function(p){
        if(!p||p.void||p.type!=="customerPayment")return;
        var key=p.customerKey||normalizeName(p.cust||""),a=map[key];
        if(a)a.payments+=toNumber(p.amount);
      });
      return Object.keys(map).map(function(k){
        var a=map[k];
        a.gross=round2(a.gross);a.discount=round2(a.discount);a.net=round2(a.net);
        a.invoicePaid=round2(a.invoicePaid);a.payments=round2(a.payments);a.openingBalance=round2(a.openingBalance);
        a.balance=Math.max(0,round2(a.openingBalance+a.net-a.invoicePaid-a.payments));
        return a;
      }).sort(function(a,b){return b.balance-a.balance||a.name.localeCompare(b.name,"ar");});
    };
  }
  root.KhushfaCustomerAccounts={create:create};
})(window);
