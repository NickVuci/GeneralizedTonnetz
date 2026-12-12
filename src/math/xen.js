// Thin adapter over xen-tune-core (vendor/xen-tune-core.browser.js).
// All exact tuning math comes from the library; this module only narrows its
// option-heavy API to the handful of calls the lattice needs and caches results.
// Pure: no DOM, no audio, no randomness.

import * as X from '../../vendor/xen-tune-core.browser.js';

export const BigRational = X.BigRational;

const CENTS_FORMAT = { precision: { kind: 'fixed', decimals: 6 }, rounding: 'halfEven' };

export const ONE = BigRational.fromInt(1n);
export const OCTAVE = BigRational.fromInt(2n);

/** Parse an exact ratio: "3/2", "3", "3:2" (as 3/2). Throws on anything inexact. */
export function parseRatio(text) {
  const trimmed = String(text).trim().replace(/\s+/g, '');
  const colon = /^(\d+):(\d+)$/.exec(trimmed);
  const r = colon ? X.parseFraction(`${colon[1]}/${colon[2]}`) : X.parseFraction(trimmed);
  if (r.num <= 0n) throw new Error(`Ratio must be positive: ${text}`);
  return r;
}

/** log2 of a positive BigInt, accurate even past the float range. */
function log2Big(n) {
  const bits = n.toString(2).length;
  if (bits <= 1000) return Math.log2(Number(n));
  const shift = bits - 64;
  return shift + Math.log2(Number(n >> BigInt(shift)));
}

const centsCache = new Map();
/**
 * Cents of an exact ratio (derived, display only). Ratios whose parts exceed
 * the float range (far from 1/1 in a JI lattice) use integer bit lengths, since
 * the library converts through a float and refuses those.
 */
export function centsOf(ratio) {
  const key = ratio.toFractionString();
  let c = centsCache.get(key);
  if (c === undefined) {
    c = (ratio.num.toString(2).length > 1000 || ratio.den.toString(2).length > 1000)
      ? 1200 * (log2Big(ratio.num) - log2Big(ratio.den))
      : Number(X.evaluateToCents(ratio, CENTS_FORMAT).value);
    if (centsCache.size > 20000) centsCache.clear();
    centsCache.set(key, c);
  }
  return c;
}

/** Integer power of a rational (exponent may be negative). */
export function powRatio(ratio, exponent) {
  const n = BigInt(exponent);
  if (n === 0n) return ONE;
  const abs = n < 0n ? -n : n;
  const p = BigRational.from(ratio.num ** abs, ratio.den ** abs);
  return n < 0n ? p.inv() : p;
}

/**
 * Reduce a ratio into [1, equave). Exact; uses a float estimate only to pick
 * the starting exponent, then corrects with exact comparisons.
 */
export function reduceToEquave(ratio, equave = OCTAVE) {
  const ec = centsOf(equave);
  let k = Math.floor(centsOf(ratio) / ec);
  let r = ratio.mul(powRatio(equave, -k));
  while (r.cmp(ONE) < 0) r = r.mul(equave);
  while (r.cmp(equave) >= 0) r = r.div(equave);
  return r;
}

/** Monzo of a ratio over the smallest prime basis that holds it. */
export function monzoOf(ratio) {
  const { basis, monzo } = X.toMonzoAutoBasis(ratio);
  return { primes: basis.primes.map(Number), exponents: monzo.exponents.map(Number) };
}

/** Format a monzo as `[a b c⟩` (2.3.5… basis). */
export function formatMonzo(ratio) {
  const { exponents } = monzoOf(ratio);
  return `[${exponents.length ? exponents.join(' ') : '0'}⟩`;
}

export function oddLimitOf(ratio) {
  return Number(X.oddLimitOfBigRational(ratio));
}

export function primeLimitOf(ratio) {
  return Number(X.primeLimitOfBigRational(ratio));
}

const valCache = new Map();
/** Patent-val step count for one prime in an EDx (nearest step via xen-tune-core). */
export function patentValEntry(prime, divisions, equave = OCTAVE) {
  const key = `${prime}|${divisions}|${equave.toFractionString()}`;
  let v = valCache.get(key);
  if (v === undefined) {
    const fit = X.fitNearestEdStep(BigRational.fromInt(BigInt(prime)), {
      divisions: BigInt(divisions), period: equave, format: CENTS_FORMAT,
    });
    v = Number(fit.steps);
    valCache.set(key, v);
  }
  return v;
}

/** Patent val ⟨…] over the given primes. */
export function patentVal(divisions, primes = [2, 3, 5, 7, 11, 13], equave = OCTAVE) {
  return primes.map(p => patentValEntry(p, divisions, equave));
}

