// Unit tests for the pure core. Run: npm test  (node --test)
// Expected values come from the xen-core reference tables (exact arithmetic)
// or are derived by hand in the comments.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseInterval, parseRatio, centsOf, reduceToEquave, formatMonzo, oddLimitOf,
  patentVal, mapRatioToSteps, nearestJi, jiSetWithinOddLimit, primeLimitOf, powRatio,
} from '../src/math/xen.js';
import { findMOSSizes, getMOSScale, rotateScale } from '../src/math/mos.js';
import { createTuning } from '../src/tuning/tuning.js';
import { jiReferences } from '../src/tuning/jiReferences.js';
import { createProjector } from '../src/lattice/geometry.js';
import {
  resolveChordTypes, splitChordPitches, defaultChordTypes, stepShapes, placementsToSteps,
} from '../src/overlays/chords.js';
import { resolveScale, commaTest } from '../src/overlays/scale.js';
import { buildScene } from '../src/lattice/scene.js';
import { defaultState, sanitizeState, migrateLegacyTonnetz } from '../src/state/schema.js';
import { encodeStateToHash, decodeStateFromHash, parsePresetDocument, createPresetDocument } from '../src/state/share.js';

const near = (a, b, tol = 0.001) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

// ── math ──
test('cents of reference intervals (xen-core check values)', () => {
  near(centsOf(parseRatio('3/2')), 701.955);
  near(centsOf(parseRatio('5/4')), 386.3137);
  near(centsOf(parseRatio('7/4')), 968.8259);
  near(centsOf(parseRatio('81/80')), 21.5063);
  near(centsOf(parseRatio('32805/32768')), 1.9537);
});

test('parseInterval accepts ratios, steps, ed-steps and cents', () => {
  assert.equal(parseInterval('3/2').ratio.toFractionString(), '3/2');
  assert.equal(parseInterval('3:2').ratio.toFractionString(), '3/2');
  assert.deepEqual(parseInterval('7', { domain: 'edo' }), { kind: 'steps', steps: 7 });
  assert.equal(parseInterval('3', { domain: 'ji' }).ratio.toFractionString(), '3/1');
  assert.deepEqual(parseInterval('18\\31'), { kind: 'edstep', steps: 18, divisions: 31 });
  assert.deepEqual(parseInterval('701.96¢'), { kind: 'cents', cents: 701.96 });
  assert.deepEqual(parseInterval('386c'), { kind: 'cents', cents: 386 });
  assert.throws(() => parseInterval('banana'));
});

test('exact reduction into the equave', () => {
  assert.equal(reduceToEquave(powRatio(parseRatio('3/2'), 4)).toFractionString(), '81/64');
  assert.equal(reduceToEquave(powRatio(parseRatio('3/2'), -1)).toFractionString(), '4/3');
  assert.equal(reduceToEquave(parseRatio('9/1'), parseRatio('3/1')).toFractionString(), '1/1');
  assert.equal(reduceToEquave(powRatio(parseRatio('3/2'), 12)).toFractionString(), '531441/524288');
});

test('monzo and odd limit', () => {
  assert.equal(formatMonzo(parseRatio('81/80')), '[-4 4 -1⟩');
  assert.equal(formatMonzo(parseRatio('1/1')), '[0⟩');
  assert.equal(oddLimitOf(parseRatio('81/80')), 81);
  assert.equal(oddLimitOf(parseRatio('7/4')), 7);
});

test('patent vals match the xen-core table', () => {
  assert.deepEqual(patentVal(12), [12, 19, 28, 34, 42, 44]);
  assert.deepEqual(patentVal(22), [22, 35, 51, 62, 76, 81]);
  assert.deepEqual(patentVal(31), [31, 49, 72, 87, 107, 115]);
  assert.deepEqual(patentVal(53), [53, 84, 123, 149, 183, 196]);
});

test('ratios map to steps through the patent val', () => {
  assert.equal(mapRatioToSteps(parseRatio('3/2'), 12), 7);
  assert.equal(mapRatioToSteps(parseRatio('5/4'), 12), 4);
  assert.equal(mapRatioToSteps(parseRatio('3/2'), 31), 18);
  assert.equal(mapRatioToSteps(parseRatio('5/4'), 31), 10);
  assert.equal(mapRatioToSteps(parseRatio('81/80'), 12), 0); // 12-EDO tempers out the syntonic comma
  assert.equal(mapRatioToSteps(parseRatio('81/80'), 53), 1);
});

test('odd-limit sets match the xen-core counts', () => {
  const count = n => jiSetWithinOddLimit(n).filter(x => x.ratio.toFractionString() !== '1/1' && x.ratio.toFractionString() !== '2/1').length;
  assert.equal(count(3), 2);
  assert.equal(count(5), 6);
  assert.equal(count(7), 12);
  assert.equal(count(9), 18);
  assert.equal(count(11), 28);
  assert.equal(count(13), 40);
  assert.equal(count(15), 48);
});

test('nearest JI to an EDO step', () => {
  const r = nearestJi(700);
  assert.equal(r.ratio.toFractionString(), '3/2');
  near(r.errorCents, -1.955);
});

test('MOS sizes and names', () => {
  assert.deepEqual(findMOSSizes(7, 12), [2, 3, 5, 7, 11]); // 11 notes: 1L 10s
  assert.deepEqual(findMOSSizes(7, 12).includes(8), false); // two step sizes but not a MOS
  assert.equal(getMOSScale(7, 12, 7).label, '5L 2s');
  assert.equal(getMOSScale(7, 12, 5).label, '2L 3s');
  assert.deepEqual(getMOSScale(7, 12, 7).pitchClasses, [0, 2, 4, 6, 7, 9, 11]);
  assert.deepEqual(rotateScale([0, 2, 4, 6, 7, 9, 11], 1, 12), [0, 2, 4, 5, 7, 9, 10]);
  // 18\31 is a meantone fifth: 5: 2L 3s, 7: 5L 2s, 12: 7L 5s, 19: 12L 7s (xen-core MOS table)
  const sizes = findMOSSizes(18, 31);
  for (const s of [5, 7, 12, 19]) assert.ok(sizes.includes(s));
  assert.equal(getMOSScale(18, 31, 12).label, '7L 5s');
});

