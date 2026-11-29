// Generalized Tonnetz — bootstrap and panel wiring.

import { createStore } from './ui/store.js';
import { createLatticeView } from './ui/latticeView.js';
import {
  exportFrame, renderPngBlob, renderSvgText, renderPdfBlob, download, fileStem, captionFor,
} from './ui/exporter.js';
import { createTuning, LABEL_FORMATS } from './tuning/tuning.js';
import { defaultState, sanitizeState, PAPER_SIZES } from './state/schema.js';
import {
  encodeStateToHash, decodeStateFromHash, loadStoredState, clearStoredState,
  createPresetDocument, parsePresetDocument,
} from './state/share.js';
import { CHORD_PALETTE, togglePlacement, rootsInScale, BUILTIN_SHAPES } from './overlays/chords.js';
import { SCALE_SOURCES, mosOptions, listCommas } from './overlays/scale.js';
import { TEMPERAMENTS, getTemperament, periodCents } from './tuning/temperaments.js';
import { getGeometry, coordId } from './lattice/geometry.js';
import { playFrequencies } from './audio/audio.js';
import { mod } from './math/mos.js';

const $ = id => document.getElementById(id);

const PRESETS = [
  { group: 'EDO', label: '12-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 12, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '15-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 15, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '19-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 19, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '22-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 22, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '31-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 31, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '31-EDO · 3/2 × 7/4', tuning: { domain: 'edo', edo: 31, equave: '2/1', axes: ['3/2', '7/4', '5/4'] } },
  { group: 'EDO', label: '41-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 41, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '53-EDO · 3/2 × 5/4', tuning: { domain: 'edo', edo: 53, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'EDO', label: '72-EDO · 3/2 × 7/4', tuning: { domain: 'edo', edo: 72, equave: '2/1', axes: ['3/2', '7/4', '5/4'] } },
  { group: '3D', label: '12-EDO · 3/2 × 5/4 × 7/4, tetrahedral', tuning: { domain: 'edo', edo: 12, equave: '2/1', axes: ['3/2', '5/4', '7/4'] }, geometry: 'tetrahedral' },
  { group: '3D', label: '31-EDO · 3/2 × 5/4 × 7/4, tetrahedral', tuning: { domain: 'edo', edo: 31, equave: '2/1', axes: ['3/2', '5/4', '7/4'] }, geometry: 'tetrahedral' },
  { group: '3D', label: '7-limit JI · 3/2 × 5/4 × 7/4, tetrahedral', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '5/4', '7/4'] }, geometry: 'tetrahedral' },
  { group: '3D', label: '7-limit JI · 3/2 × 5/4 × 7/4, prism', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '5/4', '7/4'] }, geometry: 'prismatic' },
  { group: '3D', label: '11-limit JI · 3/2 × 7/4 × 11/8, tetrahedral', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '7/4', '11/8'] }, geometry: 'tetrahedral' },
  { group: 'Temperament', label: 'Meantone · 3/2 × 5/4', tuning: { domain: 'temperament', temperament: 'meantone', generator: null, axes: ['3/2', '5/4', '7/4'] } },
  { group: 'Temperament', label: 'Septimal meantone · 3/2 × 5/4 × 7/4, tetrahedral', tuning: { domain: 'temperament', temperament: 'septimal', generator: null, axes: ['3/2', '5/4', '7/4'] }, geometry: 'tetrahedral' },
  { group: 'Temperament', label: 'Superpyth · 3/2 × 7/4', tuning: { domain: 'temperament', temperament: 'superpyth', generator: null, axes: ['3/2', '7/4', '5/4'] } },
  { group: 'Temperament', label: 'Mavila · 3/2 × 5/4', tuning: { domain: 'temperament', temperament: 'mavila', generator: null, axes: ['3/2', '5/4', '7/4'] } },
  { group: 'Temperament', label: 'Porcupine · 3/2 × 5/4', tuning: { domain: 'temperament', temperament: 'porcupine', generator: null, axes: ['3/2', '5/4', '7/4'] } },
  { group: 'Temperament', label: 'Magic · 3/2 × 5/4', tuning: { domain: 'temperament', temperament: 'magic', generator: null, axes: ['3/2', '5/4', '7/4'] } },
  { group: 'Temperament', label: 'Pajara · 3/2 × 7/4', tuning: { domain: 'temperament', temperament: 'pajara7', generator: null, axes: ['3/2', '7/4', '5/4'] } },
  { group: 'Temperament', label: 'Orwell · 3/2 × 7/4', tuning: { domain: 'temperament', temperament: 'orwell', generator: null, axes: ['3/2', '7/4', '5/4'] } },
  { group: 'Temperament', label: 'Miracle · 3/2 × 5/4 × 7/4, tetrahedral', tuning: { domain: 'temperament', temperament: 'miracle7', generator: null, axes: ['3/2', '5/4', '7/4'] }, geometry: 'tetrahedral' },
  { group: 'Just intonation', label: '5-limit · 3/2 × 5/4', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '5/4', '7/4'] } },
  { group: 'Just intonation', label: '2.3.7 · 3/2 × 7/4', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '7/4', '5/4'] } },
  { group: 'Just intonation', label: '2.5.7 · 5/4 × 7/4', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['5/4', '7/4', '3/2'] } },
  { group: 'Just intonation', label: '2.3.11 · 3/2 × 11/8', tuning: { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '11/8', '7/4'] } },
  { group: 'Just intonation', label: '3.5.7 · 5/3 × 7/3 in the tritave', tuning: { domain: 'ji', edo: 13, equave: '3/1', axes: ['5/3', '7/3', '9/1'] } },
];

