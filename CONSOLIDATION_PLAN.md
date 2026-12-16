# Lattice consolidation plan

> **Status (2026-12-12):** done. Generalized Tonnetz 1.0 is released with the merged features (see §9 and RELEASE.md). §8 overrides §2 and §7 where they differ: no build step and no Three.js. Remaining items (archiving edoLatticeWebapp and JI-Lattice, moving the temperament catalog into XenCore) are tracked in the platform [master plan](https://github.com/NickVuci/IntroToXen/blob/main/PROJECT_GUIDE.md).

Reviewed: `GeneralizedTonnetz` (GT, master @ 66 commits, live at generalizedtonnetz.nickvuci.com),
`edoLatticeWebapp` (EDO, 12 commits, Vite + Three.js), `JI-Lattice` (JI, 20 commits, last touched Dec 2024).

## 1. What each repo actually is

All three draw the same object: a lattice whose nodes are integer coordinate vectors
`(i, j[, k])` and whose pitch is `i·g1 + j·g2 + k·g3` in some tuning. They differ only in
(a) the pitch domain, (b) the geometry, and (c) what you can put on top.

| | GT | EDO | JI |
|---|---|---|---|
| Pitch domain | EDO steps (mod N) | EDO steps (mod N) | JI ratios, as **floats** |
| Axes | 3 directions on a triangular grid (→ ↗ ↘), 2 independent | 2 or 3 generators | 2 ratios (x, y) |
| Geometry | Triangular (Tonnetz) | 2D triangular, 3D prismatic, 3D tetrahedral | Square or triangular, rotatable |
| Renderer | Canvas 2D | Three.js (WebGL) for 2D and 3D | Canvas 2D |
| Chords | Fixed Up `[0,↗,→]` / Down `[0,↘,→]` triangles, click to anchor, "repeat all" across period vectors | Custom chord types by EDO steps, nearest-node placement, built-in offset templates (triads, 7ths in 3D), placed-chord list | none |
| Scales | Highlight typed scale degrees (dots, colour, size) | MOS filter (generator filter, size, rotation), "Fill from MOS" places chords on every scale root, "chord nodes only" | none |
| Analysis | Auto-tunes axes to 5-limit (3/2, 5/4) per EDO | Used-steps overlay list | **Comma finder** (cents window, inverse range, gradient colour, hide non-commas) |
| Labels | Step numbers, note-0 highlight | Step numbers, root colour | Fraction / decimal / cents, emphasise 1/1 |
| Inspect | — | Selection panel: coords, step, Hz, chord | Hover tooltip: ratio + cents |
| Audio | — | Web Audio, triangle osc, note + chord | — |
| Save/share | localStorage, URL hash share, legacy-state migrations | Versioned preset schema, local presets, JSON import/export, lz-string share links | — |
| Export | PNG, PDF (jsPDF), paper sizes A4/A3/Letter/Legal/custom, orientation | High-res PNG (size presets, transparent bg, fixed camera) | — |
| UX shell | Responsive: left rail on wide, bottom tab bar on phones (Settings / Chords / Scale / More), light/dark toggle | One long side panel (~25 controls in one column) | Floating options box |
| Tests | 230 (1 browser smoke test fails here, see §5) | 8 suites, all pass, ESLint | none |

## 2. Recommendation in one paragraph

Build one app, **Lattice** (working name), on the EDO repo's architecture (ES modules, Vite,
pure-math layers, versioned state schema, tests) with GT's responsive shell and print/export
pipeline, and JI's ratio domain and comma finder rebuilt on exact arithmetic. All tuning math
comes from **xen-tune-core**, not from any of the three repos. Keep it deployed at the existing
GT domain (it is the one people have links to) and make old GT share links load. Archive
JI-Lattice and edoLatticeWebapp once parity is reached.

## 3. Target architecture

