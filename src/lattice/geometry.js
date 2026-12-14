// Lattice geometry: lattice coordinates (i, j[, k]) ↔ layout space ↔ screen pixels.
// Layout space has y pointing up (and z out of the Tonnetz plane in 3D);
// one unit = one node spacing. Coordinates are always [i, j, k]; in 2D k = 0.
// Pure: no DOM.

import { createCamera, focalLength, fitDistance, FOV_DEFAULT } from './camera.js?v=1.3.0';

export const SQRT3_2 = Math.sqrt(3) / 2;

// Edge colours are palette indices: 0–2 = the three generator axes, 3 = derived edges.
export const GEOMETRIES = {
  triangular: {
    id: 'triangular', label: 'Tonnetz', dims: 2,
    basis: [[1, 0, 0], [0.5, SQRT3_2, 0], [0, 0, 1]],
    edges: [[1, 0, 0], [0, 1, 0], [1, -1, 0]],
    edgeColors: [0, 1, 2],
    axisNames: ['→', '↗', '↑'],
    derived: { name: '↘', from: [1, -1, 0] },
  },
  square: {
    id: 'square', label: 'Square', dims: 2,
    basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    edges: [[1, 0, 0], [0, 1, 0]],
    edgeColors: [0, 1],
    axisNames: ['→', '↑', '⊙'],
    derived: null,
  },
  prismatic: {
    id: 'prismatic', label: '3D prism', dims: 3,
    // Tonnetz planes stacked along the third axis
    basis: [[1, 0, 0], [0.5, SQRT3_2, 0], [0, 0, 1]],
    edges: [[1, 0, 0], [0, 1, 0], [1, -1, 0], [0, 0, 1]],
    edgeColors: [0, 1, 3, 2],
    axisNames: ['→', '↗', '↑'],
    derived: null,
  },
  tetrahedral: {
    id: 'tetrahedral', label: '3D tetrahedral', dims: 3,
    // all three generators at 60° to each other (from edoLatticeWebapp layout3d.js)
    basis: [[1, 0, 0], [0.5, SQRT3_2, 0], [0.5, Math.sqrt(3) / 6, Math.sqrt(2 / 3)]],
    edges: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, -1, 0], [1, 0, -1], [0, 1, -1]],
    edgeColors: [0, 1, 2, 3, 3, 3],
    axisNames: ['→', '↗', '↑'],
    derived: null,
  },
};

export function getGeometry(id) {
  return GEOMETRIES[id] || GEOMETRIES.triangular;
}

/** Coordinates → layout space for a geometry, without a camera. */
export function layoutFor(id) {
  const { basis } = getGeometry(id);
  return (i, j, k = 0) => layoutOf(basis, i, j, k);
}

export const coordId = c => `${c[0]},${c[1]},${c[2] || 0}`;

function layoutOf(basis, i, j, k = 0) {
  return {
    x: i * basis[0][0] + j * basis[1][0] + k * basis[2][0],
    y: i * basis[0][1] + j * basis[1][1] + k * basis[2][1],
    z: i * basis[0][2] + j * basis[1][2] + k * basis[2][2],
  };
}

/**
 * A projector maps lattice coordinates to the screen.
 * 2D view: { width, height, spacing, cx, cy, rotation }
 * 3D view: { width, height, yaw, pitch, radius, focus: [i,j,k], planeGap, fov,
 *   distance?, target?, focal?, ox?, oy? } — a perspective camera (see camera.js)
 *   that looks at `target` (world space, default the focus note) from `distance`
 *   (default: the block fills the view).
 * project(c) → { x, y, depth, scale }: depth grows away from the viewer, scale is
 * the perspective factor for sizes (1 in 2D and at the camera's pivot in 3D).
 * In 3D it also gives ppu (pixels per lattice unit) and `behind` (too near to draw).
 */
export function createProjector(geometryId, view) {
  const g = getGeometry(geometryId);
  return g.dims === 3 ? projector3D(g, view) : projector2D(g, view);
}

