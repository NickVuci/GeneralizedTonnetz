// Rank-2 temperament catalog: the core set from the xen-core framework
// (meantone and septimal meantone, superpyth, mavila, porcupine, magic,
// pajara, orwell, miracle).
//
// Values are from the xen-core reference table (Temperament Lab catalog.mjs,
// each entry citing its Xen Wiki page; every comma checked against its
// mapping on 2026-11-04). tests/core.test.mjs checks again that every listed
// comma maps to the zero vector.
//
// mapping: two vals over `basis`. Row 1 counts periods, row 2 generators.
// A ratio with monzo m maps to (periods, generators) = (row1·m, row2·m).
// The period is equave / row1[0] (basis starts at 2, equave 2/1).

export const TEMPERAMENTS = [
  { key: 'meantone', name: 'Meantone', basis: [2, 3, 5], mapping: [[1, 1, 0], [0, 1, 4]], commas: ['81/80'], generator: 696.6512, tuning: 'Published CWE' },
  { key: 'septimal', name: 'Septimal meantone', basis: [2, 3, 5, 7], mapping: [[1, 1, 0, -3], [0, 1, 4, 10]], commas: ['81/80', '126/125'], generator: 696.6562, tuning: 'Published CWE' },
  { key: 'superpyth', name: 'Superpyth', basis: [2, 3, 5, 7], mapping: [[1, 1, -3, 4], [0, 1, 9, -2]], commas: ['64/63', '245/243'], generator: 710.1193, tuning: 'Weil–Euclidean' },
  { key: 'mavila', name: 'Mavila', basis: [2, 3, 5], mapping: [[1, 1, 4], [0, 1, -3]], commas: ['135/128'], generator: 679.1114, tuning: 'Weil–Euclidean' },
  { key: 'porcupine', name: 'Porcupine (5-limit)', basis: [2, 3, 5], mapping: [[1, 2, 3], [0, -3, -5]], commas: ['250/243'], generator: 163.6049, tuning: 'Prime least squares' },
  { key: 'porcupine7', name: 'Porcupine (7-limit)', basis: [2, 3, 5, 7], mapping: [[1, 2, 3, 2], [0, -3, -5, 6]], commas: ['64/63', '250/243'], generator: 162.9493, tuning: 'Weil–Euclidean' },
  { key: 'magic', name: 'Magic (5-limit)', basis: [2, 3, 5], mapping: [[1, 0, 2], [0, 5, 1]], commas: ['3125/3072'], generator: 380.6188, tuning: 'Prime least squares' },
  { key: 'magic7', name: 'Magic (7-limit)', basis: [2, 3, 5, 7], mapping: [[1, 0, 2, -1], [0, 5, 1, 12]], commas: ['225/224', '245/243'], generator: 380.4576, tuning: 'Weil–Euclidean' },
  { key: 'pajara7', name: 'Pajara (7-limit)', basis: [2, 3, 5, 7], mapping: [[2, 3, 5, 6], [0, 1, -2, -2]], commas: ['50/49', '64/63'], generator: 107.3438, tuning: 'Weil–Euclidean' },
  { key: 'orwell', name: 'Orwell (7-limit)', basis: [2, 3, 5, 7], mapping: [[1, 0, 3, 1], [0, 7, -3, 8]], commas: ['225/224', '1728/1715'], generator: 271.5097, tuning: 'Weil–Euclidean' },
  { key: 'miracle7', name: 'Miracle (7-limit)', basis: [2, 3, 5, 7], mapping: [[1, 1, 3, 3], [0, 6, -7, -2]], commas: ['225/224', '1029/1024'], generator: 116.6756, tuning: 'Weil–Euclidean' },
];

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
