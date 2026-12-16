import test from 'node:test';
import assert from 'node:assert/strict';
import { createTuning } from '../src/tuning/tuning.js';
import { resolveScale, scaleDockLabel } from '../src/overlays/scale.js';

const { tuning } = createTuning({ domain: 'edo', edo: 12, axes: ['7', '4'] });
const label = (scale, picking = false, t = tuning) => scaleDockLabel(scale, resolveScale(scale, t, ['7', '4']), picking);

test('scale dock subtitle describes off, note picking and an empty selection', () => {
  assert.equal(label({ source: 'none' }), 'Off');
  assert.equal(label({ source: 'none' }, true), 'Pick notes');
  assert.equal(label({ source: 'degrees', degrees: '' }), '0 notes');
  assert.equal(label({ source: 'degrees', degrees: '' }, true), 'Pick notes');
});

test('scale dock counts distinct resolved notes, including while picking', () => {
  const degrees = { source: 'degrees', degrees: '0 4 7 12 4' };
  assert.equal(label(degrees), '3 notes');
  assert.equal(label(degrees, true), '3 notes');
  assert.equal(label({ source: 'degrees', degrees: '0' }), '1 note');
  assert.equal(label({ source: 'degrees', degrees: 'banana' }), 'Invalid scale');
});

test('scale dock displays the resolved MOS and odd limit, not merely a source name', () => {
  const mos = { source: 'mos', mosGenerator: '7', mosSize: 7 };
  assert.equal(label(mos), '5L 2s MOS');
  assert.equal(label({ ...mos, mosSize: 123 }), '5L 2s MOS');
  assert.equal(label({ source: 'odd', oddLimit: 11 }), '11-odd-limit');
  const meantone = createTuning({ domain: 'temperament', temperament: 'meantone', axes: ['3/2', '5/4'] }).tuning;
  assert.equal(label({ source: 'mos', mosSize: 7 }, false, meantone), '5L 2s MOS');
  const ji = createTuning({ domain: 'ji', axes: ['3/2', '5/4'] }).tuning;
  assert.equal(label(mos, false, ji), 'Invalid scale');
});
