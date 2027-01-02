(function(){
  var CFG={apiKey:"AIzaSyAJzeLxBzZlJWh6v1ygE29dnxrkbFCdtlE",authDomain:"khushfa-textile.firebaseapp.com",projectId:"khushfa-textile",storageBucket:"khushfa-textile.firebasestorage.app",messagingSenderId:"673514170975",appId:"1:673514170975:web:68870f23a23885dee349ea"};
  var B="https://www.gstatic.com/firebasejs/10.12.2/";
  function validOwnerSession(authUid){
    var session=window.KHUSHFA_WORKSPACE_SESSION;
    return !!session&&session.role==="owner"&&typeof session.uid==="string"&&session.uid.length>0&&session.uid===authUid&&session.workspaceId===authUid;
  }
  var initialSession=window.KHUSHFA_WORKSPACE_SESSION;
  if(!initialSession||!validOwnerSession(initialSession.uid))return;
  var MK="khushfa-sync-meta",meta=null,fb=null,uid=null,email="",timer=null,unsubs=[],state="loading",lastErr="",syncReady=false,syncInit={},atomicPurchasePending=false,atomicPurchaseModule=null,atomicMovementPending=false,atomicMovementModule=null,atomicSalePending=false,atomicSaleModule=null;
  window.KHUSHFA_SYNC_STATUS=function(){return Object.freeze({ready:syncReady,uid:uid});};
  try{meta=JSON.parse(localStorage.getItem(MK)||"null");}catch(e){}
  if(!meta||!meta.jobs||!meta.fabs)meta={jobs:{},fabs:{},uid:null};
  meta.cats=meta.cats||{};meta.whs=meta.whs||{};meta.whf=meta.whf||{};meta.inv=meta.inv||{};meta.invg=meta.invg||{};meta.stk=meta.stk||{};meta.stkg=meta.stkg||{};meta.mov=meta.mov||{};meta.sal=meta.sal||{};meta.pur=meta.pur||{};
  function saveMeta(){try{localStorage.setItem(MK,JSON.stringify(meta));}catch(e){}}
  function hash(s){var h=5381,i=s.length;while(i)h=(h*33)^s.charCodeAt(--i);return (h>>>0).toString(36)+"."+s.length;}
  function strip(j,zero){var c=JSON.parse(JSON.stringify(j));(c.rooms||[]).forEach(function(r){(r.wins||[]).forEach(function(w){w.photos=[];});});if(zero)c.updated=0;return JSON.stringify(c);}
  function jh(j){return hash(strip(j,1));}
  function fh(f){return hash(JSON.stringify(f));}
  function findFab(arr,id){for(var i=0;i<arr.length;i++)if(String(arr[i].id)===id)return arr[i];return null;}
  var CK="khushfa-sync-conflicts",conflicts={};
  try{conflicts=JSON.parse(localStorage.getItem(CK)||"{}")||{};}catch(e){conflicts={};}
  function saveConflict(col,id,local,remote,reason){
    var key=col+"|"+id;
    if(conflicts[key])return;
    var safeLocal=null;try{if(local!==undefined&&local!==null)safeLocal=col==="jobs"?JSON.parse(strip(local,0)):JSON.parse(JSON.stringify(local));}catch(e){safeLocal=null;}
    conflicts[key]={col:col,id:String(id),local:safeLocal,remote:remote===undefined?null:remote,reason:reason||"version-mismatch",at:Date.now()};
    try{localStorage.setItem(CK,JSON.stringify(conflicts));}catch(e){delete conflicts[key];lastErr="تعذّر حفظ نسخة التعارض محلياً بسبب مساحة التخزين؛ لم يتم اعتماد أي نسخة.";}
    badge();
  }
  function localRecord(sn,col,id){
    if(col==="jobs")return sn.jobs[id]||null;
    return findFab(sn[col]||[],id);
  }
  function recordHash(col,obj){
    if(obj===null||obj===undefined)return "";
    return col==="jobs"?jh(obj):fh(obj);
  }

  function resolveConflict(key,choice){
    if(!validOwnerSession(uid))return;
    var c=conflicts[key];if(!c||!window.KAPP)return;
    if(!syncReady){alert("انتظر اكتمال تحميل بيانات السحابة قبل حل التعارض.");return;}
    var col=c.col,id=String(c.id),remote=c.remote,changes={jobs:{},fabs:{},cats:{},whs:{},whf:{},inv:{},invg:{},stk:{},stkg:{},mov:{},sal:{},pur:{}};
    if(choice==="cloud"){
      if(!remote){changes[col][id]=null;window.KAPP.applyRemote(changes);delete meta[col][id];}
      else if(remote.del){changes[col][id]=null;window.KAPP.applyRemote(changes);meta[col][id]={h:"",u:remote.u,del:true};}
      else{var obj;try{obj=JSON.parse(remote.d);}catch(e){alert("تعذّرت قراءة النسخة السحابية؛ لم يتغير شيء.");return;}changes[col][id]=obj;window.KAPP.applyRemote(changes);var now=window.KAPP.snap(),loc=localRecord(now,col,id);meta[col][id]=loc?{h:recordHash(col,loc),u:remote.u}:{h:"",u:remote.u,del:true};}
    }else{if(remote&&typeof remote.u==="number"){var old=meta[col][id]||{};meta[col][id]={h:old.h||"",u:remote.u,del:!!remote.del&&!!old.del};}else delete meta[col][id];}
    delete conflicts[key];try{localStorage.setItem(CK,JSON.stringify(conflicts));}catch(e){alert("تعذّر تحديث سجل التعارضات محلياً. نزّل نسخة التعارضات قبل إغلاق التطبيق.");return;}
    saveMeta();badge();openModal();if(choice==="local")push();
  }
  /* ---------- UI ---------- */
  var row=document.getElementById("ksRow"),modal=null;
  function label(){
    if(state==="loading")return "☁️ المزامنة: جارٍ التحميل…";
    if(state==="unavailable")return "☁️ المزامنة غير متاحة الآن (اضغط للتفاصيل)";
    if(!uid)return "☁️ تسجيل الدخول للمزامنة على الإنترنت";
    if(!syncReady)return "☁️ جارٍ التأكد من تحميل بيانات السحابة…";
    if(!navigator.onLine)return "☁️ بدون إنترنت — ستتم المزامنة لاحقاً";
    return "☁️ مزامنة فعّالة — "+email+(Object.keys(conflicts).length?" · تعارضات: "+Object.keys(conflicts).length:"");
  }
  function badge(){if(row)row.innerHTML='<button type="button" id="ksBtn">'+label()+'</button>';}
  function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");}
  function openModal(){
    if(!modal){modal=document.createElement("div");modal.id="ksModal";modal.className="noprint";document.body.appendChild(modal);}
    var h='<div id="ksBox">';
    if(state==="unavailable"||state==="loading"){
      h+='<h3>المزامنة</h3><div>الحساب: '+esc(email)+'</div><div>البيانات (الزبائن والفواتير) تُحفظ على الإنترنت تلقائياً. الصور لا تُرفع.</div>'+(lastErr?'<div style="padding:8px;color:#b45309">'+esc(lastErr)+'</div>':'');
      var conflictKeys=Object.keys(conflicts);
      if(conflictKeys.length){
        h+='<div style="padding:10px;border:1px solid var(--danger);border-radius:8px;margin:8px 0">يوجد '+conflictKeys.length+' تعارض محفوظ. اختر النسخة المعتمدة لكل سجل:</div>';
        conflictKeys.forEach(function(k,i){
          var c=conflicts[k],name=({jobs:"طلبات الستائر",fabs:"طلبات الأقمشة",cats:"التصنيفات",whs:"المستودعات",whf:"ملفات المستودع",inv:"الفواتير",invg:"مجموعات الفواتير",stk:"المخزون",stkg:"مجموعات المخزون",mov:"الحركات",sal:"المبيعات",pur:"فواتير الشراء"})[c.col]||c.col;
          h+='<div style="border:1px solid #999;border-radius:8px;padding:9px;margin:8px 0"><b>'+esc(name)+' — '+esc(c.id)+'</b><div style="font-size:12px;margin:5px 0">النسختان محفوظتان محلياً للمراجعة.</div><button type="button" id="ksLocal'+i+'">اعتماد نسخة هذا الجهاز</button><button type="button" id="ksCloud'+i+'">اعتماد نسخة السحابة</button></div>';
        });
        h+='<button type="button" id="ksExport">تنزيل نسخ التعارضات للمراجعة</button>';
      }else h+='<div>لا توجد تعارضات محفوظة حالياً.</div>';
      h+='<div id="ksMsg"></div><button type="button" class="primary" id="ksNow">مزامنة الآن</button><button type="button" class="del" id="ksOut">تسجيل الخروج</button><button type="button" id="ksClose">إغلاق</button>';
    }
    h+='</div>';modal.innerHTML=h;modal.hidden=false;
    var g=function(i){return document.getElementById(i);};
    if(g("ksClose"))g("ksClose").onclick=function(){modal.hidden=true;};
    if(g("ksGo"))g("ksGo").onclick=doLogin;
    if(g("ksNow"))g("ksNow").onclick=function(){var msg=g("ksMsg");msg.style.color="inherit";if(!syncReady){msg.textContent="انتظر اكتمال تحميل بيانات السحابة قبل بدء المزامنة.";return;}msg.textContent="جارٍ تنفيذ المزامنة…";push().then(function(){msg.textContent=lastErr?"انتهت المحاولة مع تعذّر رفع بعض البيانات: "+lastErr:"اكتملت عملية المزامنة.";});};
    Object.keys(conflicts).forEach(function(k,i){
      if(g("ksLocal"+i))g("ksLocal"+i).onclick=function(){if(confirm("اعتماد نسخة هذا الجهاز لهذا السجل؟ ستُرفع إلى السحابة بعد التحقق من النسخة الحالية."))resolveConflict(k,"local");};
      if(g("ksCloud"+i))g("ksCloud"+i).onclick=function(){if(confirm("اعتماد النسخة السحابية؟ سيتم استبدال النسخة المحلية لهذا السجل."))resolveConflict(k,"cloud");};
    });
    if(g("ksExport"))g("ksExport").onclick=function(){var blob=new Blob([JSON.stringify({app:"khushfa-sync-conflicts",version:1,exportedAt:new Date().toISOString(),conflicts:conflicts},null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="khushfa-sync-conflicts-"+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);};
    if(g("ksOut"))g("ksOut").onclick=function(){if(confirm("تسجيل الخروج؟ تبقى بياناتك على الجوال، ويتوقف الرفع حتى تسجل الدخول من جديد."))fb.signOut(fb.auth).then(function(){modal.hidden=true;});};
  }
  function errText(e){
    var c=(e&&e.code)||"";
    if(c.indexOf("invalid-credential")>-1||c.indexOf("wrong-password")>-1||c.indexOf("user-not-found")>-1||c.indexOf("invalid-email")>-1)return "البريد أو كلمة المرور غير صحيحة";
    if(c.indexOf("network")>-1)return "لا يوجد اتصال بالإنترنت";
    if(c.indexOf("too-many")>-1)return "محاولات كثيرة، انتظر قليلاً ثم جرّب";
    return "تعذّر تسجيل الدخول"+(c?" ("+c+")":"");
  }
  function doLogin(){
    var em=document.getElementById("ksEmail").value.trim(),pw=document.getElementById("ksPass").value,msg=document.getElementById("ksMsg");
    if(!em||!pw){msg.textContent="اكتب البريد وكلمة المرور";return;}
    msg.style.color="inherit";msg.textContent="جارٍ الدخول…";
    fb.signIn(fb.auth,em,pw).then(function(){modal.hidden=true;}).catch(function(e){msg.style.color="";msg.textContent=errText(e);});
  }
  if(row)row.addEventListener("click",function(e){if(e.target.closest("#ksBtn"))openModal();});
  badge();
  window.addEventListener("online",badge);window.addEventListener("offline",badge);

  /* ---------- push (local -> cloud) ---------- */
  var syncRunning=false,syncQueued=false,syncTask=null;
  function push(){
    if(!validOwnerSession(uid)||!fb||!uid||!window.KAPP||!syncReady||(atomicPurchasePending||atomicMovementPending||atomicSalePending))return Promise.resolve();
    if(syncRunning){syncQueued=true;return syncTask||Promise.resolve();}
    syncRunning=true;syncQueued=false;lastErr="";
    var sn=window.KAPP.snap(),tasks=[],changed=false,u;
    function queue(col,id,data,done){
      var p,ref=fb.doc(fb.db,"users",uid,col,id),bm=meta[col]&&meta[col][id];
      var baseline=bm?{u:bm.u,del:!!bm.del}:null;
      try{
        p=fb.runTransaction(fb.db,function(tx){
          var materialArchiveRef=col==="stk"?fb.doc(fb.db,"workspaces",uid,"stockMaterialArchives",id):null;
          return Promise.all([tx.get(ref),materialArchiveRef?tx.get(materialArchiveRef):Promise.resolve(null)]).then(function(snaps){
            var s=snaps[0],materialArchive=snaps[1];
            if(col==="stk"&&materialArchive&&materialArchive.exists()){
              var archivedError=new Error("material_archived");archivedError.code="material_archived";throw archivedError;
            }
            var remote=s.exists()?s.data():null;
            if(remote){
              if(!baseline||typeof baseline.u!=="number"||typeof remote.u!=="number"||remote.u>baseline.u){
                var conflict=new Error("sync-conflict");
                conflict.code="sync-conflict";
                throw conflict;
              }
            }else if(baseline&&typeof baseline.u==="number"){
              var missing=new Error("sync-conflict-remote-missing");
              missing.code="sync-conflict";
              throw missing;
            }
            tx.set(ref,data);
          });
        });
      }catch(e){p=Promise.reject(e);}
      tasks.push(Promise.resolve(p).then(function(){
        done();changed=true;
      }).catch(function(e){
        if(e&&e.code==="sync-conflict"){
          lastErr="تعارض في سجل تغيّر على جهاز آخر؛ حُفظت نسخة محلية للمراجعة ولم يتم استبدال النسخة السحابية.";
          return fb.getDoc(ref).then(function(remoteSnap){
            var remote=remoteSnap.exists()?remoteSnap.data():null;
            var local=null;
            local=localRecord(sn,col,id);
            saveConflict(col,id,local,remote,"push-conflict");
          }).catch(function(readErr){
            lastErr+=" تعذّر جلب النسخة السحابية؛ لم تُحذف بيانات الجهاز.";
          });
        }
        lastErr=(e&&e.code)||"sync-write-failed";
      }));
    }
    Object.keys(sn.jobs).forEach(function(id){
      var j=sn.jobs[id];if(window.KAPP.isEmpty(j))return;
      var h=jh(j),m=meta.jobs[id];if(m&&!m.del&&m.h===h)return;
      u=Date.now();var stamp=u;
      queue("jobs",id,{u:stamp,del:false,d:strip(j,0)},function(){meta.jobs[id]={h:h,u:stamp};});
    });
    Object.keys(meta.jobs).forEach(function(id){
      var m=meta.jobs[id];if(m.del||sn.jobs[id])return;
      u=Date.now();var stamp=u;
      queue("jobs",id,{u:stamp,del:true,d:""},function(){meta.jobs[id]={h:"",u:stamp,del:true};});
    });
    var seen={};
    sn.fabs.forEach(function(f){
      var id=String(f.id);seen[id]=1;
      var h=fh(f),m=meta.fabs[id];if(m&&!m.del&&m.h===h)return;
      u=Date.now();var stamp=u;
      queue("fabs",id,{u:stamp,del:false,d:JSON.stringify(f)},function(){meta.fabs[id]={h:h,u:stamp};});
    });
    Object.keys(meta.fabs).forEach(function(id){
      var m=meta.fabs[id];if(m.del||seen[id])return;
      u=Date.now();var stamp=u;
      queue("fabs",id,{u:stamp,del:true,d:""},function(){meta.fabs[id]={h:"",u:stamp,del:true};});
    });
    [["cats"],["whs"],["whf"],["inv"],["invg"],["stk"],["stkg"],["mov"],["sal"],["pur"]].forEach(function(p){
      var col=p[0],arr=sn[col]||[],seen2={};
      arr.forEach(function(f){
        var id=String(f.id);seen2[id]=1;
        var h=fh(f),m=meta[col][id];if(m&&!m.del&&m.h===h)return;
        u=Date.now();var stamp=u;
        queue(col,id,{u:stamp,del:false,d:JSON.stringify(f)},function(){meta[col][id]={h:h,u:stamp};});
      });
      Object.keys(meta[col]).forEach(function(id){
        var m=meta[col][id];if(m.del||seen2[id])return;
        u=Date.now();var stamp=u;
        queue(col,id,{u:stamp,del:true,d:""},function(){meta[col][id]={h:"",u:stamp,del:true};});
      });
    });
    syncTask=Promise.all(tasks).then(function(){
      if(changed)saveMeta();
      syncRunning=false;
      if(syncQueued){syncQueued=false;return push();}
    }).catch(function(e){
      lastErr=(e&&e.code)||"sync-failed";syncRunning=false;
      if(syncQueued){syncQueued=false;return push();}
    });
    return syncTask;
  }
  window.__ksStockMetadataAtomic=function(record){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("stock_metadata_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!record||!record.id||!Array.isArray(record.rolls))return Promise.reject(new Error("invalid_stock_metadata"));
    atomicMovementPending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicMovementModule)atomicMovementModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicMovementModule;
    }).then(function(mod){
      var id=String(record.id),base=meta.stk&&meta.stk[id];
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      return adapter.syncLegacyStock({id:id,record:record,expectedU:base&&typeof base.u==="number"?base.u:null}).then(function(result){
        meta.stk[id]={h:recordHash("stk",record),u:result.legacyStamp};saveMeta();return result;
      });
    }).then(function(result){atomicMovementPending=false;badge();return result;})
      .catch(function(error){atomicMovementPending=false;badge();throw error;});
  };
  window.__ksArchiveRollAtomic=function(record,rollId){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("roll_archive_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!record||!record.id||!Array.isArray(record.rolls)||!rollId)return Promise.reject(new Error("invalid_roll_archive_payload"));
    atomicMovementPending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicMovementModule)atomicMovementModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicMovementModule;
    }).then(function(mod){
      var id=String(record.id),base=meta.stk&&meta.stk[id];
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      return adapter.archiveLegacyRoll({materialId:id,rollId:String(rollId),record:record,expectedU:base&&typeof base.u==="number"?base.u:null}).then(function(result){
        meta.stk[id]={h:recordHash("stk",result.record),u:result.legacyStamp};saveMeta();return result;
      });
    }).then(function(result){atomicMovementPending=false;badge();return result;})
      .catch(function(error){atomicMovementPending=false;badge();throw error;});
  };
  window.__ksArchiveMaterialAtomic=function(record){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("material_archive_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!record||!record.id||!Array.isArray(record.rolls)||!record.rolls.length)return Promise.reject(new Error("invalid_material_archive_payload"));
    atomicMovementPending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicMovementModule)atomicMovementModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicMovementModule;
    }).then(function(mod){
      var id=String(record.id),base=meta.stk&&meta.stk[id];
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      return adapter.archiveLegacyMaterial({materialId:id,record:record,expectedU:base&&typeof base.u==="number"?base.u:null}).then(function(result){
        meta.stk[id]={h:recordHash("stk",result.record),u:result.legacyStamp};saveMeta();return result;
      });
    }).then(function(result){atomicMovementPending=false;badge();return result;})
      .catch(function(error){atomicMovementPending=false;badge();throw error;});
  };
  window.__ksWarehouseTransferAtomic=function(record,rollId,fromWarehouse,toWarehouse,operationId){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("warehouse_transfer_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!record||!record.id||!Array.isArray(record.rolls)||!rollId)return Promise.reject(new Error("invalid_warehouse_transfer_payload"));
    atomicMovementPending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicMovementModule)atomicMovementModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicMovementModule;
    }).then(function(mod){
      var id=String(record.id),base=meta.stk&&meta.stk[id];
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      return adapter.moveRollWarehouse({
        materialId:id,rollId:String(rollId),fromWarehouse:String(fromWarehouse),
        toWarehouse:String(toWarehouse),operationId:String(operationId),record:record,
        expectedU:base&&typeof base.u==="number"?base.u:null
      }).then(function(result){
        meta.stk[id]={h:recordHash("stk",result.record),u:result.legacyStamp};saveMeta();return result;
      });
    }).then(function(result){atomicMovementPending=false;badge();return result;})
      .catch(function(error){atomicMovementPending=false;badge();throw error;});
  };
  window.__ksMovementAtomic=function(movement){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("movement_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!movement||!movement.record||!movement.materialId||!movement.rollId)return Promise.reject(new Error("invalid_movement_payload"));
    atomicMovementPending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicMovementModule)atomicMovementModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicMovementModule;
    }).then(function(mod){
      var id=String(movement.record.id),base=meta.mov&&meta.mov[id];
      var legacyWrite={collection:"mov",id:id,record:movement.record,expectedU:base&&typeof base.u==="number"?base.u:null};
      var stockWrite=null;
      if(movement.materialRecord){
        var stockId=String(movement.materialRecord.id),stockBase=meta.stk&&meta.stk[stockId];
        stockWrite={collection:"stk",id:stockId,record:movement.materialRecord,expectedU:stockBase&&typeof stockBase.u==="number"?stockBase.u:null};
      }
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      return adapter.postMovement({materialId:String(movement.materialId),rollId:String(movement.rollId),movementId:id,type:String(movement.record.t),quantity:Number(movement.record.q),reason:String(movement.record.note||""),legacyWrite:legacyWrite,legacyStockWrite:stockWrite}).then(function(result){
        meta.mov[id]={h:recordHash("mov",movement.record),u:result.legacyStamp};
        if(stockWrite)meta.stk[stockWrite.id]={h:recordHash("stk",stockWrite.record),u:result.legacyStamp};
        saveMeta();return result;
      });
    }).then(function(result){atomicMovementPending=false;badge();return result;})
      .catch(function(error){atomicMovementPending=false;badge();throw error;});
  };
  window.__ksPurchaseAtomic=function(invoice){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("purchase_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!invoice||!Array.isArray(invoice.legacyWrites))return Promise.reject(new Error("invalid_purchase_payload"));
    atomicPurchasePending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicPurchaseModule)atomicPurchaseModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicPurchaseModule;
    }).then(function(mod){
      var writes=invoice.legacyWrites.map(function(item){
        var base=meta[item.collection]&&meta[item.collection][String(item.id)];
        return Object.assign({},item,{expectedU:base&&typeof base.u==="number"?base.u:null});
      });
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      return adapter.postLegacyPurchaseInvoice(Object.assign({},invoice,{legacyWrites:writes})).then(function(result){
        writes.forEach(function(item){
          meta[item.collection][String(item.id)]={h:recordHash(item.collection,item.record),u:result.legacyStamp};
        });
        saveMeta();
        return result;
      });
    }).then(function(result){
      atomicPurchasePending=false;badge();return result;
    }).catch(function(error){
      atomicPurchasePending=false;badge();throw error;
    });
  };
  window.__ksSaleAtomic=function(request){
    if(!validOwnerSession(uid)||!fb||!syncReady||!navigator.onLine)return Promise.reject(new Error("sale_sync_not_ready"));
    if(atomicPurchasePending||atomicMovementPending||atomicSalePending)return Promise.reject(new Error("stock_save_in_progress"));
    if(!request||!request.invoice||!request.invoice.id)return Promise.reject(new Error("invalid_sale_payload"));
    var invoice=request.invoice,id=String(invoice.id),action=String(request.action||"");
    if(["create","edit","state"].indexOf(action)<0)return Promise.reject(new Error("invalid_sale_action"));
    var stockLines=(Array.isArray(invoice.lines)?invoice.lines:[]).filter(function(line){return line&&!line.external;}).map(function(line){
      return {materialId:String(line.mid||""),rollId:String(line.rid||""),quantity:Number(line.q)};
    });
    if(stockLines.some(function(line){return !line.materialId||!line.rollId||!Number.isFinite(line.quantity)||line.quantity<=0;}))return Promise.reject(new Error("invalid_sale_stock_lines"));
    atomicSalePending=true;clearTimeout(timer);
    var prior=syncTask||Promise.resolve();
    return Promise.resolve(prior).then(function(){
      if(!atomicSaleModule)atomicSaleModule=import("../workers/employee-gateway/src/roll-stock-firestore.mjs");
      return atomicSaleModule;
    }).then(function(mod){
      var base=meta.sal&&meta.sal[id];
      var legacyWrite={collection:"sal",id:id,record:invoice,expectedU:base&&typeof base.u==="number"?base.u:null};
      var api={doc:fb.doc,runTransaction:fb.runTransaction,serverTimestamp:fb.serverTimestamp};
      var adapter=mod.createRollStockFirestore(api,fb.db,{role:"owner",uid:uid,workspaceId:uid});
      if(action==="create"&&stockLines.length){
        return adapter.postSale({saleId:id,lines:stockLines,legacyWrite:legacyWrite});
      }
      if(action==="state"&&stockLines.length){
        var changeId="sale_state_"+id+"_"+Date.now()+"_"+Math.random().toString(36).slice(2,8);
        return adapter.changeSaleState({saleId:id,changeId:changeId,action:invoice.void?"void":"restore",legacyWrite:legacyWrite});
      }
      return adapter.syncLegacySale({saleId:id,legacyWrite:legacyWrite});
    }).then(function(result){
      if(!result||typeof result.legacyStamp!=="number")throw new Error("sale_legacy_mirror_not_confirmed");
      meta.sal[id]={h:recordHash("sal",invoice),u:result.legacyStamp};
      saveMeta();atomicSalePending=false;badge();return result;
    }).catch(function(error){
      atomicSalePending=false;badge();throw error;
    });
  };
  window.__ks=function(){if(!validOwnerSession(uid)||window.__ksApplying)return;clearTimeout(timer);timer=setTimeout(push,1200);};
  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="hidden"){clearTimeout(timer);push();}});

  /* ---------- print requests (phone -> laptop) ---------- */
  window.__ksPrint=function(o){
    return new Promise(function(res,rej){
      if(!validOwnerSession(uid)){rej("unauthorized");return;}
      if(!fb||!uid){rej("login");return;}
      if(!navigator.onLine){rej("offline");return;}
      var done=false,t=setTimeout(function(){if(!done){done=true;rej("timeout");}},9000);
      var id="pq-"+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
      fb.setDoc(fb.doc(fb.db,"users",uid,"jobs",id),{u:Date.now(),pq:1,d:JSON.stringify(o)})
        .then(function(){if(!done){done=true;clearTimeout(t);res();}})
        .catch(function(e){if(!done){done=true;clearTimeout(t);rej((e&&e.code)||"error");}});
    });
  };
  window.__ksDel=function(id){try{if(validOwnerSession(uid)&&fb&&uid)fb.delDoc(fb.doc(fb.db,"users",uid,"jobs",id)).catch(function(){});}catch(e){}};

  /* ---------- pull (cloud -> local) ---------- */
  function onDocs(col,docs){
    if(!validOwnerSession(uid)||!window.KAPP)return;
    var sn=window.KAPP.snap(),ch={jobs:{},fabs:{},cats:{},whs:{},whf:{},inv:{},invg:{},stk:{},stkg:{},mov:{},sal:{},pur:{}},us={},any=false;
    docs.forEach(function(d){
      var id=d.id,x=d.data(),m=meta[col][id];
      if(col==="jobs"&&String(id).indexOf("pq-")===0){if(x&&window.KAPP&&window.KAPP.onPrint)window.KAPP.onPrint(id,x);return;}
      if(!x||typeof x.u!=="number")return;
      if(m&&m.u>=x.u)return;
      var loc=localRecord(sn,col,id);
      if(m&&x.u>m.u){
        var localChanged=recordHash(col,loc)!==(m.del?"":m.h||"");
        if(localChanged){
          saveConflict(col,id,loc,x,"pull-conflict");
          return;
        }
      }
      if(loc){
        var h=recordHash(col,loc);
        if(m){if(!m.del&&m.h!==h)return;}
        else{
          if(col==="jobs"){if(!x.del&&(loc.updated||0)>=x.u)return;}
          else return;
        }
      }
      if((col==="jobs"?sn.open.job:col==="fabs"?sn.open.fab:null)===id)return;
      if(x.del){if(loc){ch[col][id]=null;any=true;}us[col+"|"+id]=x.u;return;}
      var o;try{o=JSON.parse(x.d);}catch(e){return;}
      ch[col][id]=o;us[col+"|"+id]=x.u;any=true;
    });
    if(any)window.KAPP.applyRemote(ch);
    var sn2=window.KAPP.snap();
    Object.keys(us).forEach(function(k){
      var p=k.split("|"),c=p[0],id=p.slice(1).join("|"),loc=c==="jobs"?sn2.jobs[id]:findFab(sn2[c],id);
      meta[c][id]=loc?{h:(c==="jobs"?jh(loc):fh(loc)),u:us[k]}:{h:"",u:us[k],del:true};
    });
    saveMeta();
    if(any)push();
  }
  function listen(){
    if(!validOwnerSession(uid)||!fb||!uid)return;
    unsubs.forEach(function(f){try{f();}catch(e){}});unsubs=[];
    syncReady=false;syncInit={};
    var cols=["jobs","fabs","cats","whs","whf","inv","invg","stk","stkg","mov","sal","pur"];
    cols.forEach(function(col){
      unsubs.push(fb.onSnapshot(fb.collection(fb.db,"users",uid,col),{includeMetadataChanges:true},function(s){
        var arr=[];s.docChanges().forEach(function(c){if(c.type!=="removed")arr.push(c.doc);});
        if(arr.length)onDocs(col,arr);
        if(s.metadata&&!s.metadata.fromCache&&!syncInit[col]){
          syncInit[col]=true;
          if(cols.every(function(k){return syncInit[k];})){syncReady=true;if(window.__skMigrateRolls)window.__skMigrateRolls();badge();push();}
        }
      },function(e){lastErr=(e&&e.code)||"sync-listen-failed";badge();}));
    });
  }

  /* ---------- start ---------- */
  Promise.all([import(B+"firebase-app.js"),import(B+"firebase-auth.js"),import(B+"firebase-firestore.js")]).then(function(m){
    var app=m[0].getApps().length?m[0].getApp():m[0].initializeApp(CFG),A=m[1],F=m[2];
    var auth=A.getAuth(app),db;
    db=F.getFirestore(app);
    fb={auth:auth,db:db,signIn:A.signInWithEmailAndPassword,signOut:A.signOut,doc:F.doc,setDoc:F.setDoc,runTransaction:F.runTransaction,getDoc:F.getDoc,delDoc:F.deleteDoc,collection:F.collection,onSnapshot:F.onSnapshot,serverTimestamp:F.serverTimestamp};
    state="ready";
    A.onAuthStateChanged(auth,function(u){
      if(u&&validOwnerSession(u.uid)){
        uid=u.uid;email=u.email||"";
        if(meta.uid&&meta.uid!==uid)meta={jobs:{},fabs:{},cats:{},whs:{},whf:{},inv:{},invg:{},stk:{},stkg:{},mov:{},sal:{},pur:{},uid:uid};
        meta.uid=uid;saveMeta();
        listen();
      }else{
        uid=null;email="";syncReady=false;syncInit={};unsubs.forEach(function(f){try{f();}catch(e){}});unsubs=[];
      }
      badge();
    });
    badge();
  }).catch(function(e){state="unavailable";lastErr=(e&&e.message)||"";badge();});
})();
