# Generalized Tonnetz 1.3.0

[Open the lattice](https://generalizedtonnetz.nickvuci.com/) · [Try five chords in 22edo](https://generalizedtonnetz.nickvuci.com/?demo=22edo) · [Release notes](RELEASE.md)

Explore and compose with pitch lattices by Nick Vuci. This app combines Generalized Tonnetz, the EDO Lattice Explorer and the JI Lattice.

## Build a chord across planes

[Open the 22edo tetrahedral lattice](https://generalizedtonnetz.nickvuci.com/?geometry=tetrahedral&edo=22). Choose **New chord → Pick notes on lattice** in the chord menu and tap nodes to add or remove them. Or choose a starting shape and tap its root. **Next** cycles through overlapping candidates for a newly added note.

- The planes button on the right shows how planes are drawn. Open it to choose **All** (the full lattice), **Focus** (neighbouring planes fade) or **Solo** (one plane). Step up or down with ▲ ▼ to pick notes on another plane without losing your chord.
- Drag to orbit. Press the orbit button on the right to make one-finger drags pan instead. Adjust **View → Camera → Plane gap** to separate planes visually without retuning them.
- Select a note in the tray to locate it. Move it with the axis arrows, choose **Set bass**, then **Hear**. **Add step** sends the chord to the progression.
- Select a progression step and choose **Edit chord** to revise it. **Save step** keeps its duration. Close with × or Escape to discard the draft.

## Write a progression

Every chord you put on the lattice is a step of the progression. The compact row appears with the first chord and lists the steps in order, and the lattice draws every step with its number. Every placed chord is drawn at full strength, and the selected step also has a blue outline. A chord that comes back (I–IV–I) is drawn once and numbered `1·3`.

1. Tap inside any triangle, choose a named shape and tap its root, or pick notes with **New chord → Pick notes on lattice**. Each chord is added as the next step. Tap a chord that is already there to remove it (Undo brings it back). To bring a chord back later in the progression (I–IV–I), select its step and use **Repeat** in the chord's more menu (⋯), or tap it while **Insert after** is on.
2. Drag a step along the track to reorder it. On touch, hold the step for a moment, then drag. With **Play** chosen in the dock, tap a chord on the lattice to select its step.
3. Select a chord. The attached controls appear above the chord blocks only while a chord is selected. They let you **Edit chord** (individual pitches and bass), **Move** it earlier or later, or **Delete** it. Tap the selected block again or press Escape to hide the controls. Open the adjacent more menu (⋯) for **Repeat** (copies the step, including bass and duration), **Insert after**, or **Replace** (keeps the duration).
4. The blue outline shows the chord and the gold ring marks the bass. Open the **Playback** tab in the top bar. **Play** starts from the beginning. **Loop** repeats the entire phrase at the selected BPM.
5. Choose **File → XenStudio** and press **Play** there. The bass and complete chord travel as independent tracks. To keep the lattice, save it by name with **File → Save** or share it with **File → Copy link**.

The 22edo example leaves your working setup alone. Save it by name to keep changes.

## What it does

- **Equal divisions and ratios.** Choose 1–311 divisions of an equave or just
  intonation (exact ratios). Switching keeps the axes, so a 3/2 × 5/4 JI lattice
  becomes the same lattice tempered into 12, 19 or 31 equal steps.
- **Temperaments.** The core rank-2 set: meantone, septimal meantone, superpyth,
  mavila, porcupine (5- and 7-limit), magic (5- and 7-limit), pajara, orwell and
  miracle. Axes are ratios mapped through the temperament (or counts such as `4g`
  or `1p`). Notes are labelled by generator count, by the simplest
  15-odd-limit ratio they stand for, or in cents. The generator can be retuned
  from its catalog value. Mappings, commas and tunings come from the xen-core
  reference table, and a test checks that every listed comma maps to zero.
- **Axes that take any interval.** Type `7`, `7\12`, `3/2` or `701.96¢`. In an EDO,
  ratios map to steps through the patent val, and each axis shows
  `7\12 · 700.00¢ · ≈ 3/2 (−1.96¢)`. On the Tonnetz the third direction (↘) is
  always derived as → minus ↗, so the triangles always close.
  Click the ratio under a tempered interval to choose a JI reference or restore **Auto**.
  The menu lists ratios within 50 cents, with prime factors no larger than 13
  and odd numerator and denominator parts up to 127. The signed difference is
  the tempered interval minus the ratio. The choice changes only the reference
  and travels with saved setups and links.
- **Layouts.** Triangular (Tonnetz) or square, any rotation, with pan, zoom and pinch.
  The bottom button on the right shows the current layout and opens to switch.
- **3D.** A third axis (default 7/4) in two layouts: *prism* (Tonnetz planes
  stacked along the third axis) and *tetrahedral* (all three axes at 60°, so
  4:5:6:7 is a regular tetrahedron). A block of notes (up to 17 per side) sits
  around a focus note, and a perspective camera flies through it:
  - scroll or pinch to move toward the pointer, and keep going to pass between the
    notes and out the far side. Notes near the camera fade so you can see past
    them, the back of the block is slightly fogged, and labels fade in as they
    become legible (unreadable ones are dots), so nothing pops in or out as you move;
  - drag to turn, Shift-drag, right-drag or two fingers to slide; W A S D fly,
    Q and E sink and rise (hold Shift to go faster);
  - double-click a note (or press F over it) to fly there and make it the focus;
    arrow keys walk the focused plane, Page Up/Down (or ▲/▼ on the right) change
    plane, and the top-view button looks straight down on the plane;
  - **All** shows every plane, **Focus** draws the focused plane in full and fades
    its neighbours, **Solo** shows it alone. Taps go to the notes you can see:
    a faded note never blocks the one behind it;
  - **Depth fade** below the lattice switcher turns distant notes into dots. At 0, only label readability affects dot size. At 1, only the closest group keeps full labels. Selected and sounding notes stay readable. The default is 0.65.
  - View → Camera sets the distance, width, layers, turn, tilt, perspective (field of
    view), how near notes start to fade, and the plane gap. If you fly out of the
    block, a button takes you back; Recentre (⌖) resets the camera.
  The 3D view is drawn by the app itself (perspective, back to front), so it needs
  no 3D library and exports to SVG and PDF like the 2D views.
- **One chord model.** The Up and Down triangles from the original Tonnetz, the
  otonal and utonal tetrads in 3D (root, →, ↗, ↑ and their mirror image), plus any
  chord you type as steps (`0 4 7`), an otonal ratio (`4:5:6`) or ratios
  (`1/1 6/5 3/2`). Click inside a chord's shape to add it to the progression, and again to remove it.
  Every placed chord also shows faintly at every other position with the same
  pitch classes (in an EDO or a temperament; in JI no other position has them).
  These copies have no number, are not steps, and taps pass through them to the
  lattice. Turn them off with *View → Copies*. Editing a chord's name or colour updates its steps;
  steps keep their notes when its pitches change.
- **Scales.** Open the Scale button in the bottom dock to pick notes, type degrees, choose a MOS (named `xL ys`, with modes; in a temperament
  from its generator in cents, up to 36 notes) or an odd-limit set;
  highlight, dim or hide the rest. *Fill scale* in a chord's editor adds that
  chord on every scale degree where it fits, in pitch order.
- **Commas.** Under View → Commas, in JI, find every ratio within a cents window (and its inversion),
  listed smallest first and drawn in burgundy dashed rings. In an EDO or a
  temperament the same switch shows the *tempering view*: every note that sounds
  the unison is marked, and listed as the JI comma it stands for (81/80 in
  meantone, 3125/3072 in magic; the schisma and 81/80 in 12-EDO).
- **Sound.** Click a note or place a chord to hear it, from a configurable 1/1.
  *Playback → Sound → Play on click* silences those taps; **Play** and **Hear** still play.
  The timbre and the 1/1 pitch are in the same sheet.
- **Share and export.** The **File** tab saves and opens setups, in this browser or as a JSON file, copies a link and sends the progression to XenStudio. **File → Picture → Current view**
  saves the full lattice with its current framing, colours, labels, chord and bass
  highlights. Menus and controls stay out of the image. PNG uses the canvas pixels,
  PDF places them on a matching page, and SVG keeps shapes and text editable.
  **Custom** retains the paper frame, resolution, background and caption settings.
- **Old links still work.** Share links and saved state from the previous
  Generalized Tonnetz, and presets from the EDO Lattice Explorer, open here.
- **Layout.** The top bar has four tabs: Tuning (EDO size and name as one pill, and the
  axes), Playback, View and File. They share one row that keeps its height, so the lattice
  stays put between tabs. Press the open tab again to close the row and give its height to
  the lattice. Longer settings, such as Sound, Camera and Picture, open from the row as
  menus (bottom sheets on phones). Help is beside the tabs. Scale and chord choices open from matching two-line buttons in the bottom dock: the permanent tool label above its current scale (Off, note count, MOS name, or odd limit) or chord shape (Any or a named shape). Both keep their icons and stable widths on phones. Scale-specific fields open above the scale choices; the Highlight/Dim/Hide row and the action buttons stay at the bottom as the menu expands upward. Map-style controls on the right of the lattice hold the camera, the 3D
  planes, undo and the lattice type. Choices that rarely change are one button
  that shows the current choice and extends to show the rest; picking one, Escape,
  Tab or a press elsewhere collapses it. Menus move keyboard focus in and back out
  on Escape.
- **Clicking.** The dock at the bottom of the lattice picks what a click does
  (keys 0–9 and B):
  - *Play*: hear notes, or click inside a chord to select its step and hear it.
  - *Scale → Pick notes* (1): click notes to add or remove them from the scale (starting from the
    current MOS or odd-limit set if one is shown). Degrees, MOS and Odd limit expose only their own settings; Turn off removes highlighting without deleting the saved scale entry.
  - *Any*: click inside a shape to add it as a step, or click it again to remove it; click a note to hear it.
  - **New chord** lets you pick individual notes and identifies matching chord types. The shape menu lists named chords, their counts, editing controls and an option to clear the track.
  Hovering shows a dashed preview of the chord a click would add or remove.
  Undo removes a step added by mistake, and the bin above the chord blocks deletes the selected step.
- **Saved setups.** Name the current lattice (tuning, chords, scale, view) with
  **File → Save** and reopen it later with **File → Open**; they stay in this browser.
- **Undo.** Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or the buttons on the right) undo
  and redo every change except panning and zooming; clearing, deleting and
  resetting also offer Undo in a toast.
- **Axis stepping.** ↑/↓ in an axis field steps it by one step (EDO) or one
  generator (temperament).
- Light and dark themes, a two-row phone layout, and a lesson-embed mode
  (`?embed=1&domain=edo&edo=31&axes=3/2,5/4,7/4&geometry=tetrahedral&radius=2`).

## Running it

No build step. Serve the folder with any static server and open it:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/
```

(Opening `index.html` straight from disk does not work, because browsers do not
load ES modules from `file://` URLs.)

## Tests

```sh
npm test               # unit tests for the core (Node 20+, no install needed)
npm run test:browser   # headless smoke test; needs Playwright, skips without it
```

Expected values in the unit tests come from exact arithmetic: cents of reference
ratios, patent vals, odd-limit counts and MOS sizes.

## How it is built

```
index.html            top bar, lattice, chord dock and popovers
css/tokens.css        Nick Vuci design-system tokens (light and dark)
css/app.css           layout and controls
vendor/               xen-tune-core browser bundle (see xen-tune-core.VERSION)
src/math/xen.js       adapter over xen-tune-core: parsing, exact ratios, monzos,
                      patent vals, odd-limit sets, nearest JI
src/math/mos.js       MOS in an EDO on integer steps
src/tuning/           EDO, JI and temperament domains behind one interface;
                      temperaments.js is the rank-2 catalog
src/lattice/          geometry (coordinates ↔ screen, hit tests), the 3D camera
                      and the scene model (what is drawn, how large and how visible)
src/overlays/         chord shapes, progression voicing, XenStudio links, scales and commas
src/render/           drawing code and two painters (canvas, SVG)
src/state/            schema, sanitising, legacy migration, share links
src/audio/            Web Audio engine
src/ui/               store, lattice view, flyouts, progression editor, exporter
src/main.js           UI wiring and start-up
```

All tuning math comes from **xen-tune-core** (exact `BigRational`
arithmetic). The rest of the app does not convert an exact value to a float and
back. Cents are worked out only for display and sound. To update the library,
rebuild it in its own repo (`npm run build:web`) and copy
`public/xen-tune-core.browser.js` into `vendor/`.

PDF export loads the bundled jsPDF 4.2.1 on first use. Local Montserrat and IBM Plex Mono font files come from Fontsource. Their licenses and the jsPDF license are included in `vendor/`.

## Not yet included

- Temperaments outside the core set (the xen-core catalog has 46). Each needs
  only one line in `src/tuning/temperaments.js`.
- Higher-rank temperaments (rank 3 and up).

## License

Non-commercial. You are free to use, copy, modify and distribute this software
for personal, educational or academic research purposes. Commercial use of any
kind needs written permission from the copyright holder. See `LICENSE.md`.
