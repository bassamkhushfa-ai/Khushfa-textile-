/* New manager shell. Calculation logic is shared; no old data is read or imported. */
(function (root) {
  "use strict";
  var U = root.KhushfaMeasureUtils;
  var mount = document.getElementById("khushfaApp");
  if (!U || !mount) throw new Error("تعذر تهيئة واجهة المدير أو وحدة الحسابات.");
  var page = "home", pieces = [{ width: "", height: "" }], toolsContainer = null;
  var css = "#khManager{direction:rtl;max-width:1180px;margin:auto;padding:16px 12px 90px;font-family:'IBM Plex Sans Arabic',sans-serif;color:#172b4d}#khManager *{box-sizing:border-box}#khManager .top{background:#17365d;color:#fff;border-radius:13px;padding:17px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center}#khManager .sub{font-size:.78rem;color:#dce6f1;margin-top:4px}#khManager .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}#khManager .card,#khManager .panel{background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:16px}#khManager .card{text-align:right;min-height:120px;color:#17365d;cursor:pointer}#khManager .card b{display:block;margin:8px 0}#khManager .card small,#khManager .muted{color:#64748b;line-height:1.7}#khManager h2{font-size:1.05rem;margin:0 0 12px}#khManager .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}#khManager label{display:block;font-size:.82rem;margin-bottom:5px;color:#52637a}#khManager input,#khManager select{width:100%;min-height:44px;padding:8px;border:1px solid #cfd8e3;border-radius:8px;background:#f8fafc;font:inherit}#khManager .btn{border:0;border-radius:8px;padding:10px 14px;background:#17365d;color:white;font:inherit;cursor:pointer}#khManager .alt{background:#edf2f7;color:#17365d}#khManager .result{background:#eef4fa;padding:13px;border-radius:9px;margin-top:12px;line-height:1.9}#khManager .result strong{font-size:1.15rem}#khManager .piece{border:1px solid #e1e7ee;padding:10px;border-radius:9px;margin:10px 0}#khManager .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}#khManager .back{background:transparent;color:#fff;border:1px solid #ffffff88;border-radius:8px;padding:7px 10px;font:inherit}@media(max-width:520px){#khManager .cards,#khManager .grid{grid-template-columns:1fr}}";
  function esc(v){return String(v==null?"":v).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
  function n(v){return parseFloat(v)||0;}
  function fmt(v){return (Math.round((Number(v)||0)*100)/100).toLocaleString("en-US");}
  function build(content){
    mount.innerHTML="";
    var style=document.createElement("style");style.textContent=css;mount.appendChild(style);
    var app=document.createElement("section");app.id="khManager";
    var top=document.createElement("header");top.className="top";
    top.innerHTML='<div><b>KHUSHFA TEXTILE</b><div class="sub">نظام المدير الجديد — مساحة عمل فارغة</div></div>';
    if(page!=="home"){var back=document.createElement("button");back.className="back";back.type="button";back.textContent="الرئيسية";back.onclick=function(){page="home";render();};top.appendChild(back);}
    app.appendChild(top);
    if (!toolsContainer) { toolsContainer = document.createElement("section"); toolsContainer.id = "khManagerTools"; }
    app.appendChild(toolsContainer);
    var body=document.createElement("div");body.innerHTML=content;app.appendChild(body);mount.appendChild(app);return app;
  }
  function home(){
    var app=build('<div class="panel"><h2>مرحباً بك</h2><p class="muted">بداية جديدة دون استيراد فواتير أو أرصدة أو حركات مخزون قديمة.</p></div><div class="cards" style="margin-top:12px"><button class="card" data-page="curtain"><span>🪟</span><b>الستائر القماشية</b><small>حساب القماش والتكلفة وفق الخوارزميات المعتمدة.</small></button><button class="card" data-page="roller"><span>▤</span><b>ستائر الرول</b><small>حساب مساحة القطع والحد الأدنى للمساحة والتكلفة.</small></button></div><div class="panel" style="margin-top:12px"><b>المرحلة التالية</b><p class="muted">المخزون والمبيعات والفواتير والحسابات ستُبنى لاحقاً على قاعدة جديدة.</p></div>');
    app.querySelectorAll("[data-page]").forEach(function(b){b.onclick=function(){page=b.getAttribute("data-page");render();};});
  }
  function curtain(){
    var app=build('<div class="panel"><h2>حساب الستائر القماشية</h2><p class="muted">أدخل القياسات والأسعار لحساب نافذة واحدة.</p><div class="grid"><div><label>عرض النافذة (سم)</label><input id="cw" type="number" min="0" step=".1"></div><div><label>نسبة الكشكشة</label><select id="cf"><option>1.5</option><option selected>2</option><option>2.5</option><option>3</option></select></div><div><label>سعر متر القماش</label><input id="cp" type="number" min="0" step=".01"></div><div><label>أجور الخياط للمتر</label><input id="ct" type="number" min="0" step=".01"></div><div><label>أجور التركيب</label><input id="ci" type="number" min="0" step=".01"></div><div><label>طول السيخ (متر)</label><input id="crl" type="number" min="0" step=".01"></div><div><label>سعر متر السيخ</label><input id="crp" type="number" min="0" step=".01"></div></div><div class="actions"><button class="btn" id="ccalc">احسب</button></div><div class="result" id="cres">أدخل القياسات ثم اضغط احسب.</div></div>');
    app.querySelector("#ccalc").onclick=function(){
      var width=n(app.querySelector("#cw").value),fabric=U.curtainFabric(width,n(app.querySelector("#cf").value));
      var w={w:String(width),velvet:false,lining:false,rl1:app.querySelector("#crl").value,rp1:app.querySelector("#crp").value};
      var p={fab:app.querySelector("#cp").value,tail:app.querySelector("#ct").value,inst:app.querySelector("#ci").value,chf:0,vel:0,lin:0,ltail:0,ring:0,bases:0,basev:0};
      var m={fabric:fabric,hasRings:false,rings:0,layers:1,liningDefault:fabric};
      var cost=U.curtainWindowCost(p,w,m),room=U.curtainRoomPrice(p,[w],[m]);
      app.querySelector("#cres").innerHTML='القماش المطلوب: <strong>'+fmt(fabric)+' متر</strong><br>تكلفة النافذة: <strong>'+fmt(cost)+'</strong><br>إجمالي الغرفة: <strong>'+fmt(room.total)+'</strong>';
    };
  }
  function roller(){
    var app=build('<div class="panel"><h2>حساب ستائر الرول</h2><p class="muted">تضاف 25 سم إلى الارتفاع ويطبق الحد الأدنى لمساحة القطعة.</p><div id="rparts"></div><div class="actions"><button class="btn alt" id="radd">+ إضافة قطعة</button></div><div class="grid" style="margin-top:12px"><div><label>سعر المتر المربع</label><input id="rp" type="number" min="0" step=".01"></div><div><label>أجور التركيب</label><input id="ri" type="number" min="0" step=".01"></div></div><div class="actions"><button class="btn" id="rcalc">احسب</button></div><div class="result" id="rres">أدخل قياسات القطع ثم اضغط احسب.</div></div>');
    function draw(){
      var list=app.querySelector("#rparts");list.innerHTML="";
      pieces.forEach(function(p,i){var box=document.createElement("div");box.className="piece";box.innerHTML='<b>القطعة '+(i+1)+'</b>'+(pieces.length>1?' <button class="btn alt" data-del="'+i+'">حذف</button>':'')+'<div class="grid"><div><label>العرض (سم)</label><input type="number" min="0" step=".1" data-w="'+i+'" value="'+esc(p.width)+'"></div><div><label>الارتفاع (سم)</label><input type="number" min="0" step=".1" data-h="'+i+'" value="'+esc(p.height)+'"></div></div>';list.appendChild(box);});
      list.querySelectorAll("[data-w]").forEach(function(x){x.oninput=function(){pieces[+x.dataset.w].width=x.value;};});
      list.querySelectorAll("[data-h]").forEach(function(x){x.oninput=function(){pieces[+x.dataset.h].height=x.value;};});
      list.querySelectorAll("[data-del]").forEach(function(x){x.onclick=function(){pieces.splice(+x.dataset.del,1);draw();};});
    }
    draw();app.querySelector("#radd").onclick=function(){if(pieces.length<100){pieces.push({width:"",height:""});draw();}};
    app.querySelector("#rcalc").onclick=function(){var area=U.rollerFabric(pieces),price=app.querySelector("#rp").value,install=app.querySelector("#ri").value;app.querySelector("#rres").innerHTML='المساحة المحسوبة: <strong>'+fmt(area)+' م²</strong><br>قيمة الرول: <strong>'+fmt(U.rollerValue(area,price))+'</strong><br>الإجمالي مع التركيب: <strong>'+fmt(U.rollerTotal(area,price,install))+'</strong>';};
  }
  function render(){if(page==="curtain")curtain();else if(page==="roller")roller();else home();}
  root.KhushfaManagerApp=Object.freeze({render:render,calculations:U});render();
})(window);
