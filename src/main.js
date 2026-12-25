// Generalized Tonnetz — start-up and UI wiring.
// Layout: a top bar (tuning, axes, layout, menus), the lattice, a chord dock
// at the bottom of the lattice, the progression track below it, and popovers
// for tuning, scale, view, export and chord editing. Every chord placed on the
// lattice is a step of the progression, and every step is drawn on the lattice.

import { createBuilder } from './ui/builder.js?v=1.3.5';
import { createProgression } from './ui/progression.js?v=1.3.7';
import { createStore } from './ui/store.js?v=1.3.3';
import { bindTuningDraft } from './ui/tuningDraft.js';
import { createLatticeView } from './ui/latticeView.js?v=1.3.2';
import { createFlyout, closeFlyout } from './ui/flyout.js?v=1.3.6';
import {
  exportFrame, renderPngBlob, renderSvgText, renderPdfBlob, download, fileStem, captionFor, drawExportPreview, drawViewPreview,
} from './ui/exporter.js?v=1.3.2';
import { createTuning, LABEL_FORMATS } from './tuning/tuning.js';
import { defaultState, sanitizeState, PAPER_SIZES } from './state/schema.js?v=1.3.3';
import {
  encodeStateToHash, decodeStateFromHash, loadStoredState,
  createPresetDocument, parsePresetDocument, loadSavedSetups, saveSavedSetups,
} from './state/share.js?v=1.3.3';
import { BUILTIN_SHAPES, CHORD_PALETTE, rootsInScale, resolveChordTypes, placementsToSteps } from './overlays/chords.js';
import { mosOptions, listCommas, resolveScale, scaleDockLabel } from './overlays/scale.js?v=1.3.7';
import { TEMPERAMENTS, getTemperament } from './tuning/temperaments.js';
import { getGeometry, coordId, pointInPolygon, polygonArea } from './lattice/geometry.js?v=1.3.0';
import { MIN_DISTANCE } from './lattice/camera.js?v=1.3.0';
import { playFrequencies } from './audio/audio.js?v=1.2.0';
import { mod } from './math/mos.js';
import { jiReferences } from './tuning/jiReferences.js';
import { centsOf, formatSignedCents, formatCents, jiSetWithinOddLimit, OCTAVE, parseRatio, powRatio } from './math/xen.js';

const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TONNETZ_BASIS = ['3/2', '5/4', '6/5'].map(parseRatio);

function isFiveLimit(ratio) {
  return [ratio.num, ratio.den].every(part => {
    for (const prime of [2n, 3n, 5n]) {
      while (part % prime === 0n) part /= prime;
    }
    return part === 1n;
  });
}

const simpleFiveLimit = jiSetWithinOddLimit(15).filter(item => isFiveLimit(item.ratio));

const PRESETS = [
  ['EDO', '12-EDO', '3/2 × 5/4', { domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] }],
  ['EDO', '19-EDO', '3/2 × 5/4', { domain: 'edo', edo: 19, axes: ['3/2', '5/4', '7/4'] }],
  ['EDO', '22-EDO', '3/2 × 5/4', { domain: 'edo', edo: 22, axes: ['3/2', '5/4', '7/4'] }],
  ['EDO', '31-EDO', '3/2 × 5/4', { domain: 'edo', edo: 31, axes: ['3/2', '5/4', '7/4'] }],
  ['EDO', '31-EDO', '3/2 × 7/4', { domain: 'edo', edo: 31, axes: ['3/2', '7/4', '5/4'] }],
  ['EDO', '41-EDO', '3/2 × 5/4', { domain: 'edo', edo: 41, axes: ['3/2', '5/4', '7/4'] }],
  ['EDO', '53-EDO', '3/2 × 5/4', { domain: 'edo', edo: 53, axes: ['3/2', '5/4', '7/4'] }],
  ['EDO', '72-EDO', '3/2 × 7/4', { domain: 'edo', edo: 72, axes: ['3/2', '7/4', '5/4'] }],
  ['Just intonation', '5-limit', '3/2 × 5/4', { domain: 'ji', equave: '2/1', axes: ['3/2', '5/4', '7/4'] }],
  ['Just intonation', '2.3.7', '3/2 × 7/4', { domain: 'ji', equave: '2/1', axes: ['3/2', '7/4', '5/4'] }],
  ['Just intonation', '2.5.7', '5/4 × 7/4', { domain: 'ji', equave: '2/1', axes: ['5/4', '7/4', '3/2'] }],
  ['Just intonation', '2.3.11', '3/2 × 11/8', { domain: 'ji', equave: '2/1', axes: ['3/2', '11/8', '7/4'] }],
  ['Just intonation', 'Tritave 3.5.7', '5/3 × 7/3', { domain: 'ji', equave: '3/1', axes: ['5/3', '7/3', '9/1'] }],
  ['Temperament', 'Meantone', '3/2 × 5/4', { domain: 'temperament', temperament: 'meantone', axes: ['3/2', '5/4', '7/4'] }],
  ['Temperament', 'Superpyth', '3/2 × 7/4', { domain: 'temperament', temperament: 'superpyth', axes: ['3/2', '7/4', '5/4'] }],
  ['Temperament', 'Mavila', '3/2 × 5/4', { domain: 'temperament', temperament: 'mavila', axes: ['3/2', '5/4', '7/4'] }],
  ['Temperament', 'Porcupine', '3/2 × 5/4', { domain: 'temperament', temperament: 'porcupine', axes: ['3/2', '5/4', '7/4'] }],
  ['Temperament', 'Magic', '3/2 × 5/4', { domain: 'temperament', temperament: 'magic', axes: ['3/2', '5/4', '7/4'] }],
  ['Temperament', 'Pajara', '3/2 × 7/4', { domain: 'temperament', temperament: 'pajara7', axes: ['3/2', '7/4', '5/4'] }],
  ['Temperament', 'Orwell', '3/2 × 7/4', { domain: 'temperament', temperament: 'orwell', axes: ['3/2', '7/4', '5/4'] }],
  ['3D', '12-EDO', '3/2 5/4 7/4', { domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] }, 'tetrahedral'],
  ['3D', '31-EDO', '3/2 5/4 7/4', { domain: 'edo', edo: 31, axes: ['3/2', '5/4', '7/4'] }, 'tetrahedral'],
  ['3D', '7-limit JI', '3/2 5/4 7/4', { domain: 'ji', equave: '2/1', axes: ['3/2', '5/4', '7/4'] }, 'tetrahedral'],
  ['3D', 'Septimal', '3/2 5/4 7/4', { domain: 'temperament', temperament: 'septimal', axes: ['3/2', '5/4', '7/4'] }, 'tetrahedral'],
  ['3D', 'Miracle', '3/2 5/4 7/4', { domain: 'temperament', temperament: 'miracle7', axes: ['3/2', '5/4', '7/4'] }, 'tetrahedral'],
].map(([group, name, axes, tuning, geometry]) => ({ group, name, axes, tuning: { generator: null, ...tuning }, geometry }));

// ── state ──
const params = new URLSearchParams(location.search);
const embed = params.get('embed') === '1';
const demo = params.get('demo') === '22edo';
const ui = {
  lastNonScaleTool: 'chord',
  tool: 'chord',      // 'play', 'scale' (pick scale notes) or 'chord' (place the active chord type)
  ghost: null,        // preview of what a click would do, under the mouse
  selected: null,     // node id
  hover: null,        // node
  sounding: new Set(),
  soundTimer: 0,
  output: 'view',
  pop: null,          // open popover id
  popAnchor: null,
  chordEdit: null,    // chord type id being edited, or 'new'
};

// Chords placed by earlier versions (and imported presets) become progression steps.
const store = createStore(await initialState(), {
  persist: !embed && !demo,
  normalize: s => (s.chords.placements.length ? placementsToSteps(s, createTuning(s.tuning)) : s),
});

