// Current view reuses the visible canvas and vector paint operation.
// Custom output projects the lattice into a separate print frame.

import { buildScene } from '../lattice/scene.js?v=1.3.2';
import { drawScene, paletteFromCss } from '../render/draw.js?v=1.3.0';
import { canvasPainter, svgPainter } from '../render/painter.js?v=1.3.0';
import { PAPER_SIZES } from '../state/schema.js?v=1.3.0';
import { getGeometry, viewFromState, cameraOf } from '../lattice/geometry.js?v=1.3.0';

const JSPDF_URL = new URL('../../vendor/jspdf.umd.min.js', import.meta.url).href;
const MAX_PIXELS = 8192;

/** Page size in mm (or null for "Screen"), honouring orientation. */
export function pageMm(exp) {
  const p = PAPER_SIZES[exp.paper] || PAPER_SIZES.A4;
  if (!p.w) return null;
  const portrait = p.w <= p.h;
  const want = exp.orientation === 'landscape' ? !portrait : portrait;
  return want ? { w: p.w, h: p.h } : { w: p.h, h: p.w };
}

/** The on-screen frame (CSS px) for the page, centred, with a margin. */
export function exportFrame(exp, screen) {
  const page = pageMm(exp);
  if (!page) return { x: 0, y: 0, w: screen.width, h: screen.height, page: null };
  const margin = 24;
  const aw = Math.max(10, screen.width - margin * 2), ah = Math.max(10, screen.height - margin * 2 - 72);
  const k = Math.min(aw / page.w, ah / page.h);
  const w = page.w * k, h = page.h * k;
  return { x: (screen.width - w) / 2, y: (screen.height - 72 - h) / 2 + 0, w, h, page };
}