// ── tunings ──
test('EDO tuning resolves axes and pitches', () => {
  const { tuning, gens, axes } = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4'] });
  assert.deepEqual(gens, [7, 4, 10]); // a missing third axis defaults to 7/4
  assert.equal(axes[0].error, null);
  assert.equal(tuning.pitchAt([1, 1], gens), 11);
  assert.equal(tuning.pitchAt([1, -1], gens), 3); // ↘ = 6/5 → 3\12
  assert.equal(tuning.label(7, 'edo'), '7\\12');
  assert.equal(tuning.label(7, 'ji'), '3/2');
  assert.match(tuning.describe(18 % 12), /6\\12/);
  const t31 = createTuning({ domain: 'edo', edo: 31, axes: ['18', '10\\31'] });
  assert.deepEqual(t31.gens.slice(0, 2), [18, 10]);
  assert.equal(t31.tuning.describe(18), '18\\31 · 696.77¢ · ≈ 3/2 (−5.18¢)');
});

test('EDO tuning reports a bad axis and falls back', () => {
  const { gens, axes } = createTuning({ domain: 'edo', edo: 12, axes: ['nonsense', '4'] });
  assert.ok(axes[0].error);
  assert.deepEqual(gens.slice(0, 2), [7, 4]);
});

test('JI tuning is exact', () => {
  const { tuning, gens } = createTuning({ domain: 'ji', axes: ['3/2', '5/4'] });
  assert.equal(tuning.label(tuning.pitchAt([4, -1], gens), 'ratio'), '81/80');
  assert.equal(tuning.label(tuning.pitchAt([-1, 0], gens), 'ratio'), '4/3');
  assert.equal(tuning.label(tuning.pitchAt([1, 1], gens), 'ratio'), '15/8');
  assert.equal(tuning.label(tuning.pitchAt([4, -1], gens), 'monzo'), '[-4 4 -1⟩');
  assert.equal(tuning.label(tuning.pitchAt([1, 0], gens), 'cents'), '702.0');
  const bad = createTuning({ domain: 'ji', axes: ['700c', '5/4'] });
  assert.ok(bad.axes[0].error);
});

test('JI tuning with a tritave equave', () => {
  const { tuning, gens } = createTuning({ domain: 'ji', equave: '3/1', axes: ['5/3', '7/3'] });
  assert.equal(tuning.label(tuning.pitchAt([2, 0], gens), 'ratio'), '25/9');
  assert.equal(tuning.label(tuning.pitchAt([1, 1], gens), 'ratio'), '35/27');
});

// ── chords ──
test('chord pitch lists', () => {
  assert.deepEqual(splitChordPitches('4:5:6'), ['4/4', '5/4', '6/4']);
  assert.deepEqual(splitChordPitches('0, 4 7'), ['0', '4', '7']);
});

test('custom chords resolve to the same shapes as the built-in triangles', () => {
  const geo = createProjector('triangular', { width: 100, height: 100, spacing: 10, cx: 0, cy: 0 });
  const sortK = a => a.map(o => o.join(',')).sort();
  for (const [cfg, major, minor] of [
    [{ domain: 'edo', edo: 12, axes: ['7', '4'] }, '0 4 7', '0 3 7'],
    [{ domain: 'ji', axes: ['3/2', '5/4'] }, '4:5:6', '10:12:15'],
  ]) {
    const { tuning, gens } = createTuning(cfg);
    const types = [...defaultChordTypes(),
      { id: 'maj', name: 'Major', shape: '', pitches: major, color: '#000000', repeat: false },
      { id: 'min', name: 'Minor', shape: '', pitches: minor, color: '#000000', repeat: false }];
    const res = resolveChordTypes(types, tuning, gens, geo.toLayout);
    assert.deepEqual(sortK(res.get('maj').offsets), sortK(res.get('up').offsets));
    assert.deepEqual(sortK(res.get('min').offsets), sortK(res.get('down').offsets));
  }
});

test('a JI pitch outside the lattice is reported', () => {
  const geo = createProjector('triangular', { width: 100, height: 100, spacing: 10, cx: 0, cy: 0 });
  const { tuning, gens } = createTuning({ domain: 'ji', axes: ['3/2', '5/4'] });
  const res = resolveChordTypes([{ id: 'h7', name: 'H7', shape: '', pitches: '4:5:6:7' }], tuning, gens, geo.toLayout);
  assert.match(res.get('h7').error, /7\/4 is not on this lattice/);
});

test('placed chords become steps after the progression, one per pitch class when repeated', () => {
  const state = defaultState();
  state.tuning = { ...state.tuning, domain: 'edo', edo: 12, axes: ['7', '4', '7/4'] };
  state.chords.types = state.chords.types.map(t => ({ ...t, repeat: t.id === 'up' }));
  state.progression.steps = [{ name: 'Mine', color: '#000000', typeId: null, coords: [[0, 0, 0], [2, 0, 0]], bass: 1, ticks: 2 }];
  // (0,3) has pitch 12 ≡ 0 in 12-EDO: a repeated Up there is the same chord everywhere
  state.chords.placements = [{ typeId: 'up', root: [0, 0, 0] }, { typeId: 'up', root: [0, 3, 0] },
    { typeId: 'down', root: [1, 0, 0] }, { typeId: 'down', root: [1, 0, 0] }, { typeId: 'otonal', root: [0, 0, 1] }];
  const out = placementsToSteps(sanitizeState(state), createTuning(state.tuning));
  assert.equal(out.chords.placements.length, 0);
  assert.deepEqual(out.progression.steps.map(s => s.name), ['Mine', 'Up', 'Down', 'Otonal']);
  assert.deepEqual(out.progression.steps[2].coords, [[1, 0, 0], [2, 0, 0], [2, -1, 0]]);
  // a tetrad placed in 3D keeps its four notes even in a 2D layout
  assert.deepEqual(out.progression.steps[3].coords, [[0, 0, 1], [1, 0, 1], [0, 1, 1], [0, 0, 2]]);
  assert.ok(out.progression.steps.slice(1).every(s => s.typeId && s.ticks === 4 && s.bass === 0));
  const again = sanitizeState(out);
  assert.deepEqual(again.progression.steps, out.progression.steps);
});

