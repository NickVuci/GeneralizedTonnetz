// Try each selected pitch as a root, comparing pitch classes in the current tuning.
const templates = [
  ['Major', '1/1 5/4 3/2'],
  ['Minor', '1/1 6/5 3/2'],
  ['Dominant seventh', '1/1 5/4 3/2 16/9'],
  ['Harmonic seventh', '1/1 5/4 3/2 7/4'],
  ['Major seventh', '1/1 5/4 3/2 15/8'],
  ['Minor seventh', '1/1 6/5 3/2 9/5'],
];

export function describePickedChord(coords, { tuning, gens }) {
  const notes = coords.map(c => tuning.pitchAt(c, gens));
  const intervals = root => notes.map(note => tuning.sub(note, root));
  const names = new Set();
  let root = notes[0];
  for (const candidate of notes) {
    const keys = new Set(intervals(candidate).map(tuning.key));
    for (const [name, ratios] of templates) {
      try {
        const target = new Set(ratios.split(' ').map(r => tuning.key(tuning.resolveInterval(r))));
        if (target.size !== ratios.split(' ').length || target.size !== keys.size) continue;
        if (![...target].every(key => keys.has(key))) continue;
        if (!names.size) root = candidate;
        names.add(name);
      } catch { /* Some temperaments cannot map every template prime. */ }
    }
  }
  const pitches = notes.length ? [...new Set([tuning.sub(root, root), ...intervals(root)].map(p => tuning.label(p, tuning.defaultLabel)))] : [];
  return { names: [...names], pitches };
}
