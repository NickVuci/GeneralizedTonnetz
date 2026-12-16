// A flyout: one button that shows the current choice and extends to show every
// choice. Picking one, pressing Escape, tabbing out or pressing elsewhere
// collapses it again. Only one flyout is open at a time.
//
// The menu is positioned against its offset parent (the stage), so it is never
// clipped by the rounded tool group or the scrolling dock that holds its button.

let openFly = null;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

export function createFlyout({ toggle, menu, side = 'left', pick = 'button', beforeOpen = null }) {
  const fly = { show, hide, place, isOpen: () => openFly === fly, owns: el => toggle.contains(el) || menu.contains(el) };

  function where() { return typeof side === 'function' ? side() : side; }

  function place() {
    if (menu.hidden) return;
    const host = menu.offsetParent;
    if (!host) return;
    const h = host.getBoundingClientRect(), t = toggle.getBoundingClientRect();
    const gap = 8, edge = 8;
    const s = menu.style;
    const dir = where();
    // A tall dock menu scrolls above the toggle instead of overlapping it.
    if (dir === 'above') s.setProperty('--flyout-space', `${Math.max(0, t.top - h.top - gap - edge)}px`);
    else s.removeProperty('--flyout-space');
    const w = menu.offsetWidth, ht = menu.offsetHeight;
    menu.dataset.side = dir;
    let left, top;
    if (dir === 'left') {
      left = t.left - h.left - gap - w;
      top = t.top - h.top + t.height / 2 - ht / 2;
    } else if (dir === 'below') {
      left = t.right - h.left - w;
      top = t.bottom - h.top + gap;
    } else {
      left = t.left - h.left;
      top = t.top - h.top - gap - ht;
    }
    s.left = `${clamp(left, edge, h.width - w - edge)}px`;
    s.top = `${clamp(top, edge, h.height - ht - edge)}px`;
  }

  function show() {
    if (openFly && openFly !== fly) openFly.hide();
    beforeOpen?.();
    menu.dataset.side = where();
    menu.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    openFly = fly;
    place();
    const firstVisible = selector => [...menu.querySelectorAll(selector)].find(el => el.offsetParent && !el.disabled);
    const current = firstVisible('[aria-checked="true"], [aria-pressed="true"]') || firstVisible('input') || firstVisible(pick);
    current?.focus({ preventScroll: true });
  }

  function hide({ focus = false } = {}) {
    if (openFly !== fly) return;
    openFly = null;
    const hadFocus = menu.contains(document.activeElement);
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if ((focus || hadFocus) && toggle.isConnected && toggle.offsetParent) toggle.focus({ preventScroll: true });
  }

  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', menu.id);
  toggle.addEventListener('click', () => (fly.isOpen() ? hide() : show()));

  // Choosing collapses the flyout; the choice's own click handler applies it.
  menu.addEventListener('click', e => {
    if (e.target.closest(pick) && fly.isOpen()) hide({ focus: true });
  });

  // Arrow keys move between choices; Home and End jump to the ends.
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('button:not([disabled])')].filter(b => b.offsetParent);
    const i = items.indexOf(document.activeElement);
    // Leave text caret, number inputs, sliders and native selects alone.
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let next = null;
    if (step) next = items[(i + step + items.length) % items.length];
    else if (e.key === 'Home') next = items[0];
    else if (e.key === 'End') next = items[items.length - 1];
    if (!next) return;
    e.preventDefault();
    next.focus();
  });

  return fly;
}

// Collapse whichever flyout is open. Returns true if one was.
export function closeFlyout(opts) {
  if (!openFly) return false;
  openFly.hide(opts);
  return true;
}


// A press anywhere outside the open flyout, or focus moving outside it (Tab),
// collapses it.
const outside = e => { if (openFly && !openFly.owns(e.target)) openFly.hide(); };
document.addEventListener('pointerdown', outside, true);
document.addEventListener('focusin', outside);
window.addEventListener('resize', () => openFly?.place());
