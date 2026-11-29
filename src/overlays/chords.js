// One chord model for every domain and geometry.
// A chord type is either a fixed shape (coordinate offsets from the root, like
// GT's Up/Down triangles) or a list of pitches ("0 4 7", "4:5:6", "1/1 5/4 3/2").
// Pitch lists are resolved once to the closest shape around the root, so every
// chord then behaves the same way: click inside it to toggle, optional repeat at
// every equivalent position, fill from a scale. Pure: no DOM.

export const BUILTIN_SHAPES = {
  up: { offsets: [[0, 0], [1, 0], [0, 1]], description: 'root · → · ↗' },
  down: { offsets: [[0, 0], [1, 0], [1, -1]], description: 'root · → · ↘' },
};

export const CHORD_PALETTE = ['#1640c8', '#2f7d6b', '#a2562e', '#6b4f9e', '#963c8c', '#3d5ba9', '#b8892b'];

export function defaultChordTypes() {
  return [
    { id: 'up', name: 'Up triangle', shape: 'up', pitches: '', color: '#1640c8', repeat: false },
    { id: 'down', name: 'Down triangle', shape: 'down', pitches: '', color: '#2f7d6b', repeat: false },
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
 * { id, offsets: [[i,j]], pitchLabels: string[], error: string|null }
 */
export function resolveChordTypes(types, tuning, gens, toLayout, searchRadius = 8) {
  const out = new Map();
  for (const t of types) {
    if (t.shape && BUILTIN_SHAPES[t.shape]) {
      const offsets = BUILTIN_SHAPES[t.shape].offsets;
      out.set(t.id, {
        id: t.id, offsets, error: null,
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
        const o = nearestCoordsWithPitch(p, tuning, gens, toLayout, searchRadius);
        if (!o) throw new Error(`${tuning.label(p, tuning.domain === 'ji' ? 'ratio' : 'steps')} is not on this lattice`);
        offsets.push(o);
      }
      const unique = dedupeOffsets(offsets);
      out.set(t.id, {
        id: t.id, offsets: unique, error: null,
        pitchLabels: pitches.map(p => tuning.label(p, tuning.domain === 'ji' ? 'ratio' : 'steps')),
      });
    } catch (err) {
      out.set(t.id, { id: t.id, offsets: [], pitchLabels: [], error: err.message });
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
export function nearestCoordsWithPitch(p, tuning, gens, toLayout, radius = 8) {
  const key = tuning.key(p);
  let best = null;
  for (let i = -radius; i <= radius; i++) {
    for (let j = -radius; j <= radius; j++) {
      if (tuning.key(tuning.pitchAt([i, j], gens)) !== key) continue;
      const l = toLayout(i, j);
      const d = l.x * l.x + l.y * l.y;
      const m = Math.abs(i) + Math.abs(j);
      if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) < 1e-9 && (m < best.m || (m === best.m && (i > best.i || (i === best.i && j > best.j)))))) {
        best = { i, j, d, m };
      }
    }
  }
  return best ? [best.i, best.j] : null;
}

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
      roots = nodes.map(n => [n.i, n.j]);
      if (!roots.length) continue;
    }
    for (const r of roots) {
      const k = `${pl.typeId}|${r[0]},${r[1]}`;
      if (seen.has(k)) continue;
      seen.add(k);
      instances.push({ typeId: pl.typeId, root: r, coords: res.offsets.map(o => [r[0] + o[0], r[1] + o[1]]) });
    }
  }
  return instances;
}

/** Does a placement of this type at `root` already exist (including repeated copies)? */
export function findPlacementIndex(placements, type, root, tuning, gens) {
  const key = type.repeat ? tuning.key(tuning.pitchAt(root, gens)) : null;
  return placements.findIndex(pl => {
    if (pl.typeId !== type.id) return false;
    if (pl.root[0] === root[0] && pl.root[1] === root[1]) return true;
    return key !== null && tuning.key(tuning.pitchAt(pl.root, gens)) === key;
  });
}

export function togglePlacement(placements, type, root, tuning, gens) {
  const idx = findPlacementIndex(placements, type, root, tuning, gens);
  if (idx >= 0) return { placements: placements.filter((_, k) => k !== idx), added: false };
  return { placements: [...placements, { typeId: type.id, root: [root[0], root[1]] }], added: true };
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
    const ok = res.offsets.every(o => scaleKeys.has(tuning.key(tuning.pitchAt([n.i + o[0], n.j + o[1]], gens))));
    if (!ok) continue;
    if (type.repeat) {
      if (seenKeys.has(n.key)) continue;
      seenKeys.add(n.key);
    }
    roots.push([n.i, n.j]);
  }
  return roots;
}
