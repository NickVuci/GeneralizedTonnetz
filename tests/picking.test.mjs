import test from 'node:test';
import assert from 'node:assert/strict';
import { pickNodes } from '../src/lattice/picking.js';
import { buildScene } from '../src/lattice/scene.js';
import { defaultState } from '../src/state/schema.js';
import { createTuning } from '../src/tuning/tuning.js';

const node = { x: 0, y: 0, scale: 1, layer: 0, depth: 2 };
const front = { ...node, x: 9, depth: 1 };
const scene = { layerMode: 'all', nodes: [front, node], scale: {} };

test('a centred tap wins over a nearer disc and keeps the alternate hit', () => {
  assert.deepEqual(pickNodes(scene, 0, 0, 12), [node, front]);
  assert.deepEqual(pickNodes(scene, 8, 0, 12), [front, node]);
});

test('3D: the focused plane comes first and faint or faded notes are skipped', () => {
  const on = { ...node, r: 12, fullR: 12, pickable: true };
  const other = { ...on, layer: 1, off: true, x: 0, depth: 1 };
  const faint = { ...on, layer: 2, off: true, pickable: false, depth: 0.5 };
  const nodes = [other, on, faint];
  assert.deepEqual(pickNodes({ dims: 3, layerMode: 'focus', nodes, scale: {} }, 0, 0, 0), [on, other]);
});

test('hidden notes cannot intercept a tap', () => {
  const visible = { ...node, inScale: true, isComma: true };
  const hidden = { ...front, hidden: true };
  assert.deepEqual(pickNodes({ ...scene, nodes: [hidden, visible] }, 9, 0, 12), [visible]);
});

test('the scene hides out-of-scale and non-comma notes for drawing and picking alike', () => {
  const s = defaultState();
  s.scale = { ...s.scale, source: 'degrees', degrees: '0 4 7', display: 'hide' };
  const bundle = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
  const sc = buildScene(s, bundle, { width: 900, height: 700, spacing: 70, cx: 0, cy: 0, rotation: 0 });
  assert.ok(sc.nodes.some(n => n.hidden) && sc.nodes.some(n => !n.hidden));
  for (const n of sc.nodes) {
    for (const hit of pickNodes(sc, n.x, n.y, 18)) assert.equal(hit.hidden, false);
  }
});

test('3D: a note faded out beside the camera lets the tap through to the notes behind it', () => {
  const s = defaultState();
  s.view.geometry = 'prismatic';
  s.view.layers = 'all';
  const bundle = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
  // Looking straight along the first axis from just behind 0,0,0.
  const view = { width: 800, height: 600, yaw: 90, pitch: 0, radius: 3, distance: 1.25, target: { x: 0.85, y: 0, z: 0 } };
  const sc = buildScene(s, bundle, view);
  const nearest = sc.nodeIndex.get('0,0,0');
  assert.ok(nearest.alpha < 0.35 && !nearest.pickable, 'the note beside the camera is faded and cannot be picked');
  const hit = pickNodes(sc, nearest.x, nearest.y, 0, 8)[0];
  assert.ok(hit && hit.id !== '0,0,0' && hit.alpha >= 0.35, `a note further along is picked (${hit?.id})`);
});
