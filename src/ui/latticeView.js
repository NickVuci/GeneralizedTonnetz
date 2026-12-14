// The interactive lattice canvas: sizing, drawing, pan/zoom/orbit, hover and click.
//   2D: drag pans, wheel or pinch zooms about the pointer.
//   3D: a camera that flies. Drag turns it about its pivot; Shift-drag (or right-drag,
//       or two fingers) slides it; wheel or pinch moves it toward the pointer and,
//       once close, on through the lattice. W A S D fly, Q E sink and rise.
//       Double-click (or F) flies to a note; arrows walk the focused plane,
//       Page Up/Down change plane, Shift+arrows turn.
//   The 3D camera glides: the store holds where it is going, the view eases there.

import { pickNodes } from '../lattice/picking.js?v=1.3.0';
import { buildScene } from '../lattice/scene.js?v=1.3.2';
import { drawScene, paletteFromCss } from '../render/draw.js?v=1.3.0';
import { canvasPainter } from '../render/painter.js?v=1.3.0';
import { pointInPolygon, polygonArea, convexHull, coordId, getGeometry, viewFromState, cameraOf, worldOf } from '../lattice/geometry.js?v=1.3.0';
import { dolly, pan, fly, wrapDegrees, MIN_DISTANCE } from '../lattice/camera.js?v=1.3.0';

export { viewFromState };

const DRAG_THRESHOLD = 5;
const ORBIT_DEG_PER_PX = 0.4;
const EASE_S = 0.09;        // the camera covers ~2/3 of the way to its goal in this time
const DRAG_EASE_S = 0.035;  // … and follows a drag more tightly
const FLY_KEYS = { w: [1, 0, 0], s: [-1, 0, 0], a: [0, -1, 0], d: [0, 1, 0], q: [0, 0, -1], e: [0, 0, 1] };