async function initialState() {
  let state = null;
  if (location.hash.length > 1) {
    const decoded = await decodeStateFromHash(location.hash);
    if (decoded) state = decoded.state;
    else if (/^#[sj]=|^#[A-Za-z0-9+/=_-]{16,}$/.test(location.hash)) setTimeout(() => toast('That link could not be opened'), 0);
  }
  if (!state && demo) {
    state = defaultState();
    state.tuning.edo = 22;
    state.progression.steps = [
      ['up', 0, 0], ['down', -1, 1], ['up', -1, 0], ['up', 1, 0], ['up', 0, 0],
    ].map(([id, x, y], i) => {
      const { name, color } = state.chords.types.find(t => t.id === id);
      const coords = BUILTIN_SHAPES[id].offsets.map(([dx, dy]) => [x + dx, y + dy, 0]);
      return { name, color, typeId: id, coords, bass: 0, ticks: i === 4 ? 8 : 4 };
    });
  }
  if (!state && !embed) state = loadStoredState();
  return applyUrlParams(state || defaultState());
}

function applyUrlParams(state) {
  const s = structuredClone(state);
  if (params.has('domain')) s.tuning.domain = params.get('domain');
  if (params.has('edo')) s.tuning.edo = Number(params.get('edo'));
  if (params.has('equave')) s.tuning.equave = params.get('equave');
  if (params.has('axes')) params.get('axes').split(',').slice(0, 3).forEach((a, k) => { s.tuning.axes[k] = a; });
  if (params.has('radius')) s.view.radius = s.view.planes = Number(params.get('radius'));
  if (params.has('planes')) s.view.planes = Number(params.get('planes'));
  if (params.has('geometry')) s.view.geometry = params.get('geometry');
  if (params.has('temperament')) s.tuning.temperament = params.get('temperament');
  if (params.has('generator')) s.tuning.generator = Number(params.get('generator'));
  if (params.has('labels')) s.view.labels[s.tuning.domain] = params.get('labels');
  if (params.has('scale')) { s.scale.source = 'degrees'; s.scale.degrees = params.get('scale').replace(/,/g, ' '); }
  return sanitizeState(s);
}

let bundleKey = '';
let bundle = null;
function getBundle() {
  const t = store.get().tuning;
  const key = JSON.stringify(t);
  if (key !== bundleKey) { bundle = createTuning(t); bundleKey = key; }
  return bundle;
}

const is3d = () => getGeometry(store.get().view.geometry).dims === 3;

// ── lattice ──
let panMode = false;
const view = createLatticeView({
  panMode: () => panMode,
  building: () => !!builder.current(),
  canvas: $('lattice'),
  getState: store.get,
  getBundle,
  onViewChange: patch => store.update(s => { Object.assign(s.view, patch); }, { source: 'view' }),
  onHover: node => { ui.hover = node; updateReadout(); view.requestRender(); },
  onPointer: (x, y) => { ui.pointer = x === null ? null : { x, y }; queueGhost(); },
  onClick: handleCanvasClick,
  getOverlayOptions: (scene, screen) => {
    afterRender(scene);
    trackLost(scene);
    const opts = { selected: ui.selected, sounding: ui.sounding, ghost: ui.ghost, hovered: ui.hover?.id || null };
    const draft = builder.current();
    if (draft) {
      opts.draft = { coords: draft.coords.map(c => [...c]), bass: draft.bass, active: builder.active() };
      opts.selected = null;
      opts.ghost = null;
    } else if (progression.highlighted()) {
      const step = progression.highlighted();
      opts.draft = { coords: step.coords, bass: step.bass, active: step.bass };
    }
    if (ui.pop === 'exportPop' && ui.output === 'custom') opts.frame = exportFrame(store.get().export, screen);
    return opts;
  },
  onRendered: frame => {
    if (ui.pop === 'exportPop' && ui.output === 'view') drawViewPreview($('exportPreview'), frame);
    // A fitted 3D distance is only known once the lattice has a size.
    if (ui.pop === 'viewPop' && is3d()) syncViewControls();
  },
});

const progression = createProgression({
  store, view, getBundle, toast, undoToast: text => undoToast(text), redraw: view.requestRender,
  activate: () => { closePop(); ui.tool = 'chord'; },
});

const builder = createBuilder({ store, view, progression, getBundle, toast, useShape({ names, pitches }) {
  editChord('new');
  $('chordPitches').value = pitches.join(' ');
  if (!$('chordName').value.trim()) $('chordName').value = names[0] || '';
  previewNewChord();
}, clearHover() {
  closePop();
  closeFlyout();
  ui.pointer = ui.hover = ui.ghost = ui.selected = null;
  ui.sounding = new Set();
  updateReadout();
} });
let geometry = store.get().view.geometry;
store.subscribe((state, meta) => {
  if (geometry !== state.view.geometry || meta.replaced || meta.history) {
    builder.close();
    panMode = false;
    geometry = state.view.geometry;
  }
  if (builder.current()) {
    builder.resetHits();
    if (meta.source !== 'view') builder.render();
  }
  view.requestRender();
  $('undoBtn').disabled = !store.canUndo();
  $('redoBtn').disabled = !store.canRedo();
  if (meta.source === 'view') syncViewControls();
  else syncAll(meta);
});

// 3D: flying out of the block can leave nothing in view. After a moment, offer the way back.
let lostTimer = 0;
const seesNothing = scene => scene?.dims === 3 && !scene.nodes.some(n => n.onScreen && n.alpha > 0.3 && !n.hidden);
function trackLost(scene) {
  if (!seesNothing(scene)) {
    clearTimeout(lostTimer);
    lostTimer = 0;
    if (!$('lostHint').hidden) $('lostHint').hidden = true;
    return;
  }
  if ($('lostHint').hidden && !lostTimer) {
    lostTimer = setTimeout(() => { lostTimer = 0; if (seesNothing(view.getScene())) $('lostHint').hidden = false; }, 700);
  }
}
$('lostHint').addEventListener('click', () => {
  // Keep the camera's direction; bring its pivot back to the focused note at a distance that shows the block.
  store.update(s => { s.view.target = [0, 0, 0]; s.view.distance = null; }, { source: 'view' });
  $('lostHint').hidden = true;
});

// Things that depend on the scene (resolved chords, comma list) refresh after each frame.
let afterTimer = 0;
function afterRender() {
  clearTimeout(afterTimer);
  afterTimer = setTimeout(() => {
    renderDock();
    if (scaleFly.isOpen()) renderScaleResult();
    if (ui.pop === 'viewPop') renderCommaResult();
    if (ui.pop === 'chordPop') renderChordPop();
    if (ui.pop === 'exportPop' && ui.output === 'custom') drawExportPreview($('exportPreview'), store.get(), getBundle(), view.size());
    updateReadout();
  }, 60);
}

// ── clicking the lattice ──
// One function decides what a click at a point would do; the click handler and
// the hover preview both use it, so the preview always matches the click.
// Only placed chords count: their faint repeated copies cannot be tapped or hovered.
function placedShapeAt(px, py) {
  const scene = view.getScene();
  let best = null;
  for (const c of scene?.chordShapes || []) {
    if (c.echo) continue;
    const hull = c.hull.length >= 3 ? c.hull : null;
    if (!hull || !pointInPolygon(px, py, hull)) continue;
    const area = polygonArea(hull);
    if (!best || area < best.area) best = { shape: c, area };
  }
  return best?.shape || null;
}

function clickTarget(px, py) {
  const s = store.get();
  const b = getBundle();
  const scene = view.getScene();
  if (!scene) return null;
  if (ui.tool === 'scale') {
    const n = view.nodeAt(px, py, 1.8);
    return n ? { kind: 'scale', node: n } : null;
  }
  if (ui.tool === 'play') {
    const n = view.nodeAt(px, py, 1.2);
    if (n) return { kind: 'note', node: n };
    const shape = placedShapeAt(px, py);
    if (shape) return { kind: 'playChord', shape };
    const n2 = view.nodeAt(px, py, 2.2);
    return n2 ? { kind: 'note', node: n2 } : null;
  }
  const any = s.chords.active === 'any' || scene.resolvedChords.get(s.chords.active)?.needs3d;
  // With "Any", clicking right on a note plays it; the shapes are between the notes.
  if (any) {
    const n = view.nodeAt(px, py, 1);
    if (n) return { kind: 'note', node: n };
  }
  const usable = s.chords.types.filter(t => !scene.resolvedChords.get(t.id)?.error).map(t => t.id);
  const ids = any ? usable : usable.filter(id => id === s.chords.active);
  // A named shape can be rooted directly on a node.
  const root = !any && ids.length && view.nodeAt(px, py, 1);
  let hit = root ? { typeId: ids[0], root: root.c } : view.chordAt(px, py, ids);
  if (!hit && !any && ids.length) {
    const n = view.nodeAt(px, py, 2.2);
    if (n) hit = { typeId: ids[0], root: n.c };
  }
  if (hit) {
    // A tap toggles: a chord already in the progression is removed, otherwise it is added.
    // While Insert or Replace waits for a chord, a tap always places one.
    const type = s.chords.types.find(t => t.id === hit.typeId);
    const coords = scene.resolvedChords.get(type.id).offsets.map(o => addOffset(hit.root, o));
    const steps = progression.action() ? [] : stepsWith(s.progression.steps, coords);
    return { kind: 'place', type, root: hit.root, coords, steps, removes: steps.length > 0 };
  }
  const n = view.nodeAt(px, py, 2.2);
  return n ? { kind: 'note', node: n } : null;
}

// Indices of the steps that hold exactly these notes, in any order.
function stepsWith(steps, coords) {
  const key = list => list.map(coordId).sort().join(';');
  const want = key(coords);
  return steps.flatMap((step, i) => (key(step.coords) === want ? [i] : []));
}

// Tapping a chord that returns (steps 1 and 3) cycles through its steps.
function nextOf(steps) {
  const at = steps.indexOf(progression.selectedIndex());
  return steps[(at + 1) % steps.length];
}

const addOffset = (root, o) => [root[0] + o[0], root[1] + o[1], (root[2] || 0) + (o[2] || 0)];

function handleCanvasClick(px, py) {
  if (builder.current()) return builder.pick(px, py);
  const t = clickTarget(px, py);
  if (!t) {
    if (!progression.action()) progression.deselect();
    ui.selected = null;
  } else if (t.kind === 'note') {
    if (!progression.action()) progression.deselect();
    ui.selected = t.node.id;
    playCoords([t.node.c]);
  } else if (t.kind === 'playChord') {
    // A chord on the lattice selects its step on the track.
    progression.selectStep(nextOf(t.shape.steps));
  } else if (t.kind === 'scale') {
    toggleScaleNote(t.node);
  } else if (t.kind === 'place') {
    if (t.removes) {
      progression.removeSteps(t.steps);
      const which = t.steps.map(i => i + 1).join(', ');
      undoToast(`Removed ${t.type.name} · step${t.steps.length === 1 ? '' : 's'} ${which}`);
    } else {
      progression.append(t.type, t.coords);
      return;
    }
  }
  updateGhost();
  updateReadout();
  view.requestRender();
}

let ghostRaf = 0;
function queueGhost() {
  if (!ghostRaf) ghostRaf = requestAnimationFrame(() => { ghostRaf = 0; updateGhost(); });
}
function updateGhost() {
  if (builder.current()) { $('lattice').style.cursor = ''; return; }
  const prev = ui.ghost;
  ui.ghost = null;
  const scene = view.getScene();
  if (ui.pointer && scene) {
    const t = clickTarget(ui.pointer.x, ui.pointer.y);
    if (t?.kind === 'place') {
      const res = scene.resolvedChords.get(t.type.id);
      const coords = res.offsets.map(o => addOffset(t.root, o));
      const pts = coords.map(c => scene.projector.project(c));
      ui.ghost = { points: pts.length >= 3 ? convexHullPts(pts) : pts, color: t.type.color, removes: t.removes, type: t.type, coords };
    } else if (t?.kind === 'playChord') {
      ui.ghost = { points: t.shape.hull, color: t.shape.color, removes: false, type: store.get().chords.types.find(x => x.id === t.shape.typeId), coords: t.shape.coords };
    }
  }
  // A pointer cursor over anything a click acts on.
  const target = ui.pointer && scene ? clickTarget(ui.pointer.x, ui.pointer.y) : null;
  $('lattice').style.cursor = target ? 'pointer' : '';
  const key = g => (g ? `${g.type?.id}|${g.coords.map(c => c.join(',')).join(';')}|${g.removes}` : '');
  if (key(prev) !== key(ui.ghost)) { view.requestRender(); updateReadout(); }
}
function convexHullPts(pts) {
  const sorted = pts.map(q => ({ x: q.x, y: q.y })).sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [], up = [];
  for (const q of sorted) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let k = sorted.length - 1; k >= 0; k--) { const q = sorted[k]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop();
  return lo.concat(up);
}

// ── picking scale notes on the lattice ──
function scaleToken(p) {
  const t = getBundle().tuning;
  if (t.domain === 'edo') return String(p);
  if (t.domain === 'ji') return p.toFractionString();
  return p.m ? `${p.m}p${p.g < 0 ? '-' : '+'}${Math.abs(p.g)}g` : `${p.g}g`;
}
function toggleScaleNote(node) {
  const b = getBundle();
  const s = store.get();
  const scene = view.getScene();
  // Start from the scale on screen, so a MOS or odd-limit set can be edited note by note.
  let tokens = s.scale.source === 'degrees'
    ? s.scale.degrees.split(/[\s,;]+/).filter(Boolean)
    : (scene?.scale.pitches || []).map(scaleToken);
  const keyOf = tok => { try { return b.tuning.key(b.tuning.resolveInterval(tok)); } catch { return null; } };
  const centsOf = tok => { try { return b.tuning.cents(b.tuning.resolveInterval(tok)); } catch { return Infinity; } };
  const has = tokens.some(tok => keyOf(tok) === node.key);
  tokens = has ? tokens.filter(tok => keyOf(tok) !== node.key) : [...tokens, scaleToken(node.pitch)];
  tokens = [...new Set(tokens)].sort((x, y) => centsOf(x) - centsOf(y));
  store.update(st => { st.scale.source = 'degrees'; st.scale.degrees = tokens.join(' '); }, { group: 'scalePick' });
  if (!has) playCoords([node.c]);
}

function playCoords(coords) {
  const state = store.get();
  const { tuning, gens } = getBundle();
  ui.sounding = new Set(coords.map(coordId));
  clearTimeout(ui.soundTimer);
  ui.soundTimer = setTimeout(() => { ui.sounding = new Set(); view.requestRender(); }, 900);
  view.requestRender();
  if (!state.audio.enabled) return;
  progression.stop();
  const rootCents = tuning.cents(tuning.pitchAt(coords[0], gens));
  const freqs = coords.map(c => {
    // close voicing above the first note
    let rel = tuning.cents(tuning.pitchAt(c, gens)) - rootCents;
    rel = ((rel % tuning.equaveCents) + tuning.equaveCents) % tuning.equaveCents;
    return state.audio.baseHz * 2 ** ((rootCents + rel) / 1200);
  });
  playFrequencies(freqs, { timbre: state.audio.timbre });
}

function updateReadout() {
  const el = $('readout');
  const scene = view.getScene();
  // Read notes and their tuning from the same scene: after a tuning change the
  // previous scene's notes must not be described with the new tuning.
  if (!scene) { el.hidden = true; return; }
  const b = { tuning: scene.tuning, gens: scene.gens };
  const n = (ui.hover && scene.nodeIndex.get(ui.hover.id)) || (!ui.ghost && ui.selected && scene.nodeIndex.get(ui.selected)) || null;
  if (!n && ui.ghost?.type) {
    const labels = ui.ghost.coords.map(c => b.tuning.label(b.tuning.pitchAt(c, b.gens), b.tuning.defaultLabel));
    el.textContent = `${ui.ghost.type.name} · ${labels.join(' ')}${ui.ghost.removes ? ' · tap to remove' : ''}`;
    el.hidden = false;
    return;
  }
  if (!n) { el.hidden = true; return; }
  const hz = b.tuning.frequency(n.pitch, store.get().audio.baseHz);
  el.textContent = `${b.tuning.describe(n.pitch)} · ${hz.toFixed(2)} Hz`;
  el.hidden = false;
}

// ── toast ──
let toastTimer = 0;
function toast(text, action = null) {
  const el = $('toast');
  el.textContent = text;
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => { action.run(); el.classList.remove('is-visible', 'has-action'); });
    el.append(btn);
  }
  el.classList.toggle('has-action', !!action);
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible', 'has-action'), action ? 5000 : 2200);
}
const undoToast = text => toast(text, { label: 'Undo', run: () => store.undo() });

