// MOS scales in an EDO, on integer steps (exact). Ported from edoLatticeWebapp
// src/tuning/mos.js; the unfinished "efficient" variant was dropped.
// MOS are named only by their xL ys pattern, large steps first.

export function mod(n, m) {
  return ((n % m) + m) % m;
}

export function gcd(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Sorted pitch classes from stacking `generator` `count` times from 0. */
export function generateScale(generator, edo, count) {
  const pcs = new Set();
  for (let i = 0; i < count; i++) pcs.add(mod(i * generator, edo));
  return [...pcs].sort((a, b) => a - b);
}

/** Cyclic step pattern of a sorted pitch-class set. */
export function stepPattern(sortedPCs, edo) {
  const n = sortedPCs.length;
  if (n === 0) return [];
  const steps = [];
  for (let i = 0; i < n - 1; i++) steps.push(sortedPCs[i + 1] - sortedPCs[i]);
  steps.push(edo - sortedPCs[n - 1] + sortedPCs[0]);
  return steps;
}

/**
 * Myhill's property: every generic interval class (1 … n-1 scale steps) comes in
 * at most two sizes. Two step sizes alone is not enough inside an EDO: the 8-note
 * chain of 7\12 has steps 1 and 2 but its thirds come in three sizes.
 */
export function hasMyhillProperty(sortedPCs, edo) {
  const n = sortedPCs.length;
  for (let d = 1; d < n; d++) {
    const sizes = new Set();
    for (let k = 0; k < n; k++) {
      const end = k + d;
      sizes.add(end < n ? sortedPCs[end] - sortedPCs[k] : sortedPCs[end - n] + edo - sortedPCs[k]);
      if (sizes.size > 2) return false;
    }
  }
  return true;
}

/** Sizes (2 … edo-1) at which the generator chain is a MOS. */
export function findMOSSizes(generator, edo) {
  const g = mod(generator, edo);
  if (g === 0) return [];
  const limit = edo / gcd(g, edo);
  const sizes = [];
  for (let k = 2; k < limit; k++) {
    const scale = generateScale(g, edo, k);
    if (scale.length !== k) break;
    const steps = stepPattern(scale, edo);
    if (new Set(steps).size === 2 && hasMyhillProperty(scale, edo)) sizes.push(k);
  }
  return sizes;
}

export function mosLabel(steps) {
  const sizes = [...new Set(steps)].sort((a, b) => b - a);
  if (sizes.length !== 2) return `${steps.length} notes`;
  const L = steps.filter(s => s === sizes[0]).length;
  const s = steps.filter(s => s === sizes[1]).length;
  return `${L}L ${s}s`;
}

export function getMOSScale(generator, edo, size) {
  const pitchClasses = generateScale(mod(generator, edo), edo, size);
  const steps = stepPattern(pitchClasses, edo);
  return { pitchClasses, steps, label: mosLabel(steps) };
}

/** Mode `rotation` of a sorted set, transposed so it starts on 0. */
export function rotateScale(sortedPCs, rotation, edo) {
  const n = sortedPCs.length;
  if (n === 0) return [];
  const offset = sortedPCs[mod(rotation, n)];
  return sortedPCs.map(pc => mod(pc - offset, edo)).sort((a, b) => a - b);
}

/** Every MOS of one generator: [{ size, label, pitchClasses, steps }]. */
export function getAllMOS(generator, edo) {
  return findMOSSizes(generator, edo).map(size => ({ size, ...getMOSScale(generator, edo, size) }));
}

/**
 * MOS sizes of a generator given in cents, with `periods` periods per octave.
 * Within one period the chain 0, g, 2g, … k−1 (reduced mod the period) is a MOS
 * when it has exactly two step sizes (three-gap theorem); the octave scale is
 * that pattern repeated `periods` times. Returns [{ size, perPeriod, label }].
 * Step sizes closer than `tol` cents count as equal.
 */
export function findMOSCents(generatorCents, periods = 1, maxSize = 36, tol = 1e-6) {
  const P = 1200 / periods;
  const out = [];
  for (let k = 2; k * periods <= maxSize; k++) {
    const pts = [];
    for (let j = 0; j < k; j++) pts.push(((j * generatorCents) % P + P) % P);
    pts.sort((a, b) => a - b);
    const steps = pts.map((x, i) => (i + 1 < k ? pts[i + 1] : pts[0] + P) - x);
    if (steps.some(s => s < tol)) break; // the chain has closed: the generator divides the period
    const sizes = [];
    for (const s of steps) if (!sizes.some(z => Math.abs(z - s) < tol)) sizes.push(s);
    if (sizes.length !== 2) continue;
    // Two step sizes is not enough when the generator nearly closes (e.g. 700¢):
    // also require every interval class to come in at most two sizes.
    if (!myhillCents(pts, P, tol)) continue;
    sizes.sort((a, b) => b - a);
    const L = steps.filter(s => Math.abs(s - sizes[0]) < tol).length * periods;
    const sm = steps.filter(s => Math.abs(s - sizes[1]) < tol).length * periods;
    out.push({ size: k * periods, perPeriod: k, label: `${L}L ${sm}s` });
  }
  return out;
}

function myhillCents(pts, P, tol) {
  const n = pts.length;
  for (let d = 1; d < n; d++) {
    const sizes = [];
    for (let k = 0; k < n; k++) {
      const e = k + d;
      const v = e < n ? pts[e] - pts[k] : pts[e - n] + P - pts[k];
      if (!sizes.some(z => Math.abs(z - v) < tol)) sizes.push(v);
      if (sizes.length > 2) return false;
    }
  }
  return true;
}
