// Web Audio engine in the shared nv-audio shape: lazy AudioContext on the first
// gesture, PeriodicWave timbres from harmonic tables (so JI intervals beat and
// lock audibly), ramped envelopes, master gain → lowpass → destination.
// Frequencies are computed from the tuning at playback time.

const TIMBRES = {
  mellow: [1, 0.5, 0.33, 0.18, 0.1, 0.06, 0.04, 0.02],
  bright: [1, 0.7, 0.55, 0.45, 0.35, 0.28, 0.22, 0.18, 0.14, 0.11],
  organ: [1, 0.8, 0.1, 0.5, 0.05, 0.3, 0.02, 0.2],
  sine: [1],
};

let ctx = null;
let master = null;
const waves = new Map();
const voices = new Set();

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6000;
    const comp = ctx.createDynamicsCompressor();
    master.connect(lp).connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function waveFor(name) {
  if (!waves.has(name)) {
    const amps = TIMBRES[name] || TIMBRES.mellow;
    const real = new Float32Array(amps.length + 1);
    const imag = new Float32Array(amps.length + 1);
    amps.forEach((a, k) => { imag[k + 1] = a; });
    waves.set(name, ctx.createPeriodicWave(real, imag));
  }
  return waves.get(name);
}

/** Play frequencies together. Per-voice peak scales down with chord size so it never clips. */
export function playFrequencies(freqs, { duration = 0.9, timbre = 'mellow' } = {}) {
  if (!freqs.length || !ensureContext()) return;
  const now = ctx.currentTime;
  const peak = Math.min(0.32, 0.6 / Math.sqrt(freqs.length + 1));
  for (const f of freqs) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(waveFor(timbre));
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.015);
    g.gain.exponentialRampToValueAtTime(peak * 0.6, now + 0.2);
    g.gain.setValueAtTime(peak * 0.6, now + duration);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.35);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.4);
    const v = { osc, g };
    voices.add(v);
    osc.onended = () => voices.delete(v);
  }
}

export function stopAll() {
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const v of voices) {
    v.g.gain.cancelScheduledValues(now);
    v.g.gain.setValueAtTime(v.g.gain.value, now);
    v.g.gain.linearRampToValueAtTime(0, now + 0.05);
    v.osc.stop(now + 0.06);
  }
  voices.clear();
}

export const TIMBRE_NAMES = Object.keys(TIMBRES);
