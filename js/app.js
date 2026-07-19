/*
 * app.js — UI, fretboard rendering and transport for the Guitar Triad Trainer.
 */
(function () {
  "use strict";
  var T = window.Theory;
  var A = window.Audio2;

  var ROLE_COLOR = ["#f5a524", "#22c39a", "#6a8cff"]; // R, 3, 5

  var state = {
    tab: "trainer",
    // trainer
    progId: "pop",
    key: "C",
    stepIndex: 0,
    playing: false,
    bpm: 90,
    beatsPerChord: 2,
    setId: "auto",
    invMode: "auto",
    metronome: false,
    arpeggio: true,
    labels: true,
    lastCenter: null,
    currentVoicing: null,
    // explorer
    expRoot: 0,
    expQuality: "maj",
    expSet: "all",
    expInv: "all",
    expVoicings: [],
    expSelected: 0,
    // settings
    capo: 0,
    winStart: 0,
    winLen: 15
  };

  var timer = null, beatIndex = 0;

  // ---- element helpers -----------------------------------------------------
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === "class") e.className = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }

  // ---- fretboard rendering -------------------------------------------------
  var FRETS = 15;
  var GEO = { W: 960, H: 260, padL: 58, padR: 22, padT: 30, padB: 34 };
  var INLAYS = { 3: 1, 5: 1, 7: 1, 9: 1, 12: 2, 15: 1 };

  function fretW() { return (GEO.W - GEO.padL - GEO.padR) / FRETS; }
  function stringGap() { return (GEO.H - GEO.padT - GEO.padB) / 5; }
  function stringY(i) { return GEO.padT + i * stringGap(); }
  function fretLineX(f) { return GEO.padL + f * fretW(); }
  function noteX(f) { return f === 0 ? GEO.padL - fretW() * 0.36 : GEO.padL + (f - 0.5) * fretW(); }

  function svgEl(name, attrs) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  // voicings: array of voicing objects. selectedIdx highlighted; others dimmed.
  function renderFretboard(voicings, selectedIdx, onPick) {
    var svg = $("fretboard");
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var useFlats = currentUseFlats();
    var winA = state.winStart, winB = Math.min(FRETS, state.winStart + state.winLen);

    // wood-ish backing
    svg.appendChild(svgEl("rect", {
      x: GEO.padL, y: GEO.padT - 4, width: GEO.W - GEO.padL - GEO.padR + 2,
      height: (GEO.H - GEO.padT - GEO.padB) + 8, rx: 4, fill: "#20160e",
      stroke: "#2a323d", "stroke-width": 1
    }));

    // out-of-window shading
    for (var f = 1; f <= FRETS; f++) {
      if (f <= winA || f > winB) {
        svg.appendChild(svgEl("rect", {
          x: fretLineX(f - 1), y: GEO.padT - 4, width: fretW(),
          height: (GEO.H - GEO.padT - GEO.padB) + 8, fill: "rgba(6,8,12,.55)"
        }));
      }
    }

    // inlays
    var midY = (stringY(2) + stringY(3)) / 2;
    Object.keys(INLAYS).forEach(function (fk) {
      var f = +fk; if (f > FRETS) return;
      var cx = noteX(f);
      if (INLAYS[f] === 2) {
        svg.appendChild(svgEl("circle", { cx: cx, cy: stringY(1) - stringGap() * 0.1, r: 5, fill: "#3a2c1c" }));
        svg.appendChild(svgEl("circle", { cx: cx, cy: stringY(4) + stringGap() * 0.1, r: 5, fill: "#3a2c1c" }));
      } else {
        svg.appendChild(svgEl("circle", { cx: cx, cy: midY, r: 5, fill: "#3a2c1c" }));
      }
    });

    // frets
    for (var i = 0; i <= FRETS; i++) {
      var isNut = i === 0;
      svg.appendChild(svgEl("line", {
        x1: fretLineX(i), y1: stringY(0), x2: fretLineX(i), y2: stringY(5),
        stroke: isNut ? "#e7edf3" : "#54606f", "stroke-width": isNut ? 5 : 2,
        "stroke-linecap": "round"
      }));
    }
    // fret numbers
    for (var n = 1; n <= FRETS; n++) {
      var t = svgEl("text", { x: noteX(n), y: GEO.H - 12, class: "fret-num" });
      t.textContent = n; svg.appendChild(t);
    }

    // capo bar
    if (state.capo > 0 && state.capo <= FRETS) {
      svg.appendChild(svgEl("rect", {
        x: fretLineX(state.capo) - 4, y: stringY(0) - 6, width: 8,
        height: stringY(5) - stringY(0) + 12, rx: 4, fill: "#f5a524", opacity: 0.9
      }));
    }

    // strings
    for (var s = 0; s < 6; s++) {
      svg.appendChild(svgEl("line", {
        x1: GEO.padL - fretW() * 0.7, y1: stringY(s), x2: fretLineX(FRETS), y2: stringY(s),
        stroke: "#9aa4b0", "stroke-width": 1 + s * 0.35, opacity: 0.75
      }));
      var lab = svgEl("text", { x: 20, y: stringY(s), class: "string-label" });
      lab.textContent = T.STRINGS[s].label; svg.appendChild(lab);
    }

    // notes
    (voicings || []).forEach(function (v, vi) {
      var active = vi === selectedIdx;
      v.notes.forEach(function (note) {
        var cx = noteX(note.fret), cy = stringY(note.string);
        var g = svgEl("g", { style: "cursor:pointer", opacity: active ? 1 : 0.32 });
        g.appendChild(svgEl("circle", {
          cx: cx, cy: cy, r: active ? 15 : 13, fill: ROLE_COLOR[note.role],
          stroke: "#0e1116", "stroke-width": 2
        }));
        var label = state.labels ? T.pcName(note.pc, useFlats) : T.TONE_LABELS[note.role];
        var tx = svgEl("text", { x: cx, y: cy, class: "dot-label" });
        tx.textContent = label; g.appendChild(tx);
        if (onPick) g.addEventListener("click", function () { onPick(vi); });
        svg.appendChild(g);
      });
    });
  }

  // ---- shared helpers ------------------------------------------------------
  function currentUseFlats() {
    if (state.tab === "trainer") {
      var p = T.buildProgression(state.progId, state.key);
      return p ? p.useFlats : false;
    }
    return T.isFlatKey(T.pcName(state.expRoot, true));
  }

  function windowOpts() { return { minFret: state.capo, maxFret: FRETS }; }

  function inWindow(v) {
    var a = state.winStart, b = state.winStart + state.winLen;
    return v.minFret >= Math.max(a, state.capo) && v.maxFret <= b;
  }

  // ---- trainer -------------------------------------------------------------
  function trainerProg() { return T.buildProgression(state.progId, state.key); }

  function chooseVoicing(chord) {
    var sets = state.setId === "auto"
      ? T.STRING_SETS
      : T.STRING_SETS.filter(function (s) { return s.id === state.setId; });
    var invs = state.invMode === "auto" ? [0, 1, 2] : [parseInt(state.invMode, 10)];

    var candidates = [];
    sets.forEach(function (set) {
      T.voicingsOnSet(chord.pc, chord.quality, set, windowOpts()).forEach(function (v) {
        if (invs.indexOf(v.inversion) !== -1 && v.minFret >= state.capo) candidates.push(v);
      });
    });
    if (!candidates.length) return null;

    var within = candidates.filter(inWindow);
    var pool = within.length ? within : candidates;

    var target = state.lastCenter != null
      ? state.lastCenter
      : (state.winLen >= FRETS ? 5 : state.winStart + state.winLen / 2);

    pool.sort(function (a, b) {
      return Math.abs((a.minFret + a.maxFret) / 2 - target) - Math.abs((b.minFret + b.maxFret) / 2 - target);
    });
    return pool[0];
  }

  function updateTrainer(playSound) {
    var prog = trainerProg();
    var chord = prog.chords[state.stepIndex];
    var v = chooseVoicing(chord);
    state.currentVoicing = v;
    if (v) state.lastCenter = (v.minFret + v.maxFret) / 2;

    // title
    var next = prog.chords[(state.stepIndex + 1) % prog.chords.length];
    $("chordTitle").innerHTML = chord.name +
      " <small>" + T.QUALITIES[chord.quality].name + " triad · next: " + next.name + "</small>";

    // shape info
    if (v) {
      var set = T.STRING_SETS.filter(function (s) { return s.id === v.set; })[0];
      $("shapeInfo").innerHTML = "<b>" + T.INVERSIONS[v.inversion].name + "</b> · " +
        set.label + " · frets " + v.minFret + "–" + v.maxFret;
    } else {
      $("shapeInfo").innerHTML = "No shape for these settings in the practice window — widen the window or change the string set.";
    }

    renderFretboard(v ? [v] : [], 0, null);
    renderProgStrip();
    if (playSound && v) playVoicing(v);
  }

  function renderProgStrip() {
    var prog = trainerProg();
    var strip = $("progStrip");
    strip.innerHTML = "";
    prog.chords.forEach(function (c, i) {
      var cls = "prog-chord" +
        (i === state.stepIndex ? " is-current" : "") +
        (i === (state.stepIndex + 1) % prog.chords.length ? " is-next" : "");
      var card = el("div", { class: cls });
      card.appendChild(el("div", { class: "pc-name", html: c.name }));
      card.appendChild(el("div", { class: "pc-deg", html: c.degree }));
      card.addEventListener("click", function () {
        stop();
        state.stepIndex = i; state.lastCenter = null; updateTrainer(true);
      });
      strip.appendChild(card);
    });
  }

  function playVoicing(v) {
    var midis = v.notes.map(function (n) { return n.midi; });
    A.playChord(midis, { arpeggio: state.arpeggio });
  }

  function step(delta) {
    var prog = trainerProg();
    state.stepIndex = (state.stepIndex + delta + prog.chords.length) % prog.chords.length;
    updateTrainer(true);
  }

  // transport
  function beatMs() { return 60000 / state.bpm; }
  function tick() {
    if (!state.playing) return;
    var chordStart = (beatIndex % state.beatsPerChord) === 0;
    if (chordStart) updateTrainer(true);
    if (state.metronome) A.metronome(A.now() + 0.001, chordStart);
    beatIndex++;
    if (beatIndex % state.beatsPerChord === 0) {
      var prog = trainerProg();
      state.stepIndex = (state.stepIndex + 1) % prog.chords.length;
    }
    timer = setTimeout(tick, beatMs());
  }
  function play() {
    if (state.playing) return;
    A.ensure();
    state.playing = true; beatIndex = 0;
    $("btnPlay").textContent = "⏸";
    tick();
  }
  function stop() {
    state.playing = false;
    if (timer) clearTimeout(timer);
    timer = null;
    $("btnPlay").textContent = "▶";
  }
  function togglePlay() { state.playing ? stop() : play(); }

  // ---- explorer ------------------------------------------------------------
  function updateExplorer(playSel) {
    var all = T.allVoicings(state.expRoot, state.expQuality, { maxFret: FRETS });
    all = all.filter(function (v) {
      if (v.minFret < state.capo) return false;
      if (state.expSet !== "all" && v.set !== state.expSet) return false;
      if (state.expInv !== "all" && v.inversion !== parseInt(state.expInv, 10)) return false;
      return true;
    });
    state.expVoicings = all;
    if (state.expSelected >= all.length) state.expSelected = 0;

    var useFlats = currentUseFlats();
    var name = T.chordDisplayName(state.expRoot, state.expQuality, useFlats);
    $("chordTitle").innerHTML = name +
      " <small>" + T.QUALITIES[state.expQuality].name + " triad · " + all.length + " shapes on the neck</small>";
    $("shapeInfo").innerHTML = all.length
      ? "Every playable triad shape is shown. Tap a card below to spotlight one."
      : "No shapes match these filters above the capo.";

    function pick(idx) {
      state.expSelected = idx;
      renderFretboard(state.expVoicings, idx, pick);
      renderShapeList();
      if (state.expVoicings[idx]) playVoicing(state.expVoicings[idx]);
    }
    renderFretboard(all, state.expSelected, pick);
    renderShapeList();
    if (playSel && all[state.expSelected]) playVoicing(all[state.expSelected]);
  }

  function renderShapeList() {
    var list = $("shapeList");
    list.innerHTML = "";
    state.expVoicings.forEach(function (v, i) {
      var set = T.STRING_SETS.filter(function (s) { return s.id === v.set; })[0];
      var card = el("div", { class: "shape-card" + (i === state.expSelected ? " is-active" : "") });
      card.appendChild(el("div", { class: "sc-title", html: T.INVERSIONS[v.inversion].name }));
      card.appendChild(el("div", { class: "sc-sub", html: set.label.replace(/ \(.*\)/, "") + " · frets " + v.minFret + "–" + v.maxFret }));
      var byStr = {};
      v.notes.forEach(function (n) { byStr[n.string] = n.fret; });
      var frs = [0, 1, 2, 3, 4, 5].map(function (s) { return byStr[s] == null ? "×" : byStr[s]; }).join(" ");
      card.appendChild(el("div", { class: "sc-frets", html: "e " + frs + " E" }));
      card.addEventListener("click", function () {
        state.expSelected = i;
        updateExplorer(true);
      });
      list.appendChild(card);
    });
  }

  // ---- tabs ----------------------------------------------------------------
  function setTab(tab) {
    state.tab = tab;
    stop();
    document.querySelectorAll(".tab").forEach(function (b) {
      b.classList.toggle("is-active", b.dataset.tab === tab);
    });
    $("panel-trainer").classList.toggle("is-hidden", tab !== "trainer");
    $("panel-explorer").classList.toggle("is-hidden", tab !== "explorer");
    if (tab === "trainer") { state.lastCenter = null; updateTrainer(false); }
    else updateExplorer(false);
  }

  // ---- init / wiring -------------------------------------------------------
  function fillSelect(sel, items, value) {
    sel.innerHTML = "";
    items.forEach(function (it) {
      var o = document.createElement("option");
      o.value = it.value; o.textContent = it.label;
      if (String(it.value) === String(value)) o.selected = true;
      sel.appendChild(o);
    });
  }

  function keyOptionsForProg() {
    var prog = T.PROGRESSIONS.filter(function (p) { return p.id === state.progId; })[0];
    var keys = prog && prog.mode === "minor" ? T.MINOR_KEYS : T.KEYS;
    return keys.map(function (k) { return { value: k, label: k }; });
  }

  function init() {
    // trainer selects
    fillSelect($("selProg"), T.PROGRESSIONS.map(function (p) { return { value: p.id, label: p.name }; }), state.progId);
    fillSelect($("selKey"), keyOptionsForProg(), state.key);
    T.STRING_SETS.forEach(function (s) {
      var o = document.createElement("option"); o.value = s.id; o.textContent = s.label;
      $("selSet").appendChild(o);
    });
    // explorer selects
    var noteOpts = [];
    for (var pc = 0; pc < 12; pc++) noteOpts.push({ value: pc, label: T.pcName(pc, false) + (T.pcName(pc, false) !== T.pcName(pc, true) ? " / " + T.pcName(pc, true) : "") });
    fillSelect($("expRoot"), noteOpts, state.expRoot);
    T.STRING_SETS.forEach(function (s) {
      var o = document.createElement("option"); o.value = s.id; o.textContent = s.label;
      $("expSet").appendChild(o);
    });
    // capo
    var capoOpts = [{ value: 0, label: "No capo" }];
    for (var c = 1; c <= 7; c++) capoOpts.push({ value: c, label: "Fret " + c });
    fillSelect($("selCapo"), capoOpts, state.capo);

    // events — trainer
    $("selProg").addEventListener("change", function (e) {
      state.progId = e.target.value; state.stepIndex = 0; state.lastCenter = null;
      state.key = (T.PROGRESSIONS.filter(function (p) { return p.id === state.progId; })[0]).defaultKey;
      fillSelect($("selKey"), keyOptionsForProg(), state.key);
      updateTrainer(false);
    });
    $("selKey").addEventListener("change", function (e) { state.key = e.target.value; state.lastCenter = null; updateTrainer(false); });
    $("selSet").addEventListener("change", function (e) { state.setId = e.target.value; state.lastCenter = null; updateTrainer(false); });
    $("selInv").addEventListener("change", function (e) { state.invMode = e.target.value; state.lastCenter = null; updateTrainer(false); });
    $("selBeats").addEventListener("change", function (e) { state.beatsPerChord = parseInt(e.target.value, 10); });
    $("bpm").addEventListener("input", function (e) { state.bpm = +e.target.value; $("bpmVal").textContent = state.bpm; });
    $("chkMetro").addEventListener("change", function (e) { state.metronome = e.target.checked; });
    $("chkArp").addEventListener("change", function (e) { state.arpeggio = e.target.checked; });
    $("chkLabels").addEventListener("change", function (e) { state.labels = e.target.checked; redraw(); });

    $("btnPrev").addEventListener("click", function () { stop(); step(-1); });
    $("btnNext").addEventListener("click", function () { stop(); step(1); });
    $("btnPlay").addEventListener("click", togglePlay);
    $("btnStrum").addEventListener("click", function () { if (state.currentVoicing) playVoicing(state.currentVoicing); });

    // events — explorer
    $("expRoot").addEventListener("change", function (e) { state.expRoot = +e.target.value; state.expSelected = 0; updateExplorer(false); });
    $("expQuality").addEventListener("change", function (e) { state.expQuality = e.target.value; state.expSelected = 0; updateExplorer(false); });
    $("expSet").addEventListener("change", function (e) { state.expSet = e.target.value; state.expSelected = 0; updateExplorer(false); });
    $("expInv").addEventListener("change", function (e) { state.expInv = e.target.value; state.expSelected = 0; updateExplorer(false); });

    // settings
    $("selCapo").addEventListener("change", function (e) { state.capo = +e.target.value; state.lastCenter = null; redraw(); });
    $("winStart").addEventListener("input", function (e) { state.winStart = +e.target.value; $("winStartVal").textContent = state.winStart; state.lastCenter = null; redraw(); });
    $("winLen").addEventListener("input", function (e) { state.winLen = +e.target.value; $("winLenVal").textContent = state.winLen; state.lastCenter = null; redraw(); });

    // tabs
    document.querySelectorAll(".tab").forEach(function (b) {
      b.addEventListener("click", function () { setTab(b.dataset.tab); });
    });

    // keyboard
    document.addEventListener("keydown", function (e) {
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      if (state.tab !== "trainer") return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
      else if (e.code === "ArrowRight") { stop(); step(1); }
      else if (e.code === "ArrowLeft") { stop(); step(-1); }
    });

    updateTrainer(false);
  }

  function redraw() {
    if (state.tab === "trainer") updateTrainer(false);
    else updateExplorer(false);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
