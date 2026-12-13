// Rank-2 temperament catalog. Basis, mapping and commas come from XenCore's
// catalog (its core set, each entry citing its Xen Wiki page). This file keeps
// only what is specific to the Tonnetz: the order, labels and generator tunings.
//
// mapping: two vals over `basis`. Row 1 counts periods, row 2 generators.
// A ratio with monzo m maps to (periods, generators) = (row1·m, row2·m).
// The period is equave / row1[0] (basis starts at 2, equave 2/1).

import { findCatalogTemperament } from 'https://nickvuci.github.io/XenCore/lib/xen-tune-core.browser.js';

const TUNINGS = [
  { key: 'meantone', name: 'Meantone', generator: 696.6512, tuning: 'Published CWE' },
  { key: 'septimal', name: 'Septimal meantone', generator: 696.6562, tuning: 'Published CWE' },
  { key: 'superpyth', name: 'Superpyth', generator: 710.1193, tuning: 'Weil–Euclidean' },
  { key: 'mavila', name: 'Mavila', generator: 679.1114, tuning: 'Weil–Euclidean' },
  { key: 'porcupine', name: 'Porcupine (5-limit)', generator: 163.6049, tuning: 'Prime least squares' },
  { key: 'porcupine7', name: 'Porcupine (7-limit)', generator: 162.9493, tuning: 'Weil–Euclidean' },
  { key: 'magic', name: 'Magic (5-limit)', generator: 380.6188, tuning: 'Prime least squares' },
  { key: 'magic7', name: 'Magic (7-limit)', generator: 380.4576, tuning: 'Weil–Euclidean' },
  { key: 'pajara7', name: 'Pajara (7-limit)', generator: 107.3438, tuning: 'Weil–Euclidean' },
  { key: 'orwell', name: 'Orwell (7-limit)', generator: 271.5097, tuning: 'Weil–Euclidean' },
  { key: 'miracle7', name: 'Miracle (7-limit)', generator: 116.6756, tuning: 'Weil–Euclidean' },
];

export const TEMPERAMENTS = TUNINGS.map(entry => {
  const source = findCatalogTemperament(entry.key);
  if (!source) throw new Error(`XenCore has no temperament "${entry.key}".`);
  return {
    ...entry,
    basis: source.basis.map(Number),
    mapping: source.mapping.map(row => row.map(Number)),
    commas: [...source.commas],
  };
});

export function getTemperament(key) {
  return TEMPERAMENTS.find(t => t.key === key) || TEMPERAMENTS[0];
}

/** Periods per equave (2/1). */
export const periodsPerOctave = t => t.mapping[0][0];

/** Period in cents. */
export const periodCents = t => 1200 / periodsPerOctave(t);

/** Format a val as ⟨a b c]. */
export const formatVal = row => `⟨${row.join(' ')}]`;

/**
 * Map a monzo { primes, exponents } to [periods, generators].
 * Throws if the ratio uses a prime outside the temperament's basis.
 */
export function mapMonzo(t, { primes, exponents }) {
  let p = 0, g = 0;
  for (let k = 0; k < primes.length; k++) {
    if (!exponents[k]) continue;
    const idx = t.basis.indexOf(primes[k]);
    if (idx < 0) throw new Error(`${primes[k]} is outside ${t.name}’s ${t.basis.join('.')} subgroup`);
    p += exponents[k] * t.mapping[0][idx];
    g += exponents[k] * t.mapping[1][idx];
  }
  return [p, g];
}
