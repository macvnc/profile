/*
 * audio.js — tiny Web Audio synth for the triad trainer.
 * Plucked-string-ish tone via a short filtered sawtooth with a fast decay,
 * plus a metronome click. Exposes a global `Audio2` object.
 */
(function (global) {
  "use strict";

  var ctx = null;
  var master = null;

  function ensure() {
    if (!ctx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  // Play a single note (frequency in Hz) at time `t`, lasting `dur` seconds.
  function pluck(freq, t, dur, gain) {
    ensure();
    gain = gain == null ? 0.22 : gain;
    var osc = ctx.createOscillator();
    var osc2 = ctx.createOscillator();
    var filt = ctx.createBiquadFilter();
    var amp = ctx.createGain();

    osc.type = "sawtooth";
    osc2.type = "triangle";
    osc.frequency.value = freq;
    osc2.frequency.value = freq * 2.001; // subtle shimmer
    filt.type = "lowpass";
    filt.frequency.setValueAtTime(Math.min(freq * 8, 6000), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(freq * 2, 400), t + dur);
    filt.Q.value = 0.6;

    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filt);
    osc2.connect(filt);
    filt.connect(amp);
    amp.connect(master);
    osc.start(t); osc2.start(t);
    osc.stop(t + dur + 0.02); osc2.stop(t + dur + 0.02);
  }

  function click(t, accent) {
    ensure();
    var osc = ctx.createOscillator();
    var amp = ctx.createGain();
    osc.type = "square";
    osc.frequency.value = accent ? 1600 : 1000;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(accent ? 0.25 : 0.15, t + 0.001);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(amp); amp.connect(master);
    osc.start(t); osc.stop(t + 0.06);
  }

  // Play a set of MIDI notes either strummed together or as an arpeggio.
  // notes: array of MIDI numbers (low to high recommended).
  function playChord(midis, opts) {
    ensure();
    opts = opts || {};
    var arp = opts.arpeggio;
    var t0 = ctx.currentTime + 0.02;
    var stagger = arp ? (opts.stagger || 0.13) : 0.012;
    var dur = opts.dur || (arp ? 0.32 : 0.9);
    var sorted = midis.slice().sort(function (a, b) { return a - b; });
    sorted.forEach(function (m, i) {
      var freq = 440 * Math.pow(2, (m - 69) / 12);
      pluck(freq, t0 + i * stagger, arp ? dur : dur, 0.2);
    });
  }

  function metronome(t, accent) { click(t, accent); }

  global.Audio2 = {
    ensure: ensure,
    now: function () { return ensure().currentTime; },
    pluck: pluck,
    playChord: playChord,
    metronome: metronome,
    setVolume: function (v) { ensure(); master.gain.value = v; }
  };
})(typeof window !== "undefined" ? window : this);
