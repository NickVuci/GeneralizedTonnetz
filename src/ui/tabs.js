// The top bar's tabs. All rows stay laid out in one place and only the chosen one
// is visible, so the bar keeps the height of its tallest row and nothing moves
// between tabs. Pressing the open tab closes the row, and any tab opens it again.

export function createTabs({ list, row, onChange = () => {} }) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const band = tab => document.getElementById(tab.getAttribute('aria-controls'));
  let open = tabs.find(t => t.getAttribute('aria-selected') === 'true') || null;

  // One tab, or null for none.
  function show(tab) {
    onChange();
    open = tab;
    row.hidden = !tab;
    for (const t of tabs) {
      t.setAttribute('aria-selected', String(t === tab));
      if (tab) t.tabIndex = t === tab ? 0 : -1; // closed: the last one keeps its place in the tab order
      band(t).classList.toggle('is-open', t === tab);
    }
  }

  for (const tab of tabs) tab.addEventListener('click', () => show(tab === open ? null : tab));
  list.addEventListener('keydown', e => {
    const at = tabs.indexOf(document.activeElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    next.focus();
    show(next);
  });
}
