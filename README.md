# 🎸 Guitar Triad Trainer

A self-contained web app for practicing **CAGED guitar triads** all over the
fretboard. It turns chord progressions into repeatable triad drills and lets you
map any single chord across the neck — a web clone of the
[Guitar Triad Trainer](https://guitartriadtrainer.com/) concept.

No build step, no dependencies, no account. Just open `index.html`.

![Trainer](screenshots/trainer.png)

## What it does

Guitar triads are three-note chords — **root · 3rd · 5th** — played on three
adjacent strings. The same triad has three shapes (inversions) on each string
set, and those shapes tile up and down the neck. This trainer helps you learn to
see and grab them in real time.

### Trainer tab
- Pick a **progression** and the current chord's nearest playable triad is drawn
  on the fretboard, with the **next** chord previewed.
- **Auto (stay close)** keeps each shape physically near the previous one, so a
  progression feels connected instead of jumping around the neck.
- Transport: **step** manually (`◀ ▶` buttons or arrow keys), **loop at a BPM**
  (`Space` to play/pause), optional **metronome** and **arpeggiate** playback.
- Built-in progressions: Pop (I–V–vi–IV), 50s/Doo-wop, Jazz (ii–V–I–vi),
  12-bar Blues, Andalusian, Pachelbel Canon, Pop-punk.

### Explorer tab
- Choose a root + quality and **every triad shape** for that chord is drawn on
  the neck at once. Tap a card to spotlight one shape and hear it.

![Explorer](screenshots/explorer.png)

### Settings (both tabs)
- **Transpose** to any key.
- **Capo** — restricts shapes to at/above the capo, drawn as a bar on the neck.
- **Practice window** — pick a fret start + width to focus your study; frets
  outside the window are dimmed and the Trainer prefers shapes inside it.
- **String set** (1–2–3 · 2–3–4 · 3–4–5 · 4–5–6) and **inversion**
  (root / 1st / 2nd, or auto).
- Toggle **note names ↔ interval labels** (R / 3 / 5).

## Running it

It's a static site. Either open `index.html` directly, or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

Audio uses the Web Audio API and starts on your first interaction (browser
autoplay policy).

## How it's built

| File            | Responsibility |
| --------------- | -------------- |
| `js/theory.js`  | Music-theory + voicing engine: chord/degree parsing, triad intervals, and a close-voicing finder that places root/3rd/5th on three adjacent strings for any inversion, anywhere on the neck. Also builds transposable progressions (mode-aware for minor keys). |
| `js/audio.js`   | Tiny Web Audio synth — plucked-tone notes, strum/arpeggio, metronome click. |
| `js/app.js`     | State, SVG fretboard rendering, transport, and all UI wiring. |
| `index.html` / `css/style.css` | Markup and dark theme. |

### The voicing finder

For a chord + string set + inversion, `Theory.findVoicing` assigns the three
chord tones to the set's three strings from lowest pitch up, choosing frets that
form a compact ascending shape (span ≤ 5 frets). `voicingsOnSet` walks that up
the neck to collect every distinct shape; `nearestVoicing` picks the one closest
to a target fret so progressions stay in one area. Pure functions, no DOM — see
the header comments in `js/theory.js`.