// ── popovers ──
// On phones each popover is a bottom sheet with a title and a close button.
for (const pop of document.querySelectorAll('.pop')) {
  const head = document.createElement('div');
  head.className = 'pop-head';
  head.innerHTML = '<b></b><button type="button" class="pop-x" aria-label="Close">×</button>';
  head.firstChild.textContent = pop.getAttribute('aria-label');
  head.querySelector('.pop-x').addEventListener('click', () => closePop());
  // The top bar has no room for the help button on phones, so the View sheet carries it.
  if (pop.id === 'viewPop') head.lastChild.insertAdjacentHTML('beforebegin', '<button type="button" class="link pop-help" data-pop="helpPop" aria-haspopup="dialog">Help</button>');
  pop.prepend(head);
}
function openPop(id, anchor) {
  if (ui.pop === id && ui.popAnchor === anchor) { closePop(); return; }
  closePop();
  closeFlyout();
  const pop = $(id);
  ui.pop = id;
  ui.popAnchor = anchor;
  if (anchor?.dataset.pop) anchor.setAttribute('aria-expanded', 'true');
  pop.hidden = false;
  if (id === 'viewPop') renderCommaResult();
  if (id === 'chordPop') renderChordPop();
  if (id === 'exportPop') {
    setOutput('view');
    pop.scrollTop = 0;
  }
  positionPop();
  // Keyboard users land inside the menu; Tab then reaches its first control.
  pop.setAttribute('tabindex', '-1');
  pop.focus({ preventScroll: true });
  view.requestRender();
}
function closePop() {
  if (!ui.pop) return;
  const pop = $(ui.pop);
  const hadFocus = pop.contains(document.activeElement);
  pop.hidden = true;
  if (hadFocus && ui.popAnchor?.isConnected) ui.popAnchor.focus({ preventScroll: true });
  if (ui.popAnchor?.dataset.pop) ui.popAnchor.setAttribute('aria-expanded', 'false');
  ui.pop = null;
  ui.popAnchor = null;
  ui.chordEdit = null;
  view.requestRender();
}
function positionPop() {
  if (!ui.pop || !ui.popAnchor) return;
  const pop = $(ui.pop);
  if (window.matchMedia('(max-width: 760px)').matches) { pop.style.left = ''; pop.style.top = ''; return; }
  const app = $('app').getBoundingClientRect();
  const a = ui.popAnchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.max(8, Math.min(a.left - app.left, app.width - w - 8));
  const below = a.top - app.top < app.height / 2;
  const top = below ? a.bottom - app.top + 6 : Math.max(8, a.top - app.top - h - 6);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}
window.addEventListener('resize', positionPop);
for (const btn of document.querySelectorAll('[data-pop]')) {
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', btn.dataset.pop);
  btn.addEventListener('click', () => openPop(btn.dataset.pop, btn));
}
document.addEventListener('pointerdown', e => {
  if (!ui.pop) return;
  const t = e.target;
  // Working on the lattice keeps the popover open (pan to frame an export, try a scale).
  if (t.closest('.pop') || t === $('lattice') || t.closest('.view-tools') || t.closest('.flyout-menu') || ui.popAnchor?.contains(t)) return;
  if (t.closest('[data-pop]') || t.closest('.chip')) return; // their own click handlers decide
  closePop();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (closeFlyout({ focus: true })) return;
    if (ui.pop) closePop();
    else if (builder.current()) builder.close();
    else if (progression.cancelAction()) return;
    else if (progression.deselect()) return;
    else if (ui.selected) { ui.selected = null; updateReadout(); view.requestRender(); }
    return;
  }
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { if (store.undo()) e.preventDefault(); return; }
    if ((k === 'z' && e.shiftKey) || k === 'y') { if (store.redo()) e.preventDefault(); return; }
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.key === 'f' || e.key === 'F') && (ui.hover || ui.selected)) {
    // F: fly to the hovered (or selected) note
    const n = ui.hover || view.getScene()?.nodeIndex.get(ui.selected);
    if (n && is3d()) { view.focusOn(n.c); e.preventDefault(); }
    return;
  }
  if (!e.defaultPrevented && is3d() && (e.key === 'PageUp' || e.key === 'PageDown')) {
    view.stepFocus(0, 0, e.key === 'PageUp' ? 1 : -1);
    e.preventDefault();
    return;
  }
  if (!builder.current() && /^[0-9]$/.test(e.key)) {
    // 0 Play, 1 Pick scale notes, 2 Any, then each chord shape in dock order.
    const tool = ['play', 'scale', 'any', ...dockTypes().map(t => t.id)][Number(e.key)];
    if (tool) { closeFlyout(); selectTool(tool); e.preventDefault(); }
  }
});

// ── controls: helpers ──
function setVal(id, value) {
  const el = $(id);
  if (!el || document.activeElement === el) return;
  if (el.type === 'checkbox') el.checked = !!value;
  else if (String(el.value) !== String(value)) el.value = value;
}
function bindSeg(attr, apply) {
  for (const btn of document.querySelectorAll(`[data-${attr}]`)) btn.addEventListener('click', () => apply(btn.dataset[attr]));
}
function syncSeg(attr, value) {
  for (const btn of document.querySelectorAll(`[data-${attr}]`)) btn.setAttribute('aria-checked', String(btn.dataset[attr] === value));
}
// Typing in one field collapses into one undo step.
const onInput = (id, fn, opts) => $(id).addEventListener('input', e => store.update(s => fn(s, e.target), opts || { group: id }));
const onChange = (id, fn, opts) => $(id).addEventListener('change', e => store.update(s => fn(s, e.target), opts));

// ── tuning ──
bindSeg('domain', domain => {
  const s = store.get();
  if (s.tuning.domain === domain) return;
  const b = getBundle();
  store.update(st => {
    // Ratios carry across domains; step and generator counts become the ratio they stand for.
    st.tuning.axes = st.tuning.axes.map((text, i) => (/[/:]/.test(text) ? text : (b.tuning.ratioTextOfAxis(b.gens[i]) || ['3/2', '5/4', '7/4'][i])));
    st.tuning.domain = domain;
  });
});
const edoField = $('edoInput');
const edoDraft = bindTuningDraft(edoField, {
  edit: () => String(store.get().tuning.edo),
  read: () => String(store.get().tuning.edo),
  validate(text) {
    const n = Number(text);
    if (!/^\d+$/.test(text) || !Number.isInteger(n) || n < 1 || n > 311) throw new Error('Invalid divisions');
    return n;
  },
  apply(n) {
    if (n !== store.get().tuning.edo) store.update(s => { s.tuning.edo = n; }, { group: 'edoInput' });
    edoField.setAttribute('aria-invalid', 'false');
  },
  onError() {
    edoField.setAttribute('aria-invalid', 'true');
    toast('Enter a division count from 1 to 311');
  },
  restore: syncAll,
});
edoField.addEventListener('keydown', e => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  if (!edoDraft.commit()) return;
  edoField.value = String(Math.max(1, Math.min(311, store.get().tuning.edo + (e.key === 'ArrowUp' ? 1 : -1))));
  edoDraft.commit();
});

