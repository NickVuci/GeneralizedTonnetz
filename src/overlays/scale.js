// Scale and comma highlighting. Pure: no DOM.

import { getAllMOS, rotateScale, mod, findMOSCents } from '../math/mos.js';
import { jiSetWithinOddLimit, mapRatioToSteps, reduceToEquave, formatCents, ONE, powRatio, centsOf } from '../math/xen.js';

export const SCALE_SOURCES = [
  { id: 'none', label: 'None' },
  { id: 'degrees', label: 'Typed degrees' },
  { id: 'mos', label: 'MOS' },
  { id: 'odd', label: 'Odd limit' },
];

/**
 * MOS options. EDO: from the generator text, on integer steps.
 * Temperament: from the temperament's own generator (in cents), up to 36 notes.
 */
export function mosOptions(tuning, generatorText) {
  if (tuning.domain === 'temperament') {
    return { generator: tuning.generatorCents, options: findMOSCents(tuning.generatorCents, tuning.periods), error: null };
  }
  if (tuning.domain !== 'edo') return { generator: null, options: [], error: 'MOS needs an EDO or a temperament' };
  try {
    const g = mod(tuning.resolveAxis(generatorText).value, tuning.edo);
    return { generator: g, options: getAllMOS(g, tuning.edo), error: null };
  } catch (err) {
    return { generator: null, options: [], error: err.message };
  }
}

/**
 * Resolve the scale part of state to a Set of pitch keys.
 * Returns { keys: Set|null, summary: string, error: string|null, pitches: [], shortLabel?: string }.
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
      if (tuning.domain === 'temperament') {
        const pick = options.find(o => o.size === Number(scale.mosSize)) || options.find(o => o.size >= 5 && o.size <= 9) || options[0];
        if (!pick) return { keys: null, summary: '', error: 'No MOS up to 36 notes', pitches: [] };
        const k = pick.perPeriod;
        const r = mod(Number(scale.mosRotation) || 0, k);
        // Modes in generator order: mode r+1 starts the chain r generators lower.
        const pitches = [];
        for (let j = -r; j < k - r; j++) for (let m = 0; m < tuning.periods; m++) pitches.push({ g: j, m });
        return finish(pitches, `${pick.label} · generator ${formatCents(generator)} · mode ${r + 1} of ${k}`, /notes$/.test(pick.label) ? `${pick.size}-note MOS` : `${pick.label} MOS`);
      }
      const pick = options.find(o => o.size === Number(scale.mosSize)) || options.find(o => o.size === 7) || options[0];
      if (!pick) return { keys: null, summary: '', error: `No MOS for generator ${generator}\\${tuning.edo}`, pitches: [] };
      const pcs = rotateScale(pick.pitchClasses, Number(scale.mosRotation) || 0, tuning.edo);
      return finish(pcs, `${pick.label} · generator ${generator}\\${tuning.edo} · mode ${(Number(scale.mosRotation) || 0) % pick.size + 1} of ${pick.size}`, /notes$/.test(pick.label) ? `${pick.size}-note MOS` : `${pick.label} MOS`);
    }

    if (src === 'odd') {
      const limit = Math.max(1, Math.min(31, Math.round(Number(scale.oddLimit) || 5)));
      const set = jiSetWithinOddLimit(limit, tuning.equave).filter(x => x.ratio.cmp(tuning.equave) < 0);
      if (tuning.domain === 'temperament') {
        const pitches = [];
        for (const x of set) { try { pitches.push(tuning.resolveInterval(x.ratio.toFractionString())); } catch { /* outside the subgroup */ } }
        return finish(pitches, `${limit}-odd-limit · ${pitches.length} of ${set.length} intervals in ${tuning.temperament.basis.join('.')}`, `${limit}-odd-limit`);
      }
      const pitches = tuning.domain === 'ji'
        ? set.map(x => reduceToEquave(x.ratio, tuning.equave))
        : set.map(x => mod(mapRatioToSteps(x.ratio, tuning.edo, tuning.equave), tuning.edo));
      return finish(pitches, `${limit}-odd-limit · ${set.length} intervals${tuning.domain === 'edo' ? ' by patent val' : ''}`, `${limit}-odd-limit`);
    }
  } catch (err) {
    return { keys: null, summary: '', error: err.message, pitches: [] };
  }
  return { keys: null, summary: '', error: null, pitches: [] };

  function finish(pitches, summary, shortLabel) {
    const keys = new Set(pitches.map(p => tuning.key(p)));
    return { keys, summary, error: null, pitches, shortLabel: shortLabel ?? `${keys.size} ${keys.size === 1 ? 'note' : 'notes'}` };
  }
}

/** Brief dock subtitle; the full summary and error remain in the scale menu. */
export function scaleDockLabel(scale, resolved, picking = false) {
  if (!scale || scale.source === 'none') return picking ? 'Pick notes' : 'Off';
  if (resolved?.error) return 'Invalid scale';
  if (resolved?.shortLabel) return resolved.shortLabel;
  return picking ? 'Pick notes' : '0 notes';
}

/**
 * The comma test for a node (pitch, coords).
 * JI: the pitch lies within the cents window (or just below the equave).
 * EDO and temperament (the tempering view): the note is a vanishing comma —
 * it sounds the unison although it is not the origin.
 */
export function commaTest(commas, tuning) {
  if (!commas?.enabled) return null;
  if (tuning.domain !== 'ji') {
    return (p, c) => tuning.isUnison(p) && !!c && c.some(x => x !== 0);
  }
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

/** The JI ratio a node stands for when every axis was given as a ratio (else null). */
export function jiRatioAt(c, axes, equave) {
  if (!axes.every((a, i) => !c[i] || a.ratio)) return null;
  let r = ONE;
  for (let i = 0; i < c.length; i++) if (c[i]) r = r.mul(powRatio(axes[i].ratio, c[i]));
  return reduceToEquave(r, equave);
}

/**
 * Distinct commas among visible nodes, smallest first. JI lists the node ratios;
 * EDO and temperament list the JI ratios (from the axes) of notes that vanish.
 */
export function listCommas(nodes, tuning, axes = [], limit = 12) {
  const seen = new Map();
  for (const n of nodes) {
    if (!n.isComma) continue;
    let ratio = tuning.domain === 'ji' ? n.pitch : jiRatioAt(n.c, axes, tuning.equave);
    if (!ratio) continue;
    // Show the comma itself, not its inversion just below the equave.
    const c = centsOf(ratio);
    if (c > tuning.equaveCents / 2) ratio = tuning.equave.div(ratio);
    const k = ratio.toFractionString();
    const size = centsOf(ratio);
    const dist = Math.abs(n.i) + Math.abs(n.j) + Math.abs(n.k || 0);
    const existing = seen.get(k);
    if (!existing || dist < existing.dist) seen.set(k, { key: k, ratio, size, coords: n.c, dist });
  }
  return [...seen.values()].sort((a, b) => a.size - b.size || a.dist - b.dist).slice(0, limit)
    .map(x => ({ ...x, sizeLabel: formatCents(x.size) }));
}
