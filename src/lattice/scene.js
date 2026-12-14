// Scene builder: state + tuning + view → a renderer-agnostic list of nodes,
// edges and overlays in screen pixels. Every renderer (canvas, SVG, PNG, PDF)
// draws from this one model. Pure: no DOM.
//
// 2D fills the screen with the k = 0 plane. 3D builds a block of
// independent width and layer counts around the focus note and
// looks at it through a perspective camera. In 3D the scene alone decides how
// big and how visible each note is (see appearance3D), so drawing and picking
// always agree, and nothing pops in or out while the camera moves.

import { createProjector, convexHull, coordId, blockCorners } from './geometry.js?v=1.3.0';
import { smoothstep, NEAR_CLIP } from './camera.js?v=1.3.0';
import { resolveChordTypes, stepShapes } from '../overlays/chords.js';
import { resolveScale, commaTest } from '../overlays/scale.js';

const MAX_NODES = 12000;

// 3D look, in lattice units (one unit = one node spacing) and screen pixels.
export const NODE_RADIUS_3D = 0.55;    // × view.nodeSize: notes are a little smaller in 3D
export const NEAR_FADE_DEFAULT = 2.5;  // notes this close to the camera start to fade
const NEAR_FADE_START = 0.3;           // … and are gone at this fraction of it
const FOG = 0.55;                      // the back of the block keeps 45% of its strength
const LABEL_FADE = [5, 7.5];           // label px size: invisible below, full above; over the same
                                       // range a note with that label grows from a dot to a circle
const MAX_R = 0.2;                     // × nodeSize × focal length: notes near the camera stop growing at about this radius
const DOT = 0.36;                      // a note with an unreadable label is drawn this much smaller
const OFF_PLANE = 0.5;                 // focus mode: neighbouring planes are drawn this much smaller
const PICK_ALPHA = 0.35;               // fainter notes cannot be picked
const FOCUS_WEIGHTS = [1, 0.38, 0.14]; // focus mode: strength by distance from the focused plane

/** Strength of a plane (0 = not drawn) in each layer mode. */
export function layerWeight(mode, layer) {
  if (mode === 'solo') return layer === 0 ? 1 : 0;
  if (mode === 'focus') return FOCUS_WEIGHTS[Math.abs(layer)] ?? 0;
  return 1;
}

// Pitches, labels and highlights depend only on the tuning, the label format,
// the scale and the comma settings, not on the camera. Keep them between frames
// so a moving camera only re-projects.
const noteCache = new WeakMap();
function notesFor(bundle, signature, make) {
  let entry = noteCache.get(bundle);
  if (!entry || entry.signature !== signature) {
    entry = { signature, notes: new Map(), extra: make() };
    noteCache.set(bundle, entry);
  }
  if (entry.notes.size > 60000) entry.notes.clear();
  return entry;
}

