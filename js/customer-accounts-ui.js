/* Customer credit account screens. Rendering only; all data and mutations stay in the main app. */
(function(root){
  "use strict";
  function create(d){
    function htmlAccounts(){
      return d.top("👥 بطاقات حساب الزبائن — بيع آجل")
        +'<div class="bar noprint" style="margin-bottom:10px"><button type="button" class="primary" data-act="accountnew">＋ إضافة حساب زبون</button></div>'
        +'<div class="noprint" style="margin-bottom:10px"><input id="skAq" type="search" placeholder="ابحث باسم الزبون أو رقم الهاتف"></div>'
        +'<div id="skAccountsList"></div>';
    }
    function htmlAccountNew(){
      return d.top("＋ إضافة حساب زبون")
        +'<section class="job"><p style="color:var(--mute);margin-top:0">أنشئ حساباً واحداً لكل زبون. أدخل الرصيد المستحق عليه قبل بدء استخدام التطبيق في خانة رصيد أول المدة.</p><div class="fgrid">'
        +'<div class="full"><label for="skNewAccountName">اسم الزبون</label><input id="skNewAccountName" type="text" autocomplete="name" placeholder="اسم الزبون"></div>'
        +'<div><label for="skNewAccountPhone">رقم الهاتف</label><input id="skNewAccountPhone" type="tel" inputmode="tel" placeholder="اختياري"></div>'
        +'<div><label for="skNewAccountOpening">رصيد أول المدة (دولار $)</label><input id="skNewAccountOpening" type="number" min="0" step="any" inputmode="decimal" value="0"></div>'
        +'<div><label for="skNewAccountDate">تاريخ الرصيد</label><input id="skNewAccountDate" type="date" value="'+d.today()+'"></div>'
        +'<div class="full"><label for="skNewAccountNote">ملاحظات</label><input id="skNewAccountNote" type="text" placeholder="اختياري"></div>'
        +'</div><button type="button" class="primary" data-act="accountsave">حفظ الحساب</button></section>';
    }
    function accountsList(q){
      var el=root.document.getElementById("skAccountsList");if(!el)return;
      q=d.normalize(q||"");
      var arr=d.accountRows().filter(function(a){return !q||d.normalize(a.name).indexOf(q)>-1||d.normalize(a.phone).indexOf(q)>-1;});
      el.innerHTML=arr.length?arr.map(function(a){
        return '<div class="ledfold"><button type="button" class="fopen" data-act="accountopen" data-id="'+d.escape(a.key)+'">'
          +'<b>'+d.escape(a.name)+'</b>'+(a.phone?'<br><small>'+d.escape(a.phone)+'</small>':'')
          +'<br><small>'+a.count+' فاتورة — إجمالي الفواتير '+d.cashUsd(a.net)+'</small>'
          +(a.openingBalance>0?'<br><small>رصيد أول المدة: '+d.cashUsd(a.openingBalance)+'</small>':'')
          +'<span style="display:block;margin-top:4px;color:'+(a.balance>0?'var(--danger)':'var(--accent)')+';font-weight:700">الرصيد المتبقي: '+d.cashUsd(a.balance)+'</span>'
          +'</button></div>';
      }).join(""):'<p style="color:var(--mute)">لا توجد حسابات زبائن مطابقة. يمكنك إضافة حساب جديد من الزر أعلاه.</p>';
    }
    function htmlAccount(){
      var arg=d.getArg(),key=arg&&arg.key,a=d.accountRows().filter(function(x){return x.key===key;})[0];
      if(!a)return d.top("بطاقة حساب الزبون")+'<p>الحساب غير موجود.</p>';
      var sales=d.sales;
      var invoices=sales.filter(function(s){return s.type!=="customerPayment"&&s.type!=="customerAccount"&&s.type!=="customerOpeningBalance"&&!s.void&&d.normalize(s.cust||"")===key;})
        .sort(function(x,y){return String(y.d).localeCompare(String(x.d))||(y.ts||0)-(x.ts||0);});
      var openings=sales.filter(function(p){return p.type==="customerOpeningBalance"&&!p.void&&(p.customerKey||d.normalize(p.cust||""))===key;})
        .sort(function(x,y){return String(y.d).localeCompare(String(x.d))||(y.ts||0)-(x.ts||0);});
      var payments=sales.filter(function(p){return p.type==="customerPayment"&&!p.void&&(p.customerKey||d.normalize(p.cust||""))===key;})
        .sort(function(x,y){return String(y.d).localeCompare(String(x.d))||(y.ts||0)-(x.ts||0);});
      function kv(k,v){return '<div class="kv"><span>'+k+'</span><b>'+v+'</b></div>';}
      var h=d.top("بطاقة حساب الزبون");
      h+='<section class="job"><h2>'+d.escape(a.name)+'</h2>'+(a.phone?'<div>الهاتف: <b dir="ltr">'+d.escape(a.phone)+'</b></div>':'')
        +kv("رصيد أول المدة",d.cashUsd(a.openingBalance))+kv("عدد الفواتير",String(a.count))+kv("إجمالي الفواتير",d.cashUsd(a.net))
        +kv("الدفعات المسجلة داخل الفواتير",d.cashUsd(a.invoicePaid))+kv("الدفعات اللاحقة على الحساب",d.cashUsd(a.payments))
        +kv("الرصيد المتبقي",d.cashUsd(a.balance))+kv("سعر الصرف الحالي","1$ = "+d.cashSyp(d.rate()))+'</section>';
      h+='<section class="job noprint"><h2>تسجيل دفعة جديدة</h2><div class="fgrid">'
        +'<div><label>المبلغ المستلم — دولار أمريكي ($)</label><input id="skPayAmount" type="number" min="0" step="any" inputmode="decimal"></div>'
        +'<div><label>تاريخ الدفعة</label><input id="skPayDate" type="date" value="'+d.today()+'"></div>'
        +'<div class="full"><label>ملاحظات</label><input id="skPayNote" placeholder="اختياري"></div></div>'
        +'<button type="button" class="primary" data-act="accountpay">حفظ الدفعة</button></section>';
      h+='<section class="job"><h2>رصيد أول المدة</h2>';
      h+=openings.length?openings.map(function(p){return '<div class="fitem"><b>'+d.cashUsd(p.amount)+'</b><div class="fitem-v">'+d.escape(p.d||"-")+(p.note?' — '+d.escape(p.note):'')+'</div></div>';}).join(""):'<p>لا يوجد رصيد افتتاحي مسجل.</p>';
      var openingLatest=openings.length?openings[0]:null;
      h+='<div class="noprint" style="margin-top:12px"><div class="fgrid">'
        +'<div><label for="skOpeningAmount">قيمة رصيد أول المدة الجديدة ($)</label><input id="skOpeningAmount" type="number" min="0" step="any" inputmode="decimal" value="'+d.escape(String(a.openingBalance))+'"></div>'
        +'<div><label for="skOpeningDate">تاريخ الرصيد</label><input id="skOpeningDate" type="date" value="'+d.escape(openingLatest&&openingLatest.d?openingLatest.d:d.today())+'"></div>'
        +'<div class="full"><label for="skOpeningNote">ملاحظات</label><input id="skOpeningNote" type="text" value="'+d.escape(openingLatest&&openingLatest.note?openingLatest.note:"")+'" placeholder="اختياري"></div>'
        +'</div><button type="button" class="primary" data-act="accountopening">حفظ تعديل رصيد أول المدة</button></div>';
      h+='</section><section class="job"><h2>الفواتير</h2>';
      h+=invoices.length?invoices.map(function(s){var t=d.saleTotals(s),fx=Number(s.accountFxRate)||d.rate()||1;return '<div class="fitem"><b>فاتورة رقم '+d.escape(s.no)+'</b><div class="fitem-v">التاريخ: '+d.escape(s.d||"-")+' — الصافي: <b>'+d.cashUsd(t.net/fx)+'</b> <small>('+d.cashSyp(t.net)+')</small><br>المدفوع عند إصدار الفاتورة: '+d.cashUsd(t.paid/fx)+' — المتبقي عند الإصدار: '+d.cashUsd(t.rem/fx)+'</div></div>';}).join(""):'<p>لا توجد فواتير.</p>';
      h+='</section><section class="job"><h2>سجل الدفعات</h2>';
      h+=payments.length?payments.map(function(p){return '<div class="fitem"><b>'+d.cashUsd(p.amount)+'</b><div class="fitem-v">'+d.escape(p.d||"-")+(p.note?' — '+d.escape(p.note):'')+'</div></div>';}).join(""):'<p>لم تُسجل دفعات على الحساب بعد.</p>';
      h+='</section><div class="bar noprint"><button type="button" data-act="accountprint">🖨️ طباعة كشف الحساب</button><button type="button" class="del" data-act="accountdelete">🗑️ حذف حساب الزبون</button></div>';
      return h;
    }
    return {htmlAccounts:htmlAccounts,htmlAccountNew:htmlAccountNew,accountsList:accountsList,htmlAccount:htmlAccount};
  }
  root.KhushfaCustomerAccountsUI=create;
})(window);
