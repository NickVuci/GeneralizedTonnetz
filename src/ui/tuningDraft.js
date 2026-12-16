// Tuning edits are drafts: never publish a partial or invalid interval to the lattice.
export function bindTuningDraft(field, { edit, read, validate, apply, onError, restore,
  schedule = requestAnimationFrame, isFocused = () => document.activeElement === field }) {
  let start = '';
  let invalid = false;
  let cancelled = false;
  let dirty = false;
  function reportError() {
    invalid = true;
    onError();
  }
  function commit() {
    const text = field.value.trim();
    if (!dirty && text === start.trim()) return true;
    let value;
    try { value = validate(text); }
    catch { reportError(); return false; }
    apply(value);
    if (invalid) restore();
    start = field.value;
    dirty = false;
    invalid = false;
    return true;
  }
  field.addEventListener('focus', () => {
    cancelled = false;
    invalid = false;
    dirty = false;
    start = field.value = edit();
    field.select();
    // On a pointer focus the browser may place a caret after dispatching focus.
    // Select once, not on subsequent taps when the user wants to position it.
    schedule(() => {
      if (isFocused() && field.value === start) field.select();
    });
  });
  field.addEventListener('input', () => { dirty = true; });
  field.addEventListener('blur', () => {
    if (!cancelled) commit();
    if (invalid || cancelled) restore(); // restore the last committed reading, not a fallback pitch
    field.value = read();
    invalid = false;
  });
  field.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (commit()) field.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelled = true;
      field.blur();
    }
  });
  return { commit };
}