export function buildScene(state, bundle, view) {
  const { tuning, gens, axes } = bundle;
  const proj = createProjector(state.view.geometry, view);
  const dims = proj.dims;
  const margin = (view.spacing ?? proj.spacing) * 1.2;
  const layerMode = dims === 3 ? (state.view.layers || 'focus') : 'all';

  const labelFormat = state.view.labels?.[tuning.domain] || tuning.defaultLabel;
  const signature = JSON.stringify([labelFormat, state.scale, state.commas]);
  const cache = notesFor(bundle, signature, () => ({
    scale: resolveScale(state.scale, tuning, axes.map(a => a.text)),
    isComma: commaTest(state.commas, tuning),
  }));
  const { scale, isComma } = cache.extra;
  const hideOutOfScale = !!scale.keys && state.scale?.display === 'hide';
  const hideNonCommas = !!state.commas?.enabled && !!state.commas.hideOthers;

  function note(c, id) {
    let n = cache.notes.get(id);
    if (!n) {
      const pitch = tuning.pitchAt(c, gens);
      const key = tuning.key(pitch);
      const isUnison = tuning.isUnison(pitch);
      const inScale = scale.keys ? scale.keys.has(key) : null;
      const comma = isComma ? isComma(pitch, c) : false;
      n = {
        pitch, key, isUnison, inScale, isComma: comma,
        label: tuning.label(pitch, labelFormat),
        hidden: (hideOutOfScale && !inScale && !isUnison) || (hideNonCommas && !comma && !isUnison),
      };
      cache.notes.set(id, n);
    }
    return n;
  }

  const nodes = [];
  let nodeIndex = new Map();
  let truncated = false;

  function push(node) {
    nodes.push(node);
    if (dims === 2) nodeIndex.set(node.id, node);
  }

  // 3D: the block is a grid, so neighbours are found by index (thousands of edges per frame).
  let grid = null;
  if (dims === 3) {
    const look = appearance3D(state.view, view, proj, layerMode);
    // A block of notes around the focus; it moves with the focus, so the whole lattice can be walked.
    const R = proj.radius;
    const S = 2 * R + 1;
    const K = view.planes ?? R, depth = 2 * K + 1;
    const [fi, fj, fk] = proj.focus;
    grid = { S, depth, i0: fi - R, j0: fj - R, k0: fk - K, cells: new Array(S * S * depth).fill(null) };
    nodeIndex = gridIndex(grid);
    // Project with the camera's basis directly: this runs for every note in every frame.
    const cam = proj.camera;
    const { right: Rt, up: U, forward: F } = cam.basis;
    const P = cam.position;
    const b = proj.geometry.basis;
    const gap = view.planeGap ?? 1;
    const refPpu = proj.spacing;
    for (let k = fk - K; k <= fk + K; k++) {
      if (layerWeight(layerMode, k - fk) <= 0) continue;
      for (let i = fi - R; i <= fi + R; i++) {
        for (let j = fj - R; j <= fj + R; j++) {
          const wx = i * b[0][0] + j * b[1][0] + k * b[2][0] - P.x;
          const wy = i * b[0][1] + j * b[1][1] + k * b[2][1] - P.y;
          const wz = (i * b[0][2] + j * b[1][2] + k * b[2][2]) * gap - P.z;
          const depth = wx * F.x + wy * F.y + wz * F.z;
          if (depth < NEAR_CLIP) continue;
          const ppu = cam.focal / depth;
          const c = [i, j, k];
          const id = coordId(c);
          const n = note(c, id);
          const node = {
            c, id, i, j, k, layer: k - fk,
            x: cam.ox + (wx * Rt.x + wy * Rt.y + wz * Rt.z) * ppu,
            y: cam.oy - (wx * U.x + wy * U.y + wz * U.z) * ppu,
            depth, scale: ppu / refPpu, ppu,
            pitch: n.pitch, key: n.key, label: n.label, isUnison: n.isUnison, inScale: n.inScale, isComma: n.isComma, hidden: n.hidden,
          };
          look(node);
          push(node);
          grid.cells[((i - grid.i0) * S + (j - grid.j0)) * grid.depth + (k - grid.k0)] = node;
        }
      }
    }
    if (state.view.depthFade > 0) fadeDistantNotes(nodes, view, state.view);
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
        const c = [i, j, 0];
        const s = proj.project(c);
        if (s.x < -margin || s.y < -margin || s.x > view.width + margin || s.y > view.height + margin) continue;
        const id = coordId(c);
        const n = note(c, id);
        push({
          c, id, i, j, k: 0, layer: 0, x: s.x, y: s.y, depth: s.depth, scale: s.scale,
          pitch: n.pitch, key: n.key, label: n.label, isUnison: n.isUnison, inScale: n.inScale, isComma: n.isComma, hidden: n.hidden,
        });
        if (nodes.length >= MAX_NODES) { truncated = true; break outer; }
      }
    }
  }

  // Edges: forEachEdge visits them without building a list (3D draws tens of
  // thousands per frame); `edges` builds the list on first use.
  const showEdges = state.view.showEdges !== false;
  const dirs = proj.geometry.edges;
  const colors = proj.geometry.edgeColors;
  const neighbour = grid
    ? (n, d) => {
      const i = n.i + d[0] - grid.i0, j = n.j + d[1] - grid.j0, k = n.k + d[2] - grid.k0;
      return i < 0 || j < 0 || k < 0 || i >= grid.S || j >= grid.S || k >= grid.depth ? null : grid.cells[(i * grid.S + j) * grid.depth + k];
    }
    : (n, d) => nodeIndex.get(coordId([n.i + d[0], n.j + d[1], n.k + d[2]]));
  function forEachEdge(fn) {
    if (!showEdges) return;
    for (const n of nodes) {
      for (let a = 0; a < dirs.length; a++) {
        const m = neighbour(n, dirs[a]);
        if (m) fn(n, m, colors[a]);
      }
    }
  }
  let edges = null;
  const edgeList = () => {
    if (!edges) {
      edges = [];
      forEachEdge((a, b, axis) => edges.push({ axis, x1: a.x, y1: a.y, x2: b.x, y2: b.y, a, b, depth: (a.depth + b.depth) / 2 }));
    }
    return edges;
  };
  // Notes by pitch, for chords repeated on every copy of their root.
  let byKey = null;
  const keyIndex = () => {
    if (!byKey) {
      byKey = new Map();
      for (const n of nodes) {
        let list = byKey.get(n.key);
        if (!list) byKey.set(n.key, (list = []));
        list.push(n);
      }
    }
    return byKey;
  };

  const types = state.chords.types;
  const resolved = resolveChordTypes(types, tuning, gens, proj.toLayout, dims);
  // Every progression step is drawn, with faint copies at equivalent positions (View → Chord copies).
  const instances = stepShapes(state.progression.steps, tuning, gens, state.progression.steps.length && state.view.echoes ? keyIndex() : new Map(), state.view.echoes !== false);
  const chordShapes = [];
  for (const inst of instances) {
    if (dims === 2 && inst.coords.some(c => c[2])) continue;
    let projected;
    let shade = null;
    if (dims === 3) {
      const members = inst.coords.map(c => nodeIndex.get(coordId(c)));
      if (members.some(m => !m)) continue;
      projected = members;
      // as visible as its faintest note, as strong as its strongest plane
      shade = { alpha: Math.min(...members.map(m => m.alpha)), tone: Math.max(...members.map(m => m.tone)) };
      if (shade.alpha < 0.01) continue;
    } else {
      projected = inst.coords.map(c => proj.project(c));
    }
    const pts = projected.map(p => ({ x: p.x, y: p.y }));
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
    const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
    if (maxX < -margin || maxY < -margin || minX > view.width + margin || minY > view.height + margin) continue;
    const depth = projected.reduce((s, p) => s + p.depth, 0) / projected.length;
    const scaleF = projected.reduce((s, p) => s + p.scale, 0) / projected.length;
    chordShapes.push({ ...inst, points: pts, hull: convexHull(pts), depth, scale: scaleF, ...shade });
  }

  return {
    layerMode, projector: proj, dims, tuning, gens, axes, nodes, nodeIndex, forEachEdge,
    get edges() { return edgeList(); },
    get byKey() { return keyIndex(); },
    resolvedChords: resolved, chordShapes, scale, labelFormat, truncated,
    view: dims === 3 ? { ...view, spacing: proj.spacing } : view,
    display: state.scale?.display || 'highlight', commas: state.commas,
  };
}

