// Try shapes that share a vertex with the selected chord. Compare pitches
// in the active tuning, so equivalent lattice locations count only once.
import { voiceStep } from './progression.js';
import { MAX_VOICES, validCoord } from '../state/schema.js?v=1.3.0';

export function suggestSteps(state, bundle, scene, source) {
  const { dims, resolvedChords, scale } = scene;
  const base = state.audio.baseHz;
  const before = source && voiceStep(source, bundle, base);
  const previous = new Set(before?.classes);
  const signature = keys => JSON.stringify([...new Set(keys)].sort());
  const seen = new Set([signature(previous)]);
  const results = [];
  const start = dims === 3 ? state.view.focus : [0, 0, 0];
  const anchors = source ? source.coords : [start];
  const types = state.chords.types.map(t => ({ ...t, offsets: resolvedChords.get(t.id)?.offsets }));
  if (source) {
    const offsets = anchors.map(c => c.map((v, i) => v - anchors[0][i]));
    types.unshift({ ...source, offsets });
  }
  const candidates = [];
  for (const type of types) {
    const { offsets } = type;
    if (!offsets?.length || offsets.length > MAX_VOICES || resolvedChords.get(type.id)?.error) continue;
    const roots = new Map();
    for (const anchor of anchors) {
      for (const offset of source ? offsets : [[0, 0, 0]]) {
        const root = anchor.map((v, i) => v - offset[i]);
        roots.set(root.join(), root);
      }
    }
    for (const root of roots.values()) {
      const coords = offsets.map(o => root.map((v, i) => v + o[i]));
      if (!coords.every(validCoord) || (dims === 2 && coords.some(c => c[2]))) continue;
      if (bundle.axes.some((a, i) => a.error && coords.some(c => c[i]))) continue;
      const distance = root.reduce((d, v, i) => d + Math.abs(v - anchors[0][i]), 0);
      candidates.push({ name: type.name, color: type.color, typeId: type.typeId ?? type.id ?? null, coords, bass: type.bass ?? 0, distance });
    }
  }
  // Bound pitch calculations for setups with many large custom shapes.
  candidates.sort((a, b) => a.distance - b.distance);
  for (const { distance, ...shape } of candidates.slice(0, 512)) {
    const step = { ...shape, ticks: source?.ticks ?? 4 };
    const voice = voiceStep(step, bundle, base);
    const keys = new Set(voice.classes);
    const key = signature(keys);
    if (seen.has(key) || keys.size < 2) continue;
    if (voice.frequencies.some(f => !Number.isFinite(f) || f < 15 || f > 16000)) continue;
    const outside = scale.keys ? [...keys].filter(k => !scale.keys.has(k)).length : 0;
    if (outside && state.scale.display === 'hide') continue;
    seen.add(key);
    const shared = [...keys].filter(k => previous.has(k)).length;
    const sizeDiff = Math.abs(keys.size - (previous.size || (dims === 3 ? 4 : 3)));
    results.push({ step, voice, shared, outside, sizeDiff, distance });
  }
  return results.sort((a, b) => a.outside - b.outside || b.shared - a.shared ||
    a.sizeDiff - b.sizeDiff || a.distance - b.distance).slice(0, 12);
}
