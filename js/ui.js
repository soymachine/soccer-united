/* Soccer United - UI screens and game flow */
(function (SU) {
  "use strict";

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function flag(id, cls) { return SU.flagSVG(id, cls); }
  function tname(id) { var t = SU.getTeam(id); return t ? esc(t.name) : "?"; }
  function starsHTML(v) {
    var s = "";
    for (var i = 1; i <= 5; i++) s += v >= i ? "★" : v >= i - 0.5 ? "⯪" : '<span class="off">★</span>';
    return '<span class="stars">' + s + "</span>";
  }

  var SETTINGS_KEY = "soccer-united.settings";
  var state = {
    screen: "title", prev: "title", cup: null, region: "ALL", selected: null,
    settings: loadSettings(), lineupSel: null, hubTab: "groups"
  };

  function loadSettings() {
    try {
      var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      if (s && s.difficulty != null && s.duration) return s;
    } catch (e) { /* ignore */ }
    return { difficulty: 2, duration: 5, sound: true };
  }
  function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (e) { /* ignore */ } }

  function show(name) {
    if (state.screen !== name) state.prev = state.screen;
    state.screen = name;
    $$(".screen").forEach(function (s) { s.classList.toggle("active", s.id === "screen-" + name); });
    var el = $("#screen-" + name);
    if (el) el.scrollTop = 0;
    if (name === "title") renderTitle();
    if (name === "select") renderSelect();
    if (name === "hub") renderHub();
  }

  // ---------- title ----------
  function renderTitle() {
    var saved = SU.loadCup();
    var btn = $("#btn-continue");
    btn.hidden = !saved;
    if (saved) btn.textContent = "Continuar copa (" + SU.getTeam(saved.userTeam).name + ")";
  }

  // ---------- team select ----------
  function renderSelect() {
    var tabs = $("#region-tabs");
    var regions = [["ALL", "Todas"]].concat(Object.keys(SU.REGION_NAMES).map(function (k) { return [k, SU.REGION_NAMES[k]]; }));
    tabs.innerHTML = regions.map(function (r) {
      return '<button data-region="' + r[0] + '"' + (state.region === r[0] ? ' class="active"' : "") + ">" + r[1] + "</button>";
    }).join("");
    var teams = SU.allTeams().filter(function (t) { return state.region === "ALL" || t.region === state.region; })
      .sort(function (a, b) { return b.ratings.overall - a.ratings.overall || (a.name < b.name ? -1 : 1); });
    $("#team-grid").innerHTML = teams.map(function (t) {
      return '<button class="team-card' + (state.selected === t.id ? " sel" : "") + '" data-team="' + t.id + '">' +
        flag(t.id) + '<div><div class="tc-name">' + esc(t.name) + "</div>" + starsHTML(SU.stars(t.ratings.overall)) + "</div></button>";
    }).join("");
    renderDetail();
  }

  function renderDetail() {
    var box = $("#team-detail");
    var t = state.selected ? SU.getTeam(state.selected) : null;
    var st = state.settings;
    var settingsHTML = '<div class="settings">' +
      '<label>Dificultad<select id="set-diff">' + SU.LEVELS.map(function (l, i) {
        return '<option value="' + i + '"' + (st.difficulty === i ? " selected" : "") + ">" + l.name + "</option>";
      }).join("") + "</select></label>" +
      '<label>Duración del partido<select id="set-dur">' + [3, 5, 8, 10, 15].map(function (m) {
        return '<option value="' + m + '"' + (st.duration === m ? " selected" : "") + ">" + m + " minutos</option>";
      }).join("") + "</select></label></div>";
    if (!t) {
      box.innerHTML = "<h3>Tu selección</h3><p>Elige una selección de la lista o deja que el azar decida.</p>" +
        '<div class="row"><button class="btn" id="btn-random">🎲 Equipo al azar</button></div>' + settingsHTML;
      return;
    }
    var r = t.ratings;
    function bar(label, v) {
      return '<div class="rbar"><span>' + label + '</span><div class="track"><div class="fill" style="width:' +
        Math.round(SU.clamp((v - 50) / 45, 0.05, 1) * 100) + '%"></div></div><span>' + Math.round(v) + "</span></div>";
    }
    var stars = t.squad.slice().sort(function (a, b) { return SU.playerOverall(b) - SU.playerOverall(a); }).slice(0, 5);
    var inField = state.cupFieldPreview ? "" : "";
    box.innerHTML = '<div class="detail-head">' + flag(t.id, "flag big") + '<div><div class="name">' + esc(t.name) +
      '</div><div class="sub">' + SU.REGION_NAMES[t.region] + " · " + t.defaultFormation + "</div>" +
      starsHTML(SU.stars(r.overall)) + "</div></div>" +
      bar("Ataque", r.att) + bar("Medio", r.mid) + bar("Defensa", r.def) + bar("Portero", r.gk) +
      "<h3 style='margin-top:14px'>Jugadores clave</h3><ul class='key-players'>" + stars.map(function (p) {
        return "<li><span>" + p.num + ". " + esc(p.name) + " <small>(" + SU.POS_LABEL[p.pos] + ")</small></span><span class='ovr'>" +
          SU.playerOverall(p) + "</span></li>";
      }).join("") + "</ul>" + inField + settingsHTML +
      '<div class="row" style="margin-top:14px"><button class="btn" id="btn-random">🎲 Al azar</button>' +
      '<button class="btn primary" id="btn-start-cup">¡Empezar copa!</button></div>';
  }

  // ---------- draw ----------
  function renderDraw() {
    var cup = state.cup;
    var html = cup.groups.map(function (g, gi) {
      var mine = g.indexOf(cup.userTeam) >= 0;
      return '<div class="group-box' + (mine ? " mine" : "") + '"><h3>Grupo ' + SU.GROUP_LETTERS[gi] + "</h3>" +
        g.map(function (id, k) {
          return '<div class="group-team' + (id === cup.userTeam ? " user" : "") + '" style="animation-delay:' +
            ((k * 8 + gi) * 0.06).toFixed(2) + 's">' + flag(id) + "<span>" + tname(id) + "</span>" +
            '<span class="spacer"></span>' + starsHTML(SU.stars(SU.getTeam(id).ratings.overall)) + "</div>";
        }).join("") + "</div>";
    }).join("");
    $("#draw-groups").innerHTML = html;
  }

  // ---------- hub ----------
  function scoreText(f) {
    var r = f.result;
    if (!r) return "-";
    var s = r.hg + " - " + r.ag;
    var extra = r.ph != null ? "pen. " + r.ph + "-" + r.pa : r.et ? "prórroga" : "";
    return s + (extra ? "<small>" + extra + "</small>" : "");
  }

  function fixtureHTML(f, withScorers) {
    var cup = state.cup;
    var w = SU.fixtureWinner(f);
    var user = f.home === cup.userTeam || f.away === cup.userTeam;
    var html = '<div class="fixture' + (user ? " user" : "") + '"><div class="h' + (f.result && w === f.home ? " w" : "") + '">' +
      tname(f.home) + " " + flag(f.home, "flag sm") + '</div><div class="sc">' + scoreText(f) + '</div><div class="a' +
      (f.result && w === f.away ? " w" : "") + '">' + flag(f.away, "flag sm") + " " + tname(f.away) + "</div>";
    if (withScorers && f.result && f.result.scorers.length) {
      html += '<div class="scorers">' + f.result.scorers.map(function (s) {
        return esc(s.name) + (s.og ? " (p.p.)" : "") + " " + s.min + "'";
      }).join(" · ") + "</div>";
    }
    return html + "</div>";
  }

  function standingsHTML(gi) {
    var cup = state.cup;
    var rows = SU.groupTable(cup, gi);
    return '<div class="group-box' + (cup.groups[gi].indexOf(cup.userTeam) >= 0 ? " mine" : "") + '"><h3>Grupo ' +
      SU.GROUP_LETTERS[gi] + '</h3><table class="standings"><tr><th></th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>GF</th><th>GC</th><th>DG</th><th>Pts</th></tr>' +
      rows.map(function (r, i) {
        return '<tr class="' + (i < 2 ? "q " : "") + (r.id === cup.userTeam ? "user" : "") + '"><td class="tn">' + flag(r.id, "flag sm") + " " +
          tname(r.id) + "</td><td>" + r.pj + "</td><td>" + r.g + "</td><td>" + r.e + "</td><td>" + r.p + "</td><td>" + r.gf +
          "</td><td>" + r.gc + "</td><td>" + (r.dg > 0 ? "+" : "") + r.dg + '</td><td class="pts">' + r.pts + "</td></tr>";
      }).join("") + "</table></div>";
  }

  function bracketHTML() {
    var cup = state.cup;
    var keys = ["R16", "QF", "SF", "F"], sizes = [8, 4, 2, 1];
    return '<div class="bracket">' + keys.map(function (k, ki) {
      var round = cup.rounds.filter(function (r) { return r.key === k; })[0];
      var items = [];
      for (var i = 0; i < sizes[ki]; i++) {
        var f = round ? round.fixtures[i] : null;
        if (!f) { items.push('<div class="bmatch"><div class="bt tbd">Por decidir</div><div class="bt tbd">Por decidir</div></div>'); continue; }
        var w = SU.fixtureWinner(f);
        var line = function (id, goals, pens) {
          return '<div class="bt' + (w === id ? " win" : "") + (id === cup.userTeam ? " user" : "") + '"><span class="n">' + flag(id, "flag sm") +
            tname(id) + "</span><span>" + (f.result ? goals + (pens != null ? " (" + pens + ")" : "") : "") + "</span></div>";
        };
        items.push('<div class="bmatch">' + line(f.home, f.result && f.result.hg, f.result && f.result.ph) +
          line(f.away, f.result && f.result.ag, f.result && f.result.pa) + "</div>");
      }
      return '<div class="col"><h3>' + SU.ROUND_NAMES[k] + "</h3>" + items.join("") + "</div>";
    }).join("") + "</div>";
  }

  function renderHubBody() {
    var cup = state.cup, body = $("#hub-body"), tab = state.hubTab;
    $$("#hub-tabs button").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === tab); });
    if (tab === "groups") {
      var html = '<div class="groups-grid" style="padding:0">';
      var mine = SU.groupOf(cup, cup.userTeam);
      html += standingsHTML(mine);
      for (var g = 0; g < 8; g++) if (g !== mine) html += standingsHTML(g);
      body.innerHTML = html + "</div>";
    } else if (tab === "results") {
      var played = cup.rounds.filter(function (r) { return r.fixtures.some(function (f) { return f.result; }); }).reverse();
      body.innerHTML = played.length ? '<div class="results-list">' + played.map(function (r) {
        return '<div class="round-block panel"><h3>' + SU.ROUND_NAMES[r.key] + "</h3>" +
          r.fixtures.map(function (f) { return fixtureHTML(f, true); }).join("") + "</div>";
      }).join("") + "</div>" : '<p class="hint">Todavía no se ha jugado ningún partido.</p>';
    } else if (tab === "bracket") {
      body.innerHTML = bracketHTML();
    } else if (tab === "scorers") {
      var top = SU.topScorers(cup, 15);
      body.innerHTML = top.length ? '<div class="panel"><table class="scorers-table"><tr><th>#</th><th>Jugador</th><th>Selección</th><th style="text-align:right">Goles</th></tr>' +
        top.map(function (s, i) {
          return "<tr><td>" + (i + 1) + "</td><td><b>" + esc(s.name) + "</b></td><td>" + flag(s.team, "flag sm") + " " + tname(s.team) +
            '</td><td class="g">' + s.goals + "</td></tr>";
        }).join("") + "</table></div>" : '<p class="hint">Aún no hay goles.</p>';
    } else if (tab === "path") {
      var list = SU.userMatches(cup);
      body.innerHTML = '<div class="panel">' + list.map(function (x) {
        return "<h3>" + SU.ROUND_NAMES[x.round.key] + "</h3>" + fixtureHTML(x.fixture, true);
      }).join("") + "</div>";
    }
  }

  function renderHub() {
    var cup = state.cup;
    if (!cup) { show("title"); return; }
    var user = SU.getTeam(cup.userTeam);
    var round = SU.currentRound(cup);
    var status = cup.status === "champion" ? "¡Campeón!" : cup.status === "eliminated" ? "Eliminado en " + SU.ROUND_NAMES[cup.eliminatedIn].toLowerCase() :
      cup.finished ? "Copa terminada" : round ? SU.ROUND_NAMES[round.key] : "";
    $("#hub-team").innerHTML = flag(user.id, "flag big") + '<div><div class="name">' + esc(user.name) + '</div><div class="status">' +
      esc(status) + " · " + SU.LEVELS[cup.settings.difficulty].name + "</div></div>";

    var nm = $("#next-match");
    var uf = SU.userFixture(cup);
    if (uf) {
      var gLabel = round.type === "group" ? "Grupo " + SU.GROUP_LETTERS[uf.group] : (uf.label || "");
      nm.innerHTML = '<div class="round">' + SU.ROUND_NAMES[round.key] + (gLabel ? " · " + gLabel : "") + "</div>" +
        '<div class="versus"><div class="side">' + flag(uf.home, "flag big") + tname(uf.home) + starsHTML(SU.stars(SU.getTeam(uf.home).ratings.overall)) +
        '</div><div class="vs">VS</div><div class="side">' + flag(uf.away, "flag big") + tname(uf.away) +
        starsHTML(SU.stars(SU.getTeam(uf.away).ratings.overall)) + "</div></div>" +
        '<div class="actions"><button class="btn primary" id="btn-play">⚽ Jugar partido</button>' +
        '<button class="btn" id="btn-lineup">Alineación</button><button class="btn" id="btn-simulate">Simular resultado</button></div>';
    } else if (cup.status === "champion") {
      nm.innerHTML = '<div class="banner"><div class="trophy">🏆</div><div class="big">¡' + esc(user.name) +
        ' campeón de la Copa Internacional!</div><div class="actions"><button class="btn primary" id="btn-new-cup">Nueva copa</button></div></div>';
    } else if (cup.status === "eliminated" && !cup.finished) {
      nm.innerHTML = '<div class="banner lost"><div class="big">' + esc(user.name) + " ha sido eliminada</div><p>" +
        esc(SU.ROUND_NAMES[cup.eliminatedIn]) + '</p><div class="actions"><button class="btn primary" id="btn-sim-end">Ver el resto del torneo</button>' +
        '<button class="btn" id="btn-new-cup">Nueva copa</button></div></div>';
    } else {
      nm.innerHTML = '<div class="banner"><div class="trophy">🏆</div><div class="big">Campeón: ' + tname(cup.champion) +
        '</div><p>Subcampeón: ' + tname(cup.runnerUp) + '</p><div class="actions"><button class="btn primary" id="btn-new-cup">Nueva copa</button></div></div>';
    }
    renderHubBody();
  }

  // ---------- lineup ----------
  function renderLineup() {
    var cup = state.cup, team = SU.getTeam(cup.userTeam);
    var form = SU.FORMATIONS[cup.lineup.formation];
    var sel = $("#formation-select");
    sel.innerHTML = SU.FORMATION_NAMES.map(function (f) {
      return '<option value="' + f + '"' + (f === cup.lineup.formation ? " selected" : "") + ">" + f + "</option>";
    }).join("");
    var kit = team.kit.home;
    var pitch = $("#lineup-pitch");
    pitch.innerHTML = form.map(function (slot, i) {
      var p = team.squad[cup.lineup.idx[i]];
      var left = slot[1] * 100, top = 94 - slot[2] * 118;
      return '<div class="mp-player' + (state.lineupSel === i ? " sel" : "") + '" data-slot="' + i + '" style="left:' + left + "%;top:" + top + '%">' +
        '<div class="dot" style="background:' + (i === 0 ? "#e9c81b" : kit.shirt) + ";color:" + (i === 0 ? "#000" : kit.shorts) + '">' + p.num + "</div>" +
        '<div class="lbl">' + esc(p.name) + "</div></div>";
    }).join("");
    var head = "<tr><th>Pos.</th><th>#</th><th style='text-align:left'>Jugador</th><th>Nat.</th><th>VEL</th><th>TIR</th><th>PAS</th><th>REG</th><th>DEF</th><th>RES</th><th>POR</th><th>MED</th></tr>";
    var rows = cup.lineup.idx.map(function (si, i) {
      var p = team.squad[si];
      var slotPos = i < 11 ? form[i][0] : null;
      var misfit = slotPos && SU.POS_GROUP[slotPos] !== SU.POS_GROUP[p.pos];
      var cell = function (v) { return "<td class='" + (v >= 85 ? "hi" : v < 60 ? "lo" : "") + "'>" + v + "</td>"; };
      return '<tr data-slot="' + i + '" class="' + (state.lineupSel === i ? "sel " : "") + (i === 11 ? "sep" : "") + '">' +
        '<td class="slot">' + (slotPos ? SU.POS_LABEL[slotPos] : "SUP") + "</td><td>" + p.num + '</td><td class="nm' + (misfit ? " misfit" : "") + '">' +
        esc(p.name) + "</td><td>" + SU.POS_LABEL[p.pos] + "</td>" + cell(p.spd) + cell(p.sht) + cell(p.pas) + cell(p.dri) + cell(p.def) +
        cell(p.sta) + cell(p.gk) + "<td><b>" + SU.playerOverall(p, slotPos || p.pos) + "</b></td></tr>";
    }).join("");
    $("#lineup-table").innerHTML = head + rows;
  }

  function lineupClick(slot) {
    var cup = state.cup;
    if (state.lineupSel == null) { state.lineupSel = slot; }
    else {
      if (state.lineupSel !== slot) {
        var idx = cup.lineup.idx, a = state.lineupSel, t = idx[a];
        idx[a] = idx[slot]; idx[slot] = t;
        SU.saveCup(cup);
      }
      state.lineupSel = null;
    }
    renderLineup();
  }

  // ---------- match ----------
  var game = { match: null, renderer: null, input: null, raf: 0, paused: false, endT: 0, fixture: null, last: 0 };

  function startMatch() {
    var cup = state.cup;
    var f = SU.userFixture(cup);
    if (!f) return;
    var round = SU.currentRound(cup);
    var home = SU.cupSide(cup, f.home), away = SU.cupSide(cup, f.away);
    SU.Audio.unlock();
    SU.Audio.setMuted(!state.settings.sound);
    var match = new SU.Match({
      home: home, away: away, userSide: f.home === cup.userTeam ? "home" : "away",
      difficulty: cup.settings.difficulty, duration: cup.settings.duration, knockout: round.type === "ko",
      sound: function (n, v) { SU.Audio.play(n, v); }
    });
    game.match = match; game.fixture = f; game.paused = false; game.endT = 0;
    if (!game.renderer) game.renderer = new SU.Renderer($("#game"));
    if (!game.input) { game.input = new SU.Input(); game.input.bindTouch($("#touch")); }
    game.input.attach();
    show("match");
    $("#pause-overlay").hidden = true;
    SU.Audio.startCrowd();
    SU.Audio.play("whistle", 1);
    game.last = performance.now();
    cancelAnimationFrame(game.raf);
    game.raf = requestAnimationFrame(frame);
  }

  function frame(ts) {
    var m = game.match;
    if (!m) return;
    var dt = Math.min(0.05, Math.max(0, (ts - game.last) / 1000));
    game.last = ts;
    var inp = game.input.poll();
    if (inp.pressed.pause) setPaused(!game.paused);
    if (!game.paused) m.update(dt, inp);
    game.renderer.draw(m, game.paused ? 0 : dt);
    if (m.finished) {
      game.endT += dt;
      if (game.endT > 3.5) { finishMatch(m.result(), m); return; }
    }
    game.raf = requestAnimationFrame(frame);
  }

  function setPaused(p) {
    game.paused = p;
    $("#pause-overlay").hidden = !p;
    $("#btn-sound").textContent = "Sonido: " + (state.settings.sound ? "sí" : "no");
    if (p) $("#btn-resume").focus();
  }

  function stopMatch() {
    cancelAnimationFrame(game.raf);
    if (game.input) game.input.detach();
    SU.Audio.stopCrowd();
  }

  // Simulate the rest of a match from its current state.
  function simulateRest() {
    var m = game.match, cup = state.cup, f = game.fixture;
    var round = SU.currentRound(cup);
    var res = m.result();
    var sideH = SU.cupSide(cup, f.home), sideA = SU.cupSide(cup, f.away);
    var regEnd = 5400, frac = m.period <= 2 ? Math.max(0, (regEnd - m.clock) / 5400) : 0;
    var lh = SU.expectedGoals(sideH.ratings, sideA.ratings), la = SU.expectedGoals(sideA.ratings, sideH.ratings);
    function add(n, key, side, from, to) {
      var form = SU.FORMATIONS[side.formation];
      for (var i = 0; i < n; i++) {
        var ws = side.xi.map(function (p, k) { var pos = form[k][0]; return pos === "GK" ? 0 : (pos === "ST" ? 4 : SU.POS_GROUP[pos] === "FWD" ? 2.5 : SU.POS_GROUP[pos] === "MID" ? 1.2 : 0.35) * Math.pow(p.sht / 75, 3); });
        var p = SU.weightedPick(side.xi, ws);
        res.scorers.push({ team: key, name: p.name, num: p.num, min: SU.randInt(from, to) });
      }
    }
    var cur = m.minute();
    if (frac > 0) {
      var eh = SU.poisson(lh * frac), ea = SU.poisson(la * frac);
      res.hg += eh; res.ag += ea;
      add(eh, "home", sideH, cur, 90); add(ea, "away", sideA, cur, 90);
    }
    if (round.type === "ko" && res.hg === res.ag && res.ph == null) {
      var etFrac = m.period <= 2 ? 1 : Math.max(0, (7200 - m.clock) / 1800);
      res.et = true;
      var xh = SU.poisson(lh / 3 * etFrac), xa = SU.poisson(la / 3 * etFrac);
      res.hg += xh; res.ag += xa;
      add(xh, "home", sideH, Math.max(91, cur), 120); add(xa, "away", sideA, Math.max(91, cur), 120);
      if (res.hg === res.ag) {
        var pens = SU.simulatePenalties(sideH, sideA);
        res.ph = pens[0]; res.pa = pens[1];
      }
    }
    res.scorers.sort(function (a, b) { return a.min - b.min; });
    res.simulated = true;
    finishMatch(res, null);
  }

  function finishMatch(result, m) {
    stopMatch();
    var cup = state.cup;
    var f = game.fixture;
    var stats = m ? m.stats : null;
    SU.completeRound(cup, result);
    SU.saveCup(cup);
    game.match = null;
    renderResult(f, result, stats);
    show("result");
  }

  function renderResult(f, r, stats) {
    var cup = state.cup;
    var pens = r.ph != null ? '<span class="pens">Penaltis: ' + r.ph + " - " + r.pa + "</span>" : r.et ? '<span class="pens">Tras la prórroga</span>' : "";
    var sc = function (key) {
      return r.scorers.filter(function (s) { return s.team === key; }).map(function (s) {
        return "⚽ " + esc(s.name) + (s.og ? " (p.p.)" : "") + " " + s.min + "'";
      }).join("<br>");
    };
    var userWon = SU.fixtureWinner(f) === cup.userTeam;
    var draw = SU.fixtureWinner(f) == null;
    var head = userWon ? "¡Victoria!" : draw ? "Empate" : "Derrota";
    var statsHTML = "";
    if (stats) {
      var pt = stats.poss[0] + stats.poss[1] || 1;
      var rows = [["Posesión", Math.round(stats.poss[0] / pt * 100) + "%", Math.round(stats.poss[1] / pt * 100) + "%"],
        ["Tiros", stats.shots[0], stats.shots[1]], ["Tiros a puerta", stats.onTarget[0], stats.onTarget[1]],
        ["Córners", stats.corners[0], stats.corners[1]], ["Faltas", stats.fouls[0], stats.fouls[1]]];
      statsHTML = '<table class="stats">' + rows.map(function (x) {
        return "<tr><td><b>" + x[1] + "</b></td><td>" + x[0] + "</td><td><b>" + x[2] + "</b></td></tr>";
      }).join("") + "</table>";
    }
    var next = "";
    if (cup.status === "champion") next = '<p class="banner"><span class="trophy">🏆</span></p><h2>¡Campeones de la Copa Internacional!</h2><br>';
    else if (cup.status === "eliminated" && cup.eliminatedIn) next = '<h2 style="color:var(--danger)">Eliminados</h2><br>';
    $("#result-panel").innerHTML = "<h2>" + head + "</h2>" +
      '<div class="result-score"><div class="t">' + flag(f.home, "flag big") + tname(f.home) + '</div><div class="s">' + r.hg + " - " + r.ag +
      pens + '</div><div class="t">' + flag(f.away, "flag big") + tname(f.away) + "</div></div>" +
      '<div class="result-scorers"><div>' + sc("home") + "</div><div>" + sc("away") + "</div></div>" + statsHTML + next +
      '<button class="btn primary" id="btn-result-continue">Continuar ›</button>';
    setTimeout(function () { var b = $("#btn-result-continue"); if (b) b.focus(); }, 50);
  }

  // ---------- events ----------
  function newCup(teamId) {
    state.cup = SU.createCup(teamId, { difficulty: state.settings.difficulty, duration: state.settings.duration });
    SU.saveCup(state.cup);
    state.hubTab = "groups";
    renderDraw();
    show("draw");
  }

  function bind() {
    document.addEventListener("click", function (e) {
      var t = e.target.closest("button, [data-slot], .team-card");
      if (!t) return;
      SU.Audio.unlock();
      var go = t.getAttribute("data-go");
      if (go) { show(go); return; }
      if (t.hasAttribute("data-back")) { show(state.prev === "controls" ? "title" : state.prev); return; }
      if (t.hasAttribute("data-region")) { state.region = t.getAttribute("data-region"); renderSelect(); return; }
      if (t.hasAttribute("data-team")) { state.selected = t.getAttribute("data-team"); renderSelect(); return; }
      if (t.hasAttribute("data-tab")) { state.hubTab = t.getAttribute("data-tab"); renderHubBody(); return; }
      if (t.hasAttribute("data-slot") && state.screen === "lineup") { lineupClick(+t.getAttribute("data-slot")); return; }
      switch (t.id) {
        case "btn-continue": state.cup = SU.loadCup(); if (state.cup) show("hub"); break;
        case "btn-random": {
          var all = SU.allTeams();
          state.selected = SU.pick(all).id;
          state.region = "ALL";
          renderSelect();
          var card = document.querySelector('.team-card[data-team="' + state.selected + '"]');
          if (card) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
          break;
        }
        case "btn-start-cup":
          if (state.selected) newCup(state.selected);
          break;
        case "btn-draw-continue": show("hub"); break;
        case "btn-play": startMatch(); break;
        case "btn-lineup": state.lineupSel = null; renderLineup(); show("lineup"); break;
        case "btn-lineup-back": show("hub"); break;
        case "btn-lineup-reset": {
          var team = SU.getTeam(state.cup.userTeam);
          state.cup.lineup = { formation: team.defaultFormation, idx: team.squad.map(function (p, i) { return i; }) };
          SU.saveCup(state.cup); state.lineupSel = null; renderLineup();
          break;
        }
        case "btn-simulate": {
          var cup = state.cup, f = SU.userFixture(cup), round = SU.currentRound(cup);
          var res = SU.simulateMatch(SU.cupSide(cup, f.home), SU.cupSide(cup, f.away), round.type === "ko");
          SU.completeRound(cup, res);
          SU.saveCup(cup);
          renderResult(f, res, null);
          show("result");
          break;
        }
        case "btn-result-continue": show("hub"); break;
        case "btn-sim-end": SU.simulateToEnd(state.cup); SU.saveCup(state.cup); state.hubTab = "bracket"; renderHub(); break;
        case "btn-new-cup": SU.clearCup(); state.cup = null; state.selected = null; show("select"); break;
        case "btn-quit-cup": show("title"); break;
        case "btn-resume": setPaused(false); break;
        case "btn-sound":
          state.settings.sound = !state.settings.sound; saveSettings();
          SU.Audio.setMuted(!state.settings.sound);
          t.textContent = "Sonido: " + (state.settings.sound ? "sí" : "no");
          break;
        case "btn-sim-rest": setPaused(false); simulateRest(); break;
      }
    });
    document.addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "set-diff") { state.settings.difficulty = +t.value; saveSettings(); }
      if (t.id === "set-dur") { state.settings.duration = +t.value; saveSettings(); }
      if (t.id === "formation-select") { state.cup.lineup.formation = t.value; SU.saveCup(state.cup); renderLineup(); }
    });
    document.addEventListener("keydown", function (e) {
      if (state.screen === "result" && (e.code === "Enter" || e.code === "Space")) { e.preventDefault(); show("hub"); }
    });
  }

  function init() {
    SU.initTeams();
    bind();
    show("title");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  SU.ui = { state: state, game: game, show: show };
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
