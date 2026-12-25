import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgression } from '../src/ui/progression.js';
import { createStore } from '../src/ui/store.js';
import { defaultState } from '../src/state/schema.js';
import { createTuning } from '../src/tuning/tuning.js';
import { BUILTIN_SHAPES } from '../src/overlays/chords.js';

class Element {
  constructor() {
    this.children = [];
    this.attributes = new Map();
    this.style = { setProperty() {} };
    this.classes = new Set();
    this.classList = {
      add: name => this.classes.add(name),
      remove: name => this.classes.delete(name),
    };
  }
  append(...items) { this.children.push(...items); }
  replaceChildren() { this.children = []; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  removeAttribute(k) { this.attributes.delete(k); }
  hasAttribute(k) { return this.attributes.has(k); }
  addEventListener() {}
  scrollIntoView() {}
  get firstElementChild() { return this.children[0]; }
}

const shape = { id: 'up', name: 'Up', color: '#3d6bff' };
const tones = BUILTIN_SHAPES.up.offsets;
const shifted = (x) => tones.map(([a, b, c]) => [a + x, b, c]);

function fixture(t) {
  const ids = new Map();
  const el = id => {
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  };
  el('seqPrompt').append(new Element());
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  globalThis.document = { getElementById: el, createElement: () => new Element(), querySelectorAll: () => [] };
  globalThis.window = { addEventListener() {} };
  t.after(() => { globalThis.document = originalDocument; globalThis.window = originalWindow; });
  const state = defaultState();
  state.audio.enabled = false;
  state.progression.steps = [0, 1].map(x => ({ name: shape.name, color: shape.color, typeId: shape.id, coords: shifted(x), bass: 0, ticks: 4 }));
  const store = createStore(state, { persist: false });
  const controller = createProgression({
    store, view: { getScene: () => null }, getBundle: () => createTuning(store.get().tuning),
    toast() {}, undoToast() {}, activate() {}, redraw() {},
  });
  store.subscribe((_, meta) => controller.render(meta));
  controller.render();
  return { el, store, controller, chips: () => el('seqList').children };
}

test('only explicit selection reveals the attached controls; repeat-tap and deselect hide them', t => {
  const { el, controller, chips } = fixture(t);
  const hidden = () => el('stepTools').hidden;
  assert.equal(hidden(), true);
  assert.equal(controller.current(), undefined);
  assert.equal(chips().every(c => c.attributes.get('aria-pressed') === 'false'), true);
  controller.append(shape, shifted(2));
  assert.equal(chips().length, 3);
  assert.equal(hidden(), true);
  chips()[0].onclick();
  assert.equal(hidden(), false);
  assert.equal(controller.selectedIndex(), 0);
  assert.equal(chips()[0].attributes.get('aria-pressed'), 'true');
  assert.equal(el('seqLeft').disabled, true);
  assert.equal(el('seqRight').disabled, false);
  chips()[0].onclick();
  assert.equal(hidden(), true);
  chips()[2].onclick();
  assert.equal(el('seqRight').disabled, true);
  controller.deselect();
  assert.equal(hidden(), true);
  assert.equal(chips().every(c => c.attributes.get('aria-pressed') === 'false'), true);
});

test('Play on click does not hold back playback', t => {
  const { el, store } = fixture(t);
  assert.equal(store.get().audio.enabled, false);
  assert.equal(el('seqPreview').disabled, false);
  store.update(s => { s.progression.steps = []; });
  assert.equal(el('seqPreview').disabled, true);
});

test('move retains explicit selection; deleting it or undoing progression changes deselects', t => {
  const { el, store, controller, chips } = fixture(t);
  chips()[0].onclick();
  el('seqRight').onclick();
  assert.equal(controller.selectedIndex(), 1);
  assert.deepEqual(controller.current().coords, shifted(0));
  assert.equal(el('stepTools').hidden, false);
  el('seqDelete').onclick();
  assert.equal(chips().length, 1);
  assert.equal(controller.current(), undefined);
  assert.equal(el('stepTools').hidden, true);
  store.undo();
  assert.equal(chips().length, 2);
  assert.equal(el('stepTools').hidden, true);
  chips()[0].onclick();
  controller.removeSteps([0]);
  assert.equal(el('stepTools').hidden, true);
});

test('repeat and insert keep their chosen target; ordinary append closes the editing row', t => {
  const { el, controller, chips } = fixture(t);
  chips()[0].onclick();
  el('seqRepeat').onclick();
  assert.equal(chips().length, 3);
  assert.equal(controller.selectedIndex(), 1);
  assert.deepEqual(controller.current().coords, shifted(0));
  el('seqInsert').onclick();
  controller.append(shape, shifted(2));
  assert.equal(chips().length, 4);
  assert.equal(controller.selectedIndex(), 2);
  assert.deepEqual(controller.current().coords, shifted(2));
  controller.append(shape, shifted(3));
  assert.equal(chips().length, 5);
  assert.equal(el('stepTools').hidden, true);
});
