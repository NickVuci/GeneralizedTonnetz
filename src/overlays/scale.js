// Scale and comma highlighting. Pure: no DOM.

import { getAllMOS, rotateScale, mod } from '../math/mos.js';
import { jiSetWithinOddLimit, mapRatioToSteps, reduceToEquave, formatCents } from '../math/xen.js';

export const SCALE_SOURCES = [
  { id: 'none', label: 'None' },
  { id: 'degrees', label: 'Typed degrees' },
  { id: 'mos', label: 'MOS' },
  { id: 'odd', label: 'Odd limit' },
];

/** MOS options for the current EDO and generator text. EDO only. */
export function mosOptions(tuning, generatorText) {
  if (tuning.domain !== 'edo') return { generator: null, options: [], error: 'MOS needs an EDO' };
  try {
    const g = mod(tuning.resolveAxis(generatorText).value, tuning.edo);
    return { generator: g, options: getAllMOS(g, tuning.edo), error: null };
  } catch (err) {
    return { generator: null, options: [], error: err.message };
  }
}

/**
 * Resolve the scale part of state to a Set of pitch keys.
 * Returns { keys: Set|null, summary: string, error: string|null, pitches: [] }.
 */
export function resolveScale(scale, tuning, axisTexts) {
  const src = scale?.source || 'none';
  try {
    if (src === 'none') return { keys: null, summary: '', error: null, pitches: [] };

    if (src === 'degrees') {
      const tokens = String(scale.degrees || '').split(/[\s,;]+/).filter(Boolean);
      if (!tokens.length) return { keys: null, summary: 'Type scale degrees to highlight', error: null, pitches: [] };
      const pitches = tokens.map(t => tuning.resolveInterval(t));
      return finish(pitches, `${pitches.length} notes`);
    }

    if (src === 'mos') {
      const genText = scale.mosGenerator || axisTexts[0] || '3/2';
      const { generator, options, error } = mosOptions(tuning, genText);
      if (error) return { keys: null, summary: '', error, pitches: [] };
      const pick = options.find(o => o.size === Number(scale.mosSize)) || options.find(o => o.size === 7) || options[0];
      if (!pick) return { keys: null, summary: '', error: `No MOS for generator ${generator}\\${tuning.edo}`, pitches: [] };
      const pcs = rotateScale(pick.pitchClasses, Number(scale.mosRotation) || 0, tuning.edo);
      return finish(pcs, `${pick.label} · generator ${generator}\\${tuning.edo} · mode ${(Number(scale.mosRotation) || 0) % pick.size + 1} of ${pick.size}`);
    }

    if (src === 'odd') {
      const limit = Math.max(1, Math.min(31, Math.round(Number(scale.oddLimit) || 5)));
      const set = jiSetWithinOddLimit(limit, tuning.equave).filter(x => x.ratio.cmp(tuning.equave) < 0);
      const pitches = tuning.domain === 'ji'
        ? set.map(x => reduceToEquave(x.ratio, tuning.equave))
        : set.map(x => mod(mapRatioToSteps(x.ratio, tuning.edo, tuning.equave), tuning.edo));
      return finish(pitches, `${limit}-odd-limit · ${set.length} intervals${tuning.domain === 'edo' ? ' by patent val' : ''}`);
    }
  } catch (err) {
    return { keys: null, summary: '', error: err.message, pitches: [] };
  }
  return { keys: null, summary: '', error: null, pitches: [] };

  function finish(pitches, summary) {
    const keys = new Set(pitches.map(p => tuning.key(p)));
    return { keys, summary, error: null, pitches };
  }
}

/** Is this pitch a comma under the finder settings? JI only. */
export function commaTest(commas, tuning) {
  if (!commas?.enabled || tuning.domain !== 'ji') return null;
  const lo = Math.max(0, Number(commas.min) || 0);
  const hi = Math.max(lo, Number(commas.max) || 0);
  const eq = tuning.equaveCents;
  return p => {
    if (tuning.isUnison(p)) return false;
    const c = tuning.cents(p);
    if (c >= lo && c <= hi) return true;
    return !!commas.inverse && eq - c >= lo && eq - c <= hi;
  };
}

/** Sorted list of distinct commas among visible nodes, smallest first. */
export function listCommas(nodes, tuning, limit = 12) {
  const seen = new Map();
  for (const n of nodes) {
    if (!n.isComma) continue;
    const c = tuning.cents(n.pitch);
    const size = Math.min(c, tuning.equaveCents - c);
    const existing = seen.get(n.key);
    const dist = Math.abs(n.i) + Math.abs(n.j) + Math.abs(n.k || 0);
    if (!existing || dist < existing.dist) seen.set(n.key, { key: n.key, pitch: n.pitch, size, coords: n.c, dist });
  }
  return [...seen.values()].sort((a, b) => a.size - b.size || a.dist - b.dist).slice(0, limit)
    .map(x => ({ ...x, sizeLabel: formatCents(x.size) }));
}
