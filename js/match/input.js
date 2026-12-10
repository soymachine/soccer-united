/* Soccer United - input: keyboard, gamepad and touch controls */
(function (SU) {
  "use strict";

  var ACTIONS = ["pass", "shoot", "long", "sprint", "switch", "pause"];
  var KEYMAP = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right",
    KeyX: "pass", KeyK: "pass",
    KeyZ: "shoot", KeyJ: "shoot",
    KeyC: "long", KeyL: "long",
    ShiftLeft: "sprint", ShiftRight: "sprint",
    Space: "switch", KeyQ: "switch",
    Escape: "pause", KeyP: "pause"
  };

  function Input() {
    this.keys = {};
    this.taps = {};
    this.touch = { dx: 0, dy: 0, buttons: {} };
    this.prevHeld = {};
    var self = this;
    this.onKeyDown = function (e) {
      var a = KEYMAP[e.code];
      if (!a) return;
      if (!e.repeat) self.taps[a] = true;
      self.keys[a] = true;
      e.preventDefault();
    };
    this.onKeyUp = function (e) {
      var a = KEYMAP[e.code];
      if (!a) return;
      self.keys[a] = false;
      e.preventDefault();
    };
    this.onBlur = function () { self.keys = {}; };
  }
  var I = Input.prototype;

  I.attach = function () {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  };
  I.detach = function () {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.keys = {};
    this.taps = {};
  };

  I.readGamepad = function () {
    var pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (var i = 0; i < pads.length; i++) {
      var g = pads[i];
      if (!g || !g.connected) continue;
      var bt = function (n) { return !!(g.buttons[n] && g.buttons[n].pressed); };
      var ax = g.axes[0] || 0, ay = g.axes[1] || 0;
      if (Math.abs(ax) < 0.25) ax = 0;
      if (Math.abs(ay) < 0.25) ay = 0;
      if (bt(14)) ax = -1; if (bt(15)) ax = 1; if (bt(12)) ay = -1; if (bt(13)) ay = 1;
      return {
        dx: ax, dy: ay,
        held: { pass: bt(0), long: bt(1), shoot: bt(2), switch: bt(3) || bt(4), sprint: bt(5) || bt(7), pause: bt(9) }
      };
    }
    return null;
  };

  // Snapshot for one frame: direction, held, pressed (edge) and released (edge).
  I.poll = function () {
    var k = this.keys, t = this.touch;
    var dx = (k.right ? 1 : 0) - (k.left ? 1 : 0) + t.dx;
    var dy = (k.down ? 1 : 0) - (k.up ? 1 : 0) + t.dy;
    var held = {};
    var taps = this.taps;
    ACTIONS.forEach(function (a) { held[a] = !!k[a] || !!t.buttons[a] || !!taps[a]; });
    this.taps = {};
    var gp = this.readGamepad();
    if (gp) {
      dx += gp.dx; dy += gp.dy;
      ACTIONS.forEach(function (a) { held[a] = held[a] || !!gp.held[a]; });
    }
    var l = Math.sqrt(dx * dx + dy * dy);
    if (l > 1) { dx /= l; dy /= l; }
    var pressed = {}, released = {}, prev = this.prevHeld;
    ACTIONS.forEach(function (a) {
      pressed[a] = held[a] && !prev[a];
      released[a] = !held[a] && prev[a];
    });
    this.prevHeld = held;
    return { dx: dx, dy: dy, moving: l > 0.2, held: held, pressed: pressed, released: released };
  };

  // ---------- touch overlay ----------
  I.bindTouch = function (root) {
    var self = this;
    var stick = root.querySelector(".touch-stick"), knob = root.querySelector(".touch-knob");
    var stickId = null, cx = 0, cy = 0, R = 50;
    function setStick(x, y) {
      var dx = x - cx, dy = y - cy, l = Math.sqrt(dx * dx + dy * dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = "translate(" + dx + "px," + dy + "px)";
      self.touch.dx = Math.abs(dx) > 8 ? dx / R : 0;
      self.touch.dy = Math.abs(dy) > 8 ? dy / R : 0;
    }
    stick.addEventListener("touchstart", function (e) {
      var tt = e.changedTouches[0];
      stickId = tt.identifier;
      var r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      setStick(tt.clientX, tt.clientY);
      e.preventDefault();
    }, { passive: false });
    stick.addEventListener("touchmove", function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var tt = e.changedTouches[i];
        if (tt.identifier === stickId) setStick(tt.clientX, tt.clientY);
      }
      e.preventDefault();
    }, { passive: false });
    function end(e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === stickId) {
          stickId = null; self.touch.dx = 0; self.touch.dy = 0;
          knob.style.transform = "translate(0,0)";
        }
      }
    }
    stick.addEventListener("touchend", end);
    stick.addEventListener("touchcancel", end);
    root.querySelectorAll("[data-act]").forEach(function (btn) {
      var act = btn.getAttribute("data-act");
      btn.addEventListener("touchstart", function (e) { self.touch.buttons[act] = true; btn.classList.add("on"); e.preventDefault(); }, { passive: false });
      var up = function (e) { self.touch.buttons[act] = false; btn.classList.remove("on"); e.preventDefault(); };
      btn.addEventListener("touchend", up, { passive: false });
      btn.addEventListener("touchcancel", up, { passive: false });
    });
  };

  SU.Input = Input;
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