```
src/
  tuning/      Tuning domain adapters over xen-tune-core
               - EdoTuning(N, equave)      pitch = integer step mod N
               - JiTuning(basis)           pitch = exact rational / monzo
               - (later) TemperamentTuning(mapping) — rank-2, core set from xen-core
               Common interface: combine(coords, generators) → Pitch,
               cents(pitch), label(pitch, format), equal(a,b), periodVectors(generators)
  lattice/     buildNodes(tuning, generators, bounds) → nodes; buildEdges(geometry)
  geometry/    square | triangular (Tonnetz) | 3D prismatic | 3D tetrahedral;
               rotation; coordToPosition; pixel→coord hit-testing (GT's barycentric test)
  overlays/    One chord model + scale model + comma highlighting (see §4)
  render/      scene model (nodes/edges/overlays/highlights, renderer-agnostic)
               ├─ svg2d.js / canvas2d.js   2D: crisp, vector export (SVG/PDF), print sizes
               └─ three3d.js               3D: lazy-loaded Three.js (only when 3D is chosen)
  audio/       nv-audio.js shape: lazy AudioContext, PeriodicWave timbres, ramped envelopes,
               configurable 1/1 Hz, optional 1/1 drone
  state/       versioned schema (from EDO repo) + migrators for GT hash links + JI defaults
  ui/          shell, panels, inspector (split controlPanel.js into one file per panel)
```

Rules (from xen-core conventions):
- JI pitches are rationals/monzos; cents are derived for display only. No float round-trips.
- Equave is a parameter (no hard-coded 2/1 or 1200¢) — JI's `% 1200` and EDO's "EDO" assumption go.
- Pure math has no DOM. Renderers consume a scene model, never state directly.

Why two renderers instead of one: GT's whole value is a print-quality poster (A3 PDF). WebGL
readback (EDO's current export) is raster-only; SVG/Canvas 2D gives vector PDF/SVG. 3D keeps
Three.js. Both read the same scene model, so overlays/labels/colours are defined once.

## 4. Unified features (where the three versions merge)

**Axis input (the key simplification).** Every axis/generator field accepts `7`, `7\12`,
`3/2`, or `701.96¢`.
- In EDO mode a ratio maps to steps through the patent val (xen-tune-core nearest-step),
  replacing GT's "auto 5-limit" and EDO's raw step boxes. Field shows
  `7\12 · 700.00¢ · ≈ 3/2 (−1.96¢)`.
- In JI mode the same field holds the exact ratio.
- In a Tonnetz the third direction is always derived (→ = ↗ + ↘). Show it read-only with a
  "derived" note instead of GT's editable ↘ field (today, editing ↗ alone silently has no
  effect — see §5).
- Presets: "5-limit major/minor (3/2, 5/4)", "Fifths × septimal (3/2, 7/4)", "3D 7-limit (3/2, 5/4, 7/4)", plus saved user presets.

**Domain switch.** One control: `EDO | JI` (later `Temperament`). Switching keeps the generator
ratios, so you can flip a 3/2 × 5/4 JI lattice into 12-EDO or 31-EDO and see the tempering.
Optional "temper" view in JI mode: colour each JI node by the EDO step it maps to — this is
the bridge between the two apps and the main new idea worth adding.

**Geometry.** `Square | Triangular (Tonnetz) | 3D prismatic | 3D tetrahedral`, plus rotation
(from JI) and spacing. Bounds: radius (EDO) or "fill viewport" (GT/JI); one setting.