export function createLatticeView({ canvas, getState, getBundle, panMode = () => false, building = () => false, onViewChange, onClick, onHover, onPointer, getOverlayOptions, onRendered }) {
  const ctx = canvas.getContext('2d');
  let cssW = 0, cssH = 0, dpr = 1;
  let scene = null;
  let frame = null;
  let palette = null;
  let raf = 0;
  let hoverId = null;

  const is3d = () => getGeometry(getState().view.geometry).dims === 3;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── the 3D camera ──
  // `shown` is the camera on screen; the stored view is where it is heading.
  let shown = null;
  let shownGeometry = null;
  let lastFrame = 0;
  let gliding = false;
  let dragging = false;

  /** The camera the stored view describes (where the view is going). */
  function goal() {
    const v = getState().view;
    return cameraOf(v.geometry, viewFromState(v, cssW || 1, cssH || 1));
  }
  function stepCamera(now) {
    const v = getState().view;
    const g = goal();
    // A glide that starts from rest takes one ordinary frame first, not the idle time since the last one.
    const dt = gliding ? Math.min(0.1, Math.max(0, (now - lastFrame) / 1000)) : 1 / 60;
    lastFrame = now;
    if (!shown || shownGeometry !== v.geometry || reducedMotion()) {
      shown = g;
      shownGeometry = v.geometry;
      return (gliding = false);
    }
    const k = 1 - Math.exp(-dt / (dragging ? DRAG_EASE_S : EASE_S));
    const dYaw = wrapDegrees(g.yaw - shown.yaw);
    const next = {
      ...g,
      yaw: wrapDegrees(shown.yaw + dYaw * k),
      pitch: shown.pitch + (g.pitch - shown.pitch) * k,
      // ease the distance in log space, so long zooms feel even
      distance: shown.distance * Math.exp(Math.log(g.distance / shown.distance) * k),
      fov: shown.fov + (g.fov - shown.fov) * k,
      target: {
        x: shown.target.x + (g.target.x - shown.target.x) * k,
        y: shown.target.y + (g.target.y - shown.target.y) * k,
        z: shown.target.z + (g.target.z - shown.target.z) * k,
      },
    };
    const gap = Math.hypot(next.target.x - g.target.x, next.target.y - g.target.y, next.target.z - g.target.z);
    const done = Math.abs(dYaw) < 0.02 && Math.abs(g.pitch - next.pitch) < 0.02 && Math.abs(Math.log(g.distance / next.distance)) < 2e-4
      && Math.abs(g.fov - next.fov) < 0.02 && gap < 1e-3 * Math.max(1, g.distance);
    shown = done ? g : next;
    return (gliding = !done);
  }
  /** Store a new camera goal: pivot in world space, distance from it. */
  function setCamera({ target, distance, yaw, pitch }) {
    const v = getState().view;
    const f = worldOf(v.geometry, v.focus, v.planeGap);
    const patch = {};
    if (target) patch.target = [target.x - f.x, target.y - f.y, target.z - f.z];
    if (distance !== undefined) patch.distance = distance;
    if (yaw !== undefined) patch.yaw = wrapDegrees(yaw);
    if (pitch !== undefined) patch.pitch = Math.max(-89, Math.min(89, pitch));
    onViewChange(patch);
  }

  // Flying to a note: the block is rebuilt around it at once and the camera glides there.
  function focusOn(c) {
    if (!is3d()) return;
    const v = getState().view;
    // Stay far enough back that the note itself is not faded out.
    const distance = v.distance === null ? null : Math.max(v.distance, (v.nearFade ?? 0) + 1.5, MIN_DISTANCE);
    onViewChange({ focus: [...c], target: [0, 0, 0], distance });
  }
  /** Walk the focus; the camera keeps its offset from it and glides along. */
  function stepFocus(di, dj, dk) {
    const f = getState().view.focus;
    onViewChange({ focus: [f[0] + di, f[1] + dj, f[2] + dk] });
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

  function render(now = performance.now()) {
    raf = 0;
    if (!cssW || !cssH) return;
    if (!palette) palette = paletteFromCss(document.documentElement);
    const state = getState();
    const three = is3d();
    flyStep(now);
    const moving = three && stepCamera(now);
    if (!three) shown = null;
    const visible = buildScene(state, getBundle(), viewFromState(state.view, cssW, cssH, three ? shown : null));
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
    if (moving || held.size) requestRender();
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
    if (scene.dims === 3) return pickNodes(scene, px, py, 0, 16);
    return pickNodes(scene, px, py, scene.view.spacing * getState().view.nodeSize * 1.25, 16);
  }
  function nodeAt(px, py, slack = 1.5) {
    if (!scene) return null;
    if (scene.dims === 3) return pickNodes(scene, px, py, 0, 8, slack)[0] ?? null;
    const base = scene.view.spacing * (getState().view.nodeSize ?? 0.26) * slack;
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
    const consider = (id, root, offsets, projected) => {
      const pts = projected.map(q => ({ x: q.x, y: q.y }));
      const hull = pts.length === 3 ? pts : convexHull(pts);
      const area = polygonArea(hull);
      if (area < 1 || !pointInPolygon(px, py, hull)) return;
      const depth = projected.reduce((s, q) => s + q.depth, 0) / projected.length;
      // with layer focus, shapes touching the focused plane win
      const off = scene.dims === 3 && scene.layerMode === 'focus'
        ? Math.min(...offsets.map(o => Math.abs(root[2] + (o[2] || 0) - proj.focus[2]))) : 0;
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
        // Every root on screen whose whole chord is visible and within reach of the pointer.
        const reach = Math.max(...res.offsets.map(o => {
          const w = proj.toWorld(o[0], o[1], o[2] || 0);
          return Math.hypot(w.x, w.y, w.z);
        }));
        for (const n of scene.nodes) {
          if (!n.pickable || (scene.layerMode === 'focus' && n.layer !== 0)) continue;
          if (Math.hypot(n.x - px, n.y - py) > reach * n.ppu * 1.5 + 24) continue;
          const members = res.offsets.map(o => scene.nodeIndex.get(coordId([n.i + o[0], n.j + o[1], n.k + (o[2] || 0)])));
          if (members.some(m => !m || m.hidden || m.alpha < 0.2)) continue;
          consider(id, n.c, res.offsets, members);
        }
      } else {
        const f = proj.fromScreen(px, py);
        const span = Math.max(...res.offsets.map(o => Math.max(Math.abs(o[0]), Math.abs(o[1])))) + 1;
        for (let i = Math.floor(f.i) - span; i <= Math.ceil(f.i) + span; i++) {
          for (let j = Math.floor(f.j) - span; j <= Math.ceil(f.j) + span; j++) {
            const root = [i, j, 0];
            consider(id, root, res.offsets, res.offsets.map(o => proj.project([i + o[0], j + o[1], o[2] || 0])));
          }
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
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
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
      if (pinch.dist > 0 && d > 0) zoomAt(mid.x, mid.y, d / pinch.dist);
      panBy(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
      pinch.dist = d;
      pinch.mid = mid;
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > DRAG_THRESHOLD) {
        drag.moved = true;
        dragging = true;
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
      dragging = false;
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
    // Trackpad pinches arrive as ctrl+wheel with small steps.
    const rate = e.deltaMode === 1 ? 0.05 : e.ctrlKey ? 0.01 : 0.0015;
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * rate));
  }, { passive: false });

  function panBy(dx, dy) {
    if (!scene) return;
    const v = getState().view;
    if (is3d()) {
      setCamera({ target: pan(goal(), dx, dy) });
    } else {
      const dl = scene.projector.screenDelta(dx, dy);
      onViewChange({ cx: v.cx - dl.x, cy: v.cy - dl.y });
    }
  }

  function orbitBy(dx, dy) {
    const v = getState().view;
    setCamera({ yaw: v.yaw - dx * ORBIT_DEG_PER_PX, pitch: v.pitch + dy * ORBIT_DEG_PER_PX });
  }

  /** factor > 1 zooms in: in 3D the camera moves toward the point under the pointer. */
  function zoomAt(px, py, factor) {
    if (!scene) return;
    const v = getState().view;
    if (is3d()) {
      setCamera(dolly(goal(), px, py, 1 / factor));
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

  // ── flying with the keyboard ──
  const held = new Set();
  let flyClock = 0;
  function flyStep(now) {
    if (!held.size || !is3d()) { flyClock = 0; return; }
    const dt = flyClock ? Math.min(0.05, (now - flyClock) / 1000) : 0;
    flyClock = now;
    if (!dt) return;
    const g = goal();
    // Faster far away, never slower than two notes a second (Shift: three times as fast).
    const speed = Math.max(2, Math.min(25, g.distance * 0.35)) * (held.has('shift') ? 3 : 1) * dt;
    let f = 0, s = 0, u = 0;
    for (const k of held) if (FLY_KEYS[k]) { f += FLY_KEYS[k][0]; s += FLY_KEYS[k][1]; u += FLY_KEYS[k][2]; }
    if (f || s || u) setCamera({ target: fly(g, f * speed, s * speed, u * speed) });
  }
  const typing = () => {
    const t = document.activeElement?.tagName;
    return t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA' || document.activeElement?.isContentEditable;
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Shift') { if (held.size) held.add('shift'); return; }
    const k = e.key.toLowerCase();
    if (!FLY_KEYS[k] || e.metaKey || e.ctrlKey || e.altKey || typing() || !is3d()) return;
    e.preventDefault();
    held.add(k);
    if (e.shiftKey) held.add('shift');
    requestRender();
  });
  document.addEventListener('keyup', e => {
    if (e.key === 'Shift') { held.delete('shift'); return; }
    held.delete(e.key.toLowerCase());
    if ([...held].every(k => k === 'shift')) held.clear();
  });
  window.addEventListener('blur', () => held.clear());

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
    /** The 3D camera the stored view is heading for (distance resolved), or null in 2D. */
    camera: () => (is3d() && cssW ? goal() : null),
    currentFrame() {
      // Flush a pending resize or mode switch before taking a snapshot.
      if (raf) { cancelAnimationFrame(raf); render(); }
      if (!frame) throw new Error('The lattice is still loading.');
      return frame;
    },
    size: () => ({ width: cssW, height: cssH }),
  };
}
