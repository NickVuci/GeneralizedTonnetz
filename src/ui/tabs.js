// The top bar's tabs. All rows stay laid out in one place and only the chosen one
// is visible, so the bar keeps the height of its tallest row and nothing moves.

export function createTabs({ list, onChange = () => {} }) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const band = tab => document.getElementById(tab.getAttribute('aria-controls'));

  function show(tab) {
    onChange();
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      band(t).classList.toggle('is-open', on);
    }
  }

  for (const tab of tabs) tab.addEventListener('click', () => show(tab));
  list.addEventListener('keydown', e => {
    const at = tabs.indexOf(document.activeElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    next.focus();
    show(next);
  });
  return { show: id => show(tabs.find(t => t.dataset.tab === id)) };
}