function generatorEdit([p, g]) {
  return p ? `${p}p${g < 0 ? '-' : '+'}${Math.abs(g)}g` : `${g}g`;
}

function stepAxis(k, dir) {
  const b = getBundle();
  const d = b.tuning.domain;
  if (d === 'ji') return null;
  const v = b.axes[k].value;
  return d === 'edo' ? String(mod(v + dir, b.tuning.edo)) : generatorEdit([v[0], v[1] + dir]);
}

for (const k of [0, 1, 2]) {
  const field = $(`axis${k}`);
  const wrap = $(`axis${k}Wrap`);
  const draft = bindTuningDraft(field, {
    edit: () => field.dataset.edit,
    read: () => field.dataset.resolved,
    validate(text) {
      const { value } = getBundle().tuning.resolveAxis(text);
      if (Array.isArray(value) ? !value.every(Number.isSafeInteger) : typeof value === 'number' && !Number.isSafeInteger(value)) {
        throw new Error('Invalid interval');
      }
      return text;
    },
    apply(text) {
      if (store.get().tuning.axes[k] !== text) store.update(s => { s.tuning.axes[k] = text; }, { group: `axis${k}` });
    },
    onError() {
      const d = store.get().tuning.domain;
      field.setAttribute('aria-invalid', 'true');
      wrap.classList.add('is-error');
      $(`axis${k}Val`).textContent = 'Invalid interval';
      toast(d === 'edo' ? 'Use steps, ratio or cents (7, 3/2, 700c)'
        : d === 'ji' ? 'Enter a ratio (e.g. 3/2)' : 'Enter a ratio or generator count (e.g. 4g)');
    },
    restore: syncAll,
  });
  field.addEventListener('keydown', e => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || getBundle().tuning.domain === 'ji') return;
    e.preventDefault();
    if (!draft.commit()) return;
    field.value = stepAxis(k, e.key === 'ArrowUp' ? 1 : -1);
    draft.commit();
  });
  for (const btn of wrap.querySelectorAll('[data-axis-step]')) {
    btn.addEventListener('click', () => {
      if (document.activeElement === field) {
        if (!draft.commit()) return;
        field.blur();
      }
      const text = stepAxis(k, Number(btn.dataset.direction));
      if (text !== null) store.update(s => { s.tuning.axes[k] = text; }, { group: `axis${k}` });
    });
  }
}
$('temperamentSelect').innerHTML = TEMPERAMENTS.map(t => `<option value="${t.key}">${t.name}</option>`).join('');
onChange('temperamentSelect', (s, el) => { s.tuning.temperament = el.value; s.tuning.generator = null; });
onChange('generatorInput', (s, el) => { s.tuning.generator = el.value.trim() === '' ? null : Number(el.value); });
$('generatorResetBtn').addEventListener('click', () => store.update(s => { s.tuning.generator = null; }));
onChange('equaveInput', (s, el) => { s.tuning.equave = el.value.trim() || '2/1'; });

$('presetList').innerHTML = ['EDO', 'Just intonation', 'Temperament', '3D'].map(g => `<div class="group-label" data-group="${g}">${g}</div>${
  PRESETS.map((p, k) => (p.group === g ? `<button type="button" data-group="${g}" data-preset="${k}" title="${p.name} · ${p.axes}"><span>${p.name}</span><small>${p.axes}</small></button>` : '')).join('')}`).join('');
// Show the current domain's presets, plus the 3D ones.
function filterPresets() {
  const mine = { edo: 'EDO', ji: 'Just intonation', temperament: 'Temperament' }[store.get().tuning.domain];
  $('presetList').querySelectorAll('[data-group]').forEach(el => { el.hidden = el.dataset.group !== mine && el.dataset.group !== '3D'; });
}
function markCurrentPreset() {
  const s = store.get();
  const t = s.tuning;
  const three = is3d();
  PRESETS.forEach((p, k) => {
    const q = p.tuning;
    const same = q.domain === t.domain
      && (q.domain !== 'edo' || q.edo === t.edo)
      && (q.domain !== 'temperament' || q.temperament === t.temperament)
      && (q.domain !== 'ji' || (q.equave || '2/1') === t.equave)
      && q.axes[0] === t.axes[0] && q.axes[1] === t.axes[1]
      && (p.group !== '3D' || (three && p.geometry === s.view.geometry));
    $('presetList').querySelector(`[data-preset="${k}"]`).classList.toggle('is-current', same);
  });
}
$('presetList').addEventListener('click', e => {
  const btn = e.target.closest('[data-preset]');
  if (!btn) return;
  const p = PRESETS[Number(btn.dataset.preset)];
  store.update(s => {
    s.tuning = { ...s.tuning, equave: '2/1', ...structuredClone(p.tuning) };
    if (p.geometry) s.view.geometry = p.geometry;
    else if (getGeometry(s.view.geometry).dims === 3) s.view.geometry = 'triangular';
  });
  closePop();
});

// ── saved setups ──
let saved = loadSavedSetups();
function setupSummary(state) {
  const t = state.tuning;
  const base = t.domain === 'edo' ? `${t.edo}-EDO` : t.domain === 'ji' ? 'JI' : getTemperament(t.temperament).name;
  return `${base}${state.progression.steps.length ? ' · ' + state.progression.steps.length + ' steps' : ''}`;
}
function renderSaved() {
  $('savedList').innerHTML = saved.map((x, k) =>
    `<div class="saved-item"><button type="button" class="open" data-saved="${k}" title="Open ${esc(x.name)}">${esc(x.name)}${setupSummary(x.state) === x.name ? '' : `<small>${esc(setupSummary(x.state))}</small>`}</button><button type="button" class="del" data-del="${k}" aria-label="Delete ${esc(x.name)}" title="Delete">×</button></div>`).join('');
}
function saveCurrent() {
  const input = $('saveName');
  const name = input.value.trim() || setupSummary(store.get());
  saved = [{ name, state: structuredClone(store.get()) }, ...saved.filter(x => x.name !== name)].slice(0, 24);
  if (!saveSavedSetups(saved)) toast('Could not save in this browser');
  else toast(`Saved “${name}”`);
  input.value = '';
  renderSaved();
}
$('saveBtn').addEventListener('click', saveCurrent);
$('saveName').addEventListener('keydown', e => { if (e.key === 'Enter') saveCurrent(); });
$('savedList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    const gone = saved[Number(del.dataset.del)];
    saved = saved.filter((_, k) => k !== Number(del.dataset.del));
    saveSavedSetups(saved);
    renderSaved();
    toast(`Deleted “${gone.name}”`, { label: 'Undo', run: () => { saved = [gone, ...saved]; saveSavedSetups(saved); renderSaved(); } });
    return;
  }
  const open = e.target.closest('[data-saved]');
  if (!open) return;
  const item = saved[Number(open.dataset.saved)];
  store.replace(item.state);
  closePop();
  undoToast(`Opened “${item.name}”`);
});
renderSaved();

// ── layout and view ──
// The rail's flyouts open to the left, or downward when the rail lies along
// the top of a short landscape screen.
const railSide = () => (window.matchMedia('(max-height: 500px) and (orientation: landscape)').matches ? 'below' : 'left');
const fadeFly = createFlyout({ toggle: $('fadeToggle'), menu: $('fadeMenu'), side: railSide, beforeOpen: closePop });
createFlyout({ toggle: $('layoutToggle'), menu: $('layoutMenu'), side: railSide, pick: '[data-geometry]' });
createFlyout({ toggle: $('depthToggle'), menu: $('depthMenu'), side: railSide, pick: '[data-depth]' });
// A flyout's button wears the icon of the current choice.
function showChoice(toggle, option, label) {
  if (!option) return;
  const key = option.dataset.geometry || option.dataset.depth;
  if (toggle.dataset.shows !== key) {
    toggle.innerHTML = option.querySelector('svg').outerHTML;
    toggle.dataset.shows = key;
  }
  const text = `${label}: ${option.querySelector('span').textContent}`;
  toggle.setAttribute('aria-label', text);
  toggle.title = text;
}
bindSeg('geometry', g => store.update(s => { s.view.geometry = g; }));
bindSeg('depth', d => store.update(s => { s.view.layers = d; }, { source: 'view' }));
bindSeg('nodestyle', v => store.update(s => { s.view.nodeStyle = v; }));
onChange('labelSelect', (s, el) => { s.view.labels[s.tuning.domain] = el.value; });
onInput('spacingInput', (s, el) => { s.view.spacing = Number(el.value); }, { source: 'view' });
onInput('nodeSizeInput', (s, el) => { s.view.nodeSize = Number(el.value); }, { source: 'view' });
onInput('rotationInput', (s, el) => { s.view.rotation = Number(el.value); }, { source: 'view' });
onInput('radiusInput', (s, el) => { s.view.radius = Number(el.value); }, { source: 'view' });
onInput('planesInput', (s, el) => { s.view.planes = Number(el.value); }, { source: 'view' });
onInput('yawInput', (s, el) => { s.view.yaw = Number(el.value); }, { source: 'view' });
onInput('pitchInput', (s, el) => { s.view.pitch = Number(el.value); }, { source: 'view' });
onChange('edgesInput', (s, el) => { s.view.showEdges = el.checked; });
onChange('echoesInput', (s, el) => { s.view.echoes = el.checked; });
onInput('gapInput', (s, el) => { s.view.planeGap = Number(el.value); }, { source: 'view' });
// 3D distance on a log scale: each step of the slider is the same proportion.
const DISTANCE_SLIDER_MAX = 120;
const sliderToDistance = x => MIN_DISTANCE * (DISTANCE_SLIDER_MAX / MIN_DISTANCE) ** (x / 100);
const distanceToSlider = d => 100 * Math.log(d / MIN_DISTANCE) / Math.log(DISTANCE_SLIDER_MAX / MIN_DISTANCE);
onInput('distanceInput', (s, el) => { s.view.distance = sliderToDistance(Number(el.value)); }, { source: 'view' });
onInput('fovInput', (s, el) => {
  // Keep the notes at the pivot the same size, so the slider changes only the depth effect.
  const next = Number(el.value);
  const d = s.view.distance ?? view.camera()?.distance;
  const tan = a => Math.tan(a * Math.PI / 360);
  if (s.view.distance !== null && d) s.view.distance = d * tan(s.view.fov) / tan(next);
  s.view.fov = next;
}, { source: 'view' });
onInput('depthFadeInput', (s, el) => { s.view.depthFade = el.valueAsNumber; }, { source: 'view' });
onInput('nearFadeInput', (s, el) => { s.view.nearFade = Number(el.value); }, { source: 'view' });
$('panMode').onclick = () => { panMode = !panMode; syncViewControls(); };
$('layerUpBtn').addEventListener('click', () => view.stepFocus(0, 0, 1));
$('layerDownBtn').addEventListener('click', () => view.stepFocus(0, 0, -1));
$('topViewBtn').addEventListener('click', () => store.update(s => {
  // Toggle between looking straight down on the focused plane (oriented like the
  // 2D Tonnetz) and the default angled view.
  if (s.view.pitch >= 85) Object.assign(s.view, { yaw: -30, pitch: 25 });
  else Object.assign(s.view, { yaw: 0, pitch: 89 });
}, { source: 'view' }));
onChange('unisonInput', (s, el) => { s.view.markUnison = el.checked; });
onChange('soundInput', (s, el) => { s.audio.enabled = el.checked; });
onChange('baseHzInput', (s, el) => { s.audio.baseHz = Number(el.value); });
onChange('timbreSelect', (s, el) => { s.audio.timbre = el.value; });

