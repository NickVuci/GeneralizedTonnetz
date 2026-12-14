// One chord model for every domain and geometry.
// A chord type is either a fixed shape (coordinate offsets from the root, like
// GT's Up/Down triangles) or a list of pitches ("0 4 7", "4:5:6", "1/1 5/4 3/2").
// Pitch lists are resolved once to the closest shape around the root, so every
// chord then behaves the same way: click inside it to add it to the progression,
// faint copies at every equivalent position, fill from a scale. Pure: no DOM.

import { layoutFor, getGeometry } from '../lattice/geometry.js';

// Offsets are [i, j, k]. Tetrads use the third axis, so they need a 3D layout.
export const BUILTIN_SHAPES = {
  up: { offsets: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], description: 'root · → · ↗', dims: 2 },
  down: { offsets: [[0, 0, 0], [1, 0, 0], [1, -1, 0]], description: 'root · → · ↘', dims: 2 },
  otonal: { offsets: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], description: 'root · → · ↗ · ↑', dims: 3 },
  utonal: { offsets: [[0, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 0, -1]], description: 'root · ← · ↙ · ↓', dims: 3 },
};
export const BUILTIN_IDS = Object.keys(BUILTIN_SHAPES);

export const CHORD_PALETTE = ['#3d6bff', '#2fa88a', '#d9783a', '#8e6bd6', '#d04fb0', '#4f86d9', '#d1a246'];

export function defaultChordTypes() {
  return [
    { id: 'up', name: 'Up', shape: 'up', pitches: '', color: '#3d6bff', repeat: false },
    { id: 'down', name: 'Down', shape: 'down', pitches: '', color: '#2fa88a', repeat: false },
    { id: 'otonal', name: 'Otonal', shape: 'otonal', pitches: '', color: '#d9783a', repeat: false },
    { id: 'utonal', name: 'Utonal', shape: 'utonal', pitches: '', color: '#8e6bd6', repeat: false },
  ];
}

/** Split a chord pitch list: "0 4 7", "0,4,7", "4:5:6", "1/1 5/4 3/2". */
export function splitChordPitches(text) {
  const t = String(text || '').trim();
  if (!t) return [];
  const otonal = /^\d+(?:\s*:\s*\d+)+$/.exec(t);
  if (otonal) {
    const parts = t.split(':').map(s => s.trim());
    const base = parts[0];
    return parts.map(p => `${p}/${base}`);
  }
  return t.split(/[\s,;]+/).filter(Boolean);
}

/**
 * Resolve each chord type against the current tuning. Returns a Map id → resolved:
 * { id, offsets: [[i,j,k]], pitchLabels: string[], error: string|null, needs3d: bool }
 * dims is 2 or 3: in 2D chords are searched for, and drawn, in the k = 0 plane only.
 */
export function resolveChordTypes(types, tuning, gens, toLayout, dims = 2) {
  const out = new Map();
  const searchRadius = dims === 3 ? 4 : 8;
  for (const t of types) {
    if (t.shape && BUILTIN_SHAPES[t.shape]) {
      const shape = BUILTIN_SHAPES[t.shape];
      const offsets = shape.offsets;
      if (shape.dims > dims) {
        out.set(t.id, { id: t.id, offsets: [], pitchLabels: [], error: 'Needs a 3D layout', needs3d: true });
        continue;
      }
      out.set(t.id, {
        id: t.id, offsets, error: null, needs3d: false,
        pitchLabels: offsets.map(o => tuning.label(tuning.pitchAt(o, gens), tuning.defaultLabel)),
      });
      continue;
    }
    try {
      const tokens = splitChordPitches(t.pitches);
      if (tokens.length < 2) throw new Error('A chord needs at least two pitches');
      const pitches = tokens.map(tok => tuning.resolveInterval(tok));
      const offsets = [];
      for (const p of pitches) {
        const o = nearestCoordsWithPitch(p, tuning, gens, toLayout, searchRadius, dims);
        if (!o) throw new Error(`${tuning.label(p, tuning.defaultLabel)} is not on this lattice`);
        offsets.push(o);
      }
      const unique = dedupeOffsets(offsets);
      out.set(t.id, {
        id: t.id, offsets: unique, error: null, needs3d: false,
        pitchLabels: pitches.map(p => tuning.label(p, tuning.defaultLabel)),
      });
    } catch (err) {
      out.set(t.id, { id: t.id, offsets: [], pitchLabels: [], error: err.message, needs3d: false });
    }
  }
  return out;
}