// ── state ──
const params = new URLSearchParams(location.search);
const embed = params.get('embed') === '1';
const ui = {
  tab: 'tuning',
  panelOpen: !window.matchMedia('(max-width: 820px)').matches && !embed,
  mode: 'place',
  selected: null,
  hover: null,
  sounding: new Set(),
  soundTimer: 0,
};

const store = createStore(await initialState(), { persist: !embed });

async function initialState() {
  let state = null;
  let note = '';
  if (location.hash.length > 1) {
    const decoded = await decodeStateFromHash(location.hash);
    if (decoded) {
      state = decoded.state;
      note = decoded.legacy ? 'Opened a link from the earlier Generalized Tonnetz.' : 'Opened a shared lattice.';
    }
  }
  if (!state && !embed) state = loadStoredState();
  if (!state) state = defaultState();
  state = applyUrlParams(state);
  if (note) queueMicrotask(() => toast(note));
  return state;
}

function applyUrlParams(state) {
  const s = structuredClone(state);
  if (params.has('domain')) s.tuning.domain = params.get('domain');
  if (params.has('edo')) s.tuning.edo = Number(params.get('edo'));
  if (params.has('equave')) s.tuning.equave = params.get('equave');
  if (params.has('axes')) params.get('axes').split(',').slice(0, 3).forEach((a, k) => { s.tuning.axes[k] = a; });
  if (params.has('radius')) s.view.radius = Number(params.get('radius'));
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

// ── lattice view ──
const view = createLatticeView({
  canvas: $('lattice'),
  getState: store.get,
  getBundle,
  onViewChange: patch => store.update(s => { Object.assign(s.view, patch); }, { source: 'view' }),
  onHover: node => { ui.hover = node; updateInspector(); },
  onClick: handleCanvasClick,
  getOverlayOptions: (scene, screen) => {
    queueCommaList(scene);
    const opts = { selected: ui.selected, sounding: ui.sounding };
    if (ui.tab === 'share' && ui.panelOpen) opts.frame = exportFrame(store.get().export, screen);
    return opts;
  },
});

store.subscribe((state, meta) => {
  view.requestRender();
  if (meta.source !== 'view') syncControls();
  else syncViewControls();
  updateStatus();
  if (meta.source !== 'view') updateInspector();
});

// ── click on the lattice ──
function handleCanvasClick(px, py) {
  const state = store.get();
  const b = getBundle();
  const scene = view.getScene();
  if (!scene) return;
  if (ui.mode === 'place') {
    const types = state.chords.types.filter(t => !scene.resolvedChords.get(t.id)?.error);
    const ids = state.chords.active === 'any' ? types.map(t => t.id) : [state.chords.active];
    let hit = view.chordAt(px, py, ids);
    if (!hit && state.chords.active !== 'any') {
      const n = view.nodeAt(px, py, 2.2);
      if (n) hit = { typeId: state.chords.active, root: n.c };
    }
    if (hit) {
      const type = state.chords.types.find(t => t.id === hit.typeId);
      const { placements, added } = togglePlacement(state.chords.placements, type, hit.root, b.tuning, b.gens);
      store.update(s => { s.chords.placements = placements; });
      if (added) {
        const res = scene.resolvedChords.get(type.id);
        playCoords(res.offsets.map(o => [hit.root[0] + o[0], hit.root[1] + o[1], hit.root[2] + (o[2] || 0)]));
      }
      toast(`${type.name}${added ? '' : ' removed'}`);
      return;
    }
  }
  const node = view.nodeAt(px, py, 2.2);
  if (node) {
    ui.selected = node.id;
    playCoords([node.c]);
    updateInspector();
    view.requestRender();
  }
}

function playCoords(coords) {
  const state = store.get();
  const b = getBundle();
  ui.sounding = new Set(coords.map(coordId));
  clearTimeout(ui.soundTimer);
  ui.soundTimer = setTimeout(() => { ui.sounding = new Set(); view.requestRender(); }, 900);
  view.requestRender();
  if (!state.audio.enabled) return;
  const { tuning, gens } = b;
  const root = tuning.pitchAt(coords[0], gens);
  const rootCents = tuning.cents(root);
  const freqs = coords.map(c => {
    const p = tuning.pitchAt(c, gens);
    // close voicing above the first note
    let rel = tuning.cents(p) - rootCents;
    rel = ((rel % tuning.equaveCents) + tuning.equaveCents) % tuning.equaveCents;
    return state.audio.baseHz * 2 ** ((rootCents + rel) / 1200);
  });
  playFrequencies(freqs, { timbre: state.audio.timbre });
}

// ── status line and inspector ──
function updateStatus() {
  const b = getBundle();
  const geo = getGeometry(store.get().view.geometry);
  let text = captionFor(b, geo.axisNames, geo.dims);
  if (geo.id === 'triangular') {
    text += ` · ↘ ${b.tuning.axisCaption({ value: b.tuning.subAxis(b.gens[0], b.gens[1]), text: '', ratio: null })}`;
  }
  $('statusLine').textContent = text;
}

function updateInspector() {
  const b = getBundle();
  const scene = view.getScene();
  const target = ui.hover || (ui.selected && scene?.nodeIndex.get(ui.selected)) || null;
  const main = $('inspectorMain'), sub = $('inspectorSub');
  if (!target) {
    main.textContent = b.tuning.domain === 'temperament'
      ? `${b.tuning.name} · tempers out ${b.tuning.temperament.commas.join(', ')}`
      : b.tuning.shortName;
    sub.textContent = ui.mode === 'place'
      ? `Click inside a shape to place a chord. ${scene?.dims === 3 ? 'Drag to turn, Shift-drag to move' : 'Drag to move'}, scroll to zoom.`
      : `Click a note to hear it. ${scene?.dims === 3 ? 'Drag to turn, Shift-drag to move' : 'Drag to move'}, scroll to zoom.`;
    return;
  }
  main.textContent = b.tuning.describe(target.pitch);
  const hz = b.tuning.frequency(target.pitch, store.get().audio.baseHz);
  const parts = [scene?.dims === 3 ? `(${target.i}, ${target.j}, ${target.k})` : `(${target.i}, ${target.j})`, `${hz.toFixed(2)} Hz`];
  if (target.inScale) parts.push('in the scale');
  if (target.isComma) parts.push('comma');
  sub.textContent = parts.join(' · ');
}

// ── toast ──
let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 1800);
}

