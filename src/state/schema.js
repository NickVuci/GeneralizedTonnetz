// State schema: defaults, sanitising and legacy migration. Pure: no DOM.
// Every stored or shared state passes through sanitizeState, so bad or old
// input degrades to defaults field by field instead of failing.

import { defaultChordTypes, CHORD_PALETTE, BUILTIN_SHAPES } from '../overlays/chords.js';
import { TEMPERAMENTS } from '../tuning/temperaments.js';
import { wrapDegrees, MIN_DISTANCE, MAX_DISTANCE, FOV_MIN, FOV_MAX } from '../lattice/camera.js?v=1.3.0';

export const STATE_VERSION = 1;
export const MAX_PAN = 150;   // layout units from 1/1 the 2D view may travel
export const MAX_FOCUS = 40;  // lattice steps from 1/1 the 3D focus may travel
export const MAX_RADIUS = 8;  // the 3D block holds up to (2·8 + 1)³ notes
export const MAX_TARGET = 200; // lattice units the 3D camera may wander from the focus
export const SCHEMA_ID = 'generalized-tonnetz';

export const PAPER_SIZES = {
  A4: { w: 210, h: 297, label: 'A4' },
  A3: { w: 297, h: 420, label: 'A3' },
  Letter: { w: 215.9, h: 279.4, label: 'Letter' },
  Legal: { w: 215.9, h: 355.6, label: 'Legal' },
  Square: { w: 250, h: 250, label: 'Square' },
  Screen: { w: 0, h: 0, label: 'Screen' },
};

export function defaultState() {
  return {
    v: STATE_VERSION,
    tuning: { domain: 'edo', edo: 12, equave: '2/1', axes: ['3/2', '5/4', '7/4'], temperament: 'meantone', generator: null },
    view: {
      geometry: 'triangular', rotation: 0, spacing: 72, cx: 0, cy: 0,
      // 3D camera: it looks at the focus note plus `target` (lattice units) from `distance`
      // (null: far enough to see the whole block), with a `fov`° lens. Notes nearer than
      // `nearFade` units fade out so the camera can see past them.
      yaw: -30, pitch: 25, radius: 2, planes: 2, distance: null, target: [0, 0, 0], fov: 45, nearFade: 2.5, depthFade: 0.65,
      planeGap: 1, focus: [0, 0, 0], layers: 'all',
      jiRefs: ['', '', '', ''], // three axes and the derived diagonal
      labels: { edo: 'steps', ji: 'ratio', temperament: 'gen' },
      nodeStyle: 'circles', nodeSize: 0.26, showEdges: true, markUnison: true, echoes: true,
    },
    chords: { types: defaultChordTypes(), placements: [], active: 'any' },
    scale: { source: 'none', degrees: '', mosGenerator: '', mosSize: 7, mosRotation: 0, oddLimit: 5, display: 'highlight' },
    commas: { enabled: false, min: 0, max: 30, inverse: true, hideOthers: false },
    progression: { bpm: 100, steps: [] },
    audio: { enabled: true, baseHz: 261.63, timbre: 'mellow' },
    export: { paper: 'A4', orientation: 'portrait', dpi: 300, transparent: false, light: true, caption: true },
  };
}

