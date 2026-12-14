// The interactive lattice canvas: sizing, drawing, pan/zoom/orbit, hover and click.
//   2D: drag pans, wheel or pinch zooms about the pointer.
//   3D: drag orbits freely (turn and tilt both go all the way round), Shift-drag (or
//       right-drag, or two fingers) moves through the lattice: the block of notes follows,
//       re-centred on the note nearest the middle of the view; wheel or pinch zooms;
//       double-click (or F) flies to a note; arrows walk the focused plane,
//       Page Up/Down change plane, Shift+arrows orbit.

import { pickNodes } from '../lattice/picking.js';
import { MAX_FOCUS } from '../state/schema.js?v=1.3.0';
import { buildScene } from '../lattice/scene.js?v=1.3.0';
import { drawScene, paletteFromCss } from '../render/draw.js?v=1.3.0';
import { canvasPainter } from '../render/painter.js';
import { pointInPolygon, polygonArea, convexHull, coordId, getGeometry } from '../lattice/geometry.js';

const DRAG_THRESHOLD = 5;
const ORBIT_DEG_PER_PX = 0.4;

export function viewFromState(v, width, height, centre = null) {
  if (getGeometry(v.geometry).dims === 3) {
    return { width, height, spacing: v.spacing3d, planeGap: v.planeGap, yaw: v.yaw, pitch: v.pitch, radius: v.radius, panX: v.panX, panY: v.panY, focus: v.focus, centre };
  }
  return { width, height, spacing: v.spacing, cx: v.cx, cy: v.cy, rotation: v.rotation };
}

