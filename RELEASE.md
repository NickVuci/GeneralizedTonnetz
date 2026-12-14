# Generalized Tonnetz 1.3.0

[Play the 22edo example](https://generalizedtonnetz.nickvuci.com/?demo=22edo) or [start a progression](https://generalizedtonnetz.nickvuci.com/).

## One mode for chords and progressions in 1.3.0

- The separate overlay and **Progression** modes are now one. Every chord tapped onto the lattice becomes the next step, and every step stays drawn on the lattice with its number. Every placed chord is drawn at full strength and the selected step also has a blue outline.
- The progression track is always shown below the lattice, with only the step controls. Play, Loop, Tempo and Open in XenStudio moved to a **Playback** menu in the top bar. Drag a step to reorder it (on touch, hold it first). A step's width follows its beats.
- A tap toggles: tapping a chord that is already in the progression removes it (Undo brings it back). To repeat a chord later, such as I–IV–I, use **Repeat** or **Insert**. With **Play**, tapping a chord selects its step.
- Every placed chord also shows faintly wherever the same pitch classes appear on the lattice (**View → Chord copies** turns this off). The copies have no number and taps pass through them. The per-chord Repeat everywhere setting is gone. **Fill scale** adds the chord on each scale degree where it fits, in pitch order.
- 3D: turning wraps all the way around, and the lattice is a fixed block that only grows when you change **View → Width** (notes across each plane) or **Layers** (planes). Notes far from the viewer become dots.
- Chords placed in earlier versions, old share links and imported EDO Lattice presets open as steps, in the order they were placed. A repeated chord becomes one step per pitch class. `?mode=progression` links still open.

## Current view export in 1.0.1

## Current view export in 1.0.1

**Export** opens on **Current view** for new and saved setups. Its preview and downloads follow the visible lattice, including the selected progression step and bass ring. **Custom** keeps the saved page, theme override, transparency and caption options.

## Musical workflow

- Explore equal divisions, just intonation and eleven rank-2 temperaments on triangular, square, prismatic and tetrahedral lattices. Try the scale, MOS and comma tools in **Scale**.
- Tap chords in order. Repeated taps preserve repeated chords. Choose a bass and a duration per step, reorder, audition or undo. Changing the tuning revoices the same vertices.
- Open **XenStudio** and press **Play**. The two editable parts share the tempo and beat positions. The bass defaults to the first vertex, normally two octaves lower. A non-octave tuning uses a whole number of equaves. The upper part starts at the first vertex and voices the other classes above it.
- Save a named setup, copy a link, or export a JSON preset. PNG, SVG and PDF export the visible lattice artwork. Fonts and the PDF exporter are bundled locally.

## Compatibility and limits

- The previous site's triangle links and saved sequences retain bass choices, durations, reference frequency and BPM. The experimental JI branch's ratio axes, period and label mode also import. Legacy page styling and sidebar positions do not transfer to the new design.
- A progression holds up to 128 steps, each with 1–16 upper vertices and a duration from half a beat to eight beats in half-beat increments. Tempo ranges from 30 to 300 BPM. The default step is two beats.
- XenStudio receives degree anchors for equal divisions and supported exact JI ratios. Continuous temperament pitches and ratios beyond the link's precision or inventory limits use absolute frequencies with beat anchors. Those pitches can be edited but do not track subsequent tuning changes inside XenStudio. The link describes a one-time import.
- The [XenStudio importer](https://github.com/NickVuci/XenCore/commit/1108bb3eb96d9772ae948fb746fee7d86bc1c316) also accepts the earlier triangle link format.

## Verification

Run `npm test` and `npm run test:browser` with Playwright and Chromium installed. Set `CHROMIUM_PATH` to select a local Chromium executable. Browser checks include actual touch input under emulation, progression editing, reload, undo, old links and all four download formats. Playback checks cover 22edo, JI, Magic and a 3D JI tetrad. Physical-device listening remains unverified.
