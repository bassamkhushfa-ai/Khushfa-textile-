/* IndexedDB photo persistence module for Khushfa */
(function(g){
  var dbp=null;
  function db(){
    if(!dbp)dbp=new Promise(function(res,rej){
      var q=indexedDB.open((g.KHUSHFA_DB_PREFIX || "") + "khushfa-measure",1);
      q.onupgradeneeded=function(){q.result.createObjectStore("photos");};
      q.onsuccess=function(){res(q.result);};
      q.onerror=function(){rej(q.error);};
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
