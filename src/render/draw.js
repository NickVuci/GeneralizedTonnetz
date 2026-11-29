// Draw a scene with any painter. Colours come from a palette resolved from
// design-system tokens, so the same code serves both themes and exports.

export function drawScene(p, scene, palette, opts = {}) {
  const { nodes, edges, chordShapes, scale, display, commas } = scene;
  const spacing = scene.view.spacing;
  const vs = opts.viewStyle || {};
  const r = Math.max(2, spacing * (vs.nodeSize ?? 0.26));
  const sounding = opts.sounding || new Set();
  const selectedId = opts.selected ? `${opts.selected.i},${opts.selected.j}` : null;

  p.clear(opts.transparent ? null : palette.canvas);

  const hidden = n => {
    if (scale.keys && display === 'hide' && !n.inScale && !n.isUnison) return true;
    if (commas?.enabled && commas.hideOthers && !n.isComma && !n.isUnison) return true;
    return false;
  };
  const dimmed = n => scale.keys && display === 'dim' && !n.inScale;

  // Edges
  const edgeWidth = Math.max(0.75, spacing / 48) * (vs.edgeWidth ?? 1);
  for (const e of edges) {
    if (hidden(e.a) || hidden(e.b)) continue;
    const dim = dimmed(e.a) || dimmed(e.b);
    p.line(e.x1, e.y1, e.x2, e.y2, {
      stroke: palette.axis[e.axis] || palette.hairline,
      width: edgeWidth,
      alpha: dim ? 0.25 : 0.85,
    });
  }

  // Chord overlays (inset toward the centroid, as in GT)
  for (const c of chordShapes) {
    const pts = c.hull.length >= 3 ? c.hull : c.points;
    const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
    const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
    const k = 0.86;
    const inset = pts.map(q => ({ x: cx + (q.x - cx) * k, y: cy + (q.y - cy) * k }));
    if (inset.length >= 3) {
      p.polygon(inset, { fill: c.color, fillAlpha: 0.3, stroke: c.color, width: Math.max(1.5, spacing / 28), alpha: 0.95 });
    } else if (inset.length === 2) {
      p.line(inset[0].x, inset[0].y, inset[1].x, inset[1].y, { stroke: c.color, width: Math.max(3, spacing / 10), alpha: 0.6 });
    }
  }

  // Nodes and labels
  const mono = palette.fontMono;
  for (const n of nodes) {
    if (hidden(n)) continue;
    const id = `${n.i},${n.j}`;
    const isSounding = sounding.has(id);
    const dim = dimmed(n);
    let fill = vs.nodeStyle === 'labels' ? palette.canvas : palette.surfaceRaised;
    let stroke = vs.nodeStyle === 'labels' ? null : palette.ink;
    let text = palette.ink;
    let dash = null;
    if (n.inScale) { fill = palette.blueSoft; stroke = palette.blue; }
    if (n.isComma) { fill = palette.burgundyWash; stroke = palette.burgundy; dash = [3, 3]; text = palette.burgundyInk; }
    if (n.isUnison && vs.markUnison !== false) { fill = palette.gold; stroke = palette.gold; text = palette.onGold; dash = null; }
    if (isSounding) { fill = palette.blue; stroke = palette.blue; text = palette.onBlue; dash = null; }
    const alpha = dim ? 0.3 : 1;
    p.circle(n.x, n.y, r, { fill, stroke, width: Math.max(1, r / 9), dash, alpha });
    if (id === selectedId) p.circle(n.x, n.y, r + Math.max(2.5, r / 4), { stroke: palette.blue, width: Math.max(1.5, r / 8) });

    if (n.label) {
      const base = r * (vs.labelScale ?? 0.9);
      let size = base;
      const w = p.measure(n.label, { font: mono, size, weight: 500 });
      const maxW = r * 1.8;
      if (w > maxW) size = Math.max(6, size * maxW / w);
      if (size >= 5) p.text(n.x, n.y + size * 0.04, n.label, { font: mono, size, weight: 500, fill: text, alpha });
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
    axis: [v('--prime-3'), v('--prime-5'), v('--prime-7')],
    fontMono: v('--font-mono') || 'monospace',
    fontSans: v('--font-sans') || 'sans-serif',
  };
}