function dedupeOffsets(offsets) {
  const seen = new Set();
  return offsets.filter(o => {
    const k = o.join(',');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Closest lattice coordinates (to the origin, in layout distance) holding pitch p. Deterministic. */
export function nearestCoordsWithPitch(p, tuning, gens, toLayout, radius = 8, dims = 2) {
  const key = tuning.key(p);
  const kr = dims === 3 ? radius : 0;
  let best = null;
  for (let i = -radius; i <= radius; i++) {
    for (let j = -radius; j <= radius; j++) {
      for (let k = -kr; k <= kr; k++) {
        const c = [i, j, k];
        if (tuning.key(tuning.pitchAt(c, gens)) !== key) continue;
        const l = toLayout(i, j, k);
        const d = l.x * l.x + l.y * l.y + l.z * l.z;
        const m = Math.abs(i) + Math.abs(j) + Math.abs(k);
        if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) < 1e-9 && (m < best.m || (m === best.m && compareDesc(c, best.c) > 0)))) {
          best = { c, d, m };
        }
      }
    }
  }
  return best ? best.c : null;
}

function compareDesc(a, b) {
  for (let x = 0; x < 3; x++) if (a[x] !== b[x]) return a[x] - b[x];
  return 0;
}

const add = (r, o) => [r[0] + o[0], r[1] + o[1], (r[2] || 0) + (o[2] || 0)];

/**
 * Roots (visible nodes) where every chord tone is in the scale.
 * With `repeat`, one root per pitch class is enough.
 */
export function rootsInScale(type, res, nodes, scaleKeys, tuning, gens) {
  if (!scaleKeys || !res || res.error) return [];
  const roots = [];
  const seenKeys = new Set();
  for (const n of nodes) {
    const ok = res.offsets.every(o => scaleKeys.has(tuning.key(tuning.pitchAt(add(n.c, o), gens))));
    if (!ok) continue;
    if (type.repeat) {
      if (seenKeys.has(n.key)) continue;
      seenKeys.add(n.key);
    }
    roots.push(n.c);
  }
  return roots;
}

const STEP_LIMIT = 128;
const inReach = c => c.every(n => Number.isInteger(n) && Math.abs(n) <= 512);

/**
 * Turn placed chords (earlier versions, imported presets) into progression steps,
 * after any existing steps and in the order they were placed. A repeated type
 * needs one step per pitch class: its copies are drawn at every equivalent position.
 * `bundle` is { tuning, gens }. Returns a new state with no placements left.
 */
export function placementsToSteps(state, bundle) {
  const { types, placements } = state.chords;
  if (!placements?.length) return state;
  const { tuning, gens } = bundle;
  const geometry = state.view.geometry;
  const resolved = resolveChordTypes(types, tuning, gens, layoutFor(geometry), getGeometry(geometry).dims);
  const steps = [...state.progression.steps];
  const seen = new Set();
  for (const pl of placements) {
    if (steps.length >= STEP_LIMIT) break;
    const type = types.find(t => t.id === pl.typeId);
    const res = resolved.get(pl.typeId);
    if (!type || !res || (res.error && !res.needs3d)) continue;
    // A tetrad placed in 3D stays a step in a 2D layout (it is simply not drawn there).
    const offsets = res.needs3d ? BUILTIN_SHAPES[type.shape].offsets : res.offsets;
    if (!offsets.length) continue;
    const key = type.repeat ? `${type.id}|${tuning.key(tuning.pitchAt(pl.root, gens))}` : `${type.id}|${pl.root.join()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const coords = offsets.map(o => add(pl.root, o));
    if (!coords.every(inReach)) continue;
    steps.push({ name: type.name, color: type.color, typeId: type.id, coords, bass: 0, ticks: 4 });
  }
  return { ...state, chords: { ...state.chords, placements: [] }, progression: { ...state.progression, steps } };
}

// Faint copies are capped so a long progression in a fine EDO stays quick to draw.
const MAX_ECHOES = 3000;

/**
 * Steps of the progression as drawable shapes. Steps with the same notes share
 * one shape that lists every step number. With `echoes`, every step also gets
 * faint copies (echo: true) at every visible position with the same pitch classes.
 * byKey: Map pitchKey → visible nodes. Returns [{ coords, color, typeId, steps, echo }]
 */
export function stepShapes(steps, tuning, gens, byKey, echoes = true) {
  const shapes = new Map();
  const id = coords => coords.map(c => `${c[0]},${c[1]},${c[2] || 0}`).sort().join(';');
  steps.forEach((step, i) => {
    const k = id(step.coords);
    const shape = shapes.get(k);
    if (shape) shape.steps.push(i);
    else {
      shapes.set(k, { coords: step.coords, color: step.color, typeId: step.typeId, steps: [i], echo: false });
    }
  });
  let count = 0;
  if (echoes) steps.forEach(step => {
    const first = step.coords[0];
    for (const n of byKey.get(tuning.key(tuning.pitchAt(first, gens))) || []) {
      const d = n.c.map((v, x) => v - (first[x] || 0));
      const coords = step.coords.map(c => add(c, d));
      const k = id(coords);
      if (shapes.has(k) || count >= MAX_ECHOES) continue;
      shapes.set(k, { coords, color: step.color, typeId: step.typeId, steps: [], echo: true });
      count++;
    }
  });
  return [...shapes.values()];
}
