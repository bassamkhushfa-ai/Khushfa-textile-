(function(){
"use strict";
var root=document.getElementById("testRoot"),result=document.getElementById("result"),reset=document.getElementById("reset");
var rolls=[{id:"roll-a",name:"الرول الأول",warehouse:"1",available:7},{id:"roll-b",name:"الرول الثاني",warehouse:"2",available:10}];
var state;
function fresh(){state={remaining:12,allocated:[],done:false};render();result.className="status";result.textContent="ابدأ باختيار الرول وتحديد الكمية، ثم اضغط «تأكيد هذه الكمية».";}
function esc(v){return String(v).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
function render(){
 if(state.done){root.innerHTML='<div class="status success"><b>تم تأكيد القص التجريبي بنجاح.</b><div class="muted">تم توزيع 12 متراً على رولين.</div></div>';return;}
 var used={};state.allocated.forEach(function(x){used[x.rid]=(used[x.rid]||0)+x.qty;});
 var options=rolls.map(function(r){var a=Math.max(0,r.available-(used[r.id]||0));return a>0?'<option value="'+esc(r.id)+'">'+esc(r.name)+' — مستودع '+r.warehouse+' — المتوفر '+a+' م</option>':"";}).join("");
 var first=rolls.filter(function(r){return r.available-(used[r.id]||0)>0;})[0];
 var suggested=first?Math.min(state.remaining,first.available-(used[first.id]||0)):0;
 root.innerHTML='<div class="fitem" data-i="0"><div class="muted">المتبقي من الطلب: <b>'+state.remaining+' م</b></div><label for="rollChoice">اختر الرول</label><select id="rollChoice" data-alloc-rid>'+options+'</select><label for="cutQty">عدد الأمتار من هذا الرول</label><input id="cutQty" data-alloc-q inputmode="decimal" type="number" min="0.01" step="0.01" value="'+suggested+'"><div class="row"><button type="button" data-act="allocstep">تأكيد هذه الكمية</button><button type="button" class="secondary" data-act="alloccancel">إلغاء</button></div></div>';
}
function handleAction(action,button){
 if(action==="alloccancel"){result.className="status";result.textContent="تم إلغاء خطوة القص. لم يتغير أي مخزون.";return;}
 if(action!=="allocstep"||!state||state.done)return;
 var panel=button&&button.closest?button.closest('.fitem[data-i]'):null;
 if(!panel){fail("لم يتم العثور على لوحة اختيار الرول.");return;}
 var sel=panel.querySelector("[data-alloc-rid]"),qtyEl=panel.querySelector("[data-alloc-q]");
 var rid=sel&&sel.value,qty=Number(qtyEl&&qtyEl.value);
 if(!rid||!Number.isFinite(qty)||qty<=0){fail("اختر رولاً وأدخل كمية أكبر من صفر.");return;}
 var roll=rolls.filter(function(r){return r.id===rid;})[0];
 if(!roll){fail("تعذر العثور على الرول المحدد.");return;}
 var used=state.allocated.filter(function(x){return x.rid===rid;}).reduce(function(a,x){return a+x.qty;},0);
 var available=Math.max(0,roll.available-used),max=Math.min(state.remaining,available);
 if(qty>max+0.0001){fail("الكمية تتجاوز المتاح في هذا الرول. الحد الأقصى "+max+" م.");return;}
 state.allocated.push({rid:rid,name:roll.name,warehouse:roll.warehouse,qty:qty});
 state.remaining=Math.round((state.remaining-qty)*100)/100;
 if(state.remaining<=0.0001){state.done=true;render();result.className="status success";result.textContent="نجح الاختبار: تم تأكيد 12 متراً.\n"+state.allocated.map(function(x){return x.name+" — مستودع "+x.warehouse+": "+x.qty+" م";}).join("\n");return;}
 render();
 result.className="status";result.textContent="تم قبول الكمية. اختر رولاً آخر لإكمال "+state.remaining+" م المتبقية.";
}
function fail(message){result.className="status error";result.textContent=message;}
root.addEventListener("click",function(e){
 var button=e.target&&e.target.closest?e.target.closest("[data-act]"):null;
 if(!button||!root.contains(button)||button.disabled)return;
 e.preventDefault();e.stopPropagation();
 handleAction(button.getAttribute("data-act"),button);
});
reset.addEventListener("click",fresh);
fresh();
})();