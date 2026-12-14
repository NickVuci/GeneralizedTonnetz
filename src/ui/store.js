// Tiny state store: one state object, immutable-ish updates, subscribers,
// debounced persistence and undo/redo. All writes go through update() or
// replace(), so nothing bypasses sanitising, saving or history.
//
// History: every change except camera moves (meta.source === 'view') is
// undoable. Updates that share meta.group within 1.5 s (typing in one field,
// dragging a colour) collapse into one step. Undo keeps the current camera
// (pan, zoom, rotation, turn, tilt, 3D distance, pivot, lens and focus) so it never jumps the view.

import { sanitizeState } from '../state/schema.js?v=1.3.2';
import { saveStoredState } from '../state/share.js?v=1.3.2';

const CAMERA_KEYS = ['cx', 'cy', 'spacing', 'planeGap', 'layers', 'rotation', 'yaw', 'pitch', 'distance', 'target', 'fov', 'nearFade', 'radius', 'focus'];
const HISTORY_LIMIT = 100;
const GROUP_MS = 1500;

// normalize(state) → state runs after sanitising every write (for example to turn
// imported chord placements into progression steps).
export function createStore(initial, { persist = true, normalize = s => s } = {}) {
  const clean = raw => normalize(sanitizeState(raw));
  let state = clean(initial);
  const subs = new Set();
  let saveTimer = null;
  const past = [];
  const future = [];
  let lastGroup = null;
  let lastTime = 0;

  function notify(meta) {
    for (const fn of subs) fn(state, meta);
  }
  function save(now = false) {
    if (!persist) return;
    clearTimeout(saveTimer);
    if (now) saveStoredState(state);
    else saveTimer = setTimeout(() => saveStoredState(state), 250);
  }
  function record(prev, group) {
    const now = Date.now();
    if (group && group === lastGroup && now - lastTime < GROUP_MS) { lastTime = now; return; }
    past.push(prev);
    if (past.length > HISTORY_LIMIT) past.shift();
    future.length = 0;
    lastGroup = group || null;
    lastTime = now;
  }
  function withCamera(target) {
    const view = { ...target.view };
    for (const k of CAMERA_KEYS) view[k] = state.view[k];
    return { ...target, view };
  }

  return {
    get: () => state,
    /** update(fn | patchObject, meta) — fn receives a structured clone to mutate. */
    update(change, meta = {}) {
      const prev = state;
      const draft = structuredClone(state);
      if (typeof change === 'function') change(draft);
      else Object.assign(draft, change);
      state = clean(draft);
      if (meta.source !== 'view') record(prev, meta.group);
      if (!meta.transient) save();
      notify(meta);
    },
    replace(next, meta = {}) {
      record(state, null);
      state = clean(next);
      save(true);
      notify({ ...meta, replaced: true });
    },
    undo() {
      if (!past.length) return false;
      future.push(state);
      state = withCamera(past.pop());
      lastGroup = null;
      save(true);
      notify({ history: 'undo' });
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(state);
      state = withCamera(future.pop());
      lastGroup = null;
      save(true);
      notify({ history: 'redo' });
      return true;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
