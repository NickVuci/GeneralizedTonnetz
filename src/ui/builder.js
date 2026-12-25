import { describePickedChord } from '../overlays/recognizeChord.js';
// Drafts stay outside project history until the musician commits a whole step.
import { coordId } from '../lattice/geometry.js?v=1.3.0';
import { MAX_VOICES, MAX_STEPS, validCoord, MAX_FOCUS } from '../state/schema.js?v=1.3.0';
import { voiceStep } from '../overlays/progression.js';
import { playFrequencies, stopAll } from '../audio/audio.js?v=1.2.0';

export function createBuilder({ store, view, progression, getBundle, toast, clearHover, useShape }) {
  const $ = id => document.getElementById(id);
  const panel = $('builder'), seed = $('shapeSeed');
  let draft = null, editing = false, active = 0, hits = [], hit = 0;
  const empty = () => ({ name: 'Custom', color: '#3d6bff', typeId: null, coords: [], bass: 0, ticks: 4 });
  const resetHits = () => { hits = []; hit = 0; $('nextHit').hidden = true; };
  function close() {
    if (!draft) return;
    draft = null;
    resetHits();
    stopAll();
    panel.hidden = true;
    clearHover();
    view.requestRender();
  }
  function open(existing) {
    progression.stop();
    stopAll();
    clearHover();
    editing = !!existing;
    draft = existing ? structuredClone(existing) : empty();
    active = 0;
    panel.hidden = false;
    $('buildTitle').textContent = editing ? 'Edit chord' : 'Pick chord notes';
    $('commitDraft').textContent = editing ? 'Save step' : progression.action() === 'replace' ? 'Replace' : progression.action() === 'insert' ? 'Insert' : 'Add step';
    seed.replaceChildren(new Option('By hand', ''));
    const scene = view.getScene();
    for (const t of store.get().chords.types) {
      const res = scene?.resolvedChords.get(t.id);
      if (res && !res.error && res.offsets.length <= MAX_VOICES) seed.add(new Option(t.name, t.id));
    }
    render();
  }
  function valid() {
    return draft.coords.length > 0 && draft.coords.every(validCoord) &&
      !getBundle().axes.some((axis, i) => axis.error && draft.coords.some(c => c[i]));
  }
  // Notes sound on their own only with Play on click; the Hear button always plays.
  function hear(single = false, asked = false) {
    const { audio } = store.get();
    if ((!audio.enabled && !asked) || !valid()) return;
    const voiced = voiceStep(draft, getBundle(), audio.baseHz);
    const hz = single ? [getBundle().tuning.frequency(getBundle().tuning.pitchAt(draft.coords[active], getBundle().gens), audio.baseHz)] : voiced.frequencies;
    if (hz.some(f => !Number.isFinite(f) || f < 15 || f > 16000)) return toast('Adjust the 1/1 pitch in Playback → Sound.');
    stopAll();
    playFrequencies(hz, { timbre: audio.timbre });
  }
  function render() {
    if (!draft) return;
    const { tuning, gens } = getBundle();
    const voices = $('voices'), three = view.getScene()?.dims === 3;
    const { names, pitches } = describePickedChord(draft.coords, { tuning, gens });
    const recognition = $('pickedChordName');
    recognition.hidden = pitches.length < 2;
    recognition.textContent = names.length ? names.join(' / ') : 'Custom chord';
    $('usePickedChord').hidden = editing;
    $('usePickedChord').disabled = !valid() || pitches.length < 2 || pitches.join(' ').length > 120;
    voices.replaceChildren();
    draft.coords.forEach((c, i) => {
      const tone = document.createElement('button'), label = document.createElement('b'), detail = document.createElement('small');
      tone.className = 'chip';
      tone.dataset.bass = String(i === draft.bass);
      tone.setAttribute('aria-pressed', String(i === active));
      label.textContent = tuning.label(tuning.pitchAt(c, gens), tuning.defaultLabel);
      detail.textContent = [i === draft.bass ? 'Bass' : 'Note ' + (i + 1), three || c[2] ? 'k ' + c[2] : ''].filter(Boolean).join(' · ');
      tone.title = label.textContent + ' · ' + c.join(', ');
      tone.append(label, detail);
      tone.onclick = () => { active = i; resetHits(); render(); hear(true); reveal(c); };
      voices.append(tone);
    });
    const c = draft.coords[active];
    if (!c) voices.textContent = seed.value ? 'Tap the root to start this shape.' : 'Tap nodes to build a chord. Tap again to remove.';
    else {
      $('location').textContent = c.slice(0, three ? 3 : 2).join(', ');
      const item = voices.children[active];
      if (item.offsetLeft < voices.scrollLeft || item.offsetLeft + item.offsetWidth > voices.scrollLeft + voices.clientWidth)
        voices.scrollLeft = item.offsetLeft - (voices.clientWidth - item.offsetWidth) / 2;
    }
    $('moveNotes').hidden = !c;
    $('makeBass').disabled = $('removeVoice').disabled = !c;
    $('makeBass').setAttribute('aria-pressed', String(!!c && active === draft.bass));
    $('makeBass').textContent = c && active === draft.bass ? 'Bass ✓' : 'Set bass';
    $('hearDraft').disabled = !valid();
    $('commitDraft').disabled = !valid();
    $('nextHit').hidden = hits.length < 2;
    $('nextHit').title = 'Overlapping node ' + (hit + 1) + ' of ' + hits.length + ' · choose next';
    view.requestRender();
  }
  function reveal(c) {
    const scene = view.getScene();
    if (scene?.dims !== 3 || c.some(v => Math.abs(v) > MAX_FOCUS)) return;
    const n = scene.nodeIndex.get(coordId(c));
    // Fly to the note when it is out of view, faded beside the camera, or on a plane drawn faint.
    if (!n || n.alpha < 0.5 || (n.layer && scene.layerMode !== 'all') ||
      n.x < 20 || n.y < 54 || n.x > scene.view.width - 55 || n.y > scene.view.height - 24) view.focusOn(c);
  }
  const indexOf = c => draft.coords.findIndex(q => coordId(q) === coordId(c));
  function remove(i) {
    draft.coords.splice(i, 1);
    if (draft.bass === i) draft.bass = 0;
    else if (draft.bass > i) draft.bass--;
    active = Math.max(0, Math.min(i, draft.coords.length - 1));
    draft.name = 'Custom';
    draft.typeId = null;
    resetHits();
    render();
  }
  function startShape(c) {
    const type = store.get().chords.types.find(t => t.id === seed.value);
    const res = view.getScene()?.resolvedChords.get(seed.value);
    if (!type || !res || res.error) return;
    const coords = res.offsets.map(o => c.map((x, i) => x + (o[i] || 0)));
    if (!coords.every(validCoord)) return toast('Choose a root closer to the origin.');
    Object.assign(draft, { name: type.name, color: type.color, typeId: type.id, coords, bass: 0 });
    active = 0;
    seed.value = '';
    resetHits();
    render();
    hear();
  }
  function pick(x, y) {
    const candidates = view.nodesAt(x, y);
    if (!candidates.length) return;
    const c = candidates[0].c;
    if (seed.value) return startShape(c);
    const i = indexOf(c);
    if (i !== -1) return remove(i);
    if (draft.coords.length >= MAX_VOICES) return toast('Choose up to 16 notes.');
    hits = candidates.map(n => n.c).filter(q => indexOf(q) < 0);
    hit = 0;
    active = draft.coords.push([...c]) - 1;
    draft.name = 'Custom';
    draft.typeId = null;
    render();
    hear(true);
  }
  $('nextHit').onclick = () => {
    hit = (hit + 1) % hits.length;
    draft.coords[active] = [...hits[hit]];
    render();
    hear(true);
  };
  for (const button of panel.querySelectorAll('[data-move]')) {
    button.onclick = () => {
      const dir = Number(button.dataset.move), c = [...draft.coords[active]];
      c[Math.abs(dir) - 1] += Math.sign(dir);
      if (!validCoord(c)) return toast('Reached the lattice limit.');
      if (indexOf(c) >= 0) return toast('That node is already in the chord.');
      draft.coords[active] = c;
      draft.name = 'Custom';
      draft.typeId = null;
      resetHits();
      render();
      hear(true);
      reveal(c);
    };
  }
  seed.onchange = () => {
    if (seed.value && draft.coords.length) startShape(draft.coords[active]);
    else render();
  };
  $('buildClose').onclick = close;
  $('buildClear').onclick = () => { draft = { ...empty(), ticks: draft.ticks }; active = 0; resetHits(); render(); };
  $('makeBass').onclick = () => { draft.bass = active; render(); hear(); };
  $('removeVoice').onclick = () => remove(active);
  $('hearDraft').onclick = () => hear(false, true);
  $('editStep').onclick = () => open(progression.current());
  $('usePickedChord').onclick = () => {
    const picked = describePickedChord(draft.coords, getBundle());
    close();
    useShape(picked);
  };
  $('commitDraft').onclick = () => {
    if (!valid()) return;
    if (!editing && progression.action() !== 'replace' && store.get().progression.steps.length >= MAX_STEPS) return toast('Remove a step before adding another.');
    const step = draft;
    const { names } = describePickedChord(step.coords, getBundle());
    if (!step.typeId && (!editing || step.name === 'Custom') && names.length) step.name = names[0];
    close();
    progression.commitStep(step, editing);
  };
  return { open, pick, close, render, resetHits, current: () => draft, active: () => active };
}