// ── tabs and panel ──
function setTab(tab, open = true) {
  ui.tab = tab;
  ui.panelOpen = open;
  for (const btn of document.querySelectorAll('.tab')) {
    const on = btn.dataset.tab === tab && open;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = btn.dataset.tab === tab ? 0 : -1;
  }
  for (const sec of document.querySelectorAll('.panel-section')) sec.hidden = sec.id !== `panel-${tab}`;
  document.querySelector('.workspace').classList.toggle('panel-closed', !open);
  $('panelToggleBtn').textContent = open ? 'Hide panel' : 'Show panel';
  $('panelToggleBtn').setAttribute('aria-expanded', String(open));
  if (tab === 'scale') queueCommaList(view.getScene(), true);
  view.requestRender();
}

document.querySelector('.tabs').addEventListener('click', e => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  const same = btn.dataset.tab === ui.tab && ui.panelOpen;
  setTab(btn.dataset.tab, !same);
});
document.querySelector('.tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const tabs = [...document.querySelectorAll('.tab')];
  const k = tabs.findIndex(t => t.dataset.tab === ui.tab);
  const next = tabs[(k + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
  e.preventDefault();
  setTab(next.dataset.tab, true);
  next.focus();
});
$('panelToggleBtn').addEventListener('click', () => setTab(ui.tab, !ui.panelOpen));

// ── segmented controls ──
function bindSegmented(attr, apply) {
  for (const btn of document.querySelectorAll(`[data-${attr}]`)) {
    btn.addEventListener('click', () => apply(btn.dataset[attr]));
  }
}
function syncSegmented(attr, value) {
  for (const btn of document.querySelectorAll(`[data-${attr}]`)) {
    btn.setAttribute('aria-checked', String(btn.dataset[attr] === value));
  }
}

// ── Tuning panel ──
bindSegmented('domain', domain => {
  const s = store.get();
  if (s.tuning.domain === domain) return;
  const b = getBundle();
  store.update(st => {
    // Ratios carry across domains. Step or generator counts do not: replace them
    // with the ratio they stand for (nearest 15-odd-limit in an EDO).
    st.tuning.axes = st.tuning.axes.map((text, i) => (/[/:]/.test(text) ? text : (b.tuning.ratioTextOfAxis(b.gens[i]) || ['3/2', '5/4', '7/4'][i])));
    st.tuning.domain = domain; // placed chords keep their coordinates
  });
});

$('edoInput').addEventListener('input', e => {
  const n = Number(e.target.value);
  if (Number.isInteger(n) && n >= 1 && n <= 311) store.update(s => { s.tuning.edo = n; });
});
for (const k of [0, 1, 2]) {
  $(`axis${k}`).addEventListener('input', e => store.update(s => { s.tuning.axes[k] = e.target.value; }));
}
$('temperamentSelect').innerHTML = TEMPERAMENTS.map(t => `<option value="${t.key}">${t.name}</option>`).join('');
$('temperamentSelect').addEventListener('change', e => store.update(s => { s.tuning.temperament = e.target.value; s.tuning.generator = null; }));
$('generatorInput').addEventListener('change', e => {
  const v = e.target.value.trim();
  store.update(s => { s.tuning.generator = v === '' ? null : Number(v); });
});
$('generatorResetBtn').addEventListener('click', () => store.update(s => { s.tuning.generator = null; }));
$('equaveInput').addEventListener('change', e => store.update(s => { s.tuning.equave = e.target.value.trim() || '2/1'; }));

const presetSelect = $('presetSelect');
presetSelect.innerHTML = '<option value="">Choose a preset…</option>' +
  ['EDO', 'Just intonation', 'Temperament', '3D'].map(g => `<optgroup label="${g}">${PRESETS.map((p, k) => (p.group === g ? `<option value="${k}">${p.label}</option>` : '')).join('')}</optgroup>`).join('');
presetSelect.addEventListener('change', () => {
  const p = PRESETS[Number(presetSelect.value)];
  presetSelect.value = '';
  if (!p) return;
  store.update(s => {
    s.tuning = { ...s.tuning, ...structuredClone(p.tuning) };
    if (p.geometry) s.view.geometry = p.geometry;
    else if (getGeometry(s.view.geometry).dims === 3) s.view.geometry = 'triangular';
  });
  toast(p.label);
});

// ── View panel ──
bindSegmented('geometry', g => store.update(s => { s.view.geometry = g; }));
bindSegmented('nodestyle', v => store.update(s => { s.view.nodeStyle = v; }));
$('labelSelect').addEventListener('change', e => store.update(s => { s.view.labels[s.tuning.domain] = e.target.value; }));
$('spacingInput').addEventListener('input', e => store.update(s => {
  if (getGeometry(s.view.geometry).dims === 3) s.view.spacing3d = Number(e.target.value);
  else s.view.spacing = Number(e.target.value);
}, { source: 'view' }));
$('radiusInput').addEventListener('input', e => store.update(s => { s.view.radius = Number(e.target.value); }, { source: 'view' }));
$('yawInput').addEventListener('input', e => store.update(s => { s.view.yaw = Number(e.target.value); }, { source: 'view' }));
$('pitchInput').addEventListener('input', e => store.update(s => { s.view.pitch = Number(e.target.value); }, { source: 'view' }));
$('nodeSizeInput').addEventListener('input', e => store.update(s => { s.view.nodeSize = Number(e.target.value); }, { source: 'view' }));
$('rotationInput').addEventListener('input', e => store.update(s => { s.view.rotation = Number(e.target.value); }, { source: 'view' }));
$('edgesInput').addEventListener('change', e => store.update(s => { s.view.showEdges = e.target.checked; }));
$('unisonInput').addEventListener('change', e => store.update(s => { s.view.markUnison = e.target.checked; }));
$('soundInput').addEventListener('change', e => store.update(s => { s.audio.enabled = e.target.checked; }));
$('baseHzInput').addEventListener('change', e => store.update(s => { s.audio.baseHz = Number(e.target.value); }));
$('timbreSelect').addEventListener('change', e => store.update(s => { s.audio.timbre = e.target.value; }));

// ── Chords panel ──
bindSegmented('mode', m => { ui.mode = m; syncSegmented('mode', m); updateInspector(); });
$('activeChordSelect').addEventListener('change', e => store.update(s => { s.chords.active = e.target.value; }));
$('chordColorInput').value = CHORD_PALETTE[2];

$('chordAddBtn').addEventListener('click', addChordType);
$('chordPitchesInput').addEventListener('keydown', e => { if (e.key === 'Enter') addChordType(); });
function addChordType() {
  const pitches = $('chordPitchesInput').value.trim();
  const readout = $('chordAddReadout');
  if (!pitches) { setReadout(readout, 'Type the chord’s pitches, for example 0 4 7 or 4:5:6.', false); return; }
  const s = store.get();
  let n = 1;
  while (s.chords.types.some(t => t.id === `c${n}`)) n++;
  const id = `c${n}`;
  const name = $('chordNameInput').value.trim() || pitches;
  store.update(st => {
    st.chords.types.push({ id, name, shape: '', pitches, color: $('chordColorInput').value, repeat: false });
    st.chords.active = id;
  });
  const res = view.getScene()?.resolvedChords.get(id);
  $('chordNameInput').value = '';
  $('chordPitchesInput').value = '';
  $('chordColorInput').value = CHORD_PALETTE[(store.get().chords.types.length + 2) % CHORD_PALETTE.length];
  setReadout(readout, res?.error ? res.error : `Added ${name}. Click a note to place it.`, !!res?.error);
}

$('chordList').addEventListener('click', e => {
  const row = e.target.closest('[data-chord]');
  if (!row) return;
  const id = row.dataset.chord;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'remove') {
    store.update(s => {
      s.chords.types = s.chords.types.filter(t => t.id !== id);
      s.chords.placements = s.chords.placements.filter(p => p.typeId !== id);
      if (s.chords.active === id) s.chords.active = 'any';
    });
  } else if (act === 'clear') {
    store.update(s => { s.chords.placements = s.chords.placements.filter(p => p.typeId !== id); });
  } else if (act === 'use') {
    store.update(s => { s.chords.active = id; });
    ui.mode = 'place';
    syncSegmented('mode', 'place');
  }
});
$('chordList').addEventListener('change', e => {
  const row = e.target.closest('[data-chord]');
  if (!row) return;
  const id = row.dataset.chord;
  if (e.target.matches('[data-field="repeat"]')) store.update(s => { s.chords.types.find(t => t.id === id).repeat = e.target.checked; });
});
$('chordList').addEventListener('input', e => {
  const row = e.target.closest('[data-chord]');
  if (row && e.target.matches('[data-field="color"]')) {
    store.update(s => { s.chords.types.find(t => t.id === row.dataset.chord).color = e.target.value; }, { source: 'chord-colour' });
  }
});
$('clearChordsBtn').addEventListener('click', () => store.update(s => { s.chords.placements = []; }));