**Chords — one model.** A chord is a set of pitches relative to a root: EDO steps (`0,4,7`) or
ratios (`4:5:6`, `1/1 5/4 3/2`). Placement resolves to lattice shape by:
1. *Shape* mode — fixed coordinate offsets (GT's Up/Down triangles, EDO's templates), or
2. *Nearest* mode — nearest node with each pitch (EDO's chordFinder).
Built-in types: major/minor triangles (= GT Up/Down), dim, aug, and 3D tetrads. Options per
type: colour, "repeat at all equivalent positions" (GT period vectors; EDO only), and
"fill from scale" (EDO's MOS fill generalised to any scale). One placed-chords list with
remove/recolour; click toggles, shift-click removes.

**Scale — one panel.** Source: typed degrees (GT) | MOS by generator & size with rotation
(EDO) | JI set (odd-limit from xen-tune-core). Display: highlight / dim others / hide others /
chord nodes only. MOS named only by `xL ys`.

**Comma finder (JI, and EDO via JI).** Cents window + inverse range from JI-Lattice, on exact
ratios; draw commas in the design system's burgundy dashed role with the ratio printed; list
found commas with names where known (81/80 syntonic comma etc.). In EDO mode the equivalent
is "show vanishing commas" — JI nodes that map to step 0.

**Labels.** One selector, filtered by domain: steps, steps\EDO, cents, ratio, monzo, decimal,
nearest JI. Colour role for 1/1 / step 0 (gold) replaces both "emphasise 1/1" and "Note-0".

**Inspector.** Hover shows a compact tooltip; click selects. Panel shows coords, pitch in the
xen-core form `18\31 · 696.77¢ · ≈ 3/2 (−5.18¢) · perfect fifth` (JI: ratio, monzo, cents,
odd limit), Hz from configurable 1/1, chords containing it. Click plays the note.

**Save / share / export.** EDO repo's versioned preset schema is the base; add `domain`,
`geometry`, `chords[]` (pitch content + mode), `scale`. Share links lz-string in the hash;
**import adapter for existing GT hashes** so live links keep working. Export: PNG (any size,
transparent), SVG, PDF with paper sizes/orientation (GT), JSON preset.

## 5. Streamlined UX

Adopt GT's responsive shell (left rail on wide screens, bottom tabs on phones), with the
Nick Vuci app frame (lockup → nickvuci.com, theme toggle, burgundy tokens, Plex Mono numbers):

| Tab | Contents |
|---|---|
| **Tuning** | Domain (EDO/JI), EDO size, axes/generators (smart fields), presets |
| **View** | Geometry (2D/3D/layout), rotation, spacing, bounds, labels, colours, edges |
| **Chords** | Chord types, add/edit, placed list, repeat/fill options |
| **Scale** | Scale source, display mode, comma finder |
| **Share** | Copy link, PNG/SVG/PDF export with sizes, JSON import/export, reset |

The canvas is the main surface; inspector is a small fixed-height card over it (no layout
shift). Progressive disclosure: colours, export sizes and advanced options collapsed by
default. This cuts the EDO app's ~25-control column and GT's four panels into five tabs with
the common path (pick tuning → place chords) in the first two.

Lesson embedding: URL params (`?embed=1&domain=edo&edo=31&g=3/2,5/4&geometry=tonnetz`),
`lesson-lab-ready` message, host theme sync.

## 6. Clean-up items found during review (fix or drop while porting)

GeneralizedTonnetz
- Editing the ↗ axis alone has no effect: rendering uses only → and ↘
  (`helpers.js:76` `directionalAxesToIntervals` passes `derivedAxis = null`). Third axis must be derived.
- Axis auto-tune rounds each ratio directly (`round(N·log2 r)`), not via the patent val;
  differs from patent mapping in some EDOs for composite ratios. Use xen-tune-core.
- Classic `<script>` globals across 10 files; 1676-line stylesheet.
- Browser smoke test fails in this container (`#overlayList [data-role]` never reaches 2;
  likely the jsPDF CDN or headless timing) — check on a local machine before relying on it.
- Canvas capped at 2000 px; only two fixed overlays.

edoLatticeWebapp
- `src/ui/controlPanel.js` is 1123 lines; split per panel.
- Two parallel chord systems (offset templates in `chordTemplates.js`, step-based custom
  types in `chordFinder.js`). Merge into the one model above.
- Renderers are module-level singletons (`noteRenderer`, `chordRenderer`, `picking`) — move to
  instances fed by a scene model.
- `findMOSSizesEfficient` unfinished export; state remapping bypasses the state bus (both
  already flagged in `docs/edoLatticeWebappReview.md` §6).
- Pitch labels are bare numbers; 1/1 fixed at 261.63 Hz; triangle oscillator.
- 2D image export is a WebGL raster readback (no vector/PDF).

JI-Lattice (retire after porting the comma finder and ratio labels)
- Wheel zoom bound twice (`script.js` and `zoom.js`), so one wheel tick zooms twice;
  `zoom.js` also resets `window.zoomFactor`. Tonnetz toggle handler also bound twice.
- All ratios are floats; `decimalToFraction` loops up to 10⁶ denominators per label and per
  hover — slow and can return the wrong ratio. Cents input is normalised before labelling,
  which is the open bug in the last commit message.
- Tooltip hit-test divides by zoom factor although points are already in screen space.
- Hard-coded 1200¢ equave; `alert()` on bad input; no persistence.

## 7. Phased roadmap

**Phase 0 — decisions & setup (½ day).** Confirm name, home repo and domain (§8). Create the
new repo or a `v2` branch in GT; pull in the xen-tune-core browser bundle; set up Vite,
ESLint, test runner, CI (lint + test + build).

**Phase 1 — core (tuning + lattice + geometry).** Tuning adapters (EDO, JI) over
xen-tune-core; node/edge builders; four geometries with hit-testing. Port tests from all three
repos; add fixtures from xen-core reference tables (patent vals, cents check values).

**Phase 2 — 2D renderer + shell.** Scene model, SVG/Canvas 2D renderer, responsive shell with
the five tabs, smart axis fields, labels, inspector. *Milestone: GT parity for drawing.*

**Phase 3 — overlays.** Unified chord model (shape + nearest), repeat-all, placed list;
scale panel (degrees, MOS, JI sets, fill-from-scale); comma finder.
*Milestone: GT + EDO-2D + JI feature parity.*

**Phase 4 — 3D.** Lazy-loaded Three.js renderer on the same scene model; prismatic and
tetrahedral layouts; 3D tetrads. *Milestone: full EDO parity.*

**Phase 5 — persistence, export, audio.** Versioned schema, GT-hash and EDO-preset import,
share links, PNG/SVG/PDF export with paper sizes, nv-audio-style engine with configurable 1/1
and drone.

**Phase 6 — brand, embed, launch.** Design-system tokens and app frame; brand checklist and
QA pass (both themes, phone width, keyboard only); embed params; deploy to the GT domain;
redirect/archive old repos with a README pointer.

**Phase 7 (later).** Temperament domain (meantone, superpyth, mavila, porcupine, magic,
pajara, orwell, miracle), JI "temper into EDO" colouring, .scl export.

## 8. Decisions (settled)

1. **Home:** a branch of GeneralizedTonnetz; the CNAME and history stay put.
2. **Name:** Generalized Tonnetz, for now.
3. **Build step:** none. Plain ES modules; xen-tune-core is a vendored bundle.
4. **Math:** xen-tune-core for all exact arithmetic (parsing, BigRational, monzos,
   odd/prime limits, patent vals via nearest-step fitting, odd-limit sets). MOS on
   integer EDO steps lives in `src/math/mos.js` (ported from edoLatticeWebapp, with
   a Myhill-property check added). Monzo formatting is a one-line formatter over the
   library's `toMonzoAutoBasis`.
5. **Licence:** the Generalized Tonnetz non-commercial licence applies to the merged app.

## 9. Status

Done in the first pass (phases 0–3, most of 5, much of 6):
tuning domains, smart axis fields, both 2D geometries, the unified chord model,
repeat and fill-from-scale, the scale panel (degrees, MOS, odd limit), the comma
finder, the inspector, sound, share links with old-link migration, JSON presets
(including edoLatticeWebapp presets), PNG/SVG/PDF export with a page frame, light
and dark themes, the phone layout, lesson embedding, unit tests and a browser smoke test.

Found while porting: edoLatticeWebapp's MOS finder accepted any chain with two
step sizes. Inside an EDO that is not enough. For example, the 8-note chain of
7\12 has steps of 1 and 2, but its thirds come in three sizes. The port checks
Myhill's property.

Phase 4 (3D) is done too. It does not use Three.js. A small projector
(`src/lattice/geometry.js`) does perspective, and the shared painters draw
back to front with depth fade. That keeps the no-build rule, needs nothing from
a CDN, and lets 3D views export to SVG/PDF like 2D. Prism and tetrahedral layouts
come from edoLatticeWebapp's layout3d.js. The otonal and utonal tetrads replace its
dom7/min7 templates, typed chords search the 3D block for the nearest voicing, and
edoLatticeWebapp 3D presets import.

Phase 7 is done too. The temperament domain covers the core rank-2 set, with
values from the xen-core table. xen-tune-core's `temperament/*` modules are
still stubs, so the catalog lives in `src/tuning/temperaments.js` until they are
ported, and it should move into the library then. Pitch classes are (generator
count, period index), so pajara's half-octave period works. MOS scales come from
the generator in cents, checked against the xen-core MOS table. The tempering
view marks the notes that vanish to the unison in EDOs and temperaments, and
lists them as JI commas.

Still to do: archiving edoLatticeWebapp and JI-Lattice once the branch is live,
and moving the temperament catalog into xen-tune-core.