/** A read-only Map-like index "i,j,k" → node over the 3D block's grid. */
function gridIndex(grid) {
  const at = id => {
    if (typeof id !== 'string') return undefined;
    const p = id.split(',');
    const i = Number(p[0]) - grid.i0, j = Number(p[1]) - grid.j0, k = Number(p[2] || 0) - grid.k0;
    if (!Number.isInteger(i) || !Number.isInteger(j) || !Number.isInteger(k)) return undefined;
    if (i < 0 || j < 0 || k < 0 || i >= grid.S || j >= grid.S || k >= grid.depth) return undefined;
    return grid.cells[(i * grid.S + j) * grid.depth + k] || undefined;
  };
  return { get: at, has: id => at(id) !== undefined };
}

/**
 * How a 3D note looks from this camera. Every value is a smooth function of
 * the note's depth, so zooming and turning fade things in and out instead of
 * switching them on and off.
 *   alpha       see-through: notes near the camera fade out, so it can look past them
 *   tone        strength against the background: planes away from the focus and the
 *               back of the block are fainter but still hide what is behind them
 *   r, dot      drawn radius in px; a note whose label is unreadable shrinks to a dot
 *               (dot = 1) and grows into a circle as the label becomes legible (dot = 0)
 *   labelSize, labelAlpha   the label, fitted into the circle, fades in as it becomes legible
 *   off         on a neighbouring plane in focus mode (small, unlabelled)
 *   onScreen, pickable
 */
