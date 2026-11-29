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