$('resetViewBtn').addEventListener('click', () => store.update(s => {
  if (is3d()) Object.assign(s.view, { yaw: -30, pitch: 25, target: [0, 0, 0], distance: null, focus: [0, 0, 0] });
  else Object.assign(s.view, { cx: 0, cy: 0, rotation: 0 });
}, { source: 'view' }));
$('undoBtn').addEventListener('click', () => store.undo());
$('redoBtn').addEventListener('click', () => store.redo());
$('zoomInBtn').addEventListener('click', () => view.zoomCentre(1.2));
$('zoomOutBtn').addEventListener('click', () => view.zoomCentre(1 / 1.2));

// ── dock: what a click does ──
// Play remains a direct tool. Scale and chord choices share an upward
// flyout, with the current choice shown on the dock button.
const ANY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18L12 4z"/><path d="M7.5 12h9"/></svg>';
const EDIT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
const PLUS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

// Shapes that can be placed in this geometry (tetrads only in 3D).
function dockTypes() {
  const scene = view.getScene();
  return store.get().chords.types.filter(t => !scene?.resolvedChords.get(t.id)?.needs3d);
}

const scaleFly = createFlyout({
  toggle: $('scaleToggle'), menu: $('scaleMenu'), side: 'above',
  pick: '[data-tool="scale"], [data-scale-off], [data-scale-done]',
  beforeOpen: () => { closePop(); renderScaleResult(); },
});
// Resolve the selection from current state, not a possibly stale rendered frame.
let dockScaleCache;
function getDockScaleResult(scale = store.get().scale) {
  const b = getBundle();
  const key = JSON.stringify(scale);
  if (dockScaleCache?.bundle !== b || dockScaleCache.key !== key) {
    dockScaleCache = { bundle: b, key, result: resolveScale(scale, b.tuning, b.axes.map(a => a.text)) };
  }
  return dockScaleCache.result;
}
function renderScaleToggle() {
  const { scale } = store.get();
  const picking = ui.tool === 'scale';
  const result = getDockScaleResult(scale);
  const name = scaleDockLabel(scale, result, picking);
  const toggle = $('scaleToggle');
  if ($('scaleToggleName').textContent !== name) $('scaleToggleName').textContent = name;
  toggle.classList.toggle('is-active', picking);
  toggle.classList.toggle('is-broken', !!result.error);
  toggle.setAttribute('aria-label', `Scale: ${name}`);
  toggle.title = result.error || result.summary || `Scale: ${name} · choose or edit a scale`;
  $('scaleMenu').querySelector('[data-tool="scale"]').setAttribute('aria-pressed', String(picking));
  $('scaleMenu').querySelector('[data-scale-off]').disabled = scale.source === 'none' && !picking;
  if (scaleFly.isOpen()) scaleFly.place();
}

function stopPickingScale() {
  if (ui.tool === 'scale') selectTool(ui.lastNonScaleTool === 'play' ? 'play' : store.get().chords.active);
}

const chordFly = createFlyout({
  toggle: $('chordToggle'), menu: $('chordMenu'), side: 'above',
  beforeOpen: closePop,
});
const stepMoreFly = createFlyout({
  toggle: $('stepMore'), menu: $('stepMoreMenu'), side: 'above',
  // Prevent the playback cursor from changing the target while choosing an action.
  beforeOpen: () => { closePop(); progression.stop(); },
});

let dockKey = '';
function renderDock() {
  const s = store.get();
  const scene = view.getScene();
  const types = dockTypes();
  for (const b of $('dock').querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(ui.tool === b.dataset.tool));
  renderScaleToggle();

  const counts = new Map();
  for (const p of s.progression.steps) counts.set(p.typeId, (counts.get(p.typeId) || 0) + 1);
  const errorOf = t => scene?.resolvedChords.get(t.id)?.error || '';
  const key = JSON.stringify([ui.tool === 'chord', s.chords.active, types.map(t => [t.id, t.name, t.color, errorOf(t)]), [...counts]]);
  if (key === dockKey) { if (chordFly.isOpen()) chordFly.place(); return; }
  dockKey = key;

  // The button shows the current shape, highlighted while clicks place it.
  const active = types.find(t => t.id === s.chords.active) || null;
  const toggle = $('chordToggle');
  const name = active ? active.name : 'Any';
  $('chordToggleIcon').innerHTML = active ? `<span class="swatch" style="background:${esc(active.color)}"></span>` : ANY_ICON;
  $('chordToggleName').textContent = name;
  toggle.classList.toggle('is-active', ui.tool === 'chord');
  toggle.classList.toggle('is-broken', !!(active && errorOf(active)));
  toggle.setAttribute('aria-label', `Chord: ${name}`);
  toggle.title = (active && errorOf(active)) || (active
    ? `${name} · choose another shape · right-click to edit`
    : 'Any: place the shape you click inside · choose a named shape');

  // The list: Any, every shape with its count and an edit button, then New and Clear.
  const key9 = k => (k <= 9 ? `<kbd>${k}</kbd>` : '');
  let html = `<div class="dock-row"><button type="button" class="dock-opt" data-tool="any" aria-pressed="${!active}" title="Place the shape you click inside">${ANY_ICON}<span class="name">Any</span>${key9(2)}</button></div>`;
  types.forEach((t, k) => {
    const err = errorOf(t);
    const c = counts.get(t.id) || 0;
    html += `<div class="dock-row"><button type="button" class="dock-opt${err ? ' is-broken' : ''}" data-tool="${esc(t.id)}" aria-pressed="${active?.id === t.id}"${err ? ` title="${esc(err)}"` : ''}>`
      + `<span class="swatch" style="background:${esc(t.color)}"></span><span class="name">${esc(t.name)}</span>${c ? `<span class="count" title="${c} placed">×${c}</span>` : ''}${key9(k + 3)}</button>`
      + `<button type="button" class="chord-edit" data-edit="${esc(t.id)}" title="Edit ${esc(t.name)}" aria-label="Edit ${esc(t.name)}">${EDIT_ICON}</button></div>`;
  });
  const placed = s.progression.steps.length;
  html += `<div class="dock-foot"><button type="button" class="dock-opt" data-edit="new">${PLUS_ICON}<span class="name">New chord</span></button>`;
  if (placed) html += `<button type="button" class="dock-opt danger" id="clearAllChip" title="Remove all placed chords">${TRASH_ICON}<span class="name">Clear ${placed}</span></button>`;
  html += '</div>';
  $('chordMenu').innerHTML = html;
  if (chordFly.isOpen()) chordFly.place();
}

function selectTool(tool) {
  if (tool !== 'scale') ui.lastNonScaleTool = tool === 'play' ? 'play' : 'chord';
  if (ui.pop === 'chordPop') closePop();
  if (tool === 'play' || tool === 'scale') {
    ui.tool = tool;
  } else {
    ui.tool = 'chord';
    if (store.get().chords.active !== tool) { store.update(s => { s.chords.active = tool; }); return; }
  }
  dockKey = '';
  renderDock();
  updateGhost();
}

function editChord(target) {
  const reopen = !(ui.pop === 'chordPop' && ui.chordEdit === target);
  closePop();
  if (reopen) { ui.chordEdit = target; openPop('chordPop', $('chordToggle')); }
}

$('dock').addEventListener('click', e => {
  const chip = e.target.closest('[data-tool]');
  if (chip) selectTool(chip.dataset.tool);
});
$('chordMenu').addEventListener('click', e => {
  const edit = e.target.closest('[data-edit]');
  if (edit) { editChord(edit.dataset.edit); return; }
  if (e.target.closest('#clearAllChip')) {
    $("seqClear").click();
    return;
  }
  const opt = e.target.closest('[data-tool]');
  if (opt) selectTool(opt.dataset.tool);
});
// Right-click a shape (or the button showing it) to edit it.
$('chordMenu').addEventListener('contextmenu', e => {
  const opt = e.target.closest('[data-tool]');
  if (!opt || opt.dataset.tool === 'any') return;
  e.preventDefault();
  closeFlyout();
  editChord(opt.dataset.tool);
});
$('chordToggle').addEventListener('contextmenu', e => {
  e.preventDefault();
  const id = store.get().chords.active;
  if (id !== 'any' && dockTypes().some(t => t.id === id)) { closeFlyout(); editChord(id); }
  else if (!chordFly.isOpen()) chordFly.show();
});

