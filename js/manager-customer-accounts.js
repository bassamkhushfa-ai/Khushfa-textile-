(function(root){
"use strict";
function esc(v){return String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}
function money(v){return (Number(v)||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" $";}
function failText(e){return e&&e.code?e.code:e&&e.message?e.message:"خطأ غير معروف";}
function render(target){
 if(!target)return;
 // The deployed production rules currently allow only customer identity fields.
 // They do not permit balances or customerAccountEntries, so never expose a
 // write-capable candidate account UI against production Firestore.
 target.innerHTML='<section class="panel"><h2>حسابات الزبائن الآجلة</h2><p class="muted">هذه الشاشة غير مفعّلة حالياً على قاعدة الإنتاج. قواعد Firestore المنشورة تسمح ببيانات تعريف الزبون فقط، ولا تسمح بدفتر الأرصدة أو قيود الفواتير والدفعات.</p><p class="muted">لن يتم إنشاء حساب أو تعديل رصيد أو إرسال أي كتابة من هذه الشاشة قبل اعتماد مخطط دفتر الحسابات وقواعده واختباره.</p></section>';
 return;
 var firebase=root.KHUSHFA_FIREBASE||{},module=root.KHUSHFA_STORES_CUSTOMER_ACCOUNTS;
 var service=module.createStoresCustomerAccountService(firebase.firestoreApi,firebase.db,firebase.managerSession);
 target.innerHTML='<section class="panel"><h2>حسابات الزبائن الآجلة</h2><p class="muted">إدارة الحسابات الجديدة فقط. لا توجد فواتير أو أرصدة قديمة مستوردة.</p><form id="customer-account-create"><div class="grid"><div><label>اسم الزبون</label><input name="name" maxlength="120" required></div><div><label>رقم الهاتف</label><input name="phone" maxlength="40"></div><div><label>الرصيد الافتتاحي بالدولار</label><input name="openingBalance" type="number" min="0" step=".01" value="0" required></div></div><div class="actions"><button class="btn" type="submit">إنشاء حساب جديد</button></div></form><div id="customer-account-status" class="muted" role="status" aria-live="polite"></div></section><section class="panel" style="margin-top:12px"><h3>الحسابات النشطة</h3><div id="customer-account-list" class="cards"></div></section>';
 var status=target.querySelector("#customer-account-status"),list=target.querySelector("#customer-account-list");
 function say(s){status.textContent=s;}
 function draw(rows){
  list.innerHTML=rows.map(function(a){return '<article class="card" style="cursor:default"><b>'+esc(a.name)+'</b><small>الهاتف: '+esc(a.phone||"—")+'</small><small>الرصيد الافتتاحي: '+money(a.openingBalance)+'</small><small>الرصيد الحالي: <b>'+money(a.balance)+'</b></small><div class="actions"><button class="btn alt" type="button" data-edit="'+esc(a.id)+'">تعديل البيانات</button><button class="btn danger" type="button" data-archive="'+esc(a.id)+'" '+(Number(a.balance)===0?"":"disabled")+'>أرشفة الحساب</button></div></article>';}).join("")||'<p class="muted">لا توجد حسابات نشطة حالياً.</p>';
 list.querySelectorAll("[data-edit]").forEach(function(b){b.onclick=async function(){var a=rows.find(function(x){return x.id===b.getAttribute("data-edit");});if(!a)return;var name=prompt("اسم الزبون",a.name);if(name===null)return;var phone=prompt("رقم الهاتف",a.phone||"");if(phone===null)return;try{await service.updateAccountDetails({accountId:a.id,name:name,phone:phone});say("تم تحديث بيانات الحساب دون تغيير رصيده.");await refresh();}catch(e){say("تعذر تعديل الحساب: "+failText(e));}};});
 list.querySelectorAll("[data-archive]").forEach(function(b){b.onclick=async function(){var id=b.getAttribute("data-archive");if(!confirm("أرشفة هذا الحساب؟ لن يُحذف سجل الحساب."))return;try{await service.archiveAccount({accountId:id});say("تمت أرشفة الحساب مع الاحتفاظ بسجله.");await refresh();}catch(e){say("تعذرت الأرشفة: "+failText(e));}};});
 }
 async function refresh(){say("جارٍ تحميل الحسابات...");try{var rows=await service.listAccounts();draw(rows);say("عدد الحسابات النشطة: "+rows.length);}catch(e){say("تعذر تحميل الحسابات: "+failText(e));}}
 target.querySelector("#customer-account-create").addEventListener("submit",async function(e){e.preventDefault();var form=e.currentTarget,fd=new FormData(form),name=String(fd.get("name")||"").trim(),phone=String(fd.get("phone")||"").trim(),openingBalance=Number(fd.get("openingBalance"));if(!name||!Number.isFinite(openingBalance)||openingBalance<0){say("تحقق من الاسم والرصيد الافتتاحي.");return;}var button=form.querySelector('button[type="submit"]');button.disabled=true;try{var id="cust-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8);await service.createAccount({accountId:id,name:name,phone:phone,openingBalance:openingBalance});form.reset();form.elements.openingBalance.value="0";say("تم إنشاء حساب الزبون. الرصيد الافتتاحي محفوظ بالدولار.");await refresh();}catch(err){say("لم يتم إنشاء الحساب: "+failText(err));}finally{button.disabled=false;}});
 refresh();
}
root.KHUSHFA_MANAGER_CUSTOMER_ACCOUNTS=Object.freeze({render:render});
})(window);
