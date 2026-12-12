// Scene builder: state + tuning + view → a renderer-agnostic list of nodes,
// edges and overlays in screen pixels. Every renderer (canvas, SVG, PNG, PDF)
// draws from this one model. Pure: no DOM.
//
// 2D fills the screen with the k = 0 plane. 3D builds a block of
// coordinates −radius … radius on all three axes and projects it.

import { createProjector, convexHull, coordId } from './geometry.js?v=1.1.0';
import { resolveChordTypes, expandPlacements } from '../overlays/chords.js';
import { resolveScale, commaTest } from '../overlays/scale.js';

const MAX_NODES = 12000;

export function buildScene(state, bundle, view) {
  const { tuning, gens, axes } = bundle;
  const proj = createProjector(state.view.geometry, view);
  const dims = proj.dims;
  const margin = view.spacing * 1.2;

  const scale = resolveScale(state.scale, tuning, axes.map(a => a.text));
  const isComma = commaTest(state.commas, tuning);
  const labelFormat = state.view.labels?.[tuning.domain] || tuning.defaultLabel;

  const nodes = [];
  const nodeIndex = new Map();
  const byKey = new Map();
  let truncated = false;

  function addNode(c) {
    if (dims === 3 && state.view.layers === 'solo' && c[2] !== proj.focus[2]) return;
    const s = proj.project(c);
    if (dims === 2 && (s.x < -margin || s.y < -margin || s.x > view.width + margin || s.y > view.height + margin)) return;
    const pitch = tuning.pitchAt(c, gens);
    const key = tuning.key(pitch);
    const node = {
      c, id: coordId(c), i: c[0], j: c[1], k: c[2],
      layer: dims === 3 ? c[2] - proj.focus[2] : 0,
      x: s.x, y: s.y, depth: s.depth, scale: s.scale,
      pitch, key,
      label: tuning.label(pitch, labelFormat),
      isUnison: tuning.isUnison(pitch),
      inScale: scale.keys ? scale.keys.has(key) : null,
      isComma: isComma ? isComma(pitch, c) : false,
    };
    nodes.push(node);
    nodeIndex.set(node.id, node);
    let list = byKey.get(key);
    if (!list) byKey.set(key, (list = []));
    list.push(node);
  }

  if (dims === 3) {
    // A block of notes around the focus; it moves with the focus, so the whole lattice can be walked.
    const R = proj.radius;
    const [fi, fj, fk] = proj.focus;
    for (let i = fi - R; i <= fi + R; i++) for (let j = fj - R; j <= fj + R; j++) for (let k = fk - R; k <= fk + R; k++) addNode([i, j, k]);
  } else {
    let range = proj.visibleRange(margin);
    const count = (range.iMax - range.iMin + 1) * (range.jMax - range.jMin + 1);
    if (count > MAX_NODES * 4) {
      truncated = true;
      const f = Math.sqrt((MAX_NODES * 4) / count);
      const ci = (range.iMin + range.iMax) / 2, cj = (range.jMin + range.jMax) / 2;
      const hi = (range.iMax - range.iMin) * f / 2, hj = (range.jMax - range.jMin) * f / 2;
      range = { iMin: Math.floor(ci - hi), iMax: Math.ceil(ci + hi), jMin: Math.floor(cj - hj), jMax: Math.ceil(cj + hj) };
    }
    outer: for (let i = range.iMin; i <= range.iMax; i++) {
      for (let j = range.jMin; j <= range.jMax; j++) {
        addNode([i, j, 0]);
        if (nodes.length >= MAX_NODES) { truncated = true; break outer; }
      }
    }
  }

  const edges = [];
  if (state.view.showEdges !== false) {
    const dirs = proj.geometry.edges;
    const colors = proj.geometry.edgeColors;
    for (const n of nodes) {
      for (let a = 0; a < dirs.length; a++) {
        const m = nodeIndex.get(coordId([n.i + dirs[a][0], n.j + dirs[a][1], n.k + dirs[a][2]]));
        if (m) edges.push({ axis: colors[a], x1: n.x, y1: n.y, x2: m.x, y2: m.y, a: n, b: m, depth: (n.depth + m.depth) / 2 });
      }
    }
  }

  const types = state.chords.types;
  const resolved = resolveChordTypes(types, tuning, gens, proj.toLayout, dims);
  const placements = dims === 3 ? state.chords.placements : state.chords.placements.filter(p => !(p.root[2] || 0));
  const instances = expandPlacements(placements, types, resolved, tuning, gens, byKey);
  const typeById = new Map(types.map(t => [t.id, t]));
  const chordShapes = [];
  for (const inst of instances) {
    if (dims === 2 && inst.coords.some(c => c[2])) continue;
    if (dims === 3 && !inst.coords.every(c => nodeIndex.has(coordId(c)))) continue;
    const projected = inst.coords.map(c => proj.project(c));
    const pts = projected.map(p => ({ x: p.x, y: p.y }));
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
    const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
    if (maxX < -margin || maxY < -margin || minX > view.width + margin || minY > view.height + margin) continue;
    const depth = projected.reduce((s, p) => s + p.depth, 0) / projected.length;
    const scaleF = projected.reduce((s, p) => s + p.scale, 0) / projected.length;
    chordShapes.push({ ...inst, color: typeById.get(inst.typeId)?.color || '#1640c8', points: pts, hull: convexHull(pts), depth, scale: scaleF });
  }

  return {
    layerMode: dims === 3 ? (state.view.layers || 'focus') : 'all',
    projector: proj, dims, tuning, gens, axes, nodes, nodeIndex, byKey, edges,
    resolvedChords: resolved, chordShapes, scale, labelFormat, truncated,
    view, display: state.scale?.display || 'highlight', commas: state.commas,
  };
}
