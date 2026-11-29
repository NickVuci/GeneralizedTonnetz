// Draw a scene with any painter. Colours come from a palette resolved from
// design-system tokens, so the same code serves both themes and exports.
// 2D draws in layers (edges, chords, notes). 3D sorts everything back to front
// and fades and shrinks distant items, so it stays a plain vector drawing.

export function drawScene(p, scene, palette, opts = {}) {
  const { nodes, edges, chordShapes, scale, display, commas } = scene;
  const spacing = scene.view.spacing;
  const vs = opts.viewStyle || {};
  // 3D notes are drawn a little smaller so the block stays readable
  const baseR = Math.max(2, spacing * (vs.nodeSize ?? 0.26) * (scene.dims === 3 ? 0.75 : 1));
  const sounding = opts.sounding || new Set();
  const selectedId = opts.selected || null;
  const is3d = scene.dims === 3;

  p.clear(opts.transparent ? null : palette.canvas);

  const hidden = n => {
    if (scale.keys && display === 'hide' && !n.inScale && !n.isUnison) return true;
    if (commas?.enabled && commas.hideOthers && !n.isComma && !n.isUnison) return true;
    return false;
  };
  const dimmed = n => scale.keys && display === 'dim' && !n.inScale;

  // 3D layer focus: the plane through the focus note is drawn in full and on
  // top; the planes next to it are small, faint and unlabelled.
  const focusMode = is3d && scene.layerMode === 'focus';
  const layerWeight = layer => (!focusMode || layer === 0 ? 1 : Math.abs(layer) === 1 ? 0.32 : 0.07);
  const focusK = scene.projector.focus ? scene.projector.focus[2] : 0;

  // Depth fog for 3D (all layers): nearest items at full strength, farthest at 35%.
  let fog = () => 1;
  if (is3d && !focusMode && nodes.length) {
    let lo = Infinity, hi = -Infinity;
    for (const n of nodes) { lo = Math.min(lo, n.depth); hi = Math.max(hi, n.depth); }
    const span = Math.max(1e-6, hi - lo);
    fog = d => 1 - 0.65 * Math.min(1, Math.max(0, (d - lo) / span));
  }

  const edgeWidth = Math.max(0.75, spacing / 48) * (vs.edgeWidth ?? 1);
  const drawEdge = e => {
    if (hidden(e.a) || hidden(e.b)) return;
    const dim = dimmed(e.a) || dimmed(e.b);
    const lw = Math.min(layerWeight(e.a.layer), layerWeight(e.b.layer));
    p.line(e.x1, e.y1, e.x2, e.y2, {
      stroke: palette.axis[e.axis] || palette.hairline,
      width: edgeWidth * (is3d ? (e.a.scale + e.b.scale) / 2 : 1) * (lw < 1 ? 0.7 : 1),
      alpha: (dim ? 0.25 : 0.85) * fog(e.depth) * lw,
    });
  };

  const drawChord = c => {
    const pts = c.hull.length >= 3 ? c.hull : c.points;
    const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
    const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
    const k = 0.86;
    const inset = pts.map(q => ({ x: cx + (q.x - cx) * k, y: cy + (q.y - cy) * k }));
    const f = is3d ? fog(c.depth) * Math.max(0.25, Math.max(...c.coords.map(q => layerWeight((q[2] || 0) - focusK)))) : 1;
    const w = Math.max(1.5, spacing / 28) * (c.scale || 1);
    if (inset.length >= 3) {
      p.polygon(inset, { fill: c.color, fillAlpha: 0.3 * f, stroke: c.color, width: w, alpha: 0.95 * f });
      if (is3d && c.points.length > 3) {
        // show the solid's inner edges too, so a tetrad reads as a tetrahedron
        for (let a = 0; a < c.points.length; a++) for (let b = a + 1; b < c.points.length; b++) {
          const A = c.points[a], B = c.points[b];
          p.line(cx + (A.x - cx) * k, cy + (A.y - cy) * k, cx + (B.x - cx) * k, cy + (B.y - cy) * k, { stroke: c.color, width: w * 0.6, alpha: 0.6 * f });
        }
      }
    } else if (inset.length === 2) {
      p.line(inset[0].x, inset[0].y, inset[1].x, inset[1].y, { stroke: c.color, width: Math.max(3, spacing / 10), alpha: 0.6 * f });
    }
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
    const r = baseR * (n.scale || 1) * (lw < 1 ? 0.55 : 1);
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
    const alpha = (dim ? 0.3 : 1) * (is3d ? 0.45 + 0.55 * f : 1) * (isSounding || n.id === selectedId ? 1 : lw);
    p.circle(n.x, n.y, r, { fill, stroke, width: Math.max(1, r / 9), dash, alpha });
    if (n.id === selectedId) p.circle(n.x, n.y, r + Math.max(2.5, r / 4), { stroke: palette.blue, width: Math.max(1.5, r / 8) });
    if (n.label && (lw === 1 || isSounding || n.id === selectedId)) {
      let size = r * (vs.labelScale ?? 0.9);
      const w = p.measure(n.label, { font: mono, size, weight: 500 });
      const maxW = r * 1.8;
      if (w > maxW) size = Math.max(6, size * maxW / w);
      if (size >= 5) p.text(n.x, n.y + size * 0.04, n.label, { font: mono, size, weight: 500, fill: text, alpha });
    }
  };

  if (is3d) {
    // Back to front; with layer focus the focused plane is a separate pass on top,
    // so faded notes in front of it never cover it.
    const pass = inFocus => {
      const items = [];
      for (const e of edges) if (!focusMode || ((e.a.layer === 0 && e.b.layer === 0) === inFocus)) items.push({ d: e.depth + 0.01, draw: () => drawEdge(e) });
      for (const n of nodes) if (!focusMode || ((n.layer === 0) === inFocus)) items.push({ d: n.depth - 0.01, draw: () => drawNode(n) });
      items.sort((a, b) => b.d - a.d);
      for (const it of items) it.draw();
    };
    if (focusMode) { pass(false); pass(true); } else pass(true);
    // Chords go on top as a translucent layer (far ones first), so a placed
    // tetrad is never lost behind the notes in front of it.
    for (const c of [...chordShapes].sort((a, b) => b.depth - a.depth)) drawChord(c);
    drawGhost(opts.ghost);
  } else {
    for (const e of edges) drawEdge(e);
    for (const c of chordShapes) drawChord(c);
    drawGhost(opts.ghost);
    for (const n of nodes) drawNode(n);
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