function renderChordList() {
  const s = store.get();
  const scene = view.getScene();
  const b = getBundle();
  const list = $('chordList');
  if (document.activeElement && list.contains(document.activeElement) && document.activeElement.type === 'color') return;
  const counts = new Map();
  for (const p of s.chords.placements) counts.set(p.typeId, (counts.get(p.typeId) || 0) + 1);
  list.innerHTML = '';
  const visible = s.chords.types.filter(t => !scene?.resolvedChords.get(t.id)?.needs3d);
  for (const t of visible) {
    const res = scene?.resolvedChords.get(t.id);
    const row = document.createElement('div');
    row.className = `chord-row${s.chords.active === t.id ? ' is-active' : ''}`;
    row.dataset.chord = t.id;
    const color = document.createElement('input');
    color.type = 'color'; color.value = t.color; color.dataset.field = 'color';
    color.setAttribute('aria-label', `${t.name} colour`);
    const info = document.createElement('div');
    info.style.minWidth = '0';
    const name = document.createElement('div');
    name.className = 'chord-name'; name.textContent = t.name;
    const pitches = document.createElement('div');
    pitches.className = `chord-pitches${res?.error ? ' is-error' : ''}`;
    pitches.textContent = res?.error ? res.error : (res?.pitchLabels || []).join(' · ') + (t.shape ? `  (${BUILTIN_SHAPES[t.shape].description})` : '');
    info.append(name, pitches);
    const right = document.createElement('div');
    if (!t.shape) {
      const rm = document.createElement('button');
      rm.type = 'button'; rm.className = 'link-btn danger'; rm.dataset.act = 'remove'; rm.textContent = 'Remove';
      right.append(rm);
    }
    const tools = document.createElement('div');
    tools.className = 'chord-tools';
    const rep = document.createElement('label');
    rep.className = 'check';
    rep.innerHTML = `<input type="checkbox" data-field="repeat"${t.repeat ? ' checked' : ''}> Repeat`;
    rep.title = b.tuning.domain === 'ji' ? 'Draw at every position with the same ratio' : 'Draw at every position with the same pitch class';
    const use = document.createElement('button');
    use.type = 'button'; use.className = 'link-btn'; use.dataset.act = 'use'; use.textContent = s.chords.active === t.id ? 'Placing' : 'Place';
    const clr = document.createElement('button');
    clr.type = 'button'; clr.className = 'link-btn'; clr.dataset.act = 'clear'; clr.textContent = 'Clear';
    const count = document.createElement('span');
    count.className = 'count';
    const c = counts.get(t.id) || 0;
    count.textContent = `${c} placed`;
    tools.append(rep, use, clr, count);
    row.append(color, info, right, tools);
    list.append(row);
  }
  const sel = $('activeChordSelect');
  sel.innerHTML = `<option value="any">Whichever shape I click inside</option>${visible.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('')}`;
  sel.value = visible.some(t => t.id === s.chords.active) ? s.chords.active : 'any';
}

