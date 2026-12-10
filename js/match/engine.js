/* Soccer United - match engine (physics, rules, AI). Units: metres and seconds.
 * Pitch: x 0..W (left..right on screen), y 0..L (top..bottom on screen).
 * A team with dir = -1 attacks the top goal (y = 0); dir = +1 attacks the bottom goal (y = L). */
(function (SU) {
  "use strict";

  var W = 68, L = 105;
  var GOAL_HALF = 3.66, GX0 = W / 2 - GOAL_HALF, GX1 = W / 2 + GOAL_HALF, GOAL_H = 2.44;
  var BOX_HALF = 20.16, BOX_D = 16.5, SIX_HALF = 9.16, SIX_D = 5.5, PEN_SPOT = 11;
  var G = 9.8, BALL_R = 0.11;
  var ROLL_A = 2.6, ROLL_K = 0.22; // rolling deceleration: dv/dt = -(A + K v)
  var DT = 1 / 60;
  var PERIOD_END = [0, 2700, 5400, 6300, 7200];

  SU.PITCH = { W: W, L: L, GX0: GX0, GX1: GX1, GOAL_H: GOAL_H, BOX_HALF: BOX_HALF, BOX_D: BOX_D,
    SIX_HALF: SIX_HALF, SIX_D: SIX_D, PEN_SPOT: PEN_SPOT };

  // Difficulty: CPU attribute boost, AI reaction (s) and decision noise.
  var LEVELS = [
    { name: "Principiante", boost: -10, react: 0.42, noise: 0.9, tackle: 0.35, gkReact: 0.08 },
    { name: "Amateur", boost: -5, react: 0.32, noise: 0.6, tackle: 0.55, gkReact: 0.04 },
    { name: "Profesional", boost: 0, react: 0.24, noise: 0.35, tackle: 0.8, gkReact: 0 },
    { name: "Top Player", boost: 4, react: 0.17, noise: 0.2, tackle: 1.0, gkReact: -0.02 },
    { name: "Superestrella", boost: 8, react: 0.11, noise: 0.08, tackle: 1.2, gkReact: -0.04 }
  ];
  SU.LEVELS = LEVELS;

  var clamp = SU.clamp;
  function dist(ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return Math.sqrt(dx * dx + dy * dy); }
  function len(x, y) { return Math.sqrt(x * x + y * y); }
  function rnd() { return Math.random(); }

  // Distance a rolling ball travels from speed v0 until speed v1.
  function rollDistance(v0, v1) {
    if (v0 <= v1) return 0;
    return (v0 - v1) / ROLL_K - (ROLL_A / (ROLL_K * ROLL_K)) * Math.log((ROLL_A + ROLL_K * v0) / (ROLL_A + ROLL_K * v1));
  }
  function speedForDistance(d, vEnd) {
    var lo = vEnd, hi = 45;
    for (var i = 0; i < 30; i++) {
      var mid = (lo + hi) / 2;
      if (rollDistance(mid, vEnd) < d) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // ------------------------------------------------------------------
  function Match(opts) {
    this.opts = opts;
    this.level = LEVELS[clamp(opts.difficulty == null ? 2 : opts.difficulty, 0, 4)];
    this.knockout = !!opts.knockout;
    this.duration = opts.duration || 5; // real minutes for 90'
    this.timeScale = 90 / this.duration; // game seconds per real second
    this.time = 0; // real seconds elapsed (simulation)
    this.clock = 0; // game seconds
    this.period = 1;
    this.stoppage = this.randStoppage(1);
    this.phase = "break";
    this.phaseT = 0;
    this.message = null;
    this.events = [];
    this.stats = { shots: [0, 0], onTarget: [0, 0], poss: [0, 0], fouls: [0, 0], corners: [0, 0] };
    this.fade = 0;
    this.shootout = null;
    this.finished = false;
    this.sound = opts.sound || function () {};

    var kits = opts.kits || SU.chooseKits(opts.home.team, opts.away.team);
    this.teams = [
      this.makeTeam(opts.home, 0, kits.home, opts.userSide === "home"),
      this.makeTeam(opts.away, 1, kits.away, opts.userSide === "away")
    ];
    this.teams[0].opp = this.teams[1];
    this.teams[1].opp = this.teams[0];
    this.players = this.teams[0].players.concat(this.teams[1].players);
    this.ball = { x: W / 2, y: L / 2, z: 0, vx: 0, vy: 0, vz: 0, owner: null, lastTouch: null,
      kind: null, kickTime: -10, shooter: null, gkChecked: {}, intended: null, inNet: false };
    this.setDirections();
    this.firstKickoff = rnd() < 0.5 ? 0 : 1;
    this.kickoffTeam = this.teams[this.firstKickoff];
    this.prediction = [];
    this.say("¡Comienza el partido!", 2);
    this.phaseT = 0;
    this.pendingKickoff = true;
    this.placeKickoff(this.kickoffTeam);
  }

  var P = Match.prototype;

  P.randStoppage = function (period) {
    var base = period <= 2 ? (period === 1 ? 1 + rnd() * 2 : 2 + rnd() * 3) : rnd() * 1.5;
    return Math.round(base) * 60;
  };

  P.makeTeam = function (side, index, kit, isUser) {
    var self = this;
    var team = { index: index, key: index === 0 ? "home" : "away", side: side, data: side.team, kit: kit,
      isUser: isUser, score: 0, dir: -1, players: [], human: null, formation: SU.FORMATIONS[side.formation] };
    var boost = isUser || this.opts.userSide == null ? 0 : this.level.boost;
    side.xi.forEach(function (d, i) {
      var slot = team.formation[i];
      var a = {};
      ["spd", "sht", "pas", "dri", "def", "sta", "gk"].forEach(function (k) { a[k] = clamp(d[k] + boost, 25, 99); });
      team.players.push({
        team: team, idx: i, data: d, name: d.name, num: d.num, a: a,
        role: slot[0], fx: slot[1], fy: slot[2], isGK: i === 0,
        x: W / 2, y: L / 2, vx: 0, vy: 0, face: 0, anim: 0, stamina: 1,
        kickCd: 0, tackleCd: 0, slide: 0, sdx: 0, sdy: 0, down: 0, dive: 0, dvx: 0, dvy: 0,
        hold: 0, protect: 0, decideT: rnd() * 0.3, intent: null, runT: 0, runX: 0, runY: 0,
        tx: 0, ty: 0, sprint: false, gkReactAt: -1, gkSeen: -1, gkDone: true, charge: 0
      });
    });
    void self;
    return team;
  };

  P.setDirections = function () {
    // User team attacks the top goal in periods 1 and 3.
    var t0 = this.teams[0], t1 = this.teams[1];
    var userIdx = t1.isUser && !t0.isUser ? 1 : 0;
    var odd = this.period % 2 === 1;
    this.teams[userIdx].dir = odd ? -1 : 1;
    this.teams[1 - userIdx].dir = odd ? 1 : -1;
  };

  // ---------- coordinate helpers ----------
  function toWorld(team, fx, fy) {
    return team.dir < 0 ? { x: fx * W, y: L - fy * L } : { x: W - fx * W, y: fy * L };
  }
  function toNorm(team, x, y) {
    return team.dir < 0 ? { fx: x / W, fy: (L - y) / L } : { fx: (W - x) / W, fy: y / L };
  }
  function goalY(team) { return team.dir < 0 ? 0 : L; } // goal this team attacks
  function ownGoalY(team) { return team.dir < 0 ? L : 0; }
  P.toWorld = toWorld; P.toNorm = toNorm;

  P.say = function (text, secs) { this.message = { text: text, t: secs || 2 }; };

  P.minute = function () {
    var cap = [0, 45, 90, 105, 120][this.period];
    var m = Math.floor(this.clock / 60) + 1;
    return m > cap ? cap : m;
  };

  // ---------- main update ----------
  P.update = function (dt, input) {
    if (this.finished) return;
    this.input = input || null;
    var steps = Math.min(4, Math.round(dt / DT) || 1);
    for (var i = 0; i < steps; i++) {
      if (i === 1 && input) this.input = { dx: input.dx, dy: input.dy, moving: input.moving, held: input.held, pressed: {}, released: {} };
      this.step(DT);
    }
  };

  P.step = function (dt) {
    this.time += dt;
    this.phaseT += dt;
    if (this.message) { this.message.t -= dt; if (this.message.t <= 0) this.message = null; }
    if (this.fade > 0) this.fade = Math.max(0, this.fade - dt * 2.5);

    if (this.phase === "shootout") { this.stepShootout(dt); return; }

    var running = this.phase === "play" || this.phase === "dead" || this.phase === "setpiece";
    if (running) {
      if (!(this.phase === "setpiece" && this.set && this.set.type === "kickoff")) this.clock += dt * this.timeScale;
      if (this.ball.owner) this.stats.poss[this.ball.owner.team.index] += dt;
      if (this.clock >= PERIOD_END[this.period] + this.stoppage && this.phase !== "setpiece") {
        this.endPeriod();
        return;
      }
    }

    if (this.phase === "break") {
      if (this.phaseT > 2.2) this.startSetpiece({ type: "kickoff", team: this.kickoffTeam });
    } else if (this.phase === "goal") {
      if (this.phaseT > 3) this.startSetpiece({ type: "kickoff", team: this.kickoffTeam });
    } else if (this.phase === "dead") {
      if (this.phaseT > 1.1) this.startSetpiece(this.pendingSet);
    }

    this.updateHumans();
    this.predictBall();
    this.computeRoles();
    for (var i = 0; i < this.players.length; i++) this.updatePlayer(this.players[i], dt);
    this.separatePlayers();
    this.updateBall(dt);
    if (this.phase === "play") this.checkPossession();
  };

  // ---------- periods ----------
  P.endPeriod = function () {
    var p = this.period;
    var t0 = this.teams[0], t1 = this.teams[1];
    this.sound("whistle", p === 2 || p === 4 ? 3 : 2);
    if (p === 1 || p === 3) {
      this.period++;
      this.clock = PERIOD_END[p];
      this.stoppage = this.randStoppage(this.period);
      this.setDirections();
      this.kickoffTeam = (p === 1) ? this.teams[1 - this.firstKickoff] : this.teams[this.firstKickoff];
      this.players.forEach(function (pl) { pl.stamina = Math.min(1, pl.stamina + 0.2); });
      this.toBreak(p === 1 ? "Descanso" : "Fin de la 1ª parte de la prórroga");
      return;
    }
    if (p === 2 && this.knockout && t0.score === t1.score) {
      this.period = 3;
      this.clock = PERIOD_END[2];
      this.stoppage = this.randStoppage(3);
      this.setDirections();
      this.firstKickoff = rnd() < 0.5 ? 0 : 1;
      this.kickoffTeam = this.teams[this.firstKickoff];
      this.players.forEach(function (pl) { pl.stamina = Math.min(1, pl.stamina + 0.15); });
      this.toBreak("Prórroga");
      return;
    }
    if (p === 4 && t0.score === t1.score) {
      this.startShootout();
      return;
    }
    this.clock = PERIOD_END[p];
    this.phase = "end";
    this.finished = true;
    this.say("Final del partido", 5);
  };

  P.toBreak = function (text) {
    this.phase = "break";
    this.phaseT = 0;
    this.ball.owner = null;
    this.say(text, 2.5);
    this.placeKickoff(this.kickoffTeam);
    this.fade = 1;
  };

  // ---------- set pieces ----------
  P.placeKickoff = function (team) {
    var b = this.ball;
    b.x = W / 2; b.y = L / 2; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = null; b.inNet = false; b.kind = null;
    this.players.forEach(function (p) {
      var fy = p.isGK ? 0.03 : clamp(p.fy * 0.62, 0.05, 0.44);
      var pos = toWorld(p.team, p.fx, fy);
      if (p.team !== team && !p.isGK) {
        // stay out of the centre circle
        var d = dist(pos.x, pos.y, W / 2, L / 2);
        if (d < 10) {
          var k = 10 / Math.max(d, 0.1);
          pos.x = W / 2 + (pos.x - W / 2) * k; pos.y = L / 2 + (pos.y - L / 2) * k;
        }
      }
      p.x = pos.x; p.y = pos.y; p.vx = p.vy = 0; p.slide = p.down = p.dive = 0; p.hold = 0;
      p.face = p.team.dir < 0 ? -Math.PI / 2 : Math.PI / 2;
    });
    // two forwards on the ball
    var fw = team.players.slice(1).sort(function (a, c) { return c.fy - a.fy; });
    fw[0].x = W / 2 + (team.dir < 0 ? -0.6 : 0.6); fw[0].y = L / 2 + 0.4 * -team.dir;
    fw[1].x = W / 2 + (team.dir < 0 ? 3 : -3); fw[1].y = L / 2 + 0.6 * -team.dir;
  };

  P.startSetpiece = function (sp) {
    var b = this.ball, self = this;
    if (!sp) sp = { type: "kickoff", team: this.kickoffTeam };
    this.phase = "setpiece";
    this.phaseT = 0;
    this.set = sp;
    b.owner = null; b.vx = b.vy = b.vz = 0; b.z = 0; b.inNet = false; b.kind = null; b.intended = null;
    var team = sp.team, opp = team.opp;
    this.players.forEach(function (p) { p.slide = 0; p.down = 0; p.dive = 0; p.hold = 0; p.charge = 0; p.intent = null; });

    if (sp.type === "kickoff") {
      this.placeKickoff(team);
      var fw = team.players.slice(1).sort(function (a, c) { return c.fy - a.fy; });
      sp.taker = fw[0];
      this.fade = 0;
    } else {
      b.x = sp.x; b.y = sp.y;
      var taker;
      if (sp.type === "goalkick") taker = team.players[0];
      else if (sp.type === "penalty") taker = sp.taker || this.bestShooter(team);
      else if (sp.type === "corner" || (sp.type === "freekick" && dist(sp.x, sp.y, W / 2, goalY(team)) < 30)) taker = this.bestPasser(team, sp.type === "freekick");
      else taker = this.nearestPlayer(team, sp.x, sp.y, true);
      sp.taker = taker;
      if (sp.type !== "throwin" && sp.type !== "freekick") {
        // teleport everybody to a sensible arrangement
        this.players.forEach(function (p) {
          var t = self.setpieceTarget(p);
          p.x = t.x; p.y = t.y; p.vx = p.vy = 0;
        });
        this.fade = 1;
      }
      // place taker behind the ball, facing the target direction
      var tgt = sp.type === "throwin" ? { x: W / 2, y: sp.y + team.dir * 6 } :
        sp.type === "corner" ? { x: W / 2, y: goalY(team) + team.dir * -PEN_SPOT } :
        { x: W / 2, y: goalY(team) };
      var ang = Math.atan2(tgt.y - b.y, tgt.x - b.x);
      taker.face = ang;
      taker.x = b.x - Math.cos(ang) * 0.6;
      taker.y = b.y - Math.sin(ang) * 0.6;
      if (sp.type === "throwin") { taker.x = b.x; taker.y = b.y; }
      taker.vx = taker.vy = 0;
      // opponents keep their distance
      if (sp.type === "freekick") {
        opp.players.forEach(function (p) {
          var d = dist(p.x, p.y, b.x, b.y);
          if (d < 9.15 && !p.isGK) {
            var k = 9.15 / Math.max(d, 0.1);
            p.x = b.x + (p.x - b.x) * k; p.y = b.y + (p.y - b.y) * k;
          }
        });
        this.buildWall(sp);
      }
    }
    b.owner = null;
    if (team.isUser) this.setHuman(team, sp.taker);
    var names = { kickoff: "", throwin: "Saque de banda", corner: "Saque de esquina", goalkick: "Saque de puerta",
      freekick: "Falta", penalty: "¡Penalti!" };
    if (names[sp.type]) this.say(names[sp.type], 1.4);
    if (sp.type === "corner") this.stats.corners[team.index]++;
  };

  P.buildWall = function (sp) {
    var team = sp.team, opp = team.opp, b = this.ball;
    var gy = goalY(team);
    var d = dist(b.x, b.y, W / 2, gy);
    sp.wall = [];
    if (d > 32) return;
    var n = d < 22 ? 4 : 3;
    var ang = Math.atan2(gy - b.y, W / 2 - b.x);
    var cx = b.x + Math.cos(ang) * 9.15, cy = b.y + Math.sin(ang) * 9.15;
    var px = -Math.sin(ang), py = Math.cos(ang);
    var cands = opp.players.slice(1).sort(function (a, c) {
      return dist(a.x, a.y, cx, cy) - dist(c.x, c.y, cx, cy);
    }).slice(0, n);
    cands.forEach(function (p, i) {
      var o = (i - (n - 1) / 2) * 0.7;
      p.x = cx + px * o; p.y = cy + py * o; p.vx = p.vy = 0;
      p.wallX = p.x; p.wallY = p.y;
      sp.wall.push(p);
    });
    sp.direct = d < 30;
  };

  P.setpieceTarget = function (p) {
    var sp = this.set, team = p.team, att = sp.team, b = this.ball;
    var n;
    if (p.isGK) {
      if (sp.type === "goalkick" && team === att) return { x: b.x, y: b.y };
      var gy = ownGoalY(team);
      return { x: W / 2, y: gy - team.dir * 0.8 };
    }
    if (sp.type === "corner") {
      var gyA = goalY(att), s = -att.dir; // from goal line towards the field
      if (team === att) {
        var spots = [[W / 2 - 3, 6], [W / 2 + 3, 7], [W / 2, 10], [W / 2 - 6, 12], [W / 2 + 6, 11], [W / 2, 20]];
        var order = att.players.slice(1).sort(function (a, c) { return c.a.sht + c.fy * 40 - (a.a.sht + a.fy * 40); });
        n = order.indexOf(p);
        if (n < spots.length) return { x: spots[n][0], y: gyA + s * spots[n][1] };
        var back = toWorld(att, p.fx, 0.55);
        return back;
      } else {
        var dspots = [[W / 2 - 4, 4], [W / 2 + 4, 4], [W / 2 - 2, 8], [W / 2 + 2, 9], [W / 2 - 6, 9], [W / 2 + 6, 9],
          [W / 2, 13], [W / 2 - 8, 15], [W / 2 + 8, 15], [W / 2, 26]];
        var ord = team.players.slice(1).sort(function (a, c) { return a.fy - c.fy; });
        n = ord.indexOf(p);
        return { x: dspots[n][0], y: gyA + s * dspots[n][1] };
      }
    }
    if (sp.type === "penalty") {
      var gyP = goalY(att);
      var base = toWorld(team, p.fx, 0.5);
      var minDepth = 20;
      var y = gyP - att.dir * Math.max(minDepth, 21 + p.fy * 6);
      return { x: clamp(base.x, 10, W - 10), y: y };
    }
    // goal kick / generic: formation shape around ball
    return this.shapeTarget(p, team === att);
  };

  P.bestShooter = function (team) {
    var best = null;
    team.players.forEach(function (p) { if (!p.isGK && (!best || p.a.sht > best.a.sht)) best = p; });
    return best;
  };
  P.bestPasser = function (team, shooting) {
    var best = null;
    team.players.forEach(function (p) {
      if (p.isGK) return;
      var v = shooting ? p.a.sht * 0.6 + p.a.pas * 0.4 : p.a.pas;
      if (!best || v > best.v) best = { p: p, v: v };
    });
    return best.p;
  };
  P.nearestPlayer = function (team, x, y, noGK) {
    var best = null, bd = 1e9;
    team.players.forEach(function (p) {
      if (noGK && p.isGK) return;
      var d = dist(p.x, p.y, x, y);
      if (d < bd) { bd = d; best = p; }
    });
    return best;
  };

  P.ballOut = function (type, team, x, y) {
    if (this.phase !== "play") return;
    this.phase = "dead";
    this.phaseT = 0;
    this.pendingSet = { type: type, team: team, x: x, y: y };
    this.ball.owner = null;
  };

  // ---------- human control ----------
  P.setHuman = function (team, p) {
    if (!team.isUser || !p) return;
    if (team.human) team.human.charge = 0;
    team.human = p;
  };

  P.userTeam = function () {
    return this.teams[0].isUser ? this.teams[0] : this.teams[1].isUser ? this.teams[1] : null;
  };

  P.updateHumans = function () {
    var team = this.userTeam();
    if (!team) return;
    var b = this.ball;
    if (!team.human) team.human = team.players[team.players.length - 1];
    if (b.owner && b.owner.team === team && !b.owner.isGK && b.owner !== team.human && this.phase !== "setpiece") {
      this.setHuman(team, b.owner);
    }
    // Ball travelling to a teammate: switch to the receiver.
    if (!b.owner && b.intended && b.intended.team === team && !b.intended.isGK && team.human !== b.intended &&
        b.lastTouch && b.lastTouch.team === team && this.time - b.kickTime < 2.5) {
      this.setHuman(team, b.intended);
    }
    var inp = this.input;
    if (team.human && team.human.isGK && this.phase === "play" && !(b.owner === team.human)) {
      this.switchHuman(team);
    }
    if (!inp) return;
    // Manual switch when not in possession.
    if ((inp.pressed.switch || inp.pressed.long) && !(b.owner && b.owner.team === team) && this.phase === "play" &&
        !(b.intended && b.intended.team === team && this.time - b.kickTime < 1.5)) this.switchHuman(team);
    // Auto switch: loose ball / defending and a teammate is much better placed.
    if (this.phase === "play" && !(b.owner && b.owner.team === team) && team.chaser && team.chaser !== team.human &&
        !team.chaser.isGK && !inp.moving) {
      var dh = dist(team.human.x, team.human.y, b.x, b.y);
      var dc = dist(team.chaser.x, team.chaser.y, b.x, b.y);
      if (dh > dc + 8) this.setHuman(team, team.chaser);
    }
  };

  P.switchHuman = function (team) {
    var b = this.ball, best = null, bd = 1e9, cur = team.human;
    var tx = b.x + b.vx * 0.4, ty = b.y + b.vy * 0.4;
    team.players.forEach(function (p) {
      if (p.isGK || p === cur) return;
      var d = dist(p.x, p.y, tx, ty);
      if (d < bd) { bd = d; best = p; }
    });
    if (best) this.setHuman(team, best);
  };

  // ---------- ball prediction & roles ----------
  P.predictBall = function () {
    var b = this.ball, pr = this.prediction;
    pr.length = 0;
    var x = b.x, y = b.y, z = b.z, vx = b.vx, vy = b.vy, vz = b.vz;
    if (b.owner) { for (var k = 0; k < 20; k++) pr.push({ x: b.x, y: b.y, z: 0, t: k * 0.1 }); return; }
    var h = 0.1;
    for (var i = 0; i < 20; i++) {
      pr.push({ x: x, y: y, z: z, t: i * h });
      var sub = 4, sh = h / sub;
      for (var s = 0; s < sub; s++) {
        if (z > 0.01 || vz > 0) {
          vz -= G * sh; z += vz * sh;
          if (z < 0) { z = 0; vz = Math.abs(vz) > 1.5 ? -vz * 0.45 : 0; vx *= 0.8; vy *= 0.8; }
          vx *= (1 - 0.12 * sh); vy *= (1 - 0.12 * sh);
        } else {
          var sp = len(vx, vy);
          if (sp > 0) {
            var ns = Math.max(0, sp - (ROLL_A + ROLL_K * sp) * sh);
            vx *= ns / sp; vy *= ns / sp;
          }
        }
        x += vx * sh; y += vy * sh;
      }
    }
  };

  // Earliest time player p can reach the ball (based on prediction).
  P.interceptTime = function (p) {
    var pr = this.prediction, sp = this.maxSpeed(p) * 0.95, reach = p.isGK ? 1.2 : 0.7;
    for (var i = 0; i < pr.length; i++) {
      var q = pr[i];
      if (q.z > (p.isGK ? 2.4 : 1.9)) continue;
      var d = dist(p.x, p.y, q.x, q.y) - reach;
      if (d / sp <= q.t + 0.05) return { t: q.t, x: q.x, y: q.y };
    }
    var last = pr[pr.length - 1];
    return { t: 2 + dist(p.x, p.y, last.x, last.y) / sp, x: last.x, y: last.y };
  };

  P.computeRoles = function () {
    var self = this, b = this.ball;
    this.teams.forEach(function (team) {
      var best = null, bt = 1e9, second = null, st = 1e9;
      team.players.forEach(function (p) {
        p.icpt = null;
        if (p.down > 0 || p.slide > 0) return;
        var it;
        if (b.owner && b.owner.team !== team) {
          it = { t: dist(p.x, p.y, b.owner.x, b.owner.y) / self.maxSpeed(p), x: b.owner.x, y: b.owner.y };
        } else it = self.interceptTime(p);
        p.icpt = it;
        var t = it.t;
        if (p.isGK) {
          var inBox = self.inBox(team, it.x, it.y, 0);
          if (!inBox) return;
          t -= 0.2;
        }
        if (b.intended === p && b.lastTouch && b.lastTouch.team === team) t -= 1.0;
        if (t < bt) { second = best; st = bt; best = p; bt = t; } else if (t < st) { second = p; st = t; }
      });
      team.chaser = best;
      team.chaserT = bt;
      team.cover = second;
    });
    if (b.owner) this.attacking = b.owner.team;
    else if (this.teams[0].chaserT + 0.25 < this.teams[1].chaserT) this.attacking = this.teams[0];
    else if (this.teams[1].chaserT + 0.25 < this.teams[0].chaserT) this.attacking = this.teams[1];
    else if (b.lastTouch) this.attacking = b.lastTouch.team;
  };

  P.inBox = function (team, x, y, margin) {
    // inside the penalty area team defends
    var gy = ownGoalY(team);
    var m = margin || 0;
    return Math.abs(x - W / 2) < BOX_HALF + m && Math.abs(y - gy) < BOX_D + m;
  };

  // ---------- player physics ----------
  P.maxSpeed = function (p) {
    var base = 5.4 + p.a.spd * 0.034; // 6.8 .. 8.8 m/s
    return base * (0.8 + 0.2 * p.stamina);
  };

  P.moveTo = function (p, tx, ty, speedFactor, dt, arrive) {
    var dx = tx - p.x, dy = ty - p.y, d = len(dx, dy);
    var max = this.maxSpeed(p) * speedFactor;
    var desired = d > 0.01 ? Math.min(max, arrive === false ? max : d * 2.2) : 0;
    var dvx = d > 0.01 ? dx / d * desired : 0, dvy = d > 0.01 ? dy / d * desired : 0;
    this.steer(p, dvx, dvy, dt);
  };

  P.steer = function (p, dvx, dvy, dt) {
    var acc = 16 + p.a.spd * 0.06;
    if (this.ball.owner === p) acc *= 0.75 + p.a.dri * 0.003;
    var ax = dvx - p.vx, ay = dvy - p.vy, al = len(ax, ay), maxA = acc * dt;
    if (al > maxA) { ax *= maxA / al; ay *= maxA / al; }
    p.vx += ax; p.vy += ay;
  };

  P.updatePlayer = function (p, dt) {
    var b = this.ball;
    p.kickCd = Math.max(0, p.kickCd - dt);
    p.tackleCd = Math.max(0, p.tackleCd - dt);
    p.protect = Math.max(0, p.protect - dt);

    if (p.down > 0) {
      p.down -= dt; p.vx *= 0.85; p.vy *= 0.85;
    } else if (p.slide > 0) {
      p.slide -= dt;
      p.vx = p.sdx; p.vy = p.sdy;
      p.sdx *= 0.96; p.sdy *= 0.96;
      this.slideContact(p);
      if (p.slide <= 0) p.down = 0.45;
    } else if (p.dive > 0) {
      p.dive -= dt;
      p.vx = p.dvx; p.vy = p.dvy;
      if (p.dive <= 0) { p.down = 0.5; p.vx *= 0.2; p.vy *= 0.2; }
    } else if (this.phase === "setpiece") {
      this.setpieceBehaviour(p, dt);
    } else if (this.phase === "goal" || this.phase === "break" || this.phase === "end") {
      p.vx *= 0.9; p.vy *= 0.9;
    } else if (p.team.human === p && this.input) {
      this.humanBehaviour(p, dt);
    } else if (p.isGK) {
      this.gkBehaviour(p, dt);
    } else {
      this.aiBehaviour(p, dt);
    }

    p.x += p.vx * dt; p.y += p.vy * dt;
    p.x = clamp(p.x, -4, W + 4); p.y = clamp(p.y, -3, L + 3);
    var sp = len(p.vx, p.vy);
    if (sp > 0.3 && p.slide <= 0 && p.dive <= 0 && p.down <= 0) p.face = Math.atan2(p.vy, p.vx);
    p.anim += sp * dt;
    // stamina
    var drain = sp > this.maxSpeed(p) * 0.92 ? 0.0045 : sp > 3 ? 0.0011 : -0.0012;
    drain *= (1.35 - p.a.sta / 100) * (5 / this.duration);
    if (this.phase === "play") p.stamina = clamp(p.stamina - drain * dt * 1, 0.3, 1);

    if (b.owner === p) {
      var off = 0.55 + Math.min(0.25, sp * 0.02);
      b.x = p.x + Math.cos(p.face) * off;
      b.y = p.y + Math.sin(p.face) * off;
      b.z = 0; b.vx = p.vx; b.vy = p.vy; b.vz = 0;
      if (p.isGK && p.hold > 0) { b.z = 1.0; b.x = p.x + Math.cos(p.face) * 0.25; b.y = p.y + Math.sin(p.face) * 0.25; }
    }
  };

  P.separatePlayers = function () {
    var ps = this.players;
    for (var i = 0; i < ps.length; i++) {
      for (var j = i + 1; j < ps.length; j++) {
        var a = ps[i], c = ps[j];
        var dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 < 0.49 && d2 > 1e-6) {
          var d = Math.sqrt(d2), push = (0.7 - d) / 2;
          dx /= d; dy /= d;
          a.x -= dx * push; a.y -= dy * push; c.x += dx * push; c.y += dy * push;
        }
      }
    }
  };

  // ---------- ball physics ----------
  P.updateBall = function (dt) {
    var b = this.ball;
    if (b.owner) return;
    var px = b.x, py = b.y;
    if (b.z > 0.01 || b.vz > 0) {
      b.vz -= G * dt; b.z += b.vz * dt;
      if (b.z < 0) {
        b.z = 0;
        if (Math.abs(b.vz) > 1.5) { b.vz = -b.vz * 0.45; b.vx *= 0.8; b.vy *= 0.8; this.sound("bounce", Math.min(1, -b.vz / 6)); }
        else b.vz = 0;
      }
      b.vx *= (1 - 0.12 * dt); b.vy *= (1 - 0.12 * dt);
    } else {
      var sp = len(b.vx, b.vy);
      if (sp > 0) {
        var ns = Math.max(0, sp - (ROLL_A + ROLL_K * sp) * dt);
        b.vx *= ns / sp; b.vy *= ns / sp;
      }
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (!b.inNet && this.phase === "play") this.keeperSweep(px, py);
    if (b.owner) return;

    if (b.inNet) {
      // inside the goal: stop at the back of the net
      if (b.y < -1.8) { b.y = -1.8; b.vy = Math.abs(b.vy) * 0.1; }
      if (b.y > L + 1.8) { b.y = L + 1.8; b.vy = -Math.abs(b.vy) * 0.1; }
      b.x = clamp(b.x, GX0 + 0.15, GX1 - 0.15);
      b.vx *= 0.9; b.vy *= 0.9;
      if (b.z > GOAL_H - 0.2) { b.z = GOAL_H - 0.2; b.vz = -Math.abs(b.vz) * 0.2; }
      return;
    }
    this.checkGoalLine(px, py);
    if (this.phase !== "play") return;
    if (b.x < -BALL_R || b.x > W + BALL_R) {
      var tt = b.lastTouch ? b.lastTouch.team.opp : this.teams[0];
      this.ballOut("throwin", tt, clamp(b.x, 0.3, W - 0.3), clamp(b.y, 1, L - 1));
    }
  };

  P.checkGoalLine = function (px, py) {
    var b = this.ball;
    var crossedTop = py >= 0 && b.y < 0, crossedBot = py <= L && b.y > L;
    if (!crossedTop && !crossedBot) return;
    var lineY = crossedTop ? 0 : L;
    var t = (lineY - py) / (b.y - py);
    var cx = SU.lerp(px, b.x, isFinite(t) ? t : 1);
    // posts
    var postHit = (Math.abs(cx - GX0) < 0.12 + BALL_R || Math.abs(cx - GX1) < 0.12 + BALL_R) && b.z < GOAL_H;
    var barHit = cx > GX0 && cx < GX1 && b.z >= GOAL_H - 0.1 && b.z < GOAL_H + 0.25;
    if (postHit || barHit) {
      b.y = lineY + (crossedTop ? 0.15 : -0.15);
      b.vy = -b.vy * 0.55;
      if (postHit) b.vx = b.vx * 0.5 + (rnd() - 0.5) * 6;
      else b.vz = -Math.abs(b.vz) * 0.6;
      this.sound("post", 1);
      this.say(postHit ? "¡Al poste!" : "¡Al larguero!", 1.2);
      return;
    }
    // which team defends this goal?
    var defending = this.teams[0].dir > 0 ? (crossedTop ? this.teams[0] : this.teams[1]) : (crossedTop ? this.teams[1] : this.teams[0]);
    if (this.phase === "shootout") {
      if (cx > GX0 && cx < GX1 && b.z < GOAL_H) { b.inNet = true; this.shootoutGoal(); }
      return;
    }
    if (this.phase !== "play") return;
    if (cx > GX0 && cx < GX1 && b.z < GOAL_H) {
      b.inNet = true;
      this.goalScored(defending.opp);
      return;
    }
    // out over the goal line
    var lastTeam = b.lastTouch ? b.lastTouch.team : defending.opp;
    if (lastTeam === defending) {
      var cxs = cx < W / 2 ? 0.5 : W - 0.5;
      this.ballOut("corner", defending.opp, cxs, crossedTop ? 0.5 : L - 0.5);
    } else {
      var gx = cx < W / 2 ? W / 2 - 9 : W / 2 + 9;
      this.ballOut("goalkick", defending, gx, crossedTop ? SIX_D : L - SIX_D);
    }
  };

  P.goalScored = function (team) {
    var b = this.ball;
    team.score++;
    var scorer = b.lastTouch;
    var og = !scorer || scorer.team !== team;
    if (og && b.shooter && b.shooter.team === team && this.time - b.kickTime < 4) { scorer = b.shooter; og = false; }
    this.events.push({ team: team.key, name: scorer ? scorer.name : "?", num: scorer ? scorer.num : 0,
      min: this.minute(), og: og });
    this.phase = "goal";
    this.phaseT = 0;
    this.kickoffTeam = team.opp;
    this.say(og ? "¡GOL en propia puerta!" : "¡GOOOL!", 3);
    this.lastGoal = { team: team, scorer: scorer, og: og };
    this.sound("goal", 1);
  };

  // ---------- possession ----------
  P.checkPossession = function () {
    var b = this.ball;
    if (b.owner) return;
    var best = null, bd = 1e9;
    for (var i = 0; i < this.players.length; i++) {
      var p = this.players[i];
      if (p.down > 0 || p.slide > 0 || p.kickCd > 0) continue;
      var reachZ = p.isGK && this.inBox(p.team, b.x, b.y, 0) ? 2.5 : 1.0;
      var reach = p.isGK ? (p.dive > 0 ? 1.3 : 1.0) : 0.75;
      var d = dist(p.x, p.y, b.x, b.y);
      if (d < reach && b.z < reachZ && d < bd) { bd = d; best = p; }
      // headers
      if (!p.isGK && b.z >= 1.0 && b.z < 2.4 && d < 0.8 && this.time - b.kickTime > 0.25 && (!b.lastTouch || b.lastTouch !== p)) {
        this.header(p);
        return;
      }
    }
    if (!best) return;
    var p2 = best;
    var relSpeed = len(b.vx - p2.vx, b.vy - p2.vy);
    if (p2.isGK && this.inBox(p2.team, b.x, b.y, 0)) {
      if (b.kind === "shot" || b.kind === "header") { if (!this.gkSave(p2)) return; }
      else this.giveBall(p2, true);
      return;
    }
    var limit = 13 + p2.a.dri * 0.13;
    if (relSpeed > limit) {
      // failed control: deflection
      if (rnd() < 0.6) {
        b.vx = b.vx * 0.35 + (rnd() - 0.5) * 5; b.vy = b.vy * 0.35 + (rnd() - 0.5) * 5; b.vz = Math.abs(b.vz) * 0.3 + rnd() * 2;
        b.lastTouch = p2; b.kind = "deflect"; b.kickTime = this.time; p2.kickCd = 0.3;
        this.sound("kick", 0.4);
        return;
      }
    }
    this.giveBall(p2, false);
  };

  P.giveBall = function (p, gkHands) {
    var b = this.ball;
    var prev = b.lastTouch;
    b.owner = p; b.lastTouch = p; b.kind = null; b.intended = null; b.shooter = null;
    p.protect = 0.3;
    p.decideT = Math.max(p.decideT, this.level.react * (p.team.isUser ? 0.6 : 1) * (0.6 + rnd() * 0.8));
    if (gkHands) { p.hold = 0.01; b.z = 1; }
    if (p.team.isUser && !p.isGK) {
      this.setHuman(p.team, p);
      // buffered one-touch action
      var bf = p.team.buffer;
      if (bf && this.time - bf.t < 0.35 && p === p.team.human) {
        p.team.buffer = null;
        if (bf.type === "shoot") this.shoot(p, bf.power, bf.aim);
        else if (bf.type === "pass") this.passInDirection(p, bf.dx, bf.dy, false);
        else if (bf.type === "long") this.passInDirection(p, bf.dx, bf.dy, true);
      }
    }
    void prev;
  };

  // ---------- kicking ----------
  P.kick = function (p, vx, vy, vz, kind, intended) {
    var b = this.ball;
    b.owner = null;
    b.x = p.x + Math.cos(p.face) * 0.6; b.y = p.y + Math.sin(p.face) * 0.6;
    if (p.isGK && p.hold > 0) { b.x = p.x + Math.cos(p.face) * 0.8; b.y = p.y + Math.sin(p.face) * 0.8; b.z = Math.max(b.z, 0.5); }
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.lastTouch = p; b.kind = kind; b.kickTime = this.time; b.intended = intended || null;
    b.gkChecked = {};
    if (kind === "shot" || kind === "header") b.shooter = p; else b.shooter = null;
    p.kickCd = 0.3; p.hold = 0; p.charge = 0;
    var power = len(vx, vy);
    this.sound("kick", clamp(power / 30, 0.2, 1));
  };

  P.pressure = function (p) {
    var md = 99;
    p.team.opp.players.forEach(function (o) {
      var d = dist(p.x, p.y, o.x, o.y);
      if (d < md) md = d;
    });
    return md;
  };

  // Pass to a point (ground or lofted).
  P.passTo = function (p, tx, ty, lofted, receiver, isThrow) {
    var dx = tx - p.x, dy = ty - p.y, d = Math.max(1, len(dx, dy));
    var pas = p.a.pas;
    var pressure = this.pressure(p);
    var err = (1 - pas / 100) * 0.13 + (pressure < 1.5 ? 0.03 : 0) + (1 - p.stamina) * 0.04;
    if (isThrow) err *= 0.6;
    var ang = Math.atan2(dy, dx) + SU.gauss() * err * 0.6;
    var spdErr = 1 + SU.gauss() * err * 0.5;
    p.face = Math.atan2(dy, dx);
    if (!lofted) {
      var v = speedForDistance(d, clamp(5 + d * 0.18, 5, 11)) * spdErr;
      v = clamp(v, 6, isThrow ? 15 : 34);
      this.kick(p, Math.cos(ang) * v, Math.sin(ang) * v, isThrow ? 2.5 : 0, "pass", receiver);
      if (isThrow) this.ball.z = 1.8;
    } else {
      var T = clamp(0.55 + d / 22, 0.8, 2.3);
      var vh = d / T * 1.08 * spdErr;
      var vz = G * T / 2;
      this.kick(p, Math.cos(ang) * vh, Math.sin(ang) * vh, vz, "lob", receiver);
    }
  };

  // Choose a teammate in a direction (human passing).
  P.findReceiver = function (p, dx, dy, lofted) {
    var best = null, bs = 1e9, team = p.team;
    var dl = len(dx, dy) || 1; dx /= dl; dy /= dl;
    for (var pass = 0; pass < 2 && !best; pass++) {
      var maxAng = pass === 0 ? 0.6 : 1.2;
      team.players.forEach(function (q) {
        if (q === p) return;
        var vx = q.x - p.x, vy = q.y - p.y, d = len(vx, vy);
        if (d < 3 || (q.isGK && d > 30)) return;
        if (!lofted && d > 45) return;
        var ang = Math.acos(clamp((vx * dx + vy * dy) / d, -1, 1));
        if (ang > maxAng) return;
        var s = ang * 25 + d * (lofted ? 0.1 : 0.45);
        if (s < bs) { bs = s; best = q; }
      });
    }
    return best;
  };

  P.passInDirection = function (p, dx, dy, lofted) {
    if (!dx && !dy) { dx = Math.cos(p.face); dy = Math.sin(p.face); }
    var r = this.findReceiver(p, dx, dy, lofted);
    if (this.phase === "setpiece" && this.set && this.set.type === "throwin") {
      if (r && dist(p.x, p.y, r.x, r.y) > 22) r = null;
    }
    var isThrow = this.phase === "setpiece" && this.set && this.set.type === "throwin";
    if (r) {
      var d = dist(p.x, p.y, r.x, r.y);
      var t = lofted ? clamp(0.55 + d / 22, 0.8, 2.3) : d / 16;
      var lead = lofted ? 0.6 : 0.8;
      var tx = r.x + r.vx * t * lead, ty = r.y + r.vy * t * lead;
      this.passTo(p, tx, ty, lofted, r, isThrow);
    } else {
      var l = len(dx, dy) || 1;
      var dd = lofted ? 28 : 12;
      this.passTo(p, p.x + dx / l * dd, p.y + dy / l * dd, lofted, null, isThrow);
    }
  };

  // Shot at the goal the player's team attacks. aim: -1..1 horizontal (from shooter's view) or null.
  P.shoot = function (p, power, aim) {
    var team = p.team, gy = goalY(team);
    var keeper = team.opp.players[0];
    var tx;
    if (aim == null || Math.abs(aim) < 0.2) {
      var side = keeper.x < W / 2 ? 1 : -1;
      if (Math.abs(keeper.x - W / 2) < 0.4) side = rnd() < 0.5 ? 1 : -1;
      tx = W / 2 + side * (2.2 + rnd() * 0.9);
    } else {
      // aim is relative to the shooter's facing; convert to world x
      var worldSide = team.dir < 0 ? aim : -aim;
      tx = W / 2 + clamp(worldSide, -1, 1) * 2.9;
    }
    var dx = tx - p.x, dy = gy - p.y, d = len(dx, dy);
    var sht = p.a.sht;
    var pressure = this.pressure(p);
    var err = 0.015 + (1 - sht / 100) * 0.11 + power * power * 0.035 + (pressure < 1.2 ? 0.03 : 0) +
      (1 - p.stamina) * 0.04 + Math.max(0, d - 25) * 0.002;
    var ang = Math.atan2(dy, dx) + SU.gauss() * err;
    var speed = 12 + power * 12 + sht * 0.065;
    var t = d / speed;
    var hTarget = 0.3 + power * 1.2 + Math.abs(SU.gauss()) * err * 6;
    if (power > 0.88) hTarget += (power - 0.88) * 14 * rnd();
    var vz = clamp((hTarget + 0.5 * G * t * t) / Math.max(0.15, t), 0.5, 9);
    p.face = Math.atan2(dy, dx);
    this.kick(p, Math.cos(ang) * speed, Math.sin(ang) * speed, vz, "shot");
    this.stats.shots[team.index]++;
    var cx = p.x + Math.cos(ang) * Math.abs(dy / Math.sin(ang || 1e-3));
    var tl = Math.abs(dy) / Math.abs(Math.sin(ang) * speed || 1);
    var zAt = vz * tl - 0.5 * G * tl * tl;
    if (cx > GX0 && cx < GX1 && zAt < GOAL_H) this.stats.onTarget[team.index]++;
  };

  P.header = function (p) {
    var b = this.ball, team = p.team, gy = goalY(team);
    var dg = dist(p.x, p.y, W / 2, gy);
    p.kickCd = 0.3;
    var human = team.human === p && this.input;
    var wantShot = human ? (this.input.held.shoot || (team.buffer && team.buffer.type === "shoot" && this.time - team.buffer.t < 0.5)) :
      dg < 16;
    if (wantShot && dg < 22) {
      var tx = W / 2 + (rnd() - 0.5) * 6;
      var dx = tx - p.x, dy = gy - p.y, d = len(dx, dy);
      var err = 0.05 + (1 - p.a.sht / 100) * 0.12;
      var ang = Math.atan2(dy, dx) + SU.gauss() * err;
      var sp = 11 + p.a.sht * 0.06;
      this.kick(p, Math.cos(ang) * sp, Math.sin(ang) * sp, -1 + rnd() * 2.5, "header");
      this.ball.z = Math.max(this.ball.z, 1.5);
      this.stats.shots[team.index]++;
      void d;
    } else {
      // clearing / directing header away from own goal
      var away = -team.dir; // towards opponent half is +dir... dir points at goal attacked
      var ax = (rnd() - 0.5) * 0.8, ay = team.dir;
      var l = len(ax, ay);
      var sp2 = 9 + rnd() * 4;
      this.kick(p, ax / l * sp2, ay / l * sp2, 3 + rnd() * 2, "clear");
      void away;
    }
    if (human) team.buffer = null;
  };

  // ---------- tackles ----------
  P.tryTackle = function (p) {
    var b = this.ball, o = b.owner;
    if (!o || o.team === p.team || p.tackleCd > 0 || o.protect > 0) return false;
    if (o.isGK && o.hold > 0) return false;
    var d = dist(p.x, p.y, o.x, o.y);
    if (d > 1.35) return false;
    p.tackleCd = 0.8;
    var behind = Math.cos(o.face) * (p.x - o.x) + Math.sin(o.face) * (p.y - o.y) < -0.2;
    var chance = clamp(0.32 + (p.a.def - o.a.dri) * 0.011 - (behind ? 0.12 : 0), 0.06, 0.8);
    if (rnd() < chance) {
      this.sound("tackle", 0.6);
      if (rnd() < 0.55) { this.giveBall(p, false); p.protect = 0.5; }
      else {
        b.owner = null; b.lastTouch = p; b.kind = "loose"; b.kickTime = this.time;
        var a = Math.atan2(o.y - p.y, o.x - p.x) + (rnd() - 0.5) * 1.6;
        b.vx = Math.cos(a) * 5; b.vy = Math.sin(a) * 5;
        o.kickCd = 0.3;
      }
      o.protect = 0;
      return true;
    }
    // failed: small chance of foul when from behind
    if (behind && rnd() < 0.25) { this.foul(p, o); return true; }
    p.down = 0.25;
    return false;
  };

  P.startSlide = function (p) {
    if (p.slide > 0 || p.down > 0 || p.tackleCd > 0) return;
    var sp = 8 + p.a.spd * 0.02;
    p.slide = 0.5; p.sdx = Math.cos(p.face) * sp; p.sdy = Math.sin(p.face) * sp;
    p.tackleCd = 1.2; p.slideHit = false;
    this.sound("slide", 0.5);
  };

  P.slideContact = function (p) {
    if (p.slideHit || this.phase !== "play") return;
    var b = this.ball, o = b.owner;
    var db = dist(p.x + Math.cos(p.face) * 0.5, p.y + Math.sin(p.face) * 0.5, b.x, b.y);
    if (o && o.team !== p.team) {
      var dpo = dist(p.x, p.y, o.x, o.y);
      if (db < 1.0 && !(o.isGK && o.hold > 0)) {
        p.slideHit = true;
        var chance = clamp(0.55 + (p.a.def - o.a.dri) * 0.012, 0.15, 0.9);
        var behind = Math.cos(o.face) * Math.cos(p.face) + Math.sin(o.face) * Math.sin(p.face) > 0.5;
        if (behind) chance -= 0.2;
        if (rnd() < chance) {
          b.owner = null; b.lastTouch = p; b.kind = "loose"; b.kickTime = this.time;
          b.vx = p.sdx * 0.9 + (rnd() - 0.5) * 3; b.vy = p.sdy * 0.9 + (rnd() - 0.5) * 3; b.vz = 0;
          o.kickCd = 0.4;
          this.sound("tackle", 0.8);
          if (rnd() < 0.2) o.down = 0.6;
        } else if (dpo < 1.1 && rnd() < (behind ? 0.85 : 0.5)) {
          this.foul(p, o);
        }
      }
    } else if (!o && db < 0.9 && b.z < 0.5) {
      p.slideHit = true;
      b.lastTouch = p; b.kind = "loose"; b.kickTime = this.time;
      b.vx = p.sdx * 1.1; b.vy = p.sdy * 1.1;
      this.sound("kick", 0.5);
    }
  };

  P.foul = function (p, victim) {
    if (this.phase !== "play") return;
    this.stats.fouls[p.team.index]++;
    victim.down = 0.9;
    this.sound("whistle", 1);
    var team = victim.team, b = this.ball;
    var x = victim.x, y = victim.y;
    var inBox = this.inBox(p.team, x, y, 0);
    this.phase = "dead";
    this.phaseT = 0.3;
    b.owner = null; b.vx *= 0.3; b.vy *= 0.3;
    if (inBox) {
      var gy = goalY(team);
      this.pendingSet = { type: "penalty", team: team, x: W / 2, y: gy - team.dir * PEN_SPOT };
    } else {
      this.pendingSet = { type: "freekick", team: team, x: clamp(x, 1, W - 1), y: clamp(y, 1, L - 1) };
    }
  };

  // ---------- goalkeeper ----------
  // Swept save check: does the ball's path this frame pass within a keeper's reach?
  P.keeperSweep = function (px, py) {
    var b = this.ball;
    if (!(b.kind === "shot" || b.kind === "header" || b.kind === "deflect")) return;
    for (var i = 0; i < 2; i++) {
      var gk = this.teams[i].players[0];
      if (b.gkChecked[i] || b.lastTouch === gk) continue;
      if (!this.inBox(gk.team, b.x, b.y, 1)) continue;
      var reach = gk.dive > 0 ? 1.0 + gk.a.gk * 0.004 : gk.down > 0 ? 0.75 : 0.85 + gk.a.gk * 0.002;
      var reachZ = gk.dive > 0 ? 1.9 : gk.down > 0 ? 0.6 : 2.55;
      if (b.z > reachZ) continue;
      var sx = b.x - px, sy = b.y - py, sl = sx * sx + sy * sy;
      var u = sl > 0 ? clamp(((gk.x - px) * sx + (gk.y - py) * sy) / sl, 0, 1) : 0;
      var cx = px + sx * u, cy = py + sy * u;
      if (dist(gk.x, gk.y, cx, cy) < reach) {
        b.x = cx; b.y = cy;
        this.gkSave(gk);
        return;
      }
    }
  };

  P.gkSave = function (gk) {
    var b = this.ball;
    var key = gk.team.index;
    if (b.gkChecked[key]) return false;
    b.gkChecked[key] = true;
    var speed = len(b.vx, b.vy);
    var chance = clamp(0.62 + (gk.a.gk - 75) * 0.022 - (speed - 20) * 0.018 + (gk.dive > 0 ? -0.08 : 0.08), 0.2, 0.96);
    if (b.kind === "header") chance += 0.08;
    if (rnd() > chance) return false;
    var hold = clamp(0.25 + (gk.a.gk - 60) * 0.012 - (speed - 15) * 0.025, 0.08, 0.85);
    this.sound("save", 1);
    if (rnd() < hold) {
      this.giveBall(gk, true);
      gk.dive = 0; gk.down = 0;
      this.say("¡Parada!", 1);
    } else {
      // parry
      var team = gk.team;
      var out = gk.x < W / 2 ? -1 : 1;
      if (Math.abs(b.x - W / 2) > 1) out = b.x < W / 2 ? -1 : 1;
      b.vx = out * (4 + rnd() * 6);
      // usually back into play, sometimes behind for a corner
      b.vy = rnd() < 0.35 ? -team.dir * (2 + rnd() * 3) : team.dir * (3 + rnd() * 5);
      b.vz = 1 + rnd() * 3;
      b.lastTouch = gk; b.kind = "parry"; b.kickTime = this.time; b.shooter = null;
      gk.kickCd = 0.5;
      this.say("¡Despeja el portero!", 1);
    }
    return true;
  };

  P.gkBehaviour = function (p, dt) {
    var b = this.ball, team = p.team, gy = ownGoalY(team), s = -team.dir; // s: from own goal into field
    if (b.owner === p) {
      p.vx *= 0.8; p.vy *= 0.8;
      if (p.hold > 0) p.hold += dt;
      var wait = p.hold > 0 ? 1.4 : 0.6;
      if (this.phaseT >= 0 && (p.hold > wait || (p.hold === 0 && p.protect <= 0))) this.gkDistribute(p);
      return;
    }
    // Reaction to shots
    var incoming = !b.owner && (b.kind === "shot" || b.kind === "header" || b.kind === "deflect") &&
      ((team.dir > 0 && b.vy < -3) || (team.dir < 0 && b.vy > 3));
    if (incoming && p.dive <= 0 && p.down <= 0) {
      if (p.gkSeen !== b.kickTime) {
        var react = clamp(0.2 - p.a.gk * 0.0012 + (team.isUser ? 0 : this.level.gkReact) + rnd() * 0.08, 0.04, 0.3);
        p.gkReactAt = this.time + react;
        p.gkSeen = b.kickTime;
        p.gkDone = false;
      }
      if (!p.gkDone && this.time >= p.gkReactAt) {
        var tHit = (p.y - b.y) / (b.vy || 1e-3);
        if (tHit > 0 && tHit < 2) {
          var xp = b.x + b.vx * tHit;
          var zp = b.z + b.vz * tHit - 0.5 * G * tHit * tHit;
          var lateral = xp - p.x;
          if (Math.abs(lateral) > 0.7 && Math.abs(xp - W / 2) < GOAL_HALF + 1.5 && zp < 3) {
            var dsp = 5 + p.a.gk * 0.045;
            var dirx = lateral > 0 ? 1 : -1;
            p.dive = clamp(Math.abs(lateral) / dsp, 0.2, 0.55);
            p.dvx = dirx * dsp; p.dvy = (b.y - p.y) > 0 ? 0.5 : -0.5;
            p.face = Math.atan2(0, dirx);
            p.gkDone = true;
            return;
          }
          // ball coming close to him: step into line
          this.moveTo(p, clamp(xp, GX0 - 0.5, GX1 + 0.5), p.y, 1, dt, false);
          return;
        }
      }
    }
    // Rush out for loose balls in the box
    if (!b.owner && team.chaser === p && this.inBox(team, b.x, b.y, 0) && b.kind !== "shot") {
      var it = p.icpt || { x: b.x, y: b.y };
      this.moveTo(p, it.x, it.y, 1, dt, false);
      return;
    }
    // 1v1: close down an attacker who is through on goal
    if (b.owner && b.owner.team !== team && this.inBox(team, b.owner.x, b.owner.y, -4) &&
        dist(b.owner.x, b.owner.y, W / 2, gy) < 13) {
      var o = b.owner;
      var tx = SU.lerp(o.x, W / 2, 0.3), ty = SU.lerp(o.y, gy, 0.45);
      this.moveTo(p, tx, ty, 1, dt, true);
      if (dist(p.x, p.y, o.x, o.y) < 1.3 && rnd() < 0.08) {
        // smother
        if (rnd() < 0.4 + (p.a.gk - o.a.dri) * 0.01) this.giveBall(p, true);
        else { p.dive = 0.25; p.dvx = (o.x - p.x) * 3; p.dvy = (o.y - p.y) * 3; }
      }
      return;
    }
    // Positioning on the line between ball and goal centre
    var bx = b.x, by = b.y;
    var dBall = dist(bx, by, W / 2, gy);
    var depth = clamp(0.8 + dBall * 0.07, 0.8, 5);
    if (dBall > 40) depth = clamp(depth + (dBall - 40) * 0.12, 0, 11);
    var ax = bx - W / 2, ay = by - gy, al = len(ax, ay) || 1;
    var tx2 = W / 2 + ax / al * depth, ty2 = gy + ay / al * depth;
    tx2 = clamp(tx2, GX0 - 0.6, GX1 + 0.6);
    if ((ty2 - gy) * s < 0.5) ty2 = gy + s * 0.5;
    this.moveTo(p, tx2, ty2, 0.85, dt, true);
  };

  P.gkDistribute = function (p) {
    var team = p.team, self = this;
    var best = null, bs = -1e9;
    team.players.forEach(function (q) {
      if (q === p) return;
      var d = dist(p.x, p.y, q.x, q.y);
      var open = self.pressure(q);
      var n = toNorm(team, q.x, q.y);
      var s = Math.min(open, 10) * 2 + n.fy * 10 - Math.abs(d - 22) * 0.3 + rnd() * 4;
      if (s > bs) { bs = s; best = { q: q, d: d }; }
    });
    if (!best) return;
    var lofted = best.d > 30 || this.pressure(best.q) < 4;
    this.passTo(p, best.q.x + best.q.vx * 0.6, best.q.y + best.q.vy * 0.6, lofted, best.q);
  };

  // ---------- AI ----------
  // Formation target (attacking = this player's team has the ball).
  P.shapeTarget = function (p, attacking) {
    var team = p.team, b = this.ball;
    var nb = toNorm(team, b.x, b.y);
    var fx, fy;
    var group = SU.POS_GROUP[p.role];
    if (attacking) {
      fy = p.fy * 0.6 + nb.fy * 0.42 + 0.1;
      if (group === "FWD") fy = Math.max(fy, Math.min(nb.fy + 0.18, 0.9));
      if (group === "DEF") fy = Math.min(fy, nb.fy - 0.04, 0.6);
      fx = p.fx + (nb.fx - 0.5) * 0.25;
      if (p.role === "LB" || p.role === "LM" || p.role === "LW") fx -= 0.05;
      if (p.role === "RB" || p.role === "RM" || p.role === "RW") fx += 0.05;
      fy = clamp(fy, 0.06, 0.9);
    } else {
      fy = p.fy * 0.55 + nb.fy * 0.42 - 0.04;
      if (group === "FWD") fy = Math.max(fy, 0.38);
      if (group === "DEF") fy = Math.min(fy, nb.fy - 0.03);
      fx = p.fx * 0.7 + nb.fx * 0.3;
      fy = clamp(fy, 0.05, 0.75);
    }
    fx = clamp(fx, 0.04, 0.96);
    return toWorld(team, fx, fy);
  };

  P.aiBehaviour = function (p, dt) {
    var b = this.ball, team = p.team;
    if (b.owner === p) { this.carrierAI(p, dt); return; }
    var hasBall = b.owner && b.owner.team === team;
    var oppBall = b.owner && b.owner.team !== team;

    if (this.phase === "dead") {
      var t0 = this.shapeTarget(p, this.pendingSet && this.pendingSet.team === team);
      this.moveTo(p, t0.x, t0.y, 0.6, dt, true);
      return;
    }

    if (!b.owner) {
      if (team.chaser === p || (b.intended === p && b.lastTouch && b.lastTouch.team === team)) {
        var it = p.icpt || { x: b.x, y: b.y };
        this.moveTo(p, it.x, it.y, 1, dt, false);
        return;
      }
      var t1 = this.shapeTarget(p, this.attacking === team);
      this.moveTo(p, t1.x, t1.y, 0.75, dt, true);
      return;
    }

    if (hasBall) {
      var tgt = this.shapeTarget(p, true);
      // forward runs
      p.runT -= dt;
      var grp = SU.POS_GROUP[p.role];
      if (p.runT <= 0) {
        p.runT = 2 + rnd() * 3;
        p.running = (grp === "FWD" && rnd() < 0.7) || (grp === "MID" && rnd() < 0.3) ||
          ((p.role === "LB" || p.role === "RB") && rnd() < 0.12);
        p.runDx = (rnd() - 0.5) * 10;
      }
      if (p.running) {
        var nb = toNorm(team, b.x, b.y);
        var depth = clamp(nb.fy + 0.22, 0.3, 0.93);
        var w = toWorld(team, clamp(p.fx + p.runDx / W, 0.15, 0.85), depth);
        tgt = { x: w.x, y: w.y };
      }
      // keep distance from carrier
      var c = b.owner;
      var dc = dist(tgt.x, tgt.y, c.x, c.y);
      if (dc < 7) {
        var ax = tgt.x - c.x, ay = tgt.y - c.y, al = len(ax, ay) || 1;
        tgt = { x: c.x + ax / al * 7, y: c.y + ay / al * 7 };
      }
      this.moveTo(p, tgt.x, tgt.y, p.running ? 0.95 : 0.8, dt, true);
      return;
    }

    if (oppBall) {
      var o = b.owner;
      var gy = ownGoalY(team);
      if (team.chaser === p) {
        // press the carrier, staying goal-side
        var gx = W / 2;
        var ax2 = gx - o.x, ay2 = gy - o.y, l2 = len(ax2, ay2) || 1;
        var d = dist(p.x, p.y, o.x, o.y);
        var off = d > 3 ? 0.6 : 0.3;
        var px = o.x + ax2 / l2 * off + o.vx * 0.25, py = o.y + ay2 / l2 * off + o.vy * 0.25;
        this.moveTo(p, px, py, d > 6 ? 1 : 0.9, dt, false);
        if (d < 1.3 && rnd() < dt * 2.2 * this.level.tackle * (team.isUser ? 1 : 1)) this.tryTackle(p);
        else if (d < 2.6 && d > 1.4 && rnd() < dt * 0.12 * this.level.tackle && !team.isUser) {
          p.face = Math.atan2(o.y - p.y, o.x - p.x);
          this.startSlide(p);
        }
        return;
      }
      if (team.cover === p) {
        var cx = SU.lerp(o.x, W / 2, 0.35), cy = SU.lerp(o.y, gy, 0.3);
        this.moveTo(p, cx, cy, 0.9, dt, true);
        return;
      }
      var t2 = this.shapeTarget(p, false);
      // mark the nearest attacker in zone
      var grp2 = SU.POS_GROUP[p.role];
      if (grp2 !== "FWD") {
        var mark = null, md = grp2 === "DEF" ? 9 : 7;
        team.opp.players.forEach(function (q) {
          if (q.isGK || q === o) return;
          var dq = dist(q.x, q.y, t2.x, t2.y);
          if (dq < md) { md = dq; mark = q; }
        });
        if (mark) {
          var mx = SU.lerp(mark.x, W / 2, 0.08), my = mark.y + (gy - mark.y) * 0.08 + (gy > mark.y ? 1.2 : -1.2);
          t2 = { x: SU.lerp(t2.x, mx, 0.7), y: SU.lerp(t2.y, my, 0.7) };
        }
      }
      this.moveTo(p, t2.x, t2.y, 0.85, dt, true);
    }
  };

  // Ball carrier decisions (CPU or user-team teammates without human).
  P.carrierAI = function (p, dt) {
    var team = p.team, opp = team.opp, gy = goalY(team);
    p.decideT -= dt;
    var dGoal = dist(p.x, p.y, W / 2, gy);
    var n = toNorm(team, p.x, p.y);
    var pressure = this.pressure(p);
    var noise = this.level.noise * (team.isUser ? 0.5 : 1);

    // Dribble direction: towards goal, avoiding opponents.
    var tx = W / 2, ty = gy;
    if (n.fx < 0.2 || n.fx > 0.8) { if (n.fy < 0.82) { tx = p.x; ty = gy; } }
    var dx = tx - p.x, dy = ty - p.y, dl = len(dx, dy) || 1;
    dx /= dl; dy /= dl;
    var rx = 0, ry = 0;
    opp.players.forEach(function (o) {
      var ox = p.x - o.x, oy = p.y - o.y, od = len(ox, oy);
      if (od < 5 && od > 0.01) {
        var ahead = (o.x - p.x) * dx + (o.y - p.y) * dy;
        var w = (5 - od) / 5 * (ahead > -0.5 ? 1.6 : 0.5);
        rx += ox / od * w; ry += oy / od * w;
      }
    });
    var mx = dx + rx, my = dy + ry, ml = len(mx, my) || 1;
    var spd = pressure > 6 ? 1 : 0.88;
    this.steer(p, mx / ml * this.maxSpeed(p) * spd * (0.9 + p.a.dri * 0.001), my / ml * this.maxSpeed(p) * spd, dt);

    if (p.decideT > 0 || p.kickCd > 0) return;
    p.decideT = this.level.react * (0.7 + rnd() * 0.6) + 0.08;

    // Shooting
    var angleOk = Math.abs(p.x - W / 2) < 20;
    if (dGoal < 29 && angleOk) {
      var q = (29 - dGoal) / 29;
      var pShoot = dGoal < 14 ? 0.9 : q * q * 1.2 + (pressure < 2 ? 0.12 : 0);
      if (p.a.sht > 85) pShoot += 0.08;
      if (rnd() < pShoot) {
        var power = clamp(0.55 + dGoal / 45 + (rnd() - 0.5) * 0.25 * (1 + noise), 0.35, 0.95);
        var keeper = opp.players[0];
        var side = keeper.x < W / 2 ? 1 : -1;
        if (rnd() < 0.25 + noise * 0.3) side = -side;
        var aim = (team.dir < 0 ? side : -side) * (0.7 + rnd() * 0.25);
        this.shoot(p, power, aim);
        return;
      }
    }

    // Crossing from wide areas
    if ((n.fx < 0.2 || n.fx > 0.8) && n.fy > 0.78) {
      var tgt = this.bestBoxTarget(p);
      if (tgt && rnd() < 0.7) {
        this.passTo(p, tgt.x + (rnd() - 0.5) * 2 * noise, tgt.y + (rnd() - 0.5) * 2 * noise, true, tgt.q);
        return;
      }
    }

    // Passing options
    var best = this.bestPass(p, noise);
    // space ahead in a forward cone
    var space = 30;
    opp.players.forEach(function (o) {
      var ox = o.x - p.x, oy = o.y - p.y, od = len(ox, oy);
      var fwd = (ox * dx + oy * dy) / (od || 1);
      if (fwd > 0.5 && od < space) space = od;
    });
    var dribbleValue = (space > 10 ? 22 : space > 6 ? 12 : space > 3 ? 3 : -6) + (pressure < 2 ? -6 : 0) + (n.fy < 0.3 ? -4 : 0);
    if (p.a.dri > 85) dribbleValue += 3;
    if (best && (best.score > dribbleValue || (pressure < 1.6 && best.score > -8))) {
      this.passTo(p, best.x, best.y, best.lofted, best.q);
      return;
    }
    // Clear the ball under heavy pressure in own third
    if (pressure < 1.4 && n.fy < 0.25) {
      var cl = toWorld(team, clamp(n.fx + (rnd() - 0.5) * 0.4, 0.1, 0.9), n.fy + 0.4);
      this.passTo(p, cl.x, cl.y, true, null);
    }
  };

  P.bestBoxTarget = function (p) {
    var team = p.team, gy = goalY(team), self = this, best = null, bs = -1e9;
    team.players.forEach(function (q) {
      if (q === p || q.isGK) return;
      if (Math.abs(q.y - gy) > 18 || Math.abs(q.x - W / 2) > 14) return;
      var s = self.pressure(q) * 2 + q.a.sht * 0.05 + rnd() * 3;
      if (s > bs) { bs = s; best = q; }
    });
    if (!best) return { x: W / 2 + (rnd() - 0.5) * 8, y: gy - team.dir * 9, q: null };
    return { x: best.x + best.vx * 0.8, y: best.y + best.vy * 0.8, q: best };
  };

  P.bestPass = function (p, noise) {
    var team = p.team, opp = team.opp, self = this;
    var np = toNorm(team, p.x, p.y);
    var best = null;
    team.players.forEach(function (q) {
      if (q === p || q.down > 0) return;
      var d = dist(p.x, p.y, q.x, q.y);
      if (d < 4 || d > 45) return;
      if (q.isGK && np.fy > 0.3) return;
      var lofted = d > 28;
      var t = lofted ? clamp(0.55 + d / 22, 0.8, 2.3) : d / 15;
      var tx = q.x + q.vx * t * 0.7, ty = q.y + q.vy * t * 0.7;
      // through ball for runners
      if (q.running && !lofted) {
        var ahead = toNorm(team, tx, ty);
        var w = toWorld(team, ahead.fx, Math.min(ahead.fy + 0.04, 0.92));
        tx = w.x; ty = w.y;
      }
      var nq = toNorm(team, tx, ty);
      var progress = (nq.fy - np.fy) * 80;
      var open = 10;
      var risk = 0;
      var vEnd = clamp(5 + d * 0.18, 5, 11), vavg = (speedForDistance(d, vEnd) + vEnd) / 2;
      opp.players.forEach(function (o) {
        var od = dist(o.x, o.y, tx, ty);
        if (od < open) open = od;
        var us = lofted ? [1] : [0.25, 0.5, 0.75, 1];
        for (var k = 0; k < us.length; k++) {
          var u = us[k];
          var px = p.x + (tx - p.x) * u, py = p.y + (ty - p.y) * u;
          var tb = lofted ? t : u * d / vavg;
          var to = Math.max(0, dist(o.x, o.y, px, py) - (o.isGK ? 1.2 : 0.8)) / 7.5 + 0.18;
          if (to < tb) { risk += 6 + (tb - to) * 30; break; }
        }
      });
      var s = progress + Math.min(open, 8) * 2.2 - risk - (lofted ? 6 : 0) - Math.max(0, d - 30) * 0.4 +
        SU.gauss() * 6 * noise;
      if (nq.fy > 0.97 || nq.fx < 0.02 || nq.fx > 0.98) s -= 20;
      if (!best || s > best.score) best = { q: q, x: tx, y: ty, score: s, lofted: lofted };
    });
    return best;
  };

  // ---------- set piece behaviour ----------
  P.setpieceBehaviour = function (p, dt) {
    var sp = this.set, b = this.ball;
    if (p === sp.taker) {
      p.vx = 0; p.vy = 0;
      var human = p.team.human === p && this.input;
      if (human) {
        var inp = this.input;
        if (inp.moving) p.face = Math.atan2(inp.dy, inp.dx);
        if (this.phaseT < 0.4) return;
        this.humanKickInput(p, inp, true);
        if (this.phaseT > 12 && this.phase === "setpiece") this.cpuSetpieceKick(p);
      } else if (this.phaseT > (sp.type === "kickoff" ? 0.9 : 1.4)) {
        this.cpuSetpieceKick(p);
      }
      return;
    }
    if (sp.wall && sp.wall.indexOf(p) >= 0) { p.vx = p.vy = 0; return; }
    if (p.isGK && sp.type === "penalty" && p.team !== sp.team) {
      var gy = ownGoalY(p.team);
      p.x = W / 2; p.y = gy - p.team.dir * 0.3; p.vx = p.vy = 0;
      return;
    }
    if (sp.type === "kickoff" || sp.type === "penalty" || sp.type === "corner") { p.vx *= 0.8; p.vy *= 0.8; return; }
    var t = this.setpieceTarget(p);
    // opponents keep 9 m away from free kicks
    if (p.team !== sp.team && (sp.type === "freekick" || sp.type === "goalkick")) {
      var d = dist(t.x, t.y, b.x, b.y);
      if (d < 9.5) { var k = 9.5 / Math.max(d, 0.1); t = { x: b.x + (t.x - b.x) * k, y: b.y + (t.y - b.y) * k }; }
    }
    this.moveTo(p, t.x, t.y, 0.8, dt, true);
  };

  P.beginPlayAfterSetpiece = function () {
    if (this.phase === "setpiece") {
      this.phase = "play"; this.phaseT = 0;
      if (this.set) this.set.wall = null;
    }
  };

  P.cpuSetpieceKick = function (p) {
    var sp = this.set, team = p.team, gy = goalY(team);
    this.beginPlayAfterSetpiece();
    if (sp.type === "penalty") {
      var side = rnd() < 0.5 ? -1 : 1;
      var aim = rnd() < 0.12 ? 0.05 : side * (0.6 + rnd() * 0.35);
      this.penaltyShot(p, 0.6 + rnd() * 0.3, aim);
      return;
    }
    if (sp.type === "corner") {
      var tg = this.bestBoxTarget(p);
      this.passTo(p, tg.x, tg.y, true, tg.q);
      return;
    }
    if (sp.type === "freekick" && sp.direct && dist(p.x, p.y, W / 2, gy) < 30 && rnd() < 0.7) {
      this.freeKickShot(p, null);
      return;
    }
    if (sp.type === "kickoff") {
      var mate = team.players.filter(function (q) { return q !== p && !q.isGK; })
        .sort(function (a, c) { return dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y); })[0];
      this.passTo(p, mate.x, mate.y, false, mate);
      return;
    }
    if (sp.type === "goalkick") {
      var best = this.bestPass(p, 0.3);
      if (best && best.score > 5 && rnd() < 0.4) this.passTo(p, best.x, best.y, best.lofted, best.q);
      else {
        var tgt = toWorld(team, 0.3 + rnd() * 0.4, 0.55 + rnd() * 0.1);
        this.passTo(p, tgt.x, tgt.y, true, null);
      }
      return;
    }
    var bp = this.bestPass(p, this.level.noise);
    if (sp.type === "throwin") {
      var mates = team.players.filter(function (q) { return q !== p && !q.isGK && dist(q.x, q.y, p.x, p.y) < 20; });
      var m = mates.sort(function (a, c) { return dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y); })[Math.floor(rnd() * Math.min(2, mates.length))];
      if (m) this.passTo(p, m.x + m.vx * 0.5, m.y + m.vy * 0.5, false, m, true);
      else this.passTo(p, p.x + (W / 2 - p.x) * 0.3, p.y + team.dir * 8, false, null, true);
      return;
    }
    if (bp) this.passTo(p, bp.x, bp.y, bp.lofted, bp.q);
    else this.passTo(p, W / 2, p.y + team.dir * 25, true, null);
  };

  P.penaltyShot = function (p, power, aim) {
    var team = p.team, gy = goalY(team);
    var worldSide = team.dir < 0 ? aim : -aim;
    var tx = W / 2 + clamp(worldSide, -1, 1) * 3.1;
    var dx = tx - p.x, dy = gy - p.y;
    var err = 0.012 + (1 - p.a.sht / 100) * 0.07 + power * power * 0.035;
    var ang = Math.atan2(dy, dx) + SU.gauss() * err;
    var speed = 17 + power * 11 + p.a.sht * 0.04;
    var t = Math.abs(dy) / speed;
    var h = 0.3 + power * 1.1 + (power > 0.85 ? (power - 0.85) * 12 * rnd() : 0);
    var vz = (h + 0.5 * G * t * t) / t;
    p.face = Math.atan2(dy, dx);
    this.kick(p, Math.cos(ang) * speed, Math.sin(ang) * speed, vz, "shot");
    if (this.phase === "play") this.stats.shots[team.index]++;
    // keeper guesses a side at the moment of the kick
    var keeper = team.opp.players[0];
    var keeperHuman = team.opp.human === keeper && this.input;
    var guess;
    if (keeperHuman) guess = this.input.dx < -0.3 ? -1 : this.input.dx > 0.3 ? 1 : 0;
    else {
      var r = rnd();
      guess = r < 0.42 ? -1 : r < 0.84 ? 1 : 0;
    }
    var dsp = 4 + keeper.a.gk * 0.05;
    if (guess !== 0) {
      keeper.dive = 0.5; keeper.dvx = guess * dsp; keeper.dvy = 0;
    }
    keeper.gkSeen = this.ball.kickTime;
    keeper.gkDone = true;
  };

  P.freeKickShot = function (p, aim) {
    this.shoot(p, 0.7 + rnd() * 0.15, aim == null ? (rnd() < 0.5 ? -0.8 : 0.8) : aim);
    // lift over the wall
    var b = this.ball;
    b.vz = Math.max(b.vz, 4.2);
  };

  // ---------- human input ----------
  P.humanBehaviour = function (p, dt) {
    var inp = this.input, b = this.ball, team = p.team;
    var sprint = inp.held.sprint;
    var max = this.maxSpeed(p) * (sprint ? 1 : 0.8);
    if (b.owner === p) max *= 0.92 + p.a.dri * 0.0008;
    if (inp.moving) this.steer(p, inp.dx * max, inp.dy * max, dt);
    else if (inp.held.pass && !(b.owner && b.owner.team === team) && b.owner) {
      // pressure: chase the carrier automatically
      var o = b.owner;
      this.moveTo(p, o.x, o.y, 0.95, dt, false);
    } else this.steer(p, 0, 0, dt);

    if (b.owner === p) this.humanKickInput(p, inp, false);
    else this.humanDefendInput(p, inp);
  };

  P.humanKickInput = function (p, inp, setpiece) {
    var sp = setpiece ? this.set : null;
    var aimX = this.aimFromInput(p, inp);
    if (inp.held.shoot) {
      p.charge = Math.min(1, p.charge + 1 / 60 / 0.75);
    }
    if (inp.released.shoot && p.charge > 0) {
      var power = clamp(p.charge, 0.15, 1);
      p.charge = 0;
      if (sp && sp.type === "throwin") return;
      if (sp) this.beginPlayAfterSetpiece();
      if (sp && sp.type === "penalty") { this.penaltyShot(p, power, aimX == null ? 0 : aimX); return; }
      if (sp && sp.type === "freekick") { this.shoot(p, power, aimX); this.ball.vz = Math.max(this.ball.vz, 4); return; }
      if (sp && (sp.type === "corner" || sp.type === "goalkick" || sp.type === "kickoff")) {
        this.passInDirection(p, inp.dx || Math.cos(p.face), inp.dy || Math.sin(p.face), true);
        return;
      }
      this.shoot(p, power, aimX);
      return;
    }
    if (inp.pressed.pass) {
      if (sp) { if (sp.type === "penalty") return; this.beginPlayAfterSetpiece(); }
      this.passInDirection(p, inp.dx, inp.dy, false);
      return;
    }
    if (inp.pressed.long) {
      if (sp) { if (sp.type === "penalty") return; this.beginPlayAfterSetpiece(); }
      this.passInDirection(p, inp.dx, inp.dy, true);
    }
  };

  P.aimFromInput = function (p, inp) {
    if (!inp.moving) return null;
    // horizontal component relative to the attacking direction: left of the shooter = -1
    var dir = p.team.dir; // -1: attacking up. Left of shooter = -x
    var h = dir < 0 ? inp.dx : -inp.dx;
    return Math.abs(h) < 0.2 ? 0.01 : clamp(h * 1.2, -1, 1);
  };

  P.humanDefendInput = function (p, inp) {
    var b = this.ball, team = p.team;
    if (inp.pressed.shoot || inp.pressed.pass || inp.pressed.long) {
      // buffer for one-touch actions when the ball arrives
      team.buffer = { type: inp.pressed.shoot ? "shoot" : inp.pressed.pass ? "pass" : "long", t: this.time,
        dx: inp.dx, dy: inp.dy, power: 0.7, aim: this.aimFromInput(p, inp) };
    }
    if (b.owner && b.owner.team !== team) {
      if (inp.held.pass) {
        var d = dist(p.x, p.y, b.owner.x, b.owner.y);
        if (d < 1.3) this.tryTackle(p);
      }
      if (inp.pressed.shoot) { team.buffer = null; this.startSlide(p); }
    } else if (!b.owner && inp.pressed.shoot && dist(p.x, p.y, b.x, b.y) > 2.5) {
      team.buffer = null;
      this.startSlide(p);
    }
  };

  // ---------- penalty shootout ----------
  P.startShootout = function () {
    this.phase = "shootout";
    this.phaseT = 0;
    this.say("Tanda de penaltis", 2.5);
    var first = rnd() < 0.5 ? 0 : 1;
    var self = this;
    function order(team) {
      return team.players.slice(1).sort(function (a, c) { return c.a.sht - a.a.sht; }).concat([team.players[0]]);
    }
    this.shootout = { kicks: [[], []], turn: first, first: first, order: [order(this.teams[0]), order(this.teams[1])],
      idx: [0, 0], state: "wait", t: 0, done: false };
    this.players.forEach(function (p) { p.vx = p.vy = 0; p.slide = p.down = p.dive = 0; });
    void self;
    this.fade = 1;
  };

  P.setupKick = function () {
    var so = this.shootout, b = this.ball;
    var shooterTeam = this.teams[so.turn], keeperTeam = shooterTeam.opp;
    shooterTeam.dir = -1; keeperTeam.dir = 1; // everyone shoots at the top goal
    var shooter = so.order[so.turn][so.idx[so.turn] % so.order[so.turn].length];
    so.shooter = shooter;
    b.x = W / 2; b.y = PEN_SPOT; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = null; b.inNet = false; b.kind = null;
    b.lastTouch = null;
    // line everybody up in the centre circle
    var self = this;
    [0, 1].forEach(function (ti) {
      self.teams[ti].players.forEach(function (p, i) {
        p.x = W / 2 - 12 + i * 2.2; p.y = L / 2 - 4 + ti * 2.5; p.vx = p.vy = 0; p.face = -Math.PI / 2;
        p.dive = 0; p.down = 0; p.slide = 0;
      });
    });
    var keeper = keeperTeam.players[0];
    keeper.x = W / 2; keeper.y = 0.4; keeper.face = Math.PI / 2;
    shooter.x = W / 2; shooter.y = PEN_SPOT + 1.6; shooter.face = -Math.PI / 2;
    this.set = { type: "penalty", team: shooterTeam, taker: shooter };
    if (shooterTeam.isUser) this.setHuman(shooterTeam, shooter);
    if (keeperTeam.isUser) keeperTeam.human = keeper;
    so.state = "aim"; so.t = 0; so.kicked = false;
    this.fade = 1;
  };

  P.stepShootout = function (dt) {
    var so = this.shootout, b = this.ball, self = this;
    so.t += dt;
    if (so.state === "wait") {
      if (so.t > 2) this.setupKick();
      return;
    }
    var shooter = so.shooter, shooterTeam = shooter.team;
    var keeper = shooterTeam.opp.players[0];
    if (so.state === "aim") {
      shooter.vx = shooter.vy = 0;
      var human = shooterTeam.isUser && this.input;
      if (human) {
        var inp = this.input;
        if (inp.held.shoot) shooter.charge = Math.min(1, shooter.charge + dt / 0.75);
        if ((inp.released.shoot && shooter.charge > 0) || so.t > 15) {
          var aim = this.aimFromInput(shooter, inp);
          this.penaltyShot(shooter, clamp(shooter.charge || 0.6, 0.2, 1), aim == null ? 0 : aim);
          so.kicked = true;
        }
      } else if (so.t > 1.6) {
        var side = rnd() < 0.5 ? -1 : 1;
        this.penaltyShot(shooter, 0.55 + rnd() * 0.35, rnd() < 0.12 ? 0.02 : side * (0.55 + rnd() * 0.4));
        so.kicked = true;
      }
      if (so.kicked) { so.state = "flight"; so.t = 0; so.scored = false; }
      return;
    }
    if (so.state === "flight") {
      // physics for the ball and the keeper only
      [keeper].forEach(function (p) {
        if (p.dive > 0) { p.dive -= dt; p.x += p.dvx * dt; if (p.dive <= 0) p.down = 1.5; }
      });
      this.updateBall(dt);
      if (!b.inNet && !so.saved) {
        var reach = keeper.dive > 0 || keeper.down > 0 ? 1.0 + keeper.a.gk * 0.003 : 0.8;
        if (dist(keeper.x, keeper.y, b.x, b.y) < reach && b.z < 2.3 && b.y < 2) {
          if (rnd() < clamp(0.55 + (keeper.a.gk - 70) * 0.012, 0.3, 0.9)) {
            so.saved = true;
            b.vx = (b.x < keeper.x ? -1 : 1) * (3 + rnd() * 4); b.vy = 4 + rnd() * 3; b.vz = 1;
            this.sound("save", 1);
            this.say("¡Parada!", 1.2);
          }
        }
      }
      if (so.t > 2.2 || b.inNet) {
        if (so.t > 2.2) this.recordKick(so.scored);
      }
      return;
    }
    if (so.state === "result") {
      if (so.t > 1.4) {
        if (this.shootoutOver()) {
          so.done = true;
          this.phase = "end";
          this.finished = true;
          var a = this.shootoutScore();
          var winner = a[0] > a[1] ? this.teams[0] : this.teams[1];
          this.say("¡" + winner.data.name + " gana en los penaltis!", 6);
          this.sound("whistle", 3);
          return;
        }
        so.state = "wait"; so.t = 1.2;
      }
    }
    void self;
  };

  P.shootoutGoal = function () {
    var so = this.shootout;
    if (!so || so.state !== "flight" || so.scored) return;
    so.scored = true;
    this.say("¡Gol!", 1.2);
    this.sound("goal", 0.6);
  };

  P.recordKick = function (scored) {
    var so = this.shootout;
    so.kicks[so.turn].push(!!scored);
    if (!scored && !so.saved) this.say("¡Fuera!", 1.2);
    so.idx[so.turn]++;
    so.turn = 1 - so.turn;
    so.state = "result"; so.t = 0; so.saved = false;
  };

  P.shootoutScore = function () {
    var so = this.shootout;
    var c = function (arr) { return arr.filter(Boolean).length; };
    return [c(so.kicks[0]), c(so.kicks[1])];
  };

  P.shootoutOver = function () {
    var so = this.shootout, k0 = so.kicks[0], k1 = so.kicks[1];
    var s = this.shootoutScore();
    var n0 = k0.length, n1 = k1.length;
    if (n0 <= 5 && n1 <= 5) {
      var left0 = 5 - n0, left1 = 5 - n1;
      if (s[0] > s[1] + left1) return true;
      if (s[1] > s[0] + left0) return true;
      if (n0 === 5 && n1 === 5) return s[0] !== s[1];
      return false;
    }
    return n0 === n1 && s[0] !== s[1];
  };

  // ---------- result ----------
  P.result = function () {
    var r = { hg: this.teams[0].score, ag: this.teams[1].score, et: this.period > 2, ph: null, pa: null,
      scorers: this.events.map(function (e) { return { team: e.team, name: e.name, num: e.num, min: e.min, og: e.og }; }) };
    if (this.shootout && this.shootout.done) {
      var s = this.shootoutScore();
      r.ph = s[0]; r.pa = s[1];
    }
    return r;
  };

  SU.Match = Match;
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