function projector2D(g, view) {
  const [[ax, ay], [bx, by]] = g.basis;
  const th = (view.rotation || 0) * Math.PI / 180;
  const cos = Math.cos(th), sin = Math.sin(th);
  const s = view.spacing;
  const hw = view.width / 2, hh = view.height / 2;
  const det = ax * by - ay * bx;

  const toLayout = (i, j, k = 0) => layoutOf(g.basis, i, j, k);
  function toScreen(i, j) {
    const p = layoutOf(g.basis, i, j, 0);
    const dx = p.x - view.cx, dy = p.y - view.cy;
    const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
    return { x: hw + rx * s, y: hh - ry * s };
  }
  const project = c => ({ ...toScreen(c[0], c[1]), depth: 0, scale: 1 });
  function fromScreen(sx, sy) {
    const rx = (sx - hw) / s, ry = -(sy - hh) / s;
    const dx = rx * cos + ry * sin, dy = -rx * sin + ry * cos;
    const x = dx + view.cx, y = dy + view.cy;
    return { i: (x * by - y * bx) / det, j: (ax * y - ay * x) / det };
  }
  function layoutFromScreen(sx, sy) {
    const rx = (sx - hw) / s, ry = -(sy - hh) / s;
    return { x: rx * cos + ry * sin + view.cx, y: -rx * sin + ry * cos + view.cy };
  }
  function screenDelta(dxPx, dyPx) {
    const rx = dxPx / s, ry = -dyPx / s;
    return { x: rx * cos + ry * sin, y: -rx * sin + ry * cos };
  }
  function visibleRange(marginPx = 0) {
    const pts = [
      fromScreen(-marginPx, -marginPx), fromScreen(view.width + marginPx, -marginPx),
      fromScreen(-marginPx, view.height + marginPx), fromScreen(view.width + marginPx, view.height + marginPx),
    ];
    return {
      iMin: Math.floor(Math.min(...pts.map(p => p.i))), iMax: Math.ceil(Math.max(...pts.map(p => p.i))),
      jMin: Math.floor(Math.min(...pts.map(p => p.j))), jMax: Math.ceil(Math.max(...pts.map(p => p.j))),
    };
  }
  return { geometry: g, dims: 2, view, toLayout, toScreen, project, fromScreen, layoutFromScreen, screenDelta, visibleRange };
}

/** World position (layout space with planes spread by the gap) of a lattice point. */
export function worldOf(geometryId, c, planeGap = 1) {
  const p = layoutOf(getGeometry(geometryId).basis, c[0], c[1], c[2] || 0);
  return { x: p.x, y: p.y, z: p.z * planeGap };
}

/** World offsets of the corners of a block of radius R, from its centre. */
export function blockCorners(geometryId, radius, planeGap = 1, planes = radius) {
  const out = [];
  for (const i of [-radius, radius]) for (const j of [-radius, radius]) for (const k of [-planes, planes]) out.push(worldOf(geometryId, [i, j, k], planeGap));
  return out;
}

/**
 * The projector view for the stored view state on a viewport. In 3D, `shown`
 * (an animated { yaw, pitch, distance, target, fov }) overrides the stored camera
 * while the view glides to it.
 */
export function viewFromState(v, width, height, shown = null) {
  if (getGeometry(v.geometry).dims !== 3) {
    return { width, height, spacing: v.spacing, cx: v.cx, cy: v.cy, rotation: v.rotation };
  }
  const gap = v.planeGap ?? 1;
  const focus = v.focus || [0, 0, 0];
  const f = worldOf(v.geometry, focus, gap);
  const t = v.target || [0, 0, 0];
  const view = {
    width, height, planeGap: gap, radius: v.radius, planes: v.planes, focus, fov: v.fov, yaw: v.yaw, pitch: v.pitch,
    distance: v.distance ?? null,
    target: { x: f.x + t[0], y: f.y + t[1], z: f.z + t[2] },
  };
  return shown ? { ...view, ...shown } : view;
}

