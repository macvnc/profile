/*
 * app.js — UI, fretboard rendering, transport, quiz, persistence and voice
 * control for the Guitar Triad Trainer.
 */
(function () {
  "use strict";
  var T = window.Theory;
  var A = window.Audio2;

  var ROLE_COLOR = ["#d3862f", "#3e8f7c", "#4a6ea6"]; // R, 3, 5
  var LS_STATE = "gtt_state_v1", LS_LOOPS = "gtt_loops_v1";

  var state = {
    tab: "trainer",
    progId: "pop", key: "C", stepIndex: 0,
    playing: false, bpm: 90, beatsPerChord: 2,
    setId: "auto", invMode: "auto",
    metronome: false, arpeggio: true, labels: true, showNext: true,
    lastCenter: null, currentVoicing: null,
    expRoot: 0, expQuality: "maj", expSet: "all", expInv: "all", expVoicings: [], expSelected: 0,
    custom: { key: "C", chords: null },
    capo: 0, winStart: 0, winLen: 15,
    tuningId: "standard", handed: "right",
    quiz: { root: 0, quality: "maj", voicing: null, testInv: false, streak: 0, best: 0, total: 0, correct: 0, answered: false }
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
  function randInt(n) { return Math.floor(Math.random() * n); }

  // ---- persistence ---------------------------------------------------------
  function saveState() {
    try {
      var s = {
        progId: state.progId, key: state.key, setId: state.setId, invMode: state.invMode,
        bpm: state.bpm, beatsPerChord: state.beatsPerChord,
        metronome: state.metronome, arpeggio: state.arpeggio, labels: state.labels, showNext: state.showNext,
        capo: state.capo, winStart: state.winStart, winLen: state.winLen,
        tuningId: state.tuningId, handed: state.handed,
        expRoot: state.expRoot, expQuality: state.expQuality, expSet: state.expSet, expInv: state.expInv,
        custom: state.custom, quizBest: state.quiz.best, quizTestInv: state.quiz.testInv
      };
      localStorage.setItem(LS_STATE, JSON.stringify(s));
    } catch (e) {}
  }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(LS_STATE) || "null");
      if (s) applyStateObj(s);
    } catch (e) {}
  }
  function applyStateObj(s) {
    ["progId", "key", "setId", "invMode", "bpm", "beatsPerChord", "metronome", "arpeggio",
     "labels", "showNext", "capo", "winStart", "winLen", "tuningId", "handed",
     "expRoot", "expQuality", "expSet", "expInv"].forEach(function (k) {
      if (s[k] != null) state[k] = s[k];
    });
    if (s.custom) state.custom = s.custom;
    if (s.quizBest != null) state.quiz.best = s.quizBest;
    if (s.quizTestInv != null) state.quiz.testInv = s.quizTestInv;
  }
  function loadLoops() { try { return JSON.parse(localStorage.getItem(LS_LOOPS) || "[]"); } catch (e) { return []; } }
  function saveLoops(list) { try { localStorage.setItem(LS_LOOPS, JSON.stringify(list)); } catch (e) {} }

  // ---- share links ---------------------------------------------------------
  function buildShareHash() {
    var o = {
      p: state.progId, k: state.key, t: state.tuningId, h: state.handed,
      st: [state.bpm, state.beatsPerChord, state.setId, state.invMode, state.capo, state.winStart, state.winLen],
      e: [state.expRoot, state.expQuality, state.expSet, state.expInv]
    };
    if (state.progId === "__custom__" && state.custom.chords) {
      o.c = { k: state.custom.key, ch: state.custom.chords.map(function (c) { return [c.pc, c.quality]; }) };
    }
    return "#s=" + btoa(unescape(encodeURIComponent(JSON.stringify(o))));
  }
  function applyHash() {
    var m = /[#&]s=([^&]+)/.exec(location.hash || "");
    if (!m) return false;
    try {
      var o = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
      if (o.p) state.progId = o.p;
      if (o.k) state.key = o.k;
      if (o.t) state.tuningId = o.t;
      if (o.h) state.handed = o.h;
      if (o.st) { state.bpm = o.st[0]; state.beatsPerChord = o.st[1]; state.setId = o.st[2]; state.invMode = o.st[3]; state.capo = o.st[4]; state.winStart = o.st[5]; state.winLen = o.st[6]; }
      if (o.e) { state.expRoot = o.e[0]; state.expQuality = o.e[1]; state.expSet = o.e[2]; state.expInv = o.e[3]; }
      if (o.c) { state.custom = { key: o.c.k, chords: o.c.ch.map(function (a) { return { pc: a[0], quality: a[1] }; }) }; }
      return true;
    } catch (e) { return false; }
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
  function centroid(v) {
    var sx = 0, sy = 0;
    v.notes.forEach(function (n) { sx += n.fret; sy += n.string; });
    return { fret: sx / 3, string: sy / 3 };
  }

  // opts: { selectedIdx, onPick, watermark, ghost, hideLabels }
  function renderFretboard(svg, voicings, opts) {
    opts = opts || {};
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var LEFT = state.handed === "left";
    var MX = function (x) { return LEFT ? GEO.W - x : x; };
    var RX = function (x, w) { return LEFT ? GEO.W - x - w : x; };
    var useFlats = currentUseFlats();
    var winA = state.winStart, winB = Math.min(FRETS, state.winStart + state.winLen);
    var top = stringY(0), bot = stringY(5);
    var boardW = GEO.W - GEO.padL - GEO.padR + 4;

    svg.appendChild(svgEl("rect", { x: RX(GEO.padL - 2, boardW), y: top - 12, width: boardW, height: (bot - top) + 24, rx: 8, fill: "#fdfcf8", stroke: "#e3ddce", "stroke-width": 1 }));

    if (opts.watermark) {
      var wm = svgEl("text", { x: MX((GEO.padL + fretLineX(FRETS)) / 2), y: (top + bot) / 2 + 6, class: "watermark" });
      wm.textContent = opts.watermark; svg.appendChild(wm);
    }

    for (var f = 1; f <= FRETS; f++) {
      if (f <= winA || f > winB) {
        svg.appendChild(svgEl("rect", { x: RX(fretLineX(f - 1), fretW()), y: top - 12, width: fretW(), height: (bot - top) + 24, fill: "rgba(150,140,115,.10)" }));
      }
    }

    var midY = (stringY(2) + stringY(3)) / 2;
    Object.keys(INLAYS).forEach(function (fk) {
      var fn = +fk; if (fn > FRETS) return; var cx = MX(noteX(fn));
      if (INLAYS[fn] === 2) {
        svg.appendChild(svgEl("circle", { cx: cx, cy: stringY(1), r: 4, fill: "#e0d8c4" }));
        svg.appendChild(svgEl("circle", { cx: cx, cy: stringY(4), r: 4, fill: "#e0d8c4" }));
      } else svg.appendChild(svgEl("circle", { cx: cx, cy: midY, r: 4, fill: "#e0d8c4" }));
    });

    for (var i = 0; i <= FRETS; i++) {
      var isNut = i === 0;
      svg.appendChild(svgEl("line", { x1: MX(fretLineX(i)), y1: top, x2: MX(fretLineX(i)), y2: bot, stroke: isNut ? "#2c2a24" : "#cfc7b4", "stroke-width": isNut ? 4 : 1.5, "stroke-linecap": "round" }));
    }
    var openL = svgEl("text", { x: MX(noteX(0)), y: GEO.padT - 18, class: "open-lbl" }); openL.textContent = "OPEN"; svg.appendChild(openL);
    for (var n = 1; n <= FRETS; n++) { var t = svgEl("text", { x: MX(noteX(n)), y: GEO.padT - 18, class: "fret-num" }); t.textContent = n; svg.appendChild(t); }

    if (state.capo > 0 && state.capo <= FRETS) {
      svg.appendChild(svgEl("rect", { x: RX(fretLineX(state.capo) - 3.5, 7), y: top - 6, width: 7, height: (bot - top) + 12, rx: 3, fill: "#d3862f", opacity: 0.9 }));
    }

    for (var s = 0; s < 6; s++) {
      svg.appendChild(svgEl("line", { x1: MX(GEO.padL), y1: stringY(s), x2: MX(fretLineX(FRETS)), y2: stringY(s), stroke: "#b7ad97", "stroke-width": 0.8 + s * 0.32 }));
      svg.appendChild(svgEl("circle", { cx: MX(22), cy: stringY(s), r: 11, class: "string-open-circle", "stroke-width": 1 }));
      var lab = svgEl("text", { x: MX(22), y: stringY(s), class: "string-label" }); lab.textContent = T.STRINGS[s].label; svg.appendChild(lab);
    }

    // interactive position hotspots (transparent; sit under the note dots)
    function bindPos(elm, s, f) {
      var pc = T.mod12(T.STRINGS[s].open + f);
      if (opts.onPosEnter) elm.addEventListener("mouseenter", function () { opts.onPosEnter(pc, s, f, elm); });
      if (opts.onPosLeave) elm.addEventListener("mouseleave", function () { opts.onPosLeave(); });
      if (opts.onPosClick) elm.addEventListener("click", function () { opts.onPosClick(pc, s, f, elm); });
    }
    if (opts.onPosEnter || opts.onPosClick) {
      for (var hs = 0; hs < 6; hs++) {
        for (var hf = 0; hf <= FRETS; hf++) {
          var hx = hf === 0 ? RX(GEO.padL - fretW(), fretW()) : RX(fretLineX(hf - 1), fretW());
          var rect = svgEl("rect", { x: hx, y: stringY(hs) - stringGap() / 2, width: fretW(), height: stringGap(), fill: "transparent", style: "cursor:pointer" });
          bindPos(rect, hs, hf);
          svg.appendChild(rect);
        }
      }
    }

    // ghost (next) shape + connector
    if (opts.ghost && voicings[0]) {
      var a = centroid(voicings[0]), b = centroid(opts.ghost);
      var ax = MX(noteX(Math.max(0.5, a.fret))), ay = stringY(a.string);
      var bx = MX(noteX(Math.max(0.5, b.fret))), by = stringY(b.string);
      var my = Math.min(ay, by) - 26;
      svg.appendChild(svgEl("path", { d: "M" + ax + "," + ay + " Q" + ((ax + bx) / 2) + "," + my + " " + bx + "," + by, fill: "none", stroke: "#4a6ea6", "stroke-width": 1.5, "stroke-dasharray": "4 4", opacity: 0.7 }));
      opts.ghost.notes.forEach(function (note) {
        var cx = MX(noteX(note.fret)), cy = stringY(note.string);
        svg.appendChild(svgEl("circle", { cx: cx, cy: cy, r: 12, fill: "#fdfcf8", stroke: ROLE_COLOR[note.role], "stroke-width": 2, "stroke-dasharray": "3 3", opacity: 0.85 }));
      });
    }

    (voicings || []).forEach(function (v, vi) {
      var active = opts.selectedIdx == null || vi === opts.selectedIdx;
      v.notes.forEach(function (note) {
        var cx = MX(noteX(note.fret)), cy = stringY(note.string);
        var g = svgEl("g", { style: opts.onPick ? "cursor:pointer" : "", opacity: active ? 1 : 0.28 });
        g.appendChild(svgEl("circle", { cx: cx, cy: cy, r: active ? 14 : 12, fill: ROLE_COLOR[note.role], stroke: "#fdfcf8", "stroke-width": 2 }));
        if (!opts.hideLabels) {
          var label = state.labels ? T.pcName(note.pc, useFlats) : T.TONE_LABELS[note.role];
          var tx = svgEl("text", { x: cx, y: cy, class: "dot-label" }); tx.textContent = label; g.appendChild(tx);
        }
        if (opts.onPick || opts.onPosClick) g.addEventListener("click", function () { if (opts.onPick) opts.onPick(vi); if (opts.onPosClick) opts.onPosClick(note.pc, note.string, note.fret, g); });
        if (opts.onPosEnter) g.addEventListener("mouseenter", function () { opts.onPosEnter(note.pc, note.string, note.fret, g); });
        if (opts.onPosLeave) g.addEventListener("mouseleave", function () { opts.onPosLeave(); });
        svg.appendChild(g);
      });
    });
  }

  // ---- position → triad suggestions ---------------------------------------
  var tipEl = null;
  function getTip() { if (!tipEl) { tipEl = el("div", { class: "pos-tip" }); document.body.appendChild(tipEl); } return tipEl; }
  function posLabel(s, f) { return T.STRINGS[s].label + " string · " + (f === 0 ? "open" : "fret " + f); }
  function roleLines(pc) {
    var flats = currentUseFlats();
    var list = T.triadsContaining(pc, ["maj", "min"]);
    var labels = ["Root of", "3rd of", "5th of"];
    return [0, 1, 2].map(function (role) {
      var names = list.filter(function (t) { return t.role === role; }).map(function (t) { return T.chordDisplayName(t.rootPc, t.quality, t.quality === "min" || flats); });
      return '<div class="tip-role"><b>' + labels[role] + '</b> ' + names.join(", ") + "</div>";
    }).join("");
  }
  function showTip(pc, s, f, elm) {
    var tip = getTip();
    tip.innerHTML = '<div class="tip-note">' + T.pcName(pc, currentUseFlats()) + "</div>" + roleLines(pc);
    var r = elm.getBoundingClientRect();
    var x = Math.max(90, Math.min(window.innerWidth - 90, r.left + r.width / 2));
    tip.style.left = x + "px";
    tip.style.top = r.top + "px";
    tip.style.transform = "translate(-50%, calc(-100% - 10px))";
    tip.classList.add("show");
  }
  function hideTip() { if (tipEl) tipEl.classList.remove("show"); }

  function suggestForNote(pc, s, f) {
    var flats = currentUseFlats();
    $("suggestNote").innerHTML = "The note at <b>" + posLabel(s, f) + "</b> is <b>" + T.pcName(pc, flats) + "</b> — it belongs to:";
    var chips = $("suggestChips"); chips.innerHTML = "";
    var list = T.triadsContaining(pc, ["maj", "min"]);
    [{ r: 0, lbl: "as root", cls: "role-r" }, { r: 1, lbl: "as 3rd", cls: "role-3" }, { r: 2, lbl: "as 5th", cls: "role-5" }].forEach(function (role) {
      var group = el("div", { class: "suggest-group" });
      group.appendChild(el("span", { class: "suggest-role", html: role.lbl }));
      list.filter(function (t) { return t.role === role.r; }).forEach(function (t) {
        var b = el("button", { class: "suggest-chip " + role.cls });
        b.textContent = T.chordDisplayName(t.rootPc, t.quality, t.quality === "min" || flats);
        b.addEventListener("click", function () { loadSuggested(t.rootPc, t.quality, s, f); });
        group.appendChild(b);
      });
      chips.appendChild(group);
    });
  }
  function loadSuggested(rootPc, quality, s, f) {
    state.expRoot = rootPc; state.expQuality = quality; state.expSet = "all"; state.expInv = "all"; state.expSelected = 0;
    $("expSet").value = "all"; $("expInv").value = "all";
    document.querySelectorAll("#expQualToggle button").forEach(function (b) { b.classList.toggle("is-active", b.dataset.q === quality); });
    buildNoteGrid(); updateExplorer(false);
    var idx = -1;
    for (var i = 0; i < state.expVoicings.length; i++) {
      if (state.expVoicings[i].notes.some(function (n) { return n.string === s && n.fret === f; })) { idx = i; break; }
    }
    if (idx >= 0) state.expSelected = idx;
    updateExplorer(true);
  }
  var posHandlers = {
    onPosEnter: function (pc, s, f, elm) { showTip(pc, s, f, elm); },
    onPosLeave: hideTip,
    onPosClick: function (pc, s, f) { hideTip(); suggestForNote(pc, s, f); }
  };

  // ---- shared helpers ------------------------------------------------------
  function currentUseFlats() {
    if (state.tab === "explorer") return T.isFlatKey(T.pcName(state.expRoot, true));
    if (state.tab === "quiz") return state.quiz.quality === "min" || state.quiz.quality === "dim";
    var p = getProg(); return p ? p.useFlats : false;
  }
  function windowOpts() { return { minFret: state.capo, maxFret: FRETS }; }
  function inWindow(v) {
    var a = state.winStart, b = state.winStart + state.winLen;
    return v.minFret >= Math.max(a, state.capo) && v.maxFret <= b;
  }

  // ---- progression resolution ----------------------------------------------
  function defaultCustom() {
    return T.buildProgression("pop", "C").chords.map(function (c) { return { pc: c.pc, quality: c.quality }; });
  }
  function getProg() {
    if (state.progId === "__custom__") {
      if (!state.custom.chords) state.custom.chords = defaultCustom();
      var useFlats = T.isFlatKey(state.custom.key);
      return {
        id: "__custom__", name: "Custom loop", useFlats: useFlats,
        chords: state.custom.chords.map(function (c) { return { pc: c.pc, quality: c.quality, name: T.chordDisplayName(c.pc, c.quality, useFlats), degree: "" }; })
      };
    }
    return T.buildProgression(state.progId, state.key);
  }

  // ---- trainer -------------------------------------------------------------
  function candidateVoicings(chord) {
    var sets = state.setId === "auto" ? T.STRING_SETS : T.STRING_SETS.filter(function (s) { return s.id === state.setId; });
    var invs = state.invMode === "auto" ? [0, 1, 2] : [parseInt(state.invMode, 10)];
    var cands = [];
    sets.forEach(function (set) {
      T.voicingsOnSet(chord.pc, chord.quality, set, windowOpts()).forEach(function (v) {
        if (invs.indexOf(v.inversion) !== -1 && v.minFret >= state.capo) cands.push(v);
      });
    });
    return cands;
  }
  function nearestFrom(cands, center) {
    var pool = cands.filter(inWindow); if (!pool.length) pool = cands;
    if (!pool.length) return null;
    pool.sort(function (a, b) { return Math.abs((a.minFret + a.maxFret) / 2 - center) - Math.abs((b.minFret + b.maxFret) / 2 - center); });
    return pool[0];
  }
  function chooseVoicing(chord) {
    var target = state.lastCenter != null ? state.lastCenter : (state.winLen >= FRETS ? 5 : state.winStart + state.winLen / 2);
    return nearestFrom(candidateVoicings(chord), target);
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
    var nv = next ? nearestFrom(candidateVoicings(next), v ? (v.minFret + v.maxFret) / 2 : 5) : null;

    $("nnCurrent").textContent = chord.name;
    $("nnCurrentInv").textContent = v ? T.INVERSIONS[v.inversion].name.toLowerCase() : "no shape in window";
    $("nnNext").textContent = next ? next.name : "—";
    $("nnNextInv").textContent = nv ? T.INVERSIONS[nv.inversion].name.toLowerCase() : " ";

    if (v) {
      var set = T.STRING_SETS.filter(function (s) { return s.id === v.set; })[0];
      $("trainerShapeInfo").innerHTML = "<b>" + T.INVERSIONS[v.inversion].name + "</b> · " + set.label + " · frets " + v.minFret + "–" + v.maxFret;
    } else $("trainerShapeInfo").innerHTML = "No shape for these settings inside the practice window — widen the window or change the string set.";

    renderFretboard($("fbTrainer"), v ? [v] : [], {
      selectedIdx: 0, watermark: T.pcName(chord.pc, prog.useFlats),
      ghost: (state.showNext && nv && v && nv !== v) ? nv : null,
      onPosEnter: posHandlers.onPosEnter, onPosLeave: posHandlers.onPosLeave
    });
    renderProgStrip();
    if (playSound && v) playVoicing(v);
    saveState();
  }

  function renderProgStrip() {
    var prog = getProg();
    var strip = $("progStrip"); strip.innerHTML = "";
    prog.chords.forEach(function (c, i) {
      if (i > 0) strip.appendChild(el("span", { class: "prog-sep", html: "–" }));
      var cls = "prog-chord" + (i === state.stepIndex ? " is-current" : "") + (i === (state.stepIndex + 1) % prog.chords.length ? " is-next" : "");
      var card = el("div", { class: cls });
      card.appendChild(el("div", { class: "pc-name", html: c.name }));
      if (c.degree) card.appendChild(el("div", { class: "pc-deg", html: c.degree }));
      card.addEventListener("click", function () { stop(); state.stepIndex = i; state.lastCenter = null; updateTrainer(true); });
      strip.appendChild(card);
    });
  }

  function playVoicing(v) { A.playChord(v.notes.map(function (n) { return n.midi; }), { arpeggio: state.arpeggio }); }
  function step(delta) { var prog = getProg(); state.stepIndex = (state.stepIndex + delta + prog.chords.length) % prog.chords.length; updateTrainer(true); }

  function beatMs() { return 60000 / state.bpm; }
  function tick() {
    if (!state.playing) return;
    var chordStart = (beatIndex % state.beatsPerChord) === 0;
    if (chordStart) updateTrainer(true);
    if (state.metronome) A.metronome(A.now() + 0.001, chordStart);
    beatIndex++;
    if (beatIndex % state.beatsPerChord === 0) { var prog = getProg(); state.stepIndex = (state.stepIndex + 1) % prog.chords.length; }
    timer = setTimeout(tick, beatMs());
  }
  function play() { if (state.playing) return; A.ensure(); state.playing = true; beatIndex = 0; $("btnPlay").textContent = "⏸"; tick(); }
  function stop() { state.playing = false; if (timer) clearTimeout(timer); timer = null; $("btnPlay").textContent = "▶"; }
  function togglePlay() { state.playing ? stop() : play(); }

  // ---- explorer ------------------------------------------------------------
  function updateExplorer(playSel) {
    var all = T.canonicalVoicings(state.expRoot, state.expQuality, { minFret: state.capo, maxFret: FRETS }).filter(function (v) {
      if (state.expSet !== "all" && v.set !== state.expSet) return false;
      if (state.expInv !== "all" && v.inversion !== parseInt(state.expInv, 10)) return false;
      return true;
    });
    state.expVoicings = all;
    if (state.expSelected >= all.length) state.expSelected = 0;
    if (state.expSelected < 0) state.expSelected = all.length - 1;
    var useFlats = currentUseFlats();
    $("expTitle").textContent = T.pcName(state.expRoot, useFlats) + " " + T.QUALITIES[state.expQuality].name;
    $("expSub").textContent = all.length + (all.length === 1 ? " shape" : " shapes") + " across the neck";
    var sel = all[state.expSelected];
    $("expShapeNo").textContent = all.length ? "Shape " + (state.expSelected + 1) + " of " + all.length : "No shapes";
    $("expShapeInv").textContent = sel ? T.INVERSIONS[sel.inversion].name.toLowerCase() : " ";

    function pick(idx) {
      state.expSelected = idx;
      renderFretboard($("fbExplorer"), state.expVoicings, expOpts(idx, pick));
      $("expShapeNo").textContent = "Shape " + (idx + 1) + " of " + state.expVoicings.length;
      $("expShapeInv").textContent = T.INVERSIONS[state.expVoicings[idx].inversion].name.toLowerCase();
      if (state.expVoicings[idx]) playVoicing(state.expVoicings[idx]);
    }
    function expOpts(idx, cb) {
      var o = { selectedIdx: idx, onPick: cb, watermark: T.pcName(state.expRoot, useFlats) };
      o.onPosEnter = posHandlers.onPosEnter; o.onPosLeave = posHandlers.onPosLeave; o.onPosClick = posHandlers.onPosClick;
      return o;
    }
    renderFretboard($("fbExplorer"), all, expOpts(state.expSelected, all.length ? pick : null));
    if (playSel && sel) playVoicing(sel);
    saveState();
  }
  function expStep(delta) { if (!state.expVoicings.length) return; state.expSelected = (state.expSelected + delta + state.expVoicings.length) % state.expVoicings.length; updateExplorer(true); }

  // ---- custom builder ------------------------------------------------------
  function renderCustom() {
    if (!state.custom.chords) state.custom.chords = defaultCustom();
    var useFlats = T.isFlatKey(state.custom.key);
    var wrap = $("customSlots"); wrap.innerHTML = "";
    state.custom.chords.forEach(function (c, i) {
      var slot = el("div", { class: "slot" });
      slot.appendChild(el("span", { class: "slot-no", html: String(i + 1) }));
      var x = el("button", { class: "slot-x", title: "Remove" }); x.textContent = "×";
      x.addEventListener("click", function () { state.custom.chords.splice(i, 1); renderCustom(); saveState(); });
      slot.appendChild(x);
      slot.appendChild(el("div", { class: "slot-name", html: T.chordDisplayName(c.pc, c.quality, useFlats) }));
      wrap.appendChild(slot);
    });
    if (state.custom.chords.length < 12) {
      var add = el("div", { class: "slot add", title: "Add the tonic" }); add.textContent = "+";
      add.addEventListener("click", function () { var d = T.diatonicChords(state.custom.key)[0]; state.custom.chords.push({ pc: d.pc, quality: d.quality }); renderCustom(); saveState(); });
      wrap.appendChild(add);
    }
    var pal = $("diatonicPalette"); pal.innerHTML = "";
    T.diatonicChords(state.custom.key).forEach(function (d) {
      var b = el("button", { class: "palette-btn" });
      b.appendChild(el("span", { class: "pb-name", html: d.name }));
      b.appendChild(el("span", { class: "pb-deg", html: d.degree }));
      b.addEventListener("click", function () { if (state.custom.chords.length >= 12) return; state.custom.chords.push({ pc: d.pc, quality: d.quality }); renderCustom(); saveState(); });
      pal.appendChild(b);
    });
    renderSavedList();
  }
  function renderSavedList() {
    var list = $("savedList"); list.innerHTML = "";
    var loops = loadLoops();
    if (!loops.length) { list.appendChild(el("p", { class: "hint", html: "No saved loops yet — build one above and hit “Save current”." })); return; }
    loops.forEach(function (loop, i) {
      var useFlats = T.isFlatKey(loop.key);
      var names = loop.chords.map(function (c) { return T.chordDisplayName(c.pc, c.quality, useFlats); }).join(" – ");
      var row = el("div", { class: "saved-row" });
      var info = el("div", { class: "saved-info" });
      info.appendChild(el("div", { class: "saved-name", html: loop.name }));
      info.appendChild(el("div", { class: "saved-chords", html: names }));
      row.appendChild(info);
      var loadB = el("button", { class: "mini-btn", html: "Load" });
      loadB.addEventListener("click", function () {
        state.custom = { key: loop.key, chords: loop.chords.map(function (c) { return { pc: c.pc, quality: c.quality }; }) };
        $("customKey").value = loop.key; renderCustom(); saveState();
      });
      var delB = el("button", { class: "mini-btn danger", html: "Delete" });
      delB.addEventListener("click", function () { var l = loadLoops(); l.splice(i, 1); saveLoops(l); renderSavedList(); });
      row.appendChild(loadB); row.appendChild(delB);
      list.appendChild(row);
    });
  }

  // ---- quiz ----------------------------------------------------------------
  var QUIZ_QUALS = ["maj", "min", "maj", "min", "dim"];
  function newQuiz() {
    var q = state.quiz; q.answered = false;
    q.root = randInt(12);
    q.quality = QUIZ_QUALS[randInt(QUIZ_QUALS.length)];
    var shapes = T.canonicalVoicings(q.root, q.quality, { minFret: 0, maxFret: FRETS });
    if (!shapes.length) { return newQuiz(); }
    q.voicing = shapes[randInt(shapes.length)];
    renderFretboard($("fbQuiz"), [q.voicing], { selectedIdx: 0, hideLabels: true });
    A.ensure(); playVoicing(q.voicing);
    $("quizFeedback").innerHTML = "&nbsp;";
    var choices = $("quizChoices"); choices.innerHTML = "";
    var useFlats = q.quality === "min" || q.quality === "dim";
    var correctName = T.chordDisplayName(q.root, q.quality, useFlats);

    if (q.testInv) {
      $("quizPrompt").textContent = "This is " + correctName + " — which inversion?";
      [0, 1, 2].forEach(function (inv) {
        var b = el("button", { class: "choice" }); b.textContent = T.INVERSIONS[inv].name;
        b.addEventListener("click", function () { answerQuiz(inv === q.voicing.inversion, b, choices, T.INVERSIONS[q.voicing.inversion].name); });
        choices.appendChild(b);
      });
    } else {
      $("quizPrompt").textContent = "What triad is this?";
      var opts = [correctName]; var guard = 0;
      while (opts.length < 4 && guard++ < 100) {
        var r = randInt(12), ql = QUIZ_QUALS[randInt(QUIZ_QUALS.length)];
        var nm = T.chordDisplayName(r, ql, ql === "min" || ql === "dim");
        if (opts.indexOf(nm) === -1) opts.push(nm);
      }
      for (var j = opts.length - 1; j > 0; j--) { var kk = randInt(j + 1); var tmp = opts[j]; opts[j] = opts[kk]; opts[kk] = tmp; }
      opts.forEach(function (nm) {
        var b = el("button", { class: "choice" }); b.textContent = nm;
        b.addEventListener("click", function () { answerQuiz(nm === correctName, b, choices, correctName); });
        choices.appendChild(b);
      });
    }
  }
  function answerQuiz(correct, btn, choices, correctLabel) {
    var q = state.quiz; if (q.answered) return; q.answered = true;
    q.total++; if (correct) { q.correct++; q.streak++; if (q.streak > q.best) q.best = q.streak; } else q.streak = 0;
    Array.prototype.forEach.call(choices.children, function (b) {
      b.disabled = true;
      if (b === btn) b.classList.add(correct ? "right" : "wrong");
      if (!correct && b.textContent === correctLabel) b.classList.add("right");
    });
    var useFlats = q.quality === "min" || q.quality === "dim";
    var set = T.STRING_SETS.filter(function (s) { return s.id === q.voicing.set; })[0];
    $("quizFeedback").innerHTML = (correct ? "<b class='ok'>Correct!</b> " : "<b class='no'>Not quite.</b> ") +
      T.chordDisplayName(q.root, q.quality, useFlats) + " · " + T.INVERSIONS[q.voicing.inversion].name + " · " + set.label.replace(/ \(.*\)/, "");
    renderFretboard($("fbQuiz"), [q.voicing], { selectedIdx: 0, watermark: T.pcName(q.root, useFlats) });
    updateQuizScore(); saveState();
    setTimeout(function () { if (state.tab === "quiz") newQuiz(); }, 1400);
  }
  function updateQuizScore() {
    var q = state.quiz;
    $("qStreak").textContent = q.streak; $("qBest").textContent = q.best;
    $("qAcc").textContent = q.total ? Math.round(q.correct / q.total * 100) + "%" : "—";
  }

  // ---- tabs ----------------------------------------------------------------
  function setTab(tab) {
    state.tab = tab; stop();
    document.querySelectorAll(".tab").forEach(function (b) { b.classList.toggle("is-active", b.dataset.tab === tab); });
    $("panel-trainer").classList.toggle("is-hidden", tab !== "trainer");
    $("panel-explorer").classList.toggle("is-hidden", tab !== "explorer");
    $("panel-custom").classList.toggle("is-hidden", tab !== "custom");
    $("panel-quiz").classList.toggle("is-hidden", tab !== "quiz");
    $("panel-trainer").nextElementSibling.classList.toggle("is-hidden", tab !== "trainer"); // controls-card
    if (tab === "trainer") { state.lastCenter = null; updateTrainer(false); }
    else if (tab === "explorer") updateExplorer(false);
    else if (tab === "custom") renderCustom();
    else if (tab === "quiz") { updateQuizScore(); newQuiz(); }
  }

  // ---- init ----------------------------------------------------------------
  function fillSelect(sel, items, value) {
    sel.innerHTML = "";
    items.forEach(function (it) { var o = document.createElement("option"); o.value = it.value; o.textContent = it.label; if (String(it.value) === String(value)) o.selected = true; sel.appendChild(o); });
  }
  function keyOptionsForProg(progId) {
    var prog = T.PROGRESSIONS.filter(function (p) { return p.id === progId; })[0];
    return (prog && prog.mode === "minor" ? T.MINOR_KEYS : T.KEYS).map(function (k) { return { value: k, label: k }; });
  }
  function buildNoteGrid() {
    var grid = $("noteGrid"); grid.innerHTML = "";
    for (var pc = 0; pc < 12; pc++) {
      (function (pc) {
        var flat = state.expQuality === "min" || state.expQuality === "dim";
        var b = el("button", { class: "note-btn" + (pc === state.expRoot ? " is-active" : "") });
        b.textContent = T.pcName(pc, flat);
        b.addEventListener("click", function () { state.expRoot = pc; state.expSelected = 0; buildNoteGrid(); updateExplorer(false); });
        grid.appendChild(b);
      })(pc);
    }
  }

  function initVoice() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var btn = $("btnVoice");
    if (!SR) { btn.style.display = "none"; return; }
    recog = new SR(); recog.continuous = true; recog.interimResults = false; recog.lang = "en-US";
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
      listening = !listening; btn.classList.toggle("is-listening", listening);
      if (listening) { A.ensure(); try { recog.start(); } catch (e) {} $("voiceStatus").textContent = "listening… say next / back / play / stop"; }
      else { try { recog.stop(); } catch (e) {} $("voiceStatus").textContent = ""; }
    });
  }
  var flashT = null;
  function flashVoice(word) { $("voiceStatus").textContent = "“" + word + "”"; if (flashT) clearTimeout(flashT); flashT = setTimeout(function () { if (listening) $("voiceStatus").textContent = "listening…"; }, 1200); }

  function redraw() { if (state.tab === "trainer") updateTrainer(false); else if (state.tab === "explorer") updateExplorer(false); else if (state.tab === "quiz") { /* keep current */ } }

  function syncControls() {
    $("selProg").value = state.progId; $("selKey").value = state.key; $("selKey").disabled = state.progId === "__custom__";
    $("bpm").value = state.bpm; $("bpmVal").textContent = state.bpm;
    $("selBeats").value = state.beatsPerChord; $("selSet").value = state.setId; $("selInv").value = state.invMode;
    $("chkMetro").checked = state.metronome; $("chkArp").checked = state.arpeggio; $("chkLabels").checked = state.labels; $("chkNext").checked = state.showNext;
    $("selCapo").value = state.capo; $("winStart").value = state.winStart; $("winStartVal").textContent = state.winStart;
    $("winLen").value = state.winLen; $("winLenVal").textContent = state.winLen;
    $("selTuning").value = state.tuningId; $("selHand").value = state.handed;
    $("customKey").value = state.custom.key;
    $("expSet").value = state.expSet; $("expInv").value = state.expInv;
    $("qTestInv").checked = state.quiz.testInv;
    document.querySelectorAll("#expQualToggle button").forEach(function (b) { b.classList.toggle("is-active", b.dataset.q === state.expQuality); });
  }

  function init() {
    loadState();
    applyHash();
    T.setTuning(state.tuningId);

    fillSelect($("selProg"), T.PROGRESSIONS.map(function (p) { return { value: p.id, label: p.name }; }).concat([{ value: "__custom__", label: "★ Custom loop" }]), state.progId);
    fillSelect($("selKey"), keyOptionsForProg(state.progId === "__custom__" ? "pop" : state.progId), state.key);
    T.STRING_SETS.forEach(function (s) { var o = document.createElement("option"); o.value = s.id; o.textContent = s.label; $("selSet").appendChild(o); });
    T.STRING_SETS.forEach(function (s) { var o = document.createElement("option"); o.value = s.id; o.textContent = s.label; $("expSet").appendChild(o); });
    fillSelect($("selTuning"), T.TUNINGS.map(function (t) { return { value: t.id, label: t.name }; }), state.tuningId);
    fillSelect($("customKey"), T.KEYS.map(function (k) { return { value: k, label: k + " major" }; }), state.custom.key);
    var capoOpts = [{ value: 0, label: "No capo" }]; for (var c = 1; c <= 7; c++) capoOpts.push({ value: c, label: "Fret " + c });
    fillSelect($("selCapo"), capoOpts, state.capo);
    buildNoteGrid();
    syncControls();

    // trainer events
    $("selProg").addEventListener("change", function (e) {
      state.progId = e.target.value; state.stepIndex = 0; state.lastCenter = null;
      if (state.progId !== "__custom__") { state.key = (T.PROGRESSIONS.filter(function (p) { return p.id === state.progId; })[0]).defaultKey; fillSelect($("selKey"), keyOptionsForProg(state.progId), state.key); $("selKey").disabled = false; } else $("selKey").disabled = true;
      updateTrainer(false);
    });
    $("selKey").addEventListener("change", function (e) { state.key = e.target.value; state.lastCenter = null; updateTrainer(false); });
    $("selSet").addEventListener("change", function (e) { state.setId = e.target.value; state.lastCenter = null; updateTrainer(false); });
    $("selInv").addEventListener("change", function (e) { state.invMode = e.target.value; state.lastCenter = null; updateTrainer(false); });
    $("selBeats").addEventListener("change", function (e) { state.beatsPerChord = parseInt(e.target.value, 10); saveState(); });
    $("bpm").addEventListener("input", function (e) { state.bpm = +e.target.value; $("bpmVal").textContent = state.bpm; saveState(); });
    $("chkMetro").addEventListener("change", function (e) { state.metronome = e.target.checked; saveState(); });
    $("chkArp").addEventListener("change", function (e) { state.arpeggio = e.target.checked; saveState(); });
    $("chkLabels").addEventListener("change", function (e) { state.labels = e.target.checked; redraw(); });
    $("chkNext").addEventListener("change", function (e) { state.showNext = e.target.checked; updateTrainer(false); });
    $("btnPrev").addEventListener("click", function () { stop(); step(-1); });
    $("btnNext").addEventListener("click", function () { stop(); step(1); });
    $("btnPlay").addEventListener("click", togglePlay);
    $("btnStrum").addEventListener("click", function () { if (state.currentVoicing) playVoicing(state.currentVoicing); });
    $("btnAllTriads").addEventListener("click", function () {
      var prog = getProg(), chord = prog.chords[state.stepIndex];
      state.expRoot = chord.pc; state.expQuality = chord.quality; state.expSet = "all"; state.expInv = "all"; state.expSelected = 0;
      $("expSet").value = "all"; $("expInv").value = "all";
      document.querySelectorAll("#expQualToggle button").forEach(function (b) { b.classList.toggle("is-active", b.dataset.q === chord.quality); });
      buildNoteGrid(); setTab("explorer");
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
    $("customKey").addEventListener("change", function (e) { state.custom.key = e.target.value; renderCustom(); saveState(); });
    $("btnPracticeCustom").addEventListener("click", function () {
      if (!state.custom.chords || !state.custom.chords.length) return;
      state.progId = "__custom__"; state.stepIndex = 0; state.lastCenter = null; $("selProg").value = "__custom__"; $("selKey").disabled = true;
      setTab("trainer");
    });
    $("btnSaveLoop").addEventListener("click", function () {
      if (!state.custom.chords || !state.custom.chords.length) return;
      var loops = loadLoops();
      var name = window.prompt("Name this loop:", "Loop " + (loops.length + 1));
      if (name == null) return;
      loops.push({ name: name || ("Loop " + (loops.length + 1)), key: state.custom.key, chords: state.custom.chords.map(function (c) { return { pc: c.pc, quality: c.quality }; }) });
      saveLoops(loops); renderSavedList();
    });

    // quiz events
    $("qTestInv").addEventListener("change", function (e) { state.quiz.testInv = e.target.checked; saveState(); newQuiz(); });
    $("qSkip").addEventListener("click", function () { newQuiz(); });

    // settings
    $("selTuning").addEventListener("change", function (e) { state.tuningId = e.target.value; T.setTuning(state.tuningId); state.lastCenter = null; redraw(); saveState(); });
    $("selHand").addEventListener("change", function (e) { state.handed = e.target.value; redraw(); saveState(); });
    $("selCapo").addEventListener("change", function (e) { state.capo = +e.target.value; state.lastCenter = null; redraw(); });
    $("winStart").addEventListener("input", function (e) { state.winStart = +e.target.value; $("winStartVal").textContent = state.winStart; state.lastCenter = null; redraw(); });
    $("winLen").addEventListener("input", function (e) { state.winLen = +e.target.value; $("winLenVal").textContent = state.winLen; state.lastCenter = null; redraw(); });
    $("btnShare").addEventListener("click", function () {
      var url = location.origin + location.pathname + buildShareHash();
      try { history.replaceState(null, "", buildShareHash()); } catch (e) {}
      var done = function () { $("shareMsg").textContent = "Link copied to clipboard ✓"; setTimeout(function () { $("shareMsg").textContent = ""; }, 2500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { $("shareMsg").textContent = url; });
      else $("shareMsg").textContent = url;
    });

    // tabs + keyboard
    document.querySelectorAll(".tab").forEach(function (b) { b.addEventListener("click", function () { setTab(b.dataset.tab); }); });
    document.addEventListener("keydown", function (e) {
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      if (state.tab === "trainer") {
        if (e.code === "Space") { e.preventDefault(); togglePlay(); }
        else if (e.code === "ArrowRight") { stop(); step(1); }
        else if (e.code === "ArrowLeft") { stop(); step(-1); }
      } else if (state.tab === "explorer") {
        if (e.code === "ArrowRight") expStep(1); else if (e.code === "ArrowLeft") expStep(-1);
      }
    });

    initVoice();
    updateTrainer(false);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