export function createLatticeView({ canvas, getState, getBundle, panMode = () => false, building = () => false, onViewChange, onClick, onHover, onPointer, getOverlayOptions, onRendered }) {
  const ctx = canvas.getContext('2d');
  let cssW = 0, cssH = 0, dpr = 1;
  let scene = null;
  let frame = null;
  let palette = null;
  let raf = 0;
  let hoverId = null;

  const is3d = () => getGeometry(getState().view.geometry).dims === 3;

  // Flying to a new focus: the block is rebuilt around the new focus at once,
  // and the camera centre glides there over a quarter second.
  let flight = null;
  const layoutOfCoords = c => {
    const b = getGeometry(getState().view.geometry).basis;
    return { x: c[0] * b[0][0] + c[1] * b[1][0] + c[2] * b[2][0], y: c[0] * b[0][1] + c[1] * b[1][1] + c[2] * b[2][1], z: c[0] * b[0][2] + c[1] * b[1][2] + c[2] * b[2][2] };
  };
  function currentCentre() {
    if (!flight) return null;
    const t = Math.min(1, (performance.now() - flight.t0) / 250);
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    if (t >= 1) { flight = null; return null; }
    requestRender();
    return { x: flight.from.x + (flight.to.x - flight.from.x) * e, y: flight.from.y + (flight.to.y - flight.from.y) * e, z: flight.from.z + (flight.to.z - flight.from.z) * e };
  }
  function focusOn(c, { keepPan = false } = {}) {
    if (!is3d()) return;
    const v = getState().view;
    const from = currentCentre() || layoutOfCoords(v.focus);
    flight = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? null : { from, to: layoutOfCoords(c), t0: performance.now() };
    onViewChange(keepPan ? { focus: [...c] } : { focus: [...c], panX: 0, panY: 0 });
  }
  function stepFocus(di, dj, dk) {
    const f = getState().view.focus;
    focusOn([f[0] + di, f[1] + dj, f[2] + dk], { keepPan: true });
  }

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
    const visible = buildScene(state, getBundle(), viewFromState(state.view, cssW, cssH, currentCentre()));
    scene = visible;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const extra = getOverlayOptions ? getOverlayOptions(scene, { width: cssW, height: cssH }) : {};
    // Keep the latest paint operation for vector export. Rebuilding at another
    // size changes label visibility, hit highlights and the current 3D camera.
    const colors = palette;
    const paint = painter => {
      drawScene(painter, visible, colors, { viewStyle: state.view, ...extra });
      if (visible.dims === 3) drawGizmo(painter, visible, colors);
    };
    paint(canvasPainter(ctx, cssW, cssH));
    frame = { canvas, width: cssW, height: cssH, paint };
    onRendered?.(frame);
  }

  function requestRender() {
    if (!raf) raf = requestAnimationFrame(render);
  }

  // Orientation gizmo in the lower left of a 3D view.
  function drawGizmo(p, scene, palette) {
    const dirs = scene.projector.axisDirections();
    const names = scene.projector.geometry.axisNames;
    const ox = 34, oy = p.height - 96;
    const order = [0, 1, 2].sort((a, b) => dirs[b].depth - dirs[a].depth);
    for (const a of order) {
      const d = dirs[a];
      const len = 22 * Math.min(1, d.flat);
      const alpha = d.depth > 0 ? 0.45 : 1;
      p.line(ox, oy, ox + d.x * len, oy + d.y * len, { stroke: palette.axis[a], width: 2, alpha });
      p.text(ox + d.x * (len + 9), oy + d.y * (len + 9), names[a],
        { font: palette.fontMono, size: 12, weight: 500, fill: palette.ink, alpha });
    }
  }

  // ── hit testing ──
  function nodesAt(px, py) {
    if (!scene) return [];
    const radius = scene.view.spacing * getState().view.nodeSize;
    return pickNodes(scene, px, py, radius * (scene.dims === 3 ? 0.75 : 1.25), 16);
  }
  function nodeAt(px, py, slack = 1.5) {
    if (!scene) return null;
    const base = scene.view.spacing * (getState().view.nodeSize ?? 0.26) * (scene.dims === 3 ? 0.75 : 1) * slack;
    if (scene.dims === 3) return pickNodes(scene, px, py, base)[0] ?? null;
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
      // with layer focus, shapes touching the focused plane win
      const off = scene.dims === 3 && scene.layerMode === 'focus'
        ? Math.min(...offsets.map(o => Math.abs(root[2] + (o[2] || 0) - scene.projector.focus[2]))) : 0;
      const cx = hull.reduce((s, q) => s + q.x, 0) / hull.length;
      const cy = hull.reduce((s, q) => s + q.y, 0) / hull.length;
      const d = Math.hypot(cx - px, cy - py);
      const better = !best || off < best.off || (off === best.off && (
        (scene.dims === 3 && depth < best.depth - 1e-6)
        || ((scene.dims !== 3 || Math.abs(depth - best.depth) < 1e-6) && (area < best.area - 1e-6 || (Math.abs(area - best.area) < 1e-6 && d < best.d)))));
      if (better) best = { typeId: id, root: [...root], area, d, depth, off };
    };
    for (const id of typeIds) {
      const res = scene.resolvedChords.get(id);
      if (!res || res.error || res.offsets.length < 3) continue;
      if (scene.dims === 3) {
        // every root whose whole chord lies inside the block
        for (const n of scene.nodes) {
          if (scene.layerMode === 'focus' && n.layer !== 0) continue;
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
      drag = { start: p, last: p, moved: false, pan: !is3d() || panMode() || e.shiftKey || e.button === 2 || e.button === 1 };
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
      const patch = { panX: v.panX + dx / v.spacing3d, panY: v.panY - dy / v.spacing3d };
      // Moving through the lattice: once another note of the focused plane is clearly nearer
      // the middle of the view, it becomes the focus, so the block of notes travels with you.
      // The new focus stays where it is on screen.
      const near = scene.dims === 3 && !flight ? nearestToMiddle(dx, dy) : null;
      if (near) {
        Object.assign(patch, {
          focus: [...near.node.c],
          panX: (near.x - cssW / 2) / v.spacing3d,
          panY: -(near.y - cssH / 2) / v.spacing3d,
        });
      }
      onViewChange(patch);
    } else {
      const dl = scene.projector.screenDelta(dx, dy);
      onViewChange({ cx: v.cx - dl.x, cy: v.cy - dl.y });
    }
  }

  // The focused plane's note nearest the middle of the view after moving by (dx, dy) px,
  // if it is clearly nearer than the current focus (a little slack stops flickering).
  function nearestToMiddle(dx, dy) {
    const v = getState().view;
    const fk = v.focus;
    // The last drawn frame may be a few moves behind: allow for the pan since, and wait for
    // the next frame if the focus or zoom has changed in between.
    const sv = scene.view;
    if (sv.spacing !== v.spacing3d || scene.projector.focus.some((x, i) => x !== fk[i])) return null;
    const ox = (v.panX - (sv.panX || 0)) * sv.spacing + dx, oy = -(v.panY - (sv.panY || 0)) * sv.spacing + dy;
    const mx = cssW / 2, my = cssH / 2;
    let best = null, current = Infinity;
    for (const n of scene.nodes) {
      if (n.k !== fk[2] || Math.abs(n.i) > MAX_FOCUS || Math.abs(n.j) > MAX_FOCUS) continue;
      const x = n.x + ox, y = n.y + oy;
      const d = Math.hypot(x - mx, y - my);
      if (n.i === fk[0] && n.j === fk[1]) current = d;
      else if (!best || d < best.d) best = { node: n, x, y, d };
    }
    return best && best.d < current - scene.view.spacing * 0.15 ? best : null;
  }

  // Both angles wrap around, so the lattice can be turned and tilted any way, with no stops.
  const wrap = a => ((a + 540) % 360 + 360) % 360 - 180;
  function orbitBy(dx, dy) {
    const v = getState().view;
    // Upside down (tilted past straight up or down), a sideways drag turns the other way,
    // so the lattice still follows the finger.
    const flip = Math.abs(v.pitch) > 90 ? -1 : 1;
    onViewChange({
      yaw: wrap(v.yaw - flip * dx * ORBIT_DEG_PER_PX),
      pitch: wrap(v.pitch + dy * ORBIT_DEG_PER_PX),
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
      if (is3d() && e.shiftKey) orbitBy(-x * 15 / ORBIT_DEG_PER_PX, -y * 10 / ORBIT_DEG_PER_PX);
      else if (is3d()) stepFocus(x, y, 0);
      else onViewChange({ cx: v.cx + x, cy: v.cy + y });
    } else if (is3d() && (e.key === 'PageUp' || e.key === 'PageDown')) {
      e.preventDefault();
      stepFocus(0, 0, e.key === 'PageUp' ? 1 : -1);
    } else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomCentre(1.15); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomCentre(1 / 1.15); }
  });

  canvas.addEventListener('dblclick', e => {
    if (building()) return;
    const p = local(e);
    const n = nodeAt(p.x, p.y, 2);
    if (!n) return;
    if (is3d()) focusOn(n.c);
    else {
      const b = getGeometry(getState().view.geometry).basis;
      onViewChange({ cx: n.i * b[0][0] + n.j * b[1][0], cy: n.i * b[0][1] + n.j * b[1][1] });
    }
  });

  new ResizeObserver(resize).observe(canvas);

  return {
    requestRender, refreshPalette, nodesAt, nodeAt, chordAt, zoomCentre, focusOn, stepFocus,
    getScene: () => scene,
    currentFrame() {
      // Flush a pending resize or mode switch before taking a snapshot.
      if (raf) { cancelAnimationFrame(raf); render(); }
      if (!frame) throw new Error('The lattice is still loading.');
      return frame;
    },
    size: () => ({ width: cssW, height: cssH }),
  };
}
