// Tuning domains. A tuning turns lattice coordinates into pitches and pitches
// into labels. Three domains share one interface:
//   EDO          – a pitch is an integer step class 0 … edo-1 (exact)
//   JI           – a pitch is an exact ratio reduced into [1/1, equave)
//   temperament  – a rank-2 temperament: a pitch class is a generator count g
//                  plus a period index m (0 … periods per octave − 1)
// Pure: no DOM.

import {
  parseInterval, parseRatio, centsOf, powRatio, reduceToEquave, mapRatioToSteps,
  formatMonzo, oddLimitOf, primeLimitOf, nearestJi, decimalOf, formatCents,
  formatSignedCents, ONE, OCTAVE, monzoOf, jiSetWithinOddLimit,
} from '../math/xen.js';
import { mod } from '../math/mos.js';
import { getTemperament, periodsPerOctave, mapMonzo, formatVal } from './temperaments.js';

export const LABEL_FORMATS = {
  edo: [
    { id: 'steps', label: 'Steps' },
    { id: 'edo', label: 'Steps\\EDO' },
    { id: 'cents', label: 'Cents' },
    { id: 'ji', label: 'Nearest JI' },
    { id: 'none', label: 'None' },
  ],
  ji: [
    { id: 'ratio', label: 'Ratio' },
    { id: 'cents', label: 'Cents' },
    { id: 'monzo', label: 'Monzo' },
    { id: 'decimal', label: 'Decimal' },
    { id: 'none', label: 'None' },
  ],
  temperament: [
    { id: 'gen', label: 'Generators' },
    { id: 'ji', label: 'JI it stands for' },
    { id: 'cents', label: 'Cents' },
    { id: 'none', label: 'None' },
  ],
};

export const DEFAULT_LABEL_FORMAT = { edo: 'steps', ji: 'ratio', temperament: 'gen' };

function parseEquave(text) {
  try {
    const r = parseRatio(text || '2/1');
    return r.cmp(ONE) > 0 ? r : OCTAVE;
  } catch {
    return OCTAVE;
  }
}

function edoName(edo, equave) {
  return equave.toFractionString() === '2/1' ? `${edo}-EDO` : `${edo}-ED${equave.toFractionString()}`;
}

// ── EDO ────────────────────────────────────────────────────────────────────

