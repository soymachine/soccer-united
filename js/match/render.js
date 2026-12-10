/* Soccer United - match renderer (canvas 2D, pixel-art style) */
(function (SU) {
  "use strict";

  var PPM = 8; // texture pixels per metre
  var MARGIN = 7;
  var Z_PROJ = 0.8; // screen offset per metre of height
  var PIX = 0.16; // sprite pixel size in metres

  // ---------- sprites ----------
  var SPR = {
    down: [
      ["..hhhh..", ".hhsshh.", "..ssss..", ".rttttr.", "sttttttS", "s.tttt.s", "..tttt..", "..pppp.."],
      [["..p..p..", "..s..s..", "..k..k..", "..b..b.."],
       ["..p..p..", "..s..k..", "..k..b..", "..b....."],
       ["..p..p..", "..k..s..", "..b..k..", ".....b.."]]
    ],
    up: [
      ["..hhhh..", ".hhhhhh.", "..hhhh..", ".rttttr.", "sttttttS", "s.tttt.s", "..tttt..", "..pppp.."],
      [["..p..p..", "..s..s..", "..k..k..", "..b..b.."],
       ["..p..p..", "..k..s..", "..b..k..", ".....b.."],
       ["..p..p..", "..s..k..", "..k..b..", "..b....."]]
    ],
    side: [
      ["..hhh...", "..hhss..", "..hss...", "..rtt...", "..ttts..", "..tts...", "..ttt...", "..ppp..."],
      [["..p.p...", "..s.s...", "..k.k...", "..b.b..."],
       ["..pp....", ".s...s..", ".k...k..", "b.....b."],
       ["..pp....", "..ss....", "..kk....", "..bb...."]]
    ]
  };

  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  var SKINS = ["#f3cfb1", "#e8b68f", "#d49a6f", "#b07850", "#8a5636", "#5e3a24"];
  var REGION_SKIN = { EUR: [0, 0, 0, 1, 1, 2, 4], SAM: [1, 1, 2, 2, 3, 4], NCA: [1, 2, 2, 3, 3, 4, 5],
    AFR: [4, 5, 5, 5, 4, 3], ASI: [1, 1, 2, 2, 2] };
  var HAIRS = ["#1b120b", "#2c1a0e", "#4a2c16", "#6b4423", "#a0763d", "#d2b06a", "#111111"];

  function look(p) {
    if (p._look) return p._look;
    var h = hash(p.name + p.num);
    var region = p.team.data.region;
    var opts = REGION_SKIN[region] || [0, 1, 2, 3];
    var skin = SKINS[opts[h % opts.length]];
    var hair = HAIRS[(h >>> 4) % HAIRS.length];
    if (region === "AFR") hair = "#111111";
    if (region === "ASI") hair = (h >>> 9) % 5 === 0 ? "#6b4423" : "#111111";
    if (((h >>> 12) % 9) === 0) hair = skin; // shaved head
    p._look = { skin: skin, hair: hair };
    return p._look;
  }

  var GK_COLORS = ["#2b2b2b", "#e9c81b", "#6a2c91", "#1f8f3a", "#ef6c00", "#00a3c4"];
  function gkKit(kit, otherKit) {
    var best = GK_COLORS[0], bd = -1;
    GK_COLORS.forEach(function (c) {
      var d = Math.min(SU.colorDist(c, kit.shirt), SU.colorDist(c, otherKit.shirt));
      if (d > bd) { bd = d; best = c; }
    });
    return { shirt: best, shorts: "#1d1d1d", socks: best, trim: "#ffffff" };
  }

  // ---------- pitch texture ----------
  function buildPitch() {
    var P = SU.PITCH;
    var w = Math.round((P.W + MARGIN * 2) * PPM), h = Math.round((P.L + MARGIN * 2) * PPM);
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var g = c.getContext("2d");
    var light = [110, 160, 52], dark = [96, 146, 44];
    var img = g.createImageData(w, h), d = img.data;
    var rng = SU.makeRng(12345);
    var stripe = 6.5 * PPM;
    for (var y = 0; y < h; y++) {
      var band = Math.floor((y - MARGIN * PPM) / stripe);
      var base = band % 2 === 0 ? light : dark;
      for (var x = 0; x < w; x++) {
        var n = rng();
        var k = n < 0.18 ? -14 : n < 0.3 ? 9 : n < 0.34 ? -24 : 0;
        // diagonal mottling like a mown pitch
        if (((x + y * 2) >> 1) % 7 === 0) k -= 5;
        var i = (y * w + x) * 4;
        d[i] = base[0] + k; d[i + 1] = base[1] + k; d[i + 2] = base[2] + Math.round(k * 0.6); d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    g.strokeStyle = "rgba(255,255,255,0.92)";
    g.fillStyle = "rgba(255,255,255,0.92)";
    g.lineWidth = 1.2;
    function X(m) { return Math.round((m + MARGIN) * PPM) + 0.5; }
    function Y(m) { return Math.round((m + MARGIN) * PPM) + 0.5; }
    function rect(x0, y0, x1, y1) { g.strokeRect(X(x0), Y(y0), X(x1) - X(x0), Y(y1) - Y(y0)); }
    function line(x0, y0, x1, y1) { g.beginPath(); g.moveTo(X(x0), Y(y0)); g.lineTo(X(x1), Y(y1)); g.stroke(); }
    function arc(cx, cy, r, a0, a1) { g.beginPath(); g.arc(X(cx), Y(cy), r * PPM, a0, a1); g.stroke(); }
    function spot(cx, cy) { g.beginPath(); g.arc(X(cx), Y(cy), 1.6, 0, Math.PI * 2); g.fill(); }

    rect(0, 0, P.W, P.L);
    line(0, P.L / 2, P.W, P.L / 2);
    arc(P.W / 2, P.L / 2, 9.15, 0, Math.PI * 2);
    spot(P.W / 2, P.L / 2);
    [0, P.L].forEach(function (gy, i) {
      var s = i === 0 ? 1 : -1;
      rect(P.W / 2 - P.BOX_HALF, Math.min(gy, gy + s * P.BOX_D), P.W / 2 + P.BOX_HALF, Math.max(gy, gy + s * P.BOX_D));
      rect(P.W / 2 - P.SIX_HALF, Math.min(gy, gy + s * P.SIX_D), P.W / 2 + P.SIX_HALF, Math.max(gy, gy + s * P.SIX_D));
      spot(P.W / 2, gy + s * P.PEN_SPOT);
      // penalty arc (outside the box only)
      var a = Math.acos((P.BOX_D - P.PEN_SPOT) / 9.15);
      if (i === 0) arc(P.W / 2, gy + P.PEN_SPOT, 9.15, Math.PI / 2 - a, Math.PI / 2 + a);
      else arc(P.W / 2, gy - P.PEN_SPOT, 9.15, -Math.PI / 2 - a, -Math.PI / 2 + a);
    });
    arc(0, 0, 1, 0, Math.PI / 2); arc(P.W, 0, 1, Math.PI / 2, Math.PI);
    arc(0, P.L, 1, -Math.PI / 2, 0); arc(P.W, P.L, 1, Math.PI, Math.PI * 1.5);

    // advertising boards
    var adY = [-6, P.L + 4.6];
    var ads = ["#c62828", "#1565c0", "#f9a825", "#2e7d32", "#6a1b9a", "#ef6c00"];
    adY.forEach(function (ay) {
      for (var j = 0; j < 12; j++) {
        g.fillStyle = ads[j % ads.length];
        g.fillRect(X(-5 + j * 6.5), Y(ay), 6.2 * PPM, 1 * PPM);
        g.fillStyle = "rgba(255,255,255,0.85)";
        g.fillRect(X(-5 + j * 6.5) + 6, Y(ay) + 3, 6.2 * PPM - 12, 2);
      }
    });
    return c;
  }

  // ---------- renderer ----------
  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.pitch = buildPitch();
    this.cam = { x: SU.PITCH.W / 2, y: SU.PITCH.L / 2 };
    this.scale = 10;
    this.flash = 0;
  }
  var R = Renderer.prototype;

  R.resize = function () {
    var c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
    this.dpr = dpr;
    // keep ~40 m of depth visible and at most ~50 m of width
    this.scale = Math.max(c.height / 40, c.width / 78);
    if (c.width / this.scale < 36) this.scale = c.width / 36;
  };

  R.updateCamera = function (m, dt, snap) {
    var b = m.ball, P = SU.PITCH;
    var tx = b.x + b.vx * 0.35, ty = b.y + b.vy * 0.35 - b.z * Z_PROJ;
    if (m.phase === "shootout") { tx = P.W / 2; ty = 8; }
    var k = snap ? 1 : 1 - Math.exp(-dt * 4);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    var vw = this.canvas.width / this.scale, vh = this.canvas.height / this.scale;
    var minX = -MARGIN + vw / 2, maxX = P.W + MARGIN - vw / 2;
    this.cam.x = minX > maxX ? P.W / 2 : SU.clamp(this.cam.x, minX, maxX);
    var minY = -MARGIN + vh / 2, maxY = P.L + MARGIN - vh / 2;
    this.cam.y = minY > maxY ? P.L / 2 : SU.clamp(this.cam.y, minY, maxY);
  };

  R.sx = function (x) { return Math.round((x - this.cam.x) * this.scale + this.canvas.width / 2); };
  R.sy = function (y) { return Math.round((y - this.cam.y) * this.scale + this.canvas.height / 2); };

  R.draw = function (m, dt) {
    this.resize();
    this.updateCamera(m, dt, m.fade > 0.9);
    var ctx = this.ctx, c = this.canvas, S = this.scale;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#2f4f1c";
    ctx.fillRect(0, 0, c.width, c.height);
    // pitch
    var px = this.sx(-MARGIN), py = this.sy(-MARGIN);
    ctx.drawImage(this.pitch, px, py, this.pitch.width / PPM * S, this.pitch.height / PPM * S);

    this.drawGoal(m, 0, true);
    // sort players by y for depth
    var list = m.players.slice().sort(function (a, b) { return a.y - b.y; });
    var self = this;
    // shadows
    list.forEach(function (p) { self.drawShadow(p.x, p.y, 0.45); });
    var ballDrawn = false, b = m.ball;
    list.forEach(function (p) {
      if (!ballDrawn && b.y < p.y) { self.drawBall(m); ballDrawn = true; }
      self.drawPlayer(m, p);
    });
    if (!ballDrawn) this.drawBall(m);
    this.drawGoal(m, SU.PITCH.L, false);
    this.drawMarkers(m);
    if (m.fade > 0) {
      ctx.fillStyle = "rgba(0,0,0," + (m.fade * 0.8).toFixed(3) + ")";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    this.drawHUD(m);
  };

  R.drawShadow = function (x, y, r) {
    var ctx = this.ctx, S = this.scale;
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(this.sx(x + 0.25), this.sy(y + 0.1), r * S, r * S * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  R.drawGoal = function (m, gy, top) {
    var ctx = this.ctx, P = SU.PITCH, S = this.scale;
    var H = P.GOAL_H * Z_PROJ, depth = 2;
    var x0 = this.sx(P.GX0), x1 = this.sx(P.GX1);
    var lw = Math.max(2, Math.round(S * 0.14));
    var yA = top ? this.sy(-depth - H) : this.sy(P.L - H);
    var yB = top ? this.sy(0) : this.sy(P.L + depth);
    ctx.fillStyle = "rgba(235,235,235,0.35)";
    ctx.fillRect(x0, yA, x1 - x0, yB - yA);
    ctx.fillStyle = "rgba(60,60,60,0.45)";
    var step = 0.3, i;
    for (i = P.GX0; i <= P.GX1; i += step) ctx.fillRect(this.sx(i), yA, 1, yB - yA);
    var yy0 = top ? -depth - H : P.L - H, yy1 = top ? 0 : P.L + depth;
    for (i = yy0; i <= yy1; i += step) ctx.fillRect(x0, this.sy(i), x1 - x0, 1);
    ctx.fillStyle = "#ffffff";
    var yLine = this.sy(gy), yBar = this.sy(gy - H);
    ctx.fillRect(x0 - lw / 2, yBar, lw, yLine - yBar);
    ctx.fillRect(x1 - lw / 2, yBar, lw, yLine - yBar);
    ctx.fillRect(x0 - lw / 2, yBar - lw / 2, x1 - x0 + lw, lw);
    if (top) {
      // back frame of the net
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      var yBack = this.sy(-depth - H);
      ctx.fillRect(x0, yBack, x1 - x0, Math.max(1, lw / 2));
    }
    void m;
  };

  R.drawBall = function (m) {
    var b = m.ball, ctx = this.ctx, S = this.scale;
    this.drawShadow(b.x - 0.15, b.y, 0.22 + b.z * 0.02);
    var x = this.sx(b.x), y = this.sy(b.y - b.z * Z_PROJ);
    var r = Math.max(2, 0.19 * S * (1 + b.z * 0.04));
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(x, y - r * 0.6, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#222";
    var spin = (b.x + b.y) * 2;
    var pr = Math.max(1, r * 0.45);
    ctx.fillRect(Math.round(x + Math.cos(spin) * r * 0.4 - pr / 2), Math.round(y - r * 0.6 + Math.sin(spin) * r * 0.4 - pr / 2), pr, pr);
  };

  R.kitFor = function (m, p) {
    var team = p.team;
    if (!p.isGK) return team.kit;
    if (!team._gkKit) team._gkKit = gkKit(team.kit, team.opp.kit);
    return team._gkKit;
  };

  R.drawPlayer = function (m, p) {
    var ctx = this.ctx, S = this.scale;
    var kit = this.kitFor(m, p), lk = look(p);
    var colors = { h: lk.hair, s: lk.skin, S: lk.skin, t: kit.shirt, r: kit.trim || kit.shirt, p: kit.shorts, k: kit.socks, b: "#1a1a1a" };
    var a = p.face;
    var dir, flip = false;
    var cx = Math.cos(a), cy = Math.sin(a);
    if (Math.abs(cx) > Math.abs(cy) * 1.2) { dir = "side"; flip = cx < 0; }
    else dir = cy > 0 ? "down" : "up";
    var spr = SPR[dir];
    var speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    var frame = speed > 0.6 ? 1 + (Math.floor(p.anim * 1.6) % 2) : 0;
    var rows = spr[0].concat(spr[1][frame]);
    var ps = PIX * S; // sprite pixel in screen px
    var ox = this.sx(p.x), oy = this.sy(p.y);
    ctx.save();
    ctx.translate(ox, oy);
    var lying = p.down > 0 || p.slide > 0 || p.dive > 0;
    if (lying) {
      var ang = p.slide > 0 || p.dive > 0 ? Math.atan2(p.sdy || p.dvy || 0, p.sdx || p.dvx || 1) : 0;
      var side = (p.dive > 0 ? p.dvx : p.slide > 0 ? p.sdx : (hash(p.name) & 1 ? 1 : -1)) >= 0 ? 1 : -1;
      ctx.rotate(side * Math.PI / 2 * 0.95);
      void ang;
    }
    if (flip) ctx.scale(-1, 1);
    var w = 8, h = rows.length;
    var x0 = -w / 2 * ps, y0 = -h * ps;
    for (var r = 0; r < h; r++) {
      var row = rows[r];
      for (var col = 0; col < w; col++) {
        var ch = row.charAt(col);
        if (ch === ".") continue;
        ctx.fillStyle = colors[ch];
        ctx.fillRect(Math.floor(x0 + col * ps), Math.floor(y0 + r * ps), Math.ceil(ps), Math.ceil(ps));
      }
    }
    ctx.restore();
  };

  R.drawMarkers = function (m) {
    var ctx = this.ctx, S = this.scale;
    var self = this;
    m.teams.forEach(function (team) {
      var p = team.human;
      if (!team.isUser || !p) return;
      var x = self.sx(p.x), y = self.sy(p.y) - Math.round(13 * PIX * S);
      var s = Math.max(4, S * 0.35);
      ctx.fillStyle = "#ffe14d";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - s, y - s * 1.2); ctx.lineTo(x + s, y - s * 1.2); ctx.lineTo(x, y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // charge bar
      if (p.charge > 0) {
        var bw = S * 1.6, bh = Math.max(3, S * 0.18);
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillRect(x - bw / 2, y - s * 1.2 - bh - 4, bw, bh);
        ctx.fillStyle = p.charge > 0.85 ? "#ff5252" : "#ffe14d";
        ctx.fillRect(x - bw / 2, y - s * 1.2 - bh - 4, bw * p.charge, bh);
      }
    });
  };

  // ---------- HUD ----------
  R.drawHUD = function (m) {
    var ctx = this.ctx, c = this.canvas, d = this.dpr;
    var u = Math.max(1, Math.min(c.width / 900, c.height / 560)) * d * 0.95;
    ctx.save();
    ctx.textBaseline = "middle";
    var t0 = m.teams[0], t1 = m.teams[1];
    // scoreboard
    var bx = 14 * u, by = 12 * u, bh = 30 * u;
    ctx.font = "bold " + Math.round(15 * u) + "px 'Press Start 2P', monospace";
    var txt0 = t0.data.id, txt1 = t1.data.id;
    var sc = t0.score + " - " + t1.score;
    var wTeam = ctx.measureText("WWW").width, wScore = ctx.measureText(sc).width;
    var bw = 12 * u * 2 + wTeam * 2 + wScore + 8 * u * 4 + 12 * u * 2;
    ctx.fillStyle = "rgba(8,16,32,0.82)";
    roundRect(ctx, bx, by, bw, bh, 5 * u); ctx.fill();
    var x = bx + 8 * u;
    ctx.fillStyle = t0.kit.shirt; ctx.fillRect(x, by + 8 * u, 10 * u, bh - 16 * u);
    x += 16 * u;
    ctx.fillStyle = "#fff"; ctx.fillText(txt0, x, by + bh / 2 + u); x += wTeam + 8 * u;
    ctx.fillStyle = "#ffe14d"; ctx.fillText(sc, x, by + bh / 2 + u); x += wScore + 8 * u;
    ctx.fillStyle = "#fff"; ctx.fillText(txt1, x, by + bh / 2 + u); x += wTeam + 6 * u;
    ctx.fillStyle = t1.kit.shirt; ctx.fillRect(x, by + 8 * u, 10 * u, bh - 16 * u);
    // clock
    var clockTxt = m.phase === "shootout" ? "PEN" : SU.formatClock(Math.min(m.clock, [0, 2700, 5400, 6300, 7200][m.period] + 59 * 60));
    var per = m.phase === "shootout" ? "" : m.period <= 2 ? (m.period === 1 ? "1T" : "2T") : "PR";
    ctx.font = Math.round(12 * u) + "px 'Press Start 2P', monospace";
    var cw = ctx.measureText(clockTxt + " " + per).width + 16 * u;
    ctx.fillStyle = "rgba(8,16,32,0.82)";
    roundRect(ctx, bx + bw + 6 * u, by, cw, bh, 5 * u); ctx.fill();
    ctx.fillStyle = "#9fe6a0";
    ctx.fillText(clockTxt + " " + per, bx + bw + 14 * u, by + bh / 2 + u);
    if (m.clock > [0, 2700, 5400, 6300, 7200][m.period] && m.phase !== "shootout") {
      var add = "+" + Math.round(m.stoppage / 60);
      ctx.fillStyle = "#ff8a65";
      ctx.fillText(add, bx + bw + 14 * u + cw, by + bh / 2 + u);
    }

    // controlled player
    var ut = m.userTeam();
    if (ut && ut.human && m.phase !== "shootout") {
      var p = ut.human;
      ctx.font = Math.round(11 * u) + "px 'Press Start 2P', monospace";
      var label = p.num + " " + p.name;
      var lw = Math.max(ctx.measureText(label).width + 20 * u, 150 * u);
      var ly = c.height - 46 * u;
      ctx.fillStyle = "rgba(8,16,32,0.82)";
      roundRect(ctx, 14 * u, ly, lw, 34 * u, 5 * u); ctx.fill();
      ctx.fillStyle = "#ffe14d";
      ctx.fillText(label, 24 * u, ly + 12 * u);
      ctx.fillStyle = "#333";
      ctx.fillRect(24 * u, ly + 23 * u, lw - 20 * u, 5 * u);
      ctx.fillStyle = p.stamina > 0.6 ? "#4caf50" : p.stamina > 0.45 ? "#ffc107" : "#f44336";
      ctx.fillRect(24 * u, ly + 23 * u, (lw - 20 * u) * p.stamina, 5 * u);
    }

    this.drawRadar(m, u);

    // messages
    if (m.message) {
      var big = /GO+L/.test(m.message.text);
      ctx.font = "bold " + Math.round((big ? 34 : 18) * u) + "px 'Press Start 2P', monospace";
      ctx.textAlign = "center";
      var my = c.height * (big ? 0.38 : 0.24);
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillText(m.message.text, c.width / 2 + 3 * u, my + 3 * u);
      ctx.fillStyle = big ? "#ffe14d" : "#ffffff";
      ctx.fillText(m.message.text, c.width / 2, my);
      if (big && m.lastGoal && m.phase === "goal") {
        ctx.font = Math.round(13 * u) + "px 'Press Start 2P', monospace";
        var who = (m.lastGoal.scorer ? m.lastGoal.scorer.name : "") + (m.lastGoal.og ? " (p.p.)" : "") + "  " + m.minute() + "'";
        ctx.fillStyle = "#000"; ctx.fillText(who, c.width / 2 + 2 * u, my + 40 * u + 2 * u);
        ctx.fillStyle = "#fff"; ctx.fillText(who, c.width / 2, my + 40 * u);
      }
      ctx.textAlign = "left";
    }
    if (m.phase === "shootout" && m.shootout) this.drawShootout(m, u);
    if (m.phase === "setpiece" && m.set && m.set.taker && m.set.taker.team.isUser && m.set.taker.team.human === m.set.taker) {
      ctx.font = Math.round(9 * u) + "px 'Press Start 2P', monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      var hint = m.set.type === "penalty" ? "Dirección + mantén DISPARO" : "Elige dirección y saca";
      ctx.fillText(hint, c.width / 2, c.height - 24 * u);
      ctx.textAlign = "left";
    }
    ctx.restore();
  };

  R.drawRadar = function (m, u) {
    var ctx = this.ctx, c = this.canvas, P = SU.PITCH;
    var h = Math.min(150 * u, c.height * 0.3), w = h * P.W / P.L;
    var x0 = c.width - w - 14 * u, y0 = c.height - h - 14 * u;
    ctx.fillStyle = "rgba(10,40,10,0.6)";
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
    ctx.beginPath(); ctx.moveTo(x0, y0 + h / 2); ctx.lineTo(x0 + w, y0 + h / 2); ctx.stroke();
    var k = w / P.W;
    var bw = P.BOX_HALF * 2 * k, bh = P.BOX_D * k;
    ctx.strokeRect(x0 + (w - bw) / 2, y0, bw, bh);
    ctx.strokeRect(x0 + (w - bw) / 2, y0 + h - bh, bw, bh);
    var self = this;
    m.players.forEach(function (p) {
      var kit = self.kitFor(m, p);
      ctx.fillStyle = kit.shirt;
      var r = Math.max(2, 2.4 * u);
      ctx.fillRect(x0 + p.x * k - r / 2, y0 + p.y * k - r / 2, r, r);
      if (p.team.human === p && p.team.isUser) {
        ctx.strokeStyle = "#ffe14d";
        ctx.strokeRect(x0 + p.x * k - r, y0 + p.y * k - r, r * 2, r * 2);
      }
    });
    ctx.fillStyle = "#fff";
    var br = Math.max(2, 2.6 * u);
    ctx.fillRect(x0 + m.ball.x * k - br / 2, y0 + m.ball.y * k - br / 2, br, br);
  };

  R.drawShootout = function (m, u) {
    var ctx = this.ctx, c = this.canvas, so = m.shootout;
    var bw = 320 * u, bh = 64 * u, x0 = (c.width - bw) / 2, y0 = c.height - bh - 16 * u;
    ctx.fillStyle = "rgba(8,16,32,0.85)";
    roundRect(ctx, x0, y0, bw, bh, 6 * u); ctx.fill();
    ctx.font = Math.round(11 * u) + "px 'Press Start 2P', monospace";
    var s = m.shootoutScore();
    [0, 1].forEach(function (ti) {
      var y = y0 + 20 * u + ti * 26 * u;
      ctx.fillStyle = "#fff";
      ctx.fillText(m.teams[ti].data.id, x0 + 12 * u, y);
      var kicks = so.kicks[ti];
      var n = Math.max(5, kicks.length);
      for (var i = 0; i < n; i++) {
        var cx = x0 + 80 * u + i * 20 * u;
        ctx.beginPath(); ctx.arc(cx, y, 6 * u, 0, Math.PI * 2);
        ctx.fillStyle = i < kicks.length ? (kicks[i] ? "#4caf50" : "#e53935") : "#455a64";
        ctx.fill();
      }
      ctx.fillStyle = "#ffe14d";
      ctx.fillText(String(s[ti]), x0 + bw - 28 * u, y);
    });
    if (so.state === "aim" && so.shooter) {
      var userShoots = so.shooter.team.isUser;
      var userKeeps = so.shooter.team.opp.isUser;
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.font = Math.round(10 * u) + "px 'Press Start 2P', monospace";
      var tip = userShoots ? "Tira: dirección + mantén y suelta DISPARO" : userKeeps ? "Para: mantén ← o → para lanzarte" : "";
      ctx.fillText(so.shooter.name + (tip ? " — " + tip : ""), c.width / 2, y0 - 14 * u);
      ctx.textAlign = "left";
    }
  };

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  SU.Renderer = Renderer;
  SU.playerLook = look;
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
