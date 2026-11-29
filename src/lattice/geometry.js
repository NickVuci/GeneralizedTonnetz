// Lattice geometry: lattice coordinates (i, j) ↔ layout space ↔ screen pixels.
// Layout space has y pointing up and one unit = one node spacing.
// Pure: no DOM.

export const SQRT3_2 = Math.sqrt(3) / 2;

export const GEOMETRIES = {
  triangular: {
    id: 'triangular',
    label: 'Triangular (Tonnetz)',
    // → , ↗ ; the third direction ↘ is (1, -1)
    basis: [[1, 0], [0.5, SQRT3_2]],
    edges: [[1, 0], [0, 1], [1, -1]],
    axisNames: ['→', '↗', '↘'],
  },
  square: {
    id: 'square',
    label: 'Square',
    basis: [[1, 0], [0, 1]],
    edges: [[1, 0], [0, 1]],
    axisNames: ['→', '↑'],
  },
};

export function getGeometry(id) {
  return GEOMETRIES[id] || GEOMETRIES.triangular;
}

/**
 * A view maps layout space to screen pixels.
 * view = { width, height, spacing (px per unit), cx, cy (layout point at screen centre), rotation (deg) }
 */
export function createProjector(geometryId, view) {
  const g = getGeometry(geometryId);
  const [[ax, ay], [bx, by]] = g.basis;
  const th = (view.rotation || 0) * Math.PI / 180;
  const cos = Math.cos(th), sin = Math.sin(th);
  const s = view.spacing;
  const hw = view.width / 2, hh = view.height / 2;
  const det = ax * by - ay * bx;

  function toLayout(i, j) {
    return { x: i * ax + j * bx, y: i * ay + j * by };
  }
  function toScreen(i, j) {
    const p = toLayout(i, j);
    const dx = p.x - view.cx, dy = p.y - view.cy;
    const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
    return { x: hw + rx * s, y: hh - ry * s };
  }
  /** Fractional lattice coordinates under a screen point. */
  function fromScreen(sx, sy) {
    const rx = (sx - hw) / s, ry = -(sy - hh) / s;
    const dx = rx * cos + ry * sin, dy = -rx * sin + ry * cos;
    const x = dx + view.cx, y = dy + view.cy;
    return { i: (x * by - y * bx) / det, j: (ax * y - ay * x) / det };
  }
  /** Layout point under a screen point (for panning / zooming about the cursor). */
  function layoutFromScreen(sx, sy) {
    const rx = (sx - hw) / s, ry = -(sy - hh) / s;
    return { x: rx * cos + ry * sin + view.cx, y: -rx * sin + ry * cos + view.cy };
  }
  function screenDelta(dxPx, dyPx) {
    const rx = dxPx / s, ry = -dyPx / s;
    return { x: rx * cos + ry * sin, y: -rx * sin + ry * cos };
  }
  /** Integer coordinate range covering the screen plus a margin in px. */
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
  return { geometry: g, view, toLayout, toScreen, fromScreen, layoutFromScreen, screenDelta, visibleRange };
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

/** Convex hull (monotone chain) of screen points, counter-clockwise. */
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