function createEdoTuning(cfg) {
  const edo = Math.max(1, Math.min(311, Math.round(Number(cfg.edo) || 12)));
  const equave = parseEquave(cfg.equave);
  const equaveCents = centsOf(equave);
  const stepCents = equaveCents / edo;
  const name = edoName(edo, equave);

  const centsOfStep = p => p * stepCents;
  const jiCache = new Map();
  function nearestJiOfStep(p) {
    let r = jiCache.get(p);
    if (!r) {
      r = nearestJi(centsOfStep(p), 15, equave);
      jiCache.set(p, r);
    }
    return r;
  }

  /** Resolve typed text to a step count (not reduced) plus a note on how. */
  function resolveSteps(text) {
    const parsed = parseInterval(text, { domain: 'edo' });
    switch (parsed.kind) {
      case 'steps':
        return { steps: parsed.steps, via: 'steps' };
      case 'edstep':
        if (parsed.divisions === edo) return { steps: parsed.steps, via: 'steps' };
        return { steps: Math.round(parsed.steps * edo / parsed.divisions), via: `nearest to ${parsed.steps}\\${parsed.divisions}` };
      case 'cents':
        return { steps: Math.round(parsed.cents / stepCents), via: `nearest to ${formatCents(parsed.cents)}` };
      case 'ratio':
        return { steps: mapRatioToSteps(parsed.ratio, edo, equave), via: `${parsed.ratio.toFractionString()} by patent val`, ratio: parsed.ratio };
      default:
        throw new Error('Unsupported interval');
    }
  }

  function describe(p) {
    const c = centsOfStep(p);
    const ji = nearestJiOfStep(p);
    const jiPart = ji ? ` · ≈ ${ji.ratio.toFractionString()} (${formatSignedCents(ji.errorCents)})` : '';
    return `${p}\\${edo} · ${formatCents(c)}${jiPart}`;
  }

  return {
    domain: 'edo',
    name,
    edo,
    equave,
    equaveCents,
    unison: 0,
    pitchFromSteps: s => mod(s, edo),
    pitchAt(coords, gens) {
      let s = 0;
      for (let i = 0; i < coords.length; i++) if (coords[i]) s += coords[i] * gens[i];
      return mod(s, edo);
    },
    add: (a, b) => mod(a + b, edo),
    sub: (a, b) => mod(a - b, edo),
    key: p => p,
    cents: centsOfStep,
    resolveAxis(text) {
      const r = resolveSteps(text);
      return { value: r.steps, via: r.via, ratio: r.ratio || null };
    },
    resolveInterval(text) {
      return mod(resolveSteps(text).steps, edo);
    },
    label(p, format) {
      switch (format) {
        case 'none': return '';
        case 'edo': return `${p}\\${edo}`;
        case 'cents': return centsOfStep(p).toFixed(0);
        case 'ji': return nearestJiOfStep(p)?.ratio.toFractionString() ?? '';
        default: return String(p);
      }
    },
    describe,
    describeAxis(value) {
      return describe(mod(value, edo));
    },
    frequency: (p, baseHz) => baseHz * 2 ** (centsOfStep(p) / 1200),
    isUnison: p => p === 0,
    /** Every pitch class, for scale pickers. */
    allPitches: () => Array.from({ length: edo }, (_, i) => i),
    defaultLabel: 'steps',
    shortName: name,
    subAxis: (a, b) => a - b,
    axisCaption: a => `${mod(a.value, edo)}\\${edo}${/\//.test(a.text || '') ? ` (${a.text})` : ''}`,
    axisSlug: a => String(mod(a.value, edo)),
    ratioTextOfAxis: v => nearestJiOfStep(mod(v, edo))?.ratio.toFractionString() || '',
  };
}

// ── JI ─────────────────────────────────────────────────────────────────────

function createJiTuning(cfg) {
  const equave = parseEquave(cfg.equave);
  const equaveCents = centsOf(equave);
  const cache = new Map();

  function resolveRatio(text) {
    const parsed = parseInterval(text, { domain: 'ji' });
    if (parsed.kind !== 'ratio') {
      throw new Error('JI needs an exact ratio here, such as 3/2');
    }
    return parsed.ratio;
  }

  function describe(p) {
    const ol = oddLimitOf(p);
    const pl = primeLimitOf(p);
    return `${p.toFractionString()} · ${formatCents(centsOf(p))} · ${formatMonzo(p)} · ${ol}-odd-limit · ${pl}-prime-limit`;
  }

  return {
    domain: 'ji',
    name: `JI, equave ${equave.toFractionString()}`,
    edo: null,
    equave,
    equaveCents,
    unison: ONE,
    pitchAt(coords, gens) {
      const k = coords.join(',');
      let p = cache.get(k);
      if (!p) {
        let r = ONE;
        for (let i = 0; i < coords.length; i++) if (coords[i]) r = r.mul(powRatio(gens[i], coords[i]));
        p = reduceToEquave(r, equave);
        if (cache.size > 50000) cache.clear();
        cache.set(k, p);
      }
      return p;
    },
    add: (a, b) => reduceToEquave(a.mul(b), equave),
    sub: (a, b) => reduceToEquave(a.div(b), equave),
    key: p => p.toFractionString(),
    cents: p => centsOf(p),
    resolveAxis(text) {
      const r = resolveRatio(text);
      return { value: r, via: 'exact', ratio: r };
    },
    resolveInterval(text) {
      return reduceToEquave(resolveRatio(text), equave);
    },
    label(p, format) {
      switch (format) {
        case 'none': return '';
        case 'cents': return centsOf(p).toFixed(1);
        case 'monzo': return formatMonzo(p);
        case 'decimal': return decimalOf(p, 4).toFixed(4);
        default: return p.toFractionString();
      }
    },
    describe,
    describeAxis(value) {
      return `${value.toFractionString()} · ${formatCents(centsOf(value))} · ${formatMonzo(value)}`;
    },
    frequency: (p, baseHz) => baseHz * 2 ** (centsOf(p) / 1200),
    isUnison: p => p.cmp(ONE) === 0,
    allPitches: () => null,
    defaultLabel: 'ratio',
    shortName: 'Just intonation',
    subAxis: (a, b) => a.div(b),
    axisCaption: a => a.value.toFractionString(),
    axisSlug: a => a.value.toFractionString().replace('/', '-'),
    ratioTextOfAxis: v => v.toFractionString(),
  };
}