test('steps share a shape when they return, and every step echoes at equivalent positions', () => {
  const { tuning, gens } = createTuning({ domain: 'edo', edo: 12, axes: ['7', '4'] });
  const byKey = new Map([[0, [{ c: [0, 0, 0] }, { c: [0, 3, 0] }, { c: [4, -1, 0] }]]]);
  const up = { typeId: 'up', color: '#111111', coords: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] };
  const down = { typeId: 'down', color: '#222222', coords: [[1, 0, 0], [0, 1, 0], [1, 1, 0]] };
  const list = [up, down, { ...up, coords: [...up.coords].reverse() }];
  // (the Down's bass is pitch 7: no other visible node holds it here, so it has no copies)
  const shapes = stepShapes(list, tuning, gens, byKey);
  assert.deepEqual(shapes.map(s => [s.steps, s.echo]), [[[0, 2], false], [[1], false], [[], true], [[], true]]);
  assert.deepEqual(shapes[2].coords, [[0, 3, 0], [1, 3, 0], [0, 4, 0]]);
  assert.equal(stepShapes(list, tuning, gens, byKey, false).length, 2);
});

// ── scale and commas ──
test('scales from degrees, MOS and odd limit', () => {
  const { tuning } = createTuning({ domain: 'edo', edo: 12, axes: ['7', '4'] });
  assert.deepEqual([...resolveScale({ source: 'degrees', degrees: '0 2 4 5 7 9 11' }, tuning, []).keys], [0, 2, 4, 5, 7, 9, 11]);
  const mos = resolveScale({ source: 'mos', mosGenerator: '7', mosSize: 7, mosRotation: 0 }, tuning, []);
  assert.match(mos.summary, /^5L 2s/);
  const odd = resolveScale({ source: 'odd', oddLimit: 5 }, tuning, []);
  assert.deepEqual([...odd.keys].sort((a, b) => a - b), [0, 3, 4, 5, 7, 8, 9]);
});

test('comma finder flags 81/80 and its inverse', () => {
  const { tuning, gens } = createTuning({ domain: 'ji', axes: ['3/2', '5/4'] });
  const isComma = commaTest({ enabled: true, min: 0, max: 25, inverse: true }, tuning);
  assert.equal(isComma(tuning.pitchAt([4, -1], gens)), true);  // 81/80
  assert.equal(isComma(tuning.pitchAt([-4, 1], gens)), true);  // 160/81
  assert.equal(isComma(tuning.pitchAt([1, 0], gens)), false);
  assert.equal(isComma(tuning.unison), false);
});

// ── scene ──
test('scene builds nodes, edges and chord shapes', () => {
  const state = defaultState();
  state.progression.steps = [{ name: 'Up', color: '#3d6bff', typeId: 'up', coords: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], bass: 0, ticks: 4 },
    { name: 'Tetrad', color: '#3d6bff', typeId: null, coords: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [0, 0, 2]], bass: 0, ticks: 4 }];
  const bundle = createTuning(state.tuning);
  const scene = buildScene(state, bundle, { width: 600, height: 400, spacing: 60, cx: 0, cy: 0, rotation: 0 });
  assert.ok(scene.nodes.length > 50);
  assert.ok(scene.edges.length > scene.nodes.length);
  const placed = scene.chordShapes.filter(c => !c.echo);
  assert.equal(placed.length, 1); // a step off the 2D plane is not drawn
  assert.deepEqual(placed[0].steps, [0]);
  // 12-EDO repeats every pitch class, so the step also shows faintly elsewhere
  assert.ok(scene.chordShapes.some(c => c.echo && c.steps.length === 0));
  state.view.echoes = false;
  assert.equal(buildScene(state, bundle, { width: 600, height: 400, spacing: 60, cx: 0, cy: 0, rotation: 0 }).chordShapes.length, 1);
  const origin = scene.nodeIndex.get('0,0,0');
  assert.equal(origin.x, 300);
  assert.equal(origin.y, 200);
  assert.equal(origin.isUnison, true);
});

// ── state ──
test('sanitizeState repairs bad input', () => {
  const s = sanitizeState({ tuning: { domain: 'x', edo: 'abc', axes: [5] }, view: { spacing: 9999 }, chords: { placements: [{ typeId: 'up', root: [1.5, 0] }] } });
  assert.equal(s.tuning.domain, 'edo');
  assert.equal(s.tuning.edo, 12);
  assert.deepEqual(s.tuning.axes, ['5', '5/4', '7/4']);
  assert.equal(s.view.spacing, 400);
  assert.equal(s.chords.placements.length, 0);
});

test('old Generalized Tonnetz states migrate with the same pitches', () => {
  const legacy = {
    version: 7, edo: 12, axisRight: 7, axisUpRight: 4, axisDownRight: 3, triangleSize: 75,
    canvasWidth: 1000, canvasHeight: 800,
    overlayAnchors: { up: [{ q: 2, r: 3 }], down: [{ q: 0, r: 1 }] },
    overlayColors: { up: 'rgb(255 0 0)', down: 'rgb(0 0 255)' },
    overlayRepeatAll: { up: true, down: false },
    scaleDegrees: '0,2,4,5,7,9,11', highlightZero: true,
  };
  const s = migrateLegacyTonnetz(legacy);
  assert.deepEqual(s.tuning.axes, ['7', '4', '7/4']);
  assert.deepEqual(s.chords.placements, [{ typeId: 'up', root: [5, -3, 0] }, { typeId: 'down', root: [1, -1, 0] }]);
  const { tuning, gens } = createTuning(s.tuning);
  // GT pitch was X·q + Z·r = 7·2 + 3·3 = 23 ≡ 11
  assert.equal(tuning.pitchAt([5, -3], gens), 11);
  assert.equal(s.chords.types[0].color, '#ff0000');
  assert.equal(s.chords.types[0].repeat, true);
  assert.equal(s.scale.source, 'degrees');
  // Version 1 links stored → and ↘ only
  const v1 = migrateLegacyTonnetz({ version: 1, edo: 12, intervalX: 7, intervalZ: 3 });
  assert.deepEqual(v1.tuning.axes.slice(0, 2), ['7', '4']);
});

