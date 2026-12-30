/* Fresh manager measurement workspace. No legacy records or storage are read. */
(function (root) {
  "use strict";
  var U = root.KhushfaMeasureUtils;
  var mount = document.getElementById("khushfaApp");
  if (!U || !mount) throw new Error("تعذر تهيئة واجهة المدير أو وحدة الحسابات.");
  var page = "home", pieces = [{ width: "", height: "" }], toolsContainer = null, savedRecords = [], stocktakeLines = [{ materialId: "", rollId: "", quantity: "", unitCost: "", warehouse: "1" }], purchaseLines = [{ materialId: "", rollId: "", quantity: "", unitCost: "", warehouse: "1" }];
  var rollerPrice = "", rollerInstall = "", rollerUnitCost = "", rollerProductId = "", rollerSavedResult = null;
  var ROLLER_PRODUCTS = [{id:"zeniz",name:"رول زينيز",cost:9},{id:"anc",name:"رول ANC",cost:8.5},{id:"wam",name:"رول WAM",cost:10},{id:"zeniz-heavy",name:"دبل رول زينيز تقيل",cost:13},{id:"zeniz-double",name:"دبل رول زينيز",cost:12},{id:"mixed-double",name:"دبل رول مشكل",cost:14}];
  var MODELS = ["زم عادي", "حلق", "ستارة ويفي", "فنارات"];
  var MODEL_FULL = {"زم عادي":"2","حلق":"2.5","ستارة ويفي":"3","فنارات":"2.5"};
  var LAYERS = ["طبقة واحدة", "طبقتان", "3 طبقات"];
  var CURTAIN_TYPES = ["شيفون / تل","بلاك أوت","قماش ثقيل","مزدوج (تل + قماش)","رومانية","رول","أخرى"];
  var MOUNTS = ["على السقف","على الجدار","داخل فتحة النافذة"];
  var HEIGHT_BASES = ["من السقف إلى الأرض","من مكان تثبيت السكة إلى الأرض","فوق الأرض بفراغ (ستارة مرفوعة)","حالة خاصة"];
  var rooms = [newRoom()];
  var css = "#khManager{direction:rtl;max-width:1180px;margin:auto;padding:16px 12px 90px;font-family:'IBM Plex Sans Arabic',sans-serif;color:#172b4d}#khManager *{box-sizing:border-box}#khManager .top{background:#17365d;color:#fff;border-radius:13px;padding:17px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center}#khManager .sub{font-size:.78rem;color:#dce6f1;margin-top:4px}#khManager .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}#khManager .card,#khManager .panel{background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:16px}#khManager .card{text-align:right;min-height:120px;color:#17365d;cursor:pointer}#khManager .card b{display:block;margin:8px 0}#khManager .card small,#khManager .muted{color:#64748b;line-height:1.7}#khManager h2{font-size:1.05rem;margin:0 0 12px}#khManager h3{font-size:.96rem;margin:0 0 10px}#khManager .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}#khManager label{display:block;font-size:.82rem;margin-bottom:5px;color:#52637a}#khManager input,#khManager select,#khManager textarea{width:100%;min-height:42px;padding:8px;border:1px solid #cfd8e3;border-radius:8px;background:#f8fafc;font:inherit}#khManager textarea{min-height:64px}#khManager .btn{border:0;border-radius:8px;padding:10px 14px;background:#17365d;color:white;font:inherit;cursor:pointer}#khManager .alt{background:#edf2f7;color:#17365d}#khManager .danger{background:#fff0f0;color:#9b2424}#khManager .result{background:#eef4fa;padding:13px;border-radius:9px;margin-top:12px;line-height:1.9}#khManager .result strong{font-size:1.08rem}#khManager .piece,#khManager .room{border:1px solid #dce3eb;padding:12px;border-radius:10px;margin:12px 0;background:#fff}#khManager .win{border:1px dashed #c5d0dc;padding:12px;border-radius:9px;margin:10px 0}#khManager .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}#khManager .back{background:transparent;color:#fff;border:1px solid #ffffff88;border-radius:8px;padding:7px 10px;font:inherit}#khManager .check{display:flex;gap:14px;flex-wrap:wrap;margin:8px 0}#khManager .check label{display:flex;gap:6px;align-items:center}#khManager .check input{width:auto;min-height:auto}#khManager .full{grid-column:1/-1}#khManager .subresult{background:#f8fafc;border-radius:8px;padding:10px;margin-top:8px;line-height:1.8}#khManager .muted{font-size:.82rem}#khManager .stock-line{border:1px solid #dce3eb;border-radius:10px;padding:12px;margin:10px 0;background:#fff}#khManager .stock-line-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}#khManager .stock-note{background:#fff8e7;border:1px solid #f0dfb2;border-radius:9px;padding:11px;line-height:1.8;margin:10px 0}@media(max-width:520px){#khManager .cards,#khManager .grid{grid-template-columns:1fr}}";
  function newWindow(){return {w:"",h:"",hb:HEIGHT_BASES[0],hd:"",type:CURTAIN_TYPES[0],mount:MOUNTS[0],model:MODELS[0],full:"2",lining:false,velvet:false,chm:"",vlm:"",lm:"",lay:LAYERS[0],note:"",rl1:"",rp1:"",rl2:"",rp2:"",rl3:"",rp3:""};}
  function newRoom(){return {name:"",wins:[newWindow()],price:{fab:"",chf:"",vel:"",lin:"",tail:"",ltail:"",inst:"",ring:"",bases:"",basev:""}};}
  function esc(v){return String(v==null?"":v).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
  function n(v){return parseFloat(v)||0;}
  function fmt(v){return (Math.round((Number(v)||0)*100)/100).toLocaleString("en-US");}
  function options(values, selected){return values.map(function(v){return '<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(v)+'</option>';}).join("");}
  function layers(w){return Math.max(1,LAYERS.indexOf(w.lay)+1);}
  function fabric(w){return U.curtainFabric(w.w,w.full);}
  function metrics(w){var f=fabric(w);return {fabric:f,hasRings:w.model==="حلق",rings:w.model==="حلق"?U.ringCount(f,U.RINGS_PER_M):0,layers:layers(w),liningDefault:U.curtainLiningDefault(w,f)};}
  function roomCalc(r){return U.curtainRoomPrice(r.price,r.wins,r.wins.map(metrics));}
  function build(content){
    mount.innerHTML="";
    var style=document.createElement("style");style.textContent=css;mount.appendChild(style);
    var app=document.createElement("section");app.id="khManager";
    var top=document.createElement("header");top.className="top";
    top.innerHTML='<div><b>KHUSHFA TEXTILE</b><div class="sub">نظام المدير الجديد — مساحة عمل فارغة</div></div>';
    if(page!=="home"){var back=document.createElement("button");back.className="back";back.type="button";back.textContent="الرئيسية";back.onclick=function(){page="home";render();};top.appendChild(back);}
    app.appendChild(top);
    if(!toolsContainer){toolsContainer=document.createElement("section");toolsContainer.id="khManagerTools";}
    app.appendChild(toolsContainer);
    var body=document.createElement("div");body.innerHTML=content;app.appendChild(body);mount.appendChild(app);
    return {app:app,body:body};
  }
  function loadSavedRecord(record){
    if(record.type==="curtain"){
      rooms=Array.isArray(record.payload.rooms)&&record.payload.rooms.length?record.payload.rooms:[newRoom()];
      page="curtain";
    }else{
      pieces=Array.isArray(record.payload.pieces)&&record.payload.pieces.length?record.payload.pieces:[{width:"",height:""}];
      rollerPrice=record.payload.rollerPrice||"";rollerInstall=record.payload.rollerInstall||"";
      rollerUnitCost=record.payload.rollerUnitCost||"";rollerProductId=record.payload.rollerProductId||"";
      rollerSavedResult=record.result||null;
      page="roller";
    }
    render();
  }
  function home(){
    var v=build('<div class="panel"><h2>مرحباً بك</h2><p class="muted">بداية جديدة دون استيراد فواتير أو أرصدة أو حركات مخزون قديمة.</p></div><div class="cards" style="margin-top:12px"><button class="card" data-page="curtain"><span>🪟</span><b>الستائر القماشية</b><small>حساب متعدد الغرف والنوافذ مع تفاصيل القماش والبطانة والمخمل والسيخ والتكلفة.</small></button><button class="card" data-page="roller"><span>▤</span><b>ستائر الرول</b><small>حساب مساحة القطع والحد الأدنى للمساحة والتكلفة.</small></button><button class="card" data-page="sales"><span>🧾</span><b>المبيعات</b><small>فاتورة جديدة مع اختيار رقم الرول يدوياً وحفظ ذري.</small></button><button class="card" data-page="catalog"><span>▦</span><b>المجموعات والمواد</b><small>بطاقات المجموعات ثم بطاقات المواد التابعة لكل مجموعة.</small></button><button class="card" data-page="stocktake"><span>▤</span><b>الجرد الافتتاحي</b><small>إدخال رولات الجرد الجديد وإنشاء أرصدة البداية دون استيراد المخزون القديم.</small></button><button class="card" data-page="purchase"><span>＋</span><b>إدخال مشتريات المخزون</b><small>إضافة رول جديد أو زيادة كمية رول قائم مع حفظ تكلفة الشراء.</small></button></div><div class="panel" style="margin-top:12px"><h3>الحسابات المحفوظة</h3><div id="saved-records" class="muted">جارٍ تحميل الحسابات...</div></div><div class="panel" style="margin-top:12px"><b>ملاحظة</b><p class="muted">الحسابات تحفظ في مساحة المدير فقط، ولا ترتبط بالمخزون أو الفواتير.</p></div>');
    v.body.querySelectorAll("[data-page]").forEach(function(b){b.onclick=function(){page=b.getAttribute("data-page");if(page==="roller")rollerSavedResult=null;render();};});
    var listEl=v.body.querySelector("#saved-records");
    v.body.addEventListener("click",function(e){var b=e.target.closest("[data-record]");if(!b)return;var item=savedRecords.filter(function(x){return x.id===b.getAttribute("data-record");})[0];if(item)loadSavedRecord(item);});
    savedRecords=[];
    root.KhushfaMeasurementRecords.list().then(function(items){
      savedRecords=items;
      if(page!=="home"||!listEl.isConnected)return;
      listEl.innerHTML=items.length?items.map(function(x){return '<button class="card" style="width:100%;margin:6px 0;min-height:auto" data-record="'+esc(x.id)+'"><b>'+esc(x.title)+'</b><small>'+(x.type==="curtain"?"ستائر قماشية":"ستائر رول")+' — '+esc(x.result.total==null?x.result.area||"":x.result.total)+'</small></button>';}).join(""):"لا توجد حسابات محفوظة بعد.";
    }).catch(function(){if(listEl.isConnected)listEl.textContent="تعذر تحميل الحسابات المحفوظة. تحقق من الاتصال ثم أعد المحاولة.";});
  }
  function curtainWindowHtml(w,ri,wi,count,windowCost){
    var L=layers(w),rod="";
    for(var i=1;i<=L;i++){rod+='<div><label>طول السيخ '+(L>1?i:"")+' (متر)</label><input type="number" min="0" step=".01" data-w="'+wi+'" data-k="rl'+i+'" value="'+esc(w["rl"+i])+'"></div><div><label>سعر متر السيخ '+(L>1?i:"")+'</label><input type="number" min="0" step=".01" data-w="'+wi+'" data-k="rp'+i+'" value="'+esc(w["rp"+i])+'"></div>';}
    var m=metrics(w);
    return '<div class="win" data-window="'+wi+'"><div class="actions" style="justify-content:space-between;margin-top:0"><h3>النافذة '+(wi+1)+'</h3>'+(count>1?'<button class="btn danger" data-del-window="'+wi+'">حذف النافذة</button>':'')+'</div>'+
      '<div class="grid"><div><label>عرض النافذة (سم)</label><input type="number" min="0" step=".1" data-w="'+wi+'" data-k="w" value="'+esc(w.w)+'"></div><div><label>الارتفاع (سم)</label><input type="number" min="0" step=".1" data-w="'+wi+'" data-k="h" value="'+esc(w.h)+'"></div>'+
      '<div class="full"><label>طريقة أخذ الارتفاع</label><select data-w="'+wi+'" data-k="hb">'+options(HEIGHT_BASES,w.hb)+'</select></div>'+
      (w.hb===HEIGHT_BASES[2]||w.hb===HEIGHT_BASES[3]?'<div class="full"><label>تفاصيل الارتفاع / الفراغ</label><input data-w="'+wi+'" data-k="hd" value="'+esc(w.hd)+'" placeholder="مثال: فراغ 5 سم عن الأرض"></div>':'')+
      '<div><label>نوع الستارة</label><select data-w="'+wi+'" data-k="type">'+options(CURTAIN_TYPES,w.type)+'</select></div><div><label>مكان التركيب</label><select data-w="'+wi+'" data-k="mount">'+options(MOUNTS,w.mount)+'</select></div>'+
      '<div><label>موديل الستارة</label><select data-w="'+wi+'" data-k="model">'+options(MODELS,w.model)+'</select></div><div><label>نسبة الكشكشة</label><input type="number" min=".1" step=".1" data-w="'+wi+'" data-k="full" value="'+esc(w.full)+'"></div>'+
      '<div><label>عدد الطبقات</label><select data-w="'+wi+'" data-k="lay">'+options(LAYERS,w.lay)+'</select></div>'+
      '<div class="full check"><label><input type="checkbox" data-w="'+wi+'" data-k="lining"'+(w.lining?' checked':'')+'> مع بطانة</label><label><input type="checkbox" data-w="'+wi+'" data-k="velvet"'+(w.velvet?' checked':'')+'> مخمل على الأطراف</label></div>'+
      (w.velvet?'<div><label>أمتار الشيفون</label><input type="number" min="0" step=".1" data-w="'+wi+'" data-k="chm" value="'+esc(w.chm)+'"></div><div><label>أمتار المخمل</label><input type="number" min="0" step=".1" data-w="'+wi+'" data-k="vlm" value="'+esc(w.vlm)+'"></div>':'')+
      (w.lining?'<div class="full"><label>أمتار البطانة (اتركها فارغة لحساب الافتراضي)</label><input type="number" min="0" step=".1" data-w="'+wi+'" data-k="lm" value="'+esc(w.lm)+'"></div>':'')+
      '<div class="full"><label>ملاحظات</label><textarea data-w="'+wi+'" data-k="note">'+esc(w.note)+'</textarea></div><div class="full"><b>السيخ / السياخ</b></div>'+rod+
      '<div class="full subresult" data-window-summary>القماش المحسوب: <b>'+fmt(m.fabric)+' م</b> — الارتفاع النهائي بعد إضافة 25 سم: <b>'+esc(U.finalH(w.h))+' سم</b> — قيمة النافذة: <b>'+fmt(windowCost||0)+'</b> — '+(m.hasRings?'الحلقات: <b>'+m.rings+'</b> (6 لكل متر، والعدد زوجي)':'لا توجد حلقات لهذا الموديل')+
      (w.lining?' — البطانة الافتراضية: '+fmt(m.liningDefault)+' م':'')+'</div></div></div>';
  }
  function curtainRoomHtml(r,ri){
    var c=roomCalc(r),p=r.price,metricList=r.wins.map(metrics),windowCosts=U.curtainWindowBreakdown(p,r.wins,metricList,c.total);
    function priceField(k,label){return '<div><label>'+label+'</label><input type="number" min="0" step=".01" data-price="'+k+'" value="'+esc(p[k])+'"></div>';}
    var breakdown=c.rows.filter(function(x){return x[1]>0||x[4]>0;}).map(function(x){return '<div>'+esc(x[0])+': '+fmt(x[1])+' '+esc(x[3])+' × '+fmt(x[2])+' = <b>'+fmt(x[4])+'</b></div>';}).join("");
    return '<section class="room" data-room="'+ri+'"><div class="grid"><div class="full"><label>اسم الغرفة</label><input data-room-name value="'+esc(r.name)+'" placeholder="مثال: غرفة الجلوس"></div></div>'+
      r.wins.map(function(w,wi){return curtainWindowHtml(w,ri,wi,r.wins.length,windowCosts[wi]);}).join("")+
      '<div class="actions"><button class="btn alt" data-add-window>+ إضافة نافذة</button>'+(rooms.length>1?'<button class="btn danger" data-del-room>حذف الغرفة</button>':'')+'</div>'+
      '<div class="subresult" data-room-fabric>إجمالي قماش الغرفة: <b>'+fmt(U.roomFabricTotal(r.wins.map(fabric)))+' متر</b></div>'+
      '<div class="panel" style="margin-top:12px"><h3>أسعار وتكلفة الغرفة</h3><div class="grid">'+
      priceField("fab","سعر متر القماش")+priceField("chf","سعر متر الشيفون")+priceField("vel","سعر متر المخمل")+priceField("tail","أجور الخياط للمتر")+priceField("lin","سعر متر البطانة")+priceField("ltail","أجور خياطة البطانة للمتر")+priceField("inst","أجور التركيب لكل طبقة/نافذة")+priceField("ring","سعر الحلقة الواحدة")+priceField("bases","عدد القواعد")+priceField("basev","سعر القاعدة الواحدة")+
      '</div><div class="result" data-room-cost><div data-breakdown>'+(breakdown||"أدخل القياسات والأسعار لعرض التفاصيل.")+'</div><div>إجمالي الغرفة: <strong>'+fmt(c.total)+'</strong></div></div></div></section>';
  }
  function curtain(){
    var html='<div class="panel"><h2>حساب الستائر القماشية</h2><p class="muted">يمكنك إضافة عدة غرف، وداخل كل غرفة عدة نوافذ. الحساب يستعمل نفس دوال القياس والتكلفة الأصلية.</p></div>'+
      rooms.map(curtainRoomHtml).join("")+
      '<div class="actions"><button class="btn" id="add-room">+ إضافة غرفة</button></div><div class="panel" style="margin-top:12px"><label>اسم الحساب للحفظ</label><input id="curtain-title" maxlength="120" placeholder="مثال: منزل أحمد — الصالون وغرف النوم"><div class="actions"><button class="btn" id="save-curtain">حفظ الحساب</button></div><div id="curtain-save-status" class="muted" role="status"></div></div><div class="result" id="curtain-summary">'+curtainSummary()+'</div>';
    var v=build(html),body=v.body;
    body.addEventListener("input",function(e){updateCurtainField(e.target,false);});
    body.addEventListener("change",function(e){updateCurtainField(e.target,true);});
    body.addEventListener("click",function(e){
      var b=e.target.closest("button");if(!b)return;
      var roomEl=b.closest("[data-room]"),ri=roomEl?+roomEl.getAttribute("data-room"):-1;
      if(b.id==="add-room"){rooms.push(newRoom());render();return;}
      if(b.id==="save-curtain"){saveCurtain();return;}
      if(ri<0)return;
      if(b.hasAttribute("data-add-window")){rooms[ri].wins.push(newWindow());render();return;}
      if(b.hasAttribute("data-del-window")){if(rooms[ri].wins.length>1){rooms[ri].wins.splice(+b.getAttribute("data-del-window"),1);render();}return;}
      if(b.hasAttribute("data-del-room")){if(rooms.length>1){rooms.splice(ri,1);render();}return;}
    });
  }
  function updateCurtainField(el,rerender){
    var roomEl=el.closest("[data-room]");if(!roomEl)return;
    var ri=+roomEl.getAttribute("data-room"),r=rooms[ri];if(!r)return;
    if(el.hasAttribute("data-room-name")){r.name=el.value;return;}
    if(el.hasAttribute("data-price")){r.price[el.getAttribute("data-price")]=el.value;refreshRoom(ri);return;}
    var wi=el.getAttribute("data-w"),key=el.getAttribute("data-k");if(wi===null||!key)return;
    var w=r.wins[+wi];if(!w)return;
    w[key]=el.type==="checkbox"?el.checked:el.value;
    var structural=key==="model"||key==="lay"||key==="velvet"||key==="lining"||key==="hb";
    if(key==="model"&&MODEL_FULL[w.model])w.full=MODEL_FULL[w.model];
    if(structural&&rerender){render();return;}
    refreshRoom(ri);
  }
  function refreshRoom(ri){
    var el=mount.querySelector('[data-room="'+ri+'"]'),r=rooms[ri];if(!el||!r)return;
    var c=roomCalc(r),breakdown=c.rows.filter(function(x){return x[1]>0||x[4]>0;}).map(function(x){return '<div>'+esc(x[0])+': '+fmt(x[1])+' '+esc(x[3])+' × '+fmt(x[2])+' = <b>'+fmt(x[4])+'</b></div>';}).join("");
    el.querySelectorAll("[data-window]").forEach(function(wel,wi){
      var w=r.wins[wi],m=metrics(w),target=wel.querySelector("[data-window-summary]");
      if(target)target.innerHTML='القماش المحسوب: <b>'+fmt(m.fabric)+' م</b> — الارتفاع النهائي بعد إضافة 25 سم: <b>'+esc(U.finalH(w.h))+' سم</b> — قيمة النافذة: <b>'+fmt(U.curtainWindowBreakdown(r.price,r.wins,r.wins.map(metrics),c.total)[wi]||0)+'</b> — '+(m.hasRings?'الحلقات: <b>'+m.rings+'</b> (6 لكل متر، والعدد زوجي)':'لا توجد حلقات لهذا الموديل')+(w.lining?' — البطانة الافتراضية: '+fmt(m.liningDefault)+' م':'');
    });
    var rf=el.querySelector("[data-room-fabric]");if(rf)rf.innerHTML='إجمالي قماش الغرفة: <b>'+fmt(U.roomFabricTotal(r.wins.map(fabric)))+' متر</b>';
    var bd=el.querySelector("[data-breakdown]");if(bd)bd.innerHTML=breakdown||"أدخل القياسات والأسعار لعرض التفاصيل.";
    var rc=el.querySelector("[data-room-cost]");if(rc){var total=rc.querySelector("strong");if(total)total.textContent=fmt(c.total);}
    var summary=mount.querySelector("#curtain-summary");if(summary)summary.innerHTML=curtainSummary();
  }
  async function saveCurtain(){
    var titleEl=mount.querySelector("#curtain-title"),status=mount.querySelector("#curtain-save-status");
    var title=titleEl&&titleEl.value.trim();
    if(!title){if(status)status.textContent="اكتب اسماً للحساب قبل الحفظ.";return;}
    if(status)status.textContent="جارٍ حفظ الحساب...";
    var fabricTotal=0,costTotal=0,windowCount=0;
    rooms.forEach(function(r){fabricTotal+=U.roomFabricTotal(r.wins.map(fabric));costTotal+=roomCalc(r).total;windowCount+=r.wins.length;});
    try{
      await root.KhushfaMeasurementRecords.save({type:"curtain",title:title,payload:{rooms:rooms},result:{total:Math.round(costTotal*100)/100,fabricMeters:Math.round(fabricTotal*10)/10,roomCount:rooms.length,windowCount:windowCount}});
      if(status)status.textContent="تم حفظ الحساب بنجاح في مساحة المدير.";
    }catch(error){if(status)status.textContent="لم يتم الحفظ: "+(error&&error.message?error.message:"تحقق من الاتصال والصلاحية.");}
  }
  function curtainSummary(){
    var fabricTotal=0,costTotal=0,windowCount=0;
    rooms.forEach(function(r){fabricTotal+=U.roomFabricTotal(r.wins.map(fabric));costTotal+=roomCalc(r).total;windowCount+=r.wins.length;});
    return 'عدد الغرف: <b>'+rooms.length+'</b> — عدد النوافذ: <b>'+windowCount+'</b><br>إجمالي القماش: <b>'+fmt(fabricTotal)+' متر</b><br>إجمالي قيمة الستائر: <strong>'+fmt(costTotal)+'</strong>';
  }
  function roller(){
    var app=build('<div class="panel"><h2>حساب ستائر الرول</h2><p class="muted">تضاف 25 سم إلى الارتفاع ويطبق الحد الأدنى لمساحة القطعة.</p><div id="rparts"></div><div class="actions"><button class="btn alt" id="radd">+ إضافة قطعة</button></div><div class="grid" style="margin-top:12px"><div><label>سعر المتر المربع</label><input id="rp" type="number" min="0" step=".01" value="'+esc(rollerPrice)+'"></div><div><label>أجور التركيب</label><input id="ri" type="number" min="0" step=".01" value="'+esc(rollerInstall)+'"></div><div><label>نوع الرول</label><select id="rpProduct"><option value="">اختر نوع الرول</option>'+ROLLER_PRODUCTS.map(function(p){return '<option value="'+p.id+'"'+(p.id===rollerProductId?" selected":"")+' >'+esc(p.name)+' — '+fmt(p.cost)+' /م²</option>';}).join("")+'</select></div><div><label>تكلفة المتر المربع (تلقائية حسب النوع ويمكن تعديلها)</label><input id="rcost" type="number" min="0" step=".01" value="'+esc(rollerUnitCost)+'"></div></div><div class="actions"><button class="btn" id="rcalc">احسب</button></div><div class="panel" style="margin-top:12px"><label>اسم الحساب للحفظ</label><input id="roller-title" maxlength="120" placeholder="مثال: رول زينيز — منزل أحمد"><div class="actions"><button class="btn" id="save-roller">حفظ الحساب</button></div><div id="roller-save-status" class="muted" role="status"></div></div><div class="result" id="rres">أدخل قياسات القطع ثم اضغط احسب.</div></div>');
    function pieceSummary(p){return 'الارتفاع النهائي (+25 سم): <b>'+esc(U.finalH(p.height))+' سم</b> — المساحة المحسوبة (الحد الأدنى 2 م²): <b>'+fmt(U.pieceArea(p.width,p.height)||0)+' م²</b>';}
    function draw(){var list=app.app.querySelector("#rparts");list.innerHTML="";pieces.forEach(function(p,i){var box=document.createElement("div");box.className="piece";box.innerHTML='<b>القطعة '+(i+1)+'</b>'+(pieces.length>1?' <button class="btn danger" data-del="'+i+'">حذف</button>':'')+'<div class="grid"><div><label>العرض (سم)</label><input type="number" min="0" step=".1" data-w="'+i+'" value="'+esc(p.width)+'"></div><div><label>الارتفاع (سم)</label><input type="number" min="0" step=".1" data-h="'+i+'" value="'+esc(p.height)+'"></div></div><div class="subresult" data-piece-summary>'+pieceSummary(p)+'</div>';list.appendChild(box);});}
    draw();
    function showRollerResult(result){
      app.app.querySelector("#rres").innerHTML='المساحة المحسوبة: <strong>'+fmt(result.area)+' م²</strong><br>قيمة الرول: <strong>'+fmt(result.value)+'</strong><br>التكلفة التقديرية: <strong>'+fmt(result.cost)+'</strong><br>الإجمالي مع التركيب: <strong>'+fmt(result.total)+'</strong>';
    }
    if(rollerSavedResult)showRollerResult(rollerSavedResult);
    app.app.addEventListener("input",function(e){
      if(e.target.matches("#rparts input, #rp, #ri, #rcost")){
        rollerSavedResult=null;
        app.app.querySelector("#rres").textContent="تم تعديل البيانات. اضغط احسب لتحديث النتائج.";
      }
    });
    app.app.querySelector("#rparts").addEventListener("input",function(e){var index=e.target.hasAttribute("data-w")?+e.target.getAttribute("data-w"):e.target.hasAttribute("data-h")?+e.target.getAttribute("data-h"):-1;if(index<0)return;if(e.target.hasAttribute("data-w"))pieces[index].width=e.target.value;if(e.target.hasAttribute("data-h"))pieces[index].height=e.target.value;var box=e.target.closest(".piece"),summary=box&&box.querySelector("[data-piece-summary]");if(summary)summary.innerHTML=pieceSummary(pieces[index]);});
    app.app.querySelector("#rparts").addEventListener("click",function(e){var b=e.target.closest("[data-del]");if(b){rollerSavedResult=null;pieces.splice(+b.getAttribute("data-del"),1);draw();app.app.querySelector("#rres").textContent="تم تعديل القطع. اضغط احسب لتحديث النتائج.";}});
    app.app.querySelector("#radd").onclick=function(){if(pieces.length<100){rollerSavedResult=null;pieces.push({width:"",height:""});draw();app.app.querySelector("#rres").textContent="أدخل القياسات ثم اضغط احسب.";}};
    app.app.querySelector("#rpProduct").onchange=function(){rollerSavedResult=null;rollerProductId=this.value;var selected=ROLLER_PRODUCTS.filter(function(p){return p.id===rollerProductId;})[0];if(selected){rollerUnitCost=String(selected.cost);app.app.querySelector("#rcost").value=rollerUnitCost;}};
    app.app.querySelector("#save-roller").onclick=async function(){
      var title=app.app.querySelector("#roller-title").value.trim(),status=app.app.querySelector("#roller-save-status");
      if(!title){status.textContent="اكتب اسماً للحساب قبل الحفظ.";return;}
      status.textContent="جارٍ حفظ الحساب...";
      syncRollerInputs();
      var area=U.rollerFabric(pieces),value=U.rollerValue(area,rollerPrice),cost=U.rollerCost(area,rollerUnitCost),total=U.rollerTotal(area,rollerPrice,rollerInstall);
      try{
        await root.KhushfaMeasurementRecords.save({type:"roller",title:title,payload:{pieces:pieces,rollerPrice:rollerPrice,rollerInstall:rollerInstall,rollerUnitCost:rollerUnitCost,rollerProductId:rollerProductId},result:{area:area,value:value,cost:cost,total:total,pieceCount:pieces.length}});
        rollerSavedResult={area:area,value:value,cost:cost,total:total,pieceCount:pieces.length};
        showRollerResult(rollerSavedResult);
        status.textContent="تم حفظ الحساب بنجاح في مساحة المدير.";
      }catch(error){status.textContent="لم يتم الحفظ: "+(error&&error.message?error.message:"تحقق من الاتصال والصلاحية.");}
    };
    function syncRollerInputs(){rollerPrice=app.app.querySelector("#rp").value;rollerInstall=app.app.querySelector("#ri").value;rollerUnitCost=app.app.querySelector("#rcost").value;}
    app.app.querySelector("#rcalc").onclick=function(){syncRollerInputs();var area=U.rollerFabric(pieces);rollerSavedResult={area:area,value:U.rollerValue(area,rollerPrice),cost:U.rollerCost(area,rollerUnitCost),total:U.rollerTotal(area,rollerPrice,rollerInstall),pieceCount:pieces.length};showRollerResult(rollerSavedResult);};
  }
  function catalog(){
    var module=root.KHUSHFA_STORES_CATALOG;
    var ready=module&&typeof module.createStoresCatalogService==="function"&&root.KHUSHFA_FIREBASE&&root.KHUSHFA_FIREBASE.managerSession;
    var v=build('<div class="panel"><h2>المجموعات والمواد</h2><p class="muted">ابدأ بإنشاء بطاقة مجموعة، ثم أضف المواد داخلها. كل مادة لها بطاقة مستقلة وأسعارها ورقمها.</p></div>'+
      (!ready?'<div class="stock-note">خدمة دليل المواد غير جاهزة. أعد تحميل الصفحة بعد التحقق من الاتصال.</div>':'')+
      '<div class="grid" style="margin-top:12px"><div class="panel"><h3>إضافة مجموعة</h3><label>اسم المجموعة</label><input id="catalog-group-name" maxlength="120" placeholder="مثال: بالمن"><button class="btn" id="catalog-group-add" type="button" style="width:100%;margin-top:10px" '+(!ready?'disabled':'')+'>إنشاء بطاقة المجموعة</button></div>'+
      '<div class="panel"><h3>إضافة مادة</h3><label>المجموعة</label><select id="catalog-material-group"><option value="">اختر المجموعة</option></select><label style="margin-top:8px">اسم المادة</label><input id="catalog-material-name" maxlength="160" placeholder="مثال: بالمن رقم ١"><div class="grid" style="margin-top:8px"><div><label>رقم المادة</label><input id="catalog-material-number" maxlength="80" placeholder="1"></div><div><label>سعر الجملة ($/م)</label><input id="catalog-wholesale" type="number" min="0.01" step="0.01"></div><div><label>سعر المفرق ($/م)</label><input id="catalog-retail" type="number" min="0.01" step="0.01"></div></div><button class="btn" id="catalog-material-add" type="button" style="width:100%;margin-top:10px" '+(!ready?'disabled':'')+'>إنشاء بطاقة المادة</button></div></div>'+
      '<div id="catalog-status" class="muted" role="status" style="margin:10px 0"></div><button class="btn alt" id="catalog-publish" type="button" style="width:100%" '+(!ready?'disabled':'')+'>نشر المواد المتاحة في واجهة الموظف</button><h3 style="margin:16px 0 10px">بطاقات المجموعات</h3><div id="catalog-groups" class="cards"></div><div id="catalog-materials"></div>');
    if(!ready)return;
    var service=module.createStoresCatalogService(root.KHUSHFA_FIREBASE.firestoreApi,root.KHUSHFA_FIREBASE.db,root.KHUSHFA_FIREBASE.managerSession);
    var body=v.body,groups=[],materials=[],rollBalances=[];
    var status=body.querySelector("#catalog-status");
    function draw(){
      var select=body.querySelector("#catalog-material-group");
      select.innerHTML='<option value="">اختر المجموعة</option>'+groups.map(function(g){return '<option value="'+esc(g.id)+'">'+esc(g.name)+'</option>';}).join("");
      var groupNode=body.querySelector("#catalog-groups");
      groupNode.innerHTML=groups.map(function(g){var count=materials.filter(function(m){return m.groupId===g.id;}).length;return '<button class="card" type="button" data-catalog-group="'+esc(g.id)+'"><span>▦</span><b>'+esc(g.name)+'</b><small>'+count+' مادة</small></button>';}).join("")||'<div class="panel muted">لا توجد مجموعات بعد. أنشئ أول مجموعة.</div>';
      body.querySelectorAll("[data-catalog-group]").forEach(function(card){card.onclick=function(){var id=card.getAttribute("data-catalog-group");var group=groups.filter(function(g){return g.id===id;})[0];var items=materials.filter(function(m){return m.groupId===id;});var target=body.querySelector("#catalog-materials");target.innerHTML='<div class="panel" style="margin-top:14px"><h3>مواد مجموعة '+esc(group.name)+'</h3><div class="cards">'+(items.map(function(m){var rolls=rollBalances.filter(function(r){return r.materialId===m.id;});var total=rolls.reduce(function(sum,r){return sum+Number(r.available||0);},0);return '<div class="card"><span>▣</span><b>'+esc(m.name)+'</b><small>رقم المادة: '+esc(m.number||"—")+'</small><small>جملة: '+fmt(m.wholesalePrice)+' $ · مفرق: '+fmt(m.retailPrice)+' $</small><small>الرولات: '+rolls.length+' · الإجمالي: '+fmt(total)+' م</small><div class="muted">'+(rolls.map(function(r){return '<small>رول '+esc(r.rollId)+' — '+fmt(r.available)+' م — المستودع '+esc(r.warehouse||"—")+'</small>';}).join(""))+'</div></div>';}).join("")||'<p class="muted">لا توجد مواد ضمن هذه المجموعة بعد.</p>')+'</div></div>';};});
    }
    async function refresh(){try{var data=await service.listCatalog();groups=data.groups.filter(function(x){return x.active===true;}).sort(function(a,b){return a.name.localeCompare(b.name,"ar");});materials=data.materials.filter(function(x){return x.active===true;});rollBalances=data.rollBalances||[];draw();}catch(e){status.textContent="تعذر تحميل دليل المجموعات والمواد: "+(e.code||e.message||"خطأ");}}
    body.querySelector("#catalog-publish").onclick=async function(){
      this.disabled=true;status.textContent="جارٍ إعداد نسخة آمنة من المواد والرولات المتاحة للموظف...";
      try{var result=await service.publishEmployeeCatalog();status.textContent="تم نشر الكتالوج للموظف: "+result.rowCount+" رول في الإصدار "+result.generation+". لا يتضمن أسعار الشراء أو الأرباح.";}
      catch(e){status.textContent="تعذر نشر كتالوج الموظف: "+(e.code||e.message||"خطأ");}
      this.disabled=false;
    };
    body.querySelector("#catalog-group-add").onclick=async function(){var name=body.querySelector("#catalog-group-name").value.trim();if(!name){status.textContent="أدخل اسم المجموعة أولاً.";return;}this.disabled=true;try{var id="grp_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,7);await service.createGroup({groupId:id,name:name});body.querySelector("#catalog-group-name").value="";status.textContent="تم إنشاء بطاقة المجموعة.";await refresh();}catch(e){status.textContent="لم يتم إنشاء المجموعة: "+(e.code||e.message||"خطأ");}this.disabled=false;};
    body.querySelector("#catalog-material-add").onclick=async function(){var groupId=body.querySelector("#catalog-material-group").value,name=body.querySelector("#catalog-material-name").value.trim();if(!groupId||!name){status.textContent="اختر المجموعة واكتب اسم المادة.";return;}this.disabled=true;try{var id="mat_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,7);await service.createMaterial({materialId:id,groupId:groupId,name:name,number:body.querySelector("#catalog-material-number").value,wholesalePrice:body.querySelector("#catalog-wholesale").value,retailPrice:body.querySelector("#catalog-retail").value});body.querySelector("#catalog-material-name").value="";body.querySelector("#catalog-material-number").value="";status.textContent="تم إنشاء بطاقة المادة داخل المجموعة المحددة.";await refresh();}catch(e){status.textContent="لم يتم إنشاء المادة: "+(e.code||e.message||"خطأ");}this.disabled=false;};
    refresh();
  }
  function purchase(){
    var module=root.KHUSHFA_STORES_STOCK_PURCHASE;
    var catalogModule=root.KHUSHFA_STORES_CATALOG;
    var ready=module&&typeof module.createStoresStockPurchaseService==="function"&&catalogModule&&typeof catalogModule.createStoresCatalogService==="function"&&root.KHUSHFA_FIREBASE&&root.KHUSHFA_FIREBASE.managerSession;
    var html='<div class="panel"><h2>إدخال مشتريات المخزون</h2><p class="muted">سجّل الرولات المستلمة فعلياً. يمكنك إنشاء رول جديد أو إضافة كمية إلى رول موجود، مع حفظ تكلفة المتر ضمن سجل المدير فقط.</p></div>'+
      '<div class="stock-note">هذه الشاشة تسجل استلام المخزون وتكلفة الشراء فقط؛ لا تسجل دفعة نقدية أو حساب مورد أو فاتورة مورد. الحد الأقصى 4 رولات في العملية الواحدة. إذا أصبح رصيد رول صفراً، استخدم رقماً جديداً عند شراء رول جديد ولا تعِد استخدام رقم الرول المستنفد.</div>'+
      (!ready?'<div class="stock-note">خدمة مشتريات المخزون غير جاهزة. أعد تحميل الصفحة بعد التحقق من الاتصال.</div>':'')+
      '<div class="panel"><div id="purchase-lines"></div><div class="actions"><button class="btn alt" id="purchase-add" type="button">+ إضافة رول</button><button class="btn" id="purchase-save" type="button" '+(!ready?'disabled':'')+'>حفظ المشتريات وزيادة المخزون</button></div><div id="purchase-status" class="muted" role="status" aria-live="polite"></div></div>';
    var v=build(html),body=v.body;
    var catalogService=ready?catalogModule.createStoresCatalogService(root.KHUSHFA_FIREBASE.firestoreApi,root.KHUSHFA_FIREBASE.db,root.KHUSHFA_FIREBASE.managerSession):null;
    var materials=[],balances=[];
    function drawLines(){
      var list=body.querySelector("#purchase-lines");
      list.innerHTML=purchaseLines.map(function(line,i){
        var available=balances.filter(function(b){return b.materialId===line.materialId;});
        var existing='<option value="">رول جديد</option>'+available.map(function(b){return '<option value="'+esc(b.rollId)+'"'+(line.rollId===b.rollId?' selected':'')+'>رول '+esc(b.rollId)+' — '+fmt(b.available)+' م — المستودع '+esc(b.warehouse||"—")+'</option>';}).join("");
        var isExisting=available.some(function(b){return b.rollId===line.rollId;});
        return '<div class="stock-line" data-purchase-line="'+i+'"><div class="stock-line-head"><b>بند الشراء '+(i+1)+'</b>'+(purchaseLines.length>1?'<button class="btn danger" type="button" data-purchase-remove="'+i+'">حذف</button>':'')+'</div><div class="grid">'+
          '<div class="full"><label>المادة</label><select data-purchase-field="materialId"><option value="">اختر المادة</option>'+materials.map(function(m){return '<option value="'+esc(m.id)+'"'+(m.id===line.materialId?' selected':'')+'>'+esc(m.name)+' — رقم '+esc(m.number||"—")+'</option>';}).join("")+'</select></div>'+
          '<div class="full"><label>الرول الموجود (اختياري)</label><select data-purchase-existing>'+existing+'</select></div>'+
          (!isExisting?'<div><label>رقم الرول الجديد</label><input data-purchase-field="rollId" maxlength="80" value="'+esc(line.rollId)+'" placeholder="مثال: roll-004"></div><div><label>رقم المستودع</label><select data-purchase-field="warehouse">'+options(["1","2","3"],line.warehouse)+'</select></div>':'<div class="full muted">سيتم إضافة الكمية إلى الرول المحدد في المستودع '+esc(line.warehouse)+'.</div>')+
          '<div><label>الكمية المشتراة (متر)</label><input type="number" min="0.01" max="1000000" step="0.01" data-purchase-field="quantity" value="'+esc(line.quantity)+'"></div>'+
          '<div><label>تكلفة شراء المتر ($)</label><input type="number" min="0" step="0.01" data-purchase-field="unitCost" value="'+esc(line.unitCost)+'"></div></div></div>';
      }).join("");
      body.querySelector("#purchase-add").disabled=purchaseLines.length>=4;
    }
    function refreshCatalog(){
      return catalogService.listCatalog().then(function(data){
        materials=data.materials.filter(function(m){return m.active===true;});
        balances=(data.rollBalances||[]).filter(function(b){return Number(b.available)>0;});
        drawLines();
      });
    }
    if(ready)refreshCatalog().catch(function(e){body.querySelector("#purchase-status").textContent="تعذر تحميل المواد والرولات: "+(e.code||e.message||"خطأ");});
    drawLines();
    body.querySelector("#purchase-lines").addEventListener("input",function(e){
      var row=e.target.closest("[data-purchase-line]");if(!row)return;
      var key=e.target.getAttribute("data-purchase-field");if(!key)return;
      purchaseLines[+row.getAttribute("data-purchase-line")][key]=e.target.value;
    });
    body.querySelector("#purchase-lines").addEventListener("change",function(e){
      var row=e.target.closest("[data-purchase-line]");if(!row)return;
      var index=+row.getAttribute("data-purchase-line"),line=purchaseLines[index];
      if(e.target.hasAttribute("data-purchase-existing")){
        var rollId=e.target.value;
        var found=balances.filter(function(b){return b.materialId===line.materialId&&b.rollId===rollId;})[0];
        line.rollId=found?found.rollId:"";
        line.warehouse=found?String(found.warehouse||"1"):"1";
        drawLines();return;
      }
      var key=e.target.getAttribute("data-purchase-field");if(key)line[key]=e.target.value;
      if(key==="materialId"){line.rollId="";line.warehouse="1";drawLines();}
    });
    body.querySelector("#purchase-lines").addEventListener("click",function(e){
      var b=e.target.closest("[data-purchase-remove]");if(!b)return;
      purchaseLines.splice(+b.getAttribute("data-purchase-remove"),1);drawLines();
    });
    body.querySelector("#purchase-add").onclick=function(){
      if(purchaseLines.length>=4)return;
      purchaseLines.push({materialId:"",rollId:"",quantity:"",unitCost:"",warehouse:"1"});drawLines();
    };
    body.querySelector("#purchase-save").onclick=async function(){
      var status=body.querySelector("#purchase-status"),button=this;
      if(!ready){status.textContent="خدمة المشتريات غير جاهزة.";return;}
      var lines=purchaseLines.map(function(line){return {
        materialId:String(line.materialId||"").trim(),rollId:String(line.rollId||"").trim(),
        quantity:line.quantity,unitCost:line.unitCost,warehouse:String(line.warehouse||"")
      };});
      if(!lines.length||lines.some(function(line){return !line.materialId||!line.rollId||!line.quantity||line.unitCost===""||!line.warehouse;})){
        status.textContent="أكمل المادة ورقم الرول والكمية وتكلفة المتر والمستودع لكل بند.";return;
      }
      button.disabled=true;status.textContent="جارٍ تسجيل الشراء وتحديث أرصدة الرولات في معاملة واحدة...";
      var purchaseId="purchase-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8);
      try{
        var service=module.createStoresStockPurchaseService(root.KHUSHFA_FIREBASE.firestoreApi,root.KHUSHFA_FIREBASE.db,root.KHUSHFA_FIREBASE.managerSession);
        var result=await service.postPurchase({purchaseId:purchaseId,lines:lines});
        status.textContent="تم تسجيل "+result.rollCount+" رول. رولات جديدة: "+result.createdRollCount+" — رولات تمت زيادة كميتها: "+result.replenishedRollCount+" — رقم العملية: "+result.purchaseId;
        purchaseLines=[{materialId:"",rollId:"",quantity:"",unitCost:"",warehouse:"1"}];
        try{await refreshCatalog();}
        catch(refreshError){status.textContent="تم تسجيل الشراء بنجاح، لكن تعذر تحديث قائمة الرولات. أعد فتح الصفحة لتحديثها.";}
      }catch(error){
        status.textContent="لم يتم حفظ الشراء: "+(error&&error.code?error.code:error&&error.message?error.message:"خطأ غير معروف")+". لم تُعتمد العملية.";
      }finally{button.disabled=false;}
    };
  }
  function stocktake(){
    var module=root.KHUSHFA_STORES_OPENING_STOCKTAKE;
    var catalogModule=root.KHUSHFA_STORES_CATALOG;
    var ready=module&&typeof module.createStoresOpeningStocktake==="function"&&catalogModule&&typeof catalogModule.createStoresCatalogService==="function"&&root.KHUSHFA_FIREBASE&&root.KHUSHFA_FIREBASE.managerSession;
    var html='<div class="panel"><h2>الجرد الافتتاحي الجديد</h2><p class="muted">أدخل الرولات التي جرى عدّها فعلياً. لن تُحمّل هذه العملية أي فواتير أو مشتريات أو أرصدة قديمة.</p></div>'+
      (!ready?'<div class="stock-note">تعذر تهيئة خدمة الجرد الآمن. أعد تحميل الصفحة بعد التحقق من الاتصال.</div>':'')+
      '<div class="stock-note">كل عملية تقبل حتى 8 رولات فقط. إذا كان لديك أكثر، احفظ أول دفعة ثم أنشئ دفعة جديدة. استخدم رمزاً ثابتاً للمادة ورقماً مميزاً لكل رول.</div>'+
      '<div class="panel"><label>ملاحظة الجرد (اختياري)</label><input id="stocktake-note" maxlength="80" placeholder="مثال: جرد المستودع 1 — الدفعة الأولى"><div id="stocktake-lines"></div><div class="actions"><button class="btn alt" id="stocktake-add" type="button">+ إضافة رول</button><button class="btn" id="stocktake-save" type="button" '+(!ready?'disabled':'')+'>حفظ الجرد وإنشاء الأرصدة</button></div><div id="stocktake-status" class="muted" role="status" aria-live="polite"></div></div>';
    var v=build(html),body=v.body;
    var catalogService=ready?catalogModule.createStoresCatalogService(root.KHUSHFA_FIREBASE.firestoreApi,root.KHUSHFA_FIREBASE.db,root.KHUSHFA_FIREBASE.managerSession):null;
    var catalogMaterials=[],catalogGroups=[];
    function groupName(id){var g=catalogGroups.filter(function(x){return x.id===id;})[0];return g?g.name:"";}
    function drawLines(){
      var list=body.querySelector("#stocktake-lines");
      list.innerHTML=stocktakeLines.map(function(line,i){
        return '<div class="stock-line" data-stock-line="'+i+'"><div class="stock-line-head"><b>الرول '+(i+1)+'</b>'+(stocktakeLines.length>1?'<button class="btn danger" type="button" data-stock-remove="'+i+'">حذف</button>':'')+'</div><div class="grid"><div><label>المادة</label><select data-stock-field="materialId"><option value="">اختر المادة</option>'+catalogMaterials.map(function(m){return '<option value="'+esc(m.id)+'"'+(m.id===line.materialId?' selected':'')+'>'+esc(m.name)+' — '+esc(groupName(m.groupId))+'</option>';}).join("")+'</select></div><div><label>رقم الرول</label><input data-stock-field="rollId" value="'+esc(line.rollId)+'" maxlength="100" placeholder="مثال: roll-001"></div><div><label>الكمية بالمتر</label><input type="number" min="0.01" max="1000000" step="0.01" data-stock-field="quantity" value="'+esc(line.quantity)+'" placeholder="مثال: 15"></div><div><label>تكلفة شراء المتر ($)</label><input type="number" min="0" max="100000000" step="0.0001" data-stock-field="unitCost" value="'+esc(line.unitCost)+'" placeholder="مثال: 2.50"></div><div><label>رقم المستودع</label><select data-stock-field="warehouse">'+options(["1","2","3"],line.warehouse)+'</select></div></div></div>';
      }).join("");
      body.querySelector("#stocktake-add").disabled=stocktakeLines.length>=8;
    }
    if(ready){catalogService.listCatalog().then(function(data){catalogGroups=data.groups;catalogMaterials=data.materials.filter(function(m){return m.active===true;});drawLines();}).catch(function(){var s=body.querySelector("#stocktake-status");if(s)s.textContent="تعذر تحميل بطاقات المواد. أنشئ المواد أو تحقق من الاتصال أولاً.";});}
    drawLines();
    body.querySelector("#stocktake-lines").addEventListener("input",function(e){
      var row=e.target.closest("[data-stock-line]");if(!row)return;
      var key=e.target.getAttribute("data-stock-field");if(!key)return;
      stocktakeLines[+row.getAttribute("data-stock-line")][key]=e.target.value;
    });
    body.querySelector("#stocktake-lines").addEventListener("change",function(e){
      var row=e.target.closest("[data-stock-line]");if(!row)return;
      var key=e.target.getAttribute("data-stock-field");if(!key)return;
      stocktakeLines[+row.getAttribute("data-stock-line")][key]=e.target.value;
    });
    body.querySelector("#stocktake-add").onclick=function(){
      if(stocktakeLines.length>=8)return;
      stocktakeLines.push({materialId:"",rollId:"",quantity:"",unitCost:"",warehouse:"1"});drawLines();
    };
    body.querySelector("#stocktake-lines").addEventListener("click",function(e){
      var b=e.target.closest("[data-stock-remove]");if(!b)return;
      stocktakeLines.splice(+b.getAttribute("data-stock-remove"),1);drawLines();
    });
    body.querySelector("#stocktake-save").onclick=async function(){
      var status=body.querySelector("#stocktake-status"),button=this;
      if(!ready){status.textContent="خدمة الجرد غير جاهزة.";return;}
      var note=body.querySelector("#stocktake-note").value.trim();
      var lines=stocktakeLines.map(function(line){return {materialId:line.materialId.trim(),rollId:line.rollId.trim(),quantity:line.quantity,unitCost:line.unitCost,warehouse:line.warehouse};});
      if(!lines.length||lines.some(function(line){return !line.materialId||!line.rollId||!line.quantity||line.unitCost===""||!Number.isFinite(Number(line.unitCost))||Number(line.unitCost)<0;})){
        status.textContent="أكمل المادة ورقم الرول والكمية وتكلفة شراء المتر بالدولار لكل سطر.";return;
      }
      button.disabled=true;status.textContent="جارٍ تسجيل الجرد في معاملة واحدة...";
      var stocktakeId="opening-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8);
      try{
        var service=module.createStoresOpeningStocktake(root.KHUSHFA_FIREBASE.firestoreApi,root.KHUSHFA_FIREBASE.db,root.KHUSHFA_FIREBASE.managerSession);
        var result=await service.createOpeningStocktake({stocktakeId:stocktakeId,lines:lines});
        status.textContent="تم تسجيل "+result.rollCount+" رول بنجاح. رقم العملية: "+result.stocktakeId+(note?" — "+note:"");
        stocktakeLines=[{materialId:"",rollId:"",quantity:"",unitCost:"",warehouse:"1"}];drawLines();button.disabled=false;
      }catch(error){
        status.textContent="لم يتم حفظ الجرد: "+(error&&error.code?error.code:error&&error.message?error.message:"خطأ غير معروف")+". لم تُعتمد العملية.";
        button.disabled=false;
      }
    };
  }
  function sales(){var v=build('<div class="panel"><h2>المبيعات</h2><p class="muted">فاتورة مبيع مرتبطة بدليل المواد والرولات في مساحة المتجر الجديدة.</p></div><div id="manager-sales-root"></div>');var target=v.body.querySelector("#manager-sales-root");if(!root.KHUSHFA_MANAGER_SALES||typeof root.KHUSHFA_MANAGER_SALES.render!=="function"){target.innerHTML='<div class="stock-note">واجهة البيع غير جاهزة. أعد تحميل التطبيق بعد التحقق من الاتصال.</div>';return;}root.KHUSHFA_MANAGER_SALES.render(target);}\n  function render(){if(page==="curtain")curtain();else if(page==="roller")roller();else if(page==="stocktake")stocktake();else if(page==="catalog")catalog();else if(page==="purchase")purchase();else if(page==="sales")sales();else home();}
  root.KhushfaManagerApp=Object.freeze({render:render,calculations:U,rollerProducts:ROLLER_PRODUCTS});
  render();
})(window);
