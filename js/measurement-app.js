(function(){
  /* v63: direct section entry point called by each home button */
  window.khushfaOpenSection=function(key){
    try{
      if(typeof stkGo!=="function")throw new Error("وحدة التنقل غير جاهزة");
      if(key==="sales")stkGo("salesHome");
      else if(key==="inventory"||key==="stock")stkGo("inventoryHome");
    }catch(err){
      console.error("Khushfa section navigation failed:",err);
      alert("تعذر فتح القسم: "+(err&&err.message?err.message:"خطأ غير معروف"));
    }
  };

  var KEY="curtain-measure-form-v2";
  var CURTAIN=["شيفون / تل","بلاك أوت","قماش ثقيل","مزدوج (تل + قماش)","رومانية","رول","أخرى"];
  var MOUNT=["على السقف","على الجدار","داخل فتحة النافذة"];
  var HB=["من السقف إلى الأرض","من مكان تثبيت السكة إلى الأرض","فوق الأرض بفراغ (ستارة مرفوعة)","حالة خاصة"];
  var FULL=["1.5","2","2.5","3"];
  var MODELS=["زم عادي","حلق","ستارة ويفي","فنارات"],MFULL={"زم عادي":"2","حلق":"2.5","ستارة ويفي":"3","فنارات":"2.5"},RINGS_PER_M=6;
  function ringsOf(w){var n=Math.ceil(fabricOf(w)*RINGS_PER_M);return n%2?n+1:n;}
  var ROLL=["رول عادي","دبل رول","زيبرا (ليل ونهار)","بلاك أوت","سن سكرين"];
  var CTRL=["سلسلة","موتور","زنبرك"];
  var ROLLER_PRODUCTS=[{id:"zeniz",name:"رول زينيز",cost:9},{id:"anc",name:"رول ANC",cost:8.5},{id:"wam",name:"رول WAM",cost:10},{id:"zeniz-heavy",name:"دبل رول زينيز تقيل",cost:13},{id:"zeniz-double",name:"دبل رول زينيز",cost:12},{id:"mixed-double",name:"دبل رول مشكل",cost:14}];
  var PC=["قطعة واحدة","قطعتان","3 قطع","4 قطع","5 قطع","6 قطع","7 قطع","8 قطع","9 قطع","10 قطع"],LAY=["طبقة واحدة","طبقتان","3 طبقات"],SIDES=["يمين","شمال"],ADD=25;
  var measureUtils=window.KhushfaMeasureUtils;
  var pieceArea=measureUtils.pieceArea,finalH=measureUtils.finalH;
  var KINDS={
    curtain:{t:"ستائر قماشية",unit:"نافذة",del:"حذف النافذة",add:"+ نافذة في هذه الغرفة",cp:"القماش التقريبي:",cu:"م",rp:"قماش الغرفة:",tp:"إجمالي القماش التقريبي"},
    roller:{t:"ستائر رول - دبل رول",unit:"نافذة",del:"حذف النافذة",add:"+ نافذة في هذه الغرفة",cp:"المساحة المحسوبة:",cu:"م²",rp:"مساحة الغرفة:",tp:"إجمالي المساحة"},
    sofa:{t:"أقمشة كنب - تشكيلات",unit:"قطعة",del:"حذف القطعة",add:"+ قطعة في هذه الغرفة",cp:"القماش المطلوب:",cu:"م",rp:"قماش الغرفة:",tp:"إجمالي القماش المطلوب"}
  };
  var section="curtain";
  var state={head:{},rooms:[]};

  /* ---------- photo storage (IndexedDB) ---------- */
  var photoStore=window.KhushfaPhotoStore;
  var db=photoStore.db,tx=photoStore.tx,putPhoto=photoStore.putPhoto,getPhoto=photoStore.getPhoto;
  var delPhoto=photoStore.delPhoto,clearPhotos=photoStore.clearPhotos,dropPhotos=photoStore.dropPhotos;
  function twoStep(a,b,ok,title){
    var ov=document.createElement("div");
    ov.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:20px;direction:rtl";
    var bx=document.createElement("div");
    bx.style.cssText="background:var(--card,#fff);color:var(--ink,#111);border-radius:14px;max-width:420px;width:100%;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-family:inherit";
    ov.appendChild(bx);document.body.appendChild(ov);
    function close(){if(ov.parentNode)ov.parentNode.removeChild(ov);}
    function step(icon,title,msg,okTxt,okCss,next){
      bx.innerHTML='<div style="font-size:34px;text-align:center">'+icon+'</div><h3 style="margin:8px 0;text-align:center;font-size:18px">'+title+'</h3><p style="margin:0 0 16px;text-align:center;line-height:1.7">'+msg+'</p><div style="display:flex;gap:10px"><button type="button" id="tsNo" style="flex:1;padding:12px;border-radius:10px;border:1px solid var(--line,#ccc);background:transparent;color:inherit;font-size:16px">إلغاء</button><button type="button" id="tsYes" style="flex:1;padding:12px;border-radius:10px;border:0;font-size:16px;font-weight:700;'+okCss+'">'+okTxt+'</button></div>';
      bx.querySelector("#tsNo").onclick=close;
      bx.querySelector("#tsYes").onclick=next;
    }
    step("❓",title||"تأكيد الحذف",a,"متابعة","background:var(--accent,#0F5C63);color:#fff",function(){
      step("⚠️","تحذير أخير",b,"نعم، احذف نهائياً","background:#C0392B;color:#fff",function(){close();ok();});
    });
  }
  function shrink(file){
    return new Promise(function(res,rej){
      var u=URL.createObjectURL(file),im=new Image();
      im.onload=function(){
        var s=Math.min(1,1100/Math.max(im.width,im.height)),c=document.createElement("canvas");
        c.width=Math.round(im.width*s);c.height=Math.round(im.height*s);
        c.getContext("2d").drawImage(im,0,0,c.width,c.height);
        URL.revokeObjectURL(u);res(c.toDataURL("image/jpeg",0.75));
      };
      im.onerror=function(){URL.revokeObjectURL(u);rej();};
      im.src=u;
    });
  }

  /* ---------- state ---------- */
  function blankW(){var o={w:"",h:"",hb:HB[0],hd:"",type:CURTAIN[0],lining:false,velvet:false,mount:MOUNT[0],model:MODELS[0],full:"2",fabric:"",photos:[],note:"",rt:ROLL[0],rollerProduct:"",ctrl:CTRL[0],color:"",meters:"",dim:"",item:"",lm:"",pc:PC[0],w2:"",h2:"",sd:SIDES[0],sd2:SIDES[1],pm:"",ins:"",lay:LAY[0],chm:"",vlm:"",pcn:"",rl1:"",rp1:"",rl2:"",rp2:"",rl3:"",rp3:""};for(var i=3;i<=10;i++){o["w"+i]="";o["h"+i]="";o["sd"+i]=i%2?SIDES[0]:SIDES[1];}return o;}
  function pcN(w){var n=parseInt(w.pcn,10);if(!(n>0))return 0;return Math.min(n,100);}
  function morePieces(w){for(var i=2;i<=100;i++){if(w["w"+i]||w["h"+i])return true;}return false;}
  function blankP(){return{fab:"",chf:"",vel:"",lin:"",rod:"",tail:"",ltail:"",inst:"",bases:"",basev:"",ring:""};}
  function blankR(){return{name:"",wins:[blankW()],price:blankP()};}
  var KEY2="khushfa-jobs-v1";
  var store={cur:null,jobs:{}};
  function today(){return new Date().toISOString().slice(0,10);}
  function uid(){return "j"+Date.now().toString(36)+Math.random().toString(36).slice(2,6);}
  function normalize(j){
    if(!j.head)j.head={};
    if(!j.rooms||!j.rooms.length)j.rooms=[blankR()];
    j.rooms.forEach(function(r){
      r.price=Object.assign(blankP(),r.price||{});
      r.wins=(r.wins&&r.wins.length?r.wins:[blankW()]).map(function(w){var n=Object.assign(blankW(),w);if(w.pcn===undefined){var pi=PC.indexOf(w.pc);n.pcn=String(pi<0?1:pi+1);}delete n.rod;if(!n.photos)n.photos=[];return n;});
    });
    if(!j.head.date)j.head.date=today();
    if(j.saved===undefined)j.saved=false;
    if(!j.id)j.id=uid();
    if(!j.kind)j.kind="curtain";
    if(!j.updated)j.updated=Date.now();
    return j;
  }
  function newJob(){return normalize({head:{},rooms:[blankR()]});}
  function isEmpty(j){
    for(var k in j.head){if(k!=="date"&&j.head[k])return false;}
    return j.rooms.every(function(r){
      return !r.name&&r.wins.every(function(w){return !(w.w||w.h||w.hd||w.fabric||(w.model&&w.model!==MODELS[0])||w.note||w.photos.length||w.lining||w.velvet||w.color||w.meters||w.dim||w.item||w.w2||w.h2||morePieces(w));});
    });
  }
  function latestId(){
    var ids=Object.keys(store.jobs);
    ids.sort(function(a,b){return store.jobs[b].updated-store.jobs[a].updated;});
    return ids[0];
  }
  function load(){
    try{
      var s=localStorage.getItem(KEY2);
      if(s)store=JSON.parse(s);
      else{
        var o=localStorage.getItem(KEY);
        if(o){var oj=JSON.parse(o),mj=normalize({head:oj.head,rooms:oj.rooms});store={cur:mj.id,jobs:{}};store.jobs[mj.id]=mj;}
      }
    }catch(e){}
    if(!store.jobs)store.jobs={};
    Object.keys(store.jobs).forEach(function(id){store.jobs[id]=normalize(store.jobs[id]);});
    if(!store.cur||!store.jobs[store.cur])store.cur=Object.keys(store.jobs).length?latestId():null;
    if(!store.cur){var nj=newJob();store.cur=nj.id;store.jobs[nj.id]=nj;}
    state=store.jobs[store.cur];
  }
  function persist(){try{localStorage.setItem(KEY2,JSON.stringify(store));}catch(e){}if(window.__ks)window.__ks();}
  function save(){state.updated=Date.now();store.jobs[state.id]=state;store.cur=state.id;persist();}
  function opts(list,v){return list.map(function(o){return'<option'+(o===v?' selected':'')+'>'+o+'</option>';}).join("");}
  function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");}
  function needsDetail(hb){return hb===HB[2]||hb===HB[3];}
  function K(){return KINDS[(state&&state.kind)||"curtain"];}
  function fabricOf(w){
    if(state.kind==="sofa")return Math.round((parseFloat(w.meters)||0)*10)/10;
    if(state.kind==="roller"){
      var t=0,cn=pcN(w);for(var i=1;i<=cn;i++){var xx=i===1?"":String(i);t+=pieceArea(w["w"+xx],w["h"+xx]);}
      return Math.round(t*100)/100;
    }
    var a=parseFloat(w.w),f=parseFloat(w.full);
    if(!a||!f)return 0;
    return Math.ceil((a*f/100)*10)/10;
  }
  function rollVal(w){var pm=parseFloat(w.pm)||0;return Math.round(fabricOf(w)*pm*100)/100;}
  function rollTot(w){return rollVal(w)+(parseFloat(w.ins)||0);}
  function rollerProduct(w){return ROLLER_PRODUCTS.filter(function(p){return p.id===w.rollerProduct;})[0]||null;}
  function rollerCost(w){var p=rollerProduct(w);return p?Math.round(fabricOf(w)*p.cost*100)/100:0;}
  function liningDef(w,f){var c=parseFloat(w.chm)||0;return(w.velvet&&c>0)?c:f;}
  function velvetText(w){return "شيفون: "+(w.chm||"-")+" م — مخمل: "+(w.vlm||"-")+" م";}
  function openVelvet(w,wEl,fresh){
    var m=document.createElement("div");m.className="modal";
    m.innerHTML='<div class="mcard"><h3>أمتار الشيفون والمخمل</h3>'+
      '<div class="unit"><label>عدد أمتار الشيفون</label><input data-mc inputmode="decimal" value="'+esc(w.chm)+'"><span>م</span></div>'+
      '<div class="unit" style="margin-top:10px"><label>عدد أمتار المخمل</label><input data-mv inputmode="decimal" value="'+esc(w.vlm)+'"><span>م</span></div>'+
      '<div class="bar" style="margin-top:14px"><button type="button" class="primary" data-ok>حفظ</button><button type="button" data-cancel>إلغاء</button></div></div>';
    document.body.appendChild(m);
    var c=m.querySelector("[data-mc]");c.focus();
    m.addEventListener("click",function(e){
      if(e.target===m||e.target.hasAttribute("data-cancel")){
        if(fresh&&!w.chm&&!w.vlm){w.velvet=false;var cb=wEl.querySelector('input[data-k="velvet"]');if(cb)cb.checked=false;var vb=wEl.querySelector("[data-vbox]");if(vb)vb.hidden=true;save();}
        m.remove();
      }else if(e.target.hasAttribute("data-ok")){
        w.chm=c.value.trim();w.vlm=m.querySelector("[data-mv]").value.trim();save();
        var t=wEl.querySelector("[data-vtxt]");if(t)t.textContent=velvetText(w);m.remove();
        var sc=wEl.closest("[data-ri]"),pr=sc.querySelector("[data-pres]");if(pr)pr.innerHTML=priceHtml(state.rooms[+sc.getAttribute("data-ri")]);summary();
      }
    });
  }
  var priceOpen={};
  function curOf(){return (state&&(state.kind||"curtain")==="curtain"&&state.head&&state.head.cur==="syp")?"syp":"usd";}
  function curSym(){return curOf()==="syp"?"ل.س":"";}
  function moneyC(x,c){x=+x||0;if(c==="syp")return Math.round(x).toLocaleString("en-US")+" ل.س";return (Math.round(x*100)/100).toLocaleString("en-US");}
  function money(x){return moneyC(x,curOf());}
  function roundRod(m){if(!(m>0))return 0;if(m>2&&m<=2.5)return 2.5;return Math.ceil(m-1e-9);}
  function rodRows(m){
    var ks=Object.keys(m),out=[];
    ks.forEach(function(k){var len=Math.round(m[k]*100)/100,pr=parseFloat(k)||0;out.push(["ثمن سياخ",len,pr,"م",Math.round(len*pr*100)/100]);});
    return out;
  }
  function winCost(P,w){
    var n=function(x){return parseFloat(x)||0;},t=0;
    var f=fabricOf(w),fb=0,cm=0,vm=0,lm=0;
    if(w.velvet&&(n(w.chm)+n(w.vlm))>0){cm=n(w.chm);vm=n(w.vlm);}else fb=f;
    if(w.lining){var lw=parseFloat(w.lm);lm=lw>0?lw:liningDef(w,f);}
    t+=fb*n(P.fab)+cm*n(P.chf)+vm*n(P.vel)+f*n(P.tail)+lm*n(P.lin)+lm*n(P.ltail);
    var L=Math.max(1,LAY.indexOf(w.lay)+1);
    if(n(w.w)>0)t+=L*n(P.inst);
    for(var q=1;q<=L;q++)t+=n(w["rl"+q])*n(w["rp"+q]);
    if(w.model===MODELS[1])t+=ringsOf(w)*n(P.ring);
    return Math.round(t*100)/100;
  }
  function priceCalc(r){
    var P=r.price||blankP(),n=function(x){return parseFloat(x)||0;};
    var fm=0,fb=0,cm=0,vm=0,lm=0,rm=0,rt=0,nw=0,rg=0;var rodMap={};
    r.wins.forEach(function(w){
      if(w.model===MODELS[1])rg+=ringsOf(w);
      var f=fabricOf(w);fm+=f;if(w.velvet&&((parseFloat(w.chm)||0)+(parseFloat(w.vlm)||0))>0){cm+=parseFloat(w.chm)||0;vm+=parseFloat(w.vlm)||0;}else fb+=f;if(w.lining){var lw=parseFloat(w.lm);lm+=lw>0?lw:liningDef(w,f);}
      var wm=(parseFloat(w.w)||0)/100;var L=Math.max(1,LAY.indexOf(w.lay)+1);if(wm>0){nw+=L;}for(var q=1;q<=L;q++){var rl=parseFloat(w["rl"+q])||0,rp=parseFloat(w["rp"+q])||0;rm+=rl;rt+=rl*rp;if(rl>0){rodMap[rp]=(rodMap[rp]||0)+rl;}}
    });
    fm=Math.round(fm*10)/10;fb=Math.round(fb*10)/10;cm=Math.round(cm*10)/10;vm=Math.round(vm*10)/10;lm=Math.round(lm*10)/10;
    var rows=[["القماش",fb,n(P.fab),"م"],["الشيفون",cm,n(P.chf),"م"],["المخمل",vm,n(P.vel),"م"],["أجور الخياط",fm,n(P.tail),"م"],["البطانة",lm,n(P.lin),"م"],["أجور خياطة البطانة",lm,n(P.ltail),"م"],].concat(rodRows(rodMap)).concat([["الحلقات",rg,n(P.ring),"حلقة"],["قواعد",n(P.bases),n(P.basev),"قاعدة"],["التركيب",nw,n(P.inst),"تركيب"]]);
    var total=0;rows.forEach(function(x){if(x.length<5)x.push(x[1]*x[2]);total+=x[4];});
    return{rows:rows,total:total};
  }
  function priceHtml(r){
    var c=priceCalc(r),h=c.rows.filter(function(x){return x[1]>0||x[4]>0;}).map(function(x){
      if(x[5])return '<div class="ln">'+x[0]+' ('+x[1]+' '+x[3]+'): <b>'+money(x[4])+'</b></div>';
      return '<div class="ln">'+x[0]+': '+x[1]+' '+x[3]+' × '+money(x[2])+' = <b>'+money(x[4])+'</b></div>';
    }).join("");
    return (h||'أدخل القياسات أولاً.')+'<div class="tot">إجمالي الغرفة: <b>'+money(c.total)+'</b></div>';
  }
  function winPriceHtml(r){
    var h='';
    r.wins.forEach(function(w,wi){
      var L=Math.max(1,LAY.indexOf(w.lay)+1),x='';
      for(var i=1;i<=L;i++){x+=(L>1?'<div class="full"><b>السيخ '+i+'</b></div>':'')+'<div class="unit"><label>طول السيخ'+(L>1?' '+i:'')+'</label><input data-pw="'+wi+'" data-pk="rl'+i+'" data-pr inputmode="decimal" value="'+esc(w["rl"+i])+'"><span>م</span></div><div class="unit"><label>سعر المتر</label><input data-pw="'+wi+'" data-pk="rp'+i+'" data-pr inputmode="decimal" value="'+esc(w["rp"+i])+'"><span>'+curSym()+'</span></div>';}
      if(w.model===MODELS[1])x+='<div class="unit"><label>عدد الحلقات ('+RINGS_PER_M+' لكل متر قماش)</label><input data-prg="'+wi+'" data-pr readonly value="'+ringsOf(w)+'"></div>';
      h+='<div class="grid" style="margin-top:10px"><div class="full"><b>النافذة '+(wi+1)+'</b></div>'+x+'</div>';
    });
    return h;
  }
  function pricePanel(r,ri){
    var P=r.price||blankP();
    function f(k,l){return '<div><label>'+l+'</label><input data-p="'+k+'" inputmode="decimal" value="'+esc(P[k])+'"></div>';}
    return '<div class="pricebox noprint"'+(priceOpen[ri]?'':' hidden')+'><h3>💰 قيمة البرداية — الغرفة '+(ri+1)+'</h3><div class="grid">'+
      f("fab","سعر القماش للمتر ("+curSym()+")")+f("chf","سعر الشيفون للمتر ("+curSym()+")")+f("vel","سعر المخمل للمتر ("+curSym()+")")+f("tail","أجور الخياط للمتر ("+curSym()+")")+f("lin","سعر البطانة للمتر ("+curSym()+")")+f("ltail","أجور خياطة البطانة للمتر ("+curSym()+")")+
      f("inst","أجور التركيب للنافذة ("+curSym()+")")+f("ring","سعر الحلقة الواحدة ("+curSym()+")")+f("bases","عدد القواعد")+f("basev","قيمة القاعدة الواحدة ("+curSym()+")")+
      '</div>'+winPriceHtml(r)+'<div class="calc" data-pres>'+priceHtml(r)+'</div><div class="bar" style="margin-top:10px"><button type="button" class="primary" data-pprint="1">🖨 طباعة حساب القيمة</button><button type="button" class="phonebtn" data-psend="1">📤 إرسال للابتوب للطباعة</button></div></div>';
  }

  /* ---------- print price calculation ---------- */
  function pcalcData(r,ri){
    var c=priceCalc(r),rows=c.rows.filter(function(x){return x[1]>0||x[4]>0;});
    if(!rows.length){alert("لا توجد قيمة محسوبة بعد. أدخل القياسات والأسعار أولاً.");return null;}
    var hd=(state&&state.head)||{};
    return {pc:1,cur:curOf(),kind:"حساب قيمة الستائر",name:hd.name||"",phone:hd.phone||"",date:hd.date||today(),room:r.name||("الغرفة "+(ri+1)),rows:rows,total:c.total};
  }
  function printPcalcData(d){
    var lg=document.querySelector(".logo-light");
    var h='<div class="pc-head">'+(lg&&lg.src?'<img alt="" src="'+lg.src+'">':'')+'<div>ستائر وأقمشة مفروشات</div></div>';
    h+='<h2 class="pc-title">حساب قيمة الستائر</h2>';
    h+='<div class="pc-info"><span>الزبون: <b>'+esc(d.name||"-")+'</b></span>'+(d.phone?'<span>الهاتف: <b dir="ltr">'+esc(d.phone)+'</b></span>':'')+'<span>'+esc(d.room)+'</span><span>التاريخ: <b dir="ltr">'+esc(d.date)+'</b></span></div>';
    h+='<table class="pc-t"><tr><th>البند</th><th>الكمية</th><th>السعر</th><th>المبلغ</th></tr>';
    d.rows.forEach(function(x){
      h+='<tr><td>'+esc(x[0])+'</td><td>'+esc(x[1])+' '+esc(x[3])+'</td><td>'+(x[5]?'—':moneyC(x[2],d.cur))+'</td><td>'+moneyC(x[4],d.cur)+'</td></tr>';
    });
    h+='</table><div class="pc-tot">الإجمالي: <b>'+moneyC(d.total,d.cur)+'</b></div><div class="pc-foot">شكراً لاختياركم خشفة</div>';
    var box=document.getElementById("pcalc");box.innerHTML=h;
    var st=document.createElement("style");st.textContent="@page{size:80mm auto;margin:0}";document.head.appendChild(st);
    document.body.classList.add("pc-print");
    function cleanup(){window.removeEventListener("afterprint",cleanup);document.body.classList.remove("pc-print");box.innerHTML="";if(st.parentNode)st.parentNode.removeChild(st);}
    window.addEventListener("afterprint",cleanup);
    setTimeout(function(){window.print();setTimeout(cleanup,10000);},80);
  }
  function printPriceCalc(r,ri){var d=pcalcData(r,ri);if(d)printPcalcData(d);}
  function sendPriceCalc(r,ri){var d=pcalcData(r,ri);if(d)sendToLaptop(d);}

  function roomFabric(r){var t=0;r.wins.forEach(function(w){t+=fabricOf(w);});return Math.round(t*10)/10;}

  /* ---------- render ---------- */
  function photosHtml(w){
    return w.photos.map(function(id){
      return '<div class="ph" data-pid="'+id+'"><img alt="صورة القماش"><button type="button" class="noprint" data-delphoto="'+id+'" aria-label="حذف الصورة">×</button></div>';
    }).join("");
  }
  function fillPhotos(root){
    root.querySelectorAll("[data-pid]").forEach(function(el){
      var img=el.querySelector("img");if(img.src)return;
      getPhoto(el.getAttribute("data-pid")).then(function(d){if(d)img.src=d;}).catch(function(){});
    });
  }
  function refreshPhotos(wEl,w){wEl.querySelector(".photos").innerHTML=photosHtml(w);fillPhotos(wEl);}

  function winHtml(w,wi,n){
    var kd=state.kind||"curtain",k=K();
    function inp(key,label,ph){return'<div><label>'+label+'</label><input data-k="'+key+'" value="'+esc(w[key])+'"'+(ph?' placeholder="'+ph+'"':'')+'></div>';}
    function sel(key,label,list,cls){return'<div'+(cls?' class="'+cls+'"':'')+'><label>'+label+'</label><select data-k="'+key+'">'+opts(list,w[key])+'</select></div>';}
    var wd='<div class="unit"><label>العرض</label><input data-k="w" inputmode="decimal" value="'+esc(w.w)+'"><span>سم</span></div>'+
      '<div class="unit"><label>الارتفاع</label><input data-k="h" inputmode="decimal" value="'+esc(w.h)+'"><span>سم</span></div>';
    function ph(label){return'<div class="full"><label>'+label+'</label><input data-k="fabric" value="'+esc(w.fabric)+'">'+
      '<div class="pbtns noprint"><button type="button" data-pick="cam">📷 التقاط صورة</button><button type="button" data-pick="gal">🖼️ من المعرض</button></div>'+
      '<input class="hid" type="file" accept="image/*" capture="environment" data-file="cam">'+
      '<input class="hid" type="file" accept="image/*" multiple data-file="gal">'+
      '<div class="photos">'+photosHtml(w)+'</div></div>';}
    function rodsHtml(){var L=Math.max(1,LAY.indexOf(w.lay)+1),h="";for(var i=1;i<=L;i++){h+=(L>1?'<div class="full"><b>السيخ '+i+'</b></div>':'')+'<div class="unit"><label>طول السيخ'+(L>1?' '+i:'')+'</label><input data-k="rl'+i+'" data-pr inputmode="decimal" value="'+esc(w["rl"+i])+'"><span>م</span></div><div class="unit"><label>سعر المتر</label><input data-k="rp'+i+'" data-pr inputmode="decimal" value="'+esc(w["rp"+i])+'"><span>'+curSym()+'</span></div>';}return h;}
    var mid;
    if(kd==="roller"){
      var cnt=pcN(w),two=cnt>1;
      var piece=function(n){
        var x=n===1?"":String(n);
        return (two?'<div class="full"><b>القطعة '+n+'</b></div>':'')+
        '<div class="unit"><label>العرض</label><input data-k="w'+x+'" inputmode="decimal" value="'+esc(w["w"+x])+'"><span>سم</span></div>'+
        '<div class="unit"><label>الارتفاع</label><input data-k="h'+x+'" inputmode="decimal" value="'+esc(w["h"+x])+'"><span>سم</span></div>'+
        '<div class="calc full">الارتفاع النهائي (+25 سم): <b data-fh="'+n+'">'+finalH(w["h"+x])+'</b> سم<br>المساحة المحسوبة (أقل شيء 2 م²): <b data-pa="'+n+'">'+(pieceArea(w["w"+x],w["h"+x])||"-")+'</b> م²</div>'+
        (w.ctrl===CTRL[0]?(w["sd"+x]===undefined&&(w["sd"+x]=n%2?SIDES[0]:SIDES[1]),sel("sd"+x,"جهة السلسلة",SIDES,"full")):"");
      };
      mid='<div class="full"><label>نوع القماش</label><select data-k="rollerProduct"><option value="">اختر نوع الرول</option>'+ROLLER_PRODUCTS.map(function(p){return '<option value="'+p.id+'"'+(w.rollerProduct===p.id?' selected':'')+'>'+p.name+'</option>';}).join("")+'</select></div>'+
        '<div class="full"><label>عدد القطع في النافذة (حتى 100)</label><input data-k="pcn" inputmode="numeric" placeholder="اكتب العدد" value="'+esc(w.pcn)+'"></div>'+sel("rt","نوع الرول",ROLL)+sel("mount","مكان التركيب",MOUNT)+sel("ctrl","طريقة التحكم",CTRL,"full")+(function(){var h="";for(var i=1;i<=cnt;i++)h+=piece(i);return h;})()+
        '<div class="unit"><label>سعر المتر</label><input data-k="pm" data-pr inputmode="decimal" value="'+rollerInputDisplay(w.pm)+'"></div>'+
        '<div class="unit"><label>قيمة الستارة</label><input data-rv data-pr readonly value="'+(rollVal(w)>0?displayMoney(rollVal(w)):"")+'"></div>'+
        '<div class="unit"><label>أجور التركيب</label><input data-k="ins" data-pr inputmode="decimal" value="'+rollerInputDisplay(w.ins)+'"></div>'+
        '<div class="unit"><label>صافي الفاتورة</label><input data-rn data-pr readonly value="'+(rollTot(w)>0?displayMoney(rollTot(w)):"")+'"></div>'+
        ph("القماش / اللون");
    }else if(kd==="sofa"){
      mid=inp("item","القطعة","مثال: كنب 3 مقاعد").replace('<div>','<div class="full">')+inp("dim","الأبعاد","الطول × العرض × الارتفاع").replace('<div>','<div class="full">')+
        inp("color","اللون")+'<div class="unit"><label>الأمتار المطلوبة</label><input data-k="meters" inputmode="decimal" value="'+esc(w.meters)+'"><span>م</span></div>'+ph("رقم التشكيلة / القماش");
    }else{
      mid=wd+'<div class="full"><label>كيف أُخذ الارتفاع؟</label><select data-k="hb">'+opts(HB,w.hb)+'</select></div>'+
      '<div class="full" data-hdet'+(needsDetail(w.hb)?'':' hidden')+'><label>تفاصيل الحالة / المسافة</label><input data-k="hd" value="'+esc(w.hd)+'" placeholder="مثال: فراغ 5 سم عن الأرض"></div>'+
      sel("type","نوع الستارة",CURTAIN)+sel("mount","مكان التركيب",MOUNT)+sel("lay","عدد الطبقات",LAY)+
      '<div class="full chk"><label><input type="checkbox" data-k="lining"'+(w.lining?' checked':'')+'>مع بطانة</label>'+
      '<label><input type="checkbox" data-k="velvet"'+(w.velvet?' checked':'')+'>مخمل على الأطراف</label></div>'+
      '<div class="full calc" data-vbox'+(w.velvet?'':' hidden')+'><span data-vtxt>'+velvetText(w)+'</span> <button type="button" class="noprint" data-velvet style="min-height:34px;padding:0 10px;margin-inline-start:8px">✏️ تعديل الأمتار</button></div>'+
      '<div class="full" data-lmbox'+(w.lining?'':' hidden')+'><label>أمتار البطانة (إذا تركتها فارغة تُحسب مثل أمتار الشيفون)</label><input data-k="lm" inputmode="decimal" value="'+esc(w.lm)+'" placeholder="مثل أمتار الشيفون"></div>'+
      sel("model","موديل الستارة",MODELS.indexOf(w.model)<0&&w.model?MODELS.concat([w.model]):MODELS)+'<div class="unit"><label>نسبة الكشكشة (تلقائية، يمكنك تغييرها)</label><input data-k="full" data-fl inputmode="decimal" value="'+esc(w.full)+'"></div>'+ph("القماش / اللون");
    }
    return '<div class="w" data-wi="'+wi+'"><div class="win-head"><h3>'+k.unit+' '+(wi+1)+'</h3>'+(n>1?'<button type="button" class="del" data-delwin="'+wi+'">'+k.del+'</button>':'')+'</div>'+
    '<div class="grid">'+mid+'<div class="full"><label>ملاحظات</label><textarea data-k="note">'+esc(w.note)+'</textarea></div></div>'+
    '<div class="calc">'+k.cp+' <b data-calc>'+fabricOf(w)+'</b> '+k.cu+'</div></div>';
  }

  var formView=document.getElementById("formView");
  function applyLock(){
    var on=!!state.saved;
    formView.classList.toggle("locked",on);
    formView.querySelectorAll("input,select,textarea").forEach(function(el){el.disabled=on&&!el.hasAttribute("data-p")&&!el.hasAttribute("data-pr");});
  }
  function fmtTime(t){
    var d=new Date(t||Date.now());
    return d.toLocaleDateString("ar-EG-u-nu-latn")+" "+d.toLocaleTimeString("ar-EG-u-nu-latn",{hour:"2-digit",minute:"2-digit"});
  }
  function renderStatus(){
    var s=document.getElementById("status");
    if(state.saved){
      s.className="status noprint ok";
      s.innerHTML='<span><b>✔ تم حفظ القياسات</b><br>'+fmtTime(state.savedAt)+'</span><button type="button" id="editJob">✏️ تعديل</button>';
    }else{
      s.className="status noprint";
      s.textContent="مسودة: تُحفظ تلقائياً. اضغط «حفظ القياسات» في آخر الصفحة عند الانتهاء.";
    }
  }
  function render(){
    document.getElementById("custTitle").textContent="بيانات الزبون — "+K().t;
    var box=document.getElementById("wins");
    box.innerHTML=state.rooms.map(function(r,ri){
      return '<section class="win" data-ri="'+ri+'">'+
      '<div class="room-head"><div><label>الغرفة '+(ri+1)+'</label><input data-rk="name" value="'+esc(r.name)+'" placeholder="مثال: غرفة الجلوس"></div>'+
      (state.rooms.length>1?'<button type="button" class="del" data-delroom="'+ri+'">حذف الغرفة</button>':'')+'</div>'+
      r.wins.map(function(w,wi){return winHtml(w,wi,r.wins.length);}).join("")+
      '<div class="room-foot"><button type="button" class="noprint" data-addwin="'+ri+'">'+K().add+'</button>'+(state.kind==="curtain"?'<button type="button" class="noprint" data-price="1">💰 حساب القيمة</button>':'')+
      '<span>'+K().rp+' <b data-rsum>'+roomFabric(r)+'</b> '+K().cu+'</span></div>'+(state.kind==="curtain"?pricePanel(r,ri):'')+'</section>';
    }).join("");
    fillPhotos(box);
    summary();
    applyLock();
  }

  function summary(){
    var t=0,n=0;
    var pt=0;
    state.rooms.forEach(function(r){t+=roomFabric(r);n+=r.wins.length;if(state.kind==="curtain")pt+=priceCalc(r).total;if(state.kind==="roller")r.wins.forEach(function(w){pt+=rollTot(w);});});
    document.getElementById("sum").textContent="عدد الغرف: "+state.rooms.length+" — عدد "+(state.kind==="sofa"?"القطع":"النوافذ")+": "+n+" — "+K().tp+": "+(Math.round(t*10)/10)+" "+K().cu+(pt>0?" — إجمالي القيمة: "+displayMoney(pt):"");
  }

  /* ---------- events ---------- */
  var box=document.getElementById("wins");
  box.addEventListener("input",function(e){
    var sec=e.target.closest("[data-ri]");if(!sec)return;
    var r=state.rooms[+sec.getAttribute("data-ri")];
    if(e.target.getAttribute("data-rk")){r.name=e.target.value;save();return;}
    var pk=e.target.getAttribute("data-p");
    if(pk){r.price[pk]=e.target.value;sec.querySelector("[data-pres]").innerHTML=priceHtml(r);summary();save();return;}
    var pwk=e.target.getAttribute("data-pk");
    if(pwk){var ww=r.wins[+e.target.getAttribute("data-pw")];ww[pwk]=e.target.value;sec.querySelector("[data-pres]").innerHTML=priceHtml(r);summary();save();return;}
    var k=e.target.getAttribute("data-k");if(!k)return;
    var wEl=e.target.closest("[data-wi]");var w=r.wins[+wEl.getAttribute("data-wi")];
    w[k]=(e.target.type==="checkbox")?e.target.checked:e.target.value;
    if(state.kind==="roller"&&k==="pcn"){
      var pv=String(w.pcn).replace(/[٠-٩]/g,function(d){return "٠١٢٣٤٥٦٧٨٩".indexOf(d);}).replace(/\D/g,"");
      if(parseInt(pv,10)>100)pv="100";
      w.pcn=pv;var ri0=+sec.getAttribute("data-ri"),wi0=+wEl.getAttribute("data-wi");
      save();render();
      var ne=document.querySelector('[data-ri="'+ri0+'"] [data-wi="'+wi0+'"] [data-k="pcn"]');
      if(ne){ne.focus();try{var ln=ne.value.length;ne.setSelectionRange(ln,ln);}catch(_){}}
      return;
    }
    if(state.kind==="roller"&&k==="ctrl"){save();render();return;}
    if(state.kind==="curtain"&&k==="lay"){save();render();return;}
    if(k==="model"&&MFULL[w.model]){w.full=MFULL[w.model];var fl=wEl.querySelector("[data-fl]");if(fl)fl.value=w.full;save();render();return;}
    if(k==="velvet"){var vb=wEl.querySelector("[data-vbox]");if(vb)vb.hidden=!w.velvet;if(w.velvet)openVelvet(w,wEl,true);}
    if(k==="lining"){var lb=wEl.querySelector("[data-lmbox]");if(lb)lb.hidden=!w.lining;}
    if(k==="hb")wEl.querySelector("[data-hdet]").hidden=!needsDetail(w.hb);
    wEl.querySelector("[data-calc]").textContent=fabricOf(w);
    sec.querySelectorAll("[data-prg]").forEach(function(el){el.value=ringsOf(r.wins[+el.getAttribute("data-prg")]);});
    var rvEl=wEl.querySelector("[data-rv]");if(rvEl)rvEl.value=rollVal(w)>0?displayMoney(rollVal(w)):"";
    var rnEl=wEl.querySelector("[data-rn]");if(rnEl)rnEl.value=rollTot(w)>0?displayMoney(rollTot(w)):"";
    wEl.querySelectorAll("[data-pa]").forEach(function(el){var n=el.getAttribute("data-pa"),x=n==="1"?"":n;el.textContent=pieceArea(w["w"+x],w["h"+x])||"-";});
    wEl.querySelectorAll("[data-fh]").forEach(function(el){var n=el.getAttribute("data-fh"),x=n==="1"?"":n;el.textContent=finalH(w["h"+x]);});
    sec.querySelector("[data-rsum]").textContent=roomFabric(r);
    var pr=sec.querySelector("[data-pres]");if(pr)pr.innerHTML=priceHtml(r);
    summary();save();
  });

  box.addEventListener("focusin",function(e){
    var k=e.target.getAttribute("data-k");if(state.kind!=="roller"||(k!=="pm"&&k!=="ins"))return;
    var sec=e.target.closest("[data-ri]"),wEl=e.target.closest("[data-wi]");if(!sec||!wEl)return;
    var w=state.rooms[+sec.getAttribute("data-ri")].wins[+wEl.getAttribute("data-wi")];e.target.value=w[k]||"";
  });
  box.addEventListener("focusout",function(e){
    var k=e.target.getAttribute("data-k");if(state.kind!=="roller"||(k!=="pm"&&k!=="ins"))return;
    var sec=e.target.closest("[data-ri]"),wEl=e.target.closest("[data-wi]");if(!sec||!wEl)return;
    var w=state.rooms[+sec.getAttribute("data-ri")].wins[+wEl.getAttribute("data-wi")];e.target.value=rollerInputDisplay(w[k]);
    if(state.saved){save();syncRollerAccounting(state);}
  });
  box.addEventListener("change",function(e){
    var f=e.target.getAttribute("data-file");if(!f)return;
    var sec=e.target.closest("[data-ri]"),wEl=e.target.closest("[data-wi]");
    var w=state.rooms[+sec.getAttribute("data-ri")].wins[+wEl.getAttribute("data-wi")];
    var files=Array.prototype.slice.call(e.target.files);e.target.value="";
    files.reduce(function(p,file){
      return p.then(function(){return shrink(file).then(function(d){
        var id="p"+Date.now()+Math.random().toString(36).slice(2,7);
        return putPhoto(id,d).then(function(){w.photos.push(id);});
      });});
    },Promise.resolve()).then(function(){save();refreshPhotos(wEl,w);})
    .catch(function(){alert("تعذر حفظ الصورة على هذا الجهاز.");});
  });

  box.addEventListener("click",function(e){
    if(e.target.tagName==="IMG"&&e.target.closest(".ph")&&e.target.src){
      var v=document.createElement("div");v.className="viewer";
      v.innerHTML='<img alt="">';v.firstChild.src=e.target.src;
      v.addEventListener("click",function(){v.remove();});
      document.body.appendChild(v);return;
    }
    var b=e.target.closest("button");if(!b)return;
    var sec=b.closest("[data-ri]"),ri=sec?+sec.getAttribute("data-ri"):-1;
    var wEl=b.closest("[data-wi]"),wi=wEl?+wEl.getAttribute("data-wi"):-1;
    if(b.hasAttribute("data-pprint")){
      printPriceCalc(state.rooms[ri],ri);
    }else if(b.hasAttribute("data-psend")){
      sendPriceCalc(state.rooms[ri],ri);
    }else if(b.hasAttribute("data-price")){
      var pb=sec.querySelector(".pricebox");pb.hidden=!pb.hidden;priceOpen[ri]=!pb.hidden;
      if(!pb.hidden)pb.scrollIntoView({behavior:"smooth",block:"nearest"});
    }else if(b.hasAttribute("data-velvet")){
      openVelvet(state.rooms[ri].wins[wi],wEl,false);
    }else if(b.hasAttribute("data-pick")){
      wEl.querySelector('input[data-file="'+b.getAttribute("data-pick")+'"]').click();
    }else if(b.hasAttribute("data-delphoto")){
      var id=b.getAttribute("data-delphoto"),w=state.rooms[ri].wins[wi];
      twoStep("هل تريد حذف هذه الصورة؟","سيتم حذف الصورة نهائياً ولا يمكن استرجاعها.",function(){
        w.photos=w.photos.filter(function(x){return x!==id;});
        delPhoto(id);save();refreshPhotos(wEl,w);
      });
    }else if(b.hasAttribute("data-delroom")){
      twoStep("هل تريد حذف هذه الغرفة بكل نوافذها؟","سيتم حذف كل قياسات وصور هذه الغرفة نهائياً ولا يمكن استرجاعها.",function(){
        state.rooms[ri].wins.forEach(function(w){dropPhotos(w.photos);});
        state.rooms.splice(ri,1);save();render();
      });
    }else if(b.hasAttribute("data-delwin")){
      var dw=+b.getAttribute("data-delwin");
      twoStep("هل تريد حذف هذه النافذة؟","سيتم حذف قياسات وصور هذه النافذة نهائياً ولا يمكن استرجاعها.",function(){
        dropPhotos(state.rooms[ri].wins[dw].photos);
        state.rooms[ri].wins.splice(dw,1);save();render();
      });
    }else if(b.hasAttribute("data-addwin")){
      state.rooms[ri].wins.push(blankW());save();render();
      var ws=document.querySelectorAll('[data-ri="'+ri+'"] .w');ws[ws.length-1].scrollIntoView({behavior:"smooth"});
    }
  });

  document.getElementById("addRoom").addEventListener("click",function(){
    var nr=blankR(),pv=state.rooms[state.rooms.length-1];if(pv&&pv.price){nr.price=Object.assign({},pv.price);nr.price.bases="";}state.rooms.push(nr);save();render();
    var s=document.querySelectorAll(".room-head");s[s.length-1].scrollIntoView({behavior:"smooth"});
  });
  document.addEventListener("input",function(e){
    var k=e.target.getAttribute("data-h");if(!k)return;
    state.head[k]=e.target.value;save();
  });
  document.getElementById("reset").addEventListener("click",function(){
    twoStep("هل تريد مسح بيانات هذا الزبون من النموذج؟","سيتم مسح كل بيانات وصور وقياسات هذا الزبون نهائياً ولا يمكن استرجاعها.",function(){
      state.rooms.forEach(function(r){r.wins.forEach(function(w){dropPhotos(w.photos);});});
      state=normalize({id:state.id,head:{},rooms:[blankR()]});
      save();fill();render();renderStatus();
    });
  });

  /* ---------- contact + whatsapp thanks ---------- */
  function normPhone(raw){
    var d=String(raw||"").replace(/[\u0660-\u0669]/g,function(c){return c.charCodeAt(0)-0x660;}).replace(/[\u06F0-\u06F9]/g,function(c){return c.charCodeAt(0)-0x6F0;});
    d=d.replace(/[^\d]/g,"");
    if(d.indexOf("00963")===0)d=d.slice(2);
    else if(d.indexOf("00")===0)d=d.slice(2);
    else if(d.indexOf("963")===0){}
    else if(d.indexOf("0")===0)d="963"+d.slice(1);
    else d="963"+d;
    return d;
  }
  function needNamePhone(n,p){
    n=(n||"").trim();p=(p||"").trim();
    if(!n||!p){alert("اكتب اسم الزبون ورقم الهاتف أولاً.");return null;}
    return {name:n,phone:normPhone(p)};
  }
  function doContact(n,p){
    var c=needNamePhone(n,p);if(!c)return;
    var v="BEGIN:VCARD\r\nVERSION:3.0\r\nN:;"+c.name+";;;\r\nFN:"+c.name+"\r\nTEL;TYPE=CELL:+"+c.phone+"\r\nEND:VCARD\r\n";
    var file=new File([v],"contact.vcf",{type:"text/vcard"});
    function fallback(){
      var a=document.createElement("a");a.href=URL.createObjectURL(file);a.download=c.name.replace(/[\\\/:*?"<>|]/g,"")+".vcf";
      document.body.appendChild(a);a.click();a.remove();
      alert("تم تنزيل ملف جهة الاتصال. افتحه من الإشعارات أو من مدير الملفات ثم اضغط حفظ.");
    }
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      navigator.share({files:[file],title:c.name}).catch(function(e){if(e&&e.name!=="AbortError")fallback();});
    }else fallback();
  }
  function doThanks(n,p){
    var c=needNamePhone(n,p);if(!c)return;
    var msg="مرحباً سيد / ة "+c.name+"، شكراً لاختياركم خشفة لأقمشة الستائر والمفروشات. سعدنا بخدمتكم ونتمنى أن ينال العمل رضاكم. وإن احتجتم أي شيء نحن بالخدمة.";
    window.open("https://wa.me/"+c.phone+"?text="+encodeURIComponent(msg),"_blank");
  }
  document.getElementById("saveContact").addEventListener("click",function(){doContact(state.head.name,state.head.phone);});
  document.getElementById("thanksWa").addEventListener("click",function(){doThanks(state.head.name,state.head.phone);});
  document.getElementById("fContact").addEventListener("click",function(){doContact(document.getElementById("fCust").value,document.getElementById("fPhone").value);});
  document.getElementById("fThanks").addEventListener("click",function(){doThanks(document.getElementById("fCust").value,document.getElementById("fPhone").value);});

  document.getElementById("saveJob").addEventListener("click",function(){
    if(state.kind==="roller"&&state.rooms.some(function(r){return r.wins.some(function(w){return rollTot(w)>0&&!rollerProduct(w);});})){
      alert("اختر نوع الرول لكل نافذة لها قيمة قبل حفظ الفاتورة.");return;
    }
    if(!(state.head.name||"").trim()){
      alert("اكتب اسم الزبون أولاً حتى تجده في قائمة الزبائن.");
      var f=document.querySelector('[data-h="name"]');f.scrollIntoView({behavior:"smooth",block:"center"});f.focus();return;
    }
    state.saved=true;state.savedAt=Date.now();save();
    if(state.kind==="roller")syncRollerAccounting(state);
    applyLock();renderStatus();window.scrollTo({top:0,behavior:"smooth"});
  });
  document.getElementById("status").addEventListener("click",function(e){
    if(e.target.id!=="editJob")return;
    state.saved=false;save();applyLock();renderStatus();
  });

  /* ---------- customers list ---------- */
  var listView=document.getElementById("listView"),homeView=document.getElementById("homeView"),toolbar=document.getElementById("toolbar");
  function kindIds(){return Object.keys(store.jobs).filter(function(i){return (store.jobs[i].kind||"curtain")===section;});}
  function ensureKind(){
    if((state.kind||"curtain")===section)return;
    var ids=kindIds().sort(function(a,b){return store.jobs[b].updated-store.jobs[a].updated;});
    if(ids.length)state=store.jobs[ids[0]];
    else{state=newJob();state.kind=section;store.jobs[state.id]=state;}
    save();
  }
  function showHome(){renderRemind();fabView.hidden=true;formView.hidden=true;listView.hidden=true;homeView.hidden=false;toolbar.hidden=true;stkView.hidden=true;homeView.innerHTML=skHtmlDashboard();document.body.classList.add("khushfa-ready");window.scrollTo(0,0);}
  var depth=0;
  function khushfaGoHome(){
    var alreadyHome=!homeView.hidden&&stkView.hidden&&fabView.hidden&&formView.hidden&&listView.hidden;
    showHome();
    if(!alreadyHome)push("home");
    document.querySelectorAll("#khushfaBottomNav [data-tab]").forEach(function(el){var active=el.getAttribute("data-tab")==="home";el.classList.toggle("active",active);if(active)el.setAttribute("aria-current","page");else el.removeAttribute("aria-current");});
  }
  function push(v){depth++;history.pushState({v:v,sec:section,d:depth},"");}
  window.addEventListener("popstate",function(e){
    var st=e.state||{v:"home",d:0};depth=st.d||0;
    if(st.sec)section=st.sec;
    if(st.v==="stk")stkShow(st.s,st.a);else if(st.v==="curtains")showCurtainsHome();else if(st.v==="fab")showFab();else if(st.v==="list")showList();else if(st.v==="form")showForm();else showHome();
  });
  function enterSection(k){if(k==="stock"||k==="inventory"){stkGo("inventoryHome");return;}if(k==="sales"){stkGo("salesHome");return;}section=k;if(k==="sofa"){showFab();push("fab");return;}showList();push("list");}
  function showCurtainsHome(){
    fabView.hidden=true;formView.hidden=true;listView.hidden=true;toolbar.hidden=true;stkView.hidden=true;homeView.hidden=false;
    homeView.innerHTML=`<section class=\"home-group\"><div class=\"home-group-head\"><h2>الستائر والمفروشات</h2><p>طلبات القياس والتصميم وإدارة زبائن الستائر</p></div><div class=\"home-group-grid\"><button type=\"button\" class=\"hcard\" data-sec=\"curtain\"><img src=\"data:image/jpeg;base64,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\" alt=\"\"><span><b>ستائر قماشية</b><small>Fabric Curtains</small></span></button><button type=\"button\" class=\"hcard\" data-sec=\"roller\"><img src=\"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAEgASADASIAAhEBAxEB/8QAHQABAAICAwEBAAAAAAAAAAAAAAEGBwgCAwUECf/EAGEQAAEDAwEEAgkKEAkJCAMAAAEAAgMEBREGBxIhMUFRCBMUImFxkZLSFhcjMkJTgZOhsRUYJDNDUlVWYnR1orKzwdElJzY3VHJzgpUmNURGV2ODlKM0RUdkZWbh8MLi8f/EABkBAQADAQEAAAAAAAAAAAAAAAABAwQCBf/EACcRAAICAQMDBQEBAQEAAAAAAAABAgMREiExBBNRFCIyQUJScTNh/9oADAMBAAIRAxEAPwDalERAEREAREQBERAEXVVVVPR08lRUzRwwxjefJI4NawdZJ4ALB+vuyitFndJQ6SpheKpvemrlyymYfB7qT4MDwrqMHLg5lJR5M41FTDSQvnqJY4Yoxl75HBrWjrJPALF2reyR0RpwvhoqmW+VTcjcoRmMHwyHDfJlavau2han1zOZL7dZ6mPOW07e8gZ4mDh8JyfCq6tcOl/ozzv8GYtS9lDrO7F8dnhobJCfauYzt8wH9Z/e58TVjK96s1BqV5feb3cLgT0TzFzR4m8h5F5SLTGqMeEUucnyyMeFT4ERd4OAiIpAUKUQEJjwqVGFDQPWserNQaaeH2a9XCgI6IJnNafG3kfIsm6b7KHWVqcxl3hor1CMAl7O0y4/rM4Z8bVh3CDguJVRlyjpTkuGbg6T7JLRGojHDXTzWOqfgblaPY89Qkb3vlwspU1XBWQMnppo5oZBlkkbg5rh1gjgV+disGk9e6l0RUCWw3aopGE5dBnehf44z3vzHwrNPpPuJfHqPJvxlFgbZ/2UVsuhjodX0rbVUngK2AF1O4/hDi5nyjwhZzpKunrqeOppZ4p4JW7zJYnhzXjrBHArJKDi8M0RmpcHciIuToIiIAiIgCIiAZTKhThAEREARFDnboygJJwqDtK2x6e2bwGGpk7turm5it8Dhv8AgLzyY3wniegFY82w9kdHbHT2DRczJqxuY57mAHRwnpbF0Od+FyHRk8tbJ6matmkqKmWSaaVxfJJI4uc9x5kk8SVpp6dy3kUWXY2Ra9e7VNTbRakm7VhioQcx2+AlsDOrI92fC7PgwqgBhOCLfGKisIyNtvLCIi6IYREUkBERQAiIhIREUgIiIQERSoJITKJ0oCOlWzQe0/UuzysElorS6kc7MtDOS6CX+77k+FuD41VEPNcyipLDJTa3Rutsz206e2jRNp4n9wXdrcvoJ3DePWY3cnjxcR0hZCByvzqp55aWeOeCR8Usbg5kjCWuY4ciCOIPhC2S2Q9kYysdBYtazsinOGQXQ4ayQ8g2XoafwuR6cc1gt6dx3iaq7s7M2DymVxa4OaCCCDyIXIBZjQOhERAEREAREQBEUFwCAiSRsTHPe5rWNBJc44AA6StXNt+3qXUD59N6UqXRWsZjqq2M4dV9bWHoj6zzd4ufPb7tvde56jSOmqn+DoyY66rjd/2lw5xtP2g6T7o8OQ44JzkgrZRR+pGW676RwDMDC5DguWFx6VtwZskoiIAiIugwikIhBCIigkIiYQBERAEREBIXtOt9PW6eFZRx7tVREtrGA5LmE97IPAORXi5X1W26VNprGVVMRvAFrmu4te082uHSChB8fNSFY32CmvjXVVhc0SY3pLc92JIz07mfbN+VeDNSz00phmhfFIDgse0h3kKE5OrK9rT9uo5Kasutza6Sjow1ohacGaR3tW56ukr1ajSdtpLLWsmlm+i1JTNqpcH2OPePCM9ZXzU9vqqrRtLT0UEk8tVcHuLYxk4awAZ6hxQCmnt+o4qql+hNNQVMcL54JabIHeDJa4HmCOlVfIcOHJWOoZDpaiqKUTMnu1UwxSdrdvNpYz7Zuel5+RVwDgoJSM27ENvM2lpYdO6oqXzWUkMp6t5JdRdQceZj+Vvi5bVQzRzxMlie2SN7Q5rmkEOB4ggjmF+dIb0rOWwLbU/TtTT6U1DU5tMrhHSVEjv+yPJ4MJ97J80+A8Md9H6iaKrfyzadEByEWI1BERAEREAJwsBdkftffZoH6NsNSWV1Qz6vqIzg08ZH1sHoe4c+pvhKyNtc2j0+zfSkteCyS41GYaGA+7kx7Yj7Vo4n4B0rSStrKi5Vc1ZVzPnqah7pZZXnLnvJySfGVp6erU9T4KLrMbI+ZgxwHLoC5hRjHJF6CMhe9keh7dru/wBVR3SoqoqampTORTENe877WgZIOBxzy6Fkmn2KbOK6tqqSjut1qKijcGVEUdbEXQuPQ4bnBU3sfJ+06ouZzjNAB/1WrL9n01ZrBdLlcrdTmGpuT+2VDi8uBOScNB5DJJx1rDfY1Lk01QTiYv2t7GrNonS9LqCzV9c6N9S2nlgq3Nee+DsOa4AYwWnIPPKw+tntu31Zsut0IcGmW7QsB54yXj9qwTftDz6Xq6Z11qd62yyhklXSMLnMHT3jsd9jJAzg45q2m32+5ldkMPYrChZ/pOxborhSw1dHrSSemqGNlikZQAte1wyCO/5EFfQOxNhx/K6o/wAPHprr1Na+yOzJmvKhbEfSmwffbUf4ePTUfSmwffdUf4e301Pqq/I7EzXhFsP9KbD991R/h49NPpTIfvuqP8PHpqPVV+SezM14RbD/AEpkP33VH+Hj00PYmRdGrp/8PHpp6qvyR2ZGvCLYU9iYzo1dL/h49NY31VsqqdBaoo7XqSt7VbK1xEFzpot5hHAZLSRggkbwzyORkLqN8G9mQ6pL6KHhCFm49jjEWF0WoqmTwCiHHw53k+lyiLA4X+sJ6Wmg4j85PUw8k9mRg/Kkc1mufsb2xta4X+rO8eQoeIHX7ZdbuxzDJA36P1Jz0ih//ZR6mHkdmXgw2x7oyHNcWuacgg4IVx0jerncq8QVs4qqOmjdPJ3RG2RzWtGRhx4g5wrrX9j7R2uinrKrUs7IKeJ0z39w8AGjJ90vC2bW5lLaam5Td6Kg7oLhwEbc5J8Gc+RWQsjPgrlBx5PgueqZrdZoaqW30DK+6PMzo3Q5zCPaueCeLicYXdTVVfqGTTdkNU+jNzL5KjuRgi3YSTjAHgaSvD1JSVF/pavU/fR0RrY7dSgj2/elx8WBgnwuXrQUF/dfrxd9OBpfpyGOIxlocXRbpa7APPk4kc8ZwolLbY6it9y3XzYdp+k0PebzQXG6d22yE1H1QYzHKAMluAARwzxysJgeRbB6O2j2XXVkrtJ1tWLZWXmmNOXPZvNa8tI7w8neIkFYV1Zpe4aNv9XZLmxramncO+YcskYRlr2npaRx+ToVVEnlqR3alzE8dR41KhaSk2a7HTbC66si0Zf6gurImYt9RI7jMwD60T0uaOXWBjmOOfwcr86aepqKKpiqqWaSCeB7ZI5YzhzHA5DgesFbtbHNpMO0jScVZIWMulNiGvhb7mTHB4H2rhxHwjoXndTVpepGymzKwy+IiLMXkFddRPHTQvmme2OONpc97jgNAGST4Au0rCXZP68Nh0vDpqimLa28Z7dunBZTNPfeccN8W8uoR1PBzKWFkwNtb2hTbRtYVFxa9wt0GYKCM+5iB9tjree+PwDoVNHJcFyC9aEdKwjBJ5eSUwiLo5Mi7EZBDqC4OP8AQwP+o1ZGuO0S3W3UEFlmbOZpdwOlaBuRl3tQenjw5csrE+zCq7lu1Y7OM0wH54V0rLbbLhdYbrPCXVUWMODiGu3eRI6cLz78a3k2VZ0bFr2uSNrtm1lgMha2a9QxlwOC3LngkeHiqTW2Ka2XXUugayufcaaCn7poamQ5cG8258IOPhBxwK6No19DKS00Li+V8c7KjtIPEgOJ8pyAooaqsze9ZXendR9spe56aB+Q7d5N58eJwPCcqIrEciT9xmLsar1PX7MKWKVxcaCqmpW56GZD2j4N8hZUNW8dSwjsEmm07s7gDoWuNbUS1Qy4jvThjT8O4T8KyIdUyk8KaPzz+5ZLXiTLoL2otPdcnU3yKe65PwfIqp6qZf6NH5xT1Uy/0aPziq9R3gtXdj+pqd1yDob5FVPVTN/Ro/OKn1UTf0WPzimoYLX3ZJ1NTuuT8HyKqeqmXh9TR+cVI1RL/Ro/OKahpLT3Y/8AB8ixh2RdvhumzGsqZWtMlBPDUxuxxGXBjseMPVnOppTn6lj88rHO3rV2NntVb3xsZJcJooWYdk4a4PcfgDR5VZS/esHFi9rPa2b6pq63QtmnY+N9R3HGx+/kl+5lg+ZWWLU9Rh0jmxjHDcIOc+VYr0XcX2fStqojTBs1PTNBeX4JccuII+Fe03Vr5n9s7ijEzBy3z33yK2aWpkR4L+dRVbY2l7I+2O5MAP710P1DUxzCOQRcR7YA4B6jxVMp9WSsjdUOpWyPPA5ee8+DC5P1N9SlrqVjy85HfnJK4JPJ26a1rotKssEZYKi8TtgwwYJjaQXeU7o+ErHupp326yUOm7c10lXWbtMxjebhwB85xx8JXberjJqzaR26XAo7HBuDJyGuHM5/rE+aunREpvWr59TSxB9PSkw0bXHABxjeHhAJPjd4F6EEq68mSXvngtuu9GPg2WwWS1sbK+yltXI9jeMrxntrvCe+J8TVWdG6u9S14qNR9zvqrNeImMre0gOfSTt55HjyRnmHcOIWTGapOWw09MwMbx9uTvnyKlXTRlJUXGS46dq5rA+TJmZGd+HPM4bwwOfDiOrCprtTTjIsnW+UU+gp7TWUmsobdLH2uh3bra5yNx7QyTBAzx4tcOH4IKsXZBSw3OPR97BYaisthZMWkcS0tcM46t8qg0NYIWXndlNTPWt7jhOMOlLngl2OjgPlC9LaTMIW2S05y+ipSXjqLsAfoZV+PesFX5ZTUKItJScSrpsl1/Ns61fTXMucbfNiCuiHuoSfbY62nvh8I6VTCmeIXM4qSwyU8PKP0UpqmKrp46iCRssMrQ9j2nIc0jII8BC7Vg/sYNfG96dm0tWS71XaBvQFx4vpnHgP7ruHiLVnALyZRcXhnoRlqWThLIyGN0kjmsY0FznOOA0DmVoltO1lJrvW1xvRcTTvk7VStPuYGZDPLxd43FbR9kLq06W2b1scMhZV3RwoISDggPB3yPEwO8oWmQ6AtXSw/Rn6iX5OSIoW5GYKUwiAs2hN7u6rIzgQccdW8F79uq7727tDxSNmqakQ0zpBvsYMEkkDnyGMrH9LVT0U4mpppIZW8nxu3SPhV0oaC51mg6/WJv1Y2e13CGmigwCMvaMvyeRGSOSy21+7JdXPbB6UVujboXVGpKx5rLzQ3ulpWVLycbjXBxAb0Anq6OCrV/1fc9W1EYqqf6kY8PdS0u8A7rJPE5xwB6FY7VJJPsN1VNK9z5H3ume5zuJcSG5JXo9jucXu9cSPqOPkf94uMqKcmuDrGppL7Psg271dLTRU1PoWnjhhYI42Nkmw1oGAB3iev/cW/wCpEPxk3oLMxkd9ufKuJeftj5VidsHvpNKhLyYc+mBuP3kw/GTegn0wNx+8qH42X0FmLfP2x8qdsI90fKo7tf8AI0S/ow99MDcfvJi+Nl9BPpgLj95EXxk3oLMIkP2x8qnth+3PlU92v+Rol5MOHsgLl95MXxk3oKPpgbkP9SovjJvQWZN8/bfKVBeftj5U7tf8jRLyYfZ2QVxdz0VDn+0m9BUfUWubhqzUEFwu1EyaGkPsdviDmRxjOcHmTk4yTxOMcFswwkEHePlWCbPUbu1vUuMkmSoGP+I1X0Tg8tRKrIy2TZ8U21SpeGt9TkY3TnhJJx/NUu2q1LpWyeplgIPvsnEdXtVkcMc0ktJfJzeR0DqTLYxmLvg8Ya3PtSodkPB1ol5Mdx7Walspk9TceSMFvbH8fD7VcvXWqYg57NPRM4c3TPw3ytV+DTETHG7eld7Z2eSqO0mvjbaqSzQzASVk4MjieTG8yfBkjyKytxlLGDmSklnJUX1cls0o/JLq++Sue4477tIPP4Tnyld9p17JZbXBbItOseyIYLy94c93Mu4N5kr3NBW9l3u81+lYe5aRopKGPxDGR4h8rir9gN3mvOJccHc8+BWXWxT04K662/dkx566c7o2N9TEbC3qlk8ntV8F41/dtTRPttttsFAJWls7o5C4lnLGTjdHXjiVlJpEL2xtd7ISC5x6FgmkvjrJd66dtHTVZfJIwsn3sDvycjdI4rmvTLOlbnU8x5Za7BYqeyUFZeWU7Kiot0BkJlJwXYOMDoHyqiXK4VN2r5q6sf2yeZ2844wPAAOgAcAFYLhtDr62z1FpgoqCggqSDM6na7fkA9yS4nAVWV9UGt5clVkk9ohERXlQUKVBUAs+zXWEmhdaW2+NcRBHJ2uqaPdwO4PHwDvvG0Le+GVk8bZY3tex4DmuHIg8QV+dOM8Oa3J7HbWDtU7OqWnnlL6y0u7hlLj3xa0AxuP9wgf3SsfVQ4kjT08vyYi7KrUpuOs6GwRyExWulEkjejtspz5dxrfKsJY4r39f306m11frvvlzamtkMZzn2Np3WfmtC8FaKY4gkU2PMmwiIrTgKcqEUAlZHsZ/iI1J+WqT9FqxwFkax/zD6k/LVJ+i1VXcL/Tuvk7bEB6w+qB1Xmk+Zqs3YqAO1JqDeAOKCLmM/ZVWLG4+sPqj8s0vzNVm7FL+UuoPxCL9as9nwkWw+UTZPcZ9o3zU7Uw57xvmhT+9OHHwLzTYcTFHgHtbceIKe1R+9s80KeocFPDPNMA4dqiH2NnmhO1x+9s80LlnKITk4iOPHCNnLqCdqj4exx+QLl0Y4pyCA6yxnQ1nkC1s0lC47dtXljWktkqyARz9lYtlm44cVrdpdzxt21e2IDeMtUOPR7IzitHT8S/wps5RlXvJgJ4GtbM0cW4HHwFdbIWyb0kETA5/euBaO8PWuIY5rDO1xdJ2zAd9t0L6IiyolLhmMhuJG5xk55f/ACowdnV3OwN7np2sJ93IRyWHNqWjL/qPWFI21W98tB2lkDKluO1xnJLy/q4nPhAGFmOFr5IxG0mNwG8G9EgXJphi+sMxM/hudDOtdwm4vKOZRUluedYbLR6fs1LZYg000MYbHLjBc7mXHwk5K9FrQcU8waHjjG/HNdW4GP7mbIHtcMvyPanwLlEc/U8pJaSe1yeJcvd5JSwS6EPlEUQaG7w7ZJgZz1LUS7DF4uAHIVU2PjHLb8Fsj4oGZZAXhpePdHqWol7aG3q4ADAFVMP+o5auk5ZR1H0fEiItplCIikBFClAQs0dixqM23XVVZXvxFdaVxa3PAyxHeH5pf5Fhde/oG+HTWt7Hd94tZS1kbpDn3BO6780lVWx1QaO4PEkyvMGMjoXNcWjGVyVq4OWAiIhAwoUlQgA5rI9iP8Q2pvy1R/ohY4HNZGsf8w+pvy1R/ohU3cL/AEsh9nOx/wAxGqPyzSfMxWjsUv5Sah/EIv1qq9iH8Q+qfyzSfMxWjsUR/lJqD8Qi/WrPZ8JFkPlE2UTPgPlQft6FHwjivONhJPHmfhKZJxz8q8y9alsmnGxvvF3oLa2T2ndU7Wb+OoHnheWzafod5DW6usRceAHdjf2qVB84I1Isx/8AvFSceD4VwjlbKxr2Pa5jgHNc12Q4cwQekLkTx5hQSSOWMpnPwhRvcEBGMnkgAIzzHlWtmlmSP27axDHbp36vj4O2MWyQOHDxrXPTDHP26avbGcb0lUCeodsZlaKOJFVnKMoOxuMjj9rER/ed1BdYa90735LKhp9qeRH7VAbG+TtTstZ7WN3RldrpSz2OVu9O3627HtlB1kMcC0U7/Y54+LHLiHPe57I27szj7I77VQWcTE0h0zuL3n3KRbso7WHGKRpO6/pcOlQSce1Htna6fHetIc89BKg4cyPtgxCzgXN47x5fAF28JB2mBvsbRk5931hQ5zGMM0TfYXHEjPtSpBLZGlohzvQh4DZPteP/AN4rUe9nN6uPHP1VN+scttGvZI5kjxiBpAYwD2/HqWpN443m4YHDuqb9Y5auk5Zmv4R8iKd0qFuMwREQBCiICFDuIwpUEZCgEtUqGqVIChSiAhEKIAsjWPjsH1N+WqP9ELHKyNYv5iNSj/1uj/RCpt+v9O4cnOxfzDao/LNJ8zFauxSA9UmoPxCL9aqvYv5htUflmk+ZitHYpfylv4/8hF+tWez4SLYfKJskOSjPDkPKp4qOjkvONhrLe7RQ632+aiob+6eelpYniJjJjHuNjZHutz0NG84kDpXqUWynZvqjSVzu1kFwJhp6h9PUCreRvxNJILXjjxx4wV8VC7c7IjVBcAQWzDGOfexK+Ps1TQ6Rq7NomitMEro52vpql72NLJB3z2EZ74HmHcMY6ltcsYSMyjnLZOwPUFPQ7I6Ge83OnpqeCpngikqpmxtawOBDQXEcBk4Cufrk6Lz/ACtsX/Os/etTNP6CqLzcKy13q5stBtkghdBUEF4kdxwxrnAY4ZyOeQvsvOzun0Xebe6/VM9TYauTtbqqkAjkiPhBBAIHfY5EA44qXRGTzkd2SXBtR642jcfytsX/ADjP3qPXI0X99ti/51n71iB+wXSjZhE2tvs2Wh7TE+Nwc08nDDOS7W9j9pcjjJqT8z0FHp4eQrpeDLfri6Mx/Kyx/BWs/etfdN6htkO2fVNdLd6KChqZKntdVJMBHI0yNI3XcjnCsjtgOlxw7bqT8z0FJ7H7SzhjtmpM+Dc9BdwqjHO/JzKyTa2LU/WulJC2I6gtLYRwB7qbxPXzXV6tdNj2M6js8uPrcndTeHj4qst7H7TA+yakx/d9Bc/pf9LAfXNSfmego7UPJPdZaI9a6WhkYxmo7TunJe81TOJ8q6Y9ZaXkZ2uXUFpG6SQ4VTOPyqufS+6W991J5Wegn0v+lx9l1J+Z6CdqPkd1lo9Wemi7fZqO0RhgwxvdTOPj4rg/Wmmd7tsd/tI3uEkZqmcfCOKrf0v+l/fdSfmegpGwDSo+y6k/M9BT2oeR3WWWHWOljI2abUdoG6QGR91Mw0dfNa/2BluqdTXmWto6evpmmeZrX5LSO2k7w3SOjw9Ky2Ox+0s4/XNS+Vnorx9V7C4rLap7xpWvuZraFhnfSVTRvyRj2xYQBxA44OQcYXUIqOUmcyk3yc6PSuitXbK9Q3uhsMdvuFtgdUQzwvkaTugnBa5xBB3SD41g53M9CzNs711a7rZa/R1ZK23z32HuQTCP2NriCAW8ccd7kcceGVi3Vem7hpC/1dlubGtqKdw75nFsjSMte09RHH5OhWUNrKkc2JbNHlIiLSUhERQCEQogDVKhvSpUgKFJUIAiIgA5rJFkH8Q+pfy1SfotWNxzWSLFx2Dam8F6pP0Wqm3hHcPsmxH+IjVH5YpfmYrT2KZxqTUH4hF+tVVsZ/iK1QP/AFik+ZitPYqHGptQfiEX61UWfCRZX8omyfyJu5x0/Ag5dSk8M8V5htNY6mcUu3vU0mffB+bGrvQXw01fT1DHcY5GnxjPEeTKxtqOUs246lcDjJf+jGvet8klXXRRMyQDvvP2rBxJWqzlFVfB9G1HSlhu+1uyUlc8thuNPPTTSQPaHtfHvdreeB5AgYPMBVQCpqdn2q9OXGbuqTT9QWwynjlrXZbg/A4eJ2F8991PLW6/bebfbprsy377cRBxYZX73EloPAZ+HBX0VlPVaX2eXurvJ7Xc79Nl0TuDm7x5EdBxvEjoyAtMYvCyUye7wZV2f3meTQGm7jv+zimdTOceO9uOLePwNC906puAJxJH5gWN9O3eps2jbFaXU8YfDTmR+Sc5e4uwfKvsGopz9gj8pV2jyUOZfBqev6ZI/MCn1UV4+yR+YFQvVJMPsEflKeqOc/YI/KU7Y1svx1RX++R+YFHqor/fI/MCoXqkn94j8pT1Rze8Rn4SnbQ1svvqor/t4/MCeqiv98j8wKheqOf3iPylT6o5/eI/KU7aGtl89VFf75H5gQanr/t4/MCofqkn95j8pT1STe8R+UqO2hrZfhqiuH2SP4sLtpL5PWXKk7c5jgHbpAbjIPMLHnqkm95j8pXfbtTTQ1sc74omxQ+ySOJOA0cTlO0iVMxHWWalp6vXdv3AyS2PdPRyDg6MxzEYB8LXY+AdS9vbjcKe+RaPvLHtfVVVpDakjnvAtOD8L3eVVht3lvVxvwpo3SVd9n3WNA5MdIXn/wDEeLK+3ae6CnqrTZ4nh5ttGI346CcfsaD8KhL3o7/JSwiItBSFClQpAREUAhvHK5LgzxYXPKlcEgqERCAiIoAWRrEf4h9T/lqk+Zqxz0rIlkONhWpfyzSfM1V3cIsr5PjtNq1PNssvdXSy0Y0+ysjfUxOb7PI9m6N5pxwaMtzx61euxTZ/lLqA55UEY/6q9rQlDaZdgFa2epY2nmpqt9XJvfWpcnAPUe9ZgdOfCvG7FTPqkv2eZt8RPj7ass56oSLYxxKJsgR3vIoTnPNOj95XEnrXnGs1O10BDti1O0y9ofMHBjyd3BMbMEZ8q8e02quuV8+gM+oq2SjmpX1ExhfwfuZww8Tw/wDuFnPWezLTus7iau60sratmY+3QSmN7mg8A7gQcdGRkLG02kbZonaZHbrX24U7rQ+c9tk33bzt4HjgfahehTZGbSM1sXFFU0tcdX6RshvVttz6iz1j3B7wwvja9neku3eLD4+BC8e4axrdQXimuF3pxXw0zsspIyWRjpxyPMgZzxKzbspO/saqGtJ4srwceJyrmwKL/I+7k44Vkf6sKyNmW9uCtwwkVk7Tpqh5kk08wuPM9td6KHacRw9TrD/xX+is0l3DCjczzXXe/wDCO0YV9ct5/wBXWfGv9FQdp2OHqejz/bO9FZsLsBUmqbm51WffHfOu4W5eDmVeCkjacfvdj+Od6KkbTj97sfxzvRV1IChW5Kil+ucfvdZ8c70U9c3/ANus+Od6KuicEGSmeuafvdZ8c70U9c3P+rrPjneirnwRCSlHadj/AFdZ8c70V59x1rdNURPtNDSQUEEozNiTvnt6Q5x5DwDiVk+1DeuMA6d79iwVdmgXav4f6TL+mVD34CaLHTz3TTFue6lrLZGWjG+yEGZ+TyDiM/8A8VWmmkqJnzTPdJI8lznuOS4npJXXgJlRCGOTqUskoiZVhyETKKQQiKDjpXIPf1/YDpfXN9s+6Wspax4jBH2Nx3mfmuC8FZu7KrTJt+saC/xxkRXOmEUjujtsRx8rHN81YRVdUtUEzuxYkwiIrUcBEUoAAsnWTSGuqnZTcKaj07HNaa6ojuPbjNioc2Mc2R575p3c9Z6MrGDxljvEfmW7+lJTTW6kpOAZFHBGB1YiYFk6q3RjYuphqyaTiaQROibI9sTyC5gcd1xHIkcis2dis7Go7/8AiMX61YavMYgvNwh3cdrqpmY6sSOCzF2K38pb/wDiEX61TfvW2RUsTRsiOIGMqcZ4dCgZI/8Ahcsnn+xeSegfPLQ00z9+SFrn8MkjisEbSwyPbXCyNoa0WHkPG9Z+J4cCD4lgDafw23Q/kD9r1p6X/oU9R8T2tjcER2F1MhjY525cOJHHk5V/sawybQ9732Nd9Wx8SM49iarDsXOdhFV/UuPzOXhdjOwN0Ne/x6P9U1XR/RW/yZL7lg6YYz/dCjueD3mLzQu0uwuOVwdHAUkDj9Yj80KnVVPTi7Vg7RH9cf7kdauwICplTxvNZ/aP+dWVcldnBw7lp/eIvMCdy0/vEfmhdqnC1FGDp7lp/eI/NCdyU/vEfmhduEwpyMHV3LT+8R+aFPclP7xH5oXbhRhBg+zT9JTm703sER777UdS1ivoxfrmAAAKycAD+0cto9Pf54pf637Fq9f/APP90/HZ/wBY5IvcM88opQq05IRAiAIiKAF72grEdTa2sdn3S5tVWRtkAH2MHef+a0rwVmrsVtNvuWtq2+SM9htdKWMdj7LLwH5of5VxbLTBs7gsySMydkJpQ6m2a174Yy+qthFfCGjJIZ7cDxsLvItMB4OIX6LzRsljdHI1r2OBa5ruRB5haJbT9GP0Jra5WYNcKZsnbqRx91A/izycW+Nqy9JPmJd1Ef0VcIiLcZgiIgOTCA9pcMjPHHUtzrVdKeSAXGkfDNa5msnZViQCNjN0cSejAHEdGFpguxlRM2F0AmkETjkxh53Sf6vJZ76O7jctqs0ZPu1PVU1fqa71lFxpaitmliPWxzyQfh5/Csu9isz/ACkv5z/oMX61YR5nPWs49isM6iv/AAJ+oYuj/epfHFTQqeZmxrT3qnJzxUFpAHenl1Ljgj3J80rx2mehkk9HiWA9poJ22RcP+4P2vWe2tJxwPkWC9pTA3bZCCCP4A6fG9aekXvKOo+J62xdmNhFSf93cfmcvA7Gxwboe9cf9Oj/VNVk2Ng+sNVEA/W7j0Hqcqp2NjidFXv8AHo/1TVfH9Fb+jKecoo8qloJ6D5FWdEgZKp1UP4XrP7R3zq5hhVNqsi8Vf9o/51ZVycz4JRRlFqKCUREAREQHoafP8MU39Y/MVq9fznUF0/HZ/wBY5bQaf/zxTf1j8y1ev3+f7p+Oz/rHLqPJDPiREXZyQiIgCIiAE4GTwC3L7HjSB0ts5o5p4tyrupNdLkcQ1wAjB8TAD8JWruzHRz9d62ttlAPc75O21TgPaws4v8vBvjcFvdFEyGNscbQxjAGta0YDQOQWLqp8RNPTx/RyWF+yZ2fnUWl2ajooS6vs4JkDRxkpj7Yf3T33i3lmfK4yxMmifHI1r2PaWua4ZDgeYKyxk4vKNEo5WD86QeCnKuu1/Z7Ls61jUUDGO+hlVmooJDyMZPFmeth73xbp6VSQvWjJSWUYJLDwSiZRdHITKKOhSAXYBPFZJtWiayx37SlI3U1Zbm6ki9lnossdAcBzWnDhvji3njpWNl67NW3yOptdSLjK6W0sMdE57Wu7Q3qAI4/Dno6lVZGT2R3FpcmwXrP1Lm/ztaj88+muPrN1Z/8AFvUnnn01hf13Nb/d2T4iL0VyG13W4/79f8RF6Kx9i3yi9WVma4tjNU059drUfnH01SblYH6V2qMoJL/WX1zrQ+XuurOXgHe7zmeAx19KpR2wa4xj6OyfEReivp0dqG6an1uK67VZqqkUE0QkLGt70NyBhoA6SrKqrIyzI5snFrYsmh9CyXnZnPeW66u1rDWVbvobC4iJ25vcPbD22OPDpXodj3C6p0Rf4myPhL66LDme59jasYWLV2pKehi03b7maeiqXmHc7Uw47acO4kZ6etXbQuhZfVVc9Ms1pcLLTw0zKsS07SGyuJDcOaHDjg8CpcZJNs5ytkjLzbBKeJudT8v712iySNH+dKr5f3qtnZM8f+Lt58x3prg7ZS/o2uXnzHemqsZO8lkdaJOi7VQ8v715dztxthinFS+Z0km67ebz4ZXlnZNL/tcvXmO9NcJNkRnAbJtauzwDkB0bjx89dRWNyG8npZymT4V542Pt/wBq90+KPpp6z7OnatdT/wAI+mrdaK9LPRBTPjXnes+z/ardPij6aj1n2f7Vbp8UfTTWhpZ6XlQleb60DP8Aardfij6a5DZAwctqt0+KPpprQ0ssWnR/DFLz9t+xavX7+UF1H/nZ/wBY5bAN2RmN3bItrF1Y5vIiMgj89Yn2laBg0V9CqmG7y3L6Ktnle+WIMc1zJADyJznOV1CayQ4vBSkRQVecBERSCCmVKu2x/Z5NtF1jBQyRu+hdNior5B0RA8GA9bzw8WT0LiclFZZMVl4RnXsYdAusOmptUV0W7WXgAQBw4spmnvfPPfeINWbl1wQR00McMLGxxRtDWMaMBoAwAB1YXYvJnJyeT0Ix0rATCIuTopm1bZ1S7SNLTW1+5HXREzUVQ4fWpQOn8Fw4HwcehaRXK3VVorqigroH01VTSOilif7ZjwcEL9ECMrCHZD7IDqeidqqx05dd6SPFTCwcauEDmB0vaOXWOHQFp6e7S8Pgouryso1VTKjPFSvRyYwpUKUyCMJhT0ogIRThQgACs+gYLwy6y1los8tzdHA+N7GuDGt3xgEuPDPg6VWVmnYzUPt1lhnjZG4yVE5cHt3gcBo4hRLglGGZ6eqoKp0E0ctPUQPw5jwWvjcD8hC9Sk1dfqGuqK+nulRHV1LQ2WYY3ngcgeHJe/tfi3NZPkxgy00Tyes4I/YqQoSyhksp2kav6L9V/m/uXH1x9X/d2q8jPRVdyinQhlli9cfV33dqvIz0UG0fV33eqvI30VXEUaUMssnrj6u+7tV5Geinrkau+7tT5Geiq2iaUMlkO0fVv3dqvIz9yj1x9Xfd6q8jf3KuKQp0oZLH64+rvu9VeRv7k9cbV33dqvI30VXMIocUMlkG0bVv3dq/zfRXm3jUl31AKcXWvmqxTBzYQ/GIw45OMAcyvNRMIZChSoXSIIRFCZB9VBQVV0rYKGigkqKqoe2OKGMZc9xOAAt3dk+zum2caUgtoDH182Jq6do+uSkch+C0cB4s9KofY87Hzpmij1XfYN27VUf1LA8caSIjmep7h5Bw6Ss4ALzuou1vC4NlNelZYREWYvCIiAIRkIiA1r2/bC3wPqdYaWpsxuzLcKGJvFp5maMDo6XN+EdK16HLnnwhfoyQHDBWt227sfzG6o1No6kLmHMlXbYm8WnmZIh1dJZ8I6lsovx7ZGa2r7ia7op5KFuMpKIigBERAFmTZlMyLS1FJGx0wjmmbMIxkscXZGR4sLDa+iiuNbbnufRVlRSucMOMMhYSPDjmjQLltjnhl1PTNYfZY6NjZWZ4sO84gHw4PyqiLlI98j3Pke573HLnOOST1k9K49CJYATKnCjCAlERAQeaJ0ogCkKEypBKJlFACImVIBUISg4pkDGfF1rYHYBsOdVy02sNT0pEDCJbfRSt+uHmJng+56WtPPmeGF27EdgD6l1PqXWFLuwDElJbZW8XnmJJR0DpDOnmepbJNaGjAAWC+/PtiaqqvtkgYCIiyGkIiIAiJhAEREAQjgiIDCW2Hse6XVbpr7pdsNFeXZdNTHDYaw9f4Dz18j09a1buVtrbNXzW+5Us1JVwO3ZYZmlr2Hwj9vIr9EDxVQ2g7LNObR6IRXal3KuNpEFdBhs0Pgz0t/BOQtFXUOOz4KLKVLdGiueK5BX7aJsW1Ls7kknnh7vtQPe3CnadwD/eN5sPj4eFUHGPEvQjJSWUZZRcXhhERdHIRMomAEQIgCIgUAKFJQKQRhMKURghERAFPQoTKYAyikDKvuzrYxqXaJLHNTwGgtRPf3CoaQwjqjHN58XDrK5lNRWWdKLfBSLfb6y8V0NBbqWarq53bkUMLC57z4AFtLsd7Hql0qYb7qhkVZeBh8NNwdDSHr6nvHXyHR1q+7PdlmndnND2q1U3bKuRoE9dMAZpfBn3LfwRw8auAGF59vUOWy4NddKjuwAiIs5cEREAREQBERAEREAREQBERAcZI2SMLHtDmuGCCMgjqIWHdoHY16d1M6WtsEgsVe7LixjN6mkPhZ7nxt8izIi6jJxeUQ4p8miWttlertByOdd7VIaQHva2mzLAfG4e18TgFUmuyM5yF+jD4myMcx7Wua4YLSMgjqKxzq3YBoXVZkmNs+hdW/JNRbiIiT4We1PkWqHV/wBIzy6f+TS5FnDU/Yq6kt5fLp+40d2iHtYpvYJsfDlp8oWLtQaB1XpYu+jOnrjSMbzldCXR+e3LflWqN0JcModclyjwMqcrgHZ5LkuzglEyikDCBEKAJlcScIDno+VQCUXv2HQGq9Tlv0H0/catrsYkbCWx+e7DflWUNMdivqW4OZLfrhRWmLm6OI9vm+TDR5Sq5WwjyztQk/owdnAyTgeFW/RmynV2vHsdaLVI2lJ41tT7FAB/WPtv7oK2k0lsA0LpUsm+hn0Uq2cRUXAiXB6wz2g8iyMyNsbGsY0Na0YAAwAOpZp9X9RL49P5MObP+xp09pl0VbqCQX2vbhwY9u7TRnwM9343eRZijiZExrGMDGtGA0DAA6guaLLKTk8svjFLgIiLk6CYREAREQBERAf/2Q==\" alt=\"\"><span><b>ستائر رول - دبل رول</b><small>Roller Blinds - Double Roll</small></span></button><button type="button" class="hcard" data-sec="sofa"><img src="data:image/jpeg;base64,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" alt=""><span><b>أقمشة كنب - تشكيلات</b><small>Sofa Fabrics - Collections</small></span></button></div></section>`;
    document.body.classList.add("khushfa-ready");window.scrollTo(0,0);
  }

  /* Mobile bottom navigation: reuse existing application routes and data modules. */
  window.khushfaNavigateTab=function(tab){
    try{
      if(tab==="home"){khushfaGoHome();}
      else if(tab==="sales"){stkGo("salesHome");}
      else if(tab==="inventory"){stkGo("inventoryHome");}
      else if(tab==="curtains"){showCurtainsHome();push("curtains");}
      else if(tab==="more"){stkGo("settings");}
      document.querySelectorAll("#khushfaBottomNav [data-tab]").forEach(function(el){
        var active=el.getAttribute("data-tab")===tab;
        el.classList.toggle("active",active);
        if(active)el.setAttribute("aria-current","page");else el.removeAttribute("aria-current");
      });
    }catch(err){console.error("Khushfa bottom navigation:",err);alert("تعذر فتح القسم: "+(err&&err.message?err.message:String(err)));}
  };
  /* Route the two measurement cards through the same navigation used by the app. */
  homeView.addEventListener("click",function(e){var d=e.target&&e.target.closest?e.target.closest("[data-dash]"):null;if(d&&homeView.contains(d)){e.preventDefault();skAct(d.getAttribute("data-dash"),d);return;}var b=e.target&&e.target.closest?e.target.closest("[data-sec]"):null;if(!b||!homeView.contains(b))return;var k=b.getAttribute("data-sec");if(k==="curtain"||k==="roller"||k==="sofa"){e.preventDefault();enterSection(k);}});
  function updateTool(){
    document.getElementById("showList").textContent=formView.hidden?"↩ رجوع للنموذج":"👥 الزبائن ("+kindIds().length+")";
  }
  function showForm(){fabView.hidden=true;stkView.hidden=true;ensureKind();homeView.hidden=true;toolbar.hidden=false;listView.hidden=true;formView.hidden=false;fill();render();renderStatus();updateTool();window.scrollTo(0,0);}
  function showList(){
    fabView.hidden=true;stkView.hidden=true;
    Object.keys(store.jobs).forEach(function(id){if(id!==state.id&&isEmpty(store.jobs[id]))delete store.jobs[id];});
    persist();renderList();homeView.hidden=true;toolbar.hidden=false;formView.hidden=true;listView.hidden=false;updateTool();window.scrollTo(0,0);
  }
  function cnt(n,one,two,few,many){return n===1?one:n===2?two:n<=10?n+" "+few:n+" "+many;}
  function countWins(j){var n=0;j.rooms.forEach(function(r){n+=r.wins.length;});return n;}
  function renderList(){
    document.getElementById("secTitle").textContent=KINDS[section].t;
    var q=(document.getElementById("q").value||"").trim().toLowerCase();
    var ids=Object.keys(store.jobs).sort(function(a,b){var da=store.jobs[a].head.date||"",db=store.jobs[b].head.date||"";return da<db?1:da>db?-1:store.jobs[b].updated-store.jobs[a].updated;}).filter(function(id){return !(document.body.classList.contains("split")&&isEmpty(store.jobs[id]));});
    var lastDay=null,dayCnt={};
    ids.forEach(function(id){var j=store.jobs[id];if((j.kind||"curtain")!==section)return;if(q&&((j.head.name||"")+" "+(j.head.phone||"")).toLowerCase().indexOf(q)<0)return;var d=j.head.date||"";dayCnt[d]=(dayCnt[d]||0)+1;});
    var html=ids.filter(function(id){
      var j=store.jobs[id];if((j.kind||"curtain")!==section)return false;return !q||((j.head.name||"")+" "+(j.head.phone||"")).toLowerCase().indexOf(q)>-1;
    }).map(function(id){
      var j=store.jobs[id],cur=id===state.id,dk=j.head.date||"",hdr="";
      if(dk!==lastDay){lastDay=dk;hdr='<div class="fday">'+esc(dk?dayLabel(dk):"بدون تاريخ")+'<small>'+dayCnt[dk]+' زبون</small></div>';}
      return hdr+'<section class="job"><div class="job-top"><h2>'+esc(j.head.name||"زبون بدون اسم")+'</h2><div class="tags">'+(j.saved?'<span class="tag">✔ محفوظ</span>':'<span class="tag draft">مسودة</span>')+(cur?'<span class="tag cur">مفتوح الآن</span>':'')+'</div></div>'+
        '<div class="job-meta">'+(j.head.phone?esc(j.head.phone)+' — ':'')+esc(j.head.date||"")+' — '+cnt(j.rooms.length,"غرفة واحدة","غرفتان","غرف","غرفة")+"، "+(section==="sofa"?cnt(countWins(j),"قطعة واحدة","قطعتان","قطع","قطعة"):cnt(countWins(j),"نافذة واحدة","نافذتان","نوافذ","نافذة"))+'</div>'+
        (j.head.addr?'<div class="job-meta">'+esc(j.head.addr)+'</div>':'')+(section==="roller"&&j.head.install?'<div class="job-meta">📅 التسليم: '+esc(j.head.install)+'</div>':'')+
        '<div class="bar"><button type="button" class="primary" data-open="'+id+'">فتح</button><button type="button" class="del" data-deljob="'+id+'">حذف</button></div></section>';
    }).join("");
    document.getElementById("jobs").innerHTML=html||'<p class="sub">لا يوجد زبائن مطابقون. اضغط "+ زبون جديد" للبدء.</p>';
  }
  document.getElementById("showList").addEventListener("click",function(){if(formView.hidden){showForm();push("form");}else{showList();push("list");}});
  document.getElementById("newJob").addEventListener("click",function(){
    if(!isEmpty(state)){
      var nj=newJob();nj.kind=section;state=nj;store.jobs[nj.id]=nj;
    }else state.kind=section;
    save();
    showForm();push("form");
    var f=document.querySelector('[data-h="name"]');if(f)f.focus();
  });
  document.getElementById("q").addEventListener("input",renderList);
  document.getElementById("jobs").addEventListener("click",function(e){
    var b=e.target.closest("button");if(!b)return;
    var id=b.getAttribute("data-open");
    if(id){state=store.jobs[id];save();showForm();push("form");return;}
    id=b.getAttribute("data-deljob");
    if(id)twoStep("هل تريد حذف هذا الزبون؟","سيتم حذف الزبون وكل قياساته وصوره نهائياً ولا يمكن التراجع.",function(){
      store.jobs[id].rooms.forEach(function(r){r.wins.forEach(function(w){dropPhotos(w.photos);});});
      voidRollerAccounting(id);
      delete store.jobs[id];
      if(id===state.id){
        if(Object.keys(store.jobs).length)state=store.jobs[latestId()];
        else{state=newJob();store.jobs[state.id]=state;}
      }
      store.cur=state.id;persist();renderList();updateTool();syncForm();
    });
  });
  
  document.getElementById("goHome").addEventListener("click",khushfaGoHome);
  function updCur(){
    var row=document.getElementById("curRow"),sel=document.getElementById("curSel");if(!row||!sel)return;
    var isC=(state.kind||"curtain")==="curtain";row.hidden=!isC;
    sel.value=state.head.cur==="syp"?"syp":"usd";
    var nt=document.getElementById("curNote");if(nt)nt.textContent=(isC&&state.head.cur==="syp"&&state.head.rate)?("سعر الصرف المعتمد: 1$ = "+Number(state.head.rate).toLocaleString("en-US")+" ل.س"):"";
    var ld=document.getElementById("lblDisc");if(ld)ld.textContent="الحسم ("+curSym()+")";
  }
  function arNum(v){return parseFloat(String(v||"").replace(/[٠-٩]/g,function(d){return d.charCodeAt(0)-1632;}).replace(/[٬,\s]/g,"").replace("٫","."));}
  document.getElementById("curSel").addEventListener("change",function(e){
    var to=e.target.value,from=curOf();if(to===from)return;
    var msg=to==="syp"?"التحويل إلى الليرة السورية.\nأدخل سعر الصرف (معامل التحويل) ليتم تحويل الأسعار المدخلة تلقائياً.\n\nأو اتركه فارغاً (أو 0) لتغيير العملة فقط وإدخال الأسعار بالليرة يدوياً بدون تحويل.":"تغيير طريقة عرض العملة.\nأدخل سعر الصرف (معامل التحويل) ليتم تحويل الأسعار المدخلة تلقائياً.\n\nأو اتركه فارغاً (أو 0) لتغيير العملة فقط وإدخال القيم يدوياً بدون تحويل.";
    var ans=window.prompt(msg,state.head.rate||"");
    if(ans===null){e.target.value=from;return;}
    var rate=arNum(ans),noConv=!(rate>0);
    function conv(v){if(noConv)return v;if(v===""||v==null)return v;var n=parseFloat(v);if(!isFinite(n))return v;n=to==="syp"?Math.round(n*rate):Math.round(n/rate*100)/100;return String(n);}
    state.rooms.forEach(function(r){
      ["fab","chf","vel","lin","ltail","tail","inst","ring","basev"].forEach(function(k){if(r.price)r.price[k]=conv(r.price[k]);});
      r.wins.forEach(function(w){["rp1","rp2","rp3"].forEach(function(k){w[k]=conv(w[k]);});});
    });
    ["disc","deposit","deposit2"].forEach(function(k){state.head[k]=conv(state.head[k]);});
    state.head.cur=to;state.head.rate=noConv?"":String(rate);
    save();fill();render();renderStatus();
  });
  function fill(){
    document.querySelectorAll("[data-h]").forEach(function(el){el.value=state.head[el.getAttribute("data-h")]||"";});
    updCur();
    var li=document.getElementById("lblInstall");if(li)li.textContent=(state.kind==="roller")?"موعد التسليم":"موعد التركيب المتفق عليه";
  }

  /* ---------- fabrics (sofa) window: by day ---------- */
  var stkView=document.getElementById("stkView"),FKEY="khushfa-fab-v1",fabs=[],fabEdit=null,fabView=document.getElementById("fabView");
  try{fabs=JSON.parse(localStorage.getItem(FKEY)||"[]")||[];}catch(e){fabs=[];}
  function fabPersist(){try{localStorage.setItem(FKEY,JSON.stringify(fabs));}catch(e){}if(window.__ks)window.__ks();}
  function ftoday(){var d=new Date();return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2);}
  function fnum(v){return parseFloat(v)||0;}
  function fmoney(v){return (Math.round(v*100)/100).toLocaleString("en-US");}
  function dayLabel(k){var p=k.split("-"),d=new Date(+p[0],+p[1]-1,+p[2]);var t=d.toLocaleDateString("ar",{weekday:"long",year:"numeric",month:"long",day:"numeric"});return k===ftoday()?"اليوم — "+t:t;}
  function showFab(){
    stkView.hidden=true;homeView.hidden=true;formView.hidden=true;listView.hidden=true;toolbar.hidden=true;fabView.hidden=false;
    document.getElementById("fabForm").hidden=true;hideLed();window.scrollTo(0,0);
  }
  function renderFab(){
    var q=(document.getElementById("fabQ").value||"").trim().toLowerCase(),days={};
    fabs.filter(function(f){return !q||(f.cust+" "+(f.phone||"")+" "+f.name+" "+f.num+" "+itemsOf(f).map(function(x){return (x.name||"")+" "+(x.num||"");}).join(" ")).toLowerCase().indexOf(q)>-1;}).forEach(function(f){(days[f.date]=days[f.date]||[]).push(f);});
    var keys=Object.keys(days).sort().reverse(),h="";
    keys.forEach(function(k){
      var it=days[k],ti=0,tp=0,tm=0;it.forEach(function(f){ti+=fnet(f);tp+=fnum(f.paid)+fnum(f.paid2);tm+=fnum(f.meters);});
      h+='<div class="fday">'+esc(dayLabel(k))+'<small>'+it.length+' زبون — الأمتار: '+fmoney(tm)+' — الفواتير: '+fmoney(ti)+' — الدفعات: '+fmoney(tp)+' — المتبقي: '+fmoney(ti-tp)+'</small></div>';
      it.sort(function(a,b){return b.id-a.id;}).forEach(function(f){
        h+='<section class="job"><div class="job-top"><h2>'+esc(f.cust||"زبون بدون اسم")+'</h2></div>'+
          '<div class="job-meta">'+(f.phone?esc(f.phone)+' — ':'')+(itemsOf(f).length>1?'</div>'+itemsOf(f).map(function(x){return '<div class="job-meta">• '+esc(x.name||"مادة")+(x.num?' — رقم '+esc(x.num):'')+(x.meters?' — '+fmoney(fnum(x.meters))+' م':'')+(x.price?' × '+fmoney(fnum(x.price)):'')+'</div>';}).join(""):esc(f.name||"")+(f.num?' — رقم '+esc(f.num):'')+(f.meters?' — '+fmoney(fnum(f.meters))+' م':'')+'</div>')+
          '<div class="job-meta">الفاتورة: '+fmoney(fnum(f.inv))+(fnum(f.disc)?' — الحسم: '+fmoney(fnum(f.disc))+' — الصافي: '+fmoney(fnet(f)):'')+(f.price?' ('+fmoney(fnum(f.price))+' للمتر)':'')+' — الدفعة: '+fmoney(fnum(f.paid))+(fnum(f.paid2)?' + '+fmoney(fnum(f.paid2))+(f.paid2d?' ('+esc(f.paid2d)+')':''):'')+' — <span class="frem">المتبقي: '+fmoney(fnet(f)-fnum(f.paid)-fnum(f.paid2))+'</span></div>'+(f.del?'<div class="job-meta">📅 التسليم: '+esc(f.del)+'</div>':'')+
          '<div class="bar"><button type="button" class="primary" data-fe="'+f.id+'">تعديل</button><button type="button" class="rcptbtn" data-fp="'+f.id+'">🧾 فاتورة 80 مم</button><button type="button" class="phonebtn" data-fs="'+f.id+'">🖨 إرسال للطباعة على اللابتوب</button><button type="button" class="rcptbtn" data-fq="'+f.id+'">📋 بيان بدون أسعار</button><button type="button" class="phonebtn" data-fr="'+f.id+'">📋 إرسال بيان بدون أسعار للابتوب</button><button type="button" class="del" data-fd="'+f.id+'">حذف</button></div></section>';
      });
    });
    document.getElementById("fabList").innerHTML=h||'<p class="sub">لا يوجد زبائن. اضغط "+ زبون جديد" للبدء.</p>';
  }
  function openFabForm(f){
    fabEdit=f?f.id:null;
    document.getElementById("fCust").value=f?f.cust:"";document.getElementById("fPhone").value=f?(f.phone||""):"";fItemsCur=f?itemsOf(f).map(function(x){return {name:x.name||"",num:x.num||"",meters:x.meters||"",price:x.price||""};}):[blankItem()];if(!fItemsCur.length)fItemsCur=[blankItem()];renderItems();
    document.getElementById("fPaid2").value=f?(f.paid2||""):"";document.getElementById("fPaid2d").value=f?(f.paid2d||""):"";document.getElementById("fDel").value=f?(f.del||""):"";document.getElementById("fInv").value=f?f.inv:"";document.getElementById("fDisc").value=f?(f.disc||""):"";
    document.getElementById("fPaid").value=f?f.paid:"";document.getElementById("fDate").value=f?f.date:ftoday();updNet();
    document.getElementById("fabForm").hidden=false;document.getElementById("fCust").focus();
  }
  document.getElementById("fabNew").addEventListener("click",function(){openFabForm(null);});
  document.getElementById("fCancel").addEventListener("click",function(){document.getElementById("fabForm").hidden=true;});
  document.getElementById("fSave").addEventListener("click",function(){
    var cleanItems=fItemsCur.filter(function(x){return x.name||x.num||x.meters||x.price;}).map(function(x){return {name:x.name.trim(),num:x.num.trim(),meters:x.meters,price:x.price};});
    var totM=0;cleanItems.forEach(function(x){totM+=fnum(x.meters);});
    var r={cust:document.getElementById("fCust").value.trim(),phone:document.getElementById("fPhone").value.trim(),items:cleanItems,name:cleanItems.map(function(x){return x.name;}).filter(Boolean).join(" + "),num:cleanItems.map(function(x){return x.num;}).filter(Boolean).join(" + "),meters:totM?String(Math.round(totM*100)/100):"",price:cleanItems.length===1?cleanItems[0].price:"",paid2:document.getElementById("fPaid2").value,paid2d:document.getElementById("fPaid2d").value,del:document.getElementById("fDel").value,inv:document.getElementById("fInv").value,disc:document.getElementById("fDisc").value,paid:document.getElementById("fPaid").value,date:document.getElementById("fDate").value||ftoday()};
    if(!r.cust&&!r.name){alert("اكتب اسم الزبون أو المادة");return;}
    if(fabEdit){fabs.forEach(function(f){if(f.id===fabEdit){for(var k in r)f[k]=r[k];}});}
    else{r.id=Date.now();fabs.push(r);}
    fabPersist();document.getElementById("fabForm").hidden=true;renderFab();
  });
  document.getElementById("fabQ").addEventListener("input",renderFab);
  document.getElementById("fabList").addEventListener("click",function(e){
    var b=e.target.closest("button");if(!b)return;
    var id=+(b.getAttribute("data-fe")||0),did=+(b.getAttribute("data-fd")||0),fpid=+(b.getAttribute("data-fp")||0),fsid=+(b.getAttribute("data-fs")||0),fqid=+(b.getAttribute("data-fq")||0),frid=+(b.getAttribute("data-fr")||0);
    if(frid){var rf=fabs.filter(function(x){return x.id===frid;})[0];if(rf)sendToLaptop(fabSlip(rf));return;}
    if(fqid){var qf=fabs.filter(function(x){return x.id===fqid;})[0];if(qf)printReceipt(fabSlip(qf));return;}
    if(fsid){var sf=fabs.filter(function(x){return x.id===fsid;})[0];if(sf)sendToLaptop(fabReceipt(sf));return;}
    if(fpid){var pf=fabs.filter(function(x){return x.id===fpid;})[0];if(pf)printReceipt(fabReceipt(pf));return;}
    if(id){var f=fabs.filter(function(x){return x.id===id;})[0];if(f){openFabForm(f);window.scrollTo(0,0);}}
    else if(did)twoStep("هل تريد حذف هذا الزبون؟","سيتم حذف الزبون وبياناته نهائياً ولا يمكن التراجع.",function(){fabs=fabs.filter(function(x){return x.id!==did;});fabPersist();renderFab();});
  });

  /* ---------- catalog loans & warehouse transfers (auto-growing rows) ---------- */
  var CKEY="khushfa-cat-v1",WKEY="khushfa-wh-v1",WFKEY="khushfa-whf-v1",IKEY="khushfa-inv-v1",IGKEY="khushfa-invg-v1",cats=[],whs=[],whf=[],invs=[],invg=[],curF=null,curG=null,invView="groups",whView="folders";
  try{cats=JSON.parse(localStorage.getItem(CKEY)||"[]")||[];}catch(e){cats=[];}
  try{whs=JSON.parse(localStorage.getItem(WKEY)||"[]")||[];}catch(e){whs=[];}
  try{whf=JSON.parse(localStorage.getItem(WFKEY)||"[]")||[];}catch(e){whf=[];}
  try{invs=JSON.parse(localStorage.getItem(IKEY)||"[]")||[];}catch(e){invs=[];}
  try{invg=JSON.parse(localStorage.getItem(IGKEY)||"[]")||[];}catch(e){invg=[];}
  var LED={
    cat:{key:CKEY,arr:cats,box:"catBox",rows:"catRows",cols:"1fr 1fr 36px",f:[{k:"name",ph:"اسم الكتلوك"},{k:"cust",ph:"الزبون ورقم الهاتف"}]},
    whf:{key:WFKEY,arr:whf,f:[]},
    invg:{key:IGKEY,arr:invg,f:[]},
    inv:{key:IKEY,arr:invs,box:"invBox",rows:"invRows",flt:function(r){return r.gid===curG;},mk:function(o){o.gid=curG;},cols:"1.6fr .9fr 36px",f:[{k:"name",ph:"اسم المادة"},{k:"m",ph:"عدد الأمتار",t:"number",im:"decimal"}]},
    wh:{key:WKEY,arr:whs,box:"whBox",rows:"whRows",flt:function(r){return r.fid===curF;},mk:function(o){o.fid=curF;},cols:"1.3fr .9fr .8fr 36px",f:[{k:"name",ph:"اسم المادة"},{k:"num",ph:"رقم المادة"},{k:"m",ph:"عدد الأمتار",t:"number",im:"decimal"}]}
  };
  function ledSave(c){try{localStorage.setItem(c.key,JSON.stringify(c.arr));}catch(e){}if(window.__ks)window.__ks();}
  function ledNewId(){return String(Date.now())+Math.random().toString(36).slice(2,6);}
  function ledRowHtml(c,r){
    return '<div class="ledrow" style="grid-template-columns:'+c.cols+'" data-id="'+esc(r.id)+'">'+c.f.map(function(f){
      return '<input data-k="'+f.k+'" type="'+(f.t||"text")+'"'+(f.im?' inputmode="'+f.im+'"':'')+' placeholder="'+f.ph+'" aria-label="'+f.ph+'" value="'+esc(r[f.k]||"")+'">';
    }).join("")+'<button type="button" class="ledx" aria-label="حذف السطر">✕</button></div>';
  }
  function ledBlank(){return {id:ledNewId()};}
  function renderLed(c){
    c.arr.sort(function(a,b){return String(a.id)<String(b.id)?-1:1;});
    document.getElementById(c.rows).innerHTML=c.arr.filter(c.flt||function(){return true;}).map(function(r){return ledRowHtml(c,r);}).join("")+ledRowHtml(c,ledBlank());
  }
  function ledHas(c,row){return c.f.some(function(f){return (row.querySelector('[data-k="'+f.k+'"]').value||"").trim();});}
  function ledBind(c){
    var rowsEl=document.getElementById(c.rows);
    function onEdit(e){
      var row=e.target.closest(".ledrow");if(!row)return;
      var id=row.getAttribute("data-id"),has=ledHas(c,row),idx=-1;
      c.arr.forEach(function(r,i){if(r.id===id)idx=i;});
      if(has){
        var o=idx>-1?c.arr[idx]:{id:id};if(idx<0&&c.mk)c.mk(o);
        c.f.forEach(function(f){o[f.k]=row.querySelector('[data-k="'+f.k+'"]').value.trim();});
        if(idx<0)c.arr.push(o);
        ledSave(c);
        if(row===rowsEl.lastElementChild){rowsEl.insertAdjacentHTML("beforeend",ledRowHtml(c,ledBlank()));}
      }else if(idx>-1){c.arr.splice(idx,1);ledSave(c);}
    }
    rowsEl.addEventListener("input",onEdit);
    rowsEl.addEventListener("change",onEdit);
    rowsEl.addEventListener("click",function(e){
      var b=e.target.closest(".ledx");if(!b)return;
      var row=b.closest(".ledrow"),id=row.getAttribute("data-id");
      function del(){
        c.arr.forEach(function(r,i){if(r.id===id){if(c===LED.wh)trashAdd("wh",r);c.arr.splice(i,1);}});
        ledSave(c);renderLed(c);
      }
      if(ledHas(c,row))twoStep("هل تريد حذف هذا السطر؟","سيتم حذف بياناته نهائياً ولا يمكن التراجع.",del);else if(row!==rowsEl.lastElementChild)del();
    });
  }
  function hideLed(){
    document.getElementById("catBox").hidden=true;document.getElementById("whBox").hidden=true;document.getElementById("invBox").hidden=true;document.getElementById("sofaBox").hidden=true;
    document.getElementById("fabQ").hidden=false;document.getElementById("fabList").hidden=false;renderFab();
  }
  function showLed(c){
    document.getElementById("fabForm").hidden=true;document.getElementById("fabQ").hidden=true;document.getElementById("fabList").hidden=true;
    document.getElementById("catBox").hidden=true;document.getElementById("whBox").hidden=true;document.getElementById("invBox").hidden=true;document.getElementById("sofaBox").hidden=true;
    document.getElementById(c.box).hidden=false;renderLed(c);window.scrollTo(0,0);
  }

  /* ---------- warehouse trash: nothing is lost for good ---------- */
  var TKEY="khushfa-wh-trash-v1",trash=[];
  try{trash=JSON.parse(localStorage.getItem(TKEY)||"[]")||[];}catch(e){trash=[];}
  function trashSave(){
    var lim=Date.now()-90*86400000;
    trash=trash.filter(function(x){return x&&x.at>lim;}).slice(-600);
    try{localStorage.setItem(TKEY,JSON.stringify(trash));}catch(e){}
  }
  function trashAdd(t,o){
    if(!o||!o.id)return;
    for(var i=0;i<trash.length;i++)if(trash[i].t===t&&String(trash[i].o.id)===String(o.id))trash.splice(i--,1);
    if(t==="wh"&&!(o.name||o.num||o.m))return;
    trash.push({t:t,o:JSON.parse(JSON.stringify(o)),at:Date.now()});trashSave();
  }
  function renderTrash(){
    var el=document.getElementById("whTrashList"),h="";
    var fo=trash.filter(function(x){return x.t==="whf";}).sort(function(a,b){return b.at-a.at;});
    var ro=trash.filter(function(x){return x.t==="wh";});
    fo.forEach(function(x){
      var n=ro.filter(function(r){return r.o.fid===x.o.id;}).length;
      h+='<div class="ledfold" data-t="whf" data-id="'+esc(x.o.id)+'"><button type="button" class="fopen" disabled style="opacity:1">📁 '+esc(x.o.name)+' <small>('+n+' مادة — '+new Date(x.at).toLocaleDateString("en-GB")+')</small></button><button type="button" class="trest">استرجاع</button></div>';
    });
    var single=ro.filter(function(r){return !fo.some(function(f){return f.o.id===r.o.fid;});}).sort(function(a,b){return b.at-a.at;});
    single.forEach(function(x){
      h+='<div class="ledfold" data-t="wh" data-id="'+esc(x.o.id)+'"><button type="button" class="fopen" disabled style="opacity:1">'+esc((x.o.name||"")+" "+(x.o.num||"")+" — "+(x.o.m||"")+" م")+' <small>('+new Date(x.at).toLocaleDateString("en-GB")+')</small></button><button type="button" class="trest">استرجاع</button></div>';
    });
    el.innerHTML=h||'<p style="color:var(--mute)">لا يوجد شيء محذوف.</p>';
  }
  function whShowTrash(){
    whView="trash";curF=null;
    document.getElementById("whFolderView").hidden=true;document.getElementById("whRowsView").hidden=true;document.getElementById("whTrashView").hidden=false;
    document.getElementById("whPrint").hidden=true;document.getElementById("whTitle").textContent="🗑️ المحذوفات";
    renderTrash();window.scrollTo(0,0);
  }
  document.getElementById("whTrashBtn").addEventListener("click",whShowTrash);
  document.getElementById("whTrashList").addEventListener("click",function(e){
    var b=e.target.closest(".trest");if(!b)return;
    var row=b.closest(".ledfold"),t=row.getAttribute("data-t"),id=row.getAttribute("data-id");
    function has(a,i){return a.some(function(r){return String(r.id)===String(i);});}
    if(t==="whf"){
      var f=trash.filter(function(x){return x.t==="whf"&&String(x.o.id)===id;})[0];if(!f)return;
      if(!has(whf,f.o.id))whf.push(f.o);
      trash.filter(function(x){return x.t==="wh"&&x.o.fid===f.o.id;}).forEach(function(x){if(!has(whs,x.o.id))whs.push(x.o);});
      trash=trash.filter(function(x){return !(x.t==="whf"&&String(x.o.id)===id)&&!(x.t==="wh"&&x.o.fid===f.o.id);});
      trashSave();ledSave(LED.whf);ledSave(LED.wh);
    }else{
      var r=trash.filter(function(x){return x.t==="wh"&&String(x.o.id)===id;})[0];if(!r)return;
      if(!whf.some(function(x){return x.id===r.o.fid;})){alert("المجلد الذي كانت فيه هذه المادة غير موجود. استرجع المجلد أولاً.");return;}
      if(!has(whs,r.o.id))whs.push(r.o);
      trash=trash.filter(function(x){return !(x.t==="wh"&&String(x.o.id)===id);});
      trashSave();ledSave(LED.wh);
    }
    renderTrash();
  });

  /* ---------- repair: fabric customers that got mixed into the warehouse folders ---------- */
  function isFabLike(o){return !!o&&(typeof o.id==="number"||"cust" in o||"items" in o||"inv" in o||"date" in o||"phone" in o);}
  function repairData(){
    var chg=false,fch=false,i;
    for(i=whf.length-1;i>=0;i--){
      var o=whf[i];
      if(isFabLike(o)){
        var idx=-1;fabs.forEach(function(f,k){if(String(f.id)===String(o.id))idx=k;});
        if(idx<0)fabs.push(o);else fabs[idx]=o;
        fch=true;whf.splice(i,1);chg=true;
      }
    }
    var ids={},made={};whf.forEach(function(f){ids[f.id]=1;});
    whs.forEach(function(r){
      if(!r.fid||ids[r.fid]||made[r.fid])return;
      var ts=parseInt(String(r.fid).slice(0,13),10),nm;
      if(r.fid==="0legacy")nm="ترحيلة سابقة";
      else if(ts>1e12&&ts<4e12)nm="ترحيلة "+new Date(ts).toLocaleDateString("en-GB")+" (مستعادة)";
      else nm="ترحيلة مستعادة";
      whf.push({id:r.fid,name:nm});made[r.fid]=1;chg=true;
    });
    if(fch)fabPersist();
    if(chg)ledSave(LED.whf);
  }
  function whMigrate(){
    if(!whs.some(function(r){return !r.fid;}))return;
    if(!whf.some(function(f){return f.id==="0legacy";})){whf.push({id:"0legacy",name:"ترحيلة سابقة"});ledSave(LED.whf);}
    whs.forEach(function(r){if(!r.fid)r.fid="0legacy";});ledSave(LED.wh);
  }
  function renderFolders(){
    var el=document.getElementById("whFolderList");
    if(!whf.length){el.innerHTML='<p style="color:var(--mute)">لا توجد مجلدات بعد. اضغط «+ مجلد جديد».</p>';return;}
    el.innerHTML=whf.slice().sort(function(a,b){return String(a.id)<String(b.id)?1:-1;}).map(function(f){
      var n=whs.filter(function(r){return r.fid===f.id;}).length;
      return '<div class="ledfold" data-id="'+esc(f.id)+'"><button type="button" class="fopen">📁 '+esc(f.name)+' <small>('+n+')</small></button><button type="button" class="fren" aria-label="تعديل الاسم">✎</button><button type="button" class="fdel ledx" aria-label="حذف المجلد">✕</button></div>';
    }).join("");
  }
  function whShowFolders(){
    whView="folders";curF=null;
    document.getElementById("whFolderView").hidden=false;document.getElementById("whRowsView").hidden=true;document.getElementById("whTrashView").hidden=true;
    document.getElementById("whPrint").hidden=true;document.getElementById("whTitle").textContent="ترحيل مستودع";
    renderFolders();window.scrollTo(0,0);
  }
  function whShowRows(id){
    var f=null;whf.forEach(function(x){if(x.id===id)f=x;});if(!f)return;
    whView="rows";curF=id;
    document.getElementById("whFolderView").hidden=true;document.getElementById("whRowsView").hidden=false;document.getElementById("whTrashView").hidden=true;
    document.getElementById("whPrint").hidden=false;document.getElementById("whTitle").textContent="📁 "+f.name;
    renderLed(LED.wh);window.scrollTo(0,0);
  }
  function whOpen(){
    document.getElementById("fabForm").hidden=true;document.getElementById("fabQ").hidden=true;document.getElementById("fabList").hidden=true;
    document.getElementById("catBox").hidden=true;document.getElementById("sofaBox").hidden=true;document.getElementById("invBox").hidden=true;document.getElementById("whBox").hidden=false;
    whMigrate();whShowFolders();
  }
  document.getElementById("whNewFolder").addEventListener("click",function(){
    var nm=prompt("اسم المجلد (مثال: ترحيلة "+new Date().toLocaleDateString("en-GB")+")","ترحيلة "+new Date().toLocaleDateString("en-GB"));
    if(nm===null)return;nm=nm.trim();if(!nm)return;
    var f={id:ledNewId(),name:nm};whf.push(f);ledSave(LED.whf);whShowRows(f.id);
  });
  document.getElementById("whFolderList").addEventListener("click",function(e){
    var row=e.target.closest(".ledfold");if(!row)return;
    var id=row.getAttribute("data-id"),f=null;whf.forEach(function(x){if(x.id===id)f=x;});if(!f)return;
    if(e.target.closest(".fopen")){whShowRows(id);}
    else if(e.target.closest(".fren")){
      var nm=prompt("اسم المجلد",f.name);if(nm===null)return;nm=nm.trim();if(!nm)return;
      f.name=nm;ledSave(LED.whf);renderFolders();
    }else if(e.target.closest(".fdel")){
      twoStep("هل تريد حذف المجلد؟","سيُنقل المجلد وكل المواد داخله إلى المحذوفات ويمكن استرجاعه.",function(){
        trashAdd("whf",f);
        for(var i=whs.length-1;i>=0;i--)if(whs[i].fid===id){trashAdd("wh",whs[i]);whs.splice(i,1);}
        whf.splice(whf.indexOf(f),1);ledSave(LED.wh);ledSave(LED.whf);renderFolders();
      });
    }
  });
  repairData();
  whMigrate();
  ledBind(LED.cat);ledBind(LED.wh);
  document.getElementById("catOpen").addEventListener("click",function(){showLed(LED.cat);});
  document.getElementById("whOpen").addEventListener("click",whOpen);
  document.getElementById("catBack").addEventListener("click",hideLed);
  document.getElementById("whBack").addEventListener("click",function(){if(whView!=="folders")whShowFolders();else hideLed();});
  document.getElementById("whPrint").addEventListener("click",function(){
    var fo=null;whf.forEach(function(x){if(x.id===curF)fo=x;});
    var rows=whs.filter(function(r){return r.fid===curF&&(r.name||r.num||r.m);});
    if(!rows.length){alert("لا توجد مواد للطباعة");return;}
    var h='<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ترحيل مستودع</title><style>'
      +'body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#000}h1{font-size:20px;margin:0 0 4px}.d{font-size:13px;color:#444;margin-bottom:14px}'
      +'table{width:100%;border-collapse:collapse;font-size:15px}th,td{border:1px solid #333;padding:8px 10px;text-align:right}th{background:#eee}td.n,th.n{width:44px;text-align:center}td.m,th.m{width:130px;text-align:center}'
      +'tr{page-break-inside:avoid}</style></head><body><h1>ترحيل مستودع'+(fo?' — '+esc(fo.name):'')+'</h1><div class="d">'+new Date().toLocaleDateString("en-GB")+'</div>'
      +'<table><thead><tr><th class="n">#</th><th>اسم المادة</th><th class="m">رقم المادة</th><th class="m">عدد الأمتار</th></tr></thead><tbody>'
      +rows.map(function(r,i){return '<tr><td class="n">'+(i+1)+'</td><td>'+esc(r.name||"")+'</td><td class="m">'+esc(r.num||"")+'</td><td class="m">'+esc(r.m||"")+'</td></tr>';}).join("")
      +'</tbody></table></body></html>';
    var fr=document.createElement("iframe");
    fr.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(fr);
    var d=fr.contentWindow.document;d.open();d.write(h);d.close();
    setTimeout(function(){fr.contentWindow.focus();fr.contentWindow.print();setTimeout(function(){document.body.removeChild(fr);},1500);},300);
  });

  /* ---------- warehouse inventory (جرد مستودع): groups -> materials ---------- */
  function invNorm(t){return String(t==null?"":t).normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,"").replace(/[\u200B-\u200F\uFEFF]/g,"").replace(/\s+/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[٠-٩۰-۹]/g,function(d){var c=d.charCodeAt(0);return String(c>=0x06F0?c-0x06F0:c-0x0660);});}
  function skSearchNorm(t){return String(t==null?"":t).normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F\u061C\uFEFF]/g,"").replace(/[٠-٩۰-۹]/g,function(d){var c=d.charCodeAt(0);return String(c>=0x06F0?c-0x06F0:c-0x0660);}).replace(/[^\p{L}\p{N}]/gu,"");}
  function invFmt(n){return String(Math.round(n*100)/100);}
  function invGroupOf(id){var f=null;invg.forEach(function(x){if(x.id===id)f=x;});return f;}
  function invSum(arr){var t=0;arr.forEach(function(r){var v=parseFloat(String(r.m||"").replace(",","."));if(!isNaN(v))t+=v;});return t;}
  function renderInvGroups(){
    var el=document.getElementById("invGroupList");
    if(!invg.length){el.innerHTML='<p style="color:var(--mute)">لا توجد مجموعات بعد. اضغط «+ مجموعة جديدة».</p>';return;}
    el.innerHTML=invg.slice().sort(function(a,b){return String(a.name||"").localeCompare(String(b.name||""),"ar");}).map(function(g){
      var rows=invs.filter(function(r){return r.gid===g.id;});
      return '<div class="ledfold" data-id="'+esc(g.id)+'"><button type="button" class="fopen">📁 '+esc(g.name)+' <small>('+rows.length+' مادة — '+invFmt(invSum(rows))+' م)</small></button><button type="button" class="fren" aria-label="تعديل الاسم">✎</button><button type="button" class="fdel ledx" aria-label="حذف المجموعة">✕</button></div>';
    }).join("");
  }
  function invShowGroups(){
    invView="groups";curG=null;
    document.getElementById("invGroupView").hidden=false;document.getElementById("invRowsView").hidden=true;
    document.getElementById("invTitle").textContent="جرد مستودع";document.getElementById("invPrint").hidden=true;document.getElementById("invSend").hidden=true;
    invSearch();renderInvGroups();window.scrollTo(0,0);
  }
  function invUpdTotal(){
    var rows=invs.filter(function(r){return r.gid===curG;});
    document.getElementById("invTotal").textContent="عدد المواد: "+rows.length+" — مجموع الأمتار: "+invFmt(invSum(rows))+" م";
  }
  function invShowRows(id){
    var g=invGroupOf(id);if(!g)return;
    invView="rows";curG=id;
    document.getElementById("invGroupView").hidden=true;document.getElementById("invRowsView").hidden=false;
    document.getElementById("invTitle").textContent="📁 "+g.name;document.getElementById("invPrint").hidden=false;document.getElementById("invSend").hidden=false;
    renderLed(LED.inv);invUpdTotal();window.scrollTo(0,0);
  }
  function invOpen(){
    document.getElementById("fabForm").hidden=true;document.getElementById("fabQ").hidden=true;document.getElementById("fabList").hidden=true;
    document.getElementById("catBox").hidden=true;document.getElementById("sofaBox").hidden=true;document.getElementById("whBox").hidden=true;document.getElementById("invBox").hidden=false;
    document.getElementById("invQ").value="";invShowGroups();
  }
  function invSearch(){
    var q=skSearchNorm(document.getElementById("invQ").value),res=document.getElementById("invResults"),gl=document.getElementById("invGroupList");
    if(!q){res.hidden=true;res.innerHTML="";gl.hidden=false;return;}
    var hits=invs.filter(function(r){return skSearchNorm(r.name).indexOf(q)>-1&&invGroupOf(r.gid);});
    gl.hidden=true;res.hidden=false;
    if(!hits.length){res.innerHTML='<p style="color:var(--mute)">لا توجد مادة بهذا الاسم.</p>';return;}
    res.innerHTML='<p style="margin:0 0 8px;font-weight:700">'+hits.length+' نتيجة — مجموع الأمتار: '+invFmt(invSum(hits))+' م</p>'+hits.map(function(r){
      var g=invGroupOf(r.gid);
      return '<div class="ledfold"><button type="button" class="fopen" data-g="'+esc(r.gid)+'">'+esc(r.name||"")+' — '+esc(r.m||"0")+' م <small>(📁 '+esc(g.name)+')</small></button></div>';
    }).join("");
  }
  document.getElementById("invNewGroup").addEventListener("click",function(){
    var nm=prompt("اسم المجموعة (مثال: أقمشة ستائر، مخمل، قطن)","");
    if(nm===null)return;nm=nm.trim();if(!nm)return;
    var g={id:ledNewId(),name:nm};invg.push(g);ledSave(LED.invg);document.getElementById("invQ").value="";invShowRows(g.id);
  });
  document.getElementById("invSearchBtn").addEventListener("click",invSearch);
  document.getElementById("invQ").addEventListener("input",invSearch);
  document.getElementById("invQ").addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();invSearch();this.blur();}});
  document.getElementById("invResults").addEventListener("click",function(e){
    var b=e.target.closest(".fopen");if(!b)return;
    document.getElementById("invQ").value="";invShowRows(b.getAttribute("data-g"));
  });
  document.getElementById("invGroupList").addEventListener("click",function(e){
    var row=e.target.closest(".ledfold");if(!row)return;
    var id=row.getAttribute("data-id"),g=invGroupOf(id);if(!g)return;
    if(e.target.closest(".fopen")){invShowRows(id);}
    else if(e.target.closest(".fren")){
      var nm=prompt("اسم المجموعة",g.name);if(nm===null)return;nm=nm.trim();if(!nm)return;
      g.name=nm;ledSave(LED.invg);renderInvGroups();
    }else if(e.target.closest(".fdel")){
      twoStep("هل تريد حذف المجموعة؟","سيتم حذف المجموعة وكل المواد داخلها نهائياً ولا يمكن التراجع.",function(){
        for(var i=invs.length-1;i>=0;i--)if(invs[i].gid===id)invs.splice(i,1);
        invg.splice(invg.indexOf(g),1);ledSave(LED.inv);ledSave(LED.invg);renderInvGroups();
      });
    }
  });
  ledBind(LED.inv);
  document.getElementById("invRows").addEventListener("input",invUpdTotal);
  document.getElementById("invRows").addEventListener("click",function(){setTimeout(invUpdTotal,0);});
  function invSlip(){
    var g=invGroupOf(curG);
    var rows=invs.filter(function(r){return r.gid===curG&&(r.name||r.m);});
    if(!g||!rows.length){alert("لا توجد مواد للطباعة");return null;}
    return {title:"جرد مستودع",kind:g.name,noName:true,name:"",phone:"",addr:"",date:new Date().toLocaleDateString("en-GB"),
      items:rows.map(function(r){return {t:r.name||"مادة",v:r.m?invFmt(parseFloat(String(r.m).replace(",","."))||0)+" م":""};}),
      tot:[["عدد المواد",String(rows.length)],["مجموع الأمتار",invFmt(invSum(rows))+" م","rb"]],note:null};
  }
  document.getElementById("invPrint").addEventListener("click",function(){var o=invSlip();if(o)printReceipt(o);});
  document.getElementById("invSend").addEventListener("click",function(){var o=invSlip();if(o)sendToLaptop(o);});
  document.getElementById("invOpen").addEventListener("click",invOpen);
  document.getElementById("invBack").addEventListener("click",function(){if(invView!=="groups")invShowGroups();else hideLed();});
  document.getElementById("fabHome").addEventListener("click",khushfaGoHome);

  /* ---------- sofa fabric try-on (real photo + smart selection) ---------- */
  (function(){
    function $(i){return document.getElementById(i);}
    var cv=$("sofaCv"),ctx=cv.getContext("2d");
    var bc=document.createElement("canvas"),bctx=bc.getContext("2d");
    var W=0,H=0,base=null,lum=null,mask=null,soft=null,meanL=128,outD=null;
    var fimg=null,scale=140,rot=0,tool="wand",view="sel",undo=[],curId=null,painting=false,last=null;
    var fillD=null;
    /* ----- files ----- */
    function readImg(file,max,cb){
      if(!file)return;
      var fr=new FileReader();
      fr.onload=function(){var im=new Image();im.onload=function(){cb(im);};im.onerror=function(){alert("تعذّر فتح الصورة");};im.src=fr.result;};
      fr.readAsDataURL(file);
    }
    function pick(id){var f=$(id);f.value="";f.click();}
    /* ----- base photo ----- */
    function setBase(im,keepMask){
      var m=1000,k=Math.min(1,m/Math.max(im.naturalWidth||im.width,im.naturalHeight||im.height));
      W=Math.max(1,Math.round((im.naturalWidth||im.width)*k));H=Math.max(1,Math.round((im.naturalHeight||im.height)*k));
      bc.width=W;bc.height=H;bctx.drawImage(im,0,0,W,H);
      base=bctx.getImageData(0,0,W,H);
      lum=new Uint8Array(W*H);
      for(var i=0,j=0;i<W*H;i++,j+=4)lum[i]=(base.data[j]*299+base.data[j+1]*587+base.data[j+2]*114)/1000;
      mask=new Uint8Array(W*H);soft=new Uint8Array(W*H);undo=[];sm=null;
      outD=ctx.createImageData(W,H);cv.width=W;cv.height=H;fillD=null;
      cv.hidden=false;$("sofaEmpty").hidden=true;$("sofaTools").hidden=false;
      view="sel";curId=null;updView();render();
    }
    /* ----- mask maths ----- */
    function blur(src,r){
      var tmp=new Uint8Array(W*H),out=new Uint8Array(W*H),x,y,s,n=2*r+1;
      for(y=0;y<H;y++){s=0;var o=y*W;
        for(x=-r;x<=r;x++)s+=src[o+Math.min(W-1,Math.max(0,x))];
        for(x=0;x<W;x++){tmp[o+x]=s/n;s+=src[o+Math.min(W-1,x+r+1)]-src[o+Math.max(0,x-r)];}}
      for(x=0;x<W;x++){s=0;
        for(y=-r;y<=r;y++)s+=tmp[Math.min(H-1,Math.max(0,y))*W+x];
        for(y=0;y<H;y++){out[y*W+x]=s/n;s+=tmp[Math.min(H-1,y+r+1)*W+x]-tmp[Math.max(0,y-r)*W+x];}}
      return out;
    }
    function recalc(){
      soft=blur(mask,2);
      var s=0,c=0;for(var i=0;i<W*H;i++)if(mask[i]){s+=lum[i];c++;}
      meanL=c?Math.max(30,s/c):128;
    }
    function snap(){undo.push(mask.slice());if(undo.length>10)undo.shift();}
    var sm=null;
    function smooth(){
      var d=base.data,o=new Uint8ClampedArray(d.length),x,y,c,dx,dy;
      for(y=0;y<H;y++)for(x=0;x<W;x++){
        var sr=0,sg=0,sb=0,n=0;
        for(dy=-1;dy<=1;dy++)for(dx=-1;dx<=1;dx++){var xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=W||yy>=H)continue;var q=(yy*W+xx)*4;sr+=d[q];sg+=d[q+1];sb+=d[q+2];n++;}
        var p=(y*W+x)*4;o[p]=sr/n;o[p+1]=sg/n;o[p+2]=sb/n;o[p+3]=255;
      }
      sm=o;
    }
    function wand(px,py,T){
      if(!sm)smooth();
      var d=sm,x0=Math.max(0,px-3),x1=Math.min(W-1,px+3),y0=Math.max(0,py-3),y1=Math.min(H-1,py+3),sr=0,sg=0,sb=0,n=0,x,y;
      for(y=y0;y<=y1;y++)for(x=x0;x<=x1;x++){var q=(y*W+x)*4;sr+=d[q];sg+=d[q+1];sb+=d[q+2];n++;}
      sr/=n;sg/=n;sb/=n;
      var sY=.299*sr+.587*sg+.114*sb,sCb=sb-sY,sCr=sr-sY,T2=T*T,E=Math.max(8,T*.45),E2=E*E,cnt=0;
      var seen=new Uint8Array(W*H),st=new Int32Array(W*H),sp=0;
      st[sp++]=py*W+px;seen[py*W+px]=1;
      function step(p,pn){
        if(seen[pn])return;seen[pn]=1;
        var q=p*4,r=d[q],g=d[q+1],b=d[q+2],qn=pn*4,r2=d[qn],g2=d[qn+1],b2=d[qn+2];
        var Y=.299*r2+.587*g2+.114*b2,dY=Y-sY,dB=(b2-Y)-sCb,dR=(r2-Y)-sCr;
        if(.45*dY*dY+dB*dB+dR*dR>T2)return;
        var er=r2-r,eg=g2-g,eb=b2-b;
        if((er*er+eg*eg+eb*eb)/3>E2)return;
        st[sp++]=pn;
      }
      while(sp){
        var p=st[--sp];mask[p]=255;cnt++;
        var cx=p%W,cy=(p-cx)/W;
        if(cx>0)step(p,p-1);if(cx<W-1)step(p,p+1);if(cy>0)step(p,p-W);if(cy<H-1)step(p,p+W);
      }
      return cnt;
    }
    function dab(cx,cy,r,v){
      var x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(W-1,Math.ceil(cx+r)),y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(H-1,Math.ceil(cy+r)),r2=r*r;
      for(var y=y0;y<=y1;y++)for(var x=x0;x<=x1;x++){var dx=x-cx,dy=y-cy;if(dx*dx+dy*dy<=r2)mask[y*W+x]=v;}
    }
    function stroke(a,b){
      var r=+$("sofaBr").value*W/900,v=tool==="erase"?0:255,dx=b.x-a.x,dy=b.y-a.y,len=Math.sqrt(dx*dx+dy*dy),n=Math.max(1,Math.ceil(len/Math.max(1,r/2)));
      for(var i=0;i<=n;i++)dab(a.x+dx*i/n,a.y+dy*i/n,r,v);
    }
    /* ----- fabric ----- */
    function buildFill(){
      if(!fimg||!W)return;
      var S=Math.max(24,Math.round(scale/900*W)),t=document.createElement("canvas");t.width=t.height=S*2;
      var tc=t.getContext("2d");
      [[0,0,1,1],[S,0,-1,1],[0,S,1,-1],[S,S,-1,-1]].forEach(function(a){
        tc.save();tc.translate(a[2]<0?a[0]+S:a[0],a[3]<0?a[1]+S:a[1]);tc.scale(a[2],a[3]);
        var iw=fimg.width,ih=fimg.height,s=Math.min(iw,ih);
        tc.drawImage(fimg,(iw-s)/2,(ih-s)/2,s,s,0,0,S,S);tc.restore();
      });
      var f=document.createElement("canvas");f.width=W;f.height=H;var fc=f.getContext("2d");
      fc.save();fc.translate(W/2,H/2);fc.rotate(rot*Math.PI/180);fc.translate(-W/2,-H/2);
      fc.fillStyle=fc.createPattern(t,"repeat");fc.fillRect(-W,-H,W*3,H*3);fc.restore();
      fillD=fc.getImageData(0,0,W,H);
    }
    /* ----- render ----- */
    function render(){
      if(!base)return;
      var bd=base.data,od=outD.data,N=W*H,i,q;
      if(view==="res"&&fimg){
        if(!fillD)buildFill();
        var fd=fillD.data,inv=1/meanL;
        for(i=0;i<N;i++){
          q=i*4;var a=soft[i];
          if(!a){od[q]=bd[q];od[q+1]=bd[q+1];od[q+2]=bd[q+2];od[q+3]=255;continue;}
          var f=lum[i]*inv;if(f<.22)f=.22;else if(f>1.75)f=1.75;
          var al=a/255,r=fd[q]*f,g=fd[q+1]*f,b=fd[q+2]*f;
          if(r>255)r=255;if(g>255)g=255;if(b>255)b=255;
          od[q]=bd[q]+(r-bd[q])*al;od[q+1]=bd[q+1]+(g-bd[q+1])*al;od[q+2]=bd[q+2]+(b-bd[q+2])*al;od[q+3]=255;
        }
      }else{
        for(i=0;i<N;i++){
          q=i*4;
          if(mask[i]){od[q]=bd[q]*.55+255*.45;od[q+1]=bd[q+1]*.55+40*.45;od[q+2]=bd[q+2]*.55+60*.45;}
          else{od[q]=bd[q];od[q+1]=bd[q+1];od[q+2]=bd[q+2];}
          od[q+3]=255;
        }
      }
      ctx.putImageData(outD,0,0);
    }
    var raf=0;function later(){if(raf)return;raf=requestAnimationFrame(function(){raf=0;render();});}
    function updView(){
      $("sofaView").textContent=view==="res"?"👁️ عرض التحديد":"👁️ عرض النتيجة";
      ["Wand","Add","Erase"].forEach(function(n){var b=$("sofaTool"+n);b.style.outline=(view==="sel"&&tool===n.toLowerCase())?"3px solid var(--accent)":"";});
    }
    function setTool(t){tool=t;view="sel";updView();render();cv.style.touchAction=t==="wand"?"manipulation":"none";}
    /* ----- pointer ----- */
    function pos(e){var r=cv.getBoundingClientRect();return {x:Math.max(0,Math.min(W-1,(e.clientX-r.left)*W/r.width)),y:Math.max(0,Math.min(H-1,(e.clientY-r.top)*H/r.height))};}
    cv.addEventListener("pointerdown",function(e){
      if(!base||view!=="sel")return;
      var p=pos(e);
      if(tool==="wand"){snap();
        var saved=mask.slice(),T=+$("sofaTol").value,ok=false;
        for(var k=0;k<8;k++){
          var c=wand(Math.floor(p.x),Math.floor(p.y),T);
          if(c<=W*H*.45){ok=true;break;}
          mask.set(saved);T*=.8;
        }
        if(!ok){undo.pop();alert("التحديد كبير جداً. جرّب تقليل الحساسية أو استخدم الفرشاة.");}
        recalc();render();return;}
      snap();painting=true;last=p;try{cv.setPointerCapture(e.pointerId);}catch(x){}
      stroke(p,p);render();e.preventDefault();
    });
    cv.addEventListener("pointermove",function(e){if(!painting)return;var p=pos(e);stroke(last,p);last=p;later();e.preventDefault();});
    function up(){if(!painting)return;painting=false;recalc();render();}
    cv.addEventListener("pointerup",up);cv.addEventListener("pointercancel",up);
    /* ----- scenes in IndexedDB (stay on this phone) ----- */
    function db(cb){
      try{var rq=indexedDB.open((window.KHUSHFA_DB_PREFIX || "") + "khushfa-sofa",1);
        rq.onupgradeneeded=function(){rq.result.createObjectStore("scenes",{keyPath:"id"});};
        rq.onsuccess=function(){cb(rq.result);};rq.onerror=function(){cb(null);};
      }catch(e){cb(null);}
    }
    function scenes(){
      db(function(d){
        var box=$("sofaScenes");if(!d){box.innerHTML="";return;}
        var rq=d.transaction("scenes").objectStore("scenes").getAll();
        rq.onsuccess=function(){
          var h="";
          (rq.result||[]).sort(function(a,b){return a.id<b.id?-1:1;}).forEach(function(s){
            h+='<div style="position:relative;flex:0 0 auto" data-id="'+esc(s.id)+'"><button type="button" class="sc-open" style="padding:0;width:96px;height:72px;border-radius:12px;overflow:hidden;border:2px solid '+(s.id===curId?'var(--accent)':'var(--line)')+'"><img alt="" src="'+s.thumb+'" style="width:100%;height:100%;object-fit:cover;display:block"></button><button type="button" class="sc-del" aria-label="حذف" style="position:absolute;top:2px;left:2px;width:24px;height:24px;min-height:0;padding:0;border-radius:50%;border:1px solid var(--danger);background:var(--card);color:var(--danger);font-size:12px">✕</button></div>';
          });
          box.innerHTML=h;
        };
      });
    }
    $("sofaScenes").addEventListener("click",function(e){
      var w=e.target.closest("[data-id]");if(!w)return;var id=w.getAttribute("data-id");
      if(e.target.closest(".sc-del")){
        twoStep("هل تريد حذف هذه الكنبة؟","سيتم حذف صورة الكنبة المحفوظة من التطبيق.",function(){
          db(function(d){if(!d)return;var t=d.transaction("scenes","readwrite");t.objectStore("scenes").delete(id);t.oncomplete=function(){if(curId===id)curId=null;scenes();};});
        });
      }else if(e.target.closest(".sc-open")){
        db(function(d){
          if(!d)return;var rq=d.transaction("scenes").objectStore("scenes").get(id);
          rq.onsuccess=function(){
            var s=rq.result;if(!s)return;var im=new Image();
            im.onload=function(){
              setBase(im);
              if(s.mask&&s.mask.length===W*H){mask.set(s.mask);recalc();}
              curId=id;view=fimg?"res":"sel";updView();render();scenes();
            };
            im.src=s.img;
          };
        });
      }
    });
    $("sofaSaveScene").addEventListener("click",function(){
      if(!base){return;}
      var count=0;for(var i=0;i<W*H;i++)if(mask[i])count++;
      if(count<200){alert("حدّد الكنبة أولاً بالضغط عليها.");return;}
      var th=document.createElement("canvas");th.width=192;th.height=Math.max(1,Math.round(192*H/W));th.getContext("2d").drawImage(bc,0,0,th.width,th.height);
      var rec={id:curId||String(Date.now()),img:bc.toDataURL("image/jpeg",.9),mask:mask.slice(),thumb:th.toDataURL("image/jpeg",.7)};
      db(function(d){
        if(!d){alert("تعذّر الحفظ على هذا الجهاز");return;}
        var t=d.transaction("scenes","readwrite");t.objectStore("scenes").put(rec);
        t.oncomplete=function(){curId=rec.id;scenes();alert("تم حفظ الكنبة في التطبيق، وستجدها في الأعلى.");};
        t.onerror=function(){alert("تعذّر الحفظ");};
      });
    });
    /* ----- wiring ----- */
    $("sofaOpen").addEventListener("click",function(){
      $("fabForm").hidden=true;$("fabQ").hidden=true;$("fabList").hidden=true;$("catBox").hidden=true;$("whBox").hidden=true;$("invBox").hidden=true;$("sofaBox").hidden=false;
      scenes();window.scrollTo(0,0);
    });
    $("sofaBack").addEventListener("click",hideLed);
    $("sofaPickCam").addEventListener("click",function(){pick("sofaBaseC");});
    $("sofaPickGal").addEventListener("click",function(){pick("sofaBaseG");});
    function onBase(){readImg(this.files&&this.files[0],1000,function(im){setBase(im);});}
    $("sofaBaseC").addEventListener("change",onBase);$("sofaBaseG").addEventListener("change",onBase);
    $("sofaFabCam").addEventListener("click",function(){pick("sofaFabC");});
    $("sofaFabGal").addEventListener("click",function(){pick("sofaFabG");});
    function onFab(){readImg(this.files&&this.files[0],700,function(im){
      var m=700,k=Math.min(1,m/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement("canvas");
      c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
      c.getContext("2d").drawImage(im,0,0,c.width,c.height);fimg=c;fillD=null;
      var any=false;for(var i=0;i<W*H;i++)if(mask[i]){any=true;break;}
      view=any?"res":"sel";updView();render();
      if(!any)alert("اضغط على الكنبة أولاً ليحدّدها التطبيق، ثم اضغط «عرض النتيجة».");
    });}
    $("sofaFabC").addEventListener("change",onFab);$("sofaFabG").addEventListener("change",onFab);
    $("sofaToolWand").addEventListener("click",function(){setTool("wand");});
    $("sofaToolAdd").addEventListener("click",function(){setTool("add");});
    $("sofaToolErase").addEventListener("click",function(){setTool("erase");});
    $("sofaUndo").addEventListener("click",function(){if(!undo.length)return;mask=undo.pop();recalc();render();});
    $("sofaClear").addEventListener("click",function(){if(!base)return;snap();mask=new Uint8Array(W*H);recalc();view="sel";updView();render();});
    $("sofaView").addEventListener("click",function(){
      if(!base)return;
      if(view==="sel"){if(!fimg){alert("اختر صورة القماش أولاً.");return;}view="res";}else view="sel";
      updView();render();
    });
    $("sofaScale").addEventListener("input",function(){scale=+this.value;fillD=null;if(view==="res")later();});
    $("sofaRot").addEventListener("click",function(){rot=(rot+90)%360;fillD=null;if(fimg){view="res";updView();}render();});
    $("sofaSave").addEventListener("click",function(){
      if(!base){return;}
      if(!fimg){alert("اختر صورة القماش أولاً.");return;}
      view="res";updView();render();
      cv.toBlob(function(b){
        if(!b){alert("تعذّر حفظ الصورة");return;}
        var file=null;try{file=new File([b],"khushfa-sofa.jpg",{type:"image/jpeg"});}catch(e){}
        if(file&&navigator.canShare&&navigator.canShare({files:[file]})){navigator.share({files:[file]}).catch(function(){});return;}
        var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="khushfa-sofa.jpg";document.body.appendChild(a);a.click();
        setTimeout(function(){URL.revokeObjectURL(a.href);document.body.removeChild(a);},1500);
      },"image/jpeg",.92);
    });
    updView();
  })();

  var fItemsCur=[];
  function blankItem(){return {name:"",num:"",meters:"",price:""};}
  function itemsOf(f){if(f.items&&f.items.length)return f.items;if(f.name||f.num||f.meters||f.price)return [{name:f.name||"",num:f.num||"",meters:f.meters||"",price:f.price||""}];return [];}
  function fnet(f){return fnum(f.inv)-fnum(f.disc);}
  function updNet(){var n=fnum(document.getElementById("fInv").value)-fnum(document.getElementById("fDisc").value);document.getElementById("fNet").innerHTML="صافي الفاتورة: <b>"+fmoney(n)+"</b>";}
  function itemVal(x){return Math.round(fnum(x.meters)*fnum(x.price)*100)/100;}
  function renderItems(){
    var h="";
    fItemsCur.forEach(function(x,i){
      h+='<div class="fitem"><div class="fitem-h"><span>مادة '+(i+1)+'</span>'+(fItemsCur.length>1?'<button type="button" class="del" data-idel="'+i+'">حذف المادة</button>':'')+'</div>'+
        '<div class="fgrid"><div><label>اسم المادة</label><input data-ik="name" data-i="'+i+'" value="'+esc(x.name)+'"></div>'+
        '<div><label>رقم المادة</label><input data-ik="num" data-i="'+i+'" value="'+esc(x.num)+'"></div>'+
        '<div><label>عدد الأمتار</label><input data-ik="meters" data-i="'+i+'" type="number" inputmode="decimal" value="'+esc(x.meters)+'"></div>'+
        '<div><label>سعر المتر</label><input data-ik="price" data-i="'+i+'" type="number" inputmode="decimal" value="'+esc(x.price)+'"></div></div>'+
        '<div class="fitem-v">قيمة المادة: <b data-iv="'+i+'">'+fmoney(itemVal(x))+'</b></div></div>';
    });
    document.getElementById("fItems").innerHTML=h;
  }
  function autoInv(){var s=0;fItemsCur.forEach(function(x){s+=itemVal(x);});if(s>0)document.getElementById("fInv").value=Math.round(s*100)/100;updNet();}
  document.getElementById("fInv").addEventListener("input",updNet);
  document.getElementById("fDisc").addEventListener("input",updNet);
  document.getElementById("fItems").addEventListener("input",function(e){
    var el=e.target,k=el.getAttribute("data-ik");if(!k)return;
    var i=+el.getAttribute("data-i");fItemsCur[i][k]=el.value;
    var v=document.querySelector('[data-iv="'+i+'"]');if(v)v.textContent=fmoney(itemVal(fItemsCur[i]));
    autoInv();
  });
  document.getElementById("fItems").addEventListener("click",function(e){
    var b=e.target.closest("button");if(!b)return;var i=b.getAttribute("data-idel");
    if(i!==null&&fItemsCur.length>1){fItemsCur.splice(+i,1);renderItems();autoInv();}
  });
  document.getElementById("fAddItem").addEventListener("click",function(){fItemsCur.push(blankItem());renderItems();var ins=document.querySelectorAll("#fItems .fitem");var last=ins[ins.length-1];if(last){var inp=last.querySelector("input");if(inp)inp.focus();}});
  /* ---------- delivery reminders (day before) ---------- */
  function addDays(n){var d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2);}
  function reminders(){
    var t0=addDays(0),t1=addDays(1),out=[];
    Object.keys(store.jobs).forEach(function(id){var j=store.jobs[id],kk=j.kind||"curtain";if(kk!=="curtain"&&kk!=="roller")return;var d=j.head.install;if(d===t0||d===t1)out.push({when:d===t0?"اليوم":"غداً",what:kk==="roller"?"ستائر رول":"ستائر",who:j.head.name||"زبون بدون اسم"});});
    fabs.forEach(function(f){if(f.del===t0||f.del===t1)out.push({when:f.del===t0?"اليوم":"غداً",what:"أقمشة",who:f.cust||f.name||"زبون بدون اسم"});});
    return out;
  }
  function renderRemind(){
    var box=document.getElementById("remind"),r=reminders(),h="";if(!box)return;
    if(r.length){
      h='<div class="fday" style="background:rgba(212,160,23,.22)">🔔 تنبيه التسليم'+r.map(function(x){return '<small>'+x.when+' — '+x.what+' — '+esc(x.who)+'</small>';}).join("")+'</div>';
    }
    if("Notification" in window&&Notification.permission==="default")h+='<button type="button" id="notifOn" style="margin:6px 0">تفعيل إشعارات الجوال</button>';
    box.innerHTML=h;
    if(r.length&&"Notification" in window&&Notification.permission==="granted"){
      var k="khushfa-notified",td=addDays(0);
      try{if(localStorage.getItem(k)!==td){localStorage.setItem(k,td);var msg=r.map(function(x){return x.when+": "+x.who+" ("+x.what+")";}).join("\n");
        if(navigator.serviceWorker&&navigator.serviceWorker.ready)navigator.serviceWorker.ready.then(function(reg){reg.showNotification("تنبيه تسليم - خشفة",{body:msg,icon:"icon-192.png"});});}}catch(e){}
    }
  }
  document.getElementById("remind").addEventListener("click",function(e){if(e.target.id==="notifOn")Notification.requestPermission().then(renderRemind);});

  /* ---------- backup / restore ---------- */
  var BKKEY="khushfa-lastbackup";
  function bkInfo(){
    var el=document.getElementById("bkInfo"),t=null;
    if(!el)return;
    try{t=localStorage.getItem(BKKEY);}catch(e){}
    el.textContent=t?"آخر نسخة احتياطية: "+t:"لم تُحفظ نسخة احتياطية بعد";
  }
  function allPhotos(){
    return db().then(function(d){return new Promise(function(res,rej){
      var out={},t=d.transaction("photos","readonly"),c=t.objectStore("photos").openCursor();
      c.onsuccess=function(){var cur=c.result;if(cur){out[cur.key]=cur.value;cur.continue();}};
      t.oncomplete=function(){res(out);};
      t.onerror=function(){rej(t.error);};
    });});
  }
  function downloadBlob(blob,name){
    var a=document.createElement("a");
    a.href=URL.createObjectURL(blob);a.download=name;
    document.body.appendChild(a);a.click();
    setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},4000);
  }
  function doBackup(){
    var stage="حفظ بيانات المتجر";
    persist();fabPersist();
    stage="قراءة الصور";
    allPhotos().catch(function(err){
      console.warn("Khushfa backup: photo store unavailable; exporting app data without photos.",err);
      return null;
    }).then(function(ph){
      stage="تجهيز بيانات النسخة";
      var photosIncluded=!!ph;
      var data={app:"khushfa-measure",version:1,date:new Date().toISOString(),store:store,fabs:fabs,cats:cats,whs:whs,whf:whf,inv:invs,invg:invg,stk:skMat,stkg:skGrp,mov:skMov,sal:skSal,pur:skPur,photos:ph||{}};
      var json=JSON.stringify(data);
      stage="إنشاء ملف النسخة";
      var blob=new Blob([json],{type:"application/json"});
      var name="khushfa-backup-"+ftoday()+".json";
      stage="تجهيز تنزيل الملف";
      function warnIfNeeded(){
        if(!photosIncluded)alert("تم إنشاء نسخة احتياطية لبيانات المتجر، لكن تعذّر تضمين الصور. احتفظ بالملف، ويمكن إعادة محاولة نسخ الصور لاحقاً.");
      }
      var file=null;
      try{file=new File([blob],name,{type:"application/json"});}catch(e){}
      if(file&&navigator.canShare&&navigator.canShare({files:[file]})){
        stage="فتح مشاركة الملف";
        navigator.share({files:[file],title:name}).then(function(){
          try{localStorage.setItem(BKKEY,ftoday());}catch(e){}
          bkInfo();warnIfNeeded();
        }).catch(function(err){
          if(err&&err.name==="AbortError")return;
          try{downloadBlob(blob,name);localStorage.setItem(BKKEY,ftoday());bkInfo();warnIfNeeded();}
          catch(downloadErr){console.error("Khushfa backup download failed:",downloadErr);alert("تعذّر تنزيل ملف النسخة الاحتياطية: "+(downloadErr&&downloadErr.message?downloadErr.message:String(downloadErr)));}
        });
      }else{
        downloadBlob(blob,name);
        try{localStorage.setItem(BKKEY,ftoday());}catch(e){}
        bkInfo();warnIfNeeded();
      }
    }).catch(function(err){
      console.error("Khushfa backup failed at "+stage+":",err);
      var detail=err&&err.message?err.message:String(err||"خطأ غير معروف");
      alert("تعذّر إكمال النسخة الاحتياطية أثناء: "+stage+". السبب: "+detail);
    });
  }
  function restorePhotosSafe(photos){
    return db().then(function(d){return new Promise(function(resolve,reject){
      var t=d.transaction("photos","readwrite"),os=t.objectStore("photos"),ids=Object.keys(photos),i=0;
      var result={added:0,skipped:0};
      function next(){
        if(i>=ids.length)return;
        var id=ids[i++],q=os.get(id);
        q.onsuccess=function(){
          if(q.result===undefined){os.put(photos[id],id);result.added++;}
          else result.skipped++;
          next();
        };
        q.onerror=function(){try{t.abort();}catch(e){}};
      }
      t.oncomplete=function(){resolve(result);};
      t.onerror=function(){reject(t.error||new Error("photo-restore-failed"));};
      t.onabort=function(){reject(t.error||new Error("photo-restore-aborted"));};
      next();
    });});
  }
  function doRestore(file){
    var r=new FileReader();
    r.onerror=function(){alert("تعذّرت قراءة الملف");};
    r.onload=function(){
      var data;
      try{data=JSON.parse(r.result);}catch(e){data=null;}
      if(!data||data.app!=="khushfa-measure"||!data.store||!data.store.jobs||typeof data.store.jobs!=="object"||Array.isArray(data.store.jobs)||
         (data.fabs!==undefined&&!Array.isArray(data.fabs))||
         (data.photos!==undefined&&(!data.photos||typeof data.photos!=="object"||Array.isArray(data.photos)))||
         ["cats","whs","whf","inv","invg","stk","stkg","mov","sal","pur"].some(function(k){return data[k]!==undefined&&!Array.isArray(data[k]);})){
        alert("ملف النسخة الاحتياطية غير صالح أو غير مكتمل.");return;
      }
      if(!confirm("سيتم دمج النسخة بطريقة آمنة: ستُضاف السجلات غير الموجودة فقط، وستُحفظ كل السجلات والصور الموجودة دون استبدال. متابعة؟"))return;
      function saveRestoreValue(key,value){
        var raw=JSON.stringify(value);
        localStorage.setItem(key,raw);
        if(localStorage.getItem(key)!==raw)throw new Error("تعذّر التحقق من حفظ البيانات: "+key);
      }
      var report={jobsAdded:0,jobsSkipped:0,fabsAdded:0,fabsSkipped:0,itemsAdded:0,itemsSkipped:0,photosAdded:0,photosSkipped:0};
      var photoData=data.photos||{};
      (Object.keys(photoData).length?restorePhotosSafe(photoData):Promise.resolve({added:0,skipped:0})).then(function(photoResult){
        report.photosAdded=photoResult.added;report.photosSkipped=photoResult.skipped;
        Object.keys(data.store.jobs).forEach(function(id){
          var b=data.store.jobs[id];
          if(!b||typeof b!=="object")return;
          if(Object.prototype.hasOwnProperty.call(store.jobs,id))report.jobsSkipped++;
          else{store.jobs[id]=normalize(b);report.jobsAdded++;}
        });
        var haveFabs={};fabs.forEach(function(f){if(f&&f.id!==undefined&&f.id!==null)haveFabs[String(f.id)]=1;});
        (data.fabs||[]).forEach(function(f){
          if(!f||typeof f!=="object"||f.id===undefined||f.id===null)return;
          var id=String(f.id);
          if(haveFabs[id])report.fabsSkipped++;
          else{fabs.push(f);haveFabs[id]=1;report.fabsAdded++;}
        });
        [["cat",data.cats],["wh",data.whs],["whf",data.whf],["inv",data.inv],["invg",data.invg],["stk",data.stk],["stkg",data.stkg],["mov",data.mov],["sal",data.sal],["pur",data.pur]].forEach(function(p){
          var c=LED[p[0]],have={};
          c.arr.forEach(function(x){if(x&&x.id!==undefined&&x.id!==null)have[String(x.id)]=1;});
          (p[1]||[]).forEach(function(x){
            if(!x||typeof x!=="object"||x.id===undefined||x.id===null)return;
            var id=String(x.id);
            if(have[id])report.itemsSkipped++;
            else{c.arr.push(x);have[id]=1;report.itemsAdded++;}
          });
          saveRestoreValue(c.key,c.arr);
        });
        saveRestoreValue(KEY2,store);
        saveRestoreValue(FKEY,fabs);
        if(window.__ks)window.__ks();
        alert("اكتمل الدمج الآمن بعد التحقق من حفظ البيانات.\nأُضيف: "+(report.jobsAdded+report.fabsAdded+report.itemsAdded+report.photosAdded)+" سجل/صورة.\nتُرك دون تغيير لتطابق المعرّف: "+(report.jobsSkipped+report.fabsSkipped+report.itemsSkipped+report.photosSkipped)+".\nلم يتم استبدال أي سجل أو صورة موجودة.");
        location.reload();
      }).catch(function(e){
        alert("تعذّر إكمال الاسترجاع والتحقق من الحفظ. لم يتم حذف البيانات الموجودة، لكن قد تكون بعض الإضافات قد حُفظت قبل الخطأ. يمكنك إعادة استيراد الملف نفسه؛ ستُتجاوز المعرّفات الموجودة دون استبدالها.\n"+((e&&e.message)||""));
      });
    };
    r.readAsText(file);
  }
  document.getElementById("bkBtn").addEventListener("click",doBackup);
  document.getElementById("rsBtn").addEventListener("click",function(){document.getElementById("rsFile").click();});
  document.getElementById("rsFile").addEventListener("change",function(e){
    var f=e.target.files&&e.target.files[0];e.target.value="";if(f)doRestore(f);
  });

  /* ---------- bridge for online sync (no photos) ---------- */
  window.KAPP={
    onPrint:function(id,x){try{pqIn(id,x);}catch(e){}},
    isEmpty:function(j){try{return isEmpty(j);}catch(e){return false;}},
    snap:function(){return {jobs:store.jobs,fabs:fabs,cats:cats,whs:whs,whf:whf,inv:invs,invg:invg,stk:skMat,stkg:skGrp,mov:skMov,sal:skSal,pur:skPur,open:{job:(formView.hidden?null:(isSplit()&&!formView.contains(document.activeElement)?null:(state&&state.id))),fab:(document.getElementById("fabForm").hidden?null:(fabEdit==null?null:String(fabEdit)))}};},
    applyRemote:function(ch){
      window.__ksApplying=true;
      try{
        Object.keys(ch.jobs).forEach(function(id){
          var o=ch.jobs[id];
          if(o===null){
            delete store.jobs[id];
            if(state&&String(state.id)===id){state=newJob();store.jobs[state.id]=state;store.cur=state.id;}
          }else{
            var old=store.jobs[id],nj=normalize(o);
            if(old&&old.rooms){nj.rooms.forEach(function(r,ri){(r.wins||[]).forEach(function(w,wi){var ow=old.rooms[ri]&&old.rooms[ri].wins&&old.rooms[ri].wins[wi];if(ow&&ow.photos&&ow.photos.length)w.photos=ow.photos;});});}
            store.jobs[id]=nj;
          }
        });
        persist();
        var fk=Object.keys(ch.fabs);
        if(fk.length){
          fk.forEach(function(id){
            var o=ch.fabs[id];
            fabs=fabs.filter(function(f){return String(f.id)!==id;});
            if(o!==null)fabs.push(o);
          });
          fabPersist();
        }
        [["cat","cats"],["wh","whs"],["whf","whf"],["inv","inv"],["invg","invg"],["stk","stk"],["stkg","stkg"],["mov","mov"],["sal","sal"],["pur","pur"]].forEach(function(p){
          var c=LED[p[0]],m=ch[p[1]]||{},ks=Object.keys(m);if(!ks.length)return;
          ks.forEach(function(id){
            if(p[0]==="whf"&&m[id]&&isFabLike(m[id]))return;
            for(var i=c.arr.length-1;i>=0;i--)if(String(c.arr[i].id)===id){if(m[id]===null&&(p[0]==="wh"||p[0]==="whf"))trashAdd(p[0],c.arr[i]);c.arr.splice(i,1);}
            if(m[id]!==null)c.arr.push(m[id]);
          });
          c.arr.sort(function(a,b){return String(a.id)<String(b.id)?-1:1;});
          ledSave(c);
        });
        whMigrate();
      }finally{window.__ksApplying=false;}
      try{
        if(isSplit()&&store.jobs[state.id]&&store.jobs[state.id]!==state){state=store.jobs[state.id];shownId=null;syncForm();}
        if(!listView.hidden)renderList();
        if(!fabView.hidden&&document.getElementById("fabForm").hidden)renderFab();
        if(!homeView.hidden)renderRemind();
        if(!stkView.hidden&&window.__skRefresh)window.__skRefresh();
        var cb=document.getElementById("catBox"),wb=document.getElementById("whBox");if(!cb.hidden&&!cb.contains(document.activeElement))renderLed(LED.cat);if(!wb.hidden){if(whView==="trash")renderTrash();else if(whView==="folders")renderFolders();else if(!wb.contains(document.activeElement)){if(!whf.some(function(f){return f.id===curF;}))whShowFolders();else renderLed(LED.wh);}}
        var ib=document.getElementById("invBox");if(!ib.hidden){if(invView==="groups")renderInvGroups();else if(!ib.contains(document.activeElement)){if(!invGroupOf(curG))invShowGroups();else{renderLed(LED.inv);invUpdTotal();}}}
      }catch(e){}
    }
  };
  /* ---------- laptop: split screen ---------- */
  var shownId=null,wideMQ=window.matchMedia?window.matchMedia("(min-width: 1000px)"):null;
  function isWide(){return !!(wideMQ&&wideMQ.matches);}
  function isSplit(){return document.body.classList.contains("split");}
  function syncForm(){
    if(!isSplit())return;
    if(shownId!==state.id){fill();render();renderStatus();shownId=state.id;}
  }
  function applySplit(){
    var inJob=homeView.hidden&&fabView.hidden&&stkView.hidden;
    if(inJob&&isWide()){
      document.body.classList.add("split");
      ensureKind();
      listView.hidden=false;formView.hidden=false;
      renderList();syncForm();
    }else if(isSplit()){
      document.body.classList.remove("split");
      if(inJob){listView.hidden=true;formView.hidden=false;updateTool();}
    }
  }
  var _sl=showList,_sf=showForm,_sh=showHome,_sfab=showFab;
  showList=function(){stkView.hidden=true;_sl();applySplit();};
  showForm=function(){stkView.hidden=true;_sf();shownId=state.id;applySplit();};
  showHome=function(){stkView.hidden=true;_sh();applySplit();};
  showFab=function(){stkView.hidden=true;_sfab();applySplit();};
  if(wideMQ){var onWide=function(){applySplit();};if(wideMQ.addEventListener)wideMQ.addEventListener("change",onWide);else if(wideMQ.addListener)wideMQ.addListener(onWide);}
  var listTimer=null;
  function softList(){if(!isSplit())return;clearTimeout(listTimer);listTimer=setTimeout(function(){if(isSplit())renderList();},250);}
  formView.addEventListener("input",softList);
  formView.addEventListener("click",softList);

  /* ---------- 80 mm receipt ---------- */
  function rn(x){return parseFloat(x)||0;}
  function ltr(s){return '<bdi dir="ltr">'+esc(s)+'</bdi>';}
  function rRow(a,b,cls){return '<div class="rr'+(cls?' '+cls:'')+'"><span>'+a+'</span><span class="rv">'+b+'</span></div>';}
  function receiptHtml(o){
    var h='<div class="rc-head"><img id="rcLogo" alt=""><div class="rc-s">ستائر وأقمشة مفروشات</div></div><div class="rc-sep"></div>';
    h+='<div class="rc-title">'+esc(o.title||"فاتورة")+' — '+esc(o.kind)+'</div>';
    if(!o.noName)h+=rRow("الزبون",esc(o.name||"-"));
    if(o.phone)h+=rRow("الهاتف",ltr(o.phone));
    if(o.addr)h+=rRow("العنوان",esc(o.addr));
    h+=rRow("التاريخ",ltr(o.date||""));
    h+='<div class="rc-sep"></div>';
    o.items.forEach(function(it){
      h+='<div class="ri">'+rRow(esc(it.t),it.v?ltr(it.v):"")+(it.s?'<div class="ri-s">'+esc(it.s)+'</div>':'')+'</div>';
    });
    h+='<div class="rc-sep"></div>';
    o.tot.forEach(function(x){h+=rRow(esc(x[0]),ltr(x[1]),x[2]);});
    if(o.note&&o.note[1])h+=rRow(esc(o.note[0]),ltr(o.note[1]));
    h+='<div class="rc-sep"></div><div class="rc-foot">شكراً لاختياركم خشفة</div><div class="rc-small">'+ltr(fmtTime(Date.now()))+'</div>';
    return h;
  }
  var rcToken=0;
  function printReceipt(o){
    var rc=document.getElementById("rcpt"),tok=++rcToken;
    rc.innerHTML=receiptHtml(o);
    var im=rc.querySelector("#rcLogo"),lg=document.querySelector(".logo-light");
    var st=document.createElement("style");st.id="rcptPage";st.textContent="@page{size:80mm auto;margin:0}";
    document.head.appendChild(st);
    document.body.classList.add("rcpt-print");
    function cleanup(){
      window.removeEventListener("afterprint",cleanup);
      if(tok!==rcToken)return;
      document.body.classList.remove("rcpt-print");
      if(st.parentNode)st.parentNode.removeChild(st);
      rc.innerHTML="";
    }
    window.addEventListener("afterprint",cleanup);
    var fired=false;
    function go(){
      if(fired)return;fired=true;
      setTimeout(function(){window.print();setTimeout(cleanup,10000);},80);
    }
    if(im&&lg&&lg.src){im.onload=go;im.onerror=go;im.src=lg.src;if(im.complete)go();setTimeout(go,900);}
    else go();
  }
  function jobReceipt(){
    var j=state,kd=j.kind||"curtain",items=[],total=0;
    j.rooms.forEach(function(r,ri){
      var rm=r.name||("الغرفة "+(ri+1));
      if(kd==="curtain"){
        var c=priceCalc(r);
        if(c.total>0){total+=c.total;var P=r.price||blankP();
          items.push({t:rm,s:"عدد النوافذ: "+r.wins.length,v:""});
          var bs=rn(P.bases)*rn(P.basev),nwn=r.wins.length,acc=0;
          r.wins.forEach(function(w,wi){var wv=Math.round((winCost(P,w)+bs/nwn)*100)/100;
            if(wi===nwn-1)wv=Math.round((c.total-acc)*100)/100;acc+=wv;items.push({t:"نافذة "+(wi+1),s:"",v:money(wv)});});
          items.push({t:"إجمالي "+rm,s:"",v:money(c.total)});}
      }else if(kd==="roller"){
        r.wins.forEach(function(w,wi){
          var v=rollTot(w);
          if(v>0){total+=v;var rp=rollerProduct(w),dm=displayMoney;items.push({t:rm+" - نافذة "+(wi+1),s:(rp?rp.name:(w.rt||"رول"))+" — "+fabricOf(w)+" م² × "+dm(rn(w.pm))+(rn(w.ins)?" + تركيب "+dm(rn(w.ins)):""),v:dm(v)});
            var cn=pcN(w);for(var pi=1;pi<=cn;pi++){var xx=pi===1?"":String(pi),pw=w["w"+xx],ph=w["h"+xx];if(!pw&&!ph)continue;
              items.push({t:"   قطعة "+pi,s:"العرض "+(pw||"-")+" سم × الطول "+finalH(ph)+" سم",v:pieceArea(pw,ph)+" م²"});}}
        });
      }
    });
    if(!items.length){
      alert(kd==="roller"?"لا توجد قيمة محسوبة بعد. أدخل سعر المتر للنوافذ أولاً.":"لا توجد قيمة محسوبة بعد. اضغط «حساب القيمة» في الغرفة وأدخل الأسعار أولاً.");
      return null;
    }
    var d1=rn(j.head.deposit),d2=rn(j.head.deposit2),dc=rn(j.head.disc),tot=[["الإجمالي",money(total),dc?"":"rb"]];
    if(dc){tot.push(["الحسم",money(dc)]);tot.push(["الصافي",money(total-dc),"rb"]);total-=dc;}
    if(d1)tot.push(["العربون",money(d1)]);
    if(d2)tot.push(["الدفعة الثانية"+(j.head.deposit2date?" ("+j.head.deposit2date+")":""),money(d2)]);
    if(d1||d2)tot.push(["المتبقي",money(total-d1-d2),"rb"]);
    var dm=kd==="roller"?displayMoney:money;
    if(kd==="roller"){
      tot=[["الإجمالي",dm(total),dc?"":"rb"]];
      if(dc){tot.push(["الحسم",dm(dc)]);tot.push(["الصافي",dm(total-dc),"rb"]);total-=dc;}
      if(d1)tot.push(["العربون",dm(d1)]);
      if(d2)tot.push(["الدفعة الثانية"+(j.head.deposit2date?" ("+j.head.deposit2date+")":""),dm(d2)]);
      if(d1||d2)tot.push(["المتبقي",dm(total-d1-d2),"rb"]);
    }
    return {kind:KINDS[kd].t,name:j.head.name,phone:j.head.phone,addr:j.head.addr,date:j.head.date,items:items,tot:tot,note:[kd==="roller"?"موعد التسليم":"موعد التركيب",j.head.install]};
  }
  function syncRollerAccounting(j){
    if(!j||j.kind!=="roller"||!j.saved||!Array.isArray(skSal))return;
    var lines=[];
    (j.rooms||[]).forEach(function(room){
      (room.wins||[]).forEach(function(w){
        var area=fabricOf(w),price=rn(w.pm),install=rn(w.ins),product=rollerProduct(w);
        if(!(area>0)||!(price>0)||!product)return;
        lines.push({mid:"roller-"+product.id,rid:"",name:product.name,num:"",roll:"",external:true,q:String(area),p:String(r2(area*price)),c:String(product.cost),roller:true});
        if(install>0)lines.push({mid:"roller-install",name:"أجور تركيب الرول",external:true,q:"1",p:String(r2(install)),c:"0",roller:true});
      });
    });
    var id="rollerjob-"+j.id,ex=skSal.filter(function(x){return x&&x.id===id;})[0];
    if(!lines.length){if(ex&&!ex.void){ex.void=true;ledSave(LED.sal);}return;}
    var discUsd=rn(j.head.disc),paidUsd=rn(j.head.deposit)+rn(j.head.deposit2);
    var rec={id:id,no:ex?ex.no:skNextNo(),ts:ex?(ex.ts||Date.now()):Date.now(),d:j.head.date||ftoday(),cust:(j.head.name||"").trim(),phone:j.head.phone||"",kind:"roller",type:"rollerJob",currency:"USD",rollerJobId:j.id,disc:String(r2(discUsd)),paid:String(r2(paidUsd)),note:"فاتورة ستائر رول — مرتبطة بسجل القياسات رقم "+j.id,void:ex?!!ex.void:false,lines:lines};
    if(ex){for(var k in rec)ex[k]=rec[k];}else skSal.push(rec);
    ledSave(LED.sal);
  }
  function voidRollerAccounting(jobId){
    var id="rollerjob-"+jobId,ex=skSal.filter(function(x){return x&&x.id===id;})[0];
    if(ex&&!ex.void){ex.void=true;ledSave(LED.sal);}
  }
  function fabReceipt(f){
    var items=itemsOf(f).map(function(x){
      var v=itemVal(x);
      return {t:(x.name||"مادة")+(x.num?" (رقم "+x.num+")":""),s:fmoney(fnum(x.meters))+" م"+(fnum(x.price)?" × "+fmoney(fnum(x.price)):""),v:v?fmoney(v):""};
    });
    var net=fnet(f),p1=fnum(f.paid),p2=fnum(f.paid2),tot=[["قيمة الفاتورة",fmoney(fnum(f.inv)),fnum(f.disc)?"":"rb"]];
    if(fnum(f.disc)){tot.push(["الحسم",fmoney(fnum(f.disc))]);tot.push(["الصافي",fmoney(net),"rb"]);}
    if(p1)tot.push(["الدفعة",fmoney(p1)]);
    if(p2)tot.push(["الدفعة الثانية"+(f.paid2d?" ("+f.paid2d+")":""),fmoney(p2)]);
    tot.push(["المتبقي",fmoney(net-p1-p2),"rb"]);
    return {kind:"أقمشة كنب",name:f.cust,phone:f.phone,addr:"",date:f.date,items:items,tot:tot,note:["موعد التسليم",f.del]};
  }
  function fabSlip(f){
    var tm=0,items=itemsOf(f).map(function(x){tm+=fnum(x.meters);return {t:(x.name||"مادة")+(x.num?" (رقم "+x.num+")":""),v:x.meters?fmoney(fnum(x.meters))+" م":""};});
    return {title:"بيان مواد",kind:"أقمشة كنب",name:f.cust,phone:"",addr:"",date:f.date,items:items,tot:[["مجموع الأمتار",fmoney(tm)+" م","rb"]],note:null};
  }
  /* ---------- send receipt from phone to the laptop printer (through the existing sync) ---------- */
  function sendToLaptop(o){
    if(!window.__ksPrint){alert("المزامنة غير جاهزة. تأكد من الإنترنت ثم أعد المحاولة.");return;}
    window.__ksPrint(o).then(function(){
      alert("تم الإرسال إلى اللابتوب. ستظهر هناك ثم تضغط «طباعة».");
    }).catch(function(r){
      alert(r==="login"?"سجّل الدخول للمزامنة أولاً (زر المزامنة في الصفحة الرئيسية).":r==="offline"?"لا يوجد إنترنت الآن.":r==="timeout"?"لم يتأكد وصول الفاتورة بعد. قد تصل عند عودة الإنترنت.":"تعذر الإرسال ("+r+")");
    });
  }
  var PQ={},PRK="khushfa-printed";
  function printedSet(){try{return JSON.parse(localStorage.getItem(PRK)||"[]")||[];}catch(e){return [];}}
  function markPrinted(id){var a=printedSet();a.push(id);if(a.length>300)a=a.slice(-300);try{localStorage.setItem(PRK,JSON.stringify(a));}catch(e){}}
  function finishPq(id){delete PQ[id];markPrinted(id);if(window.__ksDel)window.__ksDel(id);renderPq();}
  function pqIn(id,x){
    if(!isWide()||!x||x.del)return;
    if(printedSet().indexOf(id)>-1)return;
    if(Date.now()-(x.u||0)>86400000)return;
    var o;try{o=JSON.parse(x.d);}catch(e){return;}
    PQ[id]={o:o,u:x.u||0};renderPq();
  }
  function renderPq(){
    var b=document.getElementById("pqBox");
    if(!b){
      b=document.createElement("div");b.id="pqBox";b.className="noprint";
      document.body.insertBefore(b,document.body.firstChild);
      b.addEventListener("click",function(e){
        var bt=e.target.closest("button");if(!bt)return;
        var pid=bt.getAttribute("data-pqp"),xid=bt.getAttribute("data-pqx"),id=pid||xid;
        if(!id||!PQ[id])return;
        if(pid){var o=PQ[id].o;finishPq(id);if(o.pc)printPcalcData(o);else printReceipt(o);}else finishPq(id);
      });
    }
    var ids=Object.keys(PQ).sort(function(a,c){return PQ[a].u-PQ[c].u;});
    if(!ids.length){b.hidden=true;b.innerHTML="";return;}
    b.hidden=false;
    b.innerHTML=ids.map(function(id){var o=PQ[id].o;
      return '<div class="pq-row"><span>🖨 من الجوال: '+esc(o.name||"زبون بدون اسم")+' — '+esc(o.kind||"")+'</span><span><button type="button" data-pqp="'+id+'">طباعة</button> <button type="button" data-pqx="'+id+'">تجاهل</button></span></div>';
    }).join("");
  }
  var sp=document.getElementById("sendPrint");
  if(sp)sp.addEventListener("click",function(){var o=jobReceipt();if(o)sendToLaptop(o);});
  document.getElementById("rcptJob").addEventListener("click",function(){var o=jobReceipt();if(o)printReceipt(o);});

  /* ---------- المستودع والمبيعات: مواد ضمن مجموعات، وفواتير بيع تخصم من المستودع ---------- */
  /* الرصيد لا يُخزَّن: يُحسب = الكمية الافتتاحية + الوارد - الإخراج +/- الجرد - مبيعات الفواتير غير الملغاة */
  var SKM="khushfa-skm-v1",SKG="khushfa-skg-v1",SKV="khushfa-skv-v1",SKS="khushfa-sks-v1",SKP="khushfa-skp-v1";
  function skLoad(k){try{var a=JSON.parse(localStorage.getItem(k)||"[]");return Array.isArray(a)?a:[];}catch(e){return [];}}
  var skMat=skLoad(SKM).filter(function(x){return x&&typeof x==="object";}),skGrp=skLoad(SKG).filter(function(x){return x&&typeof x==="object";}),skMov=skLoad(SKV).filter(function(x){return x&&typeof x==="object";}),skSal=skLoad(SKS).filter(function(x){return x&&typeof x==="object";}),skPur=skLoad(SKP).filter(function(x){return x&&typeof x==="object";});skSal.forEach(function(s){s.lines=Array.isArray(s.lines)?s.lines.filter(function(x){return x&&typeof x==="object";}):[];});skPur.forEach(function(p){p.lines=Array.isArray(p.lines)?p.lines.filter(function(x){return x&&typeof x==="object";}):[];});
  LED.stk={key:SKM,arr:skMat,f:[]};LED.stkg={key:SKG,arr:skGrp,f:[]};LED.mov={key:SKV,arr:skMov,f:[]};LED.sal={key:SKS,arr:skSal,f:[]};LED.pur={key:SKP,arr:skPur,f:[]};
  var skScreen="home",skArg=null,skDraft=null,skPeriod="day",skQ="",skAlloc=null,skPurchaseDraft=null,skPriceEditMode=false;

  function r2(x){return Math.round(x*100)/100;}
  function skN(v){var n=arNum(v);return isFinite(n)?n:0;}
  var skCurrency=window.KhushfaCurrency({
    storage:localStorage,parseNumber:skN,toNumber:fnum,round2:r2
  });
  function skRate(){return skCurrency.rate();}
  function skUsdToSyp(v){return skCurrency.usdToSyp(v);}
  /* One-time migration: legacy sales invoices were stored in SYP.
     Convert using the invoice's saved rate; if absent, use the current rate
     once, preserving the balance previously calculated by the old code. */
  var skCurrencyMigrationChanged=false;
  skSal.forEach(function(x){if(!x)return;
    if((x.type==="customerOpeningBalance"||x.type==="customerPayment")&&x.currency!=="USD"){
      x.amount=String(r2(fnum(x.amount)/skRate()));x.currency="USD";skCurrencyMigrationChanged=true;
    }
    if(x.type!=="customerAccount"&&x.type!=="customerOpeningBalance"&&x.type!=="customerPayment"&&Array.isArray(x.lines)&&x.currency!=="USD"){
      var fx=fnum(x.accountFxRate)>0?fnum(x.accountFxRate):skRate();
      x.lines.forEach(function(line){if(line&&line.p!=null&&line.p!=="")line.p=String(r2(fnum(line.p)/fx));});
      x.disc=String(r2(fnum(x.disc)/fx));x.paid=String(r2(fnum(x.paid)/fx));
      if(Array.isArray(x.priceEdits))x.priceEdits.forEach(function(edit){
        if(edit.oldPrice!=null)edit.oldPrice=String(r2(fnum(edit.oldPrice)/fx));
        if(edit.newPrice!=null)edit.newPrice=String(r2(fnum(edit.newPrice)/fx));
      });
      x.currency="USD";x.accountFxRate=String(fx);skCurrencyMigrationChanged=true;
    }
  });
  if(skCurrencyMigrationChanged){
    try{localStorage.setItem(SKS,JSON.stringify(skSal));}
    catch(currencySaveError){console.error("Khushfa USD migration could not be saved locally:",currencySaveError);alert("تعذر حفظ تحويل العملة محلياً. لا تتابع إدخال فواتير جديدة قبل إنشاء نسخة احتياطية.");}
  }
  function skCash(v){return fmoney(v)+" ل.س جديدة";}
  function displayMoney(v){return state&&state.kind==="roller"?skCash(skUsdToSyp(v)):money(v);}
  function rollerInputDisplay(v){var n=parseFloat(v)||0;return n?String(Math.round(skUsdToSyp(n))):"";}
  function skUsdCash(v){return fmoney(v);}
  function skInvoiceCash(v){return skCash(skUsdToSyp(v));}
  function skById(arr,id){for(var i=0;i<arr.length;i++)if(arr[i]&&String(arr[i].id)===String(id))return arr[i];return null;}
  function skMatBy(id){return skById(skMat,id);}
  function skGrpBy(id){return skById(skGrp,id);}
  function skSalBy(id){return skById(skSal,id);}
  function skByName(a,b){return String(a.name||"").localeCompare(String(b.name||""),"ar");}
  function skKindName(k){return k==="roller"?"ستائر رول":k==="ws"?"جملة":"مفرق";}
  function skPriceUsd(m,k){var a=fnum(k==="ws"?m.ws:m.rt),b=fnum(k==="ws"?m.rt:m.ws);return a>0?a:b;}
  function skPrice(m,k){return skPriceUsd(m,k);}
  function skLinePrice(l,kind){
    if(l.p!=null&&String(l.p)!=="")return fnum(l.p);
    var m=skMatBy(l.mid);return m?skPrice(m,kind):0;
  }
  function skSaleProfit(s){
    var t=skSaleTotals(s),costUsd=0,hasExternal=false;
    (s.lines||[]).forEach(function(l){
      var m=skMatBy(l.mid);
      if(l.roller){costUsd+=fnum(l.q)*fnum(l.c);return;}
      if(l.external||(m&&m.external)){hasExternal=true;return;}
      var r=m&&(m.rolls||[]).filter(function(x){return String(x.id)===String(l.rid);})[0];
      var unit=(l.c!=null&&l.c!=="")?l.c:(r&&r.buy!=null&&r.buy!==""?r.buy:(m?m.buy:0));
      costUsd+=fnum(l.q)*fnum(unit);
    });
    /* Both invoice revenue and purchase costs are stored and calculated in USD. */
    return {value:r2(t.net-costUsd),cost:r2(costUsd),costUsd:r2(costUsd),hasExternal:hasExternal};
  }
  function skEnsureRolls(){
    var groups={};
    skMat.forEach(function(m,i){
      if(!m||typeof m!=="object"||m.archived===true)return;
      if(String(m.name||"")==="بالمن1"&&m.name!=="بالمن 1")m.name="بالمن 1";
      if(m.external){m.rolls=[];return;}
      m.rolls=(Array.isArray(m.rolls)?m.rolls:[]).filter(function(r){return r&&typeof r==="object";});
      if(!m.rolls.length)m.rolls=[{id:"r"+(m.id||("legacy"+i)),name:"رول 1",open:String(m.open==null?"0":m.open)}];
      m.rolls.forEach(function(r,j){if(!r.id)r.id="r"+(m.id||("legacy"+i))+"-"+(j+1);if(r.open==null)r.open="0";if(!r.warehouse)r.warehouse=String(m.warehouse||"1");});
      var key=[m.gid,invNorm(m.name||""),invNorm(m.num||""),fnum(m.buy),fnum(m.ws),fnum(m.rt)].join("|");
      (groups[key]=groups[key]||[]).push(m);
    });
    Object.keys(groups).forEach(function(k){
      var list=groups[k].filter(function(x){return x&&typeof x==="object";});
      if(list.length<2)return;
      list.sort(function(a,b){return String(a.id||"").localeCompare(String(b.id||""));});
      var base=list[0];
      if(!Array.isArray(base.rolls))base.rolls=[];
      for(var i=1;i<list.length;i++){
        var dup=list[i];if(!dup)continue;
        var rollId="r"+(dup.id||("legacy"+i));
        if(!base.rolls.some(function(r){return r&&r.id===rollId;}))base.rolls.push({id:rollId,name:"رول "+(base.rolls.length+1),open:String(dup.open==null?"0":dup.open),warehouse:String(dup.warehouse||"1")});
        skMov.forEach(function(v){if(v&&typeof v==="object"&&v.mid===dup.id){v.mid=base.id;v.rid=rollId;}});
        skSal.forEach(function(s){if(!s||typeof s!=="object")return;(Array.isArray(s.lines)?s.lines:[]).forEach(function(l){if(l&&typeof l==="object"&&l.mid===dup.id){l.mid=base.id;l.rid=rollId;}});});
        var at=skMat.indexOf(dup);if(at>=0)skMat.splice(at,1);
      }
    });
    skMat.forEach(function(m){
      if(!m||typeof m!=="object"||m.archived===true||m.external||!Array.isArray(m.rolls)||!m.rolls.length)return;
      var first=m.rolls.filter(function(r){return r&&typeof r==="object"&&r.id;})[0];if(!first)return;
      skMov.forEach(function(v){if(v&&typeof v==="object"&&v.mid===m.id&&!v.rid)v.rid=first.id;});
      skSal.forEach(function(s){if(!s||typeof s!=="object")return;(Array.isArray(s.lines)?s.lines:[]).forEach(function(l){if(l&&typeof l==="object"&&l.mid===m.id&&!l.rid)l.rid=first.id;});});
    });
    ledSave(LED.stk);ledSave(LED.mov);ledSave(LED.sal);
  }
  skEnsureRolls();
  /* Preserve purchase cost per roll and snapshot it on each sale line.
     Existing invoice costs are never overwritten; legacy missing costs are
     backfilled from the matching purchase line, then the material default. */
  function skEnsureRollCosts(){
    var changedStock=false,changedSales=false;
    skPur.forEach(function(p){
      (p.lines||[]).forEach(function(l){
        if(!l||!l.mid||!l.rid||l.buy==null||l.buy==="")return;
        var m=skMatBy(l.mid),r=m&&m.archived!==true&&(m.rolls||[]).filter(function(x){return String(x.id)===String(l.rid);})[0];
        if(r&&(r.buy==null||r.buy==="")){r.buy=String(l.buy);changedStock=true;}
      });
    });
    skMat.forEach(function(m){
      if(!m||m.archived===true)return;
      (m.rolls||[]).forEach(function(r){
        if(r.buy==null||r.buy===""){r.buy=String(m.buy==null?"0":m.buy);changedStock=true;}
      });
    });
    skSal.forEach(function(s){
      (s.lines||[]).forEach(function(l){
        if(!l||l.external||l.c!=null&&l.c!=="")return;
        var m=skMatBy(l.mid),r=m&&m.archived!==true&&(m.rolls||[]).filter(function(x){return String(x.id)===String(l.rid);})[0];
        if(m&&m.archived!==true){l.c=String(r&&r.buy!=null&&r.buy!==""?r.buy:(m.buy||"0"));changedSales=true;}
      });
    });
    if(changedStock)ledSave(LED.stk);
    if(changedSales)ledSave(LED.sal);
  }
  skEnsureRollCosts();
  window.__skMigrateRolls=skEnsureRolls;
  /* Safe local fallbacks: keep startup working if a split core script is unavailable. */
  var inventoryFactory=window.KhushfaInventory||function(deps){
    function parseQuantity(v){var s=String(v==null?"":v).trim().replace(/[٠-٩۰-۹]/g,function(d){var n=d.charCodeAt(0);return String(n>=0x06F0?n-0x06F0:n-0x0660);}).replace(/٫/g,".").replace(/,/g,".");var n=parseFloat(s);return isFinite(n)?n:0;}
    function rollStockMap(except){var mp={};deps.materials.forEach(function(m){(m.rolls||[]).forEach(function(r){mp[m.id+"|"+r.id]=parseQuantity(r.open);});});deps.movements.forEach(function(v){var k=v.mid+"|"+(v.rid||"");if(k in mp)mp[k]+=v.t==="out"?-parseQuantity(v.q):parseQuantity(v.q);});deps.sales.forEach(function(s){if(s.void||(except&&s.id===except))return;(s.lines||[]).forEach(function(l){var k=l.mid+"|"+(l.rid||"");if(k in mp)mp[k]-=parseQuantity(l.q);});});Object.keys(mp).forEach(function(k){mp[k]=deps.round2(mp[k]);});return mp;}
    function stockMap(except){var rp=rollStockMap(except),mp={};deps.materials.forEach(function(m){mp[m.id]=0;(m.rolls||[]).forEach(function(r){mp[m.id]+=Math.max(0,deps.toNumber(rp[m.id+"|"+r.id]));});mp[m.id]=deps.round2(mp[m.id]);});return mp;}
    function isLow(m,b){return !m.external&&b[m.id]<=deps.toNumber(m.min);}
    return {parseQuantity:parseQuantity,rollStockMap:rollStockMap,stockMap:stockMap,isLow:isLow};
  };
  var skInventory=inventoryFactory({materials:skMat,movements:skMov,sales:skSal,round2:r2,toNumber:fnum});
  var skNum=skInventory.parseQuantity;
  var skRollStockMap=skInventory.rollStockMap;
  var skStockMap=skInventory.stockMap;
  var salesFactory=window.KhushfaSalesCore||function(deps){
    function saleTotals(s){var gross=0;(s.lines||[]).forEach(function(line){if(!line.awaitingAllocation)gross+=deps.quantity(line.q)*deps.linePrice(line,s.kind);});gross=deps.round2(gross);var discount=deps.toNumber(s.disc),net=deps.round2(gross-discount),paid=deps.toNumber(s.paid);return {gross:gross,disc:discount,net:net,paid:paid,rem:deps.round2(net-paid)};}
    function nextNumber(){var max=0;deps.sales.forEach(function(s){var n=parseInt(s.no,10);if(n>max)max=n;});return max+1;}
    return {saleTotals:saleTotals,nextNumber:nextNumber};
  };
  var skSalesCore=salesFactory({sales:skSal,quantity:skNum,linePrice:skLinePrice,round2:r2,toNumber:fnum});
  var skSaleTotals=skSalesCore.saleTotals;
  var skNextNo=skSalesCore.nextNumber;
  var skIsLow=skInventory.isLow;

  /* ---------- navigation (keeps the phone back button working) ---------- */
  function stkGo(screen,arg){
    depth++;history.pushState({v:"stk",sec:section,d:depth,s:screen,a:arg==null?null:arg},"");
    stkShow(screen,arg);
  }
  function stkShow(screen,arg){
    skScreen=screen||"home";skArg=arg==null?null:arg;
    homeView.hidden=true;formView.hidden=true;listView.hidden=true;fabView.hidden=true;toolbar.hidden=true;stkView.hidden=false;
    skRender();applySplit();window.scrollTo(0,0);
  }
  function skTop(title){
    return '<div class="bar noprint" style="margin-bottom:6px"><button type="button" data-act="back" style="flex:1 1 auto">→ رجوع</button><button type="button" data-act="home" style="flex:0 0 64px" aria-label="الرئيسية">🏠</button></div><h2 style="margin:8px 0 10px">'+title+'</h2>';
  }
  function skF(id,label,val,o){
    o=o||{};
    return '<div'+(o.full?' class="full"':'')+'><label for="'+id+'">'+label+'</label><input id="'+id+'" type="'+(o.t||"text")+'"'+(o.im?' inputmode="'+o.im+'"':'')+(o.t==="number"?' step="any" min="0"':'')+(o.ph?' placeholder="'+esc(o.ph)+'"':'')+' value="'+esc(val==null?"":val)+'"></div>';
  }
  /* Price inputs accept USD while focused, then show SYP-new after blur.
     The original USD value remains attached to the field and in application data. */
  function skPriceF(id,label,val){
    var raw=val==null?"":String(val),shown=raw===""?"":fmoney(skUsdToSyp(raw));
    return '<div><label for="'+id+'">'+label+'</label><input id="'+id+'" type="text" inputmode="decimal" data-price-usd="'+esc(raw)+'" value="'+esc(shown)+'"><small style="color:var(--mute)">ل.س جديدة</small></div>';
  }
  function skReadPriceUsd(id){var el=document.getElementById(id);return el?(el.getAttribute("data-price-usd")!=null?el.getAttribute("data-price-usd"):el.value):"";}
  function skRender(){
    var h="";
    if(skScreen==="inventoryHome")h=skHtmlInventoryHome();
    else if(skScreen==="salesHome")h=skHtmlSalesHome();
    else if(skScreen==="saleType")h=skHtmlSaleType();
    else if(skScreen==="grp")h=skHtmlGroups();
    else if(skScreen==="mats")h=skHtmlMats(skArg);
    else if(skScreen==="mat")h=skHtmlMat(skArg);
    else if(skScreen==="log")h=skHtmlLog(skArg&&skArg.id);
    else if(skScreen==="sale")h=skHtmlSale();
    else if(skScreen==="settings")h=skHtmlSettings();
    else if(skScreen==="sales")h=skHtmlSales();
    else if(skScreen==="accounts")h=skHtmlAccounts();
    else if(skScreen==="purchase")h=skHtmlPurchase();
    else if(skScreen==="purchaseview")h=skHtmlPurchaseView(skArg&&skArg.id);
    else if(skScreen==="accountnew")h=skHtmlAccountNew();
    else if(skScreen==="account")h=skHtmlAccount();
    else if(skScreen==="rep")h=skHtmlRep();
    else h=skHtmlHome();
    stkView.innerHTML=h;
    if(skScreen==="grp")skSearch(skQ);
    if(skScreen==="sales")skSalesList("");
    if(skScreen==="accounts")skAccountsList("");
    if(skScreen==="sale")skSaleUpd();
    skBindActions(stkView);
  }
  function skBindActions(root){
    if(!root||root.__skDelegatedActionsBound)return;
    root.__skDelegatedActionsBound=true;
    root.addEventListener("click",function(e){
      var target=e.target&&e.target.closest?e.target.closest("[data-act]"):null;
      if(!target||!root.contains(target)||target.disabled)return;
      e.preventDefault();
      e.stopPropagation();
      try{skAct(target.getAttribute("data-act"),target);}
      catch(err){console.error("Khushfa stock/sales action failed:",err);alert("تعذر تنفيذ هذا الزر: "+(err&&err.message?err.message:"خطأ غير معروف"));}
    });
  }
  window.__skRefresh=function(){
    if(stkView.hidden)return;
    if(["home","inventoryHome","salesHome","saleType","grp","mats","sales","accounts","purchase","purchaseview","accountnew","account","rep","log","settings"].indexOf(skScreen)<0)return;
    var a=document.activeElement;if(a&&a.tagName==="INPUT"&&stkView.contains(a))return;
    skRender();
  };

  /* ---------- daily sales dashboard ---------- */
  function skHtmlDashboard(){
    var td=ftoday(),today=[],receipts=0,net=0,paid=0,remaining=0,byHour=[0,0,0,0,0,0,0,0],byItem={};
    skSal.forEach(function(s){
      if(!s||s.void||s.d!==td)return;
      if(s.type==="customerPayment"){receipts+=fnum(s.amount);return;}
      if(s.type==="customerAccount"||s.type==="customerOpeningBalance")return;
      var t=skSaleTotals(s);today.push({sale:s,total:t});net+=t.net;paid+=t.paid;remaining+=Math.max(0,t.rem);
      if(s.ts){var hr=new Date(s.ts).getHours(),bucket=Math.max(0,Math.min(7,Math.floor((hr-6)/2)));byHour[bucket]+=t.net;}
      (s.lines||[]).forEach(function(l){var k=l.mid||l.name||"item",o=byItem[k]=byItem[k]||{name:l.name||"مادة",q:0};o.q+=fnum(l.q);});
    });
    receipts+=paid;
    today.sort(function(a,b){return (b.sale.ts||0)-(a.sale.ts||0);});
    var count=today.length,max=Math.max.apply(Math,byHour.concat([1])),points=[],bars="",labels=["06","08","10","12","14","16","18","20"];
    for(var i=0;i<8;i++){var x=54+i*75,y=166-(byHour[i]/max)*116;points.push(x+","+y);bars+='<rect x="'+(x-12)+'" y="'+y+'" width="24" height="'+Math.max(2,166-y)+'" rx="6" fill="#c49b52" opacity="'+(byHour[i]>0?1:.24)+'"/><text x="'+x+'" y="190" text-anchor="middle" fill="#74839a" font-size="12">'+labels[i]+'</text>';}
    var chart='<svg class="kh-chart" viewBox="0 0 620 212" role="img" aria-label="مخطط مبيعات اليوم حسب ساعات العمل"><line x1="42" y1="50" x2="610" y2="50" stroke="#e8edf3"/><line x1="42" y1="108" x2="610" y2="108" stroke="#e8edf3"/><line x1="42" y1="166" x2="610" y2="166" stroke="#d7e0e9"/><text x="36" y="54" text-anchor="end" fill="#74839a" font-size="11">'+fmoney(max)+'</text><text x="36" y="112" text-anchor="end" fill="#74839a" font-size="11">'+fmoney(max/2)+'</text><text x="36" y="170" text-anchor="end" fill="#74839a" font-size="11">0</text>'+bars+'</svg>';
    var hasTimed=today.some(function(x){return !!x.sale.ts;});
    if(!hasTimed)chart='<div class="kh-chart-empty">سيظهر توزيع المبيعات بالساعات هنا بعد تسجيل فواتير اليوم.</div>';
    var top=Object.keys(byItem).map(function(k){return byItem[k];}).sort(function(a,b){return b.q-a.q;})[0];
    var recent=today.slice(0,3).map(function(x){var s=x.sale,t=x.total;return '<div class="kh-recent-row"><div><b>فاتورة #'+esc(s.no||"—")+'</b><small>'+esc(s.cust||"زبون نقدي")+' · '+esc(s.d||td)+'</small></div><strong>'+skInvoiceCash(t.net)+'</strong></div>';}).join("");
    return '<div class="kh-dash-head"><div><span>KHUSHFA TEXTILE</span><h1>مبيعات اليوم</h1><p>'+esc(dayLabel(td))+'</p></div><button type="button" class="kh-new-sale" data-dash="newsale">＋ فاتورة جديدة</button></div>'
      +'<div class="kh-kpis"><div class="kh-kpi main"><small>صافي المبيعات</small><b>'+skUsdCash(net)+'</b><span>'+count+' فاتورة</span></div><div class="kh-kpi"><small>المقبوض اليوم</small><b>'+skUsdCash(receipts)+'</b></div><div class="kh-kpi"><small>المتبقي على فواتير اليوم</small><b>'+skUsdCash(remaining)+'</b></div></div>'
      +'<section class="kh-dash-panel"><div class="kh-panel-head"><div><h2>حركة المبيعات خلال اليوم</h2><p>قيمة الفواتير المسجلة حسب وقتها · كل عمود يمثل ساعتين</p></div><span class="kh-live-dot">اليوم</span></div>'+chart+'</section>'
      +'<div class="kh-shortcuts"><button type="button" data-dash="sales">📋 <span>الفواتير</span></button><button type="button" data-dash="accounts">👥 <span>حسابات الزبائن</span></button><button type="button" data-dash="rep">📊 <span>التقارير</span></button></div>'
      +'<section class="kh-dash-panel kh-extra"><div class="kh-panel-head"><div><h2>ملخص إضافي</h2><p>مؤشرات تساعدك على متابعة نشاط المتجر</p></div></div><div class="kh-extra-grid"><div><small>عدد الفواتير</small><b>'+count+'</b></div><div><small>الأكثر مبيعاً</small><b>'+ (top?esc(top.name)+' · '+fmoney(top.q)+' م':'لا توجد بيانات')+'</b></div></div></section>'
      +'<section class="kh-dash-panel"><div class="kh-panel-head"><div><h2>أحدث فواتير اليوم</h2><p>آخر ثلاث فواتير مسجلة</p></div><button type="button" class="kh-text-btn" data-dash="sales">عرض الكل</button></div>'+(recent||'<div class="kh-chart-empty">لا توجد مبيعات مسجلة لهذا اليوم حتى الآن.</div>')+'</section>';
  }
  /* ---------- home ---------- */
  function skHtmlSettings(){return skTop("المزيد")
      +'<section class="sk-module-group"><h3>إدارة الزبائن</h3><div class="sk-module-grid"><button type="button" class="sk-module primary" data-act="accounts"><span class="sk-module-icon">💳</span><b>بطاقة حساب</b><small>إنشاء حسابات البيع الآجل وإدخال رصيد أول المدة ومتابعة الدفعات</small></button></div></section>'
      +'<section class="sk-module-group"><h3>المشتريات</h3><div class="sk-module-grid"><button type="button" class="sk-module primary" data-act="purchase"><span class="sk-module-icon">🛒</span><b>فاتورة شراء</b><small>إدخال المشتريات وإضافة الرولات إلى مجموعة مواد خارجية</small></button></div></section>'
      +'<section class="job"><h3>إعدادات العملة</h3><p style="color:var(--mute)">سعر الصرف مخفي عن شاشة العمل والفواتير، ويمكن تغييره من هنا فقط.</p><div class="kv"><span>السعر الحالي</span><b>1 = '+fmoney(skRate())+' ليرة سورية جديدة</b></div><button type="button" class="primary" data-act="fx">تعديل سعر الصرف</button></section>'
      +'<section class="job"><h3>النسخ الاحتياطي للبيانات</h3><p style="color:var(--mute)">احفظ نسخة من بيانات المتجر وصوره على جهازك، أو استرجع نسخة سابقة مع دمج البيانات دون حذف الموجود حالياً.</p><div class="bar"><button type="button" class="primary" data-act="backup">💾 إنشاء نسخة احتياطية</button><button type="button" data-act="restore">📥 استرجاع نسخة احتياطية</button></div><input id="backupRestoreInput" type="file" accept=".json,application/json" hidden></section>';}
  function skHtmlHome(){
    return skTop("مركز إدارة خشفة")
      +'<div class="sk-overview">'
      +'<div class="sk-stat"><small>الأقسام الرئيسية</small><b>2</b><span>المخزون والمبيعات</span></div>'
      +'<div class="sk-stat"><small>المواد المسجلة</small><b>'+skNum(skMat.filter(function(m){return m&&!m.archived;}).length)+'</b><span>مادة في قاعدة البيانات</span></div>'
      +'<div class="sk-stat"><small>الفواتير المسجلة</small><b>'+skNum(skSal.filter(function(s){return s.type!=="customerPayment"&&s.type!=="customerAccount"&&s.type!=="customerOpeningBalance"&&!s.void;}).length)+'</b><span>فاتورة غير ملغاة</span></div>'
      +'</div>'
      +'<section class="sk-module-group"><h3>اختر القسم</h3><div class="sk-module-grid">'
      +'<button type="button" class="sk-module primary" data-act="inventoryHome"><span class="sk-module-icon">📦</span><b>المخزون</b><small>المواد والرولات والمستودعات والجرد</small></button>'
      +'<button type="button" class="sk-module" data-act="salesHome"><span class="sk-module-icon">🧾</span><b>المبيعات</b><small>الفواتير والمبيعات الخارجية وحسابات الزبائن</small></button>'
      +'</div></section>';
  }
  function skHtmlInventoryHome(){
    var mp=skStockMap(),low=0,total=0;
    skMat.forEach(function(m){if(!m||m.archived)return;if(skIsLow(m,mp))low++;if(!m.external)total+=mp[m.id]||0;});
    return skTop("المخزون")
      +'<div class="sk-home-hero inventory"><span class="hero-icon">📦</span><div><h3>إدارة المخزون</h3><p>المواد والرولات وتوزيعها على المستودعات الثلاثة ومتابعة حركتها.</p></div></div>'
      +'<div class="sk-overview">'
      +'<div class="sk-stat"><small>المواد المسجلة</small><b>'+skNum(skMat.filter(function(m){return m&&!m.archived;}).length)+'</b><span>مادة</span></div>'
      +'<div class="sk-stat"><small>مواد تحتاج متابعة</small><b>'+skNum(low)+'</b><span>حسب حد التنبيه</span></div>'
      +'<div class="sk-stat"><small>إجمالي الرصيد</small><b>'+fmoney(total)+'</b><span>متر</span></div>'
      +'</div>'
      +'<section class="sk-module-group"><h3>عمليات المخزون</h3><div class="sk-module-grid">'
      +'<button type="button" class="sk-module primary" data-act="wh"><span class="sk-module-icon">🏬</span><b>المستودع والمواد</b><small>المجموعات والمواد والرولات وأرقام المستودعات</small></button>'
      +'<button type="button" class="sk-module" data-act="rep"><span class="sk-module-icon">📊</span><b>تقارير المخزون والنواقص</b><small>الأرصدة والمواد التي تحتاج متابعة</small></button>'
      +'</div></section>'
      +'<section class="sk-module-group"><h3>إعدادات مشتركة</h3><div class="sk-module-grid"><button type="button" class="sk-module" data-act="settings"><span class="sk-module-icon">⚙️</span><b>إعدادات العملة</b><small>سعر الصرف المعتمد للتطبيق</small></button></div></section>';
  }
  function skHtmlSalesHome(){
    var td=ftoday(),tn=0,tc=0,receipts=0;
    skSal.forEach(function(s){if(s.type==="customerPayment"&&!s.void){if(s.d===td)receipts+=fnum(s.amount);return;}if(s.type==="customerAccount"||s.type==="customerOpeningBalance")return;if(!s.void&&s.d===td){tn+=skSaleTotals(s).net;tc++;}});
    return skTop("المبيعات")
      +'<div class="sk-home-hero sales"><span class="hero-icon">🧾</span><div><h3>إدارة المبيعات</h3><p>إصدار الفواتير ومتابعة المبيعات الخارجية وحسابات الزبائن والدفعات.</p></div></div>'
      +'<div class="sk-overview">'
      +'<div class="sk-stat"><small>مبيعات اليوم</small><b>'+skUsdCash(tn)+'</b><span>'+tc+' فاتورة</span></div>'
      +'<div class="sk-stat"><small>الدفعات المستلمة اليوم</small><b>'+skUsdCash(receipts)+'</b><span>مقبوضات</span></div>'
      +'<div class="sk-stat"><small>إجمالي الفواتير</small><b>'+skNum(skSal.filter(function(s){return s.type!=="customerPayment"&&s.type!=="customerAccount"&&s.type!=="customerOpeningBalance"&&!s.void;}).length)+'</b><span>فاتورة غير ملغاة</span></div>'
      +'</div>'
      +'<section class="sk-module-group"><h3>عمليات المبيعات</h3><div class="sk-module-grid">'
      +'<button type="button" class="sk-module primary" data-act="newsale"><span class="sk-module-icon">➕</span><b>فاتورة بيع جديدة</b><small>بيع من المستودع أو طلب خارجي</small></button>'
      +'<button type="button" class="sk-module" data-act="sales"><span class="sk-module-icon">📋</span><b>الفواتير والمبيعات</b><small>مراجعة الفواتير والمدفوعات</small></button>'
      +'<button type="button" class="sk-module" data-act="accounts"><span class="sk-module-icon">👥</span><b>حسابات الزبائن</b><small>البيع الآجل والدفعات وكشف الحساب</small></button>'
      +'</div></section>';
  }
  function skHtmlSaleType(){
    return skTop("نوع فاتورة المبيع")
      +'<div class="kh-sale-type-intro"><span>اختر نوع الفاتورة</span><small>حدد القسم الذي تريد إصدار الفاتورة منه.</small></div>'
      +'<section class="kh-sale-type-grid">'
      +'<button type="button" class="kh-sale-type-card" data-act="saleTypeSofa" aria-label="أقمشة كنب وتشكيلات">'
      +'<img class="kh-sale-type-photo" src="data:image/jpeg;base64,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" alt="أقمشة تنجيد ولفائف قماش الكنب" loading="eager">'
      +'<span class="kh-sale-type-overlay"></span><span class="kh-sale-type-copy"><b>أقمشة كنب وتشكيلات</b><small>فواتير الأقمشة والمفروشات والمستودع المعتاد</small></span><span class="kh-sale-type-arrow">‹</span></button>'
      +'<button type="button" class="kh-sale-type-card" data-act="saleTypeRoller" aria-label="ستائر رول ودبل رول">'
      +'<img class="kh-sale-type-photo" src="data:image/jpeg;base64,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" alt="ستائر رول مزدوجة على نافذة" loading="eager">'
      +'<span class="kh-sale-type-overlay"></span><span class="kh-sale-type-copy"><b>ستائر رول ودبل رول</b><small>متابعة سجلات وبيانات الرول الموجودة</small></span><span class="kh-sale-type-arrow">‹</span></button>'
      +'</section>';
  }
  /* ---------- warehouse: groups ---------- */
  function skImportable(){
    return invg.some(function(g){return !skGrpBy("i"+g.id);})||invs.some(function(r){return !skMatBy("i"+r.id)&&invGroupOf(r.gid)&&(r.name||r.m);});
  }
  function skHtmlGroups(){
    var mp=skStockMap(),gs=skGrp.slice().sort(skByName);
    var h=skTop("📦 المستودع");
    h+='<div class="bar noprint" style="margin-bottom:8px"><button type="button" class="primary" data-act="grpnew">+ مجموعة جديدة</button>'+(skImportable()?'<button type="button" data-act="imp">⬇️ استيراد من «جرد مستودع»</button>':'')+'</div>';
    h+='<div class="noprint" style="margin-bottom:10px"><input id="skQ" type="search" placeholder="ابحث عن مادة (الاسم أو الرقم)" value="'+esc(skQ)+'"></div>';
    h+='<div id="skRes"></div><div id="skGL">';
    if(!gs.length)h+='<p style="color:var(--mute)">لا توجد مجموعات بعد. اضغط «+ مجموعة جديدة» ثم أضف موادها.</p>';
    gs.forEach(function(g){
      var n=0,t=0;skMat.forEach(function(m){if(m&&!m.archived&&m.gid===g.id){n++;t+=mp[m.id];}});
      h+='<div class="ledfold" data-id="'+esc(g.id)+'"><button type="button" class="fopen" data-act="grp">📁 '+esc(g.name)+' <small>('+n+' مادة — '+fmoney(t)+' م)</small></button><button type="button" class="fren" data-act="grpren" aria-label="تعديل الاسم">✎</button><button type="button" class="ledx" data-act="grpdel" aria-label="حذف المجموعة">✕</button></div>';
    });
    return h+'</div>';
  }
  function skMatRow(m,mp,sg){
    var st=mp[m.id],g=skGrpBy(m.gid);
    return '<div class="ledfold"><button type="button" class="fopen" data-act="mat" data-id="'+esc(m.id)+'">'+(skIsLow(m,mp)?'⚠️ ':'')+esc(m.name)+(m.num?'/'+esc(m.num):'')+' — <b>'+(m.external?'طلب خارجي — خارج المخزون':fmoney(st)+' م')+'</b><br><small>مستودع '+esc(String(m.warehouse||"1"))+' | جملة '+(fnum(m.ws)?skInvoiceCash(m.ws):'—')+' | مفرق '+(fnum(m.rt)?skInvoiceCash(m.rt):'—')+(sg&&g?' | 📁 '+esc(g.name):'')+'</small></button></div>';
  }
  function skSearch(q){
    var res=document.getElementById("skRes"),gl=document.getElementById("skGL");if(!res||!gl)return;
    q=skSearchNorm(q);
    if(!q){res.innerHTML="";gl.hidden=false;return;}
    var mp=skStockMap(),hits=skMat.filter(function(m){return m&&!m.archived&&(skSearchNorm(m.name).indexOf(q)>-1||skSearchNorm(m.num).indexOf(q)>-1);}).sort(skByName);
    gl.hidden=true;
    res.innerHTML=hits.length?hits.map(function(m){return skMatRow(m,mp,true);}).join(""):'<p style="color:var(--mute)">لا توجد مادة بهذا الاسم أو الرقم.</p>';
    skBindActions(res);
  }
  function skHtmlMats(gid){
    var g=skGrpBy(gid);if(!g)return skHtmlGroups();
    var mp=skStockMap(),rows=skMat.filter(function(m){return m&&!m.archived&&String(m.gid)===String(gid);}).sort(skByName),t=0;
    rows.forEach(function(m){t+=mp[m.id];});
    return skTop("📁 "+esc(g.name))
      +'<div class="bar noprint" style="margin-bottom:8px"><button type="button" class="primary" data-act="matnew">+ مادة جديدة</button></div>'
      +(rows.length?rows.map(function(m){return skMatRow(m,mp,false);}).join(""):'<p style="color:var(--mute)">لا توجد مواد في هذه المجموعة بعد.</p>')
      +'<div style="margin-top:10px;font-weight:700">عدد المواد: '+rows.length+' — مجموع الأمتار: '+fmoney(t)+' م</div>';
  }

  /* ---------- warehouse: one material ---------- */
  function skHtmlMat(a){
    a=a||{};
    var m=a.id?skMatBy(a.id):null,isNew=!m;
    if(!m)m={gid:a.gid||(skGrp[0]&&skGrp[0].id)||"",name:"",num:"",open:"",buy:"",ws:"",rt:"",min:""};
    var h=skTop(isNew?"➕ مادة جديدة":"✏️ "+esc(m.name));
    h+='<section class="job"><div class="fgrid">'
      +skF("mName","اسم المادة",m.name,{full:1,ph:"مثال: بالمن 1"})
      +skF("mNum","رقم المادة",m.num)
      +'<div><label for="mWarehouse">رقم المستودع</label><select id="mWarehouse"><option value="1"'+(String(m.warehouse||"1")==="1"?" selected":"")+'>1</option><option value="2"'+(String(m.warehouse||"1")==="2"?" selected":"")+'>2</option><option value="3"'+(String(m.warehouse||"1")==="3"?" selected":"")+'>3</option></select></div>'
      +'<div><label for="mGrp">المجموعة</label><select id="mGrp">'+skGrp.slice().sort(skByName).map(function(g){return '<option value="'+esc(g.id)+'"'+(String(g.id)===String(m.gid)?' selected':'')+'>'+esc(g.name)+'</option>';}).join("")+'</select></div>'
      +(isNew?skF("mOpen","الكمية الموجودة الآن (م)",m.open,{t:"number",im:"decimal"}):'<div class="full"><label>الرولات</label>'+(m.rolls||[]).filter(function(r){return r&&!r.archived;}).map(function(r){return '<div class="kv"><span>'+esc(r.name||"رول")+' — مستودع '+esc(String(r.warehouse||m.warehouse||"1"))+' <button type="button" data-act="rollwh" data-rid="'+esc(r.id)+'" style="min-height:30px;padding:2px 8px">تغيير</button> <button type="button" class="del" data-act="rolldel" data-rid="'+esc(r.id)+'" style="min-height:30px;padding:2px 8px">أرشفة الرول</button></span><b>'+fmoney(skRollStockMap()[m.id+"|"+r.id]||0)+' م</b></div>';}).join("")+'</div>')
      +skPriceF("mBuy","سعر الشراء / متر",m.buy)
      +skPriceF("mWs","سعر البيع جملة / متر",m.ws)
      +skPriceF("mRt","سعر البيع مفرق / متر",m.rt)
      +'<div class="full"><small style="color:var(--mute)">أدخل أسعار المواد. سعر الصرف الحالي: 1 = '+fmoney(skRate())+' ليرة سورية جديدة. ستظهر الأسعار والفواتير بالليرة السورية الجديدة.</small></div>'
      +skF("mMin","تنبيه عند نزول الرصيد إلى (م)",m.min,{t:"number",im:"decimal"})
      +'</div>';
    if(!isNew&&!m.external)h+='<div class="calc">الرصيد الحالي: <b>'+fmoney(skStockMap()[m.id])+' م</b></div>';
    if(!isNew&&m.external)h+='<div class="calc">مادة طلب خارجي — لا تُدار كميتها ضمن المستودع.</div>';
    h+='<div class="bar" style="margin-top:10px"><button type="button" class="primary" data-act="matsave">💾 حفظ</button></div>';
    if(!isNew&&!m.external)h+='<div class="bar" style="margin-top:8px"><button type="button" data-act="in">➕ إضافة رول جديد</button><button type="button" data-act="out">➖ إخراج / تالف</button><button type="button" data-act="adj">⚖️ جرد وتصحيح</button><button type="button" data-act="log">📜 سجل الحركة</button></div>';
    if(!isNew)h+='<div class="bar" style="margin-top:8px"><button type="button" class="del" data-act="matdel">أرشفة المادة</button></div>';
    return h+'</section>';
  }
  function skMatSave(){
    var a=skArg||{},m=a.id?skMatBy(a.id):null,g=function(i){return document.getElementById(i);};
    var name=g("mName").value.trim();if(!name){alert("اكتب اسم المادة");return;}if(invNorm(name)==="بالمن1")name="بالمن 1";
    var gid=g("mGrp")?g("mGrp").value:"";if(!gid&&a.gid)gid=a.gid;if(!gid||!skGrpBy(gid)){alert("تعذر تحديد المجموعة. ارجع إلى مجموعات المستودع وتأكد من وجود مجموعة ثم حاول مجدداً.");return;}
    var o={gid:gid,name:name,num:g("mNum").value.trim(),warehouse:g("mWarehouse").value,open:g("mOpen")?g("mOpen").value:(m?String(m.open||""):""),buy:skReadPriceUsd("mBuy"),ws:skReadPriceUsd("mWs"),rt:skReadPriceUsd("mRt"),min:g("mMin").value},bad=false;
    ["open","buy","ws","rt","min"].forEach(function(k){if(o[k]!==""&&fnum(o[k])<0)bad=true;});
    if(bad){alert("القيم يجب ألا تكون سالبة");return;}
    if(m){
      var staged=Object.assign({},m,o);
      if(typeof window.__ksStockMetadataAtomic!=="function"){alert("المزامنة الآمنة لبيانات المادة غير جاهزة؛ لم يتم اعتماد التعديل.");return;}
      window.__ksStockMetadataAtomic(staged).then(function(){
        for(var k in o)m[k]=o[k];
        try{ledSave(LED.stk);}catch(e){alert("تم حفظ بيانات المادة سحابياً، لكن تعذّر تحديث النسخة المحلية. أعد تحميل التطبيق بعد اكتمال المزامنة.");return;}
        stkGo("mats",gid);alert("تم حفظ تعديلات المادة ومزامنتها بأمان.");
      }).catch(function(e){alert("لم يتم حفظ تعديل المادة؛ بقيت البيانات كما هي. "+String((e&&e.message)||e));});
      return;
    }
    o.id=ledNewId();
    o.gid=String(gid);
    var opening=fnum(o.open),rid="r"+o.id,movement=null;
    /* The canonical ledger owns opening stock: keep the roll opening field at zero
       and represent a positive opening quantity as one atomic inbound movement. */
    o.rolls=[{id:rid,name:"رول 1",open:"0",warehouse:String(o.warehouse||"1"),buy:String(o.buy||"")}];
    var savePromise;
    if(opening>0){
      if(typeof window.__ksMovementAtomic!=="function"){alert("الحفظ السحابي الذري غير جاهز؛ لم تتم إضافة المادة أو رصيدها.");return;}
      movement={id:ledNewId(),mid:o.id,rid:rid,t:"in",q:String(opening),ts:Date.now(),d:ftoday(),note:"رصيد افتتاحي — إنشاء مادة"};
      savePromise=window.__ksMovementAtomic({materialId:o.id,rollId:rid,record:movement,materialRecord:o});
    }else{
      if(typeof window.__ksStockMetadataAtomic!=="function"){alert("المزامنة الآمنة غير جاهزة؛ لم تتم إضافة المادة.");return;}
      savePromise=window.__ksStockMetadataAtomic(o);
    }
    Promise.resolve(savePromise).then(function(){
      skMat.push(o);
      if(movement)skMov.push(movement);
      try{
        ledSave(LED.stk);
        if(movement)ledSave(LED.mov);
        var stored=JSON.parse(localStorage.getItem(SKM)||"[]");
        var persisted=stored.some(function(x){return x&&String(x.id)===String(o.id)&&String(x.gid)===String(gid);});
        if(!persisted)throw new Error("لم يتم العثور على المادة في البيانات المحلية بعد تأكيد الحفظ السحابي");
        if(movement){
          var storedMov=JSON.parse(localStorage.getItem(SKV)||"[]");
          if(!storedMov.some(function(x){return x&&String(x.id)===String(movement.id);}))throw new Error("لم يتم العثور على حركة الرصيد الافتتاحي محلياً");
        }
      }catch(saveError){
        alert("تم اعتماد المادة سحابياً، لكن تعذّر تحديث النسخة المحلية. أعد تحميل التطبيق بعد اكتمال المزامنة. السبب: "+(saveError&&saveError.message?saveError.message:"تعذر الوصول إلى التخزين"));
        return;
      }
      stkGo("mats",gid);
      alert(opening>0?"تمت إضافة المادة ورصيدها الافتتاحي بحفظ ذري آمن.":"تمت إضافة المادة بحفظ سحابي آمن.");
    }).catch(function(error){
      alert("لم تتم إضافة المادة؛ لم يتغير المخزون. "+String((error&&error.message)||error));
    });
    return;
  }
  function skBlankPurchaseLine(){return {name:"",gid:"",q:"",buy:"",warehouse:"1"};}
  function skNewPurchaseDraft(){return {supplier:"",no:"",d:ftoday(),notes:"",lines:[skBlankPurchaseLine()]};}
  function skHtmlPurchase(){
    var d=skPurchaseDraft||skNewPurchaseDraft();
    var rows=d.lines.map(function(l,i){var groupOptions=skGrp.slice().sort(skByName).map(function(gr){return '<option value="'+esc(gr.id)+'"'+(String(l.gid)===String(gr.id)?" selected":"")+'>'+esc(gr.name)+'</option>';}).join("");return '<div class="job" data-pi="'+i+'" style="margin:8px 0"><div class="fgrid">'
      +'<div class="full"><label>المجموعة التي ستُضاف إليها المادة</label><select data-pi="'+i+'" data-pk="gid"><option value="">— اختر المجموعة —</option>'+groupOptions+'</select></div>'
      +'<div class="full"><label>اسم المادة</label><input data-pi="'+i+'" data-pk="name" value="'+esc(l.name)+'" placeholder="اسم المادة"></div>'
      +'<div><label>الكمية (متر)</label><input type="number" min="0" step="any" inputmode="decimal" data-pi="'+i+'" data-pk="q" value="'+esc(l.q)+'"></div>'
      +'<div><label>سعر الشراء للمتر</label><input type="text" inputmode="decimal" data-price-usd="'+esc(l.buy)+'" data-pi="'+i+'" data-pk="buy" value="'+esc(l.buy===""?"":fmoney(skUsdToSyp(l.buy)))+'"><small style="color:var(--mute)">ل.س جديدة</small></div>'
      +'<div><label>رقم المستودع</label><select data-pi="'+i+'" data-pk="warehouse"><option value="1"'+(String(l.warehouse)==="1"?" selected":"")+'>1</option><option value="2"'+(String(l.warehouse)==="2"?" selected":"")+'>2</option><option value="3"'+(String(l.warehouse)==="3"?" selected":"")+'>3</option></select></div>'
      +'<div class="full"><button type="button" class="del" data-act="purchaseremoverow">حذف هذا السطر</button></div></div></div>';}).join("");
    var hist=skPur.slice().sort(function(a,b){return (b.ts||0)-(a.ts||0);}).map(function(p){return '<button type="button" class="job" data-act="purchaseopen" data-id="'+esc(p.id)+'" style="display:block;width:100%;text-align:right;margin:7px 0"><b>فاتورة #'+esc(p.no||"—")+'</b><div>'+esc(p.supplier||"مورد غير محدد")+' · '+esc(p.d||"") +'</div><small>'+(p.lines||[]).length+' مادة · إجمالي '+skInvoiceCash((p.lines||[]).reduce(function(t,x){return t+fnum(x.q)*fnum(x.buy);},0))+'</small></button>';}).join("");
    return skTop("🛒 فاتورة شراء")
      +'<section class="job"><h3>بيانات الفاتورة</h3><div class="fgrid">'
      +'<div class="full"><label>اسم المورد</label><input id="pSupplier" value="'+esc(d.supplier)+'"></div>'
      +'<div><label>رقم الفاتورة</label><input id="pNo" value="'+esc(d.no)+'" placeholder="اختياري"></div>'
      +'<div><label>تاريخ الفاتورة</label><input id="pDate" type="date" value="'+esc(d.d||ftoday())+'"></div>'
      +'<div class="full"><label>ملاحظات</label><textarea id="pNotes">'+esc(d.notes)+'</textarea></div></div></section>'
      +'<h3>مواد الفاتورة</h3>'+rows
      +'<div class="bar"><button type="button" data-act="purchaseaddrow">＋ إضافة مادة</button><button type="button" class="primary" data-act="purchasesave">💾 حفظ الفاتورة وإدخال المواد للمخزون</button></div>'
      +'<section class="job"><h3>فواتير الشراء السابقة</h3>'+(hist||'<p style="color:var(--mute)">لا توجد فواتير شراء مسجلة بعد.</p>')+'</section>';
  }
  function skHtmlPurchaseView(id){
    var p=skById(skPur,id);if(!p)return skTop("فاتورة الشراء")+'<p>لم يتم العثور على الفاتورة.</p>';
    var total=0,rows=(p.lines||[]).map(function(l){var v=fnum(l.q)*fnum(l.buy),gr=skGrpBy(l.gid);total+=v;return '<div class="kv"><span>'+esc(l.name)+' — '+esc(l.groupName||(gr&&gr.name)||"مواد خارجية")+' · '+fmoney(l.q)+' م × '+skInvoiceCash(l.buy)+'</span><b>'+skInvoiceCash(v)+'</b></div>';}).join("");
    return skTop("فاتورة شراء #"+esc(p.no||"—"))+'<section class="job"><div class="kv"><span>المورد</span><b>'+esc(p.supplier||"—")+'</b></div><div class="kv"><span>التاريخ</span><b>'+esc(p.d||"—")+'</b></div>'+rows+'<div class="tot">الإجمالي: '+skInvoiceCash(total)+'</div><p>'+esc(p.notes||"")+'</p><button type="button" class="primary" data-act="purchaseprint">🖨 طباعة الفاتورة</button></section>';
  }
  function skPurchaseSaveLegacy(){
    var d=skPurchaseDraft||skNewPurchaseDraft(),g=function(id){return document.getElementById(id);};
    d.supplier=(g("pSupplier").value||"").trim();d.no=(g("pNo").value||"").trim();d.d=g("pDate").value||ftoday();d.notes=(g("pNotes").value||"").trim();
    var lines=d.lines.map(function(l){return {name:String(l.name||"").trim(),gid:String(l.gid||""),q:skN(l.q),buy:skN(l.buy),warehouse:String(l.warehouse||"1")};}).filter(function(l){return l.name||l.q||l.buy||l.gid;});
    if(!lines.length){alert("أضف مادة واحدة على الأقل إلى الفاتورة.");return;}
    for(var i=0;i<lines.length;i++){if(!lines[i].name||!skGrpBy(lines[i].gid)||!(lines[i].q>0)||lines[i].buy<0||["1","2","3"].indexOf(lines[i].warehouse)<0){alert("تحقق من اختيار المجموعة واسم المادة والكمية وسعر الشراء ورقم المستودع في جميع الأسطر.");return;}}
    var invNo=d.no||("PUR-"+Date.now()),savedLines=[],now=Date.now();
    lines.forEach(function(l){
      var group=skGrpBy(l.gid);
      var m=skMat.filter(function(x){return !x.external&&String(x.gid)===String(group.id)&&invNorm(x.name)===invNorm(l.name);})[0];
      if(!m){m={id:ledNewId(),gid:String(group.id),name:l.name,num:"",warehouse:l.warehouse,open:"0",buy:String(l.buy),ws:"",rt:"",min:"",rolls:[]};skMat.push(m);}
      else m.buy=String(l.buy);
      m.rolls=Array.isArray(m.rolls)?m.rolls:[];
      var rid="r"+ledNewId();m.rolls.push({id:rid,name:"رول "+(m.rolls.length+1),open:"0",warehouse:l.warehouse,buy:String(l.buy)});
      skMov.push({id:ledNewId(),mid:m.id,rid:rid,t:"in",q:String(l.q),ts:now,d:d.d,note:"فاتورة شراء #"+invNo+(d.supplier?" — "+d.supplier:"")});
      savedLines.push({mid:m.id,rid:rid,gid:String(group.id),groupName:group.name,name:l.name,q:String(l.q),buy:String(l.buy),warehouse:l.warehouse});
    });
    var p={id:ledNewId(),no:invNo,supplier:d.supplier,d:d.d,notes:d.notes,ts:now,lines:savedLines};
    skPur.push(p);
    try{ledSave(LED.stk);ledSave(LED.mov);ledSave(LED.pur);}
    catch(e){alert("حدث خطأ أثناء حفظ الفاتورة. تحقق من التخزين قبل إعادة المحاولة.");return;}
    skPurchaseDraft=skNewPurchaseDraft();stkGo("purchaseview",{id:p.id});alert("تم حفظ فاتورة الشراء وإضافة "+savedLines.length+" رول إلى المجموعات التي اخترتها.");
  }
  function skPurchaseSave(){
    if(window.KHUSHFA_STOCK_LEDGER_CUTOVER!==true){skPurchaseSaveLegacy();return;}
    if(skPurchaseSave.busy)return;
    var d=skPurchaseDraft||skNewPurchaseDraft(),g=function(id){return document.getElementById(id);};
    d.supplier=(g("pSupplier").value||"").trim();d.no=(g("pNo").value||"").trim();d.d=g("pDate").value||ftoday();d.notes=(g("pNotes").value||"").trim();
    var lines=d.lines.map(function(l){return {name:String(l.name||"").trim(),gid:String(l.gid||""),q:skN(l.q),buy:skN(l.buy),warehouse:String(l.warehouse||"1")};}).filter(function(l){return l.name||l.q||l.buy||l.gid;});
    if(!lines.length){alert("أضف مادة واحدة على الأقل إلى الفاتورة.");return;}
    for(var i=0;i<lines.length;i++){if(!lines[i].name||!skGrpBy(lines[i].gid)||!(lines[i].q>0)||lines[i].buy<0||["1","2","3"].indexOf(lines[i].warehouse)<0){alert("تحقق من اختيار المجموعة واسم المادة والكمية وسعر الشراء ورقم المستودع في جميع الأسطر.");return;}}
    if(typeof window.__ksPurchaseAtomic!=="function"){alert("المزامنة الآمنة غير جاهزة. لم يتم حفظ الفاتورة أو تغيير المخزون.");return;}
    var nextMat=JSON.parse(JSON.stringify(skMat)),nextMov=JSON.parse(JSON.stringify(skMov)),nextPur=JSON.parse(JSON.stringify(skPur));
    var invNo=d.no||("PUR-"+Date.now()),savedLines=[],now=Date.now(),touched={},movementWrites=[];
    lines.forEach(function(l){
      var group=skGrpBy(l.gid);
      var m=nextMat.filter(function(x){return !x.external&&!x.archived&&String(x.gid)===String(group.id)&&invNorm(x.name)===invNorm(l.name);})[0];
      if(!m){m={id:ledNewId(),gid:String(group.id),name:l.name,num:"",warehouse:l.warehouse,open:"0",buy:String(l.buy),ws:"",rt:"",min:"",rolls:[]};nextMat.push(m);}
      else m.buy=String(l.buy);
      m.rolls=Array.isArray(m.rolls)?m.rolls:[];
      var rid="r"+ledNewId();m.rolls.push({id:rid,name:"رول "+(m.rolls.length+1),open:"0",warehouse:l.warehouse,buy:String(l.buy)});
      var movement={id:ledNewId(),mid:m.id,rid:rid,t:"in",q:String(l.q),ts:now,d:d.d,note:"فاتورة شراء #"+invNo+(d.supplier?" — "+d.supplier:"")};
      nextMov.push(movement);movementWrites.push({collection:"mov",id:movement.id,record:movement});
      touched[String(m.id)]=m;
      savedLines.push({mid:m.id,rid:rid,gid:String(group.id),groupName:group.name,name:l.name,q:String(l.q),buy:String(l.buy),warehouse:l.warehouse});
    });
    var p={id:ledNewId(),no:invNo,supplier:d.supplier,d:d.d,notes:d.notes,ts:now,lines:savedLines};nextPur.push(p);
    var legacyWrites=Object.keys(touched).map(function(id){return {collection:"stk",id:id,record:touched[id]};}).concat(movementWrites,[{collection:"pur",id:p.id,record:p}]);
    var invoice={id:p.id,no:p.no,supplier:p.supplier,d:p.d,notes:p.notes,lines:savedLines.map(function(l){return {mid:l.mid,rid:l.rid,q:l.q,buy:l.buy,warehouse:l.warehouse};}),legacyWrites:legacyWrites};
    skPurchaseSave.busy=true;
    window.__ksPurchaseAtomic(invoice).then(function(){
      skMat.splice.apply(skMat,[0,skMat.length].concat(nextMat));
      skMov.splice.apply(skMov,[0,skMov.length].concat(nextMov));
      skPur.splice.apply(skPur,[0,skPur.length].concat(nextPur));
      try{localStorage.setItem(LED.stk.key,JSON.stringify(skMat));localStorage.setItem(LED.mov.key,JSON.stringify(skMov));localStorage.setItem(LED.pur.key,JSON.stringify(skPur));}
      catch(e){alert("تم حفظ الفاتورة سحابياً، لكن تعذّر تحديث التخزين المحلي. أعد تحميل التطبيق بعد التأكد من اكتمال المزامنة.");}
      if(window.__ks)window.__ks();
      skPurchaseDraft=skNewPurchaseDraft();stkGo("purchaseview",{id:p.id});alert("تم حفظ فاتورة الشراء ذرياً وإضافة "+savedLines.length+" رول.");
    }).catch(function(e){
      var code=e&&e.code||e&&e.message||"unknown";
      alert("لم تُحفظ فاتورة الشراء ولم يتغير المخزون. سبب الرفض: "+code);
    }).finally(function(){skPurchaseSave.busy=false;});
  }
  // Stock out and adjustments must fail closed unless the atomic ledger bridge is ready.
  // Regression guard: never fall back to local-only stock movement writes.
  // Keep the original and isolated preview behavior byte-for-byte aligned.
  // Do not permit a local-only fallback for stock-changing operations.
  function skAddMov(mid,t,q,note,rid){
    var movement={id:ledNewId(),mid:mid,rid:rid||"",t:t,q:String(q),ts:Date.now(),d:ftoday(),note:note||""};
    if(t==="out"||t==="adj"){
      if(typeof window.__ksMovementAtomic!=="function"){alert("الحفظ الذري للمخزون غير جاهز؛ لم يتم تسجيل الحركة ولم يتغير الرصيد.");return;}
      window.__ksMovementAtomic({materialId:mid,rollId:rid,record:movement}).then(function(){skMov.push(movement);ledSave(LED.mov);skRender();if(typeof window.__ks==="function")window.__ks();}).catch(function(e){alert("لم يتم حفظ حركة المخزون؛ لم يتغير الرصيد. "+String((e&&e.message)||e));});
      return;
    }
    skMov.push(movement);ledSave(LED.mov);
  }
  function skIn(m){
    var a=prompt("كم متراً في الرول الجديد من «"+m.name+"»؟","");if(a===null)return;
    var q=skN(a);if(!(q>0)){alert("اكتب عدد أمتار أكبر من صفر");return;}
    var p=prompt("سعر الشراء الجديد للمتر — اتركه كما هو إذا لم يتغيّر",m.buy||"");
    var rollBuy=fnum(m.buy);
    if(p!==null&&skN(p)>0)rollBuy=skN(p);
    var wh=prompt("في أي مستودع تريد وضع الرول الجديد؟ أدخل 1 أو 2 أو 3",String(m.warehouse||"1"));if(wh===null)return;wh=String(wh).trim();if(["1","2","3"].indexOf(wh)<0){alert("رقم المستودع يجب أن يكون 1 أو 2 أو 3");return;}
    if(typeof window.__ksMovementAtomic!=="function"){alert("الحفظ الذري للمخزون غير متاح حالياً؛ لم يتم إنشاء الرول.");return;}
    var rid="r"+ledNewId(),rolls=Array.isArray(m.rolls)?m.rolls.slice():[];
    var newRoll={id:rid,name:"رول "+(rolls.length+1),open:"0",warehouse:wh,buy:String(rollBuy)};
    var staged=Object.assign({},m,{buy:String(rollBuy),rolls:rolls.concat([newRoll])});
    var movement={id:ledNewId(),mid:m.id,rid:rid,t:"in",q:String(q),ts:Date.now(),d:ftoday(),note:"وارد — رول جديد"};
    window.__ksMovementAtomic({materialId:m.id,rollId:rid,record:movement,materialRecord:staged}).then(function(){
      m.buy=staged.buy;m.rolls=staged.rolls;
      ledSave(LED.stk);skMov.push(movement);ledSave(LED.mov);skRender();
      if(typeof window.__ks==="function")window.__ks();
    }).catch(function(e){alert("لم يتم إنشاء الرول أو حفظ الوارد؛ بقي المخزون كما هو. "+String((e&&e.message)||e));});
  }
  function skOut(m){
    var a=prompt("كم متراً تريد إخراجه من «"+m.name+"»؟ (تالف، عيّنة، استعمال داخلي…)","");if(a===null)return;
    var q=skN(a);if(!(q>0)){alert("اكتب عدد أمتار أكبر من صفر");return;}
    var rp=skRollStockMap(),rolls=(m.rolls||[]).filter(function(r){return r&&!r.archived;}).map(function(r){return {r:r,q:Math.max(0,rp[m.id+"|"+r.id]||0)};}).filter(function(x){return x.q>0;});
    var menu=rolls.map(function(x,i){return (i+1)+" — "+x.r.name+" — "+fmoney(x.q)+" م";}).join("\n");if(!rolls.length){alert("لا توجد رولات متاحة.");return;}
    var pick=prompt("اختر الرول للإخراج:\n"+menu,"1");if(pick===null)return;var chosen=rolls[parseInt(pick,10)-1];if(!chosen){alert("اختيار غير صحيح");return;}
    if(q>chosen.q+0.0001){alert("المتوفر في هذا الرول "+fmoney(chosen.q)+" م فقط.");return;}
    var why=prompt("السبب (اختياري)","");skAddMov(m.id,"out",q,(why||"").trim()||"إخراج",chosen.r.id);skRender();
  }
  function skAdj(m){
    var rp=skRollStockMap(),rolls=(m.rolls||[]).filter(function(r){return r&&!r.archived;}).map(function(r){return {r:r,q:Math.max(0,rp[m.id+"|"+r.id]||0)};});
    var menu=rolls.map(function(x,i){return (i+1)+" — "+x.r.name+" — "+fmoney(x.q)+" م";}).join("\n");
    var pick=prompt("اختر الرول الذي تريد جرده:\n"+menu,"1");if(pick===null)return;var chosen=rolls[parseInt(pick,10)-1];if(!chosen){alert("اختيار غير صحيح");return;}
    var a=prompt("الكمية الفعلية في "+chosen.r.name+" (م)\nالرصيد في التطبيق: "+fmoney(chosen.q)+" م","");if(a===null||String(a).trim()==="")return;
    var act=skN(a);if(act<0){alert("الكمية لا يمكن أن تكون سالبة");return;}
    var d=r2(act-chosen.q);if(d===0){alert("الكمية مطابقة، لا حاجة لتصحيح.");return;}
    skAddMov(m.id,"adj",d,"جرد: الفعلي "+fmoney(act)+" م",chosen.r.id);skRender();
  }
  function skRollDel(m,rid){
    if(!m||!rid)return;
    var rolls=Array.isArray(m.rolls)?m.rolls:[],roll=rolls.filter(function(r){return r&&!r.archived&&String(r.id)===String(rid);})[0];
    if(!roll){alert("لم يتم العثور على رول نشط.");return;}
    var balance=skRollStockMap()[m.id+"|"+rid]||0;
    if(Math.abs(fnum(balance))>0.0001){alert("لا يمكن أرشفة رول يحتوي على رصيد ("+fmoney(balance)+" م). صفّر رصيده بالجرد أولاً.");return;}
    var saleHistory=skSal.filter(function(s){return (s.lines||[]).some(function(l){return String(l.mid)===String(m.id)&&String(l.rid)===String(rid);});});
    var active=saleHistory.filter(function(s){return !s.void;}),voided=saleHistory.filter(function(s){return !!s.void;});
    var historyWarning=saleHistory.length
      ?"تنبيه مهم: توجد "+saleHistory.length+" فاتورة مرتبطة بهذا الرول (فعالة: "+active.length+"، ملغاة: "+voided.length+"). ستبقى الفواتير محفوظة وقابلة للمراجعة، لكن بعد الأرشفة لن يمكن إلغاء الفواتير الفعالة المرتبطة به أو استعادة الفواتير الملغاة؛ لأن ذلك يتطلب إعادة حركة مخزون إلى رول مؤرشف."
      :"لا توجد فواتير بيع مرتبطة بهذا الرول.";
    twoStep("أرشفة "+(roll.name||"هذا الرول")+"؟\n"+historyWarning,
      "سيتم التحقق من رصيد الرول سحابياً ثم إخفاؤه من الرولات النشطة. لن تُحذف الفواتير أو حركات المخزون التاريخية. "+(saleHistory.length?"تأكيدك يعني قبول منع إلغاء/استعادة الفواتير المرتبطة بهذا الرول بعد الأرشفة. ":"")+"تبقى المادة نفسها نشطة ويمكن إضافة رول جديد لاحقاً.",
      function(){
        if(typeof window.__ksArchiveRollAtomic!=="function"){alert("الأرشفة السحابية الآمنة غير جاهزة؛ لم يتم تغيير الرول.");return;}
        var staged=Object.assign({},m,{rolls:rolls.map(function(item){return Object.assign({},item);})});
        window.__ksArchiveRollAtomic(staged,rid).then(function(result){
          var saved=(result.record.rolls||[]).filter(function(item){return String(item.id)===String(rid);})[0];
          if(!saved)throw new Error("تعذر استعادة بيانات الرول المؤرشف");
          Object.assign(roll,saved);
          ledSave(LED.stk);skRender();
          alert("تمت أرشفة الرول سحابياً مع الاحتفاظ بسجل حركاته وفواتيره.");
        }).catch(function(error){alert("لم تتم أرشفة الرول؛ بقيت البيانات كما هي. "+String((error&&error.message)||error));});
      },"تأكيد أرشفة الرول");
  }
  function skMatDel(m){
    if(!m||m.archived===true){alert("المادة مؤرشفة مسبقاً أو غير موجودة.");return;}
    var rolls=(Array.isArray(m.rolls)?m.rolls:[]).filter(function(r){return r&&r.archived!==true;});
    if(!rolls.length){alert("لا توجد رولات نشطة لأرشفتها.");return;}
    var linked=skSal.filter(function(s){return (s.lines||[]).some(function(l){return String(l.mid)===String(m.id);});});
    var active=linked.filter(function(s){return !s.void;}),voided=linked.filter(function(s){return !!s.void;});
    var warning="عدد الرولات النشطة: "+rolls.length+".\nالفواتير المرتبطة: "+linked.length+" (فعالة: "+active.length+"، ملغاة: "+voided.length+").";
    twoStep("أرشفة المادة «"+(m.name||m.id)+"»؟\n"+warning,
      "لن تتم الأرشفة إلا إذا تحققت الخدمة السحابية من أن رصيد كل رول نشط يساوي صفراً. ستبقى المادة والرولات والفواتير والحركات التاريخية محفوظة، وستُمنع أي إضافة أو حركة أو عملية بيع أو شراء لاحقة عليها. كما لن يمكن إلغاء أو استعادة الفواتير المرتبطة بعد الأرشفة.",
      function(){
        if(typeof window.__ksArchiveMaterialAtomic!=="function"){alert("أرشفة المادة السحابية غير جاهزة؛ لم تتغير البيانات.");return;}
        var staged=Object.assign({},m,{rolls:(m.rolls||[]).map(function(r){return Object.assign({},r);})});
        window.__ksArchiveMaterialAtomic(staged).then(function(result){
          Object.assign(m,result.record);
          ledSave(LED.stk);skRender();
          alert("تمت أرشفة المادة ورولاتها سحابياً مع الاحتفاظ بالسجل التاريخي.");
        }).catch(function(error){alert("لم تتم أرشفة المادة؛ بقيت البيانات كما هي. "+String((error&&error.message)||error));});
      },"تأكيد أرشفة المادة");
  }
  function skHtmlLog(mid){
    var m=mid?skMatBy(mid):null;if(!m)return skHtmlGroups();
    var ev=[{ts:0,d:"",lab:"رصيد افتتاحي",q:fnum(m.open)}];
    skMov.forEach(function(v){if(v.mid!==mid)return;var n=fnum(v.q),r=(m.rolls||[]).filter(function(x){return x.id===v.rid;})[0];ev.push({ts:v.ts||0,d:v.d||"",lab:(v.t==="in"?"وارد":v.t==="out"?"إخراج":"تصحيح جرد")+(r?" — "+r.name:"")+(v.note&&v.note!=="إخراج"?" — "+v.note:""),q:v.t==="out"?-n:n});});
    skSal.forEach(function(s){if(s.void)return;(s.lines||[]).forEach(function(l){if(l.mid===mid){var rr=(m.rolls||[]).filter(function(x){return x.id===l.rid;})[0];ev.push({ts:s.ts||0,d:s.d||"",lab:"بيع"+(rr?" — "+rr.name:"")+" — فاتورة "+s.no+(s.cust?" — "+s.cust:""),q:-fnum(l.q)});}});});
    ev.sort(function(a,b){return a.ts-b.ts;});
    var bal=0;ev.forEach(function(e){bal=r2(bal+e.q);e.b=bal;});
    ev.reverse();
    var h=skTop("📜 "+esc(m.name)+(m.num?'/'+esc(m.num):''));
    h+='<div class="calc" style="margin-bottom:10px">الرصيد الحالي: <b>'+fmoney(bal)+' م</b></div>';
    ev.forEach(function(e){
      h+='<div class="kv"><span>'+esc(e.lab)+'<br><small style="color:var(--mute)">'+esc(e.d)+'</small></span><span style="text-align:end;white-space:nowrap"><b style="color:'+(e.q<0?'var(--danger)':'var(--accent)')+'">'+(e.q>0?'+':'')+fmoney(e.q)+'</b><br><small style="color:var(--mute)">الرصيد '+fmoney(e.b)+'</small></span></div>';
    });
    return h;
  }
  function skImport(){
    var ng=0,nm=0;
    invg.forEach(function(g){if(!skGrpBy("i"+g.id)){skGrp.push({id:"i"+g.id,name:g.name});ng++;}});
    invs.forEach(function(r){
      if(skMatBy("i"+r.id)||!(r.name||r.m)||!invGroupOf(r.gid))return;
      skMat.push({id:"i"+r.id,gid:"i"+r.gid,name:r.name||"مادة",num:"",open:"0",buy:"",ws:"",rt:"",min:"",rolls:[{id:"ri"+r.id,name:"رول 1",open:String(r.m||"0")} ]});nm++;
    });
    ledSave(LED.stkg);ledSave(LED.stk);
    alert("تم استيراد "+ng+" مجموعة و"+nm+" مادة من «جرد مستودع».\nالكمية المستوردة صارت الرصيد الافتتاحي. افتح كل مادة وأدخل أسعارها (الشراء، جملة، مفرق).");
    skRender();
  }

  /* ---------- sales invoice ---------- */
  function skCurrentTime(){var n=new Date();return String(n.getHours()).padStart(2,"0")+":"+String(n.getMinutes()).padStart(2,"0");}
  function skNewDraft(){return {id:null,no:null,d:ftoday(),tm:skCurrentTime(),cust:"",phone:"",kind:"rt",lines:[],disc:"",paid:"",note:"",void:false};}
  function skCustNames(){
    var seen={},out=[];
    skSal.forEach(function(s){if(s.type==="customerPayment")return;var n=(s.cust||"").trim();if(n&&!seen[n]){seen[n]=1;out.push(n);}});
    fabs.forEach(function(f){var n=(f.cust||"").trim();if(n&&!seen[n]){seen[n]=1;out.push(n);}});
    return out.sort();
  }
  function skLineHtml(l,i,mp){
    var m=skMatBy(l.mid),group=!!l.awaitingAllocation,saved=!!(skDraft&&skDraft.id),priceEditing=saved&&skPriceEditMode,external=!!(l.external||(m&&m.external)),rolls=skRollStockMap(skDraft&&skDraft.id),available=m&&l.rid?Math.max(0,rolls[m.id+"|"+l.rid]||0):0;
    var rr=m?(m.rolls||[]).filter(function(r){return r.id===l.rid;})[0]:null;
    var title=m?esc(m.name)+(m.num?'/'+esc(m.num):'')+(external?' — طلب خارجي':(rr?' — '+esc(rr.name)+' — مستودع '+esc(String(rr.warehouse||m.warehouse||"1")):' — اختر الرول')):'مادة محذوفة';
    return '<div class="fitem" data-i="'+i+'"><div class="fitem-h"><span>'+title+'</span>'+(saved?'':'<button type="button" data-act="lndel" aria-label="حذف السطر" style="width:34px;height:34px;min-height:0;padding:0;border-radius:50%;border:1px solid var(--danger);color:var(--danger)">✕</button>')+'</div>'
      +'<div class="fitem-v">'+(external?'مبيع خارجي — لا يُخصم من المستودع':'المتوفر في الرول: <b>'+fmoney(available)+' م</b>')+' <span data-lw style="color:var(--danger);font-weight:700" hidden>⚠️ أكثر من المتوفر</span></div>'
      +'<div><label>الكمية (متر)</label><input data-ln="q" type="text" inputmode="decimal" value="'+esc(l.q)+'" placeholder="أدخل الكمية"'+(saved?' readonly':'')+'></div>'
      +'<div><label>سعر المتر</label><input data-ln="p" data-price-usd="'+esc(l.p)+'" type="text" inputmode="decimal" value="'+esc(l.p)+'" placeholder="'+(m?fmoney(skPrice(m,skDraft.kind)):"")+'"'+(saved&&!priceEditing?' readonly':'')+'><small style="color:var(--mute)">ل.س جديدة</small></div>'
      +'<div class="fitem-v" data-lt></div>'+(group?'<button type="button" class="primary" data-act="alloc" style="width:100%;margin-top:8px">اختيار الرول وتأكيد القص</button>'+skAllocPanel(i):'')+'</div>';
  }
  function skAllocPanel(index){
    if(!skAlloc||skAlloc.index!==index)return "";
    var s=skDraft,l=s&&s.lines[index],m=l&&skMatBy(l.mid);if(!l||!m)return "";
    var mp=skRollStockMap(s.id),used={};
    s.lines.forEach(function(x,i){if(i!==index&&x.mid===l.mid&&x.rid)used[x.rid]=(used[x.rid]||0)+skNum(x.q);});
    (skAlloc.allocated||[]).forEach(function(x){used[x.rid]=(used[x.rid]||0)+skNum(x.q);});
    var opts=(m.rolls||[]).filter(function(r){return r&&!r.archived;}).map(function(r){var av=Math.max(0,r2(skNum(mp[m.id+"|"+r.id])-skNum(used[r.id])));return av>0?'<option value="'+esc(r.id)+'">'+esc(r.name||"رول")+' — مستودع '+esc(String(r.warehouse||m.warehouse||"1"))+' — المتوفر '+fmoney(av)+' م</option>':"";}).join("");
    if(!opts)return '<div class="job" style="margin-top:8px"><b>لا توجد كمية متاحة في أي رول.</b><button type="button" data-act="alloccancel">إلغاء</button></div>';
    var first=(m.rolls||[]).filter(function(r){return r&&!r.archived;}).map(function(r){return {r:r,av:Math.max(0,r2(skNum(mp[m.id+"|"+r.id])-skNum(used[r.id])))};}).filter(function(x){return x.av>0;})[0];
    var defaultQty=first?Math.min(skAlloc.remaining,first.av):0;
    return '<div class="job" style="margin-top:8px"><b>المتبقي من الطلب: '+fmoney(skAlloc.remaining)+' م</b><label style="display:block;margin-top:8px">اختر الرول</label><select data-alloc-rid style="width:100%;min-height:44px">'+opts+'</select><label style="display:block;margin-top:8px">عدد الأمتار من هذا الرول</label><input data-alloc-q type="text" inputmode="decimal" value="'+esc(String(defaultQty))+'" placeholder="مثال: 5.5" style="width:100%;min-height:44px"><div class="bar" style="margin-top:8px"><button type="button" class="primary" data-act="allocstep">تأكيد هذه الكمية</button><button type="button" data-act="alloccancel">إلغاء</button></div></div>';
  }
  function skAllocateDraftLine(index){
    var s=skDraft,l=s&&s.lines[index];if(!l||!l.awaitingAllocation)return;
    var requested=r2(skNum(l.q));
    if(requested<=0){alert("أدخل عدد الأمتار أولاً، مثل 12.5، ثم اضغط اختيار الرول.");return;}
    skAlloc={index:index,remaining:requested,allocated:[]};skRender();
  }
  function skAllocateStep(button){
    if(!skAlloc||!skDraft)return;
    var index=skAlloc.index,l=skDraft.lines[index],panel=button&&button.closest?button.closest('.fitem[data-i]'):null;
    if(!panel)panel=stkView.querySelector('.fitem[data-i="'+index+'"]');
    if(!l||!panel){skAlloc=null;return;}
    var sel=panel.querySelector("[data-alloc-rid]"),qtyEl=panel.querySelector("[data-alloc-q]");
    var rid=sel&&sel.value,qty=r2(skNum(qtyEl&&qtyEl.value));
    if(!rid||qty<=0){alert("اختر رولاً وأدخل كمية أكبر من صفر.");return;}
    var mp=skRollStockMap(skDraft.id),m=skMatBy(l.mid),r=m&&(m.rolls||[]).filter(function(x){return x.id===rid;})[0];
    if(!r||r.archived){alert("هذا الرول مؤرشف أو غير متاح للبيع.");return;}
    var used=0;skDraft.lines.forEach(function(x,i){if(i!==index&&x.mid===l.mid&&x.rid===rid)used+=skNum(x.q);});
    skAlloc.allocated.forEach(function(x){if(x.rid===rid)used+=skNum(x.q);});
    var available=Math.max(0,r2(skNum(mp[m.id+"|"+rid])-used));
    var max=Math.min(skAlloc.remaining,available);
    if(qty>max+0.0001){alert("الكمية تتجاوز المتاح في هذا الرول. الحد الأقصى "+fmoney(max)+" م.");return;}
    skAlloc.allocated.push({mid:m.id,rid:rid,q:String(qty),p:""});
    skAlloc.remaining=r2(skAlloc.remaining-qty);
    if(skAlloc.remaining<=0.0001){
      var done=skAlloc.allocated.slice();skAlloc=null;
      skDraft.lines.splice.apply(skDraft.lines,[index,1].concat(done));skRender();return;
    }
    skRender();
  }
  function skHtmlSale(){
    if(!skDraft)skDraft=skNewDraft();
    var s=skDraft,mp=skStockMap(s.id),saved=!!s.id,priceEditing=saved&&skPriceEditMode;
    var h=skTop(s.id?"🧾 فاتورة رقم "+esc(s.no)+(s.void?" (ملغاة)":""):"🧾 فاتورة بيع جديدة");
    var creditAccounts=skAccountRows().slice().sort(function(a,b){return String(a.name||"").localeCompare(String(b.name||""),"ar");});
    var accountOptions='<option value="">اختر حساب الزبون</option>'+creditAccounts.map(function(a){return '<option value="'+esc(a.name)+'"'+(invNorm(a.name)===invNorm(s.cust)?' selected':'')+'>'+esc(a.name)+(a.phone?' — '+esc(a.phone):'')+'</option>';}).join("");
    if(s.kind==="ws"&&s.cust&&!creditAccounts.some(function(a){return invNorm(a.name)===invNorm(s.cust);}))accountOptions+='<option value="'+esc(s.cust)+'" selected>'+esc(s.cust)+' (اسم محفوظ في الفاتورة)</option>';
    if(s.void)h+='<div class="calc" style="border-color:var(--danger);color:var(--danger)">هذه الفاتورة ملغاة، ولا تُحسب في المبيعات والمستودع.</div>';
    h+='<section class="job">'+(!saved?'<div class="bar" style="margin-bottom:10px"><button type="button" data-act="kind" data-k="rt"'+(s.kind==="rt"?' class="primary"':'')+'>مفرق</button><button type="button" data-act="kind" data-k="ws"'+(s.kind==="ws"?' class="primary"':'')+'>جملة</button></div>':'')
      +'<div class="fgrid"><div class="full"><label>'+(s.kind==="ws"?"اسم الحساب":"اسم الزبون")+'</label>'+(s.kind==="ws"?'<select data-sf="cust" style="width:100%;min-height:44px"'+(saved?' disabled':'')+'>'+accountOptions+'</select>':'<input data-sf="cust" list="skCL" value="'+esc(s.cust)+'"'+(saved?' readonly':'')+'><datalist id="skCL">'+skCustNames().map(function(n){return '<option value="'+esc(n)+'">';}).join("")+'</datalist>')+'</div>'
      +'<div><label>رقم الهاتف</label><input data-sf="phone" type="tel" inputmode="tel" value="'+esc(s.phone)+'"'+(saved?' readonly':'')+'></div>'
      +'<div><label>التاريخ</label><input data-sf="d" type="date" value="'+esc(s.d)+'"'+(saved?' readonly':'')+'></div>'
      +'<div><label>الوقت</label><input data-sf="tm" type="time" value="'+esc(s.tm||"")+'"'+(saved?' readonly':'')+'></div></div></section>';
    h+='<div id="skLines">'+s.lines.map(function(l,i){return skLineHtml(l,i,mp);}).join("")+'</div>';
    if(!saved)h+='<div class="bar noprint" style="margin:8px 0"><button type="button" class="primary" data-act="lnadd">+ مادة من المستودع</button><button type="button" data-act="lnexternal">+ مادة خارجية (Order)</button></div>';
    h+='<section class="job"><div class="fgrid"><div><label>الحسم</label><input data-sf="disc" type="number" inputmode="decimal" step="any" min="0" value="'+esc(s.disc)+'"'+(saved?' readonly':'')+'></div><div><label>المدفوع</label><input data-sf="paid" type="number" inputmode="decimal" step="any" min="0" value="'+esc(s.paid)+'"'+(saved?' readonly':'')+'></div><div class="full"><label>ملاحظات</label><input data-sf="note" value="'+esc(s.note)+'"'+(saved?' readonly':'')+'></div></div><div class="calc" id="skTot"></div><div class="calc" id="skProfit"></div></section>';
    if(!saved)h+='<div class="bar" style="margin-bottom:8px"><button type="button" class="primary" data-act="salesave">💾 حفظ الفاتورة</button></div>';
    else if(!s.void)h+='<div class="bar" style="margin-bottom:8px">'+(priceEditing?'<button type="button" class="primary" data-act="salesave">💾 حفظ تعديل السعر</button><button type="button" data-act="salepricecancel">إلغاء التعديل</button>':'<button type="button" class="primary" data-act="salepriceedit">✏️ تعديل أسعار المواد</button>')+'</div>';
    if(s.id){
      h+='<div class="bar noprint" style="margin-bottom:8px"><button type="button" class="rcptbtn" data-act="saleprint">🖨️ طباعة 80 مم</button><button type="button" class="phonebtn" data-act="salesend">💻 إرسال للابتوب</button></div>';
      h+='<div class="bar noprint">'+(!priceEditing?'<button type="button" data-act="salenew">+ فاتورة جديدة</button>':'')+(!priceEditing?'<button type="button" class="del" data-act="salevoid">'+(s.void?'استعادة الفاتورة':'إلغاء الفاتورة')+'</button>':'')+'</div>';
      if(Array.isArray(s.priceEdits)&&s.priceEdits.length){
        h+='<section class="job"><h3>سجل تعديل الأسعار</h3>'+s.priceEdits.slice().reverse().map(function(e){return '<div class="kv"><span>'+esc(e.item||"مادة")+'<br><small>'+new Date(e.at||0).toLocaleString("ar")+'</small></span><b>'+skInvoiceCash(fnum(e.oldPrice))+' ← '+skInvoiceCash(fnum(e.newPrice))+'</b></div>';}).join("")+'</section>';
      }
    }
    return h;
  }
  function skSaleUpd(){
    var s=skDraft;if(!s||skScreen!=="sale")return;
    var mp=skRollStockMap(s.id),need={};
    s.lines.forEach(function(l){if(!l.awaitingAllocation&&!l.external){var k=l.mid+"|"+(l.rid||"");need[k]=(need[k]||0)+skNum(l.q);}});
    Array.prototype.forEach.call(stkView.querySelectorAll(".fitem[data-i]"),function(el){
      var l=s.lines[+el.getAttribute("data-i")];if(!l)return;
      var p=skLinePrice(l,s.kind),lt=el.querySelector("[data-lt]"),lw=el.querySelector("[data-lw]");
      if(lt)lt.innerHTML=l.awaitingAllocation?'سيتم اختيار الرول بعد إدخال الكمية':('السعر: '+skInvoiceCash(p)+' × '+fmoney(skNum(l.q))+' م = <b>'+skInvoiceCash(r2(skNum(l.q)*p))+'</b>');
      if(lw)lw.hidden=!(need[l.mid+"|"+(l.rid||"")]>(mp[l.mid+"|"+(l.rid||"")]||0)+0.0001);
    });
    var t=skSaleTotals(s),b=document.getElementById("skTot");
    if(b)b.innerHTML='الإجمالي: <b>'+skInvoiceCash(t.gross)+'</b>'+(t.disc?' — الحسم: '+skInvoiceCash(t.disc):'')+' — الصافي: <b>'+skInvoiceCash(t.net)+'</b><br>المتبقي على الزبون: <b>'+skInvoiceCash(t.rem)+'</b>';
    var pb=document.getElementById("skProfit"),pr=skSaleProfit(s);
    if(pb)pb.innerHTML='ربح الفاتورة: <b>'+skUsdCash(pr.value)+'</b>'+(pr.hasExternal?'<br><small>لا يشمل تكلفة المواد الخارجية لعدم تسجيل تكلفة شرائها.</small>':'');
  }
  function skShort(s){
    var mp=skRollStockMap(s.id),need={},bad=[];
    s.lines.forEach(function(l){if(l.external)return;var k=l.mid+"|"+(l.rid||"");need[k]=r2((need[k]||0)+skNum(l.q));});
    Object.keys(need).forEach(function(k){var p=k.split("|"),m=skMatBy(p[0]);if(!m){bad.push("مادة غير موجودة");return;}if(m.external)return;var av=Math.max(0,mp[k]||0);if(need[k]>av+0.0001)bad.push(m.name+" — الرول المحدد: المطلوب "+fmoney(need[k])+" م والمتوفر "+fmoney(av)+" م");});
    return bad;
  }
  function skSaleSave(){
    var s=skDraft;if(!s)return;
    if(s.type==="rollerJob"){alert("عدّل أسعار فاتورة الرول من سجل القياسات المرتبط بها، وليس من شاشة المبيعات.");return;}
    if(s.lines.some(function(l){return l.awaitingAllocation;})){alert("أكمل اختيار الرول أو احذف المادة غير المكتملة أولاً.");return;}
    var lines=s.lines.filter(function(l){return l.mid&&skNum(l.q)>0;});
    if(!lines.length){alert("أضف مادة واحدة على الأقل واكتب عدد الأمتار");return;}
    var bad=skShort({id:s.id,lines:lines});
    if(bad.length){alert("الكمية غير كافية في المستودع:\n"+bad.join("\n"));return;}
    var np=[];lines.forEach(function(l){if(skLinePrice(l,s.kind)<=0){var m=skMatBy(l.mid);np.push(m?m.name:"مادة");}});
    if(np.length&&!confirm("هذه المواد بدون سعر بيع:\n"+np.join("\n")+"\nمتابعة؟"))return;
    var ex=s.id?skSalBy(s.id):null;
    if(ex&&!skPriceEditMode){alert("الفاتورة محفوظة. اضغط «تعديل أسعار المواد» أولاً.");return;}
    var rec={d:s.d||ftoday(),tm:s.tm||(ex?(ex.tm||""):skCurrentTime()),cust:(s.cust||"").trim(),phone:(s.phone||"").trim(),kind:s.kind,currency:"USD",disc:String(r2(skNum(s.disc))),paid:String(r2(skNum(s.paid))),note:s.note||"",void:!!s.void,
      lines:lines.map(function(l){
        var m=skMatBy(l.mid),r=(m.rolls||[]).filter(function(x){return String(x.id)===String(l.rid);})[0];
        var prior=ex&&(ex.lines||[]).filter(function(x){return String(x.mid)===String(l.mid)&&String(x.rid||"")===String(l.rid||"");})[0];
        var cost=(l.c!=null&&l.c!=="")?l.c:(prior&&prior.c!=null&&prior.c!==""?prior.c:(m.external?"":String(r&&r.buy!=null&&r.buy!==""?r.buy:fnum(m.buy))));
        return {mid:l.mid,rid:l.rid||"",name:m.name,num:m.num||"",roll:r?r.name:"",external:!!(l.external||m.external),q:String(skNum(l.q)),p:String(r2(l.p!=null&&l.p!==""?skNum(l.p):skPrice(m,s.kind))),c:cost};
      })};
    if(ex&&skPriceEditMode){
      var edits=[],oldLines=Array.isArray(ex.lines)?ex.lines:[];
      rec.lines.forEach(function(line,index){
        var old=oldLines[index],before=old?skLinePrice(old,ex.kind):0,after=fnum(line.p);
        if(Math.abs(r2(after-before))>0.0001)edits.push({lineIndex:index,item:line.name||"مادة",oldPrice:String(before),newPrice:String(after),at:Date.now()});
      });
      if(!edits.length){alert("لم يتم تغيير أي سعر في الفاتورة.");return;}
      rec.priceEdits=(Array.isArray(ex.priceEdits)?ex.priceEdits:[]).concat(edits);
    }
    if(ex){rec.id=String(ex.id);rec.no=ex.no;rec.ts=ex.ts;}else{rec.id=ledNewId();rec.no=skNextNo();rec.ts=Date.now();}
    var invoiceId=String(ex?ex.id:rec.id),action=ex?"edit":"create";
    if(typeof window.__ksSaleAtomic!=="function"){alert("الحفظ السحابي الذري للبيع غير جاهز؛ لم تُحفظ الفاتورة ولم تتغير الكميات.");return;}
    window.__ksSaleAtomic({action:action,invoice:rec}).then(function(){
      var target=ex||rec;
      if(ex){for(var k in rec)ex[k]=rec[k];}
      else{skSal.push(rec);ex=rec;}
      ledSave(LED.sal);
      var localWriteOk=false;
      try{var storedSales=JSON.parse(localStorage.getItem(SKS)||"[]"),storedInvoice=storedSales.filter(function(x){return x&&String(x.id)===invoiceId;})[0];localWriteOk=!!storedInvoice&&JSON.stringify(storedInvoice)===JSON.stringify(target);}catch(storageError){localWriteOk=false;}
      if(!localWriteOk){
        alert("تم حفظ الفاتورة في السحابة، لكن تعذّر تأكيد حفظها محلياً. لا تكرر عملية البيع؛ أعد تحميل التطبيق وتحقق من الفاتورة.");
        return;
      }
      skPriceEditMode=false;skDraft=JSON.parse(JSON.stringify(ex));skRender();
      alert("تم حفظ الفاتورة رقم "+ex.no+" وتأكيدها في السحابة.");
      if(typeof window.__ks==="function")window.__ks();
    }).catch(function(error){
      alert("لم يتم اعتماد الفاتورة؛ لم تتغير كميات المخزون. السبب: "+String((error&&error.message)||error));
    });
  }
  function skSaleVoid(){
    var s=skDraft,ex=s&&s.id?skSalBy(s.id):null;if(!ex)return;
    if(ex.type==="rollerJob"){alert("إلغاء فاتورة الرول يتم من سجل القياسات المرتبط بها.");return;}
    if(skPriceEditMode){alert("احفظ تعديل السعر أو ألغِ وضع التعديل أولاً.");return;}
    var restoring=!!ex.void;
    if(restoring){
      var bad=skShort({id:ex.id,lines:ex.lines});
      if(bad.length){alert("لا يمكن استعادة الفاتورة، الكمية غير كافية:\\n"+bad.join("\\n"));return;}
    }else if(!confirm("هل تريد إلغاء الفاتورة؟\\nستعود الأمتار إلى المستودع بعد تأكيد العملية السحابية."))return;
    if(typeof window.__ksSaleAtomic!=="function"){alert("الحفظ السحابي الذري غير جاهز؛ لم تتغير الفاتورة أو الكميات.");return;}
    var next=JSON.parse(JSON.stringify(ex));next.void=!restoring;
    window.__ksSaleAtomic({action:"state",invoice:next}).then(function(){
      ex.void=next.void;ledSave(LED.sal);skDraft=JSON.parse(JSON.stringify(ex));skRender();
      if(typeof window.__ks==="function")window.__ks();
    }).catch(function(error){
      alert("لم يتم تغيير حالة الفاتورة أو المخزون. السبب: "+String((error&&error.message)||error));
    });
  }
  function skSaleSlip(s){
    var t=skSaleTotals(s);
    var items=s.lines.map(function(l){var p=skLinePrice(l,s.kind);return {t:(l.name||"مادة")+(l.num?" (رقم "+l.num+")":"")+(l.roll?" — "+l.roll:""),s:fmoney(fnum(l.q))+" م × "+skInvoiceCash(p),v:skInvoiceCash(r2(fnum(l.q)*p))};});
    var tot=[["الإجمالي",skInvoiceCash(t.gross),t.disc?"":"rb"]];
    if(t.disc){tot.push(["الحسم",skInvoiceCash(t.disc)]);tot.push(["الصافي",skInvoiceCash(t.net),"rb"]);}
    if(t.paid)tot.push(["المدفوع",skInvoiceCash(t.paid)]);
    tot.push(["المتبقي",skInvoiceCash(t.rem),"rb"]);
    return {title:"فاتورة بيع",kind:skKindName(s.kind),name:s.cust,phone:s.phone,addr:"",date:s.d,items:items,tot:tot,note:["رقم الفاتورة",String(s.no),"وقت الفاتورة",s.tm||""]};
  }
  function skAddExternalLine(){
    var name="";
    while(true){
      var entered=prompt("Enter external item name in English:","");
      if(entered===null)return;
      entered=entered.trim();
      if(!entered)return;
      if(/^[A-Za-z0-9 ._()'&/-]+$/.test(entered)){name=entered;break;}
      alert("Please enter the item name using English letters only.");
    }
    var num=prompt("Enter item number (English digits 0-9):","");
    if(num===null)return;
    num=String(num).trim().replace(/[٠-٩۰-۹]/g,function(d){
      var a="٠١٢٣٤٥٦٧٨٩",p="۰۱۲۳۴۵۶۷۸۹",i=a.indexOf(d);
      return String(i>=0?i:p.indexOf(d));
    });
    var group=skGrp.filter(function(g){return String(g.name||"").trim().toLowerCase()==="order";})[0];
    if(!group){group={id:ledNewId(),name:"Order"};skGrp.push(group);ledSave(LED.stkg);}
    var m=skMat.filter(function(x){
      return x.gid===group.id&&x.external&&invNorm(x.name)===invNorm(name)&&String(x.num||"").trim()===num;
    })[0];
    if(!m){m={id:ledNewId(),gid:group.id,name:name,num:num,open:"0",buy:"",ws:"",rt:"",min:"0",rolls:[],external:true};skMat.push(m);ledSave(LED.stk);}
    skDraft.lines.push({mid:m.id,rid:"",q:"",p:"",c:"",external:true});skRender();
  }
  function skPick(){
    var ov=document.createElement("div");ov.className="skov led noprint";
    ov.innerHTML='<div class="skbox"><div class="bar" style="margin-bottom:8px"><input id="skPq" type="search" placeholder="ابحث: بالمن 1 أو رقم المادة" style="flex:1 1 200px"><button type="button" id="skPx" style="flex:0 0 auto">✕ إغلاق</button></div><div id="skPr"></div></div>';
    document.body.appendChild(ov);
    var inp=ov.querySelector("#skPq"),res=ov.querySelector("#skPr"),mp=skStockMap(skDraft.id),materials=[];
    function close(){if(ov.parentNode)ov.parentNode.removeChild(ov);}
    function serialCmp(a,b){
      var x=String(a.num||"").trim(),y=String(b.num||"").trim();
      if(!x&&!y)return String(a.id).localeCompare(String(b.id));
      if(!x)return 1;if(!y)return -1;
      return x.localeCompare(y,"en",{numeric:true,sensitivity:"base"});
    }
    function draw(){
      var q=skSearchNorm(inp.value),html="";
      materials=skMat.filter(function(m){return m&&!m.archived;}).sort(function(a,b){
        var c=String(a.name||"").localeCompare(String(b.name||""),"ar");
        return c||serialCmp(a,b);
      });
      materials.forEach(function(m){
        if(m.external)return;
        if(q&&skSearchNorm(m.name).indexOf(q)<0&&skSearchNorm(m.num).indexOf(q)<0)return;
        var available=Math.max(0,fnum(mp[m.id]));
        var gr=skGrpBy(m.gid);
        html+='<div class="ledfold" style="padding:8px;margin-bottom:7px">'
          +'<div style="font-weight:700;margin-bottom:5px">'+esc(m.name)+(m.num?' / '+esc(m.num):'')+' — مستودع '+esc(String(m.warehouse||"1"))+'</div>'
          +'<div style="color:var(--mute);font-size:13px;margin-bottom:7px">المتوفر: '+fmoney(available)+' م</div>'
          +'<button type="button" class="fopen" data-mid="'+esc(m.id)+'"'+(available<=0?' disabled':'')+' style="width:100%;text-align:center;padding:9px">اختيار هذه المادة</button>'
          +(gr?'<small style="display:block;color:var(--mute);margin-top:5px">📁 '+esc(gr.name)+'</small>':'')
          +'</div>';
      });
      res.innerHTML=html||'<p style="color:var(--mute)">لا توجد مادة مطابقة. أضف المواد من «المستودع» أولاً.</p>';
    }
    ["input","keyup","change","search","compositionend"].forEach(function(ev){inp.addEventListener(ev,draw);});
    ov.addEventListener("click",function(e){
      if(e.target===ov||e.target.id==="skPx"){close();return;}
      var b=e.target.closest("[data-mid]");if(!b||b.disabled)return;
      var m=skMatBy(b.getAttribute("data-mid"));if(!m)return;
      var rp=skRollStockMap(skDraft.id),choices=(m.rolls||[]).map(function(r){return {r:r,q:Math.max(0,rp[m.id+"|"+r.id]||0)};}).filter(function(x){return x.q>0;});
      if(!choices.length){alert("لا توجد رولات متاحة لهذه المادة.");return;}
      skDraft.lines.push({mid:m.id,rid:"",q:"",p:"",awaitingAllocation:true});
      close();skRender();
      var ins=stkView.querySelectorAll('.fitem [data-ln="q"]');if(ins.length)ins[ins.length-1].focus();
    });
    draw();inp.focus();
  }
  /* ---------- invoices list ---------- */
  function skHtmlSales(){
    return skTop("📋 الفواتير والمبيعات")
      +'<div class="bar noprint" style="margin-bottom:8px"><button type="button" class="primary" data-act="newsale">🧾 فاتورة بيع جديدة</button></div>'
      +'<div class="noprint" style="margin-bottom:10px"><input id="skSq" type="search" placeholder="ابحث: اسم الزبون أو رقم الفاتورة"></div><div id="skSl"></div>';
  }
  function skSalesList(q){
    var el=document.getElementById("skSl");if(!el)return;
    q=invNorm(q);
    var arr=skSal.filter(function(s){return s.type!=="customerPayment"&&s.type!=="customerAccount"&&s.type!=="customerOpeningBalance"&&(!q||invNorm(s.cust).indexOf(q)>-1||String(s.no)===q||invNorm(s.phone).indexOf(q)>-1);});
    arr.sort(function(a,b){return a.d<b.d?1:a.d>b.d?-1:(b.ts||0)-(a.ts||0);});
    var lim=q?arr.length:Math.min(arr.length,300),h="",last=null,dn={},dc={};
    arr.slice(0,lim).forEach(function(s){if(!s.void){dn[s.d]=(dn[s.d]||0)+skSaleTotals(s).net;}dc[s.d]=(dc[s.d]||0)+1;});
    arr.slice(0,lim).forEach(function(s){
      if(s.d!==last){last=s.d;h+='<div class="fday">'+esc(s.d?dayLabel(s.d):"بدون تاريخ")+'<small>'+dc[s.d]+' فاتورة — المبيعات: '+skInvoiceCash(dn[s.d]||0)+'</small></div>';}
      var t=skSaleTotals(s);
      h+='<div class="ledfold"><button type="button" class="fopen" data-act="saleopen" data-id="'+esc(s.id)+'"'+(s.void?' style="opacity:.6;text-decoration:line-through"':'')+'>#'+esc(s.no)+' — '+esc(s.cust||"بدون اسم")+' — <b>'+skInvoiceCash(t.net)+'</b><br><small>'+skKindName(s.kind)+' — '+s.lines.length+' مادة'+(t.rem>0?' — المتبقي '+skInvoiceCash(t.rem):'')+(s.tm?' — '+esc(s.tm):'')+(s.void?' — ملغاة':'')+'</small></button></div>';
    });
    if(arr.length>lim)h+='<p style="color:var(--mute)">يظهر آخر 300 فاتورة. استخدم البحث للوصول للأقدم.</p>';
    el.innerHTML=h||'<p style="color:var(--mute)">لا توجد فواتير.</p>';
  }

  /* ---------- customer credit accounts ---------- */
  var skAccountRows=window.KhushfaCustomerAccounts.create({
    sales:skSal,
    normalizeName:invNorm,
    toNumber:fnum,
    round2:r2,
    saleTotals:skSaleTotals,
    exchangeRate:skRate
  });
  var skAccountUI=window.KhushfaCustomerAccountsUI({
    accountRows:skAccountRows,sales:skSal,normalize:invNorm,escape:esc,cash:skCash,
    cashUsd:function(v){return "$"+(Math.round((fnum(v)+Number.EPSILON)*100)/100).toLocaleString("en-US");},
    cashSyp:skCash,rate:skRate,top:skTop,getArg:function(){return skArg;},today:ftoday,saleTotals:skSaleTotals
  });
  var skHtmlAccounts=skAccountUI.htmlAccounts;
  var skHtmlAccountNew=skAccountUI.htmlAccountNew;
  var skAccountsList=skAccountUI.accountsList;
  var skHtmlAccount=skAccountUI.htmlAccount;

  function skAccountSaveNew(){
    var name=(document.getElementById("skNewAccountName").value||"").trim();
    var phone=(document.getElementById("skNewAccountPhone").value||"").trim();
    var opening=skN(document.getElementById("skNewAccountOpening").value);
    var date=document.getElementById("skNewAccountDate").value||ftoday();
    var note=(document.getElementById("skNewAccountNote").value||"").trim();
    var key=invNorm(name);
    if(!name||!key){alert("أدخل اسم الزبون.");return;}
    if(opening<0){alert("رصيد أول المدة لا يمكن أن يكون سالباً.");return;}
    var existing=skAccountRows().filter(function(x){return x.key===key;})[0];
    if(existing){alert("يوجد حساب مسجل لهذا الزبون بالفعل. لكل زبون حساب واحد فقط.");stkGo("account",{key:key});return;}
    var ts=Date.now();
    var keptAccounts=skSal.filter(function(s){return !(s&&s.type==="customerAccountDeleted"&&(s.customerKey||invNorm(s.cust||""))===key);});skSal.length=0;keptAccounts.forEach(function(s){skSal.push(s);});
    skSal.push({id:ledNewId(),type:"customerAccount",customerKey:key,cust:name,phone:phone,d:date,ts:ts});
    if(opening>0)skSal.push({id:ledNewId(),type:"customerOpeningBalance",currency:"USD",customerKey:key,cust:name,phone:phone,amount:String(r2(opening)),d:date,note:note,ts:ts+1});
    ledSave(LED.sal);stkGo("account",{key:key});alert("تم إنشاء حساب الزبون وحفظ رصيد أول المدة.");
  }

  function skAccountSaveOpening(){
    var key=skArg&&skArg.key,a=skAccountRows().filter(function(x){return x.key===key;})[0];
    if(!a){alert("حساب الزبون غير موجود.");return;}
    var input=document.getElementById("skOpeningAmount"),dateInput=document.getElementById("skOpeningDate"),noteInput=document.getElementById("skOpeningNote");
    if(!input||!dateInput||!noteInput)return;
    var amount=skN(input.value),date=dateInput.value||ftoday(),note=noteInput.value.trim();
    if(amount<0){alert("رصيد أول المدة لا يمكن أن يكون سالباً.");return;}
    var rows=skSal.filter(function(x){return x&&!x.void&&x.type==="customerOpeningBalance"&&(x.customerKey||invNorm(x.cust||""))===key;}).sort(function(x,y){return (y.ts||0)-(x.ts||0);});
    if(rows.length){
      rows[0].amount=String(r2(amount));rows[0].currency="USD";rows[0].d=date;rows[0].note=note;rows[0].ts=Date.now();
      rows.slice(1).forEach(function(x){x.void=true;});
    }else if(amount>0){
      skSal.push({id:ledNewId(),type:"customerOpeningBalance",currency:"USD",customerKey:a.key,cust:a.name,phone:a.phone,amount:String(r2(amount)),d:date,note:note,ts:Date.now()});
    }
    ledSave(LED.sal);skRender();alert("تم تحديث رصيد أول المدة دون التأثير على الفواتير أو الدفعات.");
  }

  function skAccountDelete(){
    var key=skArg&&skArg.key,a=skAccountRows().filter(function(x){return x.key===key;})[0];
    if(!a){alert("حساب الزبون غير موجود.");return;}
    twoStep("هل تريد حذف حساب "+esc(a.name)+"؟","سيُحذف الحساب ورصيد أول المدة وجميع الدفعات المسجلة عليه. ستبقى فواتير المبيعات محفوظة ولن تُحذف.",function(){
      var keptSales=skSal.filter(function(s){return !(s&&(s.type==="customerAccount"||s.type==="customerOpeningBalance"||s.type==="customerPayment")&&(s.customerKey||invNorm(s.cust||""))===key);});skSal.length=0;keptSales.forEach(function(s){skSal.push(s);});
      skSal.push({id:ledNewId(),type:"customerAccountDeleted",customerKey:key,cust:a.name,phone:a.phone||"",d:ftoday(),ts:Date.now()});
      ledSave(LED.sal);stkGo("accounts");alert("تم حذف حساب الزبون مع الاحتفاظ بجميع فواتير المبيعات.");
    });
  }

  function skAccountSavePayment(){
    var key=skArg&&skArg.key,a=skAccountRows().filter(function(x){return x.key===key;})[0];
    if(!a){alert("حساب الزبون غير موجود.");return;}
    var amount=skN(document.getElementById("skPayAmount").value),date=document.getElementById("skPayDate").value||ftoday();
    var note=document.getElementById("skPayNote").value.trim();
    if(!(amount>0)){alert("أدخل مبلغاً أكبر من صفر.");return;}
    if(amount>a.balance+0.001){alert("قيمة الدفعة أكبر من الرصيد المتبقي ($"+r2(a.balance)+").");return;}
    var p={id:ledNewId(),type:"customerPayment",currency:"USD",customerKey:a.key,cust:a.name,phone:a.phone,amount:String(r2(amount)),d:date,note:note,ts:Date.now()};
    skSal.push(p);ledSave(LED.sal);skRender();alert("تم تسجيل الدفعة وتحديث رصيد الزبون.");
  }

  /* ---------- reports ---------- */
  function skHtmlRep(){
    var td=ftoday(),mp=skStockMap();
    var sales=skSal.filter(function(s){return s.type!=="customerPayment"&&s.type!=="customerAccount"&&s.type!=="customerOpeningBalance"&&!s.void&&(skPeriod==="all"||(skPeriod==="day"?s.d===td:String(s.d).slice(0,7)===td.slice(0,7)));});
    var g=0,dc=0,net=0,paid=0,cost=0,by={},rollBalances=skRollStockMap();
    sales.forEach(function(s){
      var t=skSaleTotals(s);g+=t.gross;dc+=t.disc;net+=t.net;paid+=t.paid;
      s.lines.forEach(function(l){
        var lm=skMatBy(l.mid),rr=lm&&(lm.rolls||[]).filter(function(x){return String(x.id)===String(l.rid);})[0];
        var lc=(l.c!=null&&l.c!=="")?l.c:(rr&&rr.buy!=null&&rr.buy!==""?rr.buy:(lm?lm.buy:0));
        if(!l.external&&!(lm&&lm.external))cost+=fnum(l.q)*fnum(lc);
        var o=by[l.mid]=by[l.mid]||{name:l.name,num:l.num,q:0,v:0,unit:l.roller?"م²":"م"};o.q+=fnum(l.q);o.v+=fnum(l.q)*skLinePrice(l,s.kind);
      });
    });
    var top=Object.keys(by).map(function(k){return by[k];}).sort(function(a,b){return b.q-a.q;}).slice(0,8);
    var dl=skAccountRows().filter(function(a){return a.balance>0;}).map(function(a){return {n:a.name,p:a.phone,v:a.balance};});
    var low=skMat.filter(function(m){return m&&!m.archived&&skIsLow(m,mp);}).sort(skByName),sv=0,sr=0;
    skMat.forEach(function(m){if(!m||m.archived)return;
      var q=Math.max(0,mp[m.id]);sr+=q*skPriceUsd(m,"rt");
      (m.rolls||[]).forEach(function(r){
        var rq=Math.max(0,fnum(rollBalances[m.id+"|"+r.id]));
        sv+=rq*fnum(r.buy!=null&&r.buy!==""?r.buy:m.buy);
      });
    });
    function kv(a,b){return '<div class="kv"><span>'+a+'</span><b>'+b+'</b></div>';}
    function pbtn(k,t){return '<button type="button" data-act="per" data-k="'+k+'"'+(skPeriod===k?' class="primary"':'')+'>'+t+'</button>';}
    var h=skTop("📊 التقارير والنواقص");
    h+='<div class="bar" style="margin-bottom:10px">'+pbtn("day","اليوم")+pbtn("month","هذا الشهر")+pbtn("all","الكل")+'</div>';
    h+='<section class="job"><h2>المبيعات ('+sales.length+' فاتورة)</h2>'+kv("الإجمالي",skUsdCash(r2(g)))+kv("الحسم",skUsdCash(r2(dc)))+kv("الصافي",skUsdCash(r2(net)))+kv("المقبوض",skUsdCash(r2(paid)))+kv("غير المقبوض",skUsdCash(r2(net-paid)))+kv("تكلفة المواد المباعة",skUsdCash(r2(cost)))+kv("الربح التقريبي",skUsdCash(r2(net-cost)))+'<small style="color:var(--mute)">الربح يُحسب من أسعار الشراء المُدخلة للمواد.</small></section>';
    h+='<section class="job"><h2>الأكثر مبيعاً</h2>'+(top.length?top.map(function(o){return kv(esc(o.name)+(o.num?' ('+esc(o.num)+')':''),fmoney(r2(o.q))+' '+(o.unit||'م'));}).join(""):'<p style="color:var(--mute);margin:0">لا مبيعات في هذه الفترة.</p>')+'</section>';
    h+='<section class="job"><h2>ذمم الزبائن (المتبقي عليهم)</h2>'+(dl.length?dl.map(function(o){return kv(esc(o.n)+(o.p?' <small>'+esc(o.p)+'</small>':''),skUsdCash(r2(o.v)));}).join(""):'<p style="color:var(--mute);margin:0">لا توجد ذمم.</p>')+'</section>';
    h+='<section class="job"><h2>نواقص المستودع</h2>'+(low.length?low.map(function(m){return '<div class="ledfold"><button type="button" class="fopen" data-act="mat" data-id="'+esc(m.id)+'">'+esc(m.name)+(m.num?'/'+esc(m.num):'')+' — <b>'+(mp[m.id]<=0?'نفد':fmoney(mp[m.id])+' م')+'</b></button></div>';}).join(""):'<p style="color:var(--mute);margin:0">لا توجد نواقص.</p>')+'</section>';
    h+='<section class="job"><h2>قيمة المخزون الحالي</h2>'+kv("بسعر الشراء",skUsdCash(r2(sv)))+kv("بسعر المفرق",skUsdCash(r2(sr)))+'</section>';
    return h;
  }

  /* ---------- events ---------- */
  function skAct(a,b){
    var id=b.getAttribute("data-id"),row=b.closest("[data-id]");
    if(!id&&row)id=row.getAttribute("data-id");
    var cur=(skScreen==="mat"&&skArg&&skArg.id)?skMatBy(skArg.id):null;
    if(a==="back"){history.back();}
    else if(a==="home"){khushfaGoHome();}
    else if(a==="fx"){var nr=prompt("سعر الصرف الجديد: أدخل عدد الليرات السورية الجديدة لكل وحدة حساب.",String(skRate()));if(nr===null)return;var rv=skN(nr);if(!(rv>0)){alert("أدخل سعر صرف أكبر من صفر.");return;}skCurrency.setRate(rv);skRender();alert("تم تحديث سعر الصرف إلى "+fmoney(rv)+" ليرة سورية جديدة لكل وحدة حساب.");}
    else if(a==="backup"){doBackup();}
    else if(a==="restore"){var restoreInput=document.getElementById("backupRestoreInput");if(restoreInput)restoreInput.click();}
    else if(a==="inventoryHome"){stkGo("inventoryHome");}
    else if(a==="salesHome"){stkGo("salesHome");}
    else if(a==="wh"){stkGo("grp");}
    else if(a==="sales"){stkGo("sales");}
    else if(a==="accounts"){stkGo("accounts");}
    else if(a==="purchase"){skPurchaseDraft=skNewPurchaseDraft();stkGo("purchase");}
    else if(a==="purchaseaddrow"){if(skPurchaseDraft){skPurchaseDraft.lines.push(skBlankPurchaseLine());skRender();}}
    else if(a==="purchaseremoverow"){if(skPurchaseDraft){var pr=b.closest("[data-pi]");if(pr)skPurchaseDraft.lines.splice(+pr.getAttribute("data-pi"),1);if(!skPurchaseDraft.lines.length)skPurchaseDraft.lines.push(skBlankPurchaseLine());skRender();}}
    else if(a==="purchasesave"){skPurchaseSave();}
    else if(a==="purchaseopen"){stkGo("purchaseview",{id:id});}
    else if(a==="purchaseprint"){window.print();}
    else if(a==="accountnew"){stkGo("accountnew");}
    else if(a==="accountsave"){skAccountSaveNew();}
    else if(a==="accountopen"){stkGo("account",{key:id});}
    else if(a==="accountpay"){skAccountSavePayment();}
    else if(a==="accountopening"){skAccountSaveOpening();}
    else if(a==="accountdelete"){skAccountDelete();}
    else if(a==="accountprint"){window.print();}
    else if(a==="rep"){stkGo("rep");}
    else if(a==="newsale"){
      if(skDraft&&!skDraft.id&&skDraft.lines.length&&confirm("لديك فاتورة غير محفوظة. هل تريد متابعتها؟")){stkGo("sale");return;}
      stkGo("saleType");
    }
    else if(a==="saleTypeSofa"){
      skPriceEditMode=false;skDraft=skNewDraft();skAlloc=null;stkGo("sale");
    }
    else if(a==="saleTypeRoller"){
      section="roller";showList();push("list");
    }
    else if(a==="salenew"){stkGo("saleType");}
    else if(a==="saleopen"){var s=skSalBy(id);if(s){skPriceEditMode=false;skDraft=JSON.parse(JSON.stringify(s));stkGo("sale");}}
    else if(a==="salepriceedit"){if(skDraft&&skDraft.id&&!skDraft.void){skPriceEditMode=true;skRender();}}
    else if(a==="salepricecancel"){if(skDraft&&skDraft.id){var original=skSalBy(skDraft.id);if(original)skDraft=JSON.parse(JSON.stringify(original));skPriceEditMode=false;skRender();}}
    else if(a==="grp"){stkGo("mats",id);}
    else if(a==="grpnew"){
      var nm=prompt("اسم المجموعة (مثال: مخمل، قطن، كتان، شيفون)","");if(nm===null)return;nm=nm.trim();if(!nm)return;
      var g={id:ledNewId(),name:nm};skGrp.push(g);ledSave(LED.stkg);stkGo("mats",g.id);
    }
    else if(a==="grpren"){
      var g2=skGrpBy(id);if(!g2)return;var n2=prompt("اسم المجموعة",g2.name);if(n2===null)return;n2=n2.trim();if(!n2)return;
      g2.name=n2;ledSave(LED.stkg);skRender();
    }
    else if(a==="grpdel"){
      var g3=skGrpBy(id);if(!g3)return;
      if(skMat.some(function(m){return m.gid===id;})){alert("المجموعة فيها مواد. انقل موادها إلى مجموعة أخرى أو احذفها أولاً.");return;}
      twoStep("هل تريد حذف المجموعة؟","ستُحذف المجموعة الفارغة نهائياً.",function(){skGrp.splice(skGrp.indexOf(g3),1);ledSave(LED.stkg);skRender();});
    }
    else if(a==="imp"){skImport();}
    else if(a==="matnew"){var currentGroup=skScreen==="mats"&&typeof skArg==="string"?skArg:"";if(!skGrp.length){alert("أنشئ مجموعة أولاً");return;}if(!currentGroup||!skGrpBy(currentGroup)){alert("تعذر تحديد المجموعة. ارجع إلى مجموعات المستودع وافتح المجموعة المطلوبة ثم اضغط مادة جديدة.");return;}stkGo("mat",{gid:currentGroup});}
    else if(a==="mat"){stkGo("mat",{id:id});}
    else if(a==="matsave"){skMatSave();}
    else if(a==="matdel"&&cur){skMatDel(cur);}
    else if(a==="rolldel"&&cur){skRollDel(cur,b.getAttribute("data-rid"));}
    else if(a==="rollwh"&&cur){
      var rid=b.getAttribute("data-rid"),staged=JSON.parse(JSON.stringify(cur)),rr=(staged.rolls||[]).filter(function(x){return x.id===rid;})[0];
      if(rr){
        var oldWh=String(rr.warehouse||staged.warehouse||"1");
        var nw=prompt("نقل الرول كاملاً إلى أي مستودع؟ أدخل 1 أو 2 أو 3",oldWh);
        if(nw!==null){
          nw=String(nw).trim();
          if(["1","2","3"].indexOf(nw)<0){alert("رقم المستودع يجب أن يكون 1 أو 2 أو 3");return;}
          if(nw===oldWh){alert("الرول موجود بالفعل في هذا المستودع.");return;}
          rr.warehouse=nw;
          if(typeof window.__ksWarehouseTransferAtomic!=="function"){alert("النقل الآمن بين المستودعات غير جاهز؛ لم يتغير الرول.");return;}
          window.__ksWarehouseTransferAtomic(staged,rid,oldWh,nw,ledNewId()).then(function(result){
            cur.rolls=staged.rolls;ledSave(LED.stk);skRender();
            alert("تم نقل الرول كاملاً إلى المستودع "+nw+" مع الحفاظ على رقم الرول والكمية وسجل الحركات.");
          }).catch(function(e){alert("لم يتم نقل الرول؛ بقي المستودع والكمية كما هما. "+String((e&&e.message)||e));});
        }
      }
    }
    else if(a==="in"&&cur){skIn(cur);}
    else if(a==="out"&&cur){skOut(cur);}
    else if(a==="adj"&&cur){skAdj(cur);}
    else if(a==="log"&&cur){stkGo("log",{id:cur.id});}
    else if(a==="kind"){if(skDraft){skDraft.kind=b.getAttribute("data-k");skRender();}}
    else if(a==="lnadd"){skPick();}
    else if(a==="lnexternal"){skAddExternalLine();}
    else if(a==="settings"){stkGo("settings");}
    else if(a==="lndel"){var it=b.closest(".fitem[data-i]");if(it&&skDraft){skDraft.lines.splice(+it.getAttribute("data-i"),1);skRender();}}
    else if(a==="alloc"){var al=b.closest(".fitem[data-i]");if(al&&skDraft){var ai=+al.getAttribute("data-i"),aq=al.querySelector('[data-ln="q"]'),aline=skDraft.lines[ai];if(aline&&aq)aline.q=aq.value;skAllocateDraftLine(ai);}}
    else if(a==="allocstep"){skAllocateStep(b);}
    else if(a==="alloccancel"){skAlloc=null;skRender();}
    else if(a==="salesave"){skSaleSave();}
    else if(a==="salevoid"){skSaleVoid();}
    else if(a==="saleprint"){if(skDraft&&skDraft.id){var sp1=skSalBy(skDraft.id);if(sp1)printReceipt(skSaleSlip(sp1));}else alert("احفظ الفاتورة أولاً");}
    else if(a==="salesend"){if(skDraft&&skDraft.id){var sp2=skSalBy(skDraft.id);if(sp2)sendToLaptop(skSaleSlip(sp2));}else alert("احفظ الفاتورة أولاً");}
    else if(a==="per"){skPeriod=b.getAttribute("data-k");skRender();}
  }
  /* Price fields: use bubbling focusin/focusout, and keep the raw USD value
     synchronized while editing. This is reliable in mobile browsers/WebViews. */
  function skPriceBegin(t){
    if(!t||!t.hasAttribute||!t.hasAttribute("data-price-usd"))return;
    if(t.getAttribute("data-price-editing")==="1")return;
    t.value=t.getAttribute("data-price-usd")||"";
    t.setAttribute("data-price-editing","1");
  }
  function skPriceEnd(t){
    if(!t||!t.hasAttribute||!t.hasAttribute("data-price-usd")||t.getAttribute("data-price-editing")!=="1")return;
    var raw=String(t.value||"").trim();
    t.setAttribute("data-price-usd",raw);
    t.value=raw===""?"":fmoney(skUsdToSyp(raw));
    t.removeAttribute("data-price-editing");
  }
  document.addEventListener("focusin",function(e){skPriceBegin(e.target);});
  document.addEventListener("input",function(e){
    var t=e.target;
    if(t&&t.hasAttribute&&t.hasAttribute("data-price-usd")&&t.getAttribute("data-price-editing")==="1"){
      t.setAttribute("data-price-usd",String(t.value||"").trim());
    }
  },true);
  document.addEventListener("focusout",function(e){skPriceEnd(e.target);});
  document.addEventListener("change",function(e){skPriceEnd(e.target);});
  stkView.addEventListener("input",function(e){
    var t=e.target;
    if(t.id==="skQ"){skQ=t.value;skSearch(skQ);return;}
    if(t.id==="skSq"){skSalesList(t.value);return;}
    if(t.id==="skAq"){skAccountsList(t.value);return;}
    if(skScreen==="purchase"&&skPurchaseDraft){if(t.id==="pSupplier")skPurchaseDraft.supplier=t.value;else if(t.id==="pNo")skPurchaseDraft.no=t.value;else if(t.id==="pDate")skPurchaseDraft.d=t.value;else if(t.id==="pNotes")skPurchaseDraft.notes=t.value;else if(t.hasAttribute("data-pi")){var pli=skPurchaseDraft.lines[+t.getAttribute("data-pi")],pk=t.getAttribute("data-pk");if(pli&&pk){pli[pk]=t.value;if(pk==="buy")t.setAttribute("data-price-usd",t.value);}}if(t.id==="pSupplier"||t.id==="pNo"||t.id==="pDate"||t.id==="pNotes"||t.hasAttribute("data-pi"))return;}
    if(t.hasAttribute("data-sf")&&skDraft){skDraft[t.getAttribute("data-sf")]=t.value;skSaleUpd();return;}
    var it=t.closest?t.closest(".fitem[data-i]"):null;
    if(it&&t.hasAttribute("data-ln")&&skDraft){var l=skDraft.lines[+it.getAttribute("data-i")];if(l){l[t.getAttribute("data-ln")]=t.value;skSaleUpd();}}
  });
  stkView.addEventListener("change",function(e){
    var t=e.target;
    if(t&&t.id==="backupRestoreInput"){var backupFile=t.files&&t.files[0];t.value="";if(backupFile)doRestore(backupFile);return;}
    if(skScreen==="purchase"&&skPurchaseDraft&&t.hasAttribute("data-pi")){var pl=skPurchaseDraft.lines[+t.getAttribute("data-pi")],pk=t.getAttribute("data-pk");if(pl&&pk&&pk!=="buy")pl[pk]=t.value;return;}
    var it=t.closest?t.closest(".fitem[data-i]"):null;
    /* يتم اعتماد الأمتار واختيار الرول من زر واضح داخل السطر. */
    if(t.getAttribute&&t.getAttribute("data-sf")==="cust"&&skDraft){
      var nm=t.value.trim(),account=skAccountRows().filter(function(a){return invNorm(a.name)===invNorm(nm);})[0];
      if(skDraft.kind==="ws"&&account){
        skDraft.cust=account.name;
        if(account.phone){skDraft.phone=account.phone;var phoneEl=stkView.querySelector('[data-sf="phone"]');if(phoneEl)phoneEl.value=account.phone;}
      }
      if(!skDraft.id){
        var last=null,ph="";
        skSal.forEach(function(s){if(s.cust===nm&&(!last||(s.ts||0)>(last.ts||0)))last=s;});
        if(account&&account.phone)ph=account.phone;
        else if(last)ph=last.phone||"";
        else fabs.forEach(function(f){if((f.cust||"").trim()===nm&&f.phone)ph=f.phone;});
        var changed=false;
        if(ph&&!skDraft.phone){skDraft.phone=ph;changed=true;}
        if(last&&!skDraft.lines.length&&last.kind!==skDraft.kind){skDraft.kind=last.kind;changed=true;}
        if(changed)skRender();
      }
    }
  });

  bkInfo();
  load();Object.keys(store.jobs).forEach(function(id){var j=store.jobs[id];if(j&&j.kind==="roller"&&j.saved)syncRollerAccounting(j);});fill();render();renderStatus();updateTool();history.replaceState({v:"home",sec:section,d:0},"");showHome();
})();