function outputPixels(exp, frame) {
  if (!frame.page) {
    const k = Math.min(2, MAX_PIXELS / Math.max(frame.w, frame.h));
    return { w: Math.round(frame.w * k), h: Math.round(frame.h * k) };
  }
  let w = Math.round(frame.page.w / 25.4 * exp.dpi);
  let h = Math.round(frame.page.h / 25.4 * exp.dpi);
  const k = Math.min(1, MAX_PIXELS / Math.max(w, h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/** View for the export: same picture as inside the frame, scaled to the output size. */
export function exportView(state, frame, out, screen, dims) {
  const v = state.view;
  const k = out.w / frame.w;
  const fcx = frame.x + frame.w / 2, fcy = frame.y + frame.h / 2;
  const dxPx = fcx - screen.width / 2, dyPx = fcy - screen.height / 2;
  if (dims === 3) {
    // The same camera, its lens scaled to the output, looking through the same
    // screen point relative to the frame: the image is exactly what the frame shows.
    const cam = cameraOf(v.geometry, viewFromState(v, screen.width, screen.height));
    return {
      ...viewFromState(v, out.w, out.h), distance: cam.distance, focal: cam.focal * k,
      ox: (screen.width / 2 - frame.x) * k, oy: (screen.height / 2 - frame.y) * k,
    };
  }
  // The frame centre may sit above the screen centre; shift the layout centre to match.
  const th = (v.rotation || 0) * Math.PI / 180;
  const rx = dxPx / v.spacing, ry = -dyPx / v.spacing;
  const cx = v.cx + rx * Math.cos(th) + ry * Math.sin(th);
  const cy = v.cy - rx * Math.sin(th) + ry * Math.cos(th);
  return { width: out.w, height: out.h, spacing: v.spacing * k, cx, cy, rotation: v.rotation };
}

export function captionFor(bundle, geometryNames, dims = 2) {
  const { tuning, axes } = bundle;
  const parts = axes.slice(0, dims).map((a, i) => `${geometryNames[i]} ${tuning.axisCaption(a)}`);
  return `${tuning.shortName} · ${parts.join(' · ')}`;
}

function paletteFor(exp) {
  const probe = document.getElementById('lightProbe');
  return paletteFromCss(exp.light && probe ? probe : document.documentElement);
}

function sceneFor(state, bundle, screen) {
  const frame = exportFrame(state.export, screen);
  const out = outputPixels(state.export, frame);
  const view = exportView(state, frame, out, screen, getGeometry(state.view.geometry).dims);
  const scene = buildScene(state, bundle, view);
  return { scene, out, frame };
}

function drawOpts(state, bundle, scene) {
  return {
    viewStyle: state.view,
    transparent: state.export.transparent,
    caption: state.export.caption ? captionFor(bundle, scene.projector.geometry.axisNames, scene.dims) : '',
  };
}

function fitPreview(canvas, width, height, maxW = 264) {
  const k = Math.min(maxW / width, 230 / height);
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw; canvas.height = ph;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function drawViewPreview(canvas, frame) {
  const { ctx, w, h } = fitPreview(canvas, frame.canvas.width, frame.canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frame.canvas, 0, 0, w, h);
}

export function drawExportPreview(canvas, state, bundle, screen) {
  const frame = exportFrame(state.export, screen);
  const { ctx, w, h } = fitPreview(canvas, frame.w, frame.h);
  const out = { w, h };
  const view = exportView(state, frame, out, screen, getGeometry(state.view.geometry).dims);
  const scene = buildScene(state, bundle, view);
  drawScene(canvasPainter(ctx, w, h), scene, paletteFor(state.export), {
    ...drawOpts(state, bundle, scene),
    // a transparent export is shown on a checkerboard so the transparency is visible
    transparent: state.export.transparent,
  });
}

function encodeCanvas(canvas) {
  const out = { w: canvas.width, h: canvas.height };
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve({ blob, out });
    else reject(new Error('Could not render the image. Try a lower resolution.'));
  }, 'image/png'));
}

export function renderPngBlob(state, bundle, screen, current) {
  if (current) return encodeCanvas(current.canvas);
  const { scene, out } = sceneFor(state, bundle, screen);
  const canvas = document.createElement('canvas');
  canvas.width = out.w; canvas.height = out.h;
  const ctx = canvas.getContext('2d');
  drawScene(canvasPainter(ctx, out.w, out.h), scene, paletteFor(state.export), drawOpts(state, bundle, scene));
  return encodeCanvas(canvas);
}

// Standalone SVG viewers cannot see the app's font stylesheet.
async function svgFont() {
  const url = new URL('../../vendor/fonts/plex.woff2', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) return '';
  const bytes = new Uint8Array(await response.arrayBuffer());
  const data = btoa(String.fromCharCode(...bytes));
  return `<defs><style>@font-face{font-family:"IBM Plex Mono";font-weight:500;src:url(data:font/woff2;base64,${data}) format("woff2")}</style></defs>`;
}

export async function renderSvgText(state, bundle, screen, current) {
  const measure = document.createElement('canvas').getContext('2d');
  let p;
  if (current) {
    p = svgPainter(current.width, current.height, measure);
    current.paint(p);
  } else {
    const { scene, out } = sceneFor(state, bundle, screen);
    p = svgPainter(out.w, out.h, measure);
    drawScene(p, scene, paletteFor(state.export), drawOpts(state, bundle, scene));
  }
  const font = await svgFont().catch(() => '');
  return p.toString().replace('</svg>', font + '</svg>');
}

function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = JSPDF_URL;
    s.onload = () => (window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('PDF library did not load')));
    s.onerror = () => reject(new Error('PDF library could not be loaded'));
    document.head.appendChild(s);
  });
}

export async function renderPdfBlob(state, bundle, screen, current) {
  // Freeze the pixels before loading jsPDF, even during progression playback.
  const [{ blob, out }, JsPDF] = await Promise.all([renderPngBlob(state, bundle, screen, current), loadJsPdf()]);
  const page = current
    ? { w: current.width / 96 * 25.4, h: current.height / 96 * 25.4 }
    : pageMm(state.export) || { w: out.w / 96 * 25.4, h: out.h / 96 * 25.4 };
  const doc = new JsPDF({ orientation: page.w > page.h ? 'landscape' : 'portrait', unit: 'mm', format: [page.w, page.h] });
  doc.addImage(new Uint8Array(await blob.arrayBuffer()), 'PNG', 0, 0, page.w, page.h, undefined, 'FAST');
  doc.setProperties({ title: 'Generalized Tonnetz', creator: 'Generalized Tonnetz · nickvuci.com' });
  return doc.output('blob');
}

export async function download(blob, filename) {
  if (!blob) throw new Error('Could not render the file. Try a lower resolution.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fileStem(bundle) {
  const t = bundle.tuning;
  const axes = bundle.axes.slice(0, 2).map(a => t.axisSlug(a)).join('_');
  const name = t.domain === 'edo' ? `${t.edo}edo` : t.domain === 'ji' ? 'ji' : t.temperament.key;
  return `tonnetz-${name}-${axes}`;
}
