import test from 'node:test';
import assert from 'node:assert/strict';

// A minimal event/geometry double for the shared flyout controller. The browser
// smoke suite separately exercises the actual Scale and Chord markup.
class Surface {
  constructor(rect = {}) {
    this.listeners = new Map();
    this.rect = { left: 0, top: 0, width: 300, height: 400, ...rect };
    this.attributes = new Map();
    this.dataset = {};
    this.children = [];
    this.hidden = false;
    this.isConnected = true;
    this.disabled = false;
    this.style = {
      setProperty: (name, value) => { this.style[name] = value; },
      removeProperty: name => { delete this.style[name]; },
    };
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  emit(type, props = {}) {
    const e = { target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...props };
    for (const fn of this.listeners.get(type) || []) fn(e);
    return e;
  }
  getBoundingClientRect() {
    const r = this.rect;
    return { ...r, right: r.left + r.width, bottom: r.top + r.height };
  }
  get offsetParent() { return this.hidden || this.invisible ? null : this.host; }
  get offsetWidth() { return this.rect.width; }
  get offsetHeight() {
    const available = parseFloat(this.style['--flyout-space']);
    return Number.isFinite(available) ? Math.min(this.rect.height, available) : this.rect.height;
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  contains(el) { return this === el || this.children.includes(el); }
  focus() { globalThis.document.activeElement = this; }
  querySelectorAll(selector) {
    if (selector === '[aria-checked="true"], [aria-pressed="true"]') return this.children.filter(c => c.selected);
    if (selector === 'input') return this.children.filter(c => c.kind === 'input');
    if (selector === 'button:not([disabled])') return this.children.filter(c => c.kind === 'button' && !c.disabled);
    return this.children.filter(c => c.choice);
  }
}

globalThis.document = new Surface();
globalThis.window = new Surface();
const { createFlyout, closeFlyout } = await import('../src/ui/flyout.js');

function fixture() {
  const host = new Surface({ top: 100, width: 360, height: 400 });
  const toggle = new Surface({ top: 350, left: 100, width: 90, height: 34 });
  const menu = new Surface({ width: 280, height: 360 });
  for (const el of [toggle, menu]) el.host = host;
  menu.id = 'scaleMenu';
  menu.hidden = true;
  const input = Object.assign(new Surface(), { kind: 'input', invisible: true, host });
  const pick = Object.assign(new Surface(), { kind: 'button', choice: true, host });
  const source = Object.assign(new Surface(), { kind: 'button', host });
  menu.children = [pick, source, input];
  const fly = createFlyout({ toggle, menu, side: 'above', pick: '[data-choice]' });
  return { fly, toggle, menu, input, pick, source };
}

test('opening a dock flyout focuses the visible choice instead of a hidden input', () => {
  const f = fixture();
  f.toggle.emit('click');
  assert.equal(f.menu.hidden, false);
  assert.equal(globalThis.document.activeElement, f.pick);
  assert.equal(f.toggle.attributes.get('aria-expanded'), 'true');
  closeFlyout({ focus: true });
  assert.equal(f.menu.hidden, true);
  assert.equal(globalThis.document.activeElement, f.toggle);
});

test('a tall dock flyout fits above its button instead of covering it', () => {
  const f = fixture();
  f.fly.show();
  assert.equal(f.menu.style['--flyout-space'], '234px');
  assert.equal(f.menu.style.top, '8px');
  assert.equal(f.menu.style.left, '72px');
  f.fly.hide();
});

test('arrow keys navigate buttons but never steal a text or native select field', () => {
  const f = fixture();
  f.fly.show();
  assert.equal(f.menu.emit('keydown', { key: 'ArrowDown' }).defaultPrevented, true);
  assert.equal(globalThis.document.activeElement, f.source);
  f.input.invisible = false;
  f.input.focus();
  assert.equal(f.menu.emit('keydown', { key: 'ArrowLeft' }).defaultPrevented, false);
  assert.equal(globalThis.document.activeElement, f.input);
  assert.equal(f.menu.emit('keydown', { key: 'Home' }).defaultPrevented, false);
  f.fly.hide();
});

test('the active source receives focus; opening another flyout closes the first', () => {
  const first = fixture();
  first.source.selected = true;
  first.fly.show();
  assert.equal(globalThis.document.activeElement, first.source);
  const second = fixture();
  second.fly.show();
  assert.equal(first.menu.hidden, true);
  assert.equal(second.menu.hidden, false);
  closeFlyout({ focus: true });
});