// ── Scale panel ──
$('scaleSourceSelect').innerHTML = SCALE_SOURCES.map(x => `<option value="${x.id}">${x.label}</option>`).join('');
$('scaleSourceSelect').addEventListener('change', e => store.update(s => { s.scale.source = e.target.value; }));
$('scaleDegreesInput').addEventListener('input', e => store.update(s => { s.scale.degrees = e.target.value; }));
$('mosGeneratorInput').addEventListener('input', e => store.update(s => { s.scale.mosGenerator = e.target.value; }));
$('mosSizeSelect').addEventListener('change', e => store.update(s => { s.scale.mosSize = Number(e.target.value); s.scale.mosRotation = 0; }));
$('mosRotationSelect').addEventListener('change', e => store.update(s => { s.scale.mosRotation = Number(e.target.value); }));
$('oddLimitInput').addEventListener('input', e => {
  const n = Number(e.target.value);
  if (Number.isInteger(n) && n >= 1) store.update(s => { s.scale.oddLimit = n; });
});
bindSegmented('display', d => store.update(s => { s.scale.display = d; }));
$('fillChordsBtn').addEventListener('click', () => {
  const s = store.get();
  const scene = view.getScene();
  const b = getBundle();
  if (!scene?.scale.keys) { toast('Choose a scale first'); return; }
  const type = s.chords.active === 'any' ? s.chords.types[0] : s.chords.types.find(t => t.id === s.chords.active);
  if (!type) return;
  // One placement per pitch, drawn everywhere with Repeat, so the pattern follows panning.
  const repeated = { ...type, repeat: true };
  const roots = rootsInScale(repeated, scene.resolvedChords.get(type.id), scene.nodes, scene.scale.keys, b.tuning, b.gens);
  store.update(st => {
    st.chords.types.find(t => t.id === type.id).repeat = true;
    const keyOf = r => b.tuning.key(b.tuning.pitchAt(r, b.gens));
    const existing = new Set(st.chords.placements.filter(p => p.typeId === type.id).map(p => keyOf(p.root)));
    for (const r of roots) if (!existing.has(keyOf(r))) st.chords.placements.push({ typeId: type.id, root: r });
  });
  const names = roots.map(r => b.tuning.label(b.tuning.pitchAt(r, b.gens), b.tuning.defaultLabel));
  toast(roots.length ? `${type.name} on ${names.join(', ')}` : `No ${type.name} fits inside this scale`);
});

