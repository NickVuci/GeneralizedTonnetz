import test from 'node:test';
import assert from 'node:assert/strict';
import { bindTuningDraft } from '../src/ui/tuningDraft.js';

function fixture() {
  let source = '3/2';
  let step = 7;
  let active = false;
  let error = false;
  const applied = [];
  const field = Object.assign(new EventTarget(), {
    value: '7\\12',
    selected: false,
    select() { this.selected = true; },
    focus() { active = true; this.dispatchEvent(new Event('focus')); },
    blur() { active = false; this.dispatchEvent(new Event('blur')); },
    type(text) { this.value = text; this.dispatchEvent(new Event('input')); },
    key(key) {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
      this.dispatchEvent(event);
      return event;
    },
  });
  const draft = bindTuningDraft(field, {
    edit: () => String(step),
    read: () => `${step}\\12`,
    validate(text) {
      if (text === '3/2' || /^\d+$/.test(text)) return text;
      throw Error('invalid interval');
    },
    apply(text) {
      applied.push(text);
      source = text;
      step = text === '3/2' ? 7 : Number(text);
    },
    onError: () => { error = true; },
    restore: () => { error = false; },
    schedule: fn => fn(),
    isFocused: () => active,
  });
  return { field, draft, applied, get source() { return source; }, get error() { return error; }, get active() { return active; } };
}

test('focus selects the resolved steps without changing the underlying ratio', () => {
  const f = fixture();
  f.field.focus();
  assert.equal(f.field.value, '7');
  assert.equal(f.field.selected, true);
  f.field.blur();
  assert.equal(f.field.value, '7\\12');
  assert.equal(f.source, '3/2');
  assert.deepEqual(f.applied, []);
});

test('typing a new step is a draft until Enter, committing just once', () => {
  const f = fixture();
  f.field.focus();
  f.field.type('1');
  f.field.type('10');
  assert.equal(f.source, '3/2');
  assert.deepEqual(f.applied, []);
  assert.equal(f.field.key('Enter').defaultPrevented, true);
  assert.equal(f.active, false);
  assert.equal(f.field.value, '10\\12');
  assert.deepEqual(f.applied, ['10']);
});

test('invalid Enter preserves the committed value; correcting it clears the error', () => {
  const f = fixture();
  f.field.focus();
  f.field.type('3/');
  f.field.key('Enter');
  assert.equal(f.active, true);
  assert.equal(f.error, true);
  assert.equal(f.source, '3/2');
  f.field.type('3/2');
  f.field.key('Enter');
  assert.equal(f.error, false);
  assert.equal(f.field.value, '7\\12');
  assert.deepEqual(f.applied, ['3/2']);
});

test('blur applies completed input but rolls back invalid text', () => {
  const f = fixture();
  f.field.focus();
  f.field.type('11');
  f.field.blur();
  assert.equal(f.field.value, '11\\12');
  f.field.focus();
  f.field.type('');
  f.field.blur();
  assert.equal(f.error, false);
  assert.equal(f.field.value, '11\\12');
  assert.deepEqual(f.applied, ['11']);
});

test('Escape discards a draft, including one that was invalid', () => {
  const f = fixture();
  f.field.focus();
  f.field.type('9');
  f.field.key('Escape');
  assert.equal(f.field.value, '7\\12');
  f.field.focus();
  f.field.type('nonsense');
  f.field.key('Enter');
  f.field.key('Escape');
  assert.equal(f.error, false);
  assert.equal(f.field.value, '7\\12');
  assert.deepEqual(f.applied, []);
});

test('retyping the same displayed step intentionally changes the ratio anchor', () => {
  const f = fixture();
  f.field.focus();
  f.field.type('7');
  f.field.key('Enter');
  assert.equal(f.source, '7');
  assert.deepEqual(f.applied, ['7']);
});

test('programmatic keyboard stepping can commit without an input event', () => {
  const f = fixture();
  f.field.focus();
  f.field.value = '8';
  assert.equal(f.draft.commit(), true);
  f.field.blur();
  assert.equal(f.field.value, '8\\12');
  assert.deepEqual(f.applied, ['8']);
});
