// Draw a scene with any painter. Colours come from a palette resolved from
// design-system tokens, so the same code serves both themes and exports.
// Rule: lines and fills (edges, chord shapes, the hover preview) always sit
// under the notes, and edges stop at each note's circle. 3D sorts the notes
// back to front and takes each note's size and visibility from the scene, so
// it stays a plain vector drawing.

import { coordId, convexHull } from '../lattice/geometry.js?v=1.3.0';
import { layerWeight } from '../lattice/scene.js?v=1.3.0';

export function drawScene(p, scene, palette, opts = {}) {
  const vs = opts.viewStyle || {};
  const draft = opts.draft;
  const members = draft ? draft.coords.map(c => scene.nodeIndex.get(coordId(c))).filter(Boolean) : [];
  const dark = (() => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(palette.canvas || '')?.slice(1).map(h => parseInt(h, 16))
      || /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(palette.canvas || '')?.slice(1).map(Number);
    return !!m && (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 < 0.4;
  })();
  const ctx = {
    dark,
    p, scene, palette, opts, vs, draft, members,
    sounding: draft ? new Set(members.map(n => n.id)) : (opts.sounding || new Set()),
    selectedId: draft?.coords[draft.active] ? coordId(draft.coords[draft.active]) : opts.selected || null,
    dimmed: n => !!scene.scale.keys && scene.display === 'dim' && !n.inScale,
  };

  p.clear(opts.transparent ? null : palette.canvas);
  if (scene.dims === 3) draw3D(ctx);
  else draw2D(ctx);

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

/** Fill, outline and label colours of a note. */
function noteColors(n, { palette, vs }, sounding) {
  let fill = vs.nodeStyle === 'labels' ? palette.canvas : palette.surfaceRaised;
  let stroke = vs.nodeStyle === 'labels' ? null : palette.ink;
  let text = palette.ink;
  let dash = null;
  if (n.inScale) { fill = palette.blueSoft; stroke = palette.blue; }
  if (n.isComma) { fill = palette.burgundyWash; stroke = palette.burgundy; dash = [3, 3]; text = palette.burgundyInk; }
  // a vanishing comma also sounds the unison: its comma styling wins
  if (n.isUnison && !n.isComma && vs.markUnison !== false) { fill = palette.gold; stroke = palette.gold; text = palette.onGold; dash = null; }
  if (sounding) { fill = palette.blue; stroke = palette.blue; text = palette.onBlue; dash = null; }
  return { fill, stroke, text, dash };
}

/**
 * The label at the largest size (up to its natural size) that fits across the circle.
 * `linear` measures once at a reference size and scales (3D: every note has its own size).
 */
const REF_SIZE = 100;
function fitLabel(p, n, r, { palette, vs }, linear = false) {
  let size = r * (vs.labelScale ?? 0.9);
  const w = linear
    ? p.measure(n.label, { font: palette.fontMono, size: REF_SIZE, weight: 500 }) * size / REF_SIZE
    : p.measure(n.label, { font: palette.fontMono, size, weight: 500 });
  if (w > r * 1.8) size *= (r * 1.8) / w;
  return size;
}

// Dashed preview of the chord a click would place (or remove).
function drawGhost({ p, palette, scene }, g) {
  if (!g || g.points.length < 2) return;
  const pts = g.points;
  const cx = pts.reduce((sum, q) => sum + q.x, 0) / pts.length;
  const cy = pts.reduce((sum, q) => sum + q.y, 0) / pts.length;
  const inset = pts.map(q => ({ x: cx + (q.x - cx) * 0.86, y: cy + (q.y - cy) * 0.86 }));
  p.polygon(inset, {
    fill: g.color, fillAlpha: g.removes ? 0 : 0.12,
    // (3D: the scale at the pivot grows without bound as the camera closes in)
    stroke: g.removes ? palette.ink : g.color, width: Math.max(1.5, scene.dims === 3 ? Math.min(3, scene.view.spacing / 30) : scene.view.spacing / 30), dash: [6, 4], alpha: 0.9,
  });
}

// The chord being built or the selected progression step.
function drawDraft({ p, palette, members }) {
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

function drawBadge({ p, palette, scene }, c) {
  const mono = palette.fontMono;
  const spacing = scene.dims === 3 ? scene.projector.spacing : scene.view.spacing;
  if (!c.steps?.length) return;
  const pts = c.points;
  const cx = pts.reduce((sum, q) => sum + q.x, 0) / pts.length;
  const cy = pts.reduce((sum, q) => sum + q.y, 0) / pts.length;
  const size = Math.min(15, spacing * 0.19) * Math.min(1.5, c.scale || 1);
  if (size < 7) return;
  const nums = c.steps.map(i => i + 1);
  const text = nums.length > 3 ? nums.slice(0, 2).join('·') + '…' : nums.join('·');
  const w = p.measure(text, { font: mono, size, weight: 600 });
  const r = Math.max(size * 0.78, w / 2 + size * 0.35);
  const a = (c.alpha ?? 1) * (c.tone ?? 1);
  p.circle(cx, cy, r, { fill: palette.canvas, stroke: c.color, width: Math.max(1, size / 9), alpha: a });
  p.text(cx, cy + size * 0.04, text, { font: mono, size, weight: 600, fill: palette.ink, alpha: a });
}

function drawChordShape(ctx, c, strength, width, is3d, pairWidth = width * 2) {
  const { p, dark } = ctx;
  // Placed chords are a strong wash that fills most of the triangle; copies a light one.
  // On a dark ground a colour sinks, so it needs more of itself to read as bright.
  const look = c.echo ? (dark ? { fill: 0.36, edge: 0.7, inner: 0.5 } : { fill: 0.24, edge: 0.55, inner: 0.4 })
    : (dark ? { fill: 0.8, edge: 1, inner: 0.85 } : { fill: 0.62, edge: 1, inner: 0.75 });
  const pts = c.hull.length >= 3 ? c.hull : c.points;
  const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
  const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
  const k = c.echo ? 0.86 : 0.92;
  const inset = pts.map(q => ({ x: cx + (q.x - cx) * k, y: cy + (q.y - cy) * k }));
  if (inset.length >= 3) {
    p.polygon(inset, { fill: c.color, fillAlpha: look.fill * strength, stroke: c.color, width, alpha: look.edge * strength });
    if (is3d && c.points.length > 3) {
      // show the solid's inner edges too, so a tetrad reads as a tetrahedron
      for (let a = 0; a < c.points.length; a++) for (let b = a + 1; b < c.points.length; b++) {
        const A = c.points[a], B = c.points[b];
        p.line(cx + (A.x - cx) * k, cy + (A.y - cy) * k, cx + (B.x - cx) * k, cy + (B.y - cy) * k, { stroke: c.color, width: width * 0.6, alpha: look.inner * strength });
      }
    }
  } else if (inset.length === 2) {
    p.line(inset[0].x, inset[0].y, inset[1].x, inset[1].y, { stroke: c.color, width: pairWidth, alpha: look.inner * strength });
  }
}

// ── 2D ──
function draw2D(ctx) {
  const { p, scene, palette, opts, vs, draft, sounding, selectedId, dimmed } = ctx;
  const { nodes, edges, chordShapes } = scene;
  const spacing = scene.view.spacing;
  const baseR = Math.max(2, spacing * (vs.nodeSize ?? 0.26));

  // A note whose label cannot be read at this zoom (long JI ratios far from 1/1)
  // is drawn as a small dot, not a big empty circle. Highlighted notes stay circles.
  const isDot = n => {
    if (n._dot === undefined) {
      n._dot = !!n.label && vs.nodeStyle !== 'labels' && !n.inScale && !n.isComma && !n.isUnison
        && fitLabel(p, n, baseR, ctx) < 7;
    }
    return n._dot && !sounding.has(n.id) && n.id !== selectedId;
  };
  const radiusOf = n => sounding.has(n.id) ? Math.max(11, baseR) : baseR * (isDot(n) ? 0.3 : 1);

  const edgeWidth = Math.max(0.75, spacing / 48) * (vs.edgeWidth ?? 1);
  for (const e of edges) {
    if (e.a.hidden || e.b.hidden) continue;
    // Stop the line at both circles, so it never runs under or across a note.
    const dx = e.x2 - e.x1, dy = e.y2 - e.y1;
    const len = Math.hypot(dx, dy);
    const ra = radiusOf(e.a), rb = radiusOf(e.b);
    if (len <= ra + rb + 0.5) continue;
    const ux = dx / len, uy = dy / len;
    p.line(e.x1 + ux * ra, e.y1 + uy * ra, e.x2 - ux * rb, e.y2 - uy * rb, {
      stroke: palette.axis[e.axis] || palette.hairline, width: edgeWidth,
      alpha: dimmed(e.a) || dimmed(e.b) ? 0.25 : 0.85,
    });
  }
  for (const c of chordShapes) drawChordShape(ctx, c, 1, Math.max(1.5, spacing / 28), false, Math.max(3, spacing / 10));
  drawGhost(ctx, opts.ghost);
  if (draft) drawDraft(ctx);

  const mono = palette.fontMono;
  const drawNode = n => {
    if (n.hidden) return;
    const r = radiusOf(n);
    const isSounding = sounding.has(n.id);
    const { fill, stroke, text, dash } = noteColors(n, ctx, isSounding);
    const alpha = isSounding ? 1 : (dimmed(n) ? 0.3 : 1);
    // A faded note still gets a solid disk in the background colour, so nothing shows through it.
    if (alpha < 1) p.circle(n.x, n.y, r, { fill: palette.canvas });
    if (isDot(n)) {
      p.circle(n.x, n.y, r, { fill: palette.ink, alpha: alpha * 0.7 });
      if (n.id === opts.hovered) p.circle(n.x, n.y, r + 3, { stroke: palette.inkMuted, width: 1.5, alpha: 0.8 });
      return;
    }
    p.circle(n.x, n.y, r, { fill, stroke, width: Math.max(1, r / 9), dash, alpha });
    if (n.id === opts.hovered && n.id !== selectedId) p.circle(n.x, n.y, r + Math.max(2, r / 5), { stroke: palette.inkMuted, width: Math.max(1, r / 10), alpha: 0.8 });
    if (n.id === selectedId) p.circle(n.x, n.y, r + Math.max(2.5, r / 4), { stroke: palette.blue, width: Math.max(1.5, r / 8) });
    if (n.label) {
      const size = Math.max(6, fitLabel(p, n, r, ctx));
      if (size >= 7) p.text(n.x, n.y + size * 0.04, n.label, { font: mono, size, weight: 500, fill: text, alpha });
    }
  };
  for (const n of nodes) drawNode(n);

  if (draft) {
    for (const n of nodes.filter(n => sounding.has(n.id) && !n.hidden).sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId))) {
      drawNode(n);
      if (n.id === coordId(draft.coords[draft.bass])) p.circle(n.x, n.y, radiusOf(n) + 2, { stroke: palette.gold, width: 3 });
    }
  }
  for (const c of chordShapes) drawBadge(ctx, c);
}