// ── chord editor ──
function editedType() {
  return store.get().chords.types.find(t => t.id === ui.chordEdit) || null;
}
function renderChordPop() {
  const isNew = ui.chordEdit === 'new';
  const t = editedType();
  if (!isNew && !t) { closePop(); return; }
  const scene = view.getScene();
  $('chordPop').querySelector('.pop-head b').textContent = isNew ? 'New chord' : t.name;
  $('chordAddActions').hidden = !isNew;
  $('chordEditActions').hidden = isNew;
  $('pickChordNotes').hidden = !isNew;
  $('chordPitches').hidden = !isNew && !!t.shape;
  $('chordQuick').hidden = !isNew;
  if (isNew) {
    if (!$('chordColor').dataset.touched) $('chordColor').value = CHORD_PALETTE[(store.get().chords.types.length + 2) % CHORD_PALETTE.length];
    previewNewChord();
    return;
  }
  setVal('chordColor', t.color);
  setVal('chordName', t.name);
  setVal('chordPitches', t.pitches);
  const res = scene?.resolvedChords.get(t.id);
  $('chordInfo').textContent = res?.error || (res?.pitchLabels || []).join(' · ');
  $('chordInfo').classList.toggle('is-error', !!res?.error);
  const count = store.get().progression.steps.filter(p => p.typeId === t.id).length;
  $('chordClearBtn').textContent = count ? `Clear ${count}` : 'Clear';
  $('chordClearBtn').disabled = !count;
  $('chordDeleteBtn').hidden = !!t.shape;
  $('chordFillBtn').disabled = !scene?.scale.keys || !!res?.error;
  $('chordFillBtn').title = scene?.scale.keys ? 'Add this chord on every scale degree where it fits' : 'Choose a scale first';
  $('chordClearBtn').title = 'Remove its steps from the progression';
}
// Steps made from a chord type keep its name and colour in step with it.
const updateEdited = (fn, group) => {
  const id = ui.chordEdit;
  if (!id || id === 'new') return;
  store.update(s => {
    const t = s.chords.types.find(x => x.id === id);
    if (!t) return;
    fn(t);
    for (const step of s.progression.steps) if (step.typeId === id) Object.assign(step, { name: t.name, color: t.color });
  }, { group });
};
$('chordColor').addEventListener('input', e => { e.target.dataset.touched = '1'; updateEdited(t => { t.color = e.target.value; }, 'chordColor'); });
$('chordName').addEventListener('change', e => updateEdited(t => { t.name = e.target.value.trim() || t.name; }));
$('chordPitches').addEventListener('change', e => updateEdited(t => { t.pitches = e.target.value; }));
$('chordClearBtn').addEventListener('click', () => {
  const id = ui.chordEdit;
  const n = store.get().progression.steps.filter(p => p.typeId === id).length;
  store.update(s => { s.progression.steps = s.progression.steps.filter(p => p.typeId !== id); });
  undoToast(`Removed ${n} step${n === 1 ? '' : 's'}`);
});
$('chordDeleteBtn').addEventListener('click', () => {
  const id = ui.chordEdit;
  const name = editedType()?.name || 'Chord';
  closePop();
  undoToast(`Deleted ${name}`);
  store.update(s => {
    // Its steps stay in the progression with their notes.
    s.chords.types = s.chords.types.filter(t => t.id !== id);
    if (s.chords.active === id) s.chords.active = 'any';
  });
});
$('chordFillBtn').addEventListener('click', () => {
  const scene = view.getScene();
  const b = getBundle();
  const type = editedType();
  if (!type || !scene?.scale.keys) return;
  // One step per scale degree, rooted near the middle of the view, in pitch order.
  const roots = new Set(rootsInScale({ ...type, repeat: false }, scene.resolvedChords.get(type.id), scene.nodes, scene.scale.keys, b.tuning, b.gens).map(coordId));
  const { width, height } = scene.view;
  const period = b.tuning.equaveCents;
  const best = new Map();
  for (const n of scene.nodes) {
    if (!roots.has(n.id)) continue;
    const d = Math.hypot(n.x - width / 2, n.y - height / 2);
    if (!best.has(n.key) || d < best.get(n.key).d) best.set(n.key, { n, d });
  }
  const steps = store.get().progression.steps;
  const have = new Set(steps.filter(p => p.typeId === type.id).map(p => b.tuning.key(b.tuning.pitchAt(p.coords[0], b.gens))));
  const offsets = scene.resolvedChords.get(type.id).offsets;
  const fresh = [...best.values()].filter(({ n }) => !have.has(n.key))
    .sort((x, y) => mod(b.tuning.cents(x.n.pitch), period) - mod(b.tuning.cents(y.n.pitch), period))
    .slice(0, Math.max(0, 128 - steps.length))
    .map(({ n }) => ({ name: type.name, color: type.color, typeId: type.id, coords: offsets.map(o => addOffset(n.c, o)), bass: 0, ticks: 4 }));
  store.update(st => { st.progression.steps.push(...fresh); });
  toast(fresh.length ? `Added ${type.name} × ${fresh.length}` : best.size ? `${type.name} is already on every degree` : `${type.name} does not fit this scale`);
});
// Live check of the pitches being typed: what they resolve to here, or why not.
$('pickChordNotes').onclick = () => builder.open();
function previewNewChord() {
  if (ui.chordEdit !== 'new') return;
  const scene = view.getScene();
  const text = $('chordPitches').value.trim();
  const info = $('chordInfo');
  let ok = false;
  if (!text || !scene) {
    info.textContent = '';
    info.classList.remove('is-error');
  } else {
    const b = getBundle();
    const res = resolveChordTypes([{ id: 'tmp', name: '', shape: '', pitches: text }], b.tuning, b.gens, scene.projector.toLayout, scene.dims).get('tmp');
    ok = !res.error;
    info.textContent = res.error || res.pitchLabels.join(' · ');
    info.classList.toggle('is-error', !!res.error);
  }
  $('chordAddBtn').disabled = !ok;
}
$('chordPitches').addEventListener('input', previewNewChord);
$('chordQuick').addEventListener('click', e => {
  const b = e.target.closest('[data-pitches]');
  if (!b) return;
  $('chordPitches').value = b.dataset.pitches;
  $('chordName').value = b.dataset.name;
  previewNewChord();
  $('chordPitches').focus();
});
function addChord() {
  const pitches = $('chordPitches').value.trim();
  if (!pitches || $('chordAddBtn').disabled) { $('chordPitches').focus(); return; }
  const s = store.get();
  let n = 1;
  while (s.chords.types.some(t => t.id === `c${n}`)) n++;
  const id = `c${n}`;
  store.update(st => {
    st.chords.types.push({ id, name: $('chordName').value.trim() || pitches, shape: '', pitches, color: $('chordColor').value, repeat: false });
    st.chords.active = id;
  });
  ui.tool = 'chord';
  $('chordName').value = '';
  $('chordPitches').value = '';
  delete $('chordColor').dataset.touched;
  closePop();
}
$('chordAddBtn').addEventListener('click', addChord);
$('chordPitches').addEventListener('keydown', e => { if (e.key === 'Enter' && ui.chordEdit === 'new') addChord(); });

// ── scale ──
// When the top section must scroll, start with the source choices visible
// and preserve the chosen row after its settings expand. The body can then
// be scrolled independently to reach the settings.
function revealScaleChoices(choice) {
  if (!scaleFly.isOpen()) return;
  const body = $('scaleBody');
  body.scrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
  if (!choice || !body.contains(choice)) return;
  const bottom = body.getBoundingClientRect();
  const row = choice.getBoundingClientRect();
  if (row.top < bottom.top) body.scrollTop -= bottom.top - row.top;
  else if (row.bottom > bottom.bottom) body.scrollTop += row.bottom - bottom.bottom;
}
$('scaleToggle').addEventListener('click', () => revealScaleChoices(document.activeElement));
$('scaleMenu').addEventListener('click', e => {
  const source = e.target.closest('[data-source]');
  if (source) revealScaleChoices(source);
});
$('scaleMenu').querySelector('[data-tool="scale"]').addEventListener('click', () => selectTool('scale'));
$('scaleMenu').querySelector('[data-scale-off]').addEventListener('click', () => {
  scaleFly.hide({ focus: true });
  stopPickingScale();
  if (store.get().scale.source !== 'none') store.update(s => { s.scale.source = 'none'; });
});
bindSeg('source', src => {
  if (src === 'mos' && store.get().tuning.domain === 'ji') return;
  stopPickingScale();
  if (store.get().scale.source !== src) store.update(s => { s.scale.source = src; });
});
bindSeg('display', d => store.update(s => { s.scale.display = d; }));
onInput('scaleDegreesInput', (s, el) => { s.scale.degrees = el.value; });
onInput('mosGeneratorInput', (s, el) => { s.scale.mosGenerator = el.value; });
for (const id of ['scaleDegreesInput', 'mosGeneratorInput', 'oddLimitInput']) {
  $(id).addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      scaleFly.hide({ focus: true });
    }
  });
}
onChange('mosSizeSelect', (s, el) => { s.scale.mosSize = Number(el.value); s.scale.mosRotation = 0; });
onChange('mosRotationSelect', (s, el) => { s.scale.mosRotation = Number(el.value); });
$('oddLimitInput').addEventListener('input', e => {
  const n = Number(e.target.value);
  if (Number.isInteger(n) && n >= 1) store.update(s => { s.scale.oddLimit = n; });
});
// ── commas: separate advanced view overlay ──
$('commaOptions').addEventListener('toggle', () => {
  if ($('commaOptions').open) { renderCommaResult(); positionPop(); }
});
onChange('commaEnabled', (s, el) => { s.commas.enabled = el.checked; });
onInput('commaMin', (s, el) => { s.commas.min = Number(el.value); });
onInput('commaMax', (s, el) => { s.commas.max = Number(el.value); });
onChange('commaInverse', (s, el) => { s.commas.inverse = el.checked; });
onChange('commaHide', (s, el) => { s.commas.hideOthers = el.checked; });
$('commaList').addEventListener('click', e => {
  const btn = e.target.closest('[data-coords]');
  if (!btn) return;
  const c = btn.dataset.coords.split(',').map(Number);
  ui.selected = coordId(c);
  playCoords([[0, 0, 0], c]);
  updateReadout();
});

function renderScaleResult() {
  const { scale } = store.get();
  const error = getDockScaleResult(scale).error || '';
  const feedback = $('scaleError');
  if (feedback.textContent !== error) feedback.textContent = error;
  feedback.hidden = !error;
  // Keep error feedback by the relevant field; valid scales need no summary.
  $('scaleDegreesInput').setAttribute('aria-invalid', String(scale.source === 'degrees' && !!error));
  $('mosGeneratorInput').setAttribute('aria-invalid', String(scale.source === 'mos' && !!error));
  if (scaleFly.isOpen()) scaleFly.place();
}

