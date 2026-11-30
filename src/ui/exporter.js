// PNG / SVG / PDF export. The export area is a page-shaped frame centred on
// the screen; the exported image shows exactly what is inside that frame,
// rendered at the chosen resolution from the same scene model.

import { buildScene } from '../lattice/scene.js';
import { drawScene, paletteFromCss } from '../render/draw.js';
import { canvasPainter, svgPainter } from '../render/painter.js';
import { PAPER_SIZES } from '../state/schema.js';
import { getGeometry } from '../lattice/geometry.js';

const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const JSPDF_SRI = 'sha512-qZvrmS2ekKPF2mSznTQsxqPgnpkI4DNTlrdUmTzrDgektczlKNRRhy5X5AAOnx5S09ydFYWWNSfcEqDTTHgtNA==';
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
function exportView(state, frame, out, screen, dims) {
  const v = state.view;
  const k = out.w / frame.w;
  const fcx = frame.x + frame.w / 2, fcy = frame.y + frame.h / 2;
  const dxPx = fcx - screen.width / 2, dyPx = fcy - screen.height / 2;
  if (dims === 3) {
    // 3D pans in screen-plane units: move the pan so the frame centre becomes the image centre.
    const s = v.spacing3d;
    return {
      width: out.w, height: out.h, spacing: s * k, yaw: v.yaw, pitch: v.pitch, radius: v.radius, focus: v.focus,
      panX: v.panX - dxPx / s, panY: v.panY + dyPx / s,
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

/**
 * Draw a small preview of the export into `canvas` (same scene, same page
 * shape, theme, caption and transparency as the real file).
 */
export function drawExportPreview(canvas, state, bundle, screen, maxW = 264) {
  const frame = exportFrame(state.export, screen);
  const ratio = frame.h / frame.w;
  // fit inside maxW × 230, keeping the page's shape
  let w = maxW, h = Math.round(maxW * ratio);
  if (h > 230) { h = 230; w = Math.round(h / ratio); }
  h = Math.max(40, h);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  const out = { w, h };
  const view = exportView(state, frame, out, screen, getGeometry(state.view.geometry).dims);
  const scene = buildScene(state, bundle, view);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  drawScene(canvasPainter(ctx, w, h), scene, paletteFor(state.export), {
    ...drawOpts(state, bundle, scene),
    // a transparent export is shown on a checkerboard so the transparency is visible
    transparent: state.export.transparent,
  });
}

export function renderPngBlob(state, bundle, screen) {
  const { scene, out } = sceneFor(state, bundle, screen);
  const canvas = document.createElement('canvas');
  canvas.width = out.w; canvas.height = out.h;
  const ctx = canvas.getContext('2d');
  drawScene(canvasPainter(ctx, out.w, out.h), scene, paletteFor(state.export), drawOpts(state, bundle, scene));
  return new Promise(resolve => canvas.toBlob(b => resolve({ blob: b, out, canvas }), 'image/png'));
}

export function renderSvgText(state, bundle, screen) {
  const { scene, out } = sceneFor(state, bundle, screen);
  const measure = document.createElement('canvas').getContext('2d');
  const p = svgPainter(out.w, out.h, measure);
  const palette = paletteFor(state.export);
  drawScene(p, scene, palette, drawOpts(state, bundle, scene));
  return p.toString().replace('<svg ', `<svg style="font-family:${palette.fontMono.replace(/"/g, "'")}" `);
}

function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = JSPDF_URL; s.integrity = JSPDF_SRI; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer';
    s.onload = () => (window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('PDF library did not load')));
    s.onerror = () => reject(new Error('PDF library could not be loaded'));
    document.head.appendChild(s);
  });
}

export async function renderPdfBlob(state, bundle, screen) {
  const JsPDF = await loadJsPdf();
  const { canvas, out } = await renderPngBlob(state, bundle, screen);
  const page = pageMm(state.export) || { w: out.w / 96 * 25.4, h: out.h / 96 * 25.4 };
  const doc = new JsPDF({ orientation: page.w > page.h ? 'landscape' : 'portrait', unit: 'mm', format: [page.w, page.h] });
  doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, page.w, page.h, undefined, 'FAST');
  doc.setProperties({ title: 'Generalized Tonnetz', creator: 'Generalized Tonnetz · nickvuci.com' });
  return doc.output('blob');
}

// Inside a claude.ai artifact, files are saved through the `downloads`
// capability; on the normal site (no window.claude) a plain download link works.
let downloadsApi = null;
function getDownloadsApi() {
  if (!downloadsApi) downloadsApi = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
  return downloadsApi;
}
getDownloadsApi();

export async function download(blob, filename) {
  const api = await getDownloadsApi();
  if (api) {
    try {
      await api.save({ filename, data: blob });
    } catch (err) {
      if (err?.code === 'declined') throw new Error('Not saved.');
      throw new Error(err?.message || 'The file could not be saved here.');
    }
    return;
  }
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
