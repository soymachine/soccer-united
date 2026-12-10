/* Soccer United - core utilities, formations and team helpers */
(function (SU) {
  "use strict";

  // ---------- random ----------
  // Small seedable PRNG (mulberry32). SU.rand() is the default generator.
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  SU.makeRng = makeRng;
  SU.rand = Math.random;

  SU.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  SU.lerp = function (a, b, t) { return a + (b - a) * t; };
  SU.randRange = function (a, b, rng) { return a + (b - a) * (rng || SU.rand)(); };
  SU.randInt = function (a, b, rng) { return Math.floor(a + (b - a + 1) * (rng || SU.rand)()); };
  SU.pick = function (arr, rng) { return arr[Math.floor((rng || SU.rand)() * arr.length)]; };
  SU.shuffle = function (arr, rng) {
    var r = rng || SU.rand, a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  SU.gauss = function (rng) {
    var r = rng || SU.rand, u = 1 - r(), v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  SU.poisson = function (lambda, rng) {
    var r = rng || SU.rand, L = Math.exp(-lambda), k = 0, p = 1;
    do { k++; p *= r(); } while (p > L);
    return k - 1;
  };
  SU.weightedPick = function (items, weights, rng) {
    var total = 0, i;
    for (i = 0; i < weights.length; i++) total += weights[i];
    var x = (rng || SU.rand)() * total;
    for (i = 0; i < items.length; i++) { x -= weights[i]; if (x <= 0) return items[i]; }
    return items[items.length - 1];
  };

  // ---------- formations ----------
  // Slot coordinates: fx 0..1 = left..right (looking at the opponent goal),
  // fy 0..1 = own goal line..opponent goal line.
  SU.FORMATIONS = {
    "4-4-2": [
      ["GK", .50, .03], ["LB", .14, .22], ["CB", .38, .18], ["CB", .62, .18], ["RB", .86, .22],
      ["LM", .14, .45], ["CM", .38, .40], ["CM", .62, .40], ["RM", .86, .45],
      ["ST", .38, .64], ["ST", .62, .64]
    ],
    "4-3-3": [
      ["GK", .50, .03], ["LB", .14, .22], ["CB", .38, .18], ["CB", .62, .18], ["RB", .86, .22],
      ["CM", .28, .42], ["DM", .50, .33], ["CM", .72, .42],
      ["LW", .15, .63], ["ST", .50, .67], ["RW", .85, .63]
    ],
    "3-5-2": [
      ["GK", .50, .03], ["CB", .26, .19], ["CB", .50, .16], ["CB", .74, .19],
      ["LM", .10, .45], ["CM", .32, .42], ["DM", .50, .32], ["CM", .68, .42], ["RM", .90, .45],
      ["ST", .38, .65], ["ST", .62, .65]
    ],
    "4-5-1": [
      ["GK", .50, .03], ["LB", .14, .22], ["CB", .38, .18], ["CB", .62, .18], ["RB", .86, .22],
      ["LM", .12, .46], ["CM", .32, .43], ["DM", .50, .33], ["CM", .68, .43], ["RM", .88, .46],
      ["ST", .50, .66]
    ],
    "4-2-3-1": [
      ["GK", .50, .03], ["LB", .14, .22], ["CB", .38, .18], ["CB", .62, .18], ["RB", .86, .22],
      ["DM", .38, .34], ["DM", .62, .34],
      ["LM", .15, .52], ["AM", .50, .52], ["RM", .85, .52],
      ["ST", .50, .68]
    ],
    "4-3-1-2": [
      ["GK", .50, .03], ["LB", .14, .22], ["CB", .38, .18], ["CB", .62, .18], ["RB", .86, .22],
      ["CM", .28, .40], ["DM", .50, .32], ["CM", .72, .40],
      ["AM", .50, .52],
      ["ST", .38, .66], ["ST", .62, .66]
    ]
  };
  SU.FORMATION_NAMES = Object.keys(SU.FORMATIONS);

  SU.POS_GROUP = {
    GK: "GK", CB: "DEF", LB: "DEF", RB: "DEF",
    DM: "MID", CM: "MID", LM: "MID", RM: "MID", AM: "MID",
    LW: "FWD", RW: "FWD", ST: "FWD"
  };
  SU.POS_LABEL = {
    GK: "PO", CB: "DFC", LB: "LI", RB: "LD", DM: "MCD", CM: "MC",
    LM: "MI", RM: "MD", AM: "MP", LW: "EI", RW: "ED", ST: "DC"
  };

  SU.REGION_NAMES = {
    EUR: "Europa", SAM: "Sudamérica", NCA: "Norte y Centroamérica", AFR: "África", ASI: "Asia y Oceanía"
  };

  // ---------- teams ----------
  var teamIndex = null;

  function playerFromRow(row, idx) {
    return {
      idx: idx,
      name: row[0], pos: row[1], num: row[2],
      spd: row[3], sht: row[4], pas: row[5], dri: row[6], def: row[7], sta: row[8], gk: row[9]
    };
  }

  function avg(list, f) {
    if (!list.length) return 60;
    var s = 0;
    for (var i = 0; i < list.length; i++) s += f(list[i]);
    return s / list.length;
  }

  // Overall rating of a player for a positional group.
  SU.playerOverall = function (p, pos) {
    var g = SU.POS_GROUP[pos || p.pos];
    if (g === "GK") return Math.round(p.gk * 0.85 + p.sta * 0.05 + p.pas * 0.1);
    if (g === "DEF") return Math.round(p.def * 0.45 + p.spd * 0.15 + p.sta * 0.15 + p.pas * 0.15 + p.dri * 0.1);
    if (g === "MID") return Math.round(p.pas * 0.3 + p.dri * 0.2 + p.def * 0.15 + p.sta * 0.15 + p.sht * 0.1 + p.spd * 0.1);
    return Math.round(p.sht * 0.35 + p.dri * 0.25 + p.spd * 0.25 + p.pas * 0.1 + p.sta * 0.05);
  };

  // Compute team strengths from a starting XI (array of players, slot order).
  SU.teamRatings = function (team, lineup) {
    var form = SU.FORMATIONS[team.formation];
    var xi = lineup || team.players.slice(0, 11);
    var gk = [], def = [], mid = [], fwd = [];
    xi.forEach(function (p, i) {
      var g = SU.POS_GROUP[form[i][0]];
      if (g === "GK") gk.push(p); else if (g === "DEF") def.push(p); else if (g === "MID") mid.push(p); else fwd.push(p);
    });
    var attackers = fwd.concat(mid.filter(function (p) { return p.pos === "AM" || p.pos === "LM" || p.pos === "RM"; }));
    if (!attackers.length) attackers = fwd;
    var r = {
      gk: avg(gk, function (p) { return p.gk; }),
      def: avg(def, function (p) { return p.def * 0.65 + p.spd * 0.15 + p.sta * 0.2; }) * 0.85 +
           avg(mid, function (p) { return p.def; }) * 0.15,
      mid: avg(mid, function (p) { return p.pas * 0.45 + p.dri * 0.25 + p.sta * 0.15 + p.def * 0.15; }),
      att: avg(attackers, function (p) { return p.sht * 0.45 + p.dri * 0.3 + p.spd * 0.25; })
    };
    r.overall = Math.round(r.gk * 0.1 + r.def * 0.3 + r.mid * 0.3 + r.att * 0.3);
    return r;
  };

  SU.stars = function (overall) {
    // 0.5 .. 5 stars
    var s = (overall - 64) / 4;
    return SU.clamp(Math.round(s * 2) / 2, 0.5, 5);
  };

  SU.initTeams = function () {
    if (teamIndex) return;
    teamIndex = {};
    (SU.TEAMS || []).forEach(function (t) {
      if (!t._init) {
        t.squad = t.players.map(playerFromRow);
        t.players = t.squad;
        if (!SU.FORMATIONS[t.formation]) t.formation = "4-4-2";
        t.defaultFormation = t.formation;
        t.ratings = SU.teamRatings(t);
        t._init = true;
      }
      teamIndex[t.id] = t;
    });
  };

  SU.getTeam = function (id) { SU.initTeams(); return teamIndex[id]; };
  SU.allTeams = function () { SU.initTeams(); return SU.TEAMS.slice(); };

  // A "side" is a team prepared for a given match: formation + XI + bench.
  // lineupIdx: array of 16 squad indexes (first 11 = starters, in slot order).
  SU.makeSide = function (team, formation, lineupIdx) {
    var idx = lineupIdx || team.squad.map(function (p, i) { return i; });
    var form = formation || team.formation;
    var players = idx.map(function (i) { return team.squad[i]; });
    var xi = players.slice(0, 11);
    return {
      team: team,
      formation: form,
      xi: xi,
      bench: players.slice(11),
      ratings: SU.teamRatings({ formation: form }, xi)
    };
  };

  // Pick the kit that contrasts most with the opponent's home shirt.
  function hexToRgb(h) {
    var n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function colorDist(a, b) {
    var x = hexToRgb(a), y = hexToRgb(b);
    var dr = x[0] - y[0], dg = x[1] - y[1], db = x[2] - y[2];
    return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
  }
  SU.colorDist = colorDist;
  SU.chooseKits = function (homeTeam, awayTeam) {
    var hk = homeTeam.kit.home;
    var ak = awayTeam.kit.home;
    if (colorDist(hk.shirt, ak.shirt) < 70 ||
        (colorDist(hk.shirt, ak.shirt) < 110 && colorDist(hk.shorts, ak.shorts) < 60)) {
      ak = awayTeam.kit.away;
      if (colorDist(hk.shirt, ak.shirt) < 70) ak = awayTeam.kit.home; // fallback, rare
    }
    return { home: hk, away: ak };
  };

  SU.formatClock = function (gameSeconds) {
    var m = Math.floor(gameSeconds / 60), s = Math.floor(gameSeconds % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  };
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