$('commaEnabled').addEventListener('change', e => store.update(s => { s.commas.enabled = e.target.checked; }));
$('commaMin').addEventListener('input', e => store.update(s => { s.commas.min = Number(e.target.value); }));
$('commaMax').addEventListener('input', e => store.update(s => { s.commas.max = Number(e.target.value); }));
$('commaInverse').addEventListener('change', e => store.update(s => { s.commas.inverse = e.target.checked; }));
$('commaHide').addEventListener('change', e => store.update(s => { s.commas.hideOthers = e.target.checked; }));
$('commaList').addEventListener('click', e => {
  const btn = e.target.closest('[data-coords]');
  if (!btn) return;
  const c = btn.dataset.coords.split(',').map(Number);
  ui.selected = coordId(c);
  playCoords([[0, 0, 0], c]);
  updateInspector();
});

let commaTimer = 0;
function queueCommaList(scene, now = false) {
  if (ui.tab !== 'scale' || !scene) return;
  clearTimeout(commaTimer);
  commaTimer = setTimeout(() => renderCommaList(scene), now ? 0 : 120);
}
function renderCommaList(scene) {
  const list = $('commaList');
  const s = store.get();
  if (!s.commas.enabled) { list.innerHTML = ''; return; }
  const items = listCommas(scene.nodes, scene.tuning, scene.axes);
  const empty = scene.tuning.domain === 'ji'
    ? 'No commas in view. Widen the range or zoom out.'
    : 'No vanishing commas in view. Zoom out, or give every axis as a ratio to see which commas they are.';
  list.innerHTML = items.length
    ? items.map(x => `<li><button type="button" data-coords="${x.coords.join(',')}">${x.ratio.toFractionString()} <span>· ${x.sizeLabel} · (${x.coords.join(', ')})</span></button></li>`).join('')
    : `<li class="hint">${empty}</li>`;
}

// ── Share panel ──
$('paperSelect').innerHTML = Object.entries(PAPER_SIZES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
$('paperSelect').addEventListener('change', e => store.update(s => { s.export.paper = e.target.value; }));
$('orientationSelect').addEventListener('change', e => store.update(s => { s.export.orientation = e.target.value; }));
$('dpiSelect').addEventListener('change', e => store.update(s => { s.export.dpi = Number(e.target.value); }));
$('exportLight').addEventListener('change', e => store.update(s => { s.export.light = e.target.checked; }));
$('exportTransparent').addEventListener('change', e => store.update(s => { s.export.transparent = e.target.checked; }));
$('exportCaption').addEventListener('change', e => store.update(s => { s.export.caption = e.target.checked; }));

async function doExport(kind) {
  const readout = $('exportReadout');
  const s = store.get();
  const b = getBundle();
  const screen = view.size();
  try {
    setReadout(readout, 'Rendering…', false);
    await document.fonts?.ready;
    if (kind === 'png') {
      const { blob, out } = await renderPngBlob(s, b, screen);
      await download(blob, `${fileStem(b)}.png`);
      setReadout(readout, `Saved PNG · ${out.w} × ${out.h} px`, false);
    } else if (kind === 'svg') {
      await download(new Blob([renderSvgText(s, b, screen)], { type: 'image/svg+xml' }), `${fileStem(b)}.svg`);
      setReadout(readout, 'Saved SVG (vector).', false);
    } else {
      await download(await renderPdfBlob(s, b, screen), `${fileStem(b)}.pdf`);
      setReadout(readout, `Saved PDF · ${PAPER_SIZES[s.export.paper].label}`, false);
    }
  } catch (err) {
    setReadout(readout, err.message || 'Export failed', true);
  }
}
$('pngBtn').addEventListener('click', () => doExport('png'));
$('svgBtn').addEventListener('click', () => doExport('svg'));
$('pdfBtn').addEventListener('click', () => doExport('pdf'));

async function copyLink() {
  const hash = await encodeStateToHash(store.get());
  const url = new URL(location.href);
  url.hash = hash;
  for (const k of ['embed']) url.searchParams.delete(k);
  try { history.replaceState(null, '', url.toString()); } catch { /* sandboxed */ }
  try {
    await navigator.clipboard.writeText(url.toString());
    toast('Link copied.');
    setReadout($('linkReadout'), `Copied · ${url.toString().length} characters`, false);
  } catch {
    // Clipboard refused: show the link so it can be selected and copied by hand.
    setTab('share', true);
    setReadout($('linkReadout'), url.toString(), false);
    $('linkReadout').classList.add('is-selectable');
    toast('Copy the link from the Share panel.');
  }
}
$('copyLinkBtn').addEventListener('click', copyLink);
$('copyLinkBtn2').addEventListener('click', copyLink);

$('saveJsonBtn').addEventListener('click', async () => {
  const b = getBundle();
  const g = getGeometry(store.get().view.geometry);
  const doc = createPresetDocument(store.get(), captionFor(b, g.axisNames, g.dims));
  try {
    await download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), `${fileStem(b)}.json`);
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
    toast(`Opened ${file.name}`);
  } catch (err) {
    toast(err.message);
  }
});

