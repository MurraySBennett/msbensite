/*
 * Canvas plumbing shared by the figures on this page.
 *
 * Only the parts that would be identical and easy to get subtly wrong in six
 * places: reading the palette out of CSS, and sizing a canvas for the device
 * pixel ratio. Axes and scales stay inside each figure, because every figure
 * here wants different ones and a general axis helper would be harder to read
 * than six specific ones.
 */

/*
 * The palette, read from CSS at draw time rather than cached.
 *
 * Reading it per draw is what lets the site's dark-mode toggle work: nothing on
 * the page listens for a theme change, so a figure that cached its colours at
 * mount would keep them until the next redraw. Each has a literal fallback for
 * the case where the stylesheet has not arrived.
 */
export function palette() {
  const styles = getComputedStyle(document.body);
  const read = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  return {
    ink: read('--dx-ink', '#2b2b3a'),
    inkSoft: read('--dx-ink-soft', '#5c5c70'),
    rule: read('--dx-rule', '#d8d4ee'),
    panel: read('--dx-panel', '#f7f6fd'),
    panelDeep: read('--dx-panel-deep', '#efedfa'),
    treated: read('--dx-treated', '#6a5acd'),
    treatedSoft: read('--dx-treated-soft', '#b9b0ec'),
    control: read('--dx-control', '#1f7a6e'),
    controlSoft: read('--dx-control-soft', '#8fc9c1'),
    truth: read('--dx-truth', '#6b6878'),
    good: read('--dx-good', '#2f7d32'),
    warn: read('--dx-warn', '#c05621'),
    grid: read('--dx-grid', '#e4e1f4'),
  };
}

/**
 * Size a canvas to its own CSS width at the device pixel ratio.
 *
 * Returns the logical width and height to draw in, with the context already
 * scaled, so a figure can work in CSS pixels and still come out sharp. Returns
 * null while the canvas has no layout, which happens if a figure is drawn
 * before the stylesheet lands.
 */
export function fitCanvas(canvas, aspect) {
  const width = canvas.clientWidth;
  if (!width) return null;
  const height = Math.round(width * aspect);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

/**
 * Draw now, and again once the browser has certainly applied the stylesheet.
 *
 * A module can run before its stylesheet has been applied, and palette() then
 * returns the literal fallbacks rather than the theme. A figure on a timer
 * corrects itself on the next tick and nobody sees it. A figure drawn once at
 * mount does not: the segments plot shipped a draft where the group names were
 * painted in the light theme's near-black ink on a dark page and were all but
 * invisible. Drawing again on the next frame and again at load costs two cheap
 * redraws and removes the whole class of problem.
 */
export function drawWhenStyled(redraw) {
  redraw();
  requestAnimationFrame(redraw);
  if (document.readyState === 'complete') setTimeout(redraw, 0);
  else window.addEventListener('load', redraw, { once: true });
}

/** Redraw on resize, throttled to one frame, with the listener returned. */
export function onResize(redraw) {
  let queued = false;
  const handler = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      redraw();
    });
  };
  window.addEventListener('resize', handler, { passive: true });
  return handler;
}

/** True when the reader has asked for less motion. */
export const stillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A dashed horizontal or vertical rule, used for thresholds and truths. */
export function dashedLine(ctx, from, to, colour, width = 1) {
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(from[0], from[1]);
  ctx.lineTo(to[0], to[1]);
  ctx.stroke();
  ctx.restore();
}

/** A small text label with the page's figure font. */
export function label(ctx, text, x, y, colour, { align = 'left', baseline = 'middle', size = 11, bold = false } = {}) {
  ctx.save();
  ctx.fillStyle = colour;
  ctx.font = `${bold ? '700 ' : ''}${size}px Inter, system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(text, x, y);
  ctx.restore();
}
