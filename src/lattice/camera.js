// The 3D camera. Pure: no DOM.
//
// World space is layout space (x and y in the Tonnetz plane, z up, one unit per
// node spacing) with z stretched by the plane gap. The camera looks at `target`
// from `distance` away, turned by `yaw` about the vertical and tilted down by
// `pitch`. It is a true pinhole camera: sizes follow distance, so the camera
// can travel into the lattice and out the other side.

const RAD = Math.PI / 180;

export const NEAR_CLIP = 0.08;     // world units: nearer points are not drawn
export const MIN_DISTANCE = 1.2;   // zooming in past this moves the camera forward
export const MAX_DISTANCE = 400;
export const THROUGH_SPEED = 2.5;  // minimum travel per unit of zoom once inside
export const FOV_MIN = 15;
export const FOV_MAX = 100;
export const FOV_DEFAULT = 45;

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });

/** Right, up and forward unit vectors of a camera turned by yaw and tilted down by pitch. */
export function cameraBasis(yawDeg, pitchDeg) {
  const y = yawDeg * RAD, p = pitchDeg * RAD;
  const cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p);
  return {
    right: { x: cy, y: -sy, z: 0 },
    up: { x: sy * sp, y: cy * sp, z: cp },
    forward: { x: sy * cp, y: cy * cp, z: -sp },
  };
}

/** Focal length in pixels: the field of view spans the shorter side of the viewport. */
export function focalLength(width, height, fovDeg = FOV_DEFAULT) {
  return Math.max(1, Math.min(width, height)) / 2 / Math.tan(fovDeg * RAD / 2);
}

/** Wrap an angle into [−180, 180). */
export const wrapDegrees = a => ((((a + 180) % 360) + 360) % 360) - 180;

/**
 * cam: { yaw, pitch, distance, target: {x,y,z}, focal, ox, oy }
 * (ox, oy) is the screen point the camera looks through, normally the viewport centre.
 * project(p) → { x, y, depth, ppu, behind }: depth is the distance in front of the
 * camera, ppu the pixels per world unit at that depth.
 */
export function createCamera(cam) {
  const basis = cameraBasis(cam.yaw, cam.pitch);
  const { right: R, up: U, forward: F } = basis;
  const T = cam.target;
  const position = add(T, F, -cam.distance);
  const f = cam.focal;

  function toCamera(p) {
    const v = { x: p.x - position.x, y: p.y - position.y, z: p.z - position.z };
    return { x: dot(v, R), y: dot(v, U), z: dot(v, F) };
  }
  function project(p) {
    const q = toCamera(p);
    const z = Math.max(q.z, NEAR_CLIP);
    const k = f / z;
    return { x: cam.ox + q.x * k, y: cam.oy - q.y * k, depth: q.z, ppu: k, behind: q.z < NEAR_CLIP };
  }
  /** Unit world direction of the ray through a screen point. */
  function ray(sx, sy) {
    const x = (sx - cam.ox) / f, y = -(sy - cam.oy) / f;
    const d = add(add(F, R, x), U, y);
    const len = Math.hypot(d.x, d.y, d.z);
    return { x: d.x / len, y: d.y / len, z: d.z / len };
  }
  return { ...cam, basis, position, project, toCamera, ray, ppuAtTarget: f / cam.distance };
}

/**
 * Zoom toward a screen point. factor < 1 moves closer. Far away this scales the
 * view about the point under the pointer, which stays put. Once the camera is
 * MIN_DISTANCE from its pivot it keeps flying forward along the pointer ray and
 * carries the pivot with it, so it passes between and through the notes.
 * Returns the new { target, distance }.
 */
export function dolly(cam, sx, sy, factor) {
  const c = createCamera(cam);
  const d0 = cam.distance;
  factor = Math.min(factor, MAX_DISTANCE / d0);
  const r = c.ray(sx, sy);
  const cos = Math.max(0.2, dot(r, c.basis.forward));
  const reach = (factor < 1 ? Math.max(d0, THROUGH_SPEED) : d0) / cos;
  const position = add(c.position, r, reach * (1 - factor));
  const distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, d0 * factor));
  return { target: add(position, c.basis.forward, distance), distance };
}

/** Slide the camera and its pivot across the screen, so the pivot plane follows the pointer. */
export function pan(cam, dxPx, dyPx) {
  const c = createCamera(cam);
  const k = 1 / c.ppuAtTarget;
  return add(add(cam.target, c.basis.right, -dxPx * k), c.basis.up, dyPx * k);
}

/** Move the camera and pivot together: along the view, sideways, and up the planes. */
export function fly(cam, forward, sideways, rise) {
  const { right, forward: F } = cameraBasis(cam.yaw, cam.pitch);
  // Forward stays level-ish: follow the view direction, so W goes where you look.
  return add(add(add(cam.target, F, forward), right, sideways), { x: 0, y: 0, z: 1 }, rise);
}

/**
 * Distance at which a block of lattice points (world offsets from the pivot)
 * comfortably fills the view.
 */
export function fitDistance(points, fovDeg = FOV_DEFAULT) {
  let r = 0.5;
  for (const p of points) r = Math.max(r, Math.hypot(p.x, p.y, p.z));
  // The bounding sphere overstates a skewed block, so let its corners spill a little.
  return Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE * 2, (0.7 * r) / Math.sin((fovDeg * RAD) / 2)));
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
