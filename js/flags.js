/* Soccer United - simplified national flags as inline SVG (30x20) */
(function (SU) {
  "use strict";

  function r(x, y, w, h, c) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>'; }
  function circ(x, y, rad, c) { return '<circle cx="' + x + '" cy="' + y + '" r="' + rad + '" fill="' + c + '"/>'; }
  function poly(pts, c) { return '<polygon points="' + pts + '" fill="' + c + '"/>'; }
  function star(cx, cy, R, c) {
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? R * 0.42 : R;
      pts.push((cx + Math.cos(a) * rr).toFixed(2) + "," + (cy + Math.sin(a) * rr).toFixed(2));
    }
    return poly(pts.join(" "), c);
  }
  function v3(a, b, c) { return r(0, 0, 10, 20, a) + r(10, 0, 10, 20, b) + r(20, 0, 10, 20, c); }
  function h3(a, b, c) { return r(0, 0, 30, 7, a) + r(0, 7, 30, 6, b) + r(0, 13, 30, 7, c); }
  function h2(a, b) { return r(0, 0, 30, 10, a) + r(0, 10, 30, 10, b); }
  function nordic(bg, cr, inner) {
    var s = r(0, 0, 30, 20, bg) + r(8, 0, 5, 20, cr) + r(0, 7.5, 30, 5, cr);
    if (inner) s += r(9.5, 0, 2, 20, inner) + r(0, 9, 30, 2, inner);
    return s;
  }
  function stripes(n, a, b) {
    var s = "", h = 20 / n;
    for (var i = 0; i < n; i++) s += r(0, i * h, 30, h + 0.05, i % 2 ? b : a);
    return s;
  }
  function saltire(bg, c, w) {
    return r(0, 0, 30, 20, bg) + '<path d="M0,0 L30,20 M30,0 L0,20" stroke="' + c + '" stroke-width="' + (w || 3) + '"/>';
  }
  function union(x, y, w, h) {
    var sx = w / 30, sy = h / 20;
    return '<g transform="translate(' + x + ',' + y + ') scale(' + sx + ',' + sy + ')">' +
      saltire("#012169", "#fff", 4) + '<path d="M0,0 L30,20 M30,0 L0,20" stroke="#c8102e" stroke-width="1.5"/>' +
      r(12, 0, 6, 20, "#fff") + r(0, 7, 30, 6, "#fff") + r(13.2, 0, 3.6, 20, "#c8102e") + r(0, 8.2, 30, 3.6, "#c8102e") + "</g>";
  }

  var F = {
    ESP: r(0, 0, 30, 5, "#aa151b") + r(0, 5, 30, 10, "#f1bf00") + r(0, 15, 30, 5, "#aa151b") + r(7, 7.5, 3, 5, "#aa151b"),
    ITA: v3("#009246", "#ffffff", "#ce2b37"),
    FRA: v3("#0055a4", "#ffffff", "#ef4135"),
    ENG: r(0, 0, 30, 20, "#ffffff") + r(13, 0, 4, 20, "#ce1124") + r(0, 8, 30, 4, "#ce1124"),
    GER: h3("#000000", "#dd0000", "#ffce00"),
    NED: h3("#ae1c28", "#ffffff", "#21468b"),
    POR: r(0, 0, 12, 20, "#006600") + r(12, 0, 18, 20, "#ff0000") + circ(12, 10, 4, "#ffcc00") + r(10.4, 8, 3.2, 4.5, "#ffffff"),
    CZE: h2("#ffffff", "#d7141a") + poly("0,0 15,10 0,20", "#11457e"),
    SWE: nordic("#006aa7", "#fecc00"),
    DEN: nordic("#c60c30", "#ffffff"),
    GRE: stripes(9, "#0d5eaf", "#ffffff") + r(0, 0, 11.1, 11.1, "#0d5eaf") + r(4.4, 0, 2.2, 11.1, "#fff") + r(0, 4.4, 11.1, 2.2, "#fff"),
    CRO: h3("#ff0000", "#ffffff", "#171796") + r(12, 5, 6, 7, "#ff0000") + r(12, 5, 2, 2, "#fff") + r(16, 5, 2, 2, "#fff") + r(14, 7, 2, 2, "#fff") + r(12, 9, 2, 2, "#fff") + r(16, 9, 2, 2, "#fff") + r(14, 11, 2, 1, "#fff"),
    TUR: r(0, 0, 30, 20, "#e30a17") + circ(11, 10, 5, "#fff") + circ(12.3, 10, 4, "#e30a17") + star(17.5, 10, 2.6, "#fff"),
    UKR: h2("#0057b7", "#ffd700"),
    RUS: h3("#ffffff", "#0039a6", "#d52b1e"),
    SCG: h3("#0c4076", "#ffffff", "#c6363c"),
    SUI: r(0, 0, 30, 20, "#d52b1e") + r(13, 4, 4, 12, "#fff") + r(9, 8, 12, 4, "#fff"),
    POL: h2("#ffffff", "#dc143c"),
    IRL: v3("#169b62", "#ffffff", "#ff883e"),
    NOR: nordic("#ba0c2f", "#ffffff", "#00205b"),
    BEL: v3("#000000", "#fae042", "#ed2939"),
    SCO: saltire("#0065bd", "#ffffff", 3.5),
    ROU: v3("#002b7f", "#fcd116", "#ce1126"),
    AUT: h3("#ed2939", "#ffffff", "#ed2939"),
    BUL: h3("#ffffff", "#00966e", "#d62612"),
    WAL: h2("#ffffff", "#00b140") + poly("8,13 12,7 17,8 21,5 22,9 19,11 23,15 18,14 14,16", "#d30731"),
    SVK: h3("#ffffff", "#0b4ea2", "#ee1c25") + '<path d="M7,5 h8 v7 q-4,4 -8,0z" fill="#ee1c25" stroke="#fff" stroke-width="0.6"/>' + r(10.4, 6, 1.2, 6, "#fff") + r(8.5, 7.5, 5, 1, "#fff"),
    NIR: r(0, 0, 30, 20, "#ffffff") + r(13, 0, 4, 20, "#cf142b") + r(0, 8, 30, 4, "#cf142b") + star(15, 10, 3.5, "#fff") + r(14, 8.6, 2, 3, "#cf142b"),
    FIN: nordic("#ffffff", "#002f6c"),
    SVN: h3("#ffffff", "#005da4", "#ed1c24") + '<path d="M6,3 h5 v5 q-2.5,3 -5,0z" fill="#005da4" stroke="#ed1c24" stroke-width="0.5"/>',
    BRA: r(0, 0, 30, 20, "#009c3b") + poly("15,2 28,10 15,18 2,10", "#ffdf00") + circ(15, 10, 4.6, "#002776") + '<path d="M10.6,9 q4.5,-1.5 8.8,1.4" stroke="#fff" stroke-width="0.8" fill="none"/>',
    ARG: h3("#74acdf", "#ffffff", "#74acdf") + circ(15, 10, 2, "#f6b40e"),
    MEX: v3("#006847", "#ffffff", "#ce1126") + circ(15, 10, 2.3, "#8c5a2b") + circ(15, 10, 1.2, "#3a7d2c"),
    USA: stripes(13, "#b22234", "#ffffff") + r(0, 0, 13, 10.8, "#3c3b6e") +
      [2, 5, 8, 11].map(function (x) { return [2, 5, 8].map(function (y) { return circ(x, y + 0.5, 0.6, "#fff"); }).join(""); }).join(""),
    ECU: r(0, 0, 30, 10, "#ffdd00") + r(0, 10, 30, 5, "#034ea2") + r(0, 15, 30, 5, "#ed1c24") + circ(15, 10, 2.4, "#6b8e23"),
    PAR: h3("#d52b1e", "#ffffff", "#0038a8") + circ(15, 10, 2, "#ffffff") + '<circle cx="15" cy="10" r="1.8" fill="none" stroke="#2a7a2a" stroke-width="0.5"/>',
    URU: stripes(9, "#ffffff", "#0038a8") + r(0, 0, 11, 11, "#ffffff") + circ(5.5, 5.5, 3, "#fcd116"),
    CRC: r(0, 0, 30, 20, "#002b7f") + r(0, 3.33, 30, 13.33, "#ffffff") + r(0, 6.67, 30, 6.67, "#ce1126"),
    COL: r(0, 0, 30, 10, "#fcd116") + r(0, 10, 30, 5, "#003893") + r(0, 15, 30, 5, "#ce1126"),
    CHI: h2("#ffffff", "#d52b1e") + r(0, 0, 10, 10, "#0039a6") + star(5, 5, 2.6, "#fff"),
    PER: v3("#d91023", "#ffffff", "#d91023"),
    CMR: v3("#007a5e", "#ce1126", "#fcd116") + star(15, 10, 2.8, "#fcd116"),
    CIV: v3("#f77f00", "#ffffff", "#009e60"),
    NGA: v3("#008751", "#ffffff", "#008751"),
    SEN: v3("#00853f", "#fdef42", "#e31b23") + star(15, 10, 2.8, "#00853f"),
    TUN: r(0, 0, 30, 20, "#e70013") + circ(15, 10, 5, "#fff") + circ(14.2, 10, 3.6, "#e70013") + circ(15.4, 10, 3, "#fff") + star(16, 10, 2, "#e70013"),
    GHA: h3("#ce1126", "#fcd116", "#006b3f") + star(15, 10, 3, "#000000"),
    JPN: r(0, 0, 30, 20, "#ffffff") + circ(15, 10, 6, "#bc002d"),
    KOR: r(0, 0, 30, 20, "#ffffff") + '<path d="M10,10 a5,5 0 0,1 10,0z" fill="#cd2e3a"/><path d="M10,10 a5,5 0 0,0 10,0z" fill="#0047a0"/>' +
      circ(12.5, 10, 2.5, "#cd2e3a") + circ(17.5, 10, 2.5, "#0047a0") +
      r(3, 3, 4, 1, "#000") + r(23, 3, 4, 1, "#000") + r(3, 16, 4, 1, "#000") + r(23, 16, 4, 1, "#000"),
    IRN: h3("#239f40", "#ffffff", "#da0000") + circ(15, 10, 1.8, "#da0000"),
    KSA: r(0, 0, 30, 20, "#006c35") + r(7, 7, 16, 2, "#ffffff") + r(8, 12.5, 14, 1, "#ffffff"),
    AUS: r(0, 0, 30, 20, "#00008b") + union(0, 0, 15, 10) + star(7.5, 15, 2.2, "#fff") + star(23, 4, 1.2, "#fff") +
      star(25.5, 9, 1.2, "#fff") + star(21, 10, 1.2, "#fff") + star(23, 16, 1.4, "#fff"),
    CHN: r(0, 0, 30, 20, "#de2910") + star(5, 5, 3, "#ffde00") + star(10, 2, 1, "#ffde00") + star(12, 4, 1, "#ffde00") +
      star(12, 7, 1, "#ffde00") + star(10, 9, 1, "#ffde00")
  };

  SU.flagSVG = function (id, cls) {
    var body = F[id];
    if (!body) {
      var t = SU.getTeam(id);
      body = t ? h2(t.kit.home.shirt, t.kit.home.shorts) : r(0, 0, 30, 20, "#888");
    }
    return '<svg class="' + (cls || "flag") + '" viewBox="0 0 30 20" preserveAspectRatio="none" aria-hidden="true">' + body + "</svg>";
  };
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
