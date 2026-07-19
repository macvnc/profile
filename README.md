# 🎸 Guitar Triad Trainer

A self-contained web app for practicing **CAGED guitar triads** all over the
fretboard. It turns chord progressions into repeatable triad drills and lets you
map any single chord across the neck — a web clone of the
[Guitar Triad Trainer](https://guitartriadtrainer.com/) iOS app, matching its
warm editorial look and its Practice / Explore / Custom flow, plus a Quiz.

No build step, no dependencies, no account, works offline. Just open
`index.html`.

![Practice](screenshots/trainer.png)

## What it does

Guitar triads are three-note chords — **root · 3rd · 5th** — played on three
adjacent strings. The same triad has three shapes (inversions) on each string
set, and those shapes tile up and down the neck. This trainer helps you learn to
see and grab them in real time.

### Practice tab
- Pick a **progression** and the current chord's nearest playable triad is drawn
  on the fretboard, with a **Now & next** header showing the current chord + its
  inversion and the next chord + its inversion.
- **Auto (stay close)** keeps each shape physically near the previous one, so a
  progression feels connected instead of jumping around the neck.
- Transport: **step** manually (`◀ ▶` buttons or arrow keys), **loop at a BPM**
  (`Space` to play/pause), optional **metronome** and **arpeggiate** playback.
- 🎤 **Voice control** — say *next*, *back*, *play* or *stop* to drive the loop
  hands-free while you play with both hands (uses the Web Speech API where
  available; the button hides if the browser doesn't support it).
- **All triads →** jumps straight to the Explorer for the current chord.
- Built-in progressions: Axis of Awesome (I–V–vi–IV), 50s/Doo-wop, Jazz
  (ii–V–I–vi), 12-bar Blues, Andalusian, Pachelbel Canon, Pop-punk.

### Explore tab
- Choose a root (note grid) + quality (Major / Minor / Dim / Aug) and **every
  triad shape** for that chord is drawn on the neck at once — the "12 shapes"
  map (4 string sets × 3 inversions).
- A **Shape X of N** stepper (‹ › or arrow keys) walks through them; the
  spotlighted shape is highlighted and played, the rest dimmed. Tap any shape
  on the neck to select it.
- **Triads at a position** — hover any fret to see the note and which chords it
  belongs to (its role as root / 3rd / 5th). Click a fret and the panel lists
  every triad that contains that note, grouped by role; tap one to jump to its
  shapes on the neck — the shape using that exact note is spotlighted. (Hovering
  the Practice board shows the same note-role tooltip.)

![Explore](screenshots/explorer.png)

- **Show next shape** overlays a dashed "ghost" of the upcoming chord's triad
  with a connector arc, so you can see the move before you make it.

### Custom tab
- **Make any loop a workout** — build your own progression from numbered chord
  slots, tapping chords from the key's **diatonic palette** (I ii iii IV V vi
  vii°). Hit **Practice this loop** to drill it in the Practice tab.
- **Save loops** locally and reload them any time (stored in your browser).

![Custom](screenshots/custom.png)

### Quiz tab
- **Name that triad** — a random shape is drawn with no labels and played; pick
  the right chord from four choices. Flip on **Ask the inversion instead** to
  drill root / 1st / 2nd recognition. Tracks **streak, best streak and
  accuracy** (best streak is saved).

![Quiz](screenshots/quiz.png)

### Settings (all tabs)
- **Tuning** — Standard, Drop D, Half-step down, DADGAD, Open G. The voicing
  finder re-derives every shape for the chosen tuning.
- **Left-handed** — mirrors the whole fretboard.
- **Transpose** to any key.
- **Capo** — restricts shapes to at/above the capo, drawn as a bar on the neck.
- **Practice window** — pick a fret start + width to focus your study; frets
  outside the window are dimmed and the Trainer prefers shapes inside it.
- **String set** (1–2–3 · 2–3–4 · 3–4–5 · 4–5–6) and **inversion**
  (root / 1st / 2nd, or auto).
- Toggle **note names ↔ interval labels** (R / 3 / 5).
- 🔗 **Share link** — copies a URL that encodes the current loop, key, tuning
  and settings so you can bookmark or send a drill.
- All settings and saved loops **persist** across visits (localStorage).

## Install / offline

The app ships a web manifest and a service worker, so it's an installable PWA:
add it to your home screen / desktop and it runs offline (the app shell is
cached on first load). Everything stays on-device — there's no server or account.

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
| `js/theory.js`  | Music-theory + voicing engine: chord/degree parsing, triad intervals, a close-voicing finder that places root/3rd/5th on three adjacent strings for any inversion anywhere on the neck, the "12 shapes" canonical map, tunings, transposable (mode-aware) progressions and diatonic-key chords. |
| `js/audio.js`   | Tiny Web Audio synth — plucked-tone notes, strum/arpeggio, metronome click. |
| `js/app.js`     | State, SVG fretboard rendering (incl. left-handed mirror + ghost cue), transport, quiz, voice control, persistence, share links, and UI wiring for all four tabs. |
| `index.html` / `css/style.css` | Markup and the warm light theme (system serif for chord names, no external fonts). |
| `manifest.webmanifest` / `sw.js` / `icons/` | PWA manifest, offline service worker and app icons. |

### The voicing finder

For a chord + string set + inversion, `Theory.findVoicing` assigns the three
chord tones to the set's three strings from lowest pitch up, choosing frets that
form a compact ascending shape (span ≤ 5 frets). `voicingsOnSet` walks that up
the neck to collect every distinct shape; `nearestVoicing` picks the one closest
to a target fret so progressions stay in one area. Pure functions, no DOM — see
the header comments in `js/theory.js`.