function appearance3D(vs, view, proj, layerMode) {
  const nodeR = NODE_RADIUS_3D * (vs.nodeSize ?? 0.26) * (1 + 0.25 * (vs.depthFade ?? 0));
  const labelScale = vs.labelScale ?? 0.9;
  const fade = Math.max(0, vs.nearFade ?? NEAR_FADE_DEFAULT);
  const nearA = NEAR_FADE_START * fade, nearB = fade;
  // Fog runs from the camera's pivot to the back of the block.
  let span = 0;
  for (const p of blockCorners(proj.geometry.id, proj.radius, view.planeGap ?? 1, view.planes)) span = Math.max(span, Math.hypot(p.x, p.y, p.z));
  const fogA = proj.camera.distance, fogB = proj.camera.distance + 1.2 * span;
  const textOnly = vs.nodeStyle === 'labels';
  // Perspective would make the nearest notes fill the screen; ease their size toward a limit
  // instead (relative to the lens, so an export at another size looks the same).
  const maxR = MAX_R * (vs.nodeSize ?? 0.26) * proj.camera.focal;
  const W = view.width, H = view.height;
  const focusMode = layerMode === 'focus';

  return node => {
    const weight = layerWeight(layerMode, node.layer);
    const off = focusMode && node.layer !== 0;
    const alpha = fade > 0 ? smoothstep(nearA, nearB, node.depth) : 1;
    const tone = weight * (1 - FOG * smoothstep(fogA, fogB, node.depth));
    const raw = nodeR * node.ppu * (off ? OFF_PLANE : 1);
    const r = raw / Math.sqrt(1 + (raw / maxR) ** 2);
    let labelSize = 0, labelAlpha = 0, grow = 1;
    if (node.label) {
      // IBM Plex Mono advances 0.6 em per character; the label must fit across the circle.
      let size = r * labelScale;
      const width = 0.6 * size * node.label.length;
      if (width > r * 1.8) size *= (r * 1.8) / width;
      labelSize = size;
      // labels leave before their notes as the camera comes close
      labelAlpha = off ? 0 : smoothstep(LABEL_FADE[0], LABEL_FADE[1], size) * smoothstep(0.3, 0.95, alpha);
      grow = smoothstep(LABEL_FADE[0], LABEL_FADE[1], size);
    }
    const plain = !!node.label && !textOnly && !off && !node.inScale && !node.isComma && !node.isUnison;
    node.r = plain ? r * (DOT + (1 - DOT) * grow) : r;
    node.dot = plain ? 1 - grow : 0;
    node.fullR = r;
    node.alpha = alpha;
    node.tone = tone;
    node.off = off;
    node.labelSize = labelSize;
    node.labelAlpha = labelAlpha;
    node.onScreen = node.x + node.r > 0 && node.y + node.r > 0 && node.x - node.r < W && node.y - node.r < H;
    node.pickable = !node.hidden && node.onScreen && alpha >= PICK_ALPHA && weight >= 0.3;
  };
}

// Use camera depth, so turning the lattice changes which notes stand out.
// Exclude hidden planes and notes the camera has already passed through.
function fadeDistantNotes(nodes, view, { depthFade: amount, nearFade = NEAR_FADE_DEFAULT }) {
  let front = Infinity, back = -Infinity;
  for (const n of nodes) {
    if (n.hidden || n.off) continue;
    // Ease off-screen notes out of the depth range instead of snapping at the viewport edge.
    const outside = Math.max(0, -n.x, n.x - view.width, -n.y, n.y - view.height) / n.ppu;
    front = Math.min(front, Math.max(n.depth, nearFade * 0.85) + outside);
    back = Math.max(back, n.depth);
  }
  if (!Number.isFinite(front)) return;
  // The transition moves from beyond the back to the nearest portion.
  // Keep a minimum depth span while flying through the last few layers.
  const span = Math.max(4, back - front);
  const start = 1 - 0.93 * amount;
  const end = start + 0.1 + 0.42 * (1 - amount);
  for (const n of nodes) {
    const t = (n.depth - front) / span;
    const fade = smoothstep(start, end, t);
    if (!fade) continue;
    n.r = Math.min(n.r, n.fullR * (1 - 0.8 * fade));
    n.dot = Math.max(n.dot, fade);
    n.labelAlpha = Math.min(n.labelAlpha, 1 - fade);
    n.onScreen = n.x + n.r > 0 && n.y + n.r > 0 && n.x - n.r < view.width && n.y - n.r < view.height;
    n.pickable = n.pickable && n.onScreen;
  }
}