// ── 3D ──
// Every note brings two strengths from the scene: alpha (see-through, for notes
// close to the camera) and tone (faint but opaque, for other planes and the back
// of the block). Sizes come from the perspective, so they change smoothly.
function draw3D(ctx) {
  const { p, scene, palette, opts, vs, draft, sounding, selectedId, dimmed } = ctx;
  const { nodes, chordShapes } = scene;
  const focusMode = scene.layerMode === 'focus';
  const emphasised = n => sounding.has(n.id) || n.id === selectedId;
  const radiusOf = n => sounding.has(n.id) ? Math.max(11, n.fullR) : n.id === selectedId ? n.fullR : n.r;
  const seeOf = n => (emphasised(n) ? Math.max(n.alpha, 0.85) : n.alpha);
  const W = p.width, H = p.height;

  // Edges, batched by colour, strength and width: thousands of lines in a few strokes.
  const batches = new Map();
  const widthScale = vs.edgeWidth ?? 1;
  const edge = (a, b, axis) => {
    if (a.hidden || b.hidden) return;
    const see = Math.min(a.alpha, b.alpha);
    const strength = see * Math.min(a.tone, b.tone) * (dimmed(a) || dimmed(b) ? 0.3 : 0.85);
    if (strength < 0.01) return;
    if ((a.x < 0 && b.x < 0) || (a.y < 0 && b.y < 0) || (a.x > W && b.x > W) || (a.y > H && b.y > H)) return;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ra = radiusOf(a), rb = radiusOf(b);
    if (len <= ra + rb + 0.5) return;
    const ux = dx / len, uy = dy / len;
    const width = Math.min(4, Math.max(0.6, (a.ppu + b.ppu) / 96)) * widthScale * (a.off || b.off ? 0.7 : 1);
    const ai = Math.round(strength * 24), wi = Math.round(width * 4);
    const key = (axis * 64 + ai) * 256 + wi;
    let batch = batches.get(key);
    if (!batch) batches.set(key, (batch = { stroke: palette.axis[axis] || palette.hairline, alpha: ai / 24, width: wi / 4, seg: [] }));
    batch.seg.push(a.x + ux * ra, a.y + uy * ra, b.x - ux * rb, b.y - uy * rb);
  };
  if (scene.forEachEdge) scene.forEachEdge(edge);
  else for (const e of scene.edges) edge(e.a, e.b, e.axis);
  for (const b of [...batches.values()].sort((x, y) => x.alpha - y.alpha || x.width - y.width)) {
    const style = { stroke: b.stroke, width: b.width, alpha: b.alpha };
    if (p.lines) p.lines(b.seg, style);
    else for (let k = 0; k < b.seg.length; k += 4) p.line(b.seg[k], b.seg[k + 1], b.seg[k + 2], b.seg[k + 3], style);
  }

  // Chord shapes, back to front, faded with their notes.
  const backToFront = list => [...list].sort((a, b) => b.depth - a.depth);
  for (const c of backToFront(chordShapes)) {
    if (focusMode && Math.max(...c.coords.map(q => layerWeight('focus', (q[2] || 0) - scene.projector.focus[2]))) < 0.3) continue;
    const strength = (c.alpha ?? 1) * Math.max(0.25, c.tone ?? 1);
    if (strength < 0.01) continue;
    drawChordShape(ctx, c, strength, Math.min(5, Math.max(1.5, scene.view.spacing / 28) * (c.scale || 1)), true);
  }
  drawGhost(ctx, opts.ghost);
  if (draft) drawDraft(ctx);

  const mono = palette.fontMono;
  const drawNode = n => {
    if (n.hidden) return;
    const r = radiusOf(n);
    if (n.x + r < 0 || n.y + r < 0 || n.x - r > W || n.y - r > H) return;
    const isSounding = sounding.has(n.id);
    const strong = emphasised(n);
    const see = seeOf(n);
    if (see < 0.01) return;
    const strength = strong ? 1 : n.tone * (dimmed(n) ? 0.3 : 1);
    const { fill, stroke, text, dash } = noteColors(n, ctx, isSounding);
    // The note hides what lies behind it even when it is faint; only nearness makes it see-through.
    if (strength < 1) p.circle(n.x, n.y, r, { fill: palette.canvas, alpha: see });
    if (vs.nodeStyle === 'labels' && !isSounding && !n.inScale && !n.isComma && !(n.isUnison && vs.markUnison !== false)) {
      // Text only: until the label is legible, show a dot so the note does not vanish.
      const dot = 1 - n.labelAlpha;
      if (dot > 0.01) p.circle(n.x, n.y, Math.max(1.5, r * 0.3), { fill: palette.ink, alpha: see * strength * 0.7 * dot });
    } else {
      p.circle(n.x, n.y, r, { fill, stroke, width: Math.max(0.75, Math.min(r / 9, 4)), dash, alpha: see * strength });
      // An unreadable note is a dark dot, like in 2D; it lightens into a circle as its label appears.
      const dot = strong ? 0 : n.dot || 0;
      if (dot > 0.01) p.circle(n.x, n.y, r, { fill: palette.ink, alpha: see * strength * 0.55 * dot });
    }
    if (n.id === opts.hovered && n.id !== selectedId) p.circle(n.x, n.y, r + Math.max(2, r / 5), { stroke: palette.inkMuted, width: Math.max(1, Math.min(r / 10, 3)), alpha: 0.8 * see });
    if (n.id === selectedId) p.circle(n.x, n.y, r + Math.max(2.5, r / 4), { stroke: palette.blue, width: Math.max(1.5, Math.min(r / 8, 4)), alpha: see });
    // Labels fade in as they become legible, and out faster than the note near the camera.
    // A sounding or selected note is always labelled, even on a faded plane.
    const legible = strong ? 1 : n.labelAlpha;
    if (n.label && legible > 0.01) {
      // quarter-pixel sizes: few distinct fonts per frame, no visible difference
      const size = Math.round(fitLabel(p, n, r, ctx, true) * 4) / 4;
      const alpha = see * strength * legible;
      if (size >= 4 && alpha > 0.01) p.text(n.x, n.y + size * 0.04, n.label, { font: mono, size, weight: 500, fill: text, alpha });
    }
  };
  // With layer focus the focused plane comes after the faded planes, so it is never covered.
  const off = focusMode ? nodes.filter(n => n.off) : [];
  const on = focusMode ? nodes.filter(n => !n.off) : nodes;
  for (const n of [...backToFront(off), ...backToFront(on)]) drawNode(n);

  // Chosen notes go on top, so a note in front cannot cover them.
  if (draft || sounding.size) {
    const chosen = nodes.filter(n => sounding.has(n.id) && !n.hidden);
    for (const n of backToFront(chosen).sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId))) {
      drawNode(n);
      if (draft && n.id === coordId(draft.coords[draft.bass])) p.circle(n.x, n.y, radiusOf(n) + 2, { stroke: palette.gold, width: 3, alpha: seeOf(n) });
    }
  }
  for (const c of backToFront(chordShapes)) drawBadge(ctx, c);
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
