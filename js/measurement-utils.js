/* Pure measurement helpers shared by the curtain and roller screens */
(function(g){
  var MIN_AREA=2, HEIGHT_ALLOWANCE_CM=25;
  function pieceArea(width,height){
    var a=parseFloat(width),b=parseFloat(height);
    if(!a||!b)return 0;
    return Math.max(MIN_AREA,Math.round(a*(b+HEIGHT_ALLOWANCE_CM)/100)/100);
  }
  function finalH(height){
    var n=parseFloat(height);
    return n?Math.round((n+HEIGHT_ALLOWANCE_CM)*10)/10:"-";
  }
  g.KhushfaMeasureUtils={pieceArea:pieceArea,finalH:finalH};
})(window);
