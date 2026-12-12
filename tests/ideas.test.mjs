import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTuning } from '../src/tuning/tuning.js';
import { defaultState } from '../src/state/schema.js';
import { buildScene } from '../src/lattice/scene.js';
import { suggestSteps } from '../src/overlays/ideas.js';
import { voiceStep } from '../src/overlays/progression.js';

function options(state, source) {
  const bundle = createTuning(state.tuning);
  const scene = buildScene(state, bundle, { ...state.view, width: 640, height: 480 });
  return suggestSteps(state, bundle, scene, source);
}

test('22edo continuations use exact common classes and preserve duration', () => {
  const state = defaultState();
  state.tuning.edo = 22;
  const start = options(state)[0].step;
  start.ticks = 5;
  const before = structuredClone(start);
  const choices = options(state, start);
  assert.deepEqual(start, before);
  assert.ok(choices.length >= 3);
  assert.equal(choices[0].shared, 2);
  const keys = new Set(['0,13,7']);
  for (const { step, shared, voice } of choices) {
    assert.equal(step.ticks, 5);
    assert.equal(shared, voice.classes.filter(k => ['0','13','7'].includes(String(k))).length);
    const key = [...voice.classes].sort().join();
    assert.ok(!keys.has(key));
    keys.add(key);
  }
});

test('3D starts on the focused plane and honours a hidden scale', () => {
  const s = defaultState();
  s.view.geometry = 'tetrahedral';
  s.view.focus = [1, 0, -1];
  const start = options(s)[0];
  assert.deepEqual(start.step.coords[0], s.view.focus);
  assert.equal(start.step.coords.length, 4);
  s.scale = { ...s.scale, source: 'degrees', degrees: start.voice.classes.join(' '), display: 'hide' };
  const allowed = options(s);
  assert.ok(allowed.length);
  assert.ok(allowed.every(o => o.voice.classes.every(k => start.voice.classes.includes(k))));
});

test('JI and temperament ideas are voiced by the same tuning as playback', () => {
  for (const domain of ['ji', 'temperament']) {
    const s = defaultState();
    s.tuning.domain = domain;
    const choices = options(s, options(s)[0].step);
    assert.ok(choices.length);
    for (const { step, voice } of choices) {
      assert.deepEqual(voice, voiceStep(step, createTuning(s.tuning), s.audio.baseHz));
    }
  }
});
