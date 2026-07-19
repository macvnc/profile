/*
 * app.js — UI, fretboard rendering, transport and voice control for the
 * Guitar Triad Trainer.
 */
(function () {
  "use strict";
  var T = window.Theory;
  var A = window.Audio2;

  var ROLE_COLOR = ["#d3862f", "#3e8f7c", "#4a6ea6"]; // R, 3, 5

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
    // custom
    custom: { key: "C", chords: null },
    // settings
    capo: 0,
    winStart: 0,
    winLen: 15
  };

  var timer = null, beatIndex = 0, recog = null, listening = false;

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
  var FRETS = 12;
  var GEO = { W: 960, H: 240, padL: 54, padR: 20, padT: 40, padB: 16 };
  var INLAYS = { 3: 1, 5: 1, 7: 1, 9: 1, 12: 2 };

  function fretW() { return (GEO.W - GEO.padL - GEO.padR) / FRETS; }
  function stringGap() { return (GEO.H - GEO.padT - GEO.padB) / 5; }
  function stringY(i) { return GEO.padT + i * stringGap(); }
  function fretLineX(f) { return GEO.padL + f * fretW(); }
  function noteX(f) { return f === 0 ? GEO.padL - fretW() * 0.5 : GEO.padL + (f - 0.5) * fretW(); }

  function svgEl(name, attrs) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function renderFretboard(svg, voicings, selectedIdx, onPick, watermark) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var useFlats = currentUseFlats();
    var winA = state.winStart, winB = Math.min(FRETS, state.winStart + state.winLen);
    var top = stringY(0), bot = stringY(5);

    // board panel
    svg.appendChild(svgEl("rect", {
      x: GEO.padL - 2, y: top - 12, width: GEO.W - GEO.padL - GEO.padR + 4,
      height: (bot - top) + 24, rx: 8, fill: "#fdfcf8", stroke: "#e3ddce", "stroke-width": 1
    }));

    // watermark chord letter
    if (watermark) {
      var wm = svgEl("text", { x: (GEO.padL + fretLineX(FRETS)) / 2, y: (top + bot) / 2 + 6, class: "watermark" });
      wm.textContent = watermark; svg.appendChild(wm);
    }

    // out-of-window shading
    for (var f = 1; f <= FRETS; f++) {
      if (f <= winA || f > winB) {
        svg.appendChild(svgEl("rect", {
          x: fretLineX(f - 1), y: top - 12, width: fretW(),
          height: (bot - top) + 24, fill: "rgba(150,140,115,.10)"
        }));
      }
    }

    // inlays
    var midY = (stringY(2) + stringY(3)) / 2;
    Object.keys(INLAYS).forEach(function (fk) {
      var fn = +fk; if (fn > FRETS) return;
      var cx = noteX(fn);
      if (INLAYS[fn] === 2) {
        svg.appendChild(svgEl("circle", { cx: cx, cy: stringY(1), r: 4, fill: "#e0d8c4" }));
        svg.appendChild(svgEl("circle", { cx: cx, cy: stringY(4), r: 4, fill: "#e0d8c4" }));
      } else {
        svg.appendChild(svgEl("circle", { cx: cx, cy: midY, r: 4, fill: "#e0d8c4" }));
      }
    });

    // frets
    for (var i = 0; i <= FRETS; i++) {
      var isNut = i === 0;
      svg.appendChild(svgEl("line", {
        x1: fretLineX(i), y1: top, x2: fretLineX(i), y2: bot,
        stroke: isNut ? "#2c2a24" : "#cfc7b4", "stroke-width": isNut ? 4 : 1.5, "stroke-linecap": "round"
      }));
    }
    // OPEN + fret numbers
    var openL = svgEl("text", { x: noteX(0), y: GEO.padT - 18, class: "open-lbl" });
    openL.textContent = "OPEN"; svg.appendChild(openL);
    for (var n = 1; n <= FRETS; n++) {
      var t = svgEl("text", { x: noteX(n), y: GEO.padT - 18, class: "fret-num" });
      t.textContent = n; svg.appendChild(t);
    }

    // capo bar
    if (state.capo > 0 && state.capo <= FRETS) {
      svg.appendChild(svgEl("rect", {
        x: fretLineX(state.capo) - 3.5, y: top - 6, width: 7, height: (bot - top) + 12, rx: 3,
        fill: "#d3862f", opacity: 0.9
      }));
    }

    // strings + left string-name circles
    for (var s = 0; s < 6; s++) {
      svg.appendChild(svgEl("line", {
        x1: GEO.padL, y1: stringY(s), x2: fretLineX(FRETS), y2: stringY(s),
        stroke: "#b7ad97", "stroke-width": 0.8 + s * 0.32
      }));
      svg.appendChild(svgEl("circle", { cx: 22, cy: stringY(s), r: 11, class: "string-open-circle", "stroke-width": 1 }));
      var lab = svgEl("text", { x: 22, y: stringY(s), class: "string-label" });
      lab.textContent = T.STRINGS[s].label; svg.appendChild(lab);
    }

    // notes
    (voicings || []).forEach(function (v, vi) {
      var active = selectedIdx == null || vi === selectedIdx;
      v.notes.forEach(function (note) {
        var cx = noteX(note.fret), cy = stringY(note.string);
        var g = svgEl("g", { style: onPick ? "cursor:pointer" : "", opacity: active ? 1 : 0.28 });
        g.appendChild(svgEl("circle", {
          cx: cx, cy: cy, r: active ? 14 : 12, fill: ROLE_COLOR[note.role],
          stroke: "#fdfcf8", "stroke-width": 2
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
    if (state.tab === "explorer") return T.isFlatKey(T.pcName(state.expRoot, true));
    var p = getProg();
    return p ? p.useFlats : false;
  }
  function windowOpts() { return { minFret: state.capo, maxFret: FRETS }; }
  function inWindow(v) {
    var a = state.winStart, b = state.winStart + state.winLen;
    return v.minFret >= Math.max(a, state.capo) && v.maxFret <= b;
  }

  // ---- progression resolution (built-in or custom) -------------------------
  function defaultCustom() {
    return T.buildProgression("pop", "C").chords.map(function (c) {
      return { pc: c.pc, quality: c.quality, name: c.name };
    });
  }
  function getProg() {
    if (state.progId === "__custom__") {
      if (!state.custom.chords) state.custom.chords = defaultCustom();
      var useFlats = T.isFlatKey(state.custom.key);
      return {
        id: "__custom__", name: "Custom loop", useFlats: useFlats,
        chords: state.custom.chords.map(function (c) {
          return { pc: c.pc, quality: c.quality, name: T.chordDisplayName(c.pc, c.quality, useFlats), degree: "" };
        })
      };
    }
    return T.buildProgression(state.progId, state.key);
  }

  // ---- trainer -------------------------------------------------------------
  function chooseVoicing(chord) {
    var sets = state.setId === "auto" ? T.STRING_SETS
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
    var target = state.lastCenter != null ? state.lastCenter
      : (state.winLen >= FRETS ? 5 : state.winStart + state.winLen / 2);
    pool.sort(function (a, b) {
      return Math.abs((a.minFret + a.maxFret) / 2 - target) - Math.abs((b.minFret + b.maxFret) / 2 - target);
    });
    return pool[0];
  }

  function updateTrainer(playSound) {
    var prog = getProg();
    $("practiceName").textContent = prog.name.split("·")[0].trim();
    if (state.stepIndex >= prog.chords.length) state.stepIndex = 0;
    var chord = prog.chords[state.stepIndex];
    var next = prog.chords[(state.stepIndex + 1) % prog.chords.length];
    var v = chooseVoicing(chord);
    state.currentVoicing = v;
    if (v) state.lastCenter = (v.minFret + v.maxFret) / 2;

    $("nnCurrent").textContent = chord.name;
    $("nnCurrentInv").textContent = v ? T.INVERSIONS[v.inversion].name.toLowerCase() : "no shape in window";
    // preview next chord's shape near the current one for the inversion label
    var nv = next ? bestNextVoicing(next, v) : null;
    $("nnNext").textContent = next ? next.name : "—";
    $("nnNextInv").textContent = nv ? T.INVERSIONS[nv.inversion].name.toLowerCase() : " ";

    if (v) {
      var set = T.STRING_SETS.filter(function (s) { return s.id === v.set; })[0];
      $("trainerShapeInfo").innerHTML = "<b>" + T.INVERSIONS[v.inversion].name + "</b> · " +
        set.label + " · frets " + v.minFret + "–" + v.maxFret;
    } else {
      $("trainerShapeInfo").innerHTML = "No shape for these settings inside the practice window — widen the window or change the string set.";
    }

    renderFretboard($("fbTrainer"), v ? [v] : [], 0, null, T.pcName(chord.pc, prog.useFlats));
    renderProgStrip();
    if (playSound && v) playVoicing(v);
  }

  function bestNextVoicing(chord, fromVoicing) {
    var center = fromVoicing ? (fromVoicing.minFret + fromVoicing.maxFret) / 2 : 5;
    var sets = state.setId === "auto" ? T.STRING_SETS
      : T.STRING_SETS.filter(function (s) { return s.id === state.setId; });
    var invs = state.invMode === "auto" ? [0, 1, 2] : [parseInt(state.invMode, 10)];
    var cands = [];
    sets.forEach(function (set) {
      T.voicingsOnSet(chord.pc, chord.quality, set, windowOpts()).forEach(function (v) {
        if (invs.indexOf(v.inversion) !== -1 && v.minFret >= state.capo) cands.push(v);
      });
    });
    var pool = cands.filter(inWindow); if (!pool.length) pool = cands;
    if (!pool.length) return null;
    pool.sort(function (a, b) {
      return Math.abs((a.minFret + a.maxFret) / 2 - center) - Math.abs((b.minFret + b.maxFret) / 2 - center);
    });
    return pool[0];
  }

  function renderProgStrip() {
    var prog = getProg();
    var strip = $("progStrip");
    strip.innerHTML = "";
    prog.chords.forEach(function (c, i) {
      if (i > 0) strip.appendChild(el("span", { class: "prog-sep", html: "–" }));
      var cls = "prog-chord" +
        (i === state.stepIndex ? " is-current" : "") +
        (i === (state.stepIndex + 1) % prog.chords.length ? " is-next" : "");
      var card = el("div", { class: cls });
      card.appendChild(el("div", { class: "pc-name", html: c.name }));
      if (c.degree) card.appendChild(el("div", { class: "pc-deg", html: c.degree }));
      card.addEventListener("click", function () {
        stop(); state.stepIndex = i; state.lastCenter = null; updateTrainer(true);
      });
      strip.appendChild(card);
    });
  }

  function playVoicing(v) {
    A.playChord(v.notes.map(function (n) { return n.midi; }), { arpeggio: state.arpeggio });
  }
  function step(delta) {
    var prog = getProg();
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
      var prog = getProg();
      state.stepIndex = (state.stepIndex + 1) % prog.chords.length;
    }
    timer = setTimeout(tick, beatMs());
  }
  function play() {
    if (state.playing) return;
    A.ensure(); state.playing = true; beatIndex = 0;
    $("btnPlay").textContent = "⏸"; tick();
  }
  function stop() {
    state.playing = false; if (timer) clearTimeout(timer); timer = null;
    $("btnPlay").textContent = "▶";
  }
  function togglePlay() { state.playing ? stop() : play(); }

  // ---- explorer ------------------------------------------------------------
  function updateExplorer(playSel) {
    var all = T.canonicalVoicings(state.expRoot, state.expQuality, { minFret: state.capo, maxFret: FRETS });
    all = all.filter(function (v) {
      if (state.expSet !== "all" && v.set !== state.expSet) return false;
      if (state.expInv !== "all" && v.inversion !== parseInt(state.expInv, 10)) return false;
      return true;
    });
    state.expVoicings = all;
    if (state.expSelected >= all.length) state.expSelected = 0;
    if (state.expSelected < 0) state.expSelected = all.length - 1;

    var useFlats = currentUseFlats();
    var name = T.pcName(state.expRoot, useFlats) + " " + T.QUALITIES[state.expQuality].name;
    $("expTitle").textContent = name;
    $("expSub").textContent = all.length + (all.length === 1 ? " shape" : " shapes") + " across the neck";

    var sel = all[state.expSelected];
    $("expShapeNo").textContent = all.length ? "Shape " + (state.expSelected + 1) + " of " + all.length : "No shapes";
    $("expShapeInv").textContent = sel ? T.INVERSIONS[sel.inversion].name.toLowerCase() : " ";

    function pick(idx) {
      state.expSelected = idx;
      renderFretboard($("fbExplorer"), state.expVoicings, idx, pick, T.pcName(state.expRoot, useFlats));
      $("expShapeNo").textContent = "Shape " + (idx + 1) + " of " + state.expVoicings.length;
      $("expShapeInv").textContent = T.INVERSIONS[state.expVoicings[idx].inversion].name.toLowerCase();
      if (state.expVoicings[idx]) playVoicing(state.expVoicings[idx]);
    }
    renderFretboard($("fbExplorer"), all, state.expSelected, all.length ? pick : null, T.pcName(state.expRoot, useFlats));
    if (playSel && sel) playVoicing(sel);
  }

  function expStep(delta) {
    if (!state.expVoicings.length) return;
    state.expSelected = (state.expSelected + delta + state.expVoicings.length) % state.expVoicings.length;
    updateExplorer(true);
  }

  // ---- custom builder ------------------------------------------------------
  function renderCustom() {
    if (!state.custom.chords) state.custom.chords = defaultCustom();
    var useFlats = T.isFlatKey(state.custom.key);
    var wrap = $("customSlots");
    wrap.innerHTML = "";
    state.custom.chords.forEach(function (c, i) {
      var slot = el("div", { class: "slot" });
      slot.appendChild(el("span", { class: "slot-no", html: String(i + 1) }));
      var x = el("button", { class: "slot-x", title: "Remove" }); x.textContent = "×";
      x.addEventListener("click", function () {
        state.custom.chords.splice(i, 1); renderCustom();
      });
      slot.appendChild(x);
      slot.appendChild(el("div", { class: "slot-name", html: T.chordDisplayName(c.pc, c.quality, useFlats) }));
      wrap.appendChild(slot);
    });
    if (state.custom.chords.length < 12) {
      var add = el("div", { class: "slot add", title: "Add the tonic" });
      add.textContent = "+";
      add.addEventListener("click", function () {
        var dia = T.diatonicChords(state.custom.key)[0];
        state.custom.chords.push({ pc: dia.pc, quality: dia.quality }); renderCustom();
      });
      wrap.appendChild(add);
    }

    var pal = $("diatonicPalette");
    pal.innerHTML = "";
    T.diatonicChords(state.custom.key).forEach(function (d) {
      var b = el("button", { class: "palette-btn" });
      b.appendChild(el("span", { class: "pb-name", html: d.name }));
      b.appendChild(el("span", { class: "pb-deg", html: d.degree }));
      b.addEventListener("click", function () {
        if (state.custom.chords.length >= 12) return;
        state.custom.chords.push({ pc: d.pc, quality: d.quality }); renderCustom();
      });
      pal.appendChild(b);
    });
  }

  // ---- tabs ----------------------------------------------------------------
  function setTab(tab) {
    state.tab = tab; stop();
    document.querySelectorAll(".tab").forEach(function (b) { b.classList.toggle("is-active", b.dataset.tab === tab); });
    $("panel-trainer").classList.toggle("is-hidden", tab !== "trainer");
    $("panel-explorer").classList.toggle("is-hidden", tab !== "explorer");
    $("panel-custom").classList.toggle("is-hidden", tab !== "custom");
    $("panel-trainer").nextElementSibling.classList.toggle("is-hidden", tab !== "trainer"); // controls-card
    if (tab === "trainer") { state.lastCenter = null; updateTrainer(false); }
    else if (tab === "explorer") updateExplorer(false);
    else renderCustom();
  }

  // ---- init ----------------------------------------------------------------
  function fillSelect(sel, items, value) {
    sel.innerHTML = "";
    items.forEach(function (it) {
      var o = document.createElement("option");
      o.value = it.value; o.textContent = it.label;
      if (String(it.value) === String(value)) o.selected = true;
      sel.appendChild(o);
    });
  }
  function keyOptionsForProg(progId) {
    var prog = T.PROGRESSIONS.filter(function (p) { return p.id === progId; })[0];
    var keys = prog && prog.mode === "minor" ? T.MINOR_KEYS : T.KEYS;
    return keys.map(function (k) { return { value: k, label: k }; });
  }

  function buildNoteGrid() {
    var grid = $("noteGrid"); grid.innerHTML = "";
    var order = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    order.forEach(function (pc) {
      var flat = state.expQuality === "min" || state.expQuality === "dim";
      var b = el("button", { class: "note-btn" + (pc === state.expRoot ? " is-active" : "") });
      b.textContent = T.pcName(pc, flat);
      b.addEventListener("click", function () {
        state.expRoot = pc; state.expSelected = 0; buildNoteGrid(); updateExplorer(false);
      });
      grid.appendChild(b);
    });
  }

  function initVoice() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var btn = $("btnVoice");
    if (!SR) { btn.style.display = "none"; return; }
    recog = new SR();
    recog.continuous = true; recog.interimResults = false; recog.lang = "en-US";
    recog.onresult = function (e) {
      var said = e.results[e.results.length - 1][0].transcript.toLowerCase();
      if (/\bnext\b|forward/.test(said)) { stop(); step(1); flashVoice("next"); }
      else if (/\bback\b|previous|prev/.test(said)) { stop(); step(-1); flashVoice("back"); }
      else if (/\bplay\b|start|go\b/.test(said)) { play(); flashVoice("play"); }
      else if (/\bstop\b|pause|halt/.test(said)) { stop(); flashVoice("stop"); }
    };
    recog.onend = function () { if (listening) try { recog.start(); } catch (e) {} };
    recog.onerror = function () {};
    btn.addEventListener("click", function () {
      listening = !listening;
      btn.classList.toggle("is-listening", listening);
      if (listening) { A.ensure(); try { recog.start(); } catch (e) {} $("voiceStatus").textContent = "listening… say next / back / play / stop"; }
      else { try { recog.stop(); } catch (e) {} $("voiceStatus").textContent = ""; }
    });
  }
  var flashT = null;
  function flashVoice(word) {
    $("voiceStatus").textContent = "“" + word + "”";
    if (flashT) clearTimeout(flashT);
    flashT = setTimeout(function () { if (listening) $("voiceStatus").textContent = "listening…"; }, 1200);
  }

  function redraw() {
    if (state.tab === "trainer") updateTrainer(false);
    else if (state.tab === "explorer") updateExplorer(false);
  }

  function init() {
    // trainer controls
    fillSelect($("selProg"), T.PROGRESSIONS.map(function (p) { return { value: p.id, label: p.name }; }).concat([{ value: "__custom__", label: "★ Custom loop" }]), state.progId);
    fillSelect($("selKey"), keyOptionsForProg(state.progId), state.key);
    T.STRING_SETS.forEach(function (s) { var o = document.createElement("option"); o.value = s.id; o.textContent = s.label; $("selSet").appendChild(o); });

    // explorer
    T.STRING_SETS.forEach(function (s) { var o = document.createElement("option"); o.value = s.id; o.textContent = s.label; $("expSet").appendChild(o); });
    buildNoteGrid();

    // custom key
    fillSelect($("customKey"), T.KEYS.map(function (k) { return { value: k, label: k + " major" }; }), state.custom.key);

    // capo
    var capoOpts = [{ value: 0, label: "No capo" }];
    for (var c = 1; c <= 7; c++) capoOpts.push({ value: c, label: "Fret " + c });
    fillSelect($("selCapo"), capoOpts, state.capo);

    // trainer events
    $("selProg").addEventListener("change", function (e) {
      state.progId = e.target.value; state.stepIndex = 0; state.lastCenter = null;
      if (state.progId !== "__custom__") {
        state.key = (T.PROGRESSIONS.filter(function (p) { return p.id === state.progId; })[0]).defaultKey;
        fillSelect($("selKey"), keyOptionsForProg(state.progId), state.key);
        $("selKey").disabled = false;
      } else { $("selKey").disabled = true; }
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
    $("btnAllTriads").addEventListener("click", function () {
      var prog = getProg(); var chord = prog.chords[state.stepIndex];
      state.expRoot = chord.pc; state.expQuality = chord.quality; state.expSet = "all"; state.expInv = "all"; state.expSelected = 0;
      $("expSet").value = "all"; $("expInv").value = "all";
      document.querySelectorAll("#expQualToggle button").forEach(function (b) { b.classList.toggle("is-active", b.dataset.q === chord.quality); });
      buildNoteGrid(); setTab("explorer");
      document.querySelector('.tab[data-tab="explorer"]').classList.add("is-active");
    });

    // explorer events
    document.querySelectorAll("#expQualToggle button").forEach(function (b) {
      b.addEventListener("click", function () {
        state.expQuality = b.dataset.q; state.expSelected = 0;
        document.querySelectorAll("#expQualToggle button").forEach(function (x) { x.classList.toggle("is-active", x === b); });
        buildNoteGrid(); updateExplorer(false);
      });
    });
    $("expSet").addEventListener("change", function (e) { state.expSet = e.target.value; state.expSelected = 0; updateExplorer(false); });
    $("expInv").addEventListener("change", function (e) { state.expInv = e.target.value; state.expSelected = 0; updateExplorer(false); });
    $("expStepPrev").addEventListener("click", function () { expStep(-1); });
    $("expStepNext").addEventListener("click", function () { expStep(1); });

    // custom events
    $("customKey").addEventListener("change", function (e) { state.custom.key = e.target.value; renderCustom(); });
    $("btnPracticeCustom").addEventListener("click", function () {
      if (!state.custom.chords || !state.custom.chords.length) return;
      state.progId = "__custom__"; state.stepIndex = 0; state.lastCenter = null;
      $("selProg").value = "__custom__"; $("selKey").disabled = true;
      setTab("trainer");
      document.querySelectorAll(".tab").forEach(function (b) { b.classList.toggle("is-active", b.dataset.tab === "trainer"); });
    });

    // settings
    $("selCapo").addEventListener("change", function (e) { state.capo = +e.target.value; state.lastCenter = null; redraw(); });
    $("winStart").addEventListener("input", function (e) { state.winStart = +e.target.value; $("winStartVal").textContent = state.winStart; state.lastCenter = null; redraw(); });
    $("winLen").addEventListener("input", function (e) { state.winLen = +e.target.value; $("winLenVal").textContent = state.winLen; state.lastCenter = null; redraw(); });

    // tabs
    document.querySelectorAll(".tab").forEach(function (b) { b.addEventListener("click", function () { setTab(b.dataset.tab); }); });

    // keyboard
    document.addEventListener("keydown", function (e) {
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      if (state.tab === "trainer") {
        if (e.code === "Space") { e.preventDefault(); togglePlay(); }
        else if (e.code === "ArrowRight") { stop(); step(1); }
        else if (e.code === "ArrowLeft") { stop(); step(-1); }
      } else if (state.tab === "explorer") {
        if (e.code === "ArrowRight") expStep(1);
        else if (e.code === "ArrowLeft") expStep(-1);
      }
    });

    initVoice();
    updateTrainer(false);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
