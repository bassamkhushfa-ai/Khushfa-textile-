/* Pure calculation helpers shared by the curtain and roller screens. */
(function(root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KhushfaMeasureUtils = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function() {
  var MIN_AREA = 2, HEIGHT_ALLOWANCE_CM = 25, RINGS_PER_M = 6;
  function num(value) { return parseFloat(value) || 0; }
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
  function roomFabricTotal(values) {
    var total = 0;
    (Array.isArray(values) ? values : []).forEach(function(value) {
      total += Number(value) || 0;
    });
    return Math.round(total * 10) / 10;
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
  function rollerPieceCount(value) {
    var count = parseInt(value, 10);
    if (!(count > 0)) return 0;
    return Math.min(count, 100);
  }
  function curtainLiningDefault(window, fabric) {
    var w = window || {}, chiffon = parseFloat(w.chm) || 0;
    return (w.velvet && chiffon > 0) ? chiffon : fabric;
  }
  function curtainWindowCost(prices, window, metrics) {
    var p = prices || {}, w = window || {}, m = metrics || {}, total = 0;
    var fabric = Number(m.fabric) || 0, fabricBase = 0, chiffon = 0, velvet = 0, lining = 0;
    if (w.velvet && (num(w.chm) + num(w.vlm)) > 0) {
      chiffon = num(w.chm); velvet = num(w.vlm);
    } else fabricBase = fabric;
    if (w.lining) {
      var enteredLining = parseFloat(w.lm);
      lining = enteredLining > 0 ? enteredLining : (Number(m.liningDefault) || 0);
    }
    total += fabricBase * num(p.fab) + chiffon * num(p.chf) + velvet * num(p.vel)
      + fabric * num(p.tail) + lining * num(p.lin) + lining * num(p.ltail);
    var layers = Math.max(1, Number(m.layers) || 1);
    if (num(w.w) > 0) total += layers * num(p.inst);
    for (var q = 1; q <= layers; q++) total += num(w["rl" + q]) * num(w["rp" + q]);
    if (m.hasRings) total += (Number(m.rings) || 0) * num(p.ring);
    return Math.round(total * 100) / 100;
  }
  function curtainWindowBreakdown(prices, windows, metricsList, roomTotal) {
    var p = prices || {}, wins = Array.isArray(windows) ? windows : [];
    var metrics = Array.isArray(metricsList) ? metricsList : [];
    if (!wins.length) return [];
    var baseTotal = num(p.bases) * num(p.basev), allocated = 0;
    return wins.map(function(w, index) {
      var value;
      if (index === wins.length - 1) {
        value = Math.round(((Number(roomTotal) || 0) - allocated) * 100) / 100;
      } else {
        value = Math.round((curtainWindowCost(p, w, metrics[index] || {})
          + baseTotal / wins.length) * 100) / 100;
        allocated += value;
      }
      return value;
    });
  }
  function curtainRoomPrice(prices, windows, metricsList) {
    var p = prices || {}, wins = Array.isArray(windows) ? windows : [];
    var metrics = Array.isArray(metricsList) ? metricsList : [];
    var fm = 0, fb = 0, cm = 0, vm = 0, lm = 0, rm = 0, rt = 0, nw = 0, rings = 0;
    var rodMap = {};
    wins.forEach(function(w, index) {
      var m = metrics[index] || {}, fabric = Number(m.fabric) || 0;
      if (m.hasRings) rings += Number(m.rings) || 0;
      fm += fabric;
      if (w.velvet && (num(w.chm) + num(w.vlm)) > 0) {
        cm += num(w.chm); vm += num(w.vlm);
      } else fb += fabric;
      if (w.lining) {
        var enteredLining = parseFloat(w.lm);
        lm += enteredLining > 0 ? enteredLining : (Number(m.liningDefault) || 0);
      }
      var windowMeters = num(w.w) / 100;
      var layers = Math.max(1, Number(m.layers) || 1);
      if (windowMeters > 0) nw += layers;
      for (var q = 1; q <= layers; q++) {
        var rodLength = num(w["rl" + q]), rodPrice = num(w["rp" + q]);
        rm += rodLength; rt += rodLength * rodPrice;
        if (rodLength > 0) rodMap[rodPrice] = (rodMap[rodPrice] || 0) + rodLength;
      }
    });
    fm = Math.round(fm * 10) / 10; fb = Math.round(fb * 10) / 10;
    cm = Math.round(cm * 10) / 10; vm = Math.round(vm * 10) / 10;
    lm = Math.round(lm * 10) / 10;
    var rows = [
      ["القماش", fb, num(p.fab), "م"], ["الشيفون", cm, num(p.chf), "م"],
      ["المخمل", vm, num(p.vel), "م"], ["أجور الخياط", fm, num(p.tail), "م"],
      ["البطانة", lm, num(p.lin), "م"], ["أجور خياطة البطانة", lm, num(p.ltail), "م"]
    ];
    Object.keys(rodMap).forEach(function(key) {
      rows.push(["ثمن سياخ", Math.round(rodMap[key] * 100) / 100, parseFloat(key) || 0, "م"]);
    });
    rows.push(["الحلقات", rings, num(p.ring), "حلقة"]);
    rows.push(["قواعد", num(p.bases), num(p.basev), "قاعدة"]);
    rows.push(["التركيب", nw, num(p.inst), "تركيب"]);
    var total = 0;
    rows.forEach(function(row) {
      if (row.length < 5) row.push(row[1] * row[2]);
      total += row[4];
    });
    return { rows: rows, total: total, rodMeters: rm, rodCost: rt };
  }
  return Object.freeze({
    pieceArea: pieceArea, finalH: finalH, curtainFabric: curtainFabric,
    rollerFabric: rollerFabric, rollerValue: rollerValue, roomFabricTotal: roomFabricTotal, rollerTotal: rollerTotal,
    rollerCost: rollerCost, ringCount: ringCount, rodLength: rodLength, RINGS_PER_M: RINGS_PER_M,
    rollerPieceCount: rollerPieceCount, curtainLiningDefault: curtainLiningDefault,
    curtainWindowCost: curtainWindowCost, curtainWindowBreakdown: curtainWindowBreakdown,
    curtainRoomPrice: curtainRoomPrice
  });
});