// ── Temperament ────────────────────────────────────────────────────────────

const GEN_TOKENS = /^\s*(?:[+-]?\s*\d+\s*[pg]\s*)+$/i;

function createTemperamentTuning(cfg) {
  const t = getTemperament(cfg.temperament);
  const n = periodsPerOctave(t);
  const P = 1200 / n;
  const custom = cfg.generator === null || cfg.generator === undefined || cfg.generator === '' ? NaN : Number(cfg.generator);
  const G = Number.isFinite(custom) && custom > 0 && custom < 1200 ? custom : t.generator;
  const fromVec = v => ({ g: v[1], m: mod(v[0], n) });
  const centsOfClass = pc => mod(pc.m * P + pc.g * G, 1200);
  const key = pc => `${pc.g}:${pc.m}`;

  // The simplest 15-odd-limit ratio each pitch class stands for (lowest odd limit,
  // then the smallest tempering error). Ratios outside the subgroup are skipped.
  const jiByKey = new Map();
  for (const item of jiSetWithinOddLimit(15)) {
    if (item.ratio.cmp(OCTAVE) >= 0) continue;
    let pc;
    try { pc = fromVec(mapMonzo(t, monzoOf(item.ratio))); } catch { continue; }
    const k = key(pc);
    const ol = oddLimitOf(item.ratio);
    const err = Math.abs(centsOfClass(pc) - item.cents);
    const prev = jiByKey.get(k);
    if (!prev || ol < prev.ol || (ol === prev.ol && err < prev.err)) jiByKey.set(k, { ratio: item.ratio, ol, err, just: item.cents });
  }

  function genLabel(pc) {
    const g = pc.g === 0 ? '0' : `${pc.g > 0 ? '+' : '−'}${Math.abs(pc.g)}g`;
    return n > 1 && pc.m ? `${g}+${pc.m}P` : g;
  }

  /** Text → [periods, generators]: a ratio, or generator/period counts like "4g", "1p-2g". */
  function resolveVec(text) {
    const tt = String(text ?? '').trim();
    if (GEN_TOKENS.test(tt)) {
      let p = 0, g = 0;
      for (const m of tt.replace(/\s+/g, '').matchAll(/([+-]?\d+)([pg])/gi)) {
        if (m[2].toLowerCase() === 'p') p += Number(m[1]); else g += Number(m[1]);
      }
      return { vec: [p, g], ratio: null };
    }
    const parsed = parseInterval(tt, { domain: 'ji' });
    if (parsed.kind !== 'ratio') throw new Error(`${t.name} takes ratios or generator counts, such as 5/4 or 4g`);
    return { vec: mapMonzo(t, monzoOf(parsed.ratio)), ratio: parsed.ratio };
  }

  function describe(pc) {
    const ji = jiByKey.get(key(pc));
    const c = centsOfClass(pc);
    const jiPart = ji ? ` · ${ji.ratio.toFractionString()} (${formatSignedCents(c - ji.just)})` : '';
    return `${genLabel(pc)} · ${formatCents(c)}${jiPart}`;
  }

  return {
    domain: 'temperament',
    name: t.name,
    edo: null,
    equave: OCTAVE,
    equaveCents: 1200,
    unison: { g: 0, m: 0 },
    temperament: t,
    periods: n,
    periodCents: P,
    generatorCents: G,
    info: `${t.basis.join('.')} · ${t.mapping.map(formatVal).join(' ')} · tempers out ${t.commas.join(', ')}`,
    pitchAt(coords, gens) {
      let p = 0, g = 0;
      for (let i = 0; i < coords.length; i++) if (coords[i]) { p += coords[i] * gens[i][0]; g += coords[i] * gens[i][1]; }
      return fromVec([p, g]);
    },
    add: (a, b) => ({ g: a.g + b.g, m: mod(a.m + b.m, n) }),
    sub: (a, b) => ({ g: a.g - b.g, m: mod(a.m - b.m, n) }),
    key,
    cents: centsOfClass,
    resolveAxis(text) {
      const r = resolveVec(text);
      return { value: r.vec, via: r.ratio ? `${r.ratio.toFractionString()} by the mapping` : 'generator count', ratio: r.ratio };
    },
    resolveInterval(text) {
      return fromVec(resolveVec(text).vec);
    },
    label(pc, format) {
      switch (format) {
        case 'none': return '';
        case 'cents': return centsOfClass(pc).toFixed(0);
        case 'ji': return jiByKey.get(key(pc))?.ratio.toFractionString() ?? '';
        default: return genLabel(pc);
      }
    },
    describe,
    describeAxis: v => describe(fromVec(v)),
    frequency: (pc, baseHz) => baseHz * 2 ** (centsOfClass(pc) / 1200),
    isUnison: pc => pc.g === 0 && pc.m === 0,
    allPitches: () => null,
    defaultLabel: 'gen',
    shortName: t.name,
    subAxis: (a, b) => [a[0] - b[0], a[1] - b[1]],
    axisCaption: a => (a.ratio ? `${a.ratio.toFractionString()} (${genLabel(fromVec(a.value))})` : genLabel(fromVec(a.value))),
    axisSlug: a => `${a.value[0]}p${a.value[1]}g`.replace(/-/g, 'm'),
    ratioTextOfAxis: v => jiByKey.get(key(fromVec(v)))?.ratio.toFractionString() || '',
  };
}

