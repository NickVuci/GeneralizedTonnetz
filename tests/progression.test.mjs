import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, sanitizeState, migrateLegacyTonnetz } from '../src/state/schema.js';
import { encodeStateToHash, decodeStateFromHash, createPresetDocument, parsePresetDocument } from '../src/state/share.js';
import { createTuning } from '../src/tuning/tuning.js';
import { voiceStep, xenStudioLink } from '../src/overlays/progression.js';
import { BUILTIN_SHAPES } from '../src/overlays/chords.js';

function resolve(s) {
  const b = createTuning(s.tuning);
  const voices = s.progression.steps.map(step => voiceStep(step, b, s.audio.baseHz));
  const url = new URL(xenStudioLink(s, b, voices));
  assert.equal(url.origin, 'https://nickvuci.github.io');
  return { voices, data: JSON.parse(decodeURIComponent(url.hash.slice(9))) };
}

test('both v7 triangle directions keep the earlier bass, BPM and reference', () => {
  const s = migrateLegacyTonnetz({
    version: 7, edo: 22, axisRight: 13, axisUpRight: 7,
    progression: { composing: true, hz: 256, bpm: 112, steps: [
      { q: 1, r: -1, role: 'up', bass: 1, ticks: 3 },
      { q: 1, r: -1, role: 'down', bass: 2, ticks: 4 },
    ] },
  });
  assert.deepEqual(s.progression.steps.map(x => x.typeId), ['up', 'down']);
  assert.deepEqual(resolve(s).data, [2, 22, '2/1', 256, 112, [[3, 2, 7, 20, 14], [4, 1, 7, 20, 13]]]);
});

test('JI experimental setups keep the origin, period, axes and label choice', () => {
  const s = migrateLegacyTonnetz({ edo: 19, latticeMode: 'ji', jiPeriod: '3/1',
    jiAxisRight: '5/3', jiAxisUpRight: '7/3', jiLabelDisplay: 'cents' });
  assert.equal(s.tuning.domain, 'ji');
  assert.deepEqual(s.tuning.axes.slice(0, 2), ['5/3', '7/3']);
  assert.equal(s.tuning.equave, '3/1');
  assert.deepEqual([s.view.cx, s.view.cy, s.view.labels.ji], [0, 0, 'cents']);
});

test('repeated 3D steps keep vertices through preset and share round trips, then retune', async () => {
  const s = defaultState();
  s.audio.baseHz = 256;
  const step = { name: 'Four', color: '#113355', typeId: null, coords: BUILTIN_SHAPES.otonal.offsets, ticks: 8, bass: 2 };
  s.progression = { bpm: 89, steps: [step, step] };
  s.tuning.domain = 'ji';
  const shared = (await decodeStateFromHash(await encodeStateToHash(s))).state;
  assert.deepEqual(shared, s);
  assert.deepEqual(parsePresetDocument(JSON.stringify(createPresetDocument(s))), s);
  const { data, voices } = resolve(shared);
  assert.deepEqual(data[5], Array(2).fill([8, 2, '1/1', '3/2', '5/4', '7/4']));
  [80, 256, 384, 320, 448].forEach((hz, i) => assert.ok(Math.abs(voices[0].frequencies[i] - hz) < 1e-6));
  shared.tuning.domain = 'edo';
  shared.tuning.edo = 22;
  assert.deepEqual(resolve(shared).data[5][0], [8, 2, 0, 13, 7, 18]);
  shared.tuning.domain = 'temperament';
  shared.tuning.temperament = 'septimal';
  const tempered = resolve(shared);
  assert.equal(tempered.data[1], 'hz');
  assert.deepEqual(tempered.data[5][0], [8, ...tempered.voices[0].frequencies]);
});

test('pitch classes wrap up above the first note and bass sits below the reference', () => {
  const s = defaultState();
  s.tuning.edo = 13;
  s.tuning.equave = '3/1';
  s.tuning.axes = ['1', '3', '5'];
  s.audio.baseHz = 256;
  s.progression.steps = [{ coords: [[-1, 0, 0], [-1, 1, 0]], bass: 1, ticks: 6 }];
  const { data, voices } = resolve(s);
  assert.deepEqual(data, [2, 13, '3/1', 256, 100, [[6, 1, 12, 2]]]);
  const [bass, root, high] = voices[0].frequencies;
  assert.ok(Math.abs(bass - 256 * 3 ** (-11 / 13)) < 1e-6 && high > root);
});

test('bounded state filters malformed steps and clamps controls', () => {
  const step = { coords: [[0, 0, 0]], bass: 30, ticks: 100 };
  const s = sanitizeState({ progression: { bpm: -1, steps: [null, { coords: [[1e8, 0, 0]] }, step] } });
  assert.equal(s.progression.bpm, 30);
  assert.equal(s.progression.steps.length, 1);
  assert.equal(s.progression.steps[0].bass, 0);
  assert.equal(s.progression.steps[0].ticks, 16);
  assert.equal(sanitizeState({ progression: { steps: Array(200).fill(step) } }).progression.steps.length, 128);
});
