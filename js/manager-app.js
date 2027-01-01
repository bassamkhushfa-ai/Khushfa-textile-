/* Fresh manager measurement workspace. No legacy records or storage are read. */
(function (root) {
  "use strict";
  var U = root.KhushfaMeasureUtils;
  var mount = document.getElementById("khushfaApp");
  if (!U || !mount) throw new Error("تعذر تهيئة واجهة المدير أو وحدة الحسابات.");
  var page = "home", pieces = [{ width: "", height: "" }], toolsContainer = null, stocktakeLines = [{ materialId: "", rollId: "", quantity: "", unitCost: "", warehouse: "1" }], purchaseLines = [{ materialId: "", rollId: "", quantity: "", unitCost: "", warehouse: "1" }];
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
  function home(){
    var v=build('<div class="panel"><h2>مرحباً بك</h2><p class="muted">بداية جديدة دون استيراد فواتير أو أرصدة أو حركات مخزون قديمة.</p></div><div class="cards" style="margin-top:12px"><button class="card" data-page="curtain"><span>🪟</span><b>الستائر القماشية</b><small>حساب متعدد الغرف والنوافذ مع تفاصيل القماش والبطانة والمخمل والسيخ والتكلفة.</small></button><button class="card" data-page="roller"><span>▤</span><b>ستائر الرول</b><small>حساب مساحة القطع والحد الأدنى للمساحة والتكلفة.</small></button><button class="card" data-page="sales"><span>🧾</span><b>المبيعات</b><small>فاتورة جديدة مع اختيار رقم الرول يدوياً وحفظ ذري.</small></button><button class="card" data-page="catalog"><span>▦</span><b>المجموعات والمواد</b><small>بطاقات المجموعات ثم بطاقات المواد التابعة لكل مجموعة.</small></button><button class="card" data-page="stocktake"><span>▤</span><b>الجرد الافتتاحي</b><small>إدخال رولات الجرد الجديد وإنشاء أرصدة البداية دون استيراد المخزون القديم.</small></button><button class="card" data-page="purchase"><span>＋</span><b>إدخال مشتريات المخزون</b><small>إضافة رول جديد أو زيادة كمية رول قائم مع حفظ تكلفة الشراء.</small></button><button class="card" data-page="movements"><span>↕</span><b>تسوية حركة مخزون</b><small>إدخال أو إخراج أو تسوية كمية رول مع تحديث التكلفة المحاسبية.</small></button><button class="card" data-page="transfer"><span>⇄</span><b>نقل بين المستودعات</b><small>نقل كمية بين رولين للمادة نفسها مع الحفاظ على قيمة التكلفة.</small></button><button class="card" data-page="customer-accounts"><span>👤</span><b>حسابات الزبائن</b><small>إنشاء الحسابات وتعديل بياناتها وأرشفة الحسابات المسددة.</small></button><button class="card" data-page="employees"><span>🛡️</span><b>إدارة الموظفين</b><small>عرض الموظفين وتفعيل أو تعطيل صلاحية الدخول.</small></button></div>');
    v.body.querySelectorAll("[data-page]").forEach(function(b){b.onclick=function(){page=b.getAttribute("data-page");if(page==="roller")rollerSavedResult=null;render();};});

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
      '<div class="actions"><button class="btn" id="add-room">+ إضافة غرفة</button></div><div class="result" id="curtain-summary">'+curtainSummary()+'</div>';
    var v=build(html),body=v.body;
    body.addEventListener("input",function(e){updateCurtainField(e.target,false);});
    body.addEventListener("change",function(e){updateCurtainField(e.target,true);});
    body.addEventListener("click",function(e){
      var b=e.target.closest("button");if(!b)return;
      var roomEl=b.closest("[data-room]"),ri=roomEl?+roomEl.getAttribute("data-room"):-1;
      if(b.id==="add-room"){rooms.push(newRoom());render();return;}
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
  function curtainSummary(){
    var fabricTotal=0,costTotal=0,windowCount=0;
    rooms.forEach(function(r){fabricTotal+=U.roomFabricTotal(r.wins.map(fabric));costTotal+=roomCalc(r).total;windowCount+=r.wins.length;});
    return 'عدد الغرف: <b>'+rooms.length+'</b> — عدد النوافذ: <b>'+windowCount+'</b><br>إجمالي القماش: <b>'+fmt(fabricTotal)+' متر</b><br>إجمالي قيمة الستائر: <strong>'+fmt(costTotal)+'</strong>';
  }
  function roller(){
    var app=build('<div class="panel"><h2>حساب ستائر الرول</h2><p class="muted">تضاف 25 سم إلى الارتفاع ويطبق الحد الأدنى لمساحة القطعة.</p><div id="rparts"></div><div class="actions"><button class="btn alt" id="radd">+ إضافة قطعة</button></div><div class="grid" style="margin-top:12px"><div><label>سعر المتر المربع</label><input id="rp" type="number" min="0" step=".01" value="'+esc(rollerPrice)+'"></div><div><label>أجور التركيب</label><input id="ri" type="number" min="0" step=".01" value="'+esc(rollerInstall)+'"></div><div><label>نوع الرول</label><select id="rpProduct"><option value="">اختر نوع الرول</option>'+ROLLER_PRODUCTS.map(function(p){return '<option value="'+p.id+'"'+(p.id===rollerProductId?" selected":"")+' >'+esc(p.name)+' — '+fmt(p.cost)+' /م²</option>';}).join("")+'</select></div><div><label>تكلفة المتر المربع (تلقائية حسب النوع ويمكن تعديلها)</label><input id="rcost" type="number" min="0" step=".01" value="'+esc(rollerUnitCost)+'"></div></div><div class="actions"><button class="btn" id="rcalc">احسب</button></div><div class="result" id="rres">أدخل قياسات القطع ثم اضغط احسب.</div></div>');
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
    function syncRollerInputs(){rollerPrice=app.app.querySelector("#rp").value;rollerInstall=app.app.querySelector("#ri").value;rollerUnitCost=app.app.querySelector("#rcost").value;}
    app.app.querySelector("#rcalc").onclick=function(){syncRollerInputs();var area=U.rollerFabric(pieces);rollerSavedResult={area:area,value:U.rollerValue(area,rollerPrice),cost:U.rollerCost(area,rollerUnitCost),total:U.rollerTotal(area,rollerPrice,rollerInstall),pieceCount:pieces.length};showRollerResult(rollerSavedResult);};
  }
  function catalog(){
    var reader=root.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER;
    var ready=reader&&typeof reader.createProductionStoresInventoryCatalogReader==="function"&&
      root.KHUSHFA_FIREBASE&&root.KHUSHFA_FIREBASE.managerSession;
    var v=build('<div class="panel"><h2>المجموعات والمواد</h2><p class="muted">عرض قراءة فقط من مخزون المتجر وفق بنية Firestore المنشورة حالياً. لا يتم إنشاء مجموعات أو مواد من هذه الشاشة.</p><div class="actions"><button class="btn" id="catalog-new-stocktake" type="button">+ إضافة مادة عبر الجرد الافتتاحي</button></div></div>'+
      '<div class="stock-note">ملاحظة توافق: قواعد الإنتاج الحالية لا تسمح بمسارات مستقلة لأسماء المجموعات والمواد. لذلك يظهر معرّف المجموعة المخزّن كما هو، وتظهر الأسعار غير الصالحة على أنها غير متاحة. لم نستخدم مسارات قد تُرفض أو توسّع الصلاحيات.</div>'+
      (!ready?'<div class="stock-note">قارئ المخزون المتوافق غير جاهز. لم يتم استخدام مسارات الكتالوج التطويرية.</div>':'')+
      '<div id="catalog-status" class="muted" role="status" aria-live="polite" style="margin:10px 0"></div>'+
      '<h3 style="margin:16px 0 10px">المجموعات الموجودة</h3><div id="catalog-groups" class="cards"></div><div id="catalog-materials"></div>');
    if(!ready)return;
    var api=root.KHUSHFA_FIREBASE.firestoreApi,db=root.KHUSHFA_FIREBASE.db,session=root.KHUSHFA_FIREBASE.managerSession;
    var service=reader.createProductionStoresInventoryCatalogReader(api,db,session);
    var body=v.body,status=body.querySelector("#catalog-status"),groups=[],materials=[];
    body.querySelector("#catalog-new-stocktake").onclick=function(){page="stocktake";render();};
    function price(value){return value==null?"غير متاح":fmt(value)+" $/م";}
    function draw(){
      var groupNode=body.querySelector("#catalog-groups");
      groupNode.innerHTML=groups.map(function(g){
        var count=materials.filter(function(m){return m.groupId===g.id;}).length;
        return '<button class="card" type="button" data-catalog-group="'+esc(g.id)+'"><span>▦</span><b>'+esc(g.name)+'</b><small>'+count+' مادة</small><small>معرّف المجموعة'+(g.nameSource==="stored-group-id"?" (لا يتوفر اسم وصفي محفوظ)":"")+'</small></button>';
      }).join("")||'<div class="panel muted">لا توجد مواد مسجلة بعد. ابدأ بإضافة أول مادة من خلال الجرد الافتتاحي الجديد.</div>';
      body.querySelectorAll("[data-catalog-group]").forEach(function(card){
        card.onclick=function(){
          var id=card.getAttribute("data-catalog-group");
          var group=groups.filter(function(g){return g.id===id;})[0];if(!group)return;
          var items=materials.filter(function(m){return m.groupId===id;});
          body.querySelector("#catalog-materials").innerHTML=
            '<div class="panel" style="margin-top:14px"><h3>مواد المجموعة: '+esc(group.name)+'</h3><div class="cards">'+
            (items.map(function(m){
              var rolls=m.rolls||[];
              return '<div class="card"><span>▣</span><b>'+esc(m.name)+'</b>'+
                '<small>رقم المادة: '+esc(m.number||"—")+'</small>'+
                '<small>سعر الجملة: '+price(m.wholesalePrice)+' · سعر المفرق: '+price(m.retailPrice)+'</small>'+
                '<small>الرولات: '+rolls.length+' · الإجمالي: '+fmt(m.available)+' م</small>'+
                '<div class="muted">'+(rolls.map(function(r){return '<small>رول '+esc(r.rollId)+' — '+fmt(r.available)+' م — المستودع '+esc(r.warehouse||"غير محدد")+'</small>';}).join(""))+'</div></div>';
            }).join("")||'<p class="muted">لا توجد مواد ضمن هذه المجموعة.</p>')+'</div></div>';
        };
      });
    }
    async function refresh(){
      status.textContent="جارٍ قراءة المخزون الحالي...";
      try{
        var data=await service.listCatalog();groups=data.groups;materials=data.materials;draw();
        status.textContent="تم تحميل "+materials.length+" مادة و"+groups.length+" مجموعة من مسارات المخزون المنشورة، دون إجراء أي كتابة.";
      }catch(e){status.textContent="تعذر قراءة المخزون: "+(e.code||e.message||"خطأ غير معروف");}
    }
    refresh();
  }
  function purchase(){
    var module=root.KHUSHFA_STORES_PRODUCTION_DEPLOYED_STOCK_PURCHASE;
    var reader=root.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER;
    var firebase=root.KHUSHFA_FIREBASE||{};
    var ready=module&&typeof module.createDeployedSchemaStockPurchase==="function"&&
      reader&&typeof reader.createProductionStoresInventoryCatalogReader==="function"&&
      firebase.firestoreApi&&firebase.db&&firebase.managerSession&&firebase.managerSession.role==="manager"&&firebase.managerSession.emailVerified===true;
    var html='<div class="panel"><h2>إدخال مشتريات المخزون</h2>'+
      '<p class="muted">سجّل كمية الشراء وتكلفة المتر بالدولار لمادة موجودة. يمكنك زيادة رول قائم أو إنشاء رول جديد. لا يتم استيراد مشتريات أو فواتير قديمة.</p></div>'+
      '<div class="stock-note">تُسجل الكمية في دفتر الحركات وتُحدّث تكلفة الرول بالمتوسط المرجّح داخل معاملة واحدة. الرول القائم يحتفظ بمستودعه المسجل، أما الرول الجديد فتحدد مستودعه هنا. هذه الشاشة لا تسجل دفعة نقدية للمورد.</div>'+
      (!ready?'<div class="stock-note">خدمة المشتريات المتوافقة غير جاهزة؛ لم يتم تنفيذ أي كتابة.</div>':'')+
      '<div class="panel"><div class="grid">'+
      '<div><label>المادة</label><select id="purchase-material"><option value="">جارٍ تحميل المواد...</option></select></div>'+
      '<div><label>رقم الرول</label><input id="purchase-roll" maxlength="120" placeholder="رقم رول موجود"></div>'+
      '<div class="full check"><label><input id="purchase-new-roll" type="checkbox"> إنشاء رول جديد بهذا الرقم (تأكيد صريح)</label></div>'+
      '<div><label>اسم الرول الجديد (اختياري)</label><input id="purchase-roll-name" maxlength="120" placeholder="يستخدم للرول الجديد فقط"></div>'+
      '<div><label>الكمية المشتراة (متر)</label><input id="purchase-quantity" type="number" min="0.01" step="0.01"></div>'+
      '<div><label>تكلفة شراء المتر ($)</label><input id="purchase-unit-cost" type="number" min="0" step="0.0001"></div>'+
      '<div><label>مستودع الرول الجديد</label><select id="purchase-warehouse">'+options(["1","2","3"],"1")+'</select></div>'+
      '<div><label>المورد (اختياري)</label><input id="purchase-supplier" maxlength="160"></div>'+
      '<div><label>تاريخ الشراء</label><input id="purchase-date" type="date"></div></div>'+
      '<div class="actions"><button class="btn" id="purchase-save" type="button" '+(!ready?'disabled':'')+'>حفظ المشتريات</button></div>'+
      '<div id="purchase-status" class="muted" role="status" aria-live="polite"></div></div>';
    var v=build(html),body=v.body;
    if(!ready)return;
    var api=firebase.firestoreApi,db=firebase.db,session=firebase.managerSession;
    var status=body.querySelector("#purchase-status"),materials=[];
    var service=module.createDeployedSchemaStockPurchase(api,db,session);
    var catalog=reader.createProductionStoresInventoryCatalogReader(api,db,session);
    var today=new Date(),day=today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-"+String(today.getDate()).padStart(2,"0");
    body.querySelector("#purchase-date").value=day;
    async function refresh(){
      status.textContent="جارٍ تحميل المواد والرولات المسجلة...";
      try{
        var selector=body.querySelector("#purchase-material");
        var selectedMaterialId=selector.value;
        var data=await catalog.listCatalog();materials=data.materials||[];
        selector.innerHTML='<option value="">اختر المادة</option>'+materials.map(function(m){
          var label=m.groupName+" / "+m.name+(m.number?" / "+m.number:"");
          return '<option value="'+esc(m.materialId)+'">'+esc(label)+'</option>';
        }).join("");
        if(materials.some(function(m){return m.materialId===selectedMaterialId;})){
          selector.value=selectedMaterialId;
        }
        status.textContent=materials.length?"تم تحميل "+materials.length+" مادة.":"لا توجد مواد؛ ابدأ بالجرد الافتتاحي أولاً.";
      }catch(error){status.textContent="تعذر تحميل المواد: "+(error.code||error.message||"خطأ غير معروف");}
    }
    body.querySelector("#purchase-save").onclick=async function(){
      var button=this,materialId=body.querySelector("#purchase-material").value;
      var material=materials.filter(function(m){return m.materialId===materialId;})[0];
      var rollId=body.querySelector("#purchase-roll").value.trim();
      var quantity=body.querySelector("#purchase-quantity").value.trim();
      var unitCost=body.querySelector("#purchase-unit-cost").value.trim();
      var warehouse=body.querySelector("#purchase-warehouse").value;
      var dateValue=body.querySelector("#purchase-date").value;
      if(!material||!rollId||!quantity||!Number.isFinite(Number(quantity))||Number(quantity)<=0||
          unitCost===""||!Number.isFinite(Number(unitCost))||Number(unitCost)<0||
          !["1","2","3"].includes(warehouse)||!dateValue){
        status.textContent="أكمل المادة ورقم الرول والكمية وتكلفة المتر والمستودع والتاريخ بشكل صحيح.";return;
      }
      var existingRoll=(material.rolls||[]).filter(function(r){return r.rollId===rollId;})[0];
      var createNewRoll=body.querySelector("#purchase-new-roll").checked;
      if((!existingRoll&&!createNewRoll)||(existingRoll&&createNewRoll)){
        status.textContent=existingRoll?
          "هذا الرول موجود بالفعل؛ أزل علامة إنشاء رول جديد لإضافة الكمية إليه.":
          "رقم الرول غير موجود. أكد خيار إنشاء رول جديد إذا كنت تقصد ذلك.";
        return;
      }
      var line={
        materialId:material.materialId,rollId:rollId,
        rollName:existingRoll?existingRoll.name:(body.querySelector("#purchase-roll-name").value.trim()||"رول"),
        name:material.name+(material.number?" / "+material.number:""),
        quantity:Number(quantity),unitCost:Number(unitCost),
        warehouse:existingRoll?String(existingRoll.warehouse):warehouse
      };
      button.disabled=true;status.textContent="جارٍ التحقق من رصيد الرول وتكلفته وحفظ الشراء...";
      try{
        var purchaseId="pur-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);
        var timestamp=new Date(dateValue+"T12:00:00").getTime();
        var result=await service.postPurchase({
          purchaseId:purchaseId,supplier:body.querySelector("#purchase-supplier").value.trim(),
          date:{day:dateValue,timestamp:timestamp},lines:[line]
        });
        status.textContent="تم تسجيل الشراء: "+fmt(result.totalQuantity)+" متر. حُدثت تكلفة الرول بالمتوسط المرجّح.";
        body.querySelector("#purchase-roll").value="";
        body.querySelector("#purchase-new-roll").checked=false;
        body.querySelector("#purchase-roll-name").value="";
        body.querySelector("#purchase-quantity").value="";
        body.querySelector("#purchase-unit-cost").value="";
        body.querySelector("#purchase-supplier").value="";
        await refresh();
      }catch(error){
        status.textContent="لم يتم تسجيل الشراء: "+(error.code||error.message||"خطأ غير معروف")+". لم تُعتمد العملية؛ راجع الرول والتكلفة والمستودع.";
      }finally{button.disabled=false;}
    };
    refresh();
  }
  function movements(){
    var module=root.KHUSHFA_STORES_PRODUCTION_DEPLOYED_STOCK_MOVEMENTS;
    var reader=root.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER;
    var firebase=root.KHUSHFA_FIREBASE||{};
    var ready=module&&typeof module.createDeployedSchemaStockMovements==="function"&&
      reader&&typeof reader.createProductionStoresInventoryCatalogReader==="function"&&
      firebase.firestoreApi&&firebase.db&&firebase.managerSession&&firebase.managerSession.role==="manager"&&firebase.managerSession.emailVerified===true;
    var html='<div class="panel"><h2>تسوية حركة المخزون</h2><p class="muted">تسجيل إدخال أو إخراج أو تسوية كمية لرول موجود. كل حركة وتحديث التكلفة يحفظان معاً.</p></div>'+
      '<div class="stock-note">الإدخال الإيجابي يتطلب تكلفة متر مؤكدة. الإخراج والتسوية السالبة يخصمان بالتكلفة المتوسطة المرجّحة. هذه الشاشة للمدير فقط.</div>'+
      (!ready?'<div class="stock-note">خدمة الحركات غير جاهزة؛ لم يتم تنفيذ أي كتابة.</div>':'')+
      '<div class="panel"><div class="grid">'+
      '<div class="full"><label>المادة</label><select id="movement-material"><option value="">جارٍ تحميل المواد...</option></select></div>'+
      '<div class="full"><label>الرول</label><select id="movement-roll" disabled><option value="">اختر المادة أولاً</option></select></div>'+
      '<div><label>نوع الحركة</label><select id="movement-type"><option value="in">إدخال كمية</option><option value="out">إخراج كمية</option><option value="adj">تسوية (+ أو -)</option></select></div>'+
      '<div><label>الكمية بالمتر</label><input id="movement-quantity" type="number" step="0.01" placeholder="مثال: 5 أو -2 للتسوية"></div>'+
      '<div><label>تكلفة المتر ($) — للإدخال الموجب</label><input id="movement-unit-cost" type="number" min="0" step="0.0001" placeholder="مطلوبة عند زيادة المخزون"></div>'+
      '<div><label>التاريخ</label><input id="movement-date" type="date"></div></div>'+
      '<div class="actions"><button class="btn" id="movement-save" type="button" '+(!ready?'disabled':'')+'>حفظ الحركة</button></div>'+
      '<div id="movement-status" class="muted" role="status" aria-live="polite"></div></div>';
    var v=build(html),body=v.body;if(!ready)return;
    var api=firebase.firestoreApi,db=firebase.db,session=firebase.managerSession;
    var service=module.createDeployedSchemaStockMovements(api,db,session);
    var catalog=reader.createProductionStoresInventoryCatalogReader(api,db,session);
    var materials=[];
    var now=new Date(),today=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
    body.querySelector("#movement-date").value=today;
    function selectedMaterial(){return materials.filter(function(m){return m.materialId===body.querySelector("#movement-material").value;})[0];}
    function drawRolls(){
      var material=selectedMaterial(),select=body.querySelector("#movement-roll");
      select.innerHTML=material?'<option value="">اختر الرول</option>'+(material.rolls||[]).map(function(r){
        return '<option value="'+esc(r.rollId)+'">'+esc(r.name||r.rollId)+' — '+esc(r.rollId)+' — '+fmt(r.available)+' م — المستودع '+esc(r.warehouse||"؟")+'</option>';
      }).join(""):'<option value="">اختر المادة أولاً</option>';
      select.disabled=!material||!(material.rolls||[]).length;
    }
    body.querySelector("#movement-material").addEventListener("change",drawRolls);
    body.querySelector("#movement-save").onclick=async function(){
      var button=this,status=body.querySelector("#movement-status"),material=selectedMaterial();
      var rollId=body.querySelector("#movement-roll").value,type=body.querySelector("#movement-type").value;
      var raw=body.querySelector("#movement-quantity").value.trim(),quantity=Number(raw);
      var costRaw=body.querySelector("#movement-unit-cost").value.trim(),unitCost=costRaw===""?undefined:Number(costRaw);
      var dateValue=body.querySelector("#movement-date").value;
      if(!material||!rollId||raw===""||!Number.isFinite(quantity)||!dateValue||
        (type==="adj"?quantity===0:quantity<=0)||((type==="in"||(type==="adj"&&quantity>0))&&(unitCost===undefined||!Number.isFinite(unitCost)||unitCost<0))){
        status.textContent="اختر المادة والرول، وأدخل كمية صحيحة وتاريخاً. الإدخال الموجب يحتاج تكلفة متر مؤكدة.";return;
      }
      button.disabled=true;status.textContent="جارٍ التحقق من دفتر الحركات والتكلفة...";
      try{
        var timestamp=new Date(dateValue+"T12:00:00").getTime();
        var result=await service.postMovement({
          movementId:"manual-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8),
          materialId:material.materialId,rollId:rollId,type:type,quantity:quantity,unitCost:unitCost,
          date:{day:dateValue,timestamp:timestamp}
        });
        status.textContent="تم حفظ الحركة. الرصيد الجديد: "+fmt(result.available)+" متر.";
        body.querySelector("#movement-quantity").value="";
        body.querySelector("#movement-unit-cost").value="";
        await refresh();
      }catch(error){status.textContent="لم تُحفظ الحركة: "+(error.code||error.message||"خطأ غير معروف")+". لم يتم اعتماد تعديل جزئي.";}
      finally{button.disabled=false;}
    };
    async function refresh(){
      try{
        var data=await catalog.listCatalog();materials=data.materials||[];
        body.querySelector("#movement-material").innerHTML='<option value="">اختر المادة</option>'+materials.map(function(m){
          return '<option value="'+esc(m.materialId)+'">'+esc(m.groupName+" / "+m.name+(m.number?" / "+m.number:""))+'</option>';
        }).join("");
        drawRolls();
      }catch(error){body.querySelector("#movement-status").textContent="تعذر تحميل المواد: "+(error.code||error.message||"خطأ");}
    }
    refresh();
  }
  function warehouseTransfer(){
    var module=root.KHUSHFA_STORES_PRODUCTION_DEPLOYED_WAREHOUSE_TRANSFER;
    var reader=root.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER;
    var firebase=root.KHUSHFA_FIREBASE||{};
    var ready=module&&typeof module.createDeployedSchemaWarehouseTransfer==="function"&&
      reader&&typeof reader.createProductionStoresInventoryCatalogReader==="function"&&
      firebase.firestoreApi&&firebase.db&&firebase.managerSession&&firebase.managerSession.role==="manager"&&firebase.managerSession.emailVerified===true;
    var html='<div class="panel"><h2>نقل الكمية بين المستودعات</h2><p class="muted">انقل كمية من رول إلى رول آخر للمادة نفسها، بشرط اختلاف المستودعين.</p></div>'+
      '<div class="stock-note">يسجل النظام حركتي إخراج وإدخال في معاملة واحدة، وينقل التكلفة المتبقية بنسبة الكمية دون اعتبارها عملية شراء جديدة.</div>'+
      (!ready?'<div class="stock-note">خدمة النقل غير جاهزة؛ لم يتم تنفيذ أي كتابة.</div>':'')+
      '<div class="panel"><div class="grid">'+
      '<div class="full"><label>المادة</label><select id="transfer-material"><option value="">جارٍ تحميل المواد...</option></select></div>'+
      '<div><label>الرول المصدر</label><select id="transfer-from" disabled><option value="">اختر المادة أولاً</option></select></div>'+
      '<div><label>الرول الوجهة</label><select id="transfer-to" disabled><option value="">اختر المادة أولاً</option></select></div>'+
      '<div><label>الكمية المنقولة (متر)</label><input id="transfer-quantity" type="number" min="0.01" step="0.01"></div>'+
      '<div><label>التاريخ</label><input id="transfer-date" type="date"></div></div>'+
      '<div class="actions"><button class="btn" id="transfer-save" type="button" '+(!ready?'disabled':'')+'>تنفيذ النقل</button></div>'+
      '<div id="transfer-status" class="muted" role="status" aria-live="polite"></div></div>';
    var v=build(html),body=v.body;if(!ready)return;
    var api=firebase.firestoreApi,db=firebase.db,session=firebase.managerSession;
    var service=module.createDeployedSchemaWarehouseTransfer(api,db,session);
    var catalog=reader.createProductionStoresInventoryCatalogReader(api,db,session);
    var materials=[];
    var now=new Date(),today=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
    body.querySelector("#transfer-date").value=today;
    function selectedMaterial(){return materials.filter(function(m){return m.materialId===body.querySelector("#transfer-material").value;})[0];}
    function drawRolls(){
      var material=selectedMaterial(),from=body.querySelector("#transfer-from"),to=body.querySelector("#transfer-to");
      var html=material?'<option value="">اختر الرول</option>'+(material.rolls||[]).map(function(r){
        return '<option value="'+esc(r.rollId)+'">'+esc(r.name||r.rollId)+' — '+esc(r.rollId)+' — '+fmt(r.available)+' م — المستودع '+esc(r.warehouse||"؟")+'</option>';
      }).join(""):'<option value="">اختر المادة أولاً</option>';
      from.innerHTML=html;to.innerHTML=html;from.disabled=!material||!(material.rolls||[]).length;to.disabled=from.disabled;
    }
    body.querySelector("#transfer-material").addEventListener("change",drawRolls);
    body.querySelector("#transfer-save").onclick=async function(){
      var button=this,status=body.querySelector("#transfer-status"),material=selectedMaterial();
      var from=body.querySelector("#transfer-from").value,to=body.querySelector("#transfer-to").value;
      var raw=body.querySelector("#transfer-quantity").value.trim(),quantity=Number(raw),dateValue=body.querySelector("#transfer-date").value;
      var rolls=material&&material.rolls||[],source=rolls.filter(function(r){return r.rollId===from;})[0],target=rolls.filter(function(r){return r.rollId===to;})[0];
      if(!material||!source||!target||from===to||String(source.warehouse)===String(target.warehouse)||
        raw===""||!Number.isFinite(quantity)||quantity<=0||!dateValue){
        status.textContent="اختر رولين مختلفين للمادة نفسها ومن مستودعين مختلفين، وأدخل كمية وتاريخاً صحيحين.";return;
      }
      if(quantity>Number(source.available)){status.textContent="الكمية أكبر من رصيد الرول المصدر ("+fmt(source.available)+" متر).";return;}
      button.disabled=true;status.textContent="جارٍ التحقق من الرصيدين والتكلفة وتنفيذ النقل...";
      try{
        var timestamp=new Date(dateValue+"T12:00:00").getTime();
        var result=await service.transfer({
          transferId:"transfer-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8),
          materialId:material.materialId,fromRollId:from,toRollId:to,quantity:quantity,
          date:{day:dateValue,timestamp:timestamp}
        });
        status.textContent="تم النقل. رصيد المصدر: "+fmt(result.from.available)+" م، ورصيد الوجهة: "+fmt(result.to.available)+" م.";
        body.querySelector("#transfer-quantity").value="";
        await refresh();
      }catch(error){status.textContent="لم يتم النقل: "+(error.code||error.message||"خطأ غير معروف")+". لم يتم اعتماد حركة منفردة.";}
      finally{button.disabled=false;}
    };
    async function refresh(){
      try{
        var data=await catalog.listCatalog();materials=data.materials||[];
        body.querySelector("#transfer-material").innerHTML='<option value="">اختر المادة</option>'+materials.map(function(m){
          return '<option value="'+esc(m.materialId)+'">'+esc(m.groupName+" / "+m.name+(m.number?" / "+m.number:""))+'</option>';
        }).join("");
        drawRolls();
      }catch(error){body.querySelector("#transfer-status").textContent="تعذر تحميل المواد: "+(error.code||error.message||"خطأ");}
    }
    refresh();
  }
  function stocktake(){
    var module=root.KHUSHFA_STORES_PRODUCTION_OPENING_STOCKTAKE;
    var ready=module&&typeof module.createDeployedSchemaOpeningStocktake==="function"&&
      root.KHUSHFA_FIREBASE&&root.KHUSHFA_FIREBASE.firestoreApi&&
      root.KHUSHFA_FIREBASE.db&&root.KHUSHFA_FIREBASE.managerSession;
    var html='<div class="panel"><h2>الجرد الافتتاحي الجديد</h2><p class="muted">أنشئ مادة جديدة لكل دفعة جرد، ثم أضف جميع رولات المادة. لا يتم تحميل أي فواتير أو مشتريات أو أرصدة قديمة.</p></div>'+
      '<div class="stock-note">كل عملية تحفظ مادة واحدة ورولاتها وتكلفة كل رول في معاملة ذرية واحدة. إذا أردت إدخال مادة أخرى، احفظ هذه الدفعة ثم ابدأ دفعة جديدة. أدخل تكلفة المتر المعروفة بالدولار؛ لا تُنشأ تكلفة تقديرية.</div>'+
      (!ready?'<div class="stock-note">خدمة الجرد المتوافقة مع مخطط Firestore المنشور غير جاهزة. لم يتم استخدام مسارات الجرد القديمة.</div>':'')+
      '<div class="panel"><h3>بيانات المادة</h3><div class="grid">'+
      '<div><label>المجموعة</label><input id="stocktake-group" maxlength="80" placeholder="مثال: بالمن"></div>'+
      '<div><label>اسم المادة</label><input id="stocktake-name" maxlength="160" placeholder="مثال: بالمن"></div>'+
      '<div><label>رقم المادة</label><input id="stocktake-number" maxlength="80" placeholder="مثال: 1"></div>'+
      '<div><label>سعر الجملة للمتر ($)</label><input id="stocktake-wholesale" type="number" min="0.0001" step="0.0001" placeholder="سعر الجملة"></div>'+
      '<div><label>سعر المفرق للمتر ($)</label><input id="stocktake-retail" type="number" min="0.0001" step="0.0001" placeholder="سعر المفرق"></div>'+
      '<div><label>حد التنبيه للمخزون (متر، اختياري)</label><input id="stocktake-min" type="number" min="0" step="0.01" placeholder="اختياري"></div>'+
      '</div></div>'+
      '<div class="panel"><h3>رولات المادة</h3><div id="stocktake-lines"></div><div class="actions"><button class="btn alt" id="stocktake-add" type="button">+ إضافة رول</button><button class="btn" id="stocktake-save" type="button" '+(!ready?'disabled':'')+'>حفظ المادة والجرد</button></div><div id="stocktake-status" class="muted" role="status" aria-live="polite"></div></div>';
    var v=build(html),body=v.body;
    var firebase=root.KHUSHFA_FIREBASE||{};
    var api=firebase.firestoreApi,db=firebase.db,session=firebase.managerSession;
    function drawLines(){
      var list=body.querySelector("#stocktake-lines");
      list.innerHTML=stocktakeLines.map(function(line,i){
        return '<div class="stock-line" data-stock-line="'+i+'"><div class="stock-line-head"><b>الرول '+(i+1)+'</b>'+(stocktakeLines.length>1?'<button class="btn danger" type="button" data-stock-remove="'+i+'">حذف</button>':'')+'</div><div class="grid">'+
          '<div><label>رقم الرول</label><input data-stock-field="rollId" maxlength="120" value="'+esc(line.rollId)+'" placeholder="مثال: 001"></div>'+
          '<div><label>الكمية بالمتر</label><input type="number" min="0.01" max="1000000" step="0.01" data-stock-field="quantity" value="'+esc(line.quantity)+'" placeholder="مثال: 15"></div>'+
          '<div><label>تكلفة شراء المتر ($)</label><input type="number" min="0" max="100000000" step="0.0001" data-stock-field="unitCost" value="'+esc(line.unitCost)+'" placeholder="مثال: 2.50"></div>'+
          '<div><label>رقم المستودع</label><select data-stock-field="warehouse">'+options(["1","2","3"],line.warehouse)+'</select></div></div></div>';
      }).join("");
      body.querySelector("#stocktake-add").disabled=stocktakeLines.length>=40;
    }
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
      if(stocktakeLines.length>=40)return;
      stocktakeLines.push({materialId:"",rollId:"",quantity:"",unitCost:"",warehouse:"1"});drawLines();
    };
    body.querySelector("#stocktake-lines").addEventListener("click",function(e){
      var button=e.target.closest("[data-stock-remove]");if(!button)return;
      stocktakeLines.splice(+button.getAttribute("data-stock-remove"),1);drawLines();
    });
    body.querySelector("#stocktake-save").onclick=async function(){
      var status=body.querySelector("#stocktake-status"),button=this;
      if(!ready){status.textContent="خدمة الجرد الجديدة غير جاهزة.";return;}
      var groupId=body.querySelector("#stocktake-group").value.trim();
      var name=body.querySelector("#stocktake-name").value.trim();
      var number=body.querySelector("#stocktake-number").value.trim();
      var wholesale=body.querySelector("#stocktake-wholesale").value.trim();
      var retail=body.querySelector("#stocktake-retail").value.trim();
      var minimum=body.querySelector("#stocktake-min").value.trim();
      if(!groupId||groupId.includes("/")||!name||!wholesale||!retail||
          !Number.isFinite(Number(wholesale))||Number(wholesale)<=0||
          !Number.isFinite(Number(retail))||Number(retail)<=0||
          (minimum!==""&&(!Number.isFinite(Number(minimum))||Number(minimum)<0))){
        status.textContent="أدخل المجموعة واسم المادة وسعري الجملة والمفرق بشكل صحيح. حد المخزون اختياري.";return;
      }
      var lines=stocktakeLines.map(function(line){return {rollId:String(line.rollId||"").trim(),quantity:String(line.quantity||"").trim(),unitCost:String(line.unitCost==null?"":line.unitCost).trim(),warehouse:String(line.warehouse||"1")};});
      if(!lines.length||lines.length>40||lines.some(function(line){
        return !line.rollId||line.rollId.includes("/")||!line.quantity||
          !Number.isFinite(Number(line.quantity))||Number(line.quantity)<=0||
          line.unitCost===""||!Number.isFinite(Number(line.unitCost))||Number(line.unitCost)<0||
          !["1","2","3"].includes(line.warehouse);
      })){
        status.textContent="أكمل رقم الرول والكمية وتكلفة المتر والمستودع لكل سطر. التكلفة الصفرية مقبولة إذا كانت مؤكدة.";return;
      }
      var ids=new Set(),duplicates=[];
      lines.forEach(function(line){if(ids.has(line.rollId))duplicates.push(line.rollId);ids.add(line.rollId);});
      if(duplicates.length){status.textContent="أرقام الرولات مكررة داخل المادة: "+duplicates.join("، ");return;}
      button.disabled=true;
      try{
        var materialId="mat-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);
        var stocktakeId="opening-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);
        var service=module.createDeployedSchemaOpeningStocktake(api,db,session);
        var result=await service.createOpeningStocktake({
          stocktakeId:stocktakeId,
          material:{id:materialId,groupId:groupId,name:name,number:number||null,ws:wholesale,rt:retail,min:minimum||null,external:false},
          rolls:lines.map(function(line){return {id:line.rollId,name:line.rollId,quantity:line.quantity,unitCost:line.unitCost,warehouse:line.warehouse};})
        });
        status.textContent="اكتمل الجرد بنجاح: أُنشئت المادة "+name+(number?" / "+number:"")+"، وسُجل "+result.rollIds.length+" رول بإجمالي "+fmt(result.totalOpeningQuantity)+" متر. تكلفة كل رول محفوظة في السجل المالي الخاص بالمدير.";
        body.querySelector("#stocktake-group").value="";
        body.querySelector("#stocktake-name").value="";
        body.querySelector("#stocktake-number").value="";
        body.querySelector("#stocktake-wholesale").value="";
        body.querySelector("#stocktake-retail").value="";
        body.querySelector("#stocktake-min").value="";
        stocktakeLines=[{materialId:"",rollId:"",quantity:"",unitCost:"",warehouse:"1"}];
        drawLines();
      }catch(error){
        status.textContent="لم يتم حفظ الجرد: "+(error&&error.code?error.code:error&&error.message?error.message:"خطأ غير معروف")+". لم تُعتمد العملية؛ راجع البيانات وحاول مجدداً.";
      }finally{button.disabled=false;}
    };
  }
  function customerAccounts(){
    var v=build('<div id="manager-customer-accounts"></div>');
    var target=v.body.querySelector("#manager-customer-accounts");
    if(!root.KHUSHFA_MANAGER_CUSTOMER_ACCOUNTS||typeof root.KHUSHFA_MANAGER_CUSTOMER_ACCOUNTS.render!=="function"){target.textContent="واجهة حسابات الزبائن غير جاهزة. أعد تحميل التطبيق.";return;}
    root.KHUSHFA_MANAGER_CUSTOMER_ACCOUNTS.render(target);
  }
  function sales(){
    var v=build('<div id="manager-sales-container"></div>');
    var target=v.body.querySelector("#manager-sales-container");
    if(!root.KHUSHFA_MANAGER_SALES||typeof root.KHUSHFA_MANAGER_SALES.render!=="function"){
      target.textContent="واجهة المبيعات غير جاهزة. أعد تحميل التطبيق.";
      return;
    }
    root.KHUSHFA_MANAGER_SALES.render(target);
    if(root.KHUSHFA_MANAGER_PRICE_RECONCILIATION&&typeof root.KHUSHFA_MANAGER_PRICE_RECONCILIATION.render==="function"){
      root.KHUSHFA_MANAGER_PRICE_RECONCILIATION.render(target);
    }
  }
  function employees(){
    var module=root.KHUSHFA_STORES_EMPLOYEE_MEMBERS;
    var inviteModule=root.KHUSHFA_STORES_EMPLOYEE_INVITES;
    var firebase=root.KHUSHFA_FIREBASE||{};
    var ready=module&&typeof module.createStoresEmployeeMembershipService==="function"&&
      inviteModule&&typeof inviteModule.createStoresEmployeeInvitationService==="function"&&
      firebase.firestoreApi&&firebase.db&&firebase.managerSession&&
      firebase.managerSession.role==="manager"&&firebase.managerSession.emailVerified===true;
    var v=build('<div class="panel"><h2>إدارة الموظفين</h2>'+
      '<p class="muted">أنشئ دعوة ببريد الموظف، ثم أرسل له رابط القبول. يجب أن يدخل الموظف بحساب موثّق يحمل البريد نفسه. يمكنك إلغاء الدعوة أو تعطيل العضوية لاحقاً.</p></div>'+
      (!ready?'<div class="stock-note">خدمة إدارة الموظفين والدعوات غير جاهزة؛ لم يتم تنفيذ أي تغيير.</div>':'')+
      '<div class="panel"><h3>دعوة موظف جديد</h3><div class="grid">'+
      '<div><label for="employee-invite-email">البريد الإلكتروني للموظف (بنفس حالة الأحرف في حسابه)</label><input id="employee-invite-email" type="email" autocomplete="email" placeholder="employee@example.com" '+(!ready?'disabled':'')+'></div>'+
      '<div><label for="employee-invite-days">مدة صلاحية الدعوة</label><select id="employee-invite-days" '+(!ready?'disabled':'')+'><option value="7">7 أيام</option><option value="14">14 يوماً</option><option value="30">30 يوماً</option></select></div></div>'+
      '<div class="actions"><button class="btn" id="employee-invite-create" type="button" '+(!ready?'disabled':'')+'>إنشاء الدعوة</button></div>'+
      '<div id="employee-invite-link-wrap" hidden><label for="employee-invite-link">رابط قبول الدعوة — انسخه وأرسله للموظف</label><input id="employee-invite-link" readonly></div>'+
      '<div id="employee-invite-status" class="muted" role="status" aria-live="polite"></div></div>'+
      '<div class="panel"><div class="actions"><button class="btn" id="employee-refresh" type="button" '+(!ready?'disabled':'')+'>تحديث القائمة</button></div>'+
      '<div id="employee-status" class="muted" role="status" aria-live="polite"></div><div id="employee-list"></div>'+
      '<h3 style="margin-top:18px">الدعوات</h3><div id="employee-invite-list"></div></div>');
    if(!ready)return;
    var service=module.createStoresEmployeeMembershipService(firebase.firestoreApi,firebase.db,firebase.managerSession);
    var invitations=inviteModule.createStoresEmployeeInvitationService(firebase.firestoreApi,firebase.db,firebase.managerSession);
    var list=v.body.querySelector("#employee-list"),status=v.body.querySelector("#employee-status");
    var inviteList=v.body.querySelector("#employee-invite-list"),inviteStatus=v.body.querySelector("#employee-invite-status");
    var inviteLinkWrap=v.body.querySelector("#employee-invite-link-wrap"),inviteLink=v.body.querySelector("#employee-invite-link");
    async function refresh(){
      status.textContent="جارٍ تحميل عضويات الموظفين...";
      list.innerHTML="";
      try{
        var employees=await service.listEmployees();
        status.textContent=employees.length?"عدد الموظفين: "+employees.length:"لا توجد حسابات موظفين مسجلة حالياً.";
        list.innerHTML=employees.map(function(employee){
          return '<div class="stock-line"><div class="stock-line-head"><strong>'+esc(employee.email)+'</strong><span class="badge">'+(employee.active?"نشط":"معطل")+'</span></div>'+
            '<div class="muted">معرّف العضوية: '+esc(employee.uid)+'</div>'+
            '<div class="actions"><button class="btn '+(employee.active?"danger":"alt")+'" type="button" data-toggle-uid="'+esc(employee.uid)+'" data-next-active="'+(!employee.active)+'">'+
            (employee.active?"تعطيل الموظف":"إعادة تفعيل الموظف")+'</button></div></div>';
        }).join("");
        await refreshInvites();
      }catch(error){status.textContent="تعذر تحميل الموظفين: "+(error.code||error.message||"خطأ غير معروف");}
    }
    async function refreshInvites(){
      inviteStatus.textContent="جارٍ تحميل الدعوات...";
      inviteList.innerHTML="";
      try{
        var rows=await invitations.listInvites();
        if(!rows.length){inviteStatus.textContent="لا توجد دعوات حتى الآن.";return;}
        inviteStatus.textContent="عدد الدعوات: "+rows.length;
        inviteList.innerHTML=rows.map(function(invite){
          var expires=invite.expiresAt&&typeof invite.expiresAt.toDate==="function"?invite.expiresAt.toDate().toLocaleString():
            invite.expiresAt&&invite.expiresAt.date instanceof Date?invite.expiresAt.date.toLocaleString():"";
          return '<div class="stock-line"><div class="stock-line-head"><strong>'+esc(invite.email)+'</strong><span class="badge">'+esc(invite.status)+'</span></div>'+
            '<div class="muted">انتهاء الصلاحية: '+esc(expires||"غير متاح")+'</div>'+
            (invite.status==="pending"?'<div class="actions"><button class="btn danger" type="button" data-revoke-invite="'+esc(invite.inviteId)+'">إلغاء الدعوة</button></div>':"")+'</div>';
        }).join("");
      }catch(error){inviteStatus.textContent="تعذر تحميل الدعوات: "+(error.code||error.message||"خطأ غير معروف");}
    }
    v.body.querySelector("#employee-invite-create").onclick=async function(){
      var button=this,email=v.body.querySelector("#employee-invite-email").value;
      var days=Number(v.body.querySelector("#employee-invite-days").value);
      button.disabled=true;inviteStatus.textContent="جارٍ إنشاء الدعوة...";
      try{
        var invite=await invitations.createInvite({email:email,expiresInDays:days});
        var url=new URL(window.location.href);
        url.searchParams.set("inviteStore",firebase.managerSession.storeId);
        url.searchParams.set("inviteId",invite.inviteId);
        inviteLink.value=url.toString();inviteLinkWrap.hidden=false;
        inviteStatus.textContent="تم إنشاء الدعوة. انسخ الرابط وأرسله إلى "+invite.email+".";
        await refreshInvites();
      }catch(error){inviteStatus.textContent="تعذر إنشاء الدعوة: "+(error.code||error.message||"تحقق من البريد الإلكتروني.");}
      finally{button.disabled=false;}
    };
    v.body.querySelector("#employee-refresh").onclick=refresh;
    v.body.addEventListener("click",async function(event){
      var toggle=event.target.closest("[data-toggle-uid]");
      if(toggle){
        var uid=toggle.getAttribute("data-toggle-uid"),active=toggle.getAttribute("data-next-active")==="true";
        toggle.disabled=true;status.textContent=active?"جارٍ تفعيل عضوية الموظف...":"جارٍ تعطيل عضوية الموظف...";
        try{await service.setEmployeeActive({uid:uid,active:active});status.textContent=active?"تم تفعيل العضوية.":"تم تعطيل العضوية.";await refresh();}
        catch(error){status.textContent="لم يتغير وضع الموظف: "+(error.code||error.message||"خطأ غير معروف");toggle.disabled=false;}
        return;
      }
      var revoke=event.target.closest("[data-revoke-invite]");
      if(revoke){
        revoke.disabled=true;inviteStatus.textContent="جارٍ إلغاء الدعوة...";
        try{await invitations.revokeInvite({inviteId:revoke.getAttribute("data-revoke-invite")});inviteStatus.textContent="تم إلغاء الدعوة.";await refreshInvites();}
        catch(error){inviteStatus.textContent="تعذر إلغاء الدعوة: "+(error.code||error.message||"خطأ غير معروف");revoke.disabled=false;}
      }
    });
    inviteLink.addEventListener("click",function(){this.select();});
    refresh();
  }
  function render(){if(page==="curtain")curtain();else if(page==="roller")roller();else if(page==="stocktake")stocktake();else if(page==="catalog")catalog();else if(page==="purchase")purchase();else if(page==="movements")movements();else if(page==="transfer")warehouseTransfer();else if(page==="sales")sales();else if(page==="customer-accounts")customerAccounts();else if(page==="employees")employees();else home();}
  root.KhushfaManagerApp=Object.freeze({render:render,calculations:U,rollerProducts:ROLLER_PRODUCTS});
  render();
})(window);
