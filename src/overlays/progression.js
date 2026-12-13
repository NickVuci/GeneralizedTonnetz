// Save the actual vertices. A path retunes with its axes, but survives renaming
// or deleting a custom shape and switching between 2D and 3D.
export function voiceStep(step, { tuning, gens }, baseHz) {
  const pitches = step.coords.map(c => tuning.pitchAt(c, gens));
  const labels = pitches.map(p => tuning.label(p, tuning.defaultLabel));
  const classes = pitches.map(tuning.key);
  const cents = pitches.map(tuning.cents);
  const period = tuning.equaveCents;
  const low = Math.max(1, Math.round(2400 / period));
  const bassHz = baseHz * 2 ** ((cents[step.bass] - low * period) / 1200);
  const upper = cents.map(c => baseHz * 2 ** ((c < cents[0] ? c + period : c) / 1200));
  return { labels, classes, frequencies: [bassHz, ...new Set(upper)] };
}

// Use native scale-degree anchors where XenStudio can express this tuning.
// Continuous generators and very large JI ratios travel as unrounded Hz.
export function xenStudioLink(state, bundle, voices) {
  const { tuning } = bundle;
  const { steps, bpm } = state.progression;
  if (!steps.length) return null;
  if (voices.some(v => v.frequencies.some(hz => !Number.isFinite(hz) || hz < 15 || hz > 16000))) {
    throw Error('Adjust the reference pitch in View to keep notes within 15–16000 Hz.');
  }
  const period = tuning.equave.toFractionString();
  const bounded = s => /^[1-9]\d{0,8}\/[1-9]\d{0,8}$/.test(s);
  const classes = new Set(['1/1', ...voices.flatMap(v => v.classes)]);
  const supported = bounded(period) && tuning.equaveCents >= 1200 * Math.log2(1.01) && tuning.equaveCents <= 7200;
  const exact = tuning.domain === 'ji' && classes.size <= 512 && [...classes].every(bounded);
  const kind = !supported ? 'hz' : tuning.domain === 'edo' ? tuning.edo : exact ? 'ji' : 'hz';
  const rows = steps.map((s, i) => kind === 'hz' ? [s.ticks, ...voices[i].frequencies]
    : [s.ticks, s.bass, ...voices[i].classes]);
  const payload = [2, kind, kind === 'hz' ? '2/1' : period, state.audio.baseHz, bpm, rows];
  const hash = '#tonnetz=' + encodeURIComponent(JSON.stringify(payload));
  if (hash.length > 65536) throw Error('Shorten the progression to fit a XenStudio link.');
  return 'https://nickvuci.github.io/XenCore/workstation/?from=tonnetz-v2' + hash;
}

// Keep existing module consumers working across the product rename.
export { xenStudioLink as xenRollLink };
