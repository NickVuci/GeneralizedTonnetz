// Tiny state store: one state object, immutable-ish updates, subscribers,
// debounced persistence. All writes go through update() so nothing bypasses
// sanitising or saving.

import { sanitizeState } from '../state/schema.js';
import { saveStoredState } from '../state/share.js';

export function createStore(initial, { persist = true } = {}) {
  let state = sanitizeState(initial);
  const subs = new Set();
  let saveTimer = null;

  function notify(meta) {
    for (const fn of subs) fn(state, meta);
  }

  return {
    get: () => state,
    /** update(fn | patchObject, meta) — fn receives a structured clone to mutate. */
    update(change, meta = {}) {
      const draft = structuredClone(state);
      if (typeof change === 'function') change(draft);
      else Object.assign(draft, change);
      state = sanitizeState(draft);
      if (persist && !meta.transient) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => saveStoredState(state), 250);
      }
      notify(meta);
    },
    replace(next, meta = {}) {
      state = sanitizeState(next);
      if (persist) saveStoredState(state);
      notify({ ...meta, replaced: true });
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