function renderCommaResult() {
  const scene = view.getScene();
  if (!scene || !$('commaOptions').open) return;
  const s = store.get();
  const list = $('commaList');
  if (!s.commas.enabled) { list.innerHTML = ''; return; }
  const items = listCommas(scene.nodes, scene.tuning, scene.axes);
  list.innerHTML = items.length
    ? items.map(x => `<li><button type="button" data-coords="${x.coords.join(',')}">${x.ratio.toFractionString()}<span>${x.sizeLabel}</span></button></li>`).join('')
    : '<li class="empty">None in view</li>';
}

// ── export and share ──
// Keep print settings in saved setups, but always open on the current view.
function setOutput(mode) {
  ui.output = mode;
  syncSeg('output', mode);
  $('customOutput').hidden = mode !== 'custom';
  view.requestRender();
  if (mode === 'view') view.currentFrame();
  else drawExportPreview($('exportPreview'), store.get(), getBundle(), view.size());
}
bindSeg('output', setOutput);
$('paperSelect').innerHTML = Object.entries(PAPER_SIZES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
onChange('paperSelect', (s, el) => { s.export.paper = el.value; });
onChange('orientationSelect', (s, el) => { s.export.orientation = el.value; });
onChange('dpiSelect', (s, el) => { s.export.dpi = Number(el.value); });
onChange('exportLight', (s, el) => { s.export.light = el.checked; });
onChange('exportTransparent', (s, el) => { s.export.transparent = el.checked; });
onChange('exportCaption', (s, el) => { s.export.caption = el.checked; });

async function doExport(kind, btn) {
  const s = store.get();
  const b = getBundle();
  const screen = view.size();
  btn.disabled = true;
  try {
    const current = ui.output === 'view' ? view.currentFrame() : null;
    if (!current) await document.fonts?.ready;
    if (kind === 'png') {
      const { blob, out } = await renderPngBlob(s, b, screen, current);
      await download(blob, `${fileStem(b)}.png`);
      toast(`PNG · ${out.w} × ${out.h}`);
    } else if (kind === 'svg') {
      await download(new Blob([await renderSvgText(s, b, screen, current)], { type: 'image/svg+xml' }), `${fileStem(b)}.svg`);
      toast('SVG saved');
    } else {
      await download(await renderPdfBlob(s, b, screen, current), `${fileStem(b)}.pdf`);
      toast(`PDF · ${current ? 'Current view' : PAPER_SIZES[s.export.paper].label}`);
    }
  } catch (err) {
    toast(err.message || 'Export failed');
  } finally {
    btn.disabled = false;
  }
}
for (const kind of ['png', 'svg', 'pdf']) $(`${kind}Btn`).addEventListener('click', e => doExport(kind, e.currentTarget));

$('copyLinkBtn').addEventListener('click', async () => {
  const hash = await encodeStateToHash(store.get());
  const url = new URL(location.href);
  url.hash = hash;
  // Link to this snapshot, without stale launch parameters overriding it.
  url.search = '';
  try { history.replaceState(null, '', url.toString()); } catch { /* sandboxed */ }
  try {
    await navigator.clipboard.writeText(url.toString());
    $('linkOut').hidden = true;
    toast('Link copied');
  } catch {
    // Clipboard refused: show the link selected, ready to copy by hand.
    const out = $('linkOut');
    out.value = url.toString();
    out.hidden = false;
    out.focus();
    out.select();
  }
});
$('saveJsonBtn').addEventListener('click', async () => {
  const b = getBundle();
  const g = getGeometry(store.get().view.geometry);
  try {
    await download(new Blob([JSON.stringify(createPresetDocument(store.get(), captionFor(b, g.axisNames, g.dims)), null, 2)], { type: 'application/json' }), `${fileStem(b)}.json`);
  } catch (err) {
    toast(err.message);
  }
});
$('openJsonBtn').addEventListener('click', () => $('openJsonInput').click());
$('openJsonInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    store.replace(parsePresetDocument(await file.text()));
    closePop();
    undoToast(`Opened ${file.name}`);
  } catch (err) {
    toast(err.message);
  }
});
$('resetAllBtn').addEventListener('click', () => {
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandboxed */ }
  ui.selected = null;
  ui.tool = 'chord';
  closePop();
  store.replace(defaultState());
  undoToast('Reset');
});

// ── syncing controls from state ──
function syncViewControls() {
  const v = store.get().view;
  const three = is3d();
  const yawDeg = ((Math.round(v.yaw) + 540) % 360) - 180;
  $('spacingVal').textContent = Math.round(v.spacing);
  $('nodeSizeVal').textContent = v.nodeSize.toFixed(2);
  $('rotationVal').textContent = `${Math.round(v.rotation)}°`;
  $('radiusVal').textContent = `${2 * v.radius + 1}×${2 * v.radius + 1}`;
  $('planesVal').textContent = String(2 * v.planes + 1);
  setVal('planesInput', v.planes);
  $('yawVal').textContent = `${yawDeg}°`;
  $('pitchVal').textContent = `${Math.round(v.pitch)}°`;
  setVal('spacingInput', Math.round(v.spacing));
  const distance = v.distance ?? view.camera()?.distance;
  if (distance) {
    setVal('distanceInput', Math.round(distanceToSlider(distance) * 2) / 2);
    $('distanceVal').textContent = v.distance === null ? 'Fit' : distance < 10 ? distance.toFixed(1) : Math.round(distance);
  }
  setVal('fovInput', Math.round(v.fov));
  $('fovVal').textContent = `${Math.round(v.fov)}°`;
  if (!three) fadeFly.hide();
  setVal('depthFadeInput', v.depthFade);
  $('depthFadeVal').value = v.depthFade.toFixed(2);
  setVal('nearFadeInput', v.nearFade);
  $('nearFadeVal').textContent = v.nearFade ? v.nearFade.toFixed(1) : 'Off';
  setVal('nodeSizeInput', v.nodeSize);
  setVal('rotationInput', v.rotation);
  setVal('radiusInput', v.radius);
  setVal('yawInput', ((Math.round(v.yaw) + 540) % 360) - 180);
  setVal('pitchInput', Math.round(v.pitch));
  $('planeTools').hidden = !three;
  syncSeg('depth', v.layers);
  showChoice($('depthToggle'), $('depthMenu').querySelector(`[data-depth="${v.layers}"]`), 'Planes');
  $('panMode').setAttribute('aria-pressed', String(panMode));
  $('panMode').title = panMode ? 'Dragging pans the lattice · press to turn it instead' : 'Dragging turns the lattice · press to pan instead';
  setVal('gapInput', v.planeGap);
  $('gapVal').textContent = v.planeGap.toFixed(1) + '×';
  const k = v.focus[2];
  $('planeVal').textContent = `${getGeometry(v.geometry).axisNames[2]}${k > 0 ? '+' : ''}${k}`;
  $('topViewBtn').setAttribute('aria-pressed', String(v.pitch >= 85));
}

function nearestSimpleFiveLimit(cents) {
  const octave = Math.floor(cents / 1200);
  const withinOctave = cents - 1200 * octave;
  const closest = simpleFiveLimit.reduce((best, item) =>
    Math.abs(item.cents - withinOctave) < Math.abs(best.cents - withinOctave) ? item : best);
  // Extreme step counts can still show a reference pitch class without building a huge ratio.
  return Math.abs(octave) <= 64 ? closest.ratio.mul(powRatio(OCTAVE, octave)) : closest.ratio;
}

function axisReading(tuning, value, sourceRatio, basisRatio) {
  const temperament = tuning.domain === 'temperament';
  const pitch = temperament ? tuning.pitchAt([1], [value]) : value;
  const cents = tuning.cents(pitch);
  const primary = tuning.domain === 'edo' ? tuning.label(value, 'edo')
    : tuning.axisCaption({ value });
  let reference = sourceRatio && isFiveLimit(sourceRatio) ? sourceRatio : null;
  if (!sourceRatio && basisRatio && tuning.domain !== 'ji') {
    try {
      const basisValue = tuning.resolveAxis(basisRatio.toFractionString()).value;
      const basisPitch = temperament ? tuning.pitchAt([1], [basisValue]) : basisValue;
      if (tuning.key(pitch) === tuning.key(basisPitch)) reference = basisRatio;
    } catch { /* A temperament may not map one of the basis primes. */ }
  }
  reference ??= nearestSimpleFiveLimit(cents);
  const ratio = reference.toFractionString();
  const exact = Math.abs(cents - centsOf(reference)) < 1e-6;
  const secondary = exact && primary === ratio ? '5-limit' : (exact ? ratio : `≈ ${ratio}`);
  return { primary, secondary, cents, ratio, title: `${primary} · ${formatCents(cents)} · 5-limit reference ${ratio}` };
}

// The reference is a display preference. Keep the typed axis and its mapping intact.
const referenceNames = ['axis0', 'axis1', 'axis2', 'derived'];
for (const [i, name] of referenceNames.entries()) {
  const select = $(name + 'Ref');
  select.onchange = () => {
    const choice = select.value;
    store.update(s => { s.view.jiRefs[i] = choice ? select.dataset.cents + ':' + choice : ''; });
  };
}

function syncReference(i, reading, state) {
  const name = referenceNames[i];
  const select = $(name + 'Ref');
  const label = $(name + 'Val');
  label.textContent = reading?.secondary ?? (i === 3 ? '' : 'Invalid interval');
  select.hidden = !reading || state.tuning.domain === 'ji';
  if (select.hidden) return;
  const { cents, ratio, primary } = reading;
  const key = String(cents);
  if (select.dataset.cents !== key || select.dataset.auto !== ratio) {
    select.dataset.cents = key;
    select.dataset.auto = ratio;
    select.replaceChildren(new Option('Auto · ' + ratio, ''));
    for (const item of jiReferences(cents)) {
      select.add(new Option(item.ratio + ' · ' + formatSignedCents(item.error), item.ratio));
    }
  }
  select.hidden = select.options.length < 2;
  const saved = state.view.jiRefs[i];
  select.value = saved.startsWith(key + ':') ? saved.slice(key.length + 1) : '';
  if (select.selectedIndex < 0) select.value = '';
  if (select.value) {
    const exact = Math.abs(cents - centsOf(parseRatio(select.value))) < 1e-6;
    label.textContent = (exact ? '' : '≈ ') + select.value;
  }
  const wrap = $(i === 3 ? 'derivedChip' : name + 'Wrap');
  wrap.title = (i === 3 ? '→ minus ↗ · ' : '') + primary + ' · ' + formatCents(cents)
    + ' · JI reference ' + (select.value || ratio) + ' · Errors show tempered minus just';
}

