/* Classify legacy users/{uid}/sal records without losing mixed ledger data.
   Pure planning helper only; not connected to production sync or migration. */
(function(root){
  "use strict";
  var LEDGER_TYPES={
    customerAccount:true,
    customerOpeningBalance:true,
    customerPayment:true,
    customerAccountDeleted:true
  };
  function copy(v){return v==null?v:JSON.parse(JSON.stringify(v));}
  function partition(records,splitSale){
    if(typeof splitSale!=="function")throw new Error("splitSale function is required");
    var out={sales:[],privateFinanceSales:[],customerLedger:[],unclassified:[]};
    (Array.isArray(records)?records:[]).forEach(function(record,index){
      var item=copy(record||{});
      if(item.type&&LEDGER_TYPES[item.type]){
        out.customerLedger.push({sourceIndex:index,record:item});
        return;
      }
      /* Roller measurement jobs are not sales invoices in this collection. */
      if(item.type==="rollerJob"){
        out.unclassified.push({sourceIndex:index,reason:"rollerJob-needs-separate-mapping",record:item});
        return;
      }
      if(Array.isArray(item.lines)){
        var parts=splitSale(item);
        if(!parts||!parts.publicInvoice||!parts.privateFinance)throw new Error("Invalid sale split result at index "+index);
        out.sales.push({sourceIndex:index,record:parts.publicInvoice});
        out.privateFinanceSales.push({sourceIndex:index,record:parts.privateFinance});
        return;
      }
      out.unclassified.push({sourceIndex:index,reason:"unknown-sal-record-shape",record:item});
    });
    return out;
  }
  root.KSLegacySalPartition=Object.freeze({partition:partition});
})(typeof window!=="undefined"?window:this);
