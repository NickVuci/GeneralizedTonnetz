# Generalized Tonnetz

Interactive Tonnetz lattice visualizer for arbitrary EDOs with configurable directional axes, fixed up/down chord overlays, and high‑resolution export.

## Features

- Any EDO (Equal Divisions of the Octave), default 12
- Directional lattice axes →, ↗, and ↘ auto-tune from a 5-limit major/minor preset when EDO changes, with manual editing still supported
- Crisp lattice rendering with labels and optional highlight for note 0
- Fixed chord overlays
  - Up overlay: `[0, ↗, →]` in red
  - Down overlay: `[0, ↘, →]` in blue
  - Click to add/remove anchors on matching triangle orientations
- Smart click hit‑testing so neighbors don’t accidentally toggle the same triangle
- Overlay steps are computed from the current directional axes whenever EDO or axes change
- Export to PNG and PDF
- Controls panel starts collapsed by default

## Play a progression in XenRoll

1. Choose **Progression** below the lattice. Tap triangles in order. Each tap adds a step, even on a triangle already in the sequence. On touchscreens drag to pan or use the magnifier to fit the whole lattice.
2. Select a step in the strip to change **Bass** or **Beats**, move it with the arrows or delete it. The bass starts on the left end of the horizontal edge. Each new chord inherits the previous duration, starting at two beats.
3. Set BPM and the frequency of degree 0. Changing edo or the axes retunes the whole path. The sequence is included in local saves and **More → Copy Link**.
4. Choose **XenRoll ↗** and press **Play** in the new tab. Open the **Bass** menu to switch tracks. The bass plays in a low octave and the Chords track retains the complete chord with one note per distinct degree. Use XenRoll Save to keep edits to either part.

The limit is 128 steps. The link sends the numeric pitches and beat lengths in its URL fragment. It opens a separate composition. Switch to **Overlays** for the original highlight toggles.

## Getting started

- Quick start: open `index.html` in your browser.
- For a local server (optional, recommended for consistent caching and PDF export):

```powershell
# From the repository folder
python -m http.server 8000
# Then open http://localhost:8000/
```

> Any static server works; the app is a single‑page site with no backend.

## Testing

- Run the current unit/regression suite with `npm test` or `node tests/run_tests.js`.
- The main test command includes a dependency-free headless browser smoke pass for responsive panel interactions and backdrop behavior when a local Edge, Chrome, or Chromium executable is available.
- If no supported local browser executable is found, the browser smoke pass reports a skip and the rest of the suite still runs.

## Repository structure

- `index.html` – Page layout and control panel
- `styles.css` – Layout and visual styling
- `helpers.js` – Small utilities (color helpers, parsing, etc.)
- `geometry.js` – Lattice math: coordinate transforms, hit‑testing, period vectors
- `drawing.js` – Rendering the grid and overlay geometry
- `overlays.js` – Fixed Up/Down overlay state and panel UI
- `progression.js` – Ordered triangle path, bass choices, durations and XenRoll handoff
- `app-rendering.js` – Canvas sizing, drawing, and click-to-anchor rendering behavior
- `app-persistence.js` – State restore/save and export actions
- `app-navigation.js` – Adaptive navigation and mobile sheet behavior
- `app.js` – Bootstrap and event wiring across the controllers

## Controls overview

Navigation:
- Wide view uses a left rail; narrow view uses a bottom tab bar.
- Settings, Chords, Scale, and More each open a dedicated panel.

Settings panel:
- EDO – integer divisions of the octave; changing it auto-sets axes from 5-limit approximations
- Directional axes → / ↗ / ↘ – steps along the three lattice directions; → approximates `3/2`, ↗ approximates `5/4`, and ↘ derives from those by default
- Canvas size and orientation (A4/A3/Letter/Legal/Custom)
- Triangle size
- Colors: axis strokes, background, labels, highlight for note 0

More panel:
- Copy Link, Save PNG, Save PDF, Reset
Copy Link uses the browser clipboard API when available and falls back to a manual copy prompt otherwise.

Chord overlays panel:
- Up row – fixed red overlay for up-facing triangles
- Down row – fixed blue overlay for down-facing triangles
- Anchors – number of placed anchors; Clear removes all anchors for that row

## Click behavior

- Clicking an up-facing triangle toggles the Up overlay anchor; clicking a down-facing triangle toggles the Down overlay anchor.
- Clicks are only accepted when they land inside the corresponding overlay triangle.

## Fixed Overlays

- Up uses `[0, ↗, →]` and Down uses `[0, ↘, →]`.
- Overlay steps update from the current axes; only Up/Down anchor positions are saved.

## Export

- Save PNG – exports the rendered canvas at the current size
- Save PDF – uses jsPDF (CDN) to write a PDF sized to the canvas

## Tips

- If the canvas size is large, a preview scale is used internally for responsiveness while maintaining crisp output.
- Increase Triangle Size for presentations or high‑DPI export.
- Use the fixed Up/Down overlays to layer major/minor triangle analyses.

## Development notes

- The lattice math is axial‑like on a triangular grid. Key utilities:
  - `qrToPixel` / `pixelToQR`
  - `solveStepToUV` – express a musical step as lattice offsets
  - `findPeriodVectors` – fundamental translations for repeating patterns
- Strict triangle hit‑testing is barycentric; no nearest‑vertex fallbacks for overlays that draw triangles.

## License

This project is released under a Non‑Commercial license. You are free to use, copy, modify, and distribute this software for personal, educational, or academic research purposes. Commercial use of any kind requires prior written permission from the copyright holder.

See `LICENSE.md` for full terms.
