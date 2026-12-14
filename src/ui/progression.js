import { suggestSteps } from '../overlays/ideas.js';
import { MAX_STEPS, MAX_VOICES, validCoord } from '../state/schema.js?v=1.3.0';
import { coordId } from '../lattice/geometry.js?v=1.3.0';
import { voiceStep, xenStudioLink } from '../overlays/progression.js?v=1.2.1';
import { previewSequence, playFrequencies, stopAll } from '../audio/audio.js?v=1.2.0';

export function createProgression({ store, view, getBundle, toast, undoToast, activate, redraw }) {
  const $ = id => document.getElementById(id);
  const seq = () => store.get().progression;
  const list = $('seqList'), bass = $('seqBass'), beats = $('seqBeats');
  const tempo = $('seqTempo'), open = $('seqOpen'), preview = $('seqPreview');
  let selected = seq().steps.length - 1, voices = [], cancel = null;
  let mode = '', loop = false, idea = null, showingIdea = false, lastSteps;
  const stepAtCursor = () => seq().steps[selected];
  const current = () => showingIdea && idea ? idea.step : stepAtCursor();
  const full = () => seq().steps.length >= MAX_STEPS;
  const panel = $('ideaPanel'), ideas = $('ideaList'), add = $('addIdea');
  const loopButton = $('seqLoop');
  const playLabel = 'Play';
  const change = fn => store.update(s => fn(s.progression));
  for (let i = 1; i <= 16; i++) beats.add(new Option(String(i / 2), String(i)));

  function stop() {
    cancel?.();
    cancel = null;
    preview.textContent = playLabel;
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
    const step = stepAtCursor();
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
  // Bring distant chords back into view only on explicit selection. Rapid
  // tapping on the lattice should never move it under the musician's finger.
  function locate(step) {
    const scene = view.getScene();
    if (!scene || !step) return;
    const { width, height } = scene.view;
    const offscreen = step.coords.some(c => {
      const p = scene.projector.project(c);
      // In 3D a note behind the camera or faded out beside it is not in view either.
      const faded = scene.dims === 3 && !(scene.nodeIndex.get(coordId(c))?.alpha >= 0.5);
      return p.behind || faded || p.x < 24 || p.x > width - 45 || p.y < 52 || p.y > height - 74;
    });
    if (scene.dims === 3) {
      const focus = store.get().view.focus;
      const root = step.coords[0];
      const k = scene.layerMode === 'solo' ? step.coords[step.bass][2] : root[2];
      if (offscreen || k !== focus[2] || step.coords.some(c =>
        c.some((v, i) => Math.abs(v - focus[i]) > scene.view.radius))) {
        view.focusOn([root[0], root[1], k]);
      }
    } else if (offscreen) {
      const points = step.coords.map(c => scene.projector.toLayout(...c));
      store.update(s => {
        s.view.cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
        s.view.cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
      }, { source: 'view' });
    }
  }

  function controls() {
    const trying = !panel.hidden, empty = !stepAtCursor();
    $('seqActions').hidden = trying || !!mode || empty;
    $('seqPrompt').hidden = !mode;
    $('seqEdit').hidden = trying || empty;
    $('seqIdeas').setAttribute('aria-expanded', trying);
    $('seqInsert').disabled = $('seqRepeat').disabled = empty || full();
    $('seqReplace').disabled = empty;
    $('seqClear').disabled = empty;
    if (mode) {
      const action = mode === 'insert' ? 'Insert after' : 'Replace';
      $('seqPrompt').firstElementChild.textContent = action + ' step ' + (selected + 1) + ' · Tap a shape or Build';
    }
    redraw();
  }
  function cancelAction() {
    if (!mode && panel.hidden && !cancel) return false;
    stop();
    mode = '';
    panel.hidden = true;
    showingIdea = false;
    idea = null;
    controls();
    return true;
  }
  function arm(action) {
    cancelAction();
    mode = action;
    controls();
  }
  function tryIdea(option, button) {
    stop();
    idea = option;
    showingIdea = true;
    for (const el of ideas.children) el.setAttribute('aria-pressed', el === button);
    add.disabled = full();
    add.textContent = full() ? 'Full' : stepAtCursor() ? 'Add after ' + (selected + 1) : 'Add step';
    locate(idea.step);
    redraw();
    const audio = store.get().audio;
    if (!audio.enabled || (stepAtCursor() && preview.disabled)) return;
    const rows = [voices[selected], idea.voice].filter(Boolean).map(v => ({ frequencies: v.frequencies, ticks: 2 }));
    cancel = previewSequence(rows, seq().bpm, audio.timbre, i => {
      showingIdea = i === rows.length - 1;
      redraw();
    }, () => { cancel = null; showingIdea = true; redraw(); });
  }
  function showIdeas(starters = false) {
    cancelAction();
    const scene = view.getScene();
    if (!scene) return;
    const options = suggestSteps(store.get(), getBundle(), scene, stepAtCursor());
    if (!options.length && !starters) return toast('No nearby shapes. Try Build or adjust the scale.');
    panel.hidden = false;
    $('closeIdeas').hidden = starters;
    add.hidden = !options.length;
    controls();
    $('ideaTitle').textContent = stepAtCursor() ? 'Try after step ' + (selected + 1) : 'Try a starting chord';
    add.textContent = 'Add';
    add.disabled = true;
    ideas.replaceChildren();
    for (const option of options) {
      const button = document.createElement('button');
      button.className = 'chip';
      button.style.setProperty('--step', option.step.color);
      const title = document.createElement('strong'), info = document.createElement('small');
      title.textContent = option.step.name + '  ' + option.voice.labels.join(' ');
      info.textContent = stepAtCursor() ? option.shared + ' shared' : 'Bass ' + option.voice.labels[option.step.bass];
      if (option.outside) info.textContent += ' · ' + option.outside + ' outside scale';
      button.append(title, info);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => tryIdea(option, button);
      ideas.append(button);
    }
    if (!options.length) {
      $('ideaTitle').textContent = 'No matching shapes';
      ideas.textContent = 'Use Build to pick notes or adjust the scale.';
    }
    ideas.scrollLeft = 0;
  }
  $('seqIdeas').onclick = () => showIdeas();
  // Resolve starting shapes against the newly rendered tuning and geometry.
  function offerStarters() {
    if (seq().composing && !seq().steps.length && panel.hidden) showIdeas(true);
  }
  $('closeIdeas').onclick = $('seqCancel').onclick = cancelAction;
  function escape() {
    const handled = cancelAction();
    if (!seq().steps.length && seq().composing) offerStarters();
    return handled;
  }
  add.onclick = () => {
    if (!idea || full()) return;
    const step = idea.step;
    commitStep(step, false, 'insert');
    if (!full()) showIdeas();
  };
  $('seqInsert').onclick = () => arm('insert');
  $('seqReplace').onclick = () => arm('replace');
  $('seqRepeat').onclick = () => commitStep(structuredClone(stepAtCursor()), false, 'insert');
  loopButton.onclick = () => {
    loop = !loop;
    loopButton.setAttribute('aria-pressed', loop);
  };

  function message(text) {
    $('seqMessage').textContent = text;
    $('seqMessage').hidden = !text;
  }
  function render() {
    stop();
    const { composing, steps, bpm } = seq();
    if (!panel.hidden || !composing || (mode && JSON.stringify(lastSteps) !== JSON.stringify(steps))) cancelAction();
    lastSteps = steps;
    $('seqLength').textContent = steps.reduce((sum, step) => sum + step.ticks, 0) / 2 + ' ♩';
    $('compose').setAttribute('aria-pressed', composing);
    $('seqCount').textContent = steps.length || '';
    $('progression').hidden = !composing;
    if (!composing) return;
    const state = store.get(), bundle = getBundle();
    voices = steps.map(s => voiceStep(s, bundle, state.audio.baseHz));
    const empty = !steps.length;
    list.replaceChildren();
    if (empty) {
      selected = -1;
      const hint = document.createElement('span');
      hint.textContent = 'Tap a shape to add it, or try a chord below.';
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
      button.onclick = () => { cancelAction(); select(i); locate(stepAtCursor()); audition(); };
      list.append(button);
    });
    for (const el of $('seqEdit').querySelectorAll('button, select')) el.disabled = empty;
    if (empty) {
      bass.replaceChildren(new Option('–'));
      beats.value = '4';
    }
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
        open.href = xenStudioLink(state, bundle, voices);
      }
      catch (e) { message(e.message); }
    }
    open.setAttribute('aria-disabled', !open.hasAttribute('href'));
    controls();
  }

  function commitStep(step, editing, action = mode) {
    if (!step || !step.coords.length || step.coords.length > MAX_VOICES) return toast('Choose a chord with up to 16 notes.');
    if (!step.coords.every(validCoord)) return toast('Choose a chord closer to the origin.');
    const replace = editing || (action === 'replace' && !!stepAtCursor());
    if (!replace && full()) return toast('128 chords reached. Remove a step to add another.');
    if (replace) step.ticks = stepAtCursor().ticks;
    activate();
    cancelAction();
    if (!replace) selected = action === 'insert' ? selected + 1 : seq().steps.length;
    change(p => {
      p.composing = true;
      p.steps.splice(selected, replace ? 1 : 0, step);
    });
    audition();
  }
  function append(type, coords) {
    commitStep({ name: type.name, color: type.color, coords, bass: 0, ticks: 4 }, false);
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
    if (cancel && panel.hidden) return stop();
    cancelAction();
    const rows = voices.map((v, i) => ({ frequencies: v.frequencies, ticks: seq().steps[i].ticks }));
    cancel = previewSequence(rows, seq().bpm, store.get().audio.timbre, select, stop, () => loop);
    if (cancel) preview.textContent = 'Stop';
    else toast('Audio unavailable');
  };
  open.onclick = stop;
  window.addEventListener('pagehide', stop);
  return { append, commitStep, render, stop, current, offerStarters, cancelAction: escape, action: () => mode };
}