test('share links round-trip and old links still load', async () => {
  const s = defaultState();
  s.tuning = { domain: 'ji', edo: 12, equave: '2/1', axes: ['3/2', '7/4'] };
  const hash = await encodeStateToHash(s);
  assert.match(hash, /^#[sj]=/);
  const back = await decodeStateFromHash(hash);
  assert.deepEqual(back.state, sanitizeState(s));
  const old = `#${btoa(JSON.stringify({ version: 7, edo: 19, axisRight: 11, axisUpRight: 6, axisDownRight: 5 }))}`;
  const migrated = await decodeStateFromHash(old);
  assert.equal(migrated.legacy, true);
  assert.equal(migrated.state.tuning.edo, 19);
  assert.equal(await decodeStateFromHash('#garbage!!'), null);
});

test('preset documents round-trip, and edoLatticeWebapp presets import', () => {
  const s = defaultState();
  assert.deepEqual(parsePresetDocument(JSON.stringify(createPresetDocument(s, 'x'))), s);
  const edo = parsePresetDocument(JSON.stringify({
    schema: 'edo-lattice-preset', version: 1,
    state: { edo: 31, gen1: 18, gen2: 10, chordTypes: [{ name: 'maj', steps: [0, 10, 18], color: 0x44aaff }], placedChords: [{ typeName: 'maj', rootNodeId: '1,2' }] },
  }));
  assert.equal(edo.tuning.edo, 31);
  assert.deepEqual(edo.tuning.axes, ['18', '10', '7/4']);
  assert.equal(edo.chords.types.find(t => t.id === 'c1').pitches, '0 10 18');
  assert.deepEqual(edo.chords.placements, [{ typeId: 'c1', root: [1, 2, 0] }]);
});

// ── 3D ──
test('3D block: node count, centre and perspective', () => {
  const state = defaultState();
  state.view.geometry = 'tetrahedral';
  state.view.radius = 2;
  const bundle = createTuning({ domain: 'ji', axes: ['3/2', '5/4', '7/4'] });
  const view = { width: 800, height: 600, yaw: -30, pitch: 25, radius: 2 };
  const scene = buildScene(state, bundle, view);
  assert.equal(scene.dims, 3);
  assert.equal(scene.nodes.length, 125);
  // the camera looks at the focus note, so it sits in the middle at its reference size
  const o = scene.nodeIndex.get('0,0,0');
  near(o.x, 400, 1e-9);
  near(o.y, 300, 1e-9);
  near(o.scale, 1, 1e-9);
  assert.equal(scene.nodeIndex.get('0,0,1').label, '7/4');
  // tetrahedral: six edge directions, all of unit length in layout space
  const geo = createProjector('tetrahedral', view);
  for (const d of geo.geometry.edges) {
    const l = geo.toLayout(...d);
    near(Math.hypot(l.x, l.y, l.z), 1, 1e-9);
  }
  // looking down from above (pitch > 0), a note higher up is nearer the viewer
  assert.ok(scene.nodeIndex.get('0,0,1').depth < o.depth);
});

test('3D tetrads: built-in shapes and typed chords agree', () => {
  const geo = createProjector('prismatic', { width: 100, height: 100, spacing: 10, radius: 3 });
  const sortK = a => a.map(o => o.join(',')).sort();
  const { tuning, gens } = createTuning({ domain: 'ji', axes: ['3/2', '5/4', '7/4'] });
  const types = [...defaultChordTypes(), { id: 'h', name: 'H', shape: '', pitches: '4:5:6:7' }];
  const res3 = resolveChordTypes(types, tuning, gens, geo.toLayout, 3);
  assert.deepEqual(sortK(res3.get('h').offsets), sortK(res3.get('otonal').offsets));
  assert.deepEqual(res3.get('otonal').pitchLabels, ['1/1', '3/2', '5/4', '7/4']);
  // utonal tetrad: 1/1, 4/3, 8/5, 8/7
  assert.deepEqual(res3.get('utonal').pitchLabels, ['1/1', '4/3', '8/5', '8/7']);
  // In 2D the tetrads are unavailable and 7/4 is off the plane.
  const res2 = resolveChordTypes(types, tuning, gens, geo.toLayout, 2);
  assert.equal(res2.get('otonal').needs3d, true);
  assert.match(res2.get('h').error, /7\/4 is not on this lattice/);
});

test('3D in an EDO: the third axis maps through the patent val', () => {
  const { gens } = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
  assert.deepEqual(gens, [7, 4, 10]);
  const t31 = createTuning({ domain: 'edo', edo: 31, axes: ['3/2', '5/4', '7/4'] });
  assert.deepEqual(t31.gens, [18, 10, 25]);
});

test('3D placements survive sanitising; 2D roots gain k = 0', () => {
  const s = sanitizeState({ chords: { types: defaultChordTypes(), placements: [{ typeId: 'otonal', root: [1, 2, 3] }, { typeId: 'up', root: [4, 5] }] } });
  assert.deepEqual(s.chords.placements, [{ typeId: 'otonal', root: [1, 2, 3] }, { typeId: 'up', root: [4, 5, 0] }]);
  const old = sanitizeState({ chords: { types: [{ id: 'up', name: 'Up', shape: 'up' }], placements: [] } });
  assert.deepEqual(old.chords.types.map(t => t.shape), ['up', 'down', 'otonal', 'utonal']);
});

// ── temperaments ──
import { TEMPERAMENTS, mapMonzo } from '../src/tuning/temperaments.js';
import { monzoOf } from '../src/math/xen.js';
import { findMOSCents } from '../src/math/mos.js';
import { listCommas } from '../src/overlays/scale.js';

test('every listed comma maps to the zero vector (xen-core verification rule)', () => {
  for (const t of TEMPERAMENTS) {
    for (const c of t.commas) assert.deepEqual(mapMonzo(t, monzoOf(parseRatio(c))).map(Math.abs), [0, 0], `${t.key} ${c}`);
    // and the octave is a whole number of periods, no generators
    assert.deepEqual(mapMonzo(t, monzoOf(parseRatio('2/1'))), [t.mapping[0][0], 0], t.key);
  }
});

test('temperament mapping and tuned cents', () => {
  const b = createTuning({ domain: 'temperament', temperament: 'meantone', axes: ['3/2', '5/4', '7/4'] });
  const t = b.tuning;
  assert.deepEqual(b.gens.slice(0, 2), [[0, 1], [-2, 4]]);
  assert.ok(b.axes[2].error); // 7/4 is outside 2.3.5
  near(t.cents(t.pitchAt([1, 0, 0], b.gens)), 696.6512);
  near(t.cents(t.pitchAt([0, 1, 0], b.gens)), 4 * 696.6512 - 2400);
  assert.equal(t.isUnison(t.pitchAt([4, -1, 0], b.gens)), true); // 81/80 vanishes
  assert.equal(t.label(t.pitchAt([0, 1, 0], b.gens), 'gen'), '+4g');
  assert.equal(t.label(t.pitchAt([0, 1, 0], b.gens), 'ji'), '5/4');
  assert.equal(t.label(t.pitchAt([1, 1, 0], b.gens), 'ji'), '15/8');
  assert.deepEqual(t.resolveAxis('4g').value, [0, 4]);
  assert.deepEqual(t.resolveAxis('1p-2g').value, [1, -2]);
  assert.throws(() => t.resolveAxis('700c'));
  // custom generator
  const b12 = createTuning({ domain: 'temperament', temperament: 'meantone', generator: 700, axes: ['3/2', '5/4'] });
  near(b12.tuning.cents(b12.tuning.pitchAt([0, 1, 0], b12.gens)), 400);
});

test('pajara has a half-octave period', () => {
  const b = createTuning({ domain: 'temperament', temperament: 'pajara7', axes: ['3/2', '7/4'] });
  const t = b.tuning;
  assert.equal(t.periods, 2);
  near(t.cents(t.resolveInterval('7/5')), 600);
  near(t.cents(t.resolveInterval('10/7')), 600);
  assert.equal(t.key(t.resolveInterval('7/5')), t.key(t.resolveInterval('10/7'))); // 50/49 vanishes
  near(t.cents(t.resolveInterval('3/2')), 600 + 107.3438);
});

test('MOS sizes from a generator in cents (xen-core MOS table, 4–22 notes)', () => {
  const sizes = (g, p = 1) => findMOSCents(g, p, 22).filter(o => o.size >= 4).map(o => `${o.size}:${o.label}`);
  assert.deepEqual(sizes(696.5784), ['5:2L 3s', '7:5L 2s', '12:7L 5s', '19:12L 7s']);
  assert.deepEqual(sizes(380.6188), ['4:3L 1s', '7:3L 4s', '10:3L 7s', '13:3L 10s', '16:3L 13s', '19:3L 16s', '22:19L 3s']);
  assert.deepEqual(sizes(271.5097), ['4:1L 3s', '5:4L 1s', '9:4L 5s', '13:9L 4s', '22:9L 13s']);
  assert.deepEqual(sizes(163.6049), ['4:1L 3s', '5:1L 4s', '6:1L 5s', '7:1L 6s', '8:7L 1s', '15:7L 8s', '22:15L 7s']);
  // 700¢ closes at 12 notes and never accepts the non-MOS 8-note chain
  assert.ok(!findMOSCents(700, 1, 36).some(o => o.size === 8 || o.size > 12));
});

test('temperament MOS scale and its modes', () => {
  const { tuning } = createTuning({ domain: 'temperament', temperament: 'meantone', axes: ['3/2', '5/4'] });
  const r = resolveScale({ source: 'mos', mosSize: 7, mosRotation: 1 }, tuning, []);
  assert.match(r.summary, /^5L 2s · generator 696\.65¢ · mode 2 of 7/);
  assert.deepEqual(r.pitches.map(p => p.g), [-1, 0, 1, 2, 3, 4, 5]);
});

test('tempering view: vanishing commas in an EDO and a temperament', () => {
  for (const [cfg, expect] of [
    // 12-EDO also tempers out the schisma, which is smaller
    [{ domain: 'edo', edo: 12, axes: ['3/2', '5/4'] }, '32805/32768'],
    [{ domain: 'temperament', temperament: 'meantone', axes: ['3/2', '5/4'] }, '81/80'],
    [{ domain: 'temperament', temperament: 'magic', axes: ['3/2', '5/4'] }, '3125/3072'],
  ]) {
    const state = defaultState();
    state.tuning = { ...state.tuning, ...cfg };
    state.commas.enabled = true;
    const bundle = createTuning(state.tuning);
    const scene = buildScene(state, bundle, { width: 1400, height: 1400, spacing: 40, cx: 0, cy: 0, rotation: 0 });
    const commas = listCommas(scene.nodes, bundle.tuning, bundle.axes);
    assert.ok(commas.length > 0, cfg.domain);
    assert.equal(commas[0].ratio.toFractionString(), expect);
    if (cfg.domain === 'edo') assert.ok(commas.some(c => c.ratio.toFractionString() === '81/80'));
  }
});

// ── undo / redo ──
import { createStore } from '../src/ui/store.js';

test('undo and redo: grouped edits, camera kept, redo cleared by a new edit', () => {
  const store = createStore(defaultState(), { persist: false });
  store.update(s => { s.chords.placements.push({ typeId: 'up', root: [0, 0, 0] }); });
  store.update(s => { s.tuning.axes[0] = '7'; }, { group: 'axis0' });
  store.update(s => { s.tuning.axes[0] = '7/'; }, { group: 'axis0' });
  store.update(s => { s.tuning.axes[0] = '7/4'; }, { group: 'axis0' });
  store.update(s => { s.view.cx = 5; s.view.spacing = 100; }, { source: 'view' }); // camera: not undoable
  assert.equal(store.get().tuning.axes[0], '7/4');
  assert.equal(store.undo(), true); // the three keystrokes are one step
  assert.equal(store.get().tuning.axes[0], '3/2');
  assert.equal(store.get().view.cx, 5); // the camera stays where it is
  assert.equal(store.get().view.spacing, 100);
  assert.equal(store.undo(), true);
  assert.equal(store.get().chords.placements.length, 0);
  assert.equal(store.undo(), false);
  assert.equal(store.redo(), true);
  assert.equal(store.get().chords.placements.length, 1);
  store.update(s => { s.view.geometry = 'square'; });
  assert.equal(store.canRedo(), false);
  store.replace(defaultState());
  assert.equal(store.get().chords.placements.length, 0);
  assert.equal(store.undo(), true); // a reset can be undone
  assert.equal(store.get().view.geometry, 'square');
});

test('3D block follows the focus; planes are numbered from it', () => {
  const state = defaultState();
  state.view.geometry = 'prismatic';
  const bundle = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
  const scene = buildScene(state, bundle, { width: 800, height: 600, yaw: -30, pitch: 25, radius: 1, focus: [5, -2, 3] });
  assert.equal(scene.nodes.length, 27);
  const f = scene.nodeIndex.get('5,-2,3');
  near(f.x, 400, 1e-9); // the focus note is the centre of the view
  near(f.y, 300, 1e-9);
  assert.equal(f.layer, 0);
  assert.equal(scene.nodeIndex.get('5,-2,4').layer, 1);
  assert.equal(scene.nodeIndex.has('0,0,0'), false);
  assert.equal(scene.layerMode, 'all');
});

// ── drawing rules ──
import { drawScene } from '../src/render/draw.js';

function recordingPainter() {
  const calls = [];
  return {
    calls, width: 900, height: 700,
    clear() {}, measure: (str, st) => str.length * st.size * 0.6,
    line: (x1, y1, x2, y2, st) => calls.push({ kind: 'line', x1, y1, x2, y2, st }),
    polygon: (pts, st) => calls.push({ kind: 'polygon', pts, st }),
    circle: (x, y, r, st) => calls.push({ kind: 'circle', x, y, r, st }),
    text: () => {},
  };
}
const PALETTE = { canvas: '#eee', surfaceRaised: '#fff', ink: '#111', inkMuted: '#555', hairline: '#ccc', blue: '#13c', onBlue: '#fff', blueSoft: '#ddf', gold: '#b82', onGold: '#111', burgundy: '#612', burgundyInk: '#612', burgundyWash: '#fee', axis: ['#35a', '#2a6', '#a52', '#555'], fontMono: 'monospace' };

test('lines and fills are always drawn under the notes, and edges stop at the circles', () => {
  for (const [geometry, view, layers] of [
    ['triangular', { width: 900, height: 700, spacing: 70, cx: 0, cy: 0, rotation: 0 }, 'focus'],
    ['tetrahedral', { width: 900, height: 700, yaw: -30, pitch: 25, radius: 2, focus: [0, 0, 0] }, 'focus'],
    ['prismatic', { width: 900, height: 700, yaw: 40, pitch: 60, radius: 2, focus: [0, 0, 0] }, 'all'],
  ]) {
    const state = defaultState();
    state.view.geometry = geometry;
    state.view.layers = layers;
    state.scale = { ...state.scale, source: 'degrees', degrees: '0 2 4 5 7 9 11', display: 'dim' };
    const step = (typeId, coords) => ({ name: typeId, color: '#3d6bff', typeId, coords, bass: 0, ticks: 4 });
    state.progression.steps = [step('up', [[0, 0, 0], [1, 0, 0], [0, 1, 0]]),
      ...(geometry === 'triangular' ? [] : [step('otonal', [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]])])];
    const bundle = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
    const scene = buildScene(state, bundle, view);
    const p = recordingPainter();
    drawScene(p, scene, PALETTE, { viewStyle: state.view, ghost: { points: [{ x: 1, y: 1 }, { x: 50, y: 1 }, { x: 20, y: 40 }], color: '#000', removes: false } });
    const firstCircle = p.calls.findIndex(c => c.kind === 'circle');
    const lastLine = p.calls.map(c => c.kind).lastIndexOf('line');
    const lastPolygon = p.calls.map(c => c.kind).lastIndexOf('polygon');
    assert.ok(firstCircle > 0, geometry);
    assert.ok(lastLine < firstCircle, `${geometry}: a line is drawn after a note`);
    assert.ok(lastPolygon < firstCircle, `${geometry}: a fill is drawn after a note`);
    // In 2D (where notes never overlap) every edge ends on or outside every circle.
    // In 3D notes can overlap on screen; the order check above keeps them on top.
    if (geometry !== 'triangular') continue;
    const circles = p.calls.filter(c => c.kind === 'circle' && c.st.fill);
    for (const l of p.calls.filter(c => c.kind === 'line' && c.st.stroke && Object.values(PALETTE.axis).includes(c.st.stroke))) {
      for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) {
        for (const c of circles) assert.ok(Math.hypot(x - c.x, y - c.y) >= c.r - 0.5, `${geometry}: an edge reaches inside a note`);
      }
    }
  }
});

