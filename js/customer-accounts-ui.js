/* Customer credit account screens. Rendering only; all data and mutations stay in the main app. */
(function(root){
  "use strict";
  function create(d){
    function htmlAccounts(){
      return d.top("👥 بطاقات حساب الزبائن — بيع آجل")
        +'<div class="noprint" style="margin-bottom:10px"><input id="skAq" type="search" placeholder="ابحث باسم الزبون أو رقم الهاتف"></div>'
        +'<div id="skAccountsList"></div>';
    }
    function accountsList(q){
      var el=root.document.getElementById("skAccountsList");if(!el)return;
      q=d.normalize(q||"");
      var arr=d.accountRows().filter(function(a){return !q||d.normalize(a.name).indexOf(q)>-1||d.normalize(a.phone).indexOf(q)>-1;});
      el.innerHTML=arr.length?arr.map(function(a){
        return '<div class="ledfold"><button type="button" class="fopen" data-act="accountopen" data-id="'+d.escape(a.key)+'">'
          +'<b>'+d.escape(a.name)+'</b>'+(a.phone?'<br><small>'+d.escape(a.phone)+'</small>':'')
          +'<br><small>'+a.count+' فاتورة — إجمالي الفواتير '+d.cash(a.net)+'</small>'
          +'<span style="display:block;margin-top:4px;color:'+(a.balance>0?'var(--danger)':'var(--accent)')+';font-weight:700">الرصيد المتبقي: '+d.cash(a.balance)+'</span>'
          +'</button></div>';
      }).join(""):'<p style="color:var(--mute)">لا توجد حسابات زبائن مطابقة. ستظهر الحسابات تلقائياً بعد تسجيل فواتير بيع باسم الزبون.</p>';
    }
    function htmlAccount(){
      var arg=d.getArg(),key=arg&&arg.key,a=d.accountRows().filter(function(x){return x.key===key;})[0];
      if(!a)return d.top("بطاقة حساب الزبون")+'<p>الحساب غير موجود.</p>';
      var sales=d.sales;
      var invoices=sales.filter(function(s){return s.type!=="customerPayment"&&!s.void&&d.normalize(s.cust||"")===key;})
        .sort(function(x,y){return String(y.d).localeCompare(String(x.d))||(y.ts||0)-(x.ts||0);});
      var payments=sales.filter(function(p){return p.type==="customerPayment"&&(p.customerKey||d.normalize(p.cust||""))===key;})
        .sort(function(x,y){return String(y.d).localeCompare(String(x.d))||(y.ts||0)-(x.ts||0);});
      function kv(k,v){return '<div class="kv"><span>'+k+'</span><b>'+v+'</b></div>';}
      var h=d.top("بطاقة حساب الزبون");
      h+='<section class="job"><h2>'+d.escape(a.name)+'</h2>'+(a.phone?'<div>الهاتف: <b dir="ltr">'+d.escape(a.phone)+'</b></div>':'')
        +kv("عدد الفواتير",String(a.count))+kv("إجمالي الفواتير",d.cash(a.net))
        +kv("الدفعات المسجلة داخل الفواتير",d.cash(a.invoicePaid))+kv("الدفعات اللاحقة على الحساب",d.cash(a.payments))
        +kv("الرصيد المتبقي",d.cash(a.balance))+'</section>';
      h+='<section class="job noprint"><h2>تسجيل دفعة جديدة</h2><div class="fgrid">'
        +'<div><label>المبلغ المستلم — ليرة سورية جديدة</label><input id="skPayAmount" type="number" min="0" step="any" inputmode="decimal"></div>'
        +'<div><label>تاريخ الدفعة</label><input id="skPayDate" type="date" value="'+d.today()+'"></div>'
        +'<div class="full"><label>ملاحظات</label><input id="skPayNote" placeholder="اختياري"></div></div>'
        +'<button type="button" class="primary" data-act="accountpay">حفظ الدفعة</button></section>';
      h+='<section class="job"><h2>الفواتير</h2>';
      h+=invoices.length?invoices.map(function(s){var t=d.saleTotals(s);return '<div class="fitem"><b>فاتورة رقم '+d.escape(s.no)+'</b><div class="fitem-v">التاريخ: '+d.escape(s.d||"-")+' — الصافي: <b>'+d.cash(t.net)+'</b><br>المدفوع عند إصدار الفاتورة: '+d.cash(t.paid)+' — المتبقي عند الإصدار: '+d.cash(t.rem)+'</div></div>';}).join(""):'<p>لا توجد فواتير.</p>';
      h+='</section><section class="job"><h2>سجل الدفعات</h2>';
      h+=payments.length?payments.map(function(p){return '<div class="fitem"><b>'+d.cash(p.amount)+'</b><div class="fitem-v">'+d.escape(p.d||"-")+(p.note?' — '+d.escape(p.note):'')+'</div></div>';}).join(""):'<p>لم تُسجل دفعات على الحساب بعد.</p>';
      h+='</section><div class="bar noprint"><button type="button" data-act="accountprint">🖨️ طباعة كشف الحساب</button></div>';
      return h;
    }
    return {htmlAccounts:htmlAccounts,accountsList:accountsList,htmlAccount:htmlAccount};
  }
  root.KhushfaCustomerAccountsUI=create;
})(window);
