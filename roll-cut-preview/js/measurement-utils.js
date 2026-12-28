/* Pure calculation helpers shared by the curtain and roller screens. */
(function(root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KhushfaMeasureUtils = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function() {
  var MIN_AREA = 2, HEIGHT_ALLOWANCE_CM = 25;
  function pieceArea(width, height) {
    var a = parseFloat(width), b = parseFloat(height);
    if (!a || !b) return 0;
    return Math.max(MIN_AREA, Math.round(a * (b + HEIGHT_ALLOWANCE_CM) / 100) / 100);
  }
  function finalH(height) {
    var n = parseFloat(height);
    return n ? Math.round((n + HEIGHT_ALLOWANCE_CM) * 10) / 10 : "-";
  }
  function curtainFabric(width, fullness) {
    var a = parseFloat(width), f = parseFloat(fullness);
    if (!a || !f) return 0;
    return Math.ceil((a * f / 100) * 10) / 10;
  }
  function rollerFabric(pieces) {
    var total = 0;
    (Array.isArray(pieces) ? pieces : []).forEach(function(piece) {
      if (piece) total += pieceArea(piece.width, piece.height);
    });
    return Math.round(total * 100) / 100;
  }
  function rollerValue(area, pricePerMeter) {
    return Math.round((Number(area) || 0) * (parseFloat(pricePerMeter) || 0) * 100) / 100;
  }
  function rollerTotal(area, pricePerMeter, installation) {
    return rollerValue(area, pricePerMeter) + (parseFloat(installation) || 0);
  }
  function rollerCost(area, unitCost) {
    return Math.round((Number(area) || 0) * (Number(unitCost) || 0) * 100) / 100;
  }
  function ringCount(fabricMeters, ringsPerMeter) {
    var count = Math.ceil((Number(fabricMeters) || 0) * (Number(ringsPerMeter) || 0));
    return count % 2 ? count + 1 : count;
  }
  function rodLength(meters) {
    var value = Number(meters) || 0;
    if (!(value > 0)) return 0;
    if (value > 2 && value <= 2.5) return 2.5;
    return Math.ceil(value - 1e-9);
  }
  return Object.freeze({
    pieceArea: pieceArea, finalH: finalH, curtainFabric: curtainFabric,
    rollerFabric: rollerFabric, rollerValue: rollerValue, rollerTotal: rollerTotal,
    rollerCost: rollerCost, ringCount: ringCount, rodLength: rodLength
  });
});
