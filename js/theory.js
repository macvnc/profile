/*
 * theory.js — music theory + guitar triad voicing engine
 *
 * Standard tuning, CAGED-style close-voiced triads on adjacent 3-string sets,
 * in root position, 1st inversion and 2nd inversion, found anywhere on the neck.
 *
 * No dependencies. Exposes a global `Theory` object.
 */
(function (global) {
  "use strict";

  var SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var FLAT  = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

  // Keys that are conventionally spelled with flats.
  var FLAT_KEYS = { "F": 1, "Bb": 1, "Eb": 1, "Ab": 1, "Db": 1, "Gb": 1, "Dm": 1, "Gm": 1, "Cm": 1, "Fm": 1, "Bbm": 1 };

  // Strings from top of a TAB-style diagram (high string) to bottom (low string).
  // `open` is the MIDI pitch of the open string. Mutated by setTuning().
  var STRINGS = [
    { label: "e", open: 64 }, // 1 high E
    { label: "B", open: 59 }, // 2
    { label: "G", open: 55 }, // 3
    { label: "D", open: 50 }, // 4
    { label: "A", open: 45 }, // 5
    { label: "E", open: 40 }  // 6 low E
  ];

  // Open-string MIDI pitches, high string first. Labels are derived from pitch.
  var TUNINGS = [
    { id: "standard",  name: "Standard  (E A D G B E)", opens: [64, 59, 55, 50, 45, 40], labels: ["e", "B", "G", "D", "A", "E"] },
    { id: "drop_d",    name: "Drop D  (D A D G B E)",   opens: [64, 59, 55, 50, 45, 38], labels: ["e", "B", "G", "D", "A", "D"] },
    { id: "half_down", name: "Half-step down  (E♭ …)",  opens: [63, 58, 54, 49, 44, 39], labels: ["e♭", "B♭", "G♭", "D♭", "A♭", "E♭"] },
    { id: "dadgad",    name: "DADGAD",                  opens: [62, 57, 55, 50, 45, 38], labels: ["d", "A", "G", "D", "A", "D"] },
    { id: "open_g",    name: "Open G  (D G D G B D)",   opens: [62, 59, 55, 50, 43, 38], labels: ["d", "B", "G", "D", "G", "D"] }
  ];

  function setTuning(id) {
    var t = TUNINGS.filter(function (x) { return x.id === id; })[0] || TUNINGS[0];
    for (var i = 0; i < 6; i++) { STRINGS[i].open = t.opens[i]; STRINGS[i].label = t.labels[i]; }
    return t;
  }

  // Adjacent 3-string sets, referenced by index into STRINGS (0 = high e).
  var STRING_SETS = [
    { id: "1-2-3", label: "Strings 1–2–3 (treble)", strings: [0, 1, 2] },
    { id: "2-3-4", label: "Strings 2–3–4",          strings: [1, 2, 3] },
    { id: "3-4-5", label: "Strings 3–4–5",          strings: [2, 3, 4] },
    { id: "4-5-6", label: "Strings 4–5–6 (bass)",   strings: [3, 4, 5] }
  ];

  var QUALITIES = {
    maj: { symbol: "",    name: "major",      intervals: [0, 4, 7] },
    min: { symbol: "m",   name: "minor",      intervals: [0, 3, 7] },
    dim: { symbol: "dim", name: "diminished", intervals: [0, 3, 6] },
    aug: { symbol: "aug", name: "augmented",  intervals: [0, 4, 8] }
  };

  var INVERSIONS = [
    { id: 0, name: "Root position",   short: "Root", bottom: 0 }, // root in bass
    { id: 1, name: "1st inversion",   short: "1st",  bottom: 1 }, // 3rd in bass
    { id: 2, name: "2nd inversion",   short: "2nd",  bottom: 2 }  // 5th in bass
  ];

  var TONE_LABELS = ["R", "3", "5"]; // chord-tone role labels

  // ---- note helpers --------------------------------------------------------

  function mod12(n) { return ((n % 12) + 12) % 12; }

  function pcName(pc, useFlats) {
    return (useFlats ? FLAT : SHARP)[mod12(pc)];
  }

  // Parse a name like "C", "F#", "Bb", "Eb" -> pitch class 0..11
  function nameToPc(name) {
    var m = /^([A-Ga-g])([#b]?)/.exec(name.trim());
    if (!m) return null;
    var base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
    if (m[2] === "#") base += 1;
    else if (m[2] === "b") base -= 1;
    return mod12(base);
  }

  // Parse a chord symbol -> { pc, quality, name }
  // Supports: C, Cm, C#, Bb, Bdim, Caug, Am7 (7th ignored -> triad), Cmaj7, Csus? (sus -> maj fallback)
  function parseChord(sym) {
    sym = String(sym).trim();
    var m = /^([A-Ga-g][#b]?)(.*)$/.exec(sym);
    if (!m) return null;
    var pc = nameToPc(m[1]);
    var rest = m[2];
    var quality = "maj";
    if (/^(m|min)(?!aj)/.test(rest)) quality = "min";
    else if (/^dim|^o|^°/.test(rest)) quality = "dim";
    else if (/^aug|^\+/.test(rest)) quality = "aug";
    return { pc: pc, quality: quality, root: m[1] };
  }

  function chordDisplayName(pc, quality, useFlats) {
    return pcName(pc, useFlats) + QUALITIES[quality].symbol;
  }

  // ---- voicing engine ------------------------------------------------------

  // Frequency (Hz) of a MIDI pitch.
  function midiToFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  // Find a single close-voiced triad on `set` for a given chord + inversion,
  // whose lowest note falls at or above `minFret` on its string.
  // Returns { notes: [{string, fret, midi, pc, role}], set, inversion, span, baseFret } or null.
  function findVoicing(rootPc, quality, set, inversion, minFret, maxFret) {
    minFret = minFret || 0;
    maxFret = maxFret == null ? 15 : maxFret;

    var intervals = QUALITIES[quality].intervals;
    var pcs = intervals.map(function (i) { return mod12(rootPc + i); }); // [root,3rd,5th]
    var roles = [0, 1, 2]; // indices into TONE_LABELS

    // Strings of the set ordered from lowest pitch (highest string index) to highest.
    var lowToHigh = set.strings.slice().sort(function (a, b) { return b - a; });

    // Rotate chord tones so the requested inversion's bass tone comes first.
    var start = INVERSIONS[inversion].bottom;
    var order = [0, 1, 2].map(function (k) { return (start + k) % 3; });

    var notes = [];
    var prevMidi = -Infinity;
    for (var i = 0; i < 3; i++) {
      var sIdx = lowToHigh[i];
      var toneIdx = order[i];
      var targetPc = pcs[toneIdx];
      var openMidi = STRINGS[sIdx].open;
      var fret;
      if (i === 0) {
        // lowest voice: smallest fret >= minFret matching the pitch class
        fret = mod12(targetPc - openMidi);
        while (fret < minFret) fret += 12;
      } else {
        // ascending: smallest fret giving a pitch strictly above the previous voice
        fret = 0;
        while (openMidi + fret <= prevMidi) fret += 1;
        // snap to correct pitch class at/above that fret
        var pcFret = mod12(targetPc - openMidi);
        while (pcFret < fret) pcFret += 12;
        fret = pcFret;
      }
      if (fret > maxFret) return null;
      var midi = openMidi + fret;
      prevMidi = midi;
      notes.push({ string: sIdx, fret: fret, midi: midi, pc: targetPc, role: toneIdx });
    }

    var frets = notes.map(function (n) { return n.fret; });
    var minF = Math.min.apply(null, frets);
    var maxF = Math.max.apply(null, frets);
    var span = maxF - minF;
    if (span > 5) return null; // not a comfortable close voicing

    return {
      notes: notes,
      set: set.id,
      setStrings: set.strings.slice(),
      inversion: inversion,
      quality: quality,
      rootPc: rootPc,
      span: span,
      minFret: minF,
      maxFret: maxF,
      baseFret: minF
    };
  }

  // All distinct triad shapes for a chord on a given string set, walking up the neck.
  function voicingsOnSet(rootPc, quality, set, opts) {
    opts = opts || {};
    var maxFret = opts.maxFret == null ? 15 : opts.maxFret;
    var out = [];
    var seen = {};
    for (var inv = 0; inv < 3; inv++) {
      for (var start = 0; start <= maxFret; start++) {
        var v = findVoicing(rootPc, quality, set, inv, start, maxFret);
        if (!v) continue;
        var key = v.notes.map(function (n) { return n.string + ":" + n.fret; }).join("|");
        if (seen[key]) continue;
        seen[key] = true;
        out.push(v);
      }
    }
    out.sort(function (a, b) { return a.baseFret - b.baseFret; });
    return out;
  }

  // Every triad shape for a chord across all four string sets (for the Explorer).
  function allVoicings(rootPc, quality, opts) {
    var out = [];
    STRING_SETS.forEach(function (set) {
      out = out.concat(voicingsOnSet(rootPc, quality, set, opts));
    });
    return out;
  }

  // One canonical shape per (string set × inversion) — the lowest compact
  // position of each, at or above `minFret`. Gives the "12 shapes" neck map.
  function canonicalVoicings(rootPc, quality, opts) {
    opts = opts || {};
    var minFret = opts.minFret || 0;
    var maxFret = opts.maxFret == null ? 15 : opts.maxFret;
    var out = [];
    STRING_SETS.forEach(function (set) {
      var byInv = { 0: null, 1: null, 2: null };
      voicingsOnSet(rootPc, quality, set, { maxFret: maxFret }).forEach(function (v) {
        if (v.minFret < minFret) return;
        if (byInv[v.inversion] == null) byInv[v.inversion] = v; // lowest position wins
      });
      [0, 1, 2].forEach(function (inv) { if (byInv[inv]) out.push(byInv[inv]); });
    });
    out.sort(function (a, b) {
      return (a.minFret + a.maxFret) - (b.minFret + b.maxFret) || a.set.localeCompare(b.set);
    });
    return out;
  }

  // Pick the voicing on `set` closest to a target fret position — used to keep
  // a progression's shapes physically near one another.
  function nearestVoicing(rootPc, quality, set, targetFret, opts) {
    var list = voicingsOnSet(rootPc, quality, set, opts);
    if (!list.length) return null;
    var best = null, bestD = Infinity;
    list.forEach(function (v) {
      var center = (v.minFret + v.maxFret) / 2;
      var d = Math.abs(center - targetFret);
      if (d < bestD) { bestD = d; best = v; }
    });
    return best;
  }

  // ---- progressions --------------------------------------------------------
  // Each chord is a scale degree + quality relative to the progression's key.
  // Semitone offsets from the tonic, per mode (major vs natural minor).
  var DEGREE_SEMI = {
    major: { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 },
    minor: { I: 0, II: 2, III: 3, IV: 5, V: 7, VI: 8, VII: 10 }
  };

  function degreeToChord(deg, keyPc, mode) {
    // deg like "I", "vi", "bVII", "V+" ... uppercase roman = major, lowercase = minor
    var m = /^(b?)([iv]+|[IV]+)(.*)$/i.exec(deg);
    if (!m) return null;
    var flat = m[1] === "b";
    var roman = m[2].toUpperCase();
    var suffix = m[3];
    var semi = DEGREE_SEMI[mode === "minor" ? "minor" : "major"][roman];
    if (semi == null) return null;
    if (flat) semi -= 1;
    var isMinor = m[2] === m[2].toLowerCase();
    var quality = isMinor ? "min" : "maj";
    if (/dim|o|°/.test(suffix)) quality = "dim";
    else if (/aug|\+/.test(suffix)) quality = "aug";
    return { pc: mod12(keyPc + semi), quality: quality };
  }

  var PROGRESSIONS = [
    { id: "pop",      name: "Axis of Awesome  ·  I–V–vi–IV", mode: "major", defaultKey: "C",  degrees: ["I", "V", "vi", "IV"] },
    { id: "doowop",   name: "50s / Doo-wop  ·  I–vi–IV–V", mode: "major", defaultKey: "C", degrees: ["I", "vi", "IV", "V"] },
    { id: "jazz",     name: "Jazz  ·  ii–V–I–vi",       mode: "major", defaultKey: "C",  degrees: ["ii", "V", "I", "vi"] },
    { id: "blues",    name: "12-bar Blues",             mode: "major", defaultKey: "A",  degrees: ["I", "I", "I", "I", "IV", "IV", "I", "I", "V", "IV", "I", "V"] },
    { id: "andalusian", name: "Andalusian  ·  i–bVII–bVI–V", mode: "minor", defaultKey: "Am", degrees: ["i", "VII", "VI", "V"] },
    { id: "canon",    name: "Pachelbel Canon",          mode: "major", defaultKey: "D",  degrees: ["I", "V", "vi", "iii", "IV", "I", "IV", "V"] },
    { id: "pop_punk", name: "Pop-punk  ·  vi–IV–I–V",   mode: "major", defaultKey: "C",  degrees: ["vi", "IV", "I", "V"] }
  ];

  function buildProgression(progId, keyName) {
    var prog = PROGRESSIONS.filter(function (p) { return p.id === progId; })[0];
    if (!prog) return null;
    keyName = keyName || prog.defaultKey;
    var keyPc = nameToPc(keyName);
    var useFlats = !!FLAT_KEYS[keyName] || prog.mode === "minor";
    var chords = prog.degrees.map(function (deg) {
      var c = degreeToChord(deg, keyPc, prog.mode);
      c.name = chordDisplayName(c.pc, c.quality, useFlats);
      c.degree = deg;
      return c;
    });
    return { id: prog.id, name: prog.name, key: keyName, mode: prog.mode, useFlats: useFlats, chords: chords };
  }

  var KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  var MINOR_KEYS = ["Am", "Bbm", "Bm", "Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m"];

  // Every triad (of the given qualities) that contains pitch class `pc`,
  // tagged with the role `pc` plays in it (0 root, 1 third, 2 fifth).
  function triadsContaining(pc, qualities) {
    qualities = qualities || ["maj", "min"];
    var out = [];
    qualities.forEach(function (q) {
      QUALITIES[q].intervals.forEach(function (interval, role) {
        out.push({ rootPc: mod12(pc - interval), quality: q, role: role });
      });
    });
    return out;
  }

  // The seven diatonic triads of a major key, for the custom-loop palette.
  function diatonicChords(keyName) {
    var keyPc = nameToPc(keyName);
    var useFlats = !!FLAT_KEYS[keyName];
    var specs = [
      { deg: "I", q: "maj" }, { deg: "ii", q: "min" }, { deg: "iii", q: "min" },
      { deg: "IV", q: "maj" }, { deg: "V", q: "maj" }, { deg: "vi", q: "min" },
      { deg: "vii°", q: "dim" }
    ];
    var semis = [0, 2, 4, 5, 7, 9, 11];
    return specs.map(function (s, i) {
      var pc = mod12(keyPc + semis[i]);
      return { pc: pc, quality: s.q, degree: s.deg, name: chordDisplayName(pc, s.q, useFlats) };
    });
  }

  global.Theory = {
    STRINGS: STRINGS,
    TUNINGS: TUNINGS,
    setTuning: setTuning,
    STRING_SETS: STRING_SETS,
    QUALITIES: QUALITIES,
    INVERSIONS: INVERSIONS,
    TONE_LABELS: TONE_LABELS,
    PROGRESSIONS: PROGRESSIONS,
    KEYS: KEYS,
    MINOR_KEYS: MINOR_KEYS,
    mod12: mod12,
    pcName: pcName,
    nameToPc: nameToPc,
    parseChord: parseChord,
    chordDisplayName: chordDisplayName,
    midiToFreq: midiToFreq,
    findVoicing: findVoicing,
    voicingsOnSet: voicingsOnSet,
    allVoicings: allVoicings,
    canonicalVoicings: canonicalVoicings,
    nearestVoicing: nearestVoicing,
    buildProgression: buildProgression,
    diatonicChords: diatonicChords,
    triadsContaining: triadsContaining,
    isFlatKey: function (k) { return !!FLAT_KEYS[k]; }
  };
})(typeof window !== "undefined" ? window : this);
