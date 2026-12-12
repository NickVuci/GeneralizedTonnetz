import test from 'node:test';
import assert from 'node:assert/strict';
import { pickNodes } from '../src/lattice/picking.js';

const node = { x: 0, y: 0, scale: 1, layer: 0, depth: 2 };
const front = { ...node, x: 9, depth: 1 };
const scene = { layerMode: 'all', nodes: [front, node], scale: {} };

test('a centred tap wins over a nearer disc and keeps the alternate hit', () => {
  assert.deepEqual(pickNodes(scene, 0, 0, 12), [node, front]);
  assert.deepEqual(pickNodes(scene, 8, 0, 12), [front, node]);
});

test('focus prioritizes the current plane and excludes invisible planes', () => {
  const other = { ...front, layer: 1, x: 0 };
  const nodes = [other, node, { ...front, layer: 2 }];
  assert.deepEqual(pickNodes({ ...scene, nodes, layerMode: 'focus' }, 0, 0, 12), [node, other]);
});

test('hidden scale and comma nodes cannot intercept a tap', () => {
  const visible = { ...node, inScale: true, isComma: true };
  const nodes = [front, visible];
  assert.deepEqual(pickNodes({ ...scene, nodes, scale: { keys: new Set() }, display: 'hide' }, 9, 0, 12), [visible]);
  assert.deepEqual(pickNodes({ ...scene, nodes, commas: { enabled: true, hideOthers: true } }, 9, 0, 12), [visible]);
});
