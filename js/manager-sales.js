/* Manager-facing stores-native sales screen. Each invoice line requires explicit roll selection. */
(function(root){
  "use strict";
  function esc(value){return String(value==null?"":value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
  function money(value){return (Number(value)||0).toLocaleString("en-US",{maximumFractionDigits:2});}
  function createSaleId(){return "sale_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,9);}
  function createAccountId(){return "account_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,9);}
  function createPriceEditId(){return "edit_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,9);}
  function buildSalePayload(lines,catalog){
    if(!Array.isArray(lines)||!lines.length)throw new Error("invalid_sale_lines");
    return lines.map(function(line){
      var group=catalog.groups.find(function(item){return item.id===line.groupId&&item.active===true;});
      var material=catalog.materials.find(function(item){return item.id===line.materialId&&item.active===true&&item.groupId===line.groupId;});
      var roll=catalog.rollBalances.find(function(item){return item.materialId===line.materialId&&item.rollId===line.rollId;});
      var quantity=Number(line.quantity),salePrice=Number(line.salePrice),available=roll?Number(roll.available):0;
      if(!group||!material)throw new Error("sale_material_group_mismatch");
      if(!roll||!Number.isFinite(available)||available<=0)throw new Error("sale_roll_not_available");
      if(!Number.isFinite(quantity)||quantity<=0)throw new Error("invalid_sale_quantity");
      if(quantity>available)throw new Error("sale_quantity_exceeds_selected_roll");
      if(!Number.isFinite(salePrice)||salePrice<=0)throw new Error("invalid_sale_price");
      return {materialId:material.id,rollId:roll.rollId,quantity:quantity,salePrice:salePrice};
    });
  }
  function render(container){
    var context=root.KHUSHFA_FIREBASE, catalogModule=root.KHUSHFA_STORES_CATALOG, saleModule=root.KHUSHFA_STORES_SALE, accountModule=root.KHUSHFA_STORES_CUSTOMER_ACCOUNTS, priceEditModule=root.KHUSHFA_STORES_SALE_PRICE_EDIT;
    if(!container) throw new Error("manager_sales_container_missing");
    container.innerHTML='<section class="panel"><h2>فاتورة مبيع جديدة</h2><p class="muted">اختر المجموعة ثم المادة ثم رقم الرول يدوياً. لا يتم توزيع الكمية تلقائياً على رولات أخرى.</p></section>'+
      '<section class="panel" style="margin-top:12px"><div class="grid"><div><label>نوع البيع</label><select id="ms-kind"><option value="retail">مفرق</option><option value="wholesale">جملة</option></select></div><div><label>اسم الزبون</label><input id="ms-customer" maxlength="120" placeholder="اختياري"></div></div><div id="ms-credit-fields" hidden style="margin-top:12px"><label>حساب الزبون الآجل (اختياري)</label><select id="ms-account"><option value="">بيع جملة نقدي — دون ربط بحساب</option></select><button class="btn alt" id="ms-new-account" type="button">+ إضافة حساب زبون</button><div id="ms-new-account-form" hidden><label>اسم الزبون</label><input id="ms-new-account-name" maxlength="120"><label>رقم الهاتف (اختياري)</label><input id="ms-new-account-phone" maxlength="40"><label>الرصيد الافتتاحي بالدولار</label><input id="ms-new-account-opening" type="number" min="0" step="0.01" value="0"><div class="actions"><button class="btn" id="ms-create-account" type="button">حفظ الحساب</button><button class="btn alt" id="ms-cancel-account" type="button">إلغاء</button></div></div><div id="ms-account-create-status" class="muted" role="status" aria-live="polite"></div><div id="ms-account-balance" class="muted" aria-live="polite"></div><div id="ms-account-amounts" class="grid" hidden><div><label>الدفعة المستلمة ($)</label><input id="ms-paid" type="number" min="0" step="0.01" value="0"></div><div><label>الحسم ($)</label><input id="ms-discount" type="number" min="0" step="0.01" value="0"></div></div></div><div id="ms-lines"></div><div class="actions"><button class="btn alt" id="ms-add" type="button">+ إضافة مادة</button><button class="btn" id="ms-submit" type="button">حفظ الفاتورة وخصم المخزون</button></div><div id="ms-status" class="result" role="status">جارٍ تحميل المواد والرولات...</div></section>'+
      '<section class="panel" style="margin-top:12px"><h2>سجل الفواتير</h2><div id="ms-history" class="muted">جارٍ تحميل الفواتير...</div></section>';
    var linesNode=container.querySelector("#ms-lines"), status=container.querySelector("#ms-status"), submit=container.querySelector("#ms-submit"), historyNode=container.querySelector("#ms-history"), creditFields=container.querySelector("#ms-credit-fields"), accountSelect=container.querySelector("#ms-account"), accountBalance=container.querySelector("#ms-account-balance");
    var lines=[{groupId:"",materialId:"",rollId:"",quantity:"",salePrice:""}], catalog={groups:[],materials:[],rollBalances:[]}, accounts=[], historySales=[], activePriceEditSaleId=null, busy=false, historyBusy=false;
    var ready=context&&context.firestoreApi&&context.db&&context.managerSession&&catalogModule&&saleModule&&accountModule&&priceEditModule&&typeof saleModule.createStoresSaleService==="function"&&typeof accountModule.createStoresCustomerAccountService==="function"&&typeof priceEditModule.createStoresSalePriceEditService==="function";
    if(!ready){status.textContent="خدمة البيع غير جاهزة أو جلسة المدير غير متاحة.";submit.disabled=true;return;}
    var api=context.firestoreApi, session=context.managerSession;
    var catalogService=catalogModule.createStoresCatalogService(api,context.db,session);
    var saleService=saleModule.createStoresSaleService({doc:api.doc,runTransaction:api.runTransaction,serverTimestamp:api.serverTimestamp},context.db,session);
    var accountService=accountModule.createStoresCustomerAccountService(api,context.db,session);
    var priceEditService=priceEditModule.createStoresSalePriceEditService(api,context.db,session);
    function drawAccounts(){accountSelect.innerHTML="<option value=\"\">بيع جملة نقدي — دون ربط بحساب</option>"+accounts.map(function(a){return "<option value=\""+esc(a.id)+"\">"+esc(a.name)+" — الرصيد "+money(a.balance)+" $</option>";}).join("");updateAccountBalance();}
    function updateAccountBalance(){var selected=accounts.find(function(a){return a.id===accountSelect.value;});accountBalance.textContent=selected?"الرصيد الحالي: "+money(selected.balance)+" $":"لن يُضاف هذا البيع إلى حساب آجل.";container.querySelector("#ms-account-amounts").hidden=!selected;container.querySelector("#ms-customer").disabled=!!selected;if(selected)container.querySelector("#ms-customer").value=selected.name;}
    async function loadAccounts(){accounts=await accountService.listAccounts();drawAccounts();}
    function dateLabel(value){var date=value&&typeof value.toDate==="function"?value.toDate():value instanceof Date?value:new Date(value&&value.seconds?value.seconds*1000:value||0);return Number.isNaN(date.getTime())?"—":date.toLocaleString("ar");}
    function drawHistory(){
      if(!historySales.length){historyNode.textContent="لا توجد فواتير محفوظة حتى الآن.";return;}
      historyNode.innerHTML=historySales.map(function(sale){
        var saleId=sale.saleId||sale.id;
        var statusLabel=sale.status==="void"?"ملغاة":sale.status==="posted"?"معتمدة":esc(sale.status||"غير معروف");
        var actionButton=sale.status==="void"
          ?'<button class="btn alt" type="button" data-ms-restore="'+esc(saleId)+'">استعادة الفاتورة</button>'
          :sale.status==="posted"
            ?'<button class="btn danger" type="button" data-ms-void="'+esc(saleId)+'">إلغاء الفاتورة</button>'
            :'';
        if(sale.status==="posted")actionButton+='<button class="btn alt" type="button" data-ms-edit-prices="'+esc(saleId)+'">'+(activePriceEditSaleId===saleId?"إخفاء تعديل الأسعار":"تعديل الأسعار")+'</button>';
        var lineHtml=activePriceEditSaleId===saleId&&sale.status==="posted"?(sale.lines||[]).map(function(line,index){
          var override=sale.priceOverrides&&sale.priceOverrides[line.lineId];
          var price=override&&Number.isFinite(Number(override.salePrice))?Number(override.salePrice):Number(line.salePrice);
          var lineTotal=override&&Number.isFinite(Number(override.lineTotal))?Number(override.lineTotal):Number(line.lineTotal);
          return '<div class="stock-line" style="margin-top:7px"><div class="muted">المادة '+esc(line.materialId)+' — الرول '+esc(line.rollId)+' — الكمية '+money(line.quantity)+' م</div><div class="grid"><label>السعر الحالي: '+money(price)+' $<input data-ms-price-input="'+index+'" type="number" min="0.0001" step="0.0001" value="'+esc(price)+'"></label><div class="muted">إجمالي السطر: '+money(lineTotal)+' $<button class="btn" type="button" data-ms-price-save="'+index+'" data-sale="'+esc(saleId)+'">حفظ السعر الجديد</button></div></div></div>';
        }).join(""):"";
        return '<article class="stock-line"><div class="stock-line-head"><b>'+esc(saleId)+'</b><span>'+statusLabel+'</span></div><div class="muted">'+(sale.kind==="wholesale"?"جملة":"مفرق")+' — '+esc(sale.customerName||"زبون نقدي")+' — '+dateLabel(sale.createdAt)+'</div><div class="muted">الإجمالي: '+money(sale.total)+' $</div><div class="actions">'+actionButton+'</div>'+lineHtml+'</article>';
      }).join("");
    }
    async function loadHistory(){
      if(!api||typeof api.collection!=="function"||typeof api.getDocs!=="function"){historyNode.textContent="سجل الفواتير غير متاح في واجهة Firestore الحالية.";return;}
      historyNode.textContent="جارٍ تحديث سجل الفواتير...";
      try{
        var snapshot=await api.getDocs(api.collection(context.db,"stores",session.storeId,"sales"));
        historySales=snapshot.docs.map(function(doc){return Object.assign({id:doc.id},doc.data());});
        historySales.sort(function(a,b){var av=a.createdAt&&a.createdAt.seconds?a.createdAt.seconds*1000:new Date(a.createdAt||0).getTime();var bv=b.createdAt&&b.createdAt.seconds?b.createdAt.seconds*1000:new Date(b.createdAt||0).getTime();return bv-av;});
        historySales=historySales.slice(0,50);
        drawHistory();
      }catch(error){historyNode.textContent="تعذر تحميل سجل الفواتير: "+(error&&error.code||error&&error.message||"خطأ");}
    }
        function options(rows,value,label){return '<option value="">اختر '+label+'</option>'+rows.map(function(row){return '<option value="'+esc(row.id)+'"'+(row.id===value?' selected':'')+'>'+esc(row.name)+'</option>';}).join("");}
    function drawLines(){
      var kind=container.querySelector("#ms-kind").value;
      linesNode.innerHTML=lines.map(function(line,index){
        var materials=catalog.materials.filter(function(m){return m.active===true&&m.groupId===line.groupId;});
        var rolls=catalog.rollBalances.filter(function(r){return r.materialId===line.materialId&&Number(r.available)>0;});
        var groups=catalog.groups.filter(function(g){return g.active===true;});
        var materialOptions=materials.map(function(m){return {id:m.id,name:(m.name||"")+(m.number?" / "+m.number:"")};});
        var rollOptions=rolls.map(function(r){return {id:r.rollId,name:"رول "+r.rollId+" — المتبقي "+money(r.available)+" م — المستودع "+(r.warehouse||"غير محدد")};});
        return '<div class="stock-line" data-ms-line="'+index+'"><div class="stock-line-head"><b>المادة '+(index+1)+'</b>'+(lines.length>1?'<button class="btn danger" type="button" data-ms-remove="'+index+'">حذف</button>':"")+'</div>'+
          '<label>المجموعة</label><select data-ms-field="groupId">'+options(groups,line.groupId,"المجموعة")+'</select>'+
          '<label>المادة</label><select data-ms-field="materialId">'+options(materialOptions,line.materialId,"المادة")+'</select>'+
          '<label>رقم الرول (اختيار يدوي)</label><select data-ms-field="rollId">'+options(rollOptions,line.rollId,"الرول")+'</select>'+
          '<div class="grid"><div><label>الكمية بالمتر</label><input data-ms-field="quantity" type="number" min="0.01" step="0.01" max="'+esc((rolls.find(function(r){return r.rollId===line.rollId;})||{}).available||"")+'" value="'+esc(line.quantity)+'" placeholder="الكمية"></div><div><label>سعر المتر بالدولار</label><input data-ms-field="salePrice" type="number" min="0.01" step="0.0001" value="'+esc(line.salePrice)+'" placeholder="السعر"></div></div></div>';
      }).join("");
      updateTotal();
    }
    function updateTotal(){
      var total=lines.reduce(function(sum,line){return sum+(Number(line.quantity)>0&&Number(line.salePrice)>0?Number(line.quantity)*Number(line.salePrice):0);},0);
      var node=container.querySelector("#ms-total");
      if(!node){node=document.createElement("p");node.id="ms-total";node.className="muted";linesNode.parentNode.insertBefore(node,linesNode.nextSibling);}
      node.textContent="إجمالي الفاتورة التقديري: "+money(total)+" $";
    }
    linesNode.addEventListener("change",function(event){
      var field=event.target.getAttribute("data-ms-field");if(!field)return;
      var row=event.target.closest("[data-ms-line]");if(!row)return;
      var index=Number(row.getAttribute("data-ms-line"));if(!lines[index])return;
      lines[index][field]=event.target.value;
      if(field==="groupId"){lines[index].materialId="";lines[index].rollId="";lines[index].salePrice="";}
      if(field==="materialId"){
        lines[index].rollId="";
        var material=catalog.materials.find(function(m){return m.id===lines[index].materialId;});
        lines[index].salePrice=material?(container.querySelector("#ms-kind").value==="wholesale"?material.wholesalePrice:material.retailPrice):"";
      }
      drawLines();
    });
    linesNode.addEventListener("input",function(event){
      var field=event.target.getAttribute("data-ms-field");if(field!=="quantity"&&field!=="salePrice")return;
      var row=event.target.closest("[data-ms-line]");if(!row)return;
      var index=Number(row.getAttribute("data-ms-line"));if(!lines[index])return;
      lines[index][field]=event.target.value;updateTotal();
    });
    historyNode.addEventListener("click",async function(event){
      var editToggle=event.target.closest("[data-ms-edit-prices]");
      if(editToggle&&!historyBusy){
        var targetId=editToggle.getAttribute("data-ms-edit-prices");
        activePriceEditSaleId=activePriceEditSaleId===targetId?null:targetId;
        drawHistory();return;
      }
      var priceSave=event.target.closest("[data-ms-price-save]");
      if(priceSave&&!historyBusy){
        var saleId=priceSave.getAttribute("data-sale"),lineIndex=Number(priceSave.getAttribute("data-ms-price-save"));
        var priceInput=priceSave.parentElement.parentElement.querySelector('[data-ms-price-input="'+lineIndex+'"]');
        var newPrice=Number(priceInput&&priceInput.value);
        if(!Number.isFinite(newPrice)||newPrice<=0){status.textContent="أدخل سعراً صحيحاً أكبر من صفر.";return;}
        historyBusy=true;priceSave.disabled=true;status.textContent="جارٍ تحديث سعر الفاتورة وحساب الزبون...";
        try{
          var edited=await priceEditService.editInvoiceLinePrice({saleId:saleId,priceEditId:createPriceEditId(),lineIndex:lineIndex,newPrice:newPrice,createdAt:Date.now()});
          status.textContent="تم تعديل سعر الفاتورة "+saleId+". الإجمالي الجديد: "+money(edited.total)+" $."+(edited.outstandingAmount==null?"":" المتبقي على حساب الزبون: "+money(edited.outstandingAmount)+" $.");
          activePriceEditSaleId=null;await loadHistory();await loadAccounts();
        }catch(error){status.textContent="لم يتم تعديل السعر: "+(error&&error.code||error&&error.message||"خطأ غير معروف");}
        historyBusy=false;drawHistory();return;
      }
      var restoreButton=event.target.closest("[data-ms-restore]"),voidButton=event.target.closest("[data-ms-void]");
      if(historyBusy||(!restoreButton&&!voidButton))return;
      var isRestore=!!restoreButton,button=restoreButton||voidButton,saleId=button.getAttribute(isRestore?"data-ms-restore":"data-ms-void");
      var action=isRestore?"restoreSale":"voidSale";
      if(typeof saleService[action]!=="function"){status.textContent=isRestore?"خدمة استعادة الفاتورة غير متاحة.":"خدمة إلغاء الفاتورة غير متاحة.";return;}
      var prompt=isRestore?"هل تريد استعادة الفاتورة "+saleId+" وإعادة خصم الكمية من الرولات؟":"هل تريد إلغاء الفاتورة "+saleId+" وإعادة الكمية والتكلفة إلى المخزون؟";
      if(typeof root.confirm==="function"&&!root.confirm(prompt))return;
      historyBusy=true;button.disabled=true;status.textContent=isRestore?"جارٍ استعادة الفاتورة وإعادة خصم المخزون والتكلفة...":"جارٍ إلغاء الفاتورة وإعادة الكمية والتكلفة إلى المخزون...";
      try{
        var result=await saleService[action]({saleId:saleId});
        status.textContent=isRestore?"تمت استعادة الفاتورة "+result.saleId+" وإعادة خصم "+money(result.deductedQuantity)+" م من المخزون ضمن معاملة واحدة.":"تم إلغاء الفاتورة "+result.saleId+" وإعادة "+money(result.restoredQuantity)+" م إلى المخزون ضمن معاملة واحدة.";
        catalog=await catalogService.listCatalog();drawLines();await loadHistory();
      }catch(error){status.textContent=(isRestore?"لم تتم استعادة الفاتورة ولم يُنفذ الخصم: ":"لم يتم إلغاء الفاتورة ولم تتغير الأرصدة: ")+(error&&error.code||error&&error.message||"خطأ غير معروف");}
      historyBusy=false;
    });
    linesNode.addEventListener("click",function(event){
      var button=event.target.closest("[data-ms-remove]");if(!button)return;
      lines.splice(Number(button.getAttribute("data-ms-remove")),1);drawLines();
    });
    container.querySelector("#ms-kind").addEventListener("change",function(){
      creditFields.hidden=this.value!=="wholesale";
      lines.forEach(function(line){var material=catalog.materials.find(function(m){return m.id===line.materialId;});if(material)line.salePrice=this.value==="wholesale"?material.wholesalePrice:material.retailPrice;},this);
      drawLines();
    });
    accountSelect.addEventListener("change",updateAccountBalance);
    container.querySelector("#ms-new-account").addEventListener("click",function(){container.querySelector("#ms-new-account-form").hidden=false;});
    container.querySelector("#ms-cancel-account").addEventListener("click",function(){container.querySelector("#ms-new-account-form").hidden=true;});
    container.querySelector("#ms-create-account").addEventListener("click",async function(){
      var createButton=this,name=container.querySelector("#ms-new-account-name").value.trim();
      var phone=container.querySelector("#ms-new-account-phone").value.trim();
      var opening=Number(container.querySelector("#ms-new-account-opening").value||0);
      var createStatus=container.querySelector("#ms-account-create-status");
      if(!name||!Number.isFinite(opening)||opening<0){createStatus.textContent="أدخل اسم الزبون ورصيداً افتتاحياً صحيحاً.";return;}
      createButton.disabled=true;createStatus.textContent="جارٍ حفظ الحساب...";
      try{
        var created=await accountService.createAccount({accountId:createAccountId(),name:name,phone:phone,openingBalance:opening,createdAt:Date.now()});
        await loadAccounts();accountSelect.value=created.accountId;updateAccountBalance();
        container.querySelector("#ms-new-account-form").hidden=true;
        container.querySelector("#ms-new-account-name").value="";container.querySelector("#ms-new-account-phone").value="";
        container.querySelector("#ms-new-account-opening").value="0";createStatus.textContent="تم إنشاء حساب الزبون.";
      }catch(error){createStatus.textContent="تعذر إنشاء الحساب: "+(error&&error.code||error&&error.message||"خطأ");}
      createButton.disabled=false;
    });
    container.querySelector("#ms-add").addEventListener("click",function(){if(lines.length>=20){status.textContent="الحد الأقصى 20 سطراً للفاتورة.";return;}lines.push({groupId:"",materialId:"",rollId:"",quantity:"",salePrice:""});drawLines();});
    submit.addEventListener("click",async function(){
      if(busy)return;
      var payload;
      try{payload=buildSalePayload(lines,catalog);}
      catch(error){
        var messages={
          sale_material_group_mismatch:"المادة المختارة لا تتبع المجموعة المحددة.",
          sale_roll_not_available:"اختر رولاً متاحاً لهذه المادة.",
          invalid_sale_quantity:"أدخل كمية صحيحة أكبر من صفر.",
          sale_quantity_exceeds_selected_roll:"الكمية أكبر من المتبقي في الرول المحدد. اختر رولاً آخر أو خفّض الكمية.",
          invalid_sale_price:"أدخل سعر متر صحيحاً أكبر من صفر."
        };
        status.textContent=messages[error.message]||"أكمل المجموعة والمادة والرول والكمية والسعر في كل سطر.";return;
      }
      busy=true;submit.disabled=true;status.textContent="جارٍ التحقق من الأرصدة وحفظ الفاتورة...";
      try{
        var selectedAccount=container.querySelector("#ms-kind").value==="wholesale"?accounts.find(function(a){return a.id===accountSelect.value;}):null;
        var result=await saleService.postSale({saleId:createSaleId(),kind:container.querySelector("#ms-kind").value,customerName:selectedAccount?selectedAccount.name:container.querySelector("#ms-customer").value,customerAccountId:selectedAccount?selectedAccount.id:undefined,paidAmount:selectedAccount?Number(container.querySelector("#ms-paid").value||0):undefined,discountAmount:selectedAccount?Number(container.querySelector("#ms-discount").value||0):undefined,createdAt:Date.now(),lines:payload});
        status.textContent="تم حفظ الفاتورة رقم "+result.saleId+" بنجاح. الإجمالي "+money(result.total)+" $."+(selectedAccount?" المتبقي على الحساب: "+money(result.outstandingAmount)+" $ — الرصيد الجديد: "+money(result.accountBalance)+" $.":"")+" تم خصم "+result.rollCount+" رول/رولات ضمن معاملة واحدة.";
        lines=[{groupId:"",materialId:"",rollId:"",quantity:"",salePrice:""}];container.querySelector("#ms-customer").value="";container.querySelector("#ms-customer").disabled=false;accountSelect.value="";updateAccountBalance();container.querySelector("#ms-paid").value="0";container.querySelector("#ms-discount").value="0";
        catalog=await catalogService.listCatalog();drawLines();await loadHistory();await loadAccounts();
      }catch(error){status.textContent="لم تُحفظ الفاتورة ولم يُعتمد الخصم: "+(error&&error.code||error&&error.message||"خطأ غير معروف");}
      busy=false;submit.disabled=false;
    });
    loadHistory();
    loadAccounts().catch(function(error){accountBalance.textContent="تعذر تحميل حسابات الزبائن: "+(error&&error.code||error&&error.message||"خطأ");});
    container.querySelector("#ms-kind").dispatchEvent(new Event("change"));
    catalogService.listCatalog().then(function(data){
      catalog=data;catalog.groups=catalog.groups.filter(function(g){return g.active===true;});catalog.materials=catalog.materials.filter(function(m){return m.active===true;});
      status.textContent=catalog.groups.length?"اختر المجموعة لبدء الفاتورة.":"لا توجد مجموعات ومواد بعد. أنشئها من قسم المجموعات والمواد ثم أعد فتح البيع.";
      drawLines();
    }).catch(function(error){status.textContent="تعذر تحميل المواد والرولات: "+(error&&error.code||error&&error.message||"خطأ");submit.disabled=true;});
  }
  root.KHUSHFA_MANAGER_SALES=Object.freeze({render:render,buildSalePayload:buildSalePayload});
})(window);
