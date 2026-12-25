/* Identity-scoped IndexedDB names for employee-only app data.
 * Manager legacy database names remain unchanged to preserve existing data.
 */
(function(root){
  "use strict";
  function databaseName(baseName,scope){
    if(typeof baseName!=="string"||!baseName.trim())throw new Error("BASE_DATABASE_NAME_REQUIRED");
    if(!scope||typeof scope.uid!=="string"||!scope.uid.trim()||
       typeof scope.storeId!=="string"||!scope.storeId.trim()||
       (scope.role!=="manager"&&scope.role!=="employee"))throw new Error("VALID_EMPLOYEE_SESSION_SCOPE_REQUIRED");
    if(scope.role==="manager"&&scope.uid===scope.storeId)return baseName;
    return baseName+"-v2-"+encodeURIComponent(scope.storeId)+"-"+encodeURIComponent(scope.role)+"-"+encodeURIComponent(scope.uid);
  }
  var api=Object.freeze({databaseName:databaseName});
  root.KhushfaEmployeeIndexedDBIsolation=api;
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