/**
 * Build a tuning plus its resolved generators from the tuning part of state.
 * Returns { tuning, gens, axes: [{ text, value, via, error }] }. Axes that fail to
 * parse fall back to a safe default and carry an error message for the UI.
 */
export function createTuning(cfg) {
  const tuning = cfg.domain === 'ji' ? createJiTuning(cfg)
    : cfg.domain === 'temperament' ? createTemperamentTuning(cfg)
      : createEdoTuning(cfg);
  const fallback = ['3/2', '5/4', '7/4'];
  // A fallback can itself fail (7/4 in a 5-limit temperament); the last resort is one generator.
  const resolveFallback = i => {
    try { return tuning.resolveAxis(fallback[i]); } catch { return tuning.resolveAxis(tuning.domain === 'temperament' ? '1g' : '3/2'); }
  };
  const axes = (cfg.axes || []).slice(0, 3).map((text, i) => {
    try {
      const r = tuning.resolveAxis(text);
      return { text, value: r.value, via: r.via, ratio: r.ratio || null, error: null };
    } catch (err) {
      const r = resolveFallback(i);
      return { text, value: r.value, via: r.via, ratio: null, error: err.message };
    }
  });
  while (axes.length < 3) {
    const r = resolveFallback(axes.length);
    axes.push({ text: fallback[axes.length], value: r.value, via: r.via, ratio: r.ratio || null, error: null });
  }
  return { tuning, gens: axes.map(a => a.value), axes };
}
