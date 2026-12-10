/* Soccer United - tiny synthesized sound effects (Web Audio, no assets) */
(function (SU) {
  "use strict";

  var ctx = null, master = null, crowd = null, crowdGain = null, muted = false, noiseBuf = null;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function noise(dur, freq, q, gain, type) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter();
    f.type = type || "bandpass"; f.frequency.value = freq; f.Q.value = q;
    var g = ctx.createGain();
    var t = ctx.currentTime;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  function tone(freq, dur, gain, type, slideTo) {
    var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  SU.Audio = {
    unlock: function () {
      if (!ensure()) return;
      if (ctx.state === "suspended") ctx.resume();
    },
    setMuted: function (m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; },
    isMuted: function () { return muted; },
    startCrowd: function () {
      if (!ensure() || crowd) return;
      crowd = ctx.createBufferSource();
      crowd.buffer = noiseBuf; crowd.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.frequency.value = 700;
      crowdGain = ctx.createGain(); crowdGain.gain.value = 0.05;
      crowd.connect(f); f.connect(crowdGain); crowdGain.connect(master);
      crowd.start();
    },
    stopCrowd: function () {
      if (crowd) { try { crowd.stop(); } catch (e) { /* ignore */ } crowd = null; }
    },
    play: function (name, v) {
      if (!ctx || muted) return;
      v = v == null ? 1 : v;
      switch (name) {
        case "kick": noise(0.08, 900, 1.2, 0.35 * v); tone(140, 0.08, 0.25 * v, "sine", 60); break;
        case "bounce": noise(0.05, 600, 1, 0.12 * v); break;
        case "tackle": case "slide": noise(0.18, 400, 0.8, 0.2 * v, "lowpass"); break;
        case "post": tone(880, 0.35, 0.2, "triangle", 700); tone(1320, 0.25, 0.1, "triangle"); break;
        case "save": noise(0.12, 300, 0.7, 0.3); break;
        case "whistle":
          for (var i = 0; i < (v || 1); i++) {
            (function (k) {
              setTimeout(function () { if (ctx) { tone(2400, k === (v || 1) - 1 && v > 1 ? 0.7 : 0.25, 0.12, "square", 2300); } }, k * 330);
            })(i);
          }
          break;
        case "goal":
          if (crowdGain) {
            var t = ctx.currentTime;
            crowdGain.gain.cancelScheduledValues(t);
            crowdGain.gain.setValueAtTime(0.05, t);
            crowdGain.gain.linearRampToValueAtTime(0.4 * v, t + 0.3);
            crowdGain.gain.linearRampToValueAtTime(0.05, t + 4);
          }
          break;
      }
    }
  };
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
