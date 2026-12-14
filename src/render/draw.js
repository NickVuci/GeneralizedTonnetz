// Draw a scene with any painter. Colours come from a palette resolved from
// design-system tokens, so the same code serves both themes and exports.
// Rule: lines and fills (edges, chord shapes, the hover preview) always sit
// under the notes, and edges stop at each note's circle. 3D sorts each group
// back to front and fades distant planes, so it stays a plain vector drawing.

import { coordId, convexHull } from '../lattice/geometry.js';

export function drawScene(p, scene, palette, opts = {}) {
  const { nodes, edges, chordShapes, scale, display, commas } = scene;
  const spacing = scene.view.spacing;
  const vs = opts.viewStyle || {};
  // 3D notes are drawn smaller so the block stays readable, and grow only gently as they
  // come nearer (the square root of their perspective scale), so near notes don't crowd the view.
  const baseR = Math.max(2, spacing * (vs.nodeSize ?? 0.26) * (scene.dims === 3 ? 0.55 : 1));
  const grow = sc => (scene.dims === 3 ? Math.sqrt(sc || 1) : 1);
  const draft = opts.draft;
  const members = draft ? draft.coords.map(c => scene.nodeIndex.get(coordId(c))).filter(Boolean) : [];
  const sounding = draft ? new Set(members.map(n => n.id)) : (opts.sounding || new Set());
  const selectedId = draft?.coords[draft.active] ? coordId(draft.coords[draft.active]) : opts.selected || null;
  const is3d = scene.dims === 3;

  p.clear(opts.transparent ? null : palette.canvas);

  // 3D layer focus: the plane through the focus note is drawn in full and on
  // top; the planes next to it are small, faint and unlabelled, and planes
  // further away are hidden.
  const focusMode = is3d && scene.layerMode === 'focus';
  const layerWeight = layer => (!focusMode || layer === 0 ? 1 : 0.32);
  const focusK = scene.projector.focus ? scene.projector.focus[2] : 0;

  const hidden = n => {
    if (focusMode && Math.abs(n.layer) >= 2) return true;
    if (near(n.scale) <= 0.02) return true;
    if (scale.keys && display === 'hide' && !n.inScale && !n.isUnison) return true;
    if (commas?.enabled && commas.hideOthers && !n.isComma && !n.isUnison) return true;
    return false;
  };
  const dimmed = n => scale.keys && display === 'dim' && !n.inScale;

  // Depth in 3D: 0 for the nearest note, 1 for the farthest.
  let depthT = () => 0;
  if (is3d && nodes.length) {
    let lo = Infinity, hi = -Infinity;
    for (const n of nodes) { lo = Math.min(lo, n.depth); hi = Math.max(hi, n.depth); }
    const span = Math.max(1e-6, hi - lo);
    depthT = d => Math.min(1, Math.max(0, (d - lo) / span));
  }
  // Depth fog for 3D (all layers): nearest items at full strength, farthest at 35%.
  const fog = is3d && !focusMode ? d => 1 - 0.65 * depthT(d) : () => 1;
  // In 3D, notes beyond the nearest part of the view become dots, so the eye goes to the
  // notes close to the viewer: the nearest quarter with every plane shown, 70% of the focused plane.
  // Measured from the camera, so moving or zooming changes which notes these are: a note
  // nearer than the focused note (scale > 1) is a circle, one further back becomes a dot.
  // With every plane shown, only clearly nearer notes stay circles.
  const far = n => is3d && (n.scale || 1) < (focusMode ? 0.92 : 1.12);
  // Notes the camera is passing (much nearer than the focus) fade out and then vanish.
  // They start fading a little nearer than the focus and are gone before they reach you;
  // a line fades by its nearer end, a little sooner than a note.
  const near = sc => (!is3d || !(sc > 1.2) ? 1 : Math.max(0, 1 - (sc - 1.2)));
  const nearLine = (a, b) => (!is3d ? 1 : Math.max(0, 1 - Math.max(0, Math.max(a, b) - 1.1) / 0.9));

  // A note whose label cannot be read at this zoom (long JI ratios far from 1/1)
  // is drawn as a small dot, not a big empty circle. Highlighted notes stay circles.
  const labelFits = n => {
    const r = baseR * grow(n.scale);
    let size = r * (vs.labelScale ?? 0.9);
    const w = p.measure(n.label, { font: palette.fontMono, size, weight: 500 });
    if (w > r * 1.8) size = Math.max(6, size * r * 1.8 / w);
    return size >= 7;
  };
  const isDot = n => {
    if (n._dot === undefined) {
      n._dot = layerWeight(n.layer) === 1 && (far(n) || (!!n.label && vs.nodeStyle !== 'labels'
        && !n.inScale && !n.isComma && !n.isUnison && !labelFits(n)));
    }
    return n._dot && !sounding.has(n.id) && n.id !== selectedId;
  };

  // Drawn radius of a note (shared by notes and edge trimming).
  const radiusOf = n => sounding.has(n.id) ? Math.max(9, baseR * grow(n.scale)) : baseR * grow(n.scale) * (layerWeight(n.layer) < 1 ? 0.42 : isDot(n) ? 0.3 : 1);

  const edgeWidth = Math.max(0.75, spacing / 48) * (vs.edgeWidth ?? 1);
  const drawEdge = e => {
    if (hidden(e.a) || hidden(e.b)) return;
    const dim = dimmed(e.a) || dimmed(e.b);
    const lw = Math.min(layerWeight(e.a.layer), layerWeight(e.b.layer));
    // Stop the line at both circles, so it never runs under or across a note.
    const dx = e.x2 - e.x1, dy = e.y2 - e.y1;
    const len = Math.hypot(dx, dy);
    const ra = radiusOf(e.a), rb = radiusOf(e.b);
    if (len <= ra + rb + 0.5) return;
    const ux = dx / len, uy = dy / len;
    p.line(e.x1 + ux * ra, e.y1 + uy * ra, e.x2 - ux * rb, e.y2 - uy * rb, {
      stroke: palette.axis[e.axis] || palette.hairline,
      width: edgeWidth * (is3d ? grow((e.a.scale + e.b.scale) / 2) : 1) * (lw < 1 ? 0.7 : 1),
      alpha: (dim ? 0.25 : 0.85) * fog(e.depth) * lw * nearLine(e.a.scale, e.b.scale),
    });
  };

  // Every placed chord (a progression step) at full strength; the selected one also gets
  // the blue outline of the draft below. Repeated copies (echoes) are faint and unnumbered.
  const emphasis = c => (c.echo ? 0.35 : 1);
  // Is the background dark? (relative luminance of the canvas colour, from #rrggbb or rgb())
  const dark = (() => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(palette.canvas || '')?.slice(1).map(h => parseInt(h, 16))
      || /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(palette.canvas || '')?.slice(1).map(Number);
    return !!m && (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 < 0.4;
  })();

  const drawChord = c => {
    if (focusMode && c.coords.every(q => Math.abs((q[2] || 0) - focusK) >= 2)) return;
    // Placed chords are a strong wash that fills most of the triangle; copies a light one.
    // On a dark ground a colour sinks, so it needs more of itself to read as bright.
    const look = c.echo ? (dark ? { fill: 0.36, edge: 0.7, inner: 0.5 } : { fill: 0.24, edge: 0.55, inner: 0.4 })
      : (dark ? { fill: 0.8, edge: 1, inner: 0.85 } : { fill: 0.62, edge: 1, inner: 0.75 });
    const pts = c.hull.length >= 3 ? c.hull : c.points;
    const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
    const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
    const k = c.echo ? 0.86 : 0.92;
    const inset = pts.map(q => ({ x: cx + (q.x - cx) * k, y: cy + (q.y - cy) * k }));
    const f = is3d ? near(c.scale) * fog(c.depth) * Math.max(0.25, Math.max(...c.coords.map(q => layerWeight((q[2] || 0) - focusK)))) : 1;
    const w = Math.max(c.echo ? 1.25 : 2, spacing / (c.echo ? 34 : 22)) * grow(c.scale);
    if (inset.length >= 3) {
      p.polygon(inset, { fill: c.color, fillAlpha: look.fill * f, stroke: c.color, width: w, alpha: look.edge * f });
      if (is3d && c.points.length > 3) {
        // show the solid's inner edges too, so a tetrad reads as a tetrahedron
        for (let a = 0; a < c.points.length; a++) for (let b = a + 1; b < c.points.length; b++) {
          const A = c.points[a], B = c.points[b];
          p.line(cx + (A.x - cx) * k, cy + (A.y - cy) * k, cx + (B.x - cx) * k, cy + (B.y - cy) * k, { stroke: c.color, width: w * 0.6, alpha: look.inner * f });
        }
      }
    } else if (inset.length === 2) {
      p.line(inset[0].x, inset[0].y, inset[1].x, inset[1].y, { stroke: c.color, width: Math.max(3, spacing / 10), alpha: look.inner * f });
    }
  };

  // Step numbers at the centre of each shape: "2", or "1·3" for a chord that returns.
  const drawBadge = c => {
    if (!c.steps?.length) return;
    if (focusMode && c.coords.every(q => Math.abs((q[2] || 0) - focusK) >= 2)) return;
    const pts = c.points;
    const cx = pts.reduce((sum, q) => sum + q.x, 0) / pts.length;
    const cy = pts.reduce((sum, q) => sum + q.y, 0) / pts.length;
    const size = Math.min(15, spacing * 0.19) * grow(c.scale);
    if (size < 7) return;
    const nums = c.steps.map(i => i + 1);
    const text = nums.length > 3 ? nums.slice(0, 2).join('·') + '…' : nums.join('·');
    const w = p.measure(text, { font: mono, size, weight: 600 });
    const r = Math.max(size * 0.78, w / 2 + size * 0.35);
    const e = emphasis(c);
    const a = e * (is3d ? fog(c.depth) : 1);
    p.circle(cx, cy, r, { fill: palette.canvas, stroke: c.color, width: Math.max(1, size / 9), alpha: Math.max(0.5, a) });
    p.text(cx, cy + size * 0.04, text, { font: mono, size, weight: 600, fill: e === 1 ? palette.ink : palette.inkMuted, alpha: Math.max(0.6, a) });
  };

  // Dashed preview of the chord a click would place (or remove).
  const drawGhost = g => {
    if (!g || g.points.length < 2) return;
    const pts = g.points;
    const cx = pts.reduce((sum, q) => sum + q.x, 0) / pts.length;
    const cy = pts.reduce((sum, q) => sum + q.y, 0) / pts.length;
    const inset = pts.map(q => ({ x: cx + (q.x - cx) * 0.86, y: cy + (q.y - cy) * 0.86 }));
    p.polygon(inset, {
      fill: g.color, fillAlpha: g.removes ? 0 : 0.12,
      stroke: g.removes ? palette.ink : g.color, width: Math.max(1.5, spacing / 30), dash: [6, 4], alpha: 0.9,
    });
  };

  const mono = palette.fontMono;
  const drawNode = n => {
    if (hidden(n)) return;
    const lw = layerWeight(n.layer);
    const r = radiusOf(n);
    const isSounding = sounding.has(n.id);
    const dim = dimmed(n);
    let fill = vs.nodeStyle === 'labels' ? palette.canvas : palette.surfaceRaised;
    let stroke = vs.nodeStyle === 'labels' ? null : palette.ink;
    let text = palette.ink;
    let dash = null;
    if (n.inScale) { fill = palette.blueSoft; stroke = palette.blue; }
    if (n.isComma) { fill = palette.burgundyWash; stroke = palette.burgundy; dash = [3, 3]; text = palette.burgundyInk; }
    // a vanishing comma also sounds the unison: its comma styling wins
    if (n.isUnison && !n.isComma && vs.markUnison !== false) { fill = palette.gold; stroke = palette.gold; text = palette.onGold; dash = null; }
    if (isSounding) { fill = palette.blue; stroke = palette.blue; text = palette.onBlue; dash = null; }
    // In 3D, fog fades the outline and label but the fill stays opaque so near notes hide far ones.
    const f = is3d ? fog(n.depth) : 1;
    const alpha = near(n.scale) * (isSounding ? 1 : (dim ? 0.3 : 1) * (is3d ? 0.45 + 0.55 * f : 1) * (isSounding || n.id === selectedId ? 1 : lw));
    // A faded note still gets a solid disk in the background colour, so nothing shows through it.
    if (alpha < 1) p.circle(n.x, n.y, r, { fill: palette.canvas });
    if (isDot(n)) {
      // a dot keeps the note's colour role: gold 1/1, burgundy comma, blue scale note
      const role = n.isUnison && vs.markUnison !== false ? palette.gold : n.isComma ? palette.burgundy : n.inScale ? palette.blue : palette.ink;
      p.circle(n.x, n.y, r, { fill: role, alpha: alpha * (role === palette.ink ? 0.7 : 0.9) });
      if (n.id === opts.hovered) p.circle(n.x, n.y, r + 3, { stroke: palette.inkMuted, width: 1.5, alpha: 0.8 });
      return;
    }
    p.circle(n.x, n.y, r, { fill, stroke, width: Math.max(1, r / 9), dash, alpha });
    if (n.id === opts.hovered && n.id !== selectedId) p.circle(n.x, n.y, r + Math.max(2, r / 5), { stroke: palette.inkMuted, width: Math.max(1, r / 10), alpha: 0.8 });
    if (n.id === selectedId) p.circle(n.x, n.y, r + Math.max(2.5, r / 4), { stroke: palette.blue, width: Math.max(1.5, r / 8) });
    if (n.label && (lw === 1 || isSounding || n.id === selectedId)) {
      let size = r * (vs.labelScale ?? 0.9);
      const w = p.measure(n.label, { font: mono, size, weight: 500 });
      const maxW = r * 1.8;
      if (w > maxW) size = Math.max(6, size * maxW / w);
      if (size >= 7) p.text(n.x, n.y + size * 0.04, n.label, { font: mono, size, weight: 500, fill: text, alpha });
    }
  };

  // Redraw chosen vertices last so a foreground note cannot cover them.
  function drawDraft() {
    const points = members.map(n => ({ x: n.x, y: n.y }));
    if (points.length >= 3) {
      const hull = convexHull(points);
      if (hull.length >= 3) p.polygon(hull, { fill: palette.blue, fillAlpha: 0.16, stroke: palette.blue, width: 2 });
    }
    if (points.length > 1) {
      const first = points[0];
      for (const q of points.slice(1)) p.line(first.x, first.y, q.x, q.y, { stroke: palette.blue, width: 2, alpha: 0.85 });
    }
  }
  if (is3d) {
    // Lines first, then notes; each back to front. With layer focus the focused
    // plane comes after the faded planes in both groups, so it is never covered.
    const backToFront = (list, depth) => [...list].sort((a, b) => depth(b) - depth(a));
    const onPlane = e => !focusMode || (e.a.layer === 0 && e.b.layer === 0);
    const byDepth = x => x.depth;
    for (const e of [...backToFront(edges.filter(x => !onPlane(x)), byDepth), ...backToFront(edges.filter(onPlane), byDepth)]) drawEdge(e);
    for (const c of backToFront(chordShapes, byDepth)) drawChord(c);
    drawGhost(opts.ghost);
    if (draft) drawDraft();
    const off = nodes.filter(n => focusMode && n.layer !== 0);
    const on = focusMode ? nodes.filter(n => n.layer === 0) : nodes;
    for (const n of [...backToFront(off, byDepth), ...backToFront(on, byDepth)]) drawNode(n);
    for (const c of backToFront(chordShapes, byDepth)) drawBadge(c);
  } else {
    for (const e of edges) drawEdge(e);
    for (const c of chordShapes) drawChord(c);
    drawGhost(opts.ghost);
    if (draft) drawDraft();
    for (const n of nodes) drawNode(n);
    // Step numbers sit in the empty middle of each shape, above everything else.
    for (const c of chordShapes) drawBadge(c);
  }

  if (draft || is3d && sounding.size) {
    const chosen = nodes.filter(n => sounding.has(n.id) && !hidden(n));
    for (const n of chosen.sort((a,b) => Number(a.id === selectedId) - Number(b.id === selectedId))) {
      drawNode(n);
      if (draft && n.id === coordId(draft.coords[draft.bass])) {
        p.circle(n.x, n.y, radiusOf(n) + 2, { stroke: palette.gold, width: 3 });
      }
    }
  }

  if (opts.caption) {
    const size = Math.max(10, Math.min(p.width, p.height) / 70);
    const pad = size * 1.2;
    p.text(pad, p.height - pad, opts.caption, { font: palette.fontMono, size, weight: 500, fill: palette.inkMuted, align: 'left' });
  }

  if (opts.frame) {
    const f = opts.frame;
    p.polygon([{ x: f.x, y: f.y }, { x: f.x + f.w, y: f.y }, { x: f.x + f.w, y: f.y + f.h }, { x: f.x, y: f.y + f.h }],
      { stroke: palette.burgundy, width: 1.5, dash: [6, 5], alpha: 0.9 });
  }
}

/** Resolve the drawing palette from CSS custom properties on an element. */
export function paletteFromCss(el) {
  const cs = getComputedStyle(el);
  const v = name => cs.getPropertyValue(name).trim();
  return {
    canvas: v('--surface-sunk'),
    surfaceRaised: v('--surface-raised'),
    ink: v('--ink'), inkMuted: v('--ink-muted'), hairline: v('--hairline'),
    blue: v('--blue'), onBlue: v('--on-blue'), blueSoft: v('--blue-soft'),
    gold: v('--gold'), onGold: v('--on-gold'),
    burgundy: v('--burgundy'), burgundyInk: v('--burgundy-ink'), burgundyWash: v('--burgundy-wash'),
    // generator axes 1–3, then derived edges
    axis: [v('--prime-3'), v('--prime-5'), v('--prime-7'), v('--ink-muted')],
    fontMono: v('--font-mono') || 'monospace',
    fontSans: v('--font-sans') || 'sans-serif',
  };
}
