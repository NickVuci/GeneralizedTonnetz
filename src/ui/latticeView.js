// The interactive lattice canvas: sizing, drawing, pan/zoom/orbit, hover and click.
//   2D: drag pans, wheel or pinch zooms about the pointer.
//   3D: drag orbits, Shift-drag (or right-drag, or two fingers) pans, wheel or pinch zooms.

import { buildScene } from '../lattice/scene.js';
import { drawScene, paletteFromCss } from '../render/draw.js';
import { canvasPainter } from '../render/painter.js';
import { pointInPolygon, polygonArea, convexHull, coordId, getGeometry } from '../lattice/geometry.js';

const DRAG_THRESHOLD = 5;
const ORBIT_DEG_PER_PX = 0.4;

export function viewFromState(v, width, height) {
  if (getGeometry(v.geometry).dims === 3) {
    return { width, height, spacing: v.spacing3d, yaw: v.yaw, pitch: v.pitch, radius: v.radius, panX: v.panX, panY: v.panY };
  }
  return { width, height, spacing: v.spacing, cx: v.cx, cy: v.cy, rotation: v.rotation };
}

export function createLatticeView({ canvas, getState, getBundle, onViewChange, onClick, onHover, onPointer, getOverlayOptions }) {
  const ctx = canvas.getContext('2d');
  let cssW = 0, cssH = 0, dpr = 1;
  let scene = null;
  let palette = null;
  let raf = 0;
  let hoverId = null;

  const is3d = () => getGeometry(getState().view.geometry).dims === 3;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    requestRender();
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
    scene = buildScene(state, getBundle(), viewFromState(state.view, cssW, cssH));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const extra = getOverlayOptions ? getOverlayOptions(scene, { width: cssW, height: cssH }) : {};
    drawScene(canvasPainter(ctx, cssW, cssH), scene, palette, { viewStyle: state.view, ...extra });
  }

  function requestRender() {
    if (!raf) raf = requestAnimationFrame(render);
  }

  // ── hit testing ──
  function nodeAt(px, py, slack = 1.5) {
    if (!scene) return null;
    const base = scene.view.spacing * (getState().view.nodeSize ?? 0.26) * (scene.dims === 3 ? 0.75 : 1) * slack;
    if (scene.dims === 3) {
      // front-most note under the pointer
      let best = null;
      for (const n of scene.nodes) {
        const d = Math.hypot(n.x - px, n.y - py);
        if (d > Math.max(base * n.scale, 8)) continue;
        if (!best || n.depth < best.depth) best = n;
      }
      return best;
    }
    const f = scene.projector.fromScreen(px, py);
    let best = null;
    for (let i = Math.floor(f.i) - 1; i <= Math.ceil(f.i) + 1; i++) {
      for (let j = Math.floor(f.j) - 1; j <= Math.ceil(f.j) + 1; j++) {
        const n = scene.nodeIndex.get(coordId([i, j, 0]));
        if (!n) continue;
        const d = Math.hypot(n.x - px, n.y - py);
        if (d <= Math.max(base, 10) && (!best || d < best.d)) best = { node: n, d };
      }
    }
    return best ? best.node : null;
  }

  /**
   * Which placement of which chord type contains this point?
   * 2D: the smallest shape wins. 3D: the nearest shape wins, then the smallest.
   */
  function chordAt(px, py, typeIds) {
    if (!scene) return null;
    const proj = scene.projector;
    let best = null;
    const consider = (id, root, offsets) => {
      const projected = offsets.map(o => proj.project([root[0] + o[0], root[1] + o[1], root[2] + (o[2] || 0)]));
      const pts = projected.map(q => ({ x: q.x, y: q.y }));
      const hull = pts.length === 3 ? pts : convexHull(pts);
      const area = polygonArea(hull);
      if (area < 1 || !pointInPolygon(px, py, hull)) return;
      const depth = projected.reduce((s, q) => s + q.depth, 0) / projected.length;
      const cx = hull.reduce((s, q) => s + q.x, 0) / hull.length;
      const cy = hull.reduce((s, q) => s + q.y, 0) / hull.length;
      const d = Math.hypot(cx - px, cy - py);
      const better = !best
        || (scene.dims === 3 && depth < best.depth - 1e-6)
        || ((scene.dims !== 3 || Math.abs(depth - best.depth) < 1e-6) && (area < best.area - 1e-6 || (Math.abs(area - best.area) < 1e-6 && d < best.d)));
      if (better) best = { typeId: id, root: [...root], area, d, depth };
    };
    for (const id of typeIds) {
      const res = scene.resolvedChords.get(id);
      if (!res || res.error || res.offsets.length < 3) continue;
      if (scene.dims === 3) {
        // every root whose whole chord lies inside the block
        for (const n of scene.nodes) {
          if (res.offsets.every(o => scene.nodeIndex.has(coordId([n.i + o[0], n.j + o[1], n.k + (o[2] || 0)])))) consider(id, n.c, res.offsets);
        }
      } else {
        const f = proj.fromScreen(px, py);
        const span = Math.max(...res.offsets.map(o => Math.max(Math.abs(o[0]), Math.abs(o[1])))) + 1;
        for (let i = Math.floor(f.i) - span; i <= Math.ceil(f.i) + span; i++) {
          for (let j = Math.floor(f.j) - span; j <= Math.ceil(f.j) + span; j++) consider(id, [i, j, 0], res.offsets);
        }
      }
    }
    return best;
  }

  // ── pointers ──
  const pointers = new Map();
  let drag = null;
  let pinch = null;

  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener('contextmenu', e => { if (is3d()) e.preventDefault(); });

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      drag = { start: p, last: p, moved: false, pan: !is3d() || e.shiftKey || e.button === 2 || e.button === 1 };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const v = getState().view;
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), spacing: is3d() ? v.spacing3d : v.spacing, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      drag = null;
    }
  });

  canvas.addEventListener('pointermove', e => {
    const p = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const v = getState().view;
      const current = is3d() ? v.spacing3d : v.spacing;
      zoomAt(mid.x, mid.y, (pinch.spacing * d / pinch.dist) / current);
      panBy(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
      pinch.mid = mid;
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > DRAG_THRESHOLD) {
        drag.moved = true;
        canvas.classList.add('is-panning');
      }
      if (drag.moved) {
        const dx = p.x - drag.last.x, dy = p.y - drag.last.y;
        drag.last = p;
        if (drag.pan) panBy(dx, dy);
        else orbitBy(dx, dy);
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const n = nodeAt(p.x, p.y);
      const id = n ? n.id : null;
      if (id !== hoverId) { hoverId = id; onHover(n); }
      onPointer?.(p.x, p.y);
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
      if (wasDrag && !wasDrag.moved && e.type === 'pointerup' && e.button !== 2) onClick(p.x, p.y, { shift: e.shiftKey });
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'mouse' || pointers.size) return;
    if (hoverId) { hoverId = null; onHover(null); }
    onPointer?.(null);
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const p = local(e);
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    zoomAt(p.x, p.y, factor);
  }, { passive: false });

  function panBy(dx, dy) {
    if (!scene) return;
    const v = getState().view;
    if (is3d()) {
      onViewChange({ panX: v.panX + dx / v.spacing3d, panY: v.panY - dy / v.spacing3d });
    } else {
      const dl = scene.projector.screenDelta(dx, dy);
      onViewChange({ cx: v.cx - dl.x, cy: v.cy - dl.y });
    }
  }

  function orbitBy(dx, dy) {
    const v = getState().view;
    onViewChange({
      yaw: v.yaw - dx * ORBIT_DEG_PER_PX,
      pitch: Math.max(-89, Math.min(89, v.pitch + dy * ORBIT_DEG_PER_PX)),
    });
  }

  function zoomAt(px, py, factor) {
    if (!scene) return;
    const v = getState().view;
    if (is3d()) {
      const spacing = Math.min(400, Math.max(12, v.spacing3d * factor));
      // keep the point under the pointer fixed: pan is in screen-plane units
      const k = spacing / v.spacing3d;
      const ux = (px - cssW / 2) / v.spacing3d, uy = -(py - cssH / 2) / v.spacing3d;
      onViewChange({ spacing3d: spacing, panX: ux / k - (ux - v.panX), panY: uy / k - (uy - v.panY) });
      return;
    }
    const spacing = Math.min(400, Math.max(12, v.spacing * factor));
    const before = scene.projector.layoutFromScreen(px, py);
    const k = spacing / v.spacing;
    onViewChange({ spacing, cx: before.x - (before.x - v.cx) / k, cy: before.y - (before.y - v.cy) / k });
  }

  function zoomCentre(factor) {
    zoomAt(cssW / 2, cssH / 2, factor);
  }

  canvas.addEventListener('keydown', e => {
    const v = getState().view;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key]) {
      e.preventDefault();
      const [x, y] = arrows[e.key];
      if (is3d() && !e.shiftKey) orbitBy(-x * 15 / ORBIT_DEG_PER_PX, -y * 10 / ORBIT_DEG_PER_PX);
      else if (is3d()) onViewChange({ panX: v.panX - x, panY: v.panY - y });
      else onViewChange({ cx: v.cx + x, cy: v.cy + y });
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
