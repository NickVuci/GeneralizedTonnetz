// Share links and saved state. Links put compressed JSON in the URL hash:
//   #s=<base64url(deflate-raw(json))>   (CompressionStream, all evergreen browsers)
//   #j=<base64url(json)>                (fallback)
// Links from the previous Generalized Tonnetz (#<btoa(json)>) still load.

import { sanitizeState, isLegacyTonnetzState, migrateLegacyTonnetz, SCHEMA_ID, STATE_VERSION } from './schema.js?v=1.3.3';

function toBase64Url(bytes) {
  let bin = '';
  for (let k = 0; k < bytes.length; k++) bin += String.fromCharCode(bytes[k]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(text) {
  const b = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function encodeStateToHash(state) {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'function') {
    try {
      return `#s=${toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
    } catch { /* fall through */ }
  }
  return `#j=${toBase64Url(bytes)}`;
}

/** Decode any supported hash. Returns { state, legacy } or null. */
export async function decodeStateFromHash(hash) {
  if (!hash || hash.length < 2) return null;
  const body = hash.slice(1);
  try {
    if (body.startsWith('s=') && typeof DecompressionStream === 'function') {
      const bytes = await pipe(fromBase64Url(body.slice(2)), new DecompressionStream('deflate-raw'));
      return { state: sanitizeState(JSON.parse(new TextDecoder().decode(bytes))), legacy: false };
    }
    if (body.startsWith('j=')) {
      return { state: sanitizeState(JSON.parse(new TextDecoder().decode(fromBase64Url(body.slice(2))))), legacy: false };
    }
    // Old Generalized Tonnetz links: plain btoa(JSON)
    const raw = JSON.parse(atob(decodeURIComponent(body)));
    if (isLegacyTonnetzState(raw)) return { state: migrateLegacyTonnetz(raw), legacy: true };
    if (raw && raw.tuning) return { state: sanitizeState(raw), legacy: false };
  } catch {
    return null;
  }
  return null;
}

/** JSON document for "Save preset" / "Open preset". */
export function createPresetDocument(state, name = '') {
  return {
    schema: SCHEMA_ID,
    version: STATE_VERSION,
    meta: { name: String(name).slice(0, 60), createdAt: new Date().toISOString() },
    state,
  };
}

export function parsePresetDocument(text) {
  const doc = JSON.parse(text);
  if (doc && doc.schema === SCHEMA_ID && doc.state) return sanitizeState(doc.state);
  if (doc && doc.schema === 'edo-lattice-preset' && doc.state) return fromEdoLatticePreset(doc.state);
  if (isLegacyTonnetzState(doc)) return migrateLegacyTonnetz(doc);
  if (doc && doc.tuning) return sanitizeState(doc);
  throw new Error('This file is not a lattice preset');
}

/** Import an edoLatticeWebapp preset (2D or 3D). */
export function fromEdoLatticePreset(s) {
  const types = [];
  const placements = [];
  const colorHex = c => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : (typeof c === 'string' ? c : '#1640c8'));
  (Array.isArray(s.chordTypes) ? s.chordTypes : []).forEach((ct, k) => {
    const id = `c${k + 1}`;
    types.push({ id, name: String(ct.name || `Chord ${k + 1}`), shape: '', pitches: (ct.steps || []).join(' '), color: colorHex(ct.color), repeat: false });
  });
  for (const pc of Array.isArray(s.placedChords) ? s.placedChords : []) {
    const idx = types.findIndex(t => t.name === pc.typeName);
    const root = String(pc.rootNodeId || '').split(',').map(Number);
    if (idx >= 0 && root.length >= 2 && root.every(Number.isInteger)) placements.push({ typeId: types[idx].id, root: [root[0], root[1], root[2] || 0] });
  }
  const is3d = s.mode === '3d';
  return sanitizeState({
    tuning: { domain: 'edo', edo: s.edo, equave: '2/1', axes: [String(s.gen1 ?? 7), String(s.gen2 ?? 4), String(s.gen3 ?? '7/4')] },
    view: {
      geometry: is3d ? (s.layout3d === 'tetrahedral' ? 'tetrahedral' : 'prismatic') : 'triangular',
      showEdges: s.showEdges !== false,
      radius: is3d ? Math.min(6, s.radius || 3) : undefined,
    },
    chords: { types: types.length ? types : undefined, placements },
    scale: s.mosSize && s.mosGenerator
      ? { source: 'mos', mosGenerator: String(s.mosGenerator), mosSize: s.mosSize, mosRotation: s.mosRotation || 0, display: 'dim' }
      : undefined,
    audio: { enabled: s.soundEnabled !== false },
  });
}

const STORAGE_KEY = 'nv:tonnetz:state';
const LEGACY_STORAGE_KEY = 'tonnetz-state';

export function loadStoredState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeState(JSON.parse(raw));
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const obj = JSON.parse(legacy);
      if (isLegacyTonnetzState(obj)) return migrateLegacyTonnetz(obj);
    }
  } catch { /* storage blocked or corrupt */ }
  return null;
}

export function saveStoredState(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* storage blocked */ }
}

const SAVED_KEY = 'nv:tonnetz:saved';
const SAVED_LIMIT = 24;

/** Named setups kept in this browser: [{ name, state }], newest first. */
export function loadSavedSetups() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(list)
      ? list.filter(x => x && typeof x.name === 'string' && x.state).slice(0, SAVED_LIMIT).map(x => ({ name: x.name.slice(0, 40), state: sanitizeState(x.state) }))
      : [];
  } catch { return []; }
}

export function saveSavedSetups(list) {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, SAVED_LIMIT))); return true; } catch { return false; }
}

export function clearStoredState() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* storage blocked */ }
}
