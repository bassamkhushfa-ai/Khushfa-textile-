(function () {
  "use strict";
  var context = window.KHUSHFA_FIREBASE;
  var session = window.KHUSHFA_WORKSPACE_SESSION;
  var root = document.getElementById("khEmployeeApp");
  if (!context || !session || session.role !== "employee" ||
      context.session !== session || !context.firestoreApi || !context.db || !root) return;

  // Employee saleRequests are denied by the currently deployed production rules.
  // Do not issue a query until the production-compatible request path is authorized.
  return;
})();