/** The camera a 3D view describes, with every default filled in. */
export function cameraOf(geometryId, view) {
  const gap = view.planeGap ?? 1;
  const fov = view.fov ?? FOV_DEFAULT;
  const radius = Math.max(1, Math.round(view.radius ?? 3));
  const focus = view.focus || [0, 0, 0];
  return {
    yaw: view.yaw ?? -30,
    pitch: view.pitch ?? 25,
    distance: view.distance ?? fitDistance(blockCorners(geometryId, radius, gap, view.planes), fov),
    target: view.target || worldOf(geometryId, focus, gap),
    focal: view.focal ?? focalLength(view.width, view.height, fov),
    ox: view.ox ?? view.width / 2,
    oy: view.oy ?? view.height / 2,
    fov,
  };
}

function projector3D(g, view) {
  const gap = view.planeGap ?? 1;
  const radius = Math.max(1, Math.round(view.radius ?? 3));
  const focus = view.focus || [0, 0, 0];
  const cam = createCamera(cameraOf(g.id, view));
  const refPpu = cam.ppuAtTarget;

  const toLayout = (i, j, k = 0) => layoutOf(g.basis, i, j, k);
  const toWorld = (i, j, k = 0) => {
    const p = layoutOf(g.basis, i, j, k);
    p.z *= gap;
    return p;
  };
  function project(c) {
    const q = cam.project(toWorld(c[0], c[1], c[2] || 0));
    q.scale = q.ppu / refPpu;
    return q;
  }
  const toScreen = (i, j, k = 0) => project([i, j, k]);
  function screenDelta(dxPx, dyPx) {
    return { x: dxPx / refPpu, y: -dyPx / refPpu };
  }
  /** Unit screen directions of the three axes (for the orientation gizmo). */
  function axisDirections() {
    const { right, up, forward } = cam.basis;
    return [0, 1, 2].map(a => {
      const v = { x: g.basis[a][0], y: g.basis[a][1], z: g.basis[a][2] * gap };
      const x = v.x * right.x + v.y * right.y + v.z * right.z;
      const u = v.x * up.x + v.y * up.y + v.z * up.z;
      const len = Math.hypot(x, u) || 1;
      return { x: x / len, y: -u / len, depth: v.x * forward.x + v.y * forward.y + v.z * forward.z, flat: Math.min(1, len) };
    });
  }
  return {
    geometry: g, dims: 3, view, camera: cam, toLayout, toWorld, toScreen, project, screenDelta, axisDirections,
    focus, radius, spacing: refPpu,
  };
}

/** Barycentric point-in-triangle (from GT geometry.js). */
export function pointInTriangle(px, py, a, b, c) {
  const v0x = c.x - a.x, v0y = c.y - a.y;
  const v1x = b.x - a.x, v1y = b.y - a.y;
  const v2x = px - a.x, v2y = py - a.y;
  const d00 = v0x * v0x + v0y * v0y, d01 = v0x * v1x + v0y * v1y, d02 = v0x * v2x + v0y * v2y;
  const d11 = v1x * v1x + v1y * v1y, d12 = v1x * v2x + v1y * v2y;
  const den = d00 * d11 - d01 * d01;
  if (Math.abs(den) < 1e-12) return false;
  const u = (d11 * d02 - d01 * d12) / den, v = (d00 * d12 - d01 * d02) / den;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
}

/** Point in a convex or simple polygon (ray casting). */
export function pointInPolygon(px, py, pts) {
  if (pts.length === 3) return pointInTriangle(px, py, pts[0], pts[1], pts[2]);
  let inside = false;
  for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
    const xi = pts[a].x, yi = pts[a].y, xj = pts[b].x, yj = pts[b].y;
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Convex hull (monotone chain) of screen points. */
export function convexHull(points) {
  const pts = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let k = pts.length - 1; k >= 0; k--) {
    const p = pts[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

export function polygonArea(pts) {
  let a = 0;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k], q = pts[(k + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}