/** Map a JI ratio to EDx steps through the patent val (consistent tempering). */
export function mapRatioToSteps(ratio, divisions, equave = OCTAVE) {
  const { primes, exponents } = monzoOf(ratio);
  let steps = 0;
  for (let i = 0; i < primes.length; i++) {
    if (exponents[i] !== 0) steps += exponents[i] * patentValEntry(primes[i], divisions, equave);
  }
  return steps;
}

/** Nearest single EDx step to a ratio (direct approximation, not via the val). */
export function nearestStepToRatio(ratio, divisions, equave = OCTAVE) {
  const fit = X.fitNearestEdStep(ratio, { divisions: BigInt(divisions), period: equave, format: CENTS_FORMAT });
  return { steps: Number(fit.steps), errorCents: Number(fit.centsError.value) };
}

const jiSetCache = new Map();
/**
 * Equave-reduced JI intervals within an odd limit, ascending, including 1/1 and the equave.
 * From xen-tune-core's generator; filtered here to one equave.
 */
export function jiSetWithinOddLimit(oddLimit = 15, equave = OCTAVE) {
  const key = `${oddLimit}|${equave.toFractionString()}`;
  let set = jiSetCache.get(key);
  if (!set) {
    const bound = BigInt(Math.max(4, oddLimit * 4));
    const all = X.generateJiIntervals({
      searchMaxNumerator: bound, searchMaxDenominator: bound, maxOddLimit: BigInt(oddLimit),
    });
    const seen = new Map();
    for (const r of all) {
      if (r.cmp(ONE) < 0 || r.cmp(equave) > 0) continue;
      seen.set(r.toFractionString(), r);
    }
    set = [...seen.values()].sort((a, b) => a.cmp(b)).map(r => ({ ratio: r, cents: centsOf(r) }));
    jiSetCache.set(key, set);
  }
  return set;
}

/** Nearest JI ratio (within an odd limit) to a cents value inside one equave. */
export function nearestJi(cents, oddLimit = 15, equave = OCTAVE) {
  const set = jiSetWithinOddLimit(oddLimit, equave);
  let best = null;
  for (const item of set) {
    const err = cents - item.cents;
    if (!best || Math.abs(err) < Math.abs(best.errorCents) - 1e-9) best = { ratio: item.ratio, errorCents: err };
  }
  return best;
}

/** Plain-decimal value of a ratio (display only). */
export function decimalOf(ratio, decimals = 4) {
  return Number(X.evaluateToDecimalRatio(ratio, { precision: { kind: 'fixed', decimals }, rounding: 'halfEven' }).value);
}

/**
 * Parse any interval the user may type. Returns one of:
 *   { kind: 'ratio', ratio }          "3/2", "3:2", "3"   (bare integer is a ratio only in JI context)
 *   { kind: 'steps', steps }          "7"                  (bare integer, EDO context)
 *   { kind: 'edstep', steps, divisions }  "7\12"
 *   { kind: 'cents', cents }          "701.96c" or "701.96¢"
 * Throws with a readable message on bad input.
 */
export function parseInterval(text, { domain = 'edo' } = {}) {
  const t = String(text ?? '').trim();
  if (!t) throw new Error('Enter an interval');
  const ed = /^(-?\d+)\s*\\\s*(\d+)$/.exec(t);
  if (ed) {
    const divisions = Number(ed[2]);
    if (divisions < 1) throw new Error('Divisions must be at least 1');
    return { kind: 'edstep', steps: Number(ed[1]), divisions };
  }
  if (/[c¢]$/i.test(t)) {
    const body = t.slice(0, -1).trim();
    if (!/^-?\d+(\.\d+)?$/.test(body)) throw new Error(`Not a cents value: ${t}`);
    return { kind: 'cents', cents: Number(body) };
  }
  if (/^-?\d+$/.test(t) && domain === 'edo') return { kind: 'steps', steps: Number(t) };
  try {
    return { kind: 'ratio', ratio: parseRatio(t) };
  } catch {
    throw new Error(`Not an interval: ${t}`);
  }
}

/** Format cents for display: two decimals and the cent sign. */
export function formatCents(c, decimals = 2) {
  const v = Math.abs(c) < 0.5 * 10 ** -decimals ? 0 : c;
  return `${v.toFixed(decimals)}¢`;
}

/** Signed cents with a true minus sign, e.g. "−5.18¢". */
export function formatSignedCents(c, decimals = 2) {
  const v = Math.abs(c) < 0.5 * 10 ** -decimals ? 0 : c;
  const s = Math.abs(v).toFixed(decimals);
  return `${v < 0 ? '−' : '+'}${s}¢`;
}
