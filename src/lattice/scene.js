// Scene builder: state + tuning + view → a renderer-agnostic list of nodes,
// edges and overlays in screen pixels. Every renderer (canvas, SVG, PNG, PDF)
// draws from this one model. Pure: no DOM.

import { createProjector, convexHull } from './geometry.js';
import { resolveChordTypes, expandPlacements } from '../overlays/chords.js';
import { resolveScale, commaTest } from '../overlays/scale.js';

const MAX_NODES = 12000;

export function buildScene(state, bundle, view) {
  const { tuning, gens, axes } = bundle;
  const proj = createProjector(state.view.geometry, view);
  const margin = view.spacing * 1.2;
  let range = proj.visibleRange(margin);
  const count = (range.iMax - range.iMin + 1) * (range.jMax - range.jMin + 1);
  let truncated = false;
  if (count > MAX_NODES * 4) {
    truncated = true;
    const k = Math.sqrt((MAX_NODES * 4) / count);
    const ci = (range.iMin + range.iMax) / 2, cj = (range.jMin + range.jMax) / 2;
    const hi = (range.iMax - range.iMin) * k / 2, hj = (range.jMax - range.jMin) * k / 2;
    range = { iMin: Math.floor(ci - hi), iMax: Math.ceil(ci + hi), jMin: Math.floor(cj - hj), jMax: Math.ceil(cj + hj) };
  }

  const scale = resolveScale(state.scale, tuning, axes.map(a => a.text));
  const isComma = commaTest(state.commas, tuning);
  const labelFormat = state.view.labels?.[tuning.domain] || (tuning.domain === 'ji' ? 'ratio' : 'steps');

  const nodes = [];
  const nodeIndex = new Map();
  const byKey = new Map();
  for (let i = range.iMin; i <= range.iMax; i++) {
    for (let j = range.jMin; j <= range.jMax; j++) {
      const s = proj.toScreen(i, j);
      if (s.x < -margin || s.y < -margin || s.x > view.width + margin || s.y > view.height + margin) continue;
      const pitch = tuning.pitchAt([i, j], gens);
      const key = tuning.key(pitch);
      const node = {
        i, j, x: s.x, y: s.y, pitch, key,
        label: tuning.label(pitch, labelFormat),
        isUnison: tuning.isUnison(pitch),
        inScale: scale.keys ? scale.keys.has(key) : null,
        isComma: isComma ? isComma(pitch) : false,
      };
      nodes.push(node);
      nodeIndex.set(`${i},${j}`, node);
      let list = byKey.get(key);
      if (!list) byKey.set(key, (list = []));
      list.push(node);
      if (nodes.length >= MAX_NODES) { truncated = true; break; }
    }
    if (nodes.length >= MAX_NODES) break;
  }

  const edges = [];
  if (state.view.showEdges !== false) {
    const dirs = proj.geometry.edges;
    for (const n of nodes) {
      for (let a = 0; a < dirs.length; a++) {
        const m = nodeIndex.get(`${n.i + dirs[a][0]},${n.j + dirs[a][1]}`);
        if (m) edges.push({ axis: a, x1: n.x, y1: n.y, x2: m.x, y2: m.y, a: n, b: m });
      }
    }
  }

  const types = state.chords.types;
  const resolved = resolveChordTypes(types, tuning, gens, proj.toLayout);
  const instances = expandPlacements(state.chords.placements, types, resolved, tuning, gens, byKey);
  const typeById = new Map(types.map(t => [t.id, t]));
  const chordShapes = [];
  for (const inst of instances) {
    const pts = inst.coords.map(([i, j]) => proj.toScreen(i, j));
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
    const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
    if (maxX < -margin || maxY < -margin || minX > view.width + margin || minY > view.height + margin) continue;
    chordShapes.push({ ...inst, color: typeById.get(inst.typeId)?.color || '#1640c8', points: pts, hull: convexHull(pts) });
  }

  return {
    projector: proj, tuning, gens, axes, nodes, nodeIndex, byKey, edges,
    resolvedChords: resolved, chordShapes, scale, labelFormat, truncated,
    view, display: state.scale?.display || 'highlight', commas: state.commas,
  };
}
