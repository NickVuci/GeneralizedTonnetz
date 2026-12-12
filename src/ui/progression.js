import { MAX_STEPS, MAX_VOICES, validCoord } from '../state/schema.js';
import { voiceStep, xenRollLink } from '../overlays/progression.js';
import { previewSequence, playFrequencies, stopAll } from '../audio/audio.js';

export function createProgression({ store, getBundle, toast, undoToast, activate, redraw }) {
  const $ = id => document.getElementById(id);
  const seq = () => store.get().progression;
  const list = $('seqList'), bass = $('seqBass'), beats = $('seqBeats');
  const tempo = $('seqTempo'), open = $('seqOpen'), preview = $('seqPreview');
  let selected = seq().steps.length - 1, voices = [], cancel = null;
  const current = () => seq().steps[selected];
  const change = fn => store.update(s => fn(s.progression));
  for (let i = 1; i <= 16; i++) beats.add(new Option(String(i / 2), String(i)));

  function stop() {
    cancel?.();
    cancel = null;
    preview.textContent = 'Preview';
  }
  function audition() {
    const audio = store.get().audio;
    if (preview.disabled || !current()) return;
    stopAll();
    playFrequencies(voices[selected].frequencies, { timbre: audio.timbre });
  }
  function select(i) {
    list.children[selected]?.setAttribute('aria-pressed', 'false');
    selected = i;
    const item = list.children[i];
    const step = current();
    if (!step) return;
    item.setAttribute('aria-pressed', 'true');
    item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    bass.replaceChildren(...voices[i].labels.map((p, k) => new Option(p, String(k))));
    bass.value = step.bass;
    beats.value = step.ticks;
    $('seqLeft').disabled = i === 0;
    $('seqRight').disabled = i === voices.length - 1;
    redraw();
  }
  function message(text) {
    $('seqMessage').textContent = text;
    $('seqMessage').hidden = !text;
  }
  function render() {
    stop();
    const { composing, steps, bpm } = seq();
    $('compose').setAttribute('aria-pressed', composing);
    $('seqCount').textContent = steps.length || '';
    $('progression').hidden = !composing;
    if (!composing) return;
    const state = store.get(), bundle = getBundle();
    voices = steps.map(s => voiceStep(s, bundle, state.audio.baseHz));
    const empty = !steps.length;
    list.replaceChildren();
    if (empty) {
      const hint = document.createElement('span');
      hint.textContent = 'Tap shapes in order. Tap the same shape again to repeat it.';
      list.append(hint);
    }
    steps.forEach((s, i) => {
      const button = document.createElement('button');
      button.className = 'chip';
      button.style.setProperty('--step', s.color);
      const labels = voices[i].labels;
      const title = document.createElement('strong'), info = document.createElement('small');
      title.textContent = (i + 1) + ' · ' + s.name + '  ' + labels.join(' ');
      info.textContent = 'Bass ' + labels[s.bass] + ' · ' + s.ticks / 2 + ' ♩';
      button.title = title.textContent + ' · ' + info.textContent;
      button.append(title, info);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => { stop(); select(i); audition(); };
      list.append(button);
    });
    for (const el of $('seqEdit').querySelectorAll('button, select')) el.disabled = empty;
    if (empty) {
      bass.replaceChildren(new Option('–'));
      beats.value = '4';
    }
    $('seqClear').disabled = empty;
    const invalidAxis = bundle.axes.some((a, k) => a.error && steps.some(s => s.coords.some(c => c[k])));
    preview.disabled = empty || !state.audio.enabled || invalidAxis;
    preview.title = state.audio.enabled ? 'Play from the beginning' : 'Enable sound in View to preview';
    tempo.value = bpm;
    open.removeAttribute('href');
    message('');
    if (!empty) {
      select(Math.max(0, Math.min(steps.length - 1, selected)));
      try {
        if (invalidAxis) throw Error('Fix the highlighted axis to play this progression.');
        open.href = xenRollLink(state, bundle, voices);
      }
      catch (e) { message(e.message); }
    }
    open.setAttribute('aria-disabled', !open.hasAttribute('href'));
  }

  function commitStep(step, replace) {
    activate();
    if (!replace) selected = seq().steps.length;
    change(p => { p.composing = true; p.steps[selected] = step; });
    audition();
  }
  function append(type, coords) {
    if (seq().steps.length >= MAX_STEPS) return toast('128 chords reached. Remove a step to add another.');
    if (coords.length > MAX_VOICES) return toast('Choose a chord with up to 16 notes.');
    if (!coords.every(validCoord)) return toast('Choose a chord closer to the origin.');
    selected = seq().steps.length;
    change(p => p.steps.push({ name: type.name, color: type.color, coords, bass: 0, ticks: 4 }));
    audition();
  }
  function move(by) {
    const from = selected;
    selected += by;
    change(p => p.steps.splice(selected, 0, ...p.steps.splice(from, 1)));
  }
  $('compose').onclick = () => {
    activate();
    change(p => { p.composing = !p.composing; });
  };
  $('seqLeft').onclick = () => move(-1);
  $('seqRight').onclick = () => move(1);
  $('seqDelete').onclick = () => change(p => p.steps.splice(selected, 1));
  $('seqClear').onclick = () => {
    change(p => { p.steps = []; });
    undoToast('Progression cleared');
  };
  bass.onchange = () => { change(p => { p.steps[selected].bass = Number(bass.value); }); audition(); };
  beats.onchange = () => change(p => { p.steps[selected].ticks = Number(beats.value); });
  tempo.onchange = () => {
    if (!tempo.validity.valid) { tempo.value = seq().bpm; toast('Use 30–300 whole BPM'); return; }
    change(p => { p.bpm = Number(tempo.value); });
  };
  preview.onclick = () => {
    if (cancel) return stop();
    const rows = voices.map((v, i) => ({ frequencies: v.frequencies, ticks: seq().steps[i].ticks }));
    cancel = previewSequence(rows, seq().bpm, store.get().audio.timbre, select, stop);
    if (cancel) preview.textContent = 'Stop';
    else toast('Audio unavailable');
  };
  open.onclick = stop;
  window.addEventListener('pagehide', stop);
  return { append, commitStep, render, stop, current };
}