// ── limits ──
test('cents of ratios beyond the float range stay finite and exact in size', () => {
  const { tuning, gens } = createTuning({ domain: 'ji', axes: ['3/2', '5/4', '7/4'] });
  const p = tuning.pitchAt([1500, -900, 0], gens);
  const c = tuning.cents(p);
  assert.ok(Number.isFinite(c) && c >= 0 && c < 1200);
  // 3/2 stacked 1500 times, 5/4 down 900 times, in cents modulo the octave
  const expected = ((1200 * (1500 * Math.log2(3 / 2) - 900 * Math.log2(5 / 4))) % 1200 + 1200) % 1200;
  near(c, expected, 1e-6);
});

test('the view cannot travel out of reach of the origin', () => {
  const s = sanitizeState({ view: { cx: 99999, cy: -99999, focus: [500, -500, 3] } });
  assert.equal(s.view.cx, 150);
  assert.equal(s.view.cy, -150);
  assert.deepEqual(s.view.focus, [40, -40, 3]);
});

// ── 3D camera ──
import { createCamera, dolly, pan, fly, focalLength, MIN_DISTANCE } from '../src/lattice/camera.js';
import { viewFromState } from '../src/lattice/geometry.js';
import { exportView } from '../src/ui/exporter.js';

const camera0 = () => ({ yaw: -30, pitch: 25, distance: 12, target: { x: 0.3, y: -0.2, z: 0.1 }, focal: focalLength(800, 600, 45), ox: 400, oy: 300 });
const along = (o, r, t) => ({ x: o.x + r.x * t, y: o.y + r.y * t, z: o.z + r.z * t });