// Two-step reset: the first click asks, a second click within 4 s resets.
let resetArmed = 0;
$('resetAllBtn').addEventListener('click', () => {
  const btn = $('resetAllBtn');
  if (!resetArmed) {
    btn.textContent = 'Click again to reset settings and remove all chords';
    resetArmed = setTimeout(() => { resetArmed = 0; btn.textContent = 'Reset everything'; }, 4000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = 0;
  btn.textContent = 'Reset everything';
  clearStoredState();
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandboxed */ }
  ui.selected = null;
  store.replace(defaultState());
  toast('Reset.');
});

// ── control bar and zoom buttons ──
$('resetViewBtn').addEventListener('click', () => store.update(s => {
  if (getGeometry(s.view.geometry).dims === 3) Object.assign(s.view, { yaw: -30, pitch: 25, panX: 0, panY: 0 });
  else Object.assign(s.view, { cx: 0, cy: 0 });
}, { source: 'view' }));
$('zoomInBtn').addEventListener('click', () => view.zoomCentre(1.2));
$('zoomOutBtn').addEventListener('click', () => view.zoomCentre(1 / 1.2));

// ── syncing controls from state ──
function setVal(id, value) {
  const el = $(id);
  if (!el || document.activeElement === el) return;
  if (el.type === 'checkbox') el.checked = !!value;
  else if (String(el.value) !== String(value)) el.value = value;
}
function setReadout(el, text, isError) {
  el.textContent = text;
  el.classList.toggle('is-error', !!isError);
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function syncViewControls() {
  const v = store.get().view;
  const is3d = getGeometry(v.geometry).dims === 3;
  const spacing = Math.round(is3d ? v.spacing3d : v.spacing);
  setVal('spacingInput', spacing);
  $('spacingValue').textContent = `${spacing} px`;
  const yaw = ((Math.round(v.yaw) + 540) % 360) - 180;
  setVal('radiusInput', v.radius);
  $('radiusValue').textContent = `${2 * v.radius + 1}³`;
  setVal('yawInput', yaw);
  $('yawValue').textContent = `${yaw}°`;
  setVal('pitchInput', Math.round(v.pitch));
  $('pitchValue').textContent = `${Math.round(v.pitch)}°`;
  setVal('nodeSizeInput', v.nodeSize);
  $('nodeSizeValue').textContent = v.nodeSize.toFixed(2);
  setVal('rotationInput', v.rotation);
  $('rotationValue').textContent = `${Math.round(v.rotation)}°`;
}

function syncControls() {
  const s = store.get();
  const b = getBundle();
  const isEdo = s.tuning.domain === 'edo';
  const isJi = s.tuning.domain === 'ji';
  const isTemp = s.tuning.domain === 'temperament';
  const geo = getGeometry(s.view.geometry);

  // Tuning
  syncSegmented('domain', s.tuning.domain);
  $('edoField').hidden = !isEdo;
  $('temperamentField').hidden = !isTemp;
  $('equaveDetails').hidden = isTemp;
  if (isTemp) {
    const t = getTemperament(s.tuning.temperament);
    setVal('temperamentSelect', t.key);
    setVal('generatorInput', s.tuning.generator ?? '');
    $('generatorInput').placeholder = t.generator.toFixed(4);
    const custom = s.tuning.generator !== null;
    setReadout($('temperamentReadout'),
      `${b.tuning.info} · period ${periodCents(t).toFixed(2)}¢ · generator ${b.tuning.generatorCents.toFixed(4)}¢${custom ? ' (custom)' : ` (${t.tuning})`}`, false);
  }
  $('axisHint').innerHTML = isTemp
    ? 'Type a ratio such as <span class="mono">5/4</span>, mapped through the temperament, or a count such as <span class="mono">4g</span> (four generators) or <span class="mono">1p</span> (one period).'
    : isJi ? 'Type an exact ratio such as <span class="mono">3/2</span> or <span class="mono">7/4</span>.'
      : 'Type <span class="mono">7</span>, <span class="mono">7\\12</span>, <span class="mono">3/2</span> or <span class="mono">701.96¢</span>. Ratios map to steps through the patent val.';
  setVal('edoInput', s.tuning.edo);
  setVal('equaveInput', s.tuning.equave);
  const is3d = geo.dims === 3;
  $('axis2Field').hidden = !is3d;
  for (const k of [0, 1, 2]) {
    setVal(`axis${k}`, s.tuning.axes[k]);
    const a = b.axes[k];
    const input = $(`axis${k}`);
    input.setAttribute('aria-invalid', String(!!a.error));
    if (a.error) setReadout($(`axis${k}Readout`), a.error, true);
    else setReadout($(`axis${k}Readout`), `${b.tuning.describeAxis(a.value)}${!isJi && a.via !== 'steps' ? ` · from ${a.via}` : ''}`, false);
  }
  document.querySelectorAll('[data-axis-name]').forEach(el => { el.textContent = geo.axisNames[Number(el.dataset.axisName)]; });
  $('derivedField').hidden = geo.id !== 'triangular';
  if (geo.id === 'triangular') {
    let text = b.tuning.describeAxis(b.tuning.subAxis(b.gens[0], b.gens[1]));
    if (!isJi && b.axes[0].ratio && b.axes[1].ratio) {
      const r = b.axes[0].ratio.div(b.axes[1].ratio);
      text += ` · from ${r.toFractionString()} = ${b.axes[0].ratio.toFractionString()} ÷ ${b.axes[1].ratio.toFractionString()}`;
    }
    setReadout($('derivedReadout'), text, false);
  }

  // View
  syncSegmented('geometry', s.view.geometry);
  $('view3dGroup').hidden = !is3d;
  $('resetViewBtn').textContent = is3d ? 'Reset camera' : 'Centre 1/1';
  $('rotationField').hidden = is3d;
  syncSegmented('nodestyle', s.view.nodeStyle);
  const fmts = LABEL_FORMATS[s.tuning.domain];
  const ls = $('labelSelect');
  const want = fmts.map(f => f.id).join(',');
  if (ls.dataset.formats !== want) {
    ls.innerHTML = fmts.map(f => `<option value="${f.id}">${f.label}</option>`).join('');
    ls.dataset.formats = want;
  }
  ls.value = s.view.labels[s.tuning.domain];
  syncViewControls();
  setVal('edgesInput', s.view.showEdges);
  setVal('unisonInput', s.view.markUnison);
  setVal('soundInput', s.audio.enabled);
  setVal('baseHzInput', s.audio.baseHz);
  setVal('timbreSelect', s.audio.timbre);

  // Chords
  syncSegmented('mode', ui.mode);
  // resolved chords come from the scene; render after the next frame too
  renderChordList();
  requestAnimationFrame(() => requestAnimationFrame(renderChordList));

  // Scale
  setVal('scaleSourceSelect', s.scale.source);
  document.querySelectorAll('[data-scale-src]').forEach(el => { el.hidden = el.dataset.scaleSrc !== s.scale.source; });
  setVal('scaleDegreesInput', s.scale.degrees);
  setVal('mosGeneratorInput', s.scale.mosGenerator);
  $('mosGeneratorInput').placeholder = s.tuning.axes[0] || '3/2';
  setVal('oddLimitInput', s.scale.oddLimit);
  syncSegmented('display', s.scale.display);
  const mosOpt = $('scaleSourceSelect').querySelector('option[value="mos"]');
  if (mosOpt) mosOpt.disabled = isJi;
  $('mosGeneratorField').hidden = isTemp;
  if (s.scale.source === 'mos') {
    const { options } = mosOptions(b.tuning, s.scale.mosGenerator || s.tuning.axes[0] || '3/2');
    $('mosSizeSelect').innerHTML = options.map(o => `<option value="${o.size}">${o.size} · ${o.label}</option>`).join('');
    const pick = options.find(o => o.size === s.scale.mosSize)
      || (isTemp ? options.find(o => o.size >= 5 && o.size <= 9) : options.find(o => o.size === 7)) || options[0];
    if (pick) $('mosSizeSelect').value = String(pick.size);
    const modes = pick ? (pick.perPeriod ?? pick.size) : 1;
    $('mosRotationSelect').innerHTML = pick ? Array.from({ length: modes }, (_, k) => `<option value="${k}">Mode ${k + 1}</option>`).join('') : '';
    $('mosRotationSelect').value = String(s.scale.mosRotation % modes);
  }
  const sc = view.getScene()?.scale;
  requestAnimationFrame(() => {
    const r = view.getScene()?.scale || sc;
    if (r) setReadout($('scaleReadout'), r.error || r.summary || (s.scale.source === 'none' ? 'No scale selected.' : ''), !!r.error);
  });
  // JI searches a cents window; EDO and temperaments show the commas that vanish.
  $('commaRange').hidden = !isJi;
  $('commaEnabledLabel').textContent = isJi ? 'Find commas' : 'Show vanishing commas';
  $('commaEdoHint').hidden = isJi;
  setVal('commaEnabled', s.commas.enabled);
  setVal('commaMin', s.commas.min);
  setVal('commaMax', s.commas.max);
  setVal('commaInverse', s.commas.inverse);
  setVal('commaHide', s.commas.hideOthers);

  // Share
  setVal('paperSelect', s.export.paper);
  setVal('orientationSelect', s.export.orientation);
  $('orientationSelect').disabled = s.export.paper === 'Screen' || s.export.paper === 'Square';
  setVal('dpiSelect', String(s.export.dpi));
  setVal('exportLight', s.export.light);
  setVal('exportTransparent', s.export.transparent);
  setVal('exportCaption', s.export.caption);
}

// ── theme ──
const themeBtn = $('themeToggle');
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function effectiveTheme() {
  const t = document.documentElement.getAttribute('data-theme');
  return t === 'light' || t === 'dark' ? t : (darkQuery.matches ? 'dark' : 'light');
}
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
setTab(ui.tab, ui.panelOpen);
syncThemeButton();
syncControls();
updateStatus();
updateInspector();
document.fonts?.ready.then(() => view.refreshPalette());
window.addEventListener('hashchange', async () => {
  const decoded = await decodeStateFromHash(location.hash);
  if (decoded) store.replace(decoded.state);
});
