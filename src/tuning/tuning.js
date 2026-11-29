// Tuning domains. A tuning turns lattice coordinates into pitches and pitches
// into labels. Two domains share one interface:
//   EDO  – a pitch is an integer step class 0 … edo-1 (exact)
//   JI   – a pitch is an exact ratio reduced into [1/1, equave)
// Pure: no DOM.

import {
  parseInterval, parseRatio, centsOf, powRatio, reduceToEquave, mapRatioToSteps,
  formatMonzo, oddLimitOf, primeLimitOf, nearestJi, decimalOf, formatCents,
  formatSignedCents, ONE, OCTAVE,
} from '../math/xen.js';
import { mod } from '../math/mos.js';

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
};

export const DEFAULT_LABEL_FORMAT = { edo: 'steps', ji: 'ratio' };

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
  };
}

/**
 * Build a tuning plus its resolved generators from the tuning part of state.
 * Returns { tuning, gens, axes: [{ text, value, via, error }] }. Axes that fail to
 * parse fall back to a safe default and carry an error message for the UI.
 */
export function createTuning(cfg) {
  const tuning = cfg.domain === 'ji' ? createJiTuning(cfg) : createEdoTuning(cfg);
  const fallback = tuning.domain === 'ji' ? ['3/2', '5/4', '7/4'] : ['3/2', '5/4', '7/4'];
  const axes = (cfg.axes || []).slice(0, 3).map((text, i) => {
    try {
      const r = tuning.resolveAxis(text);
      return { text, value: r.value, via: r.via, ratio: r.ratio || null, error: null };
    } catch (err) {
      const r = tuning.resolveAxis(fallback[i]);
      return { text, value: r.value, via: r.via, ratio: null, error: err.message };
    }
  });
  while (axes.length < 3) {
    const r = tuning.resolveAxis(fallback[axes.length]);
    axes.push({ text: fallback[axes.length], value: r.value, via: r.via, ratio: r.ratio || null, error: null });
  }
  return { tuning, gens: axes.map(a => a.value), axes };
}