test('3D camera: zooming toward the pointer keeps the point under it in place', () => {
  const cam = camera0();
  const c = createCamera(cam);
  const r = c.ray(610, 190);
  const F = c.basis.forward;
  const P = along(c.position, r, cam.distance / (r.x * F.x + r.y * F.y + r.z * F.z)); // on the pivot's depth
  const next = createCamera({ ...cam, ...dolly(cam, 610, 190, 0.7) });
  const q = next.project(P);
  near(q.x, 610, 1e-6);
  near(q.y, 190, 1e-6);
  near(next.distance, 8.4, 1e-9);
  // and back out again
  const back = createCamera({ ...next, ...dolly(next, 610, 190, 1 / 0.7) });
  near(back.distance, 12, 1e-9);
  near(back.project(P).x, 610, 1e-6);
});

test('3D camera: zooming in keeps going, through the block and out the other side', () => {
  let cam = camera0();
  const start = createCamera(cam).position;
  for (let i = 0; i < 120; i++) cam = { ...cam, ...dolly(cam, 400, 300, 0.85) };
  assert.equal(cam.distance, MIN_DISTANCE);
  const end = createCamera(cam);
  const travelled = Math.hypot(end.position.x - start.x, end.position.y - start.y, end.position.z - start.z);
  assert.ok(travelled > 25, `the camera travelled ${travelled.toFixed(1)} units`);
  assert.ok(end.project(camera0().target).behind, 'the original pivot is behind the camera');
});