function syncAll(meta = {}) {
  const s = store.get();
  const b = getBundle();
  const geo = getGeometry(s.view.geometry);
  const three = geo.dims === 3;
  const d = s.tuning.domain;

  // Bar
  $('tuningName').textContent = d === 'ji' ? 'Just intonation' : d === 'edo' ? 'EDO' : b.tuning.name;
  $('tuningName').classList.toggle('ji-name', d === 'ji');
  $('edoInput').hidden = d !== 'edo';
  setVal('edoInput', s.tuning.edo);
  $('edoInput').setAttribute('aria-invalid', 'false');
  $('axes').dataset.steppable = String(d !== 'ji');
  $('temperamentRow').hidden = d !== 'temperament';
  setVal('temperamentSelect', s.tuning.temperament);
  for (const k of [0, 1, 2]) {
    const a = b.axes[k];
    const reading = a.error ? null : axisReading(b.tuning, a.value, a.ratio, k === 2 ? null : TONNETZ_BASIS[k]);
    const field = $(`axis${k}`);
    field.dataset.resolved = reading?.primary ?? s.tuning.axes[k];
    // Keep the canonical ratio/step source on mere focus. Show the resolved step
    // (without the EDO suffix) or generator count so it is ready to replace.
    field.dataset.edit = a.error ? s.tuning.axes[k] : d === 'edo' ? String(a.value)
      : d === 'temperament' ? generatorEdit(a.value) : field.dataset.resolved;
    field.title = d === 'edo' ? 'Enter steps, a ratio, or cents' : d === 'ji'
      ? 'Enter an exact ratio' : 'Enter a ratio or generator count';
    setVal(field.id, field.dataset.resolved);
    field.setAttribute('aria-invalid', String(!!a.error));
    $(`axis${k}Wrap`).classList.toggle('is-error', !!a.error);
    $(`axis${k}Wrap`).title = a.error || reading.title;
    syncReference(k, reading, s);
  }
  $('axis2Wrap').hidden = !three;
  document.querySelectorAll('[data-axis-name]').forEach(el => {
    const arrow = geo.axisNames[Number(el.dataset.axisName)];
    el.textContent = arrow === '↗' ? '→' : arrow;
    el.classList.toggle('rise', arrow === '↗');
  });
  $('derivedChip').hidden = geo.id !== 'triangular';
  if (geo.id === 'triangular') {
    const [first, second] = b.axes;
    const sourceRatio = first.ratio && second.ratio ? first.ratio.div(second.ratio) : null;
    const reading = first.error || second.error ? null
      : axisReading(b.tuning, b.tuning.subAxis(first.value, second.value), sourceRatio, TONNETZ_BASIS[2]);
    $('derivedMain').textContent = reading?.primary ?? '—';
    $('derivedChip').title = reading
      ? `→ minus ↗ · ${reading.title}`
      : 'Fix the other axes to calculate this interval';
    syncReference(3, reading, s);
  }
  syncSeg('geometry', s.view.geometry);
  showChoice($('layoutToggle'), $('layoutMenu').querySelector(`[data-geometry="${s.view.geometry}"]`), 'Lattice');
  $('commaDot').hidden = !s.commas.enabled;

  // Tuning popover
  markCurrentPreset();
  filterPresets();
  syncSeg('domain', d);
  $('tuningRows').hidden = d !== 'temperament';
  $('tuningPop').classList.toggle('bare', d !== 'temperament');
  $('generatorRow').hidden = d !== 'temperament';
  $('temperamentInfo').hidden = d !== 'temperament';
  $('equaveRow').hidden = d === 'temperament';
  setVal('equaveInput', s.tuning.equave);
  if (d === 'temperament') {
    const t = getTemperament(s.tuning.temperament);
    setVal('generatorInput', s.tuning.generator ?? '');
    $('generatorInput').placeholder = t.generator.toFixed(4);
    $('temperamentInfo').textContent = `${b.tuning.info} · ${b.tuning.periodCents.toFixed(2)}¢ period · ${b.tuning.generatorCents.toFixed(4)}¢ ${s.tuning.generator === null ? `(${t.tuning})` : '(custom)'}`;
  }

  // View popover
  syncSeg('nodestyle', s.view.nodeStyle);
  const fmts = LABEL_FORMATS[d];
  const ls = $('labelSelect');
  const want = fmts.map(f => f.id).join(',');
  if (ls.dataset.formats !== want) {
    ls.innerHTML = fmts.map(f => `<option value="${f.id}">${f.label}</option>`).join('');
    ls.dataset.formats = want;
  }
  ls.value = s.view.labels[d];
  $('rotationRow').hidden = three;
  document.querySelectorAll('[data-3d]').forEach(el => { el.hidden = !three; });
  document.querySelectorAll('[data-2d]').forEach(el => { el.hidden = three; });
  syncViewControls();
  setVal('edgesInput', s.view.showEdges);
  setVal('echoesInput', s.view.echoes);

  setVal('unisonInput', s.view.markUnison);
  setVal('soundInput', s.audio.enabled);
  setVal('baseHzInput', s.audio.baseHz);
  setVal('timbreSelect', s.audio.timbre);

  // Scale dock menu
  syncSeg('source', s.scale.source);
  document.querySelector('[data-source="mos"]').disabled = d === 'ji';
  document.querySelectorAll('[data-src]').forEach(el => { el.hidden = el.dataset.src !== s.scale.source; });
  $('displaySeg').querySelectorAll('button').forEach(btn => { btn.disabled = s.scale.source === 'none'; });
  $('scaleRows').hidden = s.scale.source === 'none';
  setVal('scaleDegreesInput', s.scale.degrees);
  $('scaleDegreesInput').placeholder = d === 'ji' ? '1/1 9/8 5/4 4/3 3/2 5/3 15/8' : d === 'edo' ? '0 2 4 5 7 9 11' : '1/1 9/8 5/4 4/3 3/2 5/3 15/8';
  setVal('mosGeneratorInput', s.scale.mosGenerator);
  $('mosGeneratorInput').placeholder = s.tuning.axes[0] || '3/2';
  $('mosGeneratorRow').hidden = s.scale.source !== 'mos' || d === 'temperament';
  setVal('oddLimitInput', s.scale.oddLimit);
  syncSeg('display', s.scale.display);
  if (s.scale.source === 'mos' && d !== 'ji') {
    const { options } = mosOptions(b.tuning, s.scale.mosGenerator || s.tuning.axes[0] || '3/2');
    $('mosSizeSelect').innerHTML = options.map(o => `<option value="${o.size}">${o.size} · ${o.label}</option>`).join('');
    const pick = options.find(o => o.size === s.scale.mosSize)
      || (d === 'temperament' ? options.find(o => o.size >= 5 && o.size <= 9) : options.find(o => o.size === 7)) || options[0];
    if (pick) $('mosSizeSelect').value = String(pick.size);
    const modes = pick ? (pick.perPeriod ?? pick.size) : 1;
    $('mosRotationSelect').innerHTML = Array.from({ length: modes }, (_, k) => `<option value="${k}">${k + 1}</option>`).join('');
    $('mosRotationSelect').value = String(s.scale.mosRotation % modes);
  }
  // Advanced View comma overlay
  $('commaEnabledLabel').textContent = d === 'ji' ? 'Find commas' : 'Vanishing commas';
  $('commaRange').hidden = d !== 'ji';
  $('commaInverseRow').hidden = d !== 'ji';
  setVal('commaEnabled', s.commas.enabled);
  setVal('commaMin', s.commas.min);
  setVal('commaMax', s.commas.max);
  setVal('commaInverse', s.commas.inverse);
  setVal('commaHide', s.commas.hideOthers);

  // Export popover
  setVal('paperSelect', s.export.paper);
  setVal('orientationSelect', s.export.orientation);
  $('orientationSelect').disabled = s.export.paper === 'Screen' || s.export.paper === 'Square';
  setVal('dpiSelect', String(s.export.dpi));
  setVal('exportLight', s.export.light);
  setVal('exportTransparent', s.export.transparent);
  setVal('exportCaption', s.export.caption);

  if (scaleFly.isOpen()) renderScaleResult();
  if (ui.pop === 'viewPop') renderCommaResult();
  if (ui.pop === 'chordPop') renderChordPop();
  if (ui.pop === 'exportPop' && ui.output === 'custom') drawExportPreview($('exportPreview'), s, b, view.size());
  renderDock();
  progression.render(meta);
  if (stepMoreFly.isOpen()) {
    if (progression.current()) stepMoreFly.place();
    else stepMoreFly.hide();
  }
  updateReadout();
}

// ── theme ──
const themeBtn = $('themeToggle');
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const effectiveTheme = () => {
  const t = document.documentElement.getAttribute('data-theme');
  return t === 'light' || t === 'dark' ? t : (darkQuery.matches ? 'dark' : 'light');
};
function syncThemeButton() {
  const dark = effectiveTheme() === 'dark';
  themeBtn.classList.toggle('is-dark', dark);
  themeBtn.setAttribute('aria-pressed', String(dark));
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme';
  themeBtn.setAttribute('aria-label', label);
  themeBtn.title = label;
  view.refreshPalette();
}
themeBtn.addEventListener('click', () => {
  const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('theme', next); } catch { /* storage blocked */ }
});
new MutationObserver(syncThemeButton).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
darkQuery.addEventListener('change', syncThemeButton);

// ── embedding in lessons ──
if (embed) {
  document.documentElement.classList.add('is-embed');
  if (window.parent !== window) {
    window.addEventListener('message', e => {
      if (e.origin !== location.origin) return;
      if (e.data?.type === 'lesson-theme' && (e.data.theme === 'light' || e.data.theme === 'dark')) {
        document.documentElement.setAttribute('data-theme', e.data.theme);
      }
    });
    window.parent.postMessage({ type: 'lesson-lab-ready' }, location.origin);
  }
}

// ── start ──
syncThemeButton();
syncAll();
document.fonts?.ready.then(() => view.refreshPalette());
window.addEventListener('hashchange', async () => {
  const decoded = await decodeStateFromHash(location.hash);
  if (decoded) store.replace(decoded.state);
  else if (/^#[sj]=/.test(location.hash)) toast('That link could not be opened');
});
