// One chord model for every domain and geometry.
// A chord type is either a fixed shape (coordinate offsets from the root, like
// GT's Up/Down triangles) or a list of pitches ("0 4 7", "4:5:6", "1/1 5/4 3/2").
// Pitch lists are resolved once to the closest shape around the root, so every
// chord then behaves the same way: click inside it to toggle, optional repeat at
// every equivalent position, fill from a scale. Pure: no DOM.

// Offsets are [i, j, k]. Tetrads use the third axis, so they need a 3D layout.
export const BUILTIN_SHAPES = {
  up: { offsets: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], description: 'root · → · ↗', dims: 2 },
  down: { offsets: [[0, 0, 0], [1, 0, 0], [1, -1, 0]], description: 'root · → · ↘', dims: 2 },
  otonal: { offsets: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], description: 'root · → · ↗ · ↑', dims: 3 },
  utonal: { offsets: [[0, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 0, -1]], description: 'root · ← · ↙ · ↓', dims: 3 },
};
export const BUILTIN_IDS = Object.keys(BUILTIN_SHAPES);

export const CHORD_PALETTE = ['#1640c8', '#2f7d6b', '#a2562e', '#6b4f9e', '#963c8c', '#3d5ba9', '#b8892b'];

export function defaultChordTypes() {
  return [
    { id: 'up', name: 'Up triangle', shape: 'up', pitches: '', color: '#1640c8', repeat: false },
    { id: 'down', name: 'Down triangle', shape: 'down', pitches: '', color: '#2f7d6b', repeat: false },
    { id: 'otonal', name: 'Otonal tetrad', shape: 'otonal', pitches: '', color: '#a2562e', repeat: false },
    { id: 'utonal', name: 'Utonal tetrad', shape: 'utonal', pitches: '', color: '#6b4f9e', repeat: false },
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
        pitchLabels: offsets.map(o => tuning.label(tuning.pitchAt(o, gens), tuning.domain === 'ji' ? 'ratio' : 'steps')),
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
        if (!o) throw new Error(`${tuning.label(p, tuning.domain === 'ji' ? 'ratio' : 'steps')} is not on this lattice`);
        offsets.push(o);
      }
      const unique = dedupeOffsets(offsets);
      out.set(t.id, {
        id: t.id, offsets: unique, error: null, needs3d: false,
        pitchLabels: pitches.map(p => tuning.label(p, tuning.domain === 'ji' ? 'ratio' : 'steps')),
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
 * Expand placements into drawable instances.
 * nodeIndex: Map "i,j" → node; byKey: Map pitchKey → nodes (visible).
 * Returns [{ typeId, root: [i,j], coords: [[i,j]] }]
 */
export function expandPlacements(placements, types, resolved, tuning, gens, byKey) {
  const typeById = new Map(types.map(t => [t.id, t]));
  const instances = [];
  const seen = new Set();
  for (const pl of placements) {
    const type = typeById.get(pl.typeId);
    const res = resolved.get(pl.typeId);
    if (!type || !res || res.error || res.offsets.length === 0) continue;
    let roots = [pl.root];
    if (type.repeat) {
      const key = tuning.key(tuning.pitchAt(pl.root, gens));
      const nodes = byKey.get(key) || [];
      roots = nodes.map(n => n.c);
      if (!roots.length) continue;
    }
    for (const r of roots) {
      const k = `${pl.typeId}|${r[0]},${r[1]},${r[2] || 0}`;
      if (seen.has(k)) continue;
      seen.add(k);
      instances.push({ typeId: pl.typeId, root: r, coords: res.offsets.map(o => add(r, o)) });
    }
  }
  return instances;
}

/** Does a placement of this type at `root` already exist (including repeated copies)? */
export function findPlacementIndex(placements, type, root, tuning, gens) {
  const key = type.repeat ? tuning.key(tuning.pitchAt(root, gens)) : null;
  return placements.findIndex(pl => {
    if (pl.typeId !== type.id) return false;
    if (pl.root[0] === root[0] && pl.root[1] === root[1] && (pl.root[2] || 0) === (root[2] || 0)) return true;
    return key !== null && tuning.key(tuning.pitchAt(pl.root, gens)) === key;
  });
}

export function togglePlacement(placements, type, root, tuning, gens) {
  const idx = findPlacementIndex(placements, type, root, tuning, gens);
  if (idx >= 0) return { placements: placements.filter((_, k) => k !== idx), added: false };
  return { placements: [...placements, { typeId: type.id, root: [root[0], root[1], root[2] || 0] }], added: true };
}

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