const str = (v, d, max = 200) => (typeof v === 'string' ? v.slice(0, max) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const numIn = (v, d, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const intIn = (v, d, lo, hi) => Math.round(numIn(v, d, lo, hi));
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
const safeId = v => (typeof v === 'string' && /^[a-z0-9_-]{1,32}$/i.test(v) ? v : null);

export const MAX_STEPS = 128;
export const MAX_VOICES = 16;
export const validCoord = c => Array.isArray(c) && c.length === 3 &&
  c.every(n => Number.isInteger(n) && Math.abs(n) <= 512);

// Every step is drawn on the lattice; typeId (optional) links a step to the
// chord type it came from, so its name and colour follow the type.
function sanitizeProgression(p, typeIds) {
  const steps = [];
  for (const step of Array.isArray(p?.steps) ? p.steps.slice(0, MAX_STEPS) : []) {
    const coords = step?.coords;
    if (!Array.isArray(coords) || !coords.length || coords.length > MAX_VOICES || !coords.every(validCoord)) continue;
    const typeId = safeId(step.typeId);
    steps.push({
      name: str(step.name, 'Chord', 40), color: hex(step.color, CHORD_PALETTE[0]),
      typeId: typeId && typeIds.has(typeId) ? typeId : null,
      coords: coords.map(c => [...c]), bass: intIn(step.bass, 0, 0, coords.length - 1),
      ticks: intIn(step.ticks, 4, 1, 16),
    });
  }
  return { bpm: intIn(p?.bpm, 100, 30, 300), steps };
}

export function sanitizeState(raw) {
  const d = defaultState();
  if (!raw || typeof raw !== 'object') return d;
  const t = raw.tuning || {};
  const v = raw.view || {};
  const c = raw.chords || {};
  const s = raw.scale || {};
  const k = raw.commas || {};
  const a = raw.audio || {};
  const e = raw.export || {};

  const axes = Array.isArray(t.axes) ? t.axes.slice(0, 3).map(x => str(String(x), '', 40)) : [...d.tuning.axes];
  while (axes.length < 3) axes.push(d.tuning.axes[axes.length]);

  const types = [];
  const seen = new Set();
  for (const ty of Array.isArray(c.types) ? c.types.slice(0, 24) : d.chords.types) {
    const id = safeId(ty?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    types.push({
      id,
      name: str(ty.name, 'Chord', 40),
      shape: oneOf(ty.shape, [...Object.keys(BUILTIN_SHAPES), ''], ''),
      pitches: str(ty.pitches, '', 120),
      color: hex(ty.color, CHORD_PALETTE[types.length % CHORD_PALETTE.length]),
      repeat: bool(ty.repeat, false),
    });
  }
  // The built-in shapes are always available (they cannot be removed).
  for (const def of defaultChordTypes()) {
    if (!types.some(ty => ty.shape === def.shape)) {
      if (seen.has(def.id)) continue;
      seen.add(def.id);
      types.splice(Math.min(types.length, Object.keys(BUILTIN_SHAPES).indexOf(def.shape)), 0, def);
    }
  }
  // Placements are the chords of earlier versions and imported presets. They are
  // kept here only until placementsToSteps turns them into progression steps.
  const placements = [];
  for (const pl of Array.isArray(c.placements) ? c.placements.slice(0, 4000) : []) {
    const id = safeId(pl?.typeId);
    const r = pl?.root;
    if (!id || !seen.has(id) || !Array.isArray(r) || (r.length !== 2 && r.length !== 3)) continue;
    const root = [Number(r[0]), Number(r[1]), Number(r[2] ?? 0)];
    if (!root.every(x => Number.isInteger(x) && Math.abs(x) <= 1e6)) continue;
    placements.push({ typeId: id, root });
  }

  const labels = v.labels && typeof v.labels === 'object' ? v.labels : {};
  return {
    v: STATE_VERSION,
    tuning: {
      domain: oneOf(t.domain, ['edo', 'ji', 'temperament'], d.tuning.domain),
      edo: intIn(t.edo, d.tuning.edo, 1, 311),
      equave: str(t.equave, d.tuning.equave, 20) || '2/1',
      axes,
      temperament: oneOf(t.temperament, TEMPERAMENTS.map(x => x.key), 'meantone'),
      // generator in cents; null means the catalog tuning
      generator: t.generator === null || t.generator === undefined || t.generator === '' || !Number.isFinite(Number(t.generator))
        ? null : numIn(t.generator, null, 0.001, 1199.999),
    },
    view: {
      geometry: oneOf(v.geometry, ['triangular', 'square', 'prismatic', 'tetrahedral'], d.view.geometry),
      rotation: numIn(v.rotation, 0, -360, 360),
      spacing: numIn(v.spacing, d.view.spacing, 12, 400),
      // Far from 1/1 the exact ratios have hundreds of digits and a frame takes seconds,
      // so the view stays within reach of the origin ("Recentre" always comes back).
      cx: numIn(v.cx, 0, -MAX_PAN, MAX_PAN),
      cy: numIn(v.cy, 0, -MAX_PAN, MAX_PAN),
      yaw: wrapDegrees(numIn(v.yaw, d.view.yaw, -1e6, 1e6)),
      pitch: numIn(v.pitch, d.view.pitch, -89, 89),
      radius: intIn(v.radius, d.view.radius, 1, MAX_RADIUS),
      planes: intIn(v.planes ?? v.radius, d.view.planes, 0, MAX_RADIUS),
      distance: v.distance === null || v.distance === undefined ? null : numIn(v.distance, null, MIN_DISTANCE, MAX_DISTANCE),
      target: Array.isArray(v.target) && v.target.length === 3
        ? v.target.map(x => numIn(x, 0, -MAX_TARGET, MAX_TARGET)) : [0, 0, 0],
      fov: numIn(v.fov, d.view.fov, FOV_MIN, FOV_MAX),
      depthFade: numIn(v.depthFade, d.view.depthFade, 0, 1),
      nearFade: numIn(v.nearFade, d.view.nearFade, 0, 6),
      planeGap: numIn(v.planeGap, 1, 1, 2.5),
      focus: Array.isArray(v.focus) && v.focus.length === 3 && v.focus.every(x => Number.isInteger(Number(x)))
        ? v.focus.map(x => Math.max(-MAX_FOCUS, Math.min(MAX_FOCUS, Number(x)))) : [0, 0, 0],
      // 'all': every plane; 'focus': the plane through the focus note in full, its neighbours faded;
      // 'solo': the focused plane alone
      layers: oneOf(v.layers, ['focus', 'all', 'solo'], d.view.layers),
      jiRefs: d.view.jiRefs.map((_, i) => str(v.jiRefs?.[i], '', 96)),
      labels: {
        edo: oneOf(labels.edo, ['steps', 'edo', 'cents', 'ji', 'none'], 'steps'),
        ji: oneOf(labels.ji, ['ratio', 'cents', 'monzo', 'decimal', 'none'], 'ratio'),
        temperament: oneOf(labels.temperament, ['gen', 'ji', 'cents', 'none'], 'gen'),
      },
      nodeStyle: oneOf(v.nodeStyle, ['circles', 'labels'], 'circles'),
      nodeSize: numIn(v.nodeSize, d.view.nodeSize, 0.08, 0.48),
      showEdges: bool(v.showEdges, true),
      echoes: bool(v.echoes, true),
      markUnison: bool(v.markUnison, true),
    },
    chords: {
      types,
      placements,
      active: c.active === 'any' || seen.has(c.active) ? c.active : 'any',
    },
    scale: {
      source: oneOf(s.source, ['none', 'degrees', 'mos', 'odd'], 'none'),
      degrees: str(s.degrees, '', 400),
      mosGenerator: str(s.mosGenerator, '', 40),
      mosSize: intIn(s.mosSize, 7, 2, 311),
      mosRotation: intIn(s.mosRotation, 0, 0, 310),
      oddLimit: intIn(s.oddLimit, 5, 1, 31),
      display: oneOf(s.display, ['highlight', 'dim', 'hide'], 'highlight'),
    },
    commas: {
      enabled: bool(k.enabled, false),
      min: numIn(k.min, 0, 0, 600),
      max: numIn(k.max, 30, 0, 600),
      inverse: bool(k.inverse, true),
      hideOthers: bool(k.hideOthers, false),
    },
    progression: sanitizeProgression(raw.progression, seen),
    audio: {
      enabled: bool(a.enabled, true),
      baseHz: numIn(a.baseHz, 261.63, 20, 2000),
      timbre: oneOf(a.timbre, ['mellow', 'bright', 'organ', 'sine'], 'mellow'),
    },
    export: {
      paper: oneOf(e.paper, Object.keys(PAPER_SIZES), 'A4'),
      orientation: oneOf(e.orientation, ['portrait', 'landscape'], 'portrait'),
      dpi: oneOf(Number(e.dpi), [96, 150, 300], 300),
      transparent: bool(e.transparent, false),
      light: bool(e.light, true),
      caption: bool(e.caption, true),
    },
  };
}

function rgbToHex(value, fallback) {
  if (typeof value !== 'string') return fallback;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(value);
  if (!m) return fallback;
  return `#${[m[1], m[2], m[3]].map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
}

/** Is this object a state saved by the previous Generalized Tonnetz (versions 1–7)? */
export function isLegacyTonnetzState(raw) {
  return !!raw && typeof raw === 'object' && !raw.tuning && Number.isFinite(Number(raw.edo));
}

/**
 * Convert an old Generalized Tonnetz state (share link or localStorage) to this schema.
 * GT used offset coordinates (q, r) with r growing downward and pitch = X·q + Z·r,
 * where X is → and Z is ↘. Here pitch = g1·i + g2·j with g1 = → and g2 = ↗,
 * so i = q + r and j = −r. Up/Down anchors map to the Up/Down triangle roots.
 */
export function migrateLegacyTonnetz(raw) {
  const d = defaultState();
  const edo = intIn(raw.edo, 12, 1, 311);
  const mod = n => ((Math.round(Number(n)) % edo) + edo) % edo;
  let right, upRight;
  if (Number(raw.version) === 1 || raw.axisRight === undefined) {
    right = mod(raw.intervalX ?? 7);
    upRight = mod((raw.intervalX ?? 7) - (raw.intervalZ ?? 3));
  } else {
    right = mod(raw.axisRight);
    upRight = raw.axisUpRight !== undefined ? mod(raw.axisUpRight) : mod(raw.axisRight - (raw.axisDownRight ?? 3));
  }

  const size = numIn(raw.triangleSize, 75, 10, 400);
  const w = numIn(raw.canvasWidth, 1000, 100, 8000);
  const h = numIn(raw.canvasHeight, 1000, 100, 8000);

  const anchors = raw.overlayAnchors || {};
  if (!raw.overlayAnchors && Array.isArray(raw.overlays)) {
    // Older multi-overlay format: keep only anchors of up/down roles.
    for (const o of raw.overlays) {
      const role = o?.direction === 'down' ? 'down' : 'up';
      anchors[role] = (anchors[role] || []).concat(o?.anchors || []);
    }
  }
  const placements = [];
  for (const role of ['up', 'down']) {
    for (const an of Array.isArray(anchors[role]) ? anchors[role] : []) {
      const q = Number(an?.q), r = Number(an?.r);
      if (Number.isInteger(q) && Number.isInteger(r)) placements.push({ typeId: role, root: [q + r, -r, 0] });
    }
  }
  const types = defaultChordTypes();
  const colors = raw.overlayColors || {};
  const repeat = raw.overlayRepeatAll || {};
  for (const t of types) {
    t.color = rgbToHex(colors[t.id], t.color);
    t.repeat = !!repeat[t.id];
  }

  const ji = raw.latticeMode === 'ji';
  const seq = raw.progression;
  const steps = [];
  for (const step of Array.isArray(seq?.steps) ? seq.steps.slice(0, MAX_STEPS) : []) {
    if (!['up', 'down'].includes(step?.role) || !Number.isInteger(step.q) || !Number.isInteger(step.r)) continue;
    const type = types.find(t => t.id === step.role);
    // Keep the old bass choice even though the new shape lists the right vertex second.
    const coords = BUILTIN_SHAPES[type.shape].offsets.map(([i, j]) => [step.q + step.r + i, j - step.r, 0]);
    steps.push({ name: type.name, color: type.color, typeId: type.id, coords, bass: [0, 2, 1][step.bass], ticks: step.ticks });
  }

  const paper = Object.keys(PAPER_SIZES).includes(raw.canvasSize) ? raw.canvasSize : 'A4';
  const degrees = typeof raw.scaleDegrees === 'string' ? raw.scaleDegrees : '';

  return sanitizeState({
    ...d,
    tuning: ji ? {
      domain: 'ji', edo, equave: raw.jiPeriod || '2/1',
      axes: [raw.jiAxisRight || '3/2', raw.jiAxisUpRight || '5/4', d.tuning.axes[2]],
    } : { domain: 'edo', edo, equave: '2/1', axes: [String(right), String(upRight), d.tuning.axes[2]] },
    view: {
      ...d.view,
      spacing: size,
      cx: ji ? 0 : (w / 2) / size,
      cy: ji ? 0 : -(h / 2) / size,
      labels: ji ? { ...d.view.labels, ji: raw.jiLabelDisplay === 'fraction' ? 'ratio' : raw.jiLabelDisplay || 'monzo' } : d.view.labels,
      markUnison: raw.highlightZero !== false,
    },
    chords: { types, placements, active: 'any' },
    progression: { bpm: seq?.bpm, steps },
    audio: { ...d.audio, baseHz: seq?.hz ?? d.audio.baseHz },
    scale: { ...d.scale, source: degrees.trim() ? 'degrees' : 'none', degrees },
    export: { ...d.export, paper, orientation: raw.orientation === 'landscape' ? 'landscape' : 'portrait' },
  });
}