test('3D camera: panning slides the pivot with the pointer; flying moves camera and pivot together', () => {
  const cam = camera0();
  const moved = createCamera({ ...cam, target: pan(cam, 30, -20) });
  const q = moved.project(cam.target);
  near(q.x, 430, 1e-6);
  near(q.y, 280, 1e-6);
  const flown = createCamera({ ...cam, target: fly(cam, 2, 0, 0) });
  const before = createCamera(cam);
  near(Math.hypot(flown.position.x - before.position.x, flown.position.y - before.position.y, flown.position.z - before.position.z), 2, 1e-9);
  near(flown.distance, cam.distance, 0);
});

test('3D: zooming through the block never makes a note pop in or out', () => {
  const s = defaultState();
  s.view.geometry = 'tetrahedral';
  s.view.layers = 'all';
  // JI labels are long: they used to flip between dots and circles while zooming.
  const bundle = createTuning({ domain: 'ji', axes: ['3/2', '5/4', '7/4'] });
  const base = { width: 1000, height: 700, radius: 3, planeGap: 1, fov: 45 };
  let cam = { yaw: -30, pitch: 25, distance: 40, target: { x: 0, y: 0, z: 0 }, focal: focalLength(1000, 700, 45), ox: 500, oy: 350 };
  let prev = null;
  let labelled = 0, faded = 0;
  for (let step = 0; step < 260; step++) {
    const sc = buildScene(s, bundle, { ...base, ...cam });
    const now = new Map(sc.nodes.map(n => [n.id, n]));
    if (prev) {
      for (const [id, m] of prev) {
        const n = now.get(id);
        if (!n) { assert.ok(m.alpha < 0.02, `${id} vanished while visible (alpha ${m.alpha})`); continue; }
        assert.ok(Math.abs(n.alpha - m.alpha) < 0.12, `${id} alpha jumped ${m.alpha} → ${n.alpha}`);
        assert.ok(Math.abs(n.tone - m.tone) < 0.12, `${id} tone jumped ${m.tone} → ${n.tone}`);
        assert.ok(Math.abs(n.labelAlpha - m.labelAlpha) < 0.25, `${id} label jumped ${m.labelAlpha} → ${n.labelAlpha}`);
        // (a note the camera is about to pass through grows fast, but it has faded out by then)
        if (m.alpha > 0.1) assert.ok(n.r / m.r < 1.2 && m.r / n.r < 1.2, `${id} radius jumped ${m.r} → ${n.r} at alpha ${m.alpha}`);
      }
    }
    labelled = Math.max(labelled, sc.nodes.filter(n => n.labelAlpha > 0.9 && n.alpha > 0.9).length);
    faded = Math.max(faded, sc.nodes.filter(n => n.alpha < 0.5).length);
    prev = now;
    cam = { ...cam, ...dolly(cam, 560, 330, 0.98) };
  }
  assert.ok(labelled > 20, 'on the way in, notes become labelled');
  assert.ok(faded > 3, 'inside the block, the nearest notes fade');
  assert.ok(createCamera(cam).project({ x: 0, y: 0, z: 0 }).behind, 'the camera ends up past the centre of the block');
});

test('3D: the nearest notes fade (unless turned off) and fog keeps the far side readable', () => {
  const s = defaultState();
  s.view.geometry = 'prismatic';
  s.view.layers = 'all';
  const bundle = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
  const view = { width: 800, height: 600, yaw: 90, pitch: 0, radius: 3, distance: 2, target: { x: 0.5, y: 0, z: 0 } };
  const sc = buildScene(s, bundle, view);
  const at = id => sc.nodeIndex.get(id);
  assert.ok(at('-1,0,0').alpha === 0 && at('0,0,0').alpha > 0 && at('0,0,0').alpha < 0.5);
  assert.equal(at('2,0,0').alpha, 1);
  assert.ok(at('3,0,0').tone >= 0.45 && at('3,0,0').tone <= 1);
  assert.ok(!sc.nodeIndex.has('-3,0,0'), 'notes behind the camera are left out');
  s.view.nearFade = 0;
  assert.equal(buildScene(s, bundle, view).nodeIndex.get('-1,0,0').alpha, 1);
});

