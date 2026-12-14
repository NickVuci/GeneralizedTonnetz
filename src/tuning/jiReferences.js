import { OCTAVE, parseRatio, powRatio } from '../math/xen.js';

// Every reduced ratio is an odd fraction times a power of two. Bound the
// odd parts separately from the prime limit so composites like 33/32 qualify.
const oddParts = [];
for (let n = 1; n <= 127; n += 2) {
  let rest = n;
  for (const prime of [3, 5, 7, 11, 13]) while (rest % prime === 0) rest /= prime;
  if (rest === 1) oddParts.push(n);
}

const fractions = [];
for (const a of oddParts) for (const b of oddParts) {
  if ([3, 5, 7, 11, 13].some(p => a % p === 0 && b % p === 0)) continue;
  fractions.push({ a, b, cents: 1200 * Math.log2(a / b) });
}

// Match the actual register, including descending intervals and octave boundaries.
export function jiReferences(cents) {
  if (!Number.isFinite(cents) || Math.abs(cents) > 64 * 1200) return [];
  const matches = [];
  for (const f of fractions) {
    const octaves = Math.round((cents - f.cents) / 1200);
    const error = cents - f.cents - 1200 * octaves;
    if (Math.abs(error) > 50) continue;
    const ratio = parseRatio(f.a + '/' + f.b).mul(powRatio(OCTAVE, octaves));
    matches.push({ ratio: ratio.toFractionString(), error, complexity: f.a * f.b });
  }
  return matches.sort((a, b) => a.complexity - b.complexity || Math.abs(a.error) - Math.abs(b.error));
}
