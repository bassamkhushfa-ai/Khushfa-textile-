/* IndexedDB photo persistence module for Khushfa.
   Employee photos use a separate identity-scoped database. The manager UID
   retains the legacy photo database so existing local photos are not moved. */
(function(g){
  var dbp=null;
  function selectedDatabase(){
    var scope=g.__khEmployeeSessionScope;
    if(!scope)throw new Error("EMPLOYEE_PHOTO_SCOPE_REQUIRED");
    if(scope.role==="manager"&&scope.uid===scope.storeId)return "khushfa-measure";
    if(!g.KhushfaEmployeePhotoIsolation)throw new Error("EMPLOYEE_PHOTO_ISOLATION_REQUIRED");
    return g.KhushfaEmployeePhotoIsolation.databaseName(scope);
  }
  function db(){
    if(!dbp)dbp=new Promise(function(res,rej){
      var q=indexedDB.open(selectedDatabase(),1);
      q.onupgradeneeded=function(){
        if(!q.result.objectStoreNames.contains("photos"))q.result.createObjectStore("photos");
      };
      q.onsuccess=function(){res(q.result);};
      q.onerror=function(){rej(q.error);};
      q.onblocked=function(){rej(new Error("photo database upgrade blocked"));};
    });
    return dbp;
  }
  function tx(mode,fn){
    return db().then(function(d){return new Promise(function(res,rej){
      var t=d.transaction("photos",mode),r=fn(t.objectStore("photos"));
      t.oncomplete=function(){res(r&&r.result);};
      t.onerror=function(){rej(t.error);};
    });});
  }
  function putPhoto(id,data){return tx("readwrite",function(s){return s.put(data,id);});}
  function getPhoto(id){return tx("readonly",function(s){return s.get(id);});}
  function delPhoto(id){return tx("readwrite",function(s){return s.delete(id);}).catch(function(){});}
  function clearPhotos(){return tx("readwrite",function(s){return s.clear();}).catch(function(){});}
  function dropPhotos(ids){(ids||[]).forEach(delPhoto);}
  g.KhushfaPhotoStore={db:db,tx:tx,putPhoto:putPhoto,getPhoto:getPhoto,delPhoto:delPhoto,clearPhotos:clearPhotos,dropPhotos:dropPhotos};
})(window);
