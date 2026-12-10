/* Soccer United - International Cup (32 teams, 8 groups, single-match knockout) */
(function (SU) {
  "use strict";

  var STORAGE_KEY = "soccer-united.cup.v1";

  // Default field of 32 nations, with regional quotas.
  var DEFAULT_FIELD = [
    // Europe (14)
    "GER", "ITA", "FRA", "ENG", "ESP", "NED", "POR", "CZE", "SWE", "CRO", "UKR", "SUI", "POL", "SCG",
    // South America (5)
    "BRA", "ARG", "ECU", "PAR", "URU",
    // North & Central America (3)
    "MEX", "USA", "CRC",
    // Africa (5)
    "CIV", "GHA", "TUN", "CMR", "NGA",
    // Asia & Oceania (5)
    "JPN", "KOR", "IRN", "KSA", "AUS"
  ];

  var GROUP_LETTERS = "ABCDEFGH";
  var GROUP_FIXTURES = [[[0, 1], [2, 3]], [[0, 2], [3, 1]], [[3, 0], [1, 2]]];

  var ROUND_NAMES = {
    G1: "Fase de grupos · Jornada 1",
    G2: "Fase de grupos · Jornada 2",
    G3: "Fase de grupos · Jornada 3",
    R16: "Octavos de final",
    QF: "Cuartos de final",
    SF: "Semifinales",
    F: "Final"
  };
  var KO_ORDER = ["R16", "QF", "SF", "F"];
  SU.ROUND_NAMES = ROUND_NAMES;
  SU.GROUP_LETTERS = GROUP_LETTERS;

  function teamStrength(id) {
    var t = SU.getTeam(id);
    return t ? t.ratings.overall : 0;
  }

  // ---------- participants & draw ----------
  function buildField(userTeamId) {
    SU.initTeams();
    var field = DEFAULT_FIELD.filter(function (id) { return !!SU.getTeam(id); });
    // If any default team is missing from the data, fill with best remaining teams.
    if (field.length < 32) {
      var rest = SU.allTeams().filter(function (t) { return field.indexOf(t.id) < 0; })
        .sort(function (a, b) { return b.ratings.overall - a.ratings.overall; });
      while (field.length < 32 && rest.length) field.push(rest.shift().id);
    }
    if (field.indexOf(userTeamId) < 0) {
      var region = SU.getTeam(userTeamId).region;
      var sameRegion = field.filter(function (id) { return SU.getTeam(id).region === region; });
      var pool = sameRegion.length ? sameRegion : field;
      pool.sort(function (a, b) { return teamStrength(a) - teamStrength(b); });
      field[field.indexOf(pool[0])] = userTeamId;
    }
    return field;
  }

  function regionLimit(region) { return region === "EUR" ? 2 : 1; }

  function drawGroups(field, rng) {
    var sorted = field.slice().sort(function (a, b) { return teamStrength(b) - teamStrength(a); });
    var pots = [sorted.slice(0, 8), sorted.slice(8, 16), sorted.slice(16, 24), sorted.slice(24, 32)];
    for (var attempt = 0; attempt < 500; attempt++) {
      var groups = [[], [], [], [], [], [], [], []];
      var ok = true;
      for (var p = 0; p < 4 && ok; p++) {
        var pot = SU.shuffle(pots[p], rng);
        for (var k = 0; k < pot.length && ok; k++) {
          var id = pot[k], region = SU.getTeam(id).region;
          var options = [];
          for (var g = 0; g < 8; g++) {
            if (groups[g].length !== p) continue;
            var same = groups[g].filter(function (x) { return SU.getTeam(x).region === region; }).length;
            if (same < regionLimit(region)) options.push(g);
          }
          if (!options.length) { ok = false; break; }
          groups[SU.pick(options, rng)].push(id);
        }
      }
      if (ok) return groups;
    }
    // Fallback: no regional constraints.
    var gs = [[], [], [], [], [], [], [], []];
    pots.forEach(function (pot) {
      SU.shuffle(pot, rng).forEach(function (id, i) { gs[i].push(id); });
    });
    return gs;
  }

  // ---------- creation ----------
  SU.createCup = function (userTeamId, settings) {
    SU.initTeams();
    var seed = Math.floor(Math.random() * 1e9);
    var rng = SU.makeRng(seed);
    var field = buildField(userTeamId);
    var groups = drawGroups(field, rng);
    var user = SU.getTeam(userTeamId);
    var cup = {
      version: 1,
      seed: seed,
      userTeam: userTeamId,
      settings: settings || { difficulty: 2, duration: 5 },
      teams: field,
      groups: groups,
      rounds: [],
      current: 0,
      status: "playing", // playing | eliminated | champion | finished
      eliminatedIn: null,
      lineup: {
        formation: user.defaultFormation,
        idx: user.squad.map(function (p, i) { return i; })
      }
    };
    var fid = 1;
    GROUP_FIXTURES.forEach(function (md, m) {
      var round = { key: "G" + (m + 1), type: "group", fixtures: [] };
      groups.forEach(function (g, gi) {
        md.forEach(function (pair) {
          round.fixtures.push({ id: fid++, group: gi, home: g[pair[0]], away: g[pair[1]], result: null });
        });
      });
      cup.rounds.push(round);
    });
    return cup;
  };

  // ---------- results / standings ----------
  SU.fixtureWinner = function (f) {
    var r = f.result;
    if (!r) return null;
    if (r.hg > r.ag) return f.home;
    if (r.ag > r.hg) return f.away;
    if (r.ph != null) return r.ph > r.pa ? f.home : f.away;
    return null;
  };
  SU.fixtureLoser = function (f) {
    var w = SU.fixtureWinner(f);
    return w == null ? null : (w === f.home ? f.away : f.home);
  };

  function groupFixtures(cup, gi) {
    var list = [];
    cup.rounds.forEach(function (r) {
      if (r.type !== "group") return;
      r.fixtures.forEach(function (f) { if (f.group === gi) list.push(f); });
    });
    return list;
  }

  SU.groupTable = function (cup, gi) {
    var rows = {};
    cup.groups[gi].forEach(function (id) {
      rows[id] = { id: id, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, dg: 0, pts: 0 };
    });
    var fixtures = groupFixtures(cup, gi);
    fixtures.forEach(function (f) {
      if (!f.result) return;
      var h = rows[f.home], a = rows[f.away], r = f.result;
      h.pj++; a.pj++;
      h.gf += r.hg; h.gc += r.ag; a.gf += r.ag; a.gc += r.hg;
      if (r.hg > r.ag) { h.g++; a.p++; h.pts += 3; }
      else if (r.hg < r.ag) { a.g++; h.p++; a.pts += 3; }
      else { h.e++; a.e++; h.pts++; a.pts++; }
    });
    var list = Object.keys(rows).map(function (k) { var r = rows[k]; r.dg = r.gf - r.gc; return r; });

    function h2h(x, y) {
      var pts = 0;
      fixtures.forEach(function (f) {
        if (!f.result) return;
        if (f.home === x && f.away === y) pts += f.result.hg > f.result.ag ? 3 : f.result.hg === f.result.ag ? 1 : 0;
        if (f.away === x && f.home === y) pts += f.result.ag > f.result.hg ? 3 : f.result.hg === f.result.ag ? 1 : 0;
      });
      return pts;
    }
    list.sort(function (a, b) {
      return (b.pts - a.pts) || (b.dg - a.dg) || (b.gf - a.gf) ||
        (h2h(b.id, a.id) - h2h(a.id, b.id)) || (teamStrength(b.id) - teamStrength(a.id)) ||
        (a.id < b.id ? -1 : 1);
    });
    return list;
  };

  // ---------- knockout generation ----------
  function buildKnockout(cup, key) {
    var round = { key: key, type: "ko", fixtures: [] };
    var fid = 1000 + KO_ORDER.indexOf(key) * 100;
    if (key === "R16") {
      var t = [];
      for (var g = 0; g < 8; g++) t.push(SU.groupTable(cup, g));
      // 1A-2B, 1C-2D, 1E-2F, 1G-2H, 1B-2A, 1D-2C, 1F-2E, 1H-2G
      var pairs = [[0, 1], [2, 3], [4, 5], [6, 7], [1, 0], [3, 2], [5, 4], [7, 6]];
      pairs.forEach(function (p) {
        round.fixtures.push({ id: fid++, home: t[p[0]][0].id, away: t[p[1]][1].id, result: null,
          label: "1º " + GROUP_LETTERS[p[0]] + " - 2º " + GROUP_LETTERS[p[1]] });
      });
    } else {
      var prev = cup.rounds[cup.rounds.length - 1];
      for (var i = 0; i < prev.fixtures.length; i += 2) {
        round.fixtures.push({ id: fid++, home: SU.fixtureWinner(prev.fixtures[i]),
          away: SU.fixtureWinner(prev.fixtures[i + 1]), result: null });
      }
    }
    return round;
  }

  // ---------- quick simulation ----------
  var meanOffset = null;
  function attackIndex(r) { return r.att * 0.55 + r.mid * 0.45; }
  function defenceIndex(r) { return r.def * 0.6 + r.mid * 0.25 + r.gk * 0.15; }
  function computeOffset() {
    if (meanOffset != null) return meanOffset;
    var teams = SU.allTeams(), s = 0;
    teams.forEach(function (t) { s += attackIndex(t.ratings) - defenceIndex(t.ratings); });
    meanOffset = teams.length ? s / teams.length : 0;
    return meanOffset;
  }

  SU.expectedGoals = function (rA, rD) {
    var x = attackIndex(rA) - defenceIndex(rD) - computeOffset();
    return SU.clamp(1.25 * Math.exp(0.06 * x), 0.15, 5);
  };

  function scorerWeight(p, slotPos) {
    var w = { GK: 0, CB: 0.35, LB: 0.3, RB: 0.3, DM: 0.6, CM: 1.1, LM: 1.4, RM: 1.4, AM: 2.2, LW: 2.6, RW: 2.6, ST: 4.2 }[slotPos] || 1;
    return w * Math.pow(p.sht / 75, 3);
  }

  function pickScorer(side, rng) {
    var form = SU.FORMATIONS[side.formation];
    var ws = side.xi.map(function (p, i) { return scorerWeight(p, form[i][0]); });
    return SU.weightedPick(side.xi, ws, rng);
  }

  function addGoals(result, n, side, teamKey, minFrom, minTo, rng) {
    for (var i = 0; i < n; i++) {
      var p = pickScorer(side, rng);
      result.scorers.push({ team: teamKey, name: p.name, num: p.num, min: SU.randInt(minFrom, minTo, rng) });
    }
  }

  function penaltyShootout(sideH, sideA, rng) {
    var takers = function (side) {
      return side.xi.slice(1).sort(function (a, b) { return b.sht - a.sht; });
    };
    var th = takers(sideH), ta = takers(sideA);
    var gkH = sideH.xi[0], gkA = sideA.xi[0];
    var h = 0, a = 0, i;
    function kick(p, keeper) { return rng() < SU.clamp(0.76 + (p.sht - keeper.gk) / 300, 0.55, 0.92); }
    for (i = 0; i < 5; i++) {
      if (kick(th[i % th.length], gkA)) h++;
      if (h > a + (5 - i)) break;
      if (kick(ta[i % ta.length], gkH)) a++;
      if (a > h + (4 - i) || h > a + (4 - i)) break;
    }
    while (h === a) {
      if (kick(th[i % th.length], gkA)) h++;
      if (kick(ta[i % ta.length], gkH)) a++;
      i++;
    }
    return [h, a];
  }

  SU.simulatePenalties = function (h, a, rng) { return penaltyShootout(h, a, rng || SU.rand); };

  // Simulate a match between two sides (see SU.makeSide).
  SU.simulateMatch = function (sideH, sideA, knockout, rng) {
    rng = rng || SU.rand;
    var lh = SU.expectedGoals(sideH.ratings, sideA.ratings);
    var la = SU.expectedGoals(sideA.ratings, sideH.ratings);
    var res = { hg: SU.poisson(lh, rng), ag: SU.poisson(la, rng), et: false, ph: null, pa: null, scorers: [], simulated: true };
    addGoals(res, res.hg, sideH, "home", 1, 90, rng);
    addGoals(res, res.ag, sideA, "away", 1, 90, rng);
    if (knockout && res.hg === res.ag) {
      res.et = true;
      var eh = SU.poisson(lh / 3, rng), ea = SU.poisson(la / 3, rng);
      res.hg += eh; res.ag += ea;
      addGoals(res, eh, sideH, "home", 91, 120, rng);
      addGoals(res, ea, sideA, "away", 91, 120, rng);
      if (res.hg === res.ag) {
        var p = penaltyShootout(sideH, sideA, rng);
        res.ph = p[0]; res.pa = p[1];
      }
    }
    res.scorers.sort(function (a, b) { return a.min - b.min; });
    return res;
  };

  SU.cupSide = function (cup, teamId) {
    var team = SU.getTeam(teamId);
    if (teamId === cup.userTeam) return SU.makeSide(team, cup.lineup.formation, cup.lineup.idx);
    return SU.makeSide(team);
  };

  // ---------- flow ----------
  SU.currentRound = function (cup) { return cup.rounds[cup.current]; };

  SU.userFixture = function (cup) {
    var r = SU.currentRound(cup);
    if (!r || cup.status !== "playing") return null;
    for (var i = 0; i < r.fixtures.length; i++) {
      var f = r.fixtures[i];
      if (f.home === cup.userTeam || f.away === cup.userTeam) return f;
    }
    return null;
  };

  // Record the user's result, simulate the rest of the round and advance.
  SU.completeRound = function (cup, userResult) {
    var round = SU.currentRound(cup);
    var uf = SU.userFixture(cup);
    if (uf && userResult) uf.result = userResult;
    var rng = SU.makeRng(cup.seed + cup.current * 7919 + 13);
    round.fixtures.forEach(function (f) {
      if (!f.result) {
        f.result = SU.simulateMatch(SU.cupSide(cup, f.home), SU.cupSide(cup, f.away), round.type === "ko", rng);
      }
    });
    advance(cup);
  };

  function advance(cup) {
    var round = SU.currentRound(cup);
    var userId = cup.userTeam;
    var key = round.key;
    var nextKey = null;
    if (key === "G1") nextKey = null;
    if (key === "G3") nextKey = "R16";
    else if (KO_ORDER.indexOf(key) >= 0 && key !== "F") nextKey = KO_ORDER[KO_ORDER.indexOf(key) + 1];

    if (key === "G3" && cup.status === "playing") {
      var gi = groupOf(cup, userId);
      var table = SU.groupTable(cup, gi);
      if (table[0].id !== userId && table[1].id !== userId) {
        cup.status = "eliminated";
        cup.eliminatedIn = key;
      }
    }
    if (round.type === "ko" && cup.status === "playing") {
      var uf = null;
      round.fixtures.forEach(function (f) { if (f.home === userId || f.away === userId) uf = f; });
      if (uf) {
        if (SU.fixtureWinner(uf) !== userId) { cup.status = "eliminated"; cup.eliminatedIn = key; }
        else if (key === "F") cup.status = "champion";
      }
    }
    if (key === "F") {
      cup.champion = SU.fixtureWinner(round.fixtures[0]);
      cup.runnerUp = SU.fixtureLoser(round.fixtures[0]);
      if (cup.status === "playing") cup.status = "finished";
      cup.finished = true;
      return;
    }
    if (nextKey) cup.rounds.push(buildKnockout(cup, nextKey));
    cup.current++;
  }

  // Simulate everything left (used after elimination to see who wins).
  SU.simulateToEnd = function (cup) {
    var guard = 0;
    while (!cup.finished && guard++ < 20) SU.completeRound(cup, null);
  };

  function groupOf(cup, id) {
    for (var g = 0; g < cup.groups.length; g++) if (cup.groups[g].indexOf(id) >= 0) return g;
    return -1;
  }
  SU.groupOf = groupOf;

  SU.topScorers = function (cup, limit) {
    var map = {};
    cup.rounds.forEach(function (r) {
      r.fixtures.forEach(function (f) {
        if (!f.result) return;
        f.result.scorers.forEach(function (s) {
          if (s.og) return;
          var teamId = s.team === "home" ? f.home : f.away;
          var k = teamId + "|" + s.name;
          if (!map[k]) map[k] = { team: teamId, name: s.name, goals: 0 };
          map[k].goals++;
        });
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.goals - a.goals || (a.name < b.name ? -1 : 1); })
      .slice(0, limit || 10);
  };

  SU.userMatches = function (cup) {
    var list = [];
    cup.rounds.forEach(function (r) {
      r.fixtures.forEach(function (f) {
        if (f.home === cup.userTeam || f.away === cup.userTeam) list.push({ round: r, fixture: f });
      });
    });
    return list;
  };

  // ---------- persistence ----------
  SU.saveCup = function (cup) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cup)); } catch (e) { /* ignore */ }
  };
  SU.loadCup = function () {
    try {
      var s = localStorage.getItem(STORAGE_KEY);
      if (!s) return null;
      var cup = JSON.parse(s);
      if (!cup || cup.version !== 1 || !SU.getTeam(cup.userTeam)) return null;
      return cup;
    } catch (e) { return null; }
  };
  SU.clearCup = function () {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  };
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
