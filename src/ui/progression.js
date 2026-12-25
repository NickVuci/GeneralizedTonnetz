import { MAX_STEPS, MAX_VOICES, validCoord } from '../state/schema.js?v=1.3.0';
import { coordId } from '../lattice/geometry.js?v=1.3.0';
import { voiceStep, xenStudioLink } from '../overlays/progression.js?v=1.2.1';
import { previewSequence, playFrequencies, stopAll } from '../audio/audio.js?v=1.2.0';

export function createProgression({ store, view, getBundle, toast, undoToast, activate, redraw }) {
  const $ = id => document.getElementById(id);
  const seq = () => store.get().progression;
  const list = $('seqList');
  const tempo = $('seqTempo'), open = $('seqOpen'), preview = $('seqPreview');
  let selected = -1, playing = -1, voices = [], cancel = null;
  let mode = '', loop = false, lastSteps;
  const stepAtCursor = () => seq().steps[selected];
  const full = () => seq().steps.length >= MAX_STEPS;
  const loopButton = $('seqLoop');
  const change = fn => store.update(s => fn(s.progression), { source: 'progression' });

  // The Playback tab is marked while the progression plays, so it can be found to stop it.
  function showPlaying(on) {
    $('seqPlayLabel').textContent = on ? 'Stop' : 'Play';
    for (const el of [preview, $('playbackTab')]) el.classList[on ? 'add' : 'remove']('is-playing');
  }
  function stop() {
    cancel?.();
    cancel = null;
    showPlaying(false);
    if (playing !== -1) {
      list.children[playing]?.classList.remove('is-playing-step');
      playing = -1;
      redraw();
    }
  }
  function audition(i = selected) {
    const audio = store.get().audio;
    // Hearing a chord as it is placed or selected follows Play on click. Playback does not.
    if (!audio.enabled || preview.disabled || !voices[i]) return;
    stopAll();
    playFrequencies(voices[i].frequencies, { timbre: audio.timbre });
  }
  function select(i) {
    list.children[selected]?.setAttribute('aria-pressed', 'false');
    selected = seq().steps[i] ? i : -1;
    const item = list.children[selected];
    if (item) {
      item.setAttribute('aria-pressed', 'true');
      item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    controls();
  }
  // The playhead is not an editing selection and must never open the action row.
  function highlight(i) {
    list.children[playing]?.classList.remove('is-playing-step');
    playing = i;
    const item = list.children[i];
    item?.classList.add('is-playing-step');
    item?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    redraw();
  }
  function deselect() {
    if (selected === -1) return false;
    cancelAction();
    select(-1);
    return true;
  }
  // Bring distant chords back into view only on explicit selection. Rapid
  // tapping on the lattice should never move it under the musician's finger.
  function locate(step) {
    const scene = view.getScene();
    if (!scene || !step) return;
    const { width, height } = scene.view;
    // The attached action row makes the bottom controls taller than the old strip.
    const stageTop = $('stage').getBoundingClientRect().top;
    const dockTop = $('dock').getBoundingClientRect().top - stageTop;
    const visibleBottom = dockTop > 0 ? Math.min(height - 74, dockTop - 12) : height - 74;
    const offscreen = step.coords.some(c => {
      const p = scene.projector.project(c);
      // In 3D a note behind the camera or faded out beside it is not in view either.
      const faded = scene.dims === 3 && !(scene.nodeIndex.get(coordId(c))?.alpha >= 0.5);
      return p.behind || faded || p.x < 24 || p.x > width - 45 || p.y < 52 || p.y > visibleBottom;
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
    const empty = !stepAtCursor();
    $('stepTools').hidden = empty;
    $('seqLeft').disabled = empty || selected === 0;
    $('seqRight').disabled = empty || selected === seq().steps.length - 1;
    $('seqPrompt').hidden = !mode;
    $('seqInsert').disabled = $('seqRepeat').disabled = empty || full();
    $('seqReplace').disabled = empty;
    $('seqClear').disabled = !seq().steps.length;
    $('editStep').disabled = $('seqDelete').disabled = $('stepMore').disabled = empty;
    $('seqInsert').setAttribute('aria-pressed', String(mode === 'insert'));
    $('seqReplace').setAttribute('aria-pressed', String(mode === 'replace'));
    if (mode) {
      const action = mode === 'insert' ? 'Insert after' : 'Replace';
      $('seqPrompt').firstElementChild.textContent = action + ' step ' + (selected + 1) + ' · Tap a shape or pick notes from New chord';
    }
    redraw();
  }
  function cancelAction() {
    if (!mode && !cancel) return false;
    stop();
    mode = '';
    controls();
    return true;
  }
  function arm(action) {
    if (!stepAtCursor()) return;
    cancelAction();
    activate();
    mode = action;
    controls();
  }
  $('seqCancel').onclick = cancelAction;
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
  function render(meta = {}) {
    stop();
    const { steps, bpm } = seq();
    const changed = JSON.stringify(lastSteps) !== JSON.stringify(steps);
    if (mode && changed) cancelAction();
    // Imported/undone/external edits must not leave a stale index targeting
    // a different chord. Edits made here explicitly maintain their selection.
    if (meta.replaced || (meta.source !== 'progression' && changed)) selected = -1;
    lastSteps = steps;
    $('seqLength').textContent = steps.reduce((sum, step) => sum + step.ticks, 0) / 2 + ' ♩';
    const state = store.get(), bundle = getBundle();
    voices = steps.map(s => voiceStep(s, bundle, state.audio.baseHz));
    const empty = !steps.length;
    $('progression').hidden = empty;
    list.replaceChildren();
    if (!steps[selected]) selected = -1;
    steps.forEach((s, i) => {
      const button = document.createElement('button');
      button.className = 'chip';
      button.style.setProperty('--step', s.color);
      // Just the notes, in the chord's overlay colour: the bass first and bold, then the rest.
      const labels = voices[i].labels;
      const bassNote = document.createElement('b');
      bassNote.textContent = labels[s.bass];
      const rest = labels.filter((_, k) => k !== s.bass);
      button.append(bassNote, ...(rest.length ? [' ' + rest.join(' ')] : []));
      button.title = `${i + 1} · ${s.name} · ${labels.join(' ')}`;
      button.setAttribute('aria-label', `Step ${button.title}`);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => selectStep(i, { toggle: true });
      list.append(button);
    });
    const invalidAxis = bundle.axes.some((a, k) => a.error && steps.some(s => s.coords.some(c => c[k])));
    preview.disabled = empty || invalidAxis;
    preview.title = 'Play from the beginning';
    tempo.value = bpm;
    open.removeAttribute('href');
    message('');
    if (!empty) {
      select(selected);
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
    if (editing && !stepAtCursor()) return toast('Select a chord to edit.');
    const replace = editing || (action === 'replace' && !!stepAtCursor());
    const insert = action === 'insert' && !!stepAtCursor();
    if (!replace && full()) return toast('128 chords reached. Remove a step to add another.');
    if (replace) step.ticks = stepAtCursor().ticks;
    const index = replace ? selected : insert ? selected + 1 : seq().steps.length;
    activate();
    cancelAction();
    // Ordinary placement adds and auditions the chord without selecting it.
    selected = replace || insert ? index : -1;
    change(p => { p.steps.splice(index, replace ? 1 : 0, step); });
    audition(index);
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
    selected = gone.has(selected) ? -1 : selected - before;
    change(p => { p.steps = p.steps.filter((_, i) => !gone.has(i)); });
  }
  function moveStep(from, to) {
    if (from === to || !seq().steps[from] || !seq().steps[to]) return;
    cancelAction();
    selected = to;
    change(p => p.steps.splice(to, 0, ...p.steps.splice(from, 1)));
  }
  // Select a step from the track or the lattice: show it, then hear it.
  function selectStep(i, { toggle = false } = {}) {
    if (!seq().steps[i]) return;
    if (toggle && selected === i) { deselect(); return; }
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

  $('seqDelete').onclick = () => {
    if (!stepAtCursor()) return;
    cancelAction();
    const index = selected;
    selected = -1;
    change(p => p.steps.splice(index, 1));
    undoToast('Chord deleted');
  };
  $('seqClear').onclick = () => {
    deselect();
    change(p => { p.steps = []; });
    undoToast('Progression cleared');
  };
  tempo.onchange = () => {
    if (!tempo.validity.valid) { tempo.value = seq().bpm; toast('Use 30–300 whole BPM'); return; }
    change(p => { p.bpm = Number(tempo.value); });
  };
  // − and + move to the next multiple of five.
  for (const button of document.querySelectorAll('[data-tempo-step]')) {
    button.onclick = () => {
      const by = Number(button.dataset.tempoStep), bpm = seq().bpm;
      const next = by > 0 ? Math.floor(bpm / by) * by + by : Math.ceil(bpm / -by) * -by + by;
      change(p => { p.bpm = Math.max(30, Math.min(300, next)); });
    };
  }
  preview.onclick = () => {
    if (cancel) return stop();
    cancelAction();
    deselect();
    const rows = voices.map((v, i) => ({ frequencies: v.frequencies, ticks: seq().steps[i].ticks }));
    cancel = previewSequence(rows, seq().bpm, store.get().audio.timbre, highlight, stop, () => loop);
    if (cancel) showPlaying(true);
    else toast('Audio unavailable');
  };
  open.onclick = stop;
  window.addEventListener('pagehide', stop);
  return {
    append, commitStep, removeSteps, render, stop, current: stepAtCursor, selectStep, deselect, cancelAction, action: () => mode,
    highlighted: () => seq().steps[playing] || stepAtCursor(),
    selectedIndex: () => stepAtCursor() ? selected : null,
  };
}
