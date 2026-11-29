// The interactive lattice canvas: sizing, drawing, pan/zoom, hover and click.

import { buildScene } from '../lattice/scene.js';
import { drawScene, paletteFromCss } from '../render/draw.js';
import { canvasPainter } from '../render/painter.js';
import { pointInPolygon, polygonArea, convexHull } from '../lattice/geometry.js';

const DRAG_THRESHOLD = 5;

export function createLatticeView({ canvas, getState, getBundle, onViewChange, onClick, onHover, getOverlayOptions }) {
  const ctx = canvas.getContext('2d');
  let cssW = 0, cssH = 0, dpr = 1;
  let scene = null;
  let palette = null;
  let raf = 0;
  let hoverId = null;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    requestRender();
  }

  function currentView() {
    const v = getState().view;
    return { width: cssW, height: cssH, spacing: v.spacing, cx: v.cx, cy: v.cy, rotation: v.rotation };
  }

  function refreshPalette() {
    palette = paletteFromCss(document.documentElement);
    requestRender();
  }

  function render() {
    raf = 0;
    if (!cssW || !cssH) return;
    if (!palette) palette = paletteFromCss(document.documentElement);
    const state = getState();
    scene = buildScene(state, getBundle(), currentView());
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const extra = getOverlayOptions ? getOverlayOptions(scene, { width: cssW, height: cssH }) : {};
    drawScene(canvasPainter(ctx, cssW, cssH), scene, palette, {
      viewStyle: state.view,
      ...extra,
    });
  }

  function requestRender() {
    if (!raf) raf = requestAnimationFrame(render);
  }

  // ── hit testing ──
  function nodeAt(px, py, slack = 1.5) {
    if (!scene) return null;
    const r = scene.view.spacing * (getState().view.nodeSize ?? 0.26) * slack;
    const f = scene.projector.fromScreen(px, py);
    let best = null;
    for (let i = Math.floor(f.i) - 1; i <= Math.ceil(f.i) + 1; i++) {
      for (let j = Math.floor(f.j) - 1; j <= Math.ceil(f.j) + 1; j++) {
        const n = scene.nodeIndex.get(`${i},${j}`);
        if (!n) continue;
        const d = Math.hypot(n.x - px, n.y - py);
        if (d <= Math.max(r, 10) && (!best || d < best.d)) best = { node: n, d };
      }
    }
    return best ? best.node : null;
  }

  /** Which placement of which chord type contains this point? Smallest shape wins. */
  function chordAt(px, py, typeIds) {
    if (!scene) return null;
    const f = scene.projector.fromScreen(px, py);
    let best = null;
    for (const id of typeIds) {
      const res = scene.resolvedChords.get(id);
      if (!res || res.error || res.offsets.length < 3) continue;
      const span = Math.max(...res.offsets.map(o => Math.max(Math.abs(o[0]), Math.abs(o[1])))) + 1;
      for (let i = Math.floor(f.i) - span; i <= Math.ceil(f.i) + span; i++) {
        for (let j = Math.floor(f.j) - span; j <= Math.ceil(f.j) + span; j++) {
          const pts = res.offsets.map(o => scene.projector.toScreen(i + o[0], j + o[1]));
          const hull = pts.length === 3 ? pts : convexHull(pts);
          const area = polygonArea(hull);
          if (area < 1) continue;
          if (!pointInPolygon(px, py, hull)) continue;
          const cx = hull.reduce((s, q) => s + q.x, 0) / hull.length;
          const cy = hull.reduce((s, q) => s + q.y, 0) / hull.length;
          const d = Math.hypot(cx - px, cy - py);
          if (!best || area < best.area - 1e-6 || (Math.abs(area - best.area) < 1e-6 && d < best.d)) best = { typeId: id, root: [i, j], area, d };
        }
      }
    }
    return best;
  }

  // ── pointer handling: drag to pan, wheel/pinch to zoom, tap to click ──
  const pointers = new Map();
  let drag = null;
  let pinch = null;

  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      const v = getState().view;
      drag = { start: p, last: p, moved: false, cx: v.cx, cy: v.cy };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), spacing: getState().view.spacing };
      drag = null;
    }
  });

  canvas.addEventListener('pointermove', e => {
    const p = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.spacing * d / pinch.dist) / getState().view.spacing);
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > DRAG_THRESHOLD) {
        drag.moved = true;
        canvas.classList.add('is-panning');
      }
      if (drag.moved && scene) {
        const dl = scene.projector.screenDelta(p.x - drag.last.x, p.y - drag.last.y);
        drag.last = p;
        const v = getState().view;
        onViewChange({ cx: v.cx - dl.x, cy: v.cy - dl.y });
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const n = nodeAt(p.x, p.y);
      const id = n ? `${n.i},${n.j}` : null;
      if (id !== hoverId) { hoverId = id; onHover(n); }
    }
  });

  function endPointer(e) {
    const p = local(e);
    const wasDrag = drag;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      canvas.classList.remove('is-panning');
      drag = null;
      if (wasDrag && !wasDrag.moved && e.type === 'pointerup') onClick(p.x, p.y, { shift: e.shiftKey });
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse' && !pointers.size && hoverId) { hoverId = null; onHover(null); }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const p = local(e);
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    zoomAt(p.x, p.y, factor);
  }, { passive: false });

  function zoomAt(px, py, factor) {
    if (!scene) return;
    const v = getState().view;
    const spacing = Math.min(400, Math.max(12, v.spacing * factor));
    const before = scene.projector.layoutFromScreen(px, py);
    // keep the layout point under the cursor fixed
    const k = spacing / v.spacing;
    const cx = before.x - (before.x - v.cx) / k;
    const cy = before.y - (before.y - v.cy) / k;
    onViewChange({ spacing, cx, cy });
  }

  function zoomCentre(factor) {
    zoomAt(cssW / 2, cssH / 2, factor);
  }

  canvas.addEventListener('keydown', e => {
    const v = getState().view;
    const step = 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      onViewChange({ cx: v.cx + moves[e.key][0], cy: v.cy + moves[e.key][1] });
    } else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomCentre(1.15); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomCentre(1 / 1.15); }
  });

  new ResizeObserver(resize).observe(canvas);

  return {
    requestRender, refreshPalette, nodeAt, chordAt, zoomCentre,
    getScene: () => scene,
    size: () => ({ width: cssW, height: cssH }),
  };
}

