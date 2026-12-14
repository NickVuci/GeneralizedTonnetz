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
    $('playBtn').classList.remove('is-playing');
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
    $('seqActions').hidden = trying || !!mode;
    $('seqPrompt').hidden = !mode;
    $('seqEdit').hidden = trying;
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
  $('closeIdeas').onclick = $('seqCancel').onclick = cancelAction;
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
    const { steps, bpm } = seq();
    if (!panel.hidden || (mode && JSON.stringify(lastSteps) !== JSON.stringify(steps))) cancelAction();
    lastSteps = steps;
    $('seqLength').textContent = steps.reduce((sum, step) => sum + step.ticks, 0) / 2 + ' ♩';
    const state = store.get(), bundle = getBundle();
    voices = steps.map(s => voiceStep(s, bundle, state.audio.baseHz));
    const empty = !steps.length;
    $('progression').classList.toggle('is-empty', empty);
    list.replaceChildren();
    if (empty) {
      selected = -1;
      const hint = document.createElement('span');
      hint.textContent = 'Tap a shape on the lattice to start a progression.';
      list.append(hint);
    }
    steps.forEach((s, i) => {
      const button = document.createElement('button');
      button.className = 'chip';
      button.style.setProperty('--step', s.color);
      button.style.setProperty('--beats', s.ticks / 2);
      // Just the notes, in the chord's overlay colour: the bass first and bold, then the rest.
      const labels = voices[i].labels;
      const bassNote = document.createElement('b');
      bassNote.textContent = labels[s.bass];
      const rest = labels.filter((_, k) => k !== s.bass);
      button.append(bassNote, ...(rest.length ? [' ' + rest.join(' ')] : []));
      button.title = `${i + 1} · ${s.name} · bass ${labels[s.bass]} · ${s.ticks / 2} ♩`;
      button.setAttribute('aria-label', `Step ${button.title}`);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => selectStep(i);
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
    change(p => { p.steps.splice(selected, replace ? 1 : 0, step); });
    audition();
  }
  function append(type, coords) {
    commitStep({ name: type.name, color: type.color, typeId: type.id, coords, bass: 0, ticks: 4 }, false);
  }
  // Remove steps by index (a chord tapped off the lattice); the selection stays put where it can.
  function removeSteps(indices) {
    const gone = new Set(indices);
    if (!gone.size) return;
    cancelAction();
    const before = [...gone].filter(i => i < selected).length;
    selected = gone.has(selected) ? Math.max(0, selected - before - 1) : selected - before;
    change(p => { p.steps = p.steps.filter((_, i) => !gone.has(i)); });
  }
  function moveStep(from, to) {
    if (from === to) return;
    selected = to;
    change(p => p.steps.splice(to, 0, ...p.steps.splice(from, 1)));
  }
  // Select a step from the track or the lattice: show it, then hear it.
  function selectStep(i) {
    if (!seq().steps[i]) return;
    cancelAction();
    select(i);
    locate(stepAtCursor());
    audition();
  }
  $('seqLeft').onclick = () => moveStep(selected, selected - 1);
  $('seqRight').onclick = () => moveStep(selected, selected + 1);

  // Drag a step along the track to reorder it. With a mouse or pen the drag
  // starts after a few pixels; on touch it needs a short hold, so a swipe
  // still scrolls the track.
  let drag = null, swallowClick = false;
  const chips = () => [...list.querySelectorAll('.chip')];
  function beginDrag() {
    if (!drag) return;
    clearTimeout(drag.timer);
    const all = chips();
    const box = list.getBoundingClientRect();
    drag.active = true;
    drag.mids = all.map(el => { const r = el.getBoundingClientRect(); return r.left - box.left + list.scrollLeft + r.width / 2; });
    drag.shift = drag.chip.getBoundingClientRect().width + (parseFloat(getComputedStyle(list).columnGap) || 0);
    drag.chip.classList.add('is-dragging');
    list.classList.add('is-sorting');
    try { drag.chip.setPointerCapture(drag.id); } catch { /* pointer already gone */ }
    navigator.vibrate?.(8);
  }
  function dragTo(clientX) {
    const box = list.getBoundingClientRect();
    if (clientX < box.left + 32) list.scrollLeft -= 10;
    else if (clientX > box.right - 32) list.scrollLeft += 10;
    const dx = clientX - drag.x0 + list.scrollLeft - drag.scroll;
    const mid = drag.mids[drag.from] + dx;
    let to = drag.from;
    while (to < drag.mids.length - 1 && mid > drag.mids[to + 1]) to++;
    while (to > 0 && mid < drag.mids[to - 1]) to--;
    drag.to = to;
    chips().forEach((el, k) => {
      if (el === drag.chip) el.style.transform = `translateX(${dx}px)`;
      else if (k > drag.from && k <= to) el.style.transform = `translateX(${-drag.shift}px)`;
      else if (k < drag.from && k >= to) el.style.transform = `translateX(${drag.shift}px)`;
      else el.style.transform = '';
    });
  }
  function endDrag(commit) {
    if (!drag) return;
    clearTimeout(drag.timer);
    const { active, from, to } = drag;
    drag = null;
    if (!active) return;
    swallowClick = true;
    setTimeout(() => { swallowClick = false; }, 0);
    for (const el of chips()) { el.style.transform = ''; el.classList.remove('is-dragging'); }
    list.classList.remove('is-sorting');
    if (commit && from !== to) { cancelAction(); moveStep(from, to); }
  }
  list.addEventListener('pointerdown', e => {
    const chip = e.target.closest('.chip');
    if (!chip || e.button > 0 || drag) return;
    const touch = e.pointerType === 'touch';
    drag = { chip, id: e.pointerId, from: chips().indexOf(chip), to: -1, x0: e.clientX, scroll: list.scrollLeft, touch, active: false };
    drag.to = drag.from;
    if (touch) drag.timer = setTimeout(beginDrag, 300);
  });
  list.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.active) {
      if (Math.abs(e.clientX - drag.x0) < 6) return;
      if (drag.touch) { endDrag(false); return; } // a swipe: let the track scroll
      beginDrag();
    }
    e.preventDefault();
    dragTo(e.clientX);
  });
  list.addEventListener('pointerup', e => { if (drag?.id === e.pointerId) endDrag(true); });
  list.addEventListener('pointercancel', e => { if (drag?.id === e.pointerId) endDrag(false); });
  list.addEventListener('touchmove', e => { if (drag?.active) e.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', e => { if (e.target.closest('.chip')) e.preventDefault(); });
  list.addEventListener('click', e => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); } }, true);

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
    // The Playback menu button stays lit while the progression plays, so it can be found to stop it.
    if (cancel) { preview.textContent = 'Stop'; $('playBtn').classList.add('is-playing'); }
    else toast('Audio unavailable');
  };
  open.onclick = stop;
  window.addEventListener('pagehide', stop);
  return {
    append, commitStep, removeSteps, render, stop, current, selectStep, cancelAction, action: () => mode,
    // The selected step; while an idea is tried, none (-1).
    selectedIndex: () => (showingIdea && idea ? -1 : stepAtCursor() ? selected : null),
  };
}