test('3D custom export shows exactly what its frame covers', () => {
  const s = defaultState();
  s.view.geometry = 'tetrahedral';
  s.view = { ...s.view, yaw: 20, pitch: 35, distance: 9, target: [0.4, -0.3, 0.2], focus: [1, 0, -1] };
  const screen = { width: 1200, height: 800 };
  const frame = { x: 300, y: 60, w: 500, h: 700 };
  const out = { w: 2000, h: 2800 };
  const k = out.w / frame.w;
  const a = createProjector('tetrahedral', viewFromState(s.view, screen.width, screen.height));
  const b = createProjector('tetrahedral', exportView(s, frame, out, screen, 3));
  for (const c of [[0, 0, 0], [2, -1, 1], [-1, 3, -2]]) {
    const p = a.project(c), q = b.project(c);
    near(q.x, (p.x - frame.x) * k, 1e-6);
    near(q.y, (p.y - frame.y) * k, 1e-6);
  }
});

test('3D camera state survives sanitising; yaw wraps instead of clamping', () => {
  const v = sanitizeState({ view: { yaw: 725, distance: 0.01, target: [1, 'x', 3], fov: 400, nearFade: -1, radius: 99, layers: 'nope' } }).view;
  assert.equal(v.yaw, 5);
  assert.equal(v.distance, MIN_DISTANCE);
  assert.deepEqual(v.target, [1, 0, 3]);
  assert.equal(v.fov, 100);
  assert.equal(v.nearFade, 0);
  assert.equal(v.radius, 8);
  assert.equal(v.layers, 'all');
  assert.equal(sanitizeState({}).view.distance, null);
});

test('3D layers vary independently of width and old blocks keep their depth', () => {
  assert.equal(sanitizeState({ view: { radius: 4 } }).view.planes, 4);
  const state = defaultState();
  state.view.geometry = 'prismatic';
  const bundle = createTuning({ domain: 'edo', edo: 12, axes: ['3/2', '5/4', '7/4'] });
  for (const planes of [0, 3]) {
    const scene = buildScene(state, bundle, { width: 800, height: 600, radius: 1, planes });
    assert.equal(scene.nodes.length, 9 * (2 * planes + 1));
    for (const n of scene.nodes) assert.equal(scene.nodeIndex.get(n.id), n);
    assert.equal(scene.nodeIndex.has('0,0,' + (planes + 1)), false);
  }
});

test('3D depth fade enlarges nearby notes and turns the back into dots as the camera rotates', () => {
  const state = defaultState();
  const bundle = createTuning({ domain: 'edo', edo: 22, axes: ['3/2', '5/4', '7/4'] });
  for (const geometry of ['prismatic', 'tetrahedral']) {
    state.view.geometry = geometry;
    const scene = (depthFade, yaw) => {
      state.view.depthFade = depthFade;
      return buildScene(state, bundle, { width: 1280, height: 740, radius: 2, yaw, pitch: 25 });
    };
    const plain = scene(0, -30);
    const medium = scene(0.65, -30);
    const focused = scene(1, -30);
    const visibleLabels = sc => sc.nodes.filter(n => n.labelAlpha > 0.5).length;
    assert.ok(visibleLabels(plain) > visibleLabels(medium));
    assert.ok(visibleLabels(medium) > visibleLabels(focused));
    const sorted = focused.nodes.filter(n => n.pickable).sort((a, b) => a.depth - b.depth);
    const nearest = sorted[0], farthest = sorted.at(-1);
    assert.equal(nearest.labelAlpha, 1);
    assert.ok(nearest.r > plain.nodeIndex.get(nearest.id).r);
    assert.equal(farthest.dot, 1);
    assert.equal(farthest.labelAlpha, 0);
    assert.ok(farthest.r <= farthest.fullR / 4);
    assert.equal(scene(1, 150).nodeIndex.get(nearest.id).labelAlpha, 0);
  }
});

test('depth fade clamps to the slider range and survives sharing', async () => {
  assert.equal(sanitizeState({ view: { depthFade: -1 } }).view.depthFade, 0);
  assert.equal(sanitizeState({ view: { depthFade: 2 } }).view.depthFade, 1);
  const s = defaultState();
  s.view.depthFade = 0.37;
  const saved = await decodeStateFromHash(await encodeStateToHash(s));
  assert.equal(saved.state.view.depthFade, 0.37);
});

test('axis references use 13-limit ratios in the correct register with signed errors', () => {
  for (const cents of [-700, 0, 300, 400, 700, 1000, 1199, 1900]) {
    const choices = jiReferences(cents);
    assert.ok(choices.length > 1);
    assert.equal(new Set(choices.map(c => c.ratio)).size, choices.length);
    for (const { ratio, error } of choices) {
      const r = parseRatio(ratio);
      assert.ok(primeLimitOf(r) <= 13);
      assert.ok(Math.abs(error) <= 50);
      near(error, cents - centsOf(r));
    }
  }
  assert.ok(jiReferences(400).some(c => c.ratio === '16/13'));
  assert.ok(jiReferences(300).some(c => c.ratio === '11/9'));
  assert.ok(jiReferences(1000).some(c => c.ratio === '7/4'));
  assert.equal(jiReferences(-700)[0].ratio, '2/3');
  assert.equal(jiReferences(1900)[0].ratio, '3/1');
});

test('axis reference choices are shared independently of tuning', async () => {
  const state = defaultState();
  state.view.jiRefs = ['700:40/27', '400:16/13', '1000:7/4', '300:7/6'];
  const { state: saved } = await decodeStateFromHash(await encodeStateToHash(state));
  assert.deepEqual(saved.view.jiRefs, state.view.jiRefs);
  assert.deepEqual(saved.tuning, state.tuning);
});
