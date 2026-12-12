// Two painters with one interface, so the same draw code produces the screen
// canvas, PNG/PDF rasters and a vector SVG.
//   clear(color|null) · line(x1,y1,x2,y2,style) · polygon(points,style)
//   circle(x,y,r,style) · text(x,y,str,style)
// style: { stroke, fill, width, dash:[..], alpha, font, size, weight, align, baseline }

export function canvasPainter(ctx, width, height) {
  return {
    width, height,
    clear(color) {
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      if (color) { ctx.fillStyle = color; ctx.fillRect(0, 0, width, height); }
      ctx.restore();
    },
    line(x1, y1, x2, y2, s) {
      ctx.save();
      ctx.globalAlpha = s.alpha ?? 1;
      ctx.strokeStyle = s.stroke; ctx.lineWidth = s.width ?? 1; ctx.lineCap = 'round';
      ctx.setLineDash(s.dash || []);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.restore();
    },
    polygon(pts, s) {
      if (pts.length < 2) return;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.closePath();
      ctx.lineJoin = 'round';
      if (s.fill) { ctx.globalAlpha = s.fillAlpha ?? 1; ctx.fillStyle = s.fill; ctx.fill(); }
      if (s.stroke) { ctx.globalAlpha = s.alpha ?? 1; ctx.strokeStyle = s.stroke; ctx.lineWidth = s.width ?? 1; ctx.setLineDash(s.dash || []); ctx.stroke(); }
      ctx.restore();
    },
    circle(x, y, r, s) {
      ctx.save();
      ctx.globalAlpha = s.alpha ?? 1;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (s.fill) { ctx.fillStyle = s.fill; ctx.fill(); }
      if (s.stroke) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.width ?? 1; ctx.setLineDash(s.dash || []); ctx.stroke(); }
      ctx.restore();
    },
    text(x, y, str, s) {
      if (!str) return;
      ctx.save();
      ctx.globalAlpha = s.alpha ?? 1;
      ctx.fillStyle = s.fill;
      ctx.font = `${s.weight || 500} ${s.size}px ${s.font}`;
      ctx.textAlign = s.align || 'center';
      ctx.textBaseline = s.baseline || 'middle';
      ctx.fillText(str, x, y);
      ctx.restore();
    },
    measure(str, s) {
      ctx.save();
      ctx.font = `${s.weight || 500} ${s.size}px ${s.font}`;
      const w = ctx.measureText(str).width;
      ctx.restore();
      return w;
    },
  };
}

function esc(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function num(v) {
  return Math.round(v * 100) / 100;
}

/** Collects SVG markup. measure() falls back to an estimate when no canvas is available. */
export function svgPainter(width, height, measureCtx = null) {
  const parts = [];
  const op = (s, key = 'alpha') => (s[key] != null && s[key] !== 1 ? ` ${key === 'fillAlpha' ? 'fill-opacity' : 'opacity'}="${num(s[key])}"` : '');
  const dash = s => (s.dash && s.dash.length ? ` stroke-dasharray="${s.dash.join(' ')}"` : '');
  return {
    width, height,
    clear(color) { if (color) parts.push(`<rect width="${width}" height="${height}" fill="${esc(color)}"/>`); },
    line(x1, y1, x2, y2, s) {
      parts.push(`<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}" stroke="${esc(s.stroke)}" stroke-width="${num(s.width ?? 1)}" stroke-linecap="round"${dash(s)}${op(s)}/>`);
    },
    polygon(pts, s) {
      const d = pts.map(p => `${num(p.x)},${num(p.y)}`).join(' ');
      const fill = s.fill ? ` fill="${esc(s.fill)}"${op(s, 'fillAlpha')}` : ' fill="none"';
      const stroke = s.stroke ? ` stroke="${esc(s.stroke)}" stroke-width="${num(s.width ?? 1)}" stroke-linejoin="round"${dash(s)}${s.alpha != null && s.alpha !== 1 ? ` stroke-opacity="${num(s.alpha)}"` : ''}` : '';
      parts.push(`<polygon points="${d}"${fill}${stroke}/>`);
    },
    circle(x, y, r, s) {
      parts.push(`<circle cx="${num(x)}" cy="${num(y)}" r="${num(r)}" fill="${s.fill ? esc(s.fill) : 'none'}"${s.stroke ? ` stroke="${esc(s.stroke)}" stroke-width="${num(s.width ?? 1)}"${dash(s)}` : ''}${op(s)}/>`);
    },
    text(x, y, str, s) {
      if (!str) return;
      const anchor = s.align === 'left' ? 'start' : s.align === 'right' ? 'end' : 'middle';
      parts.push(`<text x="${num(x)}" y="${num(y)}" font-family="${esc(s.font)}" font-size="${num(s.size)}" font-weight="${s.weight || 500}" fill="${esc(s.fill)}" text-anchor="${anchor}" dominant-baseline="central"${op(s)}>${esc(str)}</text>`);
    },
    measure(str, s) {
      if (measureCtx) {
        measureCtx.font = `${s.weight || 500} ${s.size}px ${s.font}`;
        return measureCtx.measureText(str).width;
      }
      return str.length * s.size * 0.6;
    },
    toString() {
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${parts.join('\n')}\n</svg>\n`;
    },
  };
}
