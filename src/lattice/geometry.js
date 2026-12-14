// Lattice geometry: lattice coordinates (i, j[, k]) ↔ layout space ↔ screen pixels.
// Layout space has y pointing up (and z out of the Tonnetz plane in 3D);
// one unit = one node spacing. Coordinates are always [i, j, k]; in 2D k = 0.
// Pure: no DOM.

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
 * 3D view adds: { yaw, pitch, panX, panY, radius, focus: [i,j,k], centre? } and uses
 * perspective. The camera turns about `centre` (layout space), by default the focus note.
 * project(c) → { x, y, depth, scale }: depth grows away from the viewer, scale is
 * the perspective factor for sizes (1 in 2D).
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

function projector3D(g, view) {
  const yaw = (view.yaw ?? -30) * Math.PI / 180;
  const pitch = (view.pitch ?? 25) * Math.PI / 180;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const s = view.spacing;
  const hw = view.width / 2, hh = view.height / 2;
  const R = Math.max(1, view.radius ?? 3);
  const focus = view.focus || [0, 0, 0];
  // Turn about the focus note (or an animated centre while flying to a new focus).
  const centre = view.centre || layoutOf(g.basis, focus[0], focus[1], focus[2]);
  // Camera distance in layout units: far enough for a gentle perspective at the default zoom.
  const D = 4 * R + 8;
  // Zooming moves the camera rather than scaling the picture, so zooming in flies into the
  // lattice: notes ahead grow and pass you. The focused note always shows at `spacing` px per step.
  const dist = D * 84 / s;

  const toLayout = (i, j, k = 0) => layoutOf(g.basis, i, j, k);
  function camera(p) {
    const x = p.x - centre.x, y = p.y - centre.y, z = (p.z - centre.z) * (view.planeGap ?? 1);
    const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
    // camera looks along +y1 and down by `pitch` (view direction (0, cos p, −sin p)); z is up
    const depth = y1 * cp - z * sp;
    const up = z * cp + y1 * sp;
    return { x: x1, up, depth };
  }
  function project(c) {
    const q = camera(layoutOf(g.basis, c[0], c[1], c[2] || 0));
    // A note at (or behind) the camera gets scale 0, and is left out.
    const near = dist + q.depth;
    const f = near > dist * 0.08 ? dist / near : 0;
    return {
      x: hw + (q.x * f + (view.panX || 0)) * s,
      y: hh - (q.up * f + (view.panY || 0)) * s,
      depth: q.depth,
      scale: f,
    };
  }
  const toScreen = (i, j, k = 0) => project([i, j, k]);
  function screenDelta(dxPx, dyPx) {
    return { x: dxPx / s, y: -dyPx / s };
  }
  /** Unit screen directions of the three axes (for the orientation gizmo). */
  function axisDirections() {
    return [0, 1, 2].map(a => {
      const e = [0, 0, 0]; e[a] = 1;
      const q = camera({ x: centre.x + g.basis[a][0], y: centre.y + g.basis[a][1], z: centre.z + g.basis[a][2] });
      const len = Math.hypot(q.x, q.up) || 1;
      return { x: q.x / len, y: -q.up / len, depth: q.depth, flat: len };
    });
  }
  return { geometry: g, dims: 3, view, toLayout, toScreen, project, screenDelta, axisDirections, focus, radius: Math.round(R) };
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
